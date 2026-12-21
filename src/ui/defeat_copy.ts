/**
 * Defeat screen copy (F-05). Pure: built from the rules in core (GUARD_REDUCTION, BRACE_GUARD,
 * SHELL_GUARD, computeIncoming) and the persisted combat state of the killing attack, so the text
 * always matches the real guard grades and numbers.
 */
import type { CombatState, HeroId, SaveState } from '../core/types';
import { damageDefeatTip } from '../core/damage_explain';
import { BRACE_GUARD, SHELL_GUARD, computeIncoming, flatGuard } from '../core/combat';
import { GUARD_REDUCTION } from '../core/timing';
import { getHero } from '../core/content/items';

const pct = (v: number) => `${Math.round(v * 100)}%`;

/**
 * Cause line for an HP defeat by an enemy attack, phrased from the grades the player actually got.
 * `combat` is the encounter state saved at defeat (guardGrades + intent + bank of the killing turn).
 */
export function attackCauseLine(enemy: string, cause: string, combat: CombatState | null | undefined): string {
  const who = cause && cause !== enemy ? `${enemy}'s ${cause}` : enemy;
  if (!combat || combat.phase !== 'defeat' || !combat.guardGrades.length) return `${who} landed the final blow.`;
  const intent = combat.enemy.intent;
  const grades = combat.guardGrades;
  const hits = grades.length;
  const guard = flatGuard(combat);
  const dmg = computeIncoming(intent, guard, grades);
  const perfect = grades.filter((g) => g === 'perfect').length;
  const good = grades.filter((g) => g === 'good').length;
  // B10: phrased from the real numbers. Flat guard comes off the whole attack first; only then do the timed guards
  // act on what is left, so the line names the attack's full size whenever the guard absorbed part of it.
  const absorbed = Math.min(guard, intent.damage);
  const over = hits > 1 ? ` over ${hits} hits` : '';
  if (absorbed >= intent.damage || dmg <= 0) return `${who} landed the final blow.`;
  let through = '';
  if (perfect + good > 0) {
    if (hits === 1) through = perfect ? 'a Perfect guard' : 'a Good guard';
    else {
      const parts = [perfect ? `${perfect} Perfect` : '', good ? `${good} Good` : ''].filter(Boolean).join(', ');
      through = `${perfect + good} of ${hits} guards (${parts})`;
    }
  }
  if (absorbed > 0) {
    return through
      ? `${who} struck for ${intent.damage}${over}. Your guard of ${guard} absorbed ${absorbed}, then ${through} cut the rest to ${dmg}.`
      : `${who} struck for ${intent.damage}${over}. Your guard of ${guard} absorbed ${absorbed}, and the unguarded rest hit you for ${dmg}.`;
  }
  if (!through) return `${who} hit you for ${dmg}${over}. ${hits > 1 ? 'None of the hits were guarded' : 'The hit was not guarded'}.`;
  return `${who} hit you for ${dmg}${over}, through ${through}.`;
}

/** Guard tip with the real reductions and the hero's guard ability, if it has one. */
export function guardTip(hero: HeroId): string {
  const a = getHero(hero)?.ability;
  const extra = a?.id === 'brace' ? ` ${a.name} adds ${BRACE_GUARD} guard.`
    : a?.id === 'shell' ? ` ${a.name} adds ${SHELL_GUARD} guard.`
      : '';
  return `Tip: tap Guard while the cursor is in the lit band: Good blocks ${pct(GUARD_REDUCTION.good)}, Perfect ${pct(GUARD_REDUCTION.perfect)}.${extra} Watch the enemy intent.`;
}

/**
 * A damage tip drawn from what really happened in the fight that was lost (armor never broken, only Good strikes,
 * no multi-line clears). Null when nothing stands out: the caller then shows `guardTip`.
 */
export function defeatDamageTip(ae: SaveState['activeEncounter'] | null | undefined, missionId: string): string | null {
  if (!ae || ae.missionId !== missionId) return null;
  const t = ae.progressTally;
  if (!t || t.enc !== ae.encounterIndex) return null;
  return damageDefeatTip({ strikes: t.strikes, guards: t.guards, multiClears: t.multiClears.length, armorBreaks: t.armorBreaks ?? 0, combat: ae.combat });
}
