import { BrowserWindow, screen, type Display, type Rectangle } from "electron";
import path from "node:path";
import { loadPage } from "./load-page";
import { mt } from "../i18n";
import { trustWindow } from "../ipc/trusted-senders";
import { broadcast } from "../services/broadcast";
import { operatorDisplay } from "./control-window";
import { attachProjector, projectorIsHidden, showProjectionFullscreen } from "./projector-screen";
import { getSettingsRepo } from "../services/repos";
import { projectorDisplayFor } from "@shared/display-roles";
import { appIconPath } from "../paths";

const PRELOAD = path.join(__dirname, "../preload/index.js");
/** The projector as a window: 16:9, like the stage's. */
const WINDOWED_WIDTH = 800;
const WINDOWED_HEIGHT = 450;

export function windowedProjectionBounds(target: Display): Rectangle {
  const area = target.workArea;
  const width = Math.min(WINDOWED_WIDTH, area.width);
  const height = Math.min(WINDOWED_HEIGHT, area.height);
  return { x: area.x + Math.round((area.width - width) / 2), y: area.y + Math.round((area.height - height) / 2), width, height };
}

/**
 * Recreated (not reused) on every `projection:open`, exactly like the legacy
 * `createPresentationWindow` — so main must replay `lastOutput` once the new
 * window finishes loading (see ipc/handlers/projection.ts), or a reopened
 * projection sits blank even though the control window thinks it's live.
 */
export function createProjectionWindow(displayId?: number): BrowserWindow {
  const displays = screen.getAllDisplays();
  const operator = operatorDisplay();
  let stageId: number | null = null;
  try {
    stageId = getSettingsRepo().get("stage.displayId");
  } catch {
    // Settings not ready: no stage to keep clear of.
  }
  const ids = displays.map((d) => d.id);
  const chosen = projectorDisplayFor(ids, operator.id, displayId ?? null, stageId);
  const target = displays.find((d) => d.id === chosen) ?? operator;

  // On the operator's own screen — one screen, or chosen there on purpose — a window they can move
  // (owner, 2026-11-10): fullscreen and always on top it covered the control window, and with it the
  // only way to close it. Centred on that screen: `center` does nothing next to an `x`/`y`, and left
  // it in a corner, under the control window (A14).
  const windowed = target.id === operator.id;
  const windows = process.platform === "win32";
  const bounds = windowed ? windowedProjectionBounds(target) : target.bounds;

  const win = new BrowserWindow({
    ...bounds,
    useContentSize: windowed,
    frame: windowed,
    fullscreenable: true,
    // On Windows set native fullscreen after the display position is set.
    fullscreen: !windowed && !windows,
    alwaysOnTop: !windowed,
    skipTaskbar: !windowed,
    backgroundColor: "#000000",
    title: mt("window.projectionTitle"),
    icon: appIconPath,
    show: false,
    webPreferences: {
      preload: PRELOAD,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });

  // Linux gives every framed window the app's menu: 29 px of it over the movable projector, and its zoom keys would zoom
  // the picture. An output window has no menu (macOS's is the screen's, Windows has none).
  win.removeMenu();
  trustWindow(win);
  attachProjector(win, target.id);
  // The page's <title> would replace the localized one on every load.
  win.on("page-title-updated", (event) => event.preventDefault());

  // See `control-window.ts` for why this is `void` and not `.catch`.
  void loadPage(win, "projection.html");

  // Never focused on Windows: the operator's next →, B or Enter belongs to the
  // control window, and a focused projector also answered the window's own
  // shortcuts there. macOS keeps `show()`: a native fullscreen window on a
  // second display was verified with it (2026-10-14 rehearsal), and
  // `showInactive` there has not been.
  win.once("ready-to-show", () => {
    if (projectorIsHidden(win) || win.isVisible()) return;
    if (windows && !windowed) showProjectionFullscreen(win, target);
    else if (windows) win.showInactive();
    else win.show();
  });
  logPlacement(win, target, windowed);
  // The projector has no keys of its own. Whatever reaches it — on macOS it
  // takes the keyboard when it opens, and a click on its screen gives it the
  // keyboard on any system — is the operator's shortcut, answered by the
  // control window as if pressed there; before this, → and B did nothing until
  // the operator clicked back on the control window.
  forwardKeysToControl(win, windows ? (input) => {
    const display = screen.getDisplayMatching(win.getBounds());
    if (display.id === operatorDisplay().id) return false;
    if (input.key !== "F11" && !(input.key === "Escape" && win.isFullScreen())) return false;
    if (input.isAutoRepeat) return true;
    if (win.isFullScreen()) {
      win.setFullScreen(false);
      win.setAlwaysOnTop(false);
      win.setSkipTaskbar(false);
      win.setBounds(windowedProjectionBounds(display), false);
    } else {
      showProjectionFullscreen(win, display);
    }
    return true;
  } : undefined);
  if (!windowed) {
    win.setAlwaysOnTop(true, "screen-saver");
  }

  return win;
}

const box = (b: Rectangle): string => `${b.width}x${b.height} at ${b.x},${b.y}`;

/** Where the projector went, in main.log: a church's «the picture is cut» starts there (2026-11-21). A full-screen
 *  window that does not cover its screen exactly, once it has settled, is said too. */
function logPlacement(win: BrowserWindow, target: Display, windowed: boolean): void {
  const pixels = `${Math.round(target.bounds.width * target.scaleFactor)}x${Math.round(target.bounds.height * target.scaleFactor)}`;
  const mode = windowed ? "a window on the control's screen" : "full screen";
  console.info(`[projector] ${mode} on «${target.label}» ${box(target.bounds)}, ${pixels} px at ${Math.round(target.scaleFactor * 100)} %`);
  if (windowed) return;
  win.once("show", () =>
    setTimeout(() => {
      if (win.isDestroyed() || !win.isVisible()) return;
      const got = win.getContentBounds();
      if (box(got) !== box(target.bounds)) console.warn(`[projector] the window is ${box(got)}, its screen ${box(target.bounds)}`);
    }, 3_000),
  );
}

/** Every key that reaches `win` is the operator's shortcut, answered by the
 *  control window as if pressed there (see the comment above its call). */
export function forwardKeysToControl(win: BrowserWindow, handle?: (input: Electron.Input) => boolean): void {
  win.webContents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown" || input.control || input.meta || input.alt) return;
    event.preventDefault();
    if (handle?.(input)) return;
    broadcast("projector-key", { key: input.key, repeat: input.isAutoRepeat, shift: input.shift, code: input.code });
  });
}
