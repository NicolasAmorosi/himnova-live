import fs from "node:fs";
import path from "node:path";
import type { MediaAsset } from "../../src/shared/types/media";
import { fixture } from "./support/paths";
import { engineStates, expect, relaunch, test, videoStates, type WorshipApp } from "./support/app";

/**
 * The library as the operator meets it: files picked with the native dialog,
 * found by name, removed (and un-removed), moved behind the app's back, and
 * browsed straight off a linked folder. Files a test changes are copies under
 * the throwaway profile, never the shared fixtures.
 */

/** A copy of a fixture under this test's profile, so it can be moved,
 *  overwritten or deleted. */
function copyFixture(app: WorshipApp, name: string, as: string = name): string {
  const target = path.join(app.profile, "media-src", as);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(fixture(name), target);
  return target;
}

const panel = (app: WorshipApp, tab: "Videos" | "Imágenes" | "Audios" | "Presentaciones") =>
  app.control.getByRole("tabpanel", { name: tab });

const tileNames = (app: WorshipApp, tab: "Videos" | "Imágenes" | "Audios" | "Presentaciones") =>
  panel(app, tab).getByRole("list").getByRole("button").evaluateAll((tiles) => tiles.map((tile) => tile.textContent?.trim()));

const scheduleRows = (app: WorshipApp) => app.control.getByRole("main").getByRole("list").first().getByRole("listitem");

const toast = (app: WorshipApp, text: string | RegExp) => app.control.getByRole("status").filter({ hasText: text });

test("«Agregar» imports what the dialog returns, and a cancelled dialog adds nothing", async ({ app }) => {
  await app.openResources("Medios", "Videos");
  await expect(panel(app, "Videos").getByText("No hay archivos")).toBeVisible();

  await app.answerOpenDialog();
  await panel(app, "Videos").getByRole("button", { name: "Agregar", exact: true }).click();
  await app.control.waitForTimeout(500);
  await expect(panel(app, "Videos").getByText("No hay archivos")).toBeVisible();

  await app.answerOpenDialog(fixture("clip.mp4"));
  await panel(app, "Videos").getByRole("button", { name: "Agregar", exact: true }).click();
  await expect(panel(app, "Videos").getByRole("button", { name: "clip" })).toBeVisible();
  // And it is a real asset, ready to project.
  await panel(app, "Videos").getByRole("button", { name: "clip" }).dblclick();
  const projector = await app.projector();
  await expect.poll(async () => (await videoStates(projector))[0]?.currentTime ?? 0).toBeGreaterThan(0.3);
});

test("a file is found by name, and the chosen order survives a restart", async ({ app }) => {
  const paths = ["alba.png", "coro.png", "zeta.png"].map((name) => copyFixture(app, "photo.png", name));
  await app.invoke<MediaAsset[]>("library:add", { kind: "image", paths });
  await app.openResources("Medios", "Imágenes");

  await app.control.getByRole("button", { name: "Ordenar" }).click();
  await app.control.getByRole("menuitemradio", { name: "Nombre (A → Z)" }).click();
  await expect.poll(() => tileNames(app, "Imágenes")).toEqual(["alba", "coro", "zeta"]);
  await app.control.getByRole("button", { name: "Ordenar" }).click();
  await app.control.getByRole("menuitemradio", { name: "Nombre (Z → A)" }).click();
  await expect.poll(() => tileNames(app, "Imágenes")).toEqual(["zeta", "coro", "alba"]);

  const search = panel(app, "Imágenes").getByRole("textbox", { name: "Buscar por nombre…" });
  await search.fill("co");
  await expect.poll(() => tileNames(app, "Imágenes")).toEqual(["coro"]);
  // Enter takes the first match to PREVIEW, as in Songs (2026-12-22).
  await search.press("Enter");
  await expect(app.previewColumn().locator('img[src^="worship://asset/"]').first()).toBeVisible();
  await search.fill("nada");
  await expect(panel(app, "Imágenes").getByText("Sin resultados")).toBeVisible();
  await search.press("Escape");
  await expect.poll(() => tileNames(app, "Imágenes")).toEqual(["zeta", "coro", "alba"]);

  await app.quit();
  const again = await relaunch(app);
  await again.openResources("Medios", "Imágenes");
  // The order is durable; the search is not.
  await expect.poll(() => tileNames(again, "Imágenes")).toEqual(["zeta", "coro", "alba"]);
  await expect(panel(again, "Imágenes").getByRole("textbox", { name: "Buscar por nombre…" })).toHaveValue("");
});

// It used to wait for its undo window to end, and closing the app within those seconds brought the file back
// (2026-11-15 audit, D14).
test("a file removed seconds before closing the app stays removed", async ({ app }) => {
  await app.addMedia("image", "photo.png");
  await app.openResources("Medios", "Imágenes");
  await panel(app, "Imágenes").getByRole("button", { name: "photo" }).click();
  await panel(app, "Imágenes").getByRole("button", { name: "Quitar", exact: true }).click();
  await expect(panel(app, "Imágenes").getByRole("button", { name: "photo" })).toHaveCount(0);
  await app.quit("close");

  const again = await relaunch(app);
  expect(await again.invoke<MediaAsset[]>("library:list", { kind: "image" })).toEqual([]);
});

test("removing the file on the projector asks nothing and leaves it there; «Deshacer» brings its tile back", async ({ app }) => {
  await app.addMedia("image", "photo.png");
  await app.previewFile("Imágenes", "photo");
  await app.goLive();
  const projector = await app.projector();
  const picture = projector.locator('img[src^="worship://asset/"]');
  await expect(picture).toBeVisible();
  // It left PREVIEW, and its tile's selection with it, when it went out (owner, 2026-11-15): picked again.
  const tile = panel(app, "Imágenes").getByRole("button", { name: "photo" });
  await tile.click();
  await panel(app, "Imágenes").getByRole("button", { name: "Quitar", exact: true }).click();
  await expect(tile).toHaveCount(0);

  await toast(app, "Se quitó «photo» de la biblioteca.").getByRole("button", { name: "Deshacer" }).click();
  await expect(tile).toBeVisible();

  // The Delete key does the same thing to the selected tile.
  await tile.click();
  await app.control.keyboard.press("Delete");
  await expect(tile).toHaveCount(0);
  await expect(app.control.getByRole("dialog")).toHaveCount(0);
  // The room and PREVIEW go on with it (owner, 2026-12-22): only LIVE's own controls take it down.
  await expect(picture).toBeVisible();
  await expect(app.previewColumn().locator('img[src^="worship://asset/"]').first()).toBeVisible();
  await app.control.waitForTimeout(6_000);
  await expect(picture).toBeVisible();
  expect(await app.invoke<MediaAsset[]>("library:list", { kind: "image" })).toEqual([]);
});

test("a file removed from the library stays in the open program and in a saved one, and still goes live after a restart", async ({
  app,
}) => {
  const { control } = app;
  await app.addMedia("image", "photo.png");
  await app.previewFile("Imágenes", "photo");
  await panel(app, "Imágenes").getByRole("button", { name: "Agregar al programa" }).click();
  await control.getByRole("button", { name: "Guardar", exact: true }).click();
  const programs = control.getByRole("dialog", { name: "Programas" });
  await programs.getByRole("textbox", { name: "Nombre" }).fill("Culto de jóvenes");
  await programs.getByRole("button", { name: "Guardar", exact: true }).last().click();
  await expect(programs).toHaveCount(0);

  await panel(app, "Imágenes").getByRole("button", { name: "photo" }).click();
  await panel(app, "Imágenes").getByRole("button", { name: "Quitar", exact: true }).click();
  // Done at once: no refusal, no question (owner, 2026-12-22).
  await expect(panel(app, "Imágenes").getByRole("button", { name: "photo" })).toHaveCount(0);
  await expect(toast(app, "Se quitó «photo» de la biblioteca.")).toBeVisible();
  await expect(control.getByRole("dialog")).toHaveCount(0);
  await expect(scheduleRows(app)).toHaveText([/photo/]);
  const [saved] = await app.invoke<{ id: number; itemCount: number }[]>("programs:list");
  expect(saved?.itemCount).toBe(1);

  await app.quit();
  const again = await relaunch(app);
  await expect(scheduleRows(again)).toHaveText([/photo/]);
  await scheduleRows(again).first().dblclick();
  await expect((await again.projector()).locator('img[src^="worship://asset/"]')).toBeVisible();
  await again.openResources("Medios", "Imágenes");
  await expect(panel(again, "Imágenes").getByText("No hay archivos")).toBeVisible();

  // Wanted back in the library: added again, it is the same file its program holds, never a second one.
  await again.addMedia("image", "photo.png");
  await expect(panel(again, "Imágenes").getByRole("button", { name: "photo" })).toHaveCount(1);
  const [asset] = await again.invoke<MediaAsset[]>("library:list", { kind: "image" });
  const program = await again.invoke<{ items: { mediaAssetId: number }[] }>("programs:load", { id: saved!.id });
  expect(program.items.map((item) => item.mediaAssetId)).toEqual([asset!.id]);
});

test("a file moved away is shown missing and relocated without losing its row", async ({ app }) => {
  const original = copyFixture(app, "clip.mp4");
  await app.invoke<MediaAsset[]>("library:add", { kind: "video", paths: [original] });
  await app.previewFile("Videos", "clip");
  await panel(app, "Videos").getByRole("button", { name: "Agregar al programa" }).click();
  await app.quit("close");

  // Moved while the app was closed, the way a renamed folder does it.
  const moved = path.join(app.profile, "elsewhere", "clip.mp4");
  fs.mkdirSync(path.dirname(moved), { recursive: true });
  fs.renameSync(original, moved);

  const again = await relaunch(app);
  await again.openResources("Medios", "Videos");
  await expect(panel(again, "Videos").getByRole("button", { name: "clip" })).toContainText("No encontrado");
  // The recovered order of service still has it, and PREVIEW says what is wrong.
  await again.control.getByRole("main").getByRole("list").first().getByRole("listitem").filter({ hasText: "clip" }).click();
  await expect(again.previewColumn().getByText("Media no encontrada").first()).toBeVisible();

  await again.answerOpenDialog(moved);
  await again.previewColumn().getByRole("button", { name: "Relocalizar…" }).click();
  await expect(toast(again, "«clip» quedó apuntando al archivo nuevo")).toBeVisible();
  await expect(panel(again, "Videos").getByRole("button", { name: "clip" })).not.toContainText("No encontrado");

  await again.goLive();
  const projector = await again.projector();
  await expect.poll(async () => (await videoStates(projector))[0]?.currentTime ?? 0).toBeGreaterThan(0.3);
});

test("a whole folder moved: relocating one file finds the rest of it, its linked folder too (2026-11-13)", async ({ app }) => {
  const church = path.join(app.profile, "Iglesia");
  const videos = path.join(church, "Videos");
  for (const [name, as] of [
    ["clip.mp4", "Videos/clip.mp4"],
    ["clip.mp4", "Videos/clip2.mp4"],
    ["photo.png", "Fotos/sub/foto.png"],
  ] as const) {
    fs.mkdirSync(path.dirname(path.join(church, as)), { recursive: true });
    fs.copyFileSync(fixture(name), path.join(church, as));
  }
  await app.invoke<MediaAsset[]>("library:add", { kind: "video", paths: [path.join(videos, "clip.mp4"), path.join(videos, "clip2.mp4")] });
  await app.invoke<MediaAsset[]>("library:add", { kind: "image", paths: [path.join(church, "Fotos", "sub", "foto.png")] });
  await app.openResources("Medios", "Videos");
  await app.answerOpenDialog(videos);
  await panel(app, "Videos").getByRole("button", { name: "Vincular carpeta" }).click();
  await expect.poll(() => tileNames(app, "Videos")).toEqual(expect.arrayContaining(["clip", "clip2"]));
  await app.previewFile("Videos", "clip");
  await panel(app, "Videos").getByRole("button", { name: "Agregar al programa" }).click();
  await app.quit("close");

  // The whole church folder moved while the app was closed (another drive, another computer).
  const movedChurch = path.join(app.profile, "Movida", "Iglesia");
  fs.mkdirSync(path.dirname(movedChurch), { recursive: true });
  fs.renameSync(church, movedChurch);

  const again = await relaunch(app);
  await again.openResources("Medios", "Videos");
  await expect(panel(again, "Videos").getByText("No se pudo leer la biblioteca")).toBeVisible();
  await again.control.getByRole("main").getByRole("list").first().getByRole("listitem").filter({ hasText: "clip" }).click();
  await again.answerOpenDialog(path.join(movedChurch, "Videos", "clip.mp4"));
  await again.previewColumn().getByRole("button", { name: "Relocalizar…" }).click();
  // clip2, the photo two folders away and the linked folder.
  await expect(
    toast(again, "«clip» quedó apuntando al archivo nuevo. También se encontraron 3 más que se movieron con él."),
  ).toBeVisible();

  await expect(panel(again, "Videos").getByRole("combobox", { name: "Origen" })).toHaveText("Videos");
  await expect.poll(() => tileNames(again, "Videos")).toEqual(expect.arrayContaining(["clip", "clip2"]));
  await expect(panel(again, "Videos").getByText("No encontrado")).toHaveCount(0);
  await again.openResources("Medios", "Imágenes");
  await expect(panel(again, "Imágenes").getByRole("button", { name: "foto" })).not.toContainText("No encontrado");
  const listed = await again.invoke<MediaAsset[]>("library:list", { kind: "video" });
  expect(listed.map((asset) => asset.path).sort()).toEqual([
    path.join(movedChurch, "Videos", "clip.mp4"),
    path.join(movedChurch, "Videos", "clip2.mp4"),
  ]);
});

test("a linked folder that moved is found with «Buscar la carpeta…», in Media and in Songs (2026-11-13)", async ({ app }) => {
  const photos = path.join(app.profile, "Medios", "Fotos");
  fs.mkdirSync(photos, { recursive: true });
  fs.copyFileSync(fixture("photo.png"), path.join(photos, "foto.png"));
  const hymns = path.join(app.profile, "Cantos", "Himnario");
  fs.mkdirSync(hymns, { recursive: true });
  fs.writeFileSync(path.join(hymns, "primera.cho"), "{title: Primera}\n{start_of_verse}\nLetra de la primera\n{end_of_verse}\n");

  await app.openResources("Medios", "Imágenes");
  await app.answerOpenDialog(photos);
  await panel(app, "Imágenes").getByRole("button", { name: "Vincular carpeta" }).click();
  await expect.poll(() => tileNames(app, "Imágenes")).toEqual(["foto"]);
  const songsTab = app.control.getByRole("tabpanel", { name: "Canciones" });
  await app.openResources("Canciones");
  await app.answerOpenDialog(hymns);
  await songsTab.getByRole("button", { name: "Vincular carpeta" }).click();
  await expect(songsTab.getByRole("list", { name: "Canciones" }).getByRole("listitem").filter({ hasText: "Primera" })).toBeVisible();
  await app.quit("close");

  const movedPhotos = path.join(app.profile, "Medios nuevos", "Fotos");
  const movedHymns = path.join(app.profile, "Cantos nuevos", "Himnario");
  for (const [from, to] of [
    [photos, movedPhotos],
    [hymns, movedHymns],
  ] as const) {
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.renameSync(from, to);
  }

  const again = await relaunch(app);
  await again.openResources("Medios", "Imágenes");
  await again.answerOpenDialog(movedPhotos);
  await panel(again, "Imágenes").getByRole("button", { name: "Buscar la carpeta…" }).click();
  await expect(toast(again, "Se encontró la carpeta «Fotos».")).toBeVisible();
  await expect.poll(() => tileNames(again, "Imágenes")).toEqual(["foto"]);
  await expect(panel(again, "Imágenes").getByRole("combobox", { name: "Origen" })).toHaveText("Fotos");

  const songsAgain = again.control.getByRole("tabpanel", { name: "Canciones" });
  await again.openResources("Canciones");
  await again.answerOpenDialog(movedHymns);
  await songsAgain.getByRole("button", { name: "Buscar la carpeta…" }).click();
  await expect(toast(again, "Se encontró la carpeta «Himnario».")).toBeVisible();
  await expect(songsAgain.getByRole("list", { name: "Canciones" }).getByRole("listitem").filter({ hasText: "Primera" })).toBeVisible();
  await expect(songsAgain.getByRole("combobox", { name: "Origen" })).toHaveText(/Himnario/);
});

test("a file the projector cannot play is reported in the control window, never on the projector", async ({ app }) => {
  const file = copyFixture(app, "clip.mp4");
  await app.invoke<MediaAsset[]>("library:add", { kind: "video", paths: [file] });
  // Probed as playable, then broken on disk behind the app's back.
  await app.control.waitForTimeout(2500);
  fs.writeFileSync(file, Buffer.alloc(64 * 1024, 7));

  await app.previewFile("Videos", "clip");
  await app.goLive();
  const projector = await app.projector();
  await expect(toast(app, "No se pudo reproducir «clip» en el proyector")).toBeVisible();
  await expect(app.liveColumn().getByText("No se pudo reproducir", { exact: true })).toBeVisible();
  // The congregation sees no error text.
  await expect(projector.locator("body")).not.toContainText("No se pudo");
});

test("a linked folder shows what is on disk, plays what Chromium cannot, and unlinks without touching files", async ({ app }) => {
  const folder = path.dirname(copyFixture(app, "clip.mp4"));
  copyFixture(app, "clip-xvid.avi");
  copyFixture(app, "photo.png");

  await app.openResources("Medios", "Videos");
  await app.answerOpenDialog(folder);
  await panel(app, "Videos").getByRole("button", { name: "Vincular carpeta" }).click();
  // The source is a dropdown in the search row, there only once a folder is linked (2026-11-05).
  await expect(panel(app, "Videos").getByRole("combobox", { name: "Origen" })).toHaveText(path.basename(folder));
  // Only the videos of the folder, in this tab.
  await expect.poll(() => tileNames(app, "Videos")).toEqual(expect.arrayContaining(["clip", "clip-xvid"]));
  expect(await tileNames(app, "Videos")).toHaveLength(2);
  // An AVI seen in a linked folder is checked on its own, and the media engine plays it.
  await expect.poll(async () => (await app.invoke<number[]>("engine:assets")).length > 0, { timeout: 30_000 }).toBe(true);

  await panel(app, "Videos").getByRole("button", { name: "clip-xvid" }).dblclick();
  const projector = await app.projector();
  await expect.poll(async () => (await engineStates(projector))[0]?.width ?? 0).toBe(640);

  // Nothing is lost by it, so nothing asks; «Deshacer» opens the folder again (2026-12-22).
  await panel(app, "Videos").getByRole("button", { name: "Desvincular carpeta" }).click();
  await expect(panel(app, "Videos").getByRole("combobox", { name: "Origen" })).toHaveCount(0);
  await expect(app.control.getByRole("dialog")).toHaveCount(0);
  await toast(app, `«${path.basename(folder)}» ya no está en esta pestaña`).getByRole("button", { name: "Deshacer" }).click();
  await expect(panel(app, "Videos").getByRole("combobox", { name: "Origen" })).toHaveText(path.basename(folder));
  await expect.poll(async () => (await tileNames(app, "Videos")).length).toBe(2);
  await panel(app, "Videos").getByRole("button", { name: "Desvincular carpeta" }).click();
  // The last folder gone, the dropdown goes with it.
  await expect(panel(app, "Videos").getByRole("combobox", { name: "Origen" })).toHaveCount(0);
  expect(fs.readdirSync(folder).sort()).toEqual(["clip-xvid.avi", "clip.mp4", "photo.png"]);
});

test("«Agregar» with files of every kind sends each to its own tab, and names the ones no tab takes (2026-11-06)", async ({ app }) => {
  const notes = path.join(app.profile, "notas.txt");
  fs.writeFileSync(notes, "hola");
  const bare = copyFixture(app, "clip.mp4", "sin-extension");
  await app.openResources("Medios", "Videos");
  await app.answerOpenDialog(fixture("clip.mp4"), fixture("photo.png"), fixture("song.mp3"), notes, bare);
  await panel(app, "Videos").getByRole("button", { name: "Agregar", exact: true }).click();
  await expect(panel(app, "Videos").getByRole("button", { name: "clip" })).toBeVisible();
  await expect(toast(app, "No se agregó, su formato no es compatible: notas.txt, sin-extension")).toBeVisible();
  const names = async (kind: "image" | "audio") => (await app.invoke<MediaAsset[]>("library:list", { kind })).map((asset) => asset.name);
  await expect.poll(() => names("image")).toEqual(["photo"]);
  await expect.poll(() => names("audio")).toEqual(["song"]);
});

test("names with accents, decomposed accents, emoji or great length are added once, found and projected", async ({ app }) => {
  const paths = [
    copyFixture(app, "photo.png", "Canción ñandú.png"),
    // As macOS hands some names over: «ó» as an «o» and a combining accent.
    copyFixture(app, "photo.png", "Bendición.png".normalize("NFD")),
    copyFixture(app, "photo.png", "Alabanza 🎵 日本.png"),
    copyFixture(app, "photo.png", `${"Himno muy largo ".repeat(14).trim()}.png`),
  ];
  await app.invoke<MediaAsset[]>("library:add", { kind: "image", paths });
  // The same file again, and through a path with a `.` segment: still four.
  await app.invoke<MediaAsset[]>("library:add", { kind: "image", paths: [paths[0]!, path.join(path.dirname(paths[0]!), ".", path.basename(paths[0]!))] });
  const listed = await app.invoke<MediaAsset[]>("library:list", { kind: "image" });
  expect(listed).toHaveLength(4);

  await app.openResources("Medios", "Imágenes");
  const search = panel(app, "Imágenes").getByRole("textbox", { name: "Buscar por nombre…" });
  for (const typed of ["bendicion", "canción", "🎵"]) {
    await search.fill(typed);
    await expect.poll(() => tileNames(app, "Imágenes"), typed).toHaveLength(1);
  }
  await search.fill("");

  for (const asset of listed) {
    await panel(app, "Imágenes").getByRole("list").getByRole("button").filter({ hasText: asset.name.slice(0, 12) }).first().dblclick();
    const projector = await app.projector();
    await expect
      .poll(() =>
        projector.evaluate(
          (id) => [...document.querySelectorAll("img")].some((img) => img.src === `worship://asset/${id}` && img.naturalWidth > 0),
          asset.id,
        ),
      )
      .toBe(true);
  }
});

test("Delete does nothing in a linked folder's view, and a folder's file in a program still saves", async ({ app }) => {
  const folder = path.dirname(copyFixture(app, "photo.png", "linked/carpeta-foto.png"));
  copyFixture(app, "photo.png", "linked/otra.png");
  await app.openResources("Medios", "Imágenes");
  await app.answerOpenDialog(folder);
  await panel(app, "Imágenes").getByRole("button", { name: "Vincular carpeta" }).click();
  await expect.poll(() => tileNames(app, "Imágenes")).toEqual(expect.arrayContaining(["carpeta-foto", "otra"]));
  // A folder's files are the computer's: no «Quitar» in its footer, and no Delete either — removing
  // one's library row left a dead tile that then failed a program's save.
  await expect(panel(app, "Imágenes").getByRole("button", { name: "Quitar", exact: true })).toHaveCount(0);
  const tile = panel(app, "Imágenes").getByRole("button", { name: "carpeta-foto" });
  await tile.click();
  await app.control.keyboard.press("Delete");
  await app.control.waitForTimeout(500);
  await expect(toast(app, "Se quitó")).toHaveCount(0);
  await expect(tile).toBeVisible();

  await tile.click();
  await panel(app, "Imágenes").getByRole("button", { name: "Agregar al programa" }).click();
  await app.control.getByRole("button", { name: "Guardar", exact: true }).click();
  const programs = app.control.getByRole("dialog", { name: "Programas" });
  await programs.getByRole("textbox", { name: "Nombre" }).fill("Con foto de carpeta");
  await programs.getByRole("button", { name: "Guardar", exact: true }).last().click();
  await expect(toast(app, "Se guardó «Con foto de carpeta»")).toBeVisible();
});

test("a file copied into a linked folder shows up when the operator comes back, and «Actualizar carpeta» drops one taken away (owner, 2026-11-06)", async ({
  app,
}) => {
  const folder = path.dirname(copyFixture(app, "photo.png", "linked/primera.png"));
  await app.openResources("Medios", "Imágenes");
  await app.answerOpenDialog(folder);
  await panel(app, "Imágenes").getByRole("button", { name: "Vincular carpeta" }).click();
  await expect.poll(() => tileNames(app, "Imágenes")).toEqual(["primera"]);

  copyFixture(app, "photo.png", "linked/segunda.png");
  // Away to Finder and back. The OS focus change cannot be staged under a fullscreen projector, so the
  // window gets the `focus` event Chromium fires when the operator comes back.
  await app.control.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect.poll(() => tileNames(app, "Imágenes"), { timeout: 8_000 }).toEqual(["primera", "segunda"]);

  const listed = await app.invoke<MediaAsset[]>("library:listFolder", { kind: "image", path: folder });
  const gone = listed.find((asset) => asset.name === "primera")!;
  fs.rmSync(path.join(folder, "primera.png"));
  await panel(app, "Imágenes").getByRole("button", { name: "Actualizar carpeta" }).click();
  await expect.poll(() => tileNames(app, "Imágenes")).toEqual(["segunda"]);
  // Its row is marked missing, not left for every reconcile to probe again (2026-11-15 audit, D10).
  await expect.poll(async () => (await app.invoke<MediaAsset | null>("library:get", { id: gone.id }))?.missingSince ?? null).not.toBeNull();
});

test("a linked folder gone from disk says so instead of looking empty", async ({ app }) => {
  const folder = path.dirname(copyFixture(app, "photo.png", "gone/a.png"));
  await app.openResources("Medios", "Imágenes");
  await app.answerOpenDialog(folder);
  await panel(app, "Imágenes").getByRole("button", { name: "Vincular carpeta" }).click();
  await expect.poll(() => tileNames(app, "Imágenes")).toEqual(["a"]);
  fs.rmSync(folder, { recursive: true, force: true });
  const source = panel(app, "Imágenes").getByRole("combobox", { name: "Origen" });
  await source.click();
  await app.control.getByRole("option", { name: "Biblioteca", exact: true }).click();
  await source.click();
  await app.control.getByRole("option", { name: "gone", exact: true }).click();
  await expect(panel(app, "Imágenes").getByText("La carpeta no está disponible", { exact: false })).toBeVisible();
});
