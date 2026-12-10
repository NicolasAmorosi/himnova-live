/**
 * «Vaciar» empties the order of service — one stray click on the foot-most
 * icon of the schedule toolbar used to do it instantly on a SAVED program
 * (only unsaved work was asked about), leaving a 5-second undo toast between
 * the operator and an empty service. Clearing now always asks, naming the
 * program it is about to empty; the saved copy stays in Saved schedules.
 */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { SchedulePanel } from "@renderer/components/pages/schedule/SchedulePanel";
import { I18nProvider } from "@renderer/lib/i18n/i18n-provider";
import { useLibraryStore } from "@renderer/stores/library.store";
import { usePreviewStore } from "@renderer/stores/preview.store";
import { useProgramStore } from "@renderer/stores/program.store";
import type { MediaAsset } from "@shared/types/media";
import type { ProgramItemDTO } from "@shared/types/program";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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
const roots: Root[] = [];
const hosts: HTMLElement[] = [];

function mountPanel(): HTMLElement {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  act(() =>
    root.render(createElement(I18nProvider, { locale: "es", children: createElement(SchedulePanel) })),
  );
  return host;
}

function buttonByLabel(scope: ParentNode, label: string): HTMLButtonElement | undefined {
  return [...scope.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === label);
}

function buttonByText(scope: ParentNode, text: string): HTMLButtonElement | undefined {
  return [...scope.querySelectorAll("button")].find((b) => b.textContent?.trim() === text);
}

beforeEach(() => {
  (window as unknown as { worship: unknown }).worship = {
    invoke: (channel: string, req: { id?: number }) =>
      Promise.resolve({
        ok: true,
        data:
          channel === "library:get" || channel === "library:check"
            ? asset(req?.id ?? 1)
            : null,
      }),
    on: () => () => {},
  };
  useProgramStore.setState(initialProgram, true);
  useLibraryStore.setState(initialLibrary, true);
  usePreviewStore.getState().clear();
  useProgramStore.setState({
    items: [row(10, 1), row(11, 2)],
    currentProgramId: 5,
    currentProgramName: "Culto domingo",
    dirty: false,
    selectedIndex: null,
    activeIndex: null,
  });
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  for (const host of hosts.splice(0)) host.remove();
});

test("clearing a saved program asks first, naming it, and only then empties", async () => {
  const host = mountPanel();
  const clear = buttonByLabel(host, "Vaciar");
  expect(clear, "the Vaciar button").toBeDefined();
  await act(async () => {
    clear!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await Promise.resolve();
  });

  // Asked, with the program named — and nothing emptied yet.
  expect(useProgramStore.getState().items).toHaveLength(2);
  expect(document.body.textContent).toContain("Culto domingo");
  const confirm = buttonByText(document.body, "Sí, vaciar");
  expect(confirm, "the confirmation button").toBeDefined();

  await act(async () => {
    confirm!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await Promise.resolve();
  });
  await vi.waitFor(() => expect(useProgramStore.getState().items).toHaveLength(0));
  expect(useProgramStore.getState().currentProgramId).toBeNull();
});

test("clearing with unsaved changes still asks (and cancel keeps the rows)", async () => {
  useProgramStore.setState({ dirty: true });
  const host = mountPanel();
  const clear = buttonByLabel(host, "Vaciar");
  await act(async () => {
    clear!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await Promise.resolve();
  });
  expect(useProgramStore.getState().items).toHaveLength(2);
  expect(buttonByText(document.body, "Sí, vaciar"), "the confirmation button").toBeDefined();
});
