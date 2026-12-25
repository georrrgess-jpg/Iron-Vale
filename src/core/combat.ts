/**
 * IRONVALE — deterministic combat state machine.
 *
 * Every action takes a CombatState and returns a NEW state plus ordered CombatEvents.
 * States are plain JSON (save after every committed action). On an invalid action the
 * original state is returned unchanged with `error` set and no events.
 *
 * Turn flow (CombatPhase):
 *   placement --(3rd piece)--> strikeCue (if strike units > 0)
 *                            \-> defenseCue (zero-clear tray, intent damage > 0)
 *                            \-> enemyResolve (zero-clear tray, zero-damage intent)
 *   strikeCue --beginStrike--> strike --resolveStrike--> victory | transition (interrupted)
 *                                                     | defenseCue | enemyResolve
 *   defenseCue --beginDefense--> defense --resolveDefense--> transition | defeat
 *   enemyResolve --resolveDefense(state, ctx, [])--> transition | defeat
 *   transition --endTurn--> placement | jam | defeat
 *   placement/jam: no remaining piece fits -> jam (ability first, else one Breakout) or defeat
 * resolveStrike/resolveDefense also accept the cue phase directly (beginX is optional).
 */
import {
  BOARD_CELLS,
  BOARD_SIZE,
  type ClearEvent,
  type CombatEvent,
  type CombatState,
  type EncounterDef,
  type EncounterMechanic,
  type GemKind,
  type HeroId,
  type Intent,
  type TimingGrade,
  type TurnBank,
  type WeaponDef,
  type WeaponFamily,
} from './types';
import {
  GUARD_CAP,
  GUARD_PER_LINE,
  applyPlacement,
  area2x2,
  boardFromCells,
  canPlace,
  emptyCount,
  fitsAnywhere,
  lineUnits,
  placementCells,
  validAnchors,
} from './board';
import { dealTray, generateStartLayout, type DealMemory, type DealResult } from './solver';
import { getShape, NYX_BAR_SHAPE_ID } from './pieces';
import { pick, seedState, shuffle } from './rng';
import { GUARD_REDUCTION, STRIKE_MULT } from './timing';
import { LANCE_EDGE_BREAK, MAUL_BONUS_GUARD, WARDEN_BANK_MAX, WARDEN_PERFECT_UNITS, WARDEN_STRONG_GUARD } from './balance';
import { abilityCooldown, applyTurnMods, clearPerks, perfectGuardHealOf, perfectHealOf, strikeFactor, type CombatMods } from './mods';
import { FAMILY_POWER } from './balance';
import {
  BULWARK_GUARD, BULWARK_HEAL, ELEMENTS, ELEMENT_IDS, ELEMENT_MAX, REACTIONS, SHATTER_BREAK, SHATTER_UNITS, WILDFIRE_MULT,
  countElements, elementGain, freshElements, mergeMods, reactionOf, surgeEffect, surgeMult, surgeText, weaponMods,
  type ArenaTwist, type ElementId, type FoeStatus, type FoeStatusId, type SurgeEffect,
} from './elements';
import {
  GALE_STRIKES, GALE_UNITS, MOONFALL_ROWS, MOUNTAIN_REFLECT, POUNCE_MULT, TUSK_UNITS, ULT_PER_LINE, ULT_PER_PERFECT, VERDICT_UNITS,
  addUlt, startUlt, ultPowerOf, ultReady,
} from './ultimates';

export { LANCE_EDGE_BREAK, MAUL_BONUS_GUARD, WARDEN_BANK_MAX, WARDEN_PERFECT_UNITS, WARDEN_STRONG_GUARD };

// ---------------------------------------------------------------- constants

export const ABILITY_COOLDOWN = 4;
export const BRACE_GUARD = 6;
export const SHELL_GUARD = 8;
export const KITE_TIMING_WIDEN = 0.4;
/** Sable's Rimelance: Attack and armor break banked for this turn's strike. */
export const RIME_UNITS = 2;
export const VELA_MAX_REMOVALS = 2;
export const ARMOR_HP_FACTOR = 0.8;
export const SHIELDED_FACTOR = 0.5;
export const BREAKOUT_HP_FRACTION = 0.15;
export const BURN_DAMAGE = 2;
export const BURN_TURNS = 2;
export const SEAL_COOLDOWN = 2;
export const RESERVED_CAP = 2;
export const HAMMER_MAX_CHARGES = 1;
export const BOW_MIN_EMPTY = 32;
export const DAWN_HEAL = 2;
/** Brann's Ward on an attack with no status: this share of its damage is prevented. */
export const WARD_BLOCK = 0.35;
/** Placement streak: every `every`-th consecutive tray finished with a clear (3rd, 6th, ...) adds +`bonus` Attack. */
export const STREAK = { every: 4, bonus: 1 };
/** Combo: Attack added when the n-th consecutive placement of a tray clears (index = combo count). Any weapon. */
export const COMBO_UNITS: number[] = [0, 0, 0, 1];
/** Board clear: a placement that leaves all 64 cells empty adds this much Attack. */
export const BOARD_CLEAR_UNITS = 3;
/** Gem: +Attack when the line through it clears. Heart: HP healed. */
export const GEM_UNITS = 1;
export const HEART_HEAL = 6;
/** A Heart (instead of a Gem) is offered only while the hero is below this share of max HP. */
export const HEART_BELOW = 0.75;
/** Stones never drop where they would leave a line with more than this many occupied cells. */
export const STONE_LINE_MAX = 6;

export interface CombatContext {
  encounter: EncounterDef;
  /** equipped weapon definition (state.weapon is its id) */
  weapon: WeaponDef;
  /** mastery attack multiplier (1, 1.03, 1.06, 1.10); default 1 */
  attackMultiplier?: number;
  /** run-only modifiers (Belfry boons, see mods.ts); absent in campaign fights */
  mods?: CombatMods;
}

export interface CreateCombatOptions {
  hero: HeroId;
  weapon: WeaponDef;
  maxHp: number;
  /** carried HP (defaults to maxHp) */
  hp?: number;
  seed: number;
  /** Mastery opening perks (campaign fights only): bonus guard and banked Attack on turn 1 */
  openingGuard?: number;
  openingUnits?: number;
  /** run-only modifiers applied to turn 1 (later turns read CombatContext.mods in endTurn) */
  mods?: CombatMods;
  /** dealer help 0..1 (consecutive losses on this mission): friendlier trays; stored on the state for resume */
  dealHelp?: number;
  /** ultimate meter carried from the previous fight of the mission (0..100) */
  ult?: number;
}

export interface ActionResult {
  state: CombatState;
  events: CombatEvent[];
  /** set when the action was rejected; `state` is then the unchanged input */
  error?: string;
}

export interface AbilityArgs {
  /** Vela: 1–2 occupied cell indices to remove */
  cells?: number[];
  /** Nyx: tray slot (0..2) of an unplaced piece to replace */
  slot?: number;
}

export const HERO_ABILITY: Readonly<Record<HeroId, { id: 'brace' | 'shell' | 'focus' | 'lantern' | 'ward' | 'swap' | 'rime'; label: string }>> = {
  garrick: { id: 'brace', label: 'Brace' },
  bast: { id: 'shell', label: 'Shell' },
  kite: { id: 'focus', label: 'Focus' },
  vela: { id: 'lantern', label: 'Lantern' },
  brann: { id: 'ward', label: 'Ward' },
  nyx: { id: 'swap', label: 'Swap' },
  sable: { id: 'rime', label: 'Rimelance' },
};

// ---------------------------------------------------------------- helpers

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

function reject(state: CombatState, error: string): ActionResult {
  return { state, events: [], error };
}

export function freshBank(): TurnBank {
  return {
    strikeUnits: 0,
    guard: 0,
    abilityGuard: 0,
    armorBreak: 0,
    clears: [],
    placements: 0,
    chain: 0,
    spearRow: false,
    spearCol: false,
    spearAwarded: false,
    timingWiden: 0,
    perkUnits: 0,
    bonusGuard: 0,
    lanceUsed: false,
    maulUsed: false,
    combo: 0,
  };
}

/** Armor still stands (break points would count). */
function isArmored(s: CombatState): boolean {
  const e = s.enemy;
  return e.maxArmor > 0 && !e.armorBroken && e.armor > 0;
}

/** Outermost line: row 0 or 7, or column 0 or 7. */
function touchesEdge(rows: readonly number[], cols: readonly number[]): boolean {
  const last = BOARD_SIZE - 1;
  return rows.includes(0) || rows.includes(last) || cols.includes(0) || cols.includes(last);
}

/**
 * Oathblade strike units banked by an enemy response (lead decision, Dec 9): a guard graded Perfect banks
 * 1 Attack, or 2 when this turn's natural guard (from clears; no Brace, no bonus guard) was at least 6.
 * Good or Miss banks nothing; a response with no guard prompt (0-damage intent, empty grades) banks nothing.
 * Two-pulse attacks: one Perfect pulse is enough (each response banks at most once).
 */
export function wardenBankFor(grades: readonly TimingGrade[], naturalGuardValue: number): number {
  if (!grades.includes('perfect')) return 0;
  return naturalGuardValue >= WARDEN_STRONG_GUARD ? WARDEN_BANK_MAX : WARDEN_PERFECT_UNITS;
}

// ---------------------------------------------------------------- elements and ultimates

/** Weapon affinity + run / rune mods: what every element and ultimate rule reads. */
export function modsOf(ctx: Pick<CombatContext, 'weapon' | 'mods'>): CombatMods | undefined {
  return mergeMods(weaponMods(ctx.weapon), ctx.mods);
}

/** Weapon power: ATK x family factor x mastery, so a surge or ultimate is worth the same with every weapon family. */
export function elementPower(ctx: Pick<CombatContext, 'weapon' | 'attackMultiplier'>): number {
  return ctx.weapon.baseAttack * (FAMILY_POWER[ctx.weapon.family] ?? 1) * (ctx.attackMultiplier ?? 1);
}

export const elementsOn = (enc: Pick<EncounterDef, 'elements'>): boolean => !!enc.elements;
export const ultOn = (enc: Pick<EncounterDef, 'ult'>): boolean => !!enc.ult;

/** Arena rule of the current boss phase, or null. */
export function arenaOf(enc: EncounterDef, phase: number): ArenaTwist | null {
  return enc.enemy.boss?.phases[phase]?.arena ?? null;
}
/** The element the foe is weak to right now (a boss arena can move it). */
export function weaknessOf(enc: EncounterDef, phase: number): ElementId | null {
  return arenaOf(enc, phase)?.weak ?? enc.enemy.weak ?? null;
}
/** Exact numbers of a surge in this fight right now (HUD, sheets, sim). */
export function surgeNow(s: CombatState, ctx: CombatContext, id: ElementId): SurgeEffect {
  const arena = arenaOf(ctx.encounter, s.enemy.phase), weak = weaknessOf(ctx.encounter, s.enemy.phase);
  return surgeEffect(id, elementPower(ctx), surgeMult(modsOf(ctx), id, weak, arena), weak === id, arena?.resist === id);
}

export function foeStatus(s: CombatState, id: FoeStatusId): FoeStatus | undefined {
  return s.enemy.statuses?.find((x) => x.id === id);
}
/** The foe loses its move this turn (Freeze, Tusk Charge, or an interrupted swing). */
export function foeLosesMove(s: CombatState): boolean {
  return s.interruptedThisTurn || !!foeStatus(s, 'frozen') || !!foeStatus(s, 'stunned');
}
function setFoeStatus(s: CombatState, st: FoeStatus, events: CombatEvent[]): void {
  const list = (s.enemy.statuses ??= []);
  const cur = list.find((x) => x.id === st.id);
  if (cur) { cur.turns = Math.max(cur.turns, st.turns); cur.amount = Math.max(cur.amount, st.amount); }
  else list.push(st);
  events.push({ type: 'foeStatus', id: st.id, on: true });
}
function dropFoeStatus(s: CombatState, id: FoeStatusId, events: CombatEvent[]): void {
  if (!foeStatus(s, id)) return;
  s.enemy.statuses = s.enemy.statuses!.filter((x) => x.id !== id);
  events.push({ type: 'foeStatus', id, on: false });
}
/** Chill lowers the announced attack itself, so every reader (HUD, guard sheet, cover check) sees one true number. */
function chillIntent(s: CombatState): void {
  const c = foeStatus(s, 'chill'), it = s.enemy.intent;
  if (!c) return;
  const from = s.enemy.chilledFrom ?? it.damage;
  if (from <= 0) return;
  s.enemy.chilledFrom = from;
  it.damage = Math.max(1, Math.round(from * (1 - c.amount)));
}

function gainUlt(s: CombatState, ctx: CombatContext, points: number, events: CombatEvent[]): void {
  if (!ultOn(ctx.encounter) || points <= 0) return;
  const was = ultReady(s.ult);
  s.ult = addUlt(s.ult, points, modsOf(ctx));
  if (!was && ultReady(s.ult)) events.push({ type: 'ultReady' });
}

/** An element is ready: its Attack or Guard goes into the bank at once, the rest waits for the strike. */
function readySurge(s: CombatState, ctx: CombatContext, id: ElementId, events: CombatEvent[]): void {
  const list = (s.bank.surges ??= []);
  if (list.some((x) => x.element === id)) return;
  const e = surgeNow(s, ctx, id);
  list.push(e);
  if (e.units > 0) addPerk(s, events, 'trait', e.units, `${ELEMENTS.storm.name} surge: +${e.units} Attack`);
  if (e.guard > 0) s.bank.surgeGuard = (s.bank.surgeGuard ?? 0) + e.guard;
  const extra = Math.round(ctx.mods?.surgeUnits?.[id] ?? 0); // runes: every surge of this element also banks Attack
  if (extra > 0) addPerk(s, events, 'trait', extra, `${ELEMENTS[id].name} rune: +${extra} Attack`);
  if (list.length >= 2 && !s.bank.reaction) {
    const r = reactionOf(list[0].element, id);
    if (r) {
      s.bank.reaction = r;
      if (r === 'shatter') {
        if (isArmored(s)) { s.bank.armorBreak += SHATTER_BREAK; events.push({ type: 'perk', source: 'trait', units: 0, label: `${REACTIONS.shatter.name}: +${SHATTER_BREAK} armor break` }); }
        else addPerk(s, events, 'trait', SHATTER_UNITS, `${REACTIONS.shatter.name}: +${SHATTER_UNITS} Attack`);
      }
      if (r === 'bulwark') s.bank.surgeGuard = (s.bank.surgeGuard ?? 0) + BULWARK_GUARD;
      events.push({ type: 'reactionReady', id: r });
    }
  }
}

/** Charge the meters from cleared tiles, then ready every full one. `boardBefore` still holds the tiles. */
function chargeFrom(s: CombatState, ctx: CombatContext, boardBefore: ArrayLike<number>, cells: readonly number[], events: CombatEvent[]): void {
  if (!elementsOn(ctx.encounter)) return;
  const st = (s.elements ??= freshElements());
  const n = countElements(boardBefore, cells);
  const mods = modsOf(ctx), arena = arenaOf(ctx.encounter, s.enemy.phase);
  const gains: Partial<Record<ElementId, number>> = {};
  for (const id of ELEMENT_IDS) {
    if (n[id] <= 0) continue;
    const g = Math.round(n[id] * elementGain(mods, id, arena) * 10) / 10;
    gains[id] = g;
    st.charge[id] = Math.round((st.charge[id] + g) * 10) / 10;
  }
  const filled: ElementId[] = [];
  const at = events.length;
  for (const id of ELEMENT_IDS) {
    if (st.charge[id] < ELEMENT_MAX) continue;
    if (s.bank.surges?.some((x) => x.element === id)) { st.charge[id] = Math.min(ELEMENT_MAX, st.charge[id]); continue; }
    st.charge[id] = Math.min(ELEMENT_MAX, Math.round((st.charge[id] - ELEMENT_MAX) * 10) / 10);
    filled.push(id);
    readySurge(s, ctx, id, events);
  }
  if (Object.keys(gains).length || filled.length) events.splice(at, 0, { type: 'charge', gains, filled });
}

/** Take HP off the foe (strike, Burn, ultimate, reflect). Always follow with checkFoe. */
function hurtFoe(s: CombatState, damage: number): void {
  s.enemy.hp = Math.max(0, s.enemy.hp - Math.max(0, damage));
}
/** Everything that depends on the foe's HP: death (phase 'victory', returns true), Enrage, queued boss phases. */
function checkFoe(s: CombatState, ctx: CombatContext, events: CombatEvent[]): boolean {
  const e = s.enemy;
  if (e.hp <= 0) {
    s.phase = 'victory';
    endEncounter(s);
    events.push({ type: 'enemyDefeated' });
    return true;
  }
  // Enrage: the first hit that takes the foe to the threshold; the announced move keeps its number, the next ones hit harder
  const rage = ctx.encounter.enemy.enrage;
  if (rage && !e.enraged && e.hp <= rage.at * e.maxHp) {
    e.enraged = true;
    e.nextIntent = nextIntentFor(ctx.encounter, e);
    events.push({ type: 'enrage', mult: rage.mult });
  }
  const boss = ctx.encounter.enemy.boss;
  if (boss) {
    const crossed = boss.thresholds.filter((t) => e.hp <= t * e.maxHp).length;
    const target = Math.min(crossed, boss.phases.length - 1);
    const current = e.pendingPhase ?? e.phase;
    if (target > current) {
      e.pendingPhase = target;
      e.nextIntent = nextIntentFor(ctx.encounter, e);
      events.push({ type: 'phaseQueued', phase: target, notice: boss.phases[target].notice });
    }
  }
  return false;
}

/** Where the turn goes once the hero has struck (or had nothing to strike with). */
function responsePhase(s: CombatState): CombatState['phase'] {
  if (foeLosesMove(s)) return 'transition';
  return s.enemy.intent.damage > 0 ? 'defenseCue' : 'enemyResolve';
}

/** Encounter end: an unused Warden bank never carries out of the encounter. */
function endEncounter(s: CombatState): void {
  s.wardenBank = null;
}

function getMechanic<K extends EncounterMechanic['kind']>(enc: EncounterDef, kind: K): Extract<EncounterMechanic, { kind: K }> | undefined {
  return enc.enemy.mechanics?.find((m) => m.kind === kind) as Extract<EncounterMechanic, { kind: K }> | undefined;
}

/** Intent pattern active in a boss phase (or the regular pattern). */
export function currentPattern(enc: EncounterDef, phase: number): Intent[] {
  const p = enc.enemy.boss?.phases[phase]?.pattern;
  if (p && p.length > 0) return p;
  return enc.enemy.pattern;
}

/** Ch5: shielded on even turns (turn 1 exposed), when the encounter has the 'shielded' mechanic. */
export function shieldedForTurn(enc: EncounterDef, turn: number): boolean {
  const m = getMechanic(enc, 'shielded');
  return !!m && turn % m.every === 0;
}

/**
 * Ch9: stance for a turn — 'rows' for the first `every` turns, then 'cols', alternating.
 * Deterministic from the turn number, so the UI can announce stanceForTurn(enc, turn + 1).
 * 'rows' stance: each naturally cleared row adds +1 strike unit (columns +0); 'cols' the opposite.
 */
export function stanceForTurn(enc: EncounterDef, turn: number): 'rows' | 'cols' | null {
  const m = getMechanic(enc, 'stance');
  if (!m) return null;
  const every = Math.max(1, m.every);
  return Math.floor((turn - 1) / every) % 2 === 0 ? 'rows' : 'cols';
}

function family(ctx: CombatContext): WeaponFamily {
  return ctx.weapon.family;
}

function isWeakened(s: CombatState): boolean {
  return s.statuses.some((x) => x.id === 'weaken');
}

/** Guard from natural clears this tray: 3 per line, capped at 9; halved (floored) while weakened. */
export function guardForLines(lines: number, weakened: boolean): number {
  const g = Math.min(GUARD_CAP, lines * GUARD_PER_LINE);
  return weakened ? Math.floor(g / 2) : g;
}

function trayLines(bank: TurnBank): number {
  return bank.clears.reduce((n, c) => n + c.rows.length + c.cols.length, 0);
}

function removeThornsAt(s: CombatState, cells: number[]): void {
  if (cells.length === 0) return;
  s.thorns = s.thorns.filter((t) => !cells.includes(t.index));
}

/** Cells emptied by an ability or Breakout lose their stone (a gem stays in its socket). */
function removeStonesAt(s: CombatState, cells: number[]): void {
  if (!s.stones?.length || cells.length === 0) return;
  s.stones = s.stones.filter((t) => !cells.includes(t.index));
}

/** Whole stones (hp 2): occupied cells a clear only cracks. Passed to the dealer so its solver models them exactly. */
export function wholeStones(s: Pick<CombatState, 'stones'>): number[] {
  return (s.stones ?? []).filter((t) => t.hp === 2).map((t) => t.index);
}

function lineCount(board: ArrayLike<number>, i: number): { row: number; col: number } {
  const r = Math.floor(i / BOARD_SIZE), c = i % BOARD_SIZE;
  let row = 0, col = 0;
  for (let k = 0; k < BOARD_SIZE; k++) { if (board[r * BOARD_SIZE + k] !== 0) row++; if (board[k * BOARD_SIZE + c] !== 0) col++; }
  return { row, col };
}

/** True if any unplaced piece fits somewhere on the board. */
export function hasMove(s: CombatState): boolean {
  return s.tray.some((p) => p !== null && fitsAnywhere(s.board, s.reserved, p.cells));
}

export function abilityReady(s: CombatState): boolean {
  return s.abilityCooldown === 0;
}

/** Abilities that can change board fit (Vela removals, Nyx swap). */
function abilityCanHelpJam(s: CombatState): boolean {
  if (!abilityReady(s)) return false;
  if (s.hero === 'vela') return s.board.some((c) => c !== 0);
  if (s.hero === 'nyx') return s.tray.some((p) => p !== null) && fitsAnywhere(s.board, s.reserved, getShape(NYX_BAR_SHAPE_ID).cells);
  return false;
}

/** Vela's Moonfall empties three rows, so a full meter always frees a jam. */
function ultCanHelpJam(s: CombatState): boolean {
  return s.hero === 'vela' && ultReady(s.ult) && s.board.some((c) => c !== 0);
}

/** 2×2 areas (top-left indices) whose Breakout would restore at least one legal placement. */
export function breakoutOptions(s: CombatState): number[] {
  const out: number[] = [];
  for (let i = 0; i < BOARD_CELLS; i++) {
    const area = area2x2(i);
    if (!area || !area.some((c) => s.board[c] !== 0)) continue;
    const b = s.board.slice();
    for (const c of area) b[c] = 0;
    if (s.tray.some((p) => p !== null && fitsAnywhere(b, s.reserved, p.cells))) out.push(i);
  }
  return out;
}

function enterJamOrDefeat(s: CombatState, events: CombatEvent[]): void {
  events.push({ type: 'jam' });
  if (abilityCanHelpJam(s) || ultCanHelpJam(s) || (!s.breakoutUsed && breakoutOptions(s).length > 0)) {
    s.phase = 'jam';
  } else {
    s.phase = 'defeat';
    endEncounter(s);
    events.push({ type: 'playerDefeated' });
  }
}

/** Number of legal anchors for each tray slot (0 for placed slots and for pieces with nowhere to go). */
export function legalPlacements(s: CombatState): number[] {
  return s.tray.map((p) => (p === null ? 0 : validAnchors(s.board, s.reserved, p.cells).length));
}

/**
 * Jam warning for the UI: 'high' when an unplaced piece has no legal anchor or the whole tray has <= 3 in total,
 * 'low' when some unplaced piece has <= 3, else 'none'.
 */
export function jamRisk(s: CombatState): 'none' | 'low' | 'high' {
  const open = legalPlacements(s).filter((_, i) => s.tray[i] !== null);
  if (open.length === 0) return 'none';
  const total = open.reduce((a, b) => a + b, 0);
  if (open.some((n) => n === 0) || total <= 3) return 'high';
  return open.some((n) => n <= 3) ? 'low' : 'none';
}

/** Called whenever placement could continue: switch to jam if no remaining piece fits. */
function checkJam(s: CombatState, events: CombatEvent[]): void {
  if (s.tray.every((p) => p === null)) return;
  if (!hasMove(s)) enterJamOrDefeat(s, events);
}

/**
 * Dealer memory rides on the combat state as an optional `dealMemory` field (old saves simply lack it:
 * the dealer then treats the fight as fresh). It is plain JSON so resume/replay stay deterministic.
 */
type WithDealMemory = CombatState & { dealMemory?: DealMemory };
const memoryOf = (s: CombatState): DealMemory | undefined => (s as WithDealMemory).dealMemory;

/**
 * Hex (intent): the fullest row that still has an empty socket is sealed for this tray (ties: the lower row).
 * Returns the row and its empty sockets, or null when no row qualifies.
 */
export function hexTarget(board: ArrayLike<number>): { row: number; cells: number[] } | null {
  let best: { row: number; cells: number[]; filled: number } | null = null;
  for (let r = 0; r < BOARD_SIZE; r++) {
    const cells: number[] = [];
    for (let c = 0; c < BOARD_SIZE; c++) if (board[r * BOARD_SIZE + c] === 0) cells.push(r * BOARD_SIZE + c);
    const filled = BOARD_SIZE - cells.length;
    if (cells.length === 0) continue;
    if (!best || filled > best.filled) best = { row: r, cells, filled };
  }
  return best ? { row: best.row, cells: best.cells } : null;
}

function chooseReservedAndDeal(s: CombatState, enc: EncounterDef, hex: number[] = []): { deal: DealResult; reserved: number[]; hexed: boolean } {
  const memory = memoryOf(s);
  const mech = getMechanic(enc, 'reserved');
  const want = mech && s.turn % Math.max(1, mech.every) === 0 ? Math.min(RESERVED_CAP, mech.count) : 0;
  const authored = enc.authoredTrays?.[s.turn - 1];
  const sticky = wholeStones(s);
  const help = s.dealHelp ?? 0;
  let rng = s.rngState;
  // Hazard first, then deal under it; a hazard that would force an unsolvable (or fallback)
  // tray is re-rolled, then reduced, so it can never create an unavoidable unsolvable tray.
  // A hexed row is tried first with the reserved-cell hazard, then alone, then dropped.
  for (const withHex of hex.length ? [true, false] : [false]) {
    const base = withHex ? hex : [];
    for (let count = want; count >= (withHex ? 0 : 1); count--) {
      for (let attempt = 0; attempt < (count === 0 ? 1 : 6); attempt++) {
        const empties: number[] = [];
        for (let i = 0; i < BOARD_CELLS; i++) if (s.board[i] === 0 && !base.includes(i)) empties.push(i);
        if (empties.length < count + 3) break;
        let order: number[];
        [order, rng] = shuffle(rng, empties);
        const reserved = [...base, ...order.slice(0, count)].sort((a, b) => a - b);
        const deal = dealTray({ board: s.board, reserved, rngState: rng, turn: s.turn, authored, memory, sticky, help });
        rng = deal.rngState;
        if (!deal.jam && deal.source !== 'fallback') return { deal, reserved, hexed: withHex };
      }
    }
  }
  const deal = dealTray({ board: s.board, reserved: [], rngState: rng, turn: s.turn, authored, memory, sticky, help });
  return { deal, reserved: [], hexed: false };
}

/** Gem spawn: an empty socket on a line that is 3-6 cells full (reachable, not trivial); fuller lines are likelier. */
function spawnGem(s: CombatState, enc: EncounterDef, events: CombatEvent[]): void {
  const cfg = enc.gems;
  if (!cfg) return;
  const gems = s.gems ?? [];
  const n = s.gemCount ?? 0;
  if (gems.length >= Math.max(1, cfg.max) || (s.turn - 1) % Math.max(1, cfg.every) !== 0) return;
  const cand: number[] = [];
  const stones = new Set((s.stones ?? []).map((t) => t.index));
  for (let i = 0; i < BOARD_CELLS; i++) {
    if (s.board[i] !== 0 || gems.some((g) => g.index === i) || stones.has(i)) continue;
    const { row, col } = lineCount(s.board, i);
    const best = Math.max(row >= 3 && row <= 6 ? row : 0, col >= 3 && col <= 6 ? col : 0);
    // weight by fullness: a 6-full line is three times as likely as a 3-full one
    for (let k = 0; k < best - 2; k++) cand.push(i);
  }
  if (cand.length === 0) return;
  let idx: number;
  [idx, s.rngState] = pick(s.rngState, cand);
  const kind: GemKind = cfg.hearts && s.hp < s.maxHp * HEART_BELOW ? 'heart' : 'gem';
  s.gems = [...gems, { index: idx, kind }];
  s.gemCount = n + 1;
  events.push({ type: 'gemSpawn', index: idx, kind });
}

/** Stones (intent): `count` whole stones on empty sockets whose row and column stay at most STONE_LINE_MAX full. */
function dropStones(s: CombatState, count: number, events: CombatEvent[]): void {
  const cells: number[] = [];
  for (let k = 0; k < count; k++) {
    const cand: number[] = [];
    for (let i = 0; i < BOARD_CELLS; i++) {
      if (s.board[i] !== 0 || (s.gems ?? []).some((g) => g.index === i)) continue;
      const { row, col } = lineCount(s.board, i);
      if (row + 1 > STONE_LINE_MAX || col + 1 > STONE_LINE_MAX) continue;
      cand.push(i);
    }
    if (cand.length === 0 || emptyCount(s.board) < 24) break;
    let idx: number;
    [idx, s.rngState] = pick(s.rngState, cand);
    s.board[idx] = STONE_COLOR;
    cells.push(idx);
  }
  if (!cells.length) return;
  s.stones = [...(s.stones ?? []), ...cells.map((index) => ({ index, hp: 2 as const }))];
  events.push({ type: 'stonesDrop', cells });
}
/** Stones are occupied cells; their tile colour is never shown (the stone art replaces it). */
export const STONE_COLOR = 4 as const;

const memory0Dry = (s: CombatState): number => memoryOf(s)?.dry ?? 0;

/** Per-turn setup after the intent is set: hazards, deal, jam check. */
function startTurn(s: CombatState, enc: EncounterDef, events: CombatEvent[]): void {
  s.enemy.shielded = shieldedForTurn(enc, s.turn);
  s.enemy.stance = stanceForTurn(enc, s.turn);

  const thorns = getMechanic(enc, 'thorns');
  if (thorns && s.turn % Math.max(1, thorns.every) === 0) {
    const candidates: number[] = [];
    for (let i = 0; i < BOARD_CELLS; i++) if (s.board[i] !== 0 && !s.thorns.some((t) => t.index === i)) candidates.push(i);
    if (candidates.length > 0) {
      let idx: number;
      [idx, s.rngState] = pick(s.rngState, candidates);
      s.thorns.push({ index: idx, deadline: s.turn + Math.max(1, thorns.deadline) - 1 });
    }
  }

  spawnGem(s, enc, events);
  const hex = s.enemy.intent.hex ? hexTarget(s.board) : null;
  const { deal, reserved, hexed } = chooseReservedAndDeal(s, enc, hex?.cells ?? []);
  s.rngState = deal.rngState;
  s.reserved = reserved;
  s.hexRow = hexed && hex ? hex.row : null;
  if (hexed && hex) events.push({ type: 'hex', row: hex.row, cells: hex.cells.slice() });
  s.tray = deal.tray;
  s.witness = deal.witness;
  (s as WithDealMemory).dealMemory = { last: deal.tray.map((p) => (p ? p.shapeId : '')), dry: memory0Dry(s) };
  s.phase = 'placement';
  events.push({ type: 'newTray', reserved: reserved.slice() });
  if (deal.jam) enterJamOrDefeat(s, events);
  else checkJam(s, events);
}

function intentAt(enc: EncounterDef, phase: number, index: number, enraged = false): Intent {
  const pat = currentPattern(enc, phase);
  if (pat.length === 0) return { name: 'Idle', damage: 0, hits: 1 };
  const it = clone(pat[index % pat.length]);
  const mult = enraged ? enc.enemy.enrage?.mult ?? 1 : 1;
  if (mult !== 1 && it.damage > 0) it.damage = Math.round(it.damage * mult);
  return it;
}

/** The intent that follows the current one: the queued boss phase's opener, else the next pattern step. */
export function nextIntentFor(enc: EncounterDef, e: Pick<CombatState['enemy'], 'phase' | 'pendingPhase' | 'intentIndex' | 'enraged'>): Intent {
  if (e.pendingPhase !== null) return intentAt(enc, e.pendingPhase, 0, !!e.enraged);
  return intentAt(enc, e.phase, e.intentIndex + 1, !!e.enraged);
}

// ---------------------------------------------------------------- create

/** Create an encounter: start layout (authored or seeded sparse), first intent, first validated tray. */
export function createCombat(encounter: EncounterDef, opts: CreateCombatOptions): CombatState {
  let rng = seedState(opts.seed);
  let board;
  if (encounter.startCells.length > 0) {
    board = boardFromCells(encounter.startCells);
  } else {
    const layout = generateStartLayout(rng);
    rng = layout.rngState;
    board = boardFromCells(layout.cells);
  }
  const e = encounter.enemy;
  const s: CombatState = {
    version: 1,
    seed: opts.seed,
    rngState: rng,
    turn: 1,
    phase: 'placement',
    board,
    thorns: [],
    reserved: [],
    tray: [null, null, null],
    hero: opts.hero,
    weapon: opts.weapon.id,
    hp: Math.min(opts.maxHp, opts.hp ?? opts.maxHp),
    maxHp: opts.maxHp,
    enemy: {
      id: e.id,
      hp: e.maxHp,
      maxHp: e.maxHp,
      armor: e.armor,
      maxArmor: e.armor,
      armorBroken: false,
      phase: 0,
      pendingPhase: null,
      intent: intentAt(encounter, 0, 0),
      intentIndex: 0,
      shielded: false,
      stance: null,
    },
    bank: freshBank(),
    hammerCharges: 0,
    abilityCooldown: 0,
    statuses: [],
    breakoutUsed: false,
    strikeGrade: null,
    guardGrades: [],
    interruptedThisTurn: false,
    bellBonusUsed: false,
    dawnHealUsed: false,
    wardenBank: null,
    stats: { perfectStrikes: 0, perfectGuards: 0, maxLinesOneTray: 0, maxLinesOnePlacement: 0, damageTaken: 0, turns: 1 },
    witness: null,
  };
  if ((opts.dealHelp ?? 0) > 0) s.dealHelp = Math.min(1, opts.dealHelp!);
  const mods = mergeMods(weaponMods(opts.weapon), opts.mods);
  if (elementsOn(encounter)) s.elements = freshElements(mods);
  if (ultOn(encounter)) { s.ult = startUlt(opts.ult, mods); if ((opts.ult ?? 0) > 0) s.ultIn = opts.ult; }
  s.enemy.nextIntent = nextIntentFor(encounter, s.enemy);
  startTurn(s, encounter, []);
  applyTurnMods(s.bank, opts.mods);
  // Mastery opening perks: first turn only (the bank is rebuilt every turn)
  if ((opts.openingGuard ?? 0) > 0) s.bank.bonusGuard = Math.max(s.bank.bonusGuard ?? 0, opts.openingGuard!);
  if ((opts.openingUnits ?? 0) > 0) { addUnits(s, opts.openingUnits!); }
  return s;
}

// ---------------------------------------------------------------- placement

function addUnits(s: CombatState, units: number): void {
  s.bank.strikeUnits += units;
  s.bank.armorBreak += units;
}

function addPerk(s: CombatState, events: CombatEvent[], source: WeaponFamily | 'trait', units: number, label: string): void {
  if (units > 0) {
    addUnits(s, units);
    s.bank.perkUnits += units;
    (s.bank.perkLog ??= []).push({ source, units, label });
  }
  events.push({ type: 'perk', source, units, label });
}

/** Mutating core of a placement (on an already-cloned state). Returns an error string or null. */
function placeCore(s: CombatState, ctx: CombatContext, slot: number, anchorIndex: number, events: CombatEvent[]): string | null {
  if (s.phase !== 'placement') return `cannot place in phase '${s.phase}'`;
  if (!Number.isInteger(slot) || slot < 0 || slot > 2) return 'invalid slot';
  const piece = s.tray[slot];
  if (!piece) return 'slot already placed';
  if (!canPlace(s.board, s.reserved, piece.cells, anchorIndex)) return 'piece does not fit there';

  const res = applyPlacement(s.board, s.reserved, piece.cells, anchorIndex, piece.color);
  // tiles as they stood with this piece down, before the clear (elements charge from their colours; stones never do)
  const boardFull = s.board.slice();
  for (const i of res.placed) boardFull[i] = piece.color;
  for (const st of s.stones ?? []) boardFull[st.index] = 0;
  // stones: a whole stone in a cleared line only cracks (it stays on the board); a cracked one clears
  const cracked: number[] = [];
  if (res.lines > 0 && s.stones?.length) {
    const gone = new Set(res.clearedCells);
    const kept: NonNullable<CombatState['stones']> = [];
    for (const st of s.stones) {
      if (!gone.has(st.index)) kept.push(st);
      else if (st.hp === 2) { kept.push({ index: st.index, hp: 1 }); res.board[st.index] = STONE_COLOR; cracked.push(st.index); }
    }
    s.stones = kept;
    if (cracked.length) res.clearedCells = res.clearedCells.filter((i) => !cracked.includes(i));
  }
  s.board = res.board;
  s.tray[slot] = null;
  const placementIndex = s.bank.placements;
  s.bank.placements++;
  events.push({ type: 'placed', slot, index: anchorIndex, cells: res.placed });
  removeThornsAt(s, res.clearedCells);
  if (cracked.length) events.push({ type: 'stoneCrack', cells: cracked });

  const fam = family(ctx);
  // sidegrade traits that replace their family perk (Keystone Maul: no hammer charge; Rampart: no row+column)
  const ownPerk = ctx.weapon.trait !== 'maul_two_line_guard' && ctx.weapon.trait !== 'lance_edge_break';
  if (res.lines > 0) {
    const clear: ClearEvent = { placementIndex, rows: res.rows, cols: res.cols, units: res.units };
    const guardBefore = s.bank.guard;
    s.bank.clears.push(clear);
    addUnits(s, res.units);
    s.bank.guard = guardForLines(trayLines(s.bank), isWeakened(s));
    events.push({
      type: 'cleared',
      rows: res.rows,
      cols: res.cols,
      cells: res.clearedCells,
      units: res.units,
      guard: s.bank.guard - guardBefore,
    });
    s.stats.maxLinesOnePlacement = Math.max(s.stats.maxLinesOnePlacement, res.lines);

    // ---- family perks: only from this natural ClearEvent
    if (fam === 'greatsword' && res.lines >= 2) {
      const factor = ctx.weapon.trait === 'rift_triple_break' ? 3 : 2;
      const extra = clear.units * (factor - 1);
      s.bank.armorBreak += extra;
      events.push({ type: 'perk', source: 'greatsword', units: 0, label: `Armor break ×${factor} (+${extra} break)` });
    }
    if (fam === 'twin') {
      s.bank.chain++;
      if (s.bank.chain >= 2) addPerk(s, events, 'twin', 1, `Chain ×${s.bank.chain}: +1 Attack`);
    }
    if (fam === 'hammer' && ownPerk && s.hammerCharges > 0 && !s.bank.hammerReleased) {
      s.bank.hammerReleased = true;
      const n = s.hammerCharges;
      s.hammerCharges = 0;
      addPerk(s, events, 'hammer', n, `Release ${n} charge${n > 1 ? 's' : ''}: +${n} Attack`);
      events.push({ type: 'hammerCharge', charges: 0 });
    }
    if (fam === 'spear' && ownPerk) {
      if (res.rows.length > 0) s.bank.spearRow = true;
      if (res.cols.length > 0) s.bank.spearCol = true;
      if (s.bank.spearRow && s.bank.spearCol && !s.bank.spearAwarded) {
        s.bank.spearAwarded = true;
        addPerk(s, events, 'spear', 1, 'Row and column: +1 Attack');
      }
    }
    // ---- master update sidegrade traits (stack order: docs/Ironvale_Game_Design.md "Perk stack order")
    const trait = ctx.weapon.trait;
    if (trait === 'lance_edge_break' && !s.bank.lanceUsed && isArmored(s) && touchesEdge(res.rows, res.cols)) {
      // added to this tray's break amount; resolved in the single armor calculation at strike time
      s.bank.lanceUsed = true;
      s.bank.armorBreak += LANCE_EDGE_BREAK;
      events.push({ type: 'perk', source: 'trait', units: 0, label: `Edge clear: +${LANCE_EDGE_BREAK} armor break` });
    }
    if (trait === 'maul_two_line_guard' && !s.bank.maulUsed && res.lines === 2) {
      s.bank.maulUsed = true;
      s.bank.bonusGuard = Math.min(MAUL_BONUS_GUARD, (s.bank.bonusGuard ?? 0) + MAUL_BONUS_GUARD);
      events.push({ type: 'perk', source: 'trait', units: 0, label: `Two lines: +${MAUL_BONUS_GUARD} bonus guard` });
    }
    if (s.wardenBank && s.wardenBank.turn === s.turn && s.wardenBank.units > 0) {
      const n = s.wardenBank.units;
      s.wardenBank = null;
      addPerk(s, events, 'trait', n, `Warden's bank: +${n} Attack`);
    }
    // ---- Boss Challenge cross rule (encounter rule, not a weapon perk)
    const cross = ctx.encounter.crossBonus ?? 0;
    if (cross > 0 && res.rows.length > 0 && res.cols.length > 0) addPerk(s, events, 'trait', cross, `Cross clear: +${cross} Attack`);
    // ---- ch9 stance (encounter rule, not a weapon perk)
    if (s.enemy.stance === 'rows' && res.rows.length > 0) addPerk(s, events, 'trait', res.rows.length, `Row stance: +${res.rows.length} Attack`);
    if (s.enemy.stance === 'cols' && res.cols.length > 0) addPerk(s, events, 'trait', res.cols.length, `Column stance: +${res.cols.length} Attack`);
    // ---- special cells: a gem or heart in a cleared line pays out (depth pass)
    if (s.gems?.length) {
      const gone = new Set(res.clearedCells);
      for (const g of s.gems.filter((x) => gone.has(x.index))) {
        if (g.kind === 'gem') {
          addPerk(s, events, 'trait', GEM_UNITS, `Gem: +${GEM_UNITS} Attack`);
          events.push({ type: 'gem', index: g.index, kind: 'gem', units: GEM_UNITS, heal: 0 });
        } else {
          const heal = Math.min(HEART_HEAL, s.maxHp - s.hp);
          s.hp += heal;
          events.push({ type: 'gem', index: g.index, kind: 'heart', units: 0, heal });
        }
      }
      s.gems = s.gems.filter((x) => !gone.has(x.index));
    }
    // ---- elements: cleared tiles charge their colour; a full meter is ready for this turn's strike
    chargeFrom(s, ctx, boardFull, res.clearedCells, events);
    gainUlt(s, ctx, ULT_PER_LINE * res.lines, events);
    // ---- combo: consecutive clearing placements this tray (any weapon; campaign encounters)
    s.bank.combo = (s.bank.combo ?? 0) + 1;
    const comboUnits = ctx.encounter.combo ? COMBO_UNITS[s.bank.combo] ?? 0 : 0;
    if (ctx.encounter.combo) events.push({ type: 'combo', n: s.bank.combo, units: comboUnits });
    if (comboUnits > 0) addPerk(s, events, 'trait', comboUnits, `Combo ×${s.bank.combo}: +${comboUnits} Attack`);
    // ---- board clear: nothing left on the board
    if (ctx.encounter.combo && BOARD_CLEAR_UNITS > 0 && emptyCount(s.board) === BOARD_CELLS) {
      addPerk(s, events, 'trait', BOARD_CLEAR_UNITS, `Board clear: +${BOARD_CLEAR_UNITS} Attack`);
      events.push({ type: 'boardClear', units: BOARD_CLEAR_UNITS });
    }
    // ---- run-only boons (mods.ts)
    for (const p of clearPerks(ctx.mods, res.lines, s.bank.clears.length === 1, isArmored(s))) {
      if (p.breakPts > 0) { s.bank.armorBreak += p.breakPts; events.push({ type: 'perk', source: 'trait', units: 0, label: p.label }); }
      if (p.units > 0) addPerk(s, events, 'trait', p.units, p.label);
    }
  } else {
    s.bank.combo = 0;
    if (fam === 'twin') s.bank.chain = 0;
    if (fam === 'hammer' && ownPerk) {
      s.hammerCharges = Math.min(HAMMER_MAX_CHARGES, s.hammerCharges + 1);
      events.push({ type: 'hammerCharge', charges: s.hammerCharges });
    }
  }

  if (s.tray.every((p) => p === null)) {
    // ---- tray end
    if (fam === 'bow' && s.bank.clears.length > 0 && emptyCount(s.board) >= BOW_MIN_EMPTY) {
      addPerk(s, events, 'bow', 1, 'Open field: +1 Attack');
    }
    s.bank.chain = 0;
    if (s.bank.clears.length > 0) {
      const prior = s.clearStreak ?? 0;
      if (STREAK.bonus > 0 && (prior + 1) % STREAK.every === 0) addPerk(s, events, 'trait', STREAK.bonus, `Streak ×${prior + 1}: +${STREAK.bonus} Attack`);
      s.clearStreak = prior + 1;
    } else s.clearStreak = 0;
    {
      const m = memoryOf(s);
      (s as WithDealMemory).dealMemory = { last: m?.last ?? [], dry: s.bank.clears.length > 0 ? 0 : (m?.dry ?? 0) + 1 };
    }
    s.stats.maxLinesOneTray = Math.max(s.stats.maxLinesOneTray, trayLines(s.bank));
    events.push({ type: 'trayDone', strikeUnits: s.bank.strikeUnits });
    if (s.bank.strikeUnits > 0) s.phase = 'strikeCue';
    else s.phase = responsePhase(s);
  }
  return null;
}

/** Place the piece in `slot` with its bounding-box top-left at `anchorIndex`. Slot consumed only if valid. */
export function place(state: CombatState, ctx: CombatContext, slot: number, anchorIndex: number): ActionResult {
  const s = clone(state);
  const events: CombatEvent[] = [];
  const err = placeCore(s, ctx, slot, anchorIndex, events);
  if (err) return reject(state, err);
  if (s.phase === 'placement') checkJam(s, events);
  return { state: s, events };
}

export interface PlacementPreview {
  valid: boolean;
  /** board indices the piece would cover (empty if off-board) */
  cells: number[];
  rows: number[];
  cols: number[];
  clearedCells: number[];
  /** exact strike-unit increment (clears + perks, incl. tray-end bow bonus) */
  strikeGain: number;
  /** exact flat guard increment (cap and weaken applied; Ward surges included) */
  guardGain: number;
  /** element charge this placement adds, and the meters it fills */
  charge?: Partial<Record<ElementId, number>>;
  fills?: ElementId[];
  reaction?: string;
  armorBreakGain: number;
  /** perk lines this placement would trigger */
  perkPreview: Array<{ source: WeaponFamily | 'trait'; units: number; label: string }>;
  /** hammer charges after the placement */
  hammerCharges: number;
  /** true if this placement would finish the tray */
  endsTray: boolean;
}

/** Ghost preview for the drag UI: projected clears and the exact strike/guard increment before release. */
export function previewPlacement(state: CombatState, ctx: CombatContext, slot: number, anchorIndex: number): PlacementPreview {
  const piece = state.tray[slot];
  const cells = piece ? placementCells(piece.cells, anchorIndex) ?? [] : [];
  const s = clone(state);
  const events: CombatEvent[] = [];
  const err = placeCore(s, ctx, slot, anchorIndex, events);
  if (err) {
    return { valid: false, cells, rows: [], cols: [], clearedCells: [], strikeGain: 0, guardGain: 0, armorBreakGain: 0, perkPreview: [], hammerCharges: state.hammerCharges, endsTray: false };
  }
  const cleared = events.find((e) => e.type === 'cleared') as Extract<CombatEvent, { type: 'cleared' }> | undefined;
  const charged = events.find((e) => e.type === 'charge') as Extract<CombatEvent, { type: 'charge' }> | undefined;
  const react = events.find((e) => e.type === 'reactionReady') as Extract<CombatEvent, { type: 'reactionReady' }> | undefined;
  return {
    valid: true,
    cells,
    rows: cleared?.rows ?? [],
    cols: cleared?.cols ?? [],
    clearedCells: cleared?.cells ?? [],
    strikeGain: s.bank.strikeUnits - state.bank.strikeUnits,
    guardGain: s.bank.guard - state.bank.guard + (s.bank.surgeGuard ?? 0) - (state.bank.surgeGuard ?? 0),
    armorBreakGain: s.bank.armorBreak - state.bank.armorBreak,
    perkPreview: events.filter((e): e is Extract<CombatEvent, { type: 'perk' }> => e.type === 'perk').map((e) => ({ source: e.source, units: e.units, label: e.label })),
    hammerCharges: s.hammerCharges,
    endsTray: s.tray.every((p) => p === null),
    ...(charged ? { charge: charged.gains, fills: charged.filled } : {}),
    ...(react ? { reaction: react.id } : {}),
  };
}

/** Valid anchors for a tray slot (for snapping); empty if the slot is placed. */
export function anchorsForSlot(state: CombatState, slot: number): number[] {
  const p = state.tray[slot];
  return p ? validAnchors(state.board, state.reserved, p.cells) : [];
}

// ---------------------------------------------------------------- abilities

/**
 * Use the hero ability (placement or jam phase, when ready). Sets the 4-turn cooldown:
 * used on turn T, it is ready again at the start of turn T + 4.
 * garrick Brace +6 guard above cap; bast Shell +8; kite widens both timing windows 40% this turn;
 * vela removes 1–2 occupied cells (args.cells; no clear rewards); brann cancels the current
 * intent's status (damage remains); nyx replaces the unplaced piece in args.slot with a fixed 2-cell bar;
 * sable banks +2 Attack and +2 armor break for this turn's strike (a named perk, so the damage breakdown shows it).
 */
export function useAbility(state: CombatState, ctx: CombatContext, args: AbilityArgs = {}): ActionResult {
  if (state.phase !== 'placement' && state.phase !== 'jam') return reject(state, `cannot use ability in phase '${state.phase}'`);
  if (!abilityReady(state)) return reject(state, 'ability on cooldown');
  const s = clone(state);
  const events: CombatEvent[] = [];
  const label = HERO_ABILITY[s.hero].label;
  switch (s.hero) {
    case 'garrick':
      s.bank.abilityGuard += BRACE_GUARD;
      break;
    case 'bast':
      s.bank.abilityGuard += SHELL_GUARD;
      break;
    case 'kite':
      s.bank.timingWiden = Math.max(0, s.bank.timingWiden) + KITE_TIMING_WIDEN;
      break;
    case 'vela': {
      const cells = Array.from(new Set(args.cells ?? []));
      if (cells.length < 1 || cells.length > VELA_MAX_REMOVALS) return reject(state, 'choose 1 or 2 occupied cells');
      if (!cells.every((c) => Number.isInteger(c) && c >= 0 && c < BOARD_CELLS && s.board[c] !== 0)) return reject(state, 'cells must be occupied');
      for (const c of cells) s.board[c] = 0;
      removeThornsAt(s, cells);
      removeStonesAt(s, cells);
      break;
    }
    case 'brann':
      if (s.enemy.intent.status) delete s.enemy.intent.status;
      else s.wardBlock = WARD_BLOCK;
      break;
    case 'nyx': {
      const slot = args.slot;
      if (slot === undefined || slot < 0 || slot > 2 || !s.tray[slot]) return reject(state, 'choose an unplaced piece');
      const bar = getShape(NYX_BAR_SHAPE_ID);
      const old = s.tray[slot]!;
      s.tray[slot] = { shapeId: bar.shapeId, cells: bar.cells.map((c) => [c[0], c[1]] as const), id: `${old.id}n`, color: old.color };
      break;
    }
    case 'sable':
      addPerk(s, events, 'trait', RIME_UNITS, `Rimelance: +${RIME_UNITS} Attack`);
      break;
  }
  s.abilityCooldown = abilityCooldown(ABILITY_COOLDOWN, ctx.mods);
  events.push({ type: 'ability', hero: s.hero, label });
  if (s.phase === 'jam') {
    if (hasMove(s)) s.phase = 'placement';
    else if (!ultCanHelpJam(s) && (s.breakoutUsed || breakoutOptions(s).length === 0)) {
      s.phase = 'defeat';
      endEncounter(s);
      events.push({ type: 'playerDefeated' });
    }
  }
  return { state: s, events };
}

// ---------------------------------------------------------------- jam / breakout

/** HP the next Breakout costs: the first of a fight is free, the second costs 15% max HP. */
export function breakoutCost(state: CombatState): number {
  return state.freeBreakoutUsed ? Math.ceil(state.maxHp * BREAKOUT_HP_FRACTION) : 0;
}

/**
 * Breakout (jam phase only; twice per encounter: the first is free, the second costs ceil(15% max HP) without
 * dropping below 1 HP): clear occupied cells in the 2×2 area with top-left `topLeft`. Grants nothing.
 * Areas that would not restore a legal placement are rejected (use breakoutOptions to offer them).
 */
export function breakout(state: CombatState, ctx: CombatContext, topLeft: number): ActionResult {
  void ctx;
  if (state.phase !== 'jam') return reject(state, 'breakout is only available during a jam');
  if (state.breakoutUsed) return reject(state, 'breakout already used this encounter');
  const area = area2x2(topLeft);
  if (!area) return reject(state, 'invalid 2×2 area');
  if (!breakoutOptions(state).includes(topLeft)) return reject(state, 'that area does not restore a legal move');
  const s = clone(state);
  const removed = area.filter((c) => s.board[c] !== 0);
  for (const c of removed) s.board[c] = 0;
  removeThornsAt(s, removed);
  removeStonesAt(s, removed);
  const before = s.hp;
  s.hp = Math.max(1, s.hp - breakoutCost(s));
  if (s.freeBreakoutUsed) s.breakoutUsed = true;
  else s.freeBreakoutUsed = true;
  s.phase = 'placement';
  return { state: s, events: [{ type: 'breakout', cells: removed, hpCost: before - s.hp }] };
}

// ---------------------------------------------------------------- strike

export function beginStrike(state: CombatState): ActionResult {
  if (state.phase !== 'strikeCue') return reject(state, `not in strikeCue (phase '${state.phase}')`);
  const s = clone(state);
  s.phase = 'strike';
  return { state: s, events: [] };
}

export interface StrikePreview {
  units: number;
  damage: number;
  armorBreak: number;
  breaksArmor: boolean;
  interrupts: boolean;
}

/**
 * The ONE strike formula. Everything that shows or deals Strike damage (previewStrike, resolveStrike and the
 * damage explanation in damage_explain.ts) reads this result, so a preview can never differ from the hit.
 *   damage = round( weapon ATK x mastery x Attack x grade x armor x shield )
 */
export interface StrikeCalc {
  /** Attack units in the bank before any armor-break bonus */
  bankUnits: number;
  /** Attack units used by the strike (bank + Deathknell bonus) */
  units: number;
  bell: boolean;
  /** weapon base ATK and mastery multiplier */
  weaponAttack: number;
  masteryMult: number;
  /** weaponAttack x masteryMult */
  base: number;
  gradeMult: number;
  /** ARMOR_HP_FACTOR while armor stands and this strike does not break it, else 1 */
  armorFactor: number;
  /** SHIELDED_FACTOR on a shielded turn, else 1 */
  shieldFactor: number;
  /** run-only boon multiplier (mods.ts), 1 in campaign fights */
  boonFactor: number;
  /** who the boonFactor comes from, for its label (runes, else Belfry boons) */
  boonFrom?: 'runes';
  /** Nyx's Night Pounce on this strike, else 1 */
  ultFactor: number;
  /** the grade the strike lands with (Kite's Gale Dance makes it Perfect) */
  grade: TimingGrade;
  /** the foe's Barrier this turn (intent), 0 when none */
  barrier: number;
  /** damage the Barrier absorbs from this strike (0 when it is shattered by an armor break, or there is none) */
  absorbed: number;
  /** unrounded damage (after the Barrier) */
  raw: number;
  /** final damage (rounded once) */
  damage: number;
  armored: boolean;
  breakPts: number;
  breaks: boolean;
  interrupts: boolean;
}

export function strikeCalc(s: CombatState, ctx: Pick<CombatContext, 'weapon' | 'attackMultiplier' | 'mods'>, input: TimingGrade): StrikeCalc {
  const e = s.enemy;
  const grade: TimingGrade = (s.surePerfects ?? 0) > 0 ? 'perfect' : input;
  const ultFactor = s.strikeX && s.strikeX > 0 ? s.strikeX : 1;
  const armored = e.maxArmor > 0 && !e.armorBroken && e.armor > 0;
  const breakPts = armored ? s.bank.armorBreak : 0;
  const breaks = armored && e.armor - breakPts <= 0;
  const bankUnits = s.bank.strikeUnits;
  const bell = breaks && ctx.weapon.trait === 'bell_bonus_unit' && !s.bellBonusUsed && bankUnits > 0;
  const units = bankUnits + (bell ? 1 : 0);
  const masteryMult = ctx.attackMultiplier ?? 1;
  const base = ctx.weapon.baseAttack * masteryMult;
  const gradeMult = STRIKE_MULT[grade];
  const armorFactor = armored && !breaks ? ARMOR_HP_FACTOR : 1;
  const shieldFactor = e.shielded ? SHIELDED_FACTOR : 1;
  const boonFactor = strikeFactor(ctx.mods, grade, breaks);
  const before = base * units * gradeMult * armorFactor * shieldFactor * boonFactor * ultFactor;
  // Barrier: flat absorb after every multiplier; an armor-breaking strike shatters it
  const barrier = Math.max(0, e.intent.barrier ?? 0);
  const absorbed = barrier > 0 && !breaks ? Math.min(before, barrier) : 0;
  const raw = before - absorbed;
  const damage = Math.max(0, Math.round(raw + 1e-9));
  return {
    bankUnits, units, bell, weaponAttack: ctx.weapon.baseAttack, masteryMult, base, gradeMult, armorFactor, shieldFactor, boonFactor, boonFrom: ctx.mods?.from, ultFactor, grade, barrier, absorbed, raw, damage,
    armored, breakPts, breaks, interrupts: breaks && !!e.intent.interruptible,
  };
}

function computeStrike(s: CombatState, ctx: CombatContext, grade: TimingGrade) {
  const c = strikeCalc(s, ctx, grade);
  return { units: c.units, damage: c.damage, breakPts: c.breakPts, breaks: c.breaks, bell: c.bell, interrupts: c.interrupts, barrier: c.barrier, absorbed: c.absorbed };
}

/** Damage preview for each grade (for strike UI labels). */
export function previewStrike(state: CombatState, ctx: CombatContext, grade: TimingGrade): StrikePreview {
  const r = computeStrike(state, ctx, grade);
  return { units: r.units, damage: r.damage, armorBreak: r.breakPts, breaksArmor: r.breaks, interrupts: r.interrupts };
}

/**
 * Resolve the single strike: base attack (× mastery) × strike units × timing multiplier,
 * ×0.8 while armor remains (an attack that breaks armor uses the exposed state), ×0.5 on a
 * shielded turn; rounded once. Lethal damage ends combat immediately (victory, no defense).
 * Boss thresholds crossed queue the next phase for NEXT turn (the announced intent stays).
 */
export function resolveStrike(state: CombatState, ctx: CombatContext, input: TimingGrade): ActionResult {
  if (state.phase !== 'strikeCue' && state.phase !== 'strike') return reject(state, `cannot resolve strike in phase '${state.phase}'`);
  const s = clone(state);
  const events: CombatEvent[] = [];
  const sure = (s.surePerfects ?? 0) > 0;
  const grade: TimingGrade = sure ? 'perfect' : input;
  const r = computeStrike(s, ctx, grade);
  const e = s.enemy;
  s.strikeGrade = grade;
  if (sure) s.surePerfects = s.surePerfects! - 1;
  delete s.strikeX;
  if (grade === 'perfect') { s.stats.perfectStrikes++; if (!sure) gainUlt(s, ctx, ULT_PER_PERFECT, events); }

  if (r.breakPts > 0) {
    e.armor = Math.max(0, e.armor - r.breakPts);
    if (r.breaks) e.armorBroken = true;
  }
  if (r.bell) {
    s.bellBonusUsed = true;
    events.push({ type: 'perk', source: 'trait', units: 1, label: `${ctx.weapon.name}: +1 Attack on armor break` });
  }
  if (r.interrupts) s.interruptedThisTurn = true;
  hurtFoe(s, r.damage);
  if (r.barrier > 0 && r.units > 0) events.push({ type: 'barrier', absorbed: Math.round(r.absorbed), shattered: r.breaks });
  events.push({ type: 'strike', grade, damage: r.damage, armorBreak: r.breakPts, armorBroken: r.breaks, interrupted: r.interrupts });

  const heal = (n: number) => {
    const amount = Math.min(n, s.maxHp - s.hp);
    if (amount <= 0) return;
    s.hp += amount;
    events.push({ type: 'heal', amount });
  };
  if (grade === 'perfect' && ctx.weapon.trait === 'dawn_perfect_heal' && !s.dawnHealUsed) {
    s.dawnHealUsed = true;
    const amount = Math.min(DAWN_HEAL, s.maxHp - s.hp);
    s.hp += amount;
    events.push({ type: 'heal', amount });
  }
  if (grade === 'perfect') heal(perfectHealOf(ctx.mods));

  fireSurges(s, ctx, events, e.hp <= 0, heal);
  if (checkFoe(s, ctx, events)) return { state: s, events };

  s.phase = responsePhase(s);
  return { state: s, events };
}

/** The ready elements surge with the strike (Attack and Guard are already banked). A lethal strike still pays the heals. */
function fireSurges(s: CombatState, ctx: CombatContext, events: CombatEvent[], lethal: boolean, heal: (n: number) => void): void {
  const list = s.bank.surges ?? [];
  if (list.length === 0) return;
  const st = (s.elements ??= freshElements());
  const wild = s.bank.reaction === 'wildfire' ? WILDFIRE_MULT : 1;
  for (const e of list) {
    if (lethal && e.element !== 'ward') continue;
    const eff = e.burn > 0 && wild > 1 ? { ...e, burn: Math.round(e.burn * wild) } : e;
    st.surges = (st.surges ?? 0) + 1;
    events.push({ type: 'surge', element: e.element, weak: e.weak, text: surgeText(eff) });
    if (eff.burn > 0) setFoeStatus(s, { id: 'burn', turns: eff.burnTurns, amount: eff.burn }, events);
    if (eff.chill > 0) { setFoeStatus(s, { id: 'chill', turns: 1, amount: eff.chill }, events); chillIntent(s); }
    if (eff.heal > 0) heal(eff.heal);
  }
  const r = s.bank.reaction;
  if (r && !(lethal && r !== 'bulwark')) {
    st.reactions = (st.reactions ?? 0) + 1;
    events.push({ type: 'reaction', id: r });
    if (r === 'bulwark') heal(BULWARK_HEAL);
    if (r === 'freeze') { setFoeStatus(s, { id: 'frozen', turns: 1, amount: 0 }, events); events.push({ type: 'frozen' }); }
  }
}

// ---------------------------------------------------------------- ultimates

export function ultimateReady(s: CombatState): boolean {
  return ultReady(s.ult);
}

/** Damage an ultimate deals the moment it lands (0 for the ones that set something up). */
export function ultimateDamage(s: CombatState, ctx: CombatContext): number {
  const p = elementPower(ctx) * ultPowerOf(modsOf(ctx));
  const units = s.hero === 'garrick' ? VERDICT_UNITS : s.hero === 'kite' ? GALE_UNITS : s.hero === 'brann' ? TUSK_UNITS : 0;
  return Math.round(units * p);
}

/** The rows Moonfall takes: the fullest first (ties: the lower row), empty rows never. */
export function moonfallRows(board: ArrayLike<number>): number[] {
  const rows: Array<{ r: number; n: number }> = [];
  for (let r = 0; r < BOARD_SIZE; r++) {
    let n = 0;
    for (let c = 0; c < BOARD_SIZE; c++) if (board[r * BOARD_SIZE + c] !== 0) n++;
    if (n > 0) rows.push({ r, n });
  }
  return rows.sort((a, b) => b.n - a.n || b.r - a.r).slice(0, MOONFALL_ROWS).map((x) => x.r).sort((a, b) => a - b);
}

/**
 * Fire the hero's ultimate (placement or jam, meter full). It never costs the turn or a piece. Damage ignores armor,
 * shields and Barrier; it can end the fight. Effects: see ultimates.ts.
 */
export function useUltimate(state: CombatState, ctx: CombatContext): ActionResult {
  if (state.phase !== 'placement' && state.phase !== 'jam') return reject(state, `cannot use an ultimate in phase '${state.phase}'`);
  if (!ultOn(ctx.encounter) || !ultReady(state.ult)) return reject(state, 'ultimate not charged');
  const s = clone(state);
  const events: CombatEvent[] = [];
  const mods = modsOf(ctx), power = ultPowerOf(mods);
  const damage = ultimateDamage(s, ctx);
  const ev: Extract<CombatEvent, { type: 'ultimate' }> = { type: 'ultimate', hero: s.hero, damage };
  s.ult = 0;
  s.ultUsed = (s.ultUsed ?? 0) + 1;
  events.push(ev);
  switch (s.hero) {
    case 'garrick':
      if (isArmored(s)) {
        s.enemy.armor = 0;
        s.enemy.armorBroken = true;
        ev.armorBroken = true;
        if (s.enemy.intent.interruptible) s.interruptedThisTurn = true;
      }
      break;
    case 'bast':
      s.reflect = MOUNTAIN_REFLECT * power;
      break;
    case 'kite':
      s.surePerfects = GALE_STRIKES;
      break;
    case 'vela': {
      const rows = moonfallRows(s.board);
      if (rows.length === 0) return reject(state, 'the board is empty');
      const cells: number[] = [];
      for (const r of rows) for (let c = 0; c < BOARD_SIZE; c++) if (s.board[r * BOARD_SIZE + c] !== 0) cells.push(r * BOARD_SIZE + c);
      const before = s.board.slice();
      for (const st of s.stones ?? []) before[st.index] = 0;
      for (const c of cells) s.board[c] = 0;
      removeThornsAt(s, cells);
      removeStonesAt(s, cells);
      ev.rows = rows; ev.cells = cells;
      const units = Math.max(1, Math.round(lineUnits(rows.length) * power));
      s.bank.clears.push({ placementIndex: s.bank.placements, rows, cols: [], units });
      addPerk(s, events, 'trait', units, `Moonfall: +${units} Attack`);
      s.bank.guard = guardForLines(trayLines(s.bank), isWeakened(s));
      chargeFrom(s, ctx, before, cells, events);
      break;
    }
    case 'brann':
      setFoeStatus(s, { id: 'stunned', turns: 1, amount: 0 }, events);
      break;
    case 'nyx':
      s.strikeX = Math.round((1 + (POUNCE_MULT - 1) * power) * 100) / 100;
      break;
    case 'sable':
      for (const id of ELEMENT_IDS) readySurge(s, ctx, id, events);
      break;
  }
  if (damage > 0) {
    hurtFoe(s, damage);
    if (checkFoe(s, ctx, events)) return { state: s, events };
  }
  if (s.phase === 'jam') {
    if (hasMove(s)) s.phase = 'placement';
  } else checkJam(s, events);
  return { state: s, events };
}

// ---------------------------------------------------------------- defense

export function beginDefense(state: CombatState): ActionResult {
  if (state.phase !== 'defenseCue') return reject(state, `not in defenseCue (phase '${state.phase}')`);
  const s = clone(state);
  s.phase = 'defense';
  return { state: s, events: [] };
}

/** Natural guard this turn: guard from natural clears only, capped at 9 (no Brace/Shell, no bonus guard). */
export function naturalGuard(state: CombatState): number {
  return Math.min(GUARD_CAP, state.bank.guard);
}

/** Flat guard applied to this turn's attack budget: natural (capped at 9) + ability guard + Keystone bonus guard. */
export function flatGuard(state: CombatState): number {
  return naturalGuard(state) + state.bank.abilityGuard + (state.bank.bonusGuard ?? 0) + (state.bank.surgeGuard ?? 0);
}

/** The announced attack cannot hurt: Guard covers it all, or Bast's Mountain Shell throws it back. No timing prompt then. */
export function attackCovered(state: CombatState): boolean {
  const d = state.enemy.intent.damage;
  return d > 0 && ((state.reflect ?? 0) > 0 || flatGuard(state) >= d);
}

export interface IncomingCalc {
  /** the attack's announced budget */
  budget: number;
  /** flat guard subtracted once from the budget */
  guard: number;
  /** budget - guard, never below 0 */
  remaining: number;
  hits: number;
  /** remaining / hits */
  perPulse: number;
  /** one entry per pulse: the grade used and the share of that pulse prevented */
  pulses: Array<{ grade: TimingGrade; reduction: number; taken: number }>;
  /** damage after the timing reductions, unrounded */
  raw: number;
  /** damage after rounding, before Brann's Ward */
  damage: number;
}

/** The ONE incoming-damage formula (see computeIncoming); the guard explanation reads this too. */
export function incomingCalc(intent: Intent, guard: number, grades: readonly TimingGrade[]): IncomingCalc {
  if (intent.damage <= 0) return { budget: 0, guard, remaining: 0, hits: intent.hits, perPulse: 0, pulses: [], raw: 0, damage: 0 };
  const remaining = Math.max(0, intent.damage - guard);
  const per = remaining / intent.hits;
  const pulses: IncomingCalc['pulses'] = [];
  let total = 0;
  for (let i = 0; i < intent.hits; i++) {
    const grade = grades[i] ?? 'miss';
    const reduction = GUARD_REDUCTION[grade];
    const taken = per * (1 - reduction);
    total += taken;
    pulses.push({ grade, reduction, taken });
  }
  return { budget: intent.damage, guard, remaining, hits: intent.hits, perPulse: per, pulses, raw: total, damage: Math.max(0, Math.round(total + 1e-9)) };
}

/**
 * Incoming damage: flat guard is subtracted from the TOTAL budget once, the remainder is split
 * evenly into pulses, each pulse reduced by its own grade, and the total rounded once (>= 0).
 */
export function computeIncoming(intent: Intent, guard: number, grades: readonly TimingGrade[]): number {
  return incomingCalc(intent, guard, grades).damage;
}

/** Damage after Brann's Ward (a share of the whole attack prevented), rounded once. */
export function applyWard(damage: number, wardBlock: number): number {
  return wardBlock && damage > 0 ? Math.max(0, Math.round(damage * (1 - wardBlock) + 1e-9)) : damage;
}

/**
 * Resolve the enemy attack with one grade per pulse (missing grades = miss; pass [] for a
 * zero-damage intent in 'enemyResolve'). Applies the intent's status (unless cancelled by Brann).
 */
export function resolveDefense(state: CombatState, ctx: CombatContext, grades: readonly TimingGrade[], opts: { covered?: boolean } = {}): ActionResult {
  if (state.phase !== 'defenseCue' && state.phase !== 'defense' && state.phase !== 'enemyResolve') {
    return reject(state, `cannot resolve defense in phase '${state.phase}'`);
  }
  // Covered: guard absorbs the whole attack, so the UI skips the timing prompt. No grades are recorded:
  // damage is 0 and no timed-guard counter (stats, trials, contracts, challenge goals) moves.
  if (opts.covered && !attackCovered(state)) return reject(state, 'guard does not cover the attack');
  const s = clone(state);
  const events: CombatEvent[] = [];
  const intent = s.enemy.intent;
  const reflected = (s.reflect ?? 0) > 0 && intent.damage > 0 ? Math.round((s.enemy.chilledFrom ?? intent.damage) * s.reflect!) : 0;
  const g: TimingGrade[] = intent.damage > 0 && !opts.covered && !reflected ? Array.from({ length: intent.hits }, (_, i) => grades[i] ?? 'miss') : [];
  let damage = computeIncoming(intent, flatGuard(s), g);
  damage = applyWard(damage, s.wardBlock ?? 0);
  if (reflected) damage = 0;
  s.wardBlock = 0;
  s.guardGrades = g;
  s.stats.perfectGuards += g.filter((x) => x === 'perfect').length;
  s.hp = Math.max(0, s.hp - damage);
  s.stats.damageTaken += damage;
  events.push({ type: 'enemyAttack', grades: g, damage, status: reflected ? undefined : intent.status, blocked: Math.max(0, intent.damage - damage), ...(opts.covered || reflected ? { covered: true } : {}) });
  if (intent.damage > 0) dropFoeStatus(s, 'chill', events);
  if (g.includes('perfect')) gainUlt(s, ctx, ULT_PER_PERFECT, events);

  if (intent.status && !reflected) {
    const id = intent.status;
    if (id === 'seal') s.abilityCooldown += SEAL_COOLDOWN;
    // turns counts the end-of-turn ticks remaining (ticks at the end of this turn and the next)
    const turns = id === 'burn' ? BURN_TURNS : 2;
    const existing = s.statuses.find((x) => x.id === id);
    if (existing) existing.turns = Math.max(existing.turns, turns);
    else s.statuses.push({ id, turns });
  }

  if (s.hp <= 0) {
    s.phase = 'defeat';
    endEncounter(s);
    events.push({ type: 'playerDefeated' });
  } else {
    if (g.includes('perfect') && perfectGuardHealOf(ctx.mods) > 0 && s.hp < s.maxHp) {
      const amount = Math.min(perfectGuardHealOf(ctx.mods), s.maxHp - s.hp);
      s.hp += amount;
      events.push({ type: 'heal', amount });
    }
    // Oathblade: only after a nonlethal, non-interrupted response that had a guard prompt (an interrupted or
    // lethal strike never reaches here), and never while a bank is still pending.
    if (ctx.weapon.trait === 'warden_bank' && !s.wardenBank) {
      const units = wardenBankFor(g, naturalGuard(s));
      if (units > 0) {
        s.wardenBank = { units, turn: s.turn + 1 };
        events.push({ type: 'perk', source: 'trait', units: 0, label: `Perfect guard: +${units} Attack next clear` });
      }
    }
    // the foe's own move after its attack (an interrupt never reaches here): Mend, then Stones
    if ((intent.heal ?? 0) > 0 && s.enemy.hp > 0) {
      const amount = Math.min(intent.heal!, s.enemy.maxHp - s.enemy.hp);
      if (amount > 0) { s.enemy.hp += amount; events.push({ type: 'enemyHeal', amount }); }
    }
    if ((intent.stones ?? 0) > 0) dropStones(s, intent.stones!, events);
    if ((intent.siphon ?? 0) > 0 && s.elements) {
      const top = ELEMENT_IDS.reduce((a, b) => (s.elements!.charge[b] > s.elements!.charge[a] ? b : a));
      const amount = Math.min(s.elements.charge[top], intent.siphon!);
      if (amount > 0) { s.elements.charge[top] = Math.round((s.elements.charge[top] - amount) * 10) / 10; events.push({ type: 'siphon', element: top, amount }); }
    }
    if (intent.cleanse && foeStatus(s, 'burn')) { dropFoeStatus(s, 'burn', events); events.push({ type: 'cleanse' }); }
    if (reflected) {
      delete s.reflect;
      events.push({ type: 'reflect', damage: reflected });
      hurtFoe(s, reflected);
      if (checkFoe(s, ctx, events)) return { state: s, events };
    }
    s.phase = 'transition';
  }
  return { state: s, events };
}

// ---------------------------------------------------------------- end of turn

/**
 * End the turn: thorn deadlines, status ticks (burn 2 dmg), expire guard/temp effects,
 * advance cooldown, apply a queued boss phase (armor restored only if the phase says so),
 * advance the intent, then next-turn hazards (thorns, reserved cells, shield, stance) and deal.
 */
export function endTurn(state: CombatState, ctx: CombatContext): ActionResult {
  if (state.phase !== 'transition') return reject(state, `cannot end turn in phase '${state.phase}'`);
  const s = clone(state);
  const enc = ctx.encounter;
  const events: CombatEvent[] = [];

  // the foe burns first: it can end the fight before anything else ticks
  const burn = foeStatus(s, 'burn');
  if (burn) {
    burn.turns--;
    hurtFoe(s, burn.amount);
    events.push({ type: 'foeBurn', damage: burn.amount, left: burn.turns });
    if (burn.turns <= 0) dropFoeStatus(s, 'burn', events);
    if (checkFoe(s, ctx, events)) return { state: s, events };
  }
  dropFoeStatus(s, 'frozen', events);
  dropFoeStatus(s, 'stunned', events);
  // boss arena: one meter leaks
  const arena = arenaOf(enc, s.enemy.phase);
  if (arena?.drain && s.elements) {
    const amount = Math.min(s.elements.charge[arena.drain], arena.drainBy ?? 2);
    if (amount > 0) { s.elements.charge[arena.drain] = Math.round((s.elements.charge[arena.drain] - amount) * 10) / 10; events.push({ type: 'drain', element: arena.drain, amount }); }
  }

  // thorn deadlines
  const thornMech = getMechanic(enc, 'thorns');
  const due = s.thorns.filter((t) => t.deadline <= s.turn);
  s.thorns = s.thorns.filter((t) => t.deadline > s.turn);
  for (const t of due) {
    const dmg = thornMech?.damage ?? 0;
    s.hp = Math.max(0, s.hp - dmg);
    s.stats.damageTaken += dmg;
    events.push({ type: 'thornBurst', index: t.index, damage: dmg });
  }

  // statuses
  for (const st of s.statuses) {
    if (st.id === 'burn') {
      s.hp = Math.max(0, s.hp - BURN_DAMAGE);
      s.stats.damageTaken += BURN_DAMAGE;
      events.push({ type: 'statusTick', id: 'burn', damage: BURN_DAMAGE });
    } else {
      events.push({ type: 'statusTick', id: st.id });
    }
    st.turns--;
  }
  s.statuses = s.statuses.filter((x) => x.turns > 0);

  if (s.hp <= 0) {
    s.phase = 'defeat';
    endEncounter(s);
    events.push({ type: 'playerDefeated' });
    return { state: s, events };
  }

  // Warden's bank expires at the end of the turn it was usable in (even with no attack)
  if (s.wardenBank && s.wardenBank.turn <= s.turn) {
    s.wardenBank = null;
    events.push({ type: 'perk', source: 'trait', units: 0, label: "Warden's bank expired" });
  }

  // expire turn effects (bonus guard included), advance cooldown
  s.bank = freshBank();
  s.abilityCooldown = Math.max(0, s.abilityCooldown - 1);
  s.strikeGrade = null;
  s.guardGrades = [];
  s.interruptedThisTurn = false;
  s.bellBonusUsed = false;
  s.dawnHealUsed = false;
  s.reserved = [];
  s.hexRow = null;

  // queued boss phase
  const boss = enc.enemy.boss;
  let phaseChanged = false;
  if (boss && s.enemy.pendingPhase !== null) {
    const ph = s.enemy.pendingPhase;
    const def = boss.phases[ph];
    s.enemy.phase = ph;
    s.enemy.pendingPhase = null;
    const restore = !!def.restoreArmor && s.enemy.maxArmor > 0;
    if (restore) {
      s.enemy.armor = s.enemy.maxArmor;
      s.enemy.armorBroken = false;
    }
    events.push({ type: 'phaseStart', phase: ph, notice: def.notice, armorRestored: restore });
    phaseChanged = true;
  }

  s.turn++;
  s.stats.turns = s.turn;
  s.enemy.intentIndex = phaseChanged ? 0 : s.enemy.intentIndex + 1;
  s.enemy.intent = intentAt(enc, s.enemy.phase, s.enemy.intentIndex, !!s.enemy.enraged);
  s.enemy.nextIntent = nextIntentFor(enc, s.enemy);
  delete s.enemy.chilledFrom;
  chillIntent(s);
  s.wardBlock = 0;

  startTurn(s, enc, events);
  applyTurnMods(s.bank, ctx.mods);
  return { state: s, events };
}

// ---------------------------------------------------------------- misc helpers for UI

/** Remaining unplaced slots. */
export function unplacedSlots(state: CombatState): number[] {
  return [0, 1, 2].filter((i) => state.tray[i] !== null);
}

/** Row/col of a board index. */
export function rc(index: number): [number, number] {
  return [Math.floor(index / BOARD_SIZE), index % BOARD_SIZE];
}

/** Serialise/restore (states are plain JSON already). */
export function serializeCombat(state: CombatState): string {
  return JSON.stringify(state);
}
export function restoreCombat(json: string): CombatState {
  return JSON.parse(json) as CombatState;
}
