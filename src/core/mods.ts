/**
 * IRONVALE — combat modifiers ("mods"): the one small, pure interface through which run-only effects
 * (Belfry boons, src/core/run.ts) reach the combat core. Every field is optional; an absent `mods`
 * object (every campaign fight) changes nothing.
 *
 * The combat core reads them at its existing calculation points only:
 *  - placement: clearPerks() adds Attack / armor break as ordinary perk lines (so previews, the bank and the
 *    damage explanation show them like any weapon perk);
 *  - strike: strikeFactor() is one extra multiplier in strikeCalc (shown as a "Boons" row in the explanation);
 *  - turn start: applyTurnMods() adds bonus guard and timing widening to the fresh bank;
 *  - Perfect strike / Perfect guard: small heals; ability: shorter cooldown.
 * Plain JSON, no state of its own, so a resumed fight with the same mods behaves exactly the same.
 */
import type { TimingGrade, TurnBank } from './types';
import type { ElementId } from './elements';

export interface CombatMods {
  /** where the bonuses come from, for labels only (absent = Belfry boons or a league pact) */
  from?: 'runes';
  /** x on every strike (e.g. 1.1) */
  strikeMult?: number;
  /** x on a strike that breaks armor */
  breakMult?: number;
  /** x on a Perfect strike */
  perfectMult?: number;
  /** +Attack when one piece clears 2 or more lines */
  multiClearUnits?: number;
  /** +Attack when one piece clears 3 or more lines (on top of multiClearUnits) */
  bigClearUnits?: number;
  /** +Attack on the first clear of every tray */
  firstClearUnits?: number;
  /** +armor break on every clear while armor stands */
  breakPerClear?: number;
  /** bonus guard at the start of every turn (above the natural cap, expires with the turn) */
  turnGuard?: number;
  /** timing windows x(1 + w) every turn (stacks with Kite's Focus) */
  timingWiden?: number;
  /** HP healed on each Perfect strike */
  perfectHeal?: number;
  /** HP healed by an enemy response that had at least one Perfect guard */
  perfectGuardHeal?: number;
  /** hero ability cooldown shortened by this many turns (never below MIN_ABILITY_COOLDOWN) */
  abilityCdCut?: number;
  // ---- Ascendant: elements and ultimates (core/elements.ts, core/ultimates.ts). All from the loadout (weapon, runes) or boons.
  /** x charge per tile of an element (e.g. { ember: 1.5 }) */
  elementGain?: Partial<Record<ElementId, number>>;
  /** x effect of an element's surge */
  surgePower?: Partial<Record<ElementId, number>>;
  /** meter filled at the start of every fight, 0..1 */
  startCharge?: Partial<Record<ElementId, number>>;
  /** +Attack banked by each surge of an element (runes) */
  surgeUnits?: Partial<Record<ElementId, number>>;
  /** x ultimate charge */
  ultGain?: number;
  /** x ultimate effect */
  ultPower?: number;
  /** ultimate meter filled at the start of every fight, 0..1 (never lowers a carried meter) */
  ultStart?: number;
}

export const MIN_ABILITY_COOLDOWN = 2;
/** Combined timing widening never exceeds this (the timing core caps the window widths as well). */
export const MAX_TIMING_WIDEN = 0.7;

const n = (v: number | undefined): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
const m = (v: number | undefined): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 1);

export interface ClearPerk { units: number; breakPts: number; label: string }

/** Perk lines a natural clear of `lines` lines earns from the mods. `firstOfTray`: this is the tray's first clear. */
export function clearPerks(mods: CombatMods | undefined, lines: number, firstOfTray: boolean, armored: boolean): ClearPerk[] {
  if (!mods || lines <= 0) return [];
  const out: ClearPerk[] = [];
  const src = mods.from === 'runes' ? 'Rune' : 'Boon';
  const multi = n(mods.multiClearUnits), big = n(mods.bigClearUnits), first = n(mods.firstClearUnits), brk = n(mods.breakPerClear);
  if (first > 0 && firstOfTray) out.push({ units: first, breakPts: 0, label: `${src}, first clear: +${first} Attack` });
  if (multi > 0 && lines >= 2) out.push({ units: multi, breakPts: 0, label: `${src}, ${lines} lines: +${multi} Attack` });
  if (big > 0 && lines >= 3) out.push({ units: big, breakPts: 0, label: `${src}, big clear: +${big} Attack` });
  if (brk > 0 && armored) out.push({ units: 0, breakPts: brk, label: `${src}, sunder: +${brk} armor break` });
  return out;
}

/** The one strike multiplier from mods (1 when none apply). */
export function strikeFactor(mods: CombatMods | undefined, grade: TimingGrade, breaks: boolean): number {
  if (!mods) return 1;
  let f = m(mods.strikeMult);
  if (breaks) f *= m(mods.breakMult);
  if (grade === 'perfect') f *= m(mods.perfectMult);
  return f;
}

/** Turn-start effects on a freshly dealt bank (mutates the bank; called by createCombat and endTurn). */
export function applyTurnMods(bank: TurnBank, mods: CombatMods | undefined): void {
  if (!mods) return;
  const g = Math.round(n(mods.turnGuard));
  if (g > 0) bank.bonusGuard = (bank.bonusGuard ?? 0) + g;
  const w = n(mods.timingWiden);
  if (w > 0) bank.timingWiden = Math.min(MAX_TIMING_WIDEN, Math.max(bank.timingWiden, 0) + w);
}

export function abilityCooldown(base: number, mods: CombatMods | undefined): number {
  return Math.max(Math.min(base, MIN_ABILITY_COOLDOWN), base - Math.round(n(mods?.abilityCdCut)));
}

export const perfectHealOf = (mods: CombatMods | undefined): number => Math.round(n(mods?.perfectHeal));
export const perfectGuardHealOf = (mods: CombatMods | undefined): number => Math.round(n(mods?.perfectGuardHeal));
