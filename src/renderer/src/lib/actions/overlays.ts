import { api } from "@renderer/lib/api";
import { t } from "@renderer/lib/i18n/i18n-provider";
import { toast } from "@renderer/lib/toast";
import { findPlate, useOverlayStore } from "@renderer/stores/overlay.store";
import { useProjectionStore } from "@renderer/stores/projection.store";
import type { Plate, PlateUpsert } from "@shared/types/overlay";
import { offerLibraryUndo } from "./library-undo";

/**
 * Overlay plates: the list's CRUD.
 *
 * Putting one UP follows the two-stage flow like everything else: a click
 * previews it (`previewPlate`), and `goLive()` is what puts it on the
 * projector (`goLiveWithPlate`). Taking it down is `hidePlate`.
 *
 * Same rule as `lib/actions/utility.ts` for the list: every write re-reads
 * what main answered instead of patching the array.
 */

export function hidePlate(id: number): void {
  useProjectionStore.getState().hidePlate(id);
}

export async function loadPlates(): Promise<void> {
  try {
    useOverlayStore.getState().setPlates(await api.overlays.list());
  } catch (error) {
    console.warn("[overlays] could not load the saved plates", error);
    toast.danger(t("overlays.loadError"));
  }
}

/** Creates or updates a plate and re-dresses it in place if it is up —
 *  `setLivePlate`, so the projector redraws it without playing its entrance
 *  again. */
export async function savePlate(input: PlateUpsert): Promise<Plate | null> {
  try {
    const plate =
      input.id === undefined ? await api.overlays.create(input) : await api.overlays.update({ ...input, id: input.id });
    await loadPlates();
    useProjectionStore.getState().setLivePlate(plate);
    return plate;
  } catch (error) {
    console.warn("[overlays] could not save the plate", error);
    toast.danger(t("overlays.saveError"));
    return null;
  }
}

export async function duplicatePlate(id: number, name: string): Promise<Plate | null> {
  try {
    const plate = await api.overlays.duplicate(id, name);
    await loadPlates();
    return plate;
  } catch (error) {
    console.warn("[overlays] could not duplicate the plate", error);
    toast.danger(t("overlays.saveError"));
    return null;
  }
}

/** Out of the list only: the programs that show it keep it, and one that is up stays up, taken down from its row in
 *  LIVE (owner, 2026-12-22). */
export async function deletePlate(id: number): Promise<boolean> {
  const plate = findPlate(useOverlayStore.getState().plates, id);
  if (!plate) return false;
  try {
    await api.overlays.remove(id);
    await loadPlates();
    offerLibraryUndo(plate.name, async () => {
      await api.overlays.restore(id);
      await loadPlates();
    });
    return true;
  } catch (error) {
    console.warn("[overlays] could not delete the plate", error);
    toast.danger(t("overlays.deleteError"));
    return false;
  }
}

export async function reorderPlates(ids: number[]): Promise<void> {
  try {
    useOverlayStore.getState().setPlates(await api.overlays.reorder(ids));
  } catch (error) {
    console.warn("[overlays] could not reorder the plates", error);
    toast.danger(t("overlays.reorderError"));
    await loadPlates();
  }
}
