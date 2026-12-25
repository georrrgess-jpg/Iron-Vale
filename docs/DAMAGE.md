# How damage works in Ironvale

Part 1 is the player-facing rules, in the words the game uses. Part 2 is the developer detail: the exact formula, where each
number lives, the audit findings and what changed. The in-game version is the **Damage guide** (Pause menu and Journal, Guide tab)
and the **How your damage is built** sheet (tap the Attack or Guard counter while placing). All of that text comes from
`src/core/damage_explain.ts`, which reads the same functions combat resolves with.

---

## Part 1: for players

**You strike once per tray, after the third piece. You block once per turn, when the foe attacks.**

1. **Clear lines to bank Attack.** 1 line = 1 Attack, 2 lines with one piece = 3, 3 lines = 5, 4 lines = 8. A tray with no clear banks nothing and deals no damage.
2. **Every Attack hits for your weapon's ATK.** A weapon with ATK 10 and 4 banked Attack deals 40. Mastery makes that hit up to +10% bigger.
3. **Time your strike.** Tap while the cursor is in the bright bands. Good is x1.10, Perfect is x1.25. A miss still deals full base damage: timing is a bonus, never a penalty.
4. **Armor and shields.** Armor cuts your damage by 20% until its bar is empty. Each Attack you bank breaks 1 armor point (a greatsword breaks twice as many on a multi-line clear). A strike that breaks the armor hits at full strength, and breaking it can cancel a heavy swing. On a shielded turn all your damage is halved, so save big clears for the exposed turn.
5. **Guard the hit.** Each line you clear adds 3 Guard (max 9 per turn). Guard is taken off the foe's attack once; your timing then cuts what is left (Good -25%, Perfect -50%). If Guard covers the whole attack there is nothing to time.
6. **Small bonuses.** Finish a tray with a clear 4 trays in a row for +1 Attack. Brace and Shell add Guard above the cap. Every weapon family adds its own perk.

7. **Board specials (campaign, from 1-3).** A **Gem** on the board adds +1 Attack when you clear a line through it; a **Heart** (when you are below 75% HP, from chapter 3) heals 6 HP instead. Clear with all three pieces of one tray for a **Combo** (+1 Attack on the third). Empty the whole board for a **Board clear** (+3 Attack).
8. **Foe moves.** **Barrier N** takes N off your next strike, unless that strike breaks the armor (then it shatters). **Stones** drop grey blocks that need two clears (the first cracks them). **Hex** seals your fullest row for one tray. **Mend** heals the foe on its turn (interrupt it by breaking armor if it is marked interruptible). **Windup** deals nothing now and a heavy hit next turn. Some foes **Enrage** at half HP: their moves hit 25% harder from then on.

9. **Elements (campaign from 1-3, league, Belfry, challenges).** Every tile you clear charges its colour: cyan Frost, red Ember, orange Storm, blue Ward. 12 tiles fill a meter, and a full meter **surges** with your strike. Ember burns the foe for 3 turns, Frost makes its next hit 30% softer, Storm adds 2 Attack, Ward adds 5 Guard and heals 4. The badge by the foe shows its **weakness**: that surge is 50% stronger.
10. **Reactions.** Two different surges in one turn react. Frost and Ember **Shatter** (breaks 4 armor, or +2 Attack), Ember and Storm **Wildfire** (Burn hits twice as hard), Frost and Storm **Freeze** (the foe loses its next move), Ward and anything **Bulwark** (+5 Guard, heals 4 more).
11. **Ultimate (campaign from 1-4).** Lines and Perfects fill your hero's meter, and it stays between the fights of a mission. Fire it any time while you place pieces; it never costs the turn.

**Biggest lever:** clear 2 or more lines with one piece (3 Attack instead of 2), then land Perfect.

---

## Part 2: for developers

### The formulas (single code path)

All Strike math is `strikeCalc()` in `src/core/combat.ts`; `previewStrike`, `resolveStrike` and `explainStrike` all call it, so a preview, the dealt damage and the explanation cannot differ (`tests/damage_explain.test.ts` proves it over random states, weapons, heroes, masteries and grades).

```
Attack units   = sum of line units for every placement that cleared
                 (LINE_UNITS 0/1/3/5/8, 5+ lines: 8 + 3 per extra; board.ts)
               + perks (weapon family perks, the streak, the Oathblade bank; logged in bank.perkLog)
               + mastery opening units (turn 1)
               + 1 Deathknell bonus when the strike breaks armor
base           = weapon ATK (balance.ts WEAPON_ATTACK / content/items.ts) x mastery multiplier (1 / 1.03 / 1.06 / 1.10)
               + board specials (campaign encounters with `combo` / `gems`): Gem +1 (GEM_UNITS), Combo x3 +1 (COMBO_UNITS),
                 Board clear +3 (BOARD_CLEAR_UNITS); all logged as perks, so the sheet itemises them
before         = base x units x STRIKE_MULT[grade] x armorFactor x shieldFactor x boonFactor (climb boons)
absorbed       = barrier > 0 and this strike does not break armor ? min(before, barrier) : 0      (intent.barrier)
Strike damage  = round( before - absorbed )
STRIKE_MULT    = miss 1.00, good 1.10, perfect 1.25         (timing.ts)
armorFactor    = 0.8 while armor stands and this strike does not break it, else 1   (ARMOR_HP_FACTOR)
shieldFactor   = 0.5 on a shielded turn                                           (SHIELDED_FACTOR)
Armor break    = one point per Attack unit (greatsword x2, Ruin x3 on 2+ lines; lance edge +2); armor persists across turns
```

Rounding happens once, at the end. `units > 0` is required to strike at all; with `units > 0` the smallest possible hit is 1 unit x ATK 6 x 0.8 x 0.5 = 2.4, so rounding never produces 0.

Barrier is subtracted after every multiplier and before rounding, so it is the "Barrier" row in the sheet (op `add`, value
minus the absorbed amount) and the preview still equals the dealt damage. Enrage (`EnemyDef.enrage`, at 50% HP) scales the
foe's intent damage by `mult` (1.25) from the next intent on; the Next chip shows the scaled number. Hearts heal
`HEART_HEAL` (6) HP, capped at max HP. Stones (`state.stones`) are occupied cells that crack on the first clear through
them and clear on the second; the dealer's solver (`findSequence(..., sticky)`) models them exactly, so trays stay solvable.

Incoming damage is `incomingCalc()`:

```
guard (flat)   = min(9, 3 x lines cleared this tray, halved while Weakened) + Brace 6 / Shell 8 + Keystone bonus 3
remaining      = max(0, attack - guard)               (subtracted ONCE from the whole budget)
per pulse      = remaining / hits
taken          = round( sum over pulses of per pulse x (1 - GUARD_REDUCTION[grade]) )     good 0.25, perfect 0.5
Ward (Brann)   = x 0.75 on the whole attack when the intent has no status to cancel
Covered        = guard >= attack: no prompt, no grades recorded, nothing taken
```

### Elements and ultimates

Rules and numbers: `src/core/elements.ts`, `src/core/ultimates.ts`; applied in `combat.ts`. Opt in per encounter (`EncounterDef.elements` / `ult`),
so tutorials, trials, practice and fights saved before the update keep their old numbers.

- `place()` charges meters from the cleared tiles (`charge` event). A full one is added to `bank.surges` at once: Storm units go through `perkLog`
  and Ward guard into `bank.surgeGuard` (above the cap), so previews and sheets are already right. Burn, Chill and heals land in `resolveStrike`.
- Chill lowers `enemy.intent.damage` itself and keeps the old number in `enemy.chilledFrom`. Burn ticks in `endTurn`, ignores armor and can win the fight.
- `useUltimate()` works in `placement` and `jam`. Its damage ignores armor and shields. Nyx's multiplier is `strikeCalc().ultFactor`,
  Kite's sure Perfects are read through `strikeCalc().grade`, Bast's `reflect` makes `attackCovered()` true (no guard prompt).
- Boss phases can carry an arena rule (`arena`: boost, resist, weak, drain). Foe answers: `intent.siphon`, `intent.cleanse`.
- Runes, boons and weapon affinity only use `CombatMods` (`elementGain`, `surgePower`, `startCharge`, `ultGain`, `ultStart`, `ultPower`).
- Tests: `tests/elements.test.ts`.

### The explanation API (`src/core/damage_explain.ts`)

- `explainStrike(state, weapon, hero, grade = 'miss', { attackMultiplier })` and `explainGuard(state, hero, grades = [], { covered })` return a `Breakdown`: ordered `rows: { key, label, value, op: 'base'|'add'|'mult'|'cap'|'armor', note, after }[]`, the rounded `total`, `byGrade` totals, a `tip`, and armor / guard details.
- `damageParts(breakdown): DamageParts` is what the damage-number popups consume: `{ total, grade, parts: [{ label, text, tone: 'base'|'bonus'|'penalty'|'armor'|'perfect' }] }`.
- `DAMAGE_TERMS`, `guideCards()`, `COACH`, `damageDefeatTip()` and `bestStrikeLine()` are the shared strings; UI never hard-codes a number the rules own.

### Audit: what was wrong or unclear

See the table at the end of this file for the numbers. Findings, in order of importance:

1. **Campaign difficulty collapsed from chapter 5 on.** Regular fights cost the player 40-60 HP each from chapter 5 and the elites about 70, while standard missions chain two fights with no recovery, so standard missions in chapters 7-10 and every challenge mission from chapter 5 were close to unwinnable for the planned bot (chapter 10 standard: 0%) while the bosses of the same chapters were at 50-70%.
2. **Boss time-to-kill was 15-16 turns** (target 8-14) and bosses were won on the last HP (average 5-18% HP left).
3. **Weapon families were not level.** With a planned bot against chapter 4 and 9 foes, bows killed 25-30% faster than every other family (their "+1 Attack with 32+ empty cells" perk fires on almost every tray, and raising the threshold to 36, 40 or 46 barely moved it), while greatsword was about 10% slower than the rest because its perk only pays against armor. Twin, hammer and spear sat within 5% of each other.
4. **Strike timing was nearly irrelevant, guard timing decisive.** Perfect-heavy over Good-heavy play was worth +5% damage but cut damage taken by 13%. This is by design (guard is where timing matters), now stated in the guide.
5. **Invisible modifiers:** armor x0.8, shield x0.5, mastery x1.03-1.10, streak +1, Oathblade bank, Deathknell +1 were applied without ever being shown. The number above the Attack counter (`dmg`) is "damage with no timing bonus", which was never said. Everything is now itemised in the sheet.
6. **Dead zones:** a tray with no clear deals 0 and leaves guard at 0 (by design, the dealer's fairness pass limits it). Armor cannot zero a hit (minimum 1 unit x ATK x 0.8 x 0.5 is above 2). Shields halve the damage of a clear that still breaks armor, so on a shielded turn the Attack is not wasted but half-wasted; the guide says to save big clears.
7. **Preview vs dealt:** identical by construction (same function). The one gap was the explanation: the pending number excludes timing. Fixed by the sheet's "No bonus / Good / Perfect" strip.
8. **Hero abilities:** Shell (+8 Guard) strictly beats Brace (+6 Guard) at equal HP; see the hero table for whether that mattered in practice.

### What changed in the numbers

Full tables and the method are in `docs/balance_report.md`, Part F. In short: boss HP x0.8 with per-chapter damage factors (bosses now 12-13 turns, casual win 50-69% and planned 78-97% from chapter 1 to 10), regular enemy damage trimmed in chapters 7-10 so two chained fights are survivable (chapter 10 standard went from 0% to about 70-80% casual), Veteran copies from x1.2/x1.2 to x1.1/x1.08, bows 2 Attack lower, Brann's Ward 25% to 35%. The first-turn Attack counter, the sheet, the guide and the defeat tips read the new values from the same constants.

### Known limits

- The Attack counter shows damage with no timing bonus; the sheet shows the three grades.
- Kite, Vela and Nyx abilities are not balanced against Garrick and Bast by simulation; they need a playtest.
- Long-press on the counters is not wired; tap opens the sheet.
