/**
 * IRONVALE — seeded economy simulation (reward rules only; NOT combat difficulty, NOT a player study).
 *
 * Run: npx tsx scripts/sim_economy.ts [paths=10000] [--json out.json]
 *
 * Each path is one synthetic account playing the 80-mission campaign in order through the real core:
 * completeMission / failMission (fixed unlocks, heroes, chapter bounty, chest snapshot pools),
 * openChest (disclosed odds, ten-opening guarantee, full item eligibility, duplicate mastery and tokens),
 * the token catalog (buy), chapter contracts (recordProgressEvents + claimContract) and mastery trials
 * (completeTrial). Two rule sets are compared on identical seeds:
 *   v3  — before this update: chests, fixed unlocks and the catalog only;
 *   v4  — adds chapter contracts, mastery trials and the chapter bounty.
 *
 * Behaviour assumptions (explicit, synthetic):
 *  - Mission attempts fail with a fixed chance (FAIL_P, from the combat sim's planned/mostly-Good profile
 *    rounded up); a failure grants nothing and the mission is retried.
 *  - Per-encounter skill counts are drawn from a mostly-Good timing profile (see drawStats).
 *  - The player equips each new weapon (Equip & Play), pursues the cheapest purchasable unowned catalog
 *    item and buys it as soon as it is affordable, claims contracts immediately, and attempts each
 *    unlocked trial once per mission until it is cleared (TRIAL_P success).
 *  - Minutes per attempt are estimates from the combat sim's median turns x 15 s.
 */
import { writeFileSync } from 'node:fs';
import { createNewSave } from '../src/core/save';
import { allocateTx, completeMission, failMission, masteryInfo, pursuitCandidates, setPursuit, type MissionStats } from '../src/core/progression';
import { acknowledgeReveal, buy, catalog, chestSeed, openChest } from '../src/core/chest';
import { claimableContracts, claimContract, encounterProgressEvents, recordProgressEvents } from '../src/core/contracts';
import { TRIALS, completeTrial, trialCompleted, trialUnlocked } from '../src/core/trials';
import { MISSIONS } from '../src/core/content/campaign';
import { getWeapon } from '../src/core/content/items';
import { createPrng, mixSeed, type Prng } from '../src/core/prng';
import type { MissionDef, RunStats, SaveState } from '../src/core/types';

const args = process.argv.slice(2);
const PATHS = Number(args.find((a) => /^\d+$/.test(a)) ?? 10000);
const JSON_OUT = args.includes('--json') ? args[args.indexOf('--json') + 1] : null;
const MASTER = 20261209;
export const FAIL_P: Record<MissionDef['kind'], number> = { standard: 0.05, challenge: 0.12, boss: 0.3 };
export const MINUTES: Record<MissionDef['kind'], number> = { standard: 3.5, challenge: 4, boss: 4.5 };
const TRIAL_P = 0.6;
const TRIAL_MIN = 2;

function binom(rng: Prng, n: number, p: number): number { let k = 0; for (let i = 0; i < n; i++) if (rng.next() < p) k++; return k; }

function drawStats(rng: Prng, m: MissionDef, won: boolean, enc: number): RunStats {
  const turns = (m.kind === 'boss' ? 14 : 8) + rng.int(5);
  const perfectGuards = binom(rng, turns, 0.15);
  return {
    perfectStrikes: binom(rng, turns, 0.15), goodStrikes: binom(rng, turns, 0.6), goodGuards: perfectGuards + binom(rng, turns, 0.6), perfectGuards,
    maxLinesOnePlacement: rng.next() < 0.35 ? 2 + (rng.next() < 0.15 ? 1 : 0) : 1, multiClears: binom(rng, turns, 0.06),
    turns, armorBreaks: m.encounters[enc].enemy.armor > 0 ? 1 + (m.kind === 'boss' ? 1 : 0) : 0, abilityUses: Math.floor(turns / 5), won,
  };
}

interface Progress { attempt: number; minutes: number; kind: string }
interface PathResult {
  attempts: number; minutes: number; fails: number; chests: number; dupChests: number;
  unlocks: Progress[]; // meaningful unlocks: new weapon, new skin, hero, mastery level, trial badge
  visible: number[]; // attempt index of any visible progress (unlocks + purchases + contract claims)
  longestDeadChestStreak: number; longestNoUnlock: number; longestNoVisible: number;
  minutesToFirstNewWeapon: number; tokensEnd: number; bought: number; contractsClaimed: number; trialsDone: number;
  ownedEnd: number; chapterAttempts: number[];
}

function snapshot(s: SaveState) {
  return { w: new Set(s.ownedWeapons), k: new Set(s.ownedSkins), h: new Set(s.unlockedHeroes), lv: Object.fromEntries(s.ownedWeapons.map((w) => [w, masteryInfo(s, w).level])), badges: TRIALS.filter((t) => trialCompleted(s, t.id)).length };
}
function unlockCount(a: ReturnType<typeof snapshot>, b: ReturnType<typeof snapshot>): number {
  let n = 0;
  for (const x of b.w) if (!a.w.has(x)) n++;
  for (const x of b.k) if (!a.k.has(x)) n++;
  for (const x of b.h) if (!a.h.has(x)) n++;
  for (const [w, l] of Object.entries(b.lv)) if (l > (a.lv[w] ?? 0)) n++;
  n += b.badges - a.badges;
  return n;
}

export function runPath(i: number, v4: boolean, onEnd?: (s: SaveState) => void): PathResult {
  let s = createNewSave(0, mixSeed(MASTER, i));
  const rng = createPrng(mixSeed(MASTER ^ 0x9e37, i)); // same behaviour stream for v3 and v4
  const r: PathResult = { attempts: 0, minutes: 0, fails: 0, chests: 0, dupChests: 0, unlocks: [], visible: [], longestDeadChestStreak: 0, longestNoUnlock: 0, longestNoVisible: 0, minutesToFirstNewWeapon: NaN, tokensEnd: 0, bought: 0, contractsClaimed: 0, trialsDone: 0, ownedEnd: 0, chapterAttempts: new Array(10).fill(0) };
  let deadRun = 0;
  const record = (before: ReturnType<typeof snapshot>, extraVisible = false) => {
    const after = snapshot(s);
    const n = unlockCount(before, after);
    for (let k = 0; k < n; k++) r.unlocks.push({ attempt: r.attempts, minutes: r.minutes, kind: 'unlock' });
    if (n || extraVisible) r.visible.push(r.attempts);
    if (Number.isNaN(r.minutesToFirstNewWeapon) && after.w.size > 1) r.minutesToFirstNewWeapon = r.minutes;
  };
  const openAll = () => {
    while (s.chests.length) {
      const before = snapshot(s);
      const o = openChest(s, s.chests[0].id, chestSeed(s));
      s = acknowledgeReveal(o.save);
      if (!o.outcome) break;
      r.chests++;
      const after = snapshot(s);
      const useful = unlockCount(before, after) > 0;
      if (o.outcome.duplicate) r.dupChests++;
      deadRun = useful ? 0 : deadRun + 1;
      r.longestDeadChestStreak = Math.max(r.longestDeadChestStreak, deadRun);
      record(before);
    }
  };
  const shop = () => {
    for (;;) {
      const c = pursuitCandidates(s).filter((id) => catalog(s).some((e) => e.id === id && (e.purchasable || e.reason === 'insufficient_tokens')))
        .sort((a, b) => (catalog(s).find((e) => e.id === a)!.price - catalog(s).find((e) => e.id === b)!.price));
      if (!c.length) return;
      s = setPursuit(s, c[0]);
      const before = snapshot(s);
      const b = buy(s, c[0]);
      if (!b.ok) return;
      s = setPursuit(b.save, null);
      r.bought++;
      record(before, true);
    }
  };
  for (const m of MISSIONS) {
    for (;;) {
      const t = allocateTx(s);
      s = t.save;
      r.attempts++; r.chapterAttempts[m.chapter - 1]++;
      r.minutes += MINUTES[m.kind];
      const won = rng.next() >= FAIL_P[m.kind];
      const weapon = s.loadout.weapon;
      const failAt = won ? -1 : rng.int(m.encounters.length);
      const stats: MissionStats = { perfectStrikes: 0, perfectGuards: 0, maxLinesOneTray: 1, maxLinesOnePlacement: 1, damageTaken: 30, turns: 10 };
      for (let e = 0; e < m.encounters.length; e++) {
        const encWon = failAt !== e;
        const st = drawStats(rng, m, encWon, e);
        stats.perfectStrikes += st.perfectStrikes; stats.perfectGuards += st.perfectGuards; stats.maxLinesOnePlacement = Math.max(stats.maxLinesOnePlacement, st.maxLinesOnePlacement);
        if (v4) s = recordProgressEvents(s, encounterProgressEvents({ txId: t.txId, encounterIndex: e, missionId: m.id, weapon, hero: s.loadout.hero, missionWon: encWon && e === m.encounters.length - 1 }, st));
        if (!encWon) break;
      }
      if (!won) {
        s = failMission(s, m.id, t.txId);
        r.fails++;
        r.longestNoUnlock = Math.max(r.longestNoUnlock, r.attempts - (r.unlocks.length ? r.unlocks[r.unlocks.length - 1].attempt : 0));
        continue;
      }
      const before = snapshot(s);
      s = completeMission(s, m.id, { txId: t.txId, hpFraction: 0.5, stats, weapon }).save;
      record(before);
      openAll();
      // Equip & Play: newest weapon
      const newest = s.newItems.filter((x) => getWeapon(x));
      if (newest.length) s = { ...s, loadout: { ...s.loadout, weapon: newest[newest.length - 1] }, newItems: s.newItems.filter((x) => !getWeapon(x)) };
      if (v4) {
        for (const c of claimableContracts(s)) {
          const b2 = snapshot(s);
          const cr = claimContract(s, c.def.id);
          if (cr.ok) { s = cr.save; r.contractsClaimed++; record(b2, true); }
        }
        openAll();
        for (const tr of TRIALS) {
          if (!trialUnlocked(s, tr.id) || trialCompleted(s, tr.id)) continue;
          r.minutes += TRIAL_MIN;
          if (rng.next() < TRIAL_P) {
            const b3 = snapshot(s);
            const tc = completeTrial(s, tr.id, { perfectStrikes: 2, goodGuards: 3, perfectGuards: 1, maxLinesOnePlacement: 2, turns: 5, armorBreaks: 2, won: true });
            if (tc.ok) { s = tc.save; r.trialsDone++; record(b3, true); }
          }
        }
      }
      shop();
      break;
    }
    const last = r.unlocks.length ? r.unlocks[r.unlocks.length - 1].attempt : 0;
    r.longestNoUnlock = Math.max(r.longestNoUnlock, r.attempts - last);
  }
  let prev = 0;
  for (const v of r.visible) { r.longestNoVisible = Math.max(r.longestNoVisible, v - prev); prev = v; }
  r.longestNoVisible = Math.max(r.longestNoVisible, r.attempts - prev);
  r.tokensEnd = s.tokens;
  onEnd?.(s);
  r.ownedEnd = s.ownedWeapons.length + s.ownedSkins.length;
  return r;
}

// ---------------------------------------------------------------- aggregate

const q = (xs: number[], p: number) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);

export function summarize(rs: PathResult[]) {
  const per = rs.map((r) => r.attempts / Math.max(1, r.unlocks.length));
  const row = (name: string, xs: number[], lowerIsLucky = true) => ({ name, lucky: q(xs, lowerIsLucky ? 0.1 : 0.9), median: q(xs, 0.5), unlucky: q(xs, lowerIsLucky ? 0.9 : 0.1), mean: mean(xs) });
  const unlockAt = (k: number) => rs.map((r) => (r.unlocks[k - 1]?.attempt ?? Infinity));
  // attempts until the n-th meaningful unlock inside each chapter window
  const chapterGap = (ch: number) => rs.map((r) => {
    const start = r.chapterAttempts.slice(0, ch - 1).reduce((a, b) => a + b, 0);
    const end = start + r.chapterAttempts[ch - 1];
    const n = r.unlocks.filter((u) => u.attempt > start && u.attempt <= end).length;
    return n ? r.chapterAttempts[ch - 1] / n : r.chapterAttempts[ch - 1];
  });
  return {
    n: rs.length,
    rows: [
      row('Mission attempts per meaningful unlock (campaign)', per),
      row('Meaningful unlocks over the campaign', rs.map((r) => r.unlocks.length), false),
      row('Attempts to 5th meaningful unlock', unlockAt(5)),
      row('Attempts to 15th meaningful unlock', unlockAt(15)),
      row('Longest dead-chest streak (chests with no new item or mastery level)', rs.map((r) => r.longestDeadChestStreak)),
      row('Longest run of attempts with no meaningful unlock', rs.map((r) => r.longestNoUnlock)),
      row('Longest run of attempts with no visible progress (unlock, purchase or claim)', rs.map((r) => r.longestNoVisible)),
      row('Minutes to first new usable weapon', rs.map((r) => r.minutesToFirstNewWeapon)),
      row('Failed attempts', rs.map((r) => r.fails)),
      row('Catalog purchases', rs.map((r) => r.bought), false),
      row('Items owned at the end (weapons + skins)', rs.map((r) => r.ownedEnd), false),
      row('Campaign hours (estimate)', rs.map((r) => r.minutes / 60)),
    ],
    perChapter: Array.from({ length: 10 }, (_, i) => ({ chapter: i + 1, ...row(`Chapter ${i + 1}: attempts per meaningful unlock`, chapterGap(i + 1)) })),
    dupShare: mean(rs.map((r) => r.dupChests / Math.max(1, r.chests))),
    contracts: mean(rs.map((r) => r.contractsClaimed)),
    trials: mean(rs.map((r) => r.trialsDone)),
  };
}

const isMain = process.argv[1] && /sim_economy\.ts$/.test(process.argv[1]);
if (isMain) {
  const t0 = Date.now();
  const out: Record<string, ReturnType<typeof summarize>> = {};
  for (const v4 of [false, true]) {
    const rs: PathResult[] = [];
    for (let i = 0; i < PATHS; i++) rs.push(runPath(i, v4));
    const sum = summarize(rs);
    out[v4 ? 'v4' : 'v3'] = sum;
    console.log(`\n== ${v4 ? 'v4 (contracts + trials + bounty)' : 'v3 (before)'}  paths=${PATHS}`);
    for (const x of sum.rows) console.log(`${x.name.padEnd(82)} lucky ${String(+x.lucky.toFixed(1)).padStart(6)}  median ${String(+x.median.toFixed(1)).padStart(6)}  unlucky ${String(+x.unlucky.toFixed(1)).padStart(6)}`);
    for (const c of sum.perChapter) console.log(`  ch${c.chapter} attempts/unlock lucky ${c.lucky.toFixed(1)} median ${c.median.toFixed(1)} unlucky ${c.unlucky.toFixed(1)}`);
    console.log(`duplicate share ${(sum.dupShare * 100).toFixed(1)}%  contracts claimed ${sum.contracts.toFixed(1)}  trials ${sum.trials.toFixed(1)}`);
  }
  console.log(`done in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  if (JSON_OUT) writeFileSync(JSON_OUT, JSON.stringify({ paths: PATHS, failP: FAIL_P, minutes: MINUTES, ...out }, null, 1));
}
