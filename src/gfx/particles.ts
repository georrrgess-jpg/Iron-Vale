/** CPU-simulated particle pool drawn in one instanced call. Shapes live in shaders.ts (PART_FS). */
import type { GL, RGB } from './gl';

export const K = { glow: 0, streak: 1, shard: 2, ring: 3, leaf: 4, smoke: 5, glint: 6, slash: 7, beam: 8, shield: 9, rune: 10, dot: 11, gull: 12, flame: 13, flat: 14, spike: 15 } as const;

export interface Part {
  kind: number;
  x: number; y: number;
  vx: number; vy: number;
  /** gravity (px/s^2, y down) and velocity damping per second */
  g: number; drag: number;
  /** half size at birth and at death */
  w: number; h: number; w1: number; h1: number;
  rot: number; vr: number;
  life: number; age: number;
  col: RGB; a: number;
  /** 0 paints over, 1 is pure light */
  add: number;
  seed: number;
  /** fade-in share of the life, and where the fade-out starts */
  fin: number; out: number;
  /** turn (and stretch by this many seconds) along the velocity */
  align: number;
  /** sideways flutter in px/s */
  sway: number;
  /** bounce height of the floor (0 = none) */
  floor: number;
  /** drawn behind the fighters */
  back: boolean;
  /** ease of the size change: 1 linear, lower = fast start */
  ease: number;
}
type Spec = Partial<Part> & { kind: number; x: number; y: number };

const FLOATS = 13;
export const rnd = (a: number, b: number) => a + Math.random() * (b - a);

export class Particles {
  readonly list: Part[] = [];
  /** hard cap, lowered by the adaptive quality */
  max = 340;
  private buf: Float32Array<ArrayBuffer>;
  private vbo: WebGLBuffer;
  private vao: WebGLVertexArrayObject;
  constructor(private gl: GL) {
    this.buf = new Float32Array(400 * FLOATS);
    this.vbo = gl.createBuffer()!;
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, this.buf.byteLength, gl.DYNAMIC_DRAW);
    for (const [i, n, o] of [[0, 4, 0], [1, 4, 4], [2, 4, 8], [3, 1, 12]]) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, n, gl.FLOAT, false, FLOATS * 4, o * 4);
      gl.vertexAttribDivisor(i, 1);
    }
    gl.bindVertexArray(null);
  }

  /** `delay` seconds pass before the particle is seen. */
  add(s: Spec, delay = 0): Part | null {
    if (this.list.length >= this.max) return null;
    const w = s.w ?? 4, h = s.h ?? w;
    const p: Part = { vx: 0, vy: 0, g: 0, drag: 0, w1: s.w1 ?? w, h1: s.h1 ?? (s.w1 !== undefined ? (s.w1 * h) / w : h), rot: 0, vr: 0, life: 0.5, col: [1, 1, 1], a: 1, add: 1, seed: Math.random(), fin: 0.06, out: 0.5, align: 0, sway: 0, floor: 0, back: false, ease: 1, ...s, w, h, age: -delay };
    this.list.push(p);
    return p;
  }
  clear(): void { this.list.length = 0; }

  update(dt: number): void {
    const L = this.list;
    let n = 0;
    for (let i = 0; i < L.length; i++) {
      const p = L[i];
      p.age += dt;
      if (p.age >= p.life) continue;
      if (p.age > 0) {
        const d = Math.exp(-p.drag * dt);
        p.vy += p.g * dt;
        p.vx *= d; p.vy *= d;
        p.x += (p.vx + (p.sway ? Math.sin(p.age * 2.3 + p.seed * 40) * p.sway : 0)) * dt;
        p.y += p.vy * dt;
        p.rot += p.vr * dt;
        if (p.floor && p.y > p.floor && p.vy > 0) { p.y = p.floor; p.vy *= -0.38; p.vx *= 0.6; p.vr *= 0.5; }
      }
      L[n++] = p;
    }
    L.length = n;
  }

  /** Upload one layer; call draw() with the particle program bound. */
  draw(back: boolean): void {
    const b = this.buf;
    let n = 0;
    for (const p of this.list) {
      if (p.back !== back || p.age < 0 || n >= 400) continue;
      const t = p.age / p.life, e = p.ease === 1 ? t : 1 - Math.pow(1 - t, 1 / p.ease);
      let w = p.w + (p.w1 - p.w) * e, rot = p.rot;
      const h = p.h + (p.h1 - p.h) * e;
      if (p.align) { rot = Math.atan2(p.vy, p.vx); w += Math.hypot(p.vx, p.vy) * p.align * 0.5; }
      const a = p.a * Math.min(1, p.fin > 0 ? t / p.fin : 1) * (t > p.out ? 1 - (t - p.out) / (1 - p.out) : 1);
      if (a <= 0.003) continue;
      const o = n * FLOATS;
      b[o] = p.x; b[o + 1] = p.y; b[o + 2] = w; b[o + 3] = h;
      b[o + 4] = rot; b[o + 5] = p.kind; b[o + 6] = t; b[o + 7] = p.seed;
      b[o + 8] = p.col[0]; b[o + 9] = p.col[1]; b[o + 10] = p.col[2]; b[o + 11] = a; b[o + 12] = p.add;
      n++;
    }
    if (!n) return;
    const gl = this.gl;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, b, 0, n * FLOATS);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
    gl.bindVertexArray(null);
  }

  // ---------------------------------------------------------------- recipes
  /** Hot streaks thrown from a point. `dir` in radians, `cone` half-angle. */
  sparks(x: number, y: number, n: number, col: RGB, o: { dir?: number; cone?: number; v?: number; life?: number; size?: number; floor?: number } = {}): void {
    const { dir = 0, cone = Math.PI, v = 420, life = 0.42, size = 2, floor = 0 } = o;
    for (let i = 0; i < n; i++) {
      const a = dir + rnd(-cone, cone), s = v * rnd(0.35, 1), o = s * rnd(0.02, 0.06); // born around the point, not stacked on it
      this.add({ kind: K.streak, x: x + Math.cos(a) * o, y: y + Math.sin(a) * o, vx: Math.cos(a) * s, vy: Math.sin(a) * s, g: 700, drag: 3.2, w: rnd(2.5, 5), h: size * rnd(0.6, 1.15), w1: 1, h1: 0.5, life: life * rnd(0.6, 1.25), col, align: 0.035, floor, out: 0.45 });
    }
  }
  /** Solid splinters, coloured like the thing that broke. */
  shards(x: number, y: number, n: number, cols: RGB[], o: { v?: number; size?: number; up?: number; floor?: number; spread?: number; life?: number } = {}): void {
    const { v = 300, size = 6, up = 160, floor = 0, spread = 20, life = 0.85 } = o;
    for (let i = 0; i < n; i++) {
      const a = rnd(-Math.PI, Math.PI), s = v * rnd(0.3, 1), z = size * rnd(0.45, 1.25);
      this.add({ kind: K.shard, x: x + rnd(-spread, spread), y: y + rnd(-spread, spread), vx: Math.cos(a) * s, vy: Math.sin(a) * s * 0.75 - up * rnd(0.4, 1.2), g: 1150, drag: 0.8, w: z, h: z * rnd(0.55, 1), w1: z * 0.7, rot: rnd(0, 6), vr: rnd(-13, 13), life: life * rnd(0.7, 1.2), col: cols[(Math.random() * cols.length) | 0], add: 0, floor, out: 0.7 });
    }
  }
  puff(x: number, y: number, n: number, col: RGB, o: { v?: number; size?: number; a?: number; life?: number; up?: number; add?: number; flat?: number; back?: boolean } = {}): void {
    const { v = 90, size = 16, a = 0.5, life = 0.7, up = 18, add = 0, flat = 0.35, back = false } = o;
    for (let i = 0; i < n; i++) {
      const g = rnd(-Math.PI, Math.PI), s = v * rnd(0.3, 1), z = size * rnd(0.6, 1.2);
      this.add({ kind: K.smoke, x: x + Math.cos(g) * size * 0.5, y: y + Math.sin(g) * size * 0.25, vx: Math.cos(g) * s, vy: Math.sin(g) * s * flat - up, drag: 2.6, w: z * 0.55, w1: z * 1.7, h: z * 0.5, h1: z * 1.3, rot: rnd(0, 6), vr: rnd(-0.8, 0.8), life: life * rnd(0.7, 1.2), col, a, add, fin: 0.15, out: 0.25, back, ease: 0.6 });
    }
  }
  ring(x: number, y: number, r: number, col: RGB, o: { flat?: number; life?: number; a?: number; back?: boolean; from?: number } = {}, delay = 0): void {
    const { flat = 1, life = 0.38, a = 1, back = false, from = 0.15 } = o;
    this.add({ kind: K.ring, x, y, w: r * from, h: r * from * flat, w1: r, h1: r * flat, life, col, a, add: 0.55, ease: 0.45, out: 0.4, back, fin: 0 }, delay);
  }
  glow(x: number, y: number, r: number, col: RGB, a = 1, life = 0.25, o: Partial<Part> = {}, delay = 0): void {
    this.add({ kind: K.glow, x, y, w: r * 0.7, w1: r, life, col, a, fin: 0, out: 0.15, ease: 0.5, ...o }, delay);
  }
  glint(x: number, y: number, r: number, col: RGB, life = 0.28, delay = 0, rot = 0): void {
    this.add({ kind: K.glint, x, y, w: r * 0.4, w1: r, life, col, rot, vr: 0.7, fin: 0.05, out: 0.35, ease: 0.45 }, delay);
  }
  slash(x: number, y: number, w: number, h: number, rot: number, col: RGB, life = 0.3, delay = 0, flip = false): void {
    this.add({ kind: K.slash, x, y, w, h: flip ? -h : h, w1: w * 1.06, h1: (flip ? -h : h) * 1.06, rot, life, col, add: 0.3, fin: 0, out: 0.8 }, delay);
  }
  /** A slash whose belly passes through the point instead of circling it. */
  cut(x: number, y: number, w: number, h: number, rot: number, col: RGB, life = 0.3, delay = 0, flip = false): void {
    this.slash(x - Math.cos(rot) * w * 0.55, y - Math.sin(rot) * w * 0.55, w, h, rot, col, life, delay, flip);
  }
  beam(x: number, y: number, x1: number, y1: number, th: number, col: RGB, life = 0.16, delay = 0): void {
    const L = Math.hypot(x1 - x, y1 - y);
    this.add({ kind: K.beam, x: (x + x1) / 2, y: (y + y1) / 2, w: L / 2 + th * 0.6, h: th, w1: L / 2 + th * 0.6, h1: th * 0.25, rot: Math.atan2(y1 - y, x1 - x), life, col, fin: 0, out: 0.2 }, delay);
  }
  /** A forked lightning strike between two points, re-drawn a few times so it flickers. */
  bolt(x0: number, y0: number, x1: number, y1: number, col: RGB, th = 5, flick = 3, delay = 0): void {
    for (let f = 0; f < flick; f++) {
      const n = 7, amp = Math.hypot(x1 - x0, y1 - y0) * 0.09;
      let px = x0, py = y0;
      for (let i = 1; i <= n; i++) {
        const t = i / n, k = i === n ? 0 : 1;
        const x = x0 + (x1 - x0) * t + rnd(-amp, amp) * k, y = y0 + (y1 - y0) * t + rnd(-amp, amp) * 0.35 * k;
        this.beam(px, py, x, y, th * (1.1 - t * 0.35) * (f ? 0.7 : 1), col, 0.1, delay + f * 0.075);
        if (i > 1 && i < n && Math.random() < 0.35) this.beam(x, y, x + rnd(-34, 34), y + rnd(8, 36), th * 0.4, col, 0.09, delay + f * 0.075);
        px = x; py = y;
      }
    }
  }
}
