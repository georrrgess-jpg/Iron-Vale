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
