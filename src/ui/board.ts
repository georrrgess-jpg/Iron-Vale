/**
 * Board + tray renderer (DOM). Tiles: flat face, thin dark outline, narrow top highlight, 2px darker
 * bottom lip, ~15% corner radius; empty sockets darker. Colour is cosmetic; optional glyphs per colour
 * support colour-blind players. Overlays: projected clears, ghost placement, thorns, reserved cells.
 */
import { h } from './dom';
import type { CombatState, Piece } from '../core/types';

export const GLYPH = ['', '◆', '●', '▲', '■'];

export class BoardView {
  el: HTMLDivElement;
  cells: HTMLDivElement[] = [];
  private ghostLayer: HTMLDivElement;
  private lineLayer: HTMLDivElement;
  cell = 40;
  gap = 3;
  pad = 6;

  constructor() {
    this.el = h('div', { class: 'board', role: 'grid', 'aria-label': 'Puzzle board, 8 by 8' });
    for (let i = 0; i < 64; i++) {
      const c = h('div', { class: 'cell', role: 'gridcell' });
      this.cells.push(c);
      this.el.appendChild(c);
    }
    this.lineLayer = h('div', { class: 'board-lines' });
    this.ghostLayer = h('div', { class: 'board-ghost' });
    this.el.append(this.lineLayer, this.ghostLayer);
  }

  get pitch(): number { return this.cell + this.gap; }

  setSize(px: number): void {
    // px = outer board size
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
  }

  /** Point (client coords) to the top-left board index of a piece whose top-left is at (x, y). */
  anchorFromPoint(x: number, y: number): { row: number; col: number } {
    const r = this.el.getBoundingClientRect();
    const col = Math.round((x - r.left - this.pad) / this.pitch);
    const row = Math.round((y - r.top - this.pad) / this.pitch);
    return { row, col };
  }

  clearGhost(): void { this.ghostLayer.replaceChildren(); this.lineLayer.replaceChildren(); this.cells.forEach((c) => c.classList.remove('willclear')); }

  showGhost(cells: number[], valid: boolean, color: number, rows: number[], cols: number[], clearCells: number[]): void {
    this.clearGhost();
    for (const i of cells) {
      const r = Math.floor(i / 8), c = i % 8;
      this.ghostLayer.appendChild(h('div', { class: `ghost ${valid ? 'ok' : 'bad'} c${color}`, style: { left: `${this.pad + c * this.pitch}px`, top: `${this.pad + r * this.pitch}px`, width: `${this.cell}px`, height: `${this.cell}px` } }));
    }
    if (!valid) return;
    for (const i of clearCells) this.cells[i].classList.add('willclear');
    for (const r of rows) this.lineLayer.appendChild(h('div', { class: 'line-mark row', style: { top: `${this.pad + r * this.pitch - 2}px`, height: `${this.cell + 4}px` } }));
    for (const c of cols) this.lineLayer.appendChild(h('div', { class: 'line-mark col', style: { left: `${this.pad + c * this.pitch - 2}px`, width: `${this.cell + 4}px` } }));
  }

  /** Off-board ghost cells (piece partially outside) for the invalid outline. */
  showLooseGhost(row: number, col: number, piece: Piece): void {
    this.clearGhost();
    for (const [dr, dc] of piece.cells) {
      const r = row + dr, c = col + dc;
      if (r < 0 || c < 0 || r > 7 || c > 7) continue;
      this.ghostLayer.appendChild(h('div', { class: `ghost bad c${piece.color}`, style: { left: `${this.pad + c * this.pitch}px`, top: `${this.pad + r * this.pitch}px`, width: `${this.cell}px`, height: `${this.cell}px` } }));
    }
  }

  cellCenter(i: number): { x: number; y: number } {
    const r = this.cells[i].getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }
}

/** Piece element at an exact cell size (tray uses a scaled-down size). */
export function pieceEl(p: Piece, cell: number, gap: number, glyphs: boolean): HTMLDivElement {
  const rows = Math.max(...p.cells.map(([r]) => r)) + 1;
  const cols = Math.max(...p.cells.map(([, c]) => c)) + 1;
  const el = h('div', { class: 'piece', style: { width: `${cols * cell + (cols - 1) * gap}px`, height: `${rows * cell + (rows - 1) * gap}px` } });
  el.style.setProperty('--cell', `${cell}px`);
  for (const [r, c] of p.cells) {
    el.appendChild(h('div', { class: `tile c${p.color}`, style: { left: `${c * (cell + gap)}px`, top: `${r * (cell + gap)}px`, width: `${cell}px`, height: `${cell}px` } }, glyphs ? GLYPH[p.color] : ''));
  }
  return el;
}

export function pieceDims(p: Piece): { rows: number; cols: number } {
  return { rows: Math.max(...p.cells.map(([r]) => r)) + 1, cols: Math.max(...p.cells.map(([, c]) => c)) + 1 };
}
