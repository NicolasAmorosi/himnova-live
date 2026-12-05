import { invoke } from "./ipc";
import type { AssetKind } from "@shared/constants";
import type { InternalsPage } from "@shared/types/system";
import type {
  AudioTrackPush,
  MediaCommand,
  PreviewEngineVideo,
  PreviewSongSurface,
  ProjectionMediaError,
  ProjectionOutput,
  StageOutput,
} from "@shared/types/projection";
import type {
  ProgramDraft,
  ProgramDuplicateInput,
  ProgramMetaUpsert,
  ProgramUpsert,
} from "@shared/types/program";
import type { SettingsMap } from "@shared/types/settings";
import type { EditorDraft, EditorKind } from "@shared/types/editor-draft";
import type { AudioRoute } from "@shared/types/audio";
import type { UtilitySceneUpsert } from "@shared/types/utility";
import type { PlateUpsert } from "@shared/types/overlay";
import type { SongThemeUpsert, SongUpsert } from "@shared/types/song";
import type { CloseDecision } from "@shared/types/window";
import type { DecoderSupport } from "@shared/types/media";

/** Thin per-domain facade over `invoke` — pure readability sugar in the
 *  renderer, not a second definition of the contract: every method's types
 *  are inferred straight from `IpcContract`. */
export const api = {
  displays: {
    list: () => invoke("displays:list", undefined),
    identify: (screens: { id: number; number: number; name: string }[]) => invoke("displays:identify", screens),
  },
  projection: {
    open: (displayId: number) => invoke("projection:open", { displayId }),
    close: () => invoke("projection:close", undefined),
    autoOpen: () => invoke("projection:autoOpen", undefined),
    show: (output: ProjectionOutput) => invoke("projection:show", output),
    mediaCommand: (command: MediaCommand) => invoke("projection:mediaCommand", command),
    setAudioTracks: (tracks: AudioTrackPush[]) => invoke("projection:setAudioTracks", tracks),
    getSnapshot: () => invoke("projection:getSnapshot", undefined),
    getFit: () => invoke("projection:getFit", undefined),
    showPattern: (on: boolean) => invoke("projection:showPattern", on),
    reportMediaError: (error: ProjectionMediaError) => invoke("projection:reportMediaError", error),
    wantVideoFrame: (key: string) => invoke("projection:wantVideoFrame", { key }),
    reportLevels: (level: [number, number]) => invoke("projection:reportLevels", level),
  },
  preview: {
    setVideo: (video: PreviewEngineVideo | null) => invoke("preview:setVideo", video),
    setSongVideo: (surface: PreviewSongSurface, video: { url: string; epoch: number } | null) =>
      invoke("preview:setSongVideo", { surface, video }),
    seekVideo: (seconds: number) => invoke("preview:seekVideo", { seconds }),
  },
  audioRoute: {
    matchOutputs: (outputs: { deviceId: string; label: string }[]) => invoke("audioRoute:matchOutputs", { outputs }),
    set: (route: AudioRoute) => invoke("audioRoute:set", route),
    sinkFailed: (sinkId: string) => invoke("audioRoute:sinkFailed", { sinkId }),
    systemDefault: () => invoke("audioRoute:systemDefault", undefined),
  },
  files: {
    pick: (kind: AssetKind | "all", multiple: boolean, startIn?: AssetKind) =>
      invoke("files:pick", { kind, multiple, startIn }),
    setLogo: () => invoke("files:setLogo", undefined),
    pickFolder: (defaultPath?: string) => invoke("files:pickFolder", { defaultPath }),
    systemFolders: () => invoke("files:systemFolders", undefined),
  },
  deck: {
    get: (assetId: number) => invoke("deck:get", { assetId }),
    ensure: (assetId: number, force?: boolean) =>
      invoke("deck:ensure", { assetId, ...(force !== undefined ? { force } : {}) }),
    prewarm: (assetIds: number[]) => invoke("deck:prewarm", { assetIds }),
    prewarmBatch: (assetIds: number[], label: string) => invoke("deck:prewarmBatch", { assetIds, label }),
    cancelPrewarmBatch: (jobId: string) => invoke("deck:cancelPrewarmBatch", { jobId }),
    statuses: (assetIds: number[]) => invoke("deck:statuses", { assetIds }),
    cacheStats: () => invoke("deck:cacheStats", undefined),
    clearCache: () => invoke("deck:clearCache", undefined),
  },
  stage: {
    show: (output: StageOutput) => invoke("stage:show", output),
    getSnapshot: () => invoke("stage:getSnapshot", undefined),
    shown: () => invoke("stage:shown", undefined),
    reopen: () => invoke("stage:reopen", undefined),
  },
  bible: {
    versions: () => invoke("bible:versions", undefined),
    books: (versionId: number) => invoke("bible:books", { versionId }),
    chapter: (bookId: number, chapter: number) => invoke("bible:chapter", { bookId, chapter }),
    search: (versionId: number, query: string, limit?: number) =>
      invoke("bible:search", { versionId, query, ...(limit !== undefined ? { limit } : {}) }),
    import: () => invoke("bible:import", undefined),
    rename: (id: number, name: string) => invoke("bible:rename", { id, name }),
    delete: (id: number, force?: boolean) =>
      invoke("bible:delete", { id, ...(force !== undefined ? { force } : {}) }),
    usages: (id: number) => invoke("bible:usages", { id }),
    reorder: (ids: number[]) => invoke("bible:reorder", { ids }),
    bundled: () => invoke("bible:bundled", undefined),
    installBundled: (code: string) => invoke("bible:installBundled", { code }),
    setLanguage: (id: number, language: string) => invoke("bible:setLanguage", { id, language }),
    favorites: () => invoke("bible:favorites", undefined),
    setFavorite: (bookId: number, chapter: number, verse: number, favorite: boolean) =>
      invoke("bible:setFavorite", { bookId, chapter, verse, favorite }),
    recents: () => invoke("bible:recents", undefined),
    recordRecent: (bookId: number, chapter: number, verseFrom: number, verseTo: number) =>
      invoke("bible:recordRecent", { bookId, chapter, verseFrom, verseTo }),
    passage: (versionId: number, bookAbbrev: string, chapter: number, verseFrom: number, verseTo: number) =>
      invoke("bible:passage", { versionId, bookAbbrev, chapter, verseFrom, verseTo }),
  },
  engine: {
    assets: () => invoke("engine:assets", undefined),
    reportDecoders: (support: DecoderSupport) => invoke("engine:reportDecoders", support),
    duration: (id: number) => invoke("engine:duration", { id }),
  },
  library: {
    list: (kind: AssetKind) => invoke("library:list", { kind }),
    get: (id: number) => invoke("library:get", { id }),
    /** `get`, after a look at the file: what GO LIVE asks before it cuts what is on air. */
    check: (id: number) => invoke("library:get", { id, check: true }),
    add: (paths: string[], kind: AssetKind) => invoke("library:add", { paths, kind }),
    remove: (id: number, force?: boolean) =>
      invoke("library:remove", { id, ...(force !== undefined ? { force } : {}) }),
    usages: (id: number) => invoke("library:usages", { id }),
    relocate: (id: number) => invoke("library:relocate", { id }),
    relocateFolder: (path: string) => invoke("library:relocateFolder", { path }),
    setLinkedAudio: (id: number, path: string | null) =>
      invoke("library:setLinkedAudio", { id, path }),
    listFolder: (kind: AssetKind, path: string) => invoke("library:listFolder", { kind, path }),
  },
  programs: {
    list: () => invoke("programs:list", undefined),
    load: (id: number) => invoke("programs:load", { id }),
    /** Read-only: use this anywhere the operator is looking at a program
     *  rather than opening one. `load` adopts it in main. */
    peek: (id: number) => invoke("programs:peek", { id }),
    save: (input: ProgramUpsert) => invoke("programs:save", input),
    delete: (id: number) => invoke("programs:delete", { id }),
    releaseCurrent: () => invoke("programs:releaseCurrent", undefined),
    updateMeta: (input: ProgramMetaUpsert) => invoke("programs:updateMeta", input),
    duplicate: (input: ProgramDuplicateInput) => invoke("programs:duplicate", input),
    setFavorite: (input: { id: number; favorite: boolean }) => invoke("programs:setFavorite", input),
    reorder: (ids: number[]) => invoke("programs:reorder", { ids }),
  },
  /** The unsaved schedule, mirrored to disk — see `effects/draft-autosave.ts`. */
  draft: {
    save: (draft: ProgramDraft | null) => invoke("program:saveDraft", draft),
    load: () => invoke("program:loadDraft", undefined),
  },
  /** The editors' unsaved forms: see `components/shared/editor-screen/use-editor-draft.ts`. */
  editors: {
    saveDraft: (editor: EditorKind, draft: EditorDraft | null) => invoke("editors:saveDraft", { editor, draft }),
    loadDrafts: () => invoke("editors:loadDrafts", undefined),
  },
  window: {
    /** Answers main's `close-requested` — see `CloseDecision`. */
    closeDecision: (decision: CloseDecision) => invoke("window:closeDecision", { decision }),
    /** What is live, kept with main for a page of this window that starts again (`effects/live-copy.ts`). */
    keepLiveCopy: (copy: unknown) => invoke("window:keepLiveCopy", copy),
    liveCopy: () => invoke("window:liveCopy", undefined),
  },
  /** Saved time scenes — the countdowns, the clock and the stopwatch of
   *  Functions ▸ Timers. `remove` rather than `delete` for the same reason
   *  `library` uses it: a reserved word reads badly as a method. */
  utility: {
    list: () => invoke("utility:list", undefined),
    create: (input: UtilitySceneUpsert) => invoke("utility:create", input),
    update: (input: UtilitySceneUpsert & { id: number }) => invoke("utility:update", input),
    duplicate: (id: number, name: string) => invoke("utility:duplicate", { id, name }),
    remove: (id: number, force = false) => invoke("utility:delete", { id, force }),
    usages: (id: number) => invoke("utility:usages", { id }),
    reorder: (ids: number[]) => invoke("utility:reorder", { ids }),
  },
  overlays: {
    list: () => invoke("overlay:list", undefined),
    create: (input: PlateUpsert) => invoke("overlay:create", input),
    update: (input: PlateUpsert & { id: number }) => invoke("overlay:update", input),
    duplicate: (id: number, name: string) => invoke("overlay:duplicate", { id, name }),
    remove: (id: number, force = false) => invoke("overlay:delete", { id, force }),
    usages: (id: number) => invoke("overlay:usages", { id }),
    reorder: (ids: number[]) => invoke("overlay:reorder", { ids }),
  },
  songs: {
    list: () => invoke("song:list", undefined),
    create: (input: SongUpsert) => invoke("song:create", input),
    update: (input: SongUpsert & { id: number }) => invoke("song:update", input),
    duplicate: (id: number, title: string) => invoke("song:duplicate", { id, title }),
    remove: (id: number, force = false) => invoke("song:delete", { id, force }),
    usages: (id: number) => invoke("song:usages", { id }),
    search: (query: string, folder: string | null) => invoke("song:search", { query, folder }),
    listFolder: (path: string) => invoke("song:listFolder", { path }),
    import: () => invoke("song:import", undefined),
    usageReport: (range: { from: number; to: number }) => invoke("song:usageReport", range),
    themes: () => invoke("songTheme:list", undefined),
    createTheme: (input: SongThemeUpsert) => invoke("songTheme:create", input),
    updateTheme: (input: SongThemeUpsert & { id: number }) => invoke("songTheme:update", input),
    removeTheme: (id: number) => invoke("songTheme:delete", { id }),
  },
  settings: {
    get: () => invoke("settings:get", undefined),
    set: (partial: Partial<SettingsMap>) => invoke("settings:set", partial),
    factoryVerseStyle: () => invoke("settings:factoryVerseStyle", undefined),
  },
  system: {
    gpuStatus: () => invoke("system:gpuStatus", undefined),
    openInternals: (page: InternalsPage) => invoke("system:openInternals", { page }),
    probeBegin: () => invoke("system:probeBegin", undefined),
    probeEnd: (src: string) => invoke("system:probeEnd", { src }),
    openLogsFolder: () => invoke("system:openLogsFolder", undefined),
    openSourceCode: () => invoke("system:openSourceCode", undefined),
    openGuide: () => invoke("system:openGuide", undefined),
  },
  ndi: {
    getStatus: () => invoke("ndi:getStatus", undefined),
    openRuntimePage: () => invoke("ndi:openRuntimePage", undefined),
  },
  backups: {
    list: () => invoke("backups:list", undefined),
    create: () => invoke("backups:create", undefined),
    pick: () => invoke("backups:pick", undefined),
    restore: (path: string) => invoke("backups:restore", { path }),
    openFolder: () => invoke("backups:openFolder", undefined),
    launchRestore: () => invoke("backups:launchRestore", undefined),
  },
  updates: {
    getStatus: () => invoke("updates:getStatus", undefined),
    check: () => invoke("updates:check", undefined),
    download: () => invoke("updates:download", undefined),
    install: (when: "now" | "onQuit") => invoke("updates:install", { when }),
    openReleaseNotes: () => invoke("updates:openReleaseNotes", undefined),
  },
};
