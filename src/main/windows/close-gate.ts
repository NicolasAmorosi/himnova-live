import type { CloseDecision } from "@shared/types/window";

/**
 * The pure half of `close-guard.ts`: one guarded window's close, vetoed once and decided by the control
 * window. Nothing here imports `electron`, so it is tested in `tests/main/close-gate.test.ts`; the guard
 * wires `act` to the window, `app.quit()` and the `close-requested` broadcast.
 *
 * The grace timer is the other half of the contract: a renderer that is wedged, crashed, or simply has no
 * listener must never make the app unquittable. By the time it fires, the draft autosave
 * (`program:saveDraft`) has already put the schedule on disk, so what is left to lose is the room's picture: the
 * guard then closes, or asks in a box of main's own (`unanswered`). A page can hang with its question already up, so
 * each request made over that question is asked again, with a grace of its own.
 */
export const GRACE_MS = 4_000;

export class CloseGate {
  /** Cleared to close: the `close` that `resolve` itself triggers passes straight through instead of
   *  asking a second time. */
  cleared = false;

  /**
   * A close that has been vetoed and is waiting on the renderer.
   *
   * `wasQuit` is the part that is easy to get wrong. Vetoing a window's `close` during a quit does not
   * merely delay it — it CANCELS the whole quit, and `will-quit` never runs. So the answer "yes, close"
   * has to resume the quit with `app.quit()` rather than just `win.close()`, or the app lives on with no
   * window: on macOS that looks like a clean exit while the process is still there, and every `will-quit`
   * chore (closing the database, which is what checkpoints the WAL) is silently skipped.
   *
   * `byMain`: main's own box is asking, so the page that did not answer has no say any more.
   */
  private pending: { timer: NodeJS.Timeout | null; wasQuit: boolean; byMain: boolean } | null = null;

  constructor(
    private readonly act: {
      /** Tells the control window the operator wants out. */
      ask(): void;
      /** The grace ran out: the guard closes, or asks in main's own box. */
      unanswered(): void;
      /** Puts the question that is up where the operator sees it. */
      show(): void;
      close(): void;
      quit(): void;
      /** False once the window is destroyed: the grace timer then does nothing. */
      alive(): boolean;
    },
  ) {}

  /** The window's `close`, or a quit (`holdQuitUntilAnswered`): true lets it through, false vetoes it until `resolve`
   *  (or the grace) says. */
  onClose(duringQuit: boolean): boolean {
    if (this.cleared) return true;
    // Already asked and still waiting: swallow the repeat rather than restarting the grace period on
    // every impatient Cmd+Q. A quit asked over a pending X still counts: its «close» must end the app.
    // With the question up (no grace left), asking again shows it: its window may be minimized. The page's is also
    // asked again: hung since it put the question up, it left an app nothing could close (2026-12-24).
    const repeat = this.pending !== null;
    const entry = (this.pending ??= { timer: null, wasQuit: false, byMain: false });
    entry.wasQuit ||= duringQuit;
    if (entry.timer) return false;
    if (repeat) this.act.show();
    if (entry.byMain) return false;
    entry.timer = setTimeout(() => {
      entry.timer = null;
      // Cleared meanwhile (`releaseForUpdate`): that quit is already on its way.
      if (this.act.alive() && !this.cleared) this.act.unanswered();
    }, GRACE_MS);
    this.act.ask();
    return false;
  }

  /** Whether a page's answer still counts: it was asked, and neither the operator nor main's box has taken over since. */
  get asksPage(): boolean {
    return this.pending !== null && !this.pending.byMain;
  }

  /** Main asks in its own box from here on; its answer comes through `resolve`. */
  holdForMain(): void {
    if (this.pending) this.pending.byMain = true;
    this.resolve("hold");
  }

  /**
   * The control window's answer.
   *
   * - `"close"`: go ahead (the operator confirmed, or there was nothing to lose).
   * - `"hold"`: a dialog is on screen — drop the grace timer so the window is never closed out from under
   *   a question the operator is still reading (unless closing is asked again and the page does not answer that
   *   either), but keep the pending close so the answer still knows it came from a quit. Its window is shown only now: a quit with nothing to ask brings nothing back.
   * - `"cancel"`: the operator said no, or the page that was asked is gone. Forget everything, so the next close asks again instead of finding
   *   a stale pending record and staying silent.
   */
  resolve(decision: CloseDecision): void {
    const entry = this.pending;
    if (decision === "hold") {
      if (entry?.timer) {
        clearTimeout(entry.timer);
        entry.timer = null;
      }
      if (entry) this.act.show();
      return;
    }

    if (entry?.timer) clearTimeout(entry.timer);
    this.pending = null;
    if (decision === "cancel") return;

    this.cleared = true;
    if (entry?.wasQuit) this.act.quit();
    else this.act.close();
  }
}
