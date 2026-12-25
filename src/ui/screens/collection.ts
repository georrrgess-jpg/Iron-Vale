/**
 * Armory (route `armory`; `collection` is an alias that keeps filters and focus).
 *
 * The loadout on top: the hero on the hall's stone round holding the previewed weapon (live try-on, rarity aura), the total Power
 * (tap it for where it comes from) and a rail with the rune sockets and the way into the Forge. Below: Weapons | Skins | Crests
 * (plus a Mastery shortcut), one row of sort and family filters, the collection track with its next reward, and big cards
 * (art, name, Power and its gap, element, mastery rank; nothing is drawn over the art). A docked bar holds the one action for the
 * selected card; the detail sheet compares it with the equipped weapon and shows its perk, mastery ladder and source.
 * Opened from another screen (pushed), Equip returns there. Params: { pushed?, tab?, family?, focus? }.
 */
import { h, svg, toast, append } from '../dom';
import { register, app, openModal, closeModal } from '../../app/app';
import { store } from '../../app/store';
import { sfx, buzz, playMusic } from '../../game/audio';
import { img } from '../../game/assets';
import { ICONS } from '../icons';
import { button, itemArt, rarityTag, familyLabel, FAMILY_PERK, FAMILY_SHORT, ribbon, compactNum } from '../components';
import { buildRig } from '../rig';
import { WEAPONS, SKINS, HEROES, CRESTS, getWeapon, getHero, getSkin, getCrest, itemName, itemRarity } from '../../core/content/items';
import { CHAPTERS, highestUnlockedChapter, MISSIONS } from '../../core/content/campaign';
import { equip, markSeen, weaponAttack, setPursuit, pursuitInfo, canPursue, setProfileCrest } from '../../core/progression';
import { catalog, buy, TOKEN_RATE_TEXT } from '../../core/chest';
import { guideCards } from '../../core/damage_explain';
import { MASTERY_RANK_XP } from '../../core/balance';
import type { HeroId, Rarity, WeaponFamily } from '../../core/types';
import { masteryStatus, rewardText, rankName, rewardForRank, claimableCount } from '../../core/mastery';
import { rankCrest, openMastery } from '../mastery';
import { CHALLENGE_LIST, challengeRecord } from '../core_adapters';
import { skinProgress, heroThumb } from './heroes';
import { rarityGem, itemTile, coinIcon, fmtNum, rewardIcon as kitIcon, rewardToast, flyToCounter } from '../itemkit';
import { countUp } from '../juice';
import { elementIcon } from '../element_icons';
import { runeArt, runeSocketArt } from '../rune_art';
import { payRunes, runeToast } from '../rune_flow';
import { affinityText, ELEMENTS } from '../../core/elements';
import { claimCollection, collectionClaimable, collectionTracks, type CollectionReward, type CollectionTrack } from '../../core/collection';
import { RUNE_THIRD_SOCKET_LEVEL, forgeOpen, forgeWaiting, getRune, loadoutPower, needsForgeIntro, runeLevel, shownWeaponPower, socketed, type RuneGain } from '../../core/runes';
import type { SaveState } from '../../core/types';

type Tab = 'weapons' | 'skins' | 'crests';
type Sort = 'rarity' | 'attack' | 'mastery' | 'newest';
const FAMILIES: Array<WeaponFamily | 'all'> = ['all', 'greatsword', 'twin', 'hammer', 'spear', 'bow'];
const RARITIES: Rarity[] = ['common', 'rare', 'epic', 'legendary', 'mythic'];
const RANK: Record<Rarity, number> = { common: 0, rare: 1, epic: 2, legendary: 3, mythic: 4 };
const SORTS: Array<{ id: Sort; label: string }> = [
  { id: 'rarity', label: 'Rarity' }, { id: 'attack', label: 'Power' }, { id: 'mastery', label: 'Mastery' }, { id: 'newest', label: 'Newest' },
];
/** Power, Attack and their gaps show as whole numbers. */
const fmt = fmtNum;
/** Power on the shown scale (core/runes.ts): a starter weapon is about 1,000. */
const weaponPower = (s: SaveState, id: string): number => shownWeaponPower(s, id);
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/** Small family glyphs (24 px box, currentColor) so a card says what kind of weapon it is without words. */
const FAM_ICON: Record<string, string> = {
  greatsword: '<path d="M12 1.5l2.6 11H9.4zM8 12.5h8v2H8zM11 14.5h2V22h-2z"/>',
  twin: '<path d="M7 2l2.3 9.5H4.7zM4 11.5h6v1.8H4zM6.1 13.3h1.8V21H6.1zM17 2l2.3 9.5h-4.6zM14 11.5h6v1.8h-6zM16.1 13.3h1.8V21h-1.8z"/>',
  hammer: '<path d="M4 3h13a1 1 0 011 1v6a1 1 0 01-1 1H4a1 1 0 01-1-1V4a1 1 0 011-1zM9.8 11h2.4v10.5H9.8z"/>',
  spear: '<path d="M12 1.5l3.2 6.5H8.8zM7.5 8h9v1.8h-9zM11.1 9.8h1.8V22h-1.8z"/>',
  bow: '<path d="M6 2.5c9 3 9 16 0 19" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><path d="M6 12h14M16.5 8.5L20 12l-3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
};
const famIcon = (f: string, cls = 'ar-fam') => svg(`<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${FAM_ICON[f] ?? ''}</svg>`, cls);

/** Crest emblems are drawn (no raster art): a gilded shield with the boss's emblem. */
const CREST_EMBLEM: Record<string, string> = {
  crest_bell: '<path d="M20 11c-4.6 0-7.6 3.4-7.6 8v5.2L10 28h20l-2.4-3.8V19c0-4.6-3-8-7.6-8z"/><path d="M17 29.5a3 3 0 006 0z"/><path d="M20 7.5v3" stroke-width="2.4" fill="none"/>',
  crest_briar: '<path d="M20 31V15" stroke-width="2.4" fill="none"/><path d="M20 15l-8-5 2 8zM20 15l8-5-2 8zM20 22l-9-2 3 7zM20 22l9-2-3 7zM20 9l-2.4 5h4.8z"/>',
  crest_anchor: '<circle cx="20" cy="11" r="3" fill="none" stroke-width="2.4"/><path d="M20 14v17M13.5 19h13M9 24c1.2 5 5.4 8 11 8s9.8-3 11-8" fill="none" stroke-width="2.6"/>',
};
export function crestMark(id: string, size: number, locked = false): HTMLElement {
  const emb = CREST_EMBLEM[id] ?? '<circle cx="20" cy="20" r="6"/>';
  return svg(`<svg viewBox="0 0 40 46" width="${size}" height="${Math.round(size * 1.15)}" aria-hidden="true"><defs><linearGradient id="cg${locked ? 'l' : 'o'}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${locked ? '#4a5566' : '#2c4a6e'}"/><stop offset="1" stop-color="${locked ? '#232a35' : '#0f1c2e'}"/></linearGradient></defs><path d="M20 2l16 5v14c0 10-7 18-16 23C11 39 4 31 4 21V7z" fill="url(#cg${locked ? 'l' : 'o'})" stroke="${locked ? '#7d8899' : '#62d8ff'}" stroke-width="2.2" stroke-linejoin="round"/><path d="M20 6l12 3.8V21c0 8-5.4 14.6-12 18.6C13.4 35.6 8 29 8 21V9.8z" fill="none" stroke="${locked ? '#5d6776' : '#1f7fae'}" stroke-width="1"/><g fill="${locked ? '#8a95a6' : '#ffb68a'}" stroke="${locked ? '#8a95a6' : '#ffb68a'}" stroke-linecap="round" stroke-linejoin="round">${emb}</g></svg>`, 'ar-crestmark' + (locked ? ' locked' : ''));
}

export function weaponSource(id: string): string {
  const w = getWeapon(id)!;
  const discovered = highestUnlockedChapter(store.save);
  if (w.signatureBoss !== undefined) {
    const c = CHAPTERS[w.signatureBoss - 1];
    return `Defeat ${c.boss} (${c.id}-8)`;
  }
  if (w.region > discovered) return `Discover ${CHAPTERS[w.region - 1].region}`;
  const chal = CHALLENGE_LIST.find((c) => c.firstClearReward.some((r) => r.id === id));
  if (chal) return `First clear of the ${chal.title} (Boss Challenge)`;
  const fixed = MISSIONS.find((m) => m.firstClearReward?.some((r) => r.id === id) || m.tutorialChest === id);
  return fixed ? `Clear ${fixed.chapter}-${fixed.index} ${fixed.name} or Victory Chests` : 'Victory Chests or tokens';
}

/** Short requirement for a locked card ("Clear 2-4", "Chests / tokens"). */
function shortSource(id: string): string {
  const w = getWeapon(id)!;
  if (w.signatureBoss !== undefined) return `Defeat Ch. ${w.signatureBoss} boss`;
  if (CHALLENGE_LIST.some((c) => c.firstClearReward.some((r) => r.id === id))) return 'Boss Challenge';
  const fixed = MISSIONS.find((m) => m.firstClearReward?.some((r) => r.id === id) || m.tutorialChest === id);
  return fixed ? `Clear ${fixed.chapter}-${fixed.index}` : 'Chests / tokens';
}

function shortSkinSource(source: string, text: string): string {
  if (source === 'mastery') return 'Ch. 2 mastery';
  if (source === 'challenge') return 'Challenges';
  if (source === 'milestone' && /(\d+) stars in Chapter (\d+)/i.test(text)) return `Ch. ${/Chapter (\d+)/i.exec(text)![1]} all stars`;
  if (source === 'milestone') return text.replace(/^First clear of /, 'Clear ').replace(/\.$/, '').replace(/ Banner Walk$/, '');
  if (source === 'chest') return 'Chests / tokens';
  return 'Locked';
}

/** Rarity shape (not only colour): circle, diamond, hexagon, star. */
const gem = (r: Rarity) => rarityGem(r, 'ar-gem');
/** Ten ranks as nine steps; the step being worked on shows partial fill. */
function rankBar(weaponId: string): HTMLElement {
  const st = masteryStatus(store.save, weaponId);
  const segs: HTMLElement[] = [];
  for (let i = 0; i < 9; i++) {
    const fill = st.rank - 1 > i ? 1 : st.rank - 1 === i ? st.progress : 0;
    segs.push(h('i', { style: `--f:${Math.round(fill * 100) / 100}` }));
  }
  return h('span', { class: 'ar-rbar', 'aria-hidden': 'true' }, ...segs);
}

/**
 * Power compared with the equipped weapon as two bars on one scale (the strongest weapon in the game = full), the gap as a chip,
 * and the family perk beside it. Power = Attack x the family's damage per Attack point (core weaponPower), so it compares across
 * families: a bow's lower Attack is not a downgrade. Raw Attack stays as the secondary line under each bar.
 */
function statCompare(id: string, pow: number, eqId: string, eqPow: number, d: number | null, isEq: boolean, have: boolean): HTMLElement {
  const s = store.save;
  const w = getWeapon(id)!, eq = getWeapon(eqId)!;
  const top = Math.max(1, ...WEAPONS.map((x) => weaponPower(s, x.id)));
  const bar = (label: string, v: number, cls: string, sub?: string) => h('div', { class: `ar-cmp-row ${cls}` },
    h('span', { class: 'ar-cmp-l' }, h('b', null, label), sub ? h('small', null, sub) : null),
    h('span', { class: 'ar-cmp-bar', 'aria-hidden': 'true' }, h('i', { style: `--f:${Math.min(1, v / top).toFixed(3)}` })),
    h('b', { class: 'ar-cmp-v num' }, fmt(v)));
  const verdict = isEq ? h('span', { class: 'ar-cmp-chip eq' }, svg(ICONS.check, 'ico'), 'Equipped')
    : d === null ? h('span', { class: 'ar-cmp-chip even' }, 'Same Power')
      : h('span', { class: `ar-cmp-chip ${d > 0 ? 'up' : 'down'}` }, `${d > 0 ? '▲ +' : '▼ −'}${fmt(Math.abs(d))} Power`);
  return h('div', { class: 'ar-cmp', role: 'group', 'aria-label': `Power ${fmt(pow)}${isEq ? '' : `, equipped ${eq.name} ${fmt(eqPow)}`}` },
    h('div', { class: 'ar-cmp-h' }, h('small', null, 'Power'), verdict),
    bar(have ? 'This weapon' : 'Its Power', pow, 'me', `${familyLabel(w.family)} · Attack ${fmt(weaponAttack(s, w.id))}`),
    isEq ? null : bar('Equipped', eqPow, 'eq', `${eq.name} · Attack ${fmt(weaponAttack(s, eq.id))}`),
    h('div', { class: 'ar-cmp-perk' }, h('small', null, 'Ability'), h('b', null, FAMILY_SHORT[w.family])));
}

register('armory', (params) => {
  const pushed = !!params?.pushed;
  const el = h('div', { class: 'armory-screen' + (pushed ? ' pushed' : '') });
  const head = h('div', { class: 'ar-head page-head' });
  const stageEl = h('div', { class: 'ar-stage' });
  const runesEl = h('div', { class: 'ar-runes' });
  const tabsEl = h('div', { class: 'ar-tabs', role: 'tablist', 'aria-label': 'Armory sections' });
  const filters = h('div', { class: 'ar-filters col-filters scroll-x' });
  const summary = h('div', { class: 'ar-sum' });
  const grid = h('div', { class: 'ar-grid' });
  const scroller = h('div', { class: 'ar-scroll scroll-y' }, filters, summary, grid);
  const dock = h('div', { class: 'ar-dock' });
  const scrim = h('div', { class: 'ar-scrim' });
  const sheet = h('div', { class: 'ar-sheet', role: 'dialog', 'aria-modal': 'true' });
  el.append(head, stageEl, runesEl, tabsEl, scroller, dock, scrim, sheet);

  let tab: Tab = params?.tab === 'skins' || params?.tab === 'crests' ? params.tab : 'weapons';
  let fam: WeaponFamily | 'all' = 'all';
  let sort: Sort = 'rarity';
  let ownedOnly = false;
  let heroFilter: HeroId | 'all' = 'all';
  let sel = String(params?.focus && getWeapon(String(params.focus)) ? params.focus : store.save.loadout.weapon);
  let skinSel = store.save.loadout.skin;
  let crestSel = CRESTS[0].id;
  let sheetOpen = false;
  let scrollToSel = true;
  let shownSave: unknown = null;
  let gridY = 0;
  const cards = new Map<string, HTMLElement>();
  scroller.addEventListener('scroll', () => { if (scroller.clientHeight) gridY = scroller.scrollTop; }, { passive: true });
  // The hero stage folds to a slim name/ATK bar once the grid scrolls (critic P1-29: stage + tabs took ~55% of the screen).
  let folded = false;
  scroller.addEventListener('scroll', () => {
    const y = scroller.scrollTop;
    const want = folded ? y > 4 : y > 40;
    if (want === folded || sheetOpen) return;
    folded = want;
    el.classList.toggle('ar-folded', want);
  }, { passive: true });

  const s0 = () => store.save;
  /**
   * Power difference vs the equipped weapon (whole points). Power (core weaponPower: Attack x the family's damage per Attack point)
   * compares across families and rarity bands never overlap on it, so a legendary bow no longer reads as a ▼ against the starter.
   */
  const atkDelta = (id: string): number | null => {
    const s = s0();
    const w = getWeapon(id), eq = getWeapon(s.loadout.weapon);
    if (!w || !eq || w.id === eq.id) return null;
    const d = Math.round(weaponPower(s, id)) - Math.round(weaponPower(s, eq.id));
    return d !== 0 ? d : null;
  };
  const play = (node: Element | null, frames: Keyframe[], o: KeyframeAnimationOptions) => { if (node && !store.reduced) node.animate(frames, o); };

  // ------------------------------------------------------------------ header
  const renderHead = () => {
    const tokens = h('button', { class: 'token-pill', 'data-fly': 'tokens', type: 'button', 'aria-label': `${s0().tokens} tokens. Open token catalog`, onclick: () => openCatalog(() => renderAll()) },
      h('span', { class: 'coin' }), h('b', { class: 'num' }, compactNum(s0().tokens)));
    head.replaceChildren(
      h('div', { class: 'ph-slot ph-l' }, pushed ? h('button', { class: 'icon-btn sm', type: 'button', 'aria-label': 'Back', onclick: () => app.back() }, svg(ICONS.back, 'ico')) : null),
      h('div', { class: 'ribbon-wrap' }, h('h1', { class: 'ribbon' }, 'Armory')),
      h('div', { class: 'ph-slot ph-r' }, tokens));
  };

  // ------------------------------------------------------------------ what the stage shows
  interface Subject { hero: HeroId; skin: string; weapon: string; rarity: Rarity; title: string; hidden: boolean; kind: Tab; id: string; stat: HTMLElement; meta: HTMLElement; owned: boolean }
  const heroWeapon = (hero: HeroId) => (hero === s0().loadout.hero ? s0().loadout.weapon : (s0().heroLoadouts[hero]?.weapon ?? s0().loadout.weapon));
  const heroSkin = (hero: HeroId) => (hero === s0().loadout.hero ? s0().loadout.skin : (s0().heroLoadouts[hero]?.skin ?? SKINS.find((k) => k.hero === hero && k.source === 'default')?.id ?? ''));
  const isHidden = (id: string) => { const w = getWeapon(id); return !!w && !s0().ownedWeapons.includes(id) && w.region > highestUnlockedChapter(s0()); };

  const subject = (): Subject => {
    const s = s0();
    if (tab === 'skins') {
      const k = getSkin(skinSel) ?? SKINS[0];
      const hero = k.hero as HeroId;
      return { hero, skin: k.id, weapon: heroWeapon(hero), rarity: k.rarity, title: k.name, hidden: false, kind: 'skins', id: k.id, owned: s.ownedSkins.includes(k.id),
        stat: h('span', { class: 'ar-note' }, 'Look only. Never changes stats.'),
        meta: h('span', { class: 'ar-pm' }, rarityTag(k.rarity), h('span', { class: 'ar-fl' }, getHero(hero)?.name ?? '')) };
    }
    if (tab === 'crests') {
      const c = getCrest(crestSel) ?? CRESTS[0];
      return { hero: s.loadout.hero, skin: s.loadout.skin, weapon: s.loadout.weapon, rarity: 'legendary', title: c.name, hidden: false, kind: 'crests', id: c.id, owned: (s.crests ?? []).includes(c.id),
        stat: h('span', { class: 'ar-note' }, 'Decoration only.'),
        meta: h('span', { class: 'ar-pm' }, h('span', { class: 'ar-fl' }, `${c.boss} crest`)) };
    }
    const w = getWeapon(sel) ?? WEAPONS[0];
    const hidden = isHidden(w.id);
    const total = loadoutPower(s).total, now = hidden ? null : loadoutPower(s, { weapon: w.id }).total;
    const d = now === null ? 0 : now - total;
    const stat = h('button', { class: 'ar-power', type: 'button', 'aria-haspopup': 'dialog', 'aria-label': now === null ? 'Power unknown' : `Total Power ${fmt(now)}${d ? `, ${d > 0 ? 'up' : 'down'} ${fmt(Math.abs(d))}` : ''}. Where it comes from`, onclick: () => { if (now !== null) powerSheet(w.id); } },
      h('small', null, 'Power', svg(ICONS.info, 'ico')), h('b', { class: 'num' }, now === null ? '?' : fmt(now)),
      d ? h('em', { class: 'num ' + (d > 0 ? 'up' : 'down') }, `${d > 0 ? '▲' : '▼'} ${fmt(Math.abs(d))}`) : null);
    // An unowned weapon is never put in the hero's hands (critic G3): the hero keeps the equipped weapon and the relic shows a ghost.
    const owned = s.ownedWeapons.includes(w.id);
    return { hero: s.loadout.hero, skin: s.loadout.skin, weapon: owned ? w.id : s.loadout.weapon, rarity: hidden ? 'common' : w.rarity, title: hidden ? '???' : w.name, hidden, kind: 'weapons', id: w.id, stat, owned,
      meta: h('span', { class: 'ar-pm' }, hidden ? h('span', { class: 'ar-fl' }, 'Undiscovered') : rarityTag(w.rarity), hidden || !w.affinity ? null : elementIcon(w.affinity.element, 20, affinityText(w))) };
  };

  // ------------------------------------------------------------------ stage (hero on a lit pedestal)
  const aura = h('div', { class: 'ar-aura', 'aria-hidden': 'true' });
  const rays = h('div', { class: 'ar-rays', 'aria-hidden': 'true' });
  const motes = h('div', { class: 'ar-motes', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), h('i'), h('i'), h('i'));
  const hall = h('div', { class: 'ar-hall', 'aria-hidden': 'true' }, h('img', { src: img('forge_hall'), alt: '', draggable: 'false' }));
  const ped = h('div', { class: 'ar-ped', 'aria-hidden': 'true' }, h('i', { class: 'pg' }), h('i', { class: 'pr' }));
  const fig = h('div', { class: 'ar-fig', 'aria-hidden': 'true' });
  const flash = h('div', { class: 'ar-flash', 'aria-hidden': 'true' });
  const plate = h('div', { class: 'ar-plate' });
  stageEl.append(hall, aura, rays, motes, ped, fig, flash, plate);
  let rigKey = '';
  let swingTimer = 0;

  const drawRig = (sub: Subject, pose: 'idle' | 'attack', force = false) => {
    const H = stageEl.clientHeight, W = stageEl.clientWidth;
    if (!H || !W) return;
    const key = `${sub.hero}|${sub.skin}|${sub.weapon}|${pose}|${W}x${H}`;
    if (key === rigKey && !force) return;
    const first = rigKey === '';
    rigKey = key;
    const colW = Math.min(W * 0.46, 190);
    let hh = Math.max(96, H - 38);
    let rig = buildRig({ hero: sub.hero, skin: sub.skin, weapon: sub.weapon, family: getWeapon(sub.weapon)?.family, pose, height: hh, breathe: pose === 'idle' });
    const rw0 = parseFloat(rig.style.width);
    if (rw0 > colW * 1.15) { hh = Math.floor(hh * (colW * 1.15) / rw0); rig = buildRig({ hero: sub.hero, skin: sub.skin, weapon: sub.weapon, family: getWeapon(sub.weapon)?.family, pose, height: hh, breathe: pose === 'idle' }); }
    const rw = parseFloat(rig.style.width), rh = parseFloat(rig.style.height);
    const foot = H - 24;
    const cx = Math.max(rw / 2 + 4, W * 0.29);
    Object.assign(rig.style, { left: `${cx - rw / 2 + (pose === 'attack' ? rw * 0.06 : 0)}px`, top: `${foot - rh}px` });
    fig.replaceChildren(rig);
    el.style.setProperty('--ar-cx', `${cx}px`);
    if (!first) play(rig, [{ opacity: 0.2, transform: 'translateY(6px) scale(.97)' }, { opacity: 1, transform: 'none' }], { duration: 200, easing: 'ease-out' });
  };

  const drawStage = (o: { swing?: boolean; pulse?: boolean } = {}) => {
    const sub = subject();
    stageEl.className = `ar-stage r-${sub.rarity}${tab === 'crests' ? ' crest-mode' : ''}${sub.owned ? '' : ' unowned'}`;
    const who = getHero(sub.hero)!;
    let relic: HTMLElement | null = null;
    if (tab === 'crests') relic = crestMark(sub.id, 62, !s0().crests.includes(sub.id));
    else if (tab === 'weapons' && !sub.owned) relic = sub.hidden ? h('span', { class: 'ar-q display' }, '?') : null;
    const isEq = tab === 'weapons' && s0().loadout.weapon === sub.id;
    // "Equipped on" only for the weapon really equipped; an owned spare is a try-on; an unowned one says how to get it
    const whoBtn = tab === 'weapons' && !sub.owned
      ? h('button', { class: 'ar-who ar-who-lock', type: 'button', 'aria-label': `Not owned. ${sub.hidden ? 'Undiscovered' : weaponSource(sub.id)}. Details`, onclick: () => openSheet() },
        h('span', { class: 'ar-who-t' }, h('small', null, 'Not owned'), h('b', null, sub.hidden ? 'Undiscovered' : shortSource(sub.id))),
        svg(ICONS.lock, 'ico ar-who-lk'))
      : h('button', { class: 'ar-who', type: 'button', 'aria-label': `Hero: ${who.name}. Change hero`, onclick: () => { sfx('tap'); buzz(8); app.push('heroes', { pushed: true }); } },
        h('span', { class: 'ar-who-t' }, h('small', null, tab === 'weapons' ? (isEq ? 'Equipped on' : 'Trying on') : tab === 'skins' ? 'Skin for' : 'Hero'), h('b', null, who.name)),
        svg(ICONS.back, 'ico chev'));
    plate.replaceChildren(...[
      tab === 'weapons' ? sub.stat : null, relic ? h('span', { class: 'ar-relic' }, relic) : null,
      h('b', { class: 'ar-pname display' }, sub.title), sub.meta, tab === 'weapons' ? null : sub.stat, whoBtn].filter((n): n is HTMLElement => !!n));
    if (swingTimer) { clearTimeout(swingTimer); swingTimer = 0; }
    drawRig(sub, o.swing ? 'attack' : 'idle');
    if (o.swing) swingTimer = window.setTimeout(() => { swingTimer = 0; drawRig(subject(), 'idle'); }, 700);
    if (o.pulse) {
      play(aura, [{ opacity: 0.35, transform: 'scale(.8)' }, { opacity: 1, transform: 'scale(1.08)', offset: 0.5 }, { opacity: 1, transform: 'scale(1)' }], { duration: 420, easing: 'ease-out' });
      play(plate.querySelector('.ar-relic'), [{ transform: 'scale(.82) rotate(-6deg)', opacity: 0.3 }, { transform: 'scale(1.06)', opacity: 1, offset: 0.6 }, { transform: 'none' }], { duration: 360, easing: 'cubic-bezier(.2,.9,.3,1.2)' });
    }
  };

  // ------------------------------------------------------------------ rune rail
  const openForge = (slot?: number) => { sfx('tap'); buzz(8); app.push('forge', slot === undefined ? {} : { slot }); };
  const renderRunes = () => {
    const s = s0();
    if (!forgeOpen(s)) {
      runesEl.className = 'ar-runes shut';
      runesEl.replaceChildren(runeSocketArt(36, true), h('span', null, h('b', null, 'Runes'), h('small', null, 'Beat the Chapter 1 boss to light the Forge')));
      return;
    }
    const cur = socketed(s), wait = forgeWaiting(s);
    runesEl.className = 'ar-runes';
    runesEl.replaceChildren(
      ...Array.from({ length: 3 }, (_, i) => {
        const r = getRune(cur[i]), lock = i >= cur.length;
        return h('button', { class: 'ar-sock' + (lock ? ' lock' : ''), type: 'button', onclick: () => openForge(lock ? undefined : i),
          'aria-label': lock ? `Third rune socket, opens at Warden level ${RUNE_THIRD_SOCKET_LEVEL}` : r ? `Rune: ${r.name}, level ${runeLevel(s, r.id)}. Open the Forge` : `Empty rune socket ${i + 1}. Open the Forge` },
        r ? runeArt(r.id, r.rarity, 46) : runeSocketArt(46, lock));
      }),
      h('button', { class: 'ar-forge' + (wait ? ' wait' : '') + (needsForgeIntro(s) ? ' first' : ''), type: 'button', 'aria-label': `The Forge${wait ? `, ${wait} waiting` : ''}`, onclick: () => openForge() },
        h('img', { src: img('forge_hammer'), alt: '', draggable: 'false' }), h('b', null, 'Forge'), wait ? h('i', { class: 'ar-dot', 'aria-hidden': 'true' }) : null));
  };

  /** Where the Power comes from: weapon, mastery, runes and the set bonus, as plain rows that add up. */
  const powerSheet = (weapon: string) => {
    const p = loadoutPower(s0(), { weapon });
    openModal(h('div', { class: 'panel ar-psheet' }, h('small', null, 'Total Power'), h('b', { class: 'ar-ptotal num' }, fmt(p.total)),
      h('ul', null, ...p.rows.map((r) => h('li', { class: r.key }, h('span', { class: 'ic' }, r.key === 'weapon' ? itemArt(r.id!, 38) : r.key === 'rune' ? runeArt(r.id!, getRune(r.id)!.rarity, 36) : r.key === 'mastery' ? rankCrest(masteryStatus(s0(), weapon).rank, { size: 34 }) : svg(ICONS.star, 'ico')),
        h('span', null, r.label), h('b', { class: 'num' }, `${r.key === 'weapon' ? '' : '+'}${fmt(r.value)}`)))),
      h('p', null, forgeOpen(s0()) ? 'Raise it with stronger weapons, mastery ranks and runes.' : 'Raise it with stronger weapons and mastery ranks.')));
  };

  // ------------------------------------------------------------------ collection track
  const rewardArt = (r: CollectionReward, size: number) => r.kind === 'tokens' ? coinIcon(size - 8) : r.kind === 'epicChest' ? kitIcon({ kind: 'epicChest' }, size) : runeArt('focus', r.high ? 'epic' : 'rare', size);
  const rewardName = (r: CollectionReward) => r.kind === 'tokens' ? `${r.amount} tokens` : r.kind === 'epicChest' ? 'Epic chest' : r.high ? 'Rune, Rare or better' : 'Rune';
  const claimStep = (id: string, from: Element) => claimMany([id], from);
  const claimAll = (from: Element) => claimMany(collectionTracks(s0()).flatMap((t) => t.steps.filter((x) => x.reached && !x.claimed).map((x) => x.id)), from);
  const claimMany = (ids: string[], from: Element) => {
    const before = s0().tokens;
    let save = s0(), tokens = 0, chests = 0;
    const got: RuneGain[] = [];
    for (const id of ids) {
      const c = claimCollection(save, id);
      if (!c) continue;
      save = c.save; tokens += c.claim.tokens ?? 0;
      if (c.claim.chestId) chests++;
      if (c.claim.rune) got.push(c.claim.rune);
    }
    if (save === s0()) return;
    store.set(save); sfx('claim'); buzz([15, 30, 25]);
    if (tokens) { const pill = head.querySelector('.token-pill b') as HTMLElement | null; flyToCounter(from, 'tokens', tokens); if (pill) countUp(pill, before, save.tokens, 700, { format: (v) => compactNum(Math.round(v)) }); }
    if (chests) rewardToast({ kind: 'epicChest' }, { title: 'Collection reward', text: chests > 1 ? `${chests} Epic chests added` : 'Epic chest added' });
    if (got.length) runeToast(got, 'Collection rune');
  };
  const trackRow = (t: CollectionTrack, redraw: () => void) => {
    const ready = t.steps.find((x) => x.reached && !x.claimed), show = ready ?? t.next;
    return h('li', { class: 'ar-track' + (ready ? ' ready' : '') + (!show ? ' done' : '') },
      h('span', { class: 'ar-tk-l' }, h('b', null, t.label), h('small', { class: 'num' }, `${t.have} of ${t.all}`)),
      h('span', { class: 'ar-tk-bar', 'aria-hidden': 'true' }, h('i', { style: { transform: `scaleX(${Math.min(1, t.have / t.all)})` } }), ...t.steps.filter((x) => x.at < t.all).map((x) => h('u', { class: x.reached ? 'on' : '', style: { left: `${(x.at / t.all) * 100}%` } }))),
      show ? h('span', { class: 'ar-tk-r' }, rewardArt(show.reward, 34), h('small', null, ready ? rewardName(show.reward) : `at ${show.at}`)) : h('span', { class: 'ar-tk-r' }, svg(ICONS.check, 'ico'), h('small', null, 'Complete')),
      ready ? button('Claim', 'gold sm', (e) => { claimStep(ready.id, e.currentTarget as Element); redraw(); }) : null);
  };
  const collectionSheet = () => {
    const box = h('div', { class: 'panel ar-colbox' });
    const draw = () => {
      const s = s0();
      box.querySelectorAll(':scope > :not(.modal-x)').forEach((n) => n.remove());
      box.append(h('h2', { class: 'display' }, 'Collection'),
        h('div', { class: 'ar-sum-r' }, ...RARITIES.map((r) => { const all = WEAPONS.filter((w) => w.rarity === r); const have = all.filter((w) => s.ownedWeapons.includes(w.id)).length; return h('span', { class: `r-${r}`, 'aria-label': `${cap(r)} weapons ${have} of ${all.length}` }, gem(r), h('b', { class: 'num' }, `${have}/${all.length}`)); })),
        ...(collectionClaimable(s) > 1 ? [button(`Claim all ${collectionClaimable(s)}`, 'gold', (e) => { claimAll(e.currentTarget as Element); draw(); renderAll(); })] : []),
        h('ul', { class: 'ar-tracks scroll-y' }, ...collectionTracks(s).sort((a, b) => Number(b.claimable > 0) - Number(a.claimable > 0)).map((t) => trackRow(t, () => { draw(); renderAll(); }))));
    };
    openModal(box); draw();
  };

  /** Equip moment: white-gold flash over the hero, a lift of the figure and a ring burst; transform/opacity only. */
  const equipFx = () => {
    play(flash, [{ opacity: 0 }, { opacity: 0.85, offset: 0.25 }, { opacity: 0 }], { duration: 560, easing: 'ease-out' });
    play(fig, [{ transform: 'scale(1)' }, { transform: 'translateY(-4px) scale(1.06)', offset: 0.35 }, { transform: 'scale(1)' }], { duration: 520, easing: 'cubic-bezier(.2,.9,.3,1.2)' });
    stageEl.classList.remove('ar-burst'); void stageEl.offsetWidth; stageEl.classList.add('ar-burst');
    window.setTimeout(() => stageEl.classList.remove('ar-burst'), 900);
  };

  // ------------------------------------------------------------------ tabs
  const newIn = (k: Tab) => s0().newItems.filter((i) => (k === 'weapons' ? s0().ownedWeapons.includes(i) && !!getWeapon(i) : k === 'skins' ? s0().ownedSkins.includes(i) && !!getSkin(i) : false)).length;
  const renderTabs = () => {
    const s = s0();
    const defs: Array<{ id: Tab; label: string; count: string }> = [
      { id: 'weapons', label: 'Weapons', count: `${s.ownedWeapons.filter((i) => !!getWeapon(i)).length}/${WEAPONS.length}` },
      { id: 'skins', label: 'Skins', count: `${s.ownedSkins.filter((i) => !!getSkin(i)).length}/${SKINS.length}` },
      { id: 'crests', label: 'Crests', count: `${(s.crests ?? []).filter((c) => !!getCrest(c)).length}/${CRESTS.length}` },
    ];
    const ready = claimableCount(s);
    tabsEl.replaceChildren(
      ...defs.map((d) => {
        const n = newIn(d.id);
        const b = h('button', { class: 'ar-tab' + (tab === d.id ? ' on' : ''), type: 'button', role: 'tab', 'aria-selected': String(tab === d.id),
          'aria-label': `${d.label}, ${d.count} collected${n ? `, ${n} new` : ''}`,
          onclick: () => setTab(d.id) }, h('b', null, d.label), h('small', { class: 'num' }, d.count), n ? h('i', { class: 'ar-dot', 'aria-hidden': 'true' }) : null);
        return b;
      }),
      h('button', { class: 'ar-tab mst' + (ready ? ' ready' : ''), type: 'button', 'aria-label': `Mastery${ready ? `, ${ready} reward${ready > 1 ? 's' : ''} ready` : ''}. Open Mastery`, onclick: () => openMastery(tab === 'weapons' && s.ownedWeapons.includes(sel) ? sel : undefined) },
        h('b', null, 'Mastery'), h('small', null, ready ? `${ready} ready` : 'Ranks'), ready ? h('i', { class: 'ar-dot', 'aria-hidden': 'true' }) : null));
  };
  const setTab = (t: Tab) => {
    if (t === tab) return;
    tab = t; sfx('tap'); buzz(6);
    gridY = 0; scroller.scrollTop = 0;
    renderAll(true);
  };

  // ------------------------------------------------------------------ filters, sort, summary
  const renderFilters = () => {
    if (tab === 'weapons') {
      const sortLabel = SORTS.find((o) => o.id === sort)!.label;
      filters.replaceChildren(
        h('button', { class: 'ar-sortbtn' + (ownedOnly ? ' on' : ''), type: 'button', 'aria-haspopup': 'dialog', 'aria-label': `Sorted by ${sortLabel}${ownedOnly ? ', owned only' : ''}. Change`, onclick: sortMenu },
          h('b', null, sortLabel), svg(ICONS.back, 'ico chev')),
        ...FAMILIES.map((f) => h('button', { class: 'chip ar-chip' + (f === fam ? ' on' : ''), type: 'button', 'aria-pressed': String(f === fam), 'data-fam': f, 'aria-label': f === 'all' ? 'All weapons' : familyLabel(f),
        onclick: () => {
          if (fam === f) return;
          fam = f; sfx('tick'); buzz(5); gridY = 0; scroller.scrollTop = 0;
          // The selection follows the filter: keep it if it is in the family, else the equipped weapon of that family, else the first owned one, else the first card.
          const inFam = (id: string) => f === 'all' || getWeapon(id)?.family === f;
          if (!inFam(sel)) {
            const list = WEAPONS.filter((w) => inFam(w.id));
            sel = (inFam(s0().loadout.weapon) ? s0().loadout.weapon : list.find((w) => s0().ownedWeapons.includes(w.id))?.id ?? list.find((w) => !isHidden(w.id))?.id ?? list[0]?.id) ?? sel;
          }
          renderFilters(); renderList(); drawStage(); renderDock();
        } }, f !== 'all' ? famIcon(f) : 'All')));
    } else if (tab === 'skins') {
      filters.replaceChildren(...(['all', ...HEROES.map((x) => x.id)] as Array<HeroId | 'all'>).map((x) => {
        const locked = x !== 'all' && !s0().unlockedHeroes.includes(x);
        return h('button', { class: 'chip ar-chip' + (x === heroFilter ? ' on' : '') + (locked ? ' dim' : ''), type: 'button', 'aria-pressed': String(x === heroFilter),
          onclick: () => {
            if (heroFilter === x) return;
            heroFilter = x; sfx('tick'); buzz(5); gridY = 0; scroller.scrollTop = 0;
            const list = SKINS.filter((k) => x === 'all' || k.hero === x);
            if (!list.some((k) => k.id === skinSel)) skinSel = (list.find((k) => k.id === s0().loadout.skin) ?? list.find((k) => s0().ownedSkins.includes(k.id)) ?? list[0]).id;
            renderFilters(); renderList(); drawStage(); renderDock();
          } }, x === 'all' ? 'All' : (getHero(x)?.name ?? x), locked ? svg(ICONS.lock, 'ico lk') : null);
      }));
    } else filters.replaceChildren();
    filters.hidden = tab === 'crests';
  };

  const sortMenu = () => {
    const box = h('div', { class: 'panel ar-sortbox', style: { display: 'grid', gap: '8px' } },
      h('h2', { class: 'display ar-sort-h' }, 'Sort weapons'),
      ...SORTS.map((o) => h('button', { class: 'ar-sort-opt' + (o.id === sort ? ' on' : ''), type: 'button', role: 'radio', 'aria-checked': String(o.id === sort),
        onclick: () => { sort = o.id; closeModal(); sfx('tick'); buzz(5); renderFilters(); renderList(); } },
        h('span', null, o.label), h('small', null, ({ rarity: 'Legendary first', attack: 'Highest Power first', mastery: 'Highest rank first', newest: 'New items, then latest regions' } as Record<Sort, string>)[o.id]), o.id === sort ? svg(ICONS.check, 'ico') : null)),
      h('button', { class: 'ar-sort-opt own' + (ownedOnly ? ' on' : ''), type: 'button', role: 'switch', 'aria-checked': String(ownedOnly), 'data-own': '1',
        onclick: () => { ownedOnly = !ownedOnly; closeModal(); sfx('tick'); buzz(5); gridY = 0; scroller.scrollTop = 0; renderFilters(); renderList(); } }, h('span', null, 'Owned only'), h('small', null, 'Hide weapons you have not found'), ownedOnly ? svg(ICONS.check, 'ico') : null));
    openModal(box);
  };

  const renderSummary = () => {
    const s = s0();
    if (tab === 'crests') { summary.replaceChildren(h('p', { class: 'ar-note' }, 'Boss Challenge crests. Decoration for your profile.')); return; }
    const all = collectionTracks(s), t = all.find((x) => x.id === tab)!, ready = collectionClaimable(s), next = t.next;
    summary.replaceChildren(h('button', { class: 'ar-coll' + (ready ? ' ready' : ''), type: 'button', 'aria-haspopup': 'dialog', 'aria-label': `Collection: ${t.have} of ${t.all} ${tab}. ${ready ? `${ready} rewards to claim` : next ? `Next reward at ${next.at}: ${rewardName(next.reward)}` : 'Complete'}`, onclick: () => collectionSheet() },
      h('span', { class: 'ar-coll-t' }, h('b', null, 'Collection'), h('small', { class: 'num' }, `${t.have} of ${t.all}`)),
      h('span', { class: 'ar-tk-bar', 'aria-hidden': 'true' }, h('i', { style: { transform: `scaleX(${t.have / t.all})` } }), ...t.steps.filter((x) => x.at < t.all).map((x) => h('u', { class: x.reached ? 'on' : '', style: { left: `${(x.at / t.all) * 100}%` } }))),
      ready ? h('span', { class: 'ar-coll-c' }, ready === 1 ? 'Claim' : `Claim ${ready}`) : next ? h('span', { class: 'ar-coll-n' }, rewardArt(next.reward, 30), h('small', { class: 'num' }, `at ${next.at}`)) : svg(ICONS.check, 'ico')));
  };

  // ------------------------------------------------------------------ cards
  const select = (id: string, kind: Tab) => {
    const prev = kind === 'weapons' ? sel : kind === 'skins' ? skinSel : crestSel;
    if (kind === 'weapons') sel = id; else if (kind === 'skins') skinSel = id; else crestSel = id;
    if (s0().newItems.includes(id)) { store.set(markSeen(s0(), id)); renderTabs(); const nw = cards.get(id)?.querySelector('.ar-new'); const rr = itemRarity(id); if (nw && rr && kind === 'weapons') nw.replaceWith(gem(rr)); else nw?.remove(); }
    cards.get(prev)?.classList.remove('sel'); cards.get(prev)?.setAttribute('aria-pressed', 'false');
    cards.get(id)?.classList.add('sel'); cards.get(id)?.setAttribute('aria-pressed', 'true');
    drawStage({ swing: kind !== 'crests', pulse: true }); renderDock();
  };
  const weaponCard = (w: typeof WEAPONS[number]) => {
    const s = s0();
    const have = s.ownedWeapons.includes(w.id);
    const hidden = !have && w.region > highestUnlockedChapter(s);
    const isEq = s.loadout.weapon === w.id;
    const isNew = s.newItems.includes(w.id) && have;
    const gain = atkDelta(w.id);
    const st = masteryStatus(s, w.id);
    const card = h('button', { class: `ar-card r-${w.rarity}` + (w.id === sel ? ' sel' : '') + (have ? '' : ' locked') + (hidden ? ' hid' : '') + (isEq ? ' eq' : ''), type: 'button', 'aria-pressed': String(w.id === sel),
      'aria-label': `${hidden ? 'Undiscovered weapon' : `${w.name}, ${w.rarity} ${familyLabel(w.family)}`}${have && !hidden ? `, power ${fmt(weaponPower(s, w.id))}, attack ${fmt(weaponAttack(s, w.id))}` : ''}${isEq ? ', equipped' : ''}${have ? `, rank ${st.rank}` : ', not owned'}${isNew ? ', new' : ''}` });
    append(card, [
      h('span', { class: 'ar-art' }, hidden ? h('span', { class: 'ar-q display' }, '?') : itemArt(w.id, 92)),
      isNew ? h('span', { class: 'ar-new' }, 'New') : gem(w.rarity),
      hidden || !w.affinity ? null : h('span', { class: 'ar-elc' }, elementIcon(w.affinity.element, 20)),
      h('span', { class: 'ar-cb' },
        h('b', { class: 'ar-name display' }, hidden ? '???' : w.name),
        have
          ? h('span', { class: 'ar-r1' }, h('b', { class: 'num' }, fmt(weaponPower(s, w.id))), isEq ? h('span', { class: 'ar-eqb' }, svg(ICONS.check, 'ico'), 'Equipped') : gain !== null ? h('em', { class: 'num ' + (gain > 0 ? 'up' : 'down') }, `${gain > 0 ? '▲' : '▼'} ${fmt(Math.abs(gain))}`) : null)
          : h('span', { class: 'ar-lockline' }, svg(ICONS.lock, 'ico'), h('span', null, hidden ? 'Undiscovered' : shortSource(w.id))),
        have ? h('span', { class: 'ar-r2' }, h('span', { class: 'ar-rk num' }, `Rank ${st.rank}`), rankBar(w.id), st.claimable.length ? h('i', { class: 'ar-dot claim', 'aria-hidden': 'true' }) : null) : null)]);
    card.addEventListener('click', () => {
      if (sel === w.id && have && !isEq) { equipWeapon(w.id); return; }
      if (sel === w.id && isEq) { openSheet(); return; }
      sfx('tap'); buzz(8); select(w.id, 'weapons');
    });
    cards.set(w.id, card);
    return card;
  };

  const skinCard = (k: typeof SKINS[number]) => {
    const s = s0();
    const own = s.ownedSkins.includes(k.id);
    const inUse = s.loadout.skin === k.id || (s.heroLoadouts[k.hero as HeroId]?.skin === k.id && k.hero !== s.loadout.hero);
    const heroOpen = s.unlockedHeroes.includes(k.hero as HeroId);
    const isNew = s.newItems.includes(k.id) && own;
    const card = h('button', { class: `ar-card sk r-${k.rarity}` + (k.id === skinSel ? ' sel' : '') + (own ? '' : ' locked') + (inUse ? ' eq' : ''), type: 'button', 'aria-pressed': String(k.id === skinSel),
      'aria-label': `${k.name}, ${getHero(k.hero as HeroId)?.name ?? ''} skin, ${k.rarity}${inUse ? ', in use' : ''}${own ? '' : ', not owned'}${isNew ? ', new' : ''}` });
    append(card, [
      h('span', { class: 'ar-art body' }, heroThumb(k.hero, k.id, 96)),
      gem(k.rarity),
      h('span', { class: 'ar-cb' }, h('b', { class: 'ar-name display' }, k.name),
        inUse ? h('span', { class: 'ar-eqb' }, svg(ICONS.check, 'ico'), 'In use')
          : isNew ? h('span', { class: 'ar-new in' }, 'New')
            : own ? h('span', { class: 'ar-who2' }, getHero(k.hero as HeroId)?.name ?? '')
              : h('span', { class: 'ar-lockline' }, svg(ICONS.lock, 'ico'), h('span', null, heroOpen ? shortSkinSource(k.source, k.unlockText) : `Unlock ${getHero(k.hero as HeroId)?.name ?? 'hero'}`)))]);
    card.addEventListener('click', () => {
      if (skinSel === k.id && own && !inUse && heroOpen) { equipSkin(k.id); return; }
      if (skinSel === k.id && inUse) { openSheet(); return; }
      sfx('tap'); buzz(8); select(k.id, 'skins');
    });
    cards.set(k.id, card);
    return card;
  };

  const crestCard = (c: typeof CRESTS[number]) => {
    const s = s0();
    const have = (s.crests ?? []).includes(c.id);
    const shown = s.profileCrest === c.id;
    const card = h('button', { class: 'ar-card cr r-legendary' + (c.id === crestSel ? ' sel' : '') + (have ? '' : ' locked') + (shown ? ' eq' : ''), type: 'button', 'aria-pressed': String(c.id === crestSel),
      'aria-label': `${c.name} crest, ${c.boss}${have ? ', earned' : ', not earned'}${shown ? ', shown on profile' : ''}` });
    append(card, [h('span', { class: 'ar-art cr' }, crestMark(c.id, 52, !have)),
      h('span', { class: 'ar-cb' }, h('b', { class: 'ar-name display' }, c.name), h('span', { class: 'ar-who2' }, c.boss),
        shown ? h('span', { class: 'ar-eqb' }, svg(ICONS.check, 'ico'), 'On profile') : have ? null : h('span', { class: 'ar-lockline' }, svg(ICONS.lock, 'ico'), h('span', null, 'Boss Challenge')))]);
    card.addEventListener('click', () => {
      if (crestSel === c.id && have && !shown) { showCrest(c.id); return; }
      sfx('tap'); buzz(8); select(c.id, 'crests');
    });
    cards.set(c.id, card);
    return card;
  };

  const renderList = () => {
    const s = s0();
    cards.clear();
    let nodes: HTMLElement[] = [];
    let empty: HTMLElement | null = null;
    if (tab === 'weapons') {
      const owns = (id: string) => s.ownedWeapons.includes(id);
      const newOf = (id: string) => s.newItems.includes(id);
      const list = WEAPONS.filter((w) => (fam === 'all' || w.family === fam) && (!ownedOnly || owns(w.id)))
        .map((w, i) => ({ w, i })).sort((a, b) => {
          const o = Number(owns(b.w.id)) - Number(owns(a.w.id));
          if (o) return o;
          const hid = Number(a.w.region > highestUnlockedChapter(s)) - Number(b.w.region > highestUnlockedChapter(s));
          if (hid && !owns(a.w.id)) return hid;
          const by = sort === 'attack' ? weaponPower(s, b.w.id) - weaponPower(s, a.w.id)
            : sort === 'mastery' ? masteryStatus(s, b.w.id).xp - masteryStatus(s, a.w.id).xp
              : sort === 'newest' ? (Number(newOf(b.w.id)) - Number(newOf(a.w.id))) || (b.w.region - a.w.region)
                : RANK[b.w.rarity] - RANK[a.w.rarity];
          return by || (sort === 'rarity' ? a.w.region - b.w.region : RANK[b.w.rarity] - RANK[a.w.rarity]) || a.i - b.i;
        }).map((x) => x.w);
      // Weapons of regions the player has not reached collapse into one teaser instead of a wall of "???" cards.
      const discovered = highestUnlockedChapter(s);
      const unseen = list.filter((w) => !owns(w.id) && w.region > discovered);
      nodes = list.filter((w) => !unseen.includes(w)).map(weaponCard);
      if (unseen.length) {
        const where = CHAPTERS[Math.min(discovered, CHAPTERS.length - 1)].region;
        nodes.push(h('div', { class: 'ar-teaser' }, svg(ICONS.lock, 'ico'),
          h('div', null, h('b', null, `${unseen.length} more ${fam === 'all' ? 'weapons' : familyLabel(fam).toLowerCase() + (unseen.length === 1 ? '' : 's')} to discover`), h('small', null, `Discover ${where} to start revealing them.`))));
      }
      if (!nodes.length) {
        const nextId = WEAPONS.find((w) => !owns(w.id) && (fam === 'all' || w.family === fam));
        empty = h('div', { class: 'ar-empty' }, h('b', { class: 'display' }, ownedOnly ? `No ${fam === 'all' ? '' : familyLabel(fam).toLowerCase() + ' '}weapons yet` : 'Nothing here'),
          h('p', null, nextId ? `Next to find: ${weaponSource(nextId.id)}.` : 'Try another family.'),
          button('Show all weapons', 'plum sm', () => { ownedOnly = false; renderFilters(); renderList(); }));
      }
    } else if (tab === 'skins') {
      const list = SKINS.filter((k) => heroFilter === 'all' || k.hero === heroFilter).map((k, i) => ({ k, i })).sort((a, b) => {
        const o = Number(s.ownedSkins.includes(b.k.id)) - Number(s.ownedSkins.includes(a.k.id));
        return o || RANK[b.k.rarity] - RANK[a.k.rarity] || a.i - b.i;
      }).map((x) => x.k);
      nodes = list.map(skinCard);
    } else nodes = CRESTS.map(crestCard);
    grid.className = 'ar-grid' + (tab === 'crests' ? ' one' : '') + (tab === 'skins' ? ' skins' : '');
    grid.replaceChildren(...(empty ? [empty] : nodes));
    renderSummary();
    const keep = gridY;
    scroller.scrollTop = keep;
    // A parked (display:none) screen ignores the assignment: apply it again once laid out.
    if (!scroller.clientHeight) requestAnimationFrame(() => { if (gridY === keep) scroller.scrollTop = keep; });
    if (scrollToSel) {
      scrollToSel = false;
      requestAnimationFrame(() => {
        const c = cards.get(tab === 'weapons' ? sel : tab === 'skins' ? skinSel : crestSel);
        if (!c || !scroller.clientHeight) return;
        const top = c.offsetTop - grid.offsetTop - 8;
        scroller.scrollTop = Math.max(0, Math.min(top, scroller.scrollHeight));
      });
    }
  };

  // ------------------------------------------------------------------ actions
  interface Act { label: string; cls: string; icon?: keyof typeof ICONS; run: () => void; sub: string; aria?: string }
  const stay = (ms: number) => { if (pushed) window.setTimeout(() => { if (app.topName === 'armory' || app.topName === 'collection') app.back(); }, ms); };

  const equipWeapon = (id: string) => {
    const r = equip(store.save, { weapon: id });
    if (!r.ok) return;
    store.set(r.save); sfx('equip'); buzz(20);
    equipFx(); toast(`${itemName(id)} equipped`);
    renderAll(); stay(560);
  };
  const equipSkin = (id: string) => {
    const k = getSkin(id)!;
    let next = store.save;
    if (k.hero !== next.loadout.hero) { const r = equip(next, { hero: k.hero as HeroId }); if (!r.ok) return; next = r.save; }
    const r = equip(next, { skin: id });
    if (!r.ok) return;
    store.set(r.save); sfx('skin'); buzz(20);
    equipFx(); toast(`${k.name} equipped`);
    renderAll();
  };
  const showCrest = (id: string) => {
    const already = s0().profileCrest === id;
    store.set(setProfileCrest(store.save, already ? null : id)); sfx('crest'); buzz(10);
    toast(already ? 'Crest hidden from profile' : `${getCrest(id)?.name} shown on profile`);
    renderAll();
  };

  const actionFor = (): Act => {
    const s = s0();
    if (tab === 'weapons') {
      const w = getWeapon(sel)!;
      const have = s.ownedWeapons.includes(w.id);
      const hidden = isHidden(w.id);
      const isEq = s.loadout.weapon === w.id;
      const d = Math.round(weaponPower(s, w.id)) - Math.round(weaponPower(s, s.loadout.weapon));
      const who = getHero(s.loadout.hero)?.name ?? '';
      if (have) return isEq
        ? { label: 'Equipped', cls: 'sm state', icon: 'check', run: () => undefined, sub: `On ${who}`, aria: `${w.name} is equipped` }
        : { label: 'Equip', cls: 'sm glow', run: () => equipWeapon(w.id), sub: d === 0 ? `Same Power · ${FAMILY_SHORT[w.family]}` : `${d > 0 ? '+' : '−'}${fmt(Math.abs(d))} Power vs equipped` };
      if (hidden) return { label: 'Locked', cls: 'sm state', icon: 'lock', run: () => openSheet(), sub: 'Undiscovered. Keep exploring.' };
      const entry = catalog(s).find((e) => e.id === w.id);
      if (entry && entry.purchasable) return { label: `Buy ${entry.price}`, cls: 'gold sm', run: () => confirmBuy(w.id, entry.price, () => renderAll()), sub: shortSource(w.id) };
      if (canPursue(s, w.id) || pursuitInfo(s).itemId === w.id) {
        const goal = pursuitInfo(s).itemId === w.id && s.pursuit === w.id;
        return { label: goal ? 'Goal set' : 'Set goal', cls: 'plum sm' + (goal ? ' state' : ''), icon: goal ? 'check' : 'star', run: () => { if (goal) { openSheet(); return; } store.set(setPursuit(store.save, w.id)); sfx('equip'); toast(`Goal: ${w.name}`); renderAll(); }, sub: weaponSource(w.id) };
      }
      return { label: 'How to get', cls: 'plum sm', run: () => openSheet(), sub: weaponSource(w.id) };
    }
    if (tab === 'skins') {
      const k = getSkin(skinSel)!;
      const own = s.ownedSkins.includes(k.id);
      const inUse = s.loadout.skin === k.id;
      const heroName = getHero(k.hero as HeroId)?.name ?? '';
      const heroOpen = s.unlockedHeroes.includes(k.hero as HeroId);
      if (own) {
        if (inUse) return { label: 'In use', cls: 'sm state', icon: 'check', run: () => undefined, sub: `On ${heroName}` };
        if (!heroOpen) return { label: 'Locked', cls: 'sm state', icon: 'lock', run: () => openSheet(), sub: `Unlock ${heroName} first` };
        return { label: 'Use skin', cls: 'sm glow', run: () => equipSkin(k.id), sub: k.hero !== s.loadout.hero ? `Also switches hero to ${heroName}` : 'Look only, no stat change' };
      }
      const entry = catalog(s).find((e) => e.id === k.id);
      if (entry && entry.purchasable) return { label: `Buy ${entry.price}`, cls: 'gold sm', run: () => confirmBuy(k.id, entry.price, () => renderAll()), sub: shortSkinSource(k.source, k.unlockText) };
      return { label: 'How to get', cls: 'plum sm', run: () => openSheet(), sub: heroOpen ? shortSkinSource(k.source, k.unlockText) : `Unlock ${heroName} first` };
    }
    const c = getCrest(crestSel)!;
    const have = (s.crests ?? []).includes(c.id);
    if (!have) return { label: 'How to earn', cls: 'plum sm', run: () => openSheet(), sub: `${c.boss} Boss Challenge` };
    const shown = s.profileCrest === c.id;
    return { label: shown ? 'Hide crest' : 'Show crest', cls: shown ? 'sm plum' : 'sm glow', run: () => showCrest(c.id), sub: shown ? 'Shown on your profile' : 'Decoration only' };
  };

  const renderDock = () => {
    const a = actionFor();
    const main = button(a.label, a.cls, a.run, a.icon);
    main.classList.add('ar-main');
    if (a.aria) main.setAttribute('aria-label', a.aria);
    if (a.cls.includes('state') && a.label !== 'Locked') main.setAttribute('aria-disabled', 'true');
    const sub = subject();
    // already equipped / in use: no bar repeating the stage (critic P1-29); details open by tapping the selected card again
    const idle = a.cls.includes('state') && (a.label === 'Equipped' || a.label === 'In use');
    dock.hidden = idle;
    el.classList.toggle('ar-dock-mini', idle);
    if (idle) { dock.replaceChildren(); return; }
    dock.replaceChildren(
      h('button', { class: 'ar-info', type: 'button', 'aria-label': `Details: ${sub.hidden ? 'undiscovered weapon' : sub.title}`, 'aria-haspopup': 'dialog', onclick: () => openSheet() }, svg(ICONS.info, 'ico')),
      h('span', { class: 'ar-dock-t' }, h('b', null, sub.title), h('small', null, a.sub)),
      main);
  };

  // ------------------------------------------------------------------ detail sheet
  const row = (k: string, v: Node | string, cls = '') => h('div', { class: 'ar-kv ' + cls }, h('span', null, k), h('b', null, v));
  const sheetWeapon = (): HTMLElement[] => {
    const s = s0();
    const w = getWeapon(sel)!;
    const have = s.ownedWeapons.includes(w.id);
    const hidden = isHidden(w.id);
    const eq = getWeapon(s.loadout.weapon)!;
    const isEq = eq.id === w.id;
    const atk = weaponPower(s, w.id), eqAtk = weaponPower(s, eq.id), d = atkDelta(w.id);
    const st = masteryStatus(s, w.id);
    const guide = guideCards().find((g) => g.id === 'attack');
    const out: HTMLElement[] = [];
    out.push(h('div', { class: `ar-s-hero r-${w.rarity}` },
      h('span', { class: 'ar-s-art' }, hidden ? h('span', { class: 'ar-q display' }, '?') : itemArt(w.id, 92)),
      h('div', { class: 'ar-s-id' }, h('h2', { class: 'display' }, hidden ? '???' : w.name),
        h('div', { class: 'ar-s-tags' }, hidden ? null : rarityTag(w.rarity), hidden ? null : h('span', { class: 'ar-fl' }, famIcon(w.family, 'ar-fam sm'), familyLabel(w.family)),
          isEq ? h('span', { class: 'ar-badge eq' }, 'Equipped') : null, s.newItems.includes(w.id) ? h('span', { class: 'ar-badge new' }, 'NEW') : null))));
    if (!have) {
      const entry = catalog(s).find((e) => e.id === w.id);
      out.push(h('div', { class: 'ar-s-where' }, svg(ICONS.lock, 'ico'),
        h('div', null, h('b', null, 'Where to get it'), hidden ? null : h('p', null, weaponSource(w.id)),
          entry && !hidden && entry.reason !== 'not_in_pool' ? h('p', { class: 'sm' }, `Or ${entry.price} tokens (you have ${s.tokens}).`) : null,
          hidden ? h('p', null, 'Its region is not discovered yet. Clear missions to explore further and it will reveal itself.') : null)));
    }
    if (!hidden) {
      out.push(statCompare(w.id, atk, eq.id, eqAtk, d, isEq, have));
      if (w.affinity) out.push(h('div', { class: 'ar-s-perk el' }, elementIcon(w.affinity.element, 24), h('div', null, h('b', null, `${ELEMENTS[w.affinity.element].name} weapon`), h('p', null, affinityText(w)))));
      out.push(h('div', { class: 'ar-s-perk' }, svg(ICONS.bolt, 'ico'), h('div', null, h('b', null, 'What it does'), h('p', null, w.description), h('p', { class: 'sm' }, `${familyLabel(w.family)} ability: ${FAMILY_PERK[w.family]}`),
        guide ? h('p', { class: 'sm' }, guide.text) : null)));
    }
    // mastery ladder: where it is now and the next three rewards
    const ranks: number[] = [];
    for (let r = st.rank + 1; r <= 10 && ranks.length < 3; r++) ranks.push(r);
    const nextRanks = ranks.length ? ranks : [10];
    out.push(h('div', { class: 'ar-s-mast' },
      h('div', { class: 'ar-s-mh' }, rankCrest(st.rank, { size: 44, progress: st.progress }),
        h('div', null, h('b', null, have ? (st.title ?? st.name) : 'Mastery'), h('small', null, !have ? 'Win fights with it to rank up and earn rewards.' : st.maxed ? `${st.xp} XP · Max rank` : `${st.xp - st.floor} / ${(st.next ?? st.floor) - st.floor} XP to ${rankName(st.rank + 1)}`)),
        st.claimable.length ? h('i', { class: 'ar-dot claim', 'aria-label': 'Reward ready' }) : null),
      have ? h('div', { class: 'ar-s-bar' }, h('i', { style: { transform: `scaleX(${st.maxed ? 1 : st.progress})` } })) : null,
      h('ul', { class: 'ar-ladder' }, ...nextRanks.map((r) => {
        const rw = rewardForRank(r);
        const done = st.rank >= r;
        return h('li', { class: done ? 'done' : r === st.rank + 1 ? 'next' : '' }, h('span', { class: 'rk num' }, `R${r}`), h('span', { class: 'rn' }, rankName(r)),
          h('span', { class: 'rw' }, rw ? rewardText(rw) : '—'), h('span', { class: 'xp num' }, `${MASTERY_RANK_XP[r - 1]} XP`));
      })),
      button(st.claimable.length ? 'Claim rewards' : 'Open Mastery', 'plum sm wide' + (st.claimable.length ? ' glow' : ''), () => { closeSheet(false); openMastery(w.id); })));
    return out;
  };

  const sheetSkin = (): HTMLElement[] => {
    const s = s0();
    const k = getSkin(skinSel)!;
    const own = s.ownedSkins.includes(k.id);
    const heroName = getHero(k.hero as HeroId)?.name ?? '';
    const [frac, cap2] = own ? [] : skinProgress(k.id, k.source);
    const entry = own ? undefined : catalog(s).find((e) => e.id === k.id);
    const out: HTMLElement[] = [h('div', { class: `ar-s-hero r-${k.rarity}` },
      h('span', { class: 'ar-s-art body' }, heroThumb(k.hero, k.id, 106)),
      h('div', { class: 'ar-s-id' }, h('h2', { class: 'display' }, k.name),
        h('div', { class: 'ar-s-tags' }, rarityTag(k.rarity), h('span', { class: 'ar-fl' }, `${heroName} skin`), s.loadout.skin === k.id ? h('span', { class: 'ar-badge eq' }, 'In use') : null, s.newItems.includes(k.id) ? h('span', { class: 'ar-badge new' }, 'NEW') : null)))];
    out.push(h('div', { class: 'ar-s-perk' }, svg(ICONS.check, 'ico'), h('div', null, h('b', null, 'Cosmetic only'), h('p', null, 'Changes how the hero looks. It never changes attack, guard or abilities.'))));
    if (!own) {
      out.push(h('div', { class: 'ar-s-where' }, svg(ICONS.lock, 'ico'), h('div', null, h('b', null, 'How to unlock'), h('p', null, s.unlockedHeroes.includes(k.hero as HeroId) ? k.unlockText : `Unlock ${heroName} first. ${k.unlockText}`),
        frac !== undefined ? h('div', { class: 'ar-s-bar thin' }, h('i', { style: { transform: `scaleX(${Math.min(1, frac)})` } })) : null,
        cap2 ? h('p', { class: 'sm num' }, cap2) : null,
        entry && entry.purchasable ? h('p', { class: 'sm' }, `Or ${entry.price} tokens (you have ${s.tokens}).`) : null)));
    } else if (k.hero !== s.loadout.hero) out.push(row('Equipping', `switches your hero to ${heroName}`, 'dim'));
    return out;
  };

  const sheetCrest = (): HTMLElement[] => {
    const s = s0();
    const c = getCrest(crestSel)!;
    const have = (s.crests ?? []).includes(c.id);
    const rec = challengeRecord(s, c.challengeId);
    const out: HTMLElement[] = [h('div', { class: 'ar-s-hero r-legendary' },
      h('span', { class: 'ar-s-art cr' }, crestMark(c.id, 84, !have)),
      h('div', { class: 'ar-s-id' }, h('h2', { class: 'display' }, c.name), h('div', { class: 'ar-s-tags' }, h('span', { class: 'ar-fl' }, `${c.boss} crest`), have ? h('span', { class: 'ar-badge eq' }, 'Earned') : null)))];
    out.push(h('div', { class: 'ar-s-where' }, svg(have ? ICONS.check : ICONS.lock, 'ico'), h('div', null, h('b', null, have ? 'How you earned it' : 'How to earn it'), h('p', null, c.unlockText),
      !have ? h('p', { class: 'sm' }, rec.cleared ? 'You cleared the challenge. Now meet its mastery goal.' : 'Clear the Boss Challenge first, then meet its mastery goal.') : null)));
    out.push(h('div', { class: 'ar-s-perk' }, svg(ICONS.star, 'ico'), h('div', null, h('b', null, 'Decoration only'), h('p', null, 'A crest shows on your profile. It never changes stats.'))));
    if (!have) out.push(button('See Boss Challenges', 'plum sm wide', () => { closeSheet(false); app.reset('campaign'); }));
    return out;
  };

  const renderSheet = () => {
    const body = tab === 'weapons' ? sheetWeapon() : tab === 'skins' ? sheetSkin() : sheetCrest();
    const a = actionFor();
    const main = button(a.label, a.cls + ' ar-main', () => { const was = a.label; a.run(); if (/^(Locked|How to|Buy)/.test(was)) return; if (/^(Equip|Use skin)/.test(was)) closeSheet(false); }, a.icon);
    if (a.cls.includes('state')) main.setAttribute('aria-disabled', 'true');
    const tryBtn = tab === 'weapons' && !isHidden(sel) ? button('Try', 'plum sm', () => { closeSheet(false); app.push('combat', { practice: sel }); }, 'swords') : null;
    tryBtn?.setAttribute('aria-label', `Try ${itemName(sel)} in practice`);
    const close = h('button', { class: 'ar-sheet-x', type: 'button', 'aria-label': 'Close details', onclick: () => closeSheet() }, svg(ICONS.close, 'ico'));
    sheet.setAttribute('aria-label', `${subject().title} details`);
    sheet.replaceChildren(h('span', { class: 'ar-grab', 'aria-hidden': 'true' }), close,
      h('div', { class: 'ar-sheet-body scroll-y' }, ...body),
      h('div', { class: 'ar-sheet-foot' + (tryBtn ? ' two' : '') }, tryBtn, main));
  };
  const setInert = (on: boolean) => { for (const n of [head, stageEl, runesEl, tabsEl, scroller, dock]) { if (on) n.setAttribute('inert', ''); else n.removeAttribute('inert'); } };
  const openSheet = () => {
    if (sheetOpen) return;
    sheetOpen = true; sfx('menuOpen'); buzz(6);
    if (s0().newItems.includes(tab === 'weapons' ? sel : tab === 'skins' ? skinSel : '')) store.set(markSeen(s0(), tab === 'weapons' ? sel : skinSel));
    renderSheet();
    el.classList.add('sheet-open'); setInert(true);
    (sheet.querySelector('.ar-sheet-x') as HTMLElement | null)?.focus({ preventScroll: true });
  };
  const closeSheet = (restoreFocus = true) => {
    if (!sheetOpen) return;
    sheetOpen = false; el.classList.remove('sheet-open'); setInert(false);
    if (restoreFocus) (dock.querySelector('.ar-info') as HTMLElement | null)?.focus({ preventScroll: true });
  };
  scrim.addEventListener('click', () => closeSheet());
  // Swipe the sheet down to close (only from its handle strip).
  {
    let y0 = 0, id = -1;
    sheet.addEventListener('pointerdown', (e) => { if ((e.target as HTMLElement).closest('.ar-grab, .ar-sheet-head')) { y0 = e.clientY; id = e.pointerId; } });
    sheet.addEventListener('pointermove', (e) => { if (e.pointerId === id && e.clientY - y0 > 36) { id = -1; closeSheet(); } });
    sheet.addEventListener('pointerup', () => { id = -1; });
    sheet.addEventListener('pointercancel', () => { id = -1; });
  }

  // ------------------------------------------------------------------ whole screen
  const renderAll = (swing = false) => {
    shownSave = store.save;
    renderHead(); renderRunes(); renderTabs(); renderFilters(); renderList(); drawStage({ swing: swing && tab !== 'crests', pulse: swing }); renderDock();
    if (sheetOpen) renderSheet();
  };

  if ('ResizeObserver' in window) {
    let lastH = 0;
    new ResizeObserver(() => { const H = stageEl.clientHeight; if (H && H !== lastH && el.isConnected) { lastH = H; rigKey = ''; drawStage(); } }).observe(stageEl);
  }

  return {
    el,
    tab: 'armory',
    onBack: () => { if (sheetOpen) { closeSheet(); return true; } return false; },
    onParams: (p) => {
      // A family filter passed by an old `collection` link is kept; a focus request shows that item.
      if (p.tab === 'weapons' || p.tab === 'skins' || p.tab === 'crests') tab = p.tab;
      if (p.family && FAMILIES.includes(p.family as WeaponFamily)) { fam = p.family as WeaponFamily; tab = 'weapons'; }
      if (p.focus && getWeapon(String(p.focus))) { sel = String(p.focus); fam = 'all'; ownedOnly = false; tab = 'weapons'; scrollToSel = true; }
      else if (p.focus && getSkin(String(p.focus))) { skinSel = String(p.focus); heroFilter = 'all'; tab = 'skins'; scrollToSel = true; }
      closeSheet(false);
      renderAll();
    },
    onShow: () => {
      playMusic('home');
      payRunes(false);
      // A warm return with an unchanged save keeps the existing cards.
      if (shownSave === store.save && !scrollToSel) { requestAnimationFrame(() => drawStage()); return; }
      shownSave = store.save;
      closeSheet(false);
      // Keep the selection valid when the equipped weapon or skin changed elsewhere.
      if (tab === 'weapons' && !getWeapon(sel)) sel = store.save.loadout.weapon;
      rigKey = '';
      renderAll();
      requestAnimationFrame(() => { rigKey = ''; drawStage(); });
    },
  };
});

export function confirmBuy(id: string, price: number, done: () => void): void {
  const have = store.save.tokens;
  const short = have < price;
  const buyBtn = button(h('span', { class: 'ik-price' }, h('span', null, 'Buy'), coinIcon(22), h('b', { class: 'num' }, fmtNum(price))), 'gold sm', () => {
    const r = buy(store.save, id);
    closeModal();
    if (r.ok) { store.set(r.save); sfx('coin'); buzz(25); toast(`${itemName(id)} added to your collection`); done(); }
    else toast('Not enough tokens');
  });
  buyBtn.setAttribute('aria-label', `Buy for ${price} tokens`);
  const box = h('div', { class: 'panel ik-buy', style: { display: 'grid', gap: '12px', justifyItems: 'center', textAlign: 'center' } },
    ribbon('Token catalog', true),
    itemTile(id, { size: 'lg', cls: 'ik-buy-tile' }),
    h('div', { class: 'ik-ledger' + (short ? ' short' : '') },
      h('span', null, h('small', null, 'Price'), h('b', { class: 'num' }, coinIcon(18), fmtNum(price))),
      h('span', null, h('small', null, 'You have'), h('b', { class: 'num' }, coinIcon(18), fmtNum(have))),
      h('span', null, h('small', null, short ? 'Still need' : 'After'), h('b', { class: 'num' }, coinIcon(18), fmtNum(Math.abs(have - price))))),
    h('div', { style: { display: 'flex', gap: '10px' } },
      button('Cancel', 'plum sm', () => closeModal()),
      buyBtn));
  openModal(box);
}

export function openCatalog(done: () => void): void {
  const s = store.save;
  const entries = catalog(s).filter((e) => e.reason !== 'region_locked' && e.reason !== 'owned');
  const list = h('div', { class: 'cat-list' }, ...(entries.length ? entries.map((e) => {
    const row = h('div', { class: 'cat-row' },
      h('div', { class: 'cat-art ik-host' }, kitIcon({ kind: 'item', id: e.id }, 56)),
      h('div', { class: 'cat-text' }, h('b', null, itemName(e.id)), h('span', null, e.kind === 'skin' ? `${getSkin(e.id)?.hero ?? ''} skin` : familyLabel(getWeapon(e.id)!.family)),
        e.reason === 'not_in_pool' ? h('small', null, 'Unlocks after its boss') : e.reason === 'hero_locked' ? h('small', null, 'Unlock the hero first') : null),
      button(h('span', { class: 'ik-price' }, coinIcon(18), h('b', { class: 'num' }, fmtNum(e.price))), 'gold sm' + (e.purchasable ? '' : ' disabled'), () => { closeModal(); confirmBuy(e.id, e.price, done); }));
    return row;
  }) : [h('p', null, 'Everything in your discovered regions is owned. Discover new regions to expand the catalog.')]));
  const box = h('div', { class: 'panel cat', style: { display: 'grid', gap: '10px' } },
    ribbon('Token catalog', true),
    h('div', { class: 'cat-balance', 'data-fly': 'tokens' }, coinIcon(22), h('b', { class: 'num' }, `${fmtNum(s.tokens)} tokens`)),
    h('p', { class: 'cat-note' }, TOKEN_RATE_TEXT),
    list,
    button('Close', 'plum sm', () => closeModal()));
  openModal(box);
}
