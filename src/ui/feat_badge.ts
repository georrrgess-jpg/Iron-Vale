/**
 * Feat badges: enamel-and-metal SVG medals drawn in code (no raster). The outline says the group (shield = Campaign,
 * hexagon = Combat, coin = Collection, diamond = Mastery, tower crest = Warden, sun = Daily, peak = Climb), the glyph says
 * the feat, and the metal says the tier (bronze, silver, gold; a locked badge is dark iron). Also the small pinned-badge row
 * used on Home and in Settings, and the Settings "Feats" plate. Styling: css/feats.css.
 */
import { h } from './dom';
import { app, closeModal } from '../app/app';
import { store } from '../app/store';
import { sfx, buzz } from '../game/audio';
import { getFeat, pinnedBadges, badgeTier, featSummary, featViews, type FeatGroup, type TierName } from '../core/feats';

const INK = '#2a1630';

/** Group outlines in a 48 x 48 box. */
const SHAPE: Record<FeatGroup, string> = {
  campaign: 'M24 3 L42 9 V24 C42 35 34 42 24 46 C14 42 6 35 6 24 V9 Z',
  combat: 'M24 3 L42 13.5 V34.5 L24 45 L6 34.5 V13.5 Z',
  collection: 'M24 3 A21 21 0 1 1 23.9 3 Z',
  mastery: 'M24 2 L45 24 L24 46 L3 24 Z',
  warden: 'M7 6 H13 V10 H19 V6 H29 V10 H35 V6 H41 V30 C41 38 33 43 24 46 C15 43 7 38 7 30 Z',
  daily: 'M24 2 L28 8 L35 5 L36 12 L43 13 L40 20 L46 24 L40 28 L43 35 L36 36 L35 43 L28 40 L24 46 L20 40 L13 43 L12 36 L5 35 L8 28 L2 24 L8 20 L5 13 L12 12 L13 5 L20 8 Z',
  climb: 'M24 3 L45 42 Q46 45 43 45 H5 Q2 45 3 42 Z',
};
/** Inset (enamel) versions: the same outline scaled about the centre. */
const INSET = 'translate(24 24) scale(.74) translate(-24 -24)';

/** Glyphs in a 24 x 24 box (drawn at the badge centre). `f` = metal-filled shape, `s` = metal stroke. */
const GLYPH: Record<string, string> = {
  road: '<path class="f" d="M3 22 L10 2 H14 L21 22 Z"/><path class="k" d="M11 19h2v-4h-2zM11.3 12.5h1.4v-3h-1.4zM11.6 7h.8V5h-.8z"/>',
  star: '<path class="f" d="M12 2l3 6.5 7 .8-5.2 4.8 1.5 7L12 17.5 5.7 21l1.5-7L2 9.3l7-.8z"/>',
  stars3: '<path class="f" d="M12 3l2 4.3 4.7.5-3.5 3.2 1 4.7L12 13.4 7.8 15.7l1-4.7L5.3 7.8 10 7.3z"/><path class="f" d="M5 15l1.2 2.5 2.8.3-2 1.9.6 2.8L5 21.1 2.4 22.5 3 19.7l-2-1.9 2.8-.3zM19 15l1.2 2.5 2.8.3-2 1.9.6 2.8-2.6-1.4-2.6 1.4.6-2.8-2-1.9 2.8-.3z"/>',
  skull: '<path class="f" d="M12 2C6.5 2 3 6 3 10.5c0 3 1.5 5 3.5 6V20h11v-3.5c2-1 3.5-3 3.5-6C21 6 17.5 2 12 2z"/><circle class="k" cx="8.5" cy="11" r="2.4"/><circle class="k" cx="15.5" cy="11" r="2.4"/><path class="s k2" d="M10 20v-3M14 20v-3"/>',
  map: '<path class="f" d="M2 5l6-2 8 3 6-2v15l-6 2-8-3-6 2z"/><path class="s k2" d="M8 3v15M16 6v15"/>',
  seal: '<circle class="f" cx="12" cy="10" r="7.5"/><path class="f" d="M7 15l-2 8 4-2 2 3 1-7zM17 15l2 8-4-2-2 3-1-7z"/><path class="s k2" d="M9 10l2 2 4-4"/>',
  scroll: '<path class="f" d="M6 3h12a3 3 0 0 1 0 6h-1v10a3 3 0 0 1-3 3H5a3 3 0 0 1 0-6h1z"/><path class="s k2" d="M9 9h6M9 13h6"/>',
  heart: '<path class="f" d="M12 21C5 16 2 12.5 2 8.5 2 5 4.6 3 7.2 3c2 0 3.6 1 4.8 3 1.2-2 2.8-3 4.8-3C19.4 3 22 5 22 8.5c0 4-3 7.5-10 12.5z"/><path class="s k2" d="M5 11h4l2-3 2 6 2-3h4"/>',
  swords: '<path class="s w" d="M4 4l14 14M20 4L6 18"/><path class="s w" d="M3 17l4 4M17 21l4-4"/>',
  shield: '<path class="f" d="M12 2l8 3v6c0 5.5-3.5 9.5-8 11-4.5-1.5-8-5.5-8-11V5z"/><path class="s k2" d="M12 5v14"/>',
  lines2: '<rect class="f" x="2" y="5" width="20" height="5" rx="1"/><rect class="f" x="2" y="14" width="20" height="5" rx="1"/>',
  lines3: '<rect class="f" x="2" y="2" width="20" height="5" rx="1"/><rect class="f" x="2" y="9.5" width="20" height="5" rx="1"/><rect class="f" x="2" y="17" width="20" height="5" rx="1"/>',
  crack: '<path class="f" d="M12 2l9 4v6c0 5-4 9-9 10-5-1-9-5-9-10V6z"/><path class="s k2" d="M13 3l-3 6 4 2-4 5 2 6"/>',
  eye: '<path class="f" d="M1 12C4 6.5 8 4 12 4s8 2.5 11 8c-3 5.5-7 8-11 8S4 17.5 1 12z"/><circle class="k" cx="12" cy="12" r="4"/>',
  crown: '<path class="f" d="M2 7l5 4 5-8 5 8 5-4-2 12H4z"/><rect class="f" x="4" y="19.5" width="16" height="3" rx="1"/>',
  bolt: '<path class="f" d="M14 1L4 14h7l-2 9 11-14h-7z"/>',
  chain: '<rect class="s w" x="2" y="8" width="10" height="8" rx="4"/><rect class="s w" x="12" y="8" width="10" height="8" rx="4"/>',
  banner: '<path class="s w" d="M5 2v21"/><path class="f" d="M6 3h14l-3 5 3 5H6z"/>',
  rack: '<path class="s w" d="M6 2v20M12 2v20M18 2v20"/><path class="s w" d="M2 7h20"/>',
  gem: '<path class="f" d="M6 3h12l4 6-10 13L2 9z"/><path class="s k2" d="M2 9h20M9 3l3 6 3-6M12 9v12"/>',
  helm: '<path class="f" d="M4 13C4 7 7.5 3 12 3s8 4 8 10v8h-6v-6h-4v6H4z"/><path class="s k2" d="M6 11h12"/>',
  heroes: '<circle class="f" cx="8" cy="7" r="4"/><circle class="f" cx="16.5" cy="8" r="3.5"/><path class="f" d="M1 22c0-5 3-8 7-8s7 3 7 8zM13 22c.3-3.6 1.5-6 3.5-7 3 0 6 2.6 6.5 7z"/>',
  chest: '<path class="f" d="M3 10h18v11H3z"/><path class="f" d="M3 10c0-4 3-7 9-7s9 3 9 7z"/><rect class="k" x="10" y="9" width="4" height="5" rx="1"/>',
  crest: '<path class="f" d="M12 2l8 3v7c0 5-3.6 8.7-8 10-4.4-1.3-8-5-8-10V5z"/><path class="k" d="M12 7l1.6 3.4 3.7.4-2.8 2.5.8 3.7L12 15.1 8.7 17l.8-3.7-2.8-2.5 3.7-.4z"/>',
  rank: '<path class="f" d="M3 4l9 5 9-5v6l-9 5-9-5z"/><path class="f" d="M3 13l9 5 9-5v6l-9 5-9-5z"/>',
  anvil: '<path class="f" d="M2 6h16c0 3 2 4 4 4-1 2-4 3-7 3v2h2l2 6H5l2-6h2v-2c-4 0-7-3-7-7z"/>',
  target: '<circle class="s w" cx="12" cy="12" r="9.5"/><circle class="s w" cx="12" cy="12" r="5"/><circle class="f" cx="12" cy="12" r="2"/>',
  tower: '<path class="f" d="M5 2h3v3h3V2h2v3h3V2h3v6l-2 2v12H7V10L5 8z"/><rect class="k" x="10" y="15" width="4" height="7" rx="2"/>',
  frame: '<rect class="s w" x="3" y="3" width="18" height="18" rx="2"/><rect class="f" x="7.5" y="7.5" width="9" height="9" rx="1"/>',
  medal: '<path class="f" d="M5 2h5l2 6 2-6h5l-4 9H9z"/><circle class="f" cx="12" cy="16" r="6.5"/><circle class="k" cx="12" cy="16" r="3"/>',
  hourglass: '<path class="f" d="M5 2h14v3c0 3-3 5-5 7 2 2 5 4 5 7v3H5v-3c0-3 3-5 5-7-2-2-5-4-5-7z"/><path class="k" d="M8 19.5c1-2 2.5-3 4-3.5 1.5.5 3 1.5 4 3.5zM9 6h6c-.7 1.3-1.8 2.3-3 3-1.2-.7-2.3-1.7-3-3z"/>',
  flame: '<path class="f" d="M12 1c1 4.5 7 7 7 14a7 7 0 0 1-14 0c0-3.5 1.7-5.3 2.6-7 .9 1.7 1.8 2.6 2.6 2.6C10.2 7.2 10.2 4.5 12 1z"/>',
};

let defsReady = false;
/** One hidden <defs> block with the metal gradients every badge references (ids are global in the document). */
function ensureDefs(): void {
  if (defsReady || typeof document === 'undefined') return;
  defsReady = true;
  const grad = (id: string, a: string, b: string, c: string) =>
    `<linearGradient id="${id}" x1="0" y1="0" x2="0.35" y2="1"><stop offset="0" stop-color="${a}"/><stop offset=".55" stop-color="${b}"/><stop offset="1" stop-color="${c}"/></linearGradient>`;
  const box = document.createElement('div');
  box.setAttribute('aria-hidden', 'true');
  box.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden';
  box.innerHTML = `<svg width="0" height="0" focusable="false"><defs>${grad('fb-bronze', '#f2b27a', '#c97a3e', '#7e4520')}${grad('fb-silver', '#ffffff', '#c9d3df', '#7d8796')}${grad('fb-gold', '#fff3b0', '#f2c440', '#a86e12')}${grad('fb-locked', '#6d6378', '#4b4257', '#2f2838')}${grad('fb-enamel', '#5a3a78', '#3b2552', '#26163a')}</defs></svg>`;
  document.body.appendChild(box);
}

/** The badge as an SVG string (`tier` null = locked). */
export function badgeSvg(featId: string, tier: TierName | null): string {
  const f = getFeat(featId);
  const shape = SHAPE[f?.group ?? 'campaign'];
  const metal = tier ? `url(#fb-${tier})` : 'url(#fb-locked)';
  const glyph = GLYPH[f?.glyph ?? 'star'] ?? GLYPH.star;
  return `<svg viewBox="0 0 48 48" aria-hidden="true" focusable="false" class="fb-svg">`
    + `<path d="${shape}" fill="${metal}" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/>`
    + `<path d="${shape}" transform="${INSET}" fill="${tier ? 'url(#fb-enamel)' : '#2b2433'}" stroke="${INK}" stroke-width="1.6" stroke-linejoin="round" opacity="${tier ? 1 : 0.9}"/>`
    + `<g class="fb-g" transform="translate(13.2 13.2) scale(.9)" style="--m:${metal}">${glyph}</g>`
    + `<path class="fb-shine" d="${shape}" transform="${INSET}" fill="none" stroke="#fff" stroke-opacity=".22" stroke-width="1"/>`
    + `</svg>`;
}

/** A badge element at `size` px. `tier` defaults to the player's current metal for that feat. */
export function badgeEl(featId: string, size = 44, tier: TierName | null | undefined = undefined, cls = ''): HTMLElement {
  ensureDefs();
  const t = tier === undefined ? badgeTier(store.save, featId) : tier;
  const el = h('span', { class: `fbadge${t ? ` t-${t}` : ' locked'}${cls ? ' ' + cls : ''}`, style: { width: `${size}px`, height: `${size}px` }, 'aria-hidden': 'true' });
  el.innerHTML = badgeSvg(featId, t);
  return el;
}

/** The pinned badges as a compact row (decoration inside another control; null when nothing is pinned). */
export function pinsRow(size = 20, cls = ''): HTMLElement | null {
  const pins = pinnedBadges(store.save);
  if (!pins.length) return null;
  return h('span', { class: `fpins${cls ? ' ' + cls : ''}`, 'aria-label': `Badges: ${pins.map((id) => getFeat(id)?.name ?? '').join(', ')}` }, ...pins.map((id) => badgeEl(id, size)));
}

/** Settings plate under the Warden level: Feats score, pinned badges (or a hint), the claim count; opens Feats. */
export function featsPlate(close?: () => void): HTMLElement {
  const views = featViews(store.save);
  const sm = featSummary(store.save, views);
  const pins = pinsRow(30, 'fp-pins');
  const el = h('button', { class: `fplate${sm.claimable ? ' ready' : ''}`, type: 'button', 'aria-label': `Feats score ${sm.score}. ${sm.badges} badges.${sm.claimable ? ` ${sm.claimable} to claim.` : ''} Open Feats` },
    badgeEl('feat_badges', 40, sm.badges ? badgeTier(store.save, 'feat_badges') ?? 'bronze' : null),
    h('span', { class: 'fp-txt' }, h('b', null, 'Feats'), h('small', { class: 'num' }, `Score ${sm.score} · ${sm.badges} badge${sm.badges === 1 ? '' : 's'}`)),
    pins ?? h('small', { class: 'fp-hint' }, 'Pin badges'),
    sm.claimable ? h('span', { class: 'fp-n num' }, String(sm.claimable)) : null);
  el.addEventListener('click', () => { sfx('tap'); buzz(8); if (close) close(); else closeModal(); app.push('feats'); });
  return el;
}
