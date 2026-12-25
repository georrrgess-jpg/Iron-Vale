/** Elements and ultimates: every rule once, deterministic, and safe to save in the middle of a fight. */
import { describe, expect, it } from 'vitest';
import {
  arenaOf, attackCovered, createCombat, elementPower, endTurn, flatGuard, foeLosesMove, foeStatus, moonfallRows, place, previewPlacement,
  resolveDefense, resolveStrike, surgeNow, ultimateDamage, useUltimate, weaknessOf, type CombatContext,
} from '../src/core/combat';
import {
  BULWARK_GUARD, BULWARK_HEAL, CHILL_SHARE, ELEMENT_IDS, ELEMENT_MAX, FOE_BURN_TURNS, SHATTER_BREAK, SHATTER_UNITS, SHOCK_UNITS, WARD_GUARD, WARD_HEAL, WEAK_MULT,
  affinityText, reactionOf, surgeText, weaponMods, type ElementId,
} from '../src/core/elements';
import { GALE_STRIKES, MOUNTAIN_REFLECT, POUNCE_MULT, ULTIMATES, ULT_MAX, ULT_PER_LINE, ULT_PER_PERFECT } from '../src/core/ultimates';
import { explainGuard, explainStrike } from '../src/core/damage_explain';
import { MISSIONS } from '../src/core/content/campaign';
import { ENEMIES } from '../src/core/content/enemies';
import type { CombatEvent, CombatState, EnemyDef, HeroId, Intent, TileColor, TimingGrade } from '../src/core/types';
import { encounter, enemy, setup, trayOf, weapon } from './combat_helpers';

const COLOR: Record<ElementId, TileColor> = { frost: 1, ember: 2, storm: 3, ward: 4 };
const HIT: Intent = { name: 'Hit', damage: 20, hits: 1 };

/** Row 0 is one tile short: a last single tile in the tray clears it. `row` colours its seven tiles; the last one is Ember (2). */
function fight(row: TileColor[], charge: Partial<Record<ElementId, number>>, over: { enemy?: Partial<EnemyDef>; hero?: HeroId; ult?: number; hp?: number } = {}) {
  const enc = encounter(enemy({ pattern: [HIT], ...over.enemy }), { elements: true, ult: true });
  const { state, ctx } = setup({ enc, hero: over.hero, hp: over.hp, weapon: weapon('greatsword'), board: ['#######.'], tray: ['M1', null, null] });
  row.forEach((c, i) => { state.board[i] = c; });
  state.elements = { charge: { frost: 0, ember: 0, storm: 0, ward: 0, ...charge } };
  if (over.ult !== undefined) state.ult = over.ult;
  return { state, ctx };
}
const run = (r: { state: CombatState; events: CombatEvent[]; error?: string }) => { expect(r.error).toBeUndefined(); return r; };
const clearRow = (s: CombatState, ctx: CombatContext) => run(place(s, ctx, 0, 7));
function toEnd(s: CombatState, ctx: CombatContext, strike: TimingGrade = 'miss', guard: TimingGrade[] = ['miss']) {
  const events: CombatEvent[] = [];
  let r = run(resolveStrike(s, ctx, strike)); events.push(...r.events);
  const struck = r.state;
  if (r.state.phase === 'defenseCue' || r.state.phase === 'enemyResolve') { r = run(resolveDefense(r.state, ctx, guard)); events.push(...r.events); }
  const defended = r.state;
  if (r.state.phase === 'transition') { r = run(endTurn(r.state, ctx)); events.push(...r.events); }
  return { struck, defended, state: r.state, events };
}
const MIX: TileColor[] = [1, 2, 3, 4, 1, 2, 3];
const only = (id: ElementId): TileColor[] => new Array(7).fill(COLOR[id]) as TileColor[];

describe('element meters', () => {
  it('stay off unless the encounter turns them on: old fights and saves keep their exact rules', () => {
    const { state, ctx } = setup({ board: ['#######.'], tray: ['M1', null, null] });
    expect(state.elements).toBeUndefined();
    expect(state.ult).toBeUndefined();
    const r = clearRow(state, ctx);
    expect(r.events.some((e) => e.type === 'charge')).toBe(false);
    expect(useUltimate(state, ctx).error).toBeDefined();
  });

  it('each cleared tile charges its own colour, and the preview tells the same story', () => {
    const { state, ctx } = fight(MIX, {});
    const pv = previewPlacement(state, ctx, 0, 7);
    const r = clearRow(state, ctx);
    expect(r.state.elements!.charge).toEqual({ frost: 2, ember: 3, storm: 2, ward: 1 });
    expect(pv.charge).toEqual({ frost: 2, ember: 3, storm: 2, ward: 1 });
    expect(pv.fills ?? []).toEqual([]);
  });

  it('a full meter readies one surge and keeps the overflow', () => {
    const { state, ctx } = fight(only('storm'), { storm: ELEMENT_MAX - 2 });
    expect(previewPlacement(state, ctx, 0, 7).fills).toEqual(['storm']);
    const r = clearRow(state, ctx);
    expect(r.state.bank.surges!.map((x) => x.element)).toEqual(['storm']);
    expect(r.state.elements!.charge.storm).toBe(5);
    expect(r.events.some((e) => e.type === 'charge' && e.filled.includes('storm'))).toBe(true);
  });
});

describe('surges', () => {
  it('Ember burns the foe at the end of each turn, then wears off', () => {
    const { state, ctx } = fight(only('ember'), { ember: ELEMENT_MAX - 1 });
    const burn = Math.round(elementPower(ctx) * 0.5);
    const out = toEnd(clearRow(state, ctx).state, ctx);
    expect(foeStatus(out.struck, 'burn')).toMatchObject({ amount: burn, turns: FOE_BURN_TURNS });
    expect(out.struck.enemy.hp - out.state.enemy.hp).toBe(burn);
    expect(foeStatus(out.state, 'burn')!.turns).toBe(FOE_BURN_TURNS - 1);
    expect(out.events.some((e) => e.type === 'surge' && e.text === `Burn ${burn} for ${FOE_BURN_TURNS} turns`)).toBe(true);
  });

  it('Burn can finish the foe', () => {
    const { state, ctx } = fight(only('ember'), { ember: ELEMENT_MAX - 1 });
    const struck = run(resolveStrike(clearRow(state, ctx).state, ctx, 'miss')).state;
    struck.enemy.hp = 1;
    const d = run(resolveDefense(struck, ctx, ['miss'])).state;
    const e = run(endTurn(d, ctx));
    expect(e.state.phase).toBe('victory');
    expect(e.events.some((x) => x.type === 'foeBurn')).toBe(true);
  });

  it('Frost lowers the announced hit itself, once', () => {
    const { state, ctx } = fight(only('frost'), { frost: ELEMENT_MAX - 1 });
    const out = toEnd(clearRow(state, ctx).state, ctx);
    expect(out.struck.enemy.intent.damage).toBe(Math.round(HIT.damage * (1 - CHILL_SHARE)));
    expect(out.struck.enemy.chilledFrom).toBe(HIT.damage);
    expect(foeStatus(out.state, 'chill')).toBeUndefined();
    expect(out.state.enemy.intent.damage).toBe(HIT.damage);
  });

  it('Storm adds Attack to this strike', () => {
    const a = fight(only('storm'), { storm: ELEMENT_MAX - 1 }), b = fight(only('storm'), {});
    const x = clearRow(a.state, a.ctx).state, y = clearRow(b.state, b.ctx).state;
    expect(x.bank.strikeUnits - y.bank.strikeUnits).toBe(SHOCK_UNITS);
  });

  it('Ward guards at once and heals with the strike', () => {
    const { state, ctx } = fight(only('ward'), { ward: ELEMENT_MAX - 1 }, { hp: 50 });
    const base = clearRow(fight(only('ward'), {}).state, ctx).state;
    const r = clearRow(state, ctx).state;
    expect(flatGuard(r) - flatGuard(base)).toBe(WARD_GUARD);
    expect(run(resolveStrike(r, ctx, 'miss')).state.hp).toBe(50 + WARD_HEAL);
  });

  it('a weakness makes that surge half as strong again, and a boss arena can move it', () => {
    const { state, ctx } = fight(MIX, {}, { enemy: { weak: 'storm' } });
    expect(weaknessOf(ctx.encounter, 0)).toBe('storm');
    expect(surgeNow(state, ctx, 'storm').units).toBe(Math.round(SHOCK_UNITS * WEAK_MULT));
    expect(surgeNow(state, ctx, 'ward').weak).toBe(false);
    const boss = Object.values(ENEMIES).find((e) => e.boss?.phases.some((p) => p.arena))!;
    const at = boss.boss!.phases.findIndex((p) => p.arena);
    const enc = encounter(boss, { elements: true });
    expect(arenaOf(enc, at)!.text.length).toBeGreaterThan(5);
    if (arenaOf(enc, at)!.weak) expect(weaknessOf(enc, at)).toBe(arenaOf(enc, at)!.weak);
  });

  it('every campaign foe with elements on has a weakness, and elements arrive at 1-3, the ultimate at 1-4', () => {
    for (const m of MISSIONS) for (const enc of m.encounters) {
      expect(!!enc.elements, m.id).toBe(m.chapter > 1 || m.index >= 3);
      expect(!!enc.ult, m.id).toBe(m.chapter > 1 || m.index >= 4);
      if (enc.elements) expect(weaknessOf(enc, 0), `${m.id} ${enc.enemy.name}`).toBeTruthy();
    }
  });
});

describe('reactions', () => {
  it('pairs name one reaction in either order', () => {
    for (const a of ELEMENT_IDS) for (const b of ELEMENT_IDS) expect(reactionOf(a, b)).toBe(reactionOf(b, a));
    expect([reactionOf('frost', 'ember'), reactionOf('ember', 'storm'), reactionOf('frost', 'storm'), reactionOf('ward', 'ember'), reactionOf('storm', 'storm')]).toEqual(['shatter', 'wildfire', 'freeze', 'bulwark', null]);
  });

  it('Shatter breaks armor, or adds Attack on a bare foe', () => {
    const row: TileColor[] = [1, 1, 1, 1, 2, 2, 2], full = { frost: ELEMENT_MAX - 1, ember: ELEMENT_MAX - 1 };
    const bare = fight(row, full), none = fight(row, {});
    expect(clearRow(bare.state, bare.ctx).state.bank.strikeUnits - clearRow(none.state, none.ctx).state.bank.strikeUnits).toBe(SHATTER_UNITS);
    const a = fight(row, full, { enemy: { armor: 20 } }), b = fight(row, {}, { enemy: { armor: 20 } });
    expect(clearRow(a.state, a.ctx).state.bank.armorBreak - clearRow(b.state, b.ctx).state.bank.armorBreak).toBe(SHATTER_BREAK);
  });

  it('Wildfire doubles the Burn', () => {
    const { state, ctx } = fight([3, 3, 3, 3, 2, 2, 2], { storm: ELEMENT_MAX - 1, ember: ELEMENT_MAX - 1 });
    const s = run(resolveStrike(clearRow(state, ctx).state, ctx, 'miss')).state;
    expect(foeStatus(s, 'burn')!.amount).toBe(2 * surgeNow(state, ctx, 'ember').burn);
  });

  it('Freeze takes the foe\'s move and lets go afterwards', () => {
    const { state, ctx } = fight([3, 3, 3, 3, 1, 1, 1], { storm: ELEMENT_MAX - 1, frost: ELEMENT_MAX - 1 });
    const out = toEnd(clearRow(state, ctx).state, ctx);
    expect(foeLosesMove(out.struck)).toBe(true);
    expect(out.state.hp).toBe(state.hp);
    expect(foeLosesMove(out.state)).toBe(false);
  });

  it('Bulwark adds Guard and a bigger heal', () => {
    const { state, ctx } = fight([4, 4, 4, 4, 2, 2, 2], { ward: ELEMENT_MAX - 1, ember: ELEMENT_MAX - 1 }, { hp: 40 });
    const r = clearRow(state, ctx).state;
    expect(r.bank.surgeGuard).toBe(WARD_GUARD + BULWARK_GUARD);
    expect(run(resolveStrike(r, ctx, 'miss')).state.hp).toBe(40 + WARD_HEAL + BULWARK_HEAL);
  });
});

describe('ultimates', () => {
  it('lines and Perfects charge the meter, and it carries into the next fight', () => {
    const { state, ctx } = fight(MIX, {}, { ult: 0 });
    const r = clearRow(state, ctx).state;
    expect(r.ult).toBe(ULT_PER_LINE);
    expect(run(resolveStrike(r, ctx, 'perfect')).state.ult).toBe(ULT_PER_LINE + ULT_PER_PERFECT);
    const next = createCombat(ctx.encounter, { hero: 'garrick', weapon: ctx.weapon, maxHp: 100, seed: 3, ult: 72 });
    expect(next.ult).toBe(72);
    expect(next.ultIn).toBe(72);
  });

  it('cannot fire before it is full, and firing never costs a piece or the turn', () => {
    expect(useUltimate(fight(MIX, {}, { ult: 99 }).state, fight(MIX, {}).ctx).error).toBeDefined();
    const { state, ctx } = fight(MIX, {}, { ult: ULT_MAX });
    const r = run(useUltimate(state, ctx)).state;
    expect([r.phase, r.turn, r.ult, r.tray]).toEqual(['placement', state.turn, 0, state.tray]);
  });

  it('Garrick: full damage through armor, then the armor is gone', () => {
    const { state, ctx } = fight(MIX, {}, { ult: ULT_MAX, enemy: { armor: 30 } });
    const r = run(useUltimate(state, ctx)).state;
    expect(state.enemy.hp - r.enemy.hp).toBe(ultimateDamage(state, ctx));
    expect(r.enemy.armorBroken).toBe(true);
  });

  it('Bast: the next attack is covered and thrown back', () => {
    const { state, ctx } = fight(MIX, {}, { ult: ULT_MAX, hero: 'bast' });
    const r = run(useUltimate(state, ctx)).state;
    expect(r.reflect).toBe(MOUNTAIN_REFLECT);
    expect(attackCovered(r)).toBe(true);
    const out = toEnd(clearRow(r, ctx).state, ctx, 'miss', []);
    expect(out.state.hp).toBe(state.hp);
    expect(out.events.some((e) => e.type === 'reflect' && e.damage === HIT.damage * MOUNTAIN_REFLECT)).toBe(true);
    expect(out.state.reflect ?? 0).toBe(0);
  });

  it('Kite: the next strikes land Perfect whatever the tap was', () => {
    const { state, ctx } = fight(MIX, {}, { ult: ULT_MAX, hero: 'kite' });
    const r = run(useUltimate(state, ctx)).state;
    expect(r.surePerfects).toBe(GALE_STRIKES);
    const b = clearRow(r, ctx).state;
    expect(run(resolveStrike(b, ctx, 'miss')).state.enemy.hp).toBe(run(resolveStrike(b, ctx, 'perfect')).state.enemy.hp);
    expect(run(resolveStrike(b, ctx, 'miss')).state.surePerfects).toBe(GALE_STRIKES - 1);
  });

  it('Vela: the fullest rows go, and pay Attack and charge', () => {
    const { state, ctx } = fight(MIX, {}, { ult: ULT_MAX, hero: 'vela' });
    expect(moonfallRows(state.board)).toEqual([0]);
    const r = run(useUltimate(state, ctx)).state;
    expect(r.board.every((c) => c === 0)).toBe(true);
    expect(r.bank.strikeUnits).toBeGreaterThan(0);
    expect(r.elements!.charge.frost).toBe(2);
  });

  it('Brann: the foe loses this turn\'s move', () => {
    const { state, ctx } = fight(MIX, {}, { ult: ULT_MAX, hero: 'brann' });
    const r = run(useUltimate(state, ctx)).state;
    expect(foeLosesMove(r)).toBe(true);
    expect(toEnd(clearRow(r, ctx).state, ctx).state.hp).toBe(state.hp);
  });

  it('Nyx: one strike is multiplied, and the damage sheet explains it', () => {
    const { state, ctx } = fight(MIX, {}, { ult: ULT_MAX, hero: 'nyx' });
    const plain = clearRow(state, ctx).state, big = clearRow(run(useUltimate(state, ctx)).state, ctx).state;
    const hit = (s: CombatState) => s.enemy.hp - run(resolveStrike(s, ctx, 'good')).state.enemy.hp;
    expect(Math.abs(hit(big) - hit(plain) * POUNCE_MULT)).toBeLessThanOrEqual(2);
    const x = explainStrike(big, ctx.weapon, 'nyx', 'good', { mods: ctx.mods });
    expect(hit(big)).toBe(x.total);
    expect(x.rows.some((p) => p.label === ULTIMATES.nyx.name)).toBe(true);
    expect(run(resolveStrike(big, ctx, 'good')).state.strikeX ?? 1).toBe(1);
  });

  it('Sable: all four elements surge with the strike and a reaction follows', () => {
    const { state, ctx } = fight(MIX, {}, { ult: ULT_MAX, hero: 'sable' });
    const r = run(useUltimate(state, ctx)).state;
    expect(r.bank.surges).toHaveLength(4);
    expect(r.bank.reaction).toBe('shatter');
  });
});

describe('saved fights and replays', () => {
  it('the same moves give the same fight, and a save in the middle changes nothing', () => {
    const play = (viaJson: boolean) => {
      const { state, ctx } = fight([1, 1, 1, 1, 2, 2, 2], { frost: ELEMENT_MAX - 1, ember: ELEMENT_MAX - 1 }, { ult: ULT_MAX, enemy: { weak: 'ember' } });
      const j = (s: CombatState) => (viaJson ? (JSON.parse(JSON.stringify(s)) as CombatState) : s);
      let s = j(run(useUltimate(state, ctx)).state);
      s = j(clearRow(s, ctx).state);
      s = j(run(resolveStrike(s, ctx, 'good')).state);
      s = j(run(resolveDefense(s, ctx, ['good'])).state);
      return run(endTurn(s, ctx)).state;
    };
    expect(JSON.stringify(play(true))).toBe(JSON.stringify(play(false)));
  });
});

describe('foe answers and the words on screen', () => {
  it('Siphon drains the fullest meter; Cleanse drops the Burn', () => {
    const { state, ctx } = fight(MIX, { ward: 9 }, { enemy: { pattern: [{ ...HIT, siphon: 4, cleanse: true }] } });
    state.enemy.statuses = [{ id: 'burn', turns: 3, amount: 5 }];
    const out = toEnd(clearRow(state, ctx).state, ctx);
    expect(out.defended.elements!.charge.ward).toBe(6); // 9 + 1 cleared - 4
    expect(foeStatus(out.defended, 'burn')).toBeUndefined();
  });

  it('the defence sheet counts the Ward surge', () => {
    const { state, ctx } = fight(only('ward'), { ward: ELEMENT_MAX - 1 });
    const r = clearRow(state, ctx).state;
    expect(explainGuard(r, 'garrick').rows.some((p) => p.label === 'Ward surge' && p.value === -WARD_GUARD)).toBe(true);
  });

  it('player texts are plain and use no dashes', () => {
    const { state, ctx } = fight(MIX, {});
    const all = [...ELEMENT_IDS.map((id) => surgeText(surgeNow(state, ctx, id))), ...Object.values(ULTIMATES).flatMap((u) => [u.name, u.text, u.tip]), affinityText({ affinity: { element: 'frost', perk: 'charge' } })];
    for (const t of all) { expect(t).not.toMatch(/[—–]/); expect(t.length).toBeLessThan(90); }
    expect(weaponMods({ affinity: { element: 'storm', perk: 'surge' } })!.surgePower!.storm).toBe(1.5);
    expect(trayOf(['M1'])[0]!.shapeId).toBe('M1');
  });
});
