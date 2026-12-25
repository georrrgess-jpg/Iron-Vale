/**
 * The clear, drawn on one canvas: light races out of the placed piece along every completed line, each block it reaches
 * swells, flashes and bursts into rendered shards of its element, and the released energy arcs into the Attack / Guard
 * counters. Two, three and four lines, combos and an empty board each add a layer.
 *
 * Every particle is a closed-form function of its age (no integration), so a slow frame skips ahead instead of slowing
 * the fight down. One canvas, one rAF loop that only runs while something is alive, sprites pre-scaled per board size;
 * nothing here touches layout or the DOM tree during play.
 */
import { boardSprites, SHARD_PX } from './board_art';

export interface FxPoint { x: number; y: number }
export interface BurstCell extends FxPoint { color: number; row: number; col: number }
export interface BurstOpts {
  cells: BurstCell[];
  rows: number[];
  cols: number[];
  /** lines completed by the placement (drives the escalation) */
  lines: number;
  /** consecutive placements that cleared something */
  streak: number;
  /** centre of the piece that completed the lines, in grid units */
  origin: { row: number; col: number };
  /** board rect in canvas-host px, and the cell metrics */
  board: { x: number; y: number; size: number };
  cell: number; pitch: number;
  /** width of the canvas host (measured by the board, so a clear never reads layout) */
  width: number;
  /** centre of the counters in host px */
  attack?: FxPoint | null; guard?: FxPoint | null;
  boardClear?: boolean;
  lowFx?: boolean;
  onArrive?: (kind: 'attack' | 'guard', first: boolean) => void;
}

/** glow colour per tile colour id */
const RGB = ['255,255,255', '96,226,255', '255,92,44', '255,170,40', '84,130,255'];
const G = 1500;                    // px/s^2 at a 40 px cell
const TAU = Math.PI * 2;

interface Shard { x: number; y: number; vx: number; vy: number; at: number; life: number; size: number; row: number; f0: number; spin: number }
interface Tile { x: number; y: number; at: number; color: number }
interface Mote { x: number; y: number; cx: number; cy: number; tx: number; ty: number; at: number; life: number; color: number; size: number; kind: 'attack' | 'guard'; hit: boolean }
interface Spark { x: number; y: number; vx: number; vy: number; g: number; at: number; life: number; size: number; color: number; star: boolean }
interface Beam { row: boolean; x: number; y: number; len: number; from: number; at: number; per: number; hot: boolean }
interface Ring { x: number; y: number; r: number; at: number; life: number; rgb: string; w: number; /** shield-glass hexagon instead of a shockwave circle */ hex?: boolean }
interface Arc { pts: number[]; at: number; life: number; rgb: string }

export class BoardFx {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D | null;
  private dpr = 1; private w = 0; private h = 0; private top = 0;
  private raf = 0; private t0 = 0; private end = 0; private closing = false;
  private tiles: Tile[] = []; private shards: Shard[] = []; private motes: Mote[] = []; private sparks: Spark[] = [];
  private beams: Beam[] = []; private rings: Ring[] = []; private arcs: Arc[] = [];
  private flash = { at: 0, peak: 0, x: 0, y: 0, hot: false };
  private box = { x: 0, y: 0, size: 0 };
  private cell = 40; private low = false;
  private arrive: BurstOpts['onArrive']; private arrived = { attack: false, guard: false };
  /** sprites at device size, rebuilt when the cell size changes */
  private cache: { key: string; hot: HTMLCanvasElement[]; glow: HTMLCanvasElement[]; beam: HTMLCanvasElement; ring: Map<string, HTMLCanvasElement> } | null = null;

  constructor(private host: HTMLElement) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'bk-fx';
    this.canvas.setAttribute('aria-hidden', 'true');
    this.canvas.style.display = 'none';
    this.ctx = this.canvas.getContext('2d');
    host.appendChild(this.canvas);
  }

  /** The canvas version is used only when the renders and a 2D context exist. */
  get ready(): boolean { return !!this.ctx && !!boardSprites()?.shards; }
  get busy(): boolean { return this.raf !== 0; }
  destroy(): void { cancelAnimationFrame(this.raf); this.raf = 0; this.canvas.remove(); }

  /** Allocate the canvas and pre-scale the sprites ahead of the first clear (called when idle). */
  warm(width: number, top: number, height: number, cell: number): void {
    if (!this.ready || this.raf) return;
    this.fit(width, top, height, false);
    this.sprites(cell);
  }

  private fit(width: number, top: number, height: number, low: boolean): void {
    const dpr = low ? 1 : Math.min(1.5, window.devicePixelRatio || 1); // everything here moves fast or glows: 1.5 looks the same as 3 and fills a quarter of the pixels
    const W = Math.max(1, Math.round(width * dpr)), H = Math.max(1, Math.round(height * dpr));
    if (this.canvas.width !== W || this.canvas.height !== H) { this.canvas.width = W; this.canvas.height = H; }
    if (this.w !== width || this.h !== height || this.top !== top) {
      Object.assign(this.canvas.style, { width: `${width}px`, height: `${height}px`, top: `${top}px` });
    }
    this.dpr = dpr; this.w = width; this.h = height; this.top = top;
  }

  private sprites(cell: number): NonNullable<BoardFx['cache']> {
    const px = Math.max(8, Math.round(cell * this.dpr * 1.25));
    const key = `${px}`;
    if (this.cache?.key === key) return this.cache;
    const art = boardSprites()!;
    const mk = (w: number, h: number, draw: (c: CanvasRenderingContext2D) => void): HTMLCanvasElement => {
      const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); if (x) draw(x); return c;
    };
    const hot = [0, 1, 2, 3, 4].map((i) => mk(px, px, (x) => { const im = art.hot[i || 1]; if (im) { x.imageSmoothingQuality = 'high'; x.drawImage(im, 0, 0, px, px); } }));
    const glow = RGB.map((rgb, i) => mk(64, 64, (x) => {
      const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
      g.addColorStop(0, `rgba(255,255,255,${i ? 0.95 : 1})`); g.addColorStop(0.18, `rgba(${rgb},.85)`); g.addColorStop(0.5, `rgba(${rgb},.28)`); g.addColorStop(1, `rgba(${rgb},0)`);
      x.fillStyle = g; x.fillRect(0, 0, 64, 64);
    }));
    // a comet: bright head at the right, long soft tail, tapered across
    const beam = mk(256, 64, (x) => {
      const g = x.createLinearGradient(0, 0, 256, 0);
      g.addColorStop(0, 'rgba(120,220,255,0)'); g.addColorStop(0.6, 'rgba(150,232,255,.35)'); g.addColorStop(0.88, 'rgba(230,250,255,.95)'); g.addColorStop(0.94, '#fff'); g.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = g; x.fillRect(0, 0, 256, 64);
      x.globalCompositeOperation = 'destination-in';
      const v = x.createLinearGradient(0, 0, 0, 64);
      v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(0.3, 'rgba(0,0,0,.55)'); v.addColorStop(0.5, '#000'); v.addColorStop(0.7, 'rgba(0,0,0,.55)'); v.addColorStop(1, 'rgba(0,0,0,0)');
      x.fillStyle = v; x.fillRect(0, 0, 256, 64);
    });
    // a pressure wave: soft inside, a bright crest, a crisp outer edge
    const ring = new Map(['120,224,255', '255,150,90', '140,228,255', '255,255,255'].map((rgb) => [rgb, mk(256, 256, (x) => {
      const g = x.createRadialGradient(128, 128, 0, 128, 128, 128);
      g.addColorStop(0.5, `rgba(${rgb},0)`); g.addColorStop(0.8, `rgba(${rgb},.22)`); g.addColorStop(0.92, `rgba(${rgb},.85)`); g.addColorStop(0.955, '#fff'); g.addColorStop(0.985, `rgba(${rgb},.5)`); g.addColorStop(1, `rgba(${rgb},0)`);
      x.fillStyle = g; x.fillRect(0, 0, 256, 256);
    })]));
    this.cache = { key, hot, glow, beam, ring };
    return this.cache;
  }

  /** Launch a clear. Draws its first frame synchronously, so the committed (already empty) sockets never flash through. */
  burst(o: BurstOpts): number {
    if (!this.ready || !o.cells.length) return 0;
    const now = performance.now();
    const fresh = !this.raf;
    if (fresh) { this.clearAll(); this.t0 = now; }
    const base = now - this.t0;
    this.low = !!o.lowFx; this.cell = o.cell; this.box = o.board; this.arrive = o.onArrive; this.arrived = { attack: false, guard: false };
    const tops = [o.board.y - o.cell * 1.3, ...(o.attack ? [o.attack.y - 26] : []), ...(o.guard ? [o.guard.y - 26] : [])];
    const top = Math.max(0, Math.floor(Math.min(...tops)));
    const W = o.width;
    this.fit(W, top, Math.ceil(o.board.y + o.board.size + o.cell * 2.4 - top), this.low);
    this.canvas.style.display = 'block';
    this.sprites(o.cell);

    const S = o.cell / 40, tier = o.boardClear ? 5 : Math.min(4, o.lines), rand = Math.random;
    // the light leaves the placed piece and runs outward; bigger clears travel a touch slower so each block is felt
    const per = tier >= 3 ? 27 : 23, lead = 34;
    const reach = (r: number, c: number): number => {
      let d = Infinity;
      if (o.rows.includes(r)) d = Math.min(d, Math.abs(c - o.origin.col));
      if (o.cols.includes(c)) d = Math.min(d, Math.abs(r - o.origin.row));
      if (!Number.isFinite(d)) d = Math.hypot(r - o.origin.row, c - o.origin.col);
      return lead + d * per;
    };
    const cx = (c: number) => o.board.x + c * o.pitch, cy = (r: number) => o.board.y + r * o.pitch;
    const x0 = o.cells[0].x - o.cells[0].col * o.pitch - cx(0), y0 = o.cells[0].y - o.cells[0].row * o.pitch - cy(0);
    if (!this.low) {
      for (const r of o.rows) this.beams.push({ row: true, x: cx(0) + x0, y: cy(r) + y0, len: 7 * o.pitch, from: o.origin.col * o.pitch, at: base, per: per / o.pitch, hot: tier >= 3 });
      for (const c of o.cols) this.beams.push({ row: false, x: cx(c) + x0, y: cy(0) + y0, len: 7 * o.pitch, from: o.origin.row * o.pitch, at: base, per: per / o.pitch, hot: tier >= 3 });
    }
    const perCell = this.low ? 1 : o.cells.length > 34 ? 4 : o.cells.length > 20 ? 5 : 6 + Math.min(2, tier - 1);
    let last = 0;
    o.cells.forEach((k, n) => {
      const at = base + reach(k.row, k.col);
      last = Math.max(last, at);
      this.tiles.push({ x: k.x, y: k.y, at, color: k.color });
      // shards leave along the light's direction, fanned out and upward, then fall
      const dx = k.col - o.origin.col, dy = k.row - o.origin.row, dl = Math.hypot(dx, dy) || 1;
      for (let j = 0; j < perCell; j++) {
        const a = rand() * TAU, v = (130 + rand() * 200 + tier * 16) * S;
        this.shards.push({
          x: k.x + Math.cos(a) * o.cell * 0.2, y: k.y + Math.sin(a) * o.cell * 0.2,
          vx: Math.cos(a) * v + (dx / dl) * 70 * S, vy: Math.sin(a) * v * 0.8 - (120 + rand() * 130) * S + (dy / dl) * 40 * S,
          at, life: 470 + rand() * 300, size: o.cell * (j < 2 ? 0.8 + rand() * 0.3 : 0.34 + rand() * 0.3),
          row: (k.color - 1) * 3 + Math.floor(rand() * 3), f0: Math.floor(rand() * 8), spin: (rand() < 0.5 ? -1 : 1) * (0.012 + rand() * 0.018),
        });
      }
      if (this.low) return;
      // the element's own accent
      if (k.color === 2) for (let j = 0; j < 2; j++) this.sparks.push({ x: k.x + (rand() - 0.5) * o.cell * 0.7, y: k.y, vx: (rand() - 0.5) * 60 * S, vy: -(60 + rand() * 90) * S, g: -90 * S, at: at + rand() * 60, life: 420 + rand() * 260, size: (2 + rand() * 2.4) * S, color: 2, star: false });
      else if (k.color === 1) this.sparks.push({ x: k.x + (rand() - 0.5) * o.cell * 0.8, y: k.y + (rand() - 0.5) * o.cell * 0.8, vx: 0, vy: 14 * S, g: 0, at: at + 40 + rand() * 90, life: 360, size: (6 + rand() * 6) * S, color: 1, star: true });
      else if (k.color === 3) this.arcs.push({ pts: this.bolt(k.x, k.y, o.cell * (0.9 + rand() * 0.5)), at, life: 120, rgb: RGB[3] });
      else if (n % 2 === 0) this.rings.push({ x: k.x, y: k.y, r: o.cell * 0.95, at, life: 240, rgb: '130,172,255', w: 4 * S, hex: true });
    });

    // energy: one mote per block (capped) to Attack, a share to Guard when the clear added some
    const cap = this.low ? 4 : Math.min(26, 8 + o.lines * 6);
    const step = Math.max(1, o.cells.length / cap);
    for (let q = 0, n = 0; q < o.cells.length; q += step, n++) {
      const k = o.cells[Math.floor(q)];
      const toGuard = !!o.guard && (!o.attack || n % 3 === 2);
      const t = toGuard ? o.guard : o.attack;
      if (!t) break;
      const at = base + reach(k.row, k.col) + 12;
      const side = n % 2 ? 1 : -1;
      this.motes.push({ x: k.x, y: k.y, cx: k.x + side * (26 + rand() * 46) * S, cy: k.y + (rand() * 0.3 - 0.1) * Math.abs(t.y - k.y) - 10, tx: t.x, ty: t.y, at, life: 290 + rand() * 80, color: k.color, size: (15 + rand() * 6) * S, kind: toGuard ? 'guard' : 'attack', hit: false });
    }

    // escalation
    const mx = o.cells.reduce((s, k) => s + k.x, 0) / o.cells.length, my = o.cells.reduce((s, k) => s + k.y, 0) / o.cells.length;
    if (!this.low) {
      const add = (d: number, r: number, rgb: string, w: number, life: number) => this.rings.push({ x: mx, y: my, r, at: base + d, life, rgb, w });
      if (tier >= 2) add(lead + 40, o.board.size * (tier >= 4 ? 0.85 : 0.6), tier >= 3 ? '255,150,90' : '120,224,255', (tier >= 3 ? 7 : 5) * S, 420 + tier * 30);
      if (tier >= 4) add(lead + 140, o.board.size * 0.7, '140,228,255', 6 * S, 480);
      if (o.boardClear) { add(lead + 260, o.board.size, '255,255,255', 9 * S, 620); this.flash = { at: base + lead + 120, peak: 0.6, x: o.board.x + o.board.size / 2, y: o.board.y + o.board.size / 2, hot: false }; }
      else if (tier >= 3) this.flash = { at: base + lead + 30, peak: tier >= 4 ? 0.62 : 0.55, x: mx, y: my, hot: tier < 4 };
      const extra = (tier >= 3 ? (tier - 2) * 12 : 0) + Math.min(5, Math.max(0, o.streak - 1)) * 4 + (o.boardClear ? 26 : 0);
      for (let j = 0; j < extra; j++) {
        const a = rand() * TAU, v = (90 + rand() * 260) * S;
        this.sparks.push({ x: mx + Math.cos(a) * 20 * S, y: my + Math.sin(a) * 20 * S, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60 * S, g: 160 * S, at: base + lead + 60 + rand() * 120, life: 480 + rand() * 340, size: (6 + rand() * 9) * S, color: j % 3 === 0 ? 0 : tier >= 3 || o.streak >= 3 ? 2 : 1, star: j % 2 === 0 });
      }
    }
    this.end = Math.max(this.end, last + 760, ...this.motes.map((m) => m.at + m.life + 160), ...this.rings.map((r) => r.at + r.life));
    this.frame(now);
    if (fresh) this.raf = requestAnimationFrame(this.loop);
    return last - base;
  }

  private bolt(x: number, y: number, len: number): number[] {
    const a = Math.random() * TAU, pts = [x, y];
    for (let i = 1; i <= 4; i++) { const d = (len * i) / 4, j = (Math.random() - 0.5) * len * 0.42; pts.push(x + Math.cos(a) * d - Math.sin(a) * j, y + Math.sin(a) * d + Math.cos(a) * j); }
    return pts;
  }

  private clearAll(): void {
    for (const l of [this.tiles, this.shards, this.motes, this.sparks, this.beams, this.rings, this.arcs]) l.length = 0;
    this.flash.peak = 0; this.end = 0; this.closing = false;
  }

  private loop = (now: number): void => {
    this.raf = 0;
    if (!this.canvas.isConnected) { this.clearAll(); return; }
    // a timing prompt has opened: CSS fades the canvas out, and the loop ends with it so the sweep has every frame to itself
    if (!this.closing && this.host.parentElement?.classList.contains('timing-live')) { this.closing = true; this.end = Math.min(this.end, now - this.t0 + 130); }
    if (now - this.t0 >= this.end) { this.clearAll(); this.ctx?.clearRect(0, 0, this.canvas.width, this.canvas.height); this.canvas.style.display = 'none'; return; }
    this.frame(now);
    this.raf = requestAnimationFrame(this.loop);
  };

  private frame(now: number): void {
    const c = this.ctx, cache = this.cache, art = boardSprites();
    if (!c || !cache || !art) return;
    const t = now - this.t0, d = this.dpr, cell = this.cell;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
    c.clearRect(0, 0, this.canvas.width, this.canvas.height);
    c.setTransform(d, 0, 0, d, 0, -this.top * d);

    // blocks still waiting for the light, swelling as it arrives
    for (const q of this.tiles) {
      const u = t - q.at;
      if (u >= 62) continue;
      const k = u < -70 ? 0 : u < 0 ? (u + 70) / 70 : 1;
      const sc = u < 0 ? 1 + 0.12 * k * k : 1.12 + 0.2 * (u / 62);
      const s = cell * sc;
      c.globalAlpha = u < 0 ? 1 : 1 - u / 62;
      c.drawImage(cache.hot[q.color] ?? cache.hot[1], q.x - s / 2, q.y - s / 2, s, s);
    }
    // shards: rendered tumble frames under gravity
    const gr = G * (cell / 40), sheet = art.shards;
    if (sheet) for (const s of this.shards) {
      const u = t - s.at;
      if (u < 0 || u >= s.life) continue;
      const e = u / 1000, drag = (1 - Math.exp(-2.2 * e)) / 2.2;
      const x = s.x + s.vx * drag, y = s.y + s.vy * drag + 0.5 * gr * e * e;
      const f = ((s.f0 + Math.floor(u * Math.abs(s.spin) * 1.1) * (s.spin < 0 ? 7 : 1)) % 8 + 8) % 8;
      const left = 1 - u / s.life, z = s.size * (0.72 + 0.28 * Math.min(1, u / 70)) * (left < 0.3 ? 0.5 + left / 0.6 : 1);
      c.globalAlpha = left < 0.25 ? left * 4 : 1;
      c.drawImage(sheet, f * SHARD_PX, s.row * SHARD_PX, SHARD_PX, SHARD_PX, x - z / 2, y - z / 2, z, z);
    }

    c.globalCompositeOperation = 'lighter';
    // the running light: two comets leave the piece, with a thin hot core along the line
    for (const b of this.beams) {
      const u = t - b.at, dist = u / b.per, done = Math.max(b.from, b.len - b.from) + cell * 2.6;
      if (dist > done + cell * 2) continue;
      const len = cell * (b.hot ? 4 : 3.2), th = cell * (b.hot ? 1.5 : 1.15);
      const fade = Math.max(0, 1 - Math.max(0, dist - done + cell * 2) / (cell * 3));
      c.save();
      c.translate(b.x, b.y);
      if (!b.row) c.rotate(Math.PI / 2);
      c.beginPath(); c.rect(-cell * 0.62, -cell * 0.75, b.len + cell * 1.24, cell * 1.5); c.clip();
      const core = Math.min(1, u / 60) * Math.max(0, 1 - u / 330);
      if (core > 0) { c.globalAlpha = core * 0.8; c.fillStyle = b.hot ? 'rgba(255,190,150,1)' : 'rgba(170,236,255,1)'; const a0 = Math.max(-cell / 2, b.from - dist), a1 = Math.min(b.len + cell / 2, b.from + dist); c.fillRect(a0, -cell * 0.05, a1 - a0, cell * 0.1); c.globalAlpha = core * 0.22; c.fillRect(a0, -cell * 0.5, a1 - a0, cell); }
      c.globalAlpha = fade;
      c.drawImage(cache.beam, b.from + dist - len * 0.94, -th / 2, len, th);
      c.scale(-1, 1);
      c.drawImage(cache.beam, -b.from + dist - len * 0.94, -th / 2, len, th);
      c.restore();
    }
    // the burst light of each block
    for (const q of this.tiles) {
      const u = t - q.at;
      if (u < -40 || u > 230) continue;
      const k = u < 0 ? (u + 40) / 40 : 1 - u / 230, s = cell * (1.5 + (u > 0 ? u / 200 : 0));
      c.globalAlpha = k * (u < 30 ? 0.95 : 0.7);
      c.drawImage(cache.glow[q.color] ?? cache.glow[0], q.x - s / 2, q.y - s / 2, s, s);
    }
    for (const r of this.rings) {
      const u = (t - r.at) / r.life;
      if (u < 0 || u >= 1) continue;
      const e = 1 - (1 - u) ** 3;
      const wave = r.hex ? undefined : cache.ring.get(r.rgb);
      if (wave) { const q = r.r * (0.12 + 0.88 * e); c.globalAlpha = (1 - u) ** 1.4; c.drawImage(wave, r.x - q, r.y - q, q * 2, q * 2); continue; }
      c.globalAlpha = (1 - u) * 0.9; c.lineWidth = Math.max(0.5, r.w * (1 - u * 0.8)); c.strokeStyle = `rgb(${r.rgb})`;
      c.beginPath();
      if (r.hex) { for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU + Math.PI / 6, q = r.r * (0.35 + 0.65 * e); c.lineTo(r.x + Math.cos(a) * q, r.y + Math.sin(a) * q); } c.closePath(); } else c.arc(r.x, r.y, r.r * e + 1, 0, TAU);
      c.stroke();
    }
    for (const a of this.arcs) {
      const u = (t - a.at) / a.life;
      if (u < 0 || u >= 1) continue;
      c.globalAlpha = 1 - u; c.lineJoin = 'round';
      c.beginPath(); c.moveTo(a.pts[0], a.pts[1]); for (let i = 2; i < a.pts.length; i += 2) c.lineTo(a.pts[i], a.pts[i + 1]);
      c.strokeStyle = `rgba(${a.rgb},.8)`; c.lineWidth = cell * 0.11; c.stroke(); c.strokeStyle = '#fff'; c.lineWidth = cell * 0.04; c.stroke();
    }
    for (const s of this.sparks) {
      const u = t - s.at;
      if (u < 0 || u >= s.life) continue;
      const e = u / 1000, k = 1 - u / s.life, drag = (1 - Math.exp(-3 * e)) / 3;
      const x = s.x + s.vx * drag, y = s.y + s.vy * drag + 0.5 * s.g * e * e;
      c.globalAlpha = Math.min(1, k * 1.8);
      if (s.star) {
        const z = s.size * (0.4 + Math.sin(Math.min(1, u / (s.life * 0.5)) * Math.PI * 0.5) * 0.6) * (0.5 + k * 0.5);
        c.fillStyle = s.color ? `rgb(${RGB[s.color]})` : '#fff';
        c.beginPath(); c.moveTo(x, y - z); c.lineTo(x + z * 0.16, y - z * 0.16); c.lineTo(x + z, y); c.lineTo(x + z * 0.16, y + z * 0.16); c.lineTo(x, y + z); c.lineTo(x - z * 0.16, y + z * 0.16); c.lineTo(x - z, y); c.lineTo(x - z * 0.16, y - z * 0.16); c.closePath(); c.fill();
      } else { const z = s.size * 3; c.drawImage(cache.glow[s.color], x - z / 2, y - z / 2, z, z); }
    }
    // energy on its way to the counters: a hot head with a short ribbon
    for (const m of this.motes) {
      const u = (t - m.at) / m.life;
      if (u < 0) continue;
      if (u >= 1) {
        if (!m.hit) { m.hit = true; const first = !this.arrived[m.kind]; this.arrived[m.kind] = true; this.arrive?.(m.kind, first); }
        const k = (t - m.at - m.life) / 150;
        if (k < 1) { const z = m.size * (2 + k * 2.4); c.globalAlpha = (1 - k) * 0.7; c.drawImage(cache.glow[m.color], m.tx - z / 2, m.ty - z / 2, z, z); }
        continue;
      }
      const tail = this.low ? 1 : 6;
      for (let j = 0; j < tail; j++) {
        const v = u - j * 0.032;
        if (v < 0) break;
        const e = v * v * (1.6 - 0.6 * v), i = 1 - e;
        const x = i * i * m.x + 2 * i * e * m.cx + e * e * m.tx, y = i * i * m.y + 2 * i * e * m.cy + e * e * m.ty;
        const z = m.size * (j ? 1.5 * (1 - j / tail) : 2) * (0.7 + 0.3 * Math.min(1, u * 5));
        c.globalAlpha = j ? 0.5 * (1 - j / tail) : 1;
        c.drawImage(cache.glow[m.color], x - z / 2, y - z / 2, z, z);
      }
    }
    if (this.flash.peak > 0) {
      const u = (t - this.flash.at) / 300;
      if (u >= 0 && u < 1) { c.globalAlpha = this.flash.peak * (u < 0.15 ? u / 0.15 : 1 - (u - 0.15) / 0.85); const z = this.box.size * 1.9; c.drawImage(cache.glow[this.flash.hot ? 2 : 0], this.flash.x - z / 2, this.flash.y - z / 2, z, z); }
    }
    // the light dies away before the canvas ends, so its lower edge is never a visible line
    const fade = Math.min(48, this.h * 0.12), base = this.top + this.h, grad = c.createLinearGradient(0, base - fade, 0, base);
    grad.addColorStop(0, 'rgba(0,0,0,0)'); grad.addColorStop(1, '#000');
    c.globalAlpha = 1; c.globalCompositeOperation = 'destination-out'; c.fillStyle = grad; c.fillRect(0, base - fade, this.w, fade + 1);
    c.globalCompositeOperation = 'source-over';
  }
}
