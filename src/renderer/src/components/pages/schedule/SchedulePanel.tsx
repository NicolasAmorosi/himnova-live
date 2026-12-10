import { useEffect, useState, type DragEvent } from "react";
import { useT } from "@renderer/lib/i18n/i18n-provider";
import { Badge, EmptyState, Icon, IconButton, Tooltip } from "@renderer/components/ui";
import { PanelBody, PanelHeader } from "@renderer/components/shared/panel";
import { clearSchedule, removeScheduleItem } from "@renderer/lib/actions/remove-selected";
import { ConfirmModal } from "@renderer/components/shared/modal";
import { useProgramStore } from "@renderer/stores/program.store";
import { useLibraryStore } from "@renderer/stores/library.store";
import { useDeckStore } from "@renderer/stores/deck.store";
import type { DeckStatusSummary } from "@shared/types/deck";
import { api } from "@renderer/lib/api";
import {
  SCHEDULE_INDEX_MIME,
  SONG_BACKGROUND_MIME,
  hideDragGhost,
  readBibleVerseDrag,
  readMediaAssetDrag,
  readOsFilesDrag,
  readOverlayPlateDrag,
  readSongDrag,
  readUtilitySceneDrag,
  sortPathsByKind,
} from "@renderer/lib/dnd";
import { toast } from "@renderer/lib/toast";
import { previewScheduleItem } from "@renderer/lib/actions/preview";
import { useRovingList } from "@renderer/lib/hooks/use-roving-list";
import { goLive } from "@renderer/lib/actions/playback";
import { ScheduleRow } from "./schedule-row";
import type { AssetKind } from "@shared/constants";

/** See the `deck:statuses` effect in `SchedulePanel`. */
const DECK_STATUS_DELAY_MS = 250;

/** The service running order — EasyWorship's "Schedule", top-left. */
export function SchedulePanel() {
  const t = useT();
  // One selector per field, never `useProgramStore()` bare: subscribing to the
  // whole store re-rendered this panel — and with it every row, since
  // `ScheduleRow` takes inline callbacks and can't be memoized — on any write
  // at all, including ones it doesn't read (a title edit, a saved-program id).
  // Zustand's action identities are stable, so selecting them costs nothing.
  const activeIndex = useProgramStore((s) => s.activeIndex);
  const items = useProgramStore((s) => s.items);
  const selectedIndex = useProgramStore((s) => s.selectedIndex);
  const moveDown = useProgramStore((s) => s.moveDown);
  const moveUp = useProgramStore((s) => s.moveUp);
  const reorder = useProgramStore((s) => s.reorder);
  const addItem = useProgramStore((s) => s.addItem);
  const setSongBackground = useProgramStore((s) => s.setSongBackground);
  const dirty = useProgramStore((s) => s.dirty);
  const currentProgramName = useProgramStore((s) => s.currentProgramName);
  const refreshLibrary = useLibraryStore((s) => s.refresh);
  const [dragTarget, setDragTarget] = useState<{ index: number; background: boolean } | null>(null);
  // One tab stop for the whole order of service; arrows walk it (and the
  // preview with it), Enter sends the focused row — the keyboard twin of
  // click / double-click, without memorizing the global arrow split.
  const roving = useRovingList({
    count: items.length,
    onActivate: () => void goLive(),
    onSelect: previewScheduleItem,
    selectedIndex,
  });

  // Where each deck's first slide lives, for the rows' thumbnails: one
  // `deck:statuses` round-trip for the whole schedule, asked again when a deck
  // finishes reading (every deck added here is read in the background). The
  // delay coalesces a library batch, which finishes decks one at a time; the
  // previous answer stays up meanwhile, so nothing flickers.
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

  function addAssetItem(assetId: number, kind: AssetKind, insertAt?: number) {
    addItem(
      kind === "ppt"
        ? { kind: "ppt", mediaAssetId: assetId, title: null }
        : { kind: "media", mediaAssetId: assetId, title: null },
      insertAt,
    );
  }

  async function addPaths(paths: string[], kind: AssetKind, insertAt?: number) {
    const assets = await api.library.add(paths, kind);
    await refreshLibrary(kind);
    // Each added asset is inserted right after the previous one, so a
    // multi-file drop lands as a contiguous run at the drop point instead of
    // reversed or collapsed onto a single position.
    let at = insertAt;
    for (const asset of assets) {
      addAssetItem(asset.id, kind, at);
      if (at !== undefined) at += 1;
    }
  }

  /** One dialog, every supported extension at once — each picked file is then
   *  routed to its own kind by extension, same classifier the OS-file drag
   *  uses, so a single selection can mix PPTs, videos, images and audio. */
  /** Emptying always asks first — saved or not. It used to empty a saved
   *  program at once (only unsaved work was asked about), which made one
   *  stray click on the foot-most icon a 5-second undo toast away from an
   *  empty service. The saved copy stays in «Saved schedules» either way,
   *  and `clearSchedule` still offers «Deshacer» as a second defence. */
  const [confirmClear, setConfirmClear] = useState(false);
  function handleClear() {
    setConfirmClear(true);
  }

  /** «Set background…» on a song row: pick one image, add it to the library
    *  and assign it — the visible twin of dropping a file on the row's middle
    *  (which still works, and still inserts at the row's edges). */
  async function handleSetBackground(itemId: number) {
    try {
      const paths = await api.files.pick("image", false);
      if (paths.length === 0) return;
      const assets = await api.library.add(paths, "image");
      const asset = assets[0];
      if (asset) setSongBackground(itemId, asset.id);
      await refreshLibrary("image");
    } catch (error) {
      console.error("[schedule] set background failed", error);
      toast.danger(t("schedule.addError"));
    }
  }

  async function handleAddAll() {
    try {
      const paths = await api.files.pick("all", true);
      if (paths.length === 0) return;
      const { byKind, unsupported } = sortPathsByKind(paths);
      for (const [kind, kindPaths] of byKind) await addPaths(kindPaths, kind);
      if (unsupported > 0) toast.warning(t("library.addUnsupported", { count: unsupported }));
    } catch (error) {
      // An unreadable drive, a file removed between the dialog and the import,
      // a database write that failed: the schedule is the operator's running
      // order and silently adding nothing is the one outcome they must not be
      // left guessing about.
      console.error("[schedule] add failed", error);
      toast.danger(t("schedule.addError"));
    }
  }

  function dropTarget(e: DragEvent<HTMLDivElement>, canAssignBackground: boolean) {
    const li = (e.target as HTMLElement).closest<HTMLElement>("li[data-index]");
    if (!li) return { index: items.length, background: false };
    const index = Number(li.dataset.index);
    if (!canAssignBackground || items[index]?.kind !== "song") return { index, background: false };
    const { top, height } = li.getBoundingClientRect();
    const offset = e.clientY - top;
    // The edges still insert a standalone media row.
    const edge = Math.min(8, height / 4);
    if (offset < edge) return { index, background: false };
    if (offset > height - edge) return { index: index + 1, background: false };
    return { index, background: true };
  }

  function handleDragOver(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    // `dragover` fires continuously while the pointer moves — dozens of times
    // a second — and only a change of target row is worth anything.
    const next = dropTarget(e, e.dataTransfer.types.includes(SONG_BACKGROUND_MIME));
    setDragTarget((current) => current?.index === next.index && current.background === next.background ? current : next);
  }

  function handleDragLeave(e: DragEvent<HTMLDivElement>) {
    // `dragleave` also fires when the pointer crosses into a *child* of this
    // panel, which between two rows is constantly — so clearing unconditionally
    // made the drop indicator blink off and on all the way down the list.
    const leavingTo = e.relatedTarget as Node | null;
    if (leavingTo && e.currentTarget.contains(leavingTo)) return;
    setDragTarget(null);
  }

  async function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    const reorderFrom = e.dataTransfer.getData(SCHEDULE_INDEX_MIME);
    const draggedAsset = readMediaAssetDrag(e);
    const draggedVerse = readBibleVerseDrag(e);
    const draggedScene = readUtilitySceneDrag(e);
    const draggedPlate = readOverlayPlateDrag(e);
    const draggedSong = readSongDrag(e);
    const osFiles = readOsFilesDrag(e);
    const { index: targetIndex, background } = dropTarget(
      e,
      draggedAsset?.kind === "image" || draggedAsset?.kind === "video",
    );
    setDragTarget(null);

    if (reorderFrom !== "") {
      reorder(Number(reorderFrom), targetIndex);
      return;
    }
    if (draggedAsset) {
      const row = items[targetIndex];
      if (background && row?.kind === "song") {
        setSongBackground(row.id, draggedAsset.assetId);
        if (selectedIndex !== targetIndex) previewScheduleItem(targetIndex);
        return;
      }
      addAssetItem(draggedAsset.assetId, draggedAsset.kind, targetIndex);
      return;
    }
    if (draggedVerse) {
      addItem({ kind: "bible", ...draggedVerse }, targetIndex);
      return;
    }
    if (draggedScene !== null) {
      addItem({ kind: "utility", utilitySceneId: draggedScene, title: null }, targetIndex);
      return;
    }
    if (draggedPlate !== null) {
      addItem({ kind: "plate", overlayPlateId: draggedPlate, title: null }, targetIndex);
      return;
    }
    if (draggedSong !== null) {
      addItem({ kind: "song", songId: draggedSong, title: null }, targetIndex);
      return;
    }
    const byKind = new Map<AssetKind, string[]>();
    for (const file of osFiles) byKind.set(file.kind, [...(byKind.get(file.kind) ?? []), file.path]);
    try {
      // `at` is a position in the list as it stood when the drop landed, and
      // `addPaths` awaits in between — so the schedule may have moved on. That
      // is bounded rather than guarded: `addItem` clamps `insertAt` to the
      // list's real bounds, so the worst case is a row landing at the end
      // instead of at the drop point, never a hole or a crash.
      let at = targetIndex;
      for (const [kind, paths] of byKind) {
        await addPaths(paths, kind, at);
        at += paths.length;
      }
    } catch (error) {
      console.error("[schedule] drop failed", error);
      toast.danger(t("schedule.addError"));
    }
  }

  return (
    <>
      {/* Unsaved asks the operator to act, so it stays a badge; saved is just
          a fact, in quiet text. */}
      <PanelHeader
        actions={
          dirty ? (
            <Tooltip content={t("schedule.notSavedHint")}>
              <Badge variant="neutral">{t("schedule.notSaved")}</Badge>
            </Tooltip>
          ) : null
        }
        meta={[dirty ? null : t("schedule.saved")]}
        title={t("schedule.title")}
      />
      {/* The tools in a vertical strip on the list's right, icons only, like
          EasyWorship's (owner, 2026-11-05: vertical «a prueba», then «on the
          right, not the left»): the horizontal bar sat between two lines right
          on top of the resource tabs and read as theirs. Neutral, no colours
          (2026-11-04 redesign, P1). */}
      <div className="flex min-h-0 flex-1">
        <PanelBody
          className="p-1.5"
          onDragLeave={handleDragLeave}
          onDragOver={handleDragOver}
          onDrop={(e) => void handleDrop(e)}
        >
          {items.length === 0 ? (
            <EmptyState description={t("schedule.emptyHint")} icon="layers" title={t("schedule.empty")} />
          ) : (
            /* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions --
               The tab stop is the focused row (`useRovingList`); the arrows and
               Enter bubble from it to this container by design, as in
               `VirtualGrid`/`Tabs` — see
               `.claude/knowledge/jsx-a11y-reads-one-element-so-every-delegated-keyboard-pattern-is-an-error.md`. */
            <ul aria-label={t("schedule.title")} className="flex flex-col gap-0.5" onKeyDown={roving.onKeyDown}>
              {items.map((item, index) => (
                <ScheduleRow
                  active={activeIndex === index}
                  deckStatus={item.kind === "ppt" ? deckStatuses[item.mediaAssetId] : undefined}
                  dragOver={dragTarget?.index === index && !dragTarget.background}
                  backgroundDrop={dragTarget?.index === index && dragTarget.background}
                  index={index}
                  item={item}
                  key={item.id}
                  onClick={() => previewScheduleItem(index)}
                  onDoubleClick={() => {
                    previewScheduleItem(index);
                    void goLive();
                  }}
                  onDragStart={(e) => {
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData(SCHEDULE_INDEX_MIME, String(index));
                    // Same as the saved-programs list: the only drop feedback
                    // here is a horizontal indicator, so the browser's
                    // translucent ghost trailing sideways is pure noise.
                    hideDragGhost(e);
                  }}
                  onRemoveBackground={() => setSongBackground(item.id, null)}
                  onSetBackground={item.kind === "song" ? () => void handleSetBackground(item.id) : undefined}
                  selected={selectedIndex === index}
                  tabIndex={roving.tabIndexFor(index)}
                />
              ))}
              {dragTarget?.index === items.length ? (
                <li aria-hidden className="h-0.5 rounded-full bg-accent" />
              ) : null}
            </ul>
          )}
        </PanelBody>
        <div
          aria-label={t("schedule.title")}
          className="flex shrink-0 flex-col items-center gap-1 border-l border-border p-1.5"
          role="toolbar"
          aria-orientation="vertical"
        >
          <Tooltip content={t("schedule.addAllHint")}>
            <IconButton aria-label={t("schedule.addAll")} onClick={() => void handleAddAll()} size="sm" variant="ghost">
              <Icon name="add" />
            </IconButton>
          </Tooltip>
          <Tooltip content={t("schedule.moveUpHint")}>
            <IconButton
              aria-label={t("schedule.moveUp")}
              disabled={selectedIndex === null || selectedIndex === 0}
              onClick={() => selectedIndex !== null && moveUp(selectedIndex)}
              size="sm"
              variant="ghost"
            >
              <Icon name="arrowUp" />
            </IconButton>
          </Tooltip>
          <Tooltip content={t("schedule.moveDownHint")}>
            <IconButton
              aria-label={t("schedule.moveDown")}
              disabled={selectedIndex === null || selectedIndex === items.length - 1}
              onClick={() => selectedIndex !== null && moveDown(selectedIndex)}
              size="sm"
              variant="ghost"
            >
              <Icon name="arrowDown" />
            </IconButton>
          </Tooltip>
          <Tooltip content={t("schedule.removeHint")}>
            <IconButton
              aria-label={t("schedule.remove")}
              disabled={selectedIndex === null}
              onClick={() => selectedIndex !== null && removeScheduleItem(selectedIndex)}
              size="sm"
              variant="ghost"
            >
              <Icon name="close" />
            </IconButton>
          </Tooltip>
          {/* At the foot, away from the others; destructive, so it asks
              first. A «⋯» holding this one command was a menu of one. */}
          <Tooltip content={t("schedule.clear")}>
            <IconButton
              aria-label={t("schedule.clear")}
              className="mt-auto"
              disabled={items.length === 0}
              onClick={handleClear}
              size="sm"
              variant="ghost"
            >
              <Icon name="remove" />
            </IconButton>
          </Tooltip>
        </div>
      </div>
      <ConfirmModal
        confirmLabel={t("schedule.clearConfirm")}
        danger
        description={t("schedule.clearWarning", {
          name: currentProgramName.trim() ? currentProgramName : t("schedule.title"),
        })}
        onConfirm={clearSchedule}
        onOpenChange={setConfirmClear}
        open={confirmClear}
        title={t("schedule.clearTitle")}
      />
    </>
  );
}
