/**
 * A sound the media engine could not open in PREVIEW is said on its row. The failure was kept by url and never
 * forgotten: the same file played again after another one, repaired meanwhile, was marked before it was tried, and a
 * deck's music keeps its url whatever file it names, so the row went on saying it could not play the good one chosen
 * in its place.
 */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { DeckPreviewBar } from "@renderer/components/pages/slides/deck-slides";
import { usePreviewEngineSound } from "@renderer/lib/hooks/use-preview-engine-video";
import { I18nProvider } from "@renderer/lib/i18n/i18n-provider";
import { useDeckStore } from "@renderer/stores/deck.store";
import { usePreviewStore } from "@renderer/stores/preview.store";
import type { DeckDTO } from "@shared/types/deck";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
/** What main says: `say("preview-video-error", { url })`. */
let say: (channel: string, payload: unknown) => void;
let answers: Record<string, unknown>;

beforeEach(() => {
  const listeners = new Map<string, Set<(payload: unknown) => void>>();
  say = (channel, payload) => act(() => listeners.get(channel)?.forEach((listener) => listener(payload)));
  answers = {};
  (window as unknown as { worship: unknown }).worship = {
    invoke: vi.fn((channel: string) => Promise.resolve({ ok: true, data: answers[channel] ?? null })),
    on: (channel: string, listener: (payload: unknown) => void) => {
      const all = listeners.get(channel) ?? new Set();
      listeners.set(channel, all.add(listener));
      return () => all.delete(listener);
    },
  };
  globalThis.IntersectionObserver = class {
    observe(): void {}
    disconnect(): void {}
  } as unknown as typeof IntersectionObserver;
  usePreviewStore.setState({ playing: false });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const setPlaying = (playing: boolean) => act(() => usePreviewStore.getState().setPlaying(playing));

test("a file that failed is tried again after another one, not marked beforehand", () => {
  let failed: string | null = null;
  function Row({ url }: { url: string }) {
    failed = usePreviewEngineSound(url);
    return null;
  }
  const show = (url: string) => act(() => root.render(createElement(Row, { url })));
  show("worship://engine/1");
  setPlaying(true);
  say("preview-video-error", { url: "worship://engine/1" });
  expect(failed).toBe("worship://engine/1");

  setPlaying(false);
  show("worship://engine/2");
  show("worship://engine/1");
  setPlaying(true);
  expect(failed).toBeNull();
  say("preview-video-error", { url: "worship://engine/1" });
  expect(failed, "still broken: said again").toBe("worship://engine/1");
});

test("a deck's music changed for another file loses the old one's error", async () => {
  const url = "worship://linked-audio/41";
  const deck = {
    assetId: 41,
    deckId: 5,
    status: "ready",
    slides: [],
    soundtrack: { url, name: "Rota.mp3", durationMs: 60_000, origin: "linked" },
    autoAdvance: false,
  } as unknown as DeckDTO;
  useDeckStore.setState({ byAssetId: { 41: { status: "ready", progress: { done: 1, total: 1 }, deck, error: null } } });
  answers = { "files:pick": ["/music/buena.mp3"], "deck:get": { ...deck, soundtrack: { ...deck.soundtrack, name: "Buena.mp3" } } };
  act(() =>
    root.render(
      createElement(I18nProvider, { locale: "es", children: createElement(DeckPreviewBar, { assetId: 41, missingSince: null, title: "Culto.pptx" }) }),
    ),
  );
  const error = "No se pudo reproducir el archivo";
  setPlaying(true);
  say("preview-video-error", { url });
  expect(host.textContent).toContain(error);

  const press = (name: string) => {
    const button = [...document.querySelectorAll<HTMLElement>("button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent) === name)!;
    return act(async () => {
      button.click();
      await new Promise((resolve) => setTimeout(resolve));
    });
  };
  await press("Opciones del audio");
  await press("Cambiar");
  expect(host.textContent).toContain("Buena.mp3");
  expect(host.textContent).not.toContain(error);
  setPlaying(true);
  expect(host.textContent, "playing the new one").not.toContain(error);
});
