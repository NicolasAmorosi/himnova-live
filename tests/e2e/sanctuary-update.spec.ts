import fs from "node:fs/promises";
import { crc32, deflateSync } from "node:zlib";
import type { Page } from "@playwright/test";
import { expect, relaunch, test, type WorshipApp } from "./support/app";
import { buildPptx, REL, SLIDE_SIZE } from "./support/pptx";

const SLIDE_COUNT = 70;

function color(index: number, right: boolean): [number, number, number] {
  return right ? [35, 92 + index * 2, 155] : [94 + index * 2, 60, 49];
}

function photo(index: number, solid?: [number, number, number]): Buffer {
  const width = 1280;
  const height = 720;
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  const chunk = (name: string, data: Buffer) => {
    const result = Buffer.alloc(data.length + 12);
    result.writeUInt32BE(data.length, 0);
    result.write(name, 4);
    data.copy(result, 8);
    result.writeUInt32BE(crc32(result.subarray(4, -4)), result.length - 4);
    return result;
  };
  const raw = Buffer.alloc(height * (1 + width * 3));
  const shades = solid ? [solid, solid] : [color(index, false), color(index, true)];
  let noise = index;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const offset = y * (1 + width * 3) + 1 + x * 3;
      const rgb = shades[x < width / 2 ? 0 : 1]!;
      noise = (Math.imul(noise, 1664525) + 1013904223) >>> 0;
      const offsetColor = (noise >>> 29) - 4;
      for (let c = 0; c < 3; c++) raw[offset + c] = rgb[c]! + offsetColor;
    }
  }
  return Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw, { level: 1 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

async function writeDeck(file: string, count = SLIDE_COUNT, randomBars = false): Promise<void> {
  const parts: Record<string, Uint8Array> = {};
  const slides = Array.from({ length: count }, (_, i) => {
    const n = i + 1;
    parts[`ppt/media/photo-${n}.png`] = photo(n);
    return {
      ...(randomBars && n === 2 ? { transition: '<p:transition spd="slow"><p:randomBar dir="vert"/></p:transition>' } : {}),
      shapes: '<p:pic><p:nvPicPr><p:cNvPr id="12" name="Full slide photo"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>' +
        '<p:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>' +
        `<p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${SLIDE_SIZE.cx}" cy="${SLIDE_SIZE.cy}"/></a:xfrm>` +
        '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>',
      rels: `<Relationship Id="rId2" Type="${REL}/image" Target="../media/photo-${n}.png"/>`,
    };
  });
  await fs.writeFile(file, buildPptx(slides, parts));
}

async function screenshotStrip(app: WorshipApp, page: Page, slide: number): Promise<void> {
  const model = page === app.control ? app.liveColumn().locator("[data-slide-model]").first() : page.locator("[data-slide-model]").last();
  await expect(model).toHaveAttribute("data-slide-model", new RegExp(`/${slide}/model$`));
  const pixels = await app.electron.evaluate(({ nativeImage }, png) => {
    const image = nativeImage.createFromBuffer(Buffer.from(png, "base64"));
    const { width, height } = image.getSize();
    const bitmap = image.toBitmap();
    return [0.2, 0.45, 0.55, 0.7, 0.9, 0.98].map((fraction) => {
      const x = Math.floor(fraction * width);
      const y = Math.floor(height / 2);
      const at = 4 * (y * width + x);
      return [bitmap[at + 2]!, bitmap[at + 1]!, bitmap[at]!];
    });
  }, (await model.screenshot()).toString("base64"));
  const mismatch = pixels.findIndex((pixel, point) => {
    const expected = color(slide, point >= 2);
    return pixel.some((channel, c) => Math.abs(channel - expected[c]!) >= 10);
  });
  const surface = page === app.control ? "Live monitor" : "projector";
  const message = `${surface} slide ${slide}: ${JSON.stringify(pixels)}`;
  if (process.env["FIELD_BASELINE"] && mismatch !== -1) console.log(`FIELD_PIXEL_MISMATCH ${message}`);
  else expect(mismatch, message).toBe(-1);
}

async function memory(app: WorshipApp, phase: string) {
  const numbers = await app.electron.evaluate(({ app }) => app.getAppMetrics().map(({ type, memory }) => ({
    type, privateKiB: memory.privateBytes ?? 0, workingSetKiB: memory.workingSetSize,
  })));
  const total = {
    phase,
    privateMiB: Math.round(numbers.reduce((sum, p) => sum + p.privateKiB, 0) / 1024),
    workingSetMiB: Math.round(numbers.reduce((sum, p) => sum + p.workingSetKiB, 0) / 1024),
    processes: numbers,
  };
  console.log(`FIELD_MEMORY ${JSON.stringify(total)}`);
  return total;
}

test("a 70-slide picture deck paints the same full frame on projector and Live monitor", async ({ app }, info) => {
  test.setTimeout(240_000);
  await fs.mkdir(info.outputDir, { recursive: true });
  const file = info.outputPath("Sanctuary QA.pptx");
  await writeDeck(file);
  await app.invoke("library:add", { kind: "ppt", paths: [file] });
  await app.addMedia("ppt", "deck.pdf");
  const samples = [await memory(app, "library imported")];
  await app.previewFile("Presentaciones", "Sanctuary QA");
  await expect(app.previewColumn().locator('[data-slide-model$="/1/model"]').first()).toBeVisible();
  await app.goLive();
  const projector = await app.projector();
  const projectorModel = projector.locator("[data-slide-model]").last();
  for (let slide = 1; slide <= SLIDE_COUNT; slide++) {
    if (slide > 1) await app.control.locator("body").press("ArrowRight");
    await expect(projectorModel).toHaveAttribute("data-slide-model", new RegExp(`/${slide}/model$`));
    if ([1, 2, 33, 54, 70].includes(slide)) {
      await screenshotStrip(app, projector, slide);
      await screenshotStrip(app, app.control, slide);
      samples.push(await memory(app, `slide ${slide}`));
    }
  }
  for (let i = 0; i < 14; i++) await app.control.locator("body").press("ArrowLeft");
  for (let i = 0; i < 10; i++) await app.control.locator("body").press("ArrowRight");
  await screenshotStrip(app, projector, 66);
  await screenshotStrip(app, app.control, 66);
  await app.previewFile("Presentaciones", "deck");
  await expect(app.previewColumn().locator('img[src^="worship://deck/"]').first()).toBeVisible();
  await app.goLive();
  await expect(projector.locator('img[src^="worship://deck/"]').last()).toBeVisible();
  samples.push(await memory(app, "switched to PDF"));
  await app.control.waitForTimeout(3000);
  samples.push(await memory(app, "settled on PDF"));
  if (process.env["FIELD_IDLE_SAMPLE"]) {
    await app.control.waitForTimeout(65_000);
    samples.push(await memory(app, "PDF idle after 68 seconds"));
  }
  await info.attach("memory.json", { body: JSON.stringify(samples, null, 2), contentType: "application/json" });
});

test("a PowerPoint random-bars transition reveals one copy of the arriving model", async ({ app }, info) => {
  await fs.mkdir(info.outputDir, { recursive: true });
  const file = info.outputPath("Bars QA.pptx");
  await writeDeck(file, 3, true);
  await app.invoke("library:add", { kind: "ppt", paths: [file] });
  await app.previewFile("Presentaciones", "Bars QA");
  await expect(app.previewColumn().locator('[data-slide-model$="/1/model"]').first()).toBeVisible();
  await app.goLive();
  const projector = await app.projector();
  await expect(projector.locator("[data-contrast-scene]")).toHaveCount(1);
  await screenshotStrip(app, projector, 1);
  await app.control.keyboard.press("ArrowRight");
  const clip = projector.locator('clipPath[clipPathUnits="objectBoundingBox"]');
  await expect(clip.locator("rect")).toHaveCount(60);
  await expect(projector.locator('[data-slide-model$="/2/model"]')).toHaveCount(1);
  await expect(clip).toHaveCount(0);
  await screenshotStrip(app, projector, 2);
});

test("timer canvas drag persists across launch and contrast modes stay independent", async ({ app: first }) => {
  const title = "Timer QA";
  function editor(app: WorshipApp) {
    return app.control.getByRole("dialog", { name: "Escenas de tiempo" });
  }
  await first.openResources("Funciones", "Utilidades");
  await first.control.getByRole("button", { name: "Editar escenas", exact: true }).click();
  const initial = editor(first);
  await initial.getByRole("button", { name: "Nueva escena" }).first().click();
  await initial.getByRole("textbox", { name: "Nombre", exact: true }).fill(title);
  await initial.getByRole("group", { name: "Línea de arriba", exact: true }).getByRole("textbox").fill("Timer text");
  await initial.getByRole("button", { name: "Restablecer al centro" }).click();
  const text = initial.getByText("Timer text", { exact: true });
  const bounds = (await text.boundingBox())!;
  const block = text.locator("..");
  const stage = (await text.locator("xpath=ancestor::*[@data-contrast-scene]").boundingBox())!;
  expect(await block.evaluate((node) => node.style.left)).toBe("50%");
  const cx = bounds.x + bounds.width / 2;
  const cy = bounds.y + bounds.height / 2;
  await first.control.mouse.move(cx, cy);
  await first.control.mouse.down();
  await first.control.mouse.move(cx + stage.width * 0.22, cy - stage.height * 0.18, { steps: 5 });
  await first.control.mouse.up();
  const x = await block.evaluate((node) => parseFloat(node.style.left));
  const y = await block.evaluate((node) => parseFloat(node.style.top));
  expect(x).toBeGreaterThan(60);
  expect(y).toBeLessThan(43);
  await initial.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(first.control.getByRole("status").filter({ hasText: title })).toBeVisible();
  await first.quit();

  const app = await relaunch(first);
  await app.openResources("Funciones", "Utilidades");
  const row = app.control.getByRole("list", { name: "Escenas de tiempo" }).getByRole("listitem").filter({ hasText: title });
  await row.click();
  const preview = app.previewColumn().getByText("Timer text", { exact: true });
  await expect.poll(() => preview.locator("..").evaluate((node) => [parseFloat(node.style.left), parseFloat(node.style.top)])).toEqual([x, y]);
  await app.goLive();
  const projector = await app.projector();
  const liveText = projector.getByText("Timer text", { exact: true });
  await expect.poll(() => liveText.locator("..").evaluate((node) => [parseFloat(node.style.left), parseFloat(node.style.top)])).toEqual([x, y]);
  await expect(liveText).toHaveCSS("color", "rgb(130, 153, 178)");
  await row.click();
  await app.control.getByRole("combobox", { name: "Contraste de texto en PREVIEW" }).click();
  await app.control.getByRole("option", { name: "Invertir" }).click();
  await expect(preview).toHaveCSS("color", "rgb(0, 0, 0)");
  await expect(liveText).toHaveCSS("color", "rgb(130, 153, 178)");
  await app.control.getByRole("combobox", { name: "Contraste de texto en LIVE" }).click();
  await app.control.getByRole("option", { name: "Auto", exact: true }).click();
  await expect(liveText).toHaveCSS("color", "rgb(255, 255, 255)");
});

test("operator fullscreen is opt-in and exits on Escape", async ({ app }) => {
  const state = () => app.electron.evaluate(({ BrowserWindow, screen }) => {
    const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().endsWith("/index.html"))!;
    return { fullscreen: win.isFullScreen(), content: win.getContentBounds(), display: screen.getDisplayMatching(win.getBounds()).bounds };
  });
  expect((await state()).fullscreen).toBe(false);
  const press = (keyCode: string) => app.electron.evaluate(({ BrowserWindow }, key) => {
    const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().endsWith("/index.html"))!;
    win.focus();
    win.webContents.sendInputEvent({ type: "keyDown", keyCode: key });
    win.webContents.sendInputEvent({ type: "keyUp", keyCode: key });
  }, keyCode);
  await press("F11");
  await expect.poll(async () => (await state()).fullscreen).toBe(true);
  const { content, display } = await state();
  expect(content).toEqual(display);
  await press("Escape");
  await expect.poll(async () => (await state()).fullscreen).toBe(false);
});

test("Windows places native fullscreen on the selected display and restores it after a disconnect", async ({ app }) => {
  test.skip(process.platform !== "win32", "Windows projection placement");
  // Simulate a second display role on the available Windows screen. The HWND
  // still enters real native fullscreen. This fixture does not model a
  // second physical screen's DPI, coordinates, taskbar or graphics link.
  const secondId = await app.electron.evaluate(({ screen }) => {
    const own = screen.getPrimaryDisplay();
    const second = { ...own, id: own.id + 1, label: "QA external" };
    const mock = { own, second, connected: true };
    Object.assign(globalThis, { mockProjectionScreen: mock });
    screen.getAllDisplays = () => mock.connected ? [own, second] : [own];
    return second.id;
  });
  await app.invoke("projection:open", { displayId: secondId });
  const projector = await app.projector();
  const state = () => app.electron.evaluate(({ BrowserWindow, screen }) => {
    const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().endsWith("/projection.html"))!;
    return {
      visible: win.isVisible(), fullScreen: win.isFullScreen(), onTop: win.isAlwaysOnTop(),
      fillsDisplay: JSON.stringify(win.getContentBounds()) === JSON.stringify(screen.getPrimaryDisplay().bounds),
    };
  });
  const active = { visible: true, fullScreen: true, onTop: true, fillsDisplay: true };
  await expect.poll(state).toEqual(active);
  async function setConnected(value: boolean) {
    await app.electron.evaluate(({ screen }, connected) => {
      const { mockProjectionScreen: mock } = globalThis as unknown as { mockProjectionScreen: { connected: boolean; second: Electron.Display } };
      mock.connected = connected;
      screen.emit(connected ? "display-added" : "display-removed", {}, mock.second);
    }, value);
  }
  await setConnected(false);
  await expect.poll(async () => (await state()).visible).toBe(false);
  await setConnected(true);
  await expect.poll(state).toEqual(active);
  expect(await app.projector()).toBe(projector);
  await app.invoke("projection:close");
});

test.describe("contrast over a live background", () => {
  test.use({ chromiumArgs: ["--engine-video"] });

  test("a running transparent countdown adapts to light and dark images and motion while staying on air", async ({ app }, info) => {
    await fs.mkdir(info.outputDir, { recursive: true });
    const light = info.outputPath("QA light.png");
    const dark = info.outputPath("QA dark.png");
    await fs.writeFile(light, photo(33, [246, 246, 246]));
    await fs.writeFile(dark, photo(33, [15, 15, 15]));
    await app.invoke("library:add", { kind: "image", paths: [light, dark] });
    await app.previewFile("Imágenes", "QA light");
    await app.goLive();
    const projector = await app.projector();

    await app.openResources("Funciones", "Utilidades");
    await app.control.getByRole("button", { name: "Editar escenas", exact: true }).click();
    const editor = app.control.getByRole("dialog", { name: "Escenas de tiempo" });
    await editor.getByRole("button", { name: "Nueva escena" }).first().click();
    await editor.getByRole("textbox", { name: "Nombre", exact: true }).fill("QA Overlay");
    await editor.getByRole("group", { name: "Duración", exact: true }).getByRole("textbox").fill("2:00");
    await editor.getByRole("switch", { name: "Transparente / Usar el fondo actual" }).check();
    await editor.getByRole("button", { name: "Guardar", exact: true }).click();
    await expect(app.control.getByRole("status").filter({ hasText: "QA Overlay" })).toBeVisible();
    await editor.getByRole("button", { name: "Cerrar" }).first().click();
    await app.control.getByRole("list", { name: "Escenas de tiempo" }).getByRole("listitem").filter({ hasText: "QA Overlay" }).click();
    await app.goLive();

    const timer = projector.locator("[data-countdown-overlay] .tabular-nums");
    await expect(timer).toHaveText(/^0[12]:\d\d$/);
    await app.control.getByRole("combobox", { name: "Contraste de texto en LIVE" }).click();
    await app.control.getByRole("option", { name: "Auto", exact: true }).click();
    await expect(timer).toHaveCSS("color", "rgb(0, 0, 0)");
    await expect(timer).toHaveText(/^01:\d\d$/);
    const before = await timer.textContent();
    await app.previewFile("Imágenes", "QA dark");
    await app.goLive();
    await expect(timer).toHaveCSS("color", "rgb(255, 255, 255)");
    await expect(timer).not.toHaveText(before!);
    await expect(timer).toHaveText(/^01:\d\d$/);

    await app.addMedia("video", "contrast-motion.mp4");
    await app.previewFile("Videos", "contrast-motion");
    await app.goLive();
    const video = projector.locator('canvas[data-frame-key^="video:"]');
    // The engine's first frame on a cold start can take longer than the suite's
    // default expect window on a slow machine; the canvas mounting at all is
    // the assertion, not the engine's startup speed.
    await expect(video).toBeVisible({ timeout: 60_000 });
    await expect(timer).toHaveCSS("color", "rgb(0, 0, 0)");
    // One brief dark flash in the fixture should leave the text treatment alone.
    await projector.evaluate(() => {
      const text = document.querySelector<HTMLElement>("[data-countdown-overlay] .tabular-nums")!;
      const changes: string[] = [];
      Object.assign(window, { contrastChanges: changes });
      new MutationObserver(() => {
        changes.push(getComputedStyle(text).color);
      }).observe(text, { attributes: true, attributeFilter: ["style"] });
    });
    await expect(timer).toHaveCSS("color", "rgb(255, 255, 255)", { timeout: 8000 });
    const changes = await projector.evaluate(() => (window as unknown as { contrastChanges: string[] }).contrastChanges);
    expect(changes).toEqual(["rgb(255, 255, 255)"]);
    await expect(timer).toHaveText(/^01:\d\d$/);
  });
});
