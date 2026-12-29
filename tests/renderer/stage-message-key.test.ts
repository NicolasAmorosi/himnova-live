import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import { useGlobalShortcuts } from "@renderer/lib/hooks/use-global-shortcuts";
import { useSettingsStore } from "@renderer/stores/settings.store";
import { FOCUS_STAGE_MESSAGE, useStageStore } from "@renderer/stores/stage.store";
import { DEFAULT_SETTINGS } from "@shared/types/settings";

const toggleOverlay = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock("@renderer/lib/actions/playback", async (original) => ({ ...(await original<object>()), toggleOverlay }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

test("M pressed on the projector's window, then a message with a «b» in it: it is typed, never BLACK", () => {
  const forwarded = new Map<string, (payload: unknown) => void>();
  /** Which window has the keyboard: what `window:focus` changes in main. */
  let keyboard: "projector" | "control" = "projector";
  (window as unknown as { worship: unknown }).worship = {
    invoke: (channel: string) => {
      if (channel === "window:focus") keyboard = "control";
      return Promise.resolve({ ok: true, data: null });
    },
    on: (event: string, callback: (payload: unknown) => void) => (forwarded.set(event, callback), () => undefined),
  };
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, "stage.displayId": 2, "stage.mirror": false } });
  useStageStore.setState({ panelOpen: true });
  const field = document.body.appendChild(document.createElement("input"));
  window.addEventListener(FOCUS_STAGE_MESSAGE, () => field.focus());
  const Shortcuts = () => (useGlobalShortcuts(false), null);
  act(() => createRoot(document.createElement("div")).render(createElement(Shortcuts)));

  const press = (key: string) =>
    act(() => {
      if (keyboard === "projector") forwarded.get("projector-key")!({ key, repeat: false, shift: false, code: "" });
      else document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    });
  press("m");
  expect(document.activeElement).toBe(field);
  press("b");
  expect(toggleOverlay).not.toHaveBeenCalled();
});
