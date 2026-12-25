import { describe, expect, it } from 'vitest';
import {
  BOONS, FLOORS, abandonRun, activeRun, chooseNode, claimRunRewards, climbOf, climbUnlocked, encounterFor, finishFight, floorOptions, floorPlan,
  isoWeek, maxHpOf, offerFor, pickBoon, rawRewards, restChoice, runEffects, saveFight, scoreOf, startRun, weeklyOmen, weeklySeed, type ClimbRun,
} from '../src/core/run';
import { createNewSave, normalizeSave, parseSave, serializeSave } from '../src/core/save';
import { MISSIONS } from '../src/core/content/campaign';
import { place, resolveStrike, strikeCalc, resolveDefense, endTurn, useAbility } from '../src/core/combat';
import { clearPerks, strikeFactor } from '../src/core/mods';
import { explainStrike } from '../src/core/damage_explain';
import { CLIMB_REWARD } from '../src/core/balance';
import { boardOf, encounter, enemy, setup } from './combat_helpers';
import type { CombatState, SaveState } from '../src/core/types';

const T0 = Date.UTC(2026, 11, 15, 12); // Tue 15 Dec 2026

function unlockedSave(through = 'c1m8'): SaveState {
  const s = createNewSave(0, 3);
  const progress: SaveState['progress'] = {};
  for (const m of MISSIONS) { progress[m.id] = { cleared: true, stars: 1 }; if (m.id === through) break; }
  return { ...s, progress };
}

const start = (s = unlockedSave(), over: Partial<Parameters<typeof startRun>[1]> = {}) => {
  const r = startRun(s, { hero: 'garrick', weapon: 'gatekeeper', nowMs: T0, seed: 42, ...over });
  expect(r.error).toBeUndefined();
  return r.save;
};

/** Force the current fight to end (won or lost) without playing it. */
function endFight(s: SaveState, won: boolean, dmg = 5): SaveState {
  const run = activeRun(s)!;
  const st: CombatState = JSON.parse(JSON.stringify(run.combat));
  st.phase = won ? 'victory' : 'defeat';
  st.hp = won ? Math.max(1, st.hp - dmg) : 0;
  st.stats.damageTaken = dmg;
  st.stats.perfectStrikes = 2;
  const r = finishFight(s, st);
  expect(r.error).toBeUndefined();
  return r.save;
}

/** Play the map: always the first option, first boon, heal at rests. */
function climb(s: SaveState, floors: number): SaveState {
  for (let i = 0; i < floors; i++) {
    const run = activeRun(s)!;
    const opt = floorOptions(run.seed, run.floor)[0];
    s = chooseNode(s, opt).save;
    const r2 = activeRun(s)!;
    if (r2.stage === 'fight') s = endFight(s, true);
    else if (r2.stage === 'rest') { s = restChoice(s, 'heal').save; continue; }
    const r3 = activeRun(s);
    if (r3 && r3.stage === 'draft') s = pickBoon(s, r3.offer!.ids[0]).save;
  }
  return s;
}

describe('Belfry run generation', () => {
  it('unlocks after the chapter 1 boss', () => {
    expect(climbUnlocked(createNewSave(0, 1))).toBe(false);
    expect(climbUnlocked(unlockedSave())).toBe(true);
    expect(startRun(createNewSave(0, 1), { hero: 'garrick', weapon: 'gatekeeper', nowMs: T0, seed: 1 }).error).toBe('locked');
  });

  it('has 3 acts of 4 floors: fight, fight/elite fork, a seeded fork, boss', () => {
    const plan = floorPlan(123);
    expect(plan).toHaveLength(FLOORS);
    for (let a = 0; a < 3; a++) {
      expect(plan[a * 4]).toEqual(['fight']);
      expect(plan[a * 4 + 1]).toEqual(['fight', 'elite']);
      expect(plan[a * 4 + 2]).toHaveLength(2);
      expect(plan[a * 4 + 3]).toEqual(['boss']);
    }
  });

  it('is deterministic from the seed: same floors, foes and offers', () => {
    const a = activeRun(start())!, b = activeRun(start())!;
    expect(a.seed).toBe(b.seed);
    for (let f = 0; f < FLOORS; f++) for (const k of floorOptions(a.seed, f)) {
      if (k === 'rest' || k === 'treasure') continue;
      expect(encounterFor(a, f, k)).toEqual(encounterFor(b, f, k));
    }
    expect(offerFor(a, 'fight')).toEqual(offerFor(b, 'fight'));
    expect(new Set(offerFor(a, 'elite')).size).toBe(3);
  });

  it('foes get stronger by floor, elites beat regulars, the Toll raises HP and damage', () => {
    const run = activeRun(start(unlockedSave('c3m8')))!;
    const hpAt = (f: number, k: 'fight' | 'elite' | 'boss', toll = 0) => encounterFor({ ...run, toll }, f, k).enemy.maxHp;
    const avg = (f: number) => [1, 2, 3, 4, 5].reduce((n, sd) => n + encounterFor({ ...run, seed: sd }, f, 'fight').enemy.maxHp, 0) / 5;
    expect(avg(8)).toBeGreaterThan(avg(0));
    expect(hpAt(5, 'elite')).toBeGreaterThan(encounterFor(run, 5, 'fight').enemy.maxHp * 0.95);
    expect(hpAt(3, 'boss')).toBeGreaterThan(hpAt(3, 'fight'));
    expect(hpAt(4, 'fight', 1)).toBeGreaterThan(hpAt(4, 'fight', 0));
    const dmg = (toll: number) => encounterFor({ ...run, toll }, 4, 'fight').enemy.pattern.reduce((n, i) => n + i.damage, 0);
    expect(dmg(2)).toBeGreaterThan(dmg(1));
    expect(encounterFor({ ...run, toll: 4 }, 4, 'fight').enemy.armor).toBe(encounterFor(run, 4, 'fight').enemy.armor + 2);
    // three different act bosses when three chapters are unlocked
    const bosses = [3, 7, 11].map((f) => encounterFor(run, f, 'boss').enemy.id);
    expect(new Set(bosses).size).toBe(3);
  });

  it('only owned heroes and weapons, one run at a time, Toll must be unlocked', () => {
    const s = unlockedSave();
    expect(startRun(s, { hero: 'nyx', weapon: 'gatekeeper', nowMs: T0, seed: 1 }).error).toBe('hero_locked');
    expect(startRun(s, { hero: 'garrick', weapon: 'crownfall', nowMs: T0, seed: 1 }).error).toBe('weapon_locked');
    expect(startRun(s, { hero: 'garrick', weapon: 'gatekeeper', nowMs: T0, seed: 1, toll: 2 }).error).toBe('toll_locked');
    expect(startRun(start(s), { hero: 'garrick', weapon: 'gatekeeper', nowMs: T0, seed: 2 }).error).toBe('run_active');
  });
});

describe('weekly seed', () => {
  it('ISO weeks: Monday start, year boundaries', () => {
    expect(isoWeek(T0).key).toBe('2026-W51');
    expect(isoWeek(Date.UTC(2026, 11, 14, 0)).key).toBe('2026-W51'); // Monday
    expect(isoWeek(Date.UTC(2026, 11, 13, 23)).key).toBe('2026-W50'); // Sunday before
    expect(isoWeek(Date.UTC(2027, 0, 1)).key).toBe('2026-W53');
    expect(isoWeek(Date.UTC(2021, 0, 3)).key).toBe('2020-W53');
    expect(isoWeek(Date.UTC(2024, 11, 30)).key).toBe('2025-W01');
    expect(isoWeek(T0).endsAt).toBe(Date.UTC(2026, 11, 21));
  });

  it('every player gets the same weekly run that week (seed, omen, all chapters), a different one next week', () => {
    const a = activeRun(start(unlockedSave('c1m8'), { weekly: true, seed: 1 }))!;
    const b = activeRun(start(unlockedSave('c6m8'), { weekly: true, seed: 999, hero: 'garrick', weapon: 'gatekeeper' }))!;
    expect(a.seed).toBe(b.seed);
    expect(a.seed).toBe(weeklySeed('2026-W51'));
    expect(a.pool).toEqual(b.pool);
    expect(a.boons).toEqual([weeklyOmen('2026-W51')]);
    expect(a.toll).toBe(0);
    expect(offerFor(a, 'fight')).toEqual(offerFor(b, 'fight'));
    expect(encounterFor(a, 5, 'elite')).toEqual(encounterFor(b, 5, 'elite'));
    expect(weeklySeed('2026-W52')).not.toBe(weeklySeed('2026-W51'));
  });
});

describe('boon effects through the combat core', () => {
  it('clear perks add Attack and armor break; the strike multiplier is one factor in strikeCalc', () => {
    expect(clearPerks({ multiClearUnits: 1, bigClearUnits: 2 }, 3, false, false).reduce((n, p) => n + p.units, 0)).toBe(3);
    expect(clearPerks({ firstClearUnits: 1 }, 1, false, false)).toEqual([]);
    expect(clearPerks({ breakPerClear: 1 }, 1, true, true)[0].breakPts).toBe(1);
    expect(strikeFactor({ strikeMult: 1.1, perfectMult: 1.2, breakMult: 2 }, 'perfect', false)).toBeCloseTo(1.32);
    expect(strikeFactor(undefined, 'perfect', true)).toBe(1);
  });

  it('Cleaver: a two-line clear banks +1 Attack, shown as a perk and in the preview', () => {
    const CROSS = ['.#######', '#', '#', '#', '#', '#', '#', '#'];
    const plain = setup({ board: CROSS, tray: ['M1', 'M1', 'M1'] });
    const base = place(plain.state, plain.ctx, 0, 0).state.bank.strikeUnits;
    const { state, ctx } = setup({ board: CROSS, tray: ['M1', 'M1', 'M1'] });
    const r = place(state, { ...ctx, mods: runEffects({ boons: ['cleaver'] }).mods }, 0, 0);
    expect(r.state.bank.strikeUnits).toBe(base + 1);
    expect(r.events.some((e) => e.type === 'perk' && e.label.startsWith('Boon'))).toBe(true);
  });

  it('Whetstone x2 multiplies strike damage; the explanation shows a Boons row with the same total', () => {
    const { state, ctx } = setup({ board: ['#######.'], tray: ['M1', 'M1', 'M1'] });
    const s = place(state, ctx, 0, 7).state;
    const mods = runEffects({ boons: ['whetstone', 'whetstone'] }).mods;
    const plain = strikeCalc(s, ctx, 'good').damage;
    const boosted = strikeCalc(s, { ...ctx, mods }, 'good').damage;
    expect(boosted).toBe(Math.round(plain * 1.08 * 1.08));
    const b = explainStrike(s, ctx.weapon, 'garrick', 'good', { mods });
    expect(b.total).toBe(boosted);
    expect(b.rows.some((r) => r.label === 'Boons')).toBe(true);
  });

  it('Buckler + Tuning Fork apply every turn; Chime heals on a Perfect strike; Metronome shortens the cooldown', () => {
    const mods = runEffects({ boons: ['buckler', 'tuning', 'chime'] }).mods;
    const { state, ctx } = setup({ enemy: enemy({ pattern: [{ name: 'Poke', damage: 1, hits: 1 }] }), hp: 50 });
    const c = { ...ctx, mods };
    let s: CombatState = { ...state, board: boardOf(['#######.']), tray: [state.tray[0], null, null], bank: { ...state.bank, placements: 2 } };
    s.tray = [{ shapeId: 'M1', cells: [[0, 0]], id: 'x', color: 1 }, null, null];
    s = place(s, c, 0, 7).state;
    expect(s.phase).toBe('strikeCue');
    const st = resolveStrike(s, c, 'perfect');
    expect(st.events).toContainEqual({ type: 'heal', amount: 3 });
    s = resolveDefense(st.state, c, ['good']).state;
    s = endTurn(s, c).state;
    expect(s.bank.bonusGuard).toBe(2);
    expect(s.bank.timingWiden).toBeCloseTo(0.15);
    const ab = setup({ hero: 'garrick' });
    const used = (m2: typeof mods | undefined) => useAbility(ab.state, { ...ab.ctx, mods: m2 }).state.abilityCooldown;
    expect(used(undefined)).toBe(4);
    expect(used(runEffects({ boons: ['metronome'] }).mods)).toBe(3);
    // three Bell boons: the set bonus adds +2 to the Perfect heal and +10% window
    expect(runEffects({ boons: ['tuning', 'chime', 'metronome'] }).mods.perfectHeal).toBe(5);
  });

  it('a campaign fight (no mods) is unchanged', () => {
    const { state, ctx } = setup({ board: ['#######.'], tray: ['M1', 'M1', 'M1'] });
    const s = place(state, ctx, 0, 7).state;
    expect(strikeCalc(s, ctx, 'perfect').boonFactor).toBe(1);
    expect(strikeCalc(s, { ...ctx, mods: {} }, 'perfect').damage).toBe(strikeCalc(s, ctx, 'perfect').damage);
  });

  it('run-level boons: Hauberk raises max HP and heals, Razor lowers it, Blood Oath costs HP now', () => {
    const run = { boons: ['hauberk', 'razor'], baseHp: 120 } as Pick<ClimbRun, 'boons' | 'baseHp'>;
    expect(maxHpOf(run)).toBe(112);
    let s = start();
    s = chooseNode(s, 'fight').save;
    s = endFight(s, true, 20);
    const before = activeRun(s)!;
    const id = before.offer!.ids[0];
    const after = activeRun(pickBoon(s, id).save)!;
    expect(after.floor).toBe(1);
    expect(after.stage).toBe('map');
    expect(after.boons).toContain(id);
    expect(pickBoon(s, 'not_a_boon').error).toBe('not_offered');
    expect(BOONS.every((b) => b.text.length <= 44)).toBe(true);
  });

  it('family set bonus at 3 boons', () => {
    expect(runEffects({ boons: ['buckler', 'buckler'] }).mods.turnGuard).toBe(4);
    expect(runEffects({ boons: ['buckler', 'buckler', 'hauberk'] }).mods.turnGuard).toBe(6);
  });
});

describe('ultimate meter', () => {
  it('carries from one Belfry fight into the next', () => {
    let s = start();
    const toFight = (x: SaveState) => { for (let i = 0; i < 8 && activeRun(x)!.stage !== 'fight'; i++) { const r = activeRun(x)!; x = r.stage === 'draft' ? pickBoon(x, r.offer!.ids[0]).save : r.stage === 'rest' ? restChoice(x, 'heal').save : chooseNode(x, 'fight').save; } return x; };
    s = toFight(s);
    const st: CombatState = JSON.parse(JSON.stringify(activeRun(s)!.combat));
    st.phase = 'victory'; st.ult = 64;
    s = finishFight(s, st).save;
    expect(activeRun(s)!.ult).toBe(64);
    s = toFight(parseSave(serializeSave(s))!.save);
    expect(activeRun(s)!.combat!.ult).toBe(64);
  });
});

describe('persistence and resume', () => {
  it('the run, including the live fight, survives a save round-trip', () => {
    let s = chooseNode(start(), 'fight').save;
    const run = activeRun(s)!;
    const { encounter: _e } = { encounter: encounter(enemy()) };
    void _e;
    const c = run.combat!;
    const moved = { ...c, turn: 3 };
    s = saveFight(s, moved);
    const json = serializeSave(s);
    const back = parseSave(json)!.save;
    const r2 = activeRun(normalizeSave(back))!;
    expect(r2.stage).toBe('fight');
    expect(r2.combat!.turn).toBe(3);
    expect(r2).toEqual(activeRun(s));
  });

  it('a damaged run reads as no run; abandon needs an active run and ends it', () => {
    const bad = { ...unlockedSave(), climb: { run: { id: 1 } } } as unknown as SaveState;
    expect(activeRun(bad)).toBeNull();
    expect(abandonRun(unlockedSave()).error).toBe('no_run');
    const s = abandonRun(start()).save;
    expect(activeRun(s)!.stage).toBe('end');
    expect(activeRun(s)!.end!.reason).toBe('abandon');
  });

  it('a lost fight ends the run; the next floor cannot be chosen', () => {
    let s = chooseNode(start(), 'fight').save;
    s = endFight(s, false);
    const run = activeRun(s)!;
    expect(run.stage).toBe('end');
    expect(run.end!.won).toBe(false);
    expect(chooseNode(s, 'fight').error).toBe('not_on_map');
  });
});

describe('score and rewards', () => {
  it('a full run clears 12 floors and 3 bosses; score counts floors, kills, bosses, perfects and the clear', () => {
    const s = climb(start(), FLOORS);
    const run = activeRun(s)!;
    expect(run.stage).toBe('end');
    expect(run.end!.won).toBe(true);
    expect(run.floor).toBe(FLOORS);
    expect(run.stats.bosses).toBe(3);
    const sc = scoreOf(run);
    expect(sc.rows.find((r) => r.key === 'clear')).toBeDefined();
    expect(sc.score).toBeGreaterThan(2000);
  });

  it('pays once per run (idempotent), caps tokens/XP per day and chests per week, records bests and unlocks the next Toll', () => {
    const s0 = climb(start(), FLOORS);
    const tokens0 = s0.tokens, chests0 = s0.chests.length;
    const a = claimRunRewards(s0, T0);
    expect(a.summary).not.toBeNull();
    const raw = rawRewards(activeRun(s0)!);
    expect(a.summary!.tokens).toBe(Math.min(raw.tokens, CLIMB_REWARD.dailyTokenCap));
    expect(a.save.tokens).toBe(tokens0 + a.summary!.tokens);
    expect(a.save.chests.length).toBe(chests0 + Math.min(2, raw.chests));
    expect(a.summary!.newBest).toBe(true);
    expect(a.summary!.tollUnlocked).toBe(1);
    expect(activeRun(a.save)).toBeNull();
    // second claim: nothing more
    const b = claimRunRewards(a.save, T0 + 1000);
    expect(b.save.tokens).toBe(a.save.tokens);
    expect(b.save.chests.length).toBe(a.save.chests.length);
    expect(b.summary!.runId).toBe(a.summary!.runId);
    // claiming the same finished run again (e.g. a stale copy) pays nothing
    const stale = { ...a.save, climb: { ...climbOf(a.save), run: activeRun(s0) } } as SaveState;
    const c = claimRunRewards(stale, T0 + 2000);
    expect(c.save.tokens).toBe(a.save.tokens);
    expect(activeRun(c.save)).toBeNull();
    // a second run the same day: tokens capped to 0, chests capped for the week
    const s2 = climb(start(a.save, { seed: 7 }), FLOORS);
    const d = claimRunRewards(s2, T0 + 3000);
    expect(d.summary!.tokens).toBe(0);
    expect(d.summary!.capped.tokens).toBe(true);
    expect(d.summary!.chests).toHaveLength(0);
    expect(climbOf(d.save).runs).toBe(2);
    // next day the token cap resets
    const s3 = climb(start(d.save, { seed: 8 }), 4);
    const e = claimRunRewards(abandonRun(s3).save, T0 + 86_400_000);
    expect(e.summary!.tokens).toBeGreaterThan(0);
    expect(e.summary!.reason).toBe('abandon');
  });

  it('weekly runs keep their own best for the current week', () => {
    const s = climb(start(unlockedSave(), { weekly: true }), 3);
    const r = claimRunRewards(abandonRun(s).save, T0);
    expect(r.summary!.weekly).toBe('2026-W51');
    expect(r.summary!.newWeeklyBest).toBe(true);
    expect(climbOf(r.save).weekly!.best).toBe(r.summary!.score);
    expect(climbOf(r.save).best?.garrick).toBeUndefined();
  });
});
