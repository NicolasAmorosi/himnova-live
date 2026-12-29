# Presentations

`.pptx`, `.ppt`, `.pps`, `.odp` and PDF, each drawn by the app itself. Readers, timings and transitions: [03-slides.md](../../../../docs/knowledge/03-slides.md).

**Reach.** `await app.openResources("Medios", "Presentaciones")`, or a deck in the schedule.

**Drive.**

```js
await app.addMedia("ppt", "hymn.pptx");
await app.previewFile("Presentaciones", "hymn");
await app.previewColumn().getByRole("button", { name: "2", exact: true }).click();   // a slide, in PREVIEW
await app.goLive();
const projector = await app.projector();
await expect(projector.getByText("Estrofa 2")).toBeVisible();
await app.liveColumn().getByRole("button", { name: "Pausar" }).click();              // this one advances by itself
await control.locator("body").press("ArrowLeft");
await expect(projector.getByText("Estrofa 1")).toBeVisible();
```

The live row: «Anterior», «Pausar», «Reiniciar», «Siguiente», «Resincronizar», «Sacar del aire». PREVIEW says «Auto-avance» of a deck with its own times, and offers «Asignar audio» (`app.answerOpenDialog(fixture("song.mp3"))` first), then «Opciones del audio».

With decks not read yet, the tab's foot offers «Preparar carpeta», which reads them ahead behind a bar with «Cancelar».

**End state.** The slide on the projector, its number lit in the live grid. A PDF page or a legacy picture is `img[src^="worship://deck/"]`; any other deck is drawn text inside `[data-slide-model]`, so `getByText` finds it.

**Specs.** `decks`, `native-decks`, `linked-audio`, `hymnal` (skipped without a real hymnal).

**Traps.**
- `hymn.pptx` advances by itself every 2 s: unpaused, a slide that moved forward proves nothing about the key you pressed.
- `deck.pdf` has three pages of plain colour and no text: tell them apart in the picture.
- A deck that will not open says why in the control window, never on the projector.

**Not driven, from the specs and the code.** A deck with music of its own or assigned, clips inside a slide, a file that will not open, «Preparar carpeta».
