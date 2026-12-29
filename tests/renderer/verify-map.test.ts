import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The map of the app the `verify` skill carries (`.claude/skills/verify/features/`), held to the code: a session drives
 * the app from it, so a label that is gone costs a run on the owner's screen to find out. What it cannot see is a step
 * that changed its order: that takes driving the app.
 */
const ROOT = join(__dirname, "../..");
// Git on Windows checks these files out with CRLF, and the steps would not be found.
const read = (path: string) => readFileSync(join(ROOT, path), "utf8").replaceAll("\r\n", "\n");
const SKILL = ".claude/skills/verify/SKILL.md";
const FEATURES = readdirSync(join(ROOT, ".claude/skills/verify/features")).map((name) => `.claude/skills/verify/features/${name}`);
const SPECS = readdirSync(join(ROOT, "tests/e2e")).flatMap((name) => (name.endsWith(".spec.ts") ? [name.slice(0, -".spec.ts".length)] : []));

const all = (text: string, pattern: RegExp) => [...text.matchAll(pattern)].map((match) => match[1]!);
const code = (text: string) => all(text, /```js\n([\s\S]*?)```/g).join("\n");

/** Everything the app says in Spanish, a `{variable}` written «…» as the map writes it. */
const SAID = new Set(
  ["src/renderer/src/lib/i18n/messages/es.ts", "src/main/i18n/messages/es.ts"]
    .flatMap((path) => all(read(path), /"((?:[^"\\\n]|\\.)*)"/g))
    .map((message) => message.replace(/\{[^{}]*\}/g, "…")),
);
const HEADINGS = readdirSync(join(ROOT, "docs/knowledge")).flatMap((name) => all(read(`docs/knowledge/${name}`), /^#+ (.+)$/gm));

/** What a file calls by its name on screen: «…» in the prose (or a heading of `docs/knowledge/`), the names in its steps. */
function labels(text: string): string[] {
  const steps = code(text);
  const opened = all(steps, /(?:openResources|previewFile)\(([^)]*)\)/g).flatMap((args) => all(args, /"([A-ZÁÉÍÓÚ][^"]*)"/g));
  return [...all(text.replaceAll(steps, ""), /«([^»]+)»/g), ...all(steps, /(?:name|hasText): "([^"\d]+)"/g), ...opened];
}

describe("the verify skill's map", () => {
  it("lists every feature file in the skill's index", () => {
    expect(FEATURES.filter((path) => !read(SKILL).includes(`(features/${path.split("/").pop()})`))).toEqual([]);
  });

  it("names every E2E spec in some feature file, and none that is gone", () => {
    const named = FEATURES.flatMap((path) => all(/\*\*Specs\.\*\*(.*)/.exec(read(path))?.[1] ?? "", /`([\w-]+)`/g));
    expect(SPECS.filter((spec) => !named.includes(spec)), "in no feature file: add it to its area's «Specs»").toEqual([]);
    expect(named.filter((spec) => !SPECS.includes(spec)), "no such spec").toEqual([]);
  });

  it.each([SKILL, ...FEATURES])("%s only points at what exists", (path) => {
    const text = read(path);
    const links = all(text, /\]\(([^)#]+)\)/g).filter((link) => !existsSync(join(ROOT, dirname(path), link)));
    const files = all(text, /`((?:src|tests|docs|scripts)\/[\w./-]+)`/g).filter((file) => !existsSync(join(ROOT, file)));
    const helpers = all(code(text), /\bapp\.(\w+)\(/g).filter((name) => !new RegExp(`^  (async )?${name}[(<]`, "m").test(read("tests/e2e/support/app.ts")));
    const fixtures = all(text, /["`(]([\w-]+\.(?:mp4|avi|mp3|wma|png|pdf|pps|ppt|pptx|odp))["`)]/g).filter(
      (name) => !read("tests/e2e/support/global-setup.ts").includes(`"${name}"`),
    );
    expect({ links, files, helpers, fixtures }).toEqual({ links: [], files: [], helpers: [], fixtures: [] });
    expect(
      labels(text).filter((label) => !SAID.has(label) && !HEADINGS.some((heading) => heading.includes(label))),
      "not in es.ts: the app calls it something else now, so drive the feature again and update its file",
    ).toEqual([]);
  });
});
