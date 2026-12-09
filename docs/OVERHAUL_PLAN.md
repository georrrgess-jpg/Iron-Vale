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
