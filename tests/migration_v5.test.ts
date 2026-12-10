import { describe, expect, it } from 'vitest';
import {
  BACKUP_KEY, SAVE_KEY, SAVE_VERSION, createNewSave, loadSave, migrate, migrateV4toV5, parseSave, premigrationKey, validateSave,
  type StorageAdapter,
} from '../src/core/save';
import { LANTERNGUARD_ENTITLEMENT, allocateTx, completeMission, pursuitTiers } from '../src/core/progression';
import { CHALLENGES, completeChallenge } from '../src/core/challenges';
import { MISSIONS, chapterMissions } from '../src/core/content/campaign';
import type { SaveState } from '../src/core/types';

function memStorage(init: Record<string, string> = {}): StorageAdapter & { data: Map<string, string> } {
  const data = new Map(Object.entries(init));
  return { data, get: (k) => data.get(k) ?? null, set: (k, v) => void data.set(k, v) };
}
const STATS = { perfectStrikes: 0, perfectGuards: 0, maxLinesOneTray: 1, maxLinesOnePlacement: 1, damageTaken: 0, turns: 5 };
function clearThrough(s: SaveState, lastId: string): SaveState {
  for (const m of MISSIONS) {
    const t = allocateTx(s);
    s = completeMission(t.save, m.id, { txId: t.txId, hpFraction: 1, stats: STATS }).save;
    if (m.id === lastId) break;
  }
  return s;
}
const NEW_ITEMS = ['bastion_lance', 'keystone_maul', 'wardens_edge', 'garrick_lanternguard', 'garrick_ironbound'];
/** What the previous (v4) build would have written for this progress: no master-update items or fields. */
function asV4(s: SaveState): Record<string, unknown> {
  const { crests: _c, challenges: _h, profileCrest: _p, ...rest } = s;
  return {
    ...rest,
    version: 4,
    ownedWeapons: s.ownedWeapons.filter((w) => !NEW_ITEMS.includes(w)),
    ownedSkins: s.ownedSkins.filter((k) => !NEW_ITEMS.includes(k)),
    newItems: s.newItems.filter((k) => !NEW_ITEMS.includes(k)),
    entitlements: s.entitlements.filter((e) => !NEW_ITEMS.some((id) => e.includes(id))),
  };
}
const allStars = (s: SaveState, ch: number): SaveState => {
  const progress = { ...s.progress };
  for (const m of chapterMissions(ch)) progress[m.id] = { cleared: true, stars: 3 };
  return { ...s, progress };
};
const count = <T>(xs: T[], x: T) => xs.filter((y) => y === x).length;

describe('save v5', () => {
  it('fresh saves are v5 with empty crests and a record per challenge', () => {
    const s = createNewSave(1, 2);
    expect(SAVE_VERSION).toBe(5);
    expect(validateSave(s)).toEqual([]);
    expect(s.crests).toEqual([]);
    expect(Object.keys(s.challenges)).toEqual(CHALLENGES.map((c) => c.id));
    expect(s.challenges.chal_bell).toEqual({ cleared: false, mastered: false });
    expect(s.profileCrest).toBeUndefined();
  });

  it('fresh v4 save: initialises the new fields, grants nothing, keeps the pre-migration copy', () => {
    const raw = JSON.stringify(asV4(createNewSave(1, 2)));
    const st = memStorage({ [SAVE_KEY]: raw });
    const l = loadSave(st, 0, 0);
    expect(l.status).toBe('migrated');
    expect(l.save.version).toBe(5);
    expect(l.save.crests).toEqual([]);
    expect(Object.keys(l.save.challenges)).toHaveLength(3);
    expect(l.save.ownedWeapons).toEqual(['gatekeeper']);
    expect(l.save.ownedSkins).toEqual(['garrick_vanguard']);
    expect(st.data.get(premigrationKey(4))).toBe(raw);
    expect(st.data.get(BACKUP_KEY)).toBe(raw);
  });

  it('partially progressed: a sidegrade whose milestone was already cleared is granted once', () => {
    const played = clearThrough(createNewSave(1, 2), 'c2m5');
    const v4 = asV4(played);
    expect(v4.ownedWeapons).not.toContain('bastion_lance');
    const s = migrate(v4);
    expect(validateSave(s)).toEqual([]);
    expect(count(s.ownedWeapons, 'bastion_lance')).toBe(1);
    expect(s.ownedWeapons).not.toContain('keystone_maul');
    expect(s.entitlements).toContain('ms.c2m4.weapon.bastion_lance.v1');
    expect(s.tokens).toBe(played.tokens); // no unrelated compensation
    expect(s.newItems).toContain('bastion_lance');
  });

  it('completed chapter: all 24 Chapter 1 stars grant Lanternguard once', () => {
    const v4 = asV4(allStars(clearThrough(createNewSave(1, 2), 'c1m8'), 1));
    const s = migrate(v4);
    expect(count(s.ownedSkins, 'garrick_lanternguard')).toBe(1);
    expect(s.entitlements).toContain(LANTERNGUARD_ENTITLEMENT);
    const partial = migrate(asV4(clearThrough(createNewSave(1, 2), 'c1m8')));
    expect(partial.ownedSkins).not.toContain('garrick_lanternguard');
  });

  it('already owned items are marked fulfilled without duplicate compensation', () => {
    const played = allStars(clearThrough(createNewSave(1, 2), 'c3m5'), 1);
    const v4 = { ...asV4(played), ownedWeapons: [...(asV4(played).ownedWeapons as string[]), 'bastion_lance'], ownedSkins: [...(asV4(played).ownedSkins as string[]), 'garrick_lanternguard'] };
    const s = migrate(v4);
    expect(count(s.ownedWeapons, 'bastion_lance')).toBe(1);
    expect(count(s.ownedSkins, 'garrick_lanternguard')).toBe(1);
    expect(s.mastery.bastion_lance).toBeUndefined();
    expect(count(s.ownedWeapons, 'keystone_maul')).toBe(1); // 3-4 was cleared: granted
    expect(s.tokens).toBe(played.tokens);
    expect(s.entitlements).toEqual(expect.arrayContaining(['ms.c2m4.weapon.bastion_lance.v1', 'ms.c3m4.weapon.keystone_maul.v1', LANTERNGUARD_ENTITLEMENT]));
  });

  it('interrupted migration: re-running gives the identical result, and v5 is a fixed point', () => {
    const raw = JSON.stringify(asV4(allStars(clearThrough(createNewSave(1, 7), 'c2m6'), 1)));
    const first = parseSave(raw)!.save;
    const second = parseSave(raw)!.save;
    expect(second).toEqual(first);
    expect(migrateV4toV5(first as unknown as Parameters<typeof migrateV4toV5>[0])).toEqual(first);
    const st = memStorage({ [SAVE_KEY]: raw });
    expect(loadSave(st, 0, 0).save).toEqual(first);
    // the write landed; the next launch just loads it and keeps the original v4 copy
    const again = loadSave(st, 0, 0);
    expect(again.status).toBe('loaded');
    expect(again.save).toEqual(first);
    expect(st.data.get(premigrationKey(4))).toBe(raw);
    expect(count(again.save.ownedSkins, 'garrick_lanternguard')).toBe(1);
  });

  it('existing challenge records and crests are preserved', () => {
    const v4 = { ...asV4(createNewSave(1, 2)), crests: ['crest_bell'], challenges: { chal_bell: { cleared: true, mastered: true, bestTurns: 9 } } };
    const s = migrate(v4);
    expect(s.crests).toEqual(['crest_bell']);
    expect(s.challenges.chal_bell).toEqual({ cleared: true, mastered: true, bestTurns: 9 });
    expect(s.challenges.chal_anchor).toEqual({ cleared: false, mastered: false });
  });

  it('v3 saves migrate straight through to v5', () => {
    const v3 = { ...asV4(clearThrough(createNewSave(1, 2), 'c2m4')), version: 3, entitlements: undefined, contracts: undefined };
    const s = parseSave(JSON.stringify(v3))!.save;
    expect(s.version).toBe(5);
    expect(count(s.ownedWeapons, 'bastion_lance')).toBe(1);
  });
});

describe('new milestones during play', () => {
  it('clearing 2-4 and 3-4 grants the sidegrades on first clear only', () => {
    const s = clearThrough(createNewSave(1, 2), 'c3m4');
    expect(count(s.ownedWeapons, 'bastion_lance')).toBe(1);
    expect(count(s.ownedWeapons, 'keystone_maul')).toBe(1);
    const t = allocateTx(s);
    const replay = completeMission(t.save, 'c2m4', { txId: t.txId, hpFraction: 1, stats: STATS });
    expect(replay.summary.fixedRewards).toEqual([]);
    expect(replay.save.mastery.bastion_lance).toBeUndefined();
  });

  it('the 24th Chapter 1 star reports Lanternguard as a fixed reward', () => {
    let s = allStars(clearThrough(createNewSave(1, 2), 'c1m8'), 1);
    s = { ...s, progress: { ...s.progress, c1m8: { cleared: true, stars: 2 } } };
    const t = allocateTx(s);
    const stats = { ...STATS, perfectStrikes: 5 };
    const r = completeMission({ ...t.save, flags: { ...t.save.flags, 'star:c1m8:0': true, 'star:c1m8:1': true } }, 'c1m8', { txId: t.txId, hpFraction: 1, stats });
    expect(r.save.progress.c1m8.stars).toBe(3);
    expect(r.summary.fixedRewards).toContainEqual({ kind: 'skin', id: 'garrick_lanternguard', duplicate: false, masteryGain: 0, tokenGain: 0 });
  });
});

describe('pursuitTiers', () => {
  it('fresh save: Next = next contract, This chapter = chapter 1 stars (Lanternguard), Collection = Boss Challenges (locked text)', () => {
    const t = pursuitTiers(createNewSave(0, 1));
    expect([t.short.tier, t.chapter.tier, t.long.tier]).toEqual(['Next', 'This chapter', 'Collection']);
    expect(t.short.title).toBeTruthy();
    expect(t.short.action?.route).toBe('journal');
    expect(t.short.reward).toBeTruthy();
    expect(t.chapter).toMatchObject({ title: 'Earn stars', progress: [0, 24], unit: 'stars', reward: 'Lanternguard armor' });
    expect(t.chapter.detail).toContain('0/24 stars');
    expect(t.long).toMatchObject({ title: 'Clear Boss Challenges', progress: [0, 3], unit: 'challenges', reward: 'Ironbound armor' });
    expect(t.long.detail).toBe('Defeat the Bell Tyrant (1-8) to open Boss Challenges (0/3 challenges).');
  });

  it('a chosen pursuit is the short goal; the frontier challenge is the chapter goal', () => {
    let s = clearThrough(createNewSave(0, 1), 'c1m8');
    s = { ...s, pursuit: 'garrick_duskguard', tokens: 12, contracts: s.contracts };
    const t = pursuitTiers(s);
    if (!t.short.title.startsWith('Claim')) expect(t.short).toMatchObject({ title: 'Duskguard', progress: [12, 60], unit: 'tokens', reward: 'Duskguard' });
    expect(t.chapter).toMatchObject({ title: 'Boss Challenge: Iron Peal', progress: [0, 1], unit: 'wins', reward: 'Victory Chest + 15 tokens', action: { route: 'campaign', params: { challenge: 'chal_bell' } } });
    const won = completeChallenge(s, 'chal_bell', { won: true, stats: {}, turns: 12, hpLeft: 30 }).save;
    const t2 = pursuitTiers(won);
    expect(t2.chapter).toMatchObject({ title: 'Earn stars', unit: 'stars', action: { params: { chapter: 2 } } });
    expect(t2.long).toMatchObject({ title: 'Clear Boss Challenges', progress: [1, 3], reward: 'Ironbound armor' });
    expect(t2.long.detail).toBe('Clear all three Boss Challenges (1/3 challenges).');
  });

  it('an older uncleared challenge is not the chapter goal once the frontier has moved on (M-03)', () => {
    const s = clearThrough(createNewSave(0, 1), 'c2m8');
    expect(pursuitTiers(s).chapter).toMatchObject({ title: 'Boss Challenge: Crossed Thorns', action: { params: { challenge: 'chal_briar' } } });
    const won = completeChallenge(s, 'chal_briar', { won: true, stats: {}, turns: 12, hpLeft: 30 }).save;
    // Iron Peal is still open, but it is not this chapter's challenge: fall back to stars
    expect(pursuitTiers(won).chapter).toMatchObject({ title: 'Earn stars', unit: 'stars' });
    expect(pursuitTiers(won).long.progress).toEqual([1, 3]);
  });

  it('after Ironbound the long goal is crests, then the whole collection', () => {
    let s = clearThrough(createNewSave(0, 1), 'c3m8');
    for (const c of CHALLENGES) s = completeChallenge(s, c.id, { won: true, stats: {}, turns: 12, hpLeft: 30 }).save;
    expect(pursuitTiers(s).long).toMatchObject({ title: 'Earn Boss crests', progress: [0, 3], unit: 'crests' });
    s = { ...s, crests: ['crest_bell', 'crest_briar', 'crest_anchor'] };
    const t = pursuitTiers(s);
    expect(t.long).toMatchObject({ tier: 'Collection', title: 'Complete the armory', unit: 'items' });
    expect(t.long.progress[0]).toBeLessThanOrEqual(t.long.progress[1]);
    expect(t.long.action).toEqual({ label: 'Armory', route: 'armory', params: {} });
  });

  it('every goal states its unit in the detail', () => {
    for (const s of [createNewSave(0, 1), clearThrough(createNewSave(0, 1), 'c1m8'), clearThrough(createNewSave(0, 1), 'c3m8')]) {
      for (const g of Object.values(pursuitTiers(s))) if (g.unit) expect(g.detail, g.title).toContain(`${g.progress[0]}/${g.progress[1]} ${g.unit}`);
    }
  });
});
