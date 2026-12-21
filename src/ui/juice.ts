/**
 * Reward juice helpers shared by every menu screen: number tick-ups, coin/star fly-to-counter, rarity bursts,
 * confetti, check draw, claim squash, level banners and staggered entrances.
 *
 * Rules: particles animate transform/opacity only (compositor), are pooled and capped, live in one
 * pointer-less layer above the screens, and honour `store.reduced` (final state, no motion). Sound and
 * haptics go through the shared audio helpers.
 */
import './css/juice.css';
import { h } from './dom';
import { ICONS } from './icons';
import { store } from '../app/store';
import { sfx, buzz } from '../game/audio';
import type { Rarity } from '../core/types';

type Tone = Rarity | 'gold';
const TONE: Record<Tone, { main: string; hi: string; n: number }> = {
  common: { main: '#d7dfec', hi: '#ffffff', n: 8 },
  rare: { main: '#6db4ff', hi: '#d4ebff', n: 12 },
  epic: { main: '#b98cff', hi: '#f0e0ff', n: 18 },
  legendary: { main: '#ffc247', hi: '#fff3c4', n: 28 },
  mythic: { main: '#ff2f5f', hi: '#36e6ff', n: 40 },
  gold: { main: '#ff8a4c', hi: '#ffd9bf', n: 10 },
};
const CONFETTI = ['#ff8a4c', '#62d8ff', '#1fb4e8', '#ffb68a', '#eef5fc', '#9fe8ff'];

const reduced = () => store.reduced;
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

// ---------------------------------------------------------------- layer + pool
let layer: HTMLElement | null = null;
const pool: HTMLElement[] = [];
let live = 0;
const MAX_LIVE = 64;

function fxLayer(): HTMLElement {
  const root = document.getElementById('app');
  if (!layer || !layer.isConnected) {
    layer = h('div', { class: 'juice-layer', 'aria-hidden': 'true' });
    (root ?? document.body).appendChild(layer);
  }
  return layer;
}

type Kind = 'spark' | 'coin' | 'star' | 'conf' | 'ring' | 'flash' | 'rays' | 'chest';
function take(kind: Kind): HTMLElement | null {
  if (live >= MAX_LIVE && kind !== 'flash' && kind !== 'rays') return null;
  const el = pool.pop() ?? h('i', { class: 'fxp' });
  el.className = 'fxp ' + kind;
  el.style.cssText = '';
  el.textContent = '';
  if (kind === 'star') el.innerHTML = ICONS.star;
  live++;
  fxLayer().appendChild(el);
  return el;
}
function give(el: HTMLElement): void {
  el.remove();
  live = Math.max(0, live - 1);
  if (pool.length < 80) pool.push(el);
}

/** Run one pooled particle animation and recycle the element when it ends. */
function run(el: HTMLElement, frames: Keyframe[], opts: KeyframeAnimationOptions, done?: () => void): void {
  const a = el.animate(frames, { fill: 'both', ...opts });
  const end = () => { a.cancel(); give(el); done?.(); };
  a.onfinish = end;
  a.oncancel = () => { /* recycled by finish */ };
}

/** Centre of an element (or a point) in #app coordinates. */
function centre(t: Element | { x: number; y: number }): { x: number; y: number } {
  const root = (document.getElementById('app') ?? document.body).getBoundingClientRect();
  if ('x' in t && !(t instanceof Element)) return { x: t.x - root.left, y: t.y - root.top };
  const r = (t as Element).getBoundingClientRect();
  return { x: r.left + r.width / 2 - root.left, y: r.top + r.height / 2 - root.top };
}

// ---------------------------------------------------------------- number tick-up
const running = new WeakMap<HTMLElement, number>();
/**
 * Count `el` from `from` to `to` over `ms` with an ease-out curve, a rising coinTick every few steps and a bump at the end.
 * Returns a cancel function (which snaps to the final value). Reduced motion sets the final value at once.
 */
export function countUp(el: HTMLElement, from: number, to: number, ms = 700,
  opts: { format?: (n: number) => string; sound?: boolean; onDone?: () => void } = {}): () => void {
  const fmt = opts.format ?? ((n: number) => String(Math.round(n)));
  const prev = running.get(el);
  if (prev !== undefined) cancelAnimationFrame(prev);
  const finish = () => { running.delete(el); el.textContent = fmt(to); opts.onDone?.(); };
  if (reduced() || from === to || ms <= 0) { finish(); return () => undefined; }
  const t0 = performance.now();
  const steps = Math.min(9, Math.max(3, Math.round(Math.abs(to - from) / 4)));
  let lastStep = -1;
  let cancelled = false;
  el.classList.add('counting');
  const frame = (now: number) => {
    if (cancelled) return;
    const k = Math.min(1, (now - t0) / ms);
    const e = 1 - Math.pow(1 - k, 3);
    el.textContent = fmt(from + (to - from) * e);
    const step = Math.floor(k * steps);
    if (opts.sound !== false && step !== lastStep && k < 1) { lastStep = step; sfx('coinTick', { n: step }); if (step % 3 === 0) buzz(3); }
    if (k < 1) running.set(el, requestAnimationFrame(frame));
    else { el.classList.remove('counting'); bump(el); finish(); }
  };
  running.set(el, requestAnimationFrame(frame));
  return () => { cancelled = true; cancelAnimationFrame(running.get(el) ?? 0); el.classList.remove('counting'); finish(); };
}

/** One quick scale pulse (used on counters when value lands). */
export function bump(el: Element): void {
  if (reduced()) return;
  const hel = el as HTMLElement;
  if (getComputedStyle(hel).display === 'inline') hel.style.display = 'inline-block';
  hel.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.22)', offset: 0.35 }, { transform: 'scale(1)' }], { duration: 320, easing: 'cubic-bezier(.34,1.56,.64,1)' });
}

// ---------------------------------------------------------------- fly to counter
/**
 * Coins (or stars) fly from `from` to the counter `to` along an arc, one after another; the counter bumps
 * as each lands. `onArrive(i, total)` lets the caller tick the number up. Resolves when the last one lands.
 */
export function flyTo(from: Element | { x: number; y: number }, to: Element, icon: 'coin' | 'star' | 'chest' = 'coin',
  opts: { count?: number; duration?: number; onArrive?: (i: number, total: number) => void; sound?: boolean } = {}): Promise<void> {
  const total = Math.max(1, opts.count ?? 6);
  if (reduced() || !to.isConnected) {
    for (let i = 0; i < total; i++) opts.onArrive?.(i, total);
    return Promise.resolve();
  }
  const a = centre(from), b = centre(to);
  const dur = opts.duration ?? 720;
  return new Promise((resolve) => {
    let landed = 0;
    for (let i = 0; i < total; i++) {
      const p = take(icon);
      if (!p) { landed++; opts.onArrive?.(i, total); if (landed >= total) resolve(); continue; }
      const sx = a.x + rnd(-14, 14), sy = a.y + rnd(-10, 10);
      const dx = b.x - sx, dy = b.y - sy;
      // arc: first burst outward and up, then swoop into the counter
      const mx = dx * 0.35 + rnd(-40, 40), my = Math.min(dy * 0.35, 0) - rnd(24, 60);
      p.style.left = `${sx}px`; p.style.top = `${sy}px`;
      run(p, [
        { transform: 'translate(-50%, -50%) scale(.4)', opacity: 0 },
        { transform: `translate(calc(-50% + ${mx}px), calc(-50% + ${my}px)) scale(1.15)`, opacity: 1, offset: 0.35, easing: 'cubic-bezier(.5,0,.9,.5)' },
        { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(.7)`, opacity: 1, offset: 0.92 },
        { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(.2)`, opacity: 0 },
      ], { duration: dur, delay: i * 70, easing: 'cubic-bezier(.3,.7,.4,1)' }, () => {
        landed++;
        bump(to);
        if (opts.sound !== false) { sfx('coinTick', { n: i }); buzz(4); }
        opts.onArrive?.(i, total);
        if (landed >= total) resolve();
      });
    }
  });
}

// ---------------------------------------------------------------- bursts
function ring(c: { x: number; y: number }, color: string, size: number, ms = 560): void {
  const r = take('ring');
  if (!r) return;
  r.style.left = `${c.x}px`; r.style.top = `${c.y}px`; r.style.setProperty('--c', color);
  r.style.width = r.style.height = `${size}px`;
  run(r, [{ transform: 'translate(-50%, -50%) scale(.2)', opacity: 0.9 }, { transform: 'translate(-50%, -50%) scale(1.6)', opacity: 0 }], { duration: ms, easing: 'cubic-bezier(.2,.8,.25,1)' });
}

/** Radial sparkles + ring around `el`, scaled by rarity; epic and legendary add falling confetti, legendary a flash and rays. */
export function rewardBurst(el: Element | { x: number; y: number }, o: { rarity?: Tone; count?: number; radius?: number; sound?: boolean } = {}): void {
  if (reduced()) return;
  const tone = TONE[o.rarity ?? 'gold'];
  const c = centre(el);
  const n = o.count ?? tone.n;
  const R = o.radius ?? (o.rarity === 'legendary' ? 150 : o.rarity === 'epic' ? 120 : 92);
  ring(c, tone.main, R * 0.9);
  if (o.rarity === 'legendary') { ring(c, tone.hi, R * 1.5, 760); legendaryFlash(c); }
  for (let i = 0; i < n; i++) {
    const p = take(i % 3 === 0 ? 'star' : 'spark');
    if (!p) break;
    const ang = (i / n) * Math.PI * 2 + rnd(-0.25, 0.25);
    const d = R * rnd(0.55, 1.15);
    const x = Math.cos(ang) * d, y = Math.sin(ang) * d;
    const sz = rnd(7, 14) * (p.classList.contains('star') ? 1.5 : 1);
    p.style.left = `${c.x}px`; p.style.top = `${c.y}px`; p.style.width = p.style.height = `${sz}px`;
    p.style.color = i % 2 ? tone.main : tone.hi; p.style.background = p.classList.contains('spark') ? (i % 2 ? tone.main : tone.hi) : '';
    run(p, [
      { transform: 'translate(-50%, -50%) scale(.2) rotate(0deg)', opacity: 0 },
      { transform: `translate(calc(-50% + ${x * 0.7}px), calc(-50% + ${y * 0.7}px)) scale(1.1) rotate(${rnd(-90, 90)}deg)`, opacity: 1, offset: 0.4 },
      { transform: `translate(calc(-50% + ${x}px), calc(-50% + ${y + 18}px)) scale(.1) rotate(${rnd(-180, 180)}deg)`, opacity: 0 },
    ], { duration: rnd(520, 860), easing: 'cubic-bezier(.2,.8,.25,1)' });
  }
  if (o.rarity === 'epic' || o.rarity === 'legendary') confetti(c, { count: o.rarity === 'legendary' ? 36 : 18, spread: 1.4 });
  if (o.sound !== false) buzz(o.rarity === 'legendary' ? [20, 30, 40] : o.rarity === 'epic' ? [14, 20, 20] : 10);
}

/** Paper confetti shot upward from a point or element, then falling with sway. */
export function confetti(origin: Element | { x: number; y: number }, o: { count?: number; spread?: number; sound?: boolean } = {}): void {
  if (reduced()) return;
  const c = centre(origin);
  const n = o.count ?? 28;
  const spread = o.spread ?? 1;
  const H = (document.getElementById('app')?.clientHeight ?? 700);
  if (o.sound !== false) sfx('confetti');
  for (let i = 0; i < n; i++) {
    const p = take('conf');
    if (!p) break;
    const col = CONFETTI[i % CONFETTI.length];
    const vx = rnd(-150, 150) * spread, up = rnd(90, 230), fall = Math.min(H - c.y, 420) + rnd(40, 120);
    p.style.left = `${c.x}px`; p.style.top = `${c.y}px`; p.style.background = col;
    p.style.width = `${rnd(6, 10)}px`; p.style.height = `${rnd(8, 15)}px`;
    run(p, [
      { transform: 'translate(-50%, -50%) rotate(0deg) scale(.4)', opacity: 0 },
      { transform: `translate(calc(-50% + ${vx * 0.55}px), calc(-50% - ${up}px)) rotate(${rnd(120, 360)}deg) scale(1)`, opacity: 1, offset: 0.28, easing: 'cubic-bezier(.2,.7,.3,1)' },
      { transform: `translate(calc(-50% + ${vx}px), calc(-50% + ${fall - up}px)) rotate(${rnd(420, 900)}deg) scale(.9)`, opacity: 0.95, offset: 0.85 },
      { transform: `translate(calc(-50% + ${vx * 1.05}px), calc(-50% + ${fall - up + 30}px)) rotate(1000deg) scale(.8)`, opacity: 0 },
    ], { duration: rnd(1100, 1700), easing: 'cubic-bezier(.4,.1,.6,1)' });
  }
}

/** Legendary hit: a screen flash (respecting the Screen flash setting) plus slow rays behind the point. */
function legendaryFlash(c: { x: number; y: number }): void {
  if (store.save.settings.flash) {
    const f = take('flash');
    if (f) run(f, [{ opacity: 0 }, { opacity: 0.55, offset: 0.12 }, { opacity: 0 }], { duration: 520, easing: 'ease-out' });
  }
  const r = take('rays');
  if (r) {
    r.style.left = `${c.x}px`; r.style.top = `${c.y}px`;
    run(r, [{ transform: 'translate(-50%, -50%) rotate(0deg) scale(.5)', opacity: 0 }, { transform: 'translate(-50%, -50%) rotate(40deg) scale(1)', opacity: 0.85, offset: 0.25 }, { transform: 'translate(-50%, -50%) rotate(110deg) scale(1.2)', opacity: 0 }], { duration: 1400, easing: 'ease-out' });
  }
}

// ---------------------------------------------------------------- small widgets
/** Animated checkmark: the tick strokes itself in. Returns a ready-to-append badge. */
export function checkBadge(cls = ''): HTMLElement {
  const b = h('span', { class: 'fx-check ' + cls, 'aria-hidden': 'true' });
  b.innerHTML = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10.5" class="fx-check-ring"/><path d="M6.5 12.5l3.8 3.8 7.2-8" pathLength="1" class="fx-check-tick"/></svg>';
  return b;
}

/** Squash-and-stretch on a claim button: press, rebound, settle. */
export function squash(el: Element): void {
  if (reduced()) return;
  (el as HTMLElement).animate([
    { transform: 'scale(1, 1)' }, { transform: 'scale(1.14, .84)', offset: 0.22 }, { transform: 'scale(.9, 1.14)', offset: 0.5 },
    { transform: 'scale(1.05, .97)', offset: 0.75 }, { transform: 'scale(1, 1)' },
  ], { duration: 420, easing: 'ease-out' });
}

/** A glint that runs across a progress bar's fill (add once the fill reaches its width). */
export function glint(bar: Element): void {
  if (reduced()) return;
  bar.classList.remove('fx-glint'); void (bar as HTMLElement).offsetWidth; bar.classList.add('fx-glint');
}

/** Fill a progress bar `<i>` from `from` percent to `to` percent with easing and a glint when it lands. */
export function fillBar(fill: HTMLElement, from: number, to: number, ms = 700, delay = 0): void {
  fill.style.width = `${to}%`;
  if (reduced() || from === to) return;
  const a = fill.animate([{ transform: `scaleX(${from / Math.max(0.0001, to)})` }, { transform: 'scaleX(1)' }], { duration: ms, delay, easing: 'cubic-bezier(.2,.8,.25,1)', fill: 'backwards' });
  fill.style.transformOrigin = '0 50%';
  a.onfinish = () => glint(fill);
}

/** Optional router: ui/announce wiring sends banners through the ONE announcement queue (never stacked, never over a modal). */
export const bannerHook: { show?: (title: string, sub: string | undefined, o: { tone?: Tone; ms?: number }) => boolean } = {};
/** A banner that sweeps across the screen for level-ups ("Mastery up!"). */
export function banner(title: string, sub?: string, o: { tone?: Tone; ms?: number } = {}): void {
  try { if (bannerHook.show?.(title, sub, o)) return; } catch { /* fall back to the sweep */ }
  const tone = TONE[o.tone ?? 'gold'];
  const el = h('div', { class: 'fx-banner', style: { '--bn': tone.main, '--bn-hi': tone.hi } as unknown as Partial<CSSStyleDeclaration> },
    h('b', null, title), sub ? h('span', null, sub) : null);
  fxLayer().appendChild(el);
  sfx('levelUp'); buzz([16, 24, 32]);
  if (reduced()) { setTimeout(() => el.remove(), o.ms ?? 1800); return; }
  const a = el.animate([
    { transform: 'translate(0, -14px) scale(.8)', opacity: 0 }, { transform: 'translate(0, 0) scale(1.06)', opacity: 1, offset: 0.14 },
    { transform: 'translate(0, 0) scale(1)', opacity: 1, offset: 0.2 }, { transform: 'translate(0, 0) scale(1)', opacity: 1, offset: 0.86 },
    { transform: 'translate(0, -10px) scale(.96)', opacity: 0 },
  ], { duration: o.ms ?? 1900, easing: 'ease-out' });
  a.onfinish = () => el.remove();
  rewardBurst(el, { rarity: o.tone ?? 'gold', count: 12, radius: 110, sound: false });
}

/**
 * Staggered entrance: the first `cap` children rise in 40 ms apart. Call after building a list; it only
 * sets classes/vars, so the CSS animation is compositor-only and skipped under reduced motion.
 */
export function stagger(parent: Element, o: { cap?: number; step?: number } = {}): void {
  if (reduced()) return;
  const cap = o.cap ?? 6, step = o.step ?? 40;
  let i = 0;
  for (const c of Array.from(parent.children)) {
    if (i >= cap) break;
    const e = c as HTMLElement;
    e.style.setProperty('--stag', `${i * step}ms`);
    e.classList.add('stag');
    i++;
  }
}

/** Pulse + shine on a NEW badge or a freshly earned item (CSS `.fx-new` loops gently). */
export function markNew(el: Element): void { el.classList.add('fx-new'); }

/**
 * Transient balance chip for token gains on screens without a currency counter (results, claims): it drops in at the
 * top-right, coins fly from `from` into it while the total counts up, then it fades out.
 */
/** Optional router (ui/itemkit.ts): land the coins in a visible token counter instead of the transient chip. */
export const gainHook: { land?: (from: Element | { x: number; y: number }, before: number, after: number) => boolean } = {};
export function gainTokens(from: Element | { x: number; y: number }, before: number, after: number): void {
  if (after <= before) return;
  try { if (gainHook.land?.(from, before, after)) return; } catch { /* fall back to the chip */ }
  const num = h('b', { class: 'num fx-num' }, String(before));
  const chip = h('div', { class: 'fx-balance', 'data-fly': 'tokens' }, h('i', { class: 'coin' }), num);
  fxLayer().appendChild(chip);
  if (reduced()) { num.textContent = String(after); setTimeout(() => chip.remove(), 1600); return; }
  chip.animate([{ transform: 'translateY(-14px) scale(.8)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 220, easing: 'cubic-bezier(.34,1.56,.64,1)', fill: 'both' });
  const n = Math.min(10, Math.max(3, Math.ceil((after - before) / 15)));
  let landed = 0;
  window.setTimeout(() => {
    void flyTo(from, chip, 'coin', { count: n, onArrive: () => {
      landed++;
      num.textContent = String(Math.round(before + ((after - before) * landed) / n));
      if (landed === n) {
        num.textContent = String(after);
        window.setTimeout(() => {
          const a = chip.animate([{ opacity: 1 }, { opacity: 0, transform: 'translateY(-8px)' }], { duration: 320, fill: 'forwards' });
          a.onfinish = () => chip.remove();
        }, 1100);
      }
    } });
  }, 200);
}

// ---------------------------------------------------------------- unboxing helpers (additive)
/**
 * Cheap frame-time watcher: two slow frames in a row (> 50 ms, a hidden-tab gap is ignored) flips `low()` on,
 * 150 calm frames flip it back. Starts low on devices that report <= 2 GB. Call `stop()` when the scene ends.
 */
export function watchFrameBudget(): { low: () => boolean; stop: () => void; stats: () => { frames: number; slow: number; max: number } } {
  const mem = (navigator as unknown as { deviceMemory?: number }).deviceMemory;
  let low = typeof mem === 'number' && mem <= 2;
  let raf = 0, last = 0, slow = 0, calm = 0, frames = 0, slowTotal = 0, max = 0, stopped = false;
  const tick = (ts: number) => {
    if (stopped) return;
    if (last) {
      const dt = ts - last;
      frames++;
      if (dt < 1500) max = Math.max(max, dt);
      if (dt > 50 && dt < 1500) { calm = 0; slowTotal++; if (++slow >= 2) low = true; }
      else if (dt <= 50) { slow = 0; if (low && ++calm >= 150) { low = false; calm = 0; } }
    }
    last = ts;
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  return { low: () => low, stop: () => { stopped = true; cancelAnimationFrame(raf); }, stats: () => ({ frames, slow: slowTotal, max }) };
}

/** A short decaying screen shake on one element (transform only, added on top of other transform animations). */
export function shakeNode(el: Element, amp: number, ms = 360): void {
  if (reduced() || !store.save.settings.shake || amp <= 0) return;
  const n = Math.max(4, Math.round(ms / 45));
  const frames: Keyframe[] = [];
  for (let i = 0; i <= n; i++) {
    const k = 1 - i / n;
    frames.push({ transform: i === n ? 'translate(0,0)' : `translate(${(rnd(-1, 1) * amp * k).toFixed(1)}px, ${(rnd(-1, 1) * amp * k * 0.8).toFixed(1)}px)`, composite: 'add' });
  }
  el.animate(frames, { duration: ms, easing: 'linear' });
}

export interface ParticleSpec {
  x: number; y: number; n: number;
  kind?: 'spark' | 'shard' | 'coin' | 'ember' | 'star';
  /** launch distance range in px (end of the arc, before gravity) */
  dist?: [number, number];
  /** launch angle range in degrees (0 = right, -90 = up) */
  angle?: [number, number];
  /** extra fall in px added to the end point */
  g?: number;
  life?: [number, number]; size?: [number, number]; colors?: string[]; spin?: number; delay?: [number, number];
}
/** Pooled particle emitter for one layer: at most `max` live (14 while `low()` is on), transform/opacity only, recycled on end. */
export function createEmitter(layer: HTMLElement, o: { max: number; low: () => boolean }): { emit: (s: ParticleSpec) => number; live: () => number; clear: () => void } {
  const pool: HTMLElement[] = [];
  const anims = new Set<Animation>();
  let live = 0;
  const cap = () => (o.low() ? Math.min(14, o.max) : o.max);
  const emit = (s: ParticleSpec): number => {
    if (reduced()) return 0;
    let made = 0;
    for (let i = 0; i < s.n; i++) {
      if (live >= cap()) break;
      const el = pool.pop() ?? document.createElement('i');
      const sz = rnd(...(s.size ?? [6, 12]));
      el.className = 'ub-p ' + (s.kind ?? 'spark');
      el.style.width = el.style.height = `${sz.toFixed(1)}px`;
      el.style.setProperty('--pc', (s.colors ?? ['#ffd9bf'])[i % (s.colors?.length ?? 1)]);
      layer.appendChild(el);
      live++; made++;
      const [a0, a1] = s.angle ?? [0, 360];
      const ang = (rnd(a0, a1) * Math.PI) / 180;
      const d = rnd(...(s.dist ?? [60, 160]));
      const dx = Math.cos(ang) * d, dy = Math.sin(ang) * d, g = s.g ?? 0;
      const spin = (s.spin ?? 240) * rnd(-1, 1);
      const T = (x: number, y: number, sc: number, r: number) => `translate3d(${(s.x + x).toFixed(1)}px, ${(s.y + y).toFixed(1)}px, 0) scale(${sc}) rotate(${r.toFixed(0)}deg)`;
      const a = el.animate([
        { transform: T(0, 0, 0.2, 0), opacity: 0 },
        { transform: T(dx * 0.6, dy * 0.6, 1, spin * 0.4), opacity: 1, offset: 0.2, easing: 'cubic-bezier(.2,.7,.4,1)' },
        { transform: T(dx, dy + g, 0.7, spin), opacity: 0.9, offset: 0.78 },
        { transform: T(dx * 1.04, dy + g * 1.15, 0.5, spin * 1.1), opacity: 0 },
      ], { duration: rnd(...(s.life ?? [700, 1100])), delay: s.delay ? rnd(...s.delay) : 0, fill: 'both' });
      anims.add(a);
      const end = () => { anims.delete(a); a.cancel(); el.remove(); live = Math.max(0, live - 1); if (pool.length < 48) pool.push(el); };
      a.onfinish = end; a.oncancel = () => undefined;
    }
    return made;
  };
  return { emit, live: () => live, clear: () => { for (const a of Array.from(anims)) { a.finish(); } } };
}
