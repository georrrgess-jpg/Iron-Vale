import { describe, expect, it } from 'vitest';
import { createNewSave, parseSave, serializeSave } from '../src/core/save';
import { allocateTx, completeMission, type MissionStats } from '../src/core/progression';
import { recordProgressEvents, type ProgressEvent } from '../src/core/contracts';
import { claimDailyBonus, claimables, claimEverything, nextGoals } from '../src/core/goals';
import { markDaily3Claimed } from '../src/core/daily3';
import { levelStatus } from '../src/core/level';
import {
  FEATS, activeFeats, claimFeats, featViews, featView, featSummary, featEvent, featStatsOf, featEntitlement, tierName, tierReward, unseenTiers,
  markSeen, featsFirstLook, togglePin, pinnedBadges, badgeTier, almostFeat, featClaimableCount, getFeat, MAX_PINS, TIER_SCORE,
} from '../src/core/feats';
import { backfillFeatStats, noteFeatProgress } from '../src/core/feat_stats';
import type { SaveState } from '../src/core/types';

const T0 = new Date(2026, 5, 1, 12, 0).getTime();
const STATS: MissionStats = { perfectStrikes: 2, perfectGuards: 2, maxLinesOneTray: 2, maxLinesOnePlacement: 2, damageTaken: 50, turns: 12 };
const fresh = () => createNewSave(T0, 7);
function win(save: SaveState, id: string, stats: MissionStats = STATS, hp = 0.6) {
  const t = allocateTx(save);
  return completeMission(t.save, id, { txId: t.txId, hpFraction: hp, stats, nowMs: T0 });
}
const withProgress = (s: SaveState, ids: string[], stars = 3): SaveState => ({ ...s, progress: { ...s.progress, ...Object.fromEntries(ids.map((id) => [id, { cleared: true, stars }])) } });
const ev = (id: string, kind: ProgressEvent['kind'], extra: Partial<ProgressEvent> = {}): ProgressEvent => ({ id, kind, missionId: 'c1m1', chapter: 1, weapon: 'gatekeeper', hero: 'garrick', ...extra });

describe('Feats: definitions', () => {
  it('has 40 to 60 feats with unique ids, ascending targets and 1 to 3 tiers', () => {
    expect(FEATS.length).toBeGreaterThanOrEqual(40);
    expect(FEATS.length).toBeLessThanOrEqual(60);
    expect(new Set(FEATS.map((f) => f.id)).size).toBe(FEATS.length);
    for (const f of FEATS) {
      expect(f.targets.length).toBeGreaterThanOrEqual(1);
      expect(f.targets.length).toBeLessThanOrEqual(3);
      for (let i = 1; i < f.targets.length; i++) expect(f.targets[i]).toBeGreaterThan(f.targets[i - 1]);
      expect(f.name.length).toBeLessThanOrEqual(14);
      expect(f.text).toContain('{n}');
    }
  });
  it('names tiers bronze, silver, gold from the top down', () => {
    expect([0, 1, 2].map((i) => tierName(3, i))).toEqual(['bronze', 'silver', 'gold']);
    expect(tierName(1, 0)).toBe('gold');
    expect([0, 1].map((i) => tierName(2, i))).toEqual(['silver', 'gold']);
  });
  it('a fresh save has nothing reached and nothing claimable', () => {
    const s = fresh();
    expect(featClaimableCount(s)).toBe(0);
    expect(featSummary(s).score).toBe(0);
    expect(claimFeats(s).ok).toBe(false);
  });
});

describe('Feats: tiers and claiming', () => {
  it('reaches tiers from save progress and pays each tier exactly once', () => {
    const ids = Array.from({ length: 10 }, (_, i) => `c1m${(i % 8) + 1}`).slice(0, 8).concat(['c2m1', 'c2m2']);
    const s = withProgress(fresh(), ids);
    const v = featView(s, 'missions')!;
    expect(v.value).toBe(10);
    expect(v.reached).toBe(1);
    expect(v.claimable).toBe(1);
    const lv0 = levelStatus(s).xp;
    const c = claimFeats(s, 'missions');
    expect(c.ok).toBe(true);
    expect(c.tiers).toEqual([{ id: 'missions', tier: 0, name: 'bronze', reward: tierReward(getFeat('missions')!, 0) }]);
    expect(c.save.entitlements).toContain(featEntitlement('missions', 0));
    expect(levelStatus(c.save).xp).toBeGreaterThan(lv0);
    // idempotent: a second claim, or claim-all, pays nothing more for this feat
    const again = claimFeats(c.save, 'missions');
    expect(again.ok).toBe(false);
    expect(again.save).toBe(c.save);
    expect(featView(c.save, 'missions')!.claimable).toBe(0);
    expect(badgeTier(c.save, 'missions')).toBe('bronze');
  });
  it('pays several reached tiers lowest first, gold chest where the feat says so', () => {
    const s0 = fresh();
    const all = { ...s0, trophies: Array.from({ length: 10 }, (_, i) => `trophy_c${i + 1}`) } as SaveState;
    const c = claimFeats(all, 'bosses');
    expect(c.tiers.map((t) => t.name)).toEqual(['bronze', 'silver', 'gold']);
    expect(c.chests).toEqual(['chest_feat_bosses_3']);
    expect(c.save.chests.some((x) => x.id === 'chest_feat_bosses_3')).toBe(true);
    expect(c.tokens).toBe(tierReward(getFeat('bosses')!, 1).tokens);
    expect(featSummary(c.save).score).toBeGreaterThanOrEqual(TIER_SCORE.bronze + TIER_SCORE.silver + TIER_SCORE.gold);
    expect(claimFeats(c.save, 'bosses').ok).toBe(false);
  });
  it('claim all through the Rewards hub includes feats once and survives a save round trip', () => {
    // loaded once first: normalizeSave reconciles heroes from progress (c1m8 cleared -> Bast), which can reach a hero feat tier
    const s = parseSave(serializeSave(withProgress(fresh(), ['c1m1', 'c1m2', 'c1m3', 'c1m4', 'c1m5', 'c1m6', 'c1m7', 'c1m8', 'c2m1', 'c2m2'])))!.save;
    expect(claimables(s, T0).some((i) => i.id === 'feats')).toBe(true);
    const r = claimEverything(s, T0);
    expect(r.claimed.some((i) => i.id === 'feats')).toBe(true);
    expect(featClaimableCount(r.save)).toBe(0);
    const back = parseSave(serializeSave(r.save))!.save;
    expect(featClaimableCount(back)).toBe(0);
    expect(featSummary(back).score).toBe(featSummary(r.save).score);
    expect(claimables(back, T0).some((i) => i.id === 'feats')).toBe(false);
  });
  it('"Decorated" counts badges unlocked by claims, and is paid in the same claim-all', () => {
    let s = fresh();
    s = { ...s, trophies: ['trophy_c1', 'trophy_c2'], crests: ['crest_bell'], unlockedHeroes: ['garrick', 'bast'] } as SaveState;
    s = withProgress(s, ['c1m1', 'c1m2', 'c1m3', 'c1m4', 'c1m5', 'c1m6', 'c1m7', 'c1m8', 'c2m1', 'c2m2']);
    const c = claimFeats(s);
    const badges = featSummary(c.save).badges;
    expect(badges).toBeGreaterThanOrEqual(5);
    expect(featView(c.save, 'feat_badges')!.claimed).toBe(1);
    expect(featClaimableCount(c.save)).toBe(0);
  });
});

describe('Feats: counters, hooks and idempotency', () => {
  it('a won mission counts once (claimedTx guard), flawless and close calls included', () => {
    const s = fresh();
    const t = allocateTx(s);
    const res = { txId: t.txId, hpFraction: 0.1, stats: { ...STATS, damageTaken: 0 }, nowMs: T0 };
    const a = completeMission(t.save, 'c1m1', res);
    const b = completeMission(a.save, 'c1m1', res);
    expect(featStatsOf(b.save).wins).toBe(1);
    expect(featStatsOf(b.save).fl).toBe(1);
    expect(featStatsOf(b.save).cc).toBe(1);
    const c = win(b.save, 'c1m2', STATS, 0.15);
    expect(featStatsOf(c.save).cc).toBe(2);
    expect(featStatsOf(c.save).fl).toBe(1);
    expect(featStatsOf(c.save).qw).toBe(0);
    const d = win(c.save, 'c1m3', { ...STATS, turns: 5 });
    expect(featStatsOf(d.save).qw).toBe(1);
    expect(featStatsOf(c.save).wins).toBe(2);
  });
  it('combat progress events count once per id (contracts de-duplication)', () => {
    let s = win(fresh(), 'c1m1').save;
    const evs = [ev('tx9:0:1', 'strike', { grade: 'perfect' }), ev('tx9:0:2', 'guard', { grade: 'perfect' }), ev('tx9:0:3', 'armor_break'), ev('tx9:0:4', 'multi_clear', { value: 3 }), ev('tx9:0:5', 'ability_used')];
    const base = featStatsOf(s);
    s = recordProgressEvents(s, evs);
    s = recordProgressEvents(s, evs);
    const st = featStatsOf(s);
    expect(st.ps - base.ps).toBe(1);
    expect(st.pg - base.pg).toBe(1);
    expect(st.ar - base.ar).toBe(1);
    expect(st.mc - base.mc).toBe(1);
    expect(st.tc - base.tc).toBe(1);
    expect(st.ab - base.ab).toBe(1);
    expect(noteFeatProgress(s, [{ kind: 'strike', grade: 'good' }])).toBe(s);
  });
  it('the Today bonus counts on the flip to claimed only', () => {
    const s = win(fresh(), 'c1m1').save;
    const a = markDaily3Claimed(s, T0);
    const b = markDaily3Claimed(a, T0);
    expect(featStatsOf(a).td).toBe(featStatsOf(s).td + 1);
    expect(featStatsOf(b).td).toBe(featStatsOf(a).td);
    expect(claimDailyBonus(b, T0).ok).toBe(false);
  });
});

describe('Feats: event interface (climb run end)', () => {
  it('counts a run once per id, keeps bests, and ignores events without an id', () => {
    let s = fresh();
    s = featEvent(s, { kind: 'runEnd', id: 'run1', floor: 6, score: 900, heat: 2, won: false });
    s = featEvent(s, { kind: 'runEnd', id: 'run1', floor: 6, score: 900, heat: 2, won: false });
    s = featEvent(s, { kind: 'runEnd', id: 'run2', floor: 4, score: 1200, heat: 1, won: true });
    const st = featStatsOf(s);
    expect(st.runs).toBe(2);
    expect(st.floor).toBe(6);
    expect(st.score).toBe(1200);
    expect(st.rw).toBe(1);
    expect(st.heat).toBe(1);
    expect(featEvent(s, { kind: 'runEnd', id: '', floor: 99, score: 1, heat: 1, won: true })).toBe(s);
    for (let i = 0; i < 40; i++) s = featEvent(s, { kind: 'runEnd', id: `r${i}`, floor: 1, score: 1, heat: 0, won: false });
    expect(featStatsOf(s).rid.length).toBeLessThanOrEqual(16);
    expect(featStatsOf(s).runs).toBe(42);
  });
  it('climb feats read the counters (hidden from the list until the mode ships)', () => {
    const s = featEvent(fresh(), { kind: 'runEnd', id: 'a', floor: 10, score: 1, heat: 3, won: true });
    const f = FEATS.find((x) => x.id === 'climb_floor')!;
    expect(f.read({ save: s, stats: featStatsOf(s), get: (_k, g) => g() })).toBe(10);
    // the Belfry group shows once the save has a run on record
    expect(activeFeats(fresh()).some((x) => x.group === 'climb')).toBe(false);
    expect(activeFeats(s).some((x) => x.group === 'climb')).toBe(true);
    expect(featView(s, 'climb_toll')!.value).toBe(3);
  });
});

describe('Feats: backfill and the welcome moment', () => {
  it('a returning save reads its progress at once and can claim, without announcing a flood', () => {
    let s = fresh();
    s = withProgress(s, MISSIONS_CH1_2(), 3);
    s = { ...s, trophies: ['trophy_c1', 'trophy_c2'], heroWins: { garrick: 40 }, best: { bestStreak: 6, bestDamage: 90, perfectsTotal: 60, fightsWon: 38, comboRecord: {} }, chestsOpened: 20 } as SaveState;
    const b = backfillFeatStats(s);
    expect(b.wins).toBe(40);
    expect(b.ps).toBe(60);
    expect(b.pg).toBeLessThanOrEqual(b.ps);
    expect(featView(s, 'wins')!.reached).toBe(1);
    expect(featView(s, 'perfect_strikes')!.reached).toBe(1);
    expect(featView(s, 'chests')!.reached).toBe(1);
    expect(featClaimableCount(s)).toBeGreaterThan(5);
    // nothing announced before Feats has been looked at; marking seen silences what is already reached
    expect(featsFirstLook(s)).toBe(true);
    expect(unseenTiers(s)).toEqual([]);
    const seen = markSeen(s);
    expect(featsFirstLook(seen)).toBe(false);
    expect(unseenTiers(seen)).toEqual([]);
    // a new tier after that is announced once
    const more = { ...seen, chestsOpened: 80 } as SaveState;
    expect(unseenTiers(more).map((n) => `${n.id}.${n.name}`)).toEqual(['chests.silver']);
    expect(unseenTiers(markSeen(more))).toEqual([]);
  });
  it('the first write freezes the estimate and then only counts real events', () => {
    let s = { ...fresh(), heroWins: { garrick: 10 } } as SaveState;
    s = withProgress(s, ['c1m1']);
    const w = win(s, 'c1m2');
    expect(featStatsOf(w.save).wins).toBe(11);
    expect(featStatsOf(w.save).ar).toBe(10);
  });
});

describe('Feats: badges, pins and goals', () => {
  it('pins up to three unlocked badges; locked ones cannot be pinned', () => {
    let s = { ...fresh(), trophies: ['trophy_c1', 'trophy_c2'], crests: ['crest_bell'], unlockedHeroes: ['garrick', 'bast'] } as SaveState;
    s = withProgress(s, MISSIONS_CH1_2());
    expect(togglePin(s, 'bosses')).toBe(s);
    s = claimFeats(s).save;
    const unlocked = featViews(s).filter((v) => v.claimed > 0).map((v) => v.def.id);
    expect(unlocked.length).toBeGreaterThanOrEqual(4);
    for (const id of unlocked.slice(0, 4)) s = togglePin(s, id);
    expect(pinnedBadges(s)).toEqual(unlocked.slice(1, 4));
    expect(pinnedBadges(s).length).toBe(MAX_PINS);
    s = togglePin(s, unlocked[2]);
    expect(pinnedBadges(s)).toEqual([unlocked[1], unlocked[3]]);
  });
  it('feeds the goal director: almost-there and claim goals', () => {
    let s = withProgress(fresh(), ['c1m1', 'c1m2', 'c1m3', 'c1m4', 'c1m5', 'c1m6', 'c1m7', 'c1m8']);
    expect(almostFeat(s)?.def.id).toBe('missions');
    expect(nextGoals(s, T0).some((g) => g.id === 'feat.missions.1' && g.cta.route === 'feats')).toBe(true);
    s = withProgress(s, ['c2m1', 'c2m2']);
    expect(nextGoals(s, T0).some((g) => g.id === 'claim.feats')).toBe(true);
  });
});

function MISSIONS_CH1_2(): string[] {
  const out: string[] = [];
  for (let c = 1; c <= 2; c++) for (let m = 1; m <= 8; m++) out.push(`c${c}m${m}`);
  return out;
}
