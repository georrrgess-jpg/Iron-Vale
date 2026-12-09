/**
 * Home pursuit strip: the one restrained progress line on Home. It shows the current pursuit with its
 * token progress and one next chapter contract; tapping it opens the journal (registered as 'journal').
 * Home imports `pursuitStrip()` and must not depend on its internals.
 */
import './css/progress.css';
import './screens/journal';
import { h } from './dom';
import { app } from '../app/app';
import { store } from '../app/store';
import { sfx, buzz } from '../game/audio';
import { itemArt } from './components';
import { pursuitInfo } from '../core/progression';
import { nextContract } from '../core/contracts';

function fill(el: HTMLElement): void {
  const s = store.save;
  const p = pursuitInfo(s);
  const c = nextContract(s);
  const pct = Math.round((p.owned ? 1 : p.tokenProgress) * 100);
  const goalLine = p.owned
    ? 'Owned. Choose a new goal'
    : p.unlockText
      ? p.unlockText
      : p.tokenPrice !== null
      ? (p.purchasable ? 'Ready to buy' : `${p.tokensHave} / ${p.tokenPrice} tokens`)
      : p.source;
  const contract = c
    ? c.status === 'complete'
      ? h('span', { class: 'ps-contract ready' }, h('b', null, 'Contract complete'), h('span', null, `${c.def.title}: claim reward`))
      : h('span', { class: 'ps-contract' }, h('b', null, c.def.title), h('span', { class: 'num' }, `${Math.max(c.progress, c.def.mode === 'single' ? c.runBest : 0)} / ${c.target}`))
    : h('span', { class: 'ps-contract' }, h('b', null, 'All contracts claimed'));
  el.replaceChildren(
    h('span', { class: `ps-art r-${p.rarity}` }, itemArt(p.itemId, 44)),
    h('span', { class: 'ps-main' },
      h('span', { class: 'ps-goal' }, h('small', null, p.chosen ? 'Goal' : 'Next goal'), h('b', null, p.name)),
      p.unlockText && !p.owned ? null
        : h('span', { class: 'ps-bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(pct) }, h('i', { style: { width: `${pct}%` } })),
      h('span', { class: 'ps-sub' }, goalLine)),
    contract,
  );
  el.setAttribute('aria-label', `Journal. Goal ${p.name}, ${goalLine}. ${c ? `Contract ${c.def.title}` : ''}`);
}

export function pursuitStrip(): HTMLElement {
  const el = h('button', { class: 'pursuit-strip', type: 'button' });
  el.addEventListener('click', () => {
    sfx('tap'); buzz(8);
    const c = nextContract(store.save);
    app.push('journal', { tab: c?.status === 'complete' ? 'contracts' : 'pursuit' });
  });
  fill(el);
  let seen = false;
  const off = store.subscribe(() => {
    if (el.isConnected) { seen = true; fill(el); } else if (seen) off();
  });
  return el;
}
