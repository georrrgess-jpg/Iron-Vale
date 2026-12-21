/**
 * Belfry art: hand-built SVG glyphs for boons and map nodes (gold fill, dark plum outline, like ui/icons.ts).
 * No raster: every icon is a few paths, tinted by `currentColor`.
 */
const S = (body: string) =>
  `<svg viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg" fill="none" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">${body}</svg>`;
const G = 'fill="currentColor" stroke="#17222f" stroke-width="2"';
const L = 'stroke="#17222f" stroke-width="2"';
const D = 'fill="#17222f"';

export const BOON_ICON: Record<string, string> = {
  whetstone: S(`<path ${G} d="M6 20 18 6l8 6-12 14z"/><path ${L} d="M12 16l6 4M4 8l3 2M9 4l1 3"/>`),
  cleaver: S(`<path ${G} d="M5 7h16l3 10H9z"/><path ${G} d="M21 12l7 9-3 3-7-9"/><circle cx="9" cy="11" r="1.6" ${D}/>`),
  opener: S(`<path ${G} d="M16 2l3 5v13h-6V7z"/><path ${G} d="M10 20h12v3H10z"/><path ${G} d="M14 23h4v7h-4z"/><path ${L} d="M25 6v6M22 9h6"/>`),
  chisel: S(`<path ${G} d="M13 3h6v14h-6z"/><path ${G} d="M12 17h8l-2 12h-4z"/><path ${L} d="M5 26l4-3M27 26l-4-3M16 31v-1"/>`),
  headsman: S(`<path ${G} d="M14 4h4v25h-4z"/><path ${G} d="M18 5c7 0 11 4 11 10-4-2-7-2-11 0z"/><path ${G} d="M14 5C7 5 3 9 3 15c4-2 7-2 11 0z"/>`),
  landslide: S(`<path ${G} d="M3 28 13 10l5 8 3-4 8 14z"/><circle cx="23" cy="6" r="3" ${G}/><circle cx="27" cy="13" r="2" ${G}/>`),
  buckler: S(`<circle cx="16" cy="16" r="12" ${G}/><circle cx="16" cy="16" r="4" ${D}/><path ${L} d="M16 4v6M16 22v6M4 16h6M22 16h6"/>`),
  hauberk: S(`<path ${G} d="M9 4h14l5 7-4 3v15H8V14l-4-3z"/><path ${L} d="M12 12h8M12 17h8M12 22h8" stroke-dasharray="2 2"/>`),
  palisade: S(`<g ${G}><path d="M5 10l3-6 3 6v18H5z"/><path d="M13 10l3-6 3 6v18h-6z"/><path d="M21 10l3-6 3 6v18h-6z"/></g><path ${L} d="M3 16h26M3 23h26"/>`),
  poultice: S(`<path ${G} d="M9 9h14v3l3 3v13H6V15l3-3z"/><path ${G} d="M11 4h10v5H11z"/><path d="M14 17h4v3h3v4h-3v3h-4v-3h-3v-4h3z" ${D}/>`),
  parry: S(`<path ${G} d="M4 26 22 8l3-4 3 3-4 3L6 28z"/><path ${G} d="M28 26 10 8 7 4 4 7l4 3 18 18z"/><circle cx="16" cy="16" r="3" fill="#e6f6ff" stroke="#17222f" stroke-width="1.5"/>`),
  bastion: S(`<path ${G} d="M7 29V10h3V6h3v4h6V6h3v4h3v19z"/><path d="M14 29v-7a2 2 0 0 1 4 0v7z" ${D}/><path ${L} d="M7 15h18"/>`),
  tuning: S(`<path ${G} d="M10 3h4v14a2 2 0 0 0 4 0V3h4v14a6 6 0 0 1-4 5.7V30h-4v-7.3A6 6 0 0 1 10 17z"/><path stroke="currentColor" stroke-width="2" d="M3 8c-1 3-1 6 0 9M29 8c1 3 1 6 0 9"/>`),
  clapper: S(`<path ${G} d="M16 4c-6 0-8 5-8 11v5l-3 4h22l-3-4v-5c0-6-2-11-8-11z"/><circle cx="16" cy="26" r="3" ${G}/><path ${L} d="M16 2v2"/>`),
  chime: S(`<path ${G} d="M13 5c-4 0-6 4-6 8v4l-2 3h16l-2-3v-4c0-4-2-8-6-8z"/><path ${G} d="M24 17c2-3 6-2 6 1 0 3-6 7-6 7s-6-4-6-7c0-3 4-4 6-1z"/><circle cx="13" cy="23" r="2.4" ${G}/>`),
  metronome: S(`<path ${G} d="M11 4h10l6 25H5z"/><path ${L} d="M16 25 23 8"/><circle cx="21" cy="13" r="2.4" ${G}/><path ${L} d="M9 25h14"/>`),
  peal: S(`<path ${G} d="M16 5c-6 0-8 5-8 10v5l-3 4h22l-3-4v-5c0-5-2-10-8-10z"/><circle cx="16" cy="27" r="2.6" ${G}/><path stroke="currentColor" stroke-width="2.4" d="M3 10c-2 4-2 8 0 12M29 10c2 4 2 8 0 12"/>`),
  flask: S(`<path ${G} d="M12 3h8v3h-1v6l7 11c2 3 0 6-3 6H9c-3 0-5-3-3-6l7-11V6h-1z"/><path d="M8 22h16l1 2c1 2 0 3-2 3H9c-2 0-3-1-2-3z" fill="#ff7a8a" opacity=".85"/>`),
  oath: S(`<path ${G} d="M16 3c4 7 9 12 9 18a9 9 0 0 1-18 0c0-6 5-11 9-18z"/><path d="M12 21a4 4 0 0 0 4 4" stroke="#fff3d9" stroke-width="2"/>`),
  razor: S(`<path ${G} d="M4 22 22 4l6 6-18 18z"/><path ${L} d="M10 16l6 6M15 11l6 6"/><path d="M22 4l6 6" stroke="#fff3d9" stroke-width="2"/>`),
};

export const NODE_ICON: Record<'fight' | 'elite' | 'boss' | 'rest' | 'treasure', string> = {
  fight: S(`<g ${G}><path d="M5 5l13 13-2 2L3 7V5z"/><path d="M27 5 14 18l2 2L29 7V5z"/><path d="M8 21l3 3-3 3-3-3z"/><path d="M24 21l-3 3 3 3 3-3z"/></g>`),
  elite: S(`<path ${G} d="M6 3l5 7h10l5-7 1 10c1 2 1 5 0 7-1 4-5 7-11 7S6 24 5 20c-1-2-1-5 0-7z"/><circle cx="12" cy="17" r="2.6" ${D}/><circle cx="20" cy="17" r="2.6" ${D}/><path d="M14 24h4" ${L}/>`),
  boss: S(`<path ${G} d="M16 6c-6 0-8 5-8 10v4l-3 4h22l-3-4v-4c0-5-2-10-8-10z"/><path ${G} d="M10 6 8 1l5 3 3-3 3 3 5-3-2 5z"/><circle cx="16" cy="27" r="2.6" ${G}/>`),
  rest: S(`<path ${G} d="M16 3c2 5 7 7 7 13a7 7 0 0 1-14 0c0-3 2-5 3-6 0 3 2 4 3 4-1-4 0-8 1-11z"/><path ${G} d="M4 26l24-4 1 3-24 4zM28 26 4 22l-1 3 24 4z"/>`),
  treasure: S(`<path ${G} d="M4 13h24v14H4z"/><path ${G} d="M4 13c0-5 5-8 12-8s12 3 12 8z"/><path ${G} d="M13 15h6v6h-6z"/><path ${L} d="M4 18h9M19 18h9"/>`),
};

export const TOLL_ICON = S(`<path ${G} d="M16 4c-6 0-8 5-8 10v5l-3 4h22l-3-4v-5c0-5-2-10-8-10z"/><circle cx="16" cy="26" r="3" ${G}/>`);
export const CROWN_ICON = S(`<path ${G} d="M4 24 3 9l7 6 6-9 6 9 7-6-1 15z"/><path ${G} d="M4 24h24v4H4z"/>`);
