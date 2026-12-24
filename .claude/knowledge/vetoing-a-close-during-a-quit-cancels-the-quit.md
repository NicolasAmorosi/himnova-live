## Vetoing a window's `close` during a quit cancels the whole quit — `will-quit` never comes, and `win.close()` does not bring it back
**Area:** build, data
**Trigger:** touching `app.on("will-quit")`/`app.on("before-quit")` in `src/main/index.ts`, anything in `src/main/windows/close-guard.ts` or `close-gate.ts`, or any cleanup that is supposed to run "on exit"; also before writing a CDP/automated test that closes the control window.

- **Claim:** `event.preventDefault()` inside `win.on("close")` does not *postpone* a quit, it
  **aborts** it. Electron stops the sequence there: no further windows are closed, `will-quit`
  never fires, and the app stays alive. Releasing the window afterwards with `win.close()` closes
  only that window — on macOS the app then lives on with no window at all, which looks exactly like
  a clean exit from the outside. To actually finish what the operator asked for, the answer has to
  call **`app.quit()` again**; `close-gate.ts` captures the intent in the pending close's `wasQuit` for
  precisely that reason.

- **What this cost, measured on 2026-09-14.** `closeDatabase()` was wired to `will-quit` (to
  checkpoint the WAL, `M27`). ⌘Q → guard vetoes → operator confirms → the app exits and everything
  looks right — but `worship.db-wal` (20 632 B) and `worship.db-shm` were still on disk afterwards,
  and a `console.log` at the top of the `will-quit` handler **never printed**. The database was
  never closed. The compounding bug was mine: the "I'm asking the operator" message cleared the
  same global `quitRequested` flag the later confirmation needed, so `allowClose` took the
  `win.close()` branch. After the fix, a clean exit **deletes** `-wal` and `-shm`, which is the
  observable signature of a real `sqlite.close()` on the last connection — that file pair
  surviving a quit is the fastest way to tell this regressed.

- **`window.close()` from the renderer does not fire the cancellable `close` event at all.** It
  tears the window down directly. Three attempts to exercise the guard through
  `Runtime.evaluate("window.close()")` over CDP all "passed straight through", and a `console.log`
  as the first statement of the `close` handler proved the handler simply never ran. Nothing in
  this app calls `window.close()`, so it is not a hole in the guard — but it **cannot be used to
  test one**. Drive the real path instead: `osascript -e 'tell application "System Events" to
  keystroke "q" using command down'` after making the app frontmost (`set frontmost of (first
  process whose name is "Electron") to true`). The same tool reads the menu back, which is how
  "Ventana has no Cerrar" (the Window menu has no Close item) was verified: `get name of menu items of menu 1 of menu bar item
  "Ventana" of menu bar 1` → `Minimizar, Zoom, missing value, Traer todo al frente`.

- **Consequence.** Quit-time cleanup belongs in `will-quit`, never `before-quit`, now that a close
  can be vetoed: `before-quit` fires while the operator is still reading the dialog and is free to
  answer "Cancel", so closing the database there would leave a perfectly alive app with no
  database. And whoever releases a vetoed close must resume the quit rather than close the window.
  Both halves are synchronous-only, for the reason in
  [nothing-asynchronous-survives-before-quit.md](nothing-asynchronous-survives-before-quit.md).

### Vetoing the control window's `close` was also too LATE (added 2026-10-14)

- **Believed:** vetoing the control window's `close` holds the quit until the operator answers.
  **True for the control window only.** By the time Electron delivers that `close`, it has already
  closed the projection window, which has no guard. Measured in the 2026-10-14 two-screen rehearsal:
  ⌘Q with an unsaved change, the dialog appeared, «Cancel» was clicked, and the app stayed alive
  with the toast «The projector window closed». The congregation's screen had gone dark behind
  a question whose answer was "don't". `shutdownSlides()` in `before-quit` had also already run,
  aborting the conversion in flight and the prewarm batch.
- **Fix:** `holdQuitUntilAnswered(event)` (`windows/close-guard.ts`), called first in `before-quit`.
  It `preventDefault()`s the quit itself while the control window is not cleared, then asks through the
  existing guard (with `win.close()` until 2026-12-23, see below). No window closes and no shutdown chore runs until the
  answer. "close" resumes with `app.quit()`; the second `before-quit` finds the window cleared and
  proceeds.
- **The renderer asks for two reasons now:** unsaved work, or something on air (an open projector
  with content, plates, BLACK or LOGO).
- **The gap this left (a page that dies with its question up) is closed since 2026-12-23**, see the last section.

### On the Mac the answer can land INSIDE `win.close()`, and that quit is lost (added and fixed 2026-12-23)

- **Believed:** `holdQuitUntilAnswered` returns first and the control window answers later. **Not always:** on macOS
  `win.close()` runs the event loop before it returns, so «close» can arrive there and call `app.quit()` inside the first
  `before-quit`. The first quit then returns «prevented» and overwrites the second one's state: every window closes,
  `window-all-closed` fires instead of `will-quit`, and the app lives on with no window.
- **Measured:** 5 of 459 quits on a loaded M3, on 2.16.0 too. The trace of a lost one: `> app.quit`, `> win.close`,
  `> app.quit`, `< app.quit`, `< win.close`, `before-quit prevented=true`.
- **Fix:** `holdQuitUntilAnswered` asks the gate itself (`gate.onClose(true)`) and never calls `win.close()`, whose only
  use there was to reach the guard's own `close` listener. The global `quitRequested` went with it: a second quit with
  the question up left it set, so after a «Cancel» the next X quit the app. `setImmediate(() => win.close())` also
  passed, but it kept the flag, alive for one more tick.
- **Tested on the Mac only:** with a dead page, `close()` took ~100 ms before it returned, and that quit is that much
  shorter now. Answer forced at the first possible moment: 5 of 5 quits lost before, 0 of 10 after. 100 plain quits, none lost. The
  permanent test is `tests/main/close-guard.test.ts`. Windows and Linux: not run yet.
- **How to reproduce it every time:** answer «close» (the `window:closeDecision` handler) right after the first real
  `BrowserWindow.prototype.close`, before it returns to its caller. Counting plain quits proves nothing at one loss in 90.
- **Same symptom, another cause, fixed the same day:** X on the Mac (the question comes up), then ⌘Q, then «Close
  anyway» left the app with no window every time (31 of 31). The pending close kept the X's `wasQuit: false`; a quit asked
  over it now marks it (`CloseGate.onClose`), and «Cancel» forgets both. 10 of 10 end now; test in `close-gate.test.ts`.
- **How to tell it apart:** a process that takes over 10 s to die on a loaded Mac did fire `will-quit`; this one did not.

### The question belongs to a page and to a window: either can go, or be out of sight (added and fixed 2026-12-23)

- **The page dies or reloads with the question up:** `hold` had stopped the grace and the pending close swallowed every
  later one, so ⌘Q and the X did nothing for good. Accepted on 2026-10-14, when a dead page stayed dead; since A30 it
  comes back by itself and the app goes on in use. Dead after the request and before the answer, the grace closed
  everything in ~4.3 s, projector included. **Fix:** `render-process-gone` and `did-navigate` (Electron emits it for
  `reload()` too, not for in-page navigations) count as «cancel» for what that page was asked (`pageGone`).
- **Cancelling alone opens another hole:** the operator presses ⌘Q again while the page comes back, `close-requested`
  goes to nobody and the grace closes everything (measured: ⌘Q 150 ms after a crash, gone in 4.3 s, on air). So the guard
  knows which page listens (`pageListens`, from its first `window:keepLiveCopy`, sent once its effects are on;
  `did-finish-load` does not wait for them), and with the projector or the stage up and nobody listening main asks in its own box.
- **`isCrashed()` is true before `render-process-gone` arrives.** A quit in between raised main's box, then the event
  cancelled the pending quit under it, and «Close anyway» left the Mac app with no window. Asking in main's box forgets
  the page first.
- **The control window minimized or hidden:** the question opened inside it and the app seemed not to close. The gate now
  shows its window (`act.show`, `bringBack` in `windows/sheet.ts`) on «hold» and on every request while the question is
  up, never before: a quit with nothing to ask must not flash a window.
- **Only `restore()`/`show()`, on purpose.** Measured on macOS with another app in front: the restored or shown window came
  above that app's, under the full-screen projector; adding `focus()` or `moveTop()` did not raise a window that was
  merely covered, and a restored one ended up behind again. A control window covered by another app's stays
  covered. `isVisible()` says true for it, and `app.hide()` does nothing while the projector is in full screen.
- **A page that hangs** (alive, not answering) with something on air was closed by the grace, unasked: changed the next
  day, see the last section.
- **Tests:** `close-gate.test.ts`, `close-guard.test.ts`, and `control-recovery.spec.ts` «a quit asked with the control
  window minimized…». Run on macOS only. Linux over XWayland restored a
  minimized window through this same path (2026-11-18, the error box note); Windows and native Wayland are unverified.

### A page that hangs is asked again, and answers late (added and fixed 2026-12-24)

- **Hung with its question up:** `hold` had stopped the grace, so ⌘Q, the X and a SIGTERM did nothing for good. Each
  request over the page's question now asks the page again with a grace of its own: alive, it says «hold» within
  milliseconds and leaves its question as it is; hung, the grace runs out as on a first request.
- **Hung with the room on:** a ⌘Q turned the projector off at 4.7 s, unasked. The grace's end (`act.unanswered`) now
  closes only with nothing up; with the projector, the stage or the NDI output up main asks in the dead page's box.
- **`close-requested` waits in a hung page's queue, so it answers late, not never.** Come back to life with main's box
  up, or after its «Cancel», the page with nothing at risk says «close», and `resolve("close")` with nothing pending
  used to close the window all the same; with something live it put up a second question. So an answer counts only
  while the page is the one asked (`CloseGate.asksPage`, `closeAsked`), `window:closeDecision` says whether it did, and
  the page puts up its question only then, or takes down the one it had. The row on air's mark (`forgetLiveRow`) is
  cleared only by an answer that counts.
- **With the projector closed the NDI output goes on**, and the page's `presentationOpen` did not know: ⌘Q cut OBS off
  in 0.17 s. What is live now counts with NDI `sending` too (`onAirThrough`). Sound does not: with the projector closed
  the engine pauses its tracks and there is no window to play the rest. Main reads `ndiSending()`, not the status
  alone: a status outlives the output stopped with its window.
- **Measured on macOS,** the page in a real infinite loop or stopped (SIGSTOP): main's box at 4002 to 4022 ms, for ⌘Q
  (`app.quit()`), the X (`win.close()`) and SIGTERM; with nothing up the app ends at ~5 s. The sheet opens over a hung
  page and main keeps serving. Windows and Linux: not run.
- **Cancelled with the page still hung, the next request waits the 4 s again** before the box: main cannot tell a hung
  page from a slow one any sooner.

**Last updated:** 2026-12-24
