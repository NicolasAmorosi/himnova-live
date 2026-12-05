import type { CSSProperties } from "react";
import type { SceneTextStyle } from "@shared/types/scene-style";
import type { TextContrastMode } from "@shared/types/settings";

function luminance(hex: string): number {
  const match = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!match) return 0.5;
  const rgb = [1, 3, 5].map((at) => parseInt(match[1]!.slice(at, at + 2), 16) / 255);
  const linear = rgb.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * linear[0]! + 0.7152 * linear[1]! + 0.0722 * linear[2]!;
}

export function contrastTextColor(configured: string, mode: TextContrastMode): string {
  if (mode === "auto") return "var(--adaptive-text, #ffffff)";
  if (mode === "invert") return luminance(configured) >= 0.179 ? "#000000" : "#ffffff";
  return configured;
}

/** In `cqw`, like every size on the stage, so the shadow keeps its proportion
 *  from a 240px confidence monitor to a 4K projector instead of vanishing on
 *  one and swamping the other. One formula for every generated scene — the
 *  time scenes, the verse and the plates — because it is the same shadow doing
 *  the same job over the same kinds of background.
 *
 *  The strength darkens it and spreads it together, scaled so that
 *  `DEFAULT_SHADOW_STRENGTH` (0.55) is exactly the fixed shadow this used to
 *  be: `0 0.15cqw 0.6cqw` at 55% black. */
function textShadow(strength: number): string {
  const offset = (strength * 0.15) / 0.55;
  const blur = (strength * 0.6) / 0.55;
  return `0 ${offset.toFixed(3)}cqw ${blur.toFixed(3)}cqw rgba(0,0,0,${strength})`;
}

/** A `SceneTextStyle` as inline CSS. `color` overrides the style's own (a
 *  countdown's trigger colours). */
export function sceneTextCss(style: SceneTextStyle, color?: string, contrast: TextContrastMode = "original"): CSSProperties {
  return {
    color: contrastTextColor(color ?? style.color, contrast),
    fontSize: `${style.sizeCqw}cqw`,
    fontWeight: style.weight,
    ...(style.shadow ? { textShadow: textShadow(style.shadowStrength) } : {}),
  };
}
