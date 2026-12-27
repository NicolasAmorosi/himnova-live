/**
 * Asking about a quit never closes the window from inside that quit (RB-11, 2026-12-23): on the Mac `win.close()` runs
 * the event loop before it returns, the page's «close» landed there, and `app.quit()` ran inside a quit that then
 * took it back: every window closed and the app still up. The real guard and gate over a fake window whose `close()`
 * does what the Mac's does; what Electron does with the two quits is only seen in the real app.
 */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { BrowserWindow, Event } from "electron";
import type { CloseDecision } from "../../src/shared/types/window";

const h = vi.hoisted(
  (): {
    done: string[];
    asked: boolean;
    /** The page's answer; null, a page that hangs. */
    page: CloseDecision | null;
    projector: object | null;
    ndi: boolean;
    /** Times `programs.liveRow` was cleared: a clean close. */
    marksForgotten: number;
    box: (answer: unknown) => void;
  } => ({
    done: [],
    asked: false,
    page: "close",
    projector: null,
    ndi: false,
    marksForgotten: 0,
    box: () => undefined,
  }),
);
vi.mock("electron", () => ({ app: { quit: () => h.done.push("quit") }, BrowserWindow: { fromWebContents: () => win } }));
vi.mock("../../src/main/i18n", () => ({ mt: (key: string) => key }));
vi.mock("../../src/main/services/projection-state", () => ({ projectionState: { getWindow: () => h.projector } }));
vi.mock("../../src/main/windows/stage-window", () => ({ stageShown: () => ({ shown: false }) }));
vi.mock("../../src/main/ndi/ndi-output", () => ({ ndiSending: () => h.ndi }));
vi.mock("../../src/main/windows/sheet", () => ({
  bringBack: () => h.done.push("shown"),
  showSheet: () => {
    h.done.push("box");
    return new Promise((resolve) => (h.box = resolve));
  },
}));
vi.mock("../../src/main/services/broadcast", () => ({
  broadcast: (channel: string) => {
    h.done.push(channel);
    h.asked = true;
  },
}));
vi.mock("../../src/main/services/repos", () => ({ getSettingsRepo: () => ({ setMany: () => void h.marksForgotten++ }) }));
vi.mock("../../src/main/media/engine-sessions", () => ({}));

const { holdQuitUntilAnswered, installCloseGuard, pageListens } = await import("../../src/main/windows/close-guard");
const { programDraftHandlers } = await import("../../src/main/ipc/handlers/program-draft");

let win: BrowserWindow;
/** What happens to `win` and its page: `closed`, the page's events, and whether it is dead. */
let page: { crashed: boolean; destroyed: boolean; emit(name: string): void };
/** The page's answer, when the event loop gets to it. */
function runEventLoop(): void {
  if (!h.asked || !h.page) return;
  h.asked = false;
  pageAnswers(h.page);
}
/** The page's answer as it reaches main: whether it counted. */
const pageAnswers = (decision: CloseDecision): unknown =>
  programDraftHandlers["window:closeDecision"]({ decision }, { sender: win.webContents } as never);
/** The operator's click in main's own box. */
async function boxAnswers(response: number): Promise<void> {
  h.box({ response });
  await Promise.resolve();
}
/** One `before-quit`, as `index.ts` handles it. */
function beforeQuit(): boolean {
  const held = holdQuitUntilAnswered({ preventDefault: () => h.done.push("prevented") } as unknown as Event);
  h.done.push("returned");
  return held;
}

beforeEach(() => {
  h.done = [];
  h.asked = false;
  h.page = "close";
  h.projector = null;
  h.ndi = false;
  h.marksForgotten = 0;
  openWindow();
});
afterEach(() => vi.useRealTimers());

/** A control window with its page listening, as `openControlWindow` leaves it. */
function openWindow(): void {
  let onClose: (event: { preventDefault(): void }) => void = () => undefined;
  const listeners = new Map<string, () => void>();
  const state = { crashed: false, destroyed: false, emit: (name: string) => listeners.get(name)?.() };
  page = state;
  const contents = {
    isCrashed: () => state.crashed,
    on: (name: string, listener: () => void) => listeners.set(name, listener),
  };
  win = {
    get webContents() {
      if (state.destroyed) throw new TypeError("Object has been destroyed");
      return contents;
    },
    isDestroyed: () => state.destroyed,
    on: (name: string, listener: typeof onClose) => {
      if (name === "close") onClose = listener;
    },
    close: () => {
      let vetoed = false;
      onClose({ preventDefault: () => (vetoed = true) });
      if (!vetoed) h.done.push("closed");
      runEventLoop();
    },
  } as unknown as BrowserWindow;
  installCloseGuard(win);
  pageListens(win.webContents);
}

test("the page's answer never quits inside the quit that asked, and a second quit meanwhile asks nothing", () => {
  expect(beforeQuit()).toBe(true);
  // Fails if the guard closes the window here: "quit" lands before "returned".
  expect(h.done).toEqual(["prevented", "close-requested", "returned"]);
  h.done = [];
  expect(beforeQuit()).toBe(true);
  expect(h.done).toEqual(["prevented", "returned"]);
  h.done = [];
  runEventLoop();
  expect(h.done).toEqual(["quit"]);
  // Fails if the quit it resumes is held again.
  expect(beforeQuit()).toBe(false);
});

test("a cancelled quit is forgotten: the X after it closes the window and does not quit", () => {
  h.page = "hold";
  beforeQuit();
  runEventLoop();
  // A second quit with the question up asks nothing, and must leave no mark for the next close to find.
  beforeQuit();
  pageAnswers("cancel");
  h.page = "close";
  h.done = [];
  win.close();
  expect(h.done).toEqual(["close-requested", "closed"]);
});

test("the page that had the question dies or reloads: the app stays up, and closing asks again", () => {
  vi.useFakeTimers();
  // Dead with the question up, dead before it answered, and reloaded with the question up.
  for (const [answered, event] of [[true, "render-process-gone"], [false, "render-process-gone"], [true, "did-navigate"]] as const) {
    h.projector = {};
    h.page = "hold";
    openWindow();
    beforeQuit();
    if (answered) pageAnswers("hold");
    h.done = [];
    page.emit(event);
    vi.advanceTimersByTime(60_000);
    // Fails if the grace goes on without the page: the projector went off with nobody asked.
    expect(h.done).toEqual([]);
    // Back and listening.
    page.emit("did-navigate");
    pageListens(win.webContents);
    win.close();
    // Fails if the old question is still waited for: neither ⌘Q nor the X did anything again.
    expect(h.done).toEqual(["close-requested", "shown"]);
  }
  vi.useRealTimers();
});

test("a page coming back as the window closes says so once the window is gone: nothing breaks", () => {
  page.emit("render-process-gone");
  page.destroyed = true;
  // Fails if the guard looks for the page in the window: the error's box kept the app from ever ending (2026-12-27).
  expect(() => page.emit("did-navigate")).not.toThrow();
});

test("with the page still coming back and the projector up, main asks; that box outlives the page's return", async () => {
  h.projector = {};
  page.emit("render-process-gone");
  beforeQuit();
  // Fails if it is sent to a page that does not listen yet: 4 s later the projector went off without a question.
  expect(h.done).toEqual(["prevented", "shown", "box", "returned"]);
  page.emit("did-navigate");
  pageListens(win.webContents);
  h.done = [];
  h.box({ response: 0 });
  await Promise.resolve();
  // Fails if the page's return forgets the quit: the box's «Close anyway» would only close the window.
  expect(h.done).toEqual(["quit"]);
});

test("a quit asked in the instant between the page's death and its event keeps being a quit", async () => {
  h.projector = {};
  page.crashed = true;
  beforeQuit();
  page.emit("render-process-gone");
  h.done = [];
  h.box({ response: 0 });
  await Promise.resolve();
  // Fails if the event cancels main's own box: its «Close anyway» left the app up with no window on the Mac.
  expect(h.done).toEqual(["quit"]);
});

test("a quit while the first page still loads is not lost: nothing is up, so the grace ends the app", () => {
  vi.useFakeTimers();
  page.emit("render-process-gone");
  beforeQuit();
  // Fails if main closes at once with nothing up: unsaved work is the page's to speak for, whenever it can.
  expect(h.done).toEqual(["prevented", "close-requested", "returned"]);
  page.emit("did-navigate");
  h.done = [];
  vi.advanceTimersByTime(4_000);
  expect(h.done).toEqual(["quit"]);
  vi.useRealTimers();
});

test("a destroyed window holds no quit, and a window opened after it is the one asked", () => {
  page.destroyed = true;
  expect(beforeQuit()).toBe(false);
  openWindow();
  h.done = [];
  // Fails if the guard stays on the first window: ⌘Q after reopening it on the Mac asked nothing.
  expect(beforeQuit()).toBe(true);
  expect(h.done).toEqual(["prevented", "close-requested", "returned"]);
});

test("a page that hangs with the room on: main asks after the grace, and closes only on its own box's word", async () => {
  vi.useFakeTimers();
  // The projector, or the NDI output with the projector closed; asked for the first time, or with the page's question up.
  for (const [projector, ndi, questionUp] of [[{}, false, false], [{}, false, true], [null, true, false]] as const) {
    h.projector = projector;
    h.ndi = ndi;
    openWindow();
    beforeQuit();
    if (questionUp) {
      expect(pageAnswers("hold")).toBe(true);
      beforeQuit();
    }
    h.done = [];
    vi.advanceTimersByTime(3_999);
    expect(h.done).toEqual([]);
    vi.advanceTimersByTime(1);
    // Fails if the grace closes: one ⌘Q nobody meant turned the room off.
    expect(h.done).toEqual(["shown", "box"]);
    // More requests over the box, an X among them. Fails if they stack a second box or ask the page.
    h.done = [];
    beforeQuit();
    win.close();
    vi.advanceTimersByTime(60_000);
    expect(h.done).toEqual(["prevented", "shown", "returned", "shown"]);
    h.done = [];
    await boxAnswers(0);
    expect(h.done).toEqual(["quit"]);
  }
});

test("a quit asked over main's box, raised by an X, is what its «Close anyway» does", async () => {
  vi.useFakeTimers();
  h.projector = {};
  h.page = null;
  win.close();
  vi.advanceTimersByTime(4_000);
  beforeQuit();
  h.done = [];
  await boxAnswers(0);
  // Fails if the box keeps the X's intent: on the Mac the app lived on with no window.
  expect(h.done).toEqual(["quit"]);
});

test("a hung page with nothing up is closed by the grace, its question up or not", () => {
  vi.useFakeTimers();
  for (const questionUp of [false, true]) {
    openWindow();
    beforeQuit();
    if (questionUp) {
      pageAnswers("hold");
      beforeQuit();
    }
    h.done = [];
    vi.advanceTimersByTime(4_000);
    expect(h.done).toEqual(["quit"]);
  }
});

test("a page that comes back to life late neither closes the app nor asks a second question", async () => {
  vi.useFakeTimers();
  h.projector = {};
  beforeQuit();
  vi.advanceTimersByTime(4_000);
  h.done = [];
  // With main's box up. Fails if the page's «close» turns the room off under it, or its «hold» puts up its own question.
  for (const late of ["close", "hold", "cancel"] as const) expect(pageAnswers(late)).toBe(false);
  // Dying then does not take main's question either.
  page.emit("render-process-gone");
  expect(h.done).toEqual([]);
  await boxAnswers(1);
  // After «Cancel». Fails if a late «close» goes through with nothing asked: the operator had just said no.
  for (const late of ["close", "hold"] as const) expect(pageAnswers(late)).toBe(false);
  expect(h.done).toEqual([]);
  // Fails if the row on air is forgotten for a close that never was: after a crash it would not go back to PREVIEW.
  expect(h.marksForgotten).toBe(0);

  // Asked again, the page back: it answers as always, and the cancelled quit does not colour an X.
  pageListens(win.webContents);
  h.page = "hold";
  win.close();
  h.done = [];
  expect(pageAnswers("close")).toBe(true);
  expect(h.done).toEqual(["closed"]);
  expect(h.marksForgotten).toBe(1);
});

test("the page dies in the middle of main's part: the quit it was asked for is still a quit", async () => {
  vi.useFakeTimers();
  // Hung until main's box came up, and dead then.
  h.projector = {};
  beforeQuit();
  vi.advanceTimersByTime(4_000);
  page.emit("render-process-gone");
  await boxAnswers(0);
  // Fails if its death takes main's question back: «Close anyway» would only close the window.
  expect(h.done.at(-1)).toBe("quit");

  // Already dead when asked, with nothing up, and its event arrives before main closes.
  h.projector = null;
  openWindow();
  page.crashed = true;
  beforeQuit();
  page.emit("render-process-gone");
  vi.runAllTimers();
  // Fails if that event cancels the quit under way: on the Mac the app lived on with no window.
  expect(h.done.at(-1)).toBe("quit");
});
