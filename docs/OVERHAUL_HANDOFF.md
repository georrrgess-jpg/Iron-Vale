# Ironvale overhaul: handoff

This document covers Update One (sections 1–13) and Update Two (sections 14–18) of the overhaul brief.
Branch: `claude/brave-goodall-am7bzp`.

## Where things are

| Topic | Document |
| --- | --- |
| Baseline problems, ownership, contracts, acceptance checklist, decisions | `docs/OVERHAUL_PLAN.md` |
| Critic findings ledger, 25 findings with statuses | `docs/FINDINGS_LEDGER.md` |
| Music cue suite, adaptive engine, SFX, mix verification | `docs/AUDIO.md` |
| Every generated asset: prompt, job id, size, loudness | `docs/asset_manifest.md` |
| Economy and combat simulations, before/after | `docs/balance_report.md` |
| Frame-time captures | `docs/PERFORMANCE.md` |
| Before/after screenshots | `docs/screenshots/` |

## Verification

| Check | Command | Result |
| --- | --- | --- |
| Types | `npx tsc --noEmit -p .` | clean |
| Unit tests | `npx vitest run` | 201 passed (13 files) |
| Menu layout | `node scripts/layout_audit.cjs --vp 320x568` (also 360/390/430) | 0 errors (warnings are intentional truncation of the stress save's long names) |
| Combat layout and cursor accuracy | `node scripts/combat_audit.cjs` | all passed; cursor Δ 0.00 px at 320/360/390/430 |
| Frame times | `node scripts/perf_capture.cjs` | 60 fps median at 1× and 4× CPU throttle |
| Combat balance | `npx tsx scripts/sim_combat.ts 40` | chapter 1 missions 83–93%; chapter 1 boss 70–73% |
| Economy | `npx tsx scripts/sim_economy.ts` | 10k paths; attempts per meaningful unlock 1.7 → 1.3 |
| Production build | `npx vite build` | 241 KB JS (82 KB gzip) |

## What changed, by brief section

1. **Audit and baseline:** ten baseline problems (B1–B10) are recorded in `OVERHAUL_PLAN.md` with screenshots.
2. **Parallel work:** three workstreams (combat, progression, UI) with file ownership and shared contracts; the lead owned art and audio.
   Then two fix work packages (WP-A, WP-B) from the critic ledger.
3. **Puzzle input:**
   - Drag maps through the board rect and scale, with a constant lift and 0.10-cell hysteresis.
   - Cancel or blur returns the piece, and the game shows which lines will clear before you drop.
   - Touch move to next frame: median about 12 ms.
4. **Green timing scale:** exact half-open windows (Good 340–560 ms, Perfect 405–495 ms on a 900 ms sweep) and a 350 ms cue.
   - Assist and Kite widen the windows, capped at Good 450 ms and Perfect 200 ms.
   - Multi-hit defense comes as sequential pulses at least 650 ms apart.
   - A frame gap over 100 ms freezes the cursor and recovers from the same position.
   - Graded pulses survive a reload.
   - The drawn bands are the scoring bands, verified to the pixel.
5. **Combat feel:**
   - Each weapon family has its own strike motion and VFX sprite, and Perfect hits get a 50 ms hit pause.
   - Each defense pulse is its own contact.
   - Boss armour cracks in three stages, and the phase-change beat is skippable after the first viewing.
6. **UI system:**
   - One set of design tokens; every control is at least 48 px.
   - Rare items are azure, so rarity no longer looks like selection.
   - Tabs are cached, so filters, selection and scroll survive tab switches.
   - Layout audits pass at 320×568, 360×740, 390×844 and 430×932.
7. **Startup:**
   - A layered parallax vista, the hero arrives, a blade glint, then the logo.
   - Interactive at about 2.0 s and finished by about 2.4 s.
   - Skip from the first frame; reduced motion and returning launches go straight to the finished frame.
   - A real-bytes loading bar with Retry.
8. **Pursuit, contracts and trials:**
   - Home pursuit strip and a journal (Pursuit / Contracts / Trials).
   - Contracts for chapters 1–10 with deduplicated progress events.
   - Mastery trials with goal chips.
9. **Economy and combat sims:** see the balance report.
   - Chapter 1 hits its bands.
   - The hammer rule was the root cause of hammer dominance; it was fixed in the rule, not only in the numbers.
10. **Loot reveal:**
    - A reveal sequence with honest odds.
    - A comparison against the equipped weapon and a full hero preview holding the new weapon.
    - Duplicates pay mastery and tokens.
11. **Higgsfield art:** three title parallax layers and seven combat VFX sprites (`gpt_image_2_6`); the prompts are in the manifest.
12. **Save migration:**
    - v3 → v4 with compensation and a one-time notice.
    - The pre-migration original is kept under `ironvale.save.premigration.v3`.
    - Corrupt saves recover from the backup.
13. **Checkpoint:** independent critic review, two fix packages, and re-verification (this document).
14. **Critic ledger:** 0 P0, 2 P1, 15 P2, 8 P3. All 25 are now Fixed; F-08 and F-16 carry the residual notes below.
15. **Work packages:** WP-A (combat, 11 findings) and WP-B (progression and menus, 13 findings), plus lead fixes.
    F-13's engine side and the campaign odds and pause mute hand-offs were done by the lead.
16. **Soundtrack:**
    - Ten cues: six loops and four stingers. Seamless buffer loops, debounced beat-aligned crossfades, buses and ducking.
    - Boss phase two switches on the next beat.
    - Mid-mission wins duck the music; the mission end plays the stinger.
17. **SFX:**
    - 17 generated samples in eight mix groups. Seven weak generations were rejected after spectrogram review and keep
      procedural voices.
    - Weapon-specific impacts, voice limits and retrigger guards.
    - Mix levels were measured with a loudness meter.
18. **Handoff:** this file.

## Before/after

| Area | Image |
| --- | --- |
| Startup sequence | `screenshots/compare_startup_390.jpg` |
| Home | `screenshots/compare_home_390.jpg` |
| Collection | `screenshots/compare_collection_390.jpg` |
| Campaign | `screenshots/compare_campaign_390.jpg` |
| Heroes | `screenshots/compare_heroes_390.jpg` |
| Timing scale at 320×568 | `screenshots/320x568_timing.jpg` |
| Placement with clear preview | `screenshots/390x844_placement.jpg` |
| Strike families / armour stages | `screenshots/390_09_strike_families.jpg`, `screenshots/390_06_armor_strip.jpg` |
| Honest reward preview / reveal / defeat | `screenshots/f12_preview_reward_390.jpg`, `screenshots/f15_reveal_390.jpg`, `screenshots/f05_defeat_390.jpg` |

## Honest limitations

- **Listening is unverified.**
  - No one has listened to the music or SFX.
  - Every audio check is technical: LUFS and true peak, loop-seam analysis, spectrograms, and state probes in the browser.
  - A person must run the checklist at the end of `docs/AUDIO.md` on headphones and on a phone speaker.
- **No physical-device testing.**
  - All input, layout and performance evidence comes from headless Chromium mobile emulation with CPU throttling.
  - Low-end Android and iOS Safari (gesture and audio-unlock quirks) are untested.
- **Balance is simulated, not playtested.**
  - Policies are scripted, and 30–40 runs per cell gives about ±15–18 points near 50%.
  - Bosses 2-8, 5-8 and 7-8 sit below 60% for some non-hammer weapons. The sims exclude mastery bonuses.
  - The elite damage factor (1.2) may feel steep.
- **Chest odds change:**
  - In chapters 1–2 the owned starter no longer drops, so the Common weight moves to higher tiers (Rare 67 / Epic 27 / Legendary 6.7%).
    This departs from the published 55/30/12/3 weights for those chapters only.
  - The odds screen shows the real values.
- **Art gaps:**
  - No separate cape layer, so capes don't move.
  - On very short screens the Heroes preview figure is small.
- **F-08 residual:** at 320 px, a three-line tutorial coach can partly cover the hero's health bar on tutorial turn 1.
- **Logo sting:** browsers only allow audio after a gesture, so the sting plays only if the first tap lands before the logo
  appears.
- **Timing on single-hit intents:** enemy "tempo" now sets the gap between multi-hit pulses, because the sweep is fixed at 900 ms.
  It has no effect on single-hit intents.
