/**
 * `VirtualGrid` against a scroller with a size of its own: jsdom lays nothing out, so the few numbers the grid reads
 * (its width, the scroller's height, where its top sits) come from here. One column of 100 px rows, no gap.
 */
import { act, createElement, useState, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test } from "vitest";
import { LiveContentGrid } from "@renderer/components/pages/monitors/live-content-grid";
import { DeckSlides } from "@renderer/components/pages/slides/deck-slides";
import { SlidesPanel } from "@renderer/components/pages/slides/SlidesPanel";
import { VirtualGrid } from "@renderer/components/ui/virtual-grid";
import { I18nProvider } from "@renderer/lib/i18n/i18n-provider";
import { useBibleStore } from "@renderer/stores/bible.store";
import { useDeckStore } from "@renderer/stores/deck.store";
import { usePreviewStore } from "@renderer/stores/preview.store";
import { useProjectionStore } from "@renderer/stores/projection.store";
import { resolveSong, useSongStore } from "@renderer/stores/song.store";
import { parseLyrics } from "@shared/song-text";
import { DEFAULT_SONG_THEME, type Song } from "@shared/types/song";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const view = { height: 300 };
/** Who watches the size of what, so a test can say something was resized. */
const observers = new Map<Element, () => void>();
let host: HTMLDivElement;
let root: Root;

const scroller = () => host.querySelector<HTMLElement>("#scroller")!;
const tile = (index: number) => host.querySelector<HTMLElement>(`[data-virtual-index="${index}"] button`);

function render(count: number, scrollToIndex: number | null = null): void {
  act(() =>
    root.render(
      createElement(
        "div",
        { id: "scroller", style: { overflowY: "auto" } },
        createElement("input", { id: "search" }),
        createElement(VirtualGrid<number>, {
          "aria-label": "tiles",
          columns: 1,
          gap: 0,
          itemHeight: () => 100,
          itemKey: (item) => item,
          items: Array.from({ length: count }, (_, i) => i),
          renderItem: (item, _index, { tabIndex }) => createElement("button", { tabIndex, type: "button" }, String(item)),
          scrollToIndex,
        }),
      ),
    ),
  );
}

beforeEach(() => {
  // jsdom has none, and a song's tiles ask for them.
  Object.assign(document, { fonts: { ready: new Promise(() => undefined), addEventListener: () => undefined, removeEventListener: () => undefined } });
  (window as unknown as { worship: unknown }).worship = { invoke: () => Promise.resolve({ ok: true, data: null }), on: () => () => {} };
  view.height = 300;
  observers.clear();
  globalThis.ResizeObserver = class {
    constructor(private readonly callback: ResizeObserverCallback) {}
    observe(element: Element): void {
      observers.set(element, () => this.callback([], this));
    }
    unobserve(): void {}
    disconnect(): void {}
  };
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 400 });
  Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: () => view.height });
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    return new DOMRect(0, this.getAttribute("role") === "list" ? -scroller().scrollTop : 0, 400, 100);
  };
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  for (const name of ["clientWidth", "clientHeight", "getBoundingClientRect"]) Reflect.deleteProperty(HTMLElement.prototype, name);
});

const press = (target: HTMLElement, key: string) =>
  act(() => void target.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key })));

test("a key that moves nothing does not take the focus later, away from the search box", () => {
  render(40);
  act(() => tile(0)!.focus());
  press(tile(0)!, "Home");
  expect(document.activeElement).toBe(tile(0));

  const search = host.querySelector<HTMLElement>("#search")!;
  act(() => search.focus());
  render(2); // what was typed left two tiles
  expect(document.activeElement, "the next letter typed would be a shortcut").toBe(search);
});

test("a key back to the tile that had the focus scrolls to it and keeps the focus there", async () => {
  render(40);
  act(() => tile(0)!.focus());
  scroller().scrollTop = 2000; // the operator scrolled away with the wheel
  await act(async () => {
    scroller().dispatchEvent(new Event("scroll"));
    await new Promise((resolve) => requestAnimationFrame(resolve));
  });
  expect(tile(20), "the window moved").not.toBeNull();
  press(tile(0)!, "Home");
  expect(scroller().scrollTop).toBe(0);
  expect(document.activeElement).toBe(tile(0));
});

test("a window that grows only in height fills the new room with tiles, without waiting for a scroll", async () => {
  render(40);
  expect(tile(9)).toBeNull();
  view.height = 900;
  await act(async () => {
    observers.get(scroller())?.();
    await new Promise((resolve) => requestAnimationFrame(resolve));
  });
  expect(tile(8), "the last row in sight").not.toBeNull();
});

/** Shows `grid`, scrolls far from what it follows as the operator would, moves on with `change`, and says where the
 *  scroller ended up. */
function follow(grid: ReactElement, change: () => void): number {
  act(() =>
    root.render(
      createElement(I18nProvider, {
        locale: "es",
        children: createElement("div", { id: "scroller", style: { overflowY: "auto" } }, grid),
      }),
    ),
  );
  expect(tile(0), "the first tile, followed").not.toBeNull();
  scroller().scrollTop = 4000;
  act(change);
  return scroller().scrollTop;
}

const slides = (deck: number) =>
  Array.from({ length: 60 }, (_, i) => ({ index: i + 1, modelUrl: null, thumbUrl: `worship://deck/${deck}/${i + 1}` }));
const chapter = (first: number) => ({
  index: 0,
  verses: Array.from({ length: 60 }, (_, i) => ({ id: first + i, verse: i + 1, text: `Texto ${i + 1}` })),
});

test("another deck on air at the same slide number: the live grid goes to that slide", () => {
  const live = (assetId: number) =>
    useProjectionStore.setState({
      base: { kind: "deck", assetId, slideIndex: 1 },
      liveDeck: { assetId, deckId: assetId, slides: slides(assetId) },
    } as never);
  live(1);
  expect(follow(createElement(LiveContentGrid), () => live(2))).toBe(0);
});

test("the same slide of the same deck, pushed again: the operator's own scroll stays", () => {
  const live = () =>
    useProjectionStore.setState({
      base: { kind: "deck", assetId: 1, slideIndex: 1 },
      liveDeck: { assetId: 1, deckId: 1, slides: slides(1) },
    } as never);
  live();
  expect(follow(createElement(LiveContentGrid), live)).toBe(4000);
});

test("another chapter on air at the same verse number: the live grid goes to that verse", () => {
  const live = (first: number) => {
    useProjectionStore.setState({ base: { kind: "bible", reference: "Salmos 1:1", text: "Texto 1" } } as never);
    useBibleStore.setState({ live: chapter(first) } as never);
  };
  live(1000);
  expect(follow(createElement(LiveContentGrid), () => live(2000))).toBe(0);
});

/** Sixty slides of one line. */
const song = (id: number): Song => ({
  id,
  title: `Canción ${id}`,
  number: null,
  authors: null,
  copyright: null,
  ccliNumber: null,
  notes: null,
  sections: parseLyrics(`[Estrofa 1]\n${Array.from({ length: 60 }, (_, i) => `Línea ${i + 1}`).join("\n\n")}`, "es").sections,
  order: [],
  themeId: null,
  sourceFolder: null,
  file: null,
  updatedAt: 1,
});

test("another song on air at the same slide number: the live grid goes to that slide", () => {
  const live = (songId: number) =>
    useProjectionStore.setState({
      base: { kind: "song", songId, song: resolveSong(song(songId), DEFAULT_SONG_THEME, null), slideIndex: 1, detour: null, theme: DEFAULT_SONG_THEME },
    } as never);
  live(1);
  expect(follow(createElement(LiveContentGrid), () => live(2))).toBe(0);
});

test("another chapter in PREVIEW at the same verse number: its grid goes to that verse", () => {
  const preview = (first: number) => {
    useBibleStore.setState({ verses: chapter(first).verses } as never);
    usePreviewStore.getState().setTarget({ kind: "verse", verseIndex: 0 });
  };
  preview(1000);
  expect(follow(createElement(SlidesPanel), () => preview(2000))).toBe(0);
});

test("another song in PREVIEW at the same slide number: its grid goes to that slide", () => {
  useSongStore.setState({ songs: [song(1), song(2)] });
  usePreviewStore.getState().setTarget({ kind: "song", songId: 1 });
  expect(follow(createElement(SlidesPanel), () => usePreviewStore.getState().setTarget({ kind: "song", songId: 2 }))).toBe(0);
});

test("another deck in PREVIEW at the same slide number: its grid goes to that slide", () => {
  const entry = (assetId: number) => ({
    status: "ready",
    progress: null,
    error: null,
    deck: { assetId, deckId: assetId, slides: slides(assetId), soundtrack: null, autoAdvance: false },
  });
  useDeckStore.setState({ byAssetId: { 1: entry(1), 2: entry(2) }, ensure: () => undefined } as never);
  usePreviewStore.setState({ slideIndex: 1 });
  let show!: (assetId: number) => void;
  function Panel() {
    const [assetId, setAssetId] = useState(1);
    show = setAssetId;
    return createElement(DeckSlides, { assetId, missingSince: null });
  }
  expect(follow(createElement(Panel), () => show(2))).toBe(0);
});

test("a grid that stopped following and follows the same position again goes to it", () => {
  render(40, 30);
  expect(scroller().scrollTop).toBe(2800);
  render(40, null); // another folder: the list starts at its top
  scroller().scrollTop = 0;
  render(40, 30);
  expect(scroller().scrollTop).toBe(2800);
});
