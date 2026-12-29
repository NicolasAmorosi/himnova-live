---
name: verify
description: "Verify a change in Himnova Live before committing: typecheck, lint and the Vitest unit suite, the same floor as CI (checks.yml). Also drives the real app through any feature and brings back pictures, with a map of every feature. Use before every commit, whenever asked to check that a change works, and whenever you need to open, see, reproduce or screenshot something in the app."
---

## Before a commit

Run from the repo root, in order; stop at the first failure.

1. `npm run typecheck`
2. `npm run lint` (type-aware ESLint, slow: several minutes; warnings don't fail it, errors do)
3. `npm test` (Vitest, `main` and `renderer` projects; no services, no Electron, a few minutes)
4. Only when the change is visible in the app (UI, IPC, a user flow): `npm run build`, then `npx playwright test tests/e2e/<affected>.spec.ts --reporter=line`. It launches the real Electron app and opens fullscreen windows on the owner's screen, so run only the affected spec, never the whole suite (`npm run test:e2e`, about 26 min) unless asked. For a launch-only check, as CI does: `E2E_NO_FIXTURES=1 npx playwright test tests/e2e/startup.spec.ts --reporter=line`.

If a step fails, fix the cause and rerun from that step, at most 3 rounds; still failing, stop and report to the owner with the output. Never weaken, skip or delete a test to get green; report a flaky test instead of silencing it.

Report the commands you ran and what each printed (pass/fail counts, lint errors and warnings). Don't report success without them.

## See it in the real app

To look at a feature, reproduce a report or bring back a picture, drive the app with one command. Don't write a script of your own: if the command cannot do it, extend the command.

```bash
npm run build          # after every change in src/: the command runs out/
npx tsx tests/e2e/support/drive.ts - <<'EOF'
await app.openChapter("Juan 3");
await control.getByText("Porque de tal manera").first().click();
await app.goLive();
await expect((await app.projector()).getByText("Juan 3:16")).toBeVisible();
await shot("verse");
EOF
```

It launches the built app on a throwaway profile (never a real one), runs the steps, takes a picture of every window open (`control`, `projector`, `stage`) at each `shot()` and at the end, prints the console's errors, says `HEALTHY` or `NOT HEALTHY` (exit 1: a step failed, something threw or a log has a crash) and leaves no process alive. The steps are Playwright, with `app` from `tests/e2e/support/app.ts`; `--help` lists what else is in scope and the options.

**Several steps, one launch per call.** There is no app left open between calls: it would hold a full-screen projector on the owner's screen while you think, and be a process to forget. A launch takes about 2 s, so run it again with one more step. Next to each picture there is a `.txt` with the names and roles on screen: write the next locator from it, not from memory.

`HEALTHY` says nothing broke, not that your steps did what you meant: end them with an `expect` on the window where the result shows, and look at the picture.

It opens windows on the owner's screen and plays sound: few runs, short ones. For something a spec already covers, run the spec. A behaviour that must stay true gets a spec; the command is for seeing.

## The map

One file per area: how to reach it, how to drive it, what it looks like when it worked, its specs and its traps. Read the area's file before driving it. Text in « » is a label of the app in Spanish, the language the command and the E2E run in.

| Area | File |
|---|---|
| PREVIEW, EN VIVO, NEGRO, LOGO | [live-and-preview](features/live-and-preview.md) |
| Shortcuts | [keyboard](features/keyboard.md) |
| Order of service, saved programs | [schedule-and-programs](features/schedule-and-programs.md) |
| Videos, images, audio, linked folders | [media-library](features/media-library.md) |
| PowerPoint, OpenDocument, PDF | [decks](features/decks.md) |
| Bible | [bible](features/bible.md) |
| Songs and their themes | [songs](features/songs.md) |
| Countdowns, clock, plates | [functions](features/functions.md) |
| Stage screen and its panel | [stage](features/stage.md) |
| Which screen does what | [screens](features/screens.md) |
| Volumes, outputs, media engine | [sound](features/sound.md) |
| NDI® | [ndi](features/ndi.md) |
| Settings, backups | [settings](features/settings.md) |
| Welcome, first steps, «Novedades» | [welcome-and-news](features/welcome-and-news.md) |
| Launch, quit, crash, update | [launch-close-recover](features/launch-close-recover.md) |

The profile starts bare: Spanish, two Bibles, four time scenes, one song theme, an empty schedule and library, the projector closed. `fixture("…")` gives the test files `tests/e2e/support/global-setup.ts` makes (`clip.mp4`, `photo.png`, `song.mp3`, `hymn.pptx`, `deck.pdf`…).

**Keep it true.** A change that moves, renames or adds a feature updates its file here in the same change. `tests/renderer/verify-map.test.ts` fails when a label is gone from the app, a spec is in no file or a link is broken; it cannot see a step that changed order, so drive what you touched.

## What counts as proof

- **On screen:** a picture you opened and looked at, after the change. An assertion that passed says the text exists, not that it is seen.
- **On the projector:** the projector's own picture. The LIVE monitor is another window. The same goes for the stage.
- **Sound and movement:** numbers read twice (`videoStates`, `audioStates`, `engineStates`, `moving`), never a picture. They say what the app plays, not what the speakers do: say so if nobody listened.
- **A bug fixed:** the same steps before and after, the first one showing the bug.
- **Nothing broke:** the command's `HEALTHY` and `alive     none`, and the affected spec.

A claim without its picture or its output is not verified. Report the steps you ran, what they printed and what you saw, and name what you did not check.
