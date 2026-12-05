import type { AssetKind } from "../constants";
import { ASSET_KINDS } from "../constants";
import { isBibleStyle, normalizeBibleStyle } from "../bible-style-validators";
import { isWhatsNewKey } from "../whats-new";
import { DEFAULT_BIBLE_STYLE, type BibleStyle } from "./bible-style";
import { MEDIA_SORT_ORDERS, type MediaSortOrder } from "./media";
import { SONG_SORT_ORDERS, type SongSortOrder } from "./song";
import { TRANSITION_MAX_DURATION_MS, TRANSITION_STYLES, type TransitionStyle } from "./transition";
import {
  AUDIO_END_ACTIONS,
  LOGO_NAME_MAX_LENGTH,
  VIDEO_END_ACTIONS,
  type AudioEndAction,
  type LogoScene,
  type VideoEndAction,
} from "./projection";
import type { SceneBackground } from "./scene-style";
import {
  STAGE_ALERT_OPTIONS_MS,
  STAGE_CLOCK_FORMATS,
  STAGE_LAYOUT_CHOICES,
  STAGE_MESSAGE_MAX_LENGTH,
  STAGE_PHRASES_MAX,
  STAGE_TEXT_SIZES,
  STAGE_WARN_OPTIONS_MS,
  normalizeStagePhrases,
  type StageClockFormat,
  type StageLayoutChoice,
  type StageTextSize,
} from "./stage";
import { isRecord, isSceneBackground } from "../style-validators";
import { isAudioOutputChoice, type AudioOutputChoice } from "./audio";
import { LOGO_URL } from "../urls";
import { PROJECTOR_FIT_MAX_SCREENS, PROJECTOR_FIT_MIN } from "./display";
import {
  NDI_AUDIO_DELAY_DEFAULT_MS,
  NDI_AUDIO_DELAY_MAX_MS,
  NDI_AUDIO_DELAY_MIN_MS,
  NDI_FRAME_RATES,
  NDI_NAME_MAX_LENGTH,
  NDI_RESOLUTIONS,
  type NdiFrameRate,
  type NdiResolution,
} from "./ndi";

/** How a Functions list (time scenes, plates) is ordered: «own» is the order
 *  the operator gave it in its editor; the rest like Media's (owner,
 *  2026-11-05: «el botón de ordenar como en las otras páginas»). */
export const NAMED_SORT_ORDERS = ["own", "name-asc", "name-desc", "date-desc", "date-asc"] as const;
export type NamedSortOrder = (typeof NAMED_SORT_ORDERS)[number];

/** «Primeros pasos», in the order the checklist lists them: what a first service needs, learnt by doing it. */
export const FIRST_STEP_IDS = ["preview", "live", "cover", "schedule", "song", "save"] as const;
export type FirstStepId = (typeof FIRST_STEP_IDS)[number];

export const THEMES = ["dark", "light"] as const;
export type Theme = (typeof THEMES)[number];

export const LOCALES = ["es", "en", "it", "pt"] as const;
export type Locale = (typeof LOCALES)[number];

export const TEXT_CONTRAST_MODES = ["original", "auto", "invert"] as const;
export type TextContrastMode = (typeof TEXT_CONTRAST_MODES)[number];

/** What LOGO shows: the logo image, or the church's name over a background
 *  (owner, 2026-11-05: «Imagen | Nombre sobre fondo»). */
export const LOGO_MODES = ["image", "name"] as const;
export type LogoMode = (typeof LOGO_MODES)[number];

/** The LOGO an install shows: the one the operator chose, else — never chosen,
 *  every install before the choice existed — the image when there is one, as
 *  LOGO always did. */
export const logoModeOf = (mode: LogoMode | null, path: string | null): LogoMode => mode ?? (path ? "image" : "name");

/** The faces a slide can fall back to when it names one this machine lacks:
 *  the open ones Himnova ships (`assets/fonts/slides/`), so the choice looks
 *  the same on every machine a program is opened on. */
export const SLIDE_FALLBACK_FONTS = [
  "Carlito",
  "Caladea",
  "Liberation Sans",
  "Liberation Serif",
  "Liberation Mono",
  "Open Sans",
  "Montserrat",
  "Source Sans Pro",
] as const;
export type SlideFallbackFont = (typeof SLIDE_FALLBACK_FONTS)[number];

/** A chosen screen as the OS described it the last time it was connected: its name, where it sat, and whether no other
 *  screen then had its name. Windows can give every screen a new id after a restart, and this is how its role finds it
 *  again (`recognizeDisplay`). */
export type DisplayPrint = { label: string; x: number; y: number; width: number; height: number; unique: boolean };

/** The schedule's row on air (`programs.liveRow`): its place, and the row itself as JSON. */
export type LiveRowMark = { position: number; row: string };

export type SettingsMap = {
  "logo.path": string | null;
  /** Which of the two LOGO shows; `null` until the operator picks — see
   *  `logoModeOf`. */
  "logo.mode": LogoMode | null;
  /** The church's name, on LOGO in «name» mode. */
  "logo.name": string | null;
  /** What LOGO is drawn over in «name» mode. Black, as LOGO always was, until
   *  the starter look dresses it. */
  "logo.background": SceneBackground;
  /** Where the file picker opens for each kind of asset. `null` means "the
   *  operating system's own folder for this kind" (`systemMediaFolder` in
   *  `main/paths.ts`), which is resolved fresh on every pick: it is looked up
   *  through the OS API, so it follows a moved home directory and is spelled
   *  in whatever language the machine is installed in. Storing the resolved
   *  path instead would freeze both. A non-null value is an explicit override
   *  the operator chose in Settings. */
  "files.defaultFolders": Record<AssetKind, string | null>;
  /** The folder the schedule's own «+» last added from, where it opens next time (owner, 2026-11-24): the operator
   *  adds a service's files from the same folder week after week. `null` until the first pick; written by main. */
  "files.scheduleFolder": string | null;
  "projection.displayId": number | null;
  /** Kept by main for `projection.displayId` while that screen is connected (`reconcileDisplayRoles`). */
  "projection.displayPrint": DisplayPrint | null;
  /** The musicians' screen (`main/windows/stage-window.ts`): what is live, what
   *  comes next and the time. `null`, the default, is no stage display. */
  "stage.displayId": number | null;
  /** Kept by main for `stage.displayId`, as `projection.displayPrint`. */
  "stage.displayPrint": DisplayPrint | null;
  /** The stage panel (work screen, foot of the left column): the view the operator picked, «auto» by default. */
  "stage.layout": StageLayoutChoice;
  /** Settings ▸ Screens' «Copia del proyector»: the stage's screen copies the projector, always, and the work screen
   *  shows no stage panel (owner, 2026-11-13). */
  "stage.mirror": boolean;
  /** Settings ▸ Screens ▸ Stage: the size of the time, countdown and message on the stage. */
  "stage.textSize": StageTextSize;
  "stage.clockFormat": StageClockFormat;
  /** A live song's chords over its words on the stage (since 2.6.0, the only place they show). */
  "stage.chords": boolean;
  /** The stage plays what is live, videos included (owner, 2026-11-14: a church with a stage screen has the machine
   *  for one more copy); off, it shows a video as its poster and decodes nothing. */
  "stage.videoMotion": boolean;
  /** The countdown turns amber, then red, with this much left (scaled down for short counts: `stageThresholds`). */
  "stage.warnMs": number;
  "stage.alertMs": number;
  /** The panel's ready phrases; `null` is the language's own (`stage.defaultPhrases`), so they follow it. */
  "stage.phrases": string[] | null;
  "ui.theme": Theme;
  "ui.locale": Locale;
  /** Quick operator text treatment for native app overlays (never slides,
   *  PDFs, embedded slide text or video pixels). */
  "text.contrast": TextContrastMode;
  "text.previewContrast": TextContrastMode;
  /** The last «Novedades» this profile was shown (`shared/whats-new.ts`), `null` for none yet. A new profile is
   *  stamped with the latest at its first launch (it gets the welcome instead); closing «Novedades» or the welcome
   *  stamps it too. */
  "ui.whatsNewSeen": string | null;
  "media.volume": number;
  /** The audio strips beside PREVIEW and LIVE: meter, fader, mute and output (owner, 2026-11-15, D1). On, the volume
   *  of each media row hides (D2); off, the rows have it back and the LIVE master counts as 100 % (D3). */
  "audio.strips": boolean;
  /** The LIVE strip's fader, 0..1: a master that multiplies the level of everything that sounds live (`busVolume`),
   *  remembered across launches. Never 0 on read: the LIVE mute is `audio.live.muted`, not this. PREVIEW's fader is `preview.store`'s own volume, 0 with every new item. */
  "audio.live.volume": number;
  /** The LIVE strip's mute, remembered: an app left silent opens silent (owner, 2026-11-17). Turning the strips off
   *  clears it, since the master then counts as 100 %. */
  "audio.live.muted": boolean;
  /** Where each bus sounds, `null` for the system's default output. They apply with the strips off too (D3). */
  "audio.output.live": AudioOutputChoice | null;
  "audio.output.preview": AudioOutputChoice | null;
  /** How the projector moves between scenes — see `TransitionStyle`. */
  "projection.transition.style": TransitionStyle;
  /** Ignored when the style is "none". */
  "projection.transition.durationMs": number;
  /** What the projector does when a video reaches its end on its own (owner,
   *  2026-11-05): the logo (black without one), BLACK, start over, stay on its
   *  last frame, or the schedule's next item. */
  "projection.videoEnd": VideoEndAction;
  /** The same five choices for a deck (owner, 2026-11-09), applied when an
   *  auto-advancing one finishes on its own AND when the operator steps past
   *  its last slide: «loop» goes back to the first slide, «hold» stays on the
   *  last one (the extra step does nothing). */
  "projection.deckEnd": VideoEndAction;
  /** The same for a song (owner, 2026-11-09). A song never advances on its
   *  own, so only the step past its last slide ends it. */
  "projection.songEnd": VideoEndAction;
  /** A standalone audio sent live, when it plays to its end (owner,
   *  2026-11-09): it stops (and leaves the LIVE panel, as before), starts
   *  over, or the schedule row right after the one it was sent from plays —
   *  only when that row (past plates) is an audio too, at the ended one's
   *  level. A deck's own music follows its deck. */
  "projection.audioEnd": AudioEndAction;
  /** A schedule row that went live leaves the row under it in PREVIEW, instead of an empty PREVIEW (owner,
   *  2026-11-21). The last row, or anything not sent from the schedule, still leaves PREVIEW empty. */
  "projection.previewNext": boolean;
  /** How big the projector draws the picture, in percent, per screen (`projectorFitKey`): a projector or TV that
   *  overscans a 1920x1080 signal cuts ~5 % off every edge, and a smaller, centred picture brings them back (owner,
   *  2026-11-21). A screen with no entry draws at 100. Only the projector window: the monitors, NDI and stage never. */
  "projection.fit": Record<string, number>;
  /** Whether the LIVE monitor plays its own moving copy of a live video (the
   *  full-screen one and a slide's). Off, it shows the video's thumbnail and
   *  the control window decodes nothing — the projector is never affected. */
  "monitors.liveVideoMotion": boolean;
  /** The face a `.pptx` drawn from its model falls back to when it names one
   *  this machine lacks (after its metric twins); `null` is the operating
   *  system's own sans-serif. One for every face, serif or not (owner,
   *  2026-10-28). */
  "slides.fallbackFont": SlideFallbackFont | null;
  /** Whether a deck moving from one slide to the next plays the file's own transition (owner, 2026-11-25). Off, the
   *  slide cuts in at the moment its transition would have started, and the deck's timing stays the same: only how
   *  it is drawn changes. A deck's entry and a song's slides keep their own transitions. */
  "slides.transitions": boolean;
  /** Folders the operator has linked per asset kind, so a resource tab can
   *  offer "this folder's files" as an alternative to the added-to-library
   *  list. Files inside are registered like any other asset (so preview/
   *  live/drag all work the same) but never marked `inLibrary`. */
  "library.linkedFolders": Record<AssetKind, string[]>;
  /** Which source view (`"recent"` or one of that kind's linked folder
   *  paths) a resource tab was last left on, restored on next launch. */
  "library.activeView": Record<AssetKind, string>;
  /** How each resource tab's grid is ordered. Per kind rather than global:
   *  a folder of hymn decks is browsed by name, a folder of sermon videos by
   *  date, and the operator should not have to re-pick on every switch. */
  "library.sort": Record<AssetKind, MediaSortOrder>;
  /** Whether this database has ever been given the four built-in time scenes
   *  (`defaultUtilityScenes`). A flag and not a row count, deliberately:
   *  re-seeding whenever `utility_scenes` happens to be empty would mean an
   *  operator can never be rid of a scene they deleted — the four would come
   *  back on the next launch. Seeding once is what makes "delete" mean
   *  delete. */
  "utility.seeded": boolean;
  /** Whether this database has ever been given its default song theme —
   *  `utility.seeded`'s rule: seeded once, so a deleted theme stays deleted. */
  "songs.seeded": boolean;
  /** Which version of the starter look this database has been given
   *  (`seedStarterLook`): 0 = none. A version, not a flag, so a later look
   *  can be offered once more without re-adding the first. */
  "look.seeded": number;
  /** The theme a song without one of its own is drawn with. `null` = the
   *  first theme. Reset to `null` by deleting the theme it names. */
  "songs.defaultThemeId": number | null;
  /** The church's CCLI licence number, for the copyright footer. */
  "songs.ccliLicense": string | null;
  /** The Songs tab's order, linked folders and open view («library» or one of
   *  the folders), kept like Media's `library.sort`, `library.linkedFolders`
   *  and `library.activeView`. A view whose folder was unlinked reads as the
   *  library. */
  "songs.sort": SongSortOrder;
  /** The Functions tab's lists, each ordered on its own. */
  "functions.scenesSort": NamedSortOrder;
  "functions.platesSort": NamedSortOrder;
  "songs.linkedFolders": string[];
  "songs.activeView": string;
  /** How a scripture verse is drawn on the projector — see `BibleStyle`.
   *  A JSON column in all but name, so it is the one settings key with a
   *  normalizer as well as a validator (`SETTINGS_NORMALIZERS`). */
  "bible.style": BibleStyle;
  /** Which version the Bible tab opens on. `null` means "whichever comes
   *  first", which is what the app did before this key existed — an insertion
   *  order nobody chose. Reset to `null` when the version it names is
   *  deleted, by the delete itself: a dangling id would silently fall back
   *  and look like the setting was never saved. */
  "bible.defaultVersionId": number | null;
  /** The version every verse also goes out in, side by side (the Bible tab's
   *  «En paralelo»). `null` is none, and so is the verse's own version. Reset
   *  to `null` by the delete of the version it names, like the default. */
  "bible.parallelVersionId": number | null;
  /** Whether this database has ever been offered the bundled RV1909.
   *
   *  Exists for exactly the reason `utility.seeded` does, with one extra
   *  wrinkle. `seedBuiltinBibles()` runs on every launch, so without a flag a
   *  deleted RV1909 would reappear at the next one and «delete» would not
   *  mean delete. But the flag must NOT disable seeding outright: the seed is
   *  also the upgrade path — it re-imports when `resources/bibles/rv1909.json`
   *  changes hash, which is how a corrected bundle reaches an existing
   *  install. So the flag is only consulted when the version row is GONE (see
   *  `seedBuiltinBibles`), which is the only case that means the operator
   *  deleted it on purpose. A new profile sets it whatever its language: one
   *  that started in English was offered the RV1909 among the bundled
   *  versions, and does not get it on its second launch. */
  "bible.builtinSeeded": boolean;
  /** Each installed bundled version's file as the last launch found it already seeded: the app's version, its size
   *  and its mtime, with the hash its row was seeded from. A launch that finds the same stamp skips hashing that
   *  file (~4 MB each); any change hashes it again, and only a new hash re-seeds (2026-11-15 audit, R18). Main's
   *  own, like `bible.builtinSeeded`. */
  "bible.bundledStamps": Record<string, string>;
  /** Whether the app looks for a new version on its own, once per launch. Off,
   *  it never connects anywhere unless the operator presses «Check now». */
  "updates.autoCheck": boolean;
  /** The last version the launch toast announced, so each one is announced
   *  once and not every morning until it is installed. */
  "updates.announcedVersion": string | null;
  /** The saved program open in the schedule, written by the control window
   *  whenever that changes (`App`). A relaunch with no draft — the program was
   *  open unedited, so there was nothing to mirror — opens it again (owner,
   *  2026-11-06: a restart mid-service left the schedule empty). `null`: a
   *  new, unsaved schedule. Not main's own current program: «programs:save»
   *  adopts a new program the list's «+» only creates. */
  "programs.openId": number | null;
  /** The schedule's row on air, kept by the control window as it changes (`startOpenProgramMemory`) and cleared by
   *  main when the control window closes cleanly (`forgetLiveRow`). Still there at launch means the app did not
   *  close: a crash, a killed process, a power cut, a hung window closed by the grace. Then `App` puts that row in PREVIEW, never on air (owner,
   *  2026-11-23, DU-6). `row` is the row as a save sends it (`toUpsertItems`), what tells it apart if the order moved. */
  "programs.liveRow": LiveRowMark | null;
  /** The projector's picture as an NDI® source (`types/ndi.ts`), from launch on while true. */
  "ndi.output.enabled": boolean;
  /** What receivers list it as: «COMPUTER (name)». */
  "ndi.output.name": string;
  "ndi.output.resolution": NdiResolution;
  "ndi.output.fps": NdiFrameRate;
  /** The app's own sound goes with the picture (`native/engine/ndi-audio.h`). */
  "ndi.output.audio": boolean;
  /** How long the sound is held to meet its picture, in ms: the picture waits in the sender's queue, the sound
   *  does not (measured per system; adjustable, a real computer is never the one measured). */
  "ndi.output.audioDelayMs": number;
  /** The welcome screen opens at the next launch (`WelcomeScreen`). Only a NEW profile is given `true`
   *  (`initDatabase`), so an install that updates never sees it on its own; closing it — finished or
   *  skipped — clears it. Reopened by hand from Settings ▸ About. */
  "welcome.pending": boolean;
  /** «Primeros pasos», the checklist over the work screen that ticks itself as the operator does each
   *  thing (`effects/first-steps.ts`). */
  "welcome.firstStepsOpen": boolean;
  /** Which of its steps are done. */
  "welcome.firstStepsDone": FirstStepId[];
};

export const DEFAULT_SETTINGS: SettingsMap = {
  "logo.path": null,
  "logo.mode": null,
  "logo.name": null,
  "logo.background": { kind: "solid", color: "#000000" },
  "files.defaultFolders": { video: null, image: null, audio: null, ppt: null },
  "files.scheduleFolder": null,
  "projection.displayId": null,
  "projection.displayPrint": null,
  "stage.displayId": null,
  "stage.displayPrint": null,
  "stage.layout": "auto",
  "stage.mirror": false,
  "stage.textSize": "normal",
  "stage.clockFormat": "auto",
  "stage.chords": true,
  "stage.videoMotion": true,
  "stage.warnMs": 5 * 60_000,
  "stage.alertMs": 60_000,
  "stage.phrases": null,
  "ui.theme": "dark",
  "ui.locale": "es",
  "text.contrast": "original",
  "text.previewContrast": "original",
  "ui.whatsNewSeen": null,
  // Full. Anything sent live is meant to be heard, and a level the operator
  // never set is a level nobody can explain from the booth — halfway up just
  // looks like the file is quiet. Balancing down is one drag away, per track,
  // in the Live panel.
  "media.volume": 1,
  "audio.strips": true,
  "audio.live.volume": 1,
  "audio.live.muted": false,
  "audio.output.live": null,
  "audio.output.preview": null,
  "projection.transition.style": "crossfade",
  "projection.videoEnd": "logo",
  "projection.deckEnd": "logo",
  "projection.songEnd": "logo",
  "projection.audioEnd": "stop",
  "projection.previewNext": true,
  "projection.fit": {},
  "projection.transition.durationMs": 300,
  "slides.fallbackFont": null,
  "slides.transitions": true,
  "monitors.liveVideoMotion": true,
  "library.linkedFolders": { video: [], image: [], audio: [], ppt: [] },
  "library.activeView": { video: "recent", image: "recent", audio: "recent", ppt: "recent" },
  "library.sort": { video: "name-asc", image: "name-asc", audio: "name-asc", ppt: "name-asc" },
  "utility.seeded": false,
  "songs.seeded": false,
  "look.seeded": 0,
  "songs.defaultThemeId": null,
  "songs.ccliLicense": null,
  "songs.sort": "title-asc",
  "functions.scenesSort": "own",
  "functions.platesSort": "own",
  "songs.linkedFolders": [],
  "songs.activeView": "library",
  "bible.style": DEFAULT_BIBLE_STYLE,
  "bible.defaultVersionId": null,
  "bible.parallelVersionId": null,
  "bible.builtinSeeded": false,
  "bible.bundledStamps": {},
  "updates.autoCheck": true,
  "updates.announcedVersion": null,
  "programs.openId": null,
  "programs.liveRow": null,
  "ndi.output.enabled": false,
  "ndi.output.name": "ALIVE Presenter",
  "ndi.output.resolution": "1080p",
  "ndi.output.fps": 30,
  "ndi.output.audio": true,
  "ndi.output.audioDelayMs": NDI_AUDIO_DELAY_DEFAULT_MS,
  "welcome.pending": false,
  "welcome.firstStepsOpen": false,
  "welcome.firstStepsDone": [],
};

/** What LOGO draws, from its settings: the image in «image» mode — its path is
 *  the cache-buster, `worship://logo` being one host for every logo —, the
 *  name over its background in «name» mode, and nothing of the other mode in
 *  either. One function for the projector (`App`) and the Settings preview, so
 *  the two cannot disagree. «image» with no image chosen is a bare black LOGO. */
export function logoLook(
  settings: Pick<SettingsMap, "logo.path" | "logo.mode" | "logo.name" | "logo.background">,
): { url: string | null; scene: LogoScene } {
  const path = settings["logo.path"];
  if (logoModeOf(settings["logo.mode"], path) === "name") {
    return { url: null, scene: { name: settings["logo.name"], background: settings["logo.background"] } };
  }
  return {
    url: path ? `${LOGO_URL}?p=${encodeURIComponent(path)}` : null,
    scene: { name: null, background: DEFAULT_SETTINGS["logo.background"] },
  };
}

/* -------------------------------------------------------------------------
 * Runtime validation
 *
 * `SettingsMap` is erased at build time, and `registerHandlers` casts the IPC
 * request from `unknown` to the declared type without checking anything. The
 * renderer is another process: a stale bundle after a partial update, or a
 * `Record` built wrong, writes a durable row no migration will ever clean up.
 * `"ui.theme": "purple"` persists, is read at startup, lands in
 * `document.documentElement.dataset.theme` and leaves the app with NO theme
 * applied until someone edits the database by hand.
 *
 * One predicate per key, next to the defaults so a new setting cannot be added
 * without one — `Record<keyof SettingsMap, ...>` makes a missing entry a
 * compile error. No new dependency: the key list already exists right above.
 * ---------------------------------------------------------------------- */

const isString = (v: unknown): boolean => typeof v === "string";
const isBoolean = (v: unknown): boolean => typeof v === "boolean";
const isNullOr =
  (inner: (v: unknown) => boolean) =>
  (v: unknown): boolean =>
    v === null || inner(v);
const isOneOf =
  (values: readonly string[]) =>
  (v: unknown): boolean =>
    typeof v === "string" && values.includes(v);

/** Finite on purpose: `NaN` and `Infinity` are numbers, survive
 *  `JSON.stringify` as `null`, and come back as a default-shaped hole. */
const isNumberIn =
  (min: number, max: number) =>
  (v: unknown): boolean =>
    typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;

/** A display id is an OS handle, not a measurement: it only has to be a
 *  positive integer for `screen.getAllDisplays()` to ever match it. The string
 *  `"2"` that a mis-built form would send never equals any `d.id`, and the
 *  projector silently falls back to the default screen forever. */
const isDisplayId = (v: unknown): boolean => v === null || (typeof v === "number" && Number.isInteger(v) && v >= 0);

const isDisplayPrint = (v: unknown): boolean => {
  if (typeof v !== "object" || v === null) return false;
  const print = v as Record<string, unknown>;
  return (
    typeof print["label"] === "string" &&
    ["x", "y", "width", "height"].every((key) => Number.isInteger(print[key])) &&
    typeof print["unique"] === "boolean" &&
    Object.keys(print).length === 6
  );
};

const isRecordOfKinds =
  (valueOk: (v: unknown) => boolean) =>
  (v: unknown): boolean => {
    if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
    const record = v as Record<string, unknown>;
    // Exactly the four kinds: an extra key is a caller that has drifted from
    // `AssetKind`, and a missing one is a `Record` that will read `undefined`
    // on the tab it forgot.
    if (Object.keys(record).length !== ASSET_KINDS.length) return false;
    return ASSET_KINDS.every((kind) => kind in record && valueOk(record[kind]));
  };

const isStringArray = (v: unknown): boolean => Array.isArray(v) && v.every(isString);

/** One screen's entry in `projection.fit`: a whole percent from 80 to 100 under a key `projectorFitKey` could make. */
const isProjectorFitEntry = (entry: [string, unknown]): entry is [string, number] => {
  const [key, percent] = entry;
  return key.length <= 300 && Number.isInteger(percent) && (percent as number) >= PROJECTOR_FIT_MIN && (percent as number) <= 100;
};

export const SETTINGS_VALIDATORS: Record<keyof SettingsMap, (value: unknown) => boolean> = {
  "logo.path": isNullOr(isString),
  "logo.mode": isNullOr(isOneOf(LOGO_MODES)),
  "logo.name": (v) => v === null || (typeof v === "string" && v.length <= LOGO_NAME_MAX_LENGTH),
  "logo.background": isSceneBackground,
  "files.defaultFolders": isRecordOfKinds(isNullOr(isString)),
  "files.scheduleFolder": isNullOr(isString),
  "projection.displayId": isDisplayId,
  "projection.displayPrint": isNullOr(isDisplayPrint),
  "stage.displayId": isDisplayId,
  "stage.displayPrint": isNullOr(isDisplayPrint),
  "stage.layout": isOneOf(STAGE_LAYOUT_CHOICES),
  "stage.mirror": isBoolean,
  "stage.textSize": isOneOf(STAGE_TEXT_SIZES),
  "stage.clockFormat": isOneOf(STAGE_CLOCK_FORMATS),
  "stage.chords": isBoolean,
  "stage.videoMotion": isBoolean,
  "stage.warnMs": (v) => STAGE_WARN_OPTIONS_MS.includes(v as number),
  "stage.alertMs": (v) => STAGE_ALERT_OPTIONS_MS.includes(v as number),
  "stage.phrases": isNullOr(
    (v) =>
      Array.isArray(v) &&
      v.length <= STAGE_PHRASES_MAX &&
      v.every((p) => typeof p === "string" && p.trim().length > 0 && p.length <= STAGE_MESSAGE_MAX_LENGTH),
  ),
  "ui.theme": isOneOf(THEMES),
  "ui.locale": isOneOf(LOCALES),
  "text.contrast": isOneOf(TEXT_CONTRAST_MODES),
  "text.previewContrast": isOneOf(TEXT_CONTRAST_MODES),
  "ui.whatsNewSeen": isNullOr(isWhatsNewKey),
  "media.volume": isNumberIn(0, 1),
  "audio.strips": isBoolean,
  "audio.live.volume": isNumberIn(0, 1),
  "audio.live.muted": isBoolean,
  "audio.output.live": isNullOr(isAudioOutputChoice),
  "audio.output.preview": isNullOr(isAudioOutputChoice),
  "projection.transition.style": isOneOf(TRANSITION_STYLES),
  "projection.videoEnd": isOneOf(VIDEO_END_ACTIONS),
  "projection.deckEnd": isOneOf(VIDEO_END_ACTIONS),
  "projection.songEnd": isOneOf(VIDEO_END_ACTIONS),
  "projection.audioEnd": isOneOf(AUDIO_END_ACTIONS),
  "projection.previewNext": isBoolean,
  "projection.fit": (v) =>
    isRecord(v) && Object.keys(v).length <= PROJECTOR_FIT_MAX_SCREENS && Object.entries(v).every(isProjectorFitEntry),
  "projection.transition.durationMs": isNumberIn(0, TRANSITION_MAX_DURATION_MS),
  "slides.fallbackFont": isNullOr(isOneOf(SLIDE_FALLBACK_FONTS)),
  "slides.transitions": isBoolean,
  "monitors.liveVideoMotion": isBoolean,
  "library.linkedFolders": isRecordOfKinds(isStringArray),
  "library.activeView": isRecordOfKinds(isString),
  "library.sort": isRecordOfKinds(isOneOf(MEDIA_SORT_ORDERS)),
  "utility.seeded": isBoolean,
  "songs.seeded": isBoolean,
  "look.seeded": (v) => typeof v === "number" && Number.isInteger(v) && v >= 0,
  "songs.defaultThemeId": (v) => v === null || (typeof v === "number" && Number.isInteger(v) && v > 0),
  "songs.ccliLicense": (v) => v === null || (typeof v === "string" && v.length <= 100),
  "songs.sort": isOneOf(SONG_SORT_ORDERS),
  "functions.scenesSort": isOneOf(NAMED_SORT_ORDERS),
  "functions.platesSort": isOneOf(NAMED_SORT_ORDERS),
  "songs.linkedFolders": isStringArray,
  "songs.activeView": isString,
  "bible.style": isBibleStyle,
  "bible.defaultVersionId": (v) => v === null || (typeof v === "number" && Number.isInteger(v) && v > 0),
  "bible.parallelVersionId": (v) => v === null || (typeof v === "number" && Number.isInteger(v) && v > 0),
  "bible.builtinSeeded": isBoolean,
  "bible.bundledStamps": (v) =>
    typeof v === "object" && v !== null && !Array.isArray(v) && Object.values(v).every(isString),
  "updates.autoCheck": isBoolean,
  "updates.announcedVersion": isNullOr(isString),
  "programs.openId": (v) => v === null || (typeof v === "number" && Number.isInteger(v) && v > 0),
  "programs.liveRow": (v) =>
    v === null ||
    (isRecord(v) && typeof v["position"] === "number" && Number.isInteger(v["position"]) && v["position"] >= 0 &&
      typeof v["row"] === "string"),
  "ndi.output.enabled": isBoolean,
  // Not blank, and no control characters: it travels as a program argument and shows in every receiver.
  "ndi.output.name": (v) =>
    typeof v === "string" &&
    v.trim().length > 0 &&
    v.length <= NDI_NAME_MAX_LENGTH &&
    ![...v].some((c) => c.charCodeAt(0) < 0x20 || c.charCodeAt(0) === 0x7f),
  "ndi.output.resolution": isOneOf(NDI_RESOLUTIONS),
  "ndi.output.fps": (v) => (NDI_FRAME_RATES as readonly unknown[]).includes(v),
  "ndi.output.audio": isBoolean,
  "ndi.output.audioDelayMs": (v) => isNumberIn(NDI_AUDIO_DELAY_MIN_MS, NDI_AUDIO_DELAY_MAX_MS)(v) && Number.isInteger(v),
  "welcome.pending": isBoolean,
  "welcome.firstStepsOpen": isBoolean,
  "welcome.firstStepsDone": (v) => Array.isArray(v) && v.every(isOneOf(FIRST_STEP_IDS)),
};

export function isSettingsKey(key: string): key is keyof SettingsMap {
  return Object.hasOwn(SETTINGS_VALIDATORS, key);
}

/**
 * The keys whose stored value is a STRUCTURE rather than a scalar, and what to
 * make of one that no longer matches this build's idea of it.
 *
 * The rule `CLAUDE.md` states for a JSON column — validate on write, normalize
 * FIELD BY FIELD on read — has had no place to live in `settings` until now,
 * because every key here was a scalar or a `Record` of them: a bad one falls
 * back to its default and nothing is lost but that one value. `bible.style` is
 * the first key where all-or-nothing would be wrong, for the same reason
 * `utility_scenes.style_json` normalizes: a style whose gradient lost one
 * colour must come back with the operator's own typography and a default
 * background, not as a stranger — and a launch must never fail over it.
 *
 * `Partial` and not `Record`, deliberately: a scalar key needs nothing here,
 * and requiring an entry per key would mean fifteen identity functions.
 * `SettingsRepo.load` applies whatever it finds and leaves the rest alone.
 */
/** The NDI source's factory name before the product became Himnova Live (2026-11-11). */
const FORMER_NDI_NAME = "Lumina Live";

/** A stored output that is no longer one (a hand-edited row) is the system's default; extra fields are dropped. */
const normalizeAudioOutput = (v: unknown): AudioOutputChoice | null =>
  isAudioOutputChoice(v) ? { label: v.label, deviceId: v.deviceId } : null;

export const SETTINGS_NORMALIZERS: {
  [K in keyof SettingsMap]?: (value: unknown) => SettingsMap[K];
} = {
  "bible.style": normalizeBibleStyle,
  // Phrase by phrase: one too long, or one too many, from another build or a hand-edited row, threw the operator's
  // whole list away for the language's own (final pass of the 2026-11-15 audit, D13).
  "stage.phrases": (v) =>
    Array.isArray(v) ? normalizeStagePhrases(v.filter((phrase): phrase is string => typeof phrase === "string")) : null,
  // A hand-edited row that is no version reads as «none yet»: «Novedades» once more, never a throw at launch.
  "ui.whatsNewSeen": (v) => (isWhatsNewKey(v) ? v : null),
  // A hand-edited row that is no map of stamps hashes every bundled file once more, never a throw at launch.
  "bible.bundledStamps": (v) => (SETTINGS_VALIDATORS["bible.bundledStamps"](v) ? (v as Record<string, string>) : {}),
  "audio.strips": (v) => (typeof v === "boolean" ? v : DEFAULT_SETTINGS["audio.strips"]),
  // A master that read back as anything but a level would be silence or a throw on every live element, and 0 is no
  // remembered level: the strip's mute is its own key, so a stored 0 (an older build's mute) opens at the default.
  "audio.live.volume": (v) =>
    SETTINGS_VALIDATORS["audio.live.volume"](v) && (v as number) > 0
      ? (v as number)
      : DEFAULT_SETTINGS["audio.live.volume"],
  "audio.output.live": normalizeAudioOutput,
  "audio.output.preview": normalizeAudioOutput,
  // Screen by screen: an entry another build or a hand-edited row made unreadable costs that screen its size, never
  // the projector a 0 % picture (a black wall) nor the others theirs (2026-11-22 audit).
  "projection.fit": (v) =>
    isRecord(v) ? Object.fromEntries(Object.entries(v).filter(isProjectorFitEntry).slice(-PROJECTOR_FIT_MAX_SCREENS)) : {},
  // A profile that stored the old factory name follows the product's new one; a name the church chose stays.
  "ndi.output.name": (v) =>
    v === FORMER_NDI_NAME || !SETTINGS_VALIDATORS["ndi.output.name"](v)
      ? DEFAULT_SETTINGS["ndi.output.name"]
      : (v as string),
};
