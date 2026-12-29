# Stage screen

The screen the musicians and the preacher see, and the panel that talks to it. How it works: «The stage screen and its panel» in [06-ui-and-theme.md](../../../../docs/knowledge/06-ui-and-theme.md).

**Reach.** It exists only once a screen has that role: Settings ▸ «Pantallas». Its panel then shows at the foot of the left column.

**Drive.**

```js
await control.getByRole("button", { name: "Configuración" }).click();
await control.getByRole("tab", { name: "Pantallas" }).click();
await control.getByRole("group").filter({ hasText: "Esta pantalla tiene la ventana de control" }).getByRole("combobox").click();
await control.getByRole("option", { name: "Escenario" }).click();
await control.keyboard.press("Escape");                              // leaves Settings
await control.getByRole("heading", { name: "Escenario" }).click();   // the panel
const panel = control.getByRole("dialog", { name: "Escenario" });
await panel.getByRole("textbox", { name: "Mensaje al escenario" }).fill("Ir cerrando");
await panel.getByRole("textbox", { name: "Mensaje al escenario" }).press("Enter");
await panel.getByRole("button", { name: "Iniciar la cuenta" }).click();
await shot("stage");                                                 // the stage's window has its own picture
```

In the panel: the views «Auto», «Músicos», «Pastor» and «Proyector», «Duración de la cuenta», «Un minuto más», «Un minuto menos», «Quitar la cuenta», «Frases listas», «Parpadear», «Quitar el mensaje del escenario». How the screen is dressed: Settings ▸ «Pantallas».

**End state.** The window whose URL ends in `/stage.html` shows it. The panel's small monitor is the same drawing, but not proof of the window.

**Specs.** `stage`; `control-recovery` for what survives a restart of the control window.

**Traps.**
- With one screen, the stage and the projector are windows the operator can move, over each other: harmless, each has its own picture.
- Nothing of the stage reaches the projector: check that too.
- M unfolds the panel and focuses its message; without a stage screen, or with a copy of the projector on it, it does nothing.
