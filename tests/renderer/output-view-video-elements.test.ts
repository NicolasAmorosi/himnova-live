/**
 * What `OutputView` remembers of its `<video>` elements from one file to the next (2026-12-29 effects review).
 */
import { act, createElement, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test } from "vitest";
import { OutputView } from "@renderer/components/shared/output-view";
import { INSTANT_TRANSITION, type ProjectionOutput } from "@shared/types/projection";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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

/** As `usePreviewOutput` builds it: the epoch is always 0, so the element is reused from one video to the next. */
const previewed = (id: number): ProjectionOutput => {
  const url = `worship://asset/${id}`;
  return {
    kind: "video",
    url,
    epoch: 0,
    videoUnderlay: { url, epoch: 0, paused: true, startAtSeconds: 0, volume: 0, loop: false },
    slideVideo: null,
    plates: [],
    transition: INSTANT_TRANSITION,
  };
};

test("a video that failed in PREVIEW, chosen again after another one, starts clean", () => {
  const show = (id: number) =>
    act(() => root.render(createElement(OutputView, { errorLabel: "BROKEN", mode: "preview", output: previewed(id) })));
  show(1);
  act(() => void host.querySelector("video")!.dispatchEvent(new Event("error")));
  expect(host.textContent).toContain("BROKEN");
  show(2);
  expect(host.textContent).not.toContain("BROKEN");
  // Its drive is back: the element loads it again, and nothing has failed yet.
  show(1);
  expect(host.textContent).not.toContain("BROKEN");
  // Still broken, it says so again.
  act(() => void host.querySelector("video")!.dispatchEvent(new Event("error")));
  expect(host.textContent).toContain("BROKEN");
});

const NO_PLATES = { plates: [], transition: INSTANT_TRANSITION };
const LIVE_VIDEO: ProjectionOutput = {
  kind: "video",
  url: "worship://asset/7",
  epoch: 3,
  videoUnderlay: { url: "worship://asset/7", epoch: 3, paused: false, startAtSeconds: 0, volume: 1, loop: false },
  slideVideo: null,
  ...NO_PLATES,
};
/** Under BLACK: only the song's background is mounted, whatever its scene. */
const songBackground = (url: string): ProjectionOutput => ({
  kind: "black",
  videoUnderlay: null,
  slideVideo: null,
  songVideo: { url, epoch: 5, fit: "cover", posterUrl: "worship://thumb/5" },
  ...NO_PLATES,
});

test("in development, StrictMode's second run of the effects leaves each video its file", () => {
  for (const output of [LIVE_VIDEO, songBackground("worship://asset/5")]) {
    act(() => root.render(null));
    act(() => root.render(createElement(StrictMode, null, createElement(OutputView, { mode: "live", output }))));
    // Fails if letting go of the player, meant for an element that leaves, takes the file off one that stays: black.
    expect(host.querySelector("video")!.getAttribute("src"), output.kind).toMatch(/^worship:/);
  }
});

test("each video lets go of its file as it leaves, one that took over from the media engine too", () => {
  const show = (output: ProjectionOutput | null) =>
    act(() => root.render(output && createElement(OutputView, { mode: "live", output })));
  for (const outputs of [
    [LIVE_VIDEO],
    [songBackground("worship://asset/5")],
    // The engine failed: the same background, on a `<video>` mounted later.
    [songBackground("worship://engine/5"), songBackground("worship://asset/5")],
  ]) {
    for (const output of outputs) show(output);
    const video = host.querySelector("video")!;
    expect(video.hasAttribute("src")).toBe(true);
    show(null);
    // Fails if its player lives on until the next garbage collection (`release-media.ts`).
    expect(video.hasAttribute("src"), outputs[0]!.kind + outputs.length).toBe(false);
  }
});

test("a picture that failed in PREVIEW, chosen again after another one, starts clean too", () => {
  const show = (id: number) => {
    const output: ProjectionOutput = { kind: "image", url: `worship://asset/${id}`, videoUnderlay: null, slideVideo: null, ...NO_PLATES };
    act(() => root.render(createElement(OutputView, { errorLabel: "BROKEN", mode: "preview", output })));
  };
  const fail = () => act(() => void host.querySelector("img")!.dispatchEvent(new Event("error")));
  show(1);
  fail();
  expect(host.textContent).toContain("BROKEN");
  show(2);
  show(1);
  expect(host.textContent).not.toContain("BROKEN");
  fail();
  expect(host.textContent).toContain("BROKEN");
});
