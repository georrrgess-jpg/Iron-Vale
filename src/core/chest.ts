/**
 * IRONVALE — Victory Chest economy (brief §7, §16). Pure, deterministic, immutable updates.
 *
 * - Normal odds (Frostforge): Common 58 / Rare 30.3 / Epic 9.2 / Legendary 2.3 / Mythic 0.2.
 * - Guarantee: after nine consecutive normal openings without Epic+, the tenth (pity >= 9) uses
 *   Epic 87 / Legendary 12.5 / Mythic 0.5. Any Epic or better resets pity to 0.
 * - Aurora Vault (chest.kind === 'vault', milestone-only): Rare 46 / Epic 40 / Legendary 11 / Mythic 3, plus its
 *   own guarantee: the 8th vault opened without a Mythic is a Mythic (save.mythicPity). 14 vaults exist
 *   (11 boss first clears + Warden levels 20/40/60), so every completionist sees at least one Mythic. Mythics are
 *   region-free in vaults (vaultMythics). Vaults never move the Victory Chest pity counter.
 * - Empty tier: its weight moves to the nearest non-empty LOWER tier (else the nearest higher one), so a
 *   missing Common (chapters 1-2) lands on Rare and never inflates Legendary/Mythic. Tutorial chests, fixed unlocks and
 *   boss gifts never touch the counter.
 * - Rarity first, then uniform among eligible items of that tier.
 * - Eligible = chest's chapter snapshot pool, minus owned skins, skins of locked heroes and the owned
 *   starter weapon (recomputed at opening). Other duplicate weapons stay eligible. If a tier is somehow empty its weight
 *   is redistributed proportionally over non-empty tiers. This happens in chapters 1-2, whose only
 *   Common is the owned starter: their chests roll Rare 66.7 / Epic 26.7 / Legendary 6.7.
 * - Duplicates (economy tuning v2, lead decision): mastery Common 1 / Rare 2 / Epic 4 / Legendary 8
 *   AND the same amount in collection tokens. Thresholds 5 / 15 / 30 -> x1.03 / x1.06 / x1.10.
 *   Points past 30 (a fully mastered weapon, or the overflow of a gain that reaches 30) convert at
 *   2 tokens per mastery point instead. Owned skins never drop, so they have no duplicate rule.
 * - openChest is one atomic transaction returning a NEW save with pendingReveal set; persist it
 *   before animating. Calling again while pendingReveal exists returns the same outcome, no reroll.
 */
import type { ChestOutcome, HeroId, Rarity, SaveState } from './types';
import { SKINS, WEAPONS, getSkin, getWeapon, itemKind, itemRarity, tokenPrice } from './content/items';
import { bossMissionId, highestUnlockedChapter, isMissionCleared } from './content/campaign';
import { createPrng, mixSeed } from './prng';
import { awardXp, summaryOf, xpForChest, type XpSummary } from './xp';
import { withChestOpened } from './daily3';
import { chestRune } from './runes';
import {
  NORMAL_WEIGHTS, PITY_WEIGHTS, PITY_LIMIT, MASTERY_POINTS, MASTERY_THRESHOLDS, MASTERY_MULTIPLIERS, MASTERY_MAX,
  DUPLICATE_TOKEN_RATE, MASTERED_TOKEN_RATE, MASTERY_XP_CAP, VAULT_WEIGHTS, MYTHIC_PITY_LIMIT,
} from './balance';

export const RARITIES: readonly Rarity[] = ['common', 'rare', 'epic', 'legendary', 'mythic'];
/** Ordinal rank of a rarity (common 0 .. mythic 4). */
export const RARITY_RANK: Readonly<Record<Rarity, number>> = { common: 0, rare: 1, epic: 2, legendary: 3, mythic: 4 };
// Tunable numbers live in balance.ts; re-exported here under their historic names.
export {
  NORMAL_WEIGHTS, PITY_WEIGHTS, PITY_LIMIT, MASTERY_POINTS, MASTERY_THRESHOLDS, MASTERY_MULTIPLIERS, MASTERY_MAX,
  DUPLICATE_TOKEN_RATE, MASTERED_TOKEN_RATE, VAULT_WEIGHTS, MYTHIC_PITY_LIMIT,
} from './balance';
/** Player-facing exchange-rate text for duplicate reveals / the catalog screen. */
export const TOKEN_RATE_TEXT = 'Duplicates grant mastery points and the same number of tokens. Mastered duplicates convert at 2 tokens per mastery point.';

export type ChestEntry = SaveState['chests'][number];

const isHigh = (r: Rarity) => r === 'epic' || r === 'legendary' || r === 'mythic';
const zeroRarity = (): Record<Rarity, number> => ({ common: 0, rare: 0, epic: 0, legendary: 0, mythic: 0 });

// ---------------- Mastery ----------------

export function masteryLevel(points: number): 0 | 1 | 2 | 3 {
  const [a, b, c] = MASTERY_THRESHOLDS;
  return points >= c ? 3 : points >= b ? 2 : points >= a ? 1 : 0;
}
export function masteryMultiplier(points: number): number {
  return MASTERY_MULTIPLIERS[masteryLevel(points)];
}

// ---------------- Pools & eligibility ----------------

/**
 * Chapter-n Victory Chest pool (snapshot stored on the chest when awarded): every weapon and chest
 * skin whose region <= n; boss signature weapons only after that boss's first clear.
 */
export function chapterPool(save: Pick<SaveState, 'progress'>, chapter: number): string[] {
  const pool: string[] = [];
  for (const w of WEAPONS) {
    if (w.region > chapter) continue;
    if (w.signatureBoss !== undefined && !isMissionCleared(save, bossMissionId(w.signatureBoss))) continue;
    if (w.fixedUnlock) continue; // deterministic milestone weapons never drop from chests
    pool.push(w.id);
  }
  for (const s of SKINS) if (s.source === 'chest' && (s.region ?? 99) <= chapter) pool.push(s.id);
  return pool;
}

/**
 * Starter weapons every save owns from the first launch. An owned starter never drops from a Victory
 * Chest: in chapters 1-2 it was the only Common, so 55% of openings were a starter duplicate (F-12).
 * With no Common eligible, that tier's weight is redistributed over the other tiers (see below).
 */
export const STARTER_WEAPONS: readonly string[] = ['gatekeeper'];

/** Items that can actually drop from `pool` for this save right now. */
export function eligibleItems(save: Pick<SaveState, 'ownedSkins' | 'unlockedHeroes'> & Partial<Pick<SaveState, 'ownedWeapons'>>, pool: readonly string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const id of pool) {
    if (seen.has(id)) continue;
    seen.add(id);
    const kind = itemKind(id);
    if (kind === 'weapon') {
      if (STARTER_WEAPONS.includes(id) && save.ownedWeapons?.includes(id)) continue;
      out.push(id);
    }
    else if (kind === 'skin') {
      const s = getSkin(id)!;
      if (s.source !== 'chest') continue;
      if (save.ownedSkins.includes(id)) continue;
      if (!save.unlockedHeroes.includes(s.hero as HeroId)) continue;
      out.push(id);
    }
  }
  return out;
}

export function tiers(eligible: readonly string[]): Record<Rarity, string[]> {
  const t: Record<Rarity, string[]> = { common: [], rare: [], epic: [], legendary: [], mythic: [] };
  for (const id of eligible) { const r = itemRarity(id); if (r && t[r]) t[r].push(id); }
  return t;
}

/** The 1-2 chest leaves out what 1-1 just gave and what 1-3 is about to give, so the first steps of the road always bring something new. */
const ROAD_GIFTS: readonly string[] = ['twin_fangs', 'cindermaul'];
export function makeChest(save: Pick<SaveState, 'progress'>, id: string, chapter: number, source: string): ChestEntry {
  const pool = chapterPool(save, chapter);
  return { id, chapter, pool: source === 'c1m2' ? pool.filter((x) => !ROAD_GIFTS.includes(x)) : pool, source };
}
/**
 * Mythic weapons a vault can always roll, whatever its chapter: Mythics are region-free in Aurora Vaults so every
 * vault (including the chapter 1-5 boss vaults) shows and can pay its real Mythic share and pity guarantee.
 */
export function vaultMythics(): string[] {
  return WEAPONS.filter((w) => w.rarity === 'mythic' && w.signatureBoss === undefined && !w.fixedUnlock).map((w) => w.id);
}
/** A vault's effective pool: its chapter snapshot plus every region-free Mythic (covers vaults saved before this rule). */
function poolOf(chest: ChestEntry): readonly string[] {
  if (!isVault(chest) || !chest.pool.length) return chest.pool;
  const extra = vaultMythics().filter((id) => !chest.pool.includes(id));
  return extra.length ? [...chest.pool, ...extra] : chest.pool;
}
/** Aurora Vault: the premium milestone chest (better odds, the only real Mythic source). */
export function makeVault(save: Pick<SaveState, 'progress'>, id: string, chapter: number, source: string): ChestEntry {
  const c = makeChest(save, id, Math.max(1, chapter), source);
  return { ...c, pool: [...c.pool, ...vaultMythics().filter((m) => !c.pool.includes(m))], kind: 'vault' };
}
export const isVault = (c: Pick<ChestEntry, 'kind'> | null | undefined): boolean => c?.kind === 'vault';
/** Grant an Aurora Vault once per id (idempotent). Returns the same save when already granted or held. */
export function grantVault(save: SaveState, id: string, chapter: number, source: string): SaveState {
  if (save.chests.some((c) => c.id === id) || save.flags?.[`vault_${id}`]) return save;
  return { ...save, chests: [...save.chests, makeVault(save, id, chapter, source)], flags: { ...save.flags, [`vault_${id}`]: true } };
}

export function makeTutorialChest(id: string, weaponId: string, source: string): ChestEntry {
  return { id, chapter: 1, pool: [weaponId], tutorial: weaponId, source };
}

// ---------------- Odds (for the odds screen) ----------------

export interface ChestOdds {
  tutorial: boolean;
  /** true when this opening is the guaranteed Epic+ draw. */
  guaranteedDraw: boolean;
  /** progress toward ten (e.g. pity 4 -> "5/10" for the next opening). */
  pity: number;
  pityLimit: number;
  rarity: Record<Rarity, number>; // probabilities 0..1, sum 1
  /** Aurora Vault odds: pity/pityLimit then count toward the Mythic guarantee. */
  vault?: boolean;
  items: Array<{ id: string; kind: 'weapon' | 'skin'; rarity: Rarity; chance: number }>;
}

/** Move each empty tier's weight to the nearest non-empty lower tier (else nearest higher), then normalise. */
function settle(base: Readonly<Record<Rarity, number>>, t: Record<Rarity, string[]>): Record<Rarity, number> | null {
  const w = zeroRarity();
  const live = RARITIES.filter((r) => t[r].length > 0);
  if (!live.length) return null;
  for (let i = 0; i < RARITIES.length; i++) {
    const r = RARITIES[i];
    if (!base[r]) continue;
    if (t[r].length) { w[r] += base[r]; continue; }
    let to: Rarity | undefined;
    for (let j = i - 1; j >= 0 && !to; j--) if (t[RARITIES[j]].length) to = RARITIES[j];
    for (let j = i + 1; j < RARITIES.length && !to; j++) if (t[RARITIES[j]].length) to = RARITIES[j];
    if (to) w[to] += base[r];
  }
  const total = RARITIES.reduce((a, r) => a + w[r], 0);
  if (total <= 0) return null;
  for (const r of RARITIES) w[r] = w[r] / total;
  return w;
}

/** True when this vault opening is the guaranteed Mythic (a Mythic must be eligible). */
function mythicGuaranteed(save: Pick<SaveState, 'mythicPity'>, t: Record<Rarity, string[]>): boolean {
  return t.mythic.length > 0 && (save.mythicPity ?? 0) >= MYTHIC_PITY_LIMIT - 1;
}

function effectiveRarityWeights(save: Pick<SaveState, 'pity' | 'mythicPity'>, t: Record<Rarity, string[]>, force = false, vault = false): Record<Rarity, number> {
  if (vault && mythicGuaranteed(save, t)) { const o = zeroRarity(); o.mythic = 1; return o; }
  const base = vault ? VAULT_WEIGHTS : force || save.pity >= PITY_LIMIT - 1 ? PITY_WEIGHTS : NORMAL_WEIGHTS;
  // A guarantee must stay Epic+: only settle onto lower tiers when no Epic+ item exists at all.
  const guaranteedHigh = !vault && base === PITY_WEIGHTS;
  if (guaranteedHigh && !RARITIES.some((r) => isHigh(r) && t[r].length)) return settle(NORMAL_WEIGHTS, t) ?? zeroRarity();
  return settle(base, t) ?? zeroRarity();
}

export function computeOdds(save: SaveState, chest: ChestEntry): ChestOdds {
  if (chest.tutorial) {
    const id = chest.tutorial;
    const rarity = itemRarity(id) ?? 'rare';
    const r = zeroRarity();
    r[rarity] = 1;
    return { tutorial: true, guaranteedDraw: true, pity: save.pity, pityLimit: PITY_LIMIT, rarity: r, items: [{ id, kind: 'weapon', rarity, chance: 1 }] };
  }
  const t = tiers(eligibleItems(save, poolOf(chest)));
  const vault = isVault(chest);
  const rw = effectiveRarityWeights(save, t, !!chest.epicPlus, vault);
  const items: ChestOdds['items'] = [];
  for (const r of RARITIES) for (const id of t[r]) items.push({ id, kind: itemKind(id)!, rarity: r, chance: rw[r] / t[r].length });
  if (vault) {
    return { tutorial: false, guaranteedDraw: mythicGuaranteed(save, t), pity: save.mythicPity ?? 0, pityLimit: MYTHIC_PITY_LIMIT, rarity: rw, items, vault: true };
  }
  return { tutorial: false, guaranteedDraw: !!chest.epicPlus || save.pity >= PITY_LIMIT - 1, pity: save.pity, pityLimit: PITY_LIMIT, rarity: rw, items };
}

// ---------------- Awarding ----------------

export interface AwardResult {
  save: SaveState;
  duplicate: boolean;
  masteryGain: number;
  tokenGain: number;
}

/**
 * Grant a weapon or skin (also used by progression for fixed first-clear rewards).
 * Owned weapon -> duplicate conversion (mastery + equal tokens; 2 tokens/point once mastered). Owned skin -> no-op.
 */
export function awardItem(save: SaveState, itemId: string): AwardResult {
  const kind = itemKind(itemId);
  if (kind === 'skin') {
    if (save.ownedSkins.includes(itemId)) return { save, duplicate: true, masteryGain: 0, tokenGain: 0 };
    return {
      save: { ...save, ownedSkins: [...save.ownedSkins, itemId], newItems: addUnique(save.newItems, itemId) },
      duplicate: false, masteryGain: 0, tokenGain: 0,
    };
  }
  const w = getWeapon(itemId);
  if (!w) return { save, duplicate: false, masteryGain: 0, tokenGain: 0 };
  if (!save.ownedWeapons.includes(itemId)) {
    return {
      save: { ...save, ownedWeapons: [...save.ownedWeapons, itemId], newItems: addUnique(save.newItems, itemId) },
      duplicate: false, masteryGain: 0, tokenGain: 0,
    };
  }
  const gain = MASTERY_POINTS[w.rarity];
  const before = save.mastery[itemId] ?? 0;
  const after = Math.min(MASTERY_MAX, before + gain);
  const masteryGain = Math.max(0, after - before);
  const tokenGain = masteryGain * DUPLICATE_TOKEN_RATE + (gain - masteryGain) * MASTERED_TOKEN_RATE;
  return {
    save: withOverflowXp({ ...save, mastery: { ...save.mastery, [itemId]: Math.max(before, after) }, tokens: save.tokens + tokenGain }, itemId, gain - masteryGain),
    duplicate: true, masteryGain, tokenGain,
  };
}

/**
 * Grant mastery points to an owned weapon outside a chest (mastery trials). Points past the cap convert
 * at MASTERED_TOKEN_RATE, exactly like a mastered duplicate. Unowned or unknown weapons get nothing.
 */
export function addMastery(save: SaveState, weaponId: string, points: number): { save: SaveState; masteryGain: number; tokenGain: number } {
  if (!getWeapon(weaponId) || !save.ownedWeapons.includes(weaponId) || points <= 0) return { save, masteryGain: 0, tokenGain: 0 };
  const before = save.mastery[weaponId] ?? 0;
  const after = Math.min(MASTERY_MAX, before + points);
  const masteryGain = Math.max(0, after - before);
  const tokenGain = (points - masteryGain) * MASTERED_TOKEN_RATE;
  return { save: withOverflowXp({ ...save, mastery: { ...save.mastery, [weaponId]: Math.max(before, after) }, tokens: save.tokens + tokenGain }, weaponId, points - masteryGain), masteryGain, tokenGain };
}

/** Points past the legacy cap (30) still feed the Mastery rank ladder (masteryExtra), on top of the token conversion. */
function withOverflowXp(save: SaveState, weaponId: string, overflow: number): SaveState {
  if (overflow <= 0) return save;
  const cur = save.masteryExtra?.[weaponId] ?? 0;
  const next = Math.min(MASTERY_XP_CAP - MASTERY_MAX, cur + overflow);
  return next > cur ? { ...save, masteryExtra: { ...(save.masteryExtra ?? {}), [weaponId]: next } } : save;
}

function addUnique(list: readonly string[], id: string): string[] {
  return list.includes(id) ? [...list] : [...list, id];
}

/** Default deterministic seed for the next chest opening. */
export function chestSeed(save: Pick<SaveState, 'rngSeed' | 'nextTx'>): number {
  return mixSeed(save.rngSeed, save.nextTx);
}

export interface OpenResult {
  save: SaveState;
  outcome: ChestOutcome | null;
  /** true when the returned outcome is a previously committed pending reveal (no new roll). */
  resumed: boolean;
  /** player-level XP paid for opening (absent on a resumed reveal) */
  xp?: XpSummary;
  error?: 'no_such_chest' | 'empty_pool';
}

/**
 * Atomic chest opening. Consumes the chest, rolls, applies award/duplicate conversion and pity,
 * assigns txId from save.nextTx, sets pendingReveal. Returns a new save object.
 */
export function openChest(save: SaveState, chestId: string, seed: number = chestSeed(save)): OpenResult {
  if (save.pendingReveal) return { save, outcome: save.pendingReveal, resumed: true };
  const chest = save.chests.find((c) => c.id === chestId);
  if (!chest) return { save, outcome: null, resumed: false, error: 'no_such_chest' };

  const txId = `tx${save.nextTx}`;
  let itemId: string;
  let rarity: Rarity;
  let guaranteed = false;
  let pityAfter = save.pity;
  let mythicPity = save.mythicPity;
  const vault = isVault(chest);

  if (chest.tutorial) {
    itemId = chest.tutorial;
    rarity = itemRarity(itemId) ?? 'rare';
    guaranteed = true;
  } else {
    const t = tiers(eligibleItems(save, poolOf(chest)));
    const rw = effectiveRarityWeights(save, t, !!chest.epicPlus, vault);
    const rng = createPrng(seed);
    const roll = rng.next();
    let acc = 0;
    rarity = RARITIES.filter((r) => t[r].length > 0).slice(-1)[0];
    if (rarity === undefined) return { save, outcome: null, resumed: false, error: 'empty_pool' };
    for (const r of RARITIES) {
      if (!t[r].length || !rw[r]) continue;
      acc += rw[r];
      if (roll < acc) { rarity = r; break; }
    }
    if (!t[rarity].length) return { save, outcome: null, resumed: false, error: 'empty_pool' };
    const tier = t[rarity];
    itemId = tier[rng.int(tier.length)];
    if (vault) {
      guaranteed = mythicGuaranteed(save, t);
      // vaults run their own Mythic guarantee and never touch the Victory Chest counter
      mythicPity = rarity === 'mythic' ? 0 : (save.mythicPity ?? 0) + 1;
    } else {
      guaranteed = !!chest.epicPlus || save.pity >= PITY_LIMIT - 1;
      // a Mastery Epic+ chest is a gift: it never moves (or resets) the pity counter
      pityAfter = chest.epicPlus ? save.pity : isHigh(rarity) ? 0 : save.pity + 1;
    }
  }

  const base: SaveState = { ...save, chests: save.chests.filter((c) => c !== chest), nextTx: save.nextTx + 1, pity: pityAfter };
  if (mythicPity !== undefined) base.mythicPity = mythicPity;
  const consumed: SaveState = withChestOpened(base);
  const award = awardItem(consumed, itemId);
  const outcome: ChestOutcome = {
    txId,
    itemKind: itemKind(itemId) ?? 'weapon',
    itemId,
    rarity,
    guaranteed,
    tutorial: !!chest.tutorial,
    duplicate: award.duplicate,
    masteryGain: award.masteryGain,
    tokenGain: award.tokenGain,
    pityBefore: save.pity,
    pityAfter,
    ...(vault ? { chest: 'vault' as const } : {}),
  };
  // The rune slot is a roll of its own: it never changes the item, its odds or the guarantee counters.
  if (!chest.tutorial) {
    const rn = chestRune(award.save, vault ? 'vault' : chest.epicPlus ? 'epic' : 'normal', seed);
    if (rn.gain) { award.save = rn.save; outcome.rune = rn.gain; }
  }
  // Player-level XP for opening (the chest is consumed above, so a reload or a second call cannot pay twice).
  const xp = awardXp({ ...award.save, pendingReveal: outcome }, xpForChest());
  return { save: xp.save, outcome, resumed: false, xp: summaryOf(xp) };
}

/** Reveal finished (or skipped to the end): clear the pending outcome. */
export function acknowledgeReveal(save: SaveState): SaveState {
  return save.pendingReveal ? { ...save, pendingReveal: null } : save;
}

// ---------------- Token catalog ----------------

export interface CatalogEntry {
  id: string;
  kind: 'weapon' | 'skin';
  rarity: Rarity;
  price: number;
  region: number;
  owned: boolean;
  /** true when buy() would succeed right now (affordability included). */
  purchasable: boolean;
  reason?: 'owned' | 'region_locked' | 'hero_locked' | 'not_in_pool' | 'insufficient_tokens';
}

/** Permanent catalog of weapons and chest skins. Only discovered regions are purchasable. */
export function catalog(save: SaveState): CatalogEntry[] {
  const discovered = highestUnlockedChapter(save);
  const out: CatalogEntry[] = [];
  for (const w of WEAPONS) {
    if (w.fixedUnlock) continue; // milestone sidegrades are earned only at their fixed milestone, never sold
    const price = tokenPrice(w.id)!;
    const owned = save.ownedWeapons.includes(w.id);
    let reason: CatalogEntry['reason'];
    if (owned) reason = 'owned';
    else if (w.region > discovered) reason = 'region_locked';
    else if (w.signatureBoss !== undefined && !isMissionCleared(save, bossMissionId(w.signatureBoss))) reason = 'not_in_pool';

    else if (save.tokens < price) reason = 'insufficient_tokens';
    out.push({ id: w.id, kind: 'weapon', rarity: w.rarity, price, region: w.region, owned, purchasable: !reason, reason });
  }
  for (const s of SKINS) {
    if (s.source !== 'chest') continue;
    const price = tokenPrice(s.id)!;
    const owned = save.ownedSkins.includes(s.id);
    const region = s.region ?? 1;
    let reason: CatalogEntry['reason'];
    if (owned) reason = 'owned';
    else if (region > discovered) reason = 'region_locked';
    else if (!save.unlockedHeroes.includes(s.hero as HeroId)) reason = 'hero_locked';
    else if (save.tokens < price) reason = 'insufficient_tokens';
    out.push({ id: s.id, kind: 'skin', rarity: s.rarity, price, region, owned, purchasable: !reason, reason });
  }
  return out;
}

export function buy(save: SaveState, itemId: string): { save: SaveState; ok: boolean; error?: CatalogEntry['reason'] | 'unknown_item' } {
  const entry = catalog(save).find((e) => e.id === itemId);
  if (!entry) return { save, ok: false, error: 'unknown_item' };
  if (!entry.purchasable) return { save, ok: false, error: entry.reason };
  const paid: SaveState = { ...save, tokens: save.tokens - entry.price, nextTx: save.nextTx + 1 };
  return { save: awardItem(paid, itemId).save, ok: true };
}

// ---------------- Reveal reel (decorative neighbours) ----------------

/**
 * Card ids for the reveal reel. The committed item sits at `target`; every other card is an independent
 * draw from the disclosed per-item odds (`items`), so neighbouring cards show the real odds and are never
 * scripted near-misses (no rarity is placed next to the pointer on purpose). Deterministic per txId, so a
 * resumed or replayed reveal shows the same strip. There is deliberately no "avoid identical neighbours"
 * re-draw: re-drawing a card that matches the committed item would push the cards beside the pointer away
 * from the winning tier (a near-miss bias toward better rarities next to a common result).
 */
export function revealStrip(outcome: Pick<ChestOutcome, 'txId' | 'itemId'>, items: ReadonlyArray<{ id: string; chance: number }>, len = 30, target = 24): string[] {
  let x = 2166136261;
  for (let i = 0; i < outcome.txId.length; i++) { x ^= outcome.txId.charCodeAt(i); x = Math.imul(x, 16777619); }
  const rng = createPrng(x >>> 0);
  const list = items.length ? items : [{ id: outcome.itemId, chance: 1 }];
  const total = list.reduce((a, it) => a + it.chance, 0) || 1;
  const draw = () => { const r = rng.next() * total; let acc = 0; for (const it of list) { acc += it.chance; if (r < acc) return it.id; } return list[list.length - 1].id; };
  const ids: string[] = [];
  for (let i = 0; i < len; i++) {
    if (i === target) { ids.push(outcome.itemId); continue; }
    ids.push(draw());
  }
  return ids;
}
