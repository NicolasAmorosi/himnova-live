import { useRef } from "react";
import { usePreviewStore, type PreviewTarget } from "@renderer/stores/preview.store";

/**
 * Enter in a search box whose list is not its query's yet (Songs, the Bible's text search): the hits of «12» stay on
 * screen while «123» is searched, and Enter took the first of them to PREVIEW, or did nothing with no list yet. It
 * waits for its own hits instead, unless the operator types on or takes something else to PREVIEW meanwhile.
 */
export function useSearchChoice() {
  /** The query the hits on screen answer; `null` with none. */
  const answered = useRef<string | null>(null);
  /** A key is waiting for its hits, and what PREVIEW held when it was pressed. */
  const waiting = useRef<{ target: PreviewTarget | null } | null>(null);
  return useRef({
    /** The query changed; `""` when that also empties the list. */
    typed(query: string): void {
      waiting.current = null;
      if (query === "") answered.current = null;
    },
    /** A key chose: whether it has to wait for the hits of `query`. */
    waits(query: string): boolean {
      if (answered.current === query) return false;
      waiting.current = { target: usePreviewStore.getState().target };
      return true;
    },
    /** The hits of `query` are in: whether a key was waiting to choose the first. */
    arrived(query: string): boolean {
      const chosen = waiting.current;
      waiting.current = null;
      answered.current = query;
      return chosen !== null && chosen.target === usePreviewStore.getState().target;
    },
  }).current;
}
