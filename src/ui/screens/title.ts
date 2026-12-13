/**
 * Startup + Title.
 *
 * The branded boot splash (index.html) stays up while the core art decodes (its bar shows the real byte progress),
 * then its crest blooms away into a ~3.8 s cinematic opening, played once per first launch:
 *   0.00-3.2  camera dolly: four depth layers settle with different parallax, a slow truck and a handheld drift
 *   0.00-3.6  god rays swing in, dust and embers drift, banners ripple (canvas cloth), mist clears
 *   0.25-1.80 the hero, a rim-lit silhouette, strides out of the haze into a spotlight and colours in
 *   1.65-2.25 letterbox bars lift off (before the logo lands, so nothing crosses it); a glint builds where the logo will land
 *   2.05      LOGO SLAM (lands at 2.22): scale-down hit, gold flash, shockwave ring, spark burst, camera shake
 *   2.2-3.0   metallic shine pass; tagline; weapon glint
 *   3.05-3.75 Play rises in with its glow; settings + version fade up; idle loops begin
 * Tap anywhere (or any key) skips: the camera, hero and logo slam finish together in ~240 ms (a crossfade, not a cut).
 * Returning launches (introSeen flag), reduced motion and later visits in a session show the composed state at once
 * (returning players still get a short fade-up). The synthesized sting is scheduled against the audio clock (output
 * timestamp) so its hit lands on the slam frame when the audio context is already running; otherwise the first tap
 * (a gesture, normally the skip) unlocks audio and plays the logo hit.
 * Play leaves through a gate-open push-in and a capped light flood into Home (softer with Screen flash off, none with
 * Reduced motion). Everything animated is transform/opacity. Open the page with ?intro to replay the cinematic.
 */
import { h, anim } from '../dom';
import { register, app } from '../../app/app';
import { store } from '../../app/store';
import { img, has, preloadAllInBackground } from '../../game/assets';
import { buildRig, bodyKey, weaponRig } from '../rig';
import { button, iconBtn, openSettings } from '../components';
import { getWeapon } from '../../core/content/items';
import { highestUnlockedChapter } from '../../core/content/campaign';
import { sfx, unlockAudio, playMusic, audioUnlocked, playIntroSting, cancelSting } from '../../game/audio';
import { createFx, type TitleFx } from './title_fx';
import { version } from '../../../package.json';
import processed from '../../../art/processed.json';

const BYTES = processed as Record<string, { bytes: number }>;
/** Painted frame shared by the three vista layers. */
const FRAME_W = 752, FRAME_H = 1344;
/** Where a figure's feet rest on the plateau, as a fraction of the frame height. */
export const PLATEAU_Y = 0.718;
const INTRO_FLAG = 'introSeen';
const TAGLINE = 'Place. Strike. Conquer.';

/** Intro timeline (ms from the start of the sequence). */
const T = { walk: 250, walkLen: 1550, dolly: 3200, slam: 2050, slamLen: 560, bars: 1650, barsLen: 600, tag: 2450, glint: 2750, cta: 3050, done: 3750 };
/** The logo lands at this fraction of its slam animation (keyframe offset below); the audio hit and the flash share this moment. */
const LAND = 0.3;
const IMPACT = T.slam + T.slamLen * LAND;
/** Skip: how long the camera, hero and logo take to reach the composed pose. */
const SKIP_MS = 240;
/** Handheld drift (px, px, deg) the camera passes through; amplitude fades out with the dolly. */
const HAND: Array<[number, number, number]> = [[0, 0, 0], [-3.4, 2.4, -0.2], [2.8, -2, 0.17], [-2.2, 2.6, -0.12], [3, -1.2, 0.2], [-1.6, 1.6, -0.1], [1, -0.8, 0.05], [0, 0, 0]];

/** Set once a title has shown its first frame in this page session (later visits never replay). */
let shownThisSession = false;

export interface Vista {
  el: HTMLElement;
  sky: HTMLElement; ruins: HTMLElement; fore: HTMLElement; heroSlot: HTMLElement;
  /** Fit the frame. With `footY` (px from the top of the screen) the plateau is lifted to meet it. */
  layout: (footY?: number) => { fw: number; fh: number; left: number; top: number };
  placeHero: (heightFrac: number, maxHeight?: number) => HTMLElement | null;
  /** Re-request layer images (after a failed load was retried). */
  refresh: () => void;
  hero: HTMLElement | null;
}

/** Sky, ruins, hero slot and foreground layered at the same size (cover-fit, anchored bottom-centre). */
export function vista(opts: { motes?: boolean } = {}): Vista {
  const layered = has('title_sky') && has('title_ruins') && has('title_fore');
  const el = h('div', { class: 'vista', 'aria-hidden': 'true' });
  const frame = h('div', { class: 'vista-frame' });
  const layer = (cls: string, key: string) => {
    if (!key) return h('div', { class: 'vl ' + cls });
    const im = h('img', { src: img(key), alt: '', draggable: 'false' });
    im.addEventListener('error', () => { im.style.visibility = 'hidden'; });
    im.addEventListener('load', () => { im.style.visibility = ''; });
    return h('div', { class: 'vl ' + cls }, im);
  };
  const sky = layer('vl-sky', layered ? 'title_sky' : 'bg_title');
  const ruins = layer('vl-ruins', layered ? 'title_ruins' : '');
  const heroSlot = h('div', { class: 'vl vl-hero' });
  const fore = layer('vl-fore', layered ? 'title_fore' : '');
  frame.append(sky, ruins, heroSlot, fore);
  el.appendChild(frame);
  if (opts.motes) {
    const motes = h('div', { class: 'motes' });
    for (let i = 0; i < 9; i++) {
      motes.appendChild(h('i', { style: { left: `${8 + ((i * 37) % 86)}%`, top: `${40 + ((i * 23) % 30)}%`, animationDelay: `${-i * 1.7}s`, animationDuration: `${9 + (i % 4) * 2.5}s` } }));
    }
    el.appendChild(motes);
  }
  let box = { fw: 0, fh: 0, left: 0, top: 0 };
  const v: Vista = {
    el, sky, ruins, fore, heroSlot, hero: null,
    refresh: () => el.querySelectorAll<HTMLImageElement>('.vl > img').forEach((im) => { const src = im.src; im.removeAttribute('src'); im.src = src; }),
    layout: (footY) => {
      const W = el.clientWidth || el.parentElement?.clientWidth || 390;
      const H = el.clientHeight || el.parentElement?.clientHeight || 844;
      let scale = Math.max(W / FRAME_W, H / FRAME_H);
      if (footY !== undefined) scale = Math.max(scale, footY / (PLATEAU_Y * FRAME_H));
      const fw = FRAME_W * scale, fh = FRAME_H * scale;
      const left = (W - fw) / 2;
      const top = footY !== undefined ? footY - PLATEAU_Y * fh : H - fh;
      Object.assign(frame.style, { width: `${fw}px`, height: `${fh}px`, left: `${left}px`, top: `${top}px` });
      box = { fw, fh, left, top };
      return box;
    },
    placeHero: (heightFrac, maxHeight) => {
      const lo = store.save.loadout;
      if (!box.fh) return null;
      const hh = Math.min(box.fh * heightFrac, maxHeight ?? Infinity);
      v.hero?.remove();
      const rig = buildRig({ hero: lo.hero, skin: lo.skin, weapon: lo.weapon, family: getWeapon(lo.weapon)?.family, pose: 'idle', height: hh, breathe: true });
      const rw = parseFloat(rig.style.width), rh = parseFloat(rig.style.height);
      Object.assign(rig.style, { left: `${box.fw * 0.5 - rw / 2}px`, top: `${box.fh * PLATEAU_Y - rh}px` });
      heroSlot.appendChild(rig);
      v.hero = rig;
      return rig;
    },
  };
  return v;
}

/** Keys the title needs before it can be shown composed. */
function coreKeys(): string[] {
  const lo = store.save.loadout;
  const wr = weaponRig(lo.weapon, getWeapon(lo.weapon)?.family);
  const keys = ['title_sky', 'title_ruins', 'title_fore', 'logo', bodyKey(lo.hero, lo.skin, 'idle'), wr.key];
  if (wr.off) keys.push(wr.off.key);
  if (!has('title_sky')) keys.push('bg_title');
  return [...new Set(keys)].filter(has);
}

/** Loads images, reporting the fraction of bytes done; resolves with the keys that failed. */
function loadKeys(keys: string[], onProgress: (f: number) => void): Promise<string[]> {
  const total = keys.reduce((s, k) => s + (BYTES[k]?.bytes ?? 1), 0) || 1;
  let done = 0;
  const failed: string[] = [];
  return Promise.all(keys.map((k) => new Promise<void>((res) => {
    const im = new Image();
    im.decoding = 'async';
    const finish = (ok: boolean) => { if (!ok) failed.push(k); done += BYTES[k]?.bytes ?? 1; onProgress(done / total); res(); };
    im.onload = () => (im.decode ? im.decode().then(() => finish(true), () => finish(true)) : finish(true));
    im.onerror = () => finish(false);
    im.src = img(k);
  }))).then(() => failed);
}

interface BootHook { set?: (p: number) => void; done?: () => void }
const bootHook = (): BootHook | undefined => (window as unknown as { __ivBoot?: BootHook }).__ivBoot;
/** Fade the boot splash out (it removes itself); without the hook (tests, older shells) it is simply removed. */
function dismissBoot(): void {
  const b = bootHook();
  if (b?.done) b.done(); else document.getElementById('boot')?.remove();
}

/** Footsteps toward camera: a decelerating approach with a bob and a small sway per step. */
function walkFrames(): Keyframe[] {
  const N = 40, steps = 5, out: Keyframe[] = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N, p = 1 - Math.pow(1 - t, 1.55);
    const wave = Math.sin(t * steps * Math.PI);
    const bob = Math.abs(wave) * 8 * (1 - t * 0.7);
    out.push({
      transform: `translate(${(-18 * (1 - p)).toFixed(2)}%, calc(${(-3.6 * (1 - p)).toFixed(2)}% - ${bob.toFixed(2)}px)) rotate(${(wave * 1.9 * (1 - t * 0.6)).toFixed(2)}deg) scale(${(0.7 + 0.3 * p).toFixed(3)})`,
      offset: t, easing: 'linear',
    });
  }
  return out;
}

register('title', () => {
  const el = h('div', { class: 'title-screen' });
  const v = vista();
  const reduced = store.reduced;

  // ---- world: the shot itself (shakes, pushes in on Play) ----
  const spot = h('div', { class: 'ti-spot', 'aria-hidden': 'true' }, h('div', { class: 'ti-spot-pulse' }));
  const mist = h('div', { class: 'ti-mist', 'aria-hidden': 'true' });
  v.heroSlot.appendChild(spot);
  const raysA = h('div', { class: 'ti-ray a' }), raysB = h('div', { class: 'ti-ray b' });
  const rays = h('div', { class: 'ti-rays', 'aria-hidden': 'true' }, raysA, raysB);
  const canvas = h('canvas', { class: 'ti-fx', 'aria-hidden': 'true' });
  const sun = h('div', { class: 'ti-sun' });
  const vig = h('div', { class: 'ti-vig' });
  const flash = h('div', { class: 'ti-flash' });
  const dim = h('div', { class: 'ti-dim' });
  const world = h('div', { class: 'ti-world' }, v.el, sun, rays, ...(reduced ? [] : [canvas]), vig, flash, dim);
  const barTop = h('div', { class: 'ti-bar top', 'aria-hidden': 'true' });
  const barBot = h('div', { class: 'ti-bar bot', 'aria-hidden': 'true' });

  // ---- logo block ----
  const logoImg = h('img', { class: 'logo', src: img('logo'), alt: 'Ironvale' });
  const shineBar = h('i');
  const shine = h('div', { class: 'ti-shine', 'aria-hidden': 'true' }, shineBar);
  const logoSrc = img('logo');
  if (logoSrc) { shine.style.setProperty('-webkit-mask-image', `url("${logoSrc}")`); shine.style.setProperty('mask-image', `url("${logoSrc}")`); }
  const ring = h('div', { class: 'ti-ring', 'aria-hidden': 'true' });
  const star = h('div', { class: 'ti-star', 'aria-hidden': 'true' });
  const glow = h('div', { class: 'ti-logo-glow', 'aria-hidden': 'true' });
  const logoBox = h('div', { class: 'ti-logo' }, glow, logoImg, shine, star, ring);
  const tag = h('p', { class: 'ti-tag' }, TAGLINE);
  const logo = h('div', { class: 'logo-wrap' }, logoBox, tag);

  // ---- loader (also the screen-reader progressbar; the visible bar is the boot splash) ----
  const bar = h('i');
  const pct = h('span', { class: 'num' }, '0%');
  const loading = h('div', { class: 'loading', role: 'progressbar', 'aria-label': 'Loading', 'aria-valuemin': '0', 'aria-valuemax': '100' },
    h('div', { class: 'ld-row' }, h('span', null, 'Loading'), pct), h('div', { class: 'ld-bar' }, bar));

  // First launch (nothing cleared, nothing in progress) says Play; Continue only once there is a save to continue.
  const hasProgress = () => !!store.save.activeEncounter || Object.values(store.save.progress ?? {}).some((p) => p?.cleared);
  const cont = button(hasProgress() ? 'Continue' : 'Play', 'big', () => { if (ready) launch(); });
  cont.classList.add('continue');
  const ctaGlow = h('div', { class: 'ti-cta-glow', 'aria-hidden': 'true' });
  const ctaRing = h('div', { class: 'ti-cta-ring', 'aria-hidden': 'true' });
  const gear = iconBtn('gear', 'Settings', () => openSettings(), 'round settings');
  const ver = h('span', { class: 'ti-ver', 'aria-hidden': 'true' }, `v${version}`);
  const skip = h('button', { class: 'skip', type: 'button', 'aria-label': 'Skip intro' }, 'Tap to skip');
  // a small glint that builds where the logo is about to land
  const spark = h('div', { class: 'ti-spark', 'aria-hidden': 'true' });
  el.append(world, barTop, barBot, logo, spark, loading, ctaGlow, ctaRing, cont, gear, ver, skip);
  cont.disabled = true;
  skip.hidden = true;

  let skippedEarly = false, ready = false, started = false, retried = false;
  let gestured = false, playing = false, composed = false, slammed = false, stingPlayed = false, leaving = false, skipping = false;
  let seqAt = 0;
  const flashOn = () => store.save.settings.flash !== false;
  /** Animations whose end state the skip crossfade replaces (camera + hero walk), cancelled when a skip hands over. */
  const camAnims: Animation[] = [];
  const walkAnims: Animation[] = [];
  // Entry-level phones (<= 4 cores or <= 2 GB) get half the particles and fewer light layers.
  const nav = navigator as Navigator & { deviceMemory?: number };
  const lite = (nav.hardwareConcurrency || 8) <= 4 || (nav.deviceMemory ?? 4) <= 2;
  if (lite) el.classList.add('ti-lite');
  const fx: TitleFx | null = reduced ? null : createFx(canvas, world, lite);
  let glintTimer = 0;
  const timers: number[] = [];
  const later = (ms: number, f: () => void) => { timers.push(window.setTimeout(f, ms)); };
  const laterAt = (t: number, f: () => void) => later(Math.max(0, t - (performance.now() - seqAt)), f);

  const forceIntro = (() => { try { return new URLSearchParams(location.search).has('intro'); } catch { return false; } })();

  // The first touch anywhere is a gesture (audio may start from here on). While the cinematic plays it is also a skip.
  const landAt = () => seqAt + IMPACT;
  /** The first tap came while the sting was not yet scheduled (audio was locked): schedule it now if the landing is still ahead. */
  const lateSting = (tries: number) => {
    if (!playing || skipping || slammed || stingPlayed) return;
    if (landAt() - performance.now() < 320) return;     // too close: the slam's own hit covers it
    if (playIntroSting(landAt())) { stingPlayed = true; return; }
    if (tries > 0) later(60, () => lateSting(tries - 1));
  };
  const onPointer = () => {
    if (!gestured) { gestured = true; unlockAudio(); playMusic('title'); if (playing && !stingPlayed) lateSting(8); }
    if (playing && performance.now() - seqAt > 300) skipIntro();
  };
  const onKey = (e: KeyboardEvent) => { if (playing && performance.now() - seqAt > 300 && (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape')) { e.preventDefault(); skipIntro(); } };

  const showContinue = () => {
    if (!ready) return;
    cont.disabled = false;
    el.classList.add('can-continue');
    performance.mark('iv:title-interactive');
  };

  /** Where the logo's emblem sits (read from offsets, never a rect, so a mid-slam scale cannot skew it). */
  const logoCenter = () => ({ x: el.clientWidth / 2, y: logo.offsetTop + logoImg.offsetHeight * 0.46 });

  /** The moment the logo lands: flash, shockwave, sparks, shake, glow, shine. `lead` ms from now is when it lands (WAAPI delays carry the precision). */
  const slamFx = (lead: number) => {
    if (slammed || reduced) return;
    slammed = true;
    const d = Math.max(0, lead);
    const fl = flashOn() ? 0.9 : 0.35;
    anim(flash, [{ opacity: 0 }, { opacity: fl, offset: .1 }, { opacity: 0 }], { duration: 560, delay: d, easing: 'ease-out' });
    anim(ring, [{ opacity: .95, transform: 'scale(.25)' }, { opacity: 0, transform: 'scale(3.6)' }], { duration: 820, delay: d, easing: 'cubic-bezier(.1,.7,.3,1)' });
    anim(world, [
      { translate: '0 0', scale: 1.0 }, { translate: '-5px 3px', scale: 1.022, offset: .12 }, { translate: '4px -4px', offset: .3 },
      { translate: '-3px 2px', offset: .5 }, { translate: '2px -1px', scale: 1.006, offset: .75 }, { translate: '0 0', scale: 1.0 },
    ], { duration: 380, delay: d, easing: 'linear' });
    anim(shineBar, [
      { opacity: 1, transform: 'translateX(-140%) skewX(-18deg)' }, { opacity: 1, transform: 'translateX(340%) skewX(-18deg)' },
    ], { duration: 900, delay: d + 120, easing: 'cubic-bezier(.4,0,.2,1)' });
    anim(star, [{ opacity: 0, transform: 'scale(.2) rotate(0deg)' }, { opacity: 1, transform: 'scale(1.15) rotate(25deg)', offset: .4 }, { opacity: 0, transform: 'scale(.3) rotate(70deg)' }], { duration: 700, delay: d + 520, easing: 'ease-out' });
    const c = logoCenter();
    const go = () => { fx?.burst(c.x, c.y, 28); fx?.setIntensity(1); };
    if (d > 8) later(d, go); else go();
  };

  /** Finish what is left, put the hero back in the slot and switch to the composed + idle state. `only` limits which animations are finished. */
  const settle = (only?: Animation[]) => {
    composed = true; playing = false; skipping = false;
    (only ?? el.getAnimations({ subtree: true })).forEach((a) => {
      try { const t = a.effect?.getComputedTiming(); if (t && t.endTime !== Infinity) a.finish(); } catch { /* already cancelled */ }
    });
    const mover = v.heroSlot.querySelector('.ti-mover');
    if (mover) { if (v.hero) v.heroSlot.appendChild(v.hero); mover.remove(); }
    el.classList.remove('playing');
    el.classList.add('composed', 'ti-idle');
    skip.hidden = true;
    showContinue();
    if (fx) { fx.setIntensity(1); fx.setIdle(true); fx.start(); }
  };

  /** Jump to the composed final state (reduced motion, returning launch, resize, end of the sequence). */
  const compose = () => {
    if (composed) return;
    timers.forEach(clearTimeout); timers.length = 0;
    settle();
  };

  /**
   * Skip as a crossfade, not a cut: the camera and the hero hand over from their current pose to the rest pose, every other
   * layer (logo slam, bars, colour, Play) is sped up to finish in SKIP_MS, and the slam effects fire if they have not yet.
   */
  const skipIntro = () => {
    if (!playing || skipping) return;
    skipping = true;
    timers.forEach(clearTimeout); timers.length = 0;
    window.removeEventListener('keydown', onKey);
    store.setFlag(INTRO_FLAG);
    performance.mark('iv:intro-skipped');
    const ease = 'cubic-bezier(.25,.7,.3,1)';
    // camera layers + hero walk: from where they are now to rest
    const nodes = [v.sky, v.ruins, v.heroSlot, v.fore, v.el];
    const from = nodes.map((n) => { const cs = getComputedStyle(n); return { translate: cs.translate, scale: cs.scale, rotate: cs.rotate }; });
    const mover = v.heroSlot.querySelector<HTMLElement>('.ti-mover');
    const moverFrom = mover ? getComputedStyle(mover).transform : 'none';
    [...camAnims, ...walkAnims].forEach((a) => a.cancel());
    nodes.forEach((n, i) => n.animate([from[i], { translate: 'none', scale: 'none', rotate: 'none' }], { duration: SKIP_MS, easing: ease }));
    if (mover) mover.animate([{ transform: moverFrom }, { transform: 'none' }], { duration: SKIP_MS, easing: ease });
    // everything else on the timeline reaches its end together
    const rest = el.getAnimations({ subtree: true }).filter((a) => a.playState !== 'idle' && a.effect?.getComputedTiming().endTime !== Infinity);
    rest.forEach((a) => {
      const end = Number(a.effect?.getComputedTiming().endTime ?? 0), now = Number(a.currentTime ?? 0);
      if (end - now > SKIP_MS) a.updatePlaybackRate((end - now) / SKIP_MS);
    });
    anim(skip, [{ opacity: 1 }, { opacity: 0 }], { duration: 120, fill: 'forwards' });
    // the sped-up logo lands (and the flash, sparks and hit with it) at its scaled landing time
    const elapsed = performance.now() - seqAt;
    const pending = !slammed;
    const lead = !pending ? 0 : Math.max(0, IMPACT - elapsed) / Math.max(1, (T.slam + T.slamLen - elapsed) / SKIP_MS);
    if (pending) slamFx(lead);
    // audio: a hit that is still pending is pulled and replayed with the landing; with locked audio this tap unlocks it and plays the hit
    if (stingPlayed) { if (pending && cancelSting()) window.setTimeout(() => sfx('logoSlam'), lead); }
    else { stingPlayed = true; unlockAudio(); window.setTimeout(() => sfx('logoSlam'), Math.max(45, lead)); }
    later(SKIP_MS + 30, () => { if (!composed) settle(rest); });
  };
  skip.addEventListener('click', () => { if (playing) skipIntro(); });

  const layout = () => {
    v.layout();
    // Moderate knight: ~27% of the frame, never taller than 40% of the visible screen.
    v.placeHero(0.27, el.clientHeight * 0.4);
    v.heroSlot.appendChild(mist);
    fx?.resize();
  };

  /** Short fade-up for returning launches: instantly interactive, no letterbox, no slam. Every floating control fades with Play. */
  const quickIn = () => {
    if (reduced) return;
    const E = 'cubic-bezier(.2,.8,.25,1)';
    anim(logo, [{ opacity: 0, transform: 'translateY(-10px) scale(1.03)' }, { opacity: 1, transform: 'none' }], { duration: 650, delay: 120, easing: E, fill: 'backwards' });
    anim(cont, [{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], { duration: 480, delay: 320, easing: E, fill: 'backwards' });
    [ctaGlow, ctaRing, gear, ver].forEach((n) => anim(n, [{ opacity: 0 }, { opacity: 1 }], { duration: 480, delay: 320, easing: E, fill: 'backwards' }));
    anim(world, [{ opacity: 0 }, { opacity: 1 }], { duration: 600, easing: 'ease-out', fill: 'backwards' });
    anim(canvas, [{ opacity: 0 }, { opacity: 1 }], { duration: 1400, delay: 300, fill: 'backwards' });
  };

  const sequence = () => {
    const rig = v.hero;
    if (!rig || reduced) { compose(); return; }
    seqAt = performance.now();
    playing = true;
    skip.hidden = false;
    const E = 'cubic-bezier(.2,.8,.25,1)';
    const cam = 'cubic-bezier(.3,.55,.35,1)';
    window.addEventListener('keydown', onKey);
    const c0 = logoCenter();                 // layout is clean here: the only measurement of the whole sequence
    Object.assign(spark.style, { left: `${c0.x}px`, top: `${c0.y}px` });
    // the logo punches in from a clamped scale so its overshoot never runs past the viewport edges
    const S0 = Math.max(1.12, Math.min(1.4, (el.clientWidth * 1.02) / (logoImg.offsetWidth || 312)));
    const drop = Math.round(Math.max(0, Math.min(24, logo.offsetTop - ((S0 - 1) * logoImg.offsetHeight) / 2 - 4)));   // never lift the crown past the top edge

    // logo slam: it is the clock, and the audio hit, flash and sparks all key off the landing frame
    const slamA = logo.animate([
      { transform: `translateY(${-drop}px) scale(${S0})`, easing: 'cubic-bezier(.6,0,.9,.45)' },
      { transform: 'translateY(3px) scale(.935)', offset: LAND, easing: 'cubic-bezier(.2,.8,.3,1)' },
      { transform: 'translateY(-1px) scale(1.03)', offset: .62, easing: 'ease-in-out' },
      { transform: 'none' },
    ], { duration: T.slamLen, delay: T.slam, fill: 'backwards' });
    logo.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 90, delay: T.slam, fill: 'backwards' });
    void slamA.ready.then(() => { if (slamA.startTime != null) seqAt = Number(slamA.startTime) - T.slam; });
    anim(glow, [{ opacity: 0 }, { opacity: 1 }], { duration: 900, delay: IMPACT, fill: 'backwards' });
    laterAt(IMPACT - 90, () => slamFx(IMPACT - (performance.now() - seqAt)));
    // audio: schedule the sting against the audio clock only if a gesture already unlocked it (spread away from the first frame)
    later(150, () => { if (!stingPlayed && !skipping && playIntroSting(landAt())) stingPlayed = true; });
    // a glint builds where the logo will land
    spark.animate([
      { opacity: 0, transform: 'scale(.15) rotate(0deg)' }, { opacity: 1, transform: 'scale(.95) rotate(22deg)', offset: .78 }, { opacity: 0, transform: 'scale(1.5) rotate(44deg)' },
    ], { duration: 360, delay: T.slam - 250, easing: 'ease-in', fill: 'backwards' });

    // world grade + rays + particles
    anim(dim, [{ opacity: .8 }, { opacity: .3, offset: .3 }, { opacity: 0 }], { duration: 1900, easing: 'ease-out', fill: 'backwards' });
    anim(sun, [{ opacity: .4 }, { opacity: 1 }], { duration: 2200, easing: 'ease-out', fill: 'backwards' });
    rays.animate([{ opacity: 0, rotate: '8deg', translate: '-6% 0' }, { opacity: 1, rotate: '0deg', translate: '0 0' }], { duration: 3400, easing: cam, fill: 'backwards' });
    fx?.setIntensity(0.6); fx?.setIdle(false); fx?.start();
    laterAt(900, () => fx?.setIntensity(0.8));
    laterAt(1700, () => fx?.setIntensity(1));

    // camera dolly: four depth layers with a slow truck, plus a handheld drift whose amplitude dies with the move
    const dolly = (node: HTMLElement, from: Keyframe) => camAnims.push(node.animate([from, { translate: '0 0', scale: 1 }], { duration: T.dolly, easing: cam, fill: 'backwards' }));
    dolly(v.sky, { translate: '.8% 0', scale: 1.1 });
    dolly(v.ruins, { translate: '2% 4%', scale: 1.2 });
    dolly(v.heroSlot, { translate: '3.5% 7%', scale: 1.3 });
    dolly(v.fore, { translate: '7% 14%', scale: 1.5 });
    camAnims.push(v.el.animate(HAND.map(([x, y, r], i) => {
      const o = i / (HAND.length - 1), f = 1 - o * 0.85;
      return { translate: `${(x * f).toFixed(2)}px ${(y * f).toFixed(2)}px`, rotate: `${(r * f).toFixed(3)}deg`, scale: 1 + 0.03 * (1 - o), offset: o, easing: 'ease-in-out' };
    }), { duration: T.dolly + 400, fill: 'backwards' }));

    // hero: silhouette strides out of the haze into the spotlight and colours in
    const mover = h('div', { class: 'ti-mover' });
    const sil = rig.cloneNode(true) as HTMLElement;
    sil.classList.add('ti-sil'); sil.classList.remove('breath'); sil.setAttribute('aria-hidden', 'true');
    v.heroSlot.appendChild(mover);
    mover.append(rig, sil);
    v.heroSlot.appendChild(mist);
    anim(mist, [{ opacity: 1 }, { opacity: 0.4, offset: .55 }, { opacity: 0.2 }], { duration: 2600, delay: 150, easing: 'ease-out', fill: 'backwards' });
    walkAnims.push(mover.animate(walkFrames(), { duration: T.walkLen, delay: T.walk, easing: 'linear', fill: 'backwards' }));
    walkAnims.push(mover.animate([
      { transform: 'scale(1.03, .955)' }, { transform: 'scale(.99, 1.02)', offset: .5 }, { transform: 'none' },
    ], { duration: 320, delay: T.walk + T.walkLen, easing: 'ease-out' }));
    const colourIn = (a: number, b: number) => [{ opacity: a }, { opacity: a, offset: .5 }, { opacity: b }];
    anim(rig, colourIn(0, 1), { duration: 1300, delay: T.walk + 450, fill: 'backwards' });
    anim(sil, colourIn(1, 0), { duration: 1300, delay: T.walk + 450, fill: 'forwards' });
    anim(spot, [{ opacity: 0 }, { opacity: 1 }], { duration: 1300, delay: 500, easing: 'ease-out', fill: 'backwards' });

    // letterbox: lifts off before the logo lands, so no bar ever crosses it
    anim(barTop, [{ transform: 'none' }, { transform: 'translateY(-101%)' }], { duration: T.barsLen, delay: T.bars, easing: 'cubic-bezier(.55,0,.25,1)', fill: 'forwards' });
    anim(barBot, [{ transform: 'none' }, { transform: 'translateY(101%)' }], { duration: T.barsLen, delay: T.bars, easing: 'cubic-bezier(.55,0,.25,1)', fill: 'forwards' });
    anim(tag, [{ opacity: 0, transform: 'translateY(7px)' }, { opacity: 1, transform: 'none' }], { duration: 700, delay: T.tag, easing: E, fill: 'backwards' });
    anim(skip, [{ opacity: 0 }, { opacity: 1 }], { duration: 300, delay: 350, fill: 'backwards' });

    // weapon glint
    const wpn = rig.querySelector<HTMLElement>('[data-part=main]');
    if (wpn) laterAt(T.glint, () => { if (playing && !skipping) { glint(v.heroSlot, wpn); sfx('glint'); } });

    // controls
    laterAt(T.cta, () => { if (skipping) return; showContinue(); skip.hidden = true; });
    anim(cont, [{ opacity: 0, transform: 'translateY(16px)' }, { opacity: 1, transform: 'none' }], { duration: 450, delay: T.cta, easing: E, fill: 'backwards' });
    anim(ctaGlow, [{ opacity: 0 }, { opacity: .55 }], { duration: 700, delay: T.cta, fill: 'backwards' });
    anim(gear, [{ opacity: 0 }, { opacity: 1 }], { duration: 500, delay: T.cta + 200, fill: 'backwards' });
    anim(ver, [{ opacity: 0 }, { opacity: 1 }], { duration: 500, delay: T.cta + 200, fill: 'backwards' });
    laterAt(T.done, () => { performance.mark('iv:intro-done'); compose(); store.setFlag(INTRO_FLAG); });
  };

  /** Decode every image of the title (the very elements it paints) behind the boot splash, so no frame pays for it. */
  const predecode = () => {
    const work = Promise.all([...el.querySelectorAll<HTMLImageElement>('img')].map((im) => (im.decode ? im.decode().catch(() => undefined) : undefined)));
    return Promise.race([work, new Promise<void>((r) => setTimeout(r, 700))]);
  };

  const start = async () => {
    if (started) return;
    started = true;
    el.classList.remove('load-failed');
    const keys = coreKeys();
    const early = predecode();   // the layer and logo elements decode while the byte progress runs
    const failed = await loadKeys(keys, (f) => {
      const p = Math.round(f * 100);
      bar.style.width = `${p}%`; pct.textContent = `${p}%`; loading.setAttribute('aria-valuenow', String(p));
      bootHook()?.set?.(f);
    });
    await early;
    if (!el.isConnected) return;
    if (failed.length) { started = false; showFailure(failed); return; }
    void finishLoad();
  };

  const finishLoad = async () => {
    ready = true;
    if (retried) { v.refresh(); logoImg.src = img('logo'); }
    el.classList.remove('retrying');
    layout();
    await predecode();
    if (!el.isConnected) return;
    const ruinsArt = v.ruins.querySelector('img');
    if (fx && ruinsArt?.complete && ruinsArt.naturalWidth) fx.setCloth(ruinsArt, v.ruins);
    preloadAllInBackground(Math.min(10, highestUnlockedChapter(store.save) + 1));
    performance.mark('iv:title-ready');
    const replay = !shownThisSession && (forceIntro || !store.save.flags[INTRO_FLAG]);
    shownThisSession = true;
    document.addEventListener('visibilitychange', onVis);
    if (reduced || skippedEarly || !replay) {
      compose();
      if (!replay && !reduced) quickIn();
      dismissBoot();
      return;
    }
    el.classList.add('playing');
    sequence();
    dismissBoot();
  };

  const showFailure = (failed: string[]) => {
    el.classList.add('load-failed');
    dismissBoot();
    const retry = button('Retry', 'sm', () => { fail.remove(); retried = true; el.classList.add('retrying'); start(); });
    const anyway = h('button', { class: 'link', type: 'button', onclick: () => { fail.remove(); void finishLoad(); } }, 'Play anyway');
    const fail = h('div', { class: 'ld-fail panel', role: 'alert' },
      h('p', null, `Some art didn't load (${failed.length} of ${coreKeys().length}). Check your connection.`), h('div', { class: 'ld-actions' }, retry, anyway));
    loading.after(fail);
  };

  /** Gate-open: camera pushes through the arches into a flood of light, which clears over Home. */
  const launch = () => {
    if (leaving) return;
    leaving = true;
    unlockAudio(); playMusic('home');
    if (reduced || composed === false) { app.reset('home'); return; }
    el.classList.add('leaving');
    sfx('whoosh');
    const host = app.root;
    const soft = !flashOn();
    const flood = h('div', { class: soft ? 'ti-flood soft' : 'ti-flood' });
    const iris = h('div', { class: 'ti-iris' });
    host.append(iris, flood);
    const E = 'cubic-bezier(.5,0,.9,.4)';
    // the flood is capped (never near-white) and softer still with Screen flash off
    const peak = soft ? 0.55 : 0.9;
    anim(world, [{ transform: 'none' }, { transform: 'scale(1.55)' }], { duration: 640, easing: E, fill: 'forwards' });
    anim(logo, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-14px) scale(1.4)' }], { duration: 420, easing: E, fill: 'forwards' });
    [cont, ctaGlow, ctaRing, gear, ver].forEach((n) => anim(n, [{ opacity: 1 }, { opacity: 0 }], { duration: 220, fill: 'forwards' }));
    anim(iris, [{ opacity: 0 }, { opacity: 1 }], { duration: 560, easing: 'ease-in', fill: 'forwards' });
    anim(flood, [{ opacity: 0 }, { opacity: 0 }, { opacity: peak }], { duration: 640, delay: 80, easing: 'ease-in', fill: 'forwards' }).then(() => {
      app.reset('home');
      anim(flood, [{ opacity: peak, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(1.18)' }], { duration: 620, easing: 'cubic-bezier(.2,.7,.3,1)', fill: 'forwards' });
      anim(iris, [{ opacity: 1 }, { opacity: 0 }], { duration: 380, fill: 'forwards' }).then(() => { iris.remove(); });
      window.setTimeout(() => flood.remove(), 700);
    });
  };

  const idleGlint = () => {
    const wpn = v.hero?.querySelector<HTMLElement>('[data-part=main]');
    if (wpn && !store.reduced && el.isConnected && !document.hidden && composed) glint(v.heroSlot, wpn);
  };
  // a save restored from the account while the title is up turns Play into Continue
  const unsubSave = store.subscribe(() => { const label = cont.querySelector('span'); if (label) label.textContent = hasProgress() ? 'Continue' : 'Play'; });
  const onVis = () => { el.classList.toggle('ti-paused', document.hidden); };
  const onResize = () => { if (!ready) return; if (playing) compose(); layout(); };
  return {
    el,
    onShow: () => {
      const label = cont.querySelector('span');
      if (label) label.textContent = hasProgress() ? 'Continue' : 'Play';
      playMusic('title');
      // A tap on the boot splash (before this screen existed) already counts as a gesture on browsers with sticky activation.
      if ((navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation?.hasBeenActive && !gestured) { gestured = true; unlockAudio(); }
      window.addEventListener('pointerdown', onPointer, { capture: true });
      requestAnimationFrame(() => { v.layout(); void start(); });
      window.addEventListener('resize', onResize);
      glintTimer = window.setInterval(idleGlint, 7000);
    },
    onHide: () => {
      window.removeEventListener('pointerdown', onPointer, { capture: true });
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVis);
      clearInterval(glintTimer); timers.forEach(clearTimeout);
      fx?.stop();
    },
    onDestroy: () => { fx?.destroy(); unsubSave(); },
  };
});

/** One restrained glint that runs along the weapon from guard to tip. */
export function glint(container: HTMLElement, wpn: HTMLElement): void {
  const r = wpn.getBoundingClientRect();
  const c = container.getBoundingClientRect();
  if (!r.width || !c.width) return;
  const g = h('div', { class: 'glint' });
  const m = new DOMMatrix(getComputedStyle(wpn).transform);
  const angle = Math.atan2(m.b, m.a) * 180 / Math.PI;
  Object.assign(g.style, { left: `${r.left - c.left + r.width / 2}px`, top: `${r.top - c.top + r.height / 2}px`, height: `${Math.max(r.height, r.width) * 0.92}px`, transform: `translate(-50%,-50%) rotate(${angle}deg)` });
  container.appendChild(g);
  setTimeout(() => g.remove(), 700);
}
