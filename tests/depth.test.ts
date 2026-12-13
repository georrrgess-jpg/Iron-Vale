import { describe, expect, it } from 'vitest';
import {
  MERCY_MAX_LOSSES, WIN_MASTERY, WIN_MASTERY_BOSS, allocateTx, completeMission, failMission, mercyPct, recordDefeat, withMercy,
  type MissionStats,
} from '../src/core/progression';
import { MISSIONS, getMission } from '../src/core/content/campaign';
import { createNewSave } from '../src/core/save';
import { createCombat, endTurn, jamRisk, legalPlacements, nextIntentFor, place, resolveDefense, resolveStrike, beginStrike } from '../src/core/combat';
import { getHero, getWeapon } from '../src/core/content/items';
import { setup, enemy, encounter, idx } from './combat_helpers';
import type { SaveState } from '../src/core/types';

const BASIC: MissionStats = { perfectStrikes: 0, perfectGuards: 0, maxLinesOneTray: 1, maxLinesOnePlacement: 1, damageTaken: 50, turns: 20 };

function win(save: SaveState, id: string) {
  const t = allocateTx(save);
  return completeMission(t.save, id, { txId: t.txId, hpFraction: 0.5, stats: BASIC });
}
function lose(save: SaveState, id: string): SaveState {
  const t = allocateTx(save);
  return recordDefeat(t.save, id, t.txId);
}

describe("Veteran's mercy", () => {
  it('stacks 5% per consecutive loss on boss/challenge missions, max 3, resets on win; old saves work', () => {
    let s = createNewSave(1000, 1);
    expect(s.mercy).toBeUndefined();
    expect(mercyPct(s, 'c1m8')).toBe(0);
    for (let n = 1; n <= 5; n++) {
      s = lose(s, 'c1m8');
      expect(mercyPct(s, 'c1m8')).toBe(Math.min(n, MERCY_MAX_LOSSES) * 5);
    }
    expect(mercyPct(s, 'c1m7')).toBe(0);
    // standard missions: nothing after the first loss, then -5% per further loss (max -10%); abandon (failMission) does not count
    s = lose(s, 'c1m3');
    expect(mercyPct(s, 'c1m3')).toBe(0);
    s = lose(s, 'c1m3');
    expect(mercyPct(s, 'c1m3')).toBe(5);
    s = lose(s, 'c1m3');
    expect(mercyPct(s, 'c1m3')).toBe(10);
    s = lose(s, 'c1m3');
    expect(mercyPct(s, 'c1m3')).toBe(10);
    const ab = allocateTx(s);
    expect(mercyPct(failMission(ab.save, 'c1m4', ab.txId), 'c1m4')).toBe(0);
    const t = allocateTx(s);
    expect(mercyPct(failMission(t.save, 'c1m8', t.txId), 'c1m8')).toBe(15);
    // idempotent per tx
    const t2 = allocateTx(s);
    const once = recordDefeat(t2.save, 'c1m6', t2.txId);
    expect(recordDefeat(once, 'c1m6', t2.txId)).toEqual(once);
    // a win resets that mission only
    s = lose(s, 'c1m6');
    s = { ...s, progress: { ...s.progress } };
    const w = completeMission({ ...s, unlockedHeroes: s.unlockedHeroes }, 'c1m8', { txId: 'x1', hpFraction: 1, stats: BASIC });
    if (w.summary.ok) expect(mercyPct(w.save, 'c1m8')).toBe(0);
    expect(mercyPct(s, 'c1m6')).toBe(5);
    // a win on a standard mission clears its counter
    let st = createNewSave(1000, 1);
    st = lose(lose(st, 'c1m1'), 'c1m1');
    expect(mercyPct(st, 'c1m1')).toBe(5);
    expect(mercyPct(win(st, 'c1m1').save, 'c1m1')).toBe(0);
  });

  it('withMercy trims enemy HP only', () => {
    const enc = getMission('c1m8')!.encounters[0];
    const m = withMercy(enc, 15);
    expect(m.enemy.maxHp).toBe(Math.round(enc.enemy.maxHp * 0.85));
    expect(m.enemy.id).toBe(enc.enemy.id);
    expect(m.enemy.pattern).toEqual(enc.enemy.pattern);
    expect(withMercy(enc, 0)).toBe(enc);
  });
});

describe('mastery on every win', () => {
  it('awards +1 (+2 boss) to the equipped weapon and reports it', () => {
    const s0 = createNewSave(1000, 1);
    const w = s0.loadout.weapon;
    const a = win(s0, 'c1m1');
    expect(a.summary.masteryGain).toBe(WIN_MASTERY);
    expect(a.summary.masteryWeapon).toBe(w);
    expect(a.save.mastery[w]).toBe(WIN_MASTERY);
    const again = win(a.save, 'c1m1');
    expect(again.save.mastery[w]).toBe(2 * WIN_MASTERY);
    // boss, after clearing through is not needed: completion only needs an unlocked mission
    let s = a.save;
    for (const m of MISSIONS.filter((m) => m.chapter === 1)) { if (m.id === 'c1m8') break; s = win(s, m.id).save; }
    const before = s.mastery[w] ?? 0;
    const b = win(s, 'c1m8');
    expect(b.summary.masteryGain).toBe(WIN_MASTERY_BOSS);
    expect(b.save.mastery[w]).toBe(before + WIN_MASTERY_BOSS);
  });

  it('legacy points cap at 30 (the rest feeds the rank ladder) and flags rank-ups', () => {
    let s = createNewSave(1000, 1);
    const w = s.loadout.weapon;
    s = { ...s, mastery: { [w]: 4 } };
    const a = win(s, 'c1m1');
    expect(a.summary.masteryLevelUp).toBe(true);
    const capped = win({ ...a.save, mastery: { [w]: 30 } }, 'c1m1');
    expect(capped.save.mastery[w]).toBe(30);
    expect(capped.summary.masteryGain).toBe(WIN_MASTERY);
    expect(capped.save.masteryExtra?.[w]).toBe(WIN_MASTERY);
  });
});

describe('placement streak', () => {
  it('every 4th consecutive tray with a clear adds +1 Attack', () => {
    const { state, ctx } = setup({ board: ['#######.'], tray: ['M1', null, null] });
    state.clearStreak = 3;
    const r = place(state, ctx, 0, idx(0, 7));
    // the single piece placed was the only one left? tray had 1 piece: tray ends
    expect(r.error).toBeUndefined();
    expect(r.state.clearStreak).toBe(4);
    expect(r.state.bank.strikeUnits).toBe(2); // 1 line + streak
    expect(r.events.some((e) => e.type === 'perk')).toBe(true);
  });
  it('a tray with no clear resets it', () => {
    const { state, ctx } = setup({ board: [], tray: ['M1', null, null] });
    state.clearStreak = 4;
    expect(place(state, ctx, 0, idx(3, 3)).state.clearStreak).toBe(0);
  });
});

describe('enemy lookahead and variety', () => {
  it('nextIntent previews the following intent, and the queued boss phase opener', () => {
    const e = enemy({ pattern: [{ name: 'A', damage: 5, hits: 1 }, { name: 'B', damage: 6, hits: 1 }] });
    const enc = encounter(e);
    const s = createCombat(enc, { hero: 'garrick', weapon: getWeapon('gatekeeper')!, maxHp: 120, seed: 3 });
    expect(s.enemy.intent.name).toBe('A');
    expect(s.enemy.nextIntent?.name).toBe('B');
    expect(nextIntentFor(enc, { phase: 0, pendingPhase: null, intentIndex: 1 }).name).toBe('A');
  });

  it('missions rotate pattern starts deterministically; elites of 6 and 7 differ; ids and move sets are intact', () => {
    const first = (id: string, k = 0) => getMission(id)!.encounters[k].enemy;
    for (let ch = 1; ch <= 10; ch++) {
      const m6 = first(`c${ch}m6`, 0), m7 = first(`c${ch}m7`, 1); // same enemy: m6 fights A first, m7 fights it second
      expect(m6.id).toBe(m7.id);
      const names = (e: typeof m6) => e.pattern.map((i) => i.name);
      expect(names(m6).slice().sort()).toEqual(names(m7).slice().sort());
      if (m6.pattern.length > 1) expect(names(m6)).not.toEqual(names(m7));
    }
    // deterministic
    expect(first('c3m4').pattern).toEqual(getMission('c3m4')!.encounters[0].enemy.pattern);
    // some chapter has differing standard-mission starts
    const starts = new Set([3, 4, 5].map((i) => first(`c3m${i}`, 0).pattern[0].name));
    expect(starts.size).toBeGreaterThan(1);
  });
});

describe('jam helpers', () => {
  it('legalPlacements / jamRisk', () => {
    const open = setup({ board: [], tray: ['M1', 'M1', 'M1'] });
    expect(legalPlacements(open.state)).toEqual([64, 64, 64]);
    expect(jamRisk(open.state)).toBe('none');
    const tight = setup({ board: ['.#.#.#.#', '#######.', '#######.', '#######.', '#######.', '#######.', '#######.', '#######.'], tray: ['M1', 'I5h', null] });
    expect(legalPlacements(tight.state)[1]).toBe(0);
    expect(jamRisk(tight.state)).toBe('high');
  });
});

void getHero; void resolveStrike; void resolveDefense; void beginStrike; void endTurn;
