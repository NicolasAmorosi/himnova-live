import { useRef, type PointerEvent } from "react";
import { Panel } from "@renderer/components/shared/panel";
import { SchedulePanel } from "@renderer/components/pages/schedule/SchedulePanel";
import { ResourcePanel } from "@renderer/components/pages/resources/ResourcePanel";
import { SlidesPanel } from "@renderer/components/pages/slides/SlidesPanel";
import { MonitorsColumn } from "@renderer/components/pages/monitors/MonitorsColumn";
import { StagePanel } from "@renderer/components/pages/stage/StagePanel";
import { FirstStepsPanel } from "@renderer/components/pages/welcome/FirstStepsPanel";
import { useSettingsStore } from "@renderer/stores/settings.store";
import { useColumnLayout } from "@renderer/lib/hooks/use-column-layout";
import { useT } from "@renderer/lib/i18n/i18n-provider";
import { TopBar } from "./TopBar";

type AppShellProps = {
  onOpenPrograms: (opts?: { mode: "create" }) => void;
  onOpenSettings: () => void;
};

/**
 * The EasyWorship 2009 workspace, in one place:
 *
 *   ┌ top bar ─────────────────────────────────────┐
 *   │ schedule   │ PREVIEW monitor    │ GO LIVE    │
 *   │ ───────────│ ────────────────── │ ────────── │
 *   │ resources  │ slides/verses of   │ LIVE       │
 *   │            │ the previewed item │ ────────── │
 *   │            │                    │ slides/    │
 *   │            │                    │ verses on  │
 *   │            │                    │ air        │
 *   └────────────────────────────────────────────────┘
 *
 * Left to right is browse -> stage -> broadcast, which is why the go-live
 * control sits at the far end of that path and nowhere else. The columns
 * start equal-width — none of the three jobs is visually more important —
 * but the operator's proportions are remembered (`useColumnLayout`: drag a
 * split or nudge it by keyboard), and live focus folds Resources away while
 * the service runs. The centre and right columns mirror each other on
 * purpose: a fixed monitor on top, the same kind of grid underneath — the
 * only difference is whether it's staged or already on the projector.
 */
export function AppShell({ onOpenPrograms, onOpenSettings }: AppShellProps) {
  const t = useT();
  // The stage panel only with a stage screen assigned: a church with two screens sees nothing new.
  // As a copy of the projector the stage has nothing to run (owner, 2026-11-13).
  const hasStage = useSettingsStore((s) => s.settings["stage.displayId"] !== null && !s.settings["stage.mirror"]);
  // Operator-set column proportions, remembered (`use-column-layout`): equal
  // thirds were void at a large window and squeezed at 1000px alike.
  const { liveFocus, moveSplit, setLiveFocus, widths } = useColumnLayout();
  const mainRef = useRef<HTMLElement>(null);
  const dragRef = useRef<{ lastX: number; split: 0 | 1 } | null>(null);
  const total = widths[0] + widths[1] + widths[2];

  function onSplitPointerDown(split: 0 | 1) {
    return (event: PointerEvent<HTMLDivElement>) => {
      dragRef.current = { lastX: event.clientX, split };
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        // No capture (some embedded webviews): the move still tracks while
        // the pointer stays on the handle, and pointerup ends the drag.
      }
    };
  }
  function onSplitPointerMove(event: PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    const rect = mainRef.current?.getBoundingClientRect();
    if (!drag || !rect || rect.width === 0) return;
    moveSplit(drag.split, ((event.clientX - drag.lastX) / rect.width) * total);
    drag.lastX = event.clientX;
  }
  function endSplitDrag() {
    dragRef.current = null;
  }
  function onSplitKeyDown(split: 0 | 1) {
    return (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      event.preventDefault();
      moveSplit(split, (event.key === "ArrowRight" ? 1 : -1) * total * 0.02);
    };
  }
  function splitHandle(split: 0 | 1) {
    const percent = ((widths[0] + (split === 1 ? widths[1] : 0)) / total) * 100;
    return (
      <>
        {/* eslint-disable jsx-a11y/no-noninteractive-element-interactions, jsx-a11y/no-noninteractive-tabindex -- a
            focusable separator with aria-valuenow IS the APG window-splitter widget: the tab stop, the keys and the
            drag are its own, so the handlers and tabIndex on this div are the pattern, not a delegation. */}
      <div
        aria-label={t("layout.resizeColumns")}
        aria-orientation="vertical"
        aria-valuemax={90}
        aria-valuemin={10}
        aria-valuenow={Math.round(percent)}
        className="absolute inset-y-0 z-10 w-2 -translate-x-1/2 cursor-col-resize touch-none focus-ring"
        onKeyDown={onSplitKeyDown(split)}
        onPointerCancel={endSplitDrag}
        onPointerDown={onSplitPointerDown(split)}
        onPointerMove={onSplitPointerMove}
        onPointerUp={endSplitDrag}
        role="separator"
        style={{ left: `${percent}%` }}
        tabIndex={0}
      />
        {/* eslint-enable jsx-a11y/no-noninteractive-element-interactions, jsx-a11y/no-noninteractive-tabindex */}
      </>
    );
  }

  return (
    <div className="flex h-screen flex-col bg-background">
      <TopBar
        liveFocus={liveFocus}
        onOpenPrograms={onOpenPrograms}
        onOpenSettings={onOpenSettings}
        onToggleLiveFocus={() => setLiveFocus(!liveFocus)}
      />

      {/* The column rules are the 1px gaps showing `bg-border` through, not
          `divide-x`: a divider is a border INSIDE the column it sits on, and
          only two of the three get one, so the centre column was 1px
          narrower than the live one — its monitor half a pixel shorter, and
          every row under it visibly out of line with its twin across. */}
      <main
        className="relative grid min-h-0 flex-1 gap-px bg-border"
        ref={mainRef}
        style={{ gridTemplateColumns: `${widths[0]}fr ${widths[1]}fr ${widths[2]}fr` }}
      >
        {/* The minimums never bind at the window's own `minHeight` (700px, see
            `control-window.ts`) — at that size the split is the plain
            1fr / 1.1fr it has always been. They are the floor for the case
            Electron cannot honour that minimum, on a screen short enough that
            the resources panel would otherwise be squeezed to a few pixels and
            the virtualized grid would mount a single row of tiles. `overflow-
            hidden` is what keeps that floor from spilling into the panel
            below instead. */}
        {/* `relative`: the stage panel's card opens over this column (`StagePanel`). */}
        <div className="relative flex min-h-0 flex-col bg-surface">
          <div
            className={
              liveFocus
                ? "grid min-h-0 flex-1 overflow-hidden"
                : "grid min-h-0 flex-1 grid-rows-[minmax(160px,1fr)_minmax(220px,1.1fr)] divide-y divide-border overflow-hidden"
            }
          >
            <Panel>
              <SchedulePanel />
            </Panel>
            {/* Live focus: Resources folded away for the service; the panel
                stays mounted (hidden), so its tab and filters survive. */}
            <Panel className={liveFocus ? "hidden" : undefined}>
              <ResourcePanel />
            </Panel>
          </div>
          {hasStage ? <StagePanel /> : null}
          {/* Docked at the column foot, in the flow — never over a monitor. */}
          <FirstStepsPanel />
        </div>

        <Panel>
          <SlidesPanel />
        </Panel>

        <Panel>
          <MonitorsColumn />
        </Panel>
        {splitHandle(0)}
        {splitHandle(1)}
      </main>
    </div>
  );
}
