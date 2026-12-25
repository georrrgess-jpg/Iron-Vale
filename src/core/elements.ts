/**
 * IRONVALE — elements: tile colour is a resource.
 *
 * Every tile cleared charges its colour's element. A full meter is "ready" at once (its bonus is already in the bank the
 * player sees) and Surges with that turn's strike:
 *   Ember = Burn (damage over turns)      Frost = Chill (the foe's next hit is weaker)
 *   Storm = Shock (bonus Attack)          Ward  = Barrier (Guard now, a small heal with the strike)
 * Two different elements surging in one turn also set off ONE reaction (REACTIONS).
 * A foe is weak to one element: that surge is WEAK_MULT stronger.
 *
 * Pure and deterministic: no DOM, no randomness. All state lives in CombatState.elements / bank.surges (plain JSON,
 * optional: a fight saved before elements existed simply starts with empty meters). Numbers were tuned with
 * scripts/sim_combat.ts; every number a screen shows is read from here.
 */
import type { CombatMods } from './mods';
import type { TileColor, WeaponDef } from './types';

export type ElementId = 'frost' | 'ember' | 'storm' | 'ward';
export const ELEMENT_IDS: readonly ElementId[] = ['frost', 'ember', 'storm', 'ward'];

export interface ElementDef {
  id: ElementId;
  /** TileColor that charges it */
  color: Exclude<TileColor, 0>;
  /** player-facing name */
  name: string;
  /** what its surge puts on the board of the fight, one word */
  effect: string;
  /** one plain sentence for sheets and tips */
  rule: string;
}

export const ELEMENTS: Readonly<Record<ElementId, ElementDef>> = {
  frost: { id: 'frost', color: 1, name: 'Frost', effect: 'Chill', rule: 'Chill: the foe\'s next hit is weaker.' },
  ember: { id: 'ember', color: 2, name: 'Ember', effect: 'Burn', rule: 'Burn: the foe takes damage every turn.' },
  storm: { id: 'storm', color: 3, name: 'Storm', effect: 'Shock', rule: 'Shock: bonus Attack on this strike.' },
  ward: { id: 'ward', color: 4, name: 'Ward', effect: 'Barrier', rule: 'Barrier: extra Guard and a small heal.' },
};

/** Element charged by a tile colour (null for an empty socket). */
export function elementOf(color: TileColor | number): ElementId | null {
  return color === 1 ? 'frost' : color === 2 ? 'ember' : color === 3 ? 'storm' : color === 4 ? 'ward' : null;
}

// ---------------------------------------------------------------- numbers

/** Tiles of one colour that fill its meter. */
export const ELEMENT_MAX = 12;
/** A surge against a foe weak to that element is this much stronger. */
export const WEAK_MULT = 1.5;
/** A surge a boss arena resists. */
export const RESIST_MULT = 0.5;
/** Burn per turn as a share of weapon power, and its length. */
export const BURN_SHARE = 0.5;
export const FOE_BURN_TURNS = 3;
/** Share of the foe's next hit removed by Chill (never more than CHILL_CAP). */
export const CHILL_SHARE = 0.3;
export const CHILL_CAP = 0.6;
export const SHOCK_UNITS = 2;
export const WARD_GUARD = 5;
export const WARD_HEAL = 4;

/** Meter state. `charge` 0..ELEMENT_MAX per element. JSON-safe. */
export interface ElementState {
  charge: Record<ElementId, number>;
  /** surges fired this fight (stats, tutorial, feats) */
  surges?: number;
  reactions?: number;
}

export function freshElements(mods?: CombatMods): ElementState {
  const charge = { frost: 0, ember: 0, storm: 0, ward: 0 } as Record<ElementId, number>;
  for (const id of ELEMENT_IDS) {
    const v = mods?.startCharge?.[id];
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) charge[id] = Math.min(ELEMENT_MAX, Math.round(v * ELEMENT_MAX));
  }
  return { charge };
}

/** Charge multiplier for an element: gear and runes x the boss arena. */
export function elementGain(mods: CombatMods | undefined, id: ElementId, arena?: ArenaTwist | null): number {
  const v = mods?.elementGain?.[id];
  const g = typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 1;
  return g * (arena?.boost === id ? 2 : 1);
}

/** Effect multiplier of a surge: gear and runes x weakness x arena resistance. */
export function surgeMult(mods: CombatMods | undefined, id: ElementId, weak: ElementId | null | undefined, arena?: ArenaTwist | null): number {
  const v = mods?.surgePower?.[id];
  const p = typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 1;
  return p * (weak === id ? WEAK_MULT : 1) * (arena?.resist === id ? RESIST_MULT : 1);
}

/** Exact, rounded numbers of one surge. `power` = weapon power (elementPower in combat.ts). */
export interface SurgeEffect {
  element: ElementId;
  /** stronger than normal because the foe is weak to it */
  weak: boolean;
  resisted: boolean;
  /** Ember: damage per turn and turns */
  burn: number;
  burnTurns: number;
  /** Frost: share 0..1 removed from the foe's next hit */
  chill: number;
  /** Storm */
  units: number;
  /** Ward */
  guard: number;
  heal: number;
}

export function surgeEffect(id: ElementId, power: number, mult: number, weak = false, resisted = false): SurgeEffect {
  const e: SurgeEffect = { element: id, weak, resisted, burn: 0, burnTurns: 0, chill: 0, units: 0, guard: 0, heal: 0 };
  const r = (n: number) => Math.max(1, Math.round(n + 1e-9));
  if (id === 'ember') { e.burn = r(power * BURN_SHARE * mult); e.burnTurns = FOE_BURN_TURNS; }
  else if (id === 'frost') e.chill = Math.min(CHILL_CAP, Math.round(CHILL_SHARE * mult * 100) / 100);
  else if (id === 'storm') e.units = r(SHOCK_UNITS * mult);
  else { e.guard = r(WARD_GUARD * mult); e.heal = r(WARD_HEAL * mult); }
  return e;
}

/** The one plain line a surge says ("Burn 5 for 3 turns"). */
export function surgeText(e: SurgeEffect): string {
  switch (e.element) {
    case 'ember': return `Burn ${e.burn} for ${e.burnTurns} turns`;
    case 'frost': return `Foe hits ${Math.round(e.chill * 100)}% softer`;
    case 'storm': return `+${e.units} Attack`;
    case 'ward': return `+${e.guard} Guard, heal ${e.heal}`;
  }
}

// ---------------------------------------------------------------- reactions

export type ReactionId = 'shatter' | 'wildfire' | 'freeze' | 'bulwark';
export interface ReactionDef { id: ReactionId; name: string; pair: string; text: string }

/** Shatter: armor points stripped; Attack instead when the foe has no armor. */
export const SHATTER_BREAK = 4;
export const SHATTER_UNITS = 2;
/** Wildfire: the Burn of this turn is this much stronger. */
export const WILDFIRE_MULT = 2;
/** Bulwark: extra Guard and heal. */
export const BULWARK_GUARD = 5;
export const BULWARK_HEAL = 4;

export const REACTIONS: Readonly<Record<ReactionId, ReactionDef>> = {
  shatter: { id: 'shatter', name: 'Shatter', pair: 'Frost + Ember', text: `Breaks ${SHATTER_BREAK} armor. No armor: +${SHATTER_UNITS} Attack.` },
  wildfire: { id: 'wildfire', name: 'Wildfire', pair: 'Ember + Storm', text: 'The Burn hits twice as hard.' },
  freeze: { id: 'freeze', name: 'Freeze', pair: 'Frost + Storm', text: 'The foe loses its next move.' },
  bulwark: { id: 'bulwark', name: 'Bulwark', pair: 'Ward + any', text: `+${BULWARK_GUARD} Guard and heal ${BULWARK_HEAL} more.` },
};

/** The reaction two different elements set off (order does not matter). */
export function reactionOf(a: ElementId, b: ElementId): ReactionId | null {
  if (a === b) return null;
  if (a === 'ward' || b === 'ward') return 'bulwark';
  const has = (x: ElementId) => a === x || b === x;
  if (has('frost') && has('ember')) return 'shatter';
  if (has('ember') && has('storm')) return 'wildfire';
  return 'freeze';
}

// ---------------------------------------------------------------- foes

/** One arena rule of a boss phase (content/enemies.ts), said in one line on the phase card. */
export interface ArenaTwist {
  /** short name, e.g. 'Hot coals' */
  name: string;
  /** one plain sentence */
  text: string;
  /** tiles of this element charge twice as fast (for you) */
  boost?: ElementId;
  /** surges of this element are half as strong */
  resist?: ElementId;
  /** the foe's weakness while this phase lasts (replaces the foe's own) */
  weak?: ElementId;
  /** at the end of every turn this meter loses `drainBy` tiles */
  drain?: ElementId;
  drainBy?: number;
}

export type FoeStatusId = 'burn' | 'chill' | 'frozen' | 'stunned';
/**
 * Status on the foe. burn: `amount` damage at the end of each turn, `turns` left. chill: `amount` = share 0..1 taken off its
 * next hit (stays until it hits). frozen (reaction) and stunned (Brann): it loses its move this turn.
 */
export interface FoeStatus { id: FoeStatusId; turns: number; amount: number }

/** Count of tiles per element in a list of cleared cells (stones excluded by the caller). */
export function countElements(board: ArrayLike<number>, cells: readonly number[]): Record<ElementId, number> {
  const out = { frost: 0, ember: 0, storm: 0, ward: 0 } as Record<ElementId, number>;
  for (const i of cells) { const e = elementOf(board[i]); if (e) out[e]++; }
  return out;
}

// ---------------------------------------------------------------- weapon affinity

/** Affinity numbers: charge speed, surge strength, head start. */
export const AFFINITY = { charge: 1.5, surge: 1.5, start: 0.5 } as const;

/** Mods a weapon's element affinity gives (undefined for a weapon without one). */
export function weaponMods(w: Pick<WeaponDef, 'affinity'>): CombatMods | undefined {
  const a = w.affinity;
  if (!a) return undefined;
  if (a.perk === 'charge') return { elementGain: { [a.element]: AFFINITY.charge } };
  if (a.perk === 'surge') return { surgePower: { [a.element]: AFFINITY.surge } };
  return { startCharge: { [a.element]: AFFINITY.start } };
}

/** One short line for item cards and sheets ('' without an affinity). */
export function affinityText(w: Pick<WeaponDef, 'affinity'>): string {
  const a = w.affinity;
  if (!a) return '';
  const n = ELEMENTS[a.element].name;
  if (a.perk === 'charge') return `${n} tiles charge 50% faster.`;
  if (a.perk === 'surge') return `${n} surges are 50% stronger.`;
  return `Starts every fight with ${n} half charged.`;
}

/** Merge two mod objects' element/ultimate fields and every plain field (used for weapon affinity + loadout mods). */
export function mergeMods(a: CombatMods | undefined, b: CombatMods | undefined): CombatMods | undefined {
  if (!a) return b;
  if (!b) return a;
  const out: CombatMods = { ...a };
  const MULT = new Set(['strikeMult', 'breakMult', 'perfectMult', 'ultGain', 'ultPower']);
  for (const [k, v] of Object.entries(b) as Array<[keyof CombatMods, unknown]>) {
    if (v === undefined || v === null) continue;
    if (k === 'elementGain' || k === 'surgePower' || k === 'startCharge' || k === 'surgeUnits') {
      const cur = { ...((a[k] ?? {}) as Partial<Record<ElementId, number>>) };
      for (const [e, x] of Object.entries(v as Partial<Record<ElementId, number>>) as Array<[ElementId, number]>) {
        cur[e] = k === 'startCharge' ? Math.min(1, (cur[e] ?? 0) + x) : k === 'surgeUnits' ? (cur[e] ?? 0) + x : (cur[e] ?? 1) * x;
      }
      out[k] = cur;
    } else if (typeof v === 'number') {
      const cur = a[k] as number | undefined;
      (out as Record<string, unknown>)[k] = typeof cur !== 'number' ? v : MULT.has(k) ? cur * v : cur + v;
    }
  }
  return out;
}
