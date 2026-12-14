# Ironvale — copy inventory

Every visible string hard-coded in the implemented menus, grouped by screen, with its file and line.
Generated from the source by a literal scan and then reviewed; strings built from data (item, hero, mission and enemy names,
descriptions, contract and trial text, challenge rule cards) are listed by source table in the last section.

Conventions applied in the shell/menu pass (master prompt §7):

- Sentence case for controls and most UI; the display serif only for short headings (ribbons, region and item names).
- Short verbs: Play, Start, Resume, Equip, Try, Claim, Continue, Show, Close.
- Mechanics copy uses real numbers and conditions (for example "+3 bonus guard", "Win in 10 turns or fewer", "Good blocks 25%, Perfect 50%").
- Passive weapon perk = "Ability"/perk line on the weapon; active hero ability = "Ability" on the hero; cosmetic = "Cosmetic only: changes appearance, never stats."
- Changing values use tabular numerals (`.num`, `--t-numeric`).
- Critical text (instructions, prices, item effects, unlock conditions) wraps; only long decorative names may clamp, and their full text stays in the aria-label or detail panel.

Type roles (CSS tokens in `src/ui/styles.css`): `--t-display`, `--t-title`, `--t-body` (16 px), `--t-secondary` (14 px), `--t-label` (13 px), `--t-numeric`, `--t-button`. All are rem-based so the root text size scales them.

Status column: **ok** = reviewed, no change; **edited** = changed in this pass (old text in the note); **owner** = belongs to another workstream (listed, not edited).

## Shell and navigation

| String | Where | Status / note |
| --- | --- | --- |
| bg_map_c{min} | `src/app/app.ts:300` | ok |
| ironvale.navSeen | `src/ui/navbar.ts:25` | ok |
| Home | `src/ui/navbar.ts:47` | ok |
| Campaign | `src/ui/navbar.ts:48` | ok |
| Armory | `src/ui/navbar.ts:49` | edited — was “Collection” (tab renamed; `collection` route kept as alias) |
| Heroes | `src/ui/navbar.ts:50` | ok |
| Journal | `src/ui/navbar.ts:51` | ok |
| {length} chest{length > 1 ? 's' :} to open | `src/ui/navbar.ts:63` | ok |
| {newChal} new Boss Challenge{newChal > 1 ? 's' } | `src/ui/navbar.ts:64` | ok |
| {newWeapons} new weapon{newWeapons > 1 ? '} | `src/ui/navbar.ts:65` | ok |
| {newHeroStuff} new | `src/ui/navbar.ts:66` | ok |
| {claim} reward{claim > 1 ? 's' : } to claim | `src/ui/navbar.ts:67` | ok |
| Main | `src/ui/navbar.ts:79` | ok — screen-reader label |
| {label}, {id]} | `src/ui/navbar.ts:111` | ok |

## Title / startup

| String | Where | Status / note |
| --- | --- | --- |
| Loading | `src/ui/screens/title.ts:136` | ok — screen-reader label |
| Continue | `src/ui/screens/title.ts:138` | ok |
| Settings | `src/ui/screens/title.ts:143` | ok |
| Retry | `src/ui/screens/title.ts:241` | ok |
| Some art didn't load ({length} of {length}). Check your connection. | `src/ui/screens/title.ts:244` | ok |

## Home

| String | Where | Status / note |
| --- | --- | --- |
| {chapter}-{index} · {name} | `src/ui/screens/home.ts:26` | ok |
| Equipped: {name ?? ''} with {name ?? ''}. Change hero | `src/ui/screens/home.ts:56` | ok |
| Guaranteed:  | `src/ui/screens/home.ts:74` | ok |
| First clear:  | `src/ui/screens/home.ts:75` | ok |
| Chance at  | `src/ui/screens/home.ts:76` | ok |
| {itemId)} {chance ?? 0)} | `src/ui/screens/home.ts:76` | ok |
|  • Fight {encounterIndex + 1}/{length} | `src/ui/screens/home.ts:77` | ok |
| {resuming ? 'Missio}: {region}, {missionLabel}. Open campaign | `src/ui/screens/home.ts:78` | ok |
| {chapter}-{index} • {name}{fight} | `src/ui/screens/home.ts:82` | ok |
| Resume | `src/ui/screens/home.ts:87` | ok |
| Play | `src/ui/screens/home.ts:87` | ok |
| Open chest | `src/ui/screens/home.ts:94` | ok |
| +{tokens} tokens (chapter bounties for bosses you already beat) | `src/ui/screens/home.ts:127` | ok |
| r-{itemRarity} | `src/ui/screens/home.ts:128` | ok |
| {itemName} added to your collection | `src/ui/screens/home.ts:128` | ok |
| {name ?? hero} joins your party | `src/ui/screens/home.ts:129` | ok |
| Welcome back | `src/ui/screens/home.ts:131` | ok |
| Your progress carried over | `src/ui/screens/home.ts:132` | ok |
| Everything you earned is still here. This update also gave you rewards you had already qualified for: | `src/ui/screens/home.ts:134` | ok |
| Everything you earned is still here: heroes, gear, stars, chests and tokens. | `src/ui/screens/home.ts:135` | ok |
| Continue | `src/ui/screens/home.ts:137` | ok |
| Next | `src/ui/journal.ts:15` | ok |
| This chapter | `src/ui/journal.ts:15` | ok |
| Collection | `src/ui/journal.ts:15` | ok |
| {progress[0]} / {progress[1]}${g.unit ?  | `src/ui/journal.ts:19` | ok |
| tier t-{k} | `src/ui/journal.ts:25` | ok |
| Ready | `src/ui/journal.ts:26` | ok |
| Open journal. {short)}. {chapter)}. {long)}. | `src/ui/journal.ts:37` | ok |

## Campaign and Boss Challenge panel

| String | Where | Status / note |
| --- | --- | --- |
| Mission | `src/ui/screens/campaign.ts:34` | ok |
| Challenge | `src/ui/screens/campaign.ts:34` | ok |
| Boss | `src/ui/screens/campaign.ts:34` | ok |
| Previous chapter | `src/ui/screens/campaign.ts:93` | ok |
| Next chapter | `src/ui/screens/campaign.ts:94` | ok |
| Campaign | `src/ui/screens/campaign.ts:100` | ok |
| Chapter {chapter} | `src/ui/screens/campaign.ts:102` | ok |
| Goal reached | `src/ui/screens/campaign.ts:111` | ok |
| Next goal | `src/ui/screens/campaign.ts:111` | ok |
| Collection goal: {itemId)}. {source} | `src/ui/screens/campaign.ts:113` | ok |
| {chapter}-{index} {name}${cleared ?  | `src/ui/screens/campaign.ts:127` | ok |
| Chest | `src/ui/screens/campaign.ts:155` | ok |
| New weapon | `src/ui/screens/campaign.ts:155` | ok |
| Complete the mission | `src/ui/screens/campaign.ts:161` | ok |
| Finish above {hpStarThreshold * }% HP | `src/ui/screens/campaign.ts:162` | ok |
| Clear {chapter}-{index} {name} to unlock | `src/ui/screens/campaign.ts:166` | ok |
| Locked | `src/ui/screens/campaign.ts:166` | ok |
| Replay | `src/ui/screens/campaign.ts:168` | ok |
| Start | `src/ui/screens/campaign.ts:168` | ok |
| Reward:  | `src/ui/screens/campaign.ts:172` | ok |
| {tutorialChest)} (guaranteed) | `src/ui/screens/campaign.ts:172` | ok |
| First clear:  | `src/ui/screens/campaign.ts:175` | ok |
| Victory Chest • chance at  | `src/ui/screens/campaign.ts:177` | ok |
| {itemId)} {chance ?? 0)} | `src/ui/screens/campaign.ts:177` | ok |
| Guaranteed:  | `src/ui/screens/campaign.ts:178` | ok |
| Stars {nStars}/3 | `src/ui/screens/campaign.ts:181` | ok |
| kind k-{kind} | `src/ui/screens/campaign.ts:185` | ok |
| Challenges | `src/ui/screens/campaign.ts:224` | ok |
| Boss challenges: {cleared} of {length} cleared, {ready} unlocked | `src/ui/screens/campaign.ts:225` | ok |
| Boss challenges | `src/ui/screens/campaign.ts:236` | ok |
| Close | `src/ui/screens/campaign.ts:236` | ok |
| Optional rematches with set rules and a fixed loadout. HP is full on entry and nothing is spent. | `src/ui/screens/campaign.ts:237` | ok |
| Mastered | `src/ui/screens/campaign.ts:290` | ok |
| Cleared | `src/ui/screens/campaign.ts:290` | ok |
| New | `src/ui/screens/campaign.ts:290` | ok |
| bc-state st-{toLowerCase} | `src/ui/screens/campaign.ts:294` | ok |
| Personal best:  | `src/ui/screens/campaign.ts:299` | ok |
|  · {bestHp} HP left | `src/ui/screens/campaign.ts:300` | ok |
| Rules | `src/ui/screens/campaign.ts:309` | ok |
| Loaner loadout | `src/ui/screens/campaign.ts:310` | ok |
| {hero} · {weapon} | `src/ui/screens/campaign.ts:314` | ok |
| {maxHp} HP · {family) : ''} | `src/ui/screens/campaign.ts:315` | ok |
| Rewards | `src/ui/screens/campaign.ts:316` | ok |
| First clear | `src/ui/screens/campaign.ts:319` | ok |
| Claimed | `src/ui/screens/campaign.ts:319` | ok |
| Mastery: {text} | `src/ui/screens/campaign.ts:322` | ok |
| {rewardText} (cosmetic) | `src/ui/screens/campaign.ts:322` | ok |
| Replays record personal bests only — no repeat rewards | `src/ui/screens/campaign.ts:323` | ok |
| Play again | `src/ui/screens/campaign.ts:324` | ok |
| Greatsword | `src/ui/screens/campaign.ts:328` | ok |
| Twin blades | `src/ui/screens/campaign.ts:328` | ok |
| Hammer | `src/ui/screens/campaign.ts:328` | ok |
| Spear | `src/ui/screens/campaign.ts:328` | ok |
| Bow | `src/ui/screens/campaign.ts:328` | ok |

## Mission preview

| String | Where | Status / note |
| --- | --- | --- |
| Back | `src/ui/screens/preview.ts:45` | ok |
| {region} • {chapter}-{index} | `src/ui/screens/preview.ts:46` | ok |
| ${m.encounters.length > 1 ?  | `src/ui/screens/preview.ts:63` | ok |
|  : ''}{maxHp} HP${e.enemy.armor ?  | `src/ui/screens/preview.ts:63` | ok |
|  : ''}${e.enemy.boss ?  | `src/ui/screens/preview.ts:63` | ok |
| Hero | `src/ui/screens/preview.ts:78` | ok |
| Change | `src/ui/screens/preview.ts:78` | ok |
| {family)} • ATK {0$/, '')}${mi.level ?  | `src/ui/screens/preview.ts:81` | ok |
| rarity {r} | `src/ui/screens/preview.ts:90` | ok |
| {toUpperCase}{slice} {rarity[r])} | `src/ui/screens/preview.ts:90` | ok |
| Victory Chest odds | `src/ui/screens/preview.ts:91` | ok — screen-reader label |
| Odds | `src/ui/screens/preview.ts:91` | ok |
|  {chance)} | `src/ui/screens/preview.ts:96` | ok |
| Enemies | `src/ui/screens/preview.ts:102` | ok |
| Stars | `src/ui/screens/preview.ts:103` | ok |
| Reward | `src/ui/screens/preview.ts:105` | ok |
| Resume | `src/ui/screens/preview.ts:108` | ok |
| Start | `src/ui/screens/preview.ts:108` | ok |
| {chapter}-{index} {name} | `src/ui/screens/preview.ts:125` | ok |
| Abandon {label} in progress? | `src/ui/screens/preview.ts:126` | ok |
| That fight ends as a loss. Contract progress you already earned in it still counts. | `src/ui/screens/preview.ts:128` | ok |
| Abandon and start | `src/ui/screens/preview.ts:130` | edited — was “Abandon & Start” |
| Resume {chapter}-{index} | `src/ui/screens/preview.ts:135` | ok |

## Armory (collection route)

| String | Where | Status / note |
| --- | --- | --- |
| Defeat {boss} ({id}-8) | `src/ui/screens/collection.ts:28` | ok |
| Discover {region} | `src/ui/screens/collection.ts:30` | ok |
| First clear of the {title} (Boss Challenge) | `src/ui/screens/collection.ts:32` | ok |
| Clear {chapter}-{index} {name} or Victory Chests | `src/ui/screens/collection.ts:34` | ok |
| Victory Chests or tokens | `src/ui/screens/collection.ts:34` | ok |
| {tokens} tokens. Open token catalog | `src/ui/screens/collection.ts:61` | ok |
| Back | `src/ui/screens/collection.ts:64` | ok |
| Armory | `src/ui/screens/collection.ts:65` | edited — was “Collection” (tab renamed; `collection` route kept as alias) |
| Undiscovered | `src/ui/screens/collection.ts:99` | ok |
| Not owned | `src/ui/screens/collection.ts:99` | ok |
| Equipped | `src/ui/screens/collection.ts:105` | ok |
| {name}{weapon ? ', equipp}{have ? '' : ', not}{id) ? ', new' : ''} | `src/ui/screens/collection.ts:106` | ok |
| Attack | `src/ui/screens/collection.ts:140` | ok |
| Attack vs equipped | `src/ui/screens/collection.ts:140` | ok |
|  {d > 0 ? '+' : d < }{abs} | `src/ui/screens/collection.ts:141` | ok |
| Same ability as equipped | `src/ui/screens/collection.ts:145` | ok |
| Equipped: {family]} | `src/ui/screens/collection.ts:145` | ok |
| Mastered | `src/ui/screens/collection.ts:148` | ok |
| Mastery {level} | `src/ui/screens/collection.ts:148` | ok |
| Discover its region to reveal this weapon. | `src/ui/screens/collection.ts:151` | ok |
| {description} {family]} | `src/ui/screens/collection.ts:151` | ok |
| Try | `src/ui/screens/collection.ts:155` | edited — was “Preview” (opens a practice fight, so the verb is Try) |
| Equip | `src/ui/screens/collection.ts:160` | ok |
| {name} equipped | `src/ui/screens/collection.ts:164` | ok |
| Goal set | `src/ui/screens/collection.ts:168` | ok |
| Set goal | `src/ui/screens/collection.ts:168` | ok |
| Goal: {name} | `src/ui/screens/collection.ts:169` | ok |
| Buy {price} | `src/ui/screens/collection.ts:171` | ok |
| Show details for {name} | `src/ui/screens/collection.ts:178` | ok |
| Attack {fmt} | `src/ui/screens/collection.ts:185` | ok |
| Collapse details | `src/ui/screens/collection.ts:190` | ok — screen-reader label |
| Mastery & ability details | `src/ui/screens/collection.ts:194` | ok |
| Ability details | `src/ui/screens/collection.ts:194` | ok |
| Token catalog | `src/ui/screens/collection.ts:232` | edited — was “Token Catalog” |
| Spend {price} tokens? You have {tokens}. | `src/ui/screens/collection.ts:235` | ok |
| Cancel | `src/ui/screens/collection.ts:237` | ok |
| Buy • {price} | `src/ui/screens/collection.ts:238` | ok |
| {itemName} added to your collection | `src/ui/screens/collection.ts:241` | ok |
| Not enough tokens | `src/ui/screens/collection.ts:242` | ok |
| {hero ?? ''} skin | `src/ui/screens/collection.ts:253` | ok |
| Unlocks after its boss | `src/ui/screens/collection.ts:254` | ok |
| Unlock the hero first | `src/ui/screens/collection.ts:254` | ok |
| Everything in your discovered regions is owned. Discover new regions to expand the catalog. | `src/ui/screens/collection.ts:257` | ok |
| {tokens} tokens | `src/ui/screens/collection.ts:260` | ok |
| Close | `src/ui/screens/collection.ts:263` | ok |

## Heroes and skins

| String | Where | Status / note |
| --- | --- | --- |
| Back | `src/ui/screens/heroes.ts:80` | ok |
| Heroes | `src/ui/screens/heroes.ts:81` | ok |
| Settings | `src/ui/screens/heroes.ts:82` | ok |
| Clear Ch. {unlockChapter} | `src/ui/screens/heroes.ts:97` | ok |
| NEW | `src/ui/screens/heroes.ts:99` | ok |
| Defeat {boss} ({id}-8) | `src/ui/screens/heroes.ts:111` | ok |
| Chapter {id} {region}: {done}/8 missions cleared | `src/ui/screens/heroes.ts:111` | ok |
| Equipped | `src/ui/screens/heroes.ts:112` | ok |
| Equip | `src/ui/screens/heroes.ts:113` | ok |
| Owned | `src/ui/screens/heroes.ts:139` | ok |
| Cosmetic only: changes appearance, never stats. | `src/ui/screens/heroes.ts:139` | ok |
| Unlock {name} first | `src/ui/screens/heroes.ts:141` | ok |
| How to unlock | `src/ui/screens/heroes.ts:143` | ok |
| Buy • {price} | `src/ui/screens/heroes.ts:144` | ok |
| In use | `src/ui/screens/heroes.ts:146` | edited — was “In Use” |
| Use skin | `src/ui/screens/heroes.ts:147` | edited — was “Use Skin” |
| Locked | `src/ui/screens/heroes.ts:197` | ok |
| {min}% | `src/ui/screens/heroes.ts:210` | ok |
| {round}% | `src/ui/screens/heroes.ts:210` | ok |
| {n}/{length} challenges cleared | `src/ui/screens/heroes.ts:220` | ok |
| Cleared | `src/ui/screens/heroes.ts:226` | ok |
| Not cleared yet | `src/ui/screens/heroes.ts:226` | ok |

## Journal (pursuit, contracts, trials, crests)

| String | Where | Status / note |
| --- | --- | --- |
| Pursuit | `src/ui/screens/journal.ts:35` | ok |
| Contracts | `src/ui/screens/journal.ts:35` | ok |
| Trials | `src/ui/screens/journal.ts:35` | ok |
| Crests | `src/ui/screens/journal.ts:35` | ok |
| {0$/, '')}% | `src/ui/screens/journal.ts:47` | ok |
| Back | `src/ui/screens/journal.ts:72` | ok |
| Journal | `src/ui/screens/journal.ts:73` | ok |
| {tokens} tokens | `src/ui/screens/journal.ts:74` | ok |
| {claimable} ready to claim | `src/ui/screens/journal.ts:81` | ok — screen-reader label |
| Owned | `src/ui/screens/journal.ts:100` | ok |
| Ready to buy | `src/ui/screens/journal.ts:100` | ok |
| {tokensNeeded} more tokens | `src/ui/screens/journal.ts:100` | ok |
| Earned, not sold | `src/ui/screens/journal.ts:100` | ok |
| Your goal | `src/ui/screens/journal.ts:105` | ok |
| Suggested goal | `src/ui/screens/journal.ts:105` | ok |
| {name ?? ''} skin | `src/ui/screens/journal.ts:107` | ok |
| Catalog price | `src/ui/screens/journal.ts:111` | ok |
|  {tokenPrice} once unlocked | `src/ui/screens/journal.ts:111` | ok |
| {chestChance)} per Victory Chest now | `src/ui/screens/journal.ts:112` | ok |
|  Owned | `src/ui/screens/journal.ts:114` | ok |
|  Affordable | `src/ui/screens/journal.ts:114` | ok |
|  {tokenPrice)} / {tokenPrice} | `src/ui/screens/journal.ts:114` | ok |
| Token progress | `src/ui/screens/journal.ts:115` | ok |
| Equip | `src/ui/screens/journal.ts:125` | ok |
| {name} equipped | `src/ui/screens/journal.ts:127` | ok |
| Buy for {tokenPrice} | `src/ui/screens/journal.ts:130` | ok |
| {name} added to your collection | `src/ui/screens/journal.ts:132` | ok |
| Try weapon | `src/ui/screens/journal.ts:135` | edited — was “Try Weapon” |
| Close list | `src/ui/screens/journal.ts:136` | ok |
| Change goal | `src/ui/screens/journal.ts:136` | ok |
| Where to get it | `src/ui/screens/journal.ts:138` | ok — screen-reader label |
| Joins the catalog and chests after its boss is defeated. | `src/ui/screens/journal.ts:139` | ok |
| Your goal never changes chest odds or prices. | `src/ui/screens/journal.ts:140` | ok |
| Equipped | `src/ui/screens/journal.ts:148` | ok |
| ATK {0$/, '')} | `src/ui/screens/journal.ts:148` | ok |
| Goal | `src/ui/screens/journal.ts:150` | ok |
| ATK {baseAttack} | `src/ui/screens/journal.ts:150` | ok |
| Appearance only. It never changes stats. | `src/ui/screens/journal.ts:155` | ok |
| Choose a goal | `src/ui/screens/journal.ts:163` | ok — screen-reader label |
| You own everything in the regions you have discovered. | `src/ui/screens/journal.ts:164` | ok |
| Skin | `src/ui/screens/journal.ts:168` | ok |
| {title} progress | `src/ui/screens/journal.ts:186` | ok |
| {n} / {of}${g.unit ?  | `src/ui/screens/journal.ts:186` | ok |
| Claim | `src/ui/screens/journal.ts:187` | ok |
| Goals | `src/ui/screens/journal.ts:192` | ok — screen-reader label |
| Next | `src/ui/screens/journal.ts:193` | ok |
| This chapter | `src/ui/screens/journal.ts:193` | ok |
| Collection | `src/ui/screens/journal.ts:193` | ok |
| Boss crests | `src/ui/screens/journal.ts:200` | ok |
| Master a Boss Challenge to earn its crest. Pick one to show on your profile. Crests are decoration only. | `src/ui/screens/journal.ts:201` | ok |
| Master {title}: {text} | `src/ui/screens/journal.ts:208` | ok |
| Earned | `src/ui/screens/journal.ts:213` | ok |
| Challenge cleared. Mastery goal still open. | `src/ui/screens/journal.ts:214` | ok |
| Shown | `src/ui/screens/journal.ts:217` | ok |
| Show | `src/ui/screens/journal.ts:218` | ok |
| Hide profile crest | `src/ui/screens/journal.ts:222` | ok |
| One fight | `src/ui/screens/journal.ts:233` | ok |
| Across missions | `src/ui/screens/journal.ts:233` | ok |
| {target)} / {target} | `src/ui/screens/journal.ts:235` | ok |
| +{amount} tokens | `src/ui/screens/journal.ts:246` | ok |
| Victory Chest added | `src/ui/screens/journal.ts:246` | ok |
| {id)} unlocked | `src/ui/screens/journal.ts:246` | ok |
| Claimed | `src/ui/screens/journal.ts:250` | ok |
| Discover this chapter | `src/ui/screens/journal.ts:252` | ok |
| Chapter {ch} · {region} | `src/ui/screens/journal.ts:263` | ok |
| Three tasks for this chapter. They never expire or reset. | `src/ui/screens/journal.ts:263` | ok |
| Ready from earlier chapters | `src/ui/screens/journal.ts:267` | ok |
| Open chest • {length} | `src/ui/screens/journal.ts:268` | ok |
| Weapon mastery trials | `src/ui/screens/journal.ts:275` | ok |
| Short set challenges. Clear one once for its badge and mastery reward. Replays and Try weapon give no rewards. | `src/ui/screens/journal.ts:275` | ok |
| {name} · {family)}${unlocked ?  | `src/ui/screens/journal.ts:285` | ok |
| Reward claimed | `src/ui/screens/journal.ts:287` | ok |
| Reward: +{mastery} mastery, +{tokens} tokens, {badge} badge | `src/ui/screens/journal.ts:287` | ok |
| Replay | `src/ui/screens/journal.ts:289` | ok |
| Start | `src/ui/screens/journal.ts:289` | ok |
| Find {name} | `src/ui/screens/journal.ts:290` | ok |
| {length > 1} | `src/ui/screens/journal.ts:312` | ok |
| Bell crest | `src/ui/screens/journal.ts:318` | ok |
| Briar crest | `src/ui/screens/journal.ts:318` | ok |
| Anchor crest | `src/ui/screens/journal.ts:318` | ok |

## Shared components: settings, calibration, cards, perks

| String | Where | Status / note |
| --- | --- | --- |
| Greatsword | `src/ui/components.ts:35` | ok |
| Twin blades | `src/ui/components.ts:35` | ok |
| Hammer | `src/ui/components.ts:35` | ok |
| Spear | `src/ui/components.ts:35` | ok |
| Bow | `src/ui/components.ts:35` | ok |
| Clear 2+ lines with one piece: that placement breaks armor twice as hard. | `src/ui/components.ts:39` | ok |
| Clear on back-to-back placements: the 2nd and 3rd clears add +1 Attack each. | `src/ui/components.ts:40` | ok |
| Each non-clearing placement banks a charge (max {HAMMER_MAX_CHARGES}); your next clear releases it as +1 Attack, once per tray. | `src/ui/components.ts:41` | ok |
| Clear a row and a column in the same tray for +1 Attack. | `src/ui/components.ts:42` | ok |
| Clear a line and keep 32+ cells empty after your last piece for +1 Attack. | `src/ui/components.ts:43` | ok |
| Double clears break armor | `src/ui/components.ts:46` | ok |
| Chain clears for extra Attack | `src/ui/components.ts:47` | ok |
| Charge up, then release | `src/ui/components.ts:48` | ok |
| Row + column = extra strike | `src/ui/components.ts:49` | ok |
| Keep the board open | `src/ui/components.ts:50` | ok |
| NEW | `src/ui/components.ts:102` | ok |
| {latencyMs} ms | `src/ui/components.ts:151` | ok |
| {v} ms | `src/ui/components.ts:152` | ok |
| Less offset | `src/ui/components.ts:153` | ok — screen-reader label |
| More offset | `src/ui/components.ts:154` | ok — screen-reader label |
| Settings | `src/ui/components.ts:156` | ok |
| Sound | `src/ui/components.ts:157` | ok |
| Music | `src/ui/components.ts:158` | ok |
| Effects | `src/ui/components.ts:159` | ok |
| Haptics | `src/ui/components.ts:160` | ok |
| Reduced motion | `src/ui/components.ts:161` | ok |
| Screen flash | `src/ui/components.ts:162` | ok |
| Screen shake | `src/ui/components.ts:163` | ok |
| Shape glyphs on tiles (color-blind aid) | `src/ui/components.ts:164` | ok |
| Timing assist (wider windows, same loot) | `src/ui/components.ts:165` | ok |
| Tap latency offset | `src/ui/components.ts:166` | ok |
| Calibrate timing | `src/ui/components.ts:167` | ok |
| Done | `src/ui/components.ts:168` | ok |
| {n} of 3 stars | `src/ui/components.ts:187` | ok — screen-reader label |
| Tap the button on every beat. | `src/ui/components.ts:200` | ok |
| Calibrate | `src/ui/components.ts:202` | ok |
| Beat {i + 1} / {N} | `src/ui/components.ts:213` | ok |
| Not enough taps on the beat. Try again. | `src/ui/components.ts:221` | ok |
| Offset set to {v} ms. | `src/ui/components.ts:226` | ok |
| Next | `src/ui/core_adapters.ts:31` | ok |
| This chapter | `src/ui/core_adapters.ts:31` | ok |
| Collection | `src/ui/core_adapters.ts:31` | ok |
| Bell challenge | `src/ui/core_adapters.ts:53` | ok |
| Plan an armor break | `src/ui/core_adapters.ts:53` | ok |
| The boss starts armored. | `src/ui/core_adapters.ts:54` | ok |
| Break its armor with a multi-line clear before its heavy swing. | `src/ui/core_adapters.ts:54` | ok |
| Win in 10 turns or fewer. | `src/ui/core_adapters.ts:55` | ok |
| Briar challenge | `src/ui/core_adapters.ts:57` | ok |
| Clear a row and a column at once | `src/ui/core_adapters.ts:57` | ok |
| Clearing a row and a column with one piece adds Attack. | `src/ui/core_adapters.ts:58` | ok |
| Make 3 row-and-column clears. | `src/ui/core_adapters.ts:59` | ok |
| Anchor challenge | `src/ui/core_adapters.ts:61` | ok |
| Guard each hit in sequence | `src/ui/core_adapters.ts:61` | ok |
| Multi-hit attacks: guard each pulse separately. | `src/ui/core_adapters.ts:62` | ok |
| Land 6 Good-or-better guards. | `src/ui/core_adapters.ts:63` | ok |
| Defeat {boss} ({chapter}-{index}) to unlock | `src/ui/core_adapters.ts:78` | ok |
| Locked | `src/ui/core_adapters.ts:78` | ok |
| Ready to claim | `src/ui/core_adapters.ts:106` | ok |
| Claim | `src/ui/core_adapters.ts:108` | ok |
| View | `src/ui/core_adapters.ts:108` | ok |
| Earn stars | `src/ui/core_adapters.ts:114` | ok |
| {region} · {done}/3 contracts claimed | `src/ui/core_adapters.ts:114` | ok |
| Play | `src/ui/core_adapters.ts:115` | ok |
| {crests}/3 boss crests | `src/ui/core_adapters.ts:120` | ok |
| Armory | `src/ui/core_adapters.ts:120` | edited — was “Collection” (tab renamed; `collection` route kept as alias) |

## Combat (listed only; edits belong to the battle owner)

| String | Where | Status / note |
| --- | --- | --- |
| Burn | `src/ui/screens/combat.ts:52` | owner |
| Weaken | `src/ui/screens/combat.ts:52` | owner |
| Seal | `src/ui/screens/combat.ts:52` | owner |
| Your guard from clears is halved | `src/ui/screens/combat.ts:53` | owner |
| Ability cooldown +2 | `src/ui/screens/combat.ts:53` | owner |
| This trial is not available | `src/ui/screens/combat.ts:107` | owner |
| This challenge is not available yet | `src/ui/screens/combat.ts:119` | owner |
| bar {cls} | `src/ui/screens/combat.ts:326` | owner |
| {max}% | `src/ui/screens/combat.ts:327` | owner |
| {hits} hits | `src/ui/screens/combat.ts:333` | owner |
| Interruptible | `src/ui/screens/combat.ts:335` | owner |
| tag st-{status} | `src/ui/screens/combat.ts:336` | owner |
| Slow | `src/ui/screens/combat.ts:337` | owner |
| Fast | `src/ui/screens/combat.ts:338` | owner |
| {damage} damage after tray | `src/ui/screens/combat.ts:339` | owner |
| Enemy intent: {name}, {intentText} | `src/ui/screens/combat.ts:340` | owner |
| Shielded −50% | `src/ui/screens/combat.ts:343` | owner |
| Favors {stance} | `src/ui/screens/combat.ts:344` | owner |
| Phase {phase + 1} of {n} | `src/ui/screens/combat.ts:347` | owner |
| Armor broken | `src/ui/screens/combat.ts:350` | owner |
| Armor {armor} of {maxArmor} | `src/ui/screens/combat.ts:350` | owner |
| {maxArmor) * 100}% | `src/ui/screens/combat.ts:350` | owner |
| tag st-{id} | `src/ui/screens/combat.ts:352` | owner |
| {id]} {turns} | `src/ui/screens/combat.ts:352` | owner |
| pill {cls} | `src/ui/screens/combat.ts:374` | owner |
| Attack | `src/ui/screens/combat.ts:375` | owner |
| Guard | `src/ui/screens/combat.ts:376` | owner |
| pill mini {cls} | `src/ui/screens/combat.ts:379` | owner |
| Bonus guard +{bonus}: above the guard cap, expires after this enemy response. | `src/ui/screens/combat.ts:383` | owner |
| Banked Attack +{units}: added to your first clear this turn. | `src/ui/screens/combat.ts:388` | owner |
| Banked Attack +{units}: added to your first clear next turn, lost if unused. | `src/ui/screens/combat.ts:388` | owner |
| Hammer charge {hammerCharges} of {HAMMER_MAX_CHARGES}: a placement that clears nothing charges it; your next clear releases it for +1 Attack, once per tray. | `src/ui/screens/combat.ts:393` | owner |
| Chain {chain}: clear on back-to-back placements; the 2nd and 3rd clears add +1 Attack each. | `src/ui/screens/combat.ts:396` | owner |
| Chain | `src/ui/screens/combat.ts:396` | owner |
| Clear a row and a column in one tray for +1 Attack.{' : ''} | `src/ui/screens/combat.ts:397` | owner |
| {spearRow ? '✓' : '}Row {spearCol ? '✓' : '}Col | `src/ui/screens/combat.ts:397` | owner |
| Piece {i + 1} | `src/ui/screens/combat.ts:413` | owner |
| Placed | `src/ui/screens/combat.ts:413` | owner |
| {label} • ${ready ? (statusBlocked ? 'No status' : 'Ready') :  | `src/ui/screens/combat.ts:435` | owner |
| Pause | `src/ui/screens/combat.ts:444` | owner |
| Practice • {name} | `src/ui/screens/combat.ts:445` | owner |
| Trial • {title} | `src/ui/screens/combat.ts:445` | owner |
| Challenge • {title} | `src/ui/screens/combat.ts:445` | owner |
| {chapter}-{index} {name} | `src/ui/screens/combat.ts:445` | owner |
| Battle | `src/ui/screens/combat.ts:445` | owner |
| Fight {encIndex + 1}/{length} • Turn {turn} | `src/ui/screens/combat.ts:446` | owner |
| Turn {turn} | `src/ui/screens/combat.ts:446` | owner |
| Trial goal: {goal} {label} | `src/ui/screens/combat.ts:451` | owner |
| Turn {turn}  | `src/ui/screens/combat.ts:453` | owner |
| Mastery goal: {text} {label} | `src/ui/screens/combat.ts:453` | owner |
| Goal: {goal} | `src/ui/screens/combat.ts:466` | owner |
| Drag a piece onto the board. Fill a whole row to clear it. | `src/ui/screens/combat.ts:468` | owner |
| Each cleared line banks an Attack. Place all three pieces to strike. | `src/ui/screens/combat.ts:469` | owner |
| Lines can be columns too. Clearing 2+ lines with one piece earns a bonus Attack. | `src/ui/screens/combat.ts:470` | owner |
| Stuck? If no piece fits, Breakout clears a 2×2 area once per fight for 15% HP. | `src/ui/screens/combat.ts:471` | owner |
| {name}: {\s*/, '')} | `src/ui/screens/combat.ts:476` | owner |
| Perfect | `src/ui/screens/combat.ts:729` | owner |
| Good | `src/ui/screens/combat.ts:730` | owner |
| Timing scale: tap when the cursor is in the green | `src/ui/screens/combat.ts:734` | owner — screen-reader label |
| {name}: {damage} damage, Guard {baseGuard}${bonusGuardOf(state) ?  | `src/ui/screens/combat.ts:739` | owner |
| btn big wide tbtn {kind === 'strike' } | `src/ui/screens/combat.ts:742` | owner |
| Strike | `src/ui/screens/combat.ts:742` | owner |
| Hit {pulses)} of {pulses} | `src/ui/screens/combat.ts:785` | owner |
| chip pop g-{grade} | `src/ui/screens/combat.ts:798` | owner |
| Armor broken! | `src/ui/screens/combat.ts:930` | owner |
| Interrupted! | `src/ui/screens/combat.ts:932` | owner |
| Hit | `src/ui/screens/combat.ts:1008` | owner |
| Fully guarded | `src/ui/screens/combat.ts:1035` | owner |
| Blocked! | `src/ui/screens/combat.ts:1047` | owner |
| {blocked} blocked | `src/ui/screens/combat.ts:1048` | owner |
| No damage | `src/ui/screens/combat.ts:1065` | owner |
| Stance: clearing {stance} adds +1 Attack | `src/ui/screens/combat.ts:1098` | owner |
| Shielded turn: damage halved. Save big clears! | `src/ui/screens/combat.ts:1099` | owner |
| Marked sockets are reserved this tray | `src/ui/screens/combat.ts:1100` | owner |
| New phase | `src/ui/screens/combat.ts:1110` | owner |
| Armor restored | `src/ui/screens/combat.ts:1111` | owner |
| Tap to continue | `src/ui/screens/combat.ts:1111` | owner |
| No piece fits — use {label} first | `src/ui/screens/combat.ts:1134` | owner |
| No moves | `src/ui/screens/combat.ts:1141` | owner |
| No remaining piece fits. Breakout clears one 2×2 area for {breakoutCost} HP. It grants no Attack or Guard, and can be used once per fight. Jamming again ends the fight. | `src/ui/screens/combat.ts:1142` | owner |
| Choose area | `src/ui/screens/combat.ts:1143` | owner |
| That area cannot restore a move | `src/ui/screens/combat.ts:1177` | owner |
| Cancel | `src/ui/screens/combat.ts:1198` | owner |
| Remove {n} | `src/ui/screens/combat.ts:1199` | owner |
| Swap | `src/ui/screens/combat.ts:1199` | owner |
| No status to cancel this turn | `src/ui/screens/combat.ts:1229` | owner |
| Cancel this attack's status effect; if it has none, take 35% less damage from it. 4-turn cooldown. | `src/core/content/items.ts` (Brann Ward) | ok |
| Ability not available | `src/ui/screens/combat.ts:1229` | owner |
| Practice done | `src/ui/screens/combat.ts:1276` | owner |
| {name}: {description} | `src/ui/screens/combat.ts:1276` | owner |
| Again | `src/ui/screens/combat.ts:1278` | owner |
| Done | `src/ui/screens/combat.ts:1279` | owner |
| Fight {encIndex + 1}: {name} | `src/ui/screens/combat.ts:1303` | owner |
| Goal missed | `src/ui/screens/combat.ts:1324` | owner |
| {goal} {unmet ?? ''} | `src/ui/screens/combat.ts:1325` | owner |
| Retry | `src/ui/screens/combat.ts:1328` | owner |
| Keep playing | `src/ui/screens/combat.ts:1329` | owner |
| Exit trial | `src/ui/screens/combat.ts:1330` | owner |
| {title}: {goal} | `src/ui/screens/combat.ts:1339` | owner |
| Badge earned: {badge}. +{masteryGain} mastery, +{tokenGain} tokens. | `src/ui/screens/combat.ts:1342` | owner |
| Goal met again. Rewards were already claimed. | `src/ui/screens/combat.ts:1343` | owner |
| Enemy defeated, but the goal was not met. {unmet} {tip} | `src/ui/screens/combat.ts:1344` | owner |
| Defeated. Goal: {goal} {tip} | `src/ui/screens/combat.ts:1345` | owner |
| Trial complete | `src/ui/screens/combat.ts:1347` | owner |
| Trial failed | `src/ui/screens/combat.ts:1347` | owner |
| Best: {bestTurns) : '– tu}, {bestHp ?? '–'} HP left | `src/ui/screens/combat.ts:1360` | owner |
| Not cleared yet | `src/ui/screens/combat.ts:1360` | owner |
| {title} rules | `src/ui/screens/combat.ts:1361` | owner |
| Loaner loadout | `src/ui/screens/combat.ts:1366` | owner |
| {name ?? 'Hero'} • {name} | `src/ui/screens/combat.ts:1367` | owner |
| {maxHp} HP, full on every entry | `src/ui/screens/combat.ts:1367` | owner |
| Mastery goal (optional) | `src/ui/screens/combat.ts:1368` | owner |
| Earned | `src/ui/screens/combat.ts:1368` | owner |
| {best}. {CHALLENGE_REPLAY_T} | `src/ui/screens/combat.ts:1369` | owner |
| Start | `src/ui/screens/combat.ts:1371` | owner |
| First clear | `src/ui/screens/combat.ts:1390` | owner |
| Replay | `src/ui/screens/combat.ts:1391` | owner |
| Rewards were paid on the first clear. | `src/ui/screens/combat.ts:1391` | owner |
| Mastery goal | `src/ui/screens/combat.ts:1392` | owner |
| Met! Crest earned | `src/ui/screens/combat.ts:1393` | owner |
| Met | `src/ui/screens/combat.ts:1393` | owner |
| Not met | `src/ui/screens/combat.ts:1393` | owner |
| New personal best | `src/ui/screens/combat.ts:1396` | owner |
| Personal best | `src/ui/screens/combat.ts:1396` | owner |
| {turn, 'turn')} • {hp} HP left | `src/ui/screens/combat.ts:1397` | owner |
| was {bestTurns) : '– tu} • {bestHp ?? '–'} HP | `src/ui/screens/combat.ts:1398` | owner |
| Defeated on turn {turn}. {$/, '')}. Retry starts fresh at full HP. | `src/ui/screens/combat.ts:1399` | owner |
| Challenge cleared | `src/ui/screens/combat.ts:1402` | owner — screen-reader label |
| Challenge failed | `src/ui/screens/combat.ts:1402` | owner |
| Exit | `src/ui/screens/combat.ts:1407` | owner |
| Practice ended | `src/ui/screens/combat.ts:1416` | owner |
| Paused | `src/ui/screens/combat.ts:1446` | owner |
| Resume | `src/ui/screens/combat.ts:1447` | owner |
| Settings | `src/ui/screens/combat.ts:1448` | owner |
| Exit challenge | `src/ui/screens/combat.ts:1449` | owner |
| Exit practice | `src/ui/screens/combat.ts:1449` | owner |
| Save and exit | `src/ui/screens/combat.ts:1449` | owner |
| Sound | `src/ui/screens/combat.ts:1451` | owner |
| Haptics | `src/ui/screens/combat.ts:1452` | owner |
| fxs spark {cls} | `src/ui/screens/combat.ts:1627` | owner |
| Bonus guard {txt} expired | `src/ui/screens/combat.ts:1659` | owner |
| {name}: {notice ?? ''} | `src/ui/screens/combat.ts:1758` | owner |
| {round}% | `src/ui/defeat_copy.ts:11` | owner |
| {enemy}'s {cause} | `src/ui/defeat_copy.ts:18` | owner |
|  Your guard of {guard} absorbed {absorbed} first. | `src/ui/defeat_copy.ts:28` | owner |
|  over {hits} hits | `src/ui/defeat_copy.ts:29` | owner |
| {who} hit you for {dmg}{over}. {hits > 1 ? 'None o}.{flat} | `src/ui/defeat_copy.ts:31` | owner |
| a Perfect guard | `src/ui/defeat_copy.ts:34` | owner |
| a Good guard | `src/ui/defeat_copy.ts:34` | owner |
| {perfect} Perfect | `src/ui/defeat_copy.ts:36` | owner |
| {good} Good | `src/ui/defeat_copy.ts:36` | owner |
| {perfect + good} of {hits} guards ({parts}) | `src/ui/defeat_copy.ts:37` | owner |
| {who} hit you for {dmg}{over}, through {through}.{flat} | `src/ui/defeat_copy.ts:39` | owner |
| Tip: tap Guard while the cursor is in the green: Good blocks {good)}, Perfect {perfect)}.{extra} Watch the enemy intent. | `src/ui/defeat_copy.ts:48` | owner |

## Rewards, victory, defeat, reveal (listed only; battle owner)

| String | Where | Status / note |
| --- | --- | --- |
| Common | `src/ui/screens/rewards.ts:29` | owner |
| Rare | `src/ui/screens/rewards.ts:29` | owner |
| Epic | `src/ui/screens/rewards.ts:29` | owner |
| Legendary | `src/ui/screens/rewards.ts:29` | owner |
| Tutorial chest: a guaranteed new weapon. It does not change the Epic+ counter. | `src/ui/screens/rewards.ts:42` | owner |
| This chest is a guaranteed Epic or Legendary. | `src/ui/screens/rewards.ts:44` | owner |
| Epic or better guaranteed within {pityLimit} chests • {pity}/{pityLimit - 1} without one. | `src/ui/screens/rewards.ts:45` | owner |
| Chest odds | `src/ui/screens/rewards.ts:47` | owner |
| Items within a tier are equally likely. Owned skins are excluded; duplicate weapons convert into mastery. | `src/ui/screens/rewards.ts:51` | owner |
| Close | `src/ui/screens/rewards.ts:52` | owner |
| Boss crest | `src/ui/screens/rewards.ts:81` | owner |
| New skin | `src/ui/screens/rewards.ts:88` | owner |
| New crest | `src/ui/screens/rewards.ts:88` | owner |
| {kind === 'skin' ? }: {name} | `src/ui/screens/rewards.ts:89` | owner |
| vs-line r-{id) ?? 'common'} | `src/ui/screens/rewards.ts:102` | owner |
| New weapon | `src/ui/screens/rewards.ts:102` | owner |
| Victory Chest | `src/ui/screens/rewards.ts:104` | owner |
| {region ?? 'Chapter} chest | `src/ui/screens/rewards.ts:104` | owner |
| Chest | `src/ui/screens/rewards.ts:104` | owner |
| Tokens | `src/ui/screens/rewards.ts:105` | owner |
| +{amount ?? 0} | `src/ui/screens/rewards.ts:105` | owner |
| Victory | `src/ui/screens/rewards.ts:132` | owner |
| View chest odds | `src/ui/screens/rewards.ts:151` | owner — screen-reader label |
| Guaranteed new weapon | `src/ui/screens/rewards.ts:152` | owner |
| Epic or better inside! | `src/ui/screens/rewards.ts:152` | owner |
| Weapon or skin inside | `src/ui/screens/rewards.ts:152` | owner |
| Odds | `src/ui/screens/rewards.ts:152` | owner |
| {region ?? 'Victory} chest | `src/ui/screens/rewards.ts:159` | owner |
| Open | `src/ui/screens/rewards.ts:162` | owner |
| Continue | `src/ui/screens/rewards.ts:164` | owner |
| Open chest | `src/ui/screens/rewards.ts:172` | owner |
| Skip to the summary | `src/ui/screens/rewards.ts:186` | owner — screen-reader label |
| Skip | `src/ui/screens/rewards.ts:186` | owner — screen-reader label |
| Equip {id)} | `src/ui/screens/rewards.ts:278` | owner |
| {id)} equipped | `src/ui/screens/rewards.ts:278` | owner |
| Choose what to equip | `src/ui/screens/rewards.ts:282` | owner — screen-reader label |
| Equip | `src/ui/screens/rewards.ts:287` | owner |
| All equipped | `src/ui/screens/rewards.ts:293` | owner |
| Equip new… | `src/ui/screens/rewards.ts:297` | owner |
| Equipped | `src/ui/screens/rewards.ts` (inline chooser row) | owner — new: a row already equipped |
| All equipped | `src/ui/screens/rewards.ts` (inline chooser) | owner — new: every new item is worn |
| Victory summary | `src/ui/screens/rewards.ts:310` | owner — screen-reader label |
| {chapter}-{index} {name} | `src/ui/screens/rewards.ts:311` | owner |
| First clear | `src/ui/screens/rewards.ts:311` | owner |
| Cleared | `src/ui/screens/rewards.ts:311` | owner |
| vs-line new r-{id) ?? 'common'} | `src/ui/screens/rewards.ts:322` | owner |
| Hero joins | `src/ui/screens/rewards.ts:323` | owner |
| Trophy | `src/ui/screens/rewards.ts:326` | owner |
| Boss trophy | `src/ui/screens/rewards.ts:326` | owner |
| +{mastery} mastery | `src/ui/screens/rewards.ts:327` | owner |
| Chapter bounty | `src/ui/screens/rewards.ts:328` | owner |
| +{amount} tokens | `src/ui/screens/rewards.ts:328` | owner |
| Complete | `src/ui/screens/rewards.ts:334` | owner |
| Above {hpStarThreshold * }% HP | `src/ui/screens/rewards.ts:334` | owner |
| Missed | `src/ui/screens/rewards.ts:339` | owner |
| Mastery | `src/ui/screens/rewards.ts:348` | owner |
| {points / max) * 10}% | `src/ui/screens/rewards.ts:349` | owner |
| Mastered | `src/ui/screens/rewards.ts:350` | owner |
| Lv {level}${gain ?  | `src/ui/screens/rewards.ts:350` | owner |
| Contract | `src/ui/screens/rewards.ts:358` | owner |
| {target) * 100}% | `src/ui/screens/rewards.ts:359` | owner |
| Claim in Journal | `src/ui/screens/rewards.ts:360` | owner |
| {have}/{target}${added > 0 ?  | `src/ui/screens/rewards.ts:360` | owner |
| Next goal: {title} | `src/ui/screens/rewards.ts:367` | owner |
| Next goal | `src/ui/screens/rewards.ts:367` | owner — screen-reader label |
| No chest to open. | `src/ui/screens/rewards.ts:393` | owner |
| Back | `src/ui/screens/rewards.ts:393` | owner |
| rarity {r} | `src/ui/screens/rewards.ts:481` | owner |
| Duplicate | `src/ui/screens/rewards.ts:549` | owner |
| New! | `src/ui/screens/rewards.ts:549` | owner |
| {family)} • ATK {baseAttack} | `src/ui/screens/rewards.ts:555` | owner |
| {name ?? ''} skin | `src/ui/screens/rewards.ts:558` | owner |
| Added to your wardrobe. Wear it from Heroes, then Skins. | `src/ui/screens/rewards.ts:558` | owner |
| {}% | `src/ui/screens/rewards.ts:567` | owner |
| +{masteryGain} mastery | `src/ui/screens/rewards.ts:568` | owner |
| Fully mastered | `src/ui/screens/rewards.ts:569` | owner |
| Level {level} • ATK ×{toFixed} | `src/ui/screens/rewards.ts:569` | owner |
| +{tokenGain} tokens | `src/ui/screens/rewards.ts:569` | owner |
| Collection | `src/ui/screens/rewards.ts:572` | owner |
| {owned} / {length} weapons | `src/ui/screens/rewards.ts:572` | owner |
| Guaranteed Epic+ chest | `src/ui/screens/rewards.ts:575` | owner |
| Compared with your equipped weapon | `src/ui/screens/rewards.ts:583` | owner — screen-reader label |
| Equipped | `src/ui/screens/rewards.ts:584` | owner |
| ATK {fmt} | `src/ui/screens/rewards.ts:584` | owner |
| This weapon | `src/ui/screens/rewards.ts:586` | owner |
| New | `src/ui/screens/rewards.ts:586` | owner |
| ATK {fmt}${a1 !== a0 ?  | `src/ui/screens/rewards.ts:587` | owner |
| Same family ability | `src/ui/screens/rewards.ts:588` | owner |
| Open journal | `src/ui/screens/rewards.ts:593` | owner — screen-reader label |
| Goal reached! Pick your next goal | `src/ui/screens/rewards.ts:596` | owner |
| Goal owned. Pick your next goal | `src/ui/screens/rewards.ts:596` | owner |
| {tokenProgress * 10}% | `src/ui/screens/rewards.ts:598` | owner |
| Try weapon | `src/ui/screens/rewards.ts:632` | edited — was “Try Weapon” |
| Equip and play | `src/ui/screens/rewards.ts:635` | owner |
| Keep current • Open next ({remaining}) | `src/ui/screens/rewards.ts:643` | owner |
| Keep current | `src/ui/screens/rewards.ts:643` | owner |
| Open next • {remaining} | `src/ui/screens/rewards.ts:645` | owner |
| The enemy | `src/ui/screens/rewards.ts:685` | owner |
| No piece in the tray fit the board, and the breakout was not taken. {enemy} holds the field. | `src/ui/screens/rewards.ts:697` | owner |
| Tip: keep an open 3×3 pocket, and use Breakout or your hero ability before the board locks up. | `src/ui/screens/rewards.ts:702` | owner |
| Defeat | `src/ui/screens/rewards.ts:713` | owner |
| Retry | `src/ui/screens/rewards.ts:721` | owner |
| Practice {name} | `src/ui/screens/rewards.ts:722` | owner |
| Change loadout | `src/ui/screens/rewards.ts:723` | owner |

## Data-driven strings (rendered by the menus above)

| Source | What is shown | Where it appears |
| --- | --- | --- |
| `src/core/content/items.ts` WEAPONS | name, rarity, family, `description` (perk with numbers) | Armory cards and drawer, Journal pursuit, preview, reveal |
| `src/core/content/items.ts` HEROES | name, identity, ability name and description | Heroes, preview loadout |
| `src/core/content/items.ts` SKINS | name, rarity, `unlockText` (exact condition) | Heroes > Skins, Journal pursuit |
| `src/core/content/campaign.ts` | chapter region, boss, mission names, star objective text | Home card, Campaign, preview |
| `src/core/content/enemies.ts` | enemy names and intents | preview, combat (owner) |
| `src/core/contracts.ts` | contract title, text, reward label | Journal > Contracts, Home strip |
| `src/core/trials.ts` | trial title, goal, badge | Journal > Trials |
| `src/core/challenges.ts` | challenge title, lesson, rule card, mastery goal, lock text | Campaign > Boss challenges, Journal > Crests |
| `src/core/progression.ts` | pursuit source/routes/unlock text, `pursuitTiers` titles and details | Home strip, Journal |
| `src/core/chest.ts` | `TOKEN_RATE_TEXT`, catalog reasons | Token catalog |

Notes for data owners: the tier title "Chapter 1 stars" repeats the "Chapter" label on the Home strip (suggest "1-star goal" style title such as "24 stars" or the region name).

## Retention strings returned by core (`src/core/daily.ts`, `src/core/balance.ts`; listed for the UI owner)

These come back from the exported APIs and are shown as-is by the UI. Edit them in `src/core/balance.ts` only.

| String | Where | Status / note |
| --- | --- | --- |
| 5 tokens / 8 tokens / 15 tokens | `DAILY_REWARDS` days 1, 2, 5 | new |
| Mastery +2 / Mastery +3 | `DAILY_REWARDS` days 3, 6 (returned label becomes "Mastery +N for {weapon}") | new |
| Streak Shield | `DAILY_REWARDS` day 4 | new — saves one missed day; one stored at most |
| Victory Chest | `DAILY_REWARDS` day 7 | new — same term as campaign chests |
| {n} tokens (Streak Shield already held) | `claimDaily`, second shield | new |
| {n} tokens ({weapon} is mastered) | `claimDaily`, Mastery day on a mastered weapon | new |
| Win 10 / 50 / 100 fights | `RECORD_MILESTONES` | new — one-time token rewards (10 / 25 / 50) |
| Land 25 / 100 / 250 Perfect strikes | `RECORD_MILESTONES` | new — 10 / 20 / 40 tokens |
| Clear a line 5 / 10 trays in a row | `RECORD_MILESTONES` | new — 10 / 20 tokens |
| {weapon} Mastery {n} | `nextUnlockHint` label | new |
| {n} token(s) to go / {n} Mastery points to go / Pays {reward} | `nextUnlockHint` detail | new |
| Your next hunt / Win a fight to start earning | `nextUnlockHint` fallback | new |
| Save could not be read / Your saved game was damaged, so a new game was started. The damaged data was kept on this device in case it can be recovered. | `NOTICES.reset_corrupt` in `src/core/save.ts` (via `consumeSaveNotice()`) | new — shown once at boot by the UI |
| Save restored / Your latest save was damaged, so the previous backup was restored. A few recent minutes may be missing. | `NOTICES.recovered_backup` | new |
| Update the app / This device holds progress from a newer version of Ironvale. It has been left untouched; please update the app to continue it. Meanwhile you are playing a separate temporary game. | `NOTICES.future_version` | new — the newer save is never overwritten |

## Player level strings returned by core (`src/core/xp.ts`, `src/core/level.ts`, `src/core/balance.ts`; listed for the UI owners)

Returned by the exported APIs and shown as-is. Edit them in the files named, not in the screens. Design and numbers: `docs/LEVELING.md`.

| String | Where | Status / note |
| --- | --- | --- |
| Warden / {band} Warden (Ash, Salt, Slag, Glass, Storm, Crown) | `LEVEL_BANDS`, `levelTitle` | new — one concrete word per band (region materials), title = band + "Warden" |
| Mission cleared / First clear / New star / {n} new stars / Boss felled | `planWinXp` row labels | new |
| Perfect strikes / Perfect guards / Multi-line clear / Triple clear / No damage taken / First win today | `planWinXp` row labels | new — "Perfect strikes" and "Perfect guards" match Mastery |
| Replay cleared / Replay (daily limit) | `planWinXp` row labels | new — the second shows after 6 paid replays in a day |
| Hard fought | `awardDefeatXp` row label | new — defeat consolation |
| Daily visit / {n}-day streak | `xpForDaily` | new |
| Contract done / Trial passed / Challenge cleared / Challenge mastery | `xpForContract`, `xpForTrial`, `xpForChallenge` | new |
| Mastery rank claimed / Mastery ranks claimed / Hero rank claimed / Hero ranks claimed | `xpForMasteryRanks`, `xpForHeroRanks` | new |
| Chest opened / Record reached | `xpForChest`, `xpForRecord` | new |
| {n} tokens / Victory Chest / Epic+ Chest / {skin} armor / {frame} frame / {band} Warden title / {perk}: {text} | `rewardForLevel` labels | new — "Epic+ Chest" and "armor" follow Mastery and Challenge copy |
| {n} tokens ({skin} is already yours) | `claimLevelReward` skin fallback | new |
| Rivet / Brass / Gilt / Glass / Onyx | `LEVEL_FRAMES` names | new — profile frames, data only |
| Hourglass: Your free chest is ready every 7 hours. / Long Hourglass: ... every 6 hours. / Hearth: The first win of each day pays a bigger XP bonus. | `LEVEL_PERKS` | new |
| {n} XP to Level {n} | `xpToNextLine` | new — victory and defeat screens |
| Clear a mission / First clear / Stars / Boss kill / Perfect strikes and guards / Big clears / No damage / First win today / Daily visit / Contracts / Boss Challenges / Trials / Mastery ranks / Open a chest / Hard fights / Replays, with their one-line texts and "{a} to {b} XP" amounts | `xpGuide()` | new — the "How to earn XP" card; numbers come from `balance.ts` |
