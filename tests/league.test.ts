import { describe, expect, it } from 'vitest';
import {
  DIV_GLORY, DAILY_SPOILS, FIRST_CROWN, LEAGUE_DAILY_WINS, LEAGUE_RANKED_PER_DAY, bestTitle, claimReward, dailySpoils, LEAGUE_XP, RANK_MAX, TIER_REWARDS, TIERS, activeLeagueFight, challengerEncounter, challengers, claimSeason,
  finishLeagueFight, forfeitLeagueFight, gloryFor, gloryOf, isoWeekEnd, leagueOf, leagueUnlocked, placeOf, rankOf, rankedLeft, rivalName,
  saveLeagueFight, seasonReward, softReset, standings, startLeagueFight, syncLeague, type LeagueSave,
} from '../src/core/league';
import { isoWeek } from '../src/core/run';
import { createNewSave, parseSave, serializeSave } from '../src/core/save';
import { MISSIONS, bossMissionId } from '../src/core/content/campaign';
import { ownedFrames, setProfileFrame, profileFrame } from '../src/core/xp';
import type { CombatState, SaveState } from '../src/core/types';

const T0 = Date.UTC(2026, 11, 15, 12); // Tue 15 Dec 2026
const DAY = 86_400_000;

function unlocked(through = bossMissionId(2)): SaveState {
  const s = createNewSave(0, 7);
  const progress: SaveState['progress'] = {};
  for (const m of MISSIONS) { progress[m.id] = { cleared: true, stars: 1 }; if (m.id === through) break; }
  return { ...s, progress };
}
const withGlory = (s: SaveState, glory: number, extra: Partial<LeagueSave> = {}): SaveState => ({ ...s, league: { ...leagueOf(s), glory, ...extra } });

function fight(s: SaveState, won: boolean, now = T0, slot: 'contender' | 'rival' | 'champion' = 'rival', dmg = 5): SaveState {
  const r = startLeagueFight(s, slot, now);
  expect(r.error).toBeUndefined();
  const f = activeLeagueFight(r.save)!;
  const st: CombatState = JSON.parse(JSON.stringify(f.combat));
  st.phase = won ? 'victory' : 'defeat';
  st.stats.damageTaken = dmg;
  const fin = finishLeagueFight(r.save, st, now);
  expect(fin.error).toBeUndefined();
  return fin.save;
}

describe('ranks', () => {
  it('maps Glory to tiers and divisions', () => {
    expect(rankOf(0).name).toBe('Iron III');
    expect(rankOf(99).name).toBe('Iron III');
    expect(rankOf(100).name).toBe('Iron II');
    expect(rankOf(299).name).toBe('Iron I');
    expect(rankOf(300).name).toBe('Bronze III');
    expect(rankOf(RANK_MAX * DIV_GLORY).name).toBe('Frost Champion I');
    expect(rankOf(99999).index).toBe(RANK_MAX);
    expect(TIERS.map((t) => t.name)).toEqual(['Iron', 'Bronze', 'Steel', 'Sapphire', 'Ember', 'Frost']);
  });
  it('soft reset drops one tier, keeps the division', () => {
    expect(softReset(750)).toBe(400);
    expect(softReset(250)).toBe(0);
    expect(softReset(5000)).toBe(1400);
  });
});

describe('unlock and challengers', () => {
  it('unlocks after the chapter 2 boss', () => {
    expect(leagueUnlocked(unlocked(bossMissionId(1)))).toBe(false);
    expect(leagueUnlocked(unlocked())).toBe(true);
    expect(startLeagueFight(unlocked(bossMissionId(1)), 'rival', T0).error).toBe('locked');
  });
  it('offers three deterministic challengers below, level with and above you', () => {
    const s = withGlory(syncLeague(unlocked(), T0).save, 500);
    const a = challengers(s), b = challengers(s);
    expect(a).toEqual(b);
    expect(a.map((c) => c.slot)).toEqual(['contender', 'rival', 'champion']);
    expect(a[0].glory).toBeLessThan(500);
    expect(a[2].glory).toBeGreaterThan(500);
    for (const c of a) expect(c.name).toMatch(/^\w+ \w+$/);
    expect(rivalName(1)).toEqual(rivalName(1));
  });
  it('builds a renamed, rescaled foe; champions are tougher', () => {
    const s = withGlory(syncLeague(unlocked(), T0).save, 900);
    const [lo, , hi] = challengers(s);
    const el = challengerEncounter(lo).encounter.enemy, eh = challengerEncounter(hi).encounter.enemy;
    expect(el.name).toBe(lo.name);
    expect(eh.name).toBe(hi.name);
    expect(el.maxHp).toBeGreaterThan(40);
    expect(challengerEncounter(hi)).toEqual(challengerEncounter(hi));
  });
});

describe('glory', () => {
  it('pays wins with ranked, upset, streak and flawless bonuses', () => {
    const base = gloryFor({ won: true, ranked: false, mine: 500, theirs: 500, streak: 0 }).total;
    expect(base).toBe(20);
    expect(gloryFor({ won: true, ranked: true, mine: 500, theirs: 500, streak: 0 }).total).toBe(34);
    expect(gloryFor({ won: true, ranked: false, mine: 500, theirs: 620, streak: 0 }).total).toBe(30);
    expect(gloryFor({ won: true, ranked: false, mine: 500, theirs: 500, streak: 9 }).total).toBe(32);
    expect(gloryFor({ won: true, ranked: false, mine: 500, theirs: 500, streak: 0, flawless: true }).total).toBe(24);
    expect(gloryFor({ won: false, ranked: true, mine: 700, theirs: 700, streak: 0 }).total).toBe(-10);
    expect(gloryFor({ won: false, ranked: false, mine: 700, theirs: 700, streak: 0 }).total).toBe(-5);
  });
  it('a ranked win moves Glory, streak and the daily counter', () => {
    let s = syncLeague(unlocked(), T0).save;
    expect(rankedLeft(s, T0)).toBe(LEAGUE_RANKED_PER_DAY);
    s = fight(s, true);
    expect(gloryOf(s)).toBeGreaterThan(30);
    expect(leagueOf(s).streak).toBe(1);
    expect(rankedLeft(s, T0)).toBe(LEAGUE_RANKED_PER_DAY - 1);
    expect(leagueOf(s).last?.ranked).toBe(true);
    expect(s.xp).toBeGreaterThan(unlocked().xp ?? 0);
  });
  it('after three ranked fights the rest are spars; a new UTC day resets', () => {
    let s = syncLeague(unlocked(), T0).save;
    for (let i = 0; i < 3; i++) s = fight(s, true);
    const r = startLeagueFight(s, 'rival', T0);
    expect(activeLeagueFight(r.save)!.ranked).toBe(false);
    expect(rankedLeft(s, T0 + DAY)).toBe(LEAGUE_RANKED_PER_DAY);
  });
  it('never drops below the tier floor; the promotion shield holds a fresh division once', () => {
    let s = withGlory(syncLeague(unlocked(), T0).save, 302, { shield: false });
    s = fight(s, false);
    expect(gloryOf(s)).toBe(300);
    expect(leagueOf(s).last?.floorHeld).toBe(true);
    s = withGlory(s, 403, { shield: true });
    s = fight(s, false);
    expect(gloryOf(s)).toBe(400);
    expect(leagueOf(s).last?.shieldUsed).toBe(true);
    s = fight(s, false);
    expect(gloryOf(s)).toBeLessThan(400);
    expect(leagueOf(s).last?.demoted).toBe(true);
  });
  it('promotion grants a shield, promotion XP, and the first-ever tier reward once', () => {
    let s = withGlory(syncLeague(unlocked(), T0).save, 295);
    const chests0 = s.chests.length;
    s = fight(s, true);
    const res = leagueOf(s).last!;
    expect(res.promoted).toBe(true);
    expect(res.tierUp).toBe(1);
    expect(res.tierReward).toEqual(TIER_REWARDS[1]);
    expect(s.chests.length).toBe(chests0 + 1);
    expect(leagueOf(s).shield).toBe(true);
    // fall back to Iron is impossible (Bronze floor), climb again: no second reward
    s = withGlory(s, 295, { bestTier: 1 });
    s = fight(s, true);
    expect(leagueOf(s).last!.tierUp).toBeNull();
    expect(s.chests.length).toBe(chests0 + 1);
  });
  it('top tiers grant profile frames and the Frost Champion title', () => {
    let s = withGlory(syncLeague(unlocked(), T0).save, 1495, { bestTier: 4 });
    s = fight(s, true);
    expect(leagueOf(s).last!.tierUp).toBe(5);
    expect(leagueOf(s).titles).toContain('Frost Champion');
    expect(ownedFrames(s)).toContain('frame_league_frost');
    s = setProfileFrame(s, 'frame_league_frost');
    expect(profileFrame(s)).toBe('frame_league_frost');
  });
  it('Ember and Frost each pay an Aurora Vault once', () => {
    let s = withGlory(syncLeague(unlocked(), T0).save, 1195, { bestTier: 3 });
    s = fight(s, true);
    expect(leagueOf(s).last!.tierUp).toBe(4);
    expect(s.chests.filter((c) => c.kind === 'vault').length).toBe(1);
    s = withGlory(s, 1495, { bestTier: 4 });
    s = fight(s, true);
    expect(s.chests.filter((c) => c.kind === 'vault').length).toBe(2);
    s = withGlory(s, 1495, { bestTier: 4 });
    s = fight(s, true);
    expect(s.chests.filter((c) => c.kind === 'vault').length).toBe(2);
  });
  it('Daily Spoils: the third win of a day pays one Victory Chest, once', () => {
    let s = syncLeague(unlocked(), T0).save;
    const c0 = s.chests.length;
    for (let i = 0; i < LEAGUE_DAILY_WINS - 1; i++) s = fight(s, true);
    expect(s.chests.length).toBe(c0);
    s = fight(s, false);
    expect(dailySpoils(s, T0)).toEqual({ wins: LEAGUE_DAILY_WINS - 1, paid: false });
    s = fight(s, true);
    expect(leagueOf(s).last!.spoils).toBe(true);
    expect(s.chests.length).toBe(c0 + 1);
    s = fight(s, true);
    expect(s.chests.length).toBe(c0 + 1);
    expect(dailySpoils(s, T0 + DAY)).toEqual({ wins: 0, paid: false });
  });
  it('a forfeit is a loss and pays no XP', () => {
    let s = withGlory(syncLeague(unlocked(), T0).save, 520);
    s = startLeagueFight(s, 'rival', T0).save;
    const xp0 = s.xp ?? 0;
    const r = forfeitLeagueFight(s, T0);
    expect(r.result!.won).toBe(false);
    expect(r.result!.forfeit).toBe(true);
    expect(r.save.xp ?? 0).toBe(xp0);
    expect(activeLeagueFight(r.save)).toBeNull();
  });
  it('pays a fight once and caps daily XP', () => {
    let s = syncLeague(unlocked(), T0).save;
    s = startLeagueFight(s, 'rival', T0).save;
    const f = activeLeagueFight(s)!;
    const st: CombatState = { ...JSON.parse(JSON.stringify(f.combat)), phase: 'victory' };
    const a = finishLeagueFight(s, st, T0);
    const b = finishLeagueFight(a.save, st, T0);
    expect(b.error).toBe('no_fight');
    expect(gloryOf(b.save)).toBe(gloryOf(a.save));
    let t = a.save;
    for (let i = 0; i < 12; i++) t = fight(t, true);
    expect(leagueOf(t).day!.xp).toBeLessThanOrEqual(LEAGUE_XP.dailyCap);
  });
  it('the live fight saves and survives a save round-trip', () => {
    let s = syncLeague(unlocked(), T0).save;
    s = startLeagueFight(s, 'champion', T0).save;
    const f = activeLeagueFight(s)!;
    s = saveLeagueFight(s, { ...f.combat, turn: 3 }, { kind: 'strike', turn: 3, grades: ['good'] });
    const back = parseSave(serializeSave(s))!.save;
    expect(activeLeagueFight(back)!.combat.turn).toBe(3);
    expect(activeLeagueFight(back)!.timing).toEqual({ kind: 'strike', turn: 3, grades: ['good'] });
    expect(leagueOf(back).season?.key).toBe(isoWeek(T0).key);
  });
});

describe('seasons', () => {
  it('rivals advance deterministically and monotonically through the week', () => {
    const s = syncLeague(unlocked(), T0).save;
    const a = standings(s, T0), b = standings(s, T0);
    expect(a).toEqual(b);
    expect(a.length).toBe(21);
    const later = standings(s, T0 + 2 * DAY);
    for (const r of a.filter((x) => !x.you)) expect(later.find((x) => x.id === r.id)!.glory).toBeGreaterThanOrEqual(r.glory);
    expect(placeOf(a)).toBeGreaterThan(0);
  });
  it('settles once at week end: placement reward, soft reset, claim once', () => {
    let s = withGlory(syncLeague(unlocked(), T0).save, 760);
    for (let i = 0; i < 3; i++) s = fight(s, true);
    const g = gloryOf(s);
    const next = isoWeekEnd(isoWeek(T0).key) + 3_600_000;
    const r = syncLeague(s, next);
    expect(r.settled).not.toBeNull();
    expect(r.settled!.reward).toEqual(seasonReward(r.settled!.place));
    expect(gloryOf(r.save)).toBe(softReset(g));
    expect(syncLeague(r.save, next + 60_000).settled).toBeNull();
    const tokens0 = r.save.tokens;
    const c = claimSeason(r.save);
    expect(c.save.tokens).toBe(tokens0 + r.settled!.reward!.tokens);
    expect(leagueOf(c.save).results).toBeNull();
    expect(claimSeason(c.save).save).toEqual(c.save);
  });
  it('needs a few fights to earn season rewards; keeps an open fight out of the reset', () => {
    const s = syncLeague(unlocked(), T0).save;
    const next = isoWeekEnd(isoWeek(T0).key) + 1000;
    expect(syncLeague(s, next).settled!.reward).toBeNull();
    const open = startLeagueFight(s, 'rival', T0).save;
    expect(syncLeague(open, next).settled).toBeNull();
  });
  it('rewards lean on chests and cosmetics; tokens stay modest', () => {
    for (let p = 1; p <= 21; p++) expect(seasonReward(p).tokens).toBeLessThanOrEqual(30);
    // the placement chest scales with the band and every eligible place gets one
    expect(seasonReward(1).chest).toBe('epic');
    expect(seasonReward(3).chest).toBe('epic');
    expect(seasonReward(10).chest).toBe('victory');
    expect(seasonReward(21).chest).toBe('victory');
    expect(seasonReward(1).xp).toBeGreaterThan(seasonReward(4).xp);
    const lifetime = TIER_REWARDS.reduce((n, r) => n + (r?.tokens ?? 0), 0);
    expect(lifetime).toBe(110);
    expect(TIER_REWARDS[4]!.chest).toBe('vault');
    expect(TIER_REWARDS[5]!.chest).toBe('vault');
    expect(DAILY_SPOILS.tokens).toBe(0);
  });
  it('a first-ever 1st place is crowned with an Aurora Vault and a title, once', () => {
    const s = syncLeague(unlocked(), T0).save;
    expect(claimReward(s, { place: 1, reward: seasonReward(1) })).toEqual(FIRST_CROWN);
    expect(claimReward(s, { place: 2, reward: seasonReward(2) })).toEqual(seasonReward(2));
    const crowned = { ...s, league: { ...leagueOf(s), titles: ['Season Champion'] } } as SaveState;
    expect(claimReward(crowned, { place: 1, reward: seasonReward(1) })).toEqual(seasonReward(1));
    expect(bestTitle(['Steelsworn', 'Frost Champion'])).toBe('Frost Champion');
  });
  it('the settled season keeps a final table that agrees with its placement', () => {
    let s = withGlory(syncLeague(unlocked(), T0).save, 760);
    for (let i = 0; i < 3; i++) s = fight(s, true);
    const r = syncLeague(s, isoWeekEnd(isoWeek(T0).key) + 1000);
    const t = r.settled!.table!;
    expect(t.find((x) => x.you)!.place).toBe(r.settled!.place);
    expect(t[0].place).toBe(1);
    for (let i = 1; i < t.length; i++) expect(t[i].glory).toBeLessThanOrEqual(t[i - 1].glory);
  });
});

describe('save compatibility', () => {
  it('old saves without league load and read as empty', () => {
    const s = createNewSave(0, 1);
    const back = parseSave(serializeSave(s))!.save;
    expect(leagueOf(back)).toEqual({});
    expect(gloryOf(back)).toBe(0);
  });
  it('damaged league data reads defensively', () => {
    const s = { ...unlocked(), league: { glory: -5, fight: { id: 'x' } } } as unknown as SaveState;
    expect(gloryOf(s)).toBe(0);
    expect(activeLeagueFight(s)).toBeNull();
  });
});
