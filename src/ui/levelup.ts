/**
 * Level-up moments: the full-screen LEVEL UP celebration (rays, shield badge number roll, shockwave, pooled particles,
 * banner stamp, band ceremony, reward cards with Claim / Later), the lighter rank celebration used for weapon and hero
 * mastery, the shield badge shared with the XP tally, and the "pending level-up" bookkeeping for flows that were
 * interrupted (a save flag `lvlp:<level>` stays true until the player has actually seen that level-up).
 *
 * Rules: transform/opacity only (no animated filters), pooled particles (<= 40 live, <= 14 on a slow device) through
 * juice.createEmitter, nothing animates under reduced motion (simple fades, rank colours kept), Screen flash and Screen shake
 * settings are honoured, sound and haptics go through the shared audio helpers. Tap the dim backdrop to fast-forward.
 */
import { h, svg } from './dom';
import { app, closeModal } from '../app/app';
import { store } from '../app/store';
import { sfx, buzz, vo } from '../game/audio';
import { ICONS } from './icons';
import { button } from './components';
import { createEmitter, watchFrameBudget, shakeNode, countUp, gainTokens, squash, confetti, bump } from './juice';
import { itemRarity } from '../core/content/items';
import type { Rarity } from '../core/types';
import { LEVEL_BANDS, LEVEL_BAND_SIZE, LEVEL_MAX } from '../core/balance';
import { rewardForLevel, claimLevelReward, levelStatus, type LevelReward, type XpSummary } from '../core/level';
import { rewardIcon as kitIcon, rewardToast } from './itemkit';
import { chestEl } from './chest_art';

// ---------------------------------------------------------------- bands
interface BandLook { name: string; c: string; hi: string; lo: string }
/** One palette per rank band (Ash, Salt, Slag, Glass, Storm, Crown): main, highlight, shadow. */
const LOOK: BandLook[] = [
  { name: 'Ash', c: '#a7b6c8', hi: '#eef4fa', lo: '#4a5a6e' },
  { name: 'Salt', c: '#7fc8ee', hi: '#e2f6ff', lo: '#2c6a8d' },
  { name: 'Slag', c: '#ff8a4c', hi: '#ffe0bd', lo: '#9a3d12' },
  { name: 'Glass', c: '#5fe0d2', hi: '#d9fff9', lo: '#15746c' },
  { name: 'Storm', c: '#4f8cff', hi: '#dce9ff', lo: '#1c3a8a' },
  { name: 'Crown', c: '#f7c24a', hi: '#fff3bf', lo: '#8a5a12' },
];
/** Band index (0 = Ash) of a level. */
export const bandOf = (level: number): number => Math.max(0, Math.min(LEVEL_BANDS.length - 1, Math.floor((Math.max(1, level) - 1) / LEVEL_BAND_SIZE)));
export const bandName = (level: number): string => LEVEL_BANDS[bandOf(level)] ?? LOOK[0].name;
/** CSS variables carrying a level's band colours (put on any container). */
export function bandVars(level: number): Record<string, string> {
  const l = LOOK[bandOf(level)] ?? LOOK[0];
  return { '--bd': l.c, '--bd-hi': l.hi, '--bd-lo': l.lo };
}
const bandStyle = (level: number): string => Object.entries(bandVars(level)).map(([k, v]) => `${k}:${v}`).join(';');

/** Shield badge with the level number; `.lb-n` holds the number (two spans while it rolls). CSS only, no images. */
export function levelBadge(level: number, o: { size?: number; cls?: string } = {}): HTMLElement {
  const el = h('span', { class: `lb ${o.cls ?? ''}`.trim(), style: `${bandStyle(level)}${o.size ? `;--bs:${o.size}px` : ''}`, role: 'img', 'aria-label': `Level ${level}` });
  el.innerHTML = '<svg viewBox="0 0 64 76" aria-hidden="true"><path class="lb-out" d="M32 2 61 12v26c0 19-13 32-29 37C16 70 3 57 3 38V12Z"/><path class="lb-in" d="M32 8 55 16v22c0 15-10 25-23 30C19 63 9 53 9 38V16Z"/><path class="lb-shine" d="M32 8 55 16v13c-9 5-37 5-46 0V16Z"/></svg>';
  el.append(h('b', { class: 'lb-n num', 'aria-hidden': 'true' }, h('span', { class: 'lb-cur' }, String(level))));
  return el;
}
/** Set a badge's number and band colours without animating. */
export function setBadge(badge: HTMLElement, level: number): void {
  const n = badge.querySelector<HTMLElement>('.lb-n');
  if (n) n.replaceChildren(h('span', { class: 'lb-cur' }, String(level)));
  for (const [k, v] of Object.entries(bandVars(level))) badge.style.setProperty(k, v);
  badge.setAttribute('aria-label', `Level ${level}`);
}
/** Roll a badge's number to `level` (old one slides up, new one rises with a bounce); returns when it has landed. */
export function rollBadge(badge: HTMLElement, level: number, ms = 260): void {
  const n = badge.querySelector<HTMLElement>('.lb-n');
  if (!n) return;
  const old = n.querySelector<HTMLElement>('.lb-cur');
  const nu = h('span', { class: 'lb-cur' }, String(level));
  badge.setAttribute('aria-label', `Level ${level}`);
  for (const [k, v] of Object.entries(bandVars(level))) badge.style.setProperty(k, v);
  if (store.reduced) { n.replaceChildren(nu); return; }
  n.append(nu);
  nu.animate([{ transform: 'translateY(70%) scale(.7)', opacity: 0 }, { transform: 'translateY(-6%) scale(1.22)', opacity: 1, offset: 0.62 }, { transform: 'none', opacity: 1 }], { duration: ms, easing: 'cubic-bezier(.3,.9,.4,1)', fill: 'both' });
  if (old) {
    const a = old.animate([{ transform: 'none', opacity: 1 }, { transform: 'translateY(-70%) scale(.7)', opacity: 0 }], { duration: ms * 0.7, easing: 'ease-in', fill: 'both' });
    a.onfinish = () => old.remove();
  }
}

// ---------------------------------------------------------------- pending flags
const PEND = /^lvlp:(\d+)$/;
/** Remember that levels `from+1..to` were earned and not yet celebrated (cleared once the player has seen them). */
export function markPending(from: number, to: number): void {
  if (to <= from) return;
  const flags = { ...store.save.flags };
  for (let l = from + 1; l <= to; l++) flags[`lvlp:${l}`] = true;
  store.set({ ...store.save, flags });
}
export function clearPending(levels: number[]): void {
  const flags = { ...store.save.flags };
  let any = false;
  for (const l of levels) if (flags[`lvlp:${l}`]) { delete flags[`lvlp:${l}`]; any = true; }
  if (any) store.set({ ...store.save, flags });
}
const pendingLevels = (): number[] => Object.keys(store.save.flags).map((k) => (store.save.flags[k] ? PEND.exec(k) : null)).filter((m): m is RegExpExecArray => !!m).map((m) => Number(m[1])).sort((a, b) => a - b);

// ---------------------------------------------------------------- shared bits
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const RARITY_OF: Record<string, 'common' | 'rare' | 'epic' | 'legendary'> = { tokens: 'common', chest: 'rare', epicChest: 'epic', skin: 'epic', crest: 'rare', title: 'legendary', frame: 'rare', perk: 'rare' };
/** Rarity styling of a level reward card. */
export function rewardRarity(r: LevelReward): Rarity {
  if (r.kind === 'skin' && r.id) return itemRarity(r.id) ?? 'epic';
  return RARITY_OF[r.kind] ?? 'common';
}
/** Small icon (or art) for a reward, drawn with the item & reward kit: minted coins, chest by tier, framed skin art, band shield, frame ring, perk bolt. */
export function rewardIcon(r: LevelReward, size = 40): HTMLElement {
  const box = h('span', { class: `rw-ic k-${r.kind}`, style: `--s:${size}px`, 'aria-hidden': 'true' });
  if (r.kind === 'title') box.append(levelBadge(Math.max(1, r.level), { size: Math.round(size * 0.86) }));
  else if (r.kind === 'skin' && r.id) box.append(kitIcon({ kind: 'skin', id: r.id }, size));
  else if (r.kind === 'tokens' || r.kind === 'chest' || r.kind === 'epicChest' || r.kind === 'frame' || r.kind === 'perk') box.append(kitIcon({ kind: r.kind, amount: r.amount }, size));
  else box.append(svg(ICONS.star, 'ico'));
  // Warden levels 20/40/60 also grant an Aurora Vault: its chest rides on the Epic+ chest's corner
  if (r.vault) { box.classList.add('has-vault'); box.append(chestEl('vault', Math.round(size * 0.62), 'rw-vault')); }
  return box;
}

function bandPlate(level: number): HTMLElement {
  return h('div', { class: 'lvu-band' }, h('small', null, 'New rank band'), h('b', { class: 'display' }, `${bandName(level)} Warden`), h('em', null, 'Title unlocked'));
}

/** Significance 0..3: normal level, a chest level (every 5), an epic chest level (every 10), a new band. */
export function levelSignificance(from: number, to: number): number {
  let sig = 0;
  for (let l = from + 1; l <= to; l++) {
    if (l > 1 && (l - 1) % LEVEL_BAND_SIZE === 0) sig = Math.max(sig, 3);
    else if (l % 10 === 0) sig = Math.max(sig, 2);
    else if (l % 5 === 0) sig = Math.max(sig, 1);
  }
  return sig;
}

/**
 * A "small" level-up: no 5th/10th level, no new band, and only plain token rewards. It never takes the whole screen:
 * the victory ledger shows it inline in the XP tally, elsewhere it is a notice in the shared queue.
 */
export function isSmallLevelUp(from: number, to: number, rewards?: readonly (LevelReward | null | undefined)[]): boolean {
  if (to <= from) return false;
  if (levelSignificance(from, to) > 0) return false;
  const rw = rewards ?? Array.from({ length: to - from }, (_, i) => rewardForLevel(from + 1 + i));
  return rw.every((r) => !r || r.kind === 'tokens');
}
/**
 * Pay the plain token rewards of levels from+1..to right away (no Claim tap), clear their pending flags, and return what was
 * paid. Nothing that is not claimable (already paid, or not reached) is touched.
 */
export function settleSmallLevels(from: number, to: number): { tokens: number; levels: number[] } {
  const levels: number[] = [];
  for (let l = from + 1; l <= to; l++) levels.push(l);
  const claimable = new Set(levelStatus(store.save).claimable);
  let tokens = 0;
  for (const l of levels) {
    if (!claimable.has(l)) continue;
    const r = rewardForLevel(l);
    if (!r || r.kind !== 'tokens') continue;
    const res = claimLevelReward(store.save, l);
    if (res) { store.set(res.save); tokens += res.reward.amount ?? 0; }
  }
  clearPending(levels);
  return { tokens, levels };
}
/** Small level-up outside the victory card: pay it and say so in one queued notice. */
function noteSmallLevelUp(from: number, to: number): void {
  const paid = settleSmallLevels(from, to);
  rewardToast(paid.tokens > 0 ? { kind: 'tokens', amount: paid.tokens } : null, {
    title: to - from > 1 ? `Level ${from + 1}-${to}` : `Level ${to}`,
    text: paid.tokens > 0 ? `Level up! +${paid.tokens} tokens` : 'Level up!',
    icon: levelBadge(to, { size: 36 }),
    onShow: () => { sfx('xpPop'); buzz(14); },
  });
}

/** Rays + shockwave rings + sparks around `host` for the lighter rank moment (and the rank-up modal). */
export function radiate(host: HTMLElement, o: { tone?: string; hi?: string; big?: boolean } = {}): void {
  if (store.reduced) return;
  const tone = o.tone ?? '#ff8a4c', hi = o.hi ?? '#ffd9bf';
  host.style.setProperty('--bd', tone); host.style.setProperty('--bd-hi', hi);
  const rays = h('i', { class: 'lvu-rays sm', 'aria-hidden': 'true' });
  const ringEl = h('i', { class: 'lvu-ring', 'aria-hidden': 'true' });
  host.prepend(rays, ringEl);
  rays.animate([{ opacity: 0, transform: 'scale(.5)' }, { opacity: 0.85, transform: 'scale(1)', offset: 0.3 }, { opacity: 0.5, transform: 'scale(1.1)' }], { duration: 900, easing: 'ease-out', fill: 'both' });
  ringEl.animate([{ transform: 'translate(-50%,-50%) scale(.3)', opacity: 0.9 }, { transform: `translate(-50%,-50%) scale(${o.big ? 3.2 : 2.4})`, opacity: 0 }], { duration: 680, easing: 'cubic-bezier(.2,.8,.25,1)', fill: 'both' });
  const layer = h('div', { class: 'lvu-parts', 'aria-hidden': 'true' });
  host.append(layer);
  const em = createEmitter(layer, { max: 16, low: () => false });
  const r = host.getBoundingClientRect();
  em.emit({ x: r.width / 2, y: r.height / 2, n: o.big ? 16 : 12, kind: 'spark', dist: [50, 120], size: [5, 10], colors: [hi, tone, '#ffd9bf'], life: [500, 900], g: 16 });
  em.emit({ x: r.width / 2, y: r.height / 2, n: 4, kind: 'star', dist: [40, 100], size: [9, 14], colors: [hi, tone], life: [600, 1000], g: 20 });
  window.setTimeout(() => { layer.remove(); rays.remove(); ringEl.remove(); }, 1600);
}

// ---------------------------------------------------------------- the level-up celebration
export interface LevelUpOpts {
  /** Level before / after (a jump of several levels runs as ONE stacked sequence). */
  from: number; to: number;
  /** Rewards of the gained levels (core `rewardForLevel`); plain tokens are merged into one card. */
  rewards?: LevelReward[];
  /** Ignored for sizing: the band ceremony is derived from from/to; kept so callers can pass core's status through. */
  band?: unknown;
  /** Called after the player pressed Claim and the core claim went through. */
  onClaim?: (claimed: LevelReward[]) => void;
  onClose?: () => void;
  /** dev harness: show the rewards even when the save has not reached these levels (Claim then does nothing) */
  preview?: boolean;
}
export interface LevelUpCtl { done: Promise<void>; close: () => void; fast: () => void; el: HTMLElement }

let active: LevelUpCtl | null = null;
/** True while a level-up (or rank) celebration owns the screen. */
export const levelUpBusy = (): boolean => !!active;

export function celebrateLevelUp(o: LevelUpOpts): LevelUpCtl {
  if (active) active.close();
  const from = Math.max(1, Math.min(LEVEL_MAX, Math.round(o.from)));
  const to = Math.max(from, Math.min(LEVEL_MAX, Math.round(o.to)));
  const levels: number[] = [];
  for (let l = from + 1; l <= to; l++) levels.push(l);
  const claimable = new Set(levelStatus(store.save).claimable);
  // only what can still be claimed is offered (a level-up replayed from Home never shows an already-paid reward)
  const rewards = (o.rewards ?? levels.map((l) => rewardForLevel(l))).filter((r): r is LevelReward => !!r && (!!o.preview || claimable.has(r.level)));
  const sig = levelSignificance(from, to);
  const newBand = sig === 3;
  const calm = store.reduced;
  const bs = Math.min(150, Math.max(92, Math.round(Math.min(window.innerWidth, 440) * 0.36)));

  const rays = h('i', { class: 'lvu-rays', 'aria-hidden': 'true' });
  const rays2 = newBand ? h('i', { class: 'lvu-rays two', 'aria-hidden': 'true' }) : null;
  const glow = h('i', { class: 'lvu-glow', 'aria-hidden': 'true' });
  const ringEl = h('i', { class: 'lvu-ring', 'aria-hidden': 'true' });
  const ring2 = h('i', { class: 'lvu-ring two', 'aria-hidden': 'true' });
  const badge = levelBadge(from, { cls: 'lvu-lb' });
  const hero = h('div', { class: 'lvu-hero', style: `--hs:${bs}px` }, glow, rays, ...(rays2 ? [rays2] : []), ring2, ringEl, badge);
  const banner = h('div', { class: 'lvu-banner' }, h('b', { class: 'display' }, 'LEVEL UP'));
  const sweep = h('i', { class: 'lvu-sweep', 'aria-hidden': 'true' });
  banner.append(sweep);
  const sub = h('p', { class: 'lvu-sub' }, levels.length > 1 ? `Level ${from} to ${to}` : `Level ${to}`, ' · ', h('b', null, `${bandName(to)} Warden`));
  const plate = newBand ? bandPlate(to) : null;
  const cards = h('div', { class: 'lvu-rw', role: 'list', 'aria-label': 'Level rewards' });
  const actions = h('div', { class: 'lvu-actions' });
  const stage = h('div', { class: 'lvu-stage' }, hero, banner, sub, ...(plate ? [plate] : []), cards, actions);
  const scroll = h('div', { class: 'lvu-scroll' }, stage);
  const dim = h('div', { class: 'lvu-dim' });
  const flash = h('i', { class: 'lvu-flash', 'aria-hidden': 'true' });
  const parts = h('div', { class: 'lvu-parts', 'aria-hidden': 'true' });
  const root = h('div', { class: `lvu sig-${sig}${newBand ? ' band' : ''}${calm ? ' calm' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': `Level up: level ${to}`, style: bandStyle(to) }, dim, parts, scroll, flash);

  const budget = watchFrameBudget();
  const em = createEmitter(parts, { max: 40, low: budget.low });
  let isFast = false, closed = false, claimed = false, ready = false;
  const waiters = new Set<() => void>();
  const sleep = (ms: number) => new Promise<void>((res) => {
    if (isFast || closed || calm) { res(); return; }
    const done = () => { waiters.delete(done); window.clearTimeout(t); res(); };
    const t = window.setTimeout(done, ms);
    waiters.add(done);
  });
  const fastForward = () => { if (isFast) return; isFast = true; for (const w of Array.from(waiters)) w(); };
  /** WAAPI with the instant final frame when fast-forwarding or calm. */
  const an = (el: Element, frames: Keyframe[], opt: KeyframeAnimationOptions) => el.animate(frames, { fill: 'both', ...opt, duration: isFast || calm ? 0 : opt.duration, delay: isFast || calm ? 0 : opt.delay ?? 0 });
  const centre = () => { const a = parts.getBoundingClientRect(), b = badge.getBoundingClientRect(); return { x: b.left + b.width / 2 - a.left, y: b.top + b.height / 2 - a.top }; };
  const tones = () => { const l = LOOK[bandOf(to)]; return [l.hi, l.c, '#ffd9bf', '#62d8ff']; };
  const burst = (n: number, big = false) => {
    const c = centre(), cols = tones();
    em.emit({ x: c.x, y: c.y, n, kind: 'spark', dist: big ? [90, 230] : [70, 170], size: [5, 11], colors: cols, life: [650, 1200], g: 26 });
    em.emit({ x: c.x, y: c.y, n: Math.round(n / 4), kind: 'star', dist: big ? [80, 200] : [60, 150], size: [10, 17], colors: cols, life: [800, 1300], g: 30, spin: 300 });
    if (sig >= 1) em.emit({ x: c.x, y: c.y, n: Math.round(n / 3), kind: 'shard', dist: [60, 190], size: [8, 15], colors: cols, life: [800, 1400], g: 90, spin: 540, angle: [-170, -10] });
  };
  const shockwave = (el: HTMLElement, to2: number, ms: number) => an(el, [{ transform: 'translate(-50%,-50%) scale(.35)', opacity: 0.95 }, { transform: `translate(-50%,-50%) scale(${to2})`, opacity: 0 }], { duration: ms, easing: 'cubic-bezier(.2,.8,.25,1)' });
  const screenFlash = () => { if (!calm && store.save.settings.flash) an(flash, [{ opacity: 0 }, { opacity: 0.32, offset: 0.14 }, { opacity: 0 }], { duration: 520, easing: 'ease-out' }); };

  let closeResolve: () => void = () => undefined;
  const done = new Promise<void>((res) => { closeResolve = res; });
  const finish = (instant = false) => {
    if (closed) return;
    closed = true;
    fastForward();
    budget.stop(); em.clear();
    if (app.modalLayer === root) { app.modalLayer = null; app.syncHistory(); }
    if (active === ctl) active = null;
    const out = () => { root.remove(); o.onClose?.(); closeResolve(); };
    if (calm || instant) out();
    else { const a = root.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: 'forwards' }); a.onfinish = out; }
  };
  // Back / Escape / the browser back gesture reach us through app.back() -> closeModal() (we sit in app.modalLayer): they act as Later
  (root as HTMLElement & { _onClose?: () => void })._onClose = () => finish(true);
  const ctl: LevelUpCtl = { done, close: () => finish(), fast: fastForward, el: root };
  active = ctl;

  // rewards: plain tokens merge into one card; everything else is its own card (big ones get the large frame)
  const tokenTotal = rewards.filter((r) => r.kind === 'tokens').reduce((n, r) => n + (r.amount ?? 0), 0);
  const shown: { r: LevelReward; amount?: number; levels?: number[] }[] = [];
  let tokenCard = false;
  for (const r of rewards) {
    if (r.kind === 'tokens') { if (!tokenCard) { tokenCard = true; shown.push({ r, amount: tokenTotal, levels: rewards.filter((x) => x.kind === 'tokens').map((x) => x.level) }); } }
    else shown.push({ r });
  }
  const cardEls: HTMLElement[] = shown.map(({ r, amount, levels: lv }) => {
    const rar = rewardRarity(r);
    const big = r.big;
    const label = r.kind === 'tokens' ? `${amount ?? 0} tokens` : r.label;
    const num = r.kind === 'tokens' ? h('b', { class: 'num', 'data-n': String(amount ?? 0) }, `+0 tokens`) : h('b', null, label);
    const lvText = lv && lv.length > 1 ? `Levels ${lv[0]}-${lv[lv.length - 1]}` : `Level ${r.level}`;
    return h('div', { class: `lvu-card r-${rar}${big ? ' big' : ''} k-${r.kind}`, role: 'listitem' }, rewardIcon(r, big ? 54 : 42), h('small', null, lvText), num);
  });
  cards.append(...cardEls);

  const later = h('button', { class: 'link-btn lvu-later', type: 'button' }, rewards.length ? 'Later' : 'Continue');
  later.addEventListener('click', () => { sfx('tap'); finish(); });
  const claimBtn = rewards.length ? button(shown.length > 1 || rewards.length > 1 ? 'Claim all' : 'Claim', 'gold big wide glow', () => {
    if (claimed) return;
    claimed = true;
    const tokensBefore = store.save.tokens;
    const got: LevelReward[] = [];
    for (const r of rewards) {
      const res = claimLevelReward(store.save, r.level);
      if (res) { store.set(res.save); got.push(res.reward); }
    }
    sfx('claim'); buzz([14, 22, 26]);
    squash(claimBtn!);
    if (sig >= 1) confetti(claimBtn!, { count: 18, sound: false });
    if (store.save.tokens > tokensBefore) gainTokens(claimBtn!, tokensBefore, store.save.tokens);
    clearPending(levels);
    claimBtn!.replaceChildren(h('span', null, got.length ? 'Claimed' : 'Done'));
    claimBtn!.disabled = true; later.hidden = true;
    o.onClaim?.(got);
    window.setTimeout(finish, calm ? 0 : 900);
  }) : null;
  if (claimBtn) actions.append(claimBtn);
  actions.append(later);

  // overlay plumbing: behaves like a modal (Back / Escape = Later) without the generic modal chrome
  if (app.modalLayer) closeModal();
  app.modalLayer = root;
  app.root.appendChild(root);
  app.syncHistory();
  dim.addEventListener('pointerdown', () => { if (!ready) fastForward(); });
  root.addEventListener('pointerdown', (e) => { if (!ready && !(e.target as Element).closest('button')) fastForward(); });
  if (calm) root.classList.add('on');

  void (async () => {
    // 0. backdrop and the badge slams in showing the OLD level
    an(dim, [{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: 'ease-out' });
    an(rays, [{ opacity: 0 }, { opacity: 1 }], { duration: 500, delay: 120, easing: 'ease-out' });
    an(glow, [{ opacity: 0, transform: 'translate(-50%,-50%) scale(.4)' }, { opacity: 1, transform: 'translate(-50%,-50%) scale(1)' }], { duration: 420, easing: 'ease-out' });
    for (const n of [banner, sub, cards, actions, ...(plate ? [plate] : [])]) (n as HTMLElement).style.opacity = '0';
    an(badge, [{ transform: 'scale(2.7) rotate(-10deg)', opacity: 0 }, { transform: 'scale(.88) rotate(2deg)', opacity: 1, offset: 0.62 }, { transform: 'scale(1) rotate(0)', opacity: 1 }], { duration: 380, delay: 80, easing: 'cubic-bezier(.3,.8,.4,1)' });
    await sleep(190);
    sfx('xpPop'); buzz(18);
    shockwave(ring2, 2.2, 520);
    if (!calm) { shakeNode(hero, 5, 300); }
    await sleep(260);
    // 1. the number rolls old -> new (one step per level, a rising tick on each)
    const stepMs = Math.max(120, Math.min(260, 900 / Math.max(1, levels.length)));
    levels.forEach(() => undefined);
    for (let i = 0; i < levels.length; i++) {
      rollBadge(badge, levels[i], isFast ? 0 : stepMs);
      if (!isFast) { sfx('xpTick', { n: i * 2 + 2 }); buzz(6); }
      an(badge, [{ transform: 'scale(1)' }, { transform: 'scale(1.16)', offset: 0.4 }, { transform: 'scale(1)' }], { duration: stepMs, easing: 'ease-out' });
      await sleep(stepMs);
    }
    // 2. LEVEL UP stamp, fanfare, burst
    banner.style.opacity = '1';
    an(banner, [{ transform: 'scale(2.3)', opacity: 0 }, { transform: 'scale(.94)', opacity: 1, offset: 0.55 }, { transform: 'scale(1)', opacity: 1 }], { duration: 300, easing: 'cubic-bezier(.3,.9,.4,1)' });
    an(sweep, [{ transform: 'translateX(-130%) skewX(-20deg)', opacity: 0 }, { opacity: 1, offset: 0.2 }, { transform: 'translateX(330%) skewX(-20deg)', opacity: 0 }], { duration: 700, delay: 260, easing: 'ease-in-out' });
    vo('ann_level', { delay: 260 });
    sfx(newBand ? 'levelBand' : 'levelFanfare', { n: sig });   // always heard, even when the player fast-forwarded to it
    buzz(sig >= 3 ? [20, 30, 50, 40, 80] : sig >= 2 ? [16, 24, 40] : [14, 20, 28]);
    shockwave(ringEl, newBand ? 4 : 3, 700);
    burst(newBand ? 40 : sig >= 2 ? 30 : 22, newBand);
    screenFlash();
    if (!calm) shakeNode(root, newBand ? 9 : 5 + sig, 340);
    await sleep(260);
    sub.style.opacity = '1';
    an(sub, [{ transform: 'translateY(10px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 240, easing: 'ease-out' });
    await sleep(200);
    // 3. band ceremony: a second ring of rays, the new band name and the title unlock
    if (plate) {
      plate.style.opacity = '1';
      if (rays2) an(rays2, [{ opacity: 0 }, { opacity: 1 }], { duration: 500, easing: 'ease-out' });
      an(plate, [{ transform: 'scale(1.6) translateY(-8px)', opacity: 0 }, { transform: 'scale(.96)', opacity: 1, offset: 0.6 }, { transform: 'scale(1)', opacity: 1 }], { duration: 420, easing: 'cubic-bezier(.3,.9,.4,1)' });
      if (!isFast) { sfx('xpPop'); shockwave(ring2, 3.6, 640); }
      burst(22, true);
      await sleep(700);
    }
    // 4. reward cards pop in with rarity styling, amounts count up; then the actions
    cards.style.opacity = '1';
    for (let i = 0; i < cardEls.length; i++) {
      const c = cardEls[i], rar = c.className.match(/r-(\w+)/)?.[1] ?? 'common';
      an(c, [{ transform: 'scale(.4) translateY(14px)', opacity: 0 }, { transform: 'scale(1.1)', opacity: 1, offset: 0.65 }, { transform: 'scale(1)', opacity: 1 }], { duration: 340, delay: 0, easing: 'cubic-bezier(.3,.9,.4,1)' });
      if (!isFast) { sfx('xpTick', { n: 5 + i * 2 }); buzz(8); }
      const n = c.querySelector<HTMLElement>('b[data-n]');
      if (n) countUp(n, 0, Number(n.dataset.n) || 0, 600, { format: (v) => `+${Math.round(v)} tokens`, sound: false });
      if (!isFast && (rar === 'epic' || rar === 'legendary')) { const p = centre(); em.emit({ x: p.x, y: p.y + 120, n: 8, kind: 'star', dist: [40, 110], size: [8, 13], colors: tones(), life: [600, 900] }); }
      await sleep(150);
    }
    actions.style.opacity = '1';
    an(actions, [{ transform: 'translateY(12px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 240, easing: 'ease-out' });
    ready = true;
    bump(badge);
    clearPendingSoon();
    (claimBtn ?? later).focus({ preventScroll: true });
  })();
  /** The level-up has been seen in full: it no longer needs to be offered again from Home (rewards stay claimable). */
  function clearPendingSoon() { if (!closed) clearPending(levels); }
  return ctl;
}

// ---------------------------------------------------------------- the lighter rank celebration (mastery ranks, hero ranks)
export interface RankOpts {
  /** "Rank up!" line and the name under it (weapon or hero) */
  title?: string; name: string; rank: number;
  /** a ready crest element (rankCrest from ui/mastery.ts) and the tier colours */
  crest?: HTMLElement; tone?: string; hi?: string;
  ms?: number; onDone?: () => void;
  /** no dim and no tap capture, shown near the top: for claims on screens the player keeps using */
  passive?: boolean;
}
/** A smaller, non-blocking moment: crest slams in under a RANK UP stamp with a ring, rays and a few sparks, then fades. Tap to dismiss. */
export function celebrateRank(o: RankOpts): { close: () => void } {
  // passive notes (claims on screens the player keeps using) go through the shared queue: never over a modal, never stacked
  if (o.passive) {
    const icon = h('span', { class: 'lvu-rank-mini', style: `--bd:${o.tone ?? '#ff8a4c'};--bd-hi:${o.hi ?? '#ffd9bf'}` }, o.crest ?? h('b', { class: 'num lvu-rank-n' }, String(o.rank)));
    const t = rewardToast(null, { title: o.title ?? 'Rank up', text: o.name, icon, ms: o.ms ?? 1800, onShow: () => { sfx('levelFanfare', { n: 0 }); buzz([14, 22, 30]); } });
    t.classList.add('r-legendary');
    window.setTimeout(() => o.onDone?.(), 0);
    return { close: () => undefined };
  }
  const tone = o.tone ?? '#ff8a4c', hi = o.hi ?? '#ffd9bf';
  const calm = store.reduced;
  const crest = o.crest ?? h('b', { class: 'num lvu-rank-n' }, String(o.rank));
  const rays = h('i', { class: 'lvu-rays sm', 'aria-hidden': 'true' });
  const ringEl = h('i', { class: 'lvu-ring', 'aria-hidden': 'true' });
  const hero = h('div', { class: 'lvu-rank-hero' }, rays, ringEl, crest);
  const parts = h('div', { class: 'lvu-parts', 'aria-hidden': 'true' });
  const card = h('div', { class: 'lvu-rank-card', style: `--bd:${tone};--bd-hi:${hi}` }, hero, h('b', { class: 'display lvu-rank-t' }, o.title ?? 'RANK UP'), h('span', { class: 'lvu-rank-s' }, o.name));
  const root = h('div', { class: 'lvu-rank' + (calm ? ' calm' : '') + (o.passive ? ' passive' : ''), role: 'status', 'aria-live': 'polite', 'aria-label': `${o.title ?? 'Rank up'}: ${o.name}` }, parts, card);
  const budget = watchFrameBudget();
  const em = createEmitter(parts, { max: 24, low: budget.low });
  (document.getElementById('app') ?? document.body).appendChild(root);
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true; budget.stop(); em.clear();
    const out = () => { root.remove(); o.onDone?.(); };
    if (calm) out(); else { const a = root.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 260, fill: 'forwards' }); a.onfinish = out; }
  };
  root.addEventListener('pointerdown', close);
  sfx('levelFanfare', { n: 0 }); buzz([14, 22, 30]);
  if (!calm) {
    card.animate([{ transform: 'translateY(-16px) scale(.7)', opacity: 0 }, { transform: 'scale(1.06)', opacity: 1, offset: 0.55 }, { transform: 'none', opacity: 1 }], { duration: 420, easing: 'cubic-bezier(.3,.9,.4,1)', fill: 'both' });
    crest.animate([{ transform: 'scale(2.4) rotate(-10deg)', opacity: 0 }, { transform: 'scale(.9)', opacity: 1, offset: 0.6 }, { transform: 'none', opacity: 1 }], { duration: 420, delay: 80, easing: 'cubic-bezier(.3,.9,.4,1)', fill: 'both' });
    rays.animate([{ opacity: 0, transform: 'translate(-50%,-50%) scale(.5)' }, { opacity: 0.9, transform: 'translate(-50%,-50%) scale(1)', offset: 0.3 }, { opacity: 0.55, transform: 'translate(-50%,-50%) scale(1.1)' }], { duration: 1200, easing: 'ease-out', fill: 'both' });
    ringEl.animate([{ transform: 'translate(-50%,-50%) scale(.35)', opacity: 0.9 }, { transform: 'translate(-50%,-50%) scale(2.6)', opacity: 0 }], { duration: 640, delay: 140, easing: 'cubic-bezier(.2,.8,.25,1)', fill: 'both' });
    window.setTimeout(() => {
      const a = parts.getBoundingClientRect(), b = crest.getBoundingClientRect();
      const x = b.left + b.width / 2 - a.left, y = b.top + b.height / 2 - a.top;
      em.emit({ x, y, n: 16, kind: 'spark', dist: [50, 130], size: [5, 10], colors: [hi, tone, '#ffd9bf'], life: [500, 900], g: 18 });
      em.emit({ x, y, n: 4, kind: 'star', dist: [40, 100], size: [9, 14], colors: [hi, tone], life: [600, 1000], g: 22 });
    }, 160);
  }
  window.setTimeout(close, o.ms ?? 2300);
  return { close };
}

// ---------------------------------------------------------------- outside a fight: any claim that paid XP
/**
 * Call with the `xp` summary a core claim returned (Mastery, daily, contracts, trials...). When it holds a level-up the same
 * celebration plays after a short beat; the level-up is flagged pending first, so it still shows on Home if the screen changes
 * or another modal is in the way for a while.
 */
export function celebrateXp(xp: XpSummary | null | undefined, delayMs = 650): void {
  if (!xp || !xp.levelsGained.length) return;
  const from = xp.before.level, to = xp.after.level;
  if (isSmallLevelUp(from, to)) { noteSmallLevelUp(from, to); return; }
  markPending(from, to);
  let tries = 0;
  const go = () => {
    // never over a modal, another celebration, a fight or a chest reveal: wait a little, else Home replays it (pending flag)
    if (levelUpBusy() || app.modalLayer || ['combat', 'reveal', 'title'].includes(app.topName ?? '')) { if (++tries < 10) window.setTimeout(go, 700); return; }
    celebrateLevelUp({ from, to });
  };
  window.setTimeout(go, store.reduced ? 0 : delayMs);
}

/**
 * Router hook: on arriving at Home, replay a level-up that happened during an interrupted flow (a flag per level keeps it from
 * repeating). Returns true when a celebration started.
 */
export function maybeCelebratePending(a: { topName?: string; modalLayer: HTMLElement | null } = app): boolean {
  if (levelUpBusy() || a.modalLayer || (a.topName && a.topName !== 'home')) return false;
  const lv = pendingLevels();
  if (!lv.length) return false;
  const cur = levelStatus(store.save).level;
  const valid = lv.filter((l) => l <= cur);
  if (!valid.length) { clearPending(lv); return false; }
  const from = valid[0] - 1, to = valid[valid.length - 1];
  if (isSmallLevelUp(from, to)) { noteSmallLevelUp(from, to); return false; }
  celebrateLevelUp({ from, to, rewards: valid.map((l) => rewardForLevel(l)).filter((r): r is LevelReward => !!r) });
  return true;
}
