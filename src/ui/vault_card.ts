/**
 * The Aurora Vault's presence outside the reveal (C3): a dedicated card for the Rewards hub with the vault art, how many
 * vaults the player holds, its odds, the Mythic guarantee meter, and where vaults come from (11 boss first clears and
 * Warden levels 20 / 40 / 60, each tracked). Plus the two small hooks Home's chest pill uses to show the vault icon with
 * an aurora shimmer when a vault waits.
 *
 * Numbers come only from the core: VAULT_WEIGHTS, MYTHIC_PITY_LIMIT, save.mythicPity and the grant flags
 * (`vault_<id>` set by grantVault for `vault_boss_c<n>` and `level_vault_<lv>`).
 */
import './css/vault_card.css';
import { h } from './dom';
import { sfx, buzz } from '../game/audio';
import { store } from '../app/store';
import { app, closeModal } from '../app/app';
import { chestArt, rarityGem } from './itemkit';
import { computeOdds, makeVault, MYTHIC_PITY_LIMIT, VAULT_WEIGHTS, type ChestOdds } from '../core/chest';
import { VAULT_LEVELS } from '../core/xp';
import { CHAPTERS } from '../core/content/campaign';
import type { SaveState } from '../core/types';

type Chest = SaveState['chests'][number];

/** The odds modal lives with the reveal screen (screens/rewards.ts), which hands it over here at load (no import cycle). */
let oddsOpener: ((o: ChestOdds) => void) | null = null;
export function setVaultOddsOpener(f: (o: ChestOdds) => void): void { oddsOpener = f; }
const oddsPct = (v: number) => (v * 100 >= 10 ? (v * 100).toFixed(0) : (v * 100).toFixed(1)).replace(/\.0$/, '') + '%';

/** Vaults waiting to be opened. */
export const heldVaults = (s: SaveState = store.save): Chest[] => s.chests.filter((c) => c.kind === 'vault');

/** Where vaults come from, with how many of each the player has already earned. */
export function vaultSources(s: SaveState = store.save): { bosses: number; bossTotal: number; levels: number; levelTotal: number; earned: number; total: number } {
  const f = s.flags ?? {};
  const bossTotal = CHAPTERS.length, levelTotal = VAULT_LEVELS.length;
  let bosses = 0, levels = 0;
  for (let c = 1; c <= bossTotal; c++) if (f[`vault_vault_boss_c${c}`]) bosses++;
  for (const lv of VAULT_LEVELS) if (f[`vault_level_vault_${lv}`]) levels++;
  return { bosses, bossTotal, levels, levelTotal, earned: bosses + levels, total: bossTotal + levelTotal };
}

/** Vaults left before the guaranteed Mythic (1 = the next vault is a Mythic). */
export const vaultsToMythic = (s: SaveState = store.save): number => Math.max(1, MYTHIC_PITY_LIMIT - (s.mythicPity ?? 0));

function openVault(id: string): void {
  sfx('ubVault'); buzz(12);
  closeModal();
  app.push('victory', { chestOnly: true, chestId: id });
}

function showOdds(): void {
  const s = store.save;
  const held = heldVaults(s)[0];
  oddsOpener?.(computeOdds(s, held ?? makeVault(s, 'vault_preview', Math.max(1, ...s.chests.map((c) => c.chapter), 1), 'preview')));
}

/** The Rewards hub card: vault art, count, odds, guarantee meter, sources and an Open button when one is held. */
export function vaultCard(): HTMLElement {
  const s = store.save;
  const held = heldVaults(s);
  const src = vaultSources(s);
  const left = vaultsToMythic(s);
  const pity = s.mythicPity ?? 0;
  const n = held.length;
  const art = h('span', { class: 'vc2-art' + (n ? ' live' : '') }, chestArt('vault', 76), n > 1 ? h('b', { class: 'vc2-count num' }, `×${n}`) : null);
  const meter = h('span', { class: 'vc2-meter', role: 'img', 'aria-label': `Mythic guarantee: ${pity} of ${MYTHIC_PITY_LIMIT - 1} vaults without one` },
    ...Array.from({ length: MYTHIC_PITY_LIMIT }, (_, i) => h('i', { class: i < pity ? 'on' : i === MYTHIC_PITY_LIMIT - 1 ? 'goal' : '' })));
  const odds = h('span', { class: 'vc2-odds' }, rarityGem('mythic'), h('b', null, `Mythic ${oddsPct(VAULT_WEIGHTS.mythic / 100)}`), h('em', null, `Legendary ${oddsPct(VAULT_WEIGHTS.legendary / 100)} • never Common`));
  const info = h('button', { class: 'vc2-info', type: 'button', 'aria-label': 'Aurora Vault odds' }, 'Odds');
  info.addEventListener('click', (e) => { e.stopPropagation(); sfx('tap'); showOdds(); });
  const head = h('div', { class: 'vc2-head' },
    h('span', { class: 'vc2-title' }, h('small', null, n ? `${n} waiting` : 'Premium chest'), h('b', null, 'Aurora Vault')), info);
  const body = h('div', { class: 'vc2-body' }, head, odds,
    h('span', { class: 'vc2-pity' }, h('small', null, left <= 1 ? 'Next vault: guaranteed Mythic' : `Mythic guaranteed within ${left} vaults`), meter),
    h('span', { class: 'vc2-src' }, `From boss first clears (${src.bosses}/${src.bossTotal}) and Warden levels ${VAULT_LEVELS.join(', ')} (${src.levels}/${src.levelTotal}).`));
  const card = h('div', { class: 'vc2' + (n ? ' ready' : ''), 'data-id': 'vault' }, art, body);
  if (n) {
    const open = h('button', { class: 'vc2-open', type: 'button' }, n > 1 ? `Open vault (${n})` : 'Open vault');
    open.addEventListener('click', () => openVault(held[0].id));
    card.append(open);
  }
  return card;
}

/** Home chest pill: the vault icon (aurora shimmer) when a vault waits, else null so the normal chest shows. */
export function vaultPillArt(size = 34): HTMLElement | null {
  if (!heldVaults().length) return null;
  const el = chestArt('vault', size, 'vc2-pill');
  return el;
}
/** Home chest pill sub-line when a vault waits ("Aurora Vault inside"), else null. */
export function vaultPillNote(): string | null {
  const n = heldVaults().length;
  if (!n) return null;
  return vaultsToMythic() <= 1 ? 'Vault: Mythic inside!' : n > 1 ? `${n} Aurora Vaults` : 'Aurora Vault inside';
}
