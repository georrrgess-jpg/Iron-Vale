/**
 * IRONVALE — campaign progression, loadouts, stars, pursuits, practice (brief §6, §8, §9, §16).
 * Pure and immutable: every function returns a new SaveState (or the same object when nothing changes).
 *
 * Stars: per-star flags are kept in save.flags as `star:{missionId}:{0|1|2}` (0 = complete,
 * 1 = HP threshold, 2 = skill objective). Stars accumulate across runs; progress[id].stars = count.
 *
 * Failed hunts: the brief mentions modest capped XP, but SaveState has no XP field, so failMission
 * grants nothing; it only claims the txId (retries cannot later claim it) and clears the active
 * encounter. Owned gear, unlocks and committed rewards are untouched.
 */
import { noteDailyWin } from './daily3';
import { noteFeatWin } from './feat_stats';
import type { EncounterDef, HeroId, Loadout, MissionDef, Rarity, SaveState, SkinId, WeaponFamily, WeaponId } from './types';
import { CRESTS, DEFAULT_SKIN, SKINS, WEAPONS, getCrest, getHero, getSkin, getWeapon, itemKind, itemName, itemRarity, tokenPrice } from './content/items';
import {
  CHAPTERS, MISSIONS, PRACTICE_ENCOUNTER, bossMissionId, chapterMissions, chapterOf, frontierMission, getMission, highestUnlockedChapter,
  isMissionCleared, isMissionUnlocked, nextMission, recommendedLevel,
} from './content/campaign';
import { applyWinMastery, type MasteryAward } from './mastery';
import { awardDefeatXp, awardWinXp, summaryOf, type XpSummary } from './xp';
import { awardItem, catalog, computeOdds, grantVault, makeChest, makeTutorialChest, masteryLevel, masteryMultiplier, MASTERY_MAX, MASTERY_THRESHOLDS } from './chest';
import { CHAPTER_BOUNTY_TOKENS, CONTRACT_REWARDS, FAMILY_POWER, STAR_ARMOR_CHAPTERS, STAR_MILESTONE_TOKENS } from './balance';
import { abandonProgressEvents, contractsForChapter, currentContractChapter, nextContract, recordProgressEvents, rewardLabel } from './contracts';
import { syncRunes, type RuneGain } from './runes';
import { CHALLENGES, IRONBOUND_SKIN, challengeLockText, challengeRecord, challengeRewardText, challengeUnlocked, setProfileCrest } from './challenges';

export { setProfileCrest };

export const KINGSGUARD_SKIN = 'garrick_kingsguard';
/** Master update: earned by all 24 stars in Chapter 1 (fixed milestone, granted retroactively by save v5). */
export const LANTERNGUARD_SKIN = 'garrick_lanternguard';
export const LANTERNGUARD_ENTITLEMENT = `ms.c1.stars24.${LANTERNGUARD_SKIN}.v1`;

// ---------------- Transactions ----------------

/** Allocate a unique transaction id (e.g. when a mission starts). */
export function allocateTx(save: SaveState): { save: SaveState; txId: string } {
  return { save: { ...save, nextTx: save.nextTx + 1 }, txId: `tx${save.nextTx}` };
}

// ---------------- Stars ----------------

export interface MissionStats {
  perfectStrikes: number;
  perfectGuards: number;
  maxLinesOneTray: number;
  maxLinesOnePlacement: number;
  damageTaken: number;
  turns: number;
}

export interface MissionResult {
  txId: string;
  /** remaining HP / max HP at mission end (0..1). */
  hpFraction: number;
  /** aggregated across the mission's encounters (max for max-fields, sum for counts). */
  stats: MissionStats;
  /** weapon used; defaults to save.loadout.weapon. */
  weapon?: WeaponId;
  /** clock for the first-win-of-the-day Mastery bonus (omitted = no daily bonus) */
  nowMs?: number;
}

/**
 * Skill objective semantics:
 *  perfect_strikes / perfect_guards: count >= target
 *  multi_line: maxLinesOnePlacement >= target      three_line: maxLinesOneTray >= target
 *  turns_under: turns <= target                     family: weapon family === skill.family
 */
export function skillMet(skill: MissionDef['skill'], stats: MissionStats, family: WeaponFamily | undefined): boolean {
  switch (skill.id) {
    case 'perfect_strikes': return stats.perfectStrikes >= skill.target;
    case 'perfect_guards': return stats.perfectGuards >= skill.target;
    case 'multi_line': return stats.maxLinesOnePlacement >= skill.target;
    case 'three_line': return stats.maxLinesOneTray >= skill.target;
    case 'turns_under': return stats.turns <= skill.target;
    case 'family': return family !== undefined && family === skill.family;
  }
}

export function evaluateStars(mission: MissionDef, result: MissionResult, family: WeaponFamily | undefined): [boolean, boolean, boolean] {
  return [true, result.hpFraction >= mission.hpStarThreshold, skillMet(mission.skill, result.stats, family)];
}

export function starFlags(save: Pick<SaveState, 'flags'>, missionId: string): [boolean, boolean, boolean] {
  return [0, 1, 2].map((k) => !!save.flags[`star:${missionId}:${k}`]) as [boolean, boolean, boolean];
}

export function chapterStars(save: Pick<SaveState, 'progress'>, chapter: number): number {
  return chapterMissions(chapter).reduce((n, m) => n + (save.progress[m.id]?.stars ?? 0), 0);
}

// ---------------- Fixed milestones (entitlements, save v4) ----------------

export type MilestoneGrant = { kind: 'weapon' | 'skin' | 'hero'; id: string } | { kind: 'tokens'; amount: number };

export interface MilestoneDef {
  /** stable, versioned entitlement id */
  id: string;
  /** player-facing condition */
  text: string;
  met: (s: SaveState) => boolean;
  grant: MilestoneGrant;
  /** already satisfied without granting (e.g. the item is owned or its tutorial chest is waiting). */
  satisfied?: (s: SaveState) => boolean;
  /** true for milestones introduced in save v4 (granted retroactively on migration). */
  introducedV4?: boolean;
}

const ownsGrant = (s: SaveState, g: MilestoneGrant): boolean =>
  g.kind === 'weapon' ? s.ownedWeapons.includes(g.id)
    : g.kind === 'skin' ? s.ownedSkins.includes(g.id)
      : g.kind === 'hero' ? s.unlockedHeroes.includes(g.id as HeroId) : false;

/** Every fixed campaign milestone, in campaign order. */
export const MILESTONES: readonly MilestoneDef[] = (() => {
  const out: MilestoneDef[] = [];
  for (const m of MISSIONS) {
    const label = `First clear of ${m.chapter}-${m.index} ${m.name}`;
    if (m.tutorialChest) {
      const w = m.tutorialChest;
      out.push({
        id: `ms.${m.id}.tutorial.${w}.v1`, text: label, grant: { kind: 'weapon', id: w },
        met: (s) => isMissionCleared(s, m.id),
        satisfied: (s) => s.ownedWeapons.includes(w) || s.chests.some((c) => c.tutorial === w) || (s.pendingReveal?.tutorial === true && s.pendingReveal.itemId === w),
      });
    }
    for (const r of m.firstClearReward ?? []) {
      out.push({ id: `ms.${m.id}.${r.kind}.${r.id}.v1`, text: label, grant: { kind: r.kind, id: r.id }, met: (s) => isMissionCleared(s, m.id) });
    }
    if (m.kind === 'boss') {
      out.push({
        id: `ms.${m.id}.bounty.v1`, text: `${label} (chapter bounty)`, introducedV4: true,
        grant: { kind: 'tokens', amount: CHAPTER_BOUNTY_TOKENS[m.chapter - 1] ?? 0 }, met: (s) => isMissionCleared(s, m.id),
      });
    }
    if (m.id === bossMissionId(1)) {
      out.push({ id: LANTERNGUARD_ENTITLEMENT, text: 'Earn all 24 stars in Chapter 1', grant: { kind: 'skin', id: LANTERNGUARD_SKIN }, met: (s) => chapterStars(s, 1) >= 24 });
    }
    if (m.id === bossMissionId(2)) {
      out.push({ id: `ms.c2.stars24.${KINGSGUARD_SKIN}.v1`, text: 'Earn all 24 stars in Chapter 2', grant: { kind: 'skin', id: KINGSGUARD_SKIN }, met: (s) => chapterStars(s, 2) >= 24 });
    }
    // Frostforge: star milestones in every chapter (12 stars, and 24 where no armor set is earned)
    if (m.kind === 'boss') {
      const ch = m.chapter;
      out.push({ id: starMilestoneId(ch, 12), text: `Earn 12 stars in Chapter ${ch}`, grant: { kind: 'tokens', amount: STAR_MILESTONE_TOKENS.half(ch) }, met: (s) => chapterStars(s, ch) >= 12 });
      if (!STAR_ARMOR_CHAPTERS.includes(ch)) {
        out.push({ id: starMilestoneId(ch, 24), text: `Earn all 24 stars in Chapter ${ch}`, grant: { kind: 'tokens', amount: STAR_MILESTONE_TOKENS.full(ch) }, met: (s) => chapterStars(s, ch) >= 24 });
      }
    }
  }
  return out;
})();

/** Entitlement id of a chapter star milestone (12 or 24 stars). */
export function starMilestoneId(chapter: number, stars: 12 | 24): string {
  return `ms.c${chapter}.stars${stars}.tokens.v1`;
}

/**
 * Grant every fixed milestone whose condition is met and whose entitlement is missing, exactly once.
 * Owning the item (or a pending tutorial chest for it) marks the entitlement fulfilled without any
 * duplicate compensation. Idempotent; returns the same object when nothing changes.
 */
export function reconcileMilestones(save: SaveState): { save: SaveState; granted: MilestoneGrant[] } {
  let s = save;
  const ent = new Set(save.entitlements ?? []);
  const granted: MilestoneGrant[] = [];
  let changed = false;
  for (const ms of MILESTONES) {
    if (ent.has(ms.id) || !ms.met(s)) continue;
    ent.add(ms.id);
    changed = true;
    const g = ms.grant;
    if (g.kind === 'tokens') {
      if (g.amount > 0) { s = { ...s, tokens: s.tokens + g.amount }; granted.push(g); }
    } else if (!ownsGrant(s, g) && !ms.satisfied?.(s)) {
      s = g.kind === 'hero' ? unlockHero(s, g.id as HeroId) : awardItem(s, g.id).save;
      granted.push(g);
    }
  }
  if (!changed) return { save, granted };
  return { save: { ...s, entitlements: [...ent] }, granted };
}

// ---------------- Mission completion ----------------

export interface CompletionSummary {
  ok: boolean;
  error?: 'unknown_mission' | 'locked';
  /** txId already claimed: nothing granted. */
  alreadyClaimed: boolean;
  firstClear: boolean;
  stars: [boolean, boolean, boolean];
  newStars: number;
  /** id of the chest added to save.chests (tutorial or normal), null when nothing granted. */
  chestId: string | null;
  /** Aurora Vault granted by this completion (first boss clear), if any. */
  vaultId?: string;
  tutorialChest: boolean;
  fixedRewards: Array<{ kind: 'weapon' | 'skin' | 'hero'; id: string; duplicate: boolean; masteryGain: number; tokenGain: number }>;
  heroesUnlocked: HeroId[];
  trophies: string[];
  nextMission: string | null;
  /** v4: tokens granted by fixed milestones on this claim (chapter bounty). */
  bountyTokens: number;
  /** Mastery points the equipped weapon earned from this win (0 when capped or not owned). */
  masteryGain: number;
  /** Weapon that earned them, and whether its mastery level rose. */
  masteryWeapon: WeaponId | null;
  masteryLevelUp: boolean;
  /** full Mastery breakdown of this win (XP lines, ranks, hero rank); optional for old callers */
  mastery?: MasteryAward;
  /** runes this clear paid (first clears of x-6 and bosses, core/runes.ts) */
  runes?: RuneGain[];
  /** player-level XP of this win: itemised rows, the bar before/after and the levels gained (see core/level.ts) */
  xp?: XpSummary;
}
/** The victory summary, under the name the level screens use. */
export type MissionSummary = CompletionSummary;

function emptySummary(over: Partial<CompletionSummary> = {}): CompletionSummary {
  return {
    ok: true, alreadyClaimed: false, firstClear: false, stars: [false, false, false], newStars: 0, chestId: null,
    tutorialChest: false, fixedRewards: [], heroesUnlocked: [], trophies: [], nextMission: null, bountyTokens: 0,
    masteryGain: 0, masteryWeapon: null, masteryLevelUp: false, ...over,
  };
}

function unlockHero(save: SaveState, hero: HeroId): SaveState {
  if (save.unlockedHeroes.includes(hero)) return save;
  const skin = DEFAULT_SKIN[hero];
  return {
    ...save,
    unlockedHeroes: [...save.unlockedHeroes, hero],
    ownedSkins: save.ownedSkins.includes(skin) ? save.ownedSkins : [...save.ownedSkins, skin],
    newItems: save.newItems.includes(hero) ? save.newItems : [...save.newItems, hero],
  };
}

/**
 * Claim a mission victory. Idempotent per txId. Grants (first clear): fixed rewards, hero unlocks,
 * trophy, tutorial chest (c1m1) instead of the normal chest; otherwise one normal Victory Chest with
 * the chapter pool snapshot. Also stars, Paladin (all 24 ch2 stars), selection of next mission.
 */
export function completeMission(save: SaveState, missionId: string, result: MissionResult): { save: SaveState; summary: CompletionSummary } {
  if (save.claimedTx.includes(result.txId)) return { save, summary: emptySummary({ alreadyClaimed: true }) };
  const mission = getMission(missionId);
  if (!mission) return { save, summary: emptySummary({ ok: false, error: 'unknown_mission' }) };
  if (!isMissionUnlocked(save, missionId)) return { save, summary: emptySummary({ ok: false, error: 'locked' }) };

  const summary = emptySummary();
  const prev = save.progress[missionId];
  summary.firstClear = !prev?.cleared;

  let s: SaveState = { ...save, claimedTx: [...save.claimedTx, result.txId] };
  s = noteFeatWin(s, { boss: mission.kind === 'boss', damageTaken: result.stats.damageTaken, hpFraction: result.hpFraction, turns: result.stats.turns }); // Feats counters (claimedTx guard; before hero wins move, so a backfill never counts this win twice)

  // Stars (cumulative per condition).
  const fam = getWeapon(result.weapon ?? s.loadout.weapon)?.family;
  summary.stars = evaluateStars(mission, result, fam);
  const flags = { ...s.flags };
  let count = 0;
  summary.stars.forEach((got, k) => {
    const key = `star:${missionId}:${k}`;
    if (got && !flags[key]) { flags[key] = true; summary.newStars++; }
    if (flags[key]) count++;
  });
  s = { ...s, flags, progress: { ...s.progress, [missionId]: { cleared: true, stars: count } } };

  // Mastery on every victory: base +1 (+2 boss) plus bonus lines (perfect strikes/guards, multi-line, first win of the
  // day), see mastery.ts. Legacy points fill to 30 first, the rest goes to masteryExtra. The hero also gains a win.
  {
    const wid = (result.weapon ?? s.loadout.weapon) as WeaponId;
    const w = applyWinMastery(s, wid, s.loadout.hero, mission.kind === 'boss', result.stats, result.nowMs);
    s = w.save;
    if (w.award) {
      summary.mastery = w.award;
      if (w.award.total > 0) {
        summary.masteryGain = w.award.total;
        summary.masteryWeapon = wid;
        summary.masteryLevelUp = w.award.rankAfter > w.award.rankBefore;
      }
    }
  }
  if (s.mercy && s.mercy[missionId]) { const { [missionId]: _drop, ...rest } = s.mercy; s = { ...s, mercy: rest }; }

  // First-clear fixed rewards, hero unlocks, trophy.
  if (summary.firstClear) {
    for (const r of mission.firstClearReward ?? []) {
      if (r.kind === 'hero') {
        s = unlockHero(s, r.id as HeroId);
        summary.heroesUnlocked.push(r.id as HeroId);
        summary.fixedRewards.push({ kind: 'hero', id: r.id, duplicate: false, masteryGain: 0, tokenGain: 0 });
      } else {
        const a = awardItem(s, r.id);
        s = a.save;
        summary.fixedRewards.push({ kind: r.kind, id: r.id, duplicate: a.duplicate, masteryGain: a.masteryGain, tokenGain: a.tokenGain });
      }
    }
    if (mission.kind === 'boss') {
      const trophy = `trophy_c${mission.chapter}`;
      if (!s.trophies.includes(trophy)) { s = { ...s, trophies: [...s.trophies, trophy] }; summary.trophies.push(trophy); }
    }
  }

  // Chapter 2 mastery -> Paladin.
  if (mission.chapter === 2 && chapterStars(s, 2) >= 24 && !s.ownedSkins.includes(KINGSGUARD_SKIN)) {
    const a = awardItem(s, KINGSGUARD_SKIN);
    s = a.save;
    summary.fixedRewards.push({ kind: 'skin', id: KINGSGUARD_SKIN, duplicate: false, masteryGain: 0, tokenGain: 0 });
  }

  // Chest (after boss clear so the snapshot already includes the newly unlocked signature weapon).
  const chestId = `chest_${result.txId}`;
  if (summary.firstClear && mission.tutorialChest) {
    s = { ...s, chests: [...s.chests, makeTutorialChest(chestId, mission.tutorialChest, missionId)] };
    summary.tutorialChest = true;
  } else {
    s = { ...s, chests: [...s.chests, makeChest(s, chestId, mission.chapter, missionId)] };
  }
  summary.chestId = chestId;
  // Aurora Vault (Stream C): the premium chest for every boss's first clear (idempotent per boss).
  if (summary.firstClear && mission.kind === 'boss') {
    const vid = `vault_boss_c${mission.chapter}`;
    const before = s;
    s = grantVault(s, vid, mission.chapter, missionId);
    if (s !== before) summary.vaultId = vid;
  }
  // Runes owed by the campaign (paid once per mission; the chapter 1 boss opens the Forge).
  {
    const rn = syncRunes(s);
    s = rn.save;
    if (rn.gains.length) summary.runes = rn.gains;
  }

  // Fixed milestones (v4 entitlements): records the unlocks above and grants the chapter bounty once.
  const ms = reconcileMilestones(s);
  s = ms.save;
  summary.bountyTokens = ms.granted.reduce((n, g) => n + (g.kind === 'tokens' ? g.amount : 0), 0);
  // Items granted by star milestones (e.g. Sunsworn) are reported like fixed rewards (never duplicated:
  // reconcile skips items already owned or granted above).
  for (const g of ms.granted) {
    if (g.kind !== 'tokens' && !summary.fixedRewards.some((r) => r.id === g.id)) {
      summary.fixedRewards.push({ kind: g.kind, id: g.id, duplicate: false, masteryGain: 0, tokenGain: 0 });
    }
  }

  // Player level XP (itemised; claimedTx above makes a reload or double call award nothing; replays and the first win of the day are capped in xp.ts).
  {
    const xa = awardWinXp(s, { chapter: mission.chapter, boss: mission.kind === 'boss', firstClear: summary.firstClear, frontierChapter: highestUnlockedChapter(s), newStars: summary.newStars, stats: result.stats, nowMs: result.nowMs });
    s = xa.save;
    summary.xp = summaryOf(xa);
  }

  // Today board (core/daily3.ts): this win counts toward the three daily goals once (claimedTx above guards a repeat).
  s = noteDailyWin(s, { txId: result.txId, hero: s.loadout.hero, stats: result.stats, nowMs: result.nowMs });

  // Clear active encounter, select the next preview.
  if (s.activeEncounter && s.activeEncounter.missionId === missionId) s = { ...s, activeEncounter: null };
  summary.nextMission = nextMission(missionId);
  s = { ...s, selectedMission: frontierMission(s) };
  return { save: s, summary };
}

/** Mastery earned per victory (any mission), and for a boss. */
export const WIN_MASTERY = 1;
export const WIN_MASTERY_BOSS = 2;
/**
 * Veteran's mercy: enemy HP reduction per consecutive loss, and the cap on counted losses.
 * Boss and challenge missions: -5% per loss from the first (max 3 = -15%).
 * Standard missions: the first loss is free of help, then -5% per further loss (2 losses = -5%, 3+ = -10%).
 */
export const MERCY_STEP_PCT = 5;
export const MERCY_MAX_LOSSES = 3;
/** Standard missions need this many consecutive losses before mercy starts (the Nth loss gives (N - 1) steps). */
export const MERCY_STANDARD_AFTER = 2;

/** Enemy HP reduction (percent: 0..15 boss/challenge, 0..10 standard) the next attempt at this mission gets. */
export function mercyPct(save: Pick<SaveState, 'mercy'>, missionId: string): number {
  const m = getMission(missionId);
  if (!m) return 0;
  const losses = Math.min(MERCY_MAX_LOSSES, Math.max(0, Math.floor(save.mercy?.[missionId] ?? 0)));
  if (m.kind === 'standard') return Math.max(0, losses - (MERCY_STANDARD_AFTER - 1)) * MERCY_STEP_PCT;
  return losses * MERCY_STEP_PCT;
}

/** The encounter with enemy HP reduced by `pct` percent (a copy; ids and patterns untouched). */
export function withMercy(enc: EncounterDef, pct: number): EncounterDef {
  if (!(pct > 0)) return enc;
  return { ...enc, enemy: { ...enc.enemy, maxHp: Math.max(1, Math.round(enc.enemy.maxHp * (1 - pct / 100))) } };
}

/**
 * Record a DEFEAT (not an abandon): fails the transaction like failMission and adds one consecutive loss on this
 * mission for Veteran's mercy (reset by completeMission). Idempotent per txId.
 */
export function recordDefeat(save: SaveState, missionId: string, txId: string): SaveState {
  if (save.claimedTx.includes(txId)) return save;
  const s = failMission(save, missionId, txId);
  const n = Math.min(MERCY_MAX_LOSSES, (s.mercy?.[missionId] ?? 0) + 1);
  return { ...s, mercy: { ...(s.mercy ?? {}), [missionId]: n } };
}

/**
 * A lost fight inside a campaign mission (the retry keeps its active encounter, so this does NOT claim the tx): adds one consecutive loss for
 * Veteran's mercy and pays the small consolation XP (about 35% of a clear, the first 2 defeats per mission per day, 6 per day; nothing for
 * missions the player left). The same defeat (same attempt) called twice pays once. Returns the new save and the XP summary (null: none paid).
 */
export function recordLoss(save: SaveState, missionId: string, nowMs?: number): { save: SaveState; xp: XpSummary | null } {
  const mission = getMission(missionId);
  if (!mission) return { save, xp: null };
  const ae = save.activeEncounter && save.activeEncounter.missionId === missionId ? save.activeEncounter : null;
  const n = Math.min(MERCY_MAX_LOSSES, (save.mercy?.[missionId] ?? 0) + 1);
  const s: SaveState = { ...save, mercy: { ...(save.mercy ?? {}), [missionId]: n } };
  const key = ae ? `${ae.txId}:${ae.progressTally?.attempt ?? 0}:${ae.progressTally?.enc ?? ae.encounterIndex}` : undefined;
  const xa = awardDefeatXp(s, { chapter: mission.chapter, missionId, cleared: isMissionCleared(s, missionId), nowMs, key });
  return { save: xa.save, xp: xa.total > 0 ? summaryOf(xa) : null };
}

/** Loss / abandon: no chest, no XP (see header). Idempotent per txId. */
export function failMission(save: SaveState, missionId: string, txId: string): SaveState {
  if (save.claimedTx.includes(txId)) return save;
  const s: SaveState = { ...save, claimedTx: [...save.claimedTx, txId] };
  return s.activeEncounter && s.activeEncounter.missionId === missionId ? { ...s, activeEncounter: null } : s;
}

/**
 * Abandon the campaign encounter in progress (the player starts a different mission and confirms):
 * its cumulative contract tally is recorded first (F-25), then the transaction is failed and the
 * encounter cleared (F-09). No-op without an active campaign encounter. Idempotent.
 */
export function abandonEncounter(save: SaveState): SaveState {
  const ae = save.activeEncounter;
  if (!ae || ae.practice) return save;
  const s = recordProgressEvents(save, abandonProgressEvents(ae));
  const out = failMission(s, ae.missionId, ae.txId);
  return out.activeEncounter ? { ...out, activeEncounter: null } : out;
}

/** The mission Home should feature: the encounter in progress (Resume), else the selection. */
export function homeMission(save: SaveState): string {
  const ae = save.activeEncounter;
  if (ae && !ae.practice && getMission(ae.missionId)) return ae.missionId;
  return save.selectedMission || frontierMission(save);
}

export function selectMission(save: SaveState, missionId: string): SaveState {
  return isMissionUnlocked(save, missionId) ? { ...save, selectedMission: missionId } : save;
}

// ---------------- Equipment ----------------

export interface EquipChange {
  hero?: HeroId;
  weapon?: WeaponId;
  skin?: SkinId;
}

/**
 * Validate ownership/unlock and update the loadout. Changing hero restores that hero's remembered
 * weapon/skin (heroLoadouts), defaulting to the current weapon and the hero's default skin.
 */
export function equip(save: SaveState, change: EquipChange): { save: SaveState; ok: boolean; error?: string } {
  let hero = save.loadout.hero;
  let weapon = save.loadout.weapon;
  let skin = save.loadout.skin;
  if (change.hero !== undefined && change.hero !== hero) {
    if (!getHero(change.hero)) return { save, ok: false, error: 'unknown_hero' };
    if (!save.unlockedHeroes.includes(change.hero)) return { save, ok: false, error: 'hero_locked' };
    hero = change.hero;
    const mem = save.heroLoadouts[hero];
    weapon = mem && save.ownedWeapons.includes(mem.weapon) ? mem.weapon : weapon;
    skin = mem && save.ownedSkins.includes(mem.skin) ? mem.skin : DEFAULT_SKIN[hero];
  }
  if (change.weapon !== undefined) {
    if (!getWeapon(change.weapon)) return { save, ok: false, error: 'unknown_weapon' };
    if (!save.ownedWeapons.includes(change.weapon)) return { save, ok: false, error: 'weapon_not_owned' };
    weapon = change.weapon;
  }
  if (change.skin !== undefined) {
    const def = getSkin(change.skin);
    if (!def) return { save, ok: false, error: 'unknown_skin' };
    if (def.hero !== hero) return { save, ok: false, error: 'skin_wrong_hero' };
    if (!save.ownedSkins.includes(change.skin)) return { save, ok: false, error: 'skin_not_owned' };
    skin = change.skin;
  }
  const loadout: Loadout = { hero, weapon, skin };
  return {
    save: { ...save, loadout, heroLoadouts: { ...save.heroLoadouts, [hero]: { weapon, skin } } },
    ok: true,
  };
}

/**
 * Equip & Play: equip a newly earned weapon or skin (switching hero for another hero's skin) and
 * select the next mission preview. Never starts combat.
 */
export function equipAndPlay(save: SaveState, itemId: string): { save: SaveState; ok: boolean; missionId: string; error?: string } {
  const kind = itemKind(itemId);
  const r = kind === 'weapon'
    ? equip(save, { weapon: itemId })
    : kind === 'skin'
      ? equip(save, { hero: getSkin(itemId)!.hero as HeroId, skin: itemId })
      : { save, ok: false, error: 'unknown_item' };
  const s = r.ok ? { ...r.save, newItems: r.save.newItems.filter((x) => x !== itemId) } : save;
  const missionId = frontierMission(s);
  return { save: { ...s, selectedMission: missionId }, ok: r.ok, missionId, error: r.error };
}

/** Weapon attack including mastery multiplier (unrounded; round only at final damage resolution). */
export function weaponAttack(save: Pick<SaveState, 'mastery'>, weaponId: WeaponId): number {
  const w = getWeapon(weaponId);
  if (!w) return 0;
  return w.baseAttack * masteryMultiplier(save.mastery[weaponId] ?? 0);
}

/**
 * Cross-family damage rating: Attack (with mastery) x the family's damage per Attack point (balance.ts FAMILY_POWER).
 * Use it to compare weapons of different families (a bow's 9 Attack hits like a greatsword's 14); compare Attack within a
 * family. Rarity bands are defined on this number (balance.ts WEAPON_ATTACK).
 */
export function weaponPower(save: Pick<SaveState, 'mastery'>, weaponId: WeaponId): number {
  const w = getWeapon(weaponId);
  if (!w) return 0;
  return weaponAttack(save, weaponId) * (FAMILY_POWER[w.family] ?? 1);
}

export function masteryInfo(save: Pick<SaveState, 'mastery'>, weaponId: WeaponId) {
  const points = save.mastery[weaponId] ?? 0;
  const level = masteryLevel(points);
  return {
    points,
    level,
    multiplier: masteryMultiplier(points),
    nextThreshold: level < 3 ? (MASTERY_THRESHOLDS as readonly number[])[level] : null,
    mastered: level === 3,
  };
}

export function markSeen(save: SaveState, id: string): SaveState {
  return save.newItems.includes(id) ? { ...save, newItems: save.newItems.filter((x) => x !== id) } : save;
}

// ---------------- Pursuit ----------------
//
// The pursuit marks one existing goal: a discovered-region weapon or skin the player does not own.
// It never changes chest odds, prices or drops, and it adds no currency: progress is the existing
// token balance against the item's fixed catalog price.

/** Region (chapter) an item belongs to, for pursuit eligibility. Milestone skins use their mission's chapter. */
function itemRegion(id: string): number | null {
  const w = getWeapon(id);
  if (w) return w.region;
  const k = getSkin(id);
  if (!k) return null;
  if (k.source === 'chest') return k.region ?? 1;
  if (k.id === KINGSGUARD_SKIN) return 2;
  if (k.id === LANTERNGUARD_SKIN) return 1;
  if (k.source === 'challenge') return 2; // Boss Challenges open after the Bell Tyrant
  const fixed = MISSIONS.find((m) => m.firstClearReward?.some((r) => r.id === id));
  return fixed ? fixed.chapter : null;
}

/** True when `itemId` may be selected as the pursuit right now. */
export function canPursue(save: SaveState, itemId: string): boolean {
  const kind = itemKind(itemId);
  if (!kind) return false;
  if (kind === 'weapon' ? save.ownedWeapons.includes(itemId) : save.ownedSkins.includes(itemId)) return false;
  const region = itemRegion(itemId);
  if (region === null || region > highestUnlockedChapter(save)) return false;
  const skin = getSkin(itemId);
  if (skin && (skin.source === 'default' || !save.unlockedHeroes.includes(skin.hero as HeroId))) return false;
  return true;
}

/** Every item that can currently be pursued (campaign order: region, then weapons before skins). */
export function pursuitCandidates(save: SaveState): string[] {
  const fixedWeapons = WEAPONS.filter((w) => w.fixedUnlock).map((w) => w.id);
  const ids = [...catalog(save).map((e) => e.id), ...fixedWeapons, 'garrick_blackguard', LANTERNGUARD_SKIN, KINGSGUARD_SKIN, 'garrick_ironbound'];
  return [...new Set(ids)].filter((id) => canPursue(save, id)).sort((a, b) => (itemRegion(a)! - itemRegion(b)!));
}

/** Select a pursuit (or clear it with null). Invalid or ineligible ids leave the save unchanged. */
export function setPursuit(save: SaveState, itemId: string | null): SaveState {
  if (itemId === null) return save.pursuit === null ? save : { ...save, pursuit: null };
  if (!canPursue(save, itemId)) return save;
  return save.pursuit === itemId ? save : { ...save, pursuit: itemId };
}

export interface PursuitInfo {
  itemId: string;
  kind: 'weapon' | 'skin';
  name: string;
  rarity: string;
  owned: boolean;
  /** true when the player chose it; false when it is the suggested default goal. */
  chosen: boolean;
  /** short player-facing source, e.g. 'Defeat Bell Tyrant (1-8)' or 'Victory Chests or 60 tokens'. */
  source: string;
  /** every exact route to the item, most direct first. */
  routes: string[];
  /** fixed catalog price, or null when the item is not sold. */
  tokenPrice: number | null;
  tokensHave: number;
  /** tokens still missing (0 when affordable or not sold). */
  tokensNeeded: number;
  /** min(1, tokens / price); 0 when not sold or blocked. */
  tokenProgress: number;
  /** buy() would succeed right now. */
  purchasable: boolean;
  /** why it cannot be bought yet ('not_in_pool' = its boss is not defeated). */
  blocked?: string;
  /** player-facing reason for a blocked item, e.g. 'Unlocks after Bell Tyrant (1-8)'; no token bar then. */
  unlockText?: string;
  /** chance per Victory Chest of the current chapter, at the current guarantee state (null: not in chests). */
  chestChance: number | null;
}

/** True when a not-yet-cleared mission hands this item out for free (tutorial chest or first-clear reward). */
function freeFromUpcomingClear(save: SaveState, itemId: string): boolean {
  return MISSIONS.some((m) => !isMissionCleared(save, m.id)
    && (m.tutorialChest === itemId || !!m.firstClearReward?.some((r) => r.id === itemId)));
}

/**
 * Default goal (F-11): the first pursuable item (campaign order) that can be bought now or can drop from
 * the current Victory Chest, skipping items a mission still in front of the player grants for free
 * (boss signature weapons, the tutorial chest, first-clear skins). Falls back to any pursuable item.
 */
export function suggestedPursuit(save: SaveState): string {
  const cands = pursuitCandidates(save);
  const cat = new Map(catalog(save).map((e) => [e.id, e]));
  const odds = computeOdds(save, makeChest(save, 'suggest_probe', currentChestChapter(save), 'probe'));
  const drops = new Set(odds.items.filter((i) => i.chance > 0).map((i) => i.id));
  const reachable = (id: string) => {
    const e = cat.get(id);
    const sold = !!e && (e.purchasable || e.reason === 'insufficient_tokens');
    return (sold || drops.has(id)) && !freeFromUpcomingClear(save, id);
  };
  return cands.find(reachable) ?? cands[0] ?? 'dawnspike';
}

/** Chapter of the Victory Chest the player is earning now (frontier chapter, capped at discovered). */
export function currentChestChapter(save: SaveState): number {
  return Math.max(1, Math.min(chapterOf(frontierMission(save)) || 1, highestUnlockedChapter(save)));
}

export function pursuitInfo(save: SaveState): PursuitInfo {
  const chosen = save.pursuit !== null && itemKind(save.pursuit) !== null;
  const itemId = chosen ? save.pursuit! : suggestedPursuit(save);
  const kind = itemKind(itemId) ?? 'weapon';
  const owned = kind === 'weapon' ? save.ownedWeapons.includes(itemId) : save.ownedSkins.includes(itemId);
  const price = tokenPrice(itemId);
  const w = getWeapon(itemId);
  const skin = getSkin(itemId);
  const routes: string[] = [];
  let source: string;
  const fixed = MISSIONS.find((m) => m.firstClearReward?.some((r) => r.id === itemId));
  const tutorial = MISSIONS.find((m) => m.tutorialChest === itemId);
  if (w?.fixedUnlock) {
    source = w.fixedUnlock.text.replace(/\.$/, '');
    routes.push(`${source}: granted once`);
  } else if (w?.signatureBoss !== undefined) {
    const c = CHAPTERS[w.signatureBoss - 1];
    source = `Defeat ${c.boss} (${c.id}-8)`;
    routes.push(`${source}: granted on the first clear`);
    routes.push(`Then Victory Chests from ${CHAPTERS[w.region - 1].region} onward`);
  } else if (skin && skin.source !== 'chest') {
    source = skin.unlockText;
    routes.push(skin.unlockText.replace(/\.$/, ''));
  } else {
    source = fixed
      ? `First clear of ${fixed.chapter}-${fixed.index} ${fixed.name}, Victory Chests, or ${price} tokens`
      : `Victory Chests or ${price} tokens`;
    if (tutorial) routes.push(`First clear of ${tutorial.chapter}-${tutorial.index} ${tutorial.name} (guaranteed)`);
    if (fixed) routes.push(`First clear of ${fixed.chapter}-${fixed.index} ${fixed.name}`);
    const region = w ? w.region : skin?.region ?? 1;
    routes.push(`Victory Chests from ${CHAPTERS[region - 1].region} onward`);
  }
  for (const [cid, r] of Object.entries(CONTRACT_REWARDS)) {
    if (r.kind === 'skin' && r.id === itemId) routes.push(`Chapter ${cid.split('.')[0].slice(1)} contract reward`);
  }
  if (price !== null) routes.push(`Token catalog: ${price} tokens`);

  const entry = catalog(save).find((e) => e.id === itemId);
  const purchasable = !!entry?.purchasable;
  const blocked = w?.fixedUnlock && !owned ? 'not_in_pool'
    : entry && !entry.purchasable && entry.reason !== 'insufficient_tokens' && entry.reason !== 'owned' ? entry.reason : undefined;
  let unlockText: string | undefined;
  if (w?.fixedUnlock && !owned) {
    unlockText = w.fixedUnlock.text.replace(/\.$/, '');
  } else if (blocked === 'not_in_pool' && w?.signatureBoss !== undefined) {
    const c = CHAPTERS[w.signatureBoss - 1];
    unlockText = `Unlocks after ${c.boss} (${c.id}-8)`;
  } else if (blocked === 'region_locked') unlockText = `Unlocks in ${CHAPTERS[(entry?.region ?? 1) - 1]?.region ?? 'a later region'}`;
  else if (blocked === 'hero_locked') unlockText = `Unlocks with ${getHero(skin?.hero ?? '')?.name ?? 'its hero'}`;
  let chestChance: number | null = null;
  if (!owned) {
    const odds = computeOdds(save, makeChest(save, 'pursuit_probe', currentChestChapter(save), 'probe'));
    const it = odds.items.find((x) => x.id === itemId);
    chestChance = it ? it.chance : null;
  }
  return {
    itemId, kind, name: itemName(itemId), rarity: itemRarity(itemId) ?? 'common', owned, chosen, source, routes,
    tokenPrice: price, tokensHave: save.tokens,
    tokensNeeded: price === null ? 0 : Math.max(0, price - save.tokens),
    tokenProgress: price && !blocked ? Math.min(1, save.tokens / price) : 0,
    purchasable, blocked, unlockText, chestChance,
  };
}

// ---------------- Mission reward preview (honest odds, F-12) ----------------

export interface RewardPreview {
  /** tutorial: guaranteed tutorial chest item; first_clear: guaranteed fixed reward (+ a chest); chest: Victory Chest only. */
  kind: 'tutorial' | 'first_clear' | 'chest';
  /** the guaranteed item, or the chest item to name with its real chance. */
  itemId: string;
  /** chance of itemId per Victory Chest at the current guarantee state; null for guaranteed items. */
  chance: number | null;
  /** rarity spread of the mission's Victory Chest right now. */
  rarity: Record<Rarity, number>;
}

/**
 * What a mission's reward panel may show without implying false odds: a guaranteed item only when it
 * is guaranteed; otherwise the chest's featured item (or its rarest eligible item) with its disclosed
 * chance, plus the rarity spread.
 */
export function missionRewardPreview(save: SaveState, missionId: string): RewardPreview {
  const m = getMission(missionId);
  const chapter = m?.chapter ?? 1;
  const odds = computeOdds(save, makeChest(save, 'preview_probe', chapter, missionId));
  const cleared = m ? isMissionCleared(save, m.id) : false;
  if (m?.tutorialChest && !cleared) return { kind: 'tutorial', itemId: m.tutorialChest, chance: null, rarity: odds.rarity };
  const fixed = m && !cleared ? m.firstClearReward?.find((r) => r.kind !== 'hero')?.id : undefined;
  if (fixed) return { kind: 'first_clear', itemId: fixed, chance: null, rarity: odds.rarity };
  const order: Rarity[] = ['legendary', 'epic', 'rare', 'common'];
  const featured = odds.items.find((i) => i.id === m?.featuredLoot && i.chance > 0)
    ?? odds.items.slice().sort((a, b) => order.indexOf(a.rarity) - order.indexOf(b.rarity))[0];
  return { kind: 'chest', itemId: featured?.id ?? m?.featuredLoot ?? 'gatekeeper', chance: featured?.chance ?? 0, rarity: odds.rarity };
}

// ---------------- Practice / Try Weapon ----------------

export interface PracticeSession {
  encounter: EncounterDef;
  /** loadout used inside practice (weapon need not be owned). */
  loadout: Loadout;
  maxHp: number;
  /** snapshot restored by endPractice. */
  restore: Pick<SaveState, 'loadout' | 'selectedMission' | 'activeEncounter'>;
}

/**
 * Start an isolated practice encounter. Does NOT mutate or return a modified save: the caller
 * runs combat against session.loadout and never feeds its result into completeMission.
 */
export function startPractice(save: SaveState, weaponId: WeaponId, hero: HeroId = save.loadout.hero): PracticeSession {
  const h = getHero(hero) ?? getHero('garrick')!;
  const skin = hero === save.loadout.hero ? save.loadout.skin : save.heroLoadouts[hero]?.skin ?? DEFAULT_SKIN[hero];
  return {
    encounter: PRACTICE_ENCOUNTER,
    loadout: { hero: h.id, weapon: weaponId, skin },
    maxHp: h.maxHp,
    restore: { loadout: { ...save.loadout }, selectedMission: save.selectedMission, activeEncounter: save.activeEncounter },
  };
}

/** Restore the pre-practice loadout, selection and campaign encounter (drops any practice encounter). */
export function endPractice(save: SaveState, session: PracticeSession): SaveState {
  return { ...save, ...session.restore, loadout: { ...session.restore.loadout } };
}

// ---------------- Pursuit tiers (master update: one shared pursuit panel) ----------------

/** Tier labels shown above each goal (same names on Home and in the journal). */
export type GoalTier = 'Next' | 'This chapter' | 'Collection';
export const GOAL_TIER_NAMES: Readonly<Record<keyof PursuitTiers, GoalTier>> = { short: 'Next', chapter: 'This chapter', long: 'Collection' };

export interface Goal {
  /** 'Next' | 'This chapter' | 'Collection' */
  tier: GoalTier;
  title: string;
  /** one line that states the task with its unit, e.g. 'Clear all three Boss Challenges (0/3 challenges).' */
  detail: string;
  /** [n, of] */
  progress: [number, number];
  /** what progress counts, e.g. 'challenges', 'stars', 'tokens', 'contracts', 'crests', 'items' */
  unit?: string;
  /** what finishing pays, e.g. 'Ironbound armor'; absent when the goal pays nothing itself */
  reward?: string;
  /** routes: 'journal' {tab: 'contracts'|'pursuit'|'crests'}, 'campaign' {chapter} or {challenge}, 'armory' {} */
  action?: { label: string; route: string; params: Record<string, unknown> };
}

export interface PursuitTiers {
  /** 'Next': claimable or next contract, else the selected pursuit */
  short: Goal;
  /** 'This chapter': the frontier Boss Challenge, else stars, else contracts */
  chapter: Goal;
  /** 'Collection': Ironbound, crests, then the whole collection */
  long: Goal;
}

const of = (n: number, total: number, unit: string) => `${n}/${total} ${unit}`;
const armorName = (skinId: string) => `${getSkin(skinId)?.name ?? skinId} armor`;

function pursuitGoal(save: SaveState): Goal {
  const p = pursuitInfo(save);
  const price = p.tokenPrice;
  const sold = price !== null && !p.blocked;
  const progress: [number, number] = p.owned ? [1, 1] : sold ? [Math.min(save.tokens, price!), price!] : [0, 1];
  const detail = p.owned ? `${p.name} is in your armory.`
    : sold ? `Save tokens for ${p.name} (${of(progress[0], price!, 'tokens')}).`
      : `${p.unlockText ?? p.source}.`.replace(/\.\.$/, '.');
  return {
    tier: 'Next',
    title: p.name,
    detail,
    progress,
    unit: sold && !p.owned ? 'tokens' : undefined,
    reward: p.owned ? undefined : p.name,
    action: { label: p.chosen ? 'View goal' : 'Choose a goal', route: 'journal', params: { tab: 'pursuit' } },
  };
}

/** Chapter of the latest boss the player has defeated (0 before the 1-8 boss). */
function latestBossChapter(save: SaveState): number {
  let ch = 0;
  for (let c = 1; c <= CHAPTERS.length; c++) if (isMissionCleared(save, bossMissionId(c))) ch = c;
  return ch;
}

/**
 * Three goals for the Home pursuit strip and journal, tiered 'Next' (claimable or next contract, else the
 * chosen pursuit), 'This chapter' (the Boss Challenge of the current contract or frontier chapter, else
 * chapter stars, else chapter contracts) and 'Collection' (Ironbound, crests, then the whole collection).
 * Pure; adds no currency and changes no odds.
 */
export function pursuitTiers(save: SaveState): PursuitTiers {
  // ---- short ('Next')
  let short: Goal;
  const nc = nextContract(save);
  if (nc && nc.status === 'complete') {
    short = { tier: 'Next', title: `Claim: ${nc.def.title}`, detail: `${nc.def.text} (${nc.target}/${nc.target} done)`, progress: [nc.target, nc.target], unit: 'done', reward: rewardLabel(save, nc.def.reward), action: { label: 'Claim', route: 'journal', params: { tab: 'contracts' } } };
  } else if (save.pursuit !== null && itemKind(save.pursuit) !== null) {
    short = pursuitGoal(save);
  } else if (nc) {
    const n = Math.min(nc.target, Math.max(nc.progress, nc.def.mode === 'single' ? nc.runBest : 0));
    short = { tier: 'Next', title: nc.def.title, detail: `${nc.def.text} (${n}/${nc.target} done)`, progress: [n, nc.target], unit: 'done', reward: rewardLabel(save, nc.def.reward), action: { label: 'View contracts', route: 'journal', params: { tab: 'contracts' } } };
  } else {
    short = pursuitGoal(save);
  }

  // ---- chapter ('This chapter')
  const ch = currentContractChapter(save);
  let chapter: Goal;
  // only the challenge of the current contract chapter or of the latest defeated boss, never an older one (M-03)
  const frontier = new Set([ch, latestBossChapter(save)]);
  const openChal = CHALLENGES.find((c) => frontier.has(c.chapter) && challengeUnlocked(save, c.id) && !challengeRecord(save, c.id).cleared);
  const stars = chapterStars(save, ch);
  if (openChal) {
    chapter = { tier: 'This chapter', title: `Boss Challenge: ${openChal.title}`, detail: `Win the ${openChal.boss} challenge (0/1 wins). ${openChal.lesson}`, progress: [0, 1], unit: 'wins', reward: challengeRewardText(openChal.firstClearReward), action: { label: 'View challenge', route: 'campaign', params: { challenge: openChal.id } } };
  } else if (stars < 24) {
    const reward = ch === 1 ? armorName(LANTERNGUARD_SKIN) : ch === 2 ? armorName(KINGSGUARD_SKIN) : undefined;
    chapter = { tier: 'This chapter', title: 'Earn stars', detail: `Earn every star in ${CHAPTERS[ch - 1].region} (${of(stars, 24, 'stars')}).`, progress: [stars, 24], unit: 'stars', reward, action: { label: 'Campaign', route: 'campaign', params: { chapter: ch } } };
  } else {
    const cs = contractsForChapter(save, ch);
    const done = cs.filter((c) => c.status === 'claimed').length;
    chapter = { tier: 'This chapter', title: 'Claim contracts', detail: `Finish and claim the chapter ${ch} contracts (${of(done, cs.length, 'contracts')}).`, progress: [done, cs.length], unit: 'contracts', action: { label: 'View contracts', route: 'journal', params: { tab: 'contracts' } } };
  }

  // ---- long ('Collection')
  let long: Goal;
  const crests = (save.crests ?? []).filter((c) => !!getCrest(c)).length;
  const cleared = CHALLENGES.filter((c) => challengeRecord(save, c.id).cleared).length;
  if (!save.ownedSkins.includes(IRONBOUND_SKIN)) {
    const n = CHALLENGES.length;
    const detail = challengeUnlocked(save, CHALLENGES[0].id)
      ? `Clear all three Boss Challenges (${of(cleared, n, 'challenges')}).`
      : `${challengeLockText(CHALLENGES[0].id).replace(' to unlock.', ' to open Boss Challenges')} (${of(cleared, n, 'challenges')}).`;
    long = { tier: 'Collection', title: 'Clear Boss Challenges', detail, progress: [cleared, n], unit: 'challenges', reward: armorName(IRONBOUND_SKIN), action: { label: 'Challenges', route: 'campaign', params: { challenge: CHALLENGES.find((c) => !challengeRecord(save, c.id).cleared)?.id ?? CHALLENGES[0].id } } };
  } else if (crests < CRESTS.length) {
    long = { tier: 'Collection', title: 'Earn Boss crests', detail: `Meet each Boss Challenge mastery goal (${of(crests, CRESTS.length, 'crests')}).`, progress: [crests, CRESTS.length], unit: 'crests', reward: 'Boss crests', action: { label: 'View crests', route: 'journal', params: { tab: 'crests' } } };
  } else {
    const total = WEAPONS.length + SKINS.length;
    const have = Math.min(total, save.ownedWeapons.filter((w) => !!getWeapon(w)).length + save.ownedSkins.filter((k) => !!getSkin(k)).length);
    long = { tier: 'Collection', title: 'Complete the armory', detail: `Own every weapon and armor set (${of(have, total, 'items')}).`, progress: [have, total], unit: 'items', action: { label: 'Armory', route: 'armory', params: {} } };
  }
  return { short, chapter, long };
}

// ---------------- Frostforge: chapter brief (campaign progression spine) ----------------

/** One reward on a chapter's track: star milestones and the boss's first-clear rewards. */
export interface BriefReward {
  kind: 'weapon' | 'skin' | 'hero' | 'tokens' | 'mode' | 'vault';
  id?: string;
  amount?: number;
  label: string;
  /** stars needed (star track), or undefined for boss rewards */
  stars?: number;
  got: boolean;
}

/** Everything the campaign shows about a chapter in one place: what it asks, what it pays, how far you are. */
export interface ChapterBrief {
  chapter: number;
  region: string;
  boss: string;
  goal: string;
  state: 'locked' | 'open' | 'cleared';
  /** how to open a locked chapter */
  lockText: string | null;
  recommendedLevel: number;
  stars: number;
  missionsCleared: number;
  /** the first unlocked, uncleared mission in this chapter (null when all are cleared or it is locked) */
  nextMissionId: string | null;
  starTrack: BriefReward[];
  /** paid on the boss's first clear */
  bossRewards: BriefReward[];
}

export function chapterBrief(save: SaveState, chapter: number): ChapterBrief {
  const meta = CHAPTERS[chapter - 1];
  const ms = chapterMissions(chapter);
  const bossId = bossMissionId(chapter);
  const cleared = isMissionCleared(save, bossId);
  const open = isMissionUnlocked(save, ms[0].id);
  const stars = chapterStars(save, chapter);
  const ent = new Set(save.entitlements ?? []);
  const prevBoss = chapter > 1 ? CHAPTERS[chapter - 2] : null;
  const starTrack: BriefReward[] = [
    { kind: 'tokens', amount: STAR_MILESTONE_TOKENS.half(chapter), label: `${STAR_MILESTONE_TOKENS.half(chapter)} tokens`, stars: 12, got: ent.has(starMilestoneId(chapter, 12)) },
  ];
  if (STAR_ARMOR_CHAPTERS.includes(chapter)) {
    const skin = chapter === 1 ? LANTERNGUARD_SKIN : KINGSGUARD_SKIN;
    starTrack.push({ kind: 'skin', id: skin, label: `${itemName(skin)} armor`, stars: 24, got: save.ownedSkins.includes(skin) });
  } else {
    starTrack.push({ kind: 'tokens', amount: STAR_MILESTONE_TOKENS.full(chapter), label: `${STAR_MILESTONE_TOKENS.full(chapter)} tokens`, stars: 24, got: ent.has(starMilestoneId(chapter, 24)) });
  }
  const bossRewards: BriefReward[] = [];
  const sig = getWeapon(meta.signatureWeapon);
  if (sig) bossRewards.push({ kind: 'weapon', id: sig.id, label: sig.name, got: cleared });
  if (meta.heroUnlock) bossRewards.push({ kind: 'hero', id: meta.heroUnlock, label: `${getHero(meta.heroUnlock)?.name ?? meta.heroUnlock} joins`, got: cleared });
  const bounty = CHAPTER_BOUNTY_TOKENS[chapter - 1] ?? 0;
  bossRewards.push({ kind: 'vault', label: 'Aurora Vault', got: cleared });
  if (bounty > 0) bossRewards.push({ kind: 'tokens', amount: bounty, label: `${bounty} tokens`, got: cleared });
  if (meta.modeUnlock) bossRewards.push({ kind: 'mode', label: meta.modeUnlock, got: cleared });
  const next = ms.find((m) => isMissionUnlocked(save, m.id) && !isMissionCleared(save, m.id));
  return {
    chapter, region: meta.region, boss: meta.boss, goal: meta.goal,
    state: cleared ? 'cleared' : open ? 'open' : 'locked',
    lockText: open ? null : prevBoss ? `Defeat ${prevBoss.boss} (${chapter - 1}-8) to open ${meta.region}.` : 'Locked',
    recommendedLevel: recommendedLevel(chapter),
    stars,
    missionsCleared: ms.filter((m) => isMissionCleared(save, m.id)).length,
    nextMissionId: next?.id ?? null,
    starTrack,
    bossRewards,
  };
}
