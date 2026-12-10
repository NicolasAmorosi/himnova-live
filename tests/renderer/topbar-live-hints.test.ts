/**
 * A disabled GO LIVE / LIVE button must say why, in words a new operator can
 * act on — a grey button with the reason only in a hover tooltip teaches
 * nothing (and a disabled button may not even show the tooltip). And the
 * LIVE header carries the keyboard signs persistently, in plain words, so
 * nobody has to memorize the welcome tour's step 9 to run a service.
 */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test } from "vitest";
import { TopBar } from "@renderer/components/pages/layout/TopBar";
import { MonitorsColumn } from "@renderer/components/pages/monitors/MonitorsColumn";
import { I18nProvider } from "@renderer/lib/i18n/i18n-provider";
import { previewVerse } from "@renderer/lib/actions/preview";
import { useBibleStore } from "@renderer/stores/bible.store";
import { usePreviewStore } from "@renderer/stores/preview.store";
import { useProgramStore } from "@renderer/stores/program.store";
import { useProjectionStore } from "@renderer/stores/projection.store";
import { useSettingsStore } from "@renderer/stores/settings.store";
import { DEFAULT_SETTINGS } from "@shared/types/settings";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
// jsdom has no scrollIntoView.
Element.prototype.scrollIntoView = () => undefined;

const initialProjection = useProjectionStore.getState();
const initialProgram = useProgramStore.getState();
const initialBible = useBibleStore.getState();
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

function mountTopBar(): HTMLElement {
  return mount(
    createElement(I18nProvider, {
      locale: "es",
      children: createElement(TopBar, { onOpenPrograms: () => {}, onOpenSettings: () => {} }),
    }),
  );
}

beforeEach(() => {
  (window as unknown as { worship: unknown }).worship = {
    invoke: () => Promise.resolve(null),
    on: () => () => {},
  };
  useProjectionStore.setState(initialProjection, true);
  useProgramStore.setState(initialProgram, true);
  useBibleStore.setState(initialBible, true);
  useSettingsStore.setState({ settings: DEFAULT_SETTINGS });
  usePreviewStore.getState().clear();
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  for (const host of hosts.splice(0)) host.remove();
});

test("with nothing in PREVIEW, GO LIVE says why it is disabled", () => {
  const host = mountTopBar();
  const goLive = [...host.querySelectorAll("button")].find((b) => b.textContent?.includes("EN VIVO"));
  expect(goLive, "the GO LIVE button").toBeDefined();
  expect((goLive as HTMLButtonElement).disabled).toBe(true);
  expect(host.textContent).toContain("Elegí algo");
});

test("with nothing live, the LIVE button says nothing is on the projector yet", () => {
  const host = mountTopBar();
  const live = [...host.querySelectorAll("button")].find((b) => b.textContent?.trim() === "VIVO");
  expect(live, "the LIVE button").toBeDefined();
  expect((live as HTMLButtonElement).disabled).toBe(true);
  expect(host.textContent).toContain("Nada en el proyector");
});

test("with a verse in PREVIEW, GO LIVE is enabled and the reason is gone", () => {
  useBibleStore.setState({
    verses: [{ id: 1, bookId: 43, bookName: "Juan", chapter: 3, verse: 16, text: "Porque de tal manera amó Dios al mundo" }],
  } as never);
  previewVerse(0);
  const host = mountTopBar();
  const goLive = [...host.querySelectorAll("button")].find((b) => b.textContent?.includes("EN VIVO"));
  expect((goLive as HTMLButtonElement).disabled).toBe(false);
  expect(host.textContent).not.toContain("Elegí algo");
});

test("the LIVE header carries the keyboard signs permanently", () => {
  const host = mount(
    createElement(I18nProvider, { locale: "es", children: createElement(MonitorsColumn) }),
  );
  expect(host.textContent).toContain("Enter: enviar");
  expect(host.textContent).toContain("B/L");
});
