/**
 * The «Presentaciones» tab reads the decks of the whole view in one go, and again half a second after one of them
 * finishes. That pending read kept the folder it was asked for: with another folder opened meanwhile, the old one's
 * answer was the last to land and every tile of the new one lost its picture.
 */
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import { MediaBrowser } from "@renderer/components/pages/resources/media-browser";
import { I18nProvider } from "@renderer/lib/i18n/i18n-provider";
import { useDeckStore } from "@renderer/stores/deck.store";
import { folderAssetsKey, useLibraryStore } from "@renderer/stores/library.store";
import type { MediaAsset } from "@shared/types/media";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const deck = (id: number) =>
  ({ id, kind: "ppt", name: `Himno ${id}.pptx`, path: `/decks/${id}.pptx`, missingSince: null }) as unknown as MediaAsset;

test("a deck that finishes in one folder does not take the thumbnails off the next one opened", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const decksOf: Record<string, MediaAsset[]> = { "/a": [deck(1)], "/b": [deck(2)] };
  const invoke = vi.fn((channel: string, req: unknown) => {
    if (channel === "deck:statuses") {
      const { assetIds } = req as { assetIds: number[] };
      const statuses = assetIds.map((id) => [id, { status: "ready", slideCount: 1, thumbUrl: `worship://deck/${id}/1`, modelUrl: null }]);
      return Promise.resolve({ ok: true, data: Object.fromEntries(statuses) as unknown });
    }
    const folder = (req as { path?: string; folderPath?: string } | undefined)?.folderPath ?? "";
    return Promise.resolve({ ok: true, data: decksOf[folder] ?? null });
  });
  (window as unknown as { worship: unknown }).worship = { invoke, on: () => () => {} };
  globalThis.ResizeObserver = class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  };
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 400 });
  HTMLElement.prototype.scrollTo = () => undefined;
  useLibraryStore.setState((state) => ({
    activeView: { ...state.activeView, ppt: "/a" },
    folderAssets: { [folderAssetsKey("ppt", "/a")]: decksOf["/a"]!, [folderAssetsKey("ppt", "/b")]: decksOf["/b"]! },
    refreshFolder: () => Promise.resolve(),
  }));

  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
  act(() =>
    root.render(createElement(I18nProvider, { locale: "es", children: createElement(MediaBrowser, { active: true, kind: "ppt" }) })),
  );
  await wait(0);
  const pictures = () => [...host.querySelectorAll("img")].map((img) => img.getAttribute("src"));
  expect(pictures()).toEqual(["worship://deck/1/1"]);

  act(() => useDeckStore.setState((state) => ({ readyEpoch: state.readyEpoch + 1 }))); // a deck of /a finished
  await wait(100);
  act(() => useLibraryStore.setState((state) => ({ activeView: { ...state.activeView, ppt: "/b" } })));
  await wait(0);
  expect(pictures()).toEqual(["worship://deck/2/1"]);
  await wait(1000);
  expect(pictures(), "half a second later").toEqual(["worship://deck/2/1"]);

  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});
