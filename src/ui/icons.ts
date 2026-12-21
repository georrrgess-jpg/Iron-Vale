/**
 * Hand-built SVG icon set, Frostforge style: a solid body in the context colour (currentColor), a crisp midnight ink
 * outline, a cool light bevel on the upper facets (two-tone at any colour) and ink cut-outs for detail. Drawn on a
 * 32 px grid with 2 px padding so every glyph has the same visual weight at 20-28 px.
 */
const S = (body: string, vb = '0 0 32 32') =>
  `<svg viewBox="${vb}" xmlns="http://www.w3.org/2000/svg" fill="none" stroke-linejoin="round" stroke-linecap="round">${body}</svg>`;
const INK = '#0a1119';
/** body: context colour + ink outline */
const G = `fill="currentColor" stroke="${INK}" stroke-width="1.9"`;
/** bevel: a translucent cool-white facet that reads as a lit edge on any body colour */
const L = 'fill="#eaf7ff" fill-opacity=".38" stroke="none"';
/** cut-out detail in ink */
const K = `fill="${INK}" stroke="none"`;
/** ink line detail */
const D = `stroke="${INK}" stroke-width="1.9"`;

export const ICONS = {
  home: S(`<path ${G} d="M4 28V12.5L8 9V5h4v2l4-3.5L28 12.5V28h-8.5v-6.2a3.5 3.5 0 0 0-7 0V28z"/><path ${L} d="M5.8 13.4 16 5.6l1.8 1.4L7.6 15v11H5.8z"/><path ${D} d="M9 17v2.6M23 17v2.6"/>`),
  campaign: S(`<path ${G} d="M3 7.5 10.5 5l11 3L29 5.5v19.5l-7.5 2.5-11-3L3 26.5z"/><path ${L} d="M4.8 8.8 10.5 7v2.6L4.8 11.4z"/><path ${D} d="M10.5 5v19.5M21.5 8v19.5"/><path stroke="${INK}" stroke-width="1.6" stroke-dasharray="1.6 2.2" d="M6 21c2-1 3.5-3.6 6.4-3.6s3 1.6 4.6.6"/><path fill="#ff8a4c" stroke="${INK}" stroke-width="1.6" d="M24 19.5c-2.6-2.6-3.8-4.4-3.8-6.2a3.8 3.8 0 0 1 7.6 0c0 1.8-1.2 3.6-3.8 6.2z"/><circle cx="24" cy="13.3" r="1.3" ${K}/>`),
  heroes: S(`<path ${G} d="M6.5 28V15a9.5 9.5 0 0 1 19 0v13h-4.5l-1.6-3h-6.8L11 28z"/><path ${L} d="M8.4 15A7.6 7.6 0 0 1 14 7.7v2.2A5.6 5.6 0 0 0 10.3 15z"/><rect x="8.5" y="13.2" width="15" height="3.8" rx="1.2" ${K}/><path ${D} d="M16 17v5"/><path fill="#62d8ff" stroke="${INK}" stroke-width="1.6" d="M16 2.5c2.4 1.4 3.4 3 3.2 5.6H12.8C12.6 5.5 13.6 3.9 16 2.5z"/>`),
  collection: S(`<rect ${G} x="4.5" y="7.5" width="13" height="19" rx="1.5" transform="rotate(-10 11 17)"/><rect ${G} x="14.5" y="5" width="13" height="19" rx="1.5" transform="rotate(8 21 14.5)"/><path ${L} transform="rotate(8 21 14.5)" d="M16.3 7h9.4v2H16.3z"/><path fill="#62d8ff" stroke="${INK}" stroke-width="1.4" transform="rotate(8 21 14.5)" d="m21 11.5 2.6 3-2.6 3-2.6-3z"/>`),
  gear: S(`<path ${G} d="M13.6 2.8h4.8l.8 3.6 2.6 1.1 3.1-2 3.4 3.4-2 3.1 1.1 2.6 3.6.8v4.8l-3.6.8-1.1 2.6 2 3.1-3.4 3.4-3.1-2-2.6 1.1-.8 3.6h-4.8l-.8-3.6-2.6-1.1-3.1 2-3.4-3.4 2-3.1-1.1-2.6-3.6-.8v-4.8l3.6-.8 1.1-2.6-2-3.1 3.4-3.4 3.1 2 2.6-1.1z"/><path ${L} d="M14.8 4.6h2.4l.6 2.8-3.6 1.4-2-.6z"/><circle cx="16" cy="16" r="5.2" fill="${INK}"/><circle cx="16" cy="16" r="2.4" fill="#62d8ff"/>`),
  pause: S(`<rect ${G} x="7.5" y="5.5" width="6.5" height="21" rx="1.2"/><rect ${G} x="18" y="5.5" width="6.5" height="21" rx="1.2"/><path ${L} d="M9.2 7.2h3v8h-3zM19.7 7.2h3v8h-3z"/>`),
  shield: S(`<path ${G} d="M16 2.8 4.5 7v8.4c0 7 4.8 11.8 11.5 14 6.7-2.2 11.5-7 11.5-14V7z"/><path ${L} d="M16 5.2v22c-5.5-2-9.4-6.2-9.4-12V8.4z"/><path ${D} d="M16 5.5v21.5" stroke-opacity=".5"/>`),
  swords: S(`<path ${G} d="M4.5 4.5h3.2l12.5 12.5-2.4 2.4L5.3 7z"/><path ${G} d="M27.5 4.5h-3.2L11.8 17l2.4 2.4L26.7 7z"/><path ${G} d="m8 20.2 3.8 3.8-2.6 2.6-1.2-.4-2 2-2.2-2.2 2-2-.4-1.2zM24 20.2 20.2 24l2.6 2.6 1.2-.4 2 2 2.2-2.2-2-2 .4-1.2z"/><path ${L} d="M6.5 5.8 18 17.3l-.8.8L5.8 6.6zM25.5 5.8 14 17.3l.8.8L26.2 6.6z"/>`),
  sound: S(`<path ${G} d="M4 12h6l7.5-6.5v21L10 20H4z"/><path ${L} d="M5.6 13.6h4.8l5.4-4.7v3.4L10.4 16H5.6z"/><path d="M21.5 11c2.2 2.4 2.2 7.6 0 10M25.5 7.5c4.4 4.6 4.4 12.4 0 17" stroke="currentColor" stroke-width="2.6"/>`),
  haptics: S(`<rect ${G} x="10" y="3.5" width="12" height="25" rx="2.5"/><path ${L} d="M11.8 5.4h8.4v4H11.8z"/><path ${D} d="M14 25h4"/><path d="M5 11v10M27 11v10" stroke="currentColor" stroke-width="2.6"/>`),
  lock: S(`<path d="M10 14.5V10a6 6 0 0 1 12 0v4.5" stroke="${INK}" stroke-width="5.4"/><path d="M10 14.5V10a6 6 0 0 1 12 0v4.5" stroke="currentColor" stroke-width="2.6"/><path ${G} d="M6.5 14.5h19v11.2l-2.8 2.8H9.3l-2.8-2.8z"/><path ${L} d="M8.3 16.3h15.4v2.4H8.3z"/><path ${K} d="M16 19a2 2 0 0 1 1.1 3.7v2.8h-2.2v-2.8A2 2 0 0 1 16 19z"/>`),
  check: S(`<path d="M6.5 16.5 13 23 25.5 9.5" stroke="${INK}" stroke-width="7"/><path d="M6.5 16.5 13 23 25.5 9.5" stroke="#f2fbff" stroke-width="3.8"/>`),
  star: S(`<path ${G} d="m16 2.6 4.1 8.6 9.4 1.2-6.9 6.5 1.8 9.3L16 23.6l-8.4 4.6 1.8-9.3-6.9-6.5 9.4-1.2z"/><path ${L} d="m16 5.6 3 6.4 6.4.8L16 16z"/>`),
  chest: S(`<path ${G} d="M4 14.5c0-6 4.8-9.5 12-9.5s12 3.5 12 9.5z"/><path ${G} d="M4 14.5h24v11.8l-1.7 1.7H5.7L4 26.3z"/><path ${L} d="M6 13c.6-3.6 4.4-6 10-6v6z"/><path ${D} d="M4 19h24"/><path fill="#62d8ff" stroke="${INK}" stroke-width="1.6" d="M13.4 12.5h5.2v6.2L16 21.2l-2.6-2.5z"/>`),
  back: S(`<path ${G} d="M20.5 3.5 8 16l12.5 12.5 3.4-3.4L14.8 16l9.1-9.1z"/><path ${L} d="M20.5 5.9 22 7.4 13.4 16l-1.5-1.5z"/>`),
  info: S(`<path ${G} d="M16 3.5 26.8 9.8v12.4L16 28.5 5.2 22.2V9.8z"/><path ${L} d="M16 5.6 7 10.8v2.2L16 7.8z"/><path d="M16 14.5v8M16 10v.4" stroke="${INK}" stroke-width="3.2"/>`),
  skull: S(`<path ${G} d="M16 3.5c-7 0-11 4.9-11 11 0 4 2 6.4 4 7.4v4.6h14v-4.6c2-1 4-3.4 4-7.4 0-6.1-4-11-11-11z"/><path ${L} d="M7 13c.4-4.4 3.6-7.4 9-7.6v2.2c-4 .2-6.6 2.4-7 5.4z"/><path ${K} d="M8.8 14.2h5.4l-.6 3.8-3.6.4zM23.2 14.2h-5.4l.6 3.8 3.6.4zM16 19.5l1.6 2.6h-3.2z"/><path ${D} d="M13 26.5v-2.4M19 26.5v-2.4"/>`),
  heart: S(`<path ${G} d="M16 27.5S3.8 20.4 3.8 11.2A6.2 6.2 0 0 1 16 9a6.2 6.2 0 0 1 12.2 2.2c0 9.2-12.2 16.3-12.2 16.3z"/><path ${L} d="M6 11.2a4 4 0 0 1 6.6-3l-1.4 1.6A2 2 0 0 0 8 11.4z"/>`),
  bolt: S(`<path ${G} d="M18.5 2.5 5.5 18.5h8.2L11.5 29.5l14.8-16.8h-8.6z"/><path ${L} d="M17 6.4 9.2 16.4h3.2z"/>`),
  thorn: S(`<path ${G} d="m16 2.5 3.2 9.2 9.3-3-6.2 7.3 6.2 7.3-9.3-3L16 29.5l-3.2-9.2-9.3 3 6.2-7.3-6.2-7.3 9.3 3z"/><path ${L} d="m16 6.6 1.8 5.7-1.8 3.7z"/><circle cx="16" cy="16" r="2.2" ${K}/>`),
  eye: S(`<path ${G} d="M2.8 16S8 7 16 7s13.2 9 13.2 9S24 25 16 25 2.8 16 2.8 16z"/><path ${L} d="M5.4 15.2C7.4 12.4 11 9 16 9v2.2c-4 0-7 2.6-8.4 4z"/><circle cx="16" cy="16" r="5" fill="${INK}"/><circle cx="16" cy="16" r="2.4" fill="#62d8ff"/>`),
  close: S(`<path d="M8 8l16 16M24 8 8 24" stroke="${INK}" stroke-width="6.4"/><path d="M8 8l16 16M24 8 8 24" stroke="currentColor" stroke-width="3.4"/>`),
  dice: S(`<path ${G} d="M8 4.5h16l3.5 3.5v16L24 27.5H8L4.5 24V8z"/><path ${L} d="M8.6 6.4h14.8l1.6 1.6H7z"/><g ${K}><circle cx="11" cy="11" r="2"/><circle cx="21" cy="21" r="2"/><circle cx="16" cy="16" r="2"/></g>`),
  hourglass: S(`<path ${G} d="M7.5 3.5h17v3.5c0 4.4-5.2 6.4-5.2 9s5.2 4.6 5.2 9v3.5h-17V25c0-4.4 5.2-6.4 5.2-9S7.5 11.4 7.5 7z"/><path ${L} d="M9.5 5.4h13v1.6h-13z"/><path fill="#ff8a4c" stroke="none" d="M11.4 25.6c.6-2.4 3-3.6 4.6-4.6 1.6 1 4 2.2 4.6 4.6z"/>`),
};
export type IconName = keyof typeof ICONS;
