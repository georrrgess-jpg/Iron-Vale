# Leveling: Warden levels

Ironvale now has an account level on top of per-weapon Mastery: the **Warden level**, 1 to 60. Everything you do feeds one bar, and every
level pays a reward, so something is always close.

## For players

- You start at level 1, Ash Warden. Your first win lands you at level 2 or 3.
- Every level has a reward. Tokens on most levels, a Victory Chest every 5 levels, an Epic+ Chest (a guaranteed Epic or Legendary item)
  every 10, a new title for every band, profile frames, two armor sets and three small perks.
- Rank bands (title is "<band> Warden"): Ash 1-10, Salt 11-20, Slag 21-30, Glass 31-40, Storm 41-50, Crown 51-60.
- Rewards are claimed, not dropped on you: the Journal/Level screen shows what is waiting, and you can claim them one by one or all at once.
- Levels never change combat. No attack, HP or guard from levels, ever. Perks are conveniences (a shorter free-chest timer, a bigger first-win-of-the-day bonus).
- Losing still moves the bar: a defeat pays about a third of a clear, for the first 2 tries of a mission each day and at most 6 defeats a day.
- Replays pay for the first 6 each day (at the value of your furthest chapter), then a small trickle. New stars always pay.
- Players who already had progress start at a level that matches it (capped at level 40) and find the rewards for the levels below waiting to be claimed.

### How to earn XP (`xpGuide()`)

| Source | XP | How |
| --- | --- | --- |
| Clear a mission | 34 to 70 XP | Every win pays XP, more in later chapters. |
| First clear | 46 to 100 XP | The first time you beat a mission. |
| Stars | 11 to 20 XP | Each star the first time you earn it. |
| Boss kill | 46 to 100 XP | Defeat a chapter boss for the first time. |
| Perfect strikes and guards | 32 XP | 2 XP each, up to 16 XP per mission for strikes and 16 for guards. |
| Big clears | 6 to 12 XP | Clear 2 lines with one piece, or 3. |
| No damage | 13 to 22 XP | Win without taking a hit. |
| First win today | 54 to 90 XP | The first win each day doubles your XP, up to a cap. |
| Daily visit | 15 to 43 XP | Claim your daily reward. Streaks add more. |
| Contracts | 35 to 80 XP | Finish and claim a chapter contract. |
| Boss Challenges | 65 to 160 XP | First clear, and again for the mastery goal. |
| Trials | 25 XP | Pass a weapon trial. |
| Mastery ranks | 25 to 40 XP | Claim a weapon or hero rank reward. |
| Open a chest | 3 XP | Every Victory Chest you open. |
| Hard fights | 28 to 59 XP | Even a defeat pays about 35% of a clear, for the first 2 tries of a mission each day. |
| Replays | 58 to 130 XP | The first 6 replays each day pay in full, then 8 XP each. Later chapters pay more. |

The first win of each day doubles the other rows of that win, up to the cap shown. The Hearth perk (level 27) raises that cap by half.

### Reward ladder (`LEVEL_REWARDS` in `src/core/balance.ts`)

Reshaped in the Dec 15 economy pass (critic P1-13): no 2-8 token crumbs. 18 purses of 10-25 tokens (286 in all, was 140), a Victory Chest on 16 levels
(always on 5, 15, 25 ...), an Epic+ Chest every 10, a band title on 11/21/31/41/51, ten frames, three perks and one skin no contract or scripted chest
hands out (Stormwing, Kite, level 26). Moonsworn (the scripted 1-7 chest) and Wayfarer (the first contract) are no longer level rewards: nearly every
player already owned them by then.

| Level | Reward |
| --- | --- |
| 2 | Rivet frame |
| 3 | 10 tokens |
| 4 | Copper frame |
| 5 | Victory Chest |
| 6 | 10 tokens |
| 7 | Brass frame |
| 8 | Victory Chest |
| 9 | 10 tokens |
| 10 | Epic+ Chest |
| 11 | Salt Warden title |
| 12 | 12 tokens |
| 13 | Victory Chest |
| 14 | Ember frame |
| 15 | Victory Chest |
| 16 | 12 tokens |
| 17 | Hourglass: Your free chest is ready every 7 hours. |
| 18 | Victory Chest |
| 19 | 12 tokens |
| 20 | Epic+ Chest |
| 21 | Slag Warden title |
| 22 | 15 tokens |
| 23 | Victory Chest |
| 24 | Gilt frame |
| 25 | Victory Chest |
| 26 | Stormwing skin (Kite) |
| 27 | Hearth: The first win of each day pays a bigger XP bonus. |
| 28 | 15 tokens |
| 29 | 15 tokens |
| 30 | Epic+ Chest |
| 31 | Glass Warden title |
| 32 | 15 tokens |
| 33 | Victory Chest |
| 34 | Pearl frame |
| 35 | Victory Chest |
| 36 | 20 tokens |
| 37 | Glass frame |
| 38 | Victory Chest |
| 39 | 20 tokens |
| 40 | Epic+ Chest |
| 41 | Storm Warden title |
| 42 | 20 tokens |
| 43 | Victory Chest |
| 44 | Long Hourglass: Your free chest is ready every 6 hours. |
| 45 | Victory Chest |
| 46 | Bellmetal frame |
| 47 | 20 tokens |
| 48 | Victory Chest |
| 49 | Onyx frame |
| 50 | Epic+ Chest |
| 51 | Crown Warden title |
| 52 | 20 tokens |
| 53 | Victory Chest |
| 54 | 20 tokens |
| 55 | Victory Chest |
| 56 | Regalia frame |
| 57 | 20 tokens |
| 58 | Victory Chest |
| 59 | 20 tokens |
| 60 | Epic+ Chest |

Frames (ids): `frame_rivet` Rivet (2), `frame_copper` Copper (4), `frame_brass` Brass (7), `frame_ember` Ember (14), `frame_gilt` Gilt (24), `frame_pearl` Pearl (34),
`frame_glass` Glass (37), `frame_bellmetal` Bellmetal (46), `frame_onyx` Onyx (49), `frame_regalia` Regalia (56). Each has a ring colour in `src/ui/css/level.css`.
Perks (ids): `hourglass_1` Hourglass, free chest every 7 h (17); `hearth` Hearth, bigger first-win bonus (27); `hourglass_2` Long Hourglass, free chest every 6 h (44).
Skin: Stormwing (26); pays 40 tokens instead when owned or while Kite is locked.

## Pace

Targets: level 2 after the first mission, level 5 in the first ~15 minutes, about one level per mission in chapter 1, and level 60 within ~200-250
missions' worth of play including replays and the Belfry (critic P1-13: the old curve, 30,920 XP, read as ~390 missions at 80 XP each).
The curve is `cost(n) = round5(70 + 8n + 0.1 n^2)` XP from level n to n+1 (was 0.18 n^2): level 60 at 25,325 XP.

Measured with `npx tsx scripts/sim_level.ts --table` (a synthetic player: 3 missions a day through the real `completeMission`, mostly-Good timing,
campaign in order then replays, daily claim each day; medians over 60 seeds; no Belfry, Feats or Today XP). 3.5 minutes per mission:

- Level 5 after 3 missions, level 10 after 7, level 20 after 20, level 30 after 37, level 40 after 57.
- The 80-mission campaign ends around level 50; levels 50 to 60 are about 42 replays at 4 to 5 missions a level.
- Missions to level 60 by daily volume (`sim_level.ts` default output): 3 a day 122 (was 151), 6 a day 137 (was 170), 10 a day 173 (was 226; more replays a day hit the replay tail).
- XP alone: 25,325 XP / ~110 XP for an average win is ~230 missions without the daily, first-win, Feats or Belfry XP; with them, 122-173.
- A Belfry run now pays 30 XP a floor (+30 an act, 450 a day cap): a full Toll 0 climb (12 floors, ~18 min) is 450 XP, about 3 campaign wins.

| Level | XP to next | Cumulative XP | Missions played (median) | Missions since previous level |
| --- | --- | --- | --- | --- |
| 1 | 80 | 0 | 0 | - |
| 2 | 85 | 80 | 1 | 1 |
| 3 | 95 | 165 | 1 | 0 |
| 4 | 105 | 260 | 2 | 1 |
| 5 | 115 | 365 | 3 | 1 |
| 6 | 120 | 480 | 4 | 1 |
| 7 | 130 | 600 | 4 | 0 |
| 8 | 140 | 730 | 6 | 2 |
| 9 | 150 | 870 | 7 | 1 |
| 10 | 160 | 1020 | 7 | 0 |
| 11 | 170 | 1180 | 8 | 1 |
| 12 | 180 | 1350 | 10 | 2 |
| 13 | 190 | 1530 | 10 | 0 |
| 14 | 200 | 1720 | 12 | 2 |
| 15 | 215 | 1920 | 13 | 1 |
| 16 | 225 | 2135 | 14 | 1 |
| 17 | 235 | 2360 | 16 | 2 |
| 18 | 245 | 2595 | 17 | 1 |
| 19 | 260 | 2840 | 19 | 2 |
| 20 | 270 | 3100 | 20 | 1 |
| 21 | 280 | 3370 | 22 | 2 |
| 22 | 295 | 3650 | 23 | 1 |
| 23 | 305 | 3945 | 25 | 2 |
| 24 | 320 | 4250 | 26 | 1 |
| 25 | 335 | 4570 | 28 | 2 |
| 26 | 345 | 4905 | 29 | 1 |
| 27 | 360 | 5250 | 31 | 2 |
| 28 | 370 | 5610 | 33 | 2 |
| 29 | 385 | 5980 | 35 | 2 |
| 30 | 400 | 6365 | 37 | 2 |
| 31 | 415 | 6765 | 39 | 2 |
| 32 | 430 | 7180 | 40 | 1 |
| 33 | 445 | 7610 | 43 | 3 |
| 34 | 460 | 8055 | 44 | 1 |
| 35 | 475 | 8515 | 46 | 2 |
| 36 | 490 | 8990 | 49 | 3 |
| 37 | 505 | 9480 | 51 | 2 |
| 38 | 520 | 9985 | 53 | 2 |
| 39 | 535 | 10505 | 55 | 2 |
| 40 | 550 | 11040 | 57 | 2 |
| 41 | 565 | 11590 | 59 | 2 |
| 42 | 580 | 12155 | 61 | 2 |
| 43 | 600 | 12735 | 64 | 3 |
| 44 | 615 | 13335 | 66 | 2 |
| 45 | 635 | 13950 | 68 | 2 |
| 46 | 650 | 14585 | 71 | 3 |
| 47 | 665 | 15235 | 73 | 2 |
| 48 | 685 | 15900 | 76 | 3 |
| 49 | 700 | 16585 | 78 | 2 |
| 50 | 720 | 17285 | 80 | 2 |
| 51 | 740 | 18005 | 84 | 4 |
| 52 | 755 | 18745 | 88 | 4 |
| 53 | 775 | 19500 | 92 | 4 |
| 54 | 795 | 20275 | 96 | 4 |
| 55 | 815 | 21070 | 100 | 4 |
| 56 | 830 | 21885 | 104 | 4 |
| 57 | 850 | 22715 | 109 | 5 |
| 58 | 870 | 23565 | 113 | 4 |
| 59 | 890 | 24435 | 118 | 5 |
| 60 | - | 25325 | 122 | 4 |

## Economy (sim_retention.ts, before and after)

`npx tsx scripts/sim_retention.ts` plays four synthetic personas through the real core twice with the same seeds: once never claiming level
rewards (before) and once claiming them as they arrive (after). 40 seeds, nothing spent. "Tokens" are the balance (includes duplicate tokens from
opened chests, daily rewards, bounties). Level skins count at their fallback value only when already owned. Dec 15 reshape (P1-13):

| Persona | Tokens before | Tokens after | Level tokens | Chests before | Chests after | Level chests (epic+) | Epic+ items before | Epic+ items after | Level reached | Missions |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| day-1: one 12-mission session | 41.2 | 94.3 (+129%) | 42.0 | 12.0 | 16.0 (+33%) | 4.0 (1.0) | 3.6 | 5.8 | L13 | 12 |
| day-7: 4 missions a day, two visits | 177.5 | 285.1 (+61%) | 81.0 | 42.0 | 50.6 (+21%) | 8.7 (2.0) | 10.8 | 15.1 | L25 | 28 |
| day-30: 3 missions a day, one visit | 714.4 | 1040.5 (+46%) | 260.5 | 123.0 | 142.0 (+15%) | 19.0 (5.0) | 26.1 | 34.1 | L54 | 90 |
| day-30 heavy: 8 missions a day, three visits | 1271.8 | 1695.8 (+33%) | 312.0 | 303.0 | 325.0 (+7%) | 22.0 (6.0) | 63.5 | 72.9 | L60 | 240 |

Previous ladder (same personas): level tokens 15.4 / 32.5 / 124.0 / 230.0, tokens after 62.4 / 221.3 / 872.4 / 1567.1, level chests 2 / 4 / 9.1 / 12, level reached L13 / L24 / L49 / L60.

Reading it (token inflation, honest):

- Level tokens are now 25-28% of the token income past day 1 (was 17-18%): day-7 81 of 285, day-30 261 of 1041, heavy 312 of 1696. With every other
  source claimed (Today, Feats; `sim_retention.ts` third table) total tokens after day 7 are 351 (was 254, +38%), after day 30 1188 (was 1005, +18%),
  heavy 1850 (was 1731, +7%). The 120-token catalog Legendary comes about a third sooner for a day-7 player; later players barely notice.
- Part of the rise is the shorter curve (day-30 reaches L54 instead of L49, so it collects more of the ladder), part is the bigger purses.
- Chests: +7% to +21% past day 1 (16 Victory Chests on the ladder instead of 6). Epic+ items from chests +40% for day-7, +31% day-30.
- Epic+ chests from levels use `epicPlus`: they never move or reset the pity counter, so the guarantee cadence for normal chests is unchanged.
- Tuning knobs: `LEVEL_REWARDS` purse sizes (10-25) and the number of `C` entries; `LEVEL_COST_QUAD` for pace. If day-7 inflation is too much,
  turning the level 8, 13 and 18 chests into frames or titles is the first lever (chests also feed duplicate tokens and Feats).

## For developers

Files: `src/core/xp.ts` (curve, status, awarding, XP rows, backfill; no chest import), `src/core/level.ts` (public API: re-exports xp.ts, claiming,
`xpGuide`, `estimateMissionsToLevel`, `victoryTally`), numbers in `src/core/balance.ts` block "Player level (Warden)", `scripts/sim_level.ts` (pace + income), tests in
`tests/level.test.ts`. The split avoids an import cycle: `chest.ts`, `mastery.ts`, `daily.ts` import `xp.ts`; `level.ts` imports `chest.ts`.

### API (import from `src/core/level`)

```
XpRow       = { key, label, amount }
LevelReward = { level, kind: 'tokens'|'chest'|'epicChest'|'skin'|'crest'|'title'|'frame'|'perk', amount?, id?, label, big }
LevelStatus = { level, xp, floor, next|null, progress 0..1, maxed, band, title, claimable: number[], nextReward|null,
               xpToNext, xpToNextReward, nextBig|null, xpToNextBig }
levelStatus(save)  rewardForLevel(level)|null  allLevelRewards()  levelXpFloor(level)  levelForXp(xp)  levelBandName(level)  levelTitle(level)
awardXp(save, rows) -> { save, rows, total, before, after, levelsGained }      (the XpSummary without `save` is what summaries carry)
claimLevelReward(save, level) -> { save, reward } | null        claimAllLevelRewards(save) -> { save, rewards }
xpGuide() -> [{ label, text, amount: string, min, max }]          estimateMissionsToLevel(save) -> { perMission, toNext, toNextReward, toNextBig }
victoryTally(summary) -> { player, mastery, weaponRankUp, heroRankUp, levelUps: [{ level, reward }], toNext }   xpToNextLine(status) -> 'N XP to Level 7'
ownedFrames(save)  profileFrame(save)  setProfileFrame(save, id|null)  activePerks(save)  hasPerk(save, id)  claimableLevelCount(save)
```

`CompletionSummary` (alias `MissionSummary`, progression.ts) has `xp?: XpSummary` on every win. Defeats: `recordLoss(save, missionId, nowMs)` (progression.ts, called by combat.ts
`onDefeat`) returns `{ save, xp }`; `xp` is null when the daily caps paid nothing, and is passed to the defeat screen as the `xp` route param. Other claim results gain an optional `xp`:
`claimDaily`, `claimMilestone`, `claimContract`, `completeTrial`, `completeChallenge`, `claimWeaponReward`/`claimHeroReward` (MasteryClaim), `openChest` (OpenResult).

### Save fields (all optional and additive; SAVE_VERSION stays 5)

| Field | Meaning |
| --- | --- |
| `xp` | total player XP, capped at the level-60 floor. Missing or damaged: backfilled once in `normalizeSave` |
| `levelClaims` | claimed-level bitmask, 30 levels per word (bit `(level-1) % 30` of word `floor((level-1)/30)`) |
| `xpDay` | per-local-day counters: `rep` (replays paid), `defM` per-mission defeats paid, `win` (first-win bonus taken), `last` (defeat key) |
| `profileFrame` | chosen frame id (only an owned frame counts) |

### Idempotence

| Source | Guard |
| --- | --- |
| Mission win (all rows) | `claimedTx` in `completeMission`; a second call returns early with no `xp` |
| Daily visit | one claim per local day (`claimDaily`) |
| Contract, trial, challenge first clear / mastery, record milestone | claim entitlements (`contract.*`, `trial.*`, `challenge.*`, `record.*`) |
| Mastery / hero rank claims | the rank claim bit; no ready rank, no XP |
| Chest opening | the chest is consumed; a resumed reveal returns early |
| Defeat | `xpDay.defM` caps (2 per mission per day, 6 per day) and `xpDay.last` (same attempt key pays once) |
| Replays and first win of the day | `xpDay.rep` (6 full a day) and `xpDay.win`; the day is `max(today, stored day)`, so a rewound clock never reopens a day |
| Level rewards | `levelClaims` bit per level |

### Backfill

`normalizeSave` (every load, import and cloud decode) gives a save without `xp` the XP its progress would have earned: cleared missions (clear + first clear + boss +
stars), 2 XP per mastery point, 6 per hero win, 30 per claimed contract/trial/challenge/record, 45 per fight won beyond the cleared missions; capped at the floor of level 40.
`levelClaims` stays empty, so every level up to that one is claimable ("Welcome back, you are level N"). A save that already has `xp` is only clamped.

### Sync

`progressScore` (savesync.ts) adds `floor(xp / 20)` plus one point per claimed level, so the conflict order prefers the further-along game; tests in `tests/level.test.ts`.

### Known gaps

- Only the free-chest timer and the first-win bonus are real perks; a stored second free chest, a Daily reroll and an extra trophy slot need systems that do not exist yet.
- The first win of the day uses the local day and `Date.now()`; moving the clock forward a day reopens the bonus (it is capped at 54 to 90 XP; mastery's first-win bonus has the same exposure).
- The pace and income tables are a synthetic model, not a player study.
