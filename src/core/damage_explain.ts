/**
 * IRONVALE — the damage explanation. Pure, no DOM.
 *
 * `explainStrike` / `explainGuard` turn the CURRENT combat state into an ordered, human-readable breakdown of
 * how a Strike or an enemy attack resolves. They call the very same functions the combat resolution uses
 * (`strikeCalc`, `incomingCalc`, `applyWard` in combat.ts), so a breakdown total always equals the number that
 * is dealt or taken. Nothing here re-implements a formula.
 *
 * It is also the single source of truth for the words the game uses about damage (`DAMAGE_TERMS`, the guide
 * cards and the tips), so a tooltip, the bottom sheet, the Damage guide and the Defeat tip can never disagree
 * with each other or with the numbers in balance.ts / board.ts / timing.ts.
 *
 * PUBLIC SHAPE (kept stable for the damage-number popups):
 *   DamageParts = { total, grade, parts: [{ label, text, tone }] }   and   damageParts(breakdown) -> DamageParts
 */
import type { CombatState, HeroId, Intent, TimingGrade, WeaponDef } from './types';
import type { CombatMods } from './mods';
import { ARMOR_HP_FACTOR, BRACE_GUARD, SHELL_GUARD, SHIELDED_FACTOR, STREAK, COMBO_UNITS, BOARD_CLEAR_UNITS, GEM_UNITS, HEART_HEAL, applyWard, attackCovered, incomingCalc, strikeCalc, flatGuard, naturalGuard, HERO_ABILITY } from './combat';
import { GUARD_CAP, GUARD_PER_LINE, LINE_UNITS, lineUnits } from './board';
import { GUARD_REDUCTION, STRIKE_MULT } from './timing';
import { MASTERY_MULTIPLIERS } from './balance';
import { ELEMENT_MAX, WEAK_MULT } from './elements';
import { ULT_PER_LINE, ULT_PER_PERFECT, ULTIMATES } from './ultimates';

const MASTERY_MAX_MULT = MASTERY_MULTIPLIERS[MASTERY_MULTIPLIERS.length - 1];

// ---------------------------------------------------------------- shared vocabulary

/** Every word the game uses about damage. UI strings must come from here (or be built from these). */
export const DAMAGE_TERMS = {
  attack: 'Attack',
  guard: 'Guard',
  armor: 'Armor',
  armorBreak: 'Armor break',
  weaponAtk: 'Weapon ATK',
  mastery: 'Mastery',
  perfect: 'Perfect',
  good: 'Good',
  /** a strike/guard prompt that missed both windows */
  miss: 'Miss',
  /** strike with no timing bonus (the number shown while placing) */
  noBonus: 'No bonus',
  shield: 'Shield',
  /** the foe's flat absorb on a Barrier move */
  barrier: 'Barrier',
  gem: 'Gem',
  heart: 'Heart',
  stone: 'Stone',
  hex: 'Hex',
  combo: 'Combo',
  boardClear: 'Board clear',
  line: 'line',
  lines: 'lines',
  readout: 'dmg',
  sheetTitle: 'How your damage is built',
  guideTitle: 'Damage guide',
} as const;

export type ExplainOp = 'base' | 'add' | 'mult' | 'cap' | 'armor';
export type ExplainKey =
  | 'line' | 'perk' | 'opening' | 'bell' | 'bank'
  | 'atk' | 'mastery' | 'grade' | 'armor' | 'shield' | 'barrier' | 'break'
  | 'attack' | 'guardLines' | 'guardAbility' | 'guardBonus' | 'guardTotal' | 'pulse' | 'ward' | 'covered';

export interface ExplainRow {
  key: ExplainKey;
  label: string;
  /** add: the amount (negative for guard); mult/armor: the factor; base: the starting number; cap: the cap */
  value: number;
  op: ExplainOp;
  /** one plain sentence */
  note: string;
  /** running total after this row (unrounded to 2 decimals; the final `total` is rounded once) */
  after: number;
}

export interface Breakdown {
  kind: 'strike' | 'guard';
  /** strike: the grade the total assumes; guard: the best grade among the pulses (miss when none given) */
  grade: TimingGrade;
  rows: ExplainRow[];
  /** damage dealt (strike) or damage taken (guard), rounded once, exactly what combat applies */
  total: number;
  /** the total for each grade (strike: all pulses graded alike for guard) so the UI can show "Good 33 / Perfect 37" */
  byGrade: Record<TimingGrade, number>;
  /** strike only */
  attackUnits?: number;
  armor?: { armored: boolean; breakPts: number; left: number; breaks: boolean; interrupts: boolean };
  shielded?: boolean;
  /** guard only */
  guardTotal?: number;
  covered?: boolean;
  /** the single biggest thing the player can do about this number */
  tip: string;
}

export type PartTone = 'base' | 'bonus' | 'penalty' | 'armor' | 'perfect';
export interface DamagePart { label: string; text: string; tone: PartTone }
/** What the damage-number popups consume. */
export interface DamageParts { total: number; grade: TimingGrade; parts: DamagePart[] }

export interface ExplainOpts {
  /** mastery Attack multiplier (1, 1.03, 1.06, 1.10) */
  attackMultiplier?: number;
  /** run-only modifiers (Belfry boons); shown as one "Boons" row */
  mods?: CombatMods;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const fmt = (n: number) => (Number.isInteger(n) ? String(n) : String(r2(n)));
const pct = (f: number) => `${f >= 1 ? '+' : '−'}${Math.round(Math.abs(f - 1) * 100)}%`;
export const gradeName = (g: TimingGrade): string => (g === 'perfect' ? DAMAGE_TERMS.perfect : g === 'good' ? DAMAGE_TERMS.good : DAMAGE_TERMS.miss);

/** Name for a clear of n lines at once. */
export function clearName(lines: number): string {
  return lines === 1 ? 'Single' : lines === 2 ? 'Double' : lines === 3 ? 'Triple' : lines === 4 ? 'Quad' : `${lines} lines`;
}

// ---------------------------------------------------------------- strike

function strikeTip(state: CombatState, c: ReturnType<typeof strikeCalc>, grade: TimingGrade): string {
  const e = state.enemy;
  const clears = state.bank.clears;
  const lines = clears.reduce((n, k) => n + k.rows.length + k.cols.length, 0);
  const best = Math.max(0, ...clears.map((k) => k.rows.length + k.cols.length));
  if (c.units <= 0) return 'Clear a line to bank Attack. A tray with no clear deals no damage.';
  if (e.shielded) return `Shielded turns halve damage: save big clears for the exposed turn.`;
  if (c.absorbed > 0) return c.armored ? `The ${DAMAGE_TERMS.barrier} absorbs ${Math.round(c.absorbed)}. Break the armor this strike to shatter it.` : `The ${DAMAGE_TERMS.barrier} absorbs ${Math.round(c.absorbed)}: bank ${DAMAGE_TERMS.guard} this turn, strike big next turn.`;
  if (c.armored && !c.breaks) return `${DAMAGE_TERMS.armor} cuts damage by ${Math.round((1 - ARMOR_HP_FACTOR) * 100)}%. Bank ${Math.max(1, e.armor - c.breakPts)} more Attack to break it.`;
  if (best < 2) return `Clear 2 lines with one piece: ${lineUnits(2)} Attack instead of ${LINE_UNITS[1] * 2}.`;
  if (grade !== 'perfect') return `Land ${DAMAGE_TERMS.perfect} for ×${fmt(STRIKE_MULT.perfect)} damage (${DAMAGE_TERMS.good} is ×${fmt(STRIKE_MULT.good)}).`;
  void lines;
  return `Clear 3 lines with one piece: ${lineUnits(3)} Attack.`;
}

/**
 * Ordered breakdown of the Strike that the current bank would deal. `grade` defaults to 'miss' (the number shown
 * while placing: no timing bonus); `byGrade` always holds all three totals.
 */
export function explainStrike(state: CombatState, weapon: WeaponDef, hero: HeroId, grade: TimingGrade = 'miss', opts: ExplainOpts = {}): Breakdown {
  void hero;
  const ctx = { weapon, attackMultiplier: opts.attackMultiplier ?? 1, mods: opts.mods };
  const c = strikeCalc(state, ctx, grade);
  const rows: ExplainRow[] = [];
  let run = 0;
  const push = (r: Omit<ExplainRow, 'after'>, after: number) => rows.push({ ...r, after: r2(after) });

  // 1) Attack bank: every clear, every perk, then the opening bonus
  const clearUnits = state.bank.clears.reduce((n, k) => n + k.units, 0);
  for (const k of state.bank.clears) {
    const n = k.rows.length + k.cols.length;
    run += k.units;
    push({ key: 'line', label: `${clearName(n)} clear`, value: k.units, op: 'add', note: n === 1 ? `1 line = ${k.units} ${DAMAGE_TERMS.attack}.` : `${n} lines at once = ${k.units} ${DAMAGE_TERMS.attack} (more than ${n} singles).` }, run);
  }
  const perks = state.bank.perkLog ?? [];
  let perkSum = 0;
  for (const p of perks) {
    perkSum += p.units;
    run += p.units;
    push({ key: 'perk', label: p.label.replace(/:.*$/, ''), value: p.units, op: 'add', note: p.label.includes(':') ? p.label.replace(/^[^:]*:\s*/, '') : p.label }, run);
  }
  const other = c.bankUnits - clearUnits - perkSum;
  if (other > 0) {
    run += other;
    push({ key: 'opening', label: 'Opening bonus', value: other, op: 'add', note: `A mastery perk banks +${other} ${DAMAGE_TERMS.attack} on turn 1.` }, run);
  }
  if (c.bell) {
    run += 1;
    push({ key: 'bell', label: 'Armor break bonus', value: 1, op: 'add', note: `${weapon.name} adds +1 ${DAMAGE_TERMS.attack} when this strike breaks armor.` }, run);
  }
  push({ key: 'bank', label: `${DAMAGE_TERMS.attack} bank`, value: c.units, op: 'base', note: c.units > 0 ? `${c.units} ${DAMAGE_TERMS.attack} to spend on one strike.` : 'Nothing banked yet.' }, c.units);

  // 2) multipliers, in the order the formula applies them
  run = c.units;
  run *= c.weaponAttack;
  push({ key: 'atk', label: DAMAGE_TERMS.weaponAtk, value: c.weaponAttack, op: 'mult', note: `${weapon.name}: each ${DAMAGE_TERMS.attack} hits for ${c.weaponAttack}.` }, run);
  if (c.masteryMult !== 1) {
    run *= c.masteryMult;
    push({ key: 'mastery', label: DAMAGE_TERMS.mastery, value: c.masteryMult, op: 'mult', note: `Weapon mastery: ${pct(c.masteryMult)} damage.` }, run);
  }
  grade = c.grade; // Kite's Gale Dance lands the strike Perfect whatever the tap was
  run *= c.gradeMult;
  const gradeNote = grade === 'perfect' ? `${DAMAGE_TERMS.perfect} timing: ${pct(c.gradeMult)} damage.` : grade === 'good' ? `${DAMAGE_TERMS.good} timing: ${pct(c.gradeMult)} damage.` : `Timing adds ${DAMAGE_TERMS.good} ${pct(STRIKE_MULT.good)} or ${DAMAGE_TERMS.perfect} ${pct(STRIKE_MULT.perfect)}.`;
  push({ key: 'grade', label: grade === 'miss' ? DAMAGE_TERMS.noBonus : `${gradeName(grade)} timing`, value: c.gradeMult, op: 'mult', note: gradeNote }, run);
  if (c.boonFactor !== 1) {
    // run-only boons ride the 'mastery' row kind (a bonus multiplier), so popups and chips treat them alike
    run *= c.boonFactor;
    push({ key: 'mastery', label: c.boonFrom === 'runes' ? 'Runes' : 'Boons', value: c.boonFactor, op: 'mult', note: `Your ${c.boonFrom === 'runes' ? 'runes' : 'Belfry boons'}: ${pct(c.boonFactor)} damage.` }, run);
  }
  if (c.ultFactor !== 1) {
    run *= c.ultFactor;
    push({ key: 'mastery', label: ULTIMATES.nyx.name, value: c.ultFactor, op: 'mult', note: `${ULTIMATES.nyx.name}: this strike hits ×${fmt(c.ultFactor)}.` }, run);
  }
  if (c.armored) {
    run *= c.armorFactor;
    push({
      key: 'armor', label: c.breaks ? `${DAMAGE_TERMS.armor} breaks` : DAMAGE_TERMS.armor, value: c.armorFactor, op: 'armor',
      note: c.breaks ? `${c.breakPts} break points against ${state.enemy.armor} armor: it breaks${c.interrupts ? ', cancels the attack' : ''} and this strike hits at full strength.` : `Armor stands: damage ×${fmt(ARMOR_HP_FACTOR)}. Break points ${c.breakPts} of ${state.enemy.armor}.`,
    }, run);
  }
  if (state.enemy.shielded) {
    run *= c.shieldFactor;
    push({ key: 'shield', label: `${DAMAGE_TERMS.shield}ed turn`, value: c.shieldFactor, op: 'armor', note: `The foe is shielded this turn: damage ×${fmt(SHIELDED_FACTOR)}.` }, run);
  }
  if (c.barrier > 0) {
    run -= c.absorbed;
    push({ key: 'barrier', label: c.breaks && c.armored ? `${DAMAGE_TERMS.barrier} shattered` : DAMAGE_TERMS.barrier, value: -Math.round(c.absorbed * 100) / 100, op: 'add',
      note: c.breaks ? `This strike breaks the armor, so the ${DAMAGE_TERMS.barrier} (${c.barrier}) absorbs nothing.` : `The foe's ${DAMAGE_TERMS.barrier} absorbs up to ${c.barrier} damage of this strike. Breaking its armor shatters it.` }, run);
  }
  if (c.armored && c.breakPts > 0) {
    push({ key: 'break', label: DAMAGE_TERMS.armorBreak, value: c.breakPts, op: 'armor', note: `${c.breakPts} break points against ${state.enemy.armor} armor${c.breaks ? ': it breaks' : ''}${c.interrupts ? ' and cancels the attack' : ''}.` }, run);
  }

  const total = c.damage;
  const byGrade = { miss: strikeCalc(state, ctx, 'miss').damage, good: strikeCalc(state, ctx, 'good').damage, perfect: strikeCalc(state, ctx, 'perfect').damage };
  return {
    kind: 'strike', grade, rows, total, byGrade, attackUnits: c.units,
    armor: { armored: c.armored, breakPts: c.breakPts, left: Math.max(0, state.enemy.armor - c.breakPts), breaks: c.breaks, interrupts: c.interrupts },
    shielded: state.enemy.shielded, tip: strikeTip(state, c, grade),
  };
}

// ---------------------------------------------------------------- guard

/** Guard value the player has banked this turn (what `explainGuard` subtracts), with its parts. */
export function guardParts(state: CombatState): { natural: number; ability: number; bonus: number; surge: number; total: number; lines: number } {
  const lines = state.bank.clears.reduce((n, k) => n + k.rows.length + k.cols.length, 0);
  return { natural: naturalGuard(state), ability: state.bank.abilityGuard, bonus: state.bank.bonusGuard ?? 0, surge: state.bank.surgeGuard ?? 0, total: flatGuard(state), lines };
}

function guardTip(state: CombatState, intent: Intent, g: ReturnType<typeof guardParts>, covered: boolean): string {
  if (intent.damage <= 0) return 'This attack deals no damage.';
  if (covered) return `Your ${DAMAGE_TERMS.guard} covers the whole attack: no timing needed.`;
  if (g.natural < GUARD_CAP && g.lines < GUARD_CAP / GUARD_PER_LINE) return `Each line you clear adds ${GUARD_PER_LINE} ${DAMAGE_TERMS.guard} (up to ${GUARD_CAP}).`;
  return `Time ${intent.hits > 1 ? 'every pulse' : 'the guard'}: ${DAMAGE_TERMS.perfect} stops ${Math.round(GUARD_REDUCTION.perfect * 100)}% of what is left.`;
}

/**
 * Ordered breakdown of the enemy attack that follows this turn. `grades` = one per pulse (default: all 'miss',
 * i.e. before the timing). Honours Covered (guard >= attack: no prompt, nothing taken) and Brann's Ward.
 */
export function explainGuard(state: CombatState, hero: HeroId, grades: readonly TimingGrade[] = [], opts: { covered?: boolean } = {}): Breakdown {
  const intent = state.enemy.intent;
  const g = guardParts(state);
  const covered = !!opts.covered || attackCovered(state);
  const thrown = intent.damage > 0 && (state.reflect ?? 0) > 0;
  const use = covered ? [] : grades;
  const calc = incomingCalc(intent, g.total, use);
  const ward = state.wardBlock ?? 0;
  const total = applyWard(calc.damage, ward);
  const rows: ExplainRow[] = [];
  let run = intent.damage;
  const push = (r: Omit<ExplainRow, 'after'>, after: number) => rows.push({ ...r, after: r2(after) });
  push({ key: 'attack', label: intent.name, value: intent.damage, op: 'base', note: `The foe's attack${intent.hits > 1 ? `, in ${intent.hits} pulses` : ''}${state.enemy.chilledFrom && state.enemy.chilledFrom > intent.damage ? `, chilled from ${state.enemy.chilledFrom}` : ''}.` }, run);
  if (g.natural > 0 || g.lines > 0) {
    const capped = g.lines * GUARD_PER_LINE > GUARD_CAP;
    run = Math.max(0, run - g.natural);
    push({
      key: 'guardLines', label: `${DAMAGE_TERMS.guard} from lines`, value: -g.natural, op: capped ? 'cap' : 'add',
      note: `${g.lines} ${g.lines === 1 ? DAMAGE_TERMS.line : DAMAGE_TERMS.lines} × ${GUARD_PER_LINE} = ${g.lines * GUARD_PER_LINE}${capped ? `, max ${GUARD_CAP}` : ''}${state.statuses.some((x) => x.id === 'weaken') ? ', halved while Weakened' : ''}${g.natural !== g.lines * GUARD_PER_LINE ? ` = ${g.natural}` : ''}.`,
    }, run);
  }
  if (g.ability > 0) {
    const ab = HERO_ABILITY[hero]?.label ?? 'Ability';
    run = Math.max(0, run - g.ability);
    push({ key: 'guardAbility', label: ab, value: -g.ability, op: 'add', note: `${ab} adds ${g.ability} ${DAMAGE_TERMS.guard}, above the cap.` }, run);
  }
  if (g.bonus > 0) {
    run = Math.max(0, run - g.bonus);
    push({ key: 'guardBonus', label: 'Bonus guard', value: -g.bonus, op: 'add', note: `Weapon bonus: +${g.bonus} ${DAMAGE_TERMS.guard}, above the cap.` }, run);
  }
  if (g.surge > 0) {
    run = Math.max(0, run - g.surge);
    push({ key: 'guardBonus', label: 'Ward surge', value: -g.surge, op: 'add', note: `A full Ward meter adds ${g.surge} ${DAMAGE_TERMS.guard}, above the cap.` }, run);
  }
  if (thrown) {
    push({ key: 'covered', label: ULTIMATES.bast.name, value: 0, op: 'cap', note: 'The whole attack is blocked and thrown back.' }, 0);
  } else if (covered) {
    push({ key: 'covered', label: 'Covered', value: 0, op: 'cap', note: `${DAMAGE_TERMS.guard} ${g.total} covers the ${intent.damage} attack. No timing needed.` }, 0);
  } else if (intent.damage > 0) {
    calc.pulses.forEach((p, i) => {
      run = run - (calc.perPulse * p.reduction);
      const given = grades[i] !== undefined;
      push({
        key: 'pulse', label: calc.hits > 1 ? `Pulse ${i + 1}: ${given ? gradeName(p.grade) : DAMAGE_TERMS.noBonus}` : given ? `${gradeName(p.grade)} guard` : DAMAGE_TERMS.noBonus,
        value: 1 - p.reduction, op: 'mult',
        note: given ? (p.reduction > 0 ? `${gradeName(p.grade)} timing stops ${Math.round(p.reduction * 100)}% of this ${calc.hits > 1 ? 'pulse' : 'hit'}.` : 'Missed the window: nothing stopped.') : `Timing stops ${DAMAGE_TERMS.good} ${Math.round(GUARD_REDUCTION.good * 100)}% or ${DAMAGE_TERMS.perfect} ${Math.round(GUARD_REDUCTION.perfect * 100)}% of what is left.`,
      }, run);
    });
  }
  if (ward > 0 && calc.damage > 0) {
    run = total;
    push({ key: 'ward', label: 'Ward', value: 1 - ward, op: 'mult', note: `Ward prevents ${Math.round(ward * 100)}% of this attack.` }, run);
  }
  const mk = (gr: TimingGrade) => applyWard(incomingCalc(intent, g.total, covered ? [] : Array.from({ length: intent.hits }, () => gr)).damage, ward);
  const best = grades.includes('perfect') ? 'perfect' : grades.includes('good') ? 'good' : 'miss';
  return {
    kind: 'guard', grade: best, rows, total, byGrade: { miss: mk('miss'), good: mk('good'), perfect: mk('perfect') },
    guardTotal: g.total, covered, tip: guardTip(state, intent, g, covered),
  };
}

// ---------------------------------------------------------------- popup parts

/**
 * Compact parts for the damage-number popups: "10 ATK × 3", "Mastery +6%", "Perfect +25%", "Armor −20%".
 * Neutral factors (×1.00) are left out. Works for strike and guard breakdowns.
 */
export function damageParts(b: Breakdown): DamageParts {
  const parts: DamagePart[] = [];
  if (b.kind === 'strike') {
    const bank = b.rows.find((r) => r.key === 'bank');
    const atk = b.rows.find((r) => r.key === 'atk');
    if (bank && atk) parts.push({ label: `${atk.value} ${DAMAGE_TERMS.weaponAtk.replace('Weapon ', '')}`, text: `${atk.value} × ${bank.value}`, tone: 'base' });
    for (const r of b.rows) {
      if (r.key === 'mastery') parts.push({ label: r.label, text: pct(r.value), tone: 'bonus' });
      else if (r.key === 'grade' && r.value !== 1) parts.push({ label: r.label, text: pct(r.value), tone: b.grade === 'perfect' ? 'perfect' : 'bonus' });
      else if (r.key === 'armor' && r.value !== 1) parts.push({ label: r.label, text: pct(r.value), tone: 'armor' });
      else if (r.key === 'shield') parts.push({ label: r.label, text: pct(r.value), tone: 'penalty' });
      else if (r.key === 'barrier' && r.value < 0) parts.push({ label: r.label, text: `−${Math.round(-r.value)}`, tone: 'armor' });
    }
  } else {
    const first = b.rows[0];
    if (first) parts.push({ label: first.label, text: String(first.value), tone: 'base' });
    for (const r of b.rows) {
      if (r.key === 'guardLines' || r.key === 'guardAbility' || r.key === 'guardBonus') parts.push({ label: r.label, text: `−${Math.abs(r.value)}`, tone: 'armor' });
      else if (r.key === 'pulse' && r.value !== 1) parts.push({ label: r.label, text: pct(r.value), tone: r.label.includes(DAMAGE_TERMS.perfect) ? 'perfect' : 'bonus' });
      else if (r.key === 'ward') parts.push({ label: r.label, text: pct(r.value), tone: 'bonus' });
    }
  }
  return { total: b.total, grade: b.grade, parts };
}

// ---------------------------------------------------------------- the Damage guide (one source for every card, tip and tooltip)

export type GuideIcon = 'lines' | 'attack' | 'target' | 'armor' | 'guard' | 'bonus';
export interface GuideCard {
  id: string;
  icon: GuideIcon;
  title: string;
  /** big numbers shown as chips, all built from the code constants */
  chips: string[];
  /** one or two short sentences */
  text: string;
}

const lineChip = (n: number) => `${n} ${n === 1 ? 'line' : 'lines'} = ${lineUnits(n)}`;

/** Combo count that first pays Attack (from COMBO_UNITS). */
const comboAt = (): number => { const i = COMBO_UNITS.findIndex((u) => u > 0); return i > 0 ? i : COMBO_UNITS.length - 1; };

/** The illustrated card stack shown in the Pause menu, the Journal and the bottom sheet's "Full guide". */
export function guideCards(): GuideCard[] {
  const armorCut = Math.round((1 - ARMOR_HP_FACTOR) * 100);
  const shieldCut = Math.round((1 - SHIELDED_FACTOR) * 100);
  return [
    { id: 'lines', icon: 'lines', title: `Clear lines, bank ${DAMAGE_TERMS.attack}`, chips: [1, 2, 3, 4].map(lineChip),
      text: 'Several lines with one piece pay more than the same lines one by one. You strike once a tray, after the third piece.' },
    { id: 'attack', icon: 'attack', title: `${DAMAGE_TERMS.attack} × weapon`, chips: [`${DAMAGE_TERMS.attack} × ${DAMAGE_TERMS.weaponAtk}`, `${DAMAGE_TERMS.mastery} up to +${Math.round((MASTERY_MAX_MULT - 1) * 100)}%`],
      text: `Every banked ${DAMAGE_TERMS.attack} hits for your weapon's ATK. Mastery makes that hit a little bigger.` },
    { id: 'timing', icon: 'target', title: 'Time your strike', chips: [`${DAMAGE_TERMS.miss} ×${STRIKE_MULT.miss.toFixed(2)}`, `${DAMAGE_TERMS.good} ×${STRIKE_MULT.good.toFixed(2)}`, `${DAMAGE_TERMS.perfect} ×${STRIKE_MULT.perfect.toFixed(2)}`],
      text: `Tap while the cursor is in the bright bands. A miss still deals full base damage: timing is a bonus, never a penalty.` },
    { id: 'armor', icon: 'armor', title: 'Armor and shields', chips: [`${DAMAGE_TERMS.armor} −${armorCut}%`, `${DAMAGE_TERMS.shield} −${shieldCut}%`],
      text: `Armor cuts your damage until its bar is empty. Each ${DAMAGE_TERMS.attack} you bank breaks 1 point, and a broken armor can cancel a heavy swing. A shielded turn halves everything, so save big clears.` },
    { id: 'guard', icon: 'guard', title: 'Guard the hit', chips: [`${GUARD_PER_LINE} per line`, `max ${GUARD_CAP}`, `${DAMAGE_TERMS.good} −${Math.round(GUARD_REDUCTION.good * 100)}%`, `${DAMAGE_TERMS.perfect} −${Math.round(GUARD_REDUCTION.perfect * 100)}%`],
      text: `${DAMAGE_TERMS.guard} is taken off the attack once, then your timing cuts what is left. If ${DAMAGE_TERMS.guard} covers the whole attack there is nothing to time.` },
    { id: 'bonus', icon: 'bonus', title: 'Small bonuses', chips: [`Streak ×${STREAK.every}: +${STREAK.bonus}`, `Brace +${BRACE_GUARD}`, `Shell +${SHELL_GUARD}`],
      text: `Finish a tray with a clear ${STREAK.every} trays in a row for +${STREAK.bonus} ${DAMAGE_TERMS.attack}. Brace and Shell add ${DAMAGE_TERMS.guard} above the cap. Each weapon family adds its own perk.` },
    { id: 'board', icon: 'lines', title: 'Gems, combos, board clears', chips: [`${DAMAGE_TERMS.gem} +${GEM_UNITS}`, `${DAMAGE_TERMS.heart} +${HEART_HEAL} HP`, `${DAMAGE_TERMS.combo} ×${comboAt()}: +${COMBO_UNITS[comboAt()]}`, `${DAMAGE_TERMS.boardClear} +${BOARD_CLEAR_UNITS}`],
      text: `Clear the line through a ${DAMAGE_TERMS.gem} for +${GEM_UNITS} ${DAMAGE_TERMS.attack}, or through a ${DAMAGE_TERMS.heart} to heal. Clear with all three pieces of a tray for a ${DAMAGE_TERMS.combo}, and empty the whole board for a ${DAMAGE_TERMS.boardClear}.` },
    { id: 'elements', icon: 'bonus', title: 'Tile colours are elements', chips: [`${ELEMENT_MAX} tiles = 1 surge`, `Weakness +${Math.round((WEAK_MULT - 1) * 100)}%`],
      text: 'Every tile you clear charges its colour. A full meter surges with your strike: Ember burns, Frost chills, Storm adds Attack, Ward guards and heals. Two different surges in one turn set off a reaction. The badge by the foe shows its weakness.' },
    { id: 'ult', icon: 'target', title: 'Your ultimate', chips: [`Line +${ULT_PER_LINE}%`, `${DAMAGE_TERMS.perfect} +${ULT_PER_PERFECT}%`],
      text: 'Lines and Perfects charge it, and the charge stays between the fights of a mission. Fire it any time while you place pieces: it never costs the turn.' },
    { id: 'foes', icon: 'armor', title: 'Foe moves to read', chips: [DAMAGE_TERMS.barrier, DAMAGE_TERMS.stone, DAMAGE_TERMS.hex, 'Mend', 'Enrage', 'Windup'],
      text: `A ${DAMAGE_TERMS.barrier} absorbs part of your strike unless it breaks armor. ${DAMAGE_TERMS.stone}s need two clears. ${DAMAGE_TERMS.hex} seals your fullest row for a tray. Mend heals the foe unless an armor break cancels it. Enraged foes hit harder; a Windup means a big hit next.` },
  ];
}

// ---------------------------------------------------------------- defeat tips from what actually happened

export interface FightFacts {
  /** every Strike grade this fight, in order */
  strikes: readonly TimingGrade[];
  /** every Guard pulse grade this fight */
  guards: readonly TimingGrade[];
  /** placements that cleared 2+ lines */
  multiClears: number;
  /** strikes that broke the foe's armor over the WHOLE fight (a boss phase can restore it afterwards) */
  armorBreaks?: number;
  /** the saved combat state at the end of the fight (for armor) */
  combat?: CombatState | null;
}

/**
 * One damage-relevant tip chosen from what the player actually did, or null when nothing stands out (the caller
 * then falls back to the guard tip). Priority: armor never broken, strikes that were never Perfect, no multi-line clears.
 */
export function damageDefeatTip(f: FightFacts): string | null {
  const c = f.combat;
  if (c && c.enemy.maxArmor > 0 && !c.enemy.armorBroken && c.enemy.armor > 0 && f.strikes.length >= 1) {
    const cut = Math.round((1 - ARMOR_HP_FACTOR) * 100);
    const broke = Math.max(0, f.armorBreaks ?? 0);
    // broken earlier, then restored by a boss phase: say so per phase (never "never broke")
    if (broke > 0) return `Tip: you broke its armor${broke > 1 ? ` ${broke} times` : ''}, but it re-armored this phase, so your last hits did ${cut}% less. Break it again: clear 2+ lines with one piece (${c.enemy.armor} break points left).`;
    return `Tip: its armor never broke, so every hit did ${cut}% less. Clear 2+ lines with one piece to break it (${c.enemy.armor} break points left).`;
  }
  const hits = f.strikes.length;
  if (hits >= 2 && !f.strikes.includes('perfect')) {
    const good = f.strikes.includes('good');
    return good
      ? `Tip: only ${DAMAGE_TERMS.good} strikes landed. ${DAMAGE_TERMS.perfect} adds +${Math.round((STRIKE_MULT.perfect - 1) * 100)}% (${DAMAGE_TERMS.good} is +${Math.round((STRIKE_MULT.good - 1) * 100)}%): tap when the cursor is in the narrow centre.`
      : `Tip: your strikes missed the bright band. ${DAMAGE_TERMS.good} adds +${Math.round((STRIKE_MULT.good - 1) * 100)}% and ${DAMAGE_TERMS.perfect} +${Math.round((STRIKE_MULT.perfect - 1) * 100)}%.`;
  }
  if (hits >= 2 && f.multiClears === 0) return `Tip: you never cleared 2 lines with one piece. That is ${lineUnits(2)} ${DAMAGE_TERMS.attack}, against ${LINE_UNITS[1] * 2} for two single lines.`;
  return null;
}

/** "Best strike" line for the Victory screen. */
export function bestStrikeLine(damage: number, grade: TimingGrade | null, units: number): string {
  if (damage <= 0) return '';
  const g = grade === 'perfect' ? `${DAMAGE_TERMS.perfect}, ` : grade === 'good' ? `${DAMAGE_TERMS.good}, ` : '';
  return `Best strike ${damage} (${g}${units} ${DAMAGE_TERMS.attack})`;
}

// ---------------------------------------------------------------- tutorial coach lines (short, one line each)

export const COACH = {
  /** first real fight, before the first piece */
  attackVsGuard: `${DAMAGE_TERMS.attack} hits the foe. ${DAMAGE_TERMS.guard} softens its next hit.`,
  /** first real fight, after the first piece */
  openSheet: `Tap the ${DAMAGE_TERMS.attack} counter to see how damage is built.`,
  /** first armored fight */
  armor: `${DAMAGE_TERMS.armor} cuts damage ${Math.round((1 - ARMOR_HP_FACTOR) * 100)}%. Each ${DAMAGE_TERMS.attack} breaks 1 point.`,
  /** first time each special cell or foe move appears (one short line, fits one toast row on a 320 px phone; then a flag) */
  gem: `${DAMAGE_TERMS.gem}: clear its line for +${GEM_UNITS} ${DAMAGE_TERMS.attack}`,
  heart: `${DAMAGE_TERMS.heart}: clear its line to heal ${HEART_HEAL}`,
  stone: `${DAMAGE_TERMS.stone}s need two clears to break`,
  hex: `${DAMAGE_TERMS.hex}: your fullest row is sealed`,
  barrier: `${DAMAGE_TERMS.barrier}: break armor to shatter it`,
  mend: 'Mend: the foe heals on its turn',
  enrage: 'Enraged: its hits are 25% harder',
  windup: 'Windup: a big hit comes next turn',
  combo: `${DAMAGE_TERMS.combo}: clear with all 3 for +${COMBO_UNITS[comboAt()]} ${DAMAGE_TERMS.attack}`,
  boardClear: `Empty the board: +${BOARD_CLEAR_UNITS} ${DAMAGE_TERMS.attack}`,
  siphon: 'Siphon: this move drains your fullest meter',
  cleanse: 'Cleanse: this move shakes off your Burn',
  reaction: 'Two surges in one turn set off a reaction',
  /** elements (1-3), then the ultimate (1-4): one idea at a time, each shown once in the coach line */
  elements: `Clear ${ELEMENT_MAX} tiles of one colour to fill its meter.`,
  surge: 'Meter full: it surges with this strike.',
  weak: `The badge by the foe is its weakness: that surge is ${Math.round((WEAK_MULT - 1) * 100)}% stronger.`,
  ult: 'Lines and Perfects charge your ultimate, bottom right.',
  ultReady: 'Ultimate ready! Fire it any time. It never ends your turn.',
} as const;
