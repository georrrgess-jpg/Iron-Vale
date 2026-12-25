/**
 * The four element glyphs (Frost, Ember, Storm, Ward) as small self-coloured SVGs. They share one silhouette each with
 * the sigils embossed on the board's gem blocks, so a meter, a weakness tag and a tile read as the same thing.
 * Drawn on the 32 px icon grid of `icons.ts`: ink outline, element-coloured body, one lit facet. Legible from 12 px.
 */
import { svg } from './dom';

export type ElementKey = 'frost' | 'ember' | 'storm' | 'ward';
/** tile colour id (1..4) -> element; index 0 is unused */
export const ELEMENT_BY_COLOR: readonly (ElementKey | null)[] = [null, 'frost', 'ember', 'storm', 'ward'];
/** Element palette: `hi` lit edge, `face` body, `lo` shade, `ink` outline tint, `rgb` for rgba() glows. */
export const ELEMENT_COLOR: Record<ElementKey, { hi: string; face: string; lo: string; ink: string; rgb: string }> = {
  frost: { hi: '#e4fcff', face: '#4fe3ff', lo: '#12a5d6', ink: '#04222f', rgb: '79,227,255' },
  ember: { hi: '#ffd9b8', face: '#ff4b2b', lo: '#c4160f', ink: '#2c0505', rgb: '255,75,43' },
  storm: { hi: '#fff1c2', face: '#ffb01f', lo: '#e07a00', ink: '#2b1500', rgb: '255,176,31' },
  ward: { hi: '#c9dcff', face: '#3f74ff', lo: '#1a3fd0', ink: '#050c30', rgb: '63,116,255' },
};
export const ELEMENT_NAME: Record<ElementKey, string> = { frost: 'Frost', ember: 'Ember', storm: 'Storm', ward: 'Ward' };

const body = (id: ElementKey): string => {
  const c = ELEMENT_COLOR[id];
  const out = `stroke="${c.ink}" stroke-width="2.4"`;
  switch (id) {
    case 'frost': {
      const arm = 'M16 3.2v25.6M12.4 6.6 16 10l3.6-3.4M12.4 25.4 16 22l3.6 3.4';
      const arms = [0, 60, 120].map((a) => `<path d="${arm}" transform="rotate(${a} 16 16)"/>`).join('');
      return `<g stroke="${c.ink}" stroke-width="6.6">${arms}</g><g stroke="${c.face}" stroke-width="3.1">${arms}</g>`
        + `<path fill="${c.hi}" stroke="none" d="m16 11.6 3.8 2.2v4.4L16 20.4l-3.8-2.2v-4.4z"/>`;
    }
    case 'ember':
      return `<path fill="${c.face}" ${out} d="M17 2.6c1 4.6 8.8 8.4 8.8 16.2A9.8 9.8 0 0 1 16 29.2a9.8 9.8 0 0 1-9.8-10.2c0-3.9 1.9-6.5 3.8-8.5.3 2.1 1 3.3 2.3 4.1C12 10 13.6 5.8 17 2.6z"/>`
        + `<path fill="${c.hi}" stroke="none" d="M16.6 14.2c.6 2.6 4.2 4 4.2 7.9a4.8 4.8 0 0 1-9.6.1c0-2.1 1-3.3 2-4.3.3 1 .7 1.5 1.4 1.9-.2-2.2.6-4.3 2-5.6z"/>`;
    case 'storm':
      return `<path fill="${c.face}" ${out} d="M19.6 2.4 5.4 18.2h8.2L11 29.8l15.6-17h-8.8z"/>`
        + `<path fill="${c.hi}" stroke="none" d="M17 6.6 8.7 16.2h4.1zM22.8 14.4h-3.6l-4.3 9z" fill-opacity=".85"/>`;
    case 'ward':
      return `<path fill="${c.face}" ${out} d="M16 2.6 4.6 6.8v8.6c0 7 4.8 11.9 11.4 14.2 6.6-2.3 11.4-7.2 11.4-14.2V6.8z"/>`
        + `<path fill="${c.hi}" stroke="none" d="M16 7.2 9 9.8v5.6c0 4.5 2.9 7.7 7 9.5z"/><path fill="${c.lo}" stroke="none" d="m16 7.2 7 2.6v5.6c0 4.5-2.9 7.7-7 9.5z"/>`;
  }
};

const cache = new Map<ElementKey, string>();
const key = (id: ElementKey | 1 | 2 | 3 | 4 | number): ElementKey => (typeof id === 'number' ? ELEMENT_BY_COLOR[id] ?? 'frost' : id);

/** Raw SVG markup of an element glyph (no size: it fills its box). */
export function elementSvg(id: ElementKey | number): string {
  const k = key(id);
  let s = cache.get(k);
  if (!s) {
    s = `<svg viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg" fill="none" stroke-linejoin="round" stroke-linecap="round">${body(k)}</svg>`;
    cache.set(k, s);
  }
  return s;
}

/** The glyph as an inline element, `size` CSS px square. Decorative by default: pass a label to expose it to readers. */
export function elementIcon(id: ElementKey | number, size = 16, label?: string): HTMLSpanElement {
  const k = key(id);
  const el = svg(elementSvg(k), `el-ico el-${k}`);
  el.style.width = el.style.height = `${size}px`;
  el.style.flex = 'none';
  const s = el.firstElementChild as SVGElement | null;
  if (s) { s.setAttribute('width', '100%'); s.setAttribute('height', '100%'); }
  if (label) { el.setAttribute('role', 'img'); el.setAttribute('aria-label', label); } else el.setAttribute('aria-hidden', 'true');
  return el;
}
