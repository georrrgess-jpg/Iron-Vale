/**
 * Shell-side adapters for the master-update core contracts (docs/OVERHAUL_PLAN.md, "Shared contracts").
 *
 * `src/core/challenges.ts` and `pursuitTiers()` are written by the content workstream in parallel. The UI
 * codes against the contract signatures and resolves the real implementation at build time through
 * `import.meta.glob` (an empty match when the file does not exist yet). When a core export is missing, a
 * local stand-in with the same signature is used; the stand-ins only read the save, never write it.
 */
import type { SaveState } from '../core/types';
import { CHAPTERS, getMission, isMissionCleared, highestUnlockedChapter } from '../core/content/campaign';
import { WEAPONS, SKINS } from '../core/content/items';
import { chapterStars, pursuitInfo } from '../core/progression';
import { nextContract, contractsForChapter, currentContractChapter } from '../core/contracts';

// ---------------------------------------------------------------- contract types
export interface Reward { kind: string; id?: string; amount?: number }
export interface ChallengeDef {
  id: string;
  bossMissionId: string;
  title: string;
  lesson: string;
  ruleCard: string[];
  loadout: { hero: string; weapon: string; skin?: string; maxHp: number };
  masteryGoal: { text: string };
  firstClearReward: Reward[];
  masteryReward: { kind: 'crest' | 'skin'; id: string };
}
export interface ChallengeRecord { cleared: boolean; mastered: boolean; bestTurns?: number; bestHp?: number }
export interface Goal {
  /** 'Next' | 'This chapter' | 'Collection' (optional until every core build supplies it) */
  tier?: 'Next' | 'This chapter' | 'Collection'; title: string; detail: string; progress: [number, number];
  /** what progress counts ('stars', 'challenges', ...) and what finishing pays, when core supplies them */
  unit?: string; reward?: string;
  action?: { label: string; route: string; params?: Record<string, unknown> };
}
export interface PursuitTiers { short: Goal; chapter: Goal; long: Goal }

type ChallengesModule = {
  CHALLENGES: ChallengeDef[];
  challengeUnlocked: (save: SaveState, id: string) => boolean;
  challengeLockText: (id: string) => string;
  challengeRecord: (save: SaveState, id: string) => ChallengeRecord;
};
const found = import.meta.glob('../core/{challenges,pursuit,progression}.ts', { eager: true }) as Record<string, Record<string, unknown>>;
const chalMod = found['../core/challenges.ts'] as Partial<ChallengesModule> | undefined;
const tiersFn = (Object.values(found).map((m) => m.pursuitTiers).find((f) => typeof f === 'function')) as ((s: SaveState) => PursuitTiers) | undefined;

/** True when the real core module is in the build (false = local stand-in data). */
export const challengesLive = !!chalMod?.CHALLENGES;

// ---------------------------------------------------------------- stand-in (matches the contract)
const STAND_IN: ChallengeDef[] = [
  { id: 'chal_bell', bossMissionId: 'c1m8', title: 'Bell challenge', lesson: 'Plan an armor break',
    ruleCard: ['The boss starts armored.', 'Break its armor with a multi-line clear before its heavy swing.'],
    loadout: { hero: 'garrick', weapon: 'gatekeeper', maxHp: 100 }, masteryGoal: { text: 'Win in 10 turns or fewer.' },
    firstClearReward: [{ kind: 'weapon', id: 'wardens_edge' }], masteryReward: { kind: 'crest', id: 'crest_bell' } },
  { id: 'chal_briar', bossMissionId: 'c2m8', title: 'Briar challenge', lesson: 'Clear a row and a column at once',
    ruleCard: ['Clearing a row and a column with one piece adds Attack.'],
    loadout: { hero: 'garrick', weapon: 'gatekeeper', maxHp: 100 }, masteryGoal: { text: 'Make 3 row-and-column clears.' },
    firstClearReward: [{ kind: 'chest' }], masteryReward: { kind: 'crest', id: 'crest_briar' } },
  { id: 'chal_anchor', bossMissionId: 'c3m8', title: 'Anchor challenge', lesson: 'Guard each hit in sequence',
    ruleCard: ['Multi-hit attacks: guard each pulse separately.'],
    loadout: { hero: 'garrick', weapon: 'gatekeeper', maxHp: 100 }, masteryGoal: { text: 'Land 6 Good-or-better guards.' },
    firstClearReward: [{ kind: 'chest' }], masteryReward: { kind: 'crest', id: 'crest_anchor' } },
];

export const CHALLENGE_LIST: ChallengeDef[] = chalMod?.CHALLENGES ?? STAND_IN;

export function challengeUnlocked(save: SaveState, id: string): boolean {
  if (chalMod?.challengeUnlocked) return chalMod.challengeUnlocked(save, id);
  const c = CHALLENGE_LIST.find((x) => x.id === id);
  return !!c && isMissionCleared(save, c.bossMissionId);
}
export function challengeLockText(id: string): string {
  if (chalMod?.challengeLockText) return chalMod.challengeLockText(id);
  const c = CHALLENGE_LIST.find((x) => x.id === id);
  const m = c ? getMission(c.bossMissionId) : undefined;
  return m ? `Defeat ${CHAPTERS[m.chapter - 1].boss} (${m.chapter}-${m.index}) to unlock` : 'Locked';
}
export function challengeRecord(save: SaveState, id: string): ChallengeRecord {
  if (chalMod?.challengeRecord) return chalMod.challengeRecord(save, id);
  const r = save.challenges?.[id];
  return { cleared: !!r?.cleared, mastered: !!r?.mastered, bestTurns: r?.bestTurns, bestHp: r?.bestHp };
}
/** The panel exists after chapter 1 (its boss) is cleared. */
export function challengePanelOpen(save: SaveState): boolean {
  return isMissionCleared(save, 'c1m8');
}

// ---------------------------------------------------------------- pursuit tiers
const tiersMemo = new WeakMap<SaveState, PursuitTiers>();
/** Memoised per save object: the strip and the Journal read it on every show, the save only changes on commit. */
export function pursuitTiers(save: SaveState): PursuitTiers {
  const hit = tiersMemo.get(save);
  if (hit) return hit;
  const v = computeTiers(save);
  tiersMemo.set(save, v);
  return v;
}
function computeTiers(save: SaveState): PursuitTiers {
  if (tiersFn) { try { return tiersFn(save); } catch { /* fall through to the stand-in */ } }
  // short: the next contract, else the selected pursuit
  const c = nextContract(save);
  const p = pursuitInfo(save);
  const short: Goal = c
    ? { title: c.def.title, detail: c.status === 'complete' ? 'Ready to claim' : c.def.text,
      progress: [Math.min(c.target, Math.max(c.progress, c.def.mode === 'single' ? c.runBest : 0)), c.target],
      action: { label: c.status === 'complete' ? 'Claim' : 'View', route: 'journal', params: { tab: 'contracts' } } }
    : { title: p.name, detail: p.unlockText ?? p.source, progress: [p.owned ? 1 : 0, 1], action: { label: 'View', route: 'journal', params: { tab: 'pursuit' } } };
  // chapter: stars of the current chapter, plus its contracts
  const ch = Math.min(currentContractChapter(save), highestUnlockedChapter(save));
  const stars = chapterStars(save, ch);
  const done = contractsForChapter(save, ch).filter((v) => v.status === 'claimed').length;
  const chapter: Goal = { title: 'Earn stars', detail: `${CHAPTERS[ch - 1].region} · ${done}/3 contracts claimed`, progress: [stars, 24],
    action: { label: 'Play', route: 'campaign' } };
  // long: collection (weapons + skins) and crests
  const owned = save.ownedWeapons.length + save.ownedSkins.length;
  const total = WEAPONS.length + SKINS.length;
  const crests = save.crests?.length ?? 0;
  const long: Goal = { title: 'Collection', detail: `${crests}/3 boss crests`, progress: [owned, total], action: { label: 'Armory', route: 'armory' } };
  return { short, chapter, long };
}
