/**
 * The keys on the work screen after a dialog closes. A button clicked with the mouse keeps no key (`focus-modality.ts`),
 * but the dialog it opened gives it the focus back by code, which read as the keyboard's: → no longer moved what was
 * live and Enter pressed «Ajustes» again, until the operator clicked somewhere else (2026-12-29 effects review).
 */
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const goLive = vi.hoisted(() => vi.fn());
vi.mock("@renderer/lib/actions/playback", async (original) => ({ ...(await original<object>()), goLive }));

const { Modal } = await import("@renderer/components/shared/modal/Modal");
const { useAnyModalOpen } = await import("@renderer/components/shared/modal/modal-stack");
const { useGlobalShortcuts } = await import("@renderer/lib/hooks/use-global-shortcuts");

function App() {
  const [open, setOpen] = useState(false);
  useGlobalShortcuts(useAnyModalOpen());
  return createElement(
    "div",
    null,
    createElement("button", { id: "opener", onClick: () => setOpen(true) }),
    createElement(Modal, { open, onOpenChange: setOpen, size: "screen", children: createElement("button") }),
  );
}

let host: HTMLDivElement;
let root: Root;
const opener = () => document.querySelector<HTMLElement>("#opener")!;
const press = (key: string) =>
  act(() => void document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })));

beforeEach(() => {
  (window as unknown as { worship: unknown }).worship = { invoke: () => Promise.resolve({ ok: true, data: null }), on: () => () => undefined };
  goLive.mockClear();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root.render(createElement(App)));
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

test("a dialog opened with the mouse and closed leaves the operator's keys working", () => {
  act(() => {
    opener().dispatchEvent(new Event("pointerdown", { bubbles: true }));
    opener().focus();
    opener().dispatchEvent(new Event("pointerup", { bubbles: true }));
    opener().click();
  });
  expect(document.activeElement?.closest("[role=dialog]")).not.toBeNull();
  press("Escape");
  expect(document.activeElement).toBe(opener());
  press("Enter");
  expect(goLive).toHaveBeenCalledTimes(1);
});

test("opened from a button reached with Tab, that button keeps its own keys", () => {
  act(() => opener().focus());
  act(() => opener().click());
  press("Escape");
  expect(document.activeElement).toBe(opener());
  press("Enter");
  expect(goLive).not.toHaveBeenCalled();
});
