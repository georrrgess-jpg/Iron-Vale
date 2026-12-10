import { afterEach, describe, expect, it } from 'vitest';
import {
  EMPTY_BEST, bestStats, claimDaily, claimFreeChest, claimMilestone, dailyStatus, freeChestStatus, localDayKey, milestoneForTotals,
  msUntilLocalMidnight, nextUnlockHint, pendingMilestones, recordBest, FREE_CHEST_INTERVAL_MS, DAILY_REWARDS,
} from '../src/core/daily';
import { createNewSave, loadSave, migrate, normalizeSave, serializeSave, validateSave, writeSave, type StorageAdapter } from '../src/core/save';
import { acknowledgeReveal, openChest } from '../src/core/chest';
import { RECORD_MILESTONES } from '../src/core/balance';
import { pursuitInfo } from '../src/core/progression';
import type { SaveState } from '../src/core/types';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const origTZ = process.env.TZ;
afterEach(() => {
  if (origTZ === undefined) delete process.env.TZ;
  else process.env.TZ = origTZ;
});
const tz = (zone: string) => { process.env.TZ = zone; };
const at = (y: number, m: number, d: number, h = 12, min = 0) => new Date(y, m - 1, d, h, min).getTime();
const mem = (): StorageAdapter & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return { data, get: (k) => data.get(k) ?? null, set: (k, v) => void data.set(k, v) };
};
const fresh = (): SaveState => createNewSave(0, 12345);
/** A player who already opened the scripted tutorial chest (the free chest is locked before that). */
const played = (): SaveState => ({ ...createNewSave(0, 12345), progress: { c1m1: { cleared: true, stars: 1 } } });

describe('daily streak', () => {
  it('a fresh save can claim day 1 with seven published rewards (day 7 is the Victory Chest)', () => {
    tz('UTC');
    const st = dailyStatus(fresh(), at(2026, 6, 1));
    expect(st.canClaim).toBe(true);
    expect(st.day).toBe(1);
    expect(st.streak).toBe(0);
    expect(st.msUntilNext).toBe(0);
    expect(st.shieldAvailable).toBe(false);
    expect(st.rewards).toHaveLength(7);
    expect(st.rewards[6]).toMatchObject({ kind: 'chest', label: 'Victory Chest' });
    expect(st.rewards.filter((r) => r.kind === 'tokens').map((r) => r.amount)).toEqual([5, 8, 15]); // escalating
    expect(st.rewards).toEqual(DAILY_REWARDS);
  });

  it('claiming pays day 1, then a second claim the same day is a no-op', () => {
    tz('UTC');
    const s0 = fresh();
    const snapshot = JSON.stringify(s0);
    const a = claimDaily(s0, at(2026, 6, 1, 9));
    expect(JSON.stringify(s0)).toBe(snapshot); // input not mutated
    expect(a.claimed).toBe(true);
    expect(a.reward).toMatchObject({ kind: 'tokens', amount: 5 });
    expect(a.save.tokens).toBe(5);
    const b = claimDaily(a.save, at(2026, 6, 1, 23, 59));
    expect(b.claimed).toBe(false);
    expect(b.save).toBe(a.save);
    expect(b.save.tokens).toBe(5);
    const st = dailyStatus(a.save, at(2026, 6, 1, 18));
    expect(st.canClaim).toBe(false);
    expect(st.streak).toBe(1);
    expect(st.day).toBe(2); // tomorrow's day
    expect(st.msUntilNext).toBe(6 * HOUR);
  });

  it('seven consecutive days pay the cycle in order, then day 8 restarts the cycle and the streak keeps counting', () => {
    tz('UTC');
    let s = fresh();
    const kinds: string[] = [];
    for (let i = 0; i < 7; i++) {
      const r = claimDaily(s, at(2026, 6, 1 + i, 8));
      s = r.save;
      kinds.push(r.reward.kind);
    }
    expect(kinds).toEqual(['tokens', 'tokens', 'mastery', 'shield', 'tokens', 'mastery', 'chest']);
    expect(s.chests.some((c) => c.source === 'daily')).toBe(true);
    expect(dailyStatus(s, at(2026, 6, 8, 8)).day).toBe(1);
    const d8 = claimDaily(s, at(2026, 6, 8, 8));
    expect(d8.reward).toMatchObject({ kind: 'tokens', amount: 5 });
    expect(dailyStatus(d8.save, at(2026, 6, 8, 9))).toMatchObject({ streak: 8, bestStreak: 8, day: 2 });
  });

  it('the day-7 chest is a real Victory Chest that opens', () => {
    tz('UTC');
    let s = fresh();
    for (let i = 0; i < 7; i++) s = claimDaily(s, at(2026, 6, 1 + i, 8)).save;
    const chest = s.chests.find((c) => c.source === 'daily')!;
    expect(chest.pool.length).toBeGreaterThan(0);
    const o = openChest(s, chest.id);
    expect(o.outcome).not.toBeNull();
    expect(acknowledgeReveal(o.save).chests.find((c) => c.id === chest.id)).toBeUndefined();
  });

  it('missing a day without a shield restarts at day 1 but keeps the best streak', () => {
    tz('UTC');
    let s = fresh();
    for (let i = 0; i < 3; i++) s = claimDaily(s, at(2026, 6, 1 + i)).save; // days 1-3, no shield yet
    const st = dailyStatus(s, at(2026, 6, 5)); // skipped June 4
    expect(st.canClaim).toBe(true);
    expect(st.streak).toBe(0);
    expect(st.day).toBe(1);
    expect(st.willUseShield).toBe(false);
    const r = claimDaily(s, at(2026, 6, 5));
    expect(r.reward).toMatchObject({ kind: 'tokens', amount: 5 });
    expect(dailyStatus(r.save, at(2026, 6, 5, 20))).toMatchObject({ streak: 1, bestStreak: 3 });
  });

  it('the Streak Shield (day 4) saves exactly one missed day, then is spent', () => {
    tz('UTC');
    let s = fresh();
    for (let i = 0; i < 4; i++) s = claimDaily(s, at(2026, 6, 1 + i)).save; // day 4 pays the shield
    expect(dailyStatus(s, at(2026, 6, 4, 20)).shieldAvailable).toBe(true);
    const missed = dailyStatus(s, at(2026, 6, 6)); // skipped June 5
    expect(missed).toMatchObject({ canClaim: true, streak: 4, day: 5, willUseShield: true });
    const r = claimDaily(s, at(2026, 6, 6));
    expect(r.reward).toMatchObject({ kind: 'tokens', amount: 15 }); // day 5
    const after = dailyStatus(r.save, at(2026, 6, 6, 10));
    expect(after).toMatchObject({ streak: 5, shieldAvailable: false });
    // a second miss with no shield restarts
    expect(dailyStatus(after.canClaim ? r.save : r.save, at(2026, 6, 8))).toMatchObject({ streak: 0, day: 1 });
  });

  it('missing two days restarts even with a shield, and the shield is kept for later', () => {
    tz('UTC');
    let s = fresh();
    for (let i = 0; i < 4; i++) s = claimDaily(s, at(2026, 6, 1 + i)).save;
    const st = dailyStatus(s, at(2026, 6, 7)); // skipped June 5 and 6
    expect(st).toMatchObject({ canClaim: true, streak: 0, day: 1, shieldAvailable: true, willUseShield: false });
    const r = claimDaily(s, at(2026, 6, 7));
    expect(dailyStatus(r.save, at(2026, 6, 7, 10))).toMatchObject({ streak: 1, shieldAvailable: true });
  });

  it('a second shield reward while holding one pays tokens instead (max one stored)', () => {
    tz('UTC');
    let s = fresh();
    for (let i = 0; i < 4; i++) s = claimDaily(s, at(2026, 6, 1 + i)).save; // shield held
    for (let i = 4; i < 10; i++) s = claimDaily(s, at(2026, 6, 1 + i)).save; // days 5-7 and 1-3 of cycle two
    const t0 = s.tokens;
    const r = claimDaily(s, at(2026, 6, 11)); // streak day 11 -> cycle day 4 again
    expect(r.reward).toMatchObject({ kind: 'tokens', amount: 10 });
    expect(r.save.tokens).toBe(t0 + 10);
  });

  it('a claim that uses the shield on a shield day grants a new one', () => {
    tz('UTC');
    let s = fresh();
    for (let i = 0; i < 3; i++) s = claimDaily(s, at(2026, 6, 1 + i)).save;
    // fabricate: shield held, then miss June 4, claim June 5 would be cycle day 4 (streak 3 -> 4) paying the shield
    s = { ...s, daily: { ...(s as any).daily, shield: 1 } } as SaveState;
    const r = claimDaily(s, at(2026, 6, 5));
    expect(r.reward.kind).toBe('shield');
    expect(dailyStatus(r.save, at(2026, 6, 5, 9)).shieldAvailable).toBe(true);
  });

  it('mastery days raise the equipped weapon; a mastered weapon converts to tokens', () => {
    tz('UTC');
    let s = fresh();
    s = claimDaily(s, at(2026, 6, 1)).save;
    s = claimDaily(s, at(2026, 6, 2)).save;
    const m0 = s.mastery[s.loadout.weapon] ?? 0;
    const r = claimDaily(s, at(2026, 6, 3));
    expect(r.reward.kind).toBe('mastery');
    expect(r.save.mastery[s.loadout.weapon]).toBe(m0 + 2);
    const maxed = { ...s, mastery: { ...s.mastery, [s.loadout.weapon]: 30 } };
    const r2 = claimDaily(maxed, at(2026, 6, 3));
    expect(r2.reward.kind).toBe('tokens');
    expect(r2.save.tokens).toBe(maxed.tokens + 4);
    expect(r2.save.mastery[s.loadout.weapon]).toBe(30);
  });

  describe('timezones and clocks', () => {
    it('DST spring-forward and fall-back never lose or double a day (New York, claiming at varied hours)', () => {
      tz('America/New_York');
      expect(new Date(2026, 0, 1).getTimezoneOffset()).not.toBe(new Date(2026, 6, 1).getTimezoneOffset());
      for (const [y, m, d0] of [[2026, 3, 4], [2026, 10, 29]] as const) {
        let s = fresh();
        const hours = [0, 23, 1, 22, 2, 12, 23, 0, 3, 21];
        hours.forEach((h, i) => {
          const now = at(y, m, d0 + i, h, h === 0 ? 5 : 30);
          const st = dailyStatus(s, now);
          expect(st.canClaim).toBe(true);
          s = claimDaily(s, now).save;
          expect(dailyStatus(s, now).streak).toBe(i + 1);
          expect(claimDaily(s, now + 10 * 60_000).claimed).toBe(false);
        });
      }
    });

    it('day keys step by exactly one across a 23-hour and a 25-hour local day', () => {
      tz('America/New_York');
      expect(localDayKey(at(2026, 3, 9, 0, 1)) - localDayKey(at(2026, 3, 8, 0, 1))).toBe(1); // spring forward
      expect(localDayKey(at(2026, 11, 2, 0, 1)) - localDayKey(at(2026, 11, 1, 0, 1))).toBe(1); // fall back
      expect(localDayKey(at(2026, 11, 1, 23, 59)) - localDayKey(at(2026, 11, 1, 0, 0))).toBe(0);
    });

    it('msUntilNext respects the short and long DST days', () => {
      tz('America/New_York');
      // 2026-03-08 has 23 hours: from 00:30 EST the next local midnight is 22.5 h away
      expect(msUntilLocalMidnight(at(2026, 3, 8, 0, 30))).toBe(22.5 * HOUR);
      // 2026-11-01 has 25 hours: from 00:30 EDT it is 24.5 h away
      expect(msUntilLocalMidnight(at(2026, 11, 1, 0, 30))).toBe(24.5 * HOUR);
    });

    it('half-hour and far-east zones use their own local midnight', () => {
      for (const zone of ['Asia/Kolkata', 'Pacific/Auckland', 'Pacific/Kiritimati', 'America/Los_Angeles']) {
        tz(zone);
        let s = fresh();
        const t0 = at(2026, 6, 10, 23, 50);
        s = claimDaily(s, t0).save;
        expect(dailyStatus(s, t0 + 5 * 60_000).canClaim).toBe(false); // 23:55 same local day
        expect(dailyStatus(s, t0 + 15 * 60_000).canClaim).toBe(true); // 00:05 next local day
        expect(dailyStatus(s, t0 + 15 * 60_000).streak).toBe(1);
        expect(dailyStatus(s, t0 - 20 * HOUR).canClaim).toBe(false);
        const t1 = at(2026, 6, 11, 0, 5);
        s = claimDaily(s, t1).save;
        expect(dailyStatus(s, t1).streak).toBe(2);
      }
    });

    it('travelling west (local day goes back by one) neither claims twice nor breaks the streak', () => {
      tz('Pacific/Auckland');
      let s = fresh();
      const t0 = at(2026, 6, 10, 9); // Auckland morning
      s = claimDaily(s, t0).save;
      tz('America/Los_Angeles'); // same instant is still June 9 evening there
      expect(new Date(t0).getDate()).toBe(9);
      expect(dailyStatus(s, t0)).toMatchObject({ canClaim: false, streak: 1 });
      // next calendar day in LA: gap becomes 0 (June 10) -> still claimed; June 11 -> continues
      expect(dailyStatus(s, at(2026, 6, 10, 12)).canClaim).toBe(false);
      const t1 = at(2026, 6, 11, 12);
      expect(dailyStatus(s, t1)).toMatchObject({ canClaim: true, streak: 1 });
      expect(claimDaily(s, t1).save.tokens).toBe(s.tokens + 8);
    });

    it('travelling east can skip a local day: the shield covers it, otherwise it restarts', () => {
      tz('America/Los_Angeles');
      let s = fresh();
      for (let i = 0; i < 4; i++) s = claimDaily(s, at(2026, 6, 1 + i, 20)).save; // shield held
      tz('Pacific/Auckland');
      const now = at(2026, 6, 6, 10);
      expect(dailyStatus(s, now).willUseShield).toBe(true);
    });

    it('a clock moved back never pays again; a clock once moved far forward stays claimed until real time catches up', () => {
      tz('UTC');
      let s = fresh();
      s = claimDaily(s, at(2026, 6, 10)).save;
      s = claimDaily(s, at(2026, 6, 11)).save;
      expect(dailyStatus(s, at(2026, 6, 10, 20))).toMatchObject({ canClaim: false, streak: 2 }); // back 1 day
      expect(dailyStatus(s, at(2026, 6, 9, 20))).toMatchObject({ canClaim: false, streak: 2 }); // back 2 days
      expect(dailyStatus(s, at(2026, 6, 1))).toMatchObject({ canClaim: false, streak: 2 }); // back 10 days (G-01)
      const ahead = claimDaily(s, at(2027, 6, 10)); // clock a year ahead: a reset claim, but only once
      expect(ahead.claimed).toBe(true);
      expect(claimDaily(ahead.save, at(2026, 6, 12)).claimed).toBe(false);
      expect(dailyStatus(ahead.save, at(2026, 6, 12)).canClaim).toBe(false);
      expect(dailyStatus(ahead.save, at(2027, 6, 11)).canClaim).toBe(true); // real time catches up
    });

    it('G-01: toggling the clock forward and back 20 times pays exactly one daily gift', () => {
      tz('UTC');
      const T0 = at(2026, 12, 10);
      let s = fresh();
      let claims = 0;
      for (let i = 0; i < 10; i++) {
        const a = claimDaily(s, T0 + 3 * DAY); if (a.claimed) { s = a.save; claims++; }
        const b = claimDaily(s, T0); if (b.claimed) { s = b.save; claims++; }
      }
      expect(claims).toBe(1);
      expect(s.tokens).toBe(5);
      expect(dailyStatus(s, T0)).toMatchObject({ canClaim: false, streak: 1 });
      // after claiming, setting the clock back 3 days no longer pays or bumps the streak
      expect(dailyStatus(s, T0 - 3 * DAY)).toMatchObject({ canClaim: false, streak: 1 });
      expect(claimDaily(s, T0 - 3 * DAY).claimed).toBe(false);
    });

    it('normal use still works around the high-water mark: daily, a 40-day absence, and the same-day msUntilNext', () => {
      tz('UTC');
      let s = fresh();
      for (let i = 0; i < 3; i++) s = claimDaily(s, at(2026, 6, 1 + i, 9)).save;
      expect(dailyStatus(s, at(2026, 6, 3, 21))).toMatchObject({ canClaim: false, streak: 3, msUntilNext: 3 * HOUR });
      expect(dailyStatus(s, at(2026, 6, 4, 0, 1))).toMatchObject({ canClaim: true, streak: 3 });
      const back = claimDaily(s, at(2026, 7, 13)); // 40 days away: streak restarts, best kept
      expect(back.claimed).toBe(true);
      expect(dailyStatus(back.save, at(2026, 7, 13)).streak).toBe(1);
      expect(dailyStatus(back.save, at(2026, 7, 13)).bestStreak).toBe(3);
    });

    it('an invalid clock never claims and never throws', () => {
      const st = dailyStatus(fresh(), NaN);
      expect(st.canClaim).toBe(false);
      const r = claimDaily(fresh(), NaN);
      expect(r.claimed).toBe(false);
      expect(r.save.tokens).toBe(0);
      expect(freeChestStatus(played(), NaN).ready).toBe(true); // no timer yet; NaN claim is refused below
      expect(claimFreeChest(played(), NaN).chestId).toMatch(/^chest_free_/); // first chest has no timer to compare
    });
  });
});

describe('free chest', () => {
  it('is ready on a fresh save, then refills over the interval and stores at most one', () => {
    const t0 = 1_800_000_000_000;
    let s = played();
    expect(freeChestStatus(s, t0)).toEqual({ ready: true, msLeft: 0, progress: 1 });
    const c = claimFreeChest(s, t0);
    expect(c.chestId).toMatch(/^chest_free_/);
    s = c.save;
    expect(s.chests.find((x) => x.id === c.chestId)?.source).toBe('free');
    expect(freeChestStatus(s, t0)).toEqual({ ready: false, msLeft: FREE_CHEST_INTERVAL_MS, progress: 0 });
    const half = freeChestStatus(s, t0 + FREE_CHEST_INTERVAL_MS / 2);
    expect(half.ready).toBe(false);
    expect(half.progress).toBeCloseTo(0.5, 5);
    expect(half.msLeft).toBe(FREE_CHEST_INTERVAL_MS / 2);
    // refused early: unchanged save and empty id
    const early = claimFreeChest(s, t0 + FREE_CHEST_INTERVAL_MS - HOUR);
    expect(early.chestId).toBe('');
    expect(early.save).toBe(s);
    // two days later still just one chest to claim
    expect(freeChestStatus(s, t0 + 48 * HOUR)).toEqual({ ready: true, msLeft: 0, progress: 1 });
    const c2 = claimFreeChest(s, t0 + 48 * HOUR);
    expect(c2.chestId).not.toBe(c.chestId);
    expect(c2.save.chests).toHaveLength(2);
    expect(claimFreeChest(c2.save, t0 + 48 * HOUR + 1).chestId).toBe('');
    expect(freeChestStatus(c2.save, t0 + 48 * HOUR + FREE_CHEST_INTERVAL_MS).ready).toBe(true);
  });

  it('a free chest opens like a normal Victory Chest', () => {
    const c = claimFreeChest(played(), 1_800_000_000_000);
    const o = openChest(c.save, c.chestId);
    expect(o.outcome).not.toBeNull();
    expect(o.save.chests.some((x) => x.id === c.chestId)).toBe(false);
  });

  it('clock going backwards never refills the timer, however far it is set back', () => {
    const t0 = 1_800_000_000_000;
    const s = claimFreeChest(played(), t0).save;
    const back = freeChestStatus(s, t0 - 2 * HOUR);
    expect(back.ready).toBe(false);
    expect(back.msLeft).toBe(FREE_CHEST_INTERVAL_MS); // frozen at the high-water mark, not extended
    expect(back.progress).toBe(0);
    expect(freeChestStatus(s, t0 - 3 * DAY).ready).toBe(false);
    expect(freeChestStatus(s, t0 - 400 * DAY).ready).toBe(false);
    expect(freeChestStatus(s, t0 + FREE_CHEST_INTERVAL_MS).ready).toBe(true); // honest time still works
  });

  it('G-01: 12 free-chest claims with a toggling clock and 0 real time give exactly 1 chest', () => {
    const T0 = at(2026, 12, 10);
    let sv = played();
    let chests = 0;
    for (let i = 0; i < 6; i++) {
      const f = claimFreeChest(sv, T0 + 2 * DAY); if (f.chestId) { sv = f.save; chests++; }
      const b = claimFreeChest(sv, T0); if (b.chestId) { sv = b.save; chests++; }
    }
    expect(chests).toBe(1);
    expect(sv.chests).toHaveLength(1);
    // the same holds across a reload: clockHigh is part of the saved state
    const store = mem();
    writeSave(store, sv);
    const loaded = loadSave(store, 0, 1).save;
    expect(claimFreeChest(loaded, T0).chestId).toBe('');
    expect(claimFreeChest(loaded, T0 + 2 * DAY + FREE_CHEST_INTERVAL_MS).chestId).not.toBe('');
  });

  it('forward-only play: a claim every interval always works, a long absence stores one chest', () => {
    let s = played();
    let t = at(2026, 6, 1);
    let n = 0;
    for (let i = 0; i < 10; i++) { const x = claimFreeChest(s, t); if (x.chestId) { s = x.save; n++; } t += FREE_CHEST_INTERVAL_MS; }
    expect(n).toBe(10);
    expect(claimFreeChest(s, t + 90 * DAY).chestId).not.toBe('');
  });

  it('G-13: the free chest is locked until the tutorial chest has been opened', () => {
    const t0 = 1_800_000_000_000;
    const f = freeChestStatus(fresh(), t0);
    expect(f).toMatchObject({ ready: false, msLeft: 0, locked: true });
    expect(claimFreeChest(fresh(), t0).chestId).toBe('');
    // tutorial chest earned but not opened yet: still locked
    const withChest: SaveState = { ...played(), chests: [{ id: 'chest_tut', chapter: 1, pool: ['twin_fangs'], tutorial: 'twin_fangs', source: 'campaign' }] };
    expect(freeChestStatus(withChest, t0)).toMatchObject({ ready: false, locked: true });
    // opened (chest gone, mission cleared): unlocked and no locked flag
    expect(freeChestStatus(played(), t0).locked).toBeUndefined();
    expect(freeChestStatus(played(), t0).ready).toBe(true);
    // an old save that already owns the weapon is unlocked too
    expect(freeChestStatus({ ...fresh(), ownedWeapons: ['gatekeeper', 'twin_fangs'] }, t0).ready).toBe(true);
  });
});

describe('records and milestones', () => {
  const stats = (o: Partial<Parameters<typeof recordBest>[1]> = {}) => ({ hero: 'garrick' as const, streak: 3, damage: 40, perfects: 4, won: true, ...o });

  it('recordBest accumulates totals and tracks per-hero combo records', () => {
    expect(bestStats(fresh())).toEqual({ ...EMPTY_BEST, comboRecord: {} });
    let r = recordBest(fresh(), stats());
    expect(r.newRecords).toEqual([]); // first fight does not shout
    expect(bestStats(r.save)).toMatchObject({ bestStreak: 3, bestDamage: 40, perfectsTotal: 4, fightsWon: 1, comboRecord: { garrick: 3 } });
    r = recordBest(r.save, stats({ hero: 'bast', streak: 2, damage: 90, perfects: 1, won: false }));
    expect(r.newRecords).toEqual(['bestDamage']);
    expect(bestStats(r.save)).toMatchObject({ bestStreak: 3, bestDamage: 90, perfectsTotal: 5, fightsWon: 1, comboRecord: { garrick: 3, bast: 2 } });
    r = recordBest(r.save, stats({ streak: 7 }));
    expect(r.newRecords.sort()).toEqual(['bestStreak', 'comboRecord']);
    expect(bestStats(r.save).comboRecord.garrick).toBe(7);
  });

  it('recordBest ignores junk numbers and never mutates its input', () => {
    const s = fresh();
    const snap = JSON.stringify(s);
    const r = recordBest(s, { hero: 'kite', streak: NaN, damage: -5, perfects: Infinity as number, won: false });
    expect(JSON.stringify(s)).toBe(snap);
    expect(bestStats(r.save)).toMatchObject({ bestStreak: 0, bestDamage: 0, perfectsTotal: 0, fightsWon: 0 });
  });

  it('milestoneForTotals returns the closest unreached milestone, null when done', () => {
    const none = milestoneForTotals({ ...EMPTY_BEST, comboRecord: {} });
    expect(none).not.toBeNull();
    expect(none!.progress).toBe(0);
    const m = milestoneForTotals({ bestStreak: 0, bestDamage: 0, perfectsTotal: 20, fightsWon: 2, comboRecord: {} })!;
    expect(m.id).toBe('perfects_25');
    expect(m.progress).toBeCloseTo(0.8, 5);
    expect(m.reward).toMatchObject({ kind: 'tokens', amount: 10 });
    const all = { bestStreak: 99, bestDamage: 0, perfectsTotal: 9999, fightsWon: 9999, comboRecord: {} };
    expect(milestoneForTotals(all)).toBeNull();
    expect(RECORD_MILESTONES.map((x) => x.id)).toEqual(expect.arrayContaining(['perfects_25', 'perfects_100', 'perfects_250', 'wins_10', 'wins_50', 'wins_100']));
  });

  it('pending milestones can be claimed once each (idempotent) and pay tokens', () => {
    let s = fresh();
    expect(pendingMilestones(s)).toEqual([]);
    s = { ...s, best: { bestStreak: 5, bestDamage: 0, perfectsTotal: 26, fightsWon: 10, comboRecord: {} } } as SaveState;
    const ids = pendingMilestones(s).map((m) => m.id).sort();
    expect(ids).toEqual(['perfects_25', 'streak_5', 'wins_10']);
    const c = claimMilestone(s, 'perfects_25');
    expect(c.ok).toBe(true);
    expect(c.save.tokens).toBe(10);
    expect(pendingMilestones(c.save).map((m) => m.id)).not.toContain('perfects_25');
    const again = claimMilestone(c.save, 'perfects_25');
    expect(again).toMatchObject({ ok: false, error: 'already_claimed' });
    expect(again.save.tokens).toBe(10);
    expect(claimMilestone(s, 'wins_50')).toMatchObject({ ok: false, error: 'not_reached' });
    expect(claimMilestone(s, 'nope')).toMatchObject({ ok: false, error: 'unknown' });
  });

  it('nextUnlockHint gives one in-progress hint with progress below 1', () => {
    const h = nextUnlockHint(fresh());
    expect(h.progress).toBeGreaterThanOrEqual(0);
    expect(h.progress).toBeLessThan(1);
    expect(h.label.length).toBeGreaterThan(0);
    expect(['Armory', 'Campaign', 'Journal']).toContain(h.where);
    // near the price of the suggested goal the hint becomes that goal
    let s = fresh();
    for (const tokens of [5, 15, 19]) {
      s = { ...s, tokens };
      const x = nextUnlockHint(s);
      expect(x.progress).toBeLessThan(1);
    }
    const price = pursuitInfo(fresh()).tokenPrice!;
    const close = nextUnlockHint({ ...fresh(), tokens: price - 6 });
    expect(close.progress).toBeCloseTo((price - 6) / price, 5);
    expect(close.where).toBe('Armory');
    expect(close.detail).toBe('6 tokens to go');
  });
});

describe('old saves and persistence', () => {
  it('a current save without any retention fields loads and every API works', () => {
    tz('UTC');
    const store = mem();
    writeSave(store, fresh());
    const { save, status } = loadSave(store, 0, 1);
    expect(status).toBe('loaded');
    expect((save as any).daily).toBeUndefined();
    expect(validateSave(save)).toEqual([]);
    expect(dailyStatus(save, at(2026, 6, 1)).canClaim).toBe(true);
    expect(freeChestStatus(save, 1_800_000_000_000).locked).toBe(true); // fresh: tutorial chest not opened yet
    expect(freeChestStatus({ ...save, progress: { c1m1: { cleared: true, stars: 1 } } }, 1_800_000_000_000).ready).toBe(true);
    expect(bestStats(save).fightsWon).toBe(0);
    expect(pendingMilestones(save)).toEqual([]);
    expect(nextUnlockHint(save).progress).toBeLessThan(1);
  });

  it('retention fields survive serialize, load and normalizeSave and stay valid', () => {
    tz('UTC');
    let s = claimDaily(fresh(), at(2026, 6, 1)).save;
    s = claimFreeChest(s, 1_800_000_000_000).save;
    s = recordBest(s, { hero: 'garrick', streak: 4, damage: 33, perfects: 9, won: true }).save;
    const store = mem();
    writeSave(store, s);
    const loaded = loadSave(store, 0, 1).save;
    expect(validateSave(loaded)).toEqual([]);
    expect((loaded as any).daily).toEqual((s as any).daily);
    expect((loaded as any).freeChest).toEqual((s as any).freeChest);
    expect(bestStats(loaded)).toEqual(bestStats(s));
    const n = normalizeSave(loaded);
    expect((n as any).daily).toEqual((s as any).daily);
    expect(JSON.parse(serializeSave(n))).toEqual(JSON.parse(serializeSave(loaded)));
    expect(dailyStatus(loaded, at(2026, 6, 1, 20))).toMatchObject({ canClaim: false, streak: 1 });
  });

  it('a v4 save migrates and then supports the daily loop', () => {
    tz('UTC');
    const v5 = JSON.parse(serializeSave(fresh())) as Record<string, any>;
    const v4: Record<string, any> = { ...v5, version: 4 };
    delete v4.crests;
    delete v4.challenges;
    const migrated = migrate(v4);
    expect(validateSave(migrated)).toEqual([]);
    const r = claimDaily(migrated, at(2026, 6, 1));
    expect(r.claimed).toBe(true);
    expect(r.save.tokens).toBe(migrated.tokens + 5);
  });

  it('garbage in the optional fields is ignored rather than crashing', () => {
    tz('UTC');
    const bad = { ...played(), daily: { lastDay: 'x', streak: null }, freeChest: { lastClaimMs: 'soon' }, best: { fightsWon: 'many' } } as unknown as SaveState;
    expect(dailyStatus(bad, at(2026, 6, 1)).canClaim).toBe(true);
    expect(freeChestStatus(bad, 1_800_000_000_000).ready).toBe(true);
    expect(bestStats(bad)).toEqual({ ...EMPTY_BEST, comboRecord: {} });
    expect(claimDaily(bad, at(2026, 6, 1)).claimed).toBe(true);
  });
});
