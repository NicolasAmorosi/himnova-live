import { useCallback, type KeyboardEvent } from "react";

/**
 * Roving tabindex for a plain (non-virtualized) list of `ListRow`s — the
 * schedule, the Bible chapter, the song list. One Tab stop for the whole
 * list (the selected row, or the first when nothing is selected yet); ↑/↓
 * move the selection and the DOM focus together, Home/End jump, Enter
 * activates (`onActivate`, e.g. sending the preview live), Space re-selects
 * the focused row like a click.
 *
 * Rows carry `data-roving-index` (spread through `ListRow` like `data-index`
 * already is); the handler sits on the container and only answers keys from
 * its own rows. Rows stay plain list items with `aria-current` — the same
 * semantics `VirtualGrid`'s roving tiles use, so the lists keep one ARIA
 * dialect across the app. The handler `preventDefault`s every key it answers,
 * which is also what keeps the global shortcuts from firing a second action
 * on the same keypress (`useGlobalShortcuts` honours `defaultPrevented`).
 */
export function useRovingList(options: {
  count: number;
  onActivate?: () => void;
  onSelect: (index: number) => void;
  selectedIndex: number | null;
}): {
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
  tabIndexFor: (index: number) => 0 | -1;
} {
  const { count, onActivate, onSelect, selectedIndex } = options;

  const tabIndexFor = useCallback(
    (index: number): 0 | -1 => (index === (selectedIndex ?? 0) ? 0 : -1),
    [selectedIndex],
  );

  const onKeyDown = useCallback(
    (event: KeyboardEvent<HTMLElement>) => {
      if (count === 0) return;
      const row = (event.target as HTMLElement).closest<HTMLElement>("[data-roving-index]");
      if (!row || !event.currentTarget.contains(row)) return;
      const current = Number(row.dataset.rovingIndex);
      if (!Number.isInteger(current)) return;

      if (event.key === "Enter") {
        if (!onActivate) return;
        event.preventDefault();
        onActivate();
        return;
      }
      if (event.key === " ") {
        event.preventDefault();
        onSelect(current);
        return;
      }
      let next: number;
      if (event.key === "ArrowDown") next = Math.min(count - 1, current + 1);
      else if (event.key === "ArrowUp") next = Math.max(0, current - 1);
      else if (event.key === "Home") next = 0;
      else if (event.key === "End") next = count - 1;
      else return;
      event.preventDefault();
      onSelect(next);
      event.currentTarget
        .querySelector<HTMLElement>(`[data-roving-index="${next}"]`)
        ?.focus({ preventScroll: true });
    },
    [count, onActivate, onSelect],
  );

  return { onKeyDown, tabIndexFor };
}
