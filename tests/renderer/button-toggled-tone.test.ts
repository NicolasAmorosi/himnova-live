/**
 * In the dark theme the accent fill is gold and the warning fill is amber —
 * two warm fills encoding opposite states («on» vs «covered, the room sees
 * nothing»). The warning tone is therefore drawn by FORM, not hue: a hollow
 * amber outline, where accent-on stays a solid fill. No state in the TopBar
 * is told apart by colour alone anymore.
 */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { Button } from "@renderer/components/ui/button";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  for (const host of hosts.splice(0)) host.remove();
});

function classTokens(el: Element): string[] {
  return el.className.split(/\s+/).filter(Boolean);
}

test("a warning-toggled button is a hollow outline, not an amber fill", () => {
  const host = mount(
    createElement(Button, { toggled: true, toggledTone: "warning", variant: "outline" }, "NEGRO"),
  );
  const tokens = classTokens(host.querySelector("button")!);
  expect(tokens).toContain("text-warning-ink");
  expect(tokens).toContain("border-warning");
  expect(tokens).not.toContain("bg-warning");
});

test("an accent-toggled button stays a solid fill", () => {
  const host = mount(
    createElement(Button, { toggled: true, toggledTone: "accent", variant: "outline" }, "On"),
  );
  const tokens = classTokens(host.querySelector("button")!);
  expect(tokens).toContain("bg-accent");
});
