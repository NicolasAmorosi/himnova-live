# PREVIEW and LIVE

Two stages: a click prepares in PREVIEW, only GO LIVE reaches the projector. How it works: [04-renderer-state.md](../../../../docs/knowledge/04-renderer-state.md), «Two-stage flow» in [06-ui-and-theme.md](../../../../docs/knowledge/06-ui-and-theme.md).

**Reach.** The two columns right of the schedule: `app.previewColumn()`, `app.liveColumn()`. Always on screen.

**Drive.**

```js
await app.addMedia("video", "clip.mp4");
await app.previewFile("Videos", "clip");        // PREVIEW
await app.goLive();                             // LIVE (or a double click on the thing itself)
const projector = await app.projector();
await control.getByRole("button", { name: "NEGRO" }).click();   // "LOGO" is the same
await shot("covered");
await control.getByRole("button", { name: "NEGRO" }).click();   // again: uncovers
await app.liveColumn().getByRole("button", { name: "Pausar" }).click();
await shot("paused");
console.log(await videoStates(projector));
await app.liveColumn().getByRole("button", { name: "Sacar del aire" }).click();
```

The live row of a video or an audio: «Pausar»/«Reproducir», «Reiniciar», slider «Posición de …», «Sacar del aire» (an audio: «Detener»). In the top bar, «VIVO» is not «EN VIVO»: it lights while the projector shows what is live, and pressed it takes NEGRO or LOGO off.

**End state.** The projector's own picture shows it (`app.projector()`), and the LIVE column names it. NEGRO: the projector is black and the video paused where it was; a standalone audio keeps playing. What was sent leaves PREVIEW, or leaves the next schedule row there.

**Specs.** `live`, `media`, `media-release`, `logo`, `audience`, `library-removed-live`, `service-faults`, `error-net`.

**Traps.**
- «EN VIVO» is disabled with PREVIEW empty, and ignored for about 0.6 s on a row PREVIEW took by itself: `await app.pastAutoPreviewHold()` first.
- An ArrowRight pressed right after the `goLive()` that opens the projector did nothing; a second later it worked (seen on the Mac, the cause not looked into). Wait for what you sent, `await expect(projector.getByText("…")).toBeVisible()`, and check that the key did something.
- The projector does not exist until the first EN VIVO, NEGRO or LOGO (`app.hasProjector()`).
- «Sacar del aire» leaves LOGO on, not an empty projector. LOGO with no image and no church name set: a black projector, and the control says «No hay logo cargado». Not a bug.
- An audio sent alone joins the video already on air, it does not replace it.
- PREVIEW starts every item at volume 0: silence there is by design.
- The LIVE monitor is not the projector: look at the projector's picture.
