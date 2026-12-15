/**
 * Mastery UI helpers shared by the Mastery screen, Armory, Preview, Combat and Victory:
 * rank crests, aura classes (CSS only, put on a container), reward claiming and the rank-up moment.
 * Core rules live in src/core/mastery.ts; styling in css/mastery.css.
 */
import { h } from './dom';
import { sfx, buzz } from '../game/audio';
import { store } from '../app/store';
import { app, openModal, closeModal } from '../app/app';
import { button, ribbon, itemArt } from './components';
import { rewardBurst, confetti, squash, gainTokens, countUp } from './juice';
import { celebrateRank, celebrateXp, radiate } from './levelup';
import { getWeapon, getHero } from '../core/content/items';
import { currentChestChapter } from '../core/progression';
import {
  claimHeroReward, claimWeaponReward, heroRankName, masteryStatus, rankName, rewardForRank, rewardText, trimForRank, type MasteryAward, type MasteryStatus,
} from '../core/mastery';
import type { MasteryRewardDef, MasteryTrim } from '../core/balance';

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

export const tierOf = (rank: number): 'steel' | MasteryTrim => trimForRank(rank) ?? 'steel';
const TIER_TONE: Record<string, { tone: string; hi: string }> = {
  steel: { tone: '#aab4c6', hi: '#e8eefc' }, bronze: { tone: '#c98a4b', hi: '#ffd9a8' }, silver: { tone: '#dfe6f2', hi: '#ffffff' },
  gold: { tone: '#f5c45a', hi: '#fff3c4' }, prismatic: { tone: '#b98cff', hi: '#f0e0ff' },
};
/** Celebration colours of a rank's tier (the same palette as its crest). */
export const tierTone = (rank: number) => TIER_TONE[tierOf(rank)] ?? TIER_TONE.steel;

/** Round rank crest: a progress ring around a numbered disc. `progress` 0..1 fills the ring. */
export function rankCrest(rank: number, o: { size?: number; progress?: number; label?: string; glow?: boolean } = {}): HTMLElement {
  const size = o.size ?? 56;
  const el = h('span', { class: `mst-crest t-${tierOf(rank)}` + (rank >= 10 ? ' maxed' : '') + (o.glow ? ' aglow' : ''), style: `--sz:${size}px;--p:${Math.max(0, Math.min(1, o.progress ?? 1))}`, role: 'img', 'aria-label': o.label ?? `Rank ${rank}, ${rankName(rank)}` },
    h('i', { class: 'mc-ring', 'aria-hidden': 'true' }),
    h('b', { class: 'mc-num num', 'aria-hidden': 'true' }, String(rank)));
  return el;
}

/** Tiny rank badge for item cards and relic plates (hidden at rank 1: nothing to show yet). */
export function rankBadge(weaponId: string): HTMLElement | null {
  const st = masteryStatus(store.save, weaponId);
  if (st.rank <= 1) return null;
  return h('span', { class: `mst-badge t-${tierOf(st.rank)}`, 'aria-hidden': 'true', title: `${st.name} (rank ${st.rank})` }, h('b', { class: 'num' }, String(st.rank)));
}

/** Reward chips for a rank's reward: tokens, chest, perk, aura, title. */
export function rewardChips(r: MasteryRewardDef): HTMLElement[] {
  const chips: HTMLElement[] = [];
  if (r.tokens) chips.push(h('span', { class: 'mst-chip tok' }, h('i', { class: 'coin' }), h('b', { class: 'num' }, String(r.tokens))));
  if (r.chest) chips.push(h('span', { class: 'mst-chip chest' + (r.chest === 'epic' ? ' epic' : '') }, r.chest === 'epic' ? 'Epic+ Chest' : 'Chest'));
  if (r.perk) chips.push(h('span', { class: 'mst-chip perk' }, rewardText({ perk: r.perk })));
  if (r.trim) chips.push(h('span', { class: `mst-chip aura t-${r.trim}` }, `${r.trim[0].toUpperCase()}${r.trim.slice(1)} aura`));
  if (r.title) chips.push(h('span', { class: 'mst-chip title' }, 'Title'));
  return chips;
}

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
  if (top >= 2) celebrateRank({ title: 'HERO RANK', name: `${getHero(heroId)?.name ?? 'Hero'} · ${heroRankName(top)}`, rank: top, crest: rankCrest(top, { size: 60, glow: true }), ...tierTone(top), ms: 1500, passive: true });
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

/**
 * The rank-up moment: crest slams in with a ring flash and burst, the new rank and title, the rewards, and a
 * Claim button that pays everything ready for the weapon (nothing is ever lost; Later keeps it claimable).
 */
export function rankUpMoment(weaponId: string, rankBefore: number, rankAfter: number, onDone?: () => void, o: { quiet?: boolean } = {}): void {
  const w = getWeapon(weaponId);
  if (!w || rankAfter <= rankBefore) { onDone?.(); return; }
  const ups: number[] = [];
  for (let r = rankBefore + 1; r <= rankAfter; r++) ups.push(r);
  const crest = rankCrest(rankAfter, { size: 132, glow: true });
  const flash = h('i', { class: 'mst-flash', 'aria-hidden': 'true' });
  const status = masteryStatus(store.save, weaponId);
  const title = status.title;
  const rewards = ups.map((r) => ({ r, def: rewardForRank(r) })).filter((x) => x.def);
  const list = h('div', { class: 'mst-ru-rewards' }, ...rewards.map((x) => h('div', { class: 'mst-ru-row' },
    h('span', { class: 'mst-ru-rank' }, `Rank ${x.r}`), h('span', { class: 'mst-ru-chips' }, ...rewardChips(x.def!)))));
  const claim = button('Claim rewards', 'gold wide', () => {
    const r = claimWeapon(weaponId, claim, undefined, { quiet: o.quiet });
    if (!r.ok) { closeModal(); onDone?.(); return; }
    claim.replaceWith(button('Continue', 'plum wide', () => { sfx('tap'); closeModal(); onDone?.(); }));
    later.remove();   // claimed: Continue is the only way on
  });
  const later = h('button', { class: 'link-btn mst-later', type: 'button', onclick: () => { closeModal(); onDone?.(); } }, 'Later');
  const box = h('div', { class: `panel mst-rankup t-${tierOf(rankAfter)}`, role: 'dialog', 'aria-label': `Rank up: ${w.name} ${rankName(rankAfter)}` },
    ribbon('Rank up!', true),
    h('div', { class: 'mst-ru-stage' }, flash, crest),
    h('div', { class: 'mst-ru-name' }, h('small', null, w.name), h('b', { class: 'display' }, rankName(rankAfter)),
      title ? h('em', null, `Title: ${title}`) : null),
    h('div', { class: 'mst-ru-art' }, itemArt(weaponId, 56)),
    list, claim, later);
  openModal(box, { dismissable: false });
  sfx('levelFanfare', { n: 1 }); buzz([20, 30, 40]);
  // the same radiance as the level-up moment (rays, ring, sparks) behind the crest, tinted by the rank's tier
  const tone = tierTone(rankAfter);
  radiate(box.querySelector<HTMLElement>('.mst-ru-stage') ?? box, { tone: tone.tone, hi: tone.hi, big: true });
  window.setTimeout(() => { rewardBurst(crest, { rarity: 'legendary', count: 22, radius: 130 }); confetti(crest, { count: 30, spread: 150 }); }, store.reduced ? 0 : 260);
}

/** Victory-card mastery block: crest, XP bar that fills with count-up, bonus lines, hero rank. */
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
  const el = h('div', { class: 'vs-sec mst-vs' + (award.rankAfter > award.rankBefore ? ' ranked' : '') },
    h('div', { class: 'mst-vs-top' }, crest,
      h('div', { class: 'mst-vs-txt' }, h('small', null, 'Weapon mastery'), h('b', { class: 'display' }, w?.name ?? ''),
        h('span', null, `${status.name}${status.title ? '' : ''}`, ' · ', sub)),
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
