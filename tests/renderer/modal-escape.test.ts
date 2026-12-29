/**
 * One Escape, one dialog. A browser runs the microtasks between two listeners of the same key, and React closes a
 * dialog in one: a question's listener closed it and the listener of the screen under it, called next, found itself on
 * top and closed with the same press. It takes that screen drawing itself again while the question is up, which puts
 * its listener last, and a question that closes without drawing the screen again: a section of Settings asking, with
 * a headset plugged in meanwhile. jsdom runs no microtask in between, so the question closes with `flushSync`, before
 * its listener returns.
 */
import { act, createElement, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import { Modal } from "@renderer/components/shared/modal";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let asking = false;
let ask!: (open: boolean) => void;
const answer = (open: boolean) => flushSync(() => ask(open));
function Section() {
  const [open, setOpen] = useState(false);
  asking = open;
  ask = setOpen;
  return createElement(Modal, { open, onOpenChange: answer, size: "sm", children: "¿Borrar?" });
}

test("an Escape that closes a question does not reach the screen under it", () => {
  const closeScreen = vi.fn();
  const root = createRoot(document.createElement("div"));
  // An arrow of each render's own, as `EditorScreen` passes it.
  const draw = () =>
    act(() => root.render(createElement(Modal, { open: true, onOpenChange: () => void closeScreen(), size: "screen", children: createElement(Section) })));
  draw();
  act(() => ask(true));
  draw();
  const escape = () => {
    act(() => {
      document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    });
  };
  escape();
  expect(asking).toBe(false);
  expect(closeScreen).not.toHaveBeenCalled();
  escape();
  expect(closeScreen, "the next one is the screen's").toHaveBeenCalledTimes(1);
  act(() => root.unmount());
});
