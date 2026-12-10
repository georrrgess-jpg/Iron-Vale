# Ironvale overhaul — plan, contracts, and acceptance checklist

This is the internal lead document for the two-update overhaul in `Ironvale_Claude_Overhaul_Prompt.md`.
Baseline: tag `v1-pre-overhaul`, screenshots in `docs/baseline/v1/` (390×844, fresh then returning save).

## 1. Baseline problem list (audited on the running build)

| ID | Sev | Problem (reproduced) | Files | Intended correction |
| --- | --- | --- | --- | --- |
| B1 | High | The timing bar shows a cream/white "Perfect" strip on top of the green zone, and the word PERFECT is printed above the bar before the player earns it. The needle is a white line, not a chevron. | `ui/screens/combat.ts` timing panel, `screens.css .tbar` | Green success scale: plum track, emerald Good band, lime Perfect band, patterns and ticks, steel chevron cursor, labels below the track. |
| B2 | High | The timing model uses closed intervals and no width caps. Two-hit defense runs both pulses in one shared sweep. There is no frame-gap recovery. | `core/timing.ts`, `core/combat.ts` | Half-open intervals; Perfect is checked first. Assist × Kite factors, capped at 450/200 ms. Sequential per-pulse prompts with a 350 ms cue and 900 ms sweep each, ≥650 ms between contacts. Frame gaps over 100 ms trigger recovery in both the render path and the input handler. |
| B3 | High | Drag: the lift is computed from the finger y, so the ghost moves while held still. There is no anchor hysteresis. Cancel, blur, and visibility paths need an audit. | `ui/screens/combat.ts` drag, `ui/board.ts` | Fixed grab offset and lift, hysteresis near cell edges, a single active pointer, and cancel/blur/visibility return the piece. |
| B4 | Med | Clear preview highlights the lines but does not show the attack/guard contribution next to the board. | combat UI | Show "+N Attack / +N Guard" at the ghost and preview the exact lines. |
| B5 | Med | Combat has dead waits between placement → timing → impact. There is no hit pause or family-specific swing, and no boss armor-crack visual. | combat UI | Anticipation, contact, and recovery per family; 40–60 ms hit pause on Perfect; armor-crack overlay stages; a short skippable phase change. |
| B6 | High | The title has no startup choreography: it is a static scene and a button. | `ui/screens/title.ts` | 1.8–2.4 s sequence: castle vista → knight settles → blade glint → logo crest → Continue. Skip is available at once; reduced motion shows the final frame. |
| B7 | Med | The UI is serviceable but flat. Controls are not uniformly ≥48 px. There are no menu transitions or press compression. | `styles.css`, `components.ts`, `app/app.ts` | Token pass, 48 px controls, 120–220 ms transitions, press compression, focus rings. |
| B8 | Med | Pursuit exists (`setPursuit`/`pursuitInfo`) but has only a goal chip on the map. There are no chapter contracts and no mastery trials. | `core/progression.ts` | Pursuit with source and token progress; three persistent chapter contracts; weapon mastery trials; Home strip plus journal. |
| B9 | Med | The balance has never been simulated. | — | Data-driven balance config; 10k-path economy sim; solver-driven play profiles. |
| B10 | Low | Layout has not been audited at 320×568. | all screens | Full overlap audit at 320×568, 360×740, 390×844 and 430×932. |

## 2. Workstreams and file ownership (Update One)

An agent must not edit a file outside its ownership. If a change is needed elsewhere, it writes the change
in its report and the lead integrates it. Each agent writes new CSS into its own stylesheet under
`src/ui/css/` and imports it from a file it owns.

| Workstream | Owns |
| --- | --- |
| **Combat & puzzle** | `src/core/timing.ts`, `src/core/combat.ts`, `src/core/board.ts`, `src/core/solver.ts`, `src/core/pieces.ts`, `src/ui/screens/combat.ts`, `src/ui/board.ts`, `src/ui/rig.ts`, `src/ui/css/combat.css`, tests `timing/combat/board.test.ts`. Combat rules in `screens.css` may be removed or moved to `combat.css`. |
| **Progression & rewards** | `src/core/progression.ts`, `src/core/save.ts`, `src/core/chest.ts`, `src/core/contracts.ts`, new `src/core/balance.ts` and `src/core/trials.ts`, `src/core/content/*`, `src/ui/journal.ts`, `src/ui/screens/rewards.ts`, new `src/ui/screens/journal.ts`, `src/ui/css/progress.css`, `scripts/sim_*.ts`, tests `progression/save/chest/campaign.test.ts` plus new tests. |
| **UI & startup** | `src/ui/styles.css`, `src/ui/screens.css` (non-combat rules), `src/ui/components.ts`, `src/ui/dom.ts`, `src/app/app.ts`, `src/ui/screens/{title,home,campaign,collection,heroes,preview}.ts`, `index.html`, `src/main.ts`, `src/ui/css/ui.css`. |
| **Art & audio (lead)** | `art/`, `public/assets/`, `scripts/process_art.py`, `scripts/build_manifest.py`, `src/game/assets.ts`, `src/game/audio.ts`. |

## 3. Shared contracts

- **Progress events.** `src/core/contracts.ts` defines `ProgressEvent` and `recordProgressEvents(save, events)`.
  - The combat screen emits events at each encounter end, won or lost, never in practice. It does so with
    `store.set(recordProgressEvents(store.save, events))`.
  - Event ids are `${txId}:${encounterIndex}:${seq}`. Recording is idempotent by id.
  - Kinds: `encounter_won`, `mission_won`, `boss_won`, `strike` (grade), `guard` (grade, one per pulse),
    `armor_break`, `multi_clear` (value = lines), `ability_used`.
- **Home pursuit strip.** `src/ui/journal.ts` exports `pursuitStrip(): HTMLElement`; Home mounts it.
  The journal is a screen registered as `'journal'` (params `{ tab?: 'pursuit'|'contracts'|'trials' }`).
- **Mastery trials.** These are launched as `app.push('combat', { trial: trialId })`. The combat screen asks
  `src/core/trials.ts` for the encounter and goal via `getTrial(id)` and `trialEncounter(id)`. On a win it
  calls `store.set(completeTrial(store.save, id, runStats))`. Trials do not emit contract events.
- **Save schema.** Only the progression workstream changes `SaveState`, `SAVE_VERSION` and migrations.
  Others ask for fields in their report.
- **Settings.** Existing keys only. A new setting goes through progression.
- **Timing API.** This is owned by combat. The UI must render from `timingView` and score from `tap`, with
  the same clock and the same intervals.
- **Design tokens.** UI owns `:root` tokens in `styles.css`; others consume `var(--…)` only.
  - Teal primary: `--teal`, `--teal-hi`. Gold reward: `--gold`, `--gold-hi`.
  - Plum surfaces: `--plum`, `--plum-hi`, `--deep`. Steel: `--steel`.
  - Radii: `--r-s 8px`, `--r-m 12px`, `--r-l 16px`.
  - Motion: `--dur-fast 120ms`, `--dur-med 180ms`, `--dur-slow 220ms`, `--ease-out`.
  - Min control height: `--hit 48px`.
- **Asset names.** Art keys follow `art/spec.json`; `img(key)` returns `''` for a missing key. Never ship a
  key that is not in `processed.json`.

## 4. Living acceptance checklist (Update One)

- [ ] Puzzle: transformed coordinates correct at every viewport; drag, cancel and release are clean; the preview equals the actual clear; no rotation; repeated input is smooth.
- [ ] Timing: green Good and brighter-green Perfect bands, one cursor, one button; the score clock equals the render clock; exact-boundary tests pass.
- [ ] Fairness: base strike kept on a miss; shield order; boss intent preserved across phases; assist widening plus pause/resume and frame-gap recovery verified.
- [ ] UI polish: before/after screenshots for startup, Home, battle, Collection and reward.
- [ ] Layout: audited states at 320×568, 360×740, 390×844 and 430×932; allowlist recorded.
- [ ] Rewards: guaranteed discoveries, eligibility, pity boundary, duplicate value, saved outcomes.
- [ ] Progression: legal-policy simulations, assumptions, outliers corrected.
- [ ] New features: pursuit, persistent contracts and mastery trials in the normal loop; one-time claims.
- [ ] Startup: sequence, Skip, real loading, fast repeat launch, reduced-motion path.
- [ ] Performance: frame-time capture, input responsiveness, memory over repeated chests and battles.

## 5. Decisions log

- The stack stays TypeScript + Vite + DOM/WAAPI. No evidence requires a canvas or engine change.
- Parallel work uses a shared working tree with strict file ownership, not separate branches, so the
  integration build stays runnable at every step.

---

# Master update (Dec 9 revision): audit and contracts

## Audit against the master prompt (what already holds vs gaps)

Already met by the overhaul and verified: green timing model and scale (§5); drag precision, clear preview and
cancellation (§4 input); combat flow and family motions (§6 partial); startup (§8); pursuit, contracts and trials (§9
features); loot reveal and honest odds (§10); adaptive music and SFX (§16–17, listening unverified); layout audits;
the critic ledger (25 findings, all fixed).

| ID | Gap | Severity | Owner |
| --- | --- | --- | --- |
| M1 | Bottom bar is a generic 4-tab row with line icons. It needs a 5-destination illustrated bar (Home, Campaign, Armory, Heroes, Journal) with states, and Journal is still a pushed screen. | P1 | Shell |
| M2 | No route stress or warm-switch measurements (§7, §18) | P1 | Shell |
| M3 | Block material is flat; there is no invalid-ghost cross or broken outline (§4) | P2 | Battle |
| M4 | Victory is a set of separate panels; it needs one grouped summary with the next goal, Continue and Equip (§6) | P2 | Battle |
| M5 | No typography or copy inventory pass, no named type roles, inconsistent tabular numerals (§7) | P2 | Shell |
| M6 | Content: no Boss Challenges, no new sidegrade weapons, no new earnable skins, no crests (§9) | P1 | Content + Battle + Shell |
| M7 | Pursuit panel lacks a short, chapter and long goal split (§9 content) | P2 | Content + Shell |
| M8 | No player-journey recording (§18) | P2 | Lead |

## Shared contracts (lead-owned; dependents code against these)

**Asset keys (lead generates):**
- Weapons: `wpn_bastion_lance`, `wpn_keystone_maul`, `wpn_wardens_edge`.
- Skins: `garrick_ironbound_{idle,battle,attack,guard}`, `garrick_lanternguard_{idle,battle,attack,guard}`.
  The rig resolves these from skin id `garrick_ironbound` / `garrick_lanternguard`.
- Crests: `crest_bell`, `crest_briar`, `crest_anchor`. `img(key)` returns '' until processed; render nothing in that case.

**New weapons (rules in `src/core/combat.ts`, data in `content/items.ts`; all rare sidegrades):**
- `bastion_lance` (spear): when a natural clear includes row 0 or 7 or col 0 or 7, +2 armor-break points added to that
  clear's break amount in the same armor calculation. Once per tray. No extra strike. Against no armor it does nothing.
- `keystone_maul` (hammer): when one placement clears exactly two natural lines, +3 bonus guard, once per tray. Bonus guard
  sits above the natural cap and expires after the current enemy response. It is tracked separately (`bonusGuard`), so
  `wardens_edge` cannot read it.
- `wardens_edge` (greatsword): after a non-interrupted, nonlethal enemy response,
  `unusedNatural = max(0, naturalGuard - announcedTotal)` before timing mitigation and before bonus guard. Bank
  `min(2, floor(unusedNatural/3))` strike units. They are added only if the next tray produces a natural-clear attack, and
  ordinary timing applies once. The bank expires at the end of the next turn and is cleared at encounter end. A new bank
  is only created when no bank is pending. Nothing is recursive.
- Family perks still apply (greatsword ×2 break on multi-line, hammer charge, spear row+col). Stack order is documented in
  `docs/Ironvale_Game_Design.md`.
- Unlocks (deterministic): Bastion Lance on the first clear of 2-4; Keystone Maul on the first clear of 3-4; Warden's Edge on
  the first clear of Boss Challenge 1 (`chal_bell`). If a slot is already taken, the content owner picks the nearest free
  milestone and documents it.

**Boss Challenges (`src/core/challenges.ts`):**
- `CHALLENGES: ChallengeDef[]`, with ids `chal_bell` (after c1m8, armor-break planning), `chal_briar` (after c2m8,
  simultaneous row and column clears) and `chal_anchor` (after c3m8, sequential Guard timing).
- `ChallengeDef = { id, bossMissionId, title, lesson, ruleCard: string[], loadout: { hero, weapon, skin?, maxHp },
  masteryGoal: { text }, firstClearReward: Reward[], masteryReward: { kind: 'crest'|'skin', id } }`
- `challengeUnlocked(save, id): boolean`, `challengeLockText(id): string`.
- `challengeEncounter(id, save) → { encounter, loadout, maxHp, board? }`. Encounters use authored patterns and a tested
  starting board.
- `completeChallenge(save, id, result: { won, stats, turns, hpLeft }) → { save, firstClear, mastery, rewards, personalBest }`.
  This is idempotent: replays update only personal bests and pay nothing.
- `challengeRecord(save, id) → { cleared, mastered, bestTurns?, bestHp? }`
- Combat launches with `app.push('combat', { challenge: id })`. Challenges reset HP on entry, consume nothing and emit no
  contract events or campaign mastery XP.
- `garrick_ironbound` is granted once all three challenges are first-cleared. The crests are the three mastery rewards.

**Skins:**
- `garrick_lanternguard`: source `milestone`, earned by all 24 stars in Chapter 1.
- `garrick_ironbound`: source `challenge`, earned by clearing all three Boss Challenges.

**Save v5:** `save.crests: string[]`, `save.challenges: Record<id, ChallengeSave>`, `save.profileCrest?: string`.
The migration grants already-met milestone entitlements once (for example, Lanternguard when chapter 1 is fully starred,
or a new weapon whose first clear has already happened). It never duplicates owned items.

**Pursuit tiers:** `pursuitTiers(save) → { short: Goal, chapter: Goal, long: Goal }`, where
`Goal = { title, detail, progress: [n, of], action?: { label, route, params } }`.
- short: the next contract or selected pursuit.
- chapter: stars, contracts or the challenge for this chapter.
- long: collection, crests and skins.

**Navigation:** tabs `home | campaign | armory | heroes | journal`.
- The `collection` route stays an alias of `armory`, keeping filters.
- Settings stays a gear in the top bar of Home and Heroes.
- The bar is hidden in combat and in full-screen reward sequences.

## Battle effects map

Each committed core event owns exactly one visual and one audio result. The feedback is started from the code
path that commits the event (`commitPlace`, `runStrike` after `resolveStrike`, the per-pulse `onPulse` callback,
`runEndTurn`), never from a render, so it plays once. The table lists what plays and why it cannot repeat.
Pure rules: `src/ui/battle_fx.ts`, tested in `tests/battle_fx.test.ts`.

| Committed event | Visual | Audio (src/game/audio.ts) | Plays once because |
| --- | --- | --- | --- |
| Pickup | The piece lifts (75 ms) with a teal focus ring. The source slot dims. | `pick` | Pointer-down on a slot; only one drag can be active. |
| Valid hover | The ghost shows the exact footprint as a translucent fill with a border. The lines that will clear are marked, with a gain badge. | `tick` (once per new anchor) | The ghost key is cached, so it redraws only when the anchor changes. |
| Invalid hover | Dashed (broken) footprint outline, and a small cross on each occupied cell that blocks the drop. The lifted piece desaturates and turns about 50% translucent (no cross of its own). | — | Same ghost cache. |
| Invalid release / cancel | Returns to the slot (130 / 110 ms); the slot pulses once (`recover`, 140 ms). | `invalid` (release only) | `finish()` runs once per drag; cancel paths consume nothing. |
| `placed` | The placed cells snap (`settle`, 90 ms). | `place` | Fired in `commitPlace`, which is guarded by `committing`. |
| `cleared`, 1 line | Directional sweep (170 ms). Up to 4 fragments fly into Attack, and up to 3 into Guard when guard was added. Each counter bumps once (220 ms). | `clear` | Per `cleared` event in `commitPlace`. A counter bumps only when its committed value rises. |
| `cleared`, 2+ lines | The same sweep with more fragments (6 + 4), plus a board-rim accent: mint for 2 lines, gold for 3+. | `clear2` | As above. |
| Good strike | Clean family arc (greatsword arc, twin pair, hammer slam, spear thrust, bow trail) and a short result chip. | `good`, then `sfxHit(family, 'good')` | `onPulse` fires once per pulse (`timing.seen`). `animateStrike` runs once, after `resolveStrike`. |
| Perfect strike | Family arc at 115 % plus a sharper lime signature slash, a 50 ms hit pause and a light flash. | `perfect`, then `sfxHit(family, 'perfect')` (ducks music) | As above. The hit pause is presentation only (damage is already committed). |
| Miss strike | Normal impact with a "Base damage" label and an Early/Late hint. | `tap`, then `sfxHit(family, 'miss')` | As above. |
| Good guard | Shield contact with a teal ripple. | `guard` | `onPulse`, once per scored pulse (sequential timeline). |
| Perfect guard | Shield contact with a compact expanding lime crest. | `guardPerfect` | As above. |
| Guard miss / hit | A hit flash on the hero and a "Hit" pop. | `hurt` | As above. |
| Fully guarded (covered) | No guard prompt: the enemy lunges, a shield ripple and a "Fully guarded" label. Core resolves it with `resolveDefense(..., [], { covered: true })`: 0 damage, no grades recorded, so timed-guard goals, contracts and trials do not move. Warden's Edge (no pending bank) keeps the prompt, labelled "Perfect guard banks Attack". | `guard` | `runDefense` runs once per response; the beat replaces the prompt. |
| Armor break | Crack stages resolve into the shatter sprite, plus 7 shards that fall away. The core glow shows the exposed state, and the plate reads "Armor broken". | `armorBreak` | The `strike` event with `armorBroken && !before.armorBroken`, so the break state and the damage arrive in one event. |
| Boss phase (`phaseStart`) | A pose change (the boss rears up and settles), an ember arena accent, and a persistent ember rim in later phases. Banner with the next notice (skippable once seen). | `phase` | In the `runEndTurn` event loop. The banner is skippable only after the phase has been seen once (a `seen:phase` flag). |
| Lance edge break (`perk`, Bastion Lance) | Break fragments jump from the cleared cells to the armor bar, which flashes. The perk label rises from the counters. | none (uses `clear`) | `perk` event in `commitPlace`. The core grants it once per tray. |
| Maul bonus guard (`perk`, Keystone Maul) | A dashed steel-and-gold `+3` chip appears next to Guard (separate from natural guard). After the enemy response, a "Bonus guard +3 expired" label replaces it. | none | The chip is drawn from `bank.bonusGuard`, so a reload shows it without replaying the pop. |
| Warden bank (`perk`, Warden's Edge) | A violet `+N next` marker next to the counters; it reads `+N now` on the turn it is usable. When the first clear uses it, the marker flies into Attack. | none | The marker is drawn from `state.wardenBank`; the fly animation plays only on the `perk` event that consumes the bank. |
| Enemy damage | The hero and the background shake (the HUD, board and buttons never move). Red flash, and a damage number. | `hurt` | `settleEnemyAttack` runs once after `resolveDefense`. |
| Victory | The enemy fades (combat), then the hero settles, a crest flourishes with a glint, and ONE grouped summary card appears. Skip, or a tap on the scene, finishes on the same card. | `victory` (in combat), then `glint` | `completeMission` commits the rewards before `app.replace('victory')`. Skip only finishes animations. |
| New skin / crest | A large silhouette that resolves into colour, then a material glint. A skin shows the hero wearing it. | `glint` | Built once by `revealBlock` when the summary or result is created. |

Safeguards:
- Particles are capped at 24 alive at once (`MAX_PARTICLES`).
- Reduced motion turns off sweeps, fragments, shards, slashes, ripples, accents and the shake, and gives instant results.
- Reduced flash (`settings.flash` off) skips the screen flashes and softens actor hit flashes.
- Shake moves only the arena background and actors, and only when `settings.shake` is on.
- No label, number, particle or lifted piece covers the active timing target: perk labels sit on one line inside the arena, above its floor, not over the board, counters or HP plates. `scripts/combat_audit.cjs` checks this (`fx-cover`).
- Pause and backgrounding freeze the timing clock, and no committed effect replays on resume.
- After a reload, effects are not replayed. Resume continues from the committed state (`pendingTiming` keeps resolved pulses).

**Boss Challenge persistence:** a challenge is not saved as an `activeEncounter`, so a reload returns to the normal
start flow and the challenge restarts fresh from its panel. Only `completeChallenge()` writes the result, and it pays first-clear
and mastery rewards once. A challenge emits no contract events, ignores campaign mastery multipliers and consumes nothing.
