/**
 * The projector's page asks main for what is live once it is up, and a push that arrived meanwhile is newer than that
 * answer. One flag served both the picture and the sound: a track that ended in those milliseconds threw the picture
 * away, and the projector stayed black until the next scene went live (2026-12-25).
 */
import { act, createElement, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test } from "vitest";
import { ProjectionApp } from "@renderer/projection/ProjectionApp";
import { selectOutput, useProjectionStore } from "@renderer/stores/projection.store";
import { assetUrl } from "@shared/urls";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** What main has on air besides the picture. */
const TRACK = { trackId: "song", url: assetUrl(9), epoch: 1, paused: false, startAtSeconds: 0, volume: 1, loop: false };

let host: HTMLDivElement;
let root: Root;
let listeners: Map<string, (payload: unknown) => void>;
let answer: () => void;

/** And whatever main's answers set off. */
const settle = (run: () => void) =>
  act(async () => {
    run();
    await Promise.resolve();
  });

const imageOutput = (assetId: number) => {
  useProjectionStore.getState().beginScene();
  useProjectionStore.getState().setBase({ kind: "image", assetId });
  useProjectionStore.getState().setOverlay("none");
  return selectOutput(useProjectionStore.getState());
};

beforeEach(async () => {
  HTMLMediaElement.prototype.play = () => Promise.resolve();
  HTMLMediaElement.prototype.pause = () => undefined;
  HTMLMediaElement.prototype.load = () => undefined;
  listeners = new Map();
  const output = imageOutput(1);
  (window as { worship?: unknown }).worship = {
    on: (event: string, callback: (payload: unknown) => void) => {
      listeners.set(event, callback);
      return () => undefined;
    },
    onVideoFrame: () => () => undefined,
    invoke: (channel: string) =>
      channel === "projection:getSnapshot"
        ? new Promise((resolve) => (answer = () => resolve({ ok: true, data: { output, audioTracks: [TRACK], mediaStatus: [] } })))
        : Promise.resolve({ ok: true, data: channel === "projection:getFit" ? { scale: 1, pattern: false } : null }),
  };
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await settle(() => root.render(createElement(ProjectionApp)));
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const picture = (assetId: number) => host.querySelector(`img[src="${assetUrl(assetId)}"]`);
const sound = () => host.querySelector("audio");

test("the sound's news while the page asks what is live do not lose the picture", async () => {
  act(() => listeners.get("audio-tracks")!([]));
  await settle(() => answer());
  expect(picture(1)).not.toBeNull();
  expect(sound()).toBeNull();
});

test("a newer picture is not taken back by the answer, which still brings the sound", async () => {
  const newer = imageOutput(2);
  act(() => listeners.get("display-content")!(newer));
  await settle(() => answer());
  expect(picture(2)).not.toBeNull();
  expect(picture(1)).toBeNull();
  expect(sound()).not.toBeNull();
});

// In development StrictMode runs every effect's cleanup once with the element still there: it took the `src` away, React
// never put the same one back, and the projector was silent.
test("StrictMode's extra cleanup leaves the sound its file, and a track that ends still lets go of it", async () => {
  await settle(() => root.render(createElement(StrictMode, null, createElement(ProjectionApp))));
  await settle(() => answer());
  const audio = sound()!;
  expect(audio.getAttribute("src")).toBe(TRACK.url);
  act(() => listeners.get("audio-tracks")!([]));
  expect(audio.hasAttribute("src")).toBe(false);
});
