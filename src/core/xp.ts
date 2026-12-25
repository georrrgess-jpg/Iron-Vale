/**
 * IRONVALE — player level ("Warden"), the XP half: curve, status, awarding and the per-activity XP rows.
 * Pure, deterministic, immutable. All numbers live in balance.ts (block "Player level"). Claiming rewards, the XP guide and the
 * missions-to-level estimate are in level.ts (which re-exports this file); the split keeps chest.ts / mastery.ts / daily.ts free of a
 * cycle (they import this file to award XP, level.ts imports them to grant chests).
 *
 * Save fields (all optional and additive, SAVE_VERSION unchanged):
 *  - `xp`           total player XP (capped at the top level's floor). Saves without it get a backfill on load (save.ts normalizeSave).
 *  - `levelClaims`  claimed-level bitmask, 30 levels per word: bit ((level-1) % 30) of word floor((level-1)/30).
 *  - `xpDay`        per-local-day counters that cap repeat-clear and defeat XP and mark the first win of the day.
 *  - `profileFrame` the chosen profile frame (an unlocked frame id).
 * Idempotence: XP is only added by callers that are already idempotent (completeMission's claimedTx, the claim entitlements, the
 * daily claim, the chest being consumed); this file never decides "has this happened" except for the per-day caps in `xpDay`.
 */
import type { SaveState } from './types';
import { getSkin } from './content/items';
import { MISSIONS } from './content/campaign';
import {
  HEARTH_CAP_FACTOR, LEVEL_BACKFILL_MAX_LEVEL, LEVEL_BANDS, LEVEL_BAND_SIZE, LEVEL_FRAMES, LEVEL_MAX, LEVEL_PERKS, LEVEL_REWARDS, LEVEL_TITLE_SUFFIX, LEVEL_XP,
  LEVEL_XP_CAP, XP_ACTIVITY, XP_BOSS, XP_CLEAR, XP_DEFEAT_PER_DAY, XP_DEFEAT_PER_MISSION_DAY, XP_DEFEAT_SHARE, XP_FIRST_CLEAR, XP_FIRST_WIN, XP_FLAWLESS,
  XP_LINES, XP_PERFECT, XP_REPEAT_CLEAR, XP_REPEAT_FULL_PER_DAY, XP_REPEAT_TAIL, XP_STAR, HOURGLASS_INTERVAL_MS, type LevelRewardDef, type LevelRewardKind,
} from './balance';
import { LEAGUE_FRAMES, leagueFrames } from './league_frames';

// ---------------------------------------------------------------- shapes (published API)

export type XpRow = { key: string; label: string; amount: number };
export type LevelReward = { level: number; kind: 'tokens' | 'chest' | 'epicChest' | 'skin' | 'crest' | 'title' | 'frame' | 'perk'; amount?: number; id?: string; label: string; big: boolean; vault?: boolean };
export type LevelStatus = {
  level: number; xp: number;
  /** XP floor of this level and of the next (null at the top) */
  floor: number; next: number | null;
  /** 0..1 inside the current level (1 at the top) */
  progress: number; maxed: boolean;
  /** rank band ('Ash') and the full title ('Ash Warden') */
  band: string; title: string;
  /** levels with an unclaimed reward (ascending) */
  claimable: number[];
  /** reward of the next level (null at the top); every level has one */
  nextReward: LevelReward | null;
  /** XP still needed for the next level / for nextReward (the same number: each level pays) */
  xpToNext: number; xpToNextReward: number;
  /** the next level whose reward is a chest, cosmetic or perk (not plain tokens), with the XP missing for it */
  nextBig: LevelReward | null; xpToNextBig: number;
};
/** Result of any XP award; also what a CompletionSummary carries as `xp`. */
export interface XpAward { save: SaveState; rows: XpRow[]; total: number; before: LevelStatus; after: LevelStatus; levelsGained: number[] }
/** The part of XpAward the summaries carry (no save). */
export type XpSummary = Omit<XpAward, 'save'>;

/** Per-local-day counters (see header). */
export interface XpDay {
  day: number;
  /** repeat clears paid today */
  rep: number;
  /** consolation XP paid today (total), and per mission */
  def: number;
  defM: Record<string, number>;
  /** the first-win-of-the-day bonus was taken today */
  win: boolean;
  /** last defeat key paid (de-dupes a repeated call for the same defeat) */
  last?: string;
}
type XpSave = SaveState & { xp?: number; levelClaims?: number[]; xpDay?: XpDay; profileFrame?: string };
const ext = (s: SaveState): XpSave => s as XpSave;

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const nz = (v: unknown): number => (isNum(v) && v > 0 ? Math.floor(v) : 0);
const MS_DAY = 86_400_000;
/** Local calendar day number (same definition as daily.ts localDayKey; duplicated to keep this file import-free of daily.ts). */
export const xpDayKey = (nowMs: number): number => {
  if (!isNum(nowMs)) return NaN;
  const d = new Date(nowMs);
  return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / MS_DAY);
};

// ---------------------------------------------------------------- curve

/** Cumulative XP needed to reach `level` (1..LEVEL_MAX; clamped). */
export const levelXpFloor = (level: number): number => LEVEL_XP[Math.max(1, Math.min(LEVEL_MAX, Math.floor(level))) - 1];
export const levelForXp = (xp: number): number => {
  let l = 1;
  for (let i = 1; i < LEVEL_XP.length; i++) if (xp >= LEVEL_XP[i]) l = i + 1; else break;
  return l;
};
/** XP cost of going from `level` to level + 1 (0 at the top). */
export const levelCost = (level: number): number => (level >= LEVEL_MAX || level < 1 ? 0 : LEVEL_XP[level] - LEVEL_XP[level - 1]);
/** Band name for a level: 'Ash' (1-10), 'Salt' (11-20) ... 'Crown' (51-60). */
export const levelBandName = (level: number): string => LEVEL_BANDS[Math.min(LEVEL_BANDS.length - 1, Math.max(0, Math.floor((Math.max(1, level) - 1) / LEVEL_BAND_SIZE)))];
export const levelTitle = (level: number): string => `${levelBandName(level)} ${LEVEL_TITLE_SUFFIX}`;

// ---------------------------------------------------------------- rewards (data in balance.ts LEVEL_REWARDS)

export const frameName = (id: string): string => LEVEL_FRAMES.find((f) => f.id === id)?.name ?? LEAGUE_FRAMES[id] ?? id;
export const perkDef = (id: string) => LEVEL_PERKS.find((p) => p.id === id);

function rewardLabel(d: LevelRewardDef): string {
  switch (d.kind) {
    case 'tokens': return `${d.amount ?? 0} tokens`;
    case 'chest': return 'Victory Chest';
    case 'epicChest': return 'Epic+ Chest';
    case 'skin': return `${getSkin(d.id ?? '')?.name ?? d.id} armor`;
    case 'frame': return `${frameName(d.id ?? '')} frame`;
    case 'title': return `${d.id} ${LEVEL_TITLE_SUFFIX} title`;
    case 'perk': return `${perkDef(d.id ?? '')?.name ?? d.id}: ${perkDef(d.id ?? '')?.text ?? ''}`.trim();
    case 'crest': return `${d.id} crest`;
  }
}
/** The reward of a level (2..LEVEL_MAX), or null for level 1 and out-of-range levels. */
export function rewardForLevel(level: number): LevelReward | null {
  const d = LEVEL_REWARDS[Math.floor(level) - 2];
  if (!d || level < 2 || level > LEVEL_MAX) return null;
  const vault = d.kind === 'epicChest' && VAULT_LEVELS.includes(Math.floor(level));
  return { level, kind: d.kind, ...(d.amount !== undefined ? { amount: d.amount } : {}), ...(d.id !== undefined ? { id: d.id } : {}), label: vault ? `${rewardLabel(d)} + Aurora Vault` : rewardLabel(d), big: d.kind !== 'tokens', ...(vault ? { vault: true } : {}) };
}
/** Milestone Warden levels whose Epic+ Chest also pays a bonus Aurora Vault (once per level, see claimLevelReward). */
export const VAULT_LEVELS: readonly number[] = [20, 40, 60];
/** Every level's reward, 2..LEVEL_MAX (the ladder the UI shows ahead). */
export const allLevelRewards = (): LevelReward[] => LEVEL_REWARDS.map((_, i) => rewardForLevel(i + 2)!);

// ---------------------------------------------------------------- claim mask

const WORD = 30;
export function levelClaimed(save: Partial<Pick<XpSave, 'levelClaims'>>, level: number): boolean {
  const w = Math.floor((level - 1) / WORD);
  return Math.floor(nz(save.levelClaims?.[w]) / 2 ** ((level - 1) % WORD)) % 2 === 1;
}
export function withLevelClaimed(save: SaveState, level: number): SaveState {
  if (levelClaimed(ext(save), level)) return save;
  const w = Math.floor((level - 1) / WORD);
  const words = [...(ext(save).levelClaims ?? [])];
  while (words.length <= w) words.push(0);
  words[w] = nz(words[w]) + 2 ** ((level - 1) % WORD);
  return { ...save, levelClaims: words } as SaveState;
}
/** Claimed levels (ascending). */
export const claimedLevels = (save: SaveState): number[] => {
  const out: number[] = [];
  for (let l = 2; l <= LEVEL_MAX; l++) if (levelClaimed(ext(save), l)) out.push(l);
  return out;
};
/** Perk ids unlocked (their level's reward is claimed). */
export function activePerks(save: SaveState): string[] {
  const out: string[] = [];
  LEVEL_REWARDS.forEach((d, i) => { if (d.kind === 'perk' && d.id && levelClaimed(ext(save), i + 2)) out.push(d.id); });
  return out;
}
export const hasPerk = (save: SaveState, id: string): boolean => activePerks(save).includes(id);
/** Unlocked profile frames (claimed frame rewards), in ladder order. */
export function ownedFrames(save: SaveState): string[] {
  const out: string[] = [];
  LEVEL_REWARDS.forEach((d, i) => { if (d.kind === 'frame' && d.id && levelClaimed(ext(save), i + 2)) out.push(d.id); });
  out.push(...leagueFrames(save)); // Proving Grounds frames (core/league_frames.ts)
  return out;
}
export const profileFrame = (save: SaveState): string | null => { const f = ext(save).profileFrame; return f && ownedFrames(save).includes(f) ? f : null; };
/** Choose a profile frame (an unlocked one) or clear it with null. Invalid choices leave the save unchanged. */
export function setProfileFrame(save: SaveState, id: string | null): SaveState {
  if (id === null) { if (ext(save).profileFrame === undefined) return save; const { profileFrame: _drop, ...rest } = ext(save); return rest as SaveState; }
  if (!ownedFrames(save).includes(id) || ext(save).profileFrame === id) return save;
  return { ...save, profileFrame: id } as SaveState;
}
/** Free-chest interval in ms with the Hourglass perks applied (the caller passes the base interval). */
export function freeChestInterval(save: SaveState, baseMs: number): number {
  let ms = baseMs;
  for (const id of activePerks(save)) ms = Math.min(ms, HOURGLASS_INTERVAL_MS[id] ?? ms);
  return ms;
}

// ---------------------------------------------------------------- status

export const xpOf = (save: SaveState): number => Math.min(LEVEL_XP_CAP, nz((save as XpSave).xp));

export function levelStatus(save: SaveState): LevelStatus {
  const xp = xpOf(save);
  const level = levelForXp(xp);
  const maxed = level >= LEVEL_MAX;
  const floor = LEVEL_XP[level - 1];
  const next = maxed ? null : LEVEL_XP[level];
  const claimable: number[] = [];
  for (let l = 2; l <= level; l++) if (!levelClaimed(ext(save), l)) claimable.push(l);
  const nextReward = maxed ? null : rewardForLevel(level + 1);
  let nextBig: LevelReward | null = null;
  for (let l = level + 1; l <= LEVEL_MAX && !nextBig; l++) { const r = rewardForLevel(l); if (r?.big) nextBig = r; }
  const xpToNext = next === null ? 0 : next - xp;
  return {
    level, xp, floor, next, progress: next === null ? 1 : (xp - floor) / (next - floor), maxed,
    band: levelBandName(level), title: levelTitle(level), claimable, nextReward,
    xpToNext, xpToNextReward: xpToNext, nextBig, xpToNextBig: nextBig ? levelXpFloor(nextBig.level) - xp : 0,
  };
}

/** Unclaimed level rewards (Home dot / navbar count). */
export const claimableLevelCount = (save: SaveState): number => levelStatus(save).claimable.length;

// ---------------------------------------------------------------- awarding

/** Add XP rows. Zero and negative rows are dropped; the total is clamped at the cap. Callers guarantee idempotence. */
export function awardXp(save: SaveState, rows: readonly XpRow[]): XpAward {
  const before = levelStatus(save);
  const kept = rows.filter((r) => isNum(r.amount) && r.amount >= 1).map((r) => ({ ...r, amount: Math.floor(r.amount) }));
  const sum = kept.reduce((n, r) => n + r.amount, 0);
  const xp = Math.min(LEVEL_XP_CAP, before.xp + sum);
  if (xp === before.xp) return { save, rows: kept, total: 0, before, after: before, levelsGained: [] };
  const next = { ...save, xp } as SaveState;
  const after = levelStatus(next);
  const levelsGained: number[] = [];
  for (let l = before.level + 1; l <= after.level; l++) levelsGained.push(l);
  return { save: next, rows: kept, total: xp - before.xp, before, after, levelsGained };
}
export const summaryOf = ({ save: _s, ...rest }: XpAward): XpSummary => rest;

function dayState(save: SaveState, nowMs: number | undefined): XpDay {
  const cur = ext(save).xpDay;
  const stored = cur && isNum(cur.day) ? cur : null;
  const today = nowMs !== undefined && isNum(nowMs) ? xpDayKey(nowMs) : NaN;
  // a rewound clock never opens a new day; a missing clock continues the stored day
  const day = isNum(today) ? Math.max(today, stored?.day ?? today) : stored?.day ?? 0;
  if (stored && stored.day === day) return { day, rep: nz(stored.rep), def: nz(stored.def), defM: { ...(stored.defM ?? {}) }, win: !!stored.win, ...(stored.last ? { last: stored.last } : {}) };
  return { day, rep: 0, def: 0, defM: {}, win: false };
}
const withDay = (save: SaveState, d: XpDay): SaveState => ({ ...save, xpDay: d } as SaveState);
/** True when today's first-win bonus was already taken (Home's Today card). */
export const dayStateWin = (save: SaveState, nowMs: number): boolean => dayState(save, nowMs).win;

const chap = (c: number): number => Math.max(1, Math.min(10, Math.floor(c) || 1));
const lin = (d: { base: number; perChapter: number }, c: number): number => d.base + d.perChapter * chap(c);

export interface WinXpInput {
  chapter: number;
  boss: boolean;
  firstClear: boolean;
  /** highest chapter the player has reached; replays pay at max(mission chapter, this) so late-game replays keep the bar moving */
  frontierChapter?: number;
  /** stars earned for the first time on this win */
  newStars: number;
  stats?: { perfectStrikes?: number; perfectGuards?: number; maxLinesOnePlacement?: number; damageTaken?: number };
  nowMs?: number;
}

/** XP of a mission victory: itemised rows (pure, plus the day counters it advances). */
export function planWinXp(save: SaveState, inp: WinXpInput): { rows: XpRow[]; day: XpDay } {
  const c = inp.firstClear ? chap(inp.chapter) : chap(Math.max(inp.chapter, inp.frontierChapter ?? 0));
  const day = dayState(save, inp.nowMs);
  const rows: XpRow[] = [];
  const st = inp.stats ?? {};
  let tail = false;
  if (inp.firstClear) {
    rows.push({ key: 'clear', label: 'Mission cleared', amount: lin(XP_CLEAR, c) });
    rows.push({ key: 'first', label: 'First clear', amount: lin(XP_FIRST_CLEAR, c) });
  } else if (day.rep < XP_REPEAT_FULL_PER_DAY) {
    rows.push({ key: 'clear', label: 'Replay cleared', amount: lin(XP_REPEAT_CLEAR, c) });
    day.rep += 1;
  } else {
    tail = true;
    rows.push({ key: 'clear', label: 'Replay (daily limit)', amount: XP_REPEAT_TAIL });
    day.rep += 1;
  }
  if (inp.boss && inp.firstClear) rows.push({ key: 'boss', label: 'Boss felled', amount: lin(XP_BOSS, c) });
  if (inp.newStars > 0) rows.push({ key: 'stars', label: inp.newStars === 1 ? 'New star' : `${inp.newStars} new stars`, amount: inp.newStars * lin(XP_STAR, c) });
  if (!tail) {
    const ps = Math.min(XP_PERFECT.cap, nz(st.perfectStrikes) * XP_PERFECT.per);
    const pg = Math.min(XP_PERFECT.cap, nz(st.perfectGuards) * XP_PERFECT.per);
    if (ps > 0) rows.push({ key: 'strikes', label: 'Perfect strikes', amount: ps });
    if (pg > 0) rows.push({ key: 'guards', label: 'Perfect guards', amount: pg });
    const lines = nz(st.maxLinesOnePlacement);
    if (lines >= 3) rows.push({ key: 'lines', label: 'Triple clear', amount: XP_LINES.three });
    else if (lines >= 2) rows.push({ key: 'lines', label: 'Multi-line clear', amount: XP_LINES.two });
    if (st.damageTaken === 0) rows.push({ key: 'flawless', label: 'No damage taken', amount: XP_FLAWLESS.base + c });
  }
  if (inp.nowMs !== undefined && isNum(inp.nowMs) && !day.win) {
    const cap = Math.round(lin(XP_FIRST_WIN, c) * (hasPerk(save, 'hearth') ? HEARTH_CAP_FACTOR : 1));
    const bonus = Math.min(cap, rows.reduce((n, r) => n + r.amount, 0));
    if (bonus > 0) rows.push({ key: 'daily_first', label: 'First win today', amount: bonus });
    day.win = true;
  }
  return { rows, day };
}

/** Apply a mission victory's XP. Idempotence is the caller's (completeMission's claimedTx). */
export function awardWinXp(save: SaveState, inp: WinXpInput): XpAward {
  const p = planWinXp(save, inp);
  return awardXp(withDay(save, p.day), p.rows);
}

export interface DefeatXpInput {
  chapter: number;
  missionId: string;
  /** the mission was already cleared (consolation then follows the replay value) */
  cleared: boolean;
  nowMs?: number;
  /** de-dupe key of this defeat, e.g. `${txId}:${attempt}`; the same key twice in a row pays once */
  key?: string;
}
/** Consolation XP for a defeat: ~35% of the mission's clear value, the first N defeats per mission per day (and M per day), else nothing. */
export function awardDefeatXp(save: SaveState, inp: DefeatXpInput): XpAward {
  const day = dayState(save, inp.nowMs);
  const none = awardXp(save, []);
  if (inp.key !== undefined && day.last === inp.key) return none;
  const c = chap(inp.chapter);
  const per = nz(day.defM[inp.missionId]);
  if (per >= XP_DEFEAT_PER_MISSION_DAY) return none;
  const full = inp.cleared ? lin(XP_REPEAT_CLEAR, c) : lin(XP_CLEAR, c) + lin(XP_FIRST_CLEAR, c);
  const amount = Math.max(1, Math.round(full * XP_DEFEAT_SHARE));
  const nDefeats = Object.values(day.defM).reduce((n, v) => n + nz(v), 0);
  if (nDefeats >= XP_DEFEAT_PER_DAY) return none;
  const next: XpDay = { ...day, def: day.def + amount, defM: { ...day.defM, [inp.missionId]: per + 1 }, ...(inp.key !== undefined ? { last: inp.key } : {}) };
  return awardXp(withDay(save, next), [{ key: 'defeat', label: 'Hard fought', amount }]);
}

// ---- activity rows (each caller is already idempotent: claim entitlement, mask, daily claim, consumed chest)

const act = (key: string, label: string, amount: number): XpRow[] => [{ key, label, amount }];
export const xpForContract = (chapter: number): XpRow[] => act('contract', 'Contract done', lin(XP_ACTIVITY.contract, chapter));
export const xpForTrial = (): XpRow[] => act('trial', 'Trial passed', XP_ACTIVITY.trial);
export const xpForChallenge = (chapter: number, mastery: boolean, first: boolean): XpRow[] => [
  ...(first ? act('challenge', 'Challenge cleared', lin(XP_ACTIVITY.challengeFirst, chapter)) : []),
  ...(mastery ? act('challenge_mastery', 'Challenge mastery', XP_ACTIVITY.challengeMastery) : []),
];
export const xpForMasteryRanks = (ranks: readonly number[]): XpRow[] => act('mastery_rank', ranks.length > 1 ? 'Mastery ranks claimed' : 'Mastery rank claimed', ranks.reduce((n, r) => n + XP_ACTIVITY.masteryRank.base + XP_ACTIVITY.masteryRank.perRank * r, 0));
export const xpForHeroRanks = (ranks: readonly number[]): XpRow[] => act('hero_rank', ranks.length > 1 ? 'Hero ranks claimed' : 'Hero rank claimed', ranks.reduce((n, r) => n + XP_ACTIVITY.heroRank.base + XP_ACTIVITY.heroRank.perRank * r, 0));
export const xpForChest = (): XpRow[] => act('chest', 'Chest opened', XP_ACTIVITY.chest);
export const xpForRecord = (): XpRow[] => act('record', 'Record reached', XP_ACTIVITY.record);
export const xpForDaily = (streak: number): XpRow[] => [
  ...act('login', 'Daily visit', XP_ACTIVITY.login),
  ...(streak > 1 ? act('streak', `${streak}-day streak`, XP_ACTIVITY.streakStep * Math.min(XP_ACTIVITY.streakMax, streak - 1)) : []),
];

// ---------------------------------------------------------------- backfill for saves that predate player levels

/**
 * XP a save "would have earned" so far, from what it holds: cleared missions (clear + first clear), stars, boss kills, weapon and hero
 * mastery, claimed contracts / trials / challenges / records, and replays (fights won beyond first clears). Capped at the floor of
 * LEVEL_BACKFILL_MAX_LEVEL so the top stretch is still earned. Deterministic.
 */
export function backfillXp(save: SaveState): number {
  let xp = 0;
  let cleared = 0;
  for (const m of MISSIONS) {
    const p = save.progress?.[m.id];
    if (!p?.cleared) continue;
    cleared++;
    xp += lin(XP_CLEAR, m.chapter) + lin(XP_FIRST_CLEAR, m.chapter) + (m.kind === 'boss' ? lin(XP_BOSS, m.chapter) : 0) + nz(p.stars) * lin(XP_STAR, m.chapter);
  }
  for (const v of Object.values(save.mastery ?? {})) xp += nz(v) * 2;
  for (const v of Object.values(save.masteryExtra ?? {})) xp += nz(v) * 2;
  for (const v of Object.values(save.heroWins ?? {})) xp += nz(v) * 6;
  let ent = 0;
  for (const e of save.entitlements ?? []) if (/^(contract|trial|challenge|record)\./.test(e)) ent++;
  xp += ent * 30;
  const won = nz((save as SaveState & { best?: { fightsWon?: number } }).best?.fightsWon);
  xp += Math.max(0, won - cleared) * 45;
  return Math.min(xp, LEVEL_XP[LEVEL_BACKFILL_MAX_LEVEL - 1]);
}

export type { LevelRewardKind };
