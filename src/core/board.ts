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

/** True when every one of the 64 cells is empty (a 'perfect clear'). Pure; presentation only. */
export function isBoardEmpty(board: ArrayLike<number>): boolean {
  return emptyCount(board) === BOARD_CELLS;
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

// ---------------------------------------------------------------- UI helpers (hint + magnetic snap)

export interface RankedPlacement {
  anchor: number;
  /** board indices the piece would cover */
  cells: number[];
  rows: number[];
  cols: number[];
  lines: number;
  units: number;
}

/** The slice of a CombatState the helpers need (so board.ts stays free of combat imports). */
export interface PlacementView {
  board: ArrayLike<number>;
  reserved: readonly number[];
  tray: ReadonlyArray<{ cells: Cells } | null>;
}

/** Edge/neighbour contact of a placement: higher = tucked against walls and existing tiles (tidier). */
function contact(board: ArrayLike<number>, placed: readonly number[]): number {
  const own = new Set(placed);
  let n = 0;
  for (const i of placed) {
    const r = Math.floor(i / BOARD_SIZE);
    const c = i % BOARD_SIZE;
    for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) {
      const rr = r + dr;
      const cc = c + dc;
      if (rr < 0 || rr >= BOARD_SIZE || cc < 0 || cc >= BOARD_SIZE) n++;
      else {
        const j = rr * BOARD_SIZE + cc;
        if (!own.has(j) && board[j] !== 0) n++;
      }
    }
  }
  return n;
}

/**
 * Hint helper: every legal anchor for the piece in `slot`, best first. Ranking: most strike units
 * (more lines, superlinear), then most lines, then tidiest (contact with walls and tiles), then lowest anchor.
 * Pass `limit` to keep only the top N (default: all). Returns [] for a placed/empty slot.
 */
export function bestPlacements(state: PlacementView, slot: number, limit: number = BOARD_CELLS): RankedPlacement[] {
  const p = state.tray[slot];
  if (!p) return [];
  const out: Array<RankedPlacement & { contact: number }> = [];
  for (const a of validAnchors(state.board, state.reserved, p.cells)) {
    const r = applyPlacement(state.board, state.reserved, p.cells, a, 1);
    out.push({ anchor: a, cells: r.placed, rows: r.rows, cols: r.cols, lines: r.lines, units: r.units, contact: contact(state.board, r.placed) });
  }
  out.sort((x, y) => y.units - x.units || y.lines - x.lines || y.contact - x.contact || x.anchor - y.anchor);
  return out.slice(0, Math.max(0, limit)).map(({ contact: _c, ...rest }) => rest);
}

export interface SnapCandidate {
  anchor: number;
  /** distance (in cells) from the approximate anchor to this anchor */
  dist: number;
  /** lines this placement would clear (so the UI can prefer clearing snaps on ties) */
  lines: number;
}

/**
 * Magnetic snapping: legal anchors within `radius` cells (Euclidean, in board cells) of an approximate
 * anchor, nearest first (ties: more lines cleared, then lower index). `approx` is a board index or a
 * fractional { row, col } of the piece's bounding-box top-left (from the pointer position).
 */
export function snapCandidates(
  board: ArrayLike<number>,
  reserved: readonly number[],
  cells: Cells,
  approx: number | { row: number; col: number },
  radius: number = 1.5,
): SnapCandidate[] {
  const row = typeof approx === 'number' ? Math.floor(approx / BOARD_SIZE) : approx.row;
  const col = typeof approx === 'number' ? approx % BOARD_SIZE : approx.col;
  if (!Number.isFinite(row) || !Number.isFinite(col)) return [];
  const out: SnapCandidate[] = [];
  const r0 = Math.max(0, Math.floor(row - radius));
  const r1 = Math.min(BOARD_SIZE - 1, Math.ceil(row + radius));
  const c0 = Math.max(0, Math.floor(col - radius));
  const c1 = Math.min(BOARD_SIZE - 1, Math.ceil(col + radius));
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      const dist = Math.hypot(r - row, c - col);
      if (dist > radius) continue;
      const a = r * BOARD_SIZE + c;
      if (!canPlace(board, reserved, cells, a)) continue;
      out.push({ anchor: a, dist, lines: applyPlacement(board, reserved, cells, a, 1).lines });
    }
  }
  out.sort((x, y) => x.dist - y.dist || y.lines - x.lines || x.anchor - y.anchor);
  return out;
}
