/**
 * «Primeros pasos» is docked in the work screen's own flow (the left column's
 * foot, under the schedule) — never floating over the LIVE column's grid,
 * where the operator glances for the next cue. And once the first thing has
 * actually gone live, it folds itself back: onboarding served its moment.
 */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test } from "vitest";
import { FirstStepsPanel } from "@renderer/components/pages/welcome/FirstStepsPanel";
import { I18nProvider } from "@renderer/lib/i18n/i18n-provider";
import { useSettingsStore } from "@renderer/stores/settings.store";
import { DEFAULT_SETTINGS } from "@shared/types/settings";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const roots: Root[] = [];
const hosts: HTMLElement[] = [];

function mount(): HTMLElement {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  act(() =>
    root.render(createElement(I18nProvider, { locale: "es", children: createElement(FirstStepsPanel) })),
  );
  return host;
}

beforeEach(() => {
  useSettingsStore.setState({
    settings: {
      ...DEFAULT_SETTINGS,
      "welcome.firstStepsOpen": true,
      "welcome.firstStepsDone": [],
    },
  });
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  for (const host of hosts.splice(0)) host.remove();
});

test("the checklist is docked in the flow, not fixed over the LIVE grid", () => {
  const host = mount();
  const panel = host.querySelector('[role="complementary"]');
  expect(panel, "the first-steps complementary panel").not.toBeNull();
  expect(panel!.className).not.toContain("fixed");
  expect(panel!.className).not.toContain("right-4");
});

test("after the first successful GO LIVE the checklist folds itself", async () => {
  const host = mount();
  const expand = [...host.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === "Mostrar");
  expect(expand, "the expand button").toBeDefined();
  await act(async () => {
    expand!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await Promise.resolve();
  });
  // Expanded: every step is listed.
  expect(host.querySelectorAll("ol li").length).toBeGreaterThan(1);

  await act(async () => {
    useSettingsStore.setState({
      settings: {
        ...DEFAULT_SETTINGS,
        "welcome.firstStepsOpen": true,
        "welcome.firstStepsDone": ["preview", "live"],
      },
    });
    await Promise.resolve();
  });
  // Folded again: only the next step is listed.
  expect(host.querySelectorAll("ol li")).toHaveLength(1);
});
