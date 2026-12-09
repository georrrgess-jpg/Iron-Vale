/**
 * Pure presentation rules for the battle and victory screens (no DOM), shared by combat.ts and
 * rewards.ts and unit-tested in tests/battle_fx.test.ts. The full event-to-feedback map lives in
 * docs/OVERHAUL_PLAN.md ("Battle effects map").
 */
import type { CombatEvent } from '../core/types';

export type PerkFx = 'lance' | 'maul' | 'warden_bank' | 'warden_use' | 'warden_expire';

/**
 * Which sidegrade feedback a perk event owns. The master-update sidegrades report `source: 'trait'`,
 * so the equipped weapon's trait plus the label decide; an explicit weapon-id source also counts.
 * Family perks (greatsword, twin, hammer, spear, bow) and older traits return null (ordinary perk label).
 */
export function perkFx(e: Extract<CombatEvent, { type: 'perk' }>, trait: string | undefined): PerkFx | null {
  const src = e.source as string;
  const label = e.label;
  if (src === 'bastion_lance' || (trait === 'lance_edge_break' && /edge/i.test(label))) return 'lance';
  if (src === 'keystone_maul' || (trait === 'maul_two_line_guard' && /bonus guard/i.test(label))) return 'maul';
  if (src === 'wardens_edge' || /warden/i.test(label)) {
    if (/expire/i.test(label)) return 'warden_expire';
    if (/next turn/i.test(label)) return 'warden_bank';
    return 'warden_use';
  }
  return null;
}

export interface FixedReward { kind: 'weapon' | 'skin' | 'hero'; id: string; duplicate: boolean; masteryGain: number; tokenGain: number }
export type LootEntry =
  | { kind: 'new'; item: 'weapon' | 'skin'; id: string }
  | { kind: 'hero'; id: string }
  | { kind: 'trophy'; id: string }
  | { kind: 'dup'; id: string; mastery: number }
  | { kind: 'tokens'; amount: number };

/**
 * Victory loot in order of significance: new items first (weapons before skins), heroes, trophies,
 * duplicate mastery, then routine currency last. Nothing is dropped.
 */
export function orderLoot(fixed: readonly FixedReward[], heroes: readonly string[], trophies: readonly string[], bountyTokens: number): LootEntry[] {
  const out: LootEntry[] = [];
  const items = fixed.filter((r) => r.kind !== 'hero');
  for (const r of items.filter((x) => !x.duplicate && x.kind === 'weapon')) out.push({ kind: 'new', item: 'weapon', id: r.id });
  for (const r of items.filter((x) => !x.duplicate && x.kind === 'skin')) out.push({ kind: 'new', item: 'skin', id: r.id });
  for (const h of heroes) out.push({ kind: 'hero', id: h });
  for (const t of trophies) out.push({ kind: 'trophy', id: t });
  for (const r of items.filter((x) => x.duplicate)) out.push({ kind: 'dup', id: r.id, mastery: r.masteryGain });
  if (bountyTokens > 0) out.push({ kind: 'tokens', amount: bountyTokens });
  return out;
}

export interface ContractLike { def: { id: string; title: string }; status: string; progress: number; runBest: number; target: number }
/**
 * Contract rows for the victory card: the chapter tasks this mission advanced (at most two), else the
 * nearest active task. `before` holds progress when the fight screen opened.
 */
export function contractRows<T extends ContractLike>(views: readonly T[], before: Readonly<Record<string, number>>): Array<{ view: T; have: number; added: number }> {
  const live = views.filter((v) => v.status !== 'locked');
  const val = (v: T) => Math.min(v.target, Math.max(v.progress, v.runBest));
  const moved = live.filter((v) => v.status !== 'claimed' && val(v) > Math.min(v.target, before[v.def.id] ?? 0));
  const pick = (moved.length ? moved : live.filter((v) => v.status === 'active').slice(0, 1)).slice(0, 2);
  return pick.map((view) => ({ view, have: val(view), added: Math.max(0, val(view) - Math.min(view.target, before[view.def.id] ?? val(view))) }));
}

/** Particle budget: at most this many decorative particles alive at once. */
export const MAX_PARTICLES = 24;
