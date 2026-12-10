/**
 * The application menu, per platform: Windows and Linux get NONE — there the
 * menu is a bar inside the window, and a stray Alt hands it the keyboard the
 * operator meant for the slides (owner, 2026-10-18, extended to Linux at the
 * operator's request: same bar, same problem). macOS keeps its system menu
 * bar, where the menu never eats window space nor steals Alt/arrow keys.
 */
import { afterAll, beforeEach, expect, test, vi } from "vitest";

const h = vi.hoisted(() => ({
  built: 0,
  setMenu: [] as unknown[],
}));

vi.mock("electron", () => ({
  app: { isPackaged: true },
  Menu: {
    buildFromTemplate: (template: unknown) => {
      h.built += 1;
      return { template };
    },
    setApplicationMenu: (menu: unknown) => {
      h.setMenu.push(menu);
    },
  },
}));

import { installApplicationMenu } from "../../src/main/windows/app-menu";

const originalPlatform = process.platform;

function setPlatform(platform: string): void {
  Object.defineProperty(process, "platform", { configurable: true, value: platform });
}

beforeEach(() => {
  h.built = 0;
  h.setMenu.length = 0;
});

afterAll(() => {
  setPlatform(originalPlatform);
});

test("on Linux there is no menu bar at all", () => {
  setPlatform("linux");
  installApplicationMenu();
  expect(h.setMenu).toEqual([null]);
  expect(h.built).toBe(0);
});

test("on Windows there is no menu bar at all (unchanged)", () => {
  setPlatform("win32");
  installApplicationMenu();
  expect(h.setMenu).toEqual([null]);
  expect(h.built).toBe(0);
});

test("on macOS the system menu is built as before", () => {
  setPlatform("darwin");
  installApplicationMenu();
  expect(h.built).toBe(1);
  expect(h.setMenu).toHaveLength(1);
  expect(h.setMenu[0]).not.toBeNull();
});
