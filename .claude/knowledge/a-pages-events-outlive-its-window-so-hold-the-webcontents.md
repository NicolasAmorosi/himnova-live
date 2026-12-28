## A page's events outlive its window: hold the `webContents`, never read it from the window
**Area:** main process / windows
**Trigger:** adding a `win.webContents.on(...)` listener whose body reads `win.webContents`, or an app that stays up
after its windows closed.

- **Claim:** a page that is loading when its window is destroyed still emits `did-navigate` and `did-finish-load`
  afterwards. In that listener `win.webContents` throws `TypeError: Object has been destroyed`. The throw reaches
  `reportCrash`, whose window is gone, so it shows `dialog.showErrorBox`: a blocking box that keeps the app from ending.

- **Evidence (2026-12-27, macOS, Electron 45.8.2):** the control page killed and `app.exit(0)` about 50 ms later: the box
  came up in 5 of 6 runs. 2.16.0 gets the same late event and has no listener for it. The stuck process's `sample` shows
  the main thread in `-[NSAlert runModal]`.

- **Fix:** `const page = win.webContents` when the listener is installed (`close-guard.ts`), and use `page` in its body.

- **How it hid:** only `screens.spec.ts` «the test pattern opens the projector…» ends that fast after a crash, and it is
  skipped with fewer than two screens. A skipped test is not a pass: read what was skipped, on every machine.
