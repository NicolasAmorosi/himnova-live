## Windows' per-process loopback capture keeps about 30 ms, whatever buffer it is asked for
**Area:** projection
**Trigger:** touching the sound capture of the NDI sender on Windows (`native/engine/`), or trying to survive a stall of the app without losing sound.

- **Claim:** a WASAPI client opened with `AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK` ignores the requested buffer.
  A capture thread that comes back late loses everything past the first ~30 ms, and Windows does not say so: no
  `DATA_DISCONTINUITY` flag. A plain loopback of the whole output does honour the buffer.

- **Evidence (2026-12-24, Windows 11):** `GetBufferSize` gave 480 samples in nine ways of asking (20 ms to 5 s, with and
  without event, conversion and period). A thread stalled 50, 100 and 200 ms lost 20, 70 and 170 ms. The whole output,
  asked for 500 ms, lost nothing at 200 ms and 30 ms at 500 ms.

- **Consequence:** what helps is a capture thread that is never late (MMCSS), not a bigger buffer. Suspending the whole
  process for 200 ms cuts the sound every time (8 of 8). Capturing the whole output would survive it, but it would also
  send every other sound of the PC over NDI: that is a product decision, not a parameter.
