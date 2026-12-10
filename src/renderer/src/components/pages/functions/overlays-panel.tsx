import { useEffect, useMemo, useState } from "react";
import { useI18n } from "@renderer/lib/i18n/i18n-provider";
import { Button, EmptyState, Icon, IconButton, ListRow, Tooltip } from "@renderer/components/ui";
import { PanelBody, PanelFooter } from "@renderer/components/shared/panel";
import { LibraryFilterBar } from "@renderer/components/shared/library-filter-bar";
import { viewNamed } from "@renderer/lib/named-list";
import { useSettingsStore } from "@renderer/stores/settings.store";
import { NAMED_SORT_ORDERS, type NamedSortOrder } from "@shared/types/settings";
import { ModalBoundary } from "@renderer/components/shared/modal-boundary";
import { useRecovering } from "@renderer/components/shared/editor-screen";
import { PlateAirStatus } from "@renderer/components/shared/plate-air-status";
import { toast } from "@renderer/lib/toast";
import { setOverlayPlateDrag } from "@renderer/lib/dnd";
import { previewPlate } from "@renderer/lib/actions/preview";
import { goLive } from "@renderer/lib/actions/playback";
import { useRovingList } from "@renderer/lib/hooks/use-roving-list";
import { useOverlayStore } from "@renderer/stores/overlay.store";
import { usePreviewStore } from "@renderer/stores/preview.store";
import { useProgramStore } from "@renderer/stores/program.store";
import { useProjectionStore } from "@renderer/stores/projection.store";
import { PlatesModal } from "./PlatesModal";
import { PLATE_KIND_ICON, PLATE_KIND_LABEL } from "./plate-display";

/**
 * The Overlays tab: the saved plates.
 *
 * The same two-stage flow as every other list: a click previews the plate —
 * the PREVIEW monitor draws it over what is live, and its row under the
 * monitor carries its own GO LIVE — and a double click puts it up. `goLive()`
 * is the only path either way (`goLiveWithPlate`), which puts it up without
 * replacing what is projected.
 *
 * A plate reaches the order of service the same two ways a time scene does:
 * the footer button for the selected row, and dragging the row onto the
 * schedule.
 */
export function OverlaysPanel() {
  const { locale, t } = useI18n();
  const [editorOpen, setEditorOpen] = useState(false);
  // «Recuperar» after a crash opens the editor on what was left unsaved (DU-1).
  const recovered = useRecovering("plate");
  useEffect(() => {
    if (recovered) setEditorOpen(true);
  }, [recovered]);
  const plates = useOverlayStore((s) => s.plates);
  const sort = useSettingsStore((s) => s.settings["functions.platesSort"]);
  const [query, setQuery] = useState("");
  const shown = useMemo(() => viewNamed(plates, sort, query, locale), [plates, sort, query, locale]);
  // Only the id of its own kind, never the whole PREVIEW target (2026-11-15 audit, R28; as Songs, agent7-03).
  const previewedId = usePreviewStore((s) => (s.target?.kind === "plate" ? s.target.plateId : null));
  const roving = useRovingList({
    count: shown.length,
    onActivate: () => void goLive(),
    onSelect: (index) => {
      const plate = shown[index];
      if (plate) previewPlate(plate.id);
    },
    selectedIndex: previewedId === null ? null : shown.findIndex((plate) => plate.id === previewedId),
  });
  const livePlates = useProjectionStore((s) => s.livePlates);
  const addItem = useProgramStore((s) => s.addItem);

  return (
    <>
      {/* Searched and ordered like Media's and Songs' lists (owner, 2026-11-05). */}
      <LibraryFilterBar<NamedSortOrder>
        onQueryChange={setQuery}
        onSortChange={(order) => void useSettingsStore.getState().update({ "functions.platesSort": order })}
        query={query}
        searchLabel={t("resources.search")}
        sort={sort}
        sortHint={t("overlays.sortHint")}
        sortOptions={NAMED_SORT_ORDERS.map((order) => ({ label: t(`resources.sortOrders.${order}`), value: order }))}
      />
      <PanelBody className="gap-1.5 p-1.5">
        {plates.length === 0 ? (
          // No button: «Placas» is in the footer right below (2026-11-04 review).
          <EmptyState
            description={t("overlays.emptyHint")}
            icon="overlay"
            title={t("overlays.empty")}
          />
        ) : shown.length === 0 ? (
          <EmptyState
            action={
              <Button onClick={() => setQuery("")} size="sm" variant="outline">
                {t("resources.clearSearch")}
              </Button>
            }
            description={t("resources.searchNoNameHint", { query })}
            icon="search"
            title={t("resources.searchNoResults")}
          />
        ) : (
          /* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions --
             The tab stop is the focused row (`useRovingList`); the arrows and
             Enter bubble from it to this container by design, as in
             `VirtualGrid`/`Tabs` — see
             `.claude/knowledge/jsx-a11y-reads-one-element-so-every-delegated-keyboard-pattern-is-an-error.md`. */
          <ul aria-label={t("overlays.listLabel")} className="flex flex-col gap-0.5" onKeyDown={roving.onKeyDown} title={t("overlays.selectHint")}>
            {shown.map((plate, plateIndex) => (
              <ListRow
                active={livePlates.some((live) => live.id === plate.id)}
                data-roving-index={plateIndex}
                draggable
                key={plate.id}
                // No on-air rail: `PlateAirStatus` on the right already says
                // «On air» or «Covered», and the rail can't tell the two
                // apart. Same call as the Utilities list — see `ListRow`'s `rail`.
                rail={false}
                leading={
                  <Icon className="text-subtle" name={PLATE_KIND_ICON[plate.kind]} />
                }
                onClick={() => previewPlate(plate.id)}
                onDoubleClick={() => {
                  previewPlate(plate.id);
                  void goLive();
                }}
                onDragStart={(e) => setOverlayPlateDrag(e, plate.id)}
                selected={previewedId === plate.id}
                tabIndex={roving.tabIndexFor(plateIndex)}
                trailing={
                  livePlates.some((live) => live.id === plate.id) ? (
                    <PlateAirStatus plateId={plate.id} />
                  ) : plate.name === t(PLATE_KIND_LABEL[plate.kind]) ? null : (
                    <span className="text-xs text-subtle">{t(PLATE_KIND_LABEL[plate.kind])}</span>
                  )
                }
              >
                {plate.name}
              </ListRow>
            ))}
          </ul>
        )}
      </PanelBody>

      {/* The footer every resource tab has: the editor on the left as an icon,
          «Add to schedule» pinned right with its word. */}
      <PanelFooter>
        <Tooltip content={t("overlays.manageHint")}>
          <IconButton aria-label={t("overlays.manage")} onClick={() => setEditorOpen(true)} size="sm" variant="ghost">
            <Icon name="overlay" />
          </IconButton>
        </Tooltip>
        <Tooltip className="ml-auto" content={t("resources.addToScheduleHint")}>
          <Button
            aria-label={t("resources.addToSchedule")}
            disabled={previewedId === null}
            onClick={() => previewedId !== null && addItem({ kind: "plate", overlayPlateId: previewedId, title: null })}
            size="sm"
            variant="outline"
          >
            <Icon name="addToSchedule" />
            {t("resources.addToScheduleShort")}
          </Button>
        </Tooltip>
      </PanelFooter>

      <ModalBoundary
        onCrash={() => {
          setEditorOpen(false);
          toast.danger(t("app.modalCrashed"));
        }}
        open={editorOpen}
      >
        <PlatesModal onOpenChange={setEditorOpen} open={editorOpen} />
      </ModalBoundary>
    </>
  );
}
