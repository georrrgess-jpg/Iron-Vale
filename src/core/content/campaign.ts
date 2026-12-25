/**
 * IRONVALE — campaign: 11 chapters x 8 missions = 88 missions (brief §8, §9, §16; chapter 11 "The Frostforge" added in
 * the Frostforge update).
 *
 * Mission ids: `c{chapter}m{index}` e.g. 'c1m1' .. 'c11m8'.
 * Per chapter: m1-m5 standard (two short encounters), m6-m7 challenge (two elite encounters),
 * m8 boss (one longer encounter, 2-3 phases).
 *
 * Unlock rule (documented, deliberately simple): the campaign is one linear chain.
 * 'c1m1' is always unlocked; every other mission unlocks when the previous mission in the chain
 * (nextMission order) has been cleared. Challenge missions therefore unlock after the chapter's
 * previous mission, and the next chapter's first mission unlocks after the boss. Replays are always
 * allowed for unlocked missions. Progression requires completion only; stars never gate.
 */
import type { EncounterDef, EnemyDef, MissionDef, SaveState, TileColor, WeaponFamily } from '../types';
import { C1_ASH_ACOLYTE, C1_ASH_INITIATE, C1_BELL_WARDEN, C1_CULTIST_TUTOR, C1_NOVICE_CULTIST, C1_SENTRY_RECRUIT, C1_SENTRY_TUTOR, C11_FORGE_SENTINEL, C11_FROST_ACOLYTE, PRACTICE_DUMMY, ROSTER, elite } from './enemies';
import { RECOMMENDED_LEVEL } from '../balance';
import type { HeroId } from '../types';

export interface ChapterMeta {
  id: number;
  region: string;
  boss: string;
  bossEnemyId: string;
  demand: string;
  /** Chrome tint of the chapter (picker stripe, brief header): Frostforge-safe cool tones with an ember or glacier accent, never violet or yellow. */
  theme: { primary: string; accent: string; mood: string };
  signatureWeapon: string;
  heroUnlock: HeroId | null;
  /** Frostforge: one player-facing line on what the chapter asks of you (the campaign brief card). */
  goal: string;
  /** Mode or feature that opens when the chapter boss falls (shown on the chapter brief), if any. */
  modeUnlock?: string;
  /** What this land teaches, in two or three words (chapter gallery, land-freed ceremony). */
  teach: string;
  /** Chapters without their own painted backdrops borrow another chapter's map and battle art with a CSS colour grade (none today: chapter 11
   * has its own backdrops recomposited from chapters 5 and 6, see scripts/recolor_frostforge.py `c11`). */
  art?: { chapter: number; filter: string };
}

export const CHAPTERS: readonly ChapterMeta[] = [
  { id: 1, region: 'Ashgate', boss: 'Bell Tyrant', bossEnemyId: 'c1_bell_tyrant', demand: 'Learn armor breaks and clearly announced heavy swings', theme: { primary: '#5B7A99', accent: '#FF8A4C', mood: 'slate dawn ward, leaning bell towers' }, signatureWeapon: 'bellbreaker', heroUnlock: 'bast', teach: 'Break armor', goal: 'Break armor to stop announced heavy swings.', modeUnlock: 'Belfry tower and the Iron Peal challenge' },
  { id: 2, region: 'Thorn Market', boss: 'Thornmother', bossEnemyId: 'c2_duchess_of_briars', demand: 'Choose when to clear marked thorn cells before their deadline', theme: { primary: '#4F8A6E', accent: '#FF8A4C', mood: 'overgrown rose bazaar, striped awnings' }, signatureWeapon: 'rosethorn_pike', heroUnlock: 'kite', teach: 'Clear thorns in time', goal: 'Clear marked thorn cells before their deadline.', modeUnlock: 'Proving Grounds league and the Crossed Thorns challenge' },
  { id: 3, region: 'Saltgrave', boss: 'Anchorjaw', bossEnemyId: 'c3_anchorjaw', demand: 'React to slow and fast single guard rhythms', theme: { primary: '#3F8FA8', accent: '#62D8FF', mood: 'foggy teal harbor, lantern-lit piers' }, signatureWeapon: 'anchorfall', heroUnlock: 'sable', teach: 'Slow and fast guards', goal: 'Read slow and fast guard rhythms.', modeUnlock: 'Double Tide boss challenge' },
  { id: 4, region: 'Lantern Marsh', boss: 'The Lantern Eater', bossEnemyId: 'c4_lantern_eater', demand: 'Plan around two clearly marked cells reserved for the next tray', theme: { primary: '#3E6E5F', accent: '#FF8A4C', mood: 'night swamp, floating lantern lights' }, signatureWeapon: 'lantern_lance', heroUnlock: 'vela', teach: 'Play around blocked tiles', goal: 'Plan around cells the foe reserves for the next tray.' },
  { id: 5, region: 'Foundry', boss: 'Furnace King', bossEnemyId: 'c5_furnace_king', demand: 'Alternate shielded and exposed turns', theme: { primary: '#8A4A36', accent: '#FF8A4C', mood: 'glowing forges, ember haze' }, signatureWeapon: 'kingsforge', heroUnlock: null, teach: 'Wait out the shield', goal: 'Save big clears for exposed turns.' },
  { id: 6, region: 'Glass Peaks', boss: 'Mirror Knight', bossEnemyId: 'c6_mirror_knight', demand: 'Read two-hit attacks and separate guard inputs', theme: { primary: '#7FB8DE', accent: '#62D8FF', mood: 'crystal mountains, glacier light' }, signatureWeapon: 'mirrorbrand', heroUnlock: 'brann', teach: 'Guard twice', goal: 'Guard each pulse of two-hit attacks.' },
  { id: 7, region: 'Menagerie', boss: 'Crownmaw', bossEnemyId: 'c7_crownmaw', demand: 'Save ability use for a telegraphed status attack', theme: { primary: '#7A6450', accent: '#FF8A4C', mood: 'abandoned royal zoo, rusted cages' }, signatureWeapon: 'crownmaw_fangs', heroUnlock: null, teach: 'Save your ability', goal: 'Keep your ability for telegraphed status attacks.' },
  { id: 8, region: 'Stormbell', boss: 'The Thunder Choir', bossEnemyId: 'c8_thunder_choir', demand: 'Handle alternating enemy rhythms across phases', theme: { primary: '#3B5F8F', accent: '#62D8FF', mood: 'rain-lashed bell tower, lightning' }, signatureWeapon: 'thunderpeal', heroUnlock: 'nyx', teach: 'Keep up with the tempo', goal: 'Handle tempo that changes across boss phases.' },
  { id: 9, region: 'Pale Court', boss: 'Queen of Knives', bossEnemyId: 'c9_queen_of_knives', demand: 'Recognize announced stance switches favoring different setups', theme: { primary: '#9FB6C9', accent: '#62D8FF', mood: 'silver palace, masked ballroom' }, signatureWeapon: 'queens_kiss', heroUnlock: null, teach: 'Rows or columns', goal: 'Match the foe\'s stance: rows or columns.' },
  { id: 10, region: 'The Broken Crown', boss: 'The Hollow King', bossEnemyId: 'c10_dread_regent', demand: 'Combine previously taught rules in three distinct phases', theme: { primary: '#2F4B6E', accent: '#FF5A3C', mood: 'shattered throne citadel under a midnight storm' }, signatureWeapon: 'crownfall', heroUnlock: null, teach: 'Everything at once', goal: 'Combine every rule you have learned.' },
  { id: 11, region: 'The Frostforge', boss: 'The Rimeforged King', bossEnemyId: 'c11_rimeforged_king', demand: 'Barriers, stones, hexes and mends at once: break armor at the right moment', theme: { primary: '#1FB4E8', accent: '#FF8A4C', mood: 'glacier-locked forge, cyan fire and ember' }, signatureWeapon: 'rimeforge', heroUnlock: null, teach: 'Walls, stone and hexes', goal: 'Shatter walls and stones with well-timed armor breaks.' },
];

const MISSION_NAMES: readonly string[][] = [
  ['Training Yard', 'Gatehouse', 'Ash Steps', 'Banner Walk', 'Broken Bridge', 'Tower Ascent', 'Bell Court', 'Bell Tyrant'],
  ['Market Gate', 'Rosewater Stalls', 'Spice Row', 'Bramble Alley', 'Hanging Gardens', 'Thornwall Bazaar', 'Duchess\'s Terrace', 'Thornmother'],
  ['Fog Pier', 'Net Lofts', 'Gull Wharf', 'Brine Cellars', 'Wreck Yard', 'Lighthouse Steps', 'Drowned Customs', 'Anchorjaw'],
  ['Reed Path', 'Wisp Hollow', 'Sunken Shrine', 'Ferryman\'s Rest', 'Mire Bridge', 'Lantern Grove', 'Eater\'s Pool', 'The Lantern Eater'],
  ['Slag Gate', 'Bellows Hall', 'Crucible Walk', 'Ash Conveyor', 'Anvil Yard', 'Molten Stair', 'Throne Furnace', 'Furnace King'],
  ['Frost Trail', 'Prism Pass', 'Shard Cave', 'Mirror Lake', 'Glass Bridge', 'Hall of Echoes', 'Summit Gate', 'Mirror Knight'],
  ['Iron Gates', 'Feeding Hall', 'Aviary Ruins', 'Bone Garden', 'Keeper\'s Walk', 'The Great Cage', 'Royal Kennels', 'Crownmaw'],
  ['Rain Steps', 'Rope Gallery', 'Lightning Loft', 'Chime Hall', 'Bellrope Climb', 'Choir Stalls', 'The Spire', 'The Thunder Choir'],
  ['Ivory Gate', 'Masked Ballroom', 'Mirror Gallery', 'Silent Garden', 'Duelists\' Ring', 'Hall of Knives', 'Queen\'s Antechamber', 'Queen of Knives'],
  ['Shattered Causeway', 'Fallen Keep', 'Throne Approach', 'Hall of Banners', 'Regent\'s Bastion', 'Crown Vault', 'Last Stair', 'The Hollow King'],
  ['Thaw Road', 'Rime Gate', 'Quench Halls', 'Frozen Bellows', 'Cinder Vault', 'Glacier Anvil', 'Heart Crucible', 'The Rimeforged King'],
];

// ---------------- Tutorial (Training Yard, encounter 1) ----------------

/**
 * Shape cells assumed by the authored tutorial ([row, col] offsets). The lead reconciles these ids
 * with the combat agent's published piece pool; the solution below relies only on these cells.
 */
export const TUTORIAL_SHAPES: Readonly<Record<string, ReadonlyArray<readonly [number, number]>>> = {
  I3h: [[0, 0], [0, 1], [0, 2]],
  I3v: [[0, 0], [1, 0], [2, 0]],
  O4: [[0, 0], [0, 1], [1, 0], [1, 1]],
  L3a: [[0, 0], [1, 0], [1, 1]],
  I2h: [[0, 0], [0, 1]],
  I2v: [[0, 0], [1, 0]],
  M1: [[0, 0]],
};

/**
 * 14 authored occupied cells (index = row*8+col):
 *  - row 7, cols 0-4 (5 cells)  -> I3h at (7,5) completes row 7
 *  - row 6, cols 0-5 (6 cells)  -> I2h at (6,6) completes row 6
 *  - col 7, rows 0-2 (3 cells)  -> I3v at (3,7) + I2v at (6,7) complete column 7 in tray 2
 */
export const TUTORIAL_START: Array<[number, Exclude<TileColor, 0>]> = [
  [56, 1], [57, 2], [58, 3], [59, 4], [60, 1],
  [48, 3], [49, 4], [50, 1], [51, 2], [52, 3], [53, 4],
  [7, 2], [15, 2], [23, 2],
];

/**
 * Authored opening trays with known solutions (anchor = top-left of the shape's bounding box):
 *  Tray 1 ['I3h','I2h','M1']: I3h@(7,5) clears row 7 (1 unit); I2h@(6,6) clears row 6 (1 unit);
 *          M1@(0,0) anywhere off column 7. Teaches place + clear, then the first Strike.
 *  Tray 2 ['I3v','I2v','O4']: I3v@(3,7) then I2v@(6,7) completes column 7 (1 unit);
 *          O4@(4,0) anywhere. Second Strike; first announced enemy attack -> Guard.
 *  Tray 3 ['L3a','O4','M1']: open board, any legal placement (e.g. L3a@(0,2), O4@(2,2), M1@(0,6)).
 * Afterwards the generator deals normal solvable trays.
 */
export const TUTORIAL_TRAYS: string[][] = [
  ['I3h', 'I2h', 'M1'],
  ['I3v', 'I2v', 'O4'],
  ['L3a', 'O4', 'M1'],
];

/** Intended solution for TUTORIAL_TRAYS as [shapeId, row, col] per tray (used by tests). */
export const TUTORIAL_SOLUTION: Array<Array<[string, number, number]>> = [
  [['I3h', 7, 5], ['I2h', 6, 6], ['M1', 0, 0]],
  [['I3v', 3, 7], ['I2v', 6, 7], ['O4', 4, 0]],
  [['L3a', 0, 2], ['O4', 2, 2], ['M1', 0, 6]],
];

// ---------------- Mission builder ----------------

const FAMILY_CHALLENGE: readonly WeaponFamily[] = ['twin', 'hammer', 'spear', 'hammer', 'spear', 'hammer', 'greatsword', 'twin', 'hammer', 'twin', 'spear'];
const FAMILY_LABEL: Record<WeaponFamily, string> = { greatsword: 'a greatsword', twin: 'twin blades', hammer: 'a hammer', spear: 'a spear', bow: 'a bow' };

function skillFor(ch: number, idx: number): MissionDef['skill'] {
  const hard = ch >= 4 ? 1 : 0;
  switch (idx) {
    case 1: return { id: 'multi_line', target: 2, text: 'Clear 2 lines with a single piece' };
    case 2: return { id: 'perfect_strikes', target: 1 + hard, text: `Land ${1 + hard} Perfect strike${hard ? 's' : ''}` };
    case 3: return { id: 'perfect_guards', target: 1 + hard, text: `Make ${1 + hard} Perfect guard${hard ? 's' : ''}` };
    case 4: return { id: 'turns_under', target: 12, text: 'Win in 12 turns or fewer' };
    case 5: return { id: 'three_line', target: 3, text: 'Clear 3 lines in one tray' };
    case 6: return { id: 'perfect_guards', target: 2 + hard, text: `Make ${2 + hard} Perfect guards` };
    case 7: {
      const fam = FAMILY_CHALLENGE[ch - 1];
      return { id: 'family', target: 1, family: fam, text: `Win using ${FAMILY_LABEL[fam]}` };
    }
    default: return { id: 'perfect_strikes', target: ch === 1 ? 2 : 3, text: `Land ${ch === 1 ? 2 : 3} Perfect strikes` };
  }
}

function featuredFor(ch: number, idx: number): string {
  if (ch === 1) {
    return ['twin_fangs', 'dawnspike', 'cindermaul', 'garrick_blackguard', 'bellbreaker', 'riftbreaker', 'garrick_duskguard', 'bellbreaker'][idx - 1];
  }
  const sig = CHAPTERS[ch - 1].signatureWeapon;
  const regionNew: Record<number, string[]> = {
    // Frostforge weapons join the rotation in the chapter they first drop (items.ts `region`)
    2: ['briarbow', 'bast_bronzeshell'], 3: ['harbor_hooks', 'kite_stormfeather'], 4: ['gloomhooks', 'wisplight'],
    5: ['slagfangs', 'vela_moonwing'], 6: ['frostbrand', 'skylark'], 7: ['emberwing', 'brann_ironbristle'],
    8: ['galeglaive', 'stormstring'], 9: ['hoarfrost_fangs', 'nyx_ashen_exile'], 10: ['skylark', 'dawnspike'],
    11: ['hoarfrost_fangs', 'galeglaive'],
  };
  const [a, b] = regionNew[ch];
  return idx === 1 || idx === 3 ? a : idx === 2 || idx === 6 ? b : sig;
}

/** Same enemy (same id, art, stats) with its intent loop starting `k` steps in; deterministic per mission. */
function rotated(e: EnemyDef, k: number): EnemyDef {
  const n = e.pattern.length;
  const r = n > 0 ? ((k % n) + n) % n : 0;
  if (r === 0) return e;
  return { ...e, pattern: [...e.pattern.slice(r), ...e.pattern.slice(0, r)] };
}

/** Elite variant: mission 6 starts a 3+ move loop one step in (2-move loops keep their order), mission 7 runs it in reverse (a distinct read of the same moves). */
function eliteVariant(e: EnemyDef, idx: number): EnemyDef {
  const el = elite(e);
  const m6 = el.pattern.length > 2 ? rotated(el, 1) : el;
  if (idx === 7 && el.pattern.length > 1) {
    // a distinct read of the same moves: reversed (windups stay before their move), shifted if that matches mission 6
    let p = reversedKeepingWindups(el.pattern);
    if (p.map((i) => i.name).join() === m6.pattern.map((i) => i.name).join()) p = [...p.slice(p[0].windup ? 2 : 1), ...p.slice(0, p[0].windup ? 2 : 1)];
    return { ...el, pattern: p };
  }
  return m6;
}

/** Reverse a move loop, but keep each Windup right before the move it winds up for. */
function reversedKeepingWindups(p: EnemyDef['pattern']): EnemyDef['pattern'] {
  const units: Array<EnemyDef['pattern']> = [];
  for (let i = 0; i < p.length; i++) {
    if (p[i].windup && i + 1 < p.length) { units.push([p[i], p[i + 1]]); i++; } else units.push([p[i]]);
  }
  return units.reverse().flat();
}

/**
 * Special cells on a curve (depth pass): Gems from 1-3 (1 out at a time, every 3 turns), Hearts join from chapter 3
 * (offered only while you are hurt), two gems at a time from chapter 6. Combo and Board clear bonuses are on in every
 * campaign fight. Stones and Hex come from enemy moves (content/enemies.ts), not from here.
 */
export function boardRules(ch: number, idx: number): Pick<EncounterDef, 'gems' | 'combo' | 'elements' | 'ult'> {
  const out: Pick<EncounterDef, 'gems' | 'combo' | 'elements' | 'ult'> = { combo: true };
  // one new idea at a time: elements join at 1-3, the hero's ultimate at 1-4
  if (ch === 1 && idx <= 2) out.elements = false;
  if (ch === 1 && idx <= 3) out.ult = false;
  if (ch > 1 || idx >= 3) out.gems = { every: 3, max: ch >= 6 ? 2 : 1, ...(ch >= 3 ? { hearts: true } : {}) };
  return out;
}

function buildMission(ch: number, idx: number): MissionDef {
  const roster = ROSTER[ch - 1];
  const [A, B] = roster.regulars;
  const kind: MissionDef['kind'] = idx <= 5 ? 'standard' : idx <= 7 ? 'challenge' : 'boss';
  let encounters: EncounterDef[];
  if (kind === 'boss') encounters = [{ enemy: roster.boss, startCells: [] }];
  else if (kind === 'challenge') encounters = idx === 6
    ? [{ enemy: eliteVariant(A, idx), startCells: [] }, { enemy: eliteVariant(B, idx), startCells: [] }]
    : [{ enemy: eliteVariant(B, idx), startCells: [] }, { enemy: eliteVariant(A, idx), startCells: [] }];
  else {
    // missions 1-2 keep the authored loops (tutorial flow); later ones start the loops at different steps
    const a = idx <= 2 ? A : rotated(A, ch + idx), b = idx <= 2 ? B : rotated(B, ch + idx + 1);
    encounters = idx % 2 === 1 ? [{ enemy: a, startCells: [] }, { enemy: b, startCells: [] }] : [{ enemy: b, startCells: [] }, { enemy: a, startCells: [] }];
  }

  const m: MissionDef = {
    id: `c${ch}m${idx}`,
    chapter: ch,
    index: idx,
    name: MISSION_NAMES[ch - 1][idx - 1],
    kind,
    encounters,
    hpStarThreshold: kind === 'boss' ? 0.4 : kind === 'challenge' ? 0.6 : 0.5,
    skill: skillFor(ch, idx),
    featuredLoot: featuredFor(ch, idx),
  };

  if (kind === 'boss') {
    const meta = CHAPTERS[ch - 1];
    m.firstClearReward = [{ kind: 'weapon', id: meta.signatureWeapon }];
    if (meta.heroUnlock) m.firstClearReward.push({ kind: 'hero', id: meta.heroUnlock });
  }

  // Chapter 1 reward ladder (brief §16) and tutorial flow (brief §9).
  if (ch === 1 && idx === 1) {
    m.tutorialChest = 'twin_fangs';
    m.encounters = [
      { enemy: C1_NOVICE_CULTIST, startCells: TUTORIAL_START.map(([i, c]) => [i, c]), authoredTrays: TUTORIAL_TRAYS.map((t) => [...t]), tutorial: 'place' },
      { enemy: C1_ASH_INITIATE, startCells: [], tutorial: 'strike' },
    ];
  }
  if (ch === 1 && idx === 2) {
    m.encounters = [{ enemy: C1_CULTIST_TUTOR, startCells: [], tutorial: 'twin' }, { enemy: C1_SENTRY_TUTOR, startCells: [], tutorial: 'defense' }];
  }
  // 1-3..1-5: every mission brings one foe the player has not met (critic P1-7); the regulars' loops are rotated as before
  if (ch === 1 && idx === 3) m.encounters = [{ enemy: C1_ASH_ACOLYTE, startCells: [] }, { enemy: rotated(B, ch + idx + 1), startCells: [] }];
  if (ch === 1 && idx === 4) m.encounters = [{ enemy: C1_SENTRY_RECRUIT, startCells: [] }, { enemy: rotated(A, ch + idx), startCells: [] }];
  if (ch === 1 && idx === 5) m.encounters = [{ enemy: rotated(A, ch + idx), startCells: [] }, { enemy: C1_BELL_WARDEN, startCells: [] }];
  // 11-3..11-5: the Frostforge's two extra foes arrive one at a time, then together
  if (ch === 11 && idx === 3) m.encounters = [{ enemy: C11_FROST_ACOLYTE, startCells: [] }, { enemy: rotated(B, ch + idx + 1), startCells: [] }];
  if (ch === 11 && idx === 4) m.encounters = [{ enemy: rotated(A, ch + idx), startCells: [] }, { enemy: C11_FORGE_SENTINEL, startCells: [] }];
  if (ch === 11 && idx === 5) m.encounters = [{ enemy: C11_FORGE_SENTINEL, startCells: [] }, { enemy: C11_FROST_ACOLYTE, startCells: [] }];
  m.encounters = m.encounters.map((e) => ({ ...e, ...boardRules(ch, idx) }));
  if (ch === 1 && idx === 3) m.firstClearReward = [{ kind: 'weapon', id: 'cindermaul' }];
  if (ch === 1 && idx === 4) m.firstClearReward = [{ kind: 'skin', id: 'garrick_blackguard' }];
  // Master update sidegrades (deterministic; these slots were free).
  if (ch === 2 && idx === 4) m.firstClearReward = [{ kind: 'weapon', id: 'bastion_lance' }];
  if (ch === 3 && idx === 4) m.firstClearReward = [{ kind: 'weapon', id: 'keystone_maul' }];
  return m;
}

export const MISSIONS: readonly MissionDef[] = (() => {
  const out: MissionDef[] = [];
  for (let ch = 1; ch <= CHAPTERS.length; ch++) for (let i = 1; i <= 8; i++) out.push(buildMission(ch, i));
  return out;
})();

const missionById = new Map(MISSIONS.map((m) => [m.id, m]));
const orderIndex = new Map(MISSIONS.map((m, i) => [m.id, i]));

export const FIRST_MISSION = 'c1m1';

/** Isolated Try Weapon / practice encounter (grants nothing). */
export const PRACTICE_ENCOUNTER: EncounterDef = { enemy: PRACTICE_DUMMY, startCells: [] };

export function getMission(id: string): MissionDef | undefined {
  return missionById.get(id);
}
/** Next mission in the linear campaign chain, or null after the final boss. */
export function nextMission(id: string): string | null {
  const i = orderIndex.get(id);
  if (i === undefined || i + 1 >= MISSIONS.length) return null;
  return MISSIONS[i + 1].id;
}
export function prevMission(id: string): string | null {
  const i = orderIndex.get(id);
  if (i === undefined || i === 0) return null;
  return MISSIONS[i - 1].id;
}
/** Chapter number of a mission id ('c3m5' -> 3), or 0 for unknown ids. */
export function chapterOf(id: string): number {
  return missionById.get(id)?.chapter ?? 0;
}
export function bossMissionId(chapter: number): string {
  return `c${chapter}m8`;
}
export function chapterMissions(chapter: number): MissionDef[] {
  return MISSIONS.filter((m) => m.chapter === chapter);
}
export function isMissionCleared(save: Pick<SaveState, 'progress'>, id: string): boolean {
  return !!save.progress[id]?.cleared;
}
/** See header: linear chain, completion only. */
export function isMissionUnlocked(save: Pick<SaveState, 'progress'>, id: string): boolean {
  if (!missionById.has(id)) return false;
  const prev = prevMission(id);
  return prev === null || isMissionCleared(save, prev);
}
/** Highest chapter whose missions are reachable (its first mission unlocked). Discovered regions = 1..this. */
export function highestUnlockedChapter(save: Pick<SaveState, 'progress'>): number {
  let ch = 1;
  for (let c = 2; c <= CHAPTERS.length; c++) if (isMissionCleared(save, bossMissionId(c - 1))) ch = c;
  return ch;
}
/** First unlocked-but-uncleared mission in chain order (the campaign frontier), or the final boss. */
export function frontierMission(save: Pick<SaveState, 'progress'>): string {
  for (const m of MISSIONS) if (!isMissionCleared(save, m.id)) return m.id;
  return MISSIONS[MISSIONS.length - 1].id;
}

/** Recommended player level when starting a chapter (balance.ts RECOMMENDED_LEVEL; advisory only, nothing is gated by it). */
export function recommendedLevel(chapter: number): number {
  return RECOMMENDED_LEVEL[Math.max(0, Math.min(RECOMMENDED_LEVEL.length - 1, chapter - 1))];
}
/**
 * Weapon Power (progression.ts `weaponPower`) a chapter is tuned for: where a normal player's weapon sits by then. Advice only.
 * Bosses ask for a touch more than the road to them.
 */
const RECOMMENDED_POWER: readonly number[] = [10, 10, 11, 11, 12, 12, 13, 13, 14, 14, 15];
export function recommendedPower(m: Pick<MissionDef, 'chapter' | 'kind'>): number {
  const base = RECOMMENDED_POWER[Math.max(0, Math.min(RECOMMENDED_POWER.length - 1, m.chapter - 1))];
  return base + (m.kind === 'boss' && m.chapter > 1 ? 1 : 0);
}
/** Chapter whose painted map / battle art a chapter uses (itself unless it borrows), and the colour grade for borrowed art. */
export function chapterArt(chapter: number): { chapter: number; filter: string } {
  return CHAPTERS[chapter - 1]?.art ?? { chapter, filter: '' };
}
