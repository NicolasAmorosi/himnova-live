/**
 * Taking something out of the library never takes it out of a program (owner, 2026-12-22): the row is only marked, so
 * the saved programs, the draft and the looks drawn over it keep it exactly as it was, «Deshacer» takes the mark off,
 * and a marked row nothing holds goes for good at the next launch (`purgeRemoved`).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { openDatabase } from "../../src/main/db/client";
import { runMigrations } from "../../src/main/db/migrate";
import { songsHandlers } from "../../src/main/ipc/handlers/songs";
import { purgeRemoved } from "../../src/main/services/removal";
import {
  getDraftRepo,
  getMediaRepo,
  getOverlaysRepo,
  getProgramsRepo,
  getSettingsRepo,
  getSongsRepo,
  getUtilityRepo,
  initRepos,
} from "../../src/main/services/repos";
import { listSongFolder, saveSong } from "../../src/main/services/song-files";
import { importSongFiles } from "../../src/main/services/song-import";
import { DEFAULT_PLATE_STYLE } from "../../src/shared/types/overlay";
import { defaultUtilityScenes } from "../../src/shared/types/utility";
import mainEs from "../../src/main/i18n/messages/es";
import type { ProgramItemUpsert } from "../../src/shared/types/program";
import { parseLyrics } from "../../src/shared/song-text";
import { DEFAULT_SONG_THEME, type Song } from "../../src/shared/types/song";

vi.mock("../../src/main/songs/song-db-worker?nodeWorker", () => import("./support/song-db-worker-in-process"));

let dir: string;
let sqlite: ReturnType<typeof openDatabase>["sqlite"];

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "himnova-removal-"));
  const opened = openDatabase(path.join(dir, "worship.db"));
  sqlite = opened.sqlite;
  runMigrations(opened.db, path.join(process.cwd(), "drizzle"));
  initRepos(opened.db, sqlite);
});

afterAll(() => {
  sqlite.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

const newSong = (title: string) =>
  getSongsRepo().create({
    title,
    number: null,
    authors: null,
    copyright: null,
    ccliNumber: null,
    notes: null,
    sections: parseLyrics("[Coro]\nAleluya", "es").sections,
    order: [],
    themeId: null,
  });
const newScene = (name: string) => getUtilityRepo().create({ ...defaultUtilityScenes(mainEs.seed)[0]!, name });
const newPlate = (name: string, imageAssetId: number | null = null) =>
  getOverlaysRepo().create({
    name,
    kind: imageAssetId === null ? "lower-third" : "bug",
    position: imageAssetId === null ? "bottom-left" : "top-right",
    title: name,
    subtitle: null,
    imageAssetId,
    style: DEFAULT_PLATE_STYLE,
  });
const addImage = (name: string) => {
  const file = path.join(dir, name);
  if (!fs.existsSync(file)) fs.writeFileSync(file, name);
  return getMediaRepo().upsertBatch([{ path: file, stat: fs.statSync(file) }], "image", true).assets[0]!;
};

/** The three kinds main deletes for good at a launch, under one shape. */
const KINDS = {
  song: {
    add: (name: string) => newSong(name).id,
    remove: (id: number) => getSongsRepo().setRemoved(id, true),
    get: (id: number) => getSongsRepo().get(id),
    item: (id: number): ProgramItemUpsert => ({ kind: "song", songId: id, title: null }),
  },
  scene: {
    add: (name: string) => newScene(name).id,
    remove: (id: number) => getUtilityRepo().setRemoved(id, true),
    get: (id: number) => getUtilityRepo().get(id),
    item: (id: number): ProgramItemUpsert => ({ kind: "utility", utilitySceneId: id, title: null }),
  },
  plate: {
    add: (name: string) => newPlate(name).id,
    remove: (id: number) => getOverlaysRepo().setRemoved(id, true),
    get: (id: number) => getOverlaysRepo().get(id),
    item: (id: number): ProgramItemUpsert => ({ kind: "plate", overlayPlateId: id, title: null }),
  },
};

test.each(Object.entries(KINDS))("a removed %s: a launch deletes it only once no program and no draft holds it", (_, kind) => {
  const saved = kind.add("En un programa");
  const drafted = kind.add("Solo en el borrador");
  const loose = kind.add("En ningún lado");
  const kept = kind.add("Sigue en la biblioteca");
  const program = getProgramsRepo().save({ name: "Culto", items: [kind.item(saved)] });
  getDraftRepo().save({ programId: null, name: "", notes: null, items: [kind.item(drafted)], updatedAt: 1 });
  for (const id of [saved, drafted, loose]) kind.remove(id);
  // Nothing goes while the app runs: a «Deshacer», PREVIEW or the projector may still want it.
  expect(kind.get(loose)).toMatchObject({ removed: true });

  purgeRemoved();
  expect(kind.get(loose)).toBeNull();
  expect(kind.get(saved)).toMatchObject({ removed: true });
  expect(kind.get(drafted)).toMatchObject({ removed: true });
  expect(kind.get(kept)).not.toHaveProperty("removed");
  expect(getProgramsRepo().load(program.id).items).toEqual([expect.objectContaining(kind.item(saved))]);
  expect(getDraftRepo().load()?.items).toEqual([kind.item(drafted)]);

  // Its last program and the draft gone, the next launch takes it.
  getProgramsRepo().delete(program.id);
  getDraftRepo().clear();
  purgeRemoved();
  expect(kind.get(saved)).toBeNull();
  expect(kind.get(drafted)).toBeNull();
  expect(kind.get(kept)).not.toBeNull();
});

test("an unlinked folder's songs keep their theme until a launch: «Deshacer» links it again as it was (review 2026-12-27)", async () => {
  const folder = path.join(dir, "canciones");
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, "a.cho"), "{title: Con estilo}\n{start_of_verse}\nUna\n{end_of_verse}\n");
  const [song] = await listSongFolder(folder);
  const theme = getSongsRepo().createTheme("Mío", DEFAULT_SONG_THEME);
  getSongsRepo().update(song!.id, { ...song!, themeId: theme.id });

  // Unlinked, and another song's change lists them all again while its toast is up.
  getSettingsRepo().setMany({ "songs.linkedFolders": [] });
  await songsHandlers["song:list"](undefined, undefined as never);
  expect((await listSongFolder(folder))[0]).toMatchObject({ id: song!.id, themeId: theme.id });

  getSettingsRepo().setMany({ "songs.linkedFolders": [folder] });
  purgeRemoved();
  expect(getSongsRepo().get(song!.id)).toMatchObject({ themeId: theme.id });
  getSettingsRepo().setMany({ "songs.linkedFolders": [] });
  purgeRemoved();
  expect(getSongsRepo().get(song!.id)).toBeNull();
});

test("a program's song edited after its folder was unlinked is saved in the app, and the folder's file is left alone (review 2026-12-27)", async () => {
  const folder = path.join(dir, "desvinculada");
  fs.mkdirSync(folder);
  const file = path.join(folder, "a.cho");
  const words = "{title: Del programa}\n{start_of_verse}\nUna\n{end_of_verse}\n";
  const edit = (song: Song) => ({ ...song, sections: parseLyrics("[Coro]\nOtra", "es").sections });
  for (const there of [true, false]) {
    fs.writeFileSync(file, words);
    getSettingsRepo().setMany({ "songs.linkedFolders": [folder] });
    const [song] = await listSongFolder(folder);
    getProgramsRepo().save({ name: "Culto", items: [{ kind: "song", songId: song!.id, title: null }] });
    getSettingsRepo().setMany({ "songs.linkedFolders": [] });
    if (!there) fs.rmSync(file);

    expect(await saveSong(song!.id, edit(song!))).toMatchObject({ id: song!.id, sourceFolder: null, sections: edit(song!).sections });
    if (there) expect(fs.readFileSync(file, "utf8")).toBe(words);
  }
});

test("a songbook linked again after one of its songs was edited in the app lists them all, with their themes (review 2026-12-27)", async () => {
  const folder = path.join(dir, "cancionero");
  fs.mkdirSync(folder);
  const block = (title: string) => `{title: ${title}}\n{start_of_verse}\n${title} letra\n{end_of_verse}\n`;
  fs.writeFileSync(path.join(folder, "libro.cho"), `${block("Uno")}{new_song}\n${block("Dos")}`);
  getSettingsRepo().setMany({ "songs.linkedFolders": [folder] });
  const [uno, dos] = await listSongFolder(folder);
  const theme = getSongsRepo().createTheme("Del cancionero", DEFAULT_SONG_THEME);
  getSongsRepo().update(dos!.id, { ...dos!, themeId: theme.id });
  getProgramsRepo().save({ name: "Culto", items: [{ kind: "song", songId: uno!.id, title: null }] });

  getSettingsRepo().setMany({ "songs.linkedFolders": [] });
  await saveSong(uno!.id, { ...uno!, sections: parseLyrics("[Coro]\nOtra", "es").sections });
  getSettingsRepo().setMany({ "songs.linkedFolders": [folder] });
  const again = await listSongFolder(folder);
  expect(again.map((s) => s.title)).toEqual(["Uno", "Dos"]);
  expect(again[1]).toMatchObject({ id: dos!.id, themeId: theme.id });
  // The edited one stays in the library, the program's still.
  expect(getSongsRepo().get(uno!.id)).toMatchObject({ sourceFolder: null, file: null });
});

test("a file taken out leaves the grid, not its program nor the plate drawn with it; back, it is where it was", () => {
  const media = getMediaRepo();
  const logo = addImage("logo.png");
  const plate = newPlate("Logo", logo.id);
  const program = getProgramsRepo().save({ name: "Con logo", items: [{ kind: "media", mediaAssetId: logo.id, title: null }] });

  media.setInLibrary(logo.id, false);
  expect(media.list("image").map((a) => a.id)).not.toContain(logo.id);
  expect(media.getById(logo.id)).toEqual({ ...logo, inLibrary: false });
  expect(getProgramsRepo().load(program.id).items).toEqual([expect.objectContaining({ mediaAssetId: logo.id })]);
  expect(getOverlaysRepo().get(plate.id)?.imageAssetId).toBe(logo.id);

  // «Deshacer»: the same row, and the same place in «newest first».
  media.setInLibrary(logo.id, true);
  expect(media.getById(logo.id)).toEqual(logo);

  // Added again by hand later: the same row too, so a program keeps pointing at the one the library shows.
  media.setInLibrary(logo.id, false);
  expect(addImage("logo.png").id).toBe(logo.id);
  expect(media.list("image").map((a) => a.id)).toContain(logo.id);
});

test("a removed song is not found, and importing its file again brings the same one back", async () => {
  const songs = getSongsRepo();
  const file = path.join(dir, "roca.cho");
  fs.writeFileSync(file, "{title: Roca de la eternidad}\n{start_of_verse}\nRoca eterna\n{end_of_verse}\n");
  await importSongFiles([file]);
  const [found] = songs.search("eternidad");
  songs.setRemoved(found!.songId, true);
  expect(songs.search("eternidad")).toEqual([]);
  expect(fs.existsSync(file)).toBe(true);

  expect(await importSongFiles([file])).toMatchObject({ imported: 1, repeated: 0 });
  expect(songs.search("eternidad").map((hit) => hit.songId)).toEqual([found!.songId]);
  expect(await importSongFiles([file])).toMatchObject({ imported: 0, repeated: 1 });
});
