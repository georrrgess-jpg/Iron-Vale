/**
 * The Proving Grounds (ranked league) screens.
 *  - 'league'        hub: your rank emblem and Glory, today's ranked fights, three challengers, the season ladder, tier rewards.
 *  - 'leagueresult'  after a bout: Glory rows count in, the division bar fills, and a promotion ceremony plays on a rank up.
 * Fights run on the normal combat screen (`combat` with { league: true }); see the combat hooks below.
 * All rules live in src/core/league.ts; this file only renders and calls them.
 */
import { h, svg, anim, wait, toast } from '../dom';
import { register, app, openModal, closeModal } from '../../app/app';
import { store } from '../../app/store';
import { img } from '../../game/assets';
import { sfx, buzz, playMusic, leagueSfx } from '../../game/audio';
import { button, iconBtn, itemArt, tokenPill, countUp, confetti, rewardBurst, enemyArtKey } from '../components';
import { bodyThumb } from './preview';
import { celebrateXp } from '../levelup';
import { rewardChip } from '../itemkit';
import { getWeapon, getHero, DEFAULT_SKIN } from '../../core/content/items';
import { isoWeek } from '../../core/run';
import {
  LEAGUE_NAME, LEAGUE_RANKED_PER_DAY, LEAGUE_MIN_SEASON_FIGHTS, LEAGUE_FRAMES, DIV_GLORY, TIERS, TIER_REWARDS, SLOT_LABEL, GLORY,
  activeLeagueFight, challengers, claimSeason, finishLeagueFight, forfeitLeagueFight, getTwist, gloryFor, leagueFightTitle, leagueOf,
  leagueUnlocked, placeOf, rankOf, rankedLeft, saveLeagueFight, seasonReward, standings, startLeagueFight, syncLeague,
  type Challenger, type LeagueResult, type LeagueReward, type RivalRow, type SeasonResult,
} from '../../core/league';
import type { CombatMods } from '../../core/mods';
import type { CombatState, EncounterDef, HeroId, SaveState } from '../../core/types';
import { emblemSvg, LG_ICON } from './league_art';

const reduced = () => store.reduced;
const DAY = 86_400_000;
const fmtN = (n: number) => Math.round(n).toLocaleString('en-US');
const fmtCountdown = (ms: number): string => {
  const m = Math.max(0, Math.floor(ms / 60000));
  const d = Math.floor(m / 1440), hh = Math.floor((m % 1440) / 60), mm = m % 60;
  return d > 0 ? `${d}d ${hh}h` : hh > 0 ? `${hh}h ${mm}m` : `${mm}m`;
};

/** Selected challenger slot (module scope: survives a trip to the loadout and back). */
let picked: Challenger['slot'] = 'rival';

// ---------------------------------------------------------------- shared bits

export function emblem(rank: number, size: number, o: { divs?: boolean; locked?: boolean; cls?: string } = {}): HTMLElement {
  const el = svg(emblemSvg(rank, o), `lg-emblem ${o.cls ?? ''}`);
  el.style.width = `${size}px`; el.style.height = `${Math.round(size * 156 / 148)}px`;
  return el;
}
const glyph = (k: keyof typeof LG_ICON, cls = 'lg-g') => svg(LG_ICON[k], cls);

function portrait(c: Pick<Challenger, 'enemyId'>, cls = ''): HTMLElement {
  return h('span', { class: `lg-portrait ${cls}` }, h('img', { src: img(enemyArtKey(c.enemyId)), alt: '' }));
}
function avatarImg(a: RivalRow['avatar']): string {
  return a.kind === 'hero' ? img(bodyThumb(a.id, a.id === store.save.loadout.hero ? store.save.loadout.skin : DEFAULT_SKIN[a.id as HeroId] ?? '')) : img(enemyArtKey(a.id));
}

function pageHead(title: string, onBack: () => void, right?: HTMLElement | null): HTMLElement {
  return h('div', { class: 'lg-head page-head' },
    h('div', { class: 'ph-slot ph-l' }, iconBtn('back', 'Back', onBack, 'sm')),
    h('div', { class: 'ribbon-wrap' }, h('h1', { class: 'ribbon' }, title)),
    h('div', { class: 'ph-slot ph-r' }, right ?? null));
}

function rewardChips(rw: LeagueReward, size: 'sm' | 'md' = 'sm', compact = false): HTMLElement[] {
  const out: HTMLElement[] = [];
  if (rw.chest) out.push(rewardChip({ kind: rw.chest === 'epic' ? 'epicChest' : 'chest' }, { size, ...(compact ? { text: rw.chest === 'epic' ? 'Epic+' : 'Chest' } : {}) }));
  if (rw.tokens > 0) out.push(rewardChip({ kind: 'tokens', amount: rw.tokens }, { size }));
  if (rw.xp > 0) out.push(rewardChip({ kind: 'xp', amount: rw.xp }, { size }));
  if (rw.frame) out.push(rewardChip({ kind: 'frame', label: `${LEAGUE_FRAMES[rw.frame]} frame` }, { size, text: compact ? 'Frame' : `${LEAGUE_FRAMES[rw.frame]} frame` }));
  if (rw.title) out.push(rewardChip({ kind: 'title', label: rw.title }, { size, text: compact ? 'Title' : `Title: ${rw.title}` }));
  return out;
}

/** Glory bar within the current division. */
function divBar(glory: number): HTMLElement {
  const r = rankOf(glory);
  const pct = Math.max(0, Math.min(100, r.progress * 100));
  return h('div', { class: `lg-bar t-${r.tier.id}`, role: 'meter', 'aria-label': r.next ? `${glory - r.floor} of ${DIV_GLORY} Glory to the next division` : 'Top division',
    'aria-valuemin': '0', 'aria-valuemax': String(DIV_GLORY), 'aria-valuenow': String(Math.min(DIV_GLORY, glory - r.floor)) },
  h('i', { style: { width: `${pct}%` } }), h('b', { class: 'num' }, r.next ? `${glory - r.floor} / ${DIV_GLORY}` : `${fmtN(glory)} Glory`));
}

// ---------------------------------------------------------------- combat hooks (small, called by combat.ts)

export interface LeagueFightHook {
  loadout: { hero: HeroId; weapon: string; skin: string };
  encounter: EncounterDef;
  state: CombatState;
  mods: CombatMods;
  title: string;
  chapter: number;
  timing: unknown;
}

/** The open league bout, or null. */
export function leagueFight(save: SaveState): LeagueFightHook | null {
  const f = activeLeagueFight(save);
  if (!f) return null;
  return { loadout: { hero: f.hero, weapon: f.weapon, skin: f.skin }, encounter: f.encounter, state: f.combat, mods: f.mods, title: leagueFightTitle(f), chapter: f.opp.chapter, timing: f.timing ?? null };
}
/** Save the live bout (after every committed action). */
export function leagueSave(state: CombatState, timing: unknown): void { store.set(saveLeagueFight(store.save, state, timing)); }
/** The bout is over: settle Glory and show the result. */
export function leagueFinish(state: CombatState): void {
  const r = finishLeagueFight(store.save, state, Date.now());
  if (!r.error) store.set(r.save);
  app.replace('leagueresult');
}

// ---------------------------------------------------------------- Home entry

/** A small entry tile for Home: mini emblem, rank, ranked fights left. Null while locked. */
export function leagueEntry(): HTMLElement | null {
  const s = store.save;
  if (!leagueUnlocked(s)) return null;
  const l = leagueOf(s);
  const g = l.glory ?? 0;
  const r = rankOf(g);
  const left = rankedLeft(s, Date.now());
  const live = !!activeLeagueFight(s);
  const ready = left > 0 || live || !!l.results;
  const b = h('button', { class: `lg-entry t-${r.tier.id}${ready ? ' ready' : ''}`, type: 'button',
    'aria-label': `${LEAGUE_NAME}: ${r.name}. ${live ? 'A bout is in progress' : `${left} ranked ${left === 1 ? 'fight' : 'fights'} left today`}` },
  emblem(r.index, 34, { divs: false }), h('span', { class: 'lg-entry-t' }, h('b', null, 'Ranked'), h('small', null, live ? 'Resume' : l.results ? 'Season ended' : `${left}/${LEAGUE_RANKED_PER_DAY} today`)),
  ready ? h('i', { class: 'lg-dot', 'aria-hidden': 'true' }) : null);
  b.addEventListener('click', () => { sfx('tap'); buzz(8); app.push('league'); });
  return b;
}

/**
 * Home: dock the entry tile on the vista, just above the Home action column at the left edge (clear of the hero, who stands
 * centre-right). Hidden when the vista has no room for it under the level strip. Call after every Home render.
 */
export function leagueDock(host: HTMLElement, body: HTMLElement): void {
  let dock = host.querySelector<HTMLElement>(':scope > .home-league');
  const tile = leagueEntry();
  if (!tile) { dock?.remove(); return; }
  if (!dock) { dock = h('div', { class: 'home-league' }); host.append(dock); }
  const d = dock;
  d.replaceChildren(tile);
  const place = () => {
    const hr = host.getBoundingClientRect();
    const t = d.firstElementChild as HTMLElement | null;
    if (!t) return;
    const top = body.getBoundingClientRect().top - hr.top - t.offsetHeight - 10;
    const lv = host.querySelector('.home-lvslot')?.getBoundingClientRect();
    const ceiling = lv && lv.height ? lv.bottom - hr.top + 6 : 0;
    d.style.top = `${Math.round(top)}px`;
    d.hidden = top < ceiling;
  };
  requestAnimationFrame(place);
  const w = d as HTMLElement & { _ro?: ResizeObserver; _place?: () => void };
  w._place = place;
  if (!w._ro && typeof ResizeObserver !== 'undefined') { w._ro = new ResizeObserver(() => w._place?.()); w._ro.observe(body); w._ro.observe(host); }
}

// ---------------------------------------------------------------- hub

register('league', () => {
  const el = h('div', { class: 'lg-screen lg-hub' });
  const head = pageHead(LEAGUE_NAME, () => app.back(), tokenPill());
  const body = h('div', { class: 'lg-body scroll-y' });
  const cta = h('div', { class: 'lg-cta' });
  el.append(h('div', { class: 'lg-bg', 'aria-hidden': 'true' }, h('i', { class: 'lg-aurora' }), h('i', { class: 'lg-grid' })), head, body, cta);
  let tick = 0;
  const tickers: Array<() => void> = [];

  const sync = () => {
    const r = syncLeague(store.save, Date.now());
    if (r.save !== store.save) store.set(r.save);
  };

  const render = () => {
    tickers.length = 0;
    const s = store.save;
    if (!leagueUnlocked(s)) {
      body.replaceChildren(h('section', { class: 'lg-card lg-locked' }, emblem(0, 120, { locked: true }),
        h('h2', null, 'Locked'), h('p', null, 'Defeat the Chapter 2 boss to enter the Proving Grounds: ranked duels against rival champions, weekly seasons and tier rewards.')));
      cta.replaceChildren();
      return;
    }
    const l = leagueOf(s);
    const g = l.glory ?? 0;
    const r = rankOf(g);
    const now = Date.now();
    const kids: Node[] = [];

    // rank hero card
    const chips: HTMLElement[] = [];
    if ((l.streak ?? 0) >= 2) chips.push(h('span', { class: 'lg-chip streak' }, glyph('streak'), `${l.streak} win streak`));
    if (l.shield) chips.push(h('span', { class: 'lg-chip shield' }, glyph('shield'), 'Shield ready'));
    const titles = l.titles ?? [];
    kids.push(h('section', { class: `lg-rank t-${r.tier.id}` },
      h('div', { class: 'lg-rank-em' }, emblem(r.index, 132, { cls: 'float' })),
      h('div', { class: 'lg-rank-txt' },
        titles.length ? h('span', { class: 'lg-title-tag' }, titles[titles.length - 1]) : null,
        h('h2', { class: 'lg-rank-name' }, r.name),
        h('div', { class: 'lg-glory' }, glyph('glory'), h('b', { class: 'num' }, fmtN(g)), h('span', null, 'Glory')),
        divBar(g),
        h('small', { class: 'lg-next' }, r.next ? `Next: ${rankOf(r.next).name}` : 'The summit. Hold it.'),
        chips.length ? h('div', { class: 'lg-chips' }, ...chips) : null)));

    // today's ranked fights
    const left = rankedLeft(s, now);
    const resetIn = h('b', { class: 'num' }, fmtCountdown(DAY - (now % DAY)));
    tickers.push(() => { resetIn.textContent = fmtCountdown(DAY - (Date.now() % DAY)); });
    kids.push(h('section', { class: 'lg-daily' },
      h('div', { class: 'lg-pips', 'aria-label': `${left} of ${LEAGUE_RANKED_PER_DAY} ranked fights left today` },
        ...Array.from({ length: LEAGUE_RANKED_PER_DAY }, (_, i) => h('i', { class: i < LEAGUE_RANKED_PER_DAY - left ? 'used' : '' }, glyph('swords')))),
      h('div', { class: 'lg-daily-t' },
        h('b', null, left > 0 ? `${left} ranked ${left === 1 ? 'fight' : 'fights'} today` : 'Ranked fights done today'),
        h('small', null, left > 0 ? `+${GLORY.ranked} bonus Glory and more XP each` : 'Spar for Glory, or come back in ', left > 0 ? null : resetIn))));

    const fight = activeLeagueFight(s);
    if (fight) {
      kids.push(h('section', { class: 'lg-card lg-live' },
        h('h3', { class: 'lg-sub' }, 'Bout in progress'),
        h('div', { class: 'lg-ch sel' }, portrait(fight.opp), h('span', { class: 'lg-ch-t' }, h('b', null, fight.opp.name), h('small', null, fight.opp.epithet),
          h('span', { class: 'lg-twist' }, glyph('twist'), getTwist(fight.opp.twist).name)), emblem(rankOf(fight.opp.glory).index, 40))));
    } else {
      kids.push(h('h3', { class: 'lg-sub' }, 'Choose your challenger'));
      const list = h('div', { class: 'lg-chs', role: 'radiogroup', 'aria-label': 'Challengers' });
      const ranked = left > 0;
      for (const c of challengers(s)) {
        const win = gloryFor({ won: true, ranked, mine: g, theirs: c.glory, streak: l.streak ?? 0 }).total;
        const loss = gloryFor({ won: false, ranked, mine: g, theirs: c.glory, streak: 0 }).total;
        const tw = getTwist(c.twist);
        const w = getWeapon(c.weapon);
        const card = h('button', { class: `lg-ch s-${c.slot}${picked === c.slot ? ' sel' : ''}`, type: 'button', role: 'radio', 'aria-checked': String(picked === c.slot),
          'aria-label': `${SLOT_LABEL[c.slot]}: ${c.name} ${c.epithet}, ${rankOf(c.glory).name}. Twist: ${tw.name}, ${tw.text} Win ${win} Glory, lose ${loss}.` },
        h('span', { class: 'lg-slot' }, SLOT_LABEL[c.slot]),
        portrait(c),
        h('span', { class: 'lg-ch-t' },
          h('b', null, c.name), h('small', null, c.epithet),
          h('span', { class: 'lg-twist' }, glyph('twist'), h('b', null, tw.name), h('span', null, tw.text))),
        h('span', { class: 'lg-ch-r' },
          emblem(rankOf(c.glory).index, 38),
          h('small', { class: 'num' }, fmtN(c.glory)),
          w ? h('span', { class: 'lg-wpn', title: w.name }, itemArt(w.id, 24)) : null,
          h('span', { class: 'lg-odds num' }, h('em', { class: 'up' }, `+${win}`), h('em', { class: 'down' }, `${loss}`))));
        card.addEventListener('click', () => { if (picked === c.slot) return; picked = c.slot; leagueSfx('leagueSelect'); buzz(6); render(); });
        list.append(card);
      }
      kids.push(list);
    }

    // season ladder
    const rows = standings(s, now);
    const place = placeOf(rows);
    const ends = isoWeek(now).endsAt;
    const endsEl = h('b', { class: 'num' }, fmtCountdown(ends - now));
    tickers.push(() => { endsEl.textContent = fmtCountdown(ends - Date.now()); });
    const show = new Set<number>([0, 1, 2]);
    for (let i = place - 3; i <= place + 1; i++) if (i >= 0 && i < rows.length) show.add(i);
    const ladder = h('ol', { class: 'lg-ladder' });
    let prev = -1;
    [...show].sort((a, b) => a - b).forEach((i) => {
      if (prev >= 0 && i > prev + 1) ladder.append(h('li', { class: 'gap', 'aria-hidden': 'true' }, '···'));
      ladder.append(ladderRow(rows[i], i + 1));
      prev = i;
    });
    const season = l.season;
    const fightsLeft = Math.max(0, LEAGUE_MIN_SEASON_FIGHTS - (season?.fights ?? 0));
    const full = h('button', { class: 'lg-link', type: 'button' }, 'Full standings');
    full.addEventListener('click', () => { sfx('tap'); openStandings(rows); });
    const rw = seasonReward(place);
    kids.push(h('section', { class: 'lg-card lg-season' },
      h('div', { class: 'lg-season-top' }, h('h3', { class: 'lg-sub' }, glyph('ladder'), 'Weekly season'), h('span', { class: 'lg-ends' }, glyph('clock'), 'ends in ', endsEl)),
      h('div', { class: 'lg-place' }, h('b', { class: 'num' }, `#${place}`), h('span', null, `of ${rows.length}`),
        h('span', { class: 'lg-place-rw' }, ...(fightsLeft > 0 ? [h('small', null, `Fight ${fightsLeft} more ${fightsLeft === 1 ? 'bout' : 'bouts'} to earn season rewards`)] : rewardChips(rw)))),
      ladder, full));

    // tier rewards
    const tiers = h('div', { class: 'lg-tiers scroll-x' });
    TIERS.forEach((t, i) => {
      const reached = (l.bestTier ?? 0) >= i;
      const rwd = TIER_REWARDS[i];
      tiers.append(h('div', { class: `lg-tier t-${t.id}${reached ? ' got' : ''}${r.tierIndex === i ? ' here' : ''}` },
        emblem(i * 3 + 2, 64, { divs: false, locked: !reached }),
        h('b', null, t.title),
        h('small', { class: 'num' }, `${fmtN(i * 3 * DIV_GLORY)}+`),
        rwd ? h('div', { class: 'lg-tier-rw' }, ...rewardChips(rwd, 'sm', true)) : h('small', { class: 'lg-tier-rw none' }, 'Start'),
        reached && rwd ? h('span', { class: 'lg-got' }, 'Earned') : null));
    });
    kids.push(h('section', { class: 'lg-card' }, h('h3', { class: 'lg-sub' }, glyph('crown'), 'Tier rewards'), h('p', { class: 'lg-fine left' }, 'Paid once, the first time you reach each tier.'), tiers));

    kids.push(h('section', { class: 'lg-card lg-how' }, h('h3', { class: 'lg-sub' }, 'How it works'),
      h('ul', null,
        h('li', null, `Win bouts for Glory. Every ${DIV_GLORY} Glory is a division; three divisions make a tier.`),
        h('li', null, `Your first ${LEAGUE_RANKED_PER_DAY} fights each day are ranked: +${GLORY.ranked} Glory on a win.`),
        h('li', null, 'Champions are tougher but pay more; win streaks add Glory.'),
        h('li', null, 'Losses never drop you out of a tier, and a fresh promotion is shielded once.'),
        h('li', null, 'Seasons end every Monday (UTC): placement rewards, then Glory drops one tier.'))));

    body.replaceChildren(...kids);

    // CTA
    if (fight) {
      const resume = button('Resume bout', 'big wide glow', () => { sfx('tap'); app.push('combat', { league: true }); });
      const quit = h('button', { class: 'lg-link danger', type: 'button' }, 'Forfeit');
      quit.addEventListener('click', () => confirmForfeit());
      cta.replaceChildren(resume, quit);
    } else {
      const c = challengers(s).find((x) => x.slot === picked)!;
      const lo = s.loadout;
      const loadout = h('button', { class: 'lg-lo', type: 'button', 'aria-label': `Your loadout: ${getHero(lo.hero)?.name}, ${getWeapon(lo.weapon)?.name}. Change` },
        h('img', { src: img(bodyThumb(lo.hero, lo.skin)), alt: '' }), itemArt(lo.weapon, 26));
      loadout.addEventListener('click', () => { sfx('tap'); app.push('heroes', { pushed: true }); });
      const go = button(h('span', { class: 'lg-go' }, h('span', null, left > 0 ? 'Ranked bout' : 'Spar'), h('small', null, `vs ${c.name}`)), 'big wide glow', () => startBout());
      cta.replaceChildren(loadout, go);
    }
  };

  const ladderRow = (row: RivalRow, place: number): HTMLElement => h('li', { class: `${row.you ? 'you' : ''} p${Math.min(4, place)}` },
    h('span', { class: 'lg-lp num' }, String(place)),
    h('span', { class: 'lg-av' }, h('img', { src: avatarImg(row.avatar), alt: '' })),
    h('span', { class: 'lg-ln' }, h('b', null, row.you ? 'You' : row.name), row.you ? null : h('small', null, row.epithet)),
    emblem(row.rank, 26, { divs: false }),
    h('span', { class: 'lg-lg num' }, fmtN(row.glory)));

  const openStandings = (rows: RivalRow[]) => {
    const list = h('ol', { class: 'lg-ladder full' }, ...rows.map((r, i) => ladderRow(r, i + 1)));
    openModal(h('div', { class: 'panel lg-sheet' },
      h('div', { class: 'lg-sheet-top' }, h('h2', { class: 'ribbon small' }, 'Season standings'), iconBtn('close', 'Close', () => closeModal(), 'sm')),
      h('div', { class: 'lg-sheet-body scroll-y' }, list,
        h('h3', { class: 'lg-sub' }, 'Placement rewards'),
        h('div', { class: 'lg-prw' }, ...[[1, '1st'], [3, '2nd–3rd'], [10, '4th–10th'], [21, '11th+']].map(([p, lbl]) =>
          h('div', null, h('b', null, String(lbl)), h('span', null, ...rewardChips(seasonReward(Number(p)))))))),
    ));
  };

  const startBout = () => {
    const r = startLeagueFight(store.save, picked, Date.now());
    if (r.error) { toast(r.error === 'weapon_locked' || r.error === 'hero_locked' ? 'Pick an unlocked hero and weapon' : 'That bout is not available'); render(); return; }
    store.set(r.save);
    leagueSfx('leagueVersus'); buzz([20, 30, 40]);
    const f = activeLeagueFight(store.save)!;
    versus(f.opp, f.ranked, () => app.push('combat', { league: true }));
  };

  const confirmForfeit = () => {
    openModal(h('div', { class: 'panel lg-confirm' },
      h('h2', null, 'Forfeit this bout?'), h('p', null, 'It counts as a loss.'),
      h('div', { class: 'lg-actions two' },
        button('Keep fighting', 'plum wide', () => closeModal()),
        button('Forfeit', 'wide', () => {
          closeModal();
          const r = forfeitLeagueFight(store.save, Date.now());
          if (!r.error) { store.set(r.save); app.push('leagueresult'); }
        }))));
  };

  const maybeSeason = () => {
    const res = leagueOf(store.save).results;
    if (res && !app.modalLayer) seasonModal(res, render);
  };

  return {
    el,
    onShow: () => {
      playMusic('home');
      sync(); render(); maybeSeason();
      window.clearInterval(tick);
      tick = window.setInterval(() => tickers.forEach((f) => f()), 30_000);
    },
    onHide: () => window.clearInterval(tick),
  };
});

// ---------------------------------------------------------------- versus splash

function versus(opp: Challenger, ranked: boolean, done: () => void): void {
  const lo = store.save.loadout;
  const tw = getTwist(opp.twist);
  const ov = h('div', { class: 'lg-vs', role: 'dialog', 'aria-label': `Versus ${opp.name}` },
    h('div', { class: 'lg-vs-side me' }, h('img', { src: img(bodyThumb(lo.hero, lo.skin)), alt: '' }), h('b', null, getHero(lo.hero)?.name ?? ''), h('small', null, rankOf(leagueOf(store.save).glory ?? 0).name)),
    h('div', { class: 'lg-vs-mid' }, h('b', null, 'VS'), h('small', null, ranked ? 'Ranked' : 'Spar')),
    h('div', { class: 'lg-vs-side foe' }, h('img', { src: img(enemyArtKey(opp.enemyId)), alt: '' }), h('b', null, opp.name), h('small', null, opp.epithet)),
    h('div', { class: 'lg-vs-twist' }, glyph('twist'), h('b', null, tw.name), h('span', null, tw.text)));
  app.root.append(ov);
  const ms = reduced() ? 400 : 1700;
  window.setTimeout(() => { ov.classList.add('out'); window.setTimeout(() => { ov.remove(); done(); }, reduced() ? 0 : 260); }, ms);
}

// ---------------------------------------------------------------- season results

function seasonModal(res: SeasonResult, after: () => void): void {
  leagueSfx('leagueSeason');
  const r = rankOf(res.glory);
  const podium = res.place <= 3;
  const box = h('div', { class: `panel lg-seasonres${podium ? ' podium' : ''}` },
    h('h2', { class: 'ribbon small' }, 'Season over'),
    h('p', { class: 'lg-fine' }, `Season ${res.key.replace('-W', ' · Week ')}`),
    h('div', { class: 'lg-sr-em' }, emblem(r.index, 120)),
    h('div', { class: 'lg-sr-place' }, h('b', { class: 'num' }, `#${res.place}`), h('span', null, `of ${res.of} · ${r.name}`)),
    res.reward ? h('div', { class: 'lg-sr-rw' }, ...rewardChips(res.reward, 'md')) : h('p', { class: 'lg-fine' }, `Fight at least ${LEAGUE_MIN_SEASON_FIGHTS} bouts in a season to earn placement rewards.`),
    h('p', { class: 'lg-fine' }, 'A new season begins. Your Glory dropped one tier: climb back and higher.'),
    button(res.reward && !res.claimed ? 'Claim' : 'Continue', 'gold wide', () => {
      const c = claimSeason(store.save);
      store.set(c.save);
      closeModal();
      if (res.reward && !res.claimed) { sfx('coin'); celebrateXp(c.xpSummary ?? null, 300); }
      after();
    }));
  openModal(box, { dismissable: false });
  if (podium && !reduced()) window.setTimeout(() => confetti(box, { count: 40 }), 250);
}

// ---------------------------------------------------------------- result + promotion ceremony

register('leagueresult', () => {
  const el = h('div', { class: 'lg-screen lg-result' });
  el.append(h('div', { class: 'lg-bg', 'aria-hidden': 'true' }, h('i', { class: 'lg-aurora' }), h('i', { class: 'lg-grid' })));
  const res = leagueOf(store.save).last ?? null;
  if (!res) {
    return { el, onShow: () => { setTimeout(() => app.replace('league'), 0); } };
  }
  const rb = rankOf(res.before);
  const ra = rankOf(res.after);
  const stamp = h('div', { class: `lg-stamp ${res.won ? 'win' : 'loss'}` }, res.won ? 'Victory' : res.forfeit ? 'Forfeit' : 'Defeat');
  const vsLine = h('div', { class: 'lg-res-vs' }, portrait(res.opp, 'sm'), h('span', null, h('small', null, res.ranked ? 'Ranked bout' : 'Spar'), h('b', null, res.opp.name)));
  const em = h('div', { class: 'lg-res-em' }, emblem(rb.index, 120));
  const rankName = h('h2', { class: 'lg-rank-name' }, rb.name);
  const gloryNum = h('b', { class: 'num' }, fmtN(res.before));
  const delta = h('span', { class: `lg-delta ${res.delta >= 0 ? 'up' : 'down'}` }, `${res.delta >= 0 ? '+' : ''}${res.delta}`);
  const bar = h('div', { class: `lg-bar t-${rb.tier.id}` }, h('i', { style: { width: `${rb.progress * 100}%` } }), h('b', { class: 'num' }, ''));
  const barTxt = bar.querySelector('b')!;
  const setBarText = (g: number) => { const r = rankOf(g); barTxt.textContent = r.next ? `${g - r.floor} / ${DIV_GLORY}` : `${fmtN(g)} Glory`; };
  setBarText(res.before);
  const rows = h('ul', { class: 'lg-rows' }, ...res.rows.map((r) => h('li', { class: r.value >= 0 ? 'up' : 'down' }, h('span', null, r.label), h('b', { class: 'num' }, `${r.value >= 0 ? '+' : ''}${r.value}`))));
  const extra = h('div', { class: 'lg-res-extra' });
  if (res.xp > 0) extra.append(rewardChip({ kind: 'xp', amount: res.xp }, { size: 'md' }));
  if (res.streak >= 2) extra.append(h('span', { class: 'lg-chip streak' }, glyph('streak'), `${res.streak} win streak`));
  if (res.shieldUsed) extra.append(h('span', { class: 'lg-chip shield' }, glyph('shield'), 'Shield held your division'));
  if (res.xpCapped) extra.append(h('small', { class: 'lg-fine' }, 'Daily league XP limit reached.'));
  const actions = h('div', { class: 'lg-actions two' },
    button('Home', 'plum wide', () => { app.reset('home'); }),
    button('Next bout', 'gold wide', () => { app.back(); }));
  const card = h('section', { class: 'lg-card lg-res-card' },
    h('div', { class: 'lg-res-top' }, em, h('div', { class: 'lg-res-rk' }, rankName, h('div', { class: 'lg-glory' }, glyph('glory'), gloryNum, delta), bar)),
    rows, extra);
  el.append(h('div', { class: 'lg-body lg-res-body' }, stamp, vsLine, card, actions));

  let played = false;
  const play = async () => {
    if (played) return; played = true;
    const fast = reduced();
    sfx(res.won ? 'victory' : 'defeat');
    if (!fast) {
      await anim(stamp, [{ transform: 'scale(2.2) rotate(-6deg)', opacity: 0 }, { transform: 'scale(1) rotate(-3deg)', opacity: 1 }], { duration: 380, easing: 'cubic-bezier(.34,1.56,.64,1)', fill: 'both' });
      const lis = [...rows.children] as HTMLElement[];
      for (let i = 0; i < lis.length; i++) {
        lis[i].classList.add('in'); leagueSfx('leagueGlory', { n: i }); await wait(170);
      }
    } else [...rows.children].forEach((x) => x.classList.add('in'));
    // Glory and bar: fill to the division edge first on a promotion
    const fillTo = async (from: number, to: number, ms: number) => {
      countUp(gloryNum, from, to, ms, { format: fmtN, sound: false });
      const r = rankOf(to);
      const pct = rankOf(from).index !== r.index ? (to > from ? 100 : 0) : r.progress * 100;
      (bar.firstChild as HTMLElement).style.width = `${pct}%`;
      setBarText(to);
      await wait(ms);
    };
    if (res.promoted) {
      await fillTo(res.before, Math.min(res.after, rb.next ?? res.after), fast ? 0 : 600);
      await promotion(res);
      em.replaceChildren(emblem(ra.index, 120));
      rankName.textContent = ra.name;
      bar.className = `lg-bar t-${ra.tier.id}`;
      (bar.firstChild as HTMLElement).style.transition = 'none';
      (bar.firstChild as HTMLElement).style.width = '0%';
      void bar.offsetWidth;
      (bar.firstChild as HTMLElement).style.transition = '';
      await fillTo(ra.floor, res.after, fast ? 0 : 400);
      gloryNum.textContent = fmtN(res.after);
    } else {
      await fillTo(res.before, res.after, fast ? 0 : 700);
      if (res.demoted) { leagueSfx('leagueDemote'); em.replaceChildren(emblem(ra.index, 120)); rankName.textContent = ra.name; bar.className = `lg-bar t-${ra.tier.id}`; (bar.firstChild as HTMLElement).style.width = `${ra.progress * 100}%`; toast(`Demoted to ${ra.name}`); }
      else if (res.shieldUsed) leagueSfx('leagueShield');
    }
    celebrateXp(res.xpSummary ?? null, 400);
  };

  return { el, onShow: () => { playMusic('home'); void play(); } };
});

/** The promotion ceremony: the old emblem breaks away, the new one slams in with rays; a new tier adds its rewards. */
function promotion(res: LeagueResult): Promise<void> {
  return new Promise((resolve) => {
    const rb = rankOf(res.before), ra = rankOf(res.after);
    const tierUp = res.tierUp !== null;
    const big = tierUp || ra.tierIndex > rb.tierIndex;
    leagueSfx(big ? 'leagueTierUp' : 'leaguePromote', { n: ra.tierIndex });
    buzz(big ? [30, 40, 60, 40, 80] : [20, 30, 40]);
    const oldEm = h('div', { class: 'lg-cer-old' }, emblem(rb.index, 150));
    const newEm = h('div', { class: 'lg-cer-new' }, emblem(ra.index, 190));
    const rw = res.tierReward;
    const rwRow = tierUp && rw ? h('div', { class: 'lg-cer-rw' }, h('small', null, `${ra.tier.title} tier reward`), h('div', null, ...rewardChips(rw, 'md'))) : null;
    const btn = button('Continue', 'gold wide', () => close());
    const ov = h('div', { class: `lg-ceremony t-${ra.tier.id}${big ? ' tier' : ''}`, role: 'dialog', 'aria-label': `Promoted to ${ra.name}` },
      h('i', { class: 'lg-cer-rays', 'aria-hidden': 'true' }), h('i', { class: 'lg-cer-flash', 'aria-hidden': 'true' }),
      h('div', { class: 'lg-cer-stage' }, oldEm, newEm),
      h('div', { class: 'lg-cer-txt' }, h('small', null, big ? 'New tier' : 'Promoted'), h('b', null, ra.name)),
      rwRow, h('div', { class: 'lg-cer-btn' }, btn));
    let closed = false;
    const close = () => { if (closed) return; closed = true; sfx('tap'); ov.classList.add('out'); window.setTimeout(() => { ov.remove(); resolve(); }, reduced() ? 0 : 240); };
    app.root.append(ov);
    if (reduced()) { ov.classList.add('done'); return; }
    window.setTimeout(() => ov.classList.add('go'), 40);
    window.setTimeout(() => { rewardBurst(newEm, { rarity: big ? 'legendary' : 'epic', sound: false }); if (big) confetti(newEm, { count: 44 }); }, 900);
  });
}

// ---------------------------------------------------------------- unlock moment

/** "New mode unlocked" panel, once, the first calm moment on Home or Campaign after the chapter 2 boss falls (after the Belfry's own panel). */
function announce(): void {
  store.setFlag('league:announced');
  leagueSfx('leagueTierUp', { n: 2 }); buzz(40);
  const panel = h('div', { class: 'panel lg-announce' },
    h('div', { class: 'lg-ann-art', 'aria-hidden': 'true' }, h('i', { class: 'lg-aurora' }), emblem(15, 96, { divs: false, cls: 'float' }), emblem(17, 128, { divs: false, cls: 'float' }), emblem(9, 96, { divs: false, cls: 'float' })),
    h('small', null, 'New mode unlocked'),
    h('h2', { class: 'display' }, `The ${LEAGUE_NAME}`),
    h('p', null, `Duel rival champions for Glory. Climb from Iron to Frost Champion, win ${LEAGUE_RANKED_PER_DAY} ranked bouts a day, and top the weekly season.`),
    h('div', { class: 'lg-actions two' },
      button('Later', 'plum wide', () => closeModal()),
      button('Enter', 'gold wide glow', () => { closeModal(); app.push('league'); })));
  openModal(panel);
}
let calm = 0;
window.setInterval(() => {
  const n = app.topName ?? '';
  const s = store.save;
  const waitClimb = !s.flags['climb:announced'];
  if (s.flags['league:announced'] || waitClimb || (n !== 'home' && n !== 'campaign') || app.modalLayer || s.pendingReveal || !leagueUnlocked(s)) { calm = 0; return; }
  calm += 400;
  if (calm >= 2200) { calm = 0; announce(); }
}, 400);
