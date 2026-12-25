/**
 * Runes in the shell: paying what the campaign owes (a new clear, or the one-time starter gift for a save from before the Forge),
 * the "Forge is lit" and "rune found" notices, and the chip a result screen shows. Rules live in core/runes.ts.
 */
import { h } from './dom';
import { app } from '../app/app';
import { store } from '../app/store';
import { rewardToast } from './itemkit';
import { runeArt } from './rune_art';
import { forgeOpen, getRune, needsForgeIntro, syncRunes, type RuneGain } from '../core/runes';

const openForge = (): void => { if (app.topName !== 'forge') app.push('forge'); };

/** Notice for runes gained outside a chest: one rune by name, several as a count. Tapping it opens the Forge. */
export function runeToast(gains: readonly RuneGain[] | undefined, title = 'Rune found'): void {
  if (!gains?.length) return;
  const g = gains[gains.length - 1], r = getRune(g.id);
  if (!r) return;
  rewardToast(null, { title, text: gains.length > 1 ? `${gains.length} runes for the Forge` : g.isNew ? `${r.name}, ${r.rarity}` : `${r.name}, spare copy`,
    icon: runeArt(r.id, r.rarity, 40), ms: 3200, onTap: openForge });
}

/** Pay owed runes and, once, tell the player the Forge is open. Safe to call often; does nothing when nothing is owed. */
export function payRunes(tell = true): void {
  const before = store.save;
  const r = syncRunes(before);
  if (r.save !== before) store.set(r.save);
  if (!tell) return;
  if (needsForgeIntro(store.save) && !store.save.flags.forgeTold) {
    const n = Object.keys(store.save.runes?.own ?? {}).length;
    rewardToast(null, { title: 'The Forge is lit', text: n > 1 ? `${n} runes wait in the Armory` : 'Your first rune waits in the Armory', icon: runeArt('cinder', 'common', 40), ms: 4200, once: 'forgeTold', onTap: openForge });
  } else runeToast(r.gains);
}

/** Result-screen row for runes a win paid. */
export function runeRow(gains: readonly RuneGain[] | undefined): HTMLElement | null {
  if (!gains?.length) return null;
  const first = forgeOpen(store.save) && !store.save.runes?.intro;
  return h('div', { class: 'vs-sec vs-vault vs-runes', role: 'status' },
    h('span', { class: 'vs-rune-art' }, ...gains.slice(0, 2).map((g) => runeArt(g.id, g.rarity, 54))),
    h('span', { class: 'vs-vault-t' }, h('small', null, first ? 'The Forge is lit' : 'Rune found'), h('b', null, gains.length > 2 ? `${gains.length} runes` : gains.map((g) => getRune(g.id)?.name ?? '').join(', ')),
      h('em', null, first ? 'Socket it in the Armory' : gains.every((g) => g.isNew) ? 'New rune' : 'Spare copy: pays a hammer strike')));
}
