/**
 * Asking about a quit never closes the window from inside that quit (RB-11, 2026-12-23): on the Mac `win.close()` runs
 * the event loop before it returns, the page's «close» landed there, and `app.quit()` ran inside a quit that then
 * took it back: every window closed and the app still up. The real guard and gate over a fake window whose `close()`
 * does what the Mac's does; what Electron does with the two quits is only seen in the real app.
 */
import { beforeEach, expect, test, vi } from "vitest";
import type { BrowserWindow, Event } from "electron";
import type { CloseDecision } from "../../src/shared/types/window";

const h = vi.hoisted(
  (): { done: string[]; asked: boolean; page: CloseDecision; projector: object | null; box: (answer: unknown) => void } => ({
    done: [],
    asked: false,
    page: "close",
    projector: null,
    box: () => undefined,
  }),
);
vi.mock("electron", () => ({ app: { quit: () => h.done.push("quit") } }));
vi.mock("../../src/main/i18n", () => ({ mt: (key: string) => key }));
vi.mock("../../src/main/services/projection-state", () => ({ projectionState: { getWindow: () => h.projector } }));
vi.mock("../../src/main/windows/stage-window", () => ({ stageShown: () => ({ shown: false }) }));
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

const { holdQuitUntilAnswered, installCloseGuard, pageListens, resolveClose } = await import(
  "../../src/main/windows/close-guard"
);

let win: BrowserWindow;
/** What happens to `win` and its page: `closed`, the page's events, and whether it is dead. */
let page: { crashed: boolean; destroyed: boolean; emit(name: string): void };
/** The page's answer, when the event loop gets to it. */
function runEventLoop(): void {
  if (!h.asked) return;
  h.asked = false;
  resolveClose(win, h.page);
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
  openWindow();
});

/** A control window with its page listening, as `openControlWindow` leaves it. */
function openWindow(): void {
  let onClose: (event: { preventDefault(): void }) => void = () => undefined;
  const listeners = new Map<string, () => void>();
  const state = { crashed: false, destroyed: false, emit: (name: string) => listeners.get(name)?.() };
  page = state;
  win = {
    webContents: {
      isCrashed: () => state.crashed,
      on: (name: string, listener: () => void) => listeners.set(name, listener),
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
  resolveClose(win, "cancel");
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
    if (answered) resolveClose(win, "hold");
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
