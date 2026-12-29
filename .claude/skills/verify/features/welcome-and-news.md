# Welcome, first steps and «Novedades»

What a new church sees once, and what an update tells. How it works: «The first-run welcome» in [04-renderer-state.md](../../../../docs/knowledge/04-renderer-state.md).

**Reach.** The command skips them. `--welcome` brings the welcome; `--starter-look`, the backgrounds, themes and plates of a real first launch. «Novedades»: Settings ▸ «Acerca de» ▸ «Ver novedades».

**Drive.**

```js
// drive.ts --welcome
const welcome = control.getByRole("dialog", { name: "Bienvenida" });
await welcome.getByRole("button", { name: /^Siguiente/ }).click();
await welcome.getByRole("tab", { name: "Listo" }).click();
await welcome.getByRole("button", { name: "Empezar" }).click();
await expect(control.getByRole("complementary", { name: "Primeros pasos" })).toBeVisible();
```

**End state.** After «Empezar», the main window with the list «Primeros pasos», each step ticked when it is done for real. «Novedades» closes with «Listo».

**Specs.** `welcome`, `whats-new`, `starter-look`.

**Traps.** Escape does not close the welcome. «Novedades» never opens by itself on a new profile, even with `--whats-new`: it needs one an older build used (`whats-new.spec.ts` sets `ui.whatsNewSeen` and relaunches).
