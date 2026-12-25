import { describe, expect, it } from 'vitest';
import { anchorsForSlot, createCombat, place, endTurn, previewStrike, resolveDefense, resolveStrike, useAbility, abilityReady, flatGuard, GEM_UNITS, BOARD_CLEAR_UNITS, type CombatContext } from '../src/core/combat';
import { damageParts, damageDefeatTip, explainGuard, explainStrike, guideCards, bestStrikeLine, COACH, DAMAGE_TERMS } from '../src/core/damage_explain';
import { ENEMIES, ROSTER } from '../src/core/content/enemies';
import { HEROES, WEAPONS } from '../src/core/content/items';
import { createPrng } from '../src/core/prng';
import { STRIKE_MULT, GUARD_REDUCTION } from '../src/core/timing';
import type { CombatState, EncounterDef, TimingGrade } from '../src/core/types';
import { boardOf, encounter, enemy, setup, weapon } from './combat_helpers';

const GRADES: TimingGrade[] = ['miss', 'good', 'perfect'];
const MULTS = [1, 1.03, 1.06, 1.1];

/** Plays random legal moves; calls `onStrike` / `onGuard` at every Strike and defense decision point. */
function randomRun(seed: number, onStrike: (s: CombatState, ctx: CombatContext) => CombatState | void, onGuard: (s: CombatState, ctx: CombatContext) => CombatState | void) {
  const rng = createPrng(seed);
  const enemies = Object.values(ENEMIES).filter((e) => e.id !== 'practice_dummy');
  const e = enemies[Math.floor(rng.next() * enemies.length)];
  const w = WEAPONS[Math.floor(rng.next() * WEAPONS.length)];
  const h = HEROES[Math.floor(rng.next() * HEROES.length)];
  // half the runs use the campaign board rules (gems, hearts, combo, board clear) so their perks are proven too
  const enc: EncounterDef = { enemy: e, startCells: [], ...(seed % 2 ? { combo: true, gems: { every: 2, max: 2, hearts: true } } : {}) };
  const ctx: CombatContext = { encounter: enc, weapon: w, attackMultiplier: MULTS[Math.floor(rng.next() * MULTS.length)] };
  let s = createCombat(enc, { hero: h.id, weapon: w, maxHp: 120, seed });
  for (let guard = 0; guard < 400; guard++) {
    if (s.phase === 'victory' || s.phase === 'defeat') return;
    if (s.phase === 'placement') {
      if (abilityReady(s) && rng.next() < 0.3 && (h.id === 'garrick' || h.id === 'bast')) { const r = useAbility(s, ctx); if (!r.error) s = r.state; }
      const slots = [0, 1, 2].filter((i) => s.tray[i]);
      const slot = slots[Math.floor(rng.next() * slots.length)];
      const anchors = anchorsForSlot(s, slot);
      const r = place(s, ctx, slot, anchors[Math.floor(rng.next() * anchors.length)]);
      if (r.error) return;
      s = r.state;
    } else if (s.phase === 'jam') return;
    else if (s.phase === 'strikeCue') {
      const n = onStrike(s, ctx);
      s = resolveStrike(n ?? s, ctx, GRADES[Math.floor(rng.next() * 3)]).state;
    } else if (s.phase === 'defenseCue' || s.phase === 'enemyResolve') {
      const n = onGuard(s, ctx);
      const g = Array.from({ length: s.enemy.intent.hits }, () => GRADES[Math.floor(rng.next() * 3)]);
      s = resolveDefense(n ?? s, ctx, s.enemy.intent.damage > 0 ? g : []).state;
    } else if (s.phase === 'transition') s = endTurn(s, ctx).state;
    else return;
  }
}

describe('damage explanation = the damage actually dealt', () => {
  it('strike breakdown total equals previewStrike and the dealt damage for many random states, weapons, heroes and grades', () => {
    let checked = 0;
    for (let seed = 1; seed <= 160; seed++) {
      randomRun(seed, (s, ctx) => {
        const hero = s.hero;
        for (const g of GRADES) {
          const b = explainStrike(s, ctx.weapon, hero, g, { attackMultiplier: ctx.attackMultiplier });
          const pv = previewStrike(s, ctx, g);
          const dealt = resolveStrike(s, ctx, g);
          const ev = dealt.events.find((e) => e.type === 'strike') as { damage: number };
          expect(b.total).toBe(pv.damage);
          expect(b.total).toBe(ev.damage);
          expect(b.byGrade[g]).toBe(ev.damage);
          // the rows multiply out to the total (rounded once)
          const body = b.rows.filter((r) => r.key !== 'break');
          const last = body[body.length - 1];
          expect(Math.round(last.after + 1e-9)).toBe(b.total);
          checked++;
        }
      }, () => undefined);
    }
    expect(checked).toBeGreaterThan(300);
  }, 60_000);

  it('guard breakdown total equals the damage the enemy attack takes (guard, abilities, ward, covered, every pulse grade)', () => {
    let checked = 0;
    for (let seed = 1; seed <= 160; seed++) {
      randomRun(seed + 5000, () => undefined, (s, ctx) => {
        const it = s.enemy.intent;
        const withWard = seed % 3 === 0 ? { ...s, wardBlock: 0.25 } : s;
        for (let k = 0; k < 6; k++) {
          const grades = Array.from({ length: it.hits }, (_, i) => GRADES[(k + i) % 3]);
          const covered = it.damage > 0 && flatGuard(withWard) >= it.damage;
          const b = explainGuard(withWard, withWard.hero, covered ? [] : grades, { covered });
          const hp0 = withWard.hp;
          const r = resolveDefense(withWard, ctx, it.damage > 0 ? grades : [], covered ? { covered: true } : {});
          expect(Math.min(hp0, b.total)).toBe(hp0 - r.state.hp);
          checked++;
        }
        return withWard;
      });
    }
    expect(checked).toBeGreaterThan(200);
  }, 60_000);
});

describe('explainStrike content', () => {
  it('lists lines, ATK, mastery, grade and armor in formula order', () => {
    const { state, ctx } = setup({ weapon: weapon('greatsword'), enemy: enemy({ armor: 6 }), attackMultiplier: 1.06 });
    state.bank.strikeUnits = 4; state.bank.armorBreak = 4; state.bank.clears = [{ placementIndex: 0, rows: [1, 2], cols: [], units: 3 }, { placementIndex: 1, rows: [3], cols: [], units: 1 }];
    const b = explainStrike(state, ctx.weapon, 'garrick', 'perfect', { attackMultiplier: 1.06 });
    expect(b.rows.map((r) => r.key)).toEqual(['line', 'line', 'bank', 'atk', 'mastery', 'grade', 'armor', 'break']);
    expect(b.rows[0]).toMatchObject({ label: 'Double clear', value: 3, op: 'add' });
    expect(b.rows.find((r) => r.key === 'atk')!.value).toBe(10);
    // 4 x 10 x 1.06 x 1.25 x 0.8 = 42.4
    expect(b.total).toBe(42);
    expect(b.armor).toMatchObject({ armored: true, breaks: false, left: 2 });
    const p = damageParts(b);
    expect(p.total).toBe(42);
    expect(p.grade).toBe('perfect');
    expect(p.parts.map((x) => x.tone)).toEqual(['base', 'bonus', 'perfect', 'armor']);
    expect(p.parts[0].text).toBe('10 × 4');
  });

  it('a strike that breaks armor is not reduced and says so', () => {
    const { state, ctx } = setup({ enemy: enemy({ armor: 3 }) });
    state.bank.strikeUnits = 3; state.bank.armorBreak = 3; state.bank.clears = [{ placementIndex: 0, rows: [1, 2], cols: [], units: 3 }];
    const b = explainStrike(state, ctx.weapon, 'garrick');
    expect(b.armor!.breaks).toBe(true);
    expect(b.rows.find((r) => r.key === 'armor')!.value).toBe(1);
    expect(b.total).toBe(30);
  });

  it('an empty bank explains itself with a Tip and a zero total', () => {
    const { state, ctx } = setup();
    const b = explainStrike(state, ctx.weapon, 'garrick');
    expect(b.total).toBe(0);
    expect(b.tip).toMatch(/Clear a line/);
  });

  it('byGrade reflects the published multipliers', () => {
    const { state, ctx } = setup();
    state.bank.strikeUnits = 4; state.bank.clears = [{ placementIndex: 0, rows: [1, 2], cols: [], units: 3 }];
    const b = explainStrike(state, ctx.weapon, 'garrick');
    expect(b.byGrade).toEqual({ miss: Math.round(40 * STRIKE_MULT.miss), good: Math.round(40 * STRIKE_MULT.good), perfect: Math.round(40 * STRIKE_MULT.perfect) });
  });
});

describe('explainGuard content', () => {
  it('subtracts guard once, then applies timing per pulse', () => {
    const { state } = setup({ enemy: enemy({ pattern: [{ name: 'Echo', damage: 20, hits: 2 }] }) });
    state.bank.guard = 6; state.bank.abilityGuard = 6; state.bank.clears = [{ placementIndex: 0, rows: [1, 2], cols: [], units: 3 }];
    const b = explainGuard(state, 'garrick', ['perfect', 'good']);
    expect(b.rows.map((r) => r.key)).toEqual(['attack', 'guardLines', 'guardAbility', 'pulse', 'pulse']);
    // (20 - 12) / 2 = 4 per pulse: 4 x 0.5 + 4 x 0.75 = 5
    expect(b.total).toBe(5);
    expect(b.rows[2].label).toBe('Brace');
    expect(b.byGrade.miss).toBe(8);
  });

  it('covered attack takes nothing', () => {
    const { state } = setup({ enemy: enemy({ pattern: [{ name: 'Jab', damage: 8, hits: 1 }] }) });
    state.bank.guard = 9; state.bank.clears = [{ placementIndex: 0, rows: [1, 2, 3], cols: [], units: 5 }];
    const b = explainGuard(state, 'garrick');
    expect(b.covered).toBe(true);
    expect(b.total).toBe(0);
  });

  it('shares its vocabulary with the code constants', () => {
    expect(DAMAGE_TERMS.attack).toBe('Attack');
    expect(GUARD_REDUCTION.perfect).toBe(0.5);
    void boardOf; void encounter; void ROSTER;
  });
});

describe('guide, tips and coach lines are built from the code constants', () => {
  it('guide cards quote the real numbers', () => {
    const text = JSON.stringify(guideCards());
    expect(text).toContain(`Perfect ×${STRIKE_MULT.perfect.toFixed(2)}`);
    expect(text).toContain(`Good ×${STRIKE_MULT.good.toFixed(2)}`);
    expect(text).toContain('1 line = 1');
    expect(text).toContain('2 lines = 3');
    expect(text).toContain('4 lines = 8');
    expect(text).toContain('max 9');
    expect(text).toContain('Perfect −50%');
    // depth pass: board specials and foe moves, with their numbers from the constants
    expect(text).toContain(`Gem +${GEM_UNITS}`);
    expect(text).toContain(`Board clear +${BOARD_CLEAR_UNITS}`);
    expect(text).toContain('Barrier');
    expect(guideCards()).toHaveLength(10);
  });

  it('the defeat tip follows what actually happened', () => {
    const { state } = setup({ enemy: enemy({ armor: 6 }) });
    // armor never broke
    expect(damageDefeatTip({ strikes: ['good', 'good'], guards: [], multiClears: 1, combat: state })).toMatch(/armor never broke/);
    // broken in an earlier phase, restored by the last one: never "never broke"
    const reArmored = damageDefeatTip({ strikes: ['good', 'good'], guards: [], multiClears: 1, armorBreaks: 1, combat: state });
    expect(reArmored).not.toMatch(/never broke/);
    expect(reArmored).toMatch(/re-armored this phase/);
    expect(damageDefeatTip({ strikes: ['good'], guards: [], multiClears: 1, armorBreaks: 2, combat: state })).toMatch(/2 times/);
    const open = setup().state;
    expect(damageDefeatTip({ strikes: ['good', 'miss', 'good'], guards: [], multiClears: 2, combat: open })).toMatch(/only Good strikes/);
    expect(damageDefeatTip({ strikes: ['miss', 'miss'], guards: [], multiClears: 2, combat: open })).toMatch(/missed the bright band/);
    expect(damageDefeatTip({ strikes: ['perfect', 'good'], guards: [], multiClears: 0, combat: open })).toMatch(/2 lines with one piece/);
    expect(damageDefeatTip({ strikes: ['perfect', 'good'], guards: [], multiClears: 1, combat: open })).toBeNull();
    expect(damageDefeatTip({ strikes: [], guards: [], multiClears: 0, combat: open })).toBeNull();
  });

  it('coach and best-strike lines use the shared words', () => {
    expect(COACH.armor).toContain('20%');
    expect(COACH.attackVsGuard).toContain(DAMAGE_TERMS.guard);
    expect(bestStrikeLine(52, 'perfect', 4)).toBe('Best strike 52 (Perfect, 4 Attack)');
    expect(bestStrikeLine(0, null, 0)).toBe('');
  });

  it('perks are logged by name in the bank so the explanation can list them', () => {
    const { state, ctx } = setup({ weapon: weapon('twin'), board: ['#######.', '#######.'], tray: ['M1', 'M1', null] });
    const r1 = place(state, ctx, 0, 7);
    const r2 = place(r1.state, ctx, 1, 15);
    expect(r2.state.bank.perkLog?.map((p) => p.label)).toEqual(['Chain ×2: +1 Attack']);
    const b = explainStrike(r2.state, ctx.weapon, 'garrick');
    expect(b.rows.map((r) => r.key)).toEqual(['line', 'line', 'perk', 'bank', 'atk', 'grade']);
    expect(b.rows.find((r) => r.key === 'perk')!.label).toBe('Chain ×2');
  });
});
