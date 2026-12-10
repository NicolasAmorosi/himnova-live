import { useCallback, useState } from "react";
import { useT } from "@renderer/lib/i18n/i18n-provider";
import { Monitor } from "@renderer/components/ui";
import { OutputView } from "@renderer/components/shared/output-view";
import { DeckConversionStatus } from "@renderer/components/shared/deck-conversion-status";
import { usePreviewContent, usePreviewOutput } from "@renderer/lib/hooks/use-preview";
import { usePreviewMediaStatus } from "@renderer/lib/hooks/use-preview-media-status";
import { usePreviewEngineVideo } from "@renderer/lib/hooks/use-preview-engine-video";
import { attachPreviewVideo } from "@renderer/lib/actions/preview-playback";
import { useSongMotion } from "@renderer/lib/hooks/use-song-motion";
import { useSettingsStore } from "@renderer/stores/settings.store";

/** Stage one of the two-stage flow: what the operator has queued up, never on
 *  the projector until GO LIVE — that control now sits above this monitor,
 *  shared with LIVE, instead of in this panel's own footer. Its position
 *  readout (slide 3/12…) lives in the column header — see `SlidesPanel.tsx`.
 *
 *  A previewed video CAN play here — only via the play button on
 *  `PreviewMediaBar`, and heard at PREVIEW's own volume (0 to start; `audible`
 *  on `OutputView`, owner 2026-11-05). `videoElement`
 *  is `useState`, not a plain ref, so `usePreviewMediaStatus` re-attaches its
 *  listeners whenever the element itself mounts/unmounts, not just once. */
export function PreviewMonitor() {
  const t = useT();
  const content = usePreviewContent();
  const output = usePreviewOutput(content);
  const textContrast = useSettingsStore((s) => s.settings["text.previewContrast"]);
  const motion = useSongMotion(content?.kind === "song" && output?.kind === "song" ? content.theme : null, "preview");
  const [videoElement, setVideoElement] = useState<HTMLVideoElement | null>(null);
  usePreviewMediaStatus(videoElement);
  const engineFailedUrl = usePreviewEngineVideo(output);

  const handleVideoRef = useCallback((element: HTMLVideoElement | null) => {
    setVideoElement(element);
    attachPreviewVideo(element);
  }, []);

  const missing =
    (content?.kind === "media" && content.asset.missingSince !== null) ||
    (content?.kind === "deck" && content.missingSince !== null);

  // With nothing in preview the stage stays black, like the LIVE one: the
  // column's empty state right below already says «Nada en PREVIEW» and
  // what to do — the same words twice was one of four empty messages at launch
  // (2026-11-04 review).
  const empty = missing
    ? t("preview.missing")
    : content?.kind === "media"
      ? content.asset.name
      : content
        ? t("preview.placeholder")
        : "";

  // A deck still being read (or queued behind other work), or one that won't
  // open, has no `output` — without this, the stage would just fall back to
  // the generic empty placeholder with no sign of what is happening.
  const convertingAssetId = !missing && !output && content?.kind === "deck" ? content.assetId : null;

  return (
    // `p-0`: the stage on the column's own 16 px edge, like the bars under it
    // (2026-11-05 review: three left edges per column).
    <Monitor className="p-0" empty={empty}>
      {output ? (
        // The preview's own elements ARE the ones being checked here, which is
        // the point — a file the operator queues up is exercised in this window
        // before it ever reaches the projector. A video the engine plays has no
        // element, so the engine's own failure is passed in.
        <OutputView
          // PREVIEW's own monitor sounds, at PREVIEW's volume (0 to start).
          audible
          errorLabel={t("media.loadError")}
          mode="preview"
          output={{ ...output, ...(motion.video ? { songVideo: motion.video } : {}), textContrast }}
          previewSongSurface="preview"
          reportedErrorUrls={(engineFailedUrl || motion.failedUrl) ? [engineFailedUrl ?? motion.failedUrl!] : []}
          videoRef={handleVideoRef}
        />
      ) : convertingAssetId !== null ? (
        <DeckConversionStatus assetId={convertingAssetId} surface="stage" />
      ) : undefined}
    </Monitor>
  );
}
