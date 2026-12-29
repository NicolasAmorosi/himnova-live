## Focus given back by code reads as the keyboard's, so the operator's keys stop reaching the projector

**Area:** renderer / ui (`src/renderer/src/lib/focus-modality.ts`)
**Trigger:** "→ or Enter stopped working after closing something", or before writing a dialog, menu or picker that returns
the focus to the button that opened it.

- A clicked button keeps no key: Enter, Space and the arrows stay the operator's (`isPointerFocused`). `.focus()` called
  from code has no pointer down, so the same button then counts as reached with Tab and keeps them.
- Every dialog did it: open Settings with the mouse, close it, and → no longer moved what was live while Enter opened
  Settings again, until the next click (found 2026-12-29, reproduced in the real app; there since the first dialog).
- Give the focus back with `restorePointerFocus` when the opener had been clicked (`Modal`), or don't give it back after a
  mouse pick (`Select`, `Menu`: `e.detail === 0` tells a key from a click). `tests/renderer/keys-after-a-dialog.test.ts`
  holds the dialogs; a new popup needs its own case.

**Last updated:** 2026-12-29
