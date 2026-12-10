import { useT } from "@renderer/lib/i18n/i18n-provider";
import { Icon, Select } from "@renderer/components/ui";
import { useSettingsStore } from "@renderer/stores/settings.store";
import { TEXT_CONTRAST_MODES, type TextContrastMode } from "@shared/types/settings";

/**
 * One monitor's text-contrast choice, living in that monitor's header — where
 * the operator is looking at the picture it changes. It used to sit twice in
 * the TopBar, whose own rule is that it only changes what is on the projector
 * (not how either monitor reads), and at the 1000px minimum width the two
 * selects squeezed LOGO/BLACK/LIVE into fragments.
 */
export function TextContrastSelect({ preview = false }: { preview?: boolean }) {
  const t = useT();
  const key = preview ? "text.previewContrast" : "text.contrast";
  const mode = useSettingsStore((s) => s.settings[key]);
  const update = useSettingsStore((s) => s.update);
  const label = t(preview ? "alive.previewContrast" : "alive.liveContrast");
  return (
    <div className="flex min-w-0 items-center gap-1" title={label}>
      <span className="shrink-0 text-muted-foreground">
        <Icon name="sun" />
      </span>
      <Select
        aria-label={label}
        className="w-24"
        onChange={(value) => void update({ [key]: value as TextContrastMode })}
        options={TEXT_CONTRAST_MODES.map((value) => ({ label: t(`alive.textContrast.${value}`), value }))}
        title={label}
        value={mode}
      />
    </div>
  );
}
