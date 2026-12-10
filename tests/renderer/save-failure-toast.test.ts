/**
 * A failed save must not evaporate in five seconds with no cause and no way
 * back: the toast says WHY (main's reason), carries a Retry that re-runs the
 * same save, and stays until the save lands or the operator dismisses it.
 * Schedule saving is the Sunday-critical case.
 */
import { beforeEach, expect, test, vi } from "vitest";
import { saveCurrentProgram } from "@renderer/lib/actions/programs";
import { useProgramStore } from "@renderer/stores/program.store";
import { useToastStore } from "@renderer/stores/toast.store";
import type { ProgramItemDTO } from "@shared/types/program";

const row = (id: number, mediaAssetId: number): ProgramItemDTO => ({
  id,
  position: id,
  kind: "media",
  mediaAssetId,
  title: null,
});

const initialProgram = useProgramStore.getState();
let saveCalls = 0;
let saveFails = true;

function invoke(channel: string): Promise<unknown> {
  switch (channel) {
    case "programs:save":
      saveCalls += 1;
      return saveFails
        ? Promise.reject(new Error("disk full"))
        : Promise.resolve({ ok: true, data: { id: 5, name: "Culto domingo" } });
    case "programs:load":
      return Promise.resolve({
        ok: true,
        data: { id: 5, name: "Culto domingo", notes: "", favorite: false, items: [row(10, 1)] },
      });
    default:
      return Promise.resolve({ ok: true, data: null });
  }
}

beforeEach(() => {
  saveCalls = 0;
  saveFails = true;
  (window as unknown as { worship: unknown }).worship = { invoke, on: () => () => {} };
  useProgramStore.setState(initialProgram, true);
  useProgramStore.setState({
    items: [row(10, 1)],
    currentProgramId: 5,
    currentProgramName: "Culto domingo",
    currentProgramNotes: "",
    dirty: true,
    selectedIndex: null,
    activeIndex: null,
  });
  useToastStore.setState({ toasts: [] });
});

test("a failed save says why, stays, and offers a retry", async () => {
  await expect(saveCurrentProgram()).resolves.toBe(false);

  const failure = useToastStore.getState().toasts.find((t) => t.tone === "danger");
  expect(failure, "a danger toast for the failed save").toBeDefined();
  expect(failure!.message).toContain("disk full");
  expect(failure!.action?.label).toBeTruthy();
  expect(failure!.durationMs).toBeGreaterThanOrEqual(60_000);
});

test("the retry re-runs the save and clears the failure when it lands", async () => {
  await saveCurrentProgram();
  const failure = useToastStore.getState().toasts.find((t) => t.tone === "danger");
  expect(failure?.action).toBeDefined();

  saveFails = false;
  failure!.action!.onClick();
  await vi.waitFor(() => expect(saveCalls).toBe(2));
  await vi.waitFor(() =>
    expect(
      useToastStore.getState().toasts.some((t) => t.message.includes("disk full") && !t.exiting),
    ).toBe(false),
  );
});
