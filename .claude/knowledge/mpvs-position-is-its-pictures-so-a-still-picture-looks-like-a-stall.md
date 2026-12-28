# mpv's position is its picture's, so a still picture looks like a stall

**Trigger:** reading the engine's `status.time` to decide that a video is stuck (`watchStall`), or measuring a video's length with it.

- mpv's `time-pos` is the pts of the picture on screen. A screen recording nobody moves, or a video of photos, holds one for seconds: the position stands still while the sound goes on.
- `watchStall` sought such a video back to that picture after 3 s (since 2.10.0; on Windows every library video since 2.11.0): a 24 s MP4 with one picture held 6 s lasted 27 s, one of photos went back on every photo, its sound too.
- Only audio is sought now (`liveEvents` in `engine-sessions.ts`): the nudge was made for a WMA that stalled, never seen in a video.
- The sound's level does not tell a held picture from a stall: the engine repeats the last one it measured once the sound track ends, and while mpv holds the sound (next line).
- **First picture held for seconds:** mpv holds the sound too until the second one (a photo every 5 s: ~4.8 s more). That is mpv alone, with no app; not fixed.
- An `ffmpeg` clip for this: `select` straight into an `.mp4`; an MPEG-TS on the way closes the gaps.

**Last updated:** 2026-12-24
