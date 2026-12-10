/**
 * Board + tray renderer (DOM). One shared tile material (`.tile.cN`, see combat.css "block material")
 * for the tray, the drag ghost, placed tiles and the clear sweep: saturated enamel face, narrow
 * lighter upper edge, subtle lower bevel, dark separation and a restrained corner highlight; empty
 * sockets are recessed and plain. Colour is cosmetic; optional glyphs per colour
 * support colour-blind players. Overlays: projected clears with their exact gain, ghost placement,
 * thorns, reserved cells. Ghost and clear-effect elements are pooled (no allocation while dragging).
 *
 * Coordinates: all layout is in the board's local CSS px. Pointer (client) coordinates are mapped
 * through the board's on-screen rect and its CSS scale, so a transformed or zoomed phone housing
 * still lands the ghost on the intended cells.
 */
import { h } from './dom';
import type { CombatState, Piece } from '../core/types';

export const GLYPH = ['', '◆', '●', '▲', '■'];

export interface GhostGain {
  strike: number;
  guard: number;
  lines: number;
}

export interface ClearFxOpts { cols?: number[]; lines?: number; tint?: string; reduced?: boolean; maxShards?: number }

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
  private rc: { left: number; top: number; k: number; cl: number; ct: number } | null = null;
  private nudgeAnim: Animation | null = null;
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
  }

  get pitch(): number { return this.cell + this.gap; }

  setSize(px: number): void {
    // px = outer board size; cells are always square (one pitch for both axes)
    px = Math.round(px);
    this.size = px;
    this.pad = Math.max(4, Math.round(px * 0.018));
    this.gap = Math.max(2, Math.round(px * 0.009));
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
    this.rc = { left: r.left, top: r.top, k, cl: this.el.clientLeft, ct: this.el.clientTop };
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
    for (let i = 0; i < 64; i++) {
      const c = this.cells[i];
      const v = s.board[i];
      c.className = 'cell' + (v ? ` tile c${v}` : '') + (s.reserved.includes(i) ? ' reserved' : '');
      c.textContent = v && glyphs ? GLYPH[v] : '';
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

  /** Snapped ghost: covered cells, the exact lines that clear, and the gain badge next to it. */
  showGhost(cells: number[], valid: boolean, color: number, rows: number[], cols: number[], clearCells: number[], gain?: GhostGain): void {
    const key = `${valid}|${color}|${cells.join(',')}|${rows.join(',')}|${cols.join(',')}|${gain ? `${gain.strike},${gain.guard}` : ''}`;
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
    if (gain && (gain.strike > 0 || gain.guard > 0)) {
      const parts: Node[] = [];
      if (gain.lines > 0) parts.push(h('span', { class: 'lines' }, `${gain.lines} line${gain.lines > 1 ? 's' : ''}`));
      if (gain.strike > 0) parts.push(h('span', null, h('b', null, `+${gain.strike}`), ' Attack'));
      if (gain.guard > 0) parts.push(h('span', { class: 'g' }, h('b', null, `+${gain.guard}`), ' Guard'));
      this.badge.replaceChildren(...parts);
      // beside the ghost, never on the lines it previews: try above, below, left and right of the footprint
      // (clamped inside the board) and keep the spot that covers the least of the clearing lines and the ghost
      const rs = cells.map((i) => Math.floor(i / 8)), cs = cells.map((i) => i % 8);
      const P = this.pitch, pad = this.pad;
      const gT = pad + Math.min(...rs) * P, gB = pad + Math.max(...rs) * P + this.cell;
      const gL = pad + Math.min(...cs) * P, gR = pad + Math.max(...cs) * P + this.cell;
      this.badge.classList.remove('below', 'stack');
      this.badge.style.transform = 'none';
      this.badge.style.display = '';
      const midX = (gL + gR) / 2, midY = (gT + gB) / 2;
      const ov = (x: number, y: number, w: number, bh: number, x0: number, y0: number, x1: number, y1: number) => Math.max(0, Math.min(x + w, x1) - Math.max(x, x0)) * Math.max(0, Math.min(y + bh, y1) - Math.max(y, y0));
      const sizeKey = parts.map((n) => (n as HTMLElement).textContent).join('|');
      const place = () => {
        const stacked = this.badge.classList.contains('stack');
        const memo = this.badgeSize.get(sizeKey + (stacked ? '#s' : ''));
        if (!memo) { const m = { w: this.badge.offsetWidth || 120, h: this.badge.offsetHeight || 22 }; this.badgeSize.set(sizeKey + (stacked ? '#s' : ''), m); }
        const sz = this.badgeSize.get(sizeKey + (stacked ? '#s' : ''))!;
        const w = sz.w, bh = sz.h;
        const clampX = (x: number) => Math.min(this.size - w - 2, Math.max(2, x));
        const clampY = (y: number) => Math.min(this.size - bh - 2, Math.max(2, y));
        const xs = [midX - w / 2, gL - 4 - w, gR + 4, 2, this.size - w - 2].map(clampX);
        const ys = [gT - 4 - bh, gB + 4, midY - bh / 2, ...Array.from({ length: 8 }, (_, r) => pad + r * P + (this.cell - bh) / 2)].map(clampY);
        const cost = (x: number, y: number) => {
          let c = 0;
          for (const r of rows) c += ov(x, y, w, bh, 0, pad + r * P, this.size, pad + r * P + this.cell);
          for (const col of cols) c += ov(x, y, w, bh, pad + col * P, 0, pad + col * P + this.cell, this.size);
          return c + 2 * ov(x, y, w, bh, gL, gT, gR, gB);
        };
        let best = { x: xs[0], y: ys[0], score: Infinity, c: Infinity };
        for (const y of ys) for (const x of xs) {
          const c = cost(x, y);
          const score = c * 1000 + Math.hypot(x + w / 2 - midX, y + bh / 2 - midY);
          if (score < best.score) best = { x, y, score, c };
        }
        return best;
      };
      let best = place();
      // too wide to clear a full line on either side: stack the badge onto two short lines and try again
      if (best.c > 0) { this.badge.classList.add('stack'); const b2 = place(); if (b2.c < best.c) best = b2; else this.badge.classList.remove('stack'); }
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
   * number of pooled shards. Compositor-only (transform / opacity / filter). ~dur ms end to end.
   */
  flashClear(cells: number[], colorOf: (i: number) => number, rows: number[], dur = 170, o: ClearFxOpts = {}): void {
    const cols = o.cols ?? [];
    const lines = o.lines ?? Math.max(1, rows.length + cols.length);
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
    if (rich) this.sweepWaves(rows, cols, waveMs, travel, lines);
    const shardBudget = rich ? Math.min(o.maxShards ?? 36, 12 + lines * 8) : 0;
    const perCell = cells.length ? Math.max(1, Math.min(3, Math.floor(shardBudget / cells.length))) : 0;
    let shardsLeft = shardBudget;
    const tileMs = rich ? Math.max(150, dur - waveMs * 0.9 - 20) : dur - 40;
    cells.forEach((i, k) => {
      const d = free[k];
      if (!d) return;
      d.className = `cfx tile c${colorOf(i) || 1}`;
      this.placeCell(d, i);
      const r = Math.floor(i / 8), c = i % 8;
      let delay: number;
      if (rich) {
        // wave position of this cell along whichever of its lines clears it first
        const byRow = rows.includes(r) ? reach(pad + c * P + this.cell / 2) : Infinity;
        const byCol = cols.includes(c) ? reach(pad + r * P + this.cell / 2) : Infinity;
        delay = Math.min(byRow, byCol, waveMs);
      } else delay = Math.min(40, (rows.includes(r) ? c * 12 : r * 12) * 0.4);
      const frames: Keyframe[] = rich
        ? [{ transform: 'scale(1)', filter: 'brightness(1)', opacity: 1 },
          { transform: 'scale(1.2)', filter: 'brightness(2.5) saturate(.6)', opacity: 1, offset: 0.28 },
          { transform: `scale(.15) rotate(${(k % 2 ? 1 : -1) * 18}deg)`, filter: 'brightness(3)', opacity: 0 }]
        : [{ transform: 'scale(1)', filter: 'brightness(1.6)', opacity: 1 }, { transform: 'scale(.25)', filter: 'brightness(2.6)', opacity: 0 }];
      const a = d.animate(frames, { duration: tileMs, delay, easing: rich ? 'cubic-bezier(.3,.5,.5,1)' : 'ease-in', fill: 'both' });
      a.finished.catch(() => undefined).then(() => { d.style.display = 'none'; a.cancel(); });
      if (perCell && shardsLeft > 0) this.shatter(i, colorOf(i) || 1, delay + tileMs * 0.18, Math.min(perCell, shardsLeft), lines, k, o.tint);
      shardsLeft -= perCell;
    });
  }

  /** One bright band per cleared line (plus a soft line flash), travelling left->right / top->bottom. */
  private sweepWaves(rows: number[], cols: number[], waveMs: number, travel: number, lines: number): void {
    const P = this.pitch, pad = this.pad, size = this.size || 300;
    const take = (cls: string): HTMLDivElement => {
      let d = this.wavePool.find((x) => x.style.display === 'none');
      if (!d) { d = h('div', { class: 'cwave' }); this.fxLayer.appendChild(d); this.wavePool.push(d); }
      d.className = cls; d.style.display = 'block';
      return d;
    };
    const done = (d: HTMLDivElement, a: Animation) => { a.finished.catch(() => undefined).then(() => { d.style.display = 'none'; a.cancel(); }); };
    const glow = lines >= 3 ? 1 : 0.8;
    const run = (isRow: boolean, idx: number) => {
      const band = take(`cwave band ${isRow ? 'row' : 'col'}${lines >= 3 ? ' hot' : ''}`);
      const flash = take(`cwave flash ${isRow ? 'row' : 'col'}`);
      if (isRow) {
        Object.assign(band.style, { left: '0', top: `${pad + idx * P - 2}px`, width: `${2 * P}px`, height: `${this.cell + 4}px` });
        Object.assign(flash.style, { left: `${pad - 3}px`, top: `${pad + idx * P - 2}px`, width: `${size - 2 * pad + 6}px`, height: `${this.cell + 4}px` });
        done(band, band.animate([{ transform: `translateX(${-2 * P}px)`, opacity: 1 }, { transform: `translateX(${travel - 2 * P}px)`, opacity: 1 }], { duration: waveMs, easing: 'cubic-bezier(.35,0,.55,1)', fill: 'both' }));
      } else {
        Object.assign(band.style, { top: '0', left: `${pad + idx * P - 2}px`, height: `${2 * P}px`, width: `${this.cell + 4}px` });
        Object.assign(flash.style, { top: `${pad - 3}px`, left: `${pad + idx * P - 2}px`, height: `${size - 2 * pad + 6}px`, width: `${this.cell + 4}px` });
        done(band, band.animate([{ transform: `translateY(${-2 * P}px)`, opacity: 1 }, { transform: `translateY(${travel - 2 * P}px)`, opacity: 1 }], { duration: waveMs, easing: 'cubic-bezier(.35,0,.55,1)', fill: 'both' }));
      }
      done(flash, flash.animate([{ opacity: 0 }, { opacity: 0.55 * glow, offset: 0.18 }, { opacity: 0 }], { duration: waveMs * 0.9, easing: 'ease-out', fill: 'both' }));
    };
    for (const r of rows) run(true, r);
    for (const c of cols) run(false, c);
  }

  /** A few pooled shards from one cleared tile: tinted by its colour, with an accent sparkle now and then. */
  private shatter(i: number, color: number, delay: number, n: number, lines: number, seed: number, tint?: string): void {
    const ctr = this.localCenter(i);
    const reach = this.cell * (0.9 + lines * 0.22);
    for (let j = 0; j < n; j++) {
      let d = this.shardPool.find((x) => x.style.display === 'none');
      if (!d) {
        if (this.shardPool.length >= 64) return;
        d = h('div', { class: 'cshard' }); this.fxLayer.appendChild(d); this.shardPool.push(d);
      }
      const acc = (seed + j) % 3 === 0;
      d.className = `cshard c${color}${acc ? ' acc' : ''}`;
      d.style.cssText = `display:block;left:${ctr.x}px;top:${ctr.y}px;width:${this.cell * (acc ? 0.16 : 0.26)}px;height:${this.cell * (acc ? 0.16 : 0.2)}px;${acc && tint ? `background:${tint};box-shadow:0 0 6px ${tint};` : ''}`;
      const ang = ((seed * 47 + j * 131) % 360) * (Math.PI / 180);
      const dist = reach * (0.55 + (((seed + 3) * (j + 5)) % 7) / 9);
      const dx = Math.cos(ang) * dist, dy = Math.sin(ang) * dist * 0.8;
      const rot = ((seed + j) % 2 ? 1 : -1) * (120 + ((seed * 29) % 160));
      const a = d.animate([
        { transform: 'translate(-50%,-50%) scale(1) rotate(0deg)', opacity: 1 },
        { transform: `translate(calc(-50% + ${dx * 0.7}px), calc(-50% + ${dy * 0.7 - this.cell * 0.35}px)) scale(1) rotate(${rot * 0.5}deg)`, opacity: 1, offset: 0.45 },
        { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy + this.cell * 0.9}px)) scale(.3) rotate(${rot}deg)`, opacity: 0 },
      ], { duration: 300 + (j % 2) * 60, delay, easing: 'cubic-bezier(.2,.6,.4,1)', fill: 'both' });
      a.finished.catch(() => undefined).then(() => { d!.style.display = 'none'; a.cancel(); });
    }
  }

  /** A short impact nudge of the whole board (6-10 px by lines cleared). Skipped when `off`. */
  nudge(lines: number, off = false): void {
    if (off) return;
    const amp = Math.min(10, 5 + lines * 1.25);
    this.nudgeAnim?.cancel();
    this.nudgeAnim = this.el.animate([
      { translate: '0 0' }, { translate: `${amp * 0.25}px ${amp}px`, offset: 0.22 }, { translate: `${-amp * 0.3}px ${-amp * 0.45}px`, offset: 0.5 },
      { translate: `${amp * 0.12}px ${amp * 0.18}px`, offset: 0.76 }, { translate: '0 0' },
    ], { duration: 120 + lines * 30, easing: 'ease-out' });
  }

  /** Multi-line clear accent: a brief rim glow on the board (stronger for 3+ lines). */
  multiAccent(lines: number): void {
    if (lines < 2) return;
    this.el.classList.remove('multi', 'multi3');
    void this.el.offsetWidth;
    this.el.classList.add(lines >= 3 ? 'multi3' : 'multi');
    window.setTimeout(() => this.el.classList.remove('multi', 'multi3'), 320);
  }

  cellCenter(i: number): { x: number; y: number } {
    const r = this.cells[i].getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }
}

/** One tile in the shared material (tray, drag ghost, tutorial examples). Colour is cosmetic only. */
export function tileEl(color: number, cell: number, glyphs: boolean, at?: { left: number; top: number }): HTMLDivElement {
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
