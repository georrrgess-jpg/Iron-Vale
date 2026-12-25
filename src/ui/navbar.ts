/**
 * The one shared bottom navigation bar. It is built once, mounted beside the screens (never inside one),
 * and only updated: switching tabs changes classes, so focus, the icons' decoded SVG and the bar's
 * listeners survive every route change.
 *
 * States per tab:
 *  - default   icon + label
 * *  - selected  one gliding chamfered plate behind a lifted, filled icon, ember keel, bright label, aria-current=page (not colour only)
 *  - pressed   short compression (:active)
 *  - focus     explicit glacier ring (:focus-visible)
 *  - notify    a static dot, only for actionable unclaimed items, cleared when resolved
 */
import { h } from './dom';
import { NAV_ICONS, NAV_DEFS, type NavIcon } from './navicons';
import { store } from '../app/store';
import { sfx, buzz, unlockAudio } from '../game/audio';
import { claimableContracts } from '../core/contracts';
import type { SaveState } from '../core/types';
import { CHALLENGE_LIST, challengeUnlocked, challengeRecord } from './core_adapters';
import { levelClaimText } from './level_home';
import { forgeOpen, freshRunes } from '../core/runes';
import { markUnlocksSeen, settleOldSave, unlockRoad, type UnlockView } from '../core/unlocks';
import { svg, toast } from './dom';
import { ICONS } from './icons';

/**
 * Tab-level "seen" marks (UI-only, kept in localStorage). Visiting Armory clears its dot for the weapons new at
 * that moment while their per-card NEW badges stay; visiting Campaign clears the dot for challenges open then.
 */
const SEEN_KEY = 'ironvale.navSeen';
type Seen = { armory: string[]; campaign: string[] };
let seenCache: Seen | null = null;
function loadSeen(): Seen {
  if (seenCache) return seenCache;
  try { const v = JSON.parse(localStorage.getItem(SEEN_KEY) ?? 'null'); seenCache = { armory: v?.armory ?? [], campaign: v?.campaign ?? [] }; }
  catch { seenCache = { armory: [], campaign: [] }; }
  return seenCache;
}
function markSeen(tab: keyof Seen, ids: string[]): boolean {
  const s = loadSeen();
  const add = ids.filter((i) => !s[tab].includes(i));
  if (!add.length) return false;
  s[tab] = [...s[tab], ...add].slice(-200);
  try { localStorage.setItem(SEEN_KEY, JSON.stringify(s)); } catch { /* private mode: dots just clear for the session */ }
  return true;
}
const newWeaponIds = (s: SaveState) => s.newItems.filter((i) => s.ownedWeapons.includes(i));
const openChallengeIds = (s: SaveState) => CHALLENGE_LIST.filter((c) => challengeUnlocked(s, c.id) && !challengeRecord(s, c.id).cleared).map((c) => c.id);

export type Tab = 'home' | 'campaign' | 'armory' | 'heroes' | 'journal';
export const TABS: Array<{ id: Tab; label: string; icon: NavIcon }> = [
  { id: 'home', label: 'Home', icon: 'home' },
  { id: 'campaign', label: 'Campaign', icon: 'campaign' },
  { id: 'armory', label: 'Armory', icon: 'armory' },
  { id: 'heroes', label: 'Heroes', icon: 'heroes' },
  { id: 'journal', label: 'Journal', icon: 'journal' },
];

const levelText = (s: SaveState): string | null => { try { return levelClaimText(s); } catch { return null; } };

/** Actionable, unclaimed items per tab. A dot never marks something the player cannot act on. */
export function navDots(s: SaveState, seen: Seen = loadSeen()): Record<Tab, string | null> {
  const newWeapons = newWeaponIds(s).filter((i) => !seen.armory.includes(i)).length;
  const newRunes = forgeOpen(s) ? freshRunes(s).length : 0;
  let newChal = 0;
  try { newChal = openChallengeIds(s).filter((i) => !seen.campaign.includes(i)).length; } catch { newChal = 0; }
  const newHeroStuff = s.newItems.filter((i) => s.unlockedHeroes.includes(i as never) || s.ownedSkins.includes(i)).length;
  let claim = 0;
  try { claim = claimableContracts(s).length; } catch { claim = 0; }
  return {
    home: [s.chests.length ? `${s.chests.length} chest${s.chests.length > 1 ? 's' : ''} to open` : null, levelText(s)].filter(Boolean).join(', ') || null,
    campaign: newChal ? `${newChal} new Boss Challenge${newChal > 1 ? 's' : ''}` : null,
    armory: [newWeapons ? `${newWeapons} new weapon${newWeapons > 1 ? 's' : ''}` : null, newRunes ? `${newRunes} new rune${newRunes > 1 ? 's' : ''}` : null].filter(Boolean).join(', ') || null,
    heroes: newHeroStuff ? `${newHeroStuff} new` : null,
    journal: claim ? `${claim} reward${claim > 1 ? 's' : ''} to claim` : null,
  };
}

export interface NavBar {
  el: HTMLElement;
  /** Show the bar with `tab` selected, or hide it (null) for combat, rewards and pushed screens. */
  set(tab: Tab | null): void;
  refreshDots(): void;
  /** Re-read which tabs are open (Armory, Journal and Heroes open during chapter 1). */
  refreshLocks(): void;
}

export function createNavBar(go: (tab: Tab) => void): NavBar {
  const el = h('nav', { class: 'navbar hidden', 'aria-label': 'Main' });
  el.insertAdjacentHTML('afterbegin', NAV_DEFS);
  const list = h('div', { class: 'nav-row' });
  el.appendChild(list);
  // One indicator element glides between tabs (transform only); icons and labels are never rebuilt.
  const gem = h('span', { class: 'nav-gem snap', 'aria-hidden': 'true' });
  list.appendChild(gem);
  let active: Tab | null = null;
  let leaveTimer = 0;
  const btns = new Map<Tab, { b: HTMLButtonElement; dot: HTMLElement }>();
  // Tabs open one by one in the first missions (core/unlocks.ts). A closed tab stays in place, dim and with a small lock, so the bar
  // never changes its layout; a tap says when it opens. An open tab never looks closed, also before its small ceremony on Home has played.
  let locks = new Map<Tab, UnlockView>();
  let settled = false;
  const readLocks = () => {
    if (!settled && store.save) { settled = true; const n = settleOldSave(store.save); if (n !== store.save) store.set(n); }
    locks = new Map(unlockRoad(store.save).filter((u) => u.kind === 'menu' && (!u.open || !store.save.flags[`open:${u.id}`])).map((u) => [u.route!.tab as Tab, u]));
    for (const [id, { b }] of btns) b.classList.toggle('locked', !!locks.get(id) && !locks.get(id)!.open);
  };
  for (const t of TABS) {
    const ico = h('span', { class: 'nav-ico', 'aria-hidden': 'true' });
    ico.innerHTML = NAV_ICONS[t.icon];
    const dot = h('i', { class: 'nav-dot', hidden: true });
    const b = h('button', { class: 'nav-tab', type: 'button', 'data-tab': t.id }, ico, dot, h('span', { class: 'nav-lock', 'aria-hidden': 'true' }, svg(ICONS.lock)), h('span', { class: 'nav-label' }, t.label));
    b.addEventListener('click', () => {
      // Repeated taps on the active tab do nothing: no rebuild, no reload, no music restart.
      if (t.id === active) return;
      const lk = locks.get(t.id);
      if (lk && !lk.open) {
        unlockAudio(); sfx('invalid'); buzz(6);
        if (!store.reduced) ico.animate?.([{ transform: 'translateX(0)' }, { transform: 'translateX(-3px)' }, { transform: 'translateX(3px)' }, { transform: 'translateX(0)' }], { duration: 220 });
        toast(`${lk.name}: ${lk.when} to open`);
        return;
      }
      unlockAudio(); sfx('tab'); buzz(8);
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
    // Home shows one dot at a time beside its Rewards badge: the next thing to look at, not a row of alarms
    let shown = 0;
    for (const t of TABS) {
      const { b, dot } = btns.get(t.id)!;
      const lk = locks.get(t.id);
      const on = !!d[t.id] && t.id !== active && !lk;
      dot.hidden = !on || (active === 'home' && shown++ > 0);
      b.setAttribute('aria-label', lk && !lk.open ? `${t.label}, locked. ${lk.when} to open` : on ? `${t.label}, ${d[t.id]}` : t.label);
    }
  };
  const refreshLocks = () => { readLocks(); refreshDots(); };
  store.subscribe(refreshLocks);

  return {
    el,
    refreshDots,
    refreshLocks,
    set(tab) {
      const was = active;
      active = tab;
      // Leaving the tab roots (a pushed screen, a fight): the bar slides down instead of vanishing. It is hidden and
      // inert at once (class `hidden`), only its picture lingers for the 180 ms slide (css/motion.css).
      const visibleNow = !el.classList.contains('hidden');
      if (!tab && visibleNow) {
        el.classList.add('leaving');
        window.clearTimeout(leaveTimer);
        leaveTimer = window.setTimeout(() => el.classList.remove('leaving'), 190);
      } else if (tab) { el.classList.remove('leaving'); window.clearTimeout(leaveTimer); }
      el.classList.toggle('hidden', !tab);
      el.inert = !tab;
      if (tab) el.removeAttribute('aria-hidden'); else el.setAttribute('aria-hidden', 'true');
      if (tab) {
        // Glide only between two visible tabs; appearing from hidden snaps into place.
        gem.classList.toggle('snap', !was);
        el.style.setProperty('--nav-i', String(TABS.findIndex((t) => t.id === tab)));
      }
      for (const t of TABS) {
        const { b } = btns.get(t.id)!;
        const on = t.id === tab;
        b.classList.toggle('on', on);
        if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
      }
      // Viewing a tab clears its own dot for what is new right now (per-item NEW badges stay).
      const lk = tab ? locks.get(tab) : undefined;
      if (lk?.open) store.set(markUnlocksSeen(store.save, [lk.id])); // reached another way: no ceremony needed
      if (tab === 'armory' && markSeen('armory', newWeaponIds(store.save))) dots = null;
      if (tab === 'campaign' && markSeen('campaign', openChallengeIds(store.save))) dots = null;
      refreshLocks();
    },
  };
}
