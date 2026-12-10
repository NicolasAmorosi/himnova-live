import { useCallback, useEffect, useState } from "react";

/**
 * The workspace's three column widths and its live-focus mode, remembered
 * across launches (like the song grid's simple/thumbnails choice). Widths
 * are fr weights, not pixels: the window resizes around the operator's
 * proportions instead of the proportions being re-derived from its size.
 * Live focus folds Resources away (the schedule stays) so PREVIEW and LIVE
 * own the screen while the service runs.
 */
export type ColumnWidths = readonly [number, number, number];

const STORAGE_KEY = "alive.columns.v1";
const MIN_WIDTH = 0.4;
const MAX_WIDTH = 3;
const DEFAULT_WIDTHS: ColumnWidths = [1, 1, 1];

type ColumnLayoutState = { liveFocus: boolean; widths: ColumnWidths };

function clampWidth(value: number): number {
  return Math.round(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, value)) * 1000) / 1000;
}

function load(): ColumnLayoutState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { liveFocus: false, widths: DEFAULT_WIDTHS };
    const parsed = JSON.parse(raw) as { liveFocus?: unknown; widths?: unknown };
    const widths = Array.isArray(parsed.widths) ? parsed.widths : [];
    const valid = widths.length === 3 && widths.every((w) => typeof w === "number" && Number.isFinite(w));
    return {
      liveFocus: parsed.liveFocus === true,
      widths: valid
        ? [clampWidth(widths[0] as number), clampWidth(widths[1] as number), clampWidth(widths[2] as number)]
        : DEFAULT_WIDTHS,
    };
  } catch {
    return { liveFocus: false, widths: DEFAULT_WIDTHS };
  }
}

export function useColumnLayout(): {
  liveFocus: boolean;
  moveSplit: (split: 0 | 1, delta: number) => void;
  setLiveFocus: (focus: boolean) => void;
  widths: ColumnWidths;
} {
  const [state, setState] = useState<ColumnLayoutState>(load);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Storage unavailable (private mode, quota): the layout still applies
      // for this session, it just is not remembered.
    }
  }, [state]);

  /** Transfers weight between the two columns either side of a split,
    *  clamped so neither drops below its floor nor tops its ceiling. */
  const moveSplit = useCallback((split: 0 | 1, delta: number) => {
    setState((current) => {
      const widths = [...current.widths] as [number, number, number];
      const mine = widths[split] ?? 1;
      const theirs = widths[split + 1] ?? 1;
      const next = clampWidth(mine + delta);
      const applied = next - mine;
      const other = clampWidth(theirs - applied);
      const realApplied = theirs - other;
      widths[split] = clampWidth(mine + realApplied);
      widths[split + 1] = other;
      return { ...current, widths };
    });
  }, []);

  const setLiveFocus = useCallback((liveFocus: boolean) => {
    setState((current) => ({ ...current, liveFocus }));
  }, []);

  return { liveFocus: state.liveFocus, moveSplit, setLiveFocus, widths: state.widths };
}
