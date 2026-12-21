import { describe, expect, it } from 'vitest';
import { createNewSave, parseSave, serializeSave } from '../src/core/save';
import { allocateTx, completeMission, recordLoss, type MissionStats } from '../src/core/progression';
import { acknowledgeReveal, openChest } from '../src/core/chest';
import { claimDaily, claimFreeChest, freeChestStatus, FREE_CHEST_INTERVAL_MS } from '../src/core/daily';
import { claimContract, contractView } from '../src/core/contracts';
import { completeTrial } from '../src/core/trials';
import { claimHeroReward } from '../src/core/mastery';
import {
  VAULT_LEVELS, allLevelRewards, awardXp, claimAllLevelRewards, claimLevelReward, estimateMissionsToLevel, levelBandName, levelForXp, levelStatus, levelXpFloor,
  ownedFrames, rewardForLevel, setProfileFrame, victoryTally, xpGuide, xpToNextLine, activePerks, profileFrame,
} from '../src/core/level';
import { LEVEL_BANDS, LEVEL_MAX, LEVEL_REWARDS, LEVEL_FRAMES, LEVEL_PERKS, LEVEL_XP, LEVEL_BACKFILL_MAX_LEVEL, XP_DEFEAT_PER_DAY, XP_DEFEAT_PER_MISSION_DAY, XP_REPEAT_FULL_PER_DAY, XP_REPEAT_TAIL } from '../src/core/balance';
import { getSkin } from '../src/core/content/items';
import { MISSIONS } from '../src/core/content/campaign';
import { compareStamps, progressScore, stampOf } from '../src/core/savesync';
import type { SaveState } from '../src/core/types';

const STATS: MissionStats = { perfectStrikes: 0, perfectGuards: 0, maxLinesOneTray: 1, maxLinesOnePlacement: 1, damageTaken: 50, turns: 20 };
const T0 = new Date(2026, 5, 1, 12, 0).getTime();
const DAY = 86_400_000;
const fresh = () => createNewSave(T0, 7);
function win(save: SaveState, id: string, nowMs: number | undefined = T0, stats: MissionStats = STATS) {
  const t = allocateTx(save);
  return completeMission(t.save, id, { txId: t.txId, hpFraction: 0.6, stats, nowMs });
}
const withXp = (s: SaveState, xp: number): SaveState => ({ ...s, xp });

describe('curve', () => {
  it('has 60 strictly rising levels with no gaps and a growing cost', () => {
    expect(LEVEL_XP).toHaveLength(LEVEL_MAX);
    expect(LEVEL_XP[0]).toBe(0);
    for (let i = 1; i < LEVEL_XP.length; i++) expect(LEVEL_XP[i]).toBeGreaterThan(LEVEL_XP[i - 1]);
    let prevCost = 0;
    for (let l = 1; l < LEVEL_MAX; l++) {
      const cost = LEVEL_XP[l] - LEVEL_XP[l - 1];
      expect(cost).toBeGreaterThanOrEqual(prevCost);
      prevCost = cost;
    }
    for (let l = 1; l <= LEVEL_MAX; l++) {
      expect(levelForXp(levelXpFloor(l))).toBe(l);
      if (l > 1) expect(levelForXp(levelXpFloor(l) - 1)).toBe(l - 1);
    }
    expect(levelForXp(1e9)).toBe(LEVEL_MAX);
  });
  it('reaches level 2 after the first mission and level 5 within a handful', () => {
    let s = win(fresh(), 'c1m1').save;
    expect(levelStatus(s).level).toBeGreaterThanOrEqual(2);
    for (const m of MISSIONS.slice(1, 4)) s = win(s, m.id).save;
    expect(levelStatus(s).level).toBeGreaterThanOrEqual(5);
  });
  it('names six bands of ten levels', () => {
    expect(LEVEL_BANDS).toHaveLength(6);
    expect(levelBandName(1)).toBe('Ash'); expect(levelBandName(10)).toBe('Ash'); expect(levelBandName(11)).toBe('Salt'); expect(levelBandName(60)).toBe('Crown');
    expect(levelStatus(withXp(fresh(), LEVEL_XP[19])).title).toBe('Salt Warden');
  });
  it('status: progress, next level, xp to go, at the top', () => {
    const st = levelStatus(withXp(fresh(), 40));
    expect(st.level).toBe(1); expect(st.floor).toBe(0); expect(st.next).toBe(LEVEL_XP[1]); expect(st.progress).toBeCloseTo(40 / LEVEL_XP[1]);
    expect(st.xpToNext).toBe(LEVEL_XP[1] - 40); expect(st.nextReward?.level).toBe(2); expect(xpToNextLine(st)).toBe(`${LEVEL_XP[1] - 40} XP to Level 2`);
    const top = levelStatus(withXp(fresh(), 1e9));
    expect(top.level).toBe(LEVEL_MAX); expect(top.maxed).toBe(true); expect(top.progress).toBe(1); expect(top.next).toBeNull(); expect(top.nextReward).toBeNull(); expect(top.xpToNext).toBe(0);
    expect(levelStatus(fresh()).level).toBe(1);
  });
});

describe('rewards', () => {
  it('has a reward at EVERY level 2..60 and none at level 1', () => {
    expect(LEVEL_REWARDS).toHaveLength(LEVEL_MAX - 1);
    expect(rewardForLevel(1)).toBeNull();
    for (let l = 2; l <= LEVEL_MAX; l++) { const r = rewardForLevel(l)!; expect(r).toBeTruthy(); expect(r.level).toBe(l); expect(r.label.length).toBeGreaterThan(2); }
    expect(rewardForLevel(61)).toBeNull();
    expect(allLevelRewards()).toHaveLength(59);
  });
  it('pays a chest every 5 levels and an Epic+ chest every 10', () => {
    for (let l = 5; l <= 60; l += 5) expect(rewardForLevel(l)!.kind).toBe(l % 10 === 0 ? 'epicChest' : 'chest');
  });
  it('uses only existing skins, defined frames and perks, one title per band start, and no combat power', () => {
    for (let l = 2; l <= LEVEL_MAX; l++) {
      const d = LEVEL_REWARDS[l - 2];
      expect(['tokens', 'chest', 'epicChest', 'skin', 'title', 'frame', 'perk']).toContain(d.kind);
      if (d.kind === 'skin') expect(getSkin(d.id!)).toBeTruthy();
      if (d.kind === 'frame') expect(LEVEL_FRAMES.some((f) => f.id === d.id)).toBe(true);
      if (d.kind === 'perk') expect(LEVEL_PERKS.some((p) => p.id === d.id)).toBe(true);
      if (d.kind === 'tokens') expect(d.amount).toBeGreaterThan(0);
    }
    for (const b of [11, 21, 31, 41, 51]) { const r = rewardForLevel(b)!; expect(r.kind).toBe('title'); expect(r.id).toBe(LEVEL_BANDS[(b - 1) / 10]); }
  });
  it('claims are idempotent and need the level to be reached', () => {
    let s = withXp(fresh(), LEVEL_XP[4]); // level 5
    expect(claimLevelReward(s, 6)).toBeNull();
    expect(claimLevelReward(s, 1)).toBeNull();
    const a = claimLevelReward(s, 2)!;
    expect(LEVEL_REWARDS[0]).toEqual({ kind: 'frame', id: 'frame_rivet' }); // P1-13 reshape: level 2 is the first frame (was 2 tokens)
    expect(a.save.tokens).toBe(s.tokens);
    expect(claimLevelReward(a.save, 2)).toBeNull();
    s = a.save;
    expect(levelStatus(s).claimable).toEqual([3, 4, 5]);
    const all = claimAllLevelRewards(s);
    expect(all.rewards.map((r) => r.level)).toEqual([3, 4, 5]);
    expect(all.save.chests).toHaveLength(1); // level 5
    // no level pays a 2-8 token crumb any more (critic P1-13), and no level schedules the scripted Moonsworn or the contract Wayfarer
    expect(LEVEL_REWARDS.filter((d) => d.kind === 'tokens').every((d) => (d.amount ?? 0) >= 8)).toBe(true);
    expect(LEVEL_REWARDS.some((d) => d.kind === 'skin' && (d.id === 'garrick_duskguard' || d.id === 'garrick_wayfarer'))).toBe(false);
    expect(claimAllLevelRewards(all.save).rewards).toEqual([]);
    expect(levelStatus(all.save).claimable).toEqual([]);
    expect(claimAllLevelRewards(all.save).save).toBe(all.save);
  });
  it('an Epic+ chest from a level never moves the pity counter', () => {
    let s = withXp({ ...fresh(), pity: 4, progress: { c1m1: { cleared: true, stars: 1 } } }, LEVEL_XP[9]);
    s = claimAllLevelRewards(s).save;
    const epic = s.chests.find((c) => c.epicPlus)!;
    expect(epic).toBeTruthy();
    expect(s.chests.find((c) => c.id === 'chest_level_5')?.epicPlus).toBeFalsy();
    const o = openChest({ ...s, chests: [epic] }, epic.id);
    expect(o.save.pity).toBe(4);
    expect(['epic', 'legendary']).toContain(o.outcome!.rarity);
  });
  it('a level skin falls back to tokens when already owned (or its hero is locked), and frames and perks unlock on claim', () => {
    // P1-13 reshape: the one level skin is Stormwing (Kite) at level 26, a skin no contract or scripted chest hands out
    const kite = { ...fresh(), unlockedHeroes: ['garrick', 'kite'] as SaveState['unlockedHeroes'], ownedSkins: ['garrick_vanguard', 'kite_scarlet'] };
    let s = withXp({ ...kite, ownedSkins: [...kite.ownedSkins, 'kite_stormfeather'] }, LEVEL_XP[25]); // level 26
    const r = claimLevelReward(s, 26)!;
    expect(r.reward.kind).toBe('tokens'); expect(r.save.tokens).toBe(40);
    expect(claimLevelReward(withXp(fresh(), LEVEL_XP[25]), 26)!.reward.kind).toBe('tokens'); // Kite still locked
    s = withXp(kite, LEVEL_XP[25]);
    const k = claimLevelReward(s, 26)!;
    expect(k.save.ownedSkins).toContain('kite_stormfeather');
    s = claimAllLevelRewards(withXp(fresh(), LEVEL_XP[19])).save; // level 20
    expect(ownedFrames(s)).toEqual(['frame_rivet', 'frame_copper', 'frame_brass', 'frame_ember']);
    expect(activePerks(s)).toEqual(['hourglass_1']);
    expect(setProfileFrame(s, 'frame_gilt')).toBe(s);
    const f = setProfileFrame(s, 'frame_brass');
    expect(profileFrame(f)).toBe('frame_brass');
    expect(profileFrame(setProfileFrame(f, null))).toBeNull();
  });
  it('Hourglass shortens the free chest timer only once claimed', () => {
    const base = { ...fresh(), progress: { c1m1: { cleared: true, stars: 1 } } };
    const a = claimFreeChest(base, T0).save;
    expect(freeChestStatus(a, T0 + 7 * 3_600_000).ready).toBe(false);
    const lv = withXp(a, LEVEL_XP[16]); // level 17, unclaimed
    expect(freeChestStatus(lv, T0 + 7 * 3_600_000).ready).toBe(false);
    const claimed = claimLevelReward(lv, 17)!.save;
    expect(freeChestStatus(claimed, T0 + 7 * 3_600_000).ready).toBe(true);
    expect(freeChestStatus(claimed, T0 + 6 * 3_600_000).ready).toBe(false);
    expect(FREE_CHEST_INTERVAL_MS).toBe(8 * 3_600_000);
  });
});

describe('XP from missions', () => {
  it('itemises rows and a reload (same tx) awards nothing more', () => {
    const t = allocateTx(fresh());
    const r1 = completeMission(t.save, 'c1m1', { txId: t.txId, hpFraction: 1, stats: { ...STATS, perfectStrikes: 3, perfectGuards: 1, maxLinesOnePlacement: 2, damageTaken: 0 }, nowMs: T0 });
    const xp = r1.summary.xp!;
    expect(xp.rows.map((x) => x.key)).toEqual(['clear', 'first', 'stars', 'strikes', 'guards', 'lines', 'flawless', 'daily_first']);
    expect(xp.total).toBe(xp.rows.reduce((n, x) => n + x.amount, 0));
    expect(r1.save.xp).toBe(xp.total);
    expect(xp.before.level).toBe(1); expect(xp.after.level).toBeGreaterThan(1);
    expect(xp.levelsGained).toEqual(Array.from({ length: xp.after.level - 1 }, (_, i) => i + 2));
    const again = completeMission(r1.save, 'c1m1', { txId: t.txId, hpFraction: 1, stats: STATS, nowMs: T0 });
    expect(again.summary.alreadyClaimed).toBe(true);
    expect(again.summary.xp).toBeUndefined();
    expect(again.save).toBe(r1.save);
  });
  it('pays more in later chapters, a boss row on the first clear only, and no daily bonus without a clock', () => {
    const noClock = (save: SaveState, id: string) => { const t = allocateTx(save); return completeMission(t.save, id, { txId: t.txId, hpFraction: 0.6, stats: STATS }); };
    const sv = { ...fresh(), progress: Object.fromEntries(MISSIONS.filter((m) => m.chapter < 10).map((m) => [m.id, { cleared: true, stars: 3 }])) } as SaveState;
    const late = noClock(sv, 'c10m1').summary.xp!;
    const early = noClock(fresh(), 'c1m1').summary.xp!;
    expect(late.rows.find((r) => r.key === 'clear')!.amount).toBeGreaterThan(early.rows.find((r) => r.key === 'clear')!.amount);
    expect(late.rows.some((r) => r.key === 'daily_first')).toBe(false);
    const sv9 = { ...sv, progress: { ...sv.progress, ...Object.fromEntries(MISSIONS.filter((m) => m.chapter === 10 && m.index < 8).map((m) => [m.id, { cleared: true, stars: 3 }])) } } as SaveState;
    const boss = noClock(sv9, 'c10m8');
    expect(boss.summary.xp!.rows.some((r) => r.key === 'boss')).toBe(true);
    expect(noClock(boss.save, 'c10m8').summary.xp!.rows.some((r) => r.key === 'boss')).toBe(false);
  });
  it('the first win of the day doubles up to a cap, once per local day; a rewound clock never reopens the day', () => {
    let s = win(fresh(), 'c1m1', T0).save;
    const a = s.xpDay!;
    expect(a.win).toBe(true);
    const second = win(s, 'c1m2', T0 + 1000);
    expect(second.summary.xp!.rows.some((r) => r.key === 'daily_first')).toBe(false);
    s = second.save;
    const rewound = win(s, 'c1m3', T0 - 3 * DAY);
    expect(rewound.summary.xp!.rows.some((r) => r.key === 'daily_first')).toBe(false);
    const tomorrow = win(rewound.save, 'c1m4', T0 + DAY);
    const row = tomorrow.summary.xp!.rows.find((r) => r.key === 'daily_first')!;
    expect(row).toBeTruthy();
    const others = tomorrow.summary.xp!.rows.filter((r) => r.key !== 'daily_first').reduce((n, r) => n + r.amount, 0);
    expect(row.amount).toBe(Math.min(others, 54));
  });
  it('replays pay in full for a few per day, then a flat trickle; new stars still pay; the next day resets', () => {
    let s = fresh();
    s = win(s, 'c1m1', T0).save; // first clear (3 stars not reached: stats basic)
    const pays: number[] = [];
    for (let i = 0; i < XP_REPEAT_FULL_PER_DAY + 3; i++) {
      const r = win(s, 'c1m1', T0 + 1000 * (i + 1));
      s = r.save;
      pays.push(r.summary.xp!.rows.find((x) => x.key === 'clear')!.amount);
    }
    expect(new Set(pays.slice(0, XP_REPEAT_FULL_PER_DAY)).size).toBe(1);
    expect(pays.slice(XP_REPEAT_FULL_PER_DAY)).toEqual([XP_REPEAT_TAIL, XP_REPEAT_TAIL, XP_REPEAT_TAIL]);
    const tail = win(s, 'c1m1', T0 + 20_000).summary.xp!;
    expect(tail.rows.every((r) => r.key === 'clear' || r.key === 'stars' || r.key === 'daily_first')).toBe(true);
    expect(win(s, 'c1m1', T0 + DAY).summary.xp!.rows.find((x) => x.key === 'clear')!.amount).toBe(pays[0]);
  });
  it('replays at the frontier chapter pay at the frontier value', () => {
    const sv = { ...fresh(), progress: Object.fromEntries(MISSIONS.filter((m) => m.chapter <= 5).map((m) => [m.id, { cleared: true, stars: 3 }])) } as SaveState;
    const lo = win(fresh(), 'c1m1', T0).save;
    const loRep = win(lo, 'c1m1', T0 + 1000).summary.xp!.rows.find((x) => x.key === 'clear')!.amount;
    const hiRep = win(sv, 'c1m1', T0).summary.xp!.rows.find((x) => x.key === 'clear')!.amount;
    expect(hiRep).toBeGreaterThan(loRep);
  });
  it('perfect strikes and guards are capped per mission', () => {
    const r = win(fresh(), 'c1m1', T0, { ...STATS, perfectStrikes: 99, perfectGuards: 99 }).summary.xp!;
    expect(r.rows.find((x) => x.key === 'strikes')!.amount).toBe(16);
    expect(r.rows.find((x) => x.key === 'guards')!.amount).toBe(16);
  });
});

describe('XP from defeats', () => {
  const lose = (s: SaveState, id: string, nowMs = T0) => recordLoss(s, id, nowMs);
  it('pays a smaller consolation, only the first N per mission per day and M per day', () => {
    let s = fresh();
    const won = win(s, 'c1m1', T0);
    const winXp = won.summary.xp!.rows.filter((r) => r.key === 'clear' || r.key === 'first').reduce((n, r) => n + r.amount, 0);
    const a = lose(s, 'c1m1'); s = a.save;
    expect(a.xp!.rows[0].key).toBe('defeat');
    expect(a.xp!.total).toBeGreaterThan(0); expect(a.xp!.total).toBeLessThan(winXp * 0.45);
    expect(a.xp!.total).toBeGreaterThan(winXp * 0.25);
    expect(s.mercy!.c1m1).toBe(1);
    const b = lose(s, 'c1m1'); s = b.save;
    expect(b.xp).not.toBeNull();
    expect(XP_DEFEAT_PER_MISSION_DAY).toBe(2);
    const c = lose(s, 'c1m1'); s = c.save;
    expect(c.xp).toBeNull();
    expect(s.xp).toBe(a.xp!.total + b.xp!.total);
    expect(s.mercy!.c1m1).toBe(3);
    // another mission still pays, then the daily total stops it
    let paid = 2;
    for (const m of MISSIONS.slice(0, 12)) {
      const prog = { ...s, progress: { ...s.progress, [m.id]: { cleared: true, stars: 1 } } };
      s = prog;
      for (let i = 0; i < 2; i++) { const r = lose(s, m.id); s = r.save; if (r.xp) paid++; }
    }
    expect(paid).toBe(XP_DEFEAT_PER_DAY);
    // tomorrow the caps reopen
    const next = lose(s, 'c1m1', T0 + DAY);
    expect(next.xp).not.toBeNull();
  });
  it('the same defeat (same attempt) twice pays once', () => {
    const t = allocateTx(fresh());
    const base: SaveState = { ...t.save, activeEncounter: { missionId: 'c1m1', encounterIndex: 0, combat: {} as never, hpCarry: 100, txId: t.txId, progressTally: { enc: 0, attempt: 0, strikes: [], guards: [], armorBreaks: 0, multiClears: [], abilities: 0 } } };
    const a = recordLoss(base, 'c1m1', T0);
    const b = recordLoss(a.save, 'c1m1', T0);
    expect(a.xp).not.toBeNull(); expect(b.xp).toBeNull();
    expect(b.save.xp).toBe(a.save.xp);
  });
  it('a defeat does not claim the mission and unknown missions pay nothing', () => {
    const a = recordLoss(fresh(), 'c1m1', T0);
    expect(a.save.claimedTx).toEqual([]);
    expect(recordLoss(fresh(), 'nope', T0).xp).toBeNull();
  });
});

describe('XP from other activities', () => {
  it('the daily visit pays once per day (with a streak row from day 2)', () => {
    const a = claimDaily(fresh(), T0);
    expect(a.xp!.rows.map((r) => r.key)).toEqual(['login']);
    const dup = claimDaily(a.save, T0 + 1000);
    expect(dup.claimed).toBe(false); expect(dup.save).toBe(a.save); expect(dup.xp).toBeUndefined();
    const b = claimDaily(a.save, T0 + DAY);
    expect(b.xp!.rows.map((r) => r.key)).toEqual(['login', 'streak']);
    expect(b.save.xp).toBe(a.xp!.total + b.xp!.total);
  });
  it('a contract pays once', () => {
    let s = fresh();
    const v = contractView(s, 'c1.armor_break')!;
    s = { ...s, contracts: { ...s.contracts, progress: { 'c1.armor_break': v.target } } };
    const a = claimContract(s, 'c1.armor_break');
    expect(a.ok).toBe(true); expect(a.xp!.total).toBe(35);
    const b = claimContract(a.save, 'c1.armor_break');
    expect(b.ok).toBe(false); expect(b.save.xp).toBe(a.save.xp);
  });
  it('a trial pays once and a hero rank claim pays once', () => {
    const t = completeTrial(fresh(), 'greatsword_double', { perfectStrikes: 0, goodGuards: 0, perfectGuards: 0, maxLinesOnePlacement: 2, turns: 3, armorBreaks: 0, won: true });
    expect(t.ok).toBe(true); expect(t.xp!.total).toBe(25);
    expect(completeTrial(t.save, 'greatsword_double', { perfectStrikes: 0, goodGuards: 0, perfectGuards: 0, maxLinesOnePlacement: 2, turns: 3, armorBreaks: 0, won: true }).save.xp).toBe(t.save.xp);
    const h = claimHeroReward({ ...fresh(), heroWins: { garrick: 4 } }, 'garrick', 1);
    expect(h.ok).toBe(true); expect(h.xp!.total).toBe(15 + 5 * 2);
    expect(claimHeroReward(h.save, 'garrick', 1).ok).toBe(false);
  });
  it('opening a chest pays once; a resumed reveal pays nothing more', () => {
    const s = { ...fresh(), progress: { c1m1: { cleared: true, stars: 1 } }, chests: [{ id: 'chest_a', chapter: 1, pool: ['gatekeeper', 'twin_fangs', 'cindermaul'], source: 'x' }] } as SaveState;
    const o = openChest(s, 'chest_a');
    expect(o.xp!.total).toBe(3); expect(o.save.xp).toBe(3);
    const again = openChest(o.save, 'chest_a');
    expect(again.resumed).toBe(true); expect(again.save).toBe(o.save);
    expect(acknowledgeReveal(o.save).xp).toBe(3);
  });
});

describe('awardXp', () => {
  it('drops zero rows, caps at the top level, and reports levels gained', () => {
    const s = fresh();
    const none = awardXp(s, [{ key: 'a', label: 'A', amount: 0 }, { key: 'b', label: 'B', amount: -5 }]);
    expect(none.save).toBe(s); expect(none.rows).toEqual([]); expect(none.total).toBe(0);
    const a = awardXp(s, [{ key: 'a', label: 'A', amount: LEVEL_XP[2] }]);
    expect(a.levelsGained).toEqual([2, 3]); expect(a.after.level).toBe(3);
    const top = awardXp(withXp(s, LEVEL_XP[LEVEL_MAX - 1] - 5), [{ key: 'a', label: 'A', amount: 100 }]);
    expect(top.after.level).toBe(LEVEL_MAX); expect(top.total).toBe(5);
    expect(awardXp(top.save, [{ key: 'a', label: 'A', amount: 100 }]).save).toBe(top.save);
  });
  it('the victory tally carries the player bar, the mastery award and the next goal', () => {
    const r = win(fresh(), 'c1m1', T0).summary;
    const t = victoryTally(r);
    expect(t.player).toBe(r.xp); expect(t.mastery).toBe(r.mastery ?? null);
    expect(t.levelUps.map((x) => x.level)).toEqual(r.xp!.levelsGained);
    expect(t.levelUps[0].reward).toEqual(rewardForLevel(2));
    expect(t.toNext).toBe(`${r.xp!.after.xpToNext} XP to Level ${r.xp!.after.level + 1}`);
  });
});

describe('backfill and old saves', () => {
  const legacy = (): Record<string, unknown> => {
    let s = fresh();
    for (const m of MISSIONS.slice(0, 12)) s = win(s, m.id, undefined).save;
    const raw = JSON.parse(serializeSave(s)) as Record<string, unknown>;
    delete raw.xp; delete raw.levelClaims; delete raw.xpDay;
    return raw;
  };
  it('computes a level from existing progress on load, leaves its rewards claimable and keeps everything else unchanged', () => {
    const raw = legacy();
    const p = parseSave(JSON.stringify(raw))!;
    const st = levelStatus(p.save);
    expect(p.save.xp).toBeGreaterThan(0);
    expect(st.level).toBeGreaterThan(5);
    expect(st.claimable).toHaveLength(st.level - 1);
    expect(p.save.levelClaims).toBeUndefined();
    const { xp: _x, ...rest } = p.save;
    for (const k of Object.keys(raw)) if (k !== 'settings') expect((rest as Record<string, unknown>)[k]).toEqual(raw[k]);
    expect(p.save.tokens).toBe(raw.tokens);
    // loading twice gives the same level; the backfill is stable once saved
    expect(parseSave(serializeSave(p.save))!.save.xp).toBe(p.save.xp);
    expect(parseSave(JSON.stringify(raw))!.save.xp).toBe(p.save.xp);
    // claiming is idempotent
    const c = claimAllLevelRewards(p.save);
    expect(c.rewards).toHaveLength(st.level - 1);
    expect(claimAllLevelRewards(c.save).rewards).toEqual([]);
    expect(parseSave(serializeSave(c.save))!.save.levelClaims).toEqual(c.save.levelClaims);
  });
  it('a save with no progress starts at 0 XP, and a finished save is capped below the top levels', () => {
    const fresh0 = JSON.parse(serializeSave(fresh())) as Record<string, unknown>;
    delete fresh0.xp;
    expect(parseSave(JSON.stringify(fresh0))!.save.xp).toBe(0);
    const big = { ...fresh(), progress: Object.fromEntries(MISSIONS.map((m) => [m.id, { cleared: true, stars: 3 }])), mastery: { gatekeeper: 30 }, masteryExtra: { gatekeeper: 270 } } as Record<string, unknown>;
    delete big.xp;
    const p = parseSave(JSON.stringify(big))!;
    expect(levelStatus(p.save).level).toBe(LEVEL_BACKFILL_MAX_LEVEL);
  });
  it('damaged level fields are repaired on load', () => {
    const raw = legacy();
    raw.xp = 'lots'; raw.levelClaims = 'x';
    const p = parseSave(JSON.stringify(raw))!;
    expect(typeof p.save.xp).toBe('number'); expect(p.save.levelClaims).toBeUndefined();
    const n = { ...JSON.parse(serializeSave(fresh())), xp: -4, levelClaims: [1, 2 ** 31] };
    const q = parseSave(JSON.stringify(n))!;
    expect(q.save.xp).toBe(0); expect(q.save.levelClaims).toBeUndefined();
  });
  it('a current save round-trips its level fields untouched', () => {
    let s = withXp(fresh(), LEVEL_XP[11]);
    s = claimAllLevelRewards(s).save;
    const back = parseSave(serializeSave(s))!.save;
    expect(back.xp).toBe(s.xp); expect(back.levelClaims).toEqual(s.levelClaims); expect(back.tokens).toBe(s.tokens);
    expect(levelStatus(back).claimable).toEqual([]);
  });
});

describe('sync score', () => {
  it('counts level XP and claimed rewards, so the save further up the ladder wins a conflict', () => {
    const a = fresh();
    const b = withXp(a, 400);
    expect(progressScore(b)).toBeGreaterThan(progressScore(a));
    const c = claimAllLevelRewards(b).save;
    expect(progressScore(c)).toBeGreaterThan(progressScore(b));
    const sa = { ...stampOf(a), createdAt: 5 }, sb = { ...stampOf(withXp(a, 400)), createdAt: 9 };
    expect(compareStamps(sb, sa)).toBeGreaterThan(0); // different lineage: the more advanced game wins
  });
});

describe('guide and estimate', () => {
  it('the guide lists every source with a number from the balance data', () => {
    const g = xpGuide();
    expect(g.length).toBeGreaterThanOrEqual(12);
    for (const r of g) { expect(r.label).toBeTruthy(); expect(r.text).toBeTruthy(); expect(r.amount).toMatch(/\d/); expect(r.max).toBeGreaterThanOrEqual(r.min); }
    expect(g.find((r) => r.label === 'Clear a mission')!.amount).toBe('34 to 70 XP');
  });
  it('estimates missions to the next level from the typical win of the current chapter', () => {
    const e = estimateMissionsToLevel(fresh());
    expect(e.toNext).toBeGreaterThanOrEqual(1); expect(e.toNext).toBeLessThanOrEqual(2);
    expect(estimateMissionsToLevel(withXp(fresh(), 1e9)).toNext).toBe(0);
  });
});

describe('milestone Aurora Vaults', () => {
  it('levels 20/40/60 pay a bonus vault once, other Epic+ levels do not', () => {
    const fresh2 = () => createNewSave(1000, 1);
    expect(VAULT_LEVELS.every((l) => rewardForLevel(l)?.kind === 'epicChest' && rewardForLevel(l)?.vault)).toBe(true);
    expect(rewardForLevel(10)?.vault).toBeFalsy();
    let s = { ...fresh2(), xp: levelXpFloor(20) } as SaveState;
    const r = claimLevelReward(s, 20)!;
    s = r.save;
    expect(s.chests.filter((c) => c.kind === 'vault')).toHaveLength(1);
    expect(claimLevelReward(s, 20)).toBeNull();
    const r10 = claimLevelReward(s, 10)!;
    expect(r10.save.chests.filter((c) => c.kind === 'vault')).toHaveLength(1);
  });
});
