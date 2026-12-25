/**
 * Living light for the mythic weapons (Starfall, Auroracleave): an aurora that climbs through the blade, cut to the
 * sprite's own shape by a mask, and three star motes. Transform and opacity only, so the compositor does all of it;
 * it stops off screen and is a still, softly lit picture under reduced motion (css/mythic.css).
 */
import './css/mythic.css';
import { h } from './dom';
import { img } from '../game/assets';
import { WEAPON_ART } from './rig_data';

export const isMythicArt = (id: string): boolean => !!WEAPON_ART[id]?.main.myth;

let io: IntersectionObserver | null = null;
function whileVisible(el: HTMLElement): void {
  if (!('IntersectionObserver' in window)) { el.classList.add('on'); return; }
  io ??= new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (e.target.isConnected) e.target.classList.toggle('on', e.isIntersecting);
      else io?.unobserve(e.target);
    }
  });
  io.observe(el);
}

/** The light layer for a weapon sprite; it fills its box, which must match the sprite's box. `size` is the long side in px. */
export function mythicLight(key: string, size: number): HTMLElement {
  const m = `url("${img(key)}")`;
  const band = h('i', { class: 'myth-band' }, h('b'));
  band.style.setProperty('-webkit-mask-image', m);
  band.style.setProperty('mask-image', m);
  const el = h('span', { class: `myth-fx ${key}`, 'aria-hidden': 'true', style: `--ms:${Math.max(5, Math.min(18, size * 0.07)).toFixed(1)}px` }, band);
  // tiny icons keep the painted stars only
  if (size >= 56) el.append(h('i', { class: 'myth-star a' }), h('i', { class: 'myth-star b' }), h('i', { class: 'myth-star c' }));
  whileVisible(el);
  return el;
}
