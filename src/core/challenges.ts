/**
 * IRONVALE — Boss Challenges (master update, shared contract in docs/OVERHAUL_PLAN.md "Master update").
 * Pure and immutable, like trials.ts.
 *
 * Three optional encounters that reuse the chapter 1-3 boss identities (enemy ids keep the boss art keys)
 * with different authored patterns, a fixed loaner loadout, a rule card and a tested starting board:
 *   chal_bell   (after 1-8)  armor-break planning
 *   chal_briar  (after 2-8)  simultaneous row + column clears
 *   chal_anchor (after 3-8)  sequential multi-pulse Guard timing
 *
 * Rules
 *  - HP resets on entry (loadout.maxHp); nothing is consumed. The combat screen launches with
 *    app.push('combat', { challenge: id }) and runs the encounter like a trial: it never emits contract
 *    progress events and never grants weapon mastery (contracts also ignore non-campaign mission ids).
 *  - First clear pays once (entitlement `challenge.<id>.first.v1`); the mastery goal pays its crest once
 *    (`challenge.<id>.mastery.v1`). Replays update personal bests only and pay nothing.
 *  - Garrick's Ironbound armor is granted once when all three challenges are first-cleared
 *    (`challenge.all.garrick_ironbound.v1`).
 */
import type { ChallengeSave, EncounterDef, EnemyDef, HeroId, Intent, Loadout, RunStats, SaveState, TileColor, WeaponId } from './types';
import { CHALLENGE_CROSS_UNITS, CHALLENGE_FIRST_CLEAR_TOKENS, CHALLENGE_TUNING } from './balance';
import { CHAPTERS, bossMissionId, getMission, isMissionCleared } from './content/campaign';
import { DEFAULT_SKIN, getCrest, getHero, getSkin, getWeapon } from './content/items';
import { awardItem, makeChest } from './chest';
import { awardXp, summaryOf, xpForChallenge, type XpSummary } from './xp';
import { boardFromCells } from './board';
import { EMPTY_RUN_STATS } from './trials';

// ---------------------------------------------------------------- types

export type Reward =
  | { kind: 'weapon'; id: string }
  | { kind: 'skin'; id: string }
  | { kind: 'crest'; id: string }
  /** one normal Victory Chest of that chapter's pool (disclosed odds) */
  | { kind: 'chest'; chapter: number }
  | { kind: 'tokens'; amount: number };

export interface ChallengeDef {
  id: string;
  bossMissionId: string;
  title: string;
  /** one-line lesson shown on the panel */
  lesson: string;
  /** 2-4 short lines shown before entry */
  ruleCard: string[];
  loadout: { hero: HeroId; weapon: WeaponId; skin?: string; maxHp: number };
  /** optional mastery objective (never a Perfect streak); `stat`/`need` drive a live chip */
  masteryGoal: { text: string; stat: 'interrupts' | 'crossClears' | 'goodGuards'; need: number };
  firstClearReward: Reward[];
  masteryReward: { kind: 'crest' | 'skin'; id: string };
  /** chapter whose boss unlocks it (also the reward chest's chapter) */
  chapter: number;
  /** boss name, for lock text and headers */
  boss: string;
}

export const IRONBOUND_SKIN = 'garrick_ironbound';
export const IRONBOUND_ENTITLEMENT = `challenge.all.${IRONBOUND_SKIN}.v1`;
export const challengeFirstEntitlement = (id: string) => `challenge.${id}.first.v1`;
export const challengeMasteryEntitlement = (id: string) => `challenge.${id}.mastery.v1`;

/** Text shown on every challenge preview (no farming). */
export const CHALLENGE_REPLAY_TEXT = 'Replays track your personal best. Rewards are paid once.';

// ---------------------------------------------------------------- authored content

const SLOW = 1.4;
const FAST = 0.7;
type Cell = [number, Exclude<TileColor, 0>];

const it = (id: string) => (name: string, damage: number, o: Partial<Intent> = {}): Intent => {
  const t = CHALLENGE_TUNING[id];
  return { name, damage: Math.round(damage * t.damage), hits: o.hits ?? 1, ...(o.interruptible ? { interruptible: true } : {}), ...(o.tempo !== undefined ? { tempo: o.tempo } : {}) };
};

/** Fill rows (all columns except `skip`). */
function rowCells(rows: number[], skip: number[], color: Exclude<TileColor, 0>): Cell[] {
  const out: Cell[] = [];
  for (const r of rows) for (let c = 0; c < 8; c++) if (!skip.includes(c)) out.push([r * 8 + c, color]);
  return out;
}

// -- Bell Tyrant: armor 8 that returns twice; Great Toll is interruptible.
const bell = it('chal_bell');
const BELL_ENEMY: EnemyDef = {
  id: 'c1_bell_tyrant', name: 'Bell Tyrant', maxHp: CHALLENGE_TUNING.chal_bell.hp, armor: CHALLENGE_TUNING.chal_bell.armor,
  pattern: [bell('Bell Clap', 10), bell('Great Toll', 20, { interruptible: true })],
  boss: {
    thresholds: [0.66, 0.33],
    phases: [
      { name: 'First Peal', notice: 'Plan a break: the Great Toll is cancelled if its armor breaks that turn.', pattern: [bell('Bell Clap', 10), bell('Great Toll', 20, { interruptible: true })] },
      { name: 'Second Peal', notice: 'The Tyrant re-armors. Break it again.', restoreArmor: true, pattern: [bell('Great Toll', 20, { interruptible: true }), bell('Bell Clap', 11), bell('Bell Clap', 11)] },
      { name: 'Last Peal', notice: 'Last armor. Save a two-line piece for the Toll.', restoreArmor: true, pattern: [bell('Bell Clap', 12), bell('Great Toll', 22, { interruptible: true })] },
    ],
  },
};
/** Rows 6-7 share a gap at column 3 (one I2v clears both); row 0 needs an I3h at columns 5-7. */
const BELL_START: Cell[] = [...rowCells([6], [3], 1), ...rowCells([7], [3], 3), ...rowCells([0], [5, 6, 7], 2)];
const BELL_TRAYS = [['I2v', 'I3h', 'M1'], ['L3a', 'I3v', 'O4']];
/** Intended tray-1 line: [shapeId, row, col]. I2v clears two rows (break doubled), I3h clears row 0. */
export const BELL_SOLUTION: Array<[string, number, number]> = [['I2v', 6, 3], ['I3h', 0, 5], ['M1', 3, 3]];

// -- Thornmother: cross clears pay +2 Attack; thorns keep the board moving.
const briar = it('chal_briar');
const BRIAR_ENEMY: EnemyDef = {
  id: 'c2_duchess_of_briars', name: 'Thornmother', maxHp: CHALLENGE_TUNING.chal_briar.hp, armor: CHALLENGE_TUNING.chal_briar.armor,
  pattern: [briar('Rose Whip', 11), briar('Briar Lunge', 15)],
  boss: {
    thresholds: [0.5],
    phases: [
      { name: 'Crossed Paths', notice: 'Clear a row and a column with one piece for +2 Attack.', pattern: [briar('Rose Whip', 11), briar('Briar Lunge', 15), briar('Rose Whip', 11)] },
      { name: 'Thorn Storm', notice: 'The Duchess presses harder. Keep building crosses.', pattern: [briar('Thorn Storm', 17), briar('Rose Whip', 12)] },
    ],
  },
  mechanics: [{ kind: 'thorns', every: 3, deadline: 2, damage: 6 }],
};
/** Row 4 and column 4 are full except their shared cell (4,4): one M1 there clears both. */
const BRIAR_START: Cell[] = (() => {
  const out: Cell[] = [];
  for (let c = 0; c < 8; c++) if (c !== 4) out.push([4 * 8 + c, 4]);
  for (let r = 0; r < 8; r++) if (r !== 4) out.push([r * 8 + 4, 1]);
  return out;
})();
const BRIAR_TRAYS = [['M1', 'I3h', 'L3a'], ['I3v', 'I3h', 'O4']];
export const BRIAR_SOLUTION: Array<[string, number, number]> = [['M1', 4, 4], ['I3h', 0, 0], ['L3a', 6, 0]];

// -- Anchorjaw: two-pulse attacks with slow and fast tides; no armor.
const anchor = it('chal_anchor');
const ANCHOR_ENEMY: EnemyDef = {
  id: 'c3_anchorjaw', name: 'Anchorjaw', maxHp: CHALLENGE_TUNING.chal_anchor.hp, armor: CHALLENGE_TUNING.chal_anchor.armor,
  pattern: [anchor('Tide Pull', 16, { hits: 2, tempo: SLOW })],
  boss: {
    thresholds: [0.5],
    phases: [
      { name: 'Double Tide', notice: 'Two pulses per attack. Guard each one on its own sweep.', pattern: [anchor('Tide Pull', 16, { hits: 2, tempo: SLOW }), anchor('Snap Bite', 9, { tempo: FAST }), anchor('Chain Lash', 18, { hits: 2 })] },
      { name: 'Riptide', notice: 'The tide speeds up. Slow and fast pulses alternate.', pattern: [anchor('Riptide', 20, { hits: 2, tempo: FAST }), anchor('Anchor Drag', 16, { hits: 2, tempo: SLOW })] },
    ],
  },
};
const ANCHOR_START: Cell[] = [...rowCells([7], [6, 7], 3), ...rowCells([6], [0, 1, 2], 1)];
const ANCHOR_TRAYS = [['I2h', 'I3h', 'O4'], ['I3v', 'L3b', 'I2v']];
export const ANCHOR_SOLUTION: Array<[string, number, number]> = [['I2h', 7, 6], ['I3h', 6, 0], ['O4', 0, 0]];

interface ChallengeContent extends ChallengeDef {
  enemy: EnemyDef;
  startCells: Cell[];
  authoredTrays: string[][];
}

const CONTENT: readonly ChallengeContent[] = [
  {
    id: 'chal_bell', bossMissionId: bossMissionId(1), chapter: 1, boss: 'Bell Tyrant', title: 'Iron Peal',
    lesson: 'Plan an armor break for the turn it matters.',
    ruleCard: [
      'Armor 8: your hits deal 80% until it breaks.',
      'Break armor on a Great Toll turn to cancel the attack.',
      'One piece clearing 2 lines doubles Gatekeeper\'s armor break.',
      'The Tyrant re-armors at 2/3 and 1/3 health.',
    ],
    loadout: { hero: 'garrick', weapon: 'gatekeeper', maxHp: 120 },
    masteryGoal: { text: 'Cancel 2 Great Tolls in one winning run.', stat: 'interrupts', need: 2 },
    firstClearReward: [{ kind: 'chest', chapter: 1 }],
    masteryReward: { kind: 'crest', id: 'crest_bell' },
    enemy: BELL_ENEMY, startCells: BELL_START, authoredTrays: BELL_TRAYS,
  },
  {
    id: 'chal_briar', bossMissionId: bossMissionId(2), chapter: 2, boss: 'Thornmother', title: 'Crossed Thorns',
    lesson: 'Build one piece that clears a row and a column together.',
    ruleCard: [
      'One piece that clears a row and a column together: +2 Attack.',
      'Thorn adds +1 Attack for a row and a column in one tray.',
      'Thorns: clear a marked tile within 2 turns or take 6 damage.',
    ],
    loadout: { hero: 'garrick', weapon: 'rosethorn_pike', maxHp: 120 },
    masteryGoal: { text: 'Make 3 cross clears in one winning run.', stat: 'crossClears', need: 3 },
    firstClearReward: [{ kind: 'chest', chapter: 2 }],
    masteryReward: { kind: 'crest', id: 'crest_briar' },
    enemy: BRIAR_ENEMY, startCells: BRIAR_START, authoredTrays: BRIAR_TRAYS,
  },
  {
    id: 'chal_anchor', bossMissionId: bossMissionId(3), chapter: 3, boss: 'Anchorjaw', title: 'Double Tide',
    lesson: 'Guard two pulses in a row, each on its own sweep.',
    ruleCard: [
      'Most attacks hit twice. Guard each pulse on its own.',
      'Each pulse has its own cue. Wait for the second sweep.',
      'Slow and fast tides change the sweep speed.',
    ],
    loadout: { hero: 'garrick', weapon: 'anchorfall', maxHp: 120 },
    masteryGoal: { text: 'Make 15 Good or Perfect guards in one winning run.', stat: 'goodGuards', need: 15 },
    firstClearReward: [{ kind: 'weapon', id: 'wardens_edge' }],
    masteryReward: { kind: 'crest', id: 'crest_anchor' },
    enemy: ANCHOR_ENEMY, startCells: ANCHOR_START, authoredTrays: ANCHOR_TRAYS,
  },
].map((c) => {
  const tokens = CHALLENGE_FIRST_CLEAR_TOKENS[c.id] ?? 0;
  const firstClearReward: Reward[] = tokens > 0 ? [...(c.firstClearReward as Reward[]), { kind: 'tokens', amount: tokens }] : (c.firstClearReward as Reward[]);
  return { ...c, loadout: { ...c.loadout, hero: c.loadout.hero as HeroId }, masteryGoal: { ...c.masteryGoal, stat: c.masteryGoal.stat as ChallengeDef['masteryGoal']['stat'] }, masteryReward: c.masteryReward as ChallengeDef['masteryReward'], firstClearReward };
});

/** Public definitions (no encounter internals). */
export const CHALLENGES: ChallengeDef[] = CONTENT.map(({ enemy: _e, startCells: _s, authoredTrays: _t, ...d }) => d);
const byId = new Map(CONTENT.map((c) => [c.id, c]));

export function getChallenge(id: string): ChallengeDef | undefined {
  return CHALLENGES.find((c) => c.id === id);
}

// ---------------------------------------------------------------- unlock / records

export function challengeUnlocked(save: Pick<SaveState, 'progress'>, id: string): boolean {
  const c = byId.get(id);
  return !!c && isMissionCleared(save, c.bossMissionId);
}

/** Exact lock condition, e.g. 'Defeat the Bell Tyrant (1-8) to unlock.' */
export function challengeLockText(id: string): string {
  const c = byId.get(id);
  if (!c) return '';
  const m = getMission(c.bossMissionId);
  return `Defeat the ${CHAPTERS[c.chapter - 1].boss} (${m?.chapter ?? c.chapter}-${m?.index ?? 8}) to unlock.`;
}

export function emptyChallengeSave(): ChallengeSave {
  return { cleared: false, mastered: false };
}

export function challengeRecord(save: Partial<Pick<SaveState, 'challenges'>>, id: string): { cleared: boolean; mastered: boolean; bestTurns?: number; bestHp?: number } {
  const r = save.challenges?.[id];
  const out: { cleared: boolean; mastered: boolean; bestTurns?: number; bestHp?: number } = { cleared: !!r?.cleared, mastered: !!r?.mastered };
  if (r?.bestTurns !== undefined) out.bestTurns = r.bestTurns;
  if (r?.bestHp !== undefined) out.bestHp = r.bestHp;
  return out;
}

/** Live mastery-goal chip, e.g. 'Armor breaks 1/3'. */
export function challengeGoalStatus(id: string, stats: Partial<RunStats>): { label: string; have: number; need: number; done: boolean } | null {
  const c = byId.get(id);
  if (!c) return null;
  const noun = { interrupts: 'Tolls cancelled', crossClears: 'Cross clears', goodGuards: 'Good guards' }[c.masteryGoal.stat];
  const have = Number(({ ...EMPTY_RUN_STATS, ...stats } as RunStats)[c.masteryGoal.stat] ?? 0);
  return { label: `${noun} ${Math.min(have, c.masteryGoal.need)}/${c.masteryGoal.need}`, have, need: c.masteryGoal.need, done: have >= c.masteryGoal.need };
}

export function challengeMasteryMet(id: string, stats: Partial<RunStats> & { won?: boolean }): boolean {
  const g = challengeGoalStatus(id, stats);
  return !!g && !!stats.won && g.done;
}

// ---------------------------------------------------------------- encounter

export interface ChallengeSession {
  challengeId: string;
  encounter: EncounterDef;
  loadout: Loadout;
  maxHp: number;
  /** authored starting board (also in encounter.startCells) */
  board: TileColor[];
}

/**
 * Encounter and fixed loaner loadout. HP always starts full (maxHp). The skin is cosmetic: the player's
 * own Garrick skin unless the definition fixes one. Throws on an unknown id. Does not modify the save.
 */
export function challengeEncounter(id: string, save: SaveState): ChallengeSession {
  const c = byId.get(id);
  if (!c) throw new Error(`unknown challenge '${id}'`);
  const hero = c.loadout.hero;
  const own = save.loadout.hero === hero ? save.loadout.skin : save.heroLoadouts[hero]?.skin;
  const skin = c.loadout.skin ?? (own && save.ownedSkins.includes(own) && getSkin(own)?.hero === hero ? own : DEFAULT_SKIN[hero]);
  const encounter: EncounterDef = {
    enemy: JSON.parse(JSON.stringify(c.enemy)) as EnemyDef,
    startCells: c.startCells.map(([i, col]) => [i, col] as Cell),
    authoredTrays: c.authoredTrays.map((t) => [...t]),
    elements: true,
    ult: true,
    ...(c.id === 'chal_briar' ? { crossBonus: CHALLENGE_CROSS_UNITS } : {}),
  };
  const maxHp = c.loadout.maxHp || getHero(hero)?.maxHp || 120;
  return { challengeId: id, encounter, loadout: { hero, weapon: c.loadout.weapon, skin }, maxHp, board: boardFromCells(encounter.startCells) };
}

/** Player copy for a turn count: '1 turn', '12 turns' (use for personal bests and results). */
export function turnsText(n: number): string {
  return `${n} ${n === 1 ? 'turn' : 'turns'}`;
}

// ---------------------------------------------------------------- completion

export interface ChallengeResult {
  won: boolean;
  stats: Partial<RunStats>;
  turns: number;
  hpLeft: number;
}

export interface ChallengeCompletion {
  save: SaveState;
  /** this run was the first clear (first-clear rewards paid now) */
  firstClear: boolean;
  /** the mastery goal was met for the first time now (crest granted) */
  mastery: boolean;
  /** everything granted by this call (empty on replays) */
  rewards: Reward[];
  /** this winning run improved the best turns or best HP */
  personalBest: boolean;
  /** player-level XP: first clear and mastery goal only (replays pay nothing) */
  xp?: XpSummary;
  error?: 'unknown_challenge' | 'locked';
}

function grantReward(s: SaveState, r: Reward, source: string): { save: SaveState; given: boolean } {
  switch (r.kind) {
    case 'weapon':
      if (s.ownedWeapons.includes(r.id)) return { save: s, given: false }; // owned: fulfilled, no compensation
      return { save: awardItem(s, r.id).save, given: true };
    case 'skin':
      if (s.ownedSkins.includes(r.id)) return { save: s, given: false };
      return { save: awardItem(s, r.id).save, given: true };
    case 'crest':
      if (!getCrest(r.id) || (s.crests ?? []).includes(r.id)) return { save: s, given: false };
      return { save: { ...s, crests: [...(s.crests ?? []), r.id] }, given: true };
    case 'chest': {
      const id = `chest_${source}`;
      if (s.chests.some((c) => c.id === id)) return { save: s, given: false };
      return { save: { ...s, chests: [...s.chests, makeChest(s, id, r.chapter, source)] }, given: true };
    }
    case 'tokens':
      return r.amount > 0 ? { save: { ...s, tokens: s.tokens + r.amount }, given: true } : { save: s, given: false };
  }
}

/**
 * Record a finished challenge run. Idempotent: first-clear and mastery rewards are paid once (entitlements),
 * replays only improve personal bests. Lost runs change nothing but the attempt count.
 */
export function completeChallenge(save: SaveState, id: string, result: ChallengeResult): ChallengeCompletion {
  const c = byId.get(id);
  const none = { firstClear: false, mastery: false, rewards: [] as Reward[], personalBest: false };
  if (!c) return { save, ...none, error: 'unknown_challenge' };
  if (!challengeUnlocked(save, id)) return { save, ...none, error: 'locked' };
  const prev: ChallengeSave = { ...emptyChallengeSave(), ...(save.challenges?.[id] ?? {}) };
  const rec: ChallengeSave = { ...prev, attempts: (prev.attempts ?? 0) + 1 };
  let s: SaveState = { ...save, crests: [...(save.crests ?? [])], challenges: { ...(save.challenges ?? {}) } };
  const ent = new Set(s.entitlements ?? []);
  if (!result.won) {
    s.challenges[id] = rec;
    return { save: s, ...none };
  }

  const rewards: Reward[] = [];
  let personalBest = false;
  if (rec.bestTurns === undefined || result.turns < rec.bestTurns) { rec.bestTurns = result.turns; personalBest = true; }
  if (rec.bestHp === undefined || result.hpLeft > rec.bestHp) { rec.bestHp = result.hpLeft; personalBest = true; }

  let firstClear = false;
  rec.cleared = true;
  if (!ent.has(challengeFirstEntitlement(id))) {
    firstClear = true;
    ent.add(challengeFirstEntitlement(id));
    for (const r of c.firstClearReward) {
      const g = grantReward(s, r, `${id}_first`);
      s = g.save;
      if (g.given) rewards.push(r);
    }
  }

  // reward order (M-27): first-clear rewards, then the Ironbound skin, then the mastery crest
  if (!ent.has(IRONBOUND_ENTITLEMENT) && CHALLENGES.every((x) => ent.has(challengeFirstEntitlement(x.id)))) {
    ent.add(IRONBOUND_ENTITLEMENT);
    const g = grantReward(s, { kind: 'skin', id: IRONBOUND_SKIN }, 'challenge_all');
    s = g.save;
    if (g.given) rewards.push({ kind: 'skin', id: IRONBOUND_SKIN });
  }
  let mastery = false;
  if (!ent.has(challengeMasteryEntitlement(id)) && challengeMasteryMet(id, { ...result.stats, won: true })) {
    mastery = true;
    rec.mastered = true;
    ent.add(challengeMasteryEntitlement(id));
    const g = grantReward(s, c.masteryReward, `${id}_mastery`);
    s = g.save;
    if (g.given) rewards.push(c.masteryReward);
  }

  s = { ...s, challenges: { ...s.challenges, [id]: rec } };
  s = { ...s, entitlements: [...ent] };
  const xa = awardXp(s, xpForChallenge(c.chapter, mastery, firstClear));
  return { save: xa.save, firstClear, mastery, rewards, personalBest, ...(xa.total > 0 ? { xp: summaryOf(xa) } : {}) };
}

/** Player-facing reward list, e.g. "Oathblade + 25 tokens" or 'Victory Chest + 15 tokens'. */
export function challengeRewardText(rewards: readonly Reward[]): string {
  return rewards.map((r) => {
    switch (r.kind) {
      case 'weapon': return getWeapon(r.id)?.name ?? r.id;
      case 'skin': return `${getSkin(r.id)?.name ?? r.id} armor`;
      case 'crest': return getCrest(r.id)?.name ?? r.id;
      case 'chest': return 'Victory Chest';
      case 'tokens': return `${r.amount} tokens`;
    }
  }).join(' + ');
}

// ---------------------------------------------------------------- crests

/** Choose the profile crest (an earned crest) or clear it with null. Invalid choices leave the save unchanged. */
export function setProfileCrest(save: SaveState, crestId: string | null): SaveState {
  if (crestId === null) {
    if (save.profileCrest === undefined) return save;
    const { profileCrest: _p, ...rest } = save;
    return rest as SaveState;
  }
  if (!getCrest(crestId) || !(save.crests ?? []).includes(crestId)) return save;
  return save.profileCrest === crestId ? save : { ...save, profileCrest: crestId };
}

/** Default challenge records for a save (v5 migration and new saves). Existing records are kept. */
export function initChallengeRecords(existing: Record<string, ChallengeSave> | undefined): Record<string, ChallengeSave> {
  const out: Record<string, ChallengeSave> = {};
  for (const c of CHALLENGES) out[c.id] = { ...emptyChallengeSave(), ...(existing?.[c.id] ?? {}) };
  for (const [k, v] of Object.entries(existing ?? {})) if (!out[k]) out[k] = v;
  return out;
}
