/**
 * IRONVALE — shared contracts.
 * Every module (combat core, progression, UI, art) builds against these types.
 * Coordinates: board index = row * 8 + col, row 0 = top, col 0 = left.
 * Piece cells are [row, col] offsets normalised so min row = min col = 0.
 * All core logic is pure and deterministic: no Date.now, no Math.random, no DOM.
 */

export const BOARD_SIZE = 8;
export const BOARD_CELLS = 64;

/** 0 = empty socket, 1..4 = tile colour. Each colour is an element (core/elements.ts): 1 frost, 2 ember, 3 storm, 4 ward. */
export type TileColor = 0 | 1 | 2 | 3 | 4;

export interface PieceShape {
  /** stable id from the published piece pool, e.g. 'I3h', 'L4a', 'O4'. */
  shapeId: string;
  cells: ReadonlyArray<readonly [number, number]>;
}

export interface Piece extends PieceShape {
  /** unique per deal, e.g. 't12-0' (turn 12, slot 0). */
  id: string;
  color: Exclude<TileColor, 0>;
}

/** Tray of exactly three slots; null once placed. */
export type Tray = [Piece | null, Piece | null, Piece | null];

export type HeroId = 'garrick' | 'bast' | 'kite' | 'vela' | 'brann' | 'nyx' | 'sable';
export type WeaponFamily = 'greatsword' | 'twin' | 'hammer' | 'spear' | 'bow';
export type Rarity = 'common' | 'rare' | 'epic' | 'legendary' | 'mythic';

export type WeaponId =
  | 'gatekeeper'
  | 'twin_fangs'
  | 'cindermaul'
  | 'riftbreaker'
  | 'bellbreaker'
  | 'dawnspike'
  | string; // later-chapter weapons
export type SkinId =
  | 'garrick_vanguard'
  | 'garrick_blackguard'
  | 'garrick_kingsguard'
  | 'garrick_wayfarer'
  | 'garrick_duskguard'
  | string;

export type TimingGrade = 'miss' | 'good' | 'perfect';

/** Status an enemy attack can apply (cancelled by Brann's ability). */
export type StatusId = 'burn' | 'weaken' | 'seal';

export interface Intent {
  /** short label shown to player, e.g. 'Cleave'. */
  name: string;
  /** total damage budget before guard. 0 allowed (skips defense unless status depends on it). */
  damage: number;
  /** 1 or 2 pulses. Two pulses are >= 650 ms apart in the defense sweep. */
  hits: 1 | 2;
  /** breaking armor this turn cancels the attack. */
  interruptible?: boolean;
  status?: StatusId;
  /** defense rhythm: sweep duration multiplier (chapter 3/8 slow vs fast). 1 = normal. */
  tempo?: number;
  /** Barrier: absorbs this much of this turn's Strike damage (after every multiplier); a strike that breaks armor shatters it. */
  barrier?: number;
  /** Stones: after this attack, N stone blocks drop on empty sockets (a stone needs two clears). */
  stones?: number;
  /** Hex: this turn's tray, the fullest unfinished row is sealed (its empty sockets take no tiles). */
  hex?: boolean;
  /** Mend: the foe heals this much on its turn (an interrupt cancels it, like any interruptible move). */
  heal?: number;
  /** Windup: no attack now; the next move is the big one (presentation hint; the damage is the next intent's). */
  windup?: boolean;
  /** Siphon: after this move your fullest element meter loses this many tiles of charge. */
  siphon?: number;
  /** Cleanse: the foe shakes off Burn and Chill with this move. */
  cleanse?: boolean;
}

/** Special board cells (gameplay depth pass, Dec 2026). Gems lie in sockets or on tiles; stones are occupied cells. */
export type GemKind = 'gem' | 'heart';
export interface BoardGem { index: number; kind: GemKind }
/** A stone block: hp 2 = whole (the first clear through it only cracks it), hp 1 = cracked (clears normally). */
export interface BoardStone { index: number; hp: 1 | 2 }

/**
 * Named weapon traits (rules in combat.ts). Master update sidegrades:
 *  lance_edge_break   (Rampart)  natural clear touching row 0/7 or col 0/7: +2 armor break, once per tray.
 *  maul_two_line_guard (Keystone Maul) one placement clearing exactly 2 lines: +3 bonus guard, once per tray.
 *  warden_bank        (Oathblade)  unused natural guard banks up to 2 Attack for the next turn's clear.
 */
export type WeaponTrait =
  | 'rift_triple_break'
  | 'bell_bonus_unit'
  | 'dawn_perfect_heal'
  | 'lance_edge_break'
  | 'maul_two_line_guard'
  | 'warden_bank';

export interface WeaponDef {
  id: WeaponId;
  name: string;
  family: WeaponFamily;
  rarity: Rarity;
  baseAttack: number;
  /** explicit named trait; undefined = standard family perk only. */
  trait?: WeaponTrait;
  description: string;
  region: number; // chapter whose pool it belongs to
  /** element affinity: charge = its tiles fill x1.5, surge = its surges are x1.5, start = every fight opens with its meter half full (elements.ts weaponMods) */
  affinity?: { element: import('./elements').ElementId; perk: 'charge' | 'surge' | 'start' };
}

export interface HeroDef {
  id: HeroId;
  name: string;
  identity: string;
  ability: { id: 'brace' | 'shell' | 'focus' | 'lantern' | 'ward' | 'swap' | 'rime'; name: string; description: string };
  unlockChapter: number; // 0 = available immediately; n = clear chapter n
  maxHp: number;
}

export interface SkinDef {
  id: SkinId;
  hero: HeroId;
  name: string;
  rarity: Rarity;
  source: 'default' | 'milestone' | 'chest' | 'mastery' | 'challenge';
  unlockText: string;
  tokenPrice?: number;
}

export interface Loadout {
  hero: HeroId;
  weapon: WeaponId;
  skin: SkinId;
}

// ---------------- Enemies & encounters ----------------

export interface EnemyDef {
  id: string;
  name: string;
  maxHp: number;
  /** armor meter points; 0 = unarmored. */
  armor: number;
  /** repeating intent pattern (index = enemy turn % length). Bosses use phases instead. */
  pattern: Intent[];
  boss?: {
    /** phases[0] is the opening; thresholds at 60% and (optionally) 25% HP. */
    phases: Array<{ name: string; pattern: Intent[]; restoreArmor?: boolean; notice: string; /** arena rule of this phase (elements) */ arena?: import('./elements').ArenaTwist }>;
    thresholds: number[]; // e.g. [0.6, 0.25]
  };
  /** element this foe is weak to (its surge is x1.5) */
  weak?: import('./elements').ElementId;
  /** boss name plate: one short title under the name */
  title?: string;
  /** chapter mechanic flags active in this encounter. */
  mechanics?: EncounterMechanic[];
  /** Enrage: at or below `at` of max HP the foe's following moves hit x`mult` (announced; the current move keeps its number). */
  enrage?: { at: number; mult: number };
}

export type EncounterMechanic =
  | { kind: 'thorns'; every: number; deadline: number; damage: number } // ch2
  | { kind: 'reserved'; count: 1 | 2; every: number } // ch4
  | { kind: 'shielded'; every: 2 } // ch5: alternate shielded (−50% damage) / exposed turns
  | { kind: 'stance'; every: number }; // ch9: stance 'rows' or 'cols' favours that clear direction

export interface EncounterDef {
  enemy: EnemyDef;
  /** authored or deterministic sparse start: list of [index, color]. */
  startCells: Array<[number, Exclude<TileColor, 0>]>;
  /** optional authored opening trays (tutorial), each three shapeIds. */
  authoredTrays?: string[][];
  tutorial?: 'place' | 'strike' | 'defense' | 'twin';
  /** Boss Challenge rule: one placement clearing a row AND a column at the same time adds this many Attack. */
  crossBonus?: number;
  /** Special cells on the board: a gem appears every `every` turns while fewer than `max` are out; `hearts` allows Heart gems (when hurt). */
  gems?: { every: number; max: number; hearts?: boolean };
  /** Combo (all three pieces of a tray clear) and Board clear bonuses are on in this encounter (campaign fights). */
  combo?: boolean;
  /** Element meters and surges are on (campaign from 1-3, league, Belfry, challenges). Absent = off: old saved fights keep their rules. */
  elements?: boolean;
  /** The hero's ultimate meter is on (campaign from 1-4, league, Belfry, challenges). Absent = off. */
  ult?: boolean;
}

// ---------------- Combat state machine ----------------

export type CombatPhase =
  | 'placement'
  | 'strikeCue'
  | 'strike'
  | 'playerResolve'
  | 'defenseCue'
  | 'defense'
  | 'enemyResolve'
  | 'transition'
  | 'jam' // no piece fits: ability or breakout offered
  | 'victory'
  | 'defeat';

/** A natural clear produced by a placement (source of every family perk). */
export interface ClearEvent {
  placementIndex: number; // 0..2 within this tray
  rows: number[];
  cols: number[];
  /** strike units from this placement (lines + 1 if >= 2 lines) */
  units: number;
}

export interface TurnBank {
  strikeUnits: number; // includes perk bonuses
  guard: number; // flat guard from clears, capped at 9
  abilityGuard: number; // Brace / Shell, above cap
  armorBreak: number; // break points to apply on strike resolution
  clears: ClearEvent[];
  placements: number; // placements made this tray
  chain: number; // twin blades consecutive-clear chain
  spearRow: boolean;
  spearCol: boolean;
  spearAwarded: boolean;
  /** hammer charges release at most once per tray */
  hammerReleased?: boolean;
  timingWiden: number; // Kite: 0.4 when active
  /** bonus units already attributed to perks, for UI breakdown. */
  perkUnits: number;
  /** named perk bonuses this tray (UI/explanation only; optional for old saves). */
  perkLog?: Array<{ source: WeaponFamily | 'trait'; units: number; label: string }>;
  /**
   * Keystone Maul bonus guard: above the natural cap, expires with this turn's enemy response.
   * Kept apart from `guard` (natural) and `abilityGuard` so Oathblade never reads it. Optional for old saves.
   */
  bonusGuard?: number;
  /** Rampart edge break already used this tray. */
  lanceUsed?: boolean;
  /** Keystone Maul two-line guard already used this tray. */
  maulUsed?: boolean;
  /** Combo: consecutive clearing placements in this tray (any weapon; resets on a placement that clears nothing). Optional for old saves. */
  combo?: number;
  /** elements whose meter filled this tray: they surge with this turn's strike (their Attack / Guard is already banked) */
  surges?: import('./elements').SurgeEffect[];
  /** the one reaction of this turn */
  reaction?: import('./elements').ReactionId;
  /** Guard from Ward surges and Bulwark, above the natural cap */
  surgeGuard?: number;
}

/**
 * Oathblade bank: strike units carried from unused natural guard. Usable only during `turn`
 * (the turn after it was created); added on that tray's first natural clear, otherwise it expires
 * at the end of `turn`. Cleared at encounter end. Never replaced while pending.
 */
export interface WardenBank {
  units: number;
  turn: number;
}

export interface CombatState {
  version: 1;
  seed: number;
  rngState: number;
  turn: number;
  phase: CombatPhase;
  board: TileColor[]; // length 64
  /** overlays */
  thorns: Array<{ index: number; deadline: number }>; // deadline = turn number it detonates
  reserved: number[]; // indices unavailable this tray
  tray: Tray;
  hero: HeroId;
  weapon: WeaponId;
  hp: number;
  maxHp: number;
  enemy: {
    id: string;
    hp: number;
    maxHp: number;
    armor: number;
    maxArmor: number;
    armorBroken: boolean;
    phase: number;
    pendingPhase: number | null;
    intent: Intent;
    intentIndex: number;
    /** Preview of the intent that follows this one (lookahead for the UI; optional for old saves). */
    nextIntent?: Intent;
    shielded: boolean;
    stance: 'rows' | 'cols' | null;
    /** Enrage triggered (optional for old saves): later moves hit harder. */
    enraged?: boolean;
    /** Burn, Chill, Frozen on the foe (optional for old saves). */
    statuses?: import('./elements').FoeStatus[];
    /** the announced attack before Chill lowered it (UI strikes it through) */
    chilledFrom?: number;
  };
  bank: TurnBank;
  hammerCharges: number;
  abilityCooldown: number; // 0 = ready
  statuses: Array<{ id: StatusId; turns: number }>;
  /** true once no more Breakouts are available (the paid one has been used). */
  breakoutUsed: boolean;
  /** the first Breakout of a fight is free; true once it has been taken (optional for old saves). */
  freeBreakoutUsed?: boolean;
  /** consecutive finished trays with at least one clear (placement-streak bonus; optional for old saves). */
  clearStreak?: number;
  /** Brann's Ward with no status to cancel: fraction of the next enemy attack's damage prevented (optional). */
  wardBlock?: number;
  /** committed timing results this turn (never replayed). */
  strikeGrade: TimingGrade | null;
  guardGrades: TimingGrade[];
  interruptedThisTurn: boolean;
  bellBonusUsed: boolean;
  dawnHealUsed: boolean;
  /** Oathblade pending bank (optional: absent in states saved before the master update). */
  wardenBank?: WardenBank | null;
  /** stats for star objectives */
  stats: { perfectStrikes: number; perfectGuards: number; maxLinesOneTray: number; maxLinesOnePlacement: number; damageTaken: number; turns: number };
  /** witness solution for the current tray (diagnostics): list of [slot, index]. */
  witness: Array<[number, number]> | null;
  /** Special cells (all optional: states saved before the depth pass have none). */
  gems?: BoardGem[];
  stones?: BoardStone[];
  /** Hexed row this tray (its empty sockets are in `reserved`), or null. */
  hexRow?: number | null;
  /** gems spawned this fight (deterministic spawn rhythm) */
  gemCount?: number;
  /** Dealer help 0..1 (raised after consecutive losses on the mission): friendlier trays. */
  dealHelp?: number;
  /** element meters (optional: fights saved before elements have none and start empty) */
  elements?: import('./elements').ElementState;
  /** ultimate meter 0..100 (kept between the fights of a mission) and uses this fight */
  ult?: number;
  ultUsed?: number;
  /** the meter this fight opened with (a retry opens with the same) */
  ultIn?: number;
  /** Bast: the next enemy attack is blocked whole and thrown back x this */
  reflect?: number;
  /** Kite: this many more strikes land Perfect by themselves */
  surePerfects?: number;
  /** Nyx: the next strike is multiplied by this (Night Pounce) */
  strikeX?: number;
}

/** Events emitted by core functions, consumed by renderer/audio. Ordered. */
export type CombatEvent =
  | { type: 'placed'; slot: number; index: number; cells: number[] }
  | { type: 'cleared'; rows: number[]; cols: number[]; cells: number[]; units: number; guard: number }
  | { type: 'perk'; source: WeaponFamily | 'trait'; units: number; label: string }
  | { type: 'hammerCharge'; charges: number }
  | { type: 'ability'; hero: HeroId; label: string }
  | { type: 'trayDone'; strikeUnits: number }
  | { type: 'strike'; grade: TimingGrade; damage: number; armorBreak: number; armorBroken: boolean; interrupted: boolean }
  | { type: 'heal'; amount: number }
  | { type: 'enemyDefeated' }
  | { type: 'phaseQueued'; phase: number; notice: string }
  | { type: 'phaseStart'; phase: number; notice: string; armorRestored: boolean }
  /** covered: guard absorbed the whole attack and no timing prompt ran (no grades recorded) */
  | { type: 'enemyAttack'; grades: TimingGrade[]; damage: number; status?: StatusId; blocked: number; covered?: boolean }
  | { type: 'statusTick'; id: StatusId; damage?: number }
  | { type: 'thornBurst'; index: number; damage: number }
  | { type: 'newTray'; reserved: number[] }
  | { type: 'jam' }
  | { type: 'breakout'; cells: number[]; hpCost: number }
  /** depth pass: special cells and enemy moves */
  | { type: 'gemSpawn'; index: number; kind: GemKind }
  | { type: 'gem'; index: number; kind: GemKind; units: number; heal: number }
  | { type: 'stoneCrack'; cells: number[] }
  | { type: 'stonesDrop'; cells: number[] }
  | { type: 'hex'; row: number; cells: number[] }
  | { type: 'enemyHeal'; amount: number }
  | { type: 'enrage'; mult: number }
  | { type: 'barrier'; absorbed: number; shattered: boolean }
  | { type: 'combo'; n: number; units: number }
  | { type: 'boardClear'; units: number }
  /** elements: tiles charged by a clear, then the elements it filled; surges and the reaction fire with the strike */
  | { type: 'charge'; gains: Partial<Record<import('./elements').ElementId, number>>; filled: import('./elements').ElementId[] }
  | { type: 'reactionReady'; id: import('./elements').ReactionId }
  | { type: 'surge'; element: import('./elements').ElementId; weak: boolean; text: string }
  | { type: 'reaction'; id: import('./elements').ReactionId }
  | { type: 'foeStatus'; id: import('./elements').FoeStatusId; on: boolean }
  | { type: 'foeBurn'; damage: number; left: number }
  | { type: 'frozen' }
  | { type: 'siphon'; element: import('./elements').ElementId; amount: number }
  | { type: 'cleanse' }
  | { type: 'drain'; element: import('./elements').ElementId; amount: number }
  | { type: 'ultReady' }
  | { type: 'ultimate'; hero: HeroId; damage: number; cells?: number[]; rows?: number[]; armorBroken?: boolean }
  | { type: 'reflect'; damage: number }
  | { type: 'playerDefeated' };

export interface TimingConfig {
  cueMs: number; // 350
  sweepMs: number; // 900
  goodMs: number; // 220 total window width
  perfectMs: number; // 90 nested window width
}

// ---------------- Progression / save ----------------

export interface MissionDef {
  id: string; // 'c1m1'
  chapter: number; // 1..10
  index: number; // 1..8
  name: string;
  kind: 'standard' | 'challenge' | 'boss';
  encounters: EncounterDef[];
  /** stars: [complete, hp threshold, skill objective] — all disclosed before entry */
  hpStarThreshold: number; // fraction of max HP to finish above, e.g. 0.5
  skill: { id: 'perfect_strikes' | 'perfect_guards' | 'multi_line' | 'three_line' | 'turns_under' | 'family'; target: number; text: string; family?: WeaponFamily };
  featuredLoot: string; // item id shown in drawer
  firstClearReward?: Array<{ kind: 'weapon' | 'skin' | 'hero'; id: string }>;
  tutorialChest?: WeaponId; // guaranteed direct reveal replacing normal chest on first clear
}

export interface ChestOutcome {
  txId: string;
  itemKind: 'weapon' | 'skin';
  itemId: string;
  rarity: Rarity;
  guaranteed: boolean; // tutorial chest or pity draw
  tutorial: boolean;
  duplicate: boolean;
  masteryGain: number;
  tokenGain: number;
  pityBefore: number;
  pityAfter: number;
  /** chest type the outcome came from (absent = Victory Chest) */
  chest?: 'vault';
  /** the chest's separate rune slot (core/runes.ts), when it held one */
  rune?: import('./runes').RuneGain;
}

/**
 * Counters for one encounter, used by mastery trials and chapter contracts (owned by progression).
 *  perfectStrikes: Strike inputs graded Perfect.        goodStrikes: Strike inputs graded Good (not Perfect).
 *  goodGuards: defense pulses graded Good OR Perfect.   perfectGuards: defense pulses graded Perfect.
 *  maxLinesOnePlacement: most lines cleared by one piece.   multiClears: placements that cleared 2+ lines.
 *  turns: the encounter's turn number when it ended.    armorBreaks: strikes that broke armor (armorBroken).
 *  abilityUses: hero abilities used.                    won: the enemy was defeated.
 */
export interface RunStats {
  perfectStrikes: number;
  goodStrikes?: number;
  goodGuards: number;
  perfectGuards: number;
  maxLinesOnePlacement: number;
  multiClears?: number;
  turns: number;
  armorBreaks: number;
  abilityUses?: number;
  /** placements that cleared at least one row AND one column at the same time (Boss Challenge mastery). */
  crossClears?: number;
  /** strikes that broke armor on an interruptible attack and cancelled it */
  interrupts?: number;
  won: boolean;
}

/** Chapter contract bookkeeping (save v4). */
export interface ContractSave {
  /** contract id -> committed progress (capped at its target; target = complete). */
  progress: Record<string, number>;
  /** single-run counters: run key (`${txId}:${encounterIndex}`) -> contract id -> count in that encounter. */
  runs: Record<string, Record<string, number>>;
  /** applied event ids grouped by txId (bounded; closed missions are pruned). */
  seen: Record<string, string[]>;
}

/** Boss Challenge record (save v5). Replays only improve personal bests. */
export interface ChallengeSave {
  cleared: boolean;
  mastered: boolean;
  /** fewest turns in a winning run */
  bestTurns?: number;
  /** most HP left in a winning run */
  bestHp?: number;
  /** finished attempts (won or lost), for the preview only */
  attempts?: number;
}

export interface SaveState {
  version: number; // current = 5
  createdAt: number;
  /** monotonic counter for transaction ids */
  nextTx: number;
  loadout: Loadout;
  heroLoadouts: Partial<Record<HeroId, { weapon: WeaponId; skin: SkinId }>>;
  unlockedHeroes: HeroId[];
  ownedWeapons: WeaponId[];
  ownedSkins: SkinId[];
  mastery: Record<string, number>; // weapon id -> cumulative points
  tokens: number;
  pity: number; // consecutive normal openings without epic+
  chests: Array<{ id: string; chapter: number; pool: string[]; tutorial?: WeaponId; source: string; /** guaranteed Epic or better (Mastery reward); never moves the pity counter */ epicPlus?: boolean; /** premium chest type (Frostforge): 'vault' = Aurora Vault */ kind?: 'vault' }>;
  /** Aurora Vaults opened since the last Mythic (Frostforge; absent = 0) */
  mythicPity?: number;
  /** committed but not yet fully revealed outcome */
  pendingReveal: ChestOutcome | null;
  /** mission completion tx ids already claimed (idempotency) */
  claimedTx: string[];
  progress: Record<string, { cleared: boolean; stars: number }>;
  selectedMission: string;
  pursuit: string | null;
  newItems: string[];
  trophies: string[];
  activeEncounter: null | {
    missionId: string;
    encounterIndex: number;
    combat: CombatState;
    hpCarry: number;
    practice?: boolean;
    txId: string;
    /** rune mods of this fight, fixed when it began so a resumed fight never changes rules (core/runes.ts) */
    mods?: import('./mods').CombatMods;
    /** stats summed/maxed over the mission's already-won encounters (star objectives). */
    prior?: { perfectStrikes: number; perfectGuards: number; maxLinesOneTray: number; maxLinesOnePlacement: number; damageTaken: number; turns: number };
    /** v4: contract/trial counters for the current encounter (optional; combat may keep them here across reloads). */
    runStats?: RunStats;
    /** v4: raw per-encounter tally written by the combat screen (survives reloads; reset on retry via `attempt`). */
    progressTally?: { enc: number; attempt: number; strikes: TimingGrade[]; guards: TimingGrade[]; armorBreaks: number; multiClears: number[]; abilities: number };
    /** grades already committed in the open timing prompt (strike or defense pulses), so a reload never replays them. */
    pendingTiming?: { kind: 'strike' | 'defense'; turn: number; grades: Array<TimingGrade | null> };
  };
  /** v4: stable, versioned entitlement ids already granted (fixed milestones, contract claims, trial completions). */
  entitlements: string[];
  /** v4: chapter contract progress. */
  contracts: ContractSave;
  /** v5: boss crests earned (Boss Challenge mastery rewards). */
  crests: string[];
  /** v5: Boss Challenge records by challenge id. */
  challenges: Record<string, ChallengeSave>;
  /** v5: crest shown as optional profile decoration (must be an earned crest). */
  profileCrest?: string;
  settings: Settings;
  flags: Record<string, boolean>;
  /** consecutive lost attempts per mission id (Veteran's mercy). Optional: absent = none. */
  mercy?: Record<string, number>;
  /** Mastery ranks (optional, additive): XP beyond the legacy 30 points, per weapon */
  masteryExtra?: Record<string, number>;
  /** claimed rank bitmask per weapon (bit n = rank n+1 claimed) */
  masteryClaims?: Record<string, number>;
  /** Hero Mastery: fights won per hero, and claimed rank bitmask per hero */
  heroWins?: Record<string, number>;
  heroClaims?: Record<string, number>;
  /** UTC day index of the last first-win-of-the-day mastery bonus */
  masteryDay?: number;
  /** Player level (Warden, see core/level.ts): total XP (capped), claimed-level bitmask words (30 levels each), per-day XP caps, chosen profile frame. All optional and additive. */
  xp?: number;
  levelClaims?: number[];
  xpDay?: { day: number; rep: number; def: number; defM: Record<string, number>; win: boolean; last?: string };
  profileFrame?: string;
  /** Saving: persisted-change counter (+1 per committed change) and the monotonic time of the last one. Optional: old saves have neither. */
  rev?: number;
  savedAt?: number;
  /** Belfry climb mode (src/core/run.ts): active run, records, income caps. Optional and additive. */
  climb?: import('./run').ClimbSave;
  /** Proving Grounds ranked league (src/core/league.ts): Glory, season, live fight, rewards paid. Optional and additive. */
  league?: import('./league').LeagueSave;
  /** Runes and the Forge (src/core/runes.ts): owned runes, sockets, one-time sources paid. Optional and additive. */
  runes?: import('./runes').RuneSave;
  /** collection milestones claimed (src/core/collection.ts). Optional and additive. */
  collection?: string[];
  rngSeed: number;
}

export interface Settings {
  music: number; // 0..1
  sfx: number; // 0..1
  haptics: boolean;
  reducedMotion: boolean;
  flash: boolean;
  shake: boolean;
  timingAssist: boolean;
  latencyMs: number; // input calibration offset
  /** master mute (pause-menu Sound toggle); music/sfx keep the player's levels while muted. */
  muted?: boolean;
  /** voice lines: level 0..1 (default 0.9) and on/off, separate from music and effects. Optional: old saves have neither. */
  voice?: number;
  voiceOff?: boolean;
}
