/**
 * IRONVALE — hero ultimates: seven, one per hero.
 *
 * A meter (0..ULT_MAX) fills with every line cleared and every Perfect, and is kept between the fights of a mission.
 * When full, the player may fire it during placement (before the strike). It never costs the turn.
 * This file holds the definitions, the numbers and the pure helpers; combat.ts `useUltimate` applies the effect.
 * Damage is counted in Attack ("worth N Attack"), so weapon, mastery and family stay in one scale (elementPower).
 */
import type { CombatMods } from './mods';
import type { HeroId } from './types';

export const ULT_MAX = 100;
/** Meter gained per line cleared, per Perfect strike and per Perfect guard response. Tuned to about one ultimate per mission. */
export const ULT_PER_LINE = 8;
export const ULT_PER_PERFECT = 8;
/** Cinematic length for the presentation (ms), and the shortened one for reduced motion. */
export const ULT_MS = 1900;

export type UltimateId = 'verdict' | 'mountain' | 'gale' | 'moonfall' | 'tusk' | 'pounce' | 'howl';
export interface UltimateDef {
  id: UltimateId;
  hero: HeroId;
  name: string;
  /** one plain sentence with the real numbers */
  text: string;
  /** what it is good for, for the hero sheet */
  tip: string;
}

/** Garrick: a judgement blow that ignores armor and shields, worth this many Attack; it also strips the armor. */
export const VERDICT_UNITS = 5;
/** Bast: the foe's next attack is blocked whole and this share of it is thrown back. */
export const MOUNTAIN_REFLECT = 2;
/** Kite: cuts now, then this many strikes land Perfect by themselves. */
export const GALE_UNITS = 3;
export const GALE_STRIKES = 2;
/** Vela: this many of the fullest rows are cleared. */
export const MOONFALL_ROWS = 3;
/** Brann: the charge; the foe also loses its move. */
export const TUSK_UNITS = 3;
/** Nyx: the next strike is multiplied by this. */
export const POUNCE_MULT = 2.25;
/** Sable: every element surges with this turn's strike (the meters are not spent). */

export const ULTIMATES: Readonly<Record<HeroId, UltimateDef>> = {
  garrick: { id: 'verdict', hero: 'garrick', name: 'Iron Verdict', text: `A crushing blow for ${VERDICT_UNITS}x weapon power. Ignores armor, then breaks it.`, tip: 'Best when the foe has fresh armor.' },
  bast: { id: 'mountain', hero: 'bast', name: 'Mountain Shell', text: `Blocks the foe's next attack and throws it back x${MOUNTAIN_REFLECT}.`, tip: 'Save it for the heaviest swing.' },
  kite: { id: 'gale', hero: 'kite', name: 'Gale Dance', text: `Cuts for ${GALE_UNITS}x weapon power. Your next ${GALE_STRIKES} strikes are Perfect.`, tip: 'Follow it with big clears.' },
  vela: { id: 'moonfall', hero: 'vela', name: 'Moonfall', text: `Clears your ${MOONFALL_ROWS} fullest rows for Attack, Guard and charge.`, tip: 'Best on a crowded board.' },
  brann: { id: 'tusk', hero: 'brann', name: 'Tusk Charge', text: `Rams for ${TUSK_UNITS}x weapon power. The foe loses its move this turn.`, tip: 'Cancel a heavy swing with it.' },
  nyx: { id: 'pounce', hero: 'nyx', name: 'Night Pounce', text: `Your next strike hits x${POUNCE_MULT}.`, tip: 'Use it, then bank a big clear.' },
  sable: { id: 'howl', hero: 'sable', name: 'Winter Howl', text: 'All four elements surge with this turn\'s strike.', tip: 'It always sets off a reaction.' },
};

/** Meter after a gain (capped). `gain` is in meter points before multipliers. */
export function addUlt(cur: number | undefined, gain: number, mods?: CombatMods): number {
  const g = mods?.ultGain;
  const m = typeof g === 'number' && Number.isFinite(g) && g > 0 ? g : 1;
  return Math.max(0, Math.min(ULT_MAX, Math.round(((cur ?? 0) + gain * m) * 10) / 10));
}

/** Meter at the start of a fight: what the mission carried over, or the runes' head start when that is higher. */
export function startUlt(carried: number | undefined, mods?: CombatMods): number {
  const s = mods?.ultStart;
  const head = typeof s === 'number' && Number.isFinite(s) && s > 0 ? Math.min(1, s) * ULT_MAX : 0;
  return Math.max(0, Math.min(ULT_MAX, Math.max(carried ?? 0, head)));
}

export const ultReady = (charge: number | undefined): boolean => (charge ?? 0) >= ULT_MAX;
/** Effect multiplier from runes. */
export const ultPowerOf = (mods?: CombatMods): number => {
  const p = mods?.ultPower;
  return typeof p === 'number' && Number.isFinite(p) && p > 0 ? p : 1;
};
