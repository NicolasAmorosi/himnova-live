/** `worship://`'s Range contract (`CLAUDE.md`: non-negotiable). Without it every video loses seek, and a large
 *  one dies with `PIPELINE_ERROR_DECODE (-12909)` from misaligned bytes. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import type { BrowserWindow } from "electron";
import { afterAll, afterEach, beforeEach, expect, test, vi } from "vitest";
import { serveFile } from "../../src/main/protocol/serve-file";
import { registerBroadcastTarget } from "../../src/main/services/broadcast";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "worship-serve-"));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));
const file = path.join(dir, "clip.mp4");
const bytes = Buffer.from(Array.from({ length: 1000 }, (_, i) => i % 251));
fs.writeFileSync(file, bytes);

async function get(range: string): Promise<{ status: number; range: string | null; accept: string | null; body: Buffer }> {
  const res = await serveFile(new Request("worship://asset/1", { headers: { Range: range } }), file);
  return {
    status: res.status,
    range: res.headers.get("Content-Range"),
    accept: res.headers.get("Accept-Ranges"),
    body: Buffer.from(await res.arrayBuffer()),
  };
}

test("a byte range is answered with 206 and exactly those bytes", async () => {
  // Fails if Range is ignored (M23: always 200 with the whole file) or the bytes are not the ones asked for.
  expect(await get("bytes=100-199")).toEqual({ status: 206, range: "bytes 100-199/1000", accept: "bytes", body: bytes.subarray(100, 200) });
  // The open-ended form `<video>` starts with, and the suffix form.
  expect(await get("bytes=900-")).toMatchObject({ status: 206, range: "bytes 900-999/1000", body: bytes.subarray(900) });
  expect(await get("bytes=-10")).toMatchObject({ status: 206, range: "bytes 990-999/1000", body: bytes.subarray(990) });
  // Fails if a range past the end gets bytes that are not there.
  expect(await get("bytes=1000-")).toMatchObject({ status: 416, range: "bytes */1000" });
});

/** What the control window hears (`media-read-failed`, 2026-12-22 review, RB-08). */
const heard: unknown[] = [];
registerBroadcastTarget({
  isDestroyed: () => false,
  once: () => undefined,
  webContents: { isCrashed: () => false, send: (channel: string, payload: unknown) => heard.push([channel, payload]) },
} as unknown as BrowserWindow);
const ask = (id: number, filePath: string) =>
  serveFile(new Request(`worship://asset/${id}`, { headers: { Range: "bytes=0-" } }), filePath);
const failed = (id: number) => ["media-read-failed", { url: `worship://asset/${id}` }];

beforeEach(() => {
  heard.length = 0;
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

test("a file that goes while it is read is said at its next range, and while the retries go on once a second", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: 1_000_000 });
  const stick = path.join(dir, "stick.mp4");
  fs.writeFileSync(stick, bytes);
  await (await ask(2, stick)).arrayBuffer();
  expect(heard).toEqual([]);
  fs.rmSync(stick);
  // Fails if the `stat` of a later range fails in silence: a 410, and Chromium asks again for almost four minutes.
  for (let i = 0; i < 30; i += 1) expect((await ask(2, stick)).status).toBe(410);
  expect(heard).toEqual([failed(2)]);
  vi.setSystemTime(1_001_000);
  await ask(2, stick);
  expect(heard).toEqual([failed(2), failed(2)]);
});

test("a read that fails halfway through its stream is said", async () => {
  let reads = 0;
  vi.spyOn(fs, "createReadStream").mockImplementation(() => {
    const stream = new Readable({
      read() {
        if (reads++ === 0) this.push(bytes.subarray(0, 100));
        else this.destroy(Object.assign(new Error("EIO: i/o error, read"), { code: "EIO" }));
      },
    });
    process.nextTick(() => stream.emit("open", 3));
    return stream as fs.ReadStream;
  });
  await expect((await ask(3, file)).arrayBuffer()).rejects.toThrow();
  expect(heard).toEqual([failed(3)]);
});

test("a stream Chromium cancels, and a file that never opened, say nothing", async () => {
  const big = path.join(dir, "big.mp4");
  fs.writeFileSync(big, Buffer.alloc(8 * 1024 * 1024));
  const reader = (await ask(4, big)).body!.getReader();
  await reader.read();
  await reader.cancel();
  await new Promise((resolve) => setTimeout(resolve, 50));
  // Its element says it by itself (`projection:reportMediaError`): a second toast would tell it twice.
  expect((await ask(5, path.join(dir, "never.mp4"))).status).toBe(410);
  expect(heard).toEqual([]);
});
