import { useState, type DragEvent } from "react";
import { useT } from "@renderer/lib/i18n/i18n-provider";
import { Badge, EmptyState, Icon, IconButton, Tooltip } from "@renderer/components/ui";
import { PanelBody, PanelHeader } from "@renderer/components/shared/panel";
import { clearSchedule, removeScheduleItem } from "@renderer/lib/actions/remove-selected";
import { useProgramStore } from "@renderer/stores/program.store";
import { useLibraryStore } from "@renderer/stores/library.store";
import { useDeckStatuses } from "@renderer/lib/hooks/use-deck-statuses";
import { api } from "@renderer/lib/api";
import {
  SCHEDULE_INDEX_MIME,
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
import { goLive } from "@renderer/lib/actions/playback";
import { ScheduleRow } from "./schedule-row";
import type { AssetKind } from "@shared/constants";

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
  const dirty = useProgramStore((s) => s.dirty);
  const neverSaved = useProgramStore((s) => s.currentProgramId === null);
  const refreshLibrary = useLibraryStore((s) => s.refresh);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);

  const deckStatuses = useDeckStatuses(items);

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

  function dropTargetIndex(e: DragEvent<HTMLDivElement>): number {
    const li = (e.target as HTMLElement).closest<HTMLElement>("li[data-index]");
    return li ? Number(li.dataset.index) : items.length;
  }

  function handleDragOver(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    // `dragover` fires continuously while the pointer moves — dozens of times
    // a second — and only a change of target row is worth anything.
    const next = dropTargetIndex(e);
    setDragOverIndex((current) => (current === next ? current : next));
  }

  function handleDragLeave(e: DragEvent<HTMLDivElement>) {
    // `dragleave` also fires when the pointer crosses into a *child* of this
    // panel, which between two rows is constantly — so clearing unconditionally
    // made the drop indicator blink off and on all the way down the list.
    const leavingTo = e.relatedTarget as Node | null;
    if (leavingTo && e.currentTarget.contains(leavingTo)) return;
    setDragOverIndex(null);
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
    const targetIndex = dropTargetIndex(e);
    setDragOverIndex(null);

    if (reorderFrom !== "") {
      reorder(Number(reorderFrom), targetIndex);
      return;
    }
    if (draggedAsset) {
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
        // Nothing to say of a new, empty one: it is on no disk.
        meta={[dirty || neverSaved ? null : t("schedule.saved")]}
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
            <ul className="flex flex-col gap-0.5">
              {items.map((item, index) => (
                <ScheduleRow
                  active={activeIndex === index}
                  deckStatus={item.kind === "ppt" ? deckStatuses[item.mediaAssetId] : undefined}
                  dragOver={dragOverIndex === index}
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
                  selected={selectedIndex === index}
                />
              ))}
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
          {/* At the foot, away from the others. It never asks, «Deshacer» brings everything back (owner, 2026-12-22).
              A «⋯» holding this one command was a menu of one. */}
          <Tooltip className="mt-auto" content={t("schedule.clear")}>
            <IconButton
              aria-label={t("schedule.clear")}
              disabled={items.length === 0}
              onClick={clearSchedule}
              size="sm"
              variant="ghost"
            >
              <Icon name="remove" />
            </IconButton>
          </Tooltip>
        </div>
      </div>
    </>
  );
}
