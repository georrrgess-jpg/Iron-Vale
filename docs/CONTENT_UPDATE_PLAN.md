# Content update plan (December 2026)

Goal: mass improvements across gameplay, animation, rewards/items presentation, a new mode, and long-term pull.

## Workstreams (run in parallel, disjoint file ownership)

| # | Stream | Owns | Key outcomes |
|---|---|---|---|
| 1 | New mode: Gauntlet-style climb | `src/core/run.ts`, `src/ui/screens/climb*.ts`, climb css, small hooks in combat.ts (params + end routing) | Roguelite run of escalating fights, pick 1 of 3 boons between floors, run-scoped relics, weekly seeded run, personal bests, run rewards |
| 2 | Gameplay depth & feel | `src/core/combat.ts`, `board.ts`, `pieces.ts`, `content/enemies.ts`, combat.ts visuals | Special blocks and enemy mechanics with clear telegraphs, combo/chain feel, new enemy behaviours, balanced via sims |
| 3 | Items & rewards presentation | new shared item/reward visual kit, `rarity.css`, victory loot, reward chips/toasts | One premium rarity language everywhere (frames, foil, glints), reward fly-to-counter, loot reveals on victory, token/coin visuals |
| 4 | Motion & screens polish | router transitions (`app.ts`), `components.ts`, Heroes, Journal, Mastery screens, navbar | Screen transitions, button feel, consistent micro-interactions, Heroes and Mastery screens brought up to the Armory standard |
| 5 | Feats & long-term pull | `src/core/feats.ts`, feats UI, one-line hooks | Achievements with tiers and rewards, collection milestones, showcase badges, economy-checked |

Afterwards: integration, full audits, a critic pass that plays the whole game, fixes, single-file build, publish.

## Shared rules

- Save fields optional and additive; `SAVE_VERSION` unchanged; cloud sync treats saves as opaque JSON.
- No dynamic `import()` in `src/`; single-file build must stay under 16.78 MB (tiny raster budget).
- Names follow `docs/NAMING_GUIDE.md`.
- Economy changes are simulated (`scripts/sim_retention.ts`) and reported.
- 12 px minimum text, 44 px targets, safe areas, 320–430 px wide, 125% text, reduced motion.
