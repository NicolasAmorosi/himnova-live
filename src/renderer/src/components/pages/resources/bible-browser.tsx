import { useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { useI18n } from "@renderer/lib/i18n/i18n-provider";
import {
  Caption,
  EmptyState,
  HighlightedText,
  Button,
  Icon,
  IconButton,
  Input,
  ListRow,
  LoadingState,
  Menu,
  Select,
  Segmented,
  Tooltip,
  type SelectOption,
} from "@renderer/components/ui";
import { ModalBoundary } from "@renderer/components/shared/modal-boundary";
import { PanelBody, PanelFooter } from "@renderer/components/shared/panel";
import { bibleVersionLabel, bookmarkCovers, parallelVersionFor, useBibleStore } from "@renderer/stores/bible.store";
import { usePreviewStore } from "@renderer/stores/preview.store";
import { useSettingsStore } from "@renderer/stores/settings.store";
import { api } from "@renderer/lib/api";
import {
  addVerseToSchedule,
  buildVerseDrag,
  chooseParallelVersion,
  previewPassage,
  previewSearchHit,
} from "@renderer/lib/actions/bible";
import { previewVerse } from "@renderer/lib/actions/preview";
import { goLive } from "@renderer/lib/actions/playback";
import { setBibleVerseDrag } from "@renderer/lib/dnd";
import { useDebouncedCallback } from "@renderer/lib/hooks/use-debounced-callback";
import { useRovingList } from "@renderer/lib/hooks/use-roving-list";
import { matchReference, type ReferenceMatch } from "@renderer/lib/bible-reference";
import { toast } from "@renderer/lib/toast";
import { bibleVersionOptions } from "@renderer/lib/utils";
import {
  parseSnippet,
  passageReference,
  type BibleBookmark,
  type BibleSearchHit,
} from "@shared/types/bible";
import { VerseStyleModal } from "./VerseStyleModal";

const MIN_TEXT_QUERY_LENGTH = 3;
/** One FTS query per keystroke was one round-trip per keystroke, each of them
 *  a `MATCH` over the whole bible. */
const TEXT_SEARCH_DEBOUNCE_MS = 200;

type SearchMode = "reference" | "text";

/** Scripture as one more resource tab: browse or search, click to preview,
 *  double-click to go live. Search defaults to a quick book/chapter finder;
 *  a toggle switches it to full-text verse search. */
export function BibleBrowser() {
  const { locale, t } = useI18n();
  // Field-by-field, not `useBibleStore()` bare — the whole-store subscription
  // re-rendered this panel (and its list of up to 500 verse rows) on every
  // write, including ones it never reads.
  const books = useBibleStore((s) => s.books);
  const currentVerseIndex = useBibleStore((s) => s.currentVerseIndex);
  const verses = useBibleStore((s) => s.verses);
  const versionId = useBibleStore((s) => s.versionId);
  const versions = useBibleStore((s) => s.versions);
  const setBookAndChapter = useBibleStore((s) => s.setBookAndChapter);
  const setVersion = useBibleStore((s) => s.setVersion);
  const loadedBookId = useBibleStore((s) => s.bookId);
  const loadedChapter = useBibleStore((s) => s.chapter);
  const favorites = useBibleStore((s) => s.favorites);
  const recents = useBibleStore((s) => s.recents);
  const setFavorite = useBibleStore((s) => s.setFavorite);
  const parallelSetting = useSettingsStore((s) => s.settings["bible.parallelVersionId"]);
  // The browsed version itself, or one deleted since, is no parallel.
  const parallelId = parallelVersionFor(parallelSetting, versions, versionId);
  const parallelName = bibleVersionLabel(versions, parallelId);
  // Same order as the version picker; a menu has no headings.
  const parallelOptions = bibleVersionOptions(
    versions.filter((v) => v.id !== versionId),
    locale,
  ).map(({ label, value }) => ({ label, value }));
  // Only the id of its own kind, never the whole PREVIEW target (2026-11-15 audit, R28; as Songs, agent7-03).
  const previewIndex = usePreviewStore((s) => (s.target?.kind === "verse" ? s.target.verseIndex : null));
  // The chapter list is a keyboard list too: one tab stop, arrows walk the
  // verses (previewing as they go), Enter sends the focused verse live.
  const roving = useRovingList({
    count: verses.length,
    onActivate: () => void goLive(),
    onSelect: previewVerse,
    selectedIndex: previewIndex,
  });
  // The interface's language first, under a heading per language (owner, 2026-11-09).
  const versionOptions = useMemo(() => bibleVersionOptions(versions, locale), [versions, locale]);
  const [pendingBook, setPendingBook] = useState("");
  const [pendingChapter, setPendingChapter] = useState("");
  /** Typing through the pickers (owner, 2026-11-10): a book picked with the keyboard opens the chapter's, and a
   *  chapter picked with it hands the keys to the search field, where a number alone is a verse of it. */
  const chapterPickerRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [chapterPickerWanted, setChapterPickerWanted] = useState(0);
  useEffect(() => {
    // After the render that gave the chapter picker its book's chapters: before it, it was disabled or listed the last book's.
    if (chapterPickerWanted) chapterPickerRef.current?.click();
  }, [chapterPickerWanted]);
  // The pickers follow the chapter the tab holds, wherever it was loaded from:
  // a search hit, a bookmark, a verse picked in PREVIEW from a schedule row.
  // Not while the operator is choosing a book and has no chapter yet.
  useEffect(() => {
    if (loadedBookId === null || loadedChapter === null) return;
    setPendingBook(String(loadedBookId));
    setPendingChapter(String(loadedChapter));
  }, [loadedBookId, loadedChapter]);
  const [searchMode, setSearchMode] = useState<SearchMode>("reference");
  const [styleOpen, setStyleOpen] = useState(false);
  /** The list shows favorites and recent passages instead of the chapter. */
  const [showBookmarks, setShowBookmarks] = useState(false);
  const [query, setQuery] = useState("");
  const [searchResults, setSearchResults] = useState<BibleSearchHit[]>([]);
  // Why the last text search failed, when it did: a failure published as an
  // empty result set read as «that verse is not in this version» mid-service,
  // and the operator gave up on a verse that was actually there.
  const [searchFailed, setSearchFailed] = useState<string | null>(null);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const itemRefs = useRef<(HTMLLIElement | null)[]>([]);

  const selectedBook = books.find((b) => b.id === Number(pendingBook));
  const searching = searchMode === "text" ? query.trim().length >= MIN_TEXT_QUERY_LENGTH : query.trim().length > 0;

  const loadedBook = books.find((b) => b.id === loadedBookId);
  const referenceMatches = useMemo(
    () =>
      searchMode === "reference"
        ? matchReference(books, query, locale, loadedBook && loadedChapter !== null ? { book: loadedBook, chapter: loadedChapter } : undefined)
        : [],
    [books, loadedBook, loadedChapter, locale, query, searchMode],
  );
  // The book picker's filter ranks like the search field: «apoc», «1 co», «jn» (owner, 2026-11-10).
  const bookFilter = useMemo(
    () => (options: readonly SelectOption[], text: string) => {
      if (!text.trim()) return options;
      const byId = new Map(options.map((option) => [option.value, option]));
      return matchReference(books, text, locale).flatMap((match) => byId.get(String(match.book.id)) ?? []);
    },
    [books, locale],
  );

  const resultCount = searchMode === "text" ? searchResults.length : referenceMatches.length;

  const previewedVerse = previewIndex !== null ? verses[previewIndex] : undefined;
  const previewedIsFavorite =
    loadedBook !== undefined &&
    previewedVerse !== undefined &&
    loadedChapter !== null &&
    favorites.some((f) => bookmarkCovers(f, loadedBook.abbrev, loadedChapter, previewedVerse.verse));

  // The list content changes on every keystroke — always land back on the
  // top hit rather than keeping a stale index that now points at something
  // unrelated to what's on screen.
  useEffect(() => {
    setHighlightedIndex(0);
    // `itemRefs` is indexed positionally and only ever written by the rows
    // that actually render, so going from 500 search hits to 3 left 497 dead
    // slots behind for the rest of the session. Truncating keeps the array
    // exactly as long as the list it describes.
    itemRefs.current.length = resultCount;
  }, [referenceMatches, searchResults, resultCount]);

  useEffect(() => {
    itemRefs.current[highlightedIndex]?.scrollIntoView({ block: "nearest" });
  }, [highlightedIndex]);

  /** Monotonic request id. `invoke` has no cancellation, so two searches in
   *  flight can resolve out of order and the LAST ONE TO ARRIVE wins — which,
   *  typing at any speed, is regularly the results for a prefix the operator
   *  has already moved past. Only the newest request is allowed to publish. */
  const searchSeqRef = useRef(0);

  const runTextSearch = useDebouncedCallback((value: string) => {
    if (versionId === null || value.trim().length < MIN_TEXT_QUERY_LENGTH) {
      setSearchResults([]);
      setSearchFailed(null);
      return;
    }
    const seq = (searchSeqRef.current += 1);
    void api.bible
      .search(versionId, value)
      .then((hits) => {
        if (seq !== searchSeqRef.current) return;
        setSearchResults(hits);
        setSearchFailed(null);
      })
      .catch((error: unknown) => {
        if (seq !== searchSeqRef.current) return;
        setSearchResults([]);
        setSearchFailed(error instanceof Error && error.message ? error.message : t("bible.searchFailed"));
      });
  }, TEXT_SEARCH_DEBOUNCE_MS);

  // The hits belong to a version: a search typed before the browsed version
  // loaded (on a cold start it arrives after the window) or before switching
  // it ran against none or the old one, so a new version runs it again.
  useEffect(() => {
    if (searchMode === "text") runTextSearch(query);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a new version re-runs it; query and mode changes already search through onChange and the toggle
  }, [versionId]);

  function handleTextSearch(value: string) {
    setSearchFailed(null);
    // Cleared synchronously so the list can never show hits for a query the
    // input no longer holds while the debounce is pending.
    if (value.trim().length < MIN_TEXT_QUERY_LENGTH) {
      searchSeqRef.current += 1;
      setSearchResults([]);
    }
    runTextSearch(value);
  }

  function toggleSearchMode() {
    setSearchMode((mode) => (mode === "reference" ? "text" : "reference"));
    setQuery("");
    setSearchResults([]);
    setSearchFailed(null);
  }

  function toggleBookmarks() {
    setShowBookmarks((shown) => !shown);
    setQuery("");
    setSearchResults([]);
    setSearchFailed(null);
  }

  /** Opens in the version being browsed: a bookmark names the book by its
   *  abbrev, which every version shares. */
  function openBookmark(bookmark: BibleBookmark) {
    const book = books.find((b) => b.abbrev === bookmark.bookAbbrev);
    if (!book || bookmark.chapter > book.chapterCount) {
      toast.danger(t("bible.notInVersion"));
      return;
    }
    setPendingBook(String(book.id));
    setPendingChapter(String(bookmark.chapter));
    setShowBookmarks(false);
    void previewPassage(book.id, bookmark.chapter, bookmark.verseFrom);
  }

  function bookmarkSection(title: string, items: BibleBookmark[]) {
    if (items.length === 0) return null;
    return (
      <section aria-label={title} className="flex flex-col gap-0.5">
        <Caption className="px-2 pt-1">{title}</Caption>
        <ul className="flex flex-col gap-0.5">
          {items.map((bookmark) => {
            const book = books.find((b) => b.abbrev === bookmark.bookAbbrev);
            return (
              <ListRow key={bookmark.id} onClick={() => openBookmark(bookmark)}>
                {book
                  ? passageReference(book.name, bookmark.chapter, bookmark.verseFrom, bookmark.verseTo)
                  : bookmark.reference}
              </ListRow>
            );
          })}
        </ul>
      </section>
    );
  }

  /** A book, a chapter, or a verse (owner, 2026-11-06: «Juan 3:16» puts
   *  that verse — the first of a range — in PREVIEW). A verse past the
   *  chapter's end says so, like a bookmark the version lacks. */
  function selectReferenceMatch(match: ReferenceMatch) {
    setPendingBook(String(match.book.id));
    if (match.chapter !== null) {
      setPendingChapter(String(match.chapter));
      if (match.verseFrom === null) void setBookAndChapter(match.book.id, match.chapter);
      else
        void previewPassage(match.book.id, match.chapter, match.verseFrom).then((found) => {
          if (!found) toast.danger(t("bible.notInVersion"));
        });
    } else {
      setPendingChapter("");
    }
    setQuery("");
  }

  /** Lets the search field behave like a combobox: arrows move the
   *  highlighted result, Enter picks it — the same action its click handler
   *  would run — without ever taking focus off the input. */
  function handleSearchKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (resultCount === 0) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlightedIndex((i) => Math.min(i + 1, resultCount - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlightedIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (searchMode === "text") {
        const hit = searchResults[highlightedIndex];
        if (hit) void previewSearchHit(hit);
      } else {
        const match = referenceMatches[highlightedIndex];
        if (match) selectReferenceMatch(match);
      }
    }
  }

  return (
    <>
      {/* Two strips, like every bar of the main window (owner, 2026-11-06):
          version · «En paralelo» · book · chapter above, the search mode · the search under. The chapter's
          floor (a number, «Cap…») paid for the parallel's icon; the version has one too. */}
      <div className="grid h-strip shrink-0 grid-cols-[minmax(6rem,3fr)_auto_minmax(0,3fr)_minmax(5.25rem,2fr)] items-center gap-1.5 border-b border-border px-1.5">
          {/* A floor and its whole name on hover: at the window's narrowest it read «Rei…» in every
              language, and which version is up is the one thing this select is for (agent4-09). An included
              version shows its short name there (2026-11-15 audit, U14), and the floor (6rem) is what «RV1909», the
              longest, needs: taken from the chapter's (a number, or «Cap...»), so «Libro...» still fits. */}
          <Select
            aria-label={t("bible.versionLabel")}
            className="min-w-0"
            onChange={(value) => void setVersion(Number(value))}
            options={versionOptions}
            size="sm"
            title={versionOptions.find((option) => option.value === String(versionId))?.label}
            value={versionId !== null ? String(versionId) : ""}
          />
          {/* Beside the version it pairs with; an icon, because a second select
              did not fit the strip at the column's narrow widths. */}
          <Tooltip
            content={parallelName ? t("bible.parallelOn", { name: parallelName }) : t("bible.parallelHint")}
          >
            <Menu
              active={parallelId !== null}
              disabled={parallelOptions.length === 0}
              icon="columns"
              label={t("bible.parallel")}
              onSelect={(value) => void chooseParallelVersion(value === "none" ? null : Number(value))}
              options={[{ label: t("bible.parallelNone"), value: "none" }, ...parallelOptions]}
              size="sm"
              value={parallelId === null ? "none" : String(parallelId)}
            />
          </Tooltip>
          <Select
            aria-label={t("bible.bookLabel")}
            className="min-w-0"
            filter={bookFilter}
            onChange={(value, byKeyboard) => {
              setPendingBook(value);
              setPendingChapter("");
              // Not after a click: the mouse's last pick leaves the keys to the projector (owner, 2026-11-03).
              if (byKeyboard) setChapterPickerWanted((n) => n + 1);
            }}
            options={books.map((b) => ({ label: b.name, value: String(b.id) }))}
            placeholder={t("bible.book")}
            searchable
            size="sm"
            value={pendingBook}
          />
          {/* Its filter puts the chapter typed first: no number containing «3» is smaller than 3. */}
          <Select
            aria-label={t("bible.chapterLabel")}
            className="min-w-0"
            disabled={!selectedBook}
            onChange={(value, byKeyboard) => {
              setPendingChapter(value);
              void setBookAndChapter(Number(pendingBook), Number(value));
              if (byKeyboard) {
                setSearchMode("reference");
                setQuery("");
                searchRef.current?.focus();
              }
            }}
            options={Array.from({ length: selectedBook?.chapterCount ?? 0 }, (_, i) => ({
              label: String(i + 1),
              value: String(i + 1),
            }))}
            placeholder={t("bible.chapter")}
            ref={chapterPickerRef}
            searchable
            size="sm"
            value={pendingChapter}
          />
      </div>
      <div className="flex h-strip min-w-0 shrink-0 items-center gap-1.5 border-b border-border px-1.5">
          {/* Words, not a document icon nobody could read as «search the text»
              (2026-11-05 review), as wide as its longer word in each half
              (owner, 2026-11-05): in the first column it cut «Referencia». */}
          <Segmented
            label={t("bible.searchMode")}
            onChange={(mode) => {
              if (mode !== searchMode) toggleSearchMode();
            }}
            options={[
              { label: t("bible.modeReference"), value: "reference" },
              { label: t("bible.modeText"), value: "text" },
            ]}
            value={searchMode}
          />
          <Tooltip content={t("bible.bookmarks")}>
            <IconButton aria-label={t("bible.bookmarks")} onClick={toggleBookmarks} size="sm" toggled={showBookmarks} variant="ghost">
              {/* Not the star: the star in the footer MARKS a verse, this shows the
                  marked ones (2026-11-05 review: one icon, two verbs). */}
              <Icon name="bookmarks" />
            </IconButton>
          </Tooltip>
          <div className="min-w-0 flex-1">
            <Input
              icon="search"
              onChange={(e) => {
                const value = e.target.value;
                setQuery(value);
                if (searchMode === "text") handleTextSearch(value);
              }}
              onKeyDown={handleSearchKeyDown}
              placeholder={searchMode === "reference" ? t("bible.referenceSearch") : t("bible.search")}
              ref={searchRef}
              value={query}
            />
          </div>
      </div>

      <PanelBody className="p-1.5">
        {searching ? (
          searchMode === "text" ? (
            searchResults.length === 0 ? (
              searchFailed ? (
                <LoadingState
                  action={
                    <Button onClick={() => runTextSearch(query)} size="sm" variant="outline">
                      {t("common.retry")}
                    </Button>
                  }
                  hint={searchFailed}
                  icon="alert"
                  surface="panel"
                  title={t("bible.searchFailed")}
                  tone="failed"
                />
              ) : (
                <EmptyState icon="search" title={t("bible.noResults")} />
              )
            ) : (
              <ul className="flex flex-col gap-0.5">
                {searchResults.map((hit, index) => (
                  <ListRow
                    key={hit.id}
                    onClick={() => void previewSearchHit(hit)}
                    onMouseEnter={() => setHighlightedIndex(index)}
                    ref={(el) => {
                      itemRefs.current[index] = el;
                    }}
                    selected={highlightedIndex === index}
                    // Without it two hits are two snippets: «…de tal manera
                    // amó Dios…» says nothing about WHICH verse is about to
                    // be previewed. Same form as the PREVIEW heading.
                    leading={<Caption className="shrink-0">{`${hit.bookName} ${hit.chapter}:${hit.verse}`}</Caption>}
                  >
                    <HighlightedText segments={parseSnippet(hit.snippet)} />
                  </ListRow>
                ))}
              </ul>
            )
          ) : referenceMatches.length === 0 ? (
            <EmptyState icon="bible" title={t("bible.noResults")} />
          ) : (
            <ul className="flex flex-col gap-0.5">
              {referenceMatches.map((match, index) => (
                <ListRow
                  key={match.book.id}
                  onClick={() => selectReferenceMatch(match)}
                  onMouseEnter={() => setHighlightedIndex(index)}
                  ref={(el) => {
                    itemRefs.current[index] = el;
                  }}
                  selected={highlightedIndex === index}
                >
                  {match.chapter === null
                    ? match.book.name
                    : match.verseFrom === null
                      ? `${match.book.name} ${match.chapter}`
                      : passageReference(match.book.name, match.chapter, match.verseFrom, match.verseTo ?? match.verseFrom)}
                </ListRow>
              ))}
            </ul>
          )
        ) : showBookmarks ? (
          favorites.length === 0 && recents.length === 0 ? (
            <EmptyState description={t("bible.bookmarksEmptyHint")} icon="favorite" title={t("bible.bookmarksEmpty")} />
          ) : (
            <div className="flex flex-col gap-2">
              {bookmarkSection(t("bible.favorites"), favorites)}
              {bookmarkSection(t("bible.recents"), recents)}
            </div>
          )
        ) : verses.length === 0 ? (
          <EmptyState description={t("bible.emptyHint")} icon="bible" title={t("bible.empty")} />
        ) : (
          /* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions --
             The tab stop is the focused row (`useRovingList`); the arrows and
             Enter bubble from it to this container by design, as in
             `VirtualGrid`/`Tabs` — see
             `.claude/knowledge/jsx-a11y-reads-one-element-so-every-delegated-keyboard-pattern-is-an-error.md`. */
          <ul aria-label={t("bible.title")} className="flex flex-col gap-0.5" onKeyDown={roving.onKeyDown}>
            {verses.map((verse, index) => (
              <ListRow
                active={currentVerseIndex === index}
                data-roving-index={index}
                draggable
                index={verse.verse}
                key={verse.id}
                onClick={() => previewVerse(index)}
                onDoubleClick={() => {
                  previewVerse(index);
                  void goLive();
                }}
                onDragStart={(e) => {
                  const payload = buildVerseDrag(index);
                  if (payload) setBibleVerseDrag(e, payload);
                }}
                selected={previewIndex === index}
                tabIndex={roving.tabIndexFor(index)}
                twoLine
              >
                {verse.text}
              </ListRow>
            ))}
          </ul>
        )}
      </PanelBody>

      <PanelFooter>
        {/* Bottom left, like the Songs tab's «Themes»: the tab's own tools, an
            icon with a tooltip (owner, 2026-11-05). */}
        <Tooltip content={t("bible.styleHint")}>
          <IconButton aria-label={t("bible.styleTitle")} onClick={() => setStyleOpen(true)} size="sm" variant="ghost">
            <Icon name="palette" />
          </IconButton>
        </Tooltip>
        <Tooltip
          className="ml-auto"
          content={previewedIsFavorite ? t("bible.favoriteRemove") : t("bible.favoriteAdd")}
        >
          <IconButton
            aria-label={previewedIsFavorite ? t("bible.favoriteRemove") : t("bible.favoriteAdd")}
            disabled={previewIndex === null}
            onClick={() => previewIndex !== null && void setFavorite(previewIndex, !previewedIsFavorite)}
            size="sm"
            toggled={previewedIsFavorite}
            variant="ghost"
          >
            <Icon name="favorite" />
          </IconButton>
        </Tooltip>
        <Tooltip content={t("resources.addToScheduleHint")}>
          <Button
            aria-label={t("resources.addToSchedule")}
            disabled={previewIndex === null}
            onClick={() => previewIndex !== null && addVerseToSchedule(previewIndex)}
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
          setStyleOpen(false);
          toast.danger(t("app.modalCrashed"));
        }}
        open={styleOpen}
      >
        <VerseStyleModal onOpenChange={setStyleOpen} open={styleOpen} />
      </ModalBoundary>
    </>
  );
}
