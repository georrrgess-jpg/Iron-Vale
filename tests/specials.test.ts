import { describe, expect, it } from 'vitest';
import {
  BOARD_CLEAR_UNITS, COMBO_UNITS, GEM_UNITS, HEART_HEAL, STONE_COLOR,
  createCombat, endTurn, hexTarget, place, previewStrike, resolveDefense, resolveStrike, wholeStones, type CombatContext,
} from '../src/core/combat';
import { findSequence } from '../src/core/solver';
import { MISSIONS } from '../src/core/content/campaign';
import type { CombatEvent, CombatState, EncounterDef, Intent, TimingGrade } from '../src/core/types';
import { boardOf, encounter, enemy, idx, setup, trayOf, weapon } from './combat_helpers';

function ok(r: { state: CombatState; events: CombatEvent[]; error?: string }) {
  expect(r.error).toBeUndefined();
  return r;
}
const ev = <T extends CombatEvent['type']>(events: CombatEvent[], type: T) => events.filter((e) => e.type === type) as Array<Extract<CombatEvent, { type: T }>>;

function playTray(state: CombatState, ctx: CombatContext): { state: CombatState; events: CombatEvent[] } {
  let s = state;
  const events: CombatEvent[] = [];
  while (s.phase === 'placement') {
    const sol = findSequence(s.board, s.reserved, s.tray.map((p) => (p ? p.cells : null)), 200000, wholeStones(s));
    if (!sol.ok) throw new Error('no sequence');
    const [slot, a] = sol.witness[0];
    const r = ok(place(s, ctx, slot, a));
    s = r.state; events.push(...r.events);
  }
  return { state: s, events };
}
function finishTurn(state: CombatState, ctx: CombatContext, sg: TimingGrade = 'good'): { state: CombatState; events: CombatEvent[] } {
  const p = playTray(state, ctx);
  let s = p.state;
  const events = p.events;
  const step = (r: { state: CombatState; events: CombatEvent[] }) => { s = ok(r).state; events.push(...r.events); };
  if (s.phase === 'strikeCue') step(resolveStrike(s, ctx, sg));
  if (s.phase === 'defenseCue' || s.phase === 'enemyResolve') step(resolveDefense(s, ctx, ['good', 'good', 'good'].slice(0, s.enemy.intent.hits) as TimingGrade[]));
  if (s.phase === 'transition') step(endTurn(s, ctx));
  return { state: s, events };
}

describe('gems and hearts', () => {
  it('a gem pays +1 Attack when its line clears, then leaves the board', () => {
    const { state, ctx } = setup({ board: ['#######.'], tray: ['M1', 'M1', 'M1'] });
    state.gems = [{ index: idx(0, 7), kind: 'gem' }];
    const before = state.bank.strikeUnits;
    const r = ok(place(state, ctx, 0, idx(0, 7)));
    const g = ev(r.events, 'gem');
    expect(g).toHaveLength(1);
    expect(g[0].units).toBe(GEM_UNITS);
    expect(r.state.bank.strikeUnits - before).toBe(1 + GEM_UNITS);
    expect(r.state.gems ?? []).toHaveLength(0);
  });
  it('a gem under a placed tile that does not clear stays until its line clears', () => {
    const { state, ctx } = setup({ board: ['######..'], tray: ['M1', 'M1', 'M1'] });
    state.gems = [{ index: idx(0, 7), kind: 'gem' }];
    const r = ok(place(state, ctx, 0, idx(0, 7)));
    expect(ev(r.events, 'gem')).toHaveLength(0);
    expect(r.state.gems).toHaveLength(1);
    const r2 = ok(place(r.state, ctx, 1, idx(0, 6)));
    expect(ev(r2.events, 'gem')).toHaveLength(1);
  });
  it('a heart heals (capped at max HP) instead of adding Attack', () => {
    const { state, ctx } = setup({ board: ['#######.'], tray: ['M1', 'M1', 'M1'], hp: 50, maxHp: 100 });
    state.gems = [{ index: idx(0, 7), kind: 'heart' }];
    const r = ok(place(state, ctx, 0, idx(0, 7)));
    expect(r.state.hp).toBe(50 + HEART_HEAL);
    expect(ev(r.events, 'gem')[0].heal).toBe(HEART_HEAL);
    const full = setup({ board: ['#######.'], tray: ['M1', 'M1', 'M1'], hp: 98, maxHp: 100 });
    full.state.gems = [{ index: idx(0, 7), kind: 'heart' }];
    expect(ok(place(full.state, full.ctx, 0, idx(0, 7))).state.hp).toBe(100);
  });
  it('spawns on an empty socket of a 3-6 full line, on turn 1 and then every `every` turns, up to max', () => {
    const enc: EncounterDef = { ...encounter(enemy({ pattern: [{ name: 'Poke', damage: 1, hits: 1 }] })), startCells: [0, 1, 2, 3, 8, 9, 10].map((i) => [i, 1] as [number, 1]), gems: { every: 2, max: 1 } };
    const s = createCombat(enc, { hero: 'garrick', weapon: weapon('twin'), maxHp: 100, seed: 11 });
    expect(s.gems).toHaveLength(1);
    const g = s.gems![0];
    expect(s.board[g.index]).toBe(0);
    expect(Math.floor(g.index / 8)).toBeLessThan(2);
  });
});

describe('stones', () => {
  it('need two clears: the first cracks them (they stay), the second removes them', () => {
    const { state, ctx } = setup({ board: ['#######.', '#######.'], tray: ['M1', 'M1', 'M1'] });
    state.board[idx(0, 0)] = STONE_COLOR;
    state.stones = [{ index: idx(0, 0), hp: 2 }];
    const r = ok(place(state, ctx, 0, idx(0, 7)));
    expect(ev(r.events, 'stoneCrack')[0].cells).toEqual([idx(0, 0)]);
    expect(r.state.board[idx(0, 0)]).not.toBe(0);
    expect(r.state.stones).toEqual([{ index: idx(0, 0), hp: 1 }]);
    // refill row 0 except one socket and clear it again
    for (let c = 1; c < 7; c++) r.state.board[idx(0, c)] = 1;
    const r2 = ok(place(r.state, ctx, 1, idx(0, 7)));
    expect(r2.state.board[idx(0, 0)]).toBe(0);
    expect(r2.state.stones ?? []).toHaveLength(0);
  });
  it('the solver models whole stones exactly (a clear through a whole stone keeps that socket full)', () => {
    // row 0 full but for (0,7); a whole stone at (0,0). Two monominoes in (0,7): the first clears the row (stone cracks,
    // stays), so the second cannot fit at (0,0) but can refill (0,7).
    const b = boardOf(['#######.']);
    const one = [[0, 0]] as Array<[number, number]>;
    const r = findSequence(b, [], [one, one, null], 50000, [idx(0, 0)]);
    expect(r.ok).toBe(true);
    // a full board of whole stones but one socket: the clear only cracks them, so a domino has nowhere to go after it
    const full = boardOf(['########', '########', '########', '########', '########', '########', '########', '#######.']);
    const sticky = Array.from({ length: 63 }, (_, i) => i);
    const domino = [[0, 0], [0, 1]] as Array<[number, number]>;
    expect(findSequence(full, [], [one, domino, null], 50000, sticky).ok).toBe(false);
    expect(findSequence(full, [], [one, domino, null], 50000, []).ok).toBe(true);
  });
  it('drop onto empty sockets (never a gem, never filling a line past 6) and survive a JSON round trip', () => {
    const drop: Intent = { name: 'Rubble', damage: 3, hits: 1, stones: 2 };
    const { state, ctx } = setup({ enemy: enemy({ pattern: [drop] }), board: ['#######.'], tray: ['M1', 'M1', 'M1'] });
    state.enemy.intent = drop;
    state.gems = [{ index: idx(5, 5), kind: 'gem' }];
    const t = finishTurn(state, ctx);
    const d = ev(t.events, 'stonesDrop');
    expect(d).toHaveLength(1);
    expect(d[0].cells).toHaveLength(2);
    for (const i of d[0].cells) expect(i).not.toBe(idx(5, 5));
    const s = t.state;
    expect((s.stones ?? []).length).toBeGreaterThanOrEqual(2);
    const copy = JSON.parse(JSON.stringify(s)) as CombatState;
    const a = finishTurn(s, ctx), b = finishTurn(copy, ctx);
    expect(JSON.stringify(b.state)).toBe(JSON.stringify(a.state));
  });
});

describe('hex', () => {
  it('targets the fullest row with an empty socket (ties: the lower row)', () => {
    expect(hexTarget(boardOf(['##......', '####....', '########', '####....']))?.row).toBe(1);
    expect(hexTarget(boardOf(['########']))?.row).toBe(1);
  });
  it('seals the row for the tray it is announced, and the tray is still solvable', () => {
    const hex: Intent = { name: 'Glare', damage: 5, hits: 1, hex: true };
    const enc: EncounterDef = { ...encounter(enemy({ pattern: [hex] })), startCells: [0, 1, 2, 3, 4].map((c) => [idx(3, c), 1] as [number, 1]) };
    const s = createCombat(enc, { hero: 'garrick', weapon: weapon('twin'), maxHp: 100, seed: 5 });
    expect(s.hexRow).toBe(3);
    for (const i of [idx(3, 5), idx(3, 6), idx(3, 7)]) expect(s.reserved).toContain(i);
    expect(findSequence(s.board, s.reserved, s.tray.map((p) => (p ? p.cells : null)), 200000, wholeStones(s)).ok).toBe(true);
  });
});

describe('foe mechanics', () => {
  const strikeWith = (pattern: Intent[], armor = 0) => {
    const { state, ctx } = setup({ enemy: enemy({ pattern, armor }), board: ['#######.', '#######.'], tray: ['M1', 'M1', null] });
    state.enemy.intent = pattern[0];
    const p = playTray(state, ctx);
    return { s: p.state, ctx };
  };
  it('barrier absorbs strike damage, and the preview equals the damage dealt', () => {
    const plain = strikeWith([{ name: 'Hit', damage: 5, hits: 1 }]);
    const wall = strikeWith([{ name: 'Wall', damage: 5, hits: 1, barrier: 10 }]);
    for (const g of ['miss', 'good', 'perfect'] as const) {
      const pv = previewStrike(wall.s, wall.ctx, g);
      const r = ok(resolveStrike(wall.s, wall.ctx, g));
      const dealt = ev(r.events, 'strike')[0].damage;
      expect(dealt).toBe(pv.damage);
      const base = ev(ok(resolveStrike(plain.s, plain.ctx, g)).events, 'strike')[0].damage;
      expect(dealt).toBe(Math.max(0, base - 10));
      expect(ev(r.events, 'barrier')[0].absorbed).toBe(Math.min(10, base));
    }
  });
  it('breaking armor shatters the barrier', () => {
    const wall = strikeWith([{ name: 'Wall', damage: 5, hits: 1, barrier: 10 }], 1);
    const r = ok(resolveStrike(wall.s, wall.ctx, 'good'));
    const b = ev(r.events, 'barrier')[0];
    expect(b.shattered).toBe(true);
    expect(b.absorbed).toBe(0);
  });
  it('mend heals the foe on its turn (capped at max HP)', () => {
    const mend: Intent = { name: 'Tonic', damage: 4, hits: 1, heal: 15 };
    const { state, ctx } = setup({ enemy: enemy({ pattern: [mend], maxHp: 200 }), board: ['#######.'], tray: ['M1', 'M1', 'M1'] });
    state.enemy.intent = mend;
    state.enemy.hp = 150;
    const t = finishTurn(state, ctx, 'miss');
    const h = ev(t.events, 'enemyHeal');
    expect(h).toHaveLength(1);
    const dealt = ev(t.events, 'strike')[0]?.damage ?? 0;
    expect(t.state.enemy.hp).toBe(Math.min(200, 150 - dealt + 15));
  });
  it('enrage at half HP raises intent damage by its multiplier, once', () => {
    const hit: Intent = { name: 'Hit', damage: 20, hits: 1 };
    const { state, ctx } = setup({ enemy: enemy({ pattern: [hit], maxHp: 160, enrage: { at: 0.5, mult: 1.25 } }), board: ['#######.', '#######.', '#######.'], tray: ['M1', 'M1', 'M1'], maxHp: 999 });
    state.enemy.intent = hit;
    let t = finishTurn(state, ctx, 'perfect');
    expect(t.state.enemy.enraged).toBeFalsy();
    let fired = 0;
    for (let n = 0; n < 30 && t.state.phase === 'placement'; n++) { t = finishTurn(t.state, ctx, 'perfect'); fired += ev(t.events, 'enrage').length; if (t.state.enemy.enraged) break; }
    expect(t.state.enemy.enraged).toBe(true);
    expect(t.state.enemy.hp).toBeLessThanOrEqual(80);
    if (t.state.enemy.hp > 0) expect(t.state.enemy.intent.damage).toBe(25);
    if (t.state.phase === 'placement') fired += ev(finishTurn(t.state, ctx, 'perfect').events, 'enrage').length;
    expect(fired).toBe(1);
  });
  it('campaign windups are always followed by a real hit (elite orderings included)', () => {
    for (const m of MISSIONS) for (const e of m.encounters) {
      const pats = e.enemy.boss ? e.enemy.boss.phases.map((p) => p.pattern) : [e.enemy.pattern];
      for (const p of pats) p.forEach((it, i) => {
        if (!it.windup) return;
        const next = p[(i + 1) % p.length];
        expect(next.damage, `${e.enemy.id} ${it.name}`).toBeGreaterThan(0);
        expect(next.windup).toBeFalsy();
      });
    }
  });
});

describe('combo and board clear', () => {
  const comboEnc = (combo: boolean) => ({ ...encounter(enemy()), combo });
  it('three clearing pieces in one tray pay the combo; a miss resets it', () => {
    const { state, ctx } = setup({ enc: comboEnc(true), board: ['#######.', '#######.', '#######.', '#'], tray: ['M1', 'M1', 'M1'] });
    let s = state;
    const events: CombatEvent[] = [];
    for (const [slot, a] of [[0, idx(0, 7)], [1, idx(1, 7)], [2, idx(2, 7)]] as Array<[number, number]>) { const r = ok(place(s, ctx, slot, a)); s = r.state; events.push(...r.events); }
    const c = ev(events, 'combo');
    expect(c.map((e) => e.n)).toEqual([1, 2, 3]);
    expect(c[2].units).toBe(COMBO_UNITS[3]);
    const perk = ev(events, 'perk').filter((e) => e.label.startsWith('Combo'));
    expect(perk.map((e) => e.units)).toEqual([COMBO_UNITS[3]]);
    const miss = setup({ enc: comboEnc(true), board: ['#######.', '#'], tray: ['M1', 'M1', 'M1'] });
    let m = ok(place(miss.state, miss.ctx, 0, idx(0, 7))).state;
    m = ok(place(m, miss.ctx, 1, idx(5, 5))).state;
    expect(m.bank.combo).toBe(0);
  });
  it('emptying the board pays the board clear bonus; neither bonus applies without the encounter flag', () => {
    const on = setup({ enc: comboEnc(true), board: ['#######.'], tray: ['M1', 'M1', 'M1'] });
    const r = ok(place(on.state, on.ctx, 0, idx(0, 7)));
    expect(ev(r.events, 'boardClear')[0].units).toBe(BOARD_CLEAR_UNITS);
    expect(r.state.bank.strikeUnits).toBe(1 + BOARD_CLEAR_UNITS);
    const off = setup({ enc: comboEnc(false), board: ['#######.'], tray: ['M1', 'M1', 'M1'] });
    const r2 = ok(place(off.state, off.ctx, 0, idx(0, 7)));
    expect(ev(r2.events, 'boardClear')).toHaveLength(0);
    expect(ev(r2.events, 'combo')).toHaveLength(0);
    expect(r2.state.bank.strikeUnits).toBe(1);
  });
});

describe('determinism, resume and dealer help', () => {
  const rich: EncounterDef = {
    ...encounter(enemy({ maxHp: 400, pattern: [{ name: 'Rubble', damage: 6, hits: 1, stones: 2 }, { name: 'Glare', damage: 6, hits: 1, hex: true }, { name: 'Wall', damage: 6, hits: 1, barrier: 8 }] })),
    combo: true, gems: { every: 2, max: 2, hearts: true },
  };
  const ctx: CombatContext = { encounter: rich, weapon: weapon('twin') };
  const run = (seed: number, turns: number, roundTrip: boolean) => {
    let s = createCombat(rich, { hero: 'garrick', weapon: ctx.weapon, maxHp: 120, seed });
    for (let t = 0; t < turns && s.phase === 'placement'; t++) {
      s = finishTurn(s, ctx).state;
      if (roundTrip) s = JSON.parse(JSON.stringify(s)) as CombatState;
    }
    return JSON.stringify(s);
  };
  it('same seed, same fight (with a JSON save/resume every turn)', () => {
    for (const seed of [1, 2, 3]) expect(run(seed, 8, true)).toBe(run(seed, 8, false));
  });
  it('every dealt tray is solvable with stones, gems, hexes and dealer help', () => {
    for (const help of [0, 1]) for (let seed = 1; seed <= 6; seed++) {
      let s = createCombat(rich, { hero: 'garrick', weapon: ctx.weapon, maxHp: 400, seed, dealHelp: help });
      expect(s.dealHelp ?? 0).toBe(help);
      for (let t = 0; t < 10 && s.phase === 'placement'; t++) {
        expect(findSequence(s.board, s.reserved, s.tray.map((p) => (p ? p.cells : null)), 200000, wholeStones(s)).ok).toBe(true);
        s = finishTurn(s, ctx).state;
      }
    }
  });
});
