import { describe, expect, it } from 'vitest';
import {
  ANCHOR_SOLUTION, BELL_SOLUTION, BRIAR_SOLUTION, CHALLENGES, IRONBOUND_SKIN, challengeEncounter, challengeGoalStatus, challengeLockText,
  challengeRecord, challengeUnlocked, completeChallenge, setProfileCrest, turnsText, type ChallengeResult,
} from '../src/core/challenges';
import { createCombat, endTurn, place, resolveDefense, resolveStrike, type CombatContext } from '../src/core/combat';
import { findSequence } from '../src/core/solver';
import { getShape } from '../src/core/pieces';
import { CRESTS, getCrest, getSkin, getWeapon } from '../src/core/content/items';
import { MISSIONS, bossMissionId } from '../src/core/content/campaign';
import { createNewSave } from '../src/core/save';
import { recordProgressEvents } from '../src/core/contracts';
import type { CombatEvent, CombatState, SaveState } from '../src/core/types';

const SOLUTIONS: Record<string, Array<[string, number, number]>> = { chal_bell: BELL_SOLUTION, chal_briar: BRIAR_SOLUTION, chal_anchor: ANCHOR_SOLUTION };

/** Mark every mission up to and including `lastId` cleared (no rewards; unlock state only). */
function clearedThrough(lastId: string): SaveState {
  const s = createNewSave(0, 1);
  const progress: SaveState['progress'] = {};
  for (const m of MISSIONS) { progress[m.id] = { cleared: true, stars: 1 }; if (m.id === lastId) break; }
  return { ...s, progress };
}
const WIN = (over: Partial<ChallengeResult> = {}): ChallengeResult => ({ won: true, stats: { armorBreaks: 1, crossClears: 0, goodGuards: 2 }, turns: 14, hpLeft: 50, ...over });

describe('Boss Challenge definitions', () => {
  it('three challenges reuse the chapter 1-3 bosses with rule cards, loaner loadouts and cosmetic mastery rewards', () => {
    expect(CHALLENGES.map((c) => c.id)).toEqual(['chal_bell', 'chal_briar', 'chal_anchor']);
    expect(CHALLENGES.map((c) => c.bossMissionId)).toEqual(['c1m8', 'c2m8', 'c3m8']);
    for (const c of CHALLENGES) {
      expect(c.ruleCard.length).toBeGreaterThanOrEqual(2);
      expect(c.ruleCard.length).toBeLessThanOrEqual(4);
      expect(getWeapon(c.loadout.weapon), c.id).toBeDefined();
      expect(c.loadout.maxHp).toBe(120);
      expect(c.masteryReward.kind).toBe('crest');
      expect(getCrest(c.masteryReward.id)?.challengeId).toBe(c.id);
      // never a mandatory Perfect streak: the goal counts Good-or-better, breaks or crosses, never Perfects only
      expect(['interrupts', 'crossClears', 'goodGuards']).toContain(c.masteryGoal.stat);
      expect(c.masteryGoal.text).not.toMatch(/\d+ Perfect|in a row|streak/i);
      for (const line of [...c.ruleCard, c.masteryGoal.text, c.lesson]) expect(line, line).not.toMatch(/\+\d+ strike|bonus strike/i);
    }
    const enemies = CHALLENGES.map((c) => challengeEncounter(c.id, createNewSave(0, 1)).encounter.enemy.id);
    expect(enemies).toEqual(['c1_bell_tyrant', 'c2_duchess_of_briars', 'c3_anchorjaw']);
    expect(CRESTS.map((c) => c.id)).toEqual(['crest_bell', 'crest_briar', 'crest_anchor']);
    expect(getSkin(IRONBOUND_SKIN)).toMatchObject({ source: 'challenge', unlockText: 'Clear all three Boss Challenges.' });
    expect(getSkin('garrick_lanternguard')).toMatchObject({ source: 'milestone', unlockText: 'Earn all 24 stars in Chapter 1.' });
  });

  it('unlocks after each campaign boss with the exact lock text', () => {
    const fresh = createNewSave(0, 1);
    expect(CHALLENGES.every((c) => !challengeUnlocked(fresh, c.id))).toBe(true);
    expect(challengeLockText('chal_bell')).toBe('Defeat the Bell Tyrant (1-8) to unlock.');
    expect(challengeLockText('chal_anchor')).toBe('Defeat the Anchorjaw (3-8) to unlock.');
    const s = clearedThrough(bossMissionId(1));
    expect(challengeUnlocked(s, 'chal_bell')).toBe(true);
    expect(challengeUnlocked(s, 'chal_briar')).toBe(false);
  });
});

describe('authored starting boards and trays', () => {
  for (const c of CHALLENGES) {
    it(`${c.id}: starts at full HP, deals the authored trays, and the intended line teaches the lesson`, () => {
      const sess = challengeEncounter(c.id, { ...createNewSave(0, 1), loadout: { hero: 'garrick', weapon: 'gatekeeper', skin: 'garrick_vanguard' } });
      expect(sess.maxHp).toBe(120);
      expect(sess.loadout.weapon).toBe(c.loadout.weapon);
      expect(sess.board.filter((x) => x !== 0)).toHaveLength(sess.encounter.startCells.length);
      const trays = sess.encounter.authoredTrays!;
      // the start board + first tray is legal and solvable with fixed orientations (solver)
      const sol = findSequence(sess.board, [], trays[0].map((id) => getShape(id).cells));
      expect(sol.ok).toBe(true);
      const w = getWeapon(sess.loadout.weapon)!;
      const ctx: CombatContext = { encounter: sess.encounter, weapon: w };
      let s: CombatState = createCombat(sess.encounter, { hero: 'garrick', weapon: w, maxHp: sess.maxHp, seed: 11 });
      expect(s.hp).toBe(120);
      expect(s.tray.map((p) => p!.shapeId)).toEqual(trays[0]);
      const events: CombatEvent[] = [];
      for (const [shape, r, col] of SOLUTIONS[c.id]) {
        const slot = s.tray.findIndex((p) => p?.shapeId === shape);
        const res = place(s, ctx, slot, r * 8 + col);
        expect(res.error, `${shape}@${r},${col}`).toBeUndefined();
        s = res.state; events.push(...res.events);
      }
      const labels = events.filter((e) => e.type === 'perk').map((e) => (e as { label: string }).label);
      if (c.id === 'chal_bell') {
        expect(labels).toContain('Armor break ×2 (+3 break)');
        expect(s.bank.armorBreak).toBe(s.bank.surges?.some((x) => x.element === 'storm') ? 9 : 7); // a Storm surge on the way adds 2 Attack, so 2 more break
      }
      if (c.id === 'chal_briar') expect(labels).toEqual(expect.arrayContaining(['Row and column: +1 Attack', 'Cross clear: +2 Attack']));
      if (c.id === 'chal_anchor') expect(s.bank.clears).toHaveLength(2);
      // play the turn out; the second authored tray is dealt (validated by the solver like any tray)
      s = resolveStrike(s, ctx, 'good').state;
      if (s.phase === 'defenseCue') s = resolveDefense(s, ctx, Array(s.enemy.intent.hits).fill('good')).state;
      else if (s.phase === 'enemyResolve') s = resolveDefense(s, ctx, []).state;
      s = endTurn(s, ctx).state;
      expect(s.phase).toBe('placement');
      expect(s.tray.map((p) => p!.shapeId)).toEqual(trays[1]);
      expect(s.witness).not.toBeNull();
    });
  }

  it('anchor teaches sequential guard timing: its opening attack has two pulses', () => {
    const s = challengeEncounter('chal_anchor', createNewSave(0, 1));
    const st = createCombat(s.encounter, { hero: 'garrick', weapon: getWeapon(s.loadout.weapon)!, maxHp: s.maxHp, seed: 1 });
    expect(st.enemy.intent.hits).toBe(2);
  });
});

describe('completeChallenge', () => {
  const base = () => clearedThrough(bossMissionId(3));

  it('refuses locked challenges and records lost runs without rewards', () => {
    const locked = createNewSave(0, 1);
    expect(completeChallenge(locked, 'chal_bell', WIN()).error).toBe('locked');
    const lost = completeChallenge(base(), 'chal_bell', WIN({ won: false }));
    expect(lost.rewards).toEqual([]);
    expect(challengeRecord(lost.save, 'chal_bell')).toEqual({ cleared: false, mastered: false });
  });

  it('first clear pays once (Iron Peal: chest + 15 tokens); replays only update personal bests and pay nothing', () => {
    const s0 = base();
    const a = completeChallenge(s0, 'chal_bell', WIN());
    expect(a.firstClear).toBe(true);
    expect(a.rewards).toEqual([{ kind: 'chest', chapter: 1 }, { kind: 'tokens', amount: 15 }]);
    expect(a.save.tokens).toBe(s0.tokens + 15);
    expect(a.save.chests.filter((c) => c.source === 'chal_bell_first')).toHaveLength(1);
    expect(a.save.ownedWeapons).toEqual(s0.ownedWeapons);
    expect(a.personalBest).toBe(true);
    expect(challengeRecord(a.save, 'chal_bell')).toEqual({ cleared: true, mastered: false, bestTurns: 14, bestHp: 50 });
    // exact same result again: nothing changes but the attempt count
    const b = completeChallenge(a.save, 'chal_bell', WIN());
    expect(b).toMatchObject({ firstClear: false, mastery: false, rewards: [], personalBest: false });
    expect({ ...b.save, challenges: {} }).toEqual({ ...a.save, challenges: {} });
    // a better replay updates bests only
    const c = completeChallenge(b.save, 'chal_bell', WIN({ turns: 11, hpLeft: 40 }));
    expect(c.personalBest).toBe(true);
    expect(c.rewards).toEqual([]);
    expect(c.save.tokens).toBe(a.save.tokens);
    expect(c.save.ownedWeapons).toEqual(a.save.ownedWeapons);
    expect(challengeRecord(c.save, 'chal_bell')).toMatchObject({ bestTurns: 11, bestHp: 50 });
    // weapon mastery (campaign XP) is never touched by challenges
    expect(c.save.mastery).toEqual(s0.mastery);
  });

  it('Double Tide first clear grants Warden\'s Edge; already owning it fulfils it with no duplicate compensation', () => {
    const fresh = completeChallenge(base(), 'chal_anchor', WIN());
    expect(fresh.rewards).toEqual([{ kind: 'weapon', id: 'wardens_edge' }, { kind: 'tokens', amount: 25 }]);
    expect(fresh.save.ownedWeapons).toContain('wardens_edge');
    const s = { ...base(), ownedWeapons: ['gatekeeper', 'wardens_edge'] };
    const r = completeChallenge(s, 'chal_anchor', WIN());
    expect(r.firstClear).toBe(true);
    expect(r.rewards).toEqual([{ kind: 'tokens', amount: 25 }]);
    expect(r.save.ownedWeapons.filter((w) => w === 'wardens_edge')).toHaveLength(1);
    expect(r.save.mastery.wardens_edge).toBeUndefined();
    expect(r.save.tokens).toBe(s.tokens + 25);
  });

  it('chest and token first-clear rewards stay inside the chapter budget', () => {
    const r = completeChallenge(base(), 'chal_briar', WIN());
    expect(r.rewards).toEqual([{ kind: 'chest', chapter: 2 }, { kind: 'tokens', amount: 20 }]);
    expect(r.save.chests.filter((c) => c.source === 'chal_briar_first')).toHaveLength(1);
    expect(r.save.chests.find((c) => c.source === 'chal_briar_first')!.pool).not.toContain('bastion_lance');
  });

  it('the mastery goal grants its crest once, on any winning run, and is not a Perfect streak', () => {
    const a = completeChallenge(base(), 'chal_anchor', WIN({ stats: { goodGuards: 14 } }));
    expect(a.mastery).toBe(false);
    const b = completeChallenge(a.save, 'chal_anchor', WIN({ stats: { goodGuards: 15, perfectGuards: 0 } }));
    expect(b.mastery).toBe(true);
    expect(b.rewards).toEqual([{ kind: 'crest', id: 'crest_anchor' }]);
    expect(b.save.crests).toEqual(['crest_anchor']);
    const c = completeChallenge(b.save, 'chal_anchor', WIN({ stats: { goodGuards: 20 } }));
    expect(c.mastery).toBe(false);
    expect(c.save.crests).toEqual(['crest_anchor']);
    expect(challengeGoalStatus('chal_anchor', { goodGuards: 3 })).toMatchObject({ label: 'Good guards 3/15', done: false });
    // losing never masters
    expect(completeChallenge(base(), 'chal_briar', WIN({ won: false, stats: { crossClears: 9 } })).mastery).toBe(false);
  });

  it('grants Ironbound exactly once when all three are first-cleared', () => {
    let s = base();
    s = completeChallenge(s, 'chal_bell', WIN()).save;
    s = completeChallenge(s, 'chal_briar', WIN()).save;
    expect(s.ownedSkins).not.toContain(IRONBOUND_SKIN);
    const last = completeChallenge(s, 'chal_anchor', WIN({ stats: { goodGuards: 15 } }));
    // reward order: first-clear rewards, then the Ironbound skin, then the mastery crest
    expect(last.rewards).toEqual([{ kind: 'weapon', id: 'wardens_edge' }, { kind: 'tokens', amount: 25 },
      { kind: 'skin', id: IRONBOUND_SKIN }, { kind: 'crest', id: 'crest_anchor' }]);
    expect(last.save.ownedSkins.filter((k) => k === IRONBOUND_SKIN)).toHaveLength(1);
    const again = completeChallenge(last.save, 'chal_bell', WIN({ turns: 5 }));
    expect(again.rewards).toEqual([]);
  });

  it('challenge progress events never advance contracts', () => {
    const s = base();
    const evs = [{ id: 'chal_bell:0:w', kind: 'encounter_won' as const, missionId: 'chal_bell', chapter: 1, weapon: 'gatekeeper', hero: 'garrick' as const },
      { id: 'chal_bell:0:b', kind: 'armor_break' as const, missionId: 'chal_bell', chapter: 1, weapon: 'gatekeeper', hero: 'garrick' as const }];
    expect(recordProgressEvents(s, evs)).toBe(s);
  });
});

describe('turnsText', () => {
  it('uses singular and plural correctly', () => {
    expect(turnsText(1)).toBe('1 turn');
    expect(turnsText(12)).toBe('12 turns');
  });
});

describe('profile crest', () => {
  it('only an earned crest can be shown; null clears it', () => {
    const s = createNewSave(0, 1);
    expect(setProfileCrest(s, 'crest_bell')).toBe(s);
    const earned = { ...s, crests: ['crest_bell'] };
    const set = setProfileCrest(earned, 'crest_bell');
    expect(set.profileCrest).toBe('crest_bell');
    expect(setProfileCrest(set, 'nope')).toBe(set);
    expect('profileCrest' in setProfileCrest(set, null)).toBe(false);
  });
});
