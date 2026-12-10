/**
 * «Back to previous»: sending something new live keeps what was on the
 * projector a moment before, so a wrong send (a stray double-click, a second
 * Enter) is one button away from undone — the way back, with its slide or
 * verse position, and its deck music when it had any. Pressing it again goes
 * back to the content it replaced, so the round trip is deliberate, not lost.
 */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { goLive, returnToPrevious } from "@renderer/lib/actions/playback";
import { previewAsset } from "@renderer/lib/actions/preview";
import { MonitorsColumn } from "@renderer/components/pages/monitors/MonitorsColumn";
import { I18nProvider } from "@renderer/lib/i18n/i18n-provider";
import { useAudioStore } from "@renderer/stores/audio.store";
import { useBibleStore } from "@renderer/stores/bible.store";
import { useDisplayStore } from "@renderer/stores/display.store";
import { usePreviewStore } from "@renderer/stores/preview.store";
import { useProgramStore } from "@renderer/stores/program.store";
import { useProjectionStore, type LiveDeck } from "@renderer/stores/projection.store";
import { useSettingsStore } from "@renderer/stores/settings.store";
import { DEFAULT_SETTINGS } from "@shared/types/settings";
import type { DeckSlide } from "@shared/types/deck";
import type { MediaAsset } from "@shared/types/media";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const asset = (id: number): MediaAsset => ({
  id,
  kind: "image",
  name: `asset ${id}`,
  ext: "png",
  path: `/media/${id}`,
  sizeBytes: 1,
  mtimeMs: 1,
  durationMs: null,
  linkedAudioPath: null,
  inLibrary: true,
  missingSince: null,
  createdAt: 0,
  updatedAt: 0,
});

const slides = (assetId: number, count: number): DeckSlide[] =>
  Array.from({ length: count }, (_, i) => ({
    index: i + 1,
    url: `worship://deck/${assetId}/${i + 1}`,
    thumbUrl: "t",
    modelUrl: null,
    advanceAfterMs: null,
    transition: null,
  }));

const deck = (assetId: number, soundtrack: boolean): LiveDeck => ({
  assetId,
  deckId: assetId,
  slides: slides(assetId, 3),
  soundtrack: soundtrack
    ? { url: `worship://deck-audio/${assetId}`, durationMs: null, origin: "linked", name: "hymn.mp3" }
    : null,
  sounds: [],
  videos: [],
  cumulativeMs: [0, 1000, 2000, 3000],
  autoAdvance: false,
});

const initial = {
  projection: useProjectionStore.getState(),
  program: useProgramStore.getState(),
  audio: useAudioStore.getState(),
  bible: useBibleStore.getState(),
};
const roots: Root[] = [];
const hosts: HTMLElement[] = [];

beforeEach(() => {
  (window as unknown as { worship: unknown }).worship = {
    invoke: (channel: string, req: { id?: number }) =>
      Promise.resolve({
        ok: true,
        data: channel === "library:get" || channel === "library:check" ? (req.id === 1 || req.id === 2 ? asset(req.id) : null) : null,
      }),
    on: () => () => {},
  };
  useProjectionStore.setState(initial.projection, true);
  useProgramStore.setState(initial.program, true);
  useAudioStore.setState(initial.audio, true);
  useBibleStore.setState(initial.bible, true);
  useSettingsStore.setState({ settings: DEFAULT_SETTINGS });
  usePreviewStore.getState().clear();
  useDisplayStore.setState({
    openIfNeeded: () => {
      useProjectionStore.setState({ presentationOpen: true });
      return Promise.resolve();
    },
  });
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  for (const host of hosts.splice(0)) host.remove();
});

test("sending a second image keeps the first as the way back, and back toggles", async () => {
  previewAsset(1, "image");
  await goLive();
  expect(useProjectionStore.getState().base).toMatchObject({ kind: "image", assetId: 1 });

  previewAsset(2, "image");
  await goLive();
  expect(useProjectionStore.getState().base).toMatchObject({ kind: "image", assetId: 2 });

  expect(await returnToPrevious()).toBe(true);
  expect(useProjectionStore.getState().base).toMatchObject({ kind: "image", assetId: 1 });

  expect(await returnToPrevious()).toBe(true);
  expect(useProjectionStore.getState().base).toMatchObject({ kind: "image", assetId: 2 });
});

test("back to previous restores a deck at the slide it had reached, with its music", async () => {
  const store = useProjectionStore.getState();
  store.setLiveDeck(deck(9, true));
  store.setBase({ kind: "deck", assetId: 9, slideIndex: 2 });
  // A new deck goes live the way playback sends it: deck first, then base.
  store.setLiveDeck(deck(10, false));
  store.setBase({ kind: "deck", assetId: 10, slideIndex: 1 });

  expect(await returnToPrevious()).toBe(true);
  expect(useProjectionStore.getState().base).toMatchObject({ kind: "deck", assetId: 9, slideIndex: 2 });
  expect(useProjectionStore.getState().liveDeck?.assetId).toBe(9);
  expect(useAudioStore.getState().tracks.map((t) => t.trackId)).toContain("deck-soundtrack");
});

test("re-sending the same image does not make it its own way back", async () => {
  const store = useProjectionStore.getState();
  store.setBase({ kind: "image", assetId: 1 });
  store.setBase({ kind: "image", assetId: 1 });
  expect(store.previousBase).toBeNull();
  expect(await returnToPrevious()).toBe(false);
  expect(useProjectionStore.getState().base).toMatchObject({ kind: "image", assetId: 1 });
});

test("with nothing before it, back does nothing and burns no scene", async () => {
  const store = useProjectionStore.getState();
  store.setBase({ kind: "image", assetId: 1 });
  const epoch = store.sceneEpoch;
  expect(await returnToPrevious()).toBe(false);
  expect(useProjectionStore.getState().base).toMatchObject({ kind: "image", assetId: 1 });
  expect(useProjectionStore.getState().sceneEpoch).toBe(epoch);
});

test("the LIVE header offers the way back as a button and it restores", async () => {
  const store = useProjectionStore.getState();
  store.setBase({ kind: "image", assetId: 1 });
  store.setBase({ kind: "image", assetId: 2 });

  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  act(() =>
    root.render(createElement(I18nProvider, { locale: "es", children: createElement(MonitorsColumn) })),
  );
  const button = [...host.querySelectorAll("button")].find((b) => b.textContent?.includes("Volver atrás"));
  expect(button, "a «Volver atrás» button in the LIVE header").toBeDefined();
  await act(async () => {
    button!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await Promise.resolve();
  });
  await vi.waitFor(() =>
    expect(useProjectionStore.getState().base).toMatchObject({ kind: "image", assetId: 1 }),
  );
});
