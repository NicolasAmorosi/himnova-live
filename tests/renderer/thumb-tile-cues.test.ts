/**
 * A tile that is on the projector must not rely on colour alone to say so:
 * in PREVIEW its red ring read as "selected here" while the actual preview
 * cursor sat elsewhere teal. PREVIEW tiles therefore mark the live one with
 * a dot and the word LIVE and keep the ring for selection; the LIVE grid
 * keeps the full ring. Verse tile text also holds an accessible floor
 * (13px) instead of the 11px counter size.
 */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { ThumbTile } from "@renderer/components/ui/thumb-tile";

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

test("in PREVIEW the live tile is marked with the word LIVE, not a red ring", () => {
  const host = mount(
    createElement(ThumbTile, {
      index: 3,
      live: true,
      liveCue: "dot",
      liveLabel: "LIVE",
      src: "worship://asset/1",
      title: "Slide 3",
    }),
  );
  const tile = host.querySelector("button")!;
  expect(tile.textContent).toContain("LIVE");
  expect(tile.className).not.toContain("border-on-air");
  expect(tile.className).not.toContain("ring-on-air");
});

test("in the LIVE grid the live tile keeps the full on-air ring", () => {
  const host = mount(
    createElement(ThumbTile, {
      index: 3,
      live: true,
      selected: true,
      src: "worship://asset/1",
      title: "Slide 3",
    }),
  );
  const tile = host.querySelector("button")!;
  expect(tile.className).toContain("border-on-air");
});

test("verse text on a tile is at the 13px floor, not the 11px counter size", () => {
  const host = mount(
    createElement(ThumbTile, {
      index: 16,
      text: "Porque de tal manera amó Dios al mundo",
    }),
  );
  const verse = [...host.querySelectorAll("span")].find(
    (s) => s.className.includes("line-clamp-5") && s.textContent?.includes("Porque de tal manera"),
  );
  expect(verse, "the verse text element").toBeDefined();
  expect(verse!.className).toContain("text-[0.8125rem]");
  expect(verse!.className).not.toContain("text-2xs");
});
