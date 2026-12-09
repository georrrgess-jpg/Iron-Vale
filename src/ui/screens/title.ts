/**
 * Startup + Title. Startup motion (1.8 s, skippable) built from layered sprites and code-driven
 * transforms: 0–0.3 vista fades in · 0.3–0.8 Garrick steps onto the stone, cape trailing ·
 * 0.8–1.3 sword touches stone, violet glint runs the edge, logo settles · 1.3–1.8 Continue fades in
 * and activates once required assets are loaded. Then a calm idle loop (breathing, cloud parallax,
 * occasional steel glint). Reduced Motion shows the final composed scene.
 */
import { h, anim } from '../dom';
import { register, app } from '../../app/app';
import { store } from '../../app/store';
import { img, preload, CRITICAL, preloadAllInBackground } from '../../game/assets';
import { buildRig } from '../rig';
import { button, iconBtn, stage, openSettings } from '../components';
import { getWeapon } from '../../core/content/items';
import { highestUnlockedChapter } from '../../core/content/campaign';
import { sfx, unlockAudio, playMusic } from '../../game/audio';

let launchedOnce = false;

export function heroScene(o: { bg: string; aspect: number; footY: number; heightFrac: number; x?: number; pose?: 'idle' | 'victory' }) {
  const st = stage(o.bg, o.aspect);
  const holder = h('div', { style: { position: 'absolute', inset: '0' } });
  st.el.appendChild(holder);
  let rig: HTMLElement | null = null;
  const build = () => {
    const lo = store.save.loadout;
    const W = parseFloat(st.el.style.width) || st.el.clientWidth;
    const H = parseFloat(st.el.style.height) || st.el.clientHeight;
    if (!H) return;
    const parent = st.el.parentElement!;
    // keep the hero inside the visible part of the stage
    const visH = Math.min(H, parent.clientHeight);
    const hh = visH * o.heightFrac;
    rig?.remove();
    rig = buildRig({ hero: lo.hero, skin: lo.skin, weapon: lo.weapon, family: getWeapon(lo.weapon)?.family, pose: o.pose ?? 'idle', height: hh, breathe: true });
    const rw = parseFloat(rig.style.width);
    const rh = parseFloat(rig.style.height);
    Object.assign(rig.style, { left: `${W * (o.x ?? 0.5) - rw / 2}px`, top: `${H * o.footY - rh}px` });
    holder.appendChild(rig);
  };
  return { st, build, get rig() { return rig; } };
}

function clouds(): HTMLElement {
  const wrap = h('div', { class: 'clouds', 'aria-hidden': 'true' });
  for (let i = 0; i < 5; i++) {
    const c = h('i', { style: { top: `${4 + i * 5}%`, animationDuration: `${60 + i * 17}s`, animationDelay: `${-i * 13}s`, opacity: String(0.35 + (i % 2) * 0.2), transform: `scale(${0.8 + (i % 3) * 0.3})` } });
    wrap.appendChild(c);
  }
  return wrap;
}

register('title', () => {
  const el = h('div', { class: 'title-screen' });
  const scene = heroScene({ bg: 'bg_title', aspect: 1080 / 1910, footY: 0.745, heightFrac: 0.4 });
  el.appendChild(scene.st.el);
  el.appendChild(clouds());
  const logo = h('img', { class: 'logo', src: img('logo'), alt: 'Ironvale' });
  el.appendChild(logo);
  const loading = h('div', { class: 'loading' }, h('span', null, 'Loading'), h('div', { class: 'bar' }, h('i')));
  const cont = button('Continue', 'big glow', () => { unlockAudio(); playMusic('menu'); app.reset('home'); });
  cont.classList.add('continue');
  const gear = iconBtn('gear', 'Settings', () => openSettings(), 'round settings');
  const skip = h('button', { class: 'skip chip', type: 'button' }, 'Skip ›');
  el.append(loading, cont, gear, skip);
  cont.disabled = true;
  cont.style.opacity = '0';

  let skipped = false;
  let ready = false;
  const finish = () => {
    skipped = true;
    el.getAnimations({ subtree: true }).forEach((a) => { const t = a.effect?.getComputedTiming(); if (t && t.endTime !== Infinity) a.finish(); });
    el.classList.add('composed');
    skip.remove();
    if (ready) { cont.disabled = false; cont.style.opacity = '1'; }
  };
  skip.addEventListener('click', () => { unlockAudio(); sfx('tap'); finish(); });

  const run = async () => {
    const bar = loading.querySelector('i')!;
    await preload(CRITICAL, (f) => { bar.style.width = `${Math.round(f * 100)}%`; });
    document.getElementById('boot')?.remove();
    scene.st.layout(); scene.build();
    ready = true;
    loading.remove();
    preloadAllInBackground(Math.min(10, highestUnlockedChapter(store.save) + 1));
    const reduced = store.reduced;
    if (reduced || skipped) { finish(); return; }
    if (launchedOnce) skip.textContent = 'Skip ›';
    launchedOnce = true;
    const rig = scene.rig!;
    // 0–0.3s vista
    anim(scene.st.el, [{ opacity: 0, filter: 'brightness(.6)' }, { opacity: 1, filter: 'brightness(1)' }], { duration: 300, fill: 'both' });
    logo.style.opacity = '0';
    // 0.3–0.8s Garrick steps on
    anim(rig, [
      { transform: 'translate(-120%, -6%)', opacity: 0 },
      { transform: 'translate(-70%, 0%)', opacity: 1, offset: 0.25 },
      { transform: 'translate(-40%, -3%)', offset: 0.5 },
      { transform: 'translate(-15%, 0%)', offset: 0.75 },
      { transform: 'translate(0, 0)' },
    ], { duration: 500, delay: 300, easing: 'cubic-bezier(.3,.7,.3,1)', fill: 'both' });
    // 0.8–1.3s sword touches stone + glint + logo settles
    const wpn = rig.querySelector<HTMLElement>('[data-part=main]');
    if (wpn) {
      const base = wpn.style.transform;
      anim(wpn, [{ transform: base + ' translateY(-6%)' }, { transform: base }], { duration: 160, delay: 800, easing: 'ease-in', fill: 'both' });
      setTimeout(() => { if (!skipped) { glint(scene.st.el, wpn); sfx('glint'); } }, 960);
    }
    anim(logo, [{ opacity: 0, transform: 'translateX(-50%) translateY(-24px) scale(1.15)' }, { opacity: 1, transform: 'translateX(-50%) translateY(0) scale(1)' }], { duration: 480, delay: 820, easing: 'cubic-bezier(.34,1.56,.64,1)', fill: 'both' });
    // 1.3–1.8s Continue
    await anim(cont, [{ opacity: 0, transform: 'translateX(-50%) translateY(12px)' }, { opacity: 1, transform: 'translateX(-50%) translateY(0)' }], { duration: 500, delay: 1300, fill: 'both' });
    if (!skipped) finish();
  };

  let glintTimer = 0;
  const idleGlint = () => {
    const wpn = scene.rig?.querySelector<HTMLElement>('[data-part=main]');
    if (wpn && !store.reduced && document.body.contains(el)) glint(scene.st.el, wpn);
  };
  const onResize = () => { scene.st.layout(); scene.build(); };
  return {
    el,
    onShow: () => {
      requestAnimationFrame(() => { scene.st.layout(); run(); });
      window.addEventListener('resize', onResize);
      glintTimer = window.setInterval(idleGlint, 6500);
    },
    onHide: () => { window.removeEventListener('resize', onResize); clearInterval(glintTimer); },
  };
});

/** A restrained violet glint that runs along the weapon edge. */
export function glint(container: HTMLElement, wpn: HTMLElement): void {
  const r = wpn.getBoundingClientRect();
  const c = container.getBoundingClientRect();
  const g = h('div', { class: 'glint' });
  const m = new DOMMatrix(getComputedStyle(wpn).transform);
  const angle = Math.atan2(m.b, m.a) * 180 / Math.PI;
  Object.assign(g.style, { left: `${r.left - c.left + r.width / 2}px`, top: `${r.top - c.top + r.height / 2}px`, height: `${Math.max(r.height, r.width)}px`, transform: `translate(-50%,-50%) rotate(${angle}deg)` });
  container.appendChild(g);
  setTimeout(() => g.remove(), 900);
}
