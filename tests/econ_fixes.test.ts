import { describe, expect, it } from 'vitest';
import { BOONS, activeRun, boonCostPreview, chooseNode, finishFight, floorOptions, offerFor, rawRewards, startRun, type ClimbRun } from '../src/core/run';
import { createNewSave, heroesFromProgress, normalizeSave } from '../src/core/save';
import { MISSIONS } from '../src/core/content/campaign';
import { WEAPONS } from '../src/core/content/items';
import { CLIMB_COST_BOON_MIN_HP, CLIMB_ELITE_HEAL, CLIMB_REWARD, FAMILY_POWER, WEAPON_ATTACK } from '../src/core/balance';
import { weaponPower } from '../src/core/progression';
import type { CombatState, SaveState } from '../src/core/types';

const T0 = Date.UTC(2026, 11, 15, 12);

function clearedThrough(through: string): SaveState {
  const s = createNewSave(0, 3);
  const progress: SaveState['progress'] = {};
  for (const m of MISSIONS) { progress[m.id] = { cleared: true, stars: 1 }; if (m.id === through) break; }
  return { ...s, progress };
}

describe('hero unlocks are reconciled from progress (P2-46)', () => {
  it('a save with the chapter 2 boss cleared owns Bast and Kite after normalize', () => {
    const s = normalizeSave({ ...clearedThrough('c2m8'), unlockedHeroes: ['garrick'] });
    expect(heroesFromProgress(s.progress)).toEqual(expect.arrayContaining(['bast', 'kite']));
    expect(s.unlockedHeroes).toEqual(expect.arrayContaining(['garrick', 'bast', 'kite']));
    expect(s.unlockedHeroes).not.toContain('vela');
  });
  it('a fresh save stays Garrick-only', () => {
    expect(normalizeSave(createNewSave(0, 3)).unlockedHeroes).toEqual(['garrick']);
  });
});

describe('Belfry economy fixes', () => {
  const start = () => {
    const r = startRun(clearedThrough('c1m8'), { hero: 'garrick', weapon: 'gatekeeper', nowMs: T0, seed: 42 });
    expect(r.error).toBeUndefined();
    return r.save;
  };

  it('max-HP and HP cost boons are never offered when they would leave the hero under the floor (P1-33)', () => {
    const run: ClimbRun = JSON.parse(JSON.stringify(activeRun(start())!));
    const costly = BOONS.filter((b) => b.maxHpCost || b.hpCost).map((b) => b.id);
    expect(costly).toEqual(expect.arrayContaining(['razor', 'oath']));
    run.hp = 12;
    for (let i = 0; i < 40; i++) {
      run.floor = i % 12; run.seed = 1000 + i;
      for (const src of ['fight', 'elite', 'treasure'] as const) for (const id of offerFor(run, src)) expect(costly).not.toContain(id);
    }
    const p = boonCostPreview({ ...run, hp: 30 }, BOONS.find((b) => b.id === 'oath')!)!;
    expect(p.hp).toBe(15);
    expect(p.hp < p.max * CLIMB_COST_BOON_MIN_HP).toBe(true);
  });

  it('winning an elite heals part of max HP (P1-16)', () => {
    let s = start();
    s = { ...s, climb: { ...s.climb!, run: { ...activeRun(s)!, floor: 1 } } }; // floor 1 of each act offers an elite
    expect(floorOptions(activeRun(s)!.seed, 1)).toContain('elite');
    s = chooseNode(s, 'elite').save;
    const run = activeRun(s)!;
    expect(run.stage).toBe('fight');
    const st: CombatState = JSON.parse(JSON.stringify(run.combat));
    st.phase = 'victory'; st.hp = 30; st.stats.damageTaken = 10;
    const after = activeRun(finishFight(s, st).save)!;
    const max = st.maxHp;
    expect(after.hp).toBeGreaterThanOrEqual(30 + Math.round(max * CLIMB_ELITE_HEAL) - 1);
  });

  it('Belfry XP is 30 a floor and the daily caps leave room for a full run (P1-15)', () => {
    expect(CLIMB_REWARD.xpPerFloor).toBe(30);
    const full = rawRewards({ floor: 12, stats: { bosses: 3 } as ClimbRun['stats'], toll: 0 });
    expect(full.xp).toBe(12 * 30 + 3 * CLIMB_REWARD.xpPerAct);
    expect(full.xp).toBeLessThanOrEqual(CLIMB_REWARD.dailyXpCap);
    expect(CLIMB_REWARD.dailyTokenCap).toBeLessThanOrEqual(10);
  });
});

describe('weapon rarity maps to power (P1-9, Frostforge D3)', () => {
  const rank = { common: 0, rare: 1, epic: 2, legendary: 3, mythic: 4 } as const;
  const pool = WEAPONS.filter((w) => !w.fixedUnlock);
  const power = (id: string) => weaponPower({ mastery: {} }, id);
  it('the tuning table and the authored values agree, for every weapon', () => {
    for (const w of WEAPONS) expect(WEAPON_ATTACK[w.id], w.id).toBe(w.baseAttack);
  });
  it('within a family, a rarer weapon never has less Attack (any region)', () => {
    for (const a of pool) for (const b of pool) {
      if (a.family === b.family && rank[a.rarity] > rank[b.rarity]) expect(a.baseAttack, `${a.id} vs ${b.id}`).toBeGreaterThanOrEqual(b.baseAttack);
    }
  });
  it('across families, a rarer weapon is never weaker (Attack x family factor)', () => {
    for (const a of pool) for (const b of pool) {
      if (rank[a.rarity] > rank[b.rarity]) expect(power(a.id), `${a.id} vs ${b.id}`).toBeGreaterThanOrEqual(power(b.id) - 1e-9);
    }
  });
  it('every Legendary and Mythic clearly out-hits the Gatekeeper starter, and Mythic is the top band', () => {
    const start = power('gatekeeper');
    for (const w of pool.filter((x) => rank[x.rarity] >= 3)) expect(power(w.id), w.id).toBeGreaterThanOrEqual(start * 1.25);
    const bestLegend = Math.max(...pool.filter((x) => x.rarity === 'legendary').map((x) => power(x.id)));
    for (const w of pool.filter((x) => x.rarity === 'mythic')) {
      expect(power(w.id), w.id).toBeGreaterThan(bestLegend);
      expect(power(w.id), `${w.id} stays a modest step`).toBeLessThanOrEqual(bestLegend * 1.15);
    }
    expect(Object.keys(FAMILY_POWER).sort()).toEqual(['bow', 'greatsword', 'hammer', 'spear', 'twin']);
  });
  it('the chapter 11 Rimeforge and chapter 10 Crownfall beat every Epic', () => {
    const epic = Math.max(...pool.filter((x) => x.rarity === 'epic').map((x) => power(x.id)));
    expect(power('rimeforge')).toBeGreaterThan(epic);
    expect(power('crownfall')).toBeGreaterThan(epic);
  });
});
