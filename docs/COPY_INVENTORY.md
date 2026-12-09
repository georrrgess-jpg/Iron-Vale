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
| bg_map_c{min} | `src/app/app.ts:256` | ok |
| Home | `src/ui/navbar.ts:22` | ok |
| Campaign | `src/ui/navbar.ts:23` | ok |
| Armory | `src/ui/navbar.ts:24` | edited — was “Collection” (tab renamed; `collection` route kept as alias) |
| Heroes | `src/ui/navbar.ts:25` | ok |
| Journal | `src/ui/navbar.ts:26` | ok |
| {length} chest{length > 1 ? 's' :} to open | `src/ui/navbar.ts:36` | ok |
| {newWeapons} new weapon{newWeapons > 1 ? '} | `src/ui/navbar.ts:38` | ok |
| {newHeroStuff} new | `src/ui/navbar.ts:39` | ok |
| {claim} reward{claim > 1 ? 's' : } to claim | `src/ui/navbar.ts:40` | ok |
| Main | `src/ui/navbar.ts:52` | ok — screen-reader label |
| {label}, {id]} | `src/ui/navbar.ts:84` | ok |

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
| Equipped: {name ?? ''} with {name ?? ''}. Change hero | `src/ui/screens/home.ts:55` | ok |
| Guaranteed:  | `src/ui/screens/home.ts:73` | ok |
| First clear:  | `src/ui/screens/home.ts:74` | ok |
| Chance at  | `src/ui/screens/home.ts:75` | ok |
| {itemId)} {chance ?? 0)} | `src/ui/screens/home.ts:75` | ok |
|  • Fight {encounterIndex + 1}/{length} | `src/ui/screens/home.ts:76` | ok |
| {resuming ? 'Missio}: {region}, {missionLabel}. Open campaign | `src/ui/screens/home.ts:77` | ok |
| {chapter}-{index} • {name}{fight} | `src/ui/screens/home.ts:81` | ok |
| Resume | `src/ui/screens/home.ts:86` | ok |
| Play | `src/ui/screens/home.ts:86` | ok |
| Open chest | `src/ui/screens/home.ts:93` | ok |
| +{tokens} tokens (chapter bounties for bosses you already beat) | `src/ui/screens/home.ts:125` | ok |
| r-{itemRarity} | `src/ui/screens/home.ts:126` | ok |
| {itemName} added to your collection | `src/ui/screens/home.ts:126` | ok |
| {name ?? hero} joins your party | `src/ui/screens/home.ts:127` | ok |
| Welcome back | `src/ui/screens/home.ts:129` | ok |
| Your progress carried over | `src/ui/screens/home.ts:130` | ok |
| Everything you earned is still here. This update also gave you rewards you had already qualified for: | `src/ui/screens/home.ts:132` | ok |
| Everything you earned is still here: heroes, gear, stars, chests and tokens. | `src/ui/screens/home.ts:133` | ok |
| Continue | `src/ui/screens/home.ts:135` | ok |
| Next | `src/ui/journal.ts:14` | ok |
| Chapter | `src/ui/journal.ts:14` | ok |
| Collection | `src/ui/journal.ts:14` | ok |
| tier t-{k} | `src/ui/journal.ts:20` | ok |
| Ready | `src/ui/journal.ts:21` | ok |
| {n} / {of} | `src/ui/journal.ts:24` | ok |
| Open journal. {short)}. {chapter)}. {long)}. | `src/ui/journal.ts:31` | ok |

## Campaign and Boss Challenge panel

| String | Where | Status / note |
| --- | --- | --- |
| Mission | `src/ui/screens/campaign.ts:33` | ok |
| Challenge | `src/ui/screens/campaign.ts:33` | ok |
| Boss | `src/ui/screens/campaign.ts:33` | ok |
| Previous chapter | `src/ui/screens/campaign.ts:79` | ok |
| Next chapter | `src/ui/screens/campaign.ts:80` | ok |
| Campaign | `src/ui/screens/campaign.ts:86` | ok |
| Chapter {chapter} | `src/ui/screens/campaign.ts:88` | ok |
| Goal reached | `src/ui/screens/campaign.ts:97` | ok |
| Next goal | `src/ui/screens/campaign.ts:97` | ok |
| Collection goal: {itemId)}. {source} | `src/ui/screens/campaign.ts:99` | ok |
| {chapter}-{index} {name}${cleared ?  | `src/ui/screens/campaign.ts:113` | ok |
| Chest | `src/ui/screens/campaign.ts:141` | ok |
| New weapon | `src/ui/screens/campaign.ts:141` | ok |
| Complete the mission | `src/ui/screens/campaign.ts:147` | ok |
| Finish above {hpStarThreshold * }% HP | `src/ui/screens/campaign.ts:148` | ok |
| Clear {chapter}-{index} {name} to unlock | `src/ui/screens/campaign.ts:152` | ok |
| Locked | `src/ui/screens/campaign.ts:152` | ok |
| Replay | `src/ui/screens/campaign.ts:154` | ok |
| Start | `src/ui/screens/campaign.ts:154` | ok |
| Reward:  | `src/ui/screens/campaign.ts:158` | ok |
| {tutorialChest)} (guaranteed) | `src/ui/screens/campaign.ts:158` | ok |
| First clear:  | `src/ui/screens/campaign.ts:161` | ok |
| Victory Chest • chance at  | `src/ui/screens/campaign.ts:163` | ok |
| {itemId)} {chance ?? 0)} | `src/ui/screens/campaign.ts:163` | ok |
| Guaranteed:  | `src/ui/screens/campaign.ts:164` | ok |
| Stars {nStars}/3 | `src/ui/screens/campaign.ts:167` | ok |
| kind k-{kind} | `src/ui/screens/campaign.ts:171` | ok |
| Challenges | `src/ui/screens/campaign.ts:208` | ok |
| Boss challenges: {cleared} of {length} cleared, {ready} unlocked | `src/ui/screens/campaign.ts:209` | ok |
| Boss challenges | `src/ui/screens/campaign.ts:220` | ok |
| Close | `src/ui/screens/campaign.ts:220` | ok |
| Optional rematches with set rules and a fixed loadout. HP is full on entry and nothing is spent. | `src/ui/screens/campaign.ts:221` | ok |
| Mastered | `src/ui/screens/campaign.ts:274` | ok |
| Cleared | `src/ui/screens/campaign.ts:274` | ok |
| New | `src/ui/screens/campaign.ts:274` | ok |
| bc-state st-{toLowerCase} | `src/ui/screens/campaign.ts:278` | ok |
| Personal best:  | `src/ui/screens/campaign.ts:283` | ok |
| {bestTurns} turns | `src/ui/screens/campaign.ts:284` | ok |
|  · {bestHp} HP left | `src/ui/screens/campaign.ts:284` | ok |
| Rules | `src/ui/screens/campaign.ts:293` | ok |
| Loaner loadout | `src/ui/screens/campaign.ts:294` | ok |
| {hero} · {weapon} | `src/ui/screens/campaign.ts:298` | ok |
| {maxHp} HP · {family) : ''} | `src/ui/screens/campaign.ts:299` | ok |
| Rewards | `src/ui/screens/campaign.ts:300` | ok |
| First clear | `src/ui/screens/campaign.ts:303` | ok |
| Claimed | `src/ui/screens/campaign.ts:303` | ok |
| Mastery: {text} | `src/ui/screens/campaign.ts:306` | ok |
| {rewardText} (cosmetic) | `src/ui/screens/campaign.ts:306` | ok |
| Replays record personal bests only — no repeat rewards | `src/ui/screens/campaign.ts:307` | ok |
| Play again | `src/ui/screens/campaign.ts:308` | ok |
| Greatsword | `src/ui/screens/campaign.ts:312` | ok |
| Twin blades | `src/ui/screens/campaign.ts:312` | ok |
| Hammer | `src/ui/screens/campaign.ts:312` | ok |
| Spear | `src/ui/screens/campaign.ts:312` | ok |
| Bow | `src/ui/screens/campaign.ts:312` | ok |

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
| {tokens} tokens. Open token catalog | `src/ui/screens/collection.ts:55` | ok |
| Back | `src/ui/screens/collection.ts:58` | ok |
| Armory | `src/ui/screens/collection.ts:59` | edited — was “Collection” (tab renamed; `collection` route kept as alias) |
| Undiscovered | `src/ui/screens/collection.ts:81` | ok |
| Not owned | `src/ui/screens/collection.ts:81` | ok |
| Equipped | `src/ui/screens/collection.ts:87` | ok |
| {name}{weapon ? ', equipp}{have ? '' : ', not}{id) ? ', new' : ''} | `src/ui/screens/collection.ts:88` | ok |
| Attack | `src/ui/screens/collection.ts:120` | ok |
| Attack vs equipped | `src/ui/screens/collection.ts:120` | ok |
|  {d > 0 ? '+' : d < }{abs} | `src/ui/screens/collection.ts:121` | ok |
| Same ability as equipped | `src/ui/screens/collection.ts:125` | ok |
| Equipped: {family]} | `src/ui/screens/collection.ts:125` | ok |
| Mastered | `src/ui/screens/collection.ts:128` | ok |
| Mastery {level} | `src/ui/screens/collection.ts:128` | ok |
| Discover its region to reveal this weapon. | `src/ui/screens/collection.ts:131` | ok |
| {description} {family]} | `src/ui/screens/collection.ts:131` | ok |
| Try | `src/ui/screens/collection.ts:135` | edited — was “Preview” (opens a practice fight, so the verb is Try) |
| Equip | `src/ui/screens/collection.ts:140` | ok |
| {name} equipped | `src/ui/screens/collection.ts:144` | ok |
| Goal set | `src/ui/screens/collection.ts:148` | ok |
| Set goal | `src/ui/screens/collection.ts:148` | ok |
| Goal: {name} | `src/ui/screens/collection.ts:149` | ok |
| Buy {price} | `src/ui/screens/collection.ts:151` | ok |
| Mastery & ability details | `src/ui/screens/collection.ts:155` | ok |
| Ability details | `src/ui/screens/collection.ts:155` | ok |
| Token catalog | `src/ui/screens/collection.ts:193` | edited — was “Token Catalog” |
| Spend {price} tokens? You have {tokens}. | `src/ui/screens/collection.ts:196` | ok |
| Cancel | `src/ui/screens/collection.ts:198` | ok |
| Buy • {price} | `src/ui/screens/collection.ts:199` | ok |
| {itemName} added to your collection | `src/ui/screens/collection.ts:202` | ok |
| Not enough tokens | `src/ui/screens/collection.ts:203` | ok |
| {hero ?? ''} skin | `src/ui/screens/collection.ts:214` | ok |
| Unlocks after its boss | `src/ui/screens/collection.ts:215` | ok |
| Unlock the hero first | `src/ui/screens/collection.ts:215` | ok |
| Everything in your discovered regions is owned. Discover new regions to expand the catalog. | `src/ui/screens/collection.ts:218` | ok |
| {tokens} tokens | `src/ui/screens/collection.ts:221` | ok |
| Close | `src/ui/screens/collection.ts:224` | ok |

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
| Back | `src/ui/screens/journal.ts:70` | ok |
| Journal | `src/ui/screens/journal.ts:71` | ok |
| {tokens} tokens | `src/ui/screens/journal.ts:72` | ok |
| {claimable} ready to claim | `src/ui/screens/journal.ts:79` | ok — screen-reader label |
| Owned | `src/ui/screens/journal.ts:98` | ok |
| Ready to buy | `src/ui/screens/journal.ts:98` | ok |
| {tokensNeeded} more tokens | `src/ui/screens/journal.ts:98` | ok |
| Earned, not sold | `src/ui/screens/journal.ts:98` | ok |
| Your goal | `src/ui/screens/journal.ts:103` | ok |
| Suggested goal | `src/ui/screens/journal.ts:103` | ok |
| {name ?? ''} skin | `src/ui/screens/journal.ts:105` | ok |
| Catalog price | `src/ui/screens/journal.ts:109` | ok |
|  {tokenPrice} once unlocked | `src/ui/screens/journal.ts:109` | ok |
| {chestChance)} per Victory Chest now | `src/ui/screens/journal.ts:110` | ok |
|  Owned | `src/ui/screens/journal.ts:112` | ok |
|  Affordable | `src/ui/screens/journal.ts:112` | ok |
|  {tokenPrice)} / {tokenPrice} | `src/ui/screens/journal.ts:112` | ok |
| Token progress | `src/ui/screens/journal.ts:113` | ok |
| Equip | `src/ui/screens/journal.ts:123` | ok |
| {name} equipped | `src/ui/screens/journal.ts:125` | ok |
| Buy for {tokenPrice} | `src/ui/screens/journal.ts:128` | ok |
| {name} added to your collection | `src/ui/screens/journal.ts:130` | ok |
| Try weapon | `src/ui/screens/journal.ts:133` | edited — was “Try Weapon” |
| Close list | `src/ui/screens/journal.ts:134` | ok |
| Change goal | `src/ui/screens/journal.ts:134` | ok |
| Where to get it | `src/ui/screens/journal.ts:136` | ok — screen-reader label |
| Joins the catalog and chests after its boss is defeated. | `src/ui/screens/journal.ts:137` | ok |
| Your goal never changes chest odds or prices. | `src/ui/screens/journal.ts:138` | ok |
| Equipped | `src/ui/screens/journal.ts:146` | ok |
| ATK {0$/, '')} | `src/ui/screens/journal.ts:146` | ok |
| Goal | `src/ui/screens/journal.ts:148` | ok |
| ATK {baseAttack} | `src/ui/screens/journal.ts:148` | ok |
| Appearance only. It never changes stats. | `src/ui/screens/journal.ts:153` | ok |
| Choose a goal | `src/ui/screens/journal.ts:161` | ok — screen-reader label |
| You own everything in the regions you have discovered. | `src/ui/screens/journal.ts:162` | ok |
| Skin | `src/ui/screens/journal.ts:166` | ok |
| {title} progress | `src/ui/screens/journal.ts:183` | ok |
| {n} / {of} | `src/ui/screens/journal.ts:183` | ok |
| Claim | `src/ui/screens/journal.ts:184` | ok |
| Goals | `src/ui/screens/journal.ts:189` | ok — screen-reader label |
| Next | `src/ui/screens/journal.ts:190` | ok |
| This chapter | `src/ui/screens/journal.ts:190` | ok |
| Collection | `src/ui/screens/journal.ts:190` | ok |
| Boss crests | `src/ui/screens/journal.ts:197` | ok |
| Master a Boss Challenge to earn its crest. Pick one to show on your profile. Crests are decoration only. | `src/ui/screens/journal.ts:198` | ok |
| Master {title}: {text} | `src/ui/screens/journal.ts:205` | ok |
| Earned | `src/ui/screens/journal.ts:210` | ok |
| Challenge cleared. Mastery goal still open. | `src/ui/screens/journal.ts:211` | ok |
| Shown | `src/ui/screens/journal.ts:214` | ok |
| Show | `src/ui/screens/journal.ts:215` | ok |
| Hide profile crest | `src/ui/screens/journal.ts:219` | ok |
| One fight | `src/ui/screens/journal.ts:230` | ok |
| Across missions | `src/ui/screens/journal.ts:230` | ok |
| {target)} / {target} | `src/ui/screens/journal.ts:232` | ok |
| +{amount} tokens | `src/ui/screens/journal.ts:243` | ok |
| Victory Chest added | `src/ui/screens/journal.ts:243` | ok |
| {id)} unlocked | `src/ui/screens/journal.ts:243` | ok |
| Claimed | `src/ui/screens/journal.ts:247` | ok |
| Discover this chapter | `src/ui/screens/journal.ts:249` | ok |
| Chapter {ch} · {region} | `src/ui/screens/journal.ts:260` | ok |
| Three tasks for this chapter. They never expire or reset. | `src/ui/screens/journal.ts:260` | ok |
| Ready from earlier chapters | `src/ui/screens/journal.ts:264` | ok |
| Open chest • {length} | `src/ui/screens/journal.ts:265` | ok |
| Weapon mastery trials | `src/ui/screens/journal.ts:272` | ok |
| Short set challenges. Clear one once for its badge and mastery reward. Replays and Try weapon give no rewards. | `src/ui/screens/journal.ts:272` | ok |
| {name} · {family)}${unlocked ?  | `src/ui/screens/journal.ts:282` | ok |
| Reward claimed | `src/ui/screens/journal.ts:284` | ok |
| Reward: +{mastery} mastery, +{tokens} tokens, {badge} badge | `src/ui/screens/journal.ts:284` | ok |
| Replay | `src/ui/screens/journal.ts:286` | ok |
| Start | `src/ui/screens/journal.ts:286` | ok |
| Find {name} | `src/ui/screens/journal.ts:287` | ok |
| Bell crest | `src/ui/screens/journal.ts:311` | ok |
| Briar crest | `src/ui/screens/journal.ts:311` | ok |
| Anchor crest | `src/ui/screens/journal.ts:311` | ok |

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
| Bell challenge | `src/ui/core_adapters.ts:47` | ok |
| Plan an armor break | `src/ui/core_adapters.ts:47` | ok |
| The boss starts armored. | `src/ui/core_adapters.ts:48` | ok |
| Break its armor with a multi-line clear before its heavy swing. | `src/ui/core_adapters.ts:48` | ok |
| Win in 10 turns or fewer. | `src/ui/core_adapters.ts:49` | ok |
| Briar challenge | `src/ui/core_adapters.ts:51` | ok |
| Clear a row and a column at once | `src/ui/core_adapters.ts:51` | ok |
| Clearing a row and a column with one piece adds Attack. | `src/ui/core_adapters.ts:52` | ok |
| Make 3 row-and-column clears. | `src/ui/core_adapters.ts:53` | ok |
| Anchor challenge | `src/ui/core_adapters.ts:55` | ok |
| Guard each hit in sequence | `src/ui/core_adapters.ts:55` | ok |
| Multi-hit attacks: guard each pulse separately. | `src/ui/core_adapters.ts:56` | ok |
| Land 6 Good-or-better guards. | `src/ui/core_adapters.ts:57` | ok |
| Defeat {boss} ({chapter}-{index}) to unlock | `src/ui/core_adapters.ts:72` | ok |
| Locked | `src/ui/core_adapters.ts:72` | ok |
| Ready to claim | `src/ui/core_adapters.ts:100` | ok |
| Claim | `src/ui/core_adapters.ts:102` | ok |
| View | `src/ui/core_adapters.ts:102` | ok |
| Chapter {ch} stars | `src/ui/core_adapters.ts:108` | ok |
| {region} · {done}/3 contracts claimed | `src/ui/core_adapters.ts:108` | ok |
| Play | `src/ui/core_adapters.ts:109` | ok |
| Collection | `src/ui/core_adapters.ts:114` | ok |
| {crests}/3 boss crests | `src/ui/core_adapters.ts:114` | ok |
| Armory | `src/ui/core_adapters.ts:114` | edited — was “Collection” (tab renamed; `collection` route kept as alias) |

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
| Bonus guard: above the cap, expires after this enemy response | `src/ui/screens/combat.ts:379` | owner |
| Bonus guard {bonus}, expires after the enemy response | `src/ui/screens/combat.ts:379` | owner |
| Banked Attack: added to your first clear this turn | `src/ui/screens/combat.ts:383` | owner |
| Banked Attack: carried to the next turn if you clear | `src/ui/screens/combat.ts:383` | owner |
| Banked {units} Attack, {turn ? 'added to y} | `src/ui/screens/combat.ts:384` | owner |
| Hammer charge: up to {HAMMER_MAX_CHARGES}, released once per tray | `src/ui/screens/combat.ts:388` | owner |
| Hammer charge {hammerCharges} of {HAMMER_MAX_CHARGES} | `src/ui/screens/combat.ts:388` | owner |
| Chain | `src/ui/screens/combat.ts:391` | owner |
| {spearRow ? '✓' : '}Row {spearCol ? '✓' : '}Col | `src/ui/screens/combat.ts:392` | owner |
| Piece {i + 1} | `src/ui/screens/combat.ts:408` | owner |
| Placed | `src/ui/screens/combat.ts:408` | owner |
| {label} • ${ready ? (statusBlocked ? 'No status' : 'Ready') :  | `src/ui/screens/combat.ts:430` | owner |
| Pause | `src/ui/screens/combat.ts:439` | owner |
| Practice • {name} | `src/ui/screens/combat.ts:440` | owner |
| Trial • {title} | `src/ui/screens/combat.ts:440` | owner |
| Challenge • {title} | `src/ui/screens/combat.ts:440` | owner |
| {chapter}-{index} {name} | `src/ui/screens/combat.ts:440` | owner |
| Battle | `src/ui/screens/combat.ts:440` | owner |
| Fight {encIndex + 1}/{length} • Turn {turn} | `src/ui/screens/combat.ts:441` | owner |
| Turn {turn} | `src/ui/screens/combat.ts:441` | owner |
| Trial goal: {goal} {label} | `src/ui/screens/combat.ts:446` | owner |
| Turn {turn}  | `src/ui/screens/combat.ts:448` | owner |
| Mastery goal: {text} {label} | `src/ui/screens/combat.ts:448` | owner |
| Goal: {goal} | `src/ui/screens/combat.ts:461` | owner |
| Drag a piece onto the board. Fill a whole row to clear it. | `src/ui/screens/combat.ts:463` | owner |
| Each cleared line banks an Attack. Place all three pieces to strike. | `src/ui/screens/combat.ts:464` | owner |
| Lines can be columns too. Clearing 2+ lines with one piece earns a bonus Attack. | `src/ui/screens/combat.ts:465` | owner |
| Stuck? If no piece fits, Breakout clears a 2×2 area once per fight for 15% HP. | `src/ui/screens/combat.ts:466` | owner |
| {name}: {\s*/, '')} | `src/ui/screens/combat.ts:471` | owner |
| Perfect | `src/ui/screens/combat.ts:706` | owner |
| Good | `src/ui/screens/combat.ts:707` | owner |
| Timing scale: tap when the cursor is in the green | `src/ui/screens/combat.ts:711` | owner — screen-reader label |
| btn big wide tbtn {kind === 'strike' } | `src/ui/screens/combat.ts:718` | owner |
| Strike | `src/ui/screens/combat.ts:718` | owner |
| Hit {pulses)} of {pulses} | `src/ui/screens/combat.ts:761` | owner |
| chip pop g-{grade} | `src/ui/screens/combat.ts:774` | owner |
| Armor Broken! | `src/ui/screens/combat.ts:906` | owner |
| Interrupted! | `src/ui/screens/combat.ts:908` | owner |
| Hit | `src/ui/screens/combat.ts:972` | owner |
| Blocked! | `src/ui/screens/combat.ts:987` | owner |
| {blocked} blocked | `src/ui/screens/combat.ts:988` | owner |
| No damage | `src/ui/screens/combat.ts:1005` | owner |
| Stance: clearing {stance} adds +1 Attack | `src/ui/screens/combat.ts:1038` | owner |
| Shielded turn: damage halved. Save big clears! | `src/ui/screens/combat.ts:1039` | owner |
| Marked sockets are reserved this tray | `src/ui/screens/combat.ts:1040` | owner |
| New Phase | `src/ui/screens/combat.ts:1050` | owner |
| Armor restored | `src/ui/screens/combat.ts:1051` | owner |
| Tap to continue | `src/ui/screens/combat.ts:1051` | owner |
| No piece fits — use {label} first | `src/ui/screens/combat.ts:1074` | owner |
| No Moves | `src/ui/screens/combat.ts:1081` | owner |
| No remaining piece fits. Breakout clears one 2×2 area for {breakoutCost} HP. It grants no Attack or Guard, and can be used once per fight. Jamming again ends the fight. | `src/ui/screens/combat.ts:1082` | owner |
| Choose area | `src/ui/screens/combat.ts:1083` | owner |
| That area cannot restore a move | `src/ui/screens/combat.ts:1117` | owner |
| Cancel | `src/ui/screens/combat.ts:1138` | owner |
| Remove {n} | `src/ui/screens/combat.ts:1139` | owner |
| Swap | `src/ui/screens/combat.ts:1139` | owner |
| No status to cancel this turn | `src/ui/screens/combat.ts:1169` | owner |
| Ability not available | `src/ui/screens/combat.ts:1169` | owner |
| Practice Done | `src/ui/screens/combat.ts:1216` | owner |
| {name}: {description} | `src/ui/screens/combat.ts:1216` | owner |
| Again | `src/ui/screens/combat.ts:1218` | owner |
| Done | `src/ui/screens/combat.ts:1219` | owner |
| Fight {encIndex + 1}: {name} | `src/ui/screens/combat.ts:1243` | owner |
| Goal Missed | `src/ui/screens/combat.ts:1264` | owner |
| {goal} {unmet ?? ''} | `src/ui/screens/combat.ts:1265` | owner |
| Retry | `src/ui/screens/combat.ts:1268` | owner |
| Keep Playing | `src/ui/screens/combat.ts:1269` | owner |
| Exit Trial | `src/ui/screens/combat.ts:1270` | owner |
| {title}: {goal} | `src/ui/screens/combat.ts:1279` | owner |
| Badge earned: {badge}. +{masteryGain} mastery, +{tokenGain} tokens. | `src/ui/screens/combat.ts:1282` | owner |
| Goal met again. Rewards were already claimed. | `src/ui/screens/combat.ts:1283` | owner |
| Enemy defeated, but the goal was not met. {unmet} {tip} | `src/ui/screens/combat.ts:1284` | owner |
| Defeated. Goal: {goal} {tip} | `src/ui/screens/combat.ts:1285` | owner |
| Trial Complete | `src/ui/screens/combat.ts:1287` | owner |
| Trial Failed | `src/ui/screens/combat.ts:1287` | owner |
| Best: {bestTurns ?? '–'} turns, {bestHp ?? '–'} HP left | `src/ui/screens/combat.ts:1300` | owner |
| Not cleared yet | `src/ui/screens/combat.ts:1300` | owner |
| {title} rules | `src/ui/screens/combat.ts:1301` | owner |
| Loaner loadout | `src/ui/screens/combat.ts:1305` | owner |
| {name ?? 'Hero'} • {name} | `src/ui/screens/combat.ts:1306` | owner |
| {maxHp} HP, full on every entry | `src/ui/screens/combat.ts:1306` | owner |
| Mastery goal (optional) | `src/ui/screens/combat.ts:1307` | owner |
| Earned | `src/ui/screens/combat.ts:1307` | owner |
| {best}. {CHALLENGE_REPLAY_T} | `src/ui/screens/combat.ts:1308` | owner |
| Start | `src/ui/screens/combat.ts:1310` | owner |
| First clear | `src/ui/screens/combat.ts:1328` | owner |
| Replay | `src/ui/screens/combat.ts:1329` | owner |
| Rewards were paid on the first clear. | `src/ui/screens/combat.ts:1329` | owner |
| Mastery goal | `src/ui/screens/combat.ts:1330` | owner |
| Met! Crest earned | `src/ui/screens/combat.ts:1331` | owner |
| Met | `src/ui/screens/combat.ts:1331` | owner |
| Not met | `src/ui/screens/combat.ts:1331` | owner |
| New personal best | `src/ui/screens/combat.ts:1334` | owner |
| Personal best | `src/ui/screens/combat.ts:1334` | owner |
| {turn, 'turn')} • {hp} HP left | `src/ui/screens/combat.ts:1335` | owner |
| was {bestTurns ?? '–'} turns • {bestHp ?? '–'} HP | `src/ui/screens/combat.ts:1336` | owner |
| Defeated on turn {turn}. {$/, '')}. Retry starts fresh at full HP. | `src/ui/screens/combat.ts:1337` | owner |
| Challenge Cleared | `src/ui/screens/combat.ts:1339` | owner |
| Challenge Failed | `src/ui/screens/combat.ts:1339` | owner |
| Exit | `src/ui/screens/combat.ts:1342` | owner |
| Practice ended | `src/ui/screens/combat.ts:1351` | owner |
| Paused | `src/ui/screens/combat.ts:1381` | owner |
| Resume | `src/ui/screens/combat.ts:1382` | owner |
| Settings | `src/ui/screens/combat.ts:1383` | owner |
| Exit Challenge | `src/ui/screens/combat.ts:1384` | owner |
| Exit Practice | `src/ui/screens/combat.ts:1384` | owner |
| Save & Exit | `src/ui/screens/combat.ts:1384` | owner |
| Sound | `src/ui/screens/combat.ts:1386` | owner |
| Haptics | `src/ui/screens/combat.ts:1387` | owner |
| fxs spark {cls} | `src/ui/screens/combat.ts:1514` | owner |
| Bonus guard {txt} expired | `src/ui/screens/combat.ts:1546` | owner |
| {name}: {notice ?? ''} | `src/ui/screens/combat.ts:1645` | owner |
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
| Chest Odds | `src/ui/screens/rewards.ts:47` | owner |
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
| Open Chest | `src/ui/screens/rewards.ts:172` | owner |
| Chest odds | `src/ui/screens/rewards.ts:178` | owner |
| Skip to the summary | `src/ui/screens/rewards.ts:186` | owner — screen-reader label |
| Skip | `src/ui/screens/rewards.ts:186` | owner — screen-reader label |
| Equip {id)} | `src/ui/screens/rewards.ts:253` | owner |
| {id)} equipped | `src/ui/screens/rewards.ts:258` | owner |
| Victory summary | `src/ui/screens/rewards.ts:268` | owner — screen-reader label |
| {chapter}-{index} {name} | `src/ui/screens/rewards.ts:269` | owner |
| First clear | `src/ui/screens/rewards.ts:269` | owner |
| Cleared | `src/ui/screens/rewards.ts:269` | owner |
| vs-line new r-{id) ?? 'common'} | `src/ui/screens/rewards.ts:280` | owner |
| Hero joins | `src/ui/screens/rewards.ts:281` | owner |
| Trophy | `src/ui/screens/rewards.ts:284` | owner |
| Boss trophy | `src/ui/screens/rewards.ts:284` | owner |
| +{mastery} mastery | `src/ui/screens/rewards.ts:285` | owner |
| Chapter bounty | `src/ui/screens/rewards.ts:286` | owner |
| +{amount} tokens | `src/ui/screens/rewards.ts:286` | owner |
| Complete | `src/ui/screens/rewards.ts:292` | owner |
| Above {hpStarThreshold * }% HP | `src/ui/screens/rewards.ts:292` | owner |
| Mastery | `src/ui/screens/rewards.ts:303` | owner |
| {points / max) * 10}% | `src/ui/screens/rewards.ts:304` | owner |
| Mastered | `src/ui/screens/rewards.ts:305` | owner |
| Lv {level}${gain ?  | `src/ui/screens/rewards.ts:305` | owner |
| Contract | `src/ui/screens/rewards.ts:313` | owner |
| {target) * 100}% | `src/ui/screens/rewards.ts:314` | owner |
| Claim in Journal | `src/ui/screens/rewards.ts:315` | owner |
| {have}/{target}${added > 0 ?  | `src/ui/screens/rewards.ts:315` | owner |
| Next goal: {title} | `src/ui/screens/rewards.ts:322` | owner |
| Next goal | `src/ui/screens/rewards.ts:322` | owner — screen-reader label |
| No chest to open. | `src/ui/screens/rewards.ts:348` | owner |
| Back | `src/ui/screens/rewards.ts:348` | owner |
| New Weapon | `src/ui/screens/rewards.ts:364` | owner |
| rarity {r} | `src/ui/screens/rewards.ts:436` | owner |
| Duplicate | `src/ui/screens/rewards.ts:504` | owner |
| New! | `src/ui/screens/rewards.ts:504` | owner |
| {family)} • ATK {baseAttack} | `src/ui/screens/rewards.ts:510` | owner |
| {name ?? ''} skin | `src/ui/screens/rewards.ts:513` | owner |
| Added to your wardrobe. Wear it from Heroes, then Skins. | `src/ui/screens/rewards.ts:513` | owner |
| {}% | `src/ui/screens/rewards.ts:522` | owner |
| +{masteryGain} mastery | `src/ui/screens/rewards.ts:523` | owner |
| Fully mastered | `src/ui/screens/rewards.ts:524` | owner |
| Level {level} • ATK ×{toFixed} | `src/ui/screens/rewards.ts:524` | owner |
| +{tokenGain} tokens | `src/ui/screens/rewards.ts:524` | owner |
| Collection | `src/ui/screens/rewards.ts:527` | owner |
| {owned} / {length} weapons | `src/ui/screens/rewards.ts:527` | owner |
| Guaranteed Epic+ chest | `src/ui/screens/rewards.ts:530` | owner |
| Compared with your equipped weapon | `src/ui/screens/rewards.ts:538` | owner — screen-reader label |
| Equipped | `src/ui/screens/rewards.ts:539` | owner |
| ATK {fmt} | `src/ui/screens/rewards.ts:539` | owner |
| This weapon | `src/ui/screens/rewards.ts:541` | owner |
| New | `src/ui/screens/rewards.ts:541` | owner |
| ATK {fmt}${a1 !== a0 ?  | `src/ui/screens/rewards.ts:542` | owner |
| Same family ability | `src/ui/screens/rewards.ts:543` | owner |
| Open journal | `src/ui/screens/rewards.ts:548` | owner — screen-reader label |
| Goal reached! Pick your next goal | `src/ui/screens/rewards.ts:551` | owner |
| Goal owned. Pick your next goal | `src/ui/screens/rewards.ts:551` | owner |
| {tokenProgress * 10}% | `src/ui/screens/rewards.ts:553` | owner |
| Try Weapon | `src/ui/screens/rewards.ts:587` | owner |
| Equip & Play | `src/ui/screens/rewards.ts:590` | owner |
| Keep current • Open next ({remaining}) | `src/ui/screens/rewards.ts:598` | owner |
| Keep Current | `src/ui/screens/rewards.ts:598` | owner |
| Open Next • {remaining} | `src/ui/screens/rewards.ts:600` | owner |
| The enemy | `src/ui/screens/rewards.ts:640` | owner |
| No piece in the tray fit the board, and the breakout was not taken. {enemy} holds the field. | `src/ui/screens/rewards.ts:652` | owner |
| Tip: keep an open 3×3 pocket, and use Breakout or your hero ability before the board locks up. | `src/ui/screens/rewards.ts:657` | owner |
| Defeat | `src/ui/screens/rewards.ts:668` | owner |
| Retry | `src/ui/screens/rewards.ts:676` | owner |
| Practice {name} | `src/ui/screens/rewards.ts:677` | owner |
| Change Loadout | `src/ui/screens/rewards.ts:678` | owner |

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
