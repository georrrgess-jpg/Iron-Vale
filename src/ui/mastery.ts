/**
 * Mastery UI helpers shared by the Mastery screen, Armory, Heroes, Preview, Combat and Victory:
 * the forged rank emblem (code-drawn SVG that grows ornaments with rank), aura classes (CSS only, put on a container),
 * reward chips, reward claiming and the rank-up takeover. Core rules live in src/core/mastery.ts; styling in css/mastery.css.
 *
 * Emblem language (Frostforge): a chamfered hexagon core inside a progress ring. Tiers change the metal on the same ladder as
 * the league (Iron, Bronze, Steel, Ember, Aurora); ranks add ornaments: side blades at 3, crown spikes at 5, wings at 7,
 * a star halo at 9. So a glance says both "which tier" and "how far up".
 */
import { h, svg } from './dom';
import { ICONS } from './icons';
import { artTag } from './uiart';
import { sfx, buzz } from '../game/audio';
import { store } from '../app/store';
import { app, closeModal } from '../app/app';
import { button, itemArt } from './components';
import { rewardBurst, confetti, squash, gainTokens, countUp, shakeNode } from './juice';
import { celebrateRank, celebrateXp } from './levelup';
import { chestArt } from './itemkit';
import { getWeapon, getHero } from '../core/content/items';
import { currentChestChapter } from '../core/progression';
import {
  claimHeroReward, claimWeaponReward, heroRankName, masteryStatus, rankName, rewardForRank, rewardText, trimForRank, titleRank,
  type MasteryAward, type MasteryStatus, type MasteryTier, MASTERY_TIER_ORDER,
} from '../core/mastery';
import { HERO_RANK_NAMES, type MasteryRewardDef } from '../core/balance';

export type Tier = MasteryTier;

/** CSS class for a rank's aura (put on any container that holds a rig or weapon art). */
export function auraClass(weaponId: string): string {
  const st = masteryStatus(store.save, weaponId);
  return st.trim ? `mst-aura mst-aura-${st.trim}` : '';
}
export function applyAura(el: Element, weaponId: string): void {
  el.classList.remove('mst-aura', ...MASTERY_TIER_ORDER.map((t) => `mst-aura-${t}`));
  const c = auraClass(weaponId);
  if (c) el.classList.add(...c.split(' '));
}

/** Weapon rank -> tier (Iron 1-2, Bronze 3-4, Steel 5-6, Ember 7-9, Aurora 10). */
export const tierOf = (rank: number): Tier => trimForRank(rank) ?? 'iron';
/** Hero rank (1..5) -> tier, one metal per rank on the same ladder. */
export const heroTierOf = (rank: number): Tier => MASTERY_TIER_ORDER[Math.max(1, Math.min(MASTERY_TIER_ORDER.length, rank)) - 1];
export const TIER_NAME: Record<Tier, string> = { iron: 'Iron', bronze: 'Bronze', steel: 'Steel', ember: 'Ember', aurora: 'Aurora' };

/** Metal palette per tier: lo (shadow), mid (body), hi (edge light). Aurora is the crimson/cyan two-tone (the mythic treatment). */
export const TIER_METAL: Record<Tier, { lo: string; mid: string; hi: string }> = {
  iron: { lo: '#222b37', mid: '#7f8c9d', hi: '#d5dde7' },
  bronze: { lo: '#4a2410', mid: '#c9814a', hi: '#ffd0a8' },
  steel: { lo: '#1b3550', mid: '#9fc3e0', hi: '#ffffff' },
  ember: { lo: '#5a1806', mid: '#ff6a2c', hi: '#ffc9a8' },
  aurora: { lo: '#3a0b22', mid: '#ff2f5f', hi: '#36e6ff' },
};
/** Celebration colours of a rank's tier (the same palette as its emblem). */
export const tierTone = (rank: number, tier: Tier = tierOf(rank)) => ({ tone: TIER_METAL[tier].mid, hi: TIER_METAL[tier].hi });

// ---------------------------------------------------------------- the emblem
let uid = 0;
const hexPts = (r: number) => [-90, -30, 30, 90, 150, 210].map((a) => `${(r * Math.cos((a * Math.PI) / 180)).toFixed(2)},${(r * Math.sin((a * Math.PI) / 180)).toFixed(2)}`).join(' ');
const starPts = (n: number, ro: number, ri: number) => Array.from({ length: n * 2 }, (_, i) => {
  const a = (Math.PI * i) / n - Math.PI / 2; const r = i % 2 ? ri : ro;
  return `${(r * Math.cos(a)).toFixed(2)},${(r * Math.sin(a)).toFixed(2)}`;
}).join(' ');
const WING = 'M-24,-8 C-34,-20 -46,-18 -50,-8 C-44,-8 -40,-6 -37,-3 C-45,-2 -49,5 -49,12 C-43,7 -37,6 -33,7 C-38,11 -40,17 -38,23 C-31,15 -26,12 -22,11 Z';
const BLADE = 'M-31,-5 L-47,0 L-31,5 Z';

/** Emblem markup (viewBox -50 -50 100 100). `orn` = how many ornament steps to draw (from the rank). */
export function emblemSvg(rank: number, tier: Tier, progress: number, o: { orn?: number; label?: string } = {}): string {
  const id = `mce${++uid}`;
  const m = TIER_METAL[tier];
  const prism = tier === 'aurora';
  const orn = o.orn ?? rank;
  const p = Math.max(0, Math.min(1, progress));
  const body = prism
    ? `<linearGradient id="${id}b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffe3ea"/><stop offset=".32" stop-color="#ff2f5f"/><stop offset=".5" stop-color="#ff8fb0"/><stop offset=".68" stop-color="#7ff0ff"/><stop offset="1" stop-color="#16a9d6"/></linearGradient>`
    : `<linearGradient id="${id}b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${m.hi}"/><stop offset=".45" stop-color="${m.mid}"/><stop offset="1" stop-color="${m.lo}"/></linearGradient>`;
  const ring = prism
    ? `<linearGradient id="${id}r" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#ff2f5f"/><stop offset=".5" stop-color="#ffffff"/><stop offset="1" stop-color="#36e6ff"/></linearGradient>`
    : `<linearGradient id="${id}r" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${m.hi}"/><stop offset="1" stop-color="${m.mid}"/></linearGradient>`;
  const core = `<radialGradient id="${id}c" cx=".5" cy=".3" r=".8"><stop offset="0" stop-color="#2b4163"/><stop offset="1" stop-color="#0c1420"/></radialGradient>`;
  const orns: string[] = [];
  if (orn >= 9) orns.push(`<polygon class="mce-halo" points="${starPts(8, 50, 34)}" fill="url(#${id}b)" opacity=".55"/>`);
  if (orn >= 7) orns.push(`<g fill="url(#${id}b)" stroke="${m.lo}" stroke-width="1"><path d="${WING}"/><path d="${WING}" transform="scale(-1,1)"/></g>`);
  if (orn >= 3) orns.push(`<g fill="url(#${id}b)" stroke="${m.lo}" stroke-width="1"><path d="${BLADE}"/><path d="${BLADE}" transform="scale(-1,1)"/></g>`);
  if (orn >= 5) orns.push(`<g fill="url(#${id}b)" stroke="${m.lo}" stroke-width="1"><path d="M-7,-33 L0,-49 L7,-33 Z"/><path d="M-19,-29 L-16,-41 L-10,-32 Z"/><path d="M19,-29 L16,-41 L10,-32 Z"/><path d="M-6,33 L0,45 L6,33 Z"/></g>`);
  const r = 40, C = 2 * Math.PI * r;
  // the rendered medallion (one silhouette per tier) under a drawn progress ring and number
  const art = artTag(`ms_${tier}`, -50, -50, 100);
  if (art) {
    return `<svg viewBox="-50 -50 100 100" aria-hidden="true" focusable="false" class="mce-art"><defs>${ring}</defs>
<circle r="${r}" fill="none" stroke="#060b13" stroke-opacity=".8" stroke-width="6.500"/>
<circle class="mce-prog" r="${r}" fill="none" stroke="url(#${id}r)" stroke-width="4.500" stroke-linecap="round" stroke-dasharray="${(C * p).toFixed(2)} ${C.toFixed(2)}" transform="rotate(-90)"/>
${art}<text x="0" y="1" text-anchor="middle" dominant-baseline="central" class="mce-num" fill="${prism ? '#ffffff' : m.hi}">${o.label ?? rank}</text></svg>`;
  }
  return `<svg viewBox="-50 -50 100 100" aria-hidden="true" focusable="false"><defs>${body}${ring}${core}</defs>
${orns.join('')}
<circle r="${r}" fill="none" stroke="#060b13" stroke-opacity=".85" stroke-width="7"/>
<circle class="mce-prog" r="${r}" fill="none" stroke="url(#${id}r)" stroke-width="5" stroke-linecap="round" stroke-dasharray="${(C * p).toFixed(2)} ${C.toFixed(2)}" transform="rotate(-90)"/>
<polygon points="${hexPts(33)}" fill="url(#${id}b)" stroke="${m.hi}" stroke-opacity=".9" stroke-width="1.4"/>
<polygon points="${hexPts(26)}" fill="url(#${id}c)" stroke="${prism ? '#36e6ff' : m.mid}" stroke-width="1.6"/>
<path d="M-22.5,-13 L0,-26 L22.5,-13 L0,-6 Z" fill="#fff" opacity=".08"/>
<text x="0" y="1" text-anchor="middle" dominant-baseline="central" class="mce-num" fill="${prism ? '#ffffff' : m.hi}">${o.label ?? rank}</text>
</svg>`;
}

/**
 * Rank emblem with a progress ring. `progress` 0..1 fills the ring (default full). `tier` overrides the weapon tier (hero ranks).
 * Sized by the `--sz` custom property (other stylesheets may override it).
 */
export function rankCrest(rank: number, o: { size?: number; progress?: number; label?: string; glow?: boolean; tier?: Tier; orn?: number } = {}): HTMLElement {
  const size = o.size ?? 56;
  const tier = o.tier ?? tierOf(rank);
  const el = svg(emblemSvg(rank, tier, o.progress ?? 1, { orn: o.orn ?? (o.tier ? rank * 2 - 1 : rank) }), `mst-crest t-${tier}` + (tier === 'aurora' ? ' maxed' : '') + (o.glow ? ' aglow' : '') + (size < 30 ? ' tiny' : ''));
  el.style.setProperty('--sz', `${size}px`);
  el.setAttribute('role', 'img');
  el.setAttribute('aria-label', o.label ?? `Rank ${rank}, ${rankName(rank)}`);
  return el;
}
/** Hero-rank emblem (5 ranks, one metal each). */
export const heroCrest = (rank: number, o: { size?: number; progress?: number; label?: string; glow?: boolean } = {}): HTMLElement =>
  rankCrest(rank, { ...o, tier: heroTierOf(rank), label: o.label ?? `Hero rank ${rank}, ${HERO_RANK_NAMES[rank - 1] ?? ''}` });

/** Tiny rank badge for item cards and relic plates (hidden at rank 1: nothing to show yet). */
export function rankBadge(weaponId: string): HTMLElement | null {
  const st = masteryStatus(store.save, weaponId);
  if (st.rank <= 1) return null;
  return h('span', { class: `mst-badge t-${tierOf(st.rank)}`, 'aria-hidden': 'true', title: `${st.name} (rank ${st.rank})` }, h('b', { class: 'num' }, String(st.rank)));
}

// ---------------------------------------------------------------- reward chips
const ico = (k: keyof typeof ICONS) => svg(ICONS[k], 'ico mst-ci');
/** Reward chips for a rank's reward: tokens, chest, perk, aura, title, each with its own glyph. */
export function rewardChips(r: MasteryRewardDef): HTMLElement[] {
  const chips: HTMLElement[] = [];
  if (r.tokens) chips.push(h('span', { class: 'mst-chip tok' }, h('i', { class: 'coin' }), h('b', { class: 'num' }, String(r.tokens))));
  if (r.chest) chips.push(h('span', { class: 'mst-chip chest' + (r.chest === 'epic' ? ' epic' : '') }, chestArt(r.chest === 'epic' ? 'epic' : 'victory', 18, 'mst-cchest'), r.chest === 'epic' ? 'Epic+ Chest' : 'Chest'));
  if (r.perk) chips.push(h('span', { class: 'mst-chip perk' }, ico(r.perk === 'opening_guard' ? 'shield' : 'bolt'), rewardText({ perk: r.perk })));
  if (r.trim) chips.push(h('span', { class: `mst-chip aura t-${r.trim}` }, h('i', { class: 'mst-swatch', 'aria-hidden': 'true' }), `${TIER_NAME[r.trim]} aura`));
  if (r.title) chips.push(h('span', { class: 'mst-chip title' }, ico('star'), 'Title'));
  return chips;
}

// ---------------------------------------------------------------- claiming
/** Claim from a button: pay out, celebrate, persist. Returns the core result (ok=false when nothing was ready). */
export function claimWeapon(weaponId: string, from: HTMLElement, rank?: number, o: { quiet?: boolean } = {}) {
  const before = store.save.tokens;
  const r = claimWeaponReward(store.save, weaponId, currentChestChapter(store.save), rank);
  if (!r.ok) return r;
  store.set(r.save);
  celebrate(from, before, r.tokens, r.chests.length);
  const top = r.ranks.length ? Math.max(...r.ranks) : 0;
  // `quiet`: the caller is already the rank moment (the rank-up modal), so no second note on top of it
  if (top >= 2 && !o.quiet) celebrateRank({ title: 'RANK REWARD', name: `${getWeapon(weaponId)?.name ?? ''} · ${rankName(top)}`, rank: top, crest: rankCrest(top, { size: 60, glow: true }), ...tierTone(top), ms: 1500, passive: true });
  celebrateXp(r.xp, 1700);
  return r;
}
export function claimHero(heroId: string, from: HTMLElement) {
  const before = store.save.tokens;
  const r = claimHeroReward(store.save, heroId, currentChestChapter(store.save));
  if (!r.ok) return r;
  store.set(r.save);
  celebrate(from, before, r.tokens, r.chests.length);
  const top = r.ranks.length ? Math.max(...r.ranks) : 0;
  if (top >= 2) celebrateRank({ title: 'HERO RANK', name: `${getHero(heroId)?.name ?? 'Hero'} · ${heroRankName(top)}`, rank: top, crest: heroCrest(top, { size: 60, glow: true }), ...tierTone(top, heroTierOf(top)), ms: 1500, passive: true });
  celebrateXp(r.xp, 1700);
  return r;
}
function celebrate(from: HTMLElement, tokensBefore: number, tokens: number, chests: number): void {
  sfx('claim'); buzz([14, 22, 26]);
  squash(from);
  confetti(from, { count: 24 }); rewardBurst(from, { rarity: chests ? 'rare' : 'gold', count: 14 });
  if (tokens > 0) gainTokens(from, tokensBefore, store.save.tokens);
  if (chests) window.setTimeout(() => sfx('rarityBurst', { rarity: 'rare' }), 260);
}

/** Open the Mastery screen (weapon optional). */
export const openMastery = (weaponId?: string): void => { sfx('tap'); buzz(8); app.push('mastery', weaponId ? { weapon: weaponId } : {}); };

// ---------------------------------------------------------------- the rank-up takeover
/**
 * The rank-up takeover (full screen, the weapon's tier colour): the old emblem sits in a dark forge, sparks gather, it flips into the
 * new emblem with a shockwave, a spark burst, a light sweep and a screen shake; the weapon rises beneath it with its aura lit, the
 * rank name slams in, a new tier announces itself, and the rewards fly out of the emblem into their rows. Tap anywhere to skip to
 * the final frame. Reduced motion shows the final frame at once (no shake, no flight). One Claim pays everything ready for the
 * weapon (nothing is ever lost; Later keeps it claimable). Aurora (rank 10) gets the mythic two-tone crimson/cyan treatment.
 */
export function rankUpMoment(weaponId: string, rankBefore: number, rankAfter: number, onDone?: () => void, o: { quiet?: boolean } = {}): void {
  const w = getWeapon(weaponId);
  if (!w || rankAfter <= rankBefore) { onDone?.(); return; }
  const ups: number[] = [];
  for (let r = rankBefore + 1; r <= rankAfter; r++) ups.push(r);
  const tier = tierOf(rankAfter);
  const oldTier = tierOf(rankBefore);
  const newTier = oldTier !== tier;
  const calm = store.reduced;
  const status = masteryStatus(store.save, weaponId);
  const tRank = titleRank(rankAfter);
  const newTitle = tRank > rankBefore ? status.title : null;

  // ---- the forge: old emblem, new emblem, weapon rising, sparks, rings, sweep
  const crestOld = rankCrest(rankBefore, { size: 160, label: `Rank ${rankBefore}` });
  crestOld.classList.add('mst-ru-old');
  const crestNew = rankCrest(rankAfter, { size: 160, glow: true });
  crestNew.classList.add('mst-ru-new');
  const weapon = h('span', { class: `mst-ru-wpn mst-aura mst-aura-${trimForRank(rankAfter) ?? 'iron'}`, 'aria-hidden': 'true' }, itemArt(weaponId, 56));
  const sparkA = Array.from({ length: 18 }, (_, i) => i * 20 + (i % 2) * 7);
  const sparks = h('div', { class: 'mst-ru-sparks', 'aria-hidden': 'true' }, ...sparkA.map((a) => h('i', { style: `transform:rotate(${a}deg)` })));
  const ring1 = h('i', { class: 'mst-ru-wave', 'aria-hidden': 'true' });
  const ring2 = h('i', { class: 'mst-ru-wave two', 'aria-hidden': 'true' });
  const flash = h('i', { class: 'mst-ru-flash', 'aria-hidden': 'true' });
  const sweep = h('i', { class: 'mst-ru-sweep', 'aria-hidden': 'true' });
  const forge = h('div', { class: 'mst-ru-forge' }, h('i', { class: 'mst-ru-halo', 'aria-hidden': 'true' }), ring1, ring2, sparks, weapon, crestOld, crestNew, flash,
    h('span', { class: 'mst-ru-sweepbox', 'aria-hidden': 'true' }, sweep));

  // ---- text
  const kick = h('div', { class: 'mst-ru-kick' }, h('span', { class: 'mst-ru-art' }, itemArt(weaponId, 20)), h('span', null, w.name), h('b', null, 'Rank up'));
  const name = h('h2', { class: 'mst-ru-name display' }, rankName(rankAfter));
  const step = h('div', { class: 'mst-ru-step num' }, h('span', null, `Rank ${rankBefore}`), svg(ICONS.back, 'ico mst-ru-arrow'), h('b', null, `Rank ${rankAfter} of 10`));
  const tierEl = newTier ? h('div', { class: `mst-ru-tier t-${tier}` }, h('i', { class: 'mst-swatch', 'aria-hidden': 'true' }),
    h('span', null, h('b', null, `${TIER_NAME[tier]} tier`), h('small', null, `${TIER_NAME[tier]} aura now glows on ${w.name}`))) : null;
  const titleEl = newTitle ? h('div', { class: 'mst-ru-title' }, svg(ICONS.star, 'ico'), h('span', null, 'Title earned: ', h('b', null, newTitle))) : null;
  const rewards = ups.map((r) => ({ r, def: rewardForRank(r) })).filter((x) => x.def);
  const rows = rewards.map((x) => h('div', { class: `mst-ru-row t-${tierOf(x.r)}` },
    rankCrest(x.r, { size: 30 }), h('span', { class: 'mst-ru-rank' }, `Rank ${x.r} · ${rankName(x.r)}`), h('span', { class: 'mst-ru-chips' }, ...rewardChips(x.def!))));
  const list = h('div', { class: 'mst-ru-rewards', role: 'list', 'aria-label': 'Rank rewards' }, ...rows);
  rows.forEach((n) => n.setAttribute('role', 'listitem'));

  // ---- actions
  let done = false;
  const finish = () => { if (done) return; done = true; clearAll(); onDone?.(); };
  const close = () => { closeModal(); finish(); };
  const ready = status.claimable.length > 0;
  const later = h('button', { class: 'link-btn mst-later', type: 'button', onclick: () => { sfx('tap'); close(); } }, 'Later');
  const claim = ready ? button('Claim rewards', 'gold wide glow', () => {
    const r = claimWeapon(weaponId, claim!, undefined, { quiet: o.quiet });
    if (!r.ok) { close(); return; }
    claim!.replaceWith(button('Continue', 'plum wide', () => { sfx('tap'); close(); }));
    later.remove();   // claimed: Continue is the only way on
  }) : button('Continue', 'plum wide', () => { sfx('tap'); close(); });
  const actions = h('div', { class: 'mst-ru-actions' }, claim, ready ? later : null);
  const skipHint = h('span', { class: 'mst-ru-skip', 'aria-hidden': 'true' }, 'Tap to skip');

  const fx = h('div', { class: 'mst-ru-fx', 'aria-hidden': 'true' }, h('i', { class: 'mst-ru-veil' }), h('i', { class: 'mst-ru-rays' }), h('i', { class: 'mst-ru-rays two' }), h('i', { class: 'mst-ru-floor' }));
  const body = h('div', { class: 'mst-ru-body' }, kick, forge, name, step, tierEl, titleEl, list);
  const scroll = h('div', { class: 'mst-ru-scroll scroll-y' }, body);
  const panel = h('div', { class: `mst-ru t-${tier}` + (tier === 'aurora' ? ' aurora' : ''), role: 'dialog', 'aria-modal': 'true',
    'aria-label': `Rank up: ${w.name}, rank ${rankAfter} ${rankName(rankAfter)}${newTier ? `, ${TIER_NAME[tier]} tier` : ''}` }, fx, scroll, actions, skipHint);
  const root = h('div', { class: 'modal-back mst-ru-back' }, panel) as HTMLElement & { _onClose?: () => void };
  root._onClose = finish;   // Back / Escape close the layer like Later

  if (app.modalLayer) closeModal();
  app.root.appendChild(root);
  app.modalLayer = root;
  app.syncHistory();

  // ---- the timeline (WAAPI with fill, so skipping = finishing every animation; sounds and shakes are timers)
  const anims: Animation[] = [];
  const timers: number[] = [];
  let playing = !calm;
  const an = (el: Element | null, frames: Keyframe[], opt: KeyframeAnimationOptions) => { if (el && !calm) anims.push(el.animate(frames, { fill: 'both', ...opt })); };
  const at = (ms: number, fn: () => void) => { if (!calm) timers.push(window.setTimeout(fn, ms)); };
  function clearAll() { timers.forEach((t) => clearTimeout(t)); timers.length = 0; }
  const settle = () => { playing = false; panel.classList.add('settled'); skipHint.remove(); rows.forEach((r) => { r.style.opacity = ''; }); };
  const skip = () => {
    if (!playing) return;
    clearAll();
    for (const a of anims) { try { a.finish(); } catch { /* an infinite one: leave it */ } }
    settle();
  };
  panel.addEventListener('pointerdown', (e) => { if (playing && !(e.target as Element).closest('button')) { e.preventDefault(); skip(); } });

  if (calm) {
    settle();
    sfx('levelFanfare', { n: 1 }); buzz(20);
    return;
  }
  const IMPACT = 430;
  const EASE_SLAM = 'cubic-bezier(.3,.85,.35,1.15)';
  // 0. the forge darkens in the tier colour, the old emblem waits, embers gather
  an(fx.querySelector('.mst-ru-veil'), [{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: 'ease-out' });
  an(kick, [{ opacity: 0, transform: 'translateY(-10px)' }, { opacity: 1, transform: 'none' }], { duration: 260, delay: 60, easing: 'ease-out' });
  an(crestOld, [{ opacity: 0, transform: 'scale(.7)' }, { opacity: 1, transform: 'scale(1)', offset: 0.4 }, { opacity: 1, transform: 'scale(1.06)', offset: 0.85 },
    { opacity: 0, transform: 'scale(1.06) rotateY(90deg)' }], { duration: IMPACT, easing: 'ease-in' });
  an(forge.querySelector('.mst-ru-halo'), [{ opacity: 0, transform: 'scale(.4)' }, { opacity: .7, transform: 'scale(.8)', offset: 0.8 }, { opacity: 1, transform: 'scale(1.15)' }, { opacity: .85, transform: 'scale(1)' }], { duration: IMPACT + 400, easing: 'ease-out' });
  sfx('whoosh'); buzz(8);
  // 1. IMPACT: the new emblem forges in (flip + slam), shockwave, spark burst, flash, shake
  an(crestNew, [{ opacity: 0, transform: 'scale(1.5) rotateY(-90deg)' }, { opacity: 1, transform: 'scale(.9) rotateY(0)', offset: 0.55 }, { opacity: 1, transform: 'scale(1)' }],
    { duration: 380, delay: IMPACT - 60, easing: EASE_SLAM });
  an(flash, [{ opacity: 0 }, { opacity: .95, offset: 0.2 }, { opacity: 0 }], { duration: 420, delay: IMPACT });
  an(ring1, [{ opacity: .95, transform: 'scale(.35)' }, { opacity: 0, transform: 'scale(2.6)' }], { duration: 640, delay: IMPACT, easing: 'cubic-bezier(.1,.7,.3,1)' });
  an(ring2, [{ opacity: .8, transform: 'scale(.35)' }, { opacity: 0, transform: 'scale(3.4)' }], { duration: 820, delay: IMPACT + 110, easing: 'cubic-bezier(.1,.7,.3,1)' });
  sparks.querySelectorAll<HTMLElement>('i').forEach((sp, i) => {
    const d = 90 + (i % 3) * 34;
    const rot = `rotate(${sparkA[i]}deg)`;
    an(sp, [{ opacity: 0, transform: `${rot} translateY(-30px) scaleY(.4)` }, { opacity: 1, transform: `${rot} translateY(-46px) scaleY(1.2)`, offset: 0.18 },
      { opacity: 0, transform: `${rot} translateY(-${d + 30}px) scaleY(.5)` }], { duration: 560 + (i % 4) * 60, delay: IMPACT + (i % 3) * 30, easing: 'cubic-bezier(.15,.75,.35,1)' });
  });
  for (const r of fx.querySelectorAll('.mst-ru-rays')) an(r, [{ opacity: 0, transform: 'scale(.25)' }, { opacity: 1, transform: 'scale(1)' }], { duration: 700, delay: IMPACT - 40, easing: 'cubic-bezier(.15,.8,.3,1)' });
  an(fx.querySelector('.mst-ru-floor'), [{ opacity: 0 }, { opacity: 1 }], { duration: 500, delay: IMPACT, easing: 'ease-out' });
  at(IMPACT, () => {
    sfx('logoSlam'); buzz([28, 36, 60]);
    shakeNode(panel, tier === 'aurora' ? 11 : newTier ? 9 : 7, 380);
    rewardBurst(crestNew, { rarity: tier === 'aurora' ? 'mythic' : 'legendary', count: tier === 'aurora' ? 30 : 22, radius: 150, sound: false });
  });
  // 2. a light sweep across the emblem, the weapon rises with its aura
  an(sweep, [{ transform: 'translateX(-160%) skewX(-20deg)', opacity: 0 }, { opacity: 1, offset: 0.15 }, { transform: 'translateX(260%) skewX(-20deg)', opacity: 0 }], { duration: 620, delay: IMPACT + 180, easing: 'ease-in-out' });
  an(weapon, [{ opacity: 0, transform: 'translateY(40px) scale(.5) rotate(-12deg)' }, { opacity: 1, transform: 'translateY(-8px) scale(1.12)', offset: 0.7 }, { opacity: 1, transform: 'none' }],
    { duration: 460, delay: IMPACT + 140, easing: 'cubic-bezier(.2,.8,.3,1.1)' });
  at(IMPACT + 200, () => sfx('glint'));
  // 3. the rank name slams in, the tier and title follow
  an(name, [{ opacity: 0, transform: 'scale(2.5)', letterSpacing: '.3em' }, { opacity: 1, transform: 'scale(.94)', offset: 0.6 }, { opacity: 1, transform: 'scale(1)', letterSpacing: '.02em' }],
    { duration: 340, delay: IMPACT + 150, easing: 'cubic-bezier(.3,.9,.4,1)' });
  at(IMPACT + 230, () => { sfx('levelFanfare', { n: 1 }); shakeNode(name, 4, 220); });
  an(step, [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 260, delay: IMPACT + 300, easing: 'ease-out' });
  if (tierEl) {
    an(tierEl, [{ opacity: 0, transform: 'scaleX(.3)' }, { opacity: 1, transform: 'scaleX(1.04)', offset: 0.7 }, { opacity: 1, transform: 'none' }], { duration: 320, delay: IMPACT + 360, easing: 'ease-out' });
    at(IMPACT + 380, () => sfx('crest'));
  }
  if (titleEl) an(titleEl, [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 260, delay: IMPACT + 420, easing: 'ease-out' });
  // 4. the rewards fly out of the emblem into their rows
  const ROWS = IMPACT + 460;
  requestAnimationFrame(() => {
    if (!playing) return;
    const c = crestNew.getBoundingClientRect();
    const cx = c.left + c.width / 2, cy = c.top + c.height / 2;
    rows.forEach((row, i) => {
      const r = row.getBoundingClientRect();
      const dx = cx - (r.left + r.width / 2), dy = cy - (r.top + r.height / 2);
      an(row, [{ opacity: 0, transform: `translate(${dx.toFixed(0)}px, ${dy.toFixed(0)}px) scale(.2)` }, { opacity: 1, transform: 'translate(0, -4px) scale(1.03)', offset: 0.75 }, { opacity: 1, transform: 'none' }],
        { duration: 300, delay: ROWS + i * 90, easing: 'cubic-bezier(.2,.8,.3,1)' });
      at(ROWS + i * 90 + 260, () => { sfx('coinTick', { n: i }); buzz(6); });
    });
  });
  rows.forEach((row) => { row.style.opacity = '0'; });   // hidden until their flight starts (settle shows them)
  an(actions, [{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], { duration: 260, delay: ROWS + rows.length * 90 + 120, easing: 'ease-out' });
  at(ROWS + rows.length * 90 + 380, settle);
}

// ---------------------------------------------------------------- the Victory block
/** Victory-card mastery block: emblem, XP bar that fills with count-up, bonus lines, hero rank. */
export function victoryMasteryBlock(award: MasteryAward, status: MasteryStatus): { el: HTMLElement; play: (timers: number[]) => void; finish: () => void } {
  const w = getWeapon(award.weaponId);
  const max = award.rankAfter >= 10;
  const floor = status.floor, next = status.next ?? status.floor + 1;
  const span = Math.max(1, next - floor);
  const startPct = award.rankBefore < award.rankAfter ? 0 : Math.max(0, Math.min(100, ((award.xpBefore - floor) / span) * 100));
  const endPct = max ? 100 : Math.max(0, Math.min(100, ((award.xpAfter - floor) / span) * 100));
  const fill = h('i', { style: { width: `${startPct}%` } });
  const xpNum = h('b', { class: 'num mst-xp-n' }, `+0 XP`);
  const crest = rankCrest(status.rank, { size: 52, progress: endPct / 100 });
  const lines = h('div', { class: 'mst-lines' }, ...award.lines.map((l, i) => h('span', { class: 'mst-line', style: `--i:${i}` }, `${l.label} `, h('b', { class: 'num' }, `+${l.xp}`))));
  const sub = max ? 'Legend' : `${status.xp - floor} / ${span} to ${rankName(status.rank + 1)}`;
  const hero = award.heroRankAfter > award.heroRankBefore
    ? h('div', { class: 'mst-hero-up' }, h('b', null, 'Hero rank up'), h('span', null, `${getHero(award.heroId ?? '')?.name ?? 'Hero'} is now rank ${award.heroRankAfter}`)) : null;
  const el = h('div', { class: `vs-sec mst-vs t-${tierOf(status.rank)}` + (award.rankAfter > award.rankBefore ? ' ranked' : '') },
    h('div', { class: 'mst-vs-top' }, crest,
      h('div', { class: 'mst-vs-txt' }, h('small', null, 'Weapon mastery'), h('b', { class: 'display' }, w?.name ?? ''),
        h('span', null, status.name, ' · ', sub)),
      xpNum),
    h('div', { class: 'mst-bar', role: 'progressbar', 'aria-label': 'Mastery XP', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round(endPct)) }, fill),
    lines, hero);
  const play = (timers: number[]) => {
    const total = award.total;
    const rankUp = award.rankAfter > award.rankBefore;
    timers.push(window.setTimeout(() => {
      countUp(xpNum, 0, total, 700, { format: (v) => `+${Math.round(v)} XP`, sound: true });
      fill.style.transition = store.reduced ? 'none' : 'width 800ms cubic-bezier(.2,.8,.25,1)';
      if (rankUp) {
        // fill to the top, flash, then land on the leftover in the new rank
        fill.style.width = '100%';
        timers.push(window.setTimeout(() => { fill.style.transition = 'none'; fill.style.width = '0%'; void fill.offsetWidth; fill.style.transition = store.reduced ? 'none' : 'width 600ms cubic-bezier(.2,.8,.25,1)'; fill.style.width = `${endPct}%`; }, store.reduced ? 0 : 880));
      } else fill.style.width = `${endPct}%`;
    }, 1100));
    el.querySelectorAll<HTMLElement>('.mst-line').forEach((n, i) => {
      n.style.opacity = '0';
      timers.push(window.setTimeout(() => { n.style.opacity = ''; n.classList.add('in'); sfx('coinTick', { n: i }); }, 1000 + i * 160));
    });
  };
  /** Skip: the final frame at once (the bar at its end, the full XP number, every bonus line shown). */
  const finish = () => {
    fill.style.transition = 'none';
    fill.style.width = `${endPct}%`;
    xpNum.textContent = `+${award.total} XP`;
    el.querySelectorAll<HTMLElement>('.mst-line').forEach((n) => { n.style.opacity = ''; n.classList.add('in'); });
  };
  return { el, play, finish };
}
