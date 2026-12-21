/**
 * Sable, the Rimeguard: an ice-wolf warden in frost-forged steel. Steel-blue enamelled plate with glowing frost runes, an
 * ember forge-heart, a glacier-crystal pauldron, a storm-navy cape with a cyan lining, a frost scarf, a silver mane and a
 * bushy tail.
 *
 * She is authored here in code (one SVG per pose: idle / battle / attack / guard / victory) and published as painted
 * bitmaps like the rest of the cast: scripts/render_sable.cjs rasterises these SVGs and scripts/paint_sable.py adds the
 * painterly pass (soft bloom on the runes, canvas grain, a touch of shading blur) and writes public/assets/img/sable_*.webp.
 * Published poses: idle, battle, attack (SABLE_PUBLISHED). When a bitmap is missing the SVG is used directly (svgArtUri).
 *
 * Built like the painted heroes so the shared rig (rig.ts) can seat any weapon in her fists: each pose is a table of joint
 * angles on a small skeleton (forward kinematics); every part is drawn once in its own local frame and transformed, and the
 * hand anchors (rig LAYOUT entries) come from the same skeleton, so the weapon always lands in the fist.
 *
 * Shading model (per part): a form gradient along the world key light (upper right), a soft cel terminator, ambient
 * occlusion along the inner edges, a cyan rim light on the back edges, a specular edge and hot spot on metal, and an ink
 * outline that is heavier on the shadow side.
 */
import type { Layout, Pose } from './rig_data';
import processed from '../../art/processed.json';

// ------------------------------------------------------------------ palette
const INK = '#08111F';
const RIM = '#7FF3FF';
interface Mat { base: string; shade: string; deep: string; hi: string; spec?: number; rim?: number }
const M = {
  fur: { base: '#DCE6F1', shade: '#8FA2BE', deep: '#5D6E8C', hi: '#FFFFFF' },
  furDark: { base: '#6F84A6', shade: '#45587A', deep: '#2C3A56', hi: '#A9BCD8' },
  cloth: { base: '#1E2E4A', shade: '#111C31', deep: '#0A1222', hi: '#3A527A' },
  steel: { base: '#B4C4D8', shade: '#64789A', deep: '#3A4A66', hi: '#FFFFFF', spec: 1 },
  plate: { base: '#2E6AA6', shade: '#1A3E6C', deep: '#0F2444', hi: '#8CC6FF', spec: 0.8 },
  ice: { base: '#6FE2FF', shade: '#2AA8DA', deep: '#16719E', hi: '#F2FDFF', spec: 1 },
  cloak: { base: '#1D3963', shade: '#122648', deep: '#0A1630', hi: '#3E6CA6' },
  lining: { base: '#22C4F2', shade: '#1584B8', deep: '#0D5682', hi: '#B6F4FF' },
  scarf: { base: '#9FE6FF', shade: '#4FA8D6', deep: '#2C6E9E', hi: '#F0FDFF' },
  ember: { base: '#FF8A4C', shade: '#C4541F', deep: '#7E3010', hi: '#FFD9B8' },
  leather: { base: '#4A5670', shade: '#2E374C', deep: '#1B2132', hi: '#7D8BA8' },
} satisfies Record<string, Mat>;

/** Far-side limbs sit in shadow: a darker copy of a material. */
function far(p: Mat, f = 0.76): Mat {
  const dk = (hex: string, k: number) => {
    const n = parseInt(hex.slice(1), 16);
    const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.round(v * k));
    return '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
  };
  return { ...p, base: dk(p.base, f), shade: dk(p.shade, f), deep: dk(p.deep, f), hi: dk(p.hi, f + 0.08), spec: (p.spec ?? 0) * 0.6, rim: 0.5 };
}

// ------------------------------------------------------------------ geometry helpers
type V = [number, number];
const rad = (d: number) => (d * Math.PI) / 180;
/** Rotate a vector clockwise by `deg` (SVG convention, y down). */
function rot(v: V, deg: number): V {
  const c = Math.cos(rad(deg)), s = Math.sin(rad(deg));
  return [v[0] * c - v[1] * s, v[0] * s + v[1] * c];
}
const add = (a: V, b: V): V => [a[0] + b[0], a[1] + b[1]];
const f1 = (n: number) => (Math.round(n * 10) / 10).toString();
/** World direction toward the key light (upper right). */
const LIGHT: V = [0.55, -0.835];
/** Shift that leaves the rim-lit sliver: the rim light comes from behind, on the viewer's left. */
const RIMDIR: V = [0.96, 0.28];

/** Tapered capsule from (0,0) radius r0 to (0,len) radius r1, in a frame whose +y runs along the segment. */
function capsule(len: number, r0: number, r1: number): string {
  return `M${-r0},0 A${r0},${r0} 0 0 1 ${r0},0 L${r1},${len} A${r1},${r1} 0 0 1 ${-r1},${len} Z`;
}

/** Deterministic PRNG (mulberry32) so every render of a pose is identical. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ------------------------------------------------------------------ drawing context
interface Ctx {
  out: string[];
  pts: V[];
  uid: number;
  /** false: only collect bounds (layouts), build no markup */
  draw: boolean;
}

/** Points of a path string (control points too: a safe over-estimate of its bounds). */
function pathPoints(d: string): V[] {
  const nums = (d.replace(/[AZ]/g, (m) => (m === 'A' ? ' A ' : ' ')).match(/A[^A-Za-z]*|-?\d*\.?\d+/g) ?? []);
  const out: V[] = [];
  const flat: number[] = [];
  for (const t of nums) {
    if (t.startsWith('A')) {
      const a = (t.slice(1).match(/-?\d*\.?\d+/g) ?? []).map(Number);
      if (a.length >= 7) { const r = a[0]; out.push([a[5] - r, a[6] - r], [a[5] + r, a[6] + r]); }
      continue;
    }
    flat.push(Number(t));
  }
  for (let i = 0; i + 1 < flat.length; i += 2) out.push([flat[i], flat[i + 1]]);
  return out;
}

interface PartOpts {
  /** cel terminator shift toward the light, world units */
  k?: number;
  /** clipped extra art (markings, seams, fur) */
  inner?: string;
  /** clipped art drawn under the shading (decals that should be shaded with the part) */
  under?: string;
  /** ink outline width, world units */
  sw?: number;
  noLine?: boolean;
  sc?: number;
  /** rim light width (0 = none); defaults by material */
  rim?: number;
  /** ambient-occlusion edge width */
  ao?: number;
  /** specular hot spot in local units: [x, y, rx, ry] */
  spot?: [number, number, number, number];
}

/**
 * One painted part in a local frame placed at world `at`, rotated `deg`. Light comes from the upper right in WORLD space,
 * so every shift and gradient is turned into the local frame.
 */
function part(c: Ctx, at: V, deg: number, d: string, m: Mat, o: PartOpts = {}): void {
  const sc = o.sc ?? 1;
  const lp = pathPoints(d);
  for (const p of lp) c.pts.push(add(at, rot([p[0] * sc, p[1] * sc], deg)));
  if (!c.draw) return;
  const id = `p${c.uid++}`;
  const L = rot(LIGHT, -deg);                       // light direction in the local frame
  const w = (n: number) => n / sc;                   // world length -> local length
  const sh = (k: number) => ` transform="translate(${f1(L[0] * w(k))} ${f1(L[1] * w(k))})"`;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of lp) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, R = Math.max(x1 - x0, y1 - y0) / 2 + 1;
  const u = (fill: string, extra = '') => `<use href="#${id}d" fill="${fill}"${extra}/>`;
  const k = o.k ?? 8;
  const rimW = o.rim ?? (m.rim ?? 1) * 3.5;
  const R2 = rot(RIMDIR, -deg);
  const rs = (k2: number) => ` transform="translate(${f1(R2[0] * w(k2))} ${f1(R2[1] * w(k2))})"`;
  const ao = o.ao ?? 12;
  const spec = m.spec ?? 0;
  const sw = o.sw ?? 3.6;

  let s = `<g transform="translate(${f1(at[0])} ${f1(at[1])}) rotate(${f1(deg)})${sc !== 1 ? ` scale(${sc})` : ''}">`;
  s += `<defs><path id="${id}d" d="${d}"/>` +
    `<linearGradient id="${id}g" gradientUnits="userSpaceOnUse" x1="${f1(cx - L[0] * R)}" y1="${f1(cy - L[1] * R)}" x2="${f1(cx + L[0] * R * 0.8)}" y2="${f1(cy + L[1] * R * 0.8)}">` +
    `<stop offset="0" stop-color="${m.shade}"/><stop offset=".5" stop-color="${m.base}"/><stop offset="1" stop-color="${m.hi}" stop-opacity="1"/></linearGradient>` +
    `<clipPath id="${id}c"><use href="#${id}d"/></clipPath>` +
    (rimW > 0 ? `<mask id="${id}r" maskUnits="userSpaceOnUse" x="${f1(x0 - 20)}" y="${f1(y0 - 20)}" width="${f1(x1 - x0 + 40)}" height="${f1(y1 - y0 + 40)}">${u('#fff')}${u('#000', rs(rimW))}</mask>` : '') +
    (spec > 0 ? `<mask id="${id}s" maskUnits="userSpaceOnUse" x="${f1(x0 - 20)}" y="${f1(y0 - 20)}" width="${f1(x1 - x0 + 40)}" height="${f1(y1 - y0 + 40)}">${u('#fff')}${u('#000', sh(-3.2))}</mask>` : '') +
    `</defs>`;
  // heavier ink on the shadow side: a thick copy pushed away from the light, under the fill
  if (!o.noLine) s += u('none', ` stroke="${INK}" stroke-width="${f1(w(sw * 1.5))}" stroke-linejoin="round"${sh(-1.4)}`);
  s += `<g clip-path="url(#${id}c)">`;
  s += u(m.deep);
  if (o.under) s += o.under;
  // soft cel terminator: the gradient-lit copy shifted toward the light, edge softened
  s += u(`url(#${id}g)`, `${sh(k)} filter="url(#sb)"`);
  if (o.under) s += `<g opacity=".9">${o.under}</g>`;
  // ambient occlusion: a dark, blurred inner edge, weighted to the shadow side
  if (ao > 0) s += u('none', ` stroke="${m.deep}" stroke-width="${f1(w(ao))}" opacity=".55" filter="url(#ab)"${sh(-2)}`);
  if (o.inner) s += o.inner;
  if (spec > 0) {
    s += u('#fff', ` mask="url(#${id}s)" opacity="${(0.8 * spec).toFixed(2)}" filter="url(#hb)"`);
    if (o.spot) s += `<ellipse cx="${o.spot[0]}" cy="${o.spot[1]}" rx="${o.spot[2]}" ry="${o.spot[3]}" fill="url(#spot)" opacity="${spec.toFixed(2)}"/>`;
  }
  if (rimW > 0) s += u(RIM, ` mask="url(#${id}r)" opacity=".85" filter="url(#hb)"`);
  s += `</g>`;
  if (!o.noLine) s += u('none', ` stroke="${INK}" stroke-width="${f1(w(sw * 0.7))}" stroke-linejoin="round"`);
  s += `</g>`;
  c.out.push(s);
}

/** Free SVG (no shading) in a local frame; `bounds` adds points for the bounding box. */
function raw(c: Ctx, at: V, deg: number, svg: string | (() => string), bounds: V[] = [], sc = 1): void {
  for (const p of bounds) c.pts.push(add(at, rot([p[0] * sc, p[1] * sc], deg)));
  if (!c.draw) return;
  c.out.push(`<g transform="translate(${f1(at[0])} ${f1(at[1])}) rotate(${f1(deg)})${sc !== 1 ? ` scale(${sc})` : ''}">${typeof svg === 'string' ? svg : svg()}</g>`);
}
const line = (d: string, w = 3, col = INK, op = 1) => `<path d="${d}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${op < 1 ? ` opacity="${op}"` : ''}/>`;
/** A soft, blurred fold or crease stroke (painted shading inside a part). */
const fold = (d: string, w: number, col: string, op: number) => `<path d="${d}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round" opacity="${op}" filter="url(#fb)"/>`;
/** A glowing frost rune: a glow pass under a crisp core. */
const rune = (d: string, w = 3) => `<g filter="url(#glow)" opacity=".9">${line(d, w + 0.6, '#2FC8F5')}${line(d, w * 0.45, '#E6FCFF')}</g>`;

/** Tapered fur strands, `n` of them, scattered along a polyline, leaning `ang` degrees off its tangent. */
function strands(seed: number, poly: V[], n: number, len: number, ang: number, width: number, col: string, op: number): string {
  const r = rng(seed);
  let s = '';
  for (let i = 0; i < n; i++) {
    const t = (i + r() * 0.8) / n * (poly.length - 1);
    const j = Math.min(poly.length - 2, Math.floor(t)), f = t - j;
    const a = poly[j], b = poly[j + 1];
    const p: V = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
    const tang = Math.atan2(b[1] - a[1], b[0] - a[0]) + rad(ang + (r() - 0.5) * 24);
    const l = len * (0.6 + r() * 0.6);
    const tip: V = [p[0] + Math.cos(tang) * l, p[1] + Math.sin(tang) * l];
    const nx = -Math.sin(tang) * width, ny = Math.cos(tang) * width;
    const bend = (r() - 0.5) * l * 0.5;
    const cxp = p[0] + Math.cos(tang) * l * 0.5 - Math.sin(tang) * bend, cyp = p[1] + Math.sin(tang) * l * 0.5 + Math.cos(tang) * bend;
    s += `M${f1(p[0] + nx)},${f1(p[1] + ny)} Q${f1(cxp)},${f1(cyp)} ${f1(tip[0])},${f1(tip[1])} Q${f1(cxp)},${f1(cyp)} ${f1(p[0] - nx)},${f1(p[1] - ny)} Z `;
  }
  return `<path d="${s}" fill="${col}" opacity="${op}"/>`;
}

/** Sample a cubic Bezier into a polyline. */
function bez(p0: V, p1: V, p2: V, p3: V, n = 16): V[] {
  const out: V[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    out.push([u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0], u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1]]);
  }
  return out;
}

/**
 * A furry silhouette around a spine: widths per spine point, tufts swept toward the tip. Returns a closed path.
 * `tuft` is the tuft length; tufts alternate in size from the seed.
 */
function furShape(seed: number, spine: V[], widths: number[], tuft: number, sweep = 0.9): string {
  const r = rng(seed);
  const n = spine.length;
  const left: string[] = [], right: string[] = [];
  const side = (i: number, sgn: number, out: boolean) => {
    const a = spine[Math.max(0, i - 1)], b = spine[Math.min(n - 1, i + 1)];
    const tl = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const tx = (b[0] - a[0]) / tl, ty = (b[1] - a[1]) / tl;
    const nx = -ty * sgn, ny = tx * sgn;
    const wv = widths[i] + (out ? tuft * (0.55 + r() * 0.6) : 0);
    const sw = out ? tuft * sweep * (0.6 + r() * 0.6) : 0;
    return [spine[i][0] + nx * wv + tx * sw, spine[i][1] + ny * wv + ty * sw] as V;
  };
  for (let i = 0; i < n; i++) {
    const v = side(i, 1, false), t = i < n - 1 ? side(i, 1, true) : v;
    left.push(`Q${f1((v[0] + t[0]) / 2 + (t[1] - v[1]) * 0.25)},${f1((v[1] + t[1]) / 2 - (t[0] - v[0]) * 0.25)} ${f1(t[0])},${f1(t[1])} L${f1(v[0])},${f1(v[1])}`);
  }
  for (let i = n - 1; i >= 0; i--) {
    const v = side(i, -1, false), t = i < n - 1 ? side(i, -1, true) : v;
    right.push(`L${f1(v[0])},${f1(v[1])} Q${f1((v[0] + t[0]) / 2 - (t[1] - v[1]) * 0.25)},${f1((v[1] + t[1]) / 2 + (t[0] - v[0]) * 0.25)} ${f1(t[0])},${f1(t[1])}`);
  }
  const s0 = side(0, 1, false);
  return `M${f1(s0[0])},${f1(s0[1])} ${left.join(' ')} ${right.join(' ')} Z`;
}

// ------------------------------------------------------------------ skeleton
/**
 * Joint angles, degrees clockwise. Limbs: 0 = hanging straight down. Torso / head: 0 = upright. Feet: 0 = flat.
 * Like the painted cast she stands in a front three-quarter view: `m*` is the weapon arm (on the viewer's left, it carries
 * the weapon across the body), `o*` the other arm; `l*` / `r*` are the legs on the viewer's left / right.
 * `wind` (0..1) drives the cape, scarf and mane flutter.
 */
export interface SablePose {
  torso: number; head: number;
  mUpper: number; mFore: number; oUpper: number; oFore: number;
  lThigh: number; lShin: number; lFoot: number; rThigh: number; rShin: number; rFoot: number;
  tail: number; cloak: number; flare: number;
}

const POSES: Record<Pose, SablePose> = {
  idle: { torso: 3, head: -6, mUpper: -9, mFore: -4, oUpper: -24, oFore: 32, lThigh: 17, lShin: 3, lFoot: 0, rThigh: -15, rShin: -5, rFoot: 0, tail: 34, cloak: 10, flare: 22 },
  battle: { torso: 10, head: -8, mUpper: -66, mFore: -122, oUpper: 34, oFore: -36, lThigh: 32, lShin: 18, lFoot: 8, rThigh: -36, rShin: -6, rFoot: 0, tail: 52, cloak: 24, flare: 40 },
  attack: { torso: 24, head: -16, mUpper: -94, mFore: -96, oUpper: 62, oFore: 72, lThigh: 58, lShin: 70, lFoot: 26, rThigh: -62, rShin: -4, rFoot: 0, tail: 72, cloak: 46, flare: 64 },
  guard: { torso: 5, head: 4, mUpper: 6, mFore: -74, oUpper: -14, oFore: -132, lThigh: 24, lShin: 12, lFoot: 6, rThigh: -24, rShin: 0, rFoot: 0, tail: 46, cloak: 16, flare: 28 },
  victory: { torso: -3, head: -14, mUpper: 160, mFore: 172, oUpper: -24, oFore: 30, lThigh: 14, lShin: 4, lFoot: 0, rThigh: -12, rShin: -4, rFoot: 0, tail: 30, cloak: 14, flare: 30 },
};

/** The head is drawn a size up from its authored paths: heroic at phone size. */
const HEAD_SC = 0.98;
const UPPER = 106, FORE = 96, FIST = 30, THIGH = 164, SHIN = 158;
const NECK: V = [6, -262], SH_M: V = [-66, -228], SH_O: V = [60, -224], HIP_L: V = [-26, 10], HIP_R: V = [28, 10], TAIL: V = [-30, -8];

// ------------------------------------------------------------------ parts (front three-quarter, facing right)
const TORSO = 'M-76,-238 C-52,-268 58,-270 80,-236 C88,-204 78,-158 60,-118 C48,-88 40,-56 42,-20 L46,10 L-46,10 L-42,-20 C-40,-56 -50,-88 -60,-118 C-76,-158 -84,-204 -68,-240 Z';
const BREAST = 'M-60,-228 C-38,-250 48,-252 66,-226 C76,-194 70,-156 56,-124 C46,-100 40,-70 40,-40 C18,-30 -16,-30 -40,-40 C-40,-70 -46,-100 -54,-124 C-68,-156 -72,-196 -60,-228 Z';
const PLACKART = 'M-38,-110 C-16,-120 22,-120 44,-110 C40,-84 38,-62 38,-40 C16,-30 -14,-30 -38,-40 C-38,-62 -40,-84 -38,-110 Z';
const LAME = (y: number, hw: number) => `M${-hw},${y} C${-hw * 0.4},${y + 8} ${hw * 0.4},${y + 8} ${hw},${y} L${hw - 2},${y + 22} C${hw * 0.4},${y + 30} ${-hw * 0.4},${y + 30} ${-hw + 2},${y + 22} Z`;
const BELT = 'M-48,-18 C-16,-10 18,-10 50,-18 L52,8 C18,16 -16,16 -50,8 Z';
const TASSET = 'M-30,0 L30,0 C34,26 32,52 24,74 C4,82 -14,80 -30,72 C-36,48 -36,24 -30,0 Z';
const PANEL = 'M-18,4 L18,4 L24,124 C10,132 0,148 0,148 C0,148 -10,132 -24,124 Z';
// head (neck at the origin), muzzle turned to the viewer's right
const HEAD = 'M-48,-36 C-60,-76 -44,-114 -8,-124 C22,-132 50,-120 60,-100 C66,-94 74,-90 86,-86 C100,-82 114,-78 124,-74 C134,-70 136,-56 128,-50 C116,-44 100,-42 88,-38 C80,-26 70,-16 58,-10 L68,4 L46,0 L46,16 L28,4 L22,20 L8,4 L-2,18 L-14,2 L-30,12 L-34,-6 L-52,-2 Z';
const MASK = 'M-34,-116 C-6,-130 34,-126 56,-104 C64,-96 76,-90 90,-86 C104,-82 116,-78 124,-74 L120,-68 C104,-72 88,-74 74,-76 C60,-78 48,-84 40,-94 C24,-102 4,-106 -14,-108 C-24,-110 -30,-112 -34,-116 Z';
const CHEEK = 'M-50,-24 C-36,-46 -8,-56 20,-56 C44,-56 62,-48 82,-40 C74,-26 66,-16 58,-10 L68,4 L46,0 L46,16 L28,4 L22,20 L8,4 L-2,18 L-14,2 L-30,12 L-34,-6 L-52,-2 Z';
const JAW = 'M70,-46 C86,-44 104,-46 126,-50 C116,-42 100,-38 86,-36 C78,-36 72,-40 70,-46 Z';
const EAR_N = 'M-40,-102 C-48,-136 -54,-170 -54,-204 C-32,-180 -12,-152 -4,-120 Z';
const EAR_N_IN = 'M-34,-110 C-40,-136 -44,-160 -46,-184 C-32,-164 -20,-144 -14,-122 Z';
const EAR_F = 'M16,-124 C18,-158 22,-186 30,-210 C44,-184 50,-150 46,-114 Z';
const CIRCLET = 'M-46,-92 C-30,-122 30,-130 62,-100 L58,-90 C28,-116 -26,-110 -42,-82 Z';
const NOSE = 'M118,-78 C128,-82 138,-74 137,-64 C136,-56 128,-53 120,-56 C112,-60 112,-72 118,-78 Z';
const EYE_N = 'M20,-90 C28,-101 46,-103 55,-95 C47,-86 32,-83 20,-90 Z';
const EYE_F = 'M66,-101 C70,-105 77,-105 81,-100 C77,-97 70,-97 66,-101 Z';
const BROW_N = 'M10,-96 C26,-114 50,-114 64,-104 L58,-96 C46,-104 30,-104 18,-90 Z';
const MANE_SPINE: V[] = bez([-10, -118], [-60, -120], [-96, -80], [-128, -26], 10);
const MANE_W = [26, 30, 32, 30, 26, 22, 18, 14, 10, 6, 2];
const PAULDRON = 'M-58,26 C-68,-16 -40,-52 4,-58 C46,-60 70,-30 70,8 C70,20 64,30 56,34 C28,44 -30,42 -58,26 Z';
const PAULDRON_LAME = 'M-56,22 C-30,36 36,36 66,22 L62,44 C34,58 -26,58 -52,44 Z';
const PAULDRON_O = 'M-42,20 C-48,-20 -18,-42 12,-40 C42,-36 52,-12 48,22 C26,30 -16,30 -42,20 Z';
const CRYSTALS = ['M-40,-14 L-84,-56 L-26,-36 Z', 'M-24,-38 L-46,-104 L0,-50 Z', 'M2,-50 L14,-92 L26,-48 Z'];
const SLEEVE = (len: number) => capsule(len, 17, 14);
const REREBRACE = 'M-22,30 L22,30 L20,92 L-20,92 Z';
const COP = 'M0,-22 C10,-18 20,-10 24,-2 C20,10 12,18 0,20 C-12,18 -20,10 -24,-2 C-20,-10 -10,-18 0,-22 Z';
const VAMBRACE = 'M-21,14 C-6,8 8,8 22,14 L26,88 C10,94 -10,94 -25,88 Z';
const FIST_D = 'M-25,2 C-27,-18 -14,-27 0,-27 C16,-27 27,-17 26,2 C25,17 14,25 0,25 C-14,25 -25,17 -25,2 Z';
const CUISSE = 'M-26,14 C-8,6 10,6 26,14 L23,118 C8,126 -8,126 -23,118 Z';
const GREAVE = 'M-20,10 C-27,38 -25,80 -16,148 L16,148 C21,104 29,56 23,10 C8,2 -8,2 -20,10 Z';
const KNEE = 'M0,-28 C10,-22 20,-14 26,-4 C22,8 14,18 0,24 C-14,18 -22,8 -26,-4 C-20,-14 -10,-22 0,-28 Z';
const FOOT_R = 'M-24,-12 L22,-14 C54,-10 74,8 72,32 L-28,32 C-32,16 -30,-2 -24,-12 Z';
const TAIL_SPINE: V[] = bez([0, 0], [-40, 30], [-80, 120], [-50, 230], 12);
const TAIL_W = [12, 26, 36, 42, 44, 44, 42, 38, 33, 27, 20, 12, 3];

/** The cape fall in a frame at the shoulder line; `f` flares the hem back (to the viewer's left). */
function capePath(f: number): string {
  const hx = -110 - f, hy = 330 - f * 0.9;
  return `M44,-8 C10,-22 -30,-12 -50,28 C-70,96 ${-84 - f * 0.4},${180 - f * 0.4} ${hx},${hy} ` +
    `C${hx + 18},${hy - 10} ${hx + 28},${hy + 6} ${hx + 44},${hy + 4} C${hx + 58},${hy - 8} ${hx + 70},${hy + 10} ${hx + 86},${hy + 12} ` +
    `C${hx + 100},${hy + 2} ${hx + 116},${hy + 18} 18,${338 - f * 0.3} C26,240 42,110 44,-8 Z`;
}
/** The turned cyan lining showing down the inner edge. */
function liningPath(f: number): string {
  return `M44,-8 C42,110 26,240 18,${338 - f * 0.3} C10,${330 - f * 0.3} 2,${318 - f * 0.25} -6,${306 - f * 0.2} C6,220 20,110 22,-2 Z`;
}
/** Scarf tails streaming back from the knot; `f` is the wind. */
function scarfTail(f: number, len: number, ph: number): string {
  const w = 1 + f / 70;
  const N = 10;
  const mid: V[] = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    mid.push([-t * len * w * 0.8, t * len * 1.0 / w + Math.sin(t * 4.2 + ph) * 18 * t]);
  }
  const half = (i: number) => 26 - i * 1.6;
  const top = mid.map((p, i) => [p[0] + Math.sin(i * 0.9 + ph) * 3, p[1] - half(i)] as V);
  const bot = mid.map((p, i) => [p[0], p[1] + half(i) * 0.9] as V).reverse();
  const tip = mid[N];
  return `M${smooth(top)} L${f1(tip[0] - 18)},${f1(tip[1] + 4)} L${smooth(bot)} Z`;
}
/** A polyline as a smooth curve (quadratic through the midpoints), without the leading M. */
function smooth(pts: V[]): string {
  let d = `${f1(pts[0][0])},${f1(pts[0][1])}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const m: V = [(pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2];
    d += ` Q${f1(pts[i][0])},${f1(pts[i][1])} ${f1(m[0])},${f1(m[1])}`;
  }
  const l = pts[pts.length - 1];
  return d + ` L${f1(l[0])},${f1(l[1])}`;
}

// ------------------------------------------------------------------ figure
interface Built { body: string; pts: V[]; main: V; off: V }

function figure(p: SablePose, draw: boolean): Built {
  const c: Ctx = { out: [], pts: [], uid: 0, draw };
  const hip: V = [0, 0];
  const T = (v: V): V => add(hip, rot(v, p.torso));
  const tt = p.torso;

  // ---- cape (behind everything): far fall then the near fall with its lining and folds
  part(c, T([52, -236]), tt - p.cloak * 0.4, `M-44,-8 C-10,-20 30,-10 46,26 C58,110 66,200 ${70 + p.flare * 0.2},${300 - p.flare * 0.4} L-10,320 C-20,220 -32,110 -44,-8 Z`, far(M.cloak, 0.7), { k: 10, rim: 0 });
  const capeIn = (f: number) => `<path d="${liningPath(f)}" fill="${M.lining.base}"/><path d="${liningPath(f)}" fill="${M.lining.hi}" opacity=".45" transform="translate(6 -2)" filter="url(#fb)"/>` +
    fold(`M-30,40 C-50,120 ${-70 - f * 0.5},220 ${-90 - f * 0.9},${310 - f * 0.8}`, 14, M.cloak.deep, 0.75) +
    fold(`M-6,30 C-18,120 ${-30 - f * 0.4},220 ${-44 - f * 0.7},${320 - f * 0.8}`, 12, M.cloak.deep, 0.65) +
    fold(`M-18,40 C-34,130 ${-50 - f * 0.4},220 ${-66 - f * 0.8},${314 - f * 0.8}`, 8, M.cloak.hi, 0.4) +
    fold(`M6,40 C0,130 ${-10 - f * 0.3},230 ${-20 - f * 0.5},${326 - f * 0.6}`, 7, M.cloak.hi, 0.35);
  part(c, T([-48, -238]), tt + p.cloak, capePath(p.flare), M.cloak, { k: 14, rim: 7, inner: capeIn(p.flare), ao: 18 });

  // ---- tail: a furry plume sweeping out behind the near hip
  const tailShape = furShape(11, TAIL_SPINE, TAIL_W, 9, 1.4);
  part(c, T(TAIL), tt + p.tail, tailShape, M.fur, { k: 12, rim: 5, sc: 1.1, ao: 16, sw: 3, inner:
    `<path d="${furShape(12, TAIL_SPINE.slice(8), TAIL_W.slice(8).map((x) => x + 6), 12)}" fill="${M.furDark.shade}" opacity=".0"/>` +
    `<path d="M-90,150 C-80,200 -40,262 30,250 L40,320 L-140,320 Z" fill="${M.furDark.base}" opacity=".0"/>` +
    strands(21, TAIL_SPINE.map(([x, y]) => [x + 16, y] as V), 22, 34, 160, 2.2, M.fur.shade, 0.7) +
    strands(22, TAIL_SPINE.map(([x, y]) => [x - 18, y] as V), 22, 30, 170, 1.8, M.fur.hi, 0.8) +
    strands(23, TAIL_SPINE.map(([x, y]) => [x + 30, y + 6] as V), 14, 28, 150, 2, M.fur.deep, 0.5) });

  // ---- ember sash tails from the knot on the far hip
  const sashAt = T([40, 0]), sashDeg = tt - 14 - p.cloak * 0.5;
  part(c, sashAt, sashDeg, `M-6,-8 C12,24 20,70 24,${116 + p.flare * 0.4} L8,${104 + p.flare * 0.4} L-6,${128 + p.flare * 0.4} C-8,80 -14,30 -20,0 Z`, M.ember, { k: 5, sw: 3.4, rim: 3,
    inner: fold('M-6,10 C0,50 4,90 6,120', 4, M.ember.deep, 0.6) });

  // ---- other arm (viewer's right): behind the torso edge, in shadow
  const shO = T(SH_O), elbO = add(shO, rot([0, UPPER], p.oUpper)), wrO = add(elbO, rot([0, FORE], p.oFore));
  const fistO = add(wrO, rot([0, FIST], p.oFore));
  const steelF = far(M.steel), clothF = far(M.cloth);
  part(c, shO, p.oUpper, SLEEVE(UPPER), clothF, { k: 6, rim: 0 });
  part(c, shO, p.oUpper, REREBRACE, steelF, { k: 6, rim: 0 });
  part(c, elbO, p.oFore, capsule(FORE, 17, 14), clothF, { k: 6, rim: 0 });
  part(c, elbO, p.oFore, VAMBRACE, steelF, { k: 6, rim: 0, inner: rune('M0,30 L0,74 M-7,40 L0,48 L7,40 M-7,64 L0,56 L7,64', 2.4) });
  part(c, elbO, p.oFore, COP, steelF, { k: 4, sc: 0.8, rim: 0 });
  part(c, fistO, p.oFore, FIST_D, steelF, { k: 5, rim: 0, inner: line('M-14,-4 C-4,0 6,0 16,-4', 2, M.steel.deep) });

  // ---- legs (far, then near)
  const leg = (hipAt: V, thigh: number, shin: number, foot: number, footD: string, near: boolean) => {
    const knee = add(hipAt, rot([0, THIGH], thigh)), ank = add(knee, rot([0, SHIN], shin));
    const st = near ? M.steel : far(M.steel, 0.84), pl = near ? M.plate : far(M.plate, 0.84), cl = near ? M.cloth : far(M.cloth, 0.84);
    const rim = near ? 5 : 3;
    part(c, hipAt, thigh, capsule(THIGH, 22, 16), cl, { k: 8, rim });
    part(c, hipAt, thigh, CUISSE, pl, { k: 8, rim, spot: [10, 40, 8, 22], inner:
      line('M-24,64 C-8,70 10,70 26,64', 2.4, M.plate.deep, 0.7) + fold('M-14,20 C-18,60 -16,90 -12,110', 6, M.plate.deep, 0.45) });
    part(c, knee, shin, GREAVE, st, { k: 8, rim, spot: [10, 50, 6, 26], inner:
      `<path d="M-4,34 L0,18 L4,34 L3,124 L-3,124 Z" fill="${M.plate.base}"/>` + rune('M0,46 L0,104', 2) });
    part(c, ank, foot, footD, st, { k: 7, rim, spot: [20, 2, 12, 5], inner: line('M-10,8 C6,4 22,4 40,12', 2.2, M.steel.deep, 0.7) });
    part(c, knee, shin, KNEE, st, { k: 5, sc: 0.86, rim, spot: [6, -10, 7, 5], inner: `<path d="M0,-12 L6,0 L0,10 L-6,0 Z" fill="${M.ice.base}" filter="url(#glow)"/>` });
  };
  leg(T(HIP_R), p.rThigh, p.rShin, p.rFoot, FOOT_R, false);
  leg(T(HIP_L), p.lThigh, p.lShin, p.lFoot, FOOT_R, true);

  // ---- tabard, tassets, torso, belt
  part(c, T([0, 0]), tt, PANEL, M.cloth, { k: 6, rim: 3, inner:
    `<path d="M-24,112 L24,112 L24,124 C10,132 0,148 0,148 C0,148 -10,132 -24,124 Z" fill="${M.lining.shade}"/>` +
    fold('M-8,10 C-10,50 -12,80 -14,100', 5, M.cloth.deep, 0.7) + rune('M0,34 L10,52 L0,70 L-10,52 Z M0,44 L0,60', 2.2) });
  part(c, T([34, 2]), tt - 8, TASSET, far(M.plate, 0.86), { k: 7, rim: 0, sc: 0.78, inner: line('M-30,26 C-10,32 12,32 32,26 M-32,50 C-10,56 12,56 30,50', 2.4, M.plate.deep, 0.8) });
  part(c, T([-32, 2]), tt + 10, TASSET, M.plate, { k: 7, rim: 5, sc: 0.8, spot: [6, 24, 8, 16], inner: line('M-30,26 C-10,32 12,32 32,26 M-32,50 C-10,56 12,56 30,50', 2.4, M.plate.deep, 0.8) });
  part(c, hip, tt, TORSO, M.cloth, { k: 12, rim: 6, ao: 18 });
  part(c, hip, tt, BREAST, M.plate, { k: 14, rim: 6, ao: 16, spot: [30, -200, 18, 26], inner:
    line('M4,-244 C6,-200 6,-160 4,-128', 3, M.plate.deep, 0.7) +
    fold('M-50,-200 C-30,-170 -10,-150 0,-140', 10, M.plate.deep, 0.5) +
    line('M-52,-214 C-30,-232 30,-234 58,-214', 2.6, M.plate.hi, 0.6) +
    fold('M-36,-100 C-20,-90 20,-90 44,-100', 6, M.plate.deep, 0.5) });
  part(c, hip, tt, PLACKART, M.steel, { k: 8, rim: 3, ao: 10, sw: 3.2, spot: [22, -96, 10, 14], inner:
    line('M2,-116 L2,-34', 2.2, M.steel.deep, 0.6) + line('M-36,-76 C-14,-68 18,-68 40,-76', 2, M.steel.deep, 0.6) + rune('M-22,-96 L-12,-86 L-22,-76 M28,-96 L18,-86 L28,-76', 2) });
  // forge-heart: an ember gem on the chest with a soft glow
  raw(c, T([4, -194]), tt, `<circle r="40" fill="url(#emberGlow)"/><path d="M0,-22 L15,0 L0,22 L-15,0 Z" fill="${M.ember.base}" stroke="${INK}" stroke-width="3.6" stroke-linejoin="round"/><path d="M0,-22 L15,0 L0,4 Z" fill="${M.ember.hi}" opacity=".85"/><path d="M0,-12 L6,0 L0,12 L-6,0 Z" fill="#FFF4E6"/>`);
  part(c, hip, tt, BELT, M.leather, { k: 5, rim: 4, sw: 3.6, inner: line('M-50,-4 C-16,4 18,4 52,-4', 1.8, M.leather.hi, 0.6) });
  part(c, T([0, -4]), tt, 'M-15,-16 L15,-16 L17,14 L-17,14 Z', M.steel, { k: 4, sw: 3.4, spot: [4, -6, 6, 4], inner: `<path d="M0,-8 L6,0 L0,8 L-6,0 Z" fill="${M.ice.base}" filter="url(#glow)"/>` });

  // ---- far pauldron
  part(c, shO, tt, PAULDRON_O, far(M.plate, 0.86), { k: 8, rim: 0, sc: 0.8, spot: [10, -20, 10, 8], inner: line('M-36,6 C-10,14 20,14 44,6', 2.6, M.plate.deep, 0.8) });

  // ---- scarf collar and ruff, mane, head
  const neck = T(NECK);
  const hd = tt + p.head;
  const wind = p.flare;
  part(c, add(neck, rot([-30, 22], tt)), tt - 14 + p.flare * 0.3, scarfTail(wind, 175, 0.4), M.scarf, { k: 6, rim: 4, sw: 3.4, inner:
    fold('M-10,0 C-50,10 -90,20 -140,40', 6, M.scarf.deep, 0.5) + fold('M-10,-8 C-50,0 -90,10 -130,26', 4, M.scarf.hi, 0.6) });
  part(c, add(neck, rot([-26, 34], tt)), tt - 4 + p.flare * 0.3, scarfTail(wind * 0.8, 140, 1.8), far(M.scarf, 0.82), { k: 6, rim: 3, sw: 3.4 });
  // mane: a silver fall from the crown down the back of the neck
  part(c, neck, hd, furShape(31, MANE_SPINE, MANE_W, 9, 1.8), M.fur, { k: 10, rim: 5, sc: HEAD_SC, ao: 14, sw: 3, inner:
    strands(32, MANE_SPINE, 18, 30, 170, 2, M.fur.shade, 0.75) + strands(33, MANE_SPINE.map(([x, y]) => [x + 10, y - 10] as V), 14, 26, 175, 1.6, M.fur.hi, 0.9) });
  // the ruff (fur collar) sits over the armour neckline
  const RUFF_SPINE: V[] = bez([-74, -18], [-40, 6], [40, 8], [78, -14], 10);
  part(c, add(neck, rot([0, 30], tt)), tt, furShape(41, RUFF_SPINE, [14, 18, 20, 22, 22, 22, 22, 20, 18, 16, 12], 11, 0.3).replace(/^M/, 'M'), M.fur, { k: 10, rim: 5, ao: 12, sw: 3, inner:
    strands(42, RUFF_SPINE.map(([x, y]) => [x, y + 6] as V), 22, 22, 90, 2, M.fur.shade, 0.7) + strands(43, RUFF_SPINE.map(([x, y]) => [x, y - 6] as V), 14, 18, 80, 1.6, M.fur.hi, 0.9) });
  // scarf band over the ruff
  part(c, add(neck, rot([0, 10], tt)), tt, 'M-54,-6 C-20,14 26,14 58,-8 L60,12 C26,34 -22,34 -56,14 Z', M.scarf, { k: 5, rim: 4, sw: 3.4, inner: fold('M-50,8 C-20,24 24,24 56,6', 5, M.scarf.deep, 0.5) });
  part(c, neck, hd, EAR_F, far(M.furDark, 0.8), { k: 6, rim: 3, sc: HEAD_SC, inner: `<path d="M26,-126 C28,-152 32,-174 36,-194 C44,-170 46,-146 44,-124 Z" fill="${M.cloth.base}"/>` });
  part(c, neck, hd, HEAD, M.fur, { k: 12, rim: 5, ao: 16, sw: 3.8, sc: HEAD_SC, inner:
    `<path d="${MASK}" fill="${M.furDark.base}"/><path d="${MASK}" fill="${M.furDark.hi}" opacity=".5" transform="translate(4 -3)" filter="url(#fb)"/>` +
    `<path d="${CHEEK}" fill="#ffffff" opacity=".65"/>` +
    `<path d="${JAW}" fill="${M.fur.shade}"/>` +
    strands(51, [[-46, -16], [-20, -6], [10, -2], [40, -6]], 20, 18, 100, 1.8, M.fur.shade, 0.75) + strands(53, [[-40, -30], [0, -36], [40, -34]], 12, 14, 120, 1.4, '#fff', 0.9) +
    strands(52, [[-40, -60], [-30, -90], [-10, -110], [20, -118]], 14, 14, 200, 1.4, M.furDark.shade, 0.6) +
    fold('M-30,-50 C-10,-60 10,-62 30,-58', 8, M.fur.shade, 0.35) });
  part(c, neck, hd, CIRCLET, M.steel, { k: 5, rim: 3, sw: 3, sc: HEAD_SC, spot: [20, -114, 12, 4] });
  part(c, neck, hd, EAR_N, M.furDark, { k: 7, rim: 5, sc: HEAD_SC, inner: `<path d="${EAR_N_IN}" fill="${M.cloth.base}"/>` + fold('M-30,-116 C-36,-140 -40,-160 -44,-180', 6, M.fur.base, 0.5) });
  raw(c, neck, hd, () =>
    `<path d="M8,-132 L17,-119 L8,-105 L-1,-119 Z" fill="${M.ice.base}" stroke="${INK}" stroke-width="2.6" stroke-linejoin="round" filter="url(#glow)"/><path d="M8,-128 L13,-119 L8,-111 Z" fill="${M.ice.hi}"/>` +
    // wolf markings: a dark liner sweeping back from the eye, a pale brow spot
    `<path d="M20,-90 C6,-86 -10,-88 -26,-98 C-12,-92 4,-92 18,-94 Z" fill="${M.furDark.deep}"/>` +
    `<ellipse cx="34" cy="-112" rx="9" ry="4" fill="#fff" opacity=".7" transform="rotate(-12 34 -112)"/>` +
    `<circle cx="38" cy="-94" r="22" fill="url(#eyeGlow)"/><circle cx="74" cy="-101" r="10" fill="url(#eyeGlow)"/>` +
    `<path d="${EYE_N}" fill="${M.ice.base}" stroke="${INK}" stroke-width="2.8" stroke-linejoin="round"/><path d="M24,-92 C32,-99 46,-100 52,-95" fill="none" stroke="${M.ice.deep}" stroke-width="3" opacity=".6"/>` +
    `<circle cx="40" cy="-94" r="5.4" fill="#0B2A44"/><circle cx="42" cy="-96" r="2.2" fill="#fff"/>` +
    `<path d="${EYE_F}" fill="${M.ice.base}" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/><circle cx="75" cy="-101" r="2.2" fill="#0B2A44"/>` +
    `<path d="${BROW_N}" fill="${M.furDark.deep}" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>` +
    `<path d="M64,-106 C70,-110 80,-109 86,-104 L84,-100 C78,-104 70,-104 66,-102 Z" fill="${M.furDark.deep}"/>` +
    `<path d="${NOSE}" fill="#121A28" stroke="${INK}" stroke-width="2.4"/><ellipse cx="127" cy="-72" rx="5" ry="2.6" fill="#93A3BE"/>` +
    line('M130,-52 C116,-47 100,-43 86,-41 C78,-41 74,-43 70,-47', 2.4) +
    `<path d="M92,-42 L95,-33 L99,-42 Z" fill="#F4F8FF" stroke="${INK}" stroke-width="1.4" stroke-linejoin="round"/>` +
    line('M62,-60 C74,-56 88,-56 100,-58', 1.6, M.fur.shade, 0.7),
    [[-64, -212], [136, -30]], HEAD_SC);

  // ---- weapon arm (viewer's left): over the torso, crystal pauldron on top
  const shM = T(SH_M), elbM = add(shM, rot([0, UPPER], p.mUpper)), wrM = add(elbM, rot([0, FORE], p.mFore));
  const fistM = add(wrM, rot([0, FIST], p.mFore));
  part(c, shM, p.mUpper, SLEEVE(UPPER), M.cloth, { k: 6, rim: 5 });
  part(c, shM, p.mUpper, REREBRACE, M.steel, { k: 6, rim: 5, spot: [8, 56, 5, 18] });
  for (const d of CRYSTALS) part(c, shM, tt, d, M.ice, { k: 6, sw: 3.4, sc: 0.86, rim: 0, ao: 6, inner: `<path d="${d}" fill="#E8FDFF" opacity=".35" transform="translate(4 -2) scale(.8)"/>` });
  raw(c, shM, tt, `<g filter="url(#glow)" opacity=".5">${CRYSTALS.map((d) => `<path d="${d}" fill="none" stroke="#8FF0FF" stroke-width="2" transform="scale(.86)"/>`).join('')}</g>`);
  part(c, shM, tt, PAULDRON_LAME, M.plate, { k: 6, rim: 4, sc: 0.84, sw: 3.6, spot: [20, 34, 14, 4] });
  part(c, shM, tt, PAULDRON, M.steel, { k: 10, rim: 4, sc: 0.84, spot: [18, -30, 18, 12], inner:
    `<path d="M-62,18 C-30,30 34,30 72,14 L72,40 L-62,40 Z" fill="${M.plate.base}"/>` + `<path d="M-50,-20 C-30,-46 10,-54 40,-44 C10,-40 -24,-30 -50,-20 Z" fill="${M.plate.base}" opacity=".85"/>` + line('M-60,18 C-30,30 34,30 72,14', 2.4, M.steel.deep, 0.9) + rune('M-14,-26 L0,-12 L14,-26', 2.4) });
  part(c, elbM, p.mFore, capsule(FORE, 17, 14), M.cloth, { k: 6, rim: 5 });
  part(c, elbM, p.mFore, VAMBRACE, M.steel, { k: 7, rim: 5, spot: [10, 44, 5, 20], inner: rune('M0,30 L0,74 M-7,40 L0,48 L7,40 M-7,64 L0,56 L7,64', 2.4) });
  part(c, elbM, p.mFore, COP, M.steel, { k: 4, sc: 0.82, rim: 5, spot: [6, -10, 7, 5] });
  part(c, fistM, p.mFore, FIST_D, M.steel, { k: 6, rim: 5, spot: [8, -10, 8, 5], inner: line('M-14,-4 C-4,0 6,0 16,-4', 2, M.steel.deep) + line('M-12,12 C-2,15 8,15 16,12', 2, M.steel.deep) });

  return { body: c.out.join(''), pts: c.pts, main: fistM, off: fistO };
}

const DEFS = `<defs>` +
  `<filter id="sb" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="1.6"/></filter>` +
  `<filter id="ab" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="4"/></filter>` +
  `<filter id="hb" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="1.1"/></filter>` +
  `<filter id="fb" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="3"/></filter>` +
  `<filter id="glow" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="2.6" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>` +
  `<radialGradient id="spot"><stop offset="0" stop-color="#fff" stop-opacity=".95"/><stop offset=".45" stop-color="#fff" stop-opacity=".35"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>` +
  `<radialGradient id="eyeGlow"><stop offset="0" stop-color="#62D8FF" stop-opacity=".8"/><stop offset="1" stop-color="#62D8FF" stop-opacity="0"/></radialGradient>` +
  `<radialGradient id="emberGlow"><stop offset="0" stop-color="#FF8A4C" stop-opacity=".75"/><stop offset="1" stop-color="#FF8A4C" stop-opacity="0"/></radialGradient></defs>`;

// ------------------------------------------------------------------ sprites
export const SABLE_POSES: readonly Pose[] = ['idle', 'battle', 'attack', 'guard', 'victory'];
/** Pixel height the idle figure is published at (the painted heroes' idle sprites are 900 px tall). */
const IDLE_PX = 900;
const PAD = 10;
/** Hand radius in world units (a fist is about 52 units across). */
const HAND_R = 34;

/**
 * Poses published as painted bitmaps (public/assets/img/sable_<pose>.webp, rendered by scripts/render_sable.cjs). Like Kite,
 * she ships idle / battle / attack: guard falls back to battle and victory to idle in the rig (rig.ts resolvePose), which
 * keeps the single-file build inside its budget. Bitmap sizes equal the layouts below, so the rig box never stretches.
 */
export const SABLE_PUBLISHED: readonly Pose[] = ['idle', 'battle', 'attack'];
const PAINTED = processed as Record<string, unknown>;
/** Published poses whose bitmap is missing from the asset list draw the live SVG instead (never an empty slot). */
const needsSvg = (key: string) => !PAINTED[key];

interface Frame { w: number; h: number; bb: { x0: number; y0: number; x1: number; y1: number }; layout: Layout; built: Built }
let frames: Record<string, Frame> | null = null;
const svgCache = new Map<string, string>();

function bboxOf(pts: V[]) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return { x0: x0 - PAD, y0: y0 - PAD, x1: x1 + PAD, y1: y1 + PAD };
}

/** Bounds and hand anchors of every pose (no markup is built: cheap enough for startup). */
function layoutFrames(): Record<string, Frame> {
  if (frames) return frames;
  const built = Object.fromEntries(SABLE_POSES.map((p) => [p, figure(POSES[p], false)])) as Record<Pose, Built>;
  const idle = bboxOf(built.idle.pts);
  const scale = IDLE_PX / (idle.y1 - idle.y0);
  const out: Record<string, Frame> = {};
  for (const pose of SABLE_POSES) {
    const b = built[pose];
    const bb = bboxOf(b.pts);
    const ww = bb.x1 - bb.x0, hh = bb.y1 - bb.y0;
    const w = Math.round(ww * scale), h = Math.round(hh * scale);
    const hand = (v: V) => ({ x: (v[0] - bb.x0) / ww, y: (v[1] - bb.y0) / hh, r: HAND_R / hh });
    out[`sable_${pose}`] = { w, h, bb, built: b, layout: { w, h, figH: hh / (idle.y1 - idle.y0), main: hand(b.main), off: hand(b.off) } };
  }
  return (frames = out);
}

/** Raw SVG markup of a pose sprite (the bitmap source, tests, dev sheets). */
export function sableSvg(pose: Pose): string {
  const key = `sable_${pose}`;
  let s = svgCache.get(key);
  if (!s) {
    const f = layoutFrames()[key];
    const body = figure(POSES[pose], true).body;
    const ww = f.bb.x1 - f.bb.x0, hh = f.bb.y1 - f.bb.y0;
    s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${f1(f.bb.x0)} ${f1(f.bb.y0)} ${f1(ww)} ${f1(hh)}" width="${f.w}" height="${f.h}">${DEFS}${body}</svg>`;
    svgCache.set(key, s);
  }
  return s;
}

/** Rig layouts of the sprites, keyed like the painted ones (`sable_idle`, ...). */
export function svgLayouts(): Record<string, Layout> {
  return Object.fromEntries(SABLE_PUBLISHED.map((p) => [`sable_${p}`, layoutFrames()[`sable_${p}`].layout]));
}

/**
 * Sizes in the same shape as art/processed.json entries for published poses whose bitmap is missing, so the asset registry
 * can list them (a pose with a bitmap is listed by art/processed.json instead).
 */
export function svgSizes(): Record<string, { w: number; h: number; bytes: number }> {
  return Object.fromEntries(SABLE_PUBLISHED.map((p) => `sable_${p}`).filter(needsSvg).map((k) => [k, { w: layoutFrames()[k].w, h: layoutFrames()[k].h, bytes: 60_000 }]));
}

const uris = new Map<string, string>();
/** data: URI for a published Sable pose whose bitmap is missing, or undefined (it has a bitmap, or is not one). */
export function svgArtUri(key: string): string | undefined {
  if (!key.startsWith('sable_') || !needsSvg(key)) return undefined;
  const pose = key.slice(6) as Pose;
  if (!SABLE_PUBLISHED.includes(pose)) return undefined;
  let u = uris.get(key);
  if (!u) { u = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(sableSvg(pose)); uris.set(key, u); }
  return u;
}
