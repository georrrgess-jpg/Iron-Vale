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
import { rewardsButton, chestPill } from '../retention';
import { goalHooks, goalsNow, nextUpCard, todayPill, touchBoard, claimAllPill, missionHook } from '../goals';
import { vista } from './title';
import { bodyThumb } from './preview';
import { levelStrip, welcomeBack } from '../level_home';
import { maybeCelebratePending } from '../levelup';
import { levelStatus } from '../../core/level';
import { profileFrame } from '../../core/xp';
import { getMission, CHAPTERS, chapterArt } from '../../core/content/campaign';
import { homeMission, missionRewardPreview } from '../../core/progression';
import { oddsModal } from './rewards';
import { getWeapon, itemName, itemRarity, getHero } from '../../core/content/items';
import { playMusic, sfx, buzz } from '../../game/audio';
import * as saveCore from '../../core/save';
import { flyToCounter } from '../itemkit';
import { chestEl } from '../chest_art';
import { emblem } from './league';
import { leagueUnlocked, leagueOf, rankOf, rankedLeft, activeLeagueFight, LEAGUE_NAME, LEAGUE_RANKED_PER_DAY } from '../../core/league';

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
  const el = h('div', { class: 'home-screen' });
  const v = vista();
  const top = h('div', { class: 'home-top' });
  const lvSlot = h('div', { class: 'home-lvslot' });
  let strip: ReturnType<typeof levelStrip> | null = null;
  let shownLv: { level: number; progress: number } | null = null;
  const logo = h('img', { class: 'logo small', src: img('logo'), alt: 'Ironvale' });
  const body = h('div', { class: 'home-body' });
  el.append(v.el, top, lvSlot, logo, body);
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
    const ceiling = Math.max(top.getBoundingClientRect().bottom, lvSlot.getBoundingClientRect().bottom, logo.getBoundingClientRect().bottom) - elTop;
    v.layout(foot);
    // Leave a little sky between the logo and the helmet plume.
    v.placeHero(0.27, Math.max(80, (foot - ceiling - 6) / 1.04));
  };

  const rerender = () => { shownSave = store.save; render(); };
  const render = () => {
    const s = store.save;
    const lo = s.loadout;
    const w = getWeapon(lo.weapon);
    // Player plate: hero portrait medallion (with the profile crest as a small badge) + hero and weapon names.
    const crestSrc = s.profileCrest ? img(s.profileCrest) : '';
    const avatar = h('span', { class: 'hm-avatar', 'aria-hidden': 'true', 'data-frame': profileFrame(s) ?? undefined }, h('img', { src: img(bodyThumb(lo.hero, lo.skin)), alt: '' }),
      crestSrc ? h('img', { class: 'hm-crest', src: crestSrc, alt: '' }) : null);
    const equip = h('button', { class: 'equip-chip', type: 'button', 'aria-label': `Equipped: ${getHero(lo.hero)?.name ?? ''} with ${w?.name ?? ''}. Change hero`, onclick: () => app.reset('heroes') },
      avatar, h('span', { class: 'hm-names' }, h('b', null, getHero(lo.hero)?.name ?? ''), h('span', null, w ? w.name : '')));
    tickers = [];
    // Currency counter (landing spot for coin fly-ins), ONE Rewards button (daily gift, free chest, milestones) and Settings.
    tokenNum = h('b', { class: 'num fx-num' }, compactNum(s.tokens));
    tokenChip = h('button', { class: 'home-tokens', type: 'button', 'data-fly': 'tokens', 'aria-label': `${s.tokens} tokens. Open the Armory to spend them` }, h('span', { class: 'coin' }), tokenNum);
    tokenChip.addEventListener('click', () => { sfx('tap'); buzz(8); app.reset('armory'); });
    const rewards = rewardsButton();
    if (rewards) tickers.push(rewards.update);
    top.replaceChildren(h('div', { class: 'home-id' }, equip),
      h('div', { class: 'home-tools' }, tokenChip, rewards?.el, iconBtn('gear', 'Settings', () => openSettings(), 'round')));
    // Player level: badge, XP to the next level, the next reward as the carrot, and a Claim gem when rewards wait.
    try {
      strip = levelStrip({ from: shownLv ?? undefined });
      lvSlot.replaceChildren(strip.el);
      const ls = levelStatus(s);
      shownLv = { level: ls.level, progress: ls.progress };
    } catch { strip = null; lvSlot.replaceChildren(); /* a level surface never blocks Home */ }

    // The card always shows the mission Play/Resume will open: the encounter in progress first (F-09).
    const missionId = homeMission(s);
    const m = getMission(missionId)!;
    const ch = CHAPTERS[m.chapter - 1];
    const resuming = !!s.activeEncounter && !s.activeEncounter.practice && s.activeEncounter.missionId === missionId;
    const thumb = h('div', { class: 'thumb', style: { backgroundImage: `url(${img(mapKey(m.chapter))})` } });
    // Reward: a guaranteed item only when guaranteed, otherwise the chest with a real chance (F-12).
    const rp = missionRewardPreview(s, missionId);
    const loot = rp.kind === 'chest'
      ? h('div', { class: 'loot chest' }, chestEl('victory', 54))
      : h('div', { class: 'loot' }, itemArt(rp.itemId, 58));
    // Lead with what a win is sure to pay (item or chest, XP, a level-up); chest odds live in the Odds sheet (critic P1-10).
    const hook = missionHook(missionId);
    const oddsText = h('span', { class: 'mc-odds' }, `${hook.lead}: `, h('b', null, hook.strong), ' • ', h('b', { class: 'num' }, `+${hook.xp} XP`),
      hook.levelUp ? h('em', { class: 'mc-lvup' }, ' • Level up') : null);
    const fight = resuming && m.encounters.length > 1 ? ` • Fight ${s.activeEncounter!.encounterIndex + 1}/${m.encounters.length}` : '';
    const card = h('button', { class: 'mission-card panel', type: 'button', 'aria-label': `${resuming ? 'Mission in progress' : 'Next mission'}: ${ch.region}, ${missionLabel(missionId)}. Open campaign` },
      thumb,
      h('div', { class: 'mc-text' },
        h('span', { class: 'mc-kicker' }, resuming ? 'In progress' : 'Next mission'),
        h('div', { class: 'mc-region display' }, ch.region),
        h('span', { class: 'subribbon small' }, `${m.chapter}-${m.index} • ${m.name}${fight}`),
        oddsText),
      loot);
    card.addEventListener('click', () => app.reset('campaign'));

    const play = button(resuming ? 'Resume' : 'Play', 'big wide gold glow', () => {
      if (resuming) app.push('combat', { resume: true });
      else app.push('preview', { missionId });
    });

    play.classList.add('play-cta');
    const kids: Node[] = [card, play];
    // ONE row under Play (critic A3/A4): the Proving Grounds card once it is open, and ONE reward action: 'Claim all' when anything
    // is claimable (daily gift, free chest, goals, levels, feats...), else 'Open chest' when chests wait. Everything else lives behind
    // the Rewards button in the top bar (its badge counts it). Before the league opens, the Today chip and one Next up card
    // (never a claim: Claim all covers those) give the one contextual next step.
    let league: HTMLElement | null = null;
    try { league = leagueCard(); } catch { league = null; }
    const reward = claimAllPill(rerender, !!league) ?? chestPill();
    if (league) {
      kids.push(h('div', { class: 'home-pills hm-row', 'data-n': reward ? '2' : '1' }, league, ...(reward ? [reward] : [])));
    } else {
      let topGoal: ReturnType<typeof goalsNow>[number] | undefined;
      // the level strip already shows XP to next; claims ('ready') are the Claim all pill's job
      try { topGoal = goalsNow(true).find((g) => g.kind !== 'ready' && !g.id.startsWith('lvl.')); } catch { topGoal = undefined; }
      const today = topGoal?.id.startsWith('today.') ? null : todayPill(rerender);
      const pills = [reward, today].filter(Boolean) as HTMLElement[];
      if (pills.length) kids.push(h('div', { class: 'home-pills', 'data-n': String(pills.length) }, ...pills));
      if (topGoal) kids.push(nextUpCard(topGoal, rerender));
    }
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
      // Warm return with an unchanged save keeps the built card and strip (no rebuild per tab switch).
      touchBoard();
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
      else if (!showSaveNotice() && store.migrationNotice) showMigrationNotice();
      // a level-up earned in a flow that ended elsewhere (Belfry run, feats, an interrupted result) plays once here
      else if (maybeCelebratePending()) { /* celebration shown */ }
      else try { welcomeBack(strip); } catch { /* optional moment */ }
    },
    onHide: () => { window.removeEventListener('resize', onResize); window.clearInterval(tick); },
  };
});

/**
 * Home's Proving Grounds card (critic A4): a named, full-width entry in the action column (never floating over the vista, so it
 * cannot cover the mission card): tier emblem, "Proving Grounds", the rank, a Glory bar and the ranked fights left today.
 */
function leagueCard(): HTMLElement | null {
  const s = store.save;
  if (!leagueUnlocked(s)) return null;
  const l = leagueOf(s);
  const r = rankOf(l.glory ?? 0);
  const left = rankedLeft(s, Date.now());
  const live = !!activeLeagueFight(s);
  const ready = left > 0 || live || !!l.results;
  const cta = live ? h('span', { class: 'hl-cta' }, h('b', null, 'Resume'))
    : l.results ? h('span', { class: 'hl-cta' }, h('b', null, 'Results'))
      : h('span', { class: 'hl-cta' }, h('b', { class: 'num' }, `${left}/${LEAGUE_RANKED_PER_DAY}`), h('small', null, 'today'));
  const b = h('button', { class: `hm-league t-${r.tier.id}${ready ? ' ready' : ''}`, type: 'button', style: `--tc:${r.tier.color};--tc-hi:${r.tier.hi}`,
    'aria-label': `${LEAGUE_NAME}: ${r.name}. ${live ? 'A bout is in progress' : l.results ? 'Season results are in' : `${left} ranked ${left === 1 ? 'fight' : 'fights'} left today`}. Open` },
  h('span', { class: 'hl-em', 'aria-hidden': 'true' }, emblem(r.index, 40, { divs: false })),
  h('span', { class: 'hl-txt' },
    h('small', null, LEAGUE_NAME),
    h('b', null, r.name),
    h('span', { class: 'hl-bar', 'aria-hidden': 'true' }, h('i', { style: { width: `${Math.round(Math.max(0, Math.min(1, r.progress)) * 100)}%` } }))),
  cta,
  ready ? h('i', { class: 'rb-dot', 'aria-hidden': 'true' }) : null);
  b.addEventListener('click', () => { sfx('tap'); buzz(8); app.push('league'); });
  return b;
}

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
