import { describe, expect, it } from 'vitest';
import {
  endTurn, flatGuard, naturalGuard, place, resolveDefense, resolveStrike, restoreCombat, serializeCombat, useAbility,
  wardenBankFor, LANCE_EDGE_BREAK, MAUL_BONUS_GUARD, type ActionResult, type CombatContext,
} from '../src/core/combat';
import { getWeapon } from '../src/core/content/items';
import type { CombatEvent, CombatState, EnemyDef, TimingGrade } from '../src/core/types';
import { boardOf, enemy, idx, setup, trayOf, weapon } from './combat_helpers';

const LANCE = weapon('spear', { id: 'bastion_lance', trait: 'lance_edge_break' });
const MAUL = weapon('hammer', { id: 'keystone_maul', trait: 'maul_two_line_guard' });
const WARDEN = weapon('greatsword', { id: 'wardens_edge', trait: 'warden_bank' });

function ok(r: ActionResult): ActionResult {
  expect(r.error).toBeUndefined();
  return r;
}
const perks = (evs: CombatEvent[]) => evs.filter((e): e is Extract<CombatEvent, { type: 'perk' }> => e.type === 'perk');
const labels = (evs: CombatEvent[]) => perks(evs).map((e) => e.label);

/** Replace the board and the whole tray of a placement-phase state. */
function deal(s: CombatState, board: string[], tray: string[]): CombatState {
  const t = JSON.parse(JSON.stringify(s)) as CombatState;
  t.board = boardOf(board);
  t.tray = trayOf(tray, t.turn);
  t.bank.placements = 0;
  t.reserved = [];
  t.witness = null;
  return t;
}

/** Board rows 5-7 full except column 0 (an I3v at (5,0) clears 3 rows: 9 natural guard). */
const THREE_ROWS = ['', '', '', '', '', '.#######', '.#######', '.#######'];

describe('real content', () => {
  it('ships the three rare sidegrades with their traits', () => {
    expect(getWeapon('bastion_lance')).toMatchObject({ family: 'spear', rarity: 'rare', trait: 'lance_edge_break' });
    expect(getWeapon('keystone_maul')).toMatchObject({ family: 'hammer', rarity: 'rare', trait: 'maul_two_line_guard' });
    expect(getWeapon('wardens_edge')).toMatchObject({ family: 'greatsword', rarity: 'rare', trait: 'warden_bank' });
  });
});

describe('Bastion Lance: +2 armor break on an outer-line clear, once per tray', () => {
  const armored = enemy({ armor: 10 });

  it('adds +2 break to an edge clear in the same armor calculation (no extra strike)', () => {
    const { state, ctx } = setup({ enemy: armored, weapon: LANCE, board: ['', '', '', '', '', '', '', '#######.'], tray: ['M1', 'M1', 'M1'] });
    const r = ok(place(state, ctx, 0, idx(7, 7)));
    expect(r.state.bank.strikeUnits).toBe(1);
    expect(r.state.bank.armorBreak).toBe(1 + LANCE_EDGE_BREAK);
    expect(labels(r.events)).toContain('Edge clear: +2 armor break');
    expect(perks(r.events).find((e) => e.label.startsWith('Edge'))!.units).toBe(0);
  });

  it('triggers once per tray, and again on the next tray', () => {
    const { state, ctx } = setup({ enemy: armored, weapon: LANCE, board: ['#######.', '', '', '', '', '', '', '#######.'], tray: ['M1', 'M1', 'M1'] });
    let r = ok(place(state, ctx, 0, idx(7, 7)));
    r = ok(place(r.state, ctx, 1, idx(0, 7)));
    expect(r.state.bank.armorBreak).toBe(2 + LANCE_EDGE_BREAK);
    expect(labels(r.events).some((l) => l.startsWith('Edge'))).toBe(false);
    r = ok(place(r.state, ctx, 2, idx(3, 3)));
    r = ok(resolveStrike(r.state, ctx, 'miss'));
    expect(r.state.enemy.armor).toBe(10 - 4);
    r = ok(resolveDefense(r.state, ctx, ['miss']));
    r = ok(endTurn(r.state, ctx));
    const s2 = deal(r.state, ['', '', '', '', '', '', '', '.#######'], ['M1', 'M1', 'M1']);
    const r2 = ok(place(s2, ctx, 0, idx(7, 0)));
    expect(r2.state.bank.armorBreak).toBe(1 + LANCE_EDGE_BREAK);
  });

  it('does nothing for interior lines or against an unarmored enemy', () => {
    const interior = setup({ enemy: armored, weapon: LANCE, board: ['', '', '', '#######.'], tray: ['M1', 'M1', 'M1'] });
    expect(ok(place(interior.state, interior.ctx, 0, idx(3, 7))).state.bank.armorBreak).toBe(1);
    const bare = setup({ enemy: enemy({ armor: 0 }), weapon: LANCE, board: ['', '', '', '', '', '', '', '#######.'], tray: ['M1', 'M1', 'M1'] });
    const r = ok(place(bare.state, bare.ctx, 0, idx(7, 7)));
    expect(r.state.bank.lanceUsed).toBe(false);
    expect(labels(r.events)).toEqual([]);
    // same strike damage as a plain spear
    const plain = setup({ enemy: enemy({ armor: 0 }), weapon: weapon('spear'), board: ['', '', '', '', '', '', '', '#######.'], tray: ['M1', 'M1', 'M1'] });
    const a = [0, 1, 2].reduce((s, i) => ok(place(s, bare.ctx, i, i === 0 ? idx(7, 7) : idx(2, i))).state, bare.state);
    const b = [0, 1, 2].reduce((s, i) => ok(place(s, plain.ctx, i, i === 0 ? idx(7, 7) : idx(2, i))).state, plain.state);
    expect(ok(resolveStrike(a, bare.ctx, 'good')).state.enemy.hp).toBe(ok(resolveStrike(b, plain.ctx, 'good')).state.enemy.hp);
  });

  it('replaces the spear row-and-column perk: edge break is its only trait', () => {
    const { state, ctx } = setup({
      enemy: armored, weapon: LANCE, tray: ['I2v', 'M1', 'M1'],
      board: ['.......#', '.......#', '.......#', '.......#', '.......#', '', '', '#######.'],
    });
    let r = ok(place(state, ctx, 0, idx(5, 7))); // no clear yet
    expect(r.state.bank.clears).toEqual([]);
    r = ok(place(r.state, ctx, 1, idx(7, 7))); // row 7 and column 7 together
    expect(labels(r.events)).toEqual(['Edge clear: +2 armor break']);
    expect(r.state.bank.strikeUnits).toBe(3);
    expect(r.state.bank.armorBreak).toBe(3 + LANCE_EDGE_BREAK);
    r = ok(place(r.state, ctx, 2, idx(3, 3)));
    r = ok(resolveStrike(r.state, ctx, 'miss'));
    expect(r.state.enemy.armor).toBe(10 - 5);
    expect(r.events.filter((e) => e.type === 'strike')).toHaveLength(1);
  });
});

describe('Keystone Maul: +3 bonus guard for exactly two lines, once per tray', () => {
  it('grants bonus guard above the natural cap, tracked separately', () => {
    const { state, ctx } = setup({ weapon: MAUL, board: ['', '', '', '', '', '', '.#######', '.#######'], tray: ['I2v', 'M1', 'M1'] });
    const r = ok(place(state, ctx, 0, idx(6, 0)));
    expect(r.state.bank.guard).toBe(6);
    expect(r.state.bank.bonusGuard).toBe(MAUL_BONUS_GUARD);
    expect(naturalGuard(r.state)).toBe(6);
    expect(flatGuard(r.state)).toBe(9);
    expect(labels(r.events)).toContain('Two lines: +3 bonus guard');
  });

  it('caps at 3, only once per tray, ignores one- and three-line placements', () => {
    const { state, ctx } = setup({ weapon: MAUL, board: ['.#######', '.#######', '', '', '', '', '.#######', '.#######'], tray: ['I2v', 'I2v', 'M1'] });
    let r = ok(place(state, ctx, 0, idx(6, 0)));
    r = ok(place(r.state, ctx, 1, idx(0, 0)));
    expect(r.state.bank.guard).toBe(9); // natural guard is capped at 9
    expect(r.state.bank.bonusGuard).toBe(3);
    expect(flatGuard(r.state)).toBe(9 + 3);
    const three = setup({ weapon: MAUL, board: THREE_ROWS, tray: ['I3v', 'M1', 'M1'] });
    expect(ok(place(three.state, three.ctx, 0, idx(5, 0))).state.bank.bonusGuard).toBe(0);
    const one = setup({ weapon: MAUL, board: ['', '', '', '', '', '', '', '.#######'], tray: ['M1', 'M1', 'M1'] });
    expect(ok(place(one.state, one.ctx, 0, idx(7, 0))).state.bank.bonusGuard).toBe(0);
  });

  it('reduces the attack and expires after the enemy response; stacks with Brace; stores no hammer charge', () => {
    const { state, ctx } = setup({ weapon: MAUL, board: ['', '', '', '', '', '', '.#######', '.#######'], tray: ['M1', 'I2v', 'M1'] });
    let r = ok(useAbility(state, ctx));
    r = ok(place(r.state, ctx, 0, idx(0, 3))); // no clear: a normal hammer would store 1 charge
    expect(r.state.hammerCharges).toBe(0);
    expect(r.events.some((e) => e.type === 'hammerCharge')).toBe(false);
    r = ok(place(r.state, ctx, 1, idx(6, 0)));
    expect(labels(r.events)).toEqual(['Two lines: +3 bonus guard']);
    expect(flatGuard(r.state)).toBe(6 + 6 + 3);
    r = ok(place(r.state, ctx, 2, idx(0, 6)));
    r = ok(resolveStrike(r.state, ctx, 'miss'));
    r = ok(resolveDefense(r.state, ctx, ['miss'])); // JAB 18 - 15 = 3
    expect(r.state.hp).toBe(97);
    r = ok(endTurn(r.state, ctx));
    expect(r.state.bank.bonusGuard).toBe(0);
    expect(flatGuard(r.state)).toBe(0);
  });
});

describe("Warden's Edge: a Perfect guard banks Attack for the next turn's first clear", () => {
  const tap: EnemyDef = enemy({ pattern: [{ name: 'Tap', damage: 3, hits: 1 }] });

  /** Turn 1: clear 3 rows (9 natural guard), then guard the attack with `grades` (default Perfect -> bank 2). */
  function banked(e: EnemyDef = tap, w = WARDEN, grades: TimingGrade[] = ['perfect']): { s: CombatState; ctx: CombatContext; events: CombatEvent[] } {
    const { state, ctx } = setup({ enemy: e, weapon: w, board: THREE_ROWS, tray: ['I3v', 'M1', 'M1'] });
    let r = ok(place(state, ctx, 0, idx(5, 0)));
    r = ok(place(r.state, ctx, 1, idx(0, 0)));
    r = ok(place(r.state, ctx, 2, idx(0, 7)));
    r = ok(resolveStrike(r.state, ctx, 'miss'));
    r = ok(resolveDefense(r.state, ctx, grades));
    return { s: r.state, ctx, events: r.events };
  }

  it('rule: Perfect banks 1, or 2 with natural guard >= 6; Good, Miss or no prompt bank nothing', () => {
    expect(wardenBankFor(['perfect'], 0)).toBe(1);
    expect(wardenBankFor(['perfect'], 5)).toBe(1);
    expect(wardenBankFor(['perfect'], 6)).toBe(2);
    expect(wardenBankFor(['good'], 9)).toBe(0);
    expect(wardenBankFor(['miss'], 9)).toBe(0);
    expect(wardenBankFor([], 9)).toBe(0);
    expect(wardenBankFor(['good', 'perfect'], 9)).toBe(2); // one Perfect pulse of a two-pulse attack
  });

  it('creates a bank after a Perfect guard on a nonlethal, non-interrupted response', () => {
    const { s, events } = banked();
    expect(s.wardenBank).toEqual({ units: 2, turn: 2 });
    expect(labels(events)).toContain('Perfect guard: +2 Attack next clear');
    expect(banked(tap, WARDEN, ['good']).s.wardenBank ?? null).toBeNull();
    expect(banked(tap, WARDEN, ['miss']).s.wardenBank ?? null).toBeNull();
    // a heavy attack still banks: the grade matters, not unused guard
    expect(banked(enemy({ pattern: [{ name: 'Slam', damage: 18, hits: 1 }] })).s.wardenBank).toEqual({ units: 2, turn: 2 });
  });

  it('a 0-damage intent has no guard prompt and banks nothing', () => {
    const gather = enemy({ pattern: [{ name: 'Gather', damage: 0, hits: 1 }] });
    const { state, ctx } = setup({ enemy: gather, weapon: WARDEN, board: THREE_ROWS, tray: ['I3v', 'M1', 'M1'] });
    let r = ok(place(state, ctx, 0, idx(5, 0)));
    r = ok(place(r.state, ctx, 1, idx(0, 0)));
    r = ok(place(r.state, ctx, 2, idx(0, 7)));
    r = ok(resolveStrike(r.state, ctx, 'miss'));
    expect(r.state.phase).toBe('enemyResolve');
    r = ok(resolveDefense(r.state, ctx, ['perfect']));
    expect(r.state.wardenBank ?? null).toBeNull();
  });

  it('the 2-unit threshold reads natural guard only (no Brace, no bonus guard)', () => {
    const { state, ctx } = setup({ enemy: tap, weapon: WARDEN, board: ['', '', '', '', '', '', '', '.#######'], tray: ['M1', 'M1', 'M1'] });
    let r = ok(useAbility(state, ctx));
    r.state.bank.bonusGuard = 9;
    r = ok(place(r.state, ctx, 0, idx(7, 0))); // 3 natural guard
    r = ok(place(r.state, ctx, 1, idx(0, 0)));
    r = ok(place(r.state, ctx, 2, idx(0, 2)));
    r = ok(resolveStrike(r.state, ctx, 'miss'));
    r = ok(resolveDefense(r.state, ctx, ['perfect']));
    expect(r.state.wardenBank).toEqual({ units: 1, turn: 2 });
    expect(labels(r.events)).toContain('Perfect guard: +1 Attack next clear');
  });

  it('is consumed by the next tray\'s first natural clear, timing applied once, stacking with the greatsword break', () => {
    const b = banked();
    let r = ok(endTurn(b.s, b.ctx));
    expect(r.state.wardenBank).toEqual({ units: 2, turn: 2 });
    const s2 = deal(r.state, ['', '', '', '', '', '', '.#######', '.#######'], ['I2v', 'M1', 'M1']);
    r = ok(place(s2, b.ctx, 0, idx(6, 0)));
    expect(labels(r.events)).toEqual(expect.arrayContaining(['Armor break ×2 (+3 break)', "Warden's bank: +2 Attack"]));
    expect(r.state.wardenBank).toBeNull();
    expect(r.state.bank.strikeUnits).toBe(3 + 2);
    expect(r.state.bank.armorBreak).toBe(3 + 3 + 2);
    r = ok(place(r.state, b.ctx, 1, idx(0, 0)));
    r = ok(place(r.state, b.ctx, 2, idx(0, 2)));
    const hp = r.state.enemy.hp;
    r = ok(resolveStrike(r.state, b.ctx, 'perfect'));
    expect(hp - r.state.enemy.hp).toBe(Math.round(10 * 5 * 1.25));
  });

  it('expires at the end of the next turn without an attack', () => {
    const b = banked();
    let r = ok(endTurn(b.s, b.ctx));
    let s = deal(r.state, [], ['M1', 'M1', 'M1']);
    for (const [slot, at] of [[0, idx(0, 0)], [1, idx(0, 2)], [2, idx(0, 4)]] as const) s = ok(place(s, b.ctx, slot, at)).state;
    expect(s.phase).toBe('defenseCue');
    r = ok(resolveDefense(s, b.ctx, ['perfect']));
    expect(r.state.wardenBank).toEqual({ units: 2, turn: 2 }); // pending: not replaced, even by a Perfect guard
    r = ok(endTurn(r.state, b.ctx));
    expect(r.state.wardenBank).toBeNull();
    expect(labels(r.events)).toContain("Warden's bank expired");
  });

  it('is never replaced while pending, but a consumed bank allows a new one', () => {
    const b = banked();
    let r = ok(endTurn(b.s, b.ctx));
    // turn 2: 9 natural guard again but the old bank is consumed first -> new bank for turn 3
    const s2 = deal(r.state, THREE_ROWS, ['I3v', 'M1', 'M1']);
    r = ok(place(s2, b.ctx, 0, idx(5, 0)));
    expect(r.state.wardenBank).toBeNull();
    r = ok(place(r.state, b.ctx, 1, idx(0, 0)));
    r = ok(place(r.state, b.ctx, 2, idx(0, 7)));
    r = ok(resolveStrike(r.state, b.ctx, 'miss'));
    r = ok(resolveDefense(r.state, b.ctx, ['perfect']));
    expect(r.state.wardenBank).toEqual({ units: 2, turn: 3 });
    // no recursion: the bank's own units never create guard or another bank
    expect(r.state.bank.guard).toBe(9);
  });

  it('never banks from an interrupted response', () => {
    const e = enemy({ armor: 2, pattern: [{ name: 'Big Swing', damage: 3, hits: 1, interruptible: true }] });
    const { state, ctx } = setup({ enemy: e, weapon: WARDEN, board: THREE_ROWS, tray: ['I3v', 'M1', 'M1'] });
    let r = ok(place(state, ctx, 0, idx(5, 0)));
    r = ok(place(r.state, ctx, 1, idx(0, 0)));
    r = ok(place(r.state, ctx, 2, idx(0, 7)));
    r = ok(resolveStrike(r.state, ctx, 'miss'));
    expect(r.state.interruptedThisTurn).toBe(true);
    expect(r.state.phase).toBe('transition');
    expect(r.state.wardenBank ?? null).toBeNull();
  });

  it('never banks from a killed enemy and is cleared at encounter end (victory and defeat)', () => {
    const { state, ctx } = setup({ enemy: enemy({ maxHp: 10, pattern: [{ name: 'Tap', damage: 3, hits: 1 }] }), weapon: WARDEN, board: THREE_ROWS, tray: ['I3v', 'M1', 'M1'] });
    state.wardenBank = { units: 1, turn: 5 };
    let r = ok(place(state, ctx, 0, idx(5, 0)));
    r = ok(place(r.state, ctx, 1, idx(0, 0)));
    r = ok(place(r.state, ctx, 2, idx(0, 7)));
    r = ok(resolveStrike(r.state, ctx, 'miss'));
    expect(r.state.phase).toBe('victory');
    expect(r.state.wardenBank).toBeNull();

    const d = setup({ enemy: enemy({ pattern: [{ name: 'Crush', damage: 50, hits: 1 }] }), weapon: WARDEN, hp: 5, board: [], tray: ['M1', 'M1', 'M1'] });
    d.state.wardenBank = { units: 2, turn: 1 };
    let s = d.state;
    for (const [slot, at] of [[0, idx(0, 0)], [1, idx(0, 2)], [2, idx(0, 4)]] as const) s = ok(place(s, d.ctx, slot, at)).state;
    r = ok(resolveDefense(s, d.ctx, ['miss']));
    expect(r.state.phase).toBe('defeat');
    expect(r.state.wardenBank).toBeNull();
  });

  it('survives a boss phase change', () => {
    const boss: EnemyDef = enemy({
      maxHp: 100,
      pattern: [{ name: 'Tap', damage: 3, hits: 1 }],
      boss: { thresholds: [0.9], phases: [{ name: 'A', notice: 'a', pattern: [{ name: 'Tap', damage: 3, hits: 1 }] }, { name: 'B', notice: 'b', pattern: [{ name: 'Slam', damage: 12, hits: 1 }] }] },
    });
    const b = banked(boss);
    expect(b.s.enemy.pendingPhase).toBe(1);
    const r = ok(endTurn(b.s, b.ctx));
    expect(r.events.some((e) => e.type === 'phaseStart')).toBe(true);
    expect(r.state.wardenBank).toEqual({ units: 2, turn: 2 });
  });

  it('round-trips through JSON (save/reload) with identical results', () => {
    const b = banked();
    const reloaded = restoreCombat(serializeCombat(b.s));
    expect(reloaded).toEqual(b.s);
    const a1 = ok(endTurn(b.s, b.ctx));
    const a2 = ok(endTurn(reloaded, b.ctx));
    expect(a2).toEqual(a1);
    // states saved before the update (no wardenBank / bonusGuard fields) still resolve
    const legacy = JSON.parse(serializeCombat(a1.state)) as CombatState;
    delete legacy.wardenBank;
    delete legacy.bank.bonusGuard;
    expect(flatGuard(legacy)).toBe(0);
    const s = deal(legacy, ['', '', '', '', '', '', '', '.#######'], ['M1', 'M1', 'M1']);
    expect(ok(place(s, b.ctx, 0, idx(7, 0))).state.bank.strikeUnits).toBe(1);
  });

  it('a maul bonus mid-state also survives a JSON round trip', () => {
    const { state, ctx } = setup({ weapon: MAUL, board: ['', '', '', '', '', '', '.#######', '.#######'], tray: ['I2v', 'M1', 'M1'] });
    const r = ok(place(state, ctx, 0, idx(6, 0)));
    const back = restoreCombat(serializeCombat(r.state));
    expect(flatGuard(back)).toBe(flatGuard(r.state));
    expect(ok(place(back, ctx, 1, idx(0, 0)))).toEqual(ok(place(r.state, ctx, 1, idx(0, 0))));
  });
});
