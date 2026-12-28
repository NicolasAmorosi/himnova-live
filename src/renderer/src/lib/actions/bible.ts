import { claimLiveIntent } from "@renderer/lib/actions/live-intent";
import {
  bibleVersionLabel,
  loadChapter,
  parallelAt,
  parallelVersionFor,
  sameVersification,
  twinChapterVerses,
  useBibleStore,
  warnParallelVersification,
  type LoadedChapter,
} from "@renderer/stores/bible.store";
import { useProjectionStore } from "@renderer/stores/projection.store";
import { useProgramStore } from "@renderer/stores/program.store";
import { useSettingsStore } from "@renderer/stores/settings.store";
import { previewVerse } from "@renderer/lib/actions/preview";
import { usePreviewStore } from "@renderer/stores/preview.store";
import { api } from "@renderer/lib/api";
import type { DraggedVerse } from "@renderer/lib/dnd";
import { canonAbbrev } from "@shared/bible-canon";
import type { BibleSearchHit } from "@shared/types/bible";
import type { BaseContent, BibleParallel } from "@shared/types/projection";
import type { ProgramItemDTO } from "@shared/types/program";

export type BibleScheduleItem = Extract<ProgramItemDTO, { kind: "bible" }>;
/** Where a passage is: what `scheduleItemParallel` reads of a row, or of the Bible tab's verse. */
type PassageSource = Pick<BibleScheduleItem, "bibleVersionId" | "bibleBookId" | "chapter" | "verseFrom" | "verseTo">;

/** The verse on air and where it came from, so a parallel chosen while it is live reaches it
 *  (`chooseParallelVersion`). Stale as soon as anything else goes live: `base` is compared by identity. */
let liveVerse: { base: BaseContent; source: PassageSource } | null = null;
let parallelChoice = 0;

/** Called right after a verse goes live, with where it came from. */
export function recordLiveVerse(source: PassageSource): void {
  const { base } = useProjectionStore.getState();
  liveVerse = base?.kind === "bible" ? { base, source } : null;
}

/**
 * Chooses the parallel version: the Bible tab's chapter and PREVIEW at once, and the verse already live in place,
 * without a new scene, as a restyled verse (owner, 2026-11-19). A newer choice, or anything else going live
 * meanwhile, wins over a lookup still on its way.
 */
export async function chooseParallelVersion(versionId: number | null): Promise<void> {
  const choice = ++parallelChoice;
  await useBibleStore.getState().setParallelVersion(versionId);
  const live = liveVerse;
  if (live === null || useProjectionStore.getState().base !== live.base) return;
  const parallel = await scheduleItemParallel(live.source);
  if (choice !== parallelChoice || useProjectionStore.getState().base !== live.base) return;
  useProjectionStore.getState().setLiveParallel(parallel);
  recordLiveVerse(live.source);
}

/**
 * A schedule row's passage in the parallel version, or `null`: none is set, it
 * is the row's own version, or that version lacks the passage. The row names
 * its book by id, so its own version's books give the abbrev every version
 * shares (`canonAbbrev`).
 */
export async function scheduleItemParallel(item: PassageSource): Promise<BibleParallel | null> {
  const { bibleBookId, bibleVersionId, chapter, verseFrom, verseTo } = item;
  const { versions } = useBibleStore.getState();
  const setting = useSettingsStore.getState().settings["bible.parallelVersionId"];
  const parallelId = parallelVersionFor(setting, versions, bibleVersionId);
  if (parallelId === null || bibleVersionId === null || bibleBookId === null) return null;
  if (chapter === null || verseFrom === null) return null;
  try {
    const books = await api.bible.books(bibleVersionId);
    const book = books.find((b) => b.id === bibleBookId);
    if (!book) return null;
    const [ours, twins] = await Promise.all([
      api.bible.chapter(book.id, chapter),
      twinChapterVerses(parallelId, books, book.id, chapter),
    ]);
    if (!sameVersification(ours, twins)) {
      warnParallelVersification(parallelId, bibleVersionLabel(versions, parallelId) ?? "", `${book.name} ${chapter}`);
      return null;
    }
    const abbrev = canonAbbrev(book, books.length);
    const passage = await api.bible.passage(parallelId, abbrev, chapter, verseFrom, verseTo ?? verseFrom);
    return passage && { ...passage, versionLabel: bibleVersionLabel(versions, parallelId) };
  } catch (error) {
    // The verse still goes out, alone.
    console.error("[bible] parallel lookup failed", error);
    return null;
  }
}

/** Projects the verse at `index` of a chapter — the tab's, or the live one's when stepping — and keeps that chapter as
 *  the live one: the single implementation behind `goLive()` on a verse target, the LIVE grid and the global ←/→
 *  shortcut (use-global-shortcuts.ts) while scripture is on the projector. */
export function projectVerse(index: number, from: LoadedChapter = useBibleStore.getState()): void {
  const { recordRecent, setLive, versions } = useBibleStore.getState();
  const { bookId, books, chapter, parallelMismatch, parallelVerses, parallelVersionId, versionId, verses } = from;
  const verse = verses[index];
  if (!verse) return;
  const reference = `${verse.bookName} ${verse.chapter}:${verse.verse}`;
  // Resolved HERE and stored in `base`, not looked up at push time:
  // `selectOutput` is a pure function of the projection store and cannot reach
  // into this one. See `BaseContent`'s `bible` variant.
  const versionLabel = bibleVersionLabel(versions, versionId);
  // Claimed here rather than in `goLive()` alone, because `advanceVerse` is a
  // second entry point: ←/→ moves what the congregation is reading, exactly
  // like `advanceSlide` does for a deck, and a deck finishing its conversion
  // must not land on top of it. See `live-intent.ts`.
  claimLiveIntent();
  // A verse of the tab is never a schedule row: ←/→ from a row's verse that
  // went live must take the row's on-air rail down with it.
  useProgramStore.getState().setActive(null);
  // Already loaded beside the chapter, so ←/→ never waits for it.
  const parallel = parallelAt({ parallelVerses, parallelVersionId, versions }, index);
  if (parallelMismatch && parallelVersionId !== null) {
    warnParallelVersification(
      parallelVersionId,
      bibleVersionLabel(versions, parallelVersionId) ?? "",
      `${verse.bookName} ${verse.chapter}`,
    );
  }
  useProjectionStore.getState().setBase({ kind: "bible", text: verse.text, reference, versionLabel, parallel });
  recordLiveVerse({
    bibleVersionId: versionId,
    bibleBookId: bookId,
    chapter,
    verseFrom: verse.verse,
    verseTo: verse.verse,
  });
  setLive({ bookId, books, chapter, index, parallelMismatch, parallelVerses, parallelVersionId, versionId, verses });
  if (bookId !== null && chapter !== null) recordRecent(bookId, chapter, verse.verse, verse.verse);
}

/** Live navigation: the arrows move what the congregation sees, not the
 *  preview — consistent with a deck, where they drive the live slide too. */
export function advanceVerse(direction: 1 | -1): void {
  const { live } = useBibleStore.getState();
  if (live) projectVerse(live.index + direction, live);
}

/** A search hit lives outside the loaded chapter: load it, then preview the
 *  verse the operator actually clicked. */
export async function previewSearchHit(hit: BibleSearchHit): Promise<void> {
  await previewPassage(hit.bookId, hit.chapter, hit.verse);
}

/** Loads a chapter and previews one of its verses — a search hit, a favorite,
 *  a recent passage or a typed reference. False: the chapter has no such
 *  verse (a reference typed past its end), and nothing is previewed. */
export async function previewPassage(bookId: number, chapter: number, verse: number): Promise<boolean> {
  await useBibleStore.getState().setBookAndChapter(bookId, chapter);
  const index = useBibleStore.getState().verses.findIndex((v) => v.verse === verse);
  if (index >= 0) previewVerse(index);
  return index >= 0;
}

/** A schedule row's chapter, in the row's own version; `null` when that version, or the chapter, is gone. */
async function itemChapter({ bibleBookId, bibleVersionId, chapter }: BibleScheduleItem): Promise<LoadedChapter | null> {
  if (bibleBookId === null || chapter === null) return null;
  const tab = useBibleStore.getState();
  const versionId = bibleVersionId ?? tab.versionId;
  const books = versionId === null || versionId === tab.versionId ? tab.books : await api.bible.books(versionId);
  const loaded = await loadChapter(versionId, books, bibleBookId, chapter);
  return loaded.verses.length > 0 ? loaded : null;
}

/**
 * A schedule row's verse, walked like one of the Bible tab (owner, 2026-11-06:
 * PREVIEW shows the row's whole chapter): the chapter is loaded there and that
 * verse previewed — only for a verse that exists (↓ on a chapter's last verse
 * must not reload it for nothing), and only while the operator is still on
 * that row.
 */
export async function previewItemVerse(item: BibleScheduleItem, verse: number): Promise<void> {
  const { target } = usePreviewStore.getState();
  const loaded = await itemChapter(item);
  const index = loaded?.verses.findIndex((v) => v.verse === verse) ?? -1;
  if (!loaded || index < 0 || usePreviewStore.getState().target !== target) return;
  useBibleStore.setState(loaded);
  previewVerse(index, item);
}

/**
 * A schedule row's verse just went live: its chapter becomes the live one, so
 * → and a remote's PageDown walk on right away (owner, 2026-11-06) — a range's
 * from its last verse. Only while that verse is still what is live. The Bible
 * tab goes there too, but never over a verse of it waiting in PREVIEW: a row
 * reached by a video's «next» must not take the operator's next verse away.
 */
export async function openLiveItemChapter(item: BibleScheduleItem): Promise<void> {
  const { base } = useProjectionStore.getState();
  const loaded = await itemChapter(item);
  if (!loaded || useProjectionStore.getState().base !== base) return;
  const last = item.verseTo ?? item.verseFrom;
  const index = loaded.verses.findIndex((v) => v.verse === last);
  if (index >= 0) useBibleStore.getState().setLive({ ...loaded, index });
  if (usePreviewStore.getState().target?.kind !== "verse") useBibleStore.setState(loaded);
}

/** Builds the drag/schedule payload for the verse at `index` of the loaded
 *  chapter — shared by the click-to-add footer button and the draggable row,
 *  so both add exactly the same item. */
export function buildVerseDrag(index: number): DraggedVerse | null {
  const { bookId, chapter, verses, versionId } = useBibleStore.getState();
  const verse = verses[index];
  if (!verse || versionId === null || bookId === null || chapter === null) return null;
  return {
    bibleVersionId: versionId,
    bibleBookId: bookId,
    chapter,
    verseFrom: verse.verse,
    verseTo: verse.verse,
    reference: `${verse.bookName} ${verse.chapter}:${verse.verse}`,
    text: verse.text,
  };
}

/** Adds the verse at `index` of the loaded chapter to the program. */
export function addVerseToSchedule(index: number): void {
  const payload = buildVerseDrag(index);
  if (!payload) return;
  useProgramStore.getState().addItem({ kind: "bible", ...payload });
}
