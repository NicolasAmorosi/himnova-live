/**
 * A song's video background on the engine that stands still. Its file may be gone (a USB stick pulled out: the loop
 * starts over and finds nothing), and its position goes to no one, so main looks at the file and says so
 * (`media-read-failed`, the notice `effects/unreadable-file.ts` already gives for Chromium's). The engine process is
 * outside this suite: only the status lines it would write are told here.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeEach, expect, test, vi } from "vitest";
import type { BrowserWindow } from "electron";
import { INSTANT_TRANSITION, type ProjectionOutput } from "@shared/types/projection";
import { engineAssetUrl } from "@shared/urls";
import { ENGINE_STALL_MS } from "../../src/main/media/live-engine-state";

type Status = { time: number; duration: number; paused: boolean; ended: boolean };
const h = vi.hoisted(() => ({ file: "", said: null as ((status: Status) => void) | null, seeks: [] as number[], broadcast: vi.fn() }));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "engine-stands-still-"));
h.file = path.join(dir, "background.avi");

vi.mock("../../src/main/media/media-engine", () => ({
  takeEngine: () => ({
    load: (_opts: unknown, _key: string, events: { status?: (status: Status) => void }) => (h.said = events.status ?? null),
    seek: (at: number) => h.seeks.push(at),
    setPaused: () => undefined,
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
function standsStillAt(at: number) {
  const status = { time: at, duration: 10, paused: false, ended: false };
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
  h.seeks.length = 0;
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
