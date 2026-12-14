# The progression loop: what next, what I get, how close

One rule: at any screen the player can answer three questions in two seconds. What do I do next, what will I get, how close am I.
Everything below reads real save state. No fake timers, no guilt copy, no new currency.

## Pieces

| Piece | File | What it does |
| --- | --- | --- |
| Goal director | `src/core/goals.ts` | `nextGoals(save, nowMs)` returns a ranked list. Tiers: ready (daily gift, free chest, Today bonus), almost there (Warden level within one typical mission of XP, weapon Mastery rank within 3 Mastery, hero rank 1 win away, a contract one step from done, a third star, free chest within 30 min, Today 2/3), the next campaign step (guaranteed weapon on a first clear, else the chest), then collect (unclaimed levels, Mastery, contracts, milestones). Each goal: `id, kind, title, detail, progress 0..1, reward{icon,label}, cta{label, route|action}, urgency`. |
| Today board | `src/core/daily3.ts` | Three small goals per local day, deterministic from the day number. Pool: win 2 fights, win with a second hero, 3 Perfect strikes, 3 Perfect guards, clear 2 lines with one piece, open a chest. Opens after the first mission is cleared. |
| Today bonus, claim all, pity line | `src/core/goals.ts` | `claimDailyBonus` (Victory Chest + 60 XP, once per day), `claimables` / `claimEverything` (one tap pays every ready reward, level rewards last), `pityLine` ("Epic or better guaranteed within N chests"). |
| UI | `src/ui/goals.ts`, `src/ui/css/goals.css` | Next up card, Today pill and sheet, What's next footer, Rewards hub extras (claim all, chest odds + pity), reward icons. |

## Where it shows

- Home: under Play, one row (chests waiting with the Epic+ pity line, and `Today n/3`) and the Next up card (the best goal that is not "play the next mission", since the mission card and Play already are that).
  It replaced the Mastery pill and the old "NEXT" goal row. The Mastery rank shows up as a goal when it is close, and as a claim in the Rewards hub.
- Victory: after XP, loot, Mastery and contracts, a What's next row with one tap (next mission with its guaranteed reward, "72 XP to Level 8", a ready gift).
  It replaced the old "Next goal" row, which was hidden under 640 px of height. Defeat shows only close, fight-related goals (Retry stays primary).
- Campaign map: the dock lists what the selected mission pays (guaranteed weapon on a first clear, Victory Chest, chapter star reward) and marks "Recommended next".
- Rewards hub: Claim all, a Today row, a Contracts row, and "Chest odds" with the pity line.

## Save fields (optional, additive, SAVE_VERSION unchanged)

- `daily3 { day, ids[3], progress[3], claimed, seen[], base }`: today's board. Replaced lazily on the first touch of a new day.
- `chestsOpened`: lifetime opened chests (bumped by `openChest`). The chest goal counts opens since the board was first seen that day.
- Cloud sync treats the save as opaque JSON. `progressScore` adds one point per five chests opened. The board itself is per-day and is not part of the score.

Idempotence: `completeMission` calls `noteDailyWin` inside its `claimedTx` guard (and the board also remembers the last 8 tx ids), so a reload or a repeated call counts nothing twice.
The board uses the local day and the clock high-water mark, so setting the clock back never reopens a day.

## Economy (scripts/sim_retention.ts, last section)

Today bonus = one Victory Chest + 60 XP (36 for finishing, 8 per goal). No tokens: tokens come only from what the extra chest turns into (duplicates).
Measured with the real core, 40 seeds, level rewards claimed in both columns:

| Persona | Tokens | Chests |
| --- | --- | --- |
| day-1, one 12-mission session | +4% | +7% |
| day-7, 4 missions a day | +7% | +9% |
| day-30, 3 missions a day | +6% | +13% |
| day-30 heavy, 8 missions a day | +4% | +6% |

Warden level rewards add about +22 to +25% tokens, so the total is about +28 to +32%, under the +35% ceiling.
A player claims the bonus on about 55% to 65% of days in the sim (it needs a win, the skill goals and a chest open).

## Rules for adding goals

1. Read the number from the save; never store a countdown. The only clocks are the free chest and the daily gift, which already exist.
2. Title says what to do, detail says how, reward says what. No "don't miss", no "lose", no streak guilt.
3. A new goal needs a test in `tests/goals.test.ts` and must fit in one line at 320 px wide.
