/** «Test video» attaches a debug session to the window before its `<video>` mounts. Leaving Settings while main was
 *  still attaching it left it attached for the rest of the session: only a probe already playing was ended. */
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import { PerformanceDiagnostics } from "@renderer/components/pages/settings/sections/performance-diagnostics";
import { I18nProvider } from "@renderer/lib/i18n/i18n-provider";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

test("leaving while the probe is being set up ends it", async () => {
  const answers: Record<string, unknown> = { "library:list": [{ id: 3, kind: "video", name: "Bienvenida.mp4" }] };
  const invoke = vi.fn((channel: string) =>
    channel === "system:probeBegin" ? new Promise(() => undefined) : Promise.resolve({ ok: true, data: answers[channel] ?? null }),
  );
  (window as unknown as { worship: unknown }).worship = { invoke, on: () => () => {} };
  globalThis.IntersectionObserver = class {
    observe(): void {}
    disconnect(): void {}
  } as unknown as typeof IntersectionObserver;
  Element.prototype.scrollIntoView = () => undefined;
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve)));
  const press = async (found: HTMLElement | undefined) => {
    act(() => found!.click());
    await settle();
  };
  const button = (text: string) => [...host.querySelectorAll("button")].find((b) => b.textContent.includes(text));
  act(() => root.render(createElement(I18nProvider, { locale: "es", children: createElement(PerformanceDiagnostics) })));
  await settle();
  await press(host.querySelector<HTMLElement>('[role="combobox"]') ?? undefined);
  await press(document.querySelector<HTMLElement>('[role="option"]') ?? undefined);
  await press(button("Probar"));
  const called = (channel: string) => invoke.mock.calls.filter(([name]) => name === channel).length;
  expect(called("system:probeBegin")).toBe(1);
  expect(called("system:probeEnd")).toBe(0);
  act(() => root.unmount());
  expect(called("system:probeEnd")).toBe(1);
  host.remove();
});
