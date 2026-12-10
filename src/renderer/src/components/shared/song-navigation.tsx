import { Fragment, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { Button } from "@renderer/components/ui";
import { isPointerFocused } from "@renderer/lib/focus-modality";
import { useI18n } from "@renderer/lib/i18n/i18n-provider";
import { cn } from "@renderer/lib/utils";
import { sectionLabel } from "@shared/song-text";
import type { ResolvedSong, SongTheme } from "@shared/types/song";
import { SECTION_FILL } from "./song-section-fill";
import { SongSlideGrid } from "./song-slide-grid";

type SongNavigationProps = {
  panel: "preview" | "live";
  liveIndex: number | null;
  onActivate?: (index: number) => void;
  onSelect: (index: number) => void;
  scrollToIndex: number | null;
  selectedIndex: number | null;
  song: ResolvedSong;
  theme: SongTheme;
};

export function SongNavigation({ panel, ...props }: SongNavigationProps) {
  const { t } = useI18n();
  const storageKey = `alive.songNavigation.${panel}`;
  const [simple, setSimple] = useState(() => localStorage.getItem(storageKey) === "simple");
  return (
    <div className="flex min-w-0 shrink-0 flex-col gap-1.5">
      <div aria-label={t("alive.lyricView")} className="sticky top-0 z-10 flex flex-wrap gap-1 bg-background" role="group">
        {[false, true].map((option) => (
          <Button
            aria-pressed={simple === option}
            key={String(option)}
            onClick={() => {
              localStorage.setItem(storageKey, option ? "simple" : "thumbnails");
              setSimple(option);
            }}
            size="sm"
            variant={simple === option ? "outline" : "ghost"}
          >
            {t(option ? "alive.simpleLyrics" : "alive.thumbnails")}
          </Button>
        ))}
      </div>
      {simple ? (
        <SimpleLyrics key={props.song.id} panel={panel} {...props} />
      ) : (
        // In the LIVE panel a click IS the send — the tiles say so; in
        // PREVIEW they only move the cursor and carry no hint.
        <SongSlideGrid {...props} liveHint={panel === "live" ? t("live.clickHint") : undefined} />
      )}
    </div>
  );
}

function SimpleLyrics({ liveIndex, onActivate, onSelect, panel, scrollToIndex, selectedIndex, song }: SongNavigationProps) {
  const { locale, t } = useI18n();
  const rows = useRef<HTMLUListElement>(null);
  const [focusedIndex, setFocusedIndex] = useState<number | null>(null);
  const tabIndex = focusedIndex ?? scrollToIndex ?? 1;

  useLayoutEffect(() => {
    if (scrollToIndex !== null) {
      rows.current?.querySelector(`[data-lyric-index="${scrollToIndex}"]`)?.scrollIntoView({ block: "nearest" });
    }
  }, [scrollToIndex, song]);

  function moveFocus(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.key.startsWith("Arrow") && isPointerFocused(event.target)) return;
    const destinations: Record<string, number> = {
      ArrowUp: index - 1, ArrowDown: index + 1, ArrowLeft: index - 1, ArrowRight: index + 1,
      Home: 1, End: song.slides.length,
    };
    const destination = destinations[event.key];
    if (destination === undefined) return;
    event.preventDefault();
    const next = Math.max(1, Math.min(song.slides.length, destination));
    rows.current?.querySelector<HTMLButtonElement>(`[data-lyric-index="${next}"]`)?.focus();
  }

  return (
    <ul aria-label={t("songs.slidesLabel", { title: song.title })} className="flex flex-col gap-0.5" ref={rows}>
      {song.slides.map((slide, i) => {
        const index = i + 1;
        const live = liveIndex === index;
        const selected = selectedIndex === index;
        const newPass = song.slides[i - 1]?.pass !== slide.pass;
        return (
          <Fragment key={index}>
            {newPass ? (
              <li className="mt-1 flex items-center gap-2 px-2 py-1">
                <span aria-hidden="true" className={cn("size-2 rounded-full", SECTION_FILL[slide.type])} />
                <h3 className="text-xs font-semibold text-muted-foreground">{sectionLabel(slide.type, slide.number, locale)}</h3>
              </li>
            ) : null}
            <li>
              <button
                aria-current={live ? "true" : undefined}
                aria-pressed={selected}
                className={cn(
                  "flex w-full scroll-mt-8 items-start gap-2 rounded-md border border-transparent px-2 py-1 text-left text-xs leading-snug",
                  "hover:bg-active focus-visible:outline-2 focus-visible:outline-accent-ink",
                  selected && "border-accent-ink/60 bg-active",
                )}
                data-lyric-index={index}
                onClick={() => onSelect(index)}
                onDoubleClick={onActivate ? () => onActivate(index) : undefined}
                onFocus={() => setFocusedIndex(index)}
                title={panel === "live" ? t("live.clickHint") : undefined}
                onKeyDown={(event) => moveFocus(event, index)}
                tabIndex={tabIndex === index ? 0 : -1}
                type="button"
              >
                <span className="min-w-4 tabular-nums text-muted-foreground">{index}</span>
                <span className="min-w-0 flex-1 whitespace-pre-wrap wrap-anywhere">
                  {slide.lines.join("\n")}
                  {slide.translation ? <span className="block text-muted-foreground">{slide.translation.join("\n")}</span> : null}
                </span>
                {live ? <span className="font-semibold text-danger-ink">{t("footer.live")}</span> : null}
              </button>
            </li>
          </Fragment>
        );
      })}
    </ul>
  );
}
