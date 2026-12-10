# IRONVALE

## Revised game design and production plan

Version 2.1 • December 9, 2026

Design status — Rules reviewed for consistency. Numbers are prototype starting values. Replay appeal, timing comfort, balance, and campaign length require playtesting. Ironvale is a proposed brand name with availability and trademark clearance still pending.

## 1. The game in one sentence

A veteran knight explores a cursed kingdom through block puzzles, times powerful strikes against towering bosses, and opens earned chests containing weapons that change how the next hunt plays.

Target portrait mobile play with one-thumb controls. Regular missions target 3–5 minutes and major bosses target 5–7 minutes. Players can save between turns. Crafting is removed. Start with one equipped hero, one weapon, and one hero ability.

### Core loop

Choose a destination and preview its loot → equip a hero and weapon → solve three-piece trays → time strikes and defense → defeat enemies → open an earned chest → equip a discovery or advance mastery → choose the next destination.

Each stage should answer three questions immediately. What am I trying to do? What can I earn? What changes when I equip this reward?

## 2. Name, world, and mascot

**Ironvale** is the kingdom the player fights to reclaim. Use a bold gold fantasy wordmark with a simple crown motif. Check commercial availability before publication.

**Garrick** is the starting hero and face of the game. He is a lean, athletic adult human knight with fitted steel plate armor and modest shoulder plates. A closed visored helmet has a narrow dark eye slit, angular brow, central ridge, and a short trailing teal plume. A warm gold trim, purple tabard, and teal half-cape define his silhouette. His starting weapon is a straight greatsword with a subtle violet core. All skin previews and branding show his helmet worn with the visor closed. Skins preserve his helmet silhouette and lean proportions. On the start menu, leave ample space around his full figure to show the environment.


Garrick is confident, composed, and battle-experienced. His start-menu idle has him rest his sword on the ground, adjust his gauntlet, and look toward the next destination. Victory animations emphasize the weight of his weapon and his satisfaction at a hard-won reward.

The startup title has Garrick, the Ironvale logo, and Continue. Continue opens Home, which shows the selected campaign destination, a prominent Play button, and a four-item navigation bar. Play opens that destination's mission preview. Returning from a reward opens the next preview directly. The startup animation runs once per launch and is skippable.

### Visual direction

Use the latest helmeted Ironvale concept sheet as the primary art reference. Smooth confident outlines, fitted rounded armor, readable cartoon proportions, and restrained soft shading define the style. Use gently luminous lavender and plum backgrounds, fresh teal controls, warm honey-gold accents, and cool gray steel. The latest revision slightly lifts brightness and saturation from the muted version, with warm sunset lighting and modest violet reward rays. Retain deep readable shadows and restrained bloom. Focus detail on the helmet and weapon silhouettes. The block grid uses simple colored squares, with optional shape markings for accessibility.

## 3. Puzzle rules

- Use an 8×8 grid with three offered pieces per tray.
- Drag pieces into empty cells. Every offered piece keeps its displayed orientation throughout the tray. Fit decisions use that exact shape.
- Fill an entire row or column to clear it immediately. A crossing clears shared cells once, while counting both completed lines.
- Empty space remains in place. Tiles do not fall.
- After all three pieces are placed, resolve combat and deal the next tray.
- Thinking time is unlimited. Enemy timers advance through committed placements and combat turns.
- Invalid drops return the piece to its tray. Show a ghost placement and projected clears before release.

Each cleared line banks one strike unit. A placement clearing two or more lines also earns one extra strike unit, regardless of how many lines it clears. Examples include a single row earning one unit, a row-column crossing earning three, and a three-line placement earning four. Preview this result explicitly.

Player-facing copy (HUD, item text, floats, coach and trial tips) calls strike units **Attack**, for example "+1 Attack". "Strike" names only the timing input and its button.

### Piece generation and board recovery

Generate a tray with at least one complete legal placement order from the current board, including clears during the sequence. Find a witness solution using a bounded search and retain it for diagnostics. A valid initial sequence does not guarantee that every player placement preserves solvability.

Difficulty comes from board layout, threats, and strategic choices. Use a fixed published piece pool and do not alter offers based on chest spending or the player's collection.

If no remaining piece fits, allow any ready board ability to resolve first. Otherwise offer one Breakout per encounter. It removes occupied cells inside a player-selected 2×2 area and costs 15% of maximum HP, rounded up, without reducing HP below one. It grants no strikes, guard, mastery, or clear triggers. Recheck fit before confirming. If it cannot restore a legal move, or if the player jams again, the encounter is lost. Clearly communicate this rule during the tutorial.

The board resets between encounters. Within a boss fight, it persists across phases unless an explicitly telegraphed mechanic changes it.

## 4. Exact battle sequence

1. Show enemy intent, its damage and status effects, and the current tray.
2. Let the player use one eligible hero ability and place the three pieces in any order. Clears bank attacks immediately and contribute guard.
3. Offer one strike timing event if at least one strike unit was earned. Zero-clear turns skip this event.
4. Resolve the combined player attack, weapon effects, and armor damage.
5. If the enemy dies, end the encounter immediately. A crossed boss phase threshold changes the next turn's intent. It does not replace the already announced current attack.
6. A successful interrupt cancels the announced enemy attack. Otherwise show its defense timing event and resolve damage.
7. Expire unused guard and temporary turn effects, process end-of-turn statuses, advance cooldowns, and deal the next tray.

There is no button mashing advantage. Only the first valid tap in each timing window counts. A release from dragging a block cannot activate combat timing. Insert a short visual handoff and require a fresh touch.

### Strike timing

Use a single needle traveling across a bar, with an obvious center target. The player taps Strike once. Introduce a 350 ms cue, followed by a 900 ms sweep. Initial target windows are 220 ms for Good and a nested 90 ms for Perfect. Derive accuracy from timestamps rather than rendered frames.

| Timing | Attack multiplier | Feedback |
| --- | --- | --- |
| Outside target or no tap | 1.00 | Normal weapon swing |
| Good | 1.10 | Bright edge flash and short impact sound |
| Perfect | 1.25 | Distinct flourish, stronger impact, brief hit pause |

Perfect timing supplies a capped bonus to the damage earned through puzzle play. Use skill-based critical hits with no additional random critical roll. Boss telegraphs may change rhythm after training, but never conceal the target or move it after the input begins.

### Defense timing

Each enemy attack has a visible windup. Tap Guard in its marked window. Baseline successful guard reduces incoming damage by 25%, Perfect reduces it by 50%, and a missed input leaves normal damage. Two-hit attacks contain two visibly announced pulses, with at least 650 ms between them. Each pulse is evaluated separately. Introduce these only after single-hit defense is learned.

Every naturally cleared line grants 3 guard for that turn, capped at 9. Apply flat guard to the total attack budget before dividing a multi-hit attack into pulses. Then apply the timing multiplier to each remaining pulse. Round final total HP damage once. This keeps a two-hit attack from gaining unintended extra damage through rounding or repeatedly consuming the same shield.

### Prototype damage example

A weapon has base attack 10. A row-column crossing yields three strike units and 6 guard. A Perfect strike deals 10 × 3 × 1.25 = 37.5 damage, rounded to 38 after modifiers. An enemy announces 18 damage. Guard reduces its budget to 12. A Perfect defense takes 6 damage. Puzzle play supplies the majority of the result, while both timing events matter.

Armor is a separate break meter, never a second HP bar. Armored enemies reduce HP damage by 20% while armor remains. An attack that breaks armor deals its HP damage using the exposed state. Armor-break weapons have an explicit break bonus. Avoid stacking multiple hidden reduction systems.

Baseline armor break equals earned strike units, before timing multipliers. Begin with a six-point armor meter for the tutorial boss. Breaking armor cancels an attack only when its intent explicitly shows an Interruptible icon. Other attacks still resolve. Armor stays broken through the phase, and a later phase may restore it only with a visible transition notice. There is no separate universal Shatter button in the revised design. The weapon, hero ability, Strike input, and Guard input cover the player's controls.

If the bounded tray solver reaches its budget without a solution, retry with a known simple fallback tray of single-cell pieces and validate it. If even that has no legal sequence, enter the announced jam recovery flow before dealing. Never hang the game while searching or present an unverified tray as solvable.

## 5. Weapons and tactical variety

| Family | Puzzle incentive | Effect | Limitation |
| --- | --- | --- | --- |
| Greatsword | Clear multiple lines with one placement | Double armor-break contribution on that placement | Requires space and setup |
| Twin blades | Clear on consecutive placements within one tray | Second and third consecutive clearing placements add one strike unit each | Chain resets on a non-clear and at tray end |
| Hammer | Build toward a planned release | A non-clearing placement banks one charge; the next natural clear releases it for one strike unit | Maximum one charge (`HAMMER_MAX_CHARGES = 1`); released at most once per tray; expires at encounter end |
| Spear | Clear both a row and column during one tray | Add one strike unit after both directions have occurred | Once per tray |
| Bow | Keep the board open | Add one strike unit if a natural line was cleared this tray and at least 32 cells are empty after the final placement | Once per tray |

All heroes support all five weapon families. Use shared body rigs and a small set of attack poses to control animation scope. Rare named weapons add one explicit trait within the family, such as increased armor break or a cosmetic finisher. Show the actual ability before equipping.

Weapon rank raises base attack using a modest capped curve. Rarity controls trait complexity and presentation. Keep starter equipment viable through leveling. Skins change appearance only.

### Master update sidegrades (rare, deterministic unlocks)

Numbers live in `src/core/balance.ts`; rules in `src/core/combat.ts`. None of them drops from Victory Chests or appears in the token catalog.

| Weapon | Family | Trait | Unlock |
| --- | --- | --- | --- |
| Bastion Lance | Spear | Base attack 11. Edge break is its only trait: it does not get the spear row-and-column +1 Attack (M-02). A natural clear that includes row 0 or 7 or column 0 or 7 adds `LANCE_EDGE_BREAK` = +2 armor-break points to the tray's break amount. Once per tray. No extra strike, no separate break event. Against an unarmored or already-broken enemy it does not trigger at all. | First clear of 2-4 Bramble Alley |
| Keystone Maul | Hammer | Base attack 10. Two-line guard is its only trait: it stores no hammer charge and never releases one (M-01), so it is not a Cindermaul variant. One placement that clears exactly two natural lines grants `MAUL_BONUS_GUARD` = +3 bonus guard, above the natural cap of 9. Once per tray, capped at 3. Stored as `bank.bonusGuard`, separate from natural guard and Brace, and reset with the turn after the enemy response. | First clear of 3-4 Brine Cellars |
| Warden's Edge | Greatsword | After a nonlethal, non-interrupted enemy response that had a guard prompt, a guard graded Perfect (on either pulse of a two-pulse attack) banks `WARDEN_PERFECT_UNITS` = 1 Attack, or `WARDEN_BANK_MAX` = 2 when that turn's natural guard (from clears; no Brace, no bonus guard) was at least `WARDEN_STRONG_GUARD` = 6. Good, Miss or a 0-damage intent (no prompt) bank nothing. The bank is added on the next turn's first natural clear, with ordinary timing applied once. It expires at the end of that turn and is cleared at encounter end. A new bank is created only when none is pending (at most one per turn). Nothing is recursive. This rule replaced the original unused-guard formula by lead decision on Dec 9, because that formula never fired in chapter 2 content. Player copy: "Perfect guard: +1 Attack on your next clear (+2 if your clears gave 6+ guard)." Its region is 3 (unlocked after the 3-8 boss). | First clear of the Double Tide Boss Challenge (`chal_anchor`) |

**Duplicate check.** No existing perk overlaps substantially. Each sidegrade replaces its family perk rather than adding to it (Lance: no row-and-column bonus; Maul: no charge; Warden keeps the greatsword break multiplier but its card names only the bank). The greatsword perk multiplies break on multi-line placements, but the lance adds a flat bonus for edge position. Natural guard, Brace and Shell all reduce the current attack, while the maul's bonus is a once-per-tray reward for an exact two-line setup. No existing weapon turns a Perfect guard into attack (Dawnspike rewards a Perfect strike with healing). Each design therefore follows the shared contract unchanged.

**Unlock placement.** The 2-4 and 3-4 first-clear slots were free (only 1-3, 1-4 and the bosses carry fixed rewards), so the contract milestones are used as written. Warden's Edge moved from Iron Peal to Double Tide (M-18), so the first Boss Challenge pays a chest and tokens and the weapon sits with the hardest challenge.

**Terms.** "Bank" is reserved for Warden's Edge. Hammers "store 1 charge" and "release" it.

### Perk stack order

Within one natural clear, `placeCore` applies the effects in this order. Each step reads only the natural clear event, never the bonus of an earlier step.

1. Base clear: strike units = lines (+1 for two or more lines). Each unit adds one break point. Natural guard = 3 per line in the tray, capped at 9 (halved while weakened).
2. Greatsword: on a multi-line placement, break += clear units × (factor − 1), where the factor is ×2 (×3 for Riftbreaker). Only the clear's own units are multiplied.
3. Twin chain (+1 Attack from the 2nd consecutive clear).
4. Hammer release (+1 Attack, at most once per tray; not Keystone Maul).
5. Spear row and column (+1 Attack, once per tray; not Bastion Lance).
6. Bastion Lance edge break (+2 break, once per tray, armored enemies only).
7. Keystone Maul bonus guard (+3, once per tray).
8. Warden's bank (+0 to +2 Attack on the first clear of the turn after banking; also adds break like any unit, never multiplied by step 2).
9. Encounter rules: stance (+1 per matching line), and the Boss Challenge cross rule (+2 when one piece clears a row and a column).
10. At tray end, the bow open-field bonus applies.

At strike time, break points are checked against armor once (Bellbreaker's +1 unit is decided after that), and then base attack × units × timing × armor/shield factors is rounded once. Defense subtracts flat guard once, where flat guard = natural (capped) + Brace/Shell + bonus guard. Timing mitigation then applies per pulse. Warden's Edge is evaluated after that response, from its guard grades and the turn's natural guard.

### Boss Challenges (`src/core/challenges.ts`)

There are three optional encounters. Each one unlocks after its campaign boss. They reuse the boss identity with a different authored pattern, a fixed loaner loadout (Garrick, 120 HP, full HP on entry), a 2–4 line rule card and a tested authored starting board with two authored opening trays. Enemy HP, armor and damage scale live in `CHALLENGE_TUNING`.

| Id | Boss | Lesson | Loaner weapon | Authored pattern | Mastery goal (crest) |
| --- | --- | --- | --- | --- | --- |
| `chal_bell` | Bell Tyrant | Plan an armor break for the turn it matters | Gatekeeper | Armor 8, restored at 2/3 and 1/3 HP. Bell Clap / Great Toll (interruptible). | Cancel 2 Great Tolls in one win (Bell Crest) |
| `chal_briar` | Duchess of Briars | One piece clearing a row and a column | Rosethorn Pike | One placement clearing a row and a column at the same time adds +2 Attack (`EncounterDef.crossBonus`). Thorns every 3 turns. | 3 cross clears in one win (Briar Crest) |
| `chal_anchor` | Anchorjaw | Sequential two-pulse guard timing | Anchorfall | Mostly two-pulse attacks, slow and fast tides | 15 Good or Perfect guards in one win (Anchor Crest) |

First-clear rewards are paid once: a Chapter 1 chest + 15 tokens (bell), a Chapter 2 chest + 20 tokens (briar) and Warden's Edge + 25 tokens (anchor). Crests are paid once. Reward order in `completeChallenge().rewards` is first-clear rewards, then the Ironbound skin, then the mastery crest. Replays record personal bests (fewest turns, most HP) and pay nothing. No mastery goal is a Perfect streak. Clearing all three grants Garrick's Ironbound armor once. Challenge runs emit no contract events and grant no weapon mastery.

## 6. Heroes and skins

Hero abilities activate only during placement. They never interrupt the timing sequence. A cooldown of four turns means availability returns at the start of the fourth following turn. Charge persists through a boss phase transition and resets ready at encounter start. All heroes share a baseline HP budget before stated modifiers.

| Hero | Identity | Ability | Unlock |
| --- | --- | --- | --- |
| Garrick | Veteran human knight, branding hero | Brace grants 6 additional guard for the current turn, above the normal guard cap | Available immediately |
| Bast | Broad armored tortoise | Gain 8 additional guard this turn, above the normal guard cap | Clear chapter 1 |
| Kite | Avian duelist with a long scarf | Widen both timing windows by 40% for the current turn | Clear chapter 2 |
| Vela | Moth scout with lantern goggles | Remove up to two occupied cells, earning no clear rewards | Clear chapter 4 |
| Brann | Boar guard with a chipped shield | Cancel the current intent's status effect, while its damage remains | Clear chapter 6 |
| Nyx | Snow leopard exile | Replace one unplaced piece with a fixed two-cell bar | Clear chapter 8 |

Brace is a placement-phase ability with a four-turn cooldown. Its additional guard expires at turn end and is applied once to the announced attack budget before defense timing. The ability button uses a shield icon and the label Brace.

All abilities initially use a four-turn cooldown. Test their relative power before expanding the roster. Hero unlocks are deterministic campaign rewards. Chest pools contain weapons and skins, so unlucky rolls cannot block a hero's gameplay.

Each hero starts with a default skin and has campaign, challenge, and chest cosmetics. Preserve silhouette, helmet or face readability as appropriate, and hit timing across skins. Preview skins on the hero with idle and attack animations before equipping. Garrick's initial skins are Vanguard, Blackguard, and Kingsguard.

## 7. Loot and chest animation

Use earned Victory Chests with a short horizontal weapon-card reel. Pick this animation because large moving cards keep item silhouettes readable on a phone and transition cleanly into an equipment preview. Its appeal is a design hypothesis to test against a simpler chest pop.

### Opening sequence

| Time | Presentation |
| --- | --- |
| 0–0.4 seconds | Player taps Open; latch snaps and lid rises |
| 0.4–1.8 seconds | Five visible item cards move under a fixed pointer; light ticks track cards |
| 1.8–2.6 seconds | Smooth deceleration settles exactly on the committed reward |
| 2.6–3.2 seconds | Selected card expands into a large weapon or skin reveal |
| After reveal | Show item effect, collection progress, and Equip & Play |

Commit and save the outcome before the reel begins. The animation displays that outcome. Skipping, reconnecting, or closing the app cannot reroll it. Decorative neighboring cards should not exaggerate rare-item frequency or be scripted to repeatedly stop just short of a better reward. Offer reduced motion and optional sound and vibration.

Weapons use rarity colors plus explicit labels and distinctive borders. New weapons include a short attack preview. Duplicate reveals are shorter and show the exact mastery increase. Keep the primary action in the same position across rewards.

### Initial loot economy

Every completed campaign mission awards one Victory Chest, with the first-clear tutorial exception in section 16. A first-time chapter boss also awards its signature weapon directly and unlocks that weapon in the relevant region's pool. Failed hunts award modest capped XP from completed encounters, with no chest.

Starting chest rarity weights are Common 55%, Rare 30%, Epic 12%, Legendary 3%. These total 100%. Disclose item-level odds from the actual eligible pool, including region and guarantee state. Normal rarity selection precedes uniform selection among eligible items in that tier. Every regional tier must contain an eligible weapon so its denominator is never zero. Exclude already-owned skins and skins for locked heroes before computing item odds. Duplicate weapons remain eligible. Keep pools curated and modest. A chapter snapshot stores the eligible pool when its chest is awarded, so opening it later cannot silently change its advertised contents. Recompute ownership-based skin exclusions at opening and show the resulting current odds before the player commits.

After nine consecutive openings without an Epic-or-higher reward, the tenth is guaranteed Epic-or-higher. For that guaranteed draw, use Epic 80% and Legendary 20%. Any Epic or Legendary resets the counter. Display it as progress toward ten. The increased guaranteed odds must be reflected in the odds screen.

Duplicates give a fixed mastery-point value based on rarity. Maxed items convert into collection tokens with a visible fixed exchange rate. Tokens buy a selected discovered-region weapon or skin from a permanent catalog. This gives steady progress toward a specific reward. Balance prices through simulation before launch.

Chests are earned through gameplay in this plan. Avoid purchasing power rolls, cash-out, loss-chasing prompts, or expiring progress. Use optional cosmetic sales only if monetization is later introduced.

## 8. Large campaign

Chapter-one mission names are Training Yard, Gatehouse, Ash Steps, Banner Walk, Broken Bridge, Tower Ascent, Bell Court, and Bell Tyrant. Chapter 2 mastery requires all 24 stars in its eight missions.

The full campaign target is 10 chapters with 8 missions each, for 80 missions and 10 major bosses. Build the first chapter before committing production to all 80. Each chapter uses five standard missions, two challenge missions, and one boss mission. Standard missions contain two short encounters. Boss missions are one longer encounter with two or three phases.

| Chapter | Region | Major boss | Main new demand |
| --- | --- | --- | --- |
| 1 | Crooked Ward | Bell Tyrant | Learn armor breaks and clearly announced heavy swings |
| 2 | Thorn Market | Duchess of Briars | Choose when to clear marked thorn cells before their deadline |
| 3 | Saltgrave Docks | Anchorjaw | React to slow and fast single guard rhythms |
| 4 | Lantern Marsh | The Lantern Eater | Plan around two clearly marked cells reserved for the next tray |
| 5 | Cinder Foundry | Furnace King | Alternate shielded and exposed turns |
| 6 | Glass Peaks | Mirror Knight | Read two-hit attacks and separate guard inputs |
| 7 | Hollow Menagerie | Crownmaw | Save ability use for a telegraphed status attack |
| 8 | Storm Belfry | The Thunder Choir | Handle alternating enemy rhythms across phases |
| 9 | Pale Court | Queen of Knives | Recognize announced stance switches favoring different setups |
| 10 | The Broken Crown | The Dread Regent | Combine previously taught rules in three distinct phases |

Reserved cells are empty locations temporarily unavailable for one tray. Apply them before dealing, cap at two, and validate a legal tray under the restriction. Thorn markers are overlays on occupied tiles; failing their clear deadline adds announced damage and removes the marker. Avoid permanent board pollution.

Boss phase changes occur at 60% and, where applicable, 25% HP. Crossed thresholds queue the next phase after the current turn. A large hit may skip an intermediate phase. Never erase earned damage to force a cinematic. Defeated bosses award the full reward regardless of phase skipping.

After a chapter, unlock its replay challenges with specific goals such as two Perfect guards, a three-line clear, or victory using a different family. Challenges award cosmetic progress and mastery. An optional endless tower can follow the campaign's successful prototype. Avoid building it before the central loop is proven.

## 9. Session rhythm and progression

Teach placing and clearing first, introduce strike timing second, and defense third. The first small fight awards guaranteed Twin Fangs within roughly three minutes, through the labeled tutorial chest in section 16. Use authored opening trays with known solutions. The next fight demonstrates the new weapon's ability.

Separate immediate satisfaction from longer goals. Each turn offers a tactical setup and impact. Each mission offers a chest and an equipment decision. Each chapter offers a hero, signature weapon, new region, and boss trophy. Show one selected collection goal on the map.

Apply weapon levels and mastery outside combat. Equip & Play equips the reward and opens the next mission preview; it never starts an unwanted encounter. Keep Current preserves the existing loadout and returns to the map. Losses retain owned gear, hero unlocks, and previously committed rewards.

Three-star mission ratings use completion, a visible HP threshold, and a stage-specific skill objective. All three conditions are disclosed before entry. Campaign progression requires completion only.

## 10. Functional requirements

- Persist campaign completion, loadout, owned items, skins, mastery, chest inventory, RNG outcomes, guarantee counter, and pending reward claims.
- Allocate a unique reward transaction ID to each mission completion. Repeated taps and retries must claim once.
- Resolve chest consumption, outcome, duplicate conversion, and guarantee counter atomically. Reopening a pending result resumes its reveal.
- Save the combat phase, board, remaining pieces, HP, intent, charges, and deterministic encounter seed after every committed action.
- If interrupted during timing before a tap, pause the monotonic phase clock and resume from the exact frozen position after a short countdown. If a tap already committed, retain its result and resume resolution. Never replay a committed timing attempt or change the target window or loot seed.
- Pause automatically on backgrounding. Use monotonic timestamps and compensate for measured input latency. Offer calibration and separate control of flash, shake, audio, and haptics.
- Timing Assist widens windows without reducing campaign loot. Any future competitive leaderboard must identify assist settings and use comparable rules.
- Target 60 fps on representative midrange phones. Gameplay must remain consistent at 30 fps. Pool combat effects and limit simultaneous particles.
- In a networked release, make progression and reward transactions authoritative on a service. Offline prototype saves may be local, with the same transaction semantics.

## 11. Implementation order

### Phase A — Prove one fight

Build grid placement, clear scoring, solvable tray generation, action ordering, timing controls, and one boss. Use simple art. Verify that thoughtful puzzle decisions matter more than repetitive tapping. Test touch cancellation, no-clear trays, and mid-tray jams.

### Phase B — Prove replay variety

Add Garrick and Bast, greatsword and twin blades, two regular enemies, and Bell Tyrant phases. Test whether switching equipment changes placement choices and whether players understand why they took damage.

### Phase C — Prove rewards

Add saved chests, one complete reveal animation, six weapons, duplicate mastery, a visible guarantee counter, and Equip & Play. Simulate the reward distribution and recovery from interrupted openings.

### Phase D — Build chapter one

Create the eight missions, first hero unlock, map, start menu, skins preview, tutorial, polished mascot animation, and mobile performance pass. Revisit pacing before commissioning the other regions.

### Phase E — Expand campaign

Add regions in pairs, each introducing a mechanic already supported by the combat framework. Create reusable enemy rigs, shared UI, and weapon-family animation sets. Budget boss art and testing separately.

## 12. Revision findings and resolved conflicts

| Potential problem | Revised decision | Verification needed |
| --- | --- | --- |
| Timing prompts interrupt every block | Resolve one strike event after the full tray | Observe flow during long sessions |
| A missed tap wastes good puzzle play | Normal damage always resolves; timing adds up to 25% | Compare player outcomes by puzzle and timing skill |
| Crit RNG obscures player skill | Perfect taps determine critical bonuses | Verify all damage previews and labels |
| A new boss phase changes an announced attack | Preserve current intent and switch next turn | Test threshold hits and lethal damage |
| Generation traps players randomly | Validate a complete tray sequence before dealing | Property-test thousands of reachable boards |
| Recovery can be farmed for attacks | Breakout and removals grant no clear benefits | Exercise every trigger interaction |
| Crafted gear conflicts with simpler loot loop | Remove crafting, materials, and forge menus | Audit navigation and rewards |
| Reels reroll after closing the app | Persist outcome before animation | Test interruption at every opening phase |
| Duplicate loot feels stagnant | Fixed mastery and token progress | Simulate time to desired item |
| Hero RNG blocks important abilities | Campaign guarantees hero unlocks | Check every campaign gate |
| Heroes require unique animations for every weapon | Shared family animations and compatible rigs | Prototype Garrick and Bast with two families |
| Huge campaign hides weak fundamentals | Finish chapter one before full expansion | Require playable acceptance review |

### Acceptance scenarios

1. A tray with zero clears deals zero direct attack damage, skips strike timing, and still resolves the announced enemy response.
2. A crossing clear counts as two lines and three strike units, with the shared tile removed once.
3. A lethal player attack ends combat before guard input. A boss phase threshold does not heal or negate overflow damage.
4. A two-pulse attack consumes the turn's flat guard once and evaluates each timing input independently.
5. A chest opened, skipped, backgrounded, or resumed produces the same item and changes its guarantee counter exactly once.
6. A tenth draw after nine low-tier rewards is Epic-or-higher, and the odds display reflects the guarantee.
7. A skin changes visuals without modifying windows, hit timing, damage, or board readability.
8. A boss hazard is applied before tray generation and cannot create an unavoidable unsolvable initial tray.

### What remains to prove

This revision is a design consistency review. It does not establish that the game is addictive or balanced. Test with players who have not read the rules. Measure whether they understand the next action, retry voluntarily, change puzzle strategy with different weapons, and enjoy the game after the first chest reveal. Track timing accuracy, board jams, mission duration, deaths, and reward skipping. Repeated requests to skip combat or long pauses caused by unclear UI should trigger redesign before content expansion.

## 13. Final visual specification and references

The latest lean helmeted Garrick reference establishes the character. Four new menu sheets cover startup and Home, campaign and equipment, combat and pause, and chest rewards. These are still concept images. Implement their components as real UI, with responsive layout and exact grid rules. See sections 14–19 for production measurements and behavior. Generated lettering, incidental counts, and inconsistent props are subordinate to this brief.

Keep Garrick's closed helmet, slim visor, teal plume, moderate fitted shoulder plates, purple tabard, and teal cape. The default weapon is Gatekeeper. The glowing split sword in earlier hero portraits is a collectible Riftbreaker preview, not starting inventory. Update held weapons to match equipment in every menu and battle.

### Color and typography tokens

| Token | Starting value | Use |
| --- | --- | --- |
| Deep background | #262337 | Board surround and deep shadows |
| Plum panel | #4A3B59 | Cards and modal surfaces |
| Lavender scenery | #9D85C4 | Distant castle and atmosphere |
| Teal action | #239F9A | Primary interaction, cape accents |
| Honey gold | #D9AC5C | Selected outlines and reward accents |
| Ivory text | #FFF3D9 | Main readable text |
| Steel | #A9B4C6 | Armor and neutral equipment |
| Tile teal | #3EC8BB | Puzzle pieces |
| Tile coral | #EF8479 | Puzzle pieces |
| Tile amber | #F1B84F | Puzzle pieces |
| Tile violet | #A67AE2 | Puzzle pieces |

Treat these as initial tokens and verify text contrast in the implemented app. Use a display serif only for the title and major screen headings. Use Barlow Semi Condensed or a similarly readable licensed sans for controls and numbers. Body labels begin at 16 logical pixels and compact secondary labels at 14. Main buttons are at least 48 pixels tall. Use one visual style for selected, disabled, pressed, and focus states.

## 14. Actual menu flow

Design in a 390×844 portrait reference viewport. Respect platform safe areas and validate 360×740 and 430×932. Layout must adapt to available height. On shorter phones, shrink the arena before shrinking the puzzle board. Keep the board square and avoid scrolling the combat screen.

| Screen | Content and primary action | State and navigation |
| --- | --- | --- |
| Startup | Logo, animated castle arrival, real loading state | Skip finishes the animation; input waits only for actual required loading |
| Title | Garrick, logo, Continue, settings icon | Continue opens Home; resume access is immediate once assets load |
| Home | Equipped hero and weapon, next mission card, Play, chest count if nonzero | Bottom tabs Home, Campaign, Heroes, Collection |
| Campaign | Eight nodes for current chapter, progress, selected mission drawer | Drawer lists objective, enemies, featured loot, Start; back preserves scroll position |
| Heroes | Hero carousel, one ability explanation, Equip | Skins tab shows owned and locked appearances with exact unlock condition |
| Collection | Weapon cards, family filter, rarity, selected detail | Preview opens a short demo; Equip changes loadout and returns to previous screen |
| Mission preview | Region, objective, hero and weapon, featured reward | Start loads the encounter; controls show the correct saved equipment |
| Combat placement | Enemy intent, HP, banked attack and guard, board, tray, ability | No persistent global navigation while fighting |
| Strike or Guard | Large timing target, one input button, clear cue | Board is dimmed and inert; timing phases are visually distinct |
| Pause | Resume, Settings, Save & Exit | Freezes all combat clocks; Save & Exit resumes the exact encounter later |
| Victory | Mission result, chest, any first-clear bonus | Open or Later; Later banks the earned chest and returns Home |
| Chest reveal | Short reel, resulting item, odds access, Skip | Selected result is already saved; Skip reveals the same result |
| Item result | Large item, rarity, ability, held-item preview | Try Weapon and Equip & Play; secondary Keep Current |
| Defeat | Short reason, Retry, Change Loadout | Retry restarts the encounter with its original seed; no duplicate partial rewards |
| Settings | Audio, haptics, motion, timing assist, calibration | Back returns to originating screen and retains pending reward state |

Give Collection and Heroes an unmistakable selected border and checkmark. Locked content shows a concrete goal. Empty chest inventory shows the next mission that earns a chest. New-item markers clear when the relevant card is viewed. Avoid repeated tutorial prompts after a saved completion flag.

### Startup animation

Build this as layered sprites and code-driven transforms. The concept is a keyframe reference, not a finished video.

- 0–0.3 seconds — fade in the castle vista and UI frame.
- 0.3–0.8 seconds — Garrick steps onto the foreground stone; cape trails behind.
- 0.8–1.3 seconds — sword touches the stone, a restrained violet glint runs along its edge, logo settles into place.
- 1.3–1.8 seconds — Continue fades in and becomes active when required assets are loaded.
- Idle — five-second breathing and cape loop, gentle distant cloud parallax, occasional single steel glint.

Returning launches allow Skip immediately. Reduced Motion displays the final composed title scene. Play short optional audio only after a user gesture if the platform requires it. Never show a fake progress bar. Load optional region artwork in the background after the title is ready.

## 15. Block style and interaction polish

Use one compact atlas or procedural renderer for tiles. Each tile has a flat colored face, a thin dark outline, a narrow top highlight, a two-pixel darker bottom lip, and a corner radius around 15% of cell width. Empty sockets are visibly darker. Keep color cosmetic. Matching colors are never required to clear a line.

At 390 pixels wide, target a board around 342 pixels across. Use eight equal cells with consistent small gaps. Tray slots have generous invisible touch areas. Pieces may be visually scaled down in the tray, then become exact cell size when picked up. Lift dragged pieces about one cell above the finger and retain the grab offset so large shapes can be aimed precisely.

### Placement sequence

1. Touch a tray piece. Lift it over 80 ms and give one light haptic if enabled.
2. Move it. Snap the preview to valid cell anchors; show a cyan outline for valid placement and a muted red outline for invalid placement. Preserve an unobstructed cell preview above the finger.
3. While hovering, outline projected cleared rows and columns and show the precise pending strike and guard increment. Optional symbol markings support color differentiation.
4. Release in a valid position. Commit once, settle over 80–100 ms, then clear completed lines in 160–200 ms with a restrained sweep.
5. Send a small cluster of light toward the attack counter. Resolve the next input when the board state is committed, while nonblocking effects finish.
6. After the final piece, use a 250–350 ms cue before timing starts. Require a new pointer-down event.

Pieces remain in their offered orientation during selection, dragging, and placement. No automatic placement, grid reshuffling, or falling tiles. A second touch cannot move another piece during a drag. Pointer cancellation restores the piece without consuming it. Avoid an undo after a committed clear because it would complicate revealed information and damage banking. Before release, reposition freely.

### Timing refinements

Use the outer green zone for Good and a narrower marked ivory center for Perfect. Show labels and ticks so color is not the only cue. Retain the section 4 windows and multipliers. Defense uses its own shield icon and Guard label. HP damage is clamped to zero before multipliers. A zero-damage enemy action can skip defense timing unless a status explicitly depends on defense success.

Natural clear events carry their source placement index. Compute family perks only from these events. Ability removals, Breakout, visual effects, and previously banked damage cannot fire extra clear triggers. Greatsword break bonuses affect only strike units from their qualifying placement. The hammer charge (at most one) is consumed on the next natural clear, at most once per tray. Bow bonuses require at least one natural clear in the tray.

Tutorial encounter starts with 14 authored occupied cells and a known first clear. Later encounters start with deterministic sparse layouts in a 12–18 cell range and solvable offers. Empty starts may be used in optional puzzle challenges, but must not force several unavoidable enemy attacks before the first clear. Carry HP between the two regular encounters in a mission, then restore HP at mission start. Refill HP for practice mode independently.

## 16. Opening rewards players can understand and pursue

These are proposed rewards informed by research, with their desirability to be tested. The opening goal is to make the player want to use what they earn and recognize the next attainable prize. Each reward needs a distinct silhouette, a visible action or appearance change, and a clear acquisition route.

### First chapter reward ladder

| Milestone | Reward | Why it is relevant at that point |
| --- | --- | --- |
| Start | Gatekeeper, Common greatsword | A solid clean steel blade teaches baseline attacks without visual overload |
| First clear of 1–1, Training Yard | Guaranteed Twin Fangs from the tutorial chest | Two contrasting hooked daggers visibly change the hero pose and reward consecutive clears |
| Mission 1–2, Gatehouse | Normal Victory Chest and a short optional Twin Fangs practice | The next puzzle offers a comprehensible chance to use the new family perk |
| First clear of 1–3 | Cindermaul as a fixed additional unlock, plus normal chest | A huge ember-headed hammer gives an alternative setup-and-release play style |
| First clear of 1–4 | Blackguard skin as a fixed additional unlock | Charcoal armor and purple plume create a visible change to the character already owned |
| Missions 1–5 through 1–7 | Normal chests, clear chapter-progress preview | Show Bellbreaker's shape and the boss condition on the map |
| First clear of 1–8 | Bellbreaker, Bast, boss trophy, and normal chest | Boss weapon echoes the defeated enemy; Bast adds a deliberate defensive choice |
| Chapter 2 mastery | Kingsguard skin | Ivory armor and blue cape give a longer skill-based cosmetic goal |

The first-clear tutorial chest replaces that run's normal chest. Label it as a guaranteed new weapon and use a direct chest-to-item reveal, without a simulated random selection. It neither advances nor resets the normal-chest guarantee counter. Replays use normal chests. Fixed additional unlocks and boss gifts also leave the normal counter untouched. Every normal chest uses the disclosed section 7 odds.

### Initial weapon pool

| Weapon | Tier / family | Visual promise | Functional identity |
| --- | --- | --- | --- |
| Gatekeeper | Common / greatsword | Straight steel blade, leather grip, brass guard | Standard greatsword family perk |
| Twin Fangs | Rare / twin blades | Unequal copper-hooked daggers with teal grips | Standard consecutive-clear family perk |
| Cindermaul | Rare / hammer | Dark iron square head, orange furnace slit | Standard one-charge hammer family perk |
| Riftbreaker | Epic / greatsword | Split violet blade, compact angular gold guard | Qualifying multi-line placement has 3× baseline break contribution instead of the family's 2× |
| Bellbreaker | Epic / greatsword | Broad bronze blade and bell guard | Standard family perk; armor-breaking attack gains one strike unit once per turn, after break is determined |
| Dawnspike | Legendary / spear | Long bright steel spear, sunburst guard, short cream ribbon | Standard row-and-column family perk; a Perfect strike restores 2 HP, once per turn, capped at maximum HP |

Bellbreaker's extra damage unit does not add armor break or re-trigger itself. Legendary visual drama includes a distinctive silhouette and short flourish, with modest numerical power. The first regional normal pool always has Gatekeeper, Twin Fangs, Cindermaul, Riftbreaker, and Dawnspike. Bellbreaker enters after its boss unlock. This maintains at least one weapon in every tier.

Add two chest-exclusive Garrick cosmetics to the first regional pool. Wayfarer is Rare, with a sand-colored tabard and a weathered teal cape. Duskguard is Epic, with dark silver armor, a violet plume, and a thin crescent helmet crest. They preserve the closed visor and lean silhouette. Their token prices are 30 and 60 respectively. Keep Blackguard and Kingsguard tied to their specified milestones. Include eligible skins alongside weapons in the uniform within-tier draw, and update displayed per-item odds when a skin becomes owned.

Show one selected pursuit in Collection, with its source and Try Weapon demo. Discovery previews can reveal an item's look and behavior without granting ownership. Locked hero skins are excluded from chest eligibility. Owned skins are excluded; when a tier contains no eligible skin, weapons keep the tier valid. Named skins cannot drop twice.

### Duplicate and mastery tuning

For the initial prototype, a duplicate weapon gives mastery points to that weapon at Common 1, Rare 2, Epic 4, Legendary 8. A mastered weapon converts the same amount into collection tokens. Mastery thresholds are 5, 15, and 30 cumulative points, giving attack multipliers 1.03, 1.06, and 1.10 at the three levels. Levels are automatic, with no extra upgrade currency or payment. Round attack damage only at final resolution.

Start catalog prices at 20 tokens for Common weapons, 30 Rare, 60 Epic, and 120 Legendary; only items from unlocked regions are purchasable. Cosmetic catalog entries have explicit fixed prices. These are simulation inputs, not validated economy targets. Simulate first desired item, duplicate burden, and progress for unlucky accounts before finalizing prices. The first chapter's guaranteed discoveries provide progress independently of those rates.

### Research and design implications

**Meaningful onboarding rewards.** Celia Hodent's onboarding discussion describes the value of rewards players already understand how to use. Application to Ironvale is to teach consecutive clears, reveal Twin Fangs, then present a stage where that ability is useful. The exact item and timing are our design decisions. [Celia Hodent, The Gamer's Brain Part 2](https://celiahodent.com/gamers-brain-ux-onboarding/)

**A reward should lead to another worthwhile goal.** Hodent's engagement discussion connects rewards to goals and explains how a reward can enable the next pursuit. Application is the Equip & Play handoff, a visible next boss weapon, and a short usable weapon preview. This supports the design direction, not a claim that a specific chest animation is optimal. [Celia Hodent, The Gamer's Brain Part 3](https://celiahodent.com/gamers-brain-part-3-ux-engagement-immersion-retention-gdc17-talk/)

**Skill and choice matter.** Ryan, Rigby, and Przybylski's four-study paper links perceived competence and autonomy with enjoyment and preference for future play. Ironvale applies this through readable timing feedback and weapon families with different puzzle incentives. The study does not test this game or prove its retention. [The Motivational Pull of Video Games, 2006](https://www.rochester.edu/warner/lida/wp-content/uploads/2022/11/02bfe513dd59366750000000.pdf)

**Usable cosmetic rewards.** Supercell's published Starr Drops skin list states that eligible skins are for unlocked Brawlers and exclude already-owned skins. Ironvale adopts a similarly explicit eligibility rule so a cosmetic can be equipped when earned. This is an example of a shipped rule, not evidence of a causal retention effect. [Supercell, Starr Drops Skin List](https://support.supercell.com/brawl-stars/en/articles/starr-drops-skins-list.html)

Sources checked December 9, 2026. Reward pacing and visual preferences still require direct player testing. Research cannot guarantee that everyone will want the same weapon or that any loop will be addictive.

## 17. Art generation and asset production

Art generation is a major production workstream. The concept sheets establish visual targets, while production needs separate usable assets with consistent sizes, viewpoints, transparent edges, and pivots. Keep UI text, numbers, grids, and buttons implemented as real interface components.

### Initial asset manifest

| Group | Required first-chapter assets | Production notes |
| --- | --- | --- |
| Branding | Ironvale logo, loading emblem, app icon | Garrick helmet and crown language; verify small-size readability |
| Garrick | Helmeted idle, ready, attack, guard, hurt, victory poses; Vanguard and Blackguard appearances | Separate weapon layer and stable hand attachment points |
| Other heroes | Bast first, then campaign roster | Match line weight and rendering; preserve distinct silhouettes |
| Weapons | Six initial weapons, held views, inventory icons, reward renders | Identity must match between icon, hand, and reveal |
| Enemies | Two chapter-one regular enemies and Bell Tyrant with phase variants | Keep dangerous telegraphs visually clear |
| Environments | Title vista, Home overlook, Crooked Ward map, two battle backgrounds | Layer foreground, actors, scenery, and clouds for parallax |
| Loot | Closed/open Victory Chest, trophy, rarity frames | Crowned sword latch, consistent chest silhouette |
| UI / effects | Tile set, buttons, icons, hit arc, guard spark, armor break, line clear | Reusable atlas and code-driven motion |

Start with Garrick, Gatekeeper, Twin Fangs, one enemy, and the first background. Inspect these together in a real screen before producing the full batch. Generate assets in small consistent batches using the approved reference. Preserve generation prompts and references in an asset manifest. Review helmet geometry, hands, blade shape, shading direction, alpha fringes, readability at actual display size, and unwanted text.

Build animation from layered sprites, bone rigs, or coherent frame sets. Generated stills need real motion implementation. Core timing indicators and attack resolution must be driven by the game clock. Reward and startup effects should have reduced-motion alternatives. Avoid a large uncompressed animation video for every menu.

Each first-chapter weapon needs an equip pose, at least one attack silhouette, and a reward render. Reuse weapon-family motion where suitable. Preview generated artwork in-engine, revise the worst mismatches, and then generate the next group.

## 18. Acceptance and desirability checks

Before expanding content, run the first chapter on representative phone viewports. Verify that players can drag pieces accurately, interpret attack previews, understand when to tap, and distinguish Good from Perfect. Record sessions and inspect failures with consent.

Test reward desirability with approximately 5–8 target players as an initial qualitative study. Show weapon silhouettes without rarity labels first, ask which they want and why, then show the abilities and ask again. Watch whether they equip or try Twin Fangs after earning it. Ask what they want to earn next. Treat recurring confusion or preference patterns as a reason to revise; this sample cannot establish population retention.

Compare the 3.2-second reel against a shorter direct reveal in later playtests. Measure skipping, clarity of the resulting item, and voluntary next-mission starts. Choose animation length based on observed enjoyment and friction. Do not optimize session duration in isolation.

Technical checks include transaction idempotency, counter boundaries, skin eligibility, damage rounding, timing at 30/60 fps, safe-area layout, interrupted drags, resumed timing phases, and restored pending rewards. Include migration coverage for saved games created before changes to item IDs or starting inventory.

## 19. Final revision record

- Split startup, title, and Home so loading, branding, and navigation each have a clear role.
- Defined block colors as cosmetic, with exact placement and pointer-cancel behavior.
- Added authored sparse starting boards to prevent early unavoidable zero-clear damage.
- Corrected the bow bonus to require a natural clear and specified perk trigger sources.
- Preserved timing progress through pauses instead of replaying an unfinished prompt.
- Defined the tutorial chest exception separately from random chests and their guarantee counter.
- Resolved the starting sword discrepancy by assigning Gatekeeper as initial gear and Riftbreaker as a collectible.
- Specified skin eligibility, duplicate conversion, mastery limits, and a valid item pool in every tier.
- Made actual art assets and animation production an explicit workstream for Claude.
- Preserved the full 80-mission target, with chapter one as the quality checkpoint before expansion.

This version is the authoritative brief for the accompanying Claude build prompt. The prompt defines execution and delegation. The brief defines game rules, content, rewards, and visual behavior. When a concept image differs, implement this text and correct the visual detail.

### Concept review notes

The startup and Home sheet shows an equipped collectible sword as a progressed-save example. Fresh saves use Gatekeeper. The corrected combat sheet replaces the first draft and shows eight board rows. Its timing-zone proportions are illustrative; implement the numerical windows in section 4. The corrected loot sheet represents an ordinary random chest, while the first guaranteed tutorial reward uses the direct reveal defined in section 16. Use one pointer above the reel. UI text and exact colors must be rendered from live state and tokens. The menu illustrations remain static concept art; Claude must implement the specified animations.

### Revision validation performed

Checked the brief and build prompt for matching character, title, campaign size, input sequence, and reward exceptions. A seeded Python simulation of 20,000 independent accounts tested only the first Epic-or-higher arrival from normal chests under the stated rarity and guarantee rules. Every simulated account received one by opening ten; the mean first arrival was 5.34 openings. This verifies the narrow rarity model and its boundary behavior. It does not test item preference, the full mastery economy, the implemented game, or player retention. Damage examples and rarity-weight totals were also checked.

### Version 2.1 revision

Piece orientation is fixed for all heroes, weapons, skins, and modes. Garrick uses Brace in the placement phase. The latest combat concept sheet supersedes earlier ability-button artwork and shows Brace with a shield icon. The offer validator checks only offered orientations. Test that tapping, keyboard input, touch gestures, and hero abilities preserve each piece's offered shape. Existing prototype saves retain the stored coordinates of already-offered pieces and migrate Garrick's ability to Brace without changing placements or replaying a turn.
