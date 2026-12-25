/**
 * IRONVALE: the unlock road. One ordered list of everything that opens as the campaign advances (menus, modes, heroes), so the
 * shell can reveal itself piece by piece and always answer "what opens next, and when?". Pure and deterministic: the conditions are
 * the same missions the features themselves check (core/run.ts, core/league.ts, core/challenges.ts, core/content/items.ts).
 *
 * Ceremonies: `freshUnlocks` lists what is open but not yet shown to the player; the UI marks each with the save flag `open:<id>`.
 * A save that was already past the opening missions before this list existed is settled silently (`settleOldSave`).
 */
import type { SaveState } from './types';
import { CHAPTERS, MISSIONS, bossMissionId, getMission, isMissionCleared } from './content/campaign';
import { HEROES } from './content/items';
import { dayStateWin } from './xp';

export type UnlockKind = 'menu' | 'mode' | 'hero';
export interface UnlockDef {
  id: string;
  kind: UnlockKind;
  name: string;
  /** one short line: why it is worth opening */
  line: string;
  /** opens when this mission is cleared */
  mission: string;
  /** nav tab or pushed screen it leads to */
  route?: { tab?: 'home' | 'campaign' | 'armory' | 'heroes' | 'journal'; push?: string; params?: Record<string, unknown> };
}
export interface UnlockView extends UnlockDef {
  open: boolean;
  /** missions still to clear before it opens (0 when open) */
  left: number;
  /** "Clear 1-3" / "Beat Bell Tyrant" */
  when: string;
}

const heroRows: UnlockDef[] = HEROES.filter((x) => x.unlockChapter > 0).map((x) => ({
  id: `hero.${x.id}`, kind: 'hero', name: x.name, line: x.identity, mission: bossMissionId(x.unlockChapter), route: { tab: 'heroes' },
}));

const ORDER = new Map(MISSIONS.map((m, i) => [m.id, i]));
const orderOf = (id: string): number => ORDER.get(id) ?? 999;

/** The road, in the order things open. */
export const UNLOCKS: readonly UnlockDef[] = ([
  { id: 'armory', kind: 'menu', name: 'Armory', line: 'Try new weapons and level them', mission: 'c1m1', route: { tab: 'armory' } },
  { id: 'journal', kind: 'menu', name: 'Journal', line: 'Contracts, feats and records', mission: 'c1m2', route: { tab: 'journal' } },
  { id: 'heroes', kind: 'menu', name: 'Heroes', line: 'Skins, abilities and hero ranks', mission: 'c1m3', route: { tab: 'heroes' } },
  { id: 'belfry', kind: 'mode', name: 'The Belfry', line: 'Climb 12 floors, pick a boon after each', mission: 'c1m8', route: { push: 'climb' } },
  { id: 'bosses', kind: 'mode', name: 'Boss Challenges', line: 'Fight bosses again for rare rewards', mission: 'c1m8', route: { tab: 'campaign' } },
  { id: 'forge', kind: 'mode', name: 'The Forge', line: 'Socket runes and strike them stronger', mission: 'c1m8', route: { push: 'forge' } },
  { id: 'league', kind: 'mode', name: 'Proving Grounds', line: 'Duel rivals, climb the weekly ranks', mission: 'c2m8', route: { push: 'league' } },
  ...heroRows,
] as UnlockDef[]).sort((a, b) => orderOf(a.mission) - orderOf(b.mission));

type Prog = Pick<SaveState, 'progress'>;
export const unlockOpen = (save: Prog, id: string): boolean => {
  const u = UNLOCKS.find((x) => x.id === id);
  return !u || isMissionCleared(save, u.mission);
};

export function unlockWhen(missionId: string): string {
  const m = getMission(missionId);
  if (!m) return '';
  return m.index === 8 ? `Beat ${CHAPTERS[m.chapter - 1]?.boss ?? 'the boss'}` : `Win ${m.chapter}-${m.index}`;
}

/** Missions of the chain up to and including `id` that are not cleared yet. */
export const missionsLeft = (save: Prog, id: string): number =>
  MISSIONS.slice(0, orderOf(id) + 1).filter((m) => !isMissionCleared(save, m.id)).length;

export function unlockRoad(save: Prog): UnlockView[] {
  return UNLOCKS.map((u) => {
    const open = isMissionCleared(save, u.mission);
    return { ...u, open, left: open ? 0 : missionsLeft(save, u.mission), when: unlockWhen(u.mission) };
  });
}

/** What opens next (the nearest closed entry), or null once everything is open. */
export function nextUnlock(save: Prog): UnlockView | null {
  return unlockRoad(save).find((u) => !u.open) ?? null;
}

const flag = (id: string) => `open:${id}`;
/** Open menus the player has not been shown yet (modes and heroes have their own announcements). */
export function freshUnlocks(save: Pick<SaveState, 'progress' | 'flags'>): UnlockView[] {
  return unlockRoad(save).filter((u) => u.kind === 'menu' && u.open && !save.flags[flag(u.id)]);
}
export function markUnlocksSeen(save: SaveState, ids: readonly string[]): SaveState {
  if (!ids.some((i) => !save.flags[flag(i)])) return save;
  const flags = { ...save.flags };
  for (const i of ids) flags[flag(i)] = true;
  return { ...save, flags };
}
/** A save from before the road existed (well past the opening missions, nothing marked): everything it has is old news. */
export function settleOldSave(save: SaveState): SaveState {
  const cleared = Object.values(save.progress ?? {}).filter((p) => p?.cleared).length;
  if (cleared < 5 || Object.keys(save.flags).some((k) => k.startsWith('open:'))) return save;
  return markUnlocksSeen(save, UNLOCKS.filter((u) => isMissionCleared(save, u.mission)).map((u) => u.id));
}

/** True while today's first-win XP bonus is still to be earned. */
export const firstWinReady = (save: SaveState, nowMs: number): boolean => !dayStateWin(save, nowMs);
