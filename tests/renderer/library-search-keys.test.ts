/**
 * The keys of a library tab's search box, the same in Media, Songs and Functions (2026-12-22 audit, UX-10): Enter
 * takes the first match to PREVIEW, ↓ ↑ walk the others, and a new search starts from the top again. The real
 * `LibraryFilterBar`, mounted.
 */
import { act, createElement, useState } from "react";
import { createRoot } from "react-dom/client";
import { expect, test } from "vitest";
import { I18nProvider } from "@renderer/lib/i18n/i18n-provider";
import { LibraryFilterBar } from "@renderer/components/shared/library-filter-bar";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const picked: number[] = [];

function Bar() {
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<number | null>(30);
  return createElement(LibraryFilterBar<"name">, {
    chosen,
    onChoose: (id) => {
      picked.push(id);
      setChosen(id);
    },
    onQueryChange: setQuery,
    onSortChange: () => undefined,
    query,
    results: [{ id: 10 }, { id: 20 }, { id: 30 }],
    searchLabel: "Buscar",
    sort: "name",
    sortHint: "Orden",
    sortOptions: [{ label: "Nombre", value: "name" }],
  });
}

test("Enter takes the first match, the arrows walk the rest, a new search starts over", () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() => root.render(createElement(I18nProvider, { locale: "es", children: createElement(Bar) })));
  const input = host.querySelector("input")!;
  const press = (key: string) => {
    picked.length = 0;
    act(() => void input.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })));
    return [...picked];
  };
  const type = (value: string) =>
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });

  // 30 is what PREVIEW held before searching: the first match, not that one.
  type("a");
  expect(press("Enter")).toEqual([10]);
  expect(press("Enter")).toEqual([]);
  expect(press("ArrowDown")).toEqual([20]);
  expect(press("ArrowDown")).toEqual([30]);
  expect(press("ArrowDown")).toEqual([]);
  expect(press("ArrowUp")).toEqual([20]);
  type("ab");
  expect(press("ArrowDown")).toEqual([10]);
  type("abc");
  expect(press("ArrowUp")).toEqual([30]);
  act(() => root.unmount());
  host.remove();
});
