/**
 * Hero rig: layered body sprite + separate weapon sprite seated at a hand attachment point.
 * A clipped copy of the body (the "fist overlay") is drawn above the weapon so the grip
 * sits inside the gauntlet. Every pose of every skin shares the same anchor table because
 * skin sprites are generated as edits of the base pose and cropped with the base bounds.
 */
import { h } from './dom';
import { img } from '../game/assets';

export type Pose = 'idle' | 'battle' | 'attack' | 'guard' | 'victory';

interface PoseRig {
  /** sprite aspect = w/h of processed sprite */
  aspect: number;
  /** sprite height in "character units" (1 = standing idle figure) */
  figH: number;
  /** main hand anchor (fraction of sprite) */
  ax: number; ay: number;
  /** weapon rotation in degrees (0 = blade up) */
  rot: number;
  /** off-hand anchor for paired weapons */
  bx?: number; by?: number; brot?: number;
  /** fist overlay radius (fraction of sprite width) */
  fr: number;
  /** draw weapon behind the body (no fist overlay) */
  behind?: boolean;
}

interface WeaponRig {
  key: string;
  /** grip point in weapon sprite (fraction) */
  gx: number; gy: number;
  /** weapon long side in character units */
  len: number;
  aspect: number;
  off?: { key: string; gx: number; gy: number; len: number; aspect: number };
}

// Anchors measured on the processed sprites (see scripts/process_art.py and docs/asset_manifest.md).
export const POSES: Record<string, Record<Pose, PoseRig>> = {
  garrick: {
    idle: { aspect: 511 / 900, figH: 1, ax: 0.455, ay: 0.425, rot: 180, fr: 0.07 },
    battle: { aspect: 718 / 720, figH: 0.93, ax: 0.925, ay: 0.315, rot: 62, bx: 0.36, by: 0.45, brot: 120, fr: 0.06 },
    attack: { aspect: 720 / 484, figH: 0.64, ax: 0.94, ay: 0.29, rot: 88, bx: 0.24, by: 0.53, brot: 200, fr: 0.045 },
    guard: { aspect: 657 / 720, figH: 0.93, ax: 0.18, ay: 0.55, rot: 205, bx: 0.7, by: 0.24, brot: 300, fr: 0.06 },
    victory: { aspect: 538 / 900, figH: 1.1, ax: 0.33, ay: 0.045, rot: 8, fr: 0.08 },
  },
  bast: {
    idle: { aspect: 616 / 900, figH: 1, ax: 0.30, ay: 0.50, rot: 180, fr: 0.08 },
    battle: { aspect: 710 / 720, figH: 0.95, ax: 0.93, ay: 0.36, rot: 62, bx: 0.33, by: 0.50, brot: 120, fr: 0.065 },
    attack: { aspect: 710 / 720, figH: 0.95, ax: 0.93, ay: 0.36, rot: 88, fr: 0.065 },
    guard: { aspect: 710 / 720, figH: 0.95, ax: 0.93, ay: 0.36, rot: 20, fr: 0.065 },
    victory: { aspect: 616 / 900, figH: 1, ax: 0.30, ay: 0.50, rot: 180, fr: 0.08 },
  },
  kite: idleOnly(525 / 900, 0.52, 0.435, 0.06),
  vela: idleOnly(513 / 900, 0.43, 0.48, 0.06),
  brann: idleOnly(599 / 900, 0.18, 0.47, 0.07),
  nyx: idleOnly(573 / 900, 0.33, 0.47, 0.06),
};

function idleOnly(aspect: number, ax: number, ay: number, fr: number): Record<Pose, PoseRig> {
  const idle: PoseRig = { aspect, figH: 1, ax, ay, rot: 180, fr };
  return { idle, battle: idle, attack: idle, guard: idle, victory: idle };
}

/** Pose actually drawn for a hero/skin: missing poses fall back to battle, then idle. */
export function resolvePose(hero: string, skin: string, pose: Pose): Pose {
  const base = POSES[hero] ? hero : 'garrick';
  const suffix = skinSuffix(skin);
  const ok = (p: Pose) => !!img(suffix ? `${base}_${suffix}_${p}` : `${base}_${p}`);
  if (ok(pose)) return pose;
  if ((pose === 'attack' || pose === 'guard') && ok('battle')) return 'battle';
  if (pose === 'victory' && ok('idle')) return 'idle';
  if (ok('battle') && pose !== 'idle') return 'battle';
  return 'idle';
}

function skinSuffix(skin: string): string {
  if (!skin || skin.endsWith('_vanguard')) return '';
  const suf = skin.replace(/^[a-z]+_/, '');
  return suf;
}

export const WEAPON_RIGS: Record<string, WeaponRig> = {
  gatekeeper: { key: 'wpn_gatekeeper', gx: 0.5, gy: 0.845, len: 0.62, aspect: 125 / 512 },
  riftbreaker: { key: 'wpn_riftbreaker', gx: 0.493, gy: 0.80, len: 0.64, aspect: 151 / 512 },
  bellbreaker: { key: 'wpn_bellbreaker', gx: 0.496, gy: 0.843, len: 0.64, aspect: 126 / 512 },
  cindermaul: { key: 'wpn_cindermaul', gx: 0.5, gy: 0.86, len: 0.66, aspect: 188 / 512 },
  dawnspike: { key: 'wpn_dawnspike', gx: 0.495, gy: 0.66, len: 0.95, aspect: 92 / 560 },
  twin_fangs: {
    key: 'wpn_twin_main', gx: 0.62, gy: 0.84, len: 0.3, aspect: 215 / 512,
    off: { key: 'wpn_twin_off', gx: 0.37, gy: 0.80, len: 0.26, aspect: 211 / 512 },
  },
};

/** Fallback rig for later-chapter weapons by family until their own sprites exist. */
export function weaponRig(id: string, family?: string): WeaponRig {
  if (WEAPON_RIGS[id]) return WEAPON_RIGS[id];
  const fam: Record<string, string> = { greatsword: 'gatekeeper', twin: 'twin_fangs', hammer: 'cindermaul', spear: 'dawnspike', bow: 'gatekeeper' };
  return WEAPON_RIGS[fam[family ?? ''] ?? 'gatekeeper'];
}

/** Family-specific pose rotations (spear stands upright at rest, hammer swings overhead). */
const FAMILY_ROT: Record<string, Partial<Record<Pose, number>>> = {
  spear: { idle: 0, victory: 0 },
  hammer: { attack: 48, victory: 2 },
};

export function bodyKey(hero: string, skin: string, pose: Pose): string {
  const base = POSES[hero] ? hero : 'garrick';
  const suffix = skinSuffix(skin);
  const k = suffix ? `${base}_${suffix}_${pose}` : `${base}_${pose}`;
  if (img(k)) return k;
  return img(`${base}_${pose}`) ? `${base}_${pose}` : `${base}_idle`;
}

export interface RigOpts {
  hero: string;
  skin: string;
  weapon: string | null;
  family?: string;
  pose: Pose;
  /** standing character height in px */
  height: number;
  flip?: boolean;
  breathe?: boolean;
}

/**
 * Build a rig element. Its box is the body sprite; position it with left/bottom by the caller.
 * Returns element whose width/height are set in px.
 */
export function buildRig(o: RigOpts): HTMLDivElement {
  const heroRig = POSES[o.hero] ?? POSES.garrick;
  const pose = resolvePose(o.hero, o.skin, o.pose);
  const p = heroRig[pose];
  const H = o.height * p.figH;
  const W = H * p.aspect;
  const body = bodyKey(o.hero, o.skin, pose);
  const root = h('div', { class: 'rig' + (o.breathe ? ' breath' : ''), style: { width: `${W}px`, height: `${H}px`, transform: o.flip ? 'scaleX(-1)' : '' } });
  root.dataset.pose = pose;
  const wr = o.weapon ? weaponRig(o.weapon, o.family) : null;
  const layers: HTMLElement[] = [];
  const bodyImg = h('img', { src: img(body), alt: '', draggable: 'false' });

  const placeWeapon = (key: string, gx: number, gy: number, len: number, aspect: number, ax: number, ay: number, rot: number) => {
    const wh = len * o.height;
    const ww = wh * aspect;
    const el = h('img', { class: 'wpn', src: img(key), alt: '', draggable: 'false' });
    Object.assign(el.style, {
      width: `${ww}px`, height: `${wh}px`,
      left: `${ax * W - gx * ww}px`, top: `${ay * H - gy * wh}px`,
      transformOrigin: `${gx * 100}% ${gy * 100}%`, transform: `rotate(${rot}deg)`,
    });
    return el;
  };

  if (wr) {
    const rot = FAMILY_ROT[o.family ?? '']?.[pose] ?? p.rot;
    const main = placeWeapon(wr.key, wr.gx, wr.gy, wr.len, wr.aspect, p.ax, p.ay, rot);
    main.dataset.part = 'main';
    let off: HTMLElement | null = null;
    if (wr.off && p.bx != null && p.by != null) {
      off = placeWeapon(wr.off.key, wr.off.gx, wr.off.gy, wr.off.len, wr.off.aspect, p.bx, p.by, p.brot ?? p.rot);
      off.dataset.part = 'off';
    }
    if (p.behind) {
      layers.push(main); if (off) layers.push(off); layers.push(bodyImg);
    } else {
      layers.push(bodyImg); if (off) layers.push(off); layers.push(main);
      const fist = h('img', { src: img(body), alt: '', draggable: 'false' });
      fist.style.clipPath = `circle(${p.fr * W}px at ${p.ax * W}px ${p.ay * H}px)`;
      layers.push(fist);
      if (off && p.bx != null && p.by != null) {
        const fist2 = h('img', { src: img(body), alt: '', draggable: 'false' });
        fist2.style.clipPath = `circle(${p.fr * W}px at ${p.bx * W}px ${p.by * H}px)`;
        layers.push(fist2);
      }
    }
  } else layers.push(bodyImg);
  layers.forEach((l) => root.appendChild(l));
  return root;
}
