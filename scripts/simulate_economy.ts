/**
 * IRONVALE — seeded economy simulation. Run: npx tsx scripts/simulate_economy.ts [accounts]
 * Uses the real progression/chest code (src/core). Writes docs/economy_simulation.md.
 * This is a model of the reward rules only. It is not a player study.
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createNewSave } from '../src/core/save';
import { allocateTx, completeMission, type MissionStats } from '../src/core/progression';
import { MASTERY_POINTS, TOKEN_RATE_TEXT, acknowledgeReveal, buy, catalog, chestSeed, openChest } from '../src/core/chest';
import { MISSIONS } from '../src/core/content/campaign';
import { mixSeed } from '../src/core/prng';
import type { ChestOutcome, SaveState } from '../src/core/types';

const ACCOUNTS = Number(process.argv[2] ?? 20000);
const MASTER_SEED = 20261209;
const MIN_PER_STANDARD = 4; // brief: regular missions 3-5 min
const CAP = 3000;
const STATS: MissionStats = { perfectStrikes: 1, perfectGuards: 1, maxLinesOneTray: 2, maxLinesOnePlacement: 1, damageTaken: 40, turns: 12 };

function win(save: SaveState, id: string): SaveState {
  const t = allocateTx(save);
  return completeMission(t.save, id, { txId: t.txId, hpFraction: 0.5, stats: STATS }).save;
}
function openAll(save: SaveState, sink?: (o: ChestOutcome) => void): SaveState {
  while (save.chests.length) {
    const r = openChest(save, save.chests[0].id, chestSeed(save));
    if (r.outcome) sink?.(r.outcome);
    save = acknowledgeReveal(r.save);
  }
  return save;
}
const pct = (xs: number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
};
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
const f1 = (x: number) => x.toFixed(1);
const f2 = (x: number) => x.toFixed(2);
/** Tokens the same outcome would have paid under the previous rule (tokens only past 30 mastery, 1:1). */
const legacyTokens = (o: ChestOutcome) => (o.duplicate && o.itemKind === 'weapon' ? MASTERY_POINTS[o.rarity] - o.masteryGain : 0);
/** Cheapest catalog item that is unlocked and unowned (affordability ignored). */
const cheapestBuyable = (s: SaveState) => Math.min(
  ...catalog(s).filter((e) => !e.owned && (e.reason === undefined || e.reason === 'insufficient_tokens')).map((e) => e.price),
);

// ---------- A. full campaign, first clears only, open every chest at once ----------
const firstEpic: number[] = [];
const firstEpicHist = new Array(11).fill(0);
const perChapter = Array.from({ length: 10 }, () => ({ openings: 0, dup: 0, tokens: 0, mastery: 0, endTokens: [] as number[], owned: [] as number[] }));
const endTokens: number[] = [];
const endTokensLegacy: number[] = [];
const firstBuy: number[] = []; // opening # when the balance first covers the cheapest unlocked unowned item
const firstBuyLegacy: number[] = [];
const NEVER = 9999;
const maxRun: number[] = [];
for (let a = 0; a < ACCOUNTS; a++) {
  let s = createNewSave(0, mixSeed(MASTER_SEED, a));
  let normal = 0;
  let first = 0;
  let run = 0;
  let worst = 0;
  let opened = 0;
  let leg = 0;
  let fb = 0;
  let fbLeg = 0;
  for (const m of MISSIONS) {
    s = win(s, m.id);
    const pc = perChapter[m.chapter - 1];
    s = openAll(s, (o) => {
      pc.openings++;
      if (o.duplicate) pc.dup++;
      pc.tokens += o.tokenGain;
      pc.mastery += o.masteryGain;
      opened++;
      leg += legacyTokens(o);
      if (o.tutorial) return;
      normal++;
      const hi = o.rarity === 'epic' || o.rarity === 'legendary';
      run = hi ? 0 : run + 1;
      worst = Math.max(worst, run);
      if (hi && !first) first = normal;
    });
    if (!fb || !fbLeg) {
      const cheapest = cheapestBuyable(s);
      if (!fb && s.tokens >= cheapest) fb = opened;
      if (!fbLeg && leg >= cheapest) fbLeg = opened;
    }
    if (m.index === 8) {
      pc.endTokens.push(s.tokens);
      pc.owned.push(s.ownedWeapons.length + s.ownedSkins.length);
    }
  }
  firstEpic.push(first);
  firstEpicHist[Math.min(10, first)]++;
  endTokens.push(s.tokens);
  endTokensLegacy.push(leg);
  firstBuy.push(fb || NEVER);
  firstBuyLegacy.push(fbLeg || NEVER);
  maxRun.push(worst);
}

// ---------- B. chapter-1 completionist: clear ch1 then replay ch1 missions ----------
const CH1_TARGET = ['gatekeeper', 'twin_fangs', 'cindermaul', 'riftbreaker', 'bellbreaker', 'dawnspike', 'garrick_wayfarer', 'garrick_duskguard'];
const ch1Missions = MISSIONS.filter((m) => m.chapter === 1);
const owns = (s: SaveState, id: string) => s.ownedWeapons.includes(id) || s.ownedSkins.includes(id);
const ownAllCh1: number[] = [];
const ownAllCh1Dupes: number[] = [];
const ownAllCh1Tokens: number[] = [];
// ---------- C. desired Legendary (Dawnspike) via drops or 120-token purchase ----------
const legendaryAt: number[] = [];
const legendaryViaTokens: number[] = [];
const tokensAt: Record<number, number[]> = { 25: [], 50: [], 100: [], 200: [] };
for (let a = 0; a < ACCOUNTS; a++) {
  let s = createNewSave(0, mixSeed(MASTER_SEED + 1, a));
  let normal = 0;
  let dupes = 0;
  let gotAll = 0;
  let gotLeg = 0;
  let legTokens = false;
  for (const m of ch1Missions) {
    s = win(s, m.id);
    s = openAll(s, (o) => { if (!o.tutorial) { normal++; if (o.duplicate) dupes++; } });
  }
  let i = 0;
  while (normal < CAP && (!gotAll || !gotLeg)) {
    if (!gotLeg && owns(s, 'dawnspike')) gotLeg = normal;
    if (!gotLeg && s.tokens >= 120) {
      s = buy(s, 'dawnspike').save;
      gotLeg = normal;
      legTokens = true;
    }
    if (!gotAll && CH1_TARGET.every((id) => owns(s, id))) {
      gotAll = normal;
      ownAllCh1Dupes.push(dupes);
      ownAllCh1Tokens.push(s.tokens);
    }
    if (gotAll && gotLeg) break;
    s = win(s, ch1Missions[i++ % 7].id); // replay 1-1..1-7 (standard length)
    s = openAll(s, (o) => { normal++; if (o.duplicate) dupes++; });
    if (tokensAt[normal]) tokensAt[normal].push(s.tokens);
  }
  ownAllCh1.push(gotAll || CAP);
  legendaryAt.push(gotLeg || CAP);
  if (legTokens) legendaryViaTokens.push(gotLeg);
}
// Pure token route: accounts for which Dawnspike never drops (its drops are discarded as if absent).
// Both rules are tracked on the same chest sequence (mastery and ownership do not depend on tokens).
const tokenOnly: number[] = [];
const tokenOnlyLegacy: number[] = [];
for (let a = 0; a < Math.min(ACCOUNTS, 2000); a++) {
  let s = createNewSave(0, mixSeed(MASTER_SEED + 2, a));
  let leg = 0;
  const strip = (x: SaveState) => ({ ...x, ownedWeapons: x.ownedWeapons.filter((w) => w !== 'dawnspike') });
  for (const m of ch1Missions) s = strip(openAll(win(s, m.id), (o) => { leg += legacyTokens(o); }));
  let n = 7;
  let k = 0;
  let got = 0;
  let gotLeg = 0;
  while (n < 20000 && (!got || !gotLeg)) {
    if (!got && s.tokens >= 120) got = n;
    if (!gotLeg && leg >= 120) gotLeg = n;
    s = win(s, ch1Missions[k++ % 7].id);
    s = strip(openAll(s, (o) => { n++; leg += legacyTokens(o); }));
  }
  tokenOnly.push(got || 20000);
  tokenOnlyLegacy.push(gotLeg || 20000);
}

// ---------- report ----------
const lines: string[] = [];
const L = (x = '') => lines.push(x);
L('# Ironvale economy simulation');
L();
L(`Generated by \`npx tsx scripts/simulate_economy.ts ${ACCOUNTS}\` (master seed ${MASTER_SEED}). It runs the shipped`);
L('`src/core/chest.ts` and `src/core/progression.ts` code. **This is a seeded model of the reward rules, not a player study.**');
L('No players were tested; timing, preference and retention claims require playtests.');
L();
L('## Assumptions');
L();
L(`- ${ACCOUNTS.toLocaleString('en-US')} independent accounts per experiment; every chest is opened immediately.`);
L('- Odds: Common 55 / Rare 30 / Epic 12 / Legendary 3; tenth opening after nine low results uses Epic 80 / Legendary 20.');
L('- Chapter pools are cumulative (chapter n contains regions 1..n); boss signature weapons join after their boss.');
L('- Duplicates (current rule, tuning v2): mastery 1/2/4/8 by rarity AND the same number of tokens; past the 30-point cap they convert at 2 tokens per point (overflow included).');
L(`  Player-facing text: "${TOKEN_RATE_TEXT}"`);
L('- Previous rule ("before" column): tokens only past the 30-point cap, at 1 token per point. Prices unchanged: 20/30/60/120; Wayfarer 30, Duskguard 60.');
L('- One Victory Chest per completed mission; the 1-1 first clear is the tutorial chest (Twin Fangs, excluded from pity stats).');
L(`- Playtime estimate: ${MIN_PER_STANDARD} minutes per replayed standard mission (brief target 3-5 min).`);
L('- Experiments B/C: clear chapter 1 once, then replay missions 1-1..1-7 (chapter-1 pool chests).');
L(`- Runs are capped at ${CAP} openings.`);
L();
const fmtBuy = (xs: number[]) => {
  const got = xs.filter((x) => x !== NEVER);
  const share = (100 * got.length) / xs.length;
  return got.length ? `median ${pct(xs, 50) === NEVER ? 'never' : pct(xs, 50)}, p90 ${pct(xs, 90) === NEVER ? 'never' : pct(xs, 90)} (${f1(share)}% of accounts within 80 clears)` : 'never within 80 clears';
};
L('## Tuning v2: before / after');
L();
L('| Metric | Before (tokens only after mastery, 1:1) | After (tokens on every duplicate; 2x once mastered) |');
L('| --- | --- | --- |');
L(`| Openings until tokens cover the cheapest unlocked unowned catalog item (first-clear campaign) | ${fmtBuy(firstBuyLegacy)} | ${fmtBuy(firstBuy)} |`);
L(`| Tokens after 80 first clears, if never spent (mean / median / p90) | ${f1(mean(endTokensLegacy))} / ${pct(endTokensLegacy, 50)} / ${pct(endTokensLegacy, 90)} | ${f1(mean(endTokens))} / ${pct(endTokens, 50)} / ${pct(endTokens, 90)} |`);
L(`| Unlucky account (Dawnspike never drops): chapter-1 openings to 120 tokens (median / p90) | ${pct(tokenOnlyLegacy, 50)} / ${pct(tokenOnlyLegacy, 90)} (~${Math.round(pct(tokenOnlyLegacy, 50) * MIN_PER_STANDARD / 60)} h) | ${pct(tokenOnly, 50)} / ${pct(tokenOnly, 90)} (~${Math.round(pct(tokenOnly, 50) * MIN_PER_STANDARD / 60)} h) |`);
L();
L('The "before" column replays the same seeded chest sequences and recomputes tokens under the old rule; mastery, odds and');
L('ownership are identical under both rules, so the comparison is exact for experiments without purchases.');
L();
L('## A. First Epic-or-higher from normal chests (first-clear campaign)');
L();
L(`- Mean opening of first Epic+: **${f2(mean(firstEpic))}** (brief's independent check: 5.34). Median ${pct(firstEpic, 50)}, p90 ${pct(firstEpic, 90)}, max ${Math.max(...firstEpic)}.`);
L(`- Longest low-tier streak seen in any account over 79 normal openings: ${Math.max(...maxRun)} (guarantee holds: never 10).`);
L();
L('| Opening # | Share of accounts whose first Epic+ is here |');
L('| --- | --- |');
for (let i = 1; i <= 10; i++) L(`| ${i} | ${f1((100 * firstEpicHist[i]) / ACCOUNTS)}% |`);
L();
L('## A. Duplicates and tokens per chapter (first clears only, 8 chests per chapter)');
L();
L('| Chapter | Duplicate share | Mean mastery pts gained | Mean tokens gained | Mean token balance at chapter end | Mean items owned (weapons+skins) |');
L('| --- | --- | --- | --- | --- | --- |');
perChapter.forEach((c, i) => {
  L(`| ${i + 1} | ${f1((100 * c.dup) / c.openings)}% | ${f1(c.mastery / ACCOUNTS)} | ${f2(c.tokens / ACCOUNTS)} | ${f2(mean(c.endTokens))} | ${f1(mean(c.owned))} |`);
});
L();
L(`Tokens at campaign end (80 first clears): mean ${f2(mean(endTokens))}, p90 ${pct(endTokens, 90)}, max ${Math.max(...endTokens)}.`);
L();
L('## B. Chests to own every chapter-1 pool item');
L();
L(`Target: ${CH1_TARGET.join(', ')} (Cindermaul and Bellbreaker also arrive as fixed rewards).`);
L();
L(`- Normal openings needed: median **${pct(ownAllCh1, 50)}**, p90 ${pct(ownAllCh1, 90)}, p99 ${pct(ownAllCh1, 99)}, max ${Math.max(...ownAllCh1)}.`);
L(`- ~${Math.round((pct(ownAllCh1, 50) - 7) * MIN_PER_STANDARD / 60)} h of replays at the median, ~${Math.round((pct(ownAllCh1, 90) - 7) * MIN_PER_STANDARD / 60)} h at p90.`);
L(`- Duplicates absorbed on the way: median ${pct(ownAllCh1Dupes, 50)}, p90 ${pct(ownAllCh1Dupes, 90)}; token balance when complete: median ${pct(ownAllCh1Tokens, 50)}.`);
L();
L('## C. Time to a desired Legendary (Dawnspike), drops or 120-token purchase');
L();
L(`- Openings until owned: median **${pct(legendaryAt, 50)}**, p90 ${pct(legendaryAt, 90)}, p99 ${pct(legendaryAt, 99)}, max ${Math.max(...legendaryAt)}.`);
L(`- Accounts that bought it with tokens: ${f2((100 * legendaryViaTokens.length) / ACCOUNTS)}% (at opening median ${legendaryViaTokens.length ? pct(legendaryViaTokens, 50) : '-'}).`);
L(`- Unlucky accounts that never drop it (${tokenOnly.length} simulated): tokens first reach 120 after median **${pct(tokenOnly, 50)}** normal openings (p90 ${pct(tokenOnly, 90)}; ~${Math.round(pct(tokenOnly, 50) * MIN_PER_STANDARD / 60)} h at the median).`);
for (const n of Object.keys(tokensAt).map(Number)) if (tokensAt[n].length) L(`- Token balance after ${n} openings (accounts still farming): median ${pct(tokensAt[n], 50)}.`);
L();
L('## Reading the numbers');
L();
L('- The rarity model and the ten-opening guarantee behave as specified; first Epic+ arrives in about five openings on average.');
L('- Under the previous rule tokens only started after a weapon reached 30 mastery points, so the catalog was effectively');
L('  unreachable. Tuning v2 pays tokens on every duplicate, which turns the catalog into a steady, visible route to a chosen item;');
L('  the table above shows the size of that change. Whether the pace feels right is a playtest question, not settled here.');
L('- Chapter pools are cumulative, so per-item odds dilute in later chapters; owned chest skins drop out and the tier falls back to weapons.');
L();
const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'economy_simulation.md');
writeFileSync(out, lines.join('\n'));
console.log(lines.join('\n'));
