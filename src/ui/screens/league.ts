/**
 * The Proving Grounds (ranked league) screens.
 *  - 'league'        hub: your rank emblem and Glory, today's ranked fights and Daily Spoils, three challengers, this week's
 *                    season ladder, tier rewards. While locked it is a preview of what waits after the chapter 2 boss.
 *  - 'leagueresult'  after a bout: the hero over the beaten rival, Glory rows count in, one animated Glory value drives the
 *                    number, the division bar and its label, a promotion ceremony plays on a rank up, then the next tier and
 *                    the next challenger are teased with Continue / Next bout.
 * Fights run on the normal combat screen (`combat` with { league: true }); see the combat hooks below.
 * All rules live in src/core/league.ts; this file only renders and calls them.
 */
import { runeToast } from '../rune_flow';
import { h, svg, anim, wait, toast } from '../dom';
import { register, app, openModal, closeModal } from '../../app/app';
import { store } from '../../app/store';
import { img } from '../../game/assets';
import { sfx, buzz, playMusic, leagueSfx } from '../../game/audio';
import { button, iconBtn, itemArt, tokenPill, confetti, rewardBurst, enemyArtKey, ribbon, stage } from '../components';
import { bodyThumb, battleBgKey, battleBgFilter } from './preview';
import { celebrateXp } from '../levelup';
import { rewardChip, chestArt, type RewardSpec } from '../itemkit';
import { buildRig } from '../rig';
import { foePortrait, heroPortrait } from '../portraits';
import { getWeapon, getHero, DEFAULT_SKIN } from '../../core/content/items';
import { getMission, MISSIONS, isMissionCleared } from '../../core/content/campaign';
import { announce, announceBlocked } from '../announce';
import { isoWeek } from '../../core/run';
import {
  LEAGUE_NAME, LEAGUE_RANKED_PER_DAY, LEAGUE_MIN_SEASON_FIGHTS, LEAGUE_DAILY_WINS, LEAGUE_FRAMES, DIV_GLORY, TIERS, TIER_REWARDS, SLOT_LABEL, GLORY,
  SEASON_BANDS, FIRST_CROWN, activeLeagueFight, bestTitle, challengers, claimReward, claimSeason, dailySpoils, finishLeagueFight, forfeitLeagueFight,
  getTwist, gloryFor, leagueFightTitle, leagueOf, leagueUnlocked, placeOf, rankOf, rankedLeft, saveLeagueFight, seasonReward, standings,
  startLeagueFight, syncLeague, leagueUnlockProgress,
  type Challenger, type FinalRow, type LeagueFight, type LeagueResult, type LeagueReward, type RankInfo, type RivalRow, type SeasonResult,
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
const unlockLabel = (): string => leagueUnlockProgress(store.save).label;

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
  return h('span', { class: `lg-portrait ${cls}` }, foePortrait(c.enemyId, cls === 'sm' ? 44 : 64, { zoom: .74 }));
}
/** A rival's face in the standings (cropped to the head, so heroes and foes read at 34 px). */
function avatar(a: RivalRow['avatar']): HTMLElement {
  return h('span', { class: 'lg-av' }, a.kind === 'hero'
    ? heroPortrait(a.id, a.id === store.save.loadout.hero ? store.save.loadout.skin : DEFAULT_SKIN[a.id as HeroId], 34) : foePortrait(a.id, 34));
}

/** Shared top bar (back, title, token pill); the title shrinks so the pill always fits. */
function pageHead(title: string, onBack: () => void, right?: HTMLElement | null): HTMLElement {
  return h('div', { class: 'lg-head page-head' },
    h('div', { class: 'ph-slot ph-l' }, iconBtn('back', 'Back', onBack, 'sm')),
    h('div', { class: 'ribbon-wrap' }, h('h1', { class: 'ribbon' }, title)),
    h('div', { class: 'ph-slot ph-r' }, right ?? null));
}

const CHEST_SPEC: Record<NonNullable<LeagueReward['chest']>, { kind: RewardSpec['kind']; short: string }> = {
  victory: { kind: 'chest', short: 'Chest' }, epic: { kind: 'epicChest', short: 'Epic+' }, vault: { kind: 'vault', short: 'Vault' },
};
function rewardChips(rw: LeagueReward, size: 'sm' | 'md' = 'sm', compact = false): HTMLElement[] {
  const out: HTMLElement[] = [];
  if (rw.chest) { const c = CHEST_SPEC[rw.chest]; out.push(rewardChip({ kind: c.kind }, { size, cls: `lg-rw-${rw.chest}`, ...(compact ? { text: c.short } : {}) })); }
  if (rw.tokens > 0) out.push(rewardChip({ kind: 'tokens', amount: rw.tokens }, { size }));
  if (rw.xp > 0) out.push(rewardChip({ kind: 'xp', amount: rw.xp }, { size }));
  if (rw.frame) out.push(rewardChip({ kind: 'frame', label: `${LEAGUE_FRAMES[rw.frame]} frame` }, { size, text: compact ? 'Frame' : `${LEAGUE_FRAMES[rw.frame]} frame` }));
  if (rw.title) out.push(rewardChip({ kind: 'title', label: rw.title }, { size, text: compact ? 'Title' : `Title: ${rw.title}` }));
  return out;
}

/** Text on the division bar for a Glory value shown inside `as` (a rank). At the rollover it reads "Promoted!". */
function barLabel(g: number, as: RankInfo): string {
  if (!as.next) return `${fmtN(g)} Glory`;
  if (g >= as.next) return 'Promoted!';
  return `${Math.max(0, Math.floor(g - as.floor))} / ${DIV_GLORY}`;
}
const barPct = (g: number, as: RankInfo): number => (as.next ? Math.max(0, Math.min(100, ((g - as.floor) / DIV_GLORY) * 100)) : 100);

/** Glory bar within the current division. */
function divBar(glory: number): HTMLElement {
  const r = rankOf(glory);
  return h('div', { class: `lg-bar t-${r.tier.id}`, role: 'meter', 'aria-label': r.next ? `${glory - r.floor} of ${DIV_GLORY} Glory to the next division` : 'Top division',
    'aria-valuemin': '0', 'aria-valuemax': String(DIV_GLORY), 'aria-valuenow': String(Math.min(DIV_GLORY, glory - r.floor)) },
  h('i', { style: { width: `${barPct(glory, r)}%` } }), h('b', { class: 'num' }, barLabel(glory, r)));
}

/** "Glory 270" plus ▲ win / ▼ loss odds for a challenger. */
function odds(win: number, loss: number): HTMLElement {
  return h('span', { class: 'lg-odds' },
    h('em', { class: 'up' }, svg(LG_ICON.up, 'lg-g'), h('span', null, 'Win'), h('b', { class: 'num' }, `+${win}`)),
    h('em', { class: 'down' }, svg(LG_ICON.down, 'lg-g'), h('span', null, 'Loss'), h('b', { class: 'num' }, `−${Math.abs(loss)}`)));
}

/** Daily Spoils meter: a chest and LEAGUE_DAILY_WINS win pips. */
function spoilsMeter(wins: number, paid: boolean, cls = ''): HTMLElement {
  const n = Math.min(LEAGUE_DAILY_WINS, wins);
  return h('div', { class: `lg-spoils${paid ? ' paid' : ''} ${cls}`, role: 'img', 'aria-label': paid ? 'Daily Spoils earned today' : `Daily Spoils: ${n} of ${LEAGUE_DAILY_WINS} wins today` },
    chestArt('victory', 42),
    h('span', { class: 'lg-spoils-t' }, h('b', null, 'Daily Spoils'), h('small', null, paid ? 'Victory Chest earned. New spoils tomorrow.' : `Win ${LEAGUE_DAILY_WINS} bouts today for a Victory Chest`)),
    h('span', { class: 'lg-spoils-pips' }, ...Array.from({ length: LEAGUE_DAILY_WINS }, (_, i) => h('i', { class: i < n ? 'on' : '' }))));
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

/** The open league bout, or null. Also pins the twist chip under the foe's HP plate once the fight screen is up. */
export function leagueFight(save: SaveState): LeagueFightHook | null {
  const f = activeLeagueFight(save);
  if (!f) return null;
  attachTwistChip(f);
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
if (import.meta.env.DEV) (window as unknown as { __lgFinish?: (s: CombatState) => void }).__lgFinish = leagueFinish;

/**
 * The ranked twist, visible in the fight: a small chip under the foe's HP plate (inside the combat HUD); tap it for the rule.
 * The combat screen is built after leagueFight() returns, so the chip waits for its HUD (a few frames) and is added once.
 */
function attachTwistChip(f: LeagueFight): void {
  const tw = getTwist(f.opp.twist);
  let tries = 0;
  const tryAttach = () => {
    const huds = document.querySelectorAll<HTMLElement>('.combat-screen .cb-hud');
    const hud = huds[huds.length - 1];
    if (!hud) { if (++tries < 60) window.setTimeout(tryAttach, 80); return; }
    if (hud.querySelector('.lg-twist-chip')) return;
    const tip = h('span', { class: 'lg-twist-tip', role: 'tooltip', id: `lgtw-${f.id}` }, h('b', null, tw.name), h('span', null, tw.text));
    const chip = h('button', { class: `lg-twist-chip${tw.hard ? ' hard' : ''}`, type: 'button', 'aria-describedby': tip.id, 'aria-expanded': 'false', 'aria-label': `Twist: ${tw.name}. ${tw.text}` },
      svg(LG_ICON.twist, 'lg-g'), h('span', null, tw.name), svg(LG_ICON.info, 'lg-g lg-i'), tip);
    let shut = 0;
    const set = (open: boolean) => { chip.classList.toggle('open', open); chip.setAttribute('aria-expanded', String(open)); window.clearTimeout(shut); if (open) shut = window.setTimeout(() => set(false), 3800); };
    chip.addEventListener('click', (e) => { e.stopPropagation(); sfx('tap'); set(!chip.classList.contains('open')); });
    hud.append(chip);
    // first look: show the rule for a moment so nobody misses it
    if (!f.combat.turn || f.combat.turn <= 1) window.setTimeout(() => { if (chip.isConnected) set(true); }, 700);
  };
  window.setTimeout(tryAttach, 0);
}

// ---------------------------------------------------------------- Home entry

/** A small entry tile for Home: mini emblem, rank, ranked fights left. While locked it is a teaser with the unlock step. */
export function leagueEntry(): HTMLElement | null {
  const s = store.save;
  if (!leagueUnlocked(s)) {
    const m = getMission(leagueUnlockProgress(s).missionId);
    const b = h('button', { class: 'lg-entry locked', type: 'button', 'aria-label': `${LEAGUE_NAME}, locked. Beat ${unlockLabel()} to enter.` },
      emblem(15, 34, { divs: false, locked: true }), h('span', { class: 'lg-entry-t' }, h('b', null, 'Ranked'), h('small', null, m ? `Beat ${m.chapter}-${m.index}` : 'Beat ch. 2')),
      svg(LG_ICON.lock, 'lg-g lg-lock'));
    b.addEventListener('click', () => { sfx('tap'); buzz(6); app.push('league'); });
    return b;
  }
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
 * centre-right). Hidden when the vista has no room for it under the level strip, and during the first mission. Call after every Home render.
 */
export function leagueDock(host: HTMLElement, body: HTMLElement): void {
  let dock = host.querySelector<HTMLElement>(':scope > .home-league');
  const tile = isMissionCleared(store.save, MISSIONS[0]?.id ?? 'c1m1') ? leagueEntry() : null;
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

// ---------------------------------------------------------------- locked preview

function lockedPreview(): HTMLElement[] {
  const u = leagueUnlockProgress(store.save);
  const path = { length: u.total };
  const done = u.done;
  const pct = u.total ? Math.round((done / u.total) * 100) : 0;
  const ladder = h('div', { class: 'lg-lk-ladder', 'aria-hidden': 'true' }, ...TIERS.map((t, i) => h('span', { class: `t-${t.id}` }, emblem(i * 3 + 2, i === TIERS.length - 1 ? 64 : 48, { divs: false, locked: true }), h('small', null, t.name))));
  const top = TIER_REWARDS[TIER_REWARDS.length - 1]!;
  return [
    h('section', { class: 'lg-card lg-locked' },
      h('div', { class: 'lg-lk-hero' }, h('i', { class: 'lg-aurora', 'aria-hidden': 'true' }), emblem(17, 128, { divs: false, cls: 'float' }), svg(LG_ICON.lock, 'lg-g lg-lk-pad')),
      h('small', { class: 'lg-lk-kicker' }, 'Locked preview'),
      h('h2', null, `Beat ${unlockLabel()} to enter the ${LEAGUE_NAME}`),
      h('p', null, 'Duel rival champions for Glory, climb six tiers from Iron to Frost Champion, and top a new leaderboard every week.'),
      h('div', { class: 'lg-lk-prog', role: 'meter', 'aria-label': `Campaign progress to the unlock: ${done} of ${path.length} missions`, 'aria-valuemin': '0', 'aria-valuemax': String(path.length), 'aria-valuenow': String(done) },
        h('div', { class: 'lg-bar' }, h('i', { style: { width: `${pct}%` } }), h('b', { class: 'num' }, `${done} / ${path.length} missions`))),
      ladder),
    h('section', { class: 'lg-card lg-lk-perks' },
      h('h3', { class: 'lg-sub' }, glyph('crown'), 'What waits inside'),
      h('ul', null,
        h('li', null, glyph('swords'), h('span', null, h('b', null, `${LEAGUE_RANKED_PER_DAY} ranked bouts a day`), ' against named champions, each with a twist rule.')),
        h('li', null, glyph('chest'), h('span', null, h('b', null, 'Daily Spoils'), `: win ${LEAGUE_DAILY_WINS} bouts in a day for a Victory Chest.`)),
        h('li', null, glyph('ladder'), h('span', null, h('b', null, 'Weekly seasons'), ': a placement chest every week, up to Epic+.')),
        h('li', null, glyph('glory'), h('span', null, h('b', null, 'Aurora Vaults'), ` at Ember and Frost, plus the ${LEAGUE_FRAMES[top.frame!]} frame and title.`)))),
  ];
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
      body.replaceChildren(...lockedPreview());
      const go = button('Campaign', 'big wide glow', () => { sfx('tap'); app.reset('campaign'); }, 'swords');
      cta.replaceChildren(go);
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
    const title = bestTitle(l.titles);
    kids.push(h('section', { class: `lg-rank t-${r.tier.id}` },
      h('div', { class: 'lg-rank-em' }, emblem(r.index, 132, { cls: 'float' })),
      h('div', { class: 'lg-rank-txt' },
        title ? h('span', { class: 'lg-title-tag' }, title) : null,
        h('h2', { class: 'lg-rank-name' }, r.name),
        h('div', { class: 'lg-glory' }, glyph('glory'), h('b', { class: 'num' }, fmtN(g)), h('span', null, 'Glory')),
        divBar(g),
        h('small', { class: 'lg-next' }, r.next ? `Next: ${rankOf(r.next).name}` : 'The summit. Hold it.'),
        chips.length ? h('div', { class: 'lg-chips' }, ...chips) : null)));

    // today's ranked fights + Daily Spoils
    const left = rankedLeft(s, now);
    const resetIn = h('b', { class: 'num' }, fmtCountdown(DAY - (now % DAY)));
    tickers.push(() => { resetIn.textContent = fmtCountdown(DAY - (Date.now() % DAY)); });
    const sp = dailySpoils(s, now);
    kids.push(h('section', { class: 'lg-daily' },
      h('div', { class: 'lg-daily-row' },
        h('div', { class: 'lg-pips', 'aria-label': `${left} of ${LEAGUE_RANKED_PER_DAY} ranked fights left today` },
          ...Array.from({ length: LEAGUE_RANKED_PER_DAY }, (_, i) => h('i', { class: i < LEAGUE_RANKED_PER_DAY - left ? 'used' : '' }, glyph('swords')))),
        h('div', { class: 'lg-daily-t' },
          h('b', null, left > 0 ? `${left} ranked ${left === 1 ? 'bout' : 'bouts'} today` : 'Ranked bouts done today'),
          h('small', null, left > 0 ? `+${GLORY.ranked} bonus Glory and more XP each` : 'Spar for Glory. New ranked bouts in ', left > 0 ? null : resetIn))),
      spoilsMeter(sp.wins, sp.paid)));

    const fight = activeLeagueFight(s);
    if (fight) {
      const tw = getTwist(fight.opp.twist);
      kids.push(h('section', { class: 'lg-card lg-live' },
        h('h3', { class: 'lg-sub' }, 'Bout in progress'),
        h('div', { class: 'lg-ch sel' }, portrait(fight.opp), h('span', { class: 'lg-ch-t' }, h('b', null, fight.opp.name), h('small', null, fight.opp.epithet),
          h('span', { class: 'lg-twist' }, glyph('twist'), h('b', null, tw.name), h('span', null, tw.text))),
        h('span', { class: 'lg-ch-r' }, emblem(rankOf(fight.opp.glory).index, 40), h('small', { class: 'lg-ch-g' }, h('span', null, 'Glory '), h('b', { class: 'num' }, fmtN(fight.opp.glory)))))));
    } else {
      kids.push(h('h3', { class: 'lg-sub' }, 'Choose your challenger'));
      const list = h('div', { class: 'lg-chs', role: 'radiogroup', 'aria-label': 'Challengers' });
      const ranked = left > 0;
      for (const c of challengers(s)) {
        const win = gloryFor({ won: true, ranked, mine: g, theirs: c.glory, streak: l.streak ?? 0 }).total;
        const loss = gloryFor({ won: false, ranked, mine: g, theirs: c.glory, streak: 0 }).total;
        const tw = getTwist(c.twist);
        const card = h('button', { class: `lg-ch s-${c.slot}${picked === c.slot ? ' sel' : ''}`, type: 'button', role: 'radio', 'aria-checked': String(picked === c.slot),
          'aria-label': `${SLOT_LABEL[c.slot]}: ${c.name} ${c.epithet}, ${rankOf(c.glory).name}, ${c.glory} Glory. Twist: ${tw.name}, ${tw.text} Win ${win} Glory, lose ${Math.abs(loss)}.` },
        h('span', { class: 'lg-slot' }, SLOT_LABEL[c.slot]),
        portrait(c),
        h('span', { class: 'lg-ch-t' },
          h('b', null, c.name), h('small', null, c.epithet),
          h('span', { class: 'lg-twist' }, glyph('twist'), h('b', null, tw.name), h('span', null, tw.text))),
        h('span', { class: 'lg-ch-r' },
          emblem(rankOf(c.glory).index, 38),
          h('small', { class: 'lg-ch-g' }, h('span', null, 'Glory '), h('b', { class: 'num' }, fmtN(c.glory)))),
        odds(win, loss));
        card.addEventListener('click', () => { if (picked === c.slot) return; picked = c.slot; leagueSfx('leagueSelect'); buzz(6); render(); });
        list.append(card);
      }
      kids.push(list);
    }

    // this week's season ladder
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
    const full = h('button', { class: 'lg-link', type: 'button' }, 'Full standings and rewards');
    full.addEventListener('click', () => { sfx('tap'); openStandings(rows); });
    const rw = claimReward(s, { place, reward: seasonReward(place) });
    kids.push(h('section', { class: 'lg-card lg-season' },
      h('div', { class: 'lg-season-top' }, h('h3', { class: 'lg-sub' }, glyph('ladder'), 'This week'), h('span', { class: 'lg-ends' }, glyph('clock'), 'ends in ', endsEl)),
      h('div', { class: 'lg-place' },
        h('span', { class: 'lg-place-n' }, h('small', null, 'Live place'), h('b', { class: 'num' }, `#${place}`), h('span', null, `of ${rows.length}`)),
        h('span', { class: 'lg-place-rw' }, ...(fightsLeft > 0
          ? [h('small', null, `Fight ${fightsLeft} more ${fightsLeft === 1 ? 'bout' : 'bouts'} to earn a placement chest`)]
          : [h('small', null, 'If the week ended now'), h('span', { class: 'lg-place-chips' }, ...rewardChips(rw, 'sm', true))]))),
      ladder, full));

    // tier rewards
    const tiers = h('div', { class: 'lg-tiers' });
    TIERS.forEach((t, i) => {
      const reached = (l.bestTier ?? 0) >= i;
      const rwd = TIER_REWARDS[i];
      tiers.append(h('div', { class: `lg-tier t-${t.id}${reached ? ' got' : ''}${r.tierIndex === i ? ' here' : ''}${rwd?.chest === 'vault' ? ' vault' : ''}` },
        emblem(i * 3 + 2, 52, { divs: false, locked: !reached }),
        h('b', null, t.title),
        h('small', { class: 'num' }, `${fmtN(i * 3 * DIV_GLORY)}+ Glory`, reached && rwd ? h('span', { class: 'lg-got' }, ' · Earned') : r.tierIndex === i ? h('span', { class: 'lg-here' }, ' · You') : null),
        rwd ? h('div', { class: 'lg-tier-rw' }, ...rewardChips(rwd, 'sm', true)) : h('small', { class: 'lg-tier-rw none' }, 'Start')));
    });
    kids.push(h('section', { class: 'lg-card' }, h('h3', { class: 'lg-sub' }, glyph('crown'), 'Tier rewards'), h('p', { class: 'lg-fine left' }, 'Paid once, the first time you reach each tier. Ember and Frost hold Aurora Vaults.'), tiers));

    kids.push(h('section', { class: 'lg-card lg-how' }, h('h3', { class: 'lg-sub' }, 'How it works'),
      h('ul', null,
        h('li', null, `Win bouts for Glory. Every ${DIV_GLORY} Glory is a division; three divisions make a tier.`),
        h('li', null, `Your first ${LEAGUE_RANKED_PER_DAY} bouts each day are ranked: +${GLORY.ranked} Glory on a win.`),
        h('li', null, `Win ${LEAGUE_DAILY_WINS} bouts in a day (ranked or spar) for the Daily Spoils chest.`),
        h('li', null, 'Champions are tougher but pay more; win streaks add Glory.'),
        h('li', null, 'Losses never drop you out of a tier, and a fresh promotion is shielded once.'),
        h('li', null, 'Seasons end every Monday (UTC): a placement chest, then Glory drops one tier.'))));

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
        heroPortrait(lo.hero, lo.skin, 56), itemArt(lo.weapon, 26));
      loadout.addEventListener('click', () => { sfx('tap'); app.push('heroes', { pushed: true }); });
      const go = button(h('span', { class: 'lg-go' }, h('span', null, left > 0 ? 'Ranked bout' : 'Spar'), h('small', null, `vs ${c.name}`)), 'big wide glow', () => startBout());
      cta.replaceChildren(loadout, go);
    }
  };

  const ladderRow = (row: RivalRow, place: number): HTMLElement => h('li', { class: `${row.you ? 'you' : ''} p${Math.min(4, place)}` },
    h('span', { class: 'lg-lp num' }, String(place)),
    avatar(row.avatar),
    h('span', { class: 'lg-ln' }, h('b', null, row.you ? 'You' : row.name), row.you ? null : h('small', null, row.epithet)),
    emblem(row.rank, 26, { divs: false }),
    h('span', { class: 'lg-lg num' }, fmtN(row.glory)));

  const openStandings = (rows: RivalRow[]) => {
    const list = h('ol', { class: 'lg-ladder full' }, ...rows.map((r, i) => ladderRow(r, i + 1)));
    const crowned = (leagueOf(store.save).titles ?? []).includes('Season Champion');
    openModal(h('div', { class: 'panel lg-sheet' },
      h('div', { class: 'lg-sheet-top' }, h('h2', { class: 'ribbon small' }, 'This week'), iconBtn('close', 'Close', () => closeModal(), 'sm')),
      h('div', { class: 'lg-sheet-body scroll-y' }, list,
        h('h3', { class: 'lg-sub' }, 'Placement rewards'),
        h('p', { class: 'lg-fine left' }, `Fight at least ${LEAGUE_MIN_SEASON_FIGHTS} bouts in the week to qualify.`),
        h('div', { class: 'lg-prw' }, ...SEASON_BANDS.map((b) => h('div', null, h('b', null, b.label), h('span', null, ...rewardChips(seasonReward(b.upTo), 'sm', true))))),
        crowned ? null : h('div', { class: 'lg-prw crown' }, h('div', null, h('b', null, 'First 1st place'), h('span', null, ...rewardChips(FIRST_CROWN, 'sm', true))))),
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

function finalTable(rows: FinalRow[]): HTMLElement {
  const ol = h('ol', { class: 'lg-ladder lg-final' });
  let prev = 0;
  for (const r of rows) {
    if (prev && r.place > prev + 1) ol.append(h('li', { class: 'gap', 'aria-hidden': 'true' }, '···'));
    ol.append(h('li', { class: `${r.you ? 'you' : ''} p${Math.min(4, r.place)}` },
      h('span', { class: 'lg-lp num' }, String(r.place)),
      avatar(r.avatar),
      h('span', { class: 'lg-ln' }, h('b', null, r.you ? 'You' : r.name)),
      emblem(r.rank, 24, { divs: false }),
      h('span', { class: 'lg-lg num' }, fmtN(r.glory))));
    prev = r.place;
  }
  return ol;
}

function seasonModal(res: SeasonResult, after: () => void): void {
  leagueSfx('leagueSeason');
  const r = rankOf(res.glory);
  const podium = res.place <= 3;
  const reward = res.reward && !res.claimed ? claimReward(store.save, res) : res.reward;
  const crown = reward === FIRST_CROWN;
  const box = h('div', { class: `panel lg-seasonres${podium ? ' podium' : ''}${crown ? ' crown' : ''}` },
    h('h2', { class: 'ribbon small' }, 'Last week'),
    h('p', { class: 'lg-fine' }, `Final standings · ${res.key.replace('-W', ' · Week ')}`),
    h('div', { class: 'lg-sr-top' },
      h('div', { class: 'lg-sr-em' }, emblem(r.index, 84)),
      h('div', { class: 'lg-sr-place' }, h('small', null, 'You finished'), h('b', { class: 'num' }, `#${res.place}`), h('span', null, `of ${res.of} · ${r.name}`))),
    res.table?.length ? finalTable(res.table) : null,
    reward ? h('div', { class: 'lg-sr-rw' }, h('small', null, crown ? 'First crown: Aurora Vault' : 'Placement chest'), h('div', null, ...rewardChips(reward, 'md')))
      : h('p', { class: 'lg-fine' }, `Fight at least ${LEAGUE_MIN_SEASON_FIGHTS} bouts in a week to earn a placement chest.`),
    h('p', { class: 'lg-fine' }, 'This week has begun and your Glory dropped one tier. Climb back, and higher.'),
    button(res.reward && !res.claimed ? 'Claim' : 'Continue', 'gold wide glow', () => {
      const c = claimSeason(store.save);
      store.set(c.save);
      closeModal();
      if (res.reward && !res.claimed) {
        sfx('coin');
        if (c.result?.chests?.length) toast(c.result.reward?.chest === 'vault' ? 'Aurora Vault added' : 'Victory Chest added');
        celebrateXp(c.xpSummary ?? null, 300);
      }
      after();
    }));
  openModal(box, { dismissable: false });
  if ((podium || crown) && !reduced()) window.setTimeout(() => confetti(box, { count: 40 }), 250);
}

// ---------------------------------------------------------------- result + promotion ceremony

register('leagueresult', () => {
  const el = h('div', { class: 'lg-screen lg-result' });
  const res = leagueOf(store.save).last ?? null;
  if (!res) {
    el.append(h('div', { class: 'lg-bg', 'aria-hidden': 'true' }, h('i', { class: 'lg-aurora' })));
    return { el, onShow: () => { setTimeout(() => app.replace('league'), 0); } };
  }
  const won = res.won;
  el.classList.add(won ? 'win' : 'loss');
  const st = stage(battleBgKey(res.opp.chapter), 1280 / 850);
  st.el.style.filter = battleBgFilter(res.opp.chapter);
  el.append(st.el, h('div', { class: 'lg-res-veil', 'aria-hidden': 'true' }));

  const rb = rankOf(res.before);
  const ra = rankOf(res.after);
  const l = leagueOf(store.save);

  // top: the shared ribbon plaque and the bout line
  const plaque = ribbon(won ? 'Victory' : res.forfeit ? 'Forfeit' : 'Defeat');
  plaque.classList.add('lg-plaque');
  const sub = h('p', { class: 'lg-res-sub' }, h('span', null, res.ranked ? 'Ranked bout' : 'Spar'), h('i', { 'aria-hidden': 'true' }, '·'), h('b', null, `vs ${res.opp.name}`));

  // scene: your hero over the beaten rival (or the rival standing tall over you)
  const scene = h('div', { class: 'lg-res-scene', 'aria-hidden': 'true' });
  const lo = res.hero && res.weapon && getHero(res.hero) && getWeapon(res.weapon) ? { hero: res.hero, skin: res.skin ?? '', weapon: res.weapon } : store.save.loadout;
  const rig = buildRig({ hero: lo.hero, skin: lo.skin, weapon: lo.weapon, family: getWeapon(lo.weapon)?.family, pose: won ? 'victory' : 'guard', height: 210, breathe: true });
  rig.classList.add('lg-res-hero');
  const foe = h('div', { class: 'lg-res-foe' }, h('img', { src: img(enemyArtKey(res.opp.enemyId)), alt: '' }));
  scene.append(h('i', { class: 'lg-res-rays' }), h('i', { class: 'lg-res-floor' }), foe, rig);

  // rank card: emblem, name, one animated Glory value, the bar and its label
  const em = h('div', { class: 'lg-res-em' }, emblem(rb.index, 92));
  const rankName = h('h2', { class: 'lg-rank-name' }, rb.name);
  const gloryNum = h('b', { class: 'num' }, fmtN(res.before));
  const delta = h('span', { class: `lg-delta ${res.delta >= 0 ? 'up' : 'down'}` }, `${res.delta >= 0 ? '+' : '−'}${Math.abs(res.delta)}`);
  const bar = h('div', { class: `lg-bar big t-${rb.tier.id}` }, h('i', { style: { width: `${barPct(res.before, rb)}%` } }), h('b', { class: 'num' }, barLabel(res.before, rb)));
  const barFill = bar.firstChild as HTMLElement;
  const barTxt = bar.querySelector('b')!;
  barFill.style.transition = 'none';
  let shownRank = rb;
  const show = (g: number, as: RankInfo) => {
    gloryNum.textContent = fmtN(g);
    barFill.style.width = `${barPct(g, as)}%`;
    const t = barLabel(g, as);
    barTxt.textContent = t;
    bar.classList.toggle('full', t === 'Promoted!');
  };
  const setRank = (r: RankInfo) => {
    shownRank = r;
    em.replaceChildren(emblem(r.index, 92));
    rankName.textContent = r.name;
    bar.className = `lg-bar big t-${r.tier.id}`;
  };

  const rows = h('ul', { class: 'lg-rows' }, ...res.rows.map((r) => h('li', { class: r.value >= 0 ? 'up' : 'down' }, h('span', null, r.label), h('b', { class: 'num' }, `${r.value >= 0 ? '+' : '−'}${Math.abs(r.value)}`))));

  // streak flame, XP, chests
  const extra = h('div', { class: 'lg-res-extra' });
  if (won && res.streak >= 1) extra.append(h('span', { class: `lg-flame${res.streak >= 3 ? ' hot' : ''}`, 'aria-label': `${res.streak} win streak` }, glyph('streak', 'lg-g lg-flame-g'), h('b', { class: 'num' }, `×${res.streak}`), h('small', null, 'streak')));
  if (res.xp > 0) extra.append(rewardChip({ kind: 'xp', amount: res.xp }, { size: 'md' }));
  if (res.shieldUsed) extra.append(h('span', { class: 'lg-chip shield' }, glyph('shield'), 'Shield held your division'));
  if (res.floorHeld) extra.append(h('span', { class: 'lg-chip shield' }, glyph('shield'), `${rb.tier.name} floor held`));
  if (res.xpCapped) extra.append(h('small', { class: 'lg-fine' }, 'Daily league XP limit reached.'));

  // Daily Spoils
  const sp = dailySpoils(store.save, Date.now());
  const spoils = spoilsMeter(res.dayWins ?? sp.wins, res.spoils || sp.paid, res.spoils ? 'fresh' : '');

  // next tier preview (what the next climb pays)
  const nextBox = h('div', { class: 'lg-next-tier' });
  const fillNext = () => {
    const r = rankOf(res.after);
    if (!r.next) { nextBox.replaceChildren(h('span', { class: 'lg-nt-t' }, h('b', null, 'The summit'), h('small', null, 'Hold Frost Champion through the week.'))); return; }
    const nr = rankOf(r.next);
    const newTier = nr.tierIndex > (l.bestTier ?? 0) ? TIER_REWARDS[nr.tierIndex] : null;
    nextBox.replaceChildren(emblem(nr.index, 44, { locked: true }),
      h('span', { class: 'lg-nt-t' }, h('small', null, newTier ? 'Next tier' : 'Next division'), h('b', null, nr.name), h('span', { class: 'num' }, `${fmtN(r.next - res.after)} Glory to go`)),
      ...(newTier ? [h('span', { class: 'lg-nt-rw' }, ...rewardChips(newTier, 'sm', true).slice(0, 2))] : []));
  };
  fillNext();

  // the next challenger, teased
  const nextC = !activeLeagueFight(store.save) ? challengers(store.save).find((c) => c.slot === picked) ?? null : null;
  const left = rankedLeft(store.save, Date.now());
  const teaser = nextC ? h('div', { class: `lg-teaser s-${nextC.slot}` },
    portrait(nextC, 'sm'),
    h('span', { class: 'lg-teaser-t' }, h('small', null, `Next up · ${SLOT_LABEL[nextC.slot]}`), h('b', null, nextC.name),
      h('span', null, glyph('twist'), getTwist(nextC.twist).name)),
    emblem(rankOf(nextC.glory).index, 34, { divs: false })) : null;

  const card = h('section', { class: 'lg-card lg-res-card' },
    h('div', { class: 'lg-res-top' }, em, h('div', { class: 'lg-res-rk' }, rankName, h('div', { class: 'lg-glory' }, glyph('glory'), gloryNum, h('span', null, 'Glory'), delta), bar)),
    rows, extra.childElementCount ? extra : null, nextBox);

  const actions = h('div', { class: 'lg-actions two lg-res-actions' },
    button('Continue', 'plum wide', () => { sfx('tap'); app.back(); }),
    button(h('span', { class: 'lg-go' }, h('span', null, 'Next bout'), h('small', null, left > 0 ? `Ranked · ${left} left` : 'Spar')), 'gold wide glow lg-next-btn', () => nextBout()));

  const body = h('div', { class: 'lg-body lg-res-body scroll-y' }, h('div', { class: 'lg-res-head' }, plaque, sub), scene, card, spoils, teaser);
  el.append(body, h('div', { class: 'lg-cta lg-res-cta' }, actions));

  const nextBout = () => {
    if (!nextC) { app.back(); return; }
    const r = startLeagueFight(store.save, nextC.slot, Date.now());
    if (r.error) { app.back(); return; }
    store.set(r.save);
    leagueSfx('leagueVersus'); buzz([20, 30, 40]);
    const f = activeLeagueFight(store.save)!;
    versus(f.opp, f.ranked, () => app.replace('combat', { league: true }));
  };

  /** One animated Glory value drives the number, the bar and its label (they can never disagree). */
  const tally = (from: number, to: number, as: RankInfo, ms: number): Promise<void> => new Promise((done) => {
    if (ms <= 0 || from === to) { show(to, as); done(); return; }
    const t0 = performance.now();
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / ms);
      const e = 1 - Math.pow(1 - k, 3);
      show(Math.round(from + (to - from) * e), as);
      if (k < 1) requestAnimationFrame(step); else done();
    };
    requestAnimationFrame(step);
  });

  let played = false;
  const play = async () => {
    if (played) return; played = true;
    const fast = reduced();
    sfx(won ? 'victory' : 'defeat');
    if (!fast) {
      void anim(plaque, [{ transform: 'scale(1.6)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], { duration: 420, easing: 'cubic-bezier(.34,1.56,.64,1)', fill: 'both' });
      if (won) window.setTimeout(() => foe.classList.add('beaten'), 220);
      await wait(320);
      const lis = [...rows.children] as HTMLElement[];
      for (let i = 0; i < lis.length; i++) { lis[i].classList.add('in'); leagueSfx('leagueGlory', { n: i }); await wait(190); }
    } else [...rows.children].forEach((x) => x.classList.add('in'));
    if (fast && won) foe.classList.add('beaten');
    barFill.style.transition = '';
    if (res.promoted) {
      await tally(res.before, rb.next ?? res.after, rb, fast ? 0 : 750);
      if (!fast) await wait(260);
      await promotion(res);
      setRank(ra);
      barFill.style.transition = 'none'; show(ra.floor, ra); void bar.offsetWidth; barFill.style.transition = '';
      await tally(ra.floor, res.after, ra, fast ? 0 : 500);
    } else {
      await tally(res.before, Math.max(res.after, res.demoted ? rb.floor : res.after), rb, fast ? 0 : 750);
      if (res.demoted) { leagueSfx('leagueDemote'); setRank(ra); show(res.after, ra); toast(`Demoted to ${ra.name}`); }
      else if (res.shieldUsed) leagueSfx('leagueShield');
    }
    show(res.after, shownRank);
    if (res.spoils) { spoils.classList.add('pop'); if (!fast) rewardBurst(spoils, { rarity: 'rare', sound: false }); leagueSfx('leagueSpoils'); buzz([15, 25, 40]); }
    nextBox.classList.add('in');
    teaser?.classList.add('in');
    celebrateXp(res.xpSummary ?? null, 400);
    runeToast(res.runes, 'New tier rune');
  };

  /** Keep the whole hero (weapon included) inside the scene. */
  const fitHero = () => {
    rig.style.scale = '';
    const room = scene.clientHeight - 4;
    let top = Infinity, bot = -Infinity;
    rig.querySelectorAll('img').forEach((im) => { const b = im.getBoundingClientRect(); if (b.height) { top = Math.min(top, b.top); bot = Math.max(bot, b.bottom); } });
    if (room > 0 && bot > top) rig.style.scale = String(Math.max(0.4, Math.min(1, room / (bot - top))));
  };
  const onResize = () => { st.layout(); fitHero(); };
  return {
    el,
    onShow: () => { playMusic('home'); onResize(); requestAnimationFrame(fitHero); window.addEventListener('resize', onResize); void play(); },
    onHide: () => window.removeEventListener('resize', onResize),
  };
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
    const ov = h('div', { class: `lg-ceremony t-${ra.tier.id}${big ? ' tier' : ''}${rw?.chest === 'vault' ? ' vault' : ''}`, role: 'dialog', 'aria-label': `Promoted to ${ra.name}` },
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

/** The full "New mode unlocked" panel (opened from the unlock notice). */
function unlockPanel(): void {
  leagueSfx('leagueTierUp', { n: 2 }); buzz(40);
  const panel = h('div', { class: 'panel lg-announce' },
    h('div', { class: 'lg-ann-art', 'aria-hidden': 'true' }, h('i', { class: 'lg-aurora' }), emblem(15, 96, { divs: false, cls: 'float' }), emblem(17, 128, { divs: false, cls: 'float' }), emblem(9, 96, { divs: false, cls: 'float' })),
    h('small', null, 'New mode unlocked'),
    h('h2', { class: 'display' }, `The ${LEAGUE_NAME}`),
    h('p', null, `Duel rival champions for Glory. Climb from Iron to Frost Champion, win ${LEAGUE_DAILY_WINS} bouts a day for the Daily Spoils, and top the weekly season.`),
    h('div', { class: 'lg-actions two' },
      button('Later', 'plum wide', () => closeModal()),
      button('Enter', 'gold wide glow', () => { closeModal(); app.push('league'); })));
  openModal(panel);
}

/**
 * Unlock notice, once ever, on Home only, through the ONE announcement queue (src/ui/announce.ts), so it never shows over or
 * beside another notice or a modal. Tapping it opens the full panel. It never shares a session moment with the Belfry's own
 * unlock panel: it waits until that panel is at least BELFRY_GAP_MS behind (or was seen in an earlier session).
 */
const BELFRY_GAP_MS = 10 * 60_000;
let belfrySeenAt: number | null = null;
let queued = false;
function queueUnlockNotice(): void {
  queued = true;
  const el = h('div', { class: 'ik-toast r-legendary lg-unlock-note', role: 'status', 'aria-live': 'polite' },
    h('span', { class: 'ik-t-ic' }, emblem(17, 36, { divs: false })),
    h('span', { class: 'ik-t-txt' }, h('small', null, 'New mode unlocked'), h('b', null, LEAGUE_NAME)));
  announce(el, { only: ['home'], once: 'league:announced', ms: 6500, onTap: () => unlockPanel(), onShow: () => { leagueSfx('leaguePromote', { n: 2 }); buzz(20); } });
}
let calm = 0;
window.setInterval(() => {
  const s = store.save;
  if (!s) return;
  const belfry = !!s.flags['climb:announced'];
  if (belfrySeenAt === null) belfrySeenAt = belfry ? 0 : -1;
  else if (belfrySeenAt < 0 && belfry) belfrySeenAt = Date.now();
  const n = app.topName ?? '';
  if (queued || s.flags['league:announced'] || belfrySeenAt < 0 || Date.now() - belfrySeenAt < BELFRY_GAP_MS || n !== 'home' || announceBlocked() || s.pendingReveal || !leagueUnlocked(s)) { calm = 0; return; }
  calm += 400;
  if (calm >= 2200) { calm = 0; queueUnlockNotice(); }
}, 400);
