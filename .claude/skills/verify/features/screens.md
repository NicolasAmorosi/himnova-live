# Screens

What each connected screen does: control, projector, stage. How it works: «The windows» in [01-architecture.md](../../../../docs/knowledge/01-architecture.md).

**Reach.** Settings ▸ «Pantallas»; or «Abrir pantalla» in the LIVE column while the projector is closed.

**Drive.**

```js
await control.getByRole("button", { name: "Configuración" }).click();
await control.getByRole("tab", { name: "Pantallas" }).click();
await control.getByRole("button", { name: "Identificar" }).click();
```

Each screen is a group with a combobox: «Proyector», «Escenario», «Copia del proyector», «Solo control». Its window: «Abrir pantalla», «Cerrar pantalla». With a second screen as the projector's, «Ajuste del proyector» and «Patrón de prueba».

**End state.** `await app.invoke("displays:list")` says which screens there are; the projector's window is on the one chosen.

**Specs.** `screens` (most of it needs two screens and is skipped on one).

**Traps.**
- On one screen the projector is a movable window, never full screen: no fit and no test pattern to look at.
- The projector's own picture has the window's size: read a full-screen claim from `BrowserWindow.isFullScreen()`, not from it.
- Never change the arrangement of the computer's screens for a test.

**Not driven, from the specs.** Everything that needs a second screen, and the numbers «Identificar» shows: they are windows of their own, which `shot()` does not picture.
