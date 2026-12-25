/**
 * IRONVALE — solver-driven combat simulation (synthetic play profiles, NOT a player study).
 *
 * Run: npx tsx scripts/sim_combat.ts [runsPerCell=120] [--quick] [--json out.json]
 *
 * Plays real encounters through the public combat core (createCombat, place, useAbility, breakout,
 * resolveStrike, resolveDefense, endTurn). Every placement a policy chooses is executed by `place()`;
 * a rejected placement would throw, so every reported run used legal moves only (the count of
 * rejected moves is reported and must be 0).
 *
 * Policies
 *  - greedy:   one piece at a time, take the placement with the most immediate strike units
 *              (then guard, then open cells). No lookahead, so it can jam.
 *  - planned:  search all piece orders with a pruned beam (top anchors per step) and pick the full
 *              three-piece sequence with the best end score (strike units, family perks, armor break,
 *              guard when the announced attack is large, open board, few holes).
 *  - setup:    like planned, but values near-complete lines and multi-line placements over immediate
 *              single clears (setup-heavy play).
 * Timing profiles draw each Strike/Guard input independently from fixed grade probabilities.
 * Garrick uses Brace when the announced attack deals >= 12 and it is ready. A jam takes the first
 * offered Breakout. HP and the ultimate meter carry between the encounters of a mission, as in the game.
 * Elements: planned and setup count the colours they clear and like to fill a meter (more so the foe's weakness);
 * casual and greedy ignore colour, so their surges are the ones that simply happen. Every bot fires its ultimate when
 * it is ready and useful (Bast and Brann wait for a real attack, Vela for a crowded board).
 */
import { writeFileSync } from 'node:fs';
import {
  breakout, breakoutOptions, createCombat, STREAK, COMBO_UNITS, BOARD_CLEAR_UNITS, GEM_UNITS, HEART_HEAL, STONE_COLOR, endTurn, place, resolveDefense, resolveStrike, useAbility, abilityReady, jamRisk, legalPlacements, hasMove,
  type CombatContext,
} from '../src/core/combat';
import type { CombatMods } from '../src/core/mods';
import { ELEMENT_IDS, ELEMENT_MAX, elementGain, elementOf, type ElementId } from '../src/core/elements';
import { arenaOf, elementsOn, modsOf, surgeNow, ultimateReady, useUltimate, weaknessOf } from '../src/core/combat';
import { applyPlacement, canPlace, emptyCount, GUARD_CAP, GUARD_PER_LINE, LINE_UNITS } from '../src/core/board';
import { MISSIONS, bossMissionId, getMission } from '../src/core/content/campaign';
import { getHero, getWeapon, WEAPONS } from '../src/core/content/items';
import { ROSTER, elite } from '../src/core/content/enemies';
import { createPrng, mixSeed, type Prng } from '../src/core/prng';
import { challengeEncounter, challengeMasteryMet } from '../src/core/challenges';
import { createNewSave } from '../src/core/save';
import type { CombatState, EncounterDef, HeroId, MissionDef, TimingGrade, TileColor, WeaponDef } from '../src/core/types';

// ---------------------------------------------------------------- profiles

export type PolicyId = 'greedy' | 'planned' | 'setup' | 'casual';
export const TIMING_PROFILES: Record<string, { perfect: number; good: number }> = {
  goodHeavy: { perfect: 0.15, good: 0.65 }, // the intended skill: mostly Good, some Perfect (80% Good-or-better)
  perfectHeavy: { perfect: 0.45, good: 0.45 }, // a practised player (90% Good-or-better)
  mostlyGood: { perfect: 0.15, good: 0.65 }, // 80% Good-or-better
  mixed: { perfect: 0.08, good: 0.42 }, // 50% Good-or-better
  mostlyMiss: { perfect: 0.03, good: 0.17 }, // 20% Good-or-better
};
/** Estimated wall-clock seconds per combat turn (3 placements ~10 s, strike ~1.6 s, guard ~1.6 s, transitions ~2 s). */
export const SECONDS_PER_TURN = 15;
export const SECONDS_PER_PHASE_NOTICE = 2;

/** `widen` = Kite's Focus (windows x(1 + widen)): both bands grow in proportion, so their hit chances do too. */
function grade(rng: Prng, prof: { perfect: number; good: number }, widen = 0): TimingGrade {
  const r = rng.next();
  const f = 1 + widen;
  const p = Math.min(1, prof.perfect * f), g = Math.min(1, (prof.perfect + prof.good) * f);
  return r < p ? 'perfect' : r < g ? 'good' : 'miss';
}

// ---------------------------------------------------------------- fast placement model

interface SimBank { units: number; guardLines: number; chain: number; charges: number; spearRow: boolean; spearCol: boolean; spearDone: boolean; clears: number; breakExtra: number; maxLines: number; lanceDone?: boolean; bonusGuard?: number; cross?: number;
  /** depth pass: combo count, whole stones (sticky), gems still out, hearts claimed (HP healed) */
  charge?: Record<ElementId, number>; surge?: number;
  combo?: number; stick?: number[]; gems?: number[]; hearts?: number[]; heal?: number }

function stepPlacement(board: TileColor[], reserved: readonly number[], cells: ReadonlyArray<readonly [number, number]>, anchor: number, bank: SimBank, w: WeaponDef, armored: boolean, color: Exclude<TileColor, 0> = 1): { board: TileColor[]; bank: SimBank; lines: number } | null {
  if (!canPlace(board, reserved, cells, anchor)) return null;
  const r = applyPlacement(board, reserved, cells, anchor, color);
  const b = { ...bank };
  if (r.lines > 0 && simEl && b.charge) {
    const ch = { ...b.charge };
    const mine = new Set(r.placed);
    for (const i of r.clearedCells) { const e = elementOf(mine.has(i) ? color : board[i]); if (e) ch[e] += simEl.gain[e]; }
    for (const e of ELEMENT_IDS) if (ch[e] >= ELEMENT_MAX) { ch[e] -= ELEMENT_MAX; b.surge = (b.surge ?? 0) + simEl.worth[e]; }
    b.charge = ch;
  }
  const own = w.trait !== 'maul_two_line_guard' && w.trait !== 'lance_edge_break';
  if (r.lines > 0) {
    // whole stones only crack (stay occupied, become plain cells for this plan)
    if (b.stick?.length) {
      const gone = new Set(r.clearedCells);
      for (const i of b.stick) if (gone.has(i)) r.board[i] = STONE_COLOR;
      b.stick = b.stick.filter((i) => !gone.has(i));
    }
    if (b.gems?.length) {
      const gone = new Set(r.clearedCells);
      for (const i of b.gems) if (gone.has(i)) b.units += GEM_UNITS;
      b.gems = b.gems.filter((i) => !gone.has(i));
    }
    if (b.hearts?.length) {
      const gone = new Set(r.clearedCells);
      for (const i of b.hearts) if (gone.has(i)) b.heal = (b.heal ?? 0) + HEART_HEAL;
      b.hearts = b.hearts.filter((i) => !gone.has(i));
    }
    if (simCombo) {
      b.combo = (b.combo ?? 0) + 1;
      b.units += COMBO_UNITS[b.combo] ?? 0;
      if (r.board.every((v) => v === 0)) b.units += BOARD_CLEAR_UNITS;
    }
    b.units += r.units;
    b.guardLines += r.lines;
    b.clears++;
    b.maxLines = Math.max(b.maxLines, r.lines);
    if (w.family === 'greatsword' && r.lines >= 2 && armored) b.breakExtra += r.units * (w.trait === 'rift_triple_break' ? 2 : 1);
    if (w.family === 'twin') { b.chain++; if (b.chain >= 2) b.units++; }
    if (w.family === 'hammer' && own && b.charges > 0) { b.units += b.charges; b.charges = 0; }
    if (w.family === 'spear' && own) {
      if (r.rows.length) b.spearRow = true;
      if (r.cols.length) b.spearCol = true;
      if (b.spearRow && b.spearCol && !b.spearDone) { b.spearDone = true; b.units++; }
    }
    // master update traits (mirrors combat.ts so planned policies can use them)
    const edge = r.rows.includes(0) || r.rows.includes(7) || r.cols.includes(0) || r.cols.includes(7);
    if (w.trait === 'lance_edge_break' && armored && edge && !b.lanceDone) { b.lanceDone = true; b.breakExtra += 2; }
    if (w.trait === 'maul_two_line_guard' && r.lines === 2 && !b.bonusGuard) b.bonusGuard = 3;
    if (r.rows.length && r.cols.length && simCross > 0) { b.units += simCross; b.cross = (b.cross ?? 0) + 1; }
  } else {
    b.combo = 0;
    if (w.family === 'twin') b.chain = 0;
    if (w.family === 'hammer' && own) b.charges = Math.min(2, b.charges + 1);
  }
  return { board: r.board, bank: b, lines: r.lines };
}

/** cross-clear bonus of the encounter being simulated (Boss Challenge rule). */
let simCross = 0;
/** combo / board clear rules of the encounter being simulated (campaign fights). */
let simCombo = false;
/** elements of the encounter being simulated: charge per tile, and what one surge is worth to a planner (in Attack). */
let simEl: { gain: Record<ElementId, number>; worth: Record<ElementId, number> } | null = null;

function holes(board: TileColor[]): number {
  let n = 0;
  for (let i = 0; i < 64; i++) {
    if (board[i] !== 0) continue;
    const r = (i / 8) | 0, c = i % 8;
    const blocked = (rr: number, cc: number) => rr < 0 || rr > 7 || cc < 0 || cc > 7 || board[rr * 8 + cc] !== 0;
    if (blocked(r - 1, c) && blocked(r + 1, c) && blocked(r, c - 1) && blocked(r, c + 1)) n++;
  }
  return n;
}

function nearLines(board: TileColor[]): number {
  let n = 0;
  for (let r = 0; r < 8; r++) { let f = 0; for (let c = 0; c < 8; c++) if (board[r * 8 + c]) f++; if (f >= 6 && f < 8) n++; }
  for (let c = 0; c < 8; c++) { let f = 0; for (let r = 0; r < 8; r++) if (board[r * 8 + c]) f++; if (f >= 6 && f < 8) n++; }
  return n;
}

function leafScore(policy: PolicyId, board: TileColor[], bank: SimBank, w: WeaponDef, s: CombatState, armored: boolean): number {
  let units = bank.units + (bank.surge ?? 0);
  if (w.family === 'bow' && bank.clears > 0 && emptyCount(board) >= 32) units++;
  const natural = Math.min(GUARD_CAP, bank.guardLines * GUARD_PER_LINE);
  const guard = natural + (bank.bonusGuard ?? 0);
  const dmg = s.enemy.intent.damage;
  const guardW = dmg >= 10 ? 0.35 : 0.15;
  if (bank.clears > 0 && s.wardenBank && s.wardenBank.turn === s.turn) units += s.wardenBank.units;
  // Oathblade: a Perfect guard banks 1 Attack (2 with natural guard >= 6); the planner does not know its own
  // timing, so it values the jump to the 2-unit bank lightly. Guard grades themselves come from the timing profile.
  const wardenVal = w.trait === 'warden_bank' && !s.wardenBank && dmg > 0 && natural >= 6 ? 0.15 : 0;
  // Barrier: a strike that does not break armor loses up to `barrier` damage, so its Attack is worth less this turn
  const barrier = s.enemy.intent.barrier ?? 0;
  if (barrier > 0 && !(armored && units + bank.breakExtra >= Math.max(0, s.enemy.armor))) units = Math.max(0, units - barrier / Math.max(1, w.baseAttack) * 0.8);
  const healVal = Math.min(bank.heal ?? 0, s.maxHp - s.hp) * 0.12;
  const breakNeed = armored ? Math.max(0, s.enemy.armor) : 0;
  const breakVal = armored ? Math.min(breakNeed, units + bank.breakExtra) * 0.5 + (units + bank.breakExtra >= breakNeed ? (s.enemy.intent.interruptible ? 3 : 1.2) : 0) : 0;
  const open = emptyCount(board) * 0.06 - holes(board) * 0.45;
  const hammerBank = w.family === 'hammer' ? bank.charges * 0.6 : 0;
  if (policy === 'setup') {
    return units * 0.85 + bank.maxLines * 0.9 + nearLines(board) * 0.55 + breakVal + Math.min(guard, dmg) * guardW * 0.6 + open + hammerBank + wardenVal + healVal;
  }
  return units * 1.0 + breakVal + Math.min(guard, dmg) * guardW + open + hammerBank + nearLines(board) * 0.1 + wardenVal + healVal;
}

type Plan = Array<[number, number]>;

function planTray(s: CombatState, w: WeaponDef, policy: PolicyId): Plan | null {
  const armored = s.enemy.maxArmor > 0 && !s.enemy.armorBroken && s.enemy.armor > 0;
  const startBank: SimBank = { units: 0, guardLines: 0, chain: s.bank.chain, charges: s.hammerCharges, spearRow: s.bank.spearRow, spearCol: s.bank.spearCol, spearDone: s.bank.spearAwarded, clears: s.bank.clears.length, breakExtra: 0, maxLines: 0,
    ...(simEl && s.elements && policy !== 'casual' && policy !== 'greedy' ? { charge: { ...s.elements.charge } } : {}),
    combo: s.bank.combo ?? 0, stick: (s.stones ?? []).filter((t) => t.hp === 2).map((t) => t.index), gems: (s.gems ?? []).filter((g) => g.kind === 'gem').map((g) => g.index), hearts: (s.gems ?? []).filter((g) => g.kind === 'heart').map((g) => g.index) };
  const slots = [0, 1, 2].filter((i) => s.tray[i] !== null);
  if (policy === 'greedy') {
    // one step at a time on the real board (re-planned after every placement by the caller)
    let best: { score: number; slot: number; anchor: number } | null = null;
    for (const slot of slots) {
      const cells = s.tray[slot]!.cells;
      for (let a = 0; a < 64; a++) {
        const r = stepPlacement(s.board, s.reserved, cells, a, startBank, w, armored, s.tray[slot]!.color);
        if (!r) continue;
        const score = r.bank.units * 10 + Math.min(GUARD_CAP, r.bank.guardLines * GUARD_PER_LINE) * 0.5 + emptyCount(r.board) * 0.05 - holes(r.board) * 0.2 + (r.bank.heal ?? 0) * 0.5;
        if (!best || score > best.score) best = { score, slot, anchor: a };
      }
    }
    return best ? [[best.slot, best.anchor]] : null;
  }
  const BEAM = policy === 'casual' ? [3, 2, 24] : [7, 5, 64];
  let bestScore = -Infinity;
  let bestPlan: Plan | null = null;
  const rec = (board: TileColor[], bank: SimBank, left: number[], plan: Plan, depth: number) => {
    if (left.length === 0) {
      const sc = leafScore(policy, board, bank, w, s, armored);
      if (sc > bestScore) { bestScore = sc; bestPlan = plan.slice(); }
      return;
    }
    for (const slot of left) {
      const cells = s.tray[slot]!.cells;
      const cands: Array<{ q: number; a: number; board: TileColor[]; bank: SimBank }> = [];
      for (let a = 0; a < 64; a++) {
        const r = stepPlacement(board, s.reserved, cells, a, bank, w, armored, s.tray[slot]!.color);
        if (!r) continue;
        const q = (r.bank.units - bank.units) * 3 + r.lines * (policy === 'setup' ? 1.5 : 0.5) + emptyCount(r.board) * 0.05 - holes(r.board) * 0.4 + nearLines(r.board) * (policy === 'setup' ? 0.6 : 0.15);
        cands.push({ q, a, board: r.board, bank: r.bank });
      }
      cands.sort((x, y) => y.q - x.q);
      const rest = left.filter((x) => x !== slot);
      for (const c of cands.slice(0, BEAM[depth])) rec(c.board, c.bank, rest, [...plan, [slot, c.a]], depth + 1);
    }
  };
  rec(s.board.slice() as TileColor[], startBank, slots, [], 0);
  return bestPlan;
}

// ---------------------------------------------------------------- encounter / mission runner

export interface EncounterResult { ult?: number; surges?: number; reactions?: number; ults?: number; interrupts?: number; cross?: number; armorBreaks?: number; goodGuards?: number; won: boolean; turns: number; hp: number; reason?: 'hp' | 'jam' | 'cap'; illegal: number; phases: number; jams: number; breakouts: number; diag: Diag }
export interface Diag { trays: number; units: number; zeroTrays: number; dealt: number; taken: number; banks?: number; banksUsed?: number; banksExpired?: number }

export function runEncounter(enc: EncounterDef, hero: HeroId, w: WeaponDef, hp: number, seed: number, policy: PolicyId, timing: { perfect: number; good: number }, rng: Prng, opts: { attackMultiplier?: number; maxHp?: number; mods?: CombatMods; openingGuard?: number; openingUnits?: number; ult?: number } = {}): EncounterResult {
  const h = getHero(hero)!;
  const ctx: CombatContext = { encounter: enc, weapon: w, attackMultiplier: opts.attackMultiplier ?? 1, mods: opts.mods };
  simCross = enc.crossBonus ?? 0;
  simCombo = !!enc.combo;
  let s = createCombat(enc, { hero, weapon: w, maxHp: opts.maxHp ?? h.maxHp, hp, seed, mods: opts.mods, openingGuard: opts.openingGuard, openingUnits: opts.openingUnits, ult: opts.ult });
  const mods = modsOf(ctx);
  const aimElements = () => {
    if (!elementsOn(enc)) { simEl = null; return; }
    const arena = arenaOf(enc, s.enemy.phase), weak = weaknessOf(enc, s.enemy.phase);
    const gain = {} as Record<ElementId, number>, worth = {} as Record<ElementId, number>;
    for (const e of ELEMENT_IDS) { gain[e] = elementGain(mods, e, arena); worth[e] = e === 'storm' ? surgeNow(s, ctx, e).units : 1.3 * (weak === e ? 1.5 : 1); }
    simEl = { gain, worth };
  };
  aimElements();
  const elStats = () => ({ ult: s.ult ?? 0, surges: s.elements?.surges ?? 0, reactions: s.elements?.reactions ?? 0, ults: s.ultUsed ?? 0 });
  let illegal = 0, phases = 0, jams = 0, breakouts = 0, abilities = 0, casualGreedy = false;
  const diag: Diag = { trays: 0, units: 0, zeroTrays: 0, dealt: 0, taken: 0, banks: 0, banksUsed: 0, banksExpired: 0 };
  const countBank = (evs: Array<{ type: string; label?: string }>) => {
    for (const e of evs) {
      if (e.type !== 'perk' || !e.label) continue;
      if (e.label.startsWith('Perfect guard: +')) { diag.banks!++; continue; }
      if (!e.label.startsWith("Warden's bank")) continue;
      else if (e.label.endsWith('expired')) diag.banksExpired!++;
      else diag.banksUsed!++;
    }
  };
  const mstat = { cross: 0, armorBreaks: 0, goodGuards: 0, interrupts: 0 };
  let plan: Plan = [];
  for (let guard = 0; guard < 2000; guard++) {
    if (s.turn > 60) return { won: false, turns: s.turn, hp: s.hp, reason: 'cap', illegal, phases, jams, breakouts, diag };
    switch (s.phase) {
      case 'victory': return { won: true, turns: s.turn, hp: s.hp, illegal, phases, jams, breakouts, diag, ...mstat, ...elStats() };
      case 'defeat': return { won: false, turns: s.turn, hp: s.hp, reason: s.hp <= 0 ? 'hp' : 'jam', illegal, phases, jams, breakouts, diag };
      case 'jam': {
        jams++;
        const opts = breakoutOptions(s);
        if (hero === 'vela' && ultimateReady(s)) { const r = useUltimate(s, ctx); if (!r.error) { s = r.state; plan = []; break; } }
        // Vela's Lantern / Nyx's Swap are free when ready: use them before spending a Breakout
        if (abilityReady(s) && (hero === 'vela' || hero === 'nyx')) {
          let r = null as ReturnType<typeof useAbility> | null;
          if (hero === 'vela' && opts.length) { const area = [opts[0], opts[0] + 1, opts[0] + 8, opts[0] + 9].filter((c) => s.board[c] !== 0).slice(0, 2); r = useAbility(s, ctx, { cells: area }); }
          if (hero === 'nyx') { const slot = s.tray.findIndex((p) => p !== null); if (slot >= 0) r = useAbility(s, ctx, { slot }); }
          if (r && !r.error) { s = r.state; plan = []; abilities++; break; }
        }
        if (!s.breakoutUsed && opts.length) { s = breakout(s, ctx, opts[0]).state; breakouts++; plan = []; }
        else return { won: false, turns: s.turn, hp: s.hp, reason: 'jam', illegal, phases, jams, breakouts, diag };
        break;
      }
      case 'placement': {
        if (s.bank.placements === 0 && plan.length === 0) {
          if (policy === 'casual') casualGreedy = rng.next() < 0.3;
          aimElements();
          if (ultimateReady(s) && enc.ult) {
            const dmg = s.enemy.intent.damage;
            const use = hero === 'bast' || hero === 'brann' ? dmg >= 10 : hero === 'vela' ? s.board.filter((c) => c !== 0).length >= 22 : true;
            if (use) {
              const r = useUltimate(s, ctx);
              if (!r.error) { for (const e of r.events) if (e.type === 'ultimate') diag.dealt += e.damage; s = r.state; break; }
            }
          }
          if (abilityReady(s)) {
            const dmg = s.enemy.intent.damage;
            const use = (hero === 'garrick' || hero === 'bast') ? dmg >= 12
              : hero === 'brann' ? dmg >= 10
              : hero === 'kite' ? true
              : hero === 'nyx' ? jamRisk(s) !== 'none'
              : false;
            if (use) {
              const slot = hero === 'nyx' ? Math.max(0, legalPlacements(s).reduce((bi, n, i, a) => (s.tray[i] && (!s.tray[bi] || n < a[bi]) ? i : bi), s.tray.findIndex((p) => p !== null))) : undefined;
              const r = useAbility(s, ctx, { slot });
              if (!r.error) { s = r.state; abilities++; }
            }
          }
        }
        if (plan.length === 0) plan = planTray(s, w, policy === 'casual' && casualGreedy ? 'greedy' : policy) ?? [];
        if (plan.length === 0) {
          // no plan found by the pruned search: follow the solver witness for the remaining pieces
          plan = (s.witness ?? []).filter(([slot]) => s.tray[slot] !== null);
          if (plan.length === 0) { const r = s.tray.findIndex((p) => p !== null); plan = [[r, 0]]; }
        }
        const [slot, anchor] = plan.shift()!;
        const r = place(s, ctx, slot, anchor);
        if (r.error) { illegal++; plan = []; if (illegal > 50) throw new Error('policy keeps proposing illegal moves: ' + r.error); break; }
        s = r.state;
        for (const e of r.events) if (e.type === 'cleared' && e.rows.length && e.cols.length) mstat.cross++;
        countBank(r.events);
        const done = r.events.find((e) => e.type === 'trayDone') as { strikeUnits: number } | undefined;
        if (done) { diag.trays++; diag.units += done.strikeUnits; if (!done.strikeUnits) diag.zeroTrays++; }
        if (policy === 'greedy' || (policy === 'casual' && casualGreedy)) plan = [];
        break;
      }
      case 'strikeCue': case 'strike': {
        const r = resolveStrike(s, ctx, grade(rng, timing, s.bank.timingWiden));
        if (r.events.some((e) => e.type === 'phaseQueued')) phases++;
        for (const e of r.events) if (e.type === 'strike') { diag.dealt += e.damage; if (e.armorBroken) mstat.armorBreaks++; if (e.interrupted) mstat.interrupts++; }
        s = r.state;
        break;
      }
      case 'defenseCue': case 'defense': {
        const g = Array.from({ length: s.enemy.intent.hits }, () => grade(rng, timing, s.bank.timingWiden));
        const r = resolveDefense(s, ctx, g);
        countBank(r.events);
        for (const e of r.events) if (e.type === 'enemyAttack') { diag.taken += e.damage; mstat.goodGuards += e.grades.filter((x) => x !== 'miss').length; }
        s = r.state;
        break;
      }
      case 'enemyResolve': { const r = resolveDefense(s, ctx, []); countBank(r.events); s = r.state; break; }
      case 'transition': { const r = endTurn(s, ctx); countBank(r.events); for (const e of r.events) if (e.type === 'foeBurn') diag.dealt += e.damage; s = r.state; plan = []; break; }
      default: throw new Error('unexpected phase ' + s.phase);
    }
  }
  return { won: false, turns: s.turn, hp: s.hp, reason: 'cap', illegal, phases, jams, breakouts, diag };
}

export let diagSink: ((r: EncounterResult) => void) | null = null;
export function setDiagSink(f: ((r: EncounterResult) => void) | null): void { diagSink = f; }

export interface MissionRun { won: boolean; turns: number; seconds: number; hpFrac: number; failedAt: number; reason?: string; illegal: number; jams: number; breakouts: number }

export function runMission(m: MissionDef, hero: HeroId, weaponId: string, seed: number, policy: PolicyId, timingName: string): MissionRun {
  const w = getWeapon(weaponId)!;
  const h = getHero(hero)!;
  const rng = createPrng(mixSeed(seed, 0x51ab));
  let hp = h.maxHp, ult = 0, turns = 0, secs = 0, illegal = 0, jams = 0, breakouts = 0;
  for (let i = 0; i < m.encounters.length; i++) {
    const r = runEncounter(m.encounters[i], hero, w, hp, mixSeed(seed, i + 1), policy, TIMING_PROFILES[timingName], rng, { ult });
    ult = r.ult ?? 0;
    if (diagSink) diagSink(r);
    turns += r.turns; secs += r.turns * SECONDS_PER_TURN + r.phases * SECONDS_PER_PHASE_NOTICE;
    illegal += r.illegal; jams += r.jams; breakouts += r.breakouts;
    if (!r.won) return { won: false, turns, seconds: secs, hpFrac: 0, failedAt: i, reason: r.reason, illegal, jams, breakouts };
    hp = r.hp;
  }
  return { won: true, turns, seconds: secs, hpFrac: hp / h.maxHp, failedAt: -1, illegal, jams, breakouts };
}

// ---------------------------------------------------------------- sample definition

/** Guaranteed gear available when a mission is first attempted (no chest luck, mastery 0). */
export function guaranteedWeapons(missionId: string): string[] {
  const m = getMission(missionId)!;
  const out = ['gatekeeper'];
  const order = MISSIONS.findIndex((x) => x.id === missionId);
  const cleared = (id: string) => MISSIONS.findIndex((x) => x.id === id) < order;
  if (cleared('c1m1')) out.push('twin_fangs');
  if (cleared('c1m3')) out.push('cindermaul');
  for (let c = 1; c < m.chapter; c++) out.push(getMission(bossMissionId(c))!.firstClearReward![0].id);
  return out;
}

export interface Cell { mission: string; weapon: string; policy: PolicyId; timing: string; n: number; wins: number; medianTurns: number; medianMin: number; meanHpWin: number; jamLoss: number; illegal: number }

function median(xs: number[]): number { if (!xs.length) return NaN; const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; }

export function runCell(missionId: string, weapon: string, policy: PolicyId, timing: string, n: number, base = 20261209): Cell {
  const m = getMission(missionId)!;
  const wins: MissionRun[] = [];
  let jamLoss = 0, illegal = 0;
  const turns: number[] = [];
  for (let i = 0; i < n; i++) {
    const r = runMission(m, 'garrick', weapon, mixSeed(base, i * 7919 + 13), policy, timing);
    illegal += r.illegal;
    if (r.won) { wins.push(r); turns.push(r.turns); } else if (r.reason === 'jam') jamLoss++;
  }
  return {
    mission: missionId, weapon, policy, timing, n, wins: wins.length,
    medianTurns: median(turns), medianMin: median(wins.map((r) => r.seconds / 60)),
    meanHpWin: wins.length ? wins.reduce((a, r) => a + r.hpFrac, 0) / wins.length : 0, jamLoss, illegal,
  };
}

// ---------------------------------------------------------------- Boss Challenges

export interface ChallengeCell { challenge: string; weapon: string; policy: PolicyId; timing: string; n: number; wins: number; medianTurns: number; medianMin: number; meanHpWin: number; mastery: number; illegal: number; jamLoss: number }

/** Run a Boss Challenge with its fixed loaner loadout (or `weaponOverride`), full HP on entry. */
export function runChallengeCell(id: string, policy: PolicyId, timing: string, n: number, base = 20261209, weaponOverride?: string): ChallengeCell {
  const sess = challengeEncounter(id, createNewSave(0, 1));
  const weapon = weaponOverride ?? sess.loadout.weapon;
  const w = getWeapon(weapon)!;
  const turns: number[] = [], secs: number[] = [], hps: number[] = [];
  let wins = 0, mastery = 0, illegal = 0, jamLoss = 0;
  for (let i = 0; i < n; i++) {
    const seed = mixSeed(base, i * 7919 + 13);
    const rng = createPrng(mixSeed(seed, 0x51ab));
    const r = runEncounter(sess.encounter, sess.loadout.hero, w, sess.maxHp, mixSeed(seed, 1), policy, TIMING_PROFILES[timing], rng);
    illegal += r.illegal;
    if (!r.won) { if (r.reason === 'jam') jamLoss++; continue; }
    wins++;
    turns.push(r.turns); secs.push(r.turns * SECONDS_PER_TURN + r.phases * SECONDS_PER_PHASE_NOTICE); hps.push(r.hp / sess.maxHp);
    if (challengeMasteryMet(id, { won: true, crossClears: r.cross ?? 0, armorBreaks: r.armorBreaks ?? 0, goodGuards: r.goodGuards ?? 0, interrupts: r.interrupts ?? 0 })) mastery++;
  }
  return { challenge: id, weapon, policy, timing, n, wins, medianTurns: median(turns), medianMin: median(secs) / 60, meanHpWin: hps.length ? hps.reduce((a, b) => a + b, 0) / hps.length : 0, mastery, illegal, jamLoss };
}

// ---------------------------------------------------------------- damage report (win rate, turns, damage per turn)

export interface ReportRow { chapter: number; mission: string; kind: string; weapon: string; hero: string; bot: PolicyId; skill: string; n: number; win: number; turnsPerFight: number; dmgPerTurn: number; hpWin: number; surges: number; reactions: number; ults: number }

/** Run `n` seeded missions and aggregate win rate, mean turns per WON fight and damage dealt per turn. */
export function reportMission(missionId: string, hero: HeroId, weaponId: string, bot: PolicyId, skill: string, n: number, base = 20261209): ReportRow {
  const m = getMission(missionId)!;
  const w = getWeapon(weaponId)!;
  let wins = 0, turns = 0, dealt = 0, hpSum = 0, fights = 0, su = 0, re = 0, ul = 0;
  setDiagSink((r) => { if (r.won) { turns += r.turns; dealt += r.diag.dealt; fights++; su += r.surges ?? 0; re += r.reactions ?? 0; ul += r.ults ?? 0; } });
  for (let i = 0; i < n; i++) {
    const r = runMission(m, hero, weaponId, mixSeed(base, i * 7919 + 13), bot, skill);
    if (r.won) { wins++; hpSum += r.hpFrac; }
  }
  setDiagSink(null);
  return { chapter: m.chapter, mission: missionId, kind: m.kind, weapon: weaponId, hero, bot, skill, n, win: wins / n, turnsPerFight: fights ? turns / fights : NaN, dmgPerTurn: turns ? dealt / turns : 0, hpWin: wins ? hpSum / wins : 0, surges: su / Math.max(1, turns), reactions: re / Math.max(1, turns), ults: ul / Math.max(1, fights) };
}

export interface KillRow { enemy: string; weapon: string; family: string; atk: number; n: number; kills: number; turns: number; dmgPerTurn: number }

/** Time to kill with an immortal hero (survival does not matter): mean turns to defeat `enc` over `n` seeds. */
export function killStats(enc: EncounterDef, weaponId: string, bot: PolicyId, skill: string, n: number, base = 20261209, hero: HeroId = 'garrick'): KillRow {
  const w = getWeapon(weaponId)!;
  let kills = 0, turns = 0, dealt = 0;
  for (let i = 0; i < n; i++) {
    const seed = mixSeed(base, i * 7919 + 13);
    const rng = createPrng(mixSeed(seed, 0x51ab));
    const r = runEncounter(enc, hero, w, 99999, mixSeed(seed, 1), bot, TIMING_PROFILES[skill], rng, { maxHp: 99999 });
    if (r.won) { kills++; turns += r.turns; dealt += r.diag.dealt; }
  }
  return { enemy: enc.enemy.id, weapon: weaponId, family: w.family, atk: w.baseAttack, n, kills, turns: kills ? turns / kills : NaN, dmgPerTurn: turns ? dealt / turns : 0 };
}

// ---------------------------------------------------------------- CLI

const isMain = process.argv[1] && /sim_combat\.ts$/.test(process.argv[1]);
if (isMain) {
  const args = process.argv.slice(2);
  const n = Number(args.find((a) => /^\d+$/.test(a)) ?? 120);
  const jsonOut = args.includes('--json') ? args[args.indexOf('--json') + 1] : null;
  const only = args.includes('--missions') ? args[args.indexOf('--missions') + 1].split(',') : null;
  const policies: PolicyId[] = args.includes('--policies') ? args[args.indexOf('--policies') + 1].split(',') as PolicyId[] : ['greedy', 'planned', 'setup'];
  const timings = args.includes('--timings') ? args[args.indexOf('--timings') + 1].split(',') : Object.keys(TIMING_PROFILES);
  const challengeIds = args.includes('--challenges') ? args[args.indexOf('--challenges') + 1].split(',') : null;
  const weaponList = args.includes('--weapons') ? args[args.indexOf('--weapons') + 1].split(',') : null;
  const seedBase = args.includes('--seed') ? Number(args[args.indexOf('--seed') + 1]) : 20261209;
  // tuning probe: --attack id:n[,id:n] overrides base Attack for this run only (content objects are mutated in memory)
  // tuning probe: --units 1,3,5,8 overrides strike units for 1-4 lines; --streak every:bonus (bonus 0 = off)
  if (args.includes('--units')) args[args.indexOf('--units') + 1].split(',').forEach((v, i) => { (LINE_UNITS as number[])[i + 1] = Number(v); });
  if (args.includes('--streak')) { const [a, b] = args[args.indexOf('--streak') + 1].split(':').map(Number); STREAK.every = a; STREAK.bonus = b; }
  if (args.includes('--attack')) {
    for (const kv of args[args.indexOf('--attack') + 1].split(',')) {
      const [id, v] = kv.split(':');
      const w = getWeapon(id as WeaponDef['id']);
      if (w) (w as { baseAttack: number }).baseAttack = Number(v);
    }
  }
  const bots = (args.includes('--bots') ? args[args.indexOf('--bots') + 1].split(',') : ['casual', 'planned', 'greedy']) as PolicyId[];
  const skills = args.includes('--skills') ? args[args.indexOf('--skills') + 1].split(',') : ['goodHeavy', 'perfectHeavy'];
  const chapters = (args.includes('--chapters') ? args[args.indexOf('--chapters') + 1].split(',').map(Number) : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  if (args.includes('--report')) {
    // win rate / turns per fight / damage per turn per chapter and mission kind, per bot and skill
    const rows: ReportRow[] = [];
    for (const ch of chapters) {
      const gear = guaranteedWeapons(bossMissionId(ch));
      const nonHammer = gear.filter((g) => getWeapon(g)!.family !== 'hammer');
      const weapon = weaponList?.[0] ?? nonHammer[nonHammer.length - 1];
      for (const mid of [`c${ch}m3`, `c${ch}m6`, bossMissionId(ch)].filter((m) => !only || only.includes(m))) for (const bot of bots) for (const skill of skills) {
        const r = reportMission(mid, 'garrick', weapon, bot, skill, n, seedBase);
        rows.push(r);
        console.log(`${mid.padEnd(6)} ${r.kind.padEnd(9)} ${weapon.padEnd(14)} ${bot.padEnd(8)} ${skill.padEnd(12)} win ${(100 * r.win).toFixed(0).padStart(3)}%  turns/fight ${r.turnsPerFight.toFixed(1).padStart(5)}  dmg/turn ${r.dmgPerTurn.toFixed(1).padStart(5)}  hp ${(r.hpWin * 100).toFixed(0)}%  surges/turn ${r.surges.toFixed(2)} react ${r.reactions.toFixed(2)} ults/fight ${r.ults.toFixed(2)}`);
      }
    }
    if (jsonOut) writeFileSync(jsonOut, JSON.stringify({ n, rows }, null, 1));
    process.exit(0);
  }
  if (args.includes('--fights')) {
    // single fights from full HP: win rate, turns, HP lost and damage per turn per enemy slot (the tuning instrument)
    const rows: Array<{ chapter: number; slot: string; hp: number; weapon: string; bot: PolicyId; skill: string; win: number; turns: number; taken: number; dmgPerTurn: number }> = [];
    for (const ch of chapters) {
      const gear = guaranteedWeapons(bossMissionId(ch));
      const nonHammer = gear.filter((g) => getWeapon(g)!.family !== 'hammer');
      const weapon = weaponList?.[0] ?? nonHammer[nonHammer.length - 1];
      const w = getWeapon(weapon)!;
      const ro = ROSTER[ch - 1];
      const slots: Array<[string, EncounterDef]> = [['A', { enemy: ro.regulars[0], startCells: [] }], ['B', { enemy: ro.regulars[1], startCells: [] }], ['boss', { enemy: ro.boss, startCells: [] }],
        ['eliteA', { enemy: elite(ro.regulars[0]), startCells: [] }], ['eliteB', { enemy: elite(ro.regulars[1]), startCells: [] }]];
      const slotFilter = args.includes('--slots') ? args[args.indexOf('--slots') + 1].split(',') : null;
      for (const [slot, enc] of slots) if (!slotFilter || slotFilter.includes(slot)) for (const bot of bots) for (const skill of skills) {
        let wins = 0, turns = 0, taken = 0, dealt = 0, dturns = 0;
        for (let i = 0; i < n; i++) {
          const seed = mixSeed(seedBase, i * 7919 + 13);
          const r = runEncounter(enc, 'garrick', w, 120, mixSeed(seed, 1), bot, TIMING_PROFILES[skill], createPrng(mixSeed(seed, 0x51ab)));
          taken += Math.min(120, r.diag.taken); dealt += r.diag.dealt; dturns += r.turns;
          if (r.won) { wins++; turns += r.turns; }
        }
        const row = { chapter: ch, slot, hp: enc.enemy.maxHp, weapon, bot, skill, win: wins / n, turns: wins ? turns / wins : NaN, taken: taken / n, dmgPerTurn: dturns ? dealt / dturns : 0 };
        rows.push(row);
        console.log(`ch${String(ch).padStart(2)} ${slot.padEnd(6)} hp ${String(row.hp).padStart(3)} ${weapon.padEnd(14)} ${bot.padEnd(8)} ${skill.padEnd(12)} win ${(100 * row.win).toFixed(0).padStart(3)}%  turns ${row.turns.toFixed(1).padStart(5)}  hpLost ${row.taken.toFixed(0).padStart(3)}  dmg/turn ${row.dmgPerTurn.toFixed(1)}`);
      }
    }
    if (jsonOut) writeFileSync(jsonOut, JSON.stringify({ n, rows }, null, 1));
    process.exit(0);
  }
  if (args.includes('--families')) {
    // time to kill per weapon against chapter-N regulars and boss, immortal hero (planned bot)
    const ch = args.includes('--ch') ? Number(args[args.indexOf('--ch') + 1]) : 4;
    const bot = bots[0] === 'casual' && !args.includes('--bots') ? 'planned' : bots[0];
    const skill = skills[0];
    const roster = ROSTER[ch - 1];
    const rows: Array<KillRow & { slot: string }> = [];
    const weapons = weaponList ?? WEAPONS.map((w) => w.id);
    for (const [slot, enemy] of [['A', roster.regulars[0]], ['B(armor)', roster.regulars[1]], ['boss', roster.boss]] as const) {
      for (const wid of weapons) {
        const r = killStats({ enemy, startCells: [] }, wid, bot, skill, n, seedBase);
        rows.push({ ...r, slot });
        console.log(`ch${ch} ${slot.padEnd(8)} ${wid.padEnd(16)} ${r.family.padEnd(10)} atk ${String(r.atk).padStart(2)}  ttk ${r.turns.toFixed(2)}  dmg/turn ${r.dmgPerTurn.toFixed(1)}`);
      }
    }
    if (jsonOut) writeFileSync(jsonOut, JSON.stringify({ n, ch, bot, skill, rows }, null, 1));
    process.exit(0);
  }
  if (args.includes('--heroes')) {
    const rows: ReportRow[] = [];
    const weapon = weaponList?.[0] ?? 'gatekeeper';
    for (const hero of ['garrick', 'bast', 'kite', 'vela', 'brann', 'nyx'] as HeroId[]) for (const mid of (only ?? ['c3m6', 'c5m8'])) for (const bot of bots) for (const skill of skills) {
      const r = reportMission(mid, hero, weapon, bot, skill, n, seedBase);
      rows.push(r);
      console.log(`${hero.padEnd(8)} ${mid.padEnd(6)} ${weapon.padEnd(12)} ${bot.padEnd(8)} ${skill.padEnd(12)} win ${(100 * r.win).toFixed(0).padStart(3)}%  turns/fight ${r.turnsPerFight.toFixed(1).padStart(5)}  hp ${(r.hpWin * 100).toFixed(0)}%`);
    }
    if (jsonOut) writeFileSync(jsonOut, JSON.stringify({ n, rows }, null, 1));
    process.exit(0);
  }
  if (challengeIds) {
    const out: ChallengeCell[] = [];
    for (const id of challengeIds) for (const policy of policies) for (const timing of timings) for (const wo of weaponList ?? [undefined]) {
      const c = runChallengeCell(id, policy, timing, n, seedBase, wo);
      out.push(c);
      console.log(`${id.padEnd(12)} ${c.weapon.padEnd(15)} ${policy.padEnd(7)} ${timing.padEnd(10)} win ${(100 * c.wins / c.n).toFixed(0).padStart(3)}%  turns ${String(c.medianTurns).padStart(3)}  ~${c.medianMin.toFixed(1)} min  hp ${(c.meanHpWin * 100).toFixed(0)}%  mastery ${(100 * c.mastery / c.n).toFixed(0)}%  jamLoss ${c.jamLoss} illegal ${c.illegal}`);
    }
    if (jsonOut) writeFileSync(jsonOut, JSON.stringify({ n, challenges: out }, null, 1));
    process.exit(0);
  }
  const sample = only ?? [...['c1m1', 'c1m2', 'c1m3', 'c1m4', 'c1m5', 'c1m6', 'c1m7', 'c1m8'], ...[2, 3, 4, 5, 6, 7, 8, 9, 10].map(bossMissionId)];
  const cells: Cell[] = [];
  const t0 = Date.now();
  for (const mid of sample) {
    const gear = guaranteedWeapons(mid);
    // representative equipment: the newest guaranteed non-hammer weapon, plus the newest guaranteed hammer
    // when one exists (hammer charges make that family much stronger; both are reported).
    const isHammer = (id: string) => getWeapon(id)!.family === 'hammer';
    const nonHammer = gear.filter((g) => !isHammer(g));
    const hammer = gear.filter(isHammer);
    const weapons = weaponList ?? [nonHammer[nonHammer.length - 1], ...(hammer.length ? [hammer[hammer.length - 1]] : [])];
    for (const weapon of weapons) for (const policy of policies) for (const timing of timings) {
      const bk = { enc: 0, banks: 0, used: 0, expired: 0, turns: 0 };
      setDiagSink((r) => { bk.enc++; bk.banks += r.diag.banks ?? 0; bk.used += r.diag.banksUsed ?? 0; bk.expired += r.diag.banksExpired ?? 0; bk.turns += r.turns; });
      const c = runCell(mid, weapon, policy, timing, n, seedBase);
      setDiagSink(null);
      cells.push(c);
      const bankText = getWeapon(weapon)!.trait === 'warden_bank'
        ? `  banks/enc ${(bk.banks / bk.enc).toFixed(2)} used/enc ${(bk.used / bk.enc).toFixed(2)} expired/enc ${(bk.expired / bk.enc).toFixed(2)} (banks per turn ${(bk.banks / Math.max(1, bk.turns)).toFixed(3)})`
        : '';
      console.log(`${mid.padEnd(5)} ${weapon.padEnd(15)} ${policy.padEnd(7)} ${timing.padEnd(10)} win ${(100 * c.wins / c.n).toFixed(0).padStart(3)}%  turns ${String(c.medianTurns).padStart(3)}  ~${c.medianMin.toFixed(1)} min  hp ${(c.meanHpWin * 100).toFixed(0)}%  jamLoss ${c.jamLoss} illegal ${c.illegal}${bankText}`);
    }
  }
  console.log(`done in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  if (jsonOut) writeFileSync(jsonOut, JSON.stringify({ n, cells, secondsPerTurn: SECONDS_PER_TURN }, null, 1));
}
