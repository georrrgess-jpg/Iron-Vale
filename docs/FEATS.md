# Feats: long-term goals, badges and pride

Feats are achievements with tiers. They give every kind of play a lasting goal (campaign, skill, collection, Mastery,
Warden level, daily habits, the Belfry) and a visible record of it: badges you can pin to your profile and a Feats score.
Same rules as the rest of the loop (docs/LOOP.md): every number is read from the save, nothing expires, nothing can be lost,
no guilt copy, no timers, no new currency.

## For players

- 45 feats in seven groups. Most have three tiers: Bronze, Silver, Gold. A reached tier waits until you claim it.
- Each tier pays XP. Silver and Gold also pay a few tokens; the Gold tier of eight headline feats pays a Victory Chest instead.
- Claiming a feat's first tier unlocks its badge. The badge's metal follows your best claimed tier. Pin up to three badges:
  they show on the Home level strip (when no level reward is waiting) and on the Feats plate in Settings.
- Feats score: 10 per Bronze, 25 per Silver, 50 per Gold claimed.
- Where: Rewards (gift button on Home) > Feats, Settings > Feats, the victory screen row, or a Next up card.
- When a fight completes a tier, the victory screen shows it ("Feat complete: Keen Edge Silver") with one tap to claim.
  Anything completed outside a fight shows a small toast at the top (queued, never during a fight or a chest reveal).
- Returning players: progress the save already has counts at once. The first visit shows one banner ("Feats are here, N rewards
  for what you already did") instead of a stream of toasts.

### The feats

| Group | Feat | Tiers (Bronze / Silver / Gold) | Gold pays a chest |
| --- | --- | --- | --- |
| Campaign | Long Road | Clear 10 / 40 / 80 missions | |
| Campaign | Starcatcher | Earn 30 / 120 / 240 stars | yes |
| Campaign | Clean Sheet | All 3 stars in 5 / 30 / 80 missions | |
| Campaign | Bossbreaker | Defeat 2 / 5 / 10 chapter bosses | yes |
| Campaign | Far Roads | Reach chapter 3 / 6 / 10 | |
| Campaign | Gold Seal | All 24 stars in 1 / 4 / 10 chapters | |
| Campaign | Hired Blade | Finish 3 / 12 / 30 contracts | |
| Campaign | Close Call | Win 1 / 10 / 30 missions under 20% health | |
| Combat | Keen Edge | Land 25 / 250 / 1000 Perfect strikes | |
| Combat | Iron Wall | Make 25 / 250 / 1000 Perfect guards | |
| Combat | Clean Sweep | Clear 2 lines with one piece 10 / 100 / 400 times | |
| Combat | Landslide | Clear 3 lines with one piece 3 / 30 / 120 times | |
| Combat | Shellcracker | Break armor 10 / 100 / 400 times | |
| Combat | Untouched | Win 3 / 25 / 100 missions without taking damage | |
| Combat | Clean Kill | Beat 1 / 5 / 15 bosses without taking damage | yes |
| Combat | Heroics | Use hero abilities 10 / 100 / 400 times | |
| Combat | Unbroken | Clear a line 5 / 10 / 15 trays in a row | |
| Combat | Quick Work | Win 3 / 25 / 100 missions in 6 turns or fewer | |
| Combat | Veteran | Win 10 / 100 / 500 missions | |
| Collection | Arsenal | Own 6 / 15 / 27 weapons | yes |
| Collection | Fine Steel | Own 2 / 5 / 10 Rare weapons | |
| Collection | Heirloom | Own 1 / 5 / 10 Epic weapons | |
| Collection | Legend | Own 1 / 2 / 3 Legendary weapons | |
| Collection | Wardrobe | Own 4 / 9 / 17 armor sets | |
| Collection | Many Faces | Win with 2 / 4 / 6 different heroes | |
| Collection | Fellowship | Unlock 2 / 4 / 6 heroes | |
| Collection | Lockpick | Open 10 / 75 / 250 chests | |
| Collection | Heraldry | Earn 1 / 2 / 3 boss crests | |
| Mastery | Weaponmaster | Mastery rank 3 / 6 / 10 with a weapon | yes |
| Mastery | Many Hands | 2 / 6 / 12 weapons at rank 3 | |
| Mastery | Drill Yard | 10 / 40 / 120 Mastery ranks in total | |
| Mastery | Warlord | Hero rank 2 / 3 / 5 | |
| Mastery | Muster | 2 / 4 / 6 heroes at hero rank 2 | |
| Mastery | Proven | Pass 1 / 4 / 7 weapon trials | |
| Mastery | Duelist | Clear 1 / 2 / 3 Boss Challenges | |
| Warden | Warden | Warden level 10 / 30 / 60 | yes |
| Warden | Framed | Own 1 / 3 / 5 profile frames | |
| Warden | Decorated | Unlock 5 / 15 / 30 feat badges | |
| Daily | Faithful | A 3 / 7 / 30 day gift streak (best ever) | yes |
| Daily | Daybook | Finish 1 / 10 / 50 Today boards | |
| Daily | Windfall | Claim 3 / 20 / 80 free chests | |
| Belfry | Bell Ringer | Finish 1 / 10 / 40 Belfry runs | |
| Belfry | High Ground | Reach floor 4 / 8 / 12 | |
| Belfry | Summit | Win 1 / 5 / 20 Belfry runs | yes |
| Belfry | Stormproof | Win at Toll 1 / 3 / 5 | |

The Belfry group appears once the save has a Belfry run on record (or, with `CLIMB_FEATS_LIVE` on, as soon as the Belfry unlocks).

### Tier rewards (`TIER_REWARD` in core/feats.ts)

| Tier | XP | Tokens | Score |
| --- | --- | --- | --- |
| Bronze | 25 | 0 | 10 |
| Silver | 50 | 2 | 25 |
| Gold | 100 | 3 (or a Victory Chest on the eight marked feats) | 50 |

## Economy (scripts/sim_retention.ts, last section)

Measured with the real core: 40 seeds, both columns claim level rewards and the Today bonus and get the same synthetic combat events per
win (Perfect strikes and guards from the mission stats, 1 to 3 armor breaks, a multi-line clear when the stats have one, an ability 60% of
the time). "Before" never claims feats, "after" claims them at the end of every visit. The weekly share compares tokens earned after
the end of day 1 and includes indirect tokens (feat XP reaching level rewards sooner, duplicates from feat chests).

| Persona | Tokens before | Tokens after | Feat tokens (direct) | Feat chests | Tiers claimed | Weekly feats share after day 1 |
| --- | --- | --- | --- | --- | --- | --- |
| day-1: one 12-mission session | 65.5 | 76.0 (+16%) | 4.0 | 0 | 19.5 | n/a (one day: +10.5 tokens, the welcome) |
| day-7: 4 missions a day | 238.1 | 253.7 (+6.6%) | 10.1 | 0 | 33.3 | 7.0% (+17.6 / week) |
| day-30: 3 missions a day | 916.4 | 1005.1 (+9.7%) | 65.0 | 3.0 | 62.2 | 9.8% (+21.4 / week) |
| day-30 heavy: 8 missions a day | 1633.2 | 1731.0 (+6.0%) | 87.2 | 4.0 | 73.2 | 6.2% (+23.4 / week) |

Target: feats income at most about 10% of token income per week after the first day. Tried and rejected: Silver 2 / Gold 5 tokens with
60 / 120 XP (day-30 11.9%), Silver 2 / Gold 4 (11.1%). Knobs: `TIER_REWARD` token and XP amounts and `goldChest` flags. The sim plays one
hero and no six-turn wins, so Many Faces and Quick Work are not in it (together at most 10 tokens over a whole game).

## For developers

Files: `src/core/feats.ts` (definitions, evaluation, claims, pins, announcements, the goal source), `src/core/feat_stats.ts` (the lifetime
counters and the event interface; imports only types), `src/ui/feats.ts` (screen, toast queue, victory row, welcome),
`src/ui/feat_badge.ts` (SVG badges, pinned row, Settings plate), `src/ui/css/feats.css`, `tests/feats.test.ts`.

### API (import from `src/core/feats`)

```
FEATS, FEAT_GROUPS, activeFeats(save?), activeGroups(save?), getFeat(id)
featViews(save) -> FeatView[] { def, value, reached, claimed, claimable, next, progress, stepProgress, focus, done }
featView(save, id)   featSummary(save) -> { score, maxScore, tiersClaimed, tiersTotal, claimable, badges }   featClaimableCount(save)
claimFeats(save, id | null) -> { save, ok, tiers[{ id, tier, name, reward }], tokens, chests, xp? }      (null = every feat)
tierName(nTiers, i)  tierReward(def, i)  featText(def, i)  featEntitlement(id, i)
pinnedBadges(save)  togglePin(save, id)  badgeTier(save, id)  recentClaims(save)
unseenTiers(save)  markSeen(save)  featsFirstLook(save)        (announcements)
almostFeat(save)                                              (goal director source, 75%+ of the current step)
featEvent(save, { kind: 'runEnd', id, floor, score, heat, won })   (other modes; idempotent per run id)
```

### Save fields (optional, additive; SAVE_VERSION unchanged)

| Field | Meaning |
| --- | --- |
| `featStats` | lifetime counters the save did not keep: `ps` Perfect strikes, `pg` Perfect guards, `mc` 2+ line clears, `tc` 3+ line clears, `ar` armor breaks, `ab` abilities, `wins`, `fl` flawless wins, `fb` flawless boss wins, `cc` wins under 20% health, `qw` wins in 6 turns or fewer, `bw` boss wins, `td` Today boards, `runs` / `rw` / `floor` / `score` / `heat` Belfry, `rid` last 16 run ids |
| `feats.seen` | tiers reached per feat that were already announced (toast or victory row) |
| `feats.pins` | up to three pinned badge ids |
| `feats.recent` | last 8 claimed tiers (`id:tier`) for the Recent filter |
| entitlements `feat.<id>.<tier>.v1` | one per claimed tier (the claim guard) |

Everything else a feat reads already lives in the save: stars and clears, trophies, chests opened (`chestsOpened`), weapons and skins,
`heroWins`, Mastery, Warden XP and frames, the gift streak (`daily.best`), free chest claims, contract / trial entitlements, challenge
records, crests and the Belfry records (`climb.runs`, `climb.wins`, `climb.bestFloor`, `climb.toll`).

### Hooks (one line each)

| Where | What | Guard |
| --- | --- | --- |
| `contracts.recordProgressEvents` | `noteFeatProgress(save, fresh)`: strikes, guards, armor breaks, multi-line clears, abilities | only events whose id was never seen |
| `progression.completeMission` | `noteFeatWin`: wins, flawless, boss, close call, quick win | inside the `claimedTx` guard, before hero wins move |
| `daily3.markDaily3Claimed` | `noteFeatToday` | only on the unclaimed -> claimed flip |
| `run.claimRunRewards` | `featEvent(runEnd)` | paid once per run id (and the feat counter keeps the last 16 ids) |
| `goals.ts` | `featGoal` (almost there), `claim.feats` (collect), `claimables` / `claimEverything` item `feats` | claims are entitlements |
| UI | Rewards hub row and badge count, victory row, Settings plate, Home strip pins, goal CTA route `feats` | |

### Backfill

A save without `featStats` reads an estimate: Perfect strikes from `best.perfectsTotal`, wins from `heroWins` / `best.fightsWon`, boss
wins from trophies, and, on the low side, the counters nobody kept (Perfect guards = half the Perfect strikes, multi-line clears = half
the wins, triple clears = 5% of wins, armor breaks = wins, abilities = half the wins; flawless, close calls and quick wins start at 0). The
first hook that writes freezes that estimate as the base. Saves without `feats.seen` announce nothing until the first check marks all
reached tiers as seen (and shows the one welcome banner if any are claimable).

### Rules for adding a feat

1. Read the number from the save; add a counter to `featStats` only when the save has no such number, and bump it behind an existing guard.
2. Name it by docs/NAMING_GUIDE.md (one or two concrete words, fits a row at 320 px).
3. Targets ascending, reachable in normal play; give a `one` text when a target is 1.
4. Re-run `npx tsx scripts/sim_retention.ts` and keep the weekly share near 10%.
