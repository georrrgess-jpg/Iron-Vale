/**
 * IRONVALE — lifetime counters for Feats (see core/feats.ts and docs/FEATS.md).
 *
 * Only the numbers the save did not already keep live here, in one optional object `featStats` (additive; SAVE_VERSION unchanged).
 * Everything else a feat reads (stars, chests opened, weapons, Mastery, Warden level, streak) comes straight from the save.
 *
 * This module imports nothing but types so the one-line hooks in contracts.ts, progression.ts and daily3.ts never form an import cycle.
 *
 * Idempotence: every hook is called behind an existing guard.
 *  - `noteFeatProgress`: contracts.recordProgressEvents passes only the events it has not seen (event ids are unique and remembered).
 *  - `noteFeatWin`: completeMission calls it inside its `claimedTx` guard.
 *  - `noteFeatToday`: markDaily3Claimed calls it only when today's bonus flips from unclaimed to claimed.
 *  - `featEvent` (climb run end): remembers the last 16 run ids; an event without an id is ignored (it could not be de-duplicated).
 *
 * Backfill: a save without `featStats` reads an estimate built from what it already has (Perfect strikes total, fights won, bosses
 * cleared), so a returning player sees real progress at once. The first hook that writes freezes that estimate as the base.
 */
import type { SaveState } from './types';

export interface FeatStats {
  v: 1;
  /** Perfect strikes */ ps: number;
  /** Perfect guards */ pg: number;
  /** placements that cleared 2+ lines */ mc: number;
  /** placements that cleared 3+ lines */ tc: number;
  /** strikes that broke armor */ ar: number;
  /** hero abilities used */ ab: number;
  /** missions won */ wins: number;
  /** missions won without taking damage */ fl: number;
  /** boss missions won without taking damage */ fb: number;
  /** missions won under 20% health */ cc: number;
  /** missions won in 6 turns or fewer */ qw: number;
  /** boss missions won (repeats count) */ bw: number;
  /** Today boards completed (bonus claimed) */ td: number;
  /** climb: runs finished, runs won, best floor, best score, highest heat won */
  runs: number; rw: number; floor: number; score: number; heat: number;
  /** climb run ids already counted (last 16) */
  rid: string[];
}

/** The climb mode reports a finished run through this (MODE calls `featEvent(save, ev)` once per run end). */
export type FeatEvent = { kind: 'runEnd'; id: string; floor: number; score: number; heat: number; won: boolean };

type Ext = SaveState & { featStats?: Partial<FeatStats>; best?: { perfectsTotal?: number; fightsWon?: number }; daily3?: { claimed?: boolean } };
const nz = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
const sumValues = (r: Record<string, number> | undefined): number => Object.values(r ?? {}).reduce((n, v) => n + nz(v), 0);
export const RUN_IDS_KEEP = 16;
/** A "quick" win: the mission's turn count at most this. */
export const QUICK_TURNS = 6;

/** Missions won, from the counters the save already had (hero wins are bumped once per won mission; `best.fightsWon` by the result screen). */
export function legacyWins(save: SaveState): number {
  const e = save as Ext;
  return Math.max(sumValues(save.heroWins), nz(e.best?.fightsWon));
}

/**
 * Estimated counters for a save that has never written `featStats`. Kept on the low side: the numbers the save never recorded
 * (Perfect guards, multi-line clears, armor breaks, abilities) are a fraction of the wins, so nothing is handed out that was not played.
 */
export function backfillFeatStats(save: SaveState): FeatStats {
  const e = save as Ext;
  const wins = legacyWins(save);
  const ps = nz(e.best?.perfectsTotal);
  const bosses = (save.trophies ?? []).filter((t) => /^trophy_c\d+$/.test(t)).length;
  return {
    v: 1, ps, pg: Math.floor(ps * 0.5), mc: Math.floor(wins * 0.5), tc: Math.floor(wins * 0.05), ar: wins, ab: Math.floor(wins * 0.5),
    wins, fl: 0, fb: 0, cc: 0, qw: 0, bw: bosses, td: e.daily3?.claimed ? 1 : 0, runs: 0, rw: 0, floor: 0, score: 0, heat: 0, rid: [],
  };
}

/** The live counters (stored ones, or the backfill estimate). Junk values read as 0. */
export function featStatsOf(save: SaveState): FeatStats {
  const raw = (save as Ext).featStats;
  if (!raw || typeof raw !== 'object') return backfillFeatStats(save);
  const k = (n: keyof FeatStats) => nz(raw[n]);
  return {
    v: 1, ps: k('ps'), pg: k('pg'), mc: k('mc'), tc: k('tc'), ar: k('ar'), ab: k('ab'), wins: k('wins'), fl: k('fl'), fb: k('fb'), cc: k('cc'), qw: k('qw'), bw: k('bw'), td: k('td'),
    runs: k('runs'), rw: k('rw'), floor: k('floor'), score: k('score'), heat: k('heat'),
    rid: Array.isArray(raw.rid) ? raw.rid.filter((x): x is string => typeof x === 'string').slice(-RUN_IDS_KEEP) : [],
  };
}

const write = (save: SaveState, st: FeatStats): SaveState => ({ ...save, featStats: st } as SaveState);

/** The progress-event shape the contracts module already records (only the fields used here). */
export interface FeatProgressEvent { kind: string; grade?: string; value?: number; practice?: boolean }

/** Fold fresh (never seen) combat progress events into the counters. Returns the same save when nothing counts. */
export function noteFeatProgress(save: SaveState, events: readonly FeatProgressEvent[]): SaveState {
  let st: FeatStats | null = null;
  const get = () => (st ??= featStatsOf(save));
  for (const ev of events) {
    if (!ev || ev.practice) continue;
    if (ev.kind === 'strike' && ev.grade === 'perfect') get().ps++;
    else if (ev.kind === 'guard' && ev.grade === 'perfect') get().pg++;
    else if (ev.kind === 'armor_break') get().ar++;
    else if (ev.kind === 'ability_used') get().ab++;
    else if (ev.kind === 'multi_clear') { const v = nz(ev.value); if (v >= 2) get().mc++; if (v >= 3) get().tc++; }
  }
  return st ? write(save, st) : save;
}

/** One won mission (call inside the claimedTx guard of completeMission). */
export function noteFeatWin(save: SaveState, w: { boss: boolean; damageTaken: number; hpFraction: number; turns?: number }): SaveState {
  const st = featStatsOf(save);
  st.wins++;
  const flawless = Number.isFinite(w.damageTaken) && w.damageTaken <= 0;
  if (flawless) st.fl++;
  if (w.boss) { st.bw++; if (flawless) st.fb++; }
  if (Number.isFinite(w.hpFraction) && w.hpFraction > 0 && w.hpFraction < 0.2) st.cc++;
  if (typeof w.turns === 'number' && w.turns > 0 && w.turns <= QUICK_TURNS) st.qw++;
  return write(save, st);
}

/** Today's bonus was just claimed (call only on the unclaimed -> claimed flip). */
export function noteFeatToday(save: SaveState): SaveState {
  const st = featStatsOf(save);
  st.td++;
  return write(save, st);
}

/**
 * Pure event interface for other modes. `runEnd`: a finished climb run (won or not). Idempotent per run id.
 * floor = highest floor reached, score = the run's score, heat = the run's heat level (difficulty), won = the run was completed.
 */
export function featEvent(save: SaveState, ev: FeatEvent): SaveState {
  if (!ev || ev.kind !== 'runEnd' || typeof ev.id !== 'string' || !ev.id) return save;
  const st = featStatsOf(save);
  if (st.rid.includes(ev.id)) return save;
  st.runs++;
  st.floor = Math.max(st.floor, nz(ev.floor));
  st.score = Math.max(st.score, nz(ev.score));
  if (ev.won) { st.rw++; st.heat = Math.max(st.heat, nz(ev.heat)); }
  st.rid = [...st.rid, ev.id].slice(-RUN_IDS_KEEP);
  return write(save, st);
}
