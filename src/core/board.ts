/**
 * IRONVALE — pure 8×8 board rules.
 * Index = row * 8 + col. A piece is placed by its anchor: the board index of the
 * piece's bounding-box top-left (offset [0,0]); offsets never wrap across rows.
 * Reserved cells are empty sockets that cannot receive a tile this tray.
 */
import { BOARD_CELLS, BOARD_SIZE, type TileColor } from './types';

export type Cells = ReadonlyArray<readonly [number, number]>;

export const GUARD_PER_LINE = 3;
export const GUARD_CAP = 9;

/** Strike units per placement by lines cleared (superlinear: setup play pays). 5+ lines: 8 + 3 per extra. */
export const LINE_UNITS: readonly number[] = [0, 1, 3, 5, 8];
export function lineUnits(lines: number): number {
  if (lines <= 0) return 0;
  return lines < LINE_UNITS.length ? LINE_UNITS[lines] : LINE_UNITS[LINE_UNITS.length - 1] + (lines - LINE_UNITS.length + 1) * 3;
}

export function emptyBoard(): TileColor[] {
  return new Array<TileColor>(BOARD_CELLS).fill(0);
}

export function boardFromCells(cells: ReadonlyArray<readonly [number, TileColor]>): TileColor[] {
  const b = emptyBoard();
  for (const [i, c] of cells) b[i] = c;
  return b;
}

/** Board indices covered by a piece at an anchor, or null if any cell falls off the board. */
export function placementCells(cells: Cells, anchorIndex: number): number[] | null {
  if (!Number.isInteger(anchorIndex) || anchorIndex < 0 || anchorIndex >= BOARD_CELLS) return null;
  const ar = Math.floor(anchorIndex / BOARD_SIZE);
  const ac = anchorIndex % BOARD_SIZE;
  const out: number[] = [];
  for (const [dr, dc] of cells) {
    const r = ar + dr;
    const c = ac + dc;
    if (r < 0 || r >= BOARD_SIZE || c < 0 || c >= BOARD_SIZE) return null;
    out.push(r * BOARD_SIZE + c);
  }
  return out;
}

/** True if the piece fits entirely on empty, non-reserved cells at the anchor. */
export function canPlace(board: ArrayLike<number>, reserved: readonly number[], cells: Cells, anchorIndex: number): boolean {
  const idx = placementCells(cells, anchorIndex);
  if (!idx) return false;
  for (const i of idx) {
    if (board[i] !== 0) return false;
    if (reserved.includes(i)) return false;
  }
  return true;
}

/** Every anchor at which the piece fits (for snapping / jam checks). */
export function validAnchors(board: ArrayLike<number>, reserved: readonly number[], cells: Cells): number[] {
  const out: number[] = [];
  for (let a = 0; a < BOARD_CELLS; a++) if (canPlace(board, reserved, cells, a)) out.push(a);
  return out;
}

export function fitsAnywhere(board: ArrayLike<number>, reserved: readonly number[], cells: Cells): boolean {
  for (let a = 0; a < BOARD_CELLS; a++) if (canPlace(board, reserved, cells, a)) return true;
  return false;
}

export function emptyCount(board: ArrayLike<number>): number {
  let n = 0;
  for (let i = 0; i < BOARD_CELLS; i++) if (board[i] === 0) n++;
  return n;
}

export function fullRows(board: ArrayLike<number>): number[] {
  const out: number[] = [];
  for (let r = 0; r < BOARD_SIZE; r++) {
    let full = true;
    for (let c = 0; c < BOARD_SIZE; c++) if (board[r * BOARD_SIZE + c] === 0) { full = false; break; }
    if (full) out.push(r);
  }
  return out;
}

export function fullCols(board: ArrayLike<number>): number[] {
  const out: number[] = [];
  for (let c = 0; c < BOARD_SIZE; c++) {
    let full = true;
    for (let r = 0; r < BOARD_SIZE; r++) if (board[r * BOARD_SIZE + c] === 0) { full = false; break; }
    if (full) out.push(c);
  }
  return out;
}

export interface PlacementResult {
  board: TileColor[];
  /** indices the piece occupied */
  placed: number[];
  rows: number[];
  cols: number[];
  /** unique cleared cells (a crossing's shared cell appears once) */
  clearedCells: number[];
  lines: number;
  units: number;
}

/**
 * Place a piece and resolve clears. Throws if the placement is illegal.
 * Lines are detected after the piece lands; all completed rows and columns clear together.
 */
export function applyPlacement(
  board: ArrayLike<number>,
  reserved: readonly number[],
  cells: Cells,
  anchorIndex: number,
  color: Exclude<TileColor, 0>,
): PlacementResult {
  if (!canPlace(board, reserved, cells, anchorIndex)) throw new Error(`Illegal placement at ${anchorIndex}`);
  const placed = placementCells(cells, anchorIndex)!;
  const next = Array.from(board) as TileColor[];
  for (const i of placed) next[i] = color;
  const rows = fullRows(next);
  const cols = fullCols(next);
  const cleared = new Set<number>();
  for (const r of rows) for (let c = 0; c < BOARD_SIZE; c++) cleared.add(r * BOARD_SIZE + c);
  for (const c of cols) for (let r = 0; r < BOARD_SIZE; r++) cleared.add(r * BOARD_SIZE + c);
  const clearedCells = Array.from(cleared).sort((a, b) => a - b);
  for (const i of clearedCells) next[i] = 0;
  const lines = rows.length + cols.length;
  return { board: next, placed, rows, cols, clearedCells, lines, units: lineUnits(lines) };
}

export interface ClearPreview {
  valid: boolean;
  cells: number[];
  rows: number[];
  cols: number[];
  clearedCells: number[];
  units: number;
}

/** Board-only preview (no weapon perks). For the full combat preview use combat.previewPlacement. */
export function previewClears(board: ArrayLike<number>, reserved: readonly number[], cells: Cells, anchorIndex: number): ClearPreview {
  const idx = placementCells(cells, anchorIndex) ?? [];
  if (!canPlace(board, reserved, cells, anchorIndex)) {
    return { valid: false, cells: idx, rows: [], cols: [], clearedCells: [], units: 0 };
  }
  const r = applyPlacement(board, reserved, cells, anchorIndex, 1);
  return { valid: true, cells: r.placed, rows: r.rows, cols: r.cols, clearedCells: r.clearedCells, units: r.units };
}

/** Indices of a 2×2 area by its top-left index; null if it would leave the board. */
export function area2x2(topLeft: number): number[] | null {
  if (!Number.isInteger(topLeft) || topLeft < 0 || topLeft >= BOARD_CELLS) return null;
  const r = Math.floor(topLeft / BOARD_SIZE);
  const c = topLeft % BOARD_SIZE;
  if (r > BOARD_SIZE - 2 || c > BOARD_SIZE - 2) return null;
  return [topLeft, topLeft + 1, topLeft + BOARD_SIZE, topLeft + BOARD_SIZE + 1];
}
