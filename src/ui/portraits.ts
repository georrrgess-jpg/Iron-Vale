/**
 * Faces: where the head sits in each painted sprite, so one piece of art serves as a map token, a mission portrait and a
 * half-body story portrait. Values are fractions of the sprite: [face centre x, face centre y, face box as a share of width].
 */
import { h } from './dom';
import { img, dims } from '../game/assets';
import { baseEnemyId, enemyTint } from '../core/content/enemies';
import { enemyArtKey } from './components';

type Face = readonly [number, number, number];
const FOE_FACE: Readonly<Record<string, Face>> = {
  c1_ward_cultist: [0.47, 0.25, 0.42], c1_iron_sentry: [0.44, 0.17, 0.36], c1_bell_tyrant: [0.46, 0.34, 0.54],
  c2_thornling: [0.33, 0.35, 0.56], c2_briar_peddler: [0.3, 0.42, 0.46], c2_duchess_of_briars: [0.56, 0.16, 0.36],
  c3_drowned_dockhand: [0.47, 0.2, 0.42], c3_gull_harrier: [0.42, 0.27, 0.38], c3_anchorjaw: [0.48, 0.38, 0.42],
  c4_bog_wisp: [0.27, 0.66, 0.52], c4_mire_stalker: [0.45, 0.24, 0.42], c4_lantern_eater: [0.36, 0.36, 0.5],
  c5_slag_golem: [0.49, 0.17, 0.42], c5_bellows_imp: [0.42, 0.24, 0.42], c5_furnace_king: [0.59, 0.26, 0.44],
  c6_shard_wraith: [0.43, 0.2, 0.42], c6_glass_sentinel: [0.62, 0.21, 0.44], c6_mirror_knight: [0.45, 0.18, 0.4],
  c7_gaolhound: [0.2, 0.4, 0.4], c7_beastkeeper: [0.53, 0.29, 0.36], c7_crownmaw: [0.27, 0.36, 0.44],
  c8_storm_acolyte: [0.48, 0.24, 0.48], c8_belfry_gargoyle: [0.22, 0.44, 0.42], c8_thunder_choir: [0.47, 0.36, 0.48],
  c9_pale_duelist: [0.7, 0.22, 0.36], c9_court_herald: [0.57, 0.24, 0.4], c9_queen_of_knives: [0.5, 0.21, 0.46],
  c10_crown_revenant: [0.49, 0.21, 0.38], c10_regent_guard: [0.53, 0.19, 0.42], c10_dread_regent: [0.43, 0.14, 0.36],
  practice_dummy: [0.52, 0.18, 0.5],
};
const HERO_FACE: Readonly<Record<string, Face>> = {
  garrick: [0.62, 0.12, 0.36], bast: [0.6, 0.085, 0.32], kite: [0.68, 0.075, 0.34], sable: [0.66, 0.15, 0.46], vela: [0.6, 0.2, 0.44], brann: [0.52, 0.125, 0.38], nyx: [0.6, 0.1, 0.34],
};
const MID: Face = [0.5, 0.22, 0.45];
export const foeFace = (enemyId: string): Face => FOE_FACE[baseEnemyId(enemyId)] ?? MID;
export const heroFace = (hero: string): Face => HERO_FACE[hero] ?? MID;

/** Body art of a hero in a skin (falls back to the default skin, then to Garrick). */
export function heroBody(hero: string, skin?: string): string {
  const k = skin ? `${hero}_${skin.replace(/^[a-z]+_/, '')}_idle` : '';
  return k && img(k) ? k : img(`${hero}_idle`) ? `${hero}_idle` : 'garrick_idle';
}

/** Place a sprite so its face fills `box` px and its centre lands on (x, y) of the parent. Returns the image element. */
function placed(key: string, face: Face, box: number, x: number, y: number, alt = ''): HTMLImageElement {
  const d = dims(key) ?? { w: 600, h: 600 };
  const w = box / face[2], hh = w * (d.h / d.w);
  const im = h('img', { src: img(key), alt, draggable: 'false' }) as HTMLImageElement;
  Object.assign(im.style, { position: 'absolute', width: `${w.toFixed(1)}px`, height: `${hh.toFixed(1)}px`, left: `${(x - face[0] * w).toFixed(1)}px`, top: `${(y - face[1] * hh).toFixed(1)}px`, maxWidth: 'none' });
  return im;
}

/** Round-cropped face of a foe, `size` px square. */
export function foePortrait(enemyId: string, size: number, opts: { cls?: string; alt?: string; zoom?: number } = {}): HTMLElement {
  const face = foeFace(enemyId);
  const im = placed(enemyArtKey(enemyId), face, size * (opts.zoom ?? 0.86), size / 2, size * 0.52, opts.alt);
  const tint = enemyTint(enemyId);
  if (tint) im.style.filter = tint.split(' drop-shadow')[0];
  return h('span', { class: `fp ${opts.cls ?? ''}`, style: `width:${size}px;height:${size}px` }, im);
}
/** Cropped face of a hero, `size` px square. */
export function heroPortrait(hero: string, skin: string | undefined, size: number, cls = ''): HTMLElement {
  return h('span', { class: `fp ${cls}`, style: `width:${size}px;height:${size}px` }, placed(heroBody(hero, skin), heroFace(hero), size * 0.82, size / 2, size * 0.54));
}

/** Half-body placement for a story portrait: the face box in px and where its centre sits in the stage. */
export function bust(key: string, face: Face, box: number, x: number, y: number): HTMLImageElement { return placed(key, face, box, x, y); }
