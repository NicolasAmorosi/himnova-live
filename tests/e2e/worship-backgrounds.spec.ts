import type { Locator } from "@playwright/test";
import { parseLyrics } from "../../src/shared/song-text";
import { assetUrl } from "../../src/shared/urls";
import { engineCanvas, expect, moving, relaunch, test, type WorshipApp } from "./support/app";

test.use({ chromiumArgs: ["--engine-video"] });

const TITLE = "Canción de prueba";
const VERSE = "Letra de la estrofa";
const CHORUS = "Letra del coro";
const BRIDGE = "Letra del puente";
const AVI = "clip-xvid";
const PREVIEW_MOTION = "preview-song:preview:";
const THEME_MOTION = "preview-song:theme:";
const LIVE_MOTION = "songVideo:";

async function createSong(first: WorshipApp) {
  await first.invoke("song:create", {
    title: TITLE,
    number: null,
    authors: null,
    copyright: null,
    ccliNumber: null,
    notes: null,
    sections: parseLyrics(`[Estrofa 1]\n${VERSE}\n\n[Coro]\n${CHORUS}\n\n[Puente]\n${BRIDGE}`, "es").sections,
    order: [],
    themeId: null,
  });
  await first.quit();
  const app = await relaunch(first);
  await app.openResources("Canciones");
  const songs = app.control.getByRole("tabpanel", { name: "Canciones" });
  await songs.getByRole("listitem").filter({ hasText: TITLE }).click();
  return { app, songs };
}

async function importEngineVideo(app: WorshipApp) {
  const [clip] = await app.addMedia("video", `${AVI}.avi`);
  if (!clip) throw new Error("AVI import failed");
  await expect.poll(async () => (await app.invoke<number[]>("engine:assets")).includes(clip.id)).toBe(true);
}

test("drag a schedule-only background, keep it through sections, and restore the saved theme", async ({ app: first }) => {
  await importEngineVideo(first);
  const [image] = await first.addMedia("image", "photo.png");
  if (!image) throw new Error("Image import failed");
  const { app, songs } = await createSong(first);
  const preview = app.previewColumn();
  const previewStage = preview.locator(".aspect-video").first();
  await songs.getByRole("button", { name: "Agregar al programa" }).click();
  const rows = app.control.getByRole("main").getByRole("list").first().getByRole("listitem");
  const row = rows.filter({ hasText: TITLE });

  await app.openResources("Medios", "Videos");
  const tile = app.control.getByRole("tabpanel", { name: "Videos" }).getByRole("button", { name: AVI });
  await tile.dragTo(row);
  await expect(rows).toHaveCount(1);
  const remove = row.getByRole("button", { name: "Quitar el fondo asignado" });
  await expect(remove).toBeVisible();
  await expect(previewStage.getByText(VERSE, { exact: true })).toBeVisible();
  await expect.poll(() => moving(app.control, PREVIEW_MOTION)).toBe(true);

  await app.goLive();
  const projector = await app.projector();
  await expect(projector.getByText(VERSE, { exact: true })).toBeVisible();
  await expect.poll(() => moving(projector, LIVE_MOTION)).toBe(true);
  const liveKey = (await engineCanvas(projector, LIVE_MOTION))?.key;

  await row.click();
  await expect.poll(() => moving(app.control, PREVIEW_MOTION)).toBe(true);
  const previewKey = (await engineCanvas(app.control, PREVIEW_MOTION))?.key;
  const live = app.liveColumn();
  const previewLyrics = preview.locator("[data-lyric-index]");
  const liveLyrics = live.locator("[data-lyric-index]");
  await preview.getByRole("button", { name: "Letra simple" }).click();
  await live.getByRole("button", { name: "Letra simple" }).click();
  await previewLyrics.nth(1).click();
  await expect(previewStage.getByText(CHORUS, { exact: true })).toBeVisible();
  await expect(projector.getByText(VERSE, { exact: true })).toBeVisible();
  await expect(liveLyrics.first()).toHaveAttribute("aria-current", "true");

  await previewLyrics.nth(2).dblclick();
  await expect(projector.getByText(BRIDGE, { exact: true })).toBeVisible();
  await expect(liveLyrics.nth(2)).toHaveAttribute("aria-current", "true");

  await liveLyrics.nth(1).click();
  await expect(projector.getByText(CHORUS, { exact: true })).toBeVisible();
  await expect(previewStage.getByText(BRIDGE, { exact: true })).toBeVisible();
  await expect(previewLyrics.nth(2)).toHaveAttribute("aria-pressed", "true");
  await previewLyrics.first().click();
  await preview.getByRole("button", { name: "Miniaturas" }).click();
  await expect(previewStage.getByText(VERSE, { exact: true })).toBeVisible();
  expect((await engineCanvas(projector, LIVE_MOTION))?.key).toBe(liveKey);
  expect((await engineCanvas(app.control, PREVIEW_MOTION))?.key).toBe(previewKey);
  await expect.poll(() => moving(projector, LIVE_MOTION)).toBe(true);

  await remove.click();
  await expect(remove).toBeHidden();
  await expect(previewStage.locator("[data-song-video]")).toHaveCount(0);
  await expect(previewStage.getByText(VERSE, { exact: true })).toBeVisible();
  expect((await engineCanvas(projector, LIVE_MOTION))?.key).toBe(liveKey);
  await app.goLive();
  await expect(projector.locator("[data-song-video]")).toHaveCount(0);
  await expect(projector.getByText(VERSE, { exact: true })).toBeVisible();

  await app.openResources("Medios", "Imágenes");
  const photo = app.control.getByRole("tabpanel", { name: "Imágenes" }).getByRole("button", { name: "photo" });
  await photo.dragTo(row);
  await expect(rows).toHaveCount(1);
  await expect(previewStage.locator(`img[src="${assetUrl(image.id)}"]`)).toBeVisible();
  await preview.getByRole("button", { name: "Letra simple" }).click();
  await previewLyrics.first().dblclick();
  await expect(projector.locator(`img[src="${assetUrl(image.id)}"]`)).toBeVisible();
  await expect(projector.getByText(VERSE, { exact: true }).last()).toBeVisible();

  // The edge of the song row still accepts a media item into the running order.
  await photo.dragTo(row, { targetPosition: { x: 20, y: 2 } });
  await expect(rows).toHaveText([/photo/, new RegExp(TITLE)]);
  await app.openResources("Canciones");
  await songs.getByRole("listitem").filter({ hasText: TITLE }).click();
  await expect(previewStage.getByText(VERSE, { exact: true })).toBeVisible();
  await expect(previewStage.locator(`img[src="${assetUrl(image.id)}"]`)).toHaveCount(0);

  await app.quit();
  const reopened = await relaunch(app);
  const scheduledSong = reopened.control.getByRole("main").getByRole("list").first().getByRole("listitem")
    .filter({ hasText: TITLE });
  await expect(scheduledSong.getByRole("button", { name: "Quitar el fondo asignado" })).toBeVisible();
  await scheduledSong.click();
  await expect(reopened.previewColumn().locator(".aspect-video").first().locator(`img[src="${assetUrl(image.id)}"]`)).toBeVisible();
});

test("select and save a motion theme from the song theme editor", async ({ app: first }) => {
  await importEngineVideo(first);
  const { app, songs } = await createSong(first);
  await app.goLive();
  const projector = await app.projector();
  await expect(projector.getByText(VERSE, { exact: true })).toBeVisible();
  await songs.getByRole("button", { name: "Temas", exact: true }).click();
  const dialog = app.control.getByRole("dialog", { name: "Temas" });
  await dialog.getByRole("combobox", { name: "Tipo de fondo" }).click();
  await app.control.getByRole("option", { name: "Video", exact: true }).click();
  await dialog.getByRole("combobox", { name: "Video", exact: true }).click();
  await app.control.getByRole("option", { name: AVI, exact: true }).click();
  const stage = dialog.locator(".aspect-video").filter({
    has: app.control.locator(`canvas[data-frame-key^="${THEME_MOTION}"]`),
  });
  await expect(stage.getByText(VERSE, { exact: true })).toBeVisible();
  await expect.poll(() => moving(app.control, THEME_MOTION)).toBe(true);
  await expect(projector.locator("[data-song-video]")).toHaveCount(0);

  await dialog.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(app.control.getByRole("status").filter({ hasText: "Se guardó «Clásico»" })).toBeVisible();
  await dialog.getByRole("button", { name: "Cerrar" }).first().click();
  await expect.poll(() => moving(projector, LIVE_MOTION)).toBe(true);
  await expect(projector.getByText(VERSE, { exact: true })).toBeVisible();
  await songs.getByRole("listitem").filter({ hasText: TITLE }).click();
  await expect.poll(() => moving(app.control, PREVIEW_MOTION)).toBe(true);
});

async function expectThreeCycles(position: Locator) {
  const seconds = async () => Number(await position.getAttribute("aria-valuenow"));
  for (let cycle = 0; cycle < 3; cycle += 1) {
    await expect.poll(seconds).toBeGreaterThanOrEqual(4);
    await expect.poll(seconds).toBeLessThanOrEqual(2);
  }
}

test("libmpv loops standalone video three times on each bus and reaches EOF with repeat off", async ({ app }) => {
  await importEngineVideo(app);
  await app.previewFile("Videos", AVI);
  const preview = app.previewColumn();
  const previewLoop = preview.getByRole("button", { name: "Repetir video" });
  const previewPosition = preview.getByRole("slider", { name: `Posición de ${AVI}` });
  await expect(previewLoop).toHaveAttribute("aria-pressed", "false");
  await previewLoop.click();
  await expect(previewLoop).toHaveAttribute("aria-pressed", "true");
  await preview.getByRole("button", { name: "Reproducir", exact: true }).click();
  await expect.poll(() => moving(app.control, "preview:")).toBe(true);
  await expectThreeCycles(previewPosition);
  await previewLoop.click();
  await expect(previewLoop).toHaveAttribute("aria-pressed", "false");
  await expect(preview.getByRole("button", { name: "Reproducir", exact: true })).toBeVisible();
  await expect(previewPosition).toHaveAttribute("aria-valuenow", "6");
  await preview.getByRole("button", { name: "Reiniciar", exact: true }).click();
  await expect(previewPosition).toHaveAttribute("aria-valuenow", "0");

  await app.goLive();
  const projector = await app.projector();
  const live = app.liveColumn();
  const liveLoop = live.getByRole("button", { name: "Repetir video" });
  const livePosition = live.getByRole("slider", { name: `Posición de ${AVI}` });
  await expect(liveLoop).toHaveAttribute("aria-pressed", "false");
  await liveLoop.click();
  await expect(liveLoop).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => moving(projector, "video:")).toBe(true);
  await expectThreeCycles(livePosition);
  await app.previewFile("Videos", AVI);
  await expect(previewLoop).toHaveAttribute("aria-pressed", "false");
  await previewLoop.click();
  await liveLoop.click();
  await expect(liveLoop).toHaveAttribute("aria-pressed", "false");
  await expect(previewLoop).toHaveAttribute("aria-pressed", "true");
  await expect(liveLoop).toBeHidden();
  await expect(projector.locator('canvas[data-frame-key^="video:"]')).toHaveCount(0);
});
