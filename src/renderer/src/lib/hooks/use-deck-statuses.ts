import { useEffect, useState } from "react";
import { api } from "@renderer/lib/api";
import { useDeckStore } from "@renderer/stores/deck.store";
import type { DeckStatusSummary } from "@shared/types/deck";
import type { ProgramItemDTO } from "@shared/types/program";

/** How long after a deck finishes the list asks again. */
const DECK_STATUS_DELAY_MS = 250;

/**
 * Where each deck's first slide lives, for a program's rows: one
 * `deck:statuses` round-trip for the whole list, asked again when a deck
 * finishes reading (every deck added to the schedule is read in the
 * background). The delay coalesces a library batch, which finishes decks one
 * at a time; the previous answer stays up meanwhile, so nothing flickers.
 */
export function useDeckStatuses(items: readonly ProgramItemDTO[]): Record<number, DeckStatusSummary> {
  const deckIdsKey = items.flatMap((item) => (item.kind === "ppt" ? [item.mediaAssetId] : [])).join(",");
  const readyEpoch = useDeckStore((s) => s.readyEpoch);
  const [deckStatuses, setDeckStatuses] = useState<Record<number, DeckStatusSummary>>({});
  useEffect(() => {
    if (deckIdsKey === "") return;
    let cancelled = false;
    const timer = setTimeout(() => {
      api.deck
        .statuses(deckIdsKey.split(",").map(Number))
        .then((statuses) => {
          if (!cancelled) setDeckStatuses(statuses);
        })
        // Not worth a toast: the rows keep their icon, and the next finished
        // deck asks again.
        .catch(() => undefined);
    }, DECK_STATUS_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [deckIdsKey, readyEpoch]);
  return deckStatuses;
}
