import { useEffect, type RefObject } from "react";
import type { ProjectionOutput } from "@shared/types/projection";
import type { TextContrastMode } from "@shared/types/settings";

const SAMPLE_WIDTH = 16;
const SAMPLE_HEIGHT = 10;
const SAMPLE_INTERVAL_MS = 450;
const LIGHT = "#ffffff";
const DARK = "#000000";
const linear = Array.from({ length: 256 }, (_, value) => {
  const s = value / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
});

type Media = HTMLCanvasElement | HTMLImageElement | HTMLVideoElement;
const BACKDROP = "[data-contrast-backdrop]";

function drawMedia(ctx: CanvasRenderingContext2D, media: Media, bounds: DOMRect, fit: string): void {
  const width = media instanceof HTMLVideoElement ? media.videoWidth :
    media instanceof HTMLImageElement ? media.naturalWidth : media.width;
  const height = media instanceof HTMLVideoElement ? media.videoHeight :
    media instanceof HTMLImageElement ? media.naturalHeight : media.height;
  if (!width || !height || !bounds.width || !bounds.height) return;
  if (media instanceof HTMLVideoElement && media.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return;
  const sx = bounds.width / width;
  const sy = bounds.height / height;
  const scale = fit === "cover" ? Math.max(sx, sy) : Math.min(sx, sy);
  const w = fit === "contain" || fit === "cover" ? width * scale : bounds.width;
  const h = fit === "contain" || fit === "cover" ? height * scale : bounds.height;
  ctx.drawImage(media, bounds.x + (bounds.width - w) / 2, bounds.y + (bounds.height - h) / 2, w, h);
}

function drawBackdrop(ctx: CanvasRenderingContext2D, element: HTMLElement): void {
  const bounds = element.getBoundingClientRect();
  const style = getComputedStyle(element);
  ctx.save();
  ctx.beginPath();
  ctx.rect(bounds.x, bounds.y, bounds.width, bounds.height);
  ctx.clip();
  ctx.globalAlpha = Number(style.opacity);
  try {
    if (element instanceof HTMLImageElement || element instanceof HTMLVideoElement || element instanceof HTMLCanvasElement) {
      drawMedia(ctx, element, bounds, style.objectFit);
      return;
    }
    const { x, y, width, height } = bounds;
    const css = style.backgroundImage;
    const colors = css.match(/rgba?\([^)]+\)/g);
    let paint: string | CanvasGradient = style.backgroundColor || "transparent";
    if (colors?.length === 2) {
      const gradient = css.startsWith("radial-gradient")
        ? ctx.createRadialGradient(x + width / 2, y + height / 2, 0, x + width / 2, y + height / 2, Math.hypot(width, height) / 2)
        : ctx.createLinearGradient(x, y, x + (css.includes("right") ? width : 0), y + (css.includes("bottom") || !css.includes("right") ? height : 0));
      gradient.addColorStop(0, colors[0]);
      gradient.addColorStop(1, colors[1]!);
      paint = gradient;
    }
    ctx.fillStyle = paint;
    ctx.fillRect(x, y, width, height);
  } finally {
    ctx.restore();
  }
}

function sampleRegion(
  ctx: CanvasRenderingContext2D,
  region: DOMRect,
  stage: DOMRect,
  sources: readonly HTMLElement[],
): number | null {
  const left = Math.max(region.left, stage.left);
  const top = Math.max(region.top, stage.top);
  const width = Math.min(region.right, stage.right) - left;
  const height = Math.min(region.bottom, stage.bottom) - top;
  if (!sources.length || width <= 0 || height <= 0) return null;
  ctx.resetTransform();
  ctx.fillStyle = DARK;
  ctx.fillRect(0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT);
  ctx.scale(SAMPLE_WIDTH / width, SAMPLE_HEIGHT / height);
  ctx.translate(-left, -top);
  for (const source of sources) drawBackdrop(ctx, source);
  const { data } = ctx.getImageData(0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT);
  let luminance = 0;
  for (let i = 0; i < data.length; i += 4) {
    luminance += 0.2126 * linear[data[i]!]! + 0.7152 * linear[data[i + 1]!]! + 0.0722 * linear[data[i + 2]!]!;
  }
  return luminance / (SAMPLE_WIDTH * SAMPLE_HEIGHT);
}

/** A tiny canvas per output, shared by the visible text regions. Static
 * sources react on the first sample. Motion has a dead band and must stay on
 * the other side for three samples before a color change is shown. */
export function useAdaptiveContrast(
  root: RefObject<HTMLDivElement | null>,
  mode: TextContrastMode | undefined,
  kind: ProjectionOutput["kind"],
): void {
  useEffect(() => {
    const stage = root.current;
    if (mode !== "auto" || !stage) return;
    const canvas = document.createElement("canvas");
    canvas.width = SAMPLE_WIDTH;
    canvas.height = SAMPLE_HEIGHT;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;
    const reads = new WeakMap<HTMLElement, { source: HTMLElement | undefined; color: string; consecutive: number }>();

    const sample = () => {
      const bounds = stage.getBoundingClientRect();
      const scenes = stage.querySelectorAll<HTMLElement>("[data-contrast-scene]");
      const active = scenes[scenes.length - 1];
      const motion = kind === "song" ? stage.querySelector<Media>("[data-song-video] :is(video,canvas)") :
        kind === "video" ? stage.querySelector<Media>("[data-contrast-video]") : null;
      for (const region of stage.querySelectorAll<HTMLElement>("[data-adaptive-text]")) {
        const scene = region.closest<HTMLElement>("[data-contrast-scene]") ?? active;
        const backdrops = [...(scene?.querySelectorAll<HTMLElement>(BACKDROP) ?? [])];
        const band = region.closest<HTMLElement>("[data-contrast-plate]")?.querySelector<HTMLElement>(BACKDROP);
        const moving = kind === "video" || !backdrops.length ? motion : null;
        const sources = [...backdrops, ...(moving ? [moving] : []), ...(band ? [band] : [])];
        const source = moving || sources[0];
        let value: number | null;
        try {
          value = sampleRegion(ctx, region.getBoundingClientRect(), bounds, sources);
        } catch {
          // Certain images can be opaque to canvas. Reset so other regions
          // and the next background still have a clean sampling surface.
          canvas.width = SAMPLE_WIDTH;
          value = null;
        }
        const old = reads.get(region);
        const initial = old?.source !== source || !old;
        const candidate = value === null ? LIGHT : value >= 0.179 ? DARK : LIGHT;
        let color = candidate;
        let consecutive = 0;
        if (moving && !initial) {
          color = old.color;
          const crossed = color === LIGHT ? value !== null && value > 0.22 : value === null || value < 0.14;
          if (crossed) {
            consecutive = old.consecutive + 1;
            if (consecutive >= 3) {
              color = candidate;
              consecutive = 0;
            }
          }
        }
        if (region.style.getPropertyValue("--adaptive-text") !== color) region.style.setProperty("--adaptive-text", color);
        reads.set(region, { source, color, consecutive });
      }
    };

    sample();
    const timer = window.setInterval(sample, SAMPLE_INTERVAL_MS);
    return () => {
      window.clearInterval(timer);
      for (const el of stage.querySelectorAll<HTMLElement>("[data-adaptive-text]")) el.style.removeProperty("--adaptive-text");
    };
  }, [root, mode, kind]);
}
