/**
 * IRONVALE — the single source of truth for tunable balance numbers.
 *
 * Every module that needs one of these values imports it from here (chest.ts and content/items.ts
 * re-export the historic names, so existing imports keep working). Change numbers here only, then
 * re-run `npx tsx scripts/sim_economy.ts` and `npx tsx scripts/sim_combat.ts` and record the result
 * in docs/balance_report.md.
 *
 * This file must not import game content (no cycles): it is plain data.
 */
import type { Rarity } from './types';

// ---------------------------------------------------------------- Victory Chests

/** Normal rarity weights (percent, total 100). Frostforge: Legendary is genuinely rare, Mythic a sliver. */
export const NORMAL_WEIGHTS: Readonly<Record<Rarity, number>> = { common: 58, rare: 30.3, epic: 9.2, legendary: 2.3, mythic: 0.2 };
/** Weights for the guaranteed tenth opening. */
export const PITY_WEIGHTS: Readonly<Record<Rarity, number>> = { common: 0, rare: 0, epic: 87, legendary: 12.5, mythic: 0.5 };
/** Aurora Vault (premium milestone chest): never Common, and the only real Mythic source. */
export const VAULT_WEIGHTS: Readonly<Record<Rarity, number>> = { common: 0, rare: 46, epic: 40, legendary: 11, mythic: 3 };
/** Aurora Vault mythic guarantee: the 8th vault opened without a Mythic is a Mythic. 14 vaults exist, so it always triggers for a completionist. */
export const MYTHIC_PITY_LIMIT = 8;
/** Openings per guarantee cycle: the 10th opening after nine low-tier results is Epic+. */
export const PITY_LIMIT = 10;

// ---------------------------------------------------------------- Mastery and tokens

/** Mastery points a duplicate weapon grants, by rarity. */
export const MASTERY_POINTS: Readonly<Record<Rarity, number>> = { common: 1, rare: 2, epic: 4, legendary: 8, mythic: 15 };
/** Cumulative mastery points for levels 1, 2 and 3. */
export const MASTERY_THRESHOLDS = [5, 15, 30] as const;
/** Attack multiplier at mastery level 0..3. */
export const MASTERY_MULTIPLIERS = [1, 1.03, 1.06, 1.1] as const;
export const MASTERY_MAX = 30;
/** Tokens per mastery point on every duplicate, and per point once the weapon is mastered. */
export const DUPLICATE_TOKEN_RATE = 1;
export const MASTERED_TOKEN_RATE = 2;

// ---------------------------------------------------------------- Token catalog

/** Fixed catalog prices for weapons, by rarity. */
export const WEAPON_TOKEN_PRICE: Readonly<Record<Rarity, number>> = { common: 20, rare: 30, epic: 60, legendary: 120, mythic: 450 };
/** Fixed catalog prices for chest skins, by skin id. Milestone and default skins are not sold. */
export const SKIN_TOKEN_PRICE: Readonly<Record<string, number>> = {
  garrick_wayfarer: 30,
  garrick_duskguard: 60,
  bast_bronzeshell: 30,
  kite_stormfeather: 60,
  vela_moonwing: 30,
  brann_ironbristle: 60,
  nyx_ashen_exile: 30,
};

// ---------------------------------------------------------------- Fixed milestones

/**
 * Tokens granted once on the first clear of each chapter boss ("chapter bounty", index = chapter - 1).
 * Introduced in save v4; accounts that already cleared a boss receive the missing bounty once on migration.
 */
export const CHAPTER_BOUNTY_TOKENS: readonly number[] = [20, 20, 25, 25, 30, 30, 35, 35, 40, 40, 45];

/**
 * Frostforge: chapter star milestones. Every chapter pays tokens at 12 stars (half) and, where no armor is earned there,
 * at 24 stars (all). Granted once as v4-style entitlements (progression.ts MILESTONES), so saves that already hold the
 * stars receive them on load. About 340 tokens for a 100% campaign: a reason to replay for stars, not a second economy.
 */
export const STAR_MILESTONE_TOKENS = {
  half: (chapter: number): number => 5 + chapter,
  full: (chapter: number): number => 10 + 2 * chapter,
} as const;
/** Chapters whose 24-star reward is an armor set instead of tokens (Sunsworn, Paladin). */
export const STAR_ARMOR_CHAPTERS: readonly number[] = [1, 2];

/**
 * Recommended player level when starting chapter 1..11 (advisory; shown on the campaign brief and mission preview).
 * Read off scripts/sim_level.ts: the level a player who clears each mission once (two stars, modest skill) holds at the
 * chapter's first mission, rounded down a little so the number is a fair floor rather than a wall.
 */
export const RECOMMENDED_LEVEL: readonly number[] = [1, 9, 15, 20, 25, 29, 33, 36, 39, 42, 45];

// ---------------------------------------------------------------- Chapter contracts

export type ContractReward =
  | { kind: 'tokens'; amount: number }
  /** one normal Victory Chest of the contract's chapter pool (disclosed odds, counts toward the guarantee) */
  | { kind: 'chest' }
  /** a fixed cosmetic; when it is already owned, `fallbackTokens` are granted instead */
  | { kind: 'skin'; id: string; fallbackTokens: number };

/** One-time reward per contract id (see contracts.ts for the task definitions). */
export const CONTRACT_REWARDS: Readonly<Record<string, ContractReward>> = {
  'c1.twin_win': { kind: 'chest' },
  'c1.good_guards3': { kind: 'tokens', amount: 15 },
  'c1.armor_break': { kind: 'skin', id: 'garrick_wayfarer', fallbackTokens: 30 },
  'c2.perfect_strikes': { kind: 'chest' },
  'c2.multi_clear': { kind: 'tokens', amount: 20 },
  'c2.hammer_win': { kind: 'skin', id: 'bast_bronzeshell', fallbackTokens: 30 },
  'c3.perfect_guards': { kind: 'chest' },
  'c3.good_guards5': { kind: 'tokens', amount: 25 },
  'c3.spear_win': { kind: 'chest' },
  'c4.ability': { kind: 'chest' },
  'c4.three_line': { kind: 'tokens', amount: 25 },
  'c4.armor_run': { kind: 'chest' },
  'c5.multi_clears': { kind: 'chest' },
  'c5.perfect_strikes3': { kind: 'tokens', amount: 30 },
  'c5.hammer_win': { kind: 'skin', id: 'vela_moonwing', fallbackTokens: 30 },
  'c6.good_guards': { kind: 'chest' },
  'c6.perfect_guards2': { kind: 'tokens', amount: 30 },
  'c6.greatsword_win': { kind: 'chest' },
  'c7.ability_run': { kind: 'tokens', amount: 30 },
  'c7.armor_break': { kind: 'chest' },
  'c7.twin_win': { kind: 'skin', id: 'brann_ironbristle', fallbackTokens: 60 },
  'c8.perfect_guards': { kind: 'chest' },
  'c8.good_guards6': { kind: 'tokens', amount: 35 },
  'c8.boss_hammer': { kind: 'chest' },
  'c9.multi_run': { kind: 'tokens', amount: 35 },
  'c9.perfect_strikes': { kind: 'chest' },
  'c9.spear_win': { kind: 'skin', id: 'nyx_ashen_exile', fallbackTokens: 30 },
  'c10.boss_wins': { kind: 'chest' },
  'c10.perfect_guards4': { kind: 'tokens', amount: 40 },
  'c10.twin_win': { kind: 'chest' },
  'c11.barrier_break': { kind: 'chest' },
  'c11.perfect_guards5': { kind: 'tokens', amount: 45 },
  'c11.bow_win': { kind: 'chest' },
};

/** Seen-event bookkeeping: claimed (closed) missions older than this many newest are pruned. */
export const SEEN_TX_KEEP = 4;

// ---------------------------------------------------------------- Weapon mastery trials

/** One-time trial reward: mastery points for the trial weapon (overflow past the cap converts to tokens) plus tokens. */
export interface TrialReward { mastery: number; tokens: number }
export const TRIAL_REWARDS: Readonly<Record<string, TrialReward>> = {
  greatsword_double: { mastery: 5, tokens: 10 },
  twin_chain: { mastery: 5, tokens: 10 },
  hammer_release: { mastery: 5, tokens: 10 },
  bell_toll: { mastery: 5, tokens: 15 },
  spear_cross: { mastery: 5, tokens: 15 },
  bow_open: { mastery: 5, tokens: 15 },
  dawn_perfect: { mastery: 5, tokens: 20 },
};

// ---------------------------------------------------------------- Enemy scaling

/** Per-chapter growth applied to authored chapter-1 baselines (HP and intent damage). */
export const ENEMY_HP_PER_CHAPTER = 0.02;
export const ENEMY_DAMAGE_PER_CHAPTER = 0.03;
/** Challenge-mission ("Veteran") copies. */
export const ELITE_HP_FACTOR = 1.1;
export const ELITE_DAMAGE_FACTOR = 1.08;
/** Applied to every chapter boss's authored HP and intent damage (tuned with scripts/sim_combat.ts). */
export const BOSS_HP_FACTOR = 0.87;
export const BOSS_DAMAGE_FACTOR = 1;
/** Extra per-chapter boss damage multiplier (1 when absent). Raised with the board specials update (gems, combos, board clears and mechanic moves made bosses ~25 points easier).
 * Chapter 10: shorter, harder-hitting final boss (HP x0.85, damage x1.13) so planning shows (planned ~80-85% vs casual ~65-75%).
 * Chapters 1-2 raised again with the rarity step (Wolffangs 11 / Bellbreaker 11 Attack, docs/balance_report.md "Part I"). */
export const BOSS_DAMAGE_BY_CHAPTER: Readonly<Record<number, number>> = { 1: 1.7, 2: 1.62, 3: 1.76, 4: 1.6, 5: 1.53, 6: 1.45, 7: 1.38, 8: 1.37, 9: 1.35, 10: 1.5, 11: 1.64 };
/** Extra per-chapter boss HP multiplier on top of BOSS_HP_FACTOR (shield and twin-weapon chapters). */
export const BOSS_HP_BY_CHAPTER: Readonly<Record<number, number>> = { 1: 1.12, 2: 1.25, 3: 1.18, 4: 1.05, 5: 1.05, 6: 1.2, 7: 1.08, 8: 1.2, 9: 1.35, 10: 1.05, 11: 1.0 };
/**
 * Per-chapter multiplier on every regular (and Veteran) enemy intent's damage, on top of ENEMY_DAMAGE_PER_CHAPTER.
 * Found with `scripts/sim_combat.ts --fights`: two chained fights with no heal cost too much HP from chapter 6 on.
 */
export const CHAPTER_DAMAGE_TUNE: Readonly<Record<number, number>> = { 2: 1.1, 3: 1.15, 4: 1.2, 5: 1.25, 6: 1.25, 7: 1.08, 8: 1.15, 9: 1.1, 10: 0.88, 11: 1.05 };
/** Per-chapter HP factor for regular foes: keeps their fights at 4 to 6 turns where the weapon pool is slower. */
export const CHAPTER_HP_TUNE: Readonly<Record<number, number>> = { 5: 0.92, 10: 0.88 };
/**
 * Weapon Attack by id (Frostforge rarity pass, critic D3). The authored values in content/items.ts match; this table wins.
 *
 * Rarity maps to power. Attack is read per family, because two families carry a perk worth about one extra Attack unit on
 * nearly every tray (bow open field, hammer charge): their Attack sits lower for the same damage. `FAMILY_POWER` is that
 * ratio, measured with `scripts/sim_combat.ts --families` (damage per turn per Attack point against greatsword, chapter 6
 * regulars, planned bot). Power = Attack x family factor, and the bands do not overlap:
 *   common 9.5-10 | rare 10.6-11.1 | epic 11.7-12.6 | legendary 12.7-14.2 | mythic 15-15.8
 * Inside a family Attack never falls as rarity rises, and every Legendary and Mythic out-hits the Gatekeeper starter
 * (power 10) by 26-58%. Mythic is the top band, a modest step (6-11%) over the best Legendary.
 * Fixed-unlock sidegrades (Warden's Edge, Keystone Maul, Rampart) swap the family perk for their own and sit outside the bands.
 */
export const WEAPON_ATTACK: Readonly<Record<string, number>> = {
  // common
  gatekeeper: 10, harbor_hooks: 9, courtly_pair: 9, wisplight: 6,
  // rare
  twin_fangs: 10, gloomhooks: 10, slagfangs: 10, frostbrand: 11, tamers_pike: 10, cindermaul: 7, briarbow: 7, glasswing: 7, stormstring: 7,
  // epic
  riftbreaker: 12, bellbreaker: 12, mirrorbrand: 12, rosethorn_pike: 11, lantern_lance: 11, galeglaive: 11, crownmaw_fangs: 11, queens_kiss: 11,
  anchorfall: 8, kingsforge: 8, thunderpeal: 8, emberwing: 8,
  // legendary
  crownfall: 13, dawnspike: 12, hoarfrost_fangs: 12, skylark: 9, rimeforge: 9,
  // mythic
  auroracleave: 15, starfall: 10,
  // fixed-unlock sidegrades (master update, docs/balance_report.md)
  wardens_edge: 9, keystone_maul: 7, bastion_lance: 11,
};
/** Damage per Attack point of each weapon family relative to the greatsword (see WEAPON_ATTACK). */
export const FAMILY_POWER: Readonly<Record<string, number>> = { greatsword: 1, twin: 1.1, spear: 1.06, hammer: 1.55, bow: 1.58 };

// ---------------------------------------------------------------- Master update: sidegrade weapons

/** Rampart: armor-break points added once per tray when a natural clear touches row 0/7 or col 0/7. */
export const LANCE_EDGE_BREAK = 2;
/** Keystone Maul: bonus guard (above the natural cap) once per tray when one placement clears exactly 2 lines. */
export const MAUL_BONUS_GUARD = 3;
/**
 * Oathblade (lead decision, Dec 9): a Perfect guard against an enemy response banks WARDEN_PERFECT_UNITS
 * Attack, or WARDEN_BANK_MAX when that turn's natural guard (clears only) was at least WARDEN_STRONG_GUARD.
 */
export const WARDEN_PERFECT_UNITS = 1;
export const WARDEN_BANK_MAX = 2;
export const WARDEN_STRONG_GUARD = 6;

// ---------------------------------------------------------------- Master update: Boss Challenges

/** Boss Challenge enemy tuning: HP, armor and a multiplier on the authored intent damage. */
export interface ChallengeTuning { hp: number; armor: number; damage: number }
export const CHALLENGE_TUNING: Readonly<Record<string, ChallengeTuning>> = {
  chal_bell: { hp: 370, armor: 8, damage: 1.5 },
  chal_briar: { hp: 420, armor: 0, damage: 1.6 },
  chal_anchor: { hp: 335, armor: 0, damage: 1.42 },
};
/** Cross-clear bonus (Attack) in the Duchess challenge. */
export const CHALLENGE_CROSS_UNITS = 2;
/** One-time token part of each challenge's first-clear reward (the chest or weapon is set in challenges.ts). */
export const CHALLENGE_FIRST_CLEAR_TOKENS: Readonly<Record<string, number>> = { chal_bell: 15, chal_briar: 20, chal_anchor: 25 };

// ---------------------------------------------------------------- Retention: daily streak, free chest, records

/** One reward slot of the 7-day daily streak, the free chest or a record milestone. */
export interface DailyRewardDef {
  kind: 'tokens' | 'chest' | 'mastery' | 'shield';
  amount: number;
  label: string;
}

/**
 * Daily streak, day 1..7 (day 7 = Victory Chest, then the cycle starts over). Tokens escalate; the
 * Streak Shield on day 4 protects one missed day. About 50 tokens plus a chest and 5 mastery per full week:
 * a few percent of the campaign's token income per week (sim_economy: ~430 tokens over 80 first clears),
 * so the loop pays for coming back without replacing the campaign.
 */
export const DAILY_REWARDS: readonly DailyRewardDef[] = [
  { kind: 'tokens', amount: 5, label: '5 tokens' },
  { kind: 'tokens', amount: 8, label: '8 tokens' },
  { kind: 'mastery', amount: 2, label: 'Mastery +2' },
  { kind: 'shield', amount: 1, label: 'Streak Shield' },
  { kind: 'tokens', amount: 15, label: '15 tokens' },
  { kind: 'mastery', amount: 3, label: 'Mastery +3' },
  { kind: 'chest', amount: 1, label: 'Victory Chest' },
];
/** Tokens paid instead of a Streak Shield the player already holds (max one stored). */
export const SHIELD_SPARE_TOKENS = 10;
/** Free chest cadence: one every 8 hours of real time (at most 3 a day, 21 a week), never more than one stored. */
export const FREE_CHEST_INTERVAL_MS = 8 * 60 * 60 * 1000;

export interface RecordMilestoneDef {
  id: string;
  track: 'perfects' | 'wins' | 'streak';
  target: number;
  tokens: number;
  label: string;
}
/** Lifetime record milestones (Perfect strikes, fights won, best clear streak). One-time token rewards. */
export const RECORD_MILESTONES: readonly RecordMilestoneDef[] = [
  { id: 'wins_10', track: 'wins', target: 10, tokens: 10, label: 'Win 10 fights' },
  { id: 'perfects_25', track: 'perfects', target: 25, tokens: 10, label: 'Land 25 Perfect strikes' },
  { id: 'streak_5', track: 'streak', target: 5, tokens: 10, label: 'Clear a line 5 trays in a row' },
  { id: 'wins_50', track: 'wins', target: 50, tokens: 25, label: 'Win 50 fights' },
  { id: 'perfects_100', track: 'perfects', target: 100, tokens: 20, label: 'Land 100 Perfect strikes' },
  { id: 'streak_10', track: 'streak', target: 10, tokens: 20, label: 'Clear a line 10 trays in a row' },
  { id: 'wins_100', track: 'wins', target: 100, tokens: 50, label: 'Win 100 fights' },
  { id: 'perfects_250', track: 'perfects', target: 250, tokens: 40, label: 'Land 250 Perfect strikes' },
];

// ---------------------------------------------------------------- Mastery ranks (weapon) and Hero Mastery

/**
 * Weapon Mastery ladder: cumulative mastery points (XP) to reach rank 1..10. Ranks 2/3/4 sit exactly on the
 * legacy thresholds 5/15/30, so old M1/M2/M3 saves map to ranks 2/3/4 with no loss.
 */
export const MASTERY_RANK_XP: readonly number[] = [0, 5, 15, 30, 50, 80, 120, 170, 230, 300];
export const MASTERY_RANK_NAMES: readonly string[] = ['Novice', 'Initiate', 'Adept', 'Veteran', 'Expert', 'Master', 'Champion', 'Grandmaster', 'Paragon', 'Legend'];
export const MASTERY_MAX_RANK = 10;
/** Total XP a weapon can hold (rank 10 threshold); gains past it are dropped. */
export const MASTERY_XP_CAP = 300;
/** XP bonus lines paid on a campaign win (the base Victory +1 / Boss +2 stays WIN_MASTERY*). */
export const MASTERY_BONUS = { perfectStrikes: { need: 2, xp: 1 }, perfectGuards: { need: 2, xp: 1 }, multiLine: { need: 2, xp: 1 }, tripleLine: { need: 3, xp: 2 }, firstOfDay: 2 } as const;

/**
 * Cosmetic weapon aura by rank (tint classes in mastery.css). One ladder with the league: Iron (ranks 1-2, no aura) → Bronze → Steel →
 * Ember → Aurora (rank 10). Derived from rank only, never stored, so renaming the ids is save-compatible.
 */
export type MasteryTrim = 'bronze' | 'steel' | 'ember' | 'aurora';
/** Permanent perks (small, opening-turn only, see docs/balance_report.md). */
export interface MasteryRewardDef {
  tokens?: number;
  /** a Victory Chest of the player's current chapter pool; 'epic' = guaranteed Epic or better (pity untouched) */
  chest?: 'normal' | 'epic';
  trim?: MasteryTrim;
  perk?: 'opening_guard' | 'opening_edge';
  /** the rank unlocks the weapon title "<Weapon> <Rank>" */
  title?: boolean;
}
/** Reward per rank 2..10 (index = rank - 2). Tokens and chests are claimed; trim, perk and title apply at the rank. */
export const MASTERY_REWARDS: readonly MasteryRewardDef[] = [
  { tokens: 10 },
  { tokens: 15, trim: 'bronze' },
  { tokens: 20 },
  { chest: 'normal', trim: 'steel' },
  { tokens: 25, perk: 'opening_guard', title: true },
  { tokens: 30, trim: 'ember' },
  { chest: 'epic', perk: 'opening_edge' },
  { tokens: 40, title: true },
  { tokens: 60, chest: 'epic', trim: 'aurora', title: true },
];
/** Opening perks: +guard on the first turn of each fight, +Attack banked on the first turn. */
export const MASTERY_OPENING_GUARD = 1;
export const MASTERY_OPENING_UNITS = 1;

/** Hero Mastery: fights won with a hero -> rank 1..5. */
export const HERO_RANK_WINS: readonly number[] = [0, 4, 12, 28, 55];
export const HERO_RANK_NAMES: readonly string[] = ['Recruit', 'Sentry', 'Captain', 'Marshal', 'Warlord'];
/** Reward per hero rank 2..5 (index = rank - 2). */
export const HERO_REWARDS: readonly MasteryRewardDef[] = [
  { tokens: 10 },
  { tokens: 15 },
  { tokens: 25 },
  { tokens: 30, chest: 'normal' },
];

// ---------------------------------------------------------------- Player level (Warden)

/** Highest player level. Levels run 1..LEVEL_MAX; level 1 is the start, every level 2..LEVEL_MAX has one reward. */
export const LEVEL_MAX = 60;
/**
 * XP cost of going from level n to n + 1: round5(70 + 8n + 0.1n^2). ~80 at level 1, ~270 at 20, ~550 at 40, ~890 at 59; level 60 at
 * ~25,300 XP (was 30,920 with 0.18n^2, critic P1-13). scripts/sim_level.ts: level 60 after ~125 / ~145 / ~185 won missions at 3 / 6 / 10
 * missions a day (replays included; defeats and Belfry runs not counted).
 */
export const LEVEL_COST_BASE = 70;
export const LEVEL_COST_LINEAR = 8;
export const LEVEL_COST_QUAD = 0.1;
const levelCost = (n: number): number => Math.round((LEVEL_COST_BASE + LEVEL_COST_LINEAR * n + LEVEL_COST_QUAD * n * n) / 5) * 5;
/** Cumulative XP to reach level 1..LEVEL_MAX (index = level - 1). */
export const LEVEL_XP: readonly number[] = (() => {
  const out = [0];
  for (let n = 1; n < LEVEL_MAX; n++) out.push(out[n - 1] + levelCost(n));
  return out;
})();
/** XP held is capped at the last level's floor (a full bar at the top; later XP is dropped). */
export const LEVEL_XP_CAP = LEVEL_XP[LEVEL_MAX - 1];

/** Rank bands (single concrete words, region materials): title is "<band> Warden". Level ranges: 1-10, 11-20 ... 51-60. */
export const LEVEL_BANDS: readonly string[] = ['Ash', 'Salt', 'Slag', 'Glass', 'Storm', 'Crown'];
export const LEVEL_BAND_SIZE = 10;
export const LEVEL_TITLE_SUFFIX = 'Warden';

/** Profile frames (cosmetic, data only): id, name, and the level whose reward unlocks it. */
export interface LevelFrameDef { id: string; name: string }
export const LEVEL_FRAMES: readonly LevelFrameDef[] = [
  { id: 'frame_rivet', name: 'Rivet' }, { id: 'frame_copper', name: 'Copper' }, { id: 'frame_brass', name: 'Brass' },
  { id: 'frame_ember', name: 'Ember' }, { id: 'frame_gilt', name: 'Gilt' }, { id: 'frame_pearl', name: 'Pearl' },
  { id: 'frame_glass', name: 'Glass' }, { id: 'frame_bellmetal', name: 'Bellmetal' }, { id: 'frame_onyx', name: 'Onyx' },
  { id: 'frame_regalia', name: 'Regalia' },
];
/** Quality-of-life perks (no combat power). `quick_chest_*` shorten the free-chest timer, `hearth` raises the first-win-of-the-day XP cap. */
export interface LevelPerkDef { id: string; name: string; text: string }
export const LEVEL_PERKS: readonly LevelPerkDef[] = [
  { id: 'hourglass_1', name: 'Hourglass', text: 'Your free chest is ready every 7 hours.' },
  { id: 'hearth', name: 'Hearth', text: 'The first win of each day pays a bigger XP bonus.' },
  { id: 'hourglass_2', name: 'Long Hourglass', text: 'Your free chest is ready every 6 hours.' },
];
/** Free-chest interval with each hourglass perk (replaces FREE_CHEST_INTERVAL_MS). */
export const HOURGLASS_INTERVAL_MS: Readonly<Record<string, number>> = { hourglass_1: 7 * 3_600_000, hourglass_2: 6 * 3_600_000 };
/** Hearth: the first-win-of-the-day bonus cap is multiplied by this. */
export const HEARTH_CAP_FACTOR = 1.5;

export type LevelRewardKind = 'tokens' | 'chest' | 'epicChest' | 'skin' | 'crest' | 'title' | 'frame' | 'perk';
/** One reward per level; `id` names the frame, title (band), perk or skin. Cosmetics and perks add no combat power (total combat bonus from levels: 0). */
export interface LevelRewardDef { kind: LevelRewardKind; amount?: number; id?: string }
const T = (amount: number): LevelRewardDef => ({ kind: 'tokens', amount });
const C: LevelRewardDef = { kind: 'chest' };
const E: LevelRewardDef = { kind: 'epicChest' };
const F = (id: string): LevelRewardDef => ({ kind: 'frame', id });
const B = (band: string): LevelRewardDef => ({ kind: 'title', id: band });
const P = (id: string): LevelRewardDef => ({ kind: 'perk', id });
const S = (id: string): LevelRewardDef => ({ kind: 'skin', id });
/**
 * LEVEL_REWARDS[level - 2] is the reward of that level (levels 2..60, never empty). Reshaped for critic P1-13: no 2-8 token crumbs.
 * Fewer, bigger purses (10-25 tokens, 18 of 59 levels), a Victory Chest on 16 levels, an Epic-or-better chest (pity untouched) every 10,
 * a band title on the first level of each band, ten frames, three QoL perks and one skin that no contract or scripted chest hands out
 * (Stormwing, Kite, level 26; token fallback when owned or Kite is locked). Direct level tokens total 286 (was 140 in 2-8 crumbs);
 * see docs/economy_simulation.md for the token inflation this adds.
 * Moonsworn (scripted 1-7 chest) and Wayfarer (1st contract) were dropped: nearly every player owned them by then.
 */
export const LEVEL_REWARDS: readonly LevelRewardDef[] = [
  /*  2 */ F('frame_rivet'), T(10), F('frame_copper'), C, T(10), F('frame_brass'), C, T(10), E,
  /* 11 */ B('Salt'), T(12), C, F('frame_ember'), C, T(12), P('hourglass_1'), C, T(12), E,
  /* 21 */ B('Slag'), T(15), C, F('frame_gilt'), C, S('kite_stormfeather'), P('hearth'), T(15), T(15), E,
  /* 31 */ B('Glass'), T(15), C, F('frame_pearl'), C, T(20), F('frame_glass'), C, T(20), E,
  /* 41 */ B('Storm'), T(20), C, P('hourglass_2'), C, F('frame_bellmetal'), T(20), C, F('frame_onyx'), E,
  /* 51 */ B('Crown'), T(20), C, T(20), C, F('frame_regalia'), T(20), C, T(20), E,
];
/** Tokens paid when a level skin is already owned (or the hero is locked). */
export const LEVEL_SKIN_FALLBACK_TOKENS: Readonly<Record<string, number>> = { kite_stormfeather: 40, garrick_wayfarer: 30, garrick_duskguard: 60 };

// ---- XP sources (all numbers here; chapter c = 1..10)
/** Mission clear: first time / repeat. `base + perChapter * c`. */
export const XP_CLEAR = { base: 30, perChapter: 4 } as const;
export const XP_REPEAT_CLEAR = { base: 50, perChapter: 8 } as const;
/** First clear of a mission, boss kill, each NEW star (stars pay again only when newly earned on a replay). */
export const XP_FIRST_CLEAR = { base: 40, perChapter: 6 } as const;
export const XP_BOSS = { base: 40, perChapter: 6 } as const;
export const XP_STAR = { base: 10, perChapter: 1 } as const;
/** Skill rows: 2 XP per Perfect strike / Perfect guard, at most `cap` XP each per mission; multi-line clears. */
export const XP_PERFECT = { per: 2, cap: 16 } as const;
export const XP_LINES = { two: 6, three: 12 } as const;
/** No damage taken in the whole mission: `base + c`. */
export const XP_FLAWLESS = { base: 12, perChapter: 1 } as const;
/** First win of the local day: doubles the other rows, up to `base + perChapter * c` XP (Hearth: x HEARTH_CAP_FACTOR). */
export const XP_FIRST_WIN = { base: 50, perChapter: 4 } as const;
/** Repeat clears: this many replays per local day pay in full, later ones pay a flat trickle (anti-farm). */
export const XP_REPEAT_FULL_PER_DAY = 6;
export const XP_REPEAT_TAIL = 8;
/** Defeat consolation: this share of the mission's clear + first-clear XP, first N defeats per mission per day, M per day in total. */
export const XP_DEFEAT_SHARE = 0.35;
export const XP_DEFEAT_PER_MISSION_DAY = 2;
export const XP_DEFEAT_PER_DAY = 6;
/** Fixed activity rows. */
export const XP_ACTIVITY = {
  login: 15, streakStep: 4, streakMax: 7,
  contract: { base: 30, perChapter: 5 },
  trial: 25,
  challengeFirst: { base: 60, perChapter: 5 },
  challengeMastery: 50,
  masteryRank: { base: 10, perRank: 3 },
  heroRank: { base: 15, perRank: 5 },
  chest: 3,
  record: 20,
} as const;
/** Backfill for saves that existed before player levels: capped so the last stretch is still earned. */
export const LEVEL_BACKFILL_MAX_LEVEL = 40;

// ---------------------------------------------------------------- Belfry (climb mode, src/core/run.ts)

/** Run shape: acts x floors; the last floor of every act is its boss. */
export const CLIMB_ACTS = 3;
export const CLIMB_FLOORS_PER_ACT = 4;
/**
 * Enemy scaling by floor (1-based). Roster enemies are first normalised to chapter-1 strength (their chapter's
 * HP / damage curve is divided out), then multiplied by these, so any unlocked chapter's foes fit any floor.
 */
export const CLIMB_HP = { base: 1.06, perFloor: 0.104 } as const;
export const CLIMB_DMG = { base: 1.05, perFloor: 0.074 } as const;
/** Elite and boss multipliers on top of the floor curve. */
export const CLIMB_ELITE = { hp: 1.25, dmg: 1.08 } as const;
export const CLIMB_BOSS = { hp: 0.9, dmg: 1.03 } as const;
/** Healing: rest floor (share of max HP), after an act boss, and the Toll 3+ rest. */
export const CLIMB_REST_HEAL = 0.3;
export const CLIMB_REST_HEAL_TOLL = 0.2;
export const CLIMB_BOSS_HEAL = 0.25;
/** Share of max HP healed after a won elite (critic P1-16: a floor-2 elite could take 90 of 120 HP with no way back before the boss). */
export const CLIMB_ELITE_HEAL = 0.15;
/** Max-HP-cost boons (Razor) are never offered when the HP left afterwards would be under this share of the new max (critic P1-33). */
export const CLIMB_COST_BOON_MIN_HP = 0.2;
/** Boon offer rarity weights (common, rare, epic) by source. */
export const CLIMB_OFFER_WEIGHTS: Readonly<Record<'fight' | 'elite' | 'boss' | 'treasure' | 'train', readonly [number, number, number]>> = {
  fight: [70, 26, 4], elite: [30, 55, 15], boss: [0, 60, 40], treasure: [0, 65, 35], train: [60, 35, 5],
};
/** Toll (difficulty) levels 0..5; each adds its rule on top of the ones below. */
export const CLIMB_TOLL_MAX = 5;
export const CLIMB_TOLL = { hpPct: 0.12, dmgPct: 0.1, armor: 2, startHp: 0.8, bossHp: 0.15 } as const;
/** Score (before the Toll multiplier). */
export const CLIMB_SCORE = { floor: 50, kill: 100, elite: 200, boss: 400, perfect: 15, noHit: 100, clear: 1000, tollMult: 0.25 } as const;
/**
 * Run rewards, paid once per run end. Income is capped per UTC day (tokens, XP) and per ISO week (chests) so the
 * Belfry adds at most ~10-15% to a regular player's token economy (scripts/sim_retention.ts, Belfry section).
 * XP per floor won is on a par with the campaign per minute (critic P1-15: a 4-fight run paid 18 XP against 80-130 for one mission):
 * ~1.3 min per floor (sim_climb) at 30 XP is ~23 XP a minute, plus 30 per act boss; a mission pays ~30-40 XP a minute. The daily XP cap
 * (one full run and a bit) keeps the Belfry from replacing the campaign as the levelling route.
 */
export const CLIMB_REWARD = {
  tokensPerFloor: 1, tokensPerAct: 3, tollBonus: 0.2, dailyTokenCap: 6,
  xpPerFloor: 30, xpPerAct: 30, dailyXpCap: 450,
  /** a Victory Chest for every act boss beaten from this act on, at most `weeklyChestCap` per ISO week */
  chestFromAct: 2, weeklyChestCap: 2,
} as const;
