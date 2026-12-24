## On Windows, Chromium asking NVIDIA for its encoders can kill the app at startup
**Area:** main
**Trigger:** the app closing by itself seconds after opening on Windows, `GPU process exited unexpectedly: exit_code=-1073741795` or «GPU process isn't usable. Goodbye.» in its output, exit code `0x80000003`; touching the Chromium switches in `src/main/index.ts`

- Believed: an app that never encodes video never touches the graphics card's encoder. True: Chromium's GPU process lists the hardware encoders at every start (Media Foundation loads NVIDIA's `nvEncMFTav1x.dll`, `nvEncMFTH264x.dll` and `nvEncMFThevcx.dll`), about a second after opening.
- Measured on Windows 11 with an RTX 4060 Ti, driver 621.47, Electron 45.5 (2026-12-24), a test package opened by a harness: with those DLLs loaded the GPU process died with `0xC000001D` (illegal instruction) three times in a row, Chromium fell back to software drawing, that died too, and the app closed: 6 launches of 6. With `--disable-accelerated-video-encode`, alternating, 6 of 6 opened with no crash.
- **Inferred, not proven:** that NVIDIA's DLLs are what crashes. No crash dump was kept.
- The same package had run on that PC all the night before. What set it off was not found.
- `src/main/index.ts` sets the switch on Windows. From code it does what the flag does (checked on a Mac: `getGPUFeatureStatus()` gives `video_encode: disabled_software`, and `video_decode` stays `enabled`). **Not yet run inside a Windows package**: compare with a package without the line, which has to keep failing for the pass to mean anything.

**Last updated:** 2026-12-24
