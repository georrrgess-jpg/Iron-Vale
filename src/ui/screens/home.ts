/**
 * Home: the equipped hero on the title vista, one next mission, the main Play action, one current pursuit
 * (the progression workstream's pursuit strip), and a chest button only when a chest is waiting.
 * The hero stands on the painted plateau, which is lifted to meet the top of the action column, so the
 * column never covers the figure on short screens.
 */
import { h } from '../dom';
import { register, app, openModal, closeModal } from '../../app/app';
import { store } from '../../app/store';
import { img } from '../../game/assets';
import { button, iconBtn, itemArt, openSettings, rarityTag, ribbon, compactNum, countUp, flyTo, stagger } from '../components';
import { dailyButton, freeChestPill, milestonePill, nextUnlockHint, openDaily } from '../retention';
import { vista } from './title';
import { bodyThumb } from './preview';
import { pursuitStrip } from '../journal';
import { getMission, CHAPTERS } from '../../core/content/campaign';
import { homeMission, missionRewardPreview } from '../../core/progression';
import { oddsPct } from './rewards';
import { getWeapon, itemName, itemRarity, getHero } from '../../core/content/items';
import { playMusic, sfx, buzz } from '../../game/audio';

export function mapKey(chapter: number): string {
  return img(`bg_map_c${chapter}`) ? `bg_map_c${chapter}` : 'bg_map_c1';
}

export function missionLabel(id: string): string {
  const m = getMission(id);
  return m ? `${m.chapter}-${m.index} · ${m.name}` : '';
}

register('home', () => {
  const el = h('div', { class: 'home-screen' });
  const v = vista();
  const top = h('div', { class: 'home-top' });
  const logo = h('img', { class: 'logo small', src: img('logo'), alt: 'Ironvale' });
  const body = h('div', { class: 'home-body' });
  el.append(v.el, top, logo, body);
  let heroKey = '';
  let shownSave: unknown = null;
  let shownTokens: number | null = null;
  let tick = 0;
  let tickers: Array<() => void> = [];
  let tokenNum: HTMLElement | null = null;
  let tokenChip: HTMLElement | null = null;

  const placeHero = (force = false) => {
    const lo = store.save.loadout;
    const key = `${lo.hero}|${lo.skin}|${lo.weapon}|${el.clientWidth}x${el.clientHeight}`;
    if (!force && key === heroKey && v.hero) return;
    heroKey = key;
    const elTop = el.getBoundingClientRect().top;
    const foot = body.getBoundingClientRect().top - elTop + 10;
    const ceiling = Math.max(top.getBoundingClientRect().bottom, logo.getBoundingClientRect().bottom) - elTop;
    v.layout(foot);
    // Leave a little sky between the logo and the helmet plume.
    v.placeHero(0.27, Math.max(80, (foot - ceiling - 6) / 1.04));
  };

  const render = () => {
    const s = store.save;
    const lo = s.loadout;
    const w = getWeapon(lo.weapon);
    // Player plate: hero portrait medallion (with the profile crest as a small badge) + hero and weapon names.
    const crestSrc = s.profileCrest ? img(s.profileCrest) : '';
    const avatar = h('span', { class: 'hm-avatar', 'aria-hidden': 'true' }, h('img', { src: img(bodyThumb(lo.hero, lo.skin)), alt: '' }),
      crestSrc ? h('img', { class: 'hm-crest', src: crestSrc, alt: '' }) : null);
    const equip = h('button', { class: 'equip-chip', type: 'button', 'aria-label': `Equipped: ${getHero(lo.hero)?.name ?? ''} with ${w?.name ?? ''}. Change hero`, onclick: () => app.reset('heroes') },
      avatar, h('span', { class: 'hm-names' }, h('b', null, getHero(lo.hero)?.name ?? ''), h('span', null, w ? w.name : '')));
    tickers = [];
    // Currency counter (landing spot for coin fly-ins), the daily-gift button, the short-screen free-chest circle and Settings.
    tokenNum = h('b', { class: 'num fx-num' }, compactNum(s.tokens));
    tokenChip = h('button', { class: 'home-tokens', type: 'button', 'data-fly': 'tokens', 'aria-label': `${s.tokens} tokens. Open the Armory to spend them` }, h('span', { class: 'coin' }), tokenNum);
    tokenChip.addEventListener('click', () => { sfx('tap'); buzz(8); app.reset('armory'); });
    const daily = dailyButton();
    const free = freeChestPill();
    if (daily) tickers.push(daily.update);
    if (free) tickers.push(free.update);
    top.replaceChildren(h('div', { class: 'home-id' }, equip),
      h('div', { class: 'home-tools' }, tokenChip, daily?.el, free?.circle, iconBtn('gear', 'Settings', () => openSettings(), 'round')));

    // The card always shows the mission Play/Resume will open: the encounter in progress first (F-09).
    const missionId = homeMission(s);
    const m = getMission(missionId)!;
    const ch = CHAPTERS[m.chapter - 1];
    const resuming = !!s.activeEncounter && !s.activeEncounter.practice && s.activeEncounter.missionId === missionId;
    const thumb = h('div', { class: 'thumb', style: { backgroundImage: `url(${img(mapKey(m.chapter))})` } });
    // Reward: a guaranteed item only when guaranteed, otherwise the chest with a real chance (F-12).
    const rp = missionRewardPreview(s, missionId);
    const loot = rp.kind === 'chest'
      ? h('div', { class: 'loot chest' }, h('img', { src: img('chest_closed'), alt: '' }))
      : h('div', { class: 'loot' }, itemArt(rp.itemId, 58));
    const oddsText = rp.kind === 'tutorial' ? h('span', { class: 'mc-odds' }, 'Guaranteed: ', h('b', null, itemName(rp.itemId)))
      : rp.kind === 'first_clear' ? h('span', { class: 'mc-odds' }, 'First clear: ', h('b', null, itemName(rp.itemId)))
        : h('span', { class: 'mc-odds' }, 'Chance at ', h('b', null, `${itemName(rp.itemId)} ${oddsPct(rp.chance ?? 0)}`));
    const fight = resuming && m.encounters.length > 1 ? ` • Fight ${s.activeEncounter!.encounterIndex + 1}/${m.encounters.length}` : '';
    const card = h('button', { class: 'mission-card panel', type: 'button', 'aria-label': `${resuming ? 'Mission in progress' : 'Next mission'}: ${ch.region}, ${missionLabel(missionId)}. Open campaign` },
      thumb,
      h('div', { class: 'mc-text' },
        h('div', { class: 'mc-region display' }, ch.region),
        h('span', { class: 'subribbon small' }, `${m.chapter}-${m.index} • ${m.name}${fight}`),
        oddsText),
      loot);
    card.addEventListener('click', () => app.reset('campaign'));

    const play = button(resuming ? 'Resume' : 'Play', 'big wide glow', () => {
      if (resuming) app.push('combat', { resume: true });
      else app.push('preview', { missionId });
    });

    play.classList.add('play-cta');
    const kids: Node[] = [card, play];
    // One row of quiet "something to do" pills under the one primary Play button.
    const pills: Node[] = [];
    if (s.chests.length > 0) {
      const chest = h('button', { class: 'pill-btn open-chest ready', type: 'button', 'aria-label': `Open chest, ${s.chests.length} waiting` },
        h('span', { class: 'fc-ring plain' }, h('img', { src: img('chest_closed'), alt: '' })),
        h('span', { class: 'pb-txt' }, h('small', null, 'Open chest'), h('b', { class: 'num' }, `×${s.chests.length}`)), h('i', { class: 'rb-dot' }));
      chest.addEventListener('click', () => { sfx('tap'); buzz(8); app.push('victory', { chestOnly: true }); });
      pills.push(chest);
    }
    if (free) pills.push(free.el);
    const ms = milestonePill();
    if (ms) pills.push(ms);
    if (pills.length) kids.push(h('div', { class: 'home-pills', 'data-n': String(pills.length) }, ...pills));
    const hint = nextUnlockHint();
    if (hint) kids.push(hint);
    let strip: HTMLElement | null = null;
    try { strip = pursuitStrip(); } catch { strip = null; }
    if (strip) kids.push(h('div', { class: 'home-pursuit' }, strip));
    body.replaceChildren(...kids);
    stagger(body, { cap: 6 });
    requestAnimationFrame(() => placeHero());
  };

  /** Tokens earned since the last visit (a result screen, a daily gift) tick up and coins fly into the counter. */
  const settleTokens = () => {
    const now = store.save.tokens;
    if (tokenNum && tokenChip && shownTokens !== null && now > shownTokens && !store.reduced) {
      const from = shownTokens;
      const origin = { x: el.getBoundingClientRect().left + el.clientWidth / 2, y: el.getBoundingClientRect().top + el.clientHeight * 0.5 };
      const num = tokenNum;
      void flyTo(origin, tokenChip, 'coin', { count: Math.min(8, 3 + Math.floor((now - from) / 25)) });
      countUp(num, from, now, 900, { format: (n) => compactNum(Math.round(n)) });
    }
    shownTokens = now;
  };

  const onResize = () => placeHero(true);
  return {
    el,
    tab: 'home',
    onShow: () => {
      playMusic('home');
      // Warm return with an unchanged save keeps the built card and strip (no rebuild per tab switch).
      const fresh = shownSave !== store.save || !body.firstChild;
      const prevTokens = shownTokens;
      if (fresh) { shownSave = store.save; render(); }
      if (prevTokens !== null) { shownTokens = prevTokens; setTimeout(settleTokens, 350); } else shownTokens = store.save.tokens;
      window.clearInterval(tick);
      tick = window.setInterval(() => tickers.forEach((f) => f()), 1000);
      tickers.forEach((f) => f());
      window.addEventListener('resize', onResize);
      // A committed chest result that was never shown resumes its reveal.
      if (store.save.pendingReveal) setTimeout(() => app.push('reveal', { resume: true }), 250);
      else if (store.migrationNotice) showMigrationNotice();
    },
    onHide: () => { window.removeEventListener('resize', onResize); window.clearInterval(tick); },
  };
});

/** One-time panel after a save upgrade (F-22): says what the update added, so a token jump is explained. */
function showMigrationNotice(): void {
  const n = store.migrationNotice;
  if (!n || app.modalLayer) return;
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
