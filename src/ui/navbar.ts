/**
 * The one shared bottom navigation bar. It is built once, mounted beside the screens (never inside one),
 * and only updated: switching tabs changes classes, so focus, the icons' decoded SVG and the bar's
 * listeners survive every route change.
 *
 * States per tab:
 *  - default   icon + label
 *  - selected  raised plaque behind the icon, lifted 5 px, gold top notch, aria-current=page (not colour only)
 *  - pressed   short compression (:active)
 *  - focus     explicit gold ring (:focus-visible)
 *  - notify    a static dot, only for actionable unclaimed items, cleared when resolved
 */
import { h } from './dom';
import { NAV_ICONS, NAV_DEFS, type NavIcon } from './navicons';
import { store } from '../app/store';
import { sfx, buzz, unlockAudio } from '../game/audio';
import { claimableContracts } from '../core/contracts';
import type { SaveState } from '../core/types';

export type Tab = 'home' | 'campaign' | 'armory' | 'heroes' | 'journal';
export const TABS: Array<{ id: Tab; label: string; icon: NavIcon }> = [
  { id: 'home', label: 'Home', icon: 'home' },
  { id: 'campaign', label: 'Campaign', icon: 'campaign' },
  { id: 'armory', label: 'Armory', icon: 'armory' },
  { id: 'heroes', label: 'Heroes', icon: 'heroes' },
  { id: 'journal', label: 'Journal', icon: 'journal' },
];

/** Actionable, unclaimed items per tab. A dot never marks something the player cannot act on. */
export function navDots(s: SaveState): Record<Tab, string | null> {
  const newWeapons = s.newItems.filter((i) => s.ownedWeapons.includes(i)).length;
  const newHeroStuff = s.newItems.filter((i) => s.unlockedHeroes.includes(i as never) || s.ownedSkins.includes(i)).length;
  let claim = 0;
  try { claim = claimableContracts(s).length; } catch { claim = 0; }
  return {
    home: s.chests.length ? `${s.chests.length} chest${s.chests.length > 1 ? 's' : ''} to open` : null,
    campaign: null,
    armory: newWeapons ? `${newWeapons} new weapon${newWeapons > 1 ? 's' : ''}` : null,
    heroes: newHeroStuff ? `${newHeroStuff} new` : null,
    journal: claim ? `${claim} reward${claim > 1 ? 's' : ''} to claim` : null,
  };
}

export interface NavBar {
  el: HTMLElement;
  /** Show the bar with `tab` selected, or hide it (null) for combat, rewards and pushed screens. */
  set(tab: Tab | null): void;
  refreshDots(): void;
}

export function createNavBar(go: (tab: Tab) => void): NavBar {
  const el = h('nav', { class: 'navbar hidden', 'aria-label': 'Main' });
  el.insertAdjacentHTML('afterbegin', NAV_DEFS);
  const list = h('div', { class: 'nav-row' });
  el.appendChild(list);
  let active: Tab | null = null;
  const btns = new Map<Tab, { b: HTMLButtonElement; dot: HTMLElement }>();
  for (const t of TABS) {
    const ico = h('span', { class: 'nav-ico', 'aria-hidden': 'true' });
    ico.innerHTML = NAV_ICONS[t.icon];
    const dot = h('i', { class: 'nav-dot', hidden: true });
    const b = h('button', { class: 'nav-tab', type: 'button', 'data-tab': t.id },
      h('span', { class: 'nav-plaque', 'aria-hidden': 'true' }), ico, dot, h('span', { class: 'nav-label' }, t.label));
    b.addEventListener('click', () => {
      // Repeated taps on the active tab do nothing: no rebuild, no reload, no music restart.
      if (t.id === active) return;
      unlockAudio(); sfx('tap'); buzz(8);
      go(t.id);
    });
    btns.set(t.id, { b, dot });
    list.appendChild(b);
  }

  // Dots are recomputed only when the save changes (claimable-contract scans are not free), not per switch.
  let dotsFor: SaveState | null = null;
  let dots: Record<Tab, string | null> | null = null;
  const refreshDots = () => {
    if (dotsFor !== store.save || !dots) { dots = navDots(store.save); dotsFor = store.save; }
    const d = dots;
    for (const t of TABS) {
      const { b, dot } = btns.get(t.id)!;
      const on = !!d[t.id] && t.id !== active;
      dot.hidden = !on;
      b.setAttribute('aria-label', on ? `${t.label}, ${d[t.id]}` : t.label);
    }
  };
  store.subscribe(refreshDots);

  return {
    el,
    refreshDots,
    set(tab) {
      const was = active;
      active = tab;
      el.classList.toggle('hidden', !tab);
      el.inert = !tab;
      if (tab) el.removeAttribute('aria-hidden'); else el.setAttribute('aria-hidden', 'true');
      for (const t of TABS) {
        const { b } = btns.get(t.id)!;
        const on = t.id === tab;
        b.classList.toggle('on', on);
        if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
        // The 120-180 ms selection accent plays only on a real change of tab.
        // (restarted without a forced reflow: the class is re-added on the next frame)
        if (on && was && was !== tab) { b.classList.remove('accent'); requestAnimationFrame(() => b.classList.add('accent')); }
        else if (!on) b.classList.remove('accent');
      }
      refreshDots();
    },
  };
}
