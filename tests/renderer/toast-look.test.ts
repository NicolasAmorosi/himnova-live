/**
 * A toast's box stays small whatever its message (2026-12-23, the owner saw them grow: a long text made one of up to nine lines). jsdom
 * has no layout, so the clamp is checked by its classes, and that nothing is cut out of the DOM: a screen reader, the
 * pointer and the E2E suite read it whole.
 */
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, test } from "vitest";
import { ToastHost } from "@renderer/components/ui/toast";
import { I18nProvider } from "@renderer/lib/i18n/i18n-provider";
import { toast } from "@renderer/lib/toast";
import { useToastStore } from "@renderer/stores/toast.store";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** Shows `message` and hands back its box, its text and what takes the host down. */
function show(message: string) {
  const root = createRoot(document.createElement("div"));
  act(() => root.render(createElement(I18nProvider, { locale: "es", children: createElement(ToastHost) })));
  act(() => void toast.info(message, { action: { label: "Deshacer", onClick: () => {} } }));
  const box = [...document.querySelectorAll('[role="status"]')].at(-1)!;
  const done = () => {
    act(() => root.unmount());
    useToastStore.setState({ toasts: [] });
  };
  return { box, text: box.querySelector("p")!, done };
}

test.each([
  ["«", "»"],
  ["“", "”"],
])("three lines at most, a quoted name (%s%s) on one, and the whole text in the DOM", (open, close) => {
  // A name may quote something itself, and the mark after it stays with it.
  const name = `${open}${"Predicacion_2026_".repeat(5)}${open}Gloria${close} final.pptx${close}.`;
  const message = `No se pudo leer ${name} ${"El archivo no se pudo leer. ".repeat(6)}`;
  const { text, done } = show(message);
  expect(text.textContent).toBe(message);
  expect(text.classList).toContain("line-clamp-3");
  const quoted = text.querySelector("span")!;
  expect(quoted.textContent).toBe(name);
  expect(quoted.classList).toContain("truncate");
  done();
});

test("read once, it stays whole until it goes, and its buttons on the bottom line: nothing moves from under the pointer", () => {
  const { box, text, done } = show("Se quitó «Sublime gracia» de la biblioteca");
  const [undo, dismiss] = box.querySelectorAll("button");
  expect(undo!.classList).toContain("self-end");
  expect(dismiss!.classList).toContain("self-end");

  // The pointer on the box, or on «Deshacer», opens nothing; on the text, it does.
  act(() => void undo!.dispatchEvent(new MouseEvent("mousemove", { bubbles: true })));
  expect(text.classList).toContain("line-clamp-3");
  // Nor a toast born under a pointer that stays still.
  act(() => void text.dispatchEvent(new MouseEvent("mouseover", { bubbles: true })));
  expect(text.classList).toContain("line-clamp-3");
  act(() => void text.dispatchEvent(new MouseEvent("mousemove", { bubbles: true })));
  const quoted = text.querySelector("span")!;
  const isWhole = () => {
    expect(text.classList).not.toContain("line-clamp-3");
    expect(quoted.classList).not.toContain("truncate");
    // Still a block: run into the text, the box could end up shorter than it was cut.
    expect(quoted.classList).toContain("inline-block");
  };
  isWhole();
  act(() => void text.dispatchEvent(new MouseEvent("mouseout", { bubbles: true, relatedTarget: document.body })));
  isWhole();
  done();
});

test("the keyboard's focus on a button shows it whole", () => {
  const { box, text, done } = show("Se quitó «Sublime gracia» de la biblioteca");
  const undo = box.querySelector("button")!;
  // jsdom tells a keyboard's focus from a click's by the last event, as a browser does.
  document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
  act(() => undo.focus());
  expect(text.classList).not.toContain("line-clamp-3");
  done();
});
