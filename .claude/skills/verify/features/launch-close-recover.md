# Launch, close, recover, update

What happens at the edges: the first launch, a quit with something on air, a crash, a new version. How it works: «The windows» and «In-app updates» in [01-architecture.md](../../../../docs/knowledge/01-architecture.md).

**Reach.** With no steps the command is the launch check. The rest is done to the app from outside its windows.

**Drive.**

```js
await app.quit("cancel");                       // asks to quit and answers «Cancelar»
await app.electron.evaluate(({ app }) => app.quit());   // asks and leaves the question up, for a picture
await shot("question");
await control.getByRole("button", { name: "Cancelar" }).click();

app = await relaunch(); control = app.control;  // closes as the operator does, same profile
```

**End state.** With something on air, «¿Cerrar la app?» («Cerrar igualmente»); with an unsaved program, «¿Cerrar sin guardar?». After a relaunch the unsaved schedule is back, with nothing on air. A crash leaves its reason in `crash.log`, which the command copies and reports.

**Specs.** `startup`, `crash-recovery`, `control-recovery`, `robustness`, `updates`; `drive` for the command itself.

The app menu (macOS and Linux, none on Windows) is the system's: Playwright does not reach it. Its items are in `src/main/windows/app-menu.ts`, and what matters of it is in `robustness`.

**Traps.**
- After `relaunch()` the old `app` and `control` are dead: assign both.
- What is written on a timer (the draft, 600 ms; settings, 300 ms) needs a second before a kill.
- `out/` cannot update itself, so «Buscar actualizaciones» is disabled there: `updates.spec.ts` fakes the releases.
- The packaged app is another check: `WORSHIP_E2E_EXECUTABLE=<its executable>`, as in the E2E. The command reads it too, never tried.

**Not driven, from the specs.** Crashes, updates, the app menu, the packaged app.
