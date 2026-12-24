/**
 * «Preparar» starts with no question (owner, 2026-12-22), so its button has to be gone from the first click: main's
 * first progress takes a moment, and a second click in between started the same decks twice.
 */
import { afterEach, expect, test, vi } from "vitest";
import { api } from "@renderer/lib/api";
import { useDeckStore } from "@renderer/stores/deck.store";

afterEach(() => {
  vi.restoreAllMocks();
  useDeckStore.setState({ prewarmBatch: null });
});

test("a batch shows as running before main answers", async () => {
  let answer = () => {};
  vi.spyOn(api.deck, "prewarmBatch").mockReturnValue(new Promise((resolve) => (answer = () => resolve(undefined as never))));
  const started = useDeckStore.getState().startBatchPrewarm([1, 2, 3], "Presentaciones");
  expect(useDeckStore.getState().prewarmBatch).toMatchObject({ status: "running", total: 3, done: 0 });
  answer();
  await started;
});

test("one that never started leaves nothing running, and says why", async () => {
  vi.spyOn(api.deck, "prewarmBatch").mockRejectedValue(new Error("no"));
  await expect(useDeckStore.getState().startBatchPrewarm([1], "Presentaciones")).rejects.toThrow("no");
  expect(useDeckStore.getState().prewarmBatch).toBeNull();
});
