## OBS ignores a sound/picture timestamp gap under 70 ms, so sending the NDI picture earlier puts the sound late in the recording
**Area:** projection
**Trigger:** changing when the NDI sender lets a frame or a sound block go (`native/engine/ndi.cpp`, `ndi-timing.h`), or trying to fix lip sync by moving `timecode`.

- **Claim:** with DistroAV's default «Source Timing», OBS does get our `timecode`, but libobs places the first sound when it
  arrives and from then on replaces any timestamp less than 70 ms away with the next counted sample
  (`TS_SMOOTHING_THRESHOLD`, `libobs/obs-source.c`). Marking the sound tens of ms earlier changes nothing there. What
  changes the recording is **when** picture and sound leave.

- **Evidence (2026-12-24, one Windows 11 PC, 1080p30, flash and beep, sound against picture as OBS recorded it, one number
  per start, negative is late):** 2.16.0: −56, −48, −62 ms. A sender with ~40 ms less picture delay and the same sound: −81,
  −70. The same with the sound marked 65 ms earlier: −45 for two hours, no better than an unmarked run (−45). The same with
  the picture held 40 ms: +26, −12, +16; held 50 ms: −4, 0, +15. Inside a recording the value never moved: the start fixes it.

- **Not explained:** for the first two, OBS recorded the arrival gap minus 16 to 22 ms; with the picture held it was 7 to 45 ms
  above it. So `ndi-probe`'s arrival figure does not predict OBS: **record in OBS, several starts, and compare those.**

- **Consequence:** picture delay and lip sync trade against each other in this output. A change that only makes the
  picture faster looks like a win in `ndi-probe` and is a loss for a church that streams with OBS.
