/**
 * The text-contrast selects do not belong in the TopBar: that bar only ever
 * changes what is on the projector, and at the 1000px minimum width the two
 * selects squeezed LOGO/BLACK/LIVE into fragments. Each monitor header now
 * carries its own monitor's contrast select, labelled, where the operator
 * is already looking at the picture it changes.
 */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test } from "vitest";
import { TopBar } from "@renderer/components/pages/layout/TopBar";
import { MonitorsColumn } from "@renderer/components/pages/monitors/MonitorsColumn";
import { SlidesPanel } from "@renderer/components/pages/slides/SlidesPanel";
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

function mount(node: React.ReactNode): HTMLElement {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(node));
  return host;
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

test("the TopBar carries no contrast select", () => {
  const host = mount(
    createElement(I18nProvider, {
      locale: "es",
      children: createElement(TopBar, { onOpenPrograms: () => {}, onOpenSettings: () => {} }),
    }),
  );
  expect(host.querySelector('[aria-label="Contraste de texto en LIVE"]')).toBeNull();
  expect(host.querySelector('[aria-label="Contraste de texto en PREVIEW"]')).toBeNull();
  // And the projector words it does carry are whole words.
  const texts = [...host.querySelectorAll("button")].map((b) => b.textContent?.trim());
  expect(texts.some((t) => t?.includes("LOGO"))).toBe(true);
  expect(texts.some((t) => t?.includes("NEGRO"))).toBe(true);
});

test("the LIVE monitor header carries its contrast select", () => {
  const host = mount(
    createElement(I18nProvider, { locale: "es", children: createElement(MonitorsColumn) }),
  );
  expect(host.querySelector('[aria-label="Contraste de texto en LIVE"]')).not.toBeNull();
});

test("the PREVIEW monitor header carries its contrast select", () => {
  const host = mount(
    createElement(I18nProvider, { locale: "es", children: createElement(SlidesPanel) }),
  );
  expect(host.querySelector('[aria-label="Contraste de texto en PREVIEW"]')).not.toBeNull();
});
