/**
 * A picture GO LIVE'd right after another: the entry fade of the one on screen can end once that layer is already the
 * one leaving. Any `animationend` dropped it, and the projector was black until the next scene drew: up to 960 ms
 * into a video still opening (measured 2026-12-25). Only the end of the layer's own exit may drop it.
 */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { OutputView } from "@renderer/components/shared/output-view";
import { StageView } from "@renderer/components/shared/stage-view";
import { selectOutput, useProjectionStore } from "@renderer/stores/projection.store";
import { INSTANT_TRANSITION, type ProjectionOutput, type StageOutput } from "@shared/types/projection";

// jsdom has no `AnimationEvent`, and React then listens for the prefixed name: `onAnimationEnd` never ran here.
vi.hoisted(() => {
  (globalThis as { AnimationEvent?: unknown }).AnimationEvent ??= class extends Event {};
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
// Every photo already in memory: none waits for its file (`cold-slide-waits.test.ts`).
Object.defineProperty(HTMLImageElement.prototype, "complete", { configurable: true, get: () => true });

const store = () => useProjectionStore.getState();

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  HTMLMediaElement.prototype.play = () => Promise.resolve();
  HTMLMediaElement.prototype.pause = () => undefined;
  HTMLMediaElement.prototype.load = () => undefined;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const send = (base: Parameters<ReturnType<typeof store>["setBase"]>[0]) => {
  store().beginScene();
  store().setBase(base);
  store().setOverlay("none");
  act(() => root.render(createElement(OutputView, { mode: "live", output: selectOutput(store()) })));
};
const goLive = (assetId: number) => send({ kind: "image", assetId });

const layers = () =>
  [...host.querySelectorAll<HTMLElement>("div")].filter((el) => el.style.animationName.startsWith("wa-scene-"));

const ends = (layer: HTMLElement, animationName: string) =>
  act(() => {
    layer.dispatchEvent(Object.assign(new Event("animationend", { bubbles: true }), { animationName }));
  });

test("the end of a layer's entry does not drop it once it is leaving; the end of its exit does", () => {
  goLive(1);
  goLive(2);
  const [leaving, entering] = layers();
  expect(leaving?.style.animationName).toBe("wa-scene-hold");
  expect(entering?.style.animationName).toBe("wa-scene-fade-in");

  ends(leaving!, "wa-scene-fade-in");
  expect(leaving!.isConnected, "its entry fade, ending late").toBe(true);

  ends(leaving!, "wa-scene-hold");
  expect(leaving!.isConnected, "its own exit").toBe(false);
  expect(entering!.isConnected).toBe(true);
});

test("a picture held for a video's first frame outlives the end of its own entry", () => {
  goLive(1);
  goLive(2);
  const picture = layers()[1]!;
  send({ kind: "video", assetId: 3, url: "worship://asset/3", epoch: 1, startAtSeconds: 0 });
  ends(picture, "wa-scene-fade-in");
  expect(picture.isConnected, "held: the video has no frame yet").toBe(true);

  act(() => void host.querySelector("video")!.dispatchEvent(new Event("loadeddata")));
  ends(picture, "wa-scene-hold");
  expect(picture.isConnected, "its own exit").toBe(false);
});

test("the stage's leaving view is not dropped by the end of its own entry either", () => {
  const picture: ProjectionOutput = { kind: "black", videoUnderlay: null, slideVideo: null, plates: [], transition: INSTANT_TRANSITION };
  const stage: StageOutput = {
    current: picture, next: null, videoStill: { posterUrl: null, videoUrl: null }, videoMotion: false, countdown: null, message: null,
    layout: "musicians", hour12: false, textScale: 1, rows: { current: 3.7, next: 5.5 }, position: null, words: false,
  };
  const render = (next: StageOutput) => act(() => root.render(createElement(StageView, { stage: next })));
  render(stage);
  const leaving = host.querySelector<HTMLElement>(".wa-stage-fade-in")!;
  render({ ...stage, layout: "projector" });
  expect(leaving.className).toContain("wa-stage-fade-out");
  ends(leaving, "stage-fade-in");
  expect(leaving.isConnected, "its entry, ending late").toBe(true);
  ends(leaving, "stage-fade-out");
  expect(leaving.isConnected, "its own exit").toBe(false);
});
