import { useT } from "@renderer/lib/i18n/i18n-provider";
import { useProjectionStore } from "@renderer/stores/projection.store";

/** What keeps every plate off the screen, in words; `null` with the stage uncovered. */
export function usePlateCover(): string | null {
  const t = useT();
  const overlay = useProjectionStore((s) => s.overlay);
  const empty = useProjectionStore((s) => s.base === null);
  if (overlay !== "none") return t(`status.${overlay}`);
  return empty ? t("overlays.coveredByNothing") : null;
}
