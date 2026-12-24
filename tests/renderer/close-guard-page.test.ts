/**
 * The page's half of closing (`effects/draft-autosave.ts`): what it says is at risk, and when its question comes up.
 * Main's half is `tests/main/close-guard.test.ts`.
 */
import { afterEach, beforeEach, expect, test } from "vitest";
import type { NdiOutputStatus } from "@shared/types/ndi";
import { quitRisks, quitRiskText, startDraftAutosave } from "@renderer/effects/draft-autosave";
import { useAudioStore } from "@renderer/stores/audio.store";
import { useProjectionStore } from "@renderer/stores/projection.store";
import { useUiStore } from "@renderer/stores/ui.store";

const SENDING: NdiOutputStatus = { state: "sending", receivers: 0, audio: null };
const listeners = new Map<string, (payload: unknown) => void>();
let answers: unknown[];
/** What main says of an answer: whether it counted. */
let counts: boolean;
let atStart: NdiOutputStatus;
let stop: () => void;

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const emit = (channel: string, payload?: unknown) => {
  listeners.get(channel)?.(payload);
  return settle();
};
const guard = () => useUiStore.getState().closeGuard;

beforeEach(async () => {
  answers = [];
  counts = true;
  atStart = { state: "off" };
  (window as unknown as { worship: unknown }).worship = {
    invoke: (channel: string, req: { decision: string }) => {
      if (channel === "window:closeDecision") answers.push(req.decision);
      return Promise.resolve({ ok: true, data: channel === "ndi:getStatus" ? atStart : counts });
    },
    on: (channel: string, listener: (payload: unknown) => void) => {
      listeners.set(channel, listener);
      return () => listeners.delete(channel);
    },
  };
  useProjectionStore.setState({ presentationOpen: false, base: null, overlay: "none", livePlates: [] });
  useAudioStore.setState({ tracks: [] });
  useUiStore.setState({ closeGuard: null, unsavedEditors: 0 });
  stop = startDraftAutosave();
  await settle();
});
afterEach(() => stop());

test("with the projector closed, what is live is at risk only while the NDI output is sending it", async () => {
  useProjectionStore.setState({ overlay: "black" });
  expect(quitRisks()).toBeNull();
  // Turned on without the runtime: nothing leaves this computer.
  await emit("ndi-status", { state: "runtime-missing" });
  expect(quitRisks()).toBeNull();
  await emit("ndi-status", SENDING);
  // Fails if only an open projector counts: OBS lost the picture 0.2 s after a ⌘Q.
  expect(quitRisks()).toEqual({ unsaved: false, editor: false, onAir: false, ndi: true, sound: null });
  // Its own words: there is no projector to go dark.
  expect(quitRiskText(quitRisks())).toMatch(/NDI/);
  expect(quitRiskText(quitRisks())).not.toMatch(/proyector/);

  // Nothing live: the resting logo alone asks nothing, as with the projector open. A track is paused with it closed.
  useProjectionStore.setState({ overlay: "none" });
  useAudioStore.setState({ tracks: [{ trackId: "a", source: "asset", label: "Preludio", paused: false } as never] });
  expect(quitRisks()).toBeNull();

  // With the projector open too, the projector's question is the one.
  useProjectionStore.setState({ overlay: "black", presentationOpen: true });
  expect(quitRisks()).toMatchObject({ onAir: true, ndi: false });
  useProjectionStore.setState({ presentationOpen: false });
  await emit("ndi-status", { state: "off" });
  expect(quitRisks()).toBeNull();
});

test("a page that starts again with the NDI output already sending knows it", async () => {
  stop();
  atStart = SENDING;
  stop = startDraftAutosave();
  await settle();
  useProjectionStore.setState({ overlay: "logo" });
  expect(quitRisks()?.ndi).toBe(true);
});

test("asked again over its question, the page says «hold» and leaves the question as it was", async () => {
  useProjectionStore.setState({ presentationOpen: true, overlay: "black" });
  await emit("close-requested");
  const question = guard();
  expect(question?.onAir).toBe(true);
  // What was live ended by itself meanwhile. Fails if the page says «close» under a question on screen, or redraws it.
  useProjectionStore.setState({ overlay: "none" });
  await emit("close-requested");
  expect(answers).toEqual(["hold", "hold"]);
  expect(guard()).toBe(question);
});

test("an answer main no longer waits for puts up no question, and takes down the one that was up", async () => {
  useProjectionStore.setState({ presentationOpen: true, overlay: "black" });
  counts = false;
  await emit("close-requested");
  // Fails if the page asks anyway: the operator had already answered main's box.
  expect(guard()).toBeNull();

  counts = true;
  await emit("close-requested");
  expect(guard()).not.toBeNull();
  counts = false;
  await emit("close-requested");
  expect(guard()).toBeNull();
});
