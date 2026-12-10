/**
 * A duplicate GO LIVE on the SAME preview target while the first is still in
 * flight — the GO LIVE button double-clicked impatiently while a deck is
 * being read, or Enter pressed again because nothing seemed to happen — must
 * not start a second send: the first is already on its way, and a second one
 * landing after PREVIEW has auto-advanced would take the NEXT schedule item
 * to the projector. A genuinely different target still supersedes, as
 * `liveIntent` has always promised.
 */
import { beforeEach, expect, test, vi } from "vitest";
import { clearLive, goLive } from "@renderer/lib/actions/playback";
import { previewAsset } from "@renderer/lib/actions/preview";
import { useDeckStore } from "@renderer/stores/deck.store";
import { useDisplayStore } from "@renderer/stores/display.store";
import { usePreviewStore } from "@renderer/stores/preview.store";
import { useProjectionStore } from "@renderer/stores/projection.store";
import { useSettingsStore } from "@renderer/stores/settings.store";
import { DEFAULT_SETTINGS } from "@shared/types/settings";
import type { DeckDTO } from "@shared/types/deck";
import type { MediaAsset } from "@shared/types/media";

const asset = (id: number, kind: MediaAsset["kind"]): MediaAsset => ({
  id,
  kind,
  name: `asset ${id}`,
  ext: kind === "ppt" ? "pptx" : "png",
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

const readyDeck = {
  assetId: 9,
  deckId: 9,
  status: "ready",
  slides: [{ index: 1, url: "worship://deck/9/1", thumbUrl: "t", modelUrl: null, advanceAfterMs: null, transition: null }],
  soundtrack: null,
  sounds: [],
  videos: [],
  autoAdvance: false,
  slideCount: 1,
  error: null,
} as unknown as DeckDTO;

const initial = useProjectionStore.getState();
const initialDeck = useDeckStore.getState();

beforeEach(() => {
  (window as unknown as { worship: unknown }).worship = {
    invoke: (_channel: string, req: { id?: number }) =>
      Promise.resolve({ ok: true, data: req?.id === 9 ? asset(9, "ppt") : req?.id === 1 ? asset(1, "image") : null }),
    on: () => () => {},
  };
  useProjectionStore.setState(initial, true);
  useDeckStore.setState(initialDeck, true);
  useSettingsStore.setState({ settings: DEFAULT_SETTINGS });
  usePreviewStore.getState().clear();
  useDisplayStore.setState({ openIfNeeded: () => Promise.resolve() });
});

test("a second GO LIVE on the same target while the deck is read does not send twice", async () => {
  let release: () => void = () => {};
  const ensure = vi.fn(
    () => new Promise<DeckDTO>((resolve) => (release = () => resolve(readyDeck))),
  );
  useDeckStore.setState({ ensure: ensure });

  previewAsset(9, "ppt");
  const first = goLive();
  // Wait until the first send is inside the conversion — the window in which
  // an impatient second press (button double-click, Enter again because
  // nothing seemed to happen) used to start a second, identical send.
  await vi.waitFor(() => expect(ensure).toHaveBeenCalledTimes(1));
  const duplicate = goLive();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(ensure).toHaveBeenCalledTimes(1);

  release();
  await Promise.all([first, duplicate]);
  expect(useProjectionStore.getState().base).toMatchObject({ kind: "deck", assetId: 9 });

  // The guard is per send, not a latch: once that one landed and the deck was
  // taken off again, sending it again is a new intention and reads it again.
  clearLive();
  previewAsset(9, "ppt");
  const again = goLive();
  await vi.waitFor(() => expect(ensure).toHaveBeenCalledTimes(2));
  release();
  await again;
  expect(useProjectionStore.getState().base).toMatchObject({ kind: "deck", assetId: 9 });
});

test("a different target pressed while a deck is read still supersedes it", async () => {
  let release: () => void = () => {};
  const ensure = vi.fn(
    () => new Promise<DeckDTO>((resolve) => (release = () => resolve(readyDeck))),
  );
  useDeckStore.setState({ ensure: ensure });

  previewAsset(9, "ppt");
  const deckSend = goLive();
  previewAsset(1, "image");
  await goLive();
  expect(useProjectionStore.getState().base).toMatchObject({ kind: "image", assetId: 1 });

  release();
  await deckSend;
  expect(useProjectionStore.getState().base).toMatchObject({ kind: "image", assetId: 1 });
});
