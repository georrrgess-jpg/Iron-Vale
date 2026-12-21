/**
 * Chest unboxing choreography (presentation only: the outcome is committed before any of this runs).
 *
 * Stage: the chest drops in sealed (banded steel straps + a glowing clasp seal; frost bindings on the Aurora Vault), idles,
 * and on tap charges: a heartbeat that speeds up (pulse ring, pips, rumble haptics), the strap halves and the clasp seal
 * bursting off one by one, a slow camera push, light leaking from the seams. Near the end the light shifts to the item's rarity (the "tell"); legendary stops the heart for a beat first.
 * Blast: freeze-frame, lid opens, flash, speed-lines, lens streak, debris, tiered burst. The item lifts out on an arc with
 * a trail, hangs in the light (a hit-stop stamp on epic and legendary), then settles into the result card whose parts
 * (pedestal, rune ring, name plate, rarity banner, NEW stamp, stats, actions) land one by one.
 *
 * Tiers escalate in length and identity: common = clean pop, rare = light shafts + hit-stop, epic = vortex + lightning +
 * shockwaves, legendary = staged fake-out, god-rays, flash, particle fountain, ember rain, fanfare.
 * Pacing: the frequent tiers are quick (common ~2 s, rare <= 3 s, epic <= 4.5 s from the tap to the actions); legendary and
 * mythic keep the long build-up. A tap anywhere fast-forwards the current stage (`advance`): charge -> blast -> result.
 * Everything animates transform/opacity only; particles come from one pooled emitter (<= 40 live, 14 on a slow device).
 * Reduced motion: no drop, shake, flash or particles; a short fade keeps the rarity colour and banner.
 *
 * Frostforge pass: the chest is code-drawn (ui/chest_art.ts, tier art incl. the Aurora Vault) and its lid is torn off
 * on the blast; the seal is frost-steel; light leaks glacier-cyan until the tell. The item leaves the chest as a face-down
 * card that flips to its face mid-flight. Mythic (tier 4) is staged as a legendary fake-out that TEARS: the amber light
 * cracks into crimson + cyan, an aurora floods the screen, a prismatic ring bursts screen-wide and the word MYTHIC slams in.
 */
import { h } from './dom';
import { chestSvg, type ChestTier } from './chest_art';
import { sfx, buzz, unlockAudio } from '../game/audio';
import { store } from '../app/store';
import { itemArt } from './components';
import { createEmitter, shakeNode, watchFrameBudget, flyTo } from './juice';
import type { ChestOutcome, Rarity } from '../core/types';

const RANK: Record<Rarity, number> = { common: 0, rare: 1, epic: 2, legendary: 3, mythic: 4 };
/** Per-tier pacing (ms) and intensity. */
const TIER = {
  common:    { charge: 560,  hit: 0,   rise: 420,  hold: 0,   freeze: 0,   stamp: 40,  banner: 90,  chip: 60,  acts: 60,  flash: 0.22, shake: 0,  rings: 0, hero: 1.2 },
  rare:      { charge: 640,  hit: 50,  rise: 440,  hold: 80,  freeze: 50,  stamp: 60,  banner: 120, chip: 80,  acts: 70,  flash: 0.4,  shake: 3,  rings: 1, hero: 1.45 },
  epic:      { charge: 950,  hit: 70,  rise: 540,  hold: 180, freeze: 80,  stamp: 80,  banner: 160, chip: 110, acts: 100, flash: 0.6,  shake: 8,  rings: 2, hero: 1.7 },
  legendary: { charge: 2700, hit: 200, rise: 960,  hold: 640, freeze: 190, stamp: 230, banner: 520, chip: 400, acts: 480, flash: 1,    shake: 13, rings: 3, hero: 1.9 },
  mythic:    { charge: 3600, hit: 280, rise: 1100, hold: 900, freeze: 260, stamp: 260, banner: 600, chip: 440, acts: 560, flash: 1,    shake: 16, rings: 3, hero: 2.0 },
} as const;
const COL: Record<Rarity, string[]> = {
  common: ['#eef5fc', '#c9d6e4', '#ffffff'],
  rare: ['#5fb0ff', '#cfe6ff', '#3b9dff'],
  epic: ['#c58bff', '#f0e0ff', '#9a45ff', '#ffffff'],
  legendary: ['#ffb43c', '#ffe2b0', '#ff9a1a', '#fff0d6'],
  mythic: ['#ff2f5f', '#36e6ff', '#ffffff', '#ff8ab0', '#9ff3ff'],
};
/** Frost-steel shards from the seal; the chest's ember-trimmed debris. */
const STEEL = ['#bcd7ee', '#6f8aa8', '#ffffff', '#9fe8ff'];
const GOLD = ['#ff8a4c', '#62d8ff', '#ffe0c8'];
/** Per-tier lookups that index arrays by tier (0..4). */
const T5 = (a: readonly number[], t: number) => a[Math.min(a.length - 1, t)];
const AUTO_OPEN_MS = 5000;
const PIPS = 20;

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
  /** Tap anywhere: open, cut the charge to the blast, or finish the entrance (whichever stage is running). */
  advance(): void;
  readonly entering: boolean;
  stats(): { frames: number; slow: number; max: number };
}

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const BOLTS = ['M100 8 L88 48 L108 62 L84 104 L104 118 L90 160', 'M100 8 L112 44 L94 66 L116 98 L98 122 L112 168', 'M100 8 L70 40 L86 58 L58 92 L76 108'];
/**
 * The seal over the chest front (viewBox matches the chest art, 224 x 180): two banded steel straps, each in two halves
 * that meet at a glowing clasp plate over the core. No chains and no padlock: the seal reads as "sealed reward", and on
 * the Aurora Vault the same pieces are frost bindings (styled by `.t-vault`). Pieces burst off in order a1, b1, a2, b2, lock.
 */
const SEAL_PIECES = ['a1', 'b1', 'a2', 'b2', 'lock'] as const;
function sealSvg(tier: ChestTier): string {
  // strap extents follow each silhouette's front face
  const [x0, x1] = tier === 'free' ? [36, 188] : tier === 'vault' ? [30, 194] : tier === 'epic' ? [20, 204] : [18, 206];
  const [y1, y2] = tier === 'vault' ? [104, 150] : [108, 150];
  const half = (cls: string, a: number, b: number, y: number) => {
    const l = Math.min(a, b), w = Math.abs(b - a);
    return `<g class="sl ${cls}"><rect x="${l}" y="${y - 7}" width="${w}" height="14" rx="2" class="bo"/><rect x="${l + 1.5}" y="${y - 5}" width="${w - 3}" height="10" rx="1.5" class="bf"/>` +
      `<rect x="${l + 1.5}" y="${y - 5}" width="${w - 3}" height="3" class="bh"/><circle cx="${a < b ? l + 6 : l + w - 6}" cy="${y}" r="2.4" class="br"/><circle cx="${a < b ? l + w - 8 : l + 8}" cy="${y}" r="2.4" class="br"/></g>`;
  };
  return `<svg viewBox="0 0 224 180" focusable="false">${half('a1', x0, 96, y1)}${half('b1', x1, 128, y1)}${half('a2', x1, 128, y2)}${half('b2', x0, 96, y2)}` +
    '<g class="sl lock"><path d="M112 98 L138 113 V143 L112 158 L86 143 V113 Z" class="lb"/><path d="M112 104 L132 116 V140 L112 152 L92 140 V116 Z" class="lr"/>' +
    '<path d="M112 114 L121 128 L112 142 L103 128 Z" class="lg"/><path d="M92 128 H103 M121 128 H132" class="lt"/></g></svg>';
}

/** Heartbeat schedule for a charge of `k` ms: the gaps shrink so the pulse speeds up (legendary: the heart stops mid-way). */
function beatTimes(k: number, tier: number): number[] {
  const out: number[] = [];
  let t = k * 0.07, gap = Math.max(130, k * 0.21);
  while (t < k - 90) {
    const f = t / k;
    if (!(tier >= 3 && f > 0.5 && f < 0.64) && !(tier >= 4 && f > 0.8 && f < 0.88)) out.push(t);
    gap = Math.max(105, gap * 0.83); t += gap;
  }
  return out;
}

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

export function createUnbox(out: ChestOutcome, o: { quick: boolean; chain?: number; chest?: ChestTier; onBlast: (c: UnboxCtl) => void }): UnboxCtl {
  const rar: Rarity = RANK[out.rarity] === undefined ? 'common' : out.rarity, tier = RANK[rar], T = TIER[rar];
  const mythic = tier >= 4;
  const chestTier: ChestTier = o.chest ?? (out.chest === 'vault' ? 'vault' : 'victory');
  const reduced = () => store.reduced;
  const flashOn = () => store.save.settings.flash;
  const budget = watchFrameBudget();
  const outer = h('div', { class: `rvl-stage ub r-${rar} t-${chestTier}${mythic ? ' ub-fake' : ''}` });
  /** The camera: everything lives in here, oversized by 16px so a shake or push never shows an edge. */
  const root = h('div', { class: 'ub-cam' });
  outer.append(root);

  // ---- chest + its light layers (all centred on the chest)
  const lay = (cls: string) => h('i', { class: cls, 'aria-hidden': 'true' });
  const bolts = h('i', { class: 'ub-bolts', 'aria-hidden': 'true' });
  bolts.innerHTML = `<svg viewBox="0 0 200 200">${BOLTS.map((d) => `<path d="${d}" class="g"/><path d="${d}" class="c"/>`).join('')}</svg>`;
  const shafts = Array.from({ length: 5 }, (_, i) => h('i', { class: 'ub-shaft', style: `--a:${(i - 2) * 24}deg;--l:${0.78 + (i % 2) * 0.22}` }));
  const pips = h('i', { class: 'ub-pips', 'aria-hidden': 'true' },
    ...Array.from({ length: PIPS }, (_, i) => { const a = (i / PIPS) * Math.PI * 2 - Math.PI / 2; return h('b', { class: 'ub-pip', style: `left:${(50 + 50 * Math.cos(a)).toFixed(2)}%;top:${(50 + 50 * Math.sin(a)).toFixed(2)}%` }); }));
  const fx = h('div', { class: 'ub-fx', 'aria-hidden': 'true' },
    lay('ub-aura n'), lay('ub-aura t'), lay('ub-rays n'), lay('ub-rays t'), lay('ub-vortex'), ...shafts, lay('ub-dust'),
    pips, lay('ub-pulse'), lay('ub-burst'), lay('ub-hold'),
    lay('ub-bloom'), lay('ub-ring a'), lay('ub-ring b'), lay('ub-ring c'), lay('ub-streak'), bolts);
  // the code-drawn chest: one SVG whose lid is torn off on the blast
  const closed = h('div', { class: 'ub-art', html: chestSvg(chestTier) });
  const lid = closed.querySelector<SVGGElement>('.ca-lid');
  const inner = closed.querySelector<SVGPathElement>('.ca-inner');
  const opened = lay('ub-crack');
  const seal = h('i', { class: 'ub-seal', 'aria-hidden': 'true' });
  seal.innerHTML = sealSvg(chestTier) + '<i class="ub-star"></i>';
  const body = h('div', { class: 'ub-body' }, closed, opened, lay('ub-seam n'), lay('ub-seam t'), seal, lay('ub-key n'), lay('ub-key t'), lay('ub-leak n'), lay('ub-leak t'));
  const chestBtn = h('button', { class: 'rvl-chest', type: 'button', 'aria-label': 'Open the chest' }, fx, h('i', { class: 'ub-shadow' }), body);
  const fill = lay('ub-fill');
  const promptTxt = h('b', null, 'Tap to open');
  const prompt = h('div', { class: 'rvl-prompt', 'aria-hidden': 'true' }, h('span', { class: 'ub-pill' }, fill, promptTxt));
  const dim = lay('ub-dim'), vig = lay('ub-vig'), flash = lay('ub-flash'), room = lay('ub-room'), parts = h('div', { class: 'ub-parts', 'aria-hidden': 'true' });
  // mythic only: a full-screen aurora, a prismatic ring that bursts past the screen edges, and the MYTHIC word slam
  const aurora = mythic ? h('div', { class: 'ub-aurora', 'aria-hidden': 'true' }, h('i', { class: 'a1' }), h('i', { class: 'a2' }), h('i', { class: 'a3' })) : null;
  const prism = mythic ? lay('ub-prism') : null;
  const mword = mythic ? h('div', { class: 'ub-mword', 'aria-hidden': 'true' }, h('b', null, 'Mythic')) : null;
  const motes = h('div', { class: 'rvl-motes', 'aria-hidden': 'true' },
    ...Array.from({ length: 10 }, (_, i) => h('i', { style: `left:${(i * 37 + 11) % 96}%;--dur:${(5 + (i * 7) % 5).toFixed(1)}s;--del:${(-((i * 13) % 9)).toFixed(1)}s;--sz:${3 + (i * 5) % 5}px;--dx:${((i % 5) - 2) * 9}px` })));
  const chain = o.chain ?? 0;
  const streakPill = chain >= 1 ? h('div', { class: 'ub-chainpill', 'aria-hidden': 'true' }, h('b', null, `Chest ${chain + 1}`), h('span', null, 'in a row')) : null;
  root.append(h('div', { class: 'rvl-glow' }), room, dim, ...(aurora ? [aurora] : []), motes, vig, chestBtn, prompt, parts, ...(prism ? [prism] : []), flash, ...(mword ? [mword] : []));
  if (streakPill) outer.append(streakPill);
  const em = createEmitter(parts, { max: 40, low: budget.low });
  const q = <E extends Element>(sel: string, from: ParentNode = chestBtn) => Array.from(from.querySelectorAll<E>(sel));
  const sealPiece = (i: number) => seal.querySelector<SVGGElement>(`.sl.${SEAL_PIECES[i]}`)!;

  let timers: number[] = [];
  let waiting: HTMLElement | null = null;
  let opened_ = false, done = false, entering = false, gone = false, skipped = false, held = false;
  let openedAt = 0;
  let lastNudge = 0;
  const later = (fn: () => void, ms: number, keep = false) => { const id = window.setTimeout(() => { if (!gone || keep) fn(); }, ms); timers.push(id); };
  let enterAnims: Animation[] = [];
  const A = (el: Element, frames: Keyframe[], opts: KeyframeAnimationOptions): Animation => { const a = el.animate(frames, { fill: 'both', ...opts }); return a; };
  /** Camera scale right now (the push-in): rect measurements are divided by it so effects land on the right spot. */
  const sc = () => { const w = root.offsetWidth; return w ? root.getBoundingClientRect().width / w : 1; };
  const loc = (r: DOMRect) => { const rr = root.getBoundingClientRect(), s = sc(); return { x: (r.left + r.width / 2 - rr.left) / s, y: (r.top + r.height / 2 - rr.top) / s, w: r.width / s, h: r.height / s, l: (r.left - rr.left) / s, t: (r.top - rr.top) / s }; };
  const centre = () => loc(chestBtn.getBoundingClientRect());
  /** Freeze the whole scene except `keep` for `ms`: the hit-stop that stamps a big moment. */
  const freeze = (ms: number, keep?: Element) => {
    if (ms <= 0 || reduced()) return;
    const held = root.getAnimations({ subtree: true }).filter((a) => { const t = (a.effect as KeyframeEffect | null)?.target; return a.playState === 'running' && !(keep && t && (keep === t || keep.contains(t))); });
    held.forEach((a) => a.pause());
    window.setTimeout(() => held.forEach((a) => { try { a.play(); } catch { /* cancelled */ } }), ms);
  };

  // ------------------------------------------------------------ phase 1: drop + idle
  const start = () => {
    sfx('whoosh');
    if (!reduced()) {
      const fast = chain >= 1;
      const a = chestBtn.animate([
        { transform: 'translateY(-62vh) scale(.92, 1.1)', opacity: 0 },
        { transform: 'translateY(0) scale(1.12, .86)', opacity: 1, offset: 0.5, easing: 'cubic-bezier(.2,.9,.3,1)' },
        { transform: 'translateY(-24px) scale(.97, 1.05)', offset: 0.72, easing: 'cubic-bezier(.5,0,.8,.5)' },
        { transform: 'translateY(0) scale(1.05, .95)', offset: 0.9 },
        { transform: 'none' },
      ], { duration: fast ? 600 : 820, easing: 'cubic-bezier(.5,0,.9,.6)' });
      a.onfinish = () => chestBtn.classList.add('ready');
      later(() => {
        sfx('ubDrop'); buzz(18);
        if (chestTier === 'vault') sfx('ubVault');
        const c = centre();
        A(q('.ub-dust')[0], [{ transform: 'translate(-50%, 0) scale(.3, .12)', opacity: 0.8 }, { transform: 'translate(-50%, 0) scale(1.7, .5)', opacity: 0 }], { duration: 620, easing: 'ease-out' });
        em.emit({ x: c.x, y: c.y + c.h * 0.36, n: 8, kind: 'spark', dist: [30, 90], angle: [-200, 20], g: 10, life: [500, 800], size: [5, 9], colors: ['#9fb6cc', '#6f8aa8'] });
        // the chain seal rattles on landing
        A(seal, [{ transform: 'translateY(0)' }, { transform: 'translateY(-5px)', offset: 0.25 }, { transform: 'translateY(2px)', offset: 0.55 }, { transform: 'none' }], { duration: 420, easing: 'ease-out', fill: 'none' });
        shakeNode(root, 3, 220);
      }, fast ? 300 : 410);
    } else chestBtn.classList.add('ready');
    later(open, AUTO_OPEN_MS);
  };

  /** A tap while the chest charges: a spark and a flinch (the timing never changes, so no reward is ever at stake). */
  const nudge = () => {
    const now = performance.now();
    if (reduced() || now - lastNudge < 160) return;
    lastNudge = now;
    const c = centre();
    sfx('tick'); buzz(7);
    A(chestBtn, [{ transform: 'scale(1)' }, { transform: 'scale(1.03)', offset: 0.35 }, { transform: 'scale(1)' }], { duration: 200, easing: 'ease-out', fill: 'none' });
    em.emit({ x: c.x + rnd(-c.w * 0.25, c.w * 0.25), y: c.y, n: 2, kind: 'spark', dist: [30, 70], angle: [-160, -20], g: 20, life: [350, 600], size: [4, 7], colors: ['#9fe8ff', '#fff'] });
  };

  // ------------------------------------------------------------ phase 2: charge (heartbeat, chains, tell)
  const open = () => {
    if (opened_ || done) return;
    opened_ = true;
    openedAt = performance.now();
    chestBtn.classList.add('go');
    const charge = o.quick ? Math.round(T.charge * 0.55) : T.charge;
    sfx('latch'); sfx('ubCharge', { n: charge, rarity: rar, step: 0 });
    later(() => sfx('ubCharge', { n: charge, rarity: rar, step: 1 }), charge * 0.4 - 40);
    outer.classList.add('charging');
    promptTxt.textContent = 'Opening';
    const k = charge;
    const beats = beatTimes(k, tier);
    // heartbeat: sound, haptics and pulse ring ride the same schedule (they speed up together)
    const pulse = q('.ub-pulse')[0], pipEls = q('.ub-pip');
    const breakAt = [0.3, 0.45, 0.6, 0.74, 0.9].map((f) => Math.round((beats.length - 1) * f));
    for (let i = 1; i < breakAt.length; i++) breakAt[i] = Math.max(breakAt[i], breakAt[i - 1] + 1);
    const nb = beats.length;
    beats.forEach((t, i) => later(() => {
      const f = t / k;
      sfx('ubBeat', { n: Math.round(f * 100), rarity: rar });
      buzz(5 + Math.round(f * 26));
      const lit = Math.round(((i + 1) / nb) * PIPS), from = Math.round((i / nb) * PIPS);
      pipEls.slice(from, lit).forEach((p) => p.classList.add('on'));
      if (reduced()) return;
      A(pulse, [{ opacity: 0.55 + 0.3 * f, transform: 'translate(-50%,-50%) scale(.7)' }, { opacity: 0, transform: `translate(-50%,-50%) scale(${1.25 + 0.2 * f})` }], { duration: 380, easing: 'ease-out', fill: 'none' });
      A(chestBtn, [{ transform: 'scale(1)' }, { transform: `scale(${1 + 0.014 + 0.026 * f})`, offset: 0.28 }, { transform: 'scale(1)' }], { duration: 260, easing: 'ease-out', fill: 'none' });
      const si = breakAt.indexOf(i);
      if (si >= 0) snap(si, f);
    }, t));
    if (reduced()) { outer.classList.add('tell'); pipEls.forEach((p) => p.classList.add('on')); later(blast, 260); return; }
    const still: [number, number] | undefined = tier >= 3 ? [0.5, 0.64] : undefined;
    A(body, shakeFrames(k, tier, still), { duration: k, easing: 'linear' });
    A(fill, [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: k, easing: 'cubic-bezier(.4,0,.9,.7)' });
    A(dim, [{ opacity: 0 }, { opacity: 0.7 }], { duration: k });
    // camera push-in creeps closer as the pressure builds
    A(root, [{ transform: 'scale(1)' }, { transform: `scale(${(1.03 + 0.016 * tier).toFixed(3)})` }], { duration: k, easing: 'ease-in' });
    const neutral = q('.n', fx).concat(q('.n', body));
    const lvl = (e: Element) => (e.classList.contains('ub-aura') ? [0.3, 0.75] : e.classList.contains('ub-rays') ? [0, 0.4] : [0.25, 1]);
    neutral.forEach((e) => { const [lo, hi] = lvl(e); A(e, [{ opacity: lo }, { opacity: hi }], { duration: k * 0.62, easing: 'ease-in' }); });
    const tellAt = k * 0.64;
    later(() => {
      outer.classList.add('tell');
      q('.t', root).forEach((e) => A(e, [{ opacity: 0 }, { opacity: e.classList.contains('ub-rays') ? T5([0, 0.35, 0.5, 0.9, 0.95], tier) : 1 }], { duration: 320, easing: 'ease-out' }));
      neutral.forEach((e) => A(e, [{ opacity: lvl(e)[1] }, { opacity: 0 }], { duration: 320 }));
      // the room takes on the item's colour: light pools from the floor and leaks out of the seams
      A(room, [{ opacity: 0 }, { opacity: T5([0.25, 0.45, 0.65, 0.9, 0.95], tier) }], { duration: k - tellAt, easing: 'ease-in' });
      if (tier >= 1) shafts.forEach((s, i) => A(s, [{ opacity: 0, transform: `rotate(var(--a)) scaleY(0)` }, { opacity: 0.55, transform: `rotate(var(--a)) scaleY(var(--l))` }], { duration: 420 + i * 40, easing: 'ease-out' }));
      if (tier === 2) A(q('.ub-vortex')[0], [{ opacity: 0, transform: 'translate(-50%,-50%) rotate(0) scale(1.3)' }, { opacity: 0.45, transform: 'translate(-50%,-50%) rotate(-240deg) scale(.9)' }], { duration: k - tellAt });
      if (tier >= 3) A(q('.ub-rays.t')[0], [{ opacity: 0, transform: 'rotate(0) scale(.7)' }, { opacity: 0.9, transform: 'rotate(30deg) scale(1.2)' }], { duration: k - tellAt });
      shakeNode(root, 1.5 + tier, 200);
    }, tellAt);
    if (mythic) later(() => tear(k), k * 0.84);
    if (tier >= 3) {
      later(() => { sfx('ubCreak'); buzz([20, 40, 20]); A(dim, [{ opacity: 0.5 }, { opacity: 0.9 }, { opacity: 0.5 }], { duration: k * 0.14 }); }, k * 0.5);
      // the heart stops, then one huge beat as it restarts
      later(() => { sfx('ubBeat', { n: 100, rarity: rar }); buzz([40, 30, 40]); A(pulse, [{ opacity: 1, transform: 'translate(-50%,-50%) scale(.6)' }, { opacity: 0, transform: 'translate(-50%,-50%) scale(1.9)' }], { duration: 520, easing: 'ease-out', fill: 'none' }); }, k * 0.64);
    }
    later(() => hold(), k);
  };

  /** Mythic only: the legendary light cracks. Crimson + cyan break through the seams, the aurora floods in. */
  const tear = (k: number) => {
    if (done || !mythic) return;
    outer.classList.remove('ub-fake');
    outer.classList.add('ub-tear');
    sfx('ubMythic', { step: 0 }); buzz([60, 40, 90, 40, 120]);
    if (reduced()) return;
    const c = centre();
    A(opened, [{ opacity: 0, transform: 'translate(-50%,-50%) scale(.6)' }, { opacity: 1, transform: 'translate(-50%,-50%) scale(1)', offset: 0.2 }, { opacity: 0.9, transform: 'translate(-50%,-50%) scale(1.05)' }], { duration: k * 0.16 + 260, easing: 'ease-out' });
    if (aurora) A(aurora, [{ opacity: 0 }, { opacity: 0.85 }], { duration: k * 0.16, easing: 'ease-in' });
    if (flashOn()) A(flash, [{ opacity: 0 }, { opacity: 0.7, offset: 0.1 }, { opacity: 0 }], { duration: 420, easing: 'ease-out' });
    A(root, [{ transform: 'scale(1.06)' }, { transform: 'scale(1.11)' }], { duration: k * 0.16, easing: 'ease-in' });
    shakeNode(root, 9, 360);
    em.emit({ x: c.x, y: c.y - c.h * 0.1, n: 12, kind: 'shard', dist: [80, 220], colors: COL.mythic, size: [6, 12], g: 80, spin: 520, life: [700, 1200] });
  };

  /** A chain half or the padlock gives way: it whips off along its own direction while link chips scatter. */
  const snap = (i: number, f: number) => {
    const g = sealPiece(i);
    if (!g || g.dataset.gone) return;
    g.dataset.gone = '1';
    if (!done) { sfx('ubSnap', { n: i, rarity: rar }); buzz(i === 4 ? [28, 20, 40] : 14); }
    const V: Record<string, [number, number]> = { a1: [-1, -0.45], b1: [1, -0.45], a2: [1, 0.4], b2: [-1, 0.4], lock: [0.2, 1] };
    const [vx, vy] = V[SEAL_PIECES[i]];
    const lock = i === 4;
    A(g, [
      { transform: 'translate(0,0) rotate(0deg)', opacity: 1 },
      { transform: `translate(${vx * -6}px, ${vy * -6}px) rotate(${-vx * 3}deg)`, opacity: 1, offset: 0.14 },
      { transform: `translate(${vx * 170}px, ${vy * 90 + 190}px) rotate(${vx * (lock ? 40 : 70)}deg)`, opacity: 0 },
    ], { duration: lock ? 700 : 520, easing: 'cubic-bezier(.35,0,.9,.55)' });
    if (done) return;
    const c = loc(g.getBoundingClientRect());
    em.emit({ x: c.x, y: c.y, n: lock ? 6 : 3, kind: 'shard', dist: [40, 110], angle: [-170, -10], g: 120, size: [5, 9], life: [500, 800], colors: STEEL, spin: 520 });
    // a flinch through the whole chest
    A(chestBtn, [{ transform: 'translateY(0)' }, { transform: `translateY(${-3 - f * 5}px) scale(${1.02 + 0.02 * f})`, offset: 0.3 }, { transform: 'none' }], { duration: 240, easing: 'ease-out', fill: 'none' });
  };

  /** The breath before the blast: all motion stops for a hit-stop, then the lid goes. */
  const hold = () => {
    if (done || held) return;
    held = true;
    const t = T.freeze;
    if (t <= 0) { blast(); return; }
    outer.classList.add('held');
    if (mword && !reduced()) {
      A(mword, [{ opacity: 0, transform: 'translate(-50%,-50%) scale(2.6)', letterSpacing: '.6em' }, { opacity: 1, transform: 'translate(-50%,-50%) scale(.96)', offset: 0.4 }, { opacity: 1, transform: 'translate(-50%,-50%) scale(1)', offset: 0.7 }, { opacity: 0, transform: 'translate(-50%,-50%) scale(1.25)' }],
        { duration: t + 760, easing: 'cubic-bezier(.2,.8,.3,1)' });
    }
    A(q('.ub-hold')[0], [{ opacity: 0, transform: 'translate(-50%,-50%) scale(.5)' }, { opacity: 1, transform: 'translate(-50%,-50%) scale(.9)' }], { duration: Math.max(60, t * 0.6), easing: 'ease-out' });
    sfx('ubBeat', { n: 100, rarity: rar });
    freeze(t, mword ?? undefined);
    later(blast, t);
  };

  // ------------------------------------------------------------ phase 3: blast
  const blast = () => {
    if (done) return;
    done = true;
    outer.classList.remove('held');
    outer.classList.add('blasted');
    chestBtn.classList.add('opened');
    const low = budget.low();
    outer.classList.toggle('ub-low', low);
    sfx('ubBurst', { rarity: rar });
    if (tier >= 3) later(() => sfx('ubBurst', { rarity: rar, step: 1 }), 220);
    if (mythic) later(() => sfx('ubMythic', { step: 1 }), 380);
    buzz(mythic ? [40, 30, 80, 30, 120, 30, 160] : tier === 3 ? [30, 30, 60, 30, 90] : tier === 2 ? [25, 25, 50] : tier === 1 ? [20, 20, 30] : 20);
    const colors = COL[rar];
    if (reduced()) { o.onBlast(ctl); return; }
    body.getAnimations().forEach((a) => a.cancel());
    // any chain still on the chest flies off with the lid
    SEAL_PIECES.forEach((_, i) => snap(i, 1));
    const c = centre();
    // the lid is torn off: up, back and away; the chest's inside lights up in the item's colour
    if (lid) A(lid, [{ transform: 'none', opacity: 1 }, { transform: `translate(${tier >= 3 ? -6 : -3}%, -70%) rotate(-14deg)`, opacity: 1, offset: 0.3 }, { transform: `translate(-18%, ${tier >= 2 ? -240 : -150}%) rotate(-38deg) scale(.86)`, opacity: 0 }],
      { duration: 640 + tier * 90, easing: 'cubic-bezier(.2,.7,.4,1)' });
    if (inner) A(inner, [{ opacity: 0 }, { opacity: 1, offset: 0.25 }, { opacity: 0.85 }], { duration: 900, easing: 'ease-out' });
    if (mythic && !budget.low()) {
      // a prismatic ring that bursts past the screen edges, then the aurora holds behind the reveal
      if (prism) A(prism, [{ opacity: 0, transform: 'translate(-50%,-50%) scale(.1) rotate(0deg)' }, { opacity: 1, transform: 'translate(-50%,-50%) scale(1.1) rotate(40deg)', offset: 0.35 }, { opacity: 0, transform: 'translate(-50%,-50%) scale(2.6) rotate(90deg)' }], { duration: 1300, easing: 'cubic-bezier(.15,.7,.3,1)' });
      if (aurora) A(aurora, [{ opacity: 0.85 }, { opacity: 1, offset: 0.2 }, { opacity: 0.75 }], { duration: 1800, easing: 'ease-out' });
    }
    const topY = c.y - c.h * 0.12;
    // light bloom + flash (flash respects the Screen flash setting)
    A(q('.ub-bloom')[0], [{ opacity: 0, transform: 'translate(-50%,-50%) scale(.2)' }, { opacity: 1, transform: 'translate(-50%,-50%) scale(1.3)', offset: 0.3 }, { opacity: 0, transform: `translate(-50%,-50%) scale(${2 + tier * 0.7})` }], { duration: 650 + tier * 220, easing: 'ease-out' });
    A(q('.ub-hold')[0], [{ opacity: 1, transform: 'translate(-50%,-50%) scale(.9)' }, { opacity: 0, transform: 'translate(-50%,-50%) scale(1.6)' }], { duration: 260, easing: 'ease-out' });
    if (flashOn()) {
      const f = T.flash;
      A(flash, tier >= 3
        ? [{ opacity: 0 }, { opacity: 1, offset: 0.08 }, { opacity: 0.95, offset: 0.3 }, { opacity: 0 }]
        : [{ opacity: 0 }, { opacity: f, offset: 0.15 }, { opacity: 0 }], { duration: tier >= 3 ? 800 + (mythic ? 300 : 0) : 420 + tier * 120, easing: 'ease-out' });
      // screen-space radial burst + lens streaks (rare and up)
      if (tier >= 1) {
        A(q('.ub-burst')[0], [{ opacity: 0.95, transform: 'translate(-50%,-50%) scale(.25) rotate(0deg)' }, { opacity: 0, transform: `translate(-50%,-50%) scale(${1.7 + tier * 0.4}) rotate(${8 + tier * 6}deg)` }], { duration: 560 + tier * 140, easing: 'cubic-bezier(.1,.7,.3,1)' });
        A(q('.ub-streak')[0], [{ opacity: 0, transform: 'translate(-50%,-50%) scaleX(.1)' }, { opacity: 1, transform: 'translate(-50%,-50%) scaleX(1)', offset: 0.22 }, { opacity: 0, transform: `translate(-50%,-50%) scaleX(${1.25 + tier * 0.15})` }], { duration: 520 + tier * 150, easing: 'cubic-bezier(.2,.7,.3,1)' });
      }
    }
    A(vig, [{ opacity: 0 }, { opacity: tier >= 2 ? 0.95 : 0.4 + tier * 0.15, offset: 0.2 }, { opacity: 0 }], { duration: 700 + tier * 350 });
    A(room, [{ opacity: T5([0.25, 0.45, 0.65, 0.9, 0.95], tier) }, { opacity: Math.min(1, 0.6 + tier * 0.1), offset: 0.2 }, { opacity: 0 }], { duration: 900 + tier * 300 });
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
    if (tier >= 3) {
      A(q('.ub-rays.t')[0], [{ opacity: 0.9, transform: 'rotate(30deg) scale(1.2)' }, { opacity: 1, transform: 'rotate(70deg) scale(2)', offset: 0.35 }, { opacity: 0.45, transform: 'rotate(160deg) scale(2.2)' }], { duration: 2400, easing: 'linear' });
    }
    // camera: releases the push-in (common/epic), a light punch (rare), a slow push + big shake (legendary)
    if (tier === 1) A(root, [{ transform: 'scale(1.045)' }], { duration: 650, easing: 'ease-out' });
    else if (tier >= 3) A(root, [{ transform: `scale(${mythic ? 1.09 : 1.07})` }], { duration: 1500, easing: 'cubic-bezier(.2,.6,.3,1)' });
    else A(root, [{ transform: 'scale(1)' }], { duration: 320, easing: 'ease-out' });
    shakeNode(root, T.shake, 340 + tier * 110);
    // particles: gold debris from the lid, then the tier's own burst
    const mk = (n: number, kind: 'spark' | 'shard' | 'star' | 'ember', dist: [number, number], extra: Partial<Parameters<typeof em.emit>[0]> = {}) => em.emit({ x: c.x, y: topY, n, kind, dist, colors, life: [650, 1100], ...extra });
    mk(3 + tier * 2, 'shard', [70, 190 + tier * 40], { colors: GOLD, size: [6, 11], g: 190, spin: 560, angle: [-150, -30], life: [800, 1300] });
    if (tier === 0) mk(6, 'spark', [50, 110], { size: [4, 8] });
    if (tier === 1) { mk(10, 'spark', [80, 190], { size: [4, 9] }); mk(3, 'star', [70, 150], { size: [10, 14] }); }
    if (tier === 2) {
      mk(12, 'shard', [110, 270], { size: [7, 13], g: 130, spin: 480, life: [900, 1500] }); mk(6, 'spark', [70, 180]);
      em.emit({ x: c.x, y: topY, n: 4, kind: 'coin', dist: [90, 200], angle: [-125, -55], g: 330, size: [13, 18], colors: ['#ffb07a'], spin: 600, life: [1000, 1500] });
    }
    if (tier >= 3) {
      mk(10, 'spark', [120, 300], { size: [5, 11], g: 60, life: [900, 1500] });
      mk(8, 'shard', [120, 320], { size: [8, 14], g: 120, spin: 520, life: [1000, 1700] });
      mk(5, 'star', [90, 200], { size: [12, 18], life: [1100, 1700] });
      const W = root.clientWidth;
      for (let i = 0; i < 12; i++) later(() => {
        // legendary: ember coin rain; mythic: a rain of crimson + cyan crystal shards
        if (mythic) em.emit({ x: rnd(10, W - 10), y: -24, n: 1, kind: i % 2 ? 'shard' : 'star', dist: [60, 100], angle: [78, 102], g: root.clientHeight * 0.8, life: [1300, 1900], size: i % 2 ? [8, 14] : [10, 16], colors: [COL.mythic[i % 2], '#ffffff'], spin: 700 });
        else em.emit({ x: rnd(10, W - 10), y: -24, n: 1, kind: i % 3 ? 'coin' : 'ember', dist: [60, 100], angle: [78, 102], g: root.clientHeight * 0.8, life: [1300, 1900], size: i % 3 ? [14, 20] : [5, 9], colors: i % 3 ? ['#ffb07a'] : ['#ff8a4c', '#ffd2b4'], spin: 700 });
      }, 300 + i * 150);
    }
    // the impact frame holds for a beat before the item comes out
    later(() => o.onBlast(ctl), T.hit);
    if (tier >= 2) later(() => sfx('ubStamp', { rarity: rar }), 120);
  };

  // ------------------------------------------------------------ phase 4: the item arcs out, hangs in the light, lands on the card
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
    const hold_ = o.quick ? 0 : T.hold;
    const artEl = (p.art.querySelector('.item-art, .rsl-hero') ?? p.art).getBoundingClientRect();
    const a0 = loc(artEl), c = centre();
    const tx = a0.x, ty = a0.y, W = root.clientWidth;
    // hero point: above the chest, big, clear of the ribbon
    const heroPx = Math.min(W * 0.9, p.skin ? p.artSize * 1.15 : p.artSize * T.hero, 360);
    const hs = Math.max(1, heroPx / p.artSize);
    const hx = W / 2, hy = Math.max(90 + heroPx / 2, Math.min(c.y - c.h * 0.3, root.clientHeight * 0.44));
    const hdx = hx - tx, hdy = hy - ty;
    const dx = c.x - tx, dy = c.y - c.h * 0.1 - ty;
    const D0 = 120; // chest recedes while the item lifts
    const outMs = rise * 0.46, settle = rise * 0.54;
    const tHold = D0 + outMs, tLand = tHold + hold_ + settle, tArr = tLand;
    // chest steps back and dims
    A(chestBtn, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(6%) scale(.78)' }], { duration: 420, delay: 30, easing: 'ease-in' });
    A(prompt, [{ opacity: 1 }, { opacity: 0 }], { duration: 160 });
    A(room, [{ opacity: 0.3 + tier * 0.1 }, { opacity: 0 }], { duration: tLand + 400, easing: 'ease-out' });
    // the item is lit by its own light: the charge-time darkness lifts while it hovers
    A(dim, [{ opacity: 0.7 }, { opacity: 0.28 + (3 - tier) * 0.06, offset: 0.3 }, { opacity: 0.2 + (3 - tier) * 0.05 }], { duration: tHold + hold_ + 400, easing: 'ease-out' });
    // the clone: out of the chest on an arc, a hover in the light, then a settle onto the card spot
    // the item leaves the chest as a face-down card (Frostforge sigil, edged in the tier colour) and flips mid-flight
    const face = h('div', { class: 'ub-face f' }, itemArt(out.itemId, p.artSize, { diagonal: !p.skin && out.itemKind === 'weapon' }));
    const back = h('div', { class: 'ub-face b', 'aria-hidden': 'true' }, h('i', { class: 'ub-sig' }));
    const flip = h('div', { class: 'ub-flip' }, face, back);
    const clone = h('div', { class: 'ub-clone', style: `left:${tx - p.artSize / 2}px;top:${ty - p.artSize / 2}px;width:${p.artSize}px;height:${p.artSize}px` }, flip);
    root.append(clone);
    const beam = h('i', { class: 'ub-beam', style: `left:${c.x}px;top:${c.y}px;height:${Math.max(40, c.y - hy + 40)}px` });
    root.insertBefore(beam, chestBtn.nextSibling);
    A(beam, [{ opacity: 0, transform: 'translate(-50%,-100%) scaleY(.1)' }, { opacity: 0.9, transform: 'translate(-50%,-100%) scaleY(1)', offset: 0.35 }, { opacity: 0, transform: 'translate(-50%,-100%) scaleY(1)' }], { duration: tHold + hold_ * 0.6 + 200, delay: 40, easing: 'ease-out' });
    // halo behind the hovering item
    if (tier >= 1) {
      const hp = heroPx * 1.8, hd = tHold + hold_ + 260 - D0;
      const halo = h('i', { class: 'ub-halo', style: `left:${hx}px;top:${hy}px;width:${hp}px;height:${hp}px` });
      root.insertBefore(halo, clone);
      A(halo, [{ opacity: 0, transform: 'translate(-50%,-50%) scale(.3)' }, { opacity: 1, transform: 'translate(-50%,-50%) scale(1)', offset: outMs / hd }, { opacity: 0.9, transform: 'translate(-50%,-50%) scale(1.08)', offset: (outMs + hold_) / hd }, { opacity: 0, transform: 'translate(-50%,-50%) scale(1.5)' }], { duration: hd, delay: D0, easing: 'ease-out' });
    }
    const dur = outMs + hold_ + settle + 130;
    const o1 = outMs / dur, o2 = (outMs + hold_) / dur, o3 = (outMs + hold_ + settle) / dur, o4 = (outMs + hold_ + settle + 40) / dur;
    E(clone, [
      { opacity: 0, transform: `translate(${dx}px, ${dy}px) scale(.22) rotate(-14deg)` },
      { opacity: 1, transform: `translate(${hdx}px, ${hdy}px) scale(${hs.toFixed(3)}) rotate(5deg)`, offset: o1, easing: 'ease-in-out' },
      ...(hold_ > 0 ? [
        { opacity: 1, transform: `translate(${hdx}px, ${hdy - 7}px) scale(${(hs * 1.1).toFixed(3)}) rotate(-2deg)`, offset: o1 + (o2 - o1) * 0.2, easing: 'ease-out' },
        { opacity: 1, transform: `translate(${hdx}px, ${hdy - 3}px) scale(${(hs * 1.03).toFixed(3)}) rotate(-1deg)`, offset: o1 + (o2 - o1) * 0.6, easing: 'ease-in-out' },
        { opacity: 1, transform: `translate(${hdx}px, ${hdy}px) scale(${hs.toFixed(3)}) rotate(0deg)`, offset: o2, easing: 'cubic-bezier(.5,0,.2,1)' },
      ] : []),
      { opacity: 1, transform: 'translate(0,0) scale(1.06) rotate(0deg)', offset: o3 - (o3 - o2) * 0.12 },
      { opacity: 1, transform: 'translate(0,0) scale(1) rotate(0deg)', offset: o3 },
      { opacity: 1, transform: 'translate(0,0) scale(1)', offset: o4 },
      { opacity: 0, transform: 'translate(0,0) scale(1)' },
    ], { duration: dur, delay: D0 - 40, easing: 'cubic-bezier(.12,.8,.3,1)' });
    clone.style.setProperty('--ubd', `${tArr}`);
    sfx('ubHero', { rarity: rar });
    // the flip: face-down through the lift, turns as it reaches the light (later and slower for the higher tiers)
    const flipAt = outMs * (0.55 + tier * 0.06) + hold_ * 0.25, flipMs = 260 + tier * 60;
    const fd = flipAt + flipMs;
    E(flip, [{ transform: 'rotateY(180deg)' }, { transform: 'rotateY(180deg)', offset: flipAt / fd }, { transform: 'rotateY(-12deg) scale(1.08)', offset: (flipAt + flipMs * 0.75) / fd }, { transform: 'rotateY(0deg)' }],
      { duration: fd, delay: D0 - 40, easing: 'cubic-bezier(.5,0,.3,1)' });
    later(() => {
      sfx(tier >= 2 ? 'rarityBurst' : tier === 1 ? 'reveal' : 'pick', { rarity: rar }); buzz(tier >= 3 ? [24, 20, 36] : 12);
      if (tier >= 1) em.emit({ x: hx, y: hy, n: 4 + tier * 3, kind: tier >= 3 ? 'star' : 'spark', dist: [50, 120 + tier * 30], colors: COL[rar], size: [6, 12], life: [600, 1000] });
    }, D0 - 40 + flipAt + flipMs * 0.5);
    // sparkle trail along the lift (positions follow the straight path from chest to hero point)
    const nTrail = 4 + tier * 2;
    if (tier >= 1) for (let i = 0; i < nTrail; i++) later(() => {
      const f = (i + 1) / nTrail, y0 = c.y - c.h * 0.1;
      em.emit({ x: c.x + (hx - c.x) * f + rnd(-14, 14), y: y0 + (hy - y0) * f + rnd(-6, 14), n: tier >= 2 ? 2 : 1, kind: 'spark', dist: [10, 40], angle: [60, 120], g: 28, colors: COL[rar], size: [4, 8], life: [450, 750] });
    }, D0 + (outMs * i) / nTrail);
    // freeze-frame stamp when the item reaches the hover point (epic, legendary): the scene stops, the item keeps its hit
    if (hold_ > 0 && T.freeze > 0 && tier >= 2) later(() => {
      sfx('ubStamp', { rarity: rar }); buzz(tier >= 3 ? [50, 20, 70] : 40);
      freeze(T.freeze, clone);
      A(clone.firstElementChild ?? clone, [{ transform: 'scale(1)' }, { transform: 'scale(1.1)', offset: 0.3 }, { transform: 'scale(1)' }], { duration: T.freeze + 160, easing: 'ease-out', fill: 'none' });
      em.emit({ x: hx, y: hy, n: 6 + tier * 3, kind: 'star', dist: [70, 170], colors: COL[rar], size: [10, 16], life: [800, 1300] });
    }, tHold);
    // hidden-until-ready parts: backwards fill keeps them invisible until their delay elapses
    const hide = (el: Element, delay: number, dur: number, from: Keyframe, to: Keyframe = { opacity: 1, transform: 'none' }) =>
      E(el, [from, to], { duration: dur, delay, easing: 'cubic-bezier(.2,.9,.3,1.15)', fill: 'backwards' });
    const artDelay = tHold + hold_ + settle * 0.3;
    hide(p.art, artDelay, 360, { opacity: 0, transform: 'scale(.9)' });
    const item = p.art.querySelector('.item-art, .rsl-hero');
    if (item) E(item, [{ opacity: 0 }, { opacity: 1 }], { duration: 90, delay: tArr - 40, fill: 'backwards' });
    const ped = q('.ub-ped, .ub-col', p.art), rune = q('.ub-rune', p.art);
    ped.forEach((e) => E(e, [{ opacity: 0, transform: 'translateX(-50%) scale(.3, .1)' }, { opacity: 1, transform: 'translateX(-50%) scale(1)' }], { duration: 520, delay: tHold + hold_ + settle * 0.25, fill: 'backwards', easing: 'ease-out' }));
    rune.forEach((e) => E(e, [{ opacity: 0, transform: 'translate(-50%,-50%) scale(.4) rotate(-120deg)' }, { opacity: 1, transform: 'translate(-50%,-50%) scale(1) rotate(0)' }], { duration: 700, delay: tHold + hold_ + settle * 0.25, fill: 'backwards', easing: 'cubic-bezier(.2,.9,.3,1)' }));
    // name plate stamp
    const tStamp = tArr + T.stamp;
    E(p.name, [{ opacity: 0, transform: `scale(${1.9 + tier * 0.25})` }, { opacity: 1, transform: 'scale(.95)', offset: 0.6 }, { opacity: 1, transform: 'none' }], { duration: 300 + tier * 40, delay: tStamp, fill: 'backwards', easing: 'cubic-bezier(.3,.8,.3,1)' });
    // banner, then the NEW / Duplicate stamp slaps on beside it
    const tBan = tStamp + T.banner;
    E(p.tags, [{ opacity: 0, transform: `translateY(-10px) scale(${1.5 + tier * 0.2})` }, { opacity: 1, transform: 'scale(.96)', offset: 0.6 }, { opacity: 1, transform: 'none' }], { duration: 320 + tier * 50, delay: tBan, fill: 'backwards', easing: 'cubic-bezier(.3,.8,.3,1)' });
    const stampEl = p.tags.querySelector<HTMLElement>('.rs-new, .rs-dup, .rsl-side');
    const tNew = tBan + (tier >= 3 ? 170 + tier * 25 : 90 + tier * 30);
    if (stampEl) E(stampEl, [{ opacity: 0, transform: 'scale(3) rotate(-16deg)' }, { opacity: 1, transform: 'scale(.9) rotate(3deg)', offset: 0.55 }, { opacity: 1, transform: 'none' }], { duration: 340, delay: tNew, fill: 'backwards', easing: 'cubic-bezier(.25,.9,.3,1)' });
    const tChip = tNew + 60 + T.chip;
    [p.chip, ...p.extra].forEach((e, i) => hide(e, tChip + i * 90, 340, { opacity: 0, transform: 'translateY(14px)' }));
    const tActs = tChip + T.acts;
    [p.actions, p.more].forEach((e, i) => hide(e, tActs + i * 80, 380, { opacity: 0, transform: 'translateY(16px)' }));
    const tEnd = tActs + 500;
    // sound + haptics + particles in step with the visuals
    later(() => {
      sfx('glint'); buzz(15);
      if (tier >= 1) {
        em.emit({ x: tx, y: ty + p.artSize * 0.3, n: 3 + tier * 3, kind: 'spark', dist: [50, 120 + tier * 30], angle: [-175, -5], g: 24, colors: COL[rar], size: [4, 9], life: [500, 900] });
        // a landing ring on the card
        const ring = h('i', { class: 'ub-land', style: `left:${tx}px;top:${ty}px;width:${p.artSize * 1.1}px;height:${p.artSize * 1.1}px`, 'aria-hidden': 'true' });
        root.append(ring);
        const ra = A(ring, [{ opacity: 0.85, transform: 'translate(-50%,-50%) scale(.5)' }, { opacity: 0, transform: `translate(-50%,-50%) scale(${1.5 + tier * 0.25})` }], { duration: 520 + tier * 80, easing: 'ease-out' });
        ra.onfinish = () => ring.remove();
      }
      if (tier >= 2) A(p.art, [{ transform: 'scale(1)' }, { transform: 'scale(1.025)', offset: 0.3 }, { transform: 'scale(1)' }], { duration: 380, easing: 'ease-out', fill: 'none' });
    }, tArr - 40);
    later(() => {
      p.onChip?.();
      // a duplicate converts: tokens fly from the item into the chip's counter
      const coin = p.chip.querySelector('.coin');
      if (p.dup && coin && (p.tokens ?? 0) > 0) void flyTo(p.art, coin, 'coin', { count: Math.min(6, Math.max(2, p.tokens ?? 2)), duration: 640 });
    }, tChip);
    later(() => { sfx('ubStamp', { rarity: rar }); buzz(tier >= 2 ? 35 : 20); shakeNode(root, 2 + tier * 2, 200); const nr = loc(p.name.getBoundingClientRect()); em.emit({ x: nr.x, y: nr.y, n: 4 + tier * 3, kind: 'spark', dist: [60, 140 + tier * 40], angle: [-180, 0], g: 30, colors: COL[rar], size: [4, 8] }); }, tStamp + 60);
    if (tier >= 1) later(() => { sfx('ubStamp', { rarity: rar }); const br = loc(p.tags.getBoundingClientRect()); em.emit({ x: br.x, y: br.y, n: 4 + tier * 3, kind: tier >= 2 ? 'shard' : 'spark', dist: [50, 130], g: 40, colors: COL[rar], size: [5, 10] }); buzz(tier >= 2 ? 40 : 20); }, tBan + 80);
    if (stampEl) later(() => {
      sfx('ubNew', { step: p.dup ? 1 : 0 }); buzz(p.dup ? 12 : [14, 20, 24]);
      if (!p.dup) { const sr = loc(stampEl.getBoundingClientRect()); em.emit({ x: sr.x, y: sr.y, n: 5, kind: 'star', dist: [30, 80], colors: ['#ffffff', '#9fe8ff'], size: [8, 13], life: [500, 800] }); }
    }, tNew + 120);
    if (tier >= 3) {
      later(() => { sfx('glint'); em.emit({ x: tx, y: ty, n: 8, kind: 'star', dist: [90, 180], colors: COL[rar], size: [10, 16], life: [900, 1400] }); }, tActs);
      later(() => { const ab = loc(p.actions.getBoundingClientRect()); em.emit({ x: ab.x, y: ab.t, n: 8, kind: 'spark', dist: [40, 110], angle: [-170, -10], g: 20, colors: COL[rar], size: [4, 8] }); p.actions.classList.add('ub-flourish'); }, tActs + 380);
    }
    if (tier >= 2) later(() => { sfx('coinTick', { n: 3 }); }, tArr + 30);
    later(() => { entering = false; waiting?.classList.remove('ub-wait'); tilt(p.art); }, tActs + (tier >= 3 ? 260 : 160), true);
    later(() => { gone = true; outer.remove(); }, tEnd + (tier >= 3 ? 1800 : 700), true);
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

  /**
   * Tap anywhere: fast-forward the current stage. Before the tap it opens; during the charge it cuts straight to the
   * breath before the blast (a Mythic still tears and slams its word, so the big moment is never lost); while the item
   * lands it finishes the entrance. The outcome is already committed, so nothing is ever at stake.
   */
  const advance = () => {
    if (!opened_) { open(); return; }
    if (!done) {
      if (performance.now() - openedAt < 320 || held) { nudge(); return; }
      timers.forEach(clearTimeout); timers = [];
      [body, fill, dim, root].forEach((e) => e.getAnimations().forEach((a) => a.cancel()));
      outer.classList.add('tell');
      q('.ub-pip').forEach((p) => p.classList.add('on'));
      SEAL_PIECES.forEach((_, i) => snap(i, 1));
      if (mythic && outer.classList.contains('ub-fake')) { outer.classList.remove('ub-fake'); outer.classList.add('ub-tear'); sfx('ubMythic', { step: 0 }); if (aurora && !reduced()) A(aurora, [{ opacity: 0 }, { opacity: 0.85 }], { duration: 260 }); }
      hold();
      return;
    }
    if (entering) fast();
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
    if (tiltArt) tilt(tiltArt);
    A(root, [{ opacity: 1 }, { opacity: 0 }], { duration: 220 }).onfinish = () => outer.remove();
  };
  const skip = () => {
    if (done && !entering) return;
    gone = true; done = true; skipped = true;
    timers.forEach(clearTimeout); timers = [];
    o.onBlast(ctl);
  };
  const destroy = () => { gone = true; timers.forEach(clearTimeout); timers = []; budget.stop(); em.clear(); offTilt.forEach((f) => f()); root.getAnimations({ subtree: true }).forEach((a) => a.cancel()); };

  const tapOpen = () => { unlockAudio(); if (opened_) { if (!done) advance(); return; } open(); };
  chestBtn.addEventListener('pointerdown', tapOpen);
  chestBtn.addEventListener('click', tapOpen);
  prompt.addEventListener('click', tapOpen);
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
