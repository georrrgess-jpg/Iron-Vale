/**
 * IRONVALE — weapons, heroes and skins.
 * Numbers are prototype starting values (brief §5, §6, §16); tune via scripts/simulate_economy.ts.
 *
 * Pool rules (implemented in chest.ts):
 *  - `region` = first chapter whose Victory Chest pool contains the item. A chapter-n chest pool is
 *    cumulative: every pool item with region <= n.
 *  - `signatureBoss` weapons are granted directly on that boss's first clear and only enter chest
 *    pools afterwards (Deathknell after the Bell Tyrant, brief §16).
 *  - Every regional pool contains >= 1 weapon per rarity tier because region 1 alone does
 *    (Gatekeeper / Wolffangs + Cindermaul / Ruin / Sunspear) and pools are cumulative.
 */
import type { HeroDef, HeroId, Rarity, SkinDef, WeaponDef } from '../types';
import { SKIN_TOKEN_PRICE, WEAPON_ATTACK, WEAPON_TOKEN_PRICE } from '../balance';

export interface WeaponContent extends WeaponDef {
  /** chapter whose boss awards this weapon directly; it joins chest pools only after that clear. */
  signatureBoss?: number;
  /**
   * Deterministic milestone weapon (master update sidegrades): granted only by this fixed milestone, never
   * in Victory Chests or the token catalog. `mission` = campaign first clear, `challenge` = Boss Challenge first clear.
   */
  fixedUnlock?: { mission?: string; challenge?: string; text: string };
}

export interface SkinContent extends SkinDef {
  /** chest skins only: first chapter pool containing the skin. */
  region?: number;
}

const WEAPON_DATA: readonly WeaponContent[] = [
  // ---- Region 1: Ashgate (brief §16 initial pool) ----
  {
    id: 'gatekeeper', name: 'Gatekeeper', family: 'greatsword', rarity: 'common', baseAttack: 10, region: 1,
    description: 'A clean steel greatsword. Clear two or more lines with one piece to double its armor break.',
  },
  {
    id: 'twin_fangs', name: 'Wolffangs', family: 'twin', rarity: 'rare', baseAttack: 10, region: 1,
    description: 'Hooked copper daggers. Clear on back-to-back placements: the 2nd and 3rd clears add +1 Attack each.',
  },
  {
    id: 'cindermaul', name: 'Cindermaul', family: 'hammer', rarity: 'rare', baseAttack: 11, region: 1,
    description: 'An ember-headed hammer. A non-clearing placement stores 1 charge (max 1); your next clear releases it for +1 Attack, once per tray.',
  },
  {
    id: 'riftbreaker', name: 'Ruin', family: 'greatsword', rarity: 'epic', baseAttack: 10, region: 1,
    trait: 'rift_triple_break',
    description: 'A split violet blade. Multi-line placements deal triple armor break instead of double.',
  },
  {
    id: 'bellbreaker', name: 'Deathknell', family: 'greatsword', rarity: 'epic', baseAttack: 10, region: 1,
    trait: 'bell_bonus_unit', signatureBoss: 1,
    description: 'Forged from the Tyrant\'s bell. Breaking armor adds +1 Attack once per turn.',
  },
  {
    id: 'dawnspike', name: 'Sunspear', family: 'spear', rarity: 'legendary', baseAttack: 10, region: 1,
    trait: 'dawn_perfect_heal',
    description: 'A sunburst spear. Clear a row and a column in one tray for +1 Attack; a Perfect Strike heals 2 HP.',
  },
  {
    id: 'wardens_edge', name: 'Warden\'s Edge', family: 'greatsword', rarity: 'rare', baseAttack: 9, region: 3,
    trait: 'warden_bank', fixedUnlock: { challenge: 'chal_anchor', text: 'First clear of the Double Tide Boss Challenge.' },
    description: 'A watch-captain\'s blade. Perfect guard: +1 Attack on your next clear (+2 if your clears gave 6+ guard).',
  },
  // ---- Region 2: Thorn Market ----
  {
    id: 'briarbow', name: 'Briarbow', family: 'bow', rarity: 'rare', baseAttack: 9, region: 2,
    description: 'A thorn-strung bow. Clear a line and leave 32+ cells empty for +1 Attack.',
  },
  {
    id: 'rosethorn_pike', name: 'Thorn', family: 'spear', rarity: 'epic', baseAttack: 11, region: 2,
    signatureBoss: 2,
    description: 'The Duchess\'s rose-twined pike. Clear a row and a column in one tray for +1 Attack.',
  },
  {
    id: 'bastion_lance', name: 'Rampart', family: 'spear', rarity: 'rare', baseAttack: 11, region: 2,
    trait: 'lance_edge_break', fixedUnlock: { mission: 'c2m4', text: 'First clear of 2-4 Bramble Alley.' },
    description: 'A rampart lance. A clear on an outer row or column adds +2 armor break, once per tray. No effect once armor is gone.',
  },
  // ---- Region 3: Saltgrave ----
  {
    id: 'harbor_hooks', name: 'Gaffs', family: 'twin', rarity: 'common', baseAttack: 9, region: 3,
    description: 'Salt-worn cargo hooks. Back-to-back clears add +1 Attack each.',
  },
  {
    id: 'anchorfall', name: 'Drowner', family: 'hammer', rarity: 'epic', baseAttack: 12, region: 3,
    signatureBoss: 3,
    description: 'Anchorjaw\'s anchor, rehafted. A non-clearing placement stores 1 charge; your next clear releases it for +1 Attack, once per tray.',
  },
  {
    id: 'keystone_maul', name: 'Keystone Maul', family: 'hammer', rarity: 'rare', baseAttack: 10, region: 3,
    trait: 'maul_two_line_guard', fixedUnlock: { mission: 'c3m4', text: 'First clear of 3-4 Brine Cellars.' },
    description: 'A keystone on an iron haft. Clear exactly 2 lines with one piece for +3 bonus guard this turn, once per tray. Stores no charge.',
  },
  // ---- Region 4: Lantern Marsh ----
  {
    id: 'wisplight', name: 'Wisp', family: 'bow', rarity: 'common', baseAttack: 9, region: 4,
    description: 'A marsh-reed bow with a glowing nock. Keep 32+ cells open after a clear for +1 Attack.',
  },
  {
    id: 'lantern_lance', name: 'Beacon', family: 'spear', rarity: 'epic', baseAttack: 11, region: 4,
    signatureBoss: 4,
    description: 'A lance that once fed the Lantern Eater. Row + column clears in one tray add +1 Attack.',
  },
  // ---- Region 5: Foundry ----
  {
    id: 'slagfangs', name: 'Slagbite', family: 'twin', rarity: 'rare', baseAttack: 10, region: 5,
    description: 'Twin blades quenched in slag. Chain clears for +1 Attack each.',
  },
  {
    id: 'kingsforge', name: 'Kingsforge', family: 'hammer', rarity: 'epic', baseAttack: 12, region: 5,
    signatureBoss: 5,
    description: 'The Furnace King\'s forging hammer. A non-clearing placement stores 1 charge; your next clear releases it for +1 Attack, once per tray.',
  },
  // ---- Region 6: Glass Peaks ----
  {
    id: 'glasswing', name: 'Mirage', family: 'bow', rarity: 'rare', baseAttack: 10, region: 6,
    description: 'A crystal bow. Keep the board open after a clear for +1 Attack.',
  },
  {
    id: 'mirrorbrand', name: 'Shatter', family: 'greatsword', rarity: 'epic', baseAttack: 11, region: 6,
    signatureBoss: 6,
    description: 'The Mirror Knight\'s blade. Multi-line placements double armor break.',
  },
  {
    id: 'skylark', name: 'Skylark', family: 'bow', rarity: 'legendary', baseAttack: 11, region: 6,
    description: 'A white-gold longbow trailing light. Keep 32+ cells open after a clear for +1 Attack.',
  },
  // ---- Region 7: Menagerie ----
  {
    id: 'tamers_pike', name: 'Tamer\'s Pike', family: 'spear', rarity: 'rare', baseAttack: 10, region: 7,
    description: 'A beast-tamer\'s hooked pike. Row + column clears in one tray add +1 Attack.',
  },
  {
    id: 'crownmaw_fangs', name: 'Gnashers', family: 'twin', rarity: 'epic', baseAttack: 11, region: 7,
    signatureBoss: 7,
    description: 'Two fangs pried from Crownmaw. Chain clears for +1 Attack each.',
  },
  // ---- Region 8: Stormbell ----
  {
    id: 'stormstring', name: 'Tempest', family: 'bow', rarity: 'rare', baseAttack: 10, region: 8,
    description: 'A bow strung with storm wire. Keep the board open after a clear for +1 Attack.',
  },
  {
    id: 'thunderpeal', name: 'Thunderpeal', family: 'hammer', rarity: 'epic', baseAttack: 12, region: 8,
    signatureBoss: 8,
    description: 'The Choir\'s great clapper. A non-clearing placement stores 1 charge; your next clear releases it for +1 Attack, once per tray.',
  },
  // ---- Region 9: Pale Court ----
  {
    id: 'courtly_pair', name: 'Silver Pair', family: 'twin', rarity: 'common', baseAttack: 10, region: 9,
    description: 'Matched dueling knives. Back-to-back clears add +1 Attack each.',
  },
  {
    id: 'queens_kiss', name: 'Queen\'s Kiss', family: 'twin', rarity: 'epic', baseAttack: 11, region: 9,
    signatureBoss: 9,
    description: 'The Queen of Knives\' favourite pair. Chain clears for +1 Attack each.',
  },
  // ---- Region 10: The Broken Crown ----
  {
    id: 'crownfall', name: 'Crownfall', family: 'greatsword', rarity: 'legendary', baseAttack: 12, region: 10,
    signatureBoss: 10,
    description: 'The Regent\'s shattered crown, forged into a blade. Multi-line placements double armor break.',
  },
  // ---- Frostforge update: eight new weapons, one or two arriving in most chapters from 4 on (art: in-place colour
  // grades of existing sprites, see ui/rig_data.ts WEAPON_ART). Attack follows the rarity step per family (balance.ts). ----
  {
    id: 'gloomhooks', name: 'Gloomhooks', family: 'twin', rarity: 'rare', baseAttack: 10, region: 4,
    description: 'Marsh-green hooks that drink lantern light. Chain clears on back-to-back placements for +1 Attack each.',
  },
  {
    id: 'frostbrand', name: 'Frostbrand', family: 'greatsword', rarity: 'rare', baseAttack: 11, region: 6,
    description: 'A glacier-blue greatsword. Clear two or more lines with one piece to double its armor break.',
  },
  {
    id: 'emberwing', name: 'Emberwing', family: 'bow', rarity: 'epic', baseAttack: 8, region: 7,
    trait: 'bell_bonus_unit',
    description: 'A bow that burns as it sings. Keep 32+ cells open after a clear for +1 Attack; breaking armor adds +1 Attack once per turn.',
  },
  {
    id: 'galeglaive', name: 'Galeglaive', family: 'spear', rarity: 'epic', baseAttack: 10, region: 8,
    trait: 'warden_bank',
    description: 'A storm glaive that stores the wind. Row + column clears add +1 Attack; a Perfect guard banks +1 Attack for your next clear (+2 after a strong guard).',
  },
  {
    id: 'hoarfrost_fangs', name: 'Hoarfrost Fangs', family: 'twin', rarity: 'legendary', baseAttack: 12, region: 9,
    trait: 'dawn_perfect_heal',
    description: 'Twin fangs of living ice. Chain clears for +1 Attack each; a Perfect Strike heals 2 HP.',
  },
  {
    id: 'starfall', name: 'Starfall', family: 'bow', rarity: 'mythic', baseAttack: 10, region: 10,
    trait: 'dawn_perfect_heal',
    description: 'A longbow strung with a falling star, crimson at one tip and aurora at the other. Keep 32+ cells open for +1 Attack; a Perfect Strike heals 2 HP.',
  },
  {
    id: 'auroracleave', name: 'Auroracleave', family: 'greatsword', rarity: 'mythic', baseAttack: 13, region: 6,
    trait: 'rift_triple_break',
    description: 'A blade cut from the northern lights. Multi-line placements deal triple armor break.',
  },
  // ---- Region 11: The Frostforge ----
  {
    id: 'rimeforge', name: 'Rimeforge', family: 'hammer', rarity: 'legendary', baseAttack: 9, region: 11,
    trait: 'bell_bonus_unit', signatureBoss: 11,
    description: 'The Rimeforged King\'s frozen hammer. A non-clearing placement stores 1 charge; your next clear releases it for +1 Attack, once per tray. Breaking armor adds +1 Attack once per turn.',
  },
];

/** Weapons with tuned attack values from balance.ts applied. */
export const WEAPONS: readonly WeaponContent[] = WEAPON_DATA.map((w) => (WEAPON_ATTACK[w.id] !== undefined ? { ...w, baseAttack: WEAPON_ATTACK[w.id] } : w));

export const HEROES: readonly HeroDef[] = [
  {
    id: 'garrick', name: 'Garrick', identity: 'Veteran human knight', unlockChapter: 0, maxHp: 120,
    ability: { id: 'brace', name: 'Brace', description: '+6 guard this turn, above the guard cap. 4-turn cooldown.' },
  },
  {
    id: 'bast', name: 'Bast', identity: 'Broad armored tortoise', unlockChapter: 1, maxHp: 120,
    ability: { id: 'shell', name: 'Shell', description: '+8 guard this turn, above the guard cap. 4-turn cooldown.' },
  },
  {
    id: 'kite', name: 'Kite', identity: 'Avian duelist with a long scarf', unlockChapter: 2, maxHp: 120,
    ability: { id: 'focus', name: 'Focus', description: 'Widen Strike and Guard windows by 40% this turn. 4-turn cooldown.' },
  },
  {
    id: 'vela', name: 'Vela', identity: 'Moth scout with lantern goggles', unlockChapter: 4, maxHp: 120,
    ability: { id: 'lantern', name: 'Lantern', description: 'Remove up to 2 occupied cells (no clear rewards). 4-turn cooldown.' },
  },
  {
    id: 'brann', name: 'Brann', identity: 'Boar guard with a chipped shield', unlockChapter: 6, maxHp: 120,
    ability: { id: 'ward', name: 'Ward', description: 'Cancel this attack\'s status effect; if it has none, take 35% less damage from it. 4-turn cooldown.' },
  },
  {
    id: 'nyx', name: 'Nyx', identity: 'Snow leopard exile', unlockChapter: 8, maxHp: 120,
    ability: { id: 'swap', name: 'Swap', description: 'Replace one unplaced piece with a 2-cell bar. 4-turn cooldown.' },
  },  {
    id: 'sable', name: 'Sable', identity: 'Ice-wolf warden of the Frostforge', unlockChapter: 3, maxHp: 120,
    ability: { id: 'rime', name: 'Rimelance', description: '+2 Attack and +2 armor break this turn. 4-turn cooldown.' },
  },
];

const SKIN_DATA: readonly SkinContent[] = [
  // Garrick (brief §16)
  { id: 'garrick_vanguard', hero: 'garrick', name: 'Vanguard', rarity: 'common', source: 'default', unlockText: 'Starting armor.' },
  { id: 'garrick_blackguard', hero: 'garrick', name: 'Blackguard', rarity: 'rare', source: 'milestone', unlockText: 'First clear of 1-4 Banner Walk.' },
  { id: 'garrick_kingsguard', hero: 'garrick', name: 'Paladin', rarity: 'epic', source: 'mastery', unlockText: 'Earn all 24 stars in Chapter 2.' },
  { id: 'garrick_wayfarer', hero: 'garrick', name: 'Wayfarer', rarity: 'rare', source: 'chest', region: 1, unlockText: 'Victory Chests from Ashgate onward, or 30 tokens.' },
  { id: 'garrick_duskguard', hero: 'garrick', name: 'Moonsworn', rarity: 'epic', source: 'chest', region: 1, unlockText: 'Victory Chests from Ashgate onward, or 60 tokens.' },
  // master update: earnable, never sold
  { id: 'garrick_lanternguard', hero: 'garrick', name: 'Sunsworn', rarity: 'rare', source: 'milestone', unlockText: 'Earn all 24 stars in Chapter 1.' },
  { id: 'garrick_ironbound', hero: 'garrick', name: 'Ironbound', rarity: 'epic', source: 'challenge', unlockText: 'Clear all three Boss Challenges.' },
  // Bast
  { id: 'bast_mossback', hero: 'bast', name: 'Mossback', rarity: 'common', source: 'default', unlockText: 'Unlocked with Bast.' },
  { id: 'bast_bronzeshell', hero: 'bast', name: 'Bronzeshell', rarity: 'rare', source: 'chest', region: 2, unlockText: 'Victory Chests from Thorn Market onward, or 30 tokens.' },
  // Kite
  { id: 'kite_scarlet', hero: 'kite', name: 'Redwing', rarity: 'common', source: 'default', unlockText: 'Unlocked with Kite.' },
  { id: 'kite_stormfeather', hero: 'kite', name: 'Stormwing', rarity: 'epic', source: 'chest', region: 3, unlockText: 'Victory Chests from Saltgrave onward, or 60 tokens.' },
  // Vela
  { id: 'vela_lamplighter', hero: 'vela', name: 'Lamplighter', rarity: 'common', source: 'default', unlockText: 'Unlocked with Vela.' },
  { id: 'vela_moonwing', hero: 'vela', name: 'Moonmoth', rarity: 'rare', source: 'chest', region: 5, unlockText: 'Victory Chests from Foundry onward, or 30 tokens.' },
  // Brann
  { id: 'brann_tusker', hero: 'brann', name: 'Tusker', rarity: 'common', source: 'default', unlockText: 'Unlocked with Brann.' },
  { id: 'brann_ironbristle', hero: 'brann', name: 'Ironhide', rarity: 'epic', source: 'chest', region: 7, unlockText: 'Victory Chests from Menagerie onward, or 60 tokens.' },
  // Nyx
  { id: 'nyx_frostcoat', hero: 'nyx', name: 'Snowpelt', rarity: 'common', source: 'default', unlockText: 'Unlocked with Nyx.' },
  { id: 'nyx_ashen_exile', hero: 'nyx', name: 'Exile', rarity: 'rare', source: 'chest', region: 9, unlockText: 'Victory Chests from Pale Court onward, or 30 tokens.' },
  // Sable (Frostforge update): code-drawn art, src/ui/hero_art_sable.ts
  { id: 'sable_rimeguard', hero: 'sable', name: 'Rimeguard', rarity: 'common', source: 'default', unlockText: 'Unlocked with Sable.' },
];

/** Skins with their catalog price (balance.ts) attached to chest skins. */
export const SKINS: readonly SkinContent[] = SKIN_DATA.map((s) =>
  (s.source === 'chest' && SKIN_TOKEN_PRICE[s.id] !== undefined ? { ...s, tokenPrice: SKIN_TOKEN_PRICE[s.id] } : s));

/** Boss crests: cosmetic Boss Challenge mastery rewards (journal and optional profile decoration). */
export interface CrestDef {
  id: string;
  name: string;
  /** boss whose challenge awards it */
  boss: string;
  challengeId: string;
  unlockText: string;
}

export const CRESTS: readonly CrestDef[] = [
  { id: 'crest_bell', name: 'Tollkeeper', boss: 'Bell Tyrant', challengeId: 'chal_bell', unlockText: 'Bell Tyrant challenge: cancel 2 Great Tolls in one winning run.' },
  { id: 'crest_briar', name: 'Thornwarden', boss: 'Thornmother', challengeId: 'chal_briar', unlockText: 'Thornmother challenge: make 3 cross clears in one winning run.' },
  { id: 'crest_anchor', name: 'Tidecaller', boss: 'Anchorjaw', challengeId: 'chal_anchor', unlockText: 'Anchorjaw challenge: make 15 Good or Perfect guards in one winning run.' },
];
const crestById = new Map(CRESTS.map((c) => [c.id, c]));
export function getCrest(id: string): CrestDef | undefined {
  return crestById.get(id);
}

/** Token catalog weapon prices by rarity (brief §16); the numbers live in balance.ts. */
export { WEAPON_TOKEN_PRICE };

export const DEFAULT_SKIN: Record<HeroId, string> = {
  garrick: 'garrick_vanguard',
  bast: 'bast_mossback',
  kite: 'kite_scarlet',
  vela: 'vela_lamplighter',
  brann: 'brann_tusker',
  nyx: 'nyx_frostcoat',
  sable: 'sable_rimeguard',
};

const weaponById = new Map(WEAPONS.map((w) => [w.id, w]));
const skinById = new Map(SKINS.map((s) => [s.id, s]));
const heroById = new Map(HEROES.map((h) => [h.id, h]));

export function getWeapon(id: string): WeaponContent | undefined {
  return weaponById.get(id);
}
export function getSkin(id: string): SkinContent | undefined {
  return skinById.get(id);
}
export function getHero(id: string): HeroDef | undefined {
  return heroById.get(id as HeroId);
}
export function itemKind(id: string): 'weapon' | 'skin' | null {
  return weaponById.has(id) ? 'weapon' : skinById.has(id) ? 'skin' : null;
}
export function itemRarity(id: string): Rarity | null {
  return weaponById.get(id)?.rarity ?? skinById.get(id)?.rarity ?? null;
}
export function itemName(id: string): string {
  return weaponById.get(id)?.name ?? skinById.get(id)?.name ?? heroById.get(id as HeroId)?.name ?? id;
}
/** Token price for a catalog item, or null if not sold (milestone/mastery/default skins). */
export function tokenPrice(id: string): number | null {
  const w = weaponById.get(id);
  if (w) return w.fixedUnlock ? null : WEAPON_TOKEN_PRICE[w.rarity];
  const s = skinById.get(id);
  return s?.source === 'chest' && SKIN_TOKEN_PRICE[s.id] !== undefined ? SKIN_TOKEN_PRICE[s.id] : null;
}
/** Hero unlocked by clearing chapter n (0 = none). */
export function heroUnlockedByChapter(chapter: number): HeroId | null {
  return HEROES.find((h) => h.unlockChapter === chapter && chapter > 0)?.id ?? null;
}
