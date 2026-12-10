/**
 * IRONVALE — block-dealing simulation (board only; synthetic bots, NOT a player study).
 *
 * Run: npx tsx scripts/sim_deal.ts [games=300] [trays=40] [--md]
 *
 * Plays the same seeded games with the CLASSIC dealer (weighted random + solver) and the ADAPTIVE dealer
 * (board-aware weights, near-miss mercy, setup pieces, pity) and reports, per bot:
 *   jam%/tray   share of trays where the bot ended up with a piece that fits nowhere (a jam)
 *   jam<=N      share of games that jammed before tray N
 *   lines/tray  average lines cleared per tray
 *   multi%      share of trays containing a 2+ line placement
 *   alive       average trays survived (cap = trays)
 * and dealer-only stats: variety, repeat-of-last-tray, triple-look-alike, clear-capable trays, deal time.
 *
 * Bots: casual (sloppy: mostly random legal placements), greedy (best immediate lines, no lookahead),
 * planned (searches every placement order with a beam of anchors, values clears and tidy boards).
 * Every tray is checked for the solver guarantee (a full legal order exists) and the sim asserts it.
 */
import { applyPlacement, canPlace, validAnchors } from '../src/core/board';
import { findSequence, dealTray, generateStartLayout, type DealMemory } from '../src/core/solver';
import { POOL, getShape } from '../src/core/pieces';
import { createPrng, type Prng } from '../src/core/prng';
import { seedState } from '../src/core/rng';
import type { TileColor } from '../src/core/types';

type Cells = ReadonlyArray<readonly [number, number]>;
export type Bot = 'casual' | 'greedy' | 'planned';
export type Mode = 'classic' | 'adaptive';

function holes(b: ArrayLike<number>): number {
  let n = 0;
  for (let i = 0; i < 64; i++) {
    if (b[i] !== 0) continue;
    const r = (i / 8) | 0, c = i % 8;
    const blocked = (rr: number, cc: number) => rr < 0 || rr > 7 || cc < 0 || cc > 7 || b[rr * 8 + cc] !== 0;
    if (blocked(r - 1, c) && blocked(r + 1, c) && blocked(r, c - 1) && blocked(r, c + 1)) n++;
  }
  return n;
}
function fillOf(b: ArrayLike<number>): number {
  let n = 0;
  for (let i = 0; i < 64; i++) if (b[i] !== 0) n++;
  return n;
}
function nearLines(b: ArrayLike<number>): number {
  let n = 0;
  for (let r = 0; r < 8; r++) { let f = 0; for (let c = 0; c < 8; c++) if (b[r * 8 + c]) f++; if (f >= 6 && f < 8) n++; }
  for (let c = 0; c < 8; c++) { let f = 0; for (let r = 0; r < 8; r++) if (b[r * 8 + c]) f++; if (f >= 6 && f < 8) n++; }
  return n;
}
/** board quality for planning: open space, few holes, lines close to done */
function quality(b: ArrayLike<number>): number {
  return -fillOf(b) * 1.0 - holes(b) * 4 + nearLines(b) * 1.5;
}

interface Move { slot: number; anchor: number; lines: number }

function legalMoves(board: TileColor[], pieces: Array<Cells | null>): Move[] {
  const out: Move[] = [];
  pieces.forEach((p, slot) => {
    if (!p) return;
    for (const anchor of validAnchors(board, [], p)) out.push({ slot, anchor, lines: applyPlacement(board, [], p, anchor, 1).lines });
  });
  return out;
}

function pickGreedy(board: TileColor[], pieces: Array<Cells | null>, rng: Prng): Move | null {
  const moves = legalMoves(board, pieces);
  if (!moves.length) return null;
  let best: Move | null = null;
  let bestScore = -Infinity;
  for (const m of moves) {
    const r = applyPlacement(board, [], pieces[m.slot]!, m.anchor, 1);
    const sc = r.lines * 100 + quality(r.board) + rng.next() * 0.5;
    if (sc > bestScore) { bestScore = sc; best = m; }
  }
  return best;
}

function pickCasual(board: TileColor[], pieces: Array<Cells | null>, rng: Prng): Move | null {
  const moves = legalMoves(board, pieces);
  if (!moves.length) return null;
  const clearing = moves.filter((m) => m.lines > 0);
  if (clearing.length && rng.next() < 0.6) return clearing[rng.int(clearing.length)];
  return moves[rng.int(moves.length)];
}

/** Full-tray planner: returns the first move of the best sequence found (beam of top anchors per step). */
function planTray(board: TileColor[], pieces: Array<Cells | null>, beam = 6): Move | null {
  let bestFirst: Move | null = null;
  let bestScore = -Infinity;
  const rec = (b: TileColor[], left: number[], first: Move | null, lines: number): void => {
    if (left.length === 0) {
      const sc = lines * 14 + quality(b);
      if (sc > bestScore) { bestScore = sc; bestFirst = first; }
      return;
    }
    let any = false;
    for (let k = 0; k < left.length; k++) {
      const slot = left[k];
      const cells = pieces[slot]!;
      const opts = validAnchors(b, [], cells).map((a) => {
        const r = applyPlacement(b, [], cells, a, 1);
        return { a, r, sc: r.lines * 14 + quality(r.board) };
      }).sort((x, y) => y.sc - x.sc).slice(0, beam);
      for (const o of opts) {
        any = true;
        rec(o.r.board, left.filter((_, j) => j !== k), first ?? { slot, anchor: o.a, lines: o.r.lines }, lines + o.r.lines);
      }
    }
    if (!any) {
      // stuck mid-tray: heavy penalty, but still report the first move of this branch
      const sc = lines * 14 + quality(b) - 400 * left.length;
      if (sc > bestScore) { bestScore = sc; bestFirst = first; }
    }
  };
  const left = pieces.map((p, i) => (p ? i : -1)).filter((i) => i >= 0);
  rec(board, left, null, 0);
  return bestFirst;
}

export interface Stats {
  games: number; trays: number; jams: number; jamGames: Record<number, number>; lines: number; multiTrays: number; aliveSum: number;
  distinctGroups: number; repeatLast: number; tripleLook: number; clearCapable: number; setupTrays: number; pityFired: number;
  dealMs: number[]; shapeUse: Map<string, number>; startOfNoClear: number; noClear2: number;
}
const blank = (): Stats => ({ games: 0, trays: 0, jams: 0, jamGames: {}, lines: 0, multiTrays: 0, aliveSum: 0, distinctGroups: 0, repeatLast: 0, tripleLook: 0, clearCapable: 0, setupTrays: 0, pityFired: 0, dealMs: [], shapeUse: new Map(), startOfNoClear: 0, noClear2: 0 });

export function playGames(mode: Mode, bot: Bot, games: number, maxTrays: number, seed0 = 5000): Stats {
  const st = blank();
  for (let g = 0; g < games; g++) {
    const seed = seed0 + g;
    let rng = seedState(seed);
    const layout = generateStartLayout(rng);
    rng = layout.rngState;
    let board = new Array<TileColor>(64).fill(0);
    for (const [i, c] of layout.cells) board[i] = c;
    const prng = createPrng(seed * 7919);
    let memory: DealMemory = { last: [], dry: 0 };
    let jammed = false;
    let t = 0;
    for (; t < maxTrays; t++) {
      const t0 = performance.now();
      const deal = dealTray({ board, reserved: [], rngState: rng, turn: t + 1, mode, memory });
      st.dealMs.push(performance.now() - t0);
      rng = deal.rngState;
      if (deal.jam) { st.jams++; jammed = true; t++; break; }
      const ids = deal.tray.map((p) => p!.shapeId);
      const pieces: Array<Cells | null> = deal.tray.map((p) => p!.cells);
      // solver guarantee must hold for every dealt tray
      if (!findSequence(board, [], pieces).ok) throw new Error(`unsolvable tray dealt (${mode}, game ${g}, tray ${t})`);
      // dealer stats
      st.trays++;
      const groups = new Set(ids.map((id) => getShape(id).group));
      st.distinctGroups += groups.size;
      if (groups.size === 1) st.tripleLook++;
      if (ids.some((id) => memory.last.includes(id))) st.repeatLast++;
      for (const id of ids) st.shapeUse.set(id, (st.shapeUse.get(id) ?? 0) + 1);
      if (ids.some((id) => legalMoves(board, [getShape(id).cells]).some((m) => m.lines > 0))) st.clearCapable++;
      if (deal.tags?.includes('setup')) st.setupTrays++;
      if (deal.tags?.includes('pity')) st.pityFired++;
      if (memory.dry >= 2) st.noClear2++;
      // play the tray
      let trayLines = 0;
      let multi = false;
      let left = [0, 1, 2];
      let stuck = false;
      while (left.length) {
        const view: Array<Cells | null> = pieces.map((p, i) => (left.includes(i) ? p : null));
        const mv = bot === 'greedy' ? pickGreedy(board, view, prng) : bot === 'casual' ? pickCasual(board, view, prng) : planTray(board, view);
        if (!mv || !canPlace(board, [], pieces[mv.slot]!, mv.anchor)) { stuck = true; break; }
        const r = applyPlacement(board, [], pieces[mv.slot]!, mv.anchor, deal.tray[mv.slot]!.color);
        board = r.board;
        trayLines += r.lines;
        if (r.lines >= 2) multi = true;
        left = left.filter((s) => s !== mv.slot);
      }
      st.lines += trayLines;
      if (multi) st.multiTrays++;
      memory = { last: ids, dry: trayLines > 0 ? 0 : memory.dry + 1 };
      if (stuck) { st.jams++; jammed = true; t++; break; }
    }
    st.games++;
    st.aliveSum += t;
    if (jammed) for (const n of [10, 20, 30, 40]) if (t <= n) st.jamGames[n] = (st.jamGames[n] ?? 0) + 1;
  }
  return st;
}

const pct = (a: number, b: number) => (b ? ((100 * a) / b).toFixed(1) : '0.0') + '%';
const q = (xs: number[], p: number) => { const s = xs.slice().sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))] ?? 0; };

export function report(games: number, maxTrays: number): string {
  const rows: string[] = [];
  const only = (process.env.BOTS ?? 'casual,greedy,planned').split(',') as Bot[];
  const bots: Bot[] = only;
  const modes: Mode[] = ['classic', 'adaptive'];
  const res: Record<string, Stats> = {};
  for (const bot of bots) for (const mode of modes) res[`${bot}/${mode}`] = playGames(mode, bot, bot === 'planned' ? Math.ceil(games / 3) : games, maxTrays);
  rows.push(`| Bot | Dealer | Games jammed by tray 10 | by tray 20 | by tray ${maxTrays} | Jam per tray | Avg trays survived | Lines per tray | Trays with a 2+ line placement |`);
  rows.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const bot of bots) {
    for (const mode of modes) {
      const s = res[`${bot}/${mode}`];
      const jg = Object.entries(s.jamGames).length ? (s.jamGames[40] ?? 0) : 0;
      rows.push(`| ${bot} | ${mode} | ${pct(s.jamGames[10] ?? 0, s.games)} | ${pct(s.jamGames[20] ?? 0, s.games)} | ${pct(jg, s.games)} | ${pct(s.jams, s.trays)} | ${(s.aliveSum / s.games).toFixed(1)} | ${(s.lines / Math.max(1, s.trays)).toFixed(2)} | ${pct(s.multiTrays, s.trays)} |`);
    }
  }
  rows.push('');
  rows.push('| Dealer (greedy/first-bot games) | Distinct look-alike groups per tray | Tray repeats a shape from the last tray | Three look-alikes | Trays with a clearing piece | Setup trays | Pity fired | Deal ms (mean / p99) |');
  rows.push('| --- | --- | --- | --- | --- | --- | --- | --- |');
  const rep = bots.includes('greedy') ? 'greedy' : bots[0];
  for (const mode of modes) {
    const s = res[`${rep}/${mode}`];
    const mean = s.dealMs.reduce((a, b) => a + b, 0) / s.dealMs.length;
    rows.push(`| ${mode} | ${(s.distinctGroups / s.trays).toFixed(2)} | ${pct(s.repeatLast, s.trays)} | ${pct(s.tripleLook, s.trays)} | ${pct(s.clearCapable, s.trays)} | ${pct(s.setupTrays, s.trays)} | ${pct(s.pityFired, s.trays)} | ${mean.toFixed(2)} / ${q(s.dealMs, 0.99).toFixed(2)} |`);
  }
  return rows.join('\n');
}

if (process.argv[1] && process.argv[1].endsWith('sim_deal.ts')) {
  const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  const games = Number(args[0] ?? 300);
  const trays = Number(args[1] ?? 40);
  void POOL;
  console.log(report(games, trays));
}
