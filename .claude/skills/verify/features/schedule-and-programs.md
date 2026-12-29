# Schedule and saved programs

The order of service (left column) and the programs it is saved as. Tables and draft: [05-data-and-persistence.md](../../../../docs/knowledge/05-data-and-persistence.md).

**Reach.** Schedule: always on screen. Saved programs: «Administrar programas» in the top bar.

**Drive.**

```js
await app.answerOpenDialog(fixture("clip.mp4"), fixture("photo.png"));   // before the click that opens it
await control.getByRole("button", { name: "Agregar medios" }).click();
const rows = control.getByRole("main").getByRole("list").first().getByRole("listitem");
await expect(rows).toHaveCount(2);
await rows.first().click();       // PREVIEW
await rows.first().dblclick();    // LIVE

await control.getByRole("button", { name: "Guardar", exact: true }).click();   // the first time asks for a name
const dialog = control.getByRole("dialog", { name: "Programas" });
await dialog.getByRole("textbox", { name: "Nombre" }).fill("Mi programa");
await dialog.getByRole("button", { name: "Guardar", exact: true }).last().click();
```

From a resource tab, «Agregar al programa» adds what is selected. The schedule's bar: «Mover arriba», «Mover abajo», «Quitar», «Vaciar». The manager: «Nuevo programa», «Buscar programa…», list «Programas guardados», «Abrir», «Más acciones» (duplicate, delete).

**End state.** Rows in order; the badge «No guardado» until it is saved; a toast on saving; empty reads «Programa vacío».

**Specs.** `schedule`, `programs`, `service` (a whole service, saved and opened the next day).

**Traps.**
- A path that does not exist adds nothing and says nothing: use `fixture()`, and expect the rows.
- Sending a row leaves the next one in PREVIEW, already selected.
- «Guardar» is disabled with nothing to save, and needs `exact: true`.
- «Quitar» and «Vaciar» never ask: «Deshacer» brings the rows back.

**Not driven, from the specs.** Drag and drop to reorder, files dropped from outside.
