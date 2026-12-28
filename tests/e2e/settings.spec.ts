import fs from "node:fs";
import path from "node:path";
import type { Locator, Page } from "@playwright/test";
import { fixture } from "./support/paths";
import { audioStates, expect, relaunch, test, videoStates, type WorshipApp } from "./support/app";

async function openSettings(
  app: WorshipApp,
  section: "Proyección" | "Sonido" | "Diapositivas" | "Biblia" | "Sistema",
): Promise<Locator> {
  await app.control.getByRole("button", { name: "Configuración" }).click();
  const dialog = app.control.getByRole("dialog", { name: "Configuración" });
  await dialog.getByRole("tab", { name: section }).click();
  return dialog;
}

const closeSettings = (settings: Locator) => settings.getByRole("button", { name: "Volver" }).click();

async function choose(app: WorshipApp, field: Locator, option: string) {
  await field.getByRole("combobox").click();
  await app.control.getByRole("option", { name: option, exact: true }).click();
}

test("the light theme applies at once and is still there after a restart", async ({ app }) => {
  const html = app.control.locator("html");
  await expect(html).toHaveAttribute("data-theme", "dark");

  const dialog = await openSettings(app, "Sistema");
  await dialog.getByRole("button", { name: "Claro", exact: true }).click();
  await expect(html).toHaveAttribute("data-theme", "light");

  await app.quit();
  const again = await relaunch(app);
  await expect(again.control.locator("html")).toHaveAttribute("data-theme", "light");
});

test("the transition chosen in Ajustes is kept after a restart", async ({ app }) => {
  let settings = await openSettings(app, "Proyección");
  await choose(app, settings.getByRole("group", { name: "Estilo", exact: true }), "Instantáneo");
  // A duration means nothing to a cut.
  await expect(settings.getByRole("combobox", { name: "Duración", exact: true })).toBeDisabled();
  await app.quit();

  const again = await relaunch(app);
  settings = await openSettings(again, "Proyección");
  await expect(settings.getByRole("combobox", { name: "Estilo", exact: true })).toHaveText(/Instantáneo/);
});

test("a switch alone in a Settings row is named by the row and flips with a click on its name", async ({ app }) => {
  // Four of them had no accessible name, and a click on the row's words did nothing (2026-11-15 audit, U10).
  const settings = await openSettings(app, "Sistema");
  const motion = settings.getByRole("switch", { name: "Video en movimiento en el monitor EN VIVO" });
  await expect(motion).toBeChecked();
  await settings.getByText("Video en movimiento en el monitor EN VIVO", { exact: true }).click();
  await expect(motion).not.toBeChecked();
  await motion.click();
  await expect(motion).toBeChecked();
});

test("with the LIVE monitor's video turned off, the projector still plays it", async ({ app }) => {
  await app.addMedia("video", "clip.mp4");
  const settings = await openSettings(app, "Sistema");
  await settings.getByRole("group", { name: "Video en movimiento en el monitor EN VIVO" }).getByRole("switch").click();
  await closeSettings(settings);

  await app.previewFile("Videos", "clip");
  await app.goLive();
  const projector = await app.projector();
  await expect.poll(async () => (await videoStates(projector))[0]?.currentTime ?? 0).toBeGreaterThan(0.5);
  await expect(app.liveColumn().getByText("Vista de video desactivada")).toBeVisible();
  await expect(app.liveColumn().locator("video")).toHaveCount(0);
});

test("emptying the slide cache warns about a deck on air, and a deck is read again when opened", async ({ app }) => {
  // What the cache holds: the clip a `.pptx` carries, extracted to disk. A PDF
  // keeps nothing there — its pages are drawn when asked for.
  await app.addMedia("ppt", "clipdeck.pptx");
  await app.previewFile("Presentaciones", "clipdeck");
  const tile1 = app.previewColumn().getByRole("list", { name: "Presentación" }).getByRole("button", { name: "1", exact: true });
  await expect(tile1).toBeVisible({ timeout: 60_000 });
  await app.goLive();
  // GO LIVE looks at the file first: until it answers, no deck is on the air.
  await expect(app.liveColumn().getByRole("button", { name: "Sacar del aire" })).toBeVisible();

  let settings = await openSettings(app, "Diapositivas");
  await expect(settings.getByText(/1 presentación con audio o video guardado/)).toBeVisible();
  await settings.getByRole("button", { name: "Vaciar caché" }).click();
  const confirm = app.control.getByRole("dialog", { name: "¿Vaciar la caché de diapositivas?" });
  await expect(confirm).toContainText("Hay una presentación EN VIVO");
  await confirm.getByRole("button", { name: "Cancelar" }).click();

  // Off the air nothing is lost, so nothing asks (2026-12-22), and the cache really empties.
  await closeSettings(settings);
  await app.liveColumn().getByRole("button", { name: "Sacar del aire" }).click();
  settings = await openSettings(app, "Diapositivas");
  await settings.getByRole("button", { name: "Vaciar caché" }).click();
  await expect(app.control.getByRole("status").filter({ hasText: "Se vació la caché de diapositivas" })).toBeVisible();
  await expect(settings.getByText(/Ninguna presentación con audio o video guardado/)).toBeVisible();
  await closeSettings(settings);

  // The deck the control window still remembers is read again, and what goes
  // up is a real slide — not one pointing at a deleted row.
  await app.previewFile("Presentaciones", "clipdeck");
  await expect(tile1).toBeVisible({ timeout: 60_000 });
  await app.goLive();
  const projector = await app.projector();
  await expect(projector.locator('[data-slide-model^="worship://deck/"]').last()).toBeVisible();
});

test("«Probar video» plays a library video and gives a verdict", async ({ app }) => {
  await app.addMedia("video", "clip.mp4");
  const settings = await openSettings(app, "Sistema");
  const probe = settings.getByRole("group", { name: "Probar video", exact: true });
  await choose(app, probe, "clip");
  await probe.getByRole("button", { name: "Probar" }).click();
  await expect(
    settings.getByText(/Anda fluido en este equipo|Puede trabarse en este equipo|No recomendado en este equipo/),
  ).toBeVisible({ timeout: 30_000 });
  // It never touched the projector.
  expect(app.hasProjector()).toBe(false);
});

test("«Al terminar un video»: BLACK over the cleared stage, or a loop that starts over instead of ending", async ({ app }) => {
  await app.addMedia("video", "clip.mp4");
  let settings = await openSettings(app, "Proyección");
  await choose(app, settings.getByRole("group", { name: "Al terminar un video" }), "Pantalla en negro");
  await closeSettings(settings);
  await app.previewFile("Videos", "clip");
  await app.goLive();
  const projector = await app.projector();
  const video = projector.locator("video").first();
  await expect.poll(async () => (await videoStates(projector))[0]?.currentTime ?? 0).toBeGreaterThan(0.2);
  // Its last half second, then it ends on its own.
  await video.evaluate((element: HTMLVideoElement) => (element.currentTime = element.duration - 0.5));
  await expect(app.control.getByRole("button", { name: "NEGRO", exact: true }).first()).toHaveAttribute("aria-pressed", "true");
  await expect(projector.locator("video")).toHaveCount(0);

  settings = await openSettings(app, "Proyección");
  await choose(app, settings.getByRole("group", { name: "Al terminar un video" }), "Repetir en bucle");
  await closeSettings(settings);
  await app.previewFile("Videos", "clip");
  await app.goLive();
  await expect.poll(async () => (await videoStates(projector))[0]?.currentTime ?? 0).toBeGreaterThan(0.2);
  await video.evaluate((element: HTMLVideoElement) => (element.currentTime = element.duration - 0.5));
  // Past its end it is back at the start, still playing and still on air.
  await expect.poll(async () => (await videoStates(projector))[0]?.currentTime ?? 99).toBeLessThan(2);
  expect((await videoStates(projector))[0]?.paused).toBe(false);
  await expect(app.control.getByRole("button", { name: "NEGRO", exact: true }).first()).not.toHaveAttribute("aria-pressed", "true");
});

test("LOGO without an image shows the church's name, typed in Proyección", async ({ app }) => {
  const settings = await openSettings(app, "Proyección");
  const name = settings.getByRole("textbox", { name: "Nombre de la iglesia" });
  await name.fill("Iglesia Central");
  await name.press("Enter");
  // The preview in Settings is the projector's own drawing.
  await expect(settings.locator("[data-logo-name]")).toHaveText("Iglesia Central");
  await closeSettings(settings);
  await app.control.getByRole("button", { name: "LOGO", exact: true }).first().click();
  const projector = await app.projector();
  await expect(projector.locator("[data-logo-name]")).toHaveText("Iglesia Central");
});

test("the church's name and the CCLI licence typed, then Escape or «Volver», are kept — after a restart too", async ({ app }) => {
  // Escape closes Settings with no blur: a field that saved on blur alone dropped what was typed.
  let settings = await openSettings(app, "Proyección");
  await settings.getByRole("textbox", { name: "Nombre de la iglesia" }).fill("Iglesia Central");
  await app.control.keyboard.press("Escape");
  await expect(settings).toBeHidden();
  settings = await openSettings(app, "Proyección");
  await expect(settings.getByRole("textbox", { name: "Nombre de la iglesia" })).toHaveValue("Iglesia Central");

  await settings.getByRole("tab", { name: "Canciones" }).click();
  await settings.getByRole("textbox", { name: "Licencia CCLI de la iglesia" }).fill("998877");
  await closeSettings(settings);
  await app.quit();
  const stored = await (await relaunch(app)).invoke<Record<string, unknown>>("settings:get");
  expect(stored["logo.name"]).toBe("Iglesia Central");
  expect(stored["songs.ccliLicense"]).toBe("998877");
});

test("every choice in Proyección, Sonido, Diapositivas and Sistema is kept after a restart", async ({ app }) => {
  const folder = fs.mkdtempSync(path.join(app.profile, "videos-"));
  let settings = await openSettings(app, "Proyección");
  const pick = async (field: string, option: string) => {
    await settings.getByRole("combobox", { name: field, exact: true }).click();
    await app.control.getByRole("option", { name: option, exact: true }).click();
  };
  await pick("Al terminar un video", "Quedarse en el último cuadro");
  await pick("Al terminar una presentación", "Volver a la primera diapositiva");
  await pick("Al terminar una canción", "Pasar al siguiente del programa");
  await pick("Al terminar un audio", "Repetir en bucle");
  await pick("Estilo", "Fundido a negro");
  await pick("Duración", "Lenta (600 ms)");
  await settings.getByRole("tab", { name: "Sonido" }).click();
  await settings.getByRole("slider", { name: "Volumen inicial" }).fill("0.5");
  await settings.getByRole("switch", { name: "Mostrar las tiras" }).click();
  await settings.getByRole("tab", { name: "Diapositivas" }).click();
  await pick("Fuente de reemplazo", "Liberation Sans");
  await settings.getByRole("tab", { name: "Sistema" }).click();
  await settings.getByRole("group", { name: "Video en movimiento en el monitor EN VIVO" }).getByRole("switch").click();
  const videos = settings.getByRole("group", { name: "Videos", exact: true });
  await app.answerOpenDialog(folder);
  await videos.getByRole("button", { name: "Elegir carpeta…" }).click();
  await expect(videos).toContainText(folder);
  await closeSettings(settings);
  await app.quit();

  const again = await relaunch(app);
  const stored = await again.invoke<Record<string, unknown>>("settings:get");
  expect(stored["projection.videoEnd"]).toBe("hold");
  expect(stored["projection.deckEnd"]).toBe("loop");
  expect(stored["projection.songEnd"]).toBe("next");
  expect(stored["projection.audioEnd"]).toBe("loop");
  expect(stored["media.volume"]).toBe(0.5);
  expect(stored["audio.strips"]).toBe(false);
  expect(stored["projection.transition.style"]).toBe("fade-through-black");
  expect(stored["projection.transition.durationMs"]).toBe(600);
  expect(stored["slides.fallbackFont"]).toBe("Liberation Sans");
  expect(stored["monitors.liveVideoMotion"]).toBe(false);
  expect((stored["files.defaultFolders"] as Record<string, string | null>)["video"]).toBe(folder);

  settings = await openSettings(again, "Proyección");
  await expect(settings.getByRole("combobox", { name: "Al terminar un video", exact: true })).toHaveText(/último cuadro/);
  await settings.getByRole("tab", { name: "Sonido" }).click();
  await expect(settings.getByRole("slider", { name: "Volumen inicial" })).toHaveValue("0.5");
  await expect(settings.getByRole("switch", { name: "Mostrar las tiras" })).not.toBeChecked();
  await settings.getByRole("tab", { name: "Sistema" }).click();
  await settings.getByRole("group", { name: "Videos", exact: true }).getByRole("button", { name: "Restablecer" }).click();
  await expect(settings.getByRole("group", { name: "Videos", exact: true })).toContainText("Carpeta del sistema");
});

const scheduleSection = (app: WorshipApp) =>
  app.control.locator("section").filter({ has: app.control.getByRole("heading", { name: "Programa", exact: true }) });
const scheduleRow = (app: WorshipApp, text: string) => scheduleSection(app).getByRole("list").first().getByRole("listitem").filter({ hasText: text });
/** The on-air rail of a schedule row. */
const rail = (row: Locator) => row.locator("span.bg-on-air");

async function addToSchedule(app: WorshipApp, ...names: string[]) {
  await app.answerOpenDialog(...names.map(fixture));
  await scheduleSection(app).getByRole("button", { name: "Agregar medios" }).click();
}

async function chooseVideoEnd(app: WorshipApp, option: string) {
  const settings = await openSettings(app, "Proyección");
  await choose(app, settings.getByRole("group", { name: "Al terminar un video" }), option);
  await closeSettings(settings);
}

/** The projected video sent to its last moments, so it ends on its own. */
async function playToEnd(projector: Page) {
  await expect.poll(async () => (await videoStates(projector))[0]?.currentTime ?? 0).toBeGreaterThan(0.2);
  await projector.locator("video").first().evaluate((element: HTMLVideoElement) => (element.currentTime = element.duration - 0.4));
}

const imageOnProjector = (projector: Page) => projector.locator('img[src^="worship://asset/"]');

test("«Pasar al siguiente del programa» sends the next row that shows something, past an audio", async ({ app }) => {
  await chooseVideoEnd(app, "Pasar al siguiente del programa");
  await addToSchedule(app, "clip.mp4", "song.mp3", "photo.png");
  await scheduleRow(app, "clip").dblclick();
  const projector = await app.projector();
  await playToEnd(projector);
  await expect(imageOnProjector(projector)).toBeVisible();
  await expect(rail(scheduleRow(app, "photo"))).toHaveCount(1);
  expect(await audioStates(projector)).toEqual([]);
});

test("«Pasar al siguiente del programa» starts the next video from 0:00, with PREVIEW holding it elsewhere", async ({ app }) => {
  await chooseVideoEnd(app, "Pasar al siguiente del programa");
  await addToSchedule(app, "clip.mp4", "long-xvid.avi");
  // long-xvid plays through the media engine: GO LIVE takes over the one PREVIEW opened, wherever it stands.
  await expect.poll(async () => (await app.invoke<number[]>("engine:assets")).length, { timeout: 30_000 }).toBe(1);
  await scheduleRow(app, "clip").dblclick();
  const projector = await app.projector();
  // The operator looks ahead: the next row in PREVIEW, moved to its end.
  await scheduleRow(app, "long-xvid").click();
  const scrubber = app.previewColumn().getByRole("slider", { name: "Posición de long-xvid" });
  await expect.poll(async () => Number(await scrubber.getAttribute("aria-valuemax"))).toBeGreaterThan(5);
  await scrubber.focus();
  await scrubber.press("End");
  await expect.poll(async () => Number(await scrubber.getAttribute("aria-valuenow"))).toBeGreaterThan(5);
  await playToEnd(projector);
  const position = app.liveColumn().getByRole("slider", { name: "Posición de long-xvid" });
  await expect.poll(async () => Number(await position.getAttribute("aria-valuenow"))).toBeGreaterThan(0);
  expect(Number(await position.getAttribute("aria-valuenow"))).toBeLessThan(3);
  await expect(rail(scheduleRow(app, "long-xvid"))).toHaveCount(1);
});

test("«Pasar al siguiente del programa» after the last row shows the logo", async ({ app }) => {
  await chooseVideoEnd(app, "Pasar al siguiente del programa");
  await addToSchedule(app, "photo.png", "clip.mp4");
  await scheduleRow(app, "clip").dblclick();
  const projector = await app.projector();
  await playToEnd(projector);
  await expect(app.control.getByRole("button", { name: "LOGO", exact: true }).first()).toHaveAttribute("aria-pressed", "true");
  await expect.poll(async () => (await videoStates(projector)).length).toBe(0);
  await expect(rail(scheduleRow(app, "clip"))).toHaveCount(0);
});

test("«Quedarse en el último cuadro» holds the video on air, paused, and NEGRO on and off does not play it again", async ({ app }) => {
  await chooseVideoEnd(app, "Quedarse en el último cuadro");
  await addToSchedule(app, "clip.mp4");
  await scheduleRow(app, "clip").dblclick();
  const projector = await app.projector();
  await playToEnd(projector);
  await expect.poll(async () => (await videoStates(projector))[0]?.paused).toBe(true);
  await app.control.waitForTimeout(800);
  expect(await videoStates(projector)).toMatchObject([{ opacity: 1 }]);
  expect((await videoStates(projector))[0]?.currentTime).toBeGreaterThan(7);
  await expect(rail(scheduleRow(app, "clip"))).toHaveCount(1);
  await expect(app.control.getByRole("button", { name: "VIVO", exact: true })).toHaveAttribute("aria-pressed", "true");
  // The LIVE row says the video stopped: it offers «Reproducir», not «Pausar».
  await expect(app.liveColumn().getByRole("button", { name: "Reproducir" })).toBeVisible();

  await app.control.locator("body").press("b");
  await expect(app.control.getByRole("button", { name: "NEGRO", exact: true }).first()).toHaveAttribute("aria-pressed", "true");
  await app.control.locator("body").press("b");
  await app.control.waitForTimeout(1_500);
  // Uncovering must not restart an ended clip from 0 — its sound included.
  expect((await videoStates(projector))[0]?.currentTime).toBeGreaterThan(7);
});

test("a colour palette takes the focus when it opens: Esc closes only the palette, and the keyboard reaches it", async ({ app }) => {
  const settings = await openSettings(app, "Proyección");
  const trigger = settings.getByRole("button", { name: "Color", exact: true }).first();
  const palette = app.control.locator('[role="dialog"][aria-label="Color"]');
  const focusInPalette = () =>
    app.control.evaluate(() => document.querySelector('[role="dialog"][aria-label="Color"]')?.contains(document.activeElement) ?? false);

  // Opened with the mouse: Esc used to reach Settings behind it and close the whole dialog (2026-11-15 audit, U2).
  await trigger.click();
  await expect(palette).toBeVisible();
  await expect.poll(focusInPalette).toBe(true);
  await app.control.keyboard.press("Escape");
  await expect(palette).toHaveCount(0);
  await expect(settings).toBeVisible();
  await expect(trigger).toBeFocused();

  // Opened with the keyboard: Enter puts the focus inside, and Tab walks on from there.
  await app.control.keyboard.press("Enter");
  await expect(palette).toBeVisible();
  await expect.poll(focusInPalette).toBe(true);
  await app.control.keyboard.press("Tab");
  expect(await focusInPalette()).toBe(true);
});
