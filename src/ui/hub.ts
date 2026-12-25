/**
 * The Home hub: the pieces screens/home.ts puts around the hero.
 *   idPlate      level ring around the hero portrait, name and XP (opens the Warden path)
 *   rewardsSpot  ONE entry for everything claimable: tap = collect it all, or open the waiting chests, or the Rewards hub
 *   playCard     what is next, who waits there, what it pays, and the one big button
 *   modesRow     Belfry, Bosses and Ranked once they are open, then the next thing to unlock
 *   todayCard    one rotating card with the reasons to play today
 *   Unlock road (sheet), the tab ceremony, and the short "while you were away" sheet.
 * Rules live in core/unlocks.ts and core/goals.ts; styling in css/shell.css.
 */
import { h, svg, wait, type Child } from './dom';
import { ICONS } from './icons';
import { app, closeModal } from '../app/app';
import { store } from '../app/store';
import { img } from '../game/assets';
import { sfx, buzz } from '../game/audio';
import { button, enemyArtKey } from './components';
import { bodyThumb } from './screens/preview';
import { openSheet } from './sheet';
import { noticeDue, noticeTold } from './announce';
import { chestEl } from './chest_art';
import { chestArt, rewardIcon as kitIcon, xpIcon } from './itemkit';
import { claimAllNow, missionHook, openToday, goalIcon } from './goals';
import { openRewards, freeNow, dailyNow, clock } from './retention';
import { bandStyle, openLevel, levelStatus } from './level_home';
import { claimables, type ClaimItem } from '../core/goals';
import { dailyBoard } from '../core/daily3';
import { profileFrame } from '../core/xp';
import { firstWinReady, freshUnlocks, markUnlocksSeen, nextUnlock, unlockOpen, unlockRoad, type UnlockView } from '../core/unlocks';
import { CHAPTERS, MISSIONS, chapterArt, getMission, isMissionCleared } from '../core/content/campaign';
import { getHero, getWeapon } from '../core/content/items';
import { homeMission, missionRewardPreview } from '../core/progression';
import { activeRun, climbUnlocked, weeklyBest, FLOORS } from '../core/run';
import { activeLeagueFight, leagueOf, leagueUnlocked, rankOf, rankedLeft } from '../core/league';
import { emblem } from './screens/league';
import { CHALLENGE_LIST, challengeUnlocked, challengeRecord } from './core_adapters';
import type { SaveState } from '../core/types';
import { uiArt, type UiArt } from './uiart';
import { runeArt } from './rune_art';
import { forgeOpen, freshRunes, needsForgeIntro } from '../core/runes';

const safe = <T>(f: () => T, d: T): T => { try { return f(); } catch { return d; } };
const tap = () => { sfx('tap'); buzz(8); };
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const claimNow = (): ClaimItem[] => safe(() => claimables(store.save, Date.now()), []);

export function battleArt(chapter: number): string {
  const c = img(`bg_battle_c${chapter}`) ? chapter : chapterArt(chapter).chapter;
  return img(`bg_battle_c${c}`) || img(`bg_map_c${c}`) || '';
}

// ---------------------------------------------------------------- top left: who you are

const RING = 2 * Math.PI * 21;
export function idPlate(from?: { level: number; progress: number }): HTMLButtonElement {
  const s = store.save, st = levelStatus(s), lo = s.loadout;
  const start = !from || store.reduced ? st.progress : from.level < st.level ? 0 : Math.min(from.progress, st.progress);
  const off = (p: number) => String(RING * (1 - Math.max(0, Math.min(1, p))));
  const ring = svg(`<svg viewBox="0 0 48 48" aria-hidden="true"><circle class="hr-bg" cx="24" cy="24" r="21"/><circle class="hr-fg" cx="24" cy="24" r="21" stroke-dasharray="${RING}" stroke-dashoffset="${off(start)}"/></svg>`, 'hr-svg');
  const crest = s.profileCrest ? img(s.profileCrest) : '';
  const el = h('button', { class: `hub-id${st.claimable.length ? ' ready' : ''}`, type: 'button', style: bandStyle(st.level),
    'aria-label': `Level ${st.level}, ${st.title}. ${st.maxed ? 'Maximum level' : `${st.xpToNext} XP to level ${st.level + 1}`}. Open the Warden path` },
  h('span', { class: 'hr', 'aria-hidden': 'true' }, ring,
    h('span', { class: 'hr-face', 'data-frame': profileFrame(s) ?? undefined }, h('img', { src: img(bodyThumb(lo.hero, lo.skin)), alt: '' })),
    crest ? h('img', { class: 'hr-crest', src: crest, alt: '' }) : null,
    h('b', { class: 'hr-lv num' }, String(st.level))),
  h('span', { class: 'hub-id-txt' }, h('b', null, `${st.title}`), h('small', { class: 'num' }, st.maxed ? 'Max level' : `${st.xpToNext.toLocaleString('en-US')} XP to ${st.level + 1}`)));
  if (start !== st.progress) {
    const fg = ring.querySelector<SVGElement>('.hr-fg');
    requestAnimationFrame(() => requestAnimationFrame(() => fg?.style.setProperty('stroke-dashoffset', off(st.progress))));
  }
  el.addEventListener('click', openLevel);
  return el;
}

// ---------------------------------------------------------------- the one Rewards entry

export function rewardsSpot(after: () => void): { el: HTMLButtonElement; update: () => void } | null {
  if (!isMissionCleared(store.save, MISSIONS[0].id) && !store.save.chests.length) return null;
  const art = h('span', { class: 'rs-art', 'aria-hidden': 'true' }, chestEl('victory', 60));
  const label = h('b', null), sub = h('small', { class: 'num' }), count = h('i', { class: 'rs-n num', 'aria-hidden': 'true' });
  const el = h('button', { class: 'hub-rewards rewards-btn', type: 'button' }, h('span', { class: 'rs-glow', 'aria-hidden': 'true' }), art, count, h('span', { class: 'rs-txt' }, label, sub));
  let sig = '';
  const update = () => {
    const s = store.save;
    const items = claimNow(), chests = s.chests.length, n = items.length + chests;
    const f = safe(freeNow, null);
    const soon = !n && f && !f.locked && !f.ready ? clock(f.msLeft) : '';
    const next = `${n}|${items.length}|${soon}`;
    if (next === sig) return;
    sig = next;
    el.classList.toggle('ready', n > 0);
    count.hidden = n === 0; count.textContent = n > 9 ? '9+' : String(n);
    label.textContent = 'Rewards';
    sub.textContent = n ? 'Ready' : soon || 'View';
    el.setAttribute('aria-label', items.length ? `Rewards: ${plural(items.length, 'reward')} ready. Collect all` : chests ? `Rewards: ${plural(chests, 'chest')} to open` : `Rewards.${soon ? ` Next free chest in ${soon}` : ''}`);
  };
  update();
  el.addEventListener('click', () => {
    buzz(8);
    if (claimNow().length) claimAllNow(el, after);
    else if (store.save.chests.length) { sfx('tap'); app.push('victory', { chestOnly: true }); }
    else { sfx('tap'); openRewards(after); }
  });
  return { el, update };
}

// ---------------------------------------------------------------- Play

export interface PlayPlan { missionId: string; resuming: boolean }
export function playPlan(s: SaveState = store.save): PlayPlan {
  const missionId = homeMission(s);
  return { missionId, resuming: !!s.activeEncounter && !s.activeEncounter.practice && s.activeEncounter.missionId === missionId };
}
export function startPlay(p: PlayPlan = playPlan()): void {
  if (p.resuming) app.push('combat', { resume: true });
  else app.push('preview', { missionId: p.missionId });
}

/** Chapter progress: eight pips, the last one the boss. */
export function chapterPips(chapter: number, currentId: string): HTMLElement {
  const s = store.save;
  const list = MISSIONS.filter((m) => m.chapter === chapter);
  const done = list.filter((m) => isMissionCleared(s, m.id)).length;
  return h('span', { class: 'ch-pips', role: 'img', 'aria-label': `${done} of ${list.length} missions cleared in this chapter` },
    ...list.map((m) => h('i', { class: `${isMissionCleared(s, m.id) ? 'done' : ''}${m.id === currentId ? ' now' : ''}${m.kind === 'boss' ? ' boss' : ''}` }, m.kind === 'boss' ? svg(ICONS.skull) : null)));
}

export function playCard(): { el: HTMLElement; foe: HTMLElement | null } {
  const s = store.save;
  const plan = playPlan(s);
  const m = getMission(plan.missionId)!;
  const ch = CHAPTERS[m.chapter - 1];
  const hook = missionHook(plan.missionId);
  const rp = missionRewardPreview(s, plan.missionId);
  const enc = m.encounters[plan.resuming ? s.activeEncounter!.encounterIndex : m.encounters.length - 1] ?? m.encounters[0];
  const foe = enc.enemy;
  const foeEl = h('span', { class: `pc-foe${m.kind === 'boss' ? ' boss' : ''}`, 'aria-hidden': 'true' }, h('img', { src: img(enemyArtKey(foe.id)), alt: '', draggable: 'false' }));
  const cleared = isMissionCleared(s, plan.missionId);
  const pay = h('span', { class: 'pc-pay' },
    h('span', { class: 'pc-loot' }, rp.kind === 'chest' ? chestArt('victory', 30) : kitIcon({ kind: 'item', id: rp.itemId }, 32), h('b', null, hook.strong)),
    h('span', { class: 'pc-xp num' }, xpIcon(18), h('b', null, `+${hook.xp}`)),
    hook.levelUp ? h('span', { class: 'pc-lv' }, 'Level up') : null);
  const fight = m.encounters.length > 1 ? (plan.resuming ? `Fight ${s.activeEncounter!.encounterIndex + 1} of ${m.encounters.length}` : plural(m.encounters.length, 'fight')) : '';
  const info = h('button', { class: 'pc-info', type: 'button', 'aria-label': `${plan.resuming ? 'In progress' : cleared ? 'Replay' : 'Next mission'}: ${m.chapter}-${m.index}, ${m.name}, against ${foe.name}. ${hook.lead}: ${hook.strong}, plus ${hook.xp} XP. Open the map` },
    h('span', { class: 'pc-kick' }, h('b', { class: 'num' }, `${m.chapter}-${m.index}`), h('span', null, ch.region)),
    h('span', { class: 'pc-name display' }, m.name),
    h('span', { class: 'pc-vs' }, m.kind === 'boss' ? svg(ICONS.skull) : svg(ICONS.swords), h('span', null, foe.name), fight ? h('small', null, fight) : null),
    pay);
  info.addEventListener('click', () => { tap(); app.reset('campaign'); });
  const cta = button(plan.resuming ? 'Resume' : 'Play', 'big wide gold glow', () => startPlay(plan));
  cta.classList.add('play-cta');
  const el = h('section', { class: `play-card${m.kind === 'boss' ? ' boss' : ''}` },
    h('span', { class: 'pc-art', 'aria-hidden': 'true', style: { backgroundImage: `url("${battleArt(m.chapter)}")` } }),
    foeEl, info, chapterPips(m.chapter, plan.missionId), cta);
  return { el, foe: foeEl };
}

// ---------------------------------------------------------------- modes

const kit = (name: UiArt, size = 40): HTMLElement => h('i', { class: uiArt(name), style: `--ua:${size}px`, 'aria-hidden': 'true' });
const modeTile = (o: { id: string; name: string; line: string; art: Node; hot?: boolean; locked?: boolean; label: string; go: () => void }): HTMLButtonElement => {
  const b = h('button', { class: `md-tile${o.hot ? ' hot' : ''}${o.locked ? ' locked' : ''}`, type: 'button', 'data-mode': o.id, 'aria-label': o.label },
    h('span', { class: 'md-art', 'aria-hidden': 'true' }, o.art), h('span', { class: 'md-txt' }, h('b', null, o.name), h('small', { class: 'num' }, o.line)));
  b.addEventListener('click', () => { tap(); o.go(); });
  return b;
};

/** Boss Challenges live in a panel on the campaign map: go there and open it. */
function openBosses(): void {
  app.reset('campaign');
  window.setTimeout(() => app.root.querySelector<HTMLElement>('[aria-label^="Boss challenges:"]')?.click(), store.reduced ? 0 : 240);
}

const MODE_SLOTS = 4;
export function modesRow(): HTMLElement | null {
  const s = store.save, now = Date.now();
  const tiles: HTMLElement[] = [];
  if (safe(() => climbUnlocked(s), false)) {
    const run = safe(() => activeRun(s), null), wk = safe(() => weeklyBest(s, now), null);
    tiles.push(modeTile({ id: 'belfry', name: 'Belfry', line: run ? `Floor ${Math.min(FLOORS, run.floor + 1)}` : wk?.runs ? `Best ${wk.floor}/${FLOORS}` : 'New tower', art: kit('belfry'), hot: !!run,
      label: run ? `The Belfry: climb in progress, floor ${run.floor + 1} of ${FLOORS}. Resume` : `The Belfry: climb ${FLOORS} floors. Open`, go: () => app.push(run ? 'climbrun' : 'climb') }));
  }
  if (safe(() => leagueUnlocked(s), false)) {
    const l = leagueOf(s), r = rankOf(l.glory ?? 0), left = rankedLeft(s, now), live = !!activeLeagueFight(s);
    tiles.push(modeTile({ id: 'league', name: 'Ranked', line: live ? 'In a bout' : l.results && !l.results.claimed ? 'Results' : left ? plural(left, 'fight') : r.name, art: emblem(r.index, 48, { divs: false }), hot: live || !!(l.results && !l.results.claimed),
      label: `Proving Grounds: ${r.name}. ${live ? 'A bout is in progress' : `${plural(left, 'ranked fight')} left today`}. Open`, go: () => app.push('league') }));
  }
  const bosses = safe(() => CHALLENGE_LIST.filter((c) => challengeUnlocked(s, c.id)), []);
  if (bosses.length) {
    const todo = bosses.filter((c) => !challengeRecord(s, c.id).cleared);
    tiles.push(modeTile({ id: 'bosses', name: 'Bosses', line: todo.length ? `${todo.length} to beat` : 'All beaten', art: kit('challenge'),
      label: `Boss Challenges: ${todo.length ? `${todo.length} to beat` : 'all beaten'}. Open`, go: openBosses }));
  }
  if (forgeOpen(s)) {
    const fresh = safe(() => freshRunes(s).length, 0), first = safe(() => needsForgeIntro(s), false);
    tiles.push(modeTile({ id: 'forge', name: 'Forge', line: first ? 'Just lit' : fresh ? `${fresh} new` : 'Runes', art: runeArt('cinder', 'common', 40), hot: first || fresh > 0,
      label: `The Forge: ${first ? 'runes are waiting' : fresh ? plural(fresh, 'new rune') : 'socket and strike runes'}. Open`, go: () => app.push('forge') }));
  }
  // four modes fill the row: from there on the next unlock is told by the Today card
  const nx = tiles.length < MODE_SLOTS ? nextUnlock(s) : null;
  if (nx) {
    tiles.push(modeTile({ id: 'unlock', name: nx.name, line: tiles.length ? plural(nx.left, 'win') : `${nx.when} to open`, art: nx.kind === 'hero' ? heroFace(nx) : kit('lock'), locked: true,
      label: `Next unlock: ${nx.name}, ${nx.when}. ${plural(nx.left, 'mission')} to go. See everything that opens`, go: () => openUnlockRoad() }));
  }
  return tiles.length ? h('div', { class: 'modes', 'data-n': String(tiles.length) }, ...tiles) : null;
}

const heroFace = (u: UnlockView): HTMLElement => {
  const id = u.id.slice(5);
  return h('span', { class: 'md-face' }, h('img', { src: img(`${id}_idle`), alt: '' }));
};

// ---------------------------------------------------------------- today (one rotating card)

interface TodaySlide { id: string; icon: Node; title: string; line: string; right?: Child; label: string; go: () => void }
export function todaySlides(after: () => void): TodaySlide[] {
  const s = store.save, now = Date.now();
  if (!isMissionCleared(s, MISSIONS[0].id)) return [];
  const out: TodaySlide[] = [];
  if (safe(() => firstWinReady(s, now), false)) {
    const lead = safe(() => levelStatus(s).xpToNext, 0);
    out.push({ id: 'firstwin', icon: xpIcon(26), title: 'First win today', line: lead ? 'Bonus XP on your next win' : 'Bonus on your next win', label: 'First win of the day pays bonus XP. Play', go: () => startPlay() });
  }
  const b = safe(() => dailyBoard(s, now), null);
  if (b && !b.claimed && !b.claimable) {
    const left = b.goals.find((g) => !g.done);
    if (left) out.push({ id: 'board', icon: goalIcon('chest', 28), title: left.title, line: `Today ${b.doneCount} of 3, pays a chest`, right: h('span', { class: 'td-dots', 'aria-hidden': 'true' }, ...[0, 1, 2].map((i) => h('i', { class: i < b.doneCount ? 'on' : '' }))),
      label: `Today: ${b.doneCount} of 3 goals done. Next: ${left.title}. Open`, go: () => openToday(after) });
  }
  if (safe(() => leagueUnlocked(s), false)) {
    const left = rankedLeft(s, now), l = leagueOf(s), r = rankOf(l.glory ?? 0);
    if (left > 0) out.push({ id: 'league', icon: emblem(r.index, 30, { divs: false }), title: `${plural(left, 'ranked fight')} left today`, line: r.next ? `${r.next - (l.glory ?? 0)} Glory to ${rankOf(r.next).name}` : r.name, label: `${plural(left, 'ranked fight')} left today. Open the Proving Grounds`, go: () => app.push('league') });
  }
  const nx = safe(() => climbUnlocked(s) && leagueUnlocked(s), false) ? nextUnlock(s) : null;
  if (nx) out.push({ id: 'road', icon: nx.kind === 'hero' ? heroFace(nx) : kit('lock', 28), title: nx.kind === 'hero' ? `${nx.name} joins next` : `${nx.name} opens next`, line: `${nx.when}, ${plural(nx.left, 'win')} to go`, label: `Next unlock: ${nx.name}. ${nx.when}. See everything that opens`, go: () => openUnlockRoad() });
  return out;
}

export function todayCard(after: () => void): { el: HTMLButtonElement; stop: () => void } | null {
  const slides = todaySlides(after);
  if (!slides.length) return null;
  let i = 0;
  const face = h('span', { class: 'td-face' });
  const pips = slides.length > 1 ? h('span', { class: 'td-pips', 'aria-hidden': 'true' }, ...slides.map(() => h('i'))) : null;
  const el = h('button', { class: 'today-card today-pill', type: 'button' }, face, pips);
  const draw = () => {
    const x = slides[i];
    face.replaceChildren(h('span', { class: 'td-ico', 'aria-hidden': 'true' }, x.icon), h('span', { class: 'td-txt' }, h('b', null, x.title), h('small', { class: 'num' }, x.line)), ...(x.right ? [x.right as Node] : []));
    el.dataset.slide = x.id;
    el.setAttribute('aria-label', x.label);
    pips?.querySelectorAll('i').forEach((p, k) => p.classList.toggle('on', k === i));
  };
  draw();
  el.addEventListener('click', () => { tap(); slides[i].go(); });
  const t = slides.length > 1 ? window.setInterval(() => {
    if (document.hidden || !el.isConnected) return;
    i = (i + 1) % slides.length;
    if (store.reduced) { draw(); return; }
    void face.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-8px)' }], { duration: 160, easing: 'ease-in' }).finished.then(() => {
      draw();
      face.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 220, easing: 'cubic-bezier(.2,.8,.25,1)' });
    }).catch(() => draw());
  }, 5600) : 0;
  return { el, stop: () => window.clearInterval(t) };
}

// ---------------------------------------------------------------- unlock road

export function openUnlockRoad(): void {
  const road = unlockRoad(store.save);
  const nx = road.find((u) => !u.open);
  const row = (u: UnlockView) => {
    const art = u.kind === 'hero' ? heroFace(u) : u.kind === 'menu' ? kit(`nav_${u.id as 'armory' | 'heroes' | 'journal'}`, 34) : u.id === 'forge' ? runeArt('cinder', 'common', 34) : kit(u.id === 'belfry' ? 'belfry' : u.id === 'league' ? 'grounds' : 'challenge', 34);
    return h('li', { class: `ur-row${u.open ? ' open' : ''}${u === nx ? ' next' : ''}` }, h('span', { class: 'ur-node', 'aria-hidden': 'true' }), h('span', { class: `ur-art k-${u.kind}`, 'aria-hidden': 'true' }, art),
      h('span', { class: 'ur-txt' }, h('b', null, u.name), h('small', null, u.line)),
      h('span', { class: 'ur-when' }, u.open ? svg(ICONS.check) : h('b', null, u.when), !u.open ? h('small', { class: 'num' }, plural(u.left, 'win')) : null));
  };
  const done = road.filter((u) => u.open).length;
  const p = openSheet({ title: 'What opens next', sub: `${done} of ${road.length} open`, cls: 'road-sheet', body: [h('ol', { class: 'ur-list' }, ...road.map(row))],
    foot: [button(playPlan().resuming ? 'Resume' : 'Play', 'wide gold', () => { closeModal(); startPlay(); })] });
  requestAnimationFrame(() => { const n = p.querySelector<HTMLElement>('.ur-row.next'), b = p.querySelector<HTMLElement>('.sh-body'); if (n && b) b.scrollTop = Math.max(0, n.offsetTop - 90); });
}

/**
 * The small ceremony when a menu opens: its tab (dim, with a lock, until now) pops into colour with a ring and a one-line callout.
 * Runs on Home only, one per visit order, never blocks a tap. Returns true when something played.
 */
export async function playUnlocks(host: HTMLElement): Promise<boolean> {
  const list = freshUnlocks(store.save);
  if (!list.length || !noticeDue()) return false; // another notice had this visit: the callout waits for the next one
  store.set(markUnlocksSeen(store.save, list.map((u) => u.id)));
  noticeTold();
  const tabOf = (u: UnlockView) => app.nav.el.querySelector<HTMLElement>(`.nav-tab[data-tab="${u.route?.tab ?? ''}"]`);
  const tabs = list.map(tabOf).filter((t): t is HTMLElement => !!t);
  tabs.forEach((t) => t.classList.add('opening'));
  app.nav.refreshLocks();
  // Several menus may have opened since the last visit: one callout names them all, never a queue of them.
  const names = list.map((u) => u.name), many = names.length > 1;
  const title = many ? `${names.length} new menus` : `${names[0]} is open`;
  const line = many ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]} are open` : list[0].line;
  for (const u of list.slice(0, 1)) {
    const tab = tabOf(u);
    if (!tab) continue;
    if (!store.reduced) await wait(260);
    sfx('perk'); buzz([12, 30, 18]);
    const call = h('button', { class: 'nav-call', type: 'button', style: { '--nx': '0' } as never }, h('b', null, title), h('span', null, line));
    const r = tab.getBoundingClientRect(), a = app.root.getBoundingClientRect();
    app.root.appendChild(call);
    const cx = r.left + r.width / 2 - a.left, w = call.offsetWidth;
    const left = Math.max(10, Math.min(a.width - w - 10, cx - w / 2));
    call.style.left = `${left}px`; call.style.bottom = `${a.bottom - r.top + 10}px`; call.style.setProperty('--tip', `${cx - left}px`);
    const go = () => { call.remove(); if (u.route?.tab) app.reset(u.route.tab); };
    call.addEventListener('click', go);
    const t0 = performance.now();
    while (call.isConnected && performance.now() - t0 < 3400 && app.topName === 'home' && !app.modalLayer) await wait(120);
    call.classList.add('out');
    window.setTimeout(() => call.remove(), 180);
  }
  tabs.forEach((t) => t.classList.remove('opening'));
  void host;
  return true;
}

// ---------------------------------------------------------------- while you were away

const SEEN_AT = 'ironvale.lastSeen';
const AWAY_MS = 4 * 3_600_000;
let awayDone = false;
export function stampSeen(): void { try { localStorage.setItem(SEEN_AT, String(Date.now())); } catch { /* private mode: no away card */ } }
/** Once per session, after four hours or more away: what is ready, in one short sheet. */
export function maybeAway(after: () => void): boolean {
  if (awayDone) return false;
  awayDone = true;
  let last = 0;
  try { last = Number(localStorage.getItem(SEEN_AT) ?? 0); } catch { last = 0; }
  stampSeen();
  if (!last || Date.now() - last < AWAY_MS || app.modalLayer || !isMissionCleared(store.save, MISSIONS[1].id)) return false;
  const s = store.save, items = claimNow(), chests = s.chests.length;
  const rows: HTMLElement[] = [];
  const line = (icon: Node, title: string, sub: string) => rows.push(h('li', null, h('span', { class: 'aw-ico', 'aria-hidden': 'true' }, icon), h('span', null, h('b', null, title), h('small', null, sub))));
  for (const it of items.slice(0, 3)) line(goalIcon(it.icon, 34), it.title, it.detail);
  if (items.length > 3) line(goalIcon('gift', 34), `${items.length - 3} more`, 'Collected together');
  if (!items.length && chests) line(chestArt('victory', 34), plural(chests, 'chest'), 'Ready to open');
  const left = safe(() => (leagueUnlocked(s) ? rankedLeft(s, Date.now()) : 0), 0);
  if (left) line(emblem(rankOf(leagueOf(s).glory ?? 0).index, 34, { divs: false }), plural(left, 'ranked fight'), 'New bouts for today');
  if (!rows.length) return false;
  noticeTold();
  const d = safe(dailyNow, null);
  const m = getMission(homeMission(s))!;
  const w = getWeapon(s.loadout.weapon);
  openSheet({ title: 'Welcome back', sub: d && d.streak > 1 ? `Day ${d.streak} in a row` : `${getHero(s.loadout.hero)?.name ?? 'Your hero'} is ready${w ? ` with ${w.name}` : ''}`, cls: 'away-sheet',
    body: [h('ul', { class: 'aw-list' }, ...rows), h('p', { class: 'aw-next' }, 'Next: ', h('b', null, `${m.chapter}-${m.index} ${m.name}`))],
    foot: items.length || chests
      ? [button(items.length ? 'Collect all' : 'Open chests', 'gold wide', (e) => { const o = e.currentTarget as HTMLElement; if (items.length) claimAllNow(o, after); else { closeModal(); app.push('victory', { chestOnly: true }); } })]
      : [button('Play', 'gold wide', () => { closeModal(); startPlay(); })] });
  return true;
}

export { unlockOpen };
