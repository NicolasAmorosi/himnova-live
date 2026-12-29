# Sound

The two strips, the outputs and the engine that plays what Chromium cannot. How it works: «The audio strips» in [06-ui-and-theme.md](../../../../docs/knowledge/06-ui-and-theme.md).

**Reach.** The groups «Sonido de PREVIEW» and «Sonido de EN VIVO», beside each monitor; defaults and outputs in Settings ▸ «Sonido».

**Drive.**

```js
// with something on air
const strip = app.liveColumn().getByRole("group", { name: "Sonido de EN VIVO" });
await strip.getByRole("slider", { name: "Volumen general de EN VIVO" }).fill("50");
await strip.getByRole("button", { name: "Silenciar EN VIVO" }).click();
await strip.getByRole("button", { name: /^Salida de EN VIVO/ }).click();     // one menuitemradio per output
```

**End state.** Numbers, never a picture. Read them twice, some 500 ms apart: `currentTime` must grow.

```js
const projector = await app.projector();
console.log(await videoStates(projector));    // currentTime, paused, volume, muted of each <video>
console.log(await audioStates(projector));    // the same for each <audio>
console.log(await engineStates(projector));   // the canvas of a file the engine plays
console.log(await moving(projector, "video:"));   // that canvas changes; "slideVideo:" for a clip inside a slide
```

**Specs.** `audio-strips`, `audio-meters`, `audio-outputs`, `media-engine`.

**Traps.**
- These numbers say what the app asked for, not what a speaker played. That it sounds needs a meter (`audio-meters`), the NDI probe or someone's ears: say which.
- A file on the engine (`clip-xvid.avi`, `song.wma`) has no `<video>` nor `<audio>`: an empty `videoStates` is not silence. `moving` says false for a still canvas and also for one that does not exist: look at `engineStates` first.
- On Windows the app plays every video on the engine; the command, like the E2E, keeps Chromium's player unless `--engine-video`.
- The runs do sound on the computer: keep them short.

**Not driven, from the specs.** Changing an output, the engine on Windows.
