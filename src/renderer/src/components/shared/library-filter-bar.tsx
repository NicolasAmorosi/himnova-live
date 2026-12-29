import { useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import { useT } from "@renderer/lib/i18n/i18n-provider";
import { Icon, IconButton, Input, Menu, Select, Tooltip, type MenuOption } from "@renderer/components/ui";

type LibraryFilterBarProps<S extends string> = {
  activeView?: string;
  /** Linking a folder (Media, Songs); a list without folders (the Functions
   *  tab's) has none. */
  addFolder?: { hint: string; label: string; onClick: () => void };
  /** What acts on the open folder, beside the dropdown; hidden on the whole library. */
  folderActions?: ReactNode;
  onQueryChange: (query: string) => void;
  /** What the list shows, in its order, and which of them PREVIEW holds: ↓ ↑ in the search box walk them and Enter takes
   *  the first, as in the Bible's and the programs' (2026-12-22 audit, UX-10). `onChoose` previews one, as a click. */
  chosen: number | null;
  onChoose: (id: number, index: number) => void;
  results: readonly { id: number }[];
  onSelectView?: (view: string) => void;
  onSortChange: (order: S) => void;
  query: string;
  searchLabel: string;
  sort: S;
  sortHint: string;
  sortOptions: readonly MenuOption<S>[];
  /** Where the list comes from: the whole library first, then each folder. The
   *  dropdown only exists once there is a folder. */
  views?: readonly { label: string; value: string }[];
  /** The dropdown's name: «Origen» in Media, «Carpeta» in Songs. */
  viewsLabel?: string;
  /** A search that answers later: whether a key pressed now has to wait for it (`useSearchChoice`). */
  waits?: () => boolean;
};

/**
 * A library tab's one bar — Media's and Songs' (owner, 2026-11-05: «the same
 * as Media, for songs»): how the list is ordered, where it comes from — the
 * library or one of its folders, a dropdown that only exists once there is a
 * folder —, a search over it, and adding a folder. Sources had a bar of their
 * own until 2026-11-05: four stacked bars before the first tile, and with no
 * folder a lone «Biblioteca» always on (owner's call).
 *
 * The order and the open folder are durable (in Settings, per tab); the query
 * is not, because a filter left over from last week's service is a tab that
 * looks empty for no reason.
 */
export function LibraryFilterBar<S extends string>({
  activeView,
  addFolder,
  chosen,
  folderActions,
  onChoose,
  onQueryChange,
  onSelectView,
  onSortChange,
  query,
  results,
  searchLabel,
  sort,
  sortHint,
  sortOptions,
  views = [],
  viewsLabel,
  waits,
}: LibraryFilterBarProps<S>) {
  const t = useT();
  /** The keys chose in this very search: until then what PREVIEW holds is from before it, so they start from the top. */
  const walking = useRef(false);
  const barRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (walking.current) barRef.current?.parentElement?.querySelector("li[aria-current]")?.scrollIntoView({ block: "nearest" });
  }, [chosen]);

  function changeQuery(value: string) {
    walking.current = false;
    onQueryChange(value);
  }

  function handleSearchKey(e: KeyboardEvent<HTMLInputElement>) {
    // Escape empties the box instead of reaching the app: a text field already swallows every shortcut while it has
    // focus (`use-global-shortcuts`), so the operator's way out of a filter has to be here.
    if (e.key === "Escape" && query !== "") changeQuery("");
    const step = { ArrowDown: 1, ArrowUp: -1, Enter: 0 }[e.key];
    if (step === undefined) return;
    if (waits?.()) {
      e.preventDefault();
      walking.current = true;
      return;
    }
    if (results.length === 0) return;
    e.preventDefault();
    const at = walking.current ? results.findIndex((result) => result.id === chosen) : -1;
    const next = at < 0 ? (step < 0 ? results.length - 1 : 0) : Math.max(0, Math.min(results.length - 1, at + step));
    walking.current = true;
    if (next !== at) onChoose(results[next]!.id, next);
  }

  return (
    // 32 px controls in a strip, like the Bible tab's rows: the box does not
    // change size from one tab to the next (2026-11-05 review).
    <div className="flex h-strip shrink-0 items-center gap-1.5 border-b border-border px-1.5" ref={barRef}>
      <Tooltip content={sortHint}>
        <Menu icon="sort" label={t("resources.sort")} onSelect={onSortChange} options={sortOptions} size="sm" value={sort} />
      </Tooltip>

      {views.length > 1 ? (
        <>
          <Select
            aria-label={viewsLabel}
            className="w-44 shrink-0"
            onChange={(view) => onSelectView?.(view)}
            options={[...views]}
            value={activeView ?? ""}
          />
          {activeView !== views[0]?.value ? folderActions : null}
        </>
      ) : null}

      <div className="min-w-0 flex-1">
        <Input
          aria-label={searchLabel}
          icon="search"
          onChange={(e) => changeQuery(e.target.value)}
          onKeyDown={handleSearchKey}
          placeholder={searchLabel}
          value={query}
        />
      </div>

      {query !== "" ? (
        <Tooltip content={t("resources.clearSearch")}>
          <IconButton aria-label={t("resources.clearSearch")} onClick={() => changeQuery("")} size="sm" variant="ghost">
            <Icon name="close" />
          </IconButton>
        </Tooltip>
      ) : null}

      {addFolder ? (
        <Tooltip content={addFolder.hint}>
          <IconButton aria-label={addFolder.label} onClick={addFolder.onClick} size="sm" variant="ghost">
            <Icon name="folderPlus" />
          </IconButton>
        </Tooltip>
      ) : null}
    </div>
  );
}

/**
 * Reads the open linked folder again — the first thing in the footer of every
 * folder view, Media's and Songs' (owner, 2026-11-06: «un botón de actualizar
 * abajo a la izquierda … en todas las carpetas»). A folder is the computer's:
 * files land in it from Finder or Explorer while the app runs, and nothing
 * watches the disk. The window coming back to the front reads it again too —
 * the moment an operator who has just copied a file in returns.
 *
 * Rendered only while a folder view is open, so the library view never
 * listens. A visited tab stays mounted, hidden (`TabPanel`): only the folder on
 * screen is read on focus, or every alt-tab would re-read a share nobody is
 * looking at.
 */
export function FolderRefreshButton({ onRefresh }: { onRefresh: () => void }) {
  const t = useT();
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const onFocus = () => {
      if (ref.current?.checkVisibility({ visibilityProperty: true })) onRefresh();
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [onRefresh]);
  return (
    <Tooltip content={t("resources.refreshFolderHint")}>
      <IconButton aria-label={t("resources.refreshFolder")} onClick={onRefresh} ref={ref} size="sm" variant="ghost">
        <Icon name="refresh" />
      </IconButton>
    </Tooltip>
  );
}
