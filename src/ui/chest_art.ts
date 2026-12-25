/**
 * The chests: four 3D-rendered tiers (scripts/blender/chests.py, packed by scripts/blender/chests_pack.py), one camera.
 *
 * - victory: timber and glacier steel with copper studs and an ice seal (every mission chest).
 * - epic:    dark steel grown through with violet crystal (Epic+ gift / guaranteed draw; violet is its rarity colour).
 * - free:    the frost crate, snow on the lid and icicles under the rim (daily / free chest).
 * - vault:   the Aurora Vault, crimson and cyan crystal petals closed around an aurora heart, two floating rings.
 *
 * Assets per tier: `chest_<tier>` (hero still, cropped to the chest), `chest_<tier>_sm` (the icon, drawn for 24 to 60 px)
 * and `chest_<tier>_seq` (the opening, played by ui/unbox.ts). `CHEST_BOX` puts the cropped still back at its place in the
 * square opening frame, so the still and the sequence line up to the pixel.
 */
import { h } from './dom';
import { img } from '../game/assets';

export type ChestTier = 'victory' | 'epic' | 'free' | 'vault';
export const CHEST_NAME: Record<ChestTier, string> = { victory: 'Victory Chest', epic: 'Epic+ Chest', free: 'Free Chest', vault: 'Aurora Vault' };

/** x, y, w, h of the hero still inside the opening frame, as fractions (printed by chests_pack.py). */
export const CHEST_BOX: Record<ChestTier, readonly [number, number, number, number]> = {
  victory: [0.14, 0.32, 0.7, 0.625],
  epic: [0.08, 0.25, 0.77, 0.7],
  free: [0.17, 0.35, 0.66, 0.59],
  vault: [0.14, 0.13, 0.76, 0.76],
};

/** The art key for a chest shown `size` CSS px wide (0 = unknown or large). */
export const chestKey = (tier: ChestTier, size = 0): string => (size > 0 && size <= 60 ? `chest_${tier}_sm` : `chest_${tier}`);

/** A sized chest picture (`size` px wide; 0 = sized by its container / class) for chips, buttons, toasts and scenes. */
export function chestEl(tier: ChestTier = 'victory', size = 48, cls = ''): HTMLElement {
  return h('span', { class: `ca-chest t-${tier}${cls ? ' ' + cls : ''}`, ...(size > 0 ? { style: `--ca:${size}px` } : {}), 'aria-hidden': 'true' },
    h('img', { src: img(chestKey(tier, size)), alt: '', draggable: 'false', decoding: 'async' }));
}

/** The tier to draw for a chest entry (vault > Epic+ gift > guaranteed draw > free/daily > normal). */
export function chestTierOf(c: { kind?: string; epicPlus?: boolean; source?: string } | null | undefined, guaranteed = false): ChestTier {
  if (!c) return 'victory';
  if (c.kind === 'vault') return 'vault';
  if (c.epicPlus || guaranteed) return 'epic';
  if (c.source === 'free' || c.source === 'daily') return 'free';
  return 'victory';
}
