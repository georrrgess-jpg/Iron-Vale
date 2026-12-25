import { describe, expect, it } from 'vitest';
import { createNewSave } from '../src/core/save';
import { MISSIONS } from '../src/core/content/campaign';
import { UNLOCKS, unlockRoad, nextUnlock, unlockOpen, freshUnlocks, markUnlocksSeen, settleOldSave, missionsLeft, firstWinReady } from '../src/core/unlocks';
import { climbUnlocked } from '../src/core/run';
import { leagueUnlocked } from '../src/core/league';
import { awardWinXp } from '../src/core/xp';
import type { SaveState } from '../src/core/types';

const at = (n: number): SaveState => {
  const s = createNewSave(1, 7);
  return { ...s, progress: Object.fromEntries(MISSIONS.slice(0, n).map((m) => [m.id, { cleared: true, stars: 1 }])) } as SaveState;
};

describe('unlock road', () => {
  it('starts closed and points at the first mission', () => {
    const s = at(0);
    expect(unlockRoad(s).every((u) => !u.open)).toBe(true);
    expect(nextUnlock(s)).toMatchObject({ id: 'armory', left: 1, when: 'Win 1-1' });
  });
  it('opens one menu per mission for the first three missions', () => {
    for (let n = 1; n <= 3; n++) {
      expect(unlockRoad(at(n)).filter((u) => u.open).length).toBe(n);
    }
  });
  it('agrees with the modes own locks for every step of the campaign', () => {
    for (let n = 0; n <= MISSIONS.length; n++) {
      const s = at(n);
      expect(unlockOpen(s, 'belfry')).toBe(climbUnlocked(s));
      expect(unlockOpen(s, 'league')).toBe(leagueUnlocked(s));
    }
  });
  it('is ordered, unique, and always has a next step until everything is open', () => {
    expect(new Set(UNLOCKS.map((u) => u.id)).size).toBe(UNLOCKS.length);
    let last = 0;
    for (const u of UNLOCKS) { const l = missionsLeft(at(0), u.mission); expect(l).toBeGreaterThanOrEqual(last); last = l; }
    expect(nextUnlock(at(MISSIONS.length))).toBeNull();
  });
  it('shows each menu ceremony once', () => {
    let s = at(2);
    expect(freshUnlocks(s).map((u) => u.id)).toEqual(['armory', 'journal']);
    s = markUnlocksSeen(s, ['armory']);
    expect(freshUnlocks(s).map((u) => u.id)).toEqual(['journal']);
    expect(markUnlocksSeen(s, ['armory'])).toBe(s);
  });
  it('settles an old, advanced save silently and leaves a new player alone', () => {
    expect(freshUnlocks(settleOldSave(at(20)))).toEqual([]);
    const young = at(2);
    expect(settleOldSave(young)).toBe(young);
  });
  it('knows whether the first win of the day is still open', () => {
    const now = Date.UTC(2026, 5, 10, 12);
    const s = at(3);
    expect(firstWinReady(s, now)).toBe(true);
    const won = awardWinXp(s, { chapter: 1, boss: false, firstClear: false, newStars: 0, nowMs: now }).save;
    expect(firstWinReady(won, now)).toBe(false);
    expect(firstWinReady(won, now + 86_400_000 * 1.5)).toBe(true);
  });
});
