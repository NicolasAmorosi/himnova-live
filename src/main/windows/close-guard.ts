import { app, BrowserWindow, type Event, type WebContents } from "electron";
import { mt } from "../i18n";
import { broadcast } from "../services/broadcast";
import { projectionState } from "../services/projection-state";
import { bringBack, showSheet } from "./sheet";
import { stageShown } from "./stage-window";
import type { CloseDecision } from "@shared/types/window";
import { CloseGate } from "./close-gate";

/**
 * Closing the control window is the control window's decision, not main's.
 *
 * The schedule being edited lives in the renderer, and `CLAUDE.md` is explicit
 * that main does not get a second, inferred copy of what the control window
 * knows. So main never asks itself "is there unsaved work?" — it vetoes the
 * close once, tells the control window the operator wants out, and waits to be
 * told what to do. Only the renderer can put the question to the operator, in
 * the app's own language, next to a Save button that actually works. The rules
 * — the veto, the answers and the grace timer — are `CloseGate`'s.
 */
const gates = new WeakMap<WebContents, CloseGate>();

/** The pages that take `close-requested`: one still starting does not yet, and one that died or reloaded no longer. */
const listening = new WeakSet<WebContents>();

/** The control window, the only one whose close asks the operator. */
let guarded: BrowserWindow | null = null;

/**
 * Called from `before-quit`. It holds the WHOLE quit until the control window
 * answers, instead of letting Electron start closing windows and vetoing only
 * the control window's `close`.
 *
 * That veto came too late. By the time the control window got its `close`,
 * Electron had already closed the projection window, which has no guard. So an
 * operator who hit ⌘Q by accident and answered «Cancel» kept the app and lost
 * the projector, in front of the congregation (measured in the 2026-10-14
 * rehearsal). Preventing `before-quit` itself means no window closes and none of
 * the quit's shutdown chores run until the answer is "close", and that answer
 * resumes the quit with `app.quit()`.
 *
 * It asks the gate and never calls `win.close()`: on the Mac that runs the event loop before it returns, and an answer
 * landing there quit INSIDE this quit, which then took it back (no window left, and the app still up; 2026-12-23).
 *
 * Returns true when the quit is being held. The caller must then skip its
 * shutdown work.
 */
export function holdQuitUntilAnswered(event: Event): boolean {
  const gate = guarded && !guarded.isDestroyed() ? gates.get(guarded.webContents) : undefined;
  if (!gate || gate.cleared) return false;
  event.preventDefault();
  gate.onClose(true);
  return true;
}

/**
 * Lets the updater's own quit through without asking. The control window has
 * already put the question (`installUpdate` in the renderer), and the installer
 * just launched kills the app within seconds whatever the answer: a second
 * question would offer a «Cancel» that cancels nothing, with the projector on.
 */
export function releaseForUpdate(): void {
  const gate = guarded && !guarded.isDestroyed() ? gates.get(guarded.webContents) : undefined;
  if (gate) gate.cleared = true;
}

export function installCloseGuard(win: BrowserWindow): void {
  guarded = win;
  const gate = new CloseGate({
    ask: () => {
      if (win.webContents.isCrashed() || (!listening.has(win.webContents) && roomOn())) {
        // A page is dead before `render-process-gone` says so: that must not take back what main is asking.
        listening.delete(win.webContents);
        askWithoutPage(win, gate);
      } else broadcast("close-requested", undefined);
    },
    show: () => bringBack(win),
    close: () => win.close(),
    quit: () => app.quit(),
    alive: () => !win.isDestroyed(),
  });
  gates.set(win.webContents, gate);
  win.on("close", (event) => {
    if (!gate.onClose(false)) event.preventDefault();
  });
  // The page that was asked took the question with it: kept waiting, the app could never be closed again, and with the
  // grace still running everything went off with nobody asked (2026-12-23). A box of main's own stays: it was not asked.
  const pageGone = (): void => {
    if (listening.delete(win.webContents)) gate.resolve("cancel");
  };
  win.webContents.on("render-process-gone", pageGone);
  win.webContents.on("did-navigate", pageGone);
}

/** The control page's effects are on (`window:keepLiveCopy`, the last thing its start does): from here it can ask. */
export function pageListens(page: WebContents): void {
  listening.add(page);
}

/** The projector or the stage is up: closing turns something off. */
function roomOn(): boolean {
  return projectionState.getWindow() !== null || stageShown().shown;
}

/**
 * A dead control page (or one still starting) cannot ask, and the grace then closed everything after 4 s without a
 * word: one click of the X turned the projector, the stage and the sound off (owner's hand test, 2026-11-16). Main does
 * not know what is live (`CLAUDE.md`), so it asks whenever the projector or the stage is up, in a box on the dead window
 * that never stops main (`showSheet`). With neither there is nothing to lose: the draft is already on disk.
 */
function askWithoutPage(win: BrowserWindow, gate: CloseGate): void {
  if (!roomOn()) return void setImmediate(() => gate.resolve("close"));
  gate.resolve("hold");
  void showSheet(win, {
    type: "warning",
    title: mt("dialogs.closeDeadTitle"),
    message: mt("dialogs.closeDeadTitle"),
    detail: mt("dialogs.closeDeadDetail"),
    buttons: [mt("dialogs.closeAnyway"), mt("dialogs.cancel")],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  }).then((answer) => gate.resolve(answer?.response === 0 ? "close" : "cancel"));
}

/** The control window's answer (`CloseGate.resolve`). A window with no guard just closes on "close". */
export function resolveClose(win: BrowserWindow, decision: CloseDecision): void {
  const gate = gates.get(win.webContents);
  if (gate) gate.resolve(decision);
  else if (decision === "close") win.close();
}
