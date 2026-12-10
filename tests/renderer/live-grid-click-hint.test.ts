/**
 * The LIVE column's grid is the one place where a click jumps the projector
 * directly — everything in PREVIEW needs GO LIVE first. A new operator cannot
 * know that from the tiles: they look exactly like PREVIEW's. So a tile there
 * says, in plain words, that clicking it puts it on the projector. (PREVIEW
 * tiles stay one click = preview only; that side is already the safe one.)
 */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test } from "vitest";
import { LiveContentGrid } from "@renderer/components/pages/monitors/live-content-grid";
import { I18nProvider } from "@renderer/lib/i18n/i18n-provider";
import { useBibleStore } from "@renderer/stores/bible.store";
import { useProjectionStore } from "@renderer/stores/projection.store";
import type { DeckSlide } from "@shared/types/deck";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
// jsdom has no ResizeObserver and no layout: VirtualGrid mounts nothing at
// width 0, so give every element a plain 600x400 geometry.
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 600 });
Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: () => 400 });
HTMLElement.prototype.getBoundingClientRect = () =>
  ({ x: 0, y: 0, width: 600, height: 400, top: 0, right: 600, bottom: 400, left: 0, toJSON: () => ({}) });

const initialProjection = useProjectionStore.getState();
const initialBible = useBibleStore.getState();
const roots: Root[] = [];
const hosts: HTMLElement[] = [];

function mount(): HTMLElement {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  act(() =>
    root.render(createElement(I18nProvider, { locale: "es", children: createElement(LiveContentGrid) })),
  );
  return host;
}

beforeEach(() => {
  useProjectionStore.setState(initialProjection, true);
  useBibleStore.setState(initialBible, true);
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  for (const host of hosts.splice(0)) host.remove();
});

test("a live deck tile says a click puts it on the projector", () => {
  const slides = [1, 2, 3].map((index) => ({
    index,
    url: `worship://deck/9/${index}`,
    thumbUrl: "t",
    modelUrl: null,
    advanceAfterMs: null,
    transition: null,
  })) as DeckSlide[];
  const store = useProjectionStore.getState();
  store.setLiveDeck({
    assetId: 9,
    deckId: 9,
    slides,
    soundtrack: null,
    sounds: [],
    videos: [],
    cumulativeMs: [0, 1000, 2000, 3000],
    autoAdvance: false,
  });
  store.setBase({ kind: "deck", assetId: 9, slideIndex: 1 });

  const host = mount();
  const tile = host.querySelector("button");
  expect(tile, "a deck tile in the LIVE grid").not.toBeNull();
  expect(tile!.getAttribute("title")).toContain("proyector");
  // The accessible name stays the slide number alone (the E2E locators drive
  // tiles by it); the hint is the hover title and the F4 way back.
  expect(tile!.getAttribute("aria-label")).toBeNull();
});

test("a live verse tile says a click puts it on the projector", () => {
  useBibleStore.setState({
    verses: [{ id: 1, bookId: 43, bookName: "Juan", chapter: 3, verse: 16, text: "Porque de tal manera amó Dios al mundo" }],
    currentVerseIndex: 0,
  } as never);
  useProjectionStore.getState().setBase({
    kind: "bible",
    text: "Porque de tal manera amó Dios al mundo",
    reference: "Juan 3:16",
    versionLabel: null,
    parallel: null,
  });

  const host = mount();
  const tile = host.querySelector("button");
  expect(tile, "a verse tile in the LIVE grid").not.toBeNull();
  expect(tile!.getAttribute("title")).toContain("proyector");
});
