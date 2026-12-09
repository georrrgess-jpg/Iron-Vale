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
import type { EncounterDef, HeroId, Loadout, MissionDef, SaveState, SkinId, WeaponFamily, WeaponId } from './types';
import { DEFAULT_SKIN, getHero, getSkin, getWeapon, itemKind, tokenPrice } from './content/items';
import {
  CHAPTERS, MISSIONS, PRACTICE_ENCOUNTER, bossMissionId, chapterMissions, frontierMission, getMission, isMissionUnlocked, nextMission,
} from './content/campaign';
import { awardItem, makeChest, makeTutorialChest, masteryLevel, masteryMultiplier, MASTERY_THRESHOLDS } from './chest';

export const KINGSGUARD_SKIN = 'garrick_kingsguard';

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
  tutorialChest: boolean;
  fixedRewards: Array<{ kind: 'weapon' | 'skin' | 'hero'; id: string; duplicate: boolean; masteryGain: number; tokenGain: number }>;
  heroesUnlocked: HeroId[];
  trophies: string[];
  nextMission: string | null;
}

function emptySummary(over: Partial<CompletionSummary> = {}): CompletionSummary {
  return {
    ok: true, alreadyClaimed: false, firstClear: false, stars: [false, false, false], newStars: 0, chestId: null,
    tutorialChest: false, fixedRewards: [], heroesUnlocked: [], trophies: [], nextMission: null, ...over,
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
 * the chapter pool snapshot. Also stars, Kingsguard (all 24 ch2 stars), selection of next mission.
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

  // Chapter 2 mastery -> Kingsguard.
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

  // Clear active encounter, select the next preview.
  if (s.activeEncounter && s.activeEncounter.missionId === missionId) s = { ...s, activeEncounter: null };
  summary.nextMission = nextMission(missionId);
  s = { ...s, selectedMission: frontierMission(s) };
  return { save: s, summary };
}

/** Loss / abandon: no chest, no XP (see header). Idempotent per txId. */
export function failMission(save: SaveState, missionId: string, txId: string): SaveState {
  if (save.claimedTx.includes(txId)) return save;
  const s: SaveState = { ...save, claimedTx: [...save.claimedTx, txId] };
  return s.activeEncounter && s.activeEncounter.missionId === missionId ? { ...s, activeEncounter: null } : s;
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

export function setPursuit(save: SaveState, itemId: string | null): SaveState {
  if (itemId !== null && itemKind(itemId) === null) return save;
  return { ...save, pursuit: itemId };
}

export interface PursuitInfo {
  itemId: string;
  owned: boolean;
  /** player-facing source, e.g. 'Defeat Duchess of Briars (2-8)' or 'Victory Chests or 60 tokens'. */
  source: string;
  tokenPrice: number | null;
  tokensHave: number;
}

/** Default goal to show on the map: next uncleared boss's signature weapon. */
export function suggestedPursuit(save: SaveState): string {
  for (const c of CHAPTERS) if (!save.progress[bossMissionId(c.id)]?.cleared) return c.signatureWeapon;
  return 'dawnspike';
}

export function pursuitInfo(save: SaveState): PursuitInfo {
  const itemId = save.pursuit ?? suggestedPursuit(save);
  const kind = itemKind(itemId);
  const owned = kind === 'weapon' ? save.ownedWeapons.includes(itemId) : save.ownedSkins.includes(itemId);
  const price = tokenPrice(itemId);
  let source: string;
  const w = getWeapon(itemId);
  const skin = getSkin(itemId);
  if (w?.signatureBoss !== undefined) {
    const c = CHAPTERS[w.signatureBoss - 1];
    source = `Defeat ${c.boss} (${c.id}-8)`;
  } else if (skin && skin.source !== 'chest') {
    source = skin.unlockText;
  } else {
    const fixed = MISSIONS.find((m) => m.firstClearReward?.some((r) => r.id === itemId));
    source = fixed
      ? `First clear of ${fixed.chapter}-${fixed.index} ${fixed.name}, Victory Chests, or ${price} tokens`
      : `Victory Chests or ${price} tokens`;
  }
  return { itemId, owned, source, tokenPrice: price, tokensHave: save.tokens };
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
