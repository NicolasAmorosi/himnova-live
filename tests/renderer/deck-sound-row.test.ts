/**
 * The LIVE panel's row of a deck's sound (2026-12-29 effects review): only the deck's music shares the deck's clock. A
 * sound that ended while the slides ran on said «Pausar», and pressing it played the sound to the room again.
 */
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, test } from "vitest";
import { LiveMediaPanel } from "@renderer/components/pages/monitors/live-media-panel";
import { I18nProvider } from "@renderer/lib/i18n/i18n-provider";
import { DECK_SOUNDTRACK_TRACK_ID, useAudioStore, type LiveAudioTrack } from "@renderer/stores/audio.store";
import { useProjectionStore } from "@renderer/stores/projection.store";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const track = (trackId: string, paused: boolean): LiveAudioTrack => ({
  trackId, source: "deck", assetId: null, label: "", url: `worship://${trackId}`, epoch: 1, paused, startAtSeconds: 0, volume: 1, loop: false,
});

test("while a deck advances by itself, its music's row shows the deck's clock and a sound's row its own", () => {
  const slide = { index: 1, url: "worship://deck/1/1", modelUrl: null, thumbUrl: "", durationMs: 1000 };
  useProjectionStore.setState({
    base: { kind: "deck", assetId: 1, slideIndex: 1 },
    liveDeck: { assetId: 1, deckId: 1, slides: [slide], autoAdvance: true, soundtrack: null, sounds: [], videos: [] },
    autoplay: "playing",
  } as never);
  useAudioStore.setState({ tracks: [track(DECK_SOUNDTRACK_TRACK_ID, false), track("deck-sound:5", true)] });
  const host = document.createElement("div");
  const root = createRoot(host);
  act(() => root.render(createElement(I18nProvider, { locale: "es", children: createElement(LiveMediaPanel) })));
  const buttons = [...host.querySelectorAll("button")].map((button) => button.getAttribute("aria-label"));
  expect(buttons.filter((label) => label === "Pausar" || label === "Reproducir")).toEqual(["Pausar", "Reproducir"]);
  act(() => root.unmount());
});
