## A cut read is four silent minutes in Chromium and an early end in libmpv
**Area:** projection
**Trigger:** a file on a USB stick or a network folder goes away while it plays; touching `serveFile()`'s errors, `media-status`'s `ended`, or what marks a library row missing.

- Destroying the web stream with an error does **not** fire the element's `error`: Chromium keeps asking for the range (up to ~60 requests a second between the projector and the LIVE monitor, each a 410) for almost four minutes, with the picture still once its buffer runs out. Main knows at the first failed read (`EIO`, then the `stat` of the next range).
- libmpv takes the cut for the end of the file: `ended: true` 1.3 to 3 s after the stick goes, at second 6 of 30, with no error, and «Al terminar» sends the next row. With `loop` it never says `ended`: the position drops to 0 and the picture stands still.
- An end before the duration proves nothing by itself (a file cut short at rest does the same): look at the file. With a `HEAD` of its `worship://asset/<id>`, not `library.check`, which gives up at one second on a share that has not answered yet.
- **A row marked missing must keep its place in the engine's list.** Dropping it there (`reconcileOnce`, until 2026-12-24) made `rearmLive` re-point the live video at a `<video>` that cannot open an `.avi`: the projector went black 2.3 s after the operator came back to the window (the focus sweep), with the stick out and «hold» or «loop».
- On macOS the engine plays on from a file renamed or moved while it is open, and the `HEAD` still answers 410: a loop starting over is a cut only if the position then stays put.
- An `.avi` sent live right after its import may go out before the engine has it. Cut on disk before the engine opens it, it plays as a whole file with a shorter duration (6.04 s, not 30): a test of the cut has to wait for the engine.
- The disk back does not bring the video back: plugged in again after 5 s, Chromium still gave its error at 15 s and the video stayed paused (one run, macOS).
- `media-status` runs «Al terminar» synchronously inside `setMediaStatus`, so whatever asks «was this live?» of an end has to ask before that call.

- **That loop spins:** libmpv starts over and ends ~55,000 times a second, one `status` line each. The control window got ~1,800 `media-status` a second; `jsonLineReader` skips a status repeated within 100 ms. The engine still spends one to two cores until the operator takes the video off the air.
- A disk image ejected by force (`hdiutil detach -force`) is a pulled stick for a test: every read fails. A file cut short is not: the loop goes on over what is left.

**Last updated:** 2026-12-24
