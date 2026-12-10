/**
 * A flat sidebar of ten tabs is a pile, and projector setup split across
 * three of them (Projection / Screens / Stream) with no sign they belong
 * together. Sidebar tabs can now carry a group: the heading renders when
 * the group changes, inside the one tablist, so arrow-key navigation still
 * walks the whole list across group boundaries.
 */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { Tabs } from "@renderer/components/ui/tabs";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const roots: Root[] = [];
const hosts: HTMLElement[] = [];

function mount(onChange: (value: string) => void, value: string): HTMLElement {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  act(() =>
    root.render(
      createElement(Tabs, {
        onChange,
        tabs: [
          { group: "Salida", label: "Proyección", value: "projection" },
          { group: "Salida", label: "Pantallas", value: "screens" },
          { group: "Contenido", label: "Biblia", value: "bible" },
          { group: "Aplicación", label: "Sonido", value: "sound" },
          { group: "Aplicación", label: "Acerca de", value: "about" },
        ],
        value,
        variant: "sidebar",
      }),
    ),
  );
  return host;
}

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  for (const host of hosts.splice(0)) host.remove();
});

test("group headings render where the group changes, tabs stay in order", () => {
  const host = mount(() => {}, "projection");
  const headings = [...host.querySelectorAll("div")].map((d) => d.textContent?.trim()).filter(Boolean);
  expect(headings).toContain("Salida");
  expect(headings).toContain("Contenido");
  expect(headings).toContain("Aplicación");
  // One heading per group, not per tab.
  expect(headings.filter((h) => h === "Salida")).toHaveLength(1);
  expect(headings.filter((h) => h === "Aplicación")).toHaveLength(1);
  const tabs = [...host.querySelectorAll('[role="tab"]')].map((el) => el.textContent?.trim());
  expect(tabs).toEqual(["Proyección", "Pantallas", "Biblia", "Sonido", "Acerca de"]);
});

test("arrow keys walk across a group boundary", () => {
  const onChange = vi.fn();
  const host = mount(onChange, "screens");
  const active = [...host.querySelectorAll('[role="tab"]')].find((el) => el.getAttribute("aria-selected") === "true");
  expect(active).toBeDefined();
  act(() => {
    active!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
  });
  expect(onChange).toHaveBeenCalledWith("bible");
});
