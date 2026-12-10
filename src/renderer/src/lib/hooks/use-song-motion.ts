import { useEffect, useMemo, useState } from "react";
import { api } from "@renderer/lib/api";
import { counters } from "@renderer/lib/counters";
import { onIpc } from "@renderer/lib/ipc";
import { songBackgroundUrl } from "@renderer/lib/song-output";
import { usePlayableAssetUrl } from "@renderer/stores/engine-assets.store";
import type { PreviewSongSurface, SongVideo } from "@shared/types/projection";
import type { SongTheme } from "@shared/types/song";
import { isEngineUrl } from "@shared/urls";

/** The preview and editor use the same background layer as Live, each at its own position. */
export function useSongMotion(theme: SongTheme | null, surface: PreviewSongSurface) {
  const background = theme?.background;
  const motion = background?.kind === "video" && background.assetId > 0 ? background : null;
  const url = usePlayableAssetUrl(motion?.assetId ?? null);
  const source = useMemo(() => url ? { url, epoch: ++counters.songVideo } : null, [url]);
  const [failedEpoch, setFailedEpoch] = useState<number | null>(null);

  useEffect(() => {
    if (!source || !isEngineUrl(source.url)) return;
    const off = onIpc("preview-song-video-error", (notice) => {
      if (notice.surface === surface && notice.epoch === source.epoch) setFailedEpoch(notice.epoch);
    });
    void api.preview.setSongVideo(surface, source);
    return () => {
      off();
      void api.preview.setSongVideo(surface, null);
    };
  }, [source, surface]);

  const posterUrl = theme && motion ? songBackgroundUrl(theme) : null;
  const video: SongVideo | null = source && motion && posterUrl
    ? { ...source, fit: motion.fit, posterUrl }
    : null;
  return { video, failedUrl: source && failedEpoch === source.epoch ? source.url : null };
}
