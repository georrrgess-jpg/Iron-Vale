/**
 * IRONVALE — Mastery: a rank ladder per weapon (ranks 1-10) and a lighter Hero Mastery (ranks 1-5).
 * Pure, deterministic, immutable. All numbers live in balance.ts.
 *
 * Storage (all optional, additive; save version unchanged):
 *  - weapon XP = legacy `mastery[weapon]` (capped at 30) + `masteryExtra[weapon]` (everything past 30).
 *    Legacy ranks map exactly: M1/M2/M3 (5/15/30 points) are ranks 2/3/4, so no old save loses anything.
 *  - `masteryClaims[weapon]` / `heroClaims[hero]`: bitmask of claimed ranks. A reward is claimable once its
 *    rank is reached and its bit is clear; claiming is idempotent and a reward is never lost.
 *  - `heroWins[hero]`: fights won with the hero.
 *  - `masteryDay`: UTC day index of the last first-win-of-the-day bonus.
 */
import type { HeroId, SaveState } from './types';
import { getWeapon, HEROES } from './content/items';
import { makeChest } from './chest';
import { awardXp, summaryOf, xpForHeroRanks, xpForMasteryRanks, type XpSummary } from './xp';
import {
  MASTERY_BONUS, MASTERY_MAX, MASTERY_MAX_RANK, MASTERY_OPENING_GUARD, MASTERY_OPENING_UNITS, MASTERY_RANK_NAMES, MASTERY_RANK_XP,
  MASTERY_REWARDS, MASTERY_XP_CAP, HERO_RANK_NAMES, HERO_RANK_WINS, HERO_REWARDS, type MasteryRewardDef, type MasteryTrim,
} from './balance';

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const pos = (v: unknown): number => (isNum(v) && v > 0 ? Math.floor(v) : 0);
const MS_DAY = 86_400_000;

// ---------------------------------------------------------------- weapon rank

/** Total mastery XP of a weapon (legacy points + extra). */
export function weaponXp(save: Pick<SaveState, 'mastery'> & Partial<Pick<SaveState, 'masteryExtra'>>, weaponId: string): number {
  return Math.min(MASTERY_XP_CAP, pos(save.mastery?.[weaponId]) + pos(save.masteryExtra?.[weaponId]));
}

/** Rank 1..10 for a given XP total. */
export function rankForXp(xp: number): number {
  let r = 1;
  for (let i = 1; i < MASTERY_RANK_XP.length; i++) if (xp >= MASTERY_RANK_XP[i]) r = i + 1;
  return r;
}
export const rankName = (rank: number): string => MASTERY_RANK_NAMES[Math.max(1, Math.min(MASTERY_MAX_RANK, rank)) - 1];
/** Legacy M-level (0..3) a rank corresponds to. */
export const legacyLevelForRank = (rank: number): 0 | 1 | 2 | 3 => (Math.max(0, Math.min(3, rank - 1)) as 0 | 1 | 2 | 3);
export const rewardForRank = (rank: number): MasteryRewardDef | null => MASTERY_REWARDS[rank - 2] ?? null;

export interface MasteryStatus {
  weaponId: string;
  xp: number;
  rank: number;
  name: string;
  /** XP floor of the current rank and of the next (null at max rank) */
  floor: number;
  next: number | null;
  /** 0..1 progress inside the current rank (1 at max) */
  progress: number;
  maxed: boolean;
  trim: MasteryTrim | null;
  /** weapon title once earned, e.g. 'Ruin Master' */
  title: string | null;
  perks: { guard: number; units: number };
  /** ranks with an unclaimed token/chest reward */
  claimable: number[];
}

export function claimedMask(save: Partial<Pick<SaveState, 'masteryClaims'>>, weaponId: string): number { return pos(save.masteryClaims?.[weaponId]); }
const bit = (rank: number) => 2 ** (rank - 1);
const has = (mask: number, rank: number) => Math.floor(mask / bit(rank)) % 2 === 1;

/** Cosmetic trim earned at a rank (highest reached). */
export function trimForRank(rank: number): MasteryTrim | null {
  let t: MasteryTrim | null = null;
  for (let r = 2; r <= Math.min(rank, MASTERY_MAX_RANK); r++) t = rewardForRank(r)?.trim ?? t;
  return t;
}
/** The rank whose title is held at `rank` (the highest title rank reached), or 0 before the first title. */
export function titleRank(rank: number): number {
  let best = 0;
  for (let r = 2; r <= Math.min(rank, MASTERY_MAX_RANK); r++) if (rewardForRank(r)?.title) best = r;
  return best;
}
/** The next rank above `rank` that earns a new title, or null when none is left. */
export function nextTitleRank(rank: number): number | null {
  for (let r = Math.max(2, rank + 1); r <= MASTERY_MAX_RANK; r++) if (rewardForRank(r)?.title) return r;
  return null;
}
/** Title earned at a rank, for a weapon name (named after the rank that granted it, e.g. 'Ruin Master' from rank 6). */
export function titleForRank(weaponName: string, rank: number): string | null {
  const best = titleRank(rank);
  return best ? `${weaponName} ${rankName(best)}` : null;
}
/** Permanent opening perks earned at a rank (small, first turn of each campaign fight only). */
export function perksForRank(rank: number): { guard: number; units: number } {
  let guard = 0, units = 0;
  for (let r = 2; r <= Math.min(rank, MASTERY_MAX_RANK); r++) {
    const p = rewardForRank(r)?.perk;
    if (p === 'opening_guard') guard = MASTERY_OPENING_GUARD;
    if (p === 'opening_edge') units = MASTERY_OPENING_UNITS;
  }
  return { guard, units };
}
const claimable = (rank: number, mask: number): number[] => {
  const out: number[] = [];
  for (let r = 2; r <= rank; r++) { const rw = rewardForRank(r); if (rw && (rw.tokens || rw.chest) && !has(mask, r)) out.push(r); }
  return out;
};

export function masteryStatus(save: Pick<SaveState, 'mastery'> & Partial<Pick<SaveState, 'masteryExtra' | 'masteryClaims'>>, weaponId: string): MasteryStatus {
  const xp = weaponXp(save, weaponId);
  const rank = rankForXp(xp);
  const floor = MASTERY_RANK_XP[rank - 1];
  const next = rank >= MASTERY_MAX_RANK ? null : MASTERY_RANK_XP[rank];
  const w = getWeapon(weaponId);
  return {
    weaponId, xp, rank, name: rankName(rank), floor, next,
    progress: next === null ? 1 : (xp - floor) / (next - floor),
    maxed: rank >= MASTERY_MAX_RANK,
    trim: trimForRank(rank),
    title: titleForRank(w?.name ?? weaponId, rank),
    perks: perksForRank(rank),
    claimable: claimable(rank, claimedMask(save, weaponId)),
  };
}

/** The next rank's reward (for the preview), or null at max. */
export function nextReward(status: MasteryStatus): { rank: number; reward: MasteryRewardDef } | null {
  if (status.maxed) return null;
  const rank = status.rank + 1;
  const reward = rewardForRank(rank);
  return reward ? { rank, reward } : null;
}

/** Short reward line: '15 tokens, bronze trim'. */
export function rewardText(r: MasteryRewardDef): string {
  const parts: string[] = [];
  if (r.tokens) parts.push(`${r.tokens} tokens`);
  if (r.chest) parts.push(r.chest === 'epic' ? 'Epic+ Chest' : 'Victory Chest');
  if (r.trim) parts.push(`${r.trim[0].toUpperCase()}${r.trim.slice(1)} aura`);
  if (r.perk === 'opening_guard') parts.push(`+${MASTERY_OPENING_GUARD} opening guard`);
  if (r.perk === 'opening_edge') parts.push(`+${MASTERY_OPENING_UNITS} opening Attack`);
  if (r.title) parts.push('title');
  return parts.join(', ');
}

// ---------------------------------------------------------------- granting XP

/** Add XP to an owned weapon: legacy points first (up to 30), then masteryExtra. Total capped at MASTERY_XP_CAP. */
export function grantWeaponXp(save: SaveState, weaponId: string, xp: number): { save: SaveState; gained: number; rankBefore: number; rankAfter: number } {
  const before = weaponXp(save, weaponId);
  const rankBefore = rankForXp(before);
  if (!getWeapon(weaponId) || !save.ownedWeapons.includes(weaponId) || xp <= 0) return { save, gained: 0, rankBefore, rankAfter: rankBefore };
  const after = Math.min(MASTERY_XP_CAP, before + Math.floor(xp));
  const gained = after - before;
  if (gained <= 0) return { save, gained: 0, rankBefore, rankAfter: rankBefore };
  const legacy = Math.min(MASTERY_MAX, after);
  const extra = after - legacy;
  const next: SaveState = { ...save, mastery: { ...save.mastery, [weaponId]: legacy }, ...(extra > 0 ? { masteryExtra: { ...(save.masteryExtra ?? {}), [weaponId]: extra } } : {}) };
  return { save: next, gained, rankBefore, rankAfter: rankForXp(after) };
}

export interface XpLine { id: 'win' | 'boss' | 'strikes' | 'guards' | 'lines' | 'daily'; label: string; xp: number }
export interface WinStats { perfectStrikes: number; perfectGuards: number; maxLinesOnePlacement: number }

/** XP bonus lines for a win (pure). `firstOfDay` is decided by the caller from the day index. */
export function winXpLines(boss: boolean, stats: Partial<WinStats> | undefined, firstOfDay: boolean): XpLine[] {
  const l: XpLine[] = [boss ? { id: 'boss', label: 'Boss felled', xp: 2 } : { id: 'win', label: 'Victory', xp: 1 }];
  const st = stats ?? {};
  if ((st.perfectStrikes ?? 0) >= MASTERY_BONUS.perfectStrikes.need) l.push({ id: 'strikes', label: 'Perfect strikes', xp: MASTERY_BONUS.perfectStrikes.xp });
  if ((st.perfectGuards ?? 0) >= MASTERY_BONUS.perfectGuards.need) l.push({ id: 'guards', label: 'Perfect guards', xp: MASTERY_BONUS.perfectGuards.xp });
  const lines = st.maxLinesOnePlacement ?? 0;
  if (lines >= MASTERY_BONUS.tripleLine.need) l.push({ id: 'lines', label: 'Triple clear', xp: MASTERY_BONUS.tripleLine.xp });
  else if (lines >= MASTERY_BONUS.multiLine.need) l.push({ id: 'lines', label: 'Multi-line clear', xp: MASTERY_BONUS.multiLine.xp });
  if (firstOfDay) l.push({ id: 'daily', label: 'First win today', xp: MASTERY_BONUS.firstOfDay });
  return l;
}

export const dayIndex = (nowMs: number): number => Math.floor(nowMs / MS_DAY);

export interface MasteryAward {
  weaponId: string;
  lines: XpLine[];
  total: number;
  xpBefore: number;
  xpAfter: number;
  rankBefore: number;
  rankAfter: number;
  /** ranks gained, each with its reward (for the rank-up moment) */
  rankUps: number[];
  heroId: string | null;
  heroWinsAfter: number;
  heroRankBefore: number;
  heroRankAfter: number;
}

/** Apply a campaign win: weapon XP lines + hero win. Idempotence is the caller's (completeMission's claimedTx). */
export function applyWinMastery(save: SaveState, weaponId: string, heroId: string | null, boss: boolean, stats: Partial<WinStats> | undefined, nowMs: number | undefined): { save: SaveState; award: MasteryAward | null } {
  let s = save;
  const day = isNum(nowMs) ? dayIndex(nowMs) : null;
  const firstOfDay = day !== null && day !== s.masteryDay;
  const lines = winXpLines(boss, stats, firstOfDay);
  const total = lines.reduce((n, x) => n + x.xp, 0);
  const xpBefore = weaponXp(s, weaponId);
  const g = grantWeaponXp(s, weaponId, total);
  s = g.save;
  if (firstOfDay && day !== null && g.gained > 0) s = { ...s, masteryDay: day };
  let hb = 1, ha = 1, hw = 0;
  if (heroId && HEROES.some((h) => h.id === heroId)) {
    hw = pos(s.heroWins?.[heroId]);
    hb = heroRankForWins(hw);
    hw += 1;
    ha = heroRankForWins(hw);
    s = { ...s, heroWins: { ...(s.heroWins ?? {}), [heroId]: hw } };
  }
  const owned = !!getWeapon(weaponId) && s.ownedWeapons.includes(weaponId);
  const award: MasteryAward | null = owned || heroId ? {
    weaponId, lines: owned ? lines : [], total: g.gained, xpBefore, xpAfter: weaponXp(s, weaponId),
    rankBefore: g.rankBefore, rankAfter: g.rankAfter,
    rankUps: Array.from({ length: Math.max(0, g.rankAfter - g.rankBefore) }, (_, i) => g.rankBefore + 1 + i),
    heroId: heroId ?? null, heroWinsAfter: hw, heroRankBefore: hb, heroRankAfter: ha,
  } : null;
  return { save: s, award };
}

// ---------------------------------------------------------------- claiming

export interface MasteryClaim { save: SaveState; ok: boolean; tokens: number; chests: string[]; ranks: number[]; /** player-level XP paid for the claimed ranks */ xp?: XpSummary }
const noClaim = (save: SaveState): MasteryClaim => ({ save, ok: false, tokens: 0, chests: [], ranks: [] });

function payOut(save: SaveState, key: string, r: MasteryRewardDef, chapter: number): { save: SaveState; tokens: number; chest: string | null } {
  let s = save;
  let chest: string | null = null;
  if (r.tokens) s = { ...s, tokens: s.tokens + r.tokens };
  if (r.chest) {
    let id = `chest_${key}`;
    for (let n = 2; s.chests.some((c) => c.id === id); n++) id = `chest_${key}_${n}`;
    const entry = makeChest(s, id, Math.max(1, chapter), 'mastery');
    s = { ...s, chests: [...s.chests, r.chest === 'epic' ? { ...entry, epicPlus: true } : entry] };
    chest = id;
  }
  return { save: s, tokens: r.tokens ?? 0, chest };
}

/** Claim one weapon rank reward, or (rank omitted) every ready reward of the weapon. Idempotent. */
export function claimWeaponReward(save: SaveState, weaponId: string, chapter: number, rank?: number): MasteryClaim {
  if (!getWeapon(weaponId) || !save.ownedWeapons.includes(weaponId)) return noClaim(save);
  const st = masteryStatus(save, weaponId);
  const ranks = rank === undefined ? st.claimable : st.claimable.filter((r) => r === rank);
  if (!ranks.length) return noClaim(save);
  let s = save;
  let mask = claimedMask(save, weaponId);
  let tokens = 0;
  const chests: string[] = [];
  for (const r of ranks) {
    const rw = rewardForRank(r)!;
    const p = payOut(s, `mastery_${weaponId}_${r}`, rw, chapter);
    s = p.save; tokens += p.tokens; if (p.chest) chests.push(p.chest);
    mask += bit(r);
  }
  s = { ...s, masteryClaims: { ...(s.masteryClaims ?? {}), [weaponId]: mask } };
  const xa = awardXp(s, xpForMasteryRanks(ranks));
  return { save: xa.save, ok: true, tokens, chests, ranks, xp: summaryOf(xa) };
}

// ---------------------------------------------------------------- hero mastery

export function heroRankForWins(wins: number): number {
  let r = 1;
  for (let i = 1; i < HERO_RANK_WINS.length; i++) if (wins >= HERO_RANK_WINS[i]) r = i + 1;
  return r;
}
export const heroRankName = (rank: number): string => HERO_RANK_NAMES[Math.max(1, Math.min(HERO_RANK_NAMES.length, rank)) - 1];
export const heroRewardForRank = (rank: number): MasteryRewardDef | null => HERO_REWARDS[rank - 2] ?? null;

export interface HeroMasteryStatus { heroId: string; wins: number; rank: number; name: string; next: number | null; progress: number; maxed: boolean; claimable: number[] }
export function heroMasteryStatus(save: Partial<Pick<SaveState, 'heroWins' | 'heroClaims'>>, heroId: string): HeroMasteryStatus {
  const wins = pos(save.heroWins?.[heroId]);
  const rank = heroRankForWins(wins);
  const max = HERO_RANK_NAMES.length;
  const floor = HERO_RANK_WINS[rank - 1];
  const next = rank >= max ? null : HERO_RANK_WINS[rank];
  const mask = pos(save.heroClaims?.[heroId]);
  const ready: number[] = [];
  for (let r = 2; r <= rank; r++) if (heroRewardForRank(r) && !has(mask, r)) ready.push(r);
  return { heroId, wins, rank, name: heroRankName(rank), next, progress: next === null ? 1 : (wins - floor) / (next - floor), maxed: rank >= max, claimable: ready };
}

export function claimHeroReward(save: SaveState, heroId: string, chapter: number): MasteryClaim {
  if (!save.unlockedHeroes.includes(heroId as HeroId)) return noClaim(save);
  const st = heroMasteryStatus(save, heroId);
  if (!st.claimable.length) return noClaim(save);
  let s = save;
  let mask = pos(save.heroClaims?.[heroId]);
  let tokens = 0;
  const chests: string[] = [];
  for (const r of st.claimable) {
    const p = payOut(s, `hero_${heroId}_${r}`, heroRewardForRank(r)!, chapter);
    s = p.save; tokens += p.tokens; if (p.chest) chests.push(p.chest);
    mask += bit(r);
  }
  s = { ...s, heroClaims: { ...(s.heroClaims ?? {}), [heroId]: mask } };
  const xa = awardXp(s, xpForHeroRanks(st.claimable));
  return { save: xa.save, ok: true, tokens, chests, ranks: st.claimable, xp: summaryOf(xa) };
}

// ---------------------------------------------------------------- account summary

/** Total ready rewards across all owned weapons and unlocked heroes (Home pill / notification dot). */
export function claimableCount(save: SaveState): number {
  let n = 0;
  for (const w of save.ownedWeapons) n += masteryStatus(save, w).claimable.length;
  for (const h of save.unlockedHeroes) n += heroMasteryStatus(save, h).claimable.length;
  return n;
}

/** Weapon ids ordered by mastery: rank desc, then XP desc. */
export function weaponsByMastery(save: SaveState): MasteryStatus[] {
  return save.ownedWeapons.map((w) => masteryStatus(save, w)).sort((a, b) => b.xp - a.xp);
}

// ---------------------------------------------------------------- explaining the ladder (UI copy, pure)

/**
 * Average weapon XP a campaign win pays in play (scripts/sim_mastery.ts: ~3.3 per win at 4 wins a day — the base +1, about half the
 * Perfect-strike and multi-line bonuses, and the daily +2 spread across the day's wins). Used only for "about N wins" estimates.
 */
export const TYPICAL_WIN_XP = 3.3;

/** Rough wins until the next rank (null at max). Never below 1. */
export function winsToNextRank(st: Pick<MasteryStatus, 'xp' | 'next'>): number | null {
  if (st.next === null) return null;
  return Math.max(1, Math.ceil((st.next - st.xp) / TYPICAL_WIN_XP));
}

/** Rough wins from `xp` to reach `rank` (0 when already there). */
export function winsToRank(xp: number, rank: number): number {
  const need = MASTERY_RANK_XP[Math.max(1, Math.min(MASTERY_MAX_RANK, rank)) - 1] - xp;
  return need <= 0 ? 0 : Math.max(1, Math.ceil(need / TYPICAL_WIN_XP));
}

export interface MasteryGuideRow { id: XpLine['id'] | 'boss'; label: string; text: string; xp: string }
/** Where weapon Mastery XP comes from, in the order a win pays it. All numbers from balance.ts. */
export function masteryXpGuide(): MasteryGuideRow[] {
  const B = MASTERY_BONUS;
  return [
    { id: 'win', label: 'Win a fight', text: 'Any campaign win with the weapon equipped.', xp: '+1' },
    { id: 'boss', label: 'Fell a boss', text: 'Boss fights pay double.', xp: '+2' },
    { id: 'strikes', label: 'Perfect strikes', text: `Land ${B.perfectStrikes.need} or more Perfect strikes in the fight.`, xp: `+${B.perfectStrikes.xp}` },
    { id: 'guards', label: 'Perfect guards', text: `Land ${B.perfectGuards.need} or more Perfect guards in the fight.`, xp: `+${B.perfectGuards.xp}` },
    { id: 'lines', label: 'Big clears', text: `Clear ${B.multiLine.need} lines with one piece (+${B.multiLine.xp}), or ${B.tripleLine.need} lines (+${B.tripleLine.xp}).`, xp: `+${B.multiLine.xp}-${B.tripleLine.xp}` },
    { id: 'daily', label: 'First win today', text: 'Your first win of each day pays a bonus.', xp: `+${B.firstOfDay}` },
  ];
}

/** Mastery tier: the aura metal of a rank. Iron is the bare start (no aura); the ladder matches the league's vocabulary. */
export type MasteryTier = 'iron' | MasteryTrim;
/** Tier order, low to high. */
export const MASTERY_TIER_ORDER: readonly MasteryTier[] = ['iron', 'bronze', 'steel', 'ember', 'aurora'];
/** Rank tiers by aura: the ranks each tier spans (Iron 1-2, Bronze 3-4, Steel 5-6, Ember 7-9, Aurora 10). */
export function masteryTiers(): Array<{ tier: MasteryTier; from: number; to: number }> {
  const out: Array<{ tier: MasteryTier; from: number; to: number }> = [];
  for (let r = 1; r <= MASTERY_MAX_RANK; r++) {
    const t = trimForRank(r) ?? 'iron';
    const last = out[out.length - 1];
    if (last && last.tier === t) last.to = r; else out.push({ tier: t, from: r, to: r });
  }
  return out;
}
