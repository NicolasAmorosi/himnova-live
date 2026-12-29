/** The welcome draws John 3:16 in the version chosen. One without it (an imported Old Testament) left the last
 *  version's verse up, under the new one's name in the list: the preview said the room would see something it would not. */
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import { BiblesStep } from "@renderer/components/pages/welcome/BiblesStep";
import { useSampleVerses } from "@renderer/components/pages/welcome/use-sample-verses";
import { I18nProvider } from "@renderer/lib/i18n/i18n-provider";
import { useBibleStore } from "@renderer/stores/bible.store";
import { useSettingsStore } from "@renderer/stores/settings.store";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TEXT = "Porque de tal manera amó Dios al mundo";
let demo: ReturnType<typeof useSampleVerses>;
function Demo() {
  demo = useSampleVerses();
  return null;
}

test("a version without the sample verse shows no verse, not the last version's", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  globalThis.ResizeObserver = class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  };
  Object.defineProperty(document, "fonts", { configurable: true, value: Object.assign(new EventTarget(), { ready: Promise.resolve() }) });
  const invoke = vi.fn((channel: string, req: { versionId?: number }) => {
    if (channel !== "bible:passage") return Promise.resolve({ ok: true, data: channel === "bible:bundled" ? [] : null });
    return Promise.resolve({ ok: true, data: req.versionId === 1 ? { text: TEXT, reference: "Juan 3:16" } : null });
  });
  (window as unknown as { worship: unknown }).worship = { invoke, on: () => () => {} };
  const version = (id: number, name: string) => ({ id, name, abbrev: name, language: "es", copyright: null });
  useBibleStore.setState({ versions: [version(1, "Reina-Valera"), version(2, "Tanaj")] } as never);
  const choose = (id: number) =>
    act(async () => {
      useSettingsStore.setState((state) => ({ settings: { ...state.settings, "bible.defaultVersionId": id } }));
      await new Promise((resolve) => setTimeout(resolve));
    });

  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() => root.render(createElement(I18nProvider, { locale: "es", children: [createElement(BiblesStep, { key: 1 }), createElement(Demo, { key: 2 })] })));
  await choose(1);
  expect(host.textContent).toContain(TEXT);
  expect(demo[0].kind).toBe("bible");
  await choose(2);
  expect(host.textContent).not.toContain(TEXT);
  expect(demo[0].kind, "the LOGO").not.toBe("bible");
  act(() => root.unmount());
  host.remove();
});
