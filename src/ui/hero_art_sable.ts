/**
 * Sable, the Rimeguard: a code-drawn hero (no bitmap art). An ice-wolf warden in frost-forged steel: steel-blue
 * cuirass with an ember forge-heart, glacier crystal pauldron, navy cloak with a cyan lining, bushy silver tail.
 *
 * Built like the painted heroes so the shared rig (rig.ts) can seat any weapon in her fists: one SVG per pose
 * (idle / battle / attack / guard / victory), each a set of layered parts on a small skeleton (forward kinematics).
 * A pose is only a table of joint angles; every part is drawn once in its own local frame and transformed.
 *
 * Style matched to the painted cast: bold ink outline, two-tone cel shading with the key light from the upper right,
 * a thin glacier rim light on the back edges and a specular sliver on the lit edge.
 *
 * Hand anchors (rig LAYOUT entries) are computed from the same skeleton, so the weapon always lands in the fist.
 */
import type { Layout, Pose } from './rig_data';

// ------------------------------------------------------------------ palette
const INK = '#0A1322';
const RIM = '#8FEAFF';
const P = {
  fur: { base: '#E4EDF6', shade: '#93A8C4', hi: '#FFFFFF' },
  furDark: { base: '#5C7397', shade: '#3B4D6B', hi: '#8EA6C8' },
  cloth: { base: '#22324D', shade: '#152238', hi: '#3A5277' },
  steel: { base: '#A7B9CF', shade: '#5F7393', hi: '#F1F7FF' },
  plate: { base: '#2F5C8E', shade: '#1B375C', hi: '#79A9DE' },
  ice: { base: '#62D8FF', shade: '#1FA4D8', hi: '#F0FCFF' },
  cloak: { base: '#1F3A63', shade: '#13264A', hi: '#3B5F92' },
  lining: { base: '#1FB4E8', shade: '#137FAE', hi: '#9BEBFF' },
  ember: { base: '#FF8A4C', shade: '#C4541F', hi: '#FFD2B0' },
};
type Pal = { base: string; shade: string; hi?: string };

/** Far-side limbs sit in shadow: a darker copy of a palette. */
function far(p: Pal): Pal {
  const dk = (hex: string, f: number) => {
    const n = parseInt(hex.slice(1), 16);
    const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.round(v * f));
    return '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
  };
  return { base: dk(p.base, 0.78), shade: dk(p.shade, 0.78), hi: p.hi ? dk(p.hi, 0.8) : undefined };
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

/** Tapered capsule from (0,0) radius r0 to (0,len) radius r1, in a frame whose +y runs along the segment. */
function capsule(len: number, r0: number, r1: number): string {
  return `M${-r0},0 A${r0},${r0} 0 0 1 ${r0},0 L${r1},${len} A${r1},${r1} 0 0 1 ${-r1},${len} Z`;
}

// ------------------------------------------------------------------ drawing context
interface Ctx {
  out: string[];
  pts: V[];
  uid: number;
}

/** Points of a path string (control points too: a safe over-estimate of its bounds). */
function pathPoints(d: string): V[] {
  const nums = (d.replace(/[AZ]/g, (m) => (m === 'A' ? ' A ' : ' ')).match(/A[^A-Za-z]*|-?\d*\.?\d+/g) ?? []);
  const out: V[] = [];
  const flat: number[] = [];
  for (const t of nums) {
    if (t.startsWith('A')) {
      // arc: rx ry rot large sweep x y -> keep the end point, pad by the radius
      const a = (t.slice(1).match(/-?\d*\.?\d+/g) ?? []).map(Number);
      if (a.length >= 7) { const r = a[0]; out.push([a[5] - r, a[6] - r], [a[5] + r, a[6] + r]); }
      continue;
    }
    flat.push(Number(t));
  }
  for (let i = 0; i + 1 < flat.length; i += 2) out.push([flat[i], flat[i + 1]]);
  return out;
}

/**
 * One cel-shaded part in a local frame placed at world `at`, rotated `deg`. `inner` is extra art clipped to the part
 * (markings, plate seams). Light comes from the upper right in WORLD space, so the shift is turned into the local frame.
 */
function part(c: Ctx, at: V, deg: number, d: string, pal: Pal, o: { rim?: boolean; k?: number; inner?: string; sw?: number; noLine?: boolean; sc?: number; sheen?: boolean } = {}): void {
  const id = `p${c.uid++}`;
  const sc = o.sc ?? 1;
  const k = (o.k ?? 9) / sc;
  const loc = (w: V): V => { const r = rot(w, -deg); return [r[0] / sc, r[1] / sc]; };
  const [lx, ly] = loc([k, -k]);
  const [hx, hy] = loc([k - 3.4, -(k - 3.4)]);
  const [rx, ry] = loc([4.2, 1]);
  const t = (x: number, y: number) => ` transform="translate(${f1(x)} ${f1(y)})"`;
  // the outline is defined once and reused (clip, the cel layers and the ink line), which keeps each pose light
  const u = (fill: string, extra = '') => `<use href="#${id}d" fill="${fill}"${extra}/>`;
  let s = `<g transform="translate(${f1(at[0])} ${f1(at[1])}) rotate(${f1(deg)})${sc !== 1 ? ` scale(${sc})` : ''}"><defs><path id="${id}d" d="${d}"/></defs><clipPath id="${id}"><use href="#${id}d"/></clipPath><g clip-path="url(#${id})">`;
  s += u(o.rim ? RIM : pal.shade);
  if (o.rim) s += u(pal.shade, t(rx, ry));
  if (pal.hi) s += u(pal.hi, t(lx, ly)) + u(pal.base, t(hx, hy));
  else s += u(pal.base, t(lx, ly));
  if (o.sheen) s += u('url(#sheen)');
  if (o.inner) s += o.inner;
  s += `</g>`;
  if (!o.noLine) s += u('none', ` stroke="${INK}" stroke-width="${f1((o.sw ?? 6) / sc)}" stroke-linejoin="round" stroke-linecap="round"`);
  s += `</g>`;
  c.out.push(s);
  for (const p of pathPoints(d)) c.pts.push(add(at, rot([p[0] * sc, p[1] * sc], deg)));
}

/** Free SVG (no shading) in a local frame; `bounds` adds points for the bounding box. */
function raw(c: Ctx, at: V, deg: number, svg: string, bounds: V[] = [], sc = 1): void {
  c.out.push(`<g transform="translate(${f1(at[0])} ${f1(at[1])}) rotate(${f1(deg)})${sc !== 1 ? ` scale(${sc})` : ''}">${svg}</g>`);
  for (const p of bounds) c.pts.push(add(at, rot([p[0] * sc, p[1] * sc], deg)));
}
const line = (d: string, w = 3.4, col = INK) => `<path d="${d}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;

// ------------------------------------------------------------------ skeleton
/**
 * Joint angles, degrees clockwise. Limbs: 0 = hanging straight down. Torso / head: 0 = upright. Feet: 0 = flat.
 * Like the painted cast she stands in a front three-quarter view: `m*` is the weapon arm (on the viewer's left, it carries
 * the weapon across the body), `o*` the other arm; `l*` / `r*` are the legs on the viewer's left / right.
 */
export interface SablePose {
  torso: number; head: number;
  mUpper: number; mFore: number; oUpper: number; oFore: number;
  lThigh: number; lShin: number; lFoot: number; rThigh: number; rShin: number; rFoot: number;
  tail: number; cloak: number; flare: number;
}

const POSES: Record<Pose, SablePose> = {
  idle: { torso: 2, head: -4, mUpper: 14, mFore: -70, oUpper: -12, oFore: -4, lThigh: 9, lShin: 3, lFoot: 0, rThigh: -9, rShin: -3, rFoot: 0, tail: 42, cloak: 4, flare: 0 },
  battle: { torso: 9, head: -6, mUpper: -66, mFore: -122, oUpper: 34, oFore: -36, lThigh: 30, lShin: 18, lFoot: 8, rThigh: -36, rShin: -6, rFoot: 0, tail: 58, cloak: 20, flare: 30 },
  attack: { torso: 24, head: -16, mUpper: -94, mFore: -96, oUpper: 62, oFore: 72, lThigh: 58, lShin: 70, lFoot: 26, rThigh: -64, rShin: -4, rFoot: 0, tail: 80, cloak: 46, flare: 64 },
  guard: { torso: 4, head: 6, mUpper: -34, mFore: -166, oUpper: 18, oFore: -58, lThigh: 22, lShin: 12, lFoot: 6, rThigh: -24, rShin: 0, rFoot: 0, tail: 52, cloak: 12, flare: 16 },
  victory: { torso: -3, head: -12, mUpper: 160, mFore: 172, oUpper: -22, oFore: -128, lThigh: 12, lShin: 4, lFoot: 0, rThigh: -12, rShin: -4, rFoot: 0, tail: 34, cloak: 12, flare: 10 },
};

const UPPER = 116, FORE = 104, FIST = 38, THIGH = 148, SHIN = 138;
/** Head and fist are drawn a size up from their authored paths: a bigger head and hands read heroic at phone size. */
const HEAD_SC = 1.34, FIST_SC = 1.14;
const NECK: V = [2, -252], SH_M: V = [-66, -218], SH_O: V = [68, -214], HIP_L: V = [-30, 8], HIP_R: V = [30, 8], TAIL: V = [-26, -6];

/** Mirror a path left-right (M / L / C / Z paths only: every pair is x,y). */
function mirrorX(d: string): string {
  let i = 0;
  return d.replace(/-?\d*\.?\d+/g, (n) => (i++ % 2 === 0 ? String(-Number(n)) : n));
}

// ------------------------------------------------------------------ parts (front three-quarter)
const TORSO = 'M-80,-206 C-66,-250 64,-252 84,-204 C92,-156 76,-108 56,-62 C46,-34 42,-12 44,10 L-42,10 C-40,-12 -44,-34 -54,-62 C-76,-108 -92,-156 -80,-206 Z';
const BELT = 'M-52,-16 L52,-16 L54,12 L-54,12 Z';
const FAULD = 'M-56,4 L56,4 L68,64 C34,78 -34,78 -68,64 Z';
const PANEL = 'M-20,8 L20,8 L24,112 L0,130 L-24,112 Z';
const RUFF = 'M-70,-4 L-86,-26 L-66,-30 L-80,-58 L-52,-48 L-50,-78 L-26,-56 L-10,-84 L6,-58 L26,-82 L32,-54 L56,-74 L56,-44 L82,-52 L70,-24 L88,-10 L60,4 L0,14 Z';
// head (neck at the origin), muzzle turned to the viewer's right
const HEAD = 'M-60,-40 C-72,-92 -46,-138 0,-142 C44,-144 70,-114 74,-86 C92,-82 114,-72 124,-60 C132,-50 126,-36 114,-34 C100,-30 86,-28 74,-24 C62,-8 38,4 10,2 L-8,-10 L-30,4 L-36,-16 L-66,-12 L-52,-28 Z';
const MASK = 'M-34,-122 C-4,-134 30,-130 52,-112 C72,-98 100,-82 120,-66 L112,-60 C92,-72 68,-84 46,-92 C26,-98 4,-100 -22,-104 Z';
const CHEEK = 'M-60,-40 C-50,-30 -36,-24 -20,-24 C-4,-24 6,-20 14,-12 L10,2 L-8,-10 L-30,4 L-36,-16 L-66,-12 L-52,-28 Z';
const EAR_N = 'M-52,-110 L-70,-206 L-8,-132 Z';
const EAR_N_IN = 'M-46,-118 L-60,-180 L-22,-132 Z';
const EAR_F = 'M10,-136 L30,-214 L56,-116 Z';
const CIRCLET = 'M-60,-94 C-44,-130 32,-138 66,-104 L60,-92 C30,-118 -32,-114 -54,-82 Z';
const NOSE = 'M110,-70 C124,-74 134,-64 132,-54 C130,-46 120,-44 112,-48 C106,-54 104,-64 110,-70 Z';
const EYE_N = 'M-26,-92 C-16,-104 4,-104 12,-92 C2,-84 -14,-82 -26,-92 Z';
const EYE_F = 'M34,-94 C42,-102 56,-100 62,-90 C54,-84 42,-84 34,-94 Z';
const BROW_N = 'M-34,-104 L16,-102 L12,-94 C0,-100 -16,-100 -30,-96 Z';
const BROW_F = 'M28,-104 L66,-98 L62,-90 C52,-96 40,-98 32,-96 Z';
const PAULDRON = 'M-52,26 C-64,-30 -26,-60 16,-56 C54,-52 70,-18 64,28 C36,40 -22,40 -52,26 Z';
const PAULDRON_O = 'M-46,22 C-52,-22 -20,-46 12,-44 C44,-40 56,-14 52,24 C28,32 -18,32 -46,22 Z';
const CRYSTALS = ['M-50,-8 L-104,-58 L-34,-36 Z', 'M-34,-34 L-62,-120 L-4,-50 Z', 'M-8,-48 L-2,-110 L20,-52 Z'];
const REREBRACE = 'M-28,48 L28,48 L25,110 L-25,110 Z';
const VAMBRACE = 'M-27,18 L27,18 L32,100 L-31,100 Z';
const FIST_D = 'M-32,4 C-34,-20 -18,-32 0,-32 C20,-32 34,-20 32,2 C31,20 18,30 0,30 C-18,30 -32,20 -32,4 Z';
const CUISSE = 'M-40,16 L40,16 L35,118 C12,128 -14,128 -35,118 Z';
const GREAVE = 'M-31,14 C-32,58 -28,108 -24,138 L26,138 C30,108 34,58 33,14 C12,4 -10,4 -31,14 Z';
const KNEE = 'M-26,-16 C-24,-34 22,-36 28,-16 C32,4 18,18 0,18 C-18,18 -30,4 -26,-16 Z';
const FOOT_R = 'M-30,-10 L26,-14 C58,-10 76,8 74,32 L-34,32 C-38,18 -36,0 -30,-10 Z';
const FOOT_L = mirrorX(FOOT_R);
const TAIL_D = 'M0,0 C-44,18 -78,90 -70,170 C-66,214 -30,252 10,244 L-4,226 L18,222 L0,198 L16,184 C4,150 8,112 24,86 C40,58 34,22 0,0 Z';
const TAIL_TIP = 'M-90,150 C-80,200 -40,262 30,250 L40,300 L-120,300 Z';

function cloakPath(flare: number): string {
  const f = flare;
  return `M40,-6 C0,-20 -36,-6 -50,36 C-66,116 ${-88 - f * 0.35},${222 - f * 0.4} ${-106 - f},${318 - f * 0.7} L${-76 - f * 0.8},${306 - f * 0.55} L${-56 - f * 0.6},${332 - f * 0.45} L${-26 - f * 0.4},${316 - f * 0.3} L4,334 C18,240 40,120 40,-6 Z`;
}
function liningPath(flare: number): string {
  const f = flare;
  return `M40,-6 C40,120 18,240 4,334 L${-26 - f * 0.4},${316 - f * 0.3} C-4,230 14,120 16,0 Z`;
}

// ------------------------------------------------------------------ figure
interface Built { body: string; pts: V[]; main: V; off: V }

function figure(p: SablePose): Built {
  const c: Ctx = { out: [], pts: [], uid: 0 };
  const hip: V = [0, 0];
  const T = (v: V): V => add(hip, rot(v, p.torso));
  const tt = p.torso;
  const lining = (f: number) => `<path d="${liningPath(f)}" fill="${P.lining.shade}"/><path d="${liningPath(f)}" transform="translate(4 -2)" fill="${P.lining.base}"/>`;

  // cloak: two falls behind the shoulders (the weapon side sweeps wider)
  part(c, T([-50, -236]), tt + p.cloak, cloakPath(p.flare), P.cloak, { k: 12, inner: lining(p.flare) });
  part(c, T([54, -232]), tt - p.cloak * 0.5, mirrorX(cloakPath(p.flare * 0.4)), far(P.cloak), { k: 10 });

  // tail sweeping out to the viewer's left
  part(c, T(TAIL), tt + p.tail, TAIL_D, P.fur, { k: 11, rim: true, sc: 1.2, inner: `<path d="${TAIL_TIP}" fill="${P.furDark.base}"/>${line('M-40,60 C-50,110 -40,160 -20,200', 3, P.fur.shade)}` });

  // ember sash tails from the knot on the right hip
  const sashAt = T([46, 2]), sashDeg = tt - 18 - p.cloak * 0.4;
  part(c, sashAt, sashDeg, `M-6,-10 C14,20 22,70 26,${118 + p.flare * 0.3} L8,${106 + p.flare * 0.3} L-6,${130 + p.flare * 0.3} C-8,80 -14,30 -20,0 Z`, P.ember, { k: 6, sc: 1.2 });

  // other arm (viewer's right): behind the torso edge
  const shO = T(SH_O), elbO = add(shO, rot([0, UPPER], p.oUpper)), wrO = add(elbO, rot([0, FORE], p.oFore));
  const fistO = add(wrO, rot([0, FIST], p.oFore));
  part(c, shO, p.oUpper, capsule(UPPER, 30, 25), P.fur, { rim: true, k: 8 });
  part(c, shO, p.oUpper, REREBRACE, P.steel, { k: 7, sheen: true });
  part(c, elbO, p.oFore, capsule(FORE, 25, 21), P.fur, { k: 7 });
  part(c, elbO, p.oFore, VAMBRACE, P.steel, { k: 8, sheen: true, inner: `<path d="M-10,36 L0,26 L10,36 L6,92 L-6,92 Z" fill="${P.ice.base}" opacity=".85"/>` });
  part(c, fistO, p.oFore, FIST_D, P.steel, { k: 7, sc: FIST_SC, inner: line('M-18,-4 C-6,0 8,0 20,-4', 2.6, P.steel.shade) });

  // legs
  const leg = (hipAt: V, thigh: number, shin: number, foot: number, footD: string, rim: boolean) => {
    const knee = add(hipAt, rot([0, THIGH], thigh)), ank = add(knee, rot([0, SHIN], shin));
    part(c, hipAt, thigh, capsule(THIGH, 42, 33), P.cloth, { rim });
    part(c, hipAt, thigh, CUISSE, P.plate, { k: 9, rim, sheen: true, inner: line('M-30,68 L30,68', 3, P.plate.shade) });
    part(c, knee, shin, GREAVE, P.steel, { k: 9, rim, sheen: true, inner: `<path d="M-6,38 L0,18 L6,38 L4,128 L-4,128 Z" fill="${P.ice.base}" opacity=".9"/>` });
    part(c, ank, foot, footD, P.steel, { k: 8, rim, sheen: true });
    part(c, knee, shin, KNEE, P.steel, { k: 6, sc: 1.22, inner: `<path d="M0,-14 L7,0 L0,12 L-7,0 Z" fill="${P.ice.base}"/>` });
  };
  leg(T(HIP_R), p.rThigh, p.rShin, p.rFoot, FOOT_R, false);
  leg(T(HIP_L), p.lThigh, p.lShin, p.lFoot, FOOT_L, true);

  // faulds, tabard panel, torso, belt
  part(c, hip, tt, FAULD, P.steel, { k: 9, rim: true, sheen: true, inner: line('M0,8 L0,72', 3, P.steel.shade) + line('M-60,34 C-20,44 20,44 62,34', 3, P.steel.shade) });
  part(c, hip, tt, TORSO, P.plate, { k: 14, rim: true, sheen: true, inner:
    line('M-74,-166 C-30,-136 30,-136 78,-166', 4, P.plate.shade) + line('M2,-246 L2,-142', 3.4, P.plate.shade) +
    line('M-56,-104 C-20,-92 20,-92 58,-104', 3.4, P.plate.shade) + line('M-48,-58 C-16,-48 18,-48 50,-58', 3.4, P.plate.shade) +
    `<path d="M-72,-196 C-54,-234 -10,-246 30,-240 C-6,-228 -36,-212 -56,-180 Z" fill="${P.plate.hi}" opacity=".4"/>` });
  // forge-heart: an ember rune on the chest with a soft glow
  raw(c, T([2, -192]), tt, `<circle r="46" fill="url(#emberGlow)"/><path d="M0,-24 L16,0 L0,24 L-16,0 Z" fill="${P.ember.base}" stroke="${INK}" stroke-width="4.5" stroke-linejoin="round"/><path d="M0,-13 L7,0 L0,13 L-7,0 Z" fill="${P.ember.hi}"/>`);
  part(c, hip, tt, BELT, P.ember, { k: 5, rim: true, inner: line('M-54,0 L54,0', 2.4, P.ember.shade) });
  part(c, T([0, 0]), tt, 'M-16,-18 L16,-18 L18,16 L-18,16 Z', P.steel, { k: 4, inner: `<path d="M0,-9 L7,0 L0,9 L-7,0 Z" fill="${P.ice.base}"/>` });
  part(c, T([0, 2]), tt, PANEL, P.cloth, { k: 6, inner: `<path d="M-24,96 L24,96 L24,112 L0,130 L-24,112 Z" fill="${P.lining.shade}"/><path d="M0,40 L9,56 L0,72 L-9,56 Z" fill="${P.ember.base}"/>` });

  // other pauldron
  part(c, shO, tt, PAULDRON_O, P.plate, { k: 9, sheen: true, sc: 0.95, inner: line('M-40,6 C-10,14 20,14 46,6', 3, P.plate.shade) });

  // fur ruff and head
  const neck = T(NECK);
  const hd = tt + p.head;
  part(c, add(neck, rot([0, 10], tt)), tt, RUFF, P.fur, { k: 8, rim: true, sc: 1.3 });
  part(c, neck, hd, EAR_F, far(P.furDark), { k: 6, sc: HEAD_SC });
  part(c, neck, hd, HEAD, P.fur, { k: 10, rim: true, sc: HEAD_SC, inner:
    `<path d="${MASK}" fill="${P.furDark.base}"/><path d="${CHEEK}" fill="#ffffff" opacity=".55"/>` + line('M112,-38 C98,-34 84,-32 72,-30', 3.2) +
    `<path d="M86,-34 L90,-20 L94,-34 Z" fill="#fff" stroke="${INK}" stroke-width="2"/>` });
  part(c, neck, hd, CIRCLET, P.steel, { k: 6, rim: true, sheen: true, sc: HEAD_SC });
  part(c, neck, hd, EAR_N, P.furDark, { k: 7, rim: true, sc: HEAD_SC, inner: `<path d="${EAR_N_IN}" fill="${P.cloth.base}"/>` });
  raw(c, neck, hd,
    `<path d="M4,-136 L15,-122 L4,-106 L-7,-122 Z" fill="${P.ice.base}" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/><path d="M4,-130 L9,-122 L4,-114 Z" fill="${P.ice.hi}"/>` +
    `<circle cx="-7" cy="-93" r="30" fill="url(#eyeGlow)"/><circle cx="48" cy="-92" r="22" fill="url(#eyeGlow)"/>` +
    `<path d="${EYE_N}" fill="${P.ice.base}" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/><circle cx="-2" cy="-95" r="4.6" fill="#fff"/>` +
    `<path d="${EYE_F}" fill="${P.ice.base}" stroke="${INK}" stroke-width="3.6" stroke-linejoin="round"/><circle cx="50" cy="-93" r="3.4" fill="#fff"/>` +
    `<path d="${BROW_N}" fill="${P.furDark.shade}" stroke="${INK}" stroke-width="3.4" stroke-linejoin="round"/><path d="${BROW_F}" fill="${P.furDark.shade}" stroke="${INK}" stroke-width="3.2" stroke-linejoin="round"/>` +
    `<path d="${NOSE}" fill="#16202F" stroke="${INK}" stroke-width="3"/><ellipse cx="118" cy="-64" rx="5.5" ry="3.2" fill="#7C8CA6"/>`,
    [[-74, -216], [136, -30]], HEAD_SC);

  // weapon arm (viewer's left): over the torso, pauldron with ice crystals on top
  const shM = T(SH_M), elbM = add(shM, rot([0, UPPER], p.mUpper)), wrM = add(elbM, rot([0, FORE], p.mFore));
  const fistM = add(wrM, rot([0, FIST], p.mFore));
  part(c, shM, p.mUpper, capsule(UPPER, 32, 26), P.fur, { rim: true, k: 8 });
  part(c, shM, p.mUpper, REREBRACE, P.steel, { k: 7, rim: true, sheen: true });
  for (const d of CRYSTALS) part(c, shM, tt, d, P.ice, { k: 6, sw: 4.5, sc: 1.05 });
  part(c, shM, tt, PAULDRON, P.plate, { k: 10, rim: true, sheen: true, sc: 1.08, inner: line('M-40,6 C-10,14 24,14 50,6', 3, P.plate.shade) + line('M-36,-14 C-14,-34 20,-36 40,-20', 3, P.plate.hi) });
  part(c, elbM, p.mFore, capsule(FORE, 27, 22), P.fur, { rim: true, k: 7 });
  part(c, elbM, p.mFore, VAMBRACE, P.steel, { k: 8, rim: true, sheen: true, inner: `<path d="M-10,36 L0,26 L10,36 L6,92 L-6,92 Z" fill="${P.ice.base}" opacity=".85"/>` });
  part(c, fistM, p.mFore, FIST_D, P.steel, { k: 7, rim: true, sc: FIST_SC, inner: line('M-18,-4 C-6,0 8,0 20,-4', 2.6, P.steel.shade) + line('M-16,14 C-4,18 8,18 20,14', 2.6, P.steel.shade) });

  return { body: c.out.join(''), pts: c.pts, main: fistM, off: fistO };
}

const DEFS = `<defs><radialGradient id="eyeGlow"><stop offset="0" stop-color="#62D8FF" stop-opacity=".75"/><stop offset="1" stop-color="#62D8FF" stop-opacity="0"/></radialGradient>` +
  `<linearGradient id="sheen" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".26"/><stop offset=".55" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#0A1322" stop-opacity=".22"/></linearGradient><radialGradient id="emberGlow"><stop offset="0" stop-color="#FF8A4C" stop-opacity=".7"/><stop offset="1" stop-color="#FF8A4C" stop-opacity="0"/></radialGradient></defs>`;

// ------------------------------------------------------------------ sprites
export const SABLE_POSES: readonly Pose[] = ['idle', 'battle', 'attack', 'guard', 'victory'];
/** Pixel height the idle figure is published at (the painted heroes' idle sprites are 900 px tall). */
const IDLE_PX = 900;
const PAD = 10;
/** Hand radius in world units (a fist is about 64 units across). */
const HAND_R = 40;

interface Sprite { svg: string; w: number; h: number; layout: Layout }
let cache: Record<string, Sprite> | null = null;

function bboxOf(pts: V[]) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return { x0: x0 - PAD, y0: y0 - PAD, x1: x1 + PAD, y1: y1 + PAD };
}

function buildAll(): Record<string, Sprite> {
  const built = Object.fromEntries(SABLE_POSES.map((p) => [p, figure(POSES[p])])) as Record<Pose, Built>;
  const idle = bboxOf(built.idle.pts);
  const scale = IDLE_PX / (idle.y1 - idle.y0);
  const out: Record<string, Sprite> = {};
  for (const pose of SABLE_POSES) {
    const b = built[pose];
    const bb = bboxOf(b.pts);
    const ww = bb.x1 - bb.x0, hh = bb.y1 - bb.y0;
    const w = Math.round(ww * scale), h = Math.round(hh * scale);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${f1(bb.x0)} ${f1(bb.y0)} ${f1(ww)} ${f1(hh)}" width="${w}" height="${h}">${DEFS}${b.body}</svg>`;
    const hand = (v: V) => ({ x: (v[0] - bb.x0) / ww, y: (v[1] - bb.y0) / hh, r: HAND_R / hh });
    out[`sable_${pose}`] = { svg, w, h, layout: { w, h, figH: hh / (idle.y1 - idle.y0), main: hand(b.main), off: hand(b.off) } };
  }
  return out;
}
function sprites(): Record<string, Sprite> { return (cache ??= buildAll()); }

/** Raw SVG markup of a pose sprite (tests, dev sheets). */
export function sableSvg(pose: Pose): string { return sprites()[`sable_${pose}`].svg; }

/** Rig layouts of the code-drawn sprites, keyed like the painted ones (`sable_idle`, ...). */
export function svgLayouts(): Record<string, Layout> {
  return Object.fromEntries(Object.entries(sprites()).map(([k, s]) => [k, s.layout]));
}

/** Sizes in the same shape as art/processed.json entries, so the asset registry can list them. */
export function svgSizes(): Record<string, { w: number; h: number; bytes: number }> {
  return Object.fromEntries(Object.entries(sprites()).map(([k, s]) => [k, { w: s.w, h: s.h, bytes: s.svg.length }]));
}

const uris = new Map<string, string>();
/** data: URI for a code-drawn sprite key, or undefined when the key is not one. */
export function svgArtUri(key: string): string | undefined {
  if (!key.startsWith('sable_')) return undefined;
  const s = sprites()[key];
  if (!s) return undefined;
  let u = uris.get(key);
  if (!u) { u = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s.svg); uris.set(key, u); }
  return u;
}
