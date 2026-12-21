/**
 * Frostforge chests, drawn in code (no bitmaps). Every tier has its OWN silhouette, so a chest reads at a glance:
 *
 * - victory: the banded strongbox. Midnight steel, two riveted straps, ember corner guards, a flat chamfered lid with a
 *            glacier crest and a glowing ember clasp (every mission chest).
 * - epic:    the gabled war chest (Epic+ gift / guaranteed draw). A peaked roof lid with a violet star seal at the ridge,
 *            tapered body and fin guards (violet is allowed here: it is the epic rarity colour).
 * - free:    the frost crate (daily / free chest). Smaller, a rounded barrel lid with ice ribs and a snowflake, cyan core.
 * - vault:   the Aurora Vault, a crystalline reliquary. A faceted ice-crystal shell on a glacier-steel plinth, a glowing
 *            crimson + cyan aurora core inside, a crown of crystal spires and an aurora ribbon. No lock: it is a relic.
 *
 * All share one coordinate frame (viewBox 224 x 180, lid seam near y 90, core at (112, 128)) so the unboxing overlays
 * line up on every tier. `chestSvg` returns markup (ids are unique per call); `chestEl` wraps it in a sized span.
 * Groups: `.ca-lid` (the lid, `transform-box: fill-box`), `.ca-body`, `.ca-seam` (light between lid and body),
 * `.ca-core` (the clasp light), `.ca-inner` (the glow inside an open chest; hidden while closed), `.ca-prism` (vault gem).
 */
import { h } from './dom';

export type ChestTier = 'victory' | 'epic' | 'free' | 'vault';
export const CHEST_NAME: Record<ChestTier, string> = { victory: 'Victory Chest', epic: 'Epic+ Chest', free: 'Free Chest', vault: 'Aurora Vault' };

interface Pal { b0: string; b1: string; b2: string; lid0: string; lid1: string; trim: string; trimHi: string; core: string; coreHi: string; strap: string; rivet: string; line: string; guard: string }
const PAL: Record<ChestTier, Pal> = {
  victory: { b0: '#45648e', b1: '#263a56', b2: '#111b2b', lid0: '#5b80ad', lid1: '#2a3f5c', trim: '#62d8ff', trimHi: '#d6f6ff', core: '#ff8a4c', coreHi: '#fff0e4', strap: '#3d5676', rivet: '#a8cbe8', line: '#070c16', guard: '#ff8a4c' },
  epic:    { b0: '#3b3263', b1: '#211b3c', b2: '#0c0a18', lid0: '#54478a', lid1: '#281f45', trim: '#b35cff', trimHi: '#efdcff', core: '#d39cff', coreHi: '#ffffff', strap: '#463c72', rivet: '#d6c2ff', line: '#07060e', guard: '#e6c8ff' },
  free:    { b0: '#4a6c90', b1: '#2a4462', b2: '#16263a', lid0: '#7aa2c8', lid1: '#3a5c80', trim: '#9fe8ff', trimHi: '#ffffff', core: '#36e6ff', coreHi: '#e6fdff', strap: '#6c90b4', rivet: '#e0f6ff', line: '#0a121c', guard: '#cfeaff' },
  vault:   { b0: '#3e5a80', b1: '#1d2c44', b2: '#0a121e', lid0: '#bdefff', lid1: '#1f6c96', trim: '#36e6ff', trimHi: '#ffffff', core: '#ffffff', coreHi: '#ffffff', strap: '#2e4766', rivet: '#9ff3ff', line: '#03060c', guard: '#ff2f5f' },
};

let uid = 0;

function defsFor(id: string, p: Pal, vault: boolean): string {
  return `<defs>
<linearGradient id="${id}-b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${p.b0}"/><stop offset=".55" stop-color="${p.b1}"/><stop offset="1" stop-color="${p.b2}"/></linearGradient>
<linearGradient id="${id}-l" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${p.lid0}"/><stop offset="1" stop-color="${p.lid1}"/></linearGradient>
<linearGradient id="${id}-s" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${p.strap}" stop-opacity=".75"/><stop offset=".5" stop-color="${p.strap}"/><stop offset="1" stop-color="${p.strap}" stop-opacity=".75"/></linearGradient>
<radialGradient id="${id}-c" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="${p.coreHi}"/><stop offset=".45" stop-color="${p.core}"/><stop offset="1" stop-color="${p.core}" stop-opacity="0"/></radialGradient>
<linearGradient id="${id}-x" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".35" stop-color="${p.trimHi}"/><stop offset="1" stop-color="${p.trim}"/></linearGradient>
<linearGradient id="${id}-au" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#ff2f5f"/><stop offset=".5" stop-color="#ffffff"/><stop offset="1" stop-color="#36e6ff"/></linearGradient>
<linearGradient id="${id}-pr" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff2f5f"/><stop offset=".38" stop-color="#ffe4ec"/><stop offset=".62" stop-color="#36e6ff"/><stop offset="1" stop-color="#1f6cff"/></linearGradient>
<linearGradient id="${id}-in" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="${vault ? '#ff2f5f' : p.core}" stop-opacity=".95"/><stop offset=".6" stop-color="${vault ? '#36e6ff' : p.coreHi}" stop-opacity=".6"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
${vault ? `<linearGradient id="${id}-ice" x1="0" y1="0" x2=".35" y2="1"><stop offset="0" stop-color="#e6fbff" stop-opacity=".55"/><stop offset=".45" stop-color="#62d8ff" stop-opacity=".28"/><stop offset="1" stop-color="#0b3a5a" stop-opacity=".5"/></linearGradient>
<radialGradient id="${id}-aur" cx=".5" cy=".55" r=".6"><stop offset="0" stop-color="#ffffff"/><stop offset=".22" stop-color="#ff7aa0"/><stop offset=".5" stop-color="#ff2f5f" stop-opacity=".85"/><stop offset=".78" stop-color="#36e6ff" stop-opacity=".55"/><stop offset="1" stop-color="#0a2440" stop-opacity="0"/></radialGradient>
<linearGradient id="${id}-sp" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".4" stop-color="#bdefff"/><stop offset="1" stop-color="#1f8cc0"/></linearGradient>
<linearGradient id="${id}-spr" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffe4ec"/><stop offset=".45" stop-color="#ff5a80"/><stop offset="1" stop-color="#8a0f30"/></linearGradient>` : ''}
</defs>`;
}

const rivetCol = (p: Pal, x: number, ys: number[]) => ys.map((y) => `<circle cx="${x}" cy="${y}" r="2.6" fill="${p.rivet}"/><circle cx="${x - 0.8}" cy="${y - 0.8}" r="1" fill="#fff" opacity=".7"/>`).join('');
/** The glowing clasp every steel chest shares (a hex plate with a gem of light: a reward seal, never a padlock). */
const clasp = (id: string, p: Pal, r = 1) => `<g class="ca-lock"><path d="M112 ${128 - 22 * r} L${112 + 19 * r} ${128 - 11 * r} V${128 + 11 * r} L112 ${128 + 22 * r} L${112 - 19 * r} ${128 + 11 * r} V${128 - 11 * r} Z" fill="${p.line}"/>
<path d="M112 ${128 - 18 * r} L${112 + 15 * r} ${128 - 9 * r} V${128 + 9 * r} L112 ${128 + 18 * r} L${112 - 15 * r} ${128 + 9 * r} V${128 - 9 * r} Z" fill="${p.strap}" stroke="${p.trim}" stroke-width="2.2"/>
<circle class="ca-core" cx="112" cy="128" r="${15 * r}" fill="url(#${id}-c)"/>
<path d="M112 ${128 - 9 * r} L${112 + 6 * r} 128 L112 ${128 + 9 * r} L${112 - 6 * r} 128 Z" fill="${p.coreHi}" opacity=".95"/></g>`;

function victory(id: string, p: Pal, open: boolean): { body: string; lid: string } {
  const guard = (x: number, y: number, sx: number, sy: number) => `<path d="M${x} ${y} h${14 * sx} v${4 * sy} h${-10 * sx} v${10 * sy} h${-4 * sx} Z" fill="${p.guard}" opacity=".95"/>`;
  const body = `<g class="ca-body">
<path d="M20 90 H204 L212 98 V164 L204 172 H20 L12 164 V98 Z" fill="${p.line}"/>
<path d="M22 92 H202 L208 98 V162 L202 168 H22 L16 162 V98 Z" fill="url(#${id}-b)"/>
<path d="M30 102 H194 V158 H30 Z" fill="none" stroke="${p.trim}" stroke-width="1.4" opacity=".45"/>
<path d="M22 92 H202 L208 98 H16 Z" fill="#fff" opacity=".12"/>
<rect x="46" y="92" width="16" height="76" fill="url(#${id}-s)"/><rect x="162" y="92" width="16" height="76" fill="url(#${id}-s)"/>
${rivetCol(p, 54, [100, 120, 140, 160])}${rivetCol(p, 170, [100, 120, 140, 160])}
${guard(18, 94, 1, 1)}${guard(206, 94, -1, 1)}${guard(18, 166, 1, -1)}${guard(206, 166, -1, -1)}
<path d="M16 162 L22 168 H202 L208 162" fill="none" stroke="${p.trim}" stroke-width="3"/>
${clasp(id, p)}
</g>`;
  const lid = `<g class="ca-lid"${open ? ' transform="translate(0 -26) rotate(-9 30 88)"' : ''}>
<path d="M14 90 V60 L34 34 H190 L210 60 V90 Z" fill="${p.line}"/>
<path d="M18 88 V61 L36 38 H188 L206 61 V88 Z" fill="url(#${id}-l)"/>
<path d="M36 38 H188 L194 46 H30 Z" fill="#fff" opacity=".18"/>
<rect x="46" y="38" width="16" height="50" fill="url(#${id}-s)"/><rect x="162" y="38" width="16" height="50" fill="url(#${id}-s)"/>
${rivetCol(p, 54, [50, 66, 80])}${rivetCol(p, 170, [50, 66, 80])}
<path d="M18 80 H206" stroke="${p.trim}" stroke-width="3"/><path d="M36 38 L18 61 M188 38 L206 61" stroke="${p.trim}" stroke-width="2" opacity=".8"/>
<path d="M112 14 L126 34 L112 50 L98 34 Z" fill="url(#${id}-x)" stroke="${p.line}" stroke-width="2"/><path d="M112 14 V50 M98 34 H126" stroke="#fff" stroke-width="1" opacity=".55"/>
</g>`;
  return { body, lid };
}

function epic(id: string, p: Pal, open: boolean): { body: string; lid: string } {
  const body = `<g class="ca-body">
<path d="M18 90 H206 L214 100 L204 172 H20 L10 100 Z" fill="${p.line}"/>
<path d="M21 93 H203 L209 101 L200 168 H24 L15 101 Z" fill="url(#${id}-b)"/>
<path d="M32 104 H192 L186 158 H38 Z" fill="none" stroke="${p.trim}" stroke-width="1.6" opacity=".55"/>
<path d="M21 93 H203 L209 101 H15 Z" fill="#fff" opacity=".1"/>
<path d="M46 93 H62 L60 168 H48 Z" fill="url(#${id}-s)"/><path d="M162 93 H178 L176 168 H164 Z" fill="url(#${id}-s)"/>
${rivetCol(p, 54, [104, 124, 144])}${rivetCol(p, 170, [104, 124, 144])}
<path d="M10 100 L0 112 L14 118 Z M214 100 L224 112 L210 118 Z" fill="${p.trim}" opacity=".9"/>
<path d="M20 172 L24 168 H200 L204 172" fill="none" stroke="${p.trim}" stroke-width="3"/>
${clasp(id, p)}
</g>`;
  const lid = `<g class="ca-lid"${open ? ' transform="translate(0 -26) rotate(-9 30 88)"' : ''}>
<path d="M8 93 L26 56 L112 22 L198 56 L216 93 Z" fill="${p.line}"/>
<path d="M14 89 L30 59 L112 27 L194 59 L210 89 Z" fill="url(#${id}-l)"/>
<path d="M30 59 L112 27 L194 59 L184 63 L112 35 L40 63 Z" fill="#fff" opacity=".16"/>
<path d="M14 82 H210" stroke="${p.trim}" stroke-width="3"/><path d="M30 59 L112 27 L194 59" fill="none" stroke="${p.trim}" stroke-width="2.2"/>
<path d="M54 82 L54 48 M170 82 L170 48" stroke="${p.strap}" stroke-width="14" opacity=".8"/>
<path d="M112 6 L118.5 22 L135 22 L122 32 L127 48 L112 38.5 L97 48 L102 32 L89 22 L105.5 22 Z" fill="url(#${id}-x)" stroke="${p.line}" stroke-width="2" stroke-linejoin="round"/>
<circle cx="112" cy="27" r="3.2" fill="#fff"/>
</g>`;
  return { body, lid };
}

function free(id: string, p: Pal, open: boolean): { body: string; lid: string } {
  const flake = (cx: number, cy: number, r: number) => [0, 60, 120].map((a) => `<path d="M${cx} ${cy - r} V${cy + r} M${cx - 4} ${cy - r + 5} L${cx} ${cy - r + 9} L${cx + 4} ${cy - r + 5} M${cx - 4} ${cy + r - 5} L${cx} ${cy + r - 9} L${cx + 4} ${cy + r - 5}" transform="rotate(${a} ${cx} ${cy})"/>`).join('');
  const body = `<g class="ca-body">
<path d="M40 94 H184 L194 104 V164 L184 172 H40 L30 164 V104 Z" fill="${p.line}"/>
<path d="M42 97 H182 L190 105 V162 L182 168 H42 L34 162 V105 Z" fill="url(#${id}-b)"/>
<path d="M42 97 H182 L190 105 H34 Z" fill="#fff" opacity=".16"/>
<path d="M34 120 H190 M34 146 H190" stroke="${p.strap}" stroke-width="5" opacity=".75"/>
<path d="M34 162 L42 168 H182 L190 162" fill="none" stroke="${p.trim}" stroke-width="3"/>
${clasp(id, p, 0.85)}
</g>`;
  const lid = `<g class="ca-lid"${open ? ' transform="translate(0 -26) rotate(-9 30 88)"' : ''}>
<path d="M28 98 V72 C28 44 64 30 112 30 C160 30 196 44 196 72 V98 Z" fill="${p.line}"/>
<path d="M32 94 V73 C32 48 66 35 112 35 C158 35 192 48 192 73 V94 Z" fill="url(#${id}-l)"/>
<path d="M40 62 C52 46 80 39 112 39 C144 39 172 46 184 62" fill="none" stroke="#fff" stroke-width="5" opacity=".22" stroke-linecap="round"/>
<path d="M70 94 V40 M154 94 V40" stroke="${p.strap}" stroke-width="7" opacity=".8"/>
<path d="M32 86 H192" stroke="${p.trim}" stroke-width="3"/>
<g stroke="${p.trimHi}" stroke-width="2.4" stroke-linecap="round" fill="none">${flake(112, 62, 15)}</g>
<circle cx="112" cy="62" r="3.6" fill="${p.core}"/>
</g>`;
  return { body, lid };
}

function vault(id: string, p: Pal, open: boolean): { body: string; lid: string } {
  const body = `<g class="ca-body">
<path d="M28 156 H196 L208 166 V176 H16 V166 Z" fill="${p.line}"/>
<path d="M30 159 H194 L204 167 V173 H20 V167 Z" fill="url(#${id}-b)"/>
<path d="M20 167 H204" stroke="#ff2f5f" stroke-width="2.2"/><path d="M30 159 H194" stroke="${p.trim}" stroke-width="1.6" opacity=".8"/>
<path d="M42 88 H182 L202 108 L192 160 H32 L22 108 Z" fill="${p.line}"/>
<path d="M44 91 H180 L198 109 L189 157 H35 L26 109 Z" fill="#06101c"/>
<ellipse class="ca-aur" cx="112" cy="126" rx="80" ry="38" fill="url(#${id}-aur)"/>
<path d="M44 91 H180 L198 109 L189 157 H35 L26 109 Z" fill="url(#${id}-ice)"/>
<path d="M44 91 L72 124 L35 157 M180 91 L152 124 L189 157 M72 124 H152 M26 109 L72 124 M198 109 L152 124 M112 91 V104" stroke="#e6fbff" stroke-width="1.2" opacity=".45" fill="none"/>
<path d="M44 91 H180 L198 109 L189 157 H35 L26 109 Z" fill="none" stroke="${p.trim}" stroke-width="2.4"/>
<path d="M44 91 H180 L186 97 H38 Z" fill="#fff" opacity=".35"/>
<path d="M22 108 L10 98 L20 126 Z" fill="url(#${id}-spr)"/><path d="M202 108 L214 98 L204 126 Z" fill="url(#${id}-sp)"/>
<path d="M32 160 L24 146 L42 152 Z M192 160 L200 146 L182 152 Z" fill="#ff2f5f" opacity=".9"/>
<g class="ca-lock"><circle class="ca-core" cx="112" cy="128" r="22" fill="url(#${id}-c)"/>
<path class="ca-prism" d="M112 110 L124 128 L112 146 L100 128 Z" fill="url(#${id}-pr)" stroke="#fff" stroke-width="1.4"/>
<path d="M112 110 L112 146 M100 128 H124" stroke="#fff" stroke-width=".9" opacity=".7"/></g>
</g>`;
  const spire = (x0: number, x1: number, tip: [number, number], base: number, grad: string) =>
    `<path d="M${x0} ${base} L${tip[0]} ${tip[1]} L${x1} ${base} Z" fill="url(#${id}-${grad})" stroke="${p.line}" stroke-width="1.6" stroke-linejoin="round"/><path d="M${tip[0]} ${tip[1] + 3} L${(x0 + x1) / 2 + (tip[0] - (x0 + x1) / 2) * 0.4} ${base}" stroke="#fff" stroke-width="1.1" opacity=".75"/>`;
  const lid = `<g class="ca-lid"${open ? ' transform="translate(0 -30) rotate(-8 30 88)"' : ''}>
${spire(48, 72, [56, 46], 78, 'spr')}${spire(152, 176, [168, 46], 78, 'sp')}
${spire(68, 98, [80, 22], 76, 'sp')}${spire(126, 156, [144, 22], 76, 'spr')}
${spire(94, 130, [112, 0], 76, 'sp')}
<path d="M22 94 L40 72 H184 L202 94 Z" fill="${p.line}"/>
<path d="M27 91 L42 75 H182 L197 91 Z" fill="url(#${id}-l)" opacity=".92"/>
<path d="M27 91 L42 75 H182 L197 91 Z" fill="url(#${id}-ice)"/>
<path class="ca-ribbon" d="M30 86 C58 76 80 92 112 82 C144 72 166 90 194 80" fill="none" stroke="url(#${id}-au)" stroke-width="3.2" stroke-linecap="round"/>
<path d="M42 75 H182" stroke="#fff" stroke-width="1.6" opacity=".7"/><path d="M22 94 H202" stroke="${p.trim}" stroke-width="2.4"/>
<circle cx="112" cy="40" r="2.6" fill="#fff"/>
</g>`;
  return { body, lid };
}

/** Chest markup. viewBox 224 x 180 (lid roughly y 0..94, body y 88..176); the core sits at (112, 128). */
export function chestSvg(tier: ChestTier = 'victory', o: { open?: boolean } = {}): string {
  const p = PAL[tier] ?? PAL.victory;
  const id = `ca${++uid}`;
  const isVault = tier === 'vault';
  const open = !!o.open;
  const parts = tier === 'epic' ? epic(id, p, open) : tier === 'free' ? free(id, p, open) : isVault ? vault(id, p, open) : victory(id, p, open);
  const seam = `<rect class="ca-seam" x="20" y="86" width="184" height="7" rx="3.5" fill="${isVault ? `url(#${id}-au)` : p.core}" opacity="0"/>`;
  const inner = `<path class="ca-inner" d="M24 92 H200 L180 20 H44 Z" fill="url(#${id}-in)" opacity="${open ? '.9' : '0'}"/>`;
  return `<svg class="ca-svg t-${tier}" viewBox="0 0 224 180" focusable="false" aria-hidden="true">${defsFor(id, p, isVault)}${inner}${parts.body}${seam}${parts.lid}</svg>`;
}

/** A sized chest picture (`size` px wide; 0 = sized by its container / class) for chips, buttons, toasts and scenes. */
export function chestEl(tier: ChestTier = 'victory', size = 48, cls = ''): HTMLElement {
  return h('span', { class: `ca-chest t-${tier}${cls ? ' ' + cls : ''}`, ...(size > 0 ? { style: `--ca:${size}px` } : {}), 'aria-hidden': 'true', html: chestSvg(tier) });
}

/** The tier to draw for a chest entry (vault > Epic+ gift > guaranteed draw > free/daily > normal). */
export function chestTierOf(c: { kind?: string; epicPlus?: boolean; source?: string } | null | undefined, guaranteed = false): ChestTier {
  if (!c) return 'victory';
  if (c.kind === 'vault') return 'vault';
  if (c.epicPlus || guaranteed) return 'epic';
  if (c.source === 'free' || c.source === 'daily') return 'free';
  return 'victory';
}
