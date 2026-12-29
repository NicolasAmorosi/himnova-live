/**
 * The engine fails under what is live and Chromium goes on with it: the same scene, the same epoch, a `<video>` that
 * was not there. The projector listened to a media element only when its epoch changed, so nobody heard that one: the
 * room saw the video go on while LIVE's clock stood still, and «Al terminar» never ran (2026-12-29).
 */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test } from "vitest";
import { startEndOfPlaybackEffects } from "@renderer/effects/end-of-playback";
import { rearmLive, rearmLiveClips } from "@renderer/effects/engine-assets-sync";
import { ProjectionApp } from "@renderer/projection/ProjectionApp";
import { useDeckStore } from "@renderer/stores/deck.store";
import { useEngineAssetsStore } from "@renderer/stores/engine-assets.store";
import { selectOutput, useProjectionStore } from "@renderer/stores/projection.store";
import { assetUrl, deckVideoUrl, engineAssetUrl, engineClipUrl } from "@shared/urls";
import type { DeckDTO } from "@shared/types/deck";
import type { MediaStatus } from "@shared/types/projection";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const initialProjection = useProjectionStore.getState();

let host: HTMLDivElement;
let root: Root;
let listeners: Map<string, (payload: unknown) => void>;
let stopEnd: () => void;

const live = () => useProjectionStore.getState();
/** What LIVE sends the projector, as `projection-sync.ts` does. */
const push = () => act(() => listeners.get("display-content")!(selectOutput(live())));
/** The engine's own report of what it plays, as main sends it. */
const engineSays = (kind: "video" | "slideVideo", epoch: number, seconds: number) =>
  live().setMediaStatus({ target: { kind }, epoch, currentTimeSeconds: seconds, durationSeconds: 30, paused: false, ended: false });

/** The projector's `<video>`, and what it says once it is at `seconds`. */
function videoSays(event: "timeupdate" | "ended", seconds: number): void {
  const video = host.querySelector("video")!;
  const now = { currentTime: seconds, duration: 30, paused: false, ended: event === "ended", readyState: 4 };
  for (const [name, value] of Object.entries(now)) Object.defineProperty(video, name, { configurable: true, value });
  act(() => void video.dispatchEvent(new Event(event)));
}

beforeEach(async () => {
  HTMLMediaElement.prototype.play = () => Promise.resolve();
  HTMLMediaElement.prototype.pause = () => undefined;
  HTMLMediaElement.prototype.load = () => undefined;
  listeners = new Map();
  (window as { worship?: unknown }).worship = {
    on: (event: string, callback: (payload: unknown) => void) => {
      listeners.set(event, callback);
      return () => undefined;
    },
    onVideoFrame: () => () => undefined,
    invoke: (channel: string, req: unknown) => {
      // Main hands every report of the projector's to the control window.
      if (channel === "projection:reportMediaStatus") live().setMediaStatus(req as MediaStatus);
      const data =
        channel === "projection:getSnapshot"
          ? { output: null, audioTracks: [], mediaStatus: [] }
          : channel === "projection:getFit"
            ? { scale: 1, pattern: false }
            : null;
      return Promise.resolve({ ok: true, data });
    },
  };
  useProjectionStore.setState(initialProjection, true);
  useEngineAssetsStore.getState().reset([]);
  stopEnd = startEndOfPlaybackEffects();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(() => Promise.resolve(root.render(createElement(ProjectionApp))));
});

afterEach(() => {
  stopEnd();
  act(() => root.unmount());
  host.remove();
});

test("a live video the engine gives back mid-play keeps LIVE's clock going, and its end runs «Al terminar»", () => {
  useEngineAssetsStore.getState().reset([7]);
  live().beginScene();
  live().setBase({ kind: "video", assetId: 7, url: engineAssetUrl(7), epoch: 3, startAtSeconds: 0 });
  push();
  expect(host.querySelector("video")).toBeNull();
  engineSays("video", 3, 8);

  useEngineAssetsStore.getState().apply({ assetId: 7, engine: false });
  rearmLive(7);
  push();
  expect(host.querySelector("video")?.getAttribute("src")).toBe(assetUrl(7));
  // Its file not open yet, it reads 0:00: said, the NDI output, the stage and the monitors went back to the start, and
  // stayed there if the video was paused.
  act(() => void host.querySelector("video")!.dispatchEvent(new Event("play")));
  expect(live().mediaStatus["video"]).toMatchObject({ epoch: 3, currentTimeSeconds: 8 });

  videoSays("timeupdate", 9.5);
  expect(live().mediaStatus["video"]).toMatchObject({ epoch: 3, currentTimeSeconds: 9.5, ended: false });
  videoSays("ended", 30);
  expect(live().base).toBeNull();
});

test("a live slide's clip the engine gives back mid-play keeps LIVE's clock going", () => {
  const clip = (url: string) => ({ slideIndex: 2, url, rect: { x: 0, y: 0, width: 1, height: 1 }, aspectRatio: 16 / 9, loop: false, volume: null, name: "c.mp4" });
  const slides = [1, 2, 3].map((index) => ({ index, url: "", thumbUrl: "", transition: null })) as unknown as DeckDTO["slides"];
  live().setLiveDeck({ assetId: 9, deckId: 4, slides, soundtrack: null, sounds: [], videos: [clip(engineClipUrl("video", 11))], cumulativeMs: [0, 0, 0, 0], autoAdvance: false });
  live().setBase({ kind: "deck", assetId: 9, slideIndex: 2 });
  push();
  expect(host.querySelector("video")).toBeNull();
  const epoch = live().slideVideoEpoch;
  engineSays("slideVideo", epoch, 12);

  const deck = { deckId: 4, videos: [clip(deckVideoUrl(11, "c.mp4"))] } as unknown as DeckDTO;
  useDeckStore.setState({ byAssetId: { 9: { status: "ready", progress: { done: 3, total: 3 }, deck, error: null } } });
  rearmLiveClips();
  push();
  expect(host.querySelector("video")?.getAttribute("src")).toBe(deckVideoUrl(11, "c.mp4"));

  videoSays("timeupdate", 13.5);
  expect(live().mediaStatus["slideVideo"]).toMatchObject({ epoch, currentTimeSeconds: 13.5 });
});
