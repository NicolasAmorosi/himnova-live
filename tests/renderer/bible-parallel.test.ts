/**
 * A verse in two languages side by side («En paralelo»): the parallel travels
 * dressed in the output like the verse, the Bible tab keeps its twin chapter
 * aligned by verse NUMBER so ←/→ never wait, and a schedule row looks its
 * passage up in main without letting a newer GO LIVE lose to it.
 */
import { beforeEach, describe, expect, test, vi } from "vitest";
import { selectOutput, useProjectionStore } from "@renderer/stores/projection.store";
import { alignByNumber, parallelVersionFor, sameVersification, useBibleStore } from "@renderer/stores/bible.store";
import { useSettingsStore } from "@renderer/stores/settings.store";
import { useDisplayStore } from "@renderer/stores/display.store";
import { usePreviewStore } from "@renderer/stores/preview.store";
import { useProgramStore } from "@renderer/stores/program.store";
import { bibleOutputFor } from "@renderer/lib/bible-output";
import { DEFAULT_SETTINGS } from "@shared/types/settings";
import { stageOutputFor } from "@renderer/lib/stage-output";
import { advanceVerse, chooseParallelVersion, projectVerse } from "@renderer/lib/actions/bible";
import { goLive } from "@renderer/lib/actions/playback";
import { previewScheduleItem } from "@renderer/lib/actions/preview";
import { scheduleRowParallel } from "@renderer/lib/hooks/use-preview";
import type { BibleScheduleItem } from "@renderer/lib/actions/bible";
import { DEFAULT_BIBLE_STYLE } from "@shared/types/bible-style";
import type { BibleBookDTO, BibleVerseDTO, BibleVersionDTO } from "@shared/types/bible";

const initialProjection = useProjectionStore.getState();
const JOHN = { text: "Jesus wept.", reference: "John 11:35", versionLabel: "English" };

const version = (id: number, name: string): BibleVersionDTO => ({
  id,
  code: name,
  name,
  language: id === 1 ? "es" : "en",
  isBuiltin: id === 1,
  verseCount: 0,
});
const VERSIONS = [version(1, "RV1909"), version(2, "English")];

/** Juan is book 43 of version 1 (verses 1-20), John book 143 of version 2 —
 *  which leaves verse 3 out, so position and number part ways from there. */
const book = (id: number, versionId: number, name: string): BibleBookDTO => ({
  id,
  versionId,
  position: 43,
  abbrev: "jo",
  name,
  testament: "NT",
  chapterCount: 21,
});
const verse = (bookId: number, n: number): BibleVerseDTO => ({
  id: bookId * 1000 + n,
  bookId,
  bookName: bookId === 143 ? "John" : "Juan",
  chapter: 3,
  verse: n,
  text: `${bookId}:${n}`,
});

let passageCalls: unknown[] = [];
/** When set, main's answer to `bible:passage` waits for it. */
let passageGate: Promise<void> | null = null;

async function answer(channel: string, req: Record<string, unknown>): Promise<unknown> {
  if (channel === "bible:passage") {
    passageCalls.push(req);
    await passageGate;
  }
  switch (channel) {
    case "bible:books":
      return [req["versionId"] === 2 ? book(143, 2, "John") : book(43, 1, "Juan")];
    case "bible:chapter":
      return Array.from({ length: 20 }, (_, i) => verse(req["bookId"] as number, i + 1)).filter(
        (v) => !(v.bookId === 143 && v.verse === 3),
      );
    case "bible:passage":
      return req["versionId"] === 2 ? { text: "For God so loved the world.", reference: "John 3:16" } : null;
    default:
      return null;
  }
}

beforeEach(() => {
  passageCalls = [];
  passageGate = null;
  (window as unknown as { worship: unknown }).worship = {
    invoke: vi.fn(async (channel: string, req: Record<string, unknown>) => ({ ok: true, data: await answer(channel, req) })),
    on: () => () => {},
  };
  useProjectionStore.setState(initialProjection, true);
  useSettingsStore.setState((s) => ({ settings: { ...s.settings, "bible.parallelVersionId": null } }));
  useBibleStore.setState({ versions: VERSIONS, versionId: 1, books: [book(43, 1, "Juan")] });
  usePreviewStore.getState().clear();
  useDisplayStore.setState({ openIfNeeded: async () => {} });
});

describe("versification", () => {
  const chapter = (bookId: number, numbers: number[]) => numbers.map((n) => verse(bookId, n));

  test("a twin chapter that ends elsewhere is numbered otherwise: one column, never a false pair", () => {
    // Diodati's 1 S 24 starts at RV's 23:29, so it has one verse more.
    expect(sameVersification(chapter(43, [1, 2, 3]), chapter(143, [1, 2, 3, 4]))).toBe(false);
    expect(sameVersification(chapter(43, [1, 2, 3, 4]), chapter(143, [1, 2, 3]))).toBe(false);
  });

  test("a verse left out inside the chapter is a gap, still paired by number", () => {
    expect(sameVersification(chapter(43, [1, 2, 3, 4]), chapter(143, [1, 2, 4]))).toBe(true);
    expect(sameVersification(chapter(43, [1, 2, 3]), [])).toBe(true);
  });
});

describe("the output", () => {
  test("a verse with no parallel is the one column it always was", () => {
    useProjectionStore.getState().setBase({ kind: "bible", text: "Jesús lloró.", reference: "Juan 11:35", versionLabel: null });
    expect(selectOutput(useProjectionStore.getState())).toMatchObject({
      kind: "bible",
      text: "Jesús lloró.",
      reference: "Juan 11:35",
      versionLabel: null,
      parallel: null,
      style: DEFAULT_BIBLE_STYLE,
    });
  });

  test("a parallel travels inside the output, and PREVIEW's builder gives the same", () => {
    const content = { text: "Jesús lloró.", reference: "Juan 11:35", versionLabel: "RV1909", parallel: JOHN };
    useProjectionStore.getState().setBase({ kind: "bible", ...content });
    const { videoUnderlay, slideVideo, plates, transition, ...live } = selectOutput(useProjectionStore.getState());
    expect(live).toEqual(bibleOutputFor(content, DEFAULT_BIBLE_STYLE));
    expect(live).toMatchObject({ parallel: JOHN });
    expect([videoUnderlay, slideVideo, plates.length, transition.epoch]).toEqual([null, null, 0, 0]);
  });

  test("the musicians' screen shows the verse in its own version only", () => {
    useProjectionStore.getState().setBase({ kind: "bible", text: "Jesús lloró.", reference: "Juan 11:35", versionLabel: null, parallel: JOHN });
    const next = { verses: [verse(43, 35), verse(43, 36)], index: 0 };
    const stage = stageOutputFor(useProjectionStore.getState(), next, null, {
      countdown: null,
      message: null,
      settings: DEFAULT_SETTINGS,
    });
    expect(stage.current).toMatchObject({ kind: "bible", text: "Jesús lloró.", parallel: null });
    expect(stage.next).toMatchObject({ kind: "bible", text: "43:36", parallel: null });
  });
});

describe("which version is the parallel", () => {
  test("none, the verse's own version, or one deleted since all mean none", () => {
    expect(parallelVersionFor(null, VERSIONS, 1)).toBeNull();
    expect(parallelVersionFor(1, VERSIONS, 1)).toBeNull();
    expect(parallelVersionFor(9, VERSIONS, 1)).toBeNull();
    expect(parallelVersionFor(2, VERSIONS, 1)).toBe(2);
    expect(parallelVersionFor(2, VERSIONS, null)).toBe(2);
  });

  test("twins are aligned by verse number, a verse the other lacks is null", () => {
    const twins = [verse(143, 1), verse(143, 2), verse(143, 4)];
    expect(alignByNumber([verse(43, 1), verse(43, 3), verse(43, 4)], twins).map((v) => v?.text ?? null)).toEqual([
      "143:1",
      null,
      "143:4",
    ]);
  });
});

describe("the Bible tab", () => {
  test("loads the twin chapter with the chapter, and ←/→ project both at once", async () => {
    useSettingsStore.setState((s) => ({ settings: { ...s.settings, "bible.parallelVersionId": 2 } }));
    await useBibleStore.getState().setBookAndChapter(43, 3);
    const { parallelVersionId, parallelVerses, verses } = useBibleStore.getState();
    expect(parallelVersionId).toBe(2);
    // John leaves verse 3 out: from there position and number differ.
    expect(parallelVerses.map((v) => v?.verse ?? null).slice(0, 5)).toEqual([1, 2, null, 4, 5]);
    expect(parallelVerses).toHaveLength(verses.length);

    projectVerse(15);
    expect(useProjectionStore.getState().base).toEqual({
      kind: "bible",
      text: "43:16",
      reference: "Juan 3:16",
      versionLabel: "RV1909",
      parallel: { text: "143:16", reference: "John 3:16", versionLabel: "English" },
    });
    // A verse the parallel lacks goes out alone — and nothing awaited.
    projectVerse(1);
    advanceVerse(1);
    expect(useProjectionStore.getState().base).toMatchObject({ reference: "Juan 3:3", parallel: null });
  });

  test("choosing the parallel reaches PREVIEW's chapter and the live verse at once, in place", async () => {
    await useBibleStore.getState().setBookAndChapter(43, 3);
    projectVerse(15);
    const epoch = useProjectionStore.getState().sceneEpoch;

    await chooseParallelVersion(2);
    expect(useBibleStore.getState().parallelVerses[15]?.text).toBe("143:16");
    expect(useProjectionStore.getState().base).toMatchObject({
      reference: "Juan 3:16",
      parallel: { text: "For God so loved the world.", reference: "John 3:16", versionLabel: "English" },
    });
    // Not a new scene: the projector cuts to it, as to a restyled verse.
    expect(useProjectionStore.getState().sceneEpoch).toBe(epoch);

    await chooseParallelVersion(null);
    expect(useBibleStore.getState()).toMatchObject({ parallelVersionId: null, parallelVerses: [] });
    expect(useProjectionStore.getState().base).toMatchObject({ reference: "Juan 3:16", parallel: null });
  });

  test("a verse that left the air is not touched by a parallel chosen later", async () => {
    await useBibleStore.getState().setBookAndChapter(43, 3);
    projectVerse(15);
    // Another verse went live by another path (a schedule row of no parallel lookup, say).
    const other = { kind: "bible" as const, text: "otra cosa", reference: "Juan 1:1", versionLabel: null, parallel: null };
    useProjectionStore.getState().setBase(other);
    await chooseParallelVersion(2);
    expect(useProjectionStore.getState().base).toBe(other);
  });

  test("the browsed version itself as the parallel is none", async () => {
    useSettingsStore.setState((s) => ({ settings: { ...s.settings, "bible.parallelVersionId": 1 } }));
    await useBibleStore.getState().setBookAndChapter(43, 3);
    expect(useBibleStore.getState()).toMatchObject({ parallelVersionId: null, parallelVerses: [] });
  });
});

describe("a schedule row", () => {
  function addRow() {
    useProgramStore.getState().newProgram();
    useProgramStore.getState().addItem({
      kind: "bible",
      bibleVersionId: 1,
      bibleBookId: 43,
      chapter: 3,
      verseFrom: 16,
      verseTo: null,
      reference: "Juan 3:16",
      text: "Porque de tal manera…",
    });
    previewScheduleItem(0);
  }

  test("goes live with its passage in the parallel version, found by the book's abbrev", async () => {
    useSettingsStore.setState((s) => ({ settings: { ...s.settings, "bible.parallelVersionId": 2 } }));
    addRow();
    await goLive();
    expect(passageCalls).toEqual([{ versionId: 2, bookAbbrev: "jo", chapter: 3, verseFrom: 16, verseTo: 16 }]);
    expect(useProjectionStore.getState().base).toMatchObject({
      kind: "bible",
      reference: "Juan 3:16",
      parallel: { text: "For God so loved the world.", reference: "John 3:16", versionLabel: "English" },
    });
    expect(useProgramStore.getState().activeIndex).toBe(0);
  });

  test("a parallel chosen while the row is live reaches it in place", async () => {
    addRow();
    await goLive();
    const epoch = useProjectionStore.getState().sceneEpoch;
    await chooseParallelVersion(2);
    expect(useProjectionStore.getState().base).toMatchObject({
      reference: "Juan 3:16",
      parallel: { text: "For God so loved the world.", reference: "John 3:16" },
    });
    expect(useProjectionStore.getState().sceneEpoch).toBe(epoch);
  });

  test("a parallel chosen with the tab on another chapter is what → brings to the live verse", async () => {
    await useBibleStore.getState().setBookAndChapter(43, 3);
    projectVerse(15);
    await useBibleStore.getState().setBookAndChapter(43, 4);
    await chooseParallelVersion(2);
    advanceVerse(1);
    expect(useProjectionStore.getState().base).toMatchObject({
      reference: "Juan 3:17",
      parallel: { reference: "John 3:17" },
    });
  });

  test("a verse sent while the new parallel is looked up keeps its own", async () => {
    addRow();
    await goLive();
    let answerPassage = () => {};
    passageGate = new Promise((resolve) => (answerPassage = resolve));
    const choosing = chooseParallelVersion(2);
    await vi.waitFor(() => expect(passageCalls.length).toBeGreaterThan(0));
    const other = { kind: "bible" as const, text: "otra", reference: "Juan 1:1", versionLabel: null, parallel: null };
    useProjectionStore.getState().setBase(other);
    answerPassage();
    await choosing;
    expect(useProjectionStore.getState().base).toBe(other);
  });

  test("with no parallel it goes live alone, asking main nothing", async () => {
    addRow();
    await goLive();
    expect(passageCalls).toEqual([]);
    expect(useProjectionStore.getState().base).toMatchObject({ reference: "Juan 3:16", parallel: null });
  });

  test("a verse sent while its parallel is looked up wins", async () => {
    useSettingsStore.setState((s) => ({ settings: { ...s.settings, "bible.parallelVersionId": 2 } }));
    await useBibleStore.getState().setBookAndChapter(43, 3);
    addRow();
    let answerPassage = () => {};
    passageGate = new Promise((resolve) => (answerPassage = resolve));
    const row = goLive();
    await vi.waitFor(() => expect(passageCalls).toHaveLength(1));
    // The operator sends a verse of the tab before main answers.
    usePreviewStore.getState().setTarget({ kind: "verse", verseIndex: 0 });
    await goLive();
    answerPassage();
    await row;
    expect(useProjectionStore.getState().base).toMatchObject({
      reference: "Juan 3:1",
      parallel: { reference: "John 3:1" },
    });
    expect(useProgramStore.getState().activeIndex).toBeNull();
  });
});

/** PREVIEW's three readers of a row (the column, the slide grid, the top bar) each looked its parallel up: 15 IPC
 *  calls in main for one click instead of 5 (2026-11-15 audit, R26). */
describe("PREVIEW's lookup of a row", () => {
  const row = (): BibleScheduleItem => ({
    id: 1,
    kind: "bible",
    bibleVersionId: 1,
    bibleBookId: 43,
    chapter: 3,
    verseFrom: 16,
    verseTo: null,
    reference: "Juan 3:16",
    text: "Porque de tal manera…",
  } as BibleScheduleItem);
  const calls = () => (window as unknown as { worship: { invoke: ReturnType<typeof vi.fn> } }).worship.invoke.mock.calls.length;
  const ask = (item: BibleScheduleItem, setting: number | null) => {
    useSettingsStore.setState((s) => ({ settings: { ...s.settings, "bible.parallelVersionId": setting } }));
    return scheduleRowParallel(item, setting, useBibleStore.getState().versions);
  };

  test("is asked of main once for the same row, and again for an edited row or another parallel", async () => {
    const item = row();
    const first = await ask(item, 2);
    const once = calls();
    expect(first).toMatchObject({ reference: "John 3:16" });
    expect(await Promise.all([ask(item, 2), ask(item, 2)])).toEqual([first, first]);
    expect(calls()).toBe(once);

    await ask(row(), 2);
    expect(calls()).toBe(2 * once);
    // Its own version: no parallel, and nothing to ask.
    expect(await ask(item, 1)).toBeNull();
    expect(await ask(item, 2)).toEqual(first);
    expect(calls()).toBe(3 * once);
  });

  test("a lookup that found nothing is asked again", async () => {
    // A book this version does not have.
    const item = { ...row(), bibleBookId: 99 };
    const before = calls();
    expect(await ask(item, 2)).toBeNull();
    const once = calls() - before;
    await ask(item, 2);
    expect(calls() - before).toBe(2 * once);
  });
});
