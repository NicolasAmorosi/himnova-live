import { useLibraryStore } from "@renderer/stores/library.store";
import { survivingAssetId, useProgramStore } from "@renderer/stores/program.store";
import { useProjectionStore } from "@renderer/stores/projection.store";
import { usePreviewStore } from "@renderer/stores/preview.store";
import { findSong, useSongStore } from "@renderer/stores/song.store";
import { useToastStore } from "@renderer/stores/toast.store";
import { useUiStore } from "@renderer/stores/ui.store";
import { inLibrary } from "@renderer/lib/named-list";
import { t } from "@renderer/lib/i18n/i18n-provider";
import { toast } from "@renderer/lib/toast";
import type { BaseContent } from "@shared/types/projection";
import type { ProgramItemDTO } from "@shared/types/program";
import { api } from "@renderer/lib/api";
import { removeAsset } from "./remove-asset";
import { previewScheduleItem, previewTookItself } from "./preview";
import { newProgram } from "./programs";
import { deleteSong, songView } from "./songs";

/** Whether `base` is what `item` puts on the projector. A plate never is: it
 *  goes up over the content and never claims the rail. */
function showsItem(base: BaseContent | null, item: ProgramItemDTO): boolean {
  switch (item.kind) {
    case "ppt":
      return base?.kind === "deck" && survivingAssetId(base.assetId) === item.mediaAssetId;
    case "media":
      return (base?.kind === "video" || base?.kind === "image") && survivingAssetId(base.assetId) === item.mediaAssetId;
    case "bible":
      return base?.kind === "bible" && base.text === item.text && base.reference === item.reference;
    case "utility":
      return base?.kind === "utility" && base.sceneId === item.utilitySceneId;
    case "song":
      return base?.kind === "song" && base.songId === item.songId;
    case "plate":
      return false;
  }
}

type ScheduleUndo = { id: string; message: string; undo: () => void; earlier: ScheduleUndo | null };
let offered: ScheduleUndo | null = null;

/** The one on screen, to read before changing the schedule. */
function standingUndo(): ScheduleUndo | null {
  return useToastStore.getState().toasts.some((item) => item.id === offered?.id && !item.exiting) ? offered : null;
}

/**
 * A toast whose «Deshacer» puts the schedule back, alive only while nothing
 * else has changed it: after «Nuevo programa», opening another one or any
 * other edit — another removal included —, «Deshacer» would put the rows into
 * a different list, so that edit takes the toast down with it (owner,
 * 2026-11-06: a stale one still offered «Deshacer» and did nothing).
 *
 * `earlier` is the offer this removal took down. Undone, the schedule is again
 * the one it was made for, so it comes back: Backspace pressed four times
 * believing a text field has focus takes four rows, and only the last could be
 * recovered (2026-12-25).
 */
function offerScheduleUndo(message: string, undo: () => void, earlier: ScheduleUndo | null): void {
  const after = useProgramStore.getState().items;
  const id = toast.info(message, {
    action: {
      undo: true,
      label: t("common.undo"),
      onClick: () => {
        if (useProgramStore.getState().items !== after) return;
        undo();
        if (earlier) offerScheduleUndo(earlier.message, earlier.undo, earlier.earlier);
      },
    },
  });
  offered = { id, message, undo, earlier };
  const stop = useProgramStore.subscribe((state) => {
    if (state.items === after) return;
    stop();
    toast.dismiss(id);
  });
}

/** Takes a row out of the order of service and offers it back for a few
 *  seconds (owner, 2026-11-05): Backspace is the key pressed believing a text
 *  field has focus, and it used to remove the row for good. The row comes back
 *  where it was, chosen again — and on air again if it still is: not when
 *  another row went live meanwhile, nor after «Sacar del aire», where a rail
 *  put back would claim a projector that shows something else. Chosen, it
 *  leaves the row that takes its place chosen, or the last one (owner,
 *  2026-12-22): removing two took the mouse in between. */
export function removeScheduleItem(index: number): void {
  const program = useProgramStore.getState();
  const item = program.items[index];
  if (!item) return;
  const wasActive = program.activeIndex === index;
  const wasDirty = program.dirty;
  const earlier = standingUndo();
  program.removeAt(index);
  const left = useProgramStore.getState().items.length;
  if (program.selectedIndex === index && left > 0) previewScheduleItem(Math.min(index, left - 1));
  offerScheduleUndo(t("schedule.removed"), () => {
    const store = useProgramStore.getState();
    const onAir = wasActive && store.activeIndex === null && showsItem(useProjectionStore.getState().base, item);
    store.addItem(item, index);
    // Back as it was saved: a newer edit would have taken this offer down.
    if (!wasDirty) useProgramStore.setState({ dirty: false });
    // Chosen the way a click chooses it, so whatever the operator picked
    // since — a library file in PREVIEW — is let go, not left selected too.
    previewScheduleItem(index);
    if (onAir) store.setActive(index);
  }, earlier);
}

/**
 * «Vaciar»: a NEW, unsaved program (owner, 2026-11-06). Emptying a saved one
 * in place left it the open program, so the next «Guardar» silently wrote
 * the new schedule over it. Offered back like a removed row: the program,
 * its rows, whether it had changes, and the rail if its row is still what the
 * projector shows. Unsaved work goes and comes back the same way, asked by
 * nobody (owner, 2026-12-22).
 */
export function clearSchedule(): void {
  const before = useProgramStore.getState();
  const earlier = standingUndo();
  newProgram();
  offerScheduleUndo(t("schedule.cleared"), () => {
    const live = before.activeIndex === null ? undefined : before.items[before.activeIndex];
    useProgramStore.setState({
      currentProgramId: before.currentProgramId,
      currentProgramName: before.currentProgramName,
      currentProgramNotes: before.currentProgramNotes,
      items: before.items,
      dirty: before.dirty,
      selectedIndex: null,
      activeIndex: live && showsItem(useProjectionStore.getState().base, live) ? before.activeIndex : null,
    });
    // Main follows the open program too: history and the decks' pins.
    if (before.currentProgramId !== null) void api.programs.load(before.currentProgramId).catch(() => undefined);
  }, earlier);
}

/** Delete/Backspace target, same priority as the legacy app: a library
 *  selection wins over a playlist selection, then a song chosen in its tab. Nothing in a linked folder's
 *  view, where «Quitar» is hidden: its files are the computer's. */
export function removeSelected(): void {
  const library = useLibraryStore.getState();
  if (library.selectedId !== null) {
    if (library.activeView[library.activeTab] === "recent") void removeAsset(library.selectedId);
    return;
  }
  const program = useProgramStore.getState();
  // Not the row PREVIEW took on its own after GO LIVE: a key pressed believing a text field had focus deleted the next
  // part of the service (owner, 2026-11-22, RV-5). Its button and its menu still remove it.
  if (program.selectedIndex !== null) {
    if (!previewTookItself()) removeScheduleItem(program.selectedIndex);
    return;
  }
  // The Songs tab's, while it is the one open: in PREVIEW the song stays chosen under Bible or Media, and the key took
  // it out of a library nobody was looking at. Its ✕ hides in a folder's view as well: a folder's song is its file.
  if (!useUiStore.getState().songsOpen) return;
  const target = usePreviewStore.getState().target;
  const song = target?.kind === "song" ? findSong(inLibrary(useSongStore.getState().songs), target.songId) : null;
  if (song?.sourceFolder === null && songView() === "library") void deleteSong(song.id);
}
