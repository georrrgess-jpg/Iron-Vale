/**
 * IRONVALE — Runes and the Forge: buildcraft on top of the weapon. Pure, deterministic, immutable (every function returns a new save).
 *
 * - 20 runes, four elements plus neutral, five rarities. Each rune is one sentence and maps to CombatMods (core/mods.ts); nothing here
 *   knows how combat works. Two sockets per hero, a third from Warden level RUNE_THIRD_SOCKET_LEVEL.
 * - Stack rule: a rune can sit in one socket only; bonuses of the same kind ADD (10% + 20% = 30%). Two runes of one element also charge
 *   that element faster, three make its surges stronger (RUNE_SETS).
 * - Level 1 to 5. Tempering is three hammer strikes: each strike costs tokens, and each spare copy (a duplicate) pays one strike of its rune.
 *   A temper never fails.
 * - Sources, all paid once by key or by the consuming chest: the first clear of missions x-6 and every boss (syncRunes also pays saves from
 *   before the Forge), a separate chest slot that never touches the weapon roll, new league tiers, first Belfry act bosses, collection
 *   milestones, and casting at the Forge for tokens.
 * - Save: `save.runes` (optional, additive). A hero without its own sockets uses the last set the player made, so switching heroes never
 *   means empty sockets.
 */
import type { HeroId, Loadout, Rarity, SaveState } from './types';
import type { CombatMods } from './mods';
import { getWeapon } from './content/items';
import { CHAPTERS, isMissionCleared } from './content/campaign';
import { createPrng, mixSeed } from './prng';
import { levelStatus } from './xp';
import { FAMILY_POWER, MASTERY_MULTIPLIERS, MASTERY_THRESHOLDS } from './balance';

export type RuneElementId = 'frost' | 'ember' | 'storm' | 'ward' | 'neutral';
export type RuneId = string;
type El4 = Exclude<RuneElementId, 'neutral'>;
type PerEl = Partial<Record<El4, number>>;
/** The mod fields runes write. They live in CombatMods; repeated here so this file documents exactly what it uses. */
export type RuneMods = CombatMods & {
  elementGain?: PerEl; surgePower?: PerEl; startCharge?: PerEl; surgeUnits?: PerEl;
  ultGain?: number; ultPower?: number; ultStart?: number;
};

export const RUNE_MAX_LEVEL = 5;
export const RUNE_SOCKETS = 2;
export const RUNE_THIRD_SOCKET_LEVEL = 20;
/** The boss whose first clear opens the Forge, and the rune it always gives. */
export const FORGE_MISSION = 'c1m8';
export const FIRST_RUNE = 'cinder';
export const RUNE_RARITIES: readonly Rarity[] = ['common', 'rare', 'epic', 'legendary', 'mythic'];
export const RUNE_ELEMENTS: readonly RuneElementId[] = ['ember', 'frost', 'storm', 'ward', 'neutral'];
export const RUNE_ELEMENT_NAME: Readonly<Record<RuneElementId, string>> = { ember: 'Ember', frost: 'Frost', storm: 'Storm', ward: 'Ward', neutral: 'Neutral' };

// ---------------------------------------------------------------- catalogue

export interface RuneDef {
  id: RuneId;
  name: string;
  element: RuneElementId;
  rarity: Rarity;
  /** the number the level changes, at levels 1..5, as the player reads it (percent, or HP when `unit` is 'hp') */
  v: readonly [number, number, number, number, number];
  unit: '%' | 'hp';
  /** the one sentence; `{v}` is the value with its unit */
  text: string;
  mods: (v: number) => RuneMods;
}

const up = (v: number): number => 1 + v / 100;
const R = (id: string, name: string, element: RuneElementId, rarity: Rarity, unit: '%' | 'hp', v: RuneDef['v'], text: string, mods: (v: number) => RuneMods): RuneDef =>
  ({ id, name, element, rarity, unit, v, text, mods });

export const RUNES: readonly RuneDef[] = [
  // ember: damage over turns, breaking armor
  R('cinder', 'Cinder', 'ember', 'common', '%', [20, 25, 30, 35, 40], 'Fights start with Ember {v} charged.', (v) => ({ startCharge: { ember: v / 100 } })),
  R('pyre', 'Pyre', 'ember', 'rare', '%', [10, 15, 20, 25, 30], 'Ember surges burn {v} hotter.', (v) => ({ surgePower: { ember: up(v) } })),
  R('brand', 'Brand', 'ember', 'epic', '%', [8, 11, 14, 17, 20], 'Strikes that break armor hit {v} harder.', (v) => ({ breakMult: up(v) })),
  R('wildfire', 'Wildfire', 'ember', 'legendary', '%', [5, 8, 12, 16, 20], 'Every Ember surge adds 1 Attack. Ember charges {v} faster.', (v) => ({ surgeUnits: { ember: 1 }, elementGain: { ember: up(v) } })),
  // frost: weaker foes, time to think
  R('rime', 'Rime', 'frost', 'common', '%', [10, 14, 18, 22, 26], 'Frost charges {v} faster.', (v) => ({ elementGain: { frost: up(v) } })),
  R('icicle', 'Icicle', 'frost', 'rare', '%', [10, 15, 20, 25, 30], 'Frost surges chill {v} harder.', (v) => ({ surgePower: { frost: up(v) } })),
  R('glacier', 'Glacier', 'frost', 'epic', '%', [6, 9, 12, 16, 20], 'Perfect guards heal 2 HP. Frost charges {v} faster.', (v) => ({ perfectGuardHeal: 2, elementGain: { frost: up(v) } })),
  // storm: burst, perfect timing
  R('bolt', 'Bolt', 'storm', 'common', '%', [20, 25, 30, 35, 40], 'Fights start with Storm {v} charged.', (v) => ({ startCharge: { storm: v / 100 } })),
  R('thunder', 'Thunder', 'storm', 'rare', '%', [2, 3, 4, 5, 6], 'Perfect strikes hit {v} harder.', (v) => ({ perfectMult: up(v) })),
  R('chain', 'Chain', 'storm', 'epic', '%', [6, 9, 12, 16, 20], 'Clearing 3 lines at once adds 1 Attack. Storm charges {v} faster.', (v) => ({ bigClearUnits: 1, elementGain: { storm: up(v) } })),
  R('tempest', 'Stormeye', 'storm', 'legendary', '%', [14, 18, 22, 26, 30], 'Fights start with half a Storm meter. Storm surges hit {v} harder.', (v) => ({ startCharge: { storm: 0.5 }, surgePower: { storm: up(v) } })),
  // ward: guard and healing
  R('aegis', 'Aegis', 'ward', 'common', '%', [10, 14, 18, 22, 26], 'Ward charges {v} faster.', (v) => ({ elementGain: { ward: up(v) } })),
  R('bulwark', 'Bulwark', 'ward', 'rare', '%', [4, 8, 12, 16, 20], 'Every turn starts with 1 Guard. Ward surges are {v} stronger.', (v) => ({ turnGuard: 1, surgePower: { ward: up(v) } })),
  R('mend', 'Mend', 'ward', 'epic', 'hp', [1, 2, 3, 4, 5], 'Perfect strikes heal {v}.', (v) => ({ perfectHeal: v })),
  // neutral: any build
  R('edge', 'Whetstone', 'neutral', 'common', '%', [1, 1.5, 2, 2.5, 3], 'Your strikes hit {v} harder.', (v) => ({ strikeMult: up(v) })),
  R('focus', 'Keen Eye', 'neutral', 'rare', '%', [4, 6, 8, 10, 12], 'Your timing bands are {v} wider.', (v) => ({ timingWiden: v / 100 })),
  R('fury', 'Fury', 'neutral', 'epic', '%', [8, 11, 14, 17, 20], 'Your Ultimate charges {v} faster.', (v) => ({ ultGain: up(v) })),
  R('crown', 'Kingmark', 'neutral', 'legendary', '%', [20, 25, 30, 35, 40], 'Fights start with your Ultimate {v} charged.', (v) => ({ ultStart: v / 100, ultPower: 1.05 })),
  // mythic
  R('phoenix', 'Phoenix', 'ember', 'mythic', '%', [10, 14, 18, 22, 26], 'Fights start with a full Ember meter. Ember surges burn {v} hotter.', (v) => ({ startCharge: { ember: 1 }, surgePower: { ember: up(v) } })),
  R('prism', 'Prism', 'neutral', 'mythic', '%', [8, 10, 12, 14, 16], 'All four elements charge {v} faster.', (v) => ({ elementGain: { ember: up(v), frost: up(v), storm: up(v), ward: up(v) } })),
];
const BY_ID = new Map(RUNES.map((r) => [r.id, r]));
export const getRune = (id: string | null | undefined): RuneDef | undefined => (id ? BY_ID.get(id) : undefined);

const lvl = (n: number): number => Math.max(1, Math.min(RUNE_MAX_LEVEL, Math.floor(n) || 1));
/** "20%" / "3 HP" */
export const runeValue = (r: RuneDef, level: number): string => { const v = r.v[lvl(level) - 1]; return r.unit === 'hp' ? `${v} HP` : `${v}%`; };
/** The rune's sentence at a level. */
export const runeText = (r: RuneDef, level: number): string => r.text.replace('{v}', runeValue(r, level));
/** The sentence split around its number, so a screen can light the number up. */
export const runeTextParts = (r: RuneDef, level: number): [string, string, string] => { const [a, b] = r.text.split('{v}'); return [a, runeValue(r, level), b ?? '']; };

// ---------------------------------------------------------------- sets

/** Runes of one element socketed together. Neutral pairs feed the Ultimate. */
export const RUNE_SETS = { pair: 10, trio: 10, neutralPair: 5, neutralTrio: 5 } as const;
export interface RuneSet { element: RuneElementId; count: number; text: string }
export function runeSets(ids: readonly (string | null)[]): RuneSet[] {
  const out: RuneSet[] = [];
  for (const el of RUNE_ELEMENTS) {
    const n = ids.filter((id) => getRune(id)?.element === el).length;
    if (n < 2) continue;
    const name = RUNE_ELEMENT_NAME[el];
    const pair = el === 'neutral' ? `Ultimate charges ${RUNE_SETS.neutralPair}% faster` : `${name} charges ${RUNE_SETS.pair}% faster`;
    const trio = el === 'neutral' ? `, and hits ${RUNE_SETS.neutralTrio}% harder` : `, and its surges are ${RUNE_SETS.trio}% stronger`;
    out.push({ element: el, count: n, text: `${pair}${n >= 3 ? trio : ''}.` });
  }
  return out;
}

// ---------------------------------------------------------------- mods

const EL_FIELDS = ['elementGain', 'surgePower', 'startCharge', 'surgeUnits'] as const;
/** fields where 1 = nothing: bonuses above 1 */
const FACTORS = new Set(['strikeMult', 'breakMult', 'perfectMult', 'ultGain', 'ultPower', 'elementGain', 'surgePower']);
const round = (n: number): number => Math.round(n * 10000) / 10000;

function combine(a: RuneMods | undefined, b: RuneMods | undefined, factor: (x: number, y: number) => number): RuneMods {
  const out: Record<string, unknown> = {};
  const A = (a ?? {}) as Record<string, unknown>, B = (b ?? {}) as Record<string, unknown>;
  const num = (key: string, x: number, y: number): number => {
    const v = FACTORS.has(key) ? factor(x, y) : x + y;
    return round(key === 'startCharge' || key === 'ultStart' ? Math.min(1, v) : v);
  };
  for (const k of new Set([...Object.keys(A), ...Object.keys(B)])) {
    const x = A[k], y = B[k];
    if (x === undefined || y === undefined) { const v = x ?? y; out[k] = typeof v === 'object' && v ? { ...v } : v; continue; }
    if ((EL_FIELDS as readonly string[]).includes(k)) {
      const ex = x as PerEl, ey = y as PerEl;
      const m: PerEl = {};
      for (const e of new Set([...Object.keys(ex), ...Object.keys(ey)]) as Set<El4>) m[e] = ex[e] === undefined ? ey[e] : ey[e] === undefined ? ex[e] : num(k, ex[e]!, ey[e]!);
      out[k] = m;
    } else if (typeof x === 'number' && typeof y === 'number') out[k] = num(k, x, y);
    else out[k] = y;
  }
  return out as RuneMods;
}
/** Rune with rune: percentages add up. */
const addMods = (a: RuneMods, b: RuneMods): RuneMods => combine(a, b, (x, y) => x + y - 1);
/** Runes with anything else (Belfry boons, a league pact): factors multiply, flat amounts add. Undefined when both are empty. */
export function mergeMods(a: CombatMods | undefined, b: CombatMods | undefined): CombatMods | undefined {
  const ka = a && Object.keys(a).length, kb = b && Object.keys(b).length;
  if (!ka && !kb) return undefined;
  if (!ka) return b;
  if (!kb) return a;
  const { from: _runes, ...m } = combine(a, b, (x, y) => x * y);
  return m;
}

/** Mods of a set of (rune, level) pairs, set bonuses included. */
export function modsOfRunes(list: ReadonlyArray<{ id: string; lv: number }>): RuneMods {
  let m: RuneMods = {};
  for (const { id, lv } of list) { const r = getRune(id); if (r) m = addMods(m, r.mods(r.v[lvl(lv) - 1])); }
  for (const s of runeSets(list.map((x) => x.id))) {
    if (s.element === 'neutral') { m = addMods(m, { ultGain: up(RUNE_SETS.neutralPair) }); if (s.count >= 3) m = addMods(m, { ultPower: up(RUNE_SETS.neutralTrio) }); }
    else { m = addMods(m, { elementGain: { [s.element]: up(RUNE_SETS.pair) } }); if (s.count >= 3) m = addMods(m, { surgePower: { [s.element]: up(RUNE_SETS.trio) } }); }
  }
  return m;
}

/** What the loadout's runes do in a fight. Undefined when nothing is socketed (a fight without runes is exactly the old fight). */
export function runeMods(save: SaveState, loadout: Pick<Loadout, 'hero'> = save.loadout): CombatMods | undefined {
  const list = socketed(save, loadout.hero).filter((x): x is string => !!x).map((id) => ({ id, lv: runeLevel(save, id) }));
  if (!list.length) return undefined;
  return { ...modsOfRunes(list), from: 'runes' };
}

// ---------------------------------------------------------------- save

export interface RuneSave {
  /** rune id -> level and spare copies */
  own: Record<string, { lv: number; n: number }>;
  /** sockets per hero */
  eq?: Partial<Record<HeroId, Array<string | null>>>;
  /** the last set the player made: heroes without their own use it */
  last?: Array<string | null>;
  /** runes not looked at yet */
  fresh?: string[];
  /** source keys already paid */
  paid?: string[];
  /** runes gained so far (seeds the rolls) */
  got?: number;
  /** casts at the Forge since the last Epic or better */
  dry?: number;
  /** the guided first visit is done */
  intro?: boolean;
  /** the first temper is free until it is used */
  free?: boolean;
}
export interface RuneGain { id: RuneId; rarity: Rarity; isNew: boolean; copies: number; source: string }

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const EMPTY: RuneSave = { own: {} };
/** The rune block with damaged entries dropped (unknown ids are ignored, never deleted from the save). */
export function runesOf(save: Pick<SaveState, 'runes'>): RuneSave {
  const r = save.runes as RuneSave | undefined;
  return isObj(r) && isObj(r.own) ? r : EMPTY;
}
const put = (save: SaveState, r: RuneSave): SaveState => ({ ...save, runes: r });

export const runeLevel = (save: Pick<SaveState, 'runes'>, id: string): number => { const o = runesOf(save).own[id]; return o ? lvl(o.lv) : 0; };
export const runeCopies = (save: Pick<SaveState, 'runes'>, id: string): number => Math.max(0, Math.floor(runesOf(save).own[id]?.n ?? 0));
export const ownsRune = (save: Pick<SaveState, 'runes'>, id: string): boolean => !!runesOf(save).own[id];
export const ownedRunes = (save: Pick<SaveState, 'runes'>): RuneDef[] => RUNES.filter((r) => ownsRune(save, r.id));
export const forgeOpen = (save: SaveState): boolean => isMissionCleared(save, FORGE_MISSION) || Object.keys(runesOf(save).own).length > 0;
export const socketCount = (save: SaveState): number => RUNE_SOCKETS + (levelStatus(save).level >= RUNE_THIRD_SOCKET_LEVEL ? 1 : 0);

/** The hero's sockets, always `socketCount` long: owned runes only, no rune twice. */
export function socketed(save: SaveState, hero: HeroId = save.loadout.hero): Array<string | null> {
  const r = runesOf(save);
  const raw = r.eq?.[hero] ?? r.last ?? [];
  const seen = new Set<string>();
  return Array.from({ length: socketCount(save) }, (_, i) => {
    const id = raw[i];
    if (!id || !getRune(id) || !r.own[id] || seen.has(id)) return null;
    seen.add(id);
    return id;
  });
}

const withSockets = (save: SaveState, hero: HeroId, list: Array<string | null>): SaveState => {
  const r = runesOf(save);
  return put(save, { ...r, eq: { ...(r.eq ?? {}), [hero]: list }, last: list });
};
/** Put a rune in a socket (or clear it with null). A rune already in another socket swaps places. */
export function socketRune(save: SaveState, slot: number, id: string | null, hero: HeroId = save.loadout.hero): SaveState {
  const cur = socketed(save, hero);
  if (slot < 0 || slot >= cur.length || (id && !ownsRune(save, id)) || cur[slot] === id) return save;
  const next = cur.slice();
  const at = id ? next.indexOf(id) : -1;
  if (at >= 0) next[at] = next[slot];
  next[slot] = id;
  return withSockets(save, hero, next);
}

// ---------------------------------------------------------------- Power

/** Power is shown on this scale everywhere (a starter weapon is about 1,000). */
export const POWER_SCALE = 100;
/** Share of weapon Power a rune adds, in percent, at level 1 and level 5. Three maxed top runes stay near +12%. */
export const RUNE_POWER: Readonly<Record<Rarity, readonly [number, number]>> = {
  common: [0.8, 1.8], rare: [1.3, 2.5], epic: [1.8, 3.2], legendary: [2.4, 3.8], mythic: [3, 4.4],
};
export const RUNE_SET_POWER = { pair: 0.5, trio: 1 } as const;
export const runePowerPct = (r: RuneDef, level: number): number => { const [a, b] = RUNE_POWER[r.rarity]; return a + ((b - a) * (lvl(level) - 1)) / (RUNE_MAX_LEVEL - 1); };

const masteryX = (pts: number): number => { let l = 0; for (const t of MASTERY_THRESHOLDS) if (pts >= t) l++; return MASTERY_MULTIPLIERS[l] ?? 1; };
/** A weapon's Power with its mastery, on the shown scale. */
export function shownWeaponPower(save: Pick<SaveState, 'mastery'>, weaponId: string): number {
  const w = getWeapon(weaponId);
  return w ? Math.round(w.baseAttack * (FAMILY_POWER[w.family] ?? 1) * masteryX(save.mastery[weaponId] ?? 0) * POWER_SCALE) : 0;
}
export interface PowerRow { key: 'weapon' | 'mastery' | 'rune' | 'set'; id?: string; label: string; value: number }
export interface LoadoutPower { total: number; weapon: number; runes: number; rows: PowerRow[] }
/** Total Power of a loadout and where it comes from. `runes` overrides the sockets (for "what if" previews). */
/** Runes add their share of a starter weapon's Power, so their number never moves when the weapon changes. */
const RUNE_POWER_BASE = 1000;

export function loadoutPower(save: SaveState, o: { hero?: HeroId; weapon?: string; runes?: ReadonlyArray<string | null> } = {}): LoadoutPower {
  const wid = o.weapon ?? save.loadout.weapon;
  const w = getWeapon(wid);
  const full = shownWeaponPower(save, wid);
  const base = shownWeaponPower({ mastery: {} }, wid);
  const rows: PowerRow[] = [{ key: 'weapon', id: wid, label: w?.name ?? 'Weapon', value: base }];
  if (full > base) rows.push({ key: 'mastery', label: 'Weapon mastery', value: full - base });
  const ids = o.runes ?? socketed(save, o.hero ?? save.loadout.hero);
  let runes = 0;
  for (const id of ids) {
    const r = getRune(id);
    if (!r) continue;
    const v = Math.round((RUNE_POWER_BASE * runePowerPct(r, runeLevel(save, r.id) || 1)) / 100);
    runes += v;
    rows.push({ key: 'rune', id: r.id, label: r.name, value: v });
  }
  for (const s of runeSets(ids)) {
    const v = Math.round((RUNE_POWER_BASE * (s.count >= 3 ? RUNE_SET_POWER.trio : RUNE_SET_POWER.pair)) / 100);
    runes += v;
    rows.push({ key: 'set', label: `${RUNE_ELEMENT_NAME[s.element]} set`, value: v });
  }
  return { total: full + runes, weapon: full, runes, rows };
}

/** The strongest socket set the player owns (by Power, set bonuses included). */
export function bestSockets(save: SaveState, hero: HeroId = save.loadout.hero): Array<string | null> {
  const n = socketCount(save);
  const cur = socketed(save, hero);
  const pool = ownedRunes(save).map((r) => ({ r, p: runePowerPct(r, runeLevel(save, r.id)) })).sort((a, b) => b.p - a.p);
  let best: string[] = [], top = -1;
  const total = (ids: string[]) => ids.reduce((a, id) => a + pool.find((x) => x.r.id === id)!.p, 0)
    + runeSets(ids).reduce((a, s) => a + (s.count >= 3 ? RUNE_SET_POWER.trio : RUNE_SET_POWER.pair), 0);
  const walk = (from: number, ids: string[]) => {
    if (ids.length === Math.min(n, pool.length)) { const t = total(ids); if (t > top + 1e-9) { top = t; best = ids.slice(); } return; }
    for (let i = from; i < pool.length; i++) walk(i + 1, [...ids, pool[i].r.id]);
  };
  walk(0, []);
  if (total(cur.filter((x): x is string => !!x)) >= top - 1e-9) return cur;
  // runes that stay keep their socket
  const out: Array<string | null> = cur.map((id) => (id && best.includes(id) ? id : null));
  for (const id of best) if (!out.includes(id)) out[out.indexOf(null)] = id;
  return out;
}
export function autoSocket(save: SaveState, hero: HeroId = save.loadout.hero): SaveState {
  const best = bestSockets(save, hero), cur = socketed(save, hero);
  return best.some((id, i) => id !== cur[i]) ? withSockets(save, hero, best) : save;
}

// ---------------------------------------------------------------- temper

/** Tokens per hammer strike when tempering from level 1, 2, 3 and 4 (three strikes per level). */
export const TEMPER_STRIKE: Readonly<Record<Rarity, readonly [number, number, number, number]>> = {
  common: [4, 6, 9, 12], rare: [6, 9, 13, 18], epic: [9, 13, 18, 25], legendary: [13, 18, 26, 35], mythic: [18, 26, 36, 48],
};
export const TEMPER_STRIKES = 3;
export interface TemperCost { level: number; maxed: boolean; perStrike: number; copies: number; tokens: number; free: boolean; affordable: boolean }
export function temperCost(save: SaveState, id: string): TemperCost {
  const r = getRune(id);
  const level = runeLevel(save, id);
  if (!r || !level || level >= RUNE_MAX_LEVEL) return { level, maxed: level >= RUNE_MAX_LEVEL, perStrike: 0, copies: 0, tokens: 0, free: false, affordable: false };
  const free = !!runesOf(save).free;
  const perStrike = TEMPER_STRIKE[r.rarity][level - 1];
  const copies = free ? 0 : Math.min(TEMPER_STRIKES, runeCopies(save, id));
  const tokens = free ? 0 : (TEMPER_STRIKES - copies) * perStrike;
  return { level, maxed: false, perStrike, copies, tokens, free, affordable: save.tokens >= tokens };
}
export function temper(save: SaveState, id: string): { save: SaveState; ok: boolean; from: number; to: number; tokens: number; copies: number } {
  const c = temperCost(save, id);
  if (!c.level || c.maxed || !c.affordable) return { save, ok: false, from: c.level, to: c.level, tokens: 0, copies: 0 };
  const r = runesOf(save);
  const { free: _used, ...rest } = r;
  const own = { ...r.own, [id]: { lv: c.level + 1, n: runeCopies(save, id) - c.copies } };
  return { save: { ...put(save, { ...rest, own }), tokens: save.tokens - c.tokens }, ok: true, from: c.level, to: c.level + 1, tokens: c.tokens, copies: c.copies };
}

// ---------------------------------------------------------------- gaining runes

export const RUNE_WEIGHTS: Readonly<Record<Rarity, number>> = { common: 46, rare: 34, epic: 16, legendary: 3.7, mythic: 0.3 };
export const RUNE_WEIGHTS_HIGH: Readonly<Record<Rarity, number>> = { common: 0, rare: 56, epic: 34, legendary: 9, mythic: 1 };
/** Chance that a chest also holds a rune (its own roll; the item odds do not change). */
export const CHEST_RUNE_CHANCE = { normal: 0.16, epic: 0.4, vault: 1 } as const;
export const CAST_PRICE = 60;
/** A cast is Epic or better at the latest every CAST_PITY casts. */
export const CAST_PITY = 10;

const hash = (s: string): number => { let x = 0x811c9dc5; for (let i = 0; i < s.length; i++) x = Math.imul(x ^ s.charCodeAt(i), 0x01000193) >>> 0; return x >>> 0; };
/** Pick a rune: rarity first, then a rune of it. `fresh` prefers one the player does not own. */
export function rollRune(save: SaveState, seed: number, weights: Readonly<Record<Rarity, number>> = RUNE_WEIGHTS, fresh = false): RuneDef {
  const rng = createPrng(seed);
  const sum = RUNE_RARITIES.reduce((a, r) => a + weights[r], 0);
  let roll = rng.next() * sum;
  let rarity: Rarity = 'common';
  for (const r of RUNE_RARITIES) { if (weights[r] <= 0) continue; rarity = r; roll -= weights[r]; if (roll < 0) break; }
  let pool = RUNES.filter((r) => r.rarity === rarity);
  if (fresh) { const f = pool.filter((r) => !ownsRune(save, r.id)); if (f.length) pool = f; }
  return pool[rng.int(pool.length)];
}

/** Add one rune: a new one starts at level 1, a duplicate becomes a spare copy. */
export function grantRune(save: SaveState, id: string, source: string): { save: SaveState; gain: RuneGain } {
  const def = getRune(id)!;
  const r = runesOf(save);
  const had = r.own[id];
  const own = { ...r.own, [id]: had ? { lv: lvl(had.lv), n: Math.max(0, had.n) + 1 } : { lv: 1, n: 0 } };
  const fresh = had ? r.fresh : [...(r.fresh ?? []).filter((x) => x !== id), id];
  return { save: put(save, { ...r, own, ...(fresh ? { fresh } : {}), got: (r.got ?? 0) + 1 }), gain: { id, rarity: def.rarity, isNew: !had, copies: own[id].n, source } };
}

/** A rune from a one-time source: paid once per key. */
export function grantRuneOnce(save: SaveState, key: string, source: string, o: { id?: string; weights?: Readonly<Record<Rarity, number>>; fresh?: boolean } = {}): { save: SaveState; gain: RuneGain | null } {
  const r = runesOf(save);
  if (r.paid?.includes(key)) return { save, gain: null };
  const id = o.id ?? rollRune(save, mixSeed(save.rngSeed >>> 0, hash(key)), o.weights ?? RUNE_WEIGHTS, o.fresh ?? true).id;
  const g = grantRune(put(save, { ...r, paid: [...(r.paid ?? []), key] }), id, source);
  return g;
}

/** Missions whose first clear pays a rune: x-6 (the elite) and x-8 (the boss, Rare or better from chapter 2). */
export const runeMissions = (): string[] => CHAPTERS.flatMap((c) => (c.id === 1 ? [`c${c.id}m8`] : [`c${c.id}m6`, `c${c.id}m8`]));
export const missionPaysRune = (missionId: string): boolean => runeMissions().includes(missionId);

/**
 * Pay every rune the campaign owes. Called when a mission is completed and once at start-up, so a save from before the Forge finds the runes of
 * the missions it already cleared. The first rune opens the Forge, is always the same one, and comes with one free temper.
 */
export function syncRunes(save: SaveState): { save: SaveState; gains: RuneGain[] } {
  let s = save;
  const gains: RuneGain[] = [];
  for (const m of runeMissions()) {
    if (!isMissionCleared(s, m) || runesOf(s).paid?.includes(`m:${m}`)) continue;
    const first = m === FORGE_MISSION;
    const g = grantRuneOnce(s, `m:${m}`, 'mission', first ? { id: FIRST_RUNE } : { weights: m.endsWith('m8') ? RUNE_WEIGHTS_HIGH : RUNE_WEIGHTS });
    s = g.save;
    if (g.gain) gains.push(g.gain);
    if (first) s = put(s, { ...runesOf(s), free: true });
  }
  return { save: s, gains };
}

/** The separate rune slot of a chest (after the item roll). Closed until the Forge is open. */
export function chestRune(save: SaveState, kind: 'normal' | 'epic' | 'vault', seed: number): { save: SaveState; gain: RuneGain | null } {
  if (!forgeOpen(save)) return { save, gain: null };
  const s = mixSeed(seed >>> 0, 0x52554e45);
  if (createPrng(s).next() >= CHEST_RUNE_CHANCE[kind]) return { save, gain: null };
  const r = rollRune(save, mixSeed(s, 1), kind === 'normal' ? RUNE_WEIGHTS : RUNE_WEIGHTS_HIGH);
  return grantRune(save, r.id, 'chest');
}

/** Cast a random rune for tokens. */
export function castRune(save: SaveState): { save: SaveState; gain: RuneGain | null } {
  if (!forgeOpen(save) || save.tokens < CAST_PRICE) return { save, gain: null };
  const r = runesOf(save);
  const pity = (r.dry ?? 0) >= CAST_PITY - 1;
  const w = pity ? { ...RUNE_WEIGHTS, common: 0, rare: 0 } : RUNE_WEIGHTS;
  const def = rollRune(save, mixSeed(mixSeed(save.rngSeed >>> 0, 0xca57), save.nextTx), w);
  const high = def.rarity !== 'common' && def.rarity !== 'rare';
  const paid: SaveState = { ...put(save, { ...r, dry: high ? 0 : (r.dry ?? 0) + 1 }), tokens: save.tokens - CAST_PRICE, nextTx: save.nextTx + 1 };
  return grantRune(paid, def.id, 'cast');
}

// ---------------------------------------------------------------- badges

export const freshRunes = (save: Pick<SaveState, 'runes'>): string[] => (runesOf(save).fresh ?? []).filter((id) => !!getRune(id));
export function markRuneSeen(save: SaveState, id: string): SaveState {
  const r = runesOf(save);
  return r.fresh?.includes(id) ? put(save, { ...r, fresh: r.fresh.filter((x) => x !== id) }) : save;
}
export function finishForgeIntro(save: SaveState): SaveState { const r = runesOf(save); return r.intro ? save : put(save, { ...r, intro: true }); }
export const needsForgeIntro = (save: SaveState): boolean => forgeOpen(save) && !runesOf(save).intro && Object.keys(runesOf(save).own).length > 0;
/** A temper paid entirely by copies (or the free one): worth a badge, never a token spend the player did not ask for. */
export const freeTemper = (save: SaveState, id: string): boolean => { const c = temperCost(save, id); return !!c.level && !c.maxed && c.tokens === 0; };
/** Something is waiting at the Forge: a new rune, an empty socket with a rune to put in it, or a free temper. */
export function forgeWaiting(save: SaveState): number {
  if (!forgeOpen(save)) return 0;
  const socketsLeft = Math.min(socketed(save).filter((x) => !x).length, ownedRunes(save).length - socketed(save).filter((x) => !!x).length);
  return freshRunes(save).length + Math.max(0, socketsLeft) + ownedRunes(save).filter((r) => freeTemper(save, r.id)).length;
}
