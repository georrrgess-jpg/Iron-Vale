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

| Level | Reward |
| --- | --- |
| 2 | 2 tokens |
| 3 | 2 tokens |
| 4 | 2 tokens |
| 5 | Victory Chest |
| 6 | 2 tokens |
| 7 | 2 tokens |
| 8 | Rivet frame |
| 9 | 2 tokens |
| 10 | Epic+ Chest |
| 11 | Salt Warden title |
| 12 | 2 tokens |
| 13 | 2 tokens |
| 14 | 3 tokens |
| 15 | Victory Chest |
| 16 | 3 tokens |
| 17 | Hourglass: Your free chest is ready every 7 hours. |
| 18 | Brass frame |
| 19 | 3 tokens |
| 20 | Epic+ Chest |
| 21 | Slag Warden title |
| 22 | 3 tokens |
| 23 | 3 tokens |
| 24 | 3 tokens |
| 25 | Victory Chest |
| 26 | 4 tokens |
| 27 | Hearth: The first win of each day pays a bigger XP bonus. |
| 28 | Gilt frame |
| 29 | 4 tokens |
| 30 | Epic+ Chest |
| 31 | Glass Warden title |
| 32 | 4 tokens |
| 33 | 4 tokens |
| 34 | 4 tokens |
| 35 | Victory Chest |
| 36 | Wayfarer armor |
| 37 | 5 tokens |
| 38 | Glass frame |
| 39 | 5 tokens |
| 40 | Epic+ Chest |
| 41 | Storm Warden title |
| 42 | 5 tokens |
| 43 | 6 tokens |
| 44 | Long Hourglass: Your free chest is ready every 6 hours. |
| 45 | Victory Chest |
| 46 | 6 tokens |
| 47 | 6 tokens |
| 48 | Onyx frame |
| 49 | 7 tokens |
| 50 | Epic+ Chest |
| 51 | Crown Warden title |
| 52 | 7 tokens |
| 53 | 7 tokens |
| 54 | 8 tokens |
| 55 | Victory Chest |
| 56 | Moonsworn armor |
| 57 | 8 tokens |
| 58 | 8 tokens |
| 59 | 8 tokens |
| 60 | Epic+ Chest |

Frames (ids): `frame_rivet` Rivet (8), `frame_brass` Brass (18), `frame_gilt` Gilt (28), `frame_glass` Glass (38), `frame_onyx` Onyx (48).
Perks (ids): `hourglass_1` Hourglass, free chest every 7 h (17); `hearth` Hearth, bigger first-win bonus (27); `hourglass_2` Long Hourglass, free chest every 6 h (44).
Skins: Wayfarer (36) and Moonsworn (56); an owned skin pays 30 / 60 tokens instead.

## Pace

Targets: level 2 after the first mission, level 5 in the first ~25 minutes, about one level per mission in chapter 1, 2 per level through the middle,
3 to 5 near the end of the campaign, and a long tail of replays for the last levels. The curve is `cost(n) = round5(70 + 8n + 0.18 n^2)` XP from level n to n+1.

Measured with `npx tsx scripts/sim_level.ts --table` (a synthetic player: 3 missions a day through the real `completeMission`, mostly-Good timing,
campaign in order then replays, daily claim each day; medians over 60 seeds). 3.5 minutes per mission:

- Level 5 after 3 missions (about 11 minutes), level 10 after 8 (about 28 minutes), level 20 after about 20 missions, level 30 after about 40.
- The 80-mission campaign ends around level 49; levels 50 to 60 are replays at 4 to 6 missions a level (about 60 more missions).
- A typical first-clear win is worth 120 XP in chapter 1 up to 230 in chapter 10; a replay 76 up to 148 (before the first-win-of-the-day bonus).

| Level | XP to next | Cumulative XP | Missions played (median) | Missions since previous level |
| --- | --- | --- | --- | --- |
| 1 | 80 | 0 | 0 | - |
| 2 | 85 | 80 | 1 | 1 |
| 3 | 95 | 165 | 1 | 0 |
| 4 | 105 | 260 | 2 | 1 |
| 5 | 115 | 365 | 3 | 1 |
| 6 | 125 | 480 | 4 | 1 |
| 7 | 135 | 605 | 4 | 0 |
| 8 | 145 | 740 | 6 | 2 |
| 9 | 155 | 885 | 7 | 1 |
| 10 | 170 | 1040 | 8 | 1 |
| 11 | 180 | 1210 | 9 | 1 |
| 12 | 190 | 1390 | 10 | 1 |
| 13 | 205 | 1580 | 11 | 1 |
| 14 | 215 | 1785 | 12 | 1 |
| 15 | 230 | 2000 | 13 | 1 |
| 16 | 245 | 2230 | 15 | 2 |
| 17 | 260 | 2475 | 16 | 1 |
| 18 | 270 | 2735 | 18 | 2 |
| 19 | 285 | 3005 | 19 | 1 |
| 20 | 300 | 3290 | 21 | 2 |
| 21 | 315 | 3590 | 23 | 2 |
| 22 | 335 | 3905 | 24 | 1 |
| 23 | 350 | 4240 | 26 | 2 |
| 24 | 365 | 4590 | 28 | 2 |
| 25 | 385 | 4955 | 30 | 2 |
| 26 | 400 | 5340 | 32 | 2 |
| 27 | 415 | 5740 | 34 | 2 |
| 28 | 435 | 6155 | 36 | 2 |
| 29 | 455 | 6590 | 38 | 2 |
| 30 | 470 | 7045 | 40 | 2 |
| 31 | 490 | 7515 | 42 | 2 |
| 32 | 510 | 8005 | 44 | 2 |
| 33 | 530 | 8515 | 46 | 2 |
| 34 | 550 | 9045 | 49 | 3 |
| 35 | 570 | 9595 | 51 | 2 |
| 36 | 590 | 10165 | 54 | 3 |
| 37 | 610 | 10755 | 56 | 2 |
| 38 | 635 | 11365 | 58 | 2 |
| 39 | 655 | 12000 | 61 | 3 |
| 40 | 680 | 12655 | 64 | 3 |
| 41 | 700 | 13335 | 66 | 2 |
| 42 | 725 | 14035 | 69 | 3 |
| 43 | 745 | 14760 | 72 | 3 |
| 44 | 770 | 15505 | 74 | 2 |
| 45 | 795 | 16275 | 77 | 3 |
| 46 | 820 | 17070 | 80 | 3 |
| 47 | 845 | 17890 | 84 | 4 |
| 48 | 870 | 18735 | 88 | 4 |
| 49 | 895 | 19605 | 92 | 4 |
| 50 | 920 | 20500 | 97 | 5 |
| 51 | 945 | 21420 | 102 | 5 |
| 52 | 975 | 22365 | 107 | 5 |
| 53 | 1000 | 23340 | 112 | 5 |
| 54 | 1025 | 24340 | 117 | 5 |
| 55 | 1055 | 25365 | 122 | 5 |
| 56 | 1080 | 26420 | 128 | 6 |
| 57 | 1110 | 27500 | 133 | 5 |
| 58 | 1140 | 28610 | 139 | 6 |
| 59 | 1170 | 29750 | 145 | 6 |
| 60 | - | 30920 | 151 | 6 |

## Economy (sim_retention.ts, before and after)

`npx tsx scripts/sim_retention.ts` plays four synthetic personas through the real core twice with the same seeds: once never claiming level
rewards (before) and once claiming them as they arrive (after). 40 seeds, nothing spent. "Tokens" are the balance (includes duplicate tokens from
opened chests, daily rewards, bounties). Level skins count at their fallback value only when already owned.

| Persona | Tokens before | Tokens after | Level tokens | Chests before | Chests after | Level chests (epic+) | Epic+ items before | Epic+ items after | Level reached | Missions |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| day-1: one 12-mission session | 41.2 | 62.6 (+52%) | 15.7 | 12.0 | 14.0 (+17%) | 2.0 (1.0) | 3.6 | 5.0 | L13 | 12 |
| day-7: 4 missions a day, two visits | 177.6 | 221.3 (+25%) | 32.4 | 42.0 | 46.0 (+10%) | 4.0 (2.0) | 10.8 | 12.8 | L23 | 28 |
| day-30: 3 missions a day, one visit | 714.4 | 873.2 (+22%) | 124.0 | 123.0 | 132.1 (+7%) | 9.1 (4.1) | 26.1 | 30.6 | L49 | 90 |
| day-30 heavy: 8 missions a day, three visits | 1271.8 | 1570.0 (+23%) | 230.0 | 303.0 | 315.0 (+4%) | 12.0 (6.0) | 63.5 | 71.1 | L60 | 240 |

Reading it:

- Level tokens alone are 17-18% of the token income (day-7: 32 of 178; day-30: 124 of 714; heavy: 230 of 1272). With the duplicate tokens of the extra
  chests the total rises 22-25% for day-7 and later. Day-1 looks large (+52%) only because the base is 41 tokens; it is +22 tokens.
- Chests: +4% to +10% past day 1 (a chest every 5 levels; levels come faster than missions early, so day 1 shows +17%).
- Epic+ items from chests: +18% for day-7 (2 guaranteed Epic+ chests by level 20), +17% for day-30 and +12% for the heavy player (day 1: +39% on a base of 3.6 items). Level Epic+ chests use `epicPlus`: they never move or reset the
  pity counter (test: "an Epic+ chest from a level never moves the pity counter"), so the guarantee cadence for normal chests is unchanged.
- Hourglass (7 h at level 17, 6 h at level 44) only matters to players who open the game at least every 6 to 7 hours: at most one extra free chest a day for them, nothing for everyone else.
- Tuning knobs: `LEVEL_REWARDS` token amounts (each token level is 2 to 8 tokens), `LEVEL_COST_*`. Doubling or halving token amounts moves the token share linearly.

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
