# Songs

Lyrics with sections, an order and a theme. How a song is measured, drawn and stored: [04-renderer-state.md](../../../../docs/knowledge/04-renderer-state.md), [05-data-and-persistence.md](../../../../docs/knowledge/05-data-and-persistence.md).

**Reach.** `await app.openResources("Canciones")`. A new profile has no songs and one theme.

**Drive.**

```js
await app.openResources("Canciones");
const tab = control.getByRole("tabpanel", { name: "Canciones" });
await tab.getByRole("button", { name: "Nueva canción" }).click();
const editor = control.getByRole("dialog").first();
await editor.getByRole("textbox", { name: "Título" }).fill("Canto de prueba");
await editor.getByRole("textbox", { name: "Letra" }).fill("[Estrofa 1]\nPrimera línea\n\nOtra diapositiva\n\n[Coro]\nLínea del coro");
await editor.getByRole("button", { name: "Guardar", exact: true }).click();
await editor.getByRole("button", { name: "Cerrar" }).first().click();
await tab.getByRole("list", { name: "Canciones" }).getByText("Canto de prueba").first().click();
await app.goLive();
const projector = await app.projector();
await expect(projector.getByText("Primera línea")).toBeVisible();
await control.locator("body").press("c");        // to the chorus
await expect(projector.getByText("Línea del coro")).toBeVisible();
```

The tab's foot: «Eliminar canción», «Editar canción», «Importar», «Temas», «Agregar al programa»; above, «Vincular carpeta» and the search «Buscar por título, número, autor o letra». The live row: «Diapositiva anterior», «Diapositiva siguiente», «Ocultar la letra (T)», the group «Secciones de la canción».

**End state.** The words on the projector at one size for the whole song; the section lit in the live row.

**Specs.** `songs`, `song-editor`, `song-files`, `song-video`, `editors`.

**Traps.**
- A blank line starts a new slide; `[Estrofa 1]` and `[Coro]` start a section.
- «Guardar» keeps the editor open: close it before touching anything behind.
- The editors fill the window: no key drives the projector while one is open.

**Not driven, from the specs.** «Importar», a linked folder of songs, the tab «Traducción», saving a change to a theme, a theme with a video.
