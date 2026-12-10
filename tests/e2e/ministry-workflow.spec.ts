import { parseLyrics } from "../../src/shared/song-text";
import { expect, moving, relaunch, test } from "./support/app";

test.use({ chromiumArgs: ["--engine-video"] });

test("compact lyrics preserve repeated sections, text, navigation and per-column preferences", async ({ app: first }) => {
  const title = "Navegación de letra";
  const lyrics = "[Estrofa 1]\nPrimera línea\nSegunda línea\n\n[Estrofa 2]\nOtra estrofa\n\n[Coro]\nEl coro\n\n[Puente]\nEl puente";
  const order = ["v1", ...Array.from({ length: 10 }, () => ["c1", "v2"]).flat(), "b1", "c1"];
  await first.invoke("song:create", {
    title, number: null, authors: null, copyright: null, ccliNumber: null, notes: null,
    sections: parseLyrics(lyrics, "es").sections, order, themeId: null,
  });
  await first.quit();
  const app = await relaunch(first);
  await app.openResources("Canciones");
  const song = app.control.getByRole("tabpanel", { name: "Canciones" }).getByRole("listitem").filter({ hasText: title });
  await song.click();
  const preview = app.previewColumn();
  const rows = preview.locator("[data-lyric-index]");
  await preview.getByRole("button", { name: "Letra simple" }).click();
  await rows.nth(1).click();
  await expect(rows.nth(1)).toHaveAttribute("aria-pressed", "true");
  expect(app.hasProjector()).toBe(false);
  await rows.nth(1).dblclick();
  const projector = await app.projector();
  await expect(projector.getByText("El coro", { exact: true })).toBeVisible();
  await song.click();

  const live = app.liveColumn();
  await expect(live.getByRole("button", { name: "Miniaturas" })).toHaveAttribute("aria-pressed", "true");
  await live.getByRole("button", { name: "Letra simple" }).click();
  await live.locator('[data-lyric-index="1"]').click();
  await expect(rows).toHaveCount(23);
  await expect(preview.getByRole("heading", { name: "Coro", exact: true })).toHaveCount(11);
  expect(await rows.nth(0).locator(".whitespace-pre-wrap").textContent()).toBe("Primera línea\nSegunda línea");
  expect(await rows.nth(21).innerText()).toContain("22");
  await rows.nth(2).click();
  await expect(rows.nth(2)).toHaveAttribute("aria-pressed", "true");
  await expect(projector.getByText("Primera línea", { exact: true })).toBeVisible();

  await rows.nth(2).press("End");
  await expect(rows.last()).toBeFocused();
  await app.control.keyboard.press("ArrowUp");
  await expect(rows.nth(21)).toBeFocused();
  await app.control.keyboard.press("Space");
  await expect(rows.nth(21)).toHaveAttribute("aria-pressed", "true");
  await rows.nth(21).press("Home");
  await expect(rows.first()).toBeFocused();
  await app.control.keyboard.press("p");
  const liveBridge = live.locator('[data-lyric-index="22"]');
  await expect(liveBridge).toHaveAttribute("aria-current", "true");
  await expect(liveBridge).toBeInViewport();
  await expect(projector.getByText("El puente", { exact: true })).toBeVisible();
  await live.locator('[data-lyric-index="23"]').click();
  await expect(projector.getByText("El coro", { exact: true })).toBeVisible();
  await expect(rows.nth(21)).toHaveAttribute("aria-pressed", "true");

  await live.getByRole("button", { name: "Miniaturas" }).click();
  await app.quit();
  const reopened = await relaunch(app);
  await reopened.openResources("Canciones");
  const reopenedSong = reopened.control.getByRole("tabpanel", { name: "Canciones" }).getByRole("listitem").filter({ hasText: title });
  await reopenedSong.click();
  await expect(reopened.previewColumn().getByRole("button", { name: "Letra simple" })).toHaveAttribute("aria-pressed", "true");
  await reopened.goLive();
  await expect(reopened.liveColumn().getByRole("button", { name: "Miniaturas" })).toHaveAttribute("aria-pressed", "true");
});

test("a transparent countdown runs independently above playing motion and respects BLACK and LOGO", async ({ app }) => {
  const { control } = app;
  const title = "Cuenta sobre video";
  await app.openResources("Funciones", "Utilidades");
  await control.getByRole("button", { name: "Editar escenas", exact: true }).click();
  const editor = control.getByRole("dialog", { name: "Escenas de tiempo" });
  await editor.getByRole("button", { name: "Nueva escena" }).first().click();
  await editor.getByRole("textbox", { name: "Nombre", exact: true }).fill(title);
  await editor.getByRole("group", { name: "Duración", exact: true }).getByRole("textbox").fill("0:09");
  await editor.getByRole("group", { name: "Línea de arriba", exact: true }).getByRole("textbox").fill("Culto en breve");
  await editor.getByRole("group", { name: "Línea de abajo", exact: true }).getByRole("textbox").fill("Bienvenidos");
  await editor.getByRole("group", { name: "Mensaje final", exact: true }).getByRole("textbox").fill("Comenzamos");
  await editor.getByRole("switch", { name: "Transparente / Usar el fondo actual" }).check();
  await editor.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(control.getByRole("status").filter({ hasText: title })).toBeVisible();
  await editor.getByRole("button", { name: "Cerrar" }).first().click();

  const [clip] = await app.addMedia("video", "clip-xvid.avi");
  await expect.poll(async () => (await app.invoke<number[]>("engine:assets")).includes(clip!.id)).toBe(true);
  await app.previewFile("Videos", "clip-xvid");
  await app.goLive();
  const projector = await app.projector();
  const live = app.liveColumn();
  const preview = app.previewColumn();
  const video = projector.locator('canvas[data-frame-key^="video:"]');
  const overlay = projector.locator("[data-countdown-overlay]");
  await live.getByRole("button", { name: "Repetir video" }).click();
  await expect.poll(() => moving(projector, "video:")).toBe(true);
  await video.evaluate((node) => node.setAttribute("data-test-playing-video", "yes"));
  await app.previewFile("Videos", "clip-xvid");
  await preview.getByRole("button", { name: "Repetir video" }).click();
  await preview.getByRole("button", { name: "Reproducir", exact: true }).click();
  await expect.poll(() => moving(control, "preview:")).toBe(true);

  await app.openResources("Funciones", "Utilidades");
  const scene = control.getByRole("list", { name: "Escenas de tiempo" }).getByRole("listitem").filter({ hasText: title });
  await scene.click();
  await expect(preview.locator("[data-countdown-overlay]").getByText("Culto en breve")).toBeVisible();
  await expect(overlay).toHaveCount(0);
  await expect.poll(() => moving(control, "preview:")).toBe(true);
  await app.goLive();
  await expect(overlay.getByText("Culto en breve")).toBeVisible();
  await expect(overlay.getByText("Bienvenidos")).toBeVisible();
  await expect(overlay.getByText("Culto en breve")).toHaveCSS("font-weight", "600");
  await expect(video).toHaveAttribute("data-test-playing-video", "yes");
  await expect.poll(() => moving(projector, "video:")).toBe(true);
  const digits = overlay.locator(".tabular-nums");
  const liveTimer = live.getByText(title, { exact: true }).locator("xpath=..");
  await liveTimer.getByRole("button", { name: "Pausar", exact: true }).click();
  const paused = await digits.innerText();

  await scene.click();
  const previewDigits = preview.locator("[data-countdown-overlay] .tabular-nums");
  await expect(previewDigits).toHaveText("00:09");
  await preview.getByRole("button", { name: "Arrancar", exact: true }).click();
  await expect(previewDigits).not.toHaveText("00:09");
  await expect(digits).toHaveText(paused);

  await liveTimer.getByRole("button", { name: "Ocultar", exact: true }).click();
  await expect(overlay).toHaveCount(0);
  await expect(video).toHaveAttribute("data-test-playing-video", "yes");
  await expect.poll(() => moving(projector, "video:")).toBe(true);
  await liveTimer.getByRole("button", { name: "EN VIVO", exact: true }).click();
  await expect(digits).toHaveText(paused);

  await control.getByRole("button", { name: "NEGRO", exact: true }).click();
  await expect(overlay).toHaveCount(0);
  await control.getByRole("button", { name: "NEGRO", exact: true }).click();
  await expect(digits).toHaveText(paused);
  await control.getByRole("button", { name: "LOGO", exact: true }).click();
  await expect(overlay).toHaveCount(0);
  await control.getByRole("button", { name: "LOGO", exact: true }).click();
  await expect(digits).toHaveText(paused);
  await expect(video).toHaveAttribute("data-test-playing-video", "yes");

  await liveTimer.getByRole("button", { name: "Reiniciar", exact: true }).click();
  await expect(digits).toHaveText("00:09");
  await liveTimer.getByRole("button", { name: "Arrancar", exact: true }).click();
  await liveTimer.getByRole("button", { name: "Pausar", exact: true }).click();
  await liveTimer.getByRole("button", { name: "Reanudar", exact: true }).click();
  await expect(overlay.getByText("Comenzamos")).toBeVisible({ timeout: 13_000 });
  await expect(video).toHaveAttribute("data-test-playing-video", "yes");

  await control.getByRole("list", { name: "Escenas de tiempo" }).getByRole("listitem").filter({ hasText: "Cuenta 10 minutos" }).click();
  await liveTimer.getByRole("button", { name: "Sacar del aire", exact: true }).click();
  await app.goLive();
  await expect(projector.locator("[data-countdown-overlay]")).toHaveCount(0);
  await expect(projector.getByText(/^(09|10):\d{2}$/)).toBeVisible();
});
