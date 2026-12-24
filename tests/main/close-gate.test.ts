import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { CloseGate, GRACE_MS } from "../../src/main/windows/close-gate";

let done: string[];
/** Times the question's window was brought to the operator. */
let shown: number;
let gate: CloseGate;
beforeEach(() => {
  vi.useFakeTimers();
  done = [];
  shown = 0;
  gate = new CloseGate({
    ask: () => void done.push("ask"),
    // The guard's answer with nothing up; with the room on it asks itself (`close-guard.test.ts`).
    unanswered: () => gate.resolve("close"),
    show: () => void shown++,
    close: () => void done.push("close"),
    quit: () => void done.push("quit"),
    alive: () => true,
  });
});
afterEach(() => vi.useRealTimers());

test("a close nobody answers goes through after the grace: a hung renderer never makes the app unclosable", () => {
  // Fails if the first close is not vetoed to ask, or a repeat asks again.
  expect([gate.onClose(false), gate.onClose(false)]).toEqual([false, false]);
  expect(done).toEqual(["ask"]);
  // Fails if there is no grace timer, or it is longer than GRACE_MS.
  vi.advanceTimersByTime(GRACE_MS - 1);
  expect(done).toEqual(["ask"]);
  vi.advanceTimersByTime(1);
  expect(done).toEqual(["ask", "close"]);
  // Fails if the close it triggers is vetoed again.
  expect(gate.onClose(false)).toBe(true);
});

test("a quit nobody answers ends the app after the grace, even one asked over a pending X", () => {
  gate.onClose(false);
  expect(gate.onClose(true)).toBe(false);
  vi.advanceTimersByTime(GRACE_MS);
  // Fails if the grace only closes the window: on the Mac the app lived on with none.
  expect(done).toEqual(["ask", "quit"]);
});

test("the question's window is shown when it comes up and each time closing is asked again, never before", () => {
  gate.onClose(true);
  gate.onClose(false);
  // Fails if a close still unanswered shows it: with nothing at risk a minimized window would flash and close.
  expect(shown).toBe(0);
  gate.resolve("hold");
  expect(shown).toBe(1);
  // Fails if a repeat is swallowed with the question in a window nobody sees. At once: a page that hung answers nothing.
  gate.onClose(true);
  expect(shown).toBe(2);
  gate.resolve("hold");
  gate.onClose(false);
  expect(shown).toBe(4);
  gate.resolve("cancel");
  gate.resolve("hold");
  // Fails if a stray «hold», with nothing asked, brings the window up.
  expect(shown).toBe(4);
});

test("a question on screen stops the grace, and its «close» resumes the quit it came from", () => {
  gate.onClose(true);
  gate.resolve("hold");
  // Fails if «hold» leaves the timer running: the window would close under the operator's question.
  vi.advanceTimersByTime(GRACE_MS * 3);
  expect(done).toEqual(["ask"]);
  gate.resolve("close");
  // Fails if the quit is forgotten: the app would live on with no window and skip `will-quit`.
  expect(done).toEqual(["ask", "quit"]);
});

test("«cancel» forgets the close, so the next one asks again", () => {
  gate.onClose(false);
  gate.resolve("cancel");
  vi.advanceTimersByTime(GRACE_MS * 3);
  // Fails if the cancelled close still goes through, or a stale pending close silences the next one.
  expect(gate.onClose(false)).toBe(false);
  expect(done).toEqual(["ask", "ask"]);
});

test("a quit asked while the question is up is what its «close» does, whichever came first; «cancel» forgets both", () => {
  gate.onClose(false);
  gate.resolve("hold");
  expect(gate.onClose(true)).toBe(false);
  gate.resolve("cancel");
  // Fails if the cancelled quit colours the next X.
  gate.onClose(false);
  gate.resolve("close");
  expect(done).toEqual(["ask", "ask", "ask", "close"]);

  // X then ⌘Q, and ⌘Q then X. Fails if the pending close stays the X's: on the Mac the app lived on with no window.
  for (const [first, second] of [[false, true], [true, false]] as const) {
    done = [];
    gate.cleared = false;
    gate.onClose(first);
    gate.resolve("hold");
    // Fails if an X after ⌘Q loses the quit.
    expect(gate.onClose(second)).toBe(false);
    gate.resolve("close");
    expect(done).toEqual(["ask", "ask", "quit"]);
  }
});

test("the page hangs with its question up: asked again, the app still closes", () => {
  gate.onClose(true);
  gate.resolve("hold");
  // An X over the quit, then two more within its grace. Fails if it is swallowed: no ⌘Q nor X ever closed the app again.
  for (let i = 0; i < 3; i++) expect(gate.onClose(false)).toBe(false);
  expect(done).toEqual(["ask", "ask"]);
  vi.advanceTimersByTime(GRACE_MS);
  // Fails if the repeat has no grace of its own, or forgets it came from a quit.
  expect(done).toEqual(["ask", "ask", "quit"]);
});

test("a page alive with its question up says «hold» again, and is never closed under the operator", () => {
  gate.onClose(true);
  gate.resolve("hold");
  gate.onClose(true);
  gate.resolve("hold");
  vi.advanceTimersByTime(GRACE_MS * 3);
  // Fails if the second «hold» leaves the second grace running.
  expect(done).toEqual(["ask", "ask"]);
});

test("an update's own quit is not asked about when the grace runs out under it", () => {
  gate.onClose(true);
  // `releaseForUpdate`.
  gate.cleared = true;
  vi.advanceTimersByTime(GRACE_MS);
  // Fails if main's box could come up over the installer.
  expect(done).toEqual(["ask"]);
});
