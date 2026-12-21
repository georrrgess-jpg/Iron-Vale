/**
 * Item & reward visual kit: ONE rarity language for every screen that shows an item or a reward.
 *
 * - `rarityGem` / `rarityFrame` / `rarityLabel`: the Armory's tier look (common steel + circle gem, rare rivets + diamond,
 *   epic gilded brackets + hexagon + foil sheen, legendary thick gold + sunburst + star gem + glint) at any size.
 * - `itemTile`: framed weapon / skin / crest / trophy / hero art with its name, rarity word, NEW tag and an optional line.
 * - `rewardIcon` / `rewardChip`: a reward as a picture (minted coin, XP shield, chest by tier, item art, perk / frame
 *   marks) plus its amount in the strong numeric style.
 * - `flyToCounter` / `counterGain`: the collect beat: coins (or XP stars) fly with a short trail into the visible
 *   counter, which bumps, flashes and counts up, with coin ticks, a claim chime and a haptic.
 * - `rewardToast`: the unified reward toast (icon + title + amount). Plain `toast()` messages that announce a reward are
 *   routed here through `toastHook`, so existing callers keep working.
 *
 * Motion is transform/opacity only, particles are pooled and capped, idle sparkle runs only while on screen
 * (`watchSparkle`), and everything lands in its final state at once under reduced motion.
 */
import './css/rarity.css';
import { h, svg, toastHook } from './dom';
import { announce, placeToast, type AnnounceOpts } from './announce';
import { ICONS } from './icons';
import { img, has } from '../game/assets';
import { sfx, buzz } from '../game/audio';
import { store } from '../app/store';
import { itemArt, compactNum } from './components';
import { chestEl, type ChestTier } from './chest_art';
import { countUp, bump, gainTokens, gainHook, bannerHook, rewardBurst } from './juice';
import { itemName, itemRarity, itemKind, getCrest, getHero, getSkin, WEAPONS, SKINS } from '../core/content/items';
import type { Rarity } from '../core/types';

export type { Rarity };
export const RARITY_WORD: Record<Rarity, string> = { common: 'Common', rare: 'Rare', epic: 'Epic', legendary: 'Legendary', mythic: 'Mythic' };
const RANK: Record<Rarity, number> = { common: 0, rare: 1, epic: 2, legendary: 3, mythic: 4 };
export const rarityRank = (r: Rarity): number => RANK[r] ?? 0;
const reduced = () => store.reduced;

// ---------------------------------------------------------------- numbers
/** Full amounts with thousands separators ("12,480"); counters use `compactNum` ("12.4k"). */
export const fmtNum = (n: number): string => Math.round(n).toLocaleString('en-US');
/** Signed gain ("+150"). */
export const fmtGain = (n: number): string => `+${fmtNum(n)}`;
/** Attack, the ONE way every screen shows it: a whole number ("ATK 13"); mastery's share goes on a secondary line. */
export const fmtAtk = (v: number): string => String(Math.round(v));

// ---------------------------------------------------------------- idle sparkle: only while on screen
let io: IntersectionObserver | null = null;
/** Mark an element whose idle shimmer / sparkle should run only while it is visible (class `ik-on`). */
export function watchSparkle(el: Element): void {
  if (reduced()) return;
  if (!('IntersectionObserver' in window)) { el.classList.add('ik-on'); return; }
  io ??= new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.target.isConnected) { io?.unobserve(e.target); continue; }
      e.target.classList.toggle('ik-on', e.isIntersecting);
    }
  }, { rootMargin: '24px' });
  io.observe(el);
}

// ---------------------------------------------------------------- rarity primitives
/** Rarity gem by shape (circle, diamond, hexagon, star), never colour alone. */
export function rarityGem(r: Rarity, cls = ''): HTMLElement {
  return h('i', { class: `ik-gem g-${r}${cls ? ' ' + cls : ''}`, 'aria-hidden': 'true' });
}

/** Rarity word with its gem, in the tier colour ("◆ RARE"). */
export function rarityLabel(r: Rarity, cls = ''): HTMLElement {
  return h('span', { class: `ik-rlabel r-${r}${cls ? ' ' + cls : ''}` }, rarityGem(r), RARITY_WORD[r]);
}

/**
 * A rarity frame around `art` (sized `size` px): the tier's plate, rim, gem and ornaments. Epic and Legendary carry the
 * foil sheen; Legendary adds the sunburst, a glint and a twinkle (paused off screen).
 */
export function rarityFrame(r: Rarity, art?: Node | null, o: { size?: number; gem?: boolean; cls?: string; locked?: boolean } = {}): HTMLElement {
  const size = o.size ?? 56;
  const el = h('span', { class: `ik-frame r-${r}${size < 40 ? ' xs' : size < 60 ? ' sm' : ''}${o.locked ? ' locked' : ''}${o.cls ? ' ' + o.cls : ''}`, style: `--ik:${size}px`, 'aria-hidden': 'true' });
  if (r === 'legendary') el.append(h('i', { class: 'ik-burst' }));
  // mythic: a slow crimson/cyan aurora behind the art and a rotating prismatic rim (the most epic frame in the game)
  if (r === 'mythic') el.append(h('i', { class: 'ik-rim' }), h('i', { class: 'ik-aurora' }));
  if (art) el.append(h('span', { class: 'ik-art' }, art));
  if (o.gem !== false && size >= 34) el.append(rarityGem(r));
  if (r === 'epic' || r === 'legendary' || r === 'mythic') {
    el.append(h('i', { class: 'ik-foil' }));
    if (r !== 'epic') el.append(h('i', { class: 'ik-twinkle' }));
    if (r === 'mythic' && size >= 40) el.append(h('i', { class: 'ik-twinkle b' }));
    watchSparkle(el);
  }
  return el;
}

// ---------------------------------------------------------------- icons
/** The minted coin (styled globally by `.coin`, so every older coin matches). */
export function coinIcon(size = 20, cls = ''): HTMLElement {
  return h('i', { class: `coin ik-coin${cls ? ' ' + cls : ''}`, style: `width:${size}px;height:${size}px`, 'aria-hidden': 'true' });
}

const XP_SVG = '<svg viewBox="0 0 40 44" aria-hidden="true"><defs><linearGradient id="ikxp" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd37a"/><stop offset=".55" stop-color="#f0892e"/><stop offset="1" stop-color="#a8461a"/></linearGradient></defs>'
  + '<path d="M20 2 L37 8 V22 C37 32 29.5 38.5 20 42 C10.5 38.5 3 32 3 22 V8 Z" fill="#4a2414"/><path d="M20 5 L34 10 V22 C34 30.5 27.6 36 20 39 C12.4 36 6 30.5 6 22 V10 Z" fill="url(#ikxp)"/>'
  + '<path d="M20 11.5 L23 18.6 L30.6 19.2 L24.8 24.1 L26.6 31.6 L20 27.6 L13.4 31.6 L15.2 24.1 L9.4 19.2 L17 18.6 Z" fill="#fff6d8" stroke="#7a3412" stroke-width="1.4" stroke-linejoin="round"/>'
  + '<path d="M8.5 11.5 L20 7.3" stroke="#fff3c8" stroke-width="1.6" stroke-linecap="round" opacity=".75"/></svg>';
/** The XP mark: a star on the band shield. */
export function xpIcon(size = 20, cls = ''): HTMLElement {
  return h('i', { class: `ik-xp${cls ? ' ' + cls : ''}`, style: `width:${size}px;height:${size}px`, 'aria-hidden': 'true', html: XP_SVG });
}

export type { ChestTier };
/**
 * The chest picture by tier, drawn in code (ui/chest_art.ts): Victory (steel + glacier trim + ember core), Epic+ (violet
 * crystal star seal), free (frost steel, cyan core), Aurora Vault (obsidian, crimson/cyan crystal crown, prismatic heart).
 */
export function chestArt(tier: ChestTier = 'victory', size = 40, cls = ''): HTMLElement {
  const el = h('span', { class: `ik-chest t-${tier}${cls ? ' ' + cls : ''}`, style: `--ik:${size}px`, 'aria-hidden': 'true' }, chestEl(tier, size));
  if (tier === 'epic' && size >= 30) el.append(h('i', { class: 'ik-seal' }, rarityGem('epic')));
  if (tier === 'vault') watchSparkle(el);
  return el;
}

/** Art for any item-like id: weapon / skin (item art), crest, trophy, hero. */
function artFor(kind: string, id: string, size: number): HTMLElement {
  if (kind === 'crest') { const src = img(id); return src ? h('img', { class: 'ik-img', src, alt: '', draggable: 'false' }) : h('i', { class: 'rv-crest fallback sm' }); }
  if (kind === 'trophy') return h('img', { class: 'ik-img', src: img(has(id) ? id : 'trophy_bell'), alt: '', draggable: 'false' });
  if (kind === 'hero') return h('img', { class: 'ik-img hero', src: img(`${id}_idle`), alt: '', draggable: 'false' });
  return itemArt(id, size);
}

// ---------------------------------------------------------------- reward model
export type RewardKind = 'tokens' | 'xp' | 'chest' | 'epicChest' | 'freeChest' | 'vault' | 'item' | 'weapon' | 'skin' | 'crest' | 'trophy' | 'hero'
  | 'mastery' | 'perk' | 'frame' | 'title' | 'star' | 'rank';
export interface RewardSpec { kind: RewardKind; amount?: number; id?: string; label?: string; rarity?: Rarity }

const KIND_RARITY: Partial<Record<RewardKind, Rarity>> = { chest: 'rare', epicChest: 'epic', freeChest: 'rare', vault: 'mythic', crest: 'legendary', trophy: 'epic', hero: 'legendary', title: 'legendary', frame: 'rare', perk: 'rare', mastery: 'rare', rank: 'rare' };
/** Rarity used to frame a reward. */
export function rewardRarityOf(r: RewardSpec): Rarity {
  if (r.rarity) return r.rarity;
  if ((r.kind === 'item' || r.kind === 'weapon' || r.kind === 'skin') && r.id) return itemRarity(r.id) ?? 'common';
  return KIND_RARITY[r.kind] ?? 'common';
}

const PERK_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13.5 2 L5 13.5 H11 L9.8 22 L19 9.8 H13 Z" fill="#ffe38a" stroke="#7a4a10" stroke-width="1.5" stroke-linejoin="round"/></svg>';
const MASTERY_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="#2a3e55" stroke="#f5d58c" stroke-width="2"/><path d="M7 15.5 L12 6.5 L17 15.5 M9.2 12 H14.8" stroke="#ffe7a6" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>';

/** The picture of a reward (no text). Items and chests are framed by their rarity at sizes of 34 px and up. */
export function rewardIcon(r: RewardSpec, size = 40, o: { frame?: boolean } = {}): HTMLElement {
  const k = r.kind;
  const inner = Math.round(size * 0.82);
  if (k === 'tokens') return h('span', { class: 'ik-ico k-tokens', style: `--ik:${size}px`, 'aria-hidden': 'true' }, coinIcon(Math.round(size * (size >= 34 ? 0.66 : 0.86))), size >= 34 && (r.amount ?? 0) >= 50 ? coinIcon(Math.round(size * 0.46), 'ik-coin2') : null);
  if (k === 'xp') return h('span', { class: 'ik-ico k-xp', style: `--ik:${size}px`, 'aria-hidden': 'true' }, xpIcon(Math.round(size * 0.8)));
  if (k === 'chest' || k === 'epicChest' || k === 'freeChest' || k === 'vault') {
    const c = chestArt(k === 'epicChest' ? 'epic' : k === 'freeChest' ? 'free' : k === 'vault' ? 'vault' : 'victory', inner);
    return o.frame && size >= 34 ? rarityFrame(rewardRarityOf(r), c, { size, gem: false, cls: 'ik-ico k-chest' }) : h('span', { class: 'ik-ico k-chest', style: `--ik:${size}px`, 'aria-hidden': 'true' }, c);
  }
  if ((k === 'item' || k === 'weapon' || k === 'skin') && r.id) return rarityFrame(rewardRarityOf(r), itemArt(r.id, inner), { size, cls: 'ik-ico k-item' });
  if ((k === 'crest' || k === 'trophy' || k === 'hero') && r.id) return rarityFrame(rewardRarityOf(r), artFor(k, r.id, inner), { size, cls: `ik-ico k-${k}` });
  if (k === 'perk') return h('span', { class: 'ik-ico k-perk', style: `--ik:${size}px`, 'aria-hidden': 'true', html: PERK_SVG });
  if (k === 'mastery' || k === 'rank') return h('span', { class: 'ik-ico k-mastery', style: `--ik:${size}px`, 'aria-hidden': 'true', html: MASTERY_SVG });
  if (k === 'frame') return h('span', { class: 'ik-ico k-frame', style: `--ik:${size}px`, 'aria-hidden': 'true' }, h('i', { class: 'ik-ring' }));
  if (k === 'title') return h('span', { class: 'ik-ico k-title', style: `--ik:${size}px`, 'aria-hidden': 'true' }, svg(ICONS.shield, 'ico'));
  return h('span', { class: 'ik-ico k-star', style: `--ik:${size}px`, 'aria-hidden': 'true' }, svg(ICONS.star, 'ico'));
}

/** Short text of a reward for chips and toasts. */
export function rewardWords(r: RewardSpec): { title: string; amount: string } {
  const n = r.amount ?? 0;
  switch (r.kind) {
    case 'tokens': return { title: 'Tokens', amount: fmtGain(n) };
    case 'xp': return { title: 'XP', amount: `${fmtGain(n)} XP` };
    case 'mastery': return { title: 'Mastery', amount: `${fmtGain(n)}` };
    case 'chest': return { title: r.label ?? 'Victory Chest', amount: n > 1 ? `×${n}` : '' };
    case 'epicChest': return { title: r.label ?? 'Epic+ Chest', amount: n > 1 ? `×${n}` : '' };
    case 'freeChest': return { title: r.label ?? 'Free chest', amount: '' };
    case 'vault': return { title: r.label ?? 'Aurora Vault', amount: n > 1 ? `×${n}` : '' };
    case 'item': case 'weapon': case 'skin': return { title: r.id ? itemName(r.id) : r.label ?? '', amount: '' };
    case 'crest': return { title: r.id ? getCrest(r.id)?.name ?? 'Crest' : 'Crest', amount: '' };
    case 'hero': return { title: r.id ? getHero(r.id)?.name ?? 'Hero' : 'Hero', amount: '' };
    default: return { title: r.label ?? '', amount: n ? fmtGain(n) : '' };
  }
}

/**
 * A reward chip: icon + amount (currency) or icon + name (items), in the strong numeric style.
 * `size` 'sm' (inline, 22 px icon) or 'md' (32 px icon). `text` overrides the words.
 */
export function rewardChip(r: RewardSpec, o: { size?: 'sm' | 'md'; text?: string; cls?: string } = {}): HTMLElement {
  const sz = o.size ?? 'sm';
  const w = rewardWords(r);
  const amountLike = r.kind === 'tokens' || r.kind === 'xp' || r.kind === 'mastery';
  const text = o.text ?? (amountLike ? w.amount : [w.title, w.amount].filter(Boolean).join(' '));
  const rar = rewardRarityOf(r);
  return h('span', { class: `ik-chip k-${r.kind} r-${rar} ${sz}${o.cls ? ' ' + o.cls : ''}` },
    rewardIcon(r, sz === 'md' ? 32 : 22), h('b', { class: amountLike ? 'num' : '' }, text));
}

// ---------------------------------------------------------------- item tile
export interface TileOpts {
  size?: 'sm' | 'md' | 'lg';
  /** NEW tag */
  isNew?: boolean;
  /** a line under the name (e.g. "+25 mastery") or a node */
  sub?: string | Node | null;
  /** corner ribbon text (e.g. "Duplicate") */
  tag?: string;
  /** hide the name / rarity row */
  bare?: boolean;
  kind?: 'item' | 'crest' | 'trophy' | 'hero';
  rarity?: Rarity;
  name?: string;
  cls?: string;
}
const TILE_PX = { sm: 52, md: 70, lg: 112 } as const;
/** A framed item tile: art in the rarity frame, name, rarity word, NEW tag and an optional line. */
export function itemTile(id: string, o: TileOpts = {}): HTMLElement {
  const size = o.size ?? 'md';
  const px = TILE_PX[size];
  const kind = o.kind ?? (itemKind(id) ? 'item' : getCrest(id) ? 'crest' : id.startsWith('trophy') ? 'trophy' : 'item');
  const r: Rarity = o.rarity ?? (kind === 'item' ? itemRarity(id) ?? 'common' : (KIND_RARITY[kind as RewardKind] ?? 'common'));
  const name = o.name ?? (kind === 'crest' ? getCrest(id)?.name ?? '' : kind === 'hero' ? getHero(id)?.name ?? '' : kind === 'item' ? itemName(id) : '');
  const art = artFor(kind, id, Math.round(px * 0.84));
  const frame = rarityFrame(r, art, { size: px });
  const tile = h('div', { class: `ik-tile r-${r} sz-${size}${o.isNew ? ' is-new' : ''}${o.tag ? ' tagged' : ''}${o.cls ? ' ' + o.cls : ''}`, style: `--ik:${px}px` }, frame);
  if (o.tag) frame.append(h('span', { class: 'ik-tag' }, o.tag));
  if (o.isNew) frame.append(h('span', { class: 'ik-new' }, 'NEW'));
  if (!o.bare) {
    // Names never break mid-word (C5): the font steps down so the longest word fits the tile, then wraps on spaces only.
    const longest = name.split(/\s+/).reduce((m, w) => Math.max(m, w.length), 0);
    const fs = Math.max(9.5, Math.min(13, (px + 14) / Math.max(1, longest * 0.74)));
    tile.append(h('b', { class: `ik-name${longest > 9 ? ' long' : ''}`, style: `--nfs:${fs.toFixed(1)}px`, title: name }, name));
    tile.append(kind === 'item' ? rarityLabel(r) : h('span', { class: `ik-rlabel r-${r} kind` }, kind === 'crest' ? 'Crest' : kind === 'trophy' ? 'Trophy' : kind === 'hero' ? 'Hero' : RARITY_WORD[r]));
  }
  if (o.sub) tile.append(h('span', { class: 'ik-sub' }, o.sub));
  return tile;
}

/** Skin or weapon? (for "New weapon" / "New skin" words) */
export const itemWord = (id: string): string => (getSkin(id) ? 'skin' : itemKind(id) === 'weapon' ? 'weapon' : 'item');

// ---------------------------------------------------------------- flip-in reveal
/**
 * Flip a face-down tile (class `face-down`) to its face with rarity escalation: common quick, rare with a ring,
 * epic and legendary with a held shake and a glint burst. Resolves when the face is up.
 */
export function flipIn(tile: HTMLElement, r: Rarity, o: { delay?: number; sound?: boolean } = {}): Promise<void> {
  const frame = tile.querySelector<HTMLElement>('.ik-frame') ?? tile;
  const done = () => { tile.classList.remove('face-down'); tile.classList.add('face-up'); };
  if (reduced()) { done(); return Promise.resolve(); }
  const rank = RANK[r];
  const hold = [0, 60, 260, 420, 640][rank];
  const half = [110, 150, 180, 210, 240][rank];
  return new Promise((resolve) => {
    window.setTimeout(() => {
      // anticipation: higher tiers shiver before they turn
      const pre = rank >= 2 ? frame.animate([{ transform: 'rotate(0)' }, { transform: 'rotate(-4deg) scale(1.04)' }, { transform: 'rotate(4deg) scale(1.06)' }, { transform: 'rotate(-3deg) scale(1.06)' }, { transform: 'rotate(0) scale(1.05)' }],
        { duration: hold, easing: 'ease-in-out' }) : null;
      if (rank >= 2) tile.classList.add('charging');
      const turn = () => {
        const a = frame.animate([{ transform: 'scaleX(1)' }, { transform: 'scaleX(0.04)' }], { duration: half, easing: 'cubic-bezier(.5,0,.9,.6)' });
        a.onfinish = () => {
          tile.classList.remove('charging');
          done();
          if (o.sound !== false) {
            if (rank >= 2) sfx('rarityBurst', { rarity: r }); else if (rank === 1) sfx('reveal'); else sfx('pick');
            buzz(rank >= 4 ? [30, 30, 50, 30, 70] : rank >= 3 ? [20, 30, 40] : rank === 2 ? [14, 20] : 8);
            if (rank >= 4) sfx('ubMythic', { step: 1 });
          }
          frame.animate([{ transform: 'scaleX(0.04) scale(1)' }, { transform: `scaleX(1) scale(${1.1 + rank * 0.04})`, offset: 0.6 }, { transform: 'none' }], { duration: half + 140, easing: 'cubic-bezier(.34,1.56,.64,1)' });
          if (rank >= 1) rewardBurst(frame, { rarity: r, count: [0, 8, 14, 22, 30][rank], radius: [0, 60, 80, 110, 140][rank], sound: false });
          if (rank >= 2) frame.classList.add('ik-glint-now');
          window.setTimeout(() => frame.classList.remove('ik-glint-now'), 900);
          resolve();
        };
      };
      if (pre) pre.onfinish = turn; else turn();
    }, o.delay ?? 0);
  });
}

// ---------------------------------------------------------------- collect: fly to counter
let layer: HTMLElement | null = null;
const pool: HTMLElement[] = [];
let live = 0;
const MAX_LIVE = 42;
function fxLayer(): HTMLElement {
  if (!layer || !layer.isConnected) {
    layer = h('div', { class: 'ik-layer', 'aria-hidden': 'true' });
    (document.getElementById('app') ?? document.body).appendChild(layer);
  }
  return layer;
}
function take(cls: string): HTMLElement | null {
  if (live >= MAX_LIVE) return null;
  const el = pool.pop() ?? h('i', null);
  el.className = 'ik-p ' + cls;
  el.style.cssText = '';
  live++;
  fxLayer().appendChild(el);
  return el;
}
function give(el: HTMLElement): void { el.remove(); live = Math.max(0, live - 1); if (pool.length < 60) pool.push(el); }
function centre(t: Element | { x: number; y: number }): { x: number; y: number } {
  const root = (document.getElementById('app') ?? document.body).getBoundingClientRect();
  if (!(t instanceof Element)) return { x: t.x - root.left, y: t.y - root.top };
  const r = t.getBoundingClientRect();
  return { x: r.left + r.width / 2 - root.left, y: r.top + r.height / 2 - root.top };
}

/** The visible counter for a currency: in the open modal first, then the current screen. */
export function findCounter(kind: 'tokens' | 'xp'): HTMLElement | null {
  const modal = document.querySelector('.modal-back');
  const scopes: ParentNode[] = modal ? [modal, document] : [document];
  for (const sc of scopes) {
    for (const el of Array.from(sc.querySelectorAll<HTMLElement>(`[data-fly="${kind}"]`))) {
      if (el.classList.contains('fx-balance')) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 4 || r.height < 4 || r.bottom < 0 || r.top > innerHeight) continue;
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (hit && (el.contains(hit) || hit.closest('.ik-layer, .juice-layer'))) return el;
    }
  }
  return null;
}

/**
 * Bump, flash and count a counter up from `from` to `to` (its `.num` child, compact format), with a "+N" floater.
 */
export function counterGain(counter: HTMLElement, from: number, to: number, o: { ms?: number; sound?: boolean; format?: (n: number) => string } = {}): void {
  const num = counter.querySelector<HTMLElement>('.num') ?? counter;
  const fmt = o.format ?? ((n: number) => compactNum(Math.round(n)));
  if (to <= from || reduced()) { num.textContent = fmt(to); return; }
  counter.classList.remove('ik-flash'); void counter.offsetWidth; counter.classList.add('ik-flash');
  window.setTimeout(() => counter.classList.remove('ik-flash'), 900);
  countUp(num, from, to, o.ms ?? 650, { format: fmt, sound: o.sound });
  const c = centre(counter);
  const f = take('ik-float');
  if (f) {
    f.textContent = fmtGain(to - from);
    f.style.left = `${c.x}px`; f.style.top = `${c.y + 18}px`;
    const a = f.animate([{ transform: 'translate(-50%, 0) scale(.6)', opacity: 0 }, { transform: 'translate(-50%, 6px) scale(1.1)', opacity: 1, offset: 0.25 }, { transform: 'translate(-50%, 20px) scale(1)', opacity: 0 }],
      { duration: 1100, easing: 'cubic-bezier(.2,.8,.3,1)' });
    a.onfinish = () => give(f);
  }
}

/**
 * The collect beat: `count` coins (or XP stars) leave `from`, each with a short trail, and land in the visible counter
 * for `kind`; the counter bumps per landing, flashes and counts up by `amount`. With no counter on screen, tokens land in
 * the transient balance chip and XP shows a rising "+N XP". Resolves when the last one lands.
 */
export function flyToCounter(from: Element | { x: number; y: number }, kind: 'tokens' | 'xp', amount: number,
  o: { before?: number; count?: number; to?: HTMLElement | null; sound?: boolean } = {}): Promise<void> {
  if (amount <= 0) return Promise.resolve();
  const target = o.to ?? findCounter(kind);
  const before = o.before ?? (kind === 'tokens' ? store.save.tokens - amount : 0);
  if (!target) {
    if (kind === 'tokens') gainTokens(from, before, before + amount);
    else floatText(from, `${fmtGain(amount)} XP`);
    return Promise.resolve();
  }
  if (reduced()) { if (kind === 'tokens') counterGain(target, before, before + amount); return Promise.resolve(); }
  const n = o.count ?? Math.min(9, Math.max(3, Math.round(3 + Math.log2(1 + amount / 10))));
  const a = centre(from), b = centre(target);
  const cls = kind === 'tokens' ? 'coin' : 'xp';
  let landed = 0;
  let started = false;
  return new Promise((resolve) => {
    const land = (i: number) => {
      landed++;
      bump(target);
      if (o.sound !== false) { sfx('coinTick', { n: i }); if (i % 2 === 0) buzz(4); }
      if (!started && kind === 'tokens') { started = true; counterGain(target, before, before + amount, { ms: 120 * n + 300, sound: false }); }
      if (landed >= n) { if (o.sound !== false) sfx('claim'); resolve(); }
    };
    for (let i = 0; i < n; i++) {
      const sx = a.x + (Math.random() * 28 - 14), sy = a.y + (Math.random() * 20 - 10);
      const dx = b.x - sx, dy = b.y - sy;
      const mx = dx * 0.3 + (Math.random() * 80 - 40), my = Math.min(dy * 0.3, 0) - (30 + Math.random() * 40);
      const frames = (s0: number, s1: number): Keyframe[] => [
        { transform: `translate(-50%, -50%) scale(${s0 * 0.4})`, opacity: 0 },
        { transform: `translate(calc(-50% + ${mx}px), calc(-50% + ${my}px)) scale(${s0 * 1.15})`, opacity: 1, offset: 0.35, easing: 'cubic-bezier(.5,0,.9,.5)' },
        { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(${s1})`, opacity: 1, offset: 0.92 },
        { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(.2)`, opacity: 0 },
      ];
      const dur = 680 + Math.min(160, Math.hypot(dx, dy) * 0.18);
      const delay = i * 85;
      // trail: two fading ghosts on the same path a beat behind (pooled, capped with the coins)
      for (let g = 1; g <= 2; g++) {
        const t = take('ik-trail ' + cls);
        if (!t) break;
        t.style.left = `${sx}px`; t.style.top = `${sy}px`; t.style.opacity = '0';
        const ta = t.animate(frames(1 - g * 0.28, 0.5), { duration: dur, delay: delay + g * 38, easing: 'cubic-bezier(.3,.7,.4,1)', fill: 'both' });
        ta.onfinish = () => { ta.cancel(); give(t); };
      }
      const p = take(cls);
      if (!p) { land(i); continue; }
      if (cls === 'xp') p.innerHTML = XP_SVG; else p.textContent = '';
      p.style.left = `${sx}px`; p.style.top = `${sy}px`;
      const an = p.animate(frames(1, 0.7), { duration: dur, delay, easing: 'cubic-bezier(.3,.7,.4,1)', fill: 'both' });
      an.onfinish = () => { an.cancel(); give(p); land(i); };
    }
  });
}

/** A rising "+N" text at a point (no counter to land in). */
export function floatText(at: Element | { x: number; y: number }, text: string): void {
  if (reduced()) return;
  const c = centre(at);
  const f = take('ik-float big');
  if (!f) return;
  f.textContent = text;
  f.style.left = `${c.x}px`; f.style.top = `${c.y}px`;
  const a = f.animate([{ transform: 'translate(-50%, -50%) scale(.6)', opacity: 0 }, { transform: 'translate(-50%, -80%) scale(1.12)', opacity: 1, offset: 0.25 }, { transform: 'translate(-50%, -190%) scale(1)', opacity: 0 }],
    { duration: 1200, easing: 'cubic-bezier(.2,.8,.3,1)' });
  a.onfinish = () => give(f);
}

/** Chip pop on claim: squash-and-stretch with a ring (transform only). */
export function chipPop(el: Element): void {
  if (reduced()) return;
  (el as HTMLElement).animate([{ transform: 'scale(1)' }, { transform: 'scale(1.18)', offset: 0.3 }, { transform: 'scale(.94)', offset: 0.6 }, { transform: 'scale(1)' }], { duration: 380, easing: 'ease-out' });
}

// ---------------------------------------------------------------- reward toast
/**
 * The unified reward toast: icon tile + small title + strong amount or name. It goes through the ONE announcement queue
 * (ui/announce.ts): one at a time, never over a modal or a celebration, placed clear of buttons, nav rows and headers.
 * The element is returned at once (callers may add to it); it appears when its turn comes.
 */
export function rewardToast(r: RewardSpec | null, o: { title: string; text?: string; ms?: number; icon?: HTMLElement } & Pick<AnnounceOpts, 'quiet' | 'once' | 'onTap' | 'dismissible' | 'onShow'>): HTMLElement {
  const rar = r ? rewardRarityOf(r) : 'common';
  const icon = o.icon ?? (r ? rewardIcon(r, 40) : coinIcon(30));
  const el = h('div', { class: `ik-toast r-${rar}`, role: 'status', 'aria-live': 'polite' },
    h('span', { class: 'ik-t-ic' }, icon),
    h('span', { class: 'ik-t-txt' }, h('small', null, o.title), o.text ? h('b', { class: r && (r.kind === 'tokens' || r.kind === 'xp') ? 'num' : '' }, o.text) : null));
  return announce(el, {
    ms: o.ms ?? 2600, quiet: o.quiet, once: o.once, onTap: o.onTap, dismissible: o.dismissible, onShow: o.onShow,
    enter: (n) => {
      n.animate([{ transform: 'translate(-50%, -24px) scale(.86)', opacity: 0 }, { transform: 'translate(-50%, 3px) scale(1.03)', opacity: 1, offset: 0.6 }, { transform: 'translate(-50%, 0) scale(1)', opacity: 1 }],
        { duration: 340, easing: 'cubic-bezier(.34,1.56,.64,1)', fill: 'backwards' });
      const ic = n.querySelector('.ik-t-ic');
      if (ic) ic.animate([{ transform: 'scale(.4) rotate(-12deg)' }, { transform: 'scale(1.2) rotate(4deg)', offset: 0.6 }, { transform: 'none' }], { duration: 420, delay: 120, easing: 'ease-out', fill: 'backwards' });
    },
  });
}

const byName = new Map<string, string>();
const idByName = (name: string): string | undefined => {
  if (!byName.size) for (const x of [...WEAPONS, ...SKINS]) byName.set(x.name.toLowerCase(), x.id);
  return byName.get(name.toLowerCase().trim());
};

/**
 * Route a plain `toast()` that announces a reward to the reward toast. Returns false for anything else.
 * Recognised: "<item> added to your collection", "<item> unlocked", "+N tokens", "Victory Chest added",
 * "Claimed N: +X tokens, 1 chest to open, +Y XP".
 */
export function rewardToastFor(msg: string): boolean {
  let m = /^(.+) added to your collection$/.exec(msg) ?? /^(.+) unlocked$/.exec(msg);
  if (m) {
    const id = idByName(m[1]);
    if (!id) return false;
    rewardToast({ kind: 'item', id }, { title: `New ${itemWord(id)}`, text: itemName(id) });
    return true;
  }
  m = /^\+(\d[\d,]*) tokens$/.exec(msg);
  if (m) { const n = Number(m[1].replace(/,/g, '')); rewardToast({ kind: 'tokens', amount: n }, { title: 'Tokens', text: fmtGain(n) }); return true; }
  if (msg === 'Aurora Vault added') { rewardToast({ kind: 'vault' }, { title: 'Reward', text: 'Aurora Vault' }); return true; }
  if (msg === 'Victory Chest added') { rewardToast({ kind: 'chest' }, { title: 'Reward', text: 'Victory Chest' }); return true; }
  m = /^Claimed (\d+): (.+)$/.exec(msg);
  if (m) {
    const tok = /\+(\d[\d,]*) tokens/.exec(m[2]);
    const xp = /\+(\d[\d,]*) XP/.exec(m[2]);
    const ch = /(\d+) chests? to open/.exec(m[2]);
    const parts = h('span', { class: 'ik-t-chips' },
      tok ? rewardChip({ kind: 'tokens', amount: Number(tok[1].replace(/,/g, '')) }) : null,
      ch ? rewardChip({ kind: 'chest', amount: Number(ch[1]) }, { text: `×${ch[1]}` }) : null,
      xp ? rewardChip({ kind: 'xp', amount: Number(xp[1].replace(/,/g, '')) }) : null);
    const el = rewardToast(null, { title: `Claimed ${m[1]} reward${m[1] === '1' ? '' : 's'}`, icon: chestArt('victory', 34) });
    el.querySelector('.ik-t-txt')?.append(parts);
    return true;
  }
  return false;
}
toastHook.reward = rewardToastFor;
// plain feedback toasts use the same safe zone (never over back buttons, nav rows or primary CTAs); combat places its own
toastHook.place = placeToast;
// sweeping banners ("You are level N") become notices in the same queue: never stacked, never over a modal or a header
bannerHook.show = (title, sub, o) => {
  const t = rewardToast(null, { title, text: sub, ms: Math.max(2600, o.ms ?? 2600), onShow: () => { sfx('levelUp'); buzz([16, 24, 32]); } });
  const tone = o.tone && o.tone !== 'gold' ? o.tone : 'legendary';
  t.classList.remove('r-common'); t.classList.add(`r-${tone}`, 'an-banner');
  return true;
};
// token gains from older callers (gainTokens) land in the visible counter when a screen has one
gainHook.land = (from, before, after) => {
  const c = findCounter('tokens');
  if (!c) return false;
  void flyToCounter(from, 'tokens', after - before, { before, to: c });
  return true;
};
