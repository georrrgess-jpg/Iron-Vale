import { describe, expect, it } from 'vitest';
import { createNewSave } from '../src/core/save';
import { computeOdds, makeChest, openChest, revealStrip } from '../src/core/chest';
import { itemRarity } from '../src/core/content/items';
import type { Rarity } from '../src/core/types';

describe('reveal reel strip', () => {
  // Starter not owned, so the pool keeps a Common tier (an owned starter never drops, F-12).
  const save = { ...createNewSave(0, 9), ownedWeapons: [] as string[] };
  const odds = computeOdds(save, makeChest(save, 'c', 1, 't'));

  it('puts the committed item at the target and is deterministic per tx', () => {
    const a = revealStrip({ txId: 'tx7', itemId: 'gatekeeper' }, odds.items);
    expect(a).toHaveLength(30);
    expect(a[24]).toBe('gatekeeper');
    expect(revealStrip({ txId: 'tx7', itemId: 'gatekeeper' }, odds.items)).toEqual(a);
  });

  it('neighbours of the pointer follow the disclosed odds (no scripted near-misses)', () => {
    const counts: Record<Rarity, number> = { common: 0, rare: 0, epic: 0, legendary: 0, mythic: 0 };
    let n = 0;
    for (let i = 0; i < 6000; i++) {
      // a common result: the cards either side of the pointer must not skew toward Epic/Legendary
      const strip = revealStrip({ txId: `tx${i}`, itemId: 'gatekeeper' }, odds.items);
      for (const k of [23, 25]) { counts[itemRarity(strip[k])!]++; n++; }
    }
    expect(counts.legendary / n).toBeLessThan(0.05);
    expect(Math.abs(counts.epic / n - odds.rarity.epic)).toBeLessThan(0.03);
    expect(Math.abs(counts.common / n - odds.rarity.common)).toBeLessThan(0.05);
  });

  it('opening never rerolls: a pending reveal returns the same outcome', () => {
    const s = { ...save, chests: [makeChest(save, 'c1', 1, 't')] };
    const a = openChest(s, 'c1');
    const b = openChest(a.save, 'c1');
    expect(b.resumed).toBe(true);
    expect(b.outcome).toEqual(a.outcome);
    expect(b.save.chests).toHaveLength(0);
  });
});
