import { useMemo, useRef, type PointerEvent } from "react";
import { OutputView } from "@renderer/components/shared/output-view";
import { timerOutputFor } from "@renderer/lib/utility-output";
import { editorRestingClock } from "@shared/timer";
import { isCountdownTool } from "@shared/types/timer";
import { isTimerOverlay } from "@shared/types/utility";
import { INSTANT_TRANSITION } from "@shared/types/projection";
import type { TimerClock } from "@shared/types/timer";
import type { SceneDraft } from "./scene-draft";

/**
 * The scene as the projector would draw it, while it is being edited.
 *
 * The SAME `OutputView` the projection window and both confidence monitors
 * use, fed by the SAME `timerOutputFor` — which is the whole point, and the
 * rule from `CLAUDE.md`: a preview drawn by a second, simpler renderer is a
 * preview that can disagree with the projector, and the operator would only
 * find out in front of the congregation.
 *
 * The clock is the scene's RESTING value, not the armed timer's: this is the
 * editor, and a countdown here should read as its full duration rather than as
 * whatever is running elsewhere. `editorRestingClock` and not `initialClock`,
 * because «countdown to time» rests at zero for the rest of the day once
 * its hour has gone by — and a preview that falls into the end state on its
 * own is a preview that answers a question the operator did not ask.
 * `INSTANT_TRANSITION` keeps `epoch` fixed, so `OutputView`'s `sameEpoch`
 * short-circuit means typing a title re-renders the text without ever running
 * a scene transition — the fade the end state carries is its own, and does
 * play here (see `TimerScene`).
 *
 * `atEnd` swaps that resting clock for a countdown HELD AT ZERO — which is not
 * a preview mode but the very state the projector rests in when the count runs
 * out, so the end message, its own type and the two hides are drawn by exactly
 * the code that will draw them on the night. Without it the whole «When the countdown
 * ends» group would be configured blind.
 *
 * Only the picture: the editor's `EditorStage` frames it.
 */
export function ScenePreview({
  atEnd,
  draft,
  onPositionChange,
}: {
  atEnd: boolean;
  draft: SceneDraft;
  onPositionChange?: ((position: { x: number; y: number }) => void) | undefined;
}) {
  const drag = useRef<{ pointer: number; x: number; y: number; insetX: number; insetY: number } | null>(null);
  function move(event: PointerEvent<HTMLDivElement>) {
    const held = drag.current;
    if (!held || held.pointer !== event.pointerId) return;
    const rect = event.currentTarget.getBoundingClientRect();
    onPositionChange?.({
      x: Math.max(held.insetX, Math.min(1 - held.insetX, (event.clientX - held.x - rect.left) / rect.width)),
      y: Math.max(held.insetY, Math.min(1 - held.insetY, (event.clientY - held.y - rect.top) / rect.height)),
    });
  }
  const output = useMemo(() => {
    const scene = { ...draft, id: 0 };
    // Held rather than running: a preview that kept counting into overrun
    // would move while the operator is reading the very line they are typing.
    const clock: TimerClock =
      atEnd && isCountdownTool(draft.tool)
        ? { mode: "countdown", state: "held", remainingMs: 0 }
        : editorRestingClock(draft.tool, draft.config, Date.now());
    const timer = timerOutputFor(scene, clock);
    return {
      ...(isTimerOverlay(scene) ? { kind: "black" as const, countdownOverlay: { sceneId: scene.id, timer } } : timer),
      videoUnderlay: null,
      slideVideo: null,
      plates: [],
      transition: INSTANT_TRANSITION,
    };
  }, [atEnd, draft]);

  return (
    <div
      className="relative size-full select-none [&_[data-timer-text]]:pointer-events-auto [&_[data-timer-text]]:cursor-move [&_[data-timer-text]]:touch-none"
      onPointerDown={(event) => {
        if (!onPositionChange || !event.isPrimary || event.button !== 0 || !(event.target instanceof HTMLElement)) return;
        const text = event.target.closest<HTMLElement>("[data-timer-text]");
        if (!text?.parentElement) return;
        const blocks = [...text.parentElement.querySelectorAll("[data-timer-text]")].map((line) => line.getBoundingClientRect());
        const left = Math.min(...blocks.map((line) => line.left));
        const right = Math.max(...blocks.map((line) => line.right));
        const top = Math.min(...blocks.map((line) => line.top));
        const bottom = Math.max(...blocks.map((line) => line.bottom));
        const canvas = event.currentTarget.getBoundingClientRect();
        drag.current = {
          pointer: event.pointerId,
          x: event.clientX - (left + right) / 2,
          y: event.clientY - (top + bottom) / 2,
          insetX: Math.min(0.5, (right - left) / (2 * canvas.width)),
          insetY: Math.min(0.5, (bottom - top) / (2 * canvas.height)),
        };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={move}
      onLostPointerCapture={(event) => {
        if (drag.current?.pointer === event.pointerId) drag.current = null;
      }}
    >
      <OutputView mode="preview" output={output} />
    </div>
  );
}
