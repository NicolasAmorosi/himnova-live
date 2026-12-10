import { assetThumbUrl, assetUrl } from "@shared/urls";
import { playableAssetUrl } from "@renderer/stores/engine-assets.store";
import { counters } from "@renderer/lib/counters";
import type { ProjectionOutputKind, SlideEnter } from "@shared/types/projection";
import type { SongPosition } from "@shared/song-jump";
import type { ResolvedSong, SongFooterShow, SongMediaBackground, SongTheme } from "@shared/types/song";
import type { MediaAsset } from "@shared/types/media";

export function mediaSongBackground(asset: MediaAsset | null): SongMediaBackground | null {
  if (!asset || asset.missingSince !== null || (asset.kind !== "image" && asset.kind !== "video")) return null;
  return { kind: asset.kind, assetId: asset.id, fit: "cover" };
}

/** The theme's background as a url, when it is an image with a file —
 *  `timerOutputFor`'s sentinel: an image background without one yet is none.
 *  A video's is its still: what every tile, PREVIEW, the theme editor and the
 *  stage show, and what the projector shows until the video's first frame. */
export function songBackgroundUrl(theme: SongTheme): string | null {
  const { background } = theme;
  if (background.kind !== "image" && background.kind !== "video") return null;
  if (background.assetId <= 0) return null;
  // ponytail: an unversioned still — a file replaced under the same row keeps
  // its old still until the cache is cleared; version it if that ever bites.
  return background.kind === "video" ? assetThumbUrl(background.assetId, "") : assetUrl(background.assetId);
}

/** The theme's video as the projector plays it — through the media engine
 *  when Chromium cannot — keeping `current` (and its epoch, so the video goes
 *  on) while it is the same file. `null` without a video background. */
export function songBackgroundVideo(
  theme: SongTheme,
  current: { url: string; epoch: number } | null,
): { url: string; epoch: number } | null {
  const { background } = theme;
  if (background.kind !== "video" || background.assetId <= 0) return null;
  const url = playableAssetUrl(background.assetId);
  if (current?.url === url) return current;
  counters.songVideo += 1;
  return { url, epoch: counters.songVideo };
}

/** The lines of the order's slide `slideIndex` (1-based, clamped: a song
 *  edited live may have lost the slide it was on). */
export function slideLines(song: ResolvedSong, slideIndex: number): readonly string[] {
  const index = Math.min(Math.max(1, slideIndex), Math.max(1, song.slides.length));
  return song.slides[index - 1]?.lines ?? [];
}

/** That slide's translation, when the song was resolved in «both» and it has one. */
export function slideTranslation(song: ResolvedSong, slideIndex: number): readonly string[] | null {
  const index = Math.min(Math.max(1, slideIndex), Math.max(1, song.slides.length));
  return song.slides[index - 1]?.translation ?? null;
}

/** Whether the slide at `position` carries the footer. A detour does only
 *  under «every slide»: it is no slide of the order. */
export function footerShown(show: SongFooterShow, position: SongPosition, total: number): boolean {
  if (position.detour) return show === "all";
  const { slideIndex } = position;
  switch (show) {
    case "never":
      return false;
    case "first":
      return slideIndex === 1;
    case "last":
      return slideIndex === total;
    case "firstAndLast":
      return slideIndex === 1 || slideIndex === total;
    case "all":
      return true;
  }
}

/** The footer lines a slide shows, or `null`. */
export function footerAt(song: ResolvedSong, theme: SongTheme, position: SongPosition): readonly string[] | null {
  return song.footer.length > 0 && footerShown(theme.footer.show, position, song.slides.length) ? song.footer : null;
}

/**
 * One slide of a song as the projection window wants it — shared by
 * `selectOutput`, the PREVIEW monitor and every drawn tile, so none of them
 * can dress a slide differently from the room.
 */
export function songOutputFor(
  song: Pick<ResolvedSong, "id" | "title">,
  lines: readonly string[],
  theme: SongTheme,
  sizeCqw: number,
  footer: readonly string[] | null = null,
  enter: SlideEnter | null = null,
  translation: readonly string[] | null = null,
): Extract<ProjectionOutputKind, { kind: "song" }> {
  return {
    kind: "song",
    songId: song.id,
    title: song.title,
    lines,
    translation,
    footer,
    theme,
    backgroundUrl: songBackgroundUrl(theme),
    sizeCqw,
    enter,
  };
}
