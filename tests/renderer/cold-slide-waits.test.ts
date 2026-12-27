/**
 * A deck sent live before the projector had its slide's model came in as an empty opaque layer: cut in, the room saw
 * 60 to 100 ms of black (measured 2026-12-25, 10 times of 10 with a heavy slide). Its layer waits for the model under
 * the picture on screen (`nextLayers`), and only the layer: held back whole, the push reached the projector's clip,
 * plates and reports late. A photo and a PDF's page wait for their file the same way. Mounted through `ProjectionApp`, which is where the reports come from.
 */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { OutputView } from "@renderer/components/shared/output-view";
import { ProjectionApp } from "@renderer/projection/ProjectionApp";
import { pictureUrl } from "@renderer/lib/output-layers";
import { selectOutput, useProjectionStore } from "@renderer/stores/projection.store";
import { DEFAULT_PLATE_STYLE } from "@shared/types/overlay";
import { assetUrl, slideModelUrl, slideUrl } from "@shared/urls";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const initialState = useProjectionStore.getState();
const store = () => useProjectionStore.getState();
const MODEL = { width: 1, height: 1, background: null, elements: [], fonts: [] };
const BROKEN_PICTURE = { kind: "image", mode: "stretch", image: { part: "a.png", crop: null, fill: null, alpha: 1, effects: [] } };

let host: HTMLDivElement;
let root: Root;
let listeners: Map<string, (payload: unknown) => void>;
let reports: { target: { kind: string }; epoch: number; currentTimeSeconds: number }[];
/** Every picture is in memory, or none is until `decode` answers. */
let photosLoaded: boolean;
let looked: number;
/** Each model asked for, waiting to be answered. */
let asked: Map<string, (ok: boolean) => void>;
let deckId = 900;

const settle = (run: () => void) =>
  act(async () => {
    run();
    for (let i = 0; i < 8; i++) await Promise.resolve();
  });
const push = () => act(() => listeners.get("display-content")!(selectOutput(store())));
const answer = (slide: number, ok = true) => settle(() => asked.get(slideModelUrl(deckId, slide))!(ok));

beforeEach(async () => {
  deckId += 1; // models are kept per window: each test needs a deck it never loaded
  reports = [];
  asked = new Map();
  photosLoaded = true;
  looked = 0;
  Object.defineProperty(HTMLImageElement.prototype, "complete", { configurable: true, get: () => (looked++, photosLoaded) });
  listeners = new Map();
  useProjectionStore.setState(initialState, true);
  store().setTransitionSettings("none", 0);
  HTMLMediaElement.prototype.play = () => Promise.resolve();
  HTMLMediaElement.prototype.pause = () => undefined;
  HTMLMediaElement.prototype.load = () => undefined;
  vi.stubGlobal("fetch", (url: string) =>
    new Promise((resolve) => asked.set(url, (ok) => resolve({ ok, json: () => Promise.resolve(MODEL) }))),
  );
  (window as { worship?: unknown }).worship = {
    on: (event: string, callback: (payload: unknown) => void) => {
      listeners.set(event, callback);
      return () => undefined;
    },
    onVideoFrame: () => () => undefined,
    invoke: (channel: string, payload: never) => {
      if (channel === "projection:reportMediaStatus") reports.push(payload);
      const data =
        channel === "projection:getSnapshot" ? { output: null, audioTracks: [], mediaStatus: [] }
        : channel === "projection:getFit" ? { scale: 1, pattern: false }
        : null;
      return Promise.resolve({ ok: true, data });
    },
  };
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await settle(() => root.render(createElement(ProjectionApp)));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const goPhoto = (assetId: number) => {
  store().beginScene();
  store().setBase({ kind: "image", assetId });
  store().setOverlay("none");
  push();
};
const goSlide = (slideIndex: number) => {
  store().setBase({ kind: "deck", assetId: 7, slideIndex });
  store().setOverlay("none");
  push();
};
const goDeck = (clips: number[] = [], pdf = false) => {
  store().beginScene();
  store().setLiveDeck({
    assetId: 7, deckId, soundtrack: null, sounds: [], cumulativeMs: Array<number>(10).fill(0), autoAdvance: false,
    videos: clips.map((slideIndex) => ({
      slideIndex, url: `worship://deck-video/${deckId}${slideIndex}`, rect: { x: 0, y: 0, width: 1, height: 1 }, aspectRatio: 1, loop: false, volume: 1,
    })),
    slides: Array.from({ length: 9 }, (_, i) => ({
      index: i + 1, url: slideUrl(deckId, i + 1), thumbUrl: "", modelUrl: pdf ? null : slideModelUrl(deckId, i + 1), advanceAfterMs: null, transition: null,
    })),
  } as never);
  goSlide(1);
};
const photo = (assetId = 1) => host.querySelector(`img[src="${assetUrl(assetId)}"]`) !== null;
const clip = () => host.querySelector("video");
const slide = () => host.querySelector<HTMLElement>("[data-slide-model]");
/** What the room sees of the slide's layer: out of sight while it waits, and the only one once a cut is over. */
const slideLayer = () => host.querySelector<HTMLElement>('div[style*="z-index: 2"]') ?? host.querySelector<HTMLElement>('div[style*="z-index: 1"]');
const tick = (element: HTMLVideoElement, currentTime: number) => {
  Object.defineProperty(element, "currentTime", { value: currentTime, configurable: true, writable: true });
  act(() => void element.dispatchEvent(new Event("timeupdate")));
};

test("cut: the picture stays, whole and on top, until the slide is drawn", async () => {
  goPhoto(1);
  goPhoto(2);
  goDeck();
  expect([photo(1), photo(2), slide()], "the picture on screen, not an older one").toEqual([false, true, null]);
  expect(slideLayer()!.style.opacity, "the empty layer").toBe("0");

  // Every commit from here on: the empty layer never shows.
  const black: string[] = [];
  const watch = new MutationObserver(() => {
    if (!slide() && slideLayer()?.style.opacity !== "0") black.push(host.innerHTML);
  });
  watch.observe(host, { attributes: true, childList: true, subtree: true });
  await answer(1);
  watch.disconnect();
  expect(slide()).not.toBeNull();
  expect(slideLayer()!.style.opacity).toBe("1");
  expect(black).toEqual([]);
  expect(photo(2), "a cut leaves nothing under it").toBe(false);
});

test("crossfade: it does not start until there is something to fade in", async () => {
  store().setTransitionSettings("crossfade", 300);
  goPhoto(1);
  goDeck();
  expect(slideLayer()!.style).toMatchObject({ animationName: "wa-scene-fade-in", animationPlayState: "paused" });
  await answer(1);
  expect(slideLayer()!.style.animationPlayState).toBe("running");
});

test("random bars: none runs on out of sight while the slide loads", async () => {
  goPhoto(1);
  goDeck();
  await answer(1);
  const deck = store().liveDeck!;
  const transition = { style: "random-bars-vertical" as const, durationMs: 700 };
  store().setLiveDeck({ ...deck, slides: deck.slides.map((s) => ({ ...s, transition })) });
  store().setSlideIndex(2);
  push();
  const bars = () => slideLayer()!.querySelectorAll('[style*="animation"]').length;
  expect([slideLayer()!.style.opacity, bars()]).toEqual(["0", 0]);
  await answer(2);
  expect(slideLayer()!.style.opacity).toBe("1");
  expect(bars()).toBeGreaterThan(10);
});

test("the deck moved while it waits: the slide it moved to is what lets the picture go", async () => {
  goPhoto(1);
  goDeck();
  goSlide(5);
  await answer(1);
  expect(slideLayer()!.style.opacity, "the first one, already left").toBe("0");
  await answer(5);
  expect(slideLayer()!.style.opacity).toBe("1");
  expect(slide()!.dataset["slideModel"]).toBe(slideModelUrl(deckId, 5));
});

test("a photo waits for its file under the slide on screen; a file that is broken goes in all the same", async () => {
  goDeck();
  await answer(1);
  photosLoaded = false;
  let answerPhoto!: { ok: () => void; broken: () => void };
  HTMLImageElement.prototype.decode = () => new Promise((resolve, reject) => (answerPhoto = { ok: () => resolve(), broken: () => reject(new Error()) }));
  goPhoto(1);
  expect([slide() !== null, photo(1), slideLayer()!.style.opacity]).toEqual([true, true, "0"]);
  await settle(() => answerPhoto.ok());
  expect(slideLayer()!.style.opacity).toBe("1");
  looked = 0;
  store().showPlate({ id: 1, name: "P", kind: "lower-third", position: "bottom-left", title: "T", subtitle: "", imageAssetId: null, style: DEFAULT_PLATE_STYLE });
  push();
  expect(looked, "a plate over a photo asks for nothing").toBe(0);

  goPhoto(2);
  expect([photo(1), slideLayer()!.style.opacity]).toEqual([true, "0"]);
  await settle(() => answerPhoto.broken());
  expect(slideLayer()!.style.opacity).toBe("1");
});

test("a PDF's page waits for its file; the logo covers at once", async () => {
  goPhoto(1);
  photosLoaded = false;
  let drawn!: () => void;
  HTMLImageElement.prototype.decode = () => new Promise((resolve) => (drawn = resolve));
  goDeck([], true);
  expect([photo(1), slideLayer()!.style.opacity]).toEqual([true, "0"]);
  await settle(() => drawn());
  expect(slideLayer()!.style.opacity).toBe("1");
  expect(asked.size, "a page has no model").toBe(0);

  const logo = { kind: "logo", url: assetUrl(9), scene: "logo", backgroundUrl: null } as never;
  expect(pictureUrl(logo)).toBeNull();
});

test("a slide already loaded does not wait", async () => {
  goPhoto(1);
  goDeck();
  await answer(1);
  goPhoto(2);
  goDeck();
  expect([photo(2), slide() !== null]).toEqual([false, true]);
});

test("only the layer waits: a plate, the neighbours and what was on air follow the push at once", () => {
  store().beginScene();
  store().setBase({ kind: "video", assetId: 2, url: assetUrl(2), epoch: 1, startAtSeconds: 0 });
  store().setOverlay("none");
  push();
  goDeck();
  expect(clip(), "its sound stops with the push").toBeNull();
  expect([...asked.keys()]).toContain(slideModelUrl(deckId, 2));
  const plate = { id: 1, kind: "name", position: "bottom-left", title: "ANA", subtitle: null, imageUrl: null, style: DEFAULT_PLATE_STYLE };
  act(() => listeners.get("display-content")!({ ...selectOutput(store()), plates: [plate] }));
  expect(host.textContent).toContain("ANA");
});

test("the slide's own clip is reported, and never with the time of the one before", async () => {
  goPhoto(1);
  goDeck([1, 5]);
  expect(clip()!.closest<HTMLElement>("[style*=opacity]")!.style.opacity, "out of sight with its slide").toBe("0");
  await answer(1);
  expect(clip()!.closest<HTMLElement>("[style*=opacity]")!.style.opacity).toBe("1");
  tick(clip()!, 42);
  expect(reports.at(-1)).toMatchObject({ target: { kind: "slideVideo" }, epoch: store().slideVideoEpoch, currentTimeSeconds: 42 });

  goSlide(5);
  expect(reports.filter((r) => r.epoch === store().slideVideoEpoch && r.currentTimeSeconds > 0)).toEqual([]);
  await answer(5);
  tick(clip()!, 1);
  expect(reports.at(-1)).toMatchObject({ epoch: store().slideVideoEpoch, currentTimeSeconds: 1 });
});

test("a slide's clip starts when its slide shows, not under the picture before it (review 2026-12-27)", async () => {
  let playing = false;
  HTMLMediaElement.prototype.play = () => Promise.resolve(void (playing = true));
  HTMLMediaElement.prototype.pause = () => void (playing = false);
  goPhoto(1);
  goDeck([1]);
  expect(clip(), "mounted, to load meanwhile").not.toBeNull();
  expect(playing || clip()!.autoplay).toBe(false);
  await answer(1);
  expect(playing).toBe(true);
});

test("a slide that cannot load goes in all the same, and waits again once it is repaired", async () => {
  goPhoto(1);
  goDeck();
  await answer(1, false);
  expect(slideLayer()!.style.opacity).toBe("1");
  goPhoto(2);
  goDeck();
  expect(slideLayer()!.style.opacity).toBe("0");
  await answer(1);
  expect(slide()).not.toBeNull();
});

test("a slide with a picture that never decodes comes in after its own 3 s, straight from what was on screen", async () => {
  vi.useFakeTimers();
  HTMLImageElement.prototype.decode = () => new Promise(() => undefined);
  vi.stubGlobal("fetch", () =>
    new Promise((resolve) => setTimeout(() => resolve({ ok: true, json: () => Promise.resolve({ ...MODEL, background: BROKEN_PICTURE }) }), 200)),
  );
  goPhoto(1);
  goDeck();
  for (let t = 0; t < 3600; t += 50) {
    await act(() => vi.advanceTimersByTimeAsync(50));
    expect(slide() !== null || slideLayer()?.style.opacity === "0", `black at ${t + 50} ms`).toBe(true);
  }
  expect(slide()).not.toBeNull();
});

test("a slide whose pictures were let go waits for them: the room keeps what it had, a monitor does not", async () => {
  let decoded = Promise.resolve();
  let release = (): void => {};
  const holdDecodes = () => void (decoded = new Promise((resolve) => (release = resolve)));
  HTMLImageElement.prototype.decode = () => decoded;
  vi.stubGlobal("fetch", () => Promise.resolve({ ok: true, json: () => Promise.resolve({ ...MODEL, background: BROKEN_PICTURE }) }));
  store().setTransitionSettings("crossfade", 300);
  const through = async () => {
    for (let i = 1; i <= 9; i++) await settle(() => goSlide(i));
  };
  await settle(() => goDeck());
  await through();

  // Back to slide 1 inside the deck: the last one stays up.
  holdDecodes();
  await settle(() => goSlide(1));
  expect(slide()!.dataset["slideModel"]).toBe(slideModelUrl(deckId, 9));
  await settle(() => release());
  expect(slide()!.dataset["slideModel"]).toBe(slideModelUrl(deckId, 1));

  // And from a photo: the fade does not start on a slide without its picture.
  await through();
  goPhoto(2);
  const beside = document.createElement("div");
  const monitor = createRoot(beside);
  const showMonitor = () => act(() => monitor.render(createElement(OutputView, { mode: "monitor", output: selectOutput(store()) })));
  showMonitor();
  holdDecodes();
  await settle(() => goDeck());
  expect(slideLayer()!.style.animationPlayState).toBe("paused");
  expect(slideLayer()!.querySelector("[data-slide-model]"), "never drawn first without it").toBeNull();
  // The control window's monitor, beside grids that go through far more slides than are held, draws it at once.
  showMonitor();
  expect(beside.querySelector("[data-slide-model]")).not.toBeNull();
  expect(beside.querySelector<HTMLElement>('div[style*="z-index: 2"]')!.style.animationPlayState).toBe("running");
  act(() => monitor.unmount());
  await settle(() => release());
  expect(slideLayer()!.style.animationPlayState).toBe("running");
});

test("a video that never draws is still waited for 3 s", () => {
  vi.useFakeTimers();
  goPhoto(1);
  store().beginScene();
  store().setBase({ kind: "video", assetId: 2, url: assetUrl(2), epoch: 1, startAtSeconds: 0 });
  push();
  act(() => void vi.advanceTimersByTime(2_900));
  expect(clip()!.style.opacity).toBe("0");
  act(() => void vi.advanceTimersByTime(200));
  expect(clip()!.style.opacity).toBe("1");
});

test("a request that never ends is waited for 4 s", () => {
  vi.useFakeTimers();
  goPhoto(1);
  goDeck();
  act(() => void vi.advanceTimersByTime(3_900));
  expect(slideLayer()!.style.opacity).toBe("0");
  act(() => void vi.advanceTimersByTime(200));
  expect(slideLayer()!.style.opacity).toBe("1");
});
