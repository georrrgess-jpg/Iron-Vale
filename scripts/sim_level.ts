/**
 * IRONVALE — player level pace + income simulation (synthetic players through the REAL core: completeMission, claimDaily, claimFreeChest,
 * openChest, claimAllLevelRewards). NOT a player study; the behaviour assumptions are listed in docs/LEVELING.md.
 *
 * Run: npx tsx scripts/sim_level.ts [--table]      (prints the pace table; --table prints the docs/LEVELING.md markdown table)
 * Also imported by scripts/sim_retention.ts for the before/after income comparison.
 */
import { createNewSave } from '../src/core/save';
import { allocateTx, completeMission, recordLoss, type MissionStats } from '../src/core/progression';
import { claimDaily, claimFreeChest } from '../src/core/daily';
import { acknowledgeReveal, chestSeed, openChest } from '../src/core/chest';
import { claimDailyBonus } from '../src/core/goals';
import { claimFeats } from '../src/core/feats';
import { recordProgressEvents, type ProgressEvent } from '../src/core/contracts';
import { getMission } from '../src/core/content/campaign';
import { claimAllLevelRewards, levelStatus, typicalMissionXp } from '../src/core/level';
import { LEVEL_MAX, LEVEL_XP } from '../src/core/balance';
import { MISSIONS } from '../src/core/content/campaign';
import { createPrng, mixSeed, type Prng } from '../src/core/prng';
import type { SaveState } from '../src/core/types';

export const HOUR = 3_600_000;
export const START = new Date(2026, 5, 1, 0, 0).getTime();
export const MIN_PER_MISSION = 3.5;

function binom(rng: Prng, n: number, p: number): number { let k = 0; for (let i = 0; i < n; i++) if (rng.next() < p) k++; return k; }
/** Stats of a typical won mission (mostly-Good timing, as in sim_economy.ts). */
export function drawStats(rng: Prng): MissionStats {
  const turns = 9 + rng.int(6);
  return {
    perfectStrikes: binom(rng, turns, 0.15), perfectGuards: binom(rng, turns, 0.15),
    maxLinesOneTray: rng.next() < 0.3 ? 3 : 2, maxLinesOnePlacement: rng.next() < 0.35 ? 2 + (rng.next() < 0.15 ? 1 : 0) : 1,
    damageTaken: rng.next() < 0.08 ? 0 : 20 + rng.int(60), turns,
  };
}

export interface Persona {
  name: string;
  /** missions played on day d (0-based), in order: first clears until the campaign is done, then replays */
  perDay: (d: number) => number;
  /** hours of day the visits happen at (the daily claim and free chests use these) */
  visits: (d: number) => number[];
  days: number;
  /** claim level rewards right away (the player's "welcome" moment) */
  claimLevels: boolean;
  /** also claim the Today (3 daily goals) bonus when all three are done */
  claimToday?: boolean;
  /** Lose this share of attempts (a failed attempt pays the capped consolation XP and is retried) */
  failP?: number;
  /** emit synthetic combat progress events per won mission (Perfect strikes/guards, armor breaks, multi-line clears, abilities) */
  featEvents?: boolean;
  /** claim reached Feats tiers at the end of each visit (core/feats.ts) */
  claimFeats?: boolean;
}

export interface Income {
  tokens: number; chests: number; epicChests: number; levelReached: number; levelByDay: number[]; missions: number; minutes: number;
  levelTokens: number; levelChests: number; levelEpic: number; xp: number;
  /** Epic or Legendary items that came out of opened chests */
  highItems: number;
  /** Today bonuses claimed, and the tokens / chests they paid */
  todayClaims: number; todayTokens: number; todayChests: number;
  /** Feats: tiers claimed, tokens and chests they paid; tokens in hand at the end of each day */
  featTiers: number; featTokens: number; featChests: number; tokensByDay: number[];
}

export function play(p: Persona, seed: number): Income {
  const rng = createPrng(mixSeed(seed, 91));
  let s: SaveState = { ...createNewSave(START, seed), };
  let tokensFromLevel = 0, levelChests = 0, levelEpic = 0;
  let chestsTotal = 0, epic = 0, missions = 0, high = 0, todayClaims = 0, todayTokens = 0, todayChests = 0, featTiers = 0, featTokens = 0, featChests = 0;
  const tokensByDay: number[] = [];
  const levelByDay: number[] = [];
  const order = MISSIONS.map((m) => m.id);
  let next = 0;
  let replay = 0;
  const openAll = () => {
    while (s.chests.length) {
      const c = s.chests[0];
      const r = openChest(s, c.id, chestSeed(s));
      s = acknowledgeReveal(r.save);
      chestsTotal++;
      if (c.epicPlus) epic++;
      if (r.outcome && (r.outcome.rarity === 'epic' || r.outcome.rarity === 'legendary')) high++;
    }
  };
  for (let d = 0; d < p.days; d++) {
    const base = START + d * 24 * HOUR;
    const vis = p.visits(d);
    const plays = p.perDay(d);
    const slots = vis.length ? vis : plays > 0 ? [20] : [];
    for (let v = 0; v < slots.length; v++) {
      const now = base + slots[v] * HOUR;
      const dr = claimDaily(s, now); if (dr.claimed) s = dr.save;
      const fc = claimFreeChest(s, now); if (fc.chestId) s = fc.save;
      const n = Math.floor(plays / slots.length) + (v < plays % slots.length ? 1 : 0);
      for (let i = 0; i < n; i++) {
        const id = next < order.length ? order[next] : order[(replay++ * 7 + 3) % order.length];
        const t = allocateTx(s); s = t.save;
        if (p.failP && rng.next() < p.failP) {
          s = recordLoss(s, id, now + i * 600_000).save;
          if (rng.next() < 0.5) { /* retry */ } else continue;
        }
        const drawnStats = drawStats(rng);
        const r = completeMission(s, id, { txId: t.txId, hpFraction: 0.4 + rng.next() * 0.6, stats: drawnStats, nowMs: now + i * 600_000 });
        if (!r.summary.ok) { continue; }
        s = r.save; missions++;
        if (p.featEvents) {
          const st = drawnStats; const m = getMission(id)!; let k = 0;
          const evs: ProgressEvent[] = [];
          const push = (kind: ProgressEvent['kind'], extra: Partial<ProgressEvent> = {}) => evs.push({ id: `${t.txId}:0:${k++}`, kind, missionId: id, chapter: m.chapter, weapon: s.loadout.weapon, hero: s.loadout.hero, ...extra });
          for (let j = 0; j < st.perfectStrikes; j++) push('strike', { grade: 'perfect' });
          for (let j = 0; j < st.perfectGuards; j++) push('guard', { grade: 'perfect' });
          for (let j = 0, n = 1 + rng.int(3); j < n; j++) push('armor_break');
          if (st.maxLinesOnePlacement >= 2) push('multi_clear', { value: st.maxLinesOnePlacement });
          if (rng.next() < 0.6) push('ability_used');
          s = recordProgressEvents(s, evs);
        }
        if (next < order.length && r.summary.firstClear && order[next] === id) next++;
        if (p.claimLevels) {
          const before = s.tokens, bc = s.chests.length;
          const c = claimAllLevelRewards(s); s = c.save;
          tokensFromLevel += s.tokens - before;
          for (const rw of c.rewards) { if (rw.kind === 'chest') levelChests++; if (rw.kind === 'epicChest') { levelChests++; levelEpic++; } }
          void bc;
        }
      }
      openAll();
      if (p.claimToday) { const tb = claimDailyBonus(s, now + 3 * HOUR); if (tb.ok) { s = tb.save; todayClaims++; todayTokens += tb.tokens; todayChests += tb.chestId ? 1 : 0; openAll(); } }
      if (p.claimLevels) { const c = claimAllLevelRewards(s); const b = s.tokens; s = c.save; tokensFromLevel += s.tokens - b; for (const rw of c.rewards) { if (rw.kind === 'chest') levelChests++; if (rw.kind === 'epicChest') { levelChests++; levelEpic++; } } openAll(); }
      if (p.claimFeats) { const f = claimFeats(s); if (f.ok) { s = f.save; featTiers += f.tiers.length; featTokens += f.tokens; featChests += f.chests.length; openAll(); if (p.claimLevels) { const c = claimAllLevelRewards(s); const b = s.tokens; s = c.save; tokensFromLevel += s.tokens - b; openAll(); } } }
    }
    levelByDay.push(levelStatus(s).level);
    tokensByDay.push(s.tokens);
  }
  return { tokens: s.tokens, chests: chestsTotal, epicChests: epic, levelReached: levelStatus(s).level, levelByDay, missions, minutes: missions * MIN_PER_MISSION, levelTokens: tokensFromLevel, levelChests, levelEpic, xp: levelStatus(s).xp, highItems: high, todayClaims, todayTokens, todayChests, featTiers, featTokens, featChests, tokensByDay };
}

const median = (a: number[]) => { const b = [...a].sort((x, y) => x - y); return b[Math.floor(b.length / 2)]; };

/** Pace table: median missions played to first reach each level, for a player who does `perDay` missions a day (default 3). */
export function paceTable(seeds = 60, perDay = 3) {
  const reach: number[][] = Array.from({ length: LEVEL_MAX }, () => []);
  for (let i = 0; i < seeds; i++) {
    const rng = createPrng(mixSeed(1234, i));
    let s: SaveState = createNewSave(START, i + 1);
    let next = 0, replay = 0, m = 0, lv = 1;
    const order = MISSIONS.map((x) => x.id);
    for (let day = 0; day < 400 && lv < LEVEL_MAX; day++) {
      const now0 = START + day * 24 * HOUR + 20 * HOUR;
      const dr = claimDaily(s, now0); if (dr.claimed) s = dr.save;
      for (let k = 0; k < perDay && lv < LEVEL_MAX; k++) {
        const id = next < order.length ? order[next] : order[(replay++ * 7 + 3) % order.length];
        const t = allocateTx(s); s = t.save;
        const r = completeMission(s, id, { txId: t.txId, hpFraction: 0.4 + rng.next() * 0.6, stats: drawStats(rng), nowMs: now0 + k * 600_000 });
        if (!r.summary.ok) continue;
        s = r.save; m++;
        if (next < order.length && r.summary.firstClear) next++;
        const L = levelStatus(s).level;
        for (; lv < L; lv++) reach[lv].push(m);
      }
    }
  }
  return reach.map((r, i) => ({ level: i + 1, xp: LEVEL_XP[i], cost: i + 1 < LEVEL_MAX ? LEVEL_XP[i + 1] - LEVEL_XP[i] : 0, missions: r.length ? median(r) : 0 }));
}

if (process.argv[1]?.endsWith('sim_level.ts')) {
  const perArg = process.argv.indexOf('--per');
  const t = paceTable(60, perArg > 0 ? Number(process.argv[perArg + 1]) || 3 : 3);
  const md = process.argv.includes('--table');
  if (md) console.log('| Level | XP to next | Cumulative XP | Missions played (median) | Missions since previous level |\n| --- | --- | --- | --- | --- |');
  let prev = 0;
  for (const r of t) {
    const gap = r.missions - prev; prev = r.missions;
    if (md) console.log(`| ${r.level} | ${r.cost || '-'} | ${r.xp} | ${r.missions} | ${r.level === 1 ? '-' : gap} |`);
    else console.log(`L${String(r.level).padStart(2)}  cost ${String(r.cost).padStart(4)}  cum ${String(r.xp).padStart(6)}  missions ${String(r.missions).padStart(4)}  (+${gap})`);
  }
  if (!md) {
    // missions to the key levels at three daily habits (first win of the day and the daily visit weigh less the more you play per day)
    for (const per of [3, 6, 10]) {
      const p = per === 3 ? t : paceTable(30, per);
      console.log(`${per} missions/day: L20 ${p[19].missions}  L40 ${p[39].missions}  L60 ${p[LEVEL_MAX - 1].missions || '>' + 400 * per}`);
    }
  }
  console.log('\ntypical first-clear mission XP by chapter:', [1, 3, 5, 8, 10].map((c) => `c${c}=${typicalMissionXp(c, true)}`).join(' '), ' replay:', [1, 5, 10].map((c) => `c${c}=${typicalMissionXp(c, false)}`).join(' '));
}
