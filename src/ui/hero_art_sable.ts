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
/** Joint angles, degrees clockwise. Limbs: 0 = hanging straight down. Torso / head: 0 = upright. Feet: 0 = flat. */
export interface SablePose {
  torso: number; head: number;
  fUpper: number; fFore: number; bUpper: number; bFore: number;
  fThigh: number; fShin: number; fFoot: number; bThigh: number; bShin: number; bFoot: number;
  tail: number; cloak: number; flare: number;
}

const POSES: Record<Pose, SablePose> = {
  idle: { torso: 3, head: -2, fUpper: -8, fFore: -78, bUpper: 14, bFore: 4, fThigh: -9, fShin: 3, fFoot: 0, bThigh: 11, bShin: 5, bFoot: 0, tail: 38, cloak: 6, flare: 0 },
  battle: { torso: 14, head: -12, fUpper: -62, fFore: -128, bUpper: 32, bFore: -44, fThigh: -42, fShin: -4, fFoot: 0, bThigh: 38, bShin: 28, bFoot: 14, tail: 62, cloak: 26, flare: 34 },
  attack: { torso: 34, head: -30, fUpper: -96, fFore: -98, bUpper: 64, bFore: 76, fThigh: -74, fShin: -6, fFoot: 0, bThigh: 64, bShin: 78, bFoot: 30, tail: 92, cloak: 56, flare: 70 },
  guard: { torso: 6, head: 6, fUpper: -36, fFore: -168, bUpper: 22, bFore: -58, fThigh: -26, fShin: 0, fFoot: 0, bThigh: 26, bShin: 18, bFoot: 8, tail: 52, cloak: 16, flare: 18 },
  victory: { torso: -4, head: -16, fUpper: 158, fFore: 172, bUpper: 22, bFore: -52, fThigh: -12, fShin: 2, fFoot: 0, bThigh: 14, bShin: 5, bFoot: 0, tail: 28, cloak: 14, flare: 10 },
};

const UPPER = 118, FORE = 106, FIST = 38, THIGH = 150, SHIN = 140;
/** Head and fist are drawn a size up from their authored paths: a bigger head and hands read heroic at phone size. */
const HEAD_SC = 1.22, FIST_SC = 1.12;
const NECK: V = [20, -256], SH_F: V = [20, -222], SH_B: V = [-32, -226], HIP_F: V = [12, 8], HIP_B: V = [-18, 4], TAIL: V = [-54, -16], CLOAK: V = [-2, -244];

// ------------------------------------------------------------------ parts
const TORSO = 'M-60,12 C-74,-60 -84,-150 -74,-206 C-64,-250 -22,-270 24,-266 C72,-260 96,-216 90,-160 C86,-100 70,-40 58,12 Z';
const BELT = 'M-66,-14 L62,-14 L60,14 L-64,14 Z';
const FAULD = 'M-58,-6 L60,-6 L70,62 C34,74 -24,74 -66,60 Z';
const PANEL = 'M-12,8 L30,8 L36,112 L10,128 L-16,110 Z';
const RUFF = 'M-56,-6 L-70,-30 L-52,-34 L-62,-62 L-36,-52 L-30,-80 L-8,-58 L8,-84 L22,-56 L44,-74 L44,-44 L66,-48 L54,-20 L70,-8 L46,4 L20,14 L-20,14 Z';
const HEAD = 'M-56,-60 C-60,-118 -20,-146 24,-142 C56,-139 74,-124 82,-108 C100,-102 118,-96 132,-90 C146,-85 150,-70 142,-62 C130,-54 112,-52 98,-50 C92,-38 78,-28 60,-22 C40,-16 20,-12 6,-6 L-14,-22 L-36,-8 L-42,-30 L-70,-26 L-56,-44 Z';
const EAR_B = 'M-38,-108 L-66,-196 L-2,-130 Z';
const EAR_F = 'M-16,-118 L-24,-214 L34,-132 Z';
const EAR_IN = 'M-14,-126 L-20,-186 L18,-136 Z';
const HELM = 'M-56,-62 C-60,-118 -20,-148 24,-144 C56,-141 74,-126 82,-108 L48,-100 C24,-108 -6,-102 -28,-82 C-40,-68 -50,-60 -56,-62 Z';
const FUR_MASK = 'M44,-102 C64,-108 90,-102 110,-94 C124,-90 136,-88 146,-84 L144,-74 C124,-78 100,-80 80,-78 C64,-78 52,-86 44,-102 Z';
const NOSE = 'M128,-92 C142,-96 152,-86 150,-74 C148,-66 138,-64 130,-68 C124,-74 122,-86 128,-92 Z';
const EYE = 'M44,-96 C56,-108 76,-108 88,-96 C76,-86 56,-84 44,-96 Z';
const BROW = 'M36,-108 L94,-104 L88,-94 C72,-102 54,-102 40,-96 Z';
const PAULDRON = 'M-52,26 C-64,-30 -26,-60 16,-56 C54,-52 70,-18 64,28 C36,40 -22,40 -52,26 Z';
const CRYSTALS: Array<[string, number]> = [
  ['M-48,-6 L-96,-62 L-30,-34 Z', 0],
  ['M-34,-30 L-62,-118 L-6,-48 Z', 0],
  ['M-8,-46 L-6,-104 L18,-50 Z', 0],
];
const VAMBRACE = 'M-27,20 L27,20 L32,102 L-31,102 Z';
const FIST_D = 'M-32,4 C-34,-20 -18,-32 0,-32 C20,-32 34,-20 32,2 C31,20 18,30 0,30 C-18,30 -32,20 -32,4 Z';
const GREAVE = 'M-31,14 C-32,60 -28,110 -24,140 L26,140 C30,110 34,60 33,14 C12,4 -10,4 -31,14 Z';
const KNEE = 'M-26,-16 C-24,-34 22,-36 28,-16 C32,4 18,18 0,18 C-18,18 -30,4 -26,-16 Z';
const FOOT = 'M-34,-10 L30,-16 C66,-12 88,8 86,34 L-38,34 C-42,18 -40,0 -34,-10 Z';
const CUISSE = 'M-40,18 L40,18 L35,120 C12,130 -14,130 -35,120 Z';
const TAIL_D = 'M0,0 C-44,18 -78,90 -70,170 C-66,214 -30,252 10,244 L-4,226 L18,222 L0,198 L16,184 C4,150 8,112 24,86 C40,58 34,22 0,0 Z';
const TAIL_TIP = 'M-90,150 C-80,200 -40,262 30,250 L40,300 L-120,300 Z';

function cloakPath(flare: number): string {
  const f = flare;
  return `M44,-8 C0,-22 -52,-6 -70,40 C-92,120 ${-118 - f * 0.35},${228 - f * 0.4} ${-138 - f},${330 - f * 0.7} L${-104 - f * 0.8},${316 - f * 0.55} L${-80 - f * 0.6},${344 - f * 0.45} L${-44 - f * 0.4},${326 - f * 0.3} L-10,346 C12,240 40,120 44,-8 Z`;
}
function liningPath(flare: number): string {
  const f = flare;
  return `M44,-8 C40,120 12,240 -10,346 L${-44 - f * 0.4},${326 - f * 0.3} C-16,230 10,120 16,-2 Z`;
}

// ------------------------------------------------------------------ figure
interface Built { body: string; pts: V[]; main: V; off: V }

function figure(p: SablePose): Built {
  const c: Ctx = { out: [], pts: [], uid: 0 };
  const hip: V = [0, 0];
  const T = (v: V): V => add(hip, rot(v, p.torso));
  const tt = p.torso;

  // cloak (behind everything)
  const cloakAt = T(CLOAK), cloakDeg = tt + p.cloak;
  part(c, cloakAt, cloakDeg, cloakPath(p.flare), P.cloak, { k: 12, inner: `<path d="${liningPath(p.flare)}" fill="${P.lining.shade}"/><path d="${liningPath(p.flare)}" transform="translate(4 -2)" fill="${P.lining.base}"/>` });

  // tail
  const tailAt = T(TAIL);
  part(c, tailAt, tt + p.tail, TAIL_D, P.fur, { k: 11, rim: true, sc: 1.18, inner: `<path d="${TAIL_TIP}" fill="${P.furDark.base}"/>${line('M-40,60 C-50,110 -40,160 -20,200', 3, P.fur.shade)}` });

  // ember sash tails, streaming back from the knot at the hip
  const sashAt = T([-44, 0]), sashDeg = tt + 34 + p.cloak * 0.9;
  part(c, sashAt, sashDeg, `M6,-10 C-18,20 -26,70 -30,${120 + p.flare * 0.3} L-12,${108 + p.flare * 0.3} L2,${132 + p.flare * 0.3} C4,80 14,30 22,0 Z`, P.ember, { k: 6 });
  part(c, sashAt, sashDeg - 16, `M0,-6 C-12,24 -14,60 -10,${96 + p.flare * 0.2} L6,${82 + p.flare * 0.2} L16,${100 + p.flare * 0.2} C14,60 18,24 16,-4 Z`, far(P.ember), { k: 5 });

  // back arm (far side)
  const shB = T(SH_B), elbB = add(shB, rot([0, UPPER], p.bUpper)), wrB = add(elbB, rot([0, FORE], p.bFore));
  const fistB = add(wrB, rot([0, FIST], p.bFore));
  part(c, shB, p.bUpper, capsule(UPPER, 31, 25), far(P.cloth));
  part(c, elbB, p.bFore, capsule(FORE, 25, 20), far(P.cloth));
  part(c, elbB, p.bFore, VAMBRACE, far(P.steel), { k: 7 });
  part(c, fistB, p.bFore, FIST_D, far(P.steel), { k: 7, sc: FIST_SC });

  // back leg (far side)
  const hipB = T(HIP_B), kneeB = add(hipB, rot([0, THIGH], p.bThigh)), ankB = add(kneeB, rot([0, SHIN], p.bShin));
  part(c, hipB, p.bThigh, capsule(THIGH, 43, 33), far(P.cloth));
  part(c, hipB, p.bThigh, CUISSE, far(P.plate), { k: 8 });
  part(c, kneeB, p.bShin, GREAVE, far(P.steel), { k: 8 });
  part(c, ankB, p.bFoot, FOOT, far(P.steel), { k: 7 });
  part(c, kneeB, p.bShin, KNEE, far(P.steel), { k: 6, sc: 1.2 });

  // torso
  part(c, hip, tt, TORSO, P.plate, { k: 14, rim: true, sheen: true, inner:
    line('M-62,-150 C-20,-128 40,-128 90,-152', 4, P.plate.shade) + line('M28,-262 C38,-200 38,-140 30,-130', 3.4, P.plate.shade) +
    line('M-60,-96 C-20,-84 30,-86 76,-98', 3.4, P.plate.shade) + line('M-56,-48 C-20,-38 30,-40 66,-50', 3.4, P.plate.shade) +
    `<path d="M-58,-200 C-40,-236 0,-254 40,-250 C10,-240 -20,-226 -40,-196 Z" fill="${P.plate.hi}" opacity=".35"/>` });
  // forge-heart: an ember rune on the chest with a soft glow
  raw(c, T([30, -168]), tt, `<circle r="40" fill="url(#emberGlow)"/><path d="M0,-22 L15,0 L0,22 L-15,0 Z" fill="${P.ember.base}" stroke="${INK}" stroke-width="4.5" stroke-linejoin="round"/><path d="M0,-12 L7,0 L0,12 L-7,0 Z" fill="${P.ember.hi}"/>`);
  // tabard panel between the legs
  part(c, T([2, 0]), tt + p.fThigh * 0.25, PANEL, P.cloth, { k: 6, inner: `<path d="M-14,96 L34,96 L36,112 L10,128 L-16,110 Z" fill="${P.lining.shade}"/><path d="M10,40 L18,54 L10,68 L2,54 Z" fill="${P.ember.base}"/>` });

  // front leg
  const hipF = T(HIP_F), kneeF = add(hipF, rot([0, THIGH], p.fThigh)), ankF = add(kneeF, rot([0, SHIN], p.fShin));
  part(c, hipF, p.fThigh, capsule(THIGH, 45, 34), P.cloth, { rim: true });
  part(c, hipF, p.fThigh, CUISSE, P.plate, { k: 9, rim: true, sheen: true, inner: line('M-30,70 L30,70', 3, P.plate.shade) });
  part(c, kneeF, p.fShin, GREAVE, P.steel, { k: 9, rim: true, sheen: true, inner: `<path d="M-6,40 L0,20 L6,40 L4,150 L-4,150 Z" fill="${P.ice.base}" opacity=".9"/>` });
  part(c, ankF, p.fFoot, FOOT, P.steel, { k: 8, rim: true, sheen: true, inner: line('M10,4 C30,6 46,14 56,24', 3, P.steel.shade) });
  part(c, kneeF, p.fShin, KNEE, P.steel, { k: 6, sc: 1.2 });

  // faulds over the hips, then the ember sash knotted over them
  part(c, hip, tt, FAULD, P.steel, { k: 9, rim: true, sheen: true, inner: line('M-48,32 C-10,40 30,40 54,32', 3, P.steel.shade) });
  part(c, hip, tt, BELT, P.ember, { k: 5, rim: true, inner: line('M-60,2 L58,0', 2.4, P.ember.shade) });
  part(c, T([-40, 0]), tt, 'M-14,-16 C-2,-22 12,-18 14,-4 C16,10 4,18 -8,16 C-20,14 -24,-6 -14,-16 Z', P.ember, { k: 4 });

  // fur ruff and head
  const neck = T(NECK);
  const hd = tt + p.head;
  part(c, neck, hd, EAR_B, far(P.furDark), { k: 6, sc: HEAD_SC });
  part(c, add(neck, rot([-4, 14], tt)), tt, RUFF, P.fur, { k: 8, rim: true, sc: 1.4 });
  part(c, neck, hd, HEAD, P.fur, { k: 10, rim: true, sc: HEAD_SC, inner:
    `<path d="${FUR_MASK}" fill="${P.furDark.base}"/>` + line('M118,-56 C104,-52 92,-50 78,-50', 3.4) +
    `<path d="M98,-52 L102,-38 L106,-53 Z" fill="#fff" stroke="${INK}" stroke-width="2"/>` +
    line('M-30,-40 C-14,-30 4,-28 20,-34', 3, P.fur.shade) });
  part(c, neck, hd, HELM, P.steel, { k: 8, rim: true, sheen: true, sc: HEAD_SC, inner: line('M-50,-74 C-30,-100 10,-112 60,-108', 3, P.steel.shade) });
  part(c, neck, hd, EAR_F, P.furDark, { k: 7, rim: true, sc: HEAD_SC, inner: `<path d="${EAR_IN}" fill="${P.cloth.base}"/>` });
  // helm gem, eye glow, brow, nose
  raw(c, neck, hd,
    `<path d="M-2,-142 L10,-128 L-2,-112 L-14,-128 Z" fill="${P.ice.base}" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/><path d="M-2,-136 L4,-128 L-2,-120 Z" fill="${P.ice.hi}"/>` +
    `<circle cx="66" cy="-96" r="38" fill="url(#eyeGlow)"/>` +
    `<path d="${EYE}" fill="${P.ice.base}" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/><circle cx="73" cy="-98" r="5" fill="#fff"/><circle cx="62" cy="-93" r="2.4" fill="#fff" opacity=".8"/>` +
    `<path d="${BROW}" fill="${P.furDark.shade}" stroke="${INK}" stroke-width="3.6" stroke-linejoin="round"/>` +
    `<path d="${NOSE}" fill="#16202F" stroke="${INK}" stroke-width="3"/><ellipse cx="138" cy="-84" rx="6" ry="3.4" fill="#7C8CA6"/>`,
    [[-70, -220], [158, -50]], HEAD_SC);

  // front arm
  const shF = T(SH_F), elbF = add(shF, rot([0, UPPER], p.fUpper)), wrF = add(elbF, rot([0, FORE], p.fFore));
  const fistF = add(wrF, rot([0, FIST], p.fFore));
  part(c, shF, p.fUpper, capsule(UPPER, 33, 27), P.cloth, { rim: true });
  part(c, shF, p.fUpper, 'M-29,50 L29,50 L26,112 L-26,112 Z', P.steel, { k: 7, rim: true });
  // pauldron with ice crystals stays upright with the torso
  for (const [d] of CRYSTALS) part(c, shF, tt, d, P.ice, { k: 6, sw: 4.5 });
  part(c, shF, tt, PAULDRON, P.plate, { k: 10, rim: true, sheen: true, sc: 1.05, inner: line('M-40,6 C-10,14 24,14 50,6', 3, P.plate.shade) + line('M-36,-14 C-14,-34 20,-36 40,-20', 3, P.plate.hi) });
  part(c, elbF, p.fFore, capsule(FORE, 27, 22), P.cloth, { rim: true });
  part(c, elbF, p.fFore, VAMBRACE, P.steel, { k: 8, rim: true, sheen: true, inner: `<path d="M-10,40 L0,30 L10,40 L6,100 L-6,100 Z" fill="${P.ice.base}" opacity=".85"/>` });
  part(c, fistF, p.fFore, FIST_D, P.steel, { k: 7, rim: true, sc: FIST_SC, inner: line('M-18,-4 C-6,0 8,0 20,-4', 2.6, P.steel.shade) + line('M-16,14 C-4,18 8,18 20,14', 2.6, P.steel.shade) });

  return { body: c.out.join(''), pts: c.pts, main: fistF, off: fistB };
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
