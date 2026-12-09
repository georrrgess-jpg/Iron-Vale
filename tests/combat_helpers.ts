import type { CombatState, EncounterDef, EnemyDef, HeroId, Intent, Piece, TileColor, Tray, WeaponDef, WeaponFamily } from '../src/core/types';
import { createCombat, type CombatContext } from '../src/core/combat';
import { getShape } from '../src/core/pieces';

export function weapon(family: WeaponFamily, over: Partial<WeaponDef> = {}): WeaponDef {
  return { id: `test_${family}`, name: `Test ${family}`, family, rarity: 'common', baseAttack: 10, description: '', region: 1, ...over };
}

export const JAB: Intent = { name: 'Jab', damage: 18, hits: 1 };

export function enemy(over: Partial<EnemyDef> = {}): EnemyDef {
  return { id: 'dummy', name: 'Dummy', maxHp: 1000, armor: 0, pattern: [JAB], ...over };
}

export function encounter(e: EnemyDef = enemy(), extra: Partial<EncounterDef> = {}): EncounterDef {
  return { enemy: e, startCells: [], ...extra };
}

/** '#' = occupied, '.' = empty. Missing rows are empty. */
export function boardOf(rows: string[]): TileColor[] {
  const b: TileColor[] = new Array(64).fill(0);
  rows.forEach((line, r) => {
    for (let c = 0; c < 8; c++) if (line[c] === '#') b[r * 8 + c] = 1;
  });
  return b;
}

export function piece(shapeId: string, slot: number, turn = 1): Piece {
  const s = getShape(shapeId);
  return { shapeId, cells: s.cells, id: `t${turn}-${slot}`, color: 2 };
}

export function trayOf(ids: Array<string | null>, turn = 1): Tray {
  return [0, 1, 2].map((i) => (ids[i] ? piece(ids[i]!, i, turn) : null)) as Tray;
}

export interface SetupOpts {
  enemy?: EnemyDef;
  enc?: EncounterDef;
  weapon?: WeaponDef;
  hero?: HeroId;
  board?: string[];
  tray?: Array<string | null>;
  hp?: number;
  maxHp?: number;
  seed?: number;
  attackMultiplier?: number;
}

export function setup(o: SetupOpts = {}): { state: CombatState; ctx: CombatContext } {
  const enc = o.enc ?? encounter(o.enemy ?? enemy());
  const w = o.weapon ?? weapon('twin');
  const state = createCombat(enc, { hero: o.hero ?? 'garrick', weapon: w, maxHp: o.maxHp ?? 100, hp: o.hp, seed: o.seed ?? 7 });
  if (o.board) state.board = boardOf(o.board);
  if (o.tray) {
    state.tray = trayOf(o.tray, state.turn);
    state.bank.placements = 3 - o.tray.filter(Boolean).length;
  }
  if (o.board || o.tray) {
    state.reserved = [];
    state.witness = null;
  }
  return { state, ctx: { encounter: enc, weapon: w, attackMultiplier: o.attackMultiplier } };
}

export const idx = (r: number, c: number) => r * 8 + c;
