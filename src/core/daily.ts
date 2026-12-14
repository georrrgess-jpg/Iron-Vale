/**
 * IRONVALE — retention systems (core only; the UI calls these by name).
 *
 *  - Daily streak (7 days, local calendar day, Streak Shield, best streak kept)
 *  - Free chest every 8 hours of real time (never more than one stored; locked until the tutorial chest is opened)
 *  - Records: best streak / damage per hero, Perfect strikes, fights won, one-time record milestones
 *  - nextUnlockHint: the single closest reward the player is working toward
 *
 * Everything is pure and immutable: functions return a new SaveState. All new save fields are OPTIONAL
 * (`daily`, `freeChest`, `best`, `clockHigh`); a save without them behaves like a fresh player, so v4/v5 saves load
 * untouched and no version bump is needed. Milestone payouts are recorded as entitlements
 * (`record.<id>.v1`) so they are paid exactly once.
 *
 * Time: callers pass `nowMs` (Date.now()). The daily streak is counted in LOCAL calendar days via a
 * day number built from the local year/month/day (so DST changes never add or lose a day). Travelling
 * or a manual clock change never punishes the player: a day number that goes backwards just means
 * "already claimed".
 *
 * Clock high-water mark: every claim stores `clockHigh` (the latest time ever used for a claim) and all
 * elapsed/day maths use max(now, clockHigh). Setting the device clock back therefore never makes a
 * claim ready again (no free chests or daily gifts from clock toggling); the price is that a clock that
 * was once moved far FORWARD and then claimed keeps that claim locked until real time catches up.
 * A long honest absence works as before (time only moves forward).
 */
import type { HeroId, SaveState } from './types';
import { getWeapon } from './content/items';
import { MISSIONS } from './content/campaign';
import { addMastery, makeChest } from './chest';
import { masteryInfo, currentChestChapter, pursuitInfo, pursuitTiers } from './progression';
import { MASTERY_THRESHOLDS } from './chest';
import { awardXp, freeChestInterval, summaryOf, xpForDaily, xpForRecord, type XpSummary } from './xp';
import { DAILY_REWARDS, FREE_CHEST_INTERVAL_MS, RECORD_MILESTONES, SHIELD_SPARE_TOKENS, type DailyRewardDef, type RecordMilestoneDef } from './balance';

export type DailyReward = DailyRewardDef;
export { DAILY_REWARDS, FREE_CHEST_INTERVAL_MS };

// ---------------------------------------------------------------- saved shapes (all optional on SaveState)

export interface DailyState {
  /** local day number of the last claim */
  lastDay: number;
  lastClaimMs: number;
  /** consecutive days claimed (keeps counting past 7; the reward cycle is ((streak - 1) % 7) + 1) */
  streak: number;
  /** best streak ever */
  best: number;
  /** Streak Shields held (0 or 1) */
  shield: number;
}

export interface FreeChestState {
  lastClaimMs: number;
  /** number of free chests claimed (used for unique chest ids) */
  claims: number;
}

export interface BestStats {
  bestStreak: number;
  bestDamage: number;
  perfectsTotal: number;
  fightsWon: number;
  /** best clear streak per hero */
  comboRecord: Partial<Record<HeroId, number>>;
}

type RetentionSave = SaveState & { daily?: DailyState; freeChest?: FreeChestState; best?: BestStats; clockHigh?: number };
const ext = (s: SaveState): RetentionSave => s as RetentionSave;

const MS_DAY = 86_400_000;
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

// ---------------------------------------------------------------- clock high-water mark

/** The highest clock reading ever used for a claim (0 when none, or when the saved value is junk). */
export function clockHigh(save: SaveState): number {
  const c = ext(save).clockHigh;
  return isNum(c) && c > 0 ? c : 0;
}

/** The time all retention maths use: the device clock, but never earlier than the high-water mark. NaN stays NaN. */
export function effectiveNow(save: SaveState, nowMs: number): number {
  if (!isNum(nowMs)) return nowMs;
  return Math.max(nowMs, clockHigh(save));
}

/** Record `nowMs` as the clock high-water mark (returns the same object when nothing changes). Safe to call on any persist. */
export function noteClock(save: SaveState, nowMs: number): SaveState {
  if (!isNum(nowMs) || nowMs <= clockHigh(save)) return save;
  return { ...save, clockHigh: nowMs } as SaveState;
}

// ---------------------------------------------------------------- local day keys

/**
 * Integer local-calendar-day number for a timestamp (days since 1970-01-01 of the LOCAL date).
 * Built from the local y/m/d through Date.UTC, so a DST shift (23 or 25 hour day) is still exactly one day.
 * Returns NaN for an invalid timestamp.
 */
export function localDayKey(nowMs: number): number {
  if (!isNum(nowMs)) return NaN;
  const d = new Date(nowMs);
  return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / MS_DAY);
}

/** Milliseconds from `nowMs` until the next local midnight (DST-safe: uses the local calendar). */
export function msUntilLocalMidnight(nowMs: number): number {
  if (!isNum(nowMs)) return 0;
  const d = new Date(nowMs);
  return Math.max(0, new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime() - nowMs);
}

// ---------------------------------------------------------------- daily streak

export interface DailyStatus {
  /** 1..7: the streak day the next claim pays (shown even while today's claim is done: tomorrow's day) */
  day: number;
  /** current streak length (0 when the streak is already lost and the next claim restarts at day 1) */
  streak: number;
  canClaim: boolean;
  /** 0 when claimable now, else ms until the next local midnight (when the next day opens) */
  msUntilNext: number;
  /** the 7 rewards, index 0 = day 1 (day 7 = Victory Chest) */
  rewards: DailyReward[];
  /** a Streak Shield is held */
  shieldAvailable: boolean;
  /** best streak ever */
  bestStreak: number;
  /** claiming now would spend the Streak Shield to save the streak */
  willUseShield: boolean;
}

type Mode = 'first' | 'continue' | 'shield' | 'reset' | 'claimed' | 'invalid';
interface Plan {
  mode: Mode;
  /** the (high-water-adjusted) time the plan was made for */
  at: number;
  today: number;
  canClaim: boolean;
  /** streak after claiming (only when canClaim) */
  nextStreak: number;
}

function readDaily(save: SaveState): DailyState | null {
  const d = ext(save).daily;
  if (!d || !isNum(d.lastDay) || !isNum(d.streak)) return null;
  return { lastDay: d.lastDay, lastClaimMs: isNum(d.lastClaimMs) ? d.lastClaimMs : 0, streak: Math.max(0, Math.floor(d.streak)), best: isNum(d.best) ? Math.max(0, Math.floor(d.best)) : 0, shield: d.shield > 0 ? 1 : 0 };
}

function planDaily(save: SaveState, nowMs: number): Plan {
  const at = effectiveNow(save, nowMs);
  const today = localDayKey(at);
  if (!isNum(today)) return { mode: 'invalid', at, today, canClaim: false, nextStreak: 0 };
  const d = readDaily(save);
  if (!d) return { mode: 'first', at, today, canClaim: true, nextStreak: 1 };
  const gap = today - d.lastDay;
  // today or any earlier day (travel west, clock set back) means "already claimed": no pay for a rewound clock
  if (gap <= 0) return { mode: 'claimed', at, today, canClaim: false, nextStreak: d.streak };
  if (gap === 1) return { mode: 'continue', at, today, canClaim: true, nextStreak: d.streak + 1 };
  if (gap === 2 && d.shield > 0) return { mode: 'shield', at, today, canClaim: true, nextStreak: d.streak + 1 };
  return { mode: 'reset', at, today, canClaim: true, nextStreak: 1 };
}

/** Real ms from `nowMs` until the local midnight that ends calendar day `dayKey`. */
function msUntilEndOfDay(dayKey: number, nowMs: number): number {
  const u = new Date(dayKey * MS_DAY);
  return Math.max(0, new Date(u.getUTCFullYear(), u.getUTCMonth(), u.getUTCDate() + 1).getTime() - nowMs);
}

const rewardForStreak = (streak: number): DailyReward => DAILY_REWARDS[(Math.max(1, streak) - 1) % DAILY_REWARDS.length];

export function dailyStatus(save: SaveState, nowMs: number): DailyStatus {
  const plan = planDaily(save, nowMs);
  const d = readDaily(save);
  const streak = d?.streak ?? 0;
  const day = plan.canClaim ? ((plan.nextStreak - 1) % 7) + 1 : (streak % 7) + 1;
  return {
    day,
    streak: plan.canClaim && plan.mode === 'reset' ? 0 : streak,
    canClaim: plan.canClaim,
    msUntilNext: plan.canClaim ? 0 : plan.mode === 'invalid' ? msUntilLocalMidnight(nowMs) : msUntilEndOfDay(d ? Math.max(d.lastDay, plan.today) : plan.today, nowMs),
    rewards: DAILY_REWARDS.map((r) => ({ ...r })),
    shieldAvailable: (d?.shield ?? 0) > 0,
    bestStreak: d?.best ?? 0,
    willUseShield: plan.mode === 'shield',
  };
}

function nameOf(weaponId: string): string {
  return getWeapon(weaponId)?.name ?? weaponId;
}

/** Pay one DailyReward; returns the save and the reward as it was actually paid (conversions applied). */
function payReward(save: SaveState, def: DailyReward, chestKey: string, shieldHeld: boolean): { save: SaveState; reward: DailyReward } {
  switch (def.kind) {
    case 'tokens':
      return { save: { ...save, tokens: save.tokens + def.amount }, reward: { ...def } };
    case 'chest': {
      const id = `chest_${chestKey}`;
      if (save.chests.some((c) => c.id === id)) return { save, reward: { ...def } };
      return { save: { ...save, chests: [...save.chests, makeChest(save, id, currentChestChapter(save), 'daily')] }, reward: { ...def } };
    }
    case 'mastery': {
      const w = save.loadout.weapon;
      const r = addMastery(save, w, def.amount);
      if (r.masteryGain <= 0 && r.tokenGain > 0) {
        return { save: r.save, reward: { kind: 'tokens', amount: r.tokenGain, label: `${r.tokenGain} tokens (${nameOf(w)} is mastered)` } };
      }
      if (r.masteryGain <= 0) return { save, reward: { ...def, amount: 0, label: 'Mastery +0' } };
      const extra = r.tokenGain > 0 ? ` and ${r.tokenGain} tokens` : '';
      return { save: r.save, reward: { kind: 'mastery', amount: r.masteryGain, label: `Mastery +${r.masteryGain} for ${nameOf(w)}${extra}` } };
    }
    case 'shield': {
      if (shieldHeld) {
        return { save: { ...save, tokens: save.tokens + SHIELD_SPARE_TOKENS }, reward: { kind: 'tokens', amount: SHIELD_SPARE_TOKENS, label: `${SHIELD_SPARE_TOKENS} tokens (Streak Shield already held)` } };
      }
      return { save, reward: { ...def } }; // the shield itself is set in claimDaily's state update
    }
  }
}

/**
 * Claim today's reward. Idempotent per local day: a second call the same day returns the save unchanged
 * with `claimed: false` and the reward that was paid today. Missing exactly one day spends the Streak
 * Shield (if held) and keeps the streak; otherwise the streak restarts at day 1 (the best streak is kept).
 */
export function claimDaily(save: SaveState, nowMs: number): { save: SaveState; reward: DailyReward; claimed: boolean; /** player-level XP of this claim (daily visit + streak) */ xp?: XpSummary } {
  const plan = planDaily(save, nowMs);
  const d = readDaily(save);
  if (!plan.canClaim) {
    return { save, reward: { ...rewardForStreak(d?.streak ?? 1) }, claimed: false };
  }
  const shieldHeld = (d?.shield ?? 0) > 0;
  const shieldAfterMiss = plan.mode === 'shield' ? 0 : shieldHeld ? 1 : 0;
  const def = rewardForStreak(plan.nextStreak);
  const paid = payReward(save, def, `daily_${plan.today}`, shieldAfterMiss > 0);
  const gotShield = def.kind === 'shield' && paid.reward.kind === 'shield';
  const daily: DailyState = {
    lastDay: plan.today,
    lastClaimMs: plan.at,
    streak: plan.nextStreak,
    best: Math.max(d?.best ?? 0, plan.nextStreak),
    shield: gotShield ? 1 : shieldAfterMiss,
  };
  const xa = awardXp({ ...paid.save, daily, clockHigh: Math.max(plan.at, clockHigh(save)) } as SaveState, xpForDaily(plan.nextStreak));
  return { save: xa.save, reward: paid.reward, claimed: true, xp: summaryOf(xa) };
}

// ---------------------------------------------------------------- free chest

export interface FreeChestStatus {
  ready: boolean;
  /** ms until the next free chest (0 when ready, and 0 while locked) */
  msLeft: number;
  /** 0..1 fill of the timer (1 when ready, 0 while locked) */
  progress: number;
  /**
   * Optional: true while the free chest is not offered yet because the scripted tutorial chest (first
   * clear of mission 1-1) has not been opened. `ready` is false and `msLeft` 0 then; the UI should hide
   * the pill instead of showing a countdown.
   */
  locked?: boolean;
}

/** True once the scripted tutorial chest was earned AND opened (so a random free chest never comes first). */
export function tutorialChestOpened(save: SaveState): boolean {
  if (save.chests.some((c) => !!c.tutorial) || save.pendingReveal?.tutorial === true) return false;
  const m = MISSIONS.find((x) => x.tutorialChest);
  if (!m) return true;
  return !!save.progress[m.id]?.cleared || save.ownedWeapons.includes(m.tutorialChest!);
}

function freeChestElapsed(save: SaveState, nowMs: number): number {
  const fc = ext(save).freeChest;
  if (!fc || !isNum(fc.lastClaimMs) || !isNum(nowMs)) return Infinity;
  // never earlier than the high-water mark: a clock set back (or forward and back) cannot refill the timer
  return Math.max(0, effectiveNow(save, nowMs) - fc.lastClaimMs);
}

export function freeChestStatus(save: SaveState, nowMs: number): FreeChestStatus {
  if (!tutorialChestOpened(save)) return { ready: false, msLeft: 0, progress: 0, locked: true };
  const elapsed = freeChestElapsed(save, nowMs);
  const interval = freeChestInterval(save, FREE_CHEST_INTERVAL_MS); // Hourglass perks (player level) shorten it
  if (elapsed >= interval) return { ready: true, msLeft: 0, progress: 1 };
  return { ready: false, msLeft: Math.ceil(interval - elapsed), progress: elapsed / interval };
}

/**
 * Claim the free chest (adds a Victory Chest of the player's current chapter to save.chests; open it with
 * openChest as usual). chestId is '' and the save is unchanged when the chest is not ready.
 */
export function claimFreeChest(save: SaveState, nowMs: number): { save: SaveState; chestId: string } {
  if (!freeChestStatus(save, nowMs).ready) return { save, chestId: '' };
  const claims = ext(save).freeChest?.claims ?? 0;
  let n = claims + 1;
  while (save.chests.some((c) => c.id === `chest_free_${n}`)) n++;
  const chestId = `chest_free_${n}`;
  const at = effectiveNow(save, nowMs);
  const next: RetentionSave = {
    ...save,
    chests: [...save.chests, makeChest(save, chestId, currentChestChapter(save), 'free')],
    freeChest: { lastClaimMs: isNum(at) ? at : 0, claims: n },
    ...(isNum(at) ? { clockHigh: Math.max(at, clockHigh(save)) } : {}),
  };
  return { save: next, chestId };
}

// ---------------------------------------------------------------- records and milestones

export const EMPTY_BEST: Readonly<BestStats> = Object.freeze({ bestStreak: 0, bestDamage: 0, perfectsTotal: 0, fightsWon: 0, comboRecord: {} });

/** Records so far (zeros for a save that never recorded). */
export function bestStats(save: SaveState): BestStats {
  const b = ext(save).best;
  if (!b) return { ...EMPTY_BEST, comboRecord: {} };
  return {
    bestStreak: isNum(b.bestStreak) ? b.bestStreak : 0,
    bestDamage: isNum(b.bestDamage) ? b.bestDamage : 0,
    perfectsTotal: isNum(b.perfectsTotal) ? b.perfectsTotal : 0,
    fightsWon: isNum(b.fightsWon) ? b.fightsWon : 0,
    comboRecord: { ...(b.comboRecord ?? {}) },
  };
}

/** What the UI reports when a fight ends. */
export interface FightStats {
  hero: HeroId;
  /** best run of consecutive trays with a clear this fight (CombatState.clearStreak peak) */
  streak: number;
  /** biggest single strike this fight */
  damage: number;
  /** Perfect strikes landed this fight (CombatState.stats.perfectStrikes) */
  perfects: number;
  won: boolean;
}

export type RecordKey = 'bestStreak' | 'bestDamage' | 'comboRecord';

/**
 * Fold one finished fight into the records. Call once per fight end (win or loss: streak, damage and
 * Perfect strikes count either way, fightsWon only on a win). Returns the new save and which records
 * were beaten (for a "New record" flourish; bestStreak/bestDamage are only flagged when beating a
 * non-zero previous value, so a first fight does not shout).
 */
export function recordBest(save: SaveState, stats: FightStats): { save: SaveState; newRecords: RecordKey[] } {
  const b = bestStats(save);
  const streak = Math.max(0, Math.floor(stats.streak || 0));
  const damage = Math.max(0, Math.floor(stats.damage || 0));
  const perfects = Math.max(0, Math.floor(stats.perfects || 0));
  const newRecords: RecordKey[] = [];
  const prevHero = b.comboRecord[stats.hero] ?? 0;
  if (streak > b.bestStreak) { if (b.bestStreak > 0) newRecords.push('bestStreak'); b.bestStreak = streak; }
  if (damage > b.bestDamage) { if (b.bestDamage > 0) newRecords.push('bestDamage'); b.bestDamage = damage; }
  if (streak > prevHero) { if (prevHero > 0) newRecords.push('comboRecord'); b.comboRecord[stats.hero] = streak; }
  b.perfectsTotal += perfects;
  if (stats.won) b.fightsWon += 1;
  return { save: { ...save, best: b } as SaveState, newRecords };
}

export interface MilestoneInfo {
  id: string;
  label: string;
  /** 0..1 */
  progress: number;
  reward: DailyReward;
}

const trackValue = (b: BestStats, t: RecordMilestoneDef['track']): number => (t === 'perfects' ? b.perfectsTotal : t === 'wins' ? b.fightsWon : b.bestStreak);
const milestoneReward = (m: RecordMilestoneDef): DailyReward => ({ kind: 'tokens', amount: m.tokens, label: `${m.tokens} tokens` });
const milestoneEntitlement = (id: string) => `record.${id}.v1`;

/** The closest milestone not yet reached (highest progress; ties: smaller target), or null when all are reached. */
export function milestoneForTotals(best: BestStats): MilestoneInfo | null {
  let pick: RecordMilestoneDef | null = null;
  let pickP = -1;
  for (const m of RECORD_MILESTONES) {
    const v = trackValue(best, m.track);
    if (v >= m.target) continue;
    const p = v / m.target;
    if (p > pickP || (p === pickP && pick && m.target < pick.target)) { pick = m; pickP = p; }
  }
  return pick ? { id: pick.id, label: pick.label, progress: pickP, reward: milestoneReward(pick) } : null;
}

/** Milestones that are reached but not yet claimed. */
export function pendingMilestones(save: SaveState): MilestoneInfo[] {
  const b = bestStats(save);
  const ent = new Set(save.entitlements ?? []);
  return RECORD_MILESTONES
    .filter((m) => trackValue(b, m.track) >= m.target && !ent.has(milestoneEntitlement(m.id)))
    .map((m) => ({ id: m.id, label: m.label, progress: 1, reward: milestoneReward(m) }));
}

/** Pay a reached milestone once (tokens). Idempotent: claiming again changes nothing. */
export function claimMilestone(save: SaveState, id: string): { save: SaveState; reward: DailyReward | null; ok: boolean; xp?: XpSummary; error?: 'unknown' | 'not_reached' | 'already_claimed' } {
  const m = RECORD_MILESTONES.find((x) => x.id === id);
  if (!m) return { save, reward: null, ok: false, error: 'unknown' };
  const ent = save.entitlements ?? [];
  if (ent.includes(milestoneEntitlement(id))) return { save, reward: null, ok: false, error: 'already_claimed' };
  if (trackValue(bestStats(save), m.track) < m.target) return { save, reward: null, ok: false, error: 'not_reached' };
  const xa = awardXp({ ...save, tokens: save.tokens + m.tokens, entitlements: [...ent, milestoneEntitlement(id)] }, xpForRecord());
  return { save: xa.save, reward: milestoneReward(m), ok: true, xp: summaryOf(xa) };
}

// ---------------------------------------------------------------- near-miss "almost there"

export interface UnlockHint {
  label: string;
  /** 0..1, always < 1 */
  progress: number;
  /** human place to go, e.g. 'Armory' */
  where: string;
  /** route key for navigation: 'armory' | 'campaign' | 'journal' */
  route: string;
  /** short line with the exact remainder, e.g. '12 tokens to go' */
  detail: string;
}

/**
 * The single closest reward the player is working toward (highest progress below 1) across the chosen
 * item goal, the equipped weapon's next Mastery level, the chapter star goal and the next record
 * milestone. Always returns a hint (a first campaign nudge when nothing else is in progress).
 */
export function nextUnlockHint(save: SaveState): UnlockHint {
  const cands: UnlockHint[] = [];

  const p = pursuitInfo(save);
  if (!p.owned && p.tokenPrice !== null && !p.blocked && p.tokenProgress < 1) {
    cands.push({ label: p.name, progress: p.tokenProgress, where: 'Armory', route: 'armory', detail: `${p.tokensNeeded} token${p.tokensNeeded === 1 ? '' : 's'} to go` });
  }

  const w = save.loadout.weapon;
  const mi = masteryInfo(save, w);
  if (!mi.mastered && mi.nextThreshold !== null) {
    const prev = mi.level === 0 ? 0 : (MASTERY_THRESHOLDS as readonly number[])[mi.level - 1];
    const span = mi.nextThreshold - prev;
    cands.push({ label: `${nameOf(w)} Mastery ${mi.level + 1}`, progress: Math.max(0, Math.min(0.999, (mi.points - prev) / span)), where: 'Armory', route: 'armory', detail: `${mi.nextThreshold - mi.points} Mastery points to go` });
  }

  const goal = pursuitTiers(save).chapter;
  if (goal.reward && goal.progress[1] > 0 && goal.progress[0] < goal.progress[1]) {
    cands.push({ label: goal.reward, progress: goal.progress[0] / goal.progress[1], where: 'Campaign', route: 'campaign', detail: `${goal.progress[1] - goal.progress[0]} ${goal.unit ?? 'to go'} to go`.replace(' to go to go', ' to go') });
  }

  const ms = milestoneForTotals(bestStats(save));
  if (ms) cands.push({ label: ms.label, progress: ms.progress, where: 'Journal', route: 'journal', detail: `Pays ${ms.reward.label}` });

  let best: UnlockHint | null = null;
  for (const c of cands) if (!best || c.progress > best.progress) best = c;
  return best ?? { label: 'Your next hunt', progress: 0, where: 'Campaign', route: 'campaign', detail: 'Win a fight to start earning' };
}
