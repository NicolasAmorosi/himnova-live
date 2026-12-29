# Keyboard

The shortcuts of the control window. How it works: «Keyboard» in [04-renderer-state.md](../../../../docs/knowledge/04-renderer-state.md); the list is `src/renderer/src/lib/hooks/use-global-shortcuts.ts`.

**Reach.** Any moment with no dialog open.

**Drive.** `await control.locator("body").press("ArrowRight")`: on `body`, so no field or button takes it.

| Key | Does |
|---|---|
| ← → PageUp PageDown | step what is LIVE (the Page keys also from inside a text field) |
| ↑ ↓ | move PREVIEW's cursor |
| Enter | GO LIVE |
| Space | pause and resume a deck that advances by itself |
| B or . / L | NEGRO / LOGO |
| M | unfold the stage panel and write its message; nothing without a stage screen |
| Delete, Backspace | remove what is selected, in the schedule or in the library |
| Ctrl/⌘ S, Ctrl/⌘ Z | save the program, undo the last removal |
| 1 to 9, C, P, F, I, R | with a song live: verse N, chorus, bridge (`[Puente]`), ending (`[Final]`), intro, pre-chorus (`[Precoro]`); with Shift, its previous time in the order |
| T | with a song live: hide the lyrics, and show them again |

**End state.** Read it where it lands: the projector for LIVE keys, `app.previewColumn()` for the arrows up and down.

**Specs.** `keyboard`; `robustness` for keys with a dialog, an editor or a field on top.

**Traps.** Wait for the projector to show what you sent before the first key: of the ones pressed while it opens only the last is kept ([live-and-preview.md](live-and-preview.md)). A jump that is not ahead in the song counts 1/1 in the live row. With any dialog open no key reaches the projector, on purpose. Escape only leaves a text field. Letters nobody typed in a field: the owner was typing during the run, run it again.
