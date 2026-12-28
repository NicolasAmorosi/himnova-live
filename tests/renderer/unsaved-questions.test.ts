/**
 * Two questions about what would be lost, asked where the operator acts (2026-12-22), and what each did when things
 * changed under it (review of 2026-12-27): the restore of a copy, with something gone live while it was open, and
 * «Guardar y abrir», with the schedule refused after the row's details were saved.
 */
import { act, createElement, type FunctionComponent } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test } from "vitest";
import { ProgramsModal } from "@renderer/components/pages/programs/ProgramsModal";
import { BackupsSection } from "@renderer/components/pages/settings/sections/backups-section";
import { I18nProvider } from "@renderer/lib/i18n/i18n-provider";
import { useProgramStore } from "@renderer/stores/program.store";
import { useProjectionStore } from "@renderer/stores/projection.store";
import type { ProgramSummary } from "@shared/types/program";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const program = (id: number, name: string): ProgramSummary => ({
  id, name, notes: null, favorite: false, createdAt: 1, updatedAt: 1, lastOpenedAt: null, sortOrder: id, itemCount: 0,
});
const initialPrograms = useProgramStore.getState();
const initialProjection = useProjectionStore.getState();

let host: HTMLDivElement;
let root: Root;
let calls: string[];
/** What main answers on each channel; anything else is `null`. */
let answers: Record<string, (req: never) => unknown>;

beforeEach(() => {
  calls = [];
  answers = {};
  Element.prototype.scrollIntoView = () => undefined;
  (window as unknown as { worship: unknown }).worship = {
    invoke: (channel: string, req: never) => {
      calls.push(channel);
      const data = answers[channel]?.(req) ?? null;
      return Promise.resolve(data instanceof Error ? { ok: false, error: { code: "DB", message: data.message } } : { ok: true, data });
    },
    on: () => () => undefined,
  };
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  useProgramStore.setState(initialPrograms, true);
  useProjectionStore.setState(initialProjection, true);
});

const settle = (run: () => void) =>
  act(async () => {
    run();
    for (let i = 0; i < 20; i++) await Promise.resolve();
  });
const show = <P extends object>(view: FunctionComponent<P>, props: P) =>
  settle(() => root.render(createElement(I18nProvider, { locale: "es", children: createElement(view, props) })));
const button = (name: string) =>
  [...document.querySelectorAll("button")].filter((el) => el.textContent?.trim() === name).at(-1);
const press = (name: string) => settle(() => button(name)!.click());

test("restoring a copy: what went live with the dialog open is said before anything restarts", async () => {
  answers["backups:list"] = () => [{ path: "/a.db", kind: "daily", takenAt: 1, programs: 1, songs: 1 }];
  await show(BackupsSection, {});
  await press("Restaurar…");
  expect(document.body.textContent).not.toContain("Hay contenido en el proyector");

  act(() => useProjectionStore.setState({ presentationOpen: true, base: { kind: "image", assetId: 1 } as never }));
  await press("Restaurar y reiniciar");
  expect(calls).not.toContain("backups:restore");
  expect(document.body.textContent).toContain("Hay contenido en el proyector");

  await press("Restaurar y reiniciar");
  expect(calls).toContain("backups:restore");
});

test("«Guardar y abrir» with the schedule refused still offers to save it, not only to lose it", async () => {
  const [a, b] = [program(1, "Culto A"), program(2, "Culto B")];
  let refuse = true;
  answers = {
    "programs:list": () => [a, b],
    "programs:peek": () => ({ ...a, items: [] }),
    "programs:updateMeta": () => ({ ...a, notes: "x" }),
    "programs:save": () => (refuse ? new Error("disk full") : { ...a, notes: "x", items: [] }),
    "programs:load": () => ({ ...a, notes: "x", items: [] }),
  };
  useProgramStore.getState().addItem({ kind: "song", songId: 1, title: null });
  useProgramStore.setState({ currentProgramId: 1, currentProgramName: "Culto A" });
  await show(ProgramsModal, { onOpenChange: () => undefined, open: true });
  const notes = document.querySelector("textarea")!;
  await settle(() => {
    Reflect.set(HTMLTextAreaElement.prototype, "value", "x", notes);
    notes.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await press("Abrir");
  await press("Guardar y abrir");
  expect(calls).toContain("programs:updateMeta");
  expect(button("Guardar y abrir"), "still there to save").toBeDefined();

  refuse = false;
  await press("Guardar y abrir");
  expect(calls.filter((channel) => channel === "programs:updateMeta"), "the details are not saved twice").toHaveLength(1);
  expect(calls).toContain("programs:load");
});
