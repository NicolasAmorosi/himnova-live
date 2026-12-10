import fs from "node:fs";
import path from "node:path";
import { expect, relaunch, test, videoStates, type WorshipApp } from "./support/app";

/** What goes wrong during a real service — a window closed by accident, the
 *  app killed, a key pressed in the wrong place — and must not cost the
 *  operator what was on the screen or in the schedule. */

const JUAN_3_16 = "Porque de tal manera amó Dios al mundo";

const scheduleRows = (app: WorshipApp) =>
  app.control
    .locator("section")
    .filter({ has: app.control.getByRole("heading", { name: "Programa", exact: true }) })
    .getByRole("list")
    .first()
    .getByRole("listitem");

async function verseLive(app: WorshipApp) {
  await app.openChapter("Juan 3");
  await app.control.getByRole("listitem").filter({ hasText: JUAN_3_16 }).click();
  await app.goLive();
  const projector = await app.projector();
  await expect(projector.getByText(JUAN_3_16, { exact: false })).toBeVisible();
  return projector;
}

test("a projector whose renderer dies comes back by itself onto what was live, its reason in crash.log", async ({ app }) => {
  app.crashLogExpected = true;
  await verseLive(app);
  await app.electron.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()
      .find((win) => win.webContents.getURL().endsWith("/projection.html"))
      ?.webContents.forcefullyCrashRenderer(),
  );
  const crashLog = path.join(app.profile, "crash.log");
  await expect
    .poll(() => (fs.existsSync(crashLog) ? fs.readFileSync(crashLog, "utf8") : ""))
    .toMatch(/\[render-process-gone\] \S+\/projection\.html \{"reason":"(crashed|killed)"/);
  // Before, the dead window stayed up, black or frozen, and nobody was told (2026-11-15 audit, A1).
  await expect(app.control.getByText("La ventana de proyección se cayó y se volvió a abrir sola")).toBeVisible();
  await expect.poll(() => app.electron.windows().filter((page) => page.url().endsWith("/projection.html")).length).toBe(1);
  const projector = await app.projector();
  await expect(projector.getByText(JUAN_3_16, { exact: false })).toBeVisible();
});

test("an uncaught error in main is said in a box that leaves main serving the control window", async ({ app }) => {
  test.skip(process.platform === "win32", "measured on macOS and Linux, not on Windows: a box on the control window keeps main running");
  app.crashLogExpected = true;
  await app.electron.evaluate(() => {
    setTimeout(() => {
      throw new Error("zz-a23 uncaught in main");
    }, 0);
  });
  const crashLog = path.join(app.profile, "crash.log");
  await expect.poll(() => (fs.existsSync(crashLog) ? fs.readFileSync(crashLog, "utf8") : "")).toContain("zz-a23");
  // With the box open, GO LIVE, NEGRO and the engine's frames are IPC and main's own work: `showErrorBox` held main
  // until somebody clicked (2026-11-15 audit, A23).
  const within = <T>(promise: Promise<T>) =>
    Promise.race([promise.then(() => "answered"), new Promise((resolve) => setTimeout(() => resolve("main is held"), 3000))]);
  for (let i = 0; i < 3; i++) {
    expect(await within(app.invoke("engine:assets"))).toBe("answered");
    expect(await within(app.electron.evaluate(() => Date.now()))).toBe("answered");
  }
});

test("with the control window minimized, an uncaught error in main brings it back and still leaves main serving", async ({ app }) => {
  test.skip(process.platform !== "darwin", "measured on macOS: a minimized parent gets the blocking box");
  app.crashLogExpected = true;
  const control = () =>
    app.electron.evaluate(({ BrowserWindow }) => {
      const w = BrowserWindow.getAllWindows().find((win) => win.webContents.getURL().endsWith("/index.html"))!;
      return { minimized: w.isMinimized(), visible: w.isVisible() };
    });
  // The operator may minimize it mid-service with the projector up (owner, 2026-11-13).
  await app.electron.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().endsWith("/index.html"))!.minimize(),
  );
  await expect.poll(async () => (await control()).minimized).toBe(true);
  await app.electron.evaluate(() => {
    setTimeout(() => {
      throw new Error("zz-a23 uncaught with the window minimized");
    }, 0);
  });
  const crashLog = path.join(app.profile, "crash.log");
  await expect.poll(() => (fs.existsSync(crashLog) ? fs.readFileSync(crashLog, "utf8") : "")).toContain("zz-a23");
  // A minimized window is not visible: the box fell back to `showErrorBox` and held main (review of A23).
  const within = <T>(promise: Promise<T>) =>
    Promise.race([promise.then(() => "answered"), new Promise((resolve) => setTimeout(() => resolve("main is held"), 3000))]);
  for (let i = 0; i < 3; i++) {
    expect(await within(app.invoke("engine:assets"))).toBe("answered");
    expect(await within(app.electron.evaluate(() => Date.now()))).toBe("answered");
  }
  // Back on screen, with the sheet on it (the restore is animated, and the sheet waits for it): main still serves.
  await expect.poll(control).toEqual({ minimized: false, visible: true });
  await new Promise((resolve) => setTimeout(resolve, 500));
  for (let i = 0; i < 3; i++) {
    expect(await within(app.invoke("engine:assets"))).toBe("answered");
    expect(await within(app.electron.evaluate(() => Date.now()))).toBe("answered");
  }
});

test("no key of the Mac's app menu hides the app: ⌘H took the projector away with it", async ({ app }) => {
  test.skip(process.platform !== "darwin", "the app menu is the Mac's; Windows has none");
  const hide = await app.electron.evaluate(({ Menu }) => {
    const item = Menu.getApplicationMenu()
      ?.items[0]
      ?.submenu?.items.find((entry) => entry.label === "Ocultar ALIVE Presenter");
    return item ? { role: item.role ?? null, accelerator: item.accelerator ?? null } : null;
  });
  // The item is still there, without `role: "hide"` and its ⌘H (2026-11-15 audit, A21).
  expect(hide).toEqual({ role: null, accelerator: null });
});

test("a projector closed from outside is announced, and «Reabrir» brings back what was live where it was", async ({ app }) => {
  await app.addMedia("video", "clip.mp4");
  await app.previewFile("Videos", "clip");
  await app.goLive();
  const first = await app.projector();
  await expect.poll(async () => (await videoStates(first))[0]?.currentTime ?? 0).toBeGreaterThan(2);

  await first.close();
  const notice = app.control.getByRole("status").filter({ hasText: "Se cerró la ventana de proyección" });
  await expect(notice).toBeVisible();
  await notice.getByRole("button", { name: "Reabrir" }).click();

  const second = await app.projector();
  // Not on NEGRO, not back at 0:00: the same video, from where it was —
  // read from where its playback began, which a frame from 0:00 would show.
  await expect.poll(async () => (await videoStates(second))[0]?.playedFrom ?? null).not.toBeNull();
  expect((await videoStates(second))[0]?.playedFrom).toBeGreaterThan(1.8);
  expect((await videoStates(second))[0]?.opacity).toBe(1);
  await expect(notice).toHaveCount(0);
});

test("an order of service survives the app being killed", async ({ app }) => {
  await app.addMedia("video", "clip.mp4");
  await app.addMedia("image", "photo.png");
  for (const [tab, name] of [["Videos", "clip"], ["Imágenes", "photo"]] as const) {
    await app.previewFile(tab, name);
    await app.control.getByRole("tabpanel", { name: tab }).getByRole("button", { name: "Agregar al programa" }).click();
  }
  await expect(scheduleRows(app)).toHaveText([/clip/, /photo/]);
  // Past the autosave's debounce, then gone with no chance to clean up.
  await app.control.waitForTimeout(1500);
  process.kill(app.mainPid, "SIGKILL");
  await app.exited;

  const again = await relaunch(app);
  await expect(again.control.getByText("Se recuperó el programa que estabas armando")).toBeVisible();
  await expect(scheduleRows(again)).toHaveText([/clip/, /photo/]);
});

test("typing in a search box never presses a shortcut", async ({ app }) => {
  const projector = await verseLive(app);
  const search = app.control.getByRole("textbox", { name: "Libro, capítulo y versículo…" });
  await search.fill("");
  await search.pressSequentially("lbl b");
  await app.control.waitForTimeout(500);
  await expect(projector.getByText(JUAN_3_16, { exact: false })).toBeVisible();
  await expect(app.control.getByRole("button", { name: "NEGRO" })).not.toHaveAttribute("aria-pressed", "true");
});

test("with a dialog open, B and L still cover the projector — the emergency cover is never suspended", async ({ app }) => {
  const projector = await verseLive(app);
  await app.control.getByRole("button", { name: "Configuración" }).click();
  await expect(app.control.getByRole("dialog", { name: "Configuración" })).toBeVisible();
  // The one exemption from modal suspension: covering a mistake must not wait
  // for closing the dialog. B covers, L swaps the cover to the logo.
  await app.control.keyboard.press("b");
  await expect(app.control.getByRole("button", { name: "NEGRO", exact: true }).first()).toHaveAttribute("aria-pressed", "true");
  await expect(projector.getByText(JUAN_3_16, { exact: false })).toBeHidden();
  await app.control.keyboard.press("l");
  await expect(app.control.getByRole("button", { name: "LOGO", exact: true }).first()).toHaveAttribute("aria-pressed", "true");
  await expect(projector.getByText(JUAN_3_16, { exact: false })).toBeHidden();
});

test("the pointer leaving the window from a button with a tooltip raises no error", async ({ app }) => {
  // Up from the top bar into the title bar, or across to the projector's
  // screen: React reports the window itself as where the pointer went.
  const settings = app.control.getByRole("button", { name: "Configuración" });
  await settings.hover();
  const box = await settings.boundingBox();
  await app.control.mouse.move((box?.x ?? 10) + 5, -20);
  await app.control.waitForTimeout(500);
  await expect(app.control.getByText("Ocurrió un error inesperado")).toHaveCount(0);
});

test("empty files of every kind are added, previewed and sent live without an error", async ({ app }) => {
  const zero = path.join(app.profile, "zero");
  fs.mkdirSync(zero);
  for (const [kind, name] of [["video", "vacio.mp4"], ["image", "vacio.png"], ["audio", "vacio.mp3"], ["ppt", "vacio.pptx"], ["ppt", "vacio.pdf"]]) {
    fs.writeFileSync(path.join(zero, name!), "");
    await app.invoke("library:add", { kind, paths: [path.join(zero, name!)] });
  }
  // Each sent live, given the time to fail where it would.
  await app.previewFile("Imágenes", "vacio");
  await app.goLive();
  await app.projector();
  await app.control.waitForTimeout(1000);
  await app.previewFile("Videos", "vacio");
  await app.goLive();
  await app.control.waitForTimeout(1500);
  await app.previewFile("Audios", "vacio");
  await app.goLive();
  await app.control.waitForTimeout(1500);
  // The two empty decks say they cannot be opened, in the words main gives. Not «vac»: PREVIEW's header shows the
  // deck's name, «vacio», which matched with nothing said at all (2026-11-15 audit, P5).
  const cannotOpen = "No se pudo abrir el archivo como presentación";
  const decks = app.control.getByRole("tabpanel", { name: "Presentaciones" }).getByRole("button", { name: "vacio" });
  await app.previewFile("Presentaciones", "vacio");
  await expect(app.previewColumn()).toContainText(cannotOpen);
  await decks.nth(1).click();
  await expect(app.previewColumn()).toContainText(cannotOpen);
  await expect(app.control.getByRole("status").filter({ hasText: "error inesperado" })).toHaveCount(0);
});

test("with a full-screen editor open, no key drives the projector except the cover — typed in its fields or pressed on its canvas", async ({ app }) => {
  const { control } = app;
  await app.openResources("Canciones");
  const songs = control.getByRole("tabpanel", { name: "Canciones" });
  await songs.getByRole("button", { name: "Nueva canción" }).first().click();
  const editor = control.getByRole("dialog").first();
  await editor.getByRole("textbox", { name: "Título" }).fill("Teclas");
  await editor.getByRole("textbox", { name: "Letra" }).fill("[Estrofa 1]\nprimera\n\n[Coro]\nel coro");
  await editor.getByRole("button", { name: "Guardar", exact: true }).click();
  await editor.getByRole("button", { name: "Cerrar" }).first().click();
  await songs.getByRole("list", { name: "Canciones" }).getByRole("listitem").first().click();
  await app.goLive();
  const projector = await app.projector();
  await expect(projector.getByText("primera")).toBeVisible();
  const untouched = async () => {
    await expect(projector.getByText("primera")).toBeVisible();
    await expect(app.liveColumn().getByText("1/2")).toHaveCount(1);
    await expect(control.getByRole("button", { name: "NEGRO", exact: true }).first()).not.toHaveAttribute("aria-pressed", "true");
  };

  // The song editor: a song's jump keys, digits, the arrows and a remote's PageDown, typed into a note. The song left
  // PREVIEW when it went out (owner, 2026-11-15): picked again to edit it.
  await songs.getByRole("list", { name: "Canciones" }).getByRole("listitem").first().click();
  await songs.getByRole("button", { name: "Editar canción" }).click();
  const notes = editor.getByRole("textbox", { name: "Notas", exact: true });
  await notes.click();
  await control.keyboard.type("c t 2 b ");
  await control.keyboard.press("ArrowRight");
  await control.keyboard.press("PageDown");
  await expect(notes).toHaveValue("c t 2 b ");
  await untouched();
  await editor.getByRole("button", { name: "Cerrar" }).first().click();
  await control.getByRole("dialog", { name: "Hay cambios sin guardar" }).getByRole("button", { name: "Descartar cambios" }).click();

  // The themes editor, the focus on its canvas and not in a field. B, L and
  // the remote's blank key still cover (that exemption is the point); every
  // other key — arrows, Enter, PageDown — stays dead behind the editor.
  await songs.getByRole("button", { name: "Temas" }).click();
  const themes = control.getByRole("dialog", { name: "Temas" });
  await themes.getByText("Última", { exact: true }).last().click();
  for (const key of ["b", "l", "ArrowRight", "ArrowDown", "Enter", "PageDown", "."]) await control.keyboard.press(key);
  await control.waitForTimeout(500);
  // b→black, l→logo, "."→black again: covered, and the song never stepped.
  await expect(projector.getByText("primera")).toBeHidden();
  await expect(app.liveColumn().getByText("1/2")).toHaveCount(1);
  await expect(control.getByRole("button", { name: "NEGRO", exact: true }).first()).toHaveAttribute("aria-pressed", "true");
  await expect(themes).toBeVisible();
});
