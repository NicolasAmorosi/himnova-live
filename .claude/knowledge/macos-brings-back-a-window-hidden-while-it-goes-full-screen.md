## macOS brings back a window hidden while it is still going full screen
**Area:** projection
**Trigger:** touching `hide()`, `place()` or `onDisplaysChanged()` in `src/main/windows/projector-screen.ts`, or a `screens.spec.ts` failure where the projector's window stays visible after `display-removed`.

- **Claim:** a `BrowserWindow` created with `fullscreen: true` fires `show` about 0.6 s before `enter-full-screen`. A
  `hide()` in between works at first (`isVisible()` reads false, `hide` fires) and is undone when the transition ends: the
  window is visible again and stays so. `isFullScreen()` reads true from the start, so it cannot tell the two moments apart.

- **Evidence (2026-12-24, macOS, Electron 45.5, M3):** the projector's screen taken away 0, 100 and 300 ms after `show`:
  still visible 5 s later, 3 of 3, back at the same moment as `enter-full-screen` (582 to 601 ms). At 600, 1000 and
  2500 ms: hidden for good, 3 of 3. It explains the one failure of «three screens: the projector's screen blinks off and
  on» in the full E2E (it passed 24 times in a row afterwards).

- **State:** not fixed. It takes losing the projector within 0.6 s of opening it. The fix is to hide again on
  `enter-full-screen` when `current.hidden` is set.
