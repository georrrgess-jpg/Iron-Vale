/**
 * Home pursuit strip: the one restrained progress line on Home. It shows the three shared pursuit tiers
 * from `pursuitTiers(save)` (next / chapter / collection) as one compact row; tapping it opens the
 * Journal tab, which holds the detail. Home imports `pursuitStrip()` and must not depend on its internals.
 */
import './css/progress.css';
import './screens/journal';
import { h } from './dom';
import { app } from '../app/app';
import { store } from '../app/store';
import { sfx, buzz } from '../game/audio';
import { pursuitTiers, type Goal } from './core_adapters';

/** Tier names shared with the Journal's Pursuit tab. */
export const TIER_LABEL = { short: 'Next', chapter: 'This chapter', long: 'Collection' } as const;
const LABEL = TIER_LABEL;
const label = (k: keyof typeof LABEL, g: Goal) => g.tier ?? LABEL[k];
/** "5 / 24 stars" when core names the unit. */
export const goalCount = (g: Goal) => `${g.progress[0]} / ${g.progress[1]}${g.unit ? ` ${g.unit}` : ''}`;

function tier(k: keyof typeof LABEL, g: Goal): HTMLElement {
  const [n, of] = g.progress;
  const pct = of > 0 ? Math.round(Math.min(1, n / of) * 100) : 0;
  const ready = g.action?.label === 'Claim';
  return h('span', { class: `tier t-${k}` + (ready ? ' ready' : '') },
    h('small', null, ready ? 'Ready' : label(k, g)),
    h('b', null, g.title),
    g.reward ? h('span', { class: 'tier-reward' }, h('i', { 'aria-hidden': 'true' }, '\u2192 '), g.reward) : null,
    h('span', { class: 'tier-bar', 'aria-hidden': 'true' }, h('i', { style: { width: `${pct}%` } })),
    h('span', { class: 'tier-num num' }, goalCount(g)));
}

function fill(el: HTMLElement): void {
  const t = pursuitTiers(store.save);
  el.replaceChildren(tier('short', t.short), tier('chapter', t.chapter), tier('long', t.long));
  const say = (k: keyof typeof LABEL, g: Goal) => `${label(k, g)}: ${g.title}, ${g.progress[0]} of ${g.progress[1]}${g.unit ? ` ${g.unit}` : ''}${g.reward ? `, earns ${g.reward}` : ''}`;
  el.setAttribute('aria-label', `Open journal. ${say('short', t.short)}. ${say('chapter', t.chapter)}. ${say('long', t.long)}.`);
}

export function pursuitStrip(): HTMLElement {
  const el = h('button', { class: 'tiers-strip', type: 'button' });
  el.addEventListener('click', () => {
    sfx('tap'); buzz(8);
    const t = pursuitTiers(store.save);
    app.reset('journal', { tab: t.short.action?.params?.tab ?? 'pursuit' });
  });
  fill(el);
  // Refill while on screen; drop the subscription once the strip is replaced (Home re-renders on show).
  let armed = false;
  requestAnimationFrame(() => { armed = true; });
  const off = store.subscribe(() => {
    if (el.isConnected) fill(el); else if (armed) off();
  });
  return el;
}
