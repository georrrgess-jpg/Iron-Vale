/**
 * The living stage: one WebGL2 canvas inside the battle arena that draws the backdrop, both fighters and every effect.
 * The DOM scene under it stays in place (popups are anchored to it) and is what the player sees whenever this one is not
 * `on`: no WebGL2, a lost context, a device that cannot keep up, or reduced motion. HUD, numbers and stamps stay DOM, above.
 * Combat code gives motion cues (`cue`, `hero`, `foe`, `freeze`); what happened arrives on the effects bus.
 */
import { gfx, type GfxEventName, type GfxEvents, type GfxElement } from './bus';
import { ATMOS, FAMILY, FOE_DEFAULT, FOE_TUNE, HERO_TUNE, ULT, type AirKind, type Atmos, type FamilyTune, type FoeTune } from './tuning';
import { Prog, layer, freeLayer, loadSprite, noiseTexture, parseColor, parseFilter, upload, type GL, type Layer, type Mat, type RGB, type RGBA, type Sprite } from './gl';
import { Actor, NX, NY, ease, gridIndices, type Look } from './actor';
import { K, Particles, rnd } from './particles';
import { ACT_FS, ACT_VS, BACK_FS, MESH_FS, MESH_VS, PART_FS, PART_VS, QUAD_VS, RIB_FS, RIB_VS } from './shaders';
import { rigGeometry, type RigOpts } from '../ui/rig';
import { WEAPON_ART } from '../ui/rig_data';

/** hero: wind-up, swing, step home, brace, victory. foe: wind-up, lunge, step back. */
export type Cue = 'antic' | 'swing' | 'recover' | 'brace' | 'unbrace' | 'foeWind' | 'foeLunge' | 'foeBack' | 'foeHome';
export interface FoeSpec { key: string; height: number; filter: string; boss: boolean; alive: boolean; elite: boolean; exposed: boolean; crack: number }
export interface StageOpts {
  arena: HTMLElement;
  chapter: number;
  bgKey: string;
  bgFilter: string;
  /** glow of a mastered weapon (CSS colour) */
  aura?: string;
  reduced: () => boolean;
  flash: () => boolean;
  shake: () => boolean;
  /** a timing prompt is live: decoration rests and the stage draws every second frame */
  calm: () => boolean;
  paused: () => boolean;
}
export interface LivingStage {
  /** true while the stage is what the player sees (callers then skip their DOM version of an effect) */
  readonly on: boolean;
  hero(o: RigOpts): void;
  foe(o: FoeSpec): void;
  /** armor cracks (0..3) and the bare core */
  armor(stage: number, exposed: boolean): void;
  layout(): void;
  cue(c: Cue, ms?: number): void;
  /** hit-stop */
  freeze(ms: number): void;
  /** time runs this much faster (the player skips ahead) */
  rate(k: number): void;
  destroy(): void;
  /** dev and test hook */
  readonly dev: { q: number; fps: number; ms: number; frames: number; lost: () => void; manual: (on: boolean) => void; step: (ms: number) => void; fail: string };
}

const PERF: RGB = [1, 0.56, 0.24], WHITE: RGB = [1, 1, 1];
const ELEM: Record<GfxElement, RGB> = { frost: [0.42, 0.86, 1], ember: [1, 0.44, 0.13], storm: [1, 0.74, 0.34], ward: [0.36, 0.64, 1] };
const CRACKS: number[][][] = [
  [[52, 26, 47, 36, 54, 44, 48, 55, 50, 60], [54, 44, 62, 47, 66, 44], [47, 36, 40, 33]],
  [[48, 55, 40, 62, 43, 71, 37, 78], [40, 62, 31, 61], [62, 47, 68, 57, 64, 63], [40, 33, 33, 40, 34, 47]],
  [[43, 71, 52, 80, 50, 88], [34, 47, 26, 53, 28, 60], [68, 57, 64, 69, 71, 77, 69, 84], [52, 26, 59, 18], [66, 44, 74, 40], [52, 80, 60, 83]],
];
const DEG = Math.PI / 180;

/** Everything that lives on the GL context; one context serves every fight of the session. */
interface Kit { gl: GL; canvas: HTMLCanvasElement; back: Prog; mesh: Prog; act: Prog; rib: Prog; part: Prog; noise: WebGLTexture; mask: WebGLTexture; empty: WebGLVertexArrayObject; gridVao: WebGLVertexArrayObject; gridBuf: WebGLBuffer; quadVao: WebGLVertexArrayObject; quadBuf: WebGLBuffer; ribVao: WebGLVertexArrayObject; ribBuf: WebGLBuffer; nIdx: number; P: Particles }
interface Shared { gl: GL; canvas: HTMLCanvasElement; kit: Kit | null; owner: Stage | null }
let shared: Shared | null = null;
/** set when this device proved too slow or the shaders failed: later fights go straight to the DOM scene */
let refused = '';

function context(): Shared | null {
  if (shared) return shared;
  const canvas = document.createElement('canvas');
  canvas.className = 'gfx-stage';
  canvas.setAttribute('aria-hidden', 'true');
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, premultipliedAlpha: true, powerPreference: 'default', preserveDrawingBuffer: import.meta.env.DEV });
  if (!gl) { refused = 'no webgl2'; return null; }
  const c: Shared = { gl, canvas, kit: null, owner: null };
  shared = c;
  // phones drop the context when they need memory, also between two fights: ask for it back either way
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); c.kit = null; c.owner?.lost(); });
  canvas.addEventListener('webglcontextrestored', () => c.owner?.restored());
  return c;
}

function crackMask(gl: GL): WebGLTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const x = c.getContext('2d')!;
  x.globalCompositeOperation = 'lighter';
  x.lineCap = x.lineJoin = 'round';
  CRACKS.forEach((set, i) => {
    const col = ['255,0,0', '0,255,0', '0,0,255'][i];
    for (const [lw, a] of [[17, 0.12], [10, 0.16], [6, 0.24], [2.6, 1]]) {
      x.lineWidth = lw; x.strokeStyle = `rgba(${col},${a})`;
      for (const l of set) { x.beginPath(); for (let k = 0; k < l.length; k += 2) x.lineTo((l[k] / 100) * 256, (l[k + 1] / 100) * 256); x.stroke(); }
    }
  });
  x.globalCompositeOperation = 'destination-over'; x.fillStyle = '#000'; x.fillRect(0, 0, 256, 256);
  return upload(gl, c);
}

function buildKit(gl: GL, canvas: HTMLCanvasElement): Kit {
  const dyn = (bytes: number) => {
    const vao = gl.createVertexArray()!, buf = gl.createBuffer()!;
    gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, bytes, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
    return { vao, buf };
  };
  const grid = dyn(NX * NY * 16), idx = gridIndices(), ib = gl.createBuffer()!;
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
  const quad = dyn(64), rib = dyn(160 * 16);
  gl.bindVertexArray(null);
  return {
    gl, canvas, back: new Prog(gl, QUAD_VS, BACK_FS), mesh: new Prog(gl, MESH_VS, MESH_FS), act: new Prog(gl, ACT_VS, ACT_FS), rib: new Prog(gl, RIB_VS, RIB_FS), part: new Prog(gl, PART_VS, PART_FS),
    noise: noiseTexture(gl), mask: crackMask(gl), empty: gl.createVertexArray()!, gridVao: grid.vao, gridBuf: grid.buf, quadVao: quad.vao, quadBuf: quad.buf, ribVao: rib.vao, ribBuf: rib.buf, nIdx: idx.length, P: new Particles(gl),
  };
}

/** One fighter on the GPU: its layer, the ghost of its last pose and its weapon trail. */
interface Body {
  a: Actor; cur: Layer | null; old: Layer | null;
  /** local box the layer covers (px about the feet) */
  box: [number, number, number, number];
  ghost: { x: number; y: number; t: number; ms: number; col: RGB } | null;
  trail: Array<{ tip: [number, number]; mid: [number, number]; t: number }>;
  trailOn: number;
  glow: Mat | null; look: Look | null;
}

export function mountStage(o: StageOpts): LivingStage | null {
  if (typeof document === 'undefined' || refused) return null;
  const ctx = context();
  if (!ctx || ctx.gl.isContextLost()) return null;
  ctx.owner?.destroy(); // the next fight mounts before the last screen is gone: the newest one owns the canvas
  try { return new Stage(o, ctx); } catch (e) { refused = String(e); console.warn('[gfx] the battle keeps its classic scene:', e); return null; }
}

class Stage implements LivingStage {
  on = false;
  private kit: Kit;
  private gl: GL;
  private canvas: HTMLCanvasElement;
  private sprites = new Map<string, Sprite>();
  private loading = new Map<string, Promise<void>>();
  /** every sprite this fight asked for, and which context generation is alive */
  private wanted = new Map<string, boolean>(); private gen = 0;
  private H: Body = body('hero'); private F: Body = body('foe');
  private at: Atmos;
  private bgCm: Mat;
  private W = 1; private Hh = 1; private dpr = 1;
  private raf = 0; private last = 0; private t = rnd(0, 60); private odd = false; private skipped = 0;
  private alive = true; private gone = false;
  private hold = 0; private speed = 1; private slowMo = 1; private slowT = 0;
  private cam = { z: 0, vz: 0, fx: 0, fy: 0, shake: 0, sx: 0, sy: 0, push: 0, pushTo: 0 };
  private lights = [{ x: 0, y: 0, r: 200, a: 0, fade: 5, c: WHITE }, { x: 0, y: 0, r: 200, a: 0, fade: 5, c: WHITE }]; private li = 0;
  private dim = 0; private dimTo = 0; private dimC: RGB = [0.3, 0.42, 0.7];
  private boltA = 0; private boltAt = rnd(4, 8);
  private front: 'hero' | 'foe' = 'foe';
  private heroOpt: RigOpts | null = null; private rest: RigOpts | null = null;
  private fam: FamilyTune = FAMILY.greatsword; private famId = 'greatsword'; private auraC: RGBA | null;
  private foeSpec: FoeSpec | null = null; private foeT: FoeTune = FOE_DEFAULT;
  private status = { burn: false, chill: false, barrier: false, shock: false }; private emit = 0;
  private wind = 0; private magic: { t: number; ms: number } | null = null;
  private ult: { hero: string; t: number; ms: number; done: boolean } | null = null;
  private later: Array<{ t: number; run: () => void }> = [];
  private q = 2; private acc = 0; private nAcc = 0; private slowRuns = 0; private okFor = 0; private airN: Array<{ kind: AirKind; n: number }> = [];
  private manual = false;
  private off: Array<() => void> = [];
  readonly dev: LivingStage['dev'];

  constructor(private o: StageOpts, private ctx: Shared) {
    this.gl = ctx.gl; this.canvas = ctx.canvas;
    this.kit = ctx.kit ?? (ctx.kit = buildKit(ctx.gl, ctx.canvas));
    this.at = ATMOS[o.chapter] ?? ATMOS[1];
    this.bgCm = parseFilter(`${o.bgFilter} ${this.at.grade ?? ''}`).m;
    this.auraC = o.aura ? parseColor(o.aura) : null;
    this.airN = this.at.air.map(([kind, n]) => ({ kind, n }));
    ctx.owner = this;
    this.canvas.style.opacity = '0';
    o.arena.insertBefore(this.canvas, o.arena.firstChild);
    const self = this;
    this.dev = {
      get q() { return self.q; }, set q(v: number) { self.setQ(v); }, fps: 0, ms: 0, frames: 0, fail: '',
      lost: () => { const x = this.gl.getExtension('WEBGL_lose_context'); x?.loseContext(); window.setTimeout(() => x?.restoreContext(), 400); },
      manual: (on) => { this.manual = on; if (on) { cancelAnimationFrame(this.raf); this.raf = 0; } else this.wake(); },
      step: (ms) => { for (let k = ms; k > 0; k -= 16) this.tick(Math.min(16, k) / 1000); this.draw(); },
    };
    const vis = () => { if (document.hidden) { cancelAnimationFrame(this.raf); this.raf = 0; } else this.wake(); };
    document.addEventListener('visibilitychange', vis);
    this.off.push(() => { document.removeEventListener('visibilitychange', vis); }, gfx.on((e, d) => this.event(e, d)));
    if (typeof ResizeObserver === 'function') { const ro = new ResizeObserver(() => { this.resized = true; }); ro.observe(o.arena); this.off.push(() => ro.disconnect()); }
    void this.load();
  }

  // ---------------------------------------------------------------- loading and life cycle
  private need(key: string, sample = true): Promise<void> {
    this.wanted.set(key, sample);
    if (this.sprites.has(key)) return Promise.resolve();
    let p = this.loading.get(key);
    if (!p) {
      const gen = this.gen, stale = () => new Promise<void>(() => undefined); // its context is gone: `restored` asks again
      p = loadSprite(this.gl, key, sample).then((s) => {
        if (gen !== this.gen) return stale();
        this.loading.delete(key);
        if (this.alive) this.sprites.set(key, s); else this.gl.deleteTexture(s.tex);
        return undefined;
      }, (e) => { if (gen !== this.gen || this.gl.isContextLost()) return stale(); this.loading.delete(key); throw e; });
      this.loading.set(key, p);
    }
    return p;
  }
  /** The context is gone: the DOM scene plays on until it is back. */
  lost(): void {
    this.gen++;
    this.show(false);
    cancelAnimationFrame(this.raf); this.raf = 0;
    this.sprites.clear(); this.loading.clear();
    for (const b of [this.H, this.F]) { b.cur = b.old = null; b.ghost = null; b.trail.length = 0; }
  }
  /** Rebuild everything the fight had on the new context, then take over from the DOM scene again. */
  restored(): void {
    if (!this.alive) return;
    try {
      this.kit = this.ctx.kit = buildKit(this.gl, this.canvas);
      this.setQ(this.q);
      for (const [key, sample] of this.wanted) void this.need(key, sample).catch(() => undefined);
      if (this.heroOpt) this.hero(this.heroOpt);
      if (this.foeSpec && this.F.a.dead < 0) this.foe(this.foeSpec);
      void this.load();
    } catch (err) { this.giveUp(String(err)); }
  }
  private async load(): Promise<void> {
    try {
      await this.need(this.o.bgKey, false);
      if (this.alive) this.wake();
    } catch (e) { this.giveUp(String(e)); }
  }
  /** This device or page cannot run the stage: the DOM scene takes over for good. */
  private giveUp(why: string): void {
    refused = why; this.dev.fail = why;
    if (this.alive) this.show(false);
    cancelAnimationFrame(this.raf); this.raf = 0; this.alive = false;
  }
  private show(on: boolean): void {
    if (this.on === on) return;
    this.on = on;
    this.canvas.style.opacity = on ? '1' : '0';
    this.o.arena.classList.toggle('gfx-on', on);
  }
  /** The arena's size is watched, never read per frame (a read forces layout in the middle of a strike). */
  private resized = true;
  private wake(): void { if (this.alive && !this.raf && !this.manual && !document.hidden) { this.last = 0; this.raf = requestAnimationFrame(this.loop); } }
  destroy(): void {
    if (this.gone) return;
    this.gone = true;
    this.alive = false;
    cancelAnimationFrame(this.raf); this.raf = 0;
    for (const f of this.off) f();
    this.show(false);
    this.canvas.remove();
    const gl = this.gl;
    for (const s of this.sprites.values()) gl.deleteTexture(s.tex);
    for (const b of [this.H, this.F]) { freeLayer(gl, b.cur); freeLayer(gl, b.old); }
    this.sprites.clear();
    this.kit.P.clear();
    if (this.ctx.owner === this) this.ctx.owner = null;
  }

  private loop = (ts: number): void => {
    this.raf = 0;
    if (!this.alive) return;
    this.raf = requestAnimationFrame(this.loop);
    const reduced = this.o.reduced();
    if (reduced) { this.show(false); this.last = 0; return; }
    const raw = this.last ? ts - this.last : 16;
    this.last = ts;
    if (this.o.paused()) return;
    const dt = Math.min(raw, 60);
    if (this.o.calm() && (this.odd = !this.odd)) { this.skipped += dt; return; }
    const t0 = performance.now();
    this.tick((dt + this.skipped) / 1000); this.skipped = 0;
    this.draw();
    this.dev.ms += (performance.now() - t0 - this.dev.ms) * 0.05;
    if (raw < 400) this.pace(raw);
  };

  /** Adaptive quality: sharp 2x and full air, then 1.5x, then 1x without fog; a device that still crawls gets the DOM scene. */
  private pace(ms: number): void {
    this.acc += ms; this.nAcc++; this.dev.frames++;
    // a device far below the bar steps down after ten frames, not forty: at 8 fps that is one second instead of five
    if (this.nAcc < 40 && !(this.nAcc >= 10 && this.dev.frames > 30 && this.acc / this.nAcc > 80)) return;
    const avg = this.acc / this.nAcc;
    this.dev.fps = 1000 / avg; this.acc = 0; this.nAcc = 0;
    if (avg > 25) {
      this.okFor = 0;
      if (this.q > 0) this.setQ(this.q - 1);
      else if (avg > 60 && ++this.slowRuns >= 3 && !(window as unknown as { __ivGfxKeep?: boolean }).__ivGfxKeep) this.giveUp('too slow');
    } else { this.slowRuns = 0; if (++this.okFor > 30 && this.q < 2 && avg < 18) { this.okFor = -120; this.setQ(this.q + 1); } }
  }
  private setQ(q: number): void { this.q = Math.max(0, Math.min(2, q)); this.kit.P.max = [130, 230, 340][this.q]; this.layout(); }

  layout(): void {
    const a = this.o.arena, w = a.clientWidth, h = a.clientHeight;
    if (!w || !h) return;
    this.W = w; this.Hh = h;
    this.dpr = Math.min(window.devicePixelRatio || 1, [1, 1.5, 2][this.q]);
    const pw = Math.round(w * this.dpr), ph = Math.round(h * this.dpr);
    if (this.canvas.width !== pw || this.canvas.height !== ph) { this.canvas.width = pw; this.canvas.height = ph; }
    this.cam.fx = w * 0.62; this.cam.fy = h * 0.68;
    for (const b of [this.H, this.F]) this.fit(b);
  }

  // ---------------------------------------------------------------- fighters
  private heroLook(o: RigOpts): Look | null {
    const g = rigGeometry(o);
    const base = /^([a-z]+)_/.exec(g.body)?.[1] ?? 'garrick', pose = g.body.split('_').pop()!;
    const tune = HERO_TUNE[`${base}_${pose}`] ?? HERO_TUNE[`${base}_battle`] ?? HERO_TUNE.garrick_battle;
    return { body: g.body, W: g.W, H: g.H, tune, weapons: g.weapons, cm: parseFilter('').m, hz: 0.3, breath: 1, mass: 1, float: 0, hot: 0, tall: o.height };
  }
  hero(o: RigOpts): void {
    this.famId = (o.weapon && WEAPON_ART[o.weapon]?.family) || o.family || 'greatsword';
    this.fam = FAMILY[this.famId] ?? FAMILY.greatsword;
    const first = !this.heroOpt, was = this.heroOpt?.pose;
    this.heroOpt = { ...o };
    if (o.pose === 'battle') this.rest = { ...o };
    const l = this.heroLook(o);
    if (!l) return;
    // the feet stay where the battle stance plants them, whatever the pose
    const stand = o.pose === 'battle' ? l : this.heroLook({ ...o, pose: 'battle', height: this.rest?.height ?? o.height }) ?? l;
    const hx = Math.max(this.W * this.inset + stand.tune.foot * stand.W, this.W * 0.012 + l.tune.foot * l.W); this.H.a.hy = this.Hh * 0.958;
    if (first) this.H.a.hx = hx;
    if (first) {
      for (const pose of ['battle', 'attack', 'guard', 'victory'] as const) { try { void this.need(rigGeometry({ ...o, pose }).body).catch(() => undefined); } catch { /* a pose without art falls back */ } }
    }
    for (const w of l.weapons) void this.need(w.art.key).catch((e) => this.giveUp(String(e)));
    void this.need(l.body).then(() => {
      if (!this.alive || this.heroOpt?.pose !== o.pose) return;
      this.H.a.hx = hx; this.pose(this.H, l);
      if (was !== o.pose && o.pose === 'victory') { this.H.a.set({ sq: 0.12 }); this.H.a.to({}, 320, ease.back); this.H.a.kick({ sq: -2.4, y: -190 }); this.K.P.puff(this.H.a.hx, this.H.a.hy, 5, [0.8, 0.85, 0.9], { a: 0.3, size: 12 }); }
    }, (e) => this.giveUp(String(e)));
  }
  /** How far in from the edge the fighters stand (same share as `--fi` in the DOM scene): a short stage keeps them close. */
  private get inset(): number { return this.Hh < 200 ? 0.1 : 0.04; }
  private get K(): Kit { return this.kit; }
  /** Change a figure's look; the pose it leaves stays for a moment as a ghost, so a swap reads as speed, not as a cut. */
  private pose(b: Body, l: Look, ghost = true): void {
    const swap = !!b.look && b.look.body !== l.body;
    if (swap && ghost && this.on && b.cur) {
      const f = b.a.foot();
      const t = b.old; b.old = b.cur; b.cur = t;
      b.ghost = { x: f[0], y: f[1], t: 0, ms: 130, col: b === this.H ? this.fam.color : this.foeT.glow };
    }
    // the same body with another grip: the weapon swings over to its new angle instead of jumping there
    const w0 = b.look?.weapons[0], w1 = l.weapons[0];
    if (!swap && w0 && w1 && Math.abs(w0.rot - w1.rot) > 2) b.a.spr.wr += w0.rot - w1.rot;
    b.look = l; b.a.setLook(l);
    if (swap) b.trail.length = 0;
    this.fit(b);
  }
  foe(s: FoeSpec): void {
    const first = !this.foeSpec, was = this.foeSpec?.key;
    this.foeSpec = s;
    const id = s.key.replace(/_elite$/, ''), t = (this.foeT = FOE_TUNE[id] ?? FOE_DEFAULT);
    const f = parseFilter(s.filter), a = this.F.a;
    void this.need(s.key).then(() => {
      if (!this.alive || this.foeSpec?.key !== s.key) return;
      const sp = this.sprites.get(s.key)!;
      // a broad beast gives way: its back leaves the frame a little, then it shrinks, so it never stands on the hero
      const room = this.W * 1.03 - (this.H.a.hx + (this.rest?.height ?? this.Hh * 0.5) * 0.36);
      const H = s.height * Math.max(0.8, Math.min(1, room / ((s.height * sp.w) / sp.h))), W = (H * sp.w) / sp.h;
      a.hx = Math.min(this.W * 1.04, Math.max(this.W * (1 - this.inset), this.W * 1.03 - room + W)) - (1 - t.foot) * W; a.hy = this.Hh * 0.958;
      a.outline = s.elite ? [1, 0.36, 0.32, 0.55] : f.glow ? [f.glow[0], f.glow[1], f.glow[2], Math.min(0.75, f.glow[3])] : null;
      this.pose(this.F, { body: s.key, W, H, tune: t, weapons: [], cm: f.m, hz: t.hz, breath: t.breath, mass: t.mass, float: t.float ?? 0, hot: t.hot ?? 0, tall: H }, was !== s.key && !first);
      this.armor(s.crack, s.exposed);
      if (s.alive && (a.dead >= 0 || (was && was !== s.key && !s.key.startsWith(was)))) { a.dead = -1; a.alpha = 1; a.settle(); a.set({ x: 0, y: 0, lean: 0, sq: 0 }); this.status = { burn: false, chill: false, barrier: false, shock: false }; a.frostTo = 0; if (was && was !== s.key) this.enter(); }
      if (first) { this.layout(); this.wake(); }
    }, (e) => this.giveUp(String(e)));
  }
  /** The next foe of a mission strides in from the edge and plants its feet. */
  private enter(): void {
    const a = this.F.a, T = this.F.look?.tall ?? 110;
    this.F.ghost = null;
    a.set({ x: this.W * 0.46, lean: -0.1, y: 0 }); a.alpha = 1; a.outlineA = 0;
    a.to({}, 420, ease.out);
    this.wait(330, () => { a.kick({ sq: 1.5 * this.foeT.mass, lean: 0.8 }); this.jolt(2.5 * this.foeT.mass); this.K.P.puff(a.hx, a.hy, 6, [0.82, 0.86, 0.92], { v: 110, size: T * 0.1, a: 0.34, flat: 0.25 }); });
  }
  armor(stage: number, exposed: boolean): void {
    const a = this.F.a;
    if (stage > a.crack) a.crackA = 1.8;
    if (stage) a.crack = stage; else if (exposed || a.crackA < 0.1) a.crack = 0; else a.crack = 0;
    a.core = exposed ? 1 : 0;
  }
  /** Size the layers of a fighter for the arena and quality. */
  private fit(b: Body): void {
    const l = b.look; if (!l) return;
    const T = l.tall, hero = b === this.H;
    const box: Body['box'] = hero ? [-1.75 * T, -1.85 * T, 3.7 * T, 2.1 * T] : [-l.tune.foot * l.W - 0.24 * T, -1.34 * T, l.W + 0.48 * T, 1.52 * T];
    const s = this.dpr * 1.04, w = Math.min(1600, Math.ceil(box[2] * s)), h = Math.min(1200, Math.ceil(box[3] * s));
    b.box = box;
    for (const k of ['cur', 'old'] as const) { const L = b[k]; if (!L || Math.abs(L.w - w) > 2 || Math.abs(L.h - h) > 2) { freeLayer(this.gl, L); b[k] = layer(this.gl, w, h); if (k === 'old') b.ghost = null; } }
  }

  // ---------------------------------------------------------------- cues
  freeze(ms: number): void { this.hold = Math.max(this.hold, ms / 1000); }
  rate(k: number): void { this.speed = k; }
  private wait(ms: number, run: () => void): void { this.later.push({ t: ms / 1000, run }); }
  /** How far the hero must step so the blade meets the foe. */
  private reach(): number {
    const f = this.F, h = this.H.a, tall = this.H.look?.tall ?? 100, len = this.famId === 'bow' ? 0 : 0.72;
    const near = f.a.hx + (0.3 - (f.look?.tune.foot ?? 0.5)) * (f.look?.W ?? 100);
    const tip = h.hx + tall * (0.42 + len * 0.62);
    return Math.max(this.W * 0.09, Math.min(this.W * 0.42, near - tip + tall * 0.12));
  }
  cue(c: Cue, ms = 160): void {
    const h = this.H.a, f = this.F.a, m = this.fam, W = this.W, P = this.K.P, T = this.H.look?.tall ?? 100;
    switch (c) {
      case 'antic': {
        this.front = 'hero';
        h.to({ x: -W * 0.035, lean: -m.lean * 1.15, sq: m.squash, wr: m.wind, wp: m.pull }, ms, ease.out);
        this.cam.pushTo = 0.022;
        const p = h.point(0.5, 0.45);
        for (let i = 0; i < 9; i++) { const a = rnd(0, 6.28), r = T * rnd(0.45, 0.8); P.add({ kind: K.streak, x: p[0] + Math.cos(a) * r, y: p[1] + Math.sin(a) * r, vx: (-Math.cos(a) * r) / 0.2, vy: (-Math.sin(a) * r) / 0.2, w: 4, h: 1.3, life: 0.2, col: m.color, a: 0.8, align: 0.03, fin: 0.3 }, rnd(0, (ms / 1000) * 0.5)); }
        break;
      }
      case 'swing': {
        this.front = 'hero';
        const bow = this.famId === 'bow';
        this.H.trail.length = 0; this.H.trailOn = bow ? 0 : 1;
        h.set({ wr: m.from, wp: m.pull, sq: -0.06, lean: -m.lean * 0.6 });
        h.to({ x: bow ? -W * 0.05 : this.reach(), lean: bow ? -0.05 : m.lean * 1.05, sq: bow ? 0.04 : -0.045, wr: m.over, wp: -m.thrust }, ms, m.thrust || bow ? ease.in : ease.inOut);
        P.puff(h.hx - T * 0.2, h.hy, 5, [0.82, 0.86, 0.92], { v: 70, size: T * 0.09, a: 0.32, back: true });
        if (bow) this.arrow(ms);
        break;
      }
      case 'recover': {
        this.front = 'foe';
        this.H.trailOn = 0; this.cam.pushTo = 0;
        h.to({ x: 0 }, ms, ease.inOut); h.kick({ y: -T * 1.5, wr: 40 });
        const r = this.rest;
        if (r) this.wait(ms * 0.42, () => { const l = this.heroLook(r); if (l && this.sprites.has(l.body) && this.H.look?.body !== l.body) { h.hx = this.W * this.inset + l.tune.foot * l.W; this.pose(this.H, l); h.kick({ sq: 1.5, lean: -0.7 }); } });
        this.wait(ms, () => P.puff(h.hx, h.hy, 3, [0.82, 0.86, 0.92], { v: 40, size: T * 0.07, a: 0.24, back: true }));
        break;
      }
      case 'brace': h.to({ x: -W * 0.012, sq: 0.05, lean: -0.03 }, ms, ease.out); break;
      case 'unbrace': h.to({}, ms, ease.inOut); break;
      case 'foeWind': {
        this.front = 'foe';
        const F = this.F.look?.tall ?? 100, k = this.foeT.attack, big = this.foeT.mass > 1.3;
        const w = { slam: { x: W * 0.02, y: -F * 0.02, lean: 0.11, sq: -0.07 }, claw: { x: W * 0.045, y: 0, lean: 0.05, sq: 0.11 }, bite: { x: W * 0.05, y: 0, lean: 0.03, sq: 0.12 }, thrust: { x: W * 0.05, y: 0, lean: 0.08, sq: 0.04 }, slash: { x: W * 0.045, y: 0, lean: 0.1, sq: 0.03 }, magic: { x: W * 0.015, y: -F * 0.035, lean: 0.05, sq: -0.05 } }[k];
        f.to(w, ms, ease.out);
        this.wind = 1; f.tremble = big ? 0.9 : 0.5;
        break;
      }
      case 'foeLunge': {
        const F = this.F.look?.tall ?? 100, k = this.foeT.attack;
        this.wind = 0; f.tremble = 0;
        if (k === 'magic') { f.to({ x: -W * 0.035, lean: -0.1, sq: 0.03 }, ms, ease.out); this.cast(ms); }
        else f.to({ x: -Math.max(W * 0.07, Math.min(W * (k === 'slam' ? 0.18 : 0.25), f.hx - (this.F.look?.tune.foot ?? 0.5) * (this.F.look?.W ?? 0) - h.hx - T * 0.12)), y: k === 'claw' || k === 'bite' ? -F * 0.05 : 0, lean: k === 'slam' ? -0.17 : -0.11, sq: k === 'slam' ? 0.06 : -0.05 }, ms, ease.in);
        P.puff(f.hx, f.hy, 4, [0.82, 0.86, 0.92], { v: 60, size: F * 0.08, a: 0.3, back: true });
        break;
      }
      case 'foeBack': f.to({ x: W * 0.03, lean: 0.05, sq: 0.03 }, ms, ease.inOut); this.wind = 0.8; break;
      case 'foeHome': this.wind = 0; f.tremble = 0; f.to({}, ms, ease.inOut); break;
    }
  }
  /** A bow shot: a bright shaft from the bow hand to the foe, landing exactly at contact. */
  private arrow(ms: number): void {
    const P = this.K.P, h = this.H.a, T = this.H.look?.tall ?? 100, s: [number, number] = [h.hx + T * 0.45, h.hy - T * 0.55], e = this.F.a.chest(), t = ms / 1000;
    P.add({ kind: K.beam, x: s[0], y: s[1], vx: (e[0] - s[0]) / t, vy: (e[1] - s[1]) / t, rot: Math.atan2(e[1] - s[1], e[0] - s[0]), w: T * 0.3, h: T * 0.03, w1: T * 0.36, h1: T * 0.03, life: t, col: this.fam.color, out: 0.98, fin: 0.1 });
    P.glow(s[0], s[1], T * 0.3, this.fam.color, 0.9, 0.16);
  }
  /** A foe's spell: an orb crosses the arena and lands exactly at contact. */
  private cast(ms: number): void {
    const P = this.K.P, a = this.F.a.chest(), b = this.H.a.chest(), t = ms / 1000, r = (this.F.look?.tall ?? 100) * 0.17, c = this.foeT.glow;
    const v = { x: a[0] - r, y: a[1], vx: (b[0] - a[0] + r) / t, vy: (b[1] - a[1]) / t, life: t, out: 0.95, fin: 0 };
    P.add({ kind: K.glow, ...v, w: r * 1.7, w1: r * 2.1, col: c, a: 1 });
    P.add({ kind: K.dot, ...v, w: r * 0.42, w1: r * 0.5, col: [1, 1, 1], a: 0.95 });
    for (let i = 0; i < 10; i++) { const k = i / 10; P.add({ kind: K.glow, x: a[0] + (b[0] - a[0]) * k, y: a[1] + (b[1] - a[1]) * k + rnd(-4, 4), w: r * 0.6, w1: 1, life: 0.3, col: c, a: 0.8 }, k * t); }
  }

  // ---------------------------------------------------------------- events
  private light(x: number, y: number, r: number, c: RGB, a: number, fade = 6): void { const l = this.lights[(this.li = 1 - this.li)]; Object.assign(l, { x, y, r, c, a: this.o.flash() ? a : a * 0.45, fade }); }
  private jolt(px: number, zoom = 0): void { if (!this.o.shake()) return; this.cam.shake = Math.min(13, Math.max(this.cam.shake, px)); this.cam.vz += zoom * 22; }
  private blink(a: Actor, c: RGB, k = 0.9): void { a.flash = this.o.flash() ? k : k * 0.3; a.flashCol = c; }
  private cols(b: Body): RGB[] { const s = b.look && this.sprites.get(b.look.body); return s && s.cols.length ? s.cols : [[0.6, 0.7, 0.8]]; }

  private event<E extends GfxEventName>(e: E, data: GfxEvents[E]): void {
    if (!this.on) { if (e === 'death') { const a = this.F.a; if ((data as GfxEvents['death']).target !== 'hero') a.dead = 0; } if (e === 'status') this.setStatus(data as GfxEvents['status']); return; }
    switch (e) {
      case 'hit': this.hit(data as GfxEvents['hit']); break;
      case 'guard': this.guard((data as GfxEvents['guard']).grade); break;
      case 'break': this.shatter(); break;
      case 'death': this.death(!!(data as GfxEvents['death']).boss); break;
      case 'phase': this.roar(); break;
      case 'surge': { const s = data as GfxEvents['surge']; this.surge(s.element, s.target, s.power ?? 1); break; }
      case 'status': this.setStatus(data as GfxEvents['status']); break;
      case 'heal': this.heal((data as GfxEvents['heal']).target ?? 'hero'); break;
      case 'ult': this.ultStart(data as GfxEvents['ult']); break;
      case 'ultSkip': break;
    }
  }

  private hit(d: GfxEvents['hit']): void {
    const P = this.K.P;
    if (d.target === 'hero') { this.hurt(d); return; }
    const a = this.F.a, T = this.F.look?.tall ?? 120, m = this.fam, g = d.grade, frac = Math.min(1, d.power ?? 0.12);
    const k = (g === 'perfect' ? 1.2 : g === 'good' || g === 'great' ? 0.85 : 0.5) * (d.family ? m.weight : 1) * (1 + frac * 0.8);
    const c = a.chest(), x = c[0] - T * 0.1, y = c[1], col: RGB = g === 'perfect' ? PERF : m.color, gy = a.hy;
    a.kick({ x: (440 * k) / this.foeT.mass, lean: (2.6 * k) / this.foeT.mass, sq: 2.1 * k, y: -60 * k });
    this.blink(a, WHITE, g === 'miss' ? 0.4 : 0.72);
    this.light(x, y, T * 2, col, 0.45 + 0.3 * k);
    this.jolt(3.2 + 4 * k, 0.012 + 0.022 * k);
    if (this.ult && !this.ult.done) { this.finisher(x, y, T); return; }
    switch (d.family ? this.famId : '') {
      case 'greatsword':
        P.cut(x, y, T * 0.74, T * 0.6, -26 * DEG, m.color, 0.32);
        P.cut(x + T * 0.03, y + T * 0.02, T * 0.52, T * 0.4, -20 * DEG, WHITE, 0.24, 0.02);
        break;
      case 'twin':
        P.cut(x, y - T * 0.04, T * 0.58, T * 0.42, -38 * DEG, m.color, 0.26);
        P.cut(x, y + T * 0.05, T * 0.58, T * 0.42, 34 * DEG, col, 0.26, 0.085, true);
        this.wait(85, () => { this.blink(a, WHITE, 0.6); a.kick({ x: 180 * k, sq: 1 }); this.jolt(4 * k); P.sparks(x, y, 7, col, { dir: 0, cone: 1.2 }); });
        break;
      case 'hammer':
        P.ring(x - T * 0.05, gy - 2, T * 0.95, [1, 0.8, 0.62], { flat: 0.24, life: 0.45 });
        P.puff(x, gy - 4, 9, [0.8, 0.77, 0.74], { v: 190, size: T * 0.15, a: 0.55, up: 24, flat: 0.25 });
        P.shards(x, gy - 6, 8, [[0.42, 0.44, 0.5], [0.55, 0.56, 0.6], [0.32, 0.34, 0.42]], { v: 170, up: 300, size: T * 0.045, floor: gy });
        break;
      case 'spear':
        P.beam(x - T * 1.05, y + T * 0.04, x + T * 0.5, y - T * 0.02, T * 0.085, m.color, 0.22);
        P.sparks(x, y, 9, m.color, { dir: 0, cone: 0.35, v: 720 });
        break;
      case 'bow':
        P.ring(x, y, T * 0.36, m.color, { life: 0.26 });
        P.sparks(x, y, 9, m.color, { dir: -0.2, cone: 0.7, v: 560 });
        break;
      default: P.ring(x, y, T * 0.5, col, { life: 0.3 });
    }
    P.glow(x, y, T * (0.3 + 0.12 * k), col, 0.3, 0.14);
    P.sparks(x, y, Math.round(7 + 9 * k), col, { dir: -0.35, cone: 1.35, v: 380 + 170 * k, size: 1.8 + 0.5 * k, floor: gy });
    if (g === 'perfect') {
      P.glint(x, y, T * 0.8, [1, 0.8, 0.62], 0.3, 0, 0.3);
      P.ring(x, y, T * 0.8, PERF, { life: 0.4 });
      P.sparks(x, y, 12, [1, 0.86, 0.7], { v: 640, size: 2.2, life: 0.55, floor: gy });
    }
    if (a.crack > 0) P.shards(x, y, 4, this.cols(this.F), { size: T * 0.03, v: 220, floor: gy });
  }

  private hurt(d: GfxEvents['hit']): void {
    const P = this.K.P, h = this.H.a, T = this.H.look?.tall ?? 100, c = h.chest(), col = this.foeT.glow, k = 0.8 + Math.min(1, d.power ?? 0.1) * 1.6;
    h.kick({ x: -330 * k, lean: -2.4 * k, sq: 1.7 * k });
    this.blink(h, [1, 0.32, 0.25], 0.8);
    this.light(c[0] + T * 0.2, c[1], T * 2, col, 1);
    this.jolt(4.5 * k, 0.012);
    this.strikeMark(c[0] + T * 0.08, c[1], T, col);
    P.sparks(c[0], c[1], 9, [1, 0.42, 0.34], { dir: Math.PI, cone: 1, v: 380 });
  }
  /** The mark a foe's blow leaves, by how it attacks. */
  private strikeMark(x: number, y: number, T: number, col: RGB): void {
    const P = this.K.P, gy = this.H.a.hy, k = this.foeT.attack;
    if (k === 'claw') for (let i = -1; i <= 1; i++) P.slash(x + i * T * 0.09, y + i * T * 0.03, T * 0.5, T * 0.2, 118 * DEG, col, 0.26, (i + 1) * 0.025);
    else if (k === 'bite') { P.slash(x, y - T * 0.1, T * 0.42, T * 0.36, -90 * DEG, col, 0.24); P.slash(x, y + T * 0.12, T * 0.42, T * 0.36, 90 * DEG, col, 0.24); }
    else if (k === 'slam') { P.ring(x, gy - 2, T * 0.9, col, { flat: 0.24, life: 0.42 }); P.puff(x, gy - 4, 8, [0.78, 0.76, 0.75], { v: 170, size: T * 0.14, a: 0.5, flat: 0.25 }); P.shards(x, gy - 4, 5, [[0.42, 0.44, 0.5], [0.55, 0.56, 0.6]], { v: 150, up: 240, size: T * 0.04, floor: gy }); }
    else if (k === 'thrust') { P.beam(x + T * 0.8, y, x - T * 0.25, y + T * 0.03, T * 0.06, col, 0.18); P.ring(x, y, T * 0.3, col, { life: 0.24 }); }
    else if (k === 'magic') { P.ring(x, y, T * 0.55, col, { life: 0.36 }); P.glow(x, y, T * 0.7, col, 1, 0.3); P.sparks(x, y, 12, col, { v: 360 }); P.puff(x, y, 5, col, { a: 0.35, add: 0.7, size: T * 0.16 }); }
    else P.slash(x, y, T * 0.62, T * 0.46, 200 * DEG, col, 0.28);
  }

  private guard(g: string): void {
    const P = this.K.P, h = this.H.a, f = this.F.a, T = this.H.look?.tall ?? 100, c = h.chest(), x = c[0] + T * 0.26, y = c[1] + T * 0.06, perf = g === 'perfect', gy = h.hy;
    const col: RGB = perf ? [0.5, 0.92, 1] : [0.42, 0.72, 1];
    if (g === 'miss') { this.hurt({ grade: 'miss', amount: 0 }); return; }
    h.kick({ x: perf ? -70 : -210, sq: perf ? 1.1 : 1.8, lean: perf ? -0.3 : -1 });
    this.blink(h, [0.7, 0.92, 1], perf ? 0.45 : 0.3);
    P.add({ kind: K.shield, x, y, w: T * 0.3, h: T * 0.38, w1: T * (perf ? 0.44 : 0.38), h1: T * (perf ? 0.56 : 0.48), life: perf ? 0.46 : 0.34, col, a: perf ? 0.95 : 0.75, add: 0.6, fin: 0.04, out: 0.45, ease: 0.4 });
    P.sparks(x + T * 0.3, y, perf ? 20 : 9, col, { dir: -0.2, cone: 1.1, v: perf ? 620 : 380, floor: gy });
    this.light(x + T * 0.25, y, T * 2, col, perf ? 1.2 : 0.7);
    this.jolt(perf ? 5 : 3, perf ? 0.02 : 0);
    if (perf) { P.ring(x, y, T * 0.8, col, { life: 0.36, a: 0.7 }); P.glint(x + T * 0.2, y - T * 0.1, T * 0.6, col, 0.32); f.kick({ x: 420 / this.foeT.mass, lean: 2.6 / this.foeT.mass, sq: 1.4 }); }
    else P.puff(h.hx - T * 0.2, gy, 4, [0.8, 0.84, 0.9], { v: 70, size: T * 0.07, a: 0.3 });
  }

  private shatter(): void {
    const P = this.K.P, a = this.F.a, T = this.F.look?.tall ?? 120, c = a.chest(), cols = this.cols(this.F);
    P.shards(c[0], c[1], 22, cols.concat([[0.75, 0.88, 1], [0.55, 0.68, 0.8]]), { v: 420, up: 210, size: T * 0.065, spread: T * 0.2, floor: a.hy, life: 1.1 });
    P.ring(c[0], c[1], T * 1.05, [0.62, 0.9, 1], { life: 0.5 });
    P.glint(c[0], c[1], T * 0.85, [0.6, 0.9, 1], 0.36);
    P.glow(c[0], c[1], T * 0.8, [0.4, 0.8, 1], 0.42, 0.3);
    this.light(c[0], c[1], T * 2.6, [0.5, 0.85, 1], 0.8, 4);
    a.kick({ x: 420 / this.foeT.mass, lean: 4.4 / this.foeT.mass, sq: 3.4 });
    a.crackA = 0; a.crack = 0; a.core = 1;
    this.jolt(9, 0.03);
  }

  private death(boss: boolean): void {
    const P = this.K.P, a = this.F.a, T = this.F.look?.tall ?? 120, c = a.chest(), g = this.foeT.glow;
    this.slowMo = 0.45; this.slowT = 0.3;
    a.outline = [g[0], g[1], g[2], 0.9];
    a.kick({ x: 330 / this.foeT.mass, lean: 2.8, sq: 2.2, y: -70 });
    a.to({ x: this.W * 0.04, lean: 0.13, sq: 0.05 }, 700, ease.out);
    this.light(c[0], c[1], T * 2.6, [1, 0.72, 0.5], 0.9, 3.4);
    P.ring(c[0], c[1], T * 1.1, [1, 0.8, 0.62], { life: 0.42, a: 0.8 });
    P.sparks(c[0], c[1], 18, [1, 0.72, 0.45], { v: 640, life: 0.7, floor: a.hy });
    this.jolt(11, 0.05);
    if (boss) for (let i = 0; i < 3; i++) this.wait(60 + i * 130, () => { const p = this.spot(this.F); P.glow(p[0], p[1], T * 0.4, g, 0.9, 0.2); P.sparks(p[0], p[1], 9, g, { v: 520 }); this.jolt(8); });
    a.deadMs = boss ? 860 : 680;
    this.wait(boss ? 90 : 40, () => { a.dead = 0.02; this.status = { burn: false, chill: false, barrier: false, shock: false }; });
  }

  private roar(): void {
    const P = this.K.P, a = this.F.a, T = this.F.look?.tall ?? 140, g = this.foeT.glow, c = a.chest();
    a.to({ y: -T * 0.05, lean: 0.12, sq: -0.1, x: this.W * 0.01 }, 230, ease.out);
    this.dimC = [0.42, 0.3, 0.42]; this.dimTo = 0.45;
    this.cam.pushTo = 0.05;
    for (let i = 0; i < 26; i++) { const an = rnd(0, 6.28), r = T * rnd(0.8, 1.2); P.add({ kind: K.streak, x: c[0] + Math.cos(an) * r, y: c[1] + Math.sin(an) * r, vx: (-Math.cos(an) * r) / 0.26, vy: (-Math.sin(an) * r) / 0.26, w: 7, h: 1.8, life: 0.26, col: g, align: 0.04, fin: 0.3 }, rnd(0, 0.16)); }
    this.wait(260, () => {
      a.to({ lean: -0.09, sq: 0.07 }, 120, ease.in); a.tremble = 1.6;
      this.blink(a, g, 0.7); this.jolt(12, 0.05);
      this.light(c[0], c[1], T * 3, g, 1.7, 2.2);
      for (let i = 0; i < 3; i++) P.ring(c[0], c[1], T * (0.9 + i * 0.45), g, { life: 0.5, a: 0.9 - i * 0.2 }, i * 0.09);
      P.ring(a.hx, a.hy - 2, T * 1.3, [1, 0.85, 0.75], { flat: 0.22, life: 0.55 });
      P.puff(a.hx, a.hy - 4, 12, [0.7, 0.66, 0.68], { v: 240, size: T * 0.16, a: 0.5, flat: 0.2 });
      for (let i = 0; i < 18; i++) { const p = this.spot(this.F); P.add({ kind: K.flame, x: p[0], y: p[1], vy: rnd(-150, -60), vx: rnd(-20, 20), w: rnd(5, 10), h: rnd(9, 17), w1: 2, h1: 4, life: rnd(0.4, 0.8), col: g, a: 0.9 }, rnd(0, 0.4)); }
    });
    this.wait(760, () => { a.tremble = 0; a.to({}, 380, ease.inOut); this.dimTo = 0; this.cam.pushTo = 0; });
  }

  /** A random opaque point of a fighter, in arena px. */
  private spot(b: Body, lo = 0, hi = 1): [number, number] {
    const s = b.look && this.sprites.get(b.look.body);
    if (!s || !s.pts.length) return b.a.chest();
    for (let i = 0; i < 6; i++) { const p = s.pts[(Math.random() * s.pts.length) | 0]; if (p[1] >= lo && p[1] <= hi) return b.a.point(p[0], p[1]); }
    return b.a.chest();
  }

  private surge(el: GfxElement, target: 'foe' | 'hero', power: number): void {
    const P = this.K.P, b = target === 'hero' ? this.H : this.F, a = b.a, T = b.look?.tall ?? 110, c = a.chest(), x = a.hx + a.ch.x, gy = a.hy, col = ELEM[el], k = power;
    this.light(c[0], c[1], T * 2.6, col, 1.3 * k, 2.6);
    if (el === 'ember') {
      a.kick({ sq: 1.4, x: 90 }); this.jolt(5 * k, 0.012);
      P.ring(x, gy - 2, T * 0.95, col, { flat: 0.25, life: 0.5 });
      for (let i = 0; i < 26 * k; i++) { const s = rnd(-1, 1); P.add({ kind: K.flame, x: x + s * T * 0.36, y: gy - rnd(0, T * 0.12), vy: -rnd(140, 330), vx: -s * 34, w: rnd(0.1, 0.18) * T, h: rnd(0.17, 0.3) * T, w1: T * 0.04, h1: T * 0.09, life: rnd(0.35, 0.7), col: Math.random() < 0.3 ? [1, 0.62, 0.24] : col, a: 0.85, add: 0.5, fin: 0.15, out: 0.3 }, rnd(0, 0.32)); }
      for (let i = 0; i < 16; i++) P.add({ kind: K.dot, x: x + rnd(-0.4, 0.4) * T, y: gy - rnd(0, 0.4) * T, vy: -rnd(110, 260), vx: rnd(-50, 50), w: rnd(1, 2.4), w1: 0.4, life: rnd(0.6, 1.2), col, sway: 30 }, rnd(0, 0.4));
      this.blink(a, [1, 0.55, 0.25], 0.5);
    } else if (el === 'frost') {
      a.frost = Math.max(a.frost, 0.9); this.wait(900, () => { if (!this.status.chill) a.frostTo = 0; }); a.frostTo = 0.62; this.jolt(4 * k);
      for (let i = 0; i < 7; i++) { const s = (i - 3) / 3, h = T * (0.33 - Math.abs(s) * 0.16) * Math.min(1.25, k); P.add({ kind: K.spike, x: x + s * T * 0.46, y: gy - h * 0.92, w: T * 0.07, h: 1, w1: T * 0.085, h1: h, rot: s * 0.32, life: 0.95, col: [0.62, 0.9, 1], a: 0.96, add: 0.12, fin: 0.02, out: 0.78, ease: 0.14 }, Math.abs(s) * 0.09); }
      P.ring(x, gy - 2, T, col, { flat: 0.24, life: 0.55 });
      P.puff(x, gy - 6, 8, [0.8, 0.94, 1], { v: 130, size: T * 0.17, a: 0.42, add: 0.3, flat: 0.25, life: 1 });
      P.shards(c[0], c[1], 9, [[0.75, 0.95, 1], [0.5, 0.82, 1], [0.92, 0.98, 1]], { v: 200, up: 160, size: T * 0.035, floor: gy });
    } else if (el === 'storm') {
      const sky = -this.Hh * 0.06;
      for (let i = 0; i < 2 + (k > 1.2 ? 1 : 0); i++) this.wait(i * 130, () => {
        const p = this.spot(b, 0.05, 0.5); P.bolt(p[0] + rnd(-60, 60), sky, p[0], p[1], col, T * 0.045, 3);
        P.glow(p[0], p[1], T * 0.55, [1, 0.88, 0.66], 1, 0.22); P.sparks(p[0], p[1], 11, col, { v: 520, floor: gy });
        this.light(p[0], p[1], T * 3, [1, 0.86, 0.66], 1.6, 9); this.blink(a, [1, 0.92, 0.78], 0.55); a.kick({ x: 160, sq: 1.5 }); this.jolt(7 * k, 0.012); if (this.o.flash()) this.boltA = 0.5;
      });
      P.ring(x, gy - 2, T * 0.9, col, { flat: 0.24, life: 0.4 }, 0.05);
    } else {
      P.add({ kind: K.shield, x: c[0], y: c[1] + T * 0.12, w: T * 0.4, h: T * 0.46, w1: T * 0.72, h1: T * 0.76, life: 0.95, col, a: 0.9, add: 0.35, ease: 0.35, out: 0.55 });
      P.add({ kind: K.rune, x, y: gy - 3, w: T * 0.3, h: T * 0.08, w1: T * 0.66, h1: T * 0.17, life: 0.95, col, a: 0.9, ease: 0.4, out: 0.6, back: true });
      for (let i = 0; i < 14; i++) P.add({ kind: K.glint, x: x + rnd(-0.5, 0.5) * T, y: gy - rnd(0, 0.5) * T, vy: -rnd(40, 110), w: 2, w1: rnd(4, 8), life: rnd(0.5, 0.9), col: Math.random() < 0.5 ? col : [0.6, 1, 0.85] }, rnd(0, 0.4));
    }
  }
  private setStatus(d: GfxEvents['status']): void {
    if (d.id in this.status) (this.status as Record<string, boolean>)[d.id] = d.on;
    if (d.id === 'chill') this.F.a.frostTo = d.on ? 0.5 : 0;
  }
  private heal(side: 'foe' | 'hero'): void {
    const P = this.K.P, b = side === 'hero' ? this.H : this.F, a = b.a, T = b.look?.tall ?? 100, g: RGB = [0.42, 1, 0.66];
    P.add({ kind: K.rune, x: a.hx, y: a.hy - 3, w: T * 0.25, h: T * 0.06, w1: T * 0.5, h1: T * 0.13, life: 0.7, col: g, a: 0.7, ease: 0.4, back: true });
    for (let i = 0; i < 13; i++) P.add({ kind: i % 3 ? K.dot : K.glint, x: a.hx + rnd(-0.4, 0.4) * T, y: a.hy - rnd(0, 0.35) * T, vy: -rnd(60, 150), w: i % 3 ? 1.6 : 3, w1: i % 3 ? 0.5 : 7, life: rnd(0.5, 0.95), col: g, sway: 14 }, rnd(0, 0.35));
    this.light(a.hx, a.hy - T * 0.4, T * 1.4, g, 0.6, 2.6);
  }

  // ---------------------------------------------------------------- the ultimate
  private ultStart(d: GfxEvents['ult']): void {
    const u = ULT[d.hero] ?? ULT.garrick, P = this.K.P, h = this.H.a, T = this.H.look?.tall ?? 110;
    this.ult = { hero: d.hero, t: 0, ms: d.ms, done: false };
    this.front = 'hero';
    this.dimC = [0.16 + u.b[0] * 0.14, 0.2 + u.b[1] * 0.14, 0.32 + u.b[2] * 0.16]; this.dimTo = 0.86;
    this.cam.pushTo = 0.06;
    h.outline = [u.a[0], u.a[1], u.a[2], 0.95];
    h.to({ sq: -0.05, lean: -0.05, y: -T * 0.03 }, 320, ease.out); h.tremble = 0.5;
    P.add({ kind: K.rune, x: h.hx, y: h.hy - 3, w: T * 0.3, h: T * 0.08, w1: T * 0.95, h1: T * 0.24, life: (d.ms / 1000) * 0.92, col: u.a, a: 1, ease: 0.16, out: 0.85, back: true });
    for (let i = 0; i < 46; i++) { const an = rnd(0, 6.28), r = T * rnd(0.8, 1.6), t = 0.34; P.add({ kind: K.streak, x: h.hx + Math.cos(an) * r, y: h.hy - T * 0.45 + Math.sin(an) * r, vx: (-Math.cos(an) * r) / t, vy: (-Math.sin(an) * r) / t, w: 6, h: 1.7, life: t, col: i % 2 ? u.a : u.b, align: 0.05, fin: 0.35 }, rnd(0, (d.ms / 1000) * 0.55)); }
    for (let i = 0; i < 24; i++) P.add({ kind: K.flame, x: h.hx + rnd(-0.4, 0.4) * T, y: h.hy - rnd(0, 0.15) * T, vy: -rnd(100, 240), w: rnd(4, 9), h: rnd(9, 20), w1: 1, h1: 3, life: rnd(0.4, 0.8), col: i % 2 ? u.a : u.b, a: 0.85, back: i % 2 === 0 }, rnd(0, (d.ms / 1000) * 0.6));
    this.light(h.hx, h.hy - T * 0.4, T * 2.4, u.a, 0.75, 0.6);
  }
  /** The signature blow, by hero. */
  private finisher(x: number, y: number, T: number): void {
    const s = this.ult!; s.done = true;
    const u = ULT[s.hero] ?? ULT.garrick, P = this.K.P, gy = this.F.a.hy, a = this.F.a;
    this.light(x, y, T * 3.2, u.a, 1.3, 2.2); this.jolt(13, 0.09);
    a.kick({ x: 300, lean: 2, sq: 2 });
    const again = (ms: number, n: number, f: (i: number) => void) => { for (let i = 0; i < n; i++) this.wait(i * ms, () => { f(i); this.blink(a, i % 2 ? u.b : WHITE, 0.7); a.kick({ x: 120, sq: 0.9 }); this.jolt(7); }); };
    switch (u.style) {
      case 'blades': again(62, 5, (i) => { P.cut(x + rnd(-0.1, 0.1) * T, y + rnd(-0.12, 0.12) * T, T * 0.9, T * 0.55, [-30, 40, -75, 12, -30][i] * DEG, i % 2 ? u.b : u.a, 0.36, 0, i % 2 === 1); }); break;
      case 'quake': again(110, 3, (i) => { P.ring(x, gy - 2, T * (0.9 + i * 0.35), u.a, { flat: 0.24, life: 0.5 }); P.shards(x, gy - 6, 9, [[0.42, 0.44, 0.5], [0.6, 0.58, 0.56], u.b], { v: 230, up: 380, size: T * 0.06, floor: gy }); P.puff(x, gy - 4, 6, [0.76, 0.76, 0.76], { v: 240, size: T * 0.16, a: 0.45, flat: 0.2 }); }); break;
      case 'volley': again(48, 9, () => { const p = this.spot(this.F); P.beam(p[0] - T * rnd(0.7, 1.1), p[1] - T * rnd(1, 1.5), p[0], p[1], T * 0.05, u.a, 0.2); P.sparks(p[0], p[1], 5, u.b, { v: 420 }); P.ring(p[0], p[1], T * 0.26, u.a, { life: 0.24 }); }); break;
      case 'lance': P.beam(-20, y + T * 0.05, this.W + 20, y - T * 0.05, T * 0.2, u.a, 0.55); P.beam(-20, y, this.W + 20, y, T * 0.06, WHITE, 0.36); again(90, 3, (i) => P.ring(x + i * T * 0.16, y, T * (0.4 + i * 0.2), u.b, { life: 0.4 })); break;
      case 'charge': again(100, 3, (i) => { P.ring(x, y, T * (0.7 + i * 0.4), i % 2 ? u.b : u.a, { life: 0.45 }); P.puff(x, gy - 4, 8, [0.85, 0.72, 0.62], { v: 260, size: T * 0.17, a: 0.5, flat: 0.25 }); P.sparks(x, y, 14, u.a, { v: 700, floor: gy }); }); break;
      case 'shadow': again(70, 5, (i) => { P.cut(x, y, T * 0.95, T * 0.34, [45, -45, 80, -10, 45][i] * DEG, i % 2 ? u.b : u.a, 0.32, 0, i % 2 === 0); P.puff(x, y, 3, [0.1, 0.12, 0.26], { size: T * 0.2, a: 0.6 }); }); break;
      case 'frost': a.frost = 1; a.frostTo = 0.7; this.wait(1200, () => { if (!this.status.chill) a.frostTo = 0; }); again(80, 4, (i) => { for (const s of [-1, 1]) P.add({ kind: K.spike, x: x + s * i * T * 0.2, y: gy - T * (0.36 - i * 0.05), w: T * 0.09, h: 1, w1: T * 0.12, h1: T * (0.42 - i * 0.06), rot: s * i * 0.12, life: 0.9, col: [0.66, 0.92, 1], a: 0.96, add: 0.12, out: 0.75, fin: 0.02, ease: 0.14 }); P.ring(x, gy - 2, T * (0.7 + i * 0.2), u.a, { flat: 0.24 }); P.puff(x, gy - 8, 4, [0.85, 0.96, 1], { v: 160, a: 0.4, add: 0.3, size: T * 0.16 }); }); break;
    }
    P.glint(x, y, T * 1.05, u.b, 0.42); P.glow(x, y, T * 0.75, u.a, 0.42, 0.32);
    P.sparks(x, y, 26, u.a, { v: 760, life: 0.7, size: 2.6, floor: gy });
    this.endUlt(420);
  }
  private endUlt(ms: number): void {
    this.wait(ms, () => { this.dimTo = 0; this.cam.pushTo = 0; const h = this.H.a; h.outline = null; h.tremble = 0; this.ult = null; });
  }

  // ---------------------------------------------------------------- simulation
  private tick(real: number): void {
    // hit-stop holds the fighters; light, camera and sparks live on, so the frozen frame still has energy
    let dt = real * this.speed;
    if (this.slowT > 0) { this.slowT -= real; dt *= this.slowMo; if (this.slowT <= 0) this.slowMo = 1; }
    const held = this.hold > 0;
    if (held) { this.hold -= real; for (const b of [this.H, this.F]) b.a.flash *= Math.exp(-real * 13); }
    const bodyDt = held ? 0 : dt, fxDt = held ? dt * 0.3 : dt;
    this.t += real;
    for (let i = this.later.length - 1; i >= 0; i--) { const l = this.later[i]; l.t -= bodyDt; if (l.t <= 0) { this.later.splice(i, 1); l.run(); } }
    const calm = this.o.calm();
    for (const b of [this.H, this.F]) {
      b.a.life += ((calm && !this.wind ? 0.45 : 1) - b.a.life) * Math.min(1, real * 3);
      const n = b.trailOn && bodyDt > 0 ? 6 : 1;
      for (let i = 0; i < n; i++) {
        b.a.update(bodyDt / n);
        const w = b.look?.weapons[0];
        if (b.trailOn && w && bodyDt > 0) { const p = b.a.weapon(w), f = b.a.foot(); b.trail.push({ tip: [p.tip[0] + f[0], p.tip[1] + f[1]], mid: [p.mid[0] + f[0], p.mid[1] + f[1]], t: 0 }); }
      }
      for (const s of b.trail) s.t += fxDt;
      while (b.trail.length && (b.trail[0].t > 0.15 || b.trail.length > 70)) b.trail.shift();
      if (b.ghost && (b.ghost.t += fxDt * 1000) > b.ghost.ms) b.ghost = null;
    }
    const c = this.cam;
    for (let i = 0; i < 2; i++) { const h = real / 2; c.vz += (-210 * c.z - 21 * c.vz) * h; c.z += c.vz * h; }
    c.push += (c.pushTo - c.push) * Math.min(1, real * 7);
    c.shake *= Math.exp(-real * 9.5);
    if (c.shake < 0.15) c.shake = 0;
    c.sx = c.shake * Math.sin(this.t * 83); c.sy = c.shake * 0.55 * Math.sin(this.t * 71 + 1);
    for (const l of this.lights) l.a *= Math.exp(-real * l.fade);
    this.dim += (this.dimTo - this.dim) * Math.min(1, real * 6);
    if (this.ult) { this.ult.t += dt * 1000; if (!this.ult.done && this.ult.t > this.ult.ms + 200) { this.ult.done = true; this.bless(); } }
    this.weather(real);
    this.emitters(fxDt);
    this.K.P.update(fxDt);
  }
  /** An ultimate that does not strike ends in a burst around the hero. */
  private bless(): void {
    const u = ULT[this.ult!.hero] ?? ULT.garrick, P = this.K.P, h = this.H.a, T = this.H.look?.tall ?? 110, c = h.chest();
    P.ring(h.hx, h.hy - 2, T * 1.2, u.a, { flat: 0.24, life: 0.5 }); P.ring(c[0], c[1], T, u.b, { life: 0.5 }); P.glint(c[0], c[1], T, u.b, 0.45);
    this.light(c[0], c[1], T * 3, u.a, 1.6, 2.4); this.jolt(6, 0.03); h.to({}, 300, ease.back); this.endUlt(160);
  }
  private weather(dt: number): void {
    const A = this.at;
    if (A.bolts) {
      this.boltAt -= dt;
      if (this.boltAt <= 0) { this.boltAt = rnd(6, 12); if (this.o.flash() && !this.o.calm()) { this.boltA = 0.55; this.wait(90, () => { this.boltA = 0.35; }); } }
    }
    this.boltA *= Math.exp(-dt * 7);
    if (this.boltA < 0.01) this.boltA = 0;
    if (this.o.calm()) return;
    const share = [0.35, 0.65, 1][this.q];
    for (const a of this.airN) if (Math.random() < (a.n * share * dt) / 3.4) this.air(a.kind);
  }
  /** One piece of the chapter's air. */
  private air(kind: AirKind): void {
    const P = this.K.P, W = this.W, H = this.Hh, x = rnd(-10, W + 10), y = rnd(H * 0.2, H), back = Math.random() < 0.6, rim = this.at.rim;
    if (P.list.length > P.max * 0.45) return;
    switch (kind) {
      case 'mote': P.add({ kind: K.glow, x, y, vx: rnd(-9, 9), vy: -rnd(3, 13), w: rnd(2, 4.4), life: rnd(3, 5), col: rim, a: 0.75, fin: 0.3, sway: 7, back }); break;
      case 'pollen': P.add({ kind: K.dot, x, y, vx: rnd(4, 16), vy: rnd(-10, 6), w: rnd(0.8, 1.7), life: rnd(3, 5), col: [1, 0.94, 0.7], a: 0.7, fin: 0.3, sway: 12, back }); break;
      case 'leaf': case 'petal': {
        const c: RGB = kind === 'petal' ? (Math.random() < 0.5 ? [1, 0.62, 0.7] : [1, 0.8, 0.84]) : this.o.chapter === 7 ? [0.82, 0.5, 0.24] : [0.42, 0.72, 0.38], z = rnd(3, 5.6);
        P.add({ kind: K.leaf, x: rnd(-W * 0.2, W * 0.9), y: rnd(-10, H * 0.35), vx: rnd(14, 38), vy: rnd(16, 34), w: z, h: z * 0.7, rot: rnd(0, 6), vr: rnd(-2.4, 2.4), life: rnd(4, 6), col: c, a: 0.95, add: 0, fin: 0.1, sway: 24, back }); break;
      }
      case 'spray': P.add({ kind: K.dot, x, y: H * rnd(0.6, 0.86), vx: rnd(-10, 16), vy: -rnd(16, 44), g: 26, w: rnd(0.8, 1.8), life: rnd(1.2, 2.4), col: [0.85, 1, 0.98], a: 0.6, fin: 0.2, back: true }); break;
      case 'wisp': { const z = rnd(3, 5); const v = { x, y: rnd(H * 0.3, H * 0.8), vx: rnd(-12, 12), vy: -rnd(4, 12), life: rnd(4, 6), sway: 18, fin: 0.3, back }; P.add({ kind: K.glow, ...v, w: z * 3, col: [0.55, 1, 0.55], a: 0.6, seed: 0.5 }); P.add({ kind: K.dot, ...v, w: z * 0.45, col: [0.9, 1, 0.85], a: 0.9, seed: 0.5 }); break; }
      case 'ember': P.add({ kind: K.dot, x, y: H * rnd(0.6, 1), vx: rnd(-8, 14), vy: -rnd(26, 74), w: rnd(0.9, 2.2), w1: 0.4, life: rnd(2, 3.6), col: [1, rnd(0.4, 0.62), 0.16], a: 0.95, fin: 0.12, sway: 18, back }); break;
      case 'candle': P.add({ kind: K.glow, x, y: rnd(H * 0.2, H * 0.7), vy: -rnd(3, 9), w: rnd(2.4, 4.6), life: rnd(3, 5), col: [1, 0.78, 0.5], a: 0.8, fin: 0.3, sway: 6, back: true }); break;
      case 'glint': P.glint(x, rnd(H * 0.16, H * 0.66), rnd(7, 15), [0.85, 0.97, 1], rnd(0.7, 1.3)); break;
      case 'dust': P.add({ kind: K.glow, x, y: rnd(H * 0.35, H), vx: rnd(10, 34), vy: rnd(-7, 3), w: rnd(1.6, 4), life: rnd(2.5, 4.5), col: [1, 0.82, 0.55], a: 0.55, fin: 0.3, sway: 8, back }); break;
      case 'splash': { const gy = H * rnd(0.8, 0.99); P.ring(x, gy, rnd(4, 8), [0.75, 0.88, 1], { flat: 0.32, life: 0.4, a: 0.6, back: true }); P.add({ kind: K.streak, x: rnd(0, W), y: rnd(-20, H * 0.4), vx: -100, vy: 720, w: 9, h: 0.7, life: 0.34, col: [0.72, 0.86, 1], a: 0.5, align: 0.02, fin: 0.1 }); break; }
      case 'ash': P.add({ kind: K.leaf, x, y: rnd(-10, H * 0.5), vx: rnd(-22, -4), vy: rnd(14, 30), w: rnd(1.4, 3), h: rnd(1, 2), rot: rnd(0, 6), vr: rnd(-2, 2), life: rnd(4, 6), col: [0.62, 0.64, 0.7], a: 0.8, add: 0, fin: 0.12, sway: 16, back }); break;
      case 'snow': P.add({ kind: K.dot, x, y: rnd(-12, H * 0.45), vx: rnd(-12, 12), vy: rnd(18, 42), w: rnd(0.9, 2.3), life: rnd(4, 6), col: [0.92, 0.97, 1], a: 0.85, add: 0.3, fin: 0.1, sway: 14, back }); break;
      case 'gull': if (Math.random() < 0.5) P.add({ kind: K.gull, x: -12, y: rnd(H * 0.2, H * 0.36), vx: rnd(24, 38), vy: rnd(-3, 2), w: rnd(4, 6.5), h: rnd(3, 4), life: 12, col: [0.94, 0.96, 1], a: 0.75, add: 0, fin: 0.02, out: 0.95, back: true }); break;
    }
  }
  /** Lasting states keep giving off their element; a wound-up foe gathers its power; the fallen burn to embers. */
  private emitters(dt: number): void {
    const P = this.K.P, a = this.F.a, T = this.F.look?.tall ?? 110, s = this.status;
    this.emit += dt;
    if (this.emit < 0.045) return;
    const n = this.emit; this.emit = 0;
    const roll = (perSec: number) => Math.random() < perSec * n;
    if (a.dead < 0) {
      if (s.burn && roll(9)) { const p = this.spot(this.F, 0.15, 0.95); P.add({ kind: K.flame, x: p[0], y: p[1], vy: -rnd(30, 80), w: rnd(0.03, 0.06) * T, h: rnd(0.07, 0.13) * T, w1: 1, h1: 3, life: rnd(0.35, 0.65), col: ELEM.ember, a: 0.9, add: 0.8, fin: 0.2 }); }
      if (s.chill && roll(4)) { const p = this.spot(this.F); P.add({ kind: K.dot, x: p[0], y: p[1], vy: rnd(12, 30), w: rnd(0.9, 1.9), life: 1, col: [0.8, 0.95, 1], a: 0.9, sway: 10 }); }
      if (this.foeT.hot && roll(3.4 * this.foeT.hot)) { const p = this.spot(this.F, 0, 0.7); P.add({ kind: K.dot, x: p[0], y: p[1], vy: -rnd(24, 66), w: rnd(0.8, 2), w1: 0.4, life: rnd(0.7, 1.3), col: this.foeT.glow, a: 0.9, sway: 16 }); }
      if (this.wind > 0) { const c = a.chest(), an = rnd(0, 6.28), r = T * rnd(0.35, 0.6); if (roll(26)) P.add({ kind: K.streak, x: c[0] + Math.cos(an) * r, y: c[1] + Math.sin(an) * r, vx: (-Math.cos(an) * r) / 0.3, vy: (-Math.sin(an) * r) / 0.3, w: 5, h: 1.3, life: 0.3, col: this.foeT.glow, align: 0.03, fin: 0.4 }); if (this.foeT.attack === 'magic' && roll(12)) P.glow(c[0] - T * 0.12, c[1], T * 0.26, this.foeT.glow, 0.5, 0.2); }
    } else if (a.dead < 0.85) for (let i = 0; i < 3; i++) { const p = this.spot(this.F); P.add({ kind: i ? K.dot : K.glow, x: p[0], y: p[1], vy: -rnd(40, 130), vx: rnd(-14, 34), w: i ? rnd(1, 2.6) : rnd(3, 6), w1: 0.4, life: rnd(0.6, 1.2), col: Math.random() < 0.5 ? this.foeT.glow : [1, 0.6, 0.28], sway: 26 }); }
    if (s.barrier && roll(3)) { const p = this.spot(this.H); P.add({ kind: K.glint, x: p[0], y: p[1], vy: -20, w: 2, w1: 6, life: 0.6, col: ELEM.ward }); }
    if (this.auraC && this.H.look?.weapons[0] && roll(5)) { const w = this.H.a.weapon(this.H.look.weapons[0]), f = this.H.a.foot(), k = Math.random(); P.add({ kind: K.dot, x: f[0] + w.mid[0] + (w.tip[0] - w.mid[0]) * k, y: f[1] + w.mid[1] + (w.tip[1] - w.mid[1]) * k, vy: -rnd(12, 34), w: rnd(0.9, 1.7), w1: 0.3, life: 0.8, col: [this.auraC[0], this.auraC[1], this.auraC[2]], sway: 8 }); }
    // star motes of a mythic weapon: one crimson, one aurora
    if (this.H.look?.weapons[0]?.art.myth && roll(6)) { const w = this.H.a.weapon(this.H.look.weapons[0]), f = this.H.a.foot(), k = rnd(-0.1, 1.05), c = Math.random() < 0.45; P.add({ kind: K.glint, x: f[0] + w.mid[0] + (w.tip[0] - w.mid[0]) * k + rnd(-9, 9), y: f[1] + w.mid[1] + (w.tip[1] - w.mid[1]) * k + rnd(-9, 9), vy: -rnd(8, 26), w: 1.6, w1: rnd(4, 7.5), life: rnd(0.5, 0.9), col: c ? [1, 0.5, 0.68] : [0.5, 0.95, 1], a: 0.95 }); }
  }

  // ---------------------------------------------------------------- drawing
  private tex(unit: number, t: WebGLTexture): void { this.gl.activeTexture(this.gl.TEXTURE0 + unit); this.gl.bindTexture(this.gl.TEXTURE_2D, t); }
  /** Compose a fighter (weapon, body, fingers over the grip) into its layer. */
  private compose(b: Body): void {
    const l = b.look, k = this.K, gl = this.gl, s = l && this.sprites.get(l.body);
    if (!l || !s || !b.cur) return;
    const a = b.a, m = k.mesh;
    gl.bindFramebuffer(gl.FRAMEBUFFER, b.cur.fb);
    gl.viewport(0, 0, b.cur.w, b.cur.h);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    m.use().i('uTex', 0).i('uMask', 1).v4('uBox', b.box[0], b.box[1], b.box[2], b.box[3]);
    this.tex(1, k.mask);
    const grid = a.deform();
    gl.bindBuffer(gl.ARRAY_BUFFER, k.gridBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, grid);
    const mesh = (fist: Float32Array | null, n: number) => {
      this.tex(0, s.tex);
      m.a4('uCm', l.cm).v4('uHalo', 0, 0, 0, 0).v2('uPx', l.W, l.H).i('uFn', n);
      if (fist) m.a4('uFist', fist);
      const cr = a.crack, fo = b === this.F && !n;
      m.v4('uCrack', fo && cr >= 1 ? 1 : 0, fo && cr >= 2 ? 1 : 0, fo && cr >= 3 ? 1 : 0, fo ? Math.min(1, a.crackA) : 0);
      m.v3('uGlow', a.core ? this.foeT.glow : [0.5, 0.87, 1]);
      m.v4('uCore', l.tune.chest[0], l.tune.chest[1] + 0.03, l.H * 0.26, fo && a.core ? 0.42 + 0.2 * Math.sin(this.t * 4.4) : 0);
      gl.bindVertexArray(k.gridVao); gl.drawElements(gl.TRIANGLES, k.nIdx, gl.UNSIGNED_SHORT, 0);
    };
    const weapon = (w: Look['weapons'][number]) => {
      const t = this.sprites.get(w.art.key); if (!t) return;
      const f = parseTint(w.art.tint), halo = this.auraC ?? f.glow;
      this.tex(0, t.tex);
      gl.bindVertexArray(k.quadVao); gl.bindBuffer(gl.ARRAY_BUFFER, k.quadBuf);
      // a mythic breathes: its colours drift like the northern lights
      const cm = w.art.myth ? parseTint(`hue-rotate(${Math.round(15 * Math.sin(this.t * 1.3))}deg) brightness(${(1.07 + 0.07 * Math.sin(this.t * 2.2)).toFixed(2)})`).m : f.m;
      m.a4('uCm', cm).i('uFn', 0).v4('uCrack', 0, 0, 0, 0).v4('uCore', 0, 0, 1, 0);
      if (halo) {
        const r = l.tall * 0.055 * (1 + 0.16 * Math.sin(this.t * 2.6));
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, a.weapon(w, r * 1.1).quad);
        m.v4('uHalo', halo[0], halo[1], halo[2], halo[3] * 0.95).v2('uPx', r / w.width, r / w.height); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
      const quad = a.weapon(w).quad;
      for (let i = 0; i < 16; i += 4) { a.bx0 = Math.min(a.bx0, quad[i]); a.bx1 = Math.max(a.bx1, quad[i]); a.by0 = Math.min(a.by0, quad[i + 1]); a.by1 = Math.max(a.by1, quad[i + 1]); }
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, quad);
      m.v4('uHalo', 0, 0, 0, 0); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };
    for (const w of l.weapons) if (w.behind) weapon(w);
    mesh(null, 0);
    for (const w of l.weapons) if (!w.behind) weapon(w);
    for (const w of l.weapons) if (!w.behind) {
      const f = new Float32Array(8); f.set([w.hx / l.W, w.hy / l.H, w.hr, 0]);
      if (w.hand2) f.set([w.hand2.x / l.W, w.hand2.y / l.H, w.hand2.r, 0], 4);
      mesh(f, w.hand2 ? 2 : 1);
    }
  }
  private actor(b: Body, mode: 'shadow' | 'body' | 'ghost'): void {
    const l = b.look, L = mode === 'ghost' ? b.old : b.cur, k = this.K, gl = this.gl, a = b.a;
    if (!l || !L || (mode === 'ghost' && !b.ghost) || !this.sprites.has(l.body)) return;
    const p = k.act, A = this.at, hero = b === this.H, f = mode === 'ghost' ? [b.ghost!.x, b.ghost!.y] : a.foot();
    // a tight quad: only the figure's own bounds (plus room for weapon, glow and smear) are shaded
    let [x0, y0, w, h] = b.box;
    if (mode !== 'ghost') { const pad = l.tall * 0.13 + Math.min(l.tall * 0.3, Math.abs(a.vx) * 0.026); const X0 = Math.max(x0, a.bx0 - pad), Y0 = Math.max(y0, a.by0 - pad), X1 = Math.min(x0 + w, a.bx1 + pad), Y1 = Math.min(y0 + h, a.by1 + pad); x0 = X0; y0 = Y0; w = X1 - X0; h = Y1 - Y0; }
    p.v4('uRect', f[0] + x0, f[1] + y0, w, h).v4('uUv', (x0 - b.box[0]) / b.box[2], (y0 - b.box[1]) / b.box[3], (x0 + w - b.box[0]) / b.box[2], (y0 + h - b.box[1]) / b.box[3]);
    const px = 1 / b.box[2], py = 1 / b.box[3];
    p.v2('uPx', px, py);
    this.tex(0, L.tex);
    const solid = a.dead < 0 ? 1 : 1 - a.dead;
    if (mode === 'shadow') p.v4('uSk', hero ? -0.42 : 0.42, 0.17, a.hy + 1, 1).v4('uSh', A.bot[0] * 0.03, A.bot[1] * 0.045, A.bot[2] * 0.1, 0.42 * solid * a.alpha * (l.float ? 0.6 : 1));
    else p.v4('uSk', 0, 0, 0, 0).v4('uSh', 0, 0, 0, 0);
    if (mode === 'ghost') {
      const g = b.ghost!, t = g.t / g.ms;
      p.v4('uFlash', g.col[0], g.col[1], g.col[2], 0.55).f('uA', 0.55 * (1 - t) * (1 - t)).v4('uOut', 0, 0, 0, 0).v4('uEdge', 0, 0, 0, 0).v4('uFrost', 0, 0, 0, 0).v2('uSmear', 0, 0).f('uHt', 0);
    } else {
      const sm = Math.min(l.tall * 0.3, Math.abs(a.vx) * 0.026) * Math.sign(a.vx), on = Math.abs(sm) > 2.5;
      const wound = this.wind > 0 && !hero ? this.wind * (0.5 + 0.25 * Math.sin(this.t * 13)) : 0, o = a.outline;
      p.v2('uSmear', on ? -sm * px : 0, 0).v4('uFlash', a.flashCol[0], a.flashCol[1], a.flashCol[2], a.flash);
      if (wound > 0) p.v4('uOut', 1, 0.3, 0.2, wound); else if (o) p.v4('uOut', o[0], o[1], o[2], a.outlineA * (0.85 + 0.15 * Math.sin(this.t * 3))); else p.v4('uOut', 0, 0, 0, 0);
      p.v4('uFrost', 0.68, 0.9, 1, a.frost).f('uHt', l.hot * (0.24 + 0.12 * Math.sin(this.t * 5.3) + 0.08 * Math.sin(this.t * 12.7)));
      const g = this.foeT.glow; p.v4('uEdge', g[0] * 0.5 + 0.5, g[1] * 0.5 + 0.25, g[2] * 0.5 + 0.08, a.dead > 0 ? a.dead : 0).f('uA', a.alpha);
    }
    const d = 1 - this.dim * 0.45, own = this.ult && hero ? 1 : d;
    p.v3('uTop', A.top.map((v) => v * own)).v3('uBot', A.bot.map((v) => v * own * 0.97)).v3('uRim', A.rim.map((v) => v * (0.62 + this.boltA)));
    p.v2('uRimD', (hero ? -1.5 : 1.5) * px, -1.7 * py);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  private draw(): void {
    const gl = this.gl, k = this.K, bg = this.sprites.get(this.o.bgKey);
    if (!bg || gl.isContextLost() || !this.W) return;
    if (!this.H.look || !this.F.look || !this.H.cur || !this.F.cur) return;
    if (this.resized && !this.manual) { this.resized = false; if (this.o.arena.clientWidth !== this.W) this.layout(); }
    const W = this.W, H = this.Hh, c = this.cam, A = this.at;
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.disable(gl.DEPTH_TEST);
    this.compose(this.H);
    if (this.F.a.dead < 1) this.compose(this.F);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    // camera: a slow breath of the frame, pushes for wind-ups and ultimates, a punch on impact
    const drift = Math.sin(this.t * 0.17), z = 1 + c.push + c.z + 0.006 + 0.006 * Math.sin(this.t * 0.23);
    const fx = this.ult && !this.ult.done ? this.H.a.hx : c.fx, fy = c.fy, cx = fx * (1 - z) + c.sx, cy = fy * (1 - z) + c.sy + Math.max(0, z - 1) * H * 0.06;
    // backdrop
    const asp = bg.w / bg.h, ar = W / H, dv0 = Math.min(A.floor[1] * 0.965, (0.93 * asp) / ar), zb = 1 + (z - 1) * 0.6;
    const dv = dv0 / zb, du = (dv * ar) / asp, fu = fx / W, fvv = fy / H;
    const u0 = 0.5 - (dv0 * ar) / asp / 2 + fu * ((dv0 * ar) / asp - du) - (c.sx / W) * du * 0.6, v0 = A.floor[1] - dv0 + fvv * (dv0 - dv) - (c.sy / H) * dv * 0.6;
    const b = k.back.use();
    this.tex(0, bg.tex); this.tex(1, k.noise);
    b.i('uTex', 0).i('uNoise', 1).v4('uView', u0, Math.max(0, v0), du, dv).f('uT', this.t % 600).f('uPar', drift * 0.012).f('uAsp', asp).f('uQ', this.q).f('uHaze', A.haze ?? 0).f('uAur', this.q ? A.aurora ?? 0 : 0).f('uRain', A.rain ?? 0).f('uBolt', this.boltA).f('uDim', this.dim).v3('uDimC', this.dimC).a4('uCm', this.bgCm);
    const fg = A.fog ?? [0, 0, 0, 0]; b.v4('uFog', fg[0], fg[1], fg[2], fg[3]).f('uFogY', A.fogY ?? 0.6).v3('uWater', A.water ?? [0, 0, 0]);
    b.v3('uRays', this.q ? A.rays ?? [0, 0, 0] : [0, 0, 0]).v3('uRaysC', A.raysC ?? WHITE);
    const sw = A.sway ?? [], n = this.q ? Math.min(5, sw.length) : Math.min(2, sw.length), s1 = new Float32Array(20), s2 = new Float32Array(20);
    for (let i = 0; i < n; i++) { const s = sw[i]; s1.set([s[0], s[1], s[2], s[3]], i * 4); s2.set([s[4], s[5], s[6], s[7]], i * 4); }
    b.i('uSn', n).a4('uSw', s1).a4('uSp', s2);
    const ls = A.lights ?? [], l1 = new Float32Array(24), l2 = new Float32Array(18), nl = Math.min(6, ls.length);
    for (let i = 0; i < nl; i++) { const l = ls[i]; l1.set([l[0], l[1], l[2], l[6]], i * 4); l2.set([l[3], l[4], l[5]], i * 3); }
    b.i('uLn', nl).a4('uLi', l1).a3('uLc', l2);
    const f1 = new Float32Array(8), f2 = new Float32Array(8), fc = new Float32Array(6);
    this.lights.forEach((l, i) => { const on = l.a > 0.02 ? l.a : 0; f1.set([(l.x * z + cx) / W, (l.y * z + cy) / H, (l.r * 1.25) / W, on * 0.42], i * 4); f2.set([l.x, l.y, l.r, on], i * 4); fc.set(l.c, i * 3); });
    b.a4('uFl', f1).a3('uFc', fc);
    gl.bindVertexArray(k.empty); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    // air behind the fighters, their shadows, then the fighters: whoever acts stands in front
    const part = (back: boolean) => { const p = k.part.use(); this.tex(1, k.noise); p.i('uNoise', 1).v3('uCam', [z, cx, cy]).v2('uRes', W, H); k.P.draw(back); };
    part(true);
    const order = this.front === 'hero' ? [this.F, this.H] : [this.H, this.F];
    const act = () => { gl.bindVertexArray(k.empty); return k.act.use().i('uTex', 0).i('uNoise', 1).v3('uCam', [z, cx, cy]).v2('uRes', W, H).f('uT', this.t % 600).a4('uFl', f2).a3('uFc', fc); };
    act(); this.tex(1, k.noise);
    for (const o of order) if (o.a.dead < 1) { this.actor(o, 'shadow'); }
    for (const o of order) {
      if (o.a.dead >= 1) continue;
      if (o.ghost) { act(); this.actor(o, 'ghost'); }
      act(); this.actor(o, 'body');
      this.ribbon(o, z, cx, cy);
    }
    part(false);
    if (!this.on && this.sprites.has(this.H.look.body) && this.sprites.has(this.F.look.body) && !this.o.reduced()) this.show(true);
  }
  /** The blade's path over the last moments. */
  private ribbon(b: Body, z: number, cx: number, cy: number): void {
    const T = b.trail, n = Math.min(70, T.length), gl = this.gl, k = this.K;
    if (n < 3) return;
    const d = new Float32Array(n * 8);
    for (let i = 0; i < n; i++) { const p = T[T.length - n + i], u = Math.pow(Math.max(0, 1 - p.t / 0.15), 0.75) * Math.min(1, i / 9); d.set([p.mid[0], p.mid[1], u, 0, p.tip[0], p.tip[1], u, 1], i * 8); }
    k.rib.use().v3('uCam', [z, cx, cy]).v2('uRes', this.W, this.Hh).v4('uC', this.fam.color[0], this.fam.color[1], this.fam.color[2], 0.95);
    gl.bindVertexArray(k.ribVao); gl.bindBuffer(gl.ARRAY_BUFFER, k.ribBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, d);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, n * 2);
  }
}

function body(side: 'hero' | 'foe'): Body { return { a: new Actor(side), cur: null, old: null, box: [0, 0, 1, 1], ghost: null, trail: [], trailOn: 0, glow: null, look: null }; }
const tints = new Map<string, ReturnType<typeof parseFilter>>();
function parseTint(css = ''): ReturnType<typeof parseFilter> { let t = tints.get(css); if (!t) { t = parseFilter(css); tints.set(css, t); } return t; }
