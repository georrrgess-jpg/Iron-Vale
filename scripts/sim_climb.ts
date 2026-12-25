/**
 * IRONVALE — Belfry (climb mode) win-rate simulation (synthetic play profiles, NOT a player study).
 *
 * Run: npx tsx scripts/sim_climb.ts [runsPerCell=40] [--quick]
 *
 * Plays whole Belfry runs through the real run core (startRun, chooseNode, finishFight, pickBoon, restChoice) and
 * the real combat core (scripts/sim_combat.ts runEncounter, with the run's boon mods, opening guard / Attack and
 * carried HP). Reports, per profile and Toll: how often act 1 / act 2 / the whole run is cleared, median floors and
 * an estimate of minutes per run. Bot choices: elite fork when HP >= 60%, rest when HP < 70% (else train), boons
 * by a fixed preference (Flask only when low).
 */
import { runEncounter, TIMING_PROFILES, SECONDS_PER_TURN, type PolicyId } from './sim_combat';
import { activeRun, chooseNode, finishFight, fightSetup, floorOptions, getBoon, maxHpOf, pickBoon, restChoice, runEffects, startRun, FLOORS, type ClimbRun } from '../src/core/run';
import { createNewSave } from '../src/core/save';
import { MISSIONS } from '../src/core/content/campaign';
import { getWeapon } from '../src/core/content/items';
import { createPrng, mixSeed } from '../src/core/prng';
import type { CombatState, HeroId, SaveState } from '../src/core/types';

interface Profile { name: string; through: string; hero: HeroId; weapons: string[]; policy: PolicyId; timing: string }
const PROFILES: Profile[] = [
  { name: 'fresh (ch1 done, ch1 gear, Garrick, Good timing)', through: 'c1m8', hero: 'garrick', weapons: ['gatekeeper', 'twin_fangs', 'cindermaul'], policy: 'planned', timing: 'goodHeavy' },
  { name: 'fresh casual (mixed timing)', through: 'c1m8', hero: 'garrick', weapons: ['gatekeeper', 'twin_fangs', 'cindermaul'], policy: 'casual', timing: 'mixed' },
  { name: 'mid (ch4 done, Ruin / Deathknell, Bast)', through: 'c4m8', hero: 'bast', weapons: ['riftbreaker', 'bellbreaker'], policy: 'planned', timing: 'goodHeavy' },
  { name: 'practised (ch8 done, Perfect-heavy)', through: 'c8m8', hero: 'garrick', weapons: ['riftbreaker', 'bellbreaker', 'cindermaul'], policy: 'planned', timing: 'perfectHeavy' },
];
const PREF = ['peal', 'landslide', 'bastion', 'razor', 'headsman', 'whetstone', 'chime', 'buckler', 'cleaver', 'clapper', 'poultice', 'parry', 'chisel', 'hauberk', 'tuning', 'opener', 'palisade', 'metronome', 'oath', 'flask'];

function saveFor(p: Profile, seed: number): SaveState {
  const s = createNewSave(0, seed);
  const progress: SaveState['progress'] = {};
  for (const m of MISSIONS) { progress[m.id] = { cleared: true, stars: 2 }; if (m.id === p.through) break; }
  const owned = [...new Set([...s.ownedWeapons, ...p.weapons])];
  const heroes = [...new Set([...s.unlockedHeroes, p.hero])];
  return { ...s, progress, ownedWeapons: owned, unlockedHeroes: heroes };
}

interface RunOut { floors: number; acts: number; won: boolean; turns: number }

function playRun(p: Profile, toll: number, seed: number): RunOut {
  const rng = createPrng(mixSeed(seed, 0xc11));
  const weapon = p.weapons[seed % p.weapons.length];
  let s = saveFor(p, seed);
  const st = startRun(s, { hero: p.hero, weapon, toll, nowMs: 0, seed });
  if (st.error) {
    // Toll not unlocked in a fresh save: unlock it for the simulation
    s = { ...s, climb: { toll } } as SaveState;
    s = startRun(s, { hero: p.hero, weapon, toll, nowMs: 0, seed }).save;
  } else s = st.save;
  let turns = 0;
  for (let guard = 0; guard < 80; guard++) {
    const run = activeRun(s)!;
    if (run.stage === 'end') return { floors: run.floor, acts: run.stats.bosses, won: !!run.end?.won, turns };
    if (run.stage === 'map') {
      const opts = floorOptions(run.seed, run.floor);
      const frac = run.hp / maxHpOf(run);
      let pickK = opts[0];
      if (opts.includes('elite') && frac >= 0.6) pickK = 'elite';
      if (opts.includes('rest') && frac < 0.55) pickK = 'rest';
      else if (opts.includes('treasure')) pickK = 'treasure';
      s = chooseNode(s, pickK).save;
      continue;
    }
    if (run.stage === 'rest') { s = restChoice(s, run.hp / maxHpOf(run) < 0.7 ? 'heal' : 'train').save; continue; }
    if (run.stage === 'draft') {
      const ids = run.offer!.ids;
      const low = run.hp / maxHpOf(run) < 0.35;
      const best = low && ids.includes('flask') ? 'flask' : [...ids].sort((a, b) => PREF.indexOf(a) - PREF.indexOf(b))[0];
      s = pickBoon(s, getBoon(best) ? best : ids[0]).save;
      continue;
    }
    if (run.stage === 'fight') {
      const { encounter, mods, maxHp } = fightSetup(run);
      const eff = runEffects(run);
      const r = runEncounter(encounter, run.hero, getWeapon(run.weapon)!, run.hp, mixSeed(seed, run.floor + 1), p.policy, TIMING_PROFILES[p.timing], rng,
        { maxHp, mods, openingGuard: eff.openingGuard, openingUnits: eff.openingUnits, ult: run.ult });
      turns += r.turns;
      const c: CombatState = JSON.parse(JSON.stringify(run.combat));
      c.phase = r.won ? 'victory' : 'defeat';
      c.hp = r.won ? r.hp : 0;
      c.stats.damageTaken = r.diag.taken;
      c.stats.turns = r.turns;
      c.ult = r.ult;
      s = finishFight(s, c).save;
      continue;
    }
  }
  const run = activeRun(s) as ClimbRun;
  return { floors: run.floor, acts: run.stats.bosses, won: false, turns };
}

const args = process.argv.slice(2);
const N = Number(args.find((a, i) => /^\d+$/.test(a) && args[i - 1] !== '--only') ?? (args.includes('--quick') ? 12 : 40));
const pct = (n: number, d: number) => `${Math.round((100 * n) / Math.max(1, d))}%`;
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)] ?? 0; };

console.log(`Belfry runs: ${N} per cell, ${FLOORS} floors (3 acts). Minutes = turns x ${SECONDS_PER_TURN} s / 60.\n`);
console.log('| Profile | Toll | Act 1 cleared | Act 2 cleared | Full run | Median floors | Median min (all runs) |');
console.log('| --- | --- | --- | --- | --- | --- | --- |');
const cells: Array<[Profile, number[]]> = [
  [PROFILES[0], [0, 1]], [PROFILES[1], [0]], [PROFILES[2], [0, 2, 3]], [PROFILES[3], [0, 3, 5]],
];
const only = args.includes('--only') ? Number(args[args.indexOf('--only') + 1]) : -1;
for (const [ci, [p, tolls]] of cells.entries()) {
  if (only >= 0 && ci !== only) continue;
  for (const toll of tolls) {
    const outs: RunOut[] = [];
    for (let i = 0; i < N; i++) outs.push(playRun(p, toll, mixSeed(20261215, i * 31 + toll)));
    const a1 = outs.filter((o) => o.acts >= 1).length, a2 = outs.filter((o) => o.acts >= 2).length, w = outs.filter((o) => o.won).length;
    console.log(`| ${p.name} | ${toll} | ${pct(a1, N)} | ${pct(a2, N)} | ${pct(w, N)} | ${median(outs.map((o) => o.floors))} | ${Math.round(median(outs.map((o) => o.turns)) * SECONDS_PER_TURN / 60)} |`);
  }
}
