import { rowIndexOf, survivingAssetId, useProgramStore } from "@renderer/stores/program.store";
import { buildCumulativeMs, useProjectionStore } from "@renderer/stores/projection.store";
import { useDeckStore } from "@renderer/stores/deck.store";
import { useDisplayStore } from "@renderer/stores/display.store";
import { usePreviewStore, type PreviewTarget } from "@renderer/stores/preview.store";
import { findPlate, useOverlayStore } from "@renderer/stores/overlay.store";
import { bibleVersionLabel, useBibleStore } from "@renderer/stores/bible.store";
import { useAudioStore, nextAssetTrack, type LiveAudioTrack } from "@renderer/stores/audio.store";
import { findScene, useUtilityStore } from "@renderer/stores/utility.store";
import { notifyManualNavigation, restartDeck } from "@renderer/effects/deck-autoplay";
import { handLiveItemToTab, projectVerse, recordLiveVerse, scheduleItemParallel } from "@renderer/lib/actions/bible";
import { previewReachedEnd, stopPreviewPlayback } from "@renderer/lib/actions/preview-playback";
import {
  dropSentPreview,
  followChain,
  previewFollowingRow,
  previewedScheduleItem,
  previewJustTookItself,
} from "@renderer/lib/actions/preview";
import type { ProgramItemDTO } from "@shared/types/program";
import { defaultMediaVolume, useSettingsStore } from "@renderer/stores/settings.store";
import { api } from "@renderer/lib/api";
import { t } from "@renderer/lib/i18n/i18n-provider";
import { toast } from "@renderer/lib/toast";
import type { MediaAsset } from "@shared/types/media";
import type { DeckDTO } from "@shared/types/deck";
import type { LiveDeck } from "@renderer/stores/projection.store";
import { mediaErrorKey, type OverlayState } from "@shared/types/projection";
import { claimLiveIntent, currentLiveIntent, isCurrentLiveIntent } from "@renderer/lib/actions/live-intent";
import { playableAssetUrl } from "@renderer/stores/engine-assets.store";
import { getCachedMediaAsset } from "@renderer/lib/hooks/use-media-asset";
import type { AssetKind } from "@shared/constants";
import { assetUrl } from "@shared/urls";
import { prepareSong, sameSlideIn } from "@renderer/lib/actions/songs";
import { mediaSongBackground, songBackgroundVideo } from "@renderer/lib/song-output";
import { jumpTo, stepSong, type SongJumpTarget } from "@shared/song-jump";
import { counters } from "@renderer/lib/counters";
import { isTimerOverlay } from "@shared/types/utility";
import { initialClock, resumeClock } from "@shared/timer";
import type { ResolvedSong } from "@shared/types/song";

/** Sends a standalone audio asset live. Unlike every other kind of content,
 *  this never touches `base`/`overlay` — audio is never what's on screen, so
 *  it can coexist with a PPT or a video already live. What gets cut is only
 *  the deck-soundtrack slot; every other audio track already sounding keeps
 *  playing.
 *
 *  One asset, one track: if this asset is already in the live list, GO LIVE
 *  never stacks a second instance of it. Already sounding → no-op, the
 *  existing track plays on untouched. Already there but paused → restarted
 *  in place instead of duplicated. */
function goLiveWithAudioAsset(
  asset: MediaAsset,
  startAtSeconds: number,
  fromItemId?: number,
  volume = defaultMediaVolume(),
): void {
  const audioStore = useAudioStore.getState();
  const existing = audioStore.tracks.find(
    (t) => t.source === "asset" && t.assetId !== null && survivingAssetId(t.assetId) === asset.id,
  );
  if (existing) {
    if (!existing.paused) return;
    audioStore.restartTrack(existing.trackId, startAtSeconds);
    return;
  }

  const { trackId, epoch } = nextAssetTrack(asset.id);
  audioStore.addTrack({
    trackId,
    source: "asset",
    assetId: asset.id,
    label: asset.name,
    url: playableAssetUrl(asset.id),
    epoch,
    paused: false,
    startAtSeconds,
    volume,
    loop: false,
    ...(fromItemId !== undefined ? { fromItemId } : {}),
  });
}

function toLiveDeck(deck: DeckDTO): LiveDeck {
  return {
    assetId: deck.assetId,
    deckId: deck.deckId,
    slides: deck.slides,
    soundtrack: deck.soundtrack,
    sounds: deck.sounds,
    videos: deck.videos,
    cumulativeMs: buildCumulativeMs(deck.slides),
    autoAdvance: deck.autoAdvance,
  };
}

/**
 * Note the ordering in here: the deck is fully ready BEFORE `base` changes, so
 * hitting GO LIVE on a not-yet-converted file leaves whatever is currently on
 * the projector untouched instead of cutting to black for the length of a
 * conversion.
 *
 * That same ordering is what makes `intent` necessary: waiting for the
 * conversion means the commit lands at a moment the operator has had time to
 * act on. See `liveIntent`.
 */
/**
 * Says why a GO LIVE on a deck changed nothing, with main's reason — a file
 * that won't open says what the operator can do about it. The panel that
 * explains it may not be the one the operator is looking at, and a press that
 * does nothing in silence reads as a frozen app. Nothing changes on the
 * projector either way.
 */
async function explainDeckFailure(assetId: number): Promise<void> {
  const entry = useDeckStore.getState().byAssetId[assetId];
  // A deck still ready says why only when its source did not answer (`ensure`).
  if (entry?.status !== "failed" && !(entry?.status === "ready" && entry.error)) return;
  const asset = await api.library.get(assetId);
  toast.warning(t("deck.liveFailed", { name: asset?.name ?? "", reason: entry.error ?? t("deck.failed") }));
}

async function goLiveWithDeck(assetId: number, startSlideIndex: number, intent: number): Promise<boolean> {
  // Its file looked at first, as a video's is: a deck read before its file went away or was edited went out with the
  // slides of then, and the projector got a 410 for each one it had not drawn yet (2026-11-22 audit, RV-2).
  const source = await api.library.check(assetId);
  if (source && source.missingSince !== null) {
    toast.warning(t("deck.liveFailed", { name: source.name, reason: t("preview.missingHint") }));
    return false;
  }
  const deckStore = useDeckStore.getState();
  const cached = deckStore.byAssetId[assetId];
  let deck: DeckDTO | null;
  if (
    cached?.status === "ready" &&
    cached.deck &&
    cached.deck.slides.length > 0 &&
    cached.deck.sourceSizeBytes === source?.sizeBytes &&
    cached.deck.sourceMtimeMs === source.mtimeMs
  ) {
    // Already known ready in the store, and read from the file as it is now:
    // go live with it immediately instead of waiting on an `ensure()`
    // round-trip. For an already-prewarmed deck that round-trip is a pure
    // cache hit on main's side anyway (same DTO, a beat later); waiting on
    // it is exactly what made GO LIVE on a prepared deck feel slow. Still
    // revalidated in the background (a relocate) for the next go-live. A
    // file edited since is read again below, before anything is cut.
    deck = cached.deck;
    void deckStore.ensure(assetId);
  } else {
    deck = await deckStore.ensure(assetId);
  }
  if (!deck || deck.status !== "ready" || deck.slides.length === 0) {
    void explainDeckFailure(assetId);
    return false;
  }
  // The conversion above may have taken seconds. Anything the operator did to
  // the projector in the meantime outranks this deck.
  if (!isCurrentLiveIntent(intent)) return false;

  const store = useProjectionStore.getState();
  // Begins the new scene right here, at the commit — not before the `await`
  // above — so a not-yet-converted deck (which returns `false` before this
  // point) never burns an epoch on a projector that ends up unchanged.
  store.beginScene();
  store.setLiveDeck(toLiveDeck(deck));
  store.setBase({
    kind: "deck",
    assetId: deck.assetId,
    slideIndex: Math.min(Math.max(1, startSlideIndex), deck.slides.length),
  });
  // Going live always cuts straight from BLACK/LOGO to the new content — the
  // operator never has to remember to press GO LIVE/LOGO twice.
  store.setOverlay("none");

  const epoch = useProjectionStore.getState().soundtrackEpoch;
  // `label` is a placeholder: the media panel derives the deck's own display
  // label from the live heading (title/asset name), which can change without
  // this track being re-created.
  useAudioStore
    .getState()
    .setDeckTrack(
      deck.soundtrack
        ? {
            url: deck.soundtrack.url,
            epoch,
            paused: false,
            startAtSeconds: 0,
            label: "",
            volume: defaultMediaVolume(),
            loop: false,
          }
        : null,
    );

  // A deck that carries its own timings starts playing on its own, the way
  // PowerPoint did — that IS the "PPTs that pass by themselves" behaviour.
  if (deck.autoAdvance) store.setAutoplay("playing");
  return true;
}

type MediaLiveResult = "base" | "audio" | "failed" | "superseded";

/**
 * Video and image replace `base` like everything else. Audio never does —
 * it is sound, not a picture, so it is added as one more live audio track
 * instead (see `goLiveWithAudioAsset`) and the projector keeps showing
 * whatever it already was.
 */
async function goLiveWithMediaAsset(
  assetId: number,
  startAtSeconds: number,
  intent: number,
  fromItemId?: number,
): Promise<MediaLiveResult> {
  // Its file looked at now, not at the last sweep (up to 5 minutes ago): one gone since cut what was on air to black.
  const asset = await api.library.check(assetId);
  if (!asset) return "failed";
  // A file PREVIEW already calls missing never reaches the projector: sending
  // it anyway cut what was live to a black, silent stage. Said the way a deck
  // that won't open is said, and nothing on the projector changes.
  if (asset.missingSince !== null) {
    toast.warning(t("deck.liveFailed", { name: asset.name, reason: t("preview.missingHint") }));
    return "failed";
  }
  // A DB read, so a far narrower window than a conversion — but the audio
  // branch below is guarded by the same check on purpose: CLEAR means
  // silence, and a track that starts just after it would outlive the button
  // that was meant to kill it.
  if (!isCurrentLiveIntent(intent)) return "superseded";

  if (asset.kind === "audio") {
    goLiveWithAudioAsset(asset, startAtSeconds, fromItemId);
    return "audio";
  }

  const { base, beginScene, mediaErrors, mediaStatus, setBase, setOverlay } = useProjectionStore.getState();
  if (asset.kind === "video") {
    // The video already on air, playing fine: GO LIVE only uncovers it (owner,
    // 2026-11-10), like a countdown already live. Re-sending it restarted it
    // from 0:00 in front of the congregation on an extra Enter. A failed one
    // is re-sent — that is the operator's retry (its new epoch drops its
    // error, which BLACK/LOGO over it kept: audit A18) — and so is one that
    // already ended.
    if (base?.kind === "video" && survivingAssetId(base.assetId) === asset.id) {
      const failed = mediaErrors.video?.url === base.url;
      const status = mediaStatus.video;
      const ended = status?.ended === true && status.epoch === base.epoch;
      if (!failed && !ended) {
        uncoverLive();
        return "base";
      }
    }
    beginScene();
    counters.video += 1;
    setBase({ kind: "video", assetId: asset.id, url: playableAssetUrl(asset.id), epoch: counters.video, startAtSeconds });
  } else if (asset.kind === "image") {
    beginScene();
    setBase({ kind: "image", assetId: asset.id });
  } else {
    return "failed";
  }
  setOverlay("none");
  // Whatever this replaces on the projector, its deck (if any) is no longer
  // showing — its music stops with it. Standalone audio tracks are untouched.
  useAudioStore.getState().setDeckTrack(null);
  return "base";
}

/**
 * A utility scene replaces `base` like any other content — it is full-screen
 * content, not an overlay (decision of 2026-09-17).
 *
 * Synchronous, so the `isCurrentLiveIntent` check `goLive()` already made
 * after opening the projector still holds: there is no `await` between there
 * and the commit below.
 *
 * `scheduleIndex` is the row that claims the on-air rail — a scene sent from
 * the Utilities panel is live content that is not in the schedule, so it
 * passes `null` and no row may claim it. Returns whether anything reached the
 * projector: a scene whose row was deleted between the drag and the press
 * changes nothing, and must not light up a rail either.
 */
function goLiveWithUtilityScene(sceneId: number, scheduleIndex: number | null): boolean {
  const utility = useUtilityStore.getState();
  const scene = findScene(utility.scenes, sceneId);
  if (!scene || isTimerOverlay(scene)) return false;

  // Already on the projector: nothing to send, only to uncover. Taking the
  // path below restarted a running countdown at its full duration — PREVIEW
  // had just shown 03:21, because what is live wins (`clockForScene`) — and
  // threw away the clock the operator had armed on another scene.
  const live = useProjectionStore.getState().base;
  if (live?.kind === "utility" && live.sceneId === scene.id) {
    useProgramStore.getState().setActive(scheduleIndex);
    uncoverLive();
    return true;
  }

  // GO LIVE on a countdown nobody started means "start it": projecting a
  // frozen 10:00 is never what the operator meant by pressing it. One they
  // paused on purpose is left exactly as it is — same rule as a video's
  // declarative `paused`.
  const clock = utility.ensureStarted(scene);

  useProgramStore.getState().setActive(scheduleIndex);
  useAudioStore.getState().setDeckTrack(null);
  useBibleStore.getState().setCurrentVerseIndex(null);

  const store = useProjectionStore.getState();
  store.beginScene();
  store.setBase({ kind: "utility", sceneId: scene.id, scene, clock });
  store.setOverlay("none");
  return true;
}

/**
 * A song replaces `base` like a verse, starting at the preview cursor's slide.
 *
 * Measured BEFORE `base` changes (`prepareSong`, a few milliseconds the first
 * time), so the projector never shows it at a size it is about to change —
 * and, like a deck, guarded by the live intent across that wait. Says whether
 * it went live; the caller places the on-air rail (`settleRail`).
 */
async function goLiveWithSong(
  songId: number,
  startSlideIndex: number,
  intent: number,
  backgroundAssetId?: number,
): Promise<boolean> {
  const override = backgroundAssetId === undefined
    ? null
    : mediaSongBackground(await api.library.get(survivingAssetId(backgroundAssetId)));
  const prepared = await prepareSong(songId, "both", override);
  if (!prepared || prepared.resolved.slides.length === 0 || !isCurrentLiveIntent(intent)) return false;
  useAudioStore.getState().setDeckTrack(null);
  useBibleStore.getState().setCurrentVerseIndex(null);
  const store = useProjectionStore.getState();
  store.beginScene();
  store.setBase({
    kind: "song",
    songId,
    song: prepared.resolved,
    slideIndex: Math.min(Math.max(1, startSlideIndex), prepared.resolved.slides.length),
    detour: null,
    lyricsHidden: false,
    enterSeq: 0,
    theme: prepared.theme,
    ...(override ? { backgroundOverride: override } : {}),
    sizeCqw: prepared.sizeCqw,
    backgroundVideo: songBackgroundVideo(prepared.theme, null),
    // Both languages first (owner, 2026-11-05); the LIVE row switches.
    language: "both",
  });
  store.setOverlay("none");
  return true;
}

/** ←/→ on the live song: a cut, like a verse — through a detour and back to
 *  the order after it (`stepSong`). Past its last slide it ends, like a deck
 *  (`endLiveContent`). */
export function advanceSong(direction: 1 | -1, repeat = false): void {
  const { base, setSongPosition } = useProjectionStore.getState();
  if (base?.kind !== "song") return;
  const next = stepSong(base.song, base, direction);
  if (!next && direction === 1 && !repeat) endLiveContent();
  if (!next) return;
  claimLiveIntent();
  setSongPosition(next);
}

/** A slide of the order, from the LIVE grid: leaves any detour. */
export function gotoSongSlide(index: number): void {
  if (useProjectionStore.getState().base?.kind !== "song") return;
  claimLiveIntent();
  useProjectionStore.getState().setSongPosition({ slideIndex: index, detour: null });
}

/** A section's key or button: its next time in the order (`direction` 1),
 *  or its previous one (-1, Shift); a detour when it is not there. Says
 *  whether the song moved. */
export function jumpSong(target: SongJumpTarget, direction: 1 | -1): boolean {
  const { base, setSongPosition } = useProjectionStore.getState();
  if (base?.kind !== "song") return false;
  const next = jumpTo(base.song, base, target, direction);
  if (!next) return false;
  claimLiveIntent();
  setSongPosition(next);
  return true;
}

/** T: the live song's lyrics off the projector — its background stays — or back. */
export function toggleSongLyrics(): void {
  const { base, setLyricsHidden } = useProjectionStore.getState();
  if (base?.kind !== "song") return;
  claimLiveIntent();
  setLyricsHidden(!base.lyricsHidden);
}

/**
 * A plate does not replace `base`: it goes UP over whatever is projected, and
 * replaces only the plate of its own kind (`showPlate`). Everything that makes
 * GO LIVE "send new content" is deliberately skipped — no `beginScene()`
 * (the stage would fade into itself), no rail on the schedule (the content
 * row below keeps it), and BLACK/LOGO stay up: a plate is covered with
 * everything else, and pressing GO LIVE on a name must never uncover the
 * stage behind the operator's back.
 *
 * Nor does it claim the live intent. A deck still converting from an earlier
 * GO LIVE must still land: putting a name over it is not the operator
 * changing their mind about the content (see `liveIntent`).
 *
 * Already up → a no-op, like an audio track that is already sounding: GO LIVE
 * twice must not replay its entrance or restart its count. Says whether the
 * plate is up.
 */
async function goLiveWithPlate(plateId: number): Promise<boolean> {
  const plate = findPlate(useOverlayStore.getState().plates, plateId);
  if (!plate) return false;
  await useDisplayStore.getState().openIfNeeded();
  const store = useProjectionStore.getState();
  if (!store.livePlates.some((live) => live.id === plate.id)) store.showPlate(plate);
  return true;
}

async function goLiveWithPreviewTimer(staged: NonNullable<ReturnType<typeof usePreviewStore.getState>["timerOverlay"]>): Promise<void> {
  await useDisplayStore.getState().openIfNeeded();
  const preview = usePreviewStore.getState();
  if (preview.timerOverlay !== staged) return;
  const { row, sceneId } = staged;
  const utility = useUtilityStore.getState();
  const scene = findScene(utility.scenes, sceneId);
  if (!scene || !isTimerOverlay(scene) || (row && rowIndexOf(row) < 0)) {
    preview.setTimerOverlay(null);
    return;
  }

  // Like a plate, this never claims the content rail, cuts the decoder, or lifts a cover.
  const projection = useProjectionStore.getState();
  if (projection.timerOverlay?.scene.id === sceneId) {
    projection.setTimerOverlayVisibility(sceneId, true);
  } else {
    const now = Date.now();
    const run = utility.run?.sceneId === sceneId ? utility.run : null;
    const clock = run?.started ? run.clock : resumeClock(run?.clock ?? initialClock(scene.tool, scene.config, now), now);
    projection.setTimerOverlay({ scene, clock, started: true, visible: true });
  }
  preview.setTimerOverlay(null);
  if (row) previewFollowingRow(row);
}

function isOverlayRow(item: ProgramItemDTO): boolean {
  if (item.kind === "plate") return true;
  if (item.kind !== "utility") return false;
  const scene = findScene(useUtilityStore.getState().scenes, item.utilitySceneId);
  return scene !== null && isTimerOverlay(scene);
}

/** The plate a preview target puts up, if it is one — straight from the
 *  Overlays list or from a `plate` row of the schedule (`item`). */
function previewedPlateId(target: PreviewTarget, item: ProgramItemDTO | undefined): number | null {
  if (target.kind === "plate") return target.plateId;
  return item?.kind === "plate" ? item.overlayPlateId : null;
}

/** What the row did: changed the picture (`base`), only started a sound (`audio`), or nothing — a deck that won't
 *  open, a missing file, a scene or a song deleted since, an operator who acted meanwhile, or a plate (which only
 *  goes up over it, `goLive()`'s own branch). */
type RowLiveResult = "base" | "audio" | "failed";


async function goLiveWithScheduleItem(
  index: number,
  startSlideIndex: number,
  startAtSeconds: number,
  intent: number,
): Promise<RowLiveResult> {
  const { items } = useProgramStore.getState();
  const item = items[index];
  if (!item) return "failed";
  /** Where that row is NOW: a deck can take seconds to convert, and a row
   *  dropped above it or deleted meanwhile used to put the on-air rail on
   *  whatever row ended up at the old position. */
  const settleRail = () => {
    const at = rowIndexOf(item);
    useProgramStore.getState().setActive(at >= 0 ? at : null);
  };

  switch (item.kind) {
    case "ppt": {
      const live = await goLiveWithDeck(item.mediaAssetId, startSlideIndex, intent);
      if (live) settleRail();
      return live ? "base" : "failed";
    }
    case "media": {
      // Audio never claims the on-air rail — that rail means "this is what's
      // on the projector", and audio never is. Its own "sounding" indicator
      // (schedule-row.tsx) is driven by the audio store instead.
      const result = await goLiveWithMediaAsset(item.mediaAssetId, startAtSeconds, intent, item.id);
      if (result === "base") settleRail();
      return result === "superseded" ? "failed" : result;
    }
    case "bible": {
      // The parallel version's same passage is a lookup in main; anything the
      // operator did meanwhile wins (`liveIntent`).
      const parallel = await scheduleItemParallel(item);
      if (!isCurrentLiveIntent(intent)) return "failed";
      settleRail();
      useAudioStore.getState().setDeckTrack(null);
      // Not driven by projectVerse() — this reference doesn't necessarily
      // belong to the chapter currently loaded in the Bible browser, so any
      // stale live-verse cursor from earlier browsing must not linger until
      // `handLiveItemToTab` (below) loads the row's own chapter there.
      useBibleStore.getState().setCurrentVerseIndex(null);
      useProjectionStore.getState().beginScene();
      useProjectionStore.getState().setBase({
        kind: "bible",
        text: item.text,
        reference: item.reference,
        // The row's own version, which may be gone — the FK is `set null`, so
        // a program saved before a version was deleted keeps its text and its
        // reference and loses only the label.
        versionLabel: bibleVersionLabel(useBibleStore.getState().versions, item.bibleVersionId),
        parallel,
      });
      recordLiveVerse(item);
      useProjectionStore.getState().setOverlay("none");
      const { bibleBookId, chapter, verseFrom, verseTo } = item;
      if (bibleBookId !== null && chapter !== null && verseFrom !== null) {
        useBibleStore.getState().recordRecent(bibleBookId, chapter, verseFrom, verseTo ?? verseFrom);
      }
      void handLiveItemToTab(item);
      return "base";
    }
    case "utility": {
      // The same commit the Utilities panel uses, with the row claiming the
      // rail. `setActive` is inside it rather than here because the scene may
      // be gone — a program saved months ago whose scene was force-deleted
      // since — and a rail lit on a projector that never changed is the kind
      // of lie the monitors exist to prevent.
      return goLiveWithUtilityScene(item.utilitySceneId, index) ? "base" : "failed";
    }
    case "song": {
      const live = await goLiveWithSong(item.songId, startSlideIndex, intent, item.backgroundAssetId);
      if (live) settleRail();
      return live ? "base" : "failed";
    }
    case "plate":
      // Handled before the live intent is claimed — see `goLive()`.
      return "failed";
  }
}

/** Says whether the asset reached the projector, or the speakers. */
async function goLiveWithAsset(
  assetId: number,
  assetKind: AssetKind,
  startSlideIndex: number,
  startAtSeconds: number,
  intent: number,
): Promise<boolean> {
  const result =
    assetKind === "ppt"
      ? (await goLiveWithDeck(assetId, startSlideIndex, intent))
        ? "base"
        : "failed"
      : await goLiveWithMediaAsset(assetId, startAtSeconds, intent);
  // Live content that isn't in the schedule: no row can claim the on-air rail.
  if (result === "base") useProgramStore.getState().setActive(null);
  return result === "base" || result === "audio";
}

/**
 * The schedule's next item that changes the picture, straight to the
 * projector: a video's end set to «next» (`projection.videoEnd`, owner
 * 2026-11-05). A plate or an audio never changes the picture, so it is
 * skipped. False when the live video was not a schedule row (nothing claims
 * the rail), nothing after it shows anything, or that row could not go live
 * (a deck that won't open): the caller's logo, rather than the ended video
 * frozen under a rail. True as well when the operator acted meanwhile — what
 * they did wins over the logo too. PREVIEW moves only when it was left behind (`followChain`).
 */
export async function goLiveWithNextScheduleItem(): Promise<boolean> {
  const { activeIndex, items } = useProgramStore.getState();
  if (activeIndex === null) return false;
  const next = items.findIndex(
    (item, index) =>
      index > activeIndex &&
      !isOverlayRow(item) &&
      !(item.kind === "media" && getCachedMediaAsset(item.mediaAssetId)?.kind === "audio"),
  );
  const row = items[next];
  if (!row) return false;
  const ended = items[activeIndex];
  const intent = claimLiveIntent();
  const live = (await goLiveWithScheduleItem(next, 1, 0, intent)) === "base";
  if (live) followChain(ended, row);
  return live || !isCurrentLiveIntent(intent);
}

/**
 * A standalone audio that played to its end with `projection.audioEnd` set to
 * «next» (owner, 2026-11-09): the schedule row right after the one it was
 * sent from — plates skipped, they make no sound — plays, at the level the
 * ended one had, so a list of background music keeps the operator's volume.
 * Only when that row is an audio too: the offertory's music further down
 * never starts on its own mid-service. Nothing when it was not sent from the
 * schedule, or its row is gone. PREVIEW moves only when it was left behind (`followChain`).
 */
export async function goLiveWithNextScheduleAudio(ended: LiveAudioTrack): Promise<void> {
  if (ended.fromItemId === undefined) return;
  const { items } = useProgramStore.getState();
  // Saving the program gives every row a new id (`adoptSaved`), so then its row
  // is the one with its audio. ponytail: the first such row if the same audio
  // is in the schedule twice and the program was saved while it played.
  const byId = items.findIndex((item) => item.id === ended.fromItemId);
  // Its sound keeps the id it went out with; its row may have moved to a twin since (2026-11-15 audit, D4).
  const playing = ended.assetId === null ? null : survivingAssetId(ended.assetId);
  const from = byId >= 0 ? byId : items.findIndex((item) => item.kind === "media" && item.mediaAssetId === playing);
  if (from < 0) return;
  const next = items.slice(from + 1).find((item) => !isOverlayRow(item));
  if (next?.kind !== "media") return;
  // Observed, never claimed — an audio is not what is on screen; CLEAR during
  // the read below still means silence.
  const intent = currentLiveIntent();
  const asset = await api.library.get(next.mediaAssetId);
  if (asset?.kind !== "audio" || !isCurrentLiveIntent(intent)) return;
  goLiveWithAudioAsset(asset, 0, next.id, ended.volume);
  followChain(items[from], next);
}

/** Whether a preview target is a standalone audio, which goes live without
 *  changing the picture. A schedule row (`item`) only says "media", so its
 *  asset says the kind — already cached, since PREVIEW resolved it to show it. */
function isAudioTarget(target: PreviewTarget, item: ProgramItemDTO | undefined): boolean {
  if (target.kind === "asset") return target.assetKind === "audio";
  return item?.kind === "media" && getCachedMediaAsset(item.mediaAssetId)?.kind === "audio";
}

/** Whether PREVIEW names the deck, the song or the image already on the projector: its row re-selected, or it picked
 *  again from the library or the Songs tab. */
function isAlreadyLive(target: PreviewTarget, item: ProgramItemDTO | undefined): boolean {
  const { base, liveDeck, mediaErrors } = useProjectionStore.getState();
  if (base?.kind === "deck") {
    const deck = target.kind === "asset" && target.assetKind === "ppt" ? target.assetId : item?.kind === "ppt" ? item.mediaAssetId : null;
    // One whose slides stopped drawing (its file edited or gone under it, 410) is sent again, as a failed image is:
    // read again if it changed, refused with the missing-file notice if it went (2026-11-22 audit, RV-2). The slide on
    // air, not the deck: the slot keeps a slide that failed once and was left behind, and with it a hymn picked again
    // went back to PREVIEW's slide with its music at 0:00 (review of the night, RN-1). Its url is the one the projector
    // reports (`output-view.tsx`), a model slide's included: `/<n>/model`.
    const slides = liveDeck?.slides ?? [];
    const onAir = slides[Math.min(Math.max(base.slideIndex, 1), slides.length) - 1];
    const failed =
      onAir !== undefined && mediaErrors[mediaErrorKey({ kind: "scene" })]?.url === (onAir.modelUrl ?? onAir.url);
    return !failed && deck === survivingAssetId(base.assetId);
  }
  if (base?.kind === "song") {
    const song = target.kind === "song" ? target.songId : item?.kind === "song" ? item.songId : null;
    const background = item?.kind === "song" ? item.backgroundAssetId : undefined;
    const onAir = base.backgroundOverride?.assetId;
    return song === base.songId &&
      (background === undefined ? onAir === undefined : onAir !== undefined && survivingAssetId(background) === survivingAssetId(onAir));
  }
  // An image sent again faded into itself: the same file in a later row, or picked again from the library. One
  // that failed to load is sent again, the operator's retry, as a failed video is.
  if (base?.kind === "image") {
    const image = target.kind === "asset" && target.assetKind === "image" ? target.assetId : item?.kind === "media" ? item.mediaAssetId : null;
    const failed = mediaErrors[mediaErrorKey({ kind: "scene" })]?.url === assetUrl(base.assetId);
    return !failed && image === survivingAssetId(base.assetId);
  }
  return false;
}

/**
 * Stage two: send whatever is in the preview pane to the projector. The single
 * implementation behind the GO LIVE button, the Enter shortcut and
 * double-clicking a row, a tile or a verse — so all four can never diverge.
 * What reached the projector (or the speakers) leaves PREVIEW (`dropSentPreview`), or a schedule row leaves the next
 * one there.
 */
/** The send currently in flight, by the preview it pinned. A second press on
 *  the SAME target while it is still converting/opening — GO LIVE
 *  double-clicked, Enter pressed again because nothing seemed to happen —
 *  is a duplicate of a send already on its way, not a new intention: it must
 *  not start a second read whose landing could take whatever PREVIEW moved
 *  on to in the meantime. A different target is untouched and supersedes
 *  through `liveIntent` as always. */
let goLiveInFlight: {
  target: PreviewTarget | null;
  slideIndex: number;
  timerOverlay: ReturnType<typeof usePreviewStore.getState>["timerOverlay"];
  songId: number | null;
} | null = null;

export async function goLive(activatedSong?: ResolvedSong): Promise<void> {
  const { slideIndex, target, timerOverlay } = usePreviewStore.getState();
  const songId = activatedSong?.id ?? null;
  if (
    goLiveInFlight !== null &&
    goLiveInFlight.target === target &&
    goLiveInFlight.slideIndex === slideIndex &&
    goLiveInFlight.timerOverlay === timerOverlay &&
    goLiveInFlight.songId === songId
  ) {
    return;
  }
  const flight = { target, slideIndex, timerOverlay, songId };
  goLiveInFlight = flight;
  try {
    await goLiveOnce(activatedSong);
  } finally {
    if (goLiveInFlight === flight) goLiveInFlight = null;
  }
}

async function goLiveOnce(activatedSong?: ResolvedSong): Promise<void> {
  const { slideIndex, target, timerOverlay } = usePreviewStore.getState();
  if (!activatedSong) {
    if (previewJustTookItself()) return;
    if (timerOverlay !== null) return goLiveWithPreviewTimer(timerOverlay);
  }
  if (!target) return;
  const positionSeconds = previewReachedEnd() ? 0 : usePreviewStore.getState().positionSeconds;
  // Everything PREVIEW names is pinned here, before the first `await`: the operator keeps working while the
  // projector opens (up to 5 s), and the row clicked meanwhile used to be what went out (2026-11-15 audit, A5).
  const item = target.kind === "scheduleItem" ? previewedScheduleItem() : undefined;
  if (target.kind === "scheduleItem" && !item) return;
  if (activatedSong) {
    const songId = target.kind === "song" ? target.songId : item?.kind === "song" ? item.songId : null;
    if (songId !== activatedSong.id) return;
    const { base } = useProjectionStore.getState();
    if (base?.kind === "song" && isAlreadyLive(target, item)) {
      // Continue the on-air song at the equivalent lyric, including a different Live language.
      gotoSongSlide(sameSlideIn(activatedSong, slideIndex, base.song));
      return;
    }
  }
  const { verses } = useBibleStore.getState();

  const plateId = previewedPlateId(target, item);
  if (plateId !== null) {
    if (await goLiveWithPlate(plateId)) dropSentPreview(target, item);
    return;
  }

  // A verse that is not in the loaded chapter any more has nothing to send.
  // Checked before any side effect: past this point the verse branch clears
  // the rail, cuts the deck's music and lifts BLACK/LOGO — and then
  // `projectVerse` would have done nothing.
  if (target.kind === "verse" && !verses[target.verseIndex]) return;

  // Claimed before the first `await` below, so this press supersedes anything
  // still in flight — typically an earlier GO LIVE on a deck that is still
  // converting — and is in turn superseded by whatever the operator does
  // next. See `liveIntent`. Except an audio, which is never what is on
  // screen: sending the accompaniment while the hymn's deck converts used to
  // drop the deck's commit for good. It only observes the intent.
  const intent = isAudioTarget(target, item) ? currentLiveIntent() : claimLiveIntent();

  // `beginScene()` is NOT called here at the top: `goLiveWithDeck`/
  // `goLiveWithMediaAsset` below can fail (asset missing, deck not yet
  // converted) or resolve to an audio-only track that never touches `base` —
  // none of those actually change what the projector shows. Each branch
  // calls `beginScene()` itself, right at its own commit point, so an epoch
  // is only ever spent on a push that really changes the picture.

  // Whatever the preview video was doing, it stops the moment its file goes
  // live — the projector picks up from `positionSeconds` below, so there is
  // never more than one active decode of the same file at once.
  stopPreviewPlayback();

  // If nothing is projected yet, the very act of going live is what turns the
  // projector on — the app itself never opens it on launch any more.
  await useDisplayStore.getState().openIfNeeded();
  // Opening the projector is an IPC round-trip of its own, and the verse
  // branch below commits with no further await — so it is checked here rather
  // than inside each branch.
  if (!isCurrentLiveIntent(intent)) return;

  const row = target.kind === "verse" ? target.row : item;
  if (await sendPreviewed(target, item, verses, slideIndex, positionSeconds, intent)) {
    // An explicit lyric activation leaves an independently staged countdown in Preview.
    if (!activatedSong || usePreviewStore.getState().timerOverlay === null) dropSentPreview(target, row);
  }
}

/** GO LIVE on what is already live under NEGRO or LOGO: uncovered with a fade, as B, L and VIVO do; it was a cut
 *  (owner, 2026-11-16, audit U17). Nothing when it is not covered: a fade between the same pictures would flash. */
function uncoverLive(): void {
  const store = useProjectionStore.getState();
  if (store.overlay === "none") return;
  store.beginScene();
  store.setOverlay("none");
}

/** `goLive()`'s commit, by what PREVIEW named before the projector opened. Says whether it reached the projector or
 *  the speakers. */
async function sendPreviewed(
  target: PreviewTarget,
  item: ProgramItemDTO | undefined,
  verses: readonly unknown[],
  slideIndex: number,
  positionSeconds: number,
  intent: number,
): Promise<boolean> {
  // The deck, the song or the image already on air, picked again: only uncovered, never sent again. That took the hymn
  // back to its first slide and its music to 0:00 (2026-11-15 audit, A3), as a video's own check does. «Reiniciar»
  // starts it over and both grids jump. Sent from another row of the same file, that row takes the rail.
  if (isAlreadyLive(target, item)) {
    const at = item ? rowIndexOf(item) : -1;
    if (at >= 0) useProgramStore.getState().setActive(at);
    uncoverLive();
    return true;
  }
  switch (target.kind) {
    case "scheduleItem": {
      // Where that row is NOW: rows moved or added during the wait shifted its index.
      const index = item ? rowIndexOf(item) : -1;
      return index >= 0 && (await goLiveWithScheduleItem(index, slideIndex, positionSeconds, intent)) !== "failed";
    }
    case "asset":
      return goLiveWithAsset(target.assetId, target.assetKind, slideIndex, positionSeconds, intent);
    case "verse": {
      // An index into the chapter loaded when it was pressed: another chapter browsed meanwhile makes it another verse.
      if (useBibleStore.getState().verses !== verses) return false;
      useAudioStore.getState().setDeckTrack(null);
      useProjectionStore.getState().beginScene();
      projectVerse(target.verseIndex);
      // After `projectVerse`, which takes the rail down: a verse walked out of a Bible row is still that row's.
      const at = target.row ? rowIndexOf(target.row) : -1;
      useProgramStore.getState().setActive(at >= 0 ? at : null);
      useProjectionStore.getState().setOverlay("none");
      return true;
    }
    case "utility":
      return goLiveWithUtilityScene(target.sceneId, null);
    case "song": {
      // Not in the schedule: no row may claim the rail.
      const live = await goLiveWithSong(target.songId, slideIndex, intent);
      if (live) useProgramStore.getState().setActive(null);
      return live;
    }
    case "plate":
      // Handled in `goLive()`, before the live intent is claimed.
      return false;
  }
}

/**
 * The way back from a wrong send: whatever was on the projector just before
 * the current content (`previousBase` in the projection store) goes back on —
 * at the slide or verse position it had reached, with its deck's music
 * restarted when it had any, and uncovered like every send. The content it
 * replaces becomes the new way back, so a second press returns to it: the
 * round trip stays deliberate instead of losing the accidental send.
 *
 * A button's action, not a shortcut's (owner's rule for this surface: simple
 * first — the LIVE header button is there; no new letter to learn). False,
 * with nothing changed, when there is nothing to go back to.
 */
export async function returnToPrevious(): Promise<boolean> {
  const before = useProjectionStore.getState();
  const target = before.previousBase;
  if (!target) return false;
  if (
    target.kind === "deck" &&
    (before.previousLiveDeck === null || before.previousLiveDeck.assetId !== target.assetId)
  ) {
    return false;
  }
  const intent = claimLiveIntent();
  await useDisplayStore.getState().openIfNeeded();
  if (!isCurrentLiveIntent(intent)) return false;
  const store = useProjectionStore.getState();
  if (store.previousBase !== target) return false;
  store.beginScene();
  if (!store.restorePrevious()) return false;

  // The deck's own music was cut when it was replaced; coming back starts it
  // (from the top — its place was the slide's, not a remembered timestamp),
  // and anything else coming back takes the deck track down with it, exactly
  // as its own send would.
  if (target.kind === "deck") {
    const liveDeck = useProjectionStore.getState().liveDeck;
    useAudioStore.getState().setDeckTrack(
      liveDeck?.soundtrack
        ? {
            url: liveDeck.soundtrack.url,
            epoch: useProjectionStore.getState().soundtrackEpoch,
            paused: false,
            startAtSeconds: 0,
            label: "",
            volume: defaultMediaVolume(),
            loop: false,
          }
        : null,
    );
  } else {
    useAudioStore.getState().setDeckTrack(null);
  }
  // No row may claim the rail for a return: which row the previous content
  // came from is not remembered, and a rail lit on the wrong row is a monitor
  // lying. The Bible cursor follows the verse when it is still in the loaded
  // chapter, and is let go otherwise.
  useProgramStore.getState().setActive(null);
  if (target.kind === "bible") {
    const verseNumber = /:(\d+)$/.exec(target.reference)?.[1];
    const verses = useBibleStore.getState().verses;
    const at = verseNumber ? verses.findIndex((v) => v.verse === Number(verseNumber)) : -1;
    useBibleStore.getState().setCurrentVerseIndex(at >= 0 ? at : null);
  } else {
    useBibleStore.getState().setCurrentVerseIndex(null);
  }
  return true;
}

/** Takes everything off the projector — the CLEAR row in Settings ->
 *  Live content (it is destructive, so it does not sit in the toolbar).
 *  The projection
 *  window is never hidden, so "nothing live" is just the logo output. Cuts
 *  every audio track too, not just the deck's — CLEAR means silence. */
export function clearLive(): void {
  claimLiveIntent();
  const store = useProjectionStore.getState();
  store.setTimerOverlay(null);
  store.beginScene();
  store.setOverlay("none");
  store.setBase(null);
  store.setLiveDeck(null);
  useProgramStore.getState().setActive(null);
  useBibleStore.getState().setCurrentVerseIndex(null);
  useAudioStore.getState().clear();
}

/** Synchronous: the slide cursor lives in the store and flows out through
 *  `selectOutput`, so there is no IPC round-trip to wait on any more. A step
 *  past the last slide ends the deck (`endLiveContent`) — never on a held key's
 *  repeat, or holding → on the last slide would run through the next item. */
export function advanceSlide(direction: 1 | -1, repeat = false): void {
  const { base, liveDeck, setSlideIndex } = useProjectionStore.getState();
  if (base?.kind !== "deck" || !liveDeck) return;
  const next = base.slideIndex + direction;
  if (next > liveDeck.slides.length && !repeat) endLiveContent();
  if (next < 1 || next > liveDeck.slides.length) return;
  // Claimed here and not at the top: a keypress that bails out above changed
  // nothing on the projector, so it must not cancel a conversion in flight.
  claimLiveIntent();
  setSlideIndex(next);
  notifyManualNavigation();
}

export function gotoSlide(index: number): void {
  const { base, liveDeck, setSlideIndex } = useProjectionStore.getState();
  if (base?.kind !== "deck" || !liveDeck) return;
  claimLiveIntent();
  setSlideIndex(index);
  notifyManualNavigation();
}

/**
 * What the live deck or song does at its end (`projection.deckEnd` /
 * `projection.songEnd`, owner 2026-11-09): a deck that finished advancing on
 * its own (`end-of-playback.ts`), or the operator stepping past the last
 * slide. «next» under BLACK/LOGO only clears, as before the setting: going
 * live lifts the cover, and nobody asked to uncover the projector.
 */
export function endLiveContent(): void {
  const song = useProjectionStore.getState().base?.kind === "song";
  const action = useSettingsStore.getState().settings[song ? "projection.songEnd" : "projection.deckEnd"];
  if (action === "logo" || action === "black") clearBaseContentUnder(action);
  if (action === "loop") {
    if (song) gotoSongSlide(1);
    else restartDeck();
  }
  if (action !== "next") return;
  if (useProjectionStore.getState().overlay !== "none") clearBaseContent();
  else void goLiveWithNextScheduleItem().then((moved) => moved || clearBaseContent());
}

/** Clears just what's on the projector right now — a live video, PPT deck or
 *  image — back to nothing, via each row's own delete button. Unlike
 *  `clearLive` (the CLEAR button), it never touches independent audio
 *  tracks: deleting the video shouldn't silence a soundtrack playing
 *  alongside it.
 *
 *  BLACK/LOGO are unaffected on purpose: `selectOutputWithoutUnderlay` shows
 *  black/the logo regardless of `base` while either is up, so deleting
 *  what's underneath is invisible to the congregation — the operator stays
 *  exactly where they were, nothing to fade. Only `overlay === "none"` (the
 *  live content itself was on screen) actually loses something visible, so
 *  only that case begins a new scene and forces the overlay to LOGO — with
 *  no base left, BLACK/LOGO/LIVE would otherwise keep showing LIVE selected
 *  while the projector is actually rendering the logo fallback. */
export function clearBaseContent(): void {
  clearBaseContentUnder("logo");
}

/** `clearBaseContent`, with what goes over the cleared stage: LOGO (black
 *  without one), or BLACK when the operator chose it for a video's end
 *  (`projection.videoEnd`). Its own function because `clearBaseContent` is
 *  handed straight to `onClick`, which would pass the click as the cover. */
export function clearBaseContentUnder(cover: "logo" | "black"): void {
  // Claimed even when this runs unattended (`end-of-playback.ts`, a video that
  // reached its end): the rule is about the projector changing, not about who
  // changed it, and a deck landing on top of an auto-cleared stage is exactly
  // as unexplainable to the operator as one landing on top of BLACK.
  claimLiveIntent();
  const store = useProjectionStore.getState();
  const wasLive = store.overlay === "none";
  if (wasLive) store.beginScene();
  store.setBase(null);
  store.setLiveDeck(null);
  if (wasLive) store.setOverlay(cover);
  useAudioStore.getState().setDeckTrack(null);
  useProgramStore.getState().setActive(null);
  // Otherwise the Bible browser would keep showing the deleted verse as
  // on-air (bible-browser.tsx reads this independently of `base`) — the same
  // reason clearLive() resets it.
  useBibleStore.getState().setCurrentVerseIndex(null);
}

/** Toggles BLACK/LOGO — shared by the status-bar buttons and the B/L
 *  shortcuts so there's one definition of "toggle" (press again to clear).
 *  What plays under it — a video, a deck's soundtrack and its auto-advance —
 *  pauses and keeps its place (since 2026-09-09); a standalone audio track
 *  keeps sounding. Also opens the projection window on demand, the same as
 *  `goLive()`. */
export async function toggleOverlay(kind: Extract<OverlayState, "black" | "logo">): Promise<void> {
  claimLiveIntent();
  // A projector closed under a cover, opened again by its button, shows that cover: toggling there uncovered what
  // was live, a video with its sound (review of 2026-11-16, after the buttons began to toggle).
  const wasOpen = useProjectionStore.getState().presentationOpen;
  await useDisplayStore.getState().openIfNeeded();
  const { base, beginScene, overlay, setOverlay } = useProjectionStore.getState();
  const next = wasOpen && overlay === kind ? "none" : kind;
  if (next === overlay) return;
  // With nothing live, LOGO and «uncovered» are the same picture (the resting logo): a scene between them flashed
  // under «fade through black».
  if (!(base === null && next !== "black" && overlay !== "black")) beginScene();
  setOverlay(next);
}

/** The VIVO button: forces «uncovered» (never a toggle). LOGO and NEGRO toggle like L and B since 2026-11-16
 *  (owner: a second press of the button did nothing while the key uncovered). Opens the projection window on
 *  demand, same as `goLive()`, and begins a new scene so it fades like every other "send something new" action. */
export async function setOverlayDirect(kind: OverlayState): Promise<void> {
  // Claimed before the early return below, unlike `advanceSlide`: pressing
  // LOGO while the logo is already up changes no pixels, but it is still the
  // operator saying "keep showing this", and a deck that finished converting
  // must not overrule it.
  claimLiveIntent();
  await useDisplayStore.getState().openIfNeeded();
  const store = useProjectionStore.getState();
  // Pressing a button for the state that's already showing must not fade —
  // there is nothing to fade between, and under "fade through black" it would
  // flash the whole scene out and back in for no visible change.
  if (store.overlay === kind) return;
  store.beginScene();
  store.setOverlay(kind);
}
