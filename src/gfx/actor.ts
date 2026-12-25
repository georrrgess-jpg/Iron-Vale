/**
 * A living figure: the painted sprite on a soft grid. Everything that bends it is here and pure (no GL), so it is testable:
 * joints from tuning.ts (cape, plume, head, limbs), breathing, weight shift with the feet pinned, squash, lean and the
 * spring-damped follow-through after every action.
 */
import type { SpriteTune, Bone } from './tuning';
import type { PlacedWeapon } from '../ui/rig';
import type { Mat, RGBA, RGB } from './gl';

export const NX = 13, NY = 17;
const TAU = Math.PI * 2, RAD = Math.PI / 180;

/** What a figure is made of in one pose. */
export interface Look {
  body: string;
  /** body box in px, feet on its bottom edge */
  W: number; H: number;
  tune: SpriteTune;
  weapons: PlacedWeapon[];
  cm: Mat;
  /** breaths per second, breath depth, body weight, float height factor, heat flicker */
  hz: number; breath: number; mass: number; float: number; hot: number;
  /** standing height the look was built for (px) */
  tall: number;
}
export interface Chan { x: number; y: number; lean: number; sq: number; wr: number; wp: number }
const ZERO = (): Chan => ({ x: 0, y: 0, lean: 0, sq: 0, wr: 0, wp: 0 });
const KEYS = ['x', 'y', 'lean', 'sq', 'wr', 'wp'] as const;
type Ease = (t: number) => number;
export const ease = {
  out: (t: number) => 1 - Math.pow(1 - t, 3),
  in: (t: number) => t * t * t,
  inOut: (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  whip: (t: number) => t * t * t * t,
  back: (t: number) => 1 + 2.2 * Math.pow(t - 1, 3) + 1.2 * Math.pow(t - 1, 2),
} satisfies Record<string, Ease>;

/** spring stiffness and damping per channel: loose enough to overshoot once, never to wobble like jelly */
const SPRING: Record<keyof Chan, [number, number]> = { x: [190, 17], y: [260, 20], lean: [150, 13], sq: [330, 17], wr: [130, 11], wp: [260, 22] };

/** Smooth weight of a joint at a sprite point: 1 in its core, 0 on its rim. */
export function boneWeight(b: Bone, u: number, v: number): number {
  const dx = (u - b.cx) / b.rx, dy = (v - b.cy) / b.ry;
  const d = 1 - (dx * dx + dy * dy);
  if (d <= 0) return 0;
  const t = Math.min(1, d / 0.8);
  return t * t * (3 - 2 * t);
}

export class Actor {
  look: Look | null = null;
  /** where the feet stand in the arena, px */
  hx = 0; hy = 0;
  /** choreography channels (px, px, radians, fraction, degrees, weapon lengths) */
  base = ZERO();
  private from = ZERO(); private to_ = ZERO(); private t = 1; private dur = 1; private ez: Ease = ease.out;
  spr = ZERO(); private vel = ZERO();
  /** totals after update() */
  ch = ZERO();
  /** horizontal speed, px/s (drives cloth and smear) */
  vx = 0; vy = 0;
  clock = Math.random() * 20;
  flash = 0; flashCol: RGB = [1, 1, 1];
  frost = 0; frostTo = 0;
  outline: RGBA | null = null; outlineA = 0;
  /** dissolve 0..1; -1 = solid */
  dead = -1; deadMs = 950;
  tremble = 0;
  alpha = 1;
  crack = 0; crackA = 0; core = 0;
  /** 0 = frozen idle (reduced movement while the player aims), 1 = full */
  life = 1;
  grid = new Float32Array(NX * NY * 4);
  /** local bounds of the last deform (px about the feet) */
  bx0 = 0; by0 = 0; bx1 = 0; by1 = 0;
  private lagA: number[] = []; private lagV: number[] = [];
  private lastX = 0; private lastY = 0;

  constructor(readonly side: 'hero' | 'foe') {}

  setLook(l: Look): void {
    const first = !this.look;
    this.look = l;
    if (this.lagA.length !== l.tune.bones.length) { this.lagA = l.tune.bones.map(() => 0); this.lagV = l.tune.bones.map(() => 0); }
    if (first) { this.lastX = this.base.x; this.lastY = this.base.y; }
  }
  /** Tween the choreography to a pose; unspecified channels go home. */
  to(target: Partial<Chan>, ms: number, e: Ease = ease.out): void {
    this.from = { ...this.base };
    this.to_ = { ...ZERO(), ...target };
    this.t = 0; this.dur = Math.max(0.001, ms / 1000); this.ez = e;
  }
  /** Set channels at once (the first frame of a new pose). */
  set(p: Partial<Chan>): void { Object.assign(this.base, p); Object.assign(this.from, p); Object.assign(this.to_, p); this.t = 1; }
  get atRest(): boolean { return this.t >= 1; }
  /** Add an impulse to the follow-through springs. */
  kick(v: Partial<Chan>): void { for (const k of KEYS) this.vel[k] += v[k] ?? 0; }
  settle(): void { this.spr = ZERO(); this.vel = ZERO(); }

  update(dt: number): void {
    const l = this.look;
    this.clock += dt * (0.25 + 0.75 * this.life);
    if (this.t < 1) {
      this.t = Math.min(1, this.t + dt / this.dur);
      const k = this.ez(this.t);
      for (const c of KEYS) this.base[c] = this.from[c] + (this.to_[c] - this.from[c]) * k;
    }
    const sub = Math.max(1, Math.ceil(dt / 0.008)), h = dt / sub;
    for (let i = 0; i < sub; i++) for (const c of KEYS) {
      const [K, D] = SPRING[c];
      this.vel[c] += (-K * this.spr[c] - D * this.vel[c]) * h;
      this.spr[c] += this.vel[c] * h;
    }
    for (const c of KEYS) this.ch[c] = this.base[c] + this.spr[c];
    if (dt > 0) {
      const nvx = (this.ch.x - this.lastX) / dt, nvy = (this.ch.y - this.lastY) / dt;
      const ax = Math.max(-9000, Math.min(9000, (nvx - this.vx) / Math.max(dt, 0.008)));
      this.vx = nvx; this.vy = nvy; this.lastX = this.ch.x; this.lastY = this.ch.y;
      // cloth and limbs trail the body: each joint is a damped pendulum pushed by the body's speed and jolts
      if (l) for (let i = 0; i < l.tune.bones.length; i++) {
        const b = l.tune.bones[i], down = b.cy > b.py ? 1 : -1;
        const push = Math.max(-34, Math.min(34, (-nvx * 0.045 - ax * 0.0011) * b.lag)) * down * -1;
        for (let s = 0; s < sub; s++) { this.lagV[i] += ((push - this.lagA[i]) * 95 - this.lagV[i] * 9) * h; this.lagA[i] += this.lagV[i] * h; }
      }
    }
    this.flash *= Math.exp(-dt * 13);
    if (this.flash < 0.01) this.flash = 0;
    this.frost += (this.frostTo - this.frost) * Math.min(1, dt * 7);
    this.outlineA += ((this.outline ? this.outline[3] : 0) - this.outlineA) * Math.min(1, dt * 9);
    this.crackA += ((this.crack > 0 ? 1 : 0) - this.crackA) * Math.min(1, dt * 12);
    if (this.dead >= 0) this.dead = Math.min(1, this.dead + (dt * 1000) / this.deadMs);
  }

  /** Bend one sprite point (fractions of the sprite) to px about the feet. */
  at(u: number, v: number, out: [number, number]): [number, number] {
    const l = this.look!, { W, H, tune } = l, t = this.clock, c = this.ch;
    let x = (u - tune.foot) * W, y = (v - 1) * H;
    const amp = 0.35 + 0.65 * this.life;
    for (let i = 0; i < tune.bones.length; i++) {
      const b = tune.bones[i], w = boneWeight(b, u, v);
      if (w <= 0) continue;
      const px = (b.px - tune.foot) * W, py = (b.py - 1) * H;
      const ph = TAU * b.hz * t + i * 1.7;
      let deg = b.deg * Math.sin(ph) * amp + this.lagA[i];
      if (b.wave) { const d = Math.hypot((u - b.px) * W, (v - b.py) * H) / H; deg += b.wave * Math.sin(ph * 1.9 - b.k * d) * Math.min(1, d * 2.6) * amp; }
      const a = deg * w * RAD, s = Math.sin(a), q = Math.cos(a), dx = x - px, dy = y - py;
      x = px + dx * q - dy * s; y = py + dx * s + dy * q;
    }
    const hf = Math.max(0, Math.min(1.2, -y / H));
    // breath: the chest fills, everything above it rides up
    const br = Math.sin(TAU * l.hz * t), depth = l.breath * amp;
    const cx = (tune.chest[0] - tune.foot) * W, cy = (tune.chest[1] - 1) * H;
    const gx = (x - cx) / (W * 0.34), gy = (y - cy) / (H * 0.24), g = Math.exp(-(gx * gx + gy * gy));
    x += (x - cx) * g * 0.028 * depth * br;
    const up = Math.min(1, hf / 0.55);
    y -= H * (0.0075 * depth * br) * up * up * (3 - 2 * up);
    // weight shift over planted feet
    if (!l.float) x += H * 0.0085 * Math.sin(TAU * l.hz * 0.43 * t + 1.1) * Math.pow(hf, 1.3) * amp;
    // squash about the feet, then lean as a bend that grows with height
    const sq = Math.max(-0.28, Math.min(0.32, c.sq));
    y *= 1 - sq; x *= 1 + sq * 0.62;
    if (c.lean) { const a = c.lean * (0.35 + 0.65 * Math.min(1, hf)), s = Math.sin(a), q = Math.cos(a); const nx = x * q - y * s; y = x * s + y * q; x = nx; }
    if (this.tremble) x += Math.sin(t * 71 + y * 0.05) * this.tremble * hf;
    out[0] = x; out[1] = y;
    return out;
  }

  /** World position of the feet, floating included. */
  foot(): [number, number] {
    const l = this.look, f = l?.float ?? 0;
    const bob = f ? Math.sin(TAU * 0.27 * this.clock) * 0.028 * f * l!.H + 0.045 * f * l!.H : 0;
    return [this.hx + this.ch.x, this.hy + this.ch.y - bob];
  }
  /** A sprite point in arena px. */
  point(u: number, v: number): [number, number] {
    if (!this.look) return [this.hx, this.hy];
    const p = this.at(u, v, [0, 0]), f = this.foot();
    return [p[0] + f[0], p[1] + f[1]];
  }
  chest(): [number, number] { const c = this.look?.tune.chest ?? [0.5, 0.4]; return this.point(c[0], c[1]); }

  /** Fill the vertex grid (x, y, u, v). */
  deform(): Float32Array {
    const g = this.grid, p: [number, number] = [0, 0];
    let i = 0, x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (let r = 0; r < NY; r++) for (let c = 0; c < NX; c++) {
      const u = c / (NX - 1), v = r / (NY - 1);
      this.at(u, v, p);
      g[i++] = p[0]; g[i++] = p[1]; g[i++] = u; g[i++] = v;
      if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1];
    }
    this.bx0 = x0; this.by0 = y0; this.bx1 = x1; this.by1 = y1;
    return g;
  }

  /** The four corners (x, y, u, v) of a held weapon, plus its tip and guard points; it follows the bent hand. `pad` widens it for its glow. */
  weapon(w: PlacedWeapon, pad = 0): { quad: Float32Array; tip: [number, number]; mid: [number, number] } {
    const l = this.look!, u = w.hx / l.W, v = w.hy / l.H;
    const a = this.at(u, v, [0, 0]), b = this.at(u, v - 0.05, [0, 0]);
    const body = Math.atan2(b[0] - a[0], -(b[1] - a[1])) * 0.8;
    const wr = this.ch.wr * (w.part === 'off' ? 0.72 : 1) + Math.sin(TAU * l.hz * this.clock + 0.8) * 0.9 * this.life;
    const r = w.rot * RAD + body + wr * RAD, s = Math.sin(r), q = Math.cos(r), m = w.art.mirror ? -1 : 1;
    const slide = this.ch.wp * w.height;
    const ax = a[0] - s * slide, ay = a[1] + q * slide;
    const at = (px: number, py: number): [number, number] => [ax + px * m * q - py * s, ay + px * m * s + py * q];
    const out = new Float32Array(16);
    const c: Array<[number, number, number, number]> = [[-w.ox - pad, -w.oy - pad, -pad / w.width, -pad / w.height], [w.width - w.ox + pad, -w.oy - pad, 1 + pad / w.width, -pad / w.height], [-w.ox - pad, w.height - w.oy + pad, -pad / w.width, 1 + pad / w.height], [w.width - w.ox + pad, w.height - w.oy + pad, 1 + pad / w.width, 1 + pad / w.height]];
    c.forEach(([px, py, uu, vv], i) => { const p = at(px, py); out.set([p[0], p[1], uu, vv], i * 4); });
    return { quad: out, tip: at(0, -w.oy * 0.97), mid: at(0, -w.oy * 0.34) };
  }
}

/** Triangle indices of the deform grid. */
export function gridIndices(): Uint16Array {
  const o: number[] = [];
  for (let r = 0; r < NY - 1; r++) for (let c = 0; c < NX - 1; c++) { const i = r * NX + c; o.push(i, i + 1, i + NX, i + 1, i + NX + 1, i + NX); }
  return new Uint16Array(o);
}
