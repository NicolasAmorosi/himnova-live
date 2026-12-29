/**
 * EN VIVO and → right after it, with the projector closed (2026-12-29): GO LIVE commits only once the projector's page has
 * mounted (0.13 s on an M3, seconds on a busy computer), and a key pressed in that wait found nothing live and was lost.
 * With something live from before the projector closed it was worse: → stepped THAT, which put it on the projector and
 * dropped the GO LIVE without a word.
 */
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { useGlobalShortcuts } from "@renderer/lib/hooks/use-global-shortcuts";
import { goLive } from "@renderer/lib/actions/playback";
import { previewAsset, previewScheduleItem } from "@renderer/lib/actions/preview";
import { useBibleStore } from "@renderer/stores/bible.store";
import { useDeckStore } from "@renderer/stores/deck.store";
import { useDisplayStore } from "@renderer/stores/display.store";
import { usePreviewStore } from "@renderer/stores/preview.store";
import { useProgramStore } from "@renderer/stores/program.store";
import { useProjectionStore } from "@renderer/stores/projection.store";
import { useSettingsStore } from "@renderer/stores/settings.store";
import type { DeckDTO } from "@shared/types/deck";
import type { ProgramItemDTO } from "@shared/types/program";
import { DEFAULT_SETTINGS } from "@shared/types/settings";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const OLD = 8;
const NEW = 9;
const deck = (assetId: number, autoAdvance = false): DeckDTO =>
  ({
    assetId, deckId: assetId, status: "ready", soundtrack: null, sounds: [], videos: [], autoAdvance, slideCount: 5, error: null,
    slides: [1, 2, 3, 4, 5].map((index) => ({
      index, url: `worship://deck/${assetId}/${index}`, thumbUrl: "t", modelUrl: null, advanceAfterMs: autoAdvance ? 60_000 : null, transition: null,
    })),
  }) as unknown as DeckDTO;
const john316: ProgramItemDTO = {
  id: 1, position: 0, kind: "bible", reference: "Juan 3:16", text: "v16", bibleBookId: 43, bibleVersionId: 1, chapter: 3,
  verseFrom: 16, verseTo: 16, parallelVersionId: null,
} as unknown as ProgramItemDTO;

const initial = useProjectionStore.getState();
const live = () => useProjectionStore.getState();
const press = (key: string) => window.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
/** The projector's page mounts: what `projection:open` waits for. */
let mount: () => void;
let unmountHook: () => void;

function Shortcuts() {
  useGlobalShortcuts(false);
  return null;
}

beforeEach(() => {
  (window as unknown as { worship: unknown }).worship = {
    invoke: (channel: string) =>
      Promise.resolve({
        ok: true,
        data: channel === "bible:chapter"
          ? Array.from({ length: 20 }, (_, i) => ({ id: i, bookId: 43, bookName: "Juan", chapter: 3, verse: i + 1, text: `v${i + 1}` }))
          : null,
      }),
    on: () => () => {},
  };
  useProjectionStore.setState(initial, true);
  useProgramStore.setState({ items: [], activeIndex: null, selectedIndex: null });
  useSettingsStore.setState({ settings: DEFAULT_SETTINGS });
  usePreviewStore.getState().clear();
  useDeckStore.setState({ ensure: (assetId: number) => Promise.resolve(deck(assetId, assetId === NEW)) });
  // One wait for everyone who asks, as the store's own.
  const mounted = new Promise<void>((resolve) => {
    mount = () => {
      live().setPresentationOpen(true);
      resolve();
    };
  });
  useDisplayStore.setState({ openIfNeeded: () => (live().presentationOpen ? Promise.resolve() : mounted) });
  const root = createRoot(document.createElement("div"));
  act(() => root.render(createElement(Shortcuts)));
  unmountHook = () => act(() => root.unmount());
});
afterEach(() => unmountHook());

/** EN VIVO with the projector closed, `keys` while it opens, and what is live once everything settled. */
async function goLiveAndPress(...keys: string[]): Promise<void> {
  const sent = goLive();
  keys.forEach(press);
  mount();
  await sent;
  await new Promise((resolve) => setTimeout(resolve, 0));
}

test.each(["ArrowRight", "PageDown"])("%s pressed while the projector opens steps what goes out", async (key) => {
  previewAsset(NEW, "ppt");
  await goLiveAndPress(key);
  expect(live().base).toMatchObject({ kind: "deck", assetId: NEW, slideIndex: 2 });
});

test("with a deck live from before the projector closed, → is the new one's, which goes out", async () => {
  live().setPresentationOpen(true);
  previewAsset(OLD, "ppt");
  await goLive();
  live().setPresentationOpen(false);
  previewAsset(NEW, "ppt");
  await goLiveAndPress("ArrowRight");
  expect(live().base).toMatchObject({ kind: "deck", assetId: NEW, slideIndex: 2 });
});

test("→ pressed again and again because nothing shows yet is one step", async () => {
  previewAsset(NEW, "ppt");
  await goLiveAndPress("ArrowRight", "ArrowRight", "ArrowRight");
  expect(live().base).toMatchObject({ assetId: NEW, slideIndex: 2 });
});

test("Space pressed while the projector opens stops the deck that goes out advancing by itself", async () => {
  previewAsset(NEW, "ppt");
  await goLiveAndPress(" ");
  expect(live().base).toMatchObject({ assetId: NEW, slideIndex: 1 });
  expect(live().autoplay).toBe("paused");
});

test("→ after EN VIVO on a Bible row waits for its chapter too", async () => {
  useBibleStore.setState({ versionId: 1, books: [{ id: 43, name: "Juan" }] as never });
  useProgramStore.setState({ items: [john316] });
  previewScheduleItem(0);
  await goLiveAndPress("ArrowRight");
  await vi.waitFor(() => expect(live().base).toMatchObject({ kind: "bible", reference: "Juan 3:17" }));
});

test("a key held for one GO LIVE is not for the next one sent meanwhile", async () => {
  previewAsset(OLD, "ppt");
  const first = goLive();
  press("ArrowRight");
  previewAsset(NEW, "ppt");
  await goLiveAndPress();
  await first;
  expect(live().base).toMatchObject({ assetId: NEW, slideIndex: 1 });
});

test("a deck still being read that another GO LIVE replaced holds no key, then or when it is read", async () => {
  live().setPresentationOpen(true);
  let read: () => void = () => {};
  useDeckStore.setState({
    ensure: (assetId: number) => (assetId === OLD ? new Promise((resolve) => (read = () => resolve(deck(OLD)))) : Promise.resolve(deck(NEW))),
  });
  previewAsset(OLD, "ppt");
  const slow = goLive();
  await new Promise((resolve) => setTimeout(resolve, 0));
  previewAsset(NEW, "ppt");
  await goLive();
  press("ArrowRight");
  expect(live().base).toMatchObject({ assetId: NEW, slideIndex: 2 });
  read();
  await slow;
  expect(live().base).toMatchObject({ assetId: NEW, slideIndex: 2 });
});

test("a key held for a GO LIVE that NEGRO replaced does not step what was live before it", async () => {
  live().setPresentationOpen(true);
  previewAsset(OLD, "ppt");
  await goLive();
  live().setPresentationOpen(false);
  previewAsset(NEW, "ppt");
  await goLiveAndPress("ArrowRight", "b");
  expect(live().overlay).toBe("black");
  expect(live().base).toMatchObject({ assetId: OLD, slideIndex: 1 });
});

test("a key pressed while a deck is read is not taken by a sound sent meanwhile", async () => {
  live().setPresentationOpen(true);
  let read: () => void = () => {};
  useDeckStore.setState({ ensure: () => new Promise((resolve) => (read = () => resolve(deck(NEW)))) });
  previewAsset(NEW, "ppt");
  const sent = goLive();
  await new Promise((resolve) => setTimeout(resolve, 0));
  press("ArrowRight");
  previewAsset(4, "audio");
  await goLive();
  expect(live().base).toBeNull();
  read();
  await sent;
  expect(live().base).toMatchObject({ assetId: NEW, slideIndex: 2 });
});

// What does not change: these are answers to what the operator sees.
test("NEGRO pressed while the projector opens still wins, whatever was pressed before it", async () => {
  previewAsset(NEW, "ppt");
  await goLiveAndPress("ArrowRight", "b");
  expect(live().base).toBeNull();
  expect(live().overlay).toBe("black");
});

test("with a deck on the projector, → still steps that one while the next is being read", async () => {
  live().setPresentationOpen(true);
  previewAsset(OLD, "ppt");
  await goLive();
  let read: () => void = () => {};
  useDeckStore.setState({ ensure: () => new Promise((resolve) => (read = () => resolve(deck(NEW)))) });
  previewAsset(NEW, "ppt");
  const sent = goLive();
  press("ArrowRight");
  expect(live().base).toMatchObject({ assetId: OLD, slideIndex: 2 });
  await vi.waitFor(() => read());
  await sent;
  expect(live().base).toMatchObject({ assetId: OLD, slideIndex: 2 });
});
