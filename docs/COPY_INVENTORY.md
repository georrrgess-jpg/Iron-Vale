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

Status column: **ok** = reviewed, no change (combat and rewards rows were re-checked in the battle copy pass, line numbers refreshed); **edited** = changed in this pass (old text in the note); **owner** = belongs to another workstream (listed, not edited).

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
| Mission | `src/ui/screens/campaign.ts:34` | ok |
| Challenge | `src/ui/screens/campaign.ts:34` | ok |
| Boss | `src/ui/screens/campaign.ts:34` | ok |
| Previous chapter | `src/ui/screens/campaign.ts:90` | ok |
| Next chapter | `src/ui/screens/campaign.ts:91` | ok |
| Campaign | `src/ui/screens/campaign.ts:97` | ok |
| Chapter {chapter} | `src/ui/screens/campaign.ts:99` | ok |
| Goal reached | `src/ui/screens/campaign.ts:108` | ok |
| Next goal | `src/ui/screens/campaign.ts:108` | ok |
| Collection goal: {itemId)}. {source} | `src/ui/screens/campaign.ts:110` | ok |
| {chapter}-{index} {name}${cleared ?  | `src/ui/screens/campaign.ts:124` | ok |
| Chest | `src/ui/screens/campaign.ts:152` | ok |
| New weapon | `src/ui/screens/campaign.ts:152` | ok |
| Complete the mission | `src/ui/screens/campaign.ts:158` | ok |
| Finish above {hpStarThreshold * }% HP | `src/ui/screens/campaign.ts:159` | ok |
| Clear {chapter}-{index} {name} to unlock | `src/ui/screens/campaign.ts:163` | ok |
| Locked | `src/ui/screens/campaign.ts:163` | ok |
| Replay | `src/ui/screens/campaign.ts:165` | ok |
| Start | `src/ui/screens/campaign.ts:165` | ok |
| Reward:  | `src/ui/screens/campaign.ts:169` | ok |
| {tutorialChest)} (guaranteed) | `src/ui/screens/campaign.ts:169` | ok |
| First clear:  | `src/ui/screens/campaign.ts:172` | ok |
| Victory Chest • chance at  | `src/ui/screens/campaign.ts:174` | ok |
| {itemId)} {chance ?? 0)} | `src/ui/screens/campaign.ts:174` | ok |
| Guaranteed:  | `src/ui/screens/campaign.ts:175` | ok |
| Stars {nStars}/3 | `src/ui/screens/campaign.ts:178` | ok |
| kind k-{kind} | `src/ui/screens/campaign.ts:182` | ok |
| Challenges | `src/ui/screens/campaign.ts:221` | ok |
| Boss challenges: {cleared} of {length} cleared, {ready} unlocked | `src/ui/screens/campaign.ts:222` | ok |
| Boss challenges | `src/ui/screens/campaign.ts:233` | ok |
| Close | `src/ui/screens/campaign.ts:233` | ok |
| Optional rematches with set rules and a fixed loadout. HP is full on entry and nothing is spent. | `src/ui/screens/campaign.ts:234` | ok |
| Mastered | `src/ui/screens/campaign.ts:287` | ok |
| Cleared | `src/ui/screens/campaign.ts:287` | ok |
| New | `src/ui/screens/campaign.ts:287` | ok |
| bc-state st-{toLowerCase} | `src/ui/screens/campaign.ts:291` | ok |
| Personal best:  | `src/ui/screens/campaign.ts:296` | ok |
|  · {bestHp} HP left | `src/ui/screens/campaign.ts:297` | ok |
| Rules | `src/ui/screens/campaign.ts:306` | ok |
| Loaner loadout | `src/ui/screens/campaign.ts:307` | ok |
| {hero} · {weapon} | `src/ui/screens/campaign.ts:311` | ok |
| {maxHp} HP · {family) : ''} | `src/ui/screens/campaign.ts:312` | ok |
| Rewards | `src/ui/screens/campaign.ts:313` | ok |
| First clear | `src/ui/screens/campaign.ts:316` | ok |
| Claimed | `src/ui/screens/campaign.ts:316` | ok |
| Mastery: {text} | `src/ui/screens/campaign.ts:319` | ok |
| {rewardText} (cosmetic) | `src/ui/screens/campaign.ts:319` | ok |
| Replays record personal bests only — no repeat rewards | `src/ui/screens/campaign.ts:320` | ok |
| Play again | `src/ui/screens/campaign.ts:321` | ok |
| Greatsword | `src/ui/screens/campaign.ts:325` | ok |
| Twin blades | `src/ui/screens/campaign.ts:325` | ok |
| Hammer | `src/ui/screens/campaign.ts:325` | ok |
| Spear | `src/ui/screens/campaign.ts:325` | ok |
| Bow | `src/ui/screens/campaign.ts:325` | ok |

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
| {title} progress | `src/ui/screens/journal.ts:185` | ok |
| {n} / {of} | `src/ui/screens/journal.ts:185` | ok |
| Claim | `src/ui/screens/journal.ts:186` | ok |
| Goals | `src/ui/screens/journal.ts:191` | ok — screen-reader label |
| Next | `src/ui/screens/journal.ts:192` | ok |
| This chapter | `src/ui/screens/journal.ts:192` | ok |
| Collection | `src/ui/screens/journal.ts:192` | ok |
| Boss crests | `src/ui/screens/journal.ts:199` | ok |
| Master a Boss Challenge to earn its crest. Pick one to show on your profile. Crests are decoration only. | `src/ui/screens/journal.ts:200` | ok |
| Master {title}: {text} | `src/ui/screens/journal.ts:207` | ok |
| Earned | `src/ui/screens/journal.ts:212` | ok |
| Challenge cleared. Mastery goal still open. | `src/ui/screens/journal.ts:213` | ok |
| Shown | `src/ui/screens/journal.ts:216` | ok |
| Show | `src/ui/screens/journal.ts:217` | ok |
| Hide profile crest | `src/ui/screens/journal.ts:221` | ok |
| One fight | `src/ui/screens/journal.ts:232` | ok |
| Across missions | `src/ui/screens/journal.ts:232` | ok |
| {target)} / {target} | `src/ui/screens/journal.ts:234` | ok |
| +{amount} tokens | `src/ui/screens/journal.ts:245` | ok |
| Victory Chest added | `src/ui/screens/journal.ts:245` | ok |
| {id)} unlocked | `src/ui/screens/journal.ts:245` | ok |
| Claimed | `src/ui/screens/journal.ts:249` | ok |
| Discover this chapter | `src/ui/screens/journal.ts:251` | ok |
| Chapter {ch} · {region} | `src/ui/screens/journal.ts:262` | ok |
| Three tasks for this chapter. They never expire or reset. | `src/ui/screens/journal.ts:262` | ok |
| Ready from earlier chapters | `src/ui/screens/journal.ts:266` | ok |
| Open chest • {length} | `src/ui/screens/journal.ts:267` | ok |
| Weapon mastery trials | `src/ui/screens/journal.ts:274` | ok |
| Short set challenges. Clear one once for its badge and mastery reward. Replays and Try weapon give no rewards. | `src/ui/screens/journal.ts:274` | ok |
| {name} · {family)}${unlocked ?  | `src/ui/screens/journal.ts:284` | ok |
| Reward claimed | `src/ui/screens/journal.ts:286` | ok |
| Reward: +{mastery} mastery, +{tokens} tokens, {badge} badge | `src/ui/screens/journal.ts:286` | ok |
| Replay | `src/ui/screens/journal.ts:288` | ok |
| Start | `src/ui/screens/journal.ts:288` | ok |
| Find {name} | `src/ui/screens/journal.ts:289` | ok |
| {length > 1} | `src/ui/screens/journal.ts:311` | ok |
| Bell crest | `src/ui/screens/journal.ts:317` | ok |
| Briar crest | `src/ui/screens/journal.ts:317` | ok |
| Anchor crest | `src/ui/screens/journal.ts:317` | ok |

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
| Earn stars | `src/ui/core_adapters.ts:108` | ok |
| {region} · {done}/3 contracts claimed | `src/ui/core_adapters.ts:108` | ok |
| Play | `src/ui/core_adapters.ts:109` | ok |
| Collection | `src/ui/core_adapters.ts:114` | ok |
| {crests}/3 boss crests | `src/ui/core_adapters.ts:114` | ok |
| Armory | `src/ui/core_adapters.ts:114` | edited — was “Collection” (tab renamed; `collection` route kept as alias) |

## Combat (battle owner)

Battle copy pass: buttons, ribbons and modal titles use sentence case with short verbs (“Save and exit”, “Try weapon”, “Keep current”). The timing banners (“Strike!”, “Guard!”) and the product name “Victory Chest” keep their capitals.

| String | Where | Status / note |
| --- | --- | --- |
| Burn | `src/ui/screens/combat.ts:52` | ok |
| Weaken | `src/ui/screens/combat.ts:52` | ok |
| Seal | `src/ui/screens/combat.ts:52` | ok |
| Your guard from clears is halved | `src/ui/screens/combat.ts:53` | ok |
| Ability cooldown +2 | `src/ui/screens/combat.ts:53` | ok |
| This trial is not available | `src/ui/screens/combat.ts:107` | ok |
| This challenge is not available yet | `src/ui/screens/combat.ts:119` | ok |
| bar {cls} | `src/ui/screens/combat.ts:326` | ok |
| {max}% | `src/ui/screens/combat.ts:327` | ok |
| {hits} hits | `src/ui/screens/combat.ts:333` | ok |
| Interruptible | `src/ui/screens/combat.ts:335` | ok |
| tag st-{status} | `src/ui/screens/combat.ts:336` | ok |
| Slow | `src/ui/screens/combat.ts:337` | ok |
| Fast | `src/ui/screens/combat.ts:338` | ok |
| {damage} damage after tray | `src/ui/screens/combat.ts:339` | ok |
| Enemy intent: {name}, {intentText} | `src/ui/screens/combat.ts:340` | ok |
| Shielded −50% | `src/ui/screens/combat.ts:343` | ok |
| Favors {stance} | `src/ui/screens/combat.ts:344` | ok |
| Phase {phase + 1} of {n} | `src/ui/screens/combat.ts:347` | ok |
| Armor broken | `src/ui/screens/combat.ts:350` | ok |
| Armor {armor} of {maxArmor} | `src/ui/screens/combat.ts:350` | ok |
| {maxArmor) * 100}% | `src/ui/screens/combat.ts:350` | ok |
| tag st-{id} | `src/ui/screens/combat.ts:352` | ok |
| {id]} {turns} | `src/ui/screens/combat.ts:352` | ok |
| pill {cls} | `src/ui/screens/combat.ts:374` | ok |
| Attack | `src/ui/screens/combat.ts:375` | ok |
| Guard | `src/ui/screens/combat.ts:376` | ok |
| Bonus guard: above the cap, expires after this enemy response | `src/ui/screens/combat.ts:379` | ok |
| Bonus guard {bonus}, expires after the enemy response | `src/ui/screens/combat.ts:379` | ok |
| Banked Attack: added to your first clear this turn | `src/ui/screens/combat.ts:383` | ok |
| Banked Attack: carried to the next turn if you clear | `src/ui/screens/combat.ts:383` | ok |
| Banked {units} Attack, {turn ? 'added to y} | `src/ui/screens/combat.ts:384` | ok |
| Hammer charge: up to {HAMMER_MAX_CHARGES}, released once per tray | `src/ui/screens/combat.ts:388` | ok |
| Hammer charge {hammerCharges} of {HAMMER_MAX_CHARGES} | `src/ui/screens/combat.ts:388` | ok |
| Chain | `src/ui/screens/combat.ts:391` | ok |
| {spearRow ? '✓' : '}Row {spearCol ? '✓' : '}Col | `src/ui/screens/combat.ts:392` | ok |
| Piece {i + 1} | `src/ui/screens/combat.ts:408` | ok |
| Placed | `src/ui/screens/combat.ts:408` | ok |
| {label} • ${ready ? (statusBlocked ? 'No status' : 'Ready') :  | `src/ui/screens/combat.ts:430` | ok |
| Pause | `src/ui/screens/combat.ts:439` | ok |
| Practice • {name} | `src/ui/screens/combat.ts:440` | ok |
| Trial • {title} | `src/ui/screens/combat.ts:440` | ok |
| Challenge • {title} | `src/ui/screens/combat.ts:440` | ok |
| {chapter}-{index} {name} | `src/ui/screens/combat.ts:440` | ok |
| Battle | `src/ui/screens/combat.ts:440` | ok |
| Fight {encIndex + 1}/{length} • Turn {turn} | `src/ui/screens/combat.ts:441` | ok |
| Turn {turn} | `src/ui/screens/combat.ts:441` | ok |
| Trial goal: {goal} {label} | `src/ui/screens/combat.ts:446` | ok |
| Turn {turn}  | `src/ui/screens/combat.ts:448` | ok |
| Mastery goal: {text} {label} | `src/ui/screens/combat.ts:448` | ok |
| Goal: {goal} | `src/ui/screens/combat.ts:461` | ok |
| Drag a piece onto the board. Fill a whole row to clear it. | `src/ui/screens/combat.ts:463` | ok |
| Each cleared line banks an Attack. Place all three pieces to strike. | `src/ui/screens/combat.ts:464` | ok |
| Lines can be columns too. Clearing 2+ lines with one piece earns a bonus Attack. | `src/ui/screens/combat.ts:465` | ok |
| Stuck? If no piece fits, Breakout clears a 2×2 area once per fight for 15% HP. | `src/ui/screens/combat.ts:466` | ok |
| {name}: {\s*/, '')} | `src/ui/screens/combat.ts:471` | ok |
| Perfect | `src/ui/screens/combat.ts:724` | ok |
| Good | `src/ui/screens/combat.ts:725` | ok |
| Timing scale: tap when the cursor is in the green | `src/ui/screens/combat.ts:729` | ok — screen-reader label |
| btn big wide tbtn {kind === 'strike' } | `src/ui/screens/combat.ts:736` | ok |
| Strike | `src/ui/screens/combat.ts:736` | ok |
| Hit {pulses)} of {pulses} | `src/ui/screens/combat.ts:761` | ok |
| chip pop g-{grade} | `src/ui/screens/combat.ts:792` | ok |
| Armor broken! | `src/ui/screens/combat.ts:924` | edited — was “Armor Broken!” |
| Interrupted! | `src/ui/screens/combat.ts:926` | ok |
| Hit | `src/ui/screens/combat.ts:758` | ok |
| Blocked! | `src/ui/screens/combat.ts:1005` | ok |
| {blocked} blocked | `src/ui/screens/combat.ts:1006` | ok |
| No damage | `src/ui/screens/combat.ts:1023` | ok |
| Stance: clearing {stance} adds +1 Attack | `src/ui/screens/combat.ts:1056` | ok |
| Shielded turn: damage halved. Save big clears! | `src/ui/screens/combat.ts:1057` | ok |
| Marked sockets are reserved this tray | `src/ui/screens/combat.ts:1058` | ok |
| New phase | `src/ui/screens/combat.ts:1068` | edited — was “New Phase” |
| Armor restored | `src/ui/screens/combat.ts:1069` | ok |
| Tap to continue | `src/ui/screens/combat.ts:1069` | ok |
| No piece fits — use {label} first | `src/ui/screens/combat.ts:1092` | ok |
| No moves | `src/ui/screens/combat.ts:1099` | edited — was “No Moves” |
| No remaining piece fits. Breakout clears one 2×2 area for {breakoutCost} HP. It grants no Attack or Guard, and can be used once per fight. Jamming again ends the fight. | `src/ui/screens/combat.ts:1100` | ok |
| Choose area | `src/ui/screens/combat.ts:1101` | ok |
| That area cannot restore a move | `src/ui/screens/combat.ts:1135` | ok |
| Cancel | `src/ui/screens/combat.ts:1156` | ok |
| Remove {n} | `src/ui/screens/combat.ts:1157` | ok |
| Swap | `src/ui/screens/combat.ts:1157` | ok |
| No status to cancel this turn | `src/ui/screens/combat.ts:1187` | ok |
| Ability not available | `src/ui/screens/combat.ts:1187` | ok |
| Practice done | `src/ui/screens/combat.ts:1234` | edited — was “Practice Done” |
| {name}: {description} | `src/ui/screens/combat.ts:1216` | ok |
| Again | `src/ui/screens/combat.ts:1236` | ok |
| Done | `src/ui/screens/combat.ts:1237` | ok |
| Fight {encIndex + 1}: {name} | `src/ui/screens/combat.ts:1243` | ok |
| Goal missed | `src/ui/screens/combat.ts:1282` | edited — was “Goal Missed” |
| {goal} {unmet ?? ''} | `src/ui/screens/combat.ts:1265` | ok |
| Retry | `src/ui/screens/combat.ts:1286` | ok |
| Keep playing | `src/ui/screens/combat.ts:1287` | edited — was “Keep Playing” |
| Exit trial | `src/ui/screens/combat.ts:1288` | edited — was “Exit Trial” |
| {title}: {goal} | `src/ui/screens/combat.ts:1279` | ok |
| Badge earned: {badge}. +{masteryGain} mastery, +{tokenGain} tokens. | `src/ui/screens/combat.ts:1300` | ok |
| Goal met again. Rewards were already claimed. | `src/ui/screens/combat.ts:1301` | ok |
| Enemy defeated, but the goal was not met. {unmet} {tip} | `src/ui/screens/combat.ts:1302` | ok |
| Defeated. Goal: {goal} {tip} | `src/ui/screens/combat.ts:1303` | ok |
| Trial complete | `src/ui/screens/combat.ts:1305` | edited — was “Trial Complete” |
| Trial failed | `src/ui/screens/combat.ts:1305` | edited — was “Trial Failed” |
| Best: {bestTurns) : '– tu}, {bestHp ?? '–'} HP left | `src/ui/screens/combat.ts:1318` | ok |
| Not cleared yet | `src/ui/screens/combat.ts:1318` | ok |
| {title} rules | `src/ui/screens/combat.ts:1319` | ok |
| Loaner loadout | `src/ui/screens/combat.ts:1323` | ok |
| {name ?? 'Hero'} • {name} | `src/ui/screens/combat.ts:1306` | ok |
| {maxHp} HP, full on every entry | `src/ui/screens/combat.ts:1324` | ok |
| Mastery goal (optional) | `src/ui/screens/combat.ts:1325` | ok |
| Earned | `src/ui/screens/combat.ts:1325` | ok |
| {best}. {CHALLENGE_REPLAY_T} | `src/ui/screens/combat.ts:1308` | ok |
| Start | `src/ui/screens/combat.ts:1328` | ok |
| First clear | `src/ui/screens/combat.ts:1346` | ok |
| Replay | `src/ui/screens/combat.ts:1347` | ok |
| Rewards were paid on the first clear. | `src/ui/screens/combat.ts:1347` | ok |
| Mastery goal | `src/ui/screens/combat.ts:1348` | ok |
| Met! Crest earned | `src/ui/screens/combat.ts:1349` | ok |
| Met | `src/ui/screens/combat.ts:1349` | ok |
| Not met | `src/ui/screens/combat.ts:1349` | ok |
| New personal best | `src/ui/screens/combat.ts:1352` | ok |
| Personal best | `src/ui/screens/combat.ts:1352` | ok |
| {turn, 'turn')} • {hp} HP left | `src/ui/screens/combat.ts:1335` | ok |
| was {bestTurns) : '– tu} • {bestHp ?? '–'} HP | `src/ui/screens/combat.ts:1336` | ok |
| Defeated on turn {turn}. {$/, '')}. Retry starts fresh at full HP. | `src/ui/screens/combat.ts:1355` | ok |
| Challenge cleared | `src/ui/screens/combat.ts:1357` | edited — was “Challenge Cleared” |
| Challenge failed | `src/ui/screens/combat.ts:1357` | edited — was “Challenge Failed” |
| Exit | `src/ui/screens/combat.ts:1360` | ok |
| Practice ended | `src/ui/screens/combat.ts:1369` | ok |
| Paused | `src/ui/screens/combat.ts:1399` | ok |
| Resume | `src/ui/screens/combat.ts:1400` | ok |
| Settings | `src/ui/screens/combat.ts:1401` | ok |
| Exit challenge | `src/ui/screens/combat.ts:1402` | edited — was “Exit Challenge” |
| Exit practice | `src/ui/screens/combat.ts:1402` | edited — was “Exit Practice” |
| Save and exit | `src/ui/screens/combat.ts:1402` | edited — was “Save & Exit” |
| Sound | `src/ui/screens/combat.ts:1404` | ok |
| Haptics | `src/ui/screens/combat.ts:1405` | ok |
| fxs spark {cls} | `src/ui/screens/combat.ts:1532` | ok |
| Bonus guard {txt} expired | `src/ui/screens/combat.ts:1546` | ok |
| {name}: {notice ?? ''} | `src/ui/screens/combat.ts:1645` | ok |
| {round}% | `src/ui/defeat_copy.ts:11` | ok |
| {enemy}'s {cause} | `src/ui/defeat_copy.ts:18` | ok |
|  Your guard of {guard} absorbed {absorbed} first. | `src/ui/defeat_copy.ts:28` | ok |
|  over {hits} hits | `src/ui/defeat_copy.ts:29` | ok |
| {who} hit you for {dmg}{over}. {hits > 1 ? 'None o}.{flat} | `src/ui/defeat_copy.ts:31` | ok |
| a Perfect guard | `src/ui/defeat_copy.ts:34` | ok |
| a Good guard | `src/ui/defeat_copy.ts:34` | ok |
| {perfect} Perfect | `src/ui/defeat_copy.ts:36` | ok |
| {good} Good | `src/ui/defeat_copy.ts:36` | ok |
| {perfect + good} of {hits} guards ({parts}) | `src/ui/defeat_copy.ts:37` | ok |
| {who} hit you for {dmg}{over}, through {through}.{flat} | `src/ui/defeat_copy.ts:39` | ok |
| Tip: tap Guard while the cursor is in the green: Good blocks {good)}, Perfect {perfect)}.{extra} Watch the enemy intent. | `src/ui/defeat_copy.ts:48` | ok |

## Rewards, victory, defeat, reveal (battle owner)

| String | Where | Status / note |
| --- | --- | --- |
| Common | `src/ui/screens/rewards.ts:29` | ok |
| Rare | `src/ui/screens/rewards.ts:29` | ok |
| Epic | `src/ui/screens/rewards.ts:29` | ok |
| Legendary | `src/ui/screens/rewards.ts:29` | ok |
| Tutorial chest: a guaranteed new weapon. It does not change the Epic+ counter. | `src/ui/screens/rewards.ts:42` | ok |
| This chest is a guaranteed Epic or Legendary. | `src/ui/screens/rewards.ts:44` | ok |
| Epic or better guaranteed within {pityLimit} chests • {pity}/{pityLimit - 1} without one. | `src/ui/screens/rewards.ts:45` | ok |
| Chest odds | `src/ui/screens/rewards.ts:47` | edited — was “Chest Odds” |
| Items within a tier are equally likely. Owned skins are excluded; duplicate weapons convert into mastery. | `src/ui/screens/rewards.ts:51` | ok |
| Close | `src/ui/screens/rewards.ts:52` | ok |
| Boss crest | `src/ui/screens/rewards.ts:81` | ok |
| New skin | `src/ui/screens/rewards.ts:88` | ok |
| New crest | `src/ui/screens/rewards.ts:88` | ok |
| {kind === 'skin' ? }: {name} | `src/ui/screens/rewards.ts:89` | ok |
| vs-line r-{id) ?? 'common'} | `src/ui/screens/rewards.ts:102` | ok |
| New weapon | `src/ui/screens/rewards.ts:102`, `:280`, ribbon `:364` | edited — ribbon was “New Weapon” |
| Victory Chest | `src/ui/screens/rewards.ts:104` | ok |
| {region ?? 'Chapter} chest | `src/ui/screens/rewards.ts:104` | ok |
| Chest | `src/ui/screens/rewards.ts:104` | ok |
| Tokens | `src/ui/screens/rewards.ts:105` | ok |
| +{amount ?? 0} | `src/ui/screens/rewards.ts:105` | ok |
| Victory | `src/ui/screens/rewards.ts:132` | ok |
| View chest odds | `src/ui/screens/rewards.ts:151` | ok — screen-reader label |
| Guaranteed new weapon | `src/ui/screens/rewards.ts:152` | ok |
| Epic or better inside! | `src/ui/screens/rewards.ts:152` | ok |
| Weapon or skin inside | `src/ui/screens/rewards.ts:152` | ok |
| Odds | `src/ui/screens/rewards.ts:152` | ok |
| {region ?? 'Victory} chest | `src/ui/screens/rewards.ts:159` | ok |
| Open | `src/ui/screens/rewards.ts:162` | ok |
| Continue | `src/ui/screens/rewards.ts:164` | ok |
| Open chest | `src/ui/screens/rewards.ts:172` | edited — was “Open Chest” |
| Skip to the summary | `src/ui/screens/rewards.ts:186` | ok — screen-reader label |
| Skip | `src/ui/screens/rewards.ts:186` | ok — screen-reader label |
| Equip {id)} | `src/ui/screens/rewards.ts:253` | ok |
| {id)} equipped | `src/ui/screens/rewards.ts:258` | ok |
| Victory summary | `src/ui/screens/rewards.ts:268` | ok — screen-reader label |
| {chapter}-{index} {name} | `src/ui/screens/rewards.ts:269` | ok |
| First clear | `src/ui/screens/rewards.ts:269` | ok |
| Cleared | `src/ui/screens/rewards.ts:269` | ok |
| vs-line new r-{id) ?? 'common'} | `src/ui/screens/rewards.ts:280` | ok |
| Hero joins | `src/ui/screens/rewards.ts:281` | ok |
| Trophy | `src/ui/screens/rewards.ts:284` | ok |
| Boss trophy | `src/ui/screens/rewards.ts:284` | ok |
| +{mastery} mastery | `src/ui/screens/rewards.ts:285` | ok |
| Chapter bounty | `src/ui/screens/rewards.ts:286` | ok |
| +{amount} tokens | `src/ui/screens/rewards.ts:286` | ok |
| Complete | `src/ui/screens/rewards.ts:292` | ok |
| Above {hpStarThreshold * }% HP | `src/ui/screens/rewards.ts:292` | ok |
| Mastery | `src/ui/screens/rewards.ts:303` | ok |
| {points / max) * 10}% | `src/ui/screens/rewards.ts:304` | ok |
| Mastered | `src/ui/screens/rewards.ts:305` | ok |
| Lv {level}${gain ?  | `src/ui/screens/rewards.ts:305` | ok |
| Contract | `src/ui/screens/rewards.ts:313` | ok |
| {target) * 100}% | `src/ui/screens/rewards.ts:314` | ok |
| Claim in Journal | `src/ui/screens/rewards.ts:315` | ok |
| {have}/{target}${added > 0 ?  | `src/ui/screens/rewards.ts:315` | ok |
| Next goal: {title} | `src/ui/screens/rewards.ts:322` | ok |
| Next goal | `src/ui/screens/rewards.ts:322` | ok — screen-reader label |
| No chest to open. | `src/ui/screens/rewards.ts:348` | ok |
| Back | `src/ui/screens/rewards.ts:348` | ok |
| rarity {r} | `src/ui/screens/rewards.ts:436` | ok |
| Duplicate | `src/ui/screens/rewards.ts:504` | ok |
| New! | `src/ui/screens/rewards.ts:504` | ok |
| {family)} • ATK {baseAttack} | `src/ui/screens/rewards.ts:510` | ok |
| {name ?? ''} skin | `src/ui/screens/rewards.ts:513` | ok |
| Added to your wardrobe. Wear it from Heroes, then Skins. | `src/ui/screens/rewards.ts:513` | ok |
| {}% | `src/ui/screens/rewards.ts:522` | ok |
| +{masteryGain} mastery | `src/ui/screens/rewards.ts:523` | ok |
| Fully mastered | `src/ui/screens/rewards.ts:524` | ok |
| Level {level} • ATK ×{toFixed} | `src/ui/screens/rewards.ts:524` | ok |
| +{tokenGain} tokens | `src/ui/screens/rewards.ts:524` | ok |
| Collection | `src/ui/screens/rewards.ts:527` | ok |
| {owned} / {length} weapons | `src/ui/screens/rewards.ts:527` | ok |
| Guaranteed Epic+ chest | `src/ui/screens/rewards.ts:530` | ok |
| Compared with your equipped weapon | `src/ui/screens/rewards.ts:538` | ok — screen-reader label |
| Equipped | `src/ui/screens/rewards.ts:246` | ok |
| ATK {fmt} | `src/ui/screens/rewards.ts:539` | ok |
| This weapon | `src/ui/screens/rewards.ts:541` | ok |
| New | `src/ui/screens/rewards.ts:541` | ok |
| ATK {fmt}${a1 !== a0 ?  | `src/ui/screens/rewards.ts:542` | ok |
| Same family ability | `src/ui/screens/rewards.ts:543` | ok |
| Open journal | `src/ui/screens/rewards.ts:548` | ok — screen-reader label |
| Goal reached! Pick your next goal | `src/ui/screens/rewards.ts:551` | ok |
| Goal owned. Pick your next goal | `src/ui/screens/rewards.ts:551` | ok |
| {tokenProgress * 10}% | `src/ui/screens/rewards.ts:553` | ok |
| Try weapon | `src/ui/screens/rewards.ts:587` | edited — was “Try Weapon” |
| Equip and play | `src/ui/screens/rewards.ts:590` | edited — was “Equip & Play” |
| Keep current • Open next ({remaining}) | `src/ui/screens/rewards.ts:598` | ok |
| Keep current | `src/ui/screens/rewards.ts:598` | edited — was “Keep Current” |
| Open next • {remaining} | `src/ui/screens/rewards.ts:600` | edited — was “Open Next • {remaining}” |
| The enemy | `src/ui/screens/rewards.ts:640` | ok |
| No piece in the tray fit the board, and the breakout was not taken. {enemy} holds the field. | `src/ui/screens/rewards.ts:652` | ok |
| Tip: keep an open 3×3 pocket, and use Breakout or your hero ability before the board locks up. | `src/ui/screens/rewards.ts:657` | ok |
| Defeat | `src/ui/screens/rewards.ts:668` | ok |
| Retry | `src/ui/screens/rewards.ts:676` | ok |
| Practice {name} | `src/ui/screens/rewards.ts:677` | ok |
| Change loadout | `src/ui/screens/rewards.ts:678` | edited — was “Change Loadout” |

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
