# NDI® output

The projection sent over the network, picture and sound. How it works: «The NDI® output» in [01-architecture.md](../../../../docs/knowledge/01-architecture.md).

**Reach.** Settings ▸ «Transmisión»: the switch «Enviar por NDI®», «Estado», the name, the size, the rate and «Sincronía del sonido».

**Drive.** From the specs, not by hand:

```js
await control.getByRole("button", { name: "Configuración" }).click();
await control.getByRole("tab", { name: "Transmisión" }).click();
await control.getByRole("switch", { name: "Enviar por NDI®" }).click();
```

**End state.** «Estado» says it is sending. Proof is a receiver: `tests/e2e/support/ndi.ts` counts frames and times sound against picture with `native/.build/ndi-probe-*`, which has to be built first.

**Specs.** `ndi-output`, `ndi-receiver`, `ndi-start` (skipped without the NDI® runtime).

**Traps.**
- The runtime is the user's: without it «Estado» says what is missing.
- Its hidden page is `projection.html?role=ndi`; `app.projector()` never returns it and `shot()` takes no picture of it.
- On a real network anyone sees the source: turn it off before leaving.

**Not driven.** All of it, except the page with the output off.
