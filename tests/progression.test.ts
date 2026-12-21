import { describe, expect, it } from 'vitest';
import {
  allocateTx, chapterStars, completeMission, endPractice, equip, equipAndPlay, failMission, KINGSGUARD_SKIN, markSeen,
  masteryInfo, pursuitInfo, setPursuit, startPractice, suggestedPursuit, weaponAttack, type MissionStats,
  abandonEncounter, homeMission, missionRewardPreview,
} from '../src/core/progression';
import { acknowledgeReveal, computeOdds, makeChest, openChest } from '../src/core/chest';
import { abandonProgressEvents, recordProgressEvents } from '../src/core/contracts';
import { createNewSave } from '../src/core/save';
import { MISSIONS, PRACTICE_ENCOUNTER } from '../src/core/content/campaign';
import { HEROES, WEAPONS } from '../src/core/content/items';
import type { SaveState } from '../src/core/types';

const BASIC: MissionStats = { perfectStrikes: 0, perfectGuards: 0, maxLinesOneTray: 1, maxLinesOnePlacement: 1, damageTaken: 50, turns: 20 };
const ACE: MissionStats = { perfectStrikes: 9, perfectGuards: 9, maxLinesOneTray: 4, maxLinesOnePlacement: 3, damageTaken: 0, turns: 8 };

function win(save: SaveState, id: string, stats = BASIC, hpFraction = 0.3, weapon?: string) {
  const t = allocateTx(save);
  return completeMission(t.save, id, { txId: t.txId, hpFraction, stats, weapon });
}

function clearThrough(save: SaveState, lastId: string, stats = BASIC): SaveState {
  for (const m of MISSIONS) {
    save = win(save, m.id, stats).save;
    if (m.id === lastId) break;
  }
  return save;
}

describe('completeMission', () => {
  it('first clear of 1-1 grants the tutorial chest (Wolffangs), replay grants a normal chest', () => {
    const s0 = createNewSave(1000, 1);
    const { save, summary } = win(s0, 'c1m1');
    expect(summary.firstClear).toBe(true);
    expect(summary.tutorialChest).toBe(true);
    expect(save.chests).toHaveLength(1);
    expect(save.chests[0]).toMatchObject({ tutorial: 'twin_fangs', pool: ['twin_fangs'] });
    const opened = openChest(save, save.chests[0].id, 1);
    expect(opened.outcome).toMatchObject({ itemId: 'twin_fangs', tutorial: true });
    expect(opened.save.pity).toBe(0);
    const replay = win(acknowledgeReveal(opened.save), 'c1m1');
    expect(replay.summary.firstClear).toBe(false);
    expect(replay.summary.tutorialChest).toBe(false);
    expect(replay.save.chests[0].tutorial).toBeUndefined();
    expect(replay.save.chests[0].pool).toContain('dawnspike');
  });

  it('is idempotent per txId', () => {
    const s0 = createNewSave(1000, 1);
    const t = allocateTx(s0);
    const r1 = completeMission(t.save, 'c1m1', { txId: t.txId, hpFraction: 1, stats: BASIC });
    const r2 = completeMission(r1.save, 'c1m1', { txId: t.txId, hpFraction: 1, stats: ACE });
    expect(r2.summary.alreadyClaimed).toBe(true);
    expect(r2.save).toBe(r1.save);
    expect(r2.save.chests).toHaveLength(1);
  });

  it('rejects locked or unknown missions without claiming the tx', () => {
    const s0 = createNewSave(0, 1);
    const r = win(s0, 'c1m3');
    expect(r.summary).toMatchObject({ ok: false, error: 'locked' });
    expect(r.save.claimedTx).toHaveLength(0);
    expect(win(s0, 'zzz').summary.error).toBe('unknown_mission');
  });

  it('chapter-1 ladder: Cindermaul, Blackguard, Deathknell + Bast + trophy', () => {
    let s = clearThrough(createNewSave(0, 1), 'c1m2');
    let r = win(s, 'c1m3');
    expect(r.save.ownedWeapons).toContain('cindermaul');
    expect(r.save.chests.length).toBe(3);
    r = win(r.save, 'c1m4');
    expect(r.save.ownedSkins).toContain('garrick_blackguard');
    s = clearThrough(r.save, 'c1m7');
    expect(s.chests[s.chests.length - 1].pool).not.toContain('bellbreaker');
    r = win(s, 'c1m8');
    expect(r.save.ownedWeapons).toContain('bellbreaker');
    expect(r.save.unlockedHeroes).toContain('bast');
    expect(r.save.ownedSkins).toContain('bast_mossback');
    expect(r.save.trophies).toEqual(['trophy_c1']);
    expect(r.summary.heroesUnlocked).toEqual(['bast']);
    expect(r.save.chests[r.save.chests.length - 1].pool).toContain('bellbreaker');
    expect(r.save.selectedMission).toBe('c2m1');
    expect(r.save.newItems).toEqual(expect.arrayContaining(['cindermaul', 'garrick_blackguard', 'bellbreaker', 'bast']));
    expect(r.save.pity).toBe(0); // fixed unlocks never touch pity
  });

  it('fixed reward already owned converts as a duplicate', () => {
    let s = clearThrough(createNewSave(0, 1), 'c1m2');
    s = { ...s, ownedWeapons: [...s.ownedWeapons, 'cindermaul'] };
    const r = win(s, 'c1m3');
    expect(r.summary.fixedRewards[0]).toMatchObject({ id: 'cindermaul', duplicate: true, masteryGain: 2, tokenGain: 2 });
    expect(r.save.mastery.cindermaul).toBe(2);
  });

  it('stars accumulate per condition across runs', () => {
    let s = createNewSave(0, 1); // c1m1 skill: clear 2 lines with one piece; HP >= 50%
    let r = win(s, 'c1m1', BASIC, 0.9);
    expect(r.summary.stars).toEqual([true, true, false]);
    expect(r.save.progress.c1m1.stars).toBe(2);
    r = win(r.save, 'c1m1', { ...BASIC, maxLinesOnePlacement: 2 }, 0.1);
    expect(r.summary.stars).toEqual([true, false, true]);
    expect(r.save.progress.c1m1.stars).toBe(3);
    expect(r.summary.newStars).toBe(1);
    s = r.save;
    expect(chapterStars(s, 1)).toBe(3);
  });

  it('family objective uses the weapon actually used', () => {
    const s = clearThrough(createNewSave(0, 1), 'c1m6');
    expect(win(s, 'c1m7', BASIC, 1, 'gatekeeper').summary.stars[2]).toBe(false);
    expect(win(s, 'c1m7', BASIC, 1, 'twin_fangs').summary.stars[2]).toBe(true);
  });

  it('all 24 chapter-2 stars award Paladin', () => {
    let s = clearThrough(createNewSave(0, 1), 'c1m8');
    const fams: Record<string, string> = { c2m7: 'cindermaul' };
    for (let i = 1; i <= 8; i++) {
      const id = `c2m${i}`;
      expect(s.ownedSkins).not.toContain(KINGSGUARD_SKIN);
      s = win(s, id, ACE, 1, fams[id] ?? 'gatekeeper').save;
    }
    expect(chapterStars(s, 2)).toBe(24);
    expect(s.ownedSkins).toContain(KINGSGUARD_SKIN);
  });

  it('a full campaign run unlocks every hero and signature weapon, 88 chests + 11 vaults', () => {
    const s = clearThrough(createNewSave(0, 1), 'c11m8');
    expect(Object.values(s.progress).filter((p) => p.cleared)).toHaveLength(88);
    expect(s.unlockedHeroes.sort()).toEqual(HEROES.map((h) => h.id).sort());
    for (const w of WEAPONS.filter((x) => x.signatureBoss)) expect(s.ownedWeapons).toContain(w.id);
    expect(s.trophies).toHaveLength(11);
    // 88 Victory Chests + one Aurora Vault per boss first clear (11 bosses)
    expect(s.chests.filter((c) => c.kind !== 'vault')).toHaveLength(88);
    expect(s.chests.filter((c) => c.kind === 'vault')).toHaveLength(11);
    expect(s.selectedMission).toBe('c11m8');
  });

  it('failMission grants nothing and is idempotent', () => {
    const s0 = createNewSave(0, 1);
    const t = allocateTx(s0);
    const f = failMission(t.save, 'c1m1', t.txId);
    expect(f.chests).toHaveLength(0);
    expect(f.progress).toEqual({});
    expect(failMission(f, 'c1m1', t.txId)).toBe(f);
    expect(completeMission(f, 'c1m1', { txId: t.txId, hpFraction: 1, stats: BASIC }).summary.alreadyClaimed).toBe(true);
  });
});

describe('equipment', () => {
  it('validates ownership and remembers per-hero loadouts', () => {
    let s = clearThrough(createNewSave(0, 1), 'c1m8');
    expect(equip(s, { weapon: 'dawnspike' })).toMatchObject({ ok: false, error: 'weapon_not_owned' });
    expect(equip(s, { hero: 'kite' })).toMatchObject({ ok: false, error: 'hero_locked' });
    expect(equip(s, { skin: 'bast_mossback' })).toMatchObject({ ok: false, error: 'skin_wrong_hero' });
    expect(equip(s, { skin: 'garrick_duskguard' }).error).toBe('skin_not_owned');
    s = equip(s, { weapon: 'bellbreaker', skin: 'garrick_blackguard' }).save;
    s = equip(s, { hero: 'bast' }).save;
    expect(s.loadout).toEqual({ hero: 'bast', weapon: 'bellbreaker', skin: 'bast_mossback' });
    s = equip(s, { weapon: 'cindermaul' }).save;
    s = equip(s, { hero: 'garrick' }).save;
    expect(s.loadout).toEqual({ hero: 'garrick', weapon: 'bellbreaker', skin: 'garrick_blackguard' });
    s = equip(s, { hero: 'bast' }).save;
    expect(s.loadout.weapon).toBe('cindermaul');
  });

  it('Equip & Play equips and selects the next preview without starting combat', () => {
    let s = clearThrough(createNewSave(0, 1), 'c1m1');
    s = acknowledgeReveal(openChest(s, s.chests[0].id, 1).save);
    const r = equipAndPlay(s, 'twin_fangs');
    expect(r.ok).toBe(true);
    expect(r.save.loadout.weapon).toBe('twin_fangs');
    expect(r.missionId).toBe('c1m2');
    expect(r.save.selectedMission).toBe('c1m2');
    expect(r.save.activeEncounter).toBeNull();
    expect(r.save.newItems).not.toContain('twin_fangs');
  });

  it('weaponAttack includes the mastery multiplier', () => {
    const s = { ...createNewSave(0, 1), mastery: { gatekeeper: 15 } };
    expect(weaponAttack(s, 'gatekeeper')).toBeCloseTo(10.6);
    expect(weaponAttack(createNewSave(0, 1), 'gatekeeper')).toBe(10);
    expect(masteryInfo(s, 'gatekeeper')).toMatchObject({ level: 2, nextThreshold: 30, mastered: false });
  });

  it('markSeen clears new-item markers', () => {
    const s = { ...createNewSave(0, 1), newItems: ['a', 'b'] };
    expect(markSeen(s, 'a').newItems).toEqual(['b']);
  });
});

describe('practice and pursuit', () => {
  it('practice does not mutate progression and restores the loadout', () => {
    const s = clearThrough(createNewSave(0, 1), 'c1m3');
    const frozen = JSON.stringify(s);
    const session = startPractice(s, 'dawnspike');
    expect(JSON.stringify(s)).toBe(frozen);
    expect(session.loadout.weapon).toBe('dawnspike');
    expect(session.encounter).toBe(PRACTICE_ENCOUNTER);
    // UI may stash a practice loadout/encounter while playing; endPractice restores.
    const during = { ...s, loadout: session.loadout, selectedMission: 'c1m1' };
    const after = endPractice(during, session);
    expect(after.loadout).toEqual(s.loadout);
    expect(after.selectedMission).toBe(s.selectedMission);
    expect(after.ownedWeapons).not.toContain('dawnspike');
  });

  it('pursuit defaults to an item the player can actually buy or win from a chest, and can be set', () => {
    const s = createNewSave(0, 1);
    const id = suggestedPursuit(s);
    // never the boss signature weapon (granted free on the first clear) or the tutorial chest's weapon
    expect(['bellbreaker', 'twin_fangs']).not.toContain(id);
    const info = pursuitInfo(s);
    expect(info.itemId).toBe(id);
    expect(info.blocked).toBeUndefined();
    expect(info.unlockText).toBeUndefined();
    expect(info.tokenPrice !== null || (info.chestChance ?? 0) > 0).toBe(true);
    // a chosen signature weapon is shown as blocked: no token bar, no "affordable", an unlock line
    const bell = pursuitInfo({ ...setPursuit(s, 'bellbreaker'), tokens: 999 });
    expect(bell).toMatchObject({ itemId: 'bellbreaker', purchasable: false, blocked: 'not_in_pool', tokenProgress: 0, unlockText: 'Unlocks after Bell Tyrant (1-8)', source: 'Defeat Bell Tyrant (1-8)' });
    const p = setPursuit(s, 'dawnspike');
    expect(pursuitInfo(p)).toMatchObject({ itemId: 'dawnspike', tokenPrice: 120, source: 'Victory Chests or 120 tokens' });
    expect(pursuitInfo(setPursuit(s, 'cindermaul')).source).toContain('1-3 Ash Steps');
    expect(setPursuit(s, 'bogus')).toBe(s);
  });
});

describe('suggested pursuit across the campaign (F-11)', () => {
  it('is never a blocked item: buyable (perhaps later) or chest-droppable, and not a free upcoming reward', () => {
    let s = createNewSave(0, 3);
    for (const m of MISSIONS) {
      const t = allocateTx(s);
      s = completeMission(t.save, m.id, { txId: t.txId, hpFraction: 1, stats: BASIC }).save;
      const p = pursuitInfo({ ...s, tokens: 500 });
      if (p.owned) continue; // everything discovered is owned
      expect(p.blocked, `${m.id}: ${p.itemId}`).toBeUndefined();
      expect(p.purchasable || (p.chestChance ?? 0) > 0, `${m.id}: ${p.itemId}`).toBe(true);
    }
  });
});

describe('abandoning an encounter in progress (F-09, F-25)', () => {
  const start = (): SaveState => {
    const t = allocateTx(createNewSave(0, 5));
    const s = completeMission(t.save, 'c1m1', { txId: t.txId, hpFraction: 1, stats: BASIC }).save;
    const t2 = allocateTx(s);
    const combat = { ...({} as SaveState['activeEncounter'] & object).combat, weapon: 'gatekeeper', hero: 'garrick' } as NonNullable<SaveState['activeEncounter']>['combat'];
    return {
      ...t2.save,
      activeEncounter: {
        missionId: 'c1m3', encounterIndex: 0, combat, hpCarry: 100, txId: t2.txId,
        progressTally: { enc: 0, attempt: 0, strikes: ['perfect', 'good'], guards: ['good'], armorBreaks: 2, multiClears: [], abilities: 1 },
      },
    };
  };

  it('records the cumulative tally, fails the transaction and clears the encounter', () => {
    const s = start();
    const tx = s.activeEncounter!.txId;
    const out = abandonEncounter(s);
    expect(out.activeEncounter).toBeNull();
    expect(out.claimedTx).toContain(tx);
    expect(out.contracts.progress['c1.armor_break']).toBe(2);
    // single-fight tasks never complete from an abandoned fight, and no run counters are left behind
    expect(out.contracts.progress['c1.good_guards3'] ?? 0).toBe(0);
    expect(Object.keys(out.contracts.runs).filter((k) => k.startsWith(tx))).toEqual([]);
    expect(out.chests.length).toBe(s.chests.length);
    expect(abandonEncounter(out)).toBe(out);
  });

  it('does not double count events the combat screen already emitted', () => {
    const s = start();
    const once = recordProgressEvents(s, abandonProgressEvents(s.activeEncounter).filter((e) => e.kind !== 'encounter_lost'));
    expect(once.contracts.progress['c1.armor_break']).toBe(2);
    expect(abandonEncounter(once).contracts.progress['c1.armor_break']).toBe(2);
  });

  it('Home features the encounter in progress, not the selection', () => {
    const s = { ...start(), selectedMission: 'c1m1' };
    expect(homeMission(s)).toBe('c1m3');
    expect(homeMission(abandonEncounter(s))).toBe('c1m1');
  });
});

describe('mission reward preview (F-12)', () => {
  it('names a chest item only with its real chance; guaranteed items only when guaranteed', () => {
    const s0 = createNewSave(0, 1);
    expect(missionRewardPreview(s0, 'c1m1')).toMatchObject({ kind: 'tutorial', itemId: 'twin_fangs', chance: null });
    const t = allocateTx(s0);
    const s = completeMission(t.save, 'c1m1', { txId: t.txId, hpFraction: 1, stats: BASIC }).save;
    const p = missionRewardPreview(s, 'c1m2');
    expect(p.kind).toBe('chest');
    const odds = computeOdds(s, makeChest(s, 'x', 1, 'x'));
    expect(p.chance).toBeCloseTo(odds.items.find((i) => i.id === p.itemId)!.chance, 10);
    expect(p.chance!).toBeLessThan(0.1);
    expect(p.rarity).toEqual(odds.rarity);
  });
});
