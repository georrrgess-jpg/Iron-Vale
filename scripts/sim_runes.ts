/**
 * Runes: how much they help in a fight, and what they cost over a campaign (synthetic play profiles, not a player study).
 *
 * Run: npx tsx scripts/sim_runes.ts [seeds=14] [paths=300] [--only text]   (0 skips a part; --only keeps the rune sets whose name holds the text)
 *
 * Part 1 fights the last encounter of several bosses with an unbeatable hero, once per seed and rune set, and compares damage per turn and turns
 * to win with the same seeds without runes; then plays it with normal HP for the win rate. Part 2 runs the economy paths of
 * sim_economy.ts and totals the runes gained, the tokens left and the token cost of tempering.
 */
import { TIMING_PROFILES, guaranteedWeapons, runEncounter, type PolicyId } from './sim_combat';
import { runPath } from './sim_economy';
import { getMission, bossMissionId } from '../src/core/content/campaign';
import { getHero, getWeapon } from '../src/core/content/items';
import { createPrng, mixSeed } from '../src/core/prng';
import { modsOfRunes, RUNES, TEMPER_STRIKE, TEMPER_STRIKES, runeCopies, runeLevel, ownedRunes } from '../src/core/runes';
import { collectionTracks } from '../src/core/collection';
import type { SaveState } from '../src/core/types';

interface RunePick { id: string; lv: number }

const args = process.argv.slice(2).filter((a) => /^\d+$/.test(a)).map(Number);
const N = args[0] ?? 14, PATHS = args[1] ?? 300;
const oi = process.argv.indexOf('--only'), ONLY = oi > 0 ? process.argv[oi + 1] : '';
const at = (level: number, ...ids: string[]): RunePick[] => ids.map((id) => ({ id, lv: level }));
const SETS: Array<[string, RunePick[]]> = [
  ['first week (Cinder 2, Bolt 1)', [...at(2, 'cinder'), ...at(1, 'bolt')]],
  ['mid (Pyre 3, Brand 3)', at(3, 'pyre', 'brand')],
  ['late strike (Whetstone 5, Thunder 5, Brand 5)', at(5, 'edge', 'thunder', 'brand')],
  ['late ward (Aegis 5, Bulwark 5, Mend 5)', at(5, 'aegis', 'bulwark', 'mend')],
  ['late storm (Stormeye 5, Chain 5, Bolt 5)', at(5, 'tempest', 'chain', 'bolt')],
  ['one rune (Wildfire 5)', at(5, 'wildfire')],
  ['one rune (Prism 5)', at(5, 'prism')],
  ['one rune (Kingmark 5)', at(5, 'crown')],
  ['one rune (Phoenix 5)', at(5, 'phoenix')],
  ['ceiling (Phoenix 5, Wildfire 5, Pyre 5)', at(5, 'phoenix', 'wildfire', 'pyre')],
  ['ceiling (Prism 5, Wildfire 5, Kingmark 5)', at(5, 'prism', 'wildfire', 'crown')],
];
const CH = [2, 4, 6, 8, 10], BOTS: PolicyId[] = ['casual', 'planned'];
const run = (picks: RunePick[] | null) => {
  let dealt = 0, turns = 0, wins = 0, n = 0;
  for (const ch of CH) for (const bot of BOTS) {
    const id = bossMissionId(ch), m = getMission(id)!, enc = m.encounters[m.encounters.length - 1], gear = guaranteedWeapons(id);
    const w = getWeapon(gear[gear.length - 1])!, hp = getHero('garrick')!.maxHp, mods = picks ? modsOfRunes(picks) : undefined;
    for (let i = 0; i < N; i++) {
      const seed = mixSeed(20261209, i * 7919 + ch * 101);
      const a = runEncounter(enc, 'garrick', w, 99999, mixSeed(seed, 1), bot, TIMING_PROFILES.goodHeavy, createPrng(seed), { maxHp: 99999, mods });
      dealt += a.diag.dealt; turns += a.turns;
      const b = runEncounter(enc, 'garrick', w, hp, mixSeed(seed, 1), bot, TIMING_PROFILES.goodHeavy, createPrng(seed), { mods });
      if (b.won) wins++;
      n++;
    }
  }
  return { dpt: dealt / turns, turns: turns / n, win: wins / n };
};
if (N) {
  const base = run(null);
  console.log(`boss fights, ${N} seeds x ${CH.length} chapters x ${BOTS.length} bots\nno runes`.padEnd(50), `damage/turn ${base.dpt.toFixed(2)}  turns ${base.turns.toFixed(2)}  win ${(base.win * 100).toFixed(1)}%`);
  for (const [name, picks] of SETS) {
    if (ONLY && !name.includes(ONLY)) continue;
    const r = run(picks);
    console.log(name.padEnd(48), `damage ${((r.dpt / base.dpt - 1) * 100).toFixed(1).padStart(5)}%  turns ${((r.turns / base.turns - 1) * 100).toFixed(1).padStart(5)}%  win ${(r.win * 100).toFixed(1)}% (${((r.win - base.win) * 100).toFixed(1)})`);
  }
}

const med = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
if (PATHS) {
  const ends: SaveState[] = [];
  for (let i = 0; i < PATHS; i++) runPath(i, true, (s) => ends.push(s));
  const cost = (r: (typeof RUNES)[number], from: number, copies: number) => { let c = copies, t = 0; for (let l = from; l < 5; l++) { const free = Math.min(TEMPER_STRIKES, c); c -= free; t += (TEMPER_STRIKES - free) * TEMPER_STRIKE[r.rarity][l - 1]; } return t; };
  console.log(`\ncampaign end, ${PATHS} paths (median)`);
  console.log('kinds owned', med(ends.map((s) => ownedRunes(s).length)), ' spare copies', med(ends.map((s) => ownedRunes(s).reduce((a, r) => a + runeCopies(s, r.id), 0))));
  console.log('collection milestones reached: tokens', med(ends.map((s) => collectionTracks(s).reduce((a, t) => a + t.steps.reduce((b, x) => b + (x.reached && x.reward.kind === 'tokens' ? x.reward.amount : 0), 0), 0))), ' of all', collectionTracks(ends[0]).reduce((a, t) => a + t.steps.reduce((b, x) => b + (x.reward.kind === 'tokens' ? x.reward.amount : 0), 0), 0));
  console.log('tokens left', med(ends.map((s) => s.tokens)));
  console.log('tokens to finish the three best runes', med(ends.map((s) => ownedRunes(s).sort((a, b) => TEMPER_STRIKE[b.rarity][0] - TEMPER_STRIKE[a.rarity][0]).slice(0, 3).reduce((t, r) => t + cost(r, runeLevel(s, r.id), runeCopies(s, r.id)), 0))));
  console.log('tokens to finish every rune owned', med(ends.map((s) => ownedRunes(s).reduce((t, r) => t + cost(r, runeLevel(s, r.id), runeCopies(s, r.id)), 0))));
  for (const q of ['common', 'rare', 'epic', 'legendary', 'mythic'] as const) console.log(`  share of paths owning a ${q}`, (ends.filter((s) => ownedRunes(s).some((r) => r.rarity === q)).length / ends.length * 100).toFixed(1) + '%');
}
