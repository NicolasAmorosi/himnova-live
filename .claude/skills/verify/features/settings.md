# Settings and backups

Every preference, in tabs. The keys: `src/shared/types/settings.ts`; backups: [05-data-and-persistence.md](../../../../docs/knowledge/05-data-and-persistence.md).

**Reach.** «Configuración» in the top bar; back with «Volver» or Escape.

**Drive.**

```js
await control.getByRole("button", { name: "Configuración" }).click();
const settings = control.getByRole("dialog", { name: "Configuración" });
await settings.getByRole("tab", { name: "Sistema" }).click();
await settings.getByRole("button", { name: "Claro" }).click();
```

| Tab | What is there |
|---|---|
| «Proyección» | the LOGO, «Lo que sigue en PREVIEW», what happens when a video, deck, song or audio ends, the transition |
| «Pantallas» | [screens.md](screens.md), [stage.md](stage.md) |
| «Transmisión» | [ndi.md](ndi.md) |
| «Sonido» | [sound.md](sound.md) |
| «Diapositivas» | «Fuente de reemplazo», «Transiciones de las presentaciones», «Vaciar caché» |
| «Biblia» | «Versiones instaladas», «Versiones incluidas», «Importar», the default one |
| «Canciones» | «Tema por defecto», the CCLI licence and its report |
| «Sistema» | «Tema», «Idioma», the folders, the graphics card, «Probar video» |
| «Copias de seguridad» | «Hacer una copia», «Restaurar…», «Abrir la carpeta» |
| «Acerca de» | version, updates, logs, «Ver novedades», «Abrir la guía», «Primeros pasos» |

**End state.** What the setting changes, not the switch: look at the projector for a projection setting, and `relaunch()` for one that has to be kept.

**Specs.** `settings`, `backups`, `logo`.

**Traps.**
- Settings are written in groups every 300 ms: wait before `relaunch()` or a kill.
- `app.invoke("settings:set", …)` does not reach the window already open: use the page, or `relaunch()`.
- «Abrir la carpeta», «Abrir la guía», «Código fuente» open other programs on the owner's screen: don't press them.
- Restoring a copy relaunches the app, which hangs under Playwright: `backups.spec.ts` has the stub.

**Not driven, from the specs.** Making and restoring a copy, the CCLI report, «Probar video», importing or removing a Bible.
