import { describe, expect, it } from 'vitest';
import { applyPlacement, bestPlacements, boardFromCells, previewClears, snapCandidates, validAnchors } from '../src/core/board';
import { POOL, getShape } from '../src/core/pieces';
import { analyzeBoard, dealTray, findSequence, generateStartLayout, type DealMemory } from '../src/core/solver';
import { seedState, nextInt, shuffle } from '../src/core/rng';
import { boardOf, setup } from './combat_helpers';
import { endTurn, place } from '../src/core/combat';
import type { TileColor } from '../src/core/types';

const startBoard = (seed: number) => {
  const l = generateStartLayout(seedState(seed));
  const b = new Array<TileColor>(64).fill(0);
  for (const [i, c] of l.cells) b[i] = c;
  return { board: b, rngState: l.rngState };
};

/** a row of 7 tiles in row 3 with the gap at column 4 (a one-cell near miss) on an otherwise light board */
const NEAR_MISS = boardOf(['........', '........', '........', '####.###', '........', '.#......', '........', '......#.']);
/** crowded board: 48 tiles in a checker-ish spread with one 1-cell near miss in row 0 */
const CROWDED = boardOf(['###.####', '##.#.###', '#.####.#', '####.###', '##.#####', '#####.##', '.#.#####', '####.#.#']);
/** rows 2 and 3 are both full except columns 2..4: a 2x3 block (or a 2x1 bar per column) clears two rows */
const SETUP = boardOf(['........', '........', '##...###', '##...###', '........', '........', '.......#', '#.......']);

function fitsClear(shapeId: string, board: TileColor[]): boolean {
  const cells = getShape(shapeId).cells;
  return validAnchors(board, [], cells).some((a) => applyPlacement(board, [], cells, a, 1).lines > 0);
}

describe('adaptive dealing', () => {
  it('is deterministic for a seed (same input, same tray, same rng state)', () => {
    for (let seed = 1; seed <= 50; seed++) {
      const { board, rngState } = startBoard(seed);
      const memory: DealMemory = { last: ['I3h', 'O4', 'T4u'], dry: 1 };
      const a = dealTray({ board, reserved: [], rngState, turn: 3, memory });
      const b = dealTray({ board, reserved: [], rngState, turn: 3, memory });
      expect(a).toEqual(b);
    }
  });

  it('property: every dealt tray is solvable, also with hazards, memory and crowded boards (witness plays out)', () => {
    let rs = seedState(77);
    let trays = 0;
    for (let game = 0; game < 120; game++) {
      let { board, rngState } = startBoard(900 + game);
      let memory: DealMemory = { last: [], dry: 0 };
      for (let turn = 1; turn <= 25; turn++) {
        let n: number;
        [n, rs] = nextInt(rs, 0, 3);
        const empties = board.map((v, i) => (v === 0 ? i : -1)).filter((i) => i >= 0);
        let order: number[];
        [order, rs] = shuffle(rs, empties);
        const reserved = order.slice(0, n).sort((a, b) => a - b);
        const deal = dealTray({ board, reserved, rngState, turn, memory });
        rngState = deal.rngState;
        trays++;
        expect(deal.jam).toBe(false);
        const pieces = deal.tray.map((p) => p!.cells);
        expect(findSequence(board, reserved, pieces).ok).toBe(true);
        // follow the witness so boards stay reachable but diverse
        let b = board;
        let lines = 0;
        for (const [slot, anchor] of deal.witness!) {
          const r = applyPlacement(b, reserved, pieces[slot], anchor, 1);
          b = r.board;
          lines += r.lines;
        }
        memory = { last: deal.tray.map((p) => p!.shapeId), dry: lines > 0 ? 0 : memory.dry + 1 };
        board = b;
      }
    }
    expect(trays).toBe(3000);
  }, 60_000);

  it('deals fast: mean under 2 ms per tray, even on crowded boards', () => {
    const boards = [startBoard(1).board, NEAR_MISS, CROWDED, SETUP];
    const t0 = performance.now();
    let n = 0;
    for (let i = 0; i < 400; i++) {
      dealTray({ board: boards[i % 4], reserved: [], rngState: seedState(i), turn: 1, memory: { last: ['I2h'], dry: i % 3 } });
      n++;
    }
    expect((performance.now() - t0) / n).toBeLessThan(2);
  });

  it('pity: after two no-clear trays a clear-capable piece is always dealt when a line can be taken', () => {
    for (const board of [NEAR_MISS, SETUP, startBoard(3).board]) {
      expect(analyzeBoard(board).canClear).toBe(true);
      for (let seed = 1; seed <= 150; seed++) {
        const d = dealTray({ board, reserved: [], rngState: seedState(seed), turn: 4, memory: { last: [], dry: 2 } });
        expect(d.tray.some((p) => fitsClear(p!.shapeId, board))).toBe(true);
      }
    }
  });

  it('near-miss mercy: a one-gap line is fillable by the tray far more often than by chance', () => {
    let adaptive = 0;
    let classic = 0;
    const N = 400;
    for (let seed = 1; seed <= N; seed++) {
      const a = dealTray({ board: NEAR_MISS, reserved: [], rngState: seedState(seed), turn: 2, memory: { last: [], dry: 0 } });
      const c = dealTray({ board: NEAR_MISS, reserved: [], rngState: seedState(seed), turn: 2, mode: 'classic' });
      if (a.tray.some((p) => fitsClear(p!.shapeId, NEAR_MISS))) adaptive++;
      if (c.tray.some((p) => fitsClear(p!.shapeId, NEAR_MISS))) classic++;
    }
    expect(adaptive / N).toBeGreaterThan(0.85);
    expect(adaptive).toBeGreaterThan(classic);
  });

  it('crowded boards always get a clear-capable piece and smaller pieces than roomy ones', () => {
    expect(analyzeBoard(CROWDED).crowd).toBeGreaterThan(0.6);
    let crowdedSize = 0;
    let roomySize = 0;
    const N = 200;
    for (let seed = 1; seed <= N; seed++) {
      const d = dealTray({ board: CROWDED, reserved: [], rngState: seedState(seed), turn: 9 });
      expect(d.tray.some((p) => fitsClear(p!.shapeId, CROWDED))).toBe(true);
      crowdedSize += d.tray.reduce((a, p) => a + getShape(p!.shapeId).size, 0);
      const r = dealTray({ board: new Array(64).fill(0), reserved: [], rngState: seedState(seed), turn: 1 });
      roomySize += r.tray.reduce((a, p) => a + getShape(p!.shapeId).size, 0);
    }
    expect(crowdedSize / N).toBeLessThan(roomySize / N);
  });

  it('setup pieces: when two lines share gaps, a multi-line piece is offered about half the time', () => {
    expect(analyzeBoard(SETUP).canMulti).toBe(true);
    let multi = 0;
    const N = 300;
    for (let seed = 1; seed <= N; seed++) {
      const d = dealTray({ board: SETUP, reserved: [], rngState: seedState(seed), turn: 5, memory: { last: [], dry: 0 } });
      const cells = d.tray.map((p) => getShape(p!.shapeId).cells);
      if (cells.some((c) => validAnchors(SETUP, [], c).some((a) => applyPlacement(SETUP, [], c, a, 1).lines >= 2))) multi++;
    }
    expect(multi / N).toBeGreaterThan(0.45);
  });

  it('variety: no near-identical triples, and trays rarely repeat the last tray shapes', () => {
    let triples = 0;
    let repeats = 0;
    let classicRepeats = 0;
    const N = 600;
    for (let seed = 1; seed <= N; seed++) {
      const board = startBoard(seed).board;
      const last = ['I3h', 'L3a', 'T4u'];
      const d = dealTray({ board, reserved: [], rngState: seedState(seed + 9000), turn: 2, memory: { last, dry: 0 } });
      const c = dealTray({ board, reserved: [], rngState: seedState(seed + 9000), turn: 2, mode: 'classic' });
      const ids = d.tray.map((p) => p!.shapeId);
      if (new Set(ids.map((id) => getShape(id).group)).size === 1) triples++;
      if (ids.some((id) => last.includes(id))) repeats++;
      if (c.tray.some((p) => last.includes(p!.shapeId))) classicRepeats++;
    }
    expect(triples / N).toBeLessThan(0.03);
    expect(repeats).toBeLessThan(classicRepeats);
  });

  it('classic mode still deals solvable trays (kept for A/B sims)', () => {
    for (let seed = 1; seed <= 100; seed++) {
      const { board, rngState } = startBoard(seed);
      const d = dealTray({ board, reserved: [], rngState, turn: 1, mode: 'classic' });
      expect(findSequence(board, [], d.tray.map((p) => p!.cells)).ok).toBe(true);
    }
  });

  it('greedy play jams far less than with the classic dealer', () => {
    const jamRate = (mode: 'classic' | 'adaptive') => {
      let jams = 0;
      let trays = 0;
      for (let g = 0; g < 40; g++) {
        let { board, rngState } = startBoard(4000 + g);
        let memory: DealMemory = { last: [], dry: 0 };
        for (let t = 0; t < 30; t++) {
          const d = dealTray({ board, reserved: [], rngState, turn: t + 1, mode, memory });
          rngState = d.rngState;
          trays++;
          let left = [0, 1, 2];
          let lines = 0;
          let stuck = false;
          while (left.length) {
            let best: { slot: number; board: TileColor[]; lines: number } | null = null;
            let bs = -Infinity;
            for (const slot of left) {
              for (const a of validAnchors(board, [], d.tray[slot]!.cells)) {
                const r = applyPlacement(board, [], d.tray[slot]!.cells, a, 1);
                const sc = r.lines * 100 - r.board.filter(Boolean).length;
                if (sc > bs) { bs = sc; best = { slot, board: r.board, lines: r.lines }; }
              }
            }
            if (!best) { stuck = true; break; }
            board = best.board;
            lines += best.lines;
            left = left.filter((s) => s !== best!.slot);
          }
          memory = { last: d.tray.map((p) => p!.shapeId), dry: lines > 0 ? 0 : memory.dry + 1 };
          if (stuck) { jams++; break; }
        }
      }
      return jams / trays;
    };
    const classic = jamRate('classic');
    const adaptive = jamRate('adaptive');
    expect(adaptive).toBeLessThan(classic * 0.5);
  }, 60_000);
});

describe('dealer memory in combat', () => {
  it('survives a JSON save/resume and replays identically', () => {
    const { state, ctx } = setup({ seed: 123 });
    const resumedAt = (s: typeof state) => JSON.parse(JSON.stringify(s)) as typeof state;
    // play a few trays with the first legal move each time, resuming one copy through JSON mid-way
    let a = state;
    let b = state;
    for (let step = 0; step < 6 && a.phase === 'placement'; step++) {
      const slot = a.tray.findIndex((p) => p !== null);
      const anchor = validAnchors(a.board, a.reserved, a.tray[slot]!.cells)[0];
      a = place(a, ctx, slot, anchor).state;
      b = place(resumedAt(b), ctx, slot, anchor).state;
      expect(b).toEqual(a);
    }
    expect((a as unknown as { dealMemory?: DealMemory }).dealMemory?.last).toHaveLength(3);
    void endTurn;
  });
});

describe('UI helpers', () => {
  it('previewClears reports the rows and columns a placement would clear', () => {
    const cells = getShape('M1').cells;
    const p = previewClears(NEAR_MISS, [], cells, 3 * 8 + 4);
    expect(p.valid).toBe(true);
    expect(p.rows).toEqual([3]);
    expect(p.cols).toEqual([]);
    expect(previewClears(NEAR_MISS, [], cells, 3 * 8).valid).toBe(false);
  });

  it('bestPlacements ranks the clearing anchor first and returns [] for a spent slot', () => {
    const board = boardFromCells([]);
    const state = { board: NEAR_MISS, reserved: [], tray: [{ cells: getShape('M1').cells }, null, { cells: getShape('I2h').cells }] };
    const ranked = bestPlacements(state, 0);
    expect(ranked[0].anchor).toBe(3 * 8 + 4);
    expect(ranked[0].lines).toBe(1);
    expect(ranked[0].rows).toEqual([3]);
    for (let i = 1; i < ranked.length; i++) expect(ranked[i - 1].units).toBeGreaterThanOrEqual(ranked[i].units);
    expect(bestPlacements(state, 1)).toEqual([]);
    expect(bestPlacements(state, 0, 3)).toHaveLength(3);
    expect(board.length).toBe(64);
    const dom = bestPlacements(state, 2);
    expect(dom.every((r) => r.lines === 0)).toBe(true); // a domino cannot fill the single gap
  });

  it('snapCandidates returns legal anchors near the point, nearest first, and ignores occupied ones', () => {
    const cells = getShape('M1').cells;
    const near = snapCandidates(NEAR_MISS, [], cells, { row: 3.2, col: 3.6 }, 1.5);
    expect(near.length).toBeGreaterThan(0);
    expect(near[0].anchor).toBe(3 * 8 + 4);
    for (let i = 1; i < near.length; i++) expect(near[i].dist).toBeGreaterThanOrEqual(near[i - 1].dist);
    expect(near.every((c) => c.dist <= 1.5)).toBe(true);
    expect(near.some((c) => c.anchor === 3 * 8 + 3)).toBe(false); // occupied
    expect(snapCandidates(NEAR_MISS, [], cells, 3 * 8 + 4, 0)).toEqual([{ anchor: 28, dist: 0, lines: 1 }]);
    expect(snapCandidates(NEAR_MISS, [], cells, { row: NaN, col: 1 }, 2)).toEqual([]);
    // pieces never snap partly off the board
    const big = getShape('O9').cells;
    expect(snapCandidates(new Array(64).fill(0), [], big, { row: 7, col: 7 }, 3).every((c) => c.anchor % 8 <= 5 && Math.floor(c.anchor / 8) <= 5)).toBe(true);
  });

  it('the pool has size and group metadata', () => {
    for (const p of POOL) {
      expect(p.size).toBe(p.cells.length);
      expect(p.colMasks).toHaveLength(p.width);
    }
  });
});
