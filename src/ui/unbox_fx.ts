/**
 * The light show of the chest opening, on ONE canvas: pooled particles plus timed light shapes (beam, rays, shockwaves,
 * comets, lightning, aurora). Everything is drawn additively from a few pre-rendered sprites, so a full legendary scene
 * costs one canvas layer and no DOM nodes.
 *
 * `rate` scales the particles and shapes together with the choreography clock (a tap speeds the scene up), `hold` freezes
 * them for a hit-stop. A slow device gets fewer particles and a lower resolution; the shapes stay the same.
 */
export type PKind = 'spark' | 'streak' | 'shard' | 'star' | 'ember' | 'smoke';
export interface Burst {
  x: number; y: number; n: number; kind?: PKind; colors?: readonly string[];
  /** speed range in px/s, direction range in degrees (-90 = up), gravity in px/s2, drag per second */
  v?: [number, number]; a?: [number, number]; g?: number; drag?: number;
  life?: [number, number]; size?: [number, number]; spread?: number;
}
/** Draws one frame of a timed shape: `k` runs 0..1 over its life, `t` is the elapsed ms. */
export type Shape = (g: CanvasRenderingContext2D, k: number, t: number) => void;

interface P { on: boolean; kind: PKind; x: number; y: number; vx: number; vy: number; g: number; drag: number; t: number; life: number; size: number; rot: number; vr: number; c: string }
interface S { draw: Shape; t: number; ms: number }

export const rnd = (a: number, b: number) => a + Math.random() * (b - a);
export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const easeOut = (k: number) => 1 - Math.pow(1 - clamp01(k), 3);
export const easeInOut = (k: number) => { const t = clamp01(k); return t * t * (3 - 2 * t); };
/** 0 -> 1 -> 0 envelope with its own attack and release (fractions of the life). */
export const env = (k: number, a: number, r: number) => Math.min(clamp01(k / a), clamp01((1 - k) / r));

const glowCache = new Map<string, HTMLCanvasElement>();
/** Soft round glow with a white-hot heart, 64 px, one per colour. */
export function glow(color: string): HTMLCanvasElement {
  let c = glowCache.get(color);
  if (c) return c;
  c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, '#ffffff'); r.addColorStop(0.16, '#ffffff'); r.addColorStop(0.34, color); r.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  // keep the rim transparent instead of black, so it also works without additive blending
  const d = g.getImageData(0, 0, 64, 64);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
    const q = Math.hypot(x - 31.5, y - 31.5) / 32, i = (y * 64 + x) * 4 + 3;
    d.data[i] = Math.round(255 * Math.pow(clamp01(1 - q), 1.7));
  }
  g.putImageData(d, 0, 0);
  glowCache.set(color, c);
  return c;
}
let smokeSprite: HTMLCanvasElement | null = null;
function smoke(): HTMLCanvasElement {
  if (smokeSprite) return smokeSprite;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d')!, r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(150,180,214,.5)'); r.addColorStop(0.6, 'rgba(110,142,180,.2)'); r.addColorStop(1, 'rgba(90,120,160,0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  return (smokeSprite = c);
}

export class UnboxFx {
  readonly el: HTMLCanvasElement;
  rate = 1;
  /** Called once per frame with the scaled ms (drives the choreography clock). */
  onTick: ((ms: number) => void) | null = null;
  private g: CanvasRenderingContext2D;
  private ps: P[] = [];
  private shapes: S[] = [];
  private raf = 0;
  private last = 0;
  private heldUntil = 0;
  private dpr = 1;
  private dead = false;
  private dirty = false;
  w = 0; h = 0;

  constructor(private low: () => boolean, private still: () => boolean) {
    this.el = document.createElement('canvas');
    this.el.className = 'ub-cv';
    this.el.setAttribute('aria-hidden', 'true');
    this.g = this.el.getContext('2d')!;
    if (typeof ResizeObserver === 'function') { this.ro = new ResizeObserver(() => { this.stale = true; }); this.ro.observe(this.el); }
    this.raf = requestAnimationFrame(this.tick);
  }

  /** The canvas size is watched, never read per frame. */
  private ro: ResizeObserver | null = null;
  private stale = true;
  private wasLow = false;

  /** Match the backing store to the element (resolution capped: glow does not need the full pixel density). */
  fit(): void {
    const w = this.el.clientWidth, h = this.el.clientHeight, d = Math.min(this.low() ? 1 : 1.5, window.devicePixelRatio || 1);
    if (!w || !h || (w === this.w && h === this.h && d === this.dpr)) return;
    this.w = w; this.h = h; this.dpr = d;
    this.el.width = Math.round(w * d); this.el.height = Math.round(h * d);
  }

  /** Freeze every particle and shape (and the clock) for `ms` of real time. */
  hold(ms: number): void { this.heldUntil = Math.max(this.heldUntil, performance.now() + ms); }
  get held(): boolean { return performance.now() < this.heldUntil; }

  shape(ms: number, draw: Shape): S { const s = { draw, t: 0, ms }; if (!this.still()) this.shapes.push(s); return s; }
  /** Let a running shape end over `ms` (used for the open-ended ones: aurora, rays). */
  end(s: S | null, ms = 300): void { if (s && s.t < s.ms) { s.t = Math.max(s.t, 0); s.ms = Math.min(s.ms, s.t + ms); } }
  get live(): number { return this.ps.reduce((n, p) => n + (p.on ? 1 : 0), 0); }

  burst(b: Burst): void {
    if (this.still()) return;
    const low = this.low(), cap = low ? 90 : 420, n = low ? Math.ceil(b.n * 0.4) : b.n;
    const [v0, v1] = b.v ?? [120, 420], [a0, a1] = b.a ?? [0, 360], [l0, l1] = b.life ?? [450, 900], [s0, s1] = b.size ?? [6, 14];
    const cs = b.colors ?? ['#9fe8ff'], sp = b.spread ?? 0;
    for (let i = 0; i < n; i++) {
      let p = this.ps.find((q) => !q.on);
      if (!p) { if (this.ps.length >= cap) return; p = {} as P; this.ps.push(p); }
      const a = (rnd(a0, a1) * Math.PI) / 180, v = rnd(v0, v1);
      Object.assign(p, { on: true, kind: b.kind ?? 'spark', x: b.x + rnd(-sp, sp), y: b.y + rnd(-sp, sp) * 0.4, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: b.g ?? 0, drag: b.drag ?? 2.4,
        t: 0, life: rnd(l0, l1), size: rnd(s0, s1), rot: rnd(0, 6.28), vr: rnd(-9, 9), c: cs[(Math.random() * cs.length) | 0] } satisfies P);
    }
  }

  /** Expanding shockwave: a bright thin front with a soft wake. */
  ring(x: number, y: number, r0: number, r1: number, ms: number, color: string, width = 16, squash = 1): void {
    this.shape(ms, (g, k) => {
      const e = easeOut(k), r = r0 + (r1 - r0) * e, a = Math.pow(1 - k, 1.4);
      g.save(); g.translate(x, y); g.scale(1, squash);
      g.strokeStyle = color;
      g.globalAlpha = a * 0.28; g.lineWidth = width * (1.4 + e); g.beginPath(); g.arc(0, 0, Math.max(1, r - width * 0.6), 0, 7); g.stroke();
      g.globalAlpha = a * 0.75; g.lineWidth = width * 0.4 * (1 - k * 0.6); g.beginPath(); g.arc(0, 0, r, 0, 7); g.stroke();
      g.strokeStyle = '#fff'; g.globalAlpha = a; g.lineWidth = Math.max(1, width * 0.14); g.beginPath(); g.arc(0, 0, r + 1, 0, 7); g.stroke();
      g.restore();
    });
  }

  /** A quick flash of light at a point. */
  flare(x: number, y: number, r: number, ms: number, color: string, alpha = 1): void {
    this.shape(ms, (g, k) => { const s = r * (0.5 + 0.9 * easeOut(k)); g.globalAlpha = alpha * Math.pow(1 - k, 1.5); g.drawImage(glow(color), x - s, y - s, s * 2, s * 2); });
  }

  /** Jagged lightning from a point; flickers and dies. */
  bolt(x: number, y: number, ang: number, len: number, ms: number, color: string, width = 3): void {
    const mk = () => { const pts: [number, number][] = [[x, y]]; const n = 9; for (let i = 1; i <= n; i++) { const d = (len * i) / n, o = rnd(-1, 1) * len * 0.075 * (i < n ? 1 : 0.4); pts.push([x + Math.cos(ang) * d - Math.sin(ang) * o, y + Math.sin(ang) * d + Math.cos(ang) * o]); } return pts; };
    let pts = mk(), re = 0;
    this.shape(ms, (g, k, t) => {
      if (t - re > 55) { re = t; pts = mk(); }
      const line = (w: number, c: string, a: number) => { g.strokeStyle = c; g.lineWidth = w; g.globalAlpha = a * (1 - k) * (Math.random() > 0.2 ? 1 : 0.3); g.beginPath(); pts.forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py))); g.stroke(); };
      g.lineJoin = 'round'; g.lineCap = 'round';
      line(width * 5, color, 0.22); line(width * 2.2, color, 0.7); line(width * 0.8, '#fff', 1);
    });
  }

  private tick = (now: number): void => {
    if (this.dead) return;
    this.raf = requestAnimationFrame(this.tick);
    const raw = this.last ? now - this.last : 16;
    this.last = now;
    if (now < this.heldUntil) return;
    const dt = raw * this.rate;
    this.onTick?.(dt);
    if (this.dead) return;
    const g = this.g, step = Math.min(dt, 60 * Math.max(1, this.rate)), sec = step / 1000;
    if (!this.shapes.length && !this.ps.some((p) => p.on)) {
      if (this.dirty) { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, this.el.width, this.el.height); this.dirty = false; }
      return;
    }
    const low = this.low();
    if (this.stale || low !== this.wasLow) { this.stale = !this.ro; this.wasLow = low; this.fit(); }
    this.dirty = true;
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, this.el.width, this.el.height);
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.globalCompositeOperation = 'lighter';
    for (const s of this.shapes) { s.t += dt; if (s.t >= 0 && s.t < s.ms) { g.globalAlpha = 1; s.draw(g, clamp01(s.t / s.ms), s.t); } }
    this.shapes = this.shapes.filter((s) => s.t < s.ms);
    for (const p of this.ps) {
      if (!p.on) continue;
      p.t += step;
      const k = p.t / p.life;
      if (k >= 1) { p.on = false; continue; }
      const f = Math.exp(-p.drag * sec);
      p.vx *= f; p.vy = p.vy * f + p.g * sec; p.x += p.vx * sec; p.y += p.vy * sec; p.rot += p.vr * sec;
      this.particle(g, p, k);
    }
    g.globalAlpha = 1;
  };

  private particle(g: CanvasRenderingContext2D, p: P, k: number): void {
    const fade = k < 0.12 ? k / 0.12 : Math.pow(1 - (k - 0.12) / 0.88, 1.2);
    if (p.kind === 'smoke') {
      g.globalCompositeOperation = 'source-over'; g.globalAlpha = fade * 0.7;
      const s = p.size * (1 + k * 2.4); g.drawImage(smoke(), p.x - s, p.y - s * 0.6, s * 2, s * 1.2);
      g.globalCompositeOperation = 'lighter'; return;
    }
    if (p.kind === 'streak') {
      const l = Math.min(46, Math.hypot(p.vx, p.vy) * 0.07) + 3, a = Math.atan2(p.vy, p.vx);
      g.globalAlpha = fade; g.lineCap = 'round';
      const x2 = p.x - Math.cos(a) * l, y2 = p.y - Math.sin(a) * l;
      g.strokeStyle = p.c; g.lineWidth = p.size * 0.42; g.beginPath(); g.moveTo(x2, y2); g.lineTo(p.x, p.y); g.stroke();
      g.strokeStyle = '#fff'; g.lineWidth = p.size * 0.16; g.beginPath(); g.moveTo((x2 + p.x) / 2, (y2 + p.y) / 2); g.lineTo(p.x, p.y); g.stroke();
      return;
    }
    if (p.kind === 'shard') {
      // a cut splinter: two facets, solid (not additive) so it reads as matter, not light
      const s = p.size * (1 - k * 0.35), c = Math.cos(p.rot) * 0.55;
      g.save(); g.globalCompositeOperation = 'source-over'; g.globalAlpha = Math.min(1, fade * 1.6); g.translate(p.x, p.y); g.rotate(p.rot * 0.5);
      g.fillStyle = p.c; g.beginPath(); g.moveTo(0, -s); g.lineTo(s * c, 0); g.lineTo(0, s); g.closePath(); g.fill();
      g.fillStyle = '#ffffff'; g.globalAlpha *= 0.75; g.beginPath(); g.moveTo(0, -s); g.lineTo(-s * c, 0); g.lineTo(0, s); g.closePath(); g.fill();
      g.restore(); return;
    }
    if (p.kind === 'star') {
      const s = p.size * (0.6 + 0.4 * Math.sin(p.t / 60)) * (1 - k * 0.4);
      g.globalAlpha = fade; g.drawImage(glow(p.c), p.x - s, p.y - s, s * 2, s * 2);
      g.fillStyle = '#fff'; g.beginPath();
      g.moveTo(p.x, p.y - s * 1.5); g.lineTo(p.x + s * 0.14, p.y - s * 0.14); g.lineTo(p.x + s * 1.5, p.y); g.lineTo(p.x + s * 0.14, p.y + s * 0.14);
      g.lineTo(p.x, p.y + s * 1.5); g.lineTo(p.x - s * 0.14, p.y + s * 0.14); g.lineTo(p.x - s * 1.5, p.y); g.lineTo(p.x - s * 0.14, p.y - s * 0.14); g.fill();
      return;
    }
    const s = p.size * (p.kind === 'ember' ? 0.75 + 0.25 * Math.sin(p.t / 45 + p.rot) : 1) * (1 - k * 0.5);
    if (p.kind === 'ember') p.vx += Math.sin(p.t / 210 + p.rot) * 1.6;
    g.globalAlpha = fade; g.drawImage(glow(p.c), p.x - s, p.y - s, s * 2, s * 2);
  }

  clear(): void { this.shapes = []; for (const p of this.ps) p.on = false; }
  stop(): void { this.dead = true; this.ro?.disconnect(); cancelAnimationFrame(this.raf); this.clear(); this.el.width = this.el.height = 1; }
}

// ------------------------------------------------------------------ the big shapes
const rgb = (hex: string): [number, number, number] => { const v = parseInt(hex.slice(1), 16); return [v >> 16, (v >> 8) & 255, v & 255]; };
const smooth = (a: number, b: number, v: number) => easeInOut((v - a) / (b - a));
/** A sprite computed per pixel once: `f(u, v)` returns [alpha, whiteness, colour index] for u, v in -1..1. */
function field(w: number, h: number, cols: readonly string[], f: (u: number, v: number) => [number, number, number]): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d')!, d = g.createImageData(w, h), C = cols.map(rgb);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const [a, wh, ci] = f(((x + 0.5) / w) * 2 - 1, ((y + 0.5) / h) * 2 - 1), i = (y * w + x) * 4, q = clamp01(ci) * (C.length - 1), n = Math.min(C.length - 2, Math.floor(q)), m = C.length > 1 ? q - n : 0;
    for (let k = 0; k < 3; k++) { const base = C.length > 1 ? C[n][k] * (1 - m) + C[n + 1][k] * m : C[0][k]; d.data[i + k] = base + (255 - base) * clamp01(wh); }
    d.data[i + 3] = 255 * clamp01(a);
  }
  g.putImageData(d, 0, 0);
  return c;
}

/** The pillar of light out of the open chest: a white-hot core in a soft streaked sheath, with thin blades fanning out. */
export function beam(base: () => { x: number; y: number }, w: number, top: number, cols: readonly string[], twin: boolean): Shape {
  const col = (c: string) => field(96, 96, [c], (u, v) => {
    const f = (v + 1) / 2, wd = 0.34 + 0.3 * (1 - f), x = u / wd, st = 0.78 + 0.22 * Math.sin(u * 41 + Math.sin(u * 17) * 2);
    return [Math.exp(-x * x * 1.6) * st * Math.pow(f, 0.55) * smooth(1, 0.9, f) * smooth(1, 0.8, Math.abs(u)), Math.exp(-x * x * 9) * 0.95 * smooth(0, 0.35, f), 0];
  });
  const A = col(cols[0]), B2 = twin ? col(cols[1]) : A, fan = Array.from({ length: 6 }, (_, i) => ({ a: (i - 2.5) * 0.21 + rnd(-0.05, 0.05), l: rnd(0.55, 0.95), p: rnd(0, 6) }));
  return (g, k, t) => {
    const b = base(), a = env(k, 0.06, 0.6), hh = (b.y - top) * easeOut(clamp01(k / 0.12)) * 1.06, pinch = 1 - 0.5 * easeInOut((k - 0.4) / 0.6);
    const draw = (im: HTMLCanvasElement, dx: number, ang: number, ww: number, l: number, al: number) => { g.save(); g.translate(b.x + dx, b.y + hh * 0.05); g.rotate(ang); g.globalAlpha = a * al; g.drawImage(im, -ww, -hh * l, ww * 2, hh * l); g.restore(); };
    fan.forEach((f, i) => draw(i % 2 ? B2 : A, f.a * w * 0.9, f.a + Math.sin(t / 420 + f.p) * 0.035, w * 0.34, f.l, 0.5));
    const o = twin ? Math.sin(t / 240) * w * 0.32 : 0, fl = 0.92 + 0.08 * Math.sin(t / 27);
    draw(A, -o, 0, w * 1.75 * pinch, 1, (twin ? 0.8 : 1) * fl);
    draw(B2, o, 0, w * (twin ? 1.75 : 0.9) * pinch, 1, (twin ? 0.8 : 1) * fl);
    const s = w * 1.25; g.globalAlpha = a; g.drawImage(glow(cols[0]), b.x - s, b.y - s * 0.42, s * 2, s * 0.84);
  };
}

const fans = new Map<string, HTMLCanvasElement>();
/** One fan of god rays, computed once per colour set. `unbox.ts` asks for both while the chest waits, so the reveal itself never stalls. */
export function rayFan(cols: readonly string[], seed: 1 | 5): HTMLCanvasElement {
  const key = cols.join() + seed; let c = fans.get(key);
  if (!c) {
    c = field(240, 240, cols, (u, v) => {
      const q = Math.hypot(u, v); if (q >= 1) return [0, 0, 0];
      const a = Math.atan2(v, u), n = 0.5 + 0.27 * Math.sin(a * 7 + seed) + 0.2 * Math.sin(a * 12 + seed * 2.3) + 0.16 * Math.sin(a * 19 + seed * 4.1);
      const ray = Math.pow(clamp01(n), 2.3) * Math.pow(1 - q, 1.25), core = Math.exp(-q * q * 26) * 0.8;
      return [clamp01(ray * 1.5 + core), Math.exp(-q * 5.5) * 0.75, 0.5 + 0.5 * Math.sin(a * 4 + seed)];
    });
    fans.set(key, c);
  }
  return c;
}
/** Soft god rays: two fans that turn against each other, hottest behind the card. */
export function sunRays(x: number, y: number, r: number, cols: readonly string[]): Shape {
  const f1 = rayFan(cols, 1), f2 = rayFan(cols, 5);
  return (g, k, t) => {
    const a = env(k, 0.14, 0.2);
    for (const [im, w, s, al] of [[f1, 0.00013, 1, 0.95], [f2, -0.0001, 0.86, 0.75]] as const) { g.save(); g.translate(x, y); g.rotate(t * w); g.globalAlpha = a * al * (0.93 + 0.07 * Math.sin(t / 300)); const q = r * s * (0.8 + 0.2 * easeOut(k * 4)); g.drawImage(im, -q, -q, q * 2, q * 2); g.restore(); }
  };
}

/** Curtains of crimson and cyan that sway across the whole screen. */
export function aurora(w: number, h: number, cols: readonly string[]): Shape {
  // one soft-edged curtain fold: feathered sideways so neighbours blend without seams, long fade up, short glow below
  const strip = (c: string) => field(24, 96, [c], (u, v) => { const f = (v + 1) / 2; return [(1 - Math.abs(u)) * Math.pow(smooth(0, 0.86, f), 1.7) * smooth(1, 0.84, f), 0.35 * smooth(0.6, 0.86, f), 0]; });
  const S = cols.map(strip);
  return (g, k, t) => {
    const a = env(k, 0.12, 0.2), sx = 13;
    for (let b = 0; b < 4; b++) {
      const base = h * (0.24 + b * 0.17), len = h * (0.34 - b * 0.03), s = S[b % S.length], sp = t * (0.00034 + b * 0.00009) * (b % 2 ? -1 : 1);
      for (let x = -sx; x < w + sx; x += sx) {
        const u = x / w, y = base + Math.sin(u * 4.4 + sp * 2.2 + b) * h * 0.06 + Math.sin(u * 9.7 - sp * 3.1 + b * 2) * h * 0.022;
        const i = 0.5 + 0.5 * Math.sin(u * 13 + sp * 5 + b * 1.7) * Math.sin(u * 5.3 - sp * 2 + b);
        g.globalAlpha = a * (0.16 + 0.5 * i); g.drawImage(s, x - sx, y - len, sx * 2, len);
      }
    }
  };
}
