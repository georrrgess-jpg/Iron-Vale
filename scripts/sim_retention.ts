/**
 * IRONVALE — retention economy check (synthetic visit patterns, NOT a player study).
 *
 * Run: npx tsx scripts/sim_retention.ts
 *
 * Plays 28 days of the daily streak + free chest with fixed visit patterns through the real core code
 * (claimDaily, claimFreeChest, openChest) and reports tokens, chests and mastery per week so the
 * daily/free-chest values can be compared with the campaign economy (docs/economy_simulation.md: about
 * 430 tokens over 80 first clears, i.e. roughly 5 tokens per cleared mission).
 */
import { createNewSave } from '../src/core/save';
import { claimDaily, claimFreeChest, FREE_CHEST_INTERVAL_MS } from '../src/core/daily';
import { acknowledgeReveal, openChest, chestSeed } from '../src/core/chest';
import { mixSeed } from '../src/core/prng';
import type { SaveState } from '../src/core/types';

const HOUR = 3_600_000;
const START = new Date(2026, 5, 1, 0, 0).getTime();

interface Pattern { name: string; visits: (day: number) => number[] }
const patterns: Pattern[] = [
  { name: 'once a day (evening)', visits: () => [20] },
  { name: 'three visits a day (8, 13, 20: 2 chests)', visits: () => [8, 13, 20] },
  { name: 'every other day', visits: (d) => (d % 2 === 0 ? [20] : []) },
  { name: 'weekends only', visits: (d) => (d % 7 >= 5 ? [10, 18] : []) },
  { name: 'every 8 h, worst case (0:30, 8:30, 16:30)', visits: () => [0.5, 8.5, 16.5] },
];

function run(p: Pattern, days: number, seed: number) {
  // a post-tutorial player: the free chest stays locked until the scripted 1-1 chest has been opened
  let s: SaveState = { ...createNewSave(START, seed), progress: { c1m1: { cleared: true, stars: 1 } } };
  let dailyTokens = 0;
  let dailyChests = 0;
  let freeChests = 0;
  let masteryPts = 0;
  let chestTokens = 0;
  let chestMastery = 0;
  const openAll = () => {
    while (s.chests.length) {
      const before = { t: s.tokens, m: Object.values(s.mastery).reduce((a, b) => a + b, 0) };
      const r = openChest(s, s.chests[0].id, chestSeed(s));
      s = acknowledgeReveal(r.save);
      chestTokens += s.tokens - before.t;
      chestMastery += Object.values(s.mastery).reduce((a, b) => a + b, 0) - before.m;
    }
  };
  for (let d = 0; d < days; d++) {
    for (const h of p.visits(d)) {
      const now = START + d * 24 * HOUR + h * HOUR;
      const dr = claimDaily(s, now);
      if (dr.claimed) {
        s = dr.save;
        if (dr.reward.kind === 'tokens') dailyTokens += dr.reward.amount;
        if (dr.reward.kind === 'mastery') masteryPts += dr.reward.amount;
        if (dr.reward.kind === 'chest') dailyChests++;
      }
      const fc = claimFreeChest(s, now);
      if (fc.chestId) { s = fc.save; freeChests++; }
    }
    openAll();
  }
  return { dailyTokens, dailyChests, freeChests, masteryPts, chestTokens, chestMastery, tokens: s.tokens };
}

const W = 4;
console.log(`28-day visit patterns (free chest every ${FREE_CHEST_INTERVAL_MS / HOUR} h), averages per week over 10 seeds:\n`);
console.log('| Visit pattern | Daily tokens | Daily Mastery | Daily chests | Free chests | Tokens from opened chests | Mastery from opened chests |');
console.log('| --- | --- | --- | --- | --- | --- | --- |');
for (const p of patterns) {
  const acc = { dailyTokens: 0, masteryPts: 0, dailyChests: 0, freeChests: 0, chestTokens: 0, chestMastery: 0 };
  for (let i = 0; i < 10; i++) {
    const r = run(p, 28, mixSeed(77, i));
    for (const k of Object.keys(acc) as Array<keyof typeof acc>) acc[k] += r[k];
  }
  const f = (n: number) => (n / 10 / W).toFixed(1);
  console.log(`| ${p.name} | ${f(acc.dailyTokens)} | ${f(acc.masteryPts)} | ${f(acc.dailyChests)} | ${f(acc.freeChests)} | ${f(acc.chestTokens)} | ${f(acc.chestMastery)} |`);
}

// ---------------------------------------------------------------- player level rewards: before / after income

import { play, type Persona, type Income } from './sim_level';

console.log('\n\nPlayer level rewards: income WITHOUT claiming level rewards (before) vs WITH (after), 40 seeds, real core.');
console.log('Income = tokens in hand (incl. duplicate tokens from opened chests, daily, bounties, level tokens, nothing spent) and chests opened (mission, daily, free, level).\n');
const personas: Persona[] = [
  { name: 'day-1: one 12-mission session', days: 1, perDay: () => 12, visits: () => [20], claimLevels: false },
  { name: 'day-7: 4 missions a day, two visits', days: 7, perDay: () => 4, visits: () => [9, 20], claimLevels: false },
  { name: 'day-30: 3 missions a day, one visit', days: 30, perDay: () => 3, visits: () => [20], claimLevels: false },
  { name: 'day-30 heavy: 8 missions a day, three visits', days: 30, perDay: () => 8, visits: () => [8, 13, 20], claimLevels: false },
];
const avg = (xs: Income[], k: keyof Income): number => xs.reduce((n, x) => n + (x[k] as number), 0) / xs.length;
console.log('| Persona | Tokens before | Tokens after | Level tokens | Chests before | Chests after | Level chests (epic+) | Epic+ items before | Epic+ items after | Level reached | Missions |');
console.log('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
for (const p of personas) {
  const before: Income[] = [], after: Income[] = [];
  for (let i = 0; i < 40; i++) {
    before.push(play({ ...p, claimLevels: false }, mixSeed(555, i)));
    after.push(play({ ...p, claimLevels: true }, mixSeed(555, i)));
  }
  const f = (n: number, d = 1) => n.toFixed(d);
  const tb = avg(before, 'tokens'), ta = avg(after, 'tokens'), cb = avg(before, 'chests'), ca = avg(after, 'chests');
  console.log(`| ${p.name} | ${f(tb)} | ${f(ta)} (+${f((ta / tb - 1) * 100, 0)}%) | ${f(avg(after, 'levelTokens'))} | ${f(cb)} | ${f(ca)} (+${f((ca / cb - 1) * 100, 0)}%) | ${f(avg(after, 'levelChests'))} (${f(avg(after, 'levelEpic'))}) | ${f(avg(before, 'highItems'))} | ${f(avg(after, 'highItems'))} | L${f(avg(after, 'levelReached'), 0)} | ${f(avg(after, 'missions'), 0)} |`);
}

// ---------------------------------------------------------------- Today board (3 daily goals): income on top of everything above

console.log('\n\nToday board (3 daily goals + 3/3 bonus): income WITHOUT claiming the bonus (before) vs WITH (after), both with level rewards claimed. 40 seeds, real core.');
console.log('The sim player wins missions with typical stats, opens every chest at the end of each visit, and claims the bonus when all three goals are done.\n');
console.log('| Persona | Tokens before | Tokens after | Today tokens | Chests before | Chests after | Today chests | Bonus claimed (days) | Level reached before / after |');
console.log('| --- | --- | --- | --- | --- | --- | --- | --- | --- |');
for (const p of personas) {
  const before: Income[] = [], after: Income[] = [];
  for (let i = 0; i < 40; i++) {
    before.push(play({ ...p, claimLevels: true, claimToday: false }, mixSeed(555, i)));
    after.push(play({ ...p, claimLevels: true, claimToday: true }, mixSeed(555, i)));
  }
  const f = (n: number, d = 1) => n.toFixed(d);
  const tb = avg(before, 'tokens'), ta = avg(after, 'tokens'), cb = avg(before, 'chests'), ca = avg(after, 'chests');
  console.log(`| ${p.name} | ${f(tb)} | ${f(ta)} (+${f((ta / tb - 1) * 100, 1)}%) | ${f(avg(after, 'todayTokens'))} | ${f(cb)} | ${f(ca)} (+${f((ca / cb - 1) * 100, 1)}%) | ${f(avg(after, 'todayChests'))} | ${f(avg(after, 'todayClaims'))} of ${p.days} | L${f(avg(before, 'levelReached'), 0)} / L${f(avg(after, 'levelReached'), 0)} |`);
}

// ---------------------------------------------------------------- Feats (core/feats.ts): income on top of everything above

console.log('\n\nFeats (tiers claimed at the end of each visit): income WITHOUT claiming feats (before) vs WITH (after). Both with level rewards and the Today bonus');
console.log('claimed, and both with the same synthetic combat events per win (Perfect strikes and guards from the mission stats, 1 to 3 armor breaks,');
console.log('a multi-line clear when the stats have one, an ability 60% of the time). 40 seeds, real core. "After day 1" compares tokens earned from the end');
console.log('of day 1 to the end of the run, per week (includes indirect tokens: feat XP -> level rewards, feat chests -> duplicates).\n');
console.log('| Persona | Tokens before | Tokens after | Feat tokens (direct) | Feat chests | Tiers claimed | Day 1 tokens before / after | Weekly tokens after day 1, before | Weekly feats share after day 1 |');
console.log('| --- | --- | --- | --- | --- | --- | --- | --- | --- |');
for (const p of personas) {
  const before: Income[] = [], after: Income[] = [];
  for (let i = 0; i < 40; i++) {
    before.push(play({ ...p, claimLevels: true, claimToday: true, featEvents: true, claimFeats: false }, mixSeed(555, i)));
    after.push(play({ ...p, claimLevels: true, claimToday: true, featEvents: true, claimFeats: true }, mixSeed(555, i)));
  }
  const f = (n: number, d = 1) => n.toFixed(d);
  const tb = avg(before, 'tokens'), ta = avg(after, 'tokens');
  const d1b = before.reduce((n, x) => n + x.tokensByDay[0], 0) / before.length, d1a = after.reduce((n, x) => n + x.tokensByDay[0], 0) / after.length;
  const weeks = (p.days - 1) / 7;
  const wb = weeks > 0 ? (tb - d1b) / weeks : 0, wa = weeks > 0 ? (ta - d1a) / weeks : 0;
  const share = weeks > 0 ? `${f((wa / wb - 1) * 100, 1)}% (+${f(wa - wb)} / week)` : 'n/a (one day)';
  console.log(`| ${p.name} | ${f(tb)} | ${f(ta)} (+${f((ta / tb - 1) * 100, 1)}%) | ${f(avg(after, 'featTokens'))} | ${f(avg(after, 'featChests'))} | ${f(avg(after, 'featTiers'))} | ${f(d1b)} / ${f(d1a)} | ${weeks > 0 ? f(wb) : 'n/a'} | ${share} |`);
}

// ---------------------------------------------------------------- Belfry (core/run.ts): income on top of everything above

import { startRun, claimRunRewards } from '../src/core/run';
import { CLIMB_REWARD } from '../src/core/balance';
import { createPrng } from '../src/core/prng';

/** Floors cleared per run, from scripts/sim_climb.ts (fresh player, Toll 0): 17% fall in act 1, 41% in act 2, 4% in act 3, 38% clear. */
function belfryFloors(r: () => number): number {
  const x = r();
  if (x < 0.17) return Math.floor(r() * 4);
  if (x < 0.58) return 4 + Math.floor(r() * 4);
  if (x < 0.62) return 8 + Math.floor(r() * 4);
  return 12;
}
function belfryIncome(days: number, runsPerDay: number, seed: number): { tokens: number; xp: number; chests: number; runs: number } {
  const rand = createPrng(seed);
  const r = (): number => rand.next();
  let s: SaveState = createNewSave(START, seed);
  const progress: SaveState['progress'] = {};
  for (let m = 1; m <= 8; m++) progress[`c1m${m}`] = { cleared: true, stars: 2 } as SaveState['progress'][string];
  s = { ...s, progress };
  const t0 = s.tokens, x0 = s.xp ?? 0;
  let chests = 0, runs = 0;
  for (let d = 0; d < days; d++) for (let k = 0; k < runsPerDay; k++) {
    const now = START + d * 24 * HOUR + (10 + k) * HOUR;
    const st = startRun(s, { hero: s.unlockedHeroes[0], weapon: s.ownedWeapons[0], nowMs: now, seed: mixSeed(seed, d * 10 + k) });
    if (st.error) throw new Error(st.error);
    s = st.save;
    const run = s.climb!.run!;
    const floor = belfryFloors(r);
    run.floor = floor; run.stage = 'end'; run.end = { won: floor >= 12, reason: floor >= 12 ? 'win' : 'fall', floor };
    run.stats = { kills: floor, elites: Math.floor(floor / 4), bosses: Math.floor(floor / 4), perfects: floor * 2, noHit: 0, damage: 0, turns: floor * 4 };
    const res = claimRunRewards(s, now);
    s = res.save; chests += res.summary?.chests.length ?? 0; runs++;
  }
  return { tokens: s.tokens - t0, xp: (s.xp ?? 0) - x0, chests, runs };
}

console.log('\n\nBelfry runs (core/run.ts claimRunRewards on synthetic finished runs; floors drawn from the sim_climb fresh-player distribution).');
console.log(`Caps: ${CLIMB_REWARD.dailyTokenCap} tokens and ${CLIMB_REWARD.dailyXpCap} XP a day, ${CLIMB_REWARD.weeklyChestCap} chests a week. Share = Belfry income / income of the same persona above (levels, Today, feats claimed). 40 seeds.\n`);
console.log('| Persona | Belfry runs | Belfry tokens | Tokens without Belfry | Token share | Belfry chests | Chests without | Chest share | Belfry XP |');
console.log('| --- | --- | --- | --- | --- | --- | --- | --- | --- |');
for (const [p, perDay] of [[personas[1], 1], [personas[2], 1], [personas[3], 3]] as Array<[Persona, number]>) {
  const base: Income[] = [], bel: Array<ReturnType<typeof belfryIncome>> = [];
  for (let i = 0; i < 40; i++) {
    base.push(play({ ...p, claimLevels: true, claimToday: true, featEvents: true, claimFeats: true }, mixSeed(555, i)));
    bel.push(belfryIncome(p.days, perDay, mixSeed(777, i)));
  }
  const f = (n: number, d = 1) => n.toFixed(d);
  const b = (k: 'tokens' | 'xp' | 'chests' | 'runs') => bel.reduce((n, x) => n + x[k], 0) / bel.length;
  const tb = avg(base, 'tokens'), cb = avg(base, 'chests');
  console.log(`| ${p.name}, ${perDay} run${perDay > 1 ? 's' : ''}/day | ${f(b('runs'), 0)} | ${f(b('tokens'))} | ${f(tb)} | +${f((b('tokens') / tb) * 100, 1)}% | ${f(b('chests'))} | ${f(cb)} | +${f((b('chests') / cb) * 100, 1)}% | ${f(b('xp'), 0)} |`);
}
