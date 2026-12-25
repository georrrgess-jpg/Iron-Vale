/**
 * Board + tray renderer (DOM). One shared tile material (`.tile.cN`) for the tray, the drag ghost and placed tiles:
 * the rendered element blocks (board_art.ts / board_art.css), with the CSS crystal of combat_frost.css as the fallback.
 * The clear itself plays on one canvas (board_fx.ts); the pooled DOM version below covers reduced motion and the
 * fallback. Each colour is an element with its own sigil, so shape carries the meaning as well as hue. Overlays: projected clears with their exact gain, ghost placement,
 * thorns, reserved cells. Ghost and clear-effect elements are pooled (no allocation while dragging).
 *
 * Coordinates: all layout is in the board's local CSS px. Pointer (client) coordinates are mapped
 * through the board's on-screen rect and its CSS scale, so a transformed or zoomed phone housing
 * still lands the ghost on the intended cells.
 */
import { h } from './dom';
import type { CombatState, Piece } from '../core/types';
import { ensureBoardArt } from './board_art';
import { BoardFx, type FxPoint } from './board_fx';

export const GLYPH = ['', '◆', '●', '▲', '■'];

export interface GhostGain {
  strike: number;
  guard: number;
  lines: number;
  /** damage this placement adds to the Attack bank (core preview), when known */
  dmg?: number;
  /** perk preview labels for this placement ('Armor break ×2 (+9 break)'), shown as the badge's second line */
  perks?: string[];
}

/** `lowFx`: the device is struggling, so the glow waves are skipped and `maxShards` caps the shards (the tiles still pop and clear). */
export interface ClearFxOpts { cols?: number[]; lines?: number; tint?: string; reduced?: boolean; maxShards?: number; lowFx?: boolean }

/** One whole placement's clears, for the canvas version. Counter centres are in the px of the layer passed to `attachFx`. */
export interface BurstClearOpts {
  rows: number[]; cols: number[]; lines: number; streak: number;
  /** cells of the piece that completed the lines: the light starts there */
  placed?: number[];
  attack?: FxPoint | null; guard?: FxPoint | null;
  boardClear?: boolean; lowFx?: boolean;
  onArrive?: (kind: 'attack' | 'guard', first: boolean) => void;
}

/**
 * Empty cells of lines that are one or two blocks short of complete (an opportunity cue). Pure; capped at 10 cells,
 * the line missing the fewest blocks first.
 */
export function nearComplete(board: ArrayLike<number>, reserved: readonly number[] = []): Set<number> {
  const cand = new Map<number, number>();
  const line = (idxs: number[]) => {
    let empty = 0;
    for (const i of idxs) if (!board[i] || reserved.includes(i)) empty++;
    if (empty < 1 || empty > 2) return;
    for (const i of idxs) if (!board[i] && !reserved.includes(i)) cand.set(i, Math.min(cand.get(i) ?? 9, empty));
  };
  for (let a = 0; a < 8; a++) {
    line(Array.from({ length: 8 }, (_, k) => a * 8 + k));
    line(Array.from({ length: 8 }, (_, k) => k * 8 + a));
  }
  return new Set([...cand.entries()].sort((p, q) => p[1] - q[1] || p[0] - q[0]).slice(0, 10).map(([i]) => i));
}

export class BoardView {
  el: HTMLDivElement;
  cells: HTMLDivElement[] = [];
  private ghostLayer: HTMLDivElement;
  private lineLayer: HTMLDivElement;
  private fxLayer: HTMLDivElement;
  private ghostPool: HTMLDivElement[] = [];
  private linePool: HTMLDivElement[] = [];
  private fxPool: HTMLDivElement[] = [];
  private badge: HTMLDivElement;
  private wavePool: HTMLDivElement[] = [];
  private shardPool: HTMLDivElement[] = [];
  /** Badge size per text key: measured once, so showing the ghost never forces a layout for a seen label. */
  private badgeSize = new Map<string, { w: number; h: number }>();
  /** Cached on-screen rect + scale, measured once per drag / layout (pointermove never reads layout). */
  private rc: { left: number; top: number; k: number; cl: number; ct: number; hx: number; hy: number; hw: number } | null = null;
  private fxHost: HTMLElement | null = null;
  private fx: BoardFx | null = null;
  private lit: HTMLDivElement | null = null;
  /** The board's border widths (local px), cached by measure() so effects never read clientLeft mid-write. */
  get borderLeft(): number { if (!this.rc) this.measure(); return this.rc!.cl; }
  get borderTop(): number { if (!this.rc) this.measure(); return this.rc!.ct; }
  private nudgeAnim: Animation | null = null;
  private puffPool: HTMLDivElement[] = [];
  private ringPool: HTMLDivElement[] = [];
  private vig: HTMLDivElement | null = null;
  /** the landing frame drawn around a piece as it sets down (one pooled element) */
  private land: HTMLDivElement | null = null;
  private vigAnim: Animation | null = null;
  private glinted: HTMLDivElement[] = [];
  private idleTimer = 0;
  private lowFxNow = false;
  /** small crosses on the cells that block an invalid footprint (shape cue, not colour alone) */
  private crossPool: HTMLDivElement[] = [];
  private willClear: number[] = [];
  private ghostKey = '';
  cell = 40;
  gap = 3;
  pad = 6;
  size = 0;

  constructor() {
    this.el = h('div', { class: 'board', role: 'grid', 'aria-label': 'Puzzle board, 8 by 8' });
    for (let i = 0; i < 64; i++) {
      const c = h('div', { class: 'cell', role: 'gridcell' });
      this.cells.push(c);
      this.el.appendChild(c);
    }
    this.lineLayer = h('div', { class: 'board-lines' });
    this.ghostLayer = h('div', { class: 'board-ghost' });
    this.fxLayer = h('div', { class: 'board-fx' });
    this.badge = h('div', { class: 'gain-badge', 'aria-live': 'polite' });
    this.badge.style.display = 'none';
    this.el.append(this.lineLayer, this.ghostLayer, this.fxLayer, this.badge);
    this.idleTimer = window.setInterval(() => this.idleGlint(), 2600);
    void ensureBoardArt();
  }

  /** Give the clear a full-screen layer to play in, so shards may leave the board and energy can reach the counters. */
  attachFx(host: HTMLElement): void {
    this.fxHost = host;
    this.fx = new BoardFx(host);
    // canvas and scaled sprites are made while nothing happens, never on the first clear
    void ensureBoardArt().then(() => window.setTimeout(() => {
      if (!this.el.isConnected || !this.fx || this.size < 100) return;
      this.measure();
      const top = Math.max(0, this.rc!.hy - 80);
      this.fx.warm(host.clientWidth, Math.floor(top), Math.ceil(this.size + this.cell * 2.4 + 80), this.cell);
    }, 500));
  }

  /** The canvas clear. False when it cannot run (fallback material, no layer): the caller then uses `flashClear`. */
  burstClear(cells: number[], colorOf: (i: number) => number, o: BurstClearOpts): boolean {
    if (!this.fx?.ready || !cells.length) return false;
    if (!this.rc) this.measure();
    const { hx, hy, hw, cl, ct } = this.rc!;
    const from = o.placed?.length ? o.placed : cells;
    const origin = { row: from.reduce((a, i) => a + Math.floor(i / 8), 0) / from.length, col: from.reduce((a, i) => a + (i % 8), 0) / from.length };
    // the light starts on a cell of each cleared line, never between two
    if (o.rows.length + o.cols.length) { origin.row = Math.round(origin.row); origin.col = Math.round(origin.col); }
    const seen = new Set<number>();
    this.fx.burst({
      cells: cells.filter((i) => !seen.has(i) && !!seen.add(i)).map((i) => { const c = this.localCenter(i); return { x: hx + cl + c.x, y: hy + ct + c.y, color: colorOf(i) || 1, row: Math.floor(i / 8), col: i % 8 }; }),
      rows: o.rows, cols: o.cols, lines: o.lines, streak: o.streak, origin,
      board: { x: hx + cl, y: hy + ct, size: this.size - 2 * cl }, cell: this.cell, pitch: this.pitch, width: hw,
      attack: o.attack, guard: o.guard, boardClear: o.boardClear, lowFx: o.lowFx, onArrive: o.onArrive,
    });
    return true;
  }

  /**
   * Idle gloss: every few seconds two random tiles catch the light (one class toggle each, the sweep itself is a
   * compositor-only CSS keyframe). Skipped while a timing prompt is live, on a struggling device, with reduced
   * motion, or when the tab is hidden; the timer retires itself once the board leaves the document.
   */
  private idleGlint(): void {
    if (!this.el.isConnected) { window.clearInterval(this.idleTimer); return; }
    for (const c of this.glinted) c.classList.remove('tglint');
    this.glinted.length = 0;
    if (document.hidden || document.documentElement.classList.contains('reduced')) return;
    const scr = this.el.closest('.combat-screen');
    if (scr && (scr.classList.contains('timing-live') || scr.classList.contains('fx-low'))) return;
    const tiles = this.cells.filter((c) => c.classList.contains('tile'));
    for (let n = Math.min(2, tiles.length); n > 0; n--) {
      const c = tiles.splice(Math.floor(Math.random() * tiles.length), 1)[0];
      c.style.setProperty('--gd', '0ms'); c.classList.add('tglint'); this.glinted.push(c);
    }
  }

  get pitch(): number { return this.cell + this.gap; }

  setSize(px: number): void {
    // px = outer board size; cells are always square (one pitch for both axes)
    px = Math.round(px);
    this.size = px;
    this.pad = Math.max(4, Math.round(px * 0.018));
    this.gap = Math.max(1.5, Math.round(px * 0.005 * 2) / 2);
    this.cell = (px - this.pad * 2 - this.gap * 7) / 8;
    this.el.style.width = this.el.style.height = `${px}px`;
    this.el.style.setProperty('--cell', `${this.cell}px`);
    this.el.style.setProperty('--gap', `${this.gap}px`);
    this.el.style.setProperty('--pad', `${this.pad}px`);
    this.cells.forEach((c, i) => {
      const r = Math.floor(i / 8), col = i % 8;
      Object.assign(c.style, { left: `${this.pad + col * this.pitch}px`, top: `${this.pad + r * this.pitch}px`, width: `${this.cell}px`, height: `${this.cell}px` });
    });
    this.ghostKey = '';
    this.rc = null;
    this.badgeSize.clear();
  }

  /** Read the board's screen rect and scale once; gridFromPoint reuses it until the next measure / resize. */
  measure(): void {
    const r = this.el.getBoundingClientRect();
    const k = this.el.offsetWidth > 0 ? r.width / this.el.offsetWidth : 1;
    const host = this.fxHost?.getBoundingClientRect();
    this.rc = { left: r.left, top: r.top, k, cl: this.el.clientLeft, ct: this.el.clientTop, hx: host ? (r.left - host.left) / k : 0, hy: host ? (r.top - host.top) / k : 0, hw: host ? host.width / k : r.width / k };
  }
  /** Drop the cached rect (layout change, screen transition). */
  invalidate(): void { this.rc = null; }

  /** Cell centre in the board's own local px (arithmetic: no layout read). */
  localCenter(i: number): { x: number; y: number } {
    const r = Math.floor(i / 8), c = i % 8;
    return { x: this.pad + c * this.pitch + this.cell / 2, y: this.pad + r * this.pitch + this.cell / 2 };
  }

  render(s: CombatState, glyphs: boolean): void {
    const thornAt = new Map(s.thorns.map((t) => [t.index, t.deadline]));
    const near = nearComplete(s.board, s.reserved);
    const gemAt = new Map((s.gems ?? []).map((g) => [g.index, g.kind]));
    const stoneAt = new Map((s.stones ?? []).map((t) => [t.index, t.hp]));
    const hexRow = s.hexRow ?? null;
    for (let i = 0; i < 64; i++) {
      const c = this.cells[i];
      const v = s.board[i];
      const st = stoneAt.get(i);
      const hexed = hexRow !== null && Math.floor(i / 8) === hexRow && s.reserved.includes(i);
      const res = s.reserved.includes(i) ? (hexed ? ' reserved hexed' : ' reserved') : near.has(i) ? ' near' : '';
      c.className = 'cell' + (st ? ` stone${st === 1 ? ' cracked' : ''}` : v ? ` tile c${v}` : '') + res;
      c.textContent = v && glyphs && !st ? GLYPH[v] : '';
      const g = gemAt.get(i);
      if (g && !v) {
        c.appendChild(h('span', { class: `gem ${g}` }));
        c.setAttribute('aria-label', g === 'heart' ? 'heart cell: clear its line to heal' : 'gem cell: clear its line for +1 Attack');
        continue;
      }
      if (st) { c.setAttribute('aria-label', st === 2 ? 'stone: needs two clears' : 'cracked stone: one more clear'); continue; }
      const d = thornAt.get(i);
      if (d !== undefined) {
        const left = d - s.turn + 1;
        const t = h('span', { class: 'thorn' + (left <= 1 ? ' due' : '') }, String(Math.max(1, left)));
        c.appendChild(t);
        c.setAttribute('aria-label', `thorn, detonates in ${left} turn${left === 1 ? '' : 's'}`);
      } else c.removeAttribute('aria-label');
    }
    this.willClear = [];
  }

  /** CSS scale of the board on screen (1 unless an ancestor is transformed / zoomed). */
  screenScale(): number {
    if (!this.rc) this.measure();
    return this.rc!.k;
  }

  /**
   * Client point -> fractional grid coordinates of a piece whose top-left cell's top-left corner
   * is at (x, y). (0, 0) = exactly on cell (0, 0). Accounts for the board's screen scale.
   */
  gridFromPoint(x: number, y: number): { fx: number; fy: number } {
    if (!this.rc) this.measure();
    const { left, top, k, cl, ct } = this.rc!;
    const lx = (x - left) / k - cl;
    const ly = (y - top) / k - ct;
    return { fx: (lx - this.pad) / this.pitch, fy: (ly - this.pad) / this.pitch };
  }

  /** Nearest anchor (row, col) for a client point (no hysteresis). */
  anchorFromPoint(x: number, y: number): { row: number; col: number } {
    const g = this.gridFromPoint(x, y);
    return { row: Math.round(g.fy), col: Math.round(g.fx) };
  }

  private poolGet(pool: HTMLDivElement[], layer: HTMLDivElement, n: number, cls: string): HTMLDivElement[] {
    while (pool.length < n) { const d = h('div', { class: cls }); d.style.display = 'none'; layer.appendChild(d); pool.push(d); }
    return pool;
  }

  clearGhost(): void {
    if (this.ghostKey === '') return;
    this.ghostKey = '';
    for (const g of this.ghostPool) g.style.display = 'none';
    for (const x of this.crossPool) x.style.display = 'none';
    for (const l of this.linePool) l.style.display = 'none';
    for (const i of this.willClear) this.cells[i].classList.remove('willclear');
    this.willClear = [];
    this.badge.style.display = 'none';
  }

  private placeCell(d: HTMLDivElement, i: number): void {
    const r = Math.floor(i / 8), c = i % 8;
    d.style.left = `${this.pad + c * this.pitch}px`;
    d.style.top = `${this.pad + r * this.pitch}px`;
    d.style.width = d.style.height = `${this.cell}px`;
    d.style.display = '';
  }

  /** Snapped ghost: covered cells, the exact lines that clear, and one gain badge anchored above it. */
  showGhost(cells: number[], valid: boolean, color: number, rows: number[], cols: number[], clearCells: number[], gain?: GhostGain): void {
    const key = `${valid}|${color}|${cells.join(',')}|${rows.join(',')}|${cols.join(',')}|${gain ? `${gain.strike},${gain.guard},${gain.dmg ?? 0},${(gain.perks ?? []).join(';')}` : ''}`;
    if (key === this.ghostKey) return;
    this.clearGhost();
    this.ghostKey = key;
    const pool = this.poolGet(this.ghostPool, this.ghostLayer, cells.length, 'ghost');
    cells.forEach((i, k) => { const d = pool[k]; d.className = `ghost ${valid ? 'ok' : 'bad'} c${color}`; this.placeCell(d, i); });
    if (!valid) {
      // broken outline per cell (CSS) plus a small cross on each occupied cell that blocks the drop;
      // a footprint that only hangs off the edge marks the cells nearest that edge instead
      if (!cells.length) return;
      let blocked = cells.filter((i) => this.cells[i].classList.contains('tile'));
      if (!blocked.length) blocked = cells.filter((i) => { const r = Math.floor(i / 8), c = i % 8; return r === 0 || c === 0 || r === 7 || c === 7; }).slice(0, 2);
      if (!blocked.length) blocked = [cells[0]];
      const xs = this.poolGet(this.crossPool, this.ghostLayer, blocked.length, 'ghost-x');
      blocked.forEach((i, k) => {
        const x = xs[k]; x.setAttribute('aria-hidden', 'true');
        const r = Math.floor(i / 8), c = i % 8;
        Object.assign(x.style, { display: '', left: `${this.pad + c * this.pitch + this.cell / 2}px`, top: `${this.pad + r * this.pitch + this.cell / 2}px` });
      });
      return;
    }
    for (const i of clearCells) this.cells[i].classList.add('willclear');
    this.willClear = clearCells.slice();
    const lines = this.poolGet(this.linePool, this.lineLayer, rows.length + cols.length, 'line-mark');
    let k = 0;
    for (const r of rows) {
      const d = lines[k++];
      d.className = 'line-mark row';
      Object.assign(d.style, { display: '', left: '', width: '', top: `${this.pad + r * this.pitch - 2}px`, height: `${this.cell + 4}px` });
    }
    for (const c of cols) {
      const d = lines[k++];
      d.className = 'line-mark col';
      Object.assign(d.style, { display: '', top: '', height: '', left: `${this.pad + c * this.pitch - 2}px`, width: `${this.cell + 4}px` });
    }
    const perks = gain?.perks ?? [];
    if (gain && (gain.strike > 0 || gain.guard > 0 || perks.length)) {
      // ONE badge: the gain line ('N lines +X Attack ≈ Y dmg +Z Guard') and, as a second line, the perk preview
      // ('Armor break ×2 (+X break)'). It may wrap, never overflows the board, and is never split in two pieces.
      const main: Node[] = [];
      if (gain.lines > 0) main.push(h('span', { class: 'lines' }, `${gain.lines} line${gain.lines > 1 ? 's' : ''}`));
      if (gain.strike > 0) main.push(h('span', null, h('b', null, `+${gain.strike}`), ' Attack', gain.dmg && gain.dmg > 0 ? h('i', { class: 'dmg' }, `≈ ${gain.dmg} dmg`) : null));
      if (gain.guard > 0) main.push(h('span', { class: 'g' }, h('b', null, `+${gain.guard}`), ' Guard'));
      const kids: Node[] = [];
      if (main.length) kids.push(h('div', { class: 'gb-main' }, ...main));
      if (perks.length) kids.push(h('div', { class: 'gb-perk' }, perks.join(' · ')));
      this.badge.replaceChildren(...kids);
      const inner = this.size - 2 * (this.rc ? this.rc.cl : 3); // inside the board's border
      this.badge.style.maxWidth = `${Math.max(120, inner - 8)}px`;
      this.badge.style.transform = 'none';
      this.badge.style.display = '';
      const rs = cells.map((i) => Math.floor(i / 8)), cs = cells.map((i) => i % 8);
      const P = this.pitch, pad = this.pad;
      const gT = pad + Math.min(...rs) * P, gB = pad + Math.max(...rs) * P + this.cell;
      const gL = pad + Math.min(...cs) * P, gR = pad + Math.max(...cs) * P + this.cell;
      const midX = (gL + gR) / 2;
      const ov = (x: number, y: number, w: number, bh: number, x0: number, y0: number, x1: number, y1: number) => Math.max(0, Math.min(x + w, x1) - Math.max(x, x0)) * Math.max(0, Math.min(y + bh, y1) - Math.max(y, y0));
      const sizeKey = `${inner}|${kids.map((n) => (n as HTMLElement).textContent).join('|')}`;
      let sz = this.badgeSize.get(sizeKey);
      if (!sz) { sz = { w: this.badge.offsetWidth || 120, h: this.badge.offsetHeight || 22 }; this.badgeSize.set(sizeKey, sz); }
      const w = sz.w, bh = sz.h;
      // always fully inside the board (never on its border), x clamped to its bounds
      const clampX = (x: number) => Math.min(inner - w - 2, Math.max(2, x));
      const clampY = (y: number) => Math.min(inner - bh - 2, Math.max(2, y));
      // anchored above the ghost; below, beside, then the open rows only when that would cover a clearing line
      const aboveY = gT - 4 - bh;
      // the lifted piece hovers up to a cell away from its ghost, on top of the board: keep the badge clear of it as well
      const hov = P * 0.75;
      const xs = [midX - w / 2, gL - 4 - w, gR + 4, gL - hov - w, gR + hov, 2, inner - w - 2].map(clampX);
      const ys = [aboveY, aboveY - hov, gB + 4, gB + hov, (gT + gB) / 2 - bh / 2, ...Array.from({ length: 8 }, (_, r) => pad + r * P + (this.cell - bh) / 2)].map(clampY);
      const cost = (x: number, y: number) => {
        let c = 0;
        for (const r of rows) c += ov(x, y, w, bh, 0, pad + r * P, this.size, pad + r * P + this.cell);
        for (const col of cols) c += ov(x, y, w, bh, pad + col * P, 0, pad + col * P + this.cell, this.size);
        return c + 2 * ov(x, y, w, bh, gL, gT, gR, gB) + ov(x, y, w, bh, gL - hov, gT - hov, gR + hov, gB + hov);
      };
      let best = { x: xs[0], y: ys[0], score: Infinity };
      for (const y of ys) for (const x of xs) {
        const score = cost(x, y) * 1000 + Math.hypot(x + w / 2 - midX, y + bh / 2 - (aboveY + bh / 2));
        if (score < best.score) best = { x, y, score };
      }
      this.badge.style.left = `${best.x}px`;
      this.badge.style.top = `${best.y}px`;
    }
  }

  /** Off-board ghost cells (piece partially outside) for the invalid outline. */
  showLooseGhost(row: number, col: number, piece: Piece): void {
    const cells: number[] = [];
    for (const [dr, dc] of piece.cells) {
      const r = row + dr, c = col + dc;
      if (r < 0 || c < 0 || r > 7 || c > 7) continue;
      cells.push(r * 8 + c);
    }
    this.showGhost(cells, false, piece.color, [], [], []);
  }

  /**
   * Decorative clear sweep on pooled overlay elements (the board state is already committed): a bright wave
   * travelling along each cleared line, the tiles popping as it reaches them, then shattering into a capped
   * number of pooled shards. Driven by CSS keyframes + custom properties (no Animation objects, no promises:
   * launching 60+ bits costs one style write each) and compositor-only (transform / opacity / filter).
   */
  flashClear(cells: number[], colorOf: (i: number) => number, rows: number[], dur = 170, o: ClearFxOpts = {}): void {
    this.lowFxNow = !!o.lowFx;
    const cols = o.cols ?? [];
    const lines = o.lines ?? Math.max(1, rows.length + cols.length);
    if (dur >= 260 && !o.reduced && this.burstClear(cells, colorOf, { rows, cols, lines, streak: 0, lowFx: o.lowFx })) return;
    const rich = dur >= 260 && !o.reduced;
    const free = this.fxPool.filter((d) => d.style.display === 'none');
    while (free.length < cells.length) {
      const d = h('div', { class: 'cfx' }); d.style.display = 'none';
      this.fxLayer.appendChild(d); this.fxPool.push(d); free.push(d);
    }
    const P = this.pitch, pad = this.pad, size = this.size || 300;
    const waveMs = Math.round(dur * 0.62);
    const travel = size + 2 * P;
    /** time the wave centre (which starts one pitch before the line) reaches a position along the line */
    const reach = (pos: number) => ((pos + P) / travel) * waveMs;
    const used: HTMLDivElement[] = [];
    if (rich && !o.lowFx) this.sweepWaves(rows, cols, waveMs, travel, lines, used);
    const shardBudget = rich ? Math.min(o.lowFx ? Math.min(10, o.maxShards ?? 10) : (o.maxShards ?? 30), 8 + lines * 5) : 0;
    const perCell = cells.length ? Math.max(1, Math.min(2, Math.floor(shardBudget / cells.length))) : 0;
    let shardsLeft = shardBudget;
    const tileMs = rich ? Math.max(150, dur - waveMs * 0.9 - 20) : dur - 40;
    let endAt = 0;
    cells.forEach((i, k) => {
      const d = free[k];
      if (!d) return;
      const r = Math.floor(i / 8), c = i % 8;
      let delay: number;
      if (rich) {
        // wave position of this cell along whichever of its lines clears it first
        const byRow = rows.includes(r) ? reach(pad + c * P + this.cell / 2) : Infinity;
        const byCol = cols.includes(c) ? reach(pad + r * P + this.cell / 2) : Infinity;
        delay = Math.min(byRow, byCol, waveMs);
      } else delay = Math.min(40, (rows.includes(r) ? c * 12 : r * 12) * 0.4);
      d.className = `cfx tile c${colorOf(i) || 1} ${rich ? 'rich' : 'lite'}`;
      this.placeCell(d, i);
      d.style.setProperty('--d', `${Math.round(delay)}ms`);
      d.style.setProperty('--t', `${Math.round(tileMs)}ms`);
      d.style.setProperty('--r', `${(k % 2 ? 1 : -1) * 18}deg`);
      used.push(d);
      endAt = Math.max(endAt, delay + tileMs);
      if (perCell && shardsLeft > 0) { endAt = Math.max(endAt, delay + tileMs * 0.18 + 440 + (perCell - 1) * 60); this.shatter(i, colorOf(i) || 1, delay + tileMs * 0.18, Math.min(perCell, shardsLeft), lines, k, o.tint, used); }
      shardsLeft -= perCell;
    });
    // one timer hides the whole batch (pooled elements are display:none until reused)
    window.setTimeout(() => { for (const d of used) d.style.display = 'none'; }, endAt + 60);
  }

  /** One bright band per cleared line (plus a soft line flash), travelling left->right / top->bottom. */
  private sweepWaves(rows: number[], cols: number[], waveMs: number, travel: number, lines: number, used: HTMLDivElement[]): void {
    const P = this.pitch, pad = this.pad, size = this.size || 300;
    const take = (cls: string): HTMLDivElement => {
      let d = this.wavePool.find((x) => x.style.display === 'none');
      if (!d) { d = h('div', { class: 'cwave' }); d.style.display = 'none'; this.fxLayer.appendChild(d); this.wavePool.push(d); }
      d.className = cls; d.style.display = 'block'; used.push(d);
      return d;
    };
    const glow = lines >= 3 ? 1 : 0.8;
    const run = (isRow: boolean, idx: number) => {
      const band = take(`cwave band ${isRow ? 'row' : 'col'}${lines >= 3 ? ' hot' : ''} go`);
      const flash = take(`cwave flash go`);
      band.style.setProperty('--w', `${waveMs}ms`); band.style.setProperty('--travel', `${travel}px`);
      flash.style.setProperty('--w', `${Math.round(waveMs * 0.9)}ms`); flash.style.setProperty('--glow', String(0.55 * glow));
      if (isRow) {
        Object.assign(band.style, { left: `${-2 * P}px`, top: `${pad + idx * P - 2}px`, width: `${2 * P}px`, height: `${this.cell + 4}px` });
        Object.assign(flash.style, { left: `${pad - 3}px`, top: `${pad + idx * P - 2}px`, width: `${size - 2 * pad + 6}px`, height: `${this.cell + 4}px` });
      } else {
        Object.assign(band.style, { top: `${-2 * P}px`, left: `${pad + idx * P - 2}px`, height: `${2 * P}px`, width: `${this.cell + 4}px` });
        Object.assign(flash.style, { top: `${pad - 3}px`, left: `${pad + idx * P - 2}px`, height: `${size - 2 * pad + 6}px`, width: `${this.cell + 4}px` });
      }
    };
    for (const r of rows) run(true, r);
    for (const c of cols) run(false, c);
  }

  /** A few pooled shards from one cleared tile: tinted by its colour, with an accent sparkle now and then (gravity arc in CSS). */
  private shatter(i: number, color: number, delay: number, n: number, lines: number, seed: number, tint: string | undefined, used: HTMLDivElement[]): void {
    const ctr = this.localCenter(i);
    const reach = this.cell * (0.9 + lines * 0.22);
    for (let j = 0; j < n; j++) {
      const acc = (seed + j) % 3 === 0;
      const ang = ((seed * 47 + j * 131) % 360) * (Math.PI / 180);
      const dist = reach * (0.55 + (((seed + 3) * (j + 5)) % 7) / 9);
      const rot = ((seed + j) % 2 ? 1 : -1) * (120 + ((seed * 29) % 160));
      this.emit(ctr.x, ctr.y, color, acc, Math.cos(ang) * dist, Math.sin(ang) * dist * 0.8, rot, delay, tint, used);
    }
  }

  /** One pooled shard / sparkle at (x, y) flying by (dx, dy) with gravity. Returns false when the pool cap is reached. */
  private emit(x: number, y: number, color: number, acc: boolean, dx: number, dy: number, rot: number, delay: number, tint: string | undefined, used: HTMLDivElement[]): boolean {
    let d = this.shardPool.find((q) => q.style.display === 'none');
    if (!d) {
      if (this.shardPool.length >= (this.lowFxNow ? 14 : 40)) return false;
      d = h('div', { class: 'cshard' }); d.style.display = 'none'; this.fxLayer.appendChild(d); this.shardPool.push(d);
    }
    d.className = `cshard c${color}${acc ? ' acc' : ''}`;
    d.style.cssText = `display:block;left:${x}px;top:${y}px;width:${this.cell * (acc ? 0.16 : 0.26)}px;height:${this.cell * (acc ? 0.16 : 0.2)}px;--d:${Math.round(delay)}ms;--sx:${dx.toFixed(1)}px;--sy:${dy.toFixed(1)}px;--sr:${rot}deg;--sf:${(this.cell * 1.1).toFixed(1)}px;${acc && tint ? `background:${tint};box-shadow:0 0 6px ${tint};` : ''}`;
    used.push(d);
    return true;
  }

  /** Cells just set down: squash-and-stretch rippling outward from the piece centre, a shine on each, a puff of dust, and a nudge for big pieces. */
  placeFx(cells: number[], o: { reduced?: boolean; lowFx?: boolean; shake?: boolean } = {}): void {
    if (!cells.length) return;
    let cr = 0, cc = 0;
    for (const i of cells) { cr += Math.floor(i / 8); cc += i % 8; }
    cr /= cells.length; cc /= cells.length;
    const lowFx = !!o.lowFx;
    if (o.reduced) { for (const i of cells) this.cells[i].animate([{ opacity: 0.6 }, { opacity: 1 }], { duration: 120 }); return; }
    const sq = Math.min(1, 0.3 + cells.length * 0.12);
    for (const i of cells) {
      const c = this.cells[i];
      const d = Math.hypot(Math.floor(i / 8) - cr, (i % 8) - cc);
      const delay = Math.round(d * 34);
      const lo = (1 - 0.2 * sq).toFixed(3), hi = (1 + 0.07 * sq).toFixed(3);
      c.animate([
        { transform: `scale(${(1 + 0.09 * sq).toFixed(3)}, ${lo})`, transformOrigin: '50% 100%' },
        { transform: `scale(${(1 - 0.035 * sq).toFixed(3)}, ${hi})`, transformOrigin: '50% 100%', offset: 0.42 },
        { transform: `scale(${(1 + 0.015 * sq).toFixed(3)}, ${(1 - 0.02 * sq).toFixed(3)})`, transformOrigin: '50% 100%', offset: 0.72 },
        { transform: 'none', transformOrigin: '50% 100%' },
      ], { duration: 300, delay, easing: 'cubic-bezier(.3,.7,.4,1)' });
      if (!lowFx) { c.style.setProperty('--gd', `${delay + 40}ms`); c.classList.add('tglint', 'tland'); this.glinted.push(c); }
    }
    if (!lowFx) this.ripple(cells, sq);
    // a soft puff under the lowest cells (pooled; 6 normal, 2 on a struggling device)
    const maxPuff = lowFx ? 2 : 6;
    const lowest = cells.slice().sort((a, b) => b - a).slice(0, maxPuff);
    const used: HTMLDivElement[] = [];
    for (const i of lowest) {
      let d = this.puffPool.find((q) => q.style.display === 'none');
      if (!d) { d = h('div', { class: 'cpuff' }); d.style.display = 'none'; this.fxLayer.appendChild(d); this.puffPool.push(d); }
      const ctr = this.localCenter(i);
      const sz = this.cell * 0.9;
      d.style.cssText = `display:block;left:${ctr.x - sz / 2}px;top:${ctr.y + this.cell * 0.18}px;width:${sz}px;height:${sz * 0.5}px;--d:${Math.round(Math.hypot(Math.floor(i / 8) - cr, (i % 8) - cc) * 34)}ms;`;
      used.push(d);
    }
    window.setTimeout(() => { for (const d of used) d.style.display = 'none'; }, 620);
    this.landFrame(cells);
    if (o.shake !== false && cells.length >= 4) this.thump(cells.length);
  }

  /** The impact runs into the neighbours: blocks and sockets within two cells are pushed away from the piece for a moment, nearest first. */
  private ripple(cells: number[], sq: number): void {
    const own = new Set(cells);
    for (let i = 0; i < 64; i++) {
      if (own.has(i)) continue;
      const r = Math.floor(i / 8), c = i % 8;
      let d = Infinity, dr = 0, dc = 0;
      for (const k of cells) {
        const a = r - Math.floor(k / 8), b = c - (k % 8), q = Math.hypot(a, b);
        if (q < d) { d = q; dr = a; dc = b; }
      }
      if (d > 2.3) continue;
      const amp = (sq * this.cell * 0.085) / d;
      this.cells[i].animate([{ transform: 'none' }, { transform: `translate(${((dc / d) * amp).toFixed(1)}px, ${((dr / d) * amp).toFixed(1)}px) scale(${(1 - 0.05 / d).toFixed(3)})`, offset: 0.35 }, { transform: 'none' }], { duration: 230, delay: Math.round(20 + d * 34), easing: 'ease-out' });
    }
  }

  /** A crisp frame around the placed piece's footprint that flares out in the piece's colour (restarts by re-inserting the class). */
  private landFrame(cells: number[]): void {
    if (!this.land) { this.land = h('div', { class: 'cland', 'aria-hidden': 'true' }); this.fxLayer.appendChild(this.land); }
    const rs = cells.map((i) => Math.floor(i / 8)), cs = cells.map((i) => i % 8);
    const P = this.pitch, pad = this.pad;
    const t = pad + Math.min(...rs) * P, l = pad + Math.min(...cs) * P;
    const w = (Math.max(...cs) - Math.min(...cs)) * P + this.cell, hh = (Math.max(...rs) - Math.min(...rs)) * P + this.cell;
    const m = /\bc(\d)\b/.exec(this.cells[cells[0]].className);
    const d = this.land;
    d.className = '';
    d.style.cssText = `display:block;left:${l - 2}px;top:${t - 2}px;width:${w + 4}px;height:${hh + 4}px;`;
    // the class change restarts the keyframe without a forced style flush (different class list from the frame before)
    requestAnimationFrame(() => { d.className = `cland${m ? ` c${m[1]}` : ''}`; });
    window.clearTimeout(this.landT);
    this.landT = window.setTimeout(() => { d.style.display = 'none'; d.className = ''; }, 360);
  }
  private landT = 0;

  /** Tiny settle thump of the whole board for big pieces (1.5-3 px). */
  private thump(n: number): void {
    const amp = Math.min(3, 1 + n * 0.4);
    this.nudgeAnim?.cancel();
    this.nudgeAnim = this.el.animate([{ translate: '0 0' }, { translate: `0 ${amp}px`, offset: 0.35 }, { translate: '0 0' }], { duration: 150, easing: 'ease-out' });
  }

  /**
   * Combo-tier escalation on top of the clear sweep: 2 lines a glacier shockwave ring, 3 an ember ring + vignette flash,
   * 4 two rings (ember then glacier), a larger vignette and a spray of white-hot sparkles. `big` is the perfect-clear celebration.
   */
  tierFx(cells: number[], lines: number, o: { reduced?: boolean; lowFx?: boolean; flash?: boolean; big?: boolean } = {}): void {
    if (o.reduced || (lines < 2 && !o.big)) return;
    if (this.fx?.ready) { // rings and sparkles are already on the canvas; the screen's edge glow is the only part left
      const hot = lines >= 3 && !o.big;
      if (o.flash !== false && (lines >= 3 || o.big)) this.vignette(hot ? '255,150,90' : '110,220,255', o.big ? 0.8 : lines >= 4 ? 0.62 : 0.4);
      return;
    }
    let x = 0, y = 0;
    for (const i of cells) { const c = this.localCenter(i); x += c.x; y += c.y; }
    if (cells.length) { x /= cells.length; y /= cells.length; } else { x = y = this.size / 2; }
    const tier = o.big ? 5 : Math.min(4, lines);
    const col = tier >= 3 ? '255,150,90' : '110,220,255';
    const rings = tier >= 4 ? 2 : 1;
    const sz = this.size * (tier >= 4 ? 1.35 : 1.0);
    for (let r = 0; r < rings && !o.lowFx || r < 1; r++) {
      let d = this.ringPool.find((q) => q.style.display === 'none');
      if (!d) { if (this.ringPool.length >= 3) break; d = h('div', { class: 'cring' }); d.style.display = 'none'; this.fxLayer.appendChild(d); this.ringPool.push(d); }
      d.style.cssText = `display:block;left:${x - sz / 2}px;top:${y - sz / 2}px;width:${sz}px;height:${sz}px;--rc:${r ? '140,228,255' : col};--d:${r * 110}ms;--rt:${420 + tier * 40}ms;`;
      const dd = d; window.setTimeout(() => { dd.style.display = 'none'; }, r * 110 + 420 + tier * 40 + 40);
    }
    if (tier >= 4 && !o.lowFx) {
      const used: HTMLDivElement[] = [];
      const n = o.big ? 14 : 8;
      for (let k = 0; k < n; k++) {
        const ang = (k / n) * Math.PI * 2 + 0.3, dist = this.size * (0.18 + (k % 3) * 0.08);
        if (!this.emit(x, y, 3, true, Math.cos(ang) * dist, Math.sin(ang) * dist * 0.85, k % 2 ? 200 : -200, 40 + (k % 4) * 20, k % 2 ? '#ffd2b0' : '#c8f4ff', used)) break;
      }
      window.setTimeout(() => { for (const d of used) d.style.display = 'none'; }, 900);
    }
    if (o.flash !== false && tier >= 3) this.vignette(col, o.big ? 0.8 : tier >= 4 ? 0.62 : 0.4);
  }

  /** Full-screen edge glow (one lazily created element on the combat screen, opacity only). */
  private vignette(rgb: string, peak: number): void {
    if (!this.vig) {
      const scr = this.el.closest('.combat-screen');
      if (!scr) return;
      this.vig = h('div', { class: 'board-vig', 'aria-hidden': 'true' });
      scr.appendChild(this.vig);
    }
    this.vig.style.setProperty('--vc', rgb);
    this.vigAnim?.cancel();
    this.vigAnim = this.vig.animate([{ opacity: 0 }, { opacity: peak, offset: 0.18 }, { opacity: 0 }], { duration: 520, easing: 'ease-out' });
  }

  /** Perfect clear: the whole board flares white-hot with a double shockwave and a spray of sparkles. */
  perfectFx(o: { reduced?: boolean; lowFx?: boolean; flash?: boolean } = {}): void {
    if (o.reduced) return;
    this.tierFx([27, 28, 35, 36], 4, { ...o, big: true });
    this.el.animate([{ translate: '0 0' }, { translate: '0 -3px', offset: 0.2 }, { translate: '0 0' }], { duration: 260, easing: 'ease-out' });
  }

  /** A short impact nudge of the whole board (6-10 px by lines cleared). Skipped when `off`. */
  nudge(lines: number, off = false): void {
    if (off) return;
    const amp = Math.min(12, 4.5 + lines * 1.9);
    this.nudgeAnim?.cancel();
    this.nudgeAnim = this.el.animate([
      { translate: '0 0' }, { translate: `${amp * 0.25}px ${amp}px`, offset: 0.22 }, { translate: `${-amp * 0.3}px ${-amp * 0.45}px`, offset: 0.5 },
      { translate: `${amp * 0.12}px ${amp * 0.18}px`, offset: 0.76 }, { translate: '0 0' },
    ], { duration: 120 + lines * 30, easing: 'ease-out' });
  }

  /** Multi-line clear accent: the frame's light strip flares (glacier, ember for 3+). A pre-painted ring, so only opacity animates. */
  multiAccent(lines: number): void {
    if (lines < 2) return;
    if (!this.lit) { this.lit = h('div', { class: 'board-lit', 'aria-hidden': 'true' }); this.el.appendChild(this.lit); }
    this.lit.classList.toggle('hot', lines >= 3);
    this.lit.animate([{ opacity: 0 }, { opacity: 1, offset: 0.25 }, { opacity: 0 }], { duration: 380 + lines * 60, easing: 'ease-out' });
  }

  cellCenter(i: number): { x: number; y: number } {
    const r = this.cells[i].getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }
}

/** One tile in the shared material (tray, drag ghost, tutorial examples). Colour is cosmetic only. */
export function tileEl(color: number, cell: number, glyphs: boolean, at?: { left: number; top: number }): HTMLDivElement {
  void ensureBoardArt();
  const style: Record<string, string> = { width: `${cell}px`, height: `${cell}px` };
  if (at) { style.left = `${at.left}px`; style.top = `${at.top}px`; }
  return h('div', { class: `tile c${color}`, style }, glyphs ? GLYPH[color] ?? '' : '');
}

/** Piece element at an exact cell size (tray uses a scaled-down size). */
export function pieceEl(p: Piece, cell: number, gap: number, glyphs: boolean): HTMLDivElement {
  const rows = Math.max(...p.cells.map(([r]) => r)) + 1;
  const cols = Math.max(...p.cells.map(([, c]) => c)) + 1;
  const el = h('div', { class: 'piece', style: { width: `${cols * cell + (cols - 1) * gap}px`, height: `${rows * cell + (rows - 1) * gap}px` } });
  el.style.setProperty('--cell', `${cell}px`);
  for (const [r, c] of p.cells) el.appendChild(tileEl(p.color, cell, glyphs, { left: c * (cell + gap), top: r * (cell + gap) }));
  return el;
}

/** Small example row in the shared material (tutorial coach). */
export function tileStrip(colors: number[], cell: number, glyphs = false): HTMLDivElement {
  const gap = Math.max(2, Math.round(cell * 0.08));
  const el = h('div', { class: 'piece tile-strip', style: { width: `${colors.length * cell + (colors.length - 1) * gap}px`, height: `${cell}px` } });
  el.style.setProperty('--cell', `${cell}px`);
  colors.forEach((c, i) => el.appendChild(tileEl(c, cell, glyphs, { left: i * (cell + gap), top: 0 })));
  return el;
}

export function pieceDims(p: Piece): { rows: number; cols: number } {
  return { rows: Math.max(...p.cells.map(([r]) => r)) + 1, cols: Math.max(...p.cells.map(([, c]) => c)) + 1 };
}
