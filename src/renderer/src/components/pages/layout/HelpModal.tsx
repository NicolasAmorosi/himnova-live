import { useState } from "react";
import { Button, DialogContent, DialogFooter, DialogHeader, Input, Kbd } from "@renderer/components/ui";
import { Modal, ModalTitle } from "@renderer/components/shared/modal";
import { useT, type MessageKey } from "@renderer/lib/i18n/i18n-provider";
import { useUiStore } from "@renderer/stores/ui.store";

type HelpModalProps = {
  onOpenChange: (open: boolean) => void;
  /** Opens the full operator guide (closing this overlay first). */
  onOpenGuide: () => void;
  open: boolean;
};

/**
 * «?» help from the TopBar, reachable in two clicks without leaving the
 * service: the basics first (the welcome tour's teaching — click previews,
 * the button sends — kept where a new operator can re-read it), then the
 * keyboard signs as a searchable table. Help used to live only in
 * Settings ▸ About, and the keys only in the tour's ninth step.
 */
export function HelpModal({ onOpenChange, onOpenGuide, open }: HelpModalProps) {
  const t = useT();
  const [query, setQuery] = useState("");

  const basics: readonly { body: MessageKey; title: MessageKey }[] = [
    { body: "welcome.tour.select.body", title: "welcome.tour.select.title" },
    { body: "welcome.tour.live.body", title: "welcome.tour.live.title" },
    { body: "welcome.tour.cover.body", title: "welcome.tour.cover.title" },
    { body: "welcome.tour.move.body", title: "welcome.tour.move.title" },
  ];
  const rows: readonly { keys: string; label: string }[] = [
    { keys: t("keys.enter"), label: t("footerHints.goLive") },
    { keys: "↑ · ↓", label: t("help.keys.stepPreview") },
    { keys: "← · →", label: t("help.keys.stepLive") },
    { keys: "B · .", label: t("footerHints.black") },
    { keys: "L", label: t("footerHints.logo") },
    { keys: t("keys.space"), label: t("help.keys.space") },
    { keys: t("keys.delete"), label: t("help.keys.delete") },
    { keys: "1–9 · C · P · F · I · R · T", label: t("help.keys.songJump") },
  ];
  const needle = query.trim().toLowerCase();
  const shown = needle
    ? rows.filter((row) => `${row.keys} ${row.label}`.toLowerCase().includes(needle))
    : rows;

  return (
    <Modal onOpenChange={onOpenChange} open={open} size="sm">
      <DialogHeader>
        <ModalTitle>{t("help.title")}</ModalTitle>
      </DialogHeader>
      <DialogContent className="flex flex-col gap-4">
        <ol className="flex flex-col gap-2">
          {basics.map((step) => (
            <li className="text-sm" key={step.title}>
              <span className="font-semibold text-foreground">{t(step.title)}.</span>{" "}
              <span className="text-muted-foreground">{t(step.body)}</span>
            </li>
          ))}
        </ol>
        <Input
          aria-label={t("help.search")}
          icon="search"
          onChange={(event) => setQuery(event.currentTarget.value)}
          placeholder={t("help.search")}
          value={query}
        />
        <ul className="flex flex-col gap-1">
          {shown.map((row) => (
            <li className="flex items-center justify-between gap-3 text-sm" key={row.keys}>
              <span className="min-w-0 truncate text-muted-foreground">{row.label}</span>
              <Kbd>{row.keys}</Kbd>
            </li>
          ))}
        </ul>
      </DialogContent>
      <DialogFooter>
        <Button onClick={() => onOpenChange(false)} variant="ghost">
          {t("common.close")}
        </Button>
        <Button
          onClick={() => {
            onOpenChange(false);
            useUiStore.getState().openWelcome();
          }}
          variant="outline"
        >
          {t("settings.welcomeOpen")}
        </Button>
        <Button onClick={onOpenGuide} variant="outline">
          {t("alive.openGuide")}
        </Button>
      </DialogFooter>
    </Modal>
  );
}
