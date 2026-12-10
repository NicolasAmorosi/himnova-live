import { useState } from "react";
import type { IconName } from "@renderer/components/ui";
import { useT } from "@renderer/lib/i18n/i18n-provider";
import { GuideScreen } from "./GuideScreen";
import { StepLayout } from "./StepLayout";

const TOPICS = [
  { id: "schedule", icon: "layers" },
  { id: "songs", icon: "song" },
  { id: "media", icon: "image" },
  { id: "bible", icon: "bible" },
  { id: "countdowns", icon: "timer" },
  { id: "settings", icon: "display" },
] as const satisfies readonly { id: string; icon: IconName }[];

export function OperatorGuide({ onClose }: { onClose: () => void }) {
  const t = useT();
  const [step, setStep] = useState<(typeof TOPICS)[number]["id"]>("schedule");
  const close = t("alive.closeGuide");
  return (
    <GuideScreen
      finishLabel={close}
      idBase="operator-guide"
      onClose={onClose}
      onStep={setStep}
      open
      skipLabel={close}
      step={step}
      steps={TOPICS.map((topic) => ({ ...topic, label: t(`alive.guideTopics.${topic.id}.title`) }))}
      title={t("alive.guide")}
    >
      <StepLayout subtitle={t(`alive.guideTopics.${step}.intro`)} title={t(`alive.guideTopics.${step}.title`)}>
        <ol className="flex list-decimal flex-col gap-3 pl-5 text-sm">
          {t(`alive.guideTopics.${step}.steps`).split("\n").map((instruction) => <li key={instruction}>{instruction}</li>)}
        </ol>
      </StepLayout>
    </GuideScreen>
  );
}
