/**
 * IRONVALE — progress events and chapter contracts (shared contract; owned by the progression workstream).
 * The combat screen only *emits* events; every rule lives here. Pure and immutable.
 *
 * Events
 *  - Event ids are unique per real occurrence: `${txId}:${encounterIndex}:${...}`. The first two segments
 *    form the run key (one encounter attempt); the first segment is the mission transaction.
 *    `encounterProgressEvents()` builds a correct batch from a RunStats tally.
 *  - Recording is idempotent by id: an id already in `save.contracts.seen` is ignored, so pause, reload
 *    and re-emission can never double count.
 *  - Emit one batch per encounter end (won or lost), BEFORE completeMission/failMission for that tx.
 *  - Practice and trials never advance contracts: events flagged `practice`, or whose missionId is not
 *    a campaign mission, are ignored.
 *  - The seen-id store is bounded: ids of missions already closed (txId in claimedTx) are pruned once
 *    more than SEEN_TX_KEEP newer closed missions exist. A closed mission has no active encounter, so
 *    the combat screen cannot re-emit its events.
 *
 * Contracts
 *  - Three persistent tasks per chapter with stable ids (`c1.twin_win`, ...). Tasks of every discovered
 *    chapter (chapter <= highest unlocked) accept progress; there are no calendar resets, no rerolls.
 *  - 'cumulative' tasks add every matching event immediately; committed progress survives defeat.
 *  - 'single' tasks count matching events within one encounter (run key) and complete only when that
 *    encounter's `encounter_won` event arrives with the count at or above the target.
 *  - Rewards are one-time: claiming records the versioned entitlement `contract.<id>.v1`.
 */
import { noteFeatProgress } from './feat_stats';
import type { ContractSave, HeroId, RunStats, SaveState, WeaponFamily, WeaponId } from './types';
import { CONTRACT_REWARDS, SEEN_TX_KEEP, type ContractReward } from './balance';
import { getMission, highestUnlockedChapter, chapterOf, frontierMission } from './content/campaign';
import { getSkin, getWeapon } from './content/items';
import { awardItem, makeChest } from './chest';
import { awardXp, summaryOf, xpForContract, type XpSummary } from './xp';

export type ProgressEventKind =
  | 'encounter_won'
  | 'encounter_lost'
  | 'mission_won'
  | 'boss_won'
  | 'strike'        // grade carried in `grade`
  | 'guard'         // one per defense pulse, grade carried in `grade`
  | 'armor_break'
  | 'multi_clear'   // lines carried in `value`
  | 'ability_used';

export interface ProgressEvent {
  /** globally unique, stable id for this occurrence */
  id: string;
  kind: ProgressEventKind;
  missionId: string;
  chapter: number;
  weapon: WeaponId;
  hero: HeroId;
  grade?: 'miss' | 'good' | 'perfect';
  value?: number;
  /** practice/trial events are ignored (the combat screen should not emit them at all). */
  practice?: boolean;
}

// ---------------------------------------------------------------- definitions

export type ContractMode = 'cumulative' | 'single';

export interface ContractMatch {
  kind: ProgressEventKind;
  /** strike/guard: minimum grade ('good' accepts Good or Perfect). */
  grade?: 'good' | 'perfect';
  /** weapon family equipped when the event happened. */
  family?: WeaponFamily;
  /** multi_clear: minimum lines. */
  minValue?: number;
}

export interface ContractDef {
  id: string;
  chapter: number;
  title: string;
  /** player-facing task text; states whether progress adds up or must happen in one fight. */
  text: string;
  mode: ContractMode;
  target: number;
  match: ContractMatch;
  reward: ContractReward;
}

type Raw = Omit<ContractDef, 'reward' | 'text'> & { task: string };
const RAW: Raw[] = [
  { id: 'c1.twin_win', chapter: 1, title: 'Twin Wins', task: 'Win 3 fights with twin blades', mode: 'cumulative', target: 3, match: { kind: 'encounter_won', family: 'twin' } },
  { id: 'c1.good_guards3', chapter: 1, title: 'Iron Guard', task: 'Make 3 Good or Perfect guards', mode: 'single', target: 3, match: { kind: 'guard', grade: 'good' } },
  { id: 'c1.armor_break', chapter: 1, title: 'Crack the Plate', task: 'Break enemy armor 4 times', mode: 'cumulative', target: 4, match: { kind: 'armor_break' } },
  { id: 'c2.perfect_strikes', chapter: 2, title: 'True Cuts', task: 'Land 4 Perfect strikes', mode: 'cumulative', target: 4, match: { kind: 'strike', grade: 'perfect' } },
  { id: 'c2.multi_clear', chapter: 2, title: 'Double Sweep', task: 'Clear 2 or more lines with a single piece', mode: 'single', target: 1, match: { kind: 'multi_clear', minValue: 2 } },
  { id: 'c2.hammer_win', chapter: 2, title: 'Forge Work', task: 'Win 3 fights with a hammer', mode: 'cumulative', target: 3, match: { kind: 'encounter_won', family: 'hammer' } },
  { id: 'c3.perfect_guards', chapter: 3, title: 'Read the Tide', task: 'Make 3 Perfect guards', mode: 'cumulative', target: 3, match: { kind: 'guard', grade: 'perfect' } },
  { id: 'c3.good_guards5', chapter: 3, title: 'Harbor Wall', task: 'Make 5 Good or Perfect guards', mode: 'single', target: 5, match: { kind: 'guard', grade: 'good' } },
  { id: 'c3.spear_win', chapter: 3, title: 'Pike Line', task: 'Win 3 fights with a spear', mode: 'cumulative', target: 3, match: { kind: 'encounter_won', family: 'spear' } },
  { id: 'c4.ability', chapter: 4, title: 'Hero\'s Call', task: 'Use your hero ability 5 times', mode: 'cumulative', target: 5, match: { kind: 'ability_used' } },
  { id: 'c4.three_line', chapter: 4, title: 'Lantern Sweep', task: 'Clear 3 or more lines with a single piece', mode: 'single', target: 1, match: { kind: 'multi_clear', minValue: 3 } },
  { id: 'c4.armor_run', chapter: 4, title: 'Shell Breaker', task: 'Break enemy armor 2 times', mode: 'single', target: 2, match: { kind: 'armor_break' } },
  { id: 'c5.multi_clears', chapter: 5, title: 'Bellows Rhythm', task: 'Clear 2 or more lines with one piece 6 times', mode: 'cumulative', target: 6, match: { kind: 'multi_clear', minValue: 2 } },
  { id: 'c5.perfect_strikes3', chapter: 5, title: 'White Heat', task: 'Land 3 Perfect strikes', mode: 'single', target: 3, match: { kind: 'strike', grade: 'perfect' } },
  { id: 'c5.hammer_win', chapter: 5, title: 'Anvil Song', task: 'Win 4 fights with a hammer', mode: 'cumulative', target: 4, match: { kind: 'encounter_won', family: 'hammer' } },
  { id: 'c6.good_guards', chapter: 6, title: 'Glass Guard', task: 'Make 12 Good or Perfect guards', mode: 'cumulative', target: 12, match: { kind: 'guard', grade: 'good' } },
  { id: 'c6.perfect_guards2', chapter: 6, title: 'Mirror Parry', task: 'Make 2 Perfect guards', mode: 'single', target: 2, match: { kind: 'guard', grade: 'perfect' } },
  { id: 'c6.greatsword_win', chapter: 6, title: 'Long Edge', task: 'Win 4 fights with a greatsword', mode: 'cumulative', target: 4, match: { kind: 'encounter_won', family: 'greatsword' } },
  { id: 'c7.ability_run', chapter: 7, title: 'Keeper\'s Patience', task: 'Use your hero ability 2 times', mode: 'single', target: 2, match: { kind: 'ability_used' } },
  { id: 'c7.armor_break', chapter: 7, title: 'Bars and Plate', task: 'Break enemy armor 6 times', mode: 'cumulative', target: 6, match: { kind: 'armor_break' } },
  { id: 'c7.twin_win', chapter: 7, title: 'Fang and Claw', task: 'Win 4 fights with twin blades', mode: 'cumulative', target: 4, match: { kind: 'encounter_won', family: 'twin' } },
  { id: 'c8.perfect_guards', chapter: 8, title: 'Storm Ear', task: 'Make 6 Perfect guards', mode: 'cumulative', target: 6, match: { kind: 'guard', grade: 'perfect' } },
  { id: 'c8.good_guards6', chapter: 8, title: 'Belfry Wall', task: 'Make 6 Good or Perfect guards', mode: 'single', target: 6, match: { kind: 'guard', grade: 'good' } },
  { id: 'c8.boss_hammer', chapter: 8, title: 'Ring the Bell', task: 'Defeat a chapter boss with a hammer', mode: 'cumulative', target: 1, match: { kind: 'boss_won', family: 'hammer' } },
  { id: 'c9.multi_run', chapter: 9, title: 'Court Dance', task: 'Clear 2 or more lines with one piece 3 times', mode: 'single', target: 3, match: { kind: 'multi_clear', minValue: 2 } },
  { id: 'c9.perfect_strikes', chapter: 9, title: 'Knife\'s Edge', task: 'Land 8 Perfect strikes', mode: 'cumulative', target: 8, match: { kind: 'strike', grade: 'perfect' } },
  { id: 'c9.spear_win', chapter: 9, title: 'Royal Lance', task: 'Win 4 fights with a spear', mode: 'cumulative', target: 4, match: { kind: 'encounter_won', family: 'spear' } },
  { id: 'c10.boss_wins', chapter: 10, title: 'Crownbreaker', task: 'Defeat 3 chapter bosses', mode: 'cumulative', target: 3, match: { kind: 'boss_won' } },
  { id: 'c10.perfect_guards4', chapter: 10, title: 'Unbroken', task: 'Make 4 Perfect guards', mode: 'single', target: 4, match: { kind: 'guard', grade: 'perfect' } },
  { id: 'c10.twin_win', chapter: 10, title: 'Last Duel', task: 'Win 5 fights with twin blades', mode: 'cumulative', target: 5, match: { kind: 'encounter_won', family: 'twin' } },
  { id: 'c11.barrier_break', chapter: 11, title: 'Thaw the Forge', task: 'Break enemy armor 8 times', mode: 'cumulative', target: 8, match: { kind: 'armor_break' } },
  { id: 'c11.perfect_guards5', chapter: 11, title: 'Glacier Wall', task: 'Make 5 Perfect guards', mode: 'single', target: 5, match: { kind: 'guard', grade: 'perfect' } },
  { id: 'c11.bow_win', chapter: 11, title: 'Frost Arrow', task: 'Win 4 fights with a bow', mode: 'cumulative', target: 4, match: { kind: 'encounter_won', family: 'bow' } },
];

export const CONTRACTS: readonly ContractDef[] = RAW.map(({ task, ...r }) => ({
  ...r,
  text: r.mode === 'single' ? `${task} in one fight.` : `${task}. Progress adds up across missions.`,
  reward: CONTRACT_REWARDS[r.id],
}));
const byId = new Map(CONTRACTS.map((c) => [c.id, c]));

export function getContract(id: string): ContractDef | undefined { return byId.get(id); }
export function chapterContracts(chapter: number): ContractDef[] { return CONTRACTS.filter((c) => c.chapter === chapter); }
export const contractEntitlement = (id: string) => `contract.${id}.v1`;

export function emptyContractSave(): ContractSave { return { progress: {}, runs: {}, seen: {} }; }

// ---------------------------------------------------------------- status

export type ContractStatus = 'locked' | 'active' | 'complete' | 'claimed';

export interface ContractView {
  def: ContractDef;
  status: ContractStatus;
  progress: number;
  target: number;
  /** best single-run count of an encounter still in progress (single-run tasks only). */
  runBest: number;
}

export function contractView(save: SaveState, id: string): ContractView | null {
  const def = byId.get(id);
  if (!def) return null;
  const cs = save.contracts ?? emptyContractSave();
  const progress = Math.min(def.target, cs.progress[id] ?? 0);
  let runBest = 0;
  if (def.mode === 'single') for (const r of Object.values(cs.runs)) runBest = Math.max(runBest, r[id] ?? 0);
  const status: ContractStatus = save.entitlements?.includes(contractEntitlement(id))
    ? 'claimed'
    : progress >= def.target
      ? 'complete'
      : def.chapter > highestUnlockedChapter(save) ? 'locked' : 'active';
  return { def, status, progress, target: def.target, runBest };
}

/** Chapter whose contracts are shown first: the chapter of the campaign frontier. */
export function currentContractChapter(save: Pick<SaveState, 'progress'>): number {
  return chapterOf(frontierMission(save)) || 1;
}

/** The three contracts of a chapter, in authored order (never rerolled). */
export function contractsForChapter(save: SaveState, chapter: number): ContractView[] {
  return chapterContracts(chapter).map((c) => contractView(save, c.id)!);
}

/** Completed but unclaimed contracts across every chapter. */
export function claimableContracts(save: SaveState): ContractView[] {
  return CONTRACTS.map((c) => contractView(save, c.id)!).filter((v) => v.status === 'complete');
}

/**
 * The single contract the Home strip should show: a claimable one first, otherwise the current
 * chapter's active task closest to completion (authored order breaks ties). Null when all are claimed.
 */
export function nextContract(save: SaveState): ContractView | null {
  const claim = claimableContracts(save);
  if (claim.length) return claim[0];
  const ch = currentContractChapter(save);
  for (const c of [ch, ...Array.from({ length: 10 }, (_, i) => i + 1).filter((x) => x !== ch && x <= highestUnlockedChapter(save))]) {
    const active = contractsForChapter(save, c).filter((v) => v.status === 'active');
    if (active.length) {
      return active.slice().sort((a, b) => (Math.max(b.progress, b.runBest) / b.target) - (Math.max(a.progress, a.runBest) / a.target))[0];
    }
  }
  return null;
}

// ---------------------------------------------------------------- recording

function matches(m: ContractMatch, ev: ProgressEvent): boolean {
  if (m.kind !== ev.kind) return false;
  if (m.grade === 'perfect' && ev.grade !== 'perfect') return false;
  if (m.grade === 'good' && ev.grade !== 'good' && ev.grade !== 'perfect') return false;
  if (m.family && getWeapon(ev.weapon)?.family !== m.family) return false;
  if (m.minValue !== undefined && (ev.value ?? 0) < m.minValue) return false;
  return true;
}

const txOf = (id: string) => id.split(':')[0];
const runOf = (id: string) => { const p = id.split(':'); return p.length >= 2 ? `${p[0]}:${p[1]}` : p[0]; };
const txNum = (tx: string) => { const m = /(\d+)$/.exec(tx); return m ? Number(m[1]) : 0; };

/** Apply events (idempotent by id). Returns the same object when nothing changes. */
export function recordProgressEvents(save: SaveState, events: readonly ProgressEvent[]): SaveState {
  const cs0 = save.contracts ?? emptyContractSave();
  const seen: Record<string, string[]> = { ...cs0.seen };
  const progress = { ...cs0.progress };
  const runs: Record<string, Record<string, number>> = { ...cs0.runs };
  const discovered = highestUnlockedChapter(save);
  const live = CONTRACTS.filter((c) => c.chapter <= discovered);
  let changed = false;
  const fresh: ProgressEvent[] = [];
  const batchIds = new Set<string>();
  for (const ev of events) {
    if (!ev || typeof ev.id !== 'string' || !ev.id || ev.practice) continue;
    if (!getMission(ev.missionId)) continue;
    const tx = txOf(ev.id);
    if (batchIds.has(ev.id) || seen[tx]?.includes(ev.id)) continue;
    batchIds.add(ev.id);
    seen[tx] = [...(seen[tx] ?? []), ev.id];
    fresh.push(ev);
    changed = true;
  }
  if (!changed) return save;

  // Pass 1: counting events.
  for (const ev of fresh) {
    if (ev.kind === 'encounter_lost') continue;
    for (const c of live) {
      if ((progress[c.id] ?? 0) >= c.target || !matches(c.match, ev)) continue;
      if (c.mode === 'cumulative') progress[c.id] = Math.min(c.target, (progress[c.id] ?? 0) + 1);
      else {
        const rk = runOf(ev.id);
        const run = { ...(runs[rk] ?? {}) };
        run[c.id] = (run[c.id] ?? 0) + 1;
        runs[rk] = run;
      }
    }
  }
  // Pass 2: encounter ends settle single-run tasks and drop that run's counters.
  for (const ev of fresh) {
    if (ev.kind !== 'encounter_won' && ev.kind !== 'encounter_lost') continue;
    const rk = runOf(ev.id);
    if (ev.kind === 'encounter_won') {
      for (const c of live) {
        if (c.mode !== 'single' || (progress[c.id] ?? 0) >= c.target) continue;
        if ((runs[rk]?.[c.id] ?? 0) >= c.target) progress[c.id] = c.target;
      }
    }
    delete runs[rk];
  }

  // Bound the stores: closed missions beyond the newest SEEN_TX_KEEP lose their ids and run counters.
  const closed = Object.keys(seen).filter((tx) => save.claimedTx.includes(tx)).sort((a, b) => txNum(b) - txNum(a));
  for (const tx of closed.slice(SEEN_TX_KEEP)) delete seen[tx];
  for (const rk of Object.keys(runs)) if (save.claimedTx.includes(txOf(rk))) delete runs[rk];

  // Feats lifetime counters (core/feat_stats.ts) take the same fresh, de-duplicated events.
  return noteFeatProgress({ ...save, contracts: { progress, runs, seen } }, fresh);
}

/**
 * Build one encounter's event batch from its RunStats tally (deterministic ids, so re-emitting the
 * same tally is a no-op). Call at encounter end, won or lost, for campaign missions only.
 */
export function encounterProgressEvents(
  meta: { txId: string; encounterIndex: number; missionId: string; weapon: WeaponId; hero: HeroId; missionWon?: boolean },
  stats: RunStats,
): ProgressEvent[] {
  const m = getMission(meta.missionId);
  if (!m) return [];
  const base = { missionId: meta.missionId, chapter: m.chapter, weapon: meta.weapon, hero: meta.hero };
  const pre = `${meta.txId}:${meta.encounterIndex}`;
  const out: ProgressEvent[] = [];
  const rep = (n: number, kind: ProgressEventKind, extra: Partial<ProgressEvent> = {}, tag: string = kind) => {
    for (let i = 0; i < Math.max(0, n | 0); i++) out.push({ id: `${pre}:${tag}:${i}`, kind, ...base, ...extra });
  };
  rep(stats.perfectStrikes, 'strike', { grade: 'perfect' }, 'strike_p');
  rep(stats.goodStrikes ?? 0, 'strike', { grade: 'good' }, 'strike_g');
  rep(stats.perfectGuards, 'guard', { grade: 'perfect' }, 'guard_p');
  rep(Math.max(0, stats.goodGuards - stats.perfectGuards), 'guard', { grade: 'good' }, 'guard_g');
  rep(stats.armorBreaks, 'armor_break');
  const multi = Math.max(stats.multiClears ?? 0, stats.maxLinesOnePlacement >= 2 ? 1 : 0);
  for (let i = 0; i < multi; i++) {
    out.push({ id: `${pre}:multi_clear:${i}`, kind: 'multi_clear', ...base, value: i === 0 ? stats.maxLinesOnePlacement : 2 });
  }
  rep(stats.abilityUses ?? 0, 'ability_used');
  if (stats.won) {
    out.push({ id: `${pre}:encounter_won`, kind: 'encounter_won', ...base });
    if (meta.missionWon) {
      out.push({ id: `${pre}:mission_won`, kind: 'mission_won', ...base });
      if (m.kind === 'boss') out.push({ id: `${pre}:boss_won`, kind: 'boss_won', ...base });
    }
  } else {
    out.push({ id: `${pre}:encounter_lost`, kind: 'encounter_lost', ...base });
  }
  return out;
}

/**
 * Events for an encounter that is being abandoned (Save & Exit, then another mission started): the
 * persisted per-encounter tally (`activeEncounter.progressTally`) becomes the same batch the combat screen
 * would emit, with the same ids (`${txId}:${enc}:${attempt * 1000 + n}`), so anything already emitted is
 * not counted twice. A final `encounter_lost` drops that run's single-fight counters (F-25).
 */
export function abandonProgressEvents(ae: SaveState['activeEncounter']): ProgressEvent[] {
  if (!ae || ae.practice) return [];
  const m = getMission(ae.missionId);
  const t = ae.progressTally;
  if (!m) return [];
  const base = { missionId: m.id, chapter: m.chapter, weapon: ae.combat.weapon, hero: ae.combat.hero };
  const out: ProgressEvent[] = [];
  const enc = t && t.enc === ae.encounterIndex ? t : null;
  let seq = (enc?.attempt ?? 0) * 1000;
  const push = (kind: ProgressEventKind, extra: Partial<ProgressEvent> = {}) => out.push({ id: `${ae.txId}:${ae.encounterIndex}:${seq++}`, kind, ...base, ...extra });
  if (enc) {
    for (const g of enc.strikes) push('strike', { grade: g });
    for (const g of enc.guards) push('guard', { grade: g });
    for (let i = 0; i < enc.armorBreaks; i++) push('armor_break');
    for (const n of enc.multiClears) push('multi_clear', { value: n });
    for (let i = 0; i < enc.abilities; i++) push('ability_used');
  }
  out.push({ id: `${ae.txId}:${ae.encounterIndex}:abandoned`, kind: 'encounter_lost', ...base });
  return out;
}

// ---------------------------------------------------------------- claiming

export interface ClaimResult {
  save: SaveState;
  ok: boolean;
  error?: 'unknown_contract' | 'not_complete' | 'already_claimed';
  /** what was granted */
  granted?: { kind: 'tokens'; amount: number } | { kind: 'chest'; chestId: string } | { kind: 'skin'; id: string } ;
  /** player-level XP paid for the claim (once: the claim entitlement makes a second claim a no-op) */
  xp?: XpSummary;
}

/** Claim a completed contract's one-time reward. Idempotent: a second claim changes nothing. */
export function claimContract(save: SaveState, id: string): ClaimResult {
  const v = contractView(save, id);
  if (!v) return { save, ok: false, error: 'unknown_contract' };
  if (v.status === 'claimed') return { save, ok: false, error: 'already_claimed' };
  if (v.status !== 'complete') return { save, ok: false, error: 'not_complete' };
  let s: SaveState = { ...save, entitlements: [...(save.entitlements ?? []), contractEntitlement(id)] };
  const r = v.def.reward;
  let granted: ClaimResult['granted'];
  if (r.kind === 'tokens') {
    s = { ...s, tokens: s.tokens + r.amount };
    granted = { kind: 'tokens', amount: r.amount };
  } else if (r.kind === 'chest') {
    const chestId = `chest_contract_${id.replace('.', '_')}`;
    if (!s.chests.some((c) => c.id === chestId)) s = { ...s, chests: [...s.chests, makeChest(s, chestId, Math.min(v.def.chapter, highestUnlockedChapter(s)), `contract:${id}`)] };
    granted = { kind: 'chest', chestId };
  } else {
    const skin = getSkin(r.id);
    const heroOk = !!skin && s.unlockedHeroes.includes(skin.hero as HeroId);
    if (skin && heroOk && !s.ownedSkins.includes(r.id)) {
      s = awardItem(s, r.id).save;
      granted = { kind: 'skin', id: r.id };
    } else {
      s = { ...s, tokens: s.tokens + r.fallbackTokens };
      granted = { kind: 'tokens', amount: r.fallbackTokens };
    }
  }
  const xa = awardXp(s, xpForContract(v.def.chapter));
  return { save: xa.save, ok: true, granted, xp: summaryOf(xa) };
}

/** Player-facing reward label, e.g. 'Victory Chest', '15 tokens', 'Wayfarer skin'. */
export function rewardLabel(save: SaveState, r: ContractReward): string {
  if (r.kind === 'tokens') return `${r.amount} tokens`;
  if (r.kind === 'chest') return 'Victory Chest';
  const skin = getSkin(r.id);
  if (!skin) return `${r.fallbackTokens} tokens`;
  if (save.ownedSkins.includes(r.id) || !save.unlockedHeroes.includes(skin.hero as HeroId)) return `${r.fallbackTokens} tokens`;
  return `${skin.name} skin`;
}
