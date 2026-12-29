# Functions: time scenes and plates

Countdowns, clock, stopwatch («Utilidades») and lower thirds («Placas»). How they are stored and drawn: [05-data-and-persistence.md](../../../../docs/knowledge/05-data-and-persistence.md), [04-renderer-state.md](../../../../docs/knowledge/04-renderer-state.md).

**Reach.** `await app.openResources("Funciones")`; inside, the tabs «Utilidades», «Entradas» and «Placas».

**Drive.**

```js
await app.openResources("Funciones");
await control.getByRole("list", { name: "Escenas de tiempo" }).getByText("Cuenta 10 minutos").first().click();
await app.goLive();
await app.projector();
await app.liveColumn().getByRole("button", { name: "Pausar" }).click();

await control.getByRole("tab", { name: "Placas" }).click();
await control.getByRole("button", { name: "Editar placas", exact: true }).click();   // a new plate when there is none
const editor = control.getByRole("dialog").first();
await editor.getByRole("group", { name: "Título", exact: true }).getByRole("textbox").fill("Nombre Apellido");
await editor.getByRole("button", { name: "Guardar", exact: true }).click();
await editor.getByRole("button", { name: "Cerrar" }).first().click();
await control.getByRole("list", { name: "Placas guardadas" }).getByRole("listitem").first().click();
await app.goLive();
```

Time scenes are edited with «Editar escenas».

**End state.** A time scene takes the whole projector and its LIVE row counts with it. A plate goes over what is live, says «Al aire» in its list and has its own «Sacar del aire».

**Specs.** `functions`, `editors`.

**Traps.**
- A new profile has four time scenes and no plates; `--starter-look` brings three.
- A plate has a way in and a way out: wait for it before the picture (`shot()` waits 0.8 s).
- Covered by LOGO or NEGRO a plate stays on, and its row says so.
- «Entradas» is a notice of what is to come («En desarrollo»), nothing to drive.

**Not driven, from the specs.** The types «Banner» and «Mosca», a text that scrolls («Desplazamiento»), a plate that hides by itself («Ocultar sola»).
