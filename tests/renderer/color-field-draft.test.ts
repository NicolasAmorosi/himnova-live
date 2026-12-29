/** A colour left half typed in the palette's box was still there, and still in red, after closing the palette with a
 *  press outside and opening it again: only its other ways out forgot it. */
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, test } from "vitest";
import { ColorField } from "@renderer/components/ui/color-field";
import { I18nProvider } from "@renderer/lib/i18n/i18n-provider";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

test("the palette opens on the colour in use, whatever way it was closed", () => {
  globalThis.IntersectionObserver = class {
    observe(): void {}
    disconnect(): void {}
  } as unknown as typeof IntersectionObserver;
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const field = createElement(ColorField, { label: "Color", onChange: () => undefined, value: "#ffffff" });
  act(() => root.render(createElement(I18nProvider, { locale: "es", children: field })));
  const toggle = () => act(() => host.querySelector("button")!.click());
  const hex = () => document.querySelector<HTMLInputElement>('input[maxlength="7"]');

  toggle();
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(hex(), "#12");
    hex()!.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(hex()!.value).toBe("#12");
  act(() => {
    document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  });
  expect(hex()).toBeNull();
  toggle();
  expect(hex()!.value).toBe("#ffffff");
  act(() => root.unmount());
  host.remove();
});
