/**
 * IRONVALE — save state: creation, validation, persistence, migrations (brief §10, §18, v2.1 notes).
 *
 * Storage is injected ({get,set}); the UI passes a localStorage wrapper, tests pass an in-memory map.
 * Keys: SAVE_KEY (current), BACKUP_KEY (last known-good previous save), CORRUPT_KEY (raw text of a
 * save that failed to parse/validate, kept for diagnostics).
 *
 * Migrations: v1 (first prototype) -> v2 (second prototype) -> v3 -> v4 (current). v1-v3:
 *  - map obsolete item ids (OBSOLETE_ITEM_IDS) and drop unknown ones,
 *  - map Garrick's obsolete ability ('shatter' / 'rotate') to Brace (abilities live on HeroDef, so
 *    this is recorded as flags.migratedAbilityToBrace),
 *  - ensure Gatekeeper, Vanguard and Garrick are owned (previously owned gear is kept: a v1 save whose
 *    starter was the split sword keeps Ruin and stays equipped with it),
 *  - preserve an active encounter's already-offered tray piece coordinates, board, turn and committed
 *    timing results exactly (no rotation applied, no turn replayed). Migrated combat states are
 *    flagged with flags.migratedCombat so the combat core may re-validate the witness solution.
 * v3 -> v4 adds `entitlements` (stable versioned ids) and `contracts`, then reconciles fixed milestones:
 *  - a milestone whose campaign condition is already met is granted once (e.g. the v4 chapter bounty for
 *    bosses cleared before the update);
 *  - owning the milestone's item (or holding its unopened tutorial chest) marks it fulfilled with no
 *    duplicate compensation; claim history, inventory, chests and pending reveals are preserved.
 * Migration is a pure function of the raw input, so an interrupted migration (the raw v3 save is still
 * in SAVE_KEY on next launch) migrates to the identical result; loadSave keeps the raw original in
 * premigrationKey(version), which writeSave never overwrites.
 */
import type {
  CombatPhase, CombatState, ChestOutcome, HeroId, Intent, Piece, SaveState, Settings, TileColor, Tray, TurnBank,
} from './types';
import { DEFAULT_SKIN, HEROES, getCrest, getSkin, getWeapon, itemKind } from './content/items';
import { CHAPTERS, getMission, frontierMission, highestUnlockedChapter } from './content/campaign';
import { chapterPool } from './chest';
import { emptyContractSave } from './contracts';
import { reconcileMilestones } from './progression';
import { initChallengeRecords } from './challenges';
import { backfillXp } from './xp';
import { LEVEL_XP_CAP } from './balance';

export const SAVE_VERSION = 5;
export const SAVE_KEY = 'ironvale.save';
export const BACKUP_KEY = 'ironvale.save.backup';
export const CORRUPT_KEY = 'ironvale.save.corrupt';
/**
 * Raw pre-migration original, one key per source version (e.g. `ironvale.save.premigration.v3`).
 * Written once, the first time a save of that version is migrated; writeSave never touches it, so a
 * migration bug can always be rolled back by hand.
 */
export const PREMIGRATION_KEY_PREFIX = 'ironvale.save.premigration.v';
export const premigrationKey = (fromVersion: number) => `${PREMIGRATION_KEY_PREFIX}${fromVersion}`;
/** One-time "your progress carried over" notice for a v1-v3 save upgraded to v4 (JSON MigrationNotice). */
export const MIGRATION_NOTICE_KEY = 'ironvale.notice.migratedV4';

export interface StorageAdapter {
  get(key: string): string | null;
  set(key: string, val: string): void;
}

export const DEFAULT_SETTINGS: Settings = {
  music: 0.6, sfx: 0.8, haptics: true, reducedMotion: false, flash: true, shake: true, timingAssist: false, latencyMs: 0, muted: false,
};

export function createNewSave(now: number, seed: number): SaveState {
  return {
    version: SAVE_VERSION,
    createdAt: now,
    nextTx: 1,
    loadout: { hero: 'garrick', weapon: 'gatekeeper', skin: 'garrick_vanguard' },
    heroLoadouts: { garrick: { weapon: 'gatekeeper', skin: 'garrick_vanguard' } },
    unlockedHeroes: ['garrick'],
    ownedWeapons: ['gatekeeper'],
    ownedSkins: ['garrick_vanguard'],
    mastery: {},
    tokens: 0,
    pity: 0,
    chests: [],
    pendingReveal: null,
    claimedTx: [],
    progress: {},
    selectedMission: 'c1m1',
    pursuit: null,
    newItems: [],
    trophies: [],
    activeEncounter: null,
    settings: { ...DEFAULT_SETTINGS },
    flags: {},
    rngSeed: seed >>> 0,
    entitlements: [],
    contracts: emptyContractSave(),
    crests: [],
    challenges: initChallengeRecords(undefined),
    xp: 0,
  };
}

// ---------------- Validation ----------------

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isStrArr = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');
const HERO_IDS = HEROES.map((h) => h.id) as string[];

/** Structural validation of a current-version save. Returns a list of problems (empty = valid). */
export function validateSave(v: unknown): string[] {
  const e: string[] = [];
  if (!isObj(v)) return ['not an object'];
  if (v.version !== SAVE_VERSION) e.push('version');
  for (const k of ['createdAt', 'nextTx', 'tokens', 'pity', 'rngSeed']) if (!isNum(v[k])) e.push(k);
  if (!isObj(v.loadout) || !HERO_IDS.includes(v.loadout.hero as string) || typeof v.loadout.weapon !== 'string' || typeof v.loadout.skin !== 'string') e.push('loadout');
  if (!isObj(v.heroLoadouts)) e.push('heroLoadouts');
  for (const k of ['unlockedHeroes', 'ownedWeapons', 'ownedSkins', 'claimedTx', 'newItems', 'trophies']) if (!isStrArr(v[k])) e.push(k);
  if (!isObj(v.mastery) || !Object.values(v.mastery).every(isNum)) e.push('mastery');
  if (!Array.isArray(v.chests) || !v.chests.every((c) => isObj(c) && typeof c.id === 'string' && isNum(c.chapter) && isStrArr(c.pool))) e.push('chests');
  if (v.pendingReveal !== null && !(isObj(v.pendingReveal) && typeof v.pendingReveal.txId === 'string' && typeof v.pendingReveal.itemId === 'string')) e.push('pendingReveal');
  if (!isObj(v.progress)) e.push('progress');
  if (typeof v.selectedMission !== 'string') e.push('selectedMission');
  if (v.pursuit !== null && typeof v.pursuit !== 'string') e.push('pursuit');
  if (v.activeEncounter !== null && !(isObj(v.activeEncounter) && typeof v.activeEncounter.missionId === 'string' && isObj(v.activeEncounter.combat))) e.push('activeEncounter');
  if (!isObj(v.settings)) e.push('settings');
  if (!isObj(v.flags)) e.push('flags');
  if (!isStrArr(v.entitlements)) e.push('entitlements');
  if (!isObj(v.contracts) || !isObj(v.contracts.progress) || !isObj(v.contracts.runs) || !isObj(v.contracts.seen)) e.push('contracts');
  if (!isStrArr(v.crests)) e.push('crests');
  if (!isObj(v.challenges)) e.push('challenges');
  if (v.profileCrest !== undefined && typeof v.profileCrest !== 'string') e.push('profileCrest');
  return e;
}

/** Repair invariants that must always hold (starter gear, default skins, valid loadout). */
/** Heroes earned by the cleared missions of `progress` (the hero part of each boss's first-clear reward). */
export function heroesFromProgress(progress: SaveState['progress'] | undefined): HeroId[] {
  const out: HeroId[] = [];
  for (const [id, p] of Object.entries(progress ?? {})) {
    if (!p?.cleared) continue;
    for (const r of getMission(id)?.firstClearReward ?? []) if (r.kind === 'hero' && HERO_IDS.includes(r.id as HeroId) && !out.includes(r.id as HeroId)) out.push(r.id as HeroId);
  }
  return out;
}

export function normalizeSave(s: SaveState): SaveState {
  const unlockedHeroes = s.unlockedHeroes.filter((h) => HERO_IDS.includes(h));
  if (!unlockedHeroes.includes('garrick')) unlockedHeroes.unshift('garrick');
  // Heroes are reconciled from progress (critic P2-46: a save with the chapter 2 boss cleared still showed Kite locked): every cleared
  // mission whose first-clear reward is a hero unlocks it. Idempotent; the default skin follows below.
  for (const h of heroesFromProgress(s.progress)) if (!unlockedHeroes.includes(h)) unlockedHeroes.push(h);
  const ownedWeapons = s.ownedWeapons.filter((w) => !!getWeapon(w));
  if (!ownedWeapons.includes('gatekeeper')) ownedWeapons.unshift('gatekeeper');
  const ownedSkins = s.ownedSkins.filter((k) => !!getSkin(k));
  for (const h of unlockedHeroes) if (!ownedSkins.includes(DEFAULT_SKIN[h])) ownedSkins.push(DEFAULT_SKIN[h]);
  let { hero, weapon, skin } = s.loadout;
  if (!unlockedHeroes.includes(hero)) hero = 'garrick';
  if (!ownedWeapons.includes(weapon)) weapon = 'gatekeeper';
  if (!ownedSkins.includes(skin) || getSkin(skin)?.hero !== hero) skin = DEFAULT_SKIN[hero];
  const out: SaveState = {
    ...s,
    unlockedHeroes: [...new Set(unlockedHeroes)],
    ownedWeapons: [...new Set(ownedWeapons)],
    ownedSkins: [...new Set(ownedSkins)],
    loadout: { hero, weapon, skin },
    settings: { ...DEFAULT_SETTINGS, ...s.settings },
    entitlements: [...new Set(s.entitlements ?? [])],
    contracts: s.contracts ?? emptyContractSave(),
    crests: [...new Set((s.crests ?? []).filter((c) => !!getCrest(c)))],
    challenges: initChallengeRecords(s.challenges),
    ...(s.profileCrest !== undefined && (s.crests ?? []).includes(s.profileCrest) ? { profileCrest: s.profileCrest } : {}),
  };
  if (out.profileCrest === undefined) delete (out as Partial<SaveState>).profileCrest;
  // Player level (optional, additive): a save from before levels, or with a damaged value, gets its XP backfilled ONCE here; its level
  // rewards stay unclaimed ("welcome back"). Existing values are only clamped.
  const xp = (s as { xp?: unknown }).xp;
  out.xp = isNum(xp) && xp >= 0 ? Math.min(LEVEL_XP_CAP, Math.floor(xp)) : backfillXp(out);
  const lc = (s as { levelClaims?: unknown }).levelClaims;
  if (Array.isArray(lc) && lc.every((w) => isNum(w) && w >= 0 && w < 2 ** 30)) out.levelClaims = lc.map((w) => Math.floor(w as number));
  else delete (out as Partial<SaveState>).levelClaims;
  return out;
}

// ---------------- Persistence ----------------

export function serializeSave(save: SaveState): string {
  return JSON.stringify(save);
}

export type LoadStatus = 'new' | 'loaded' | 'migrated' | 'recovered_backup' | 'reset_corrupt' | 'future_version';

/**
 * Where a session's progress is written while SAVE_KEY holds a save from a NEWER build (version >
 * SAVE_VERSION, e.g. after a rolled-back deploy). The newer save is never touched, so updating the app
 * again brings it back intact.
 */
export const FUTURE_SESSION_KEY = 'ironvale.save.session';

/** One-time message for the player about a save problem found at load (see consumeSaveNotice). */
export interface SaveNotice {
  kind: 'reset_corrupt' | 'recovered_backup' | 'future_version';
  title: string;
  message: string;
}

const NOTICES: Record<SaveNotice['kind'], SaveNotice> = {
  reset_corrupt: { kind: 'reset_corrupt', title: 'Save could not be read', message: 'Your saved game was damaged, so a new game was started. The damaged data was kept on this device in case it can be recovered.' },
  recovered_backup: { kind: 'recovered_backup', title: 'Save restored', message: 'Your latest save was damaged, so the previous backup was restored. A few recent minutes may be missing.' },
  future_version: { kind: 'future_version', title: 'Update the app', message: 'This device holds progress from a newer version of Ironvale. It has been left untouched; please update the app to continue it. Meanwhile you are playing a separate temporary game.' },
};

let pendingNotice: SaveNotice | null = null;

/**
 * The one-time notice produced by the last loadSave (reset_corrupt / recovered_backup / future_version), or
 * null. Returns it once and then clears it, so the UI can call it at boot and show a toast or modal.
 */
export function consumeSaveNotice(): SaveNotice | null {
  const n = pendingNotice;
  pendingNotice = null;
  return n;
}

/** The notice for a load status (null for new / loaded / migrated). */
export function noticeForStatus(status: LoadStatus): SaveNotice | null {
  return status === 'reset_corrupt' || status === 'recovered_backup' || status === 'future_version' ? { ...NOTICES[status] } : null;
}

/** True when raw is valid JSON of an object whose version is newer than this build understands. */
export function isFutureSave(raw: string | null): boolean {
  if (raw === null) return false;
  try {
    const o = JSON.parse(raw) as unknown;
    return isObj(o) && isNum(o.version) && o.version > SAVE_VERSION;
  } catch { return false; }
}

/** What the v3 -> v4 reconciliation added, shown once to the player (F-22). */
export interface MigrationNotice {
  fromVersion: number;
  /** bounty / compensation tokens added by the upgrade. */
  tokens: number;
  /** weapons and skins added (default skins of newly unlocked heroes excluded). */
  items: string[];
  heroes: HeroId[];
}

/**
 * Diff the save just before the v4 step (pre is the v3 state, or the raw object for a v4+ source) against
 * the migrated result. Returns null when the source was already current or nothing was added (no tokens,
 * no items, no heroes), so an upgrade that changed nothing shows no "Welcome back".
 */
export function migrationNotice(raw: Record<string, unknown>): MigrationNotice | null {
  if (!isNum(raw.version) || raw.version >= SAVE_VERSION) return null;
  let cur: any = raw;
  while (cur.version < 3) cur = MIGRATIONS[cur.version](cur);
  const before = cur.version === 3
    ? normalizeSave({ ...(cur as SaveState), entitlements: [], contracts: emptyContractSave(), crests: [], challenges: {} })
    : normalizeSave({ ...(cur as SaveState), crests: [], challenges: {} });
  const after = migrate(cur);
  const heroes = after.unlockedHeroes.filter((h) => !before.unlockedHeroes.includes(h));
  const defaults = new Set(heroes.map((h) => DEFAULT_SKIN[h]));
  const items = [
    ...after.ownedWeapons.filter((w) => !before.ownedWeapons.includes(w)),
    ...after.ownedSkins.filter((k) => !before.ownedSkins.includes(k) && !defaults.has(k)),
  ];
  const tokens = Math.max(0, after.tokens - before.tokens);
  if (tokens === 0 && items.length === 0 && heroes.length === 0) return null;
  return { fromVersion: raw.version, tokens, items, heroes };
}

/** Parse + migrate + validate a raw string. Returns null when unusable. */
export function parseSave(raw: string | null): { save: SaveState; migrated: boolean } | null {
  if (raw === null) return null;
  let obj: unknown;
  try { obj = JSON.parse(raw); } catch { return null; }
  if (!isObj(obj) || !isNum(obj.version)) return null;
  let migrated = false;
  try {
    if (obj.version < SAVE_VERSION) { obj = migrate(obj); migrated = true; }
  } catch { return null; }
  if (validateSave(obj).length) return null;
  return { save: normalizeSave(obj as unknown as SaveState), migrated };
}

/**
 * Load the save. Order: main key -> backup key -> fresh save. A corrupt main is copied to
 * CORRUPT_KEY and never overwrites the backup. Migrated/recovered saves are written back.
 *
 * A save from a NEWER build (version > SAVE_VERSION) is never read, repaired or overwritten: SAVE_KEY keeps
 * the raw string untouched, status is 'future_version', and the session plays from FUTURE_SESSION_KEY
 * (continuing an earlier temporary game there, else a new game). writeSave keeps writing to that key
 * while the newer save sits in SAVE_KEY.
 *
 * The UI shows consumeSaveNotice() once for reset_corrupt, recovered_backup and future_version.
 */
export function loadSave(storage: StorageAdapter, now: number, seed: number): { save: SaveState; status: LoadStatus } {
  pendingNotice = null;
  const done = (save: SaveState, status: LoadStatus) => { pendingNotice = noticeForStatus(status); return { save, status }; };
  const raw = storage.get(SAVE_KEY);
  if (isFutureSave(raw)) {
    const session = parseSave(storage.get(FUTURE_SESSION_KEY));
    if (session) return done(session.save, 'future_version');
    const fresh = createNewSave(now, seed);
    storage.set(FUTURE_SESSION_KEY, serializeSave(fresh));
    return done(fresh, 'future_version');
  }
  const main = parseSave(raw);
  if (main) {
    if (main.migrated) {
      const from = (JSON.parse(raw!) as { version: number }).version;
      // The raw original goes to its own key, written once and never overwritten by writeSave (F-10).
      if (storage.get(premigrationKey(from)) === null) storage.set(premigrationKey(from), raw!);
      storage.set(BACKUP_KEY, raw!);
      storage.set(SAVE_KEY, serializeSave(main.save));
      let notice: MigrationNotice | null = null;
      try { notice = migrationNotice(JSON.parse(raw!)); } catch { notice = null; }
      if (notice) storage.set(MIGRATION_NOTICE_KEY, JSON.stringify(notice));
    }
    return done(main.save, main.migrated ? 'migrated' : 'loaded');
  }
  if (raw !== null) {
    // keep the raw text of every distinct damaged save: the previous one moves aside instead of being replaced
    const old = storage.get(CORRUPT_KEY);
    if (old !== null && old !== raw) storage.set(`${CORRUPT_KEY}.prev`, old);
    storage.set(CORRUPT_KEY, raw);
  }
  const backup = parseSave(storage.get(BACKUP_KEY));
  if (backup) {
    storage.set(SAVE_KEY, serializeSave(backup.save));
    return done(backup.save, 'recovered_backup');
  }
  const fresh = createNewSave(now, seed);
  storage.set(SAVE_KEY, serializeSave(fresh));
  return done(fresh, raw === null ? 'new' : 'reset_corrupt');
}

/**
 * Persist. The previous main save becomes the backup if it is still valid. While SAVE_KEY holds a save from
 * a newer build it is left untouched and the session is written to FUTURE_SESSION_KEY instead.
 */
export function writeSave(storage: StorageAdapter, save: SaveState, json: string = serializeSave(save)): void {
  const prev = storage.get(SAVE_KEY);
  if (isFutureSave(prev)) { storage.set(FUTURE_SESSION_KEY, json); return; }
  if (prev !== null && prev !== json && parseSave(prev)) storage.set(BACKUP_KEY, prev);
  storage.set(SAVE_KEY, json);
}

/** Keeps the save the player had before an import (never touched by writeSave, replaced by the next import). */
export const PREIMPORT_KEY = 'ironvale.save.preimport';

// ---------------- Legacy formats ----------------

export interface LegacyPiece {
  shape: string;
  /** stored [row, col] offsets exactly as offered (already rotated in v1 if rotation != 0). */
  cells: Array<[number, number]>;
  color: number;
  rotation?: number;
}

/** First prototype save. Garrick had a 'shatter' or 'rotate' ability; starter sword was the split blade. */
export interface SaveV1 {
  version: 1;
  created: number;
  hero: 'garrick';
  ability: 'shatter' | 'rotate';
  weapon: string; // e.g. 'rift_blade'
  inventory: string[];
  chests: number; // unopened chest count, no pools
  pity?: number;
  cleared: string[]; // '1-1', '1-2', ...
  stars?: Record<string, number>;
  activeTray?: {
    mission: string; // '1-3'
    encounter: number;
    turn: number;
    seed: number;
    board: number[]; // 64 cells, 0 empty, 1..4 colour
    pieces: Array<LegacyPiece | null>; // 3 slots, null = placed
    banked?: number; // strike units banked this tray
    hp: number;
    maxHp: number;
    enemyHp: number;
    abilityCooldown?: number;
  } | null;
  volume?: number;
  muted?: boolean;
  vibration?: boolean;
}

/** Second prototype save: loadouts, transactions and chest list, still with rotate ability. */
export interface SaveV2 {
  version: 2;
  createdAt: number;
  nextTx: number;
  hero: HeroId;
  heroAbility: string; // 'rotate' | 'brace' ...
  weapon: string;
  skin?: string;
  weapons: string[];
  skins: string[];
  heroes?: HeroId[];
  mastery?: Record<string, number>;
  tokens?: number;
  pity: number;
  chests: Array<{ id: string; chapter: number; tutorial?: boolean | string; source?: string }>;
  pendingReveal?: (Omit<ChestOutcome, 'itemKind'> & { itemKind?: 'weapon' | 'skin' }) | null;
  claimedTx: string[];
  progress: Record<string, { cleared: boolean; stars: number }>;
  selectedMission?: string;
  trophies?: string[];
  active?: {
    missionId: string;
    encounterIndex: number;
    txId: string;
    hpCarry: number;
    turn: number;
    seed: number;
    rngState?: number;
    phase?: string;
    board: number[];
    tray: Array<(LegacyPiece & { id?: string; shapeId?: string }) | null>;
    hp: number;
    maxHp: number;
    enemyHp: number;
    enemyArmor?: number;
    enemyPhase?: number;
    intentIndex?: number;
    abilityCooldown?: number;
    hammerCharges?: number;
    strikeGrade?: 'miss' | 'good' | 'perfect' | null;
    bank?: Partial<TurnBank>;
  } | null;
  settings?: Partial<Settings> & { volume?: number };
  flags?: Record<string, boolean>;
  rngSeed?: number;
}

/** Obsolete prototype ids -> current ids. */
export const OBSOLETE_ITEM_IDS: Readonly<Record<string, string>> = {
  rift_blade: 'riftbreaker',
  split_sword: 'riftbreaker',
  starter_sword: 'gatekeeper',
  iron_sword: 'gatekeeper',
  twin_daggers: 'twin_fangs',
  ember_hammer: 'cindermaul',
  bell_sword: 'bellbreaker',
  sun_spear: 'dawnspike',
  garrick_default: 'garrick_vanguard',
  garrick_black: 'garrick_blackguard',
};

export function mapItemId(id: string): string | null {
  const m = OBSOLETE_ITEM_IDS[id] ?? id;
  return itemKind(m) ? m : null;
}
const mapIds = (ids: readonly string[]) => [...new Set(ids.map(mapItemId).filter((x): x is string => x !== null))];

/** '1-3' -> 'c1m3'; already-current ids pass through. */
export function mapMissionId(id: string): string | null {
  if (getMission(id)) return id;
  const m = /^(\d+)-(\d+)$/.exec(id);
  if (!m) return null;
  const cur = `c${Number(m[1])}m${Number(m[2])}`;
  return getMission(cur) ? cur : null;
}

const VALID_PHASES: readonly CombatPhase[] = ['placement', 'strikeCue', 'strike', 'playerResolve', 'defenseCue', 'defense', 'enemyResolve', 'transition', 'jam', 'victory', 'defeat'];

const clampColor = (c: number): Exclude<TileColor, 0> => (Math.min(4, Math.max(1, Math.round(c) || 1)) as Exclude<TileColor, 0>);

function normalizeCells(cells: Array<[number, number]>): Array<[number, number]> {
  const minR = Math.min(...cells.map((c) => c[0]));
  const minC = Math.min(...cells.map((c) => c[1]));
  return cells.map(([r, c]) => [r - minR, c - minC] as [number, number]);
}

function legacyPiece(p: (LegacyPiece & { id?: string; shapeId?: string }) | null, turn: number, slot: number): Piece | null {
  if (!p) return null;
  const base = p.shapeId ?? p.shape;
  // Keep the offered cells exactly; a non-zero prototype rotation no longer matches the pool id.
  const shapeId = p.rotation ? `${base}@r${p.rotation}` : base;
  return { id: p.id ?? `t${turn}-${slot}`, shapeId, cells: normalizeCells(p.cells), color: clampColor(p.color) };
}

function emptyBank(): TurnBank {
  return {
    strikeUnits: 0, guard: 0, abilityGuard: 0, armorBreak: 0, clears: [], placements: 0, chain: 0,
    spearRow: false, spearCol: false, spearAwarded: false, timingWiden: 0, perkUnits: 0,
  };
}

/** Build a CombatState from a legacy active encounter without changing any committed data. */
function legacyCombat(a: {
  missionId: string; encounterIndex: number; turn: number; seed: number; rngState?: number; phase?: string;
  board: number[]; tray: Array<(LegacyPiece & { id?: string; shapeId?: string }) | null>; hp: number; maxHp: number;
  enemyHp: number; enemyArmor?: number; enemyPhase?: number; intentIndex?: number; abilityCooldown?: number;
  hammerCharges?: number; strikeGrade?: 'miss' | 'good' | 'perfect' | null; bank?: Partial<TurnBank>;
}, hero: HeroId, weapon: string): CombatState | null {
  const mission = getMission(a.missionId);
  const enc = mission?.encounters[a.encounterIndex];
  if (!enc) return null;
  const e = enc.enemy;
  const phaseIdx = a.enemyPhase ?? 0;
  const pattern: Intent[] = e.boss ? e.boss.phases[Math.min(phaseIdx, e.boss.phases.length - 1)].pattern : e.pattern;
  const intentIndex = a.intentIndex ?? 0;
  const slots = [0, 1, 2].map((i) => legacyPiece(a.tray[i] ?? null, a.turn, i)) as Tray;
  const board = Array.from({ length: 64 }, (_, i) => {
    const v = a.board[i] ?? 0;
    return (v >= 1 && v <= 4 ? v : 0) as TileColor;
  });
  const armor = a.enemyArmor ?? e.armor;
  const bank: TurnBank = { ...emptyBank(), ...(a.bank ?? {}), placements: slots.filter((p) => p === null).length };
  const phase = (VALID_PHASES as string[]).includes(a.phase ?? '') ? (a.phase as CombatPhase) : 'placement';
  return {
    version: 1,
    seed: a.seed,
    rngState: a.rngState ?? a.seed,
    turn: a.turn,
    phase,
    board,
    thorns: [],
    reserved: [],
    tray: slots,
    hero,
    weapon,
    hp: a.hp,
    maxHp: a.maxHp,
    enemy: {
      id: e.id, hp: a.enemyHp, maxHp: e.maxHp, armor, maxArmor: e.armor, armorBroken: e.armor > 0 && armor <= 0,
      phase: phaseIdx, pendingPhase: null, intent: pattern[intentIndex % pattern.length], intentIndex,
      shielded: false, stance: null,
    },
    bank,
    hammerCharges: a.hammerCharges ?? 0,
    abilityCooldown: a.abilityCooldown ?? 0,
    statuses: [],
    breakoutUsed: false,
    strikeGrade: a.strikeGrade ?? null,
    guardGrades: [],
    interruptedThisTurn: false,
    bellBonusUsed: false,
    dawnHealUsed: false,
    stats: { perfectStrikes: 0, perfectGuards: 0, maxLinesOneTray: 0, maxLinesOnePlacement: 0, damageTaken: 0, turns: a.turn },
    witness: null,
  };
}

export function migrateV1toV2(v1: SaveV1): SaveV2 {
  const weapons = mapIds(v1.inventory);
  const eq = mapItemId(v1.weapon);
  if (eq && !weapons.includes(eq)) weapons.push(eq);
  const progress: SaveV2['progress'] = {};
  for (const c of v1.cleared) {
    const id = mapMissionId(c);
    if (id) progress[id] = { cleared: true, stars: Math.min(3, Math.max(1, v1.stars?.[c] ?? 1)) };
  }
  const at = v1.activeTray;
  const active: SaveV2['active'] = at && mapMissionId(at.mission)
    ? {
      missionId: mapMissionId(at.mission)!, encounterIndex: at.encounter, txId: 'legacy-v1-active', hpCarry: at.hp,
      turn: at.turn, seed: at.seed, phase: 'placement', board: at.board, tray: at.pieces, hp: at.hp, maxHp: at.maxHp,
      enemyHp: at.enemyHp, abilityCooldown: at.abilityCooldown, bank: { strikeUnits: at.banked ?? 0 },
    }
    : null;
  return {
    version: 2,
    createdAt: v1.created,
    nextTx: 1,
    hero: 'garrick',
    heroAbility: v1.ability,
    weapon: eq ?? 'gatekeeper',
    weapons,
    skins: ['garrick_vanguard'],
    pity: v1.pity ?? 0,
    chests: Array.from({ length: Math.max(0, v1.chests | 0) }, (_, i) => ({ id: `legacy_v1_chest_${i}`, chapter: 0 })),
    claimedTx: [],
    progress,
    active,
    settings: { music: v1.muted ? 0 : v1.volume ?? 0.6, sfx: v1.muted ? 0 : v1.volume ?? 0.8, haptics: v1.vibration ?? true },
  };
}

export function migrateV2toV3(v2: SaveV2): SaveState {
  const base = createNewSave(v2.createdAt, v2.rngSeed ?? (v2.createdAt >>> 0));
  const progress: SaveState['progress'] = {};
  for (const [k, p] of Object.entries(v2.progress ?? {})) {
    const id = mapMissionId(k);
    if (id) progress[id] = { cleared: !!p.cleared, stars: Math.min(3, Math.max(0, p.stars | 0)) };
  }
  const flags: Record<string, boolean> = { ...(v2.flags ?? {}) };
  // Legacy star counts -> per-star flags (assume earliest stars first: complete, HP, skill).
  for (const [id, p] of Object.entries(progress)) for (let k = 0; k < p.stars; k++) flags[`star:${id}:${k}`] = true;
  if (v2.heroAbility && v2.heroAbility !== 'brace') flags.migratedAbilityToBrace = true;

  const heroes = [...new Set<HeroId>(['garrick', ...(v2.heroes ?? [])])].filter((h) => HERO_IDS.includes(h));
  const ownedWeapons = mapIds(v2.weapons);
  const ownedSkins = mapIds(v2.skins).filter((s) => itemKind(s) === 'skin');
  const weapon = mapItemId(v2.weapon) ?? 'gatekeeper';
  const hero = heroes.includes(v2.hero) ? v2.hero : 'garrick';
  const skin = (v2.skin && mapItemId(v2.skin)) || DEFAULT_SKIN[hero];

  const tmp = { progress };
  const discovered = highestUnlockedChapter(tmp);
  const chests: SaveState['chests'] = v2.chests.map((c) => {
    const chapter = c.chapter >= 1 && c.chapter <= CHAPTERS.length ? Math.min(c.chapter, discovered) : discovered;
    if (c.tutorial) {
      const w = typeof c.tutorial === 'string' ? mapItemId(c.tutorial) ?? 'twin_fangs' : 'twin_fangs';
      return { id: c.id, chapter: 1, pool: [w], tutorial: w, source: c.source ?? 'legacy' };
    }
    return { id: c.id, chapter, pool: chapterPool(tmp, chapter), source: c.source ?? 'legacy' };
  });

  let pendingReveal: ChestOutcome | null = null;
  if (v2.pendingReveal) {
    const id = mapItemId(v2.pendingReveal.itemId);
    if (id) pendingReveal = { ...v2.pendingReveal, itemId: id, itemKind: itemKind(id)! } as ChestOutcome;
  }
  // Repair: a committed (non-duplicate) pending award must be owned exactly once.
  if (pendingReveal && !pendingReveal.duplicate) {
    if (pendingReveal.itemKind === 'weapon' && !ownedWeapons.includes(pendingReveal.itemId)) ownedWeapons.push(pendingReveal.itemId);
    if (pendingReveal.itemKind === 'skin' && !ownedSkins.includes(pendingReveal.itemId)) ownedSkins.push(pendingReveal.itemId);
  }

  let activeEncounter: SaveState['activeEncounter'] = null;
  if (v2.active) {
    const mid = mapMissionId(v2.active.missionId);
    const combat = mid ? legacyCombat({ ...v2.active, missionId: mid }, hero, weapon) : null;
    if (combat && mid) {
      activeEncounter = { missionId: mid, encounterIndex: v2.active.encounterIndex, combat, hpCarry: v2.active.hpCarry, txId: v2.active.txId };
      flags.migratedCombat = true;
    }
  }

  const s: SaveState = {
    ...base,
    version: 3,
    nextTx: Math.max(1, v2.nextTx | 0),
    loadout: { hero, weapon, skin },
    heroLoadouts: { [hero]: { weapon, skin } },
    unlockedHeroes: heroes,
    ownedWeapons,
    ownedSkins,
    mastery: Object.fromEntries(Object.entries(v2.mastery ?? {}).map(([k, v]) => [mapItemId(k), v] as const).filter(([k]) => k !== null)) as Record<string, number>,
    tokens: v2.tokens ?? 0,
    pity: Math.max(0, Math.min(9, v2.pity | 0)),
    chests,
    pendingReveal,
    claimedTx: [...(v2.claimedTx ?? [])],
    progress,
    selectedMission: (v2.selectedMission && mapMissionId(v2.selectedMission)) || frontierMission({ progress }),
    trophies: [...(v2.trophies ?? [])],
    activeEncounter,
    settings: { ...DEFAULT_SETTINGS, ...stripUndefined(v2.settings ?? {}) },
    flags,
  };
  return normalizeSave(s);
}

function stripUndefined<T extends object>(o: T): Partial<Settings> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o)) if (v !== undefined && k in DEFAULT_SETTINGS) out[k] = v;
  return out as Partial<Settings>;
}

/** v3 -> v4: entitlements + contracts, then grant every already-met fixed milestone exactly once. */
export function migrateV3toV4(v3: Omit<SaveState, 'entitlements' | 'contracts'> & Partial<Pick<SaveState, 'entitlements' | 'contracts'>>): SaveState {
  const c = v3.contracts;
  const base: SaveState = {
    ...(v3 as SaveState),
    version: 4,
    entitlements: isStrArr(v3.entitlements) ? [...new Set(v3.entitlements)] : [],
    contracts: c && isObj(c) && isObj(c.progress) && isObj(c.runs) && isObj(c.seen)
      ? { progress: { ...c.progress }, runs: { ...c.runs }, seen: { ...c.seen } }
      : emptyContractSave(),
    flags: { ...(v3.flags ?? {}) },
  };
  const r = reconcileMilestones(normalizeSave(base));
  return { ...r.save, flags: { ...r.save.flags, migratedV4: true } };
}

/**
 * v4 -> v5 (master update): crests, challenge records and the optional profile crest, then reconcile the new
 * fixed milestones exactly once: Sunsworn (all 24 Chapter 1 stars) and the sidegrade weapons whose
 * first-clear mission (2-4 Rampart, 3-4 Keystone Maul) was already cleared. Owned items mark their
 * entitlement fulfilled with no duplicate compensation. Pure: running it twice (interrupted migration, or on
 * an already-migrated object) gives the identical result.
 */
export function migrateV4toV5(v4: Omit<SaveState, 'crests' | 'challenges'> & Partial<Pick<SaveState, 'crests' | 'challenges' | 'profileCrest'>>): SaveState {
  const base: SaveState = {
    ...(v4 as SaveState),
    version: 5,
    crests: isStrArr(v4.crests) ? [...v4.crests] : [],
    challenges: initChallengeRecords(isObj(v4.challenges) ? (v4.challenges as SaveState['challenges']) : undefined),
    flags: { ...(v4.flags ?? {}) },
  };
  const r = reconcileMilestones(normalizeSave(base));
  return { ...r.save, flags: { ...r.save.flags, migratedV5: true } };
}

/** Ordered migration table: MIGRATIONS[n] upgrades version n -> n+1. */
export const MIGRATIONS: Readonly<Record<number, (s: any) => any>> = {
  1: migrateV1toV2,
  2: migrateV2toV3,
  3: migrateV3toV4,
  4: migrateV4toV5,
};

export function migrate(obj: Record<string, unknown>): SaveState {
  let cur: any = obj;
  while (cur.version < SAVE_VERSION) {
    const step = MIGRATIONS[cur.version];
    if (!step) throw new Error(`no migration from v${cur.version}`);
    cur = step(cur);
  }
  return cur as SaveState;
}

