# Ironvale master update: handoff

This document covers the consolidated master update (Dec 9–10). It builds on the overhaul (see `docs/OVERHAUL_HANDOFF.md`),
which it improves rather than repeats. Branch: `claude/brave-goodall-am7bzp`.

## Where things are

| Topic | Document |
| --- | --- |
| Audit against the prompt, gap table M1–M8, shared contracts, battle effects map | `docs/OVERHAUL_PLAN.md` (Master update sections) |
| Independent critic ledger: 29 findings, two re-verifications, final statuses | `docs/MASTER_FINDINGS_LEDGER.md` |
| Copy inventory (every menu, combat and reward string, with owner and status) | `docs/COPY_INVENTORY.md` |
| Navigation measurements and route stress results | `docs/PERFORMANCE.md` (Navigation) |
| Sidegrade, challenge and chapter 4 simulations (sample sizes, seeds) | `docs/balance_report.md` (Master update, Addenda 1–3) |
| Rules for sidegrades, Boss Challenges, skins and crests | `docs/Ironvale_Game_Design.md` |
| Every generated asset, prompt and job id | `docs/asset_manifest.md` |
| Player journey recordings (before and after) | `docs/journey/` |
| Before/after captures | `docs/screenshots/master_*.jpg` |

## Verification (run on the final commit)

| Check | Command | Result |
| --- | --- | --- |
| Types | `npx tsc --noEmit -p .` | clean |
| Unit tests | `npx vitest run` | 265 passed (18 files) |
| Menu layout, 100% text | `node scripts/layout_audit.cjs` | 0 errors at 320x568, 360x740, 390x844, 430x932 |
| Menu layout, 125% text | `node scripts/layout_audit.cjs --text 125` | 0 errors at all four viewports |
| Combat layout, cursor, effects cover, invalid ghost | `node scripts/combat_audit.cjs` | all checks passed |
| Route stress (36 rapid taps, repeat taps, modal, back, OS history, alias, battle return, listeners, audio) | `node scripts/route_stress.cjs` | all 12 checks pass |
| Player journey | `node scripts/journey.cjs <url> <out>` | launch → campaign → battle → victory → chest → reveal → equip → next goal, 0 page errors, both builds |
| Production build | `npx vite build` | 319 KB JS (106 KB gzip), 126 KB CSS (28 KB gzip) |

## Warm-switch measurements (headless emulation, 390x844, DPR 2, production build)

| Case | Switches | p50 (ms) | p95 (ms) | Long tasks |
| --- | --- | --- | --- | --- |
| Warm switch, 1× CPU | 36 | 25.0 | 45.3 | 0 |
| Warm switch, 4× CPU | 36 | 25.4 | 34.7 | 7 (max 89 ms) |
| Cold first visit, 1× CPU | 5 | 29.2 | 127.7 | — |
| Cold, slow network (400 ms RTT, 400 kbit/s) | 5 | 43 | 57 | — |

The critic measured warm switches separately (click to next frame, 30 switches): p50 27 ms, p95 79 ms.
Targets were feedback within 50 ms and a warm destination interactive within 150 ms. The 4× long tasks were measured
while other jobs loaded the container; the 1× run had none.

## What changed

### Bottom navigation and routing

- **Tabs:** five tabs (Home, Campaign, Armory, Heroes, Journal) with hand-authored multi-colour SVG icons
  (`src/ui/navicons.ts`). The icons are 32 px, or 28 px on short screens, inside 48 px targets.
- **States:** selected is a raised plaque with a gold notch, a bold label and `aria-current`, so it never relies on
  colour alone. Pressed shows a plaque tint, and focus-visible is supported.
- **Dots:** they mark only actionable items: chests, new weapons (cleared on viewing Armory), new heroes or skins,
  claimable contracts, and newly unlocked challenges.
- **Persistence:** the bar is mounted once and never rebuilt. Tabs keep their scroll, selection and filters, and the
  Armory scroll is restored after a save-driven rebuild.
- **Back:** browser and OS back go through a single history guard. Tab root goes to Home, a pushed screen pops, and
  Home lets back leave the game. Escape and the on-screen Back do not double-pop.
- **Preloading and alias:** likely next destinations preload when idle. `collection` remains an alias of `armory`.

### Block material and placement states

- **One renderer:** tray, board and ghost tiles share a single renderer with an enamel face, a light upper edge, a lower
  bevel, dark separation and recessed empty sockets.
- **Invalid ghost:** a dashed outline, with ✕ marks on the cells that actually block the drop. The lifted piece goes 50%
  translucent with no ✕ of its own.
- **Valid ghost:** shows a line preview. The clear-preview badge is placed beside the ghost, never on a line it clears.
- **Effects:** fragments fly to the counters. Strikes, guards, armor break and boss phase each have distinct effects,
  capped at 24 particles. Reduced motion and reduced flash are respected, and nothing covers the timing target (the
  audit checks this).

### Victory choreography and the grouped summary

- **Sequence:** enemy defeat, then the hero settles, then a crest flourish, then one grouped card. The card lists new
  items first, then stars (with the missed condition shown on short screens), mastery, contracts and the next goal.
- **Skip:** a 48 px pill that lands on the same card.
- **Actions:** pinned while the body scrolls. When there is more than one new item, "Equip new…" opens an inline list
  in the same card.
- **Reveals:** skins and crests get a silhouette-to-colour reveal. A skin outranks a crest.

### Typography and copy

- **Tokens:** named type roles (`--t-display/title/body/secondary/label/numeric/button`). Menus and combat are rem-based,
  so 125% text scales everywhere, with a 12 px floor.
- **Fonts:** metric-matched fallback faces, and a wait of at most 1.5 s for fonts.
- **Copy:** sentence-case buttons with short verbs, and no mid-word breaks. The copy inventory lists every string with
  its owner and status.
- **Terms:** "bank" is reserved for Warden's Edge, hammers "store a charge", and the strike prompt says "N Attack ready".

### Content

- **Three sidegrade weapons:**

  | Weapon | Attack | Trait | Unlock |
  | --- | --- | --- | --- |
  | Bastion Lance (spear) | 11 | Edge clear: +2 armor break, once per tray | First clear of 2-4 |
  | Keystone Maul (hammer) | 10 | Exactly two lines with one piece: +3 bonus guard, once per tray; stores no charge | First clear of 3-4 |
  | Warden's Edge (greatsword) | 9 | Perfect guard: +1 Attack on your next clear (+2 if your clears gave 6+ guard) | First clear of Double Tide |

  None of them drops from chests or appears in the token catalog.
- **Three Boss Challenges:** Iron Peal unlocks after the 1-8 boss and is about armor-break planning. Crossed Thorns
  unlocks after 2-8 and is about row-and-column clears. Double Tide unlocks after 3-8 and is about sequential guard.
  - Each has an authored, solver-checked board, a loaner loadout, a rule card and a mastery goal. None of the mastery
    goals is a Perfect streak.
  - First-clear and mastery rewards are paid once. Replays record personal bests only.
  - In simulation, the planned policy with mostly-Good timing wins 73%, 78% and 73%.
- **Two earnable knight skins:**
  - Lanternguard (ivory, gold and crimson) for all 24 chapter 1 stars.
  - Ironbound (gunmetal, copper and teal) for clearing all three challenges.
- **Three boss crests:** Bell, Briar and Anchor are earned from challenge mastery. One can be shown on the profile, and
  they are cosmetic only.
- **Pursuit tiers:** "Next", "This chapter" and "Collection" appear on Home and in the Journal, each with units and the
  reward it pays. The chapter tier shows only the frontier challenge.
- **Save v5:** adds `crests`, `challenges` and `profileCrest`. Migration is idempotent and keeps the `premigration.v4`
  copy. Earned items are granted once, and owned items count as fulfilled.

### Art and audio

- **Art:** fourteen new Higgsfield sprites — three weapons, three crests, and four poses for each of the two skins. They
  were generated as edits of the base poses so the rig lines up, then processed to WebP. Weapon grips were measured from
  the alpha profiles.
- **Audio:** four new synth voices — `perk`, `skin`, `crest` and `mastery`.

## Before and after

| Capture | File |
| --- | --- |
| Home and bottom bar | `docs/screenshots/master_home_nav_before_after.jpg` |
| Bottom bar | `docs/screenshots/master_ba_bottom_bar.jpg` |
| Battle board | `docs/screenshots/master_ba_battle_board.jpg` |
| Timing scale | `docs/screenshots/master_ba_timing_scale.jpg` |
| Victory | `docs/screenshots/master_ba_victory.jpg` |
| Item reveal | `docs/screenshots/master_ba_item_reveal.jpg` |
| Journey contact sheets | `docs/journey/before/contact.jpg`, `docs/journey/after/contact.jpg` |
| Journey videos (2× speed) | `docs/journey/before/journey_2x.mp4`, `docs/journey/after/journey_2x.mp4` |

The journey script plays the real UI with an autoplayer: the best clearing move, and Perfect timing taps. The fight is
therefore the autoplayer's pace, not a human's.

Both runs complete the whole path (launch, campaign, battle, victory, chest, Twin Fangs reveal, Armory equip, next goal)
with 0 page errors. The "before" run is commit `50ed734` served from a separate worktree. Both used the same script, so
their battles differ only where the builds differ. On a static frame the board material change is subtle: the new tile
bevels and ghost states show best in motion and in the effects map in `docs/OVERHAUL_PLAN.md`.

## Independent critic

- **Findings:** the critic was an agent that built none of the work. It reviewed navigation, readability, block feel,
  content choices and victory. It logged 29 findings: 0 Blockers, 13 Major, 14 Minor, 2 Polish.
- **First re-verification:** found 5 new problems introduced by the fixes.
- **Second re-verification:** 32 of 34 items Fixed, M-01 Partially fixed, M-28 Won't fix. Two new Minor findings (N-6,
  N-7) are open.
- **Full table:** in `docs/MASTER_FINDINGS_LEDGER.md`.

## Decisions made along the way

- **Warden's Edge, first rework:** the original unused-guard trait never fired in chapters 1–3, because enemies hit
  harder than natural guard. It was changed to trigger on a Perfect guard.
  - At attack 10 it beat Gatekeeper by 18–22 points on mixed timing, so it was set to 9.
  - It fires about once per regular encounter.
- **Warden's Edge, second rework:** its unlock moved from Iron Peal to Double Tide, so a guard-timing weapon comes from
  the guard challenge. Iron Peal now pays a chest and 15 tokens.
- **Keystone Maul:** it lost the hammer charge so it is no longer Cindermaul-plus. No single attack value fits both
  chapter 3 targets, so it stays at 10.
- **Bastion Lance:** it lost the copied row-and-column perk and was raised to attack 11, within ±7 of Bellbreaker.
- **Fully guarded:** when guard covers the whole attack and no perk reads the grade, the guard prompt is skipped with a
  "Fully guarded" beat. The skip records no timing grade, so timing goals (Double Tide mastery, Good-guard contracts and
  trials) cannot be met by over-guarding.

## Honest limitations

- **Listening is unverified:** no one listened to the four new sounds or to the mix. They were checked only as code
  paths that play without errors.
- **Emulation only:** every measurement, screenshot and recording comes from headless Chromium with device emulation on
  a Linux container. No physical phone was used.
  - Frame times reflect main-thread work only; there is no GPU compositor.
  - The 4× CPU throttle approximates script cost on a low-end phone, not raster or image decode.
  - Slow-network boot to a usable app takes about 11 s, driven by bundle and art size.
- **Simulations are synthetic:** balance comes from scripted policies, 40 runs per cell (about ±14 points), not real
  players.
- **Accepted residuals:**
  - M-01: Keystone Maul is still 32 points above Cindermaul on 3-6 with mixed timing (55% vs 23%). It is level on 3-8.
  - M-28: the victory crest flourish is a generic star shield, not region or boss art.
- **Open Minor findings:**
  - N-6: at 320 px with 125% text, the compact Home goal list truncates titles and hides the reward line (it is still
    in the spoken label and the Journal).
  - N-7: at the start of a boss fight at 320 px, a chip explainer can overlap the boss-intro toast.
- **Nav dot state:** the "seen" state lives in localStorage (`ironvale.navSeen`), not the save, so it does not follow a
  save export.
- **Journey pace:** the recordings use an autoplayer, so fight length and pacing are not a human's.
