## An ended `<video>` or `<audio>` is paused by Chromium: a seek does not play it again, and `play()` starts it from 0

**Area:** projection / media (`components/shared/output-view.tsx`, `effects/projection-sync.ts`)
**Trigger:** a restart that leaves a still picture, or a sound that comes back by itself, after something played to its end.

- At `ended` Chromium sets `paused`. Moving `currentTime` back shows the new frame and stays there, while everything that
  tracks the state as «playing» says it plays: a slide's clip restarted from its row was a still picture in the room.
- `play()` on an ended element starts from 0, whatever asked for it: lifting BLACK asked every sound of the deck to go on,
  and one that had already finished was heard again.
- So a restart needs a `play()` once the seek lands (`seeked`), and whatever resumes playback must skip what has ended.
  Tests: `tests/renderer/mirrored-media.test.ts`, `tests/renderer/deck-sound-row.test.ts`.

**Last updated:** 2026-12-29
