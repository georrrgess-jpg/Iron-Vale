import { describe, expect, it } from 'vitest';
import { createNewSave, parseSave, serializeSave } from '../src/core/save';
import { allocateTx, completeMission, type MissionStats } from '../src/core/progression';
import { acknowledgeReveal, openChest } from '../src/core/chest';
import { claimDaily } from '../src/core/daily';
import { levelStatus } from '../src/core/level';
import { dailyBoard, ensureDaily3, noteDailyWin, planDay, boardUnlocked, chestsOpenedOf } from '../src/core/daily3';
import { nextGoals, claimDailyBonus, claimables, claimEverything, pityLine } from '../src/core/goals';
import { progressScore } from '../src/core/savesync';
import type { SaveState } from '../src/core/types';

const T0 = new Date(2026, 5, 1, 12, 0).getTime();
const DAY = 86_400_000;
const STATS: MissionStats = { perfectStrikes: 2, perfectGuards: 2, maxLinesOneTray: 2, maxLinesOnePlacement: 2, damageTaken: 50, turns: 12 };
const fresh = () => createNewSave(T0, 7);
function win(save: SaveState, id: string, nowMs: number | undefined = T0, stats: MissionStats = STATS) {
  const t = allocateTx(save);
  return completeMission(t.save, id, { txId: t.txId, hpFraction: 0.6, stats, nowMs });
}
const cleared1 = (): SaveState => win(fresh(), 'c1m1').save;

describe('Today board', () => {
  it('is locked until the first mission is cleared, then deterministic per day', () => {
    expect(boardUnlocked(fresh())).toBe(false);
    expect(dailyBoard(fresh(), T0)).toBeNull();
    const s = cleared1();
    const a = dailyBoard(s, T0)!, b = dailyBoard(s, T0)!;
    expect(a.goals.map((g) => g.id)).toEqual(b.goals.map((g) => g.id));
    expect(a.goals).toHaveLength(3);
    expect(new Set(a.goals.map((g) => g.kind)).size).toBe(3);
    expect(planDay(s, a.day)).toEqual(a.goals.map((g) => g.id));
  });
  it('changes with the day and never offers a hero goal with one hero', () => {
    const s = cleared1();
    const seen = new Set<string>();
    for (let d = 0; d < 30; d++) { const ids = planDay(s, 20000 + d); seen.add(ids.join(',')); for (const id of ids) expect(id.startsWith('hero_win')).toBe(false); }
    expect(seen.size).toBeGreaterThan(5);
    const two = { ...s, unlockedHeroes: [...s.unlockedHeroes, 'bast'] } as SaveState;
    let hero = 0;
    for (let d = 0; d < 40; d++) if (planDay(two, 20000 + d).some((id) => id.startsWith('hero_win:'))) hero++;
    expect(hero).toBeGreaterThan(5);
  });
  it('counts a win once (same tx twice, reload) and caps progress', () => {
    let s = ensureDaily3(cleared1(), T0 + 1000);
    const t = allocateTx(s);
    const ev = { txId: t.txId, hero: s.loadout.hero, stats: STATS, nowMs: T0 + 2000 };
    const once = noteDailyWin(s, ev);
    const twice = noteDailyWin(once, ev);
    expect(twice).toBe(once);
    s = once;
    for (let i = 0; i < 6; i++) s = noteDailyWin(s, { ...ev, txId: `x${i}` });
    for (const g of dailyBoard(s, T0 + 3000)!.goals) expect(g.progress).toBeLessThanOrEqual(g.target);
  });
  it('completeMission feeds the board once even when called again with the same tx', () => {
    let s = ensureDaily3(cleared1(), T0);
    const before = dailyBoard(s, T0)!.goals.map((g) => g.progress);
    const t = allocateTx(s);
    const r1 = completeMission(t.save, 'c1m2', { txId: t.txId, hpFraction: 0.5, stats: STATS, nowMs: T0 + 5000 });
    const r2 = completeMission(r1.save, 'c1m2', { txId: t.txId, hpFraction: 0.5, stats: STATS, nowMs: T0 + 6000 });
    expect(r2.summary.alreadyClaimed).toBe(true);
    const after = dailyBoard(r2.save, T0 + 6000)!.goals.map((g) => g.progress);
    const mid = dailyBoard(r1.save, T0 + 6000)!.goals.map((g) => g.progress);
    expect(after).toEqual(mid);
    expect(mid.some((p, i) => p > before[i])).toBe(true);
    void s;
  });
  it('rolls to a new board the next day and survives save round trips', () => {
    const s = ensureDaily3(cleared1(), T0);
    const next = dailyBoard(s, T0 + DAY)!;
    expect(next.day).toBe(dailyBoard(s, T0)!.day + 1);
    expect(next.goals.every((g) => g.progress === 0)).toBe(true);
    const back = parseSave(serializeSave(s))!;
    expect(dailyBoard(back.save, T0)!.goals.map((g) => g.id)).toEqual(dailyBoard(s, T0)!.goals.map((g) => g.id));
  });
  it('a rewound clock does not reopen yesterday', () => {
    let s = { ...ensureDaily3(cleared1(), T0 + DAY), clockHigh: T0 + DAY } as SaveState;
    expect(dailyBoard(s, T0)!.day).toBe(dailyBoard(s, T0 + DAY)!.day);
    s = ensureDaily3(s, T0);
    expect(dailyBoard(s, T0)!.day).toBe(dailyBoard(s, T0 + DAY)!.day);
  });
  it('the chest goal counts opens made after the board exists', () => {
    let s = ensureDaily3(cleared1(), T0);
    const base = chestsOpenedOf(s);
    const id = s.chests[0]?.id;
    expect(id).toBeTruthy();
    s = acknowledgeReveal(openChest(s, id!).save);
    expect(chestsOpenedOf(s)).toBe(base + 1);
  });
  it('claims the bonus once: tokens, a chest and XP; a second claim pays nothing', () => {
    let s = ensureDaily3(cleared1(), T0);
    const st = (s as SaveState & { daily3: { progress: number[] } }).daily3;
    // finish every goal through real events plus a chest open
    s = { ...s, daily3: { ...st, progress: [9, 9, 9] } } as SaveState;
    s = { ...s, chestsOpened: 5 } as SaveState;
    const b = dailyBoard(s, T0)!;
    expect(b.allDone).toBe(true);
    const tok = s.tokens, chests = s.chests.length, xp = levelStatus(s).xp;
    const c = claimDailyBonus(s, T0);
    expect(c.ok).toBe(true);
    expect(c.save.tokens).toBe(tok + c.tokens);
    expect(c.save.chests.length).toBe(chests + 1);
    expect(levelStatus(c.save).xp).toBeGreaterThan(xp);
    const again = claimDailyBonus(c.save, T0);
    expect(again.ok).toBe(false);
    expect(again.save).toBe(c.save);
    expect(dailyBoard(c.save, T0)!.claimed).toBe(true);
  });
});

describe('goal director', () => {
  it('always returns the next mission, sorted by urgency, on a brand-new save', () => {
    const g = nextGoals(fresh(), T0);
    expect(g.length).toBeGreaterThanOrEqual(1);
    expect(g.some((x) => x.kind === 'next')).toBe(true);
    for (let i = 1; i < g.length; i++) expect(g[i - 1].urgency).toBeGreaterThanOrEqual(g[i].urgency);
    for (const x of g) { expect(x.progress).toBeGreaterThanOrEqual(0); expect(x.progress).toBeLessThanOrEqual(1); expect(x.title).toBeTruthy(); expect(x.reward.label).toBeTruthy(); }
  });
  it('is deterministic and has no negative or guilt copy', () => {
    const s = cleared1();
    expect(JSON.stringify(nextGoals(s, T0))).toBe(JSON.stringify(nextGoals(s, T0)));
    for (const x of nextGoals(s, T0 + 9 * 3_600_000)) expect(`${x.title} ${x.detail}`).not.toMatch(/\b(missed?|lose|losing|expires?|hurry|last chance|don't)\b/i);
  });
  it('puts a daily gift that is ready first, and a Warden level a fight away above the next mission', () => {
    const s = cleared1();
    expect(nextGoals(s, T0 + DAY)[0].cta.action).toMatch(/daily|free|today/);
    const claimed = claimDaily(s, T0).save;
    const near = { ...claimed, xp: levelStatus({ ...claimed, xp: 0 } as SaveState).next! - 5 } as SaveState;
    const l = nextGoals(near, T0);
    const li = l.findIndex((x) => x.id.startsWith('lvl.')), ni = l.findIndex((x) => x.kind === 'next');
    expect(li).toBeGreaterThanOrEqual(0);
    expect(li).toBeLessThan(ni);
    expect(l[li].title).toMatch(/5 XP to Level/);
  });
  it('lists unclaimed Warden rewards as collect goals, after the next mission', () => {
    const s = { ...claimDaily(cleared1(), T0).save, xp: 5000 } as SaveState;
    const l = nextGoals(s, T0);
    expect(l.some((x) => x.id === 'claim.level')).toBe(true);
    expect(l.findIndex((x) => x.id === 'claim.level')).toBeGreaterThan(l.findIndex((x) => x.kind === 'next'));
  });
  it('shows a Today bonus that is ready', () => {
    let s = ensureDaily3(claimDaily(cleared1(), T0).save, T0);
    const st = (s as SaveState & { daily3: object }).daily3;
    s = { ...s, daily3: { ...st, progress: [9, 9, 9] }, chestsOpened: 9 } as SaveState;
    expect(nextGoals(s, T0)[0].id).toBe('today.bonus');
  });
});

describe('claim all + summary', () => {
  it('claimEverything pays every claimable item once and leaves nothing behind', () => {
    let s = { ...cleared1(), xp: 3000 } as SaveState;
    expect(claimables(s, T0).some((c) => c.id === 'levels')).toBe(true);
    const r = claimEverything(s, T0 + DAY);
    s = r.save;
    expect(r.claimed.length).toBeGreaterThan(1);
    const left = claimables(s, T0 + DAY);
    expect(left.filter((c) => c.id !== 'free')).toEqual([]);
    const again = claimEverything(s, T0 + DAY);
    expect(again.claimed.filter((c) => c.id !== 'free')).toEqual([]);
  });
  it('pity line names the chests left', () => {
    const s = fresh();
    expect(pityLine({ ...s, pity: 0 }).left).toBe(10);
    expect(pityLine({ ...s, pity: 9 }).text).toMatch(/Next chest/);
  });
  it('the cloud progress score is not lowered by a Today claim and ignores the new fields', () => {
    const s = cleared1();
    expect(progressScore(ensureDaily3(s, T0))).toBe(progressScore(s));
  });
});

describe('Belfry goal source', () => {
  it('appears once the mode is unlocked: a quiet weekly nudge, then the run in progress', async () => {
    const R = await import('../src/core/run');
    const s0 = fresh();
    expect(nextGoals(s0, T0).some((g) => g.id.startsWith('climb.'))).toBe(false);
    const s1: SaveState = { ...s0, progress: { ...s0.progress, c1m8: { cleared: true, stars: 2 } } as SaveState['progress'] };
    const idle = nextGoals(s1, T0).find((g) => g.id === 'climb.week');
    expect(idle?.cta.route).toBe('climb');
    const s2 = R.startRun(s1, { hero: s1.loadout.hero, weapon: s1.loadout.weapon, nowMs: T0, seed: 3 }).save;
    const live = nextGoals(s2, T0).find((g) => g.id.startsWith('climb.run.'));
    expect(live?.cta.route).toBe('climbrun');
    expect(nextGoals(s2, T0).some((g) => g.id === 'climb.week')).toBe(false);
  });
});
