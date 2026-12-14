/**
 * IRONVALE — weapon mastery trials (owned by the progression workstream). Pure and immutable.
 *
 * A trial is a short curated encounter for one key weapon with an explicit goal. The first time the
 * goal is met, the trial grants a one-time milestone reward (mastery points for that weapon plus tokens,
 * balance.ts TRIAL_REWARDS) and a visible mastery badge, recorded as the stable entitlement
 * `trial.<id>.v1`. Replays are allowed and grant nothing. Free practice (Try Weapon) stays rewardless,
 * and trials never emit chapter-contract events.
 *
 * Combat screen API
 *   getTrial(id)                          -> { id, weaponId, title, goal, reward, ... } | undefined
 *   trialEncounter(id, save)              -> { encounter, loadout, maxHp, restore } (like startPractice)
 *   tallyRunStats(prev, combatEvents, s?) -> RunStats   (fold every CombatEvent list into the tally)
 *   trialGoalMet(id, runStats)            -> boolean
 *   completeTrial(save, id, runStats)     -> { save, ok, ... } (idempotent; call on victory)
 *
 * RunStats (types.ts) semantics: perfectStrikes / goodStrikes = Strike inputs graded Perfect / Good;
 * goodGuards = defense pulses graded Good OR Perfect; perfectGuards = pulses graded Perfect;
 * maxLinesOnePlacement = most lines one piece cleared; multiClears = placements clearing 2+ lines;
 * turns = turn number when the encounter ended; armorBreaks = strikes that broke armor;
 * abilityUses = hero abilities used; won = enemy defeated.
 */
import type { CombatEvent, CombatState, EncounterDef, HeroId, Loadout, RunStats, SaveState, TileColor, WeaponId } from './types';
import { TRIAL_REWARDS, type TrialReward } from './balance';
import { TRIAL_ENEMIES } from './content/enemies';
import { DEFAULT_SKIN, getHero, getWeapon } from './content/items';
import { addMastery } from './chest';
import { awardXp, summaryOf, xpForTrial, type XpSummary } from './xp';

export type { RunStats };

export const EMPTY_RUN_STATS: RunStats = Object.freeze({
  perfectStrikes: 0, goodStrikes: 0, goodGuards: 0, perfectGuards: 0, maxLinesOnePlacement: 0, multiClears: 0,
  turns: 0, armorBreaks: 0, abilityUses: 0, crossClears: 0, interrupts: 0, won: false,
}) as RunStats;

/** Fold combat-core events into a RunStats tally. Pass the post-action state to keep `turns` exact. */
export function tallyRunStats(prev: RunStats, events: readonly CombatEvent[], state?: Pick<CombatState, 'turn'>): RunStats {
  const r: RunStats = { ...EMPTY_RUN_STATS, ...prev };
  for (const e of events) {
    switch (e.type) {
      case 'strike':
        if (e.grade === 'perfect') r.perfectStrikes++;
        else if (e.grade === 'good') r.goodStrikes = (r.goodStrikes ?? 0) + 1;
        if (e.armorBroken) r.armorBreaks++;
        if (e.interrupted) r.interrupts = (r.interrupts ?? 0) + 1;
        break;
      case 'enemyAttack':
        for (const g of e.grades) {
          if (g === 'perfect') { r.perfectGuards++; r.goodGuards++; } else if (g === 'good') r.goodGuards++;
        }
        break;
      case 'cleared': {
        const lines = e.rows.length + e.cols.length;
        r.maxLinesOnePlacement = Math.max(r.maxLinesOnePlacement, lines);
        if (lines >= 2) r.multiClears = (r.multiClears ?? 0) + 1;
        if (e.rows.length > 0 && e.cols.length > 0) r.crossClears = (r.crossClears ?? 0) + 1;
        break;
      }
      case 'ability': r.abilityUses = (r.abilityUses ?? 0) + 1; break;
      case 'enemyDefeated': r.won = true; break;
      default: break;
    }
  }
  if (state) r.turns = Math.max(r.turns, state.turn);
  return r;
}

// ---------------------------------------------------------------- definitions

export interface TrialDef {
  id: string;
  weaponId: WeaponId;
  title: string;
  /** explicit goal text shown before entry */
  goal: string;
  /** one-line hint on how the weapon earns it */
  tip: string;
  reward: TrialReward;
  /** badge name shown in the journal and on the weapon once earned */
  badge: string;
  check: (s: RunStats) => boolean;
  /** what the on-screen goal chip counts (must agree with `check`) */
  measure: GoalMeasure;
  startCells: Array<[number, Exclude<TileColor, 0>]>;
  authoredTrays?: string[][];
}

/** Turn budget ("win in N turns or fewer") or a counter that must reach `need` before the win. */
export type GoalMeasure =
  | { kind: 'turns'; max: number }
  | { kind: 'count'; stat: 'maxLinesOnePlacement' | 'armorBreaks' | 'goodGuards' | 'perfectStrikes'; need: number; noun: string };

const rows = (rs: number[], skip: number[], color: Exclude<TileColor, 0> = 2): Array<[number, Exclude<TileColor, 0>]> => {
  const out: Array<[number, Exclude<TileColor, 0>]> = [];
  for (const r of rs) for (let c = 0; c < 8; c++) if (!skip.includes(c)) out.push([r * 8 + c, color]);
  return out;
};

const DEFS: Array<Omit<TrialDef, 'reward'>> = [
  {
    id: 'greatsword_double', weaponId: 'gatekeeper', title: 'Double Break', badge: 'Breaker',
    goal: 'Clear 2 or more lines with a single piece, then win.',
    tip: 'The two bottom rows share one gap. One vertical piece fills both and doubles your armor break.',
    check: (s) => s.won && s.maxLinesOnePlacement >= 2,
    measure: { kind: 'count', stat: 'maxLinesOnePlacement', need: 2, noun: 'Lines in one piece' },
    startCells: rows([6, 7], [6], 3), authoredTrays: [['I2v', 'L3a', 'M1']],
  },
  {
    id: 'twin_chain', weaponId: 'twin_fangs', title: 'Fang Chain', badge: 'Chainer',
    goal: 'Win in 7 turns or fewer.',
    tip: 'Clear on back-to-back placements: each chained clear adds +1 Attack.',
    check: (s) => s.won && s.turns <= 7,
    measure: { kind: 'turns', max: 7 },
    startCells: [...rows([7], [2, 3]), ...rows([0], [5, 6], 4)],
  },
  {
    id: 'hammer_release', weaponId: 'cindermaul', title: 'Banked Fire', badge: 'Forgehand',
    goal: 'Win in 6 turns or fewer.',
    tip: 'A placement that does not clear stores 1 charge; your next clear releases it for +1 Attack, once per tray.',
    check: (s) => s.won && s.turns <= 6,
    measure: { kind: 'turns', max: 6 },
    startCells: rows([7], [0, 1, 2]),
  },
  {
    id: 'bell_toll', weaponId: 'bellbreaker', title: 'Toll Twice', badge: 'Bellringer',
    goal: 'Break armor 2 times, then win.',
    tip: 'The Warden re-armors at half health. Each armor break adds +1 Attack from Deathknell.',
    check: (s) => s.won && s.armorBreaks >= 2,
    measure: { kind: 'count', stat: 'armorBreaks', need: 2, noun: 'Armor breaks' },
    startCells: rows([7], [4]),
  },
  {
    id: 'spear_cross', weaponId: 'rosethorn_pike', title: 'Crossed Lines', badge: 'Lancer',
    goal: 'Win in 7 turns or fewer.',
    tip: 'Clear a row and a column in the same tray for +1 Attack every turn.',
    check: (s) => s.won && s.turns <= 7,
    measure: { kind: 'turns', max: 7 },
    startCells: [...rows([7], [3]), [3, 1], [11, 1], [19, 1], [27, 1], [35, 1], [43, 1], [51, 1]],
  },
  {
    id: 'bow_open', weaponId: 'briarbow', title: 'Open Field', badge: 'Fletcher',
    goal: 'Make 3 Good or Perfect guards, then win.',
    tip: 'Keep 32 or more cells empty after a clear for +1 Attack, and watch each attack.',
    check: (s) => s.won && s.goodGuards >= 3,
    measure: { kind: 'count', stat: 'goodGuards', need: 3, noun: 'Good guards' },
    startCells: rows([7], [5]),
  },
  {
    id: 'dawn_perfect', weaponId: 'dawnspike', title: 'Sunrise Strike', badge: 'Dawnbringer',
    goal: 'Land 2 Perfect strikes, then win.',
    tip: 'Tap when the cursor reaches the bright center band. Perfect strikes also heal 2 HP.',
    check: (s) => s.won && s.perfectStrikes >= 2,
    measure: { kind: 'count', stat: 'perfectStrikes', need: 2, noun: 'Perfect strikes' },
    startCells: rows([7], [6, 7]),
  },
];

export const TRIALS: readonly TrialDef[] = DEFS.map((d) => ({ ...d, reward: TRIAL_REWARDS[d.id] }));
const byId = new Map(TRIALS.map((t) => [t.id, t]));

export const trialEntitlement = (id: string) => `trial.${id}.v1`;

export interface TrialInfo {
  id: string;
  weaponId: WeaponId;
  title: string;
  goal: string;
  tip: string;
  badge: string;
  reward: TrialReward;
}

export function getTrial(id: string): TrialInfo | undefined {
  const t = byId.get(id);
  return t ? { id: t.id, weaponId: t.weaponId, title: t.title, goal: t.goal, tip: t.tip, badge: t.badge, reward: t.reward } : undefined;
}

export function trialsForWeapon(weaponId: string): TrialInfo[] {
  return TRIALS.filter((t) => t.weaponId === weaponId).map((t) => getTrial(t.id)!);
}

export function trialCompleted(save: Pick<SaveState, 'entitlements'>, id: string): boolean {
  return !!save.entitlements?.includes(trialEntitlement(id));
}

/** A trial can be started once its weapon is owned. */
export function trialUnlocked(save: Pick<SaveState, 'ownedWeapons'>, id: string): boolean {
  const t = byId.get(id);
  return !!t && save.ownedWeapons.includes(t.weaponId);
}

/** Mastery badges earned (one per completed trial). */
export function earnedBadges(save: Pick<SaveState, 'entitlements'>): Array<{ trialId: string; weaponId: string; badge: string }> {
  return TRIALS.filter((t) => trialCompleted(save, t.id)).map((t) => ({ trialId: t.id, weaponId: t.weaponId, badge: t.badge }));
}

export interface TrialGoalStatus {
  /** short chip text, e.g. "Turn 5 / 7" or "Armor breaks 1/2" */
  label: string;
  /** the goal can no longer be met in this run (a turn budget already exceeded) */
  impossible: boolean;
  /** the goal's requirement other than winning is already satisfied */
  done: boolean;
  /** why the goal is not met at this point (for the result), or null when it is met */
  unmet: string | null;
}

/** Live goal progress for the on-screen chip and the result text. `turn` is the current turn number. */
export function trialGoalStatus(id: string, runStats: RunStats, turn: number): TrialGoalStatus | null {
  const t = byId.get(id);
  if (!t) return null;
  const r = { ...EMPTY_RUN_STATS, ...runStats };
  const m = t.measure;
  if (m.kind === 'turns') {
    const used = Math.max(turn, r.turns);
    const over = used > m.max;
    return {
      label: `Turn ${used} / ${m.max}`,
      impossible: over,
      done: !over,
      unmet: over ? `It took ${used} ${used === 1 ? 'turn' : 'turns'}; the goal was ${m.max} or fewer.` : r.won ? null : 'The enemy was not defeated.',
    };
  }
  const have = Number(r[m.stat] ?? 0);
  const done = have >= m.need;
  return {
    label: `${m.noun} ${Math.min(have, m.need)}/${m.need}`,
    impossible: false,
    done,
    unmet: !done ? `${m.noun}: ${have} of ${m.need}.` : r.won ? null : 'The enemy was not defeated.',
  };
}

export function trialGoalMet(id: string, runStats: RunStats): boolean {
  const t = byId.get(id);
  return !!t && t.check({ ...EMPTY_RUN_STATS, ...runStats });
}

export interface TrialSession {
  trialId: string;
  encounter: EncounterDef;
  loadout: Loadout;
  maxHp: number;
  /** snapshot restored by endTrial (trials never touch the campaign encounter or loadout). */
  restore: Pick<SaveState, 'loadout' | 'selectedMission' | 'activeEncounter'>;
}

/**
 * The trial encounter and loadout (current hero and skin, the trial weapon). Does not modify the save;
 * the combat screen runs it like practice and never feeds it into completeMission or contracts.
 * Returns null for an unknown trial id.
 */
export function trialEncounter(id: string, save: SaveState): TrialSession | null {
  const t = byId.get(id);
  if (!t) return null;
  const hero: HeroId = save.loadout.hero;
  const h = getHero(hero) ?? getHero('garrick')!;
  const enemy = TRIAL_ENEMIES[id];
  const encounter: EncounterDef = {
    enemy,
    startCells: t.startCells.map(([i, c]) => [i, c] as [number, Exclude<TileColor, 0>]),
    ...(t.authoredTrays ? { authoredTrays: t.authoredTrays.map((x) => [...x]) } : {}),
  };
  return {
    trialId: id,
    encounter,
    loadout: { hero: h.id, weapon: t.weaponId, skin: save.loadout.skin ?? DEFAULT_SKIN[hero] },
    maxHp: h.maxHp,
    restore: { loadout: { ...save.loadout }, selectedMission: save.selectedMission, activeEncounter: save.activeEncounter },
  };
}

export interface TrialCompletion {
  save: SaveState;
  ok: boolean;
  error?: 'unknown_trial' | 'goal_not_met' | 'already_completed' | 'weapon_not_owned';
  masteryGain: number;
  tokenGain: number;
  badge?: string;
  /** player-level XP paid (first completion only) */
  xp?: XpSummary;
}

/**
 * Record a trial victory. Grants the one-time reward and badge the first time the goal is met.
 * Idempotent: a completed trial returns the same save with error 'already_completed'.
 */
export function completeTrial(save: SaveState, id: string, runStats: RunStats): TrialCompletion {
  const t = byId.get(id);
  const none = { masteryGain: 0, tokenGain: 0 };
  if (!t) return { save, ok: false, error: 'unknown_trial', ...none };
  if (trialCompleted(save, id)) return { save, ok: false, error: 'already_completed', ...none };
  if (!save.ownedWeapons.includes(t.weaponId) || !getWeapon(t.weaponId)) return { save, ok: false, error: 'weapon_not_owned', ...none };
  if (!trialGoalMet(id, runStats)) return { save, ok: false, error: 'goal_not_met', ...none };
  const m = addMastery(save, t.weaponId, t.reward.mastery);
  const s: SaveState = { ...m.save, tokens: m.save.tokens + t.reward.tokens, entitlements: [...(save.entitlements ?? []), trialEntitlement(id)] };
  const xa = awardXp(s, xpForTrial());
  return { save: xa.save, ok: true, masteryGain: m.masteryGain, tokenGain: m.tokenGain + t.reward.tokens, badge: t.badge, xp: summaryOf(xa) };
}
