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
import { nextFloat, nextInt, weightedPick } from './rng';
import { applyPlacement, type Cells } from './board';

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
  sticky: readonly number[] = [],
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
  // whole stone blocks: a clear through one only cracks it (the cell stays occupied once, then clears normally)
  const stick0 = reservedBits(sticky);

  const dfs = (occ: number[], remaining: Mask[], stick: number[] = stick0): boolean => {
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
          let nextStick = stick;
          if (clearRows || colMask) {
            nextStick = stick.slice();
            for (let rr = 0; rr < BOARD_SIZE; rr++) {
              const gone = clearRows & (1 << rr) ? 0xff : colMask;
              next[rr] = (next[rr] & ~gone & 0xff) | (stick[rr] & gone);
              nextStick[rr] = stick[rr] & ~gone & 0xff;
            }
          }
          if (dfs(next, rest, nextStick)) return true;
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

// ---------------------------------------------------------------- board analysis

/** What each published shape could do on the CURRENT board (one placement, no lookahead). */
export interface ShapeProfile {
  shapeId: string;
  /** legal anchors right now */
  fits: number;
  /** most lines a single placement completes right now (0 = cannot clear) */
  bestLines: number;
  /** anchors that complete 2+ lines at once */
  multiAnchors: number;
}

export interface BoardAnalysis {
  occupied: number;
  /** (occupied + reserved) / 64 */
  fill: number;
  /** 0 = comfortable, 1 = crowded (fill and mobility combined) */
  crowd: number;
  /** lines that need exactly one more (usable) cell */
  nearMiss: number;
  /** aligned with POOL */
  profiles: ShapeProfile[];
  /** some shape could clear a line right now */
  canClear: boolean;
  /** some shape could clear 2+ lines with one placement right now */
  canMulti: boolean;
}

function popcount8(v: number): number {
  let n = 0;
  for (let x = v & 0xff; x; x &= x - 1) n++;
  return n;
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/**
 * Fast per-shape view of the board used by the dealer (and exported for tooling/tests).
 * Cost: ~36 shapes x <=64 anchors of bitmask checks (well under a millisecond).
 */
export function analyzeBoard(board: ArrayLike<number>, reserved: readonly number[] = []): BoardAnalysis {
  const occ = toRowBits(board);
  const res = reservedBits(reserved);
  const colOcc = new Array<number>(BOARD_SIZE).fill(0);
  let occupied = 0;
  for (let r = 0; r < BOARD_SIZE; r++) {
    occupied += popcount8(occ[r]);
    for (let c = 0; c < BOARD_SIZE; c++) if (occ[r] & (1 << c)) colOcc[c] |= 1 << r;
  }
  let nearMiss = 0;
  for (let k = 0; k < BOARD_SIZE; k++) {
    if (popcount8(occ[k]) === BOARD_SIZE - 1 && !(res[k] & ~occ[k] & 0xff)) nearMiss++;
    if (popcount8(colOcc[k]) === BOARD_SIZE - 1) {
      const gapRow = Math.log2(~colOcc[k] & 0xff) | 0;
      if (!(res[gapRow] & (1 << k))) nearMiss++;
    }
  }
  const profiles: ShapeProfile[] = [];
  let canClear = false;
  let canMulti = false;
  let dominoFits = 0;
  for (const p of POOL) {
    const w = p.width;
    const h = p.height;
    const rows = p.rowMasks;
    const cols = p.colMasks;
    let fits = 0;
    let best = 0;
    let multi = 0;
    for (let r = 0; r <= BOARD_SIZE - h; r++) {
      for (let c = 0; c <= BOARD_SIZE - w; c++) {
        let ok = true;
        for (let i = 0; i < h; i++) {
          if ((occ[r + i] | res[r + i]) & (rows[i] << c)) { ok = false; break; }
        }
        if (!ok) continue;
        fits++;
        let lines = 0;
        for (let i = 0; i < h; i++) if ((occ[r + i] | (rows[i] << c)) === 0xff) lines++;
        for (let j = 0; j < w; j++) if ((colOcc[c + j] | (cols[j] << r)) === 0xff) lines++;
        if (lines > best) best = lines;
        if (lines >= 2) multi++;
      }
    }
    if (p.shapeId === 'I2h' || p.shapeId === 'I2v') dominoFits += fits;
    if (best > 0) canClear = true;
    if (multi > 0) canMulti = true;
    profiles.push({ shapeId: p.shapeId, fits, bestLines: best, multiAnchors: multi });
  }
  const fill = (occupied + new Set(reserved).size) / BOARD_CELLS;
  const fillCrowd = clamp01((fill - 0.3) / 0.4);
  const mobCrowd = clamp01((14 - dominoFits) / 14);
  return { occupied, fill, crowd: Math.max(fillCrowd, 0.85 * mobCrowd), nearMiss, profiles, canClear, canMulti };
}

// ---------------------------------------------------------------- dealing

/**
 * Dealer memory carried between trays (optional, stored on the combat state as `dealMemory`).
 * Missing/old values are safe: the dealer treats them as "fresh".
 */
export interface DealMemory {
  /** shape ids of the previous tray */
  last: string[];
  /** consecutive finished trays with no line clear (pity counter) */
  dry: number;
}

export type DealTag = 'mercy' | 'setup' | 'pity' | 'forgiving';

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
  /** adaptive fair dealing (default) or the original weighted-random dealer ('classic', kept for A/B sims). */
  mode?: 'adaptive' | 'classic';
  memory?: DealMemory;
  /** whole stone blocks (board indices): occupied, and a clear through one only cracks it (solver models it exactly) */
  sticky?: readonly number[];
  /** 0..1 extra help after consecutive losses: clearing pieces come more often and sooner */
  help?: number;
}

export interface DealResult {
  tray: Tray;
  witness: Array<[number, number]> | null;
  rngState: number;
  source: 'authored' | 'random' | 'fallback';
  /** true if even the fallback tray has no legal complete sequence (enter jam flow). */
  jam: boolean;
  /** why the dealer leaned (adaptive only; for the UI's "lucky draw" flourish and diagnostics) */
  tags?: DealTag[];
  /** board crowding 0..1 at deal time (adaptive only) */
  crowd?: number;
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

/** Draw three weighted shapes from the published pool (the classic, board-blind draw). */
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

const ADAPTIVE_BUDGET = 4000;
const ADAPTIVE_ATTEMPTS = 12;

function weightFor(p: PoolEntry, prof: ShapeProfile, crowd: number, chosen: readonly PoolEntry[], last: readonly string[], strict: boolean, onlyClearing: boolean, wantMulti: boolean): number {
  if (onlyClearing && prof.bestLines <= 0) return 0;
  if (wantMulti && prof.multiAnchors <= 0) return 0;
  // size preference: roomy boards like big shapes, crowded boards want small ones
  const a = 0.12 + (-0.55 - 0.12) * crowd;
  let w = p.weight * Math.exp(a * (p.size - 3));
  if (prof.fits === 0) {
    if (strict) return 0;
    w *= 0.08;
  } else {
    w *= Math.pow(Math.min(1, prof.fits / 10), 0.25 + 0.75 * crowd);
  }
  if (prof.bestLines > 0) w *= 1 + 0.8 * crowd;
  for (const c of chosen) {
    if (c.shapeId === p.shapeId) w *= 0.06;
    else if (c.group === p.group) w *= 0.4;
    else if (c.size === p.size) w *= 0.8;
  }
  if (last.includes(p.shapeId)) w *= 0.12;
  return w;
}

function pickWeighted(rng: number, weights: number[]): [number, number] {
  let total = 0;
  for (const w of weights) total += w;
  if (total <= 0) return [-1, rng];
  const [f, s] = nextFloat(rng);
  let r = f * total;
  for (let i = 0; i < weights.length; i++) {
    r -= weights[i];
    if (r < 0 && weights[i] > 0) return [i, s];
  }
  for (let i = weights.length - 1; i >= 0; i--) if (weights[i] > 0) return [i, s];
  return [-1, s];
}

interface Need {
  clear: boolean;
  multi: boolean;
}

/** One board-aware draw of three shapes honouring the clear / setup guarantees. Returns pool indices. */
function drawAdaptive(a: BoardAnalysis, crowd: number, last: readonly string[], need: Need, strict: boolean, rng: number): [number[], number] {
  let s = rng;
  const picked: number[] = [];
  const poolIdx = (e: number) => POOL[e];
  const drawOne = (chosen: number[], onlyClearing: boolean, wantMulti: boolean): number => {
    const chosenEntries = chosen.map(poolIdx);
    let weights = POOL.map((p, i) => weightFor(p, a.profiles[i], crowd, chosenEntries, last, strict, onlyClearing, wantMulti));
    let idx: number;
    [idx, s] = pickWeighted(s, weights);
    if (idx < 0 && strict) {
      weights = POOL.map((p, i) => weightFor(p, a.profiles[i], crowd, chosenEntries, last, false, onlyClearing, wantMulti));
      [idx, s] = pickWeighted(s, weights);
    }
    return idx;
  };
  for (let k = 0; k < 3; k++) {
    const idx = drawOne(picked, false, false);
    picked.push(idx < 0 ? 0 : idx);
  }
  const replaceSlot = (protectedSlots: number[]): number => {
    let slot = -1;
    let size = -1;
    for (let k = 0; k < 3; k++) {
      if (protectedSlots.includes(k)) continue;
      if (POOL[picked[k]].size > size) {
        size = POOL[picked[k]].size;
        slot = k;
      }
    }
    return slot;
  };
  const clearing = () => picked.map((e, k) => (a.profiles[e].bestLines > 0 ? k : -1)).filter((k) => k >= 0);
  const multi = () => picked.map((e, k) => (a.profiles[e].multiAnchors > 0 ? k : -1)).filter((k) => k >= 0);
  if (need.multi && a.canMulti && multi().length === 0) {
    const slot = replaceSlot(clearing().length === 1 ? clearing() : []);
    if (slot >= 0) {
      const others = picked.filter((_, k) => k !== slot);
      const idx = drawOne(others, false, true);
      if (idx >= 0) picked[slot] = idx;
    }
  }
  if (need.clear && a.canClear && clearing().length === 0) {
    const slot = replaceSlot([]);
    const others = picked.filter((_, k) => k !== slot);
    const idx = drawOne(others, true, false);
    if (idx >= 0) picked[slot] = idx;
  }
  return [picked, s];
}

/** Apply a mask at (r,c) on row bits, resolving clears like the real board. */
function stepBits(occ: number[], m: Mask, r: number, c: number): { next: number[]; lines: number } {
  const next = occ.slice();
  for (let i = 0; i < m.h; i++) next[r + i] |= m.rows[i] << c;
  let clearRows = 0;
  let lines = 0;
  for (let i = 0; i < m.h; i++) if (next[r + i] === 0xff) { clearRows |= 1 << (r + i); lines++; }
  let colMask = 0;
  for (let cc = c; cc < c + m.w; cc++) {
    const bit = 1 << cc;
    let full = true;
    for (let rr = 0; rr < BOARD_SIZE; rr++) if (!(next[rr] & bit)) { full = false; break; }
    if (full) { colMask |= bit; lines++; }
  }
  if (clearRows || colMask) {
    for (let rr = 0; rr < BOARD_SIZE; rr++) {
      if (clearRows & (1 << rr)) next[rr] = 0;
      else next[rr] &= ~colMask & 0xff;
    }
  }
  return { next, lines };
}

/**
 * Jam risk of a candidate tray: a few quick seeded playouts of imperfect play (random legal moves that
 * prefer clears, and greedy most-lines play). Returns jams*100 + mean end fill, so lower is friendlier.
 * Skilled (planning) play is never constrained by this: the solver guarantee is checked separately.
 */
const MV_Q = new Int8Array(192);
const MV_R = new Int8Array(192);
const MV_C = new Int8Array(192);
const MV_L = new Int8Array(192);

function playoutRisk(board: ArrayLike<number>, reserved: readonly number[], shapeIds: readonly string[], playouts: number, fillWeight: number, rng: number): [number, number] {
  const masks = shapeIds.map((id, slot) => maskOf(slot, getShape(id).cells));
  const res = reservedBits(reserved);
  const start = toRowBits(board);
  let s = rng;
  let jams = 0;
  let fillSum = 0;
  for (let k = 0; k < playouts; k++) {
    const greedy = k % 2 === 1;
    let occ = start;
    let left = masks.slice();
    let jammed = false;
    while (left.length) {
      let n = 0;
      let bestLines = -1;
      let nBest = 0;
      let nClear = 0;
      for (let q = 0; q < left.length; q++) {
        const m = left[q];
        for (let r = 0; r <= BOARD_SIZE - m.h; r++) {
          for (let c = 0; c <= BOARD_SIZE - m.w; c++) {
            let fits = true;
            for (let i = 0; i < m.h; i++) if ((occ[r + i] | res[r + i]) & (m.rows[i] << c)) { fits = false; break; }
            if (!fits) continue;
            let lines = 0;
            for (let i = 0; i < m.h; i++) if ((occ[r + i] | (m.rows[i] << c)) === 0xff) lines++;
            for (let cc = c; cc < c + m.w; cc++) {
              const bit = 1 << cc;
              let full = true;
              for (let rr = 0; rr < BOARD_SIZE; rr++) {
                if (!(occ[rr] & bit) && !(rr >= r && rr < r + m.h && ((m.rows[rr - r] << c) & bit))) { full = false; break; }
              }
              if (full) lines++;
            }
            MV_Q[n] = q; MV_R[n] = r; MV_C[n] = c; MV_L[n] = lines;
            n++;
            if (lines > 0) nClear++;
            if (lines > bestLines) { bestLines = lines; nBest = 1; } else if (lines === bestLines) nBest++;
          }
        }
      }
      if (n === 0) { jammed = true; break; }
      let f: number;
      [f, s] = nextFloat(s);
      let want: number; // index among the candidate set, then resolved by a second scan
      let mode: 0 | 1 | 2;
      if (greedy) { want = Math.floor(f * nBest); mode = 0; }
      else if (nClear > 0 && f < 0.6) { want = Math.floor((f / 0.6) * nClear); mode = 1; }
      else { want = Math.floor(((nClear > 0 && f >= 0.6 ? (f - 0.6) / 0.4 : f)) * n); mode = 2; }
      if (want < 0) want = 0;
      let pick = -1;
      for (let i = 0, seen = 0; i < n; i++) {
        const ok = mode === 0 ? MV_L[i] === bestLines : mode === 1 ? MV_L[i] > 0 : true;
        if (!ok) continue;
        if (seen === want) { pick = i; break; }
        seen++;
      }
      if (pick < 0) pick = 0;
      const q = MV_Q[pick];
      occ = stepBits(occ, left[q], MV_R[pick], MV_C[pick]).next;
      left = left.filter((_, j) => j !== q);
    }
    if (jammed) jams++;
    let cnt = 0;
    for (const row of occ) cnt += popcount8(row);
    fillSum += cnt;
  }
  return [jams * 100 + fillWeight * (fillSum / playouts), s];
}

function dealClassic(input: DealInput, s0: number, budget: number, attempts: number): DealResult {
  let s = s0;
  for (let a = 0; a < attempts; a++) {
    let ids: string[];
    [ids, s] = drawShapes(s);
    const sol = findSequence(input.board, input.reserved, ids.map((id) => getShape(id).cells), budget, input.sticky);
    if (sol.ok) {
      let tray: Tray;
      [tray, s] = makeTray(ids, input.turn, s);
      return { tray, witness: sol.witness, rngState: s, source: 'random', jam: false };
    }
  }
  return dealFallback(input, s, budget);
}

function dealFallback(input: DealInput, s0: number, budget: number): DealResult {
  let s = s0;
  const fb = [FALLBACK_SHAPE_ID, FALLBACK_SHAPE_ID, FALLBACK_SHAPE_ID];
  const sol = findSequence(input.board, input.reserved, fb.map((id) => getShape(id).cells), budget, input.sticky);
  let tray: Tray;
  [tray, s] = makeTray(fb, input.turn, s);
  if (sol.ok) return { tray, witness: sol.witness, rngState: s, source: 'fallback', jam: false };
  return { tray, witness: null, rngState: s, source: 'fallback', jam: true };
}

// ---------------------------------------------------------------- two-step setup plans

/** Probability that a tray is built around a two-step Double/Triple setup when the board offers one (not crowded). */
export const SETUP_PLAN_CHANCE = 0.2;

/** A tray recipe that yields a 2+ line placement with its LAST piece, found from two near-complete lines. */
export interface SetupPlan {
  /** shape ids (2 or 3): together they exactly fill the gaps of two near-complete lines */
  ids: string[];
}

/**
 * Find trays that make two near-complete lines (each missing at most 3 cells) clearable together: shapes that
 * lie entirely inside the gaps of both lines and exactly cover them (2 or 3 pieces), where one piece touches a
 * gap in each line, so placing that piece last completes both at once (a Double). A single piece covering all
 * gaps is the ordinary `canMulti` case and is not returned here. Pure and cheap (only the few near lines are
 * inspected). `pick` is a uniform float in [0,1) used to choose among the plans found. Plans that would repeat
 * two or more shapes of `avoid` (the previous tray) are skipped, so an unfinished setup is not dealt twice in a row.
 */
export function findSetupPlan(board: ArrayLike<number>, reserved: readonly number[], pick: number, avoid: readonly string[] = []): SetupPlan | null {
  const plans = collectSetupPlans(board, reserved, avoid);
  return plans.length === 0 ? null : { ids: plans[Math.min(plans.length - 1, Math.floor(pick * plans.length))] };
}

/** All setup plans (up to 12) for the board, minus those repeating 2+ shapes of `avoid`. See findSetupPlan. */
export function collectSetupPlans(board: ArrayLike<number>, reserved: readonly number[], avoid: readonly string[] = []): string[][] {
  const res = new Set(reserved);
  const lines: number[][] = []; // gap cell indices of each near-complete line
  for (let k = 0; k < BOARD_SIZE; k++) {
    for (const horizontal of [true, false]) {
      const gaps: number[] = [];
      let blocked = false;
      for (let j = 0; j < BOARD_SIZE; j++) {
        const i = horizontal ? k * BOARD_SIZE + j : j * BOARD_SIZE + k;
        if (board[i] === 0) { gaps.push(i); if (res.has(i)) blocked = true; }
      }
      if (!blocked && gaps.length >= 1 && gaps.length <= 3) lines.push(gaps);
    }
  }
  if (lines.length < 2) return [];
  const plans: string[][] = [];
  for (let x = 0; x < lines.length && plans.length < 12; x++) {
    for (let y = x + 1; y < lines.length && plans.length < 12; y++) {
      // the piece that finishes both lines must reach a gap in each: they have to be within one piece's span (4 cells)
      if (!lines[x].some((cx) => lines[y].some((cy) => Math.abs(((cx / BOARD_SIZE) | 0) - ((cy / BOARD_SIZE) | 0)) <= 4 && Math.abs((cx % BOARD_SIZE) - (cy % BOARD_SIZE)) <= 4))) continue;
      const g = [...new Set([...lines[x], ...lines[y]])];
      if (g.length < 2 || g.length > 6) continue;
      const bit = new Map(g.map((cell, n) => [cell, 1 << n] as const));
      const inX = lines[x].reduce((m, c) => m | bit.get(c)!, 0);
      const inY = lines[y].reduce((m, c) => m | bit.get(c)!, 0);
      const full = (1 << g.length) - 1;
      // every shape placement lying completely inside the gap set
      const places: Array<{ id: string; mask: number }> = [];
      for (const p of POOL) {
        if (p.size > g.length) continue;
        const seen = new Set<number>();
        for (const cell of g) {
          for (const [dr, dc] of p.cells) {
            const r0 = ((cell / BOARD_SIZE) | 0) - dr;
            const c0 = (cell % BOARD_SIZE) - dc;
            let mask = 0;
            let ok = true;
            for (const [er, ec] of p.cells) {
              const rr = r0 + er;
              const cc = c0 + ec;
              const b = rr >= 0 && rr < BOARD_SIZE && cc >= 0 && cc < BOARD_SIZE ? bit.get(rr * BOARD_SIZE + cc) : undefined;
              if (b === undefined) { ok = false; break; }
              mask |= b;
            }
            if (ok && !seen.has(mask)) { seen.add(mask); places.push({ id: p.shapeId, mask }); }
          }
        }
      }
      // exact covers with 2 or 3 pieces; one piece must touch both lines
      const cover = (got: Array<{ id: string; mask: number }>, covered: number): void => {
        if (plans.length >= 12) return;
        if (covered === full) {
          if (got.length >= 2 && got.some((q) => q.mask & inX && q.mask & inY)) plans.push(got.map((q) => q.id));
          return;
        }
        if (got.length >= 3) return;
        const low = (~covered & full) & -(~covered & full);
        for (const q of places) if (q.mask & low && !(q.mask & covered)) cover([...got, q], covered | q.mask);
      };
      cover([], 0);
    }
  }
  return plans.filter((ids) => ids.filter((id) => avoid.includes(id)).length < 2);
}

/** Probability that a clearing piece is slipped into the tray when a line is open (before pity/crowding). */
export const MERCY_BASE = 0.45;
/** Probability of a multi-line "setup" piece when the board has one to offer (one piece completes 2+ lines) and is not crowded. */
export const SETUP_CHANCE = 0.7;
/** Consecutive no-clear trays after which a clear-capable tray is forced. */
export const PITY_AFTER = 2;

function dealAdaptive(input: DealInput, s0: number, budget: number, attempts: number): DealResult {
  const mem = input.memory;
  const last = mem?.last ?? [];
  const dry = mem?.dry ?? 0;
  let s = s0;
  const a = analyzeBoard(input.board, input.reserved);

  let crowd = a.crowd;
  // hidden good luck: all rolls come from the seeded stream, so replays/resume are identical
  let roll: number;
  [roll, s] = nextFloat(s);
  let roll2: number;
  [roll2, s] = nextFloat(s);
  // help (0..1, after consecutive losses): pity one tray sooner, more mercy, the crowd guarantee from a roomier board
  const help = Math.max(0, Math.min(1, input.help ?? 0));
  const pity = dry >= (help >= 0.5 ? PITY_AFTER - 1 : PITY_AFTER) && a.canClear;
  const mercy = a.canClear && (roll < MERCY_BASE + 0.3 * help + 0.5 * crowd + (a.nearMiss > 0 ? 0.2 : 0));
  // a fight's first tray always offers a clear when the board has one (no dead opening turn)
  const guaranteed = (crowd >= 0.5 - 0.2 * help || input.turn === 1) && a.canClear;
  const wantSetup = a.canMulti && crowd < 0.75 && roll2 < SETUP_CHANCE;
  const need: Need = { clear: pity || mercy || guaranteed, multi: wantSetup };
  // two near-complete lines whose gaps can be filled by 2-3 pieces: offer exactly those pieces (a Double on the last one)
  let planIds: string[] | null = null;
  if (crowd < 0.5 && !a.canMulti && !pity) {
    const plans = collectSetupPlans(input.board, input.reserved, last);
    if (plans.length > 0) {
      let roll3: number;
      [roll3, s] = nextFloat(s);
      if (roll3 < SETUP_PLAN_CHANCE) planIds = plans[Math.min(plans.length - 1, Math.floor((roll3 / SETUP_PLAN_CHANCE) * plans.length))];
    }
  }
  let planChosen = false;

  // more candidate trays the more crowded the board; each is vetted by quick imperfect-play playouts
  const want = 2 + Math.round(crowd * 3);
  const playouts = crowd < 0.35 ? 4 : 6;
  // a roomy board is vetted for jams only (so big, interesting shapes still come); a stressed one also prefers
  // trays whose imperfect play leaves the emptiest board
  const fillWeight = clamp01((crowd - 0.25) / 0.25);
  let best: { ids: string[]; witness: Array<[number, number]>; end: number } | null = null;
  let solved = 0;
  for (let att = 0; att < attempts; att++) {
    // later attempts drift toward smaller, safer pieces and drop the setup wish
    const c = clamp01(crowd + 0.12 * att);
    const strict = c >= 0.5 && att < attempts - 3;
    const [picked, ns] = drawAdaptive(a, c, last, att >= 3 ? { clear: need.clear, multi: false } : need, strict, s);
    s = ns;
    let ids = picked.map((i) => POOL[i].shapeId);
    const isPlan = att === 0 && planIds !== null;
    if (isPlan) {
      // a third slot keeps a clearing piece when there is one, so the tray never turns dry just for the setup
      const filler = picked.slice().sort((x, y) => (a.profiles[y].bestLines > 0 ? 1 : 0) - (a.profiles[x].bestLines > 0 ? 1 : 0)).map((i) => POOL[i].shapeId);
      ids = [...planIds!, ...filler].slice(0, 3);
    }
    const sol = findSequence(input.board, input.reserved, ids.map((id) => getShape(id).cells), budget, input.sticky);
    if (!sol.ok) continue;
    let end = 0;
    if (playouts > 0) [end, s] = playoutRisk(input.board, input.reserved, ids, playouts, fillWeight, s);
    // a setup tray that imperfect play cannot jam on is taken as is
    if (isPlan && end < 100) { best = { ids, witness: sol.witness, end }; planChosen = true; break; }
    if (!best || end < best.end) best = { ids, witness: sol.witness, end };
    if (++solved >= want || (crowd < 0.5 && best.end < 100 && solved >= 2)) break;
  }
  if (best) {
    let tray: Tray;
    [tray, s] = makeTray(best.ids, input.turn, s);
    const tags: DealTag[] = [];
    const prof = (id: string) => a.profiles[POOL.findIndex((p) => p.shapeId === id)];
    const clears = best.ids.some((id) => prof(id).bestLines > 0);
    if (clears && pity) tags.push('pity');
    else if (clears && mercy && a.nearMiss > 0) tags.push('mercy');
    if (planChosen || (need.multi && best.ids.some((id) => prof(id).multiAnchors > 0))) tags.push('setup');
    if (crowd >= 0.5) tags.push('forgiving');
    return { tray, witness: best.witness, rngState: s, source: 'random', jam: false, tags, crowd };
  }
  return dealFallback(input, s, budget);
}

/** Deal a validated tray. Pure: returns the next rng state. */
export function dealTray(input: DealInput): DealResult {
  const attempts = input.attempts ?? DEFAULT_DEAL_ATTEMPTS;
  let s = input.rngState;

  if (input.authored && input.authored.length === 3 && input.authored.every(hasShape)) {
    const ids = input.authored;
    const sol = findSequence(input.board, input.reserved, ids.map((id) => getShape(id).cells), input.budget ?? DEFAULT_SOLVER_BUDGET, input.sticky);
    if (sol.ok) {
      let tray: Tray;
      [tray, s] = makeTray(ids, input.turn, s);
      return { tray, witness: sol.witness, rngState: s, source: 'authored', jam: false };
    }
  }

  if (input.mode === 'classic') return dealClassic(input, s, input.budget ?? DEFAULT_SOLVER_BUDGET, attempts);
  if (attempts <= 0) return dealFallback(input, s, input.budget ?? DEFAULT_SOLVER_BUDGET);
  return dealAdaptive(input, s, input.budget ?? ADAPTIVE_BUDGET, input.attempts === undefined ? ADAPTIVE_ATTEMPTS : attempts);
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
