/**
 * A chapter's verses as one-line rows are identified by their first few
 * words plus an ellipsis — two verses with similar openings are
 * indistinguishable without previewing each. Verse rows wrap to two lines
 * so the reference's neighbours actually read differently.
 */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { ListRow } from "@renderer/components/ui/list-row";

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

test("a two-line row wraps its text to two lines instead of truncating", () => {
  const host = mount(
    createElement(
      "ul",
      null,
      createElement(ListRow, { children: "Porque de tal manera amó Dios al mundo que ha dado a su Hijo unigénito", index: 16, twoLine: true }),
    ),
  );
  const label = [...host.querySelectorAll("li span")].find((s) => s.textContent?.includes("Porque de tal manera"));
  expect(label, "the row's text element").toBeDefined();
  expect(label!.className).toContain("line-clamp-2");
  expect(label!.className).not.toContain("truncate");
});

test("a plain row still truncates to one line", () => {
  const host = mount(
    createElement("ul", null, createElement(ListRow, { children: "Porque de tal manera amó Dios al mundo", index: 16 })),
  );
  const label = [...host.querySelectorAll("li span")].find((s) => s.textContent?.includes("Porque de tal manera"));
  expect(label!.className).toContain("truncate");
});
