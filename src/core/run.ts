/**
 * IRONVALE — the Belfry: a replayable roguelite climb (pure core; UI in src/ui/screens/climb*.ts).
 *
 * A run is CLIMB_ACTS acts of CLIMB_FLOORS_PER_ACT floors. Every act: a fight, a fork (fight or elite), a fork of two
 * from rest / treasure / fight (seeded), and the act boss. Enemies come from every unlocked chapter's roster, normalised
 * to chapter-1 strength and rescaled by floor (balance.ts, CLIMB_*). HP carries between floors.
 * After each won fight the player drafts 1 of 3 BOONS: run-only modifiers fed to the combat core through
 * CombatContext.mods (core/mods.ts) plus a few run-level effects (max HP, heal after a win, turn-1 guard / Attack).
 * Boons belong to families (Steel, Ward, Bell, Wild); holding 3 / 5 of one family adds a set bonus.
 *
 * Toll 0..5 is the difficulty: each level adds one rule and raises score and token rewards. Clearing a run at Toll n
 * unlocks Toll n+1. The weekly run uses one seed per ISO week (same floors, foes and offers for everyone).
 *
 * Persistence: the whole run (stage, boons, HP, the live CombatState of the current fight) lives in save.climb.run
 * and is rewritten after every committed step, so a reload resumes exactly. Rewards are paid once per run id
 * (claimRunRewards), capped per UTC day (tokens, XP) and per ISO week (chests).
 * Everything here is deterministic from the run seed: no Date.now, no Math.random.
 */
import type { CombatState, EncounterDef, EnemyDef, HeroId, Intent, SaveState } from './types';
import type { CombatMods } from './mods';
import { RUNE_WEIGHTS_HIGH, grantRuneOnce, mergeMods, runeMods, type RuneGain } from './runes';
import { createCombat } from './combat';
import { mixSeed } from './prng';
import { pick, seedState, shuffle, weightedPick, nextFloat } from './rng';
import { ROSTER } from './content/enemies';
import { getHero, getWeapon, DEFAULT_SKIN } from './content/items';
import { isMissionCleared, highestUnlockedChapter } from './content/campaign';
import { makeChest } from './chest';
import { awardXp, summaryOf, type XpSummary } from './xp';
import { featEvent } from './feat_stats';
import {
  BOSS_DAMAGE_BY_CHAPTER, BOSS_HP_BY_CHAPTER, CHAPTER_DAMAGE_TUNE, CHAPTER_HP_TUNE, ENEMY_DAMAGE_PER_CHAPTER, ENEMY_HP_PER_CHAPTER,
  CLIMB_ACTS, CLIMB_BOSS, CLIMB_BOSS_HEAL, CLIMB_DMG, CLIMB_ELITE, CLIMB_FLOORS_PER_ACT, CLIMB_HP, CLIMB_OFFER_WEIGHTS,
  CLIMB_REST_HEAL, CLIMB_REST_HEAL_TOLL, CLIMB_REWARD, CLIMB_SCORE, CLIMB_TOLL, CLIMB_TOLL_MAX, CLIMB_ELITE_HEAL, CLIMB_COST_BOON_MIN_HP,
} from './balance';

// ---------------------------------------------------------------- names

/** Display names (docs/NAMING_GUIDE.md): the mode is a bell tower; difficulty is the bell's Toll. */
export const CLIMB_NAME = 'Belfry';
export const TOLL_NAMES: readonly string[] = ['Calm', 'Rain', 'Gale', 'Thunder', 'Tempest', 'Deluge'];
export const TOLL_RULES: readonly string[] = [
  'The standard climb.',
  `Foes have +${Math.round(CLIMB_TOLL.hpPct * 100)}% HP.`,
  `Foes hit ${Math.round(CLIMB_TOLL.dmgPct * 100)}% harder.`,
  `Rest heals ${Math.round(CLIMB_REST_HEAL_TOLL * 100)}% instead of ${Math.round(CLIMB_REST_HEAL * 100)}%.`,
  `Every foe has +${CLIMB_TOLL.armor} armor.`,
  `Start at ${Math.round(CLIMB_TOLL.startHp * 100)}% HP; bosses have +${Math.round(CLIMB_TOLL.bossHp * 100)}% HP.`,
];
export const FLOORS = CLIMB_ACTS * CLIMB_FLOORS_PER_ACT;

// ---------------------------------------------------------------- types

export type NodeKind = 'fight' | 'elite' | 'boss' | 'rest' | 'treasure';
export type RunStage = 'map' | 'fight' | 'draft' | 'rest' | 'end';
export type OfferSource = 'fight' | 'elite' | 'boss' | 'treasure' | 'train';
export type BoonFamily = 'steel' | 'ward' | 'bell' | 'wild';
export type BoonRarity = 'common' | 'rare' | 'epic';

export interface ClimbRunStats { kills: number; elites: number; bosses: number; perfects: number; noHit: number; damage: number; turns: number }

export interface ClimbRun {
  id: string;
  seed: number;
  startedAt: number;
  /** ISO week key ('2026-W51') for the weekly run */
  weekly?: string;
  toll: number;
  hero: HeroId;
  weapon: string;
  skin: string;
  /** what the hero's runes do, fixed when the run starts (core/runes.ts); optional for older runs */
  runes?: CombatMods;
  /** hero max HP before boons */
  baseHp: number;
  hp: number;
  /** chapters whose rosters this run draws from (snapshot at start) */
  pool: number[];
  /** 0-based floor being played; equals the number of floors cleared */
  floor: number;
  /** node chosen on each floor reached */
  path: NodeKind[];
  stage: RunStage;
  /** boon ids in pick order (a repeated id is a stack) */
  boons: string[];
  offer?: { ids: string[]; source: OfferSource; floor: number } | null;
  /** ultimate meter carried from the last fight (absent in older runs) */
  ult?: number;
  /** live state of the current fight (stage 'fight') */
  combat?: CombatState | null;
  /** timing grades already committed in the open Strike/Guard prompt (the combat screen's pendingTiming; never replayed) */
  timing?: unknown;
  stats: ClimbRunStats;
  end?: { won: boolean; reason: 'win' | 'fall' | 'abandon'; floor: number } | null;
}

export interface ScoreRow { key: string; label: string; count: number; value: number }

export interface RunSummary {
  runId: string;
  won: boolean;
  reason: 'win' | 'fall' | 'abandon';
  floors: number;
  acts: number;
  toll: number;
  hero: HeroId;
  weapon: string;
  weekly?: string;
  boons: string[];
  stats: ClimbRunStats;
  score: number;
  rows: ScoreRow[];
  tollMult: number;
  tokens: number;
  xp: number;
  chests: string[];
  capped: { tokens: boolean; xp: boolean; chests: boolean };
  prevBest: number;
  newBest: boolean;
  newWeeklyBest: boolean;
  tollUnlocked: number | null;
  xpSummary?: XpSummary;
  /** runes for act bosses beaten for the first time ever */
  runes?: RuneGain[];
}

export interface ClimbSave {
  run?: ClimbRun | null;
  /** best score per hero (regular runs) */
  best?: Partial<Record<HeroId, number>>;
  /** most floors cleared in one run */
  bestFloor?: number;
  weekly?: { week: string; best: number; runs: number; floor: number };
  /** highest Toll unlocked (0..CLIMB_TOLL_MAX) */
  toll?: number;
  runs?: number;
  wins?: number;
  /** income caps */
  day?: { day: number; tokens: number; xp: number };
  wk?: { week: string; chests: number };
  /** run ids already paid (bounded) */
  paid?: string[];
  /** summary of the last finished run (the end screen) */
  last?: RunSummary | null;
}

type WithClimb = SaveState & { climb?: ClimbSave };

// ---------------------------------------------------------------- boons

export interface RunEffects {
  mods: CombatMods;
  maxHp: number;
  openingGuard: number;
  openingUnits: number;
  winHeal: number;
}

export interface BoonDef {
  id: string;
  name: string;
  family: BoonFamily;
  rarity: BoonRarity;
  /** one-line effect shown on the card */
  text: string;
  /** the longer explanation (tap / hover detail) */
  detail: string;
  max: number;
  /** icon key (src/ui/screens/climb_art.ts) */
  icon: string;
  /** a trade: a cost paid once when picked (shown in red) */
  cost?: string;
  /** max HP the boon removes for the run (offers skip it when the HP left would be under CLIMB_COST_BOON_MIN_HP of the new max) */
  maxHpCost?: number;
  /** HP paid now (Blood Oath); never offered when it would leave the hero under CLIMB_COST_BOON_MIN_HP of max */
  hpCost?: number;
  apply?: (e: RunEffects) => void;
  /** one-time effect on the run when picked (heal, HP cost) */
  onPick?: (run: ClimbRun) => void;
}

const mult = (e: RunEffects, k: 'strikeMult' | 'breakMult' | 'perfectMult', f: number) => { e.mods[k] = (e.mods[k] ?? 1) * f; };
const add = (e: RunEffects, k: 'multiClearUnits' | 'bigClearUnits' | 'firstClearUnits' | 'breakPerClear' | 'turnGuard' | 'timingWiden' | 'perfectHeal' | 'perfectGuardHeal' | 'abilityCdCut', v: number) => { e.mods[k] = (e.mods[k] ?? 0) + v; };

export const BOONS: readonly BoonDef[] = [
  // Steel: Attack
  { id: 'whetstone', name: 'Whetstone', family: 'steel', rarity: 'common', max: 3, icon: 'whetstone', text: '+8% Strike damage', detail: 'Every Strike deals 8% more damage. Stacks.', apply: (e) => mult(e, 'strikeMult', 1.08) },
  { id: 'cleaver', name: 'Cleaver', family: 'steel', rarity: 'common', max: 2, icon: 'cleaver', text: '+1 Attack when a piece clears 2+ lines', detail: 'A single piece that clears two or more lines at once banks +1 extra Attack.', apply: (e) => add(e, 'multiClearUnits', 1) },
  { id: 'opener', name: 'Opener', family: 'steel', rarity: 'common', max: 2, icon: 'opener', text: '+2 Attack banked on turn 1', detail: 'Every fight starts with +2 Attack already in the bank.', apply: (e) => { e.openingUnits += 2; } },
  { id: 'chisel', name: 'Chisel', family: 'steel', rarity: 'rare', max: 2, icon: 'chisel', text: '+1 armor break on every clear', detail: 'While the foe has armor, each clear adds +1 break point.', apply: (e) => add(e, 'breakPerClear', 1) },
  { id: 'headsman', name: 'Headsman', family: 'steel', rarity: 'rare', max: 2, icon: 'headsman', text: 'Armor-breaking strikes deal +30%', detail: 'A Strike that breaks armor deals 30% more damage.', apply: (e) => mult(e, 'breakMult', 1.3) },
  { id: 'landslide', name: 'Landslide', family: 'steel', rarity: 'epic', max: 1, icon: 'landslide', text: '+2 Attack when a piece clears 3+ lines', detail: 'A single piece that clears three or more lines banks +2 extra Attack.', apply: (e) => add(e, 'bigClearUnits', 2) },
  // Ward: Guard and HP
  { id: 'buckler', name: 'Buckler', family: 'ward', rarity: 'common', max: 3, icon: 'buckler', text: '+2 Guard every turn', detail: 'Each turn starts with +2 bonus Guard, above the cap.', apply: (e) => add(e, 'turnGuard', 2) },
  { id: 'hauberk', name: 'Hauberk', family: 'ward', rarity: 'common', max: 3, icon: 'hauberk', text: '+12 max HP and heal 12', detail: 'Raises your max HP by 12 for this run and heals 12 now.', apply: (e) => { e.maxHp += 12; }, onPick: (r) => { r.hp += 12; } },
  { id: 'palisade', name: 'Palisade', family: 'ward', rarity: 'common', max: 2, icon: 'palisade', text: '+6 Guard on turn 1', detail: 'Every fight opens with +6 bonus Guard on the first turn.', apply: (e) => { e.openingGuard += 6; } },
  { id: 'poultice', name: 'Poultice', family: 'ward', rarity: 'rare', max: 2, icon: 'poultice', text: 'Heal 6 HP after each won fight', detail: 'Every fight you win heals 6 HP.', apply: (e) => { e.winHeal += 6; } },
  { id: 'parry', name: 'Parry', family: 'ward', rarity: 'rare', max: 2, icon: 'parry', text: 'A Perfect guard heals 3 HP', detail: 'An enemy attack met with at least one Perfect guard heals 3 HP.', apply: (e) => add(e, 'perfectGuardHeal', 3) },
  { id: 'bastion', name: 'Bastion', family: 'ward', rarity: 'epic', max: 1, icon: 'bastion', text: '+4 Guard every turn', detail: 'Each turn starts with +4 bonus Guard, above the cap.', apply: (e) => add(e, 'turnGuard', 4) },
  // Bell: timing
  { id: 'tuning', name: 'Tuning Fork', family: 'bell', rarity: 'common', max: 2, icon: 'tuning', text: 'Timing windows 15% wider', detail: 'Strike and Guard windows are 15% wider every turn.', apply: (e) => add(e, 'timingWiden', 0.15) },
  { id: 'clapper', name: 'Clapper', family: 'bell', rarity: 'common', max: 3, icon: 'clapper', text: 'Perfect strikes deal +12%', detail: 'A Perfect Strike deals 12% more damage. Stacks.', apply: (e) => mult(e, 'perfectMult', 1.12) },
  { id: 'chime', name: 'Chime', family: 'bell', rarity: 'rare', max: 2, icon: 'chime', text: 'Each Perfect strike heals 3 HP', detail: 'Every Perfect Strike heals 3 HP.', apply: (e) => add(e, 'perfectHeal', 3) },
  { id: 'metronome', name: 'Metronome', family: 'bell', rarity: 'rare', max: 1, icon: 'metronome', text: 'Hero ability recharges 1 turn faster', detail: 'Your hero ability cooldown is 3 turns instead of 4.', apply: (e) => add(e, 'abilityCdCut', 1) },
  { id: 'peal', name: 'Great Peal', family: 'bell', rarity: 'epic', max: 1, icon: 'peal', text: 'Perfect strikes deal +30%', detail: 'A Perfect Strike deals 30% more damage.', apply: (e) => mult(e, 'perfectMult', 1.3) },
  // Wild: trades and one-offs
  { id: 'flask', name: 'Flask', family: 'wild', rarity: 'common', max: 9, icon: 'flask', text: 'Heal 30 HP now', detail: 'Drink now: heal 30 HP. Nothing else.', onPick: (r) => { r.hp += 30; } },
  { id: 'oath', name: 'Blood Oath', family: 'wild', rarity: 'rare', max: 2, icon: 'oath', cost: 'Lose 15 HP now', hpCost: 15, text: '+15% Strike damage', detail: 'Pay 15 HP now (never below 1). Every Strike deals 15% more damage for the rest of the run.', apply: (e) => mult(e, 'strikeMult', 1.15), onPick: (r) => { r.hp = Math.max(1, r.hp - 15); } },
  { id: 'razor', name: 'Razor', family: 'wild', rarity: 'epic', max: 1, icon: 'razor', cost: '-20 max HP', maxHpCost: 20, text: '+25% Strike damage', detail: 'Your max HP drops by 20 for this run. Every Strike deals 25% more damage.', apply: (e) => { e.maxHp -= 20; mult(e, 'strikeMult', 1.25); } },
];
const BOON_BY_ID = new Map(BOONS.map((b) => [b.id, b]));
export const getBoon = (id: string): BoonDef | undefined => BOON_BY_ID.get(id);

export interface FamilyDef { id: Exclude<BoonFamily, 'wild'>; name: string; color: string; sets: Array<{ at: number; text: string; apply: (e: RunEffects) => void }> }
/** Set bonuses: holding this many boons (stacks count) of one family. */
export const FAMILIES: readonly FamilyDef[] = [
  { id: 'steel', name: 'Steel', color: '#f0a35a', sets: [
    { at: 3, text: '+1 Attack on every 2+ line clear', apply: (e) => add(e, 'multiClearUnits', 1) },
    { at: 5, text: '+15% Strike damage', apply: (e) => mult(e, 'strikeMult', 1.15) },
  ] },
  { id: 'ward', name: 'Ward', color: '#7cc4ff', sets: [
    { at: 3, text: '+2 Guard every turn', apply: (e) => add(e, 'turnGuard', 2) },
    { at: 5, text: 'Heal 6 HP after each won fight', apply: (e) => { e.winHeal += 6; } },
  ] },
  { id: 'bell', name: 'Bell', color: '#c9a2ff', sets: [
    { at: 3, text: 'Windows +10% wider, Perfect strikes heal 2', apply: (e) => { add(e, 'timingWiden', 0.1); add(e, 'perfectHeal', 2); } },
    { at: 5, text: 'Perfect strikes deal +20%', apply: (e) => mult(e, 'perfectMult', 1.2) },
  ] },
];
export const familyDef = (id: BoonFamily): FamilyDef | undefined => FAMILIES.find((f) => f.id === id);

export function boonCount(run: Pick<ClimbRun, 'boons'>, id: string): number {
  return run.boons.filter((b) => b === id).length;
}

export function familyCounts(run: Pick<ClimbRun, 'boons'>): Record<BoonFamily, number> {
  const c: Record<BoonFamily, number> = { steel: 0, ward: 0, bell: 0, wild: 0 };
  for (const id of run.boons) { const b = getBoon(id); if (b) c[b.family]++; }
  return c;
}

/** Everything the boons (and set bonuses) add up to. */
export function runEffects(run: Pick<ClimbRun, 'boons'>): RunEffects {
  const e: RunEffects = { mods: {}, maxHp: 0, openingGuard: 0, openingUnits: 0, winHeal: 0 };
  for (const id of run.boons) getBoon(id)?.apply?.(e);
  const counts = familyCounts(run);
  for (const f of FAMILIES) for (const s of f.sets) if (counts[f.id] >= s.at) s.apply(e);
  return e;
}

export function maxHpOf(run: Pick<ClimbRun, 'boons' | 'baseHp'>): number {
  return Math.max(40, run.baseHp + runEffects(run).maxHp);
}

// ---------------------------------------------------------------- calendar

const DAY = 86_400_000;
export const utcDay = (ms: number): number => Math.floor(ms / DAY);

/** ISO-8601 week of a timestamp (UTC): key '2026-W51', plus the ms at which the next week starts. */
export function isoWeek(ms: number): { year: number; week: number; key: string; endsAt: number } {
  const d = new Date(ms);
  const dow = (d.getUTCDay() + 6) % 7; // Monday = 0
  const monday = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - dow);
  const thursday = monday + 3 * DAY;
  const year = new Date(thursday).getUTCFullYear();
  const jan4 = Date.UTC(year, 0, 4);
  const week1 = jan4 - ((new Date(jan4).getUTCDay() + 6) % 7) * DAY;
  const week = 1 + Math.round((monday - week1) / (7 * DAY));
  return { year, week, key: `${year}-W${String(week).padStart(2, '0')}`, endsAt: monday + 7 * DAY };
}

function hashStr(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h >>> 0;
}

/** The weekly seed: the same for every player in that ISO week. */
export const weeklySeed = (weekKey: string): number => mixSeed(hashStr('belfry:' + weekKey), 0x5eed);

/** The weekly run's opening boon (a common one, the same for everyone that week). */
export function weeklyOmen(weekKey: string): string {
  const commons = BOONS.filter((b) => b.rarity === 'common' && b.family !== 'wild');
  return pick(seedState(weeklySeed(weekKey) ^ 0x0de), commons)[0].id;
}

// ---------------------------------------------------------------- save access

export function climbUnlocked(save: Pick<SaveState, 'progress'>): boolean {
  return isMissionCleared(save, 'c1m8');
}

function validRun(r: unknown): r is ClimbRun {
  if (!r || typeof r !== 'object') return false;
  const o = r as Partial<ClimbRun>;
  return typeof o.id === 'string' && typeof o.seed === 'number' && typeof o.floor === 'number' && Array.isArray(o.boons) && Array.isArray(o.path)
    && Array.isArray(o.pool) && o.pool.length > 0 && typeof o.hp === 'number' && typeof o.stage === 'string' && !!o.stats && !!getWeapon(String(o.weapon)) && !!getHero(String(o.hero));
}

/** The Belfry part of the save, read defensively (absent or damaged fields read as empty). */
export function climbOf(save: SaveState): ClimbSave {
  const c = (save as WithClimb).climb;
  if (!c || typeof c !== 'object') return {};
  return { ...c, run: validRun(c.run) ? c.run : null };
}

const withClimb = (save: SaveState, c: ClimbSave): SaveState => ({ ...save, climb: c } as WithClimb);
const cloneRun = (r: ClimbRun): ClimbRun => JSON.parse(JSON.stringify(r)) as ClimbRun;

export function activeRun(save: SaveState): ClimbRun | null {
  return climbOf(save).run ?? null;
}

export const tollUnlocked = (save: SaveState): number => Math.max(0, Math.min(CLIMB_TOLL_MAX, Math.floor(climbOf(save).toll ?? 0)));
export const tollMult = (toll: number): number => 1 + CLIMB_SCORE.tollMult * toll;

// ---------------------------------------------------------------- floors

export const actOf = (floor: number): number => Math.floor(floor / CLIMB_FLOORS_PER_ACT) + 1;
export const floorInAct = (floor: number): number => floor % CLIMB_FLOORS_PER_ACT;

/** Node choices offered on a floor (0-based). One entry = no fork. */
export function floorOptions(seed: number, floor: number): NodeKind[] {
  const k = floorInAct(floor);
  if (k === 0) return ['fight'];
  if (k === CLIMB_FLOORS_PER_ACT - 1) return ['boss'];
  if (k === 1) return ['fight', 'elite'];
  const [order] = shuffle(seedState(mixSeed(seed, 0xf00 + floor)), ['rest', 'treasure', 'fight'] as NodeKind[]);
  const two = order.slice(0, 2);
  return (['fight', 'elite', 'rest', 'treasure'] as NodeKind[]).filter((x) => two.includes(x));
}

/** The whole map (for the floor list). */
export function floorPlan(seed: number): NodeKind[][] {
  return Array.from({ length: FLOORS }, (_, f) => floorOptions(seed, f));
}

// ---------------------------------------------------------------- foes

const hpCurve = (ch: number) => 1 + ENEMY_HP_PER_CHAPTER * (ch - 1);
const dmgCurve = (ch: number) => 1 + ENEMY_DAMAGE_PER_CHAPTER * (ch - 1);

function scaleIntents(p: readonly Intent[], f: number): Intent[] {
  return p.map((i) => ({ ...i, damage: Math.max(i.damage > 0 ? 1 : 0, Math.round(i.damage * f)) }));
}

/** A roster enemy rescaled: HP x hpF, intent damage x dmgF, armor + armorAdd (thorn bursts scale with damage). */
export function scaleEnemy(e: EnemyDef, hpF: number, dmgF: number, armorAdd = 0): EnemyDef {
  const out: EnemyDef = { ...e, maxHp: Math.max(20, Math.round(e.maxHp * hpF)), armor: Math.max(0, e.armor + armorAdd), pattern: scaleIntents(e.pattern, dmgF) };
  if (e.boss) out.boss = { ...e.boss, phases: e.boss.phases.map((ph) => ({ ...ph, pattern: scaleIntents(ph.pattern, dmgF) })) };
  if (e.mechanics) out.mechanics = e.mechanics.map((m) => (m.kind === 'thorns' ? { ...m, damage: Math.max(1, Math.round(m.damage * dmgF)) } : { ...m }));
  return out;
}

const floorHp = (floor: number) => CLIMB_HP.base + CLIMB_HP.perFloor * floor;
const floorDmg = (floor: number) => CLIMB_DMG.base + CLIMB_DMG.perFloor * floor;

/** The foe of a floor for a node kind (deterministic from the run seed and the floor). */
export function encounterFor(run: Pick<ClimbRun, 'seed' | 'pool' | 'toll'>, floor: number, kind: NodeKind): EncounterDef {
  const pool = run.pool.length ? run.pool : [1];
  let rng = seedState(mixSeed(run.seed, 0xe00 + floor * 7 + (kind === 'elite' ? 1 : kind === 'boss' ? 2 : 0)));
  const toll = run.toll;
  const tHp = 1 + (toll >= 1 ? CLIMB_TOLL.hpPct : 0);
  const tDmg = 1 + (toll >= 2 ? CLIMB_TOLL.dmgPct : 0);
  const tArmor = toll >= 4 ? CLIMB_TOLL.armor : 0;
  if (kind === 'boss') {
    // one boss per act, all different while the pool allows
    const act = actOf(floor);
    const [order] = shuffle(seedState(mixSeed(run.seed, 0xb055)), pool);
    const ch = order[(act - 1) % order.length];
    const b = ROSTER[ch - 1].boss;
    const hpF = (floorHp(floor) * CLIMB_BOSS.hp * tHp * (toll >= 5 ? 1 + CLIMB_TOLL.bossHp : 1)) / (hpCurve(ch) * (BOSS_HP_BY_CHAPTER[ch] ?? 1));
    const dmgF = (floorDmg(floor) * CLIMB_BOSS.dmg * tDmg) / (dmgCurve(ch) * (BOSS_DAMAGE_BY_CHAPTER[ch] ?? 1));
    return { enemy: scaleEnemy(b, hpF, dmgF, tArmor), startCells: [], elements: true, ult: true };
  }
  let ch: number;
  [ch, rng] = pick(rng, pool);
  let base: EnemyDef;
  [base, rng] = pick(rng, ROSTER[ch - 1].regulars as readonly EnemyDef[]);
  // start the intent loop at a seeded step so repeat foes read differently
  let r: number;
  [r, rng] = nextFloat(rng);
  const k = base.pattern.length > 1 ? Math.floor(r * base.pattern.length) : 0;
  const rotated: EnemyDef = k ? { ...base, pattern: [...base.pattern.slice(k), ...base.pattern.slice(0, k)] } : base;
  const elite = kind === 'elite';
  const hpF = (floorHp(floor) * (elite ? CLIMB_ELITE.hp : 1) * tHp) / (hpCurve(ch) * (CHAPTER_HP_TUNE[ch] ?? 1));
  const dmgF = (floorDmg(floor) * (elite ? CLIMB_ELITE.dmg : 1) * tDmg) / (dmgCurve(ch) * (CHAPTER_DAMAGE_TUNE[ch] ?? 1));
  const e = scaleEnemy(rotated, hpF, dmgF, tArmor + (elite ? 2 : 0));
  if (elite) { e.id = `${base.id}_elite`; e.name = `Veteran ${base.name}`; }
  return { enemy: e, startCells: [], elements: true, ult: true };
}

/** Combat options for the current fight (the same on resume: the state is saved, these only seed turn 1). */
export function fightSetup(run: ClimbRun): { encounter: EncounterDef; mods: CombatMods; maxHp: number } {
  const kind = run.path[run.floor] ?? 'fight';
  return { encounter: encounterFor(run, run.floor, kind), mods: mergeMods(runEffects(run).mods, run.runes) ?? {}, maxHp: maxHpOf(run) };
}

function newCombat(run: ClimbRun): CombatState {
  const { encounter, mods, maxHp } = fightSetup(run);
  const eff = runEffects(run);
  const weapon = getWeapon(run.weapon)!;
  return createCombat(encounter, {
    hero: run.hero, weapon, maxHp, hp: Math.max(1, Math.min(maxHp, run.hp)), seed: mixSeed(run.seed, 0xc0 + run.floor),
    openingGuard: eff.openingGuard, openingUnits: eff.openingUnits, mods, ult: run.ult,
  });
}

// ---------------------------------------------------------------- offers

const SOURCE_CODE: Record<OfferSource, number> = { fight: 1, elite: 2, boss: 3, treasure: 4, train: 5 };

/** What an HP-cost boon would leave: HP and max HP after the pick, and the share of max HP it removes. */
export function boonCostPreview(run: Pick<ClimbRun, 'boons' | 'baseHp' | 'hp'>, b: Pick<BoonDef, 'maxHpCost' | 'hpCost'>): { hp: number; max: number; share: number } | null {
  if (!b.maxHpCost && !b.hpCost) return null;
  const max0 = maxHpOf(run);
  const max = Math.max(40, max0 - (b.maxHpCost ?? 0));
  const hp = Math.max(1, Math.min(max, run.hp - (b.hpCost ?? 0)));
  const share = b.maxHpCost ? (max0 - max) / max0 : (Math.min(run.hp, max0) - hp) / max0;
  return { hp, max, share };
}
/** False when an HP-cost boon would leave the hero under CLIMB_COST_BOON_MIN_HP of max HP (critic P1-33: Razor offered at 10 HP). */
function costSafe(run: Pick<ClimbRun, 'boons' | 'baseHp' | 'hp'>, b: BoonDef): boolean {
  const p = boonCostPreview(run, b);
  return !p || p.hp >= p.max * CLIMB_COST_BOON_MIN_HP;
}

/**
 * Expected danger of a node for the map (elite and boss): the hardest single hit and a rough HP cost of the fight
 * (average move x turns to kill at ~22 damage a turn x 0.55 for guards). A display aid, not a promise.
 */
export function nodeDanger(run: ClimbRun, floor: number, kind: NodeKind): { maxHit: number; estLoss: number; level: 'fair' | 'high' | 'deadly' } | null {
  if (kind !== 'elite' && kind !== 'boss' && kind !== 'fight') return null;
  const e = encounterFor(run, floor, kind).enemy;
  const moves = [...e.pattern, ...(e.boss?.phases.flatMap((p) => p.pattern) ?? [])].filter((i) => i.damage > 0);
  if (!moves.length) return { maxHit: 0, estLoss: 0, level: 'fair' };
  const maxHit = Math.max(...moves.map((i) => i.damage));
  const avg = moves.reduce((n, i) => n + i.damage, 0) / moves.length;
  const turns = Math.max(4, Math.min(14, e.maxHp / 22));
  const estLoss = Math.round(avg * turns * 0.55);
  const hp = Math.max(1, run.hp);
  return { maxHit, estLoss, level: estLoss >= hp * 0.9 ? 'deadly' : estLoss >= hp * 0.5 ? 'high' : 'fair' };
}

/** Three distinct boons for a draft. Weekly runs ignore the family bias so offers match for everyone. */
export function offerFor(run: ClimbRun, source: OfferSource): string[] {
  let rng = seedState(mixSeed(run.seed, 0xd00 + run.floor * 13 + SOURCE_CODE[source]));
  const w = CLIMB_OFFER_WEIGHTS[source];
  const rw = (r: BoonRarity) => (r === 'common' ? w[0] : r === 'rare' ? w[1] : w[2]);
  const counts = familyCounts(run);
  const cands = BOONS.filter((b) => boonCount(run, b.id) < b.max && costSafe(run, b));
  const byRarity = (r: BoonRarity) => cands.filter((b) => b.rarity === r);
  const out: string[] = [];
  for (let i = 0; i < 3; i++) {
    const left = cands.filter((b) => !out.includes(b.id));
    if (!left.length) break;
    // rarity first (only rarities that still have candidates), then a boon of that rarity
    const rar = (['common', 'rare', 'epic'] as BoonRarity[]).filter((r) => rw(r) > 0 && byRarity(r).some((b) => !out.includes(b.id)));
    let rarity: BoonRarity;
    if (rar.length) [rarity, rng] = weightedPick(rng, rar, rw);
    else rarity = left[0].rarity;
    const inR = left.filter((b) => b.rarity === rarity);
    let b: BoonDef;
    [b, rng] = weightedPick(rng, inR.length ? inR : left, (x) => (run.weekly ? 1 : 1 + (x.family !== 'wild' && counts[x.family] > 0 ? 0.6 : 0)));
    out.push(b.id);
  }
  return out;
}

// ---------------------------------------------------------------- run lifecycle

export interface StartOptions { hero: HeroId; weapon: string; toll?: number; weekly?: boolean; nowMs: number; seed: number }
export type RunResult = { save: SaveState; error?: string };

const freshStats = (): ClimbRunStats => ({ kills: 0, elites: 0, bosses: 0, perfects: 0, noHit: 0, damage: 0, turns: 0 });

/** Start a run (one at a time). Weekly runs use the week's seed, every chapter's roster and Toll 0. */
export function startRun(save: SaveState, o: StartOptions): RunResult {
  if (!climbUnlocked(save)) return { save, error: 'locked' };
  const c = climbOf(save);
  if (c.run) return { save, error: 'run_active' };
  if (!save.unlockedHeroes.includes(o.hero)) return { save, error: 'hero_locked' };
  if (!save.ownedWeapons.includes(o.weapon) || !getWeapon(o.weapon)) return { save, error: 'weapon_locked' };
  const week = o.weekly ? isoWeek(o.nowMs).key : undefined;
  const toll = o.weekly ? 0 : Math.max(0, Math.min(tollUnlocked(save), Math.floor(o.toll ?? 0)));
  if (!o.weekly && (o.toll ?? 0) > tollUnlocked(save)) return { save, error: 'toll_locked' };
  const seed = week ? weeklySeed(week) : mixSeed(o.seed >>> 0, save.nextTx);
  const hero = getHero(o.hero)!;
  const skin = save.loadout.hero === o.hero ? save.loadout.skin : save.heroLoadouts[o.hero]?.skin ?? DEFAULT_SKIN[o.hero];
  const pool = week ? Array.from({ length: 10 }, (_, i) => i + 1) : Array.from({ length: highestUnlockedChapter(save) }, (_, i) => i + 1);
  const run: ClimbRun = {
    id: `bf${o.nowMs.toString(36)}${(seed >>> 0).toString(36)}`, seed, startedAt: o.nowMs, toll, hero: o.hero, weapon: o.weapon, skin,
    baseHp: hero.maxHp, hp: hero.maxHp, pool, floor: 0, path: [], stage: 'map', boons: [], offer: null, combat: null, stats: freshStats(), end: null,
  };
  const rm = runeMods(save, { hero: o.hero });
  if (rm) run.runes = rm;
  if (week) { run.weekly = week; run.boons.push(weeklyOmen(week)); }
  run.hp = Math.round(maxHpOf(run) * (toll >= 5 ? CLIMB_TOLL.startHp : 1));
  return { save: withClimb({ ...save, nextTx: save.nextTx + 1 }, { ...c, run }) };
}

const putRun = (save: SaveState, run: ClimbRun): SaveState => withClimb(save, { ...climbOf(save), run });

/** Choose a node on the current floor (map stage). Fights create their combat state here. */
export function chooseNode(save: SaveState, kind: NodeKind): RunResult {
  const cur = activeRun(save);
  if (!cur || cur.stage !== 'map') return { save, error: 'not_on_map' };
  if (!floorOptions(cur.seed, cur.floor).includes(kind)) return { save, error: 'not_offered' };
  const run = cloneRun(cur);
  run.path[run.floor] = kind;
  if (kind === 'rest') run.stage = 'rest';
  else if (kind === 'treasure') { run.stage = 'draft'; run.offer = { ids: offerFor(run, 'treasure'), source: 'treasure', floor: run.floor }; }
  else { run.stage = 'fight'; run.combat = newCombat(run); }
  return { save: putRun(save, run) };
}

/** The combat screen saves the live fight after every committed action. */
export function saveFight(save: SaveState, state: CombatState, timing?: unknown): SaveState {
  const cur = activeRun(save);
  if (!cur || cur.stage !== 'fight') return save;
  const next: ClimbRun = { ...cur, combat: state };
  if (timing) next.timing = timing; else delete next.timing;
  return putRun(save, next);
}

/** A fight ended (state.phase victory or defeat). Moves the run to its draft, or to the end. */
export function finishFight(save: SaveState, state: CombatState): RunResult {
  const cur = activeRun(save);
  if (!cur || cur.stage !== 'fight') return { save, error: 'no_fight' };
  if (state.phase !== 'victory' && state.phase !== 'defeat') return { save, error: 'fight_not_over' };
  const run = cloneRun(cur);
  const kind = run.path[run.floor] ?? 'fight';
  run.stats.perfects += state.stats.perfectStrikes + state.stats.perfectGuards;
  run.stats.damage += state.stats.damageTaken;
  run.stats.turns += state.stats.turns;
  run.combat = null;
  if (state.ult) run.ult = state.ult; else delete run.ult;
  delete run.timing;
  if (state.phase === 'defeat') {
    run.hp = 0;
    run.stage = 'end';
    run.end = { won: false, reason: 'fall', floor: run.floor };
    return { save: putRun(save, run) };
  }
  if (kind === 'elite') run.stats.elites++;
  else if (kind === 'boss') run.stats.bosses++;
  else run.stats.kills++;
  if (state.stats.damageTaken === 0) run.stats.noHit++;
  const max = maxHpOf(run);
  const kindHeal = kind === 'boss' ? Math.round(max * CLIMB_BOSS_HEAL) : kind === 'elite' ? Math.round(max * CLIMB_ELITE_HEAL) : 0;
  run.hp = Math.min(max, Math.max(1, state.hp) + runEffects(run).winHeal + kindHeal);
  if (kind === 'boss' && run.floor >= FLOORS - 1) {
    run.floor = FLOORS;
    run.stage = 'end';
    run.end = { won: true, reason: 'win', floor: FLOORS };
    return { save: putRun(save, run) };
  }
  const source: OfferSource = kind === 'elite' ? 'elite' : kind === 'boss' ? 'boss' : 'fight';
  run.stage = 'draft';
  run.offer = { ids: offerFor(run, source), source, floor: run.floor };
  return { save: putRun(save, run) };
}

function advance(run: ClimbRun): void {
  run.floor += 1;
  run.stage = 'map';
  run.offer = null;
}

/** Take one boon from the offer (or skip with null), then climb to the next floor. */
export function pickBoon(save: SaveState, id: string | null): RunResult {
  const cur = activeRun(save);
  if (!cur || cur.stage !== 'draft' || !cur.offer) return { save, error: 'no_draft' };
  if (id !== null && !cur.offer.ids.includes(id)) return { save, error: 'not_offered' };
  const run = cloneRun(cur);
  if (id !== null) {
    const b = getBoon(id)!;
    run.boons.push(id);
    b.onPick?.(run);
  }
  run.hp = Math.max(1, Math.min(maxHpOf(run), run.hp));
  advance(run);
  return { save: putRun(save, run) };
}

/** Rest floor: heal, or train (draft a boon instead). */
export function restChoice(save: SaveState, choice: 'heal' | 'train'): RunResult {
  const cur = activeRun(save);
  if (!cur || cur.stage !== 'rest') return { save, error: 'not_resting' };
  const run = cloneRun(cur);
  if (choice === 'heal') {
    const max = maxHpOf(run);
    run.hp = Math.min(max, run.hp + restHeal(run));
    advance(run);
  } else {
    run.stage = 'draft';
    run.offer = { ids: offerFor(run, 'train'), source: 'train', floor: run.floor };
  }
  return { save: putRun(save, run) };
}

export const restHeal = (run: ClimbRun): number => Math.round(maxHpOf(run) * (run.toll >= 3 ? CLIMB_REST_HEAL_TOLL : CLIMB_REST_HEAL));

/** Give up the run (explicit, behind a confirm in the UI). Floors already cleared still score and pay. */
export function abandonRun(save: SaveState): RunResult {
  const cur = activeRun(save);
  if (!cur) return { save, error: 'no_run' };
  if (cur.stage === 'end') return { save };
  const run = cloneRun(cur);
  run.combat = null;
  run.offer = null;
  run.stage = 'end';
  run.end = { won: false, reason: 'abandon', floor: run.floor };
  return { save: putRun(save, run) };
}

// ---------------------------------------------------------------- score and rewards

export function scoreOf(run: Pick<ClimbRun, 'floor' | 'stats' | 'toll' | 'end'>): { score: number; rows: ScoreRow[]; mult: number } {
  const s = run.stats;
  const won = !!run.end?.won;
  const rows: ScoreRow[] = [
    { key: 'floors', label: 'Floors climbed', count: run.floor, value: run.floor * CLIMB_SCORE.floor },
    { key: 'kills', label: 'Foes defeated', count: s.kills, value: s.kills * CLIMB_SCORE.kill },
    { key: 'elites', label: 'Elites defeated', count: s.elites, value: s.elites * CLIMB_SCORE.elite },
    { key: 'bosses', label: 'Bosses defeated', count: s.bosses, value: s.bosses * CLIMB_SCORE.boss },
    { key: 'perfects', label: 'Perfects', count: s.perfects, value: s.perfects * CLIMB_SCORE.perfect },
    { key: 'noHit', label: 'Untouched fights', count: s.noHit, value: s.noHit * CLIMB_SCORE.noHit },
  ];
  if (won) rows.push({ key: 'clear', label: 'Belfry cleared', count: 1, value: CLIMB_SCORE.clear });
  const mult = tollMult(run.toll);
  const base = rows.reduce((n, r) => n + r.value, 0);
  return { score: Math.round(base * mult), rows: rows.filter((r) => r.count > 0), mult };
}

/** Rewards before caps. */
export function rawRewards(run: Pick<ClimbRun, 'floor' | 'stats' | 'toll'>): { tokens: number; xp: number; chests: number } {
  const R = CLIMB_REWARD;
  const acts = run.stats.bosses;
  return {
    tokens: Math.round((run.floor * R.tokensPerFloor + acts * R.tokensPerAct) * (1 + R.tollBonus * run.toll)),
    xp: run.floor * R.xpPerFloor + acts * R.xpPerAct,
    chests: Math.max(0, acts - R.chestFromAct + 1),
  };
}

/**
 * Pay a finished run once (idempotent by run id): score and records, tokens and XP (daily caps), act chests (weekly cap),
 * Toll unlock. Clears the run and stores the summary as `climb.last`. A second call returns the stored summary.
 */
export function claimRunRewards(save: SaveState, nowMs: number): { save: SaveState; summary: RunSummary | null } {
  const c = climbOf(save);
  const run = c.run;
  if (!run || run.stage !== 'end' || !run.end) return { save, summary: c.last ?? null };
  if ((c.paid ?? []).includes(run.id)) return { save: withClimb(save, { ...c, run: null }), summary: c.last ?? null };
  const R = CLIMB_REWARD;
  const { score, rows, mult } = scoreOf(run);
  const raw = rawRewards(run);
  const day = utcDay(nowMs);
  const dayRec = c.day && c.day.day === day ? c.day : { day, tokens: 0, xp: 0 };
  const week = isoWeek(nowMs).key;
  const wkRec = c.wk && c.wk.week === week ? c.wk : { week, chests: 0 };
  const tokens = Math.max(0, Math.min(raw.tokens, R.dailyTokenCap - dayRec.tokens));
  const xp = Math.max(0, Math.min(raw.xp, R.dailyXpCap - dayRec.xp));
  const chestN = Math.max(0, Math.min(raw.chests, R.weeklyChestCap - wkRec.chests));

  let s: SaveState = { ...save, tokens: save.tokens + tokens };
  const chests: string[] = [];
  const chapter = Math.max(1, Math.min(10, highestUnlockedChapter(s)));
  for (let i = 0; i < chestN; i++) {
    const id = `belfry_${run.id}_${i}`;
    if (!s.chests.some((x) => x.id === id)) { s = { ...s, chests: [...s.chests, makeChest(s, id, chapter, 'belfry')] }; chests.push(id); }
  }
  const runes: RuneGain[] = [];
  for (let act = 1; act <= run.stats.bosses; act++) {
    const rn = grantRuneOnce(s, `bf:${act}`, 'belfry', { weights: RUNE_WEIGHTS_HIGH });
    s = rn.save;
    if (rn.gain) runes.push(rn.gain);
  }
  let xpSummary: XpSummary | undefined;
  if (xp > 0) {
    const xa = awardXp(s, [{ key: 'belfry', label: `${CLIMB_NAME} run`, amount: xp }]);
    s = xa.save;
    xpSummary = summaryOf(xa);
  }

  const prevBest = c.best?.[run.hero] ?? 0;
  const newBest = !run.weekly && score > prevBest;
  const weeklyRec = c.weekly && c.weekly.week === week ? c.weekly : { week, best: 0, runs: 0, floor: 0 };
  const isThisWeek = run.weekly === week;
  const newWeeklyBest = isThisWeek && score > weeklyRec.best;
  const curToll = Math.max(0, Math.floor(c.toll ?? 0));
  const tollUp = run.end.won && !run.weekly && run.toll >= curToll && curToll < CLIMB_TOLL_MAX ? curToll + 1 : null;

  const summary: RunSummary = {
    runId: run.id, won: run.end.won, reason: run.end.reason, floors: run.floor, acts: run.stats.bosses, toll: run.toll, hero: run.hero, weapon: run.weapon,
    ...(run.weekly ? { weekly: run.weekly } : {}), boons: run.boons.slice(), stats: { ...run.stats }, score, rows, tollMult: mult,
    tokens, xp, chests, capped: { tokens: tokens < raw.tokens, xp: xp < raw.xp, chests: chestN < raw.chests },
    prevBest: run.weekly ? (isThisWeek ? weeklyRec.best : 0) : prevBest, newBest, newWeeklyBest, tollUnlocked: tollUp, ...(xpSummary ? { xpSummary } : {}), ...(runes.length ? { runes } : {}),
  };
  const next: ClimbSave = {
    ...c,
    run: null,
    best: newBest ? { ...(c.best ?? {}), [run.hero]: score } : c.best ?? {},
    bestFloor: Math.max(c.bestFloor ?? 0, run.floor),
    weekly: isThisWeek ? { week, best: Math.max(weeklyRec.best, score), runs: weeklyRec.runs + 1, floor: Math.max(weeklyRec.floor, run.floor) } : c.weekly,
    toll: tollUp ?? curToll,
    runs: (c.runs ?? 0) + 1,
    wins: (c.wins ?? 0) + (run.end.won ? 1 : 0),
    day: { day, tokens: dayRec.tokens + tokens, xp: dayRec.xp + xp },
    wk: { week, chests: wkRec.chests + chests.length },
    paid: [...(c.paid ?? []), run.id].slice(-20),
    last: summary,
  };
  return { save: featEvent(withClimb(s, next), { kind: 'runEnd', id: run.id, floor: run.floor, score, heat: run.toll, won: run.end.won }), summary }; // Feats (core/feat_stats.ts)
}

/** Remaining income today / this week (for the hub's small print). */
export function incomeLeft(save: SaveState, nowMs: number): { tokens: number; xp: number; chests: number } {
  const c = climbOf(save);
  const day = utcDay(nowMs), week = isoWeek(nowMs).key;
  const d = c.day && c.day.day === day ? c.day : { tokens: 0, xp: 0 };
  const w = c.wk && c.wk.week === week ? c.wk : { chests: 0 };
  return { tokens: Math.max(0, CLIMB_REWARD.dailyTokenCap - d.tokens), xp: Math.max(0, CLIMB_REWARD.dailyXpCap - d.xp), chests: Math.max(0, CLIMB_REWARD.weeklyChestCap - w.chests) };
}

/** This week's best (0 when none yet this week). */
export function weeklyBest(save: SaveState, nowMs: number): { best: number; runs: number; floor: number } {
  const w = climbOf(save).weekly;
  const key = isoWeek(nowMs).key;
  return w && w.week === key ? { best: w.best, runs: w.runs, floor: w.floor } : { best: 0, runs: 0, floor: 0 };
}

/** Title for the fight HUD, e.g. "Belfry 5/12 • Elite". */
export function fightTitle(run: ClimbRun): string {
  const kind = run.path[run.floor] ?? 'fight';
  return `${CLIMB_NAME} ${run.floor + 1}/${FLOORS}${kind === 'elite' ? ' • Elite' : kind === 'boss' ? ' • Boss' : ''}`;
}
