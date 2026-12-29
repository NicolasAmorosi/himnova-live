/**
 * Enter in a search box whose list is still the last query's (2026-12-29 effects review). The list keeps the hits of
 * «12» on screen while «123» is being searched, and Enter took the first of them: another song, or another verse, in
 * PREVIEW, one Enter away from the projector.
 */
import { act, createElement, type FunctionComponent } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { parseLyrics } from "@shared/song-text";
import type { Song } from "@shared/types/song";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const h = vi.hoisted(() => ({ verse: vi.fn(() => Promise.resolve()) }));
vi.mock("@renderer/lib/actions/bible", async (original) => ({ ...(await original<object>()), previewSearchHit: h.verse }));

const { I18nProvider } = await import("@renderer/lib/i18n/i18n-provider");
const { SongsBrowser } = await import("@renderer/components/pages/songs/songs-browser");
const { BibleBrowser } = await import("@renderer/components/pages/resources/bible-browser");
const { useSongStore } = await import("@renderer/stores/song.store");
const { useBibleStore } = await import("@renderer/stores/bible.store");
const { usePreviewStore } = await import("@renderer/stores/preview.store");

const song = (id: number): Song => ({
  id,
  title: `Himno ${id}`,
  number: String(id),
  authors: null,
  copyright: null,
  ccliNumber: null,
  notes: null,
  sections: parseLyrics("[Estrofa 1]\nuno", "es").sections,
  order: [],
  themeId: null,
  sourceFolder: null,
  file: null,
  updatedAt: 1,
});
const verse = (id: number) => ({ id, bookId: 1, bookName: "Juan", chapter: 3, verse: id, text: "", snippet: `v${id}` });

let host: HTMLDivElement;
let root: Root;
let answers: ((hits: unknown[]) => void)[];

const input = () => host.querySelector<HTMLInputElement>("input")!;
const type = (value: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input(), value);
    input().dispatchEvent(new Event("input", { bubbles: true }));
  });
const enter = () =>
  act(() => void input().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })));
/** The wait after the last letter is over, and main answers. */
const answer = async (hits: unknown[]) => {
  act(() => void vi.advanceTimersByTime(250));
  await act(async () => {
    answers.pop()!(hits);
    await Promise.resolve();
  });
};
const mount = (browser: FunctionComponent) =>
  act(async () => {
    root.render(createElement(I18nProvider, { locale: "es", children: createElement(browser) }));
    await Promise.resolve();
  });

beforeEach(() => {
  // jsdom has neither.
  Element.prototype.scrollIntoView = () => undefined;
  Object.assign(document, { fonts: { ready: new Promise(() => undefined) } });
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  answers = [];
  h.verse.mockClear();
  (window as unknown as { worship: unknown }).worship = {
    invoke: (channel: string) =>
      channel.endsWith(":search")
        ? new Promise((resolve) => answers.push((data) => resolve({ ok: true, data })))
        : Promise.resolve({ ok: true, data: [] }),
    on: () => () => undefined,
  };
  usePreviewStore.setState({ target: null });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

test("Enter right after another letter waits for that search: the song typed, never the last list's", async () => {
  useSongStore.setState({ songs: [song(12), song(123)] });
  await mount(SongsBrowser);
  type("12");
  await answer([{ songId: 12, snippet: null }, { songId: 123, snippet: null }]);
  type("123");
  enter();
  expect(usePreviewStore.getState().target).toBeNull();
  await answer([{ songId: 123, snippet: null }]);
  expect(usePreviewStore.getState().target).toEqual({ kind: "song", songId: 123 });
  // Once: a later answer (the songs changed) chooses nothing.
  usePreviewStore.setState({ target: null });
  act(() => useSongStore.setState({ songs: [song(12), song(123)] }));
  await answer([{ songId: 123, snippet: null }]);
  expect(usePreviewStore.getState().target).toBeNull();
});

test("Enter before the first answer waits for it too, the box emptied in between or not", async () => {
  useSongStore.setState({ songs: [song(12), song(123)] });
  await mount(SongsBrowser);
  type("12");
  enter();
  await answer([{ songId: 12, snippet: null }]);
  expect(usePreviewStore.getState().target).toEqual({ kind: "song", songId: 12 });
  usePreviewStore.setState({ target: null });
  type("");
  type("12");
  enter();
  await answer([{ songId: 12, snippet: null }]);
  expect(usePreviewStore.getState().target).toEqual({ kind: "song", songId: 12 });
});

test("something else taken to PREVIEW meanwhile stays: the late answer does not replace it", async () => {
  useSongStore.setState({ songs: [song(12), song(123)] });
  await mount(SongsBrowser);
  type("12");
  enter();
  usePreviewStore.getState().setTarget({ kind: "asset", assetId: 5, assetKind: "image" });
  await answer([{ songId: 12, snippet: null }]);
  expect(usePreviewStore.getState().target).toEqual({ kind: "asset", assetId: 5, assetKind: "image" });
});

test("typing on after that Enter drops it", async () => {
  useSongStore.setState({ songs: [song(12), song(123)] });
  await mount(SongsBrowser);
  type("12");
  await answer([{ songId: 12, snippet: null }]);
  type("123");
  enter();
  type("12");
  await answer([{ songId: 12, snippet: null }]);
  expect(usePreviewStore.getState().target).toBeNull();
  enter();
  expect(usePreviewStore.getState().target).toEqual({ kind: "song", songId: 12 });
});

test("the Bible's text search waits the same way", async () => {
  useBibleStore.setState({ versionId: 1 });
  await mount(BibleBrowser);
  const mode = (name: string) =>
    act(() => [...host.querySelectorAll<HTMLElement>("[role=tab],[role=radio],button")].find((b) => b.textContent === name)!.click());
  mode("Texto");
  type("amor");
  enter();
  await answer([verse(1)]);
  expect(h.verse).toHaveBeenCalledExactlyOnceWith(verse(1));
  h.verse.mockClear();
  type("amor de");
  enter();
  expect(h.verse).not.toHaveBeenCalled();
  await answer([verse(2)]);
  expect(h.verse).toHaveBeenCalledExactlyOnceWith(verse(2));
  enter();
  expect(h.verse).toHaveBeenCalledTimes(2);
  // The other mode, and back: what was waited for is gone.
  type("amor de D");
  enter();
  mode("Referencia");
  mode("Texto");
  act(() => void vi.advanceTimersByTime(250));
  expect(answers, "nothing left to search").toEqual([]);
});
