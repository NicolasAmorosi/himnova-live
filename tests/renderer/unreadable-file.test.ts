/**
 * A USB stick pulled out with its file on air is said in a toast, once per cut (2026-12-22 review, RB-08): Chromium
 * held a still picture for almost four minutes before its error, and the media engine took the cut for the end of the
 * video and went on to the next row, both without a word. Said wrong it would be worse than not said, so most of this
 * is what must say nothing.
 */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { startProjectionEffects } from "@renderer/effects/projection-sync";
import { resolveSong } from "@renderer/stores/song.store";
import { useAudioStore } from "@renderer/stores/audio.store";
import { selectOutputMemo, useProjectionStore } from "@renderer/stores/projection.store";
import { useSettingsStore } from "@renderer/stores/settings.store";
import { toast } from "@renderer/lib/toast";
import { useToastStore } from "@renderer/stores/toast.store";
import { t } from "@renderer/lib/i18n/i18n-provider";
import type { IpcEventName, IpcEvents } from "@shared/ipc/contract";
import { parseLyrics } from "@shared/song-text";
import type { MediaStatus } from "@shared/types/projection";
import { DEFAULT_SETTINGS } from "@shared/types/settings";
import { DEFAULT_SONG_THEME, type SongTheme } from "@shared/types/song";
import { assetUrl, engineAssetUrl, linkedAudioUrl } from "@shared/urls";

const handlers = new Map<IpcEventName, (payload: unknown) => void>();
const emit = <E extends IpcEventName>(event: E, payload: IpcEvents[E]): void => handlers.get(event)?.(payload);
/** The files whose disk is gone: what a `HEAD` in main answers 410 for. */
const gone = new Set<string>();
const look = vi.fn((url: string) => Promise.resolve({ status: gone.has(url) ? 410 : 200 }));
const settle = () => vi.advanceTimersByTimeAsync(0);
const said = () => useToastStore.getState().toasts.map((toast) => toast.message);
const notice = (name: string) => t("media.unreadableToast", { name });

const initialProjection = useProjectionStore.getState();
const initialAudio = useAudioStore.getState();
let stop: () => void = () => undefined;
let clock = Date.now();
beforeEach(() => {
  // An hour apart, so one test's cut is never the next one's.
  vi.useFakeTimers({ now: (clock += 3_600_000) });
  (window as unknown as { worship: unknown }).worship = {
    invoke: (channel: string, req?: { id: number }) =>
      Promise.resolve({ ok: true, data: channel === "library:get" ? { id: req!.id, kind: "video", name: `file ${req!.id}` } : null }),
    on: (event: IpcEventName, callback: (payload: unknown) => void) => {
      handlers.set(event, callback);
      return () => handlers.delete(event);
    },
  };
  vi.stubGlobal("fetch", look);
  look.mockClear();
  gone.clear();
  useProjectionStore.setState(initialProjection, true);
  useAudioStore.setState(initialAudio, true);
  useSettingsStore.setState({ settings: DEFAULT_SETTINGS });
  useToastStore.setState({ toasts: [] });
  stop = startProjectionEffects();
});
afterEach(() => {
  stop();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const videoLive = (url: string, epoch = 1) =>
  useProjectionStore.getState().setBase({ kind: "video", assetId: 5, url, epoch, startAtSeconds: 0 });
const status = (currentTimeSeconds: number, more: Partial<MediaStatus> = {}) =>
  emit("media-status", { target: { kind: "video" }, epoch: 1, currentTimeSeconds, durationSeconds: 30, paused: false, ended: false, ...more });

test("a read that fails under the live video is said once, however long Chromium retries, and changes nothing live", async () => {
  videoLive(assetUrl(5));
  const before = selectOutputMemo(useProjectionStore.getState());
  const push = vi.spyOn(toast, "warning");
  for (let second = 0; second < 230; second += 1) {
    emit("media-read-failed", { url: assetUrl(5) });
    await vi.advanceTimersByTimeAsync(1000);
    // The first one is said at once.
    if (second === 0) expect(said()).toEqual([notice("file 5")]);
  }
  // Fails if a retry is taken for another cut, at any second of the four minutes.
  expect(push).toHaveBeenCalledTimes(1);
  // Fails if the notice reaches the room or sticks: the output is the same object, and no error is left standing.
  expect(selectOutputMemo(useProjectionStore.getState())).toBe(before);
  expect(useProjectionStore.getState().mediaErrors).toEqual({});

  // The stick was back for a while, and goes again.
  await vi.advanceTimersByTimeAsync(120_000);
  emit("media-read-failed", { url: assetUrl(5) });
  await settle();
  expect(said()).toEqual([notice("file 5")]);
});

test("a file that is not live says nothing, and is said if it goes live and still fails", async () => {
  videoLive(assetUrl(5));
  // PREVIEW's file, a tile's thumbnail of the live one.
  emit("media-read-failed", { url: assetUrl(6) });
  emit("media-read-failed", { url: `${assetUrl(5)}/thumb?v=1` });
  await settle();
  expect(said()).toEqual([]);
  // Fails if what was heard before GO LIVE counts as said.
  videoLive(assetUrl(6), 2);
  emit("media-read-failed", { url: assetUrl(6) });
  await settle();
  expect(said()).toEqual([notice("file 5")]);
});

test("the live audio, a deck's linked music and a song's video background are said too", async () => {
  const track = { epoch: 1, paused: false, startAtSeconds: 0, volume: 1, loop: false };
  useAudioStore.getState().addTrack({ ...track, trackId: "asset:7:1", source: "asset", assetId: 7, label: "Preludio", url: assetUrl(7) });
  useAudioStore.getState().setDeckTrack({ ...track, url: linkedAudioUrl(8), label: "Himno 8" });
  const theme: SongTheme = { ...DEFAULT_SONG_THEME, background: { kind: "video", assetId: 9, fit: "cover" } };
  const { sections } = parseLyrics("Sublime gracia", "es");
  const song = { id: 1, title: "Sublime gracia", number: null, authors: null, copyright: null, ccliNumber: null, notes: null, sections, order: [], themeId: null, sourceFolder: null, file: null, updatedAt: 1 };
  useProjectionStore.getState().setBase({
    kind: "song",
    songId: 1,
    song: resolveSong(song, theme, null),
    slideIndex: 1,
    detour: null,
    lyricsHidden: false,
    enterSeq: 0,
    theme,
    sizeCqw: 4.2,
    backgroundVideo: { url: assetUrl(9), epoch: 1 },
    language: "both",
  });
  for (const url of [assetUrl(7), linkedAudioUrl(8), assetUrl(9)]) emit("media-read-failed", { url });
  await settle();
  expect(said().sort()).toEqual([notice("Preludio"), notice("Himno 8"), notice("file 9")].sort());
});

test("an engine video cut short is said although its end has already taken it off the air", async () => {
  gone.add(assetUrl(5));
  videoLive(engineAssetUrl(5));
  status(6);
  status(6.4, { ended: true });
  // «Al terminar» goes on as it did: the owner approved a notice, nothing else.
  expect(useProjectionStore.getState().base).toBeNull();
  await settle();
  // Fails if what is live is asked after the store hears of the end, or once the look at the file is back.
  expect(said()).toEqual([notice("file 5")]);
});

test("held on its last frame, the end is said once and the file looked at once", async () => {
  gone.add(assetUrl(5));
  useProjectionStore.getState().setVideoEnd("hold");
  videoLive(engineAssetUrl(5));
  const push = vi.spyOn(toast, "warning");
  // Two minutes held: its engine goes on saying it ended.
  for (let i = 0; i < 480; i += 1) {
    status(6.4, { ended: true, paused: i > 0 });
    await vi.advanceTimersByTimeAsync(250);
  }
  expect(push).toHaveBeenCalledTimes(1);
  expect(look).toHaveBeenCalledTimes(1);
});

test("a looping engine video that starts over from a gone file is said: it stands still at 0, and never ends", async () => {
  gone.add(assetUrl(5));
  useProjectionStore.getState().setVideoEnd("loop");
  videoLive(engineAssetUrl(5));
  status(6.3);
  status(0);
  status(0);
  await vi.advanceTimersByTimeAsync(1000);
  expect(said()).toEqual([notice("file 5")]);
});

test("a file renamed on air, which the engine plays on from the one it has open, says nothing when it loops or jumps back", async () => {
  gone.add(assetUrl(5));
  useProjectionStore.getState().setVideoEnd("loop");
  videoLive(engineAssetUrl(5));
  for (const [from, to] of [[29.9, 0], [20, 4]] as const) {
    status(from);
    status(to);
    await vi.advanceTimersByTimeAsync(250);
    status(to + 0.25);
    await vi.advanceTimersByTimeAsync(1000);
  }
  // Fails if the file being gone is enough: the room lost nothing.
  expect(look).toHaveBeenCalledTimes(2);
  expect(said()).toEqual([]);
});

test("a jump back into a cut, which ends the video at once, is said", async () => {
  gone.add(assetUrl(5));
  videoLive(engineAssetUrl(5));
  status(20);
  status(4);
  await settle();
  status(4.3, { ended: true });
  await vi.advanceTimersByTimeAsync(1000);
  expect(said()).toEqual([notice("file 5")]);
});

test("jumps back over a share that does not answer look at the file once at a time", async () => {
  let answer = (_: { status: number }): void => undefined;
  look.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
  videoLive(engineAssetUrl(5));
  for (let at = 20; at > 0; at -= 1) status(at);
  // Fails if each jump holds a thread of main's: four of them stop every file the projector reads.
  expect(look).toHaveBeenCalledTimes(1);
  answer({ status: 200 });
  await settle();
  status(0);
  await settle();
  expect(look).toHaveBeenCalledTimes(2);
  expect(said()).toEqual([]);
});

test("an engine audio cut short is said by its label", async () => {
  gone.add(assetUrl(7));
  const trackId = "asset:7:1";
  useAudioStore.getState().addTrack({
    trackId, source: "asset", assetId: 7, label: "Preludio", url: engineAssetUrl(7), epoch: 1, paused: false, startAtSeconds: 0, volume: 1, loop: false,
  });
  emit("media-status", { target: { kind: "audio", trackId }, epoch: 1, currentTimeSeconds: 7, durationSeconds: 30, paused: false, ended: true });
  expect(useAudioStore.getState().tracks).toEqual([]);
  await settle();
  expect(said()).toEqual([notice("Preludio")]);
});

test("an end of a duration nobody knows is said when the file is gone", async () => {
  gone.add(assetUrl(5));
  videoLive(engineAssetUrl(5));
  status(12, { ended: true, durationSeconds: 0 });
  await settle();
  expect(said()).toEqual([notice("file 5")]);
});

test.each([
  ["a duration the file declares wrong, or a video the operator trimmed", () => status(12, { ended: true })],
  ["a duration nobody knows", () => status(12, { ended: true, durationSeconds: 0 })],
  ["a jump to the end", () => (status(3), status(30, { ended: true }))],
  ["an end that comes before the position reaches the jump", () => (status(3), status(3, { ended: true }))],
  ["a loop", () => (status(29.9), status(0.1))],
  ["a jump back", () => (status(20), status(4))],
])("with the file there, %s says nothing", async (_what, play) => {
  useProjectionStore.getState().setVideoEnd("hold");
  videoLive(engineAssetUrl(5));
  play();
  await settle();
  expect(said()).toEqual([]);
});

test("the disk gone once the video has played whole, or under an end of another playback, says nothing", async () => {
  gone.add(assetUrl(5));
  videoLive(engineAssetUrl(5));
  status(29.9, { ended: true });
  await settle();
  videoLive(engineAssetUrl(5), 2);
  status(1, { epoch: 2 });
  status(6, { ended: true });
  await settle();
  expect(said()).toEqual([]);
  expect(look).not.toHaveBeenCalled();
});
