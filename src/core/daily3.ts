/**
 * IRONVALE — "Today" board: three small daily objectives (pure, deterministic, idempotent).
 *
 * Generated from the local calendar day (the same day the daily gift and the Warden day caps use) and nothing else random: the same
 * day gives the same three goals on every device. Progress comes from the existing mission victory (completeMission calls
 * `noteDailyWin` inside its claimedTx guard, so a reload or a second call counts nothing twice) and from the chest counter
 * (`chestsOpened`, bumped by openChest; the goal counts opens since the board was first seen today).
 *
 * Save fields (optional, additive, SAVE_VERSION unchanged):
 *  - `daily3`        { day, ids, progress, claimed, seen, base }   today's board; replaced lazily on the first touch of a new day
 *  - `chestsOpened`  lifetime count of opened chests
 * Paying the all-three bonus lives in goals.ts (it needs chests; this file stays free of a chest.ts cycle).
 */
import { noteFeatToday } from './feat_stats';
import type { SaveState } from './types';
import { createPrng, mixSeed } from './prng';
import { xpDayKey } from './xp';
import { getHero } from './content/items';

export type D3Kind = 'wins' | 'perfects' | 'guards' | 'multi' | 'chest' | 'hero_win';
export interface Daily3State { day: number; ids: string[]; progress: number[]; claimed: boolean; seen: string[]; base: number }
type Ext = SaveState & { daily3?: Daily3State; chestsOpened?: number; clockHigh?: number };
const ext = (s: SaveState): Ext => s as Ext;
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const nz = (v: unknown): number => (isNum(v) && v > 0 ? Math.floor(v) : 0);

/** All-three bonus (kept small on purpose: see docs/LOOP.md and scripts/sim_retention.ts for the income check). */
export const D3_BONUS = { tokens: 0, chest: true, xp: 36 } as const;
/** The bonus as a player reads it. */
export const D3_REWARD_LABEL = 'Victory Chest + XP';
/** XP per finished goal, paid together with the bonus. */
export const D3_GOAL_XP = 8;
export const D3_SEEN_KEEP = 8;

const TARGET: Record<D3Kind, number> = { wins: 2, perfects: 3, guards: 3, multi: 1, chest: 1, hero_win: 1 };
const SKILL: readonly D3Kind[] = ['perfects', 'guards', 'multi'];

export interface DailyGoalView {
  id: string; kind: D3Kind; title: string; detail: string;
  progress: number; target: number; done: boolean;
}
export interface DailyBoard {
  day: number; goals: DailyGoalView[]; doneCount: number; allDone: boolean; claimed: boolean;
  /** all three done and the bonus not yet claimed */
  claimable: boolean;
  /** what the bonus pays (tokens, a Victory Chest, XP including the per-goal share) */
  reward: { tokens: number; chest: boolean; xp: number };
}

/** The local day number of `nowMs`, never earlier than the clock high-water mark (a rewound clock does not reopen a day). */
export function boardDay(save: SaveState, nowMs: number): number {
  const hi = isNum(ext(save).clockHigh) ? ext(save).clockHigh! : 0;
  return xpDayKey(Math.max(nowMs, hi));
}

/** The board opens after the first mission is cleared (the tutorial runs the player's first fight). */
export const boardUnlocked = (save: SaveState): boolean => !!save.progress?.c1m1?.cleared;

const heroPool = (save: SaveState): string[] => save.unlockedHeroes.filter((h) => !!getHero(h)).slice().sort();

/** Today's three goal ids for a day number and a save (the hero goal needs a second hero). Deterministic. */
export function planDay(save: SaveState, day: number): string[] {
  const rng = createPrng(mixSeed(Math.floor(day), 7331));
  const heroes = heroPool(save);
  const out: string[] = [];
  // slot 1: volume
  if (heroes.length >= 2 && rng.next() < 0.5) out.push(`hero_win:${heroes[rng.int(heroes.length)]}`);
  else out.push('wins');
  // slot 2: skill
  const skill = SKILL[rng.int(SKILL.length)];
  out.push(skill);
  // slot 3: a chest, or a different skill goal
  const rest = SKILL.filter((k) => k !== skill);
  out.push(rng.next() < 0.6 ? 'chest' : rest[rng.int(rest.length)]);
  return out;
}

const kindOf = (id: string): D3Kind => id.split(':')[0] as D3Kind;
const heroOf = (id: string): string => id.split(':')[1] ?? '';
const validId = (id: unknown): id is string => typeof id === 'string' && kindOf(id) in TARGET;

function describe(id: string): { title: string; detail: string; target: number } {
  const k = kindOf(id);
  const target = TARGET[k] ?? 1;
  switch (k) {
    case 'wins': return { title: `Win ${target} fights`, detail: 'Win any missions', target };
    case 'perfects': return { title: `Land ${target} Perfect strikes`, detail: 'Hit the bright centre of the sweep', target };
    case 'guards': return { title: `Land ${target} Perfect guards`, detail: 'Block on time while you win', target };
    case 'multi': return { title: 'Clear 2 lines with one piece', detail: 'Once, in a won fight', target };
    case 'chest': return { title: 'Open a chest', detail: 'Any Victory Chest', target };
    case 'hero_win': { const n = getHero(heroOf(id))?.name ?? 'your hero'; return { title: `Win with ${n}`, detail: `Equip ${n}, then win a fight`, target }; }
  }
  return { title: id, detail: '', target };
}

/** The stored board when it is today's and well formed, else null. */
function stored(save: SaveState, day: number): Daily3State | null {
  const d = ext(save).daily3;
  if (!d || d.day !== day || !Array.isArray(d.ids) || d.ids.length !== 3 || !d.ids.every(validId) || !Array.isArray(d.progress) || d.progress.length !== 3) return null;
  return { day, ids: d.ids.slice(), progress: d.progress.map(nz), claimed: d.claimed === true, seen: Array.isArray(d.seen) ? d.seen.filter((x) => typeof x === 'string') : [], base: nz(d.base) };
}

/** Make sure today's board exists in the save (a no-op object-wise when it does). Null-safe for a locked board. */
export function ensureDaily3(save: SaveState, nowMs: number): SaveState {
  if (!isNum(nowMs) || !boardUnlocked(save)) return save;
  const day = boardDay(save, nowMs);
  if (!isNum(day)) return save;
  const cur = ext(save).daily3;
  if (cur && stored(save, day)) return save;
  const next: Daily3State = { day, ids: planDay(save, day), progress: [0, 0, 0], claimed: false, seen: [], base: nz(ext(save).chestsOpened) };
  return { ...save, daily3: next } as SaveState;
}

/** Today's board as the UI shows it. Pure: a board that has not been stored yet reads as zero progress. */
export function dailyBoard(save: SaveState, nowMs: number): DailyBoard | null {
  if (!boardUnlocked(save)) return null;
  const day = boardDay(save, nowMs);
  if (!isNum(day)) return null;
  const st = stored(save, day);
  const ids = st?.ids ?? planDay(save, day);
  const goals: DailyGoalView[] = ids.map((id, i) => {
    const d = describe(id);
    const raw = kindOf(id) === 'chest' ? (st ? nz(ext(save).chestsOpened) - st.base : 0) : st?.progress[i] ?? 0;
    const progress = Math.max(0, Math.min(d.target, raw));
    return { id, kind: kindOf(id), title: d.title, detail: d.detail, progress, target: d.target, done: progress >= d.target };
  });
  const doneCount = goals.filter((g) => g.done).length;
  const allDone = doneCount === 3;
  const claimed = st?.claimed ?? false;
  return {
    day, goals, doneCount, allDone, claimed, claimable: allDone && !claimed,
    reward: { tokens: D3_BONUS.tokens, chest: D3_BONUS.chest, xp: D3_BONUS.xp + 3 * D3_GOAL_XP },
  };
}

export interface DailyWinEvent {
  txId: string;
  hero: string;
  stats?: { perfectStrikes?: number; perfectGuards?: number; maxLinesOnePlacement?: number };
  nowMs?: number;
}

/** Count one won mission toward today's goals. Idempotent per txId. Without a clock it counts nothing. */
export function noteDailyWin(save: SaveState, ev: DailyWinEvent): SaveState {
  if (ev.nowMs === undefined || !isNum(ev.nowMs)) return save;
  const s = ensureDaily3(save, ev.nowMs);
  const day = boardDay(s, ev.nowMs);
  const st = stored(s, day);
  if (!st || st.seen.includes(ev.txId)) return s;
  const stats = ev.stats ?? {};
  const progress = st.progress.slice();
  st.ids.forEach((id, i) => {
    const k = kindOf(id);
    const cap = TARGET[k];
    let add = 0;
    if (k === 'wins') add = 1;
    else if (k === 'perfects') add = nz(stats.perfectStrikes);
    else if (k === 'guards') add = nz(stats.perfectGuards);
    else if (k === 'multi') add = nz(stats.maxLinesOnePlacement) >= 2 ? 1 : 0;
    else if (k === 'hero_win') add = ev.hero === heroOf(id) ? 1 : 0;
    progress[i] = Math.min(cap, progress[i] + add);
  });
  const seen = [...st.seen, ev.txId].slice(-D3_SEEN_KEEP);
  return { ...s, daily3: { ...st, progress, seen } } as SaveState;
}

/** Lifetime chests opened (the 'Open a chest' goal reads the difference to its baseline). */
export const chestsOpenedOf = (save: SaveState): number => nz(ext(save).chestsOpened);
export const withChestOpened = (save: SaveState): SaveState => ({ ...save, chestsOpened: nz(ext(save).chestsOpened) + 1 } as SaveState);

/** Mark today's bonus as paid (goals.ts pays it). */
export function markDaily3Claimed(save: SaveState, nowMs: number): SaveState {
  const s = ensureDaily3(save, nowMs);
  const st = stored(s, boardDay(s, nowMs));
  return st ? (st.claimed ? s : noteFeatToday({ ...s, daily3: { ...st, claimed: true } } as SaveState)) : s;
}
