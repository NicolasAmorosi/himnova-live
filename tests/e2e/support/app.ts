import { execFileSync } from "node:child_process";
import Database from "better-sqlite3";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  _electron as electron,
  test as base,
  expect,
  type ElectronApplication,
  type Locator,
  type Page,
} from "@playwright/test";
import type { AssetKind } from "../../../src/shared/constants";
import type { MediaAsset } from "../../../src/shared/types/media";
import type { Locale } from "../../../src/shared/types/settings";
import { textAt, translate } from "./locale";
import { ROOT, fixture } from "./paths";

/**
 * The launch flags from the CDP recipe
 * (`.claude/knowledge/occluded-electron-window-has-no-rendering-lifecycle.md`):
 * without them a control window hidden behind the fullscreen projector stops
 * rendering, and input reaches it seconds late.
 */
const FLAGS = [
  "--disable-backgrounding-occluded-windows",
  "--disable-renderer-backgrounding",
  "--disable-background-timer-throttling",
  // Against the packaged app the launch check would reach GitHub in every
  // test. The update suite serves its own feed and asks by hand, or turns it
  // back on with `test.use({ launchCheck: true })`.
  "--no-update-check",
  // The suite was written against a bare profile: no sample backgrounds,
  // themes or overlays. `starter-look.spec.ts` turns the look back on.
  "--no-starter-look",
  // Every test is a new profile, which main welcomes; `welcome.spec.ts` turns it back on.
  "--no-welcome",
  // …and never tells what changed («Novedades»), a profile brought from an older build included;
  // `test.use({ chromiumArgs: ["--whats-new"] })` turns it back on (`whats-new.spec.ts`).
  "--no-whats-new",
  // …and links the computer's own Videos, Pictures, Music and Documents in Media: not this machine's.
  "--no-system-folders",
  // The suite was written against a projector that opens on the first GO LIVE, BLACK or LOGO; `screens.spec.ts`
  // turns the launch's own opening back on.
  "--no-auto-projector",
  // Windows plays every video on the media engine (`ENGINE_PLAYS_EVERY_PICTURE`); the suite's specs read a `<video>`.
  // `test.use({ chromiumArgs: ["--engine-video"] })` turns the engine back on (`media-engine.spec.ts`).
  "--chromium-video",
];

/** What the renderer's global handlers log before showing the "error
 *  inesperado" toast (`lib/global-error-handlers.ts`), plus main's crash path.
 *  Any of these in a run is a bug, whatever the test was checking. */
// A stalled engine nudged back (`watchStall`) is flagged too: whether the test passed or not, the
// engine stopped where it should have played, or the watch fired where it should not have.
const UNEXPECTED = [
  /\[renderer\] unhandled rejection/,
  // The ErrorBoundary's line too («uncaught render error»).
  /\[renderer\] uncaught (render )?error/,
  // Chromium's own line for any window: only the control window installs the handlers above, so a throw or a
  // rejection in the projector, the stage or the NDI copy said nothing else (2026-11-15 audit, PRUEBAS-02).
  /CONSOLE[:(][^\]]*\] "Uncaught /,
  /\[uncaughtException\]/,
  /\[unhandledRejection\]/,
  /\[engine\] live \w+ should play but stays/,
];

export class WorshipApp {
  /** Resolves when the process is gone. Tracked here because Playwright
   *  disposes `electron.process()` along with the app once it has exited. */
  readonly exited: Promise<void>;
  private hasExited = false;
  /** Set by a test that kills a renderer on purpose: its `crash.log` line is the point, not a bug. */
  crashLogExpected = false;

  private constructor(
    readonly electron: ElectronApplication,
    readonly control: Page,
    readonly profile: string,
    readonly log: string[],
    /** Electron main's own pid. Not `electron.process().pid`: on Windows Playwright
     *  starts the app through `cmd.exe`, and killing that left the app alive. */
    readonly mainPid: number,
    readonly locale: Locale,
    readonly starterLook: boolean,
    readonly welcome: boolean,
    readonly chromiumArgs: string[],
  ) {
    this.exited = new Promise((resolve) =>
      electron.process().once("exit", () => {
        this.hasExited = true;
        resolve();
      }),
    );
  }

  /** Starts the built app on `profile`, an empty directory for a first launch
   *  or a previous run's for a relaunch. `once` goes to this launch only, never to a `relaunch`. */
  static async launch(
    profile: string,
    launchCheck = false,
    locale: Locale = "es",
    starterLook = false,
    welcome = false,
    chromiumArgs: string[] = [],
    once: string[] = [],
  ): Promise<WorshipApp> {
    // `WORSHIP_E2E_EXECUTABLE` runs the suite against an INSTALLED build
    // (`release/mac-arm64/Himnova Live.app/Contents/MacOS/Himnova Live`, or
    // `Himnova Live.exe` on the church PC) instead of `electron .` on `out/`:
    // what ships resolves the media engine, the migrations and the bibles from the
    // package's own `resources/`, which only a packaged run exercises.
    const executable = process.env["WORSHIP_E2E_EXECUTABLE"];
    // Every test starts a new profile, and a new profile starts in the OS's
    // language (`main/i18n/system-locale.ts`): pinned, so the suite reads the
    // same Spanish on any machine — or `locale`, for the screenshots.
    const dropped = [
      launchCheck && "--no-update-check",
      starterLook && "--no-starter-look",
      welcome && "--no-welcome",
      // `test.use({ chromiumArgs: ["--auto-projector"] })`: the projector opens by itself, as it does for a church.
      chromiumArgs.includes("--auto-projector") && "--no-auto-projector",
      chromiumArgs.includes("--whats-new") && "--no-whats-new",
      chromiumArgs.includes("--engine-video") && "--chromium-video",
    ];
    const flags = [...FLAGS.filter((flag) => !dropped.includes(flag)), `--lang=${locale}`, ...chromiumArgs, ...once];
    const app = await electron.launch({
      cwd: ROOT,
      ...(executable
        ? { executablePath: executable, args: [`--user-data-dir=${profile}`, ...flags] }
        : { args: [ROOT, `--user-data-dir=${profile}`, ...flags] }),
      // Sends every renderer `console.*` to stderr, so the log has both sides.
      env: { ...process.env, ELECTRON_ENABLE_LOGGING: "1" },
    });
    const log: string[] = [];
    const collect = (chunk: Buffer) => log.push(...String(chunk).split("\n").filter((line) => line.trim() !== ""));
    app.process().stdout?.on("data", collect);
    app.process().stderr?.on("data", collect);

    const control = await app.firstWindow();
    await expect(control.getByRole("button", { name: textAt("actions.goLive", locale), exact: true })).toBeVisible();
    return new WorshipApp(app, control, profile, log, await app.evaluate(() => process.pid), locale, starterLook, welcome, chromiumArgs);
  }

  /** `text`, written as the app's Spanish, in this app's language — see `translate`. */
  tr(text: string, vars?: Record<string, string>): string {
    return translate(text, this.locale, vars);
  }

  /** An IPC call through the same bridge the UI uses. For SETUP only — what a
   *  test checks goes through the real UI (native dialogs are the reason this
   *  exists: CDP cannot drive them). */
  async invoke<T>(channel: string, req?: unknown): Promise<T> {
    type Bridge = { worship: { invoke: (channel: string, req: unknown) => Promise<unknown> } };
    const result = await this.control.evaluate(
      ([c, r]) => (window as unknown as Bridge).worship.invoke(c, r),
      [channel, req] as const,
    );
    const typed = result as { ok: true; data: T } | { ok: false; error: { code: string; message: string } };
    if (!typed.ok) throw new Error(`${channel} → ${typed.error.code}: ${typed.error.message}`);
    return typed.data;
  }

  /** Adds generated fixtures to the library, as "Agregar" would. */
  addMedia(kind: AssetKind, ...names: string[]): Promise<MediaAsset[]> {
    return this.invoke<MediaAsset[]>("library:add", { kind, paths: names.map(fixture) });
  }

  /**
   * Answers the NEXT native open dialog with `filePaths` (or a cancel, with
   * none), so a test can press the real «Agregar», «Elegir archivo…» or
   * «Importar versión» button. Every dialog of the app goes through
   * `dialog.showOpenDialog` (`main/ipc/open-dialog.ts`); this swaps it for one
   * call and puts the original back.
   */
  async answerOpenDialog(...filePaths: string[]): Promise<void> {
    await this.electron.evaluate(({ dialog }, paths) => {
      const original = dialog.showOpenDialog.bind(dialog);
      dialog.showOpenDialog = () => {
        dialog.showOpenDialog = original;
        return Promise.resolve({ canceled: paths.length === 0, filePaths: paths });
      };
    }, filePaths);
  }

  /** Answers the NEXT native save dialog with `filePath` (or a cancel, with
   *  none) — `answerOpenDialog`'s twin, for «Exportar». */
  async answerSaveDialog(filePath?: string): Promise<void> {
    await this.electron.evaluate(({ dialog }, file) => {
      const original = dialog.showSaveDialog.bind(dialog);
      dialog.showSaveDialog = () => {
        dialog.showSaveDialog = original;
        return Promise.resolve({ canceled: !file, filePath: file ?? "" });
      };
    }, filePath);
  }

  /** The right-hand column: the LIVE monitor and everything that controls
   *  what is on the projector. */
  liveColumn(): Locator {
    const title = this.control.getByRole("heading", { name: textAt("live.title", this.locale) });
    return this.control.locator("section").filter({ has: title });
  }

  /** The centre column: PREVIEW and its grid. */
  previewColumn(): Locator {
    return this.control.locator("section").filter({ has: this.control.getByRole("heading", { name: this.tr("PREVIEW") }) });
  }

  /** Settings ▸ Sonido ▸ «Mostrar las tiras» off: each media row has its own volume again (owner, 2026-11-15, D2),
   *  for the specs that drive it. Through Settings, as the operator does: `settings:set` never reaches the open window. */
  async audioStripsOff(): Promise<void> {
    await this.control.getByRole("button", { name: this.tr("Configuración") }).click();
    const settings = this.control.getByRole("dialog", { name: this.tr("Configuración") });
    await settings.getByRole("tab", { name: this.tr("Sonido") }).click();
    const strips = settings.getByRole("switch", { name: this.tr("Mostrar las tiras") });
    await strips.click();
    await expect(strips).not.toBeChecked();
    await settings.getByRole("button", { name: this.tr("Volver") }).click();
    await expect(settings).toBeHidden();
  }

  /** The top bar's EN VIVO, which every kind of content shares. (A plate's
   *  own row carries a second one, and so does a time scene's.) */
  goLive(): Promise<void> {
    return this.control.getByRole("button", { name: textAt("actions.goLive", this.locale), exact: true }).first().click();
  }

  /** The row PREVIEW took by itself after a GO LIVE ignores GO LIVE for half a second (`TOOK_ITSELF_HOLD_MS` in
   *  `preview.ts`: a double click or a bouncing Enter sent two rows). An operator sending it next is that much later. */
  pastAutoPreviewHold(): Promise<void> {
    return this.control.waitForTimeout(600);
  }

  /** A resource tab, and one of its inner tabs. */
  async openResources(
    tab: "Biblia" | "Canciones" | "Medios" | "Funciones",
    inner?: "Videos" | "Imágenes" | "Audios" | "Presentaciones" | "Utilidades" | "Placas",
  ): Promise<void> {
    await this.control.getByRole("tab", { name: this.tr(tab) }).click();
    if (inner) await this.control.getByRole("tab", { name: this.tr(inner) }).click();
  }

  /** Loads a chapter in the Bible tab the way an operator does — typed, then
   *  Enter — waiting for the match first: on a cold start the book list loads
   *  after the window, and an Enter with nothing to pick is ignored. */
  async openChapter(reference: string): Promise<void> {
    await this.openResources("Biblia");
    const panel = this.control.getByRole("tabpanel", { name: this.tr("Biblia") });
    await panel.getByRole("textbox", { name: this.tr("Libro, capítulo y versículo…") }).fill(reference);
    await expect(panel.getByRole("listitem").filter({ hasText: new RegExp(`^${reference}$`) })).toBeVisible();
    await this.control.keyboard.press("Enter");
  }

  /** Clicks a library tile: PREVIEW only. */
  async previewFile(inner: "Videos" | "Imágenes" | "Audios" | "Presentaciones", name: string): Promise<void> {
    await this.openResources("Medios", inner);
    await this.control.getByRole("tabpanel", { name: inner }).getByRole("button", { name }).first().click();
  }

  /** The projection window. It only exists once something went live. */
  async projector(): Promise<Page> {
    const open = this.electron.windows().find((page) => page.url().endsWith("/projection.html"));
    const page =
      open ??
      (await this.electron.waitForEvent("window", { predicate: (p) => p.url().endsWith("/projection.html") }));
    await page.waitForLoadState("domcontentloaded");
    return page;
  }

  hasProjector(): boolean {
    return this.electron.windows().some((page) => page.url().endsWith("/projection.html"));
  }

  unexpectedErrors(): string[] {
    return this.log.filter((line) => UNEXPECTED.some((pattern) => pattern.test(line)));
  }

  /**
   * A real quit, the way ⌘Q / closing the window does it: through
   * `before-quit` and the close guard. `answer` is what to do if the control
   * window asks first («Cerrar igualmente» or «Cancelar»); with "cancel" the
   * app must stay alive, so this resolves once the question is answered.
   */
  async quit(answer: "close" | "cancel" = "close"): Promise<void> {
    const exited = this.exited;
    await this.electron.evaluate(({ app }) => app.quit());
    // Only the close guard's own question: Ajustes or Programas may still be
    // open, and a slow machine shows those before the process is gone.
    const dialog = this.control
      .getByRole("dialog", { name: this.tr("¿Cerrar sin guardar?") })
      .or(this.control.getByRole("dialog", { name: this.tr("¿Cerrar la app?") }))
      .or(this.control.getByRole("dialog", { name: this.tr("¿Cerrar la app para actualizar?") }));
    const asked = dialog.waitFor({ state: "visible", timeout: 5_000 }).then(
      () => true,
      () => false,
    );
    if (await Promise.race([exited.then(() => false), asked])) {
      if (answer === "cancel") {
        await dialog.getByRole("button", { name: this.tr("Cancelar") }).click();
        await expect(dialog).toBeHidden();
        return;
      }
      // The answer ends the process, which can take the page down before the
      // click returns («Target page, context or browser has been closed», seen
      // on Linux). A click that failed for any other reason never exits, below.
      await dialog
        .getByRole("button", { name: this.tr("Cerrar igualmente") })
        .click()
        .catch(() => undefined);
    }
    await exited;
  }

  /**
   * Teardown: ends the process without asking anything. Bounded, because once
   * in a few dozen runs the process outlived `app.exit(0)` and the worker hung
   * for minutes with nothing to show: now a stuck process gets sampled into
   * this app's log, SIGKILLed, and the test fails saying so.
   */
  async kill(): Promise<void> {
    if (this.hasExited) return;
    const within = (promise: Promise<unknown>, ms: number) =>
      Promise.race([promise.then(() => true), new Promise<false>((resolve) => setTimeout(() => resolve(false), ms))]);
    const answered = await within(this.electron.evaluate(({ app }) => app.exit(0)).catch(() => undefined), 5_000);
    if (await within(this.exited, 10_000)) return;
    this.log.push(`[e2e] the app did not exit (app.exit ${answered ? "answered" : "never answered"})`, sampleOf(this.mainPid));
    process.kill(this.mainPid, "SIGKILL");
    await this.exited;
    throw new Error("the app did not exit within 15 s of app.exit(0) — its sample is at the end of app.log");
  }
}

/** Where a stuck process is, for the log: `sample` on macOS, the bare process
 *  line elsewhere. */
function sampleOf(pid: number): string {
  try {
    return process.platform === "darwin"
      ? execFileSync("sample", [String(pid), "2"], { encoding: "utf8" })
      : execFileSync("ps", ["-o", "pid,stat,etime,command", "-p", String(pid)], { encoding: "utf8" });
  } catch (error) {
    return `(no sample: ${String(error)})`;
  }
}

/** The video elements of a window, as numbers a test can compare. */
export function videoStates(page: Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll("video")].map((video) => ({
      src: video.currentSrc || video.src,
      currentTime: video.currentTime,
      /** Where playback actually began (`played`), or `null` before any frame
       *  played. Not `currentTime`: `play()` flips `paused` at readyState 0,
       *  when `currentTime` still reads 0 for a video whose mount-time seek
       *  has not landed yet. */
      playedFrom: video.played.length > 0 ? video.played.start(0) : null,
      paused: video.paused,
      videoWidth: video.videoWidth,
      readyState: video.readyState,
      volume: video.volume,
      muted: video.muted,
      opacity: Number(getComputedStyle(video).opacity),
    })),
  );
}

/** The media engine's canvases of a window (`EngineVideo`), by the key their
 *  frames come under: the size the last frame gave them, and a sample of their
 *  pixels, which moves while the video plays and stands still while it does not. */
export function engineStates(page: Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLCanvasElement>("canvas[data-frame-key]")].map((canvas) => {
      let sample = 0;
      if (canvas.width > 0) {
        const pixels = canvas.getContext("2d")?.getImageData(0, 0, canvas.width, canvas.height).data ?? [];
        for (let i = 0; i < pixels.length; i += 4099) sample += pixels[i] ?? 0;
      }
      return {
        key: canvas.dataset.frameKey ?? "",
        width: canvas.width,
        sample,
        opacity: Number(getComputedStyle(canvas).opacity),
      };
    }),
  );
}

/** The engine canvas whose frames come under a key starting with `prefix`. */
export async function engineCanvas(page: Page, prefix: string) {
  return (await engineStates(page)).find((state) => state.key.startsWith(prefix)) ?? null;
}

/** Whether that canvas's picture changes over 400 ms: the video is playing. */
export async function moving(page: Page, prefix: string): Promise<boolean> {
  const before = await engineCanvas(page, prefix);
  await page.waitForTimeout(400);
  const after = await engineCanvas(page, prefix);
  return before !== null && after !== null && before.width > 0 && before.sample !== after.sample;
}

/**
 * How long until `read` gives something other than `from`, sampled every ~10 ms, and what it gave. For timings with
 * two sides: «by 8 s» let a slide that lasts twice as long pass (2026-11-10 review, agent3-17).
 */
export async function msUntilChange<T>(read: () => Promise<T>, from: T, timeoutMs: number): Promise<{ ms: number; value: T }> {
  const start = performance.now();
  for (;;) {
    const value = await read();
    const ms = performance.now() - start;
    if (value !== from) return { ms, value };
    if (ms > timeoutMs) throw new Error(`still ${String(from)} after ${timeoutMs} ms`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

export function audioStates(page: Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll("audio")].map((audio) => ({
      src: audio.currentSrc || audio.src,
      currentTime: audio.currentTime,
      paused: audio.paused,
      readyState: audio.readyState,
      volume: audio.volume,
      loop: audio.loop,
    })),
  );
}

/**
 * The database of this worker's first bare profile, just after its first launch (2026-11-15 audit, R35). A new profile
 * costs every test its first launch: the bundled Bibles seeded, the migrations, the seeds. A test with every option
 * at its default starts instead from a copy of this one, which is that same first launch, and saves ~0.8 s (measured
 * on the M3, 13 launches of each interleaved in one run: 1.8 s against 1.0 s to a usable window, medians). Built in
 * the same run, so it is never from another build;
 * a worker that starts again after a failure builds its own. `E2E_FRESH_PROFILES=1` turns it off.
 */
let template: string | null = null;
process.on("exit", () => {
  if (template) fs.rmSync(template, { force: true });
});

/** A consistent copy of the profile's database while the app holds it (WAL): `VACUUM INTO`, never a file copy. */
function snapshotTemplate(profile: string): string | null {
  const file = path.join(os.tmpdir(), `worship-e2e-template-${process.pid}.db`);
  fs.rmSync(file, { force: true });
  const db = new Database(path.join(profile, "worship.db"));
  try {
    db.prepare("VACUUM INTO ?").run(file);
    return file;
  } catch (error) {
    console.warn(`[e2e] no template profile, every test starts fresh: ${String(error)}`);
    return null;
  } finally {
    db.close();
  }
}

type Fixtures = {
  app: WorshipApp;
  appLocale: Locale;
  /** A new profile even with every option at its default: for a test whose point is the very first launch. */
  freshProfile: boolean;
  profileDir: string;
  launchCheck: boolean;
  starterLook: boolean;
  welcome: boolean;
  chromiumArgs: string[];
};

export const test = base.extend<Fixtures>({
  /** Whether `app` runs main's update check ten seconds after launch. */
  launchCheck: [false, { option: true }],
  /** Whether `app` starts with the starter look (backgrounds, themes, overlays). */
  starterLook: [false, { option: true }],
  /** Whether `app` starts with the first-run welcome screen, as a church's first launch does. */
  welcome: [false, { option: true }],
  /** Extra Chromium switches for `app`, e.g. `--use-angle=d3d11-warp` to draw on WARP. */
  chromiumArgs: [[], { option: true }],
  /** The language `app` starts in (`--lang`). Spanish, which the specs are written in. */
  appLocale: ["es", { option: true }],
  freshProfile: [false, { option: true }],
  // A fresh profile per test, removed afterwards. Playwright requires the
  // destructuring pattern even for a fixture that needs no other fixture.
  // eslint-disable-next-line no-empty-pattern -- Playwright's fixture signature
  profileDir: async ({}, use) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "worship-e2e-profile-"));
    await use(dir);
    // Up to ~11 s: on a loaded 4-CPU Linux box a child of the app still being
    // torn down after `app.exit(0)` was seen writing in the profile while it
    // was removed (`ENOTEMPTY` after 5 retries, the test itself had passed).
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  },

  app: async ({ appLocale, freshProfile, profileDir, launchCheck, starterLook, welcome, chromiumArgs }, use, testInfo) => {
    // Only a profile the template is a first launch of: Spanish, bare, nothing turned back on.
    const plain =
      !freshProfile &&
      !process.env["E2E_FRESH_PROFILES"] &&
      appLocale === "es" &&
      !launchCheck &&
      !starterLook &&
      !welcome &&
      chromiumArgs.length === 0;
    const copied = plain && template !== null && fs.existsSync(template);
    if (copied) fs.copyFileSync(template!, path.join(profileDir, "worship.db"));
    const app = await WorshipApp.launch(profileDir, launchCheck, appLocale, starterLook, welcome, chromiumArgs, copied ? ["--no-daily-backup"] : []);
    if (plain && !copied) template = snapshotTemplate(profileDir);
    await use(app);
    // Whatever app the test ended with — it may have relaunched — is the one
    // registered last; tests that relaunch call `adopt` below.
    const current = adopted.get(testInfo.testId) ?? app;
    if (testInfo.status !== testInfo.expectedStatus) {
      for (const [index, page] of current.electron.windows().entries()) {
        const file = testInfo.outputPath(`window-${index}-${path.basename(page.url())}.png`);
        if (await page.screenshot({ path: file }).catch(() => null)) await testInfo.attach(path.basename(file), { path: file });
      }
    }
    // Read before the kill below, which may add a line of its own for renderers it takes down. Main's FIRST
    // uncaught throw and every renderer that dies go only here — the console never hears of them.
    const crashLogFile = path.join(current.profile, "crash.log");
    const crashLog = fs.existsSync(crashLogFile) ? fs.readFileSync(crashLogFile, "utf8").trim() : "";
    // Killed before the log is attached: a stuck exit writes its sample there.
    const instances = current === app ? [app] : [current, app];
    const exit = await Promise.all(instances.map((instance) => instance.kill())).then(
      () => null,
      (error: unknown) => (error instanceof Error ? error : new Error(String(error))),
    );
    await testInfo.attach("app.log", { body: [...app.log, ...(current === app ? [] : current.log)].join("\n") });
    if (crashLog) await testInfo.attach("crash.log", { body: crashLog });
    const errors = [...app.unexpectedErrors(), ...(current === app ? [] : current.unexpectedErrors())];
    if (exit) throw exit;
    expect(errors, "the app logged an unexpected error").toEqual([]);
    if (!app.crashLogExpected && !current.crashLogExpected) expect(crashLog, "the app wrote crash.log").toBe("");
  },
});

const adopted = new Map<string, WorshipApp>();

/** For a test that quits and relaunches: makes teardown clean up (and check)
 *  the new instance too. The new one starts like the old one — with the
 *  starter look if that one had it, as a church's next morning would. */
export async function relaunch(app: WorshipApp): Promise<WorshipApp> {
  const next = await WorshipApp.launch(app.profile, false, app.locale, app.starterLook, app.welcome, app.chromiumArgs);
  adopted.set(test.info().testId, next);
  return next;
}

export { expect };
