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
import { claimableCount, masteryStatus } from '../core/mastery';
import { getWeapon } from '../core/content/items';
import { rankCrest, openMastery } from './mastery';
import { levelBadge, celebrateXp } from './levelup';
import { claimCount as levelClaimCount, levelClaimText } from './level_home';
import { levelStatus } from '../core/level';
import { claimableContracts } from '../core/contracts';
import { dailyBoard } from '../core/daily3';
import { pityLine } from '../core/goals';
import { goalHooks, goalIcon, claimAllBar, chestInfoRow, openToday } from './goals';
import { recordBest, dailyStatus, claimDaily, freeChestStatus, claimFreeChest, pendingMilestones, claimMilestone, nextUnlockHint as nextHint, type DailyReward, type DailyStatus } from '../core/daily';
import { featClaimableCount, featSummary } from '../core/feats';
import { badgeEl } from './feat_badge';
import { chestArt, rewardIcon as kitIcon, flyToCounter } from './itemkit';
import { vaultCard, vaultPillArt, vaultPillNote } from './vault_card';

// ---------------------------------------------------------------- core (src/core/daily.ts)
export type { DailyReward, DailyStatus } from '../core/daily';
goalHooks.rewards = () => openRewards();
goalHooks.daily = () => openDaily();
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
  if (f?.ready && f.locked !== true) parts.push('free chest ready');
  const m = safe(() => core.pendingMilestones(s));
  if (m && m.length) parts.push(`${m.length} milestone reward${m.length > 1 ? 's' : ''}`);
  const lc = safe(() => levelClaimText(s));
  if (lc) parts.push(lc);
  if (safe(() => dailyBoard(s, Date.now())?.claimable)) parts.push('Today bonus ready');
  const cc = safe(() => claimableContracts(s).length);
  if (cc) parts.push(`${cc} contract${cc > 1 ? 's' : ''} done`);
  const mc = safe(() => claimableCount(s));
  if (mc) parts.push(`${mc} mastery reward${mc > 1 ? 's' : ''}`);
  return parts.length ? parts.join(', ') : null;
}

// ---------------------------------------------------------------- icons
const FLAME = '<svg viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg"><path fill="currentColor" stroke="#0a1119" stroke-width="2" stroke-linejoin="round" d="M16 2c1 5 8 8 8 16a8 8 0 0 1-16 0c0-4 2-6 3-8 1 2 2 3 3 3 0-4 0-7 2-11z"/><path fill="#fff1b0" d="M16 14c.5 3 4 4 4 8a4 4 0 0 1-8 0c0-2 1-3 2-4 1 1 1.5 1.5 2 1 0-2 0-3 0-5z"/></svg>';
const GIFT = '<svg viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg" stroke-linejoin="round" stroke-linecap="round"><g stroke="#0a1119" stroke-width="2"><rect x="4" y="12" width="24" height="16" rx="2" fill="currentColor"/><rect x="3" y="8" width="26" height="6" rx="2" fill="#f5d58c"/><path d="M16 8v20" fill="none" stroke="#c0392b" stroke-width="4"/><path d="M16 8c-6-6-10 0-6 1M16 8c6-6 10 0 6 1" fill="none" stroke="#c0392b" stroke-width="2.5"/></g></svg>';
const TROPHY = '<svg viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg" stroke-linejoin="round" stroke-linecap="round"><g fill="currentColor" stroke="#0a1119" stroke-width="2"><path d="M9 4h14v8a7 7 0 0 1-14 0z"/><path d="M9 7H4c0 6 2 8 5 8M23 7h5c0 6-2 8-5 8" fill="none"/><path d="M13 19h6v4h-6z"/><rect x="9" y="23" width="14" height="5" rx="1.5"/></g></svg>';

const tileText = (r: DailyReward): string => (r.kind === 'chest' ? 'Chest' : r.kind === 'tokens' ? `+${r.amount}` : r.kind === 'shield' ? 'Shield' : `Mastery +${r.amount}`);
const rewardArt = (r: DailyReward, size = 30): HTMLElement => {
  if (r.kind === 'chest') return chestArt('victory', size + 6, 'dl-ico');
  if (r.kind === 'tokens') return kitIcon({ kind: 'tokens', amount: r.amount ?? 0 }, size, {});
  if (r.kind !== 'shield') return kitIcon({ kind: 'mastery' }, size);
  return svg(r.kind === 'shield' ? ICONS.shield : ICONS.bolt, 'ico dl-ico');
};

// ---------------------------------------------------------------- Home widgets
/** True while the free chest is not offered yet (the scripted first chest has not been opened). */
const freeLocked = (f: { locked?: boolean } | null) => !!f && f.locked === true;

/** How many things wait in the Rewards hub: the daily gift, a ready free chest, and each claimable milestone. */
export function rewardsCount(): number {
  const d = dailyNow(), f = freeNow();
  return (safe(() => dailyBoard(store.save, Date.now())?.claimable) ? 1 : 0) + (safe(() => claimableContracts(store.save).length) ?? 0) + (d?.canClaim ? 1 : 0) + (f && !freeLocked(f) && f.ready ? 1 : 0) + milestonesNow().length + (safe(() => claimableCount(store.save)) ?? 0) + ((safe(() => levelClaimCount(store.save)) ?? 0) > 0 ? 1 : 0) + ((safe(() => featClaimableCount(store.save)) ?? 0) > 0 ? 1 : 0);
}

/** Claim the ready free chest and play the normal reveal (shared by the Rewards hub). */
function claimFreeAndOpen(from: HTMLElement | null): void {
  const f = freeNow();
  if (!f || freeLocked(f)) return;
  if (!f.ready) { sfx('tap'); buzz(6); toast(`Next free chest in ${clock(f.msLeft)}`); return; }
  const r = core.claimFreeChest(store.save, Date.now());
  if (!r.chestId) return;
  store.set(r.save);
  sfx('claim'); buzz([14, 24, 28]);
  if (from) rewardBurst(from, { rarity: 'rare', count: 14 });
  window.setTimeout(() => app.push('reveal', { chestId: r.chestId, from: 'home' }), store.reduced ? 0 : 380);
}

/**
 * One round Rewards button for the Home top row: the daily gift, the free chest and milestone claims live behind it.
 * A count badge says how many things are waiting; the streak flame shows when nothing is. Replaces the former
 * separate gift button, free-chest circle and pills (one control, one badge, no duplicated chest iconography).
 */
export function rewardsButton(): { el: HTMLButtonElement; update: () => void } | null {
  if (!dailyNow()) return null;
  const ic = h('span', { class: 'rb-ico', 'aria-hidden': 'true', html: GIFT });
  const flame = h('span', { class: 'rb-flame', 'aria-hidden': 'true', html: FLAME });
  const day = h('b', { class: 'rb-n num' });
  const badge = h('i', { class: 'rb-count num' });
  const el = h('button', { class: 'rail-btn rewards-btn', type: 'button' }, ic, flame, day, badge);
  let wasReady = -1;
  const update = () => {
    const d = dailyNow(); if (!d) return;
    const n = rewardsCount();
    el.classList.toggle('ready', n > 0);
    badge.hidden = n === 0;
    badge.textContent = String(n);
    const showStreak = n === 0 && d.streak >= 1;
    day.hidden = !showStreak; flame.hidden = !showStreak;
    day.textContent = String(Math.max(1, d.streak));
    el.setAttribute('aria-label', n > 0 ? `Rewards, ${n} ready. Open` : `Rewards. ${d.streak} day streak. Open`);
    if (wasReady === 0 && n > 0) { sfx('chestShake'); buzz([10, 40, 10]); }
    wasReady = n;
  };
  el.addEventListener('click', () => { sfx('tap'); buzz(8); openRewards(update); });
  update();
  return { el, update };
}

const TIMER_C = 2 * Math.PI * 15;
/** Small timer ring with the chest in the middle (Rewards hub row). */
function chestRing(): { el: HTMLElement; set: (progress: number, ready: boolean) => void } {
  const el = h('span', { class: 'fc-ring', 'aria-hidden': 'true' });
  el.innerHTML = `<svg viewBox="0 0 36 36"><circle class="bg" cx="18" cy="18" r="15"/><circle class="fg" cx="18" cy="18" r="15" stroke-dasharray="${TIMER_C.toFixed(2)}" stroke-dashoffset="${TIMER_C.toFixed(2)}"/></svg>`;
  el.append(chestArt('free', 24));
  const fg = el.querySelector('.fg') as SVGElement;
  return { el, set: (p, ready) => { fg.setAttribute('stroke-dashoffset', String(TIMER_C * (1 - Math.min(1, Math.max(0, p))))); el.classList.toggle('ready', ready); } };
}

/** The Rewards hub: every daily-style reward in one short list, ready ones first and glowing. */
export function openRewards(onChange?: () => void): void {
  let timer = 0;
  const list = h('div', { class: 'rw-list' });
  const allSlot = h('div', { class: 'rw-allslot' });
  const panel = h('div', { class: 'panel rwh-panel' }, ribbon('Rewards', true), allSlot, list, vaultCard(), chestInfoRow());
  const rows: Array<{ id: string; el: HTMLButtonElement; sub: HTMLElement; chip: HTMLElement; ring?: ReturnType<typeof chestRing> }> = [];

  const row = (id: string, art: HTMLElement, title: string, onTap: () => void) => {
    const sub = h('small', null, '');
    const chip = h('span', { class: 'rwh-chip' }, '');
    const el = h('button', { class: 'rwh-row', type: 'button', 'data-id': id }, art, h('span', { class: 'rwh-txt' }, h('b', null, title), sub), chip);
    el.addEventListener('click', () => { sfx('tap'); buzz(8); onTap(); });
    const r = { id, el, sub, chip, ring: undefined as ReturnType<typeof chestRing> | undefined };
    rows.push(r);
    return r;
  };

  const d0 = dailyNow();
  if (d0) row('daily', h('span', { class: 'rwh-ico gift', html: GIFT }), 'Daily gift', () => openDaily(onChange));
  const f0 = freeNow();
  let freeRow: ReturnType<typeof row> | null = null;
  if (f0 && !freeLocked(f0)) {
    const ring = chestRing();
    freeRow = row('free', ring.el, 'Free chest', () => { const was = !!freeNow()?.ready; claimFreeAndOpen(ring.el); if (was) closeModal(); });
    freeRow.ring = ring;
  }
  if (safe(() => dailyBoard(store.save, Date.now()))) row('today', goalIcon('chest', 40), 'Today', () => { closeModal(); openToday(onChange); });
  if ((safe(() => claimableContracts(store.save).length) ?? 0) > 0) row('contracts', goalIcon('tokens', 40), 'Contracts', () => { closeModal(); app.reset('journal', { tab: 'contracts' }); });
  row('level', levelBadge(levelStatus(store.save).level, { size: 40 }), 'Warden level', () => { closeModal(); app.push('level'); });
  row('mastery', rankCrest(masteryStatus(store.save, store.save.loadout.weapon).rank, { size: 40 }), 'Mastery', () => { closeModal(); openMastery(store.save.loadout.weapon); });
  if (milestonesNow().length) row('ms', h('span', { class: 'rwh-ico', html: TROPHY }), 'Milestones', () => openMilestones());
  row('feats', badgeEl('feat_badges', 40, 'gold'), 'Feats', () => { closeModal(); app.push('feats'); });

  const paint = () => {
    const d = dailyNow(), f = freeNow(), ms = milestonesNow();
    for (const r of rows) {
      let ready = false, sub = '', chip = '';
      if (r.id === 'daily' && d) {
        ready = d.canClaim; chip = ready ? 'Claim' : 'Claimed';
        sub = ready ? `Day ${d.day} of 7${d.streak > 0 ? ` · ${d.streak} day streak` : ''}` : `Next in ${clock(d.msUntilNext)}`;
      } else if (r.id === 'free' && f) {
        ready = f.ready; chip = ready ? 'Open' : 'Soon';
        sub = ready ? 'Ready to open' : `Ready in ${clock(f.msLeft)}`;
        r.ring?.set(f.progress, f.ready);
      } else if (r.id === 'today') {
        const b = dailyBoard(store.save, Date.now());
        ready = !!b?.claimable; chip = ready ? 'Claim' : b?.claimed ? 'Done' : `${b?.doneCount ?? 0}/3`;
        sub = ready ? 'All 3 goals done' : b?.claimed ? 'Bonus claimed' : b?.goals.find((g) => !g.done)?.title ?? '';
      } else if (r.id === 'contracts') {
        const n = safe(() => claimableContracts(store.save).length) ?? 0;
        ready = n > 0; chip = ready ? 'Claim' : 'View'; sub = ready ? `${n} contract${n > 1 ? 's' : ''} done` : 'Chapter tasks';
      } else if (r.id === 'level') {
        const ls = levelStatus(store.save);
        ready = ls.claimable.length > 0; chip = ready ? 'Claim' : 'View';
        sub = ready ? `${ls.claimable.length} reward${ls.claimable.length > 1 ? 's' : ''} ready` : ls.maxed ? `${ls.title}, max level` : `${ls.title}, ${ls.xpToNext} XP to level ${ls.level + 1}`;
      } else if (r.id === 'mastery') {
        const n = safe(() => claimableCount(store.save)) ?? 0;
        const st = masteryStatus(store.save, store.save.loadout.weapon);
        ready = n > 0; chip = ready ? 'Claim' : 'View';
        sub = ready ? `${n} reward${n > 1 ? 's' : ''} ready` : `${getWeapon(store.save.loadout.weapon)?.name ?? ''}: ${st.name}${st.next !== null ? `, ${st.next - st.xp} XP to rank ${st.rank + 1}` : ''}`;
      } else if (r.id === 'feats') {
        const n = safe(() => featClaimableCount(store.save)) ?? 0;
        ready = n > 0; chip = ready ? 'Claim' : 'View'; sub = ready ? `${n} tier${n > 1 ? 's' : ''} ready` : `Score ${safe(() => featSummary(store.save).score) ?? 0}`;
      } else if (r.id === 'ms') {
        ready = ms.length > 0; chip = 'Claim'; sub = `${ms.length} ready`;
      }
      r.el.classList.toggle('ready', ready);
      r.sub.textContent = sub; r.chip.textContent = chip;
    }
    // ready rows first, stable otherwise
    const ordered = rows.slice().sort((a, b) => Number(b.el.classList.contains('ready')) - Number(a.el.classList.contains('ready')));
    if (ordered.some((r, i) => list.children[i] !== r.el)) list.replaceChildren(...ordered.map((r) => r.el));
  };
  const paintAll = () => { allSlot.replaceChildren(...[claimAllBar(() => { paintAll(); onChange?.(); })].filter(Boolean) as HTMLElement[]); paint(); };
  paintAll();
  if (!rows.length) list.append(h('p', { class: 'ms-empty' }, 'Nothing to claim right now.'));
  timer = window.setInterval(() => { paint(); if (!!allSlot.firstChild !== ((claimAllBar(() => undefined)) !== null)) paintAll(); }, 1000);
  openModal(panel, { onClose: () => { window.clearInterval(timer); onChange?.(); } });
}

/** Pill under Play: the equipped weapon's Mastery rank and XP; glows with a dot when a reward is ready to claim. */
export function masteryPill(): HTMLButtonElement {
  const wid = store.save.loadout.weapon;
  const st = masteryStatus(store.save, wid);
  const n = safe(() => claimableCount(store.save)) ?? 0;
  const el = h('button', { class: 'pill-btn mastery-pill' + (n > 0 ? ' ready' : ''), type: 'button',
    'aria-label': n > 0 ? `Mastery: ${n} reward${n > 1 ? 's' : ''} ready. Open` : `Mastery: ${getWeapon(wid)?.name ?? ''} ${st.name}. Open` },
    rankCrest(st.rank, { size: 36, progress: st.progress }),
    h('span', { class: 'pb-txt' }, h('b', null, n > 0 ? `${n} reward${n > 1 ? 's' : ''} ready` : st.name),
      h('small', null, n > 0 ? 'Mastery' : st.next !== null ? `${st.next - st.xp} XP to rank ${st.rank + 1}` : 'Max rank')),
    n > 0 ? h('i', { class: 'rb-dot' }) : null);
  el.addEventListener('click', () => openMastery(wid));
  return el;
}

/** 'Epic+ within 4' / 'Next one is Epic+' for the chest pill. */
const pityShort = (): string => { const l = safe(() => pityLine(store.save).left) ?? 10; return l <= 1 ? 'Next one is Epic+' : `Epic+ within ${l}`; };

/** Pill under Play: the Victory Chests waiting to be opened (hidden when there are none). */
export function chestPill(): HTMLButtonElement | null {
  const n = store.save.chests.length;
  if (n < 1) return null;
  const el = h('button', { class: 'pill-btn open-chest ready', type: 'button', 'aria-label': `Open chest, ${n} waiting` },
    h('span', { class: 'fc-ring plain' }, vaultPillArt(34) ?? chestArt(safe(() => pityLine(store.save).left) === 1 ? 'epic' : 'victory', 34)),
    h('span', { class: 'pb-txt' }, h('b', null, n > 1 ? `Open chest ×${n}` : 'Open chest'), h('small', null, vaultPillNote() ?? pityShort())), h('i', { class: 'rb-dot' }));
  el.addEventListener('click', () => { sfx('tap'); buzz(8); app.push('victory', { chestOnly: true }); });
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
    celebrateXp(r.xp, 2000);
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
    if (after > before && tile && !store.reduced) {
      void flyToCounter(tile, 'tokens', after - before, { before, to: balance }).then(() => window.setTimeout(finish, 700));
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
  const body = h('div', { class: 'ms-list scroll-y scroll-fade' });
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
        celebrateXp(r.xp, 1400);
        sfx('claim'); squash(btn); confetti(row, { count: 20 }); rewardBurst(row, { rarity: 'epic', count: 14 });
        row.classList.add('claimed');
        void flyToCounter(row, 'tokens', store.save.tokens - before, { before });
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
