/**
 * Rig data: the single table that says where every hand is on every body sprite and how every weapon is held.
 * No logic lives here (see rig.ts). tests/rig_data.test.ts checks that it covers the whole catalog.
 *
 * Conventions
 *  - Body sprites face RIGHT. Coordinates are fractions of the sprite (x / width, y / height); radii are fractions
 *    of the sprite HEIGHT.
 *  - `main` is the hand that carries the weapon in that pose (the front / raised fist); `off` is the other fist.
 *  - Weapon art is drawn point-UP. `gx, gy` is the handle point: where the grip sits in the weapon image (centre of
 *    the wrapped handle, or the middle of a bow / the grip third of a polearm). `len` is the long side of the
 *    weapon in "character units" (1 = a standing idle figure).
 *  - Angles are degrees clockwise from straight up (positive = the tip leans toward the facing direction).
 */
import type { WeaponFamily } from '../core/types';
import { svgLayouts } from './hero_art_sable';

export type Pose = 'idle' | 'battle' | 'attack' | 'guard' | 'victory';
export const ALL_POSES: readonly Pose[] = ['idle', 'battle', 'attack', 'guard', 'victory'];
export const HEROES_WITH_RIG = ['garrick', 'bast', 'kite', 'vela', 'brann', 'nyx', 'sable'] as const;

export interface Hand {
  x: number; y: number; r: number;
  /** the fist is hidden behind the body art (Brann's shield arm): a weapon in it is drawn behind the body, no fist overlay */
  behind?: boolean;
}
export interface Layout {
  /** processed sprite size in px (art/processed.json): the rig box is derived from this so skins never stretch */
  w: number; h: number;
  /** sprite height in character units (1 = the idle figure) */
  figH: number;
  main: Hand;
  off: Hand;
}

const hd = (x: number, y: number, r: number, behind = false): Hand => ({ x, y, r, ...(behind ? { behind } : {}) });
const L = (w: number, h: number, figH: number, main: Hand, off: Hand): Layout => ({ w, h, figH, main, off });

/**
 * Body layouts keyed by sprite key. A skin without a sprite for a pose uses its hero's base sprite (rig.ts bodyKey),
 * so only sprites that exist need an entry; Garrick's skins are crops of the base poses with identical sizes and
 * share the `garrick_<pose>` entries (rig.ts layoutKey checks the size).
 */
export const LAYOUT: Record<string, Layout> = {
  garrick_idle: L(511, 900, 1, hd(0.45, 0.423, 0.04), hd(0.93, 0.57, 0.04)),
  garrick_battle: L(718, 720, 0.93, hd(0.915, 0.31, 0.05), hd(0.36, 0.48, 0.05)),
  garrick_attack: L(720, 484, 0.64, hd(0.945, 0.3, 0.055), hd(0.26, 0.53, 0.055)),
  garrick_guard: L(657, 720, 0.93, hd(0.69, 0.235, 0.05), hd(0.19, 0.55, 0.05)),
  garrick_victory: L(538, 900, 1.1, hd(0.35, 0.055, 0.045), hd(0.77, 0.48, 0.045)),

  bast_idle: L(616, 900, 1, hd(0.38, 0.48, 0.04), hd(0.93, 0.6, 0.04)),
  bast_battle: L(710, 720, 0.95, hd(0.93, 0.29, 0.05), hd(0.23, 0.545, 0.05)),
  bast_attack: L(720, 463, 0.66, hd(0.96, 0.35, 0.055), hd(0.2, 0.535, 0.055)),
  bast_bronzeshell_idle: L(561, 900, 1, hd(0.35, 0.47, 0.04), hd(0.92, 0.6, 0.04)),

  kite_idle: L(525, 900, 1, hd(0.51, 0.436, 0.04), hd(0.935, 0.557, 0.04)),
  kite_battle: L(890, 900, 0.95, hd(0.955, 0.33, 0.045), hd(0.41, 0.485, 0.045)),
  kite_attack: L(720, 457, 0.66, hd(0.965, 0.35, 0.055), hd(0.34, 0.545, 0.055)),
  kite_stormfeather_idle: L(497, 900, 1, hd(0.485, 0.449, 0.04), hd(0.93, 0.559, 0.04)),

  vela_idle: L(513, 900, 1, hd(0.43, 0.475, 0.04), hd(0.857, 0.587, 0.04)),
  vela_battle: L(856, 900, 0.95, hd(0.94, 0.35, 0.05), hd(0.39, 0.51, 0.05)),
  vela_attack: L(720, 472, 0.65, hd(0.97, 0.45, 0.055), hd(0.32, 0.5, 0.055)),
  vela_moonwing_idle: L(507, 900, 1, hd(0.435, 0.476, 0.04), hd(0.857, 0.596, 0.04)),

  brann_idle: L(599, 900, 1, hd(0.27, 0.498, 0.04), hd(0.9, 0.475, 0.04, true)),
  brann_battle: L(867, 900, 0.95, hd(0.94, 0.285, 0.05), hd(0.21, 0.52, 0.05)),
  brann_attack: L(720, 476, 0.65, hd(0.956, 0.355, 0.055), hd(0.195, 0.51, 0.055)),
  brann_ironbristle_idle: L(514, 900, 1, hd(0.29, 0.505, 0.04), hd(0.9, 0.603, 0.04)),

  nyx_idle: L(573, 900, 1, hd(0.407, 0.469, 0.04), hd(0.82, 0.542, 0.04)),
  nyx_battle: L(900, 870, 0.92, hd(0.957, 0.277, 0.05), hd(0.38, 0.51, 0.05)),
  nyx_attack: L(720, 423, 0.6, hd(0.97, 0.34, 0.055), hd(0.35, 0.45, 0.055)),
  nyx_ashen_exile_idle: L(508, 900, 1, hd(0.4, 0.484, 0.04), hd(0.879, 0.569, 0.04)),

  // Sable is code-drawn: her hand anchors come from the same skeleton that draws her (hero_art_sable.ts)
  ...svgLayouts(),
};

export interface WeaponArt {
  /** asset key */
  key: string;
  /** processed sprite size in px */
  w: number; h: number;
  /** handle point (fraction of the weapon image) that sits in the hand */
  gx: number; gy: number;
  /** long side in character units */
  len: number;
  /** art is drawn facing LEFT (bows: belly on the left, string on the right): mirror it so it faces the hero's way */
  mirror?: boolean;
  /** Frostforge colour grade (CSS filter) for weapons that reuse another weapon's sprite; drawn on every render of it */
  tint?: string;
}
export interface WeaponDef {
  family: WeaponFamily;
  main: WeaponArt;
  /** second weapon of a pair, held in the off hand */
  off?: WeaponArt;
}

const art = (key: string, w: number, h: number, gx: number, gy: number, len: number, mirror = false): WeaponArt => ({ key, w, h, gx, gy, len, ...(mirror ? { mirror } : {}) });
const SWORD_LEN = 0.62, GREAT_LEN = 0.64, HAMMER_LEN = 0.66, SPEAR_LEN = 0.95, BOW_LEN = 0.62, DAG_MAIN = 0.3, DAG_OFF = 0.26;
const single = (family: WeaponFamily, a: WeaponArt): WeaponDef => ({ family, main: a });
const pair = (key: string, w: number, h: number, gx: number, gy: number): WeaponDef => ({
  family: 'twin', main: art(key, w, h, gx, gy, DAG_MAIN), off: art(key, w, h, gx, gy, DAG_OFF),
});

export const WEAPON_ART: Record<string, WeaponDef> = {
  gatekeeper: single('greatsword', art('wpn_gatekeeper', 125, 512, 0.5, 0.845, SWORD_LEN)),
  riftbreaker: single('greatsword', art('wpn_riftbreaker', 151, 512, 0.493, 0.8, GREAT_LEN)),
  bellbreaker: single('greatsword', art('wpn_bellbreaker', 126, 512, 0.496, 0.843, GREAT_LEN)),
  wardens_edge: single('greatsword', art('wpn_wardens_edge', 151, 512, 0.493, 0.73, SWORD_LEN)),
  mirrorbrand: single('greatsword', art('wpn_mirrorbrand', 171, 512, 0.5, 0.805, GREAT_LEN)),
  crownfall: single('greatsword', art('wpn_crownfall', 188, 512, 0.5, 0.81, GREAT_LEN)),

  cindermaul: single('hammer', art('wpn_cindermaul', 188, 512, 0.5, 0.84, HAMMER_LEN)),
  anchorfall: single('hammer', art('wpn_anchorfall', 252, 512, 0.498, 0.8, HAMMER_LEN)),
  keystone_maul: single('hammer', art('wpn_keystone_maul', 193, 512, 0.497, 0.78, HAMMER_LEN)),
  kingsforge: single('hammer', art('wpn_kingsforge', 239, 512, 0.496, 0.78, HAMMER_LEN)),
  thunderpeal: single('hammer', art('wpn_thunderpeal', 153, 512, 0.503, 0.84, HAMMER_LEN)),

  dawnspike: single('spear', art('wpn_dawnspike', 92, 560, 0.495, 0.66, SPEAR_LEN)),
  rosethorn_pike: single('spear', art('wpn_rosethorn_pike', 90, 560, 0.461, 0.66, SPEAR_LEN)),
  bastion_lance: single('spear', art('wpn_bastion_lance', 77, 512, 0.494, 0.66, SPEAR_LEN)),
  lantern_lance: single('spear', art('wpn_lantern_lance', 82, 560, 0.494, 0.66, SPEAR_LEN)),
  tamers_pike: single('spear', art('wpn_tamers_pike', 104, 560, 0.351, 0.66, SPEAR_LEN)),

  briarbow: single('bow', art('wpn_briarbow', 100, 512, 0.33, 0.5, BOW_LEN, true)),
  wisplight: single('bow', art('wpn_wisplight', 111, 512, 0.207, 0.5, BOW_LEN, true)),
  glasswing: single('bow', art('wpn_glasswing', 108, 512, 0.329, 0.5, BOW_LEN, true)),
  skylark: single('bow', art('wpn_skylark', 153, 512, 0.431, 0.5, BOW_LEN, true)),
  stormstring: single('bow', art('wpn_stormstring', 130, 512, 0.296, 0.5, BOW_LEN, true)),

  twin_fangs: {
    family: 'twin',
    main: art('wpn_twin_main', 215, 512, 0.62, 0.84, DAG_MAIN),
    off: art('wpn_twin_off', 211, 512, 0.37, 0.8, DAG_OFF),
  },
  harbor_hooks: pair('wpn_harbor_hooks', 115, 512, 0.504, 0.734),
  slagfangs: pair('wpn_slagfangs', 161, 512, 0.5, 0.789),
  crownmaw_fangs: pair('wpn_crownmaw_fangs', 189, 512, 0.492, 0.75),
  courtly_pair: pair('wpn_courtly_pair', 151, 512, 0.497, 0.79),
  queens_kiss: pair('wpn_queens_kiss', 157, 512, 0.494, 0.8),
};

/**
 * Frostforge weapons: no new bitmaps. Each reuses an existing sprite (same grip data) with a CSS filter colour grade, so
 * it reads as its own weapon in hand, in icons and on reveal (components.itemArt and rig.buildRig apply `tint`).
 */
export const WEAPON_TINT: Readonly<Record<string, { from: string; tint: string }>> = {
  gloomhooks: { from: 'slagfangs', tint: 'hue-rotate(105deg) saturate(1.2)' },
  frostbrand: { from: 'gatekeeper', tint: 'hue-rotate(170deg) saturate(1.6) brightness(1.1) drop-shadow(0 0 3px #62D8FF)' },
  emberwing: { from: 'glasswing', tint: 'hue-rotate(175deg) saturate(2.2) brightness(1.05) drop-shadow(0 0 3px #FF8A4C)' },
  galeglaive: { from: 'lantern_lance', tint: 'hue-rotate(185deg) saturate(1.6) brightness(1.1)' },
  hoarfrost_fangs: { from: 'queens_kiss', tint: 'hue-rotate(205deg) saturate(1.2) brightness(1.2) drop-shadow(0 0 4px #9FE8FF)' },
  starfall: { from: 'skylark', tint: 'hue-rotate(-42deg) saturate(1.9) drop-shadow(0 0 5px #36E6FF)' },
  auroracleave: { from: 'crownfall', tint: 'hue-rotate(-95deg) saturate(1.5) drop-shadow(0 0 6px #FF2F5F)' },
  rimeforge: { from: 'kingsforge', tint: 'hue-rotate(175deg) saturate(1.3) brightness(1.08) drop-shadow(0 0 3px #62D8FF)' },
};
for (const [id, v] of Object.entries(WEAPON_TINT)) {
  const d = WEAPON_ART[v.from];
  WEAPON_ART[id] = { family: d.family, main: { ...d.main, tint: v.tint }, ...(d.off ? { off: { ...d.off, tint: v.tint } } : {}) };
}

export interface Stance {
  /** angle of the main weapon (when two-handed this is only the fallback if both fists do not fit on the shaft) */
  rot: number;
  /** which fist carries the weapon (default 'main'); a bow in the guard pose hangs from the low back fist so it never covers the face */
  hand?: 'off';
  /** try a two-handed hold: the shaft is aimed through both fists (rear fist = lower grip) when they fit within GRIP_SPAN */
  two?: boolean;
  /** angle of the off-hand weapon (twin family) */
  offRot?: number;
}
const S = (rot: number, offRot?: number, two?: boolean): Stance => ({ rot, ...(offRot === undefined ? {} : { offRot }), ...(two ? { two } : {}) });
const OFF = (rot: number): Stance => ({ rot, hand: 'off' });
const T = (rot: number): Stance => S(rot, undefined, true);

/** Where hands may sit on a shaft, as fractions of the weapon length from its TOP: [forward-most, rear anchor]. */
export const GRIP_SPAN: Record<WeaponFamily, [number, number]> = {
  greatsword: [0.8, 0.93], hammer: [0.5, 0.95], spear: [0.34, 0.9], bow: [0.5, 0.5], twin: [0.7, 0.9],
};

/** How each family is held in each requested pose (the body layout then says where the hands are). */
export const STANCE: Record<WeaponFamily, Record<Pose, Stance>> = {
  greatsword: { idle: S(42), battle: S(50), attack: S(84), guard: S(58), victory: S(30) },
  hammer: { idle: S(-14), battle: S(45), attack: S(62), guard: S(20), victory: S(25) },
  spear: { idle: S(-12), battle: T(62), attack: T(88), guard: T(40), victory: S(25) },
  bow: { idle: S(0), battle: S(6), attack: S(0), guard: OFF(-6), victory: S(0) },
  twin: { idle: S(30, 20), battle: S(40, 60), attack: S(80, 60), guard: S(30, 60), victory: S(10, 30) },
};

/** Per-weapon exceptions to the family stance (angle deltas in degrees), kept explicit so nothing is silent. */
export const STANCE_TWEAK: Record<string, Partial<Record<Pose, { rot?: number; offRot?: number }>>> = {};
