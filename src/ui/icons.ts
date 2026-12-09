/** Hand-built SVG icon set: gold fill, dark plum outline — matches the gilded UI trim. */
const S = (body: string, vb = '0 0 32 32') =>
  `<svg viewBox="${vb}" xmlns="http://www.w3.org/2000/svg" fill="none" stroke-linejoin="round" stroke-linecap="round">${body}</svg>`;
const G = 'fill="currentColor" stroke="#2a1630" stroke-width="2"';

export const ICONS = {
  home: S(`<path ${G} d="M4 15 16 4l12 11h-3v12h-7v-7h-4v7H7V15z"/>`),
  campaign: S(`<g ${G}><path d="M6 4l15 15-3 3L3 7V4z"/><path d="M26 4l-15 15 3 3L29 7V4z"/><path d="M8 20l4 4-3 4-4-4z"/><path d="M24 20l-4 4 3 4 4-4z"/></g>`),
  heroes: S(`<path ${G} d="M16 3c-6 0-10 4-10 11v9l4 5h12l4-5v-9c0-7-4-11-10-11z"/><path d="M9 15h14v3H9z" fill="#2a1630"/><path d="M16 3v24" stroke="#2a1630" stroke-width="2"/>`),
  collection: S(`<g ${G}><rect x="4" y="8" width="14" height="20" rx="2" transform="rotate(-10 11 18)"/><rect x="14" y="5" width="14" height="20" rx="2" transform="rotate(8 21 15)"/></g>`),
  gear: S(`<path ${G} d="M14 3h4l1 4 3 1 3-2 3 3-2 3 1 3 4 1v4l-4 1-1 3 2 3-3 3-3-2-3 1-1 4h-4l-1-4-3-1-3 2-3-3 2-3-1-3-4-1v-4l4-1 1-3-2-3 3-3 3 2 3-1z"/><circle cx="16" cy="16" r="4" fill="#2a1630"/>`),
  pause: S(`<g ${G}><rect x="8" y="6" width="6" height="20" rx="1.5"/><rect x="18" y="6" width="6" height="20" rx="1.5"/></g>`),
  shield: S(`<path ${G} d="M16 3 5 7v8c0 7 5 12 11 14 6-2 11-7 11-14V7z"/><path d="M16 7v18" stroke="#2a1630" stroke-width="1.5" opacity=".5"/>`),
  swords: S(`<g ${G}><path d="M5 5l13 13-2 2L3 7V5z"/><path d="M27 5 14 18l2 2L29 7V5z"/><path d="M8 21l3 3-3 3-3-3z"/><path d="M24 21l-3 3 3 3 3-3z"/></g>`),
  sound: S(`<path ${G} d="M4 12h6l7-6v20l-7-6H4z"/><path d="M21 11c2 2 2 8 0 10M25 8c4 4 4 12 0 16" stroke="currentColor" stroke-width="2.5"/>`),
  haptics: S(`<rect ${G} x="10" y="4" width="12" height="24" rx="3"/><path d="M5 11v10M27 11v10" stroke="currentColor" stroke-width="2.5"/>`),
  lock: S(`<path d="M10 14V10a6 6 0 0 1 12 0v4" stroke="currentColor" stroke-width="3"/><rect ${G} x="7" y="14" width="18" height="14" rx="3"/>`),
  check: S(`<path d="M7 16l6 6 12-13" stroke="#fff3d9" stroke-width="4"/>`),
  star: S(`<path ${G} d="M16 3l4 8.5 9 1.2-6.6 6.2 1.7 9L16 23.5 7.9 28l1.7-9L3 12.7l9-1.2z"/>`),
  chest: S(`<g ${G}><path d="M4 14c0-6 5-9 12-9s12 3 12 9z"/><rect x="4" y="14" width="24" height="13" rx="2"/></g><rect x="13" y="12" width="6" height="8" rx="1" fill="#2a1630"/>`),
  back: S(`<path ${G} d="M20 4 8 16l12 12 3-3-9-9 9-9z"/>`),
  info: S(`<circle ${G} cx="16" cy="16" r="12"/><path d="M16 14v8M16 10v.5" stroke="#2a1630" stroke-width="3"/>`),
  skull: S(`<path ${G} d="M16 4C9 4 5 9 5 15c0 4 2 6 4 7v4h14v-4c2-1 4-3 4-7 0-6-4-11-11-11z"/><circle cx="12" cy="15" r="2.5" fill="#2a1630"/><circle cx="20" cy="15" r="2.5" fill="#2a1630"/>`),
  heart: S(`<path ${G} d="M16 27S4 20 4 11a6 6 0 0 1 12-2 6 6 0 0 1 12 2c0 9-12 16-12 16z"/>`),
  bolt: S(`<path ${G} d="M18 3 6 18h8l-2 11 12-15h-8z"/>`),
  thorn: S(`<path ${G} d="M16 3l3 9 9-3-6 7 6 7-9-3-3 9-3-9-9 3 6-7-6-7 9 3z"/>`),
  eye: S(`<path ${G} d="M3 16s5-9 13-9 13 9 13 9-5 9-13 9S3 16 3 16z"/><circle cx="16" cy="16" r="4" fill="#2a1630"/>`),
  close: S(`<path d="M8 8l16 16M24 8 8 24" stroke="currentColor" stroke-width="4"/>`),
  dice: S(`<rect ${G} x="5" y="5" width="22" height="22" rx="4"/><g fill="#2a1630"><circle cx="11" cy="11" r="2"/><circle cx="21" cy="21" r="2"/><circle cx="16" cy="16" r="2"/></g>`),
  hourglass: S(`<path ${G} d="M8 4h16v3c0 4-5 6-5 9s5 5 5 9v3H8v-3c0-4 5-6 5-9s-5-5-5-9z"/>`),
};
export type IconName = keyof typeof ICONS;
