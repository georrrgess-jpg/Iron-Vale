/**
 * IRONVALE — collection progress: what the player owns, and the one-time rewards for filling the Armory. Pure and immutable.
 *
 * Tracks: weapons owned, one per weapon family (own every weapon of it), skins, runes. A reached step is CLAIMED by the player
 * (`save.collection` holds the claimed ids), so an existing save opens with its earned steps ready to collect.
 */
import type { SaveState, WeaponFamily } from './types';
import { SKINS, WEAPONS, getSkin, getWeapon } from './content/items';
import { highestUnlockedChapter } from './content/campaign';
import { makeChest } from './chest';
import { RUNES, RUNE_WEIGHTS, RUNE_WEIGHTS_HIGH, forgeOpen, grantRuneOnce, ownedRunes, type RuneGain } from './runes';

export type CollectionReward = { kind: 'tokens'; amount: number } | { kind: 'rune'; high?: boolean } | { kind: 'epicChest' };
export interface CollectionStep { id: string; track: string; at: number; reward: CollectionReward }
export interface CollectionTrack {
  id: string; label: string; family?: WeaponFamily;
  have: number; all: number;
  steps: Array<CollectionStep & { reached: boolean; claimed: boolean }>;
  /** the step being worked on (null when every step is reached) */
  next: CollectionStep | null;
  claimable: number;
}

const T = (amount: number): CollectionReward => ({ kind: 'tokens', amount });
const RUNE: CollectionReward = { kind: 'rune' };
const HIGH: CollectionReward = { kind: 'rune', high: true };
export const FAMILY_SET_TOKENS = 60;
const FAMILY_TRACKS: ReadonlyArray<{ f: WeaponFamily; label: string }> = [
  { f: 'greatsword', label: 'Greatswords' }, { f: 'twin', label: 'Twin blades' }, { f: 'hammer', label: 'Hammers' }, { f: 'spear', label: 'Spears' }, { f: 'bow', label: 'Bows' },
];
const familySize = (f: WeaponFamily): number => WEAPONS.filter((w) => w.family === f).length;

const step = (track: string, at: number, reward: CollectionReward): CollectionStep => ({ id: `${track}.${at}`, track, at, reward });
export const COLLECTION_STEPS: readonly CollectionStep[] = [
  step('weapons', 5, T(25)), step('weapons', 10, RUNE), step('weapons', 15, T(50)), step('weapons', 20, HIGH), step('weapons', 25, T(80)), step('weapons', 30, { kind: 'epicChest' }), step('weapons', WEAPONS.length, T(200)),
  ...FAMILY_TRACKS.map((x) => step(`set_${x.f}`, familySize(x.f), T(FAMILY_SET_TOKENS))),
  step('skins', 5, T(25)), step('skins', 10, RUNE), step('skins', SKINS.length, T(120)),
  step('runes', 5, T(25)), step('runes', 10, T(50)), step('runes', 15, HIGH), step('runes', RUNES.length, T(200)),
];

function count(save: SaveState, track: string): { have: number; all: number } {
  if (track === 'skins') return { have: save.ownedSkins.filter((k) => !!getSkin(k)).length, all: SKINS.length };
  if (track === 'runes') return { have: ownedRunes(save).length, all: RUNES.length };
  const own = save.ownedWeapons.map((w) => getWeapon(w)).filter((w): w is NonNullable<typeof w> => !!w);
  if (track === 'weapons') return { have: own.length, all: WEAPONS.length };
  const f = track.slice(4) as WeaponFamily;
  return { have: own.filter((w) => w.family === f).length, all: familySize(f) };
}

export function collectionTracks(save: SaveState): CollectionTrack[] {
  const claimed = new Set(save.collection ?? []);
  const make = (id: string, label: string, family?: WeaponFamily): CollectionTrack => {
    const { have, all } = count(save, id);
    const steps = COLLECTION_STEPS.filter((s) => s.track === id).map((s) => ({ ...s, reached: have >= s.at, claimed: claimed.has(s.id) }));
    return { id, label, ...(family ? { family } : {}), have, all, steps, next: steps.find((s) => !s.reached) ?? null, claimable: steps.filter((s) => s.reached && !s.claimed).length };
  };
  return [
    make('weapons', 'Weapons'),
    ...(forgeOpen(save) ? [make('runes', 'Runes')] : []),
    make('skins', 'Skins'),
    ...FAMILY_TRACKS.map((x) => make(`set_${x.f}`, x.label, x.f)),
  ];
}
export const collectionClaimable = (save: SaveState): number => collectionTracks(save).reduce((n, t) => n + t.claimable, 0);

export interface CollectionClaim { step: CollectionStep; tokens: number; chestId?: string; rune?: RuneGain }
/** Claim one reached step. Idempotent: null when it is not reached or already claimed. */
export function claimCollection(save: SaveState, id: string): { save: SaveState; claim: CollectionClaim } | null {
  const st = COLLECTION_STEPS.find((x) => x.id === id);
  if (!st || (save.collection ?? []).includes(id) || count(save, st.track).have < st.at) return null;
  let s: SaveState = { ...save, collection: [...(save.collection ?? []), id] };
  const claim: CollectionClaim = { step: st, tokens: 0 };
  if (st.reward.kind === 'tokens') { claim.tokens = st.reward.amount; s = { ...s, tokens: s.tokens + st.reward.amount }; }
  else if (st.reward.kind === 'epicChest') {
    claim.chestId = `collection_${id}`;
    if (!s.chests.some((c) => c.id === claim.chestId)) s = { ...s, chests: [...s.chests, { ...makeChest(s, claim.chestId, Math.max(1, Math.min(10, highestUnlockedChapter(s))), 'collection'), epicPlus: true }] };
  } else {
    const g = grantRuneOnce(s, `col:${id}`, 'collection', { weights: st.reward.high ? RUNE_WEIGHTS_HIGH : RUNE_WEIGHTS });
    s = g.save;
    if (g.gain) claim.rune = g.gain;
  }
  return { save: s, claim };
}
