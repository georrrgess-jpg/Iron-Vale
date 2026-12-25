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
| Warm switch, 1x CPU | 36 | 25 | 45.3 | 46.2 | 0 (max 0 ms) | 16.7 / 16.7 / 33.4 | 0 |
| Warm switch, 4x CPU | 36 | 25.4 | 34.7 | 65.6 | 7 (max 89 ms) | 16.7 / 33.4 / 133.3 | 37 |
| Cold (first visit of each tab), 1x CPU | 5 | 29.2 | 127.7 | 127.7 | — | — | — |
| Cold, slow network (400 ms RTT, 400 kbit/s, no cache) | 5 | 43 | 57 | 57 | — | — | — |

Targets (§7): visible feedback within 50 ms, warm destination interactive within 150 ms, ~60 fps, no main-thread task above 50 ms during warm transitions.
Slow-network boot to a routable app: 11161 ms (fonts wait at most 1.5 s, then metric-matched fallbacks).

Stress checks: rapid pass; repeat-tap pass; modal (tap bar under modal) pass; modal (Escape closes challenge panel) pass; back pass; history pass; alias pass; battle pass; listeners pass; audio pass; slow pass; page errors pass.

Limitations: no physical device was measured; headless Chromium has no GPU compositor, so frame times reflect main-thread work only.
The 4x CPU throttle approximates a low-end phone for script cost, not for raster or decode cost.

## Single-file build and background work (load pass)

- `scripts/build_single.py` emits assets as inert `<script type="application/x-iv" id="iv:<key>">` blocks. `assets.ts` decodes a block on first use: art becomes a Blob URL and its block is then removed (markup never carries a 100 KB string), sound is decoded to bytes per request (`inlineBytes()`). If the host forbids `blob:` images, a 1 px probe notices at start and art falls back to data URIs. Title art (title_*, logo, *_idle, wpn_*) is emitted before the app script, everything else after it. The app is a classic IIFE script (not a deferred module), so it starts while the parser is still reading the late blocks; `main.ts` swallows taps until DOMContentLoaded so no screen asks for art that is not parsed yet.
- Size levers (all in the single build only; the originals in `public/` stay): painted figures at 2.3x their largest CSS size (`FIGURE_MAX`), portrait backdrops 828 px and battle backdrops 1024 px wide, alpha noise snapped on hard-edged art, music at 32 kHz / 42 kbps average (same band levels as 44.1 kHz / 48 kbps), art that no screen shows left out (`UNSHOWN`), short sounds in one block per folder. A file already delivered at its final size is kept byte for byte unless recompression saves 12 %. Results are cached by content in `node_modules/.cache/iv-single`.
- `--report` prints bytes by group. `IV_DIST`, `IV_OUT`, `IV_CACHE` choose folders. `IV_ENC=b91` stores assets as 13 bits per two printable characters: 7 % smaller page, but the host cannot review the art, which can stop the page opening for people outside the owner's organisation. The host also cannot review AVIF, HEIC or M4A, or pages with several hundred data: URIs: stay with WebP and MP3.
- `node scripts/smoke_single.cjs [file] [--shots dir] [--kbps n] [--noblob 1]` is the ship gate: errors 0, broken images 0, every sound decodes, a music cue plays, time to interactive.
- Measured title-ready (`iv:title-ready`, iPhone 13 emulation, strict CSP, medians of 3, shared machine so noisy): before 1.1 s / 2.7 s / 3.5 s at 1x / 4x / 6x; after 0.67 s / 1.5-1.9 s / 2.1-3.3 s. JS heap after boot 36 MB to 5 MB. A 3 MB variant with no late blocks reaches 0.45 / 1.0 / 1.5 s, so the remaining cost is the HTML tokenizer reading the remaining 12 MB.
- `preloadAllInBackground` decodes one image per idle slice and pauses while a pointer is down, the tab is hidden, or a combat board is on screen (`pausePreload()/resumePreload()` are exported for scripted moments).

## Cinematic intro and title (title implementer)

- **Budget.** The whole sequence is transform/opacity only (WAAPI `translate`/`scale`/`transform`/`opacity`, CSS keyframes on the same properties). No filters are animated: the hero silhouette is a static-filter clone that cross-fades with the real rig. One pooled 2D canvas (`src/ui/screens/title_fx.ts`): at most 60 live particles, backing store at 1x DPR (soft glow sprites), additive/normal sprites, no per-frame allocation, 30 fps once idle, stopped when the tab is hidden or the title is hidden.
- **Light-weight mode.** Phones reporting <= 4 cores or <= 2 GB (`.ti-lite`) get half the particles and drop the second ray layer, the mist and the spotlight pulse. Reduced motion shows the composed frame with no loops, no canvas, no letterbox.
- **Loop cost.** Idle loops (parallax drift, two ray layers, mist, logo glow, shine + star every 7.5 s, button aura) are all compositor properties and are gated behind `.ti-idle`; `.ti-paused` pauses them when the tab is hidden. The button itself never animates (its aura does), so automation and screen readers see a stable target.
- **Boot.** `index.html` paints a plum splash with the crest, the IRONVALE wordmark and a loader at first paint (no white flash). Progress is real and event-driven, never timed: html parsed, game code running (`__ivBoot.step('code')`), fonts ready (`step('fonts')`), then the byte-weighted title art decode (`__ivBoot.set`); the splash fades out (0.34 s) into the intro or the short returning intro. `main.ts` keeps a safety net so it cannot linger.
- **Measured (headless Chromium on a loaded 4-core box, software raster, so absolute fps is not representative).** `iv:title-ready` is unchanged or better than before the pass (single-file build, iPhone 13 emulation, strict CSP: 530-830 ms now vs 745-1000 ms for the previous build under the same load); layout count during the intro is about 5 per 2 s (the layout calls in title.ts), at most 2 per 6 s while idle. The cost split of the idle title in that environment was canvas about 14 percent of one core, CSS loops under 10 percent; on a GPU these composite for free. Re-check on a real mid phone before shipping the loops at full density.
- **Replay.** The cinematic plays once per first launch (flag `introSeen`) and never again in a session; open the page with `?intro` to force it for review.

## The rendered board, the clear canvas and the forged sweep

- **Bytes.** The whole set (blocks, sockets, stone, specials, shards, board frame, sweep housing) is about 150 KB of WebP. Each sprite is named once, in one injected stylesheet (`src/ui/board_art.ts`), so tiles share it. If an image fails, the CSS crystal material stays in use.
- **The clear** (`src/ui/board_fx.ts`) is one 2D canvas, at most 1.5x DPR, with a loop that only runs while something is alive. Particles are closed-form functions of time, so a slow frame skips ahead instead of slowing the fight. It fades out in 0.1 s when a timing prompt opens and stops 0.13 s after.
- **Measured** with a 40-block clear, 390x844 at DPR 2, headless software raster, 3 runs each, new and old alternating on the same busy machine (load about 10, so only the comparison is meaningful). Frames drawn in 950 ms: 40-47 new, 28-32 old. Frames over 34 ms: 2-6 new, 7-13 old. Main-thread CPU for the clear: 277-350 ms new, 195-209 ms old; the extra is canvas raster, which this environment runs on the main thread. Script time: 28-30 ms new, 12-17 ms old. Main-thread CPU for 40 drag moves: 188-210 ms new, 172-224 ms old.
- **Not measured:** a physical phone, and a quiet machine.
