/**
 * A toast is one line whatever its message, and its text opens by a press, never by itself (owner, 2026-12-24). jsdom
 * has no layout, so a cut line is faked by its widths; that nothing is cut out of the DOM is real: a screen reader and
 * the E2E suite read it whole.
 */
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ToastHost } from "@renderer/components/ui/toast";
import { I18nProvider } from "@renderer/lib/i18n/i18n-provider";
import { trackFocusModality } from "@renderer/lib/focus-modality";
import { toast } from "@renderer/lib/toast";
import { useToastStore, type ToastAction } from "@renderer/stores/toast.store";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const width = (px: number) => ({ width: px }) as DOMRect;
let cut = false;
beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  // jsdom's Range has no layout at all.
  Range.prototype.getBoundingClientRect = () => width(cut ? 1 : 0);
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(width(0));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const UNDO: ToastAction = { label: "Deshacer", onClick: () => {} };

/** Shows `message`, cut or not, and hands back its box, its text, its buttons' names and what takes the host down. */
function show(message: string, isCut: boolean, action?: ToastAction) {
  cut = isCut;
  const root = createRoot(document.createElement("div"));
  act(() => root.render(createElement(I18nProvider, { locale: "es", children: createElement(ToastHost) })));
  act(() => void toast.info(message, action && { action }));
  const box = [...document.querySelectorAll('[role="status"]')].at(-1)!;
  const buttons = () => [...box.querySelectorAll("button")].map((b) => b.getAttribute("aria-label") ?? b.textContent);
  const done = () => {
    act(() => root.unmount());
    useToastStore.setState({ toasts: [] });
  };
  return { box, text: box.querySelector("p")!, buttons, done };
}

test.each([
  ["«", "»"],
  ["“", "”"],
])("one line, where a quoted name (%s%s) gives way before what happened, and the whole text in the DOM", (open, close) => {
  // A name may quote something itself, and the mark after it stays with it.
  const name = `${open}${"Predicacion_2026_".repeat(5)}${open}Gloria${close} final.pptx${close}`;
  const message = `Ayer ${name} no se puede proyectar. Quitale la contraseña: está en «Archivo».`;
  const { text, done } = show(message, true);
  expect(text.textContent).toBe(message);
  const spans = [...text.children];
  // `nowrap` would eat the spaces between them.
  for (const span of spans) expect(span.classList).toContain("whitespace-pre");
  expect(spans.map((s) => s.textContent)).toEqual([
    "Ayer ",
    name,
    " no se puede proyectar.",
    " Quitale la contraseña: está en «Archivo».",
  ]);
  // The name takes what the first sentence leaves of the line, and the rest what is left after it.
  expect(spans[1]!.classList).toContain("shrink-0");
  expect(spans[1]!.classList).toContain("max-w-max");
  expect(spans[3]!.classList).toContain("flex-1");
  done();
});

test("a name that ends its sentence leaves nothing of it for later", () => {
  const { text, done } = show("No se pudo leer «rv.xml». Probá de nuevo.", false);
  expect([...text.children].map((s) => s.textContent)).toEqual(["No se pudo leer ", "«rv.xml».", " Probá de nuevo."]);
  done();
});

test("under the text, only what there is to press: the action, and «Leer todo» when the line is cut", () => {
  for (const [isCut, action, names] of [
    [false, undefined, ["Cerrar aviso"]],
    [false, UNDO, ["Deshacer", "Cerrar aviso"]],
    [true, undefined, ["Leer todo", "Cerrar aviso"]],
    [true, UNDO, ["Deshacer", "Leer todo", "Cerrar aviso"]],
  ] as const) {
    const { buttons, done } = show("Se quitó del programa", isCut, action);
    expect(buttons()).toEqual(names);
    done();
  }
});

test("«Leer todo» opens the text and «Leer menos» cuts it again; the pointer and the focus open nothing", () => {
  const message = "«Sublime gracia» no se puede proyectar. Quitale la contraseña.";
  const { box, text, buttons, done } = show(message, true);
  const more = box.querySelector<HTMLButtonElement>("[aria-expanded]")!;
  act(() => void text.dispatchEvent(new MouseEvent("mousemove", { bubbles: true })));
  // jsdom tells a keyboard's focus from a click's by the last event, as a browser does.
  document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
  act(() => more.focus());
  expect(text.classList).toContain("flex");
  expect(more.getAttribute("aria-expanded")).toBe("false");

  // Whole, nothing is cut any more, and the button to go back stays.
  cut = false;
  act(() => more.click());
  expect(text.classList).not.toContain("flex");
  expect(text.textContent).toBe(message);
  expect(more.getAttribute("aria-expanded")).toBe("true");
  expect(buttons()).toEqual(["Leer menos", "Cerrar aviso"]);

  cut = true;
  act(() => more.click());
  expect(text.classList).toContain("flex");
  expect(buttons()).toEqual(["Leer todo", "Cerrar aviso"]);
  done();
});

test("the keyboard's focus holds the count; a click's, left on «Leer todo», does not, nor when the window comes back", () => {
  const stop = trackFocusModality();
  const { box, done } = show("Se quitó del programa", true);
  const more = box.querySelector<HTMLButtonElement>("[aria-expanded]")!;
  const paused = () => useToastStore.getState().toasts.at(-1)!.paused ?? false;
  more.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
  act(() => more.focus());
  more.dispatchEvent(new MouseEvent("pointerup", { bubbles: true }));
  expect(paused()).toBe(false);
  // ⌘-Tab away and back: its key makes the clicked button `:focus-visible`.
  document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Meta", bubbles: true }));
  act(() => more.blur());
  act(() => more.focus());
  expect(paused()).toBe(false);
  act(() => more.blur());
  act(() => box.querySelector<HTMLButtonElement>('[aria-label="Cerrar aviso"]')!.focus());
  act(() => more.focus());
  expect(paused()).toBe(true);
  done();
  stop();
});

test("«Leer todo» gives the toast its whole time again", () => {
  vi.useFakeTimers();
  const { box, done } = show("Se quitó del programa", true);
  act(() => void vi.advanceTimersByTime(4_900));
  act(() => void box.dispatchEvent(new MouseEvent("mouseover", { bubbles: true })));
  act(() => box.querySelector<HTMLButtonElement>("[aria-expanded]")!.click());
  act(() => void box.dispatchEvent(new MouseEvent("mouseout", { bubbles: true, relatedTarget: document.body })));
  act(() => void vi.advanceTimersByTime(4_900));
  expect(useToastStore.getState().toasts.at(-1)?.exiting).toBeFalsy();
  act(() => void vi.advanceTimersByTime(200));
  expect(useToastStore.getState().toasts.at(-1)?.exiting).toBe(true);
  done();
  vi.useRealTimers();
});
