# 04 — Renderer state

The global `state` object (20 fields) and the `els` map of ~45 hardcoded IDs are gone. In
their place, **Zustand** in per-domain slices (`src/renderer/src/stores/`):

| Store | What it holds |
|---|---|
| `program.store.ts` | current program (`items`, name, notes, date), `selectedIndex` (highlight), `activeIndex` (live), `dirty` |
| `preview.store.ts` | **what is being looked at** (`target`: program item \| verse \| library asset) + `slideIndex`, the preview cursor, independent of the projection one |
| `projection.store.ts` | `base` (what was chosen to project) + `overlay` ('none'\|'black'\|'logo') + `logoUrl` + `logoScene` (LOGO's two modes, `logo.mode` «image» \| «name» — unset: the image when there is one —, resolved by `logoLook` in `shared/types/settings.ts` for `App.tsx` and the Settings preview alike: the image's url, or `logo.name` over `logo.background` carried dressed in the `logo` output and drawn by `LogoScene`) + `presentationOpen` |
| `bible.store.ts` | the tab's version/book/chapter with its verses and the parallel version's same chapter aligned to them (`parallelVerses`); and, apart from it, `live`: the same for the verse on air, with its index there |
| `library.store.ts` | media library by type, active tab, selection |
| `settings.store.ts` | in-memory mirror of the `settings` table, applies `data-theme` to `<html>`; writes grouped every 300 ms, flushed before a quit and on `pagehide` |
| `display.store.ts` | available screens, which one is chosen (persisted in `settings['projection.displayId']`), `open()/close()` of the projection window |
| `audio-levels.store.ts` | each bus's level for the audio strips' meters (dBFS, left and right), read with `subscribe` and never as React state |

Each store touches only what belongs to it — the PPT polling (previously every 800ms over the
whole global `state`) no longer re-renders components that don't read that slice.

## `selectOutput` replaces `restorePrevious()`

The legacy arbiter (`app.js:408-418`, hardcoded priority PPT > video > image > bible > logo)
is gone. `projection.store.ts` exposes:

```ts
function selectOutput(state): ProjectionOutput {
  if (state.overlay === "black") return { kind: "black" };
  if (state.overlay === "logo") return { kind: "logo", url: ... };
  if (state.base === null) return { kind: "logo", url: ... };
  switch (state.base.kind) { /* exhaustive — TS forces you to handle every variant */ }
}
```

Leaving BLACK/LOGO is `setOverlay('none')` — there is nothing to "restore", because `base` already
*is* the last thing chosen. Adding a new content type to `BaseContent`
(`shared/types/projection.ts`) without handling it in the `switch` is a **compile error**, not a
"it got stuck showing the logo" bug discovered in production.

### A slide's own way in rides in the output, with its own identity

`setSlideIndex` records the transition of the slide it moves to (`slideEntry`) only when the index
grows; any move back, and any new scene (`setBase`, `setLiveDeck`), records `null`. With «Transiciones de las
presentaciones» off (`slides.transitions`, read right there so the slide on screen never enters again) it
records `null` going forward too, while `slideEntryMs` keeps the transition's duration for the deck's clock
(`deck-autoplay`'s detached chain): the slide cuts in where its transition would have started, on the same
schedule. `selectOutput`
hands it to the projector as the `slide` variant's `enter`, with `seq` = `slideVideoEpoch` — the
counter that already advances with every change of slide and nothing else. `OutputView` animates
when `enter.seq` is one it has not seen and the epoch did not change (a new scene plays the scene
fade instead): a push that re-sends the same slide (a plate, a volume, BLACK coming off) carries
the same `seq` and plays nothing, and a projector rebuilt from main's snapshot mounts with no
previous slide to fade from. Random bars are drawn as one strip per bar, each the size of its bar
with `overflow: hidden` (`RandomBars` in `output-view.tsx`), never full-stage copies clipped by
`clip-path` — sixty of those at 4K would be two gigabytes of GPU memory.

### `selectOutput` loses information, and that defines what main can decide

Look at the first three lines above: with a deck as `base`, BLACK returns `{kind:"black"}` and
LOGO returns `{kind:"logo"}` — the `deckAssetId` doesn't travel. And `base === null` **also**
returns `{kind:"logo"}`. In other words: "there is a deck live, covered" and "there is nothing
live" reach main as the same value.

`ProjectionOutput` is all main has (`services/projection-state.ts`), so main **cannot** answer
"what is live". The only exception is `videoUnderlay`, and it survives the overlay because the
projector itself needs it so as not to unmount the `<video>`, not because main asked for it.

Two rules follow from that:

- A main decision about live content is only correct if the data travels inside the output
  for a reason the projection window needs. Otherwise, the decision belongs to the control
  (`lib/actions/*`), which reads `base` and `overlay` directly — that is the case of the guard
  that refuses to reconvert the deck that is on the projector (`lib/actions/deck.ts`).
- What main *can* do is **not let go** of what it already knew: `projection:show` keeps the
  deck's eviction pin across BLACK/LOGO and releases it only on an output that actually replaces
  the content.

Full diagnosis in
[`.claude/knowledge/main-cannot-know-what-is-live-under-an-overlay.md`](../../.claude/knowledge/main-cannot-know-what-is-live-under-an-overlay.md).

## The effects layer

`src/renderer/src/effects/projection-sync.ts` connects the store to main: it subscribes to
`selectOutputMemo` and sends each output over `projection:show`, and wires up the incoming events
(`media-status`, `media-error`, `deck-progress`). The PowerPoint overlay dance that used to live
here **no longer exists** — slides are images, the projection window is never hidden.

`selectOutput` returns a new object on every call and `preload` makes it nested, so
`selectOutputMemo` memoizes identity in **a single place**; without it, each consumer needed
its own patch for the same problem (an `equalityFn` with `JSON.stringify` here, a `useShallow`
in `LiveMonitorPanel` there).

The memoization compares **by reference the 8 fields `selectOutput` reads**, not the serialized
result. It is the difference between O(1) and building-plus-serializing the whole output on every
store notification — and by far the most frequent notifier is `setMediaStatus` (~4 Hz per
playing element), which affects none of those 8 fields. Since all of them are replaced
immutably, comparing references is correct; and as a bonus, two states that differ only in
`mediaStatus` yield the same tuple, so two subscribers cannot fight over the single slot (the
pattern React documents as a cause of loops with `useSyncExternalStore`).

### Projector errors

`mediaErrors` (in `projection.store.ts`, keyed by `mediaErrorKey`: `"scene"`, `"video"`,
`"audio:<id>"`) holds what the projection window reported it couldn't load or decode.
Two rules keep it honest without any timer or explicit cleanup:

- **An entry is only shown while its `url` is still what is live.** Moving to the next slide
  or sending something else to air makes it invisible on its own.
- **An entry goes with its element, never with a scene** (2026-11-15, audit A18). `beginScene()`
  clears only `scene`; `video`, `slideVideo` and `songVideo` go when their element is replaced (the
  video's `epoch`, `slideVideoEpoch`, the song background's `epoch`: `errorsAfter` in `setBase`,
  `setLiveSong`, `setLiveDeck` and `setSlideIndex`), and `plate` when a plate goes up or gets another
  image. That is what makes re-sending the *same* file a real retry, instead of dragging along the
  warning about a file the operator already replaced, while BLACK/LOGO over a broken video keeps its
  warning (the same element, still broken, never reports again) and GO LIVE on it still re-sends it.
  `OutputView`'s own slots follow the same rule. Audio entries belong to the lifecycle of the track
  list and are removed by `pruneMediaStatus`, in the same pass as the dead `mediaStatus` entries.

`src/renderer/src/effects/deck-autoplay.ts` is the only thing with time-based logic. Two modes:

- **synced**: while there is a soundtrack and nobody has touched anything, the slide index is a
  function of the `<audio>`'s time. Each `media-status` re-derives which slide applies and
  re-arms a single `setTimeout` — the timer is a latency optimization, not the clock, so a
  ten-minute track cannot accumulate drift.
- **detached**: as soon as the operator navigates by hand, the music **keeps going where it was**
  (product decision) and auto-advance continues with a monotonic chain of deadlines from the
  chosen slide. An incrementing `navEpoch` discards any in-flight `media-status` so that a late
  response cannot overwrite the slide that was just chosen.

`src/renderer/src/effects/deck-sounds.ts` plays the live deck's other sounds (`LiveDeck.sounds`:
everything in the file but its soundtrack) on their own slides, as tracks of their own
(`deck-sound:<deck_audio.id>`, `source: "deck"`, so BLACK/LOGO pauses them with the soundtrack).
The rule is the pure `deckSoundChanges` (owner, 2026-10-27): a sound starts from the top when the
live slide is one of its slides — reached in order, by a jump, or by GO LIVE — stops once the slide
is past its last, and keeps playing when the operator goes back before its first. A new scene (a
GO LIVE, even of the same deck) and the transport's restart start them all over. It reads the
sounds from the deck store, not from `liveDeck`: `liveDeck` is the deck as it went live, and a WMA
the media engine takes afterwards only reaches the deck store (`deck-updated`).

`src/renderer/src/effects/stage-sync.ts` builds the stage screen (`stageOutputFor`,
`lib/stage-output.ts`) while one is chosen: what the projector shows (BLACK and LOGO as themselves, never named;
the LOGO or black with nothing live; owner, 2026-11-13), without plates and with hidden lyrics lifted without a
word (the band still needs them), and the slide or verse → would bring, uncovered (`stepSong` for a song,
`bible.store`'s `live` for a verse). As «Proyector» `current` is exactly `selectOutput`: plates, both versions of a verse, the
projector's transition. It rebuilds only when an input changes by reference (`selectOutputMemo` itself is one), and
keeps what it sent in `stage.store`'s `output`, which the stage panel's monitor draws: never a second build.

**The stage panel** (`components/pages/stage/StagePanel.tsx`, the foot of the left column, only while a stage
screen is assigned; owner, 2026-11-13) runs what the stage says, never Settings (owner). `stores/stage.store.ts`
holds a manual countdown (a `TimerClock` mark plus its length: one push per change, none per second, the stage
ticks it itself with `useTimerNow`; it runs from the moment it is set, owner 2026-11-14), the length its field
offers next (the last one started, this session), one message at a time (`seq` makes a new one blink three times; a
new one always arrives plain, and urgent, blinking until taken off, is set on the one showing) and the message
field's draft. Without a countdown of its own the stage counts a Functions countdown or stopwatch that is live
(`stageOutputFor`, owner 2026-11-14). It travels in the `StageOutput` as state, never as a
command. The view is a setting (`stage.layout`): «auto» is resolved before it leaves (`resolveStageLayout`:
the pastor's, unless a song, a presentation or a verse whose chapter is known is live, its last slide
included; owner, 2026-11-13), and Settings' copy of the projector (`stage.mirror`) makes it «projector» whatever
was chosen. The countdown's colour is
`countdownTone`, by what the stage SHOWS, so the colour and the digits change on the same frame; its thresholds
shrink for short counts (`stageThresholds`). Whether its card is open is `stage.store`'s `panelOpen`, never remembered across launches. M opens it and focuses
the message field (`use-global-shortcuts`), at once when it is already open, so a letter typed right after it is
never a shortcut.

`src/renderer/src/effects/end-of-playback.ts` takes off the air, on its own, a video or an
auto-advancing deck that finished playing by itself, leaving the logo scene
(`clearBaseContent()`) — the congregation is never left staring at the last frame or the last
slide because the operator forgot to clear. A deck counts as finished when it has reached
`autoplay: "finished"` **and**, if it has a soundtrack, that track has also reported `ended` —
whichever ends last wins; music longer than the sum of the timings is not cut off midway, and slides that outlast
their music stay up on their own times, as PowerPoint keeps them (`runPastMusic` in `deck-autoplay.ts`: the slide the
music left runs out the rest of its time and the others go on detached; the transport hides «Resincronizar» and its
countdown then, with no clock left to follow). An ended soundtrack is held `paused` in `audio.store`: an ended
`<audio>` told to `play()` starts over from 0, which is what lifting BLACK/LOGO did (the push folds the cover into
`paused`); only `restartDeck` plays it again. No manual deck (without `advanceAfterMs`) ever ends by itself.

A deck's end is the operator's choice since 2026-11-09 (`projection.deckEnd`, Settings ▸ Projection, the
same five values as a video's, read straight from `settings.store`): `endLiveContent()` (`lib/actions/playback.ts`)
runs both when an auto-advancing deck finishes and when the operator steps past its last slide
(`advanceSlide`, never on a held key's repeat, so «Siguiente» stays enabled on the last slide unless the
choice is «hold»). «logo»/«black» clear as a video does, «loop» is `restartDeck()`, «hold» does nothing and
«next» is `goLiveWithNextScheduleItem` — except under BLACK/LOGO, where it only clears: going live would lift
the cover nobody asked to lift. A song has its own copy of the choice (`projection.songEnd`, same values,
same `endLiveContent()`): a song never advances by itself, so only `advanceSong` stepping past the end of its
order ends it (a detour off the last slide returns to it first), and «loop» is its first slide.

A standalone audio's end has its own setting (`projection.audioEnd`, 2026-11-09: «stop» · «loop» · «next»,
`AUDIO_END_ACTIONS` — it is sound, so no logo/black/hold). «stop» is the old rule (`projection-sync.ts`'s
`ended` handler removes the track). «loop» is folded into `AudioTrackPush.loop` when the tracks are pushed
(`toAudioTrackPush`, re-pushed on a change of the setting), so the `<audio>` and the engine session start over
by themselves, also the one already sounding. «next» (`goLiveWithNextScheduleAudio`) plays the schedule row right
after the ended track's `fromItemId` (the row it was sent from: an id, since every schedule edit copies the rows,
and found by its audio after a save renumbers them), plates skipped, only when that row
is an audio too and at the ended track's volume (owner): the offertory's music further down never starts on its own.
A deck's own soundtrack and sounds are never touched by it.

**The LIVE master** (2026-11-15): `settings["audio.live.volume"]`, 0 while `settings["audio.live.muted"]` (the strip's
mute, remembered: an app left silent opens silent, owner 2026-11-17), or 1 with the strips off (`liveMasterVolume`), is
mirrored into `projection.store` (`liveMasterVolume`) by `effects/settings-mirror.ts` like the transition. `selectOutput` multiplies it into
the video's and the slide clip's `volume` (`busVolume`, `shared/types/audio.ts`) and `toAudioTrackPush` into every audio
track's, re-pushed when it moves: the projector and the media engine get the level they play at as state, and the
stores keep each item's own level. Turning the strips on folds a «Volumen inicial» under 100 % into the master
(`setAudioStrips`, owner 2026-11-15, audit U5): the master takes it and the start goes back to 1, so the room keeps
its level and the strip shows it instead of a ceiling it hides. Turning them off with the start at 1 moves a master
under 1 back to the start (and the master to 1): off, LIVE ignores its master, so the room's level would be lost
(review of U5, 2026-11-16). The switch moves the starting volume only: what is already live keeps its own level, so
the room hears it change (off, back to 100 %; on, under the new master), and the notice says so when something
sounds (owner, 2026-11-16: keep the round trip, say it).

A video's end is the operator's choice since 2026-11-05 (`projection.videoEnd`, Settings ▸ Projection,
mirrored into `projection.store` by `effects/settings-mirror.ts` like the transition): «logo» clears as above, «black» clears
under BLACK (`clearBaseContentUnder`), «hold» only marks it paused (`setVideoPaused`) — the element, or
mpv's `keep-open`, holds the last frame, the LIVE row offers «Reproducir», and lifting BLACK/LOGO does not
replay it (`LiveVideo` never calls `play()` on an ended element it uncovers) — and «loop» never ends at all:
`VideoUnderlay.loop` travels in the output, so the `<video>` and the engine session (`setLoop`) start over
by themselves, seamlessly, and a rebuilt projector loops too. «next» (`goLiveWithNextScheduleItem`) sends the schedule's next row that changes the picture — a plate
or an audio is skipped — from the row on the rail; a video that was not a schedule row, the last one, or a
next row that cannot go live (a deck that won't open) falls back to «logo». A deck still clears.

The point to respect when touching this file: `MediaStatus.ended` is *sticky* on the DOM
element and is re-emitted on mount (`use-media-status-reporter.ts` calls `report()` without
waiting for an event), and the deck's track always reuses the same key
(`audio:deck-soundtrack`, `audio.store.ts`). Without comparing `status.epoch` against the
current epoch (`base.epoch` for the video, `soundtrackEpoch` for the deck), an `ended: true` from
a previous video or deck could clear the one playing now. Any new consumer of `mediaStatus`
that looks at `ended` has to do the same comparison.

### A live file that can no longer be read

A USB stick pulled out with its video on air is said in a toast, once per cut (`effects/unreadable-file.ts`,
2026-12-24). The projector, `mediaErrors` and «Al terminar» are left as they were: the sticky error is for a file that
will not play, and a network folder that blinks comes back by itself. Main says what it saw and never whether it is
live; the control window compares the url with what it has live (the video, the audio tracks, a deck's linked music, a
song's video background).

- **Chromium's files**: `media-read-failed` from `serveFile`, repeated once a second while the retries fail (almost four
  minutes, then the element's own `media-error`). Failures less than a minute apart are one cut.
- **The engine's**: libmpv takes the cut for the end of the file. In `media-status`, an `ended` two seconds or more
  before the duration, or a position that went back (a loop starting over), is only a suspicion: a `HEAD` of the file
  decides (a `stat` in main, 410 when it is gone), so a wrong duration, a jump or a trimmed video never says anything.
  A file renamed or moved on air is gone too, yet macOS lets the engine play on from the one it has open: a jump back is
  said only if a second later the position has not moved on.
  It is judged **before** `setMediaStatus`, which runs «Al terminar» in the same call and takes the file off the air.

- **A song's video background on the engine**: its position goes to no one, so main looks at the file itself once the
  background stands still for `ENGINE_STALL_MS` (`sayIfGone` in `engine-sessions.ts`) and sends `media-read-failed`.

Not covered: a deck's `.wma` music, and a disk that still answers a `stat` under an engine video.

## Cross-window synchronization

The control is the single source of truth; the projection window has no state of its own (see
`01-architecture.md` on the replay on `did-finish-load`). There is no Context or React state
shared between windows — they are two separate renderer processes, and the only channel is IPC.

**A media-engine frame goes up on the page's clock where the room looks** (`EngineVideo`, `paced` in the projector,
the NDI window and the stage window, whose monitors pass `OutputView`'s `pacedVideo`; 2026-11-15 audit, A32): copied
into a three-canvas queue as it lands (the engine's texture goes back at once) and put up at an animation frame by
`lib/frame-pacer.ts` (one video frame per its measured share of refreshes). Drawn as it landed, the canvas beat
against the compositor and the NDI window's 30 Hz by each play's phase. The control window's monitors (the stage
panel's included) still draw on arrival.
`.claude/knowledge/engine-frames-drawn-as-they-land-beat-against-every-compositor.md` has what is
left (60 fps on a late main frame) and the alternatives measured worse.

**A control page that starts again starts over what is live** (2026-11-15 audit, A30). Main reloads a control window
whose renderer died (`windows/control-window.ts`, capped like the projector's), and the error screen offers «Recargar».
A page that started blind reached the room: its first output blanked the projector and its first sound push silenced
it, and its first actions did worse (CLEAR left the music on, NEGRO taken off put out LOGO over the video). So
`effects/live-copy.ts` sends main a copy of the stores that hold what is live (the projection store, the sounds, the
verse's chapter and cursor, the schedule with its live row, the stage's countdown and message, whether
the operator closed the projector, and `lib/counters.ts`, whose epochs must never repeat one on the air) on every
change; main keeps the last one in memory
and never reads it (`window:keepLiveCopy`), which keeps the rule above. `main.tsx` asks for it (`window:liveCopy`)
before the page is drawn, loads the settings, puts the copy back, and only then renders `App`, whose effects find
nothing changed to push: what reaches the projector is the same output as before, field for field (the E2E
`control-recovery.spec.ts` compares them). PREVIEW starts empty and its engine stops. A copy that cannot be put back
leaves the page inert with a message: no effect starts, so nothing reaches the room. The copy is dropped when the
control window closes.

Two obligations follow for anything new. **State that is live goes in the copy**: a new store, or module-level state
(a `let` counter or flag) that says what is on the air, is added to `effects/live-copy.ts` or to `lib/counters.ts`.
And **every effect starts right from restored stores**: one that only reacts to changes leaves a restored deck
un-armed (its auto-advance had to be armed at start), and one that starts from `null` takes what is playing for
something else (a deck's sounds went out again from 0:00). `control-recovery.spec.ts` compares what the projector got
before and after a reload, and measures NDI through one.

The NDI® output (`01-architecture.md`) is a copy of the projector, offscreen: `projection.html?role=ndi` mounts
`ProjectorCopy` (`components/shared/projector-copy.tsx`) instead of `ProjectionApp`, which draws the same output,
reports no `media-status`/`media-error` (the panel would see every video twice), mounts no audio track (main mutes
its window too) and follows the projector's own reports with its Chromium videos. The stage window as «Proyector»
draws the same component (and, playing videos in its other views, is a mirror too, for the same reports and frames). The projector stays the only window that reports.

## The actions layer

`lib/actions/` is where everything that crosses stores lives, and it is split along
EasyWorship's two-stage flow:

- `preview.ts` — selection and preview cursor. **It never touches `projection.store`.** A click
  in the program, on a verse or on an asset always ends up here.
- `playback.ts` — `goLive()` is the **only** path from preview to projector, shared by the
  GO LIVE button, Enter, and double-clicking a row, a tile or a verse, so the four cannot
  diverge. **What went live leaves PREVIEW** (owner, 2026-11-15): `dropSentPreview` empties it and drops
  the row's or the tile's selection, only after a commit that reached the projector or the speakers (a
  deck that won't open, a missing file or a superseded press keep it) and only if PREVIEW still holds
  what was pressed. Not `clearPreview()`, which also drops the live verse's cursor. Everything PREVIEW
  names (the row by identity, the chapter a verse indexes into) is pinned before the first `await`,
  so a click during the projector's opening is never what goes out. **A schedule row leaves the row under
  it in PREVIEW instead** (owner, 2026-11-21; `projection.previewNext`, on by default), found by id when the
  commit lands: the next Enter is the next part of the service; past the last row PREVIEW is empty. A verse
  walked out of a Bible row with ↓ carries that row (`row` on the `verse` target): sent, it takes the row's rail and
  leaves the row under it (owner, 2026-11-22). «Al terminar: siguiente» (`goLiveWithNextScheduleItem`,
  `goLiveWithNextScheduleAudio`) moves PREVIEW only when PREVIEW holds a row from the one that ended down to the one
  it sent (`followChain`): Enter sent that row again over the live one (owner, 2026-11-22). A row above where the chain
  started, or further down, stays. A deck, a song or an image already
  on air, picked again, is only uncovered (`isAlreadyLive`), as a video or a countdown already was. Also `clearLive()` (CLEAR), `advanceSlide`/`gotoSlide` and `toggleOverlay`. It orders
  things so that a deck is **ready before** `base` changes: hitting GO LIVE on a deck not read yet
  leaves the projector as it is instead of cutting to black while it is read; one that won't open
  changes nothing there and says why in a toast (`explainDeckFailure`).
- `bible.ts` — `projectVerse`/`advanceVerse` (live), `previewSearchHit` and
  `addVerseToSchedule`.

## Verses in two versions («En paralelo»)

A verse goes live dressed (`bibleOutputFor`, shared by `selectOutput` and the PREVIEW monitor) and, when the Bible
tab's «En paralelo» names another installed version (`bible.parallelVersionId`, 2026-11-09), with its `parallel` —
the same passage's text, its reference in that version's own book name and its own label — resolved in the control
window and carried in `base` like `versionLabel`. `BibleScene` then draws two equal columns filled row by row
(references, verses, references) so both verses start on the same line, at ONE size: the auto-fit measures the whole
block with every text at the same size, never a column on its own. `parallel: null` renders exactly the one column it
always did.

- **The live verse has a chapter of its own** (`live`; owner, 2026-12-22). `projectVerse` keeps the chapter it sent
  from, a program's verse reads its own as it goes live (`openLiveItemChapter`, which also takes the tab there unless a
  verse waits in PREVIEW), and ←/→, the LIVE grid and transport and the stage's «next» walk that one. Looking up the
  next passage used to replace it, and the arrows went dead on the psalm being read. It means something only while
  `base` is a verse: nothing clears it when something else goes live. Another version chosen with the tab still on the
  live chapter takes it along; with the tab elsewhere, only the tab changes.
- **The tab never waits.** `bible.store` loads the parallel version's same chapter WITH the browsed one
  (`setVersion`, `setBookAndChapter`, `refreshParallel` when the choice or the installed versions change), its book
  found by what it is (`sameBook`) and aligned by verse NUMBER (`alignByNumber`): `projectVerse` and ←/→ read it
  synchronously, and a verse that version lacks goes out alone.
- **A schedule row looks it up** (`scheduleItemParallel` → `bible:passage`, the book by the app's own abbrev,
  `canonAbbrev`): already async, so its commit re-checks the live intent and a newer GO LIVE wins. PREVIEW looks the
  row's passage up the same way, again whenever the choice changes.
- **No parallel** when none is chosen, when it is the verse's own version, or when it names a version no longer
  installed (`parallelVersionFor`); deleting that version resets the setting in main, like the default version.
- **A new choice reaches the NEXT verse**; PREVIEW shows it at once and the verse already live keeps what it went out
  with (a `ponytail:` in `setParallelVersion` names the in-place upgrade).
- **The musicians' screen shows the verse in its own version only** (`stage-output.ts`): it reads it as words
  (`stageWords`, `STAGE_BIBLE_STYLE`), and a second column would halve them.

## Songs

A song goes live RESOLVED in `base` (`{ kind: "song", song: ResolvedSong, slideIndex, detour,
lyricsHidden, enterSeq, theme, sizeCqw }`): its order expanded into slides and split to the theme's
lines per slide (`resolveSong`, `stores/song.store.ts`), its theme, and its **one size**.

- **What is projected is never nothing** (owner, 2026-11-06, `songDeckSlides`): an empty order, or one
  that names only sections that are gone, sings the sections as written — the editor's callouts say so
  from the same slides (what `preview.slides` projects, never the chips alone). A block pasted with no
  blank line is stored whole and drawn in pieces (`splitSection`/`linesPerSlide`): the theme's «lines
  per slide», or 4 by 4 past 40 lines when the theme sets none; the editor's caret ↔ slide link cuts it
  the same way. A slide of chords alone (an instrumental intro) is a slide: the projector draws the
  theme's background with no words, the stage its chords — found by position (`slideAt`), not by words.

- **The size is measured once, in the control window, and travels in the output.** `lib/song-fit.tsx`
  draws every distinct slide of its sections — not only the order's: a detour is drawn at the same
  size — off screen through the very `SongScene` the projector uses, at the
  projector's proportion — or 16:9 when the monitors are the shorter stage, so what fits the projector
  never overflows a monitor —, and bisects the largest size at which all of them fit (floor: the
  theme's minimum). Cached per (slides, theme, proportion). `SongScene` itself measures nothing: the
  projector, the monitors and every tile draw `sizeCqw` as given, so they cannot disagree and the
  letters never change size between slides. `goLiveWithSong` measures BEFORE `base` changes, under
  the live intent like a deck.
- **Moving inside the song is a cut or the theme's fade, never a new scene.** `setSongPosition` bumps
  `enterSeq`, which `selectOutput` turns into the output's `enter` (the `slide` variant's mechanism);
  T (`setLyricsHidden`) is a cut and any move shows the lyrics again.
- **Jumps** are `shared/song-jump.ts` (pure): the next time a section is sung, Shift the previous one;
  a section not ahead (or behind) is a **detour** whose last slide → leaves at the slide after the one
  it left. During a detour no slide of the order is on air.
- **Saving the live song, its theme, or a song setting re-dresses it in place** (`refreshLiveSong` →
  `setLiveSong`): re-resolved, re-measured, on the same slide of the same pass — the same time its
  section is sung, not the same position in the order — clamped to the slides it has now
  (`sameSlideIn`); `sceneEpoch` never moves.
- **Two languages at once** (2026-11-05, owner's choices: a second text, stacked, a LIVE switch). A
  slide's `translation` comes from the editor's «Traducción» text, written like the lyrics and
  paired with them by section key and slide index (`withTranslation`, in `parseDraft`; written back
  by `translationSections`, an untranslated slide before a translated one as an empty `\` line) —
  or, pasted with no header at all, block by block in order with the lyrics' slides that have words
  (`translationFor`, owner 2026-11-06). A song is RESOLVED per language (`resolveSong`'s `language`,
  `sectionsIn`): «original» drops the translation, «translation» puts it in the lines, «both»
  keeps it on each `SongDeckSlide`, cut with the theme's lines — where the lyrics are cut when it has
  as many lines, else into as many pieces, evenly (`splitSection`). So the measuring, the tiles, the jumps and the projector need nothing new:
  `SongScene` draws `translation` under the lines, inside the measured block, in
  `SongTheme.translation` (scale of the lyrics' `em`, colour, italic) — the one size fits both. The
  live `base.language` starts at «both»; the LIVE row's «Original · Ambos · Traducción»
  (`setLiveSongLanguage`) re-resolves and re-measures the song in place, same slide (`sameSlideIn`:
  each language cuts the theme's lines its own way, so never the same number), no new scene —
  each language has its own one size. PREVIEW, always in «both», maps the live slide the same way.
- **A theme's video background** (2026-11-05, `SongBackground`'s `video`, songs only) goes live as
  `base.backgroundVideo` (`songBackgroundVideo`: the url `playableAssetUrl` gives, resolved when the
  song goes live and kept, epoch and all, while the re-dressed theme names the same file) and reaches
  the projector as the output's `songVideo`, at its TOP like `slideVideo`, so BLACK/LOGO only cover
  and pause it. `OutputView` draws it under every scene layer (`SongVideoLayer`: its still, then a
  `<video loop muted>` or the engine's canvas) and the song layer turns see-through over it
  (`videoBehind`) — never inside `SongScene`, because a slide's fade is two layers and the video
  would be a new element on every slide. An incoming song over its video does not "cover", so what
  it replaces fades out instead of holding under it. Everywhere no video is mounted — PREVIEW, the
  tiles, the theme editor, the stage, a monitor with motion off — the theme's `backgroundUrl` is the
  video's still. Main plays an engine one as a third, silent video session (`songVideo`).

## The first-run welcome

`components/pages/welcome/WelcomeScreen.tsx`: a `Modal size="screen"` with the steps on a sidebar `Tabs`
(any step at any time), «Back» / «Next: …» at its foot and «Skip» on the rail. It holds **no draft**: every
control writes its settings key as it changes, and most steps ARE Settings' own groups
(`components/shared/settings-groups/`: `ScreenGroup`, `LogoGroup`, `NdiOutputGroup` with `essentials`), so
skipping keeps what was chosen and Escape does nothing.

- **Who sees it.** Main sets `welcome.pending` only when `initDatabase` finds a new profile (`isNewProfile`);
  `App` opens it after the displays load and closing it — finished or skipped — clears the key. An install
  that updates never has the key, so it is never welcomed. `--no-welcome` keeps main from setting it: the
  E2E harness always passes it, and `test.use({ welcome: true })` drops it (`welcome.spec.ts`).
- **«Primeros pasos»** (`welcome.firstStepsOpen`, `welcome.firstStepsDone`): `effects/first-steps.ts`
  subscribes to the preview, projection, program and settings stores and ticks a step the first time its
  thing happens — only while the list is open, so it always ends practised. The work screen knows nothing
  about it — but for the Songs tab, whose choice is `ResourcePanel`'s own state: opening it calls
  `markFirstStep("song")`. `FirstStepsPanel` lives inside `#root`, so a modal makes it inert like the rest.
- **The Bibles step** is Settings' «Included with Himnova Live» group (`settings-groups/bundled-bibles-group.tsx`),
  which there also lists the installed ones as «Installed»; removing a version is only in Settings.
- **Reopening it** and «Primeros pasos» live in Settings ▸ About's «Help» card, with «Online guide»
  (`system:openGuide`: the website's guide in the interface's language; the address is `SITE_URL` in
  `main/ipc/handlers/system.ts`).
- **What the steps draw** comes from the projector's own builders: the LOGO preview from `useLogoPreview`
  (`selectOutput` under LOGO), the sample verse from `bibleOutputFor` with the stored style and the
  «En paralelo» version; the «Al terminar» cards are `StageSketch`es, not outputs — a picture of a choice.

## Keyboard

`use-global-shortcuts.ts`, with the split that lets you press them without looking:

| Key | What it moves |
|---|---|
| ←/→, PageUp/PageDown | **what is live** — the slide, verse or song slide on screen, derived from `base` and not from the focused panel. PageUp/PageDown are what a presentation remote sends for back/next |
| 1–9, C, P, F, I, R (Shift) | **only with a song live:** verse N, chorus, bridge, ending, intro, pre-chorus: the next time it is sung, Shift the previous one. Digits are read by `code`, so Shift+2 is still a 2; the projector forwards `shift` and `code` too |
| T | **only with a song live:** hide or show its lyrics, the theme's background stays |
| ↑/↓ | **the preview cursor** — nothing reaches the projector; nothing at all with PREVIEW empty |
| Enter | sends the preview to the projector (`goLive()`), which empties PREVIEW; with PREVIEW empty it does nothing, BLACK/LOGO up or not (VIVO, B and L uncover) |
| Space | pauses/resumes an auto-advancing deck — the shortcut you need to stop dead a PPT that advances by itself |
| B (or «.») / L | BLACK / LOGO. «.» is a remote's blank-screen button |
| Delete/Backspace | removes the selected item (library before program, then the song chosen in its tab, while that tab is open). A program row's removal leaves the next one chosen (owner, 2026-12-22), and «Deshacer» gives back one row at a time, each offering the one removed before it |
| ⌘S / Ctrl+S | «Guardar», on the work screen as in every editor (`TopBar`) |
| ⌘Z / Ctrl+Z | presses the newest «Deshacer» on screen (`toast.undoLast`, `ToastHost`), over a modal too; in a text field it undoes the typing |
| Escape | in a text field, leaves it: the keys are the operator's again |

On the work screen they always work (owner, 2026-11-03), and that takes four things:

- **A control the mouse focused keeps no key**, whatever its role — a clicked tab, volume slider,
  seek bar, list trigger or thumbnail gives the arrows back (`isPointerFocused`, checked by
  `suppressesKey` and by each widget that handles arrows itself: `Tabs`, `MediaScrubber`, `Select`,
  `Menu`, `VirtualGrid`). Reached with Tab, a control keeps its own keys. A list closed by a mouse
  pick does not put focus back on its trigger: focus put there by code reads as the keyboard's.
- **The projector window forwards its keys.** macOS focuses it when it opens and a click on its
  screen does it on any system; main's `before-input-event` on it sends every key without
  Ctrl/⌘/Alt to the control window (`projector-key`), which runs the same `runShortcut`.
- **In a text field only the remote's keys work** (PageUp/PageDown); everything else types.
- **A key about what is live waits for the GO LIVE on its way** (`holdForGoLive`, 2026-12-29). The GO LIVE that opens the
  projector commits once its page has mounted, and a → pressed in that wait was lost, or stepped what was live from before
  the projector closed and dropped the GO LIVE. Only the last key is kept, and it goes with its GO LIVE: one that was
  replaced or never landed holds nothing. With something on the projector nothing waits: the key is about that. B and L
  never wait: they win over the GO LIVE, as CLEAR does.

Held down, only stepping repeats: B, L, Enter, Space and Delete act once per press. A modal open
suspends all of them. A remote's slideshow button (F5/Esc, alternating) does nothing on purpose.
