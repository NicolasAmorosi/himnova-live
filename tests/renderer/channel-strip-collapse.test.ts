/**
 * The stereo strip beside a monitor is 48px of meter and fader that a small
 * booth screen cannot spare all service long — but its mute and its level
 * must never be more than visible. Collapsed, the strip is a rail with the
 * mute button and the level said in dB; expanded, the fader's level is said
 * in dB in the open too, not only in a hover title.
 */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { ChannelStrip } from "@renderer/components/ui/channel-strip";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
// jsdom canvas has no 2d context; the meter already tolerates that.
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const roots: Root[] = [];
const hosts: HTMLElement[] = [];

function mount(props: Record<string, unknown>): HTMLElement {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  act(() =>
    root.render(
      createElement(ChannelStrip, {
        label: "Sonido de EN VIVO",
        muted: false,
        muteLabel: "Silenciar EN VIVO",
        onChange: () => {},
        onToggleMute: () => {},
        output: null,
        subscribeLevels: () => () => {},
        value: 0.5,
        volumeLabel: "Volumen general de EN VIVO",
        ...props,
      }),
    ),
  );
  return host;
}

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  for (const host of hosts.splice(0)) host.remove();
});

test("expanded, the level is said in dB in the open and the strip offers to collapse", async () => {
  const onToggleCollapsed = vi.fn();
  const host = mount({ collapseLabel: "Achicar la tira", expandLabel: "Expandir la tira", onToggleCollapsed });
  expect(host.textContent).toContain("dB");
  const toggle = [...host.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === "Achicar la tira");
  expect(toggle, "the collapse button").toBeDefined();
  await act(async () => {
    toggle!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await Promise.resolve();
  });
  expect(onToggleCollapsed).toHaveBeenCalledTimes(1);
});

test("collapsed, only mute, the dB readout and expand remain", () => {
  const host = mount({
    collapseLabel: "Achicar la tira",
    collapsed: true,
    expandLabel: "Expandir la tira",
    onToggleCollapsed: () => {},
  });
  expect(host.querySelector('input[type="range"]')).toBeNull();
  expect(host.textContent).toContain("dB");
  const expand = [...host.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === "Expandir la tira");
  expect(expand, "the expand button").toBeDefined();
  const mute = [...host.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === "Silenciar EN VIVO");
  expect(mute, "the mute button stays").toBeDefined();
});
