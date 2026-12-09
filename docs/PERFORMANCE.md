# Performance captures

Run with `node scripts/perf_capture.cjs` while the dev server is up. It uses headless Chromium with a 390×844 viewport,
touch emulation, deviceScaleFactor 2, and CDP CPU throttling at 1× and 4×. Frame times are `requestAnimationFrame`
deltas in ms.

| Scene | CPU | Frames | Median | p95 | p99 | Frames > 33 ms |
| --- | --- | --- | --- | --- | --- | --- |
| Startup sequence (4 s from load) | 1× | 246 | 16.7 | 16.8 | 16.8 | 0 |
| Home (1.5 s) | 1× | 91 | 16.7 | 16.7 | 16.8 | 0 |
| Combat drag (90 touch moves over the board) | 1× | 221 | 16.7 | 16.7 | 16.8 | 0 |
| Startup sequence | 4× | 248 | 16.7 | 16.8 | 33.4 | 3 |
| Home | 4× | 90 | 16.7 | 16.8 | 50.0 | 1 |
| Combat drag | 4× | 235 | 16.7 | 16.7 | 16.8 | 0 |

Other measurements:
* **Drag:** touch move to next frame, median 12.1 ms and p95 15.7 ms at 390 (combat workstream, `docs/OVERHAUL_PLAN.md`).
* **Tray generation:** `endTurn` including the deal, median 0.04 ms, p95 0.24 ms, max 5.3 ms over 447 turns.
* **Startup:** Continue is tappable about 2.0 s after load on a first launch; a repeat launch is interactive in 250–340 ms.
* **Bundle:** JS 241 KB (82 KB gzip), CSS 93 KB (21 KB gzip). Art 12 MB WebP, audio 7.4 MB MP3, loaded on demand
  (the core art is preloaded with a byte-accurate progress bar).

**Caveat:** these figures come from a desktop-class CPU with throttling, not from real phones. The few frames over 33 ms at 4× happen
while large WebP layers decode during startup and the first home paint. A low-end Android device is the main untested target.
