/**
 * The rendered UI kit (scripts/blender/ui_icons.py, ui_emblems.py, packed by ui_pack.py) and how it reaches the page.
 *
 * All small icons share one atlas, `ui_kit` (6 columns of 96 px cells). One injected stylesheet points existing markup at its
 * cell, so screens keep building the same elements (`.coin`, `ICONS.*`, the nav icons): the crisp SVG shows until the atlas
 * has decoded, then `html.ui-on` swaps the picture in place. Nothing changes size, so nothing reflows.
 * League crests (`lg_*`) and mastery medallions (`ms_*`) are separate files; their SVG builders embed them (`artTag`).
 * Glyphs under about 22 px stay SVG: at that size a drawn shape is crisper than a scaled render.
 */
import { has, img } from '../game/assets';

/** Atlas order: must match KIT in scripts/blender/ui_pack.py. */
export const KIT = [
  'token', 'xp', 'glory', 'star_on', 'star_off', 'level', 'gift', 'settings', 'belfry', 'grounds', 'challenge', 'feats', 'contract', 'today', 'key', 'lock',
  'nav_home', 'nav_campaign', 'nav_armory', 'nav_heroes', 'nav_journal', 'nav_home_off', 'nav_campaign_off', 'nav_armory_off', 'nav_heroes_off', 'nav_journal_off',
] as const;
export type UiArt = (typeof KIT)[number];
const COLS = 6;
const ROWS = Math.ceil(KIT.length / COLS);

/**
 * `background-size` / `background-position` that show one cell in a square box. A cell is a 64-unit drawing inside a 75.5-unit
 * camera; `zoom` crops that margin (1.15 = the whole drawing edge to edge, more for smaller shapes such as the round token).
 */
export function cellCss(name: UiArt, zoom = 1.15): string {
  const i = KIT.indexOf(name);
  const at = (k: number, n: number) => `${(((k * zoom + (zoom - 1) / 2) / (n * zoom - 1)) * 100).toFixed(3)}%`;
  return `background-size:${(COLS * zoom * 100).toFixed(1)}% ${(ROWS * zoom * 100).toFixed(1)}%!important;background-position:${at(i % COLS, COLS)} ${at(Math.floor(i / COLS), ROWS)}!important`;
}

/** selector (inside html.ui-on) -> icon, zoom. The box must be square; whatever was drawn inside it is hidden. */
const RULES: ReadonlyArray<readonly [string, UiArt, number?]> = [
  ['.coin', 'token', 1.24],
  ['.ik-xp', 'xp', 1.2],
  ['span.star:not(.fxp)', 'star_off', 1.2], ['span.star.on:not(.fxp)', 'star_on', 1.2],
  ['.lb > svg', 'level'],
  ['.rb-ico', 'gift'], ['.rwh-ico.gift', 'gift'],
  ['.icon-btn.ib-gear > svg', 'settings', 1.2],
  ['.bc-chip > .ico', 'challenge'], ['.bf-entry > .ico', 'belfry'],
  ['.lg-glory .lg-g', 'glory'],
  ['.dl-tile .ik-ico.k-mastery', 'feats'],
  ...(['home', 'campaign', 'armory', 'heroes', 'journal'] as const).flatMap((t) => [
    [`.nav-tab[data-tab=${t}] .nav-ico`, `nav_${t}_off`] as const, [`.nav-tab[data-tab=${t}].on .nav-ico`, `nav_${t}`] as const]),
];

/** A rendered icon by name for new markup: `h('i', { class: uiArt('belfry') })`, sized by --ua (24 px by default). */
export const uiArt = (name: UiArt, cls = ''): string => `ua ua-${name}${cls ? ' ' + cls : ''}`;

let started = false;
/** Loads the atlas once; safe to call any number of times. Until it has decoded (or if it cannot) the SVG icons stay. */
export function ensureUiArt(tries = 0): void {
  if (started || typeof document === 'undefined' || typeof Image === 'undefined' || !has('ui_kit')) return;
  const src = img('ui_kit');
  // single-file build: the data block may not be parsed yet
  if (!src) { if (tries < 40) window.setTimeout(() => ensureUiArt(tries + 1), 120); return; }
  started = true;
  const im = new Image();
  im.onerror = () => { started = false; };
  im.onload = () => {
    const sel = RULES.map(([s]) => `.ui-on ${s}`).join(',');
    const st = document.createElement('style');
    st.id = 'ui-art';
    st.textContent = [
      `${sel},.ui-on .ua{background:url("${src}") no-repeat!important}`,
      `${sel.replace(/,|$/g, ' > *$&')},.ui-on .ua > *{visibility:hidden}`,
      ...RULES.map(([s, n, z]) => `.ui-on ${s}{${cellCss(n, z)}}`),
      ...KIT.map((n) => `.ui-on .ua-${n}{${cellCss(n)}}`),
      // the level-up moment shows the shield at 150 px and more: its own larger render
      has('ui_level') ? `.ui-on .lvu-hero .lb > svg{background:url("${img('ui_level')}") 50% 50%/115% no-repeat!important}` : '',
    ].join('\n');
    document.head.appendChild(st);
    (im.decode ? im.decode().catch(() => undefined) : Promise.resolve()).then(() => document.documentElement.classList.add('ui-on'));
  };
  im.src = src;
}

/** <image> markup for an emblem render inside an SVG string, or '' when the art is not there (the drawn emblem is used instead). */
export function artTag(key: string, x: number, y: number, size: number): string {
  const src = has(key) ? img(key) : '';
  return src ? `<image href="${src}" x="${x}" y="${y}" width="${size}" height="${size}" preserveAspectRatio="xMidYMid meet"/>` : '';
}
