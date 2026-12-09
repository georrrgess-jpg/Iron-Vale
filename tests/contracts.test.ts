import { describe, expect, it } from 'vitest';
import { createNewSave } from '../src/core/save';
import { allocateTx, completeMission, failMission } from '../src/core/progression';
import {
  CONTRACTS, claimContract, contractView, contractsForChapter, encounterProgressEvents, nextContract, recordProgressEvents,
  type ProgressEvent,
} from '../src/core/contracts';
import { EMPTY_RUN_STATS } from '../src/core/trials';
import { MISSIONS } from '../src/core/content/campaign';
import type { RunStats, SaveState } from '../src/core/types';

const STATS = { perfectStrikes: 0, perfectGuards: 0, maxLinesOneTray: 1, maxLinesOnePlacement: 1, damageTaken: 0, turns: 5 };
function clearThrough(s: SaveState, lastId: string): SaveState {
  for (const m of MISSIONS) {
    const t = allocateTx(s);
    s = completeMission(t.save, m.id, { txId: t.txId, hpFraction: 1, stats: STATS }).save;
    if (m.id === lastId) break;
  }
  return s;
}
const ev = (id: string, kind: ProgressEvent['kind'], extra: Partial<ProgressEvent> = {}): ProgressEvent =>
  ({ id, kind, missionId: 'c1m2', chapter: 1, weapon: 'twin_fangs', hero: 'garrick', ...extra });
const run = (o: Partial<RunStats>): RunStats => ({ ...EMPTY_RUN_STATS, ...o });

describe('chapter contracts', () => {
  it('has three stable tasks per chapter, each with a reward and a mode stated in its text', () => {
    for (let c = 1; c <= 10; c++) expect(CONTRACTS.filter((x) => x.chapter === c)).toHaveLength(3);
    expect(new Set(CONTRACTS.map((c) => c.id)).size).toBe(30);
    expect(CONTRACTS.map((c) => c.id).slice(0, 3)).toEqual(['c1.twin_win', 'c1.good_guards3', 'c1.armor_break']);
    for (const c of CONTRACTS) {
      expect(c.reward).toBeTruthy();
      expect(c.text).toMatch(c.mode === 'single' ? /in one fight\.$/ : /adds up across missions\.$/);
    }
  });

  it('cumulative progress is idempotent by event id and survives defeat', () => {
    let s = createNewSave(0, 1);
    s = recordProgressEvents(s, [ev('tx1:0:a', 'armor_break'), ev('tx1:0:b', 'armor_break'), ev('tx1:0:a', 'armor_break')]);
    expect(contractView(s, 'c1.armor_break')!.progress).toBe(2);
    // re-emission after a reload changes nothing
    const again = recordProgressEvents(s, [ev('tx1:0:a', 'armor_break'), ev('tx1:0:b', 'armor_break')]);
    expect(again).toBe(s);
    // a lost encounter keeps committed cumulative progress
    s = recordProgressEvents(s, [ev('tx1:1:c', 'armor_break'), ev('tx1:1:lost', 'encounter_lost')]);
    s = failMission(s, 'c1m2', 'tx1');
    expect(contractView(s, 'c1.armor_break')!.progress).toBe(3);
  });

  it('single-run tasks need the condition inside one won encounter', () => {
    let s = createNewSave(0, 1);
    // 2 good guards in encounter 0 (won) + 2 in encounter 1 (won): never 3 in one fight
    s = recordProgressEvents(s, [ev('tx1:0:g1', 'guard', { grade: 'good' }), ev('tx1:0:g2', 'guard', { grade: 'perfect' }), ev('tx1:0:w', 'encounter_won')]);
    s = recordProgressEvents(s, [ev('tx1:1:g1', 'guard', { grade: 'good' }), ev('tx1:1:g2', 'guard', { grade: 'good' }), ev('tx1:1:w', 'encounter_won')]);
    expect(contractView(s, 'c1.good_guards3')!.status).toBe('active');
    // 3 in a fight that was lost: not complete
    s = recordProgressEvents(s, encounterProgressEvents({ txId: 'tx2', encounterIndex: 0, missionId: 'c1m2', weapon: 'gatekeeper', hero: 'garrick' }, run({ goodGuards: 3 })));
    expect(contractView(s, 'c1.good_guards3')!.status).toBe('active');
    expect(s.contracts.runs).toEqual({});
    // 3 in a won fight: complete; a miss grade never counts
    s = recordProgressEvents(s, [ev('tx3:0:m', 'guard', { grade: 'miss' })]);
    s = recordProgressEvents(s, encounterProgressEvents({ txId: 'tx3', encounterIndex: 0, missionId: 'c1m2', weapon: 'gatekeeper', hero: 'garrick' }, run({ goodGuards: 3, perfectGuards: 1, won: true })));
    expect(contractView(s, 'c1.good_guards3')!.status).toBe('complete');
  });

  it('practice, trials and unknown missions never advance contracts', () => {
    const s = createNewSave(0, 1);
    expect(recordProgressEvents(s, [ev('p:0:a', 'armor_break', { practice: true })])).toBe(s);
    expect(recordProgressEvents(s, [ev('trial:0:a', 'armor_break', { missionId: 'trial:twin_chain' })])).toBe(s);
  });

  it('family filters use the equipped weapon; later chapters only count once discovered', () => {
    let s = createNewSave(0, 1);
    s = recordProgressEvents(s, [ev('tx1:0:w', 'encounter_won', { weapon: 'gatekeeper' })]);
    expect(contractView(s, 'c1.twin_win')!.progress).toBe(0);
    s = recordProgressEvents(s, [ev('tx1:1:w', 'encounter_won'), ev('tx1:1:p', 'strike', { grade: 'perfect' })]);
    expect(contractView(s, 'c1.twin_win')!.progress).toBe(1);
    expect(contractView(s, 'c2.perfect_strikes')).toMatchObject({ status: 'locked', progress: 0 });
  });

  it('claims are one-time and grant existing rewards (chest, tokens, skin)', () => {
    let s = createNewSave(0, 1);
    const evs = Array.from({ length: 4 }, (_, i) => ev(`tx1:0:${i}`, 'armor_break'));
    s = recordProgressEvents(s, [...evs, ...['a', 'b', 'c'].map((k) => ev(`tx1:${k}:w`, 'encounter_won'))]);
    expect(claimContract(s, 'c1.good_guards3').error).toBe('not_complete');
    const a = claimContract(s, 'c1.armor_break');
    expect(a.ok).toBe(true);
    expect(a.granted).toEqual({ kind: 'skin', id: 'garrick_wayfarer' });
    expect(a.save.ownedSkins).toContain('garrick_wayfarer');
    expect(claimContract(a.save, 'c1.armor_break')).toMatchObject({ ok: false, error: 'already_claimed' });
    const b = claimContract(a.save, 'c1.twin_win');
    expect(b.granted).toMatchObject({ kind: 'chest' });
    expect(b.save.chests).toHaveLength(1);
    expect(b.save.pity).toBe(s.pity);
    // already owning the skin converts to its fallback tokens instead
    const owned = { ...s, ownedSkins: [...s.ownedSkins, 'garrick_wayfarer'] };
    const c = claimContract(owned, 'c1.armor_break');
    expect(c.granted).toEqual({ kind: 'tokens', amount: 30 });
    expect(c.save.tokens).toBe(owned.tokens + 30);
  });

  it('selection is by chapter and stable; the Home strip shows a claimable task first', () => {
    let s = clearThrough(createNewSave(0, 2), 'c1m8');
    expect(contractsForChapter(s, 2).map((v) => v.def.id)).toEqual(['c2.perfect_strikes', 'c2.multi_clear', 'c2.hammer_win']);
    expect(nextContract(s)!.def.chapter).toBe(2);
    s = recordProgressEvents(s, Array.from({ length: 4 }, (_, i) => ev(`tx90:0:${i}`, 'armor_break')));
    expect(nextContract(s)!.def.id).toBe('c1.armor_break');
  });

  it('keeps the seen-id store bounded once missions close', () => {
    let s = createNewSave(0, 3);
    for (let i = 0; i < 12; i++) {
      const t = allocateTx(s);
      s = recordProgressEvents(t.save, encounterProgressEvents({ txId: t.txId, encounterIndex: 0, missionId: 'c1m1', weapon: 'gatekeeper', hero: 'garrick' }, run({ perfectStrikes: 1, won: true })));
      s = completeMission(s, 'c1m1', { txId: t.txId, hpFraction: 1, stats: STATS }).save;
    }
    expect(Object.keys(s.contracts.seen).length).toBeLessThanOrEqual(5);
  });
});
