import type { MediaAsset } from "../../src/shared/types/media";
import { audioStates, engineCanvas, expect, moving, test, videoStates, type WorshipApp } from "./support/app";

/**
 * A file removed from the library while the room watches or hears it goes on to its end (owner, 2026-12-22): only
 * LIVE's own controls take it down. Past 6 s each time, which is how long the removal's «Deshacer» stays up: nothing
 * may happen to the file once it is gone either. An image is in `library.spec.ts`.
 */

/** Everything repeats, so it is still running whatever the fixture lasts. Read when the window opens. */
async function repeatAtTheEnd(app: WorshipApp) {
  await app.invoke("settings:set", { "projection.videoEnd": "loop", "projection.audioEnd": "loop" });
  await app.control.reload();
  await expect(app.control.getByRole("button", { name: "EN VIVO", exact: true })).toBeVisible();
}

/** Removes the only file of a Media tab, with its button, and waits until «Deshacer» can no longer bring it back. */
async function removeForGood(app: WorshipApp, tab: "Videos" | "Audios", name: string) {
  const panel = app.control.getByRole("tabpanel", { name: tab });
  await panel.getByRole("button", { name }).first().click();
  await panel.getByRole("button", { name: "Quitar", exact: true }).click();
  await expect(panel.getByRole("button", { name })).toHaveCount(0);
  await expect(app.control.getByRole("dialog")).toHaveCount(0);
  const undo = app.control.getByRole("status").filter({ hasText: `Se quitó «${name}» de la biblioteca.` });
  await expect(undo).toBeVisible();
  // The pointer over a toast would keep it up.
  await app.control.mouse.move(0, 0);
  await expect(undo).toHaveCount(0, { timeout: 20_000 });
  expect(await app.invoke<MediaAsset[]>("library:list", { kind: tab === "Videos" ? "video" : "audio" })).toEqual([]);
}

test("a video on the projector", async ({ app }) => {
  await repeatAtTheEnd(app);
  await app.addMedia("video", "clip.mp4");
  await app.previewFile("Videos", "clip");
  await app.goLive();
  const projector = await app.projector();
  const live = async () => (await videoStates(projector)).find((video) => video.src.startsWith("worship://asset/"));
  await expect.poll(async () => (await live())?.currentTime ?? 0).toBeGreaterThan(0.3);

  await removeForGood(app, "Videos", "clip");
  const before = (await live())?.currentTime;
  await expect.poll(async () => (await live())?.currentTime).not.toBe(before);
  expect((await live())?.paused).toBe(false);
});

test("a video the media engine plays", async ({ app }) => {
  await repeatAtTheEnd(app);
  const [avi] = await app.addMedia("video", "long-xvid.avi");
  if (!avi) throw new Error("import failed");
  await expect.poll(async () => (await app.invoke<number[]>("engine:assets")).includes(avi.id), { timeout: 30_000 }).toBe(true);
  await app.previewFile("Videos", "long-xvid");
  await expect.poll(async () => (await engineCanvas(app.control, "preview:"))?.width ?? 0).toBe(1920);
  await app.goLive();
  const projector = await app.projector();
  await expect.poll(() => moving(projector, "video:")).toBe(true);

  await removeForGood(app, "Videos", "long-xvid");
  await expect.poll(() => moving(projector, "video:")).toBe(true);
});

test("an audio in the room", async ({ app }) => {
  await repeatAtTheEnd(app);
  await app.addMedia("audio", "song.mp3");
  await app.previewFile("Audios", "song");
  await app.goLive();
  const projector = await app.projector();
  const live = async () => (await audioStates(projector))[0];
  await expect.poll(async () => (await live())?.currentTime ?? 0).toBeGreaterThan(0.3);

  await removeForGood(app, "Audios", "song");
  const before = (await live())?.currentTime;
  await expect.poll(async () => (await live())?.currentTime).not.toBe(before);
  expect((await live())?.paused).toBe(false);
});
