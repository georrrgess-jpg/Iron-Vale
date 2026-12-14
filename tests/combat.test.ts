import { describe, expect, it } from 'vitest';
import {
  abilityReady,
  anchorsForSlot,
  beginDefense,
  beginStrike,
  breakout,
  breakoutCost,
  breakoutOptions,
  computeIncoming,
  createCombat,
  endTurn,
  flatGuard,
  place,
  previewPlacement,
  previewStrike,
  resolveDefense,
  resolveStrike,
  shieldedForTurn,
  stanceForTurn,
  useAbility,
  type CombatContext,
} from '../src/core/combat';
import * as combatMod from '../src/core/combat';
import { applyPlacement, canPlace, placementCells } from '../src/core/board';
import { getShape } from '../src/core/pieces';
import { findSequence } from '../src/core/solver';
import type { CombatEvent, CombatState, EncounterDef, Intent, TimingGrade } from '../src/core/types';
import { boardOf, encounter, enemy, idx, setup, trayOf, weapon } from './combat_helpers';

// ---------------------------------------------------------------- helpers

function ok(r: { state: CombatState; events: CombatEvent[]; error?: string }) {
  expect(r.error).toBeUndefined();
  return r;
}

function playTray(state: CombatState, ctx: CombatContext): CombatState {
  let s = state;
  while (s.phase === 'placement') {
    const sol = findSequence(s.board, s.reserved, s.tray.map((p) => (p ? p.cells : null)));
    if (!sol.ok) throw new Error('no sequence');
    const [slot, a] = sol.witness[0];
    s = ok(place(s, ctx, slot, a)).state;
  }
  return s;
}

function finishTurn(state: CombatState, ctx: CombatContext, sg: TimingGrade = 'miss', gg: TimingGrade[] = []): CombatState {
  let s = playTray(state, ctx);
  if (s.phase === 'strikeCue') s = ok(resolveStrike(s, ctx, sg)).state;
  if (s.phase === 'defenseCue' || s.phase === 'enemyResolve') s = ok(resolveDefense(s, ctx, gg)).state;
  if (s.phase === 'transition') s = ok(endTurn(s, ctx)).state;
  return s;
}

function placeAll(state: CombatState, ctx: CombatContext, moves: Array<[number, number]>) {
  let s = state;
  const events: CombatEvent[] = [];
  for (const [slot, a] of moves) {
    const r = ok(place(s, ctx, slot, a));
    s = r.state;
    events.push(...r.events);
  }
  return { state: s, events };
}

const CROSS = ['.#######', '#', '#', '#', '#', '#', '#', '#'];
const THREE_ROWS = ['#######.', '#######.', '#######.'];
const POKE: Intent = { name: 'Poke', damage: 1, hits: 1 };
const CALM: Intent = { name: 'Watch', damage: 0, hits: 1 };

// ---------------------------------------------------------------- acceptance scenarios

describe('acceptance scenarios (brief §12)', () => {
  it('#1 zero-clear tray: no direct damage, strike skipped, enemy response still resolves', () => {
    const { state, ctx } = setup({ board: [], tray: ['M1', 'M1', 'M1'] });
    const { state: s, events } = placeAll(state, ctx, [[0, idx(0, 0)], [1, idx(2, 2)], [2, idx(4, 4)]]);
    expect(events.find((e) => e.type === 'trayDone')).toEqual({ type: 'trayDone', strikeUnits: 0 });
    expect(s.phase).toBe('defenseCue');
    expect(resolveStrike(s, ctx, 'perfect').error).toBeDefined();
    expect(s.enemy.hp).toBe(1000);
    const d = ok(resolveDefense(s, ctx, ['miss']));
    expect(d.events).toContainEqual({ type: 'enemyAttack', grades: ['miss'], damage: 18, status: undefined, blocked: 0 });
    expect(d.state.hp).toBe(82);
    expect(d.state.phase).toBe('transition');
  });

  it('#2 crossing clear = 2 lines, 3 strike units, shared tile removed once', () => {
    const { state, ctx } = setup({ board: CROSS, tray: ['M1', 'M1', 'M1'] });
    const r = ok(place(state, ctx, 0, 0));
    const c = r.events.find((e) => e.type === 'cleared') as Extract<CombatEvent, { type: 'cleared' }>;
    expect(c.rows).toEqual([0]);
    expect(c.cols).toEqual([0]);
    expect(c.units).toBe(3);
    expect(c.guard).toBe(6);
    expect(c.cells.length).toBe(15);
    expect(new Set(c.cells).size).toBe(15);
    expect(r.state.bank.strikeUnits).toBe(3);
    expect(r.state.bank.clears).toEqual([{ placementIndex: 0, rows: [0], cols: [0], units: 3 }]);
    expect(r.state.board.every((v) => v === 0)).toBe(true);
  });

  it('prototype example: base 10, crossing, Perfect = 38; enemy 18, guard 6, Perfect guard = 6', () => {
    const { state, ctx } = setup({ weapon: weapon('greatsword'), board: CROSS, tray: ['M1', 'M1', 'M1'] });
    let s = placeAll(state, ctx, [[0, 0], [1, idx(3, 3)], [2, idx(5, 5)]]).state;
    expect(s.phase).toBe('strikeCue');
    expect(previewStrike(s, ctx, 'perfect').damage).toBe(38);
    s = ok(beginStrike(s)).state;
    expect(s.phase).toBe('strike');
    const st = ok(resolveStrike(s, ctx, 'perfect'));
    expect(st.events).toContainEqual({ type: 'strike', grade: 'perfect', damage: 38, armorBreak: 0, armorBroken: false, interrupted: false });
    expect(st.state.enemy.hp).toBe(1000 - 38);
    expect(st.state.phase).toBe('defenseCue');
    expect(flatGuard(st.state)).toBe(6);
    const d = ok(resolveDefense(ok(beginDefense(st.state)).state, ctx, ['perfect']));
    expect(d.state.hp).toBe(94);
    expect(d.state.stats.perfectStrikes).toBe(1);
    expect(d.state.stats.perfectGuards).toBe(1);
  });

  it('#3 lethal attack ends combat before guard input; threshold never heals or negates damage', () => {
    // plain lethal
    const a = setup({ enemy: enemy({ maxHp: 30 }), board: CROSS, tray: ['M1', 'M1', 'M1'] });
    let s = placeAll(a.state, a.ctx, [[0, 0], [1, idx(3, 3)], [2, idx(5, 5)]]).state;
    const r = ok(resolveStrike(s, a.ctx, 'perfect'));
    expect(r.state.phase).toBe('victory');
    expect(r.state.enemy.hp).toBe(0);
    expect(r.events.map((e) => e.type)).toEqual(['strike', 'enemyDefeated']);
    expect(r.state.hp).toBe(100);
    expect(resolveDefense(r.state, a.ctx, ['perfect']).error).toBeDefined();

    // boss: a big hit crossing both thresholds queues the LAST phase for next turn, keeps damage
    const boss = enemy({
      maxHp: 100,
      pattern: [],
      boss: {
        thresholds: [0.6, 0.25],
        phases: [
          { name: 'P0', pattern: [{ name: 'Toll', damage: 18, hits: 1 }], notice: 'p0' },
          { name: 'P1', pattern: [{ name: 'Clang', damage: 10, hits: 1 }], notice: 'p1' },
          { name: 'P2', pattern: [{ name: 'Doom', damage: 30, hits: 2 }], notice: 'Phase 3!' },
        ],
      },
    });
    const b = setup({ enemy: boss, board: CROSS, tray: ['M1', 'M1', 'M1'] });
    b.state.enemy.hp = 62;
    s = placeAll(b.state, b.ctx, [[0, 0], [1, idx(3, 3)], [2, idx(5, 5)]]).state;
    const st = ok(resolveStrike(s, b.ctx, 'perfect'));
    expect(st.state.enemy.hp).toBe(24);
    expect(st.state.enemy.pendingPhase).toBe(2);
    expect(st.state.enemy.phase).toBe(0);
    expect(st.events).toContainEqual({ type: 'phaseQueued', phase: 2, notice: 'Phase 3!' });
    expect(st.state.enemy.intent.name).toBe('Toll'); // announced attack preserved
    const d = ok(resolveDefense(st.state, b.ctx, ['miss']));
    expect(d.state.hp).toBe(100 - (18 - 6));
    const e = ok(endTurn(d.state, b.ctx));
    expect(e.events).toContainEqual({ type: 'phaseStart', phase: 2, notice: 'Phase 3!', armorRestored: false });
    expect(e.state.enemy.phase).toBe(2);
    expect(e.state.enemy.intent.name).toBe('Doom');
    expect(e.state.enemy.hp).toBe(24);

    // lethal hit on a boss: victory, no phase queued
    const c = setup({ enemy: boss, board: CROSS, tray: ['M1', 'M1', 'M1'] });
    c.state.enemy.hp = 30;
    s = placeAll(c.state, c.ctx, [[0, 0], [1, idx(3, 3)], [2, idx(5, 5)]]).state;
    const lv = ok(resolveStrike(s, c.ctx, 'perfect'));
    expect(lv.state.phase).toBe('victory');
    expect(lv.events.some((ev) => ev.type === 'phaseQueued')).toBe(false);
    expect(lv.events.find((ev) => ev.type === 'strike')).toMatchObject({ damage: 38 });
  });

  it('#3b a single threshold crossing queues the intermediate phase only', () => {
    const boss = enemy({
      maxHp: 100,
      boss: {
        thresholds: [0.6, 0.25],
        phases: [
          { name: 'P0', pattern: [JAB()], notice: 'a' },
          { name: 'P1', pattern: [JAB()], notice: 'b' },
          { name: 'P2', pattern: [JAB()], notice: 'c' },
        ],
      },
    });
    const b = setup({ enemy: boss, board: CROSS, tray: ['M1', 'M1', 'M1'] });
    b.state.enemy.hp = 65;
    const s = placeAll(b.state, b.ctx, [[0, 0], [1, idx(3, 3)], [2, idx(5, 5)]]).state;
    const st = ok(resolveStrike(s, b.ctx, 'perfect'));
    expect(st.state.enemy.hp).toBe(27);
    expect(st.state.enemy.pendingPhase).toBe(1);
  });

  it('#4 two-pulse attack consumes flat guard once and grades pulses independently', () => {
    const twoHit: Intent = { name: 'Double Cut', damage: 20, hits: 2 };
    const { state, ctx } = setup({ enemy: enemy({ pattern: [twoHit] }), board: CROSS, tray: ['M1', 'M1', 'M1'] });
    let s = placeAll(state, ctx, [[0, 0], [1, idx(3, 3)], [2, idx(5, 5)]]).state;
    s = ok(resolveStrike(s, ctx, 'miss')).state;
    // (20 - 6) = 14 -> 7 + 7 -> 3.5 (perfect) + 7 (miss) = 10.5 -> 11 (rounded once)
    const d = ok(resolveDefense(s, ctx, ['perfect', 'miss']));
    expect(d.state.hp).toBe(89);
    expect(d.events.find((e) => e.type === 'enemyAttack')).toMatchObject({ grades: ['perfect', 'miss'], damage: 11, blocked: 9 });
    // independence + single rounding
    expect(computeIncoming(twoHit, 6, ['good', 'perfect'])).toBe(9); // 5.25 + 3.5 = 8.75
    expect(computeIncoming(twoHit, 6, ['miss', 'perfect'])).toBe(11);
    expect(computeIncoming(twoHit, 0, ['miss', 'miss'])).toBe(20);
    expect(computeIncoming(twoHit, 25, ['miss', 'miss'])).toBe(0); // clamp at 0
    // missing grades count as misses
    expect(computeIncoming(twoHit, 6, ['perfect'])).toBe(11);
  });

  it('#8 boss hazard (reserved cells) is applied before generation and never forces an unsolvable tray', () => {
    const enc = encounter(enemy({ pattern: [POKE], mechanics: [{ kind: 'reserved', count: 2, every: 1 }] }));
    const w = weapon('twin');
    for (let seed = 1; seed <= 150; seed++) {
      const s = createCombat(enc, { hero: 'garrick', weapon: w, maxHp: 100, seed });
      expect(s.reserved.length).toBeLessThanOrEqual(2);
      for (const r of s.reserved) expect(s.board[r]).toBe(0);
      expect(s.phase).toBe('placement');
      expect(s.witness).not.toBeNull();
      let b = s.board;
      for (const [slot, a] of s.witness!) {
        expect(canPlace(b, s.reserved, s.tray[slot]!.cells, a)).toBe(true);
        b = applyPlacement(b, s.reserved, s.tray[slot]!.cells, a, 1).board;
      }
    }
    // a tight board where reserving two of the eight isolated sockets could strand the tray
    const { state, ctx } = setup({ enc, board: ['.#######', '#.######', '##.#####', '###.####', '####.###', '#####.##', '######.#', '#######.'] });
    state.phase = 'transition';
    const e = ok(endTurn(state, ctx)).state;
    expect(e.phase).toBe('placement');
    expect(e.witness).not.toBeNull();
    const sol = findSequence(e.board, e.reserved, e.tray.map((p) => p!.cells));
    expect(sol.ok).toBe(true);
  });
});

function JAB(): Intent {
  return { name: 'Jab', damage: 18, hits: 1 };
}

// ---------------------------------------------------------------- core rules

describe('placement, orientation, preview', () => {
  it('placed cells equal the offered cells; no rotation API exists', () => {
    const { state, ctx } = setup({ board: [], tray: ['L4a', 'T4u', 'S4h'] });
    const offered = state.tray.map((p) => p!.cells.map((c) => [c[0], c[1]]));
    const r = ok(place(state, ctx, 1, idx(3, 3)));
    const placed = r.events.find((e) => e.type === 'placed') as Extract<CombatEvent, { type: 'placed' }>;
    expect(placed.cells).toEqual(placementCells(getShape('T4u').cells, idx(3, 3)));
    expect(r.state.tray[0]!.cells.map((c) => [c[0], c[1]])).toEqual(offered[0]);
    expect(r.state.tray[2]!.cells.map((c) => [c[0], c[1]])).toEqual(offered[2]);
    for (const k of Object.keys(combatMod)) expect(k).not.toMatch(/rotat|mirror|flip/i);
  });

  it('invalid placement is rejected and does not consume the slot', () => {
    const { state, ctx } = setup({ board: ['#'], tray: ['M1', 'I5h', 'M1'] });
    const r = place(state, ctx, 0, 0);
    expect(r.error).toBeDefined();
    expect(r.state).toBe(state);
    expect(r.state.tray[0]).not.toBeNull();
    expect(place(state, ctx, 1, idx(0, 4)).error).toBeDefined(); // off board
    expect(place(state, ctx, 3, 9).error).toBeDefined();
    const done = ok(place(state, ctx, 0, 9)).state;
    expect(place(done, ctx, 0, 10).error).toBe('slot already placed');
  });

  it('previewPlacement shows projected clears and the exact strike/guard increment, without mutating', () => {
    const { state, ctx } = setup({ board: CROSS, tray: ['M1', 'M1', 'M1'] });
    const snapshot = JSON.stringify(state);
    const p = previewPlacement(state, ctx, 0, 0);
    expect(p).toMatchObject({ valid: true, rows: [0], cols: [0], strikeGain: 3, guardGain: 6, endsTray: false });
    expect(p.clearedCells.length).toBe(15);
    expect(previewPlacement(state, ctx, 0, 1).valid).toBe(false);
    expect(JSON.stringify(state)).toBe(snapshot);
    expect(anchorsForSlot(state, 0)).toContain(0);
    expect(anchorsForSlot(state, 0).length).toBe(1 + 7 * 7);
  });

  it('guard: 3 per natural line, capped at 9 per turn', () => {
    const { state, ctx } = setup({ board: ['#######.', '#######.', '#######.', '#######.'], tray: ['I4v', 'M1', 'M1'] });
    const r = ok(place(state, ctx, 0, idx(0, 7)));
    expect(r.state.bank.guard).toBe(9);
    expect(r.state.bank.strikeUnits).toBe(8); // 4 lines = 8 units
    expect(r.state.stats.maxLinesOnePlacement).toBe(4);
  });
});

describe('weapon family perks (natural clears only)', () => {
  it('twin: 2nd and 3rd consecutive clearing placements add +1 each', () => {
    const { state, ctx } = setup({ weapon: weapon('twin'), board: THREE_ROWS, tray: ['M1', 'M1', 'M1'] });
    const { state: s, events } = placeAll(state, ctx, [[0, idx(0, 7)], [1, idx(1, 7)], [2, idx(2, 7)]]);
    expect(s.bank.strikeUnits).toBe(5);
    expect(s.bank.perkUnits).toBe(2);
    expect(events.filter((e) => e.type === 'perk').length).toBe(2);
    expect(s.bank.chain).toBe(0); // reset at tray end
  });

  it('twin: chain resets on a non-clear', () => {
    const { state, ctx } = setup({ weapon: weapon('twin'), board: THREE_ROWS, tray: ['M1', 'M1', 'M1'] });
    const s = placeAll(state, ctx, [[0, idx(0, 7)], [1, idx(5, 5)], [2, idx(1, 7)]]).state;
    expect(s.bank.strikeUnits).toBe(2);
    expect(s.bank.perkUnits).toBe(0);
  });

  it('twin: chain resets at tray end (no carry into the next tray)', () => {
    const { state, ctx } = setup({ weapon: weapon('twin'), enemy: enemy({ pattern: [POKE] }), board: THREE_ROWS, tray: ['M1', 'M1', 'M1'] });
    let s = placeAll(state, ctx, [[0, idx(5, 5)], [1, idx(6, 6)], [2, idx(0, 7)]]).state;
    expect(s.bank.chain).toBe(0);
    s = ok(resolveStrike(s, ctx, 'miss')).state;
    s = ok(resolveDefense(s, ctx, ['miss'])).state;
    s = ok(endTurn(s, ctx)).state;
    s.tray = trayOf(['M1', 'M1', 'M1'], s.turn);
    s.reserved = [];
    const r = ok(place(s, ctx, 0, idx(1, 7)));
    expect(r.state.bank.strikeUnits).toBe(1);
    expect(r.events.some((e) => e.type === 'perk')).toBe(false);
  });

  it('hammer: non-clears store a charge (max 1), released once per tray by the next natural clear', () => {
    const { state, ctx } = setup({ weapon: weapon('hammer'), enemy: enemy({ pattern: [POKE] }), board: ['#######.', '#######.'], tray: ['M1', 'M1', 'M1'] });
    let r = placeAll(state, ctx, [[0, idx(4, 4)], [1, idx(5, 5)], [2, idx(6, 6)]]);
    expect(r.events.filter((e) => e.type === 'hammerCharge').map((e) => (e as { charges: number }).charges)).toEqual([1, 1, 1]);
    let s = r.state;
    expect(s.hammerCharges).toBe(1);
    expect(s.phase).toBe('defenseCue');
    s = ok(resolveDefense(s, ctx, ['miss'])).state;
    s = ok(endTurn(s, ctx)).state;
    expect(s.hammerCharges).toBe(1); // persists across turns within the encounter
    s.tray = trayOf(['M1', 'M1', 'M1'], s.turn);
    s.reserved = [];
    r = placeAll(s, ctx, [[0, idx(0, 7)], [1, idx(1, 7)]]);
    expect(r.state.bank.strikeUnits).toBe(1 + 1 + 1);
    expect(r.state.bank.perkUnits).toBe(1);
    expect(r.state.hammerCharges).toBe(0);
    expect(r.events.filter((e) => e.type === 'perk').length).toBe(1);
  });

  it('spear: +1 once per tray after a row and a column (across placements)', () => {
    // row 0 needs (0,7); col 0 has rows 2..7 + (0,0)
    const { state, ctx } = setup({ weapon: weapon('spear'), board: ['#######.', '.', '#', '#', '#', '#', '#', '#'], tray: ['M1', 'I2v', 'M1'] });
    let r = ok(place(state, ctx, 0, idx(0, 7)));
    expect(r.state.bank.strikeUnits).toBe(1);
    r = ok(place(r.state, ctx, 1, idx(0, 0)));
    expect(r.state.bank.strikeUnits).toBe(1 + 1 + 1);
    expect(r.events).toContainEqual({ type: 'perk', source: 'spear', units: 1, label: 'Row and column: +1 Attack' });
  });

  it('spear: a crossing awards it, later clears in the tray do not re-award', () => {
    const board = ['.#######', '#', '#', '#', '#', '#', '#', '#'];
    const { state, ctx } = setup({ weapon: weapon('spear'), board, tray: ['M1', 'I5h', 'I3h'] });
    let r = ok(place(state, ctx, 0, 0));
    expect(r.state.bank.strikeUnits).toBe(4);
    r.state.board = boardOf(['...#####']);
    r = ok(place(r.state, ctx, 2, 0)); // row clear
    r.state.board = boardOf(['#', '#', '#', '.', '.', '.', '.', '.']);
    r = ok(place(r.state, ctx, 1, idx(3, 0)));
    expect(r.state.bank.perkUnits).toBe(1);
  });

  it('bow: +1 if a natural clear happened and >= 32 cells are empty after the final placement', () => {
    const filler = ['#####', '#####', '#####', '#####', '#####', '#####'];
    const exact = setup({ weapon: weapon('bow'), board: ['#######.', '.', ...filler], tray: ['M1', 'M1', 'M1'] });
    let s = placeAll(exact.state, exact.ctx, [[0, idx(0, 7)], [1, idx(1, 6)], [2, idx(1, 7)]]).state;
    expect(s.board.filter((v) => v === 0).length).toBe(32);
    expect(s.bank.strikeUnits).toBe(2);
    // 31 empty: no bonus
    const tight = setup({ weapon: weapon('bow'), board: ['#######.', '.....#', ...filler], tray: ['M1', 'M1', 'M1'] });
    s = placeAll(tight.state, tight.ctx, [[0, idx(0, 7)], [1, idx(1, 6)], [2, idx(1, 7)]]).state;
    expect(s.board.filter((v) => v === 0).length).toBe(31);
    expect(s.bank.strikeUnits).toBe(1);
    // open board but no natural clear: no bonus
    const open = setup({ weapon: weapon('bow'), board: [], tray: ['M1', 'M1', 'M1'] });
    s = placeAll(open.state, open.ctx, [[0, 0], [1, 9], [2, 18]]).state;
    expect(s.bank.strikeUnits).toBe(0);
    // preview of the final placement includes the bow bonus
    const pv = setup({ weapon: weapon('bow'), board: ['#######.'], tray: ['M1', null, null] });
    expect(previewPlacement(pv.state, pv.ctx, 0, idx(0, 7)).strikeGain).toBe(2);
  });

  it('greatsword: a multi-line placement doubles its break; riftbreaker triples; single lines do not', () => {
    const armored = enemy({ armor: 20 });
    const g = setup({ weapon: weapon('greatsword'), enemy: armored, board: CROSS, tray: ['M1', 'M1', 'M1'] });
    let r = ok(place(g.state, g.ctx, 0, 0));
    expect(r.state.bank.armorBreak).toBe(6);
    expect(r.state.bank.strikeUnits).toBe(3);
    const rift = setup({ weapon: weapon('greatsword', { trait: 'rift_triple_break' }), enemy: armored, board: CROSS, tray: ['M1', 'M1', 'M1'] });
    r = ok(place(rift.state, rift.ctx, 0, 0));
    expect(r.state.bank.armorBreak).toBe(9);
    const single = setup({ weapon: weapon('greatsword'), enemy: armored, board: ['#######.'], tray: ['M1', 'M1', 'M1'] });
    r = ok(place(single.state, single.ctx, 0, 7));
    expect(r.state.bank.armorBreak).toBe(1);
    // strike applies the break before timing
    let s = placeAll(g.state, g.ctx, [[0, 0], [1, idx(3, 3)], [2, idx(5, 5)]]).state;
    s = ok(resolveStrike(s, g.ctx, 'perfect')).state;
    expect(s.enemy.armor).toBe(14);
  });

  it('ability removals and breakout never trigger clears or perks', () => {
    const { state, ctx } = setup({ hero: 'vela', weapon: weapon('hammer'), board: THREE_ROWS, tray: ['M1', 'M1', 'M1'] });
    const r = ok(useAbility(state, ctx, { cells: [0, 1] }));
    expect(r.events.map((e) => e.type)).toEqual(['ability']);
    expect(r.state.bank).toEqual(state.bank);
    expect(r.state.hammerCharges).toBe(0);
    expect(r.state.board[0]).toBe(0);
    expect(r.state.board[1]).toBe(0);
  });
});

describe('armor, interrupts, weapon traits', () => {
  const armored = (armor: number, intent: Intent = JAB()) => enemy({ armor, pattern: [intent] });

  it('armor reduces HP damage by 20% while it remains', () => {
    const { state, ctx } = setup({ enemy: armored(20), board: CROSS, tray: ['M1', 'M1', 'M1'] });
    let s = placeAll(state, ctx, [[0, 0], [1, idx(3, 3)], [2, idx(5, 5)]]).state;
    const r = ok(resolveStrike(s, ctx, 'miss'));
    expect(r.events.find((e) => e.type === 'strike')).toMatchObject({ damage: 24, armorBreak: 3, armorBroken: false });
    expect(r.state.enemy.armor).toBe(17);
    s = r.state;
    expect(s.phase).toBe('defenseCue');
  });

  it('an attack that breaks armor deals damage in the exposed state; interruptible attacks are cancelled', () => {
    const intent: Intent = { name: 'Cleave', damage: 30, hits: 1, interruptible: true };
    const { state, ctx } = setup({ enemy: armored(3, intent), board: CROSS, tray: ['M1', 'M1', 'M1'] });
    const s = placeAll(state, ctx, [[0, 0], [1, idx(3, 3)], [2, idx(5, 5)]]).state;
    expect(previewStrike(s, ctx, 'miss')).toMatchObject({ breaksArmor: true, interrupts: true, damage: 30 });
    const r = ok(resolveStrike(s, ctx, 'miss'));
    expect(r.events.find((e) => e.type === 'strike')).toMatchObject({ damage: 30, armorBroken: true, interrupted: true });
    expect(r.state.enemy.armorBroken).toBe(true);
    expect(r.state.phase).toBe('transition');
    const e = ok(endTurn(r.state, ctx));
    expect(e.state.hp).toBe(100);
    expect(e.state.enemy.armorBroken).toBe(true); // stays broken
  });

  it('breaking armor does not cancel a non-interruptible attack', () => {
    const { state, ctx } = setup({ enemy: armored(3), board: CROSS, tray: ['M1', 'M1', 'M1'] });
    const s = placeAll(state, ctx, [[0, 0], [1, idx(3, 3)], [2, idx(5, 5)]]).state;
    const r = ok(resolveStrike(s, ctx, 'miss'));
    expect(r.state.enemy.armorBroken).toBe(true);
    expect(r.state.interruptedThisTurn).toBe(false);
    expect(r.state.phase).toBe('defenseCue');
  });

  it('bellbreaker: armor-breaking attack gains +1 strike unit (no extra break), once per turn', () => {
    const { state, ctx } = setup({ weapon: weapon('greatsword', { trait: 'bell_bonus_unit' }), enemy: armored(5), board: CROSS, tray: ['M1', 'M1', 'M1'] });
    const s = placeAll(state, ctx, [[0, 0], [1, idx(3, 3)], [2, idx(5, 5)]]).state;
    const r = ok(resolveStrike(s, ctx, 'miss'));
    expect(r.events.find((e) => e.type === 'strike')).toMatchObject({ damage: 40, armorBreak: 6, armorBroken: true });
    expect(r.state.bellBonusUsed).toBe(true);
  });

  it('dawnspike: Perfect strike restores 2 HP, capped at max HP', () => {
    const w = weapon('spear', { trait: 'dawn_perfect_heal' });
    const a = setup({ weapon: w, hp: 50, board: CROSS, tray: ['M1', 'M1', 'M1'] });
    let s = placeAll(a.state, a.ctx, [[0, 0], [1, idx(3, 3)], [2, idx(5, 5)]]).state;
    let r = ok(resolveStrike(s, a.ctx, 'perfect'));
    expect(r.state.hp).toBe(52);
    expect(r.events).toContainEqual({ type: 'heal', amount: 2 });
    const b = setup({ weapon: w, hp: 99, board: CROSS, tray: ['M1', 'M1', 'M1'] });
    s = placeAll(b.state, b.ctx, [[0, 0], [1, idx(3, 3)], [2, idx(5, 5)]]).state;
    r = ok(resolveStrike(s, b.ctx, 'perfect'));
    expect(r.state.hp).toBe(100);
    s = placeAll(setup({ weapon: w, hp: 50, board: CROSS, tray: ['M1', 'M1', 'M1'] }).state, b.ctx, [[0, 0], [1, 27], [2, 45]]).state;
    expect(ok(resolveStrike(s, b.ctx, 'good')).state.hp).toBe(50);
  });

  it('mastery multiplier scales base attack; rounding happens once at the end', () => {
    const { state, ctx } = setup({ attackMultiplier: 1.1, board: CROSS, tray: ['M1', 'M1', 'M1'] });
    const s = placeAll(state, ctx, [[0, 0], [1, idx(3, 3)], [2, idx(5, 5)]]).state;
    expect(previewStrike(s, ctx, 'miss').damage).toBe(33);
    expect(previewStrike(s, ctx, 'good').damage).toBe(36); // 36.3
    expect(previewStrike(s, ctx, 'perfect').damage).toBe(41); // 41.25
  });

  it('boss phase restores armor only when the phase says so, with a notice', () => {
    const boss = enemy({
      maxHp: 100,
      armor: 3,
      boss: {
        thresholds: [0.6],
        phases: [
          { name: 'P0', pattern: [JAB()], notice: 'a' },
          { name: 'P1', pattern: [JAB()], restoreArmor: true, notice: 'The bell re-forges its plating!' },
        ],
      },
    });
    const { state, ctx } = setup({ enemy: boss, board: CROSS, tray: ['M1', 'M1', 'M1'] });
    state.enemy.hp = 50;
    let s = placeAll(state, ctx, [[0, 0], [1, idx(3, 3)], [2, idx(5, 5)]]).state;
    s = ok(resolveStrike(s, ctx, 'miss')).state;
    expect(s.enemy.armorBroken).toBe(true);
    s = ok(resolveDefense(s, ctx, ['miss'])).state;
    const e = ok(endTurn(s, ctx));
    expect(e.events).toContainEqual({ type: 'phaseStart', phase: 1, notice: 'The bell re-forges its plating!', armorRestored: true });
    expect(e.state.enemy.armor).toBe(3);
    expect(e.state.enemy.armorBroken).toBe(false);
  });
});

describe('hero abilities', () => {
  it('Brace: +6 guard above the 9 cap, applied once to the budget', () => {
    const { state, ctx } = setup({ enemy: enemy({ pattern: [{ name: 'Big', damage: 18, hits: 1 }] }), board: THREE_ROWS, tray: ['M1', 'M1', 'M1'] });
    let s = ok(useAbility(state, ctx)).state;
    expect(s.bank.abilityGuard).toBe(6);
    s = placeAll(s, ctx, [[0, idx(0, 7)], [1, idx(1, 7)], [2, idx(2, 7)]]).state;
    expect(s.bank.guard).toBe(9);
    expect(flatGuard(s)).toBe(15);
    s = ok(resolveStrike(s, ctx, 'miss')).state;
    const d = ok(resolveDefense(s, ctx, ['miss']));
    expect(d.state.hp).toBe(97);
    // guard expires at turn end
    const e = ok(endTurn(d.state, ctx)).state;
    expect(flatGuard(e)).toBe(0);
  });

  it('cooldown: used on turn T, ready again at the start of turn T+4; persists through boss phases', () => {
    const boss = enemy({
      maxHp: 100000,
      pattern: [],
      boss: { thresholds: [0.6], phases: [{ name: 'P0', pattern: [POKE], notice: 'a' }, { name: 'P1', pattern: [POKE], notice: 'b' }] },
    });
    const { state, ctx } = setup({ enemy: boss, seed: 11 });
    expect(abilityReady(state)).toBe(true); // ready at encounter start
    let s = ok(useAbility(state, ctx)).state;
    expect(useAbility(s, ctx).error).toBe('ability on cooldown');
    s.enemy.pendingPhase = 1; // force a phase transition at end of this turn
    const readyAt: Record<number, boolean> = {};
    for (let i = 0; i < 5; i++) {
      s = finishTurn(s, ctx);
      readyAt[s.turn] = abilityReady(s);
    }
    expect(s.enemy.phase).toBe(1);
    expect(readyAt).toEqual({ 2: false, 3: false, 4: false, 5: true, 6: true });
  });

  it('abilities only during placement (or jam)', () => {
    const { state, ctx } = setup({ board: CROSS, tray: ['M1', 'M1', 'M1'] });
    const s = placeAll(state, ctx, [[0, 0], [1, idx(3, 3)], [2, idx(5, 5)]]).state;
    expect(s.phase).toBe('strikeCue');
    expect(useAbility(s, ctx).error).toBeDefined();
  });

  it('Bast +8; Kite widens timing 40%; Brann cancels status; Nyx swaps to a fixed 2-cell bar', () => {
    const b = setup({ hero: 'bast' });
    expect(ok(useAbility(b.state, b.ctx)).state.bank.abilityGuard).toBe(8);
    const k = setup({ hero: 'kite' });
    expect(ok(useAbility(k.state, k.ctx)).state.bank.timingWiden).toBe(0.4);

    const burnIntent: Intent = { name: 'Firebrand', damage: 4, hits: 1, status: 'burn' };
    const br = setup({ hero: 'brann', enemy: enemy({ pattern: [burnIntent] }), board: [], tray: ['M1', 'M1', 'M1'] });
    let s = ok(useAbility(br.state, br.ctx)).state;
    expect(s.enemy.intent.status).toBeUndefined();
    expect(s.enemy.intent.damage).toBe(4);
    s = placeAll(s, br.ctx, [[0, 0], [1, 9], [2, 18]]).state;
    s = ok(resolveDefense(s, br.ctx, ['miss'])).state;
    expect(s.statuses).toEqual([]);
    expect(s.hp).toBe(96);
    const br2 = setup({ hero: 'brann' });
    // nothing to cancel: Ward still helps (35% off the next attack)
    const hit: Intent = { name: 'Smash', damage: 20, hits: 1 };
    const br3 = setup({ hero: 'brann', enemy: enemy({ pattern: [hit] }), board: [], tray: ['M1', 'M1', 'M1'] });
    expect(abilityReady(br3.state)).toBe(true);
    let w = ok(useAbility(br3.state, br3.ctx)).state;
    expect(w.wardBlock).toBe(combatMod.WARD_BLOCK);
    expect(w.abilityCooldown).toBeGreaterThan(0);
    w = placeAll(w, br3.ctx, [[0, 0], [1, 9], [2, 18]]).state;
    w = ok(resolveDefense(w, br3.ctx, ['miss'])).state;
    expect(w.hp).toBe(100 - Math.round(20 * (1 - combatMod.WARD_BLOCK)));
    expect(w.wardBlock).toBe(0);
    expect(br2.state.wardBlock).toBeUndefined();

    const n = setup({ hero: 'nyx', board: [], tray: ['O9', 'L5a', 'M1'] });
    expect(useAbility(n.state, n.ctx, {}).error).toBeDefined();
    const nr = ok(useAbility(n.state, n.ctx, { slot: 0 }));
    expect(nr.state.tray[0]!.shapeId).toBe('I2h');
    expect(nr.state.tray[0]!.cells).toEqual([[0, 0], [0, 1]]);
    expect(nr.state.tray[1]!.shapeId).toBe('L5a');
  });

  it('Vela removes up to two occupied cells only', () => {
    const v = setup({ hero: 'vela', board: ['##'] });
    expect(useAbility(v.state, v.ctx, { cells: [0, 1, 2] }).error).toBeDefined();
    expect(useAbility(v.state, v.ctx, { cells: [5] }).error).toBeDefined();
    expect(ok(useAbility(v.state, v.ctx, { cells: [1] })).state.board[1]).toBe(0);
  });
});

describe('statuses and chapter mechanics', () => {
  it('burn: 2 damage per turn for 2 turns', () => {
    const { state, ctx } = setup({ enemy: enemy({ pattern: [{ name: 'Ember', damage: 0, hits: 1, status: 'burn' }, CALM, CALM, CALM] }), board: [], tray: ['M1', 'M1', 'M1'] });
    let s = placeAll(state, ctx, [[0, 0], [1, 9], [2, 18]]).state;
    expect(s.phase).toBe('enemyResolve'); // zero damage intent skips defense timing
    s = ok(resolveDefense(s, ctx, [])).state;
    expect(s.statuses).toEqual([{ id: 'burn', turns: 2 }]);
    let e = ok(endTurn(s, ctx));
    expect(e.events).toContainEqual({ type: 'statusTick', id: 'burn', damage: 2 });
    expect(e.state.hp).toBe(98);
    s = finishTurn(e.state, ctx);
    expect(s.hp).toBe(100 - 2 - 2);
    expect(s.statuses).toEqual([]);
    s = finishTurn(s, ctx);
    expect(s.hp).toBe(100 - 2 - 2);
  });

  it("weaken halves the next tray's guard gain; seal adds 2 to the ability cooldown", () => {
    const { state, ctx } = setup({ enemy: enemy({ pattern: [{ name: 'Hex', damage: 2, hits: 1, status: 'weaken' }, POKE] }), board: [], tray: ['M1', 'M1', 'M1'] });
    let s = placeAll(state, ctx, [[0, 0], [1, 9], [2, 18]]).state;
    s = ok(resolveDefense(s, ctx, ['miss'])).state;
    s = ok(endTurn(s, ctx)).state;
    s.board = boardOf(THREE_ROWS);
    s.tray = trayOf(['M1', 'M1', 'M1'], s.turn);
    s.reserved = [];
    let r = ok(place(s, ctx, 0, idx(0, 7)));
    expect(r.state.bank.guard).toBe(1); // floor(3 / 2)
    r = ok(place(r.state, ctx, 1, idx(1, 7)));
    expect(r.state.bank.guard).toBe(3);

    const seal = setup({ enemy: enemy({ pattern: [{ name: 'Seal', damage: 2, hits: 1, status: 'seal' }] }), board: [], tray: ['M1', 'M1', 'M1'] });
    s = placeAll(seal.state, seal.ctx, [[0, 0], [1, 9], [2, 18]]).state;
    s = ok(resolveDefense(s, seal.ctx, ['miss'])).state;
    expect(s.abilityCooldown).toBe(2);
  });

  it('thorns: clearing the tile removes the marker; a missed deadline deals the announced damage', () => {
    const enc: EncounterDef = encounter(enemy({ pattern: [POKE], mechanics: [{ kind: 'thorns', every: 1, deadline: 1, damage: 5 }] }));
    const fresh = createCombat(enc, { hero: 'garrick', weapon: weapon('twin'), maxHp: 100, seed: 3 });
    expect(fresh.thorns.length).toBe(1);
    expect(fresh.board[fresh.thorns[0].index]).not.toBe(0);
    expect(fresh.thorns[0].deadline).toBe(1);

    const a = setup({ enc, board: THREE_ROWS, tray: ['M1', 'M1', 'M1'] });
    a.state.thorns = [{ index: idx(0, 0), deadline: 1 }, { index: idx(2, 0), deadline: 1 }];
    let s = placeAll(a.state, a.ctx, [[0, idx(0, 7)], [1, idx(5, 5)], [2, idx(6, 6)]]).state;
    expect(s.thorns).toEqual([{ index: idx(2, 0), deadline: 1 }]);
    s = ok(resolveStrike(s, a.ctx, 'miss')).state;
    s = ok(resolveDefense(s, a.ctx, ['miss'])).state;
    const e = ok(endTurn(s, a.ctx));
    expect(e.events).toContainEqual({ type: 'thornBurst', index: idx(2, 0), damage: 5 });
    expect(e.state.hp).toBe(100 - 5); // the 1-damage poke was fully guarded by the row clear
    expect(e.state.thorns.some((t) => t.index === idx(2, 0))).toBe(false);
  });

  it('shielded turns alternate and halve damage', () => {
    const enc = encounter(enemy({ mechanics: [{ kind: 'shielded', every: 2 }] }));
    expect([1, 2, 3, 4].map((t) => shieldedForTurn(enc, t))).toEqual([false, true, false, true]);
    const { state, ctx } = setup({ enc, board: CROSS, tray: ['M1', 'M1', 'M1'] });
    state.enemy.shielded = true;
    const s = placeAll(state, ctx, [[0, 0], [1, idx(3, 3)], [2, idx(5, 5)]]).state;
    expect(previewStrike(s, ctx, 'miss').damage).toBe(15);
  });

  it('stance: announced from the turn number; favoured direction adds +1 unit per line', () => {
    const enc = encounter(enemy({ mechanics: [{ kind: 'stance', every: 2 }] }));
    expect([1, 2, 3, 4, 5].map((t) => stanceForTurn(enc, t))).toEqual(['rows', 'rows', 'cols', 'cols', 'rows']);
    const { state, ctx } = setup({ enc, board: CROSS, tray: ['M1', 'M1', 'M1'] });
    expect(state.enemy.stance).toBe('rows');
    const r = ok(place(state, ctx, 0, 0));
    expect(r.state.bank.strikeUnits).toBe(4); // crossing 3 + row stance 1
    state.enemy.stance = 'cols';
    expect(ok(place(state, ctx, 0, 0)).state.bank.strikeUnits).toBe(4);
    state.enemy.stance = null;
    expect(ok(place(state, ctx, 0, 0)).state.bank.strikeUnits).toBe(3);
  });

  it('reserved cells are unavailable to placement', () => {
    const { state, ctx } = setup({ board: [], tray: ['M1', 'M1', 'M1'] });
    state.reserved = [5];
    expect(place(state, ctx, 0, 5).error).toBeDefined();
    expect(previewPlacement(state, ctx, 0, 5).valid).toBe(false);
  });
});

describe('jam and breakout', () => {
  // no I5h fits anywhere; a 2×2 breakout at (0,1) opens row 1 cols 0..4
  const JAM = ['.#..#...', '..#..#..', '.#..#...', '..#..#..', '.#..#...', '..#..#..', '.#..#...', '..#..#..'];
  // no I5h fits, and no single 2×2 removal can open a 5-run
  const HOPELESS = ['.#.#.#..', '..#.#.#.', '.#.#.#..', '..#.#.#.', '.#.#.#..', '..#.#.#.', '.#.#.#..', '..#.#.#.'];

  it('the first Breakout of a fight is free; the second costs ceil(15% max HP); a third jam is a defeat', () => {
    const { state, ctx } = setup({ board: JAM, tray: ['M1', 'I5h', null] });
    const j = ok(place(state, ctx, 0, idx(7, 7)));
    expect(breakoutCost(j.state)).toBe(0);
    const b = ok(breakout(j.state, ctx, idx(0, 1)));
    expect(b.state.hp).toBe(100);
    expect(b.state.freeBreakoutUsed).toBe(true);
    expect(b.state.breakoutUsed).toBe(false);
    expect(b.events).toEqual([{ type: 'breakout', cells: [idx(0, 1), idx(1, 2)], hpCost: 0 }]);
    expect(breakoutCost(b.state)).toBe(15);
    // jam again: the second Breakout is available but paid
    const again = { ...b.state, phase: 'jam' as const };
    const b2 = ok(breakout(again, ctx, breakoutOptions(again)[0]));
    expect(b2.state.hp).toBe(85);
    expect(b2.state.breakoutUsed).toBe(true);
  });

  it('jam -> paid Breakout: clears a 2×2, costs ceil(15% max HP), grants nothing, play continues', () => {
    const { state, ctx } = setup({ board: JAM, tray: ['M1', 'I5h', null] });
    state.freeBreakoutUsed = true;
    const j = ok(place(state, ctx, 0, idx(7, 7)));
    expect(j.state.phase).toBe('jam');
    expect(j.events.map((e) => e.type)).toEqual(['placed', 'jam']);
    const opts = breakoutOptions(j.state);
    expect(opts).toContain(idx(0, 1));
    expect(breakout(j.state, ctx, idx(7, 7)).error).toBeDefined(); // invalid area
    expect(breakoutCost(j.state)).toBe(15);
    const b = ok(breakout(j.state, ctx, idx(0, 1)));
    expect(b.state.phase).toBe('placement');
    expect(b.state.hp).toBe(85);
    expect(b.state.breakoutUsed).toBe(true);
    expect(b.events).toEqual([{ type: 'breakout', cells: [idx(0, 1), idx(1, 2)], hpCost: 15 }]);
    expect(b.state.bank).toEqual(j.state.bank);
    const fin = ok(place(b.state, ctx, 1, idx(1, 0)));
    expect(fin.state.phase).toBe('defenseCue');
  });

  it('breakout never drops HP below 1', () => {
    const { state, ctx } = setup({ board: JAM, tray: ['M1', 'I5h', null], hp: 10 });
    state.freeBreakoutUsed = true;
    const j = ok(place(state, ctx, 0, idx(7, 7))).state;
    const b = ok(breakout(j, ctx, idx(0, 1)));
    expect(b.state.hp).toBe(1);
    expect(b.events[0]).toMatchObject({ hpCost: 9 });
  });

  it('jamming again after the breakout is used is a defeat', () => {
    const { state, ctx } = setup({ board: JAM, tray: ['M1', 'I5h', null] });
    state.breakoutUsed = true;
    const r = ok(place(state, ctx, 0, idx(7, 7)));
    expect(r.state.phase).toBe('defeat');
    expect(r.events.map((e) => e.type)).toEqual(['placed', 'jam', 'playerDefeated']);
    expect(breakout(r.state, ctx, idx(0, 1)).error).toBeDefined();
  });

  it('a jam no breakout area can fix is a defeat', () => {
    const { state, ctx } = setup({ board: HOPELESS, tray: ['M1', 'I5h', null] });
    const r = ok(place(state, ctx, 0, idx(7, 7)));
    expect(r.state.phase).toBe('defeat');
  });

  it('a ready board ability resolves first (Vela), even with breakout spent', () => {
    const { state, ctx } = setup({ hero: 'vela', board: JAM, tray: ['M1', 'I5h', null] });
    state.breakoutUsed = true;
    const j = ok(place(state, ctx, 0, idx(7, 7))).state;
    expect(j.phase).toBe('jam');
    expect(ok(useAbility(j, ctx, { cells: [idx(0, 1)] })).state.phase).toBe('defeat'); // removal that does not help
    const v = ok(useAbility(j, ctx, { cells: [idx(0, 4)] }));
    expect(v.state.phase).toBe('placement');
    expect(v.state.breakoutUsed).toBe(true);
  });
});

describe('determinism and saves', () => {
  it('same seed -> identical encounter; tutorial start cells and authored trays are honoured', () => {
    const enc = encounter(enemy());
    const w = weapon('greatsword');
    const a = createCombat(enc, { hero: 'garrick', weapon: w, maxHp: 100, seed: 99 });
    const b = createCombat(enc, { hero: 'garrick', weapon: w, maxHp: 100, seed: 99 });
    expect(a).toEqual(b);
    const occupied = a.board.filter((v) => v !== 0).length;
    expect(occupied).toBeGreaterThanOrEqual(12);
    expect(occupied).toBeLessThanOrEqual(18);

    const startCells: Array<[number, 1 | 2 | 3 | 4]> = [];
    for (let c = 0; c < 6; c++) startCells.push([idx(7, c), 1]);
    for (let r = 0; r < 8; r++) if (startCells.length < 14) startCells.push([idx(r, 7), 2]);
    const tut = encounter(enemy(), { startCells, authoredTrays: [['I2h', 'O4', 'M1'], ['I3h', 'I3v', 'L3a']], tutorial: 'place' });
    const t = createCombat(tut, { hero: 'garrick', weapon: w, maxHp: 100, seed: 1 });
    expect(t.board.filter((v) => v !== 0).length).toBe(14);
    expect(t.tray.map((p) => p!.shapeId)).toEqual(['I2h', 'O4', 'M1']);
    const t2 = finishTurn(t, { encounter: tut, weapon: w });
    expect(t2.tray.map((p) => p!.shapeId)).toEqual(['I3h', 'I3v', 'L3a']);
  });

  it('saving after every committed action and resuming is exact', () => {
    const enc = encounter(enemy({ pattern: [POKE, { name: 'Twin', damage: 4, hits: 2 }] }));
    const ctx: CombatContext = { encounter: enc, weapon: weapon('hammer') };
    let live = createCombat(enc, { hero: 'garrick', weapon: ctx.weapon, maxHp: 100, seed: 5 });
    let saved = JSON.parse(JSON.stringify(live)) as CombatState;
    {
      // step one action at a time, round-tripping the saved copy through JSON
      const step = (s: CombatState): CombatState => {
        if (s.phase === 'placement') {
          const sol = findSequence(s.board, s.reserved, s.tray.map((p) => (p ? p.cells : null)));
          if (!sol.ok) throw new Error('unsolvable');
          return ok(place(s, ctx, sol.witness[0][0], sol.witness[0][1])).state;
        }
        if (s.phase === 'strikeCue') return ok(resolveStrike(s, ctx, 'good')).state;
        if (s.phase === 'defenseCue' || s.phase === 'enemyResolve') return ok(resolveDefense(s, ctx, ['perfect', 'miss'])).state;
        return ok(endTurn(s, ctx)).state;
      };
      for (let i = 0; i < 80 && live.phase !== 'victory' && live.phase !== 'defeat'; i++) {
        live = step(live);
        saved = JSON.parse(JSON.stringify(step(saved)));
        expect(saved).toEqual(live);
      }
    }
    expect(live.turn).toBeGreaterThan(5);
  });

  it('long seeded runs never hang and every dealt tray is solvable (stats tracked)', () => {
    const enc = encounter(enemy({ maxHp: 100000, pattern: [POKE], mechanics: [{ kind: 'reserved', count: 2, every: 2 }, { kind: 'thorns', every: 3, deadline: 2, damage: 0 }] }));
    const ctx: CombatContext = { encounter: enc, weapon: weapon('spear') };
    for (let seed = 1; seed <= 20; seed++) {
      let s = createCombat(enc, { hero: 'garrick', weapon: ctx.weapon, maxHp: 1000, seed });
      for (let i = 0; i < 25; i++) {
        expect(s.phase).toBe('placement');
        expect(findSequence(s.board, s.reserved, s.tray.map((p) => p!.cells)).ok).toBe(true);
        s = finishTurn(s, ctx);
      }
      expect(s.stats.turns).toBe(26);
      expect(s.stats.maxLinesOneTray).toBeGreaterThan(0);
    }
  });
});
