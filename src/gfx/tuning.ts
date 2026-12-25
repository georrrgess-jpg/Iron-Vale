/**
 * Motion and light tables for the living stage. No logic: where each painted sprite bends, how it breathes, how a foe
 * attacks, and what the air of each chapter does. Sprite coordinates are fractions of the sprite (x right, y DOWN), like
 * ui/rig_data.ts; the stage converts them.
 */

/** One soft joint: everything inside the ellipse (cx, cy, rx, ry) turns about the pivot (px, py), most at the ellipse's core. */
export interface Bone {
  cx: number; cy: number; rx: number; ry: number; px: number; py: number;
  /** idle swing in degrees, and its rate in Hz */
  deg: number; hz: number;
  /** travelling wave down the cloth: angle amplitude in degrees, and wave count over one body height */
  wave: number; k: number;
  /** how much body motion drags it (0 stiff, 1 cloth) */
  lag: number;
}
const B = (cx: number, cy: number, rx: number, ry: number, px: number, py: number, deg: number, hz: number, wave = 0, k = 0, lag = 0.5): Bone => ({ cx, cy, rx, ry, px, py, deg, hz, wave, k, lag });
/** presets: a cape or long scarf, a plume / antenna / tail tip, a hanging tabard, a head, a hanging lantern or bell, a heavy limb */
const cape = (cx: number, cy: number, rx: number, ry: number, px: number, py: number, a = 1) => B(cx, cy, rx, ry, px, py, 2.4 * a, 0.31, 5.2 * a, 9, 1);
const plume = (cx: number, cy: number, rx: number, ry: number, px: number, py: number, a = 1) => B(cx, cy, rx, ry, px, py, 3.2 * a, 0.42, 6 * a, 13, 1.1);
const tab = (cx: number, cy: number, rx: number, ry: number, px: number, py: number, a = 1) => B(cx, cy, rx, ry, px, py, 2.2 * a, 0.36, 2.6 * a, 10, 0.8);
const head = (cx: number, cy: number, rx: number, ry: number, px: number, py: number, a = 1) => B(cx, cy, rx, ry, px, py, 1.5 * a, 0.22, 0, 0, 0.16);
const bell = (cx: number, cy: number, rx: number, ry: number, px: number, py: number, a = 1) => B(cx, cy, rx, ry, px, py, 7 * a, 0.5, 0, 0, 1.4);
const limb = (cx: number, cy: number, rx: number, ry: number, px: number, py: number, deg = 1.6, hz = 0.24) => B(cx, cy, rx, ry, px, py, deg, hz, 0, 0, 0.22);
const flame = (cx: number, cy: number, rx: number, ry: number, px: number, py: number, a = 1) => B(cx, cy, rx, ry, px, py, 2.5 * a, 1.1, 9 * a, 16, 0.7);

export interface SpriteTune {
  /** x of the feet's centre: the figure pivots and leans about it */
  foot: number;
  /** chest centre (x, y from the top) */
  chest: [number, number];
  bones: Bone[];
}
const T = (foot: number, cx: number, cy: number, ...bones: Bone[]): SpriteTune => ({ foot, chest: [cx, cy], bones });

/** Heroes, per pose. Skins of the same silhouette share the hero's entry. */
export const HERO_TUNE: Record<string, SpriteTune> = {
  garrick_battle: T(0.56, 0.6, 0.36, cape(0.19, 0.6, 0.3, 0.26, 0.43, 0.42), plume(0.45, 0.08, 0.17, 0.12, 0.62, 0.12), tab(0.58, 0.69, 0.1, 0.14, 0.59, 0.52), head(0.7, 0.15, 0.17, 0.17, 0.68, 0.27)),
  garrick_attack: T(0.5, 0.57, 0.36, cape(0.17, 0.42, 0.27, 0.3, 0.42, 0.29, 1.2), plume(0.49, 0.07, 0.14, 0.15, 0.6, 0.12), tab(0.51, 0.72, 0.08, 0.16, 0.53, 0.56), head(0.65, 0.16, 0.12, 0.2, 0.63, 0.32)),
  garrick_guard: T(0.55, 0.58, 0.36, cape(0.2, 0.66, 0.28, 0.28, 0.42, 0.42), plume(0.4, 0.08, 0.17, 0.12, 0.57, 0.12), tab(0.56, 0.68, 0.11, 0.15, 0.58, 0.51)),
  garrick_idle: T(0.6, 0.6, 0.3, cape(0.2, 0.68, 0.32, 0.26, 0.48, 0.36), plume(0.4, 0.08, 0.24, 0.1, 0.62, 0.1), tab(0.74, 0.55, 0.15, 0.13, 0.74, 0.42), head(0.68, 0.12, 0.2, 0.11, 0.62, 0.19)),
  garrick_victory: T(0.62, 0.66, 0.36, cape(0.22, 0.63, 0.3, 0.22, 0.46, 0.36), plume(0.5, 0.13, 0.17, 0.09, 0.64, 0.14), tab(0.71, 0.6, 0.12, 0.11, 0.7, 0.47), head(0.68, 0.18, 0.16, 0.1, 0.62, 0.25)),

  bast_battle: T(0.45, 0.5, 0.36, tab(0.51, 0.73, 0.12, 0.17, 0.53, 0.54), head(0.66, 0.15, 0.2, 0.18, 0.57, 0.26, 1.2), limb(0.18, 0.3, 0.26, 0.3, 0.42, 0.5, 0.7, 0.2)),
  bast_attack: T(0.48, 0.52, 0.38, tab(0.47, 0.8, 0.1, 0.18, 0.5, 0.6), head(0.72, 0.2, 0.15, 0.22, 0.6, 0.32), limb(0.3, 0.25, 0.2, 0.28, 0.45, 0.5, 0.7, 0.2)),
  bast_idle: T(0.55, 0.55, 0.32, tab(0.67, 0.65, 0.2, 0.17, 0.67, 0.47), head(0.6, 0.11, 0.24, 0.13, 0.57, 0.2, 1.1), limb(0.15, 0.35, 0.2, 0.3, 0.4, 0.5, 0.6, 0.2)),

  kite_battle: T(0.55, 0.58, 0.38, cape(0.15, 0.42, 0.22, 0.27, 0.38, 0.27, 1.3), plume(0.42, 0.18, 0.18, 0.12, 0.62, 0.26), tab(0.2, 0.7, 0.19, 0.16, 0.42, 0.57, 0.8), tab(0.6, 0.65, 0.08, 0.13, 0.6, 0.5), head(0.72, 0.15, 0.17, 0.17, 0.68, 0.28)),
  kite_attack: T(0.5, 0.57, 0.38, cape(0.15, 0.32, 0.24, 0.3, 0.45, 0.27, 1.3), plume(0.4, 0.15, 0.14, 0.14, 0.55, 0.24), tab(0.18, 0.7, 0.18, 0.18, 0.4, 0.6, 0.8), tab(0.52, 0.75, 0.07, 0.16, 0.54, 0.58), head(0.72, 0.18, 0.14, 0.22, 0.65, 0.34)),
  kite_idle: T(0.6, 0.62, 0.32, cape(0.14, 0.42, 0.24, 0.27, 0.45, 0.2, 1.2), plume(0.32, 0.16, 0.24, 0.1, 0.52, 0.2), tab(0.3, 0.7, 0.24, 0.14, 0.5, 0.55, 0.7), head(0.65, 0.1, 0.25, 0.12, 0.6, 0.2)),

  vela_battle: T(0.5, 0.5, 0.42, plume(0.4, 0.07, 0.2, 0.13, 0.6, 0.17), plume(0.66, 0.07, 0.11, 0.11, 0.68, 0.17), B(0.18, 0.7, 0.28, 0.3, 0.4, 0.47, 3.4, 0.55, 3, 7, 0.9), B(0.58, 0.79, 0.14, 0.13, 0.54, 0.64, 3, 0.55, 2, 8, 0.8), head(0.62, 0.22, 0.2, 0.18, 0.6, 0.34)),
  vela_attack: T(0.5, 0.55, 0.42, plume(0.53, 0.1, 0.16, 0.18, 0.68, 0.24), plume(0.8, 0.1, 0.09, 0.14, 0.78, 0.22), B(0.18, 0.48, 0.27, 0.26, 0.42, 0.42, 3.4, 0.6, 3.4, 8, 1), tab(0.36, 0.72, 0.17, 0.14, 0.46, 0.58)),
  vela_idle: T(0.56, 0.55, 0.38, plume(0.38, 0.07, 0.27, 0.11, 0.58, 0.14), plume(0.74, 0.07, 0.14, 0.1, 0.68, 0.14), B(0.18, 0.7, 0.28, 0.24, 0.42, 0.48, 3, 0.5, 2.6, 7, 0.8), B(0.86, 0.7, 0.24, 0.22, 0.68, 0.5, 3, 0.5, 2.6, 7, 0.8), head(0.6, 0.18, 0.26, 0.13, 0.57, 0.28)),

  brann_battle: T(0.47, 0.5, 0.38, tab(0.45, 0.73, 0.13, 0.17, 0.46, 0.54), head(0.53, 0.15, 0.26, 0.18, 0.48, 0.29, 1.1), limb(0.18, 0.45, 0.16, 0.24, 0.24, 0.28, 0.9)),
  brann_attack: T(0.47, 0.5, 0.4, cape(0.25, 0.7, 0.24, 0.2, 0.44, 0.58, 0.8), head(0.6, 0.17, 0.2, 0.2, 0.52, 0.34)),
  brann_idle: T(0.52, 0.45, 0.32, tab(0.57, 0.68, 0.19, 0.17, 0.57, 0.46), head(0.55, 0.12, 0.28, 0.14, 0.5, 0.23), limb(0.88, 0.48, 0.18, 0.22, 0.75, 0.35, 0.8)),

  nyx_battle: T(0.55, 0.55, 0.32, cape(0.18, 0.55, 0.3, 0.28, 0.44, 0.28), B(0.1, 0.82, 0.15, 0.22, 0.26, 0.72, 7, 0.32, 9, 10, 0.9), tab(0.6, 0.65, 0.1, 0.13, 0.58, 0.48), cape(0.62, 0.78, 0.14, 0.14, 0.56, 0.6, 0.7), head(0.62, 0.13, 0.19, 0.16, 0.58, 0.26)),
  nyx_attack: T(0.5, 0.55, 0.4, cape(0.2, 0.35, 0.3, 0.3, 0.52, 0.22, 1.2), B(0.12, 0.58, 0.16, 0.16, 0.3, 0.55, 7, 0.4, 9, 10, 1), tab(0.54, 0.78, 0.08, 0.17, 0.54, 0.6), head(0.77, 0.15, 0.13, 0.2, 0.68, 0.28)),
  nyx_idle: T(0.52, 0.55, 0.3, cape(0.2, 0.55, 0.27, 0.27, 0.42, 0.25), B(0.15, 0.82, 0.22, 0.13, 0.37, 0.72, 7, 0.3, 8, 12, 0.8), cape(0.86, 0.68, 0.2, 0.2, 0.66, 0.42, 0.8), head(0.55, 0.1, 0.24, 0.12, 0.52, 0.18)),

  sable_battle: T(0.62, 0.58, 0.38, cape(0.18, 0.44, 0.26, 0.14, 0.46, 0.31, 1.1), B(0.2, 0.57, 0.25, 0.13, 0.5, 0.54, 6, 0.34, 8, 9, 0.9), tab(0.55, 0.7, 0.1, 0.09, 0.56, 0.58), head(0.66, 0.16, 0.3, 0.16, 0.58, 0.29)),
  sable_attack: T(0.76, 0.62, 0.36, cape(0.3, 0.34, 0.26, 0.2, 0.55, 0.26, 1.2), B(0.3, 0.5, 0.22, 0.13, 0.5, 0.52, 6, 0.4, 8, 9, 1), tab(0.62, 0.74, 0.16, 0.13, 0.6, 0.6), head(0.72, 0.16, 0.22, 0.16, 0.65, 0.3)),
  sable_idle: T(0.65, 0.6, 0.36, cape(0.22, 0.44, 0.3, 0.18, 0.48, 0.3), B(0.25, 0.62, 0.3, 0.14, 0.52, 0.55, 6, 0.3, 8, 10, 0.8), head(0.68, 0.16, 0.34, 0.15, 0.58, 0.27), tab(0.62, 0.68, 0.2, 0.08, 0.6, 0.56)),
};

export type FoeAttack = 'slash' | 'claw' | 'slam' | 'magic' | 'bite' | 'thrust';
export interface FoeTune extends SpriteTune {
  /** body weight: 0.6 darts, 1 normal, 1.7 moves like a mountain */
  mass: number;
  /** breaths per second and depth */
  hz: number; breath: number;
  /** floaters bob and never touch the ground */
  float?: number;
  attack: FoeAttack;
  /** colour of its attacks and its glow (r g b, 0..1) */
  glow: [number, number, number];
  /** burning or crackling body parts flicker */
  hot?: number;
}
interface FoeOpt { mass?: number; hz?: number; breath?: number; float?: number; hot?: number }
const F = (foot: number, cx: number, cy: number, attack: FoeAttack, glow: [number, number, number], o: FoeOpt, ...bones: Bone[]): FoeTune =>
  ({ foot, chest: [cx, cy], bones, attack, glow, mass: o.mass ?? 1, hz: o.hz ?? 0.3, breath: o.breath ?? 1, float: o.float, hot: o.hot });
const EMB: [number, number, number] = [1, 0.48, 0.16], VIO: [number, number, number] = [0.72, 0.34, 1], ICE: [number, number, number] = [0.42, 0.86, 1], GRN: [number, number, number] = [0.5, 1, 0.35], RED: [number, number, number] = [1, 0.24, 0.24], STL: [number, number, number] = [0.8, 0.9, 1], STO: [number, number, number] = [0.45, 0.8, 1];

export const FOE_TUNE: Record<string, FoeTune> = {
  enemy_c1_ward_cultist: F(0.5, 0.55, 0.42, 'magic', VIO, {}, cape(0.75, 0.8, 0.28, 0.22, 0.6, 0.5, 0.9), bell(0.07, 0.36, 0.09, 0.11, 0.08, 0.24), head(0.5, 0.17, 0.27, 0.2, 0.5, 0.36, 1.2), cape(0.9, 0.55, 0.12, 0.2, 0.82, 0.38, 0.6), tab(0.55, 0.75, 0.1, 0.18, 0.55, 0.5)),
  enemy_c1_iron_sentry: F(0.5, 0.48, 0.35, 'slam', STL, { mass: 1.45, hz: 0.22 }, limb(0.87, 0.4, 0.16, 0.32, 0.76, 0.62, 3), tab(0.5, 0.75, 0.12, 0.2, 0.5, 0.52), limb(0.15, 0.55, 0.18, 0.4, 0.3, 0.45, 0.9), head(0.42, 0.14, 0.13, 0.17, 0.44, 0.28)),
  enemy_c1_bell_tyrant: F(0.5, 0.48, 0.33, 'slam', EMB, { mass: 1.75, hz: 0.17, breath: 0.6 }, B(0.47, 0.32, 0.4, 0.42, 0.47, 0.62, 1.7, 0.17, 0, 0, 0.3), bell(0.45, 0.62, 0.07, 0.07, 0.46, 0.53, 1.3), limb(0.86, 0.52, 0.17, 0.32, 0.75, 0.26, 2, 0.17), limb(0.12, 0.52, 0.16, 0.3, 0.26, 0.32, 2, 0.17)),
  enemy_c1_bell_tyrant_p2: F(0.5, 0.48, 0.38, 'slam', EMB, { mass: 1.6, hz: 0.3, hot: 0.8 }, B(0.5, 0.36, 0.34, 0.36, 0.5, 0.64, 2, 0.3, 0, 0, 0.3), limb(0.8, 0.16, 0.22, 0.24, 0.74, 0.42, 3, 0.3), limb(0.12, 0.52, 0.17, 0.28, 0.27, 0.36, 2, 0.3)),
  enemy_c2_briar_peddler: F(0.42, 0.45, 0.45, 'magic', GRN, { hz: 0.26 }, limb(0.62, 0.22, 0.4, 0.3, 0.55, 0.52, 1.6, 0.26), bell(0.73, 0.46, 0.08, 0.12, 0.73, 0.34), head(0.22, 0.35, 0.22, 0.16, 0.35, 0.45, 1.3), tab(0.68, 0.72, 0.2, 0.12, 0.6, 0.55)),
  enemy_c2_thornling: F(0.45, 0.42, 0.5, 'claw', GRN, { mass: 0.8, hz: 0.42 }, B(0.33, 0.25, 0.3, 0.28, 0.42, 0.52, 3, 0.42, 0, 0, 0.5), B(0.74, 0.14, 0.27, 0.24, 0.62, 0.42, 4, 0.34, 5, 7, 1), limb(0.12, 0.62, 0.17, 0.17, 0.3, 0.46, 4, 0.42), limb(0.87, 0.55, 0.15, 0.2, 0.7, 0.42, 4, 0.42)),
  enemy_c2_duchess_of_briars: F(0.48, 0.52, 0.3, 'thrust', [1, 0.3, 0.45], { hz: 0.22 }, B(0.72, 0.18, 0.15, 0.17, 0.6, 0.1, 3, 0.3, 5, 9, 1), B(0.1, 0.58, 0.17, 0.22, 0.36, 0.6, 5, 0.3, 7, 8, 1), tab(0.5, 0.9, 0.5, 0.16, 0.5, 0.55, 0.7), limb(0.28, 0.2, 0.18, 0.14, 0.47, 0.22, 3, 0.22), head(0.6, 0.12, 0.12, 0.12, 0.6, 0.22)),
  enemy_c3_drowned_dockhand: F(0.5, 0.55, 0.42, 'slash', [0.4, 1, 0.85], { hz: 0.2 }, limb(0.14, 0.4, 0.2, 0.18, 0.42, 0.46, 3.4, 0.2), head(0.45, 0.16, 0.2, 0.17, 0.52, 0.3, 2.4), tab(0.62, 0.72, 0.16, 0.12, 0.6, 0.58)),
  enemy_c3_gull_harrier: F(0.42, 0.45, 0.42, 'slash', STL, { mass: 0.7, hz: 0.4 }, B(0.17, 0.25, 0.24, 0.32, 0.38, 0.38, 6, 0.55, 3, 6, 0.8), B(0.83, 0.25, 0.24, 0.32, 0.62, 0.38, -6, 0.55, 3, 6, 0.8), tab(0.72, 0.76, 0.17, 0.14, 0.62, 0.56), head(0.42, 0.24, 0.15, 0.17, 0.48, 0.36, 1.8), plume(0.66, 0.2, 0.09, 0.1, 0.56, 0.16)),
  enemy_c3_anchorjaw: F(0.62, 0.65, 0.42, 'slam', [0.45, 0.8, 1], { mass: 1.5, hz: 0.26, breath: 1.3 }, B(0.14, 0.62, 0.2, 0.32, 0.36, 0.14, 4, 0.22, 2, 5, 1), B(0.95, 0.64, 0.1, 0.16, 0.85, 0.66, 8, 0.4, 0, 0, 0.8), limb(0.86, 0.14, 0.18, 0.2, 0.8, 0.36, 2.4, 0.26), head(0.5, 0.33, 0.16, 0.2, 0.62, 0.46, 1.4)),
  enemy_c4_bog_wisp: F(0.3, 0.3, 0.72, 'magic', GRN, { mass: 0.6, hz: 0.5, float: 1, hot: 0.6, breath: 1.6 }, flame(0.72, 0.2, 0.34, 0.3, 0.45, 0.48, 1), B(0.35, 0.95, 0.35, 0.12, 0.3, 0.82, 0, 0.4, 5, 12, 0.7)),
  enemy_c4_mire_stalker: F(0.5, 0.52, 0.48, 'thrust', GRN, { mass: 0.8, hz: 0.42 }, head(0.42, 0.22, 0.22, 0.22, 0.48, 0.42, 2.2), plume(0.78, 0.14, 0.14, 0.17, 0.72, 0.36, 0.8), limb(0.14, 0.45, 0.2, 0.12, 0.45, 0.52, 1.6, 0.42), tab(0.68, 0.72, 0.16, 0.12, 0.62, 0.56), bell(0.93, 0.72, 0.07, 0.12, 0.93, 0.6)),
  enemy_c4_lantern_eater: F(0.5, 0.5, 0.55, 'bite', [1, 0.72, 0.25], { mass: 1.6, hz: 0.24, breath: 1.7, hot: 0.4 }, bell(0.07, 0.26, 0.1, 0.17, 0.08, 0.08, 1.2), B(0.2, 0.08, 0.24, 0.12, 0.42, 0.16, 3, 0.24, 2, 6, 0.8), B(0.28, 0.3, 0.26, 0.24, 0.5, 0.4, 2.2, 0.24, 0, 0, 0.3)),
  enemy_c5_bellows_imp: F(0.55, 0.5, 0.45, 'magic', EMB, { mass: 0.7, hz: 0.7, hot: 0.5 }, B(0.86, 0.76, 0.17, 0.18, 0.62, 0.78, 7, 0.6, 8, 8, 1), limb(0.8, 0.38, 0.22, 0.32, 0.6, 0.5, 4, 0.7), head(0.42, 0.18, 0.24, 0.2, 0.45, 0.34, 2.4), limb(0.12, 0.5, 0.18, 0.18, 0.4, 0.52, 3, 0.7)),
  enemy_c5_slag_golem: F(0.48, 0.45, 0.38, 'slam', EMB, { mass: 1.75, hz: 0.17, hot: 1 }, limb(0.13, 0.56, 0.18, 0.32, 0.24, 0.3, 2.4, 0.17), limb(0.85, 0.5, 0.2, 0.34, 0.74, 0.22, 2.4, 0.17), head(0.45, 0.14, 0.17, 0.15, 0.47, 0.27, 1.4)),
  enemy_c5_furnace_king: F(0.5, 0.48, 0.45, 'slam', EMB, { mass: 1.65, hz: 0.2, hot: 1 }, flame(0.6, 0.07, 0.18, 0.13, 0.58, 0.2, 0.9), flame(0.57, 0.36, 0.14, 0.15, 0.57, 0.2, 0.5), limb(0.17, 0.3, 0.2, 0.36, 0.3, 0.56, 1.8, 0.2), cape(0.9, 0.72, 0.13, 0.22, 0.8, 0.42, 0.7), cape(0.2, 0.75, 0.13, 0.15, 0.3, 0.55, 0.6)),
  enemy_c6_glass_sentinel: F(0.42, 0.45, 0.4, 'thrust', ICE, { mass: 1.2, hz: 0.24 }, plume(0.68, 0.16, 0.17, 0.12, 0.54, 0.14), limb(0.2, 0.25, 0.2, 0.4, 0.24, 0.55, 1.6, 0.24), limb(0.8, 0.6, 0.22, 0.34, 0.62, 0.45, 1, 0.24)),
  enemy_c6_shard_wraith: F(0.5, 0.42, 0.35, 'slash', VIO, { mass: 0.6, hz: 0.4, float: 1.1, hot: 0.5 }, B(0.55, 0.82, 0.24, 0.24, 0.5, 0.58, 6, 0.34, 12, 9, 1.2), B(0.76, 0.15, 0.26, 0.17, 0.5, 0.2, 4, 0.4, 9, 9, 1.1), limb(0.13, 0.62, 0.2, 0.24, 0.4, 0.45, 5, 0.4), limb(0.9, 0.6, 0.15, 0.24, 0.7, 0.42, 5, 0.4)),
  enemy_c6_mirror_knight: F(0.45, 0.4, 0.42, 'slash', ICE, { mass: 1.2, hz: 0.24 }, cape(0.82, 0.66, 0.24, 0.32, 0.6, 0.4), plume(0.5, 0.08, 0.18, 0.12, 0.38, 0.12), B(0.78, 0.23, 0.22, 0.27, 0.62, 0.42, 3, 0.35, 2, 6, 0.9), limb(0.36, 0.42, 0.34, 0.18, 0.4, 0.5, 0.9, 0.24)),
  enemy_c7_gaolhound: F(0.5, 0.45, 0.45, 'bite', RED, { mass: 0.75, hz: 1.05, breath: 2 }, B(0.16, 0.42, 0.22, 0.42, 0.36, 0.5, 2.6, 0.52, 0, 0, 0.4), B(0.88, 0.2, 0.16, 0.28, 0.78, 0.4, 6, 0.6, 5, 7, 0.9), bell(0.32, 0.6, 0.06, 0.12, 0.32, 0.46, 1)),
  enemy_c7_beastkeeper: F(0.5, 0.5, 0.45, 'claw', [1, 0.7, 0.35], { mass: 1.2, hz: 0.24 }, B(0.24, 0.12, 0.34, 0.24, 0.13, 0.42, 5, 0.32, 7, 6, 1), bell(0.92, 0.2, 0.09, 0.16, 0.93, 0.04), bell(0.6, 0.72, 0.09, 0.12, 0.6, 0.6, 0.7), head(0.55, 0.27, 0.12, 0.14, 0.55, 0.4)),
  enemy_c7_crownmaw: F(0.5, 0.45, 0.5, 'bite', RED, { mass: 1.35, hz: 0.55, breath: 1.7 }, B(0.26, 0.36, 0.32, 0.44, 0.46, 0.55, 2.2, 0.28, 1.2, 8, 0.4), B(0.92, 0.32, 0.14, 0.32, 0.86, 0.72, 7, 0.36, 6, 6, 1), head(0.27, 0.12, 0.2, 0.17, 0.3, 0.3, 0.8)),
  enemy_c8_belfry_gargoyle: F(0.5, 0.45, 0.55, 'claw', STL, { mass: 1.6, hz: 0.3, breath: 1.2 }, B(0.76, 0.2, 0.3, 0.32, 0.55, 0.5, 4, 0.3, 1.5, 5, 0.7), B(0.24, 0.18, 0.18, 0.2, 0.4, 0.38, -4, 0.3, 0, 0, 0.6), bell(0.3, 0.7, 0.08, 0.12, 0.29, 0.56, 1.1), B(0.92, 0.7, 0.13, 0.24, 0.74, 0.82, 5, 0.34, 4, 7, 0.8), head(0.18, 0.5, 0.18, 0.2, 0.35, 0.55, 1.4)),
  enemy_c8_storm_acolyte: F(0.5, 0.48, 0.42, 'magic', STO, { hz: 0.3, hot: 0.4 }, B(0.8, 0.2, 0.22, 0.27, 0.7, 0.46, 4, 0.36, 0, 0, 0.7), tab(0.5, 0.82, 0.42, 0.16, 0.5, 0.5, 0.8), limb(0.12, 0.52, 0.18, 0.2, 0.34, 0.42, 3.4, 0.3), head(0.42, 0.25, 0.2, 0.15, 0.48, 0.38, 1.6)),
  enemy_c8_thunder_choir: F(0.5, 0.5, 0.45, 'magic', STO, { mass: 1.1, hz: 0.26, float: 0.55, hot: 0.7, breath: 1.4 }, B(0.5, 0.18, 0.56, 0.26, 0.5, 0.5, 2.4, 0.22, 1, 6, 0.9), B(0.5, 0.92, 0.5, 0.16, 0.5, 0.62, 2, 0.3, 4, 10, 0.8), cape(0.08, 0.55, 0.18, 0.16, 0.3, 0.5, 0.8), cape(0.92, 0.55, 0.18, 0.16, 0.7, 0.5, 0.8)),
  enemy_c9_court_herald: F(0.45, 0.45, 0.42, 'thrust', [1, 0.8, 0.35], { hz: 0.28 }, cape(0.92, 0.27, 0.13, 0.18, 0.84, 0.16, 0.9), cape(0.18, 0.47, 0.13, 0.17, 0.2, 0.26, 0.8), plume(0.66, 0.08, 0.17, 0.12, 0.52, 0.18), cape(0.24, 0.72, 0.16, 0.16, 0.38, 0.5, 0.8)),
  enemy_c9_pale_duelist: F(0.55, 0.6, 0.38, 'thrust', [1, 0.6, 0.85], { mass: 0.65, hz: 0.36 }, plume(0.78, 0.12, 0.17, 0.15, 0.62, 0.2), limb(0.18, 0.38, 0.28, 0.13, 0.5, 0.36, 2.4, 0.36), tab(0.63, 0.58, 0.18, 0.12, 0.63, 0.46), limb(0.92, 0.37, 0.12, 0.13, 0.75, 0.34, 4, 0.36), head(0.65, 0.2, 0.14, 0.18, 0.67, 0.3, 1.4)),
  enemy_c9_queen_of_knives: F(0.5, 0.5, 0.38, 'slash', RED, { hz: 0.24 }, B(0.13, 0.25, 0.18, 0.17, 0.28, 0.42, 4, 0.3, 0, 0, 0.7), B(0.87, 0.4, 0.18, 0.16, 0.7, 0.5, -4, 0.3, 0, 0, 0.7), tab(0.5, 0.88, 0.52, 0.18, 0.5, 0.48, 0.7), head(0.55, 0.15, 0.18, 0.16, 0.55, 0.28, 1.3)),
  enemy_c10_regent_guard: F(0.5, 0.52, 0.4, 'thrust', RED, { mass: 1.35, hz: 0.22 }, plume(0.74, 0.16, 0.24, 0.17, 0.54, 0.12), limb(0.2, 0.25, 0.2, 0.42, 0.24, 0.52, 1.5, 0.22), limb(0.85, 0.6, 0.2, 0.34, 0.68, 0.48, 1, 0.22), tab(0.45, 0.8, 0.22, 0.13, 0.5, 0.6)),
  enemy_c10_crown_revenant: F(0.55, 0.55, 0.42, 'slash', VIO, { hz: 0.28, hot: 0.4 }, cape(0.84, 0.58, 0.24, 0.32, 0.64, 0.34), flame(0.72, 0.1, 0.2, 0.16, 0.56, 0.2, 0.7), limb(0.16, 0.5, 0.26, 0.2, 0.42, 0.62, 2.4, 0.28), tab(0.55, 0.74, 0.12, 0.16, 0.55, 0.52)),
  enemy_c10_dread_regent: F(0.38, 0.4, 0.4, 'magic', [0.95, 0.35, 1], { mass: 1.2, hz: 0.22, hot: 0.5 }, cape(0.8, 0.76, 0.32, 0.3, 0.52, 0.38), head(0.42, 0.13, 0.13, 0.15, 0.42, 0.25), limb(0.12, 0.25, 0.16, 0.34, 0.16, 0.6, 1.8, 0.22), tab(0.37, 0.82, 0.18, 0.18, 0.4, 0.5, 0.7), limb(0.68, 0.42, 0.14, 0.12, 0.55, 0.38, 3, 0.22)),
  enemy_practice_dummy: F(0.45, 0.48, 0.42, 'slam', [1, 0.7, 0.4], { hz: 0.18, breath: 0 }, B(0.5, 0.32, 0.6, 0.42, 0.46, 0.84, 1.6, 0.3, 0, 0, 0.9), tab(0.45, 0.68, 0.24, 0.1, 0.45, 0.56)),
};
export const FOE_DEFAULT: FoeTune = F(0.5, 0.5, 0.4, 'slash', EMB, {}, head(0.5, 0.16, 0.25, 0.18, 0.5, 0.34), tab(0.5, 0.8, 0.3, 0.16, 0.5, 0.55, 0.6));

/** Strike feel per weapon family. Angles are degrees added to the painted stance (negative = drawn back). */
export interface FamilyTune {
  /** wind-up angle while still in the battle pose; swing start angle in the attack pose; follow-through past the stance */
  wind: number; from: number; over: number;
  /** pull-back / thrust along the shaft, in weapon lengths */
  pull: number; thrust: number;
  lean: number; squash: number;
  /** hit weight: scales shake, ring, dust */
  weight: number;
  color: [number, number, number];
}
export const FAMILY: Record<string, FamilyTune> = {
  greatsword: { wind: -78, from: -165, over: 20, pull: 0, thrust: 0, lean: 0.1, squash: 0.07, weight: 1.1, color: [0.55, 0.9, 1] },
  hammer: { wind: -95, from: -170, over: 26, pull: 0, thrust: 0, lean: 0.16, squash: 0.11, weight: 1.6, color: [1, 0.62, 0.3] },
  spear: { wind: -6, from: -10, over: 3, pull: 0.2, thrust: 0.14, lean: 0.11, squash: 0.05, weight: 0.9, color: [0.65, 0.95, 1] },
  bow: { wind: 4, from: -8, over: 6, pull: 0.03, thrust: 0, lean: 0.08, squash: 0.03, weight: 0.8, color: [0.7, 1, 0.9] },
  twin: { wind: -70, from: -120, over: 26, pull: 0, thrust: 0, lean: 0.09, squash: 0.05, weight: 0.8, color: [0.5, 0.95, 1] },
};

/** Ultimate signature per hero: two colours and the kind of finisher. */
export const ULT: Record<string, { a: [number, number, number]; b: [number, number, number]; style: 'blades' | 'quake' | 'volley' | 'lance' | 'charge' | 'shadow' | 'frost' }> = {
  garrick: { a: [1, 0.55, 0.2], b: [0.45, 0.85, 1], style: 'blades' },
  bast: { a: [0.3, 0.95, 0.75], b: [1, 0.7, 0.35], style: 'quake' },
  kite: { a: [0.3, 1, 0.85], b: [0.9, 1, 1], style: 'volley' },
  vela: { a: [1, 0.78, 0.5], b: [0.75, 0.9, 1], style: 'lance' },
  brann: { a: [1, 0.42, 0.18], b: [1, 0.8, 0.5], style: 'charge' },
  nyx: { a: [0.4, 0.75, 1], b: [1, 0.3, 0.5], style: 'shadow' },
  sable: { a: [0.4, 0.88, 1], b: [0.9, 0.98, 1], style: 'frost' },
};

/** Air, light and moving parts of each battle backdrop. Points are fractions of the painted image (x, y down). */
export interface Atmos {
  /** floor band of the image: where the stone starts, and the lowest line shown (the front edge of the floor) */
  floor: [number, number];
  /** light on the characters: sky side, ground side, rim */
  top: [number, number, number]; bot: [number, number, number]; rim: [number, number, number];
  /** drifting mist: colour + amount, centre y */
  fog?: [number, number, number, number]; fogY?: number;
  /** water band: y0, y1, strength; heat haze; god rays (x, y, strength); aurora; rain; lightning */
  water?: [number, number, number]; haze?: number; rays?: [number, number, number]; raysC?: [number, number, number]; aurora?: number; rain?: number; bolts?: number;
  /** parts of the painting that sway: x, y, rx, ry, pivot y, amount (px of 1000), Hz, wave */
  sway?: Array<[number, number, number, number, number, number, number, number]>;
  /** flickering lights: x, y, radius, r, g, b, strength */
  lights?: Array<[number, number, number, number, number, number, number]>;
  /** CSS-style grade of the backdrop, for paintings so bright that light has no room */
  grade?: string;
  /** ambient particles: kind and how many live at once */
  air: Array<[AirKind, number]>;
}
export type AirKind = 'mote' | 'leaf' | 'petal' | 'pollen' | 'spray' | 'wisp' | 'ember' | 'glint' | 'dust' | 'splash' | 'candle' | 'ash' | 'snow' | 'gull';
const WARM: [number, number, number] = [1, 0.62, 0.25];
export const ATMOS: Record<number, Atmos> = {
  1: { floor: [0.69, 0.865], top: [1.04, 1, 1.03], bot: [0.9, 0.95, 1.06], rim: [1, 0.78, 0.62], fog: [0.86, 0.9, 1, 0.55], fogY: 0.6, rays: [0.72, -0.1, 0.32], raysC: [1, 0.86, 0.72], sway: [[0.055, 0.4, 0.05, 0.15, 0.28, 9, 0.35, 14], [0.955, 0.4, 0.05, 0.15, 0.28, 9, 0.35, 14], [0.42, 0.24, 0.12, 0.05, 0.2, 3, 0.4, 20], [0.15, 0.09, 0.05, 0.12, 0.02, 4, 0.4, 16]], air: [['mote', 14], ['leaf', 5]] },
  2: { floor: [0.69, 0.865], top: [1.05, 1, 0.98], bot: [0.94, 1, 0.98], rim: [1, 0.76, 0.66], fog: [1, 0.93, 0.9, 0.28], fogY: 0.6, rays: [0.6, -0.1, 0.34], raysC: [1, 0.88, 0.7], sway: [[0.225, 0.3, 0.05, 0.12, 0.17, 10, 0.4, 0], [0.82, 0.33, 0.05, 0.14, 0.17, 10, 0.37, 0], [0.12, 0.4, 0.1, 0.06, 0.34, 4, 0.5, 26], [0.88, 0.42, 0.11, 0.06, 0.34, 4, 0.5, 26]], air: [['petal', 15], ['pollen', 14]] },
  3: { floor: [0.64, 0.8], top: [0.96, 1.04, 1.05], bot: [0.98, 0.96, 0.92], rim: [0.6, 1, 0.95], fog: [0.7, 0.98, 0.95, 0.5], fogY: 0.48, water: [0.5, 0.64, 1], sway: [[0.77, 0.38, 0.17, 0.2, 0.55, 5, 0.16, 0], [0.86, 0.3, 0.04, 0.12, 0.17, 9, 0.3, 0], [0.915, 0.34, 0.04, 0.09, 0.27, 9, 0.42, 0], [0.24, 0.27, 0.06, 0.08, 0.22, 5, 0.5, 20]], lights: [[0.1, 0.33, 0.13, 1, 0.66, 0.28, 0.7], [0.915, 0.34, 0.12, 1, 0.66, 0.28, 0.7], [0.355, 0.51, 0.05, 1, 0.7, 0.35, 0.6], [0.4, 0.5, 0.05, 1, 0.7, 0.35, 0.6]], air: [['spray', 16], ['gull', 1], ['mote', 6]] },
  4: { floor: [0.665, 0.8], top: [0.9, 1.04, 0.92], bot: [1.05, 1, 0.82], rim: [0.7, 1, 0.6], fog: [0.45, 0.8, 0.6, 0.55], fogY: 0.56, water: [0.46, 0.64, 0.8], sway: [[0.42, 0.1, 0.12, 0.14, 0.02, 6, 0.24, 10], [0.25, 0.22, 0.05, 0.11, 0.12, 9, 0.35, 0], [0.825, 0.29, 0.04, 0.09, 0.21, 9, 0.4, 0], [0.19, 0.5, 0.06, 0.14, 0.62, 5, 0.4, 0], [0.9, 0.55, 0.06, 0.12, 0.66, 5, 0.36, 0]], lights: [[0.25, 0.22, 0.14, 1, 0.7, 0.25, 0.9], [0.825, 0.295, 0.11, 1, 0.7, 0.25, 0.8], [0.41, 0.565, 0.07, 1, 0.75, 0.3, 0.7], [0.6, 0.5, 0.06, 1, 0.75, 0.3, 0.7], [0.745, 0.54, 0.07, 1, 0.75, 0.3, 0.7], [0.68, 0.1, 0.16, 1, 0.95, 0.7, 0.45]], air: [['wisp', 7], ['pollen', 14]] },
  5: { floor: [0.7, 0.84], top: [1.06, 0.95, 0.9], bot: [1.12, 0.9, 0.78], rim: [1, 0.55, 0.22], fog: [1, 0.36, 0.14, 0.28], fogY: 0.62, haze: 1, sway: [[0.24, 0.24, 0.05, 0.18, 0.08, 7, 0.26, 0], [0.76, 0.18, 0.05, 0.12, 0.08, 6, 0.24, 0]], lights: [[0.09, 0.47, 0.2, 1, 0.5, 0.14, 1], [0.91, 0.47, 0.2, 1, 0.5, 0.14, 1], [0.71, 0.48, 0.12, 1, 0.6, 0.2, 0.8], [0.36, 0.38, 0.08, 1, 0.55, 0.2, 0.6]], air: [['ember', 26]] },
  6: { floor: [0.695, 0.835], top: [0.97, 1, 1.03], bot: [0.86, 0.94, 1.06], rim: [0.6, 0.85, 1], fog: [0.74, 0.88, 1, 0.3], fogY: 0.6, grade: 'brightness(.87) saturate(1.16)', rays: [0.3, -0.1, 0.12], raysC: [0.9, 0.97, 1], air: [['glint', 9], ['snow', 14]] },
  7: { floor: [0.69, 0.84], top: [1.06, 0.99, 0.9], bot: [1.02, 0.94, 0.86], rim: [1, 0.72, 0.4], fog: [1, 0.74, 0.45, 0.35], fogY: 0.58, rays: [0.5, 0.2, 0.75], raysC: [1, 0.8, 0.48], sway: [[0.04, 0.42, 0.04, 0.13, 0.3, 8, 0.32, 14], [0.965, 0.42, 0.04, 0.13, 0.3, 8, 0.32, 14], [0.94, 0.26, 0.05, 0.1, 0.18, 4, 0.4, 14]], air: [['dust', 24], ['leaf', 4]] },
  8: { floor: [0.695, 0.835], top: [0.9, 1, 1.12], bot: [0.85, 0.97, 1.12], rim: [0.55, 0.9, 1], fog: [0.4, 0.66, 1, 0.45], fogY: 0.58, rain: 1, bolts: 1, sway: [[0.115, 0.4, 0.08, 0.2, 0.2, 7, 0.3, 0], [0.905, 0.4, 0.08, 0.2, 0.2, 7, 0.28, 0]], air: [['splash', 14]] },
  9: { floor: [0.69, 0.84], top: [1.02, 1.02, 1.02], bot: [0.98, 1, 1.03], rim: [1, 0.88, 0.76], fog: [1, 0.97, 0.94, 0.3], fogY: 0.6, rays: [0.5, 0, 0.4], raysC: [1, 0.94, 0.85], sway: [[0.5, 0.15, 0.13, 0.14, 0, 3.4, 0.2, 0], [0.24, 0.2, 0.05, 0.1, 0, 5, 0.26, 0], [0.78, 0.2, 0.05, 0.1, 0, 5, 0.24, 0], [0.12, 0.45, 0.06, 0.3, 0.12, 5, 0.3, 10], [0.9, 0.45, 0.06, 0.3, 0.12, 5, 0.3, 10]], lights: [[0.5, 0.14, 0.2, 1, 0.85, 0.6, 0.6], [0.24, 0.2, 0.08, 1, 0.82, 0.55, 0.5], [0.78, 0.2, 0.08, 1, 0.82, 0.55, 0.5]], air: [['candle', 14], ['glint', 6]] },
  10: { floor: [0.69, 0.84], top: [1, 0.98, 1.06], bot: [0.9, 0.94, 1.08], rim: [1, 0.72, 0.55], fog: [0.72, 0.78, 1, 0.55], fogY: 0.6, sway: [[0.055, 0.3, 0.05, 0.16, 0.16, 9, 0.35, 14], [0.21, 0.26, 0.04, 0.16, 0.12, 8, 0.33, 14], [0.94, 0.28, 0.05, 0.18, 0.12, 9, 0.35, 14], [0.58, 0.13, 0.2, 0.14, 0.9, 6, 0.11, 0]], air: [['ash', 26], ['ember', 7]] },
  11: { floor: [0.71, 0.835], top: [0.92, 1.02, 1.1], bot: [1.08, 0.94, 0.88], rim: [0.5, 0.95, 1], fog: [0.5, 0.75, 0.85, 0.32], fogY: 0.62, haze: 0.4, aurora: 1, sway: [[0.24, 0.24, 0.05, 0.18, 0.08, 7, 0.26, 0], [0.76, 0.18, 0.05, 0.12, 0.08, 6, 0.24, 0]], lights: [[0.09, 0.48, 0.18, 1, 0.36, 0.12, 0.9], [0.91, 0.48, 0.18, 1, 0.36, 0.12, 0.9], [0.71, 0.46, 0.12, 1, 0.4, 0.14, 0.8]], air: [['snow', 26], ['ember', 9]] },
};
