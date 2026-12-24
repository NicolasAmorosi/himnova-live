import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useT } from "@renderer/lib/i18n/i18n-provider";
import { cn, UNDO_SHORTCUT } from "@renderer/lib/utils";
import { isTextEntry } from "@renderer/lib/hooks/use-global-shortcuts";
import { toast } from "@renderer/lib/toast";
import { useToastStore, type ToastItem, type ToastTone } from "@renderer/stores/toast.store";
import { Button } from "./button";
import { Icon } from "./icon";
import { IconButton } from "./icon-button";

const toneClassName: Record<ToastTone, string> = {
  info: "border-border-light bg-card text-foreground",
  success: "border-success/40 bg-card text-foreground",
  warning: "border-warning/40 bg-card text-foreground",
  danger: "border-danger/40 bg-card text-foreground",
};
const toneIcon: Record<ToastTone, "check" | "alert" | "info"> = {
  // A neutral message is not a warning: «!» on «Se quitó del programa» read as one.
  info: "info",
  success: "check",
  warning: "alert",
  danger: "alert",
};
/** The bar that empties as the toast's time runs out: its tone's fill. */
const toneBarClassName: Record<ToastTone, string> = {
  info: "bg-accent",
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-danger",
};
const toneIconClassName: Record<ToastTone, string> = {
  info: "text-accent-ink",
  success: "text-success-ink",
  warning: "text-warning-ink",
  danger: "text-danger-ink",
};

/** The names a message quotes: «…» in Spanish and Italian, “…” in English and Portuguese. A name may quote something
 *  itself, and the mark after it stays with it: a full stop alone began the next line. */
const QUOTED = /((?:«(?:[^«»]|«[^«»]*»)+»|“(?:[^“”]|“[^“”]*”)+”)[.,:;]?)/;

function Toast({
  item,
  onDismiss,
  onPause,
  onResume,
}: {
  item: ToastItem;
  onDismiss: () => void;
  onPause: () => void;
  onResume: () => void;
}) {
  const t = useT();
  // The pointer and the focus each hold the count; it runs again only when
  // neither is on the toast — hovering, tabbing to «Deshacer» and then moving
  // the mouse away must not let it vanish under the keyboard's focus.
  const holds = useRef({ pointer: false, focus: false });
  const hold = (which: "pointer" | "focus", on: boolean) => {
    const was = holds.current.pointer || holds.current.focus;
    holds.current[which] = on;
    const is = holds.current.pointer || holds.current.focus;
    if (is && !was) onPause();
    else if (!is && was) onResume();
  };
  // Cut at three lines until it is read, whole from then on: cutting it again
  // when the pointer left dropped the toasts above from under it.
  const [whole, setWhole] = useState(false);
  return (
    // The pointer or the focus on it holds the count (and its bar): reading it,
    // or reaching for «Deshacer», never races the clock.
    <div
      className={cn(
        "relative flex items-start gap-2 overflow-hidden rounded-md border p-3 text-sm shadow-overlay",
        toneClassName[item.tone],
        // A dismissed toast keeps its box while it fades, but stops taking
        // clicks: its action button is on its way out and pressing it would
        // fire whatever it offered a second time.
        item.exiting ? "wa-toast-exit pointer-events-none" : "wa-toast-enter pointer-events-auto",
      )}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) hold("focus", false);
      }}
      onFocus={(e) => {
        hold("focus", true);
        if (e.target.matches(":focus-visible")) setWhole(true);
      }}
      onMouseEnter={() => hold("pointer", true)}
      onMouseLeave={() => hold("pointer", false)}
      role="status"
    >
      <Icon className={cn("mt-0.5", toneIconClassName[item.tone])} name={toneIcon[item.tone]} />
      {/* Selectable for the same reason as `LoadingState`'s hint: some
          messages carry a name or a count the operator needs to repeat over
          the phone. `anywhere`: a file name or a path has no space to break
          at, and it ran out of the box (owner, 2026-11-05).
          Three lines at most (2026-12-23, the owner saw them grow: a long text
          made a box of up to nine), a quoted name on one of them so it never pushes out what
          happened. The pointer on the text or the keyboard's focus show it
          whole; the full text is always in the DOM. */}
      <p
        className={cn("min-w-0 flex-1 select-text [overflow-wrap:anywhere]", !whole && "line-clamp-3")}
        // Not on entering: a toast born under a still pointer, usual after deleting in Resources, would open by itself.
        onMouseMove={() => setWhole(true)}
      >
        {item.message.split(QUOTED).map((part, i) =>
          i % 2 === 0 ? (
            part
          ) : (
            // Still a block of its own when whole: run into the text, the box
            // could end up shorter than it was cut, away from the pointer.
            <span className={cn("inline-block max-w-full align-bottom", !whole && "truncate")} key={i}>
              {part}
            </span>
          ),
        )}
      </p>
      {/* On the message's line, before the ✕: «Deshacer» on a line of its own
          made a two-line toast of a one-line message (2026-11-05 review).
          Both on the LAST line: the box grows upwards when the text is read
          whole, and only its bottom edge stays put under the pointer. */}
      {item.action ? (
        <Button
          className="shrink-0 self-end"
          onClick={() => {
            item.action!.onClick();
            onDismiss();
          }}
          title={item.action.undo && UNDO_SHORTCUT}
          variant="link"
        >
          {item.action.label}
        </Button>
      ) : null}
      <IconButton aria-label={t("common.dismiss")} className="-my-0.5 self-end" onClick={onDismiss} size="xs" variant="ghost">
        <Icon name="close" />
      </IconButton>
      {/* Every toast goes after its time (owner, 2026-11-05), and this says
          how much is left: a 2 px bar along the bottom edge that empties, in
          the toast's colour, held while the count is. */}
      <span
        aria-hidden
        className={cn("wa-toast-countdown absolute inset-x-0 bottom-0 h-0.5 origin-left opacity-80", toneBarClassName[item.tone])}
        style={{ animationDuration: `${item.durationMs}ms`, animationPlayState: item.paused ? "paused" : "running" }}
      />
    </div>
  );
}

/**
 * Mounted once in `App.tsx`. `--z-toast` is the top of the stacking scale so a
 * toast fired from inside a modal is still visible. Bottom left, just above
 * the Resources panel's footer (owner, 2026-11-05): bottom centre covered
 * PREVIEW's thumbnails. `bottom-14` clears that footer's one row (49 px), whose
 * buttons — «Importar» right after an import — stay pressable. `w-1/3`: never
 * wider than its column (`AppShell`), or in a small window it reached PREVIEW's.
 * `min-w-80` only counts in a zoomed-in window, where a third left the text 54 px.
 *
 * Portaled to `document.body`, like the modals and for the same reason: a
 * modal marks `#root` `inert` (see `shared/modal/modal-stack.ts`), and a toast
 * rendered inside it would still be readable but its action, "Undo", would
 * silently stop being clickable.
 *
 * The container is always mounted, empty or not: a screen reader generally
 * does not announce content inserted into a live region that was created in
 * the same tick, so a host that appears together with its first toast
 * announces nothing at all.
 */
export function ToastHost() {
  const toasts = useToastStore((s) => s.toasts);
  const dismiss = useToastStore((s) => s.dismiss);
  const pause = useToastStore((s) => s.pause);
  const resume = useToastStore((s) => s.resume);

  // ⌘Z / Ctrl+Z is the «Deshacer» on screen (owner, 2026-12-22); in a text field it still undoes the typing.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey || e.repeat || e.key.toLowerCase() !== "z") return;
      if (e.target instanceof HTMLElement && isTextEntry(e.target)) return;
      if (toast.undoLast()) e.preventDefault();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return createPortal(
    <div
      aria-live="polite"
      className="pointer-events-none fixed bottom-14 left-0 z-[var(--z-toast)] flex w-1/3 max-w-sm min-w-80 flex-col gap-2 px-2"
    >
      {toasts.map((item) => (
        <Toast
          item={item}
          key={item.id}
          onDismiss={() => dismiss(item.id)}
          onPause={() => pause(item.id)}
          onResume={() => resume(item.id)}
        />
      ))}
    </div>,
    document.body,
  );
}
