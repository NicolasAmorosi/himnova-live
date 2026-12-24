import fs from "node:fs";
import path from "node:path";
import { IpcError } from "@shared/ipc/result";
import type { SongFileFormat } from "@shared/song-file-limits";
import { translationByLine } from "@shared/song-text";
import type { Song, SongImportResult, SongSection, SongUpsert } from "@shared/types/song";
import { mt } from "../i18n";
import { findEasyWorshipData, songIdentity, type SongsRead } from "../songs/easyworship";
import { readOpenLyricsFiles } from "../songs/openlp";
import { readSongTextFiles } from "../songs/text-files";
import createSongDbWorker from "../songs/song-db-worker?nodeWorker";
import type { SongDbJob, SongDbReply } from "../songs/song-db-worker";
import { fromFile } from "../db/repositories/songs.repo";
import { getDbHandle, getSettingsRepo, getSongsRepo } from "./repos";

/** SQLite's own first bytes: EasyWorship 2009 and older kept their songs in
 *  Paradox tables (`Songs.DB` + `Songs.MB`), another format altogether. */
function isSqlite(file: string): boolean {
  try {
    const head = Buffer.alloc(16);
    const fd = fs.openSync(file, "r");
    try {
      fs.readSync(fd, head, 0, 16, 0);
    } finally {
      fs.closeSync(fd);
    }
    return head.toString("latin1") === "SQLite format 3\0";
  } catch {
    return false;
  }
}

/** How long a song database may take on its thread before the import gives up on it. A real OpenLP songbook of
 *  2 565 songs (8 MB) reads in 0.13 s on an M-series Mac, twice that (5 130 songs, 16 MB) in 0.22 s, and 5 000
 *  EasyWorship songs in 0.16 s: this leaves a slow church PC reading from a pen drive or a share over a hundred times
 *  that. Main is free meanwhile; only the import waits. */
export const SONG_DB_READ_TIMEOUT_MS = 30_000;

/**
 * One song database read on `song-db-worker.ts`, answered with its songs. Its errors, a thread that died and the
 * clock all reject: the caller tells the operator the database could not be read. At the clock the thread is asked
 * to stop and never waited for: one stuck inside SQLite's own loop does not stop (better-sqlite3 has no interrupt).
 */
function readSongDatabase(job: SongDbJob): Promise<SongsRead> {
  return new Promise((resolve, reject) => {
    const worker = createSongDbWorker({ workerData: job });
    const clock = setTimeout(() => {
      reject(new Error(`The song database thread did not answer in ${SONG_DB_READ_TIMEOUT_MS / 1000} s`));
      void worker.terminate();
    }, SONG_DB_READ_TIMEOUT_MS);
    worker.once("message", (reply: SongDbReply) => {
      clearTimeout(clock);
      if ("error" in reply) reject(new Error(reply.error));
      else resolve(reply.read);
    });
    worker.once("error", (error) => {
      clearTimeout(clock);
      reject(error);
    });
    // After a reply this settles nothing; without one, the worker died.
    worker.once("exit", (code) => {
      clearTimeout(clock);
      reject(new Error(`The song database thread stopped (exit ${code})`));
    });
  });
}

/** EasyWorship's songs from its `Databases/Data` folder (or a folder above
 *  it); `picked`, the database the operator chose in it. */
function readEasyWorshipFolder(folder: string, picked?: string): Promise<SongsRead> {
  if (picked && !isSqlite(picked)) throw new IpcError({ code: "EW_OLD", message: mt("songs.ewOld") });
  const data = findEasyWorshipData(folder);
  if (!data) throw new IpcError({ code: "EW_NOT_FOUND", message: mt("songs.ewNotFound") });
  return readSongDatabase({ easyWorship: data, locale: getSettingsRepo().get("ui.locale") }).catch((error: unknown) => {
    console.warn("[songs] EasyWorship database unreadable", error);
    throw new IpcError({ code: "EW_UNREADABLE", message: mt("songs.ewUnreadable") });
  });
}

/** OpenLP's `songs.sqlite`. */
function readOpenLp(file: string): Promise<SongsRead> {
  return readSongDatabase({ openLp: file }).catch((error: unknown) => {
    console.warn("[songs] OpenLP database unreadable", error);
    throw new IpcError({ code: "OPENLP_UNREADABLE", message: mt("songs.openLpUnreadable") });
  });
}

const WRITE_CHUNK = 100;

export const importEasyWorshipFolder = (folder: string): Promise<SongImportResult> =>
  readEasyWorshipFolder(folder).then(writeSongs);
export const importOpenLpDatabase = (file: string): Promise<SongImportResult> => readOpenLp(file).then(writeSongs);
export const importOpenLyricsFiles = async (files: readonly string[]): Promise<SongImportResult> =>
  writeSongs(await readOpenLyricsFiles(files));

/** EasyWorship's two databases: picking either one means its folder. */
const EASYWORSHIP_FILE = /^song(s|words)\.db$/i;

/**
 * Whatever «Importar» was given, in one pick (owner, 2026-11-05: no menu of
 * programs): each file read by what it is — OpenLyrics `.xml`, OpenLP's
 * database, EasyWorship's `Songs.db` (its folder), and SongSelect or ChordPro
 * text for the rest. A database that cannot be read is a problem among the
 * rest; when nothing at all came in, its own error says why instead.
 */
export async function importSongFiles(files: readonly string[]): Promise<SongImportResult> {
  const reads: SongsRead[] = [];
  let failure: IpcError | null = null;
  const extension = (file: string) => path.extname(file).slice(1).toLowerCase();
  const databases = files.filter((file) => ["sqlite", "db"].includes(extension(file)));
  const easyWorship = new Map(
    databases.filter((file) => EASYWORSHIP_FILE.test(path.basename(file))).map((file) => [path.dirname(file), file]),
  );
  const sources: (() => Promise<SongsRead>)[] = [
    ...[...easyWorship].map(([folder, picked]) => () => readEasyWorshipFolder(folder, picked)),
    ...databases.filter((file) => !EASYWORSHIP_FILE.test(path.basename(file))).map((file) => () => readOpenLp(file)),
  ];
  for (const read of sources) {
    try {
      reads.push(await read());
    } catch (error) {
      if (error instanceof IpcError) failure ??= error;
      reads.push({ songs: [], problems: 0, unsupported: 1 });
    }
  }
  reads.push(await readOpenLyricsFiles(files.filter((file) => extension(file) === "xml")));
  const texts = files.filter((file) => !databases.includes(file) && extension(file) !== "xml");
  reads.push(await readSongTextFiles(texts, getSettingsRepo().get("ui.locale")));
  const read: SongsRead = {
    songs: reads.flatMap((r) => r.songs),
    problems: reads.reduce((sum, r) => sum + r.problems, 0),
    unsupported: reads.reduce((sum, r) => sum + (r.unsupported ?? 0), 0),
  };
  if (failure && read.songs.length === 0) throw failure;
  const result = await writeSongs(read);
  // Among songs that came in, an EasyWorship 2009 database is still told as one (2026-11-22 review, EC-11).
  return failure ? { ...result, reason: failure.message } : result;
}

/**
 * The library's copy of a song refreshed from a file of the same song (an
 * import's repeat: same title, same words line for line): what the file holds
 * wins, and what it does not — its format has no place for it (`fromFile`), or
 * this file simply has none: no number, notes, authors, order, chords or
 * translation — stays the copy's (owner, 2026-11-06: never lose anything). The
 * next save writes them into the file, where its format holds them.
 */
function refreshedFrom(copy: Song, file: Omit<SongUpsert, "id">, format: SongFileFormat): Omit<SongUpsert, "id"> {
  const read = fromFile(copy, file, format);
  const has = (sections: readonly SongSection[], field: "chords" | "translation") =>
    sections.some((section) => section.slides.some((slide) => slide[field] !== undefined));
  let { sections } = read;
  if (!has(sections, "chords") && has(copy.sections, "chords")) {
    // The same lines in the same sequence (`songIdentity`): each line takes
    // the copy's chords, whatever the file's slides and sections.
    const chords = copy.sections.flatMap((section) =>
      section.slides.flatMap((slide) => slide.lines.map((_, index) => slide.chords?.[index] ?? [])),
    );
    let line = 0;
    sections = sections.map((section) => ({
      ...section,
      slides: section.slides.map((slide) => {
        const own = slide.lines.map(() => chords[line++] ?? []);
        return own.some((chord) => chord.length > 0) ? { ...slide, chords: own } : slide;
      }),
    }));
  }
  if (!has(sections, "translation") && has(copy.sections, "translation")) {
    sections = translationByLine(sections, copy.sections);
  }
  const or = (value: string | null, kept: string | null) => (value?.trim() ? value : kept);
  return {
    ...read,
    number: or(read.number, copy.number),
    authors: or(read.authors, copy.authors),
    copyright: or(read.copyright, copy.copyright),
    ccliNumber: or(read.ccliNumber, copy.ccliNumber),
    notes: or(read.notes, copy.notes),
    sections,
    // The copy's own order while every section it sings is still there.
    order:
      read.order.length === 0 && copy.order.every((key) => sections.some((section) => section.key === key))
        ? copy.order
        : read.order,
  };
}

/**
 * Writes what a reader found into the library. A song already there — same
 * title, same words — is skipped and counted, and so is a second copy inside
 * the same import; one with the same title and other words comes in as a song
 * of its own (owner, 2026-11-04: it may be another version). A song of a
 * linked folder is not the library's: the same song there is no repeat. A
 * song read from a song file stays tied to it (owner, 2026-11-05), and so does
 * the library's repeat of it when that one had no file yet — which first
 * takes what the file holds (owner, 2026-11-06: its chords, authors, CCLI
 * number…; `refreshedFrom` keeps its theme and what the file does not hold),
 * or saving it would write them out of the file. A hundred songs per
 * transaction (`WRITE_CHUNK`): an import that fails halfway keeps the batches
 * already written, and importing again counts those songs as repeated.
 */
async function writeSongs(read: SongsRead): Promise<SongImportResult> {
  const repo = getSongsRepo();
  const known = new Map(repo.listLibrary().map((song) => [songIdentity(song), song]));
  let imported = 0;
  let repeated = 0;
  // A hundred songs per transaction, the event loop let go between them: a whole songbook (1 207
  // songs, ~0.3 ms each with the search index) in one held main ~0.33 s, and with it every frame of
  // a media-engine video on air (2026-11-10 review, agent7-02) — the same as `library-import.ts`.
  for (let start = 0; start < read.songs.length; start += WRITE_CHUNK) {
    if (start > 0) await new Promise((resolve) => setImmediate(resolve));
    getDbHandle().sqlite.transaction(() => {
      for (const song of read.songs.slice(start, start + WRITE_CHUNK)) {
        const identity = songIdentity(song);
        const existing = known.get(identity);
        if (existing) {
          if (song.origin && existing.file === null) {
            const refreshed = repo.update(existing.id, refreshedFrom(existing, song, song.origin.format));
            repo.tieToFile(existing.id, song.origin);
            known.set(identity, { ...refreshed, file: song.origin.path });
          }
          // Taken out of the library, and wanted back in it: the same row again, as with a file (`upsertBatch`).
          if (existing.removed) {
            repo.setRemoved(existing.id, false);
            const { removed: _removed, ...back } = known.get(identity)!;
            known.set(identity, back);
            imported += 1;
          } else {
            repeated += 1;
          }
          continue;
        }
        known.set(identity, repo.create(song, song.origin));
        imported += 1;
      }
    })();
  }
  return { imported, repeated, problems: read.problems, unsupported: read.unsupported ?? 0 };
}
