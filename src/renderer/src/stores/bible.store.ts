import { create } from "zustand";
import {
  passageReference,
  type BibleBookDTO,
  type BibleBookmark,
  type BibleVerseDTO,
  type BibleVersionDTO,
} from "@shared/types/bible";
import type { BibleParallel } from "@shared/types/projection";
import { api } from "@renderer/lib/api";
import { useSettingsStore } from "@renderer/stores/settings.store";
import { usePreviewStore } from "@renderer/stores/preview.store";
import { sameBook } from "@shared/bible-canon";
import { t } from "@renderer/lib/i18n/i18n-provider";
import { toast } from "@renderer/lib/toast";

/** A verse PREVIEW target is an index into the chapter loaded HERE, so a
 *  different chapter makes it name another verse: Juan 3:16 previewed, then
 *  Romanos 8 browsed, and PREVIEW — and Enter — became Romanos 8:16 with
 *  nothing to show it had changed. Nothing in PREVIEW beats the wrong verse. */
function dropVersePreview(): void {
  if (usePreviewStore.getState().target?.kind === "verse") usePreviewStore.getState().clear();
}

/** Which version a verse of `ownVersionId` also goes out in: the setting
 *  (`bible.parallelVersionId`), unless it names that same version or one no
 *  longer installed — both mean none. */
export function parallelVersionFor(
  setting: number | null,
  versions: readonly BibleVersionDTO[],
  ownVersionId: number | null,
): number | null {
  return setting !== null && setting !== ownVersionId && versions.some((version) => version.id === setting)
    ? setting
    : null;
}

/** `verses`' twins in another version's same chapter, by verse NUMBER, never by
 *  position: a version that leaves a verse out must not shift every verse after
 *  it onto its neighbour's text. `null` where it lacks one. */
export function alignByNumber(
  verses: readonly BibleVerseDTO[],
  twins: readonly BibleVerseDTO[],
): (BibleVerseDTO | null)[] {
  const byNumber = new Map(twins.map((verse) => [verse.verse, verse]));
  return verses.map((verse) => byNumber.get(verse.verse) ?? null);
}

/**
 * Whether another version's same chapter numbers its verses like `verses`: it ends on the same verse.
 * Diodati 1885 numbers 44 chapters otherwise (its 1 S 24:1 is RV 1909's 23:29), and pairing those by
 * number put another verse beside the one being read — such a chapter goes out in one column, with a
 * word to the operator (owner, 2026-11-10). A verse a version leaves out INSIDE a chapter is not that:
 * the chapter still ends where ours does, and that verse alone goes out without its twin.
 */
export function sameVersification(verses: readonly BibleVerseDTO[], twins: readonly BibleVerseDTO[]): boolean {
  const last = (list: readonly BibleVerseDTO[]) => list.reduce((max, verse) => Math.max(max, verse.verse), 0);
  return twins.length === 0 || verses.length === 0 || last(verses) === last(twins);
}

/** The operator hears it once per chapter and version, not on every verse stepped through. */
const warnedVersification = new Set<string>();

export function warnParallelVersification(versionId: number, versionName: string, chapterLabel: string): void {
  const key = `${versionId}:${chapterLabel}`;
  if (warnedVersification.has(key)) return;
  warnedVersification.add(key);
  toast.info(t("bible.parallelMismatch", { version: versionName, chapter: chapterLabel }));
}

/** `bookId`'s chapter in version `twinVersionId`, its book found by what it is (`sameBook`) — no
 *  verses when that version lacks it. */
export async function twinChapterVerses(
  twinVersionId: number,
  books: readonly BibleBookDTO[],
  bookId: number,
  chapter: number,
): Promise<BibleVerseDTO[]> {
  const book = books.find((b) => b.id === bookId);
  if (!book) return [];
  const theirs = await api.bible.books(twinVersionId);
  const twin = theirs.find((b) => sameBook(b, theirs.length, book, books.length) && chapter <= b.chapterCount);
  return twin ? api.bible.chapter(twin.id, chapter) : [];
}

type ParallelChapter = { versionId: number; verses: BibleVerseDTO[] } | null;

/** The parallel version's same chapter, its book found by what it is
 *  (`sameBook`, as `setVersion` does) — `null` when no parallel applies, no
 *  verses when that version lacks the chapter. Never a rejection: a failed
 *  lookup must not keep the browsed chapter from loading. */
async function parallelChapter(
  versions: readonly BibleVersionDTO[],
  versionId: number,
  books: readonly BibleBookDTO[],
  bookId: number,
  chapter: number,
): Promise<ParallelChapter> {
  const setting = useSettingsStore.getState().settings["bible.parallelVersionId"];
  const parallelId = parallelVersionFor(setting, versions, versionId);
  if (parallelId === null || !books.some((b) => b.id === bookId)) return null;
  try {
    return { versionId: parallelId, verses: await twinChapterVerses(parallelId, books, bookId, chapter) };
  } catch (error) {
    console.error("[bible] parallel chapter failed", error);
    return null;
  }
}

function parallelState(
  parallel: ParallelChapter,
  verses: readonly BibleVerseDTO[],
): Pick<LoadedChapter, "parallelVersionId" | "parallelVerses" | "parallelMismatch"> {
  const aligned = parallel !== null && sameVersification(verses, parallel.verses);
  return {
    parallelVersionId: parallel?.versionId ?? null,
    parallelVerses: parallel && aligned ? alignByNumber(verses, parallel.verses) : [],
    parallelMismatch: parallel !== null && !aligned,
  };
}

/** A chapter with everything a verse of it goes out with: the one the tab shows, or the one on air (`live`). */
export type LoadedChapter = {
  books: BibleBookDTO[];
  versionId: number | null;
  bookId: number | null;
  chapter: number | null;
  verses: BibleVerseDTO[];
  /** The parallel version that applies to this one, and its same
   *  chapter aligned to `verses` by number — loaded WITH the chapter, so
   *  `projectVerse` and ←/→ never wait for it. A `null` entry is a verse that
   *  version lacks: it goes out alone. */
  parallelVersionId: number | null;
  parallelVerses: (BibleVerseDTO | null)[];
  /** The parallel version numbers this chapter otherwise (`sameVersification`): it goes out alone. */
  parallelMismatch: boolean;
};

/** A version with no chapter open. */
const noChapter = (versionId: number | null, books: BibleBookDTO[]): LoadedChapter => ({
  versionId,
  books,
  bookId: null,
  chapter: null,
  verses: [],
  ...parallelState(null, []),
});

/** Reads a chapter and its parallel, for the tab or for what is on air. */
export async function loadChapter(
  versionId: number | null,
  books: BibleBookDTO[],
  bookId: number,
  chapter: number,
): Promise<LoadedChapter> {
  const { versions } = useBibleStore.getState();
  const [verses, parallel] = await Promise.all([
    api.bible.chapter(bookId, chapter),
    versionId === null ? null : parallelChapter(versions, versionId, books, bookId, chapter),
  ]);
  return { versionId, books, bookId, chapter, verses, ...parallelState(parallel, verses) };
}

type BibleStoreState = LoadedChapter & {
  versions: BibleVersionDTO[];
  /** The verse on air and its chapter, kept apart from the tab's: looking up the next passage must not take ←/→, the
   *  LIVE grid and the stage's «next» away from the one being read (owner, 2026-12-22). Of a verse, so read only while
   *  `base` is one: what replaces it on the projector does not clear this. `null` while a schedule row's loads. */
  live: (LoadedChapter & { index: number }) | null;
  favorites: BibleBookmark[];
  recents: BibleBookmark[];

  loadVersions: () => Promise<void>;
  /** «En paralelo»: saved, and the twins of the browsed chapter and of the one on air loaded. */
  setParallelVersion: (versionId: number | null) => Promise<void>;
  /** Reloads the parallel chapter for what is browsed now, and for what is on air. */
  refreshParallel: () => Promise<void>;
  loadBookmarks: () => Promise<void>;
  /** Stars or unstars the verse at `index` of the loaded chapter. */
  setFavorite: (index: number, favorite: boolean) => Promise<void>;
  /** A passage went live — from this tab or from a program row. */
  recordRecent: (bookId: number, chapter: number, verseFrom: number, verseTo: number) => void;
  reorderVersions: (ids: number[]) => Promise<void>;
  setVersion: (versionId: number) => Promise<void>;
  setBookAndChapter: (bookId: number, chapter: number) => Promise<void>;
  setLive: (live: BibleStoreState["live"]) => void;
};

export const useBibleStore = create<BibleStoreState>((set, get) => ({
  ...noChapter(null, []),
  versions: [],
  live: null,
  favorites: [],
  recents: [],

  /**
   * Re-reads the installed versions and settles on which one is browsed.
   *
   * Three rules, in order, and each of them is there because the other two
   * are wrong on their own:
   *
   * 1. **Keep what is already open.** This runs again after every import,
   *    rename and delete; switching the operator to another version because a
   *    list was refreshed would lose the chapter they were reading.
   * 2. **Otherwise the default** (`bible.defaultVersionId`) — which is the
   *    whole point of that setting.
   * 3. **Otherwise the first one.** What the app always did, now only as a
   *    last resort: it is an insertion order nobody chose.
   *
   * Reading settings at call time rather than subscribing is deliberate and
   * safe here because `App` hydrates this AFTER `loadSettings()` — the one
   * ordering that matters, and the reason the Bible tab does not load them on
   * its own mount any more.
   */
  loadVersions: async () => {
    const versions = await api.bible.versions();
    set({ versions });

    const current = get().versionId;
    // The parallel may be the version just deleted, or the one just imported.
    const defaultId = useSettingsStore.getState().settings["bible.defaultVersionId"];
    const next = versions.find((version) => version.id === defaultId) ?? versions[0];
    if (current !== null && versions.some((version) => version.id === current)) await get().refreshParallel();
    else if (next) await get().setVersion(next.id);
    // Every version was deleted: the browser has to empty out rather than keep
    // showing the chapter of a bible that is gone.
    else set(noChapter(null, []));

    // The live verse's own version deleted, and not followed into another (`setVersion`): it stays on the projector, and
    // ←/→ stop there instead of going on without the version's name.
    const { live } = get();
    if (live && live.versionId !== null && !versions.some((version) => version.id === live.versionId)) set({ live: null });
  },

  /**
   * Applies the operator's manual arrangement of the installed versions.
   *
   * It lives here rather than in the Settings section that owns the drag
   * because `versions` is also what the Bible tab's picker offers: a local
   * copy in the settings panel would leave the picker showing yesterday's
   * order until something else happened to reload the store.
   *
   * Optimistic, then replaced by what main actually stored — the same shape as
   * `ProgramsModal`'s reorder, and for the same reason: the drop has to land
   * under the cursor immediately, and the persisted order is the one that
   * survives. A failure reloads rather than leaving the optimistic guess on
   * screen pretending to be saved.
   */
  reorderVersions: async (ids) => {
    const byId = new Map(get().versions.map((version) => [version.id, version]));
    const optimistic = ids.map((id) => byId.get(id)).filter((version) => version !== undefined);
    // Only a complete permutation is applied optimistically: anything else
    // would DROP a version from the picker until main answered.
    if (optimistic.length === byId.size) set({ versions: optimistic });
    try {
      set({ versions: await api.bible.reorder(ids) });
    } catch (error) {
      console.error("[bible] reorder failed", error);
      await get().loadVersions();
    }
  },

  /**
   * Another version, on the same passage when it has it (owner, 2026-11-06):
   * the book found by what it is, not by its row (`sameBook`), the chapter,
   * and the verse in PREVIEW followed by number. So is the live one while the
   * tab is on its chapter: its ←/→ go on through this version's text (what is
   * on the projector only changes with the next verse). A passage the version
   * lacks leaves the tab with no chapter, as before, and the live one alone.
   */
  setVersion: async (versionId) => {
    const books = await api.bible.books(versionId);
    const before = get();
    const { chapter } = before;
    const oldBook = before.books.find((book) => book.id === before.bookId);
    const book =
      oldBook && chapter !== null
        ? books.find((b) => sameBook(b, books.length, oldBook, before.books.length) && chapter <= b.chapterCount)
        : undefined;
    if (!book || chapter === null) {
      dropVersePreview();
      set(noChapter(versionId, books));
      return;
    }
    const loaded = await loadChapter(versionId, books, book.id, chapter);
    const follow = (index: number) => {
      const number = before.verses[index]?.verse;
      return number === undefined ? -1 : loaded.verses.findIndex((verse) => verse.verse === number);
    };
    const target = usePreviewStore.getState().target;
    if (target?.kind === "verse") {
      const index = follow(target.verseIndex);
      if (index < 0) usePreviewStore.getState().clear();
      else usePreviewStore.getState().setTarget({ ...target, verseIndex: index });
    }
    const { live } = get();
    const onAir = live?.bookId === before.bookId && live?.chapter === chapter ? follow(live.index) : -1;
    set({ ...loaded, ...(onAir >= 0 ? { live: { ...loaded, index: onAir } } : {}) });
  },

  setBookAndChapter: async (bookId, chapter) => {
    const { books, versionId } = get();
    const loaded = await loadChapter(versionId, books, bookId, chapter);
    const { bookId: currentBook, chapter: currentChapter } = get();
    if (bookId !== currentBook || chapter !== currentChapter) dropVersePreview();
    set(loaded);
  },

  setParallelVersion: async (versionId) => {
    // The verse already live is `chooseParallelVersion`'s (`lib/actions/bible.ts`), which calls this.
    // The mirror is written at once (`update`), so the reload already reads it.
    const saved = useSettingsStore.getState().update({ "bible.parallelVersionId": versionId });
    await get().refreshParallel();
    await saved;
  },

  refreshParallel: async () => {
    const before = get();
    const reload = async ({ bookId, books, chapter, verses, versionId }: LoadedChapter) =>
      parallelState(
        versionId === null || bookId === null || chapter === null
          ? null
          : await parallelChapter(before.versions, versionId, books, bookId, chapter),
        verses,
      );
    const [tab, onAir] = await Promise.all([reload(before), before.live && reload(before.live)]);
    // A chapter loaded meanwhile brought its own.
    if (get().verses === before.verses) set(tab);
    const { live } = get();
    if (live && onAir && live.verses === before.live?.verses) set({ live: { ...live, ...onAir } });
  },

  setLive: (live) => set({ live }),

  loadBookmarks: async () => {
    const [favorites, recents] = await Promise.all([api.bible.favorites(), api.bible.recents()]);
    set({ favorites, recents });
  },

  setFavorite: async (index, favorite) => {
    const { bookId, chapter, verses } = get();
    const verse = verses[index];
    if (!verse || bookId === null || chapter === null) return;
    set({ favorites: await api.bible.setFavorite(bookId, chapter, verse.verse, favorite) });
  },

  // Fire and forget: going live never waits on it, and a failed write only
  // costs the list one passage.
  recordRecent: (bookId, chapter, verseFrom, verseTo) => {
    api.bible
      .recordRecent(bookId, chapter, verseFrom, verseTo)
      .then((recents) => set({ recents }))
      .catch((error: unknown) => console.error("[bible] recordRecent failed", error));
  },
}));

/** Whether `bookmark` covers `verse` of `abbrev` `chapter`. */
export function bookmarkCovers(bookmark: BibleBookmark, abbrev: string, chapter: number, verse: number): boolean {
  return (
    bookmark.bookAbbrev === abbrev &&
    bookmark.chapter === chapter &&
    bookmark.verseFrom <= verse &&
    verse <= bookmark.verseTo
  );
}

/**
 * The label a verse coming from `versionId` projects under, or `null` when
 * there is nothing to print.
 *
 * It is the version's NAME, which is also what the operator can rename — that
 * is the lever. «Reina-Valera 1909» is too long to sit under a verse on a
 * three-metre screen, and the short form every church actually uses («RV1909»)
 * is a preference, not a fact the app can derive: a Spanish congregation
 * writes RV60 and an Italian one writes NR94. So there is no second `abbrev`
 * column and no formatting rule here — the name IS the label, and Settings ▸
 * Bible is where it gets shortened.
 *
 * `null` for an unknown id rather than a placeholder: a saved program whose
 * version was deleted has a `set null` FK, and printing «(unknown)» under
 * a verse in front of the congregation would be worse than printing nothing.
 */
export function bibleVersionLabel(
  versions: readonly BibleVersionDTO[],
  versionId: number | null,
): string | null {
  if (versionId === null) return null;
  return versions.find((version) => version.id === versionId)?.name ?? null;
}

/** The verse at `index` of the loaded chapter in the parallel version, as it
 *  goes out beside it — or `null`: none applies, or that version lacks it. */
export function parallelAt(
  state: Pick<LoadedChapter, "parallelVersionId" | "parallelVerses"> & Pick<BibleStoreState, "versions">,
  index: number,
): BibleParallel | null {
  const twin = state.parallelVerses[index];
  if (!twin) return null;
  return {
    text: twin.text,
    reference: passageReference(twin.bookName, twin.chapter, twin.verse, twin.verse),
    versionLabel: bibleVersionLabel(state.versions, state.parallelVersionId),
  };
}
