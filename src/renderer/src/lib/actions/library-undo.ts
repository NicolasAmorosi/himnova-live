import { t } from "@renderer/lib/i18n/i18n-provider";
import { toast } from "@renderer/lib/toast";

/** «Deshacer» on something already done: `putBack` is the whole of the undo. */
export function offerUndo(message: string, putBack: () => Promise<void>): void {
  toast.info(message, {
    action: {
      undo: true,
      label: t("common.undo"),
      onClick: () =>
        void putBack().catch((error: unknown) => {
          console.warn("[library] could not put it back", error);
          toast.danger(t("library.undoError"));
        }),
    },
  });
}

/**
 * What removing anything from the library ends in, a file, a song, a time scene or a plate alike: it is done, never
 * asked first, and the toast puts it back (owner, 2026-12-22). A real undo, main only marked the row: nothing that
 * points at it moved, so there is nothing to repair either.
 */
export function offerLibraryUndo(name: string, putBack: () => Promise<void>): void {
  offerUndo(t("library.removeUndo", { name }), putBack);
}
