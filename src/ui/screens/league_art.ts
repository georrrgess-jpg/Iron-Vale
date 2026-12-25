/**
 * Proving Grounds art: code-drawn tier emblems (Frostforge style: chamfered crest, metal gradient, glacier edge light,
 * a motif per tier, division chevrons) and a few small glyphs. Pure SVG strings; no raster.
 */
import { artTag } from '../uiart';
import { TIERS, rankOf, RANK_MAX, DIV_GLORY, type TierId } from '../../core/league';

let uid = 0;

const CREST = 'M40 8 H80 L106 34 V86 L60 132 L14 86 V34 Z';
const CREST_IN = 'M43 15 H77 L99 37 V83 L60 122 L21 83 V37 Z';
const PLATE = 'M46 30 H74 L88 44 V78 L60 106 L32 78 V44 Z';

const MOTIF: Record<TierId, (c: string, d: string) => string> = {
  // four rivets round a forged bar
  iron: (c, d) => `<path d="M42 66 H78 L74 74 H46 Z" fill="${c}" stroke="${d}" stroke-width="2"/><path d="M50 58 H70 V66 H50 Z" fill="${c}" stroke="${d}" stroke-width="2"/>
    <path d="M55 74 L52 88 H68 L65 74" fill="${c}" stroke="${d}" stroke-width="2"/>${[[44, 46], [76, 46], [44, 92], [76, 92]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3" fill="${c}" stroke="${d}" stroke-width="1.5"/>`).join('')}`,
  // laurel leaves round a round boss
  bronze: (c, d) => `<circle cx="60" cy="66" r="11" fill="${c}" stroke="${d}" stroke-width="2"/><circle cx="60" cy="66" r="4" fill="${d}"/>
    ${[0, 1, 2, 3].map((i) => `<path d="M${44 - i * 1} ${86 - i * 11} q-9 -3 -6 -11 q8 2 6 11z" fill="${c}" stroke="${d}" stroke-width="1.5"/><path d="M${76 + i * 1} ${86 - i * 11} q9 -3 6 -11 q-8 2 -6 11z" fill="${c}" stroke="${d}" stroke-width="1.5"/>`).join('')}`,
  // crossed blades
  steel: (c, d) => `<g stroke="${d}" stroke-width="2" stroke-linejoin="round"><path d="M40 44 L46 40 L80 84 L76 88 Z" fill="${c}"/><path d="M80 44 L74 40 L40 84 L44 88 Z" fill="${c}"/>
    <path d="M70 80 L84 80 L84 84 L70 84 Z M36 80 L50 80 L50 84 L36 84 Z" fill="${c}"/><circle cx="83" cy="92" r="3.5" fill="${c}"/><circle cx="37" cy="92" r="3.5" fill="${c}"/></g>`,
  // a cut gem
  sapphire: (c, d) => `<g stroke="${d}" stroke-width="2" stroke-linejoin="round"><path d="M46 54 L54 44 H66 L74 54 L60 92 Z" fill="${c}"/>
    <path d="M46 54 H74 M54 44 L58 54 L60 92 L62 54 L66 44" fill="none" stroke-width="1.4" opacity=".8"/></g><path d="M52 50 L56 46 L58 52 Z" fill="#fff" opacity=".85"/>`,
  // a flame over a forge bar
  ember: (c, d) => `<path d="M60 38 C70 50 78 58 74 74 C72 84 66 90 60 90 C52 90 46 84 46 74 C46 64 54 60 54 50 C58 54 60 58 60 62 C64 56 64 46 60 38 Z" fill="${c}" stroke="${d}" stroke-width="2" stroke-linejoin="round"/>
    <path d="M60 64 C66 70 66 80 60 84 C55 80 55 72 60 64 Z" fill="#fff" opacity=".8"/><path d="M44 94 H76" stroke="${d}" stroke-width="3" stroke-linecap="round"/>`,
  // a crystal snowflake crown
  frost: (c, d) => `<g stroke="${d}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round">
    ${[0, 60, 120].map((a) => `<path d="M60 44 L60 92" transform="rotate(${a} 60 68)" stroke="${c}" stroke-width="4"/>`).join('')}
    ${[0, 60, 120, 180, 240, 300].map((a) => `<path d="M60 50 L54 44 M60 50 L66 44" transform="rotate(${a} 60 68)" stroke="${c}" stroke-width="3"/>`).join('')}
    <path d="M52 68 L60 58 L68 68 L60 78 Z" fill="#fff"/></g>`,
};

/** Wings behind the crest from Sapphire up; rays behind Frost. */
function backdrop(t: number, c: string, hi: string, id: string): string {
  let out = '';
  if (t >= 5) {
    out += `<g class="lg-rays" opacity=".9">${Array.from({ length: 12 }, (_, i) => `<path d="M60 70 L${60 + 7} 0 L${60 - 7} 0 Z" fill="url(#ry${id})" transform="rotate(${i * 30} 60 70)"/>`).join('')}</g>`;
  }
  if (t >= 3) {
    const w = (s: number) => `<g transform="translate(60 0) scale(${s} 1) translate(-60 0)">
      <path d="M18 44 C4 40 -4 30 -6 18 C6 26 14 28 22 30 Z" fill="${c}" stroke="#0B1320" stroke-width="1.6"/>
      <path d="M16 58 C0 56 -8 46 -10 36 C2 42 10 44 18 46 Z" fill="${c}" opacity=".9" stroke="#0B1320" stroke-width="1.6"/>
      <path d="M16 72 C2 72 -6 64 -8 56 C2 60 10 61 18 61 Z" fill="${c}" opacity=".8" stroke="#0B1320" stroke-width="1.6"/>
      <path d="M18 44 C8 40 2 32 -2 22" stroke="${hi}" stroke-width="1" fill="none" opacity=".7"/></g>`;
    out += w(1) + w(-1);
  }
  if (t >= 4) out += `<path d="M44 8 L50 -2 L56 6 L60 -4 L64 6 L70 -2 L76 8 Z" fill="${c}" stroke="#0B1320" stroke-width="1.6" stroke-linejoin="round"/>`;
  return out;
}

/** Division chevrons under the crest: I = 3, II = 2, III = 1 (the top tier shows its Glory instead). */
function chevrons(n: number, c: string): string {
  return Array.from({ length: n }, (_, i) => {
    const x = 60 + (i - (n - 1) / 2) * 14;
    return `<path d="M${x - 6} 136 L${x} 142 L${x + 6} 136 L${x + 6} 131 L${x} 137 L${x - 6} 131 Z" fill="${c}" stroke="#0B1320" stroke-width="1.2" stroke-linejoin="round"/>`;
  }).join('');
}

/** A tier emblem as an SVG string. `rank` = rank index 0..RANK_MAX; `divs` false hides the chevrons. */
export function emblemSvg(rank: number, o: { divs?: boolean; locked?: boolean } = {}): string {
  const r = rankOf(Math.max(0, Math.min(RANK_MAX, rank)) * DIV_GLORY);
  const t = TIERS[r.tierIndex];
  const id = `lg${++uid}`;
  const dark = '#0B1320';
  const lockedF = o.locked ? ' filter="url(#gs' + id + ')"' : '';
  const divs = o.divs === false ? '' : chevrons(4 - r.div, t.hi);
  const art = artTag(`lg_${r.tierIndex}`, -14, -8, 148);
  if (art) {
    return `<svg viewBox="-14 -8 148 156" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" class="lg-emblem-svg art t-${t.id}"><g${o.locked ? ' class="lg-off"' : ''}>${art}${divs}</g></svg>`;
  }
  return `<svg viewBox="-14 -8 148 156" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" class="lg-emblem-svg t-${t.id}">
  <defs>
    <linearGradient id="m${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${t.hi}"/><stop offset=".45" stop-color="${t.color}"/><stop offset="1" stop-color="${t.lo}"/></linearGradient>
    <linearGradient id="p${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1C293C"/><stop offset="1" stop-color="#0B1320"/></linearGradient>
    <radialGradient id="g${id}" cx=".5" cy=".42" r=".6"><stop offset="0" stop-color="${t.color}" stop-opacity=".55"/><stop offset="1" stop-color="${t.color}" stop-opacity="0"/></radialGradient>
    <linearGradient id="ry${id}" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="${t.hi}" stop-opacity=".0"/><stop offset=".5" stop-color="${t.hi}" stop-opacity=".55"/><stop offset="1" stop-color="#FF2F5F" stop-opacity="0"/></linearGradient>
    <filter id="gs${id}"><feColorMatrix type="saturate" values="0"/><feComponentTransfer><feFuncA type="linear" slope=".55"/></feComponentTransfer></filter>
  </defs>
  <g${lockedF}>
  <circle cx="60" cy="68" r="66" fill="url(#g${id})"/>
  ${backdrop(r.tierIndex, t.color, t.hi, id)}
  <path d="${CREST}" fill="url(#m${id})" stroke="${dark}" stroke-width="3" stroke-linejoin="round"/>
  <path d="${CREST_IN}" fill="none" stroke="${t.hi}" stroke-width="1.5" opacity=".75"/>
  <path d="${PLATE}" fill="url(#p${id})" stroke="${dark}" stroke-width="2"/>
  <path d="${PLATE}" fill="none" stroke="#62D8FF" stroke-width="1" opacity=".55" transform="translate(0 -1)"/>
  ${MOTIF[t.id](t.hi, dark)}
  <path d="M40 8 H80 L90 18 H30 Z" fill="#fff" opacity=".28"/>
  ${divs}
  </g>
</svg>`;
}

/** Small glyphs for the league UI (currentColor). */
const S = (b: string) => `<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">${b}</svg>`;
export const LG_ICON = {
  glory: S('<path d="M12 2 L14.6 8.6 L21.5 9 L16.2 13.4 L18 20.2 L12 16.4 L6 20.2 L7.8 13.4 L2.5 9 L9.4 8.6 Z" fill="currentColor" stroke="none"/>'),
  streak: S('<path d="M13 2 C15 6 19 8 18 14 C17.4 18 15 21 12 21 C8 21 6 18 6 14.5 C6 11 9 10 9 6 C11 7.5 12 9 12 11 C14 9 14 5 13 2 Z" fill="currentColor" stroke="none"/>'),
  shield: S('<path d="M12 2 L20 5 V11 C20 16 16.6 19.6 12 22 C7.4 19.6 4 16 4 11 V5 Z" fill="currentColor" stroke="none"/><path d="M8.5 12 L11 14.5 L15.8 9.5" stroke="#0F1724" stroke-width="2.2"/>'),
  swords: S('<path d="M4 4 L14 14 M14 14 L12 16 M14 14 L16 12 M20 4 L10 14 M10 14 L12 16 M10 14 L8 12 M6 18 L3 21 M18 18 L21 21"/>'),
  crown: S('<path d="M3 8 L7 12 L12 5 L17 12 L21 8 L19 18 H5 Z" fill="currentColor" stroke="none"/>'),
  clock: S('<circle cx="12" cy="12" r="9"/><path d="M12 7 V12 L15.5 14"/>'),
  twist: S('<path d="M4 12 C4 7 8 4 12 4 C15 4 17.5 5.5 19 8 M20 12 C20 17 16 20 12 20 C9 20 6.5 18.5 5 16"/><path d="M19 3 V8 H14 M5 21 V16 H10"/>'),
  ladder: S('<path d="M7 3 V21 M17 3 V21 M7 7 H17 M7 12 H17 M7 17 H17"/>'),
  up: S('<path d="M12 4 L21 18 H3 Z" fill="currentColor" stroke="none"/>'),
  down: S('<path d="M12 20 L3 6 H21 Z" fill="currentColor" stroke="none"/>'),
  info: S('<circle cx="12" cy="12" r="9"/><path d="M12 11 V17 M12 7.5 V7.6" stroke-width="2.4"/>'),
  lock: S('<rect x="5" y="10.5" width="14" height="10" rx="1.5" fill="currentColor" stroke="none"/><path d="M8 10.5 V7.5 a4 4 0 0 1 8 0 V10.5" stroke-width="2.4"/>'),
  chest: S('<path d="M3 10 H21 V20 H3 Z" fill="currentColor" stroke="none"/><path d="M4 10 C4 5 20 5 20 10" /><path d="M10 12 H14 V15 H10 Z" fill="#0F1724" stroke="none"/>'),
};
