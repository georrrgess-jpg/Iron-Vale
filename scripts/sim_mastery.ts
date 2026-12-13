/**
 * Mastery economy sim: how many wins each rank needs and what the full ladder pays per weapon.
 * Usage: npx tsx scripts/sim_mastery.ts [winsPerDay=4] [seeds=200]
 * Win model: base +1 (boss +2 every 8th win), Perfect strikes 55%, Perfect guards 35%, multi-line 60% (triple 15%), first win of the day.
 */
import { createNewSave } from '../src/core/save';
import { applyWinMastery, claimWeaponReward, masteryStatus } from '../src/core/mastery';
import { MASTERY_RANK_XP, MASTERY_MAX_RANK, MASTERY_REWARDS } from '../src/core/balance';
import { createPrng } from '../src/core/prng';

const perDay = Number(process.argv[2] ?? 4);
const seeds = Number(process.argv[3] ?? 200);
const W = 'gatekeeper';
const winsTo: number[] = new Array(MASTERY_MAX_RANK + 1).fill(0);
let tokens = 0, chests = 0;
for (let seed = 1; seed <= seeds; seed++) {
  const rng = createPrng(seed);
  let s = createNewSave(0, seed);
  let wins = 0;
  const seen = new Set<number>();
  while (masteryStatus(s, W).rank < MASTERY_MAX_RANK && wins < 2000) {
    wins++;
    const day = Math.floor((wins - 1) / perDay);
    const stats = {
      perfectStrikes: rng.next() < 0.55 ? 2 : 0, perfectGuards: rng.next() < 0.35 ? 2 : 0,
      maxLinesOnePlacement: rng.next() < 0.15 ? 3 : rng.next() < 0.6 ? 2 : 1,
    };
    s = applyWinMastery(s, W, 'garrick', wins % 8 === 0, stats, day * 86_400_000 + 1000).save;
    const r = masteryStatus(s, W).rank;
    for (let k = 2; k <= r; k++) if (!seen.has(k)) { seen.add(k); winsTo[k] += wins; }
  }
  const c = claimWeaponReward(s, W, 3);
  tokens += c.tokens; chests += c.chests.length;
}
console.log(`Mastery ladder, ${perDay} wins/day, ${seeds} seeds (avg wins to reach each rank)`);
console.log('| Rank | XP | Avg wins | Reward |');
for (let k = 2; k <= MASTERY_MAX_RANK; k++) console.log(`| ${k} | ${MASTERY_RANK_XP[k - 1]} | ${(winsTo[k] / seeds).toFixed(1)} | ${JSON.stringify(MASTERY_REWARDS[k - 2])} |`);
console.log(`Full ladder per weapon: ${(tokens / seeds).toFixed(0)} tokens, ${(chests / seeds).toFixed(1)} chests (2 are guaranteed Epic+)`);
