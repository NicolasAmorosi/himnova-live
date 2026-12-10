/**
 * The primary selection lists are keyboard lists, not just click targets:
 * one Tab stop for the whole list (the selected row), arrows move the
 * selection and the focus with it, Enter activates. Rows stay plain list
 * items with `aria-current` — the same semantics VirtualGrid's roving tiles
 * use, so the E2E locators and screen readers see one dialect everywhere.
 * The handler preventDefaults what it answers, so the global shortcuts do
 * not fire a second action on the same keypress.
 */
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ListRow } from "@renderer/components/ui/list-row";
import { useRovingList } from "@renderer/lib/hooks/use-roving-list";
import { SchedulePanel } from "@renderer/components/pages/schedule/SchedulePanel";
import { I18nProvider } from "@renderer/lib/i18n/i18n-provider";
import { useLibraryStore } from "@renderer/stores/library.store";
import { usePreviewStore } from "@renderer/stores/preview.store";
import { useProgramStore } from "@renderer/stores/program.store";
import type { MediaAsset } from "@shared/types/media";
import type { ProgramItemDTO } from "@shared/types/program";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
// jsdom has no scrollIntoView; ScheduleRow uses it to follow the selection.
Element.prototype.scrollIntoView = () => undefined;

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

const onActivate = vi.fn();

function HarnessList() {
  const [selected, setSelected] = useState(0);
  const { onKeyDown, tabIndexFor } = useRovingList({
    count: 3,
    selectedIndex: selected,
    onSelect: setSelected,
    onActivate,
  });
  return createElement(
    "ul",
    { "aria-label": "test list", onKeyDown, role: "listbox" },
    [0, 1, 2].map((index) =>
      createElement(
        ListRow,
        {
          "data-roving-index": index,
          key: index,
          onClick: () => setSelected(index),
          selected: selected === index,
          tabIndex: tabIndexFor(index),
        } as never,
        `Row ${index}`,
      ),
    ),
  );
}

function pressOn(element: Element, key: string): void {
  act(() => {
    element.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  });
}

beforeEach(() => {
  onActivate.mockClear();
});

test("only the selected row is a tab stop, and rows are announced as options", () => {
  const host = mount(createElement(HarnessList));
  const rows = [...host.querySelectorAll("li")];
  expect(rows).toHaveLength(3);
  for (const [i, row] of rows.entries()) {
    expect(row.getAttribute("role")).toBeNull();
    expect(row.getAttribute("aria-current")).toBe(i === 0 ? "true" : null);
    expect((row as HTMLElement).tabIndex).toBe(i === 0 ? 0 : -1);
  }
});

test("ArrowDown moves the selection and the focus to the next row", () => {
  const host = mount(createElement(HarnessList));
  const rows = [...host.querySelectorAll("li")];
  pressOn(rows[0]!, "ArrowDown");
  expect(rows[1]!.getAttribute("aria-current")).toBe("true");
  expect((rows[1] as HTMLElement).tabIndex).toBe(0);
  expect(document.activeElement).toBe(rows[1]);

  pressOn(document.activeElement!, "ArrowUp");
  expect(rows[0]!.getAttribute("aria-current")).toBe("true");
  expect(document.activeElement).toBe(rows[0]);
});

test("Enter on a focused row activates it", () => {
  const host = mount(createElement(HarnessList));
  const rows = [...host.querySelectorAll("li")];
  pressOn(rows[0]!, "Enter");
  expect(onActivate).toHaveBeenCalledTimes(1);
});

// --- The schedule panel wiring (the same hook on the real list) ---

const asset = (id: number): MediaAsset => ({
  id,
  kind: "image",
  name: `asset ${id}`,
  ext: "png",
  path: `/media/${id}`,
  sizeBytes: 1,
  mtimeMs: 1,
  durationMs: null,
  linkedAudioPath: null,
  inLibrary: true,
  missingSince: null,
  createdAt: 0,
  updatedAt: 0,
});
const row = (id: number, mediaAssetId: number): ProgramItemDTO => ({
  id,
  position: id,
  kind: "media",
  mediaAssetId,
  title: null,
});
const initialProgram = useProgramStore.getState();
const initialLibrary = useLibraryStore.getState();

test("schedule rows: one tab stop, arrows move the schedule selection", () => {
  (window as unknown as { worship: unknown }).worship = {
    invoke: (channel: string, req: { id?: number }) =>
      Promise.resolve({
        ok: true,
        data: channel === "library:get" || channel === "library:check" ? asset(req?.id ?? 1) : null,
      }),
    on: () => () => {},
  };
  useProgramStore.setState(initialProgram, true);
  useLibraryStore.setState(initialLibrary, true);
  usePreviewStore.getState().clear();
  useProgramStore.setState({
    items: [row(10, 1), row(11, 2), row(12, 1)],
    currentProgramId: 5,
    currentProgramName: "Culto",
    dirty: false,
    selectedIndex: 0,
    activeIndex: null,
  });

  const host = mount(
    createElement(I18nProvider, { locale: "es", children: createElement(SchedulePanel) }),
  );
  const rows = [...host.querySelectorAll("li[data-index]")];
  expect(rows).toHaveLength(3);
  expect(rows[0]!.getAttribute("role")).toBeNull();
  expect(rows[0]!.getAttribute("aria-current")).toBe("true");
  expect((rows[0] as HTMLElement).tabIndex).toBe(0);
  expect((rows[1] as HTMLElement).tabIndex).toBe(-1);

  pressOn(rows[0]!, "ArrowDown");
  expect(useProgramStore.getState().selectedIndex).toBe(1);
  expect(document.activeElement).toBe(rows[1]);
});
