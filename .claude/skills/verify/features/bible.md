# Bible

Find a passage by reference or by its words, dress it, show it, in one version or two. Formats and search: [05-data-and-persistence.md](../../../../docs/knowledge/05-data-and-persistence.md); the drawing: [06-ui-and-theme.md](../../../../docs/knowledge/06-ui-and-theme.md).

**Reach.** `await app.openResources("Biblia")`, or straight to a chapter with `openChapter`.

**Drive.**

```js
await app.openChapter("Juan 3");
await control.getByText("Porque de tal manera").first().click();   // PREVIEW; dblclick sends it LIVE
await app.goLive();
const projector = await app.projector();
await expect(projector.getByText("Juan 3:16")).toBeVisible();
await control.locator("body").press("ArrowRight");
await expect(projector.getByText("Juan 3:17")).toBeVisible();

const bible = control.getByRole("tabpanel", { name: "Biblia" });
await bible.getByRole("group", { name: "Modo de búsqueda" }).getByRole("button", { name: "Texto" }).click();
await bible.getByRole("textbox", { name: "Buscar texto…" }).fill("de tal manera");
await bible.getByRole("button", { name: "En paralelo" }).click();  // menuitemradio with the other versions
```

Also there: comboboxes «Versión», «Libro», «Capítulo»; «Favoritos y recientes»; at the foot «Estilo del versículo» (an editor, closed with «Volver»), «Marcar como favorito» and «Agregar al programa». Installing, importing and the default version live in Settings: [settings.md](settings.md).

**End state.** Verse, reference and version on the projector. In parallel, `[data-bible-parallel]` holds both.

**Specs.** `bible`, `bible-parallel`, `bundled-bibles`.

**Traps.**
- The baseline profile has two versions: RV1909 (selected) and Versión Biblia Libre. The text above is RV1909's.
- The search ignores accents and highlights with `<mark>`, which splits the text: match a piece of it.
- A change of style reaches a live verse at once, without a transition.

**Not driven, from the specs.** Importing a file.
