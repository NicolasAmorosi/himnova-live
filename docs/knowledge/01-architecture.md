# 01 — Architecture

## What it is

WorshipApp is an Electron 44 app with **TypeScript + React 19 + Vite**, bundled with
`electron-vite` (not vite+tsc wired by hand — see "Why electron-vite" below). Three processes:

- **Main** (`src/main/`) — windows, SQLite DB, IPC, reading decks (and drawing PDF pages on request), the
  media engine, in-app updates.
- **Preload** (`src/preload/index.ts`): generic `contextBridge` bridge (`invoke`/`on` by
  channel string) that never changes when features are added, plus its two exceptions,
  `getPathForFile` and `onVideoFrame` (the media engine's frames, `preload/frame-delivery.ts`).
- **Control renderer** (`src/renderer/index.html` + `src/renderer/src/`) — the whole UI of the
  operator window: React + Zustand + Tailwind.
- **Projection renderer** (`src/renderer/projection.html` + `src/renderer/src/projection/`) —
  deliberately free of domain logic: a pure function of the last `ProjectionOutput` received.

## Why `electron-vite`

The reference scaffolding (`church-presenter`, archived) used bare Vite + `tsc --watch` +
`concurrently`, and had 3 build-chain bugs that were never fixed: `NODE_ENV` was never set
(dev always fell through to production), the renderer's `outDir` didn't match what main looked
for, and the Vite config was missing `root`. `electron-vite` fixes all three out of the box: it
detects the dev-server URL automatically (`process.env.ELECTRON_RENDERER_URL`), compiles the three
targets with their own `tsconfig`, externalizes `electron` and native modules, and restarts main
in watch mode. Full config in `electron.vite.config.ts` (repo root).

## Dev vs. packaged

`src/main/windows/control-window.ts` and `projection-window.ts` choose `loadURL` (dev, with HMR) vs.
`loadFile` (production) by looking at `app.isPackaged` + `process.env.ELECTRON_RENDERER_URL` — never
`NODE_ENV` by hand. **All** packaging-dependent paths (where the migrations, the Bible resources
and the user DB live) are resolved in a single file, `src/main/paths.ts` — don't repeat
`app.isPackaged ? ... : ...` anywhere else.

A package has its Electron fuses flipped (`build.electronFuses`, 2026-11-15 audit S13): it ignores
`ELECTRON_RUN_AS_NODE` and `NODE_OPTIONS`, loads only `app.asar` and checks it against the hash electron-builder
seals in `Info.plist` (macOS) or in the `.exe`'s `INTEGRITY` resource (Windows; Linux has no such check). A package
is never patched in place: a changed `app.asar` dies at launch (measured on macOS: `Integrity check failed for asar
archive`, exit 133), so rebuild it. The inspector fuse stays on, because Playwright drives a package through `--inspect=0`;
`startup.spec.ts` reads the fuses of the package it runs against.

**`dependencies` is only what main and the preload load at run time** (today `better-sqlite3`, `electron-updater` and
`fast-xml-parser`): electron-builder copies every production dependency, with its own, into `app.asar`, and
electron-vite leaves them unbundled in main. Everything else is a `devDependency`: what the renderer uses (Vite
bundles it), what main bundles (`drizzle-orm`, R6), what only tests and scripts use, and a file the package needs
from a dev package travels by `extraResources` (pdf.js's `.wasm`). Ten packages listed as dependencies made 67.6 MB
and 6499 of the asar's 7099 files, read by nothing (2026-11-15 audit, R13). To check: the external `from "…"` left in
`out/main` and `out/preload` after a build.

## The windows

As in the legacy version (removed from the repo on 2026-10-22; still in git history at
`90d3821`): `createControlWindow()` (1400×900, minimum 1000×700, background `#162231`) and
`createProjectionWindow(displayId?)`, which is **recreated** (not reused) on every
`projection:open` and, on the operator's own screen (one monitor, or chosen there), is a framed, movable
800×450 window centred there, without `alwaysOnTop`. With no chosen screen connected it opens on the first that
is neither the operator's nor the stage's (`shared/display-roles.ts`, `projectorDisplayFor`, shared with the
control window's `display.store`). Minimizing the control window leaves the projector and the stage on their
screens (owner, 2026-11-13); its restore only reasserts the fullscreen projector's `alwaysOnTop`, and closing it
closes them (`wireMinimizeRestoreSync` in `main/index.ts`). On macOS, where the app outlives that window, closing it
also stops PREVIEW's engine and empties `projectionState` (output, tracks, media status) before a live-engine sync:
nothing plays on with no window, and a projector opened from the next window starts from nothing (audit A20).

Because the projection window is destroyed and recreated, main keeps the last `ProjectionOutput`
sent (`src/main/services/projection-state.ts`) and replays it on `did-finish-load` — otherwise,
reopening the projection leaves it black even though the control believes it is projecting
something.

**The stage window** (2026-11-05, `main/windows/stage-window.ts`, page `stage.html` →
`StageApp`) is the stage screen, for the musicians and the preacher: `StageView`
(`components/shared/stage-view.tsx`) of the last `StageOutput`, on the screen given the «Escenario» role in
Settings ▸ Screens (`stage.displayId`, `null` = none). Unlike the projector it exists
whenever that screen is connected — `syncStageWindow()` decides, called when the control window
opens, when its setting or the projector's changes and when a screen comes or goes — but never on the
projector's screen (`chooseStageDisplay`, owner 2026-11-06): fullscreen and on top it would cover it, and
before the first GO LIVE it would be what the room sees. The roles exclude each other in Settings
(`lib/actions/screen-roles.ts`: the projector given the stage's screen leaves the stage without one, the stage
given the projector's moves the projector, each said in a toast); the operator's own screen takes both, as
movable windows. While it exists a `powerSaveBlocker` keeps the screens awake, as the projector's does, and
whether it is on screen reaches the control window as `stage-screen` (the stage panel's dot; a toast when a
screen coming or going is why). Closed by the operator (its ✕, Alt+F4) it stays closed for the session, like the
projector (owner, 2026-11-15): `syncStageWindow` places nothing until `reopenStageWindow` (`stage:reopen`, the
«Reabrir» in the panel's head and in Settings ▸ Screens' status) or the stage's screen chosen again, and
`stage-screen` carries `closed` so the panel can say so. **It plays what is live, videos included** (owner, 2026-11-14), unless Settings ▸
Screens' «Videos en el escenario» (`stage.videoMotion`) is off: then a video is its poster (`OutputView`'s
`videoStill`) and it decodes nothing. Playing, main counts it among `projectionState`'s mirrors (`syncCopy`, keyed on
the `StageOutput`'s `videoMotion`), so it gets the projector's pushes, its `media-status` and the engine's frames: its
live frame follows those reports like the LIVE monitor's copy, and as «Proyector» (the panel's view, or Settings'
«Copia del proyector» role, `stage.mirror`, which locks it there and hides the panel; owner 2026-11-13) it draws
`ProjectorCopy` (the NDI window's copy of the projector, `components/shared/projector-copy.tsx`). Turning it off takes
it out again and `showOnly` stops the frames. Its window is always muted: no audio and no media commands of its own.
It is an **unwatched** mirror (`addMirror(win, false)`): a video taken live from PREVIEW waits for the projector and
the NDI output to draw it before it sounds (`holdUntilShown`, `projectionState.getWatched()`), never for the stage,
which the room does not see. A video the closed projector paused waits the same way for the new projector alone when
it opens («Reabrir», or by itself after a crash): `syncLiveEngineIntoNewProjector` (2026-11-15, audit A19). A copy mounted mid-video (a view switched, the window reopened) starts where the
projector's last report says, not at the GO LIVE point (`startFrom` in `output-view.tsx`): a paused projector sends
no report to correct it. Whether it is the movable kind is decided with its screen: the control window dragged onto
the stage's screen (or off it) rebuilds it (`current.own`), or the fullscreen stage covered the operator's. The control window builds its picture (`lib/stage-output.ts`, pushed by
`effects/stage-sync.ts` through `stage:show`); main keeps the last one for a window that opens
later (`stage:getSnapshot`). On the operator's own screen it is a movable 800×450 window, never a
fullscreen one over the control window. Its keys are forwarded to the control window, like the
projector's. A screen that changes size (`display-metrics-changed`) gets its fullscreen windows fitted again
on Windows and Linux; macOS does it by itself.

**«Identificar»** (Settings ▸ Screens, `windows/identify-displays.ts`): a small window per screen, over
everything and never focused, shows the map's number and the screen's name for three seconds. The numbers come
from the control window, so the map and the walls cannot disagree.

## The NDI® output

Settings ▸ Streaming «Salida NDI®» (its own tab since 2026-11-25, Projection before) (`ndi.output.*`, off by default; name, 720p/1080p, 30/60) puts the projector's
picture on the network as an NDI source for OBS, vMix or Studio Monitor, **with the app's own sound** since 2026-11-10
(`ndi.output.audio`, on by default; it was video only, owner 2026-11-09, until he asked for the sound). The NDI runtime is **the user's own**, installed for free from
ndi.video and loaded at run time; nothing of NDI ships but the SDK's MIT headers (`native/ndi/include/`). The SDK
licence asks for «NDI®», the trademark line (`NDI_TRADEMARK`, `shared/types/ndi.ts`) near its first use and in «About»,
and a link to ndi.video wherever NDI is used or chosen — the app, the landing and its guide.

- **Its own offscreen window, not a capture of the projector's.** `main/ndi/ndi-output.ts` loads
  `projection.html?role=ndi` (`ProjectorCopy`) at the output's size and registers it as a **mirror** in
  `projectionState`: it gets every `display-content`, `media-command` and video `media-status` the projector gets,
  never the audio tracks, and reports nothing (`04-renderer-state.md`). The stage window as «Proyector» is the
  other mirror. The engine's videos reach it like any other window (`syncLiveEngine()`). It keeps
  working with the projector hidden, but with no projector open the videos pause as they always have, and NDI shows
  that (owner, 2026-11-09); closing the app with something live then asks first, in words of its own
  (`quitRisks`'s `ndi`, 2026-12-24). It is created after the control window's `did-finish-load` (Playwright takes the first
  window that loads as the control one) and `userFacingWindows()` skips it.
- **Windows clamps even an offscreen window to the screen** (1920×1032 under a taskbar): `frame: false`,
  `useContentSize` and `setContentSize()` after creating it is what gives the whole picture.
- **Frames travel as shared GPU textures** (`offscreen: { useSharedTexture: true }`, experimental in Electron): main
  hands each painted texture to `media-engine --ndi-send` and only passes a handle, so a slow church PC keeps its
  main thread and an NDI crash takes down nothing else. The engine reads the pixels, queues them (up to 3) and sends
  every one, in order, at a steady rate (BGRX) — the last one again while the page is still — and answers `done`;
  main holds one texture in flight and drops the paints of that moment. Sending only the latest lost 0–27 % of a
  video's frames to the beat between Chromium's clock and the SDK's (see `.claude/knowledge`). How
  a texture crosses (`handles.node` exists on macOS and Linux only):

  | System | How it reaches the engine | How the engine reads it |
  |---|---|---|
  | Windows | its NT handle over stdin; the engine duplicates it out of main (`--parent`) | `OpenSharedResource1` → staging copy → `Map` (retried on another adapter) |
  | macOS | the IOSurface's mach port, to a launchd name the engine checked in (`machSendSurface`) — an IOSurface ID means nothing in another process | `IOSurfaceLock` |
  | Linux | the dmabuf fds over a `SOCK_SEQPACKET` socket (`sendFds`) | `mmap` between `DMA_BUF_IOCTL_SYNC` — an EGL import read zeros |

- **With no receivers, a frame at most every 500 ms**, encoded once: the SDK hands its last frame to every new
  receiver, and OBS reconnects on scene changes. A first receiver, or a paint dropped at the end of a fade, gets a
  fresh frame through `stopPainting(); startPainting()` (`invalidate()` paints no texture; painting left stopped
  freezes the page's clock).
- **Supervised like the media engine:** a crash restarts it after 2 s (`ndi-exit`); exit codes 2–4 (bad arguments,
  no runtime, NDI refused) wait for the user. A settings change rebuilds the page only for its size or frame rate;
  a new name, the sound or its delay restart the sender alone (receivers lose the source a moment), and the delay
  slider saves on release, not on each step (audit A22). Settings reads `ndi:getStatus` and listens to `ndi-status`:
  «Enviando · N», «Falta el runtime» with the download link, or the error code.
- **The OS gates the first network use, and only a packaged app shows how.** macOS asks for Local Network in the
  app's name (the engine is a child), with the `NSLocalNetworkUsageDescription` of `mac.extendInfo`; until it is
  answered, or once denied, receivers see the source with no picture and the sender can't tell; switched back on in
  System Settings › Privacy & Security › Local Network, the picture returns with no restart (measured 2026-11-09). A dev run
  from Terminal inherits Terminal's permission. Windows' firewall asks for `media-engine.exe`, named «Himnova Live
  media engine» by its version resource (`native/engine/media-engine.rc`); without «Allow» nobody can connect.
  Settings says each one beside the switch; the installer creates no firewall rule (per-user, no admin).
- **The sound is captured from the OS, inside the sender** (`native/engine/ndi-audio.h`): libmpv lends no audio, so
  the app's process tree is captured — Windows 10 2004+ WASAPI process loopback of main (no prompt), macOS 14.2+ a
  Core Audio process tap of main and its children, following new ones (asks once for «System Audio Recording»:
  `NSAudioCaptureUsageDescription`; earlier macOS is video only, and Settings says why), Linux the default output's
  monitor (the whole computer). Since engine-8 the capture follows the LIVE output main names (`setNdiAudioRoute`:
  `--audio-device`/`--preview-apart` at launch, the same as stdin lines after the sender's `hello`, never a restart),
  so PREVIEW on headphones stays out of NDI: macOS taps that device (a plain mixdown hears the processes on every
  device), Linux reads its sink's monitor, and Windows, which has no per-device process loopback, takes that output's
  endpoint loopback only while PREVIEW plays apart, other apps sounding there included, and at that output's Windows
  volume (owner's D6). A capture that stops on its own (its device unplugged, the audio service restarted) is said off
  and tried again every 2 s, and main sending the same route restarts it at once. Picture and sound are stamped on one clock — the picture when painted, the sound
  when played — and the sound leaves `ndi.output.audioDelayMs` late (0 by default, «Sincronía del sonido» in
  Settings, −200…+400). The engine holds a video's own sound 65 ms (40 on Windows, `audio-delay`): +2 ms in the Mac's room, +3…+29 ms
  over NDI. Settings shows the sound's peak level once a second: a refused macOS permission sends silence.
- **A Chromium video plays twice** — the projector's, whose sound the room hears and NDI captures, and the NDI
  window's, whose picture NDI sends — and each starts when its own pipeline is ready: 3 starts in 5 the sound came
  −10…+23 ms after its picture over NDI, the other two +227 / +311 ms, fixed for the whole play. Main forwards the
  projector's `media-status` to the NDI window and its copy follows it (`lib/follow-projector.ts`: within 12 ms as
  is, past it ±10 % speed at most — a copy ahead repeats frames, never skips one —, past a second a seek). Measured
  after: −11…+18 ms in every start. An engine video needs none of it: one decoder sends both windows its frames.
- **Engine frames go up on the page's clock** in the projector, the NDI window and the stage window (`FramePacer`,
  `04-renderer-state.md`): drawn as they landed, the NDI window lost 8–37 % of an engine video by phase.
- **Testing:** `LUMINA_NDI_LIB=<path to libndi>` points at a runtime that isn't installed;
  `tests/e2e/ndi-output.spec.ts` runs with and without one, and `tests/e2e/ndi-receiver.spec.ts` asks a real
  receiver (`native/ndi-probe`, built with `native/build.sh ndi-probe <target>`) for every frame of a barcode video
  and for the sound's sync with a flash+beep file; it skips without a runtime and fails without the probe. Its source
  has a name of its own each run: a finder still lists a killed sender's source for hours, another computer's
  included, and the first one found gave 0 frames.

Findings behind this:
[`an-offscreen-shared-texture-window-paints-a-texture-only-for-a-real-frame.md`](../../.claude/knowledge/an-offscreen-shared-texture-window-paints-a-texture-only-for-a-real-frame.md),
[`offscreen-textures-cross-to-another-process-differently-on-each-os.md`](../../.claude/knowledge/offscreen-textures-cross-to-another-process-differently-on-each-os.md),
[`the-first-network-use-is-gated-by-the-os-and-dev-runs-hide-it.md`](../../.claude/knowledge/the-first-network-use-is-gated-by-the-os-and-dev-runs-hide-it.md),
[`the-ndi-sdk-hands-its-last-frame-to-every-new-receiver.md`](../../.claude/knowledge/the-ndi-sdk-hands-its-last-frame-to-every-new-receiver.md).

## In-app updates

Main owns them (`src/main/updates/`): the control window asks for the state (`updates:getStatus`)
and listens to `update-status`. Nothing about updating reaches the projector, and the only thing
that starts without the operator asking is one check, 10 s after launch.

- **The feed is the GitHub release marked Latest**, the same one the landing's buttons resolve.
  electron-builder writes `app-update.yml` (`provider: github`) from `repository`; there is no
  `publish` block. `allowPrerelease` is set to `false` on purpose: electron-updater turns it on for
  any `-beta` version, and then the provider looks for a `beta.yml` that no release carries. That's
  why a beta is published as Latest and never as a prerelease.
- **A release has to carry `latest.yml`, `latest-mac.yml` and `latest-linux.yml`**, plus the
  `.blockmap` files for Windows' differential download. The `package:*` scripts write them to
  `release/` and don't publish anything. A release without them gives every install a 404 that only
  reaches `main.log`: nothing breaks, and nobody updates.
- **State.** `UpdateStatus` (`shared/types/updates.ts`) is a discriminated union. `unsupported` is a
  build that can't update itself: `npm run dev`, an AppImage started without `APPIMAGE`, a snap.
  Errors travel as a stable `UpdateErrorCode`, and the renderer words them. A failed launch check
  goes to `main.log` only; whatever the operator asked for says how it failed. The pure half (error
  → code, the installer each platform uses, whether to check at launch) lives in
  `update-status.ts`, which has unit tests.
- **When.** The launch check runs if `updates.autoCheck` is on and `--no-update-check` isn't on the
  command line (the E2E suite passes it). Downloading (~200 MB) waits for «Download», so it never
  competes with a livestream. Installing waits for «Restart and update» or «When the app closes».
  The launch toast (`effects/update-announcement.ts`) shows once per version
  (`updates.announcedVersion`), and its «View» opens Settings ▸ About.

| | Download | «Restart and update» | «When the app closes» |
|---|---|---|---|
| Windows (NSIS) | electron-updater, sha512 | silent install, reopens; UAC if installed for all users | silent install, doesn't reopen |
| macOS (ad-hoc) | `mac-dmg.ts`: `net.fetch`, sha512 against `latest-mac.yml` | opens the `.dmg` and quits; the operator drags it over the app | opens the `.dmg` on the way out |
| Linux AppImage / `.deb` | electron-updater, sha512 | replaces the file, reopens once this process is gone (`relaunchOnQuit`, never electron-updater's own spawn) / `pkexec dpkg -i`, reopens | the same, on the way out |

- **macOS doesn't go through `MacUpdater`.** Squirrel.Mac rejects every new build of an ad-hoc
  signed app: see
  [`squirrel-mac-rejects-every-update-of-an-ad-hoc-signed-app.md`](../../.claude/knowledge/squirrel-mac-rejects-every-update-of-an-ad-hoc-signed-app.md).
  With a Developer ID, add the `zip` target and use `MacUpdater`; the macOS row becomes the
  Windows one and the interface doesn't change.
- **The question comes before the installer starts, never after.** «Restart and update» asks
  `quitRisks()` (`effects/draft-autosave.ts`), the same answer the close guard gets. Only with the
  OK does `installUpdate("now")` start the installer, and only once it's running does it call
  `releaseForUpdate()` and `app.quit()`. Once started, the Windows installer kills the app within
  ~1.3 s whatever the operator answers: see
  [`the-update-installer-kills-the-app-so-the-question-goes-before-it.md`](../../.claude/knowledge/the-update-installer-kills-the-app-so-the-question-goes-before-it.md).
- **«When the app closes» is not `autoInstallOnAppQuit`**, which stays `false`. With it on, any
  quit after a download would install in silence, and electron-updater only arms it when the
  download finishes anyway: see
  [`electron-updater-arms-install-on-quit-only-when-the-download-finishes.md`](../../.claude/knowledge/electron-updater-arms-install-on-quit-only-when-the-download-finishes.md).
  `updater.ts` registers its own `app.once("quit")` instead. It fires only after the close guard has
  let the quit through, so a «Cancel» installs nothing, and it does its work synchronously.
- **electron-updater is imported by default** (`import electronUpdater from "electron-updater"`).
  The named import passes `typecheck` and kills the app at launch: see
  [`a-named-import-from-a-commonjs-dependency-passes-typecheck-and-dies-at-launch.md`](../../.claude/knowledge/a-named-import-from-a-commonjs-dependency-passes-typecheck-and-dies-at-launch.md).
- **Testing.** `WORSHIP_UPDATE_FEED_URL` swaps the feed for a `generic` one and lets an unpackaged
  build update (`forceDevUpdateConfig`). It's honoured only on loopback (`loopbackFeedUrl`), so it
  can never point a real install at another host. `tests/e2e/updates.spec.ts` serves a fake
  `latest-mac.yml` and `.dmg` through it, and puts a fake `open` first on the app's `PATH`, so the
  macOS install path runs for real. The NSIS, AppImage and `.deb` installs are only tested by hand.

## Window security

`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, **`webSecurity: true`** (unlike
common Electron shortcuts, it is not disabled here — see `02-ipc-contract.md` and the `worship://`
protocol for how local files are served without needing it). CSP declared in both HTML files.
