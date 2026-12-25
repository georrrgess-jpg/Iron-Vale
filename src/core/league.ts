/**
 * IRONVALE — the Proving Grounds: a ranked league against AI rival champions (pure core; UI in src/ui/screens/league*.ts).
 *
 * Glory is the one number. Every 100 Glory is a division; three divisions (III, II, I) make a tier:
 * Iron, Bronze, Steel, Sapphire, Ember and Frost (the top tier, "Frost Champion"). Glory above Frost I keeps counting.
 *  - A fight is against one of three challengers drawn for you (Contender below you, Rival level with you, Champion above you).
 *    Each challenger is a procedurally named champion: a roster foe rescaled to the challenger's rank, plus one TWIST rule.
 *  - Wins earn Glory (base + upset bonus + streak bonus + flawless bonus); the first LEAGUE_RANKED_PER_DAY fights of each UTC day are
 *    RANKED and pay bonus Glory and more XP. Losses cost a little Glory, never drop you below the floor of your tier, and the
 *    promotion shield (granted on every promotion) absorbs one loss that would drop you out of a fresh division.
 *  - Reaching a tier for the first time ever pays its tier reward once (chests, Aurora Vaults at Ember and Frost, modest tokens,
 *    profile frames and titles). Winning LEAGUE_DAILY_WINS bouts in a UTC day pays the Daily Spoils (a Victory Chest).
 *  - Seasons are ISO weeks. Twenty simulated rivals climb a deterministic leaderboard through the week; when the week ends the
 *    season settles once (a placement chest that scales with place, claimed on the league screen; the first-ever 1st place is an
 *    Aurora Vault and the Season Champion title) and Glory soft-resets one tier down.
 *
 * Persistence: everything lives in save.league (optional, additive, read defensively). The live fight (encounter, combat state,
 * open timing prompt) is saved after every committed action, so a reload resumes exactly, like the Belfry.
 * Deterministic: no Date.now, no Math.random. Time comes in as `nowMs`; randomness from seeded mixes of the league seed.
 */
import type { CombatState, EncounterDef, EnemyDef, HeroId, SaveState } from './types';
import type { CombatMods } from './mods';
import { RUNE_WEIGHTS_HIGH, grantRuneOnce, mergeMods, runeMods, type RuneGain } from './runes';
import { createCombat } from './combat';
import { mixSeed } from './prng';
import { nextFloat, nextInt, pick, seedState } from './rng';
import { ROSTER } from './content/enemies';
import { getHero, getWeapon, WEAPONS, HEROES } from './content/items';
import { MISSIONS, bossMissionId, getMission, highestUnlockedChapter, isMissionCleared } from './content/campaign';
import { grantVault, makeChest } from './chest';
import { awardXp, summaryOf, type XpSummary } from './xp';
import { CHAPTER_DAMAGE_TUNE, CHAPTER_HP_TUNE, ENEMY_DAMAGE_PER_CHAPTER, ENEMY_HP_PER_CHAPTER } from './balance';
import { isoWeek, scaleEnemy, utcDay } from './run';
export { LEAGUE_FRAMES, leagueFrames } from './league_frames';

// ---------------------------------------------------------------- names and tuning

export const LEAGUE_NAME = 'Proving Grounds';
export const DIV_GLORY = 100;
export const DIVISIONS = 3;
export const LEAGUE_RANKED_PER_DAY = 3;
export const LEAGUE_MIN_SEASON_FIGHTS = 3;
export const LEAGUE_RIVALS = 20;
/** Wins in one UTC day (ranked or spar) that pay the Daily Spoils chest. */
export const LEAGUE_DAILY_WINS = 3;

export type TierId = 'iron' | 'bronze' | 'steel' | 'sapphire' | 'ember' | 'frost';
export interface TierDef { id: TierId; name: string; /** full rank name at the top tier */ title: string; color: string; hi: string; lo: string }
export const TIERS: readonly TierDef[] = [
  { id: 'iron', name: 'Iron', title: 'Iron', color: '#8C9AAB', hi: '#D4DEE9', lo: '#3A4656' },
  { id: 'bronze', name: 'Bronze', title: 'Bronze', color: '#C9814A', hi: '#FFC58F', lo: '#5A2F16' },
  { id: 'steel', name: 'Steel', title: 'Steel', color: '#9FC3E0', hi: '#F0F8FF', lo: '#2C4A66' },
  { id: 'sapphire', name: 'Sapphire', title: 'Sapphire', color: '#3B8BFF', hi: '#A8D4FF', lo: '#0E2A6B' },
  { id: 'ember', name: 'Ember', title: 'Ember', color: '#FF7A3A', hi: '#FFD0A8', lo: '#6B1E08' },
  { id: 'frost', name: 'Frost', title: 'Frost Champion', color: '#62E6FF', hi: '#E8FDFF', lo: '#0B4A66' },
];
export const RANK_MAX = TIERS.length * DIVISIONS - 1; // 17 = Frost I
const ROMAN = ['III', 'II', 'I'];

/** Glory tuning (all integers). */
export const GLORY = {
  win: 20,
  /** extra on a ranked (first three of the day) win */
  ranked: 14,
  /** +per consecutive win before this one, capped */
  streakStep: 4, streakCap: 3,
  flawless: 4,
  /** upset bonus: (their Glory - yours) / upsetDiv, clamped */
  upsetDiv: 12, upsetMin: -6, upsetMax: 10,
  /** loss: base + per tier index; spar (unranked) losses cost half */
  loss: 6, lossPerTier: 2,
} as const;

/** XP (player level) per fight, capped per UTC day; promotions pay on top (not capped). Tokens never come from single fights. */
export const LEAGUE_XP = { rankedWin: 40, rankedLoss: 12, sparWin: 15, sparLoss: 0, promotion: 50, dailyCap: 320 } as const;

/** victory = Victory Chest, epic = Victory Chest with the Epic+ guarantee, vault = Aurora Vault (src/core/chest.ts grantVault). */
export type ChestKind = 'victory' | 'epic' | 'vault';
export interface LeagueReward { tokens: number; xp: number; chest: ChestKind | null; frame?: string; title?: string }

/**
 * Paid once ever, when a tier is reached for the first time (index = tier index; Iron is the start).
 * The prizes are chests and cosmetics first; tokens stay modest: 110 for the whole ladder (a Legendary weapon costs 120).
 */
export const TIER_REWARDS: readonly (LeagueReward | null)[] = [
  null,
  { tokens: 10, xp: 100, chest: 'victory' },
  { tokens: 15, xp: 150, chest: 'epic', title: 'Steelsworn' },
  { tokens: 20, xp: 200, chest: 'epic', frame: 'frame_league_sapphire' },
  { tokens: 25, xp: 250, chest: 'vault', frame: 'frame_league_ember' },
  { tokens: 40, xp: 400, chest: 'vault', frame: 'frame_league_frost', title: 'Frost Champion' },
];

/** Titles in prestige order (the hub shows the best one owned). */
export const LEAGUE_TITLES: readonly string[] = ['Frost Champion', 'Season Champion', 'Steelsworn'];
export const bestTitle = (titles: readonly string[] | undefined): string | null => LEAGUE_TITLES.find((t) => titles?.includes(t)) ?? titles?.[titles.length - 1] ?? null;

/** Placement bands (1-based place, inclusive upper bound) for the standings sheet. */
export const SEASON_BANDS: ReadonlyArray<{ upTo: number; label: string }> = [
  { upTo: 1, label: '1st' }, { upTo: 3, label: '2nd–3rd' }, { upTo: 10, label: '4th–10th' }, { upTo: 99, label: '11th+' },
];

/**
 * Season placement rewards (1-based place): a placement chest that scales with the band, XP and modest tokens (at most 30 a
 * week). Requires LEAGUE_MIN_SEASON_FIGHTS fights that season. The first-ever 1st place is upgraded to an Aurora Vault and the
 * Season Champion title when claimed (see claimSeason).
 */
export function seasonReward(place: number): LeagueReward {
  if (place <= 1) return { tokens: 30, xp: 250, chest: 'epic' };
  if (place <= 3) return { tokens: 20, xp: 180, chest: 'epic' };
  if (place <= 10) return { tokens: 12, xp: 120, chest: 'victory' };
  return { tokens: 5, xp: 70, chest: 'victory' };
}
/** The one-time crown for a first-ever 1st place. */
export const FIRST_CROWN: LeagueReward = { tokens: 30, xp: 250, chest: 'vault', title: 'Season Champion' };
/** Daily Spoils: a Victory Chest for LEAGUE_DAILY_WINS wins in a UTC day (once a day). */
export const DAILY_SPOILS: LeagueReward = { tokens: 0, xp: 0, chest: 'victory' };

// ---------------------------------------------------------------- ranks

export interface RankInfo {
  index: number; tier: TierDef; tierIndex: number;
  /** 3, 2 or 1 (III, II, I) */
  div: number; divLabel: string;
  name: string;
  floor: number; next: number | null;
  /** 0..1 within the division (1 at the top division once past its 100) */
  progress: number;
  tierFloor: number;
  top: boolean;
}

export function rankOf(glory: number): RankInfo {
  const g = Math.max(0, Math.floor(glory));
  const index = Math.min(RANK_MAX, Math.floor(g / DIV_GLORY));
  const tierIndex = Math.floor(index / DIVISIONS);
  const tier = TIERS[tierIndex];
  const d = index % DIVISIONS;
  const floor = index * DIV_GLORY;
  const top = index === RANK_MAX;
  const next = top ? null : floor + DIV_GLORY;
  return {
    index, tier, tierIndex, div: DIVISIONS - d, divLabel: ROMAN[d], name: `${tier.title} ${ROMAN[d]}`,
    floor, next, progress: top ? Math.min(1, (g - floor) / DIV_GLORY) : (g - floor) / DIV_GLORY, tierFloor: tierIndex * DIVISIONS * DIV_GLORY, top,
  };
}
export const rankName = (index: number): string => rankOf(Math.max(0, Math.min(RANK_MAX, index)) * DIV_GLORY).name;

// ---------------------------------------------------------------- twists

export type TwistId = 'ironclad' | 'colossus' | 'glass' | 'berserk' | 'duelist' | 'warded' | 'bulwark';
export interface TwistDef { id: TwistId; name: string; text: string; /** hard twists go to Champions */ hard: boolean }
export const TWISTS: readonly TwistDef[] = [
  { id: 'ironclad', name: 'Ironclad', text: 'Wears +4 armor. Break it first.', hard: true },
  { id: 'colossus', name: 'Colossus', text: '+25% HP, but hits 10% softer.', hard: false },
  { id: 'glass', name: 'Glass Fury', text: '20% less HP, hits 20% harder.', hard: true },
  { id: 'berserk', name: 'Berserker', text: 'Below half HP, hits 30% harder.', hard: true },
  { id: 'duelist', name: 'Duelist', text: 'Your Perfect strikes deal +25%. Foe hits 12% harder.', hard: false },
  { id: 'warded', name: 'Spellward', text: 'Shielded every other turn (half damage). 10% less HP.', hard: true },
  { id: 'bulwark', name: 'Bulwark Pact', text: 'You gain +2 Guard every turn. Foe has +15% HP.', hard: false },
];
export const getTwist = (id: string): TwistDef => TWISTS.find((t) => t.id === id) ?? TWISTS[0];

// ---------------------------------------------------------------- rivals

export type Slot = 'contender' | 'rival' | 'champion';
export const SLOTS: readonly Slot[] = ['contender', 'rival', 'champion'];
export const SLOT_LABEL: Record<Slot, string> = { contender: 'Contender', rival: 'Rival', champion: 'Champion' };

export interface Challenger {
  id: string;
  slot: Slot;
  name: string;
  epithet: string;
  /** roster foe whose moves (and art) the champion fights with */
  enemyId: string;
  chapter: number;
  /** display weapon (a weapon id) */
  weapon: string;
  glory: number;
  twist: TwistId;
  seed: number;
}

const FIRST = ['Kael', 'Brisa', 'Torvald', 'Isolde', 'Varn', 'Maren', 'Osric', 'Sella', 'Dagny', 'Corvin', 'Ylva', 'Harrow', 'Ketil', 'Runa',
  'Aldric', 'Signe', 'Thane', 'Wren', 'Edda', 'Bram', 'Liora', 'Fenn', 'Astrid', 'Rook', 'Inga', 'Halden', 'Mirela', 'Garth', 'Solveig', 'Ivo'];
const LAST = ['Frostbrand', 'Ashmantle', 'Coldforge', 'Ironvein', 'Rimeheart', 'Stormhale', 'Grimward', 'Hollowell', 'Blackmere', 'Embershard',
  'Glacierborn', 'Steelwind', 'Duskhammer', 'Pyrewright', 'Wintermoor', 'Shardcrest', 'Galeborne', 'Ravensoot', 'Kettleby', 'Thornvale'];
const EPITHET = ['the Unbroken', 'of the Pale Ford', 'the Bellbreaker', 'Twice-Crowned', 'the Quiet Blade', 'of Coldwater', 'the Ember-Eyed',
  'the Last Gate', 'of the Iron Choir', 'Rimewalker', 'the Patient', 'Stormcaller', 'the Undefeated', 'of the Northern Wall', 'the Shardborn'];

function hashStr(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h >>> 0;
}

/** A champion's name from a seed (deterministic). */
export function rivalName(seed: number): { name: string; epithet: string } {
  let r = seedState(seed);
  let f: string, l: string, e: string;
  [f, r] = pick(r, FIRST);
  [l, r] = pick(r, LAST);
  [e, r] = pick(r, EPITHET);
  return { name: `${f} ${l}`, epithet: e };
}

// ---------------------------------------------------------------- save

export interface LeagueFight {
  id: string;
  opp: Challenger;
  ranked: boolean;
  hero: HeroId;
  weapon: string;
  skin: string;
  encounter: EncounterDef;
  mods: CombatMods;
  combat: CombatState;
  timing?: unknown;
  /** Glory when the fight started (the result screen counts from it) */
  glory: number;
  startedAt: number;
}

export interface FightResultRow { key: string; label: string; value: number }
export interface LeagueResult {
  id: string;
  won: boolean;
  forfeit: boolean;
  ranked: boolean;
  opp: Challenger;
  before: number;
  after: number;
  delta: number;
  rows: FightResultRow[];
  rankBefore: number;
  rankAfter: number;
  promoted: boolean;
  demoted: boolean;
  /** first time ever in this tier (its reward is in `tierReward`) */
  tierUp: number | null;
  tierReward: LeagueReward | null;
  shieldUsed: boolean;
  floorHeld: boolean;
  streak: number;
  xp: number;
  xpCapped: boolean;
  chests: string[];
  xpSummary?: XpSummary;
  /** runes for tiers reached for the first time */
  runes?: RuneGain[];
  /** wins today after this bout (for the Daily Spoils meter) */
  dayWins?: number;
  /** this bout completed the Daily Spoils (its chest id is in `chests`) */
  spoils?: boolean;
  /** the loadout that fought (the result scene shows it) */
  hero?: HeroId; weapon?: string; skin?: string;
}

export interface SeasonRec { key: string; startGlory: number; high: number; fights: number; wins: number }
/** A row of a settled season's final table (top three and the rows around you). */
export interface FinalRow { place: number; name: string; glory: number; rank: number; you: boolean; avatar: RivalRow['avatar'] }
export interface SeasonResult {
  key: string; place: number; of: number; glory: number; rank: number; fights: number; reward: LeagueReward | null; claimed: boolean; chests?: string[];
  /** last week's final table, frozen at settlement (so the modal never disagrees with itself) */
  table?: FinalRow[];
}

export interface LeagueSave {
  seed?: number;
  glory?: number;
  /** highest tier index ever reached (tier rewards paid up to it) */
  bestTier?: number;
  /** highest rank index ever */
  bestRank?: number;
  shield?: boolean;
  streak?: number;
  bestStreak?: number;
  wins?: number;
  losses?: number;
  /** fights started (seed counter for challenger draws) */
  n?: number;
  day?: { day: number; ranked: number; xp: number; wins?: number; spoils?: boolean };
  season?: SeasonRec | null;
  /** last settled season (shown until claimed / dismissed) */
  results?: SeasonResult | null;
  history?: Array<{ key: string; place: number; rank: number }>;
  fight?: LeagueFight | null;
  last?: LeagueResult | null;
  frames?: string[];
  titles?: string[];
  /** fight ids already paid (bounded) */
  paid?: string[];
  bestPlace?: number;
}

type WithLeague = SaveState & { league?: LeagueSave };

export function leagueUnlocked(save: Pick<SaveState, 'progress'>): boolean {
  return isMissionCleared(save, bossMissionId(2));
}

/** The road to the unlock (missions up to the chapter 2 boss): for the locked preview and its teaser goal. */
export function leagueUnlockProgress(save: Pick<SaveState, 'progress'>): { done: number; total: number; missionId: string; label: string } {
  const missionId = bossMissionId(2);
  const path = MISSIONS.slice(0, MISSIONS.findIndex((m) => m.id === missionId) + 1);
  const m = getMission(missionId);
  return { done: path.filter((x) => isMissionCleared(save, x.id)).length, total: path.length, missionId, label: m ? `${m.name} (${m.chapter}-${m.index})` : 'the chapter 2 boss' };
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function validFight(f: unknown): f is LeagueFight {
  if (!f || typeof f !== 'object') return false;
  const o = f as Partial<LeagueFight>;
  return typeof o.id === 'string' && !!o.opp && !!o.encounter && !!o.combat && !!getWeapon(String(o.weapon)) && !!getHero(String(o.hero));
}

/** The league part of the save, read defensively (absent or damaged fields read as defaults). */
export function leagueOf(save: SaveState): LeagueSave {
  const l = (save as WithLeague).league;
  if (!l || typeof l !== 'object') return {};
  return { ...l, glory: isNum(l.glory) && l.glory >= 0 ? Math.floor(l.glory) : 0, fight: validFight(l.fight) ? l.fight : null };
}
const withLeague = (save: SaveState, l: LeagueSave): SaveState => ({ ...save, league: l } as WithLeague);
export const gloryOf = (save: SaveState): number => leagueOf(save).glory ?? 0;
const seedOf = (save: SaveState, l: LeagueSave): number => (isNum(l.seed) ? l.seed >>> 0 : mixSeed(save.rngSeed >>> 0, 0x1ea9));

/** Wins today and whether the Daily Spoils chest was already paid. */
export function dailySpoils(save: SaveState, nowMs: number): { wins: number; paid: boolean } {
  const d = leagueOf(save).day;
  return d && d.day === utcDay(nowMs) ? { wins: d.wins ?? 0, paid: !!d.spoils } : { wins: 0, paid: false };
}

/** Ranked fights left today. */
export function rankedLeft(save: SaveState, nowMs: number): number {
  const d = leagueOf(save).day;
  const used = d && d.day === utcDay(nowMs) ? d.ranked : 0;
  return Math.max(0, LEAGUE_RANKED_PER_DAY - used);
}

// ---------------------------------------------------------------- challengers

const hpCurve = (ch: number) => 1 + ENEMY_HP_PER_CHAPTER * (ch - 1);
const dmgCurve = (ch: number) => 1 + ENEMY_DAMAGE_PER_CHAPTER * (ch - 1);

/** Foe strength (x chapter-1 strength) of a challenger at a rank index. */
/** Elements and ultimates add about a fifth to the player's output; challengers grew with them. */
const SURGE_TUNE = { hp: 1.12, dmg: 1.08 } as const;
export function strengthAt(rank: number, slot: Slot): { hp: number; dmg: number } {
  const r = Math.max(0, Math.min(RANK_MAX, rank));
  const champ = slot === 'champion' ? 1.06 : slot === 'contender' ? 0.95 : 1;
  return { hp: (0.82 + 0.032 * r) * champ * SURGE_TUNE.hp, dmg: (0.82 + 0.022 * r) * SURGE_TUNE.dmg };
}

const SLOT_OFFSET: Record<Slot, [number, number]> = { contender: [-90, -40], rival: [-10, 30], champion: [70, 140] };
const SLOT_CODE: Record<Slot, number> = { contender: 1, rival: 2, champion: 3 };

/** The three challengers on offer right now (deterministic from the league seed, fights played and Glory). */
export function challengers(save: SaveState): Challenger[] {
  const l = leagueOf(save);
  const seed = seedOf(save, l);
  const n = l.n ?? 0;
  const g = l.glory ?? 0;
  const maxCh = Math.max(1, Math.min(ROSTER.length, highestUnlockedChapter(save)));
  const pool = Array.from({ length: maxCh }, (_, i) => i + 1);
  const used = new Set<string>();
  const usedTw = new Set<string>();
  const usedNames = new Set<string>();
  return SLOTS.map((slot) => {
    const cs = mixSeed(seed, n * 31 + SLOT_CODE[slot]);
    let r = seedState(cs);
    let off: number, ch: number, k: number, w: number, tw: number;
    [off, r] = nextInt(r, SLOT_OFFSET[slot][0], SLOT_OFFSET[slot][1]);
    [ch, r] = pick(r, pool);
    [k, r] = nextInt(r, 0, ROSTER[ch - 1].regulars.length - 1);
    if (used.has(`${ch}:${k}`)) { ch = pool[(pool.indexOf(ch) + 1) % pool.length]; if (used.has(`${ch}:${k}`)) k = 1 - k; }
    used.add(`${ch}:${k}`);
    [w, r] = nextInt(r, 0, WEAPONS.length - 1);
    const all = TWISTS.filter((t) => (slot === 'champion' ? t.hard : slot === 'contender' ? !t.hard : true));
    const twists = all.filter((t) => !usedTw.has(t.id)).length ? all.filter((t) => !usedTw.has(t.id)) : all;
    [tw, r] = nextInt(r, 0, twists.length - 1);
    usedTw.add(twists[tw].id);
    let nm = rivalName(mixSeed(cs, 0xa11));
    for (let k = 1; k < 6 && usedNames.has(nm.name.split(' ')[0]); k++) nm = rivalName(mixSeed(cs, 0xa11 + k));
    usedNames.add(nm.name.split(' ')[0]);
    const base = ROSTER[ch - 1].regulars[k];
    return {
      id: `lg${n.toString(36)}${SLOT_CODE[slot]}`, slot, name: nm.name, epithet: nm.epithet, enemyId: base.id, chapter: ch,
      weapon: WEAPONS[w].id, glory: Math.max(0, g + off), twist: twists[tw].id, seed: cs,
    };
  });
}

/** The fight a challenger brings: their roster foe rescaled to their rank, renamed, with the twist applied. Deterministic. */
export function challengerEncounter(c: Challenger): { encounter: EncounterDef; mods: CombatMods } {
  const ros = ROSTER[Math.max(1, Math.min(ROSTER.length, c.chapter)) - 1];
  const base: EnemyDef = ros.regulars.find((e) => e.id === c.enemyId) ?? ros.regulars[0];
  let r = seedState(mixSeed(c.seed, 0xf1));
  let f: number;
  [f, r] = nextFloat(r);
  const k = base.pattern.length > 1 ? Math.floor(f * base.pattern.length) : 0;
  const rotated: EnemyDef = k ? { ...base, pattern: [...base.pattern.slice(k), ...base.pattern.slice(0, k)] } : base;
  const st = strengthAt(rankOf(c.glory).index, c.slot);
  let hp = st.hp, dmg = st.dmg, armor = 0;
  const mods: CombatMods = {};
  switch (c.twist) {
    case 'ironclad': armor = 4; break;
    case 'colossus': hp *= 1.25; dmg *= 0.9; break;
    case 'glass': hp *= 0.8; dmg *= 1.2; break;
    case 'duelist': dmg *= 1.12; mods.perfectMult = 1.25; break;
    case 'warded': hp *= 0.9; break;
    case 'bulwark': hp *= 1.15; mods.turnGuard = 2; break;
    default: break;
  }
  const e = scaleEnemy(rotated, hp / (hpCurve(c.chapter) * (CHAPTER_HP_TUNE[c.chapter] ?? 1)), dmg / (dmgCurve(c.chapter) * (CHAPTER_DAMAGE_TUNE[c.chapter] ?? 1)), armor);
  e.name = c.name;
  if (c.twist === 'berserk') e.enrage = { at: 0.5, mult: Math.max(1.3, e.enrage?.mult ?? 1) };
  if (c.twist === 'warded') e.mechanics = [...(e.mechanics ?? []).filter((m) => m.kind !== 'shielded'), { kind: 'shielded', every: 2 }];
  return { encounter: { enemy: e, startCells: [], combo: true, elements: true, ult: true, gems: { every: 3, max: 1, hearts: true } }, mods };
}

/** Glory a fight would pay or cost (for the challenger cards and the result rows). */
export function gloryFor(o: { won: boolean; ranked: boolean; mine: number; theirs: number; streak: number; flawless?: boolean }): { total: number; rows: FightResultRow[] } {
  const rows: FightResultRow[] = [];
  if (o.won) {
    rows.push({ key: 'win', label: 'Victory', value: GLORY.win });
    const up = Math.max(GLORY.upsetMin, Math.min(GLORY.upsetMax, Math.round((o.theirs - o.mine) / GLORY.upsetDiv)));
    if (up !== 0) rows.push({ key: 'upset', label: up > 0 ? 'Upset bonus' : 'Favoured', value: up });
    if (o.ranked) rows.push({ key: 'ranked', label: 'Ranked bonus', value: GLORY.ranked });
    const sb = Math.min(GLORY.streakCap, Math.max(0, o.streak)) * GLORY.streakStep;
    if (sb > 0) rows.push({ key: 'streak', label: `Win streak ×${Math.min(GLORY.streakCap, o.streak) + 1}`, value: sb });
    if (o.flawless) rows.push({ key: 'flawless', label: 'Flawless', value: GLORY.flawless });
  } else {
    const t = rankOf(o.mine).tierIndex;
    const base = GLORY.loss + GLORY.lossPerTier * t;
    rows.push({ key: 'loss', label: 'Defeat', value: -(o.ranked ? base : Math.ceil(base / 2)) });
  }
  return { total: rows.reduce((n, r) => n + r.value, 0), rows };
}

// ---------------------------------------------------------------- seasons

export const DAY_MS = 86_400_000;
const STEP_MS = 3 * 3_600_000;
const STEPS = 56;

export interface RivalRow { id: string; name: string; epithet: string; glory: number; you: boolean; avatar: { kind: 'enemy' | 'hero'; id: string }; rank: number }

interface RivalSeed { id: string; name: string; epithet: string; start: number; pace: number; seed: number; avatar: RivalRow['avatar'] }

function seasonRivals(seed: number, key: string, startGlory: number): RivalSeed[] {
  const ss = mixSeed(seed, hashStr('season:' + key));
  const out: RivalSeed[] = [];
  const enemies = ROSTER.flatMap((r) => r.regulars.map((e) => e.id));
  for (let i = 0; i < LEAGUE_RIVALS; i++) {
    const rs = mixSeed(ss, i + 1);
    let r = seedState(rs);
    let f: number, f2: number, av: number;
    [f, r] = nextFloat(r);
    [f2, r] = nextFloat(r);
    [av, r] = nextFloat(r);
    const nm = rivalName(mixSeed(rs, 0x77));
    // spread around where you start: some ahead, most near, a few behind; paces 20..160 Glory a day
    const start = Math.max(0, Math.round(startGlory - 220 + (i / (LEAGUE_RIVALS - 1)) * 480 + (f - 0.5) * 60));
    const pace = Math.round(20 + f2 * 140);
    const avatar: RivalRow['avatar'] = av < 0.3 ? { kind: 'hero', id: HEROES[Math.floor(av / 0.3 * HEROES.length) % HEROES.length].id } : { kind: 'enemy', id: enemies[Math.floor(((av - 0.3) / 0.7) * enemies.length) % enemies.length] };
    out.push({ id: `rv${i}`, name: nm.name, epithet: nm.epithet, start, pace, seed: rs, avatar });
  }
  return out;
}

/** A rival's Glory at `elapsedMs` into the season: monotonic steps every 3 hours, deterministic. */
function rivalGloryAt(r: RivalSeed, elapsedMs: number): number {
  const steps = Math.max(0, Math.min(STEPS, Math.floor(elapsedMs / STEP_MS)));
  let g = r.start;
  let st = seedState(r.seed ^ 0x5eed);
  for (let k = 0; k < steps; k++) {
    let f: number;
    [f, st] = nextFloat(st);
    g += Math.round(r.pace / 8 * (0.2 + f * 1.6));
  }
  return g;
}

const weekStart = (key: string, nowMs: number): number => { const w = isoWeek(nowMs); return w.key === key ? w.endsAt - 7 * DAY_MS : 0; };

/** The season leaderboard at `nowMs` (you included), best first. */
export function standings(save: SaveState, nowMs: number, at?: { key: string; startMs: number; atMs: number; glory: number }): RivalRow[] {
  const l = leagueOf(save);
  const key = at?.key ?? isoWeek(nowMs).key;
  const season = l.season && l.season.key === key ? l.season : { key, startGlory: l.glory ?? 0 };
  const start = at ? at.startMs : weekStart(key, nowMs);
  const elapsed = (at ? at.atMs : nowMs) - start;
  const rows: RivalRow[] = seasonRivals(seedOf(save, l), key, season.startGlory).map((r) => {
    const g = rivalGloryAt(r, elapsed);
    return { id: r.id, name: r.name, epithet: r.epithet, glory: g, you: false, avatar: r.avatar, rank: rankOf(g).index };
  });
  const mine = at ? at.glory : l.glory ?? 0;
  rows.push({ id: 'you', name: 'You', epithet: '', glory: mine, you: true, avatar: { kind: 'hero', id: save.loadout.hero }, rank: rankOf(mine).index });
  // ties go to you (you fought for it)
  return rows.sort((a, b) => b.glory - a.glory || (a.you ? -1 : b.you ? 1 : a.id < b.id ? -1 : 1));
}

export const placeOf = (rows: RivalRow[]): number => rows.findIndex((r) => r.you) + 1;

/** Soft reset at a season's end: one tier down, same division (Frost I and beyond -> Ember I). */
export function softReset(glory: number): number {
  const r = rankOf(glory);
  return Math.max(0, r.floor - DIVISIONS * DIV_GLORY);
}

/**
 * Bring the league up to `nowMs`: start the season record for this week; when the stored season has ended, settle it once
 * (placement and reward, claimed later with claimSeason) and soft-reset Glory. Idempotent for the same week.
 */
export function syncLeague(save: SaveState, nowMs: number): { save: SaveState; settled: SeasonResult | null } {
  if (!leagueUnlocked(save)) return { save, settled: null };
  const l = leagueOf(save);
  const key = isoWeek(nowMs).key;
  const seed = seedOf(save, l);
  if (l.season && l.season.key === key && isNum(l.seed)) return { save, settled: null };
  let next: LeagueSave = { ...l, seed };
  let settled: SeasonResult | null = null;
  if (l.season && l.season.key !== key && !l.fight) {
    // settle the stored season at its own end
    const endMs = isoWeekEnd(l.season.key);
    const startMs = endMs - 7 * DAY_MS;
    const rows = standings(withLeague(save, next), endMs - 1, { key: l.season.key, startMs, atMs: endMs - 1, glory: l.glory ?? 0 });
    const place = placeOf(rows);
    const eligible = l.season.fights >= LEAGUE_MIN_SEASON_FIGHTS;
    const keep = new Set<number>([0, 1, 2, place - 2, place - 1, place]);
    const table: FinalRow[] = [...keep].filter((i) => i >= 0 && i < rows.length).sort((a, b) => a - b)
      .map((i) => ({ place: i + 1, name: rows[i].name, glory: rows[i].glory, rank: rows[i].rank, you: rows[i].you, avatar: rows[i].avatar }));
    settled = { key: l.season.key, place, of: rows.length, glory: l.glory ?? 0, rank: rankOf(l.glory ?? 0).index, fights: l.season.fights, reward: eligible ? seasonReward(place) : null, claimed: !eligible, table };
    const g = softReset(l.glory ?? 0);
    next = {
      ...next, glory: g, results: settled, shield: false,
      history: [...(l.history ?? []), { key: l.season.key, place, rank: settled.rank }].slice(-8),
      bestPlace: eligible ? Math.min(l.bestPlace ?? 99, place) : l.bestPlace,
    };
  } else if (l.season && l.season.key !== key && l.fight) {
    return { save: withLeague(save, next), settled: null }; // settle once the open fight is over
  }
  next.season = { key, startGlory: next.glory ?? 0, high: rankOf(next.glory ?? 0).index, fights: 0, wins: 0 };
  return { save: withLeague(save, next), settled };
}

/** ms at which an ISO week key's week ends (Monday 00:00 UTC of the next week). */
export function isoWeekEnd(key: string): number {
  const m = /^(\d{4})-W(\d{2})$/.exec(key);
  if (!m) return 0;
  const year = Number(m[1]), week = Number(m[2]);
  const jan4 = Date.UTC(year, 0, 4);
  const week1 = jan4 - ((new Date(jan4).getUTCDay() + 6) % 7) * DAY_MS;
  return week1 + week * 7 * DAY_MS;
}

// ---------------------------------------------------------------- rewards

function payReward(save: SaveState, rw: LeagueReward, idBase: string, xpLabel: string): { save: SaveState; chests: string[]; xpSummary?: XpSummary } {
  let s: SaveState = { ...save, tokens: save.tokens + Math.max(0, rw.tokens) };
  const chests: string[] = [];
  if (rw.chest) {
    const id = `league_${idBase}`;
    const chapter = Math.max(1, Math.min(10, highestUnlockedChapter(s)));
    if (rw.chest === 'vault') {
      const v = grantVault(s, id, chapter, 'league');
      if (v !== s) { s = v; chests.push(id); }
    } else if (!s.chests.some((c) => c.id === id)) {
      const entry = makeChest(s, id, chapter, 'league');
      s = { ...s, chests: [...s.chests, rw.chest === 'epic' ? { ...entry, epicPlus: true } : entry] };
      chests.push(id);
    }
  }
  const l = leagueOf(s);
  if (rw.frame && !(l.frames ?? []).includes(rw.frame)) s = withLeague(s, { ...l, frames: [...(l.frames ?? []), rw.frame] });
  const l2 = leagueOf(s);
  if (rw.title && !(l2.titles ?? []).includes(rw.title)) s = withLeague(s, { ...l2, titles: [...(l2.titles ?? []), rw.title] });
  let xpSummary: XpSummary | undefined;
  if (rw.xp > 0) { const xa = awardXp(s, [{ key: 'league', label: xpLabel, amount: rw.xp }]); s = xa.save; xpSummary = summaryOf(xa); }
  return { save: s, chests, ...(xpSummary ? { xpSummary } : {}) };
}

/** The reward a settled season actually pays: a first-ever 1st place is upgraded to the crown (Aurora Vault + title). */
export function claimReward(save: SaveState, res: Pick<SeasonResult, 'place' | 'reward'>): LeagueReward {
  if (!res.reward) return { tokens: 0, xp: 0, chest: null };
  const crowned = (leagueOf(save).titles ?? []).includes('Season Champion');
  return res.place === 1 && !crowned ? FIRST_CROWN : res.reward;
}

/** Claim a settled season's placement reward (idempotent). */
export function claimSeason(save: SaveState): { save: SaveState; result: SeasonResult | null; xpSummary?: XpSummary } {
  const l = leagueOf(save);
  const res = l.results;
  if (!res) return { save, result: null };
  if (res.claimed || !res.reward) return { save: withLeague(save, { ...l, results: null }), result: res };
  const reward = claimReward(save, res);
  const p = payReward(save, reward, `season_${res.key}`, `${LEAGUE_NAME} season`);
  const done: SeasonResult = { ...res, reward, claimed: true, chests: p.chests };
  return { save: withLeague(p.save, { ...leagueOf(p.save), results: null }), result: done, ...(p.xpSummary ? { xpSummary: p.xpSummary } : {}) };
}

// ---------------------------------------------------------------- fights

export type LeagueError = 'locked' | 'fight_active' | 'bad_slot' | 'hero_locked' | 'weapon_locked' | 'no_fight' | 'fight_not_over';

/** Start a fight against one of the three challengers on offer (uses the current loadout). */
export function startLeagueFight(save: SaveState, slot: Slot, nowMs: number): { save: SaveState; error?: LeagueError } {
  if (!leagueUnlocked(save)) return { save, error: 'locked' };
  const synced = syncLeague(save, nowMs).save;
  const l = leagueOf(synced);
  if (l.fight) return { save, error: 'fight_active' };
  const opp = challengers(synced).find((c) => c.slot === slot);
  if (!opp) return { save, error: 'bad_slot' };
  const lo = synced.loadout;
  if (!synced.unlockedHeroes.includes(lo.hero)) return { save, error: 'hero_locked' };
  const weapon = getWeapon(lo.weapon);
  if (!weapon || !synced.ownedWeapons.includes(lo.weapon)) return { save, error: 'weapon_locked' };
  const hero = getHero(lo.hero)!;
  const today = utcDay(nowMs);
  const day = l.day && l.day.day === today ? l.day : { day: today, ranked: 0, xp: 0 };
  const ranked = day.ranked < LEAGUE_RANKED_PER_DAY;
  const { encounter, mods: pact } = challengerEncounter(opp);
  const mods = mergeMods(pact, runeMods(save, lo)) ?? {};
  const seed = mixSeed(seedOf(synced, l), 0xc0de + (l.n ?? 0));
  const combat = createCombat(encounter, { hero: lo.hero, weapon, maxHp: hero.maxHp, seed, mods });
  const fight: LeagueFight = {
    id: `${opp.id}_${(seed >>> 0).toString(36)}`, opp, ranked, hero: lo.hero, weapon: lo.weapon, skin: lo.skin, encounter, mods, combat, glory: l.glory ?? 0, startedAt: nowMs,
  };
  return { save: withLeague(synced, { ...l, fight, n: (l.n ?? 0) + 1, day: { ...day, ranked: day.ranked + (ranked ? 1 : 0) } }) };
}

export const activeLeagueFight = (save: SaveState): LeagueFight | null => leagueOf(save).fight ?? null;

/** The combat screen saves the live fight after every committed action. */
export function saveLeagueFight(save: SaveState, state: CombatState, timing?: unknown): SaveState {
  const l = leagueOf(save);
  if (!l.fight) return save;
  const fight: LeagueFight = { ...l.fight, combat: state };
  if (timing) fight.timing = timing; else delete fight.timing;
  return withLeague(save, { ...l, fight });
}

/**
 * Finish the open fight (state.phase victory or defeat, or a forfeit): Glory, streak, shield and tier floor, XP (daily cap),
 * promotion XP for a new season high, the first-ever tier reward. Paid once per fight id; the result is stored as league.last.
 */
export function finishLeagueFight(save: SaveState, state: CombatState | null, nowMs: number): { save: SaveState; result: LeagueResult | null; error?: LeagueError } {
  const l = leagueOf(save);
  const f = l.fight;
  if (!f) return { save, result: l.last ?? null, error: 'no_fight' };
  const forfeit = !state;
  if (state && state.phase !== 'victory' && state.phase !== 'defeat') return { save, result: null, error: 'fight_not_over' };
  if ((l.paid ?? []).includes(f.id)) return { save: withLeague(save, { ...l, fight: null }), result: l.last ?? null };
  const won = !!state && state.phase === 'victory';
  const before = l.glory ?? 0;
  const streak = l.streak ?? 0;
  const flawless = won && state!.stats.damageTaken === 0;
  const g = gloryFor({ won, ranked: f.ranked, mine: before, theirs: f.opp.glory, streak, flawless });
  const rb = rankOf(before);
  let after = Math.max(0, before + g.total);
  let shieldUsed = false, floorHeld = false;
  let shield = !!l.shield;
  if (!won) {
    if (after < rb.floor && shield) { after = rb.floor; shieldUsed = true; shield = false; }
    if (after < rb.tierFloor) { after = rb.tierFloor; floorHeld = true; }
  }
  const ra = rankOf(after);
  const promoted = ra.index > rb.index;
  const demoted = ra.index < rb.index;
  if (promoted) shield = true;
  const rows = g.rows.slice();
  if (shieldUsed) rows.push({ key: 'shield', label: 'Promotion shield', value: after - (before + g.total) });
  else if (floorHeld) rows.push({ key: 'floor', label: `${rb.tier.name} floor held`, value: after - Math.max(0, before + g.total) });

  // XP: per fight (daily cap) + promotion to a new season high
  const today = utcDay(nowMs);
  const day = l.day && l.day.day === today ? l.day : { day: today, ranked: 0, xp: 0 };
  const rawXp = won ? (f.ranked ? LEAGUE_XP.rankedWin : LEAGUE_XP.sparWin) : (f.ranked && !forfeit ? LEAGUE_XP.rankedLoss : LEAGUE_XP.sparLoss);
  const fightXp = Math.max(0, Math.min(rawXp, LEAGUE_XP.dailyCap - day.xp));
  const season = l.season ?? { key: isoWeek(nowMs).key, startGlory: before, high: rb.index, fights: 0, wins: 0 };
  const newHigh = won && ra.index > season.high;
  const promoXp = newHigh ? LEAGUE_XP.promotion * (ra.index - season.high) : 0;

  const bestTier = Math.max(0, l.bestTier ?? 0);
  const tierUp = won && ra.tierIndex > bestTier ? ra.tierIndex : null;
  let s: SaveState = save;
  const chests: string[] = [];
  let tierReward: LeagueReward | null = null;
  const runes: RuneGain[] = [];
  if (tierUp !== null) {
    // pay every tier crossed for the first time (a big jump never skips a reward)
    let tokens = 0, xp = 0;
    for (let t = bestTier + 1; t <= tierUp; t++) {
      const rw = TIER_REWARDS[t];
      if (!rw) continue;
      const p = payReward(s, { ...rw, xp: 0 }, `tier_${t}`, '');
      const rn = grantRuneOnce(p.save, `lg:${t}`, 'league', { weights: RUNE_WEIGHTS_HIGH });
      if (rn.gain) runes.push(rn.gain);
      s = rn.save; chests.push(...p.chests); tokens += rw.tokens; xp += rw.xp;
      tierReward = { ...rw, tokens, xp };
    }
  }
  const xpRows = [
    { key: 'league', label: `${LEAGUE_NAME} ${won ? 'win' : 'bout'}`, amount: fightXp },
    { key: 'league_promo', label: 'Promotion', amount: promoXp },
    { key: 'league_tier', label: 'New tier', amount: tierReward?.xp ?? 0 },
  ];
  let xpSummary: XpSummary | undefined;
  const xpTotal = xpRows.reduce((n, r) => n + r.amount, 0);
  if (xpTotal > 0) { const xa = awardXp(s, xpRows); s = xa.save; xpSummary = summaryOf(xa); }

  // Daily Spoils: the LEAGUE_DAILY_WINS-th win of the UTC day pays a Victory Chest (once a day)
  const dayWins = (day.wins ?? 0) + (won ? 1 : 0);
  const spoils = won && !day.spoils && dayWins >= LEAGUE_DAILY_WINS;
  if (spoils) { const p = payReward(s, DAILY_SPOILS, `spoils_${today}`, ''); s = p.save; chests.push(...p.chests); }

  const newStreak = won ? streak + 1 : 0;
  const result: LeagueResult = {
    id: f.id, won, forfeit, ranked: f.ranked, opp: f.opp, before, after, delta: after - before, rows, rankBefore: rb.index, rankAfter: ra.index,
    promoted, demoted, tierUp, tierReward, shieldUsed, floorHeld, streak: newStreak, xp: xpTotal, xpCapped: fightXp < rawXp, chests, dayWins, spoils, hero: f.hero, weapon: f.weapon, skin: f.skin,
    ...(xpSummary ? { xpSummary } : {}), ...(runes.length ? { runes } : {}),
  };
  const lNow = leagueOf(s);
  const next: LeagueSave = {
    ...lNow,
    glory: after, shield, streak: newStreak, bestStreak: Math.max(l.bestStreak ?? 0, newStreak),
    wins: (l.wins ?? 0) + (won ? 1 : 0), losses: (l.losses ?? 0) + (won ? 0 : 1),
    bestTier: Math.max(bestTier, ra.tierIndex), bestRank: Math.max(l.bestRank ?? 0, ra.index),
    day: { ...day, xp: day.xp + fightXp, wins: dayWins, spoils: !!day.spoils || spoils },
    season: { ...season, high: Math.max(season.high, ra.index), fights: season.fights + 1, wins: season.wins + (won ? 1 : 0) },
    fight: null, last: result, paid: [...(l.paid ?? []), f.id].slice(-20),
  };
  return { save: withLeague(s, next), result };
}

/** Give up the open fight: a forfeit counts as a loss. */
export function forfeitLeagueFight(save: SaveState, nowMs: number): { save: SaveState; result: LeagueResult | null; error?: LeagueError } {
  return finishLeagueFight(save, null, nowMs);
}

/** Title for the fight HUD, e.g. "Ranked • Glass Fury" (the twist is the rule to remember mid-fight). */
export function leagueFightTitle(f: LeagueFight): string {
  return `${f.ranked ? 'Ranked' : 'Spar'} • ${getTwist(f.opp.twist).name}`;
}
