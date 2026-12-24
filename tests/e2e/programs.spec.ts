import { fixture } from "./support/paths";
import { expect, relaunch, test, type WorshipApp } from "./support/app";

/**
 * The order of service and the saved programs: everything an operator does to
 * a schedule before and between services. What is projected from it is in
 * `schedule.spec.ts` and `service.spec.ts`.
 */

const scheduleSection = (app: WorshipApp) =>
  app.control.locator("section").filter({ has: app.control.getByRole("heading", { name: "Programa", exact: true }) });
const rows = (app: WorshipApp) => scheduleSection(app).getByRole("list").first().getByRole("listitem");
const toast = (app: WorshipApp, text: string) => app.control.getByRole("status").filter({ hasText: text });
const manager = (app: WorshipApp) => app.control.getByRole("dialog", { name: "Programas" });
const programRow = (app: WorshipApp, name: string) =>
  manager(app).getByRole("listitem").filter({ has: app.control.getByText(name, { exact: true }) });

/** «Vaciar» is the trash icon at the foot of the schedule's tool strip (2026-11-05). */
async function clearSchedule(app: WorshipApp) {
  await scheduleSection(app).getByRole("button", { name: "Vaciar", exact: true }).click();
}

async function addAll(app: WorshipApp, ...names: string[]) {
  await app.answerOpenDialog(...names.map(fixture));
  await scheduleSection(app).getByRole("button", { name: "Agregar medios" }).click();
}

async function saveAs(app: WorshipApp, name: string) {
  await app.control.getByRole("button", { name: "Guardar", exact: true }).click();
  await manager(app).getByRole("textbox", { name: "Nombre" }).fill(name);
  await manager(app).getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(toast(app, `Se guardó «${name}»`)).toBeVisible();
  // Back to the work screen on its own (owner, 2026-12-22).
  await expect(manager(app)).toHaveCount(0);
}

test("«Agregar medios» adds files of every kind in one pick", async ({ app }) => {
  await addAll(app, "clip.mp4", "photo.png", "song.mp3", "deck.pdf");
  await expect(rows(app)).toHaveText([/clip/, /photo/, /song/, /deck/]);
  await expect(app.control.getByText("No guardado")).toBeVisible();
});

test("a row goes with «Quitar» or the Delete key and leaves the next one chosen; «Vaciar» asks nothing, and ⌘Z brings it all back", async ({
  app,
}) => {
  await addAll(app, "clip.mp4", "photo.png", "song.mp3");
  await expect(rows(app)).toHaveCount(3);

  await rows(app).filter({ hasText: "photo" }).click();
  await scheduleSection(app).getByRole("button", { name: "Quitar", exact: true }).click();
  await expect(rows(app)).toHaveText([/clip/, /song/]);
  await expect(app.previewColumn().getByText("song", { exact: true }).first()).toBeVisible();

  // The row that took its place is the chosen one: the next Delete is for it (owner, 2026-12-22).
  await app.control.keyboard.press("Delete");
  await expect(rows(app)).toHaveText([/clip/]);
  await expect(app.previewColumn().getByText("clip", { exact: true }).first()).toBeVisible();
  // The library still has it: removing a row is not removing the file.
  await app.openResources("Medios", "Audios");
  await expect(app.control.getByRole("tabpanel", { name: "Audios" }).getByRole("button", { name: "song" })).toBeVisible();

  // Unsaved work too: emptied at once, and back as it was, still unsaved (owner, 2026-12-22).
  await clearSchedule(app);
  await expect(app.control.getByText("Programa vacío")).toBeVisible();
  await expect(toast(app, "Se vació el programa")).toBeVisible();
  await app.control.keyboard.press(process.platform === "darwin" ? "Meta+z" : "Control+z");
  await expect(rows(app)).toHaveText([/clip/]);
  await expect(app.control.getByText("No guardado")).toBeVisible();
  await expect(toast(app, "Se vació el programa")).toHaveCount(0);
});

test("«Vaciar» on a saved program starts a new one: undone while nothing changed, and «Guardar» then asks for a name (owner, 2026-11-06)", async ({
  app,
}) => {
  await addAll(app, "clip.mp4", "photo.png");
  await saveAs(app, "Culto A");
  await clearSchedule(app);
  await expect(app.control.getByText("Programa vacío")).toBeVisible();
  await expect(toast(app, "Se vació el programa").getByRole("button", { name: "Deshacer" })).toBeVisible();
  await addAll(app, "song.mp3");
  await expect(rows(app)).toHaveText([/song/]);
  // A newer edit takes «Deshacer» down: it would put the rows into a different list.
  await expect(toast(app, "Se vació el programa")).toHaveCount(0);
  // Emptied in place, the saved one used to stay the open program, and the next «Guardar» wrote over it.
  await app.control.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(manager(app).getByRole("textbox", { name: "Nombre" })).toBeVisible();
  const saved = (await app.invoke<{ id: number; name: string }[]>("programs:list")).find((program) => program.name === "Culto A");
  expect((await app.invoke<{ items: unknown[] }>("programs:peek", { id: saved!.id })).items).toHaveLength(2);
});

test("saving under the name of another program asks: replace it, or keep both", async ({ app }) => {
  // It was saved as a second program, identical in the list, without a word (2026-11-15 audit, U13; owner,
  // 2026-11-16: warn and offer to replace).
  const named = async (name: string) =>
    (await app.invoke<{ id: number; name: string }[]>("programs:list")).filter((program) => program.name === name);
  await addAll(app, "clip.mp4", "photo.png");
  await saveAs(app, "Culto");
  const [first] = await named("Culto");

  await clearSchedule(app);
  await addAll(app, "song.mp3");
  await app.control.getByRole("button", { name: "Guardar", exact: true }).click();
  await manager(app).getByRole("textbox", { name: "Nombre" }).fill("culto ");
  await manager(app).getByRole("button", { name: "Guardar", exact: true }).click();
  const ask = app.control.getByRole("dialog", { name: "Ya hay un programa «culto»" });
  await expect(ask).toBeVisible();
  await ask.getByRole("button", { name: "Reemplazar" }).click();
  await expect(ask).toBeHidden();
  // The same program, now holding the schedule that was open.
  const replaced = await named("culto");
  expect(replaced.map((program) => program.id)).toEqual([first!.id]);
  expect((await app.invoke<{ items: unknown[] }>("programs:peek", { id: first!.id })).items).toHaveLength(1);
  await expect(manager(app)).toHaveCount(0);

  // «Guardar los dos»: a second one of the same name, as asked.
  await clearSchedule(app);
  await addAll(app, "photo.png");
  await app.control.getByRole("button", { name: "Guardar", exact: true }).click();
  await manager(app).getByRole("textbox", { name: "Nombre" }).fill("culto");
  await manager(app).getByRole("button", { name: "Guardar", exact: true }).click();
  await app.control.getByRole("dialog", { name: "Ya hay un programa «culto»" }).getByRole("button", { name: "Guardar los dos" }).click();
  await expect.poll(async () => (await named("culto")).length).toBe(2);
});

test("a saved program is duplicated, renamed, made a favourite and found by search", async ({ app }) => {
  await addAll(app, "clip.mp4", "photo.png");
  await saveAs(app, "Culto A");
  await app.control.getByRole("button", { name: "Administrar programas" }).click();

  await programRow(app, "Culto A").click();
  await manager(app).getByRole("button", { name: "Más acciones" }).click();
  await app.control.getByRole("menuitem", { name: "Duplicar" }).click();
  // Like every editor's «Duplicar»: a copy of what is saved, saved at once and chosen.
  await expect(toast(app, "Se guardó «Culto A (copia)»")).toBeVisible();
  await expect(programRow(app, "Culto A (copia)")).toBeVisible();
  await expect(manager(app).getByRole("textbox", { name: "Nombre" })).toHaveValue("Culto A (copia)");

  await manager(app).getByRole("textbox", { name: "Nombre" }).fill("Culto B");
  await manager(app).getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(toast(app, "Se actualizó «Culto B»")).toBeVisible();
  // The copy carries the items, not just the name.
  await expect(manager(app).getByText("2 elementos")).toBeVisible();

  await programRow(app, "Culto B").getByRole("button", { name: "Marcar como favorito" }).click();
  await expect(programRow(app, "Culto B").getByRole("button", { name: "Quitar de favoritos" })).toBeVisible();

  await manager(app).getByRole("textbox", { name: "Buscar programa…" }).fill("Culto A");
  await expect(programRow(app, "Culto A")).toBeVisible();
  await expect(programRow(app, "Culto B")).toHaveCount(0);
});

test("with no program saved there is nothing to search or filter; the first one brings both, cleared (owner, 2026-11-17)", async ({
  app,
}) => {
  await addAll(app, "clip.mp4");
  await saveAs(app, "Culto A");
  await app.control.getByRole("button", { name: "Administrar programas" }).click();
  const search = manager(app).getByRole("textbox", { name: "Buscar programa…" });
  const filter = manager(app).getByRole("combobox", { name: "Mostrar" });
  await expect(search).toBeVisible();
  await expect(filter).toBeVisible();
  // A search left typed when the last one goes must not hide the next one.
  await search.fill("Culto");
  await programRow(app, "Culto A").click();
  await manager(app).getByRole("button", { name: "Más acciones" }).click();
  await app.control.getByRole("menuitem", { name: "Eliminar", exact: true }).click();
  await app.control.getByRole("dialog", { name: "Eliminar programa" }).getByRole("button", { name: "Eliminar", exact: true }).click();
  await expect(toast(app, "Programa eliminado")).toBeVisible();
  // Fails with both still there over an empty list.
  await expect(search).toHaveCount(0);
  await expect(filter).toHaveCount(0);

  await manager(app).getByRole("button", { name: "Nuevo programa" }).click();
  await manager(app).getByRole("group", { name: "Crear y abrir" }).getByRole("switch").uncheck();
  await manager(app).getByRole("textbox", { name: "Nombre" }).fill("Vacío");
  await app.control.keyboard.press("Enter");
  await expect(toast(app, "Se guardó «Vacío»")).toBeVisible();
  await expect(search).toHaveValue("");
  await expect(programRow(app, "Vacío")).toBeVisible();
});

test("deleting the program in use empties the schedule with it, after saying so", async ({ app }) => {
  await addAll(app, "clip.mp4", "photo.png");
  await saveAs(app, "Culto A");
  await app.control.getByRole("button", { name: "Administrar programas" }).click();
  await expect(programRow(app, "Culto A")).toContainText("En uso");

  await programRow(app, "Culto A").click();
  await manager(app).getByRole("button", { name: "Más acciones" }).click();
  await app.control.getByRole("menuitem", { name: "Eliminar", exact: true }).click();
  const confirm = app.control.getByRole("dialog", { name: "Eliminar programa" });
  await expect(confirm).toContainText("Se va a eliminar «Culto A» y todos sus elementos.");
  await confirm.getByRole("button", { name: "Eliminar", exact: true }).click();
  await expect(toast(app, "Programa eliminado")).toBeVisible();
  await expect(manager(app).getByText("No hay programas guardados").or(manager(app).getByText("Sin título"))).toBeVisible();
  await manager(app).getByRole("button", { name: "Cerrar" }).click();

  await expect(app.control.getByText("Programa vacío")).toBeVisible();
  // And «Guardar» starts a new program instead of writing to the deleted one.
  await addAll(app, "photo.png");
  await saveAs(app, "Culto nuevo");
});

test("opening a program over unsaved changes asks before throwing them away", async ({ app }) => {
  await addAll(app, "clip.mp4");
  await saveAs(app, "Culto A");
  await addAll(app, "photo.png");
  await expect(app.control.getByText("No guardado")).toBeVisible();

  await app.control.getByRole("button", { name: "Administrar programas" }).click();
  await programRow(app, "Culto A").click();
  await manager(app).getByRole("button", { name: "Abrir" }).click();
  const confirm = app.control.getByRole("dialog", { name: "Cambios sin guardar" });
  await expect(confirm).toContainText("Hay cambios sin guardar en el programa actual");
  await confirm.getByRole("button", { name: "Cancelar" }).click();
  await manager(app).getByRole("button", { name: "Cerrar" }).click();
  await expect(rows(app)).toHaveText([/clip/, /photo/]);

  await app.control.getByRole("button", { name: "Administrar programas" }).click();
  await programRow(app, "Culto A").click();
  await manager(app).getByRole("button", { name: "Abrir" }).click();
  await confirm.getByRole("button", { name: "Descartar y abrir" }).click();
  await expect(rows(app)).toHaveText([/clip/]);
});

test("opening a program with its notes edited and the schedule changed asks once, also from a double click (2026-12-22)", async ({ app }) => {
  await addAll(app, "clip.mp4");
  await saveAs(app, "Culto A");
  await app.control.getByRole("button", { name: "Administrar programas" }).click();
  await manager(app).getByRole("button", { name: "Nuevo programa" }).click();
  await manager(app).getByRole("group", { name: "Crear y abrir" }).getByRole("switch").uncheck();
  await manager(app).getByRole("textbox", { name: "Nombre" }).fill("Culto B");
  await app.control.keyboard.press("Enter");
  await expect(toast(app, "Se guardó «Culto B»")).toBeVisible();
  await manager(app).getByRole("button", { name: "Cerrar" }).click();
  await addAll(app, "photo.png");

  await app.control.getByRole("button", { name: "Administrar programas" }).click();
  await programRow(app, "Culto A").click();
  await manager(app).getByRole("textbox", { name: "Notas" }).fill("Traer el cable largo");
  // The second click of the double click used to land on the question's backdrop and close it.
  await programRow(app, "Culto B").dblclick();
  const question = app.control.getByRole("dialog", { name: "Hay cambios sin guardar" });
  await expect(question).toContainText("los cambios de este programa se pierden");
  await question.getByRole("button", { name: "Cancelar" }).click();

  await manager(app).getByRole("button", { name: "Abrir" }).click();
  await expect(question).toContainText("Cambiaste los datos de «Culto A» y también el programa abierto");
  // Every word whole: a third button used to cut them («Descartar y empe…»).
  const cut = () =>
    question.getByRole("button").evaluateAll((buttons) =>
      buttons.flatMap((button) => [button, ...button.querySelectorAll("span")]).filter((el) => el.scrollWidth > el.clientWidth + 1).length,
    );
  expect(await cut()).toBe(0);
  await question.getByRole("button", { name: "Guardar y abrir" }).click();
  await expect(manager(app)).toHaveCount(0);
  await expect(rows(app)).toHaveText([/clip/, /photo/]);
  await expect(app.control.getByText("Guardado", { exact: true })).toBeVisible();
  await app.control.getByRole("button", { name: "Administrar programas" }).click();
  await expect(manager(app).getByRole("textbox", { name: "Notas" })).toHaveValue("Traer el cable largo");
});

test("⌘S on the work screen is «Guardar»: a name the first time, then at once (2026-12-22)", async ({ app }) => {
  const save = process.platform === "darwin" ? "Meta+s" : "Control+s";
  await addAll(app, "clip.mp4");
  await app.control.locator("body").press(save);
  await manager(app).getByRole("textbox", { name: "Nombre" }).fill("Culto");
  await app.control.keyboard.press(save);
  await expect(toast(app, "Se guardó «Culto»")).toBeVisible();
  await expect(manager(app)).toHaveCount(0);

  await addAll(app, "photo.png");
  await expect(app.control.getByText("No guardado")).toBeVisible();
  await app.control.locator("body").press(save);
  await expect(app.control.getByText("Guardado", { exact: true })).toBeVisible();
  await expect(manager(app)).toHaveCount(0);
});

test("«Nuevo programa» in the manager makes an empty program, and opens it only when asked", async ({ app }) => {
  await addAll(app, "clip.mp4");
  await saveAs(app, "Culto A");
  await app.control.getByRole("button", { name: "Administrar programas" }).click();
  await manager(app).getByRole("button", { name: "Nuevo programa" }).click();
  // Something new to name: the caret is already in the bar.
  await expect(manager(app).getByRole("textbox", { name: "Nombre" })).toBeFocused();
  await manager(app).getByRole("group", { name: "Crear y abrir" }).getByRole("switch").uncheck();
  await manager(app).getByRole("textbox", { name: "Nombre" }).fill("Vacío");
  // Enter in the name saves.
  await app.control.keyboard.press("Enter");
  await expect(toast(app, "Se guardó «Vacío»")).toBeVisible();
  await expect(manager(app).getByText("0 elementos")).toBeVisible();
  await manager(app).getByRole("button", { name: "Cerrar" }).click();
  await expect(rows(app)).toHaveText([/clip/]);
});

test("«Nuevo programa» over unsaved changes warns, and only starts over when told to", async ({ app }) => {
  await addAll(app, "clip.mp4");
  await app.control.getByRole("button", { name: "Nuevo programa" }).first().click();
  const warning = app.control.getByRole("dialog", { name: "Cambios sin guardar" });
  await expect(warning).toContainText("Hay cambios sin guardar en el programa actual");
  await expect(rows(app)).toHaveText([/clip/]);
  await warning.getByRole("button", { name: "Descartar y empezar" }).click();
  await expect(app.control.getByText("Programa vacío")).toBeVisible();
});

test("a library tile dragged onto the schedule lands where it is dropped", async ({ app }) => {
  await addAll(app, "clip.mp4", "song.mp3");
  await app.addMedia("image", "photo.png");
  await app.openResources("Medios", "Imágenes");
  await app.control.getByRole("tabpanel", { name: "Imágenes" }).getByRole("button", { name: "photo" }).dragTo(rows(app).filter({ hasText: "song" }));
  await expect(rows(app)).toHaveText([/clip/, /photo/, /song/]);
});

test("a schedule row dragged onto another moves there", async ({ app }) => {
  await addAll(app, "clip.mp4", "photo.png", "song.mp3");
  await rows(app).filter({ hasText: "song" }).dragTo(rows(app).filter({ hasText: "clip" }));
  await expect(rows(app)).toHaveText([/song/, /clip/, /photo/]);
});

test("a verse and a time scene can be dragged into the schedule too", async ({ app }) => {
  const { control } = app;
  await app.openChapter("Juan 3");
  const verse = control
    .getByRole("tabpanel", { name: "Biblia" })
    .getByRole("listitem")
    .filter({ hasText: "Porque de tal manera amó Dios al mundo" });
  // Far down the chapter: in view first, or the press lands outside the list.
  await verse.scrollIntoViewIfNeeded();
  await verse.dragTo(scheduleSection(app).getByText("Programa vacío"));
  await expect(rows(app)).toHaveText([/Juan 3:16/]);

  await app.openResources("Funciones", "Utilidades");
  await control.getByRole("list", { name: "Escenas de tiempo" }).getByRole("listitem").filter({ hasText: "Reloj" }).dragTo(rows(app).first());
  await expect(rows(app)).toHaveText([/Reloj/, /Juan 3:16/]);
});

const row = (app: WorshipApp, text: string) => rows(app).filter({ hasText: text });

test("the «No guardado» mark: selecting, going live and renaming never make it; an edit does, and «Guardar» writes over the open program", async ({
  app,
}) => {
  const notSaved = app.control.getByText("No guardado");
  await addAll(app, "clip.mp4", "photo.png");
  await saveAs(app, "Culto A");
  await expect(notSaved).toHaveCount(0);

  await row(app, "photo").click();
  await row(app, "photo").dblclick();
  await expect((await app.projector()).locator('img[src^="worship://asset/"]')).toBeVisible();
  await app.control.locator("body").press("b");
  await app.control.locator("body").press("b");
  await expect(notSaved).toHaveCount(0);

  // Renamed and given notes from the manager: saved at once, not a pending change.
  await app.control.getByRole("button", { name: "Administrar programas" }).click();
  await manager(app).getByRole("textbox", { name: "Nombre" }).fill("Culto B");
  await manager(app).getByPlaceholder("Notas opcionales").fill("Traer el control remoto");
  await manager(app).getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(toast(app, "Se actualizó «Culto B»")).toBeVisible();
  await manager(app).getByRole("button", { name: "Cerrar" }).click();
  await expect(notSaved).toHaveCount(0);
  await expect(app.control.locator('span[title="Culto B"]')).toBeVisible();

  await row(app, "photo").dragTo(row(app, "clip"));
  await expect(rows(app)).toHaveText([/photo/, /clip/]);
  await expect(notSaved).toBeVisible();
  await app.control.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(toast(app, "Se guardó «Culto B»")).toBeVisible();
  await expect(notSaved).toHaveCount(0);
  // Still on air after the save.
  await expect(row(app, "photo").locator("span.bg-on-air")).toHaveCount(1);

  await app.control.getByRole("button", { name: "Administrar programas" }).click();
  await expect(programRow(app, "Culto B")).toHaveCount(1);
  await expect(programRow(app, "Culto A")).toHaveCount(0);
  await expect(manager(app).getByPlaceholder("Notas opcionales")).toHaveValue("Traer el control remoto");
});

test("quitting with an edited saved program offers «Guardar y salir», and the edit is there after a restart", async ({ app }) => {
  await addAll(app, "clip.mp4");
  await saveAs(app, "Culto A");
  await addAll(app, "photo.png");
  await expect(rows(app)).toHaveText([/clip/, /photo/]);
  const exited = app.exited;
  await app.electron.evaluate(({ app: electronApp }) => electronApp.quit());
  // The answer ends the process, which can take the page down before the click returns.
  await app.control
    .getByRole("dialog", { name: "¿Cerrar sin guardar?" })
    .getByRole("button", { name: "Guardar y salir" })
    .click()
    .catch(() => undefined);
  await exited;

  const again = await relaunch(app);
  await again.control.getByRole("button", { name: "Administrar programas" }).click();
  await expect(manager(again).getByText("2 elementos")).toBeVisible();
});
