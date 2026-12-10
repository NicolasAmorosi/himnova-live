import { useToastStore, type ToastAction } from "@renderer/stores/toast.store";
import { t } from "@renderer/lib/i18n/i18n-provider";

/** Facade over the toast store for calling from `lib/actions/*` — plain
 *  functions outside React, not components — the same way `api` wraps `invoke`. */
/** Every toast goes after `TOAST_DURATION_MS` (5 s) unless told otherwise;
 *  one that announces a state can still be retired early (`toast.dismiss`). */
type ToastOpts = { action?: ToastAction; durationMs?: number };

function push(tone: "info" | "success" | "warning" | "danger", message: string, opts?: ToastOpts) {
  return useToastStore.getState().push({ tone, message, action: opts?.action, durationMs: opts?.durationMs });
}

/** How long a failure stays: until the retry lands or the operator closes it
 *  by hand, not 5 seconds. An hour is a timer the store handles honestly
 *  (hover/focus pauses it all the same); infinity would overflow setTimeout. */
const FAILURE_DURATION_MS = 3_600_000;

/**
 * A failure that must not evaporate: says WHY (main's reason, when the error
 * carries one), offers Retry re-running the same operation, and stays until
 * the retry lands — the caller dismisses the returned id on success — or the
 * operator closes it. For saves, whose whole point is that the work is still
 * only in the operator's hands when this appears.
 */
export function failureToast(message: string, error: unknown, retry: () => void): string {
  const reason = error instanceof Error && error.message ? ` ${error.message}` : "";
  return toast.danger(`${message}${reason}`, {
    action: { label: t("common.retry"), onClick: retry },
    durationMs: FAILURE_DURATION_MS,
  });
}

export const toast = {
  info: (message: string, opts?: ToastOpts) => push("info", message, opts),
  success: (message: string, opts?: ToastOpts) => push("success", message, opts),
  warning: (message: string, opts?: ToastOpts) => push("warning", message, opts),
  danger: (message: string, opts?: ToastOpts) => push("danger", message, opts),
  /** Retires a toast the caller is still holding the id of, once whatever it
   *  announced or offered has happened by some other route. */
  dismiss: (id: string) => useToastStore.getState().dismiss(id),
};
