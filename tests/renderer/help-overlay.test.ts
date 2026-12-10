/**
 * Help lives in the operate shell, two clicks away, not buried in Settings ▸
 * About: the TopBar's «?» opens an overlay with the basics (click previews,
 * the button sends — the welcome's teaching, kept in reach) and the keyboard
 * signs as a searchable table, because a letter remembered wrong mid-service
 * is a wrong slide on the wall.
 */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { TopBar } from "@renderer/components/pages/layout/TopBar";
import { I18nProvider } from "@renderer/lib/i18n/i18n-provider";
import { usePreviewStore } from "@renderer/stores/preview.store";
import { useProgramStore } from "@renderer/stores/program.store";
import { useProjectionStore } from "@renderer/stores/projection.store";
import { useSettingsStore } from "@renderer/stores/settings.store";
import { DEFAULT_SETTINGS } from "@shared/types/settings";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
Element.prototype.scrollIntoView = () => undefined;

const initialProjection = useProjectionStore.getState();
const initialProgram = useProgramStore.getState();
const roots: Root[] = [];
const hosts: HTMLElement[] = [];

function setInputValue(input: HTMLInputElement, value: string): void {
  act(() => {
    Reflect.set(HTMLInputElement.prototype, "value", value, input);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

beforeEach(() => {
  (window as unknown as { worship: unknown }).worship = {
    invoke: () => Promise.resolve(null),
    on: () => () => {},
  };
  useProjectionStore.setState(initialProjection, true);
  useProgramStore.setState(initialProgram, true);
  useSettingsStore.setState({ settings: DEFAULT_SETTINGS });
  usePreviewStore.getState().clear();
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  for (const host of hosts.splice(0)) host.remove();
});

test("the TopBar ? opens help with the basics and a searchable shortcut table", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  act(() =>
    root.render(
      createElement(I18nProvider, {
        locale: "es",
        children: createElement(TopBar, { onOpenPrograms: () => {}, onOpenSettings: () => {} }),
      }),
    ),
  );

  const help = [...host.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === "Ayuda");
  expect(help, "the TopBar help button").toBeDefined();
  await act(async () => {
    help!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await Promise.resolve();
  });

  // The basics (the welcome's teaching): choose previews, the button sends.
  await vi.waitFor(() => expect(document.body.textContent).toContain("Elegí"));
  expect(document.body.textContent).toContain("Mandar PREVIEW al proyector");

  // The table filters as the operator types (asserted inside the dialog:
  // the TopBar's own tooltips carry the same words elsewhere in the page).
  const dialog = document.body.querySelector('[role="dialog"]');
  expect(dialog, "the help dialog").not.toBeNull();
  const search = document.body.querySelector<HTMLInputElement>('input[placeholder="Buscar atajos"]');
  expect(search, "the shortcut search field").not.toBeNull();
  setInputValue(search!, "negro");
  await vi.waitFor(() => expect(dialog!.textContent).not.toContain("Mandar PREVIEW al proyector"));
  expect(dialog!.textContent).toContain("Pantalla en negro");
});
