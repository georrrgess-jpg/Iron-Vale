import { describe, expect, it } from 'vitest';
import { resolveDefense } from '../src/core/combat';
import { tallyRunStats, EMPTY_RUN_STATS } from '../src/core/trials';
import type { CombatEvent } from '../src/core/types';
import { setup, enemy } from './combat_helpers';

/** A covered response: guard absorbs the whole attack, the UI skips the prompt, no timed grade is recorded. */
describe('covered guard (fully guarded, no prompt)', () => {
  const atDefense = (dmg: number, guard: number) => {
    const { state, ctx } = setup({ enemy: enemy({ pattern: [{ name: 'Hex Bolt', damage: dmg, hits: 2 }] }) });
    state.phase = 'defenseCue';
    state.bank.guard = guard;
    return { state, ctx };
  };

  it('deals no damage and records no guard grades', () => {
    const { state, ctx } = atDefense(4, 6);
    const r = resolveDefense(state, ctx, [], { covered: true });
    expect(r.error).toBeFalsy();
    expect(r.state.hp).toBe(state.hp);
    expect(r.state.guardGrades).toEqual([]);
    expect(r.state.stats.perfectGuards).toBe(state.stats.perfectGuards);
    const atk = r.events.find((e) => e.type === 'enemyAttack') as Extract<CombatEvent, { type: 'enemyAttack' }>;
    expect(atk).toMatchObject({ damage: 0, grades: [], covered: true, blocked: 4 });
  });

  it('does not move the timed-guard counters (trials, contracts, challenge goals)', () => {
    const { state, ctx } = atDefense(4, 6);
    const r = resolveDefense(state, ctx, [], { covered: true });
    const stats = tallyRunStats(EMPTY_RUN_STATS, r.events);
    expect(stats.goodGuards).toBe(0);
    expect(stats.perfectGuards).toBe(0);
    // a timed Good response on the same attack still counts
    const timed = resolveDefense(state, ctx, ['good', 'good']);
    expect(tallyRunStats(EMPTY_RUN_STATS, timed.events).goodGuards).toBe(2);
  });

  it('is rejected when guard does not cover the attack', () => {
    const { state, ctx } = atDefense(10, 6);
    expect(resolveDefense(state, ctx, [], { covered: true }).error).toBeDefined();
  });
});
