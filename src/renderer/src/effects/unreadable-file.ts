import { api } from "@renderer/lib/api";
import { onIpc } from "@renderer/lib/ipc";
import { t } from "@renderer/lib/i18n/i18n-provider";
import { toast } from "@renderer/lib/toast";
import { useAudioStore } from "@renderer/stores/audio.store";
import { useProjectionStore } from "@renderer/stores/projection.store";
import { mediaTargetKey, VIDEO_STATUS_KEY, type MediaStatus } from "@shared/types/projection";
import { assetUrl, isEngineUrl } from "@shared/urls";

/**
 * A live file that stopped being readable mid-play (a USB stick pulled out) is said to the operator in a toast, once
 * per cut (2026-12-22 review, RB-08). Nothing else changes: not the projector, not whether «Al terminar» goes on, and
 * no `mediaErrors` entry, which would stay until the content changes while a network folder that blinked is back.
 *
 * Two ways to know. Chromium's files: main says its read failed (`media-read-failed`). The engine's: libmpv takes a cut
 * read for the end of the file, so an end well before the duration, or a jump back (a loop starting over, which a gone
 * file leaves frozen at 0), is a suspicion, and the file is looked at. A file that is there is never spoken of.
 */

/** Chromium retries a cut read for almost four minutes: a failure this soon after the last one is the same cut. */
const SAME_CUT_MS = 60_000;
/** An end closer than this to the duration is the end: the room lost nothing worth a word. */
const EARLY_SECONDS = 2;

/** What is live and read from the operator's own files as it plays. Not a slide's clip nor a deck's embedded sound: they
 *  play from the profile. `label` when the name is not the library's. */
type LiveFile = { statusKey: string | null; epoch: number; url: string; assetId: number | null; label: string | null };

function liveFiles(): LiveFile[] {
  const { base } = useProjectionStore.getState();
  const files: LiveFile[] = useAudioStore.getState().tracks.map(({ trackId, epoch, url, assetId, label }) => ({
    statusKey: mediaTargetKey({ kind: "audio", trackId }),
    epoch,
    url,
    assetId,
    label,
  }));
  if (base?.kind === "video") {
    files.push({ statusKey: VIDEO_STATUS_KEY, epoch: base.epoch, url: base.url, assetId: base.assetId, label: null });
  }
  if (base?.kind === "song" && base.backgroundVideo && base.theme.background.kind === "video") {
    const { url, epoch } = base.backgroundVideo;
    files.push({ statusKey: null, epoch, url, assetId: base.theme.background.assetId, label: null });
  }
  return files;
}

const lastFailure = new Map<string, number>();
/** One look at a file at a time: each holds a thread of main's while a share does not answer, and it has four. */
const looking = new Set<string>();

async function say({ url, assetId, label }: LiveFile): Promise<void> {
  const now = Date.now();
  const sameCut = now - (lastFailure.get(url) ?? -Infinity) < SAME_CUT_MS;
  lastFailure.set(url, now);
  if (sameCut) return;
  const name = label ?? (assetId === null ? null : (await api.library.get(assetId))?.name);
  toast.warning(name ? t("media.unreadableToast", { name }) : t("media.loadErrorToastGeneric"));
}

/** Told of every status before the store is: the end it carries may take the file off the air. */
export function noticeEarlyEnd(status: MediaStatus): void {
  const key = mediaTargetKey(status.target);
  const stored = useProjectionStore.getState().mediaStatus[key];
  const last = stored?.epoch === status.epoch ? stored : null;
  const { currentTimeSeconds: at, durationSeconds: duration } = status;
  // A duration nobody knows (0) proves nothing either way: the look at the file decides.
  const suspect = status.ended
    ? !last?.ended && (duration <= 0 || duration - at >= EARLY_SECONDS)
    : !status.paused && last !== null && at < last.currentTimeSeconds;
  if (!suspect) return;
  const file = liveFiles().find((live) => live.statusKey === key && live.epoch === status.epoch);
  if (!file || file.assetId === null || !isEngineUrl(file.url) || looking.has(file.url)) return;
  looking.add(file.url);
  // A `HEAD` is a `stat` in main and nothing more. Not `library.check`: it marks the row missing, and gives up at one
  // second on a share that has not answered yet.
  void fetch(assetUrl(file.assetId), { method: "HEAD", cache: "no-store" })
    .then(async (answer) => {
      if (answer.status !== 410) return;
      // Renamed or moved on air, the engine plays on from the file it has open: it was not cut if it moves on.
      if (!status.ended) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
        const now = useProjectionStore.getState().mediaStatus[key];
        if (now?.epoch === status.epoch && !now.ended && now.currentTimeSeconds > at) return;
      }
      await say(file);
    })
    .catch((error: unknown) => console.warn("[media] could not look at a file that ended early", error))
    .finally(() => looking.delete(file.url));
}

export function startUnreadableFileNotice(): () => void {
  return onIpc("media-read-failed", ({ url }) => {
    const file = liveFiles().find((live) => live.url === url);
    if (file) void say(file).catch((error: unknown) => console.warn("[media] could not say a file is unreadable", error));
  });
}
