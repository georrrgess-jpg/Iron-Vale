# Ironvale balance report (progression overhaul, save v4)

This report has two parts that answer different questions and use different models. Keep them separate.

- **Part A, economy simulation** (`scripts/sim_economy.ts`): how fast rewards arrive. It runs the shipped core reward code and makes fixed assumptions about fight outcomes.
- **Part B, combat simulation** (`scripts/sim_combat.ts`): how hard fights are. It plays real fights through the public combat API (`createCombat`, `place`, `useAbility`, `breakout`, `resolveStrike`, `resolveDefense`, `endTurn`) using scripted solvers.

Neither part is a player study, and no players were tested. Minutes, retention and how a fight "feels" still need playtests.

All tunable numbers live in `src/core/balance.ts`. Content files read from it. The combat rules in `src/core/combat.ts` were not changed by this workstream.

---

## Part A: Economy simulation

**Command:** `npx tsx scripts/sim_economy.ts 10000` (master seed 20261209; 10,000 independent paths per ruleset; about 200 s).

### Assumptions

- Each path plays the campaign in order and replays when a mission fails. Failure chances per attempt are standard 5%, challenge 12% and boss 30%, taken roughly from the combat simulation's planned / mostly-Good profile.
- Minutes per attempt: standard 3.5, challenge 4, boss 4.5.
- The path opens every chest at once.
- Equip and Play: the path always equips the newest weapon.
- The path buys the cheapest pursuit it can afford, then the next.
- The path claims every claimable contract.
- Each unlocked trial is attempted once per mission until it is cleared, with a 60% success chance.
- **v3** means the rules before this overhaul (no contracts, no trials, no chapter bounty). **v4** means contracts, trials and bounty are on.
- Both rulesets use the same seeded chest and behaviour streams, so the differences come from the rules, not from luck.
- A **meaningful unlock** is a new weapon or skin, a mastery level, a purchase, or a contract or trial reward that grants an item or mastery.
- **Lucky / median / unlucky** are the 10th, 50th and 90th percentiles across paths.

### Results

| Metric (lucky / median / unlucky) | v3 before | v4 after |
| --- | --- | --- |
| Mission attempts per meaningful unlock | 1.6 / 1.7 / 1.8 | **1.3 / 1.3 / 1.4** |
| Meaningful unlocks over the campaign | 54 / 52 / 50 | **69 / 67 / 65** |
| Attempts to 5th meaningful unlock | 5 / 8 / 10 | **1 / 2 / 3** |
| Attempts to 15th meaningful unlock | 16 / 18 / 22 | **8 / 9 / 10** |
| Longest run of attempts with no visible progress (unlock, purchase or claim) | 7 / 9 / 11 | **6 / 7 / 9** |
| Longest run of attempts with no meaningful unlock | 6 / 8 / 10 | 7 / 8 / 10 |
| Longest dead-chest streak (no new item, no mastery level) | 8 / 12 / 17 | 12 / 16 / 22 (see note) |
| Minutes to first new usable weapon | 3.5 | 3.5 |
| Catalog purchases | 12 / 11 / 11 | 17 / 16 / 15 |
| Items owned at end (of 39 tradeable) | 38 | 38 |
| Campaign hours (estimate) | 5.4 / 5.6 / 6.0 | 5.7 / 6.0 / 6.4 |
| Duplicate share of chest results | 90.9% | 96.1% |
| Contracts claimed / trials cleared (median) | 0 / 0 | 24.9 / 7 |

Per chapter, the median number of attempts per meaningful unlock:

| Chapter | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| v3 | 1.1 | 1.1 | 2.3 | 1.3 | 2.3 | 1.5 | 2.3 | 1.3 | 3.0 | 3.3 |
| v4 | 0.5 | 0.8 | 1.8 | 1.3 | 2.3 | 1.3 | 2.3 | 1.3 | 4.0 | 4.0 |

### Notes

- **Dead-chest streaks are longer in v4, and that is expected.** Contracts, trials and purchases now deliver items that chests used to deliver. The collection fills sooner, so more chest results are duplicates. Duplicates still give mastery and tokens, and the "no visible progress" streak, which is what the player actually feels, got shorter.
- **Chapters 9–10 are thin in both versions.** By then the player owns about 37 of 39 items, so little is left to unlock. A future content or reward pass would need new late-game items or sinks; balance numbers alone cannot fix this.
- Chest odds, pity (`PITY_LIMIT`), prices and duplicate conversion are unchanged from v3. A pursuit never changes odds.

### Update: owned starter excluded from chests (critic finding F-12)

**Change** (`src/core/chest.ts`, `STARTER_WEAPONS`). An owned starter weapon (Gatekeeper) is no longer eligible in Victory Chests. In chapters 1 and 2 it was the only Common item, so 55% of chest opens were a Gatekeeper duplicate while Home advertised a legendary. With no eligible Common, the existing empty-tier rule moves the Common weight proportionally onto the other tiers. Chapter 1–2 chests now roll Rare 66.7%, Epic 26.7% and Legendary 6.7%. From chapter 3, Harbor Hooks is the Common, so the published 55 / 30 / 12 / 3 weights apply unchanged. The weights in `balance.ts`, the pity rule, prices and duplicate conversion are unchanged, and no item or art was added. The odds screen and the mission previews read the same `computeOdds`, so the disclosed numbers already include this change. Home and the preview now say, for example, "Chance at Dawnspike 6.7%" instead of featuring the legendary alone.

**Chapter 1 chest opens.** This is a direct measurement with Twin Fangs and Gatekeeper owned, 20,000 accounts × 7 opens, measured with the script in the WP-B scratchpad.

| | Before | After |
| --- | --- | --- |
| Opens that are the starter (Gatekeeper) | 55.6% | **0%** |
| Opens that are any duplicate | 71.0% | 50.4% |
| Rare / Epic / Legendary share | 29.4 / 12.0 / 3.0% | 67.3 / 26.2 / 6.5% |

**Economy simulation.** The command was `npx tsx scripts/sim_economy.ts 2000`, run before and after the change on the same working tree and seeds. Medians are shown, with lucky / unlucky in brackets where they moved.

| Metric | v3 before → after | v4 before → after |
| --- | --- | --- |
| Meaningful unlocks over the campaign | 52 → 54 | 67 → 68 |
| Attempts to 5th meaningful unlock | 8 (5–10) → 5 (4–7) | 2 → 2 |
| Attempts to 15th meaningful unlock | 18 (16–22) → 18 (16–20) | 9 (8–10) → 8 (6–10) |
| Longest dead-chest streak | 12 → 12 | 16 (12–22) → 15 (11–21) |
| Chapter 1 attempts per unlock | 1.1 → 0.9 | 0.5 → 0.5 |
| Catalog purchases | 11 → 11 | 16 → 15 |
| Duplicate share of chest results | 90.9% → 90.7% | 96.1% → 95.5% |
| Campaign hours, items owned at end | unchanged | unchanged |

The effect is small and front-loaded: early chests stop paying out Gatekeeper mastery and start paying out chapter 1 items, so the first unlocks arrive sooner. Later chapters are within run-to-run noise. Over the whole campaign, Epic+ results come slightly sooner in chapters 1–2, so the ten-opening guarantee triggers less often there.

---

## Part B: Combat simulation

**Command:** `npx tsx scripts/sim_combat.ts 40 --missions <ids> --json <file>`. Each cell (mission × weapon × policy × timing) runs 40 seeded missions (base seed 20261209). Hero HP carries across a mission's encounters.

### How the simulated player plays

- **Policies:**
  - `greedy`: one-step best placement.
  - `planned`: beam search over tray orders, with a model of each weapon family's perks.
  - `setup`: favours near-complete lines.
- **Timing profiles** (chance of a Perfect / Good strike or guard; the rest are Misses):
  - `mostlyGood`: 15 / 65
  - `mixed`: 8 / 42
  - `mostlyMiss`: 3 / 17
- **Placements:** every placement goes through the real `place()`. Illegal placements: 0 in every cell.
- **Other behaviour:**
  - Garrick's Brace is used against hits of 12 or more.
  - Breakout is taken when the board jams.
- **Time estimate:** 15 s per turn.
- **Weapon choice:** for each mission, the newest weapon the campaign guarantees by then, plus the newest hammer.
- **Sample:** all of chapter 1 plus every boss (cXm8).

**Limitation:** `greedy` jams far more often than a person would, because it has no lookahead. Treat it as a floor, not as a typical player. `planned` with `mostlyGood` is the closest stand-in for an engaged player.

### Changes made (all in `src/core/balance.ts` and `src/core/content/enemies.ts`)

| Knob | Before | After | Why |
| --- | --- | --- | --- |
| `ENEMY_HP_PER_CHAPTER` | 0.06 | 0.02 | Later bosses were 0% winnable with their signature non-hammer weapons. |
| `ENEMY_DAMAGE_PER_CHAPTER` | 0.07 | 0.03 | Same as above. |
| `BOSS_HP_FACTOR` / `BOSS_DAMAGE_FACTOR` | 1 / 1 | 0.9 / 0.9 | Brings the chapter 1 boss with Twin Fangs into the 60–80% band. |
| `ELITE_DAMAGE_FACTOR` | 1.1 | 1.2 | Keeps elites distinct from standard fights after the flatter scaling. |
| Hammer `baseAttack` (cindermaul / anchorfall / kingsforge / thunderpeal) | 11 / 12 / 12 / 12 | 8 / 9 / 9 / 9 | Reduces the hammer lead. Not enough on its own (see below). |
| Duchess (2-8) thorns | every 2, deadline 10 | every 3, deadline 6 | 2-8 was 0% for every weapon. |
| Furnace King (5-8) base HP | 300 | 250 | 5-8 was 0% with Lantern Lance. |

### Results (win %, 40 runs per cell)

"All-policy avg" averages all nine policy × timing cells. "Min" is estimated minutes for planned / mostlyGood.

| Mission | Weapon | Before: all-policy avg | Before: planned good | After: all-policy avg | After: planned good | After: planned mixed | After: greedy mixed | Min |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1-1 | Gatekeeper | 93% | 100% | 93% | 100% | 100% | 80% | 3.0 |
| 1-2 | Twin Fangs | 83% | 100% | 83% | 100% | 100% | 50% | 4.3 |
| 1-3 | Twin Fangs | 83% | 100% | 83% | 100% | 100% | 50% | 4.3 |
| 1-4 | Twin Fangs | – | – | 84% | 100% | 100% | 55% | 4.3 |
| 1-5 | Twin Fangs | – | – | 83% | 100% | 100% | 50% | 4.3 |
| 1-6 (elite) | Twin Fangs | – | – | 56% | 100% | 88% | 13% | 5.0 |
| 1-7 (elite) | Twin Fangs | – | – | 54% | 93% | 83% | 10% | 4.8 |
| 1-4 … 1-7 | Cindermaul | 93–96% | 100% | 84–91% | 100% | 100% | 50–75% | 2.5–3.0 |
| **1-8 boss** | **Twin Fangs** | **1%** | **10%** | **25%** | **73%** | 30% | 0% | 4.3 |
| 1-8 boss | Cindermaul | 86% | 100% | 82% | 100% | 100% | 45% | 2.8 |
| 2-8 boss | Bellbreaker | 0% | 0% | 22% | 60% | 33% | 0% | 4.1 |
| 3-8 boss | Rosethorn Pike | 7% | 15% | 60% | 98% | 85% | 10% | 3.8 |
| 4-8 boss | Anchorfall (hammer) | 71% | 100% | 79% | 100% | 100% | 38% | 2.6 |
| 5-8 boss | Lantern Lance | 0% | 0% | 16% | 43% | 13% | 0% | 4.1 |
| 6-8 boss | Kingsforge (hammer) | 30% | 80% | 78% | 100% | 100% | 38% | 2.6 |
| 7-8 boss | Mirrorbrand | 0% | 0% | 1% | 5% | 0% | 0% | 4.3 |
| 8-8 boss | Crownmaw Fangs | 0% | 0% | 6% | 23% | 3% | 0% | 3.8 |
| 9-8 boss | Thunderpeal (hammer) | 16% | 45% | 77% | 100% | 98% | 30% | 2.3 |
| 10-8 boss | Queen's Kiss | 0% | 0% | 12% | 38% | 13% | 0% | 3.1 |

Before-run gaps ("–"): the baseline run sampled only Cindermaul for 1-4 to 1-7.

The after runs also include other non-hammer weapons:

- 4-8 with Rosethorn: 83% planned good.
- 5-8 and 6-8 with Lantern Lance: 43–45%.
- 9-8 with Crownmaw: 60%.

Each later boss also has a hammer row, at 70–100% planned good.

### Against the target bands

- **Intro missions (target 80–95%).**
  - 1-1 to 1-5 average 83–93% across all policies and timings. Inside the band.
  - The 1-6 and 1-7 elites with Twin Fangs average 54–56%. They are inside the band only for `planned` play (83–100%). They read as the chapter's skill check. If playtests find them too steep, lower `ELITE_DAMAGE_FACTOR` back to 1.1.
- **Chapter 1 boss (target 60–80%).**
  - Twin Fangs, planned / mostlyGood: 73%. Inside the band.
  - The all-policy average is 25%.
  - Cindermaul: 100%. Outside the band (see the hammer finding).
- **Later bosses.** They improved from 0% to 5–98% (planned good) for signature non-hammer weapons. Bosses 5, 7, 8 and 10 are still well below 60% for non-hammer weapons. Mirrorbrand at 7-8 (5%) is the clearest outlier.

### Key finding for the combat owner: hammers are overtuned by a rule, not a number

The `planned` solver gets about 1.5 strike units per tray with most families and about 3.1 with hammers, because of the hammer charge rule in `src/core/combat.ts`. Cutting hammer attack from 11–12 to 7 still left Cindermaul at 100% against the chapter 1 boss. No balance number can close this gap without making non-hammer fights unwinnable or hammers useless. The charge rule itself needs a cap or a slower build-up, and that code is owned by the combat workstream.

After that fix, chapter scaling and `BOSS_*_FACTOR` should be re-run against non-hammer signatures. Command: `sim_combat.ts 40 --missions c5m8,c7m8,c8m8,c10m8`.

### Caveats

- 40 runs per cell gives about ±15 points of 95% interval near 50%. The ordering is reliable; single-digit differences are not.
- These runs used the combat code as it stood at 21:05 UTC on 2026-12-09. Later combat changes would shift the numbers.
- Minutes = turns × 15 s, which is an estimate, not a measurement.
- The trial encounters (`TRIAL_ENEMIES`) were not run through the solver. They are tuned by hand to be short fights.

## Update Two re-run (F-16): hammer rule and boss trims

These runs use the current rules: `HAMMER_MAX_CHARGES = 1`, released at most once per tray; hammer attack
Cindermaul 6, Anchorfall/Kingsforge/Thunderpeal 8; and `BOSS_HP_BY_CHAPTER` {7: 0.82, 8: 0.9, 10: 0.9}.
30 runs per cell, seed base 20261209, `npx tsx scripts/sim_combat.ts 30 --missions …`. Policy is "planned" (pruned beam
search) and timing is "mostlyGood". With 30 runs per cell, a figure near 50% has a margin of about ±18 points.

| Boss | Weapon | Before (hammer max 2, no trim) | After |
| --- | --- | --- | --- |
| 1-8 Bell Tyrant | Twin Fangs | 73% | 73% |
| 1-8 Bell Tyrant | Cindermaul (hammer) | 100% | **70%** (mixed timing 20%) |
| 2-8 | Bellbreaker / Cindermaul | 60% / — | 53% / 47% |
| 5-8 | Lantern Lance / Anchorfall | 43% / — | 43% / 73% |
| 7-8 | Mirrorbrand / Kingsforge | 5% / — | **37%** / 87% |
| 8-8 | Crownmaw Fangs / Kingsforge | 23% / — | **50%** / 83% |
| 10-8 | Queen's Kiss / Thunderpeal | 38% / — | **57%** / 60% |

**Probe:** the hammer's dominance came from its charge rule, not its attack value. With charges disabled, Cindermaul fell to
10% on 1-8; one charge per tray at attack 8 still gave 100%; lowering its attack to 6 gave 70%.

The chapter 1 boss is now inside the 60–80% band for both representative weapons. Bosses 2, 5 and 7 remain below
60% for some non-hammer weapons. The sims use no mastery attack bonus (up to +10% in play), which narrows these gaps.
They remain open balance items for playtesting, not defects.

## Master update (Dec 9): sidegrade weapons and Boss Challenges

All runs use the solver-driven harness `scripts/sim_combat.ts` with legal placements only: every move goes through `place()`, and `illegal` was 0 in every cell. They use Garrick, mastery 0 and 40 runs per cell, with base seed `20261209` and per-run seeds `mixSeed(20261209, i*7919+13)` (i = 0..39). These are synthetic profiles, not player predictions. The new numbers are in `src/core/balance.ts` (`LANCE_EDGE_BREAK`, `MAUL_BONUS_GUARD`, `WARDEN_*`, `CHALLENGE_*`, `WEAPON_ATTACK`).

Commands:
`npx tsx scripts/sim_combat.ts 40 --missions c2m5,c2m6,c2m8 --weapons bastion_lance,wardens_edge,gatekeeper,bellbreaker,cindermaul --policies planned --timings mostlyGood` (and `mixed`), the same for `c3m5,c3m6,c3m8` with `keystone_maul,cindermaul,rosethorn_pike,bellbreaker`, and `npx tsx scripts/sim_combat.ts 40 --challenges chal_bell,chal_briar,chal_anchor --policies planned,greedy --timings mostlyGood,mixed`.

### Sidegrades against the guaranteed gear of their region (planned policy, win %)

Region 2 (Bastion Lance from 2-4; Warden's Edge from the Bell challenge). The guaranteed gear at that point is Gatekeeper, Twin Fangs, Cindermaul and Bellbreaker.

| Mission | Timing | Bastion Lance (10) | Warden's Edge (9 → 10) | Gatekeeper | Bellbreaker | Cindermaul |
| --- | --- | --- | --- | --- | --- | --- |
| c2m5 | mostlyGood | 100 | 100 → – | 100 | 100 | 100 |
| c2m5 | mixed | 98 | 95 → – | 100 | 100 | 95 |
| c2m6 (elite) | mostlyGood | 83 | 45 → 75 | 75 | 85 | 63 |
| c2m6 (elite) | mixed | 55 | 15 → 40 | 40 | 53 | 20 |
| c2m8 (boss) | mostlyGood | 83 | 18 → 45 | 45 | 60 | 48 |
| c2m8 (boss) | mixed | 35 | 0 → 13 | 13 | 33 | 3 |

Region 3 (Keystone Maul from 3-4). The guaranteed gear adds Rosethorn Pike.

| Mission | Timing | Keystone Maul (6) | Cindermaul (6) | Rosethorn Pike | Bellbreaker |
| --- | --- | --- | --- | --- | --- |
| c3m5 | mostlyGood | 100 | 100 | 100 | 100 |
| c3m5 | mixed | 100 | 100 | 100 | 100 |
| c3m6 (elite) | mostlyGood | 80 | 70 | 100 | 90 |
| c3m6 (elite) | mixed | 33 | 23 | 83 | 58 |
| c3m8 (boss) | mostlyGood | 93 | 90 | 98 | 85 |
| c3m8 (boss) | mixed | 73 | 58 | 85 | 70 |

Before and after: the only change made from measurement is Warden's Edge base attack, from 9 to 10. At 9 it was clearly worse than Gatekeeper (c2m6 45% vs 75%, c2m8 18% vs 45%). The other two kept their starting values.

Reading:
- **Bastion Lance** sits beside Bellbreaker, the epic signature weapon of the same point in the campaign: c2m6 83/55 vs 85/53. It does best on the armored boss (c2m8 83%) and gives no help against unarmored foes. Edge planning changes placements, but it is not a required upgrade.
- **Keystone Maul** is a few points above Cindermaul, because it has the same hammer rule plus the two-line bonus guard. It stays below Rosethorn Pike, the guaranteed weapon of that region, on every mission. Its rules are a superset of Cindermaul's (same attack, same rarity), so against Cindermaul alone it is an upgrade. Against the region's guaranteed best it is a sidegrade.
- **Warden's Edge** at 10 matches Gatekeeper exactly in every cell measured. **Finding for the lead:** under the contract formula a bank needs natural guard (max 9) to exceed the announced total by at least 3. That happens only against attacks of 6 or less. Regular attacks in chapters 1–3 are 8–18, so the bank fires almost only on 0-damage intents. In current content it is effectively a Gatekeeper. Making it a real choice needs a contract change, for example comparing against per-pulse damage or including Brace, which I have not made. The formula is implemented exactly as specified.

### Boss Challenges (40 runs per cell; HP reset to 120 on entry; loaner loadout)

| Challenge | Weapon | Policy | mostlyGood win % (mastery %) | mixed win % (mastery %) | Median turns / est. min (mostlyGood) |
| --- | --- | --- | --- | --- | --- |
| chal_bell | Gatekeeper | planned | 73 (45) | 25 (18) | 18 / 4.6 |
| chal_bell | Gatekeeper | greedy | 0 | 0 | – |
| chal_briar | Rosethorn Pike | planned | 78 (18) | 58 (18) | 15 / 3.8 |
| chal_briar | Rosethorn Pike | greedy | 23 (3) | 10 (3) | 15 / 3.8 |
| chal_anchor | Anchorfall | planned | 73 (70) | 23 (5) | 13 / 3.3 |
| chal_anchor | Anchorfall | greedy | 5 (5) | 0 | 15 / 3.8 |

Tuning history:
- chal_bell went from HP 300 / damage ×1.0, which gave 30% planned+mostlyGood, to 250 / ×0.85 (100%), and finally to 280 / ×0.95 (73%).
- chal_anchor went from damage ×1.0 (88%) to ×1.05 (73%).
- chal_briar was unchanged (78%).
- The mastery goals moved from "break armor 3 times" (met on every Bell win) to "cancel 2 Great Tolls", and from 8 to 12 to 15 Good guards on Anchor (met on most mostlyGood wins, 5% at mixed timing).

All three planned+mostlyGood results land in the 60–85% target. Estimated durations are 3.3–4.6 minutes at 15 s per turn. Greedy play mostly fails: these encounters are meant to reward planning, and the greedy policy jams on the authored boards (2–6 jam losses per 40). Sample-size caveat: at 40 runs, a 95% interval is about ±14 points.

### Addendum: Warden's Edge rule confirmation (lead decision, Dec 9)

The lead specified `unused = max(0, naturalGuard − announced incoming)`, with a no-damage intent counting as 0. That is the rule already implemented (`resolveDefense` passes `intent.damage`, which is 0 for gather or charge intents), so combat behaviour is unchanged. New tests cover the 0-damage and small-attack cases. The harness now counts bank events (`banks/enc`, `used/enc`, `expired/enc`).

Re-run (40 runs, planned, seeds as above, Warden's Edge attack 10):

| Mission | Timing | Warden's Edge | Gatekeeper | Bastion Lance | Banks per encounter (used / expired) |
| --- | --- | --- | --- | --- | --- |
| c2m5 | mostlyGood | 100 | 100 | 100 | 0.00 (0 / 0) |
| c2m5 | mixed | 100 | 100 | 98 | 0.00 |
| c2m6 | mostlyGood | 75 | 75 | 83 | 0.00 |
| c2m6 | mixed | 40 | 40 | 55 | 0.00 |
| c2m8 | mostlyGood | 45 | 45 | 83 | 0.00 |
| c2m8 | mixed | 13 | 13 | 35 | 0.00 |

chal_bell (Gatekeeper loaner) is unchanged: 73% / 25% for planned with mostlyGood / mixed timing.

The bank fired 0 times in 240 chapter 2 mission runs (480 encounters). As a check, the counter works: against the practice dummy, whose "Wobble" deals 0, it records 3.3 banks per encounter, all used. The cause is the content. The announced attacks in chapters 1–3 are {0, 5, 6, 8–19}, and the 0, 5 and 6 values occur only on the chapter 1 tutorial Novice Cultist. No chapter 2 intent is ≤ 6, which is what 9 natural guard needs to leave 3 unused. The lead's targets hold (within ±15 of Gatekeeper, below Bastion Lance on c2m8), so the attack stays at 10. In practice, though, Warden's Edge is Gatekeeper with a dormant trait until content adds low-damage or no-damage intents (gather, armor-up or charge turns).

### Addendum 2: Warden's Edge Perfect-guard rule (lead decision, Dec 9; supersedes the figures above)

New rule (`combat.ts` `wardenBankFor`, constants `WARDEN_PERFECT_UNITS` = 1, `WARDEN_BANK_MAX` = 2 and `WARDEN_STRONG_GUARD` = 6 in `balance.ts`):
- A guard graded Perfect banks 1 Attack, or 2 when that turn's natural guard was at least 6. On a two-pulse attack, one Perfect pulse is enough.
- Good, Miss and 0-damage intents (no prompt) bank nothing.
- The lifecycle is unchanged.

Guard grades in the harness are drawn per pulse from the timing profile: Perfect is 15% for mostlyGood and 8% for mixed. The runs use 40 games, the planned policy and the same seeds as above.

| Mission | Timing | Warden's Edge @10 | Warden's Edge @9 (final) | Gatekeeper | Bastion Lance | Banks per encounter @9 (used / expired) |
| --- | --- | --- | --- | --- | --- | --- |
| c2m5 | mostlyGood | 100 | 100 | 100 | 100 | 0.99 (0.97 / 0.01) |
| c2m5 | mixed | 100 | 100 | 100 | 98 | 0.61 (0.59 / 0.03) |
| c2m6 | mostlyGood | 98 | 75 | 75 | 83 | 1.18 (1.16 / 0.01) |
| c2m6 | mixed | 58 | 30 | 40 | 55 | 0.76 (0.76 / 0.00) |
| c2m8 | mostlyGood | 75 | 48 | 45 | 83 | 2.20 (2.13 / 0.05) |
| c2m8 | mixed | 35 | 5 | 13 | 35 | 1.18 (1.13 / 0.05) |

At attack 10 it was 18–22 points above Gatekeeper with mixed timing, outside the ±15 target, so base attack went back to 9 (`WEAPON_ATTACK.wardens_edge`) for the one allowed re-run.

At 9 it sits within ±15 of Gatekeeper everywhere and below Bastion Lance on c2m8. It is slightly behind with mixed timing (−10 and −8) and level or slightly ahead with mostlyGood timing (0 and +3). That makes it a timing-skill sidegrade, not a straight upgrade.

The bank fires about once per regular encounter and about twice in the boss fight (roughly 0.07–0.13 per turn). Almost every bank is used; fewer than 0.05 expire per encounter.

### Addendum 3: sidegrade identity pass (lead decisions M-01, M-02, M-18; Dec 10)

Rules changed before this re-run:

- **Keystone Maul (M-01)** no longer has the hammer charge-and-release rule. Its only trait is +3 bonus guard on an exactly-two-line clear, once per tray. It stays in the hammer family for loadout and art purposes only.
- **Bastion Lance (M-02)** no longer gets the spear row-and-column +1 Attack. Its only trait is +2 armor break on an outer-line clear, once per tray, against armored enemies.
- **Warden's Edge (M-18)** now unlocks on the first clear of Double Tide (`chal_anchor`). Iron Peal (`chal_bell`) pays a Chapter 1 chest + 15 tokens instead. Warden's rule and attack (9) are unchanged, so there was no re-run for it.

Method: same harness and seed as before (`--seed 20261209`, 40 runs per cell, planned policy, 15 s per turn). Candidate attacks were probed with the sim-only flag `--attack id:n`, which sets base attack in memory for that run. Baselines were re-run for region 3 and reproduced the earlier figures exactly. Region 2 baselines are taken from the Master update table (same seed, rules unchanged).

Bastion Lance, region 2 (target: c2m8 mostlyGood within ±15 of Bellbreaker):

| Mission | Timing | Lance 10 (old, with row+col) | Lance 9 | Lance 10 | **Lance 11 (final)** | Lance 12 | Bellbreaker | Gatekeeper |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| c2m5 | mostlyGood | 100 | 100 | 100 | **100** | 100 | – | 100 |
| c2m5 | mixed | 98 | 90 | 95 | **100** | 100 | – | 100 |
| c2m6 | mostlyGood | 83 | 35 | 65 | **83** | 93 | 85 | 75 |
| c2m6 | mixed | 55 | 10 | 30 | **60** | 78 | 53 | 40 |
| c2m8 | mostlyGood | 83 | 15 | 43 | **63** | 85 | 60 | 45 |
| c2m8 | mixed | 35 | 3 | 5 | **30** | 63 | 33 | 13 |

At 11 it is within ±7 of Bellbreaker in every region 2 cell, so it is now a sidegrade and no longer a straight upgrade.

Keystone Maul, region 3 (target: c3m6/c3m8 mixed within about ±15 of Cindermaul and below Rosethorn Pike):

| Mission | Timing | Maul 6 (old, with charge) | Maul 7 | Maul 8 | Maul 9 | **Maul 10 (final)** | Maul 11 | Cindermaul | Rosethorn Pike |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| c3m5 | mostlyGood | – | 98 | 100 | 100 | **100** | 100 | – | – |
| c3m5 | mixed | – | 83 | 98 | 100 | **100** | 100 | – | – |
| c3m6 | mostlyGood | 80 | 8 | 30 | 68 | **88** | 100 | 70 | 100 |
| c3m6 | mixed | 33 | 0 | 10 | 33 | **55** | 70 | 23 | 83 |
| c3m8 | mostlyGood | 93 | 3 | 30 | 75 | **88** | 93 | 90 | 98 |
| c3m8 | mixed | 73 | 0 | 10 | 20 | **53** | 83 | 58 | 85 |

Without the charge, 7–8 attack is far too weak (0–30% in the region 3 fights). No single value meets both mixed targets. Cindermaul is weak on c3m6 (23) and strong on c3m8 (58), while the Maul's results move together on both. At 9 the Maul is +10 on c3m6 but −38 on c3m8. At 10 it is −5 on c3m8 but +32 on c3m6. **The final value is 10**: it is the closer fit overall (mean of the two mixed cells 54 vs Cindermaul 40.5) and stays below Rosethorn Pike in all four cells. **Flag for the lead:** c3m6 mixed is outside the ±15 band at 10, and 9 is the alternative if c3m6 matters more than c3m8.

**Warden's Edge in chapter 4.** It now arrives after 3-8, so it was measured against the region 3 picks the player would own (same seed, 40 runs, planned policy, win %, mostlyGood / mixed):

| Mission | Warden's Edge (9) | Gatekeeper | Keystone Maul (10) | Rosethorn Pike |
| --- | --- | --- | --- | --- |
| c4m6 | 38 / 3 | 33 / 0 | 45 / 13 | 83 / 48 |
| c4m8 | 48 / 10 | 55 / 20 | 58 / 23 | 83 / 68 |

It is within ±10 of Gatekeeper in every cell (+5 / +3 on c4m6, −7 / −10 on c4m8) and well below Rosethorn Pike, so attack stays at 9 and no re-run was needed. The lead accepted Maul's c3m6 mixed +32 as a known residual.

Checks: `npx tsc --noEmit -p .` clean; `npx vitest run` 262/262.

## Gameplay depth pass (Dec 10): tempo, mercy, free Breakout, streak, mastery on win

Critic findings G-04, G-05, G-07, G-08, G-09, G-13, G-14, G-15, G-17. Every row compares the same seeds (24 runs per cell, base seed 20261209, Garrick, mastery 0, `planned`/`greedy`, mostlyGood/mixed) before and after. `scripts/sim_combat.ts` grew two tuning probes (`--units a,b,c,d`, `--streak every:bonus`).

### What changed (rules)

| Change | Before | After |
| --- | --- | --- |
| Tempo (`timing.ts`) | Sweep always 900 ms; tempo only changed the gap between pulses | Sweep time x1.15 for Slow (tempo 1.4), x0.8 for Fast (0.7); Good/Perfect stay fixed-width in ms and centred, so a Fast sweep never shrinks Perfect (still 110 ms) |
| Default windows | Perfect 90 ms, Good 220 ms | Perfect 110 ms, Good 230 ms (Assist, Kite caps unchanged) |
| Veteran's mercy | none | -5% enemy HP per consecutive loss on a boss or challenge mission, max 3 (-15%), reset on win; `save.mercy` (optional, no migration) |
| Breakout | once per fight, 15% HP | first is free, a second costs 15% HP, a third jam is a defeat |
| Line units | 1 / 3 / 4 / 5 for 1-4 lines | 1 / 3 / 5 / 8 (5+ lines: +3 each) |
| Placement streak | none | every 4th consecutive tray finished with a clear: +1 Attack |
| Mastery on win | duplicates and trials only | +1 per win, +2 per boss win (cap 30, no token overflow) |
| Brann Ward | needs a status | with no status: 25% less damage from the next attack |
| Enemy variety | every mission started loops at move 1 | missions 3-5 start loops at rotated steps; elites 6 and 7 use different orderings; `state.enemy.nextIntent` previews the next move |
| `BOSS_HP_FACTOR` | 0.9 | 1.0 (offsets the streak so skilled boss win rates stay in band) |

### Results (win %, before -> after)

The timing profiles draw grades from fixed probabilities, so the wider Perfect window (G-09) does not move these numbers; it only helps real touch input.

| Group | Policy / timing | Before | After |
| --- | --- | --- | --- |
| 1-1, 1-3, 1-5 (standard) | greedy mixed / good | 42-88 / 54-88 | 88-96 / 88-96 |
| 1-6 elites, Wolffangs | greedy mixed / good | 17 / 25 | 42 / 67 |
| 1-6 elites, Wolffangs | planned mixed / good | 92 / 100 | 96 / 100 |
| 1-8 boss, Wolffangs | planned mixed / good | 38 / 79 | 38 / 79 |
| 1-8 boss, Wolffangs | greedy mixed / good | 0 / 13 | 0 / 21 |
| 2-8 boss, Deathknell | planned mixed / good | 25 / 46 | 33 / 75 |
| 3-8 boss, Thorn | planned mixed / good | 88 / 96 | 92 / 96 |
| 3-8 boss, Thorn | greedy mixed / good | 13 / 33 | 25 / 58 |
| 5-8 boss, Beacon | planned mixed / good | 17 / 42 | 17 / 46 |
| 7-8 boss, Kingsforge | planned mixed / good | 71 / 88 | 67 / 83 |
| 7-8 boss, Mirrorbrand | planned mixed / good | 4 / 33 | 17 / 46 |
| 10-8 boss, Queen's Kiss | planned mixed / good | 33 / 67 | 25 / 58 |

Skilled boss play stays inside the earlier band (most cells within about 10 points); casual play gains most in standard and elite fights, where the free Breakout and streak matter. Greedy boss win rates remain near zero on later chapters; mercy is the intended answer (up to -15% enemy HP after three losses, not simulated here).

### Tuning notes

- First attempt (streak every 2nd-3rd tray, `BOSS_HP_FACTOR` 0.9) pushed `planned` boss wins to 90-100%. The streak is a very sensitive lever (+1 Attack per tray is about +15 points on 1-8); every 4th tray with a 1.0 boss HP factor restored the band.
- The 3- and 4-line unit values (5, 8) are almost never reached by the sim policies, so they do not move the table; they reward real setup play.
- Breakout alone (free first, no other change) moved win rates by under 5 points, mostly lowering jam losses (1-3 greedy 5 -> 2 of 24, 1-5 4-5 -> 1-2).
- Economy: mastery on win adds no tokens, but weapons reach the 30-point cap sooner, so duplicate overflow pays the 2:1 token rate earlier. `simulate_economy.ts` does not model replays; no re-run needed for chest odds.

---

## Part C: Block dealing and retention systems (Dec 10)

Two changes in `src/core`: a board-aware tray dealer (`solver.ts`, dealer memory in `combat.ts`) and the retention loop (`daily.ts`, numbers in `balance.ts`). Neither changes line, strike, guard or weapon rules.

### C1. Adaptive fair dealing

`dealTray` now defaults to `mode: 'adaptive'`; the old dealer stays available as `mode: 'classic'` for A/B sims.

- **Reads the board.** `analyzeBoard` profiles every shape on the current board (legal anchors, best lines one placement completes, anchors that complete 2+ lines) and rates crowding 0..1 from fill and domino mobility.
- **Fair weights.** Roomy boards lean to larger shapes; crowded boards lean to small, flexible ones and to shapes that fit in many places.
- **Variety.** A repeated shape in one tray is nearly banned, a look-alike group (all bars, S/Z, L/J) is discouraged, and shapes from the last tray are discouraged (about 7% of trays repeat one, down from 23%).
- **Near-miss mercy.** When a line can be completed, a tray piece that can complete it is added with probability 45% plus 50% of the crowding, plus 20% more when a line is one cell short. Every roll comes from the seeded stream, so replays and resume are identical.
- **Crowd guarantee and pity.** At crowding 0.5 or more, or after two consecutive no-clear trays (`dealMemory.dry`), a clear-capable piece is forced whenever any shape can clear.
- **Setup pieces.** When the board offers a 2+ line placement (two lines with shared gaps) and is not crowded, a multi-line piece is dealt half the time, so planning is paid.
- **Jam vetting.** Each candidate tray must pass the exact solver (still 100% solvable) and then a few seeded playouts of imperfect play (random but clear-preferring, and greedy). The friendliest candidate wins; on stressed boards the one leaving the emptiest board wins. On roomy boards only jams count, so big shapes still appear and skilled play keeps its depth.
- **Speed.** Mean 0.2 to 0.3 ms per tray (p99 under 1 ms) on an idle core; the unit test asserts a mean under 2 ms even on crowded boards.
- **Memory.** `dealMemory = { last, dry }` rides on the combat state as an optional JSON field. Old saves lack it and the dealer treats them as fresh. A resumed fight deals the same trays as an uninterrupted one (`tests/deal.test.ts`).

### C2. Results (`npx tsx scripts/sim_deal.ts 300 40`, board only, 40 trays per game)

Bots: **casual** plays mostly random legal placements (60% of the time it takes a clear when one exists); **greedy** takes the best immediate clear with no lookahead; **planned** searches every placement order. A jam is a piece that fits nowhere (in the game: Breakout or defeat).

| Bot | Dealer | Games jammed by tray 10 | by tray 20 | by tray 40 | Jam per tray | Avg trays survived | Lines per tray | Trays with a 2+ line placement |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| casual | classic | 92.7% | 99.0% | 100.0% | 17.2% | 5.8 | 0.75 | 2.8% |
| casual | **adaptive** | **17.7%** | 32.7% | 65.0% | **2.4%** | **27.0** | 0.99 | 3.4% |
| greedy | classic | 58.7% | 88.7% | 98.0% | 8.7% | 11.2 | 1.08 | 5.1% |
| greedy | **adaptive** | **9.3%** | 16.7% | 32.7% | **1.0%** | **33.6** | 1.18 | 6.0% |
| planned | classic | 0.0% | 0.0% | 1.0% | 0.0% | 39.9 | 1.35 | 9.0% |
| planned | **adaptive** | 0.0% | 0.0% | 0.0% | 0.0% | 40.0 | **1.37** | **9.8%** |

| Dealer (greedy games) | Look-alike groups per tray (max 3) | Tray repeats a shape from the last tray | Three look-alikes | Trays with a clearing piece | Setup trays | Pity fired | Deal ms (mean / p99) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| classic | 2.49 | 23.3% | 4.3% | 59.1% | 0.0% | 0.0% | 0.03 / 0.13 |
| adaptive | 2.67 | 6.6% | 1.0% | 68.9% | 3.9% | 0.8% | 0.19 / 0.57 |

Jam losses over the first 10 trays fall about 5x for casual play and 6x for greedy play, and the planned bot is not made worse (lines per tray and multi-line trays are level or slightly up), so skilled play keeps its depth. The casual bot still jams in the long run because 40% of its moves are random; no dealer can save a player who ignores the board.

**Combat check** (`sim_combat.ts --missions c1m1,c1m4,c1m8,c4m8 --policies greedy,planned --timings mixed 40`, same seeds; before = commit 472b98c):

| Cell | Policy | Win before -> after | Jam losses before -> after |
| --- | --- | --- | --- |
| 1-1 Gatekeeper | greedy | 93% -> 100% | 3 -> 0 |
| 1-4 Wolffangs | greedy | 90% -> 98% | 3 -> 0 |
| 1-4 Cindermaul | greedy | 65% -> 93% | 6 -> 0 |
| 1-8 Wolffangs / Cindermaul | greedy | 0% -> 3% / 0% -> 0% | 6, 7 -> 0, 0 |
| 4-8 Thorn / Drowner | greedy | 3% -> 0% / 5% -> 5% | 12, 13 -> 0, 0 |
| 1-8 Wolffangs / Cindermaul | planned | 35% -> 40% / 10% -> 23% | 0 -> 0 |
| 4-8 Thorn / Drowner | planned | 68% -> 65% / 85% -> 85% | 0 -> 0 |
| 1-1, 1-4 | planned | 100% -> 100% | 0 -> 0 |

Greedy-style play stops losing to jams in the early chapters; planned results are within noise of before (40 runs per cell, about plus or minus 8 points). Boss cells were not re-tuned: greedy there was losing to damage, not jams. If a later pass wants early chapters slightly harder for greedy play, the knobs are `MERCY_BASE` and `SETUP_CHANCE` in `solver.ts`.

### C3. Retention economy (`npx tsx scripts/sim_retention.ts`, 28 days, 10 seeds, per week)

Daily week = 5 + 8 + 15 tokens, Mastery +2 and +3, a Streak Shield on day 4 and a Victory Chest on day 7. The campaign pays about 5 tokens per cleared mission (docs/economy_simulation.md), so daily tokens are small on purpose; the pull is the streak and the chest.

| Visit pattern | Daily tokens | Daily Mastery | Daily chests | Free chests | Tokens from opened chests | Mastery from opened chests |
| --- | --- | --- | --- | --- | --- | --- |
| once a day (evening) | 35.5 | 5.0 | 1.0 | 7.0 | 19.6 | 16.9 |
| three visits a day (8, 13, 20: 2 chests) | 35.5 | 5.0 | 1.0 | 14.0 | 50.4 | 26.8 |
| every 8 h, worst case (0:30, 8:30, 16:30) | 35.5 | 5.0 | 1.0 | 21.0 | 88.5 | 29.4 |
| every other day | 17.5 | 0.0 | 0.0 | 3.5 | 6.3 | 6.3 |
| weekends only | 13.0 | 0.0 | 0.0 | 4.0 | 7.6 | 7.6 |

**Flag for the lead:** the free chest timer is 8 hours (`FREE_CHEST_INTERVAL_MS`), so the real worst case is 3 chests a day, 21 a week: about 88 extra tokens and 29 Mastery a week from chests alone (earlier text assumed 4 h, 28 a week, 130 tokens; that is no longer reachable). The campaign gives 8 chests per chapter, so a heavy visitor can still out-earn it a little. If that is too much, raise `FREE_CHEST_INTERVAL_MS` or cap free chests per day. The free chest is locked until the scripted tutorial chest is opened (`freeChestStatus().locked`), and the device clock cannot be used to refill it: claims store a `clockHigh` high-water mark (see `daily.ts`). The visit table above now starts from a post-tutorial save.

## Part D: Gameplay critic follow-up (Dec 10): early cliff, mercy, setup trays, clock exploit

### D1. Early difficulty: Wolffangs ATK 9 -> 10, Mercy on standard missions

**Finding (critic G-03).** The scripted tutorial chest gives Wolffangs (`twin_fangs`, ATK 9), and the reveal pushes the player to equip it. With the current dealer the 1-2 to 1-5 fights are not the problem (all policies win 97-100%); the cliff starts at the 1-6 and 1-7 elites and the 1-8 boss, where Wolffangs at ATK 9 was behind Gatekeeper (ATK 10) for planned play on the boss.

**Change.** `twin_fangs` `baseAttack` 9 -> 10 (`src/core/content/items.ts`). Its identity (back-to-back clears add +1 Attack on the 2nd and 3rd) is untouched, so the three-sidegrade tests and the sidegrade doc are unaffected.

Win % over 30 seeded missions per cell (`npx tsx scripts/sim_combat.ts 30 --missions c1m2,...,c1m8 --weapons twin_fangs,gatekeeper,cindermaul --policies greedy,planned --timings mostlyGood,mixed`). Columns are greedy good / greedy mixed / planned good / planned mixed. "Before" is `--attack twin_fangs:9`.

| Mission | Wolffangs before (ATK 9) | Wolffangs after (ATK 10) | Gatekeeper | Cindermaul |
| --- | --- | --- | --- | --- |
| 1-2 to 1-5 | 97-100 in every cell | 100 in every cell | 100 | 90-100 |
| 1-6 (elite) | 67 / 27 / 100 / 100 | 87 / 60 / 100 / 100 | 60 / 17 / 100 / 100 | 53 / 10 / 100 / 97 |
| 1-7 (elite) | 57 / 27 / 100 / 97 | 80 / 47 / 100 / 100 | 60 / 23 / 100 / 100 | 37 / 10 / 100 / 100 |
| 1-8 (boss) | 7 / 0 / 77 / 23 | 23 / 3 / 100 / 63 | 3 / 0 / 90 / 57 | 0 / 0 / 50 / 17 |

Wolffangs now matches or slightly beats Gatekeeper on 1-6 to 1-8 instead of trailing it, so the first chest no longer steers a new player to the weaker weapon. The 1-8 boss is still hard for greedy play (0-23%) by design; Mercy is the safety net.

**Hammer advantage on 1-8 (critic G-03c).** The earlier table in this report (Cindermaul at 86-100% on 1-8) is out of date: the hammer rule is already capped (1 charge, once per tray) and Cindermaul is now the weakest of the three on 1-8 (planned mixed 17%). No hammer change was made.

**Mercy on standard missions.** `mercyPct` (`src/core/progression.ts`) now also helps standard missions: the first loss gives nothing, the 2nd consecutive loss gives -5% enemy HP, the 3rd or later -10% (`MERCY_STANDARD_AFTER = 2`, same `MERCY_STEP_PCT` 5 and `MERCY_MAX_LOSSES` 3 counter). Boss and challenge missions are unchanged (-5% per loss from the first, max -15%). A win on the mission resets its counter; abandoning does not count. `save.mercy` is the same optional field, so no migration is needed.

### D2. Setup trays (critic top-10 #5)

Setup trays used to appear only when ONE piece could finish 2+ lines right away (4.2% of trays). The dealer now also looks for two near-complete lines (each missing at most 3 cells) whose gaps can be filled exactly by 2-3 pieces, with one piece touching both lines (`findSetupPlan` / `collectSetupPlans` in `src/core/solver.ts`). With probability `SETUP_PLAN_CHANCE` (0.2; board not crowded, no pity pending, not when a one-piece multi already exists) the tray is built from those pieces, so placing the last one completes both lines at once (a Double or Triple). Plans that repeat 2+ shapes of the previous tray are skipped, a third slot keeps a clearing piece when one exists, and the tray still goes through the normal solver check and jam playouts (a plan tray that imperfect play can jam on is dropped). `SETUP_CHANCE` for the one-piece case rose 0.5 -> 0.7. Every roll comes from the seeded stream, so trays stay deterministic per seed.

`npx tsx scripts/sim_deal.ts 200 40`, adaptive dealer, before -> after:

| Metric | Before | After |
| --- | --- | --- |
| Setup trays | 4.2% | 10.7% |
| Casual: jam per tray / avg trays survived | 2.6% / 26.2 | 2.5% / 26.1 |
| Greedy: jam per tray / avg trays survived | 0.8% / 34.4 | 0.7% / 35.5 |
| Planned: jam per tray | 0.0% | 0.0% |
| Trays with a clearing piece | 68.9% | 67.3% |
| Tray repeats a shape from the last tray | 6.5% | 7.7% |
| Deal ms (mean / p99) | 0.18 / 0.64 | 0.42 / 1.77 |
| Trays with a 2+ line placement: casual / greedy / planned | 3.3 / 6.3 / 9.3% | 3.1 / 6.6 / 8.9% |

Honest reading: offered setups are about 2.5 times as frequent and jam risk is unchanged, but the sim bots do not plan toward a Double (casual and greedy cannot, and the planned bot scores immediate lines), so the realised 2+ line rate does not move for them. A human who looks for the gap pair now gets the matching pieces about one tray in ten. Every plan tray is verified in `tests/deal.test.ts` to contain a reachable Double.

### D3. Economy and save safety

- **Clock exploit closed (G-01).** Claims store `clockHigh` (optional save field); free chest and daily maths use max(now, `clockHigh`). In the critic's script, 12 free-chest claims with 0 real time now pay 1, and 20 daily claims pay 1. The rewind branch that paid is gone. Cost: a device clock moved far forward and then claimed keeps that claim locked until real time catches up.
- **Free chest locked until the tutorial chest is opened (G-13)**: `freeChestStatus().locked`.
- **Corrupt or newer saves (G-10)**: a save with `version` > `SAVE_VERSION` is never overwritten (the session plays from `ironvale.save.session`); damaged saves keep their raw text under `ironvale.save.corrupt` (the previous one under `.corrupt.prev`); `consumeSaveNotice()` returns a one-time notice.
- **Free chest cadence documentation (G-12)**: see C3 above (8 h, 21 a week worst case).

## Part E: Mastery ranks and Hero Mastery (Dec 13)

Weapon Mastery is now a 10-rank ladder (Novice, Initiate, Adept, Veteran, Expert, Master, Champion, Grandmaster, Paragon, Legend).
All numbers are in `src/core/balance.ts` (`MASTERY_*`, `HERO_*`); logic in `src/core/mastery.ts`; sim: `npx tsx scripts/sim_mastery.ts [winsPerDay] [seeds]`.

**Compatibility.** Ranks 2/3/4 sit on the legacy thresholds 5/15/30, so old M1/M2/M3 saves map to ranks 2/3/4 with no loss. The attack
multiplier is unchanged (1 / 1.03 / 1.06 / 1.10 at ranks 1-4, flat 1.10 above): ranks 5-10 add no Attack multiplier. Legacy `mastery[w]` still
caps at 30; further XP lives in the optional `masteryExtra[w]` (total cap 300). New optional save fields: `masteryExtra`, `masteryClaims`,
`heroWins`, `heroClaims`, `masteryDay`; the save version stays 5. Ranks an old save already reached back-pay their token rewards once, on claim.

**XP per campaign win** (previously +1, +2 boss): Victory +1 / Boss +2, Perfect strikes (2+) +1, Perfect guards (2+) +1, Multi-line (2 lines in a
placement) +1 or Triple (3) +2, first win of the UTC day +2. A duplicate weapon past 30 points still converts to tokens at 2 per point and now also feeds the ladder.

**Rewards (claimed by the player, never lost, idempotent via per-rank bitmasks):**

| Rank | XP | Claim | Applied at the rank (no claim) |
|---|---|---|---|
| 2 Initiate | 5 | 10 tokens | |
| 3 Adept | 15 | 15 tokens | bronze aura |
| 4 Veteran | 30 | 20 tokens | (x1.10 Attack, legacy M3) |
| 5 Expert | 50 | Victory Chest (current chapter) | steel aura |
| 6 Master | 80 | 25 tokens | title "<Weapon> Master", perk Opening Guard +1 |
| 7 Champion | 120 | 30 tokens | ember aura |
| 8 Grandmaster | 170 | Epic+ Chest | perk Opening Edge +1 Attack |
| 9 Paragon | 230 | 40 tokens | title |
| 10 Legend | 300 | 60 tokens + Epic+ Chest | aurora aura, title "<Weapon> Legend" |

An Epic+ Chest is a normal chest whose rarity roll uses the guaranteed weights (Epic 80 / Legendary 20); like boss gifts it never moves the
pity counter. Perks are first-turn only: Opening Guard adds +1 flat guard on turn 1 of each campaign fight, Opening Edge banks +1 Attack on turn 1
(about one extra unit once per fight, roughly +3-5% of a short fight's damage). They never apply in practice, trials or Boss Challenges, and no
later turn is touched, so bosses are not trivialised.

**Economy (sim, 4 wins/day, 200 seeds):** rank 5 at about 15 wins, rank 8 at about 51, rank 10 at about 90 on one weapon (about 63 at one win a day, because
of the daily bonus). The full ladder pays 200 tokens and 3 chests (2 Epic+) per weapon, i.e. about 2 tokens per win spread over the climb;
a player mastering four weapons earns about 800 tokens over roughly 360 wins, against about 430 tokens from the campaign's first clears and a
Victory Chest on every win. Chests from mastery are about 1 per 30 wins, far below the free chest (every 8 h) and the per-win chest.

**Hero Mastery** (fights won with a hero): ranks Recruit, Sentry, Captain, Marshal, Warlord at 0/4/12/28/55 wins; rewards 10, 15 and 25 tokens, then 30 tokens + a
Victory Chest. Tokens only, no stat boost.


---

## Part F: Damage model audit and rebalance (Dec 14)

Scope: the whole damage path (strike, guard, armor, shields, perks, mastery) and how the game explains it. Rules and the formula are in `docs/DAMAGE.md`. The combat arithmetic was refactored into one code path (`strikeCalc`, `incomingCalc` in `src/core/combat.ts`) with no change in results; the numbers below come from changing data only (`src/core/balance.ts`, `src/core/content/enemies.ts`, one hero constant).

### New instruments (`scripts/sim_combat.ts`)

| Command | Reports |
|---|---|
| `--report [--chapters 1,5] [--bots casual,planned,greedy] [--skills goodHeavy,perfectHeavy] [--weapons id]` | win %, turns per fight, damage per turn and HP left, per chapter for a standard (m3), challenge (m6) and boss (m8) mission |
| `--fights [--slots A,B,boss,eliteA,eliteB]` | single fights from full HP: win %, turns, HP lost, damage per turn (the tuning instrument) |
| `--families [--ch N]` | turns to kill per weapon against that chapter's regulars and boss with an immortal hero, grouped by family |
| `--heroes [--missions c5m8]` | the six heroes on the same mission and weapon |

Bots: **casual** (narrow search, one tray in three played greedily; stands for a player who does not plan), **planned** (beam search over the tray), **greedy** (best immediate clear). Skill profiles: **goodHeavy** (15% Perfect, 65% Good) and **perfectHeavy** (45% Perfect, 45% Good). Hero abilities are used by a simple per-hero rule. All bots ignore thorn and seal mechanics, so the numbers are a relative instrument, not a player study.

### Findings

1. HP carries between the two fights of a standard mission and does not recover. From chapter 5 the two fights cost 95-110 of 120 HP, and chapter 10 cost 180 (more than the hero has). Chapter 10 standard was 0% for every bot, and every challenge mission from chapter 5 on was 0-25% even for the planned bot.
2. Bosses took 15-16 turns (target 8-14) and were won on the last few HP.
3. Boss damage was too forgiving in chapters 1-4 (casual win 83-100%) and far too harsh from chapter 5 (casual 4-25%): the boss band was not monotone.
4. Bow kills 25-30% faster than every other family: its +1 Attack perk is nearly always on, and the empty-cell threshold barely matters (36, 40 and 46 were tried).
5. Strike timing is worth about 5% damage on average (Good x1.10, Perfect x1.25); guard timing is the large lever (Perfect-heavy play lifts boss win rates by 30-40 points). This is intended and now told to the player.
6. Brann's Ward (25%) trailed Garrick and Bast by about 25 win-rate points on the chapter 5 boss.

### Changes

| Constant | Before | After |
|---|---|---|
| `BOSS_HP_FACTOR` | 1.0 | 0.8 (plus `BOSS_HP_BY_CHAPTER` {5: 0.9, 7: 0.95, 9: 1.1}; the old 7/8/10 trims are replaced) |
| `BOSS_DAMAGE_FACTOR` | 0.9 | 1.0 with `BOSS_DAMAGE_BY_CHAPTER` {1: 1.11, 2: 1.03, 3: 1.16, 4: 1.06, 5: 0.97, 6: 0.9, 7: 0.82, 8: 0.9, 9: 0.92, 10: 0.88} |
| `CHAPTER_DAMAGE_TUNE` (new, regular and Veteran enemies) | none | {7: 0.82, 8: 0.95, 9: 0.98, 10: 0.65} |
| `ELITE_HP_FACTOR` / `ELITE_DAMAGE_FACTOR` | 1.2 / 1.2 (comment said +10% damage) | 1.1 / 1.08 |
| Chapter 10 Regent's Guard HP | 160 | 145 |
| Bow Attack (`WEAPON_ATTACK`) | briarbow 9, wisplight 9, glasswing 10, skylark 11, stormstring 10 | 7, 7, 8, 9, 8 |
| `WARD_BLOCK` (Brann Ward, no status) | 0.25 | 0.35 |

Saves are unaffected: no stored field changed, and `TurnBank.perkLog` is optional.

### Results (32 runs per cell, seed 20261209, weapon = newest guaranteed non-hammer for the chapter)

Targets: ch 1-2 standard casual at least 90%; mid chapters casual 65-80% and planned at least 90%; bosses casual 45-65% and planned 80-92%. Boss turns 8-14.

**Standard missions** (win %, casual / planned at Good-heavy; planned at Perfect-heavy; turns per fight, planned Good-heavy)

| Ch | Before casual / planned | Before planned Perfect | Before turns | After casual / planned | After planned Perfect | After turns |
|---|---|---|---|---|---|---|
| 1 | 100 / 100 | 100 | 6.9 | 100 / 100 | 100 | 6.8 |
| 2 | 96 / 100 | 100 | 7.4 | 97 / 100 | 100 | 7.3 |
| 3 | 100 / 100 | 100 | 6.7 | 100 / 100 | 100 | 6.6 |
| 4 | 100 / 100 | 100 | 7.0 | 100 / 100 | 100 | 7.0 |
| 5 | 100 / 100 | 100 | 9.2 | 100 / 100 | 100 | 9.0 |
| 6 | 79 / 100 | 100 | 7.6 | 84 / 100 | 100 | 7.5 |
| 7 | 29 / 92 | 100 | 8.2 | 81 / 100 | 100 | 8.2 |
| 8 | 63 / 96 | 100 | 7.9 | 88 / 100 | 100 | 7.8 |
| 9 | 71 / 92 | 100 | 6.0 | 75 / 94 | 100 | 5.9 |
| 10 | 0 / 0 | 4 | 7.5 | 72 / 81 | 100 | 9.1 |

**Challenge missions** (win %, casual / planned at Good-heavy; planned at Perfect-heavy; turns per fight, planned Good-heavy)

| Ch | Before casual / planned | Before planned Perfect | Before turns | After casual / planned | After planned Perfect | After turns |
|---|---|---|---|---|---|---|
| 1 | 100 / 100 | 100 | 8.0 | 100 / 100 | 100 | 7.5 |
| 2 | 54 / 88 | 96 | 8.4 | 78 / 100 | 100 | 7.9 |
| 3 | 92 / 100 | 100 | 7.8 | 100 / 100 | 100 | 7.1 |
| 4 | 67 / 100 | 100 | 8.1 | 100 / 100 | 100 | 7.7 |
| 5 | 0 / 25 | 71 | 11.6 | 66 / 97 | 100 | 9.8 |
| 6 | 4 / 25 | 54 | 7.9 | 66 / 88 | 100 | 7.9 |
| 7 | 0 / 4 | 21 | 9.0 | 50 / 100 | 100 | 8.8 |
| 8 | 0 / 4 | 29 | 8.5 | 31 / 88 | 100 | 8.3 |
| 9 | 4 / 8 | 58 | 6.7 | 38 / 75 | 94 | 6.4 |
| 10 | 0 / 0 | 0 | 8.8 | 16 / 31 | 78 | 9.0 |

**Boss missions** (win %, casual / planned at Good-heavy; planned at Perfect-heavy; turns per fight, planned Good-heavy)

| Ch | Before casual / planned | Before planned Perfect | Before turns | After casual / planned | After planned Perfect | After turns |
|---|---|---|---|---|---|---|
| 1 | 83 / 100 | 100 | 15.5 | 63 / 88 | 100 | 12.6 |
| 2 | 25 / 83 | 100 | 15.5 | 53 / 84 | 97 | 12.9 |
| 3 | 100 / 100 | 100 | 14.9 | 63 / 94 | 100 | 12.2 |
| 4 | 54 / 92 | 100 | 15.8 | 50 / 88 | 97 | 13.0 |
| 5 | 21 / 58 | 92 | 16.0 | 69 / 94 | 100 | 12.6 |
| 6 | 21 / 63 | 100 | 14.5 | 66 / 94 | 100 | 12.8 |
| 7 | 4 / 50 | 83 | 13.3 | 63 / 97 | 100 | 13.3 |
| 8 | 25 / 71 | 96 | 14.5 | 66 / 84 | 100 | 13.1 |
| 9 | 46 / 71 | 96 | 12.1 | 69 / 81 | 97 | 10.8 |
| 10 | 38 / 54 | 92 | 10.6 | 63 / 78 | 94 | 9.7 |


Chapter 10 standard was re-tuned after this run: `CHAPTER_DAMAGE_TUNE[10]` was 0.68 in the table (casual 72%, planned 81%); a 0.62 probe gave 97% / 100%, and the shipped 0.65 sits between and was not re-simulated.

**Weapon families** (`--families`, planned, Good-heavy, immortal hero; mean turns to kill; chapter 4 regular A / armored B / boss). The "before" column was measured after the boss HP change, so only the bow row differs between columns:

| Family | A before | A after | B before | B after | Boss before | Boss after |
|---|---|---|---|---|---|---|
| greatsword | 7.07 | 7.07 | 8.75 | 8.75 | 14.7 | 14.7 |
| twin | 6.67 | 6.67 | 8.31 | 8.31 | 14.0 | 14.0 |
| hammer | 6.45 | 6.45 | 8.17 | 8.17 | 13.9 | 13.9 |
| spear | 6.62 | 6.62 | 8.20 | 8.20 | 14.2 | 14.2 |
| bow | 4.90 | 6.12 | 6.30 | 7.60 | 10.3 | 12.6 |

All families now sit within about 15% of each other (chapter 9 boss: 12.1 to 12.7).

**Heroes** (chapter 5 boss, gatekeeper, planned Good-heavy, 24 runs): Garrick 67%, Bast 75%, Kite 38%, Vela 38%, Brann 42% before and 54% after the Ward change, Nyx 33%.

### Honest gaps

- Kite, Vela and Nyx still trail Garrick and Bast in the sim. Their abilities (wider timing window, a reveal, a swap) reward player judgement that the bots only approximate, so no number was changed for them; they need a human playtest.
- Challenge missions from chapter 8 are deliberately hard for casual play (casual 25-50%, planned 54-88%, perfect-heavy planned 75-100%); the chapter 10 challenge is the hardest.
- n = 32 per cell: differences under about 10 points are noise.
- Not a player study; timing skill is a probability profile.


## Part G: Board specials and foe mechanics (Dec 15)

### What changed in play

- **Board specials** (campaign, every mission from 1-3 on; `boardRules()` in `content/campaign.ts`): a **Gem** spawns on turn 1 and then every 3 turns on an empty socket of a 3-6 full line (`+1 Attack` when its line clears); from chapter 3 it is a **Heart** (heal 6) while you are under 75% HP; up to 2 at once from chapter 6. **Combo**: three clearing pieces in one tray, `+1 Attack` on the third (`COMBO_UNITS`). **Board clear**: empty the whole board, `+3 Attack`.
- **Foe mechanics** (intent flags, `content/enemies.ts`): Barrier (absorbs N of the next strike unless it breaks armor), Stones (2 two-clear blocks dropped on safe sockets, at most 6 per line, only with 24+ empty cells), Hex (fullest row sealed for one tray, dropped if it would make the tray unsolvable), Mend (foe heals, interruptible on some), Windup (0-damage turn before a heavy hit; Veteran orderings keep the windup before its hit), Enrage (x1.25 intent damage under 50% HP). Each chapter's two regulars and boss use a different mix, and every boss phase change now brings a new move, not just bigger numbers.
- **Dealer fairness**: the first tray of a fight always contains a clearing piece when one exists; after losses on a mission (`save.mercy`) the dealer helps more (pity one tray sooner, more mercy, crowded-board guarantee earlier), on top of Veteran's mercy HP.
- **Retune**: mechanic moves carry roughly the damage of the move they replaced; boss damage per chapter raised (`BOSS_DAMAGE_BY_CHAPTER` 1.28 / 1.16 / 1.31 / 1.13 / 1.14 / 1.06 / 0.97 / 1.02 / 1.00 / 1.00), chapter 6 and 7 boss HP trimmed (x0.92, x0.87) so they end in 12-13 turns. The climb divides these factors out, so climb bosses are unchanged.

### Results (`npx tsx scripts/sim_combat.ts 24 --report --bots casual,planned --skills goodHeavy`; boss rows for chapters 5 and 10 at n = 48 after the last retune; before = Part F values)

| Mission | Kind | Casual win | Planned win | Casual turns/fight | Planned turns/fight | Casual HP left |
|---|---|---|---|---|---|---|
| c1m3 | standard | 100 -> 100% | 100 -> 100% | 7.6 -> 6.8 | 6.8 -> 6.1 | 50 -> 57% |
| c1m6 | challenge | 100 -> 100% | 100 -> 100% | 8.2 -> 7.3 | 7.5 -> 6.8 | 39 -> 46% |
| c1m8 | boss | 63 -> 71% | 88 -> 96% | 13.3 -> 12.0 | 12.6 -> 11.3 | 11 -> 21% |
| c2m3 | standard | 97 -> 100% | 100 -> 100% | 8.4 -> 7.9 | 7.3 -> 6.8 | 29 -> 40% |
| c2m6 | challenge | 78 -> 100% | 100 -> 100% | 8.8 -> 9.0 | 7.9 -> 7.4 | 24 -> 32% |
| c2m8 | boss | 53 -> 54% | 84 -> 83% | 14.1 -> 12.8 | 12.9 -> 11.5 | 14 -> 11% |
| c3m3 | standard | 100 -> 100% | 100 -> 100% | 7.7 -> 6.8 | 6.6 -> 5.6 | 47 -> 55% |
| c3m6 | challenge | 100 -> 100% | 100 -> 100% | 8.2 -> 7.7 | 7.1 -> 6.4 | 34 -> 49% |
| c3m8 | boss | 63 -> 50% | 94 -> 83% | 13.3 -> 12.1 | 12.2 -> 11.1 | 11 -> 18% |
| c4m3 | standard | 100 -> 100% | 100 -> 100% | 8.1 -> 7.6 | 7.0 -> 6.4 | 39 -> 51% |
| c4m6 | challenge | 100 -> 100% | 100 -> 100% | 8.7 -> 8.4 | 7.7 -> 7.0 | 24 -> 36% |
| c4m8 | boss | 50 -> 54% | 88 -> 96% | 13.9 -> 13.2 | 13.0 -> 12.2 | 12 -> 16% |
| c5m3 | standard | 100 -> 100% | 100 -> 100% | 10.4 -> 9.8 | 9.0 -> 8.3 | 22 -> 39% |
| c5m6 | challenge | 66 -> 96% | 97 -> 100% | 11.3 -> 10.5 | 9.8 -> 9.1 | 8 -> 28% |
| c5m8 | boss | 69 -> 52% | 94 -> 88% | 13.8 -> 12.4 | 12.6 -> 11.1 | 14 -> 13% |
| c6m3 | standard | 84 -> 92% | 100 -> 100% | 8.4 -> 8.7 | 7.5 -> 7.3 | 22 -> 31% |
| c6m6 | challenge | 66 -> 71% | 88 -> 100% | 8.6 -> 9.2 | 7.9 -> 8.2 | 11 -> 17% |
| c6m8 | boss | 66 -> 50% | 94 -> 92% | 14.0 -> 12.5 | 12.8 -> 11.2 | 14 -> 13% |
| c7m3 | standard | 81 -> 100% | 100 -> 100% | 9.5 -> 9.5 | 8.2 -> 8.2 | 15 -> 39% |
| c7m6 | challenge | 50 -> 88% | 100 -> 100% | 9.8 -> 10.7 | 8.8 -> 9.3 | 7 -> 23% |
| c7m8 | boss | 63 -> 63% | 97 -> 96% | 15.2 -> 12.8 | 13.3 -> 11.9 | 10 -> 20% |
| c8m3 | standard | 88 -> 100% | 100 -> 100% | 8.4 -> 7.6 | 7.8 -> 7.1 | 19 -> 38% |
| c8m6 | challenge | 31 -> 88% | 88 -> 100% | 8.6 -> 8.7 | 8.3 -> 7.6 | 11 -> 24% |
| c8m8 | boss | 66 -> 67% | 84 -> 92% | 13.9 -> 13.3 | 13.1 -> 13.1 | 12 -> 17% |
| c9m3 | standard | 75 -> 96% | 94 -> 100% | 6.6 -> 6.9 | 5.9 -> 6.3 | 17 -> 26% |
| c9m6 | challenge | 38 -> 50% | 75 -> 88% | 6.8 -> 7.0 | 6.4 -> 6.7 | 10 -> 12% |
| c9m8 | boss | 69 -> 67% | 81 -> 92% | 11.1 -> 10.8 | 10.8 -> 10.3 | 16 -> 19% |
| c10m3 | standard | 81 -> 100% | 84 -> 100% | 10.0 -> 9.2 | 9.2 -> 8.8 | 15 -> 43% |
| c10m6 | challenge | 22 -> 83% | 63 -> 100% | 9.7 -> 10.2 | 9.6 -> 9.5 | 10 -> 21% |
| c10m8 | boss | 63 -> 71% | 78 -> 77% | 10.4 -> 9.9 | 9.7 -> 9.5 | 16 -> 19% |
Bands: chapters 1-2 casual standard 100% (target >= 90%); bosses casual 50-71% (target ~50-70%), planned 77-96% (target ~80-95%); standard fights 5.6-9.8 turns (target 6-9), bosses 9.5-13.3 (target 10-13).

### Honest gaps

- Standard and challenge missions got easier (hearts, gems, combos and the opening-clear guarantee add up): chapter 7-10 challenge casual win went from 22-50% to 50-88%. That is intended (playability), but challenge missions no longer feel like a wall; if they should, raise `CHAPTER_DAMAGE_TUNE` for chapters 8-10 by about 5%.
- Chapter 5 and 7 standard fights sit at 9.5-10.5 casual turns (shield chapter; was 10.4 before), a little above 9.
- The chapter 10 boss gives the planned bot almost no edge over casual (77% vs 71%, n = 48; at n = 24 planned even read lower). Planned sits just under its band; the cause was not isolated.
- n = 24-48 per cell: differences under about 10 points are noise.

## Part H: Chapter 1 variety and tutorial length (Dec 15)

Data-only change in `src/core/content/enemies.ts` and `src/core/content/campaign.ts`; no damage math or timing windows changed. New foes reuse the Ward Cultist / Iron Sentry art (`baseEnemyId` strips the variant suffix; a CSS tint marks each variant).

### Rosters (before -> after)

| Mission | Before | After |
|---|---|---|
| 1-1 (strike lesson) | Novice Cultist 60 -> Ward Cultist 110 | Novice Cultist 44 -> Ash Initiate 76 |
| 1-2 (twin / defense lessons) | Ward Cultist 110 -> Iron Sentry 140 | Ward Cultist 88 -> Iron Sentry 101 |
| 1-3 | Ward Cultist -> Iron Sentry | Ash Acolyte 104 (armor 2, interruptible Ash Flare) -> Iron Sentry |
| 1-4 | Iron Sentry -> Ward Cultist | Sentry Recruit 118 (Lunge) -> Ward Cultist |
| 1-5 | Ward Cultist -> Iron Sentry | Ward Cultist -> Bell Warden 150 (armor 6, interruptible Cleave) |

### Results (`scripts/sim_combat.ts`, 100 runs per cell; casual / greedy bots)

| Mission | Casual win before -> after | Casual turns before -> after | Greedy mixed win before -> after |
|---|---|---|---|
| c1m1 | 100 -> 100% | 12 -> 9-10 | 100 -> 100% |
| c1m2 | 100 -> 100% | 14 -> 11 | 100 -> 100% |
| c1m3 | 100 -> 100% | 13 -> 12-13 | 100 -> 100% |
| c1m4 | 100 -> 100% | 12 -> 12 | 100 -> 100% |
| c1m5 | 100 -> 100% | 13 -> 13-14 | 98 -> 97% |
| c1m6, c1m7, c1m8 | unchanged | unchanged | unchanged |

Per fight (casual median turns): tutorial fights 1-1 and 1-2 now take 4-6 turns each (were 6-8), so total tutorial HP is about 30% lower. Missions 1-3 to 1-5 keep their length, but every fight now has a different foe or intent pattern.

## Part I: Economy pass (Dec 15): rarity step, Warden path, Belfry payout and difficulty

### What changed

- **Rarity step (critic P1-9)**: Wolffangs 10 -> 11, Riftbreaker 10 -> 11, Bellbreaker 10 -> 11, Dawnspike 10 -> 12 Attack (`WEAPON_ATTACK`). Inside a family and region a rarer weapon never has less Attack than a commoner one (test `econ_fixes.test.ts`). The armory shows Attack deltas only against the equipped weapon's own family (a cross-family number hides the perk difference).
- **Chapter 1-2 bosses** re-tuned for the stronger early weapons: `BOSS_DAMAGE_BY_CHAPTER` 1: 1.28 -> 1.38, 2: 1.16 -> 1.19.
- **Chapter 10 boss** (Part G gap: planned 77% vs casual 71%): HP x0.85 (`BOSS_HP_BY_CHAPTER[10]`) and damage 1.0 -> 1.13: a shorter fight with harder hits, where guarding the big turns and interrupting matter more.
- **Warden path (P1-13)**: curve `0.18 n^2` -> `0.1 n^2` (L60 at 25,325 XP), ladder reshaped (see `docs/LEVELING.md` and `docs/economy_simulation.md`).
- **Belfry (P1-15, P1-16, P1-33)**: 30 XP a floor and 30 an act (cap 450 a day, was 6 / 20 / 90), token cap 6 a day (was 4); elites heal 15% of max HP when beaten (`CLIMB_ELITE_HEAL`), elite and boss nodes show a danger tag (Fair / Risky / Deadly and the hardest hit, `nodeDanger()`), `CLIMB_ELITE` dmg 1.1 -> 1.08, `CLIMB_BOSS` HP / damage 0.85 / 0.95 -> 0.9 / 1.03; Razor and Blood Oath are never offered when they would leave the hero under 20% of max HP (`CLIMB_COST_BOON_MIN_HP`), and every HP-cost card shows the HP the pick would leave.

### Weapon families, chapter 4 time to kill (`sim_combat.ts 24 --families --weapons ...`, planned bot, Good timing; before = same run with the four weapons at Attack 10)

| Weapon (rarity) | Attack | Regular | Armored | Boss |
|---|---|---|---|---|
| Gatekeeper (common, reference) | 10 | 7.63 | 8.88 | 15.17 |
| Wolffangs (rare twin) | 10 -> 11 | 7.08 -> 6.54 | 8.33 -> 7.71 | 14.21 -> 13.33 |
| Riftbreaker (rare greatsword) | 10 -> 11 | 7.63 -> 7.04 | 8.88 -> 8.38 | 15.17 -> 14.17 |
| Bellbreaker (epic greatsword) | 10 -> 11 | 7.63 -> 7.04 | 8.42 -> 7.88 | 14.50 -> 13.54 |
| Dawnspike (epic spear) | 10 -> 12 | 6.88 -> 5.83 | 8.29 -> 7.13 | 14.50 -> 12.42 |

All four now sit between the family commons and the legendaries (Kingsforge / Anchorfall 12.0 boss turns); every weapon's boss time stays inside 10.75-16.0 turns (mean 13.95).

### Bosses (`sim_combat.ts N --report --skills goodHeavy --bots casual,planned`; before = Part G)

| Boss | n | Casual win | Planned win | Casual turns | Planned turns |
|---|---|---|---|---|---|
| c1m8 (Wolffangs) | 48 | 71 -> 75% | 96 -> 90% | 12.0 -> 11.2 | 11.3 -> 10.3 |
| c2m8 (Bellbreaker) | 48 | 54 -> 60% | 83 -> 96% | 12.8 -> 12.1 | 11.5 -> 11.0 |
| c10m8 | 72 | 71 -> 68% | 77 -> 85% | 9.9 -> 8.5 | 9.5 -> 8.3 |

Chapter 10 boss sweep (n = 48-72, HP x / damage x -> casual / planned): 1.0 / 1.0 -> 71 / 77; 1.15 / 0.95 -> 42 / 65; 0.85 / 1.12 -> 75 / 85;
0.85 / 1.15 -> 64 / 79; 0.85 / 1.2 -> 63 / 75; 0.8 / 1.25 -> 50 / 73. Longer, softer fights hurt planned more than casual; shorter, harder ones open the gap.
Chapter 1-2 standard and challenge missions are unchanged at 100% for both bots.

### Belfry (`sim_climb.ts 40 --only 0` / `--only 1`; before = this morning's tree)

| Profile | Toll | Act 1 | Act 2 | Full run | Median floors | Median min |
|---|---|---|---|---|---|---|
| fresh, Good timing | 0 | 88 -> 93% | 48 -> 45% | 38 -> 28% | 7 -> 7 | 15 -> 15 |
| fresh, Good timing | 1 | 78 -> 88% | 33 -> 33% | 18 -> 15% | 7 -> 7 | 13 -> 14 |
| fresh casual (mixed timing) | 0 | 55 -> 48% | 15 -> 8% | 3 -> 3% | 4 -> 3 | 10 -> 9 |

Target fresh Good-timing Toll 0 full run 25-40%: 28%. The elite heal means a floor-2 elite no longer ends the run on the spot (act 1 93%), while the
act bosses carry the difficulty. Full-run rates on the way there (all with the heal): elite damage x1.0 58% and x1.05 (boss 0.85 / 1.0) 50%, too easy;
elite x1.1 with boss 0.9 / 1.05 23%, too hard; shipped elite x1.08, boss 0.9 / 1.03: 28%.

### Honest gaps

- n = 40-72 per cell: differences under about 10 points are noise. Chapter 10 now sits in both bands (68 / 85%), but its boss fight is short (8.3-8.5 turns, under the 10-13 target): the price of opening the planning gap.
- The casual Belfry player (mixed timing) rarely clears act 2 (8%); that was 15% before. The danger tag on elite nodes is the intended help.
- c1 casual boss win reads 75% (target ~50-70%); the stronger Wolffangs make the first boss a little friendlier on purpose.

## Elements and ultimates (Dec 25)

Tile colours became elements (12 tiles fill a meter; surges, weaknesses, reactions) and every hero has an ultimate (8% a line, 8% a Perfect, carried between
the fights of a mission). Together they add about a fifth to a fight's output, so foes were re-tuned. The bots of `sim_combat.ts` fire surges and ultimates; only
`planned` and `setup` count colours. Results of `npx tsx scripts/sim_combat.ts 32 --report --bots casual,planned --skills goodHeavy` (casual at the shipped numbers
for chapters 3, 6, 9 and 11; the rest one damage step, about 4%, earlier):

| Fight | Turns per fight | Casual win | Planned win | Ultimates |
|---|---|---|---|---|
| Standard and challenge missions, chapters 1-11 | 4.5-6.5 | 100% | 100% | about 1 a mission |
| Bosses, chapters 1-2 | 8.9-9.7 | 91-94% | 97% | 0.6-0.8 |
| Bosses, chapters 3-11 | 8.9-10.8 | 69-84% | 91-100% | 0.6-1.0 |

- Levers (`balance.ts`): `BOSS_HP_FACTOR` 0.8 -> 0.87, `BOSS_HP_BY_CHAPTER`, `BOSS_DAMAGE_BY_CHAPTER`, `CHAPTER_DAMAGE_TUNE`, new `CHAPTER_HP_TUNE`.
- Boss Challenges (planned, mostly Good, n = 20): 85-95% in 10-13 turns after more HP and damage; without the change they read 100% with 70% HP left.
- League: elements alone made fights 20% shorter, so challengers got x1.12 HP and x1.08 damage (`SURGE_TUNE`).
- Belfry: `CLIMB_HP` and `CLIMB_DMG` rose by about a third. Fresh Good-timing Toll 0 full run: 33% with elements off, 100% with them at the old numbers, 35% after (n = 24, 40, 40).

Honest gaps: casual boss wins sit above the old 50-70% band on purpose (a gentler first weeks curve). The first boss is the easiest. Higher Tolls, heroes other
than each chapter's default and weapon affinities were not re-measured.
