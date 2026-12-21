import { describe, expect, it } from 'vitest';
import {
  acknowledgeReveal, computeOdds, grantVault, makeChest, makeVault, openChest, tiers, eligibleItems, chapterPool, RARITIES,
  NORMAL_WEIGHTS, PITY_WEIGHTS, VAULT_WEIGHTS, MYTHIC_PITY_LIMIT,
} from '../src/core/chest';
import { createNewSave } from '../src/core/save';
import { WEAPONS } from '../src/core/content/items';
import type { Rarity, SaveState } from '../src/core/types';

const sum = (w: Readonly<Record<Rarity, number>>) => RARITIES.reduce((a, r) => a + w[r], 0);
const withVault = (s: SaveState, chapter: number, id = 'v1'): SaveState => ({ ...s, chests: [...s.chests, makeVault(s, id, chapter, 'test')] });
const mythicIds = WEAPONS.filter((w) => w.rarity === 'mythic').map((w) => w.id);
const mythicChapter = Math.min(...WEAPONS.filter((w) => w.rarity === 'mythic' && !w.signatureBoss && !w.fixedUnlock).map((w) => w.region));

describe('Frostforge odds tables', () => {
  it('every table totals 100 and Legendary / Mythic are genuinely rare in Victory Chests', () => {
    expect(sum(NORMAL_WEIGHTS)).toBeCloseTo(100, 10);
    expect(sum(PITY_WEIGHTS)).toBeCloseTo(100, 10);
    expect(sum(VAULT_WEIGHTS)).toBeCloseTo(100, 10);
    expect(NORMAL_WEIGHTS.legendary).toBeGreaterThanOrEqual(2);
    expect(NORMAL_WEIGHTS.legendary).toBeLessThanOrEqual(3);
    expect(NORMAL_WEIGHTS.mythic).toBeLessThan(0.5);
    expect(PITY_WEIGHTS.common + PITY_WEIGHTS.rare).toBe(0);
    expect(VAULT_WEIGHTS.common).toBe(0);
    expect(VAULT_WEIGHTS.mythic).toBeGreaterThan(NORMAL_WEIGHTS.mythic * 10);
  });

  it('ships at least one Mythic weapon, and the pool tiers include it once its region is reached', () => {
    expect(mythicIds.length).toBeGreaterThan(0);
    const s = createNewSave(0, 1);
    const t = tiers(eligibleItems(s, chapterPool(s, mythicChapter)));
    expect(t.mythic.length).toBeGreaterThan(0);
    expect(tiers(eligibleItems(s, chapterPool(s, 1))).mythic).toHaveLength(0);
  });

  it('a Victory Chest without an eligible Mythic gives its sliver to Legendary, never to Common', () => {
    const s = { ...createNewSave(0, 1), chests: [makeChest(createNewSave(0, 1), 'c', 1, 't')] };
    const o = computeOdds(s, s.chests[0]);
    expect(o.rarity.mythic).toBe(0);
    expect(o.rarity.legendary).toBeCloseTo((NORMAL_WEIGHTS.legendary + NORMAL_WEIGHTS.mythic) / 100, 10);
  });

  it('a Victory Chest in a Mythic region can (rarely) roll one', () => {
    const base = createNewSave(0, 1);
    const s = { ...base, chests: [makeChest(base, 'c', mythicChapter, 't')] };
    expect(computeOdds(s, s.chests[0]).rarity.mythic).toBeCloseTo(NORMAL_WEIGHTS.mythic / 100, 10);
  });
});

describe('Aurora Vault', () => {
  it('never rolls Common, keeps the Victory pity counter, and counts toward its own Mythic guarantee', () => {
    const base = { ...createNewSave(0, 1), pity: 4 };
    let s = withVault(base, mythicChapter);
    const odds = computeOdds(s, s.chests[0]);
    expect(odds.vault).toBe(true);
    expect(odds.rarity.common).toBe(0);
    expect(odds.rarity.mythic).toBeCloseTo(VAULT_WEIGHTS.mythic / 100, 10);
    expect(odds.pityLimit).toBe(MYTHIC_PITY_LIMIT);
    for (let seed = 0; seed < 300; seed++) expect(openChest(s, 'v1', seed).outcome!.rarity).not.toBe('common');
    const r = openChest(s, 'v1', 7);
    expect(r.outcome!.chest).toBe('vault');
    expect(r.save.pity).toBe(4);
    s = acknowledgeReveal(r.save);
    expect(s.mythicPity ?? 0).toBe(r.outcome!.rarity === 'mythic' ? 0 : 1);
  });

  it('the Nth vault without a Mythic is a guaranteed Mythic, then the counter resets', () => {
    let s = withVault({ ...createNewSave(0, 1), mythicPity: MYTHIC_PITY_LIMIT - 1 }, mythicChapter);
    const odds = computeOdds(s, s.chests[0]);
    expect(odds.guaranteedDraw).toBe(true);
    expect(odds.rarity.mythic).toBe(1);
    const r = openChest(s, 'v1', 123);
    expect(r.outcome!.rarity).toBe('mythic');
    expect(r.outcome!.guaranteed).toBe(true);
    expect(mythicIds).toContain(r.outcome!.itemId);
    s = acknowledgeReveal(r.save);
    expect(s.mythicPity).toBe(0);
  });

  it('Mythics are region-free in vaults: a chapter 1 vault shows the real Mythic share and honours the guarantee', () => {
    const s0 = withVault(createNewSave(0, 1), 1);
    expect(computeOdds(s0, s0.chests[0]).rarity.mythic).toBeCloseTo(VAULT_WEIGHTS.mythic / 100, 10);
    const s = withVault({ ...createNewSave(0, 1), mythicPity: MYTHIC_PITY_LIMIT - 1 }, 1);
    const odds = computeOdds(s, s.chests[0]);
    expect(odds.guaranteedDraw).toBe(true);
    expect(odds.items.reduce((a, b) => a + b.chance, 0)).toBeCloseTo(1, 10);
    const r = openChest(s, 'v1', 9);
    expect(r.outcome!.rarity).toBe('mythic');
  });

  it('a vault saved before the region-free rule (old snapshot pool) still gets the Mythics', () => {
    const base = createNewSave(0, 1);
    const old = { ...makeChest(base, 'v1', 1, 'test'), kind: 'vault' as const };
    const s = { ...base, chests: [old] };
    expect(computeOdds(s, old).rarity.mythic).toBeGreaterThan(0);
  });

  it('the guarantee is reachable with the real number of vaults (11 bosses + 3 Warden levels)', () => {
    expect(MYTHIC_PITY_LIMIT).toBeLessThanOrEqual(14);
    let s: SaveState = createNewSave(0, 1);
    let mythics = 0;
    for (let i = 0; i < 14; i++) {
      s = withVault(s, 1 + (i % 11), `v${i}`);
      const r = openChest(s, `v${i}`, 1000 + i);
      if (r.outcome!.rarity === 'mythic') mythics++;
      s = acknowledgeReveal(r.save);
    }
    expect(mythics).toBeGreaterThanOrEqual(1);
  });

  it('grantVault is idempotent per id, even after the vault was opened', () => {
    const s0 = createNewSave(0, 1);
    const s1 = grantVault(s0, 'boss_c1', 1, 'test');
    expect(s1.chests.filter((c) => c.kind === 'vault')).toHaveLength(1);
    expect(grantVault(s1, 'boss_c1', 1, 'test')).toBe(s1);
    const opened = acknowledgeReveal(openChest(s1, 'boss_c1', 3).save);
    expect(grantVault(opened, 'boss_c1', 1, 'test').chests.some((c) => c.id === 'boss_c1')).toBe(false);
  });

  it('an empty pool is reported, not thrown', () => {
    const s = { ...createNewSave(0, 1), chests: [{ id: 'e', chapter: 1, pool: [], source: 't', kind: 'vault' as const }] };
    expect(openChest(s, 'e', 1).error).toBe('empty_pool');
  });
});

describe('Reveal verdict (C2/C8)', () => {
  it('every Mythic out-powers every lower-tier weapon at base, so it never reads as a sidegrade', async () => {
    const { weaponPower } = await import('../src/core/progression');
    const save = createNewSave(0, 1);
    const mythics = WEAPONS.filter((w) => w.rarity === 'mythic');
    // Chest-droppable weapons only: fixed milestone unlocks (e.g. keystone_maul) are never in a chest.
    const lower = WEAPONS.filter((w) => w.rarity !== 'mythic' && !w.fixedUnlock);
    expect(mythics.length).toBeGreaterThan(0);
    for (const m of mythics) for (const o of lower) expect(weaponPower(save, m.id)).toBeGreaterThan(weaponPower(save, o.id));
  });
});
