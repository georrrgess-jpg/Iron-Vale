/**
 * Chest unboxing choreography (presentation only: the outcome is committed before any of this runs).
 *
 * 1. Drop    the chest falls in with weight: shadow, squash, dust, a camera knock.
 * 2. Charge  five steps, one per tap (left alone it charges by itself after the first tap). Every step turns the seal a
 *            notch and opens another crack of light in the chest. The light hints at the best rarity inside and may upgrade
 *            on the way: white, blue, then violet, gold or crimson. It never promises more than the chest holds.
 * 3. Break   a hit-stop, the seal bursts, the rendered lid sequence plays and a pillar of light erupts.
 * 4. Launch  every item leaves the chest as a comet in its rarity colour and lands face down.
 * 5. Reveal  the cards turn one by one. Common: a quick flip. Rare: a crisp flip and a blue ring. Epic: the card shakes, a
 *            violet shockwave. Legendary: slow motion under sun rays. Mythic: a crimson and cyan aurora storm and its own
 *            title card.
 * 6. Summary the best item flies to its place on the result card and the parts stamp in (NEW tag, stats, one next action).
 *
 * A tap speeds the scene up, a second tap (or Skip, always on screen) goes straight to the result.
 * One clock drives everything (UnboxFx.onTick): timers, WAAPI animations and the particle canvas share `rate`, and a
 * hit-stop pauses all three together. Transforms and opacity only; the chest and the light are two canvases.
 * Reduced motion: no drop, shake, flash or particles; a tap opens the chest with a short fade in the rarity colour.
 */
import { h } from './dom';
import { CHEST_BOX, chestKey, type ChestTier } from './chest_art';
import { UnboxFx, aurora, beam, easeInOut, easeOut, clamp01, env, glow, rnd, rayFan, sunRays } from './unbox_fx';
import { img } from '../game/assets';
import { sfx, buzz, unlockAudio, vo } from '../game/audio';
import { store } from '../app/store';
import { itemArt } from './components';
import { shakeNode, watchFrameBudget, flyTo } from './juice';
import type { ChestOutcome, Rarity } from '../core/types';

const RANK: Record<Rarity, number> = { common: 0, rare: 1, epic: 2, legendary: 3, mythic: 4 };
/** Per-tier pacing (ms). `gap`: the self-charge interval; `lid`: the lid sequence; `wind` / `flip` / `hold`: the card reveal. */
const TIER = {
  common:    { gap: 190, stop: 60,  lid: 380, fly: 420, wind: 60,   flip: 240, hold: 90,   settle: 300, stamp: 40,  banner: 90,  chip: 60,  acts: 60,  flash: 0.25, shake: 3 },
  rare:      { gap: 220, stop: 80,  lid: 400, fly: 460, wind: 120,  flip: 280, hold: 200,  settle: 320, stamp: 50,  banner: 110, chip: 80,  acts: 70,  flash: 0.4,  shake: 5 },
  epic:      { gap: 270, stop: 110, lid: 440, fly: 500, wind: 420,  flip: 320, hold: 380,  settle: 360, stamp: 70,  banner: 140, chip: 100, acts: 90,  flash: 0.55, shake: 8 },
  legendary: { gap: 380, stop: 180, lid: 760, fly: 640, wind: 900,  flip: 980, hold: 1050, settle: 440, stamp: 140, banner: 300, chip: 220, acts: 240, flash: 0.9,  shake: 11 },
  mythic:    { gap: 430, stop: 240, lid: 860, fly: 700, wind: 1150, flip: 900, hold: 1900, settle: 480, stamp: 150, banner: 320, chip: 240, acts: 260, flash: 1,    shake: 14 },
} as const;
const COL: Record<Rarity, readonly string[]> = {
  common: ['#dff2ff', '#a9cbe6', '#ffffff'],
  rare: ['#3b9dff', '#9fd0ff', '#ffffff'],
  epic: ['#a83cff', '#d79bff', '#ffffff'],
  legendary: ['#ff9a1f', '#ffcf80', '#fff3dc'],
  mythic: ['#ff2f5f', '#36e6ff', '#ffffff'],
};
const W = '#dff2ff', B = '#3b9dff', V = '#a83cff', G = '#ff9a1f', C = '#ff2f5f';
/** The colour of the light after each charge step. Honest: a step never hints above the real rarity. */
const HINT: Record<Rarity, readonly string[]> = { common: [W, W, W, W, W], rare: [W, W, B, B, B], epic: [W, B, B, V, V], legendary: [W, B, B, G, G], mythic: [W, B, G, G, C] };
const HINT_RANK: Record<string, number> = { [W]: 0, [B]: 1, [V]: 2, [G]: 3, [C]: 4 };
const HINT_RARITY: readonly Rarity[] = ['common', 'rare', 'epic', 'legendary', 'mythic'];
const STEPS = 5, AUTO_OPEN_MS = 5000;

/** The opening sheet (scripts/blender/chests_pack.py): 4 columns, cells 0..9 the opening, then the turning seal. */
const CELL = 520, COLS = 4, LOCK_PX = 160, OPEN_CELLS = 10, SZ = 640;
interface Geo { lock: [number, number]; mouth: [number, number, number]; seam: [number, number][]; pool?: [number, number][]; spread: number }
/** Landmarks in the square frame: the seal, the open mouth (x, y, half width), the line between lid and body, the pool of light inside. */
const CHEST_POOL: [number, number][] = [[0.274, 0.572], [0.356, 0.508], [0.77, 0.554], [0.694, 0.634]];
const CHEST_SEAM: [number, number][] = [[0.171, 0.57], [0.42, 0.613], [0.7, 0.658], [0.814, 0.539]];
const GEO: Record<ChestTier, Geo> = {
  victory: { lock: [0.42, 0.632], mouth: [0.52, 0.57, 0.22], seam: CHEST_SEAM, pool: CHEST_POOL, spread: 1 },
  epic: { lock: [0.42, 0.635], mouth: [0.52, 0.57, 0.22], seam: CHEST_SEAM, pool: CHEST_POOL, spread: 1 },
  free: { lock: [0.413, 0.645], mouth: [0.51, 0.578, 0.19], seam: [[0.205, 0.58], [0.426, 0.618], [0.668, 0.658], [0.78, 0.545]], pool: [[0.292, 0.576], [0.372, 0.524], [0.722, 0.573], [0.662, 0.636]], spread: 0.9 },
  vault: { lock: [0.5, 0.553], mouth: [0.5, 0.52, 0.17], seam: [[0.354, 0.675], [0.461, 0.733], [0.651, 0.697]], spread: 0.8 },
};

/** A small extra that came out of the same chest (a rune, XP): it lands and turns before the item. */
export interface UnboxExtra { rarity: Rarity; art: HTMLElement; label: string; sub?: string }
export interface ResultParts { view: HTMLElement; tags: HTMLElement; art: HTMLElement; name: HTMLElement; chip: HTMLElement; extra: HTMLElement[]; actions: HTMLElement; more: HTMLElement; skin: boolean; artSize: number; dup?: boolean; tokens?: number; onChip?: () => void }
export interface UnboxCtl {
  el: HTMLElement;
  chestBtn: HTMLButtonElement;
  start(): void;
  /** Jump to the result at once (Skip button / back). */
  skip(): void;
  destroy(): void;
  /** Called by the owner of the result view when it is built (hidden) so the stage can fly the item in and stamp the parts. */
  enter(parts: ResultParts): void;
  /** Finish every running entrance animation (tap to advance). */
  fast(): void;
  /** Tap anywhere: charge a step, speed the scene up, or finish the entrance (whichever stage is running). */
  advance(): void;
  readonly entering: boolean;
  stats(): { frames: number; slow: number; max: number };
}
export interface UnboxOpts {
  /** a shorter show (repeated duplicates in one sitting) */
  quick: boolean;
  chain?: number; chest?: ChestTier;
  /** item name for the legendary and mythic title card */
  title?: string;
  extras?: UnboxExtra[];
  onBlast: (c: UnboxCtl) => void;
  /** the summary starts to stamp in (the owner removes its Skip button) */
  onSettled?: () => void;
}

interface Crack { pts: [number, number][]; w: number }
/** One branching crack from near the seal outwards, in frame units. */
function crack(o: [number, number], ang: number, len: number, w: number): Crack[] {
  const out: Crack[] = [], pts: [number, number][] = [[o[0] + Math.cos(ang) * 0.07, o[1] + Math.sin(ang) * 0.055]];
  let a = ang; const n = 7;
  for (let i = 0; i < n; i++) {
    a = ang + rnd(-0.62, 0.62);
    const [x, y] = pts[pts.length - 1], d = (len / n) * rnd(0.75, 1.25);
    pts.push([x + Math.cos(a) * d, y + Math.sin(a) * d * 0.85]);
    if (i > 1 && i < 6 && Math.random() < 0.45) {
      const b = a + (Math.random() < 0.5 ? -1 : 1) * rnd(0.6, 1.1), q: [number, number][] = [pts[pts.length - 1]];
      for (let j = 0; j < 3; j++) q.push([q[j][0] + Math.cos(b + rnd(-0.4, 0.4)) * len * 0.085, q[j][1] + Math.sin(b + rnd(-0.4, 0.4)) * len * 0.075]);
      out.push({ pts: q, w: w * 0.55 });
    }
  }
  out.unshift({ pts, w });
  return out;
}

export function createUnbox(out: ChestOutcome, o: UnboxOpts): UnboxCtl {
  const rar: Rarity = RANK[out.rarity] === undefined ? 'common' : out.rarity, tier = RANK[rar], T = TIER[rar];
  const mythic = tier >= 4, high = tier >= 3, cols = COL[rar], hints = HINT[rar];
  const chestTier: ChestTier = o.chest ?? (out.chest === 'vault' ? 'vault' : 'victory'), geo = GEO[chestTier];
  const reduced = () => store.reduced;
  const flashOn = () => store.save.settings.flash;
  const budget = watchFrameBudget();
  const fx = new UnboxFx(budget.low, reduced);
  const rayCols = mythic ? ['#ff1f52', '#06b8ff'] : ['#ff8a1a', '#ffc04d'];
  if (high && !reduced()) ([1, 5] as const).forEach((s, i) => window.setTimeout(() => rayFan(rayCols, s), 650 + i * 120));   // ready before the first tap needs them
  const lay = (cls: string) => h('i', { class: cls, 'aria-hidden': 'true' });

  // ------------------------------------------------------------ the stage
  const outer = h('div', { class: `rvl-stage ub r-${rar} t-${chestTier}` });
  /** The camera: everything lives in here, oversized by 16px so a shake or push never shows an edge. */
  const root = h('div', { class: 'ub-cam' });
  outer.append(root);
  const sprite = h('canvas', { class: 'ub-sprite', width: SZ, height: SZ, 'aria-hidden': 'true' });
  const jit = h('div', { class: 'ub-jit' }, sprite);
  const body = h('div', { class: 'ub-body' }, jit);
  const floor = lay('ub-floor'), pool = lay('ub-pool');
  const chestBtn = h('button', { class: 'rvl-chest', type: 'button', 'aria-label': 'Open the chest' }, pool, floor, body);
  const fill = lay('ub-fill'), promptTxt = h('b', null, 'Tap to open');
  const prompt = h('div', { class: 'rvl-prompt', 'aria-hidden': 'true' }, h('span', { class: 'ub-pill' }, fill, promptTxt));
  const dim = lay('ub-dim'), flash = lay('ub-flash'), cards = h('div', { class: 'ub-cards', 'aria-hidden': 'true' });
  const title = high ? h('div', { class: 'ub-title', 'aria-hidden': 'true' }, h('small', null, rar), h('b', null, o.title ?? ''), h('i')) : null;
  const bars = mythic ? [lay('ub-bar t'), lay('ub-bar b')] : [];
  const chain = o.chain ?? 0;
  root.append(dim, chestBtn, fx.el, cards, ...bars, ...(title ? [title] : []), flash, prompt);
  if (chain >= 1) outer.append(h('div', { class: 'ub-chainpill', 'aria-hidden': 'true' }, h('b', null, `Chest ${chain + 1}`), h('span', null, 'in a row')));

  // ------------------------------------------------------------ one clock for timers, animations and particles
  let rate = 1, clock = 0, queue: { at: number; fn: () => void }[] = [];
  const anims = new Set<Animation>();
  const later = (fn: () => void, ms: number) => { queue.push({ at: clock + ms, fn }); };
  const A = (el: Element, frames: Keyframe[], opts: KeyframeAnimationOptions): Animation => {
    const a = el.animate(frames, { fill: 'both', ...opts });
    if (rate !== 1) a.updatePlaybackRate(rate);
    anims.add(a);
    const drop = () => anims.delete(a);
    a.addEventListener('finish', drop); a.addEventListener('cancel', drop);
    return a;
  };
  const setRate = (r: number) => { rate = r; fx.rate = r; anims.forEach((a) => a.updatePlaybackRate(r)); };
  /** Hit-stop: the clock, the particles and every animation hold their breath together, so nothing drifts apart. */
  const freeze = (ms: number) => {
    if (ms <= 0 || reduced() || rate > 1) return;
    const held = [...anims].filter((a) => a.playState === 'running');
    held.forEach((a) => a.pause());
    fx.hold(ms);
    window.setTimeout(() => held.forEach((a) => { if (a.playState === 'paused') a.play(); }), ms);
  };

  // ------------------------------------------------------------ the chest sprite
  const load = (key: string): HTMLImageElement => { const im = new Image(); im.decoding = 'async'; im.src = img(key); void im.decode?.().catch(() => undefined).then(() => { spriteDirty = true; }); return im; };
  let spriteDirty = true;
  const still = load(chestKey(chestTier)), sheet = load(`${chestKey(chestTier)}_seq`);
  const ready = (im: HTMLImageElement) => im.complete && im.naturalWidth > 0;
  const sg = sprite.getContext('2d')!;
  /** charge steps taken (seal and cracks follow it smoothly), and the lid: -1 closed, else a cell position 0..9 */
  let steps = 0, seal = 0, lid = -1;
  let hintFrom = W, hintTo = W, hintK = 1;
  const groups: { c: Crack[]; k: number }[] = Array.from({ length: STEPS }, (_, i) => {
    const base = [-0.35, 2.75, 0.5, -2.5, 1.9][i] + rnd(-0.25, 0.25), len = (0.2 + i * 0.045) * geo.spread;
    return { c: [...crack(geo.lock, base, len * 1.25, 1 + i * 0.12), ...(i > 1 ? crack(geo.lock, base + Math.PI + rnd(-0.5, 0.5), len, 0.8) : [])], k: 0 };
  });
  const line = (g: CanvasRenderingContext2D, pts: [number, number][], k: number, s: number) => {
    const n = (pts.length - 1) * k; g.beginPath(); g.moveTo(pts[0][0] * s, pts[0][1] * s);
    for (let i = 1; i < pts.length; i++) { const f = clamp01(n - i + 1); if (f <= 0) break; const [ax, ay] = pts[i - 1], [bx, by] = pts[i]; g.lineTo((ax + (bx - ax) * f) * s, (ay + (by - ay) * f) * s); }
  };
  const cell = (i: number, a = 1) => { sg.globalAlpha = a; sg.drawImage(sheet, (i % COLS) * CELL, Math.floor(i / COLS) * CELL, CELL, CELL, 0, 0, SZ, SZ); };
  const paint = () => {
    sg.globalCompositeOperation = 'source-over'; sg.globalAlpha = 1;
    sg.clearRect(0, 0, SZ, SZ);
    const seq = ready(sheet);
    if (lid >= 0 && seq) {
      cell(Math.min(OPEN_CELLS - 1, Math.floor(lid)));
      const a = clamp01((lid - 3) / 2);
      if (geo.pool && a > 0) {
        // the light inside takes the colour of the best rarity
        const [px, py] = geo.mouth, gr = sg.createRadialGradient(0, 0, 0, 0, 0, 0.27 * SZ);
        gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.35, cols[1]); gr.addColorStop(1, cols[0]);
        sg.save(); sg.globalAlpha = a; sg.beginPath(); geo.pool.forEach(([x, y], n) => (n ? sg.lineTo(x * SZ, y * SZ) : sg.moveTo(x * SZ, y * SZ))); sg.closePath(); sg.clip();
        sg.translate(px * SZ, py * SZ); sg.scale(1, 0.42); sg.fillStyle = gr; sg.fillRect(-SZ, -SZ, SZ * 2, SZ * 2); sg.restore();
      }
    } else if (ready(still)) {
      const [x, y, w, hh] = CHEST_BOX[chestTier];
      sg.drawImage(still, x * SZ, y * SZ, w * SZ, hh * SZ);
      if (seq && seal > 0.02) {
        if (chestTier === 'vault') { const i = seal < 2.5 ? 10 : 11, k = seal < 2.5 ? seal / 2 : 1; if (i === 11) { sg.clearRect(0, 0, SZ, SZ); } cell(i, clamp01(k)); }
        else {
          const i = Math.min(4, Math.max(0, Math.ceil(seal) - 1)), r = 0.15 * SZ, sx = 2 * CELL + (i % 3) * LOCK_PX, sy = 2 * CELL + Math.floor(i / 3) * LOCK_PX;
          sg.globalAlpha = 1; sg.drawImage(sheet, sx, sy, LOCK_PX, LOCK_PX, geo.lock[0] * SZ - r, geo.lock[1] * SZ - r, r * 2, r * 2);
        }
      }
    }
    if (steps <= 0 || lid >= 3) { sg.globalAlpha = 1; return; }
    // light through the cracks and the seam, clipped to the chest itself
    const fade = lid < 0 ? 1 : 1 - lid / 3, c = hintK > 0.5 ? hintTo : hintFrom, hot = 1 + (hintK < 1 ? 1 - hintK : 0) * 1.4;
    sg.globalCompositeOperation = 'source-atop'; sg.lineJoin = 'round'; sg.lineCap = 'round';
    for (const gr of groups) {
      if (gr.k <= 0) continue;
      for (const [lw, col, al] of [[26, c, 0.24], [11, c, 0.8], [3.6, '#ffffff', 1]] as const) for (const q of gr.c) { line(sg, q.pts, gr.k, SZ); sg.strokeStyle = col; sg.globalAlpha = al * fade; sg.lineWidth = lw * q.w * hot; sg.stroke(); }
    }
    const sk = clamp01((steps - 1) / 4);
    if (sk > 0) for (const [lw, col, al] of [[34, c, 0.3], [13, c, 0.75], [4, '#ffffff', 0.95]] as const) { line(sg, geo.seam, 1, SZ); sg.strokeStyle = col; sg.globalAlpha = al * sk * fade; sg.lineWidth = lw * (0.5 + sk * 0.5); sg.stroke(); }
    sg.globalAlpha = 1; sg.globalCompositeOperation = 'source-over';
  };

  // ------------------------------------------------------------ measuring
  /** Camera scale right now: rect measurements are divided by it so effects land on the right spot. */
  const sc = () => { const w = root.offsetWidth; return w ? root.getBoundingClientRect().width / w : 1; };
  const loc = (r: DOMRect) => { const rr = root.getBoundingClientRect(), s = sc(); return { x: (r.left + r.width / 2 - rr.left) / s, y: (r.top + r.height / 2 - rr.top) / s, w: r.width / s, h: r.height / s, l: (r.left - rr.left) / s, t: (r.top - rr.top) / s }; };
  /** A point of the chest frame in stage px (the resting place, ignoring the running drop or punch). */
  const at = (u: number, v: number) => ({ x: chestBtn.offsetLeft - chestBtn.offsetWidth / 2 + u * chestBtn.offsetWidth, y: chestBtn.offsetTop - chestBtn.offsetHeight / 2 + v * chestBtn.offsetHeight });
  const size = () => chestBtn.offsetWidth;
  /** The chest mouth where it is drawn right now (the chest recoils while the beam still burns). */
  const mouthNow = () => { const r = loc(chestBtn.getBoundingClientRect()); return { x: r.l + geo.mouth[0] * r.w, y: r.t + geo.mouth[1] * r.h }; };

  // ------------------------------------------------------------ state
  type Phase = 'idle' | 'charge' | 'break' | 'open' | 'done';
  let phase: Phase = 'idle', blasted = false, entering = false, gone = false, skipped = false;
  let lidAt = -1, lastTap = 0, openAt = 0, amp = 0, waiting: HTMLElement | null = null;
  let glowLight: ReturnType<UnboxFx['shape']> | null = null;
  let enterAnims: Animation[] = [];

  fx.onTick = (ms) => {
    clock += ms;
    if (queue.length) { const due = queue.filter((q) => q.at <= clock).sort((a, b) => a.at - b.at); if (due.length) { queue = queue.filter((q) => q.at > clock); for (const d of due) d.fn(); } }
    if (gone) return;
    // the seal and the cracks ease towards the current step
    if (phase === 'charge' || phase === 'break') {
      if (seal < steps) { seal = Math.min(steps, seal + ms / 90); spriteDirty = true; }
      groups.forEach((g, i) => { if (i < steps && g.k < 1) { g.k = Math.min(1, g.k + ms / 170); spriteDirty = true; } });
      if (hintK < 1) { hintK = Math.min(1, hintK + ms / 260); spriteDirty = true; }
      const a = amp * (phase === 'break' ? 1.6 : 1);
      jit.style.transform = a > 0.2 ? `translate(${(Math.sin(clock / 13) * a).toFixed(1)}px, ${(Math.cos(clock / 9) * a * 0.5).toFixed(1)}px) rotate(${(Math.sin(clock / 17) * a * 0.16).toFixed(2)}deg)` : '';
      amp = Math.max(steps * 0.32, amp - ms * 0.03);
    }
    if (lidAt >= 0) {
      const k = clamp01((clock - lidAt) / T.lid), slow = high ? 0.42 : 0.2;
      // the lid strains against the light first, then flies open and rocks back
      const e = k < slow ? 0.5 : 1 + (OPEN_CELLS - 1) * Math.pow((k - slow) / (1 - slow), 0.8);
      jit.style.transform = k < slow ? `translate(${(Math.sin(clock / 11) * 3).toFixed(1)}px, ${(Math.cos(clock / 8) * 1.6).toFixed(1)}px)` : '';
      if (Math.floor(e) !== Math.floor(lid) || e < 5) spriteDirty = true;
      lid = Math.min(OPEN_CELLS - 1, e);
      if (k >= 1) lidAt = -1;
    }
    if (spriteDirty && (ready(still) || ready(sheet))) { spriteDirty = false; paint(); }
  };

  // ------------------------------------------------------------ 1. drop
  const start = () => {
    requestAnimationFrame(() => fx.fit());
    sfx('whoosh');
    if (reduced()) { chestBtn.classList.add('ready'); window.setTimeout(() => begin(), AUTO_OPEN_MS); return; }
    const quick = chain >= 1, ms = quick ? 560 : 760, hit = ms * 0.46;
    A(body, [
      { transform: 'translateY(-96svh) scale(.94, 1.1) rotate(-5deg)', easing: 'cubic-bezier(.55,.05,.9,.55)' },
      { transform: 'translateY(0) scale(1.13, .84) rotate(0deg)', offset: 0.46, easing: 'cubic-bezier(.2,.8,.4,1)' },
      { transform: 'translateY(-5%) scale(.965, 1.05) rotate(1.4deg)', offset: 0.66, easing: 'cubic-bezier(.6,0,.9,.6)' },
      { transform: 'translateY(0) scale(1.045, .955)', offset: 0.85 }, { transform: 'none' },
    ], { duration: ms, fill: 'backwards' });
    A(floor, [{ opacity: 0, transform: 'scale(1.7, 1.2)' }, { opacity: 1, transform: 'scale(1)', offset: 0.46 }, { opacity: 0.7, transform: 'scale(1.08)', offset: 0.66 }, { opacity: 1, transform: 'none' }], { duration: ms, fill: 'backwards' });
    later(() => {
      sfx('ubDrop'); buzz(26);
      if (chestTier === 'vault') sfx('ubVault');
      const p = at(0.49, 0.9), s = size();
      fx.fit();
      fx.ring(p.x, p.y, s * 0.2, s * 0.72, 520, '#bfe6ff', 14, 0.26);
      for (const side of [180, 0]) fx.burst({ x: p.x + (side ? -1 : 1) * s * 0.26, y: p.y, n: 9, kind: 'smoke', v: [90, 300], a: [side - 16, side + 16], drag: 3.4, g: -26, life: [500, 950], size: [16, 34], spread: 20 });
      fx.burst({ x: p.x, y: p.y, n: 16, kind: 'streak', v: [180, 520], a: [-165, -15], g: 900, drag: 1.2, life: [320, 620], size: [4, 7], colors: ['#9fe8ff', '#dff2ff', '#ff8a4c'], spread: s * 0.24 });
      shakeNode(root, 7, 260);
    }, hit);
    later(() => { if (phase === 'idle') chestBtn.classList.add('ready'); }, ms);
    later(() => begin(), AUTO_OPEN_MS);
  };

  // ------------------------------------------------------------ 2. charge
  /** The light that leaks out of the chest while it charges (follows the step count and the hint colour). */
  const leak = () => fx.shape(60000, (g, _k, t) => {
    const L = at(...geo.lock), s = size(), p = steps / STEPS, c = hintK > 0.5 ? hintTo : hintFrom, b = 0.8 + 0.2 * Math.sin(t / 90);
    const r = s * (0.16 + 0.26 * p) * b;
    g.globalAlpha = 0.22 + 0.4 * p; g.drawImage(glow(c), L.x - r, L.y - r, r * 2, r * 2);
    if (steps < 2) return;
    // blades of light from the seam
    const seam = geo.seam, n = 7;
    for (let i = 0; i < n; i++) {
      const u = (i + 0.5) / n * (seam.length - 1), j = Math.min(seam.length - 2, Math.floor(u)), f = u - j;
      const q = at(seam[j][0] + (seam[j + 1][0] - seam[j][0]) * f, seam[j][1] + (seam[j + 1][1] - seam[j][1]) * f);
      const an = -Math.PI / 2 + ((i - (n - 1) / 2) / n) * 1.5 + Math.sin(t / 380 + i) * 0.06, l = s * (0.18 + 0.5 * p) * (0.65 + 0.35 * Math.sin(t / 130 + i * 2.3)), hw = 0.05 + 0.03 * p;
      const gr = g.createRadialGradient(q.x, q.y, 0, q.x, q.y, l);
      gr.addColorStop(0, c); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.globalAlpha = 0.16 + 0.34 * p; g.fillStyle = gr; g.beginPath(); g.moveTo(q.x - 3, q.y); g.lineTo(q.x + Math.cos(an - hw) * l, q.y + Math.sin(an - hw) * l); g.lineTo(q.x + Math.cos(an + hw) * l, q.y + Math.sin(an + hw) * l); g.lineTo(q.x + 3, q.y); g.fill();
    }
  });
  const begin = () => {
    if (phase !== 'idle' || gone) return;
    phase = 'charge';
    chestBtn.classList.remove('ready'); chestBtn.classList.add('go');
    outer.classList.add('charging');
    promptTxt.textContent = reduced() ? 'Open!' : 'Keep tapping';
    if (reduced()) {
      outer.style.setProperty('--ubl', hints[4]); outer.classList.add('tell'); steps = 5; hintFrom = hintTo = hints[4]; hintK = 1;
      sfx('latch'); A(pool, [{ opacity: 0 }, { opacity: 1 }], { duration: 220 });
      window.setTimeout(() => { if (!gone) { lid = OPEN_CELLS - 1; paint(); sfx('ubBurst', { rarity: rar }); blast(); } }, 260);
      return;
    }
    A(dim, [{ opacity: 0 }, { opacity: 1 }], { duration: 500 });
    sfx('ubCharge', { n: Math.round(T.gap * 5), rarity: 'common', step: 0 });
    glowLight = leak();
    step();
  };
  let autoId = 0;
  const step = () => {
    if (phase !== 'charge' || steps >= STEPS || gone) return;
    const prev = steps ? hints[steps - 1] : W, c = hints[steps];
    steps++;
    const f = steps / STEPS, up = HINT_RANK[c] > HINT_RANK[prev], L = at(...geo.lock), s = size();
    hintFrom = prev; hintTo = c; hintK = up ? 0 : 1; spriteDirty = true;
    outer.style.setProperty('--ubl', c);
    amp = 3 + steps * 1.1;
    fill.style.transform = `scaleX(${f})`;
    sfx('ubBeat', { n: Math.round(f * 100), rarity: HINT_RARITY[HINT_RANK[c]] }); sfx('ubSnap', { n: steps - 1, rarity: HINT_RARITY[HINT_RANK[c]] });
    buzz(8 + steps * 5);
    A(body, [{ transform: 'scale(1)' }, { transform: `scale(${1.05 + f * 0.035}, ${0.94 - f * 0.02}) rotate(${steps % 2 ? -1.6 : 1.6}deg)`, offset: 0.25 }, { transform: `scale(${0.985}, ${1.03}) translateY(-${1 + f * 1.5}%)`, offset: 0.6 }, { transform: 'none' }], { duration: 260, easing: 'ease-out', fill: 'none' });
    A(pool, [{ opacity: 0.25 + 0.5 * f }, { opacity: 1, offset: 0.2 }, { opacity: 0.35 + 0.5 * f }], { duration: 420, easing: 'ease-out' });
    A(root, [{ transform: `scale(${1 + 0.012 * steps})` }], { duration: 260, easing: 'ease-out' });
    fx.flare(L.x, L.y, s * 0.3, 260, c, 0.9);
    fx.burst({ x: L.x, y: L.y, n: 10 + steps * 4, kind: 'streak', v: [180, 380 + steps * 70], g: 700, drag: 1.6, life: [260, 560], size: [4, 8], colors: [c, c, '#ffffff'] });
    if (steps > 2) fx.burst({ x: L.x, y: L.y, n: steps * 2, kind: 'shard', v: [160, 420], a: [-170, -10], g: 1100, drag: 0.8, life: [500, 800], size: [4, 8], colors: chestTier === 'victory' ? ['#8a4b2a', '#6c93c4', '#ff8a4c'] : chestTier === 'epic' ? ['#4a3190', '#c070ff'] : ['#9fd4f4', '#dff2ff'] });
    if (up) upgrade(c, L, s);
    const id = ++autoId;
    if (steps >= STEPS) { promptTxt.textContent = 'Open!'; later(() => seize(), high ? 460 : 170); }
    // the heart stops for a moment before the last step of a great chest
    else later(() => { if (id === autoId) step(); }, (o.quick ? 0.55 : 1) * T.gap * (up ? 1.5 : 1) * (high && steps === STEPS - 1 ? 1.6 : 1));
  };
  /** The light changes for the better: the moment that makes a chest worth tapping. */
  const upgrade = (c: string, L: { x: number; y: number }, s: number) => {
    const r = HINT_RANK[c];
    outer.classList.add('tell');
    sfx('glint'); if (r >= 2) sfx('ubStamp', { rarity: HINT_RARITY[r] });
    buzz([14, 20, 20 + r * 14]);
    fx.ring(L.x, L.y, s * 0.12, s * (0.55 + r * 0.14), 480 + r * 60, c, 14 + r * 4);
    fx.flare(L.x, L.y, s * (0.5 + r * 0.12), 420, c);
    fx.burst({ x: L.x, y: L.y, n: 14 + r * 10, kind: r >= 3 ? 'star' : 'spark', v: [160, 420 + r * 60], drag: 2.2, g: 120, life: [500, 1000], size: [5, 10 + r], colors: [c, '#ffffff'] });
    if (r >= 2) { shakeNode(root, 3 + r * 1.6, 260); A(prompt, [{ transform: 'scale(1)' }, { transform: 'scale(1.16)', offset: 0.3 }, { transform: 'none' }], { duration: 360, fill: 'none' }); }
    if (r >= 3 && flashOn()) A(flash, [{ opacity: 0 }, { opacity: 0.35, offset: 0.15 }, { opacity: 0 }], { duration: 360 });
    if (r === 4) {
      sfx('ubMythic', { step: 0 });
      for (let i = 0; i < 6; i++) fx.bolt(L.x, L.y, rnd(0, 6.28), s * rnd(0.5, 0.9), 420, i % 2 ? '#36e6ff' : '#ff2f5f', 2.6);
    }
  };

  // ------------------------------------------------------------ 3. the seal breaks, the lid goes
  const seize = () => {
    if (phase !== 'charge' || gone) return;
    phase = 'break';
    const c = hints[4], L = at(...geo.lock), s = size();
    if (high) { sfx('ubCreak'); buzz([20, 40, 20]); }
    // everything is drawn in for one breath ..
    const t0 = high ? 300 : 90;
    fx.shape(t0 + 40, (g, k) => { const r = s * 0.9 * (1 - easeInOut(k)) + 8; g.strokeStyle = c; g.globalAlpha = k * 0.8; g.lineWidth = 3 + 6 * k; g.beginPath(); g.arc(L.x, L.y, r, 0, 7); g.stroke(); });
    later(() => {
      if (gone) return;
      // .. and the seal bursts
      sfx('ubSnap', { n: 4, rarity: rar }); sfx('latch'); buzz([30, 20, 45]);
      lid = 0; spriteDirty = true; jit.style.transform = ''; amp = 0;
      phase = 'open';
      if (glowLight) fx.end(glowLight, 160);
      fx.flare(L.x, L.y, s * 0.55, 380, c);
      fx.burst({ x: L.x, y: L.y, n: 16, kind: 'shard', v: [260, 760], g: 1500, drag: 0.7, life: [600, 1000], size: [6, 13], colors: chestTier === 'epic' ? ['#7c7ec4', '#c070ff', '#ffffff'] : chestTier === 'vault' ? ['#ff5a80', '#36e6ff', '#ffffff'] : ['#7fa6d2', '#36c8ff', chestTier === 'victory' ? '#ff8a4c' : '#dff2ff'] });
      fx.burst({ x: L.x, y: L.y, n: 22, kind: 'streak', v: [320, 900], drag: 2.6, life: [240, 460], size: [5, 9], colors: [c, '#ffffff'] });
      freeze(T.stop);
      lidAt = clock;
      A(body, [{ transform: 'scale(1.05, .93)' }, { transform: 'scale(1.09, .88)', offset: high ? 0.4 : 0.2 }, { transform: 'scale(.95, 1.09) translateY(-3%)', offset: high ? 0.56 : 0.45 }, { transform: 'scale(1.03, .97)', offset: 0.78 }, { transform: 'none' }], { duration: T.lid, easing: 'ease-out', fill: 'none' });
      later(blast, T.lid * (high ? 0.46 : 0.28));
    }, t0);
  };

  /** The eruption: the outcome is acknowledged and the result view is built (hidden) from here on. */
  const blast = () => {
    if (blasted || gone) return;
    blasted = true; phase = 'done'; openAt = performance.now();
    outer.classList.remove('charging'); outer.classList.add('blasted');
    chestBtn.classList.add('opened');
    if (reduced()) { o.onSettled?.(); o.onBlast(ctl); return; }   // nothing left to skip: a short fade follows
    outer.classList.toggle('ub-low', budget.low());
    const M = at(geo.mouth[0], geo.mouth[1]), s = size(), hw = geo.mouth[2] * s;
    sfx('ubBurst', { rarity: rar });
    if (high) later(() => sfx('ubBurst', { rarity: rar, step: 1 }), 220);
    buzz(mythic ? [40, 30, 80, 30, 120] : tier === 3 ? [30, 30, 60, 30, 90] : tier === 2 ? [25, 25, 50] : 24);
    A(prompt, [{ opacity: 1 }, { opacity: 0 }], { duration: 140 });
    fx.shape(1150 + tier * 330, beam(mouthNow, hw * (1 + tier * 0.07), -40, mythic ? ['#ff1f52', '#06b8ff'] : cols, mythic));
    fx.flare(M.x, M.y, s * (0.8 + tier * 0.12), 520 + tier * 80, cols[0]);
    fx.ring(M.x, M.y, s * 0.15, s * (0.9 + tier * 0.2), 620 + tier * 60, cols[0], 18 + tier * 3, 0.5);
    if (flashOn()) A(flash, [{ opacity: 0 }, { opacity: T.flash, offset: 0.12 }, { opacity: 0 }], { duration: 380 + tier * 110, easing: 'ease-out' });
    shakeNode(root, T.shake, 300 + tier * 90);
    A(root, [{ transform: `scale(${1.05 + tier * 0.012})`, offset: 0.2 }, { transform: 'scale(1)' }], { duration: 520, easing: 'ease-out' });
    fx.burst({ x: M.x, y: M.y, n: 26 + tier * 16, kind: 'streak', v: [420, 1100 + tier * 90], a: [-128, -52], g: 900, drag: 1.4, life: [420, 900], size: [5, 10], colors: cols, spread: hw * 0.7 });
    fx.burst({ x: M.x, y: M.y, n: 14 + tier * 8, kind: 'spark', v: [140, 520], a: [-150, -30], g: 160, drag: 1.6, life: [700, 1500], size: [5, 12], colors: cols, spread: hw });
    fx.burst({ x: M.x, y: M.y, n: 10, kind: 'smoke', v: [60, 240], a: [-170, -10], drag: 2.4, g: -30, life: [700, 1200], size: [18, 40], spread: hw });
    o.onBlast(ctl);
  };

  // ------------------------------------------------------------ 4. launch + 5. reveal + 6. summary
  const card = (r: Rarity, w: number, hh: number, x: number, y: number, art: HTMLElement, cls: string, text?: [string, string | undefined]) => {
    const frame = h('i', { class: 'ub-cfr' });
    const front = h('div', { class: 'ub-cf f' }, frame, h('div', { class: 'ub-cart' }, art), h('div', { class: 'ub-cclip' }, h('i', { class: 'ub-csheen' })), text ? h('div', { class: 'ub-ctx' }, h('b', null, text[0]), text[1] ? h('small', null, text[1]) : null) : null);
    const flip = h('div', { class: 'ub-cflip' }, front, h('div', { class: 'ub-cf b' }, h('i', { class: 'ub-sig' })));
    const el = h('div', { class: `ub-card3 r-${r} ${cls}`, style: `left:${x - w / 2}px;top:${y - hh / 2}px;width:${w}px;height:${hh}px` }, flip);
    cards.append(el);
    return { el, flip, frame, front };
  };
  /** A comet from the chest mouth over an arc into a slot. */
  const comet = (x1: number, y1: number, ms: number, delay: number, r: Rarity, big: number) => {
    const M = at(geo.mouth[0], geo.mouth[1]), c = COL[r], cx = M.x + (x1 - M.x) * 0.2 + (x1 - M.x) * 0.2, cy = Math.min(M.y, y1) - root.clientHeight * 0.2;
    later(() => {
      sfx('whoosh'); let px = M.x, py = M.y;
      fx.shape(ms, (g, k) => {
        const t = 0.25 * k + 0.75 * k * k * (1.6 - 0.6 * k), q = 1 - t, x = q * q * M.x + 2 * q * t * cx + t * t * x1, y = q * q * M.y + 2 * q * t * cy + t * t * y1;
        const s = big * (1.1 + 0.25 * Math.sin(k * 40));
        g.lineCap = 'round'; g.strokeStyle = c[0]; g.globalAlpha = 0.5; g.lineWidth = big * 0.7; g.beginPath(); g.moveTo(px, py); g.lineTo(x, y); g.stroke();
        g.globalAlpha = 1; g.drawImage(glow(c[0]), x - s, y - s, s * 2, s * 2); g.drawImage(glow(c[1]), x - s * 0.6, y - s * 0.6, s * 1.2, s * 1.2);
        fx.burst({ x, y, n: 3, kind: 'spark', v: [10, 80], drag: 2, g: 60, life: [260, 620], size: [big * 0.2, big * 0.42], colors: c, spread: 6 });
        px = x; py = y;
      });
    }, delay);
  };

  const enter = (p: ResultParts) => {
    const E = (el: Element, frames: Keyframe[], opts: KeyframeAnimationOptions) => { const a = A(el, frames, opts); enterAnims.push(a); return a; };
    const view = p.view;
    waiting = view;
    if (skipped) { finish(); p.onChip?.(); view.animate([{ opacity: 0 }, { opacity: 1 }], { duration: store.reduced ? 120 : 220 }); return; }
    entering = true;
    view.classList.add('ub-wait');
    if (reduced()) {
      p.onChip?.();
      E(view, [{ opacity: 0 }, { opacity: 1 }], { duration: 320, delay: 200, easing: 'ease-out' });
      A(outer, [{ opacity: 1 }, { opacity: 0 }], { duration: 300, delay: 160, easing: 'ease-out' });
      window.setTimeout(() => { if (entering) { entering = false; finish(); } }, 540);
      return;
    }
    // ---- where everything goes
    const RW = root.clientWidth, RH = root.clientHeight, q = o.quick ? 0.7 : 1;
    const artAt = () => loc((p.art.querySelector('.item-art, .rsl-hero') ?? p.art).getBoundingClientRect());
    const ch = Math.min(RH * 0.36, 306), cw = ch / 1.34, hx = RW / 2, hy = Math.max(ch / 2 + 92, RH * 0.37);
    const S = cw * (p.skin ? 0.9 : 1.2), extras = o.extras ?? [], ne = extras.length;
    const eh = Math.min(112, RH * 0.15), ew = eh * 0.84;
    // ---- the timeline (ms from now, on the shared clock)
    const lap = 120, tHero = ne * lap, fly = T.fly * q, tLand = tHero + fly;
    const tX = tLand + 60, exStep = 170, tR = Math.max(tLand + 130, ne ? tX + ne * exStep + 110 : 0);
    const wind = T.wind * q, flipMs = T.flip * q, hold = T.hold * q, settle = T.settle;
    const tFace = tR + wind + flipMs * 0.5, tHold = tR + wind + flipMs, tOut = tHold + hold, tArr = tOut + settle;

    // the chest recoils down and back while its light still burns
    const drop = Math.max(0, hy + ch * 0.62 - at(0.5, 0.42).y);
    A(chestBtn, [{ transform: 'none', opacity: 1 }, { transform: 'translateY(2%) scale(1.03, .95)', opacity: 1, offset: 0.16 }, { transform: `translateY(${drop.toFixed(0)}px) scale(.8)`, opacity: 1 }], { duration: Math.max(420, tLand), easing: 'cubic-bezier(.4,0,.2,1)' });
    A(chestBtn, [{ opacity: 1 }, { opacity: 0 }], { duration: high ? wind * 0.6 : settle, delay: high ? tR : tOut, easing: 'ease-in', fill: 'forwards' });

    // ---- extras: small cards in a row under the item
    extras.forEach((x, i) => {
      const ex = hx + (i - (ne - 1) / 2) * (ew + 14), ey = hy + ch / 2 + eh / 2 + 20, c = card(x.rarity, ew, eh, ex, ey, x.art, 'mini', [x.label, x.sub]);
      comet(ex, ey, fly, i * lap, x.rarity, 14);
      E(c.el, [{ opacity: 0, transform: 'translateY(-34px) scale(.3) rotate(-24deg)' }, { opacity: 1, transform: 'translateY(0) scale(1.1, .92)', offset: 0.55 }, { opacity: 1, transform: 'none' }], { duration: 260, delay: i * lap + fly - 140, easing: 'cubic-bezier(.3,.7,.3,1)' });
      E(c.flip, [{ transform: 'rotateY(180deg)' }, { transform: 'rotateY(-10deg) scale(1.1)', offset: 0.75 }, { transform: 'none' }], { duration: 260, delay: tX + i * exStep, easing: 'cubic-bezier(.4,0,.3,1)' });
      later(() => { sfx('pick'); buzz(10); const cc = COL[x.rarity]; fx.ring(ex, ey, ew * 0.3, ew * 1.1, 360, cc[0], 8); fx.burst({ x: ex, y: ey, n: 10 + RANK[x.rarity] * 5, kind: 'spark', v: [80, 260], drag: 3, life: [320, 640], size: [4, 8], colors: cc }); }, tX + i * exStep + 130);
      E(c.el, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(18px) scale(.8)' }], { duration: 240, delay: high ? tR + wind * 0.3 : tOut, easing: 'ease-in', fill: 'forwards' });
    });

    // ---- the item: comet, landing, face down
    const face = itemArt(out.itemId, Math.round(S), { diagonal: !p.skin && out.itemKind === 'weapon' });
    const hero = card(rar, cw, ch, hx, hy, face, 'hero', !high && o.title ? [o.title, undefined] : undefined), cc = cols;
    comet(hx, hy, fly, tHero, rar, 24 + tier * 3);
    const lift = high ? -RH * 0.012 : 0, k1 = tier >= 2 ? 1.06 : 1.02;
    E(hero.el, [{ opacity: 0, transform: 'translateY(-60px) scale(.25) rotate(-30deg)' }, { opacity: 1, transform: 'translateY(4px) scale(1.1, .92) rotate(2deg)', offset: 0.5 }, { opacity: 1, transform: 'translateY(-3px) scale(.98, 1.03)', offset: 0.75 }, { opacity: 1, transform: 'none' }], { duration: 300, delay: tLand - 170, easing: 'cubic-bezier(.3,.7,.3,1)' });
    later(() => {
      sfx('place'); sfx('ubHero', { rarity: rar }); buzz(tier >= 2 ? [20, 20, 30] : 16);
      fx.ring(hx, hy, cw * 0.35, cw * (1 + tier * 0.12), 460, cc[0], 12 + tier * 2);
      fx.burst({ x: hx, y: hy + ch * 0.42, n: 14 + tier * 5, kind: 'streak', v: [120, 420], a: [-175, -5], g: 700, drag: 2, life: [300, 620], size: [4, 8], colors: cc, spread: cw * 0.4 });
      shakeNode(root, 2 + tier, 180);
    }, tLand);

    // ---- the wait before the turn: longer and stranger the better the item
    if (tier === 2) {
      const sh: Keyframe[] = Array.from({ length: 13 }, (_, i) => ({ transform: `translate(${(i % 2 ? 1 : -1) * i * 0.42}px, 0) rotate(${(i % 2 ? 1 : -1) * i * 0.13}deg) scale(${1 + i * 0.004})` }));
      E(hero.el, sh, { duration: wind, delay: tR, fill: 'forwards' });
      later(() => { sfx('ubCreak'); fx.shape(wind, (g, k) => { const s = cw * (1.1 - 0.35 * k); g.globalAlpha = 0.25 + 0.55 * k; g.drawImage(glow(cc[0]), hx - s, hy - s, s * 2, s * 2); }); }, tR);
      for (let i = 0; i < 4; i++) later(() => fx.bolt(hx + rnd(-0.4, 0.4) * cw, hy + rnd(-0.4, 0.4) * ch, rnd(0, 6.28), cw * 0.7, 200, cc[0], 2.4), tR + wind * (0.35 + i * 0.17));
    }
    if (high) {
      later(() => {
        sfx('ubCharge', { n: wind + flipMs * 0.4, rarity: rar, step: 0 });
        fx.shape(wind + flipMs + hold + settle * 0.7, sunRays(hx, hy, RH * 0.66, rayCols));
        if (mythic) { fx.shape(wind + flipMs + hold + settle + 500, aurora(RW, RH, ['#ff1f52', '#06c8ff', '#ff3a68', '#1f7bff'])); sfx('ubMythic', { step: 1 }); }
      }, tR);
      // sparks stream into the card
      for (let i = 0; i < 9; i++) later(() => { const an = rnd(0, 6.28), d = cw * rnd(1, 1.7); fx.shape(300, (g, k) => { const r = d * (1 - easeInOut(k)), x = hx + Math.cos(an) * r, y = hy + Math.sin(an) * r, s = 5 + 8 * k; g.globalAlpha = env(k, 0.2, 0.1); g.drawImage(glow(cc[i % 2]), x - s, y - s, s * 2, s * 2); }); }, tR + (wind * i) / 9);
      if (mythic) for (let i = 0; i < 7; i++) later(() => { const x = rnd(0.05, 0.95) * RW; fx.bolt(x, -10, Math.PI / 2 + rnd(-0.35, 0.35), RH * rnd(0.4, 0.75), 300, i % 2 ? '#36e6ff' : '#ff2f5f', 3.2); shakeNode(root, 4, 120); if (i % 2) sfx('ubSnap', { n: 3, rarity: rar }); }, tR + wind * (0.15 + i * 0.13));
      E(hero.el, [{ transform: 'none' }, { transform: `translateY(${lift}px) scale(1.05) rotate(-1.5deg)`, offset: 0.7 }, { transform: `translateY(${lift}px) scale(.97)` }], { duration: wind, delay: tR, easing: 'ease-in-out', fill: 'forwards' });
      bars.forEach((b, i) => E(b, [{ transform: `translateY(${i ? 100 : -100}%)` }, { transform: 'none' }], { duration: 420, delay: tR + wind * 0.5, easing: 'cubic-bezier(.2,.8,.2,1)' }));
    }

    // ---- the turn
    const turn: Keyframe[] = high
      ? [{ transform: 'rotateY(180deg)' }, { transform: 'rotateY(150deg) scale(1.05)', offset: 0.2 }, { transform: 'rotateY(-196deg) scale(1.16)', offset: 0.72 }, { transform: 'rotateY(-360deg)' }]
      : [{ transform: 'rotateY(180deg)' }, { transform: `rotateY(-14deg) scale(${1.06 + tier * 0.03})`, offset: 0.72 }, { transform: 'rotateY(0deg)' }];
    E(hero.flip, turn, { duration: flipMs, delay: tR + wind, easing: high ? 'cubic-bezier(.45,0,.25,1)' : 'cubic-bezier(.4,0,.3,1)' });
    later(() => {
      if (rar === 'legendary' || rar === 'mythic') vo(`ann_${rar}`, { delay: 420 });
      sfx(tier >= 2 ? 'rarityBurst' : tier === 1 ? 'reveal' : 'pick', { rarity: rar }); buzz(high ? [40, 25, 80] : tier === 2 ? [25, 20, 45] : 14);
      const big = cw * (1.2 + tier * 0.35);
      if (tier >= 1) fx.ring(hx, hy, cw * 0.4, big * 1.1, 480 + tier * 80, cc[0], 14 + tier * 4);
      fx.flare(hx, hy, cw * (0.7 + tier * 0.22), 380 + tier * 90, cc[0], tier ? 1 : 0.6);
      if (tier === 0) fx.burst({ x: hx, y: hy, n: 14, kind: 'spark', v: [120, 320], drag: 3, life: [300, 600], size: [5, 9], colors: cc });
      if (tier === 1) { fx.burst({ x: hx, y: hy, n: 26, kind: 'streak', v: [260, 620], drag: 2.8, life: [300, 620], size: [5, 9], colors: cc }); fx.burst({ x: hx, y: hy, n: 7, kind: 'star', v: [90, 240], drag: 2.4, life: [500, 900], size: [6, 11], colors: cc }); }
      if (tier === 2) {
        later(() => fx.ring(hx, hy, cw * 0.4, RW * 0.95, 620, cc[1], 26), 90);
        fx.burst({ x: hx, y: hy, n: 30, kind: 'shard', v: [260, 760], g: 700, drag: 1.4, life: [600, 1100], size: [6, 13], colors: ['#a83cff', '#d79bff', '#5a22b0'] });
        fx.burst({ x: hx, y: hy, n: 30, kind: 'streak', v: [320, 860], drag: 2.4, life: [320, 700], size: [5, 10], colors: cc });
        for (let i = 0; i < 6; i++) fx.bolt(hx, hy, (i / 6) * 6.28 + rnd(-0.3, 0.3), cw * 1.15, 320, cc[0], 3);
        if (flashOn()) A(flash, [{ opacity: 0 }, { opacity: 0.5, offset: 0.15 }, { opacity: 0 }], { duration: 380 });
        shakeNode(root, 9, 320); freeze(90);
      }
      if (high) {
        for (let i = 0; i < 3; i++) later(() => fx.ring(hx, hy, cw * 0.4, RH * (0.5 + i * 0.12), 900, cc[i % 2], 24), i * 130);
        fx.burst({ x: hx, y: hy, n: 54, kind: 'streak', v: [360, 1150], drag: 2.1, life: [420, 1000], size: [6, 12], colors: cc });
        fx.burst({ x: hx, y: hy, n: 26, kind: 'star', v: [120, 460], drag: 1.7, life: [900, 1700], size: [7, 14], colors: cc });
        fx.burst({ x: hx, y: hy, n: 26, kind: 'shard', v: [240, 700], g: 520, drag: 1.2, life: [900, 1500], size: [7, 15], colors: mythic ? ['#ff2f5f', '#36e6ff', '#ff9ab4'] : ['#ffb347', '#ff7a1a', '#ffe0ae'] });
        if (flashOn()) A(flash, [{ opacity: 0 }, { opacity: T.flash, offset: 0.1 }, { opacity: 0 }], { duration: 760, easing: 'ease-out' });
        shakeNode(root, T.shake, 460); freeze(mythic ? 190 : 150);
        // embers (gold) or crystal rain (crimson and cyan) for as long as the card is held up
        const n = mythic ? 16 : 12;
        for (let i = 0; i < n; i++) later(() => fx.burst(mythic
          ? { x: rnd(0, RW), y: -10, n: 3, kind: i % 2 ? 'shard' : 'star', v: [180, 340], a: [80, 100], g: 120, drag: 0.3, life: [1200, 2200], size: [6, 11], colors: [cc[i % 2]], spread: 60 }
          : { x: rnd(0, RW), y: RH + 8, n: 4, kind: 'ember', v: [180, 380], a: [-105, -75], g: -40, drag: 0.4, life: [1200, 2300], size: [5, 11], colors: ['#ff9a1f', '#ffcf80', '#ff7a1a'], spread: 70 }), 60 + (i * (hold + flipMs * 0.4)) / n);
      }
    }, tFace);
    if (tier >= 1) E(hero.front.querySelector('.ub-csheen')!, [{ transform: 'translateX(-130%) skewX(-18deg)', opacity: 1 }, { transform: 'translateX(330%) skewX(-18deg)', opacity: 1 }], { duration: 420 + tier * 90, delay: tHold - 60, easing: 'ease-in-out' });
    if (title) {
      const ty = Math.min(hy + ch / 2 + 30, RH - 190);
      title.style.top = `${ty}px`;
      E(title, [{ opacity: 0, transform: 'translate(-50%, 0) scale(1.9)', letterSpacing: '.3em' }, { opacity: 1, transform: 'translate(-50%, 0) scale(.96)', offset: 0.3 }, { opacity: 1, transform: 'translate(-50%, 0) scale(1)', offset: 0.42 }, { opacity: 1, transform: 'translate(-50%, 0) scale(1.03)', offset: 0.86 }, { opacity: 0, transform: 'translate(-50%, 0) scale(1.12)' }], { duration: hold + 260, delay: tHold - 180, easing: 'ease-out' });
      later(() => { sfx('ubStamp', { rarity: rar }); buzz([50, 20, 70]); }, tHold - 60);
    }
    bars.forEach((b, i) => E(b, [{ transform: 'none' }, { transform: `translateY(${i ? 100 : -100}%)` }], { duration: 360, delay: tOut - 60, easing: 'ease-in', fill: 'forwards' }));

    // ---- the item leaves its card and settles on the result (measured when it leaves: the page may have moved since)
    const k2 = p.artSize / S;
    E(hero.el, [{ transform: `translateY(${lift}px) scale(1)` }, { transform: `translateY(${lift}px) scale(${k1})` }], { duration: Math.max(80, hold), delay: tHold, easing: 'ease-out', fill: 'forwards' });
    later(() => {
      const a0 = artAt(), to = `translate(${a0.x - hx}px, ${a0.y - hy}px)`;
      A(hero.el, [{ transform: `translateY(${lift}px) scale(${k1})` }, { transform: `${to} scale(${(k2 * 1.06).toFixed(3)})`, offset: 0.8 }, { transform: `${to} scale(${k2.toFixed(3)})` }], { duration: settle, easing: 'cubic-bezier(.4,0,.2,1)' });
    }, tOut);
    for (const e of [hero.frame, hero.front.querySelector('.ub-ctx'), hero.front.querySelector('.ub-cclip')]) if (e) E(e, [{ opacity: 1 }, { opacity: 0 }], { duration: settle * 0.7, delay: tOut + settle * 0.1, easing: 'ease-in', fill: 'forwards' });
    A(dim, [{ opacity: 1 }, { opacity: 0.35 }], { duration: settle + 300, delay: tOut, easing: 'ease-out', fill: 'forwards' });
    A(pool, [{ opacity: 0.8 }, { opacity: 0 }], { duration: 500, delay: tLand });

    // hidden-until-ready parts: backwards fill keeps them invisible until their delay elapses
    const hide = (el: Element, delay: number, dur: number, from: Keyframe, to: Keyframe = { opacity: 1, transform: 'none' }) => E(el, [from, to], { duration: dur, delay, easing: 'cubic-bezier(.2,.9,.3,1.15)', fill: 'backwards' });
    const qa = <X extends Element>(sel: string, from: ParentNode) => Array.from(from.querySelectorAll<X>(sel));
    hide(p.art, tOut + settle * 0.35, 320, { opacity: 0, transform: 'scale(.9)' });
    const item = p.art.querySelector('.item-art, .rsl-hero');
    // the result's own picture stays hidden until the flying one stands exactly on it, then they trade places in one frame
    const veil = item ? E(item, [{ opacity: 0 }, { opacity: 0 }], { duration: 60000, fill: 'none' }) : null;
    later(() => { veil?.cancel(); hero.el.style.visibility = 'hidden'; }, tArr + 24);
    qa('.ub-ped, .ub-col', p.art).forEach((e) => E(e, [{ opacity: 0, transform: 'translateX(-50%) scale(.3, .1)' }, { opacity: 1, transform: 'translateX(-50%) scale(1)' }], { duration: 460, delay: tOut + settle * 0.4, fill: 'backwards', easing: 'ease-out' }));
    qa('.ub-rune', p.art).forEach((e) => E(e, [{ opacity: 0, transform: 'translate(-50%,-50%) scale(.4) rotate(-120deg)' }, { opacity: 1, transform: 'translate(-50%,-50%) scale(1) rotate(0)' }], { duration: 640, delay: tOut + settle * 0.4, fill: 'backwards', easing: 'cubic-bezier(.2,.9,.3,1)' }));
    const tStamp = tArr + T.stamp;
    E(p.name, [{ opacity: 0, transform: `scale(${1.7 + tier * 0.15})` }, { opacity: 1, transform: 'scale(.95)', offset: 0.6 }, { opacity: 1, transform: 'none' }], { duration: 280 + tier * 30, delay: tStamp, fill: 'backwards', easing: 'cubic-bezier(.3,.8,.3,1)' });
    const tBan = tStamp + T.banner;
    E(p.tags, [{ opacity: 0, transform: `translateY(-10px) scale(${1.4 + tier * 0.12})` }, { opacity: 1, transform: 'scale(.96)', offset: 0.6 }, { opacity: 1, transform: 'none' }], { duration: 300 + tier * 30, delay: tBan, fill: 'backwards', easing: 'cubic-bezier(.3,.8,.3,1)' });
    const stampEl = p.tags.querySelector<HTMLElement>('.rs-new, .rs-dup, .rsl-side');
    const tNew = tBan + 90 + tier * 24;
    if (stampEl) E(stampEl, [{ opacity: 0, transform: 'scale(2.8) rotate(-16deg)' }, { opacity: 1, transform: 'scale(.9) rotate(3deg)', offset: 0.55 }, { opacity: 1, transform: 'none' }], { duration: 320, delay: tNew, fill: 'backwards', easing: 'cubic-bezier(.25,.9,.3,1)' });
    const tChip = tNew + 60 + T.chip;
    [p.chip, ...p.extra].forEach((e, i) => hide(e, tChip + i * 80, 320, { opacity: 0, transform: 'translateY(14px)' }));
    const tActs = tChip + T.acts;
    [p.actions, p.more].forEach((e, i) => hide(e, tActs + i * 70, 340, { opacity: 0, transform: 'translateY(16px)' }));

    later(() => {
      sfx('glint'); buzz(15);
      const a0 = artAt();
      if (tier >= 1) { fx.ring(a0.x, a0.y, p.artSize * 0.3, p.artSize * (0.8 + tier * 0.1), 460, cc[0], 10); fx.burst({ x: a0.x, y: a0.y + p.artSize * 0.3, n: 8 + tier * 5, kind: 'spark', v: [80, 320], a: [-175, -5], g: 260, drag: 2.4, life: [420, 800], size: [4, 9], colors: cc }); }
    }, tArr);
    later(() => { o.onSettled?.(); }, tArr);
    later(() => { sfx('ubStamp', { rarity: rar }); buzz(tier >= 2 ? 30 : 18); }, tStamp + 80);
    if (stampEl) later(() => {
      sfx('ubNew', { step: p.dup ? 1 : 0 }); buzz(p.dup ? 12 : [14, 20, 24]);
      if (!p.dup) { const r = loc(stampEl.getBoundingClientRect()); fx.burst({ x: r.x, y: r.y, n: 9, kind: 'star', v: [60, 200], drag: 2.6, life: [400, 700], size: [5, 9], colors: ['#ffffff', '#62d8ff'] }); }
    }, tNew + 150);
    later(() => {
      p.onChip?.();
      // a duplicate converts: tokens fly from the item into the chip's counter
      const coin = p.chip.querySelector('.coin');
      if (p.dup && coin && (p.tokens ?? 0) > 0) void flyTo(p.art, coin, 'coin', { count: Math.min(6, Math.max(2, p.tokens ?? 2)), duration: 640 });
    }, tChip);
    if (high) later(() => p.actions.classList.add('ub-flourish'), tActs + 200);
    later(() => { entering = false; waiting?.classList.remove('ub-wait'); tilt(p.art); }, tActs + 200);
    later(() => A(outer, [{ opacity: 1 }, { opacity: 0 }], { duration: 300 }), tActs + 480 + (high ? 700 : 0));
    later(() => finish(), tActs + 800 + (high ? 700 : 0));
    tiltArt = p.art;
  };

  // ---- result card parallax: pointer / gyro tilt with a foil sheen that follows (rare and up, skipped under reduced motion)
  let tiltArt: HTMLElement | null = null, tiltOn = false;
  const offTilt: (() => void)[] = [];
  const tilt = (art: HTMLElement) => {
    if (tiltOn || tier === 0 || reduced()) return;
    tiltOn = true;
    art.classList.add('ub-tilt');
    let raf = 0, tx = 0, ty = 0;
    const apply = () => {
      raf = 0;
      art.style.transform = tx || ty ? `perspective(640px) rotateX(${(-ty * 7).toFixed(2)}deg) rotateY(${(tx * 9).toFixed(2)}deg)` : '';
      art.style.setProperty('--tx', tx.toFixed(3)); art.style.setProperty('--ty', ty.toFixed(3));
    };
    const set = (x: number, y: number) => { tx = Math.max(-1, Math.min(1, x)); ty = Math.max(-1, Math.min(1, y)); if (!raf) raf = requestAnimationFrame(apply); };
    const pt = (e: PointerEvent) => { const r = art.getBoundingClientRect(); set(((e.clientX - r.left) / r.width - 0.5) * 2, ((e.clientY - r.top) / r.height - 0.5) * 2); };
    const rel = () => set(0, 0);
    const gyro = (e: DeviceOrientationEvent) => { if (e.gamma == null || e.beta == null) return; set(e.gamma / 22, (e.beta - 50) / 22); };
    art.addEventListener('pointermove', pt); art.addEventListener('pointerdown', pt);
    art.addEventListener('pointerup', rel); art.addEventListener('pointerleave', rel); art.addEventListener('pointercancel', rel);
    window.addEventListener('deviceorientation', gyro);
    offTilt.push(() => { window.removeEventListener('deviceorientation', gyro); if (raf) cancelAnimationFrame(raf); });
  };

  /** The stage is over: the result view stands on its own from here. */
  const finish = () => {
    gone = true; queue = [];
    waiting?.classList.remove('ub-wait');
    o.onSettled?.();
    fx.stop(); budget.stop();
    outer.remove();
  };
  const advance = () => {
    if (gone) return;
    const now = performance.now();
    if (phase === 'idle') { lastTap = now; begin(); return; }
    if (phase === 'charge') { if (now - lastTap >= 70 && steps < STEPS) { lastTap = now; step(); } return; }
    // Eager charge taps must never cost the reveal they were made for: a run of taps that carries on past the eruption is
    // ignored at first and then only speeds things up. A deliberate second tap (after a pause) or Skip goes to the result.
    const mash = now - lastTap < 260, since = now - openAt;
    lastTap = now;
    if (!entering || since < 650 || (mash && since < 1700)) return;
    if (rate === 1) setRate(2.6); else if (!mash) fast();
  };
  const fast = () => {
    if (!entering) return;
    entering = false; gone = true; queue = [];
    waiting?.classList.remove('ub-wait');
    enterAnims.forEach((a) => { try { a.finish(); } catch { /* cancelled */ } });
    enterAnims = [];
    if (tiltArt) tilt(tiltArt);
    root.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: 'forwards' });
    window.setTimeout(finish, 200);
  };
  const skip = () => {
    if (blasted) { fast(); return; }
    blasted = true; skipped = true; queue = [];
    o.onBlast(ctl);
  };
  const destroy = () => { gone = true; queue = []; budget.stop(); fx.stop(); offTilt.forEach((f) => f()); root.getAnimations({ subtree: true }).forEach((a) => a.cancel()); };

  // one tap = one step: the click that follows a pointerdown is the same tap (a keyboard click has no pointerdown)
  let downAt = -1e4;
  chestBtn.addEventListener('pointerdown', () => { downAt = performance.now(); unlockAudio(); advance(); });
  chestBtn.addEventListener('click', () => { unlockAudio(); if (performance.now() - downAt > 700) advance(); });
  prompt.addEventListener('click', () => { unlockAudio(); if (phase === 'idle') advance(); });
  const ctl: UnboxCtl = { el: outer, chestBtn, start, skip, destroy, enter, fast, advance, get entering() { return entering; }, stats: () => ({ ...budget.stats() }) };
  return ctl;
}

/** Decorative pieces the result view adds around the item (pedestal of light, rune ring, orbiting sparks, foil). */
export function artDecor(rar: Rarity): HTMLElement[] {
  const out: HTMLElement[] = [h('i', { class: 'ub-col', 'aria-hidden': 'true' }), h('i', { class: 'ub-ped', 'aria-hidden': 'true' })];
  const rune = h('i', { class: 'ub-rune', 'aria-hidden': 'true' });
  rune.innerHTML = '<svg viewBox="0 0 200 200"><circle cx="100" cy="100" r="96" class="r1"/><circle cx="100" cy="100" r="80" class="r2"/><g class="gl">' +
    Array.from({ length: 12 }, (_, i) => `<path d="M100 8 l4 9 -4 9 -4 -9z" transform="rotate(${i * 30} 100 100)"/>`).join('') + '</g><g class="tk">' +
    Array.from({ length: 36 }, (_, i) => `<path d="M100 4v6" transform="rotate(${i * 10} 100 100)"/>`).join('') + '</g></svg>';
  out.push(rune);
  if (rar === 'epic' || rar === 'legendary' || rar === 'mythic') out.push(h('i', { class: 'ub-foil', 'aria-hidden': 'true' }), h('i', { class: 'ub-edge', 'aria-hidden': 'true' }));
  if (rar === 'legendary' || rar === 'mythic') out.push(h('i', { class: 'ub-orbit', 'aria-hidden': 'true' }, h('b'), h('b'), h('b')));
  if (rar === 'mythic') out.push(h('i', { class: 'ub-caur', 'aria-hidden': 'true' }));
  return out;
}

/** The rarity banner for the result's tag row: ornament + word + light sweep, bigger and brighter with the tier. */
export function rarityBanner(rar: Rarity): HTMLElement {
  return h('span', { class: `ub-banner r-${rar}` }, h('i', { class: 'wing l' }), h('b', null, rar), h('i', { class: 'wing r' }), h('i', { class: 'sweep' }));
}
