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

## Navigation

Measured by `node scripts/route_stress.cjs` on 2026-12-10. **Headless desktop emulation**, not a phone:
Playwright 1.63.0 Chromium on a Linux container, 390x844 mobile emulation (isMobile, hasTouch, DPR 2), real CDP touch taps on the bottom bar.
Latency = pointerdown event timestamp to the first animation frame in which the destination screen is interactive
(visible, not inert, its tab selected, and a hit test on its first control lands on it). Frame times are rAF deltas during the switch runs.

| Case | Switches | p50 (ms) | p95 (ms) | max (ms) | Long tasks | Frame p50 / p95 / max (ms) | Frames > 33 ms |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Warm switch, 1x CPU | 36 | 25.4 | 46.8 | 49.9 | 0 (max 0 ms) | 16.7 / 16.8 / 66.7 | 5 |
| Warm switch, 4x CPU | 36 | 33.2 | 59.5 | 87.7 | 36 (max 215 ms) | 16.7 / 50.1 / 383.3 | 70 |
| Cold (first visit of each tab), 1x CPU | 5 | 30.9 | 229.4 | 229.4 | — | — | — |
| Cold, slow network (400 ms RTT, 400 kbit/s, no cache) | 5 | 44.3 | 61.1 | 61.1 | — | — | — |

Targets (§7): visible feedback within 50 ms, warm destination interactive within 150 ms, ~60 fps, no main-thread task above 50 ms during warm transitions.
Slow-network boot to a routable app: 11120 ms (fonts wait at most 1.5 s, then metric-matched fallbacks).

Stress checks: rapid pass; repeat-tap pass; modal (tap bar under modal) pass; modal (Escape closes challenge panel) pass; back pass; history pass; alias pass; battle pass; listeners pass; audio pass; slow pass; page errors pass.

Limitations: no physical device was measured; headless Chromium has no GPU compositor, so frame times reflect main-thread work only.
The 4x CPU throttle approximates a low-end phone for script cost, not for raster or decode cost.
