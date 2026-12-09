/**
 * IRONVALE — tray solver, deal and start layouts.
 *
 * findSequence: bounded DFS proving that a set of offered pieces has at least one
 * complete legal placement ORDER from the current board, simulating clears during
 * the sequence and respecting reserved cells. Returns a witness [[slot, anchor], ...].
 *
 * dealTray: weighted random (or authored) trays, each validated by the solver; on
 * failure/budget exhaustion it retries, then falls back to a validated single-cell
 * tray; if even that has no legal sequence the result is flagged `jam`.
 */
import { BOARD_CELLS, BOARD_SIZE, type Piece, type TileColor, type Tray } from './types';
import { FALLBACK_SHAPE_ID, POOL, getShape, hasShape, type PoolEntry } from './pieces';
import { nextInt, weightedPick } from './rng';
import { type Cells } from './board';

export const DEFAULT_SOLVER_BUDGET = 20000;
export const DEFAULT_DEAL_ATTEMPTS = 8;

interface Mask {
  slot: number;
  key: string;
  w: number;
  h: number;
  rows: number[];
}

function maskOf(slot: number, cells: Cells): Mask {
  let w = 0;
  let h = 0;
  for (const [r, c] of cells) {
    if (r + 1 > h) h = r + 1;
    if (c + 1 > w) w = c + 1;
  }
  const rows = new Array<number>(h).fill(0);
  for (const [r, c] of cells) rows[r] |= 1 << c;
  return { slot, key: rows.join(','), w, h, rows };
}

function toRowBits(board: ArrayLike<number>): number[] {
  const out = new Array<number>(BOARD_SIZE).fill(0);
  for (let i = 0; i < BOARD_CELLS; i++) if (board[i] !== 0) out[(i / BOARD_SIZE) | 0] |= 1 << i % BOARD_SIZE;
  return out;
}

function reservedBits(reserved: readonly number[]): number[] {
  const out = new Array<number>(BOARD_SIZE).fill(0);
  for (const i of reserved) out[(i / BOARD_SIZE) | 0] |= 1 << i % BOARD_SIZE;
  return out;
}

export type SolveResult =
  | { ok: true; witness: Array<[number, number]>; nodes: number }
  | { ok: false; reason: 'unsolvable' | 'budget'; nodes: number };

/**
 * Search for a full placement order of every non-null piece.
 * `pieces[i]` = cells of slot i (null = already placed). Witness anchors are board indices.
 */
export function findSequence(
  board: ArrayLike<number>,
  reserved: readonly number[],
  pieces: ReadonlyArray<Cells | null>,
  budget: number = DEFAULT_SOLVER_BUDGET,
): SolveResult {
  const masks: Mask[] = [];
  pieces.forEach((p, slot) => {
    if (p) masks.push(maskOf(slot, p));
  });
  if (masks.length === 0) return { ok: true, witness: [], nodes: 0 };
  const res = reservedBits(reserved);
  const path: Array<[number, number]> = [];
  let nodes = 0;
  let exhausted = false;

  const dfs = (occ: number[], remaining: Mask[]): boolean => {
    const seen = new Set<string>();
    for (let k = 0; k < remaining.length; k++) {
      const m = remaining[k];
      if (seen.has(m.key)) continue; // identical shapes: order between them is irrelevant
      seen.add(m.key);
      const rest = remaining.filter((_, j) => j !== k);
      for (let r = 0; r <= BOARD_SIZE - m.h; r++) {
        for (let c = 0; c <= BOARD_SIZE - m.w; c++) {
          if (++nodes > budget) {
            exhausted = true;
            return false;
          }
          let fits = true;
          for (let i = 0; i < m.h; i++) {
            if ((occ[r + i] | res[r + i]) & (m.rows[i] << c)) {
              fits = false;
              break;
            }
          }
          if (!fits) continue;
          path.push([m.slot, r * BOARD_SIZE + c]);
          if (rest.length === 0) return true;
          const next = occ.slice();
          for (let i = 0; i < m.h; i++) next[r + i] |= m.rows[i] << c;
          // only lines touched by this piece can have become full
          let clearRows = 0;
          for (let i = 0; i < m.h; i++) if (next[r + i] === 0xff) clearRows |= 1 << (r + i);
          let colMask = 0;
          for (let cc = c; cc < c + m.w; cc++) {
            const bit = 1 << cc;
            let full = true;
            for (let rr = 0; rr < BOARD_SIZE; rr++) if (!(next[rr] & bit)) { full = false; break; }
            if (full) colMask |= bit;
          }
          if (clearRows || colMask) {
            for (let rr = 0; rr < BOARD_SIZE; rr++) {
              if (clearRows & (1 << rr)) next[rr] = 0;
              else next[rr] &= ~colMask & 0xff;
            }
          }
          if (dfs(next, rest)) return true;
          path.pop();
          if (exhausted) return false;
        }
      }
    }
    return false;
  };

  const ok = dfs(toRowBits(board), masks);
  if (ok) return { ok: true, witness: path.slice(), nodes };
  return { ok: false, reason: exhausted ? 'budget' : 'unsolvable', nodes };
}

// ---------------------------------------------------------------- dealing

export interface DealInput {
  board: ArrayLike<number>;
  reserved: readonly number[];
  rngState: number;
  /** turn number, used for piece ids 't{turn}-{slot}' */
  turn: number;
  /** authored shapeIds for this tray (tutorial). Validated like any other tray. */
  authored?: readonly string[];
  budget?: number;
  attempts?: number;
}

export interface DealResult {
  tray: Tray;
  witness: Array<[number, number]> | null;
  rngState: number;
  source: 'authored' | 'random' | 'fallback';
  /** true if even the fallback tray has no legal complete sequence (enter jam flow). */
  jam: boolean;
}

function makeTray(shapeIds: readonly string[], turn: number, rngState: number): [Tray, number] {
  let s = rngState;
  const pieces: Piece[] = shapeIds.map((id, slot) => {
    const shape = getShape(id);
    let color: number;
    [color, s] = nextInt(s, 1, 4);
    return { shapeId: shape.shapeId, cells: shape.cells, id: `t${turn}-${slot}`, color: color as Exclude<TileColor, 0> };
  });
  return [[pieces[0], pieces[1], pieces[2]], s];
}

/** Draw three weighted shapes from the published pool. */
export function drawShapes(rngState: number, pool: readonly PoolEntry[] = POOL): [string[], number] {
  let s = rngState;
  const ids: string[] = [];
  for (let i = 0; i < 3; i++) {
    let e: PoolEntry;
    [e, s] = weightedPick(s, pool, (p) => p.weight);
    ids.push(e.shapeId);
  }
  return [ids, s];
}

/** Deal a validated tray. Pure: returns the next rng state. */
export function dealTray(input: DealInput): DealResult {
  const budget = input.budget ?? DEFAULT_SOLVER_BUDGET;
  const attempts = input.attempts ?? DEFAULT_DEAL_ATTEMPTS;
  let s = input.rngState;

  if (input.authored && input.authored.length === 3 && input.authored.every(hasShape)) {
    const ids = input.authored;
    const sol = findSequence(input.board, input.reserved, ids.map((id) => getShape(id).cells), budget);
    if (sol.ok) {
      let tray: Tray;
      [tray, s] = makeTray(ids, input.turn, s);
      return { tray, witness: sol.witness, rngState: s, source: 'authored', jam: false };
    }
  }

  for (let a = 0; a < attempts; a++) {
    let ids: string[];
    [ids, s] = drawShapes(s);
    const sol = findSequence(input.board, input.reserved, ids.map((id) => getShape(id).cells), budget);
    if (sol.ok) {
      let tray: Tray;
      [tray, s] = makeTray(ids, input.turn, s);
      return { tray, witness: sol.witness, rngState: s, source: 'random', jam: false };
    }
  }

  const fb = [FALLBACK_SHAPE_ID, FALLBACK_SHAPE_ID, FALLBACK_SHAPE_ID];
  const sol = findSequence(input.board, input.reserved, fb.map((id) => getShape(id).cells), budget);
  let tray: Tray;
  [tray, s] = makeTray(fb, input.turn, s);
  if (sol.ok) return { tray, witness: sol.witness, rngState: s, source: 'fallback', jam: false };
  return { tray, witness: null, rngState: s, source: 'fallback', jam: true };
}

// ---------------------------------------------------------------- start layouts

export interface StartLayout {
  cells: Array<[number, Exclude<TileColor, 0>]>;
  rngState: number;
}

/**
 * Deterministic sparse start: 12–18 occupied cells, no full line, no line above 6 cells,
 * with one "setup" row or column holding 6 cells whose 2 gaps are adjacent, so a
 * two-cell piece (or longer) can complete it early.
 */
export function generateStartLayout(rngState: number): StartLayout {
  let s = rngState;
  let n: number;
  [n, s] = nextInt(s, 12, 18);
  const occ = new Array<boolean>(BOARD_CELLS).fill(false);
  const rowCount = new Array<number>(BOARD_SIZE).fill(0);
  const colCount = new Array<number>(BOARD_SIZE).fill(0);
  const set = (i: number) => {
    occ[i] = true;
    rowCount[(i / BOARD_SIZE) | 0]++;
    colCount[i % BOARD_SIZE]++;
  };

  let horizontal: number;
  [horizontal, s] = nextInt(s, 0, 1);
  let line: number;
  [line, s] = nextInt(s, 0, BOARD_SIZE - 1);
  let gapStart: number;
  [gapStart, s] = nextInt(s, 0, BOARD_SIZE - 2);
  for (let k = 0; k < BOARD_SIZE; k++) {
    if (k === gapStart || k === gapStart + 1) continue;
    set(horizontal ? line * BOARD_SIZE + k : k * BOARD_SIZE + line);
  }

  let guard = 0;
  let placed = 6;
  while (placed < n && guard++ < 1000) {
    let i: number;
    [i, s] = nextInt(s, 0, BOARD_CELLS - 1);
    if (occ[i]) continue;
    const r = (i / BOARD_SIZE) | 0;
    const c = i % BOARD_SIZE;
    // keep the setup line's gap open, and keep every other line <= 5 so the start stays sparse
    if (horizontal ? r === line : c === line) continue;
    if (rowCount[r] >= 5 || colCount[c] >= 5) continue;
    set(i);
    placed++;
  }

  const cells: Array<[number, Exclude<TileColor, 0>]> = [];
  for (let i = 0; i < BOARD_CELLS; i++) {
    if (!occ[i]) continue;
    let color: number;
    [color, s] = nextInt(s, 1, 4);
    cells.push([i, color as Exclude<TileColor, 0>]);
  }
  return { cells, rngState: s };
}
