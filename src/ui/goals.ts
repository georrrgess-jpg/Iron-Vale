/**
 * Goals UI: the "Next up" card (Home), the Today pill and sheet, the victory/defeat "What's next" footer, and the Rewards hub
 * summary (claim-all, chest odds + pity). Logic lives in core/goals.ts and core/daily3.ts; styling in css/goals.css.
 * Screens that import each other cyclically (retention, rewards) register their openers here (`goalHooks`) instead of importing.
 */
import { h, svg, toast } from './dom';
import { ICONS } from './icons';
import { sfx, buzz } from '../game/audio';
import { store } from '../app/store';
import { app, openModal, closeModal } from '../app/app';
import { button, ribbon } from './components';
import { confetti, rewardBurst, squash, checkBadge } from './juice';
import { celebrateXp } from './levelup';
import { nextGoals, claimDailyBonus, claimables, claimEverything, pityLine, type DirectorGoal } from '../core/goals';
import { dailyBoard, ensureDaily3, type DailyBoard } from '../core/daily3';
import { dailyStatus, claimFreeChest, msUntilLocalMidnight } from '../core/daily';
import { levelStatus } from '../core/level';
import { homeMission, currentChestChapter } from '../core/progression';
import { makeChest, computeOdds, type ChestOdds } from '../core/chest';
import { rewardIcon as kitIcon, chestArt, xpIcon, rewardChip, chipPop, flyToCounter } from './itemkit';

/** Openers registered by modules that import this one (retention.ts: rewards hub, daily gift; home.ts: chest odds). */
export const goalHooks: { rewards?: () => void; daily?: () => void; odds?: (o: ChestOdds) => void } = {};

const safe = <T>(f: () => T): T | null => { try { return f(); } catch { return null; } };

// ---------------------------------------------------------------- shared bits

/** The reward picture for a goal icon key ('tokens' | 'chest' | 'xp' | 'level' | 'rank' | 'star' | 'gift' | 'item:<id>'), drawn with the item & reward kit. */
export function goalIcon(key: string, size = 40): HTMLElement {
  const box = (cls: string, ...kids: Array<Node | null>) => h('span', { class: `gi ${cls}`, 'aria-hidden': 'true', style: { width: `${size}px`, height: `${size}px` } }, ...kids);
  if (key.startsWith('item:')) return box('gi-item gi-kit', kitIcon({ kind: 'item', id: key.slice(5) }, size));
  if (key === 'chest' || key === 'gift') return box('gi-chest gi-kit', chestArt(key === 'gift' ? 'free' : 'victory', size));
  if (key === 'epicChest') return box('gi-chest gi-kit', chestArt('epic', size));
  if (key === 'tokens') return box('gi-coin gi-kit', kitIcon({ kind: 'tokens', amount: 50 }, size));
  if (key === 'xp') return box('gi-glyph gi-kit', xpIcon(Math.round(size * 0.8)));
  if (key === 'rank') return box('gi-glyph gi-kit', kitIcon({ kind: 'mastery' }, size));
  if (key === 'star') return box('gi-glyph', svg(ICONS.star, 'ico'));
  if (key === 'level') return box('gi-glyph', svg(ICONS.shield, 'ico'));
  return box('gi-glyph', svg(ICONS.bolt, 'ico'));
}

/** Open the screen / sheet a goal points at. One tap, no intermediate step. */
export function runGoalCta(g: DirectorGoal, after?: () => void): void {
  sfx('tap'); buzz(8);
  const { route, params, action } = g.cta;
  if (action === 'today') openToday(after);
  else if (action === 'free') {
    // claim and open in one tap (the same reveal the Rewards hub plays)
    const r = claimFreeChest(store.save, Date.now());
    if (!r.chestId) { goalHooks.rewards?.(); return; }
    store.set(r.save); sfx('claim'); buzz([14, 24, 28]); after?.();
    app.push('reveal', { chestId: r.chestId, from: 'home' });
  } else if (action === 'rewards') goalHooks.rewards?.();
  else if (action === 'daily') (goalHooks.daily ?? goalHooks.rewards)?.();
  else if (route === 'preview' || route === 'level' || route === 'mastery' || route === 'feats') app.push(route, params ?? {});
  else if (route) app.reset(route, params ?? {});
}

const KICKER: Record<DirectorGoal['kind'], string> = { ready: 'Ready now', almost: 'Almost there', next: 'Next up', collect: 'Waiting for you' };
const pct = (p: number) => Math.round(Math.max(0, Math.min(1, p)) * 100);

/** The goals to show on Home / result screens: the director's list without the plain "next mission" entry when `skipMission`. */
export function goalsNow(skipMission = false, nowMs = Date.now()): DirectorGoal[] {
  const l = safe(() => nextGoals(store.save, nowMs)) ?? [];
  return skipMission ? l.filter((g) => !g.id.startsWith('mission.')) : l;
}

// ---------------------------------------------------------------- Home: Next up card

/** One card: reward picture, what, how close, what it pays, and one big button. The whole card is the button. */
export function nextUpCard(g: DirectorGoal, after?: () => void): HTMLButtonElement {
  const p = pct(g.progress);
  const el = h('button', { class: `nextup k-${g.kind}`, type: 'button', 'aria-label': `${KICKER[g.kind]}: ${g.title}. ${g.detail}. Reward: ${g.reward.label}. ${g.cta.label}` },
    goalIcon(g.reward.icon, 44),
    h('span', { class: 'nu-txt' },
      h('small', null, KICKER[g.kind]),
      h('b', null, g.title),
      h('span', { class: 'nu-rw' }, h('em', null, 'Reward'), g.reward.label)),
    h('span', { class: 'nu-cta' }, g.cta.label),
    h('span', { class: 'nu-bar', 'aria-hidden': 'true' }, h('i', { style: { width: `${p}%` } })));
  el.addEventListener('click', () => runGoalCta(g, after));
  return el;
}

/** 'Today 1/3' pill (null before the board opens). Glows when the bonus is ready. */
export function todayPill(after?: () => void): HTMLButtonElement | null {
  const b = safe(() => dailyBoard(store.save, Date.now()));
  if (!b) return null;
  const left = b.goals.find((x) => !x.done);
  const dots = h('span', { class: 'td-dots', 'aria-hidden': 'true' }, ...b.goals.map((x) => h('i', { class: x.done ? 'on' : '' })));
  const el = h('button', { class: 'pill-btn today-pill' + (b.claimable ? ' ready' : ''), type: 'button',
    'aria-label': b.claimed ? 'Today: all 3 goals done and claimed. Open' : b.claimable ? 'Today: 3 of 3 done. Claim your bonus' : `Today: ${b.doneCount} of 3 goals done. Open` },
    dots,
    h('span', { class: 'pb-txt' }, h('b', null, b.claimed ? 'Today 3/3' : `Today ${b.doneCount}/3`),
      h('small', null, b.claimed ? 'Bonus claimed' : b.claimable ? 'Claim your bonus' : left ? left.title : '')),
    b.claimable ? h('i', { class: 'rb-dot' }) : null);
  el.addEventListener('click', () => { sfx('tap'); buzz(8); openToday(after); });
  return el;
}

/** Make sure today's board exists (stores it once per day). Cheap and safe to call on every Home show. */
export function touchBoard(): void {
  const s = safe(() => ensureDaily3(store.save, Date.now()));
  if (s && s !== store.save) store.set(s);
}

// ---------------------------------------------------------------- Today sheet

const hms = (ms: number): string => { const t = Math.max(0, Math.ceil(ms / 60000)); const hh = Math.floor(t / 60), mm = t % 60; return hh > 0 ? `${hh} h ${mm} min` : `${mm} min`; };

export function openToday(onChange?: () => void): void {
  touchBoard();
  const b0 = dailyBoard(store.save, Date.now());
  if (!b0) { toast('Clear your first mission to open Today'); return; }
  const list = h('div', { class: 'td-list' });
  const bonus = h('div', { class: 'td-bonus' });
  const act = h('div', { class: 'td-act' });
  const streak = h('button', { class: 'td-streak', type: 'button' });
  const foot = h('p', { class: 'td-foot' });
  const panel = h('div', { class: 'panel td-panel' }, ribbon('Today', true), list, bonus, act, streak, foot);

  const paint = () => {
    const b = dailyBoard(store.save, Date.now()) as DailyBoard;
    list.replaceChildren(...b.goals.map((g) => {
      const p = pct(g.progress / g.target);
      return h('div', { class: 'td-row' + (g.done ? ' done' : '') },
        h('span', { class: 'td-mark', 'aria-hidden': 'true' }, g.done ? checkBadge('td-check') : h('i', null)),
        h('span', { class: 'td-txt' }, h('b', null, g.title), h('small', null, g.detail), h('span', { class: 'td-bar', 'aria-hidden': 'true' }, h('i', { style: { width: `${p}%` } }))),
        h('span', { class: 'td-n num' }, g.done ? 'Done' : `${g.progress}/${g.target}`));
    }));
    bonus.className = 'td-bonus' + (b.claimable ? ' ready' : b.claimed ? ' claimed' : '');
    const head = h('span', { class: 'td-btxt' }, h('b', null, 'Finish all 3'),
      h('span', { class: 'td-rw', 'aria-label': `Victory Chest and ${b.reward.xp} XP` }, rewardChip({ kind: 'chest' }, { text: 'Chest' }), rewardChip({ kind: 'xp', amount: b.reward.xp })));
    bonus.replaceChildren(goalIcon('chest', 44), head);
    if (b.claimable) bonus.append(button('Claim', 'gold sm', () => claim(bonus.querySelector('.btn') as HTMLElement)));
    else bonus.append(h('span', { class: 'td-state num' }, b.claimed ? 'Claimed' : `${b.doneCount}/3`));
    // one tap to the thing that moves it: open a waiting chest for the chest goal, else play the mission Play would open
    const chestLeft = b.goals.some((g) => g.kind === 'chest' && !g.done) && store.save.chests.length > 0;
    act.replaceChildren(...(b.allDone ? [] : [chestLeft
      ? button('Open a chest', 'gold wide', () => { closeModal(); app.push('victory', { chestOnly: true }); }, 'chest')
      : button('Play', 'gold wide', () => { closeModal(); app.push('preview', { missionId: homeMission(store.save) }); })]));
    const d = dailyStatus(store.save, Date.now());
    const done = d.canClaim ? d.day - 1 : d.streak < 1 ? 0 : ((d.streak - 1) % 7) + 1;
    streak.replaceChildren(
      h('span', { class: 'td-sk' }, h('b', null, d.streak > 0 ? `${d.streak} day streak` : 'Daily streak'), h('small', null, d.canClaim ? 'Gift ready to claim' : 'Come back tomorrow for day ' + d.day)),
      h('span', { class: 'td-pips', 'aria-hidden': 'true' }, ...Array.from({ length: 7 }, (_, i) => h('i', { class: (i < done ? 'on' : '') + (d.canClaim && i === Math.min(6, d.day - 1) ? ' now' : '') + (i === 6 ? ' big' : '') }, String(i + 1)))));
    streak.setAttribute('aria-label', `Daily streak: ${d.streak} days. Open the daily gift`);
    foot.textContent = `New goals in ${hms(msUntilLocalMidnight(Date.now()))}. Progress comes from fights you win.`;
  };
  const claim = (btn: HTMLElement) => {
    const r = claimDailyBonus(store.save, Date.now());
    if (!r.ok) { paint(); return; }
    store.set(r.save);
    celebrateXp(r.xp, 1800);
    sfx('claim'); buzz([14, 24, 28]); squash(btn);
    confetti(bonus, { count: 26 }); rewardBurst(bonus, { rarity: 'epic', count: 14 });
    bonus.querySelectorAll('.ik-chip').forEach((c) => chipPop(c));
    paint();
    onChange?.();
    if (r.chestId) bonus.append(button('Open chest', 'plum sm', () => { closeModal(); app.push('victory', { chestOnly: true }); }, 'chest'));
  };
  streak.addEventListener('click', () => { sfx('tap'); closeModal(); window.setTimeout(() => goalHooks.daily?.(), 30); });
  paint();
  openModal(panel, { onClose: () => onChange?.() });
  app.modalLayer?.classList.add('td-back');
}

// ---------------------------------------------------------------- Victory / defeat footer

/** "What's next": the single best next goal after a fight, with a one-tap button. `skip` hides goals the screen already shows. */
export function whatsNext(skip: (g: DirectorGoal) => boolean = () => false): HTMLElement | null {
  const l = goalsNow(false).filter((g) => !skip(g));
  const g = l[0];
  if (!g) return null;
  const p = pct(g.progress);
  const el = h('button', { class: `vs-sec whatsnext k-${g.kind}`, type: 'button', 'aria-label': `What's next: ${g.title}. ${g.detail}. Reward: ${g.reward.label}. ${g.cta.label}` },
    goalIcon(g.reward.icon, 40),
    h('span', { class: 'wn-txt' }, h('small', null, g.kind === 'next' ? "What's next" : KICKER[g.kind]), h('b', null, g.title), h('span', { class: 'wn-d' }, g.detail)),
    h('span', { class: 'wn-cta' }, g.cta.label),
    g.progress > 0 && g.progress < 1 ? h('span', { class: 'nu-bar', 'aria-hidden': 'true' }, h('i', { style: { width: `${p}%` } })) : null);
  el.addEventListener('click', () => runGoalCta(g));
  return el;
}

// ---------------------------------------------------------------- Rewards hub extras

/** 'Claim all (N)' bar for the top of the Rewards hub (null when fewer than two things wait). Calls `done` after claiming. */
export function claimAllBar(done: () => void): HTMLElement | null {
  const items = safe(() => claimables(store.save, Date.now())) ?? [];
  if (items.length < 2) return null;
  const el = h('div', { class: 'rw-all' },
    h('span', { class: 'ra-txt' }, h('b', null, `${items.length} rewards ready`), h('small', null, items.slice(0, 3).map((i) => i.title).join(', ') + (items.length > 3 ? '...' : ''))),
    button('Claim all', 'gold sm', (e) => {
      const was = levelStatus(store.save);
      const r = claimEverything(store.save, Date.now());
      if (!r.claimed.length) { done(); return; }
      store.set(r.save);
      celebrateXp({ rows: [], total: r.xp, before: was, after: levelStatus(r.save), levelsGained: r.levelsGained }, 1800);
      sfx('claim'); buzz([14, 24, 28]);
      if (r.tokens > 0) void flyToCounter(e.currentTarget as HTMLElement, 'tokens', r.tokens, { before: store.save.tokens - r.tokens });
      confetti(e.currentTarget as HTMLElement, { count: 26 }); rewardBurst(e.currentTarget as HTMLElement, { rarity: 'epic', count: 14 });
      const bits = [r.tokens > 0 ? `+${r.tokens} tokens` : '', r.chests > 0 ? `${r.chests} chest${r.chests > 1 ? 's' : ''} to open` : '', r.xp > 0 ? `+${r.xp} XP` : ''].filter(Boolean);
      toast(`Claimed ${r.claimed.length}: ${bits.join(', ') || 'done'}`);
      done();
    }));
  return el;
}

/** Chest tier info row for the hub: 'Epic or better guaranteed within N chests' plus the odds. */
export function chestInfoRow(): HTMLElement {
  const pl = pityLine(store.save);
  const el = h('button', { class: 'rw-info', type: 'button', 'aria-label': `Chest odds. ${pl.text}` },
    goalIcon('chest', 40), h('span', { class: 'ri-txt' }, h('b', null, 'Chest odds'), h('small', null, pl.text)), h('span', { class: 'rwh-chip' }, 'Odds'));
  el.addEventListener('click', () => {
    sfx('tap'); buzz(8);
    const probe = makeChest(store.save, 'preview_probe', Math.max(1, currentChestChapter(store.save)), 'probe');
    const o = computeOdds(store.save, probe);
    goalHooks.odds?.(o);
  });
  return el;
}
