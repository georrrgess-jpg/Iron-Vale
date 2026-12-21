/**
 * Campaign map art (Frostforge): inline-SVG markers (chamfered steel waypoint, ember boss crest, challenge diamond, iron seal), the frost trim,
 * the shared gradient defs, the trail geometry and the per-region ambient particle kinds. Static markup only, no raster files.
 */
import type { MissionDef } from '../../core/types';

/** Gradient defs shared by every marker (referenced as url(#nd-...)); mounted once inside the map canvas. Frostforge palette:
 *  midnight steel bodies, glacier-cyan edges for the path, ember for bosses and challenges. */
export const MAP_DEFS = `<svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false"><defs>
<linearGradient id="nd-rim" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#E9F7FF"/><stop offset=".35" stop-color="#8FD9F5"/><stop offset=".7" stop-color="#3C6F92"/><stop offset="1" stop-color="#1E3550"/></linearGradient>
<linearGradient id="nd-face" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2B4362"/><stop offset=".6" stop-color="#18263A"/><stop offset="1" stop-color="#0F1724"/></linearGradient>
<radialGradient id="nd-glow" cx=".5" cy=".38" r=".7"><stop offset="0" stop-color="#62D8FF" stop-opacity=".55"/><stop offset="1" stop-color="#62D8FF" stop-opacity="0"/></radialGradient>
<linearGradient id="nd-ember" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFE1C9"/><stop offset=".38" stop-color="#FF9A5C"/><stop offset=".75" stop-color="#C4541F"/><stop offset="1" stop-color="#6E2A0E"/></linearGradient>
<radialGradient id="nd-face-b" cx=".5" cy=".35" r=".8"><stop offset="0" stop-color="#5A2414"/><stop offset=".65" stop-color="#2A1410"/><stop offset="1" stop-color="#140A0A"/></radialGradient>
<linearGradient id="nd-iron" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4A5D78"/><stop offset="1" stop-color="#1A2536"/></linearGradient>
<linearGradient id="nd-iron-face" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1C293C"/><stop offset="1" stop-color="#0B111B"/></linearGradient>
<linearGradient id="nd-frost" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#E9FBFF"/><stop offset="1" stop-color="#36A9D8"/></linearGradient>
</defs></svg>`;

const DARK = '#08101A';
/** Regular octagon (flat top) around (cx, cy) with radius r: the Frostforge chamfered marker shape. */
function oct(cx: number, cy: number, r: number): string {
  const a = r * 0.924, b = r * 0.383, f = (n: number) => n.toFixed(1);
  return `M${f(cx - b)} ${f(cy - a)}H${f(cx + b)}L${f(cx + a)} ${f(cy - b)}V${f(cy + b)}L${f(cx + b)} ${f(cy + a)}H${f(cx - b)}L${f(cx - a)} ${f(cy + b)}V${f(cy - b)}Z`;
}
/** Chevron pin under a marker so it reads as a waypoint hovering over its ground spot. */
const tail = (fill: string, cx = 32, y = 59) => `<path d="M${cx - 6} ${y}L${cx} ${y + 9}L${cx + 6} ${y}z" fill="${fill}" stroke="${DARK}" stroke-width="2" stroke-linejoin="round"/>`;

function frameMission(): string {
  return `<svg class="nd-frame" viewBox="0 0 64 72" aria-hidden="true">${tail('url(#nd-rim)')}
<path d="${oct(32, 32, 29)}" fill="url(#nd-rim)" stroke="${DARK}" stroke-width="2.4" stroke-linejoin="round"/>
<path d="${oct(32, 32, 23.5)}" fill="url(#nd-face)" stroke="#0B1420" stroke-width="1.6" stroke-linejoin="round"/>
<path d="${oct(32, 32, 23.5)}" fill="url(#nd-glow)"/>
<path d="${oct(32, 32, 21)}" fill="none" stroke="rgba(98,216,255,.35)" stroke-width="1"/>
<path d="M15 12.5H30" stroke="rgba(255,255,255,.85)" stroke-width="1.6" stroke-linecap="round"/></svg>`;
}

function frameBoss(): string {
  const crest = 'M40 3L50 13L71 10L67 36L62 60L40 84L18 60L13 36L9 10L30 13Z';
  return `<svg class="nd-frame" viewBox="0 0 80 88" aria-hidden="true">
<path d="${crest}" fill="url(#nd-ember)" stroke="${DARK}" stroke-width="2.6" stroke-linejoin="round"/>
<path d="M40 9L48 17L65 15L62 37L57.5 57.5L40 77L22.5 57.5L18 37L15 15L32 17Z" fill="none" stroke="rgba(255,225,201,.55)" stroke-width="1.2" stroke-linejoin="round"/>
<path d="${oct(40, 42, 22.5)}" fill="url(#nd-face-b)" stroke="#FFB68A" stroke-width="1.8" stroke-linejoin="round"/>
<path d="M27 21.5H43" stroke="rgba(255,255,255,.7)" stroke-width="1.6" stroke-linecap="round"/></svg>`;
}

function frameChallenge(): string {
  return `<svg class="nd-frame" viewBox="0 0 64 72" aria-hidden="true">${tail('url(#nd-ember)', 32, 58)}
<path d="M32 2L62 32L32 62L2 32Z" fill="url(#nd-ember)" stroke="${DARK}" stroke-width="2.4" stroke-linejoin="round"/>
<path d="M32 9.5L54.5 32L32 54.5L9.5 32Z" fill="url(#nd-face)" stroke="#0B1420" stroke-width="1.6" stroke-linejoin="round"/>
<path d="M32 9.5L54.5 32L32 54.5L9.5 32Z" fill="url(#nd-glow)" opacity=".7"/>
<path d="M14 26L30 10" stroke="rgba(255,255,255,.75)" stroke-width="1.6" stroke-linecap="round"/></svg>`;
}

function frameLocked(): string {
  return `<svg class="nd-frame" viewBox="0 0 64 72" aria-hidden="true">${tail('#26364D')}
<path d="${oct(32, 32, 29)}" fill="url(#nd-iron)" stroke="${DARK}" stroke-width="2.4" stroke-linejoin="round"/>
<path d="${oct(32, 32, 23.5)}" fill="url(#nd-iron-face)" stroke="#0B1420" stroke-width="1.6" stroke-linejoin="round"/>
<path d="${oct(32, 32, 21)}" fill="none" stroke="rgba(169,189,211,.18)" stroke-width="1" stroke-dasharray="2 3"/></svg>`;
}

export function frameFor(kind: MissionDef['kind'], locked: boolean): string {
  if (locked) return kind === 'boss' ? frameBoss().replace('url(#nd-ember)', 'url(#nd-iron)').replace('url(#nd-face-b)', 'url(#nd-iron-face)').replace('#FFB68A', '#4A5D78') : frameLocked();
  return kind === 'boss' ? frameBoss() : kind === 'challenge' ? frameChallenge() : frameMission();
}

/** Crossed blades glyph for challenge faces (steel edges, ember grips). */
export const SWORDS_GLYPH = (() => {
  const one = (m: boolean) => { const X = (x: number) => (m ? 32 - x : x); const L = (x1: number, y1: number, x2: number, y2: number, w: number, c: string) => `<path d="M${X(x1)} ${y1}L${X(x2)} ${y2}" stroke="${c}" stroke-width="${w}" stroke-linecap="round" fill="none"/>`;
    return L(6, 5, 21, 20, 5.4, DARK) + L(18, 24, 26, 16, 5.4, DARK) + L(6, 5, 21, 20, 2.6, '#EEF5FC') + L(18, 24, 26, 16, 2.8, '#FF8A4C') + `<circle cx="${X(26.5)}" cy="${26.5}" r="2.6" fill="#FF8A4C" stroke="${DARK}" stroke-width="1.4"/>`; };
  return `<svg viewBox="0 0 32 32" aria-hidden="true">${one(false)}${one(true)}</svg>`;
})();

/** Cleared marker trim: a ring of frost shards hugging the lower rim (replaces the old leaf laurel). */
export function laurel(): string {
  let s = '';
  for (let side = 0; side < 2; side++) {
    for (let i = 0; i < 5; i++) {
      const deg = 118 + i * 22;
      const a = deg * Math.PI / 180;
      const x = 32 + Math.cos(a) * 30.5 * (side ? -1 : 1), y = 32 + Math.sin(a) * 30.5;
      const rot = (side ? 180 - deg : deg) + 90;
      const len = 5.4 - i * 0.5;
      s += `<path d="M0 ${-len}L1.9 0L0 ${len}L-1.9 0Z" transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${rot.toFixed(0)})" fill="url(#nd-frost)" stroke="${DARK}" stroke-width=".8"/>`;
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
export type FxKind = 'petals' | 'leaves' | 'fog' | 'wisps' | 'embers' | 'snow' | 'dust' | 'sparks' | 'ash' | 'rime';
/** One drifting-particle theme per chapter (index = chapter - 1): kind, colour, whether birds cross the sky. */
export const REGION_FX: ReadonlyArray<{ kind: FxKind; color: string; birds: boolean }> = [
  { kind: 'petals', color: '#ffd3bd', birds: true },
  { kind: 'leaves', color: '#a9d46a', birds: true },
  { kind: 'fog', color: '#cfe6ee', birds: true },
  { kind: 'wisps', color: '#9af5c0', birds: false },
  { kind: 'embers', color: '#ffa43a', birds: false },
  { kind: 'snow', color: '#eaf6ff', birds: false },
  { kind: 'dust', color: '#f0d9a0', birds: true },
  { kind: 'sparks', color: '#8fe3ff', birds: false },
  { kind: 'petals', color: '#f3eefa', birds: false },
  { kind: 'ash', color: '#b9c8da', birds: false },
  { kind: 'rime', color: '#eaf6ff', birds: false }, // chapter 11: snow drifting down through rising forge embers
];
