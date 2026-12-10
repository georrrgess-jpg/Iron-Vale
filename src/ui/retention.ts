/**
 * Retention UI for Home: the daily-gift streak (button + 7-day modal), the free-chest timer pill, the milestone
 * pill, the "next unlock" hint, and the dot text the bottom bar uses. All logic lives in src/core/daily.ts
 * (core workstream); it is resolved at build time with import.meta.glob. When that module is absent the
 * local stand-in (retention_stub.ts) keeps the UI working, and any single missing export just hides its widget.
 */
import './css/retention.css';
import { h, svg, toast } from './dom';
import { ICONS } from './icons';
import { img } from '../game/assets';
import { sfx, buzz } from '../game/audio';
import { store } from '../app/store';
import { app, openModal, closeModal } from '../app/app';
import { button, ribbon, compactNum } from './components';
import { countUp, flyTo, rewardBurst, confetti, checkBadge, squash, fillBar, bump, gainTokens } from './juice';
import type { SaveState } from '../core/types';
import { recordBest, dailyStatus, claimDaily, freeChestStatus, claimFreeChest, pendingMilestones, claimMilestone, nextUnlockHint as nextHint, type DailyReward, type DailyStatus } from '../core/daily';

// ---------------------------------------------------------------- core (src/core/daily.ts)
export type { DailyReward, DailyStatus } from '../core/daily';
const core = { dailyStatus, claimDaily, freeChestStatus, claimFreeChest, pendingMilestones, claimMilestone, nextUnlockHint: nextHint };
type Any = Record<string, unknown>;

const safe = <T>(f: () => T): T | null => { try { return f(); } catch { return null; } };
export const dailyNow = (): DailyStatus | null => safe(() => core.dailyStatus(store.save, Date.now()));
export const freeNow = () => safe(() => core.freeChestStatus(store.save, Date.now()));
export const milestonesNow = () => safe(() => core.pendingMilestones(store.save)) ?? [];

/** Tiles already earned this week: before today's tile while claimable, up to the claimed tile once claimed. */
const doneCount = (st: DailyStatus) => (st.canClaim ? st.day - 1 : st.streak < 1 ? 0 : ((st.streak - 1) % 7) + 1);
/** Tile index of today's reward (the one being claimed). */
const todayIdx = (st: DailyStatus) => Math.min(6, Math.max(0, st.day - 1));

/** "2:41:07" / "41:07" countdown text. */
export function clock(ms: number): string {
  const t = Math.max(0, Math.ceil(ms / 1000));
  const hh = Math.floor(t / 3600), mm = Math.floor((t % 3600) / 60), ss = t % 60;
  const p = (n: number) => String(n).padStart(2, '0');
  return hh > 0 ? `${hh}:${p(mm)}:${p(ss)}` : `${mm}:${p(ss)}`;
}

/** Text for the Home tab dot when anything is claimable (null = no dot). */
export function homeClaimText(s: SaveState): string | null {
  const parts: string[] = [];
  const d = safe(() => core.dailyStatus(s, Date.now()));
  if (d?.canClaim) parts.push('daily gift ready');
  const f = safe(() => core.freeChestStatus(s, Date.now()));
  if (f?.ready) parts.push('free chest ready');
  const m = safe(() => core.pendingMilestones(s));
  if (m && m.length) parts.push(`${m.length} milestone reward${m.length > 1 ? 's' : ''}`);
  return parts.length ? parts.join(', ') : null;
}

// ---------------------------------------------------------------- icons
const FLAME = '<svg viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg"><path fill="currentColor" stroke="#2a1630" stroke-width="2" stroke-linejoin="round" d="M16 2c1 5 8 8 8 16a8 8 0 0 1-16 0c0-4 2-6 3-8 1 2 2 3 3 3 0-4 0-7 2-11z"/><path fill="#fff1b0" d="M16 14c.5 3 4 4 4 8a4 4 0 0 1-8 0c0-2 1-3 2-4 1 1 1.5 1.5 2 1 0-2 0-3 0-5z"/></svg>';
const GIFT = '<svg viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg" stroke-linejoin="round" stroke-linecap="round"><g stroke="#2a1630" stroke-width="2"><rect x="4" y="12" width="24" height="16" rx="2" fill="currentColor"/><rect x="3" y="8" width="26" height="6" rx="2" fill="#f5d58c"/><path d="M16 8v20" fill="none" stroke="#c0392b" stroke-width="4"/><path d="M16 8c-6-6-10 0-6 1M16 8c6-6 10 0 6 1" fill="none" stroke="#c0392b" stroke-width="2.5"/></g></svg>';
const TROPHY = '<svg viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg" stroke-linejoin="round" stroke-linecap="round"><g fill="currentColor" stroke="#2a1630" stroke-width="2"><path d="M9 4h14v8a7 7 0 0 1-14 0z"/><path d="M9 7H4c0 6 2 8 5 8M23 7h5c0 6-2 8-5 8" fill="none"/><path d="M13 19h6v4h-6z"/><rect x="9" y="23" width="14" height="5" rx="1.5"/></g></svg>';

const tileText = (r: DailyReward): string => (r.kind === 'chest' ? 'Chest' : r.kind === 'tokens' ? String(r.amount) : r.kind === 'shield' ? 'Streak Shield' : `Mastery +${r.amount}`);
const rewardArt = (r: DailyReward, size = 30): HTMLElement => {
  if (r.kind === 'chest') return h('img', { class: 'dl-ico', src: img('chest_closed'), alt: '', style: { height: `${size + 4}px` } });
  if (r.kind === 'tokens') return h('i', { class: 'coin dl-coin', style: { width: `${size - 4}px`, height: `${size - 4}px` } });
  return svg(r.kind === 'shield' ? ICONS.shield : ICONS.bolt, 'ico dl-ico');
};

// ---------------------------------------------------------------- Home widgets
/** Round Home button: flame + the streak day, a pulsing dot while today's gift is waiting. */
export function dailyButton(): { el: HTMLButtonElement; update: () => void } | null {
  if (!dailyNow()) return null;
  const ic = h('span', { class: 'rb-ico', 'aria-hidden': 'true', html: GIFT });
  const flame = h('span', { class: 'rb-flame', 'aria-hidden': 'true', html: FLAME });
  const day = h('b', { class: 'rb-n num' });
  const dot = h('i', { class: 'rb-dot' });
  const el = h('button', { class: 'rail-btn daily', type: 'button' }, ic, flame, day, dot);
  const update = () => {
    const d = dailyNow(); if (!d) return;
    el.classList.toggle('ready', d.canClaim);
    day.textContent = String(Math.max(1, d.streak + (d.canClaim ? 0 : 0)));
    day.hidden = d.streak < 1;
    flame.hidden = d.streak < 1;
    dot.hidden = !d.canClaim;
    el.setAttribute('aria-label', d.canClaim ? `Daily gift ready, day ${d.day} of 7, ${d.streak} day streak. Open` : `Daily gift claimed. ${d.streak} day streak. Next in ${clock(d.msUntilNext)}`);
  };
  el.addEventListener('click', () => { sfx('tap'); buzz(8); openDaily(update); });
  update();
  return { el, update };
}

/** Pill: "Free chest" + countdown with a ring; ready = gold glow, shake, tap to open. */
export function freeChestPill(): { el: HTMLButtonElement; update: () => void; circle: HTMLButtonElement } | null {
  if (!freeNow()) return null;
  const C = 2 * Math.PI * 15;
  const build = (cls: string) => {
    const ringSvg = h('span', { class: 'fc-ring', 'aria-hidden': 'true' });
    ringSvg.innerHTML = `<svg viewBox="0 0 36 36"><circle class="bg" cx="18" cy="18" r="15"/><circle class="fg" cx="18" cy="18" r="15" stroke-dasharray="${C.toFixed(2)}" stroke-dashoffset="${C.toFixed(2)}"/></svg>`;
    ringSvg.append(h('img', { src: img('chest_closed'), alt: '' }));
    return ringSvg;
  };
  const ring = build('pill');
  const label = h('small', null, 'Free chest');
  const time = h('b', { class: 'num' }, '');
  const el = h('button', { class: 'pill-btn free-chest', type: 'button' }, ring, h('span', { class: 'pb-txt' }, label, time));
  // Short screens show the same control as a 48 px round button in the top row instead.
  const ring2 = build('circle');
  const circle = h('button', { class: 'rail-btn free-circle', type: 'button' }, ring2, h('i', { class: 'rb-dot' }));
  let wasReady: boolean | null = null;
  const update = () => {
    const f = freeNow(); if (!f) return;
    for (const r of [ring, ring2]) (r.querySelector('.fg') as SVGElement).setAttribute('stroke-dashoffset', String(C * (1 - Math.min(1, Math.max(0, f.progress)))));
    label.textContent = f.ready ? 'Free chest ready!' : 'Free chest in';
    time.textContent = f.ready ? 'Tap to open' : clock(f.msLeft);
    for (const b of [el, circle]) {
      b.classList.toggle('ready', f.ready);
      b.setAttribute('aria-label', f.ready ? 'Free chest ready. Open it' : `Free chest in ${clock(f.msLeft)}`);
    }
    (circle.querySelector('.rb-dot') as HTMLElement).hidden = !f.ready;
    if (wasReady === false && f.ready) { sfx('chestShake'); buzz([10, 40, 10]); }
    wasReady = f.ready;
  };
  const tap = () => {
    const f = freeNow();
    if (!f) return;
    if (!f.ready) { sfx('tap'); buzz(6); toast(`Next free chest in ${clock(f.msLeft)}`); return; }
    const r = core.claimFreeChest(store.save, Date.now());
    if (!r.chestId) return;
    store.set(r.save);
    sfx('claim'); buzz([14, 24, 28]);
    for (const b of [el, circle]) b.classList.remove('ready');
    rewardBurst(el.offsetParent ? el : circle, { rarity: 'rare', count: 14 });
    // short beat so the burst reads, then the normal reveal flow opens the chest
    window.setTimeout(() => app.push('reveal', { chestId: r.chestId, from: 'home' }), store.reduced ? 0 : 380);
    update();
  };
  el.addEventListener('click', tap); circle.addEventListener('click', tap);
  update();
  return { el, update, circle };
}

/** Pill: claimable milestone rewards (hidden when there are none). */
export function milestonePill(): HTMLButtonElement | null {
  const list = milestonesNow();
  if (!list.length) return null;
  const el = h('button', { class: 'pill-btn rewards ready', type: 'button', 'aria-label': `${list.length} milestone reward${list.length > 1 ? 's' : ''} to claim` },
    h('span', { class: 'pb-ico', html: TROPHY }), h('span', { class: 'pb-txt' }, h('small', null, 'Milestones'), h('b', { class: 'num' }, `${list.length} ready`)), h('i', { class: 'rb-dot' }));
  el.addEventListener('click', () => { sfx('tap'); buzz(8); openMilestones(); });
  return el;
}

/** "Sunsworn armor" + "12 stars to go" with a bar toward it; tap goes to where it is earned. */
export function nextUnlockHint(): HTMLElement | null {
  const hint = safe(() => core.nextUnlockHint(store.save));
  if (!hint || !hint.label || hint.progress <= 0) return null;
  const pct = Math.round(Math.min(1, Math.max(0, hint.progress)) * 100);
  const fill = h('i', { style: { width: `${pct}%` } });
  const el = h('button', { class: 'next-hint', type: 'button', 'aria-label': `Next unlock: ${hint.label}, ${hint.detail}, ${pct} percent. Open ${hint.where}` },
    h('span', { class: 'nh-ico', 'aria-hidden': 'true' }, svg(ICONS.lock, 'ico')),
    h('span', { class: 'nh-txt' }, h('b', null, hint.label, h('span', null, ` · ${hint.detail}`)), h('span', { class: 'nh-bar', 'aria-hidden': 'true' }, fill)),
    h('span', { class: 'nh-pct num' }, `${pct}%`));
  el.addEventListener('click', () => { sfx('tap'); buzz(8); app.reset(hint.route || 'campaign'); });
  requestAnimationFrame(() => fillBar(fill, 0, pct, 650, 250));
  return el;
}

// ---------------------------------------------------------------- Daily modal
export function openDaily(onChange?: () => void): void {
  const st0 = dailyNow();
  if (!st0) return;
  let timer = 0;
  const bal = h('b', { class: 'num fx-num' }, compactNum(store.save.tokens));
  const balance = h('div', { class: 'dl-bal', 'data-fly': 'tokens', 'aria-label': `${store.save.tokens} tokens` }, h('span', { class: 'coin' }), bal);
  const streakNum = h('b', { class: 'num fx-num' }, String(st0.streak));
  const flameEl = h('span', { class: 'dl-flame', html: FLAME });
  const sub = h('small', null, '');
  const streak = h('div', { class: 'dl-streak' + (st0.streak > 0 ? ' lit' : '') }, flameEl, h('span', null, streakNum, ' day streak'), sub);
  const tiles: HTMLElement[] = st0.rewards.map((r, i) => {
    const t = h('div', { class: 'dl-tile' + (i === 6 ? ' big' : ''), 'data-kind': r.kind }, h('small', null, `Day ${i + 1}`), rewardArt(r, i === 6 ? 40 : 30), h('b', { class: 'num' }, tileText(r)));
    return t;
  });
  const grid = h('div', { class: 'dl-grid' }, ...tiles);
  const foot = h('div', { class: 'dl-foot' });
  const panel = h('div', { class: 'panel dl-panel' }, ribbon('Daily Gift', true), h('div', { class: 'dl-head' }, streak, balance), grid, foot);

  const paint = () => {
    const st = dailyNow(); if (!st) return;
    const idx = todayIdx(st);
    const doneN = doneCount(st);
    // Days already earned this week show checked; today pulses while claimable.
    tiles.forEach((t, i) => {
      const done = i < doneN;
      t.classList.toggle('done', done);
      t.classList.toggle('today', st.canClaim && i === idx);
      if (done && !t.querySelector('.fx-check')) t.append(checkBadge('dl-check'));
      if (!done) t.querySelector('.fx-check')?.remove();
    });
    streak.classList.toggle('lit', st.streak > 0);
    sub.textContent = st.canClaim ? (st.streak > 0 ? 'Claim to keep it burning' : 'Claim to start a streak') : 'Come back tomorrow to keep it';
    if (st.shieldAvailable) sub.textContent += ' • shield ready';
    foot.replaceChildren();
    if (st.canClaim) {
      const claim = button('Claim', 'gold big wide glow', () => doClaim(claim), 'chest');
      claim.classList.add('dl-claim');
      foot.append(claim);
    } else {
      const wait = h('div', { class: 'dl-wait' }, h('small', null, 'Next gift in'), h('b', { class: 'num' }, clock(st.msUntilNext)));
      foot.append(wait);
      window.clearInterval(timer);
      timer = window.setInterval(() => {
        const s = dailyNow(); if (!s) return;
        if (s.canClaim) { window.clearInterval(timer); paint(); onChange?.(); return; }
        (wait.querySelector('b') as HTMLElement).textContent = clock(s.msUntilNext);
      }, 1000);
    }
  };

  const doClaim = (btn: HTMLElement) => {
    const before = store.save.tokens;
    const st = dailyNow(); if (!st) return;
    const idx = todayIdx(st);
    const r = core.claimDaily(store.save, Date.now());
    if (!r.claimed) { paint(); return; }
    store.set(r.save);
    onChange?.();
    sfx('dailyClaim'); buzz([16, 30, 22]);
    squash(btn);
    const tile = tiles[idx];
    const after = store.save.tokens;
    tile?.classList.add('claiming');
    if (tile) { confetti(tile, { count: 32 }); rewardBurst(tile, { rarity: r.reward.kind === 'chest' ? 'epic' : 'gold' }); }
    // streak tick-up with a flame flare
    const ns = dailyNow();
    const target = ns ? ns.streak : st.streak + 1;
    countUp(streakNum, st.streak, target, 500, { sound: false });
    flameEl.classList.add('flare'); sfx('streakFlame', { n: target });
    window.setTimeout(() => flameEl.classList.remove('flare'), 1200);
    const finish = () => { bal.textContent = compactNum(store.save.tokens); balance.setAttribute('aria-label', `${store.save.tokens} tokens`); };
    if (after > before && tile) {
      const n = Math.min(10, Math.max(3, Math.ceil((after - before) / 12)));
      void flyTo(tile, balance, 'coin', { count: n });
      countUp(bal, before, after, 900, { format: (v) => compactNum(Math.round(v)), onDone: finish });
    } else finish();
    paint();
    if (r.reward.kind === 'chest') {
      foot.append(button('Open chest now', 'plum sm wide', () => { closeModal(); app.push('victory', { chestOnly: true }); }, 'chest'));
    }
  };

  paint();
  openModal(panel, { onClose: () => { window.clearInterval(timer); onChange?.(); } });
  // tile entrance
  if (!store.reduced) tiles.forEach((t, i) => t.animate([{ opacity: 0, transform: 'translateY(12px) scale(.92)' }, { opacity: 1, transform: 'none' }], { duration: 260, delay: 60 + i * 40, easing: 'cubic-bezier(.34,1.4,.64,1)', fill: 'backwards' }));
}

// ---------------------------------------------------------------- Milestones modal

export function openMilestones(): void {
  const body = h('div', { class: 'ms-list scroll-y' });
  const draw = () => {
    const list = milestonesNow();
    if (!list.length) { body.replaceChildren(h('p', { class: 'ms-empty' }, 'All milestone rewards claimed.')); return; }
    body.replaceChildren(...list.map((m) => {
      const id = m.id;
      const row = h('div', { class: 'ms-row' }, h('span', { class: 'ms-ico', html: TROPHY }), h('div', { class: 'ms-txt' }, h('b', null, m.label), h('small', null, m.reward.label)));
      const btn = button('Claim', 'gold sm', () => {
        const before = store.save.tokens;
        const r = safe(() => core.claimMilestone(store.save, id));
        if (!r || !r.ok) { draw(); return; }
        store.set(r.save);
        sfx('claim'); squash(btn); confetti(row, { count: 20 }); rewardBurst(row, { rarity: 'epic', count: 14 });
        row.classList.add('claimed');
        gainTokens(row, before, store.save.tokens);
        window.setTimeout(draw, store.reduced ? 0 : 650);
      });
      row.append(btn);
      return row;
    }));
  };
  draw();
  openModal(h('div', { class: 'panel ms-panel' }, ribbon('Milestones', true), body), { onClose: () => undefined });
}

export { bump };

/**
 * Red dot on the Home tab while a daily gift, free chest or milestone reward is waiting. It is a second dot beside the
 * bar's own chest dot (the bar module is not touched): hidden on the active tab and whenever the bar's dot already shows.
 */
export function watchClaimDots(nav: HTMLElement): void {
  const btn = nav.querySelector<HTMLElement>('[data-tab="home"]');
  if (!btn) return;
  const dot = h('i', { class: 'nav-dot claim-dot', hidden: true });
  btn.append(dot);
  const refresh = () => {
    const text = homeClaimText(store.save);
    const own = btn.querySelector<HTMLElement>('.nav-dot:not(.claim-dot)');
    const show = !!text && !btn.classList.contains('on') && !(own && !own.hidden);
    if (dot.hidden === show) dot.hidden = !show;
  };
  store.subscribe(refresh);
  new MutationObserver(refresh).observe(btn, { attributes: true, attributeFilter: ['class', 'hidden'], subtree: true });
  window.setInterval(refresh, 5000);
  refresh();
}

export { bestStats, recordBest } from '../core/daily';
export type { FightStats, RecordKey } from '../core/daily';

const RECORD_TEXT: Record<string, string> = { bestStreak: 'New best streak!', bestDamage: 'New biggest hit!', comboRecord: 'New hero combo record!' };

/**
 * Fold a finished fight into the personal bests exactly once (guarded on the route params object) and return
 * the "New record" lines. The combat screen passes `fightStats` ({hero, streak, damage, perfects, won}) or an
 * already-computed `newRecords` list; with neither this is a no-op.
 */
export function fightRecords(params: Record<string, unknown> | undefined, won: boolean): string[] {
  if (!params) return [];
  let keys = params.newRecords as string[] | undefined;
  const stats = params.fightStats as import('../core/daily').FightStats | undefined;
  if (!keys && stats && !params.__recorded) {
    params.__recorded = true;
    try {
      const r = recordBest(store.save, { ...stats, won });
      store.set(r.save);
      keys = r.newRecords;
      params.newRecords = keys;
    } catch { keys = []; }
  }
  return (keys ?? []).map((k) => RECORD_TEXT[k]).filter(Boolean);
}
