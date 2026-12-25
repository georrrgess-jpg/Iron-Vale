/**
 * Home, the hub: the equipped hero large on the lit plateau, who you are (level ring) and what you hold (tokens) along the top, ONE
 * Rewards entry on the stage, one card with the reason to play today, one Play card that says what is next and what it pays, and a
 * compact row of modes that fills up as they open. The pieces live in ui/hub.ts; this file owns the stage, the refresh and the
 * one-time notices.
 */
import { h } from '../dom';
import { register, app, openModal, closeModal } from '../../app/app';
import { store } from '../../app/store';
import { img } from '../../game/assets';
import { button, iconBtn, itemArt, openSettings, rarityTag, ribbon, compactNum } from '../components';
import { goalHooks, touchBoard } from '../goals';
import { vista } from './title';
import { welcomeBack } from '../level_home';
import { maybeCelebratePending } from '../levelup';
import { levelStatus } from '../../core/level';
import { getMission, chapterArt } from '../../core/content/campaign';
import { oddsModal } from './rewards';
import { getWeapon, itemName, itemRarity, getHero } from '../../core/content/items';
import { playMusic, sfx, buzz } from '../../game/audio';
import * as saveCore from '../../core/save';
import { flyToCounter } from '../itemkit';
import { idPlate, maybeAway, modesRow, playCard, playUnlocks, rewardsSpot, stampSeen, todayCard } from '../hub';
import { unlockOpen } from '../../core/unlocks';

export function mapKey(chapter: number): string {
  if (!img(`bg_map_c${chapter}`)) chapter = chapterArt(chapter).chapter; // Frostforge: chapter 11 borrows a painted map
  return img(`bg_map_c${chapter}`) ? `bg_map_c${chapter}` : 'bg_map_c1';
}

export function missionLabel(id: string): string {
  const m = getMission(id);
  return m ? `${m.chapter}-${m.index} · ${m.name}` : '';
}

goalHooks.odds = oddsModal;

register('home', () => {
  const el = h('div', { class: 'home-screen hub' });
  const v = vista();
  const air = h('div', { class: 'hub-air', 'aria-hidden': 'true' }, h('i', { class: 'ha-beam' }), h('i', { class: 'ha-pool' }),
    ...Array.from({ length: 10 }, (_, i) => h('i', { class: `ha-mote${i % 3 === 0 ? ' ember' : ''}`, style: { left: `${6 + ((i * 41) % 88)}%`, animationDelay: `${-i * 1.9}s`, animationDuration: `${9 + (i % 4) * 2.2}s` } })));
  const top = h('div', { class: 'home-top hub-top' });
  const idSlot = h('div', { class: 'hub-idslot' });
  const tools = h('div', { class: 'home-tools' });
  top.append(idSlot, tools);
  const heroTap = h('button', { class: 'hub-hero', type: 'button' });
  const plate = h('span', { class: 'hub-plate', 'aria-hidden': 'true' });
  const spot = h('div', { class: 'hub-spot' });
  const body = h('div', { class: 'home-body hub-body' });
  el.append(v.el, air, heroTap, plate, top, spot, body);
  let heroKey = '';
  let shownSave: unknown = null;
  let shownTokens: number | null = null;
  let shownLv: { level: number; progress: number } | null = null;
  let tick = 0;
  let tickers: Array<() => void> = [];
  let stopToday: (() => void) | null = null;
  let tokenNum: HTMLElement | null = null;
  let tokenChip: HTMLElement | null = null;
  let entered = false;

  /** The hero stands between the top bar and the cards: as large as that space allows. */
  const placeHero = (force = false) => {
    const lo = store.save.loadout;
    const box = el.getBoundingClientRect();
    if (!box.height) return;
    const foot = Math.round(body.getBoundingClientRect().top - box.top - 6);
    const ceil = Math.round(top.getBoundingClientRect().bottom - box.top);
    const key = `${lo.hero}|${lo.skin}|${lo.weapon}|${el.clientWidth}x${el.clientHeight}|${foot}`;
    if (!force && key === heroKey && v.hero) return;
    heroKey = key;
    // the plateau sits a little above the cards, so the feet stay visible
    const plateau = foot - Math.min(34, Math.max(16, (foot - ceil) * 0.075));
    v.layout(plateau);
    const height = Math.max(90, Math.min(430, (plateau - ceil - 8) / 1.02));
    v.placeHero(0.6, height);
    Object.assign(heroTap.style, { top: `${ceil + 4}px`, height: `${Math.max(60, plateau - ceil)}px` });
    el.style.setProperty('--foot', `${plateau}px`);
    el.style.setProperty('--stage', `${plateau - ceil}px`);
  };

  const rerender = () => { shownSave = store.save; render(); };
  const render = () => {
    const s = store.save;
    const w = getWeapon(s.loadout.weapon), hero = getHero(s.loadout.hero);
    tickers = [];
    stopToday?.(); stopToday = null;
    try {
      idSlot.replaceChildren(idPlate(shownLv ?? undefined));
      const ls = levelStatus(s);
      shownLv = { level: ls.level, progress: ls.progress };
    } catch { idSlot.replaceChildren(); /* a level surface never blocks Home */ }
    tokenNum = h('b', { class: 'num fx-num' }, compactNum(s.tokens));
    tokenChip = h('button', { class: 'home-tokens', type: 'button', 'data-fly': 'tokens', 'aria-label': `${s.tokens} tokens. Open the Armory to spend them` }, h('span', { class: 'coin' }), tokenNum);
    tokenChip.addEventListener('click', () => { if (!unlockOpen(store.save, 'armory')) { app.nav.el.querySelector<HTMLElement>('[data-tab="armory"]')?.click(); return; } sfx('tap'); buzz(8); app.reset('armory'); });
    tools.replaceChildren(tokenChip, iconBtn('gear', 'Settings', () => openSettings(rerender), 'round'));

    // the name plate under the hero: who fights and with what (tap the hero to change)
    const heroes = unlockOpen(s, 'heroes');
    heroTap.setAttribute('aria-label', `${hero?.name ?? 'Your hero'} with ${w?.name ?? 'a weapon'}.${heroes ? ' Change hero' : ''}`);
    heroTap.onclick = () => { if (!heroes) return; sfx('tap'); buzz(8); app.reset('heroes'); };
    plate.replaceChildren(h('b', null, hero?.name ?? ''), h('i'), h('span', { class: `r-${itemRarity(s.loadout.weapon) ?? 'common'}` }, w?.name ?? ''));

    const rewards = rewardsSpot(rerender);
    spot.replaceChildren(...(rewards ? [rewards.el] : []));
    if (rewards) tickers.push(rewards.update);

    const kids: Node[] = [];
    let today: ReturnType<typeof todayCard> = null;
    try { today = todayCard(rerender); } catch { today = null; }
    if (today) { stopToday = today.stop; kids.push(today.el); }
    kids.push(playCard().el);
    let modes: HTMLElement | null = null;
    try { modes = modesRow(); } catch { modes = null; }
    if (modes) kids.push(modes);
    body.replaceChildren(...kids);
    if (!entered) { entered = true; el.classList.add('arrive'); window.setTimeout(() => el.classList.remove('arrive'), 900); }
    requestAnimationFrame(() => placeHero());
  };

  /** Tokens earned since the last visit (a result screen, a daily gift) tick up and coins fly into the counter. */
  const settleTokens = () => {
    const now = store.save.tokens;
    if (tokenNum && tokenChip && shownTokens !== null && now > shownTokens && !store.reduced) {
      const from = shownTokens;
      const origin = { x: el.getBoundingClientRect().left + el.clientWidth / 2, y: el.getBoundingClientRect().top + el.clientHeight * 0.5 };
      tokenNum.textContent = compactNum(from);
      // the collect beat (ui/itemkit.ts): coins with a trail, counter bump + flash + count-up, ticks and the claim chime
      void flyToCounter(origin, 'tokens', now - from, { before: from, to: tokenChip });
    }
    shownTokens = now;
  };

  const onResize = () => placeHero(true);
  return {
    el,
    tab: 'home',
    onShow: () => {
      playMusic('home');
      // Warm return with an unchanged save keeps the built cards (no rebuild per tab switch).
      touchBoard();
      const fresh = shownSave !== store.save || !body.firstChild;
      const prevTokens = shownTokens;
      if (fresh) { shownSave = store.save; render(); } else requestAnimationFrame(() => placeHero());
      if (prevTokens !== null) { shownTokens = prevTokens; setTimeout(settleTokens, 350); } else shownTokens = store.save.tokens;
      window.clearInterval(tick);
      let n = 0;
      tick = window.setInterval(() => { tickers.forEach((f) => f()); if (++n % 30 === 0) stampSeen(); }, 1000);
      tickers.forEach((f) => f());
      window.addEventListener('resize', onResize);
      // A committed chest result that was never shown resumes its reveal.
      if (store.save.pendingReveal) setTimeout(() => app.push('reveal', { resume: true }), 250);
      else if (!showSaveNotice() && store.migrationNotice) showMigrationNotice();
      // a level-up earned in a flow that ended elsewhere (Belfry run, feats, an interrupted result) plays once here
      else if (maybeCelebratePending()) { /* celebration shown */ }
      else window.setTimeout(() => {
        if (app.topName !== 'home' || app.modalLayer) return;
        try { if (maybeAway(rerender)) return; void playUnlocks(el).then((played) => { if (!played) welcomeBack(null); }); } catch { /* optional moments */ }
      }, store.reduced ? 0 : 420);
    },
    onHide: () => { stopToday?.(); stopToday = null; shownSave = null; window.removeEventListener('resize', onResize); window.clearInterval(tick); },
  };
});

/**
 * One-time friendly panel when the save was damaged, restored from a backup, or comes from a newer build (G-10).
 * Written defensively: a core build without `consumeSaveNotice` simply shows nothing. Returns true when shown.
 */
function showSaveNotice(): boolean {
  const fn = (saveCore as { consumeSaveNotice?: () => { kind: string; title: string; message: string } | null }).consumeSaveNotice;
  if (typeof fn !== 'function' || app.modalLayer) return false;
  let n: { kind: string; title: string; message: string } | null = null;
  try { n = fn(); } catch { n = null; }
  if (!n) return false;
  const panel = h('div', { class: 'panel carry-panel save-notice' },
    ribbon(n.kind === 'future_version' ? 'Update needed' : n.kind === 'recovered_backup' ? 'Save restored' : 'Fresh start', true),
    h('h2', null, n.title),
    h('p', null, n.message),
    button('OK', 'gold wide', () => closeModal()));
  openModal(panel);
  return true;
}

/** One-time panel after a save upgrade (F-22): says what the update added, so a token jump is explained. */
function showMigrationNotice(): void {
  const n = store.migrationNotice;
  if (!n || app.modalLayer) return;
  // An upgrade that added nothing has nothing to announce: no "Welcome back" panel for an empty carry-over.
  if (n.tokens <= 0 && !n.items.length && !n.heroes.length) { store.dismissMigrationNotice(); return; }
  const lines: HTMLElement[] = [];
  if (n.tokens > 0) lines.push(h('li', null, h('span', { class: 'coin' }), h('span', null, `+${n.tokens} tokens (chapter bounties for bosses you already beat)`)));
  for (const id of n.items) lines.push(h('li', { class: `r-${itemRarity(id) ?? 'common'}` }, itemArt(id, 36), h('span', null, `${itemName(id)} added to your collection`)));
  for (const hero of n.heroes) lines.push(h('li', null, h('img', { src: img(`${hero}_idle`), alt: '' }), h('span', null, `${getHero(hero)?.name ?? hero} joins your party`)));
  const panel = h('div', { class: 'panel carry-panel' },
    ribbon('Welcome back', true),
    h('h2', null, 'Your progress carried over'),
    h('p', null, lines.length
      ? 'Everything you earned is still here. This update also gave you rewards you had already qualified for:'
      : 'Everything you earned is still here: heroes, gear, stars, chests and tokens.'),
    lines.length ? h('ul', { class: 'carry-list scroll-y' }, ...lines) : null,
    button('Continue', 'gold wide', () => closeModal()));
  openModal(panel, { onClose: () => store.dismissMigrationNotice() });
}

export { rarityTag, itemName };
