import { describe, expect, it } from 'vitest';
import { createNewSave, parseSave, serializeSave, validateSave } from '../src/core/save';
import { completeMission } from '../src/core/progression';
import { openChest, awardItem } from '../src/core/chest';
import {
  applyWinMastery, claimHeroReward, claimWeaponReward, claimableCount, grantWeaponXp, heroMasteryStatus, heroRankForWins,
  masteryStatus, perksForRank, rankForXp, titleForRank, trimForRank, weaponXp, winXpLines, winsToRank, winsToNextRank, masteryTiers, masteryXpGuide, titleRank, nextTitleRank,
} from '../src/core/mastery';
import { MASTERY_RANK_XP, MASTERY_THRESHOLDS } from '../src/core/balance';
import { masteryLevel } from '../src/core/chest';

const base = () => createNewSave(1000, 1);
const W = 'gatekeeper';

describe('rank ladder', () => {
  it('maps legacy M1-M3 onto ranks 2-4 with no loss', () => {
    for (let i = 0; i < 3; i++) {
      expect(rankForXp(MASTERY_THRESHOLDS[i])).toBe(i + 2);
      expect(rankForXp(MASTERY_THRESHOLDS[i] - 1)).toBe(i + 1);
    }
    for (const pts of [0, 4, 5, 14, 15, 29, 30]) expect(rankForXp(pts)).toBe(masteryLevel(pts) + 1);
  });
  it('has 10 ascending ranks and caps at Legend', () => {
    expect(MASTERY_RANK_XP).toHaveLength(10);
    expect(rankForXp(10_000)).toBe(10);
    expect(masteryStatus(base(), W).name).toBe('Novice');
    const s = { ...base(), mastery: { [W]: 30 }, masteryExtra: { [W]: 270 } };
    const st = masteryStatus(s, W);
    expect(st.rank).toBe(10); expect(st.maxed).toBe(true); expect(st.next).toBeNull(); expect(st.trim).toBe('aurora');
  });
  it('earns trims, titles and small perks by rank', () => {
    expect(trimForRank(2)).toBeNull(); expect(trimForRank(3)).toBe('bronze'); expect(trimForRank(5)).toBe('steel'); expect(trimForRank(7)).toBe('ember'); expect(trimForRank(10)).toBe('aurora');
    expect(titleForRank('Ruin', 6)).toBe('Ruin Master'); expect(titleForRank('Ruin', 5)).toBeNull();
    // the title is named after the rank that granted it: rank 7 still holds rank 6's title, and says so
    expect(titleForRank('Ruin', 7)).toBe('Ruin Master'); expect(titleRank(7)).toBe(6); expect(nextTitleRank(7)).toBe(9); expect(nextTitleRank(10)).toBeNull();
    expect(perksForRank(5)).toEqual({ guard: 0, units: 0 });
    expect(perksForRank(6)).toEqual({ guard: 1, units: 0 });
    expect(perksForRank(8)).toEqual({ guard: 1, units: 1 });
  });
});

describe('xp', () => {
  it('fills legacy points to 30 then masteryExtra, capped at 300', () => {
    let s = base();
    s = grantWeaponXp(s, W, 28).save;
    expect(s.mastery[W]).toBe(28);
    const g = grantWeaponXp(s, W, 10);
    expect(g.save.mastery[W]).toBe(30); expect(g.save.masteryExtra?.[W]).toBe(8); expect(weaponXp(g.save, W)).toBe(38);
    expect(weaponXp(grantWeaponXp(g.save, W, 9999).save, W)).toBe(300);
    expect(grantWeaponXp(base(), 'riftbreaker', 5).gained).toBe(0); // not owned
  });
  it('lists bonus lines', () => {
    expect(winXpLines(false, {}, false).map((l) => l.xp)).toEqual([1]);
    expect(winXpLines(true, { perfectStrikes: 2, perfectGuards: 3, maxLinesOnePlacement: 3 }, true).reduce((n, l) => n + l.xp, 0)).toBe(2 + 1 + 1 + 2 + 2);
    expect(winXpLines(false, { maxLinesOnePlacement: 2 }, false).find((l) => l.id === 'lines')?.xp).toBe(1);
  });
  it('first win of the day pays once per UTC day', () => {
    const t = Date.UTC(2026, 11, 13, 10);
    const a = applyWinMastery(base(), W, 'garrick', false, undefined, t);
    expect(a.award?.total).toBe(3);
    const b = applyWinMastery(a.save, W, 'garrick', false, undefined, t + 3600_000);
    expect(b.award?.total).toBe(1);
    const c = applyWinMastery(b.save, W, 'garrick', false, undefined, t + 86_400_000);
    expect(c.award?.total).toBe(3);
    expect(c.save.heroWins?.garrick).toBe(3);
  });
  it('completeMission reports the breakdown and is idempotent per tx', () => {
    const stats = { perfectStrikes: 2, perfectGuards: 0, maxLinesOneTray: 2, maxLinesOnePlacement: 2, damageTaken: 0, turns: 3 };
    const r = completeMission(base(), 'c1m1', { txId: 'tx1', hpFraction: 1, stats, weapon: W, nowMs: Date.UTC(2026, 0, 2) });
    expect(r.summary.mastery?.total).toBe(1 + 1 + 1 + 2);
    expect(r.summary.masteryGain).toBe(5);
    expect(r.summary.masteryLevelUp).toBe(true); // 5 points = rank 2
    const again = completeMission(r.save, 'c1m1', { txId: 'tx1', hpFraction: 1, stats, weapon: W, nowMs: Date.UTC(2026, 0, 2) });
    expect(again.summary.alreadyClaimed).toBe(true);
    expect(again.save).toBe(r.save);
  });
});

describe('rewards', () => {
  const at = (xp: number) => grantWeaponXp(base(), W, xp).save;
  it('claims every ready reward once, never twice', () => {
    const s = at(30); // rank 4: ranks 2,3,4 pay 10+15+20
    expect(masteryStatus(s, W).claimable).toEqual([2, 3, 4]);
    const c = claimWeaponReward(s, W, 1);
    expect(c.ok).toBe(true); expect(c.tokens).toBe(45); expect(c.save.tokens).toBe(45);
    expect(masteryStatus(c.save, W).claimable).toEqual([]);
    const again = claimWeaponReward(c.save, W, 1);
    expect(again.ok).toBe(false); expect(again.save).toBe(c.save);
  });
  it('claims a single rank and rejects locked ranks', () => {
    const s = at(15);
    expect(claimWeaponReward(s, W, 1, 4).ok).toBe(false);
    const c = claimWeaponReward(s, W, 1, 3);
    expect(c.tokens).toBe(15);
    expect(masteryStatus(c.save, W).claimable).toEqual([2]);
  });
  it('grants a normal chest at rank 5 and a guaranteed Epic+ chest at rank 8 without touching pity', () => {
    const s = { ...at(50), pity: 3 };
    const c5 = claimWeaponReward(s, W, 1, 5);
    expect(c5.chests).toHaveLength(1);
    expect(c5.save.chests.find((c) => c.id === c5.chests[0])?.epicPlus).toBeUndefined();
    const s8 = { ...at(170), pity: 3 };
    const c8 = claimWeaponReward(s8, W, 1, 8);
    const chest = c8.save.chests.find((c) => c.id === c8.chests[0])!;
    expect(chest.epicPlus).toBe(true);
    for (let seed = 1; seed < 40; seed++) {
      const o = openChest(c8.save, chest.id, seed);
      expect(['epic', 'legendary']).toContain(o.outcome!.rarity);
      expect(o.save.pity).toBe(3);
    }
  });
  it('counts claimables for the Home pill and pays hero ranks', () => {
    let s = at(5);
    expect(claimableCount(s)).toBe(1);
    s = { ...s, heroWins: { garrick: 4 } };
    expect(heroRankForWins(4)).toBe(2);
    expect(claimableCount(s)).toBe(2);
    const h = claimHeroReward(s, 'garrick', 1);
    expect(h.tokens).toBe(10);
    expect(heroMasteryStatus(h.save, 'garrick').claimable).toEqual([]);
    expect(claimHeroReward(h.save, 'garrick', 1).ok).toBe(false);
  });
});

describe('old saves', () => {
  it('a legacy save keeps its points as ranks and back-pays ranks it already reached', () => {
    const legacy = { ...base(), mastery: { [W]: 17 } } as Record<string, unknown>;
    const parsed = parseSave(JSON.stringify(legacy))!;
    expect(validateSave(parsed.save)).toEqual([]);
    const st = masteryStatus(parsed.save, W);
    expect(st.rank).toBe(3); expect(st.xp).toBe(17); expect(st.claimable).toEqual([2, 3]);
    const round = parseSave(serializeSave(claimWeaponReward(parsed.save, W, 1).save))!;
    expect(masteryStatus(round.save, W).claimable).toEqual([]);
    expect(round.save.masteryClaims?.[W]).toBe(6);
  });
  it('mastered duplicates feed the rank ladder as well as tokens', () => {
    const s = { ...base(), mastery: { [W]: 30 } };
    const a = awardItem(s, W);
    expect(a.tokenGain).toBe(2);
    expect(a.save.masteryExtra?.[W]).toBe(1);
  });
});

describe('progression helpers', () => {
  it('estimates wins to the next rank and lists tiers and sources', () => {
    expect(winsToRank(0, 2)).toBeGreaterThan(0);
    expect(winsToRank(MASTERY_RANK_XP[3], 3)).toBe(0);
    expect(winsToRank(0, 10)).toBeGreaterThan(winsToRank(0, 5));
    expect(winsToNextRank(masteryStatus(base(), W))).toBeGreaterThan(0);
    const tiers = masteryTiers();
    // one ladder with the league: Iron, Bronze, Steel, Ember, Aurora (no yellow Gold)
    expect(tiers.map((t) => t.tier)).toEqual(['iron', 'bronze', 'steel', 'ember', 'aurora']);
    expect(tiers[0].from).toBe(1);
    expect(tiers[tiers.length - 1].to).toBe(10);
    expect(masteryXpGuide().length).toBeGreaterThan(2);
  });
});
