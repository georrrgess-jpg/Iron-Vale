import { describe, expect, it } from 'vitest';
import {
  acknowledgeReveal, awardItem, buy, catalog, chapterPool, computeOdds, makeChest, makeTutorialChest, masteryLevel,
  masteryMultiplier, openChest, PITY_LIMIT, TOKEN_RATE_TEXT,
} from '../src/core/chest';
import { createNewSave, parseSave, serializeSave } from '../src/core/save';
import { itemRarity } from '../src/core/content/items';
import { mixSeed } from '../src/core/prng';
import type { SaveState } from '../src/core/types';

const high = (r: string) => r === 'epic' || r === 'legendary';
/**
 * A save that does not own the starter. With the starter owned (every real save), chapter 1-2 chests have
 * no eligible Common and the weights are redistributed (F-12); tests of the published 55/30/12/3 weights
 * and of the guarantee model a pool with a Common tier this way.
 */
const noStarter = (s: SaveState): SaveState => ({ ...s, ownedWeapons: s.ownedWeapons.filter((w) => w !== 'gatekeeper') });

function withChests(save: SaveState, n: number, chapter = 1): SaveState {
  const chests = [...save.chests];
  for (let i = 0; i < n; i++) chests.push(makeChest(save, `c${save.chests.length + i}`, chapter, 'test'));
  return { ...save, chests };
}

/** Open the first chest and acknowledge; returns new save + outcome. */
function openNext(save: SaveState, seed: number) {
  const r = openChest(save, save.chests[0].id, seed);
  return { save: acknowledgeReveal(r.save), outcome: r.outcome! };
}

describe('rarity guarantee (pity)', () => {
  it('after nine low-tier openings the tenth is Epic+ (searched over many accounts)', () => {
    let found = 0;
    for (let acct = 0; acct < 3000 && found < 20; acct++) {
      let s = withChests(noStarter(createNewSave(0, acct)), 10);
      const rarities: string[] = [];
      for (let i = 0; i < 10; i++) {
        const o = openNext(s, mixSeed(acct, i));
        s = o.save;
        rarities.push(o.outcome.rarity);
      }
      if (rarities.slice(0, 9).every((r) => !high(r))) {
        found++;
        expect(high(rarities[9])).toBe(true);
        expect(s.pity).toBe(0);
      }
    }
    expect(found).toBeGreaterThan(5);
  });

  it('never sees ten consecutive low-tier results', () => {
    for (let acct = 0; acct < 300; acct++) {
      let s = withChests(createNewSave(0, acct), 40);
      let run = 0;
      for (let i = 0; i < 40; i++) {
        const o = openNext(s, mixSeed(acct + 1000, i));
        s = o.save;
        run = high(o.outcome.rarity) ? 0 : run + 1;
        expect(run).toBeLessThan(PITY_LIMIT);
        expect(o.outcome.pityAfter).toBe(run);
      }
    }
  });

  it('pity 9 always draws Epic+; pity 8 can draw low', () => {
    let lowAt8 = false;
    for (let seed = 0; seed < 300; seed++) {
      const s9 = { ...withChests(createNewSave(0, 1), 1), pity: 9 };
      const o9 = openChest(s9, s9.chests[0].id, seed).outcome!;
      expect(high(o9.rarity)).toBe(true);
      expect(o9.guaranteed).toBe(true);
      expect(o9.pityAfter).toBe(0);
      const s8 = { ...s9, pity: 8 };
      const o8 = openChest(s8, s8.chests[0].id, seed).outcome!;
      expect(o8.guaranteed).toBe(false);
      if (!high(o8.rarity)) { lowAt8 = true; expect(o8.pityAfter).toBe(9); }
    }
    expect(lowAt8).toBe(true);
  });

  it('an Epic at pity 3 resets the counter', () => {
    for (let seed = 0; seed < 500; seed++) {
      const s = { ...withChests(createNewSave(0, 1), 1), pity: 3 };
      const o = openChest(s, s.chests[0].id, seed).outcome!;
      if (o.rarity === 'epic') { expect(o.pityAfter).toBe(0); return; }
    }
    throw new Error('no epic found');
  });

  it('tutorial chest is a fixed reward and does not touch pity', () => {
    const s0 = { ...createNewSave(0, 1), pity: 5 };
    const s = { ...s0, chests: [makeTutorialChest('tut', 'twin_fangs', 'c1m1')] };
    const r = openChest(s, 'tut', 12345);
    expect(r.outcome).toMatchObject({ itemId: 'twin_fangs', tutorial: true, guaranteed: true, pityBefore: 5, pityAfter: 5, duplicate: false });
    expect(r.save.pity).toBe(5);
    expect(r.save.ownedWeapons).toContain('twin_fangs');
    expect(computeOdds(s, s.chests[0]).items).toEqual([{ id: 'twin_fangs', kind: 'weapon', rarity: 'rare', chance: 1 }]);
  });
});

describe('odds display', () => {
  it('normal odds total 100% and match the published weights', () => {
    const s = withChests(noStarter(createNewSave(0, 1)), 1);
    const odds = computeOdds(s, s.chests[0]);
    // Frostforge odds: Legendary is genuinely rare; no Mythic is in the chapter 1 pool, so its sliver settles onto Legendary
    expect(odds.rarity.common).toBeCloseTo(0.58, 10);
    expect(odds.rarity.rare).toBeCloseTo(0.303, 10);
    expect(odds.rarity.epic).toBeCloseTo(0.092, 10);
    expect(odds.rarity.legendary).toBeCloseTo(0.025, 10);
    expect(odds.rarity.mythic).toBe(0);
    expect(odds.items.reduce((a, b) => a + b.chance, 0)).toBeCloseTo(1, 10);
    expect(odds.items.find((i) => i.id === 'gatekeeper')!.chance).toBeCloseTo(0.58);
    // rare tier: twin_fangs, cindermaul, wayfarer -> 10% each
    expect(odds.items.find((i) => i.id === 'twin_fangs')!.chance).toBeCloseTo(0.1);
    expect(odds.guaranteedDraw).toBe(false);
  });

  it('reflects the guarantee at pity 9', () => {
    const s = { ...withChests(noStarter(createNewSave(0, 1)), 1), pity: 9 };
    const odds = computeOdds(s, s.chests[0]);
    expect(odds.guaranteedDraw).toBe(true);
    expect(odds.rarity.common).toBe(0);
    expect(odds.rarity.rare).toBe(0);
    expect(odds.rarity.epic).toBeCloseTo(0.87, 10);
    expect(odds.rarity.legendary).toBeCloseTo(0.13, 10);
    expect(odds.items.find((i) => i.id === 'dawnspike')!.chance).toBeCloseTo(0.13);
    expect(odds.items.find((i) => i.id === 'gatekeeper')!.chance).toBe(0);
    expect(odds.items.reduce((a, b) => a + b.chance, 0)).toBeCloseTo(1, 10);
  });
});

describe('skin eligibility', () => {
  it('owned skins are excluded and odds update; tier stays valid via weapons', () => {
    const base = withChests(noStarter(createNewSave(0, 1)), 1);
    const owned = { ...base, ownedSkins: [...base.ownedSkins, 'garrick_wayfarer', 'garrick_duskguard'] };
    const odds = computeOdds(owned, owned.chests[0]);
    expect(odds.items.map((i) => i.id)).not.toContain('garrick_wayfarer');
    expect(odds.items.map((i) => i.id)).not.toContain('garrick_duskguard');
    expect(odds.items.find((i) => i.id === 'twin_fangs')!.chance).toBeCloseTo(0.15);
    expect(odds.items.find((i) => i.id === 'riftbreaker')!.chance).toBeCloseTo(0.092);
    for (let seed = 0; seed < 200; seed++) {
      const o = openChest(owned, owned.chests[0].id, seed).outcome!;
      expect(o.itemKind).toBe('weapon');
    }
  });

  it('skins of locked heroes are excluded at opening even if in the snapshot', () => {
    const progress: SaveState['progress'] = {};
    for (let i = 1; i <= 8; i++) progress[`c1m${i}`] = { cleared: true, stars: 1 };
    const pool = chapterPool({ progress }, 2);
    expect(pool).toContain('bast_bronzeshell');
    const locked = { ...createNewSave(0, 1), progress, chests: [{ id: 'x', chapter: 2, pool, source: 't' }] };
    expect(computeOdds(locked, locked.chests[0]).items.map((i) => i.id)).not.toContain('bast_bronzeshell');
    const unlocked = { ...locked, unlockedHeroes: ['garrick', 'bast'] as SaveState['unlockedHeroes'] };
    expect(computeOdds(unlocked, unlocked.chests[0]).items.map((i) => i.id)).toContain('bast_bronzeshell');
  });

  it('a named skin can never drop twice', () => {
    let s = withChests(createNewSave(0, 7), 200);
    const skins: string[] = [];
    for (let i = 0; i < 200; i++) {
      const o = openNext(s, mixSeed(77, i));
      s = o.save;
      if (o.outcome.itemKind === 'skin') skins.push(o.outcome.itemId);
    }
    expect(new Set(skins).size).toBe(skins.length);
    expect(skins.sort()).toEqual(['garrick_duskguard', 'garrick_wayfarer']);
  });
});

describe('duplicates, mastery and tokens', () => {
  it('duplicate weapons give rarity mastery points', () => {
    let s = createNewSave(0, 1);
    s = awardItem(s, 'dawnspike').save;
    const a = awardItem(s, 'dawnspike');
    expect(a).toMatchObject({ duplicate: true, masteryGain: 8, tokenGain: 8 });
    expect(a.save.tokens).toBe(8);
    expect(awardItem(createNewSave(0, 1), 'dawnspike')).toMatchObject({ duplicate: false, tokenGain: 0 }); // first copy: no tokens
    expect(awardItem(s, 'gatekeeper').masteryGain).toBe(1);
    expect(awardItem({ ...s, ownedWeapons: [...s.ownedWeapons, 'twin_fangs'] }, 'twin_fangs').masteryGain).toBe(2);
    expect(awardItem({ ...s, ownedWeapons: [...s.ownedWeapons, 'riftbreaker'] }, 'riftbreaker').masteryGain).toBe(4);
  });

  it('thresholds 5/15/30 give x1.03/x1.06/x1.10', () => {
    expect([0, 4, 5, 14, 15, 29, 30, 99].map(masteryLevel)).toEqual([0, 0, 1, 1, 2, 2, 3, 3]);
    expect([4, 5, 15, 30].map(masteryMultiplier)).toEqual([1, 1.03, 1.06, 1.1]);
  });

  it('mastered duplicates convert at 2 tokens per mastery point, overflow included', () => {
    const s = { ...createNewSave(0, 1), ownedWeapons: ['gatekeeper', 'riftbreaker', 'dawnspike'], mastery: { riftbreaker: 28, gatekeeper: 30, dawnspike: 30 } };
    const a = awardItem(s, 'riftbreaker'); // 4 pts: 2 into mastery (2 tokens) + 2 overflow (4 tokens)
    expect(a).toMatchObject({ masteryGain: 2, tokenGain: 6 });
    expect(a.save.mastery.riftbreaker).toBe(30);
    expect(a.save.tokens).toBe(6);
    expect(awardItem(s, 'gatekeeper')).toMatchObject({ masteryGain: 0, tokenGain: 2 });
    expect(awardItem(s, 'dawnspike')).toMatchObject({ masteryGain: 0, tokenGain: 16 });
    expect(TOKEN_RATE_TEXT).toContain('2 tokens per mastery point');
  });

  it('tokens from a chest duplicate are applied atomically with the reveal', () => {
    const s0 = { ...createNewSave(0, 1), tokens: 3, ownedWeapons: ['gatekeeper', 'twin_fangs'] };
    let found = false;
    for (let seed = 0; seed < 200 && !found; seed++) {
      const s = { ...s0, chests: [makeChest(s0, 'd', 1, 't')] };
      const r = openChest(s, 'd', seed);
      if (r.outcome!.itemId === 'twin_fangs') {
        found = true;
        expect(r.outcome).toMatchObject({ duplicate: true, masteryGain: 2, tokenGain: 2 });
        expect(r.save.tokens).toBe(5);
        expect(r.save.mastery.twin_fangs).toBe(2);
      }
    }
    expect(found).toBe(true);
  });
});

describe('transactions', () => {
  it('openChest is atomic, immutable and idempotent while pending', () => {
    const s0 = withChests(createNewSave(0, 3), 2);
    const frozen = JSON.stringify(s0);
    const r1 = openChest(s0, s0.chests[0].id, 42);
    expect(JSON.stringify(s0)).toBe(frozen); // input untouched
    expect(r1.resumed).toBe(false);
    expect(r1.save.chests).toHaveLength(1);
    expect(r1.save.nextTx).toBe(s0.nextTx + 1);
    expect(r1.outcome!.txId).toBe(`tx${s0.nextTx}`);
    expect(r1.save.pendingReveal).toEqual(r1.outcome);
    // second tap / different chest / different seed: same outcome, no second consumption
    const r2 = openChest(r1.save, s0.chests[1].id, 999);
    expect(r2.resumed).toBe(true);
    expect(r2.outcome).toEqual(r1.outcome);
    expect(r2.save).toBe(r1.save);
    // acknowledge then next chest is a new tx
    const r3 = openChest(acknowledgeReveal(r2.save), s0.chests[1].id, 999);
    expect(r3.outcome!.txId).toBe(`tx${s0.nextTx + 1}`);
    expect(r3.save.chests).toHaveLength(0);
  });

  it('same seed + same state gives the same outcome (replayable)', () => {
    const s = withChests(createNewSave(0, 3), 1);
    expect(openChest(s, s.chests[0].id, 5).outcome).toEqual(openChest(s, s.chests[0].id, 5).outcome);
  });

  it('pending reveal survives reload and never rerolls', () => {
    const s0 = withChests(createNewSave(0, 9), 3);
    const r1 = openChest(s0, s0.chests[0].id, 1);
    const reloaded = parseSave(serializeSave(r1.save))!.save;
    expect(reloaded.pendingReveal).toEqual(r1.outcome);
    const r2 = openChest(reloaded, reloaded.chests[0].id, 2);
    expect(r2.resumed).toBe(true);
    expect(r2.outcome).toEqual(r1.outcome);
    expect(r2.save.chests).toHaveLength(2);
    expect(r2.save.pity).toBe(r1.save.pity);
    expect(r2.save.ownedWeapons).toEqual(r1.save.ownedWeapons);
  });

  it('missing chest is an error with no state change', () => {
    const s = createNewSave(0, 1);
    const r = openChest(s, 'nope', 1);
    expect(r.error).toBe('no_such_chest');
    expect(r.save).toBe(s);
  });
});

describe('token catalog', () => {
  it('prices, region gating and purchase', () => {
    const s = { ...createNewSave(0, 1), tokens: 150 };
    const cat = catalog(s);
    expect(cat.find((e) => e.id === 'dawnspike')).toMatchObject({ price: 120, purchasable: true });
    expect(cat.find((e) => e.id === 'garrick_wayfarer')).toMatchObject({ price: 30, purchasable: true });
    expect(cat.find((e) => e.id === 'garrick_duskguard')).toMatchObject({ price: 60 });
    expect(cat.find((e) => e.id === 'briarbow')).toMatchObject({ purchasable: false, reason: 'region_locked' });
    expect(cat.find((e) => e.id === 'bellbreaker')).toMatchObject({ purchasable: false, reason: 'not_in_pool' });
    expect(cat.find((e) => e.id === 'gatekeeper')).toMatchObject({ reason: 'owned' });
    expect(cat.some((e) => e.id === 'garrick_blackguard')).toBe(false);
    const b = buy(s, 'dawnspike');
    expect(b.ok).toBe(true);
    expect(b.save.tokens).toBe(30);
    expect(b.save.ownedWeapons).toContain('dawnspike');
    expect(buy(b.save, 'riftbreaker')).toMatchObject({ ok: false, error: 'insufficient_tokens' });
    expect(buy(b.save, 'dawnspike')).toMatchObject({ ok: false, error: 'owned' });
    expect(itemRarity('dawnspike')).toBe('legendary');
  });
});

describe('owned starter is not a chest drop (F-12)', () => {
  it('a chapter 1 chest never rolls the owned starter; its weight moves to the other tiers', () => {
    const s = withChests(createNewSave(0, 1), 1);
    const odds = computeOdds(s, s.chests[0]);
    expect(odds.items.map((i) => i.id)).not.toContain('gatekeeper');
    expect(odds.rarity.common).toBe(0);
    // Frostforge: an empty tier's weight lands on the nearest LOWER tier (Common has none, so Rare takes it): the starter's
    // share never inflates Epic or Legendary.
    expect(odds.rarity.rare).toBeCloseTo(0.883, 10);
    expect(odds.rarity.epic).toBeCloseTo(0.092, 10);
    expect(odds.rarity.legendary).toBeCloseTo(0.025, 10);
    expect(odds.items.reduce((a, b) => a + b.chance, 0)).toBeCloseTo(1, 10);
    for (let seed = 0; seed < 300; seed++) expect(openChest(s, s.chests[0].id, seed).outcome!.itemId).not.toBe('gatekeeper');
  });

  it('later chapters keep a real Common tier (Gaffs from chapter 3)', () => {
    const s = withChests(createNewSave(0, 1), 1, 3);
    const odds = computeOdds(s, s.chests[0]);
    expect(odds.rarity.common).toBeCloseTo(0.58, 10);
    expect(odds.items.find((i) => i.id === 'harbor_hooks')!.chance).toBeCloseTo(0.58, 10);
    expect(odds.items.map((i) => i.id)).not.toContain('gatekeeper');
  });
});
