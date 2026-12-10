/**
 * The three columns were fixed thirds: void at a large window, squeezed at
 * 1000px, and no way to give LIVE the booth's attention during the sermon.
 * Column widths are now operator-set (drag a split, or nudge it by keyboard)
 * and remembered, with a live-focus mode that folds Resources away and
 * leaves the schedule, preview and live monitors the room.
 */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test } from "vitest";
import { useColumnLayout } from "@renderer/lib/hooks/use-column-layout";
import { AppShell } from "@renderer/components/pages/layout/AppShell";
import { I18nProvider } from "@renderer/lib/i18n/i18n-provider";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
Element.prototype.scrollIntoView = () => undefined;
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const roots: Root[] = [];
const hosts: HTMLElement[] = [];

function Harness() {
  const { liveFocus, moveSplit, setLiveFocus, widths } = useColumnLayout();
  return createElement(
    "div",
    null,
    createElement("span", { "data-testid": "widths" }, widths.join(",")),
    createElement("span", { "data-testid": "focus" }, String(liveFocus)),
    createElement("button", { onClick: () => moveSplit(0, 0.5), type: "button" }, "widen-left"),
    createElement("button", { onClick: () => moveSplit(0, -10), type: "button" }, "shrink-left"),
    createElement("button", { onClick: () => setLiveFocus(true), type: "button" }, "focus-on"),
  );
}

function mount(): HTMLElement {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(createElement(Harness)));
  return host;
}

function click(host: HTMLElement, text: string): void {
  const button = [...host.querySelectorAll("button")].find((b) => b.textContent === text);
  expect(button, `button ${text}`).toBeDefined();
  act(() => {
    button!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
}

beforeEach(() => {
  localStorage.clear();
  (window as unknown as { worship: unknown }).worship = {
    invoke: () => Promise.resolve(null),
    on: () => () => {},
  };
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  for (const host of hosts.splice(0)) host.remove();
  localStorage.clear();
});

test("defaults to equal thirds without live focus", () => {
  const host = mount();
  expect(host.querySelector('[data-testid="widths"]')!.textContent).toBe("1,1,1");
  expect(host.querySelector('[data-testid="focus"]')!.textContent).toBe("false");
});

test("moving a split transfers width and persists across a remount", () => {
  const host = mount();
  click(host, "widen-left");
  expect(host.querySelector('[data-testid="widths"]')!.textContent).toBe("1.5,0.5,1");
  click(host, "focus-on");
  expect(host.querySelector('[data-testid="focus"]')!.textContent).toBe("true");

  act(() => roots.pop()?.unmount());
  const remounted = mount();
  expect(remounted.querySelector('[data-testid="widths"]')!.textContent).toBe("1.5,0.5,1");
  expect(remounted.querySelector('[data-testid="focus"]')!.textContent).toBe("true");
});

test("a split cannot shrink a column below its floor", () => {
  const host = mount();
  click(host, "shrink-left");
  const [left] = host.querySelector('[data-testid="widths"]')!.textContent.split(",").map(Number);
  expect(left).toBeGreaterThanOrEqual(0.4);
});

test("the shell shows two keyboard separators and the live-focus toggle folds Resources", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  act(() =>
    root.render(
      createElement(I18nProvider, {
        locale: "es",
        children: createElement(AppShell, { onOpenPrograms: () => {}, onOpenSettings: () => {} }),
      }),
    ),
  );

  const separators = [...host.querySelectorAll('[role="separator"]')];
  expect(separators).toHaveLength(2);

  const toggle = [...host.querySelectorAll("button")].find(
    (b) => b.getAttribute("aria-label") === "Foco en vivo",
  );
  expect(toggle, "the live-focus toggle in the TopBar").toBeDefined();
  expect(toggle!.getAttribute("aria-pressed")).toBe("false");
  await act(async () => {
    toggle!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await Promise.resolve();
  });
  expect(toggle!.getAttribute("aria-pressed")).toBe("true");
  // Resources folded: its panel section carries `hidden`.
  const sections = [...host.querySelectorAll("section")];
  expect(sections.some((s) => s.className.includes("hidden"))).toBe(true);

  // The separator answers the keyboard and the layout remembers it.
  await act(async () => {
    separators[0]!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
    await Promise.resolve();
  });
  const saved = JSON.parse(localStorage.getItem("alive.columns.v1") ?? "{}") as { widths?: number[] };
  expect(saved.widths?.[0]).toBeGreaterThan(1);
});
