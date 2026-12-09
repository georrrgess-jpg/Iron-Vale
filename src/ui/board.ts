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
  /** small cross at the centre of an invalid footprint (shape cue, not colour alone) */
  private cross: HTMLDivElement;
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
    this.cross = h('div', { class: 'ghost-x', 'aria-hidden': 'true' });
    this.cross.style.display = 'none';
    this.ghostLayer.appendChild(this.cross);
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
    const r = this.el.getBoundingClientRect();
    return this.el.offsetWidth > 0 ? r.width / this.el.offsetWidth : 1;
  }

  /**
   * Client point -> fractional grid coordinates of a piece whose top-left cell's top-left corner
   * is at (x, y). (0, 0) = exactly on cell (0, 0). Accounts for the board's screen scale.
   */
  gridFromPoint(x: number, y: number): { fx: number; fy: number } {
    const r = this.el.getBoundingClientRect();
    const k = this.el.offsetWidth > 0 ? r.width / this.el.offsetWidth : 1;
    const lx = (x - r.left) / k - this.el.clientLeft;
    const ly = (y - r.top) / k - this.el.clientTop;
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
    this.cross.style.display = 'none';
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
      // broken outline per cell (CSS) plus one small cross at the footprint centre
      if (!cells.length) return;
      const rs = cells.map((i) => Math.floor(i / 8)), cs = cells.map((i) => i % 8);
      const cy = this.pad + ((Math.min(...rs) + Math.max(...rs) + 1) / 2) * this.pitch - this.gap / 2;
      const cx = this.pad + ((Math.min(...cs) + Math.max(...cs) + 1) / 2) * this.pitch - this.gap / 2;
      Object.assign(this.cross.style, { display: '', left: `${cx}px`, top: `${cy}px` });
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
      // above the ghost, clamped inside the board; below it when the ghost touches the top row
      const rs = cells.map((i) => Math.floor(i / 8)), cs = cells.map((i) => i % 8);
      const top = Math.min(...rs), bottom = Math.max(...rs);
      const cx = this.pad + ((Math.min(...cs) + Math.max(...cs) + 1) / 2) * this.pitch - this.gap / 2;
      const below = top === 0;
      const y = below ? this.pad + (bottom + 1) * this.pitch + 2 : this.pad + top * this.pitch - 4;
      this.badge.classList.toggle('below', below);
      this.badge.style.display = '';
      const w = this.badge.offsetWidth || 120;
      const x = Math.min(this.size - w / 2 - 2, Math.max(w / 2 + 2, cx));
      this.badge.style.left = `${x}px`;
      this.badge.style.top = `${y}px`;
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

  /** Decorative clear sweep on pooled overlay tiles (the board state is already committed). */
  flashClear(cells: number[], colorOf: (i: number) => number, rows: number[], dur = 170): void {
    const free = this.fxPool.filter((d) => d.style.display === 'none');
    while (free.length < cells.length) {
      const d = h('div', { class: 'cfx' }); d.style.display = 'none';
      this.fxLayer.appendChild(d); this.fxPool.push(d); free.push(d);
    }
    cells.forEach((i, k) => {
      const d = free[k];
      if (!d) return;
      d.className = `cfx tile c${colorOf(i) || 1}`;
      this.placeCell(d, i);
      const r = Math.floor(i / 8), c = i % 8;
      // directional sweep: rows sweep left->right, columns top->bottom
      const delay = rows.includes(r) ? c * 12 : r * 12;
      const a = d.animate([
        { transform: 'scale(1)', filter: 'brightness(1.6)', opacity: 1 },
        { transform: 'scale(.25)', filter: 'brightness(2.6)', opacity: 0 },
      ], { duration: dur - 40, delay: Math.min(40, delay * 0.4), easing: 'ease-in', fill: 'forwards' });
      a.finished.catch(() => undefined).then(() => { d.style.display = 'none'; a.cancel(); });
    });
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
