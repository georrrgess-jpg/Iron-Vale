import { describe, expect, it } from 'vitest';
import { createNewSave } from '../src/core/save';
import {
  EMPTY_RUN_STATS, TRIALS, completeTrial, earnedBadges, getTrial, tallyRunStats, trialEncounter, trialGoalMet, trialGoalStatus, trialUnlocked,
} from '../src/core/trials';
import { createCombat } from '../src/core/combat';
import { getWeapon } from '../src/core/content/items';
import type { CombatEvent, RunStats } from '../src/core/types';

const run = (o: Partial<RunStats>): RunStats => ({ ...EMPTY_RUN_STATS, ...o });

describe('weapon mastery trials', () => {
  it('every trial has a goal, reward, badge and a playable encounter', () => {
    const s = { ...createNewSave(0, 1), ownedWeapons: TRIALS.map((t) => t.weaponId) };
    for (const t of TRIALS) {
      const info = getTrial(t.id)!;
      expect(info.goal.length).toBeGreaterThan(10);
      expect(info.reward.mastery + info.reward.tokens).toBeGreaterThan(0);
      const sess = trialEncounter(t.id, s)!;
      expect(sess.loadout.weapon).toBe(t.weaponId);
      const c = createCombat(sess.encounter, { hero: sess.loadout.hero, weapon: getWeapon(t.weaponId)!, maxHp: sess.maxHp, seed: 7 });
      expect(c.phase).toBe('placement');
    }
    expect(getTrial('nope')).toBeUndefined();
    expect(trialEncounter('nope', s)).toBeNull();
  });

  it('unlocks with the weapon; completion is one-time and idempotent', () => {
    let s = createNewSave(0, 1);
    expect(trialUnlocked(s, 'greatsword_double')).toBe(true);
    expect(trialUnlocked(s, 'twin_chain')).toBe(false);
    expect(completeTrial(s, 'greatsword_double', run({ won: true, maxLinesOnePlacement: 1 })).error).toBe('goal_not_met');
    const r = completeTrial(s, 'greatsword_double', run({ won: true, maxLinesOnePlacement: 2 }));
    expect(r.ok).toBe(true);
    expect(r.save.mastery.gatekeeper).toBe(5);
    expect(r.save.tokens).toBe(10);
    expect(earnedBadges(r.save).map((b) => b.badge)).toEqual(['Breaker']);
    s = r.save;
    const again = completeTrial(s, 'greatsword_double', run({ won: true, maxLinesOnePlacement: 3 }));
    expect(again).toMatchObject({ ok: false, error: 'already_completed' });
    expect(again.save).toBe(s);
    expect(completeTrial(s, 'twin_chain', run({ won: true, turns: 3 })).error).toBe('weapon_not_owned');
  });

  it('goal checks follow the documented run stats', () => {
    expect(trialGoalMet('twin_chain', run({ won: true, turns: 7 }))).toBe(true);
    expect(trialGoalMet('twin_chain', run({ won: true, turns: 8 }))).toBe(false);
    expect(trialGoalMet('twin_chain', run({ won: false, turns: 3 }))).toBe(false);
    expect(trialGoalMet('bell_toll', run({ won: true, armorBreaks: 2 }))).toBe(true);
    expect(trialGoalMet('bow_open', run({ won: true, goodGuards: 3 }))).toBe(true);
    expect(trialGoalMet('dawn_perfect', run({ won: true, perfectStrikes: 1 }))).toBe(false);
  });

  it('tallies combat events into run stats', () => {
    const evs: CombatEvent[] = [
      { type: 'cleared', rows: [1, 2], cols: [], cells: [], units: 3, guard: 6 },
      { type: 'strike', grade: 'perfect', damage: 30, armorBreak: 3, armorBroken: true, interrupted: false },
      { type: 'enemyAttack', grades: ['good', 'perfect'], damage: 4, blocked: 8 },
      { type: 'ability', hero: 'garrick', label: 'Brace' },
      { type: 'enemyDefeated' },
    ];
    expect(tallyRunStats(EMPTY_RUN_STATS, evs, { turn: 4 })).toEqual({
      perfectStrikes: 1, goodStrikes: 0, goodGuards: 2, perfectGuards: 1, maxLinesOnePlacement: 2, multiClears: 1,
      turns: 4, armorBreaks: 1, abilityUses: 1, crossClears: 0, interrupts: 0, won: true,
    });
  });
});

describe('trial goal chip (F-14)', () => {
  it('turn budgets show Turn N / max and become impossible past the budget', () => {
    expect(trialGoalStatus('twin_chain', run({}), 5)).toMatchObject({ label: 'Turn 5 / 7', impossible: false });
    expect(trialGoalStatus('twin_chain', run({}), 7)).toMatchObject({ impossible: false });
    const over = trialGoalStatus('twin_chain', run({ won: true, turns: 9 }), 9)!;
    expect(over.impossible).toBe(true);
    expect(over.unmet).toContain('9 turns');
    expect(over.unmet).toContain('7 or fewer');
    expect(trialGoalStatus('hammer_release', run({}), 7)!.impossible).toBe(true);
  });

  it('counter goals show progress and name the shortfall; status agrees with trialGoalMet', () => {
    expect(trialGoalStatus('bell_toll', run({ armorBreaks: 1 }), 3)).toMatchObject({ label: 'Armor breaks 1/2', impossible: false, done: false });
    expect(trialGoalStatus('bell_toll', run({ won: true, armorBreaks: 1 }), 5)!.unmet).toBe('Armor breaks: 1 of 2.');
    expect(trialGoalStatus('dawn_perfect', run({ perfectStrikes: 3 }), 2)!.label).toBe('Perfect strikes 2/2');
    for (const t of TRIALS) {
      for (const rs of [run({ won: true }), run({ won: true, turns: 5, armorBreaks: 2, goodGuards: 3, perfectStrikes: 2, maxLinesOnePlacement: 2 }), run({ won: true, turns: 8, armorBreaks: 3, goodGuards: 4, perfectStrikes: 2, maxLinesOnePlacement: 3 })]) {
        const st = trialGoalStatus(t.id, rs, rs.turns)!;
        expect(st.unmet === null, `${t.id} ${JSON.stringify(rs)}`).toBe(trialGoalMet(t.id, rs));
      }
    }
    expect(trialGoalStatus('nope', run({}), 1)).toBeNull();
  });

  it('hammer trial tip matches the one-charge rule', () => {
    expect(getTrial('hammer_release')!.tip).not.toMatch(/2 charges/);
  });
});
