import { api } from "@renderer/lib/api";
import { t } from "@renderer/lib/i18n/i18n-provider";
import { onIpc } from "@renderer/lib/ipc";
import { hasUnsavedChanges, toUpsertItems } from "@renderer/lib/actions/programs";
import { useAudioStore } from "@renderer/stores/audio.store";
import { useProgramStore } from "@renderer/stores/program.store";
import { useProjectionStore } from "@renderer/stores/projection.store";
import { flushSettings } from "@renderer/stores/settings.store";
import { useUiStore, type CloseGuardReasons } from "@renderer/stores/ui.store";
import type { ProgramDraft } from "@shared/types/program";

/** Short enough that the work at risk is a keystroke or two, long enough that
 *  dragging a row across a 40-item schedule is one write and not forty. */
const DEBOUNCE_MS = 600;

let timer: number | null = null;
/** What was last handed to main, so a selection change — which fires the
 *  subscription without changing anything a save would persist — does not
 *  write the same row again. */
let lastWritten: string | null = null;

function currentDraft(): ProgramDraft | null {
  // Exactly `hasUnsavedChanges()`, deliberately: a schedule with nothing in it
  // is not work in progress, and persisting one would mean a stale draft
  // offering to restore emptiness over whatever the operator opens next.
  if (!hasUnsavedChanges()) return null;
  const { currentProgramId, currentProgramName, currentProgramNotes, items } =
    useProgramStore.getState();
  return {
    programId: currentProgramId,
    name: currentProgramName,
    notes: currentProgramNotes,
    items: toUpsertItems(items),
    updatedAt: Date.now(),
  };
}

/** Writes whatever is pending right now, skipping the debounce. */
export function flushDraft(): void {
  if (timer !== null) {
    window.clearTimeout(timer);
    timer = null;
  }
  const draft = currentDraft();
  // `updatedAt` moves on every call, so it is left out of the comparison —
  // otherwise nothing would ever look unchanged.
  const signature = JSON.stringify(draft && { ...draft, updatedAt: 0 });
  if (signature === lastWritten) return;
  lastWritten = signature;
  void api.draft.save(draft).catch((error: unknown) => {
    // One lost autosave is survivable and a toast about it is not — the next
    // change writes again. Cleared so that retry actually happens.
    lastWritten = null;
    console.warn("[draft] autosave failed", error);
  });
}

/** The NDI output is on the network (`ndi-status`). */
let ndiSending = false;

/** Something the congregation is looking at: closing the app takes the
 *  projector down with it, so an accidental ⌘Q mid-service has to ask even
 *  with nothing left to save. The resting logo alone does not count. BLACK or
 *  LOGO put up on purpose does. With the projector closed the NDI output goes
 *  on, and OBS lost the picture without a question (2026-12-24). */
function onAirThrough(): "projector" | "ndi" | null {
  const { presentationOpen, base, overlay, livePlates } = useProjectionStore.getState();
  if (base === null && overlay === "none" && livePlates.length === 0) return null;
  return presentationOpen ? "projector" : ndiSending ? "ndi" : null;
}

/** A sound playing in the room, by its name: the prelude or the offertory over the resting LOGO, with the program
 *  saved, closed without a question and left the room in silence (2026-11-15 audit, A29). A deck's own sounds need
 *  no name here: their deck is on the projector. With the projector closed nothing sounds, over NDI either. */
function soundOnAir(): string | null {
  if (!useProjectionStore.getState().presentationOpen) return null;
  return useAudioStore.getState().tracks.find((track) => track.source === "asset" && !track.paused)?.label ?? null;
}

/** Why quitting right now needs the operator's OK, or `null` when nothing is
 *  at risk. Whatever is still debounced goes to disk first, so "close anyway"
 *  really does mean "it will be there next time" for the schedule; an open
 *  editor's unsaved changes (`unsavedEditors`) are lost, their drafts dropped with the close (`dropEditorDrafts`).
 *  Asked by main's `close-requested` and by «Restart and update», which quits
 *  the same way. */
export function quitRisks(): CloseGuardReasons | null {
  flushDraft();
  flushSettings();
  const unsaved = hasUnsavedChanges();
  const editor = useUiStore.getState().unsavedEditors > 0;
  const through = onAirThrough();
  const onAir = through === "projector";
  const ndi = through === "ndi";
  const sound = onAir ? null : soundOnAir();
  return unsaved || editor || onAir || ndi || sound !== null ? { unsaved, editor, onAir, ndi, sound } : null;
}

/** What a quit puts at risk, in words: the question every quit asks (closing, «Restart and update»,
 *  restoring a copy). */
export function quitRiskText(risks: CloseGuardReasons | null): string {
  return [
    risks?.unsaved ? t("schedule.closeConfirmBody") : null,
    risks?.editor ? t("schedule.closeEditorBody") : null,
    risks?.onAir ? t("schedule.closeOnAirBody") : null,
    risks?.ndi ? t("schedule.closeNdiBody") : null,
    risks?.sound ? t("schedule.closeSoundBody", { name: risks.sound }) : null,
  ]
    .filter(Boolean)
    .join(" ");
}

/**
 * Mirrors the unsaved order of service to SQLite as the operator builds it.
 *
 * It was the only user data in the app with no backing store: everything else
 * reaches the database the moment it changes, while the schedule lived purely
 * in `program.store` — so a reload, a window close, a renderer crash or a
 * power cut threw away what is typically 15-40 minutes of work done before the
 * service. `App` reads it back at launch (`restoreDraft`).
 *
 * Also answers main's `close-requested`: main vetoes the close and asks here,
 * because whether unsaved work may be discarded is the control window's
 * decision, not main's (`main/windows/close-guard.ts`).
 */
export function startDraftAutosave(): () => void {
  const unsubscribe = useProgramStore.subscribe(() => {
    if (timer !== null) window.clearTimeout(timer);
    timer = window.setTimeout(flushDraft, DEBOUNCE_MS);
  });

  const answerClose = async () => {
    const { closeGuard, setCloseGuard } = useUiStore.getState();
    // Asked again over the question (main does, in case this page hung): it stays as it is, and never closes under it.
    const risks = closeGuard ?? quitRisks();
    if (!risks) {
      void api.window.closeDecision("close");
      return;
    }
    // "hold" drops main's grace timer without forgetting the close, so the
    // window is never shut out from under a question the operator is still
    // reading — and the answer still knows whether this started as a quit.
    // Refused: this page hung and answers late, and main asked in a box of its own. Asking here too would be a second
    // question.
    const wanted = await api.window.closeDecision("hold");
    if (!wanted) setCloseGuard(null);
    else if (!closeGuard) setCloseGuard(risks);
  };
  const stopCloseListener = onIpc("close-requested", () => void answerClose());

  const stopNdiListener = onIpc("ndi-status", (status) => (ndiSending = status.state === "sending"));
  // Already sending when this page starts again after a crash.
  void api.ndi
    .getStatus()
    .then((status) => (ndiSending = status.state === "sending"))
    .catch((error: unknown) => console.warn("[ndi] status failed", error));

  return () => {
    unsubscribe();
    stopCloseListener();
    stopNdiListener();
    if (timer !== null) window.clearTimeout(timer);
  };
}
