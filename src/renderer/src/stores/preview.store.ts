import { create } from "zustand";
import type { AssetKind } from "@shared/constants";
import type { ProgramItemDTO } from "@shared/types/program";
import { previewKeepsLevel } from "@renderer/lib/hooks/use-audio-outputs";
import { useAudioRouteStore } from "@renderer/stores/audio-route.store";

/**
 * What the operator is *looking at*, which in the EasyWorship two-stage flow is
 * never the same thing as what is on the projector. It can be a schedule item,
 * a scripture verse or a library asset that isn't in the schedule at all — the
 * resource panel previews without adding.
 */
export type PreviewTarget =
  /** The schedule row that is selected — `program.store`'s `selectedIndex`,
   *  deliberately not a copy of it. A copy is what this used to hold, and
   *  nothing remapped it: moving, inserting or removing a row shifted the
   *  selection (the program store keeps its cursors right) while the preview
   *  stayed on the old POSITION. That left one row highlighted and a
   *  different one in PREVIEW, which is what Enter then sent to the projector
   *  (2026-10-14 rehearsal). `previewedScheduleItem()` resolves it. */
  | { kind: "scheduleItem" }
  /** A verse of the loaded chapter. `row`: the schedule's Bible row it was walked out of with ↓ (`previewItemVerse`),
   *  whose verse it still is (owner, 2026-11-22): sent, it takes that row's rail and leaves the row under it. */
  | { kind: "verse"; verseIndex: number; row?: ProgramItemDTO }
  | { kind: "asset"; assetId: number; assetKind: AssetKind }
  /** A saved utility scene (a countdown, the clock, a stopwatch). Only its id
   *  — unlike the live `base`, a preview target is re-resolved on every render
   *  anyway, so holding a copy of the scene here would just be a copy that can
   *  go stale while the operator edits it. */
  | { kind: "utility"; sceneId: number }
  /** A saved overlay plate, re-resolved on every render for the same reason.
   *  The preview monitor draws it over what is LIVE, not over black: what
   *  the operator checks is how it will look in the room. */
  | { kind: "plate"; plateId: number }
  /** A song of the library, re-resolved on every render like a scene. Its
   *  slides are walked with `slideIndex`, like a deck's. */
  | { kind: "song"; songId: number };

type PreviewStoreState = {
  /** 1-based cursor inside the previewed deck, independent of the live one. */
  slideIndex: number;
  target: PreviewTarget | null;
  timerOverlay: { sceneId: number; row?: ProgramItemDTO } | null;
  setTimerOverlay: (overlay: PreviewStoreState["timerOverlay"]) => void;
  /** For a video/audio target: where the preview currently is. Doubles as
   *  where GO LIVE should start it — the same value whether the preview is
   *  paused (the old "pick a start point" flow) or was actually playing.
   *  Kept updated live by `use-preview-media-status.ts` while a video plays;
   *  for audio it only ever moves via the scrubber, exactly as before. */
  positionSeconds: number;
  /** Declarative — a preview video plays only while this is true, and only a
   *  click on the preview media bar's own play button ever sets it. Never
   *  autoplay: the preview target changes on every library click, and
   *  spinning up/tearing down a decoder on each one is the exact pattern
   *  that produces PIPELINE_ERROR_DECODE on macOS (see LiveVideo/videoUnderlay).
   *  This never reaches `projection.store` — it's local to the control
   *  window and never crosses IPC. */
  playing: boolean;
  loop: boolean;
  /** Reported by the real preview `<video>` element once its metadata loads;
   *  0 until then (and always 0 for audio, which still uses the detached
   *  `useMediaDuration` probe instead). */
  durationSeconds: number;
  /** 0..1, what PREVIEW sounds at: its video, its audio, a deck's music
   *  (owner, 2026-11-05: «todo como en vivo pero con el volumen a 0»). Back to
   *  0 with every new target, so nothing ever sounds there by surprise, unless
   *  PREVIEW plays through another device than LIVE: then it keeps the level
   *  the operator left (owner, 2026-11-25, `previewKeepsLevel`), for the
   *  session only, and drops to 0 the moment the two outputs become one
   *  (`effects/audio-route.ts`). Nothing plays by itself either way. */
  volume: number;

  clear: () => void;
  setSlideIndex: (index: number) => void;
  setTarget: (target: PreviewTarget) => void;
  setPositionSeconds: (seconds: number) => void;
  setPlaying: (playing: boolean) => void;
  toggleLoop: () => void;
  setDurationSeconds: (seconds: number) => void;
  setVolume: (volume: number) => void;
};

/** What a new target (or none) leaves PREVIEW's volume at. */
const nextVolume = (volume: number): number => (previewKeepsLevel(useAudioRouteStore.getState()) ? volume : 0);

export const usePreviewStore = create<PreviewStoreState>((set) => ({
  slideIndex: 1,
  target: null,
  timerOverlay: null,
  setTimerOverlay: (timerOverlay) => set({ timerOverlay }),
  positionSeconds: 0,
  playing: false,
  loop: false,
  durationSeconds: 0,
  volume: 0,

  clear: () =>
    set((s) => ({
      target: null,
      timerOverlay: null,
      slideIndex: 1,
      positionSeconds: 0,
      playing: false,
      loop: false,
      durationSeconds: 0,
      volume: nextVolume(s.volume),
    })),
  setSlideIndex: (slideIndex) => set({ slideIndex: Math.max(1, slideIndex) }),
  // A new target always starts at its first slide/verse and its own beginning,
  // paused — never autoplay on a fresh selection.
  setTarget: (target) =>
    set((s) => ({
      target,
      timerOverlay: null,
      slideIndex: 1,
      positionSeconds: 0,
      playing: false,
      loop: false,
      durationSeconds: 0,
      volume: nextVolume(s.volume),
    })),
  setPositionSeconds: (seconds) => set({ positionSeconds: Math.max(0, seconds) }),
  setPlaying: (playing) => set({ playing }),
  toggleLoop: () => set((state) => ({ loop: !state.loop })),
  setDurationSeconds: (seconds) => set({ durationSeconds: Math.max(0, seconds) }),
  setVolume: (volume) => set({ volume: Math.min(1, Math.max(0, volume)) }),
}));
