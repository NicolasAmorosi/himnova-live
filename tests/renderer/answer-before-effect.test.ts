/**
 * Two hooks draw what a cache of their module holds and ask for it in an effect when it is missing. The answer to
 * someone else's request can land after the render that missed it and before that effect: the effect then found the
 * cache full and did nothing, and nobody drew the component again, so a schedule row had no name, and the font list
 * was loading, until something else moved. Only a push or a timer leaves that gap (a click runs its effects at once),
 * so React runs on its own scheduler here, and the answer lands in the commit.
 */
import { createElement, useLayoutEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { useLocalFonts } from "@renderer/lib/hooks/use-local-fonts";
import { useMediaAsset } from "@renderer/lib/hooks/use-media-asset";

let roots: Root[];

beforeEach(() => {
  roots = [];
});

afterEach(() => {
  for (const root of roots) root.unmount();
});

/** Draws `useValue` in a tree of its own; `onCommit` runs with the first commit, before the passive effects. */
function draw<T>(useValue: () => T, onCommit: () => void = () => undefined): () => T {
  let value!: T;
  function Consumer() {
    useLayoutEffect(onCommit, []);
    value = useValue();
    return null;
  }
  const root = createRoot(document.createElement("div"));
  roots.push(root);
  root.render(createElement(Consumer));
  return () => value;
}

/** The first consumer has drawn and asked. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 30));

test("a file's name asked for by another row", async () => {
  let answer!: (value: unknown) => void;
  const invoke = vi.fn(() => new Promise((resolve) => (answer = resolve)));
  (window as unknown as { worship: unknown }).worship = { invoke, on: () => () => {} };
  draw(() => useMediaAsset(7));
  await settled();
  const second = draw(
    () => useMediaAsset(7)?.name,
    () => answer({ ok: true, data: { id: 7, name: "Himno.mp4" } }),
  );
  await vi.waitFor(() => expect(second()).toBe("Himno.mp4"));
  expect(invoke, "one request for both").toHaveBeenCalledTimes(1);
});

test("the font list asked for by another field", async () => {
  let answer!: (fonts: unknown[]) => void;
  window.queryLocalFonts = () => new Promise((resolve) => (answer = resolve as typeof answer));
  draw(() => useLocalFonts(true));
  await settled();
  const second = draw(
    () => useLocalFonts(true).status,
    () => answer([]),
  );
  await vi.waitFor(() => expect(second()).toBe("ready"));
});
