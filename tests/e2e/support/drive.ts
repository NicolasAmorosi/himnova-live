import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import type { ConsoleMessage, Page } from "@playwright/test";
import { LOCALES } from "../../../src/shared/types/settings";
import { WorshipApp, audioStates, engineStates, expect, moving, videoStates } from "./app";
import globalSetup from "./global-setup";
import { ROOT, fixture } from "./paths";

/**
 * Drives the real, built app through the steps it is given and brings back evidence, for whoever needs to SEE a
 * feature without writing a spec (`.claude/skills/verify/SKILL.md` says when; `features/` there says how to reach each):
 *
 *     npm run build
 *     npx tsx tests/e2e/support/drive.ts - <<'EOF'
 *     await app.openChapter("Juan 3");
 *     await control.getByText("Porque de tal manera").first().dblclick();
 *     await shot("verse-live");
 *     EOF
 *
 * One launch per call on purpose: an app left open between calls would keep a full-screen projector on the owner's
 * screen while someone thinks, and be one more process to forget. To go on, run it again with one more step (a launch
 * takes about 2 s), from the pictures and the accessibility tree the last run left.
 */

const USAGE = `npx tsx tests/e2e/support/drive.ts [options] [steps.js | -]
  steps            a JavaScript async body, from a file or from stdin (-); none: launch, picture, exit
    in scope       app (WorshipApp), control (its window), expect, fixture(name), shot(name), relaunch(),
                   videoStates, audioStates, engineStates, moving
  --timeout=90     seconds the steps may take
  --lang=es        es, en, it or pt
  --starter-look   with the backgrounds, themes and plates of a real first launch
  --welcome        with the first-run welcome
  --whats-new      with «Novedades»
  --auto-projector with the projector opening by itself at launch
  --engine-video   with every video on the media engine, on Windows
E2E_NO_FIXTURES=1 skips the generated files behind fixture(), which need ffmpeg on the PATH.`;

const flag = { type: "boolean", default: false } as const;

/** Strict: an unknown option is refused, never handed to Electron. A `--user-data-dir` there would open the real profile. */
function options() {
  try {
    const { values, positionals } = parseArgs({
      allowPositionals: true,
      options: {
        help: flag,
        timeout: { type: "string", default: "90" },
        lang: { type: "string", default: "es" },
        "starter-look": flag,
        welcome: flag,
        "whats-new": flag,
        "auto-projector": flag,
        "engine-video": flag,
      },
    });
    const locale = LOCALES.find((known) => known === values.lang);
    const seconds = Number(values.timeout);
    if (values.help || !locale || !(seconds > 0) || positionals.length > 1) throw new Error(values.help ? "" : "unknown value");
    const file = positionals[0];
    return { ...values, locale, seconds, steps: file === undefined ? "" : fs.readFileSync(file === "-" ? 0 : file, "utf8") };
  } catch (error) {
    console.error(`${(error as Error).message}\n${USAGE}`);
    process.exit(2);
  }
}

const given = options();
if (!process.env["WORSHIP_E2E_EXECUTABLE"] && !fs.existsSync(path.join(ROOT, "out/main/index.js"))) {
  console.error("not built: run `npm run build` first");
  process.exit(2);
}

const profile = fs.mkdtempSync(path.join(os.tmpdir(), "worship-drive-"));
const out = path.join(ROOT, "test-results/drive", new Date().toISOString().replace(/[:.]/g, "-"));
fs.mkdirSync(out, { recursive: true });

/** The process groups this profile's app started: its helpers and the media engine are in Electron's own group. */
const groups = new Set<string>();
/** What is still running of this launch. shortcut: not on Windows, which has no `ps`; read `tasklist` there if it matters. */
function running(): string[] {
  if (process.platform === "win32") return [];
  const rows = execFileSync("ps", ["-Ao", "pgid=,pid=,command="], { encoding: "utf8" }).split("\n").map((row) => row.trim());
  for (const row of rows) if (row.includes(profile)) groups.add(row.split(/\s+/)[0]!);
  return rows.filter((row) => groups.has(row.split(/\s+/)[0]!));
}
function killAll(): void {
  running();
  for (const group of groups) {
    try {
      process.kill(-Number(group), "SIGKILL");
    } catch {
      // Already gone.
    }
  }
}
// However this ends: a stuck launch, Ctrl+C, or the shell's own timeout.
process.on("exit", () => {
  killAll();
  fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(signal, () => process.exit(130));

/** What makes a run unhealthy: a throw, a crash, an app that would not exit. */
const errors: string[] = [];
/** Console errors. Shown and not judged: a thumbnail nobody could make is a 404 here, on a healthy app. */
const consoleErrors = new Set<string>();
const apps: WorshipApp[] = [];

const WINDOWS = { "index.html": "control", "projection.html": "projector", "stage.html": "stage" } as const;
/** By address, never by order; the hidden PDF drawer and the NDI copy (`?role=ndi`) are nobody's screen. */
const windowName = (page: Page) => WINDOWS[path.posix.basename(page.url()) as keyof typeof WINDOWS] as string | undefined;

function listen(page: Page): void {
  page.on("pageerror", (error) => errors.push(`[${windowName(page) ?? page.url()}] ${error.message}`));
  page.on("console", (message: ConsoleMessage) => {
    if (message.type() === "error") consoleErrors.add(`[${windowName(page) ?? page.url()}] ${message.text()} ${message.location().url}`);
  });
}

async function launch(): Promise<WorshipApp> {
  const chromium = (["whats-new", "auto-projector", "engine-video"] as const).filter((name) => given[name]).map((name) => `--${name}`);
  const started = performance.now();
  const app = await WorshipApp.launch(profile, false, given.locale, given["starter-look"], given.welcome, chromium);
  running();
  apps.push(app);
  app.electron.windows().forEach(listen);
  app.electron.on("window", listen);
  const version = await app.electron.evaluate(({ app: main }) => main.getVersion());
  console.log(`up        ${version} in ${((performance.now() - started) / 1000).toFixed(1)} s, profile ${profile}`);
  return app;
}

let count = 0;
/** A picture of every window of the app there is, and what each one offers to a locator, as text. */
async function shot(name: string): Promise<void> {
  const app = apps.at(-1);
  if (!app) return;
  // Past the longest transition («Lenta (600 ms)»): a picture taken half way through a fade proves nothing.
  await new Promise((resolve) => setTimeout(resolve, 800));
  const prefix = path.join(out, `${String(++count).padStart(2, "0")}-${name}`);
  for (const page of app.electron.windows()) {
    const window = windowName(page);
    if (!window) continue;
    await page.screenshot({ path: `${prefix}-${window}.png` });
    fs.writeFileSync(`${prefix}-${window}.txt`, await page.locator("body").ariaSnapshot());
    console.log(`picture   ${path.relative(process.cwd(), `${prefix}-${window}.png`)}`);
  }
}

/** Quits as the operator does and opens the app again on the same profile. */
async function relaunch(): Promise<WorshipApp> {
  await apps.at(-1)!.quit();
  return launch();
}

type Steps = (...scope: unknown[]) => Promise<void>;
const AsyncFunction = shot.constructor as new (...names: string[]) => Steps;

async function run(): Promise<void> {
  // As the suite does, with its switch: made once per computer, then only checked. A path that is not there is added as
  // nothing, without a word.
  if (!process.env["E2E_NO_FIXTURES"]) globalSetup();
  const app = await launch();
  const scope = { app, control: app.control, expect: expect.configure({ timeout: 20_000 }), fixture, shot, relaunch, videoStates, audioStates, engineStates, moving };
  const steps = new AsyncFunction(...Object.keys(scope), given.steps);
  const late = new Promise<never>((_, reject) =>
    setTimeout(() => reject(new Error(`the steps took more than ${given.seconds} s (--timeout)`)), given.seconds * 1000).unref(),
  );
  await Promise.race([steps(...Object.values(scope)), late]);
}

const failure = await run().then(
  () => null,
  (error: unknown) => (error instanceof Error ? error : new Error(String(error))),
);
if (failure) {
  console.log(`FAILED    ${failure.message}`);
  // Someone may be at this computer: a window closed by hand reads like a crash, but leaves no crash.log.
  const gone = await Promise.race([apps.at(-1)?.exited.then(() => true), Promise.resolve(false)]);
  if (gone) console.log("          the app had already exited: closed by hand, or crashed (main.log and crash.log below)");
}
await shot(failure ? "failed" : "end").catch((error: unknown) => errors.push(`no picture: ${String(error)}`));

// Read before the kill, which may take a renderer down and log it.
for (const app of apps) errors.push(...app.unexpectedErrors());
const crashLog = path.join(profile, "crash.log");
if (fs.existsSync(crashLog)) errors.push(fs.readFileSync(crashLog, "utf8").trim());
for (const name of ["main.log", "crash.log"]) {
  if (fs.existsSync(path.join(profile, name))) fs.copyFileSync(path.join(profile, name), path.join(out, name));
}
await apps.at(-1)?.kill().catch((error: unknown) => errors.push(String(error)));
// The engine leaves by itself once main is gone; a second is plenty.
await new Promise((resolve) => setTimeout(resolve, 1_000));
const left = running();

for (const line of consoleErrors) console.log(`console   ${line}`);
for (const error of errors) console.log(`error     ${error}`);
console.log(`errors    ${errors.length} (and ${consoleErrors.size} in the console)`);
console.log(`alive     ${process.platform === "win32" ? "not checked on Windows" : left.length === 0 ? "none" : `killed now: ${left.join(" | ")}`}`);
console.log(`logs      ${path.relative(process.cwd(), out)}`);
const healthy = !failure && errors.length === 0 && left.length === 0;
console.log(healthy ? "HEALTHY" : "NOT HEALTHY");
process.exit(healthy ? 0 : 1);
