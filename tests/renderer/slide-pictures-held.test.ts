/**
 * The pictures of the slides around the one on air stay held (`lib/slide-models.ts`). Chromium lets go of a picture
 * nobody holds: a slide seen before was then painted without it first, a white flash at the change, and again with it.
 * On the projector and over NDI, one whose pictures were let go waits for them, like a slide not loaded yet; a tile and a
 * monitor draw it at once.
 */
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterAll, beforeEach, expect, test, vi } from "vitest";
import { loadSlideModel, peekSlideModel, peekWholeSlide, useSlideModel } from "@renderer/lib/slide-models";
import { slideModelUrl } from "@shared/urls";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** The pictures asked for, and what lets their decodes end. */
const asked: string[] = [];
let decoded = Promise.resolve();
vi.stubGlobal(
  "Image",
  class {
    set src(url: string) {
      asked.push(url);
    }
    decode(): Promise<void> {
      return decoded;
    }
  },
);
const fetched = vi.fn((url: string) => {
  const slide = Number(/\/(\d+)\/model/.exec(url)![1]);
  // Slide 99 names no picture.
  const elements = slide === 99 ? [] : [{ image: { part: `ppt/media/${slide}.png`, crop: null } }];
  return Promise.resolve({ ok: true, json: () => Promise.resolve({ width: 1, height: 1, background: null, elements, fonts: [] }) });
});
vi.stubGlobal("fetch", fetched);
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => {
  asked.length = 0;
  fetched.mockClear();
  decoded = Promise.resolve();
});

const url = (deck: number, slide: number) => slideModelUrl(deck, slide);
const visit = async (deck: number, ...slides: number[]) => {
  for (const slide of slides) await loadSlideModel(url(deck, slide));
};

test("a slide left far behind lets its pictures go, and gets them again without reading its model twice", async () => {
  await visit(41, 0, 1, 2, 3, 4, 5, 6, 7);
  expect(peekWholeSlide(url(41, 0))).not.toBeNull();
  await visit(41, 8);
  expect(peekWholeSlide(url(41, 0))).toBeNull();
  expect(peekSlideModel(url(41, 0)), "a tile still draws it").not.toBeNull();

  asked.length = 0;
  fetched.mockClear();
  await visit(41, 0);
  expect(asked).toHaveLength(1);
  expect(fetched).not.toHaveBeenCalled();
  expect(peekWholeSlide(url(41, 0))).not.toBeNull();
});

test("asked for again, a slide goes on being held: the one on air and its neighbours are, on every change", async () => {
  await visit(42, 0, 1, 2, 3, 4, 5, 6, 7);
  asked.length = 0;
  await visit(42, 0);
  expect(asked, "nothing to load").toEqual([]);
  await visit(42, 8);
  expect(peekWholeSlide(url(42, 0))).not.toBeNull();
  expect(peekWholeSlide(url(42, 1)), "the oldest is the one let go").toBeNull();
});

test("a slide with no picture is always whole", async () => {
  await visit(43, 99, 0, 1, 2, 3, 4, 5, 6, 7, 8);
  expect(peekWholeSlide(url(43, 99))).not.toBeNull();
});

test("an output keeps the slide before up until the pictures are back; a tile does not wait", async () => {
  await visit(44, 0, 1, 2, 3, 4, 5, 6, 7, 8);
  let release = (): void => {};
  decoded = new Promise((resolve) => (release = resolve));
  const drawn = { output: null as string | null, tile: null as string | null };
  function Probe({ as, slide, whole }: { as: "output" | "tile"; slide: number; whole: boolean }) {
    drawn[as] = useSlideModel(url(44, slide), undefined, whole)?.url ?? null;
    return null;
  }
  const root = createRoot(document.createElement("div"));
  const show = (slide: number) =>
    act(() => root.render([createElement(Probe, { key: "o", as: "output", slide, whole: true }), createElement(Probe, { key: "t", as: "tile", slide, whole: false })]));
  show(8);
  expect(drawn).toEqual({ output: url(44, 8), tile: url(44, 8) });
  show(0);
  expect(drawn).toEqual({ output: url(44, 8), tile: url(44, 0) });
  await act(async () => {
    release();
    await loadSlideModel(url(44, 0));
  });
  expect(drawn.output).toBe(url(44, 0));
  act(() => root.unmount());
});
