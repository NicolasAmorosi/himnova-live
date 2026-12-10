/**
 * The Inputs (camera) tab is still only an announcement — but it read like a
 * shipped feature, so under time pressure an operator clicks it expecting a
 * live camera and gets a placeholder. The tab itself now says it is coming:
 * the word "soon" rides on the tab, not only inside its panel.
 */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test } from "vitest";
import { FunctionsTabs } from "@renderer/components/pages/resources/functions-tabs";
import { I18nProvider } from "@renderer/lib/i18n/i18n-provider";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
Element.prototype.scrollIntoView = () => undefined;

const roots: Root[] = [];
const hosts: HTMLElement[] = [];

beforeEach(() => {
  (window as unknown as { worship: unknown }).worship = {
    invoke: () => Promise.resolve(null),
    on: () => () => {},
  };
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  for (const host of hosts.splice(0)) host.remove();
});

test("the Inputs tab itself says it is coming soon; the shipped tabs do not", () => {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  act(() =>
    root.render(createElement(I18nProvider, { locale: "es", children: createElement(FunctionsTabs) })),
  );

  const tabs = [...host.querySelectorAll('[role="tab"]')].map((el) => el.textContent?.trim() ?? "");
  const inputs = tabs.find((label) => label.includes("Entradas"));
  expect(inputs, "the Inputs tab").toBeDefined();
  expect(inputs!.toLowerCase()).toContain("pronto");
  for (const label of tabs.filter((label) => !label.includes("Entradas"))) {
    expect(label.toLowerCase()).not.toContain("pronto");
  }
});
