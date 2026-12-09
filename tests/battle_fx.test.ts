import { describe, expect, it } from 'vitest';
import { perkFx, orderLoot, contractRows, MAX_PARTICLES } from '../src/ui/battle_fx';
import { createCombat, place } from '../src/core/combat';
import { getWeapon } from '../src/core/content/items';
import type { CombatEvent, EncounterDef } from '../src/core/types';
import { encounter, enemy } from './combat_helpers';

const perk = (source: string, label: string) => ({ type: 'perk', source, units: 0, label }) as Extract<CombatEvent, { type: 'perk' }>;

describe('perk feedback classification', () => {
  it('maps the sidegrade perks to their own feedback', () => {
    expect(perkFx(perk('trait', 'Edge clear: +2 armor break'), 'lance_edge_break')).toBe('lance');
    expect(perkFx(perk('trait', 'Two lines: +3 bonus guard'), 'maul_two_line_guard')).toBe('maul');
    expect(perkFx(perk('trait', "Warden's bank: +1 Attack next turn if you clear"), 'warden_bank')).toBe('warden_bank');
    expect(perkFx(perk('trait', "Warden's bank: +2 Attack"), 'warden_bank')).toBe('warden_use');
    expect(perkFx(perk('trait', "Warden's bank expired"), 'warden_bank')).toBe('warden_expire');
  });
  it('accepts explicit weapon-id sources', () => {
    expect(perkFx(perk('bastion_lance', 'x'), undefined)).toBe('lance');
    expect(perkFx(perk('keystone_maul', 'x'), undefined)).toBe('maul');
  });
  it('leaves family perks and older traits to the ordinary label', () => {
    expect(perkFx(perk('twin', 'Chain ×2: +1 Attack'), undefined)).toBeNull();
    expect(perkFx(perk('greatsword', 'Armor break ×2 (+2 break)'), 'rift_triple_break')).toBeNull();
    expect(perkFx(perk('trait', 'Bellbreaker: +1 Attack on armor break'), 'bell_bonus_unit')).toBeNull();
    // the edge label alone does not trigger lance feedback for another weapon
    expect(perkFx(perk('trait', 'Edge clear: +2 armor break'), 'bell_bonus_unit')).toBeNull();
  });
  it('real core events from a Keystone Maul two-line clear classify as maul exactly once', () => {
    const w = getWeapon('keystone_maul');
    if (!w) return; // content not in this build
    const enc: EncounterDef = encounter(enemy({ maxHp: 50 }));
    const s = createCombat(enc, { hero: 'garrick', weapon: w, maxHp: 100, seed: 1 });
    for (let i = 0; i < 64; i++) s.board[i] = 0;
    for (const r of [6, 7]) for (let c = 1; c < 8; c++) s.board[r * 8 + c] = 1;
    s.tray[0] = { ...(s.tray[0] ?? { shapeId: 'I2v', color: 1 }), cells: [[0, 0], [1, 0]] } as typeof s.tray[0];
    const res = place(s, { encounter: enc, weapon: w, attackMultiplier: 1 }, 0, 48);
    expect(res.error).toBeFalsy();
    const kinds = res.events.filter((e): e is Extract<CombatEvent, { type: 'perk' }> => e.type === 'perk').map((e) => perkFx(e, w.trait));
    expect(kinds.filter((k) => k === 'maul')).toHaveLength(1);
  });
});

describe('victory loot order', () => {
  it('puts a new item above currency and keeps every reward', () => {
    const order = orderLoot([
      { kind: 'weapon', id: 'old', duplicate: true, masteryGain: 2, tokenGain: 2 },
      { kind: 'skin', id: 'skin_new', duplicate: false, masteryGain: 0, tokenGain: 0 },
      { kind: 'weapon', id: 'wpn_new', duplicate: false, masteryGain: 0, tokenGain: 0 },
      { kind: 'hero', id: 'bast', duplicate: false, masteryGain: 0, tokenGain: 0 },
    ], ['bast'], ['trophy_c1'], 40);
    expect(order.map((e) => e.kind)).toEqual(['new', 'new', 'hero', 'trophy', 'dup', 'tokens']);
    expect(order[0]).toMatchObject({ item: 'weapon', id: 'wpn_new' });
    expect(order[order.length - 1]).toEqual({ kind: 'tokens', amount: 40 });
  });
  it('shows no currency row when none was granted', () => {
    expect(orderLoot([], [], [], 0)).toEqual([]);
  });
});

describe('victory contract rows', () => {
  const v = (id: string, progress: number, target: number, status = 'active') => ({ def: { id, title: id }, status, progress, runBest: 0, target });
  it('lists the tasks this mission advanced with their increase', () => {
    const rows = contractRows([v('a', 2, 3), v('b', 1, 5), v('c', 0, 2)], { a: 1, b: 1, c: 0 });
    expect(rows.map((r) => [r.view.def.id, r.have, r.added])).toEqual([['a', 2, 1]]);
  });
  it('falls back to the nearest active task when nothing moved', () => {
    const rows = contractRows([v('a', 3, 3, 'claimed'), v('b', 1, 5)], { a: 3, b: 1 });
    expect(rows.map((r) => [r.view.def.id, r.added])).toEqual([['b', 0]]);
  });
  it('never shows more than two rows', () => {
    const rows = contractRows([v('a', 1, 3), v('b', 1, 3), v('c', 1, 3)], {});
    expect(rows).toHaveLength(2);
  });
});

describe('effect budgets', () => {
  it('caps live particles', () => { expect(MAX_PARTICLES).toBeLessThanOrEqual(32); });
});
