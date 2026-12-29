/**
 * The full-screen video and a slide's clip drive their `<video>` through one hook, `useMirroredMedia` (2026-11-15
 * audit, X13). They had drifted apart: the clip still preloaded "metadata" on the projector and its copies, the setting
 * a 4K start had shown to leave the decoder cold after the first seek, which only the full-screen video had left.
 * Only `OutputView`'s render shows the attribute, hence the mount.
 */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test } from "vitest";
import { OutputView, type OutputViewMode } from "@renderer/components/shared/output-view";
import { INSTANT_TRANSITION, type MediaStatus, type ProjectionOutput } from "@shared/types/projection";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SLIDE_WITH_CLIP: ProjectionOutput = {
  kind: "slide",
  deckAssetId: 1,
  url: "worship://slide/1/1",
  modelUrl: null,
  index: 1,
  total: 1,
  preload: [],
  enter: null,
  text: { fallbackFont: null, locale: "es" },
  videoUnderlay: null,
  slideVideo: {
    url: "worship://asset/9",
    epoch: 4,
    rect: { x: 0.1, y: 0.1, width: 0.5, height: 0.5 },
    aspectRatio: 16 / 9,
    loop: false,
    paused: false,
    startAtSeconds: 0,
    volume: 1,
  },
  plates: [],
  transition: INSTANT_TRANSITION,
};
const VIDEO: ProjectionOutput = {
  kind: "video",
  url: "worship://asset/7",
  epoch: 3,
  videoUnderlay: { url: "worship://asset/7", epoch: 3, paused: false, startAtSeconds: 0, volume: 1, loop: false },
  slideVideo: null,
  plates: [],
  transition: INSTANT_TRANSITION,
};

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

const preloadOf = (output: ProjectionOutput, mode: OutputViewMode) => {
  act(() => root.render(createElement(OutputView, { key: mode, mode, output })));
  return host.querySelector("video")?.preload;
};

test("a slide's clip buffers like the full-screen video wherever it plays", () => {
  expect(preloadOf(VIDEO, "live")).toBe("auto");
  expect(preloadOf(VIDEO, "monitor")).toBe("auto");
  expect(preloadOf(VIDEO, "preview")).toBe("metadata");
  expect(preloadOf(SLIDE_WITH_CLIP, "live")).toBe("auto");
  expect(preloadOf(SLIDE_WITH_CLIP, "monitor")).toBe("auto");
});

/** The mounted `<video>`, with the state jsdom does not have: `seeked` is dispatched by hand. */
function playback(state: { paused: boolean; ended: boolean; seeking: boolean; currentTime: number }) {
  const video = host.querySelector("video")!;
  Object.defineProperty(video, "readyState", { value: 4 });
  for (const key of ["paused", "ended", "seeking", "currentTime"] as const) {
    Object.defineProperty(video, key, { get: () => state[key], set: (value: unknown) => Object.assign(state, { [key]: value }) });
  }
  video.play = () => {
    state.paused = false;
    return Promise.resolve();
  };
  video.pause = () => void (state.paused = true);
  return { seeked: () => act(() => void video.dispatchEvent(new Event("seeked"))), state };
}

test("a slide's clip that ended plays on once it is restarted or moved back, as its row says", () => {
  for (const mode of ["live", "monitor"] as const) {
    preloadOf(SLIDE_WITH_CLIP, mode);
    // Chromium pauses what ends; a seek alone does not play it again.
    const { seeked, state } = playback({ paused: true, ended: true, seeking: false, currentTime: 10 });
    Object.assign(state, { ended: false, currentTime: 0 });
    seeked();
    expect(state.paused, mode).toBe(false);
  }
});

test("the operator's pause outlives a seek", () => {
  const paused = { ...SLIDE_WITH_CLIP, slideVideo: { ...SLIDE_WITH_CLIP.slideVideo!, paused: true } };
  preloadOf(paused, "live");
  const { seeked, state } = playback({ paused: true, ended: false, seeking: false, currentTime: 0 });
  seeked();
  expect(state.paused).toBe(true);
});

test("two quick seeks on a paused video leave the LIVE monitor where the projector stopped", () => {
  const show = (currentTimeSeconds: number) => {
    const liveVideoStatus: MediaStatus = {
      target: { kind: "video" }, epoch: 3, currentTimeSeconds, durationSeconds: 60, paused: true, ended: false,
    };
    const output = { ...VIDEO, videoUnderlay: { ...VIDEO.videoUnderlay!, paused: true } };
    act(() => root.render(createElement(OutputView, { liveVideoStatus, mode: "monitor", output })));
  };
  show(0);
  const { seeked, state } = playback({ paused: true, ended: false, seeking: false, currentTime: 0 });
  show(5);
  expect(state.currentTime).toBe(5);
  // Still on its way there when the projector's last word arrives: paused, it says nothing more.
  state.seeking = true;
  show(10);
  state.seeking = false;
  seeked();
  expect(state.currentTime).toBe(10);
});
