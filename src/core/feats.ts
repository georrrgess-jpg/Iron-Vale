/**
 * IRONVALE — Feats: long-term goals with tiers, small rewards and badges. Pure and deterministic; read docs/FEATS.md.
 *
 *  - FEATS: ~45 feats in seven groups. Most have three tiers (bronze, silver, gold); each tier pays XP, some tokens, now and then a
 *    Victory Chest, and adds to the Feats score. Reaching the first tier unlocks the feat's badge; later tiers re-metal it.
 *  - Progress is read from the save (stars, chests opened, weapons, Mastery, Warden level, streak) and from the few lifetime counters
 *    in core/feat_stats.ts. Nothing here is a timer and nothing can be lost: a reached tier waits until it is claimed.
 *  - Claims are idempotent: each claimed tier records the entitlement `feat.<id>.<tier>.v1` (the same pattern as contracts and records).
 *  - Badges: up to three pinned on the profile (`feats.pins`). `feats.seen` remembers the tiers already announced (toast or victory row),
 *    so a reload never announces twice; the first look at Feats marks everything already reached as seen (the "welcome" claim instead).
 */
import type { SaveState, Rarity } from './types';
import { MISSIONS, CHAPTERS, highestUnlockedChapter } from './content/campaign';
import { WEAPONS, SKINS, HEROES, getWeapon } from './content/items';
import { chapterStars, currentChestChapter } from './progression';
import { masteryStatus, heroMasteryStatus } from './mastery';
import { awardXp, summaryOf, levelStatus, ownedFrames, type XpSummary } from './xp';
import { makeChest } from './chest';
import { bestStats } from './daily';
import { chestsOpenedOf } from './daily3';
import { TRIALS } from './trials';
import { CHALLENGES } from './challenges';
import { featStatsOf, type FeatStats } from './feat_stats';
import { climbOf, climbUnlocked } from './run';
import { CLIMB_ACTS, CLIMB_FLOORS_PER_ACT, CLIMB_TOLL_MAX } from './balance';

export { featEvent, featStatsOf, type FeatEvent } from './feat_stats';

export type FeatGroup = 'campaign' | 'combat' | 'collection' | 'mastery' | 'warden' | 'daily' | 'climb';
export const FEAT_GROUPS: ReadonlyArray<{ id: FeatGroup; name: string }> = [
  { id: 'campaign', name: 'Campaign' }, { id: 'combat', name: 'Combat' }, { id: 'collection', name: 'Collection' }, { id: 'mastery', name: 'Mastery' },
  { id: 'warden', name: 'Warden' }, { id: 'daily', name: 'Daily' }, { id: 'climb', name: 'Belfry' },
];
/**
 * Belfry (climb) feats read the Belfry's own records (`save.climb`: runs, wins, best floor, Toll) and the run results reported through
 * `featEvent(save, { kind: 'runEnd', ... })` (core/run.ts claimRunRewards). The group shows once the player has a Belfry record, or, with
 * this flag on, as soon as the Belfry unlocks; keep it off until the Belfry screens ship so no one sees goals they cannot work on.
 */
export const CLIMB_FEATS_LIVE = false;

export type TierName = 'bronze' | 'silver' | 'gold';
export const TIER_NAMES: readonly TierName[] = ['bronze', 'silver', 'gold'];
export const TIER_LABEL: Record<TierName, string> = { bronze: 'Bronze', silver: 'Silver', gold: 'Gold' };
/** Feats score per claimed tier. */
export const TIER_SCORE: Record<TierName, number> = { bronze: 10, silver: 25, gold: 50 };

export interface FeatReward { xp: number; tokens: number; chest: boolean }
export interface FeatDef {
  id: string;
  group: FeatGroup;
  name: string;
  /** the goal with {n} for the tier target, e.g. 'Clear {n} missions' */
  text: string;
  /** the goal when the target is 1 (no {n}), e.g. 'Pass a weapon trial' */
  one?: string;
  /** tier targets, ascending (1 to 3 tiers) */
  targets: readonly number[];
  /** badge glyph key (ui/feats.ts draws it) */
  glyph: string;
  /** the gold (last) tier pays a Victory Chest instead of its tokens */
  goldChest?: boolean;
  read: (c: FeatCtx) => number;
}

/** Default pay per tier: XP for every tier, a few tokens from silver on. Kept small: see docs/FEATS.md (economy). */
export const TIER_REWARD: Record<TierName, FeatReward> = {
  bronze: { xp: 25, tokens: 0, chest: false },
  silver: { xp: 50, tokens: 2, chest: false },
  gold: { xp: 100, tokens: 3, chest: false },
};

// ---------------------------------------------------------------- reading the save

/** One pass over the save, shared by every feat (built lazily per evaluation). */
export interface FeatCtx { save: SaveState; stats: FeatStats; get<T>(k: string, f: () => T): T }
function ctx(save: SaveState): FeatCtx {
  const memo = new Map<string, unknown>();
  return { save, stats: featStatsOf(save), get: <T>(k: string, f: () => T): T => { if (!memo.has(k)) memo.set(k, f()); return memo.get(k) as T; } };
}

const ownedByRarity = (c: FeatCtx, r: Rarity): number => c.get(`w.${r}`, () => c.save.ownedWeapons.filter((w) => getWeapon(w)?.rarity === r).length);
const weaponRanks = (c: FeatCtx): number[] => c.get('ranks', () => c.save.ownedWeapons.filter((w) => !!getWeapon(w)).map((w) => masteryStatus(c.save, w).rank));
const heroRanks = (c: FeatCtx): number[] => c.get('hranks', () => c.save.unlockedHeroes.map((h) => heroMasteryStatus(c.save, h).rank));
const stars = (c: FeatCtx): number => c.get('stars', () => Object.values(c.save.progress ?? {}).reduce((n, p) => n + Math.max(0, Math.min(3, p?.stars ?? 0)), 0));
const cleared = (c: FeatCtx): number => c.get('cleared', () => MISSIONS.filter((m) => c.save.progress?.[m.id]?.cleared).length);
const entCount = (c: FeatCtx, prefix: string): number => (c.save.entitlements ?? []).filter((e) => e.startsWith(prefix)).length;
type Raw = SaveState & { daily?: { best?: number; streak?: number }; freeChest?: { claims?: number } };
const nz = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
const W_TOTAL = WEAPONS.length;
const count = (r: Rarity) => WEAPONS.filter((w) => w.rarity === r).length;
const climb = (c: FeatCtx) => c.get('climb', () => { try { return climbOf(c.save); } catch { return {} as ReturnType<typeof climbOf>; } });

// ---------------------------------------------------------------- the feats

export const FEATS: readonly FeatDef[] = [
  // Campaign
  { id: 'missions', group: 'campaign', name: 'Long Road', text: 'Clear {n} missions', targets: [10, 40, MISSIONS.length], glyph: 'road', read: cleared },
  { id: 'stars', group: 'campaign', name: 'Starcatcher', text: 'Earn {n} stars', targets: [30, 120, MISSIONS.length * 3], glyph: 'star', goldChest: true, read: stars },
  { id: 'three_star', group: 'campaign', name: 'Clean Sheet', text: 'Earn all 3 stars in {n} missions', targets: [5, 30, MISSIONS.length], glyph: 'stars3',
    read: (c) => Object.values(c.save.progress ?? {}).filter((p) => (p?.stars ?? 0) >= 3).length },
  { id: 'bosses', group: 'campaign', name: 'Bossbreaker', text: 'Defeat {n} chapter bosses', targets: [2, 5, 10], glyph: 'skull', goldChest: true,
    read: (c) => (c.save.trophies ?? []).filter((t) => /^trophy_c\d+$/.test(t)).length },
  { id: 'regions', group: 'campaign', name: 'Far Roads', text: 'Reach chapter {n}', targets: [3, 6, CHAPTERS.length], glyph: 'map', read: (c) => highestUnlockedChapter(c.save) },
  { id: 'seals', group: 'campaign', name: 'Gold Seal', text: 'Earn all 24 stars in {n} chapters', one: 'Earn all 24 stars in a chapter', targets: [1, 4, CHAPTERS.length], glyph: 'seal',
    read: (c) => CHAPTERS.filter((_, i) => chapterStars(c.save, i + 1) >= 24).length },
  { id: 'contracts', group: 'campaign', name: 'Hired Blade', text: 'Finish {n} contracts', targets: [3, 12, 30], glyph: 'scroll', read: (c) => entCount(c, 'contract.') },
  { id: 'close_call', group: 'campaign', name: 'Close Call', text: 'Win {n} missions under 20% health', one: 'Win a mission under 20% health', targets: [1, 10, 30], glyph: 'heart', read: (c) => c.stats.cc },

  // Combat skill
  { id: 'perfect_strikes', group: 'combat', name: 'Keen Edge', text: 'Land {n} Perfect strikes', targets: [25, 250, 1000], glyph: 'swords',
    read: (c) => Math.max(c.stats.ps, bestStats(c.save).perfectsTotal) },
  { id: 'perfect_guards', group: 'combat', name: 'Iron Wall', text: 'Make {n} Perfect guards', targets: [25, 250, 1000], glyph: 'shield', read: (c) => c.stats.pg },
  { id: 'double_clears', group: 'combat', name: 'Clean Sweep', text: 'Clear 2 lines with one piece {n} times', targets: [10, 100, 400], glyph: 'lines2', read: (c) => c.stats.mc },
  { id: 'triple_clears', group: 'combat', name: 'Landslide', text: 'Clear 3 lines with one piece {n} times', targets: [3, 30, 120], glyph: 'lines3', read: (c) => c.stats.tc },
  { id: 'armor_breaks', group: 'combat', name: 'Shellcracker', text: 'Break armor {n} times', targets: [10, 100, 400], glyph: 'crack', read: (c) => c.stats.ar },
  { id: 'flawless', group: 'combat', name: 'Untouched', text: 'Win {n} missions without taking damage', targets: [3, 25, 100], glyph: 'eye', read: (c) => c.stats.fl },
  { id: 'flawless_boss', group: 'combat', name: 'Clean Kill', text: 'Beat {n} bosses without taking damage', one: 'Beat a boss without taking damage', targets: [1, 5, 15], glyph: 'crown', goldChest: true, read: (c) => c.stats.fb },
  { id: 'abilities', group: 'combat', name: 'Heroics', text: 'Use hero abilities {n} times', targets: [10, 100, 400], glyph: 'bolt', read: (c) => c.stats.ab },
  { id: 'clear_streak', group: 'combat', name: 'Unbroken', text: 'Clear a line {n} trays in a row', targets: [5, 10, 15], glyph: 'chain', read: (c) => bestStats(c.save).bestStreak },
  { id: 'quick_wins', group: 'combat', name: 'Quick Work', text: 'Win {n} missions in 6 turns or fewer', targets: [3, 25, 100], glyph: 'hourglass', read: (c) => c.stats.qw },
  { id: 'wins', group: 'combat', name: 'Veteran', text: 'Win {n} missions', targets: [10, 100, 500], glyph: 'banner', read: (c) => c.stats.wins },

  // Collection
  { id: 'weapons', group: 'collection', name: 'Arsenal', text: 'Own {n} weapons', targets: [6, 15, W_TOTAL], glyph: 'rack', goldChest: true,
    read: (c) => c.save.ownedWeapons.filter((w) => !!getWeapon(w)).length },
  { id: 'rare_weapons', group: 'collection', name: 'Fine Steel', text: 'Own {n} Rare weapons', targets: [2, 5, count('rare')], glyph: 'gem', read: (c) => ownedByRarity(c, 'rare') },
  { id: 'epic_weapons', group: 'collection', name: 'Heirloom', text: 'Own {n} Epic weapons', one: 'Own an Epic weapon', targets: [1, 5, count('epic')], glyph: 'gem', read: (c) => ownedByRarity(c, 'epic') },
  { id: 'legendary_weapons', group: 'collection', name: 'Legend', text: 'Own {n} Legendary weapons', one: 'Own a Legendary weapon', targets: [1, 2, count('legendary')], glyph: 'gem', read: (c) => ownedByRarity(c, 'legendary') },
  { id: 'skins', group: 'collection', name: 'Wardrobe', text: 'Own {n} armor sets', targets: [4, 9, SKINS.length], glyph: 'helm', read: (c) => c.save.ownedSkins.length },
  { id: 'hero_wins', group: 'collection', name: 'Many Faces', text: 'Win with {n} different heroes', targets: [2, 4, HEROES.length], glyph: 'heroes',
    read: (c) => Object.entries(c.save.heroWins ?? {}).filter(([h, n]) => n > 0 && c.save.unlockedHeroes.includes(h as never)).length },
  { id: 'heroes', group: 'collection', name: 'Fellowship', text: 'Unlock {n} heroes', targets: [2, 4, HEROES.length], glyph: 'heroes', read: (c) => c.save.unlockedHeroes.length },
  { id: 'chests', group: 'collection', name: 'Lockpick', text: 'Open {n} chests', targets: [10, 75, 250], glyph: 'chest', read: (c) => chestsOpenedOf(c.save) },
  { id: 'crests', group: 'collection', name: 'Heraldry', text: 'Earn {n} boss crests', one: 'Earn a boss crest', targets: [1, 2, 3], glyph: 'crest', read: (c) => (c.save.crests ?? []).length },

  // Mastery
  { id: 'top_rank', group: 'mastery', name: 'Weaponmaster', text: 'Reach Mastery rank {n} with a weapon', targets: [3, 6, 10], glyph: 'rank', goldChest: true,
    read: (c) => Math.max(0, ...weaponRanks(c)) },
  { id: 'ranked_weapons', group: 'mastery', name: 'Many Hands', text: 'Get {n} weapons to rank 3', targets: [2, 6, 12], glyph: 'rack', read: (c) => weaponRanks(c).filter((r) => r >= 3).length },
  { id: 'total_ranks', group: 'mastery', name: 'Drill Yard', text: 'Earn {n} Mastery ranks in total', targets: [10, 40, 120], glyph: 'anvil', read: (c) => weaponRanks(c).reduce((n, r) => n + Math.max(0, r - 1), 0) },
  { id: 'hero_rank', group: 'mastery', name: 'Warlord', text: 'Reach hero rank {n}', targets: [2, 3, 5], glyph: 'banner', read: (c) => Math.max(0, ...heroRanks(c)) },
  { id: 'hero_ranks', group: 'mastery', name: 'Muster', text: 'Get {n} heroes to hero rank 2', targets: [2, 4, HEROES.length], glyph: 'heroes', read: (c) => heroRanks(c).filter((r) => r >= 2).length },
  { id: 'trials', group: 'mastery', name: 'Proven', text: 'Pass {n} weapon trials', one: 'Pass a weapon trial', targets: [1, 4, TRIALS.length], glyph: 'target', read: (c) => entCount(c, 'trial.') },
  { id: 'challenges', group: 'mastery', name: 'Duelist', text: 'Clear {n} Boss Challenges', one: 'Clear a Boss Challenge', targets: [1, 2, CHALLENGES.length], glyph: 'skull',
    read: (c) => Object.values(c.save.challenges ?? {}).filter((r) => r?.cleared).length },

  // Warden
  { id: 'level', group: 'warden', name: 'Warden', text: 'Reach Warden level {n}', targets: [10, 30, 60], glyph: 'tower', goldChest: true, read: (c) => levelStatus(c.save).level },
  { id: 'frames', group: 'warden', name: 'Framed', text: 'Own {n} profile frames', one: 'Own a profile frame', targets: [1, 3, 5], glyph: 'frame', read: (c) => ownedFrames(c.save).length },
  { id: 'feat_badges', group: 'warden', name: 'Decorated', text: 'Unlock {n} feat badges', targets: [5, 15, 30], glyph: 'medal', read: (c) => badgeCount(c) },

  // Daily
  { id: 'streak', group: 'daily', name: 'Faithful', text: 'Reach a {n} day gift streak', targets: [3, 7, 30], glyph: 'flame', goldChest: true,
    read: (c) => { const d = (c.save as Raw).daily; return Math.max(nz(d?.best), nz(d?.streak)); } },
  { id: 'today', group: 'daily', name: 'Daybook', text: 'Finish {n} Today boards', one: 'Finish a Today board', targets: [1, 10, 50], glyph: 'scroll', read: (c) => c.stats.td },
  { id: 'free_chests', group: 'daily', name: 'Windfall', text: 'Claim {n} free chests', targets: [3, 20, 80], glyph: 'chest', read: (c) => nz((c.save as Raw).freeChest?.claims) },

  // Belfry (climb): its own records, or the runEnd events (whichever is higher)
  { id: 'climb_runs', group: 'climb', name: 'Bell Ringer', text: 'Finish {n} Belfry runs', one: 'Finish a Belfry run', targets: [1, 10, 40], glyph: 'tower', read: (c) => Math.max(c.stats.runs, nz(climb(c).runs)) },
  { id: 'climb_floor', group: 'climb', name: 'High Ground', text: 'Reach floor {n} of the Belfry', targets: [CLIMB_FLOORS_PER_ACT, CLIMB_FLOORS_PER_ACT * 2, CLIMB_FLOORS_PER_ACT * CLIMB_ACTS], glyph: 'road',
    read: (c) => Math.max(c.stats.floor, nz(climb(c).bestFloor)) },
  { id: 'climb_wins', group: 'climb', name: 'Summit', text: 'Win {n} Belfry runs', one: 'Win a Belfry run', targets: [1, 5, 20], glyph: 'crown', goldChest: true, read: (c) => Math.max(c.stats.rw, nz(climb(c).wins)) },
  { id: 'climb_toll', group: 'climb', name: 'Stormproof', text: 'Win a Belfry run at Toll {n}', targets: [1, 3, CLIMB_TOLL_MAX], glyph: 'flame',
    read: (c) => Math.max(c.stats.heat, nz(climb(c).toll) - 1) },
];

const FEAT_BY_ID = new Map(FEATS.map((f) => [f.id, f]));
export const getFeat = (id: string): FeatDef | undefined => FEAT_BY_ID.get(id);
/** True when the Belfry group shows for this save: a Belfry record exists, or the flag is on and the Belfry is unlocked. */
export function climbFeatsShown(save?: SaveState): boolean {
  if (!save) return CLIMB_FEATS_LIVE;
  try {
    const c = climbOf(save);
    if (nz(c.runs) > 0 || featStatsOf(save).runs > 0) return true;
    return CLIMB_FEATS_LIVE && climbUnlocked(save);
  } catch { return false; }
}
/** Feats a player can work on (the Belfry group appears with the Belfry, see climbFeatsShown). */
export const activeFeats = (save?: SaveState): readonly FeatDef[] => (climbFeatsShown(save) ? FEATS : FEATS.filter((f) => f.group !== 'climb'));
export const activeGroups = (save?: SaveState) => FEAT_GROUPS.filter((g) => g.id !== 'climb' || climbFeatsShown(save));

/** Tier name for tier index `i` of a feat with `n` tiers (a single-tier feat is gold; a two-tier feat is silver, gold). */
export function tierName(n: number, i: number): TierName { return TIER_NAMES[Math.max(0, 3 - n) + i] ?? 'gold'; }
export const featEntitlement = (id: string, tier: number) => `feat.${id}.${tier + 1}.v1`;

export function tierReward(f: FeatDef, i: number): FeatReward {
  const t = tierName(f.targets.length, i);
  const r = TIER_REWARD[t];
  return t === 'gold' && f.goldChest ? { xp: r.xp, tokens: 0, chest: true } : { ...r };
}
export function rewardLabel(r: FeatReward): string {
  return [r.chest ? 'Victory Chest' : '', r.tokens ? `${r.tokens} tokens` : '', r.xp ? `${r.xp} XP` : ''].filter(Boolean).join(' + ');
}
export const featText = (f: FeatDef, i: number): string => { const n = f.targets[Math.min(i, f.targets.length - 1)]; return n === 1 && f.one ? f.one : f.text.replace('{n}', String(n)); };

// ---------------------------------------------------------------- state

interface FeatsSave { seen?: Record<string, number>; pins?: string[]; /** last claimed tiers, newest last ('id:tier') */ recent?: string[] }
type Ext = SaveState & { feats?: FeatsSave };
const fs = (save: SaveState): FeatsSave => { const f = (save as Ext).feats; return f && typeof f === 'object' ? f : {}; };

/** Tiers of this feat already claimed (0..n). Claims are taken lowest first, so this is a prefix count. */
export function claimedTiers(save: SaveState, f: FeatDef): number {
  const ent = save.entitlements ?? [];
  let n = 0;
  while (n < f.targets.length && ent.includes(featEntitlement(f.id, n))) n++;
  return n;
}

export interface FeatView {
  def: FeatDef;
  value: number;
  /** tiers reached (0..n) */
  reached: number;
  claimed: number;
  /** reached but unclaimed */
  claimable: number;
  /** index of the next tier to reach, or null when all are reached */
  next: number | null;
  /** 0..1 toward the next tier (1 when all are reached) */
  progress: number;
  /** progress toward the next tier from the previous tier's target (for "almost there"); 1 when done */
  stepProgress: number;
  /** the tier to show: the next claim, else the next goal, else the last */
  focus: number;
  done: boolean;
}

function viewOf(c: FeatCtx, f: FeatDef): FeatView {
  let value = 0;
  try { value = Math.max(0, Math.floor(f.read(c) || 0)); } catch { value = 0; }
  const reached = f.targets.filter((t) => value >= t).length;
  const claimed = Math.min(reached, claimedTiers(c.save, f));
  const next = reached < f.targets.length ? reached : null;
  const goal = next === null ? f.targets[f.targets.length - 1] : f.targets[next];
  const prev = next === null || next === 0 ? 0 : f.targets[next - 1];
  const progress = next === null ? 1 : Math.min(1, value / goal);
  const stepProgress = next === null ? 1 : Math.min(1, Math.max(0, (value - prev) / Math.max(1, goal - prev)));
  const claimable = reached - claimed;
  return { def: f, value, reached, claimed, claimable, next, progress, stepProgress, focus: claimable > 0 ? claimed : next ?? f.targets.length - 1, done: claimed >= f.targets.length };
}

function badgeCount(c: FeatCtx): number {
  // badges are unlocked by claiming a first tier (claims only; never reads its own feat, so no recursion)
  return FEATS.filter((f) => f.id !== 'feat_badges' && claimedTiers(c.save, f) > 0).length;
}

/** Every active feat with its progress, in definition order. */
export function featViews(save: SaveState): FeatView[] {
  const c = ctx(save);
  return activeFeats(save).map((f) => viewOf(c, f));
}
export function featView(save: SaveState, id: string): FeatView | null {
  const f = getFeat(id);
  return f ? viewOf(ctx(save), f) : null;
}

export interface FeatSummary { score: number; maxScore: number; tiersClaimed: number; tiersTotal: number; claimable: number; badges: number }
export function featSummary(save: SaveState, views = featViews(save)): FeatSummary {
  let score = 0, maxScore = 0, tiersClaimed = 0, tiersTotal = 0, claimable = 0, badges = 0;
  for (const v of views) {
    const n = v.def.targets.length;
    for (let i = 0; i < n; i++) { const s = TIER_SCORE[tierName(n, i)]; maxScore += s; if (i < v.claimed) score += s; }
    tiersClaimed += v.claimed; tiersTotal += n; claimable += v.claimable; if (v.claimed > 0) badges++;
  }
  return { score, maxScore, tiersClaimed, tiersTotal, claimable, badges };
}
export const featClaimableCount = (save: SaveState): number => featViews(save).reduce((n, v) => n + v.claimable, 0);

// ---------------------------------------------------------------- claiming

export interface FeatClaim { save: SaveState; ok: boolean; tiers: Array<{ id: string; tier: number; name: TierName; reward: FeatReward }>; tokens: number; chests: string[]; xp?: XpSummary }

function payTier(save: SaveState, f: FeatDef, i: number): { save: SaveState; reward: FeatReward; chestId: string | null } {
  const reward = tierReward(f, i);
  let s: SaveState = { ...save, entitlements: [...(save.entitlements ?? []), featEntitlement(f.id, i)], tokens: save.tokens + reward.tokens };
  let chestId: string | null = null;
  if (reward.chest) {
    chestId = `chest_feat_${f.id}_${i + 1}`;
    if (!s.chests.some((c) => c.id === chestId)) s = { ...s, chests: [...s.chests, makeChest(s, chestId, Math.max(1, currentChestChapter(s)), 'feat')] };
  }
  return { save: s, reward, chestId };
}

/** Claim every reached, unclaimed tier of one feat (or of all feats with id null). Idempotent: nothing reached and unclaimed, nothing paid. */
export function claimFeats(save: SaveState, id: string | null = null): FeatClaim {
  const c = ctx(save);
  const act = activeFeats(save);
  const list = id === null ? act : [getFeat(id)].filter((f): f is FeatDef => !!f && act.includes(f));
  let s = save;
  const tiers: FeatClaim['tiers'] = [];
  const chests: string[] = [];
  let xp = 0;
  for (const f of list) {
    const v = viewOf(c, f);
    for (let i = v.claimed; i < v.reached; i++) {
      if ((s.entitlements ?? []).includes(featEntitlement(f.id, i))) continue;
      const p = payTier(s, f, i);
      s = p.save; xp += p.reward.xp;
      if (p.chestId) chests.push(p.chestId);
      tiers.push({ id: f.id, tier: i, name: tierName(f.targets.length, i), reward: p.reward });
    }
  }
  if (!tiers.length) return { save, ok: false, tiers, tokens: 0, chests };
  // "Decorated" (badge count) can complete from these very claims; one more pass pays it in the same tap.
  if (id === null || id === 'feat_badges') {
    const f = getFeat('feat_badges')!;
    const v = viewOf(ctx(s), f);
    for (let i = v.claimed; i < v.reached; i++) {
      if ((s.entitlements ?? []).includes(featEntitlement(f.id, i))) continue;
      const p = payTier(s, f, i);
      s = p.save; xp += p.reward.xp;
      tiers.push({ id: f.id, tier: i, name: tierName(f.targets.length, i), reward: p.reward });
    }
  }
  const tokens = s.tokens - save.tokens;
  const label = tiers.length === 1 ? `Feat: ${getFeat(tiers[0].id)?.name ?? ''}` : 'Feats claimed';
  const xa = awardXp(s, [{ key: 'feat', label, amount: xp }]);
  s = markSeen(xa.save);
  const f0 = fs(s);
  const recent = [...(Array.isArray(f0.recent) ? f0.recent.filter((x) => typeof x === 'string') : []), ...tiers.map((t) => `${t.id}:${t.tier}`)].slice(-RECENT_KEEP);
  s = { ...s, feats: { ...f0, recent } } as SaveState;
  return { save: s, ok: true, tiers, tokens, chests, xp: summaryOf(xa) };
}

export const RECENT_KEEP = 8;
/** The most recently claimed tiers, newest first (for the "Recent" filter). */
export function recentClaims(save: SaveState): Array<{ id: string; tier: number }> {
  const r = fs(save).recent;
  if (!Array.isArray(r)) return [];
  return r.slice().reverse().map((x) => { const [id, t] = String(x).split(':'); return { id, tier: Number(t) }; }).filter((x) => !!getFeat(x.id) && Number.isInteger(x.tier));
}

// ---------------------------------------------------------------- announcements (toast / victory row)

export interface FeatNews { id: string; tier: number; name: TierName; feat: string }
/** Tiers reached since they were last announced, oldest feat order. A save that never had `feats.seen` reports nothing (see markSeen). */
export function unseenTiers(save: SaveState, views = featViews(save)): FeatNews[] {
  const seen = fs(save).seen;
  if (!seen) return [];
  const out: FeatNews[] = [];
  for (const v of views) {
    const was = Math.max(0, Math.floor(seen[v.def.id] ?? 0));
    for (let i = was; i < v.reached; i++) out.push({ id: v.def.id, tier: i, name: tierName(v.def.targets.length, i), feat: v.def.name });
  }
  return out;
}
/** Record every reached tier as announced. Returns the same object when nothing changes. */
export function markSeen(save: SaveState, views = featViews(save)): SaveState {
  const f = fs(save);
  const seen = { ...(f.seen ?? {}) };
  let changed = !f.seen;
  for (const v of views) if ((seen[v.def.id] ?? 0) < v.reached) { seen[v.def.id] = v.reached; changed = true; }
  return changed ? ({ ...save, feats: { ...f, seen } } as SaveState) : save;
}
/** True until Feats has been looked at once (the save has no `feats.seen` yet). */
export const featsFirstLook = (save: SaveState): boolean => !fs(save).seen;

// ---------------------------------------------------------------- badges

export const MAX_PINS = 3;
/** Pinned badges that are still unlocked (first tier claimed), at most three. */
export function pinnedBadges(save: SaveState): string[] {
  const pins = fs(save).pins;
  if (!Array.isArray(pins)) return [];
  return pins.filter((id, i) => typeof id === 'string' && pins.indexOf(id) === i && !!getFeat(id) && claimedTiers(save, getFeat(id)!) > 0).slice(0, MAX_PINS);
}
/** Pin or unpin a badge. Pinning a fourth replaces the oldest. Only unlocked badges can be pinned. */
export function togglePin(save: SaveState, id: string): SaveState {
  const f = getFeat(id);
  if (!f || claimedTiers(save, f) === 0) return save;
  const cur = pinnedBadges(save);
  const pins = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id].slice(-MAX_PINS);
  return { ...save, feats: { ...fs(save), pins } } as SaveState;
}
/** The metal a badge shows: the highest claimed tier (null = locked). */
export function badgeTier(save: SaveState, id: string): TierName | null {
  const f = getFeat(id);
  if (!f) return null;
  const n = claimedTiers(save, f);
  return n > 0 ? tierName(f.targets.length, n - 1) : null;
}

// ---------------------------------------------------------------- goal director source

/** The feat closest to its next tier (for "almost there"): at least 75% of the step, not yet reached. */
export function almostFeat(save: SaveState, minStep = 0.75): FeatView | null {
  let best: FeatView | null = null;
  for (const v of featViews(save)) {
    if (v.next === null || v.claimable > 0 || v.stepProgress < minStep || v.stepProgress >= 1) continue;
    if (!best || v.stepProgress > best.stepProgress) best = v;
  }
  return best;
}
