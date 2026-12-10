/**
 * Startup + Title.
 *
 * Layered parallax vista (sky / ruins / equipped hero / foreground plateau) that shares one painted frame.
 * First launch plays a ~2.1 s sequence once the core art is decoded:
 *   0.00–0.90  vista settles: sky, ruins and plateau slide into place at different depths
 *   0.30–0.95  the equipped hero arrives on the plateau
 *   0.95–1.15  the blade is set down (small rotation onto its rest angle)
 *   1.15–1.60  one restrained glint runs along the blade
 *   1.20–1.75  logo reveals from the centre with a small crest drop
 *   1.75–2.10  Continue rises in
 * Skip is available from the first frame (even while loading) and jumps to the composed final state.
 * Returning launches show the composed state at once and Continue is live as soon as the art is ready.
 * Reduced Motion always shows the composed state with no loops.
 * Loading progress is real (bytes of the core art) and failures offer Retry.
 * Audio only starts inside a gesture: the first tap unlocks it; the logo sting plays only if that tap
 * happened before the logo reveal.
 */
import { h, anim } from '../dom';
import { register, app } from '../../app/app';
import { store } from '../../app/store';
import { img, has, preloadAllInBackground } from '../../game/assets';
import { buildRig, bodyKey, weaponRig } from '../rig';
import { button, iconBtn, openSettings } from '../components';
import { getWeapon } from '../../core/content/items';
import { highestUnlockedChapter } from '../../core/content/campaign';
import { sfx, unlockAudio, playMusic, stinger } from '../../game/audio';
import processed from '../../../art/processed.json';

const BYTES = processed as Record<string, { bytes: number }>;
/** Painted frame shared by the three vista layers. */
const FRAME_W = 752, FRAME_H = 1344;
/** Where a figure's feet rest on the plateau, as a fraction of the frame height. */
export const PLATEAU_Y = 0.718;
const INTRO_FLAG = 'introSeen';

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

register('title', () => {
  const el = h('div', { class: 'title-screen' });
  const v = vista({ motes: true });
  const logo = h('div', { class: 'logo-wrap' }, h('img', { class: 'logo', src: img('logo'), alt: 'Ironvale' }));
  const bar = h('i');
  const pct = h('span', { class: 'num' }, '0%');
  const loading = h('div', { class: 'loading', role: 'progressbar', 'aria-label': 'Loading', 'aria-valuemin': '0', 'aria-valuemax': '100' },
    h('div', { class: 'ld-row' }, h('span', null, 'Loading'), pct), h('div', { class: 'ld-bar' }, bar));
  // First launch (nothing cleared, nothing in progress) says Play; Continue only once there is a save to continue.
  const hasProgress = () => !!store.save.activeEncounter || Object.values(store.save.progress ?? {}).some((p) => p?.cleared);
  const cont = button(hasProgress() ? 'Continue' : 'Play', 'big', () => {
    if (!ready) return;
    unlockAudio(); playMusic('home'); app.reset('home');
  });
  cont.classList.add('continue');
  const gear = iconBtn('gear', 'Settings', () => openSettings(), 'round settings');
  const skip = h('button', { class: 'skip chip', type: 'button' }, 'Skip');
  el.append(v.el, logo, loading, cont, gear, skip);
  cont.disabled = true;

  let skipped = false, ready = false, revealed = false, gestured = false, started = false, retried = false;
  let glintTimer = 0;
  const timers: number[] = [];
  const later = (ms: number, f: () => void) => { timers.push(window.setTimeout(f, ms)); };

  // Any tap on the title is a gesture: audio may start from here on.
  el.addEventListener('pointerdown', () => { if (!gestured) { gestured = true; unlockAudio(); playMusic('title'); } }, { capture: true });

  const showContinue = () => {
    if (!ready) return;
    cont.disabled = false;
    el.classList.add('can-continue');
    performance.mark('iv:title-interactive');
  };

  /** Jump to the composed final state (Skip, reduced motion, returning launch, end of the sequence). */
  const compose = () => {
    skipped = true;
    timers.forEach(clearTimeout);
    el.getAnimations({ subtree: true }).forEach((a) => { const t = a.effect?.getComputedTiming(); if (t && t.endTime !== Infinity) a.finish(); });
    el.classList.add('composed');
    skip.hidden = true;
    revealed = true;
    showContinue();
  };
  skip.addEventListener('click', () => { sfx('tap'); compose(); if (ready) store.setFlag(INTRO_FLAG); });

  const layout = () => {
    v.layout();
    // Moderate knight: ~27% of the frame, never taller than 40% of the visible screen.
    v.placeHero(0.27, el.clientHeight * 0.4);
  };

  const sequence = () => {
    const rig = v.hero;
    const E = 'cubic-bezier(.2,.8,.25,1)';
    anim(v.sky, [{ transform: 'translateY(-3%) scale(1.08)', opacity: 0.4 }, { transform: 'none', opacity: 1 }], { duration: 900, easing: E, fill: 'backwards' });
    anim(v.ruins, [{ transform: 'translateY(5%)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 850, easing: E, fill: 'backwards' });
    anim(v.fore, [{ transform: 'translateY(10%)' }, { transform: 'none' }], { duration: 800, easing: E, fill: 'backwards' });
    if (rig) {
      anim(rig, [
        { transform: 'translate(-70%, 2%)', opacity: 0 },
        { transform: 'translate(-30%, -1.5%)', opacity: 1, offset: 0.45 },
        { transform: 'translate(-8%, 0)', offset: 0.75 },
        { transform: 'none', opacity: 1 },
      ], { duration: 650, delay: 300, easing: 'cubic-bezier(.3,.7,.3,1)', fill: 'backwards' });
      const wpn = rig.querySelector<HTMLElement>('[data-part=main]');
      if (wpn) {
        const base = wpn.style.transform;
        anim(wpn, [{ transform: base + ' rotate(-9deg)' }, { transform: base + ' rotate(1.5deg)', offset: 0.8 }, { transform: base }], { duration: 200, delay: 950, easing: 'ease-in', fill: 'backwards' });
        later(1150, () => { glint(v.heroSlot, wpn); sfx('glint'); });
      }
    }
    later(1200, () => { revealed = true; if (gestured) stinger('logo'); });
    anim(logo, [
      { opacity: 0, clipPath: 'inset(0 50% 0 50%)', transform: 'translateY(-10px) scale(1.04)' },
      { opacity: 1, clipPath: 'inset(0 0 0 0)', transform: 'translateY(3px) scale(1)', offset: 0.7 },
      { opacity: 1, clipPath: 'inset(0 0 0 0)', transform: 'none' },
    ], { duration: 550, delay: 1200, easing: E, fill: 'backwards' });
    later(1750, showContinue);
    anim(cont, [{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }], { duration: 350, delay: 1750, easing: E, fill: 'backwards' })
      .then(() => { if (!skipped) { performance.mark('iv:intro-done'); compose(); store.setFlag(INTRO_FLAG); } });
  };

  const start = async () => {
    if (started) return;
    started = true;
    loading.hidden = false;
    el.classList.remove('load-failed');
    const keys = coreKeys();
    const failed = await loadKeys(keys, (f) => {
      const p = Math.round(f * 100);
      bar.style.width = `${p}%`; pct.textContent = `${p}%`; loading.setAttribute('aria-valuenow', String(p));
    });
    if (!el.isConnected) return;
    if (failed.length) { started = false; showFailure(failed); return; }
    finishLoad();
  };

  const finishLoad = () => {
    ready = true;
    if (retried) { v.refresh(); (logo.firstChild as HTMLImageElement).src = img('logo'); }
    loading.hidden = true;
    layout();
    preloadAllInBackground(Math.min(10, highestUnlockedChapter(store.save) + 1));
    performance.mark('iv:title-ready');
    if (store.reduced || skipped || store.save.flags[INTRO_FLAG]) { compose(); return; }
    el.classList.add('playing');
    sequence();
  };

  const showFailure = (failed: string[]) => {
    el.classList.add('load-failed');
    const retry = button('Retry', 'sm', () => { fail.remove(); retried = true; start(); });
    const anyway = h('button', { class: 'link', type: 'button', onclick: () => { fail.remove(); finishLoad(); } }, 'Play anyway');
    const fail = h('div', { class: 'ld-fail panel', role: 'alert' },
      h('p', null, `Some art didn't load (${failed.length} of ${coreKeys().length}). Check your connection.`), h('div', { class: 'ld-actions' }, retry, anyway));
    loading.after(fail);
  };

  const idleGlint = () => {
    const wpn = v.hero?.querySelector<HTMLElement>('[data-part=main]');
    if (wpn && !store.reduced && el.isConnected && !document.hidden) glint(v.heroSlot, wpn);
  };
  const onResize = () => { if (ready) layout(); };
  return {
    el,
    onShow: () => {
      document.getElementById('boot')?.remove();
      const label = cont.querySelector('span');
      if (label) label.textContent = hasProgress() ? 'Continue' : 'Play';
      playMusic('title');
      requestAnimationFrame(() => { v.layout(); start(); });
      window.addEventListener('resize', onResize);
      glintTimer = window.setInterval(idleGlint, 7000);
    },
    onHide: () => { window.removeEventListener('resize', onResize); clearInterval(glintTimer); timers.forEach(clearTimeout); },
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
