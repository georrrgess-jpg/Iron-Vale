/**
 * Rune art: a carved glyph inlaid with glow on a rune stone. The stone tells the rarity (each tier has its own cut and
 * setting), the inlay colour tells the element, the glyph tells the rune.
 *
 *   runeArt(id, rarity, size)       the whole rune (stone + glowing glyph) in a size x size box
 *   runeGlyph(id, size)             only the glyph, for chips and inline text
 *   runeSocketArt(size, locked)     an empty socket (where a rune can go)
 *
 * `id` is a glyph id (RUNE_GLYPHS) or a rune id: 'ember_pyre', 'rune_pyre', 'pyre' all find the glyph `pyre`; an unknown
 * id falls back to the first glyph of the element named in it, so a new rune is never blank.
 */
import './css/rune_art.css';
import { h } from './dom';
import { img, has } from '../game/assets';
import type { Rarity } from '../core/types';

export type RuneElement = 'frost' | 'ember' | 'storm' | 'ward' | 'neutral';
interface Glyph { el: RuneElement; d: string; fill?: string }

/** 20 glyphs (one per rune in core/runes.ts) on a 48 x 48 grid: `d` = carved strokes, `fill` = solid carved shapes. */
export const RUNE_GLYPHS: Readonly<Record<string, Glyph>> = {
  // frost
  rime:     { el: 'frost', d: 'M24 7V41M9.5 15.5L38.5 32.5M38.5 15.5L9.5 32.5M19.5 10.5L24 15L28.5 10.5M19.5 37.5L24 33L28.5 37.5' },
  icicle:   { el: 'frost', d: 'M9 10H39M14 10L18 27L21 10M20 10L25 41L30 10M29 10L33 24L36 10' },
  glacier:  { el: 'frost', d: 'M24 7L38 24L24 41L10 24ZM24 7V24L10 24M24 24L38 24M24 24L24 41' },
  // ember
  cinder:   { el: 'ember', d: 'M25 7C27 15 36 19 36 29C36 36 31 41 24 41C17 41 12 36 12 29C12 24 15 21 17 17C18 21 20 22 21 22C22 17 22 12 25 7Z', fill: 'M24 26C26 29 28.5 31 28.5 34C28.5 37 26.5 38.5 24 38.5C21.5 38.5 19.5 37 19.5 34C19.5 31 22 29 24 26Z' },
  pyre:     { el: 'ember', d: 'M24 8L40 38H8ZM24 20V38M17 31L24 24L31 31' },
  wildfire: { el: 'ember', d: 'M10 22L24 8L38 22M10 32L24 18L38 32M10 42L24 28L38 42' },
  brand:    { el: 'ember', d: 'M24 6L32 16L24 26L16 16ZM24 26V42M12 28L24 34L36 28M16 42H32' },
  phoenix:  { el: 'ember', d: 'M24 18L16 7M24 18L32 7M24 18V30M24 30L6 12C5 24 10 32 18 34M24 30L42 12C43 24 38 32 30 34M18 34L24 43L30 34' },
  // storm
  bolt:     { el: 'storm', d: 'M29 6L13 26H23L19 42L36 20H26Z' },
  tempest:  { el: 'storm', d: 'M38 12H18L10 22L18 34H31L36 26L31 19H22L19 24L23 28' },
  thunder:  { el: 'storm', d: 'M10 9H38V20H10ZM24 20L17 30H27L20 42M33 25L30 32M15 25L12 32' },
  chain:    { el: 'storm', d: 'M18 7L28 13V23L18 29L8 23V13ZM30 19L40 25V35L30 41L20 35V25Z' },
  // ward
  aegis:    { el: 'ward', d: 'M24 7L38 12V24C38 33 31 38 24 42C17 38 10 33 10 24V12ZM24 14V34M16.5 22H31.5' },
  bulwark:  { el: 'ward', d: 'M10 9V18H38V9M17 9V14M24 9V18M31 9V14M13 18V40H35V18M20 40V31L24 27L28 31V40' },
  mend:     { el: 'ward', d: 'M24 40L10 26V16L17 10L24 17L31 10L38 16V26ZM24 21V32M18.5 26.5H29.5' },
  // neutral
  edge:     { el: 'neutral', d: 'M24 6L30 13V29H18V13ZM11 29H37M24 29V41M20 41H28' },
  fury:     { el: 'neutral', d: 'M12 8L19 40M22 8L27 40M32 8L36 40M10 18L16 14M34 34L40 30' },
  crown:    { el: 'neutral', d: 'M9 14L16 25L24 9L32 25L39 14L36 36H12ZM12 41H36' },
  prism:    { el: 'neutral', d: 'M24 6L40 36H8ZM24 6V24L8 36M24 24L40 36M14 42H34' },
  focus:    { el: 'neutral', d: 'M6 24L16 14H32L42 24L32 34H16ZM24 17L31 24L24 31L17 24ZM24 6V10M24 38V42' },
};
export const RUNE_GLYPH_IDS = Object.keys(RUNE_GLYPHS);
const FIRST: Record<RuneElement, string> = { frost: 'rime', ember: 'cinder', storm: 'bolt', ward: 'aegis', neutral: 'edge' };

export function runeGlyphId(id: string): string {
  if (RUNE_GLYPHS[id]) return id;
  for (const part of id.split(/[_\-:]/)) if (RUNE_GLYPHS[part]) return part;
  for (const el of Object.keys(FIRST) as RuneElement[]) if (id.includes(el)) return FIRST[el];
  return 'edge';
}
export function runeElement(id: string): RuneElement { return RUNE_GLYPHS[runeGlyphId(id)].el; }

function glyphSvg(id: string): string {
  const g = RUNE_GLYPHS[runeGlyphId(id)];
  const f = g.fill ? `<path class="rn-f" d="${g.fill}"/>` : '';
  // cut wall (dark, offset up-left), lit lower lip, wide bloom, colour, hot core
  return `<svg viewBox="0 0 48 48" aria-hidden="true"><g fill="none" stroke-linejoin="round" stroke-linecap="round">`
    + `<path class="rn-lip" d="${g.d}"/><path class="rn-cut" d="${g.d}"/><path class="rn-bloom" d="${g.d}"/><path class="rn-ink" d="${g.d}"/><path class="rn-core" d="${g.d}"/></g>${f}</svg>`;
}

export function runeGlyph(id: string, size: number): HTMLElement {
  return h('span', { class: `rn-g rn-solo el-${runeElement(id)}`, style: { width: `${size}px`, height: `${size}px` }, html: glyphSvg(id) });
}

const STONE: Record<Rarity, string> = {
  common: '<path d="M30 8L64 5L88 20L94 54L82 85L50 95L17 87L5 56L10 24Z" fill="#5d6b7e"/><path d="M30 8L64 5L88 20L78 28L58 17L32 19L19 32L10 24Z" fill="#93a2b5"/><path d="M94 54L82 85L50 95L17 87L25 77L50 83L73 76L83 53Z" fill="#364152"/>',
  rare: '<path d="M28 5H72L95 28V72L72 95H28L5 72V28Z" fill="#2b5c97"/><path d="M28 5H72L95 28L84 33L67 16H33L16 33L5 28Z" fill="#8cc4ff"/><path d="M95 72L72 95H28L5 72L16 67L33 84H67L84 67Z" fill="#143459"/><path d="M33 16H67L84 33V67L67 84H33L16 67V33Z" fill="#3a4c66"/>',
  epic: '<path d="M50 3L91 26V74L50 97L9 74V26Z" fill="#6a34b4"/><path d="M50 3L91 26L80 32L50 15L20 32L9 26Z" fill="#d3a6ff"/><path d="M91 74L50 97L9 74L20 68L50 85L80 68Z" fill="#34146a"/><path d="M50 15L80 32V68L50 85L20 68V32Z" fill="#3b3158"/>',
  legendary: '<path d="M50 2L62 14H84V36L98 50L84 64V86H62L50 98L38 86H16V64L2 50L16 36V14H38Z" fill="#c9761a"/><path d="M50 2L62 14H84V36L74 38L66 24H34L26 38L16 36V14H38Z" fill="#ffd48c"/><path d="M84 64V86H62L50 98L38 86H16V64L27 62L36 76H64L73 62Z" fill="#6f3a08"/><path d="M34 24H66L76 38V62L66 76H34L24 62V38Z" fill="#4a3324"/>',
  mythic: '<path d="M50 0L63 20L87 13L80 37L100 50L80 63L87 87L63 80L50 100L37 80L13 87L20 63L0 50L20 37L13 13L37 20Z" fill="#c21d4d"/><path d="M50 0L63 20L87 13L80 37L70 40L50 22L30 40L20 37L13 13L37 20Z" fill="#7ff0ff"/><path d="M50 22L70 40L78 50L70 60L50 78L30 60L22 50L30 40Z" fill="#182a45"/>',
};
const stoneUri = (r: Rarity): string => has('rune_' + r) ? img('rune_' + r)
  : `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${STONE[r]}</svg>`)}`;

/** The whole rune: rendered stone + glowing glyph, in a size x size box. */
export function runeArt(id: string, rarity: Rarity, size: number): HTMLElement {
  const box = h('span', { class: `rn rn-${rarity} el-${runeElement(id)}`, style: { width: `${size}px`, height: `${size}px` } });
  box.append(
    h('img', { class: 'rn-stone', src: stoneUri(rarity), alt: '', draggable: 'false' }),
    h('span', { class: 'rn-g', html: glyphSvg(id) }),
  );
  if (rarity === 'mythic') box.append(h('i', { class: 'rn-foil' }));
  return box;
}

/** An empty socket: a dark carved recess, with a plus or (locked) nothing but the recess. */
export function runeSocketArt(size: number, locked = false): HTMLElement {
  return h('span', { class: 'rn-socket' + (locked ? ' locked' : ''), style: { width: `${size}px`, height: `${size}px` }, 'aria-hidden': 'true',
    html: `<svg viewBox="0 0 100 100"><path d="M30 7H70L93 30V70L70 93H30L7 70V30Z" fill="#0a101b" stroke="#33496a" stroke-width="4"/><path d="M34 17H66L83 34V66L66 83H34L17 66V34Z" fill="none" stroke="#1c293c" stroke-width="3"/><path d="M30 7H70L93 30" fill="none" stroke="#02050a" stroke-width="4"/>${locked ? '' : '<path d="M50 34V66M34 50H66" stroke="#62d8ff" stroke-width="7" stroke-linecap="round" opacity=".85"/>'}${locked ? '<path d="M41 48V41a9 9 0 0 1 18 0v7" fill="none" stroke="#7f9ab8" stroke-width="5"/><path d="M36 48h28v20H36z" fill="#7f9ab8"/>' : ''}</svg>` });
}
