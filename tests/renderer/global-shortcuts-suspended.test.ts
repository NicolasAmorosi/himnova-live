/**
 * While a modal or full-screen editor is open, global shortcuts are suspended —
 * except the emergency cover. If something wrong appears on the projector while
 * the operator is editing a theme mid-service, BLACK/LOGO must still work (and
 * the editor bar must offer them as plain buttons), without letting Enter or
 * arrows act on the projector behind the editor, and without stealing keystrokes
 * from a text field the operator is typing in.
 */
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { useGlobalShortcuts } from "@renderer/lib/hooks/use-global-shortcuts";
import { LiveIndicator } from "@renderer/components/shared/editor-screen/LiveIndicator";
import { I18nProvider } from "@renderer/lib/i18n/i18n-provider";
import { previewAsset } from "@renderer/lib/actions/preview";
import { useDisplayStore } from "@renderer/stores/display.store";
import { usePreviewStore } from "@renderer/stores/preview.store";
import { useProjectionStore } from "@renderer/stores/projection.store";
import type { DeckSlide } from "@shared/types/deck";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const initial = useProjectionStore.getState();
const roots: Root[] = [];
const hosts: HTMLElement[] = [];

function Harness() {
  useGlobalShortcuts(true);
  return null;
}

function mount(node: ReactNode): HTMLElement {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(node));
  return host;
}

function press(key: string, target?: HTMLElement): void {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
  act(() => {
    (target ?? window).dispatchEvent(event);
  });
}

beforeEach(() => {
  (window as unknown as { worship: unknown }).worship = {
    invoke: () => Promise.resolve(null),
    on: () => () => {},
  };
  useProjectionStore.setState(initial, true);
  useDisplayStore.setState({
    openIfNeeded: () => {
      useProjectionStore.setState({ presentationOpen: true });
      return Promise.resolve();
    },
  });
  usePreviewStore.getState().clear();
  useProjectionStore.getState().setBase({ kind: "image", assetId: 1 });
  useProjectionStore.setState({ presentationOpen: true });
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  for (const host of hosts.splice(0)) host.remove();
});

test("B covers the projector with BLACK while a modal suspends the shortcuts", async () => {
  mount(createElement(Harness));
  press("b");
  await vi.waitFor(() => expect(useProjectionStore.getState().overlay).toBe("black"));
});

test("L covers the projector with LOGO while a modal suspends the shortcuts", async () => {
  mount(createElement(Harness));
  press("l");
  await vi.waitFor(() => expect(useProjectionStore.getState().overlay).toBe("logo"));
});

test("the remote blank-screen key covers with BLACK while suspended", async () => {
  mount(createElement(Harness));
  press(".");
  await vi.waitFor(() => expect(useProjectionStore.getState().overlay).toBe("black"));
});

test("Enter still does not send PREVIEW live while suspended", async () => {
  previewAsset(2, "image");
  mount(createElement(Harness));
  press("Enter");
  await vi.waitFor(() => expect(usePreviewStore.getState().target).not.toBeNull());
  expect(useProjectionStore.getState().base).toMatchObject({ kind: "image", assetId: 1 });
});

test("typing B in a text field does not cover the projector", async () => {
  mount(createElement(Harness));
  const input = document.createElement("input");
  document.body.append(input);
  hosts.push(input);
  press("b", input);
  // Even after the async toggle would have settled, nothing was covered.
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(useProjectionStore.getState().overlay).toBe("none");
});

test("the editor bar offers BLACK and LOGO as buttons that cover the projector", async () => {
  const host = mount(
    createElement(I18nProvider, { locale: "es", children: createElement(LiveIndicator) }),
  );
  const byText = (text: string) =>
    [...host.querySelectorAll("button")].find((b) => b.textContent?.trim() === text);
  const black = byText("NEGRO");
  const logo = byText("LOGO");
  expect(black, "a BLACK button in the editor bar").toBeDefined();
  expect(logo, "a LOGO button in the editor bar").toBeDefined();
  await act(async () => {
    black!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await Promise.resolve();
  });
  expect(useProjectionStore.getState().overlay).toBe("black");
  await act(async () => {
    logo!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await Promise.resolve();
  });
  expect(useProjectionStore.getState().overlay).toBe("logo");
});

test("arrow keys still do not step the live deck while suspended", () => {
  const slides = [1, 2].map((index) => ({
    index,
    url: `worship://deck/9/${index}`,
    thumbUrl: "t",
    modelUrl: null,
    advanceAfterMs: null,
    transition: null,
  })) as DeckSlide[];
  const store = useProjectionStore.getState();
  store.setLiveDeck({
    assetId: 9,
    deckId: 9,
    slides,
    soundtrack: null,
    sounds: [],
    videos: [],
    cumulativeMs: [0, 1000, 2000],
    autoAdvance: false,
  });
  store.setBase({ kind: "deck", assetId: 9, slideIndex: 1 });
  mount(createElement(Harness));
  press("ArrowRight");
  expect(useProjectionStore.getState().base).toMatchObject({ kind: "deck", slideIndex: 1 });
});
