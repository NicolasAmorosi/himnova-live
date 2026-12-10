import { useT } from "@renderer/lib/i18n/i18n-provider";
import { PanelBody, PanelHeader } from "@renderer/components/shared/panel";
import { DamagedSlideBadge } from "@renderer/components/shared/damaged-slide";
import { Badge, Button } from "@renderer/components/ui";
import { useDisplayStore } from "@renderer/stores/display.store";
import { selectOutputMemo, useProjectionStore } from "@renderer/stores/projection.store";
import { useLiveHeading, useLiveStatus } from "@renderer/lib/hooks/use-live";
import { cn } from "@renderer/lib/utils";
import { MonitorWithStrip } from "@renderer/components/shared/audio-strip";
import { LiveMonitor } from "./live-monitor";
import { LiveContentGrid } from "./live-content-grid";
import { LiveMediaPanel } from "./live-media-panel";
import { DeckTransport } from "./deck-transport";
import { VerseTransport } from "./verse-transport";
import { SongTransport } from "./song-transport";
import { returnToPrevious } from "@renderer/lib/actions/playback";
import { TextContrastSelect } from "@renderer/components/shared/text-contrast-select";

/**
 * EasyWorship's right-hand column: a header matching the other two columns'
 * (same height, "LIVE" plus a blinking dot exactly while something is
 * actually going out to the projector), the LIVE monitor, and below it the
 * live equivalent of the centre column's grid — a deck's slides or a
 * passage's verses, whichever is on air. The preview monitor used to live
 * here too; it is pinned in the centre column now, next to what it previews.
 *
 * The monitor itself is a bare stage (`components/ui/monitor.tsx`), so all
 * of its former status text (BLACK/LOGO/disconnected) lives here in the
 * header instead — see `useLiveStatus`. The slide counter used to live here
 * too; it's redundant with `DeckTransport`'s own counter and the highlighted
 * tile in `LiveContentGrid`, so it was dropped rather than shown three times.
 */
export function MonitorsColumn() {
  const t = useT();
  const presentationOpen = useProjectionStore((s) => s.presentationOpen);
  // Hidden by main because its screen went away: open, playing, and nobody sees it.
  const projectorHidden = useDisplayStore((s) => s.projectorHidden);
  const showing = presentationOpen && !projectorHidden;
  const overlay = useProjectionStore((s) => s.overlay);
  const base = useProjectionStore((s) => s.base);
  // The way back from a wrong send, offered only while there is somewhere to
  // go back to — a permanent disabled button would be one more thing to read.
  const previousBase = useProjectionStore((s) => s.previousBase);
  const heading = useLiveHeading();
  const status = useLiveStatus();
  const canOpen = useDisplayStore((s) => s.displayId !== null);
  // The slide the LIVE monitor draws — none under BLACK/LOGO, like the stage.
  const liveModelUrl = useProjectionStore((s) => {
    const output = selectOutputMemo(s);
    return output.kind === "slide" ? output.modelUrl : null;
  });

  const broadcasting = showing && overlay === "none" && base !== null;

  return (
    <>
      <PanelHeader
        actions={
          <>
            <DamagedSlideBadge url={liveModelUrl} />
            <TextContrastSelect />
            {previousBase ? (
              <Button onClick={() => void returnToPrevious()} size="xs" variant="outline">
                {t("live.backToPrevious")}
              </Button>
            ) : null}
            {/* No projector is the one fault to fix before a service: a warning
                with its fix beside it, not grey text (2026-11-05 review). An
                unplugged screen is the same warning without the fix: main puts
                the window back by itself. */}
            {showing ? null : (
              <>
                <Badge variant="danger">{status}</Badge>
                {presentationOpen ? null : (
                  <Button
                    disabled={!canOpen}
                    onClick={() => void useDisplayStore.getState().open()}
                    size="xs"
                    variant="outline"
                  >
                    {t("header.openDisplay")}
                  </Button>
                )}
              </>
            )}
          </>
        }
        meta={[heading, showing ? status : null]}
        title={
          <span className="flex items-center gap-1.5">
            {broadcasting ? (
              <span className="size-2 shrink-0 rounded-full bg-on-air" />
            ) : null}
            {t("live.title")}
          </span>
        }
      />
      {/* The same column as PREVIEW's (`SlidesPanel`), on purpose: whatever
          row sits right under each monitor has to land on the same pixel as
          its twin across, for every kind of content. Each row below is a
          sibling of the monitor, never its footer, so none can shrink the
          stage itself — see `Monitor` — and each renders `null` when it has
          nothing to show (deck and verse are mutually exclusive, since
          `base` can't be both kinds at once). The media panel was inside the
          scrolling body for a while, which put it 6px lower and 18px narrower
          than the PREVIEW row; it caps its own height instead, so any number
          of tracks only ever takes part of the live grid's room. */}
      <div className="flex min-h-0 flex-1 flex-col gap-4 p-4">
        {/* The keyboard signs, permanently in the header instead of step 9 of
            the welcome tour: Enter sends, arrows drive preview and live,
            B/L cover — the whole live vocabulary in one line. */}
        <p className="-mb-2 text-2xs text-subtle">{t("live.keyboardHints")}</p>
        <MonitorWithStrip bus="live">
          <LiveMonitor />
        </MonitorWithStrip>
        <DeckTransport />
        <VerseTransport />
        <SongTransport />
        <LiveMediaPanel />
        <PanelBody className="p-1.5">
          <div className={cn("flex flex-1 flex-col", base === null && "items-center justify-center")}>
            <LiveContentGrid />
          </div>
        </PanelBody>
      </div>
    </>
  );
}
