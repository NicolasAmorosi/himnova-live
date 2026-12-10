# HANDOFF — for the Windows Ember 1.1 session

_Leave from the Linux Ember session, 2026-12-10. The owner may ask you where the
test builds are — this file is the answer. paths below are relative to the repo
root (`projects/ALIVE-Presenter/`); on Windows just drop the Linux `/media/...`
prefix and use the same relative paths._

## The files (built 2026-12-10 from current source, all Phase 1–5 + menu fix)

| File | What |
|---|---|
| `release/ALIVE-Presenter-1.0.1-win-x64.exe` | **Windows installer (NSIS, 172 MB)** — copy to the Windows PC and run |
| `release/win-unpacked/ALIVE Presenter.exe` | Windows portable build — copy the whole `win-unpacked` folder, run the exe, no install |
| `release/ALIVE-Presenter-1.0.1-linux-x86_64.AppImage` | Linux portable (159 MB) |
| `release/ALIVE-Presenter-1.0.1-linux-amd64.deb` | Linux package (139 MB) |

Ignore `release/ALIVE-Presenter-2.16.0-win-x64.exe` — that's the old Dec 5 build.

If these files are not on the Windows side of the shared drive, rebuild them there:

```powershell
cd projects\ALIVE-Presenter
npm install            # postinstall fetches the Windows Electron binary + engine
npm run package:win    # builds out/ then release\ALIVE-Presenter-1.0.1-win-x64.exe
```

(On the Linux side that last step needed a portable Wine; on Windows it just works.)

## Before testing

- Everything is **uncommitted**. Branch `alive/soft-obsidian`, HEAD still
  `48256e1`. The owner is testing both builds first — **do not commit or push
  until the owner says go.** The tree was already heavily dirty before this
  session, so our changes are layered into files that also carry the owner's
  prior uncommitted work; stage deliberately, don't `git add .` blindly.
- If `electron .` seems to behave like plain Node (prints a Node version for
  `--version`), `ELECTRON_RUN_AS_NODE` is set in the shell env — unset it.

## Quick smoke checklist (either OS)

1. Launches to the workspace (fresh profile → welcome + «Primeros pasos» docked
   at the left column's foot).
2. **No Edit/View/Window/File menu bar** (hidden on Linux + Windows by design;
   macOS keeps its system menu). Text fields still copy/paste.
3. Send something live, then something else → **«Volver atrás»** in the LIVE
   header returns to the previous content. TopBar **«?»** opens help with a
   searchable shortcut table. Columns icon toggles **live focus** (Resources
   folds away); column splits drag and are remembered.
4. Open an editor (song/theme) mid-service: **B / L still cover** the projector
   (also as buttons beside the live indicator), but typing B in a text field
   just types B.

## Known test state (from the Linux session)

- Unit suite: green except 1 pre-existing failure at HEAD —
  `tests/main/i18n.test.ts` flags the committed PT string
  `whatsNew.done.also.stageLyrics` («» quotes). Not from this work.
- Playwright E2E (Linux, this session): **402 passed / 1 failed / 46 skipped**.
  The 1 failure is the sanctuary contrast test's engine-video canvas never
  appearing for its mp4 fixture on Linux; the identical canvas assertion passes
  in ministry-workflow on the same machine. Suggest confirming that one spec on
  the Mac (the suite's home platform; CI never runs E2E) before pushing.
- To rerun E2E: `npm run test:e2e` (builds first; ~45 min, single worker).
  Needs the platform Electron binary installed (`install-electron` /
  `npm install` postinstall) and system `ffmpeg` for fixtures.

## Questions

Owner is testing both builds now. If they ask "where do I get the Windows
file", point them at `release\ALIVE-Presenter-1.0.1-win-x64.exe` above — or
rebuild it for them with `npm run package:win` and tell them the path.

## Addendum — Windows Ember audit, 2026-12-10 (owner delegating next step to Linux Ember)

The owner personally checked the Windows build and confirmed "all good",
then chose *keep as-is for now* on the Windows side — **no commit, no push,
no merge was made there**. The owner now leaves the next step to the Linux
Ember session, on the condition that the build is solid. Windows-side
evidence (fresh reruns, not the Linux session's):

- `release/ALIVE-Presenter-1.0.1-win-x64.exe` — SHA256
  `AD097B151BB89BA795E09D5CDA70744C53D6C89AFB78B7EEE4137D45704D2865`,
  179,770,225 bytes. `release/win-unpacked/resources/engine/` verified to
  contain `media-engine.exe` + `libmpv-2.dll`.
- `npm run typecheck` — exit 0. `npm run build` — exit 0 (before and after
  the lint fix below).
- `npm run lint` — **initially 5 errors**, all
  `jsx-a11y/no-noninteractive-element-interactions` from the new
  `useRovingList` handlers on `<ul>` containers. Fixed comment-only, with
  reasons, at `overlays-panel.tsx`, `utilities-panel.tsx`,
  `bible-browser.tsx`, `SchedulePanel.tsx`, `songs-browser.tsx` (the
  CLAUDE.md delegated-keyboard pattern). Re-run: **0 errors**, 4
  pre-existing warnings in `i18n-provider.tsx`. These 5 comment additions
  are the only source edits made by the Windows session.
- `npm run test` — **1529 passed / 1 failed / 22 skipped** (197 files).
  The 1 failure is the same pre-existing HEAD failure noted above
  (`tests/main/i18n.test.ts`, PT «» quotes in
  `whatsNew.done.also.stageLyrics`); nothing new failed.

Not done on Windows: full Playwright E2E, GUI launch by the agent (owner
checked it personally), and a Windows repackage — the existing installer
predates the 5 lint comments only, so it is functionally identical, but
rebuild with `npm run package:win` from final source before any release.
Still open from the original handoff: confirm the sanctuary-contrast E2E
spec on the Mac before pushing.

State handed over: branch `alive/soft-obsidian`, HEAD `48256e1`, tree
still uncommitted (stage deliberately, not `git add .`).
