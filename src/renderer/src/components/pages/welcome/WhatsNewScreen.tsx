import { useT } from "@renderer/lib/i18n/i18n-provider";
import { LATEST_WHATS_NEW } from "@shared/whats-new";
import { useSettingsStore } from "@renderer/stores/settings.store";
import { useUiStore } from "@renderer/stores/ui.store";
import { GuideScreen } from "./GuideScreen";
import { StepLayout } from "./StepLayout";

export function WhatsNewScreen() {
  const t = useT();
  const open = useUiStore((s) => s.whatsNewOpen);

  function close() {
    void useSettingsStore.getState().update({ "ui.whatsNewSeen": LATEST_WHATS_NEW });
    useUiStore.getState().closeWhatsNew();
  }

  return (
    <GuideScreen
      finishLabel={t("whatsNew.finish")}
      idBase="whats-new"
      onClose={close}
      onStep={() => undefined}
      open={open}
      skipLabel={t("whatsNew.skip")}
      step="release"
      steps={[{ icon: "circleCheck", id: "release", label: t("whatsNew.steps.done") }]}
      title={t("whatsNew.title")}
    >
      <StepLayout subtitle={t("alive.foundation")} title={`ALIVE Presenter v${__APP_VERSION__}`}>
        <ul className="flex list-disc flex-col gap-3 pl-5 text-sm">
          <li>{t("alive.displayRelease")}</li>
          <li>{t("alive.lyricsNavigationRelease")}</li>
          <li>{t("alive.countdownRelease")}</li>
          <li>{t("alive.contrastRelease")}</li>
          <li>{t("alive.guideRelease")}</li>
          <li>{t("alive.safetyRelease")}</li>
          <li>{t("alive.helpRelease")}</li>
          <li>{t("alive.layoutRelease")}</li>
          <li>{t("alive.keyboardRelease")}</li>
          <li>{t("alive.searchRelease")}</li>
        </ul>
      </StepLayout>
    </GuideScreen>
  );
}
