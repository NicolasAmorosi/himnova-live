/**
 * What a timer scene puts on screen the very first time something changes. A tick and a push from main are not a
 * click: React commits them, the browser may paint, and only then do the passive effects run. So each commit is read
 * from a `MutationObserver`, which is called after the commit and before any paint or passive effect, and React runs
 * on its own scheduler here (no `act`).
 */
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { TimerScene } from "@renderer/components/shared/timer-scene";
import { DEFAULT_SCENE_STYLE } from "@shared/types/scene-style";
import { INSTANT_TRANSITION } from "@shared/types/projection";
import { DEFAULT_TIMER_FORMAT, type TimerClock } from "@shared/types/timer";

type TimerOutput = Parameters<typeof TimerScene>[0]["output"];

const output = (clock: TimerClock): TimerOutput => ({
  kind: "timer",
  clock,
  format: DEFAULT_TIMER_FORMAT,
  style: { ...DEFAULT_SCENE_STYLE, end: { ...DEFAULT_SCENE_STYLE.end, transition: { style: "crossfade", durationMs: 400 } } },
  backgroundUrl: null,
  title: null,
  message: "Ya empezamos",
  endMessage: "Bienvenidos",
  videoUnderlay: null,
  slideVideo: null,
  plates: [],
  transition: INSTANT_TRANSITION,
});

let host: HTMLDivElement;
let root: Root;
/** The scene after each commit: its text layers, each as its text and whether it is animated. */
let commits: { text: string; animated: boolean }[][];
let watcher: MutationObserver;

const layers = () =>
  [...host.querySelectorAll<HTMLElement>("div")]
    .map((layer) => ({ text: layer.textContent, animated: layer.style.animationName !== "" }))
    .filter((layer) => layer.text !== ""); // not the background

beforeEach(() => {
  commits = [];
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  watcher = new MutationObserver(() => commits.push(layers()));
  watcher.observe(host, { attributes: true, characterData: true, childList: true, subtree: true });
});

afterEach(() => {
  vi.restoreAllMocks();
  watcher.disconnect();
  root.unmount();
  host.remove();
});

test("the end message is never on screen before its fade starts", async () => {
  root.render(createElement(TimerScene, { output: output({ mode: "countdown", state: "running", endsAtMs: Date.now() + 150 }) }));
  await vi.waitFor(() => expect(host.textContent).toContain("Bienvenidos"), { interval: 5 });
  const first = commits.find((commit) => commit.some((layer) => layer.text.includes("Bienvenidos")))!;
  expect(first.map((layer) => layer.animated), "the message fading in, over the reading it replaces fading out").toEqual([true, true]);
});

test("a countdown started a while after it was put up never shows that while added to it", async () => {
  root.render(createElement(TimerScene, { output: output({ mode: "countdown", state: "held", remainingMs: 300_000 }) }));
  await vi.waitFor(() => expect(host.textContent).toContain("05:00"));
  // Ten minutes on the screen, held. Then «Iniciar».
  const later = Date.now() + 600_000;
  vi.spyOn(Date, "now").mockImplementation(() => later);
  commits = [];
  root.render(createElement(TimerScene, { output: output({ mode: "countdown", state: "running", endsAtMs: later + 299_000 }) }));
  await vi.waitFor(() => expect(host.textContent).toContain("04:59"));
  const shown = new Set(commits.flatMap((commit) => commit.map((layer) => layer.text)));
  expect([...shown]).toEqual(["04:59Ya empezamos"]);
});
