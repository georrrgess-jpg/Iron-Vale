import { describe, expect, it } from 'vitest';
import { attackCauseLine, guardTip } from '../src/ui/defeat_copy';
import { BRACE_GUARD } from '../src/core/combat';
import { GUARD_REDUCTION } from '../src/core/timing';
import type { CombatState, TimingGrade } from '../src/core/types';

/** Minimal defeat state: only the fields the copy reads. */
function dead(damage: number, hits: number, grades: TimingGrade[], guard = 0): CombatState {
  return {
    phase: 'defeat', guardGrades: grades,
    enemy: { intent: { name: 'Bell Slam', damage, hits } },
    bank: { guard, abilityGuard: 0 },
  } as unknown as CombatState;
}

describe('defeat copy (F-05)', () => {
  it('the tip states the real guard reductions and Brace value', () => {
    expect(GUARD_REDUCTION).toMatchObject({ good: 0.25, perfect: 0.5 });
    expect(guardTip('garrick')).toBe(`Tip: tap Guard while the cursor is in the green: Good blocks 25%, Perfect 50%. Brace adds ${BRACE_GUARD} guard. Watch the enemy intent.`);
    expect(guardTip('garrick')).not.toMatch(/shield zone|nearly everything/i);
  });

  it('does not claim a guard was broken when none was attempted', () => {
    const line = attackCauseLine('Bell Tyrant', 'Bell Slam', dead(20, 1, ['miss']));
    expect(line).toBe("Bell Tyrant's Bell Slam hit you for 20. The hit was not guarded.");
    expect(line).not.toMatch(/broke through/);
  });

  it('names the grades that were landed, with the real damage', () => {
    expect(attackCauseLine('Bell Tyrant', 'Bell Slam', dead(20, 1, ['perfect']))).toBe("Bell Tyrant's Bell Slam hit you for 10, through a Perfect guard.");
    expect(attackCauseLine('Mirror Knight', 'Echo Slash', dead(24, 2, ['good', 'miss'], 4)))
      .toBe("Mirror Knight's Echo Slash hit you for 18 over 2 hits, through 1 of 2 guards (1 Good). Your guard of 4 absorbed 4 first.");
  });

  it('falls back safely without a saved defeat state', () => {
    expect(attackCauseLine('Cultist', 'Cultist', null)).toBe('Cultist landed the final blow.');
  });
});
