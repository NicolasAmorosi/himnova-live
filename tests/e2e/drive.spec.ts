import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { ROOT } from "./support/paths";

/** The command the `verify` skill drives the app with (`support/drive.ts`), run as a session runs it. */
function drive(steps: string, ...options: string[]) {
  const command = [path.join(ROOT, "node_modules/tsx/dist/cli.mjs"), "tests/e2e/support/drive.ts", ...options, "-"];
  const { status, stdout, stderr } = spawnSync(process.execPath, command, {
    cwd: ROOT,
    encoding: "utf8",
    env: { ...process.env, E2E_NO_FIXTURES: "1" },
    input: steps,
  });
  const profile = /profile (\S+)/.exec(stdout)?.[1];
  const picture = (name: string) => new RegExp(`^picture +(\\S+-${name}\\.png)$`, "m").exec(stdout)?.[1];
  return { status, stdout, stderr, profile, picture };
}

test("a healthy run leaves each window's picture and text, and no process or profile behind", () => {
  const run = drive(`
    await app.openChapter("Juan 3");
    await control.getByText("Porque de tal manera").first().click();
    await app.goLive();
    await shot("verse");
  `);
  expect(run.stdout).toMatch(/^HEALTHY$/m);
  expect(run.stdout).toMatch(/^alive +(none|not checked on Windows)$/m);
  expect(run.status).toBe(0);
  const projector = path.join(ROOT, run.picture("verse-projector")!);
  expect(fs.statSync(projector).size).toBeGreaterThan(0);
  expect(fs.readFileSync(projector.replace(/png$/, "txt"), "utf8")).toContain("Porque de tal manera");
  expect(run.picture("verse-control")).toBeTruthy();
  expect(fs.existsSync(run.profile!)).toBe(false);
});

test("a step that fails and an error thrown in a window are both said, with a picture, and nothing stays alive", () => {
  const run = drive(`
    await control.evaluate(() => void setTimeout(() => { throw new Error("thrown in the window"); }));
    await control.waitForTimeout(300);
    throw new Error("the step that fails");
  `);
  expect(run.stdout).toMatch(/^FAILED +the step that fails$/m);
  expect(run.stdout).toMatch(/^error +\[control\] thrown in the window$/m);
  expect(run.stdout).toMatch(/^alive +(none|not checked on Windows)$/m);
  expect(run.stdout).toMatch(/^NOT HEALTHY$/m);
  expect(run.picture("failed-control")).toBeTruthy();
  expect(run.status).toBe(1);
  expect(fs.existsSync(run.profile!)).toBe(false);
});

test("an option it does not know is refused before anything opens: the app would take a real profile from one", () => {
  const run = drive("", "--user-data-dir=/nowhere");
  expect(run.stderr).toContain("--user-data-dir");
  expect(run.stdout).toBe("");
  expect(run.status).toBe(2);
});
