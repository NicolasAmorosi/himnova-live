# Media library

Videos, images, audio and presentations, added one by one or from a linked folder. Rows and missing files: [05-data-and-persistence.md](../../../../docs/knowledge/05-data-and-persistence.md).

**Reach.** `await app.openResources("Medios", "Videos")`; the other tabs are «Imágenes», «Audios» and «Presentaciones».

**Drive.**

```js
await app.addMedia("video", "clip.mp4", "clip-xvid.avi");       // kinds: video, image, audio, ppt
await app.previewFile("Videos", "clip");
const tab = control.getByRole("tabpanel", { name: "Videos" });
await tab.getByRole("button", { name: "Agregar al programa" }).click();
await tab.getByRole("button", { name: "Ordenar" }).click();     // menuitemradio "Nombre (Z → A)", ...

await app.answerOpenDialog(folder);                             // a folder of your own
await tab.getByRole("button", { name: "Vincular carpeta" }).click();
```

To add as the operator does: `app.answerOpenDialog(...)`, then «Agregar» in the tab. Search: «Buscar por nombre…». A linked folder adds the combobox «Origen», «Actualizar carpeta» and «Desvincular carpeta».

**End state.** One tile per file, with its thumbnail; the selected one in PREVIEW.

**Specs.** `library`, `library-sort`, `move-computer`.

**Traps.**
- Removing never asks and never touches PREVIEW, LIVE or a saved program: a toast with «Deshacer».
- In a linked folder there is no «Agregar» nor «Quitar».
- A file with no picture has no thumbnail: a console 404 on `worship://asset/<n>/thumb`, harmless.
- Fixtures: `global-setup.ts` lists them with what each one is for. Never the owner's own media.

**Not driven, from the specs.** A missing file: «No encontrado», «Relocalizar…», «Buscar la carpeta…».
