/**
 * Mastery UI helpers shared by the Mastery screen, Armory, Heroes, Preview, Combat and Victory:
 * the forged rank emblem (code-drawn SVG that grows ornaments with rank), aura classes (CSS only, put on a container),
 * reward chips, reward claiming and the rank-up moment. Core rules live in src/core/mastery.ts; styling in css/mastery.css.
 *
 * Emblem language (Frostforge): a chamfered hexagon core inside a progress ring. Tiers change the metal
 * (Steel, Bronze, Silver, Gold, Prismatic aurora); ranks add ornaments: side blades at 3, crown spikes at 5, wings at 7,
 * a star halo at 9. So a glance says both "which tier" and "how far up".
 */
import { h, svg } from './dom';
import { ICONS } from './icons';
import { sfx, buzz } from '../game/audio';
import { store } from '../app/store';
import { app, openModal, closeModal } from '../app/app';
import { button, itemArt } from './components';
import { rewardBurst, confetti, squash, gainTokens, countUp } from './juice';
import { celebrateRank, celebrateXp } from './levelup';
import { chestArt } from './itemkit';
import { getWeapon, getHero } from '../core/content/items';
import { currentChestChapter } from '../core/progression';
import {
  claimHeroReward, claimWeaponReward, heroRankName, masteryStatus, rankName, rewardForRank, rewardText, trimForRank, type MasteryAward, type MasteryStatus,
} from '../core/mastery';
import { HERO_RANK_NAMES, type MasteryRewardDef, type MasteryTrim } from '../core/balance';

export type Tier = 'steel' | MasteryTrim;

/** CSS class for a rank's aura (put on any container that holds a rig or weapon art). */
export function auraClass(weaponId: string): string {
  const st = masteryStatus(store.save, weaponId);
  return st.trim ? `mst-aura mst-aura-${st.trim}` : '';
}
export function applyAura(el: Element, weaponId: string): void {
  el.classList.remove('mst-aura', 'mst-aura-bronze', 'mst-aura-silver', 'mst-aura-gold', 'mst-aura-prismatic');
  const c = auraClass(weaponId);
  if (c) el.classList.add(...c.split(' '));
}

/** Weapon rank -> tier (Steel 1-2, Bronze 3-4, Silver 5-6, Gold 7-9, Prismatic 10). */
export const tierOf = (rank: number): Tier => trimForRank(rank) ?? 'steel';
/** Hero rank (1..5) -> tier, one metal per rank. */
const HERO_TIERS: readonly Tier[] = ['steel', 'bronze', 'silver', 'gold', 'prismatic'];
export const heroTierOf = (rank: number): Tier => HERO_TIERS[Math.max(1, Math.min(HERO_TIERS.length, rank)) - 1];
export const TIER_NAME: Record<Tier, string> = { steel: 'Steel', bronze: 'Bronze', silver: 'Silver', gold: 'Gold', prismatic: 'Prismatic' };

/** Metal palette per tier: lo (shadow), mid (body), hi (edge light). Prismatic is the crimson/cyan aurora. */
export const TIER_METAL: Record<Tier, { lo: string; mid: string; hi: string }> = {
  steel: { lo: '#2c3d54', mid: '#8fa6c0', hi: '#e6f0fb' },
  bronze: { lo: '#4e2511', mid: '#cf7f48', hi: '#ffd6b0' },
  silver: { lo: '#41546c', mid: '#c8d8ec', hi: '#ffffff' },
  gold: { lo: '#6e3b08', mid: '#ffb23e', hi: '#fff1c8' },
  prismatic: { lo: '#3a0b22', mid: '#ff2f5f', hi: '#36e6ff' },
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
  const prism = tier === 'prismatic';
  const orn = o.orn ?? rank;
  const p = Math.max(0, Math.min(1, progress));
  const body = prism
    ? `<linearGradient id="${id}b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffe0ea"/><stop offset=".35" stop-color="#ff2f5f"/><stop offset=".65" stop-color="#7a3cff"/><stop offset="1" stop-color="#36e6ff"/></linearGradient>`
    : `<linearGradient id="${id}b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${m.hi}"/><stop offset=".45" stop-color="${m.mid}"/><stop offset="1" stop-color="${m.lo}"/></linearGradient>`;
  const ring = prism
    ? `<linearGradient id="${id}r" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#ff2f5f"/><stop offset=".5" stop-color="#b35cff"/><stop offset="1" stop-color="#36e6ff"/></linearGradient>`
    : `<linearGradient id="${id}r" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${m.hi}"/><stop offset="1" stop-color="${m.mid}"/></linearGradient>`;
  const core = `<radialGradient id="${id}c" cx=".5" cy=".3" r=".8"><stop offset="0" stop-color="#2b4163"/><stop offset="1" stop-color="#0c1420"/></radialGradient>`;
  const orns: string[] = [];
  if (orn >= 9) orns.push(`<polygon class="mce-halo" points="${starPts(8, 50, 34)}" fill="url(#${id}b)" opacity=".55"/>`);
  if (orn >= 7) orns.push(`<g fill="url(#${id}b)" stroke="${m.lo}" stroke-width="1"><path d="${WING}"/><path d="${WING}" transform="scale(-1,1)"/></g>`);
  if (orn >= 3) orns.push(`<g fill="url(#${id}b)" stroke="${m.lo}" stroke-width="1"><path d="${BLADE}"/><path d="${BLADE}" transform="scale(-1,1)"/></g>`);
  if (orn >= 5) orns.push(`<g fill="url(#${id}b)" stroke="${m.lo}" stroke-width="1"><path d="M-7,-33 L0,-49 L7,-33 Z"/><path d="M-19,-29 L-16,-41 L-10,-32 Z"/><path d="M19,-29 L16,-41 L10,-32 Z"/><path d="M-6,33 L0,45 L6,33 Z"/></g>`);
  const r = 40, C = 2 * Math.PI * r;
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
  const el = svg(emblemSvg(rank, tier, o.progress ?? 1, { orn: o.orn ?? (o.tier ? rank * 2 - 1 : rank) }), `mst-crest t-${tier}` + (tier === 'prismatic' ? ' maxed' : '') + (o.glow ? ' aglow' : '') + (size < 30 ? ' tiny' : ''));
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
  confetti(from, { count: 24 }); rewardBurst(from, { rarity: chests ? 'epic' : 'gold', count: 14 });
  if (tokens > 0) gainTokens(from, tokensBefore, store.save.tokens);
  if (chests) window.setTimeout(() => sfx('rarityBurst', { rarity: 'rare' }), 260);
}

/** Open the Mastery screen (weapon optional). */
export const openMastery = (weaponId?: string): void => { sfx('tap'); buzz(8); app.push('mastery', weaponId ? { weapon: weaponId } : {}); };

// ---------------------------------------------------------------- the rank-up moment
/**
 * The rank-up moment: a forged emblem slams into a burst of tier-coloured rays and shock rings, shards fly, the old rank
 * steps up to the new one, a tier banner announces a new aura, and the rewards deal in one by one. One Claim pays everything
 * ready for the weapon (nothing is ever lost; Later keeps it claimable).
 */
export function rankUpMoment(weaponId: string, rankBefore: number, rankAfter: number, onDone?: () => void, o: { quiet?: boolean } = {}): void {
  const w = getWeapon(weaponId);
  if (!w || rankAfter <= rankBefore) { onDone?.(); return; }
  const ups: number[] = [];
  for (let r = rankBefore + 1; r <= rankAfter; r++) ups.push(r);
  const tier = tierOf(rankAfter);
  const newTier = tierOf(rankBefore) !== tier;
  const crest = rankCrest(rankAfter, { size: 136, glow: true });
  const shards = h('div', { class: 'mst-ru-shards', 'aria-hidden': 'true' }, ...Array.from({ length: 10 }, (_, i) => h('i', { style: `--a:${i * 36 + 8}deg;--d:${(i % 3) * 60}ms` })));
  const stage = h('div', { class: 'mst-ru-stage' },
    h('i', { class: 'mst-ru-rays', 'aria-hidden': 'true' }), h('i', { class: 'mst-flash', 'aria-hidden': 'true' }), h('i', { class: 'mst-flash f2', 'aria-hidden': 'true' }), shards, crest);
  const status = masteryStatus(store.save, weaponId);
  const title = status.title;
  const rewards = ups.map((r) => ({ r, def: rewardForRank(r) })).filter((x) => x.def);
  const list = h('div', { class: 'mst-ru-rewards' }, ...rewards.map((x, i) => h('div', { class: `mst-ru-row t-${tierOf(x.r)}`, style: `--i:${i}` },
    rankCrest(x.r, { size: 30 }), h('span', { class: 'mst-ru-rank' }, `Rank ${x.r} · ${rankName(x.r)}`), h('span', { class: 'mst-ru-chips' }, ...rewardChips(x.def!)))));
  const claim = button('Claim rewards', 'gold wide', () => {
    const r = claimWeapon(weaponId, claim, undefined, { quiet: o.quiet });
    if (!r.ok) { closeModal(); onDone?.(); return; }
    claim.replaceWith(button('Continue', 'plum wide', () => { sfx('tap'); closeModal(); onDone?.(); }));
    later.remove();   // claimed: Continue is the only way on
  });
  const later = h('button', { class: 'link-btn mst-later', type: 'button', onclick: () => { closeModal(); onDone?.(); } }, 'Later');
  const box = h('div', { class: `panel mst-rankup t-${tier}`, role: 'dialog', 'aria-label': `Rank up: ${w.name} ${rankName(rankAfter)}` },
    h('div', { class: 'mst-ru-banner', 'aria-hidden': 'true' }, h('b', null, 'RANK UP')),
    stage,
    h('div', { class: 'mst-ru-step num', 'aria-hidden': 'true' }, h('span', null, `Rank ${rankBefore}`), svg(ICONS.back, 'ico mst-ru-arrow'), h('b', null, `Rank ${rankAfter}`)),
    h('div', { class: 'mst-ru-name' }, h('small', null, h('span', { class: 'mst-ru-art' }, itemArt(weaponId, 22)), w.name), h('b', { class: 'display' }, rankName(rankAfter)),
      title ? h('em', null, `Title earned: ${title}`) : null),
    newTier ? h('div', { class: `mst-ru-tier t-${tier}` }, h('i', { class: 'mst-swatch', 'aria-hidden': 'true' }), h('span', null, h('b', null, `${TIER_NAME[tier]} tier`), h('small', null, `${TIER_NAME[tier]} aura now glows on ${w.name}`))) : null,
    list, claim, later);
  openModal(box, { dismissable: false });
  sfx('levelFanfare', { n: 1 }); buzz([20, 30, 40]);
  window.setTimeout(() => { rewardBurst(crest, { rarity: 'legendary', count: 22, radius: 130 }); confetti(crest, { count: 30, spread: 150 }); }, store.reduced ? 0 : 300);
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
