/**
 * What main does when a live engine session stands still. Its position is that of the picture on screen, so a video that
 * holds one is left alone and only audio is sought. A song's video background may have lost its file (a USB stick pulled
 * out: the loop starts over and finds nothing); its position goes to no one, so main looks at the file and says so
 * (`media-read-failed`, the notice `effects/unreadable-file.ts` already gives for Chromium's). The engine process is
 * outside this suite: only the status lines it would write are told here.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeEach, expect, test, vi } from "vitest";
import type { BrowserWindow } from "electron";
import { INSTANT_TRANSITION, type AudioTrackPush, type ProjectionOutput } from "@shared/types/projection";
import { engineAssetUrl } from "@shared/urls";
import { ENGINE_STALL_MS } from "../../src/main/media/live-engine-state";

type Status = { time: number; duration: number; paused: boolean; ended: boolean };
const h = vi.hoisted(() => ({ file: "", said: null as ((status: Status) => void) | null, seeks: [] as number[], paused: [] as boolean[], broadcast: vi.fn() }));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "engine-stands-still-"));
h.file = path.join(dir, "background.avi");

vi.mock("../../src/main/media/media-engine", () => ({
  takeEngine: () => ({
    load: (_opts: unknown, _key: string, events: { status?: (status: Status) => void }) => (h.said = events.status ?? null),
    seek: (at: number) => h.seeks.push(at),
    setPaused: (paused: boolean) => h.paused.push(paused),
    showOnly: () => undefined,
    quit: () => undefined,
  }),
}));
vi.mock("../../src/main/media/engine-assets", () => ({ engineFailedOn: () => false }));
vi.mock("../../src/main/media/deck-clips", () => ({ clipEngineFailed: () => false }));
vi.mock("../../src/main/services/repos", () => ({
  getMediaRepo: () => ({ getPathById: () => h.file, survivingId: (id: number) => id }),
}));
vi.mock("../../src/main/protocol/worship-protocol", () => ({ liveMusicFile: (file: string) => file }));
vi.mock("../../src/main/services/broadcast", () => ({ broadcast: h.broadcast, controlWindows: () => [] }));

const { syncLiveEngine } = await import("../../src/main/media/engine-sessions");
const { projectionState } = await import("../../src/main/services/projection-state");

const url = engineAssetUrl(9);
const projector = { isDestroyed: () => false, once: () => undefined, webContents: { id: 1, send: () => undefined } } as unknown as BrowserWindow;
const song = (epoch: number) =>
  ({ kind: "song", videoUnderlay: null, slideVideo: null, songVideo: { url, epoch }, plates: [], transition: INSTANT_TRANSITION }) as unknown as ProjectionOutput;

/** The session plays up to `at` and stands there for as long as a stall takes to be believed. */
function standsStillAt(at: number, paused = false) {
  const status = { time: at, duration: 10, paused, ended: false };
  expect(h.said).not.toBeNull();
  h.said?.({ ...status, time: at + 1 });
  h.said?.(status);
  vi.setSystemTime(Date.now() + ENGINE_STALL_MS);
  h.said?.(status);
}
/** The look at the file is a real one. */
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

let epoch = 0;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  fs.writeFileSync(h.file, "x");
  h.said = null;
  h.seeks.length = 0;
  h.paused.length = 0;
  h.broadcast.mockClear();
  projectionState.setWindow(projector);
  projectionState.send(song(++epoch));
  syncLiveEngine();
});
afterEach(() => void vi.useRealTimers());
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

test("a song's background whose file is gone is said once it stands still", async () => {
  fs.rmSync(h.file);
  standsStillAt(0);
  for (let i = 0; i < 200 && h.broadcast.mock.calls.length === 0; i++) await wait(10);
  expect(h.broadcast.mock.calls).toEqual([["media-read-failed", { url }]]);
});

test("one that stands still with its file there is left alone: a picture held for seconds is not a stall", async () => {
  standsStillAt(4);
  await wait(50);
  // Fails if it is sought where it stands: each still picture of a slow background would stay 3 s longer.
  expect(h.seeks).toEqual([]);
  expect(h.broadcast).not.toHaveBeenCalled();
});

test("a live video that holds one picture is not sought back, and one the engine left paused is resumed", () => {
  projectionState.send({ ...song(++epoch), kind: "video", songVideo: null, videoUnderlay: { url, epoch, paused: false, startAtSeconds: 0, volume: 1, loop: false } } as unknown as ProjectionOutput);
  syncLiveEngine();
  standsStillAt(4);
  // Fails if it is: a screen recording went 3 s back, its sound too, at every still stretch.
  expect(h.seeks).toEqual([]);
  expect(h.paused).toEqual([]);
  standsStillAt(6, true);
  expect(h.paused).toEqual([false]);
  expect(h.seeks).toEqual([]);
});

test("live audio that stops where it should play is sought there", () => {
  const track: AudioTrackPush = { trackId: "song", url, epoch: ++epoch, paused: false, startAtSeconds: 0, volume: 1, loop: false };
  projectionState.setAudioTracks([track]);
  syncLiveEngine();
  standsStillAt(4);
  projectionState.setAudioTracks([]);
  syncLiveEngine();
  expect(h.seeks).toEqual([4]);
});
