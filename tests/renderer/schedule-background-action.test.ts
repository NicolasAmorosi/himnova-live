/**
 * Assigning a song's background was an invisible gesture: drop a media file
 * on the MIDDLE of the row (the outer 8px insert a new row instead), a thing
 * nobody discovers on purpose. A song row without a background now says so
 * with a button that opens the file picker; dragging still works as the
 * accelerator it always was.
 */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ScheduleRow } from "@renderer/components/pages/schedule/schedule-row";
import { SchedulePanel } from "@renderer/components/pages/schedule/SchedulePanel";
import { I18nProvider } from "@renderer/lib/i18n/i18n-provider";
import { useLibraryStore } from "@renderer/stores/library.store";
import { usePreviewStore } from "@renderer/stores/preview.store";
import { useProgramStore } from "@renderer/stores/program.store";
import type { MediaAsset } from "@shared/types/media";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
Element.prototype.scrollIntoView = () => undefined;

const roots: Root[] = [];
const hosts: HTMLElement[] = [];
const initialProgram = useProgramStore.getState();
const initialLibrary = useLibraryStore.getState();

function mount(node: React.ReactNode): HTMLElement {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(node));
  return host;
}

const bgAsset: MediaAsset = {
  id: 99,
  kind: "image",
  name: "bg.png",
  ext: "png",
  path: "/media/bg.png",
  sizeBytes: 1,
  mtimeMs: 1,
  durationMs: null,
  linkedAudioPath: null,
  inLibrary: true,
  missingSince: null,
  createdAt: 0,
  updatedAt: 0,
};

beforeEach(() => {
  (window as unknown as { worship: unknown }).worship = {
    invoke: (channel: string, req: { id?: number }) =>
      Promise.resolve({
        ok: true,
        data:
          channel === "files:pick"
            ? ["/media/bg.png"]
            : channel === "library:add"
              ? [bgAsset]
              : channel === "library:get" || channel === "library:check"
                ? { ...bgAsset, id: req?.id ?? 99 }
                : null,
      }),
    on: () => () => {},
  };
  useProgramStore.setState(initialProgram, true);
  useLibraryStore.setState(initialLibrary, true);
  usePreviewStore.getState().clear();
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  for (const host of hosts.splice(0)) host.remove();
});

test("a song row without a background offers a visible set-background button", async () => {
  const onSetBackground = vi.fn();
  const host = mount(
    createElement(I18nProvider, {
      locale: "es",
      children: createElement(ScheduleRow, {
        active: false,
        backgroundDrop: false,
        dragOver: false,
        index: 0,
        item: { id: 10, position: 10, kind: "song", songId: 7, title: null },
        onClick: () => {},
        onDoubleClick: () => {},
        onDragStart: () => {},
        onRemoveBackground: () => {},
        onSetBackground,
        selected: false,
      }),
    }),
  );
  const button = [...host.querySelectorAll("button")].find((b) => b.textContent?.includes("Poner fondo"));
  expect(button, "a visible «Poner fondo» button on the song row").toBeDefined();
  await act(async () => {
    button!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await Promise.resolve();
  });
  expect(onSetBackground).toHaveBeenCalledTimes(1);
});

test("the panel's button picks a file, adds it to the library and assigns it", async () => {
  useProgramStore.setState({
    items: [{ id: 10, position: 10, kind: "song", songId: 7, title: null }],
    currentProgramId: 5,
    currentProgramName: "Culto",
    dirty: false,
    selectedIndex: null,
    activeIndex: null,
  });
  const host = mount(
    createElement(I18nProvider, { locale: "es", children: createElement(SchedulePanel) }),
  );
  const button = [...host.querySelectorAll("button")].find((b) => b.textContent?.includes("Poner fondo"));
  expect(button, "the panel's set-background button").toBeDefined();
  await act(async () => {
    button!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await Promise.resolve();
  });
  await vi.waitFor(() =>
    expect(useProgramStore.getState().items[0]).toMatchObject({ backgroundAssetId: 99 }),
  );
});
