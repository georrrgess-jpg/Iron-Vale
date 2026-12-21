/**
 * IRONVALE — player level ("Warden"): the public API the screens use. Curve, status and XP awarding live in xp.ts (re-exported here);
 * this file adds reward claiming (chests, skins), the "how to earn XP" guide and the missions-to-level estimate.
 *
 * Design in one paragraph: 60 levels, every level pays one reward (tokens most levels, a Victory Chest every 5, an Epic+ chest every 10,
 * band titles, frames, two skins, three QoL perks). XP comes from every activity (missions, stars, skill, contracts, trials, challenges,
 * mastery claims, the daily visit, chests, even defeats), with daily caps on replays and defeats so nothing is farmable. Levels give NO combat
 * power. Rewards are CLAIMED (a bit per level in `levelClaims`), never auto-granted, so an existing save that backfills to level N opens with
 * "welcome back, claim your rewards". See docs/LEVELING.md.
 */
import type { SaveState } from './types';
import { awardItem, grantVault, makeChest } from './chest';
import { getSkin } from './content/items';
import { currentChestChapter, type CompletionSummary } from './progression';
import type { MasteryAward } from './mastery';
import {
  LEVEL_MAX, LEVEL_SKIN_FALLBACK_TOKENS, XP_ACTIVITY, XP_BOSS, XP_CLEAR, XP_DEFEAT_PER_MISSION_DAY, XP_DEFEAT_SHARE, XP_FIRST_CLEAR, XP_FIRST_WIN,
  XP_FLAWLESS, XP_LINES, XP_PERFECT, XP_REPEAT_CLEAR, XP_REPEAT_FULL_PER_DAY, XP_REPEAT_TAIL, XP_STAR, LEVEL_REWARDS,
} from './balance';
import {
  levelClaimed, levelStatus, rewardForLevel, withLevelClaimed, type LevelReward, type LevelStatus, type XpSummary,
} from './xp';

export * from './xp';
export { LEVEL_MAX, LEVEL_REWARDS };

// ---------------------------------------------------------------- claiming

/**
 * Claim one level's reward. Idempotent: null when the level is not reached yet, has no reward, or is already claimed.
 * A reward that cannot be paid as named (a skin already owned) is converted to its token fallback and returned as such.
 */
export function claimLevelReward(save: SaveState, level: number): { save: SaveState; reward: LevelReward } | null {
  const lv = Math.floor(level);
  const def = rewardForLevel(lv);
  if (!def || lv > levelStatus(save).level || levelClaimed(save as never, lv)) return null;
  let s = withLevelClaimed(save, lv);
  let reward: LevelReward = def;
  switch (def.kind) {
    case 'tokens': s = { ...s, tokens: s.tokens + (def.amount ?? 0) }; break;
    case 'chest':
    case 'epicChest': {
      let id = `chest_level_${lv}`;
      for (let n = 2; s.chests.some((c) => c.id === id); n++) id = `chest_level_${lv}_${n}`;
      const entry = makeChest(s, id, Math.max(1, currentChestChapter(s)), 'level');
      s = { ...s, chests: [...s.chests, def.kind === 'epicChest' ? { ...entry, epicPlus: true } : entry] };
      if (def.vault) s = grantVault(s, `level_vault_${lv}`, Math.max(1, currentChestChapter(s)), 'level');
      break;
    }
    case 'skin': {
      const skin = getSkin(def.id ?? '');
      if (skin && s.unlockedHeroes.includes(skin.hero as never) && !s.ownedSkins.includes(skin.id)) s = awardItem(s, skin.id).save;
      else {
        const t = LEVEL_SKIN_FALLBACK_TOKENS[def.id ?? ''] ?? 30;
        s = { ...s, tokens: s.tokens + t };
        reward = { ...def, kind: 'tokens', amount: t, id: undefined, label: `${t} tokens (${skin?.name ?? 'armor'} is already yours)` };
      }
      break;
    }
    default: break; // frame, title, perk, crest: unlocked by the claim bit itself
  }
  return { save: s, reward };
}

/** Claim every ready level reward, lowest level first. */
export function claimAllLevelRewards(save: SaveState): { save: SaveState; rewards: LevelReward[] } {
  let s = save;
  const rewards: LevelReward[] = [];
  for (const l of levelStatus(save).claimable) {
    const r = claimLevelReward(s, l);
    if (r) { s = r.save; rewards.push(r.reward); }
  }
  return { save: s, rewards };
}

// ---------------------------------------------------------------- one tally for the victory screen (player bar + mastery rank-up)

export interface VictoryTally {
  /** the player-level award (rows, before/after bars, levels gained) */
  player: XpSummary | null;
  /** weapon + hero mastery of the same win */
  mastery: MasteryAward | null;
  weaponRankUp: boolean;
  heroRankUp: boolean;
  /** levels gained, and each one's reward (to show next to the bar) */
  levelUps: Array<{ level: number; reward: LevelReward | null }>;
  /** 'N XP to Level 7' style line for the next goal, or '' at the top */
  toNext: string;
}
export function victoryTally(summary: Pick<CompletionSummary, 'xp' | 'mastery'>): VictoryTally {
  const player = summary.xp ?? null;
  const m = summary.mastery ?? null;
  return {
    player, mastery: m,
    weaponRankUp: !!m && m.rankAfter > m.rankBefore,
    heroRankUp: !!m && m.heroRankAfter > m.heroRankBefore,
    levelUps: (player?.levelsGained ?? []).map((level) => ({ level, reward: rewardForLevel(level) })),
    toNext: player ? xpToNextLine(player.after) : '',
  };
}
/** 'N XP to Level 7'. */
export const xpToNextLine = (st: LevelStatus): string => (st.maxed ? '' : `${st.xpToNext} XP to Level ${st.level + 1}`);

// ---------------------------------------------------------------- guide + estimate

export interface XpGuideRow { label: string; text: string; amount: string; min: number; max: number }
const lin = (d: { base: number; perChapter: number }, c: number) => d.base + d.perChapter * c;
const range = (d: { base: number; perChapter: number }): [number, number] => [lin(d, 1), lin(d, 10)];
const rng = (min: number, max: number): string => (min === max ? `${min} XP` : `${min} to ${max} XP`);

/** Single source of truth for the 'How to earn XP' card (numbers come from balance.ts). */
export function xpGuide(): XpGuideRow[] {
  const row = (label: string, text: string, [min, max]: [number, number]): XpGuideRow => ({ label, text, amount: rng(min, max), min, max });
  const one = (n: number): [number, number] => [n, n];
  return [
    row('Clear a mission', 'Every win pays XP, more in later chapters.', range(XP_CLEAR)),
    row('First clear', 'The first time you beat a mission.', range(XP_FIRST_CLEAR)),
    row('Stars', 'Each star the first time you earn it.', range(XP_STAR)),
    row('Boss kill', 'Defeat a chapter boss for the first time.', range(XP_BOSS)),
    row('Perfect strikes and guards', `${XP_PERFECT.per} XP each, up to ${XP_PERFECT.cap} XP per mission for strikes and ${XP_PERFECT.cap} for guards.`, one(XP_PERFECT.cap * 2)),
    row('Big clears', 'Clear 2 lines with one piece, or 3.', [XP_LINES.two, XP_LINES.three]),
    row('No damage', 'Win without taking a hit.', [XP_FLAWLESS.base + 1, XP_FLAWLESS.base + 10]),
    row('First win today', 'The first win each day doubles your XP, up to a cap.', range(XP_FIRST_WIN)),
    row('Daily visit', 'Claim your daily reward. Streaks add more.', [XP_ACTIVITY.login, XP_ACTIVITY.login + XP_ACTIVITY.streakStep * XP_ACTIVITY.streakMax]),
    row('Contracts', 'Finish and claim a chapter contract.', range(XP_ACTIVITY.contract)),
    row('Boss Challenges', 'First clear, and again for the mastery goal.', [lin(XP_ACTIVITY.challengeFirst, 1), lin(XP_ACTIVITY.challengeFirst, 10) + XP_ACTIVITY.challengeMastery]),
    row('Trials', 'Pass a weapon trial.', one(XP_ACTIVITY.trial)),
    row('Mastery ranks', 'Claim a weapon or hero rank reward.', [XP_ACTIVITY.heroRank.base + XP_ACTIVITY.heroRank.perRank * 2, XP_ACTIVITY.masteryRank.base + XP_ACTIVITY.masteryRank.perRank * 10]),
    row('Open a chest', 'Every Victory Chest you open.', one(XP_ACTIVITY.chest)),
    row('Hard fights', `Even a defeat pays about ${Math.round(XP_DEFEAT_SHARE * 100)}% of a clear, for the first ${XP_DEFEAT_PER_MISSION_DAY} tries of a mission each day.`, [Math.round((lin(XP_CLEAR, 1) + lin(XP_FIRST_CLEAR, 1)) * XP_DEFEAT_SHARE), Math.round((lin(XP_CLEAR, 10) + lin(XP_FIRST_CLEAR, 10)) * XP_DEFEAT_SHARE)]),
    row('Replays', `The first ${XP_REPEAT_FULL_PER_DAY} replays each day pay in full, then ${XP_REPEAT_TAIL} XP each. Later chapters pay more.`, range(XP_REPEAT_CLEAR)),
  ];
}

/** What a typical win is worth in a chapter: clear (+ first clear), two stars, modest skill rows, no daily bonus. */
export function typicalMissionXp(chapter: number, firstClear: boolean): number {
  const c = Math.max(1, Math.min(10, chapter));
  const skill = 6 + 6 + XP_LINES.two;
  return firstClear
    ? lin(XP_CLEAR, c) + lin(XP_FIRST_CLEAR, c) + 2 * lin(XP_STAR, c) + skill
    : lin(XP_REPEAT_CLEAR, c) + skill;
}

/**
 * Missions to the next level / next reward / next big reward at the typical XP of the player's current chapter (first clears while the
 * frontier is open, replays otherwise). Whole missions, at least 1; 0 at the top. Display aid only.
 */
export function estimateMissionsToLevel(save: SaveState, frontierOpen = true): { perMission: number; toNext: number; toNextReward: number; toNextBig: number } {
  const st = levelStatus(save);
  const per = typicalMissionXp(currentChestChapter(save), frontierOpen);
  const missions = (xp: number) => (st.maxed || xp <= 0 ? 0 : Math.max(1, Math.ceil(xp / per)));
  return { perMission: per, toNext: missions(st.xpToNext), toNextReward: missions(st.xpToNextReward), toNextBig: missions(st.xpToNextBig) };
}
