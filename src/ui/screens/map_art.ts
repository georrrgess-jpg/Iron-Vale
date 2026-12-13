/**
 * Campaign map art: inline-SVG markers (gilded medallion, horned boss crest, challenge diamond, chained seal), the laurel,
 * the shared gradient defs, the trail geometry and the per-region ambient particle kinds. Static markup only, no raster files.
 */
import type { MissionDef } from '../../core/types';

/** Gradient defs shared by every marker (referenced as url(#nd-...)); mounted once inside the map canvas. */
export const MAP_DEFS = `<svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false"><defs>
<linearGradient id="nd-gold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff0b8"/><stop offset=".45" stop-color="#e9b445"/><stop offset="1" stop-color="#9a6416"/></linearGradient>
<radialGradient id="nd-face" cx=".5" cy=".3" r=".8"><stop offset="0" stop-color="#fffaf0"/><stop offset=".65" stop-color="#f0dcae"/><stop offset="1" stop-color="#cfa56a"/></radialGradient>
<radialGradient id="nd-face-b" cx=".5" cy=".3" r=".85"><stop offset="0" stop-color="#7a2438"/><stop offset=".7" stop-color="#4a1124"/><stop offset="1" stop-color="#2a0814"/></radialGradient>
<linearGradient id="nd-vio" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f3e6ff"/><stop offset=".5" stop-color="#bd97ea"/><stop offset="1" stop-color="#7a52ab"/></linearGradient>
<radialGradient id="nd-iron" cx=".5" cy=".3" r=".85"><stop offset="0" stop-color="#7d6e8c"/><stop offset=".7" stop-color="#4a3d58"/><stop offset="1" stop-color="#2c2236"/></radialGradient>
<linearGradient id="nd-steel" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d7d2e4"/><stop offset="1" stop-color="#7d7691"/></linearGradient>
<linearGradient id="nd-leaf" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#b8f0a0"/><stop offset="1" stop-color="#3f9a55"/></linearGradient>
</defs></svg>`;

const OUT = '#4a2f18';

/** Pin tail under a round marker so it reads as a banner-pin hovering over its ground spot. */
const tail = (fill: string, stroke = OUT) => `<path d="M23 55 32 69 41 55z" fill="${fill}" stroke="${stroke}" stroke-width="2.2" stroke-linejoin="round"/>`;

function frameMission(): string {
  return `<svg class="nd-frame" viewBox="0 0 64 72" aria-hidden="true">${tail('url(#nd-gold)')}
<circle cx="32" cy="32" r="29" fill="url(#nd-gold)" stroke="${OUT}" stroke-width="2.5"/>
<circle cx="32" cy="32" r="25.5" fill="none" stroke="rgba(255,250,220,.7)" stroke-width="1.2" stroke-dasharray="1.2 3.4" stroke-linecap="round"/>
<circle cx="32" cy="32" r="21.5" fill="url(#nd-face)" stroke="#8a5a2a" stroke-width="1.6"/>
<path d="M11 24A23 23 0 0 1 28 9" fill="none" stroke="rgba(255,255,255,.7)" stroke-width="2.4" stroke-linecap="round"/></svg>`;
}

function frameBoss(): string {
  const horn = (s: number) => `<path transform="${s < 0 ? 'translate(80 0) scale(-1 1)' : ''}" d="M19 31C8 28 6 15 11 5c2 8 7 12 14 13z" fill="url(#nd-gold)" stroke="${OUT}" stroke-width="2" stroke-linejoin="round"/>`;
  return `<svg class="nd-frame" viewBox="0 0 80 88" aria-hidden="true">
${horn(1)}${horn(-1)}
<path d="M30 14 33 4l7 7 7-7 3 10z" fill="url(#nd-gold)" stroke="${OUT}" stroke-width="2" stroke-linejoin="round"/>
<path d="M31 68 40 86 49 68z" fill="url(#nd-gold)" stroke="${OUT}" stroke-width="2.2" stroke-linejoin="round"/>
<circle cx="40" cy="42" r="31" fill="url(#nd-gold)" stroke="${OUT}" stroke-width="2.8"/>
<circle cx="40" cy="42" r="27" fill="none" stroke="rgba(255,235,170,.75)" stroke-width="1.3" stroke-dasharray="1.2 3.6" stroke-linecap="round"/>
<circle cx="40" cy="42" r="23" fill="url(#nd-face-b)" stroke="#e9b445" stroke-width="2"/>
<path d="M17 32A25 25 0 0 1 36 17" fill="none" stroke="rgba(255,255,255,.4)" stroke-width="2.4" stroke-linecap="round"/></svg>`;
}

function frameChallenge(): string {
  return `<svg class="nd-frame" viewBox="0 0 64 72" aria-hidden="true">
<path d="M26 57 32 70 38 57z" fill="url(#nd-vio)" stroke="#3b2360" stroke-width="2.2" stroke-linejoin="round"/>
<path d="M32 2 61 32 32 62 3 32z" fill="url(#nd-gold)" stroke="${OUT}" stroke-width="2.6" stroke-linejoin="round"/>
<path d="M32 9 54 32 32 55 10 32z" fill="url(#nd-vio)" stroke="#4f2f7a" stroke-width="1.8" stroke-linejoin="round"/>
<path d="M32 9 54 32" fill="none" stroke="rgba(255,255,255,.6)" stroke-width="2" stroke-linecap="round"/></svg>`;
}

function frameLocked(): string {
  const links = (rot: number) => {
    let s = '';
    for (let i = -3; i <= 3; i++) s += `<ellipse cx="${32 + i * 7.4}" cy="32" rx="4.6" ry="2.7" transform="rotate(${i % 2 ? 0 : 90} ${32 + i * 7.4} 32)" fill="none" stroke="url(#nd-steel)" stroke-width="2.2"/>`;
    return `<g transform="rotate(${rot} 32 32)">${s}</g>`;
  };
  return `<svg class="nd-frame" viewBox="0 0 64 72" aria-hidden="true">${tail('#4a3d58', '#1f1829')}
<circle cx="32" cy="32" r="29" fill="url(#nd-iron)" stroke="#1f1829" stroke-width="2.5"/>
<circle cx="32" cy="32" r="24" fill="none" stroke="rgba(180,160,200,.35)" stroke-width="1.2" stroke-dasharray="1.2 3.6"/>
${links(35)}${links(-35)}</svg>`;
}

export function frameFor(kind: MissionDef['kind'], locked: boolean): string {
  if (locked) return kind === 'boss' ? frameBoss().replace(/url\(#nd-gold\)/g, 'url(#nd-iron)').replace('url(#nd-face-b)', '#1b1424') : frameLocked();
  return kind === 'boss' ? frameBoss() : kind === 'challenge' ? frameChallenge() : frameMission();
}

/** Crossed swords glyph for challenge faces. */
export const SWORDS_GLYPH = (() => {
  const one = (m: boolean) => { const X = (x: number) => (m ? 32 - x : x); const L = (x1: number, y1: number, x2: number, y2: number, w: number, c: string) => `<path d="M${X(x1)} ${y1}L${X(x2)} ${y2}" stroke="${c}" stroke-width="${w}" stroke-linecap="round" fill="none"/>`;
    return L(6, 5, 21, 20, 5.4, '#2a1630') + L(18, 24, 26, 16, 5.4, '#2a1630') + L(6, 5, 21, 20, 2.6, '#f1eefa') + L(18, 24, 26, 16, 2.8, '#f0b53a') + `<circle cx="${X(26.5)}" cy="${26.5}" r="2.6" fill="#f0b53a" stroke="#2a1630" stroke-width="1.4"/>`; };
  return `<svg viewBox="0 0 32 32" aria-hidden="true">${one(false)}${one(true)}</svg>`;
})();

/** A wreath of leaves hugging the lower rim of a cleared marker. */
export function laurel(): string {
  let s = '';
  for (let side = 0; side < 2; side++) {
    for (let i = 0; i < 6; i++) {
      const a = (112 + i * 21) * Math.PI / 180; // degrees from +x, clockwise (SVG y down)
      const x = 32 + Math.cos(a) * 31 * (side ? -1 : 1), y = 32 + Math.sin(a) * 31;
      const rot = (side ? 180 - (112 + i * 21) : 112 + i * 21) + 90;
      s += `<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="5.2" ry="2.5" transform="rotate(${rot.toFixed(0)} ${x.toFixed(1)} ${y.toFixed(1)})" fill="url(#nd-leaf)" stroke="#1f5a34" stroke-width=".9"/>`;
    }
  }
  return `<svg class="nd-laurel" viewBox="0 0 64 64" aria-hidden="true">${s}</svg>`;
}

// ---------------------------------------------------------------- trail
export type Pt = [number, number];

/** Smooth cubic Bezier segment (Catmull-Rom) from p1 to p2 given its neighbours. */
export function legPath(p0: Pt, p1: Pt, p2: Pt, p3: Pt): string {
  const t = 0.5 / 3 * 2; // tension
  const c1: Pt = [p1[0] + (p2[0] - p0[0]) * t / 2, p1[1] + (p2[1] - p0[1]) * t / 2];
  const c2: Pt = [p2[0] - (p3[0] - p1[0]) * t / 2, p2[1] - (p3[1] - p1[1]) * t / 2];
  const f = (n: number) => n.toFixed(1);
  return `M${f(p1[0])} ${f(p1[1])}C${f(c1[0])} ${f(c1[1])} ${f(c2[0])} ${f(c2[1])} ${f(p2[0])} ${f(p2[1])}`;
}

// ---------------------------------------------------------------- ambient region effects
export type FxKind = 'petals' | 'leaves' | 'fog' | 'wisps' | 'embers' | 'snow' | 'dust' | 'sparks' | 'ash';
/** One drifting-particle theme per chapter (index = chapter - 1): kind, colour, whether birds cross the sky. */
export const REGION_FX: ReadonlyArray<{ kind: FxKind; color: string; birds: boolean }> = [
  { kind: 'petals', color: '#ffc9ef', birds: true },
  { kind: 'leaves', color: '#a9d46a', birds: true },
  { kind: 'fog', color: '#cfe6ee', birds: true },
  { kind: 'wisps', color: '#9af5c0', birds: false },
  { kind: 'embers', color: '#ffa43a', birds: false },
  { kind: 'snow', color: '#eaf6ff', birds: false },
  { kind: 'dust', color: '#f0d9a0', birds: true },
  { kind: 'sparks', color: '#8fe3ff', birds: false },
  { kind: 'petals', color: '#f3eefa', birds: false },
  { kind: 'ash', color: '#c9a8ff', birds: false },
];
