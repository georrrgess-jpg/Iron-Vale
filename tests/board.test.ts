import { describe, expect, it } from 'vitest';
import * as boardMod from '../src/core/board';
import { applyPlacement, area2x2, canPlace, emptyCount, isBoardEmpty, fullCols, fullRows, lineUnits, placementCells, previewClears, validAnchors } from '../src/core/board';
import * as piecesMod from '../src/core/pieces';
import { POOL, getShape, SHAPE_IDS } from '../src/core/pieces';
import * as solverMod from '../src/core/solver';
import { dealTray, findSequence, generateStartLayout } from '../src/core/solver';
import * as rngMod from '../src/core/rng';
import { nextFloat, nextInt, pick, seedState, shuffle } from '../src/core/rng';
import type { TileColor } from '../src/core/types';
import { boardOf, idx } from './combat_helpers';

describe('rng', () => {
  it('is deterministic and serialisable as a number', () => {
    const a = seedState(42);
    const [x1, s1] = nextFloat(a);
    const [x2] = nextFloat(a);
    expect(x1).toBe(x2);
    expect(typeof s1).toBe('number');
    expect(JSON.parse(JSON.stringify({ s1 })).s1).toBe(s1);
    expect(seedState(1)).not.toBe(seedState(2));
  });
  it('int ranges are inclusive and uniform-ish; shuffle is a permutation', () => {
    let s = seedState(3);
    const counts = [0, 0, 0, 0];
    for (let i = 0; i < 4000; i++) {
      let v: number;
      [v, s] = nextInt(s, 0, 3);
      counts[v]++;
    }
    for (const c of counts) expect(c).toBeGreaterThan(850);
    const [sh] = shuffle(s, [1, 2, 3, 4, 5, 6]);
    expect(sh.slice().sort()).toEqual([1, 2, 3, 4, 5, 6]);
    expect(() => pick(s, [])).toThrow();
  });
});

describe('piece pool', () => {
  it('has unique ids, normalised cells, positive weights', () => {
    expect(new Set(SHAPE_IDS).size).toBe(POOL.length);
    for (const p of POOL) {
      expect(p.weight).toBeGreaterThan(0);
      expect(Math.min(...p.cells.map((c) => c[0]))).toBe(0);
      expect(Math.min(...p.cells.map((c) => c[1]))).toBe(0);
      expect(new Set(p.cells.map((c) => `${c[0]},${c[1]}`)).size).toBe(p.cells.length);
    }
  });
  it('contains the required families and orientations as separate ids', () => {
    for (const id of ['M1', 'I2h', 'I2v', 'I3h', 'I3v', 'I4h', 'I4v', 'I5h', 'I5v', 'L3a', 'L3b', 'L3c', 'L3d', 'O4', 'O9', 'L4a', 'L4b', 'L4c', 'L4d', 'J4a', 'J4b', 'J4c', 'J4d', 'T4u', 'T4d', 'T4l', 'T4r', 'S4h', 'S4v', 'Z4h', 'Z4v', 'L5a', 'L5b', 'L5c', 'L5d']) {
      expect(() => getShape(id)).not.toThrow();
    }
    expect(() => getShape('nope')).toThrow();
  });
  it('makes smaller pieces at least as common as big ones', () => {
    const avg = (n: number) => {
      const ps = POOL.filter((p) => p.cells.length === n);
      return ps.reduce((a, p) => a + p.weight, 0) / ps.length;
    };
    expect(avg(2)).toBeGreaterThan(avg(4));
    expect(avg(3)).toBeGreaterThan(avg(5));
    expect(avg(4)).toBeGreaterThan(avg(9));
  });
  it('exposes no rotation / mirroring API anywhere in the core', () => {
    for (const mod of [piecesMod, boardMod, solverMod, rngMod]) {
      for (const k of Object.keys(mod)) expect(k).not.toMatch(/rotat|mirror|flip|turnPiece/i);
    }
  });
});

describe('board rules', () => {
  it('canPlace respects bounds, occupancy and reserved cells (no wrapping)', () => {
    const b = boardOf(['#.......']);
    const i2h = getShape('I2h').cells;
    expect(canPlace(b, [], i2h, idx(0, 0))).toBe(false);
    expect(canPlace(b, [], i2h, idx(0, 1))).toBe(true);
    expect(canPlace(b, [], i2h, idx(0, 7))).toBe(false); // would wrap
    expect(placementCells(i2h, idx(0, 7))).toBeNull();
    expect(canPlace(b, [idx(0, 2)], i2h, idx(0, 1))).toBe(false);
    expect(canPlace(b, [], i2h, 64)).toBe(false);
    expect(canPlace(b, [], i2h, -1)).toBe(false);
  });

  it('line units are superlinear: 1 / 3 / 5 / 8 for 1-4 lines', () => {
    expect([0, 1, 2, 3, 4, 5].map(lineUnits)).toEqual([0, 1, 3, 5, 8, 11]);
  });

  it('acceptance #2: a crossing counts as two lines, three units, shared tile removed once', () => {
    const b = boardOf(['.#######', '#', '#', '#', '#', '#', '#', '#']);
    const r = applyPlacement(b, [], getShape('M1').cells, 0, 3);
    expect(r.rows).toEqual([0]);
    expect(r.cols).toEqual([0]);
    expect(r.lines).toBe(2);
    expect(r.units).toBe(3);
    expect(r.clearedCells.length).toBe(15);
    expect(r.clearedCells.filter((c) => c === 0).length).toBe(1);
    expect(emptyCount(r.board)).toBe(64);
  });

  it('three lines from one placement = 5 units', () => {
    // rows 0 and 1 need cols 0, col 0 needs rows 0..1
    const b = boardOf(['.#######', '.#######', '#', '#', '#', '#', '#', '#']);
    const r = applyPlacement(b, [], getShape('I2v').cells, 0, 1);
    expect(r.rows).toEqual([0, 1]);
    expect(r.cols).toEqual([0]);
    expect(r.units).toBe(5);
  });

  it('applyPlacement throws on illegal and keeps input immutable', () => {
    const b = boardOf(['#']);
    expect(() => applyPlacement(b, [], getShape('M1').cells, 0, 1)).toThrow();
    const copy = b.slice();
    applyPlacement(b, [], getShape('M1').cells, 5, 1);
    expect(b).toEqual(copy);
  });

  it('placed cells equal the offered cells exactly (orientation preserved)', () => {
    for (const p of POOL) {
      const r = applyPlacement(new Array(64).fill(0) as TileColor[], [], p.cells, idx(2, 2), 1);
      expect(r.placed).toEqual(p.cells.map(([dr, dc]) => idx(2 + dr, 2 + dc)));
    }
  });

  it('previewClears, validAnchors, full lines, 2x2 areas', () => {
    const b = boardOf(['#######.']);
    const p = previewClears(b, [], getShape('M1').cells, 7);
    expect(p.valid).toBe(true);
    expect(p.rows).toEqual([0]);
    expect(p.units).toBe(1);
    expect(previewClears(b, [], getShape('M1').cells, 0).valid).toBe(false);
    expect(validAnchors(b, [], getShape('I5h').cells).length).toBe(7 * 4); // rows 1..7, 4 anchors each
    expect(fullRows(b)).toEqual([]);
    expect(fullCols(boardOf(['#', '#', '#', '#', '#', '#', '#', '#']))).toEqual([0]);
    expect(area2x2(idx(6, 6))).toEqual([54, 55, 62, 63]);
    expect(area2x2(idx(7, 0))).toBeNull();
    expect(area2x2(idx(0, 7))).toBeNull();
  });
});

function playsOut(board: ArrayLike<number>, reserved: number[], pieces: Array<ReadonlyArray<readonly [number, number]>>, witness: Array<[number, number]>): boolean {
  let b = Array.from(board) as TileColor[];
  const used = new Set<number>();
  for (const [slot, anchor] of witness) {
    if (used.has(slot)) return false;
    used.add(slot);
    if (!canPlace(b, reserved, pieces[slot], anchor)) return false;
    b = applyPlacement(b, reserved, pieces[slot], anchor, 1).board;
  }
  return used.size === pieces.length;
}

describe('solver', () => {
  it('finds an order that needs a mid-sequence clear', () => {
    // col 0 empty, row 7 empty, rest full: O9 only fits after I5v clears rows 0..4
    const rows = ['.#######', '.#######', '.#######', '.#######', '.#######', '.#######', '.#######', '........'];
    const b = boardOf(rows);
    const pieces = ['O9', 'I5v', 'M1'].map((id) => getShape(id).cells);
    const r = findSequence(b, [], pieces);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.witness[0][0]).toBe(1);
    expect(playsOut(b, [], pieces, r.witness)).toBe(true);
  });

  it('respects reserved cells and reports unsolvable / budget', () => {
    const b = boardOf(['.#.#.#..', '..#.#.#.', '.#.#.#..', '..#.#.#.', '.#.#.#..', '..#.#.#.', '.#.#.#..', '..#.#.#.']);
    const r = findSequence(b, [], [getShape('I5h').cells, null, null]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe('unsolvable');
    const empty = new Array(64).fill(0);
    const reservedAll = Array.from({ length: 64 }, (_, i) => i);
    const r2 = findSequence(empty, reservedAll, [getShape('M1').cells]);
    expect(r2.ok).toBe(false);
    const r3 = findSequence(b, [], ['I5h', 'I5h', 'O9'].map((id) => getShape(id).cells), 10);
    expect(r3.ok).toBe(false);
    if (!r3.ok) expect(r3.reason).toBe('budget');
    const reservedRow = [0, 1, 2, 3, 4, 5, 6, 7];
    const r4 = findSequence(empty, reservedRow, [getShape('I5v').cells]);
    expect(r4.ok && r4.witness[0][1] >= 8).toBe(true);
  });

  it('dealTray: authored trays used when solvable; fallback single-cell tray; jam when nothing legal', () => {
    const empty = new Array(64).fill(0);
    const a = dealTray({ board: empty, reserved: [], rngState: 1, turn: 1, authored: ['I3h', 'O4', 'L3a'] });
    expect(a.source).toBe('authored');
    expect(a.tray.map((p) => p!.shapeId)).toEqual(['I3h', 'O4', 'L3a']);
    expect(a.tray.map((p) => p!.id)).toEqual(['t1-0', 't1-1', 't1-2']);

    const tight = boardOf(['.#######', '.#######', '.#######', '.#######', '.#######', '.#######', '.#######', '#.......']);
    const bad = dealTray({ board: tight, reserved: [], rngState: 5, turn: 2, authored: ['O9', 'O9', 'O9'] });
    expect(bad.source).not.toBe('authored');

    const fb = dealTray({ board: empty, reserved: [], rngState: 1, turn: 3, attempts: 0 });
    expect(fb.source).toBe('fallback');
    expect(fb.jam).toBe(false);
    expect(fb.tray.every((p) => p!.shapeId === 'M1')).toBe(true);

    const jam = dealTray({ board: empty, reserved: Array.from({ length: 64 }, (_, i) => i), rngState: 1, turn: 3 });
    expect(jam.jam).toBe(true);
    expect(jam.witness).toBeNull();
  });

  it('generates deterministic sparse start layouts: 12–18 cells, no full line', () => {
    for (let seed = 1; seed <= 500; seed++) {
      const s = seedState(seed);
      const l = generateStartLayout(s);
      expect(l).toEqual(generateStartLayout(s));
      expect(l.cells.length).toBeGreaterThanOrEqual(12);
      expect(l.cells.length).toBeLessThanOrEqual(18);
      const b = new Array(64).fill(0);
      for (const [i, c] of l.cells) b[i] = c;
      expect(fullRows(b)).toEqual([]);
      expect(fullCols(b)).toEqual([]);
      // the setup line can be completed by a horizontal or vertical domino
      const near = getShape('I2h').cells;
      const nearV = getShape('I2v').cells;
      const completes = [...validAnchors(b, [], near).map((a) => previewClears(b, [], near, a)), ...validAnchors(b, [], nearV).map((a) => previewClears(b, [], nearV, a))].some((p) => p.units > 0);
      expect(completes).toBe(true);
    }
  });

  it('property: every dealt tray on thousands of reachable boards has a witness that plays out', () => {
    let trays = 0;
    let rs = seedState(2026);
    for (let game = 0; trays < 3000 && game < 1000; game++) {
      let state = seedState(1000 + game);
      const layout = generateStartLayout(state);
      state = layout.rngState;
      let board = new Array(64).fill(0) as TileColor[];
      for (const [i, c] of layout.cells) board[i] = c;
      for (let turn = 1; turn <= 40; turn++) {
        // random hazard: 0–2 reserved empty cells
        let nRes: number;
        [nRes, rs] = nextInt(rs, 0, 2);
        const empties = board.map((v, i) => (v === 0 ? i : -1)).filter((i) => i >= 0);
        let order: number[];
        [order, rs] = shuffle(rs, empties);
        const reserved = order.slice(0, nRes);
        const deal = dealTray({ board, reserved, rngState: state, turn });
        state = deal.rngState;
        trays++;
        expect(deal.jam).toBe(false);
        const pieces = deal.tray.map((p) => p!.cells);
        expect(deal.witness).not.toBeNull();
        expect(playsOut(board, reserved, pieces, deal.witness!)).toBe(true);
        // continue the game with random (not witness) play to reach diverse boards
        let b = board;
        const left = [0, 1, 2];
        let stuck = false;
        while (left.length) {
          const options: Array<[number, number]> = [];
          for (const s of left) for (const a of validAnchors(b, reserved, pieces[s])) options.push([s, a]);
          if (!options.length) {
            stuck = true;
            break;
          }
          let choice: [number, number];
          [choice, rs] = pick(rs, options);
          b = applyPlacement(b, reserved, pieces[choice[0]], choice[1], 1).board;
          left.splice(left.indexOf(choice[0]), 1);
        }
        if (stuck) break;
        board = b;
      }
    }
    expect(trays).toBeGreaterThanOrEqual(3000);
  }, 120_000);
});

describe('isBoardEmpty (perfect clear detection)', () => {
  it('is true only when all 64 cells are empty', () => {
    expect(isBoardEmpty(new Array(64).fill(0))).toBe(true);
    const b = new Array(64).fill(0); b[63] = 2;
    expect(isBoardEmpty(b)).toBe(false);
    expect(isBoardEmpty(new Array(64).fill(1))).toBe(false);
  });
  it('is true after a placement that clears the last tiles', () => {
    const b = new Array(64).fill(0); for (let c = 0; c < 7; c++) b[c] = 1;
    const r = applyPlacement(b, [], [[0, 0]], 7, 3);
    expect(isBoardEmpty(r.board)).toBe(true);
  });
});
