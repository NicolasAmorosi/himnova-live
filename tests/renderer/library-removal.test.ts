/**
 * The library and the order of service are two things (owner, 2026-12-22): taking something out of the library asks
 * nothing, leaves the open schedule, PREVIEW, the projector and what sounds exactly as they were, and its toast puts it
 * back. It used to refuse with a notice whose button opened a second question, and then empty the program too.
 */
import { beforeEach, expect, test, vi } from "vitest";
import { deletePlate, loadPlates } from "@renderer/lib/actions/overlays";
import { removeLinkedFolder } from "@renderer/lib/actions/library-folders";
import { goLive } from "@renderer/lib/actions/playback";
import { removeAsset } from "@renderer/lib/actions/remove-asset";
import { removeSelected } from "@renderer/lib/actions/remove-selected";
import { deleteSong, loadSongs, saveSong, songView, unlinkSongFolder } from "@renderer/lib/actions/songs";
import { deleteScene, loadScenes } from "@renderer/lib/actions/utility";
import { inLibrary } from "@renderer/lib/named-list";
import { useAudioStore } from "@renderer/stores/audio.store";
import { useDisplayStore } from "@renderer/stores/display.store";
import { useLibraryStore } from "@renderer/stores/library.store";
import { useOverlayStore } from "@renderer/stores/overlay.store";
import { usePreviewStore } from "@renderer/stores/preview.store";
import { useProgramStore } from "@renderer/stores/program.store";
import { useProjectionStore } from "@renderer/stores/projection.store";
import { useSettingsStore } from "@renderer/stores/settings.store";
import { useSongStore } from "@renderer/stores/song.store";
import { useToastStore } from "@renderer/stores/toast.store";
import { useUiStore } from "@renderer/stores/ui.store";
import { useUtilityStore } from "@renderer/stores/utility.store";
import type { MediaAsset } from "@shared/types/media";
import { DEFAULT_PLATE_STYLE, type Plate } from "@shared/types/overlay";
import type { Song } from "@shared/types/song";
import { DEFAULT_SCENE_STYLE } from "@shared/types/scene-style";
import { DEFAULT_TIMER_FORMAT } from "@shared/types/timer";
import type { UtilityScene } from "@shared/types/utility";

const ID = 7;
const NAME = "El de abajo";

const asset: MediaAsset = {
  id: ID,
  kind: "image",
  name: NAME,
  ext: "png",
  path: "/media/7.png",
  sizeBytes: 1,
  mtimeMs: 1,
  durationMs: null,
  linkedAudioPath: null,
  inLibrary: true,
  missingSince: null,
  createdAt: 0,
  updatedAt: 0,
};
const scene: UtilityScene = {
  id: ID,
  name: NAME,
  tool: "countdown",
  config: { durationMs: 600_000, targetMinuteOfDay: 600, endMessage: null, format: DEFAULT_TIMER_FORMAT },
  style: DEFAULT_SCENE_STYLE,
  title: null,
  message: null,
};
const plate: Plate = {
  id: ID,
  name: NAME,
  kind: "lower-third",
  position: "bottom-left",
  title: "Juan Pérez",
  subtitle: null,
  imageAssetId: null,
  style: DEFAULT_PLATE_STYLE,
};
const song: Song = {
  id: ID,
  title: NAME,
  number: null,
  authors: null,
  copyright: null,
  ccliNumber: null,
  notes: null,
  sections: [{ key: "v1", kind: "verse", number: 1, slides: [{ lines: ["Roca eterna"] }] }],
  order: [],
  themeId: null,
  sourceFolder: null,
  file: null,
  updatedAt: 0,
} as unknown as Song;

const initial = {
  projection: useProjectionStore.getState(),
  program: useProgramStore.getState(),
  audio: useAudioStore.getState(),
  library: useLibraryStore.getState(),
};

/** What main keeps: the marks, and nothing else ever changes. */
let gone: Set<string>;
const row = <T extends object>(domain: string, value: T): T => (gone.has(domain) ? { ...value, removed: true } : value);

beforeEach(() => {
  gone = new Set();
  (window as unknown as { worship: unknown }).worship = {
    invoke: vi.fn((channel: string) => {
      const [domain, verb] = channel.split(":") as [string, string];
      if (verb === "remove" || verb === "delete") gone.add(domain);
      if (verb === "restore") gone.delete(domain);
      const data =
        channel === "library:list"
          ? gone.has("library")
            ? []
            : [asset]
          : channel === "library:get"
            ? { ...asset, inLibrary: !gone.has("library") }
            : channel === "utility:list"
              ? [row("utility", scene)]
              : channel === "overlay:list"
                ? [row("overlay", plate)]
                : channel === "song:list"
                  ? [row("song", song)]
                  : [];
      return Promise.resolve({ ok: true, data });
    }),
    on: () => () => {},
  };
  useProjectionStore.setState(initial.projection, true);
  useProgramStore.setState(initial.program, true);
  useAudioStore.setState(initial.audio, true);
  useLibraryStore.setState(initial.library, true);
  useToastStore.setState({ toasts: [] });
  usePreviewStore.getState().clear();
  useDisplayStore.setState({ openIfNeeded: async () => {} });
});

/** Everything the operator and the room have in front of them. */
const elsewhere = () => ({
  rows: useProgramStore.getState().items,
  active: useProgramStore.getState().activeIndex,
  dirty: useProgramStore.getState().dirty,
  preview: usePreviewStore.getState().target,
  base: useProjectionStore.getState().base,
  plates: useProjectionStore.getState().livePlates,
  epoch: useProjectionStore.getState().sceneEpoch,
  tracks: useAudioStore.getState().tracks,
});

/** One toast, with «Deshacer», named after what went; pressed, it is back. */
async function undoIt(back: () => boolean): Promise<void> {
  const { toasts } = useToastStore.getState();
  expect(toasts).toHaveLength(1);
  expect(toasts[0]!.message).toContain(NAME);
  toasts[0]!.action!.onClick();
  await vi.waitFor(() => expect(back()).toBe(true));
}

test("a file on the projector, in PREVIEW and in the open schedule leaves only the library", async () => {
  useLibraryStore.setState({ activeTab: "image" });
  await useLibraryStore.getState().refresh("image");
  useLibraryStore.getState().select(ID);
  useProgramStore.getState().addItem({ kind: "media", mediaAssetId: ID, title: null });
  useProjectionStore.getState().setBase({ kind: "image", assetId: ID });
  usePreviewStore.getState().setTarget({ kind: "asset", assetId: ID, assetKind: "image" });
  const before = elsewhere();

  await removeAsset(ID);

  expect(useLibraryStore.getState().byKind.image).toEqual([]);
  expect(useLibraryStore.getState().selectedId).toBeNull();
  expect(elsewhere()).toEqual(before);
  await undoIt(() => useLibraryStore.getState().byKind.image.length === 1);
  await vi.waitFor(() => expect(useLibraryStore.getState().selectedId).toBe(ID));
  expect(elsewhere()).toEqual(before);
});

test("Delete held down removes the file once", async () => {
  useLibraryStore.setState({ activeTab: "image" });
  await useLibraryStore.getState().refresh("image");
  useLibraryStore.getState().select(ID);
  removeSelected();
  removeSelected();
  await vi.waitFor(() => expect(useToastStore.getState().toasts).toHaveLength(1));
  const { invoke } = (window as unknown as { worship: { invoke: ReturnType<typeof vi.fn> } }).worship;
  expect(invoke.mock.calls.filter(([channel]) => channel === "library:remove")).toHaveLength(1);
});

test("Delete takes the chosen song out only with the Songs tab open: in PREVIEW it stays chosen under Bible or Media", async () => {
  await loadSongs();
  usePreviewStore.getState().setTarget({ kind: "song", songId: ID });
  const { invoke } = (window as unknown as { worship: { invoke: ReturnType<typeof vi.fn> } }).worship;
  const removals = () => invoke.mock.calls.filter(([channel]) => channel === "song:delete").length;
  useUiStore.setState({ songsOpen: false });
  removeSelected();
  expect(removals()).toBe(0);
  useUiStore.setState({ songsOpen: true });
  removeSelected();
  expect(removals()).toBe(1);
  await vi.waitFor(() => expect(useToastStore.getState().toasts).toHaveLength(1));
  await undoIt(() => inLibrary(useSongStore.getState().songs).length === 1);
});

test("a running countdown on the projector goes on counting when it is deleted", async () => {
  await loadScenes();
  useProgramStore.getState().addItem({ kind: "utility", utilitySceneId: ID, title: null });
  usePreviewStore.getState().setTarget({ kind: "utility", sceneId: ID });
  await goLive();
  expect(useProjectionStore.getState().base).toMatchObject({ kind: "utility", sceneId: ID });
  usePreviewStore.getState().setTarget({ kind: "utility", sceneId: ID });
  const before = elsewhere();

  expect(await deleteScene(ID)).toBe(true);

  expect(inLibrary(useUtilityStore.getState().scenes)).toEqual([]);
  expect(elsewhere()).toEqual(before);
  await undoIt(() => inLibrary(useUtilityStore.getState().scenes).length === 1);
});

test("a plate that is up stays up when it is deleted, and its row still sends it", async () => {
  await loadPlates();
  useProgramStore.getState().addItem({ kind: "plate", overlayPlateId: ID, title: null });
  usePreviewStore.getState().setTarget({ kind: "plate", plateId: ID });
  await goLive();
  expect(useProjectionStore.getState().livePlates).toHaveLength(1);
  const before = elsewhere();

  expect(await deletePlate(ID)).toBe(true);

  expect(inLibrary(useOverlayStore.getState().plates)).toEqual([]);
  expect(elsewhere()).toEqual(before);

  useProjectionStore.setState({ livePlates: [] });
  usePreviewStore.getState().setTarget({ kind: "plate", plateId: ID });
  await goLive();
  expect(useProjectionStore.getState().livePlates).toHaveLength(1);
  await undoIt(() => inLibrary(useOverlayStore.getState().plates).length === 1);
});

test("a song in the open schedule and in PREVIEW leaves only the library", async () => {
  await loadSongs();
  useProgramStore.getState().addItem({ kind: "song", songId: ID, title: null });
  usePreviewStore.getState().setTarget({ kind: "song", songId: ID });
  const before = elsewhere();

  expect(await deleteSong(ID)).toBe(true);

  expect(inLibrary(useSongStore.getState().songs)).toEqual([]);
  expect(elsewhere()).toEqual(before);
  await undoIt(() => inLibrary(useSongStore.getState().songs).length === 1);
});

test("a linked folder is unlinked at once, and «Deshacer» puts it back where it was, open again", async () => {
  const initialSettings = useSettingsStore.getState();
  useSettingsStore.setState({
    settings: {
      ...initialSettings.settings,
      "library.linkedFolders": { video: [], image: ["/a", "/b", "/c"], audio: [], ppt: [] },
      "songs.linkedFolders": ["/x", "/y"],
      "songs.activeView": "/x",
    },
  });
  useLibraryStore.getState().setActiveView("image", "/b");
  const linked = () => useSettingsStore.getState().settings["library.linkedFolders"].image;

  await removeLinkedFolder("image", "/b");
  expect(linked()).toEqual(["/a", "/c"]);
  expect(useLibraryStore.getState().activeView.image).toBe("recent");
  useToastStore.getState().toasts[0]!.action!.onClick();
  await vi.waitFor(() => expect(useLibraryStore.getState().activeView.image).toBe("/b"));
  expect(linked()).toEqual(["/a", "/b", "/c"]);

  useToastStore.setState({ toasts: [] });
  await unlinkSongFolder("/x");
  expect(songView()).toBe("library");
  useToastStore.getState().toasts[0]!.action!.onClick();
  await vi.waitFor(() => expect(songView()).toBe("/x"));
  expect(useSettingsStore.getState().settings["songs.linkedFolders"]).toEqual(["/x", "/y"]);
  useSettingsStore.setState(initialSettings, true);
});

test.each([
  ["a library song's file is gone", null, 1],
  ["its folder was unlinked", "/x", 0],
])("a song saved in the app only, because %s: said only when the file is missing", async (_, sourceFolder, said) => {
  useSongStore.setState({ songs: [{ ...song, sourceFolder, file: "/x/a.cho" }] });
  (window as unknown as { worship: unknown }).worship = {
    invoke: (channel: string) => Promise.resolve({ ok: true, data: channel === "song:update" ? song : [song] }),
  };
  expect(await saveSong({ ...song, id: ID })).toMatchObject({ file: null });
  expect(useToastStore.getState().toasts).toHaveLength(said);
});
