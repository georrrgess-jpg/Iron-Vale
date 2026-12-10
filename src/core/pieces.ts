/**
 * IRONVALE — fixed, published piece pool.
 *
 * Every orientation is its own shapeId. There is deliberately NO rotation or
 * mirroring API anywhere: a dealt piece keeps exactly the cells it was offered with.
 * Cells are [row, col] offsets normalised so min row = min col = 0.
 * A placement "anchor" is the board index of the piece's bounding-box top-left (offset [0,0]).
 */
import type { PieceShape } from './types';

export interface PoolEntry extends PieceShape {
  /** relative deal weight (smaller pieces are a bit more common). */
  weight: number;
  /** bounding box */
  width: number;
  height: number;
  /** row bitmasks (bit c = column c of the bounding box), length = height. */
  rowMasks: readonly number[];
  /** column bitmasks (bit r = row r of the bounding box), length = width. */
  colMasks: readonly number[];
  /** number of cells. */
  size: number;
  /** look-alike family used by the dealer's variety rules (all bars are 'bar', S and Z are 'zig', ...). */
  group: ShapeGroup;
}

export type ShapeGroup = 'dot' | 'bar' | 'corner' | 'block' | 'hook' | 'tee' | 'zig' | 'big';

function groupOf(id: string): ShapeGroup {
  switch (id[0]) {
    case 'M': return 'dot';
    case 'I': return 'bar';
    case 'O':
    case 'R': return 'block';
    case 'T': return 'tee';
    case 'S':
    case 'Z': return 'zig';
    case 'L': return id[1] === '3' ? 'corner' : id[1] === '5' ? 'big' : 'hook';
    default: return 'hook'; // J4*
  }
}

/** Shape art: '#' = cell. Rows separated by '/'. */
const SHAPE_ART: ReadonlyArray<readonly [string, string, number]> = [
  // id, art, weight
  ['M1', '#', 3],
  ['I2h', '##', 4],
  ['I2v', '#/#', 4],
  ['I3h', '###', 4],
  ['I3v', '#/#/#', 4],
  ['I4h', '####', 3],
  ['I4v', '#/#/#/#', 3],
  ['I5h', '#####', 2],
  ['I5v', '#/#/#/#/#', 2],
  // small corners (L-trominoes)
  ['L3a', '#./##', 3],
  ['L3b', '##/#.', 3],
  ['L3c', '##/.#', 3],
  ['L3d', '.#/##', 3],
  // squares
  ['O4', '##/##', 3],
  ['O9', '###/###/###', 1],
  // rectangles
  ['R6h', '###/###', 1],
  ['R6v', '##/##/##', 1],
  // L tetrominoes
  ['L4a', '#./#./##', 2],
  ['L4b', '###/#..', 2],
  ['L4c', '##/.#/.#', 2],
  ['L4d', '..#/###', 2],
  // J tetrominoes
  ['J4a', '.#/.#/##', 2],
  ['J4b', '#../###', 2],
  ['J4c', '##/#./#.', 2],
  ['J4d', '###/..#', 2],
  // T tetrominoes
  ['T4u', '.#./###', 2],
  ['T4d', '###/.#.', 2],
  ['T4l', '.#/##/.#', 2],
  ['T4r', '#./##/#.', 2],
  // S / Z tetrominoes
  ['S4h', '.##/##.', 2],
  ['S4v', '#./##/.#', 2],
  ['Z4h', '##./.##', 2],
  ['Z4v', '.#/##/#.', 2],
  // big 3x3 corners (5 cells)
  ['L5a', '#../#../###', 1],
  ['L5b', '###/#../#..', 1],
  ['L5c', '###/..#/..#', 1],
  ['L5d', '..#/..#/###', 1],
];

function build(id: string, art: string, weight: number): PoolEntry {
  const rows = art.split('/');
  const cells: Array<readonly [number, number]> = [];
  const rowMasks: number[] = [];
  rows.forEach((line, r) => {
    let m = 0;
    for (let c = 0; c < line.length; c++) {
      if (line[c] === '#') {
        cells.push([r, c] as const);
        m |= 1 << c;
      }
    }
    rowMasks.push(m);
  });
  const width = Math.max(...rows.map((l) => l.length));
  const colMasks: number[] = new Array<number>(width).fill(0);
  for (const [r, c] of cells) colMasks[c] |= 1 << r;
  return Object.freeze({
    shapeId: id,
    cells: Object.freeze(cells),
    weight,
    width,
    height: rows.length,
    rowMasks: Object.freeze(rowMasks),
    colMasks: Object.freeze(colMasks),
    size: cells.length,
    group: groupOf(id),
  });
}

/** The published pool, in stable order. */
export const POOL: readonly PoolEntry[] = Object.freeze(SHAPE_ART.map(([id, art, w]) => build(id, art, w)));

const BY_ID: ReadonlyMap<string, PoolEntry> = new Map(POOL.map((p) => [p.shapeId, p]));

/** All published shape ids. */
export const SHAPE_IDS: readonly string[] = POOL.map((p) => p.shapeId);

/** Look up a shape; throws on an unknown id. */
export function getShape(shapeId: string): PoolEntry {
  const s = BY_ID.get(shapeId);
  if (!s) throw new Error(`Unknown shapeId '${shapeId}'`);
  return s;
}

export function hasShape(shapeId: string): boolean {
  return BY_ID.has(shapeId);
}

/** Deal weight of a shape (0 for unknown ids). */
export function shapeWeight(shapeId: string): number {
  return BY_ID.get(shapeId)?.weight ?? 0;
}

/** Fallback tray shape (single cell) and Nyx's fixed two-cell horizontal bar. */
export const FALLBACK_SHAPE_ID = 'M1';
export const NYX_BAR_SHAPE_ID = 'I2h';

/** Bounding-box helpers for arbitrary cell lists (e.g. pieces restored from a save). */
export function shapeBounds(cells: ReadonlyArray<readonly [number, number]>): { width: number; height: number } {
  let w = 0;
  let h = 0;
  for (const [r, c] of cells) {
    if (r + 1 > h) h = r + 1;
    if (c + 1 > w) w = c + 1;
  }
  return { width: w, height: h };
}
