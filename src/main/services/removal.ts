import { getDbHandle, getDraftRepo, getSettingsRepo, getSongsRepo } from "./repos";

/**
 * Taking something out of the library never takes it out of a program (owner, 2026-12-22): its row is only marked
 * (`setInLibrary` for a file, `setRemoved` for a song, a time scene and a plate), so the saved programs, the open
 * schedule, PREVIEW and the projector go on with it, and «Deshacer» just takes the mark off.
 *
 * This is where the marked rows no program holds any more go for good. At launch only, before any window: while the
 * app runs one may be on the air, in PREVIEW or a «Deshacer» away, and main knows none of the three. A file's row is
 * not here (`MediaRepo.setInLibrary`). The songs of a folder no longer linked go here for the same reason: its toast
 * links it again, and their theme and translation are only in their rows.
 */
export function purgeRemoved(): void {
  getSongsRepo().forgetFolders(getSettingsRepo().get("songs.linkedFolders"));
  const { sqlite } = getDbHandle();
  const drafted = getDraftRepo().refs();
  for (const [table, column, kept] of [
    ["songs", "song_id", drafted.songs],
    ["utility_scenes", "utility_scene_id", drafted.scenes],
    ["overlay_plates", "overlay_plate_id", drafted.plates],
  ] as const) {
    sqlite
      .prepare(
        `DELETE FROM ${table}
          WHERE removed = 1
            AND id NOT IN (SELECT ${column} FROM program_items WHERE ${column} IS NOT NULL)
            AND id NOT IN (SELECT value FROM json_each(?))`,
      )
      .run(JSON.stringify([...kept]));
  }
}
