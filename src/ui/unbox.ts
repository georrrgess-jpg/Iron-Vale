/**
 * Chest unboxing choreography (presentation only: the outcome is committed before any of this runs).
 *
 * Stage: the chest drops in (bounce + dust), idles with neutral-gold seams, and on tap/hold charges (shake that grows,
 * glowing seams, keyhole leak). Near the end of the charge the light shifts to the item's rarity (the "tell").
 * Blast: lid opens, flash, tiered burst. The item then flies out to its resting spot on the result view (FLIP) and the
 * result's own parts (pedestal, rune ring, name plate, rarity banner, stats, actions) stamp in one by one.
 *
 * Tiers escalate in length and identity: common = clean pop, rare = light shafts + hit-stop, epic = vortex + lightning +
 * shockwaves, legendary = staged fake-out, god-rays, flash, particle fountain, coin rain, fanfare.
 * Everything animates transform/opacity only; particles come from one pooled emitter (<= 40 live, 14 on a slow device).
 * Reduced motion: no drop, shake, flash or particles; a short fade keeps the rarity colour and banner.
 */
import { h } from './dom';
import { img } from '../game/assets';
import { sfx, buzz, unlockAudio } from '../game/audio';
import { store } from '../app/store';
import { itemArt } from './components';
import { createEmitter, shakeNode, watchFrameBudget } from './juice';
import type { ChestOutcome, Rarity } from '../core/types';

const RANK: Record<Rarity, number> = { common: 0, rare: 1, epic: 2, legendary: 3 };
/** Per-tier pacing (ms) and intensity. */
const TIER = {
  common:    { charge: 1000, hit: 0,   rise: 560,  stamp: 60,  banner: 160, chip: 130, acts: 110, flash: 0.22, shake: 0,  rings: 0 },
  rare:      { charge: 1350, hit: 80,  rise: 720,  stamp: 100, banner: 230, chip: 180, acts: 150, flash: 0.4,  shake: 3,  rings: 1 },
  epic:      { charge: 1850, hit: 120, rise: 950,  stamp: 150, banner: 320, chip: 260, acts: 210, flash: 0.6,  shake: 8,  rings: 2 },
  legendary: { charge: 2700, hit: 240, rise: 1250, stamp: 260, banner: 560, chip: 430, acts: 520, flash: 1,    shake: 13, rings: 3 },
} as const;
const COL: Record<Rarity, string[]> = {
  common: ['#fff6dc', '#ffe9a8', '#ffffff'],
  rare: ['#7cc4ff', '#cfeaff', '#4db3ff'],
  epic: ['#c98bff', '#f0dcff', '#8e4bff', '#ffffff'],
  legendary: ['#ffd25a', '#fff3c4', '#ffb23c', '#ffe9a0'],
};
const AUTO_OPEN_MS = 5000;

export interface ResultParts { view: HTMLElement; tags: HTMLElement; art: HTMLElement; name: HTMLElement; chip: HTMLElement; extra: HTMLElement[]; actions: HTMLElement; more: HTMLElement; skin: boolean; artSize: number; onChip?: () => void }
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
  readonly entering: boolean;
  stats(): { frames: number; slow: number; max: number };
}

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const BOLTS = ['M100 8 L88 48 L108 62 L84 104 L104 118 L90 160', 'M100 8 L112 44 L94 66 L116 98 L98 122 L112 168', 'M100 8 L70 40 L86 58 L58 92 L76 108'];

function shakeFrames(charge: number, tier: number, still?: [number, number]): Keyframe[] {
  const n = Math.max(8, Math.round(charge / 50));
  const f: Keyframe[] = [];
  let sign = 1;
  for (let i = 0; i <= n; i++) {
    const k = i / n;
    const calm = !!still && k > still[0] && k < still[1];
    if (calm) { f.push({ transform: 'translate(0, -3px) scale(1.02, 1.045)' }); continue; }
    const a = 0.6 + (3 + tier * 1.6) * Math.pow(k, 1.5), r = 0.3 + (1.4 + tier * 0.7) * Math.pow(k, 1.4);
    sign = -sign;
    f.push({ transform: `translate(${(sign * a).toFixed(1)}px, ${(i % 3 === 0 ? -a * 0.4 : 0).toFixed(1)}px) rotate(${(sign * r).toFixed(2)}deg) scale(${(1 + 0.06 * k).toFixed(3)})` });
  }
  return f;
}

export function createUnbox(out: ChestOutcome, o: { quick: boolean; onBlast: (c: UnboxCtl) => void }): UnboxCtl {
  const rar = out.rarity, tier = RANK[rar], T = TIER[rar];
  const reduced = () => store.reduced;
  const flashOn = () => store.save.settings.flash;
  const budget = watchFrameBudget();
  const outer = h('div', { class: `rvl-stage ub r-${rar}` });
  /** The camera: everything lives in here, oversized by 16px so a shake or push never shows an edge. */
  const root = h('div', { class: 'ub-cam' });
  outer.append(root);

  // ---- chest + its light layers (all centred on the chest)
  const lay = (cls: string) => h('i', { class: cls, 'aria-hidden': 'true' });
  const bolts = h('i', { class: 'ub-bolts', 'aria-hidden': 'true' });
  bolts.innerHTML = `<svg viewBox="0 0 200 200">${BOLTS.map((d) => `<path d="${d}" class="g"/><path d="${d}" class="c"/>`).join('')}</svg>`;
  const shafts = Array.from({ length: 5 }, (_, i) => h('i', { class: 'ub-shaft', style: `--a:${(i - 2) * 24}deg;--l:${0.78 + (i % 2) * 0.22}` }));
  const fx = h('div', { class: 'ub-fx', 'aria-hidden': 'true' },
    lay('ub-aura n'), lay('ub-aura t'), lay('ub-rays n'), lay('ub-rays t'), lay('ub-vortex'), ...shafts, lay('ub-dust'),
    lay('ub-bloom'), lay('ub-ring a'), lay('ub-ring b'), lay('ub-ring c'), bolts);
  const closed = h('img', { class: 'ub-closed', src: img('chest_closed'), alt: '', draggable: 'false' });
  const opened = h('img', { class: 'ub-open', src: img('chest_open'), alt: '', draggable: 'false' });
  const body = h('div', { class: 'ub-body' }, closed, opened, lay('ub-seam n'), lay('ub-seam t'), lay('ub-key n'), lay('ub-key t'), lay('ub-leak n'), lay('ub-leak t'));
  const chestBtn = h('button', { class: 'rvl-chest', type: 'button', 'aria-label': 'Open the chest' }, fx, h('i', { class: 'ub-shadow' }), body);
  const fill = lay('ub-fill');
  const promptTxt = h('b', null, 'Tap to open');
  const prompt = h('div', { class: 'rvl-prompt', 'aria-hidden': 'true' }, h('span', { class: 'ub-pill' }, fill, promptTxt));
  const dim = lay('ub-dim'), vig = lay('ub-vig'), flash = lay('ub-flash'), parts = h('div', { class: 'ub-parts', 'aria-hidden': 'true' });
  const motes = h('div', { class: 'rvl-motes', 'aria-hidden': 'true' },
    ...Array.from({ length: 10 }, (_, i) => h('i', { style: `left:${(i * 37 + 11) % 96}%;--dur:${(5 + (i * 7) % 5).toFixed(1)}s;--del:${(-((i * 13) % 9)).toFixed(1)}s;--sz:${3 + (i * 5) % 5}px;--dx:${((i % 5) - 2) * 9}px` })));
  root.append(h('div', { class: 'rvl-glow' }), dim, motes, vig, chestBtn, prompt, parts, flash);
  const em = createEmitter(parts, { max: 40, low: budget.low });
  const q = <E extends Element>(sel: string, from: ParentNode = chestBtn) => Array.from(from.querySelectorAll<E>(sel));

  let timers: number[] = [];
  let waiting: HTMLElement | null = null;
  let opened_ = false, done = false, entering = false, gone = false, skipped = false;
  const later = (fn: () => void, ms: number, keep = false) => { const id = window.setTimeout(() => { if (!gone || keep) fn(); }, ms); timers.push(id); };
  let enterAnims: Animation[] = [];
  const A = (el: Element, frames: Keyframe[], opts: KeyframeAnimationOptions): Animation => { const a = el.animate(frames, { fill: 'both', ...opts }); return a; };
  const centre = () => {
    const rr = root.getBoundingClientRect(), cr = chestBtn.getBoundingClientRect();
    return { x: cr.left + cr.width / 2 - rr.left, y: cr.top + cr.height / 2 - rr.top, w: cr.width, h: cr.height };
  };

  // ------------------------------------------------------------ phase 1: drop + idle
  const start = () => {
    sfx('whoosh');
    if (!reduced()) {
      const a = chestBtn.animate([
        { transform: 'translateY(-62vh) scale(.92, 1.1)', opacity: 0 },
        { transform: 'translateY(0) scale(1.12, .86)', opacity: 1, offset: 0.5, easing: 'cubic-bezier(.2,.9,.3,1)' },
        { transform: 'translateY(-24px) scale(.97, 1.05)', offset: 0.72, easing: 'cubic-bezier(.5,0,.8,.5)' },
        { transform: 'translateY(0) scale(1.05, .95)', offset: 0.9 },
        { transform: 'none' },
      ], { duration: 820, easing: 'cubic-bezier(.5,0,.9,.6)' });
      a.onfinish = () => chestBtn.classList.add('ready');
      later(() => {
        sfx('ubDrop'); buzz(18);
        const c = centre();
        A(q('.ub-dust')[0], [{ transform: 'translate(-50%, 0) scale(.3, .12)', opacity: 0.8 }, { transform: 'translate(-50%, 0) scale(1.7, .5)', opacity: 0 }], { duration: 620, easing: 'ease-out' });
        em.emit({ x: c.x, y: c.y + c.h * 0.36, n: 8, kind: 'spark', dist: [30, 90], angle: [-200, 20], g: 10, life: [500, 800], size: [5, 9], colors: ['#d9c9a8', '#bfae92'] });
        shakeNode(root, 3, 220);
      }, 410);
    } else chestBtn.classList.add('ready');
    later(open, AUTO_OPEN_MS);
  };

  // ------------------------------------------------------------ phase 2: charge (shake, seams, tell)
  const open = () => {
    if (opened_ || done) return;
    opened_ = true;
    chestBtn.disabled = true;
    const charge = o.quick ? Math.round(T.charge * 0.55) : T.charge;
    sfx('latch'); sfx('ubCharge', { n: charge, rarity: rar, step: 0 });
    later(() => sfx('ubCharge', { n: charge, rarity: rar, step: 1 }), charge * 0.4 - 40);
    for (let i = 1; i <= 6; i++) later(() => buzz(6 + i * 5), (charge * i * i) / 38);
    outer.classList.add('charging');
    promptTxt.textContent = 'Opening';
    if (reduced()) { outer.classList.add('tell'); later(blast, 260); return; }
    const k = charge;
    const still: [number, number] | undefined = tier === 3 ? [0.5, 0.64] : undefined;
    A(body, shakeFrames(k, tier, still), { duration: k, easing: 'linear' });
    A(fill, [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: k, easing: 'cubic-bezier(.4,0,.9,.7)' });
    A(dim, [{ opacity: 0 }, { opacity: 0.7 }], { duration: k });
    const neutral = q('.n', fx).concat(q('.n', body));
    const lvl = (e: Element) => (e.classList.contains('ub-aura') ? [0.3, 0.75] : e.classList.contains('ub-rays') ? [0, 0.4] : [0.25, 1]);
    neutral.forEach((e) => { const [lo, hi] = lvl(e); A(e, [{ opacity: lo }, { opacity: hi }], { duration: k * 0.62, easing: 'ease-in' }); });
    const tellAt = k * 0.64;
    later(() => {
      outer.classList.add('tell');
      q('.t', root).forEach((e) => A(e, [{ opacity: 0 }, { opacity: e.classList.contains('ub-rays') ? [0, 0.35, 0.5, 0.9][tier] : 1 }], { duration: 320, easing: 'ease-out' }));
      neutral.forEach((e) => A(e, [{ opacity: lvl(e)[1] }, { opacity: 0 }], { duration: 320 }));
      if (tier >= 1) shafts.forEach((s, i) => A(s, [{ opacity: 0, transform: `rotate(var(--a)) scaleY(0)` }, { opacity: 0.55, transform: `rotate(var(--a)) scaleY(var(--l))` }], { duration: 420 + i * 40, easing: 'ease-out' }));
      if (tier === 2) A(q('.ub-vortex')[0], [{ opacity: 0, transform: 'translate(-50%,-50%) rotate(0) scale(1.3)' }, { opacity: 0.45, transform: 'translate(-50%,-50%) rotate(-240deg) scale(.9)' }], { duration: k - tellAt });
      if (tier === 3) A(q('.ub-rays.t')[0], [{ opacity: 0, transform: 'rotate(0) scale(.7)' }, { opacity: 0.9, transform: 'rotate(30deg) scale(1.2)' }], { duration: k - tellAt });
      shakeNode(root, 1.5 + tier, 200);
    }, tellAt);
    if (tier === 3) {
      later(() => { sfx('ubCreak'); buzz([20, 40, 20]); A(dim, [{ opacity: 0.5 }, { opacity: 0.9 }, { opacity: 0.5 }], { duration: k * 0.14 }); }, k * 0.5);
    }
    later(blast, k);
  };

  // ------------------------------------------------------------ phase 3: blast
  const blast = () => {
    if (done) return;
    done = true;
    outer.classList.add('blasted');
    chestBtn.classList.add('opened');
    const low = budget.low();
    outer.classList.toggle('ub-low', low);
    sfx('ubBurst', { rarity: rar });
    if (tier === 3) later(() => sfx('ubBurst', { rarity: rar, step: 1 }), 220);
    buzz(tier === 3 ? [30, 30, 60, 30, 90] : tier === 2 ? [25, 25, 50] : tier === 1 ? [20, 20, 30] : 20);
    const colors = COL[rar];
    if (reduced()) { o.onBlast(ctl); return; }
    body.getAnimations().forEach((a) => a.cancel());
    const c = centre();
    const topY = c.y - c.h * 0.12;
    // light bloom + flash (flash respects the Screen flash setting)
    A(q('.ub-bloom')[0], [{ opacity: 0, transform: 'translate(-50%,-50%) scale(.2)' }, { opacity: 1, transform: 'translate(-50%,-50%) scale(1.3)', offset: 0.3 }, { opacity: 0, transform: `translate(-50%,-50%) scale(${2 + tier * 0.7})` }], { duration: 650 + tier * 220, easing: 'ease-out' });
    if (flashOn()) {
      const f = T.flash;
      A(flash, tier === 3
        ? [{ opacity: 0 }, { opacity: 1, offset: 0.08 }, { opacity: 0.95, offset: 0.35 }, { opacity: 0 }]
        : [{ opacity: 0 }, { opacity: f, offset: 0.15 }, { opacity: 0 }], { duration: tier === 3 ? 900 : 420 + tier * 120, easing: 'ease-out' });
    }
    A(vig, [{ opacity: 0 }, { opacity: tier >= 2 ? 0.95 : 0.4 + tier * 0.15, offset: 0.2 }, { opacity: 0 }], { duration: 700 + tier * 350 });
    // chest pop: squash then the lid is open
    A(body, [{ transform: 'scale(.94, 1.08)' }, { transform: 'scale(1.1, .92)', offset: 0.3 }, { transform: 'scale(1)' }], { duration: 360, easing: 'ease-out' });
    // shockwaves
    q('.ub-ring', fx).slice(0, T.rings).forEach((r, i) => A(r, [{ opacity: 0.95, transform: 'translate(-50%,-50%) scale(.15)' }, { opacity: 0, transform: `translate(-50%,-50%) scale(${2.4 + tier * 0.5})` }], { duration: 620 + tier * 120, delay: i * 130, easing: 'cubic-bezier(.15,.7,.3,1)' }));
    if (!low) {
      if (tier >= 1) shafts.forEach((s, i) => A(s, [{ opacity: 0.2, transform: 'rotate(var(--a)) scaleY(.2)' }, { opacity: 1, transform: `rotate(var(--a)) scaleY(${1.15 + tier * 0.15})`, offset: 0.3 }, { opacity: 0, transform: `rotate(calc(var(--a) * 1.25)) scaleY(${1.3 + tier * 0.2})` }], { duration: 700 + tier * 160, delay: i * 25, easing: 'ease-out' }));
      if (tier === 2) {
        A(q('.ub-vortex')[0], [{ opacity: 0.6, transform: 'translate(-50%,-50%) rotate(0) scale(.6)' }, { opacity: 1, transform: 'translate(-50%,-50%) rotate(-200deg) scale(1.3)', offset: 0.35 }, { opacity: 0, transform: 'translate(-50%,-50%) rotate(-540deg) scale(2.4)' }], { duration: 1100, easing: 'cubic-bezier(.3,.6,.4,1)' });
        q('.ub-bolts', fx).forEach((b) => { A(b, [{ opacity: 0 }, { opacity: 1, offset: 0.08 }, { opacity: 0.2, offset: 0.2 }, { opacity: 1, offset: 0.3 }, { opacity: 0, offset: 0.6 }, { opacity: 0.8, offset: 0.7 }, { opacity: 0 }], { duration: 900 }); });
      }
    }
    if (tier === 3) {
      A(q('.ub-rays.t')[0], [{ opacity: 0.9, transform: 'rotate(30deg) scale(1.2)' }, { opacity: 1, transform: 'rotate(70deg) scale(2)', offset: 0.35 }, { opacity: 0.45, transform: 'rotate(160deg) scale(2.2)' }], { duration: 2400, easing: 'linear' });
    }
    // camera: light push (rare), shake (epic+), slow push + big shake (legendary)
    if (tier === 1) A(root, [{ transform: 'scale(1)' }, { transform: 'scale(1.045)' }], { duration: 650, easing: 'ease-out' });
    if (tier === 3) A(root, [{ transform: 'scale(1)' }, { transform: 'scale(1.07)' }], { duration: 1500, easing: 'cubic-bezier(.2,.6,.3,1)' });
    shakeNode(root, T.shake, 340 + tier * 110);
    // particles
    const mk = (n: number, kind: 'spark' | 'shard' | 'star' | 'ember', dist: [number, number], extra: Partial<Parameters<typeof em.emit>[0]> = {}) => em.emit({ x: c.x, y: topY, n, kind, dist, colors, life: [650, 1100], ...extra });
    if (tier === 0) mk(6, 'spark', [50, 110], { size: [4, 8] });
    if (tier === 1) { mk(10, 'spark', [80, 190], { size: [4, 9] }); mk(3, 'star', [70, 150], { size: [10, 14] }); }
    if (tier === 2) { mk(14, 'shard', [110, 270], { size: [7, 13], g: 130, spin: 480, life: [900, 1500] }); mk(6, 'spark', [70, 180]); }
    if (tier === 3) {
      mk(12, 'spark', [120, 300], { size: [5, 11], g: 60, life: [900, 1500] });
      mk(10, 'shard', [120, 320], { size: [8, 14], g: 120, spin: 520, life: [1000, 1700] });
      mk(5, 'star', [90, 200], { size: [12, 18], life: [1100, 1700] });
      const W = root.clientWidth;
      for (let i = 0; i < 12; i++) later(() => {
        em.emit({ x: rnd(10, W - 10), y: -24, n: 1, kind: i % 3 ? 'coin' : 'ember', dist: [60, 100], angle: [78, 102], g: root.clientHeight * 0.8, life: [1300, 1900], size: i % 3 ? [14, 20] : [5, 9], colors: i % 3 ? ['#ffd25a'] : ['#ffb23c', '#ffe9a0'], spin: 700 });
      }, 300 + i * 150);
    }
    // hit-stop: the impact frame holds for a beat before the item comes out
    later(() => o.onBlast(ctl), T.hit);
    if (tier >= 2) later(() => sfx('ubStamp', { rarity: rar }), 120);
  };

  // ------------------------------------------------------------ phase 4: the item flies out, the result view stamps in
  const enter = (p: ResultParts) => {
    const E = (el: Element, frames: Keyframe[], opts: KeyframeAnimationOptions) => { const a = A(el, frames, opts); enterAnims.push(a); return a; };
    const view = p.view;
    waiting = view;
    if (skipped) { waiting?.classList.remove('ub-wait'); outer.remove(); p.onChip?.(); A(view, [{ opacity: 0 }, { opacity: 1 }], { duration: 220 }); return; }
    entering = true;
    view.classList.add('ub-wait');
    if (reduced()) {
      p.onChip?.();
      [view].forEach((e) => E(e, [{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: 'ease-out' }));
      A(outer, [{ opacity: 1 }, { opacity: 0 }], { duration: 240, easing: 'ease-out' });
      later(() => { gone = true; outer.remove(); entering = false; view.classList.remove('ub-wait'); }, 300, true);
      return;
    }
    const rise = o.quick ? T.rise * 0.7 : T.rise;
    const rr = root.getBoundingClientRect(), ar = (p.art.querySelector('.item-art, .rsl-hero') ?? p.art).getBoundingClientRect(), c = centre();
    const tx = ar.left + ar.width / 2 - rr.left, ty = ar.top + ar.height / 2 - rr.top;
    const dx = c.x - tx, dy = c.y - c.h * 0.1 - ty;
    const D0 = 140; // chest recedes while the item lifts
    const tArr = D0 + rise;
    // chest steps back and dims
    A(chestBtn, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(6%) scale(.78)' }], { duration: 520, delay: 60, easing: 'ease-in' });
    A(prompt, [{ opacity: 1 }, { opacity: 0 }], { duration: 160 });
    // the clone rises on a beam of light: fast out of the chest, a slow-motion beat just before it lands
    const clone = h('div', { class: 'ub-clone', style: `left:${tx - p.artSize / 2}px;top:${ty - p.artSize / 2}px;width:${p.artSize}px;height:${p.artSize}px` }, itemArt(out.itemId, p.artSize, { diagonal: !p.skin && out.itemKind === 'weapon' }));
    root.append(clone);
    const beam = h('i', { class: 'ub-beam', style: `left:${c.x}px;top:${c.y}px;height:${Math.max(40, c.y - ty + 40)}px` });
    root.insertBefore(beam, chestBtn.nextSibling);
    A(beam, [{ opacity: 0, transform: 'translate(-50%,-100%) scaleY(.1)' }, { opacity: 0.9, transform: 'translate(-50%,-100%) scaleY(1)', offset: 0.35 }, { opacity: 0, transform: 'translate(-50%,-100%) scaleY(1)' }], { duration: tArr + 200, delay: 40, easing: 'ease-out' });
    const slow = tier === 3 ? 0.62 : tier === 2 ? 0.72 : 0.8;
    E(clone, [
      { opacity: 0, transform: `translate(${dx}px, ${dy}px) scale(.25) rotate(-10deg)` },
      { opacity: 1, transform: `translate(${dx * 0.18}px, ${dy * 0.18}px) scale(${0.9 + tier * 0.06}) rotate(4deg)`, offset: slow, easing: 'cubic-bezier(.1,.7,.3,1)' },
      { opacity: 1, transform: 'translate(0,0) scale(1) rotate(0deg)', offset: (rise + 40) / (rise + 130) },
      { opacity: 0, transform: 'translate(0,0) scale(1)' },
    ], { duration: rise + 130, delay: D0 - 40, easing: 'linear' });
    clone.style.setProperty('--ubd', `${tArr}`);
    // hidden-until-ready parts: backwards fill keeps them invisible until their delay elapses
    const hide = (el: Element, delay: number, dur: number, from: Keyframe, to: Keyframe = { opacity: 1, transform: 'none' }) =>
      E(el, [from, to], { duration: dur, delay, easing: 'cubic-bezier(.2,.9,.3,1.15)', fill: 'backwards' });
    const artDelay = D0 + rise * 0.55;
    hide(p.art, artDelay, 360, { opacity: 0, transform: 'scale(.9)' });
    const item = p.art.querySelector('.item-art, .rsl-hero');
    if (item) E(item, [{ opacity: 0 }, { opacity: 1 }], { duration: 90, delay: tArr - 40, fill: 'backwards' });
    const ped = q('.ub-ped, .ub-col', p.art), rune = q('.ub-rune', p.art);
    ped.forEach((e) => E(e, [{ opacity: 0, transform: 'translateX(-50%) scale(.3, .1)' }, { opacity: 1, transform: 'translateX(-50%) scale(1)' }], { duration: 520, delay: D0 + rise * 0.3, fill: 'backwards', easing: 'ease-out' }));
    rune.forEach((e) => E(e, [{ opacity: 0, transform: 'translate(-50%,-50%) scale(.4) rotate(-120deg)' }, { opacity: 1, transform: 'translate(-50%,-50%) scale(1) rotate(0)' }], { duration: 700, delay: D0 + rise * 0.3, fill: 'backwards', easing: 'cubic-bezier(.2,.9,.3,1)' }));
    // name plate stamp
    const tStamp = tArr + T.stamp;
    E(p.name, [{ opacity: 0, transform: `scale(${1.9 + tier * 0.25})` }, { opacity: 1, transform: 'scale(.95)', offset: 0.6 }, { opacity: 1, transform: 'none' }], { duration: 300 + tier * 40, delay: tStamp, fill: 'backwards', easing: 'cubic-bezier(.3,.8,.3,1)' });
    // banner
    const tBan = tStamp + T.banner;
    E(p.tags, [{ opacity: 0, transform: `translateY(-10px) scale(${1.5 + tier * 0.2})` }, { opacity: 1, transform: 'scale(.96)', offset: 0.6 }, { opacity: 1, transform: 'none' }], { duration: 320 + tier * 50, delay: tBan, fill: 'backwards', easing: 'cubic-bezier(.3,.8,.3,1)' });
    const tChip = tBan + T.chip;
    [p.chip, ...p.extra].forEach((e, i) => hide(e, tChip + i * 90, 340, { opacity: 0, transform: 'translateY(14px)' }));
    const tActs = tChip + T.acts;
    [p.actions, p.more].forEach((e, i) => hide(e, tActs + i * 80, 380, { opacity: 0, transform: 'translateY(16px)' }));
    const tEnd = tActs + 500;
    // sound + haptics + particles in step with the visuals
    later(() => {
      sfx('glint'); buzz(15);
      if (tier >= 1) em.emit({ x: tx, y: ty + p.artSize * 0.3, n: 3 + tier * 3, kind: 'spark', dist: [50, 120 + tier * 30], angle: [-175, -5], g: 24, colors: COL[rar], size: [4, 9], life: [500, 900] });
      if (tier >= 2) A(p.art, [{ transform: 'scale(1)' }, { transform: 'scale(1.025)', offset: 0.3 }, { transform: 'scale(1)' }], { duration: 380, easing: 'ease-out' });
    }, tArr - 40);
    later(() => p.onChip?.(), tChip);
    later(() => { sfx('ubStamp', { rarity: rar }); buzz(tier >= 2 ? 35 : 20); shakeNode(root, 2 + tier * 2, 200); const nr = p.name.getBoundingClientRect(); em.emit({ x: nr.left + nr.width / 2 - rr.left, y: nr.top + nr.height / 2 - rr.top, n: 4 + tier * 3, kind: 'spark', dist: [60, 140 + tier * 40], angle: [-180, 0], g: 30, colors: COL[rar], size: [4, 8] }); }, tStamp + 60);
    if (tier >= 1) later(() => { sfx('ubStamp', { rarity: rar }); const br = p.tags.getBoundingClientRect(); em.emit({ x: br.left + br.width / 2 - rr.left, y: br.top + br.height / 2 - rr.top, n: 4 + tier * 3, kind: tier >= 2 ? 'shard' : 'spark', dist: [50, 130], g: 40, colors: COL[rar], size: [5, 10] }); buzz(tier >= 2 ? 40 : 20); }, tBan + 80);
    if (tier === 3) {
      later(() => { sfx('glint'); em.emit({ x: tx, y: ty, n: 8, kind: 'star', dist: [90, 180], colors: COL[rar], size: [10, 16], life: [900, 1400] }); }, tActs);
      later(() => { const ab = p.actions.getBoundingClientRect(); em.emit({ x: ab.left + ab.width / 2 - rr.left, y: ab.top - rr.top, n: 8, kind: 'spark', dist: [40, 110], angle: [-170, -10], g: 20, colors: COL[rar], size: [4, 8] }); p.actions.classList.add('ub-flourish'); }, tActs + 380);
    }
    if (tier >= 2) later(() => { sfx('coinTick', { n: 3 }); }, tArr + 30);
    later(() => { entering = false; waiting?.classList.remove('ub-wait'); }, tActs + 260, true);
    later(() => { gone = true; outer.remove(); }, tEnd + (tier === 3 ? 1800 : 700), true);
  };
  const fast = () => {
    if (!entering) return;
    entering = false;
    waiting?.classList.remove('ub-wait');
    enterAnims.forEach((a) => { try { a.finish(); } catch { /* cancelled */ } });
    enterAnims = [];
    timers.forEach(clearTimeout); timers = [];
    gone = true;
    em.clear();
    A(root, [{ opacity: 1 }, { opacity: 0 }], { duration: 220 }).onfinish = () => outer.remove();
  };
  const skip = () => {
    if (done && !entering) return;
    gone = true; done = true; skipped = true;
    timers.forEach(clearTimeout); timers = [];
    o.onBlast(ctl);
  };
  const destroy = () => { gone = true; timers.forEach(clearTimeout); timers = []; budget.stop(); em.clear(); root.getAnimations({ subtree: true }).forEach((a) => a.cancel()); };

  const tapOpen = () => { unlockAudio(); open(); };
  chestBtn.addEventListener('pointerdown', tapOpen);
  chestBtn.addEventListener('click', tapOpen);
  prompt.addEventListener('click', tapOpen);
  const ctl: UnboxCtl = { el: outer, chestBtn, start, skip, destroy, enter, fast, get entering() { return entering; }, stats: () => ({ ...budget.stats() }) };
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
  if (rar === 'epic' || rar === 'legendary') out.push(h('i', { class: 'ub-foil', 'aria-hidden': 'true' }), h('i', { class: 'ub-edge', 'aria-hidden': 'true' }));
  if (rar === 'legendary') out.push(h('i', { class: 'ub-orbit', 'aria-hidden': 'true' }, h('b'), h('b'), h('b')));
  return out;
}

/** The rarity banner for the result's tag row: ornament + word + light sweep, bigger and brighter with the tier. */
export function rarityBanner(rar: Rarity): HTMLElement {
  return h('span', { class: `ub-banner r-${rar}` }, h('i', { class: 'wing l' }), h('b', null, rar), h('i', { class: 'wing r' }), h('i', { class: 'sweep' }));
}
