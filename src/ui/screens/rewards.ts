/**
 * Reward flow: Victory (stars, first-clear unlocks, chest offer), chest Reveal (§7 reel timing, or the
 * §16 direct reveal for the tutorial chest), the item result (Try Weapon / Equip & Play / Keep), and
 * Defeat (reason, Retry with the original seed, Change Loadout).
 * The chest outcome is committed to the save before any animation; Skip and resume show the same item.
 */
import '../css/progress.css';
import { h, svg, anim, wait } from '../dom';
import { register, app, openModal, closeModal } from '../../app/app';
import { store } from '../../app/store';
import { img } from '../../game/assets';
import { sfx, buzz, playMusic } from '../../game/audio';
import { ICONS } from '../icons';
import { button, iconBtn, itemArt, rarityTag, familyLabel, ribbon, stage, starRow } from '../components';
import { buildRig } from '../rig';
import { battleBgKey } from './preview';
import { getMission, chapterOf, CHAPTERS } from '../../core/content/campaign';
import { getWeapon, getSkin, getHero, getCrest, itemName, itemRarity, itemKind, WEAPONS } from '../../core/content/items';
import { computeOdds, openChest, acknowledgeReveal, makeChest, revealStrip, MASTERY_THRESHOLDS, type ChestOdds } from '../../core/chest';
import { equip, equipAndPlay, failMission, masteryInfo, pursuitInfo, weaponAttack, type CompletionSummary } from '../../core/progression';
import { contractsForChapter } from '../../core/contracts';
import { pursuitTiers } from '../core_adapters';
import { orderLoot, contractRows } from '../battle_fx';
import { highestUnlockedChapter } from '../../core/content/campaign';
import { FAMILY_SHORT } from '../components';
import { attackCauseLine, guardTip } from '../defeat_copy';
import type { ChestOutcome, Rarity } from '../../core/types';

const RARITY_LABEL: Record<Rarity, string> = { common: 'Common', rare: 'Rare', epic: 'Epic', legendary: 'Legendary' };

function rays(cls = ''): HTMLElement { return h('div', { class: 'rw-rays ' + cls }); }

/** Percent for odds copy: whole numbers from 10%, one decimal below (6.7%, 3%). */
export const oddsPct = (v: number) => (v * 100 >= 10 ? (v * 100).toFixed(0) : (v * 100).toFixed(1)).replace(/\.0$/, '') + '%';

export function oddsModal(odds: ChestOdds): void {
  const pct = oddsPct;
  const rows = odds.items.slice().sort((a, b) => b.chance - a.chance || a.id.localeCompare(b.id)).map((it) =>
    h('div', { class: `odds-row r-${it.rarity}` }, itemArt(it.id, 34), h('span', { class: 'n' }, itemName(it.id), it.kind === 'skin' ? h('small', null, ' skin') : null), h('b', { class: 'num' }, pct(it.chance))));
  const tiers = (['common', 'rare', 'epic', 'legendary'] as Rarity[]).map((r) => h('div', { class: `odds-tier r-${r}` }, h('span', null, RARITY_LABEL[r]), h('b', { class: 'num' }, pct(odds.rarity[r]))));
  const pity = odds.tutorial
    ? 'Tutorial chest: a guaranteed new weapon. It does not change the Epic+ counter.'
    : odds.guaranteedDraw
      ? 'This chest is a guaranteed Epic or Legendary.'
      : `Epic or better guaranteed within ${odds.pityLimit} chests • ${odds.pity}/${odds.pityLimit - 1} without one.`;
  openModal(h('div', { class: 'panel odds-panel' },
    ribbon('Chest odds', true),
    h('div', { class: 'odds-tiers' }, ...tiers),
    h('p', { class: 'odds-note' }, pity),
    h('div', { class: 'odds-list scroll-y' }, ...rows),
    h('p', { class: 'odds-note dim' }, 'Items within a tier are equally likely. Owned skins are excluded; duplicate weapons convert into mastery.'),
    button('Close', 'plum wide', () => closeModal())));
}

/** Leave the reward flow: back to the map with the next mission selected. */
function toCampaign(): void { app.reset('campaign'); }
/** Where the reveal flow returns to: Home when chests were opened from Home's chest pill. */
let revealFrom: 'home' | 'campaign' = 'campaign';
function leaveReveal(): void { if (revealFrom === 'home') app.reset('home'); else toCampaign(); }

// ---------------------------------------------------------------- shared reveal pieces
/**
 * Large silhouette reveal for a new skin or crest: the figure starts as a dark silhouette, resolves into
 * colour, then a material glint sweeps across. A skin shows the actual hero preview wearing it.
 * Reduced motion shows the final frame. Animation starts when the block is attached.
 */
export function revealBlock(kind: 'skin' | 'crest', id: string, size = 150): HTMLElement {
  const wrap = h('div', { class: `rv-showcase ${kind}` });
  const stageEl = h('div', { class: 'rv-stage', style: { height: `${size}px` } });
  let fig: HTMLElement;
  let name = itemName(id);
  if (kind === 'skin') {
    const sk = getSkin(id);
    const hero = sk?.hero ?? 'garrick';
    const lo = store.save.loadout;
    const wid = hero === lo.hero ? lo.weapon : store.save.heroLoadouts?.[hero]?.weapon ?? lo.weapon;
    fig = buildRig({ hero, skin: id, weapon: wid, family: getWeapon(wid)?.family, pose: 'battle', height: size * 0.98 });
    fig.style.position = 'relative';
  } else {
    const c = getCrest(id);
    name = c?.name ?? 'Boss crest';
    const src = img(id);
    fig = src ? h('img', { class: 'rv-crest', src, alt: '', style: { height: `${size}px` } }) : h('div', { class: 'rv-crest fallback', style: { width: `${size * 0.8}px`, height: `${size}px` } });
  }
  fig.classList.add('rv-fig');
  const glint = h('i', { class: 'rv-glint', 'aria-hidden': 'true' });
  stageEl.append(rays('rv-show-rays on'), fig, glint);
  wrap.append(stageEl, h('div', { class: 'rv-label' }, h('small', null, kind === 'skin' ? 'New skin' : 'New crest'), h('b', null, name)));
  wrap.setAttribute('aria-label', `${kind === 'skin' ? 'New skin' : 'New crest'}: ${name}`);
  requestAnimationFrame(() => {
    if (store.reduced || !wrap.isConnected) return;
    anim(fig, [{ filter: 'brightness(0) drop-shadow(0 0 10px rgba(255,230,160,.9))', transform: 'scale(.86)' }, { filter: 'brightness(0) drop-shadow(0 0 14px rgba(255,230,160,.9))', transform: 'scale(1)', offset: 0.45 }, { filter: 'brightness(1) drop-shadow(0 0 0 rgba(255,230,160,0))', transform: 'scale(1)' }],
      { duration: 900, easing: 'cubic-bezier(.3,.7,.3,1)' });
    anim(glint, [{ transform: 'translateX(-140%) skewX(-18deg)', opacity: 0 }, { opacity: 1, offset: 0.2 }, { transform: 'translateX(140%) skewX(-18deg)', opacity: 0 }], { duration: 520, delay: 820, easing: 'ease-in-out', fill: 'backwards' });
    setTimeout(() => { sfx(kind === 'skin' ? 'skin' : 'crest'); }, 820);
  });
  return wrap;
}

/** One reward as a compact line (challenge first-clear rewards). */
export function rewardLine(r: { kind: string; id?: string; amount?: number; chapter?: number }): HTMLElement {
  if ((r.kind === 'weapon' || r.kind === 'skin') && r.id) return h('div', { class: `vs-line r-${itemRarity(r.id) ?? 'common'}` }, itemArt(r.id, 34), h('span', null, h('small', null, r.kind === 'weapon' ? 'New weapon' : 'New skin'), h('b', null, itemName(r.id))));
  if (r.kind === 'crest' && r.id) return h('div', { class: 'vs-line crest' }, img(r.id) ? h('img', { src: img(r.id), alt: '' }) : h('i', { class: 'rv-crest fallback sm' }), h('span', null, h('small', null, 'New crest'), h('b', null, getCrest(r.id)?.name ?? 'Boss crest')));
  if (r.kind === 'chest') return h('div', { class: 'vs-line chest' }, h('img', { src: img('chest_closed'), alt: '' }), h('span', null, h('small', null, 'Victory Chest'), h('b', null, r.chapter ? `${CHAPTERS[r.chapter - 1]?.region ?? 'Chapter'} chest` : 'Chest')));
  if (r.kind === 'tokens') return h('div', { class: 'vs-line tokens' }, h('i', { class: 'coin' }), h('span', null, h('small', null, 'Tokens'), h('b', { class: 'num' }, `+${r.amount ?? 0}`)));
  return h('div', { class: 'vs-line' }, h('span', null, h('b', null, r.id ?? r.kind)));
}

const CREST_SVG = '<svg viewBox="0 0 60 70" aria-hidden="true"><path d="M30 3 L55 12 V32 C55 48 44 59 30 66 C16 59 5 48 5 32 V12 Z" fill="#4b3560" stroke="#f5d58c" stroke-width="3.5" stroke-linejoin="round"/><path d="M30 16 L34.5 27 L46 27 L36.8 34 L40 45.5 L30 38.6 L20 45.5 L23.2 34 L14 27 L25.5 27 Z" fill="#f5d58c"/></svg>';

// ---------------------------------------------------------------- Victory
/**
 * Victory choreography (rewards are already committed by completeMission before this screen opens):
 * enemy defeat (combat screen) -> hero settle -> short crest flourish -> ONE grouped summary card:
 * loot (a new item first, currency last), stars, weapon mastery, contract progress, the next goal,
 * then Open Chest / Continue plus Equip when a new weapon or skin was earned. Skip (or a tap on the
 * scene) jumps to the same committed summary; nothing is re-granted or dropped.
 */
register('victory', (params) => {
  const chestOnly = !!params?.chestOnly;
  const summary = params?.summary as CompletionSummary | undefined;
  const missionId = String(params?.missionId ?? store.save.selectedMission);
  const m = getMission(missionId);
  const chapter = m ? m.chapter : chapterOf(missionId) || 1;
  const s = store.save;
  const chest = summary?.chestId ? s.chests.find((c) => c.id === summary.chestId) : s.chests[0];

  const el = h('div', { class: 'victory-screen' + (chestOnly ? '' : ' vs-grouped') });
  const st = stage(battleBgKey(chest?.chapter ?? chapter), 3 / 2);
  el.append(st.el, h('div', { class: 'rw-veil' }));

  const top = h('div', { class: 'rw-top' }, ribbon(chestOnly ? 'Victory Chest' : 'Victory'));
  const scene = h('div', { class: 'vc-scene' });
  const lo = s.loadout;
  const weapon = getWeapon(lo.weapon);
  const rig = buildRig({ hero: lo.hero, skin: lo.skin, weapon: lo.weapon, family: weapon?.family, pose: 'victory', height: 300, breathe: true });
  rig.classList.add('vc-hero');
  const chestImg = h('img', { class: 'vc-chest', src: img('chest_closed'), alt: 'Victory chest' });
  const crest = h('div', { class: 'vs-crest', html: CREST_SVG });
  const crestGlint = h('i', { class: 'vs-crest-glint' });
  crest.append(crestGlint);
  scene.append(rays('vc-rays'), rig);
  if (!chestOnly) scene.append(crest);
  if (chest) scene.append(chestImg);

  const actions = h('div', { class: 'vc-actions' });
  const openChest = () => { if (chest) app.replace('reveal', { chestId: chest.id, from: chestOnly ? 'home' : 'campaign' }); };
  const odds = chest ? computeOdds(store.save, chest) : null;
  const oddsHint = () => {
    const ic = svg(ICONS.chest, 'ico');
    return h('button', { class: 'vc-hint', type: 'button', 'aria-label': 'View chest odds', onclick: () => oddsModal(odds!) },
      ic, h('span', null, chest!.tutorial ? 'Guaranteed new weapon' : odds!.guaranteedDraw ? 'Epic or better inside!' : 'Weapon or skin inside'), h('i', { class: 'vc-odds' }, 'Odds'));
  };
  let card: HTMLElement | null = null;

  if (chestOnly || !m) {
    // Home chest pill: the chest offer alone (unchanged flow)
    const info = h('div', { class: 'vc-info' });
    if (chest) info.append(h('div', { class: 'vc-banner' }, h('span', null, `${CHAPTERS[chest.chapter - 1]?.region ?? 'Victory'} chest`)));
    if (chest) {
      const count = store.save.chests.length;
      actions.append(oddsHint(), button('Open', 'gold big wide glow', openChest),
        h('button', { class: 'link-btn', type: 'button', onclick: () => { sfx('tap'); chestOnly ? app.back() : toCampaign(); } }, count > 1 ? `Later • ${count} chests waiting` : 'Later'));
    } else actions.append(button('Continue', 'gold big wide', () => toCampaign()));
    el.append(top, scene, info, actions);
  } else {
    card = victoryCard(m, summary, params ?? {});
    // primary: the chest (Open = continue into the earned loot) or Continue; Equip when a new item was earned
    const equipBtn = equipButton(summary);
    if (chest) {
      const count = store.save.chests.length;
      actions.append(button('Open chest', 'gold big wide glow', openChest, 'chest'));
      const row = h('div', { class: 'vs-sub-actions' });
      if (equipBtn) row.append(equipBtn);
      row.append(h('button', { class: 'link-btn', type: 'button', onclick: () => { sfx('tap'); toCampaign(); } }, count > 1 ? `Continue • ${count} chests wait` : 'Continue'));
      actions.append(row);
      // disclosed odds stay one tap away, on the chest itself
      scene.append(iconBtn('info', 'Chest odds', () => oddsModal(odds!), 'sm vs-odds-btn'));
    } else {
      actions.append(button('Continue', 'gold big wide', () => toCampaign()));
      if (equipBtn) actions.append(equipBtn);
    }
    el.append(top, scene, card, actions);
  }

  const skipBtn = h('button', { class: 'link-btn vs-skip', type: 'button', 'aria-label': 'Skip to the summary' }, 'Skip');
  // a clear corner of the scene (not the ribbon laurels), 48 px target on a solid plate
  if (!chestOnly && card) scene.append(skipBtn);

  // Keep the hero inside the scene (below the ribbon) on short screens.
  const fitHero = () => {
    rig.style.scale = '';
    const room = scene.clientHeight - 6, tall = rig.getBoundingClientRect().height;
    if (room > 0 && tall > room) { rig.style.transformOrigin = '0 100%'; rig.style.scale = String(Math.max(0.3, room / tall)); }
  };
  const onResize = () => { st.layout(); fitHero(); };

  /** Choreography; `skip()` finishes every running animation at its final frame. */
  let skipped = false;
  const timers: number[] = [];
  const skip = () => {
    if (skipped) return;
    skipped = true;
    timers.forEach(clearTimeout);
    // finish our WAAPI choreography at its final frame (CSS loops such as the chest bob keep running)
    el.getAnimations({ subtree: true }).forEach((a) => { if ((a as CSSAnimation).animationName === undefined) { try { a.finish(); } catch { a.cancel(); } } });
    skipBtn.remove();
  };
  skipBtn.addEventListener('click', () => { sfx('tap'); skip(); });
  scene.addEventListener('pointerdown', () => skip());

  const choreograph = () => {
    if (!card) return;
    if (store.reduced) { skip(); return; }
    // 0–260 ms: hero settle (drops in, small squash, recovers)
    anim(rig, [{ transform: 'translateY(-14px) scaleY(1.02)', opacity: 0.6 }, { transform: 'translateY(2px) scaleY(.97)', opacity: 1, offset: 0.6 }, { transform: 'none', opacity: 1 }], { duration: 260, easing: 'cubic-bezier(.3,.7,.4,1)', fill: 'backwards' });
    // 200–620 ms: crest flourish with a glint
    anim(crest, [{ transform: 'translate(-50%, -50%) scale(.3) rotate(-14deg)', opacity: 0 }, { transform: 'translate(-50%, -50%) scale(1.12) rotate(3deg)', opacity: 1, offset: 0.6 }, { transform: 'translate(-50%, -50%) scale(1)', opacity: 1 }], { duration: 420, delay: 200, easing: 'cubic-bezier(.34,1.4,.64,1)', fill: 'backwards' });
    anim(crestGlint, [{ transform: 'translateX(-120%) skewX(-20deg)', opacity: 0 }, { opacity: 1, offset: 0.3 }, { transform: 'translateX(120%) skewX(-20deg)', opacity: 0 }], { duration: 380, delay: 520, fill: 'backwards' });
    timers.push(window.setTimeout(() => sfx('glint'), 520));
    // 560 ms: one grouped summary card rises, its rows follow quickly
    anim(card, [{ transform: 'translateY(26px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 260, delay: 560, easing: 'ease-out', fill: 'backwards' });
    card.querySelectorAll<HTMLElement>('.vs-sec').forEach((n, i) => anim(n, [{ transform: 'translateY(10px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 220, delay: 680 + i * 70, easing: 'ease-out', fill: 'backwards' }));
    card.querySelectorAll<HTMLElement>('.vc-star.on .star').forEach((n, i) => {
      timers.push(window.setTimeout(() => sfx('glint'), 760 + i * 160));
      anim(n, [{ transform: 'scale(2) rotate(-40deg)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], { duration: 320, delay: 760 + i * 160, easing: 'cubic-bezier(.34,1.56,.64,1)', fill: 'backwards' });
    });
    anim(actions, [{ opacity: 0 }, { opacity: 1 }], { duration: 200, delay: 700, fill: 'backwards' });
    if (chest) anim(chestImg, [{ transform: 'translateY(-30px) scale(.8)', opacity: 0 }, { transform: 'translateY(0) scale(1)', opacity: 1 }], { duration: 420, delay: 380, easing: 'cubic-bezier(.34,1.56,.64,1)', fill: 'backwards' });
    timers.push(window.setTimeout(() => skipBtn.remove(), 1300));
  };

  return {
    el,
    onShow: () => {
      playMusic('menu');
      requestAnimationFrame(() => { st.layout(); fitHero(); });
      window.addEventListener('resize', onResize);
      if (!chestOnly) { buzz(30); choreograph(); }
      else if (!store.reduced) anim(chestImg, [{ transform: 'translateY(-40px) scale(.8)', opacity: 0 }, { transform: 'translateY(0) scale(1)', opacity: 1 }], { duration: 520, delay: 250, easing: 'cubic-bezier(.34,1.56,.64,1)', fill: 'backwards' });
    },
    onHide: () => { window.removeEventListener('resize', onResize); timers.forEach(clearTimeout); },
    onBack: () => { if (!chestOnly) { toCampaign(); return true; } return false; },
  };
});

/** Equip the first new weapon or skin from a first clear (stays on the summary, then reads "Equipped"). */
function equipButton(summary: CompletionSummary | undefined): HTMLElement | null {
  const items = (summary?.fixedRewards ?? []).filter((x) => (x.kind === 'weapon' || x.kind === 'skin') && !x.duplicate && x.id)
    .map((x) => ({ kind: x.kind as 'weapon' | 'skin', id: x.id as string }));
  return equipChoice(items);
}

/**
 * Equip for newly earned weapons or skins (victory summary, challenge result). One item: "Equip <name>".
 * Two or more: "Equip new…" expands an inline list inside the same card (never a second modal, so the result
 * stays on screen), one row per item; each row equips on its own, so a weapon and a skin can both be worn.
 */
export function equipChoice(all: readonly { kind: 'weapon' | 'skin'; id: string }[]): HTMLElement | null {
  const lo = store.save.loadout;
  const items = all.filter((r) => !((r.kind === 'weapon' && lo.weapon === r.id) || (r.kind === 'skin' && lo.skin === r.id)));
  if (!items.length) return null;
  const doEquip = (r: { kind: 'weapon' | 'skin'; id: string }): boolean => {
    const sk = r.kind === 'skin' ? getSkin(r.id) : undefined;
    const out = r.kind === 'weapon' ? equip(store.save, { weapon: r.id }) : equip(store.save, { hero: sk?.hero, skin: r.id });
    if (!out.ok) return false;
    store.set(out.save);
    sfx('equip'); buzz(15);
    return true;
  };
  const done = (el: HTMLElement, text: string) => {
    el.replaceChildren(h('span', null, text));
    el.classList.add('done');
    el.setAttribute('aria-disabled', 'true');
  };
  if (items.length === 1) {
    const r = items[0];
    const b: HTMLButtonElement = button(`Equip ${itemName(r.id)}`, 'plum sm vs-equip', () => { if (doEquip(r)) done(b, `${itemName(r.id)} equipped`); }, r.kind === 'weapon' ? 'swords' : 'heroes');
    return b;
  }
  const wrap = h('div', { class: 'vs-equip vs-equip-group' });
  const list = h('div', { class: 'vs-pick-list', role: 'group', 'aria-label': 'Choose what to equip' });
  list.hidden = true;
  let left = items.length;
  for (const r of items) {
    const row = h('button', { class: 'vs-pick', type: 'button' },
      itemArt(r.id, 36), h('span', null, h('small', null, r.kind === 'weapon' ? 'New weapon' : 'New skin'), h('b', null, itemName(r.id))), h('em', null, 'Equip'));
    row.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (row.classList.contains('done') || !doEquip(r)) return;
      row.classList.add('done'); row.setAttribute('aria-disabled', 'true');
      row.querySelector('em')!.textContent = 'Equipped';
      if (--left === 0) { list.hidden = true; done(toggle, 'All equipped'); }
    });
    list.append(row);
  }
  const toggle: HTMLButtonElement = button('Equip new…', 'plum sm vs-equip', () => {
    if (toggle.classList.contains('done')) return;
    list.hidden = !list.hidden;
    toggle.setAttribute('aria-expanded', String(!list.hidden));
  }, items.every((r) => r.kind === 'skin') ? 'heroes' : 'swords');
  toggle.setAttribute('aria-expanded', 'false');
  wrap.append(list, toggle);
  return wrap;
}

/** The single grouped summary card: loot, stars, mastery, contracts and the next goal. */
function victoryCard(m: NonNullable<ReturnType<typeof getMission>>, summary: CompletionSummary | undefined, params: Record<string, unknown>): HTMLElement {
  const s = store.save;
  const card = h('div', { class: 'vs-card', role: 'group', 'aria-label': 'Victory summary' });
  card.append(h('div', { class: 'vs-head' }, h('b', null, `${m.chapter}-${m.index} ${m.name}`), h('span', null, summary?.firstClear ? 'First clear' : 'Cleared')));
  if (!summary) return card;

  // Loot, ordered by significance: new items first, then heroes and trophies, duplicates, currency last.
  const fixed = summary.fixedRewards.filter((r) => r.kind !== 'hero');
  const order = orderLoot(summary.fixedRewards, summary.heroesUnlocked, summary.trophies, summary.bountyTokens);
  // a new skin leads with the large silhouette reveal on the hero who wears it
  const showcase = order.find((e) => e.kind === 'new' && e.item === 'skin') as { kind: 'new'; item: 'skin'; id: string } | undefined;
  const loot: HTMLElement[] = [];
  for (const e of order) {
    if (e === showcase) continue;
    if (e.kind === 'new') loot.push(h('div', { class: `vs-line new r-${itemRarity(e.id) ?? 'common'}` }, itemArt(e.id, 38), h('span', null, h('small', null, e.item === 'skin' ? 'New skin' : 'New weapon'), h('b', null, itemName(e.id)))));
    else if (e.kind === 'hero') loot.push(h('div', { class: 'vs-line hero' }, h('img', { src: img(`${e.id}_idle`), alt: '' }), h('span', null, h('small', null, 'Hero joins'), h('b', null, getHero(e.id)?.name ?? e.id))));
    else if (e.kind === 'trophy') {
      const c = CHAPTERS[Number(e.id.replace('trophy_c', '')) - 1];
      loot.push(h('div', { class: 'vs-line trophy' }, h('img', { src: img(img(e.id) ? e.id : 'trophy_bell'), alt: '' }), h('span', null, h('small', null, 'Trophy'), h('b', null, c ? c.boss : 'Boss trophy'))));
    } else if (e.kind === 'dup') loot.push(h('div', { class: 'vs-line dup' }, itemArt(e.id, 30), h('span', null, h('small', null, itemName(e.id)), h('b', { class: 'num' }, `+${e.mastery} mastery`))));
    else loot.push(h('div', { class: 'vs-line tokens' }, h('i', { class: 'coin' }), h('span', null, h('small', null, 'Chapter bounty'), h('b', { class: 'num' }, `+${e.amount} tokens`))));
  }
  if (showcase) card.append(h('div', { class: 'vs-sec vs-show' }, revealBlock('skin', showcase.id, 120)));
  if (loot.length) card.append(h('div', { class: 'vs-sec vs-loot scroll-x' }, ...loot));

  // Stars (compact)
  const labels = ['Complete', `Above ${Math.round(m.hpStarThreshold * 100)}% HP`, m.skill.text];
  card.append(h('div', { class: 'vs-sec vc-stars vs-stars' }, ...summary.stars.map((on, i) =>
    h('div', { class: 'vc-star' + (on ? ' on' : ''), title: labels[i] }, svg(ICONS.star, 'star' + (on ? ' on' : '')), h('small', null, labels[i])))));
  // short screens hide the per-star labels; the missed condition still reads as one line
  const missed = labels.filter((_, i) => !summary.stars[i]);
  if (missed.length) card.append(h('div', { class: 'vs-sec vs-missed' }, h('small', null, 'Missed'), h('span', null, missed.join(' • '))));

  // Weapon mastery of the weapon that won (+ any duplicate mastery from this clear)
  const wid = String(params.weapon ?? s.loadout.weapon);
  const w = getWeapon(wid);
  if (w) {
    const mi = masteryInfo(s, wid);
    const max = MASTERY_THRESHOLDS[MASTERY_THRESHOLDS.length - 1];
    const gain = fixed.filter((r) => r.id === wid).reduce((n, r) => n + r.masteryGain, 0);
    card.append(h('div', { class: 'vs-sec vs-row' }, h('small', null, 'Mastery'), h('b', null, w.name),
      h('span', { class: 'ps-bar' }, h('i', { style: { width: `${Math.min(100, (mi.points / max) * 100)}%` } })),
      h('span', { class: 'num' }, mi.mastered ? 'Mastered' : `Lv ${mi.level}${gain ? ` +${gain}` : ''}`)));
  }

  // Contract progress this mission added (chapter tasks), else the nearest one
  const before = (params.contractsBefore ?? {}) as Record<string, number>;
  const rows = contractRows(contractsForChapter(s, m.chapter), before);
  const shown = rows.map((r) => r.view);
  for (const { view: v, have, added } of rows) {
    card.append(h('div', { class: 'vs-sec vs-row contract' + (v.status === 'complete' ? ' ready' : '') }, h('small', null, 'Contract'), h('b', null, v.def.title),
      h('span', { class: 'ps-bar' }, h('i', { style: { width: `${(have / v.target) * 100}%` } })),
      h('span', { class: 'num' }, v.status === 'complete' ? 'Claim in Journal' : `${have}/${v.target}${added > 0 ? ` (+${added})` : ''}`)));
  }

  // Next goal: the short-term goal of the shared pursuit tiers
  // (when the short goal is a contract already listed above, the chapter goal is the useful next step)
  const tiers = pursuitTiers(s);
  const g = shown.some((v) => v.def.title === tiers.short.title) ? tiers.chapter : tiers.short;
  const next = h('button', { class: 'vs-sec vs-next', type: 'button', 'aria-label': `Next goal: ${g.title}` }, h('small', null, 'Next goal'), h('b', null, g.title),
    h('span', { class: 'num' }, `${g.progress[0]}/${g.progress[1]}`));
  next.addEventListener('click', () => { sfx('tap'); const act = g.action; if (act) app.push(act.route, act.params ?? {}); else app.push('journal', { tab: 'pursuit' }); });
  card.append(next);
  return card;
}

// ---------------------------------------------------------------- Reveal
register('reveal', (params) => {
  if (params?.from === 'home' || params?.resume) revealFrom = 'home';
  else if (params?.from === 'campaign') revealFrom = 'campaign';
  const el = h('div', { class: 'reveal-screen' });
  let outcome: ChestOutcome | null = store.save.pendingReveal;
  let odds: ChestOdds | null = null;
  let chapter = 1;

  if (!outcome) {
    const chest = store.save.chests.find((c) => c.id === params?.chestId) ?? store.save.chests[0];
    if (chest) {
      odds = computeOdds(store.save, chest);
      chapter = chest.chapter;
      const r = openChest(store.save, chest.id);
      if (r.outcome) { store.set(r.save); outcome = r.outcome; } // committed before any animation
    }
  }
  if (!outcome) {
    el.append(h('div', { class: 'rw-top' }, ribbon('Victory Chest')), h('p', { class: 'rw-empty' }, 'No chest to open.'), button('Back', 'plum', () => app.reset('home')));
    return { el };
  }
  const out = outcome;
  // Decorative strip: independent draws from the real disclosed odds. On a resumed reveal the pre-open
  // odds are rebuilt from the guarantee state the outcome was rolled under (never a uniform pool, which
  // would overstate rare items).
  const stripOdds = odds && !odds.tutorial ? odds
    : computeOdds({ ...store.save, pity: out.pityBefore }, makeChest(store.save, 'strip', chapter > 1 ? chapter : highestUnlockedChapter(store.save), 'strip'));
  const strip = revealStrip(out, stripOdds.items, STRIP_LEN, TARGET);
  // Repeated duplicates in one sitting use a short direct reveal instead of the full reel.
  const quickDup = out.duplicate && dupStreak >= 1;
  dupStreak = out.duplicate ? dupStreak + 1 : 0;

  const st = stage(battleBgKey(chapter), 3 / 2);
  st.el.classList.add('rw-dim');
  const top = h('div', { class: 'rw-top' }, ribbon(out.tutorial ? 'New weapon' : 'Victory Chest'));
  const chestBox = h('div', { class: 'rv-chest' });
  const chestImg = h('img', { src: img('chest_closed'), alt: '' });
  const burst = rays('rv-rays');
  chestBox.append(burst, chestImg);
  const reelWrap = h('div', { class: 'rv-reel' });
  const pointer = h('div', { class: 'rv-pointer' });
  const track = h('div', { class: 'rv-track' });
  reelWrap.append(track, pointer);
  const skip = h('button', { class: 'link-btn rv-skip', type: 'button' }, 'Skip');
  const oddsBtn = odds && !odds.tutorial ? iconBtn('info', 'Chest odds', () => oddsModal(odds!), 'sm rv-odds') : null;
  el.append(st.el, h('div', { class: 'rw-veil' }), top, chestBox, reelWrap, skip);
  if (oddsBtn) el.append(oddsBtn);

  let done = false;
  let raf = 0;
  let timers: number[] = [];
  const later = (fn: () => void, ms: number) => { timers.push(window.setTimeout(fn, ms)); };

  const finish = () => {
    if (done) return;
    done = true;
    cancelAnimationFrame(raf);
    timers.forEach(clearTimeout); timers = [];
    store.set(acknowledgeReveal(store.save));
    showResult(el, out, st);
  };
  skip.addEventListener('click', () => { sfx('tap'); finish(); });

  const run = async () => {
    await wait(120);
    if (done) return;
    // 0–0.4 s: latch snaps, lid rises.
    sfx('latch'); buzz(15);
    anim(chestImg, [{ transform: 'rotate(0)' }, { transform: 'rotate(-4deg) scale(1.04)' }, { transform: 'rotate(4deg) scale(1.06)' }, { transform: 'scale(1)' }], { duration: 300, easing: 'ease-out' });
    later(() => { chestImg.src = img('chest_open'); burst.classList.add('on'); sfx('chestOpen'); }, 260);

    if (store.reduced) { later(() => { sfx('reveal'); finish(); }, 700); return; }
    if (out.tutorial || quickDup) {
      // Direct reveal: the tutorial chest (§16, no simulated selection) and repeated duplicates (shortened).
      const rise = h('div', { class: 'rv-rise r-' + out.rarity }, itemArt(out.itemId, 180));
      chestBox.append(rise);
      later(() => { sfx('reveal'); buzz(25); anim(rise, [{ transform: 'translate(-50%, 30%) scale(.3)', opacity: 0 }, { transform: 'translate(-50%, -55%) scale(1.1)', opacity: 1, offset: 0.7 }, { transform: 'translate(-50%, -50%) scale(1)', opacity: 1 }], { duration: 900, easing: 'cubic-bezier(.2,.8,.25,1)', fill: 'forwards' }); }, 450);
      later(finish, quickDup ? 1300 : 1900);
      return;
    }
    runReel(track, pointer, strip, out, reelWrap, { onTick: () => { sfx('tick'); }, onSettle: () => { sfx('reveal'); buzz(30); }, onDone: finish, setRaf: (r) => { raf = r; }, duplicate: out.duplicate });
  };

  const onResize = () => st.layout();
  return {
    el,
    onShow: () => {
      requestAnimationFrame(() => st.layout());
      window.addEventListener('resize', onResize);
      void run();
    },
    onHide: () => window.removeEventListener('resize', onResize),
    onDestroy: () => { cancelAnimationFrame(raf); timers.forEach(clearTimeout); },
    onBack: () => { if (!done) { finish(); return true; } leaveReveal(); return true; },
  };
});

/** Reel geometry: the committed card sits at TARGET; neighbours come from revealStrip (core/chest.ts). */
const STRIP_LEN = 30;
const TARGET = 24;
/** Consecutive duplicate reveals in this app session (resets on any new item). */
let dupStreak = 0;
function hash(s: string): number { let x = 2166136261; for (let i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 16777619); } return x >>> 0; }

function reelCard(id: string): HTMLElement {
  const r = itemRarity(id) ?? 'common';
  return h('div', { class: `rv-card r-${r}` }, h('div', { class: 'rv-card-art' }, itemArt(id, 84)), h('b', null, itemName(id)), h('span', { class: `rarity ${r}` }, RARITY_LABEL[r]));
}

function runReel(track: HTMLElement, pointer: HTMLElement, ids: string[], out: ChestOutcome, wrap: HTMLElement,
  o: { onTick: () => void; onSettle: () => void; onDone: () => void; setRaf: (r: number) => void; duplicate: boolean }): void {
  const cards = ids.map(reelCard);
  track.replaceChildren(...cards);
  const W = wrap.clientWidth;
  const cw = Math.min(150, Math.max(112, W * 0.32));
  const gap = 10;
  track.style.setProperty('--cw', `${cw}px`);
  const pitch = cw + gap;
  // Settle with a small deterministic offset inside the card (never on an edge).
  const jitter = ((hash(out.txId + 'j') % 1000) / 1000 - 0.5) * cw * 0.36;
  const centerOf = (i: number) => i * pitch + cw / 2;
  const startX = W / 2 - centerOf(2);
  const endX = W / 2 - centerOf(TARGET) - jitter;
  const D = startX - endX;
  // Duplicates are shorter (§7): compress the travel phases.
  const t0 = 400, tA = o.duplicate ? 1100 : 1800, tB = o.duplicate ? 1700 : 2600;
  const v = D / ((tA - t0) + (tB - tA) / 2);
  const posAt = (t: number) => {
    if (t <= t0) return startX;
    if (t <= tA) return startX - v * (t - t0);
    const u = Math.min(1, (t - tA) / (tB - tA));
    const T = tB - tA;
    return startX - v * (tA - t0) - v * T * (u - u * u / 2);
  };
  track.style.transform = `translateX(${startX}px)`;
  anim(wrap, [{ opacity: 0, transform: 'translateY(20px)' }, { opacity: 1, transform: 'none' }], { duration: 300, easing: 'ease-out' });
  let lastIdx = 2;
  const begin = performance.now();
  let settled = false;
  const frame = (now: number) => {
    const t = now - begin;
    const x = posAt(Math.min(t, tB));
    track.style.transform = `translateX(${x}px)`;
    const idx = Math.floor((W / 2 - x + gap / 2) / pitch);
    if (idx !== lastIdx) {
      lastIdx = idx;
      o.onTick();
      pointer.classList.remove('tick'); void pointer.offsetWidth; pointer.classList.add('tick');
    }
    if (t >= tB && !settled) {
      settled = true;
      const win = cards[TARGET];
      win.classList.add('win');
      o.onSettle();
      // 2.6–3.2 s: selected card expands.
      anim(win, [{ transform: 'scale(1)' }, { transform: 'scale(1.18)' }], { duration: 600, easing: 'cubic-bezier(.34,1.56,.64,1)', fill: 'forwards' });
      cards.forEach((c, i) => { if (i !== TARGET) anim(c, [{ opacity: 1 }, { opacity: 0.25 }], { duration: 400, fill: 'forwards' }); });
      window.setTimeout(o.onDone, 700);
      return;
    }
    if (!settled) o.setRaf(requestAnimationFrame(frame));
  };
  o.setRaf(requestAnimationFrame(frame));
}

// ---------------------------------------------------------------- Item result
function showResult(el: HTMLElement, out: ChestOutcome, st: { el: HTMLElement; layout: () => void }): void {
  const id = out.itemId;
  const kind = itemKind(id) ?? 'weapon';
  const w = kind === 'weapon' ? getWeapon(id) : undefined;
  const sk = kind === 'skin' ? getSkin(id) : undefined;
  const s = store.save;
  const view = h('div', { class: 'rs-view' });

  const head = h('div', { class: 'rw-top' }, ribbon(itemName(id)), h('div', { class: 'rs-tags' }, rarityTag(out.rarity), out.duplicate ? h('span', { class: 'rs-dup' }, 'Duplicate') : h('span', { class: 'rs-new' }, 'New!')));
  const art = h('div', { class: `rs-art r-${out.rarity}` }, rays('rs-rays on'), h('div', { class: 'rs-swish' }), itemArt(id, 210, { diagonal: kind === 'weapon' }));

  let perk: HTMLElement;
  if (w) {
    const ic = svg(ICONS.swords, 'ico');
    perk = h('div', { class: 'rs-perk' }, ic, h('span', null, h('small', null, `${familyLabel(w.family)} • ATK ${w.baseAttack}`), w.description));
  } else {
    const ic = svg(ICONS.heroes, 'ico');
    perk = h('div', { class: 'rs-perk' }, ic, h('span', null, h('small', null, `${getHero(sk!.hero)?.name ?? ''} skin`), 'Added to your wardrobe. Wear it from Heroes, then Skins.'));
  }

  const progress = h('div', { class: 'rs-progress' });
  if (out.duplicate && w) {
    const mi = masteryInfo(s, w.id);
    const before = mi.points - out.masteryGain;
    const max = MASTERY_THRESHOLDS[MASTERY_THRESHOLDS.length - 1];
    const bar = h('div', { class: 'rs-bar' }, h('i', { style: { width: `${(before / max) * 100}%` } }), h('i', { class: 'gain', style: { left: `${(before / max) * 100}%`, width: `${(out.masteryGain / max) * 100}%` } }),
      ...MASTERY_THRESHOLDS.map((t) => h('em', { style: { left: `${(t / max) * 100}%` } })));
    progress.append(h('div', { class: 'rs-row' }, h('b', null, out.masteryGain ? `+${out.masteryGain} mastery` : 'Mastered'), h('span', { class: 'num' }, `${mi.points}/${max}`)), bar,
      h('div', { class: 'rs-row dim' }, h('span', null, mi.mastered ? 'Fully mastered' : `Level ${mi.level} • ATK ×${mi.multiplier.toFixed(2)}`), out.tokenGain ? h('span', { class: 'rs-tok' }, h('i', { class: 'coin' }), `+${out.tokenGain} tokens`) : null));
  } else if (w) {
    const owned = s.ownedWeapons.length;
    progress.append(h('div', { class: 'rs-row' }, h('b', null, 'Collection'), h('span', { class: 'num' }, `${owned} / ${WEAPONS.length} weapons`)),
      h('div', { class: 'rs-bar' }, h('i', { style: { width: `${(owned / WEAPONS.length) * 100}%` } })));
  }
  if (!out.tutorial && out.guaranteed) progress.prepend(h('div', { class: 'rs-row gold' }, h('b', null, 'Guaranteed Epic+ chest')));

  // Equipped-item comparison: attack (mastery included) and family ability, new vs current.
  let compare: HTMLElement | null = null;
  if (w && s.loadout.weapon !== w.id) {
    const cur = getWeapon(s.loadout.weapon)!;
    const a0 = weaponAttack(s, cur.id), a1 = weaponAttack(s, w.id);
    const fmt = (v: number) => v.toFixed(1).replace(/\.0$/, '');
    compare = h('div', { class: 'rs-compare', 'aria-label': 'Compared with your equipped weapon' },
      h('div', null, h('small', null, 'Equipped'), h('b', null, cur.name), h('span', { class: 'num' }, `ATK ${fmt(a0)}`), h('em', null, FAMILY_SHORT[cur.family])),
      h('div', { class: 'rs-cmp-arrow', 'aria-hidden': 'true' }, '›'),
      h('div', null, h('small', null, out.duplicate ? 'This weapon' : 'New'), h('b', null, w.name),
        h('span', { class: 'num ' + (a1 > a0 ? 'up' : a1 < a0 ? 'down' : '') }, `ATK ${fmt(a1)}${a1 !== a0 ? ` (${a1 > a0 ? '+' : ''}${fmt(a1 - a0)})` : ''}`),
        h('em', null, w.family === cur.family ? 'Same family ability' : FAMILY_SHORT[w.family])));
  }
  // Path to the selected pursuit (tokens toward its fixed price), or a prompt when this item completed it.
  const pi = pursuitInfo(s);
  const reached = pi.itemId === id || pi.owned;
  const pursuitRow = h('button', { class: 'rs-pursuit', type: 'button', 'aria-label': 'Open journal' },
    itemArt(pi.itemId, 30),
    reached
      ? h('b', null, pi.itemId === id ? 'Goal reached! Pick your next goal' : 'Goal owned. Pick your next goal')
      : h('b', null, pi.name),
    !reached && pi.tokenPrice !== null && !pi.unlockText ? h('span', { class: 'ps-bar' }, h('i', { style: { width: `${pi.tokenProgress * 100}%` } })) : null,
    !reached ? h('span', { class: 'num' }, pi.unlockText ?? (pi.tokenPrice !== null ? `${pi.tokensHave}/${pi.tokenPrice}` : pi.source)) : null);
  pursuitRow.addEventListener('click', () => { sfx('tap'); app.push('journal', { tab: 'pursuit' }); });

  // Hero preview: new weapons swing once; skins show on the hero.
  const preview = h('div', { class: 'rs-hero' });
  const lo = s.loadout;
  const heroId = sk ? sk.hero : lo.hero;
  const skinId = sk ? sk.id : lo.skin;
  const weaponId = w ? w.id : (sk && sk.hero !== lo.hero ? s.heroLoadouts?.[sk.hero]?.weapon ?? lo.weapon : lo.weapon);
  // Fit the WHOLE figure (plume, raised weapon) inside the preview box: measure the rig's real bounds
  // (the weapon layers overhang the body box) and scale them to fit, bottom-centred (F-15).
  const drawRig = (pose: 'battle' | 'attack') => {
    const fam = getWeapon(weaponId)?.family;
    const r = buildRig({ hero: heroId, skin: skinId, weapon: weaponId, family: fam, pose, height: 200, breathe: pose === 'battle' });
    const holder = h('div', { class: 'rs-rig-fit' }, r);
    preview.replaceChildren(holder);
    const W = preview.clientWidth, H = preview.clientHeight;
    if (!W || !H) return;
    const box = r.getBoundingClientRect();
    let L = box.left, T = box.top, R = box.right, B = box.bottom;
    r.querySelectorAll('img').forEach((im) => {
      const b = im.getBoundingClientRect();
      if (b.width && b.height) { L = Math.min(L, b.left); T = Math.min(T, b.top); R = Math.max(R, b.right); B = Math.max(B, b.bottom); }
    });
    const bw = R - L, bh = B - T;
    if (bw <= 0 || bh <= 0) return;
    const k = Math.min((W - 8) / bw, (H - 4) / bh, 1.5);
    Object.assign(r.style, { left: `${box.left - L}px`, top: `${box.top - T}px` });
    Object.assign(holder.style, { width: `${bw}px`, height: `${bh}px`, left: `${(W - bw * k) / 2}px`, top: `${H - bh * k - 2}px`, transform: `scale(${k})` });
  };
  const actions = h('div', { class: 'rs-actions' });
  const isEquipped = (w && lo.weapon === w.id) || (sk && lo.skin === sk.id);
  const remaining = store.save.chests.length;
  if (w && !out.duplicate) actions.append(button('Try weapon', 'sm', () => app.push('combat', { practice: w.id }), 'swords'));
  const openNext = () => app.replace('reveal', { chestId: store.save.chests[0].id });
  if (!out.duplicate && !isEquipped) {
    actions.append(button('Equip and play', 'gold big wide glow', () => {
      const r = equipAndPlay(store.save, id);
      store.set(r.save);
      sfx('glint');
      app.reset('campaign');
      app.push('preview', { missionId: r.missionId });
    }));
    actions.append(h('button', { class: 'link-btn', type: 'button', onclick: () => { sfx('tap'); remaining ? openNext() : leaveReveal(); } },
      remaining ? `Keep current • Open next (${remaining})` : 'Keep current'));
  } else {
    actions.append(button(remaining ? `Open next • ${remaining}` : 'Continue', 'gold big wide', () => remaining ? openNext() : leaveReveal()));
    if (remaining) actions.append(h('button', { class: 'link-btn', type: 'button', onclick: () => { sfx('tap'); leaveReveal(); } }, 'Later'));
  }

  // The hero preview shares the art stage (right half) so it gets the stage's full height on every
  // screen instead of a leftover strip that clipped the helmet (F-15).
  // weapons and skins both show the actual hero preview (a skin is worn by its hero)
  art.classList.add('has-hero'); art.append(preview);
  const glint = sk ? h('i', { class: 'rv-glint', 'aria-hidden': 'true' }) : null;
  if (glint) preview.append(glint);
  view.append(head, art, perk, ...(compare ? [compare] : []), progress, pursuitRow, actions);
  // Fade out the chest stage, bring in the result.
  el.querySelectorAll('.rv-chest, .rv-reel, .rv-skip, .rv-odds, .rw-top').forEach((n) => n.remove());
  el.append(view);
  st.layout();
  drawRig('battle');
  if (glint) preview.append(glint);
  if (sk && !store.reduced) {
    // new skin: large silhouette reveal, then a material glint across the hero
    const fit = preview.querySelector('.rs-rig-fit') as HTMLElement | null;
    if (fit) anim(fit, [{ filter: 'brightness(0) drop-shadow(0 0 12px rgba(255,230,160,.9))' }, { filter: 'brightness(0) drop-shadow(0 0 12px rgba(255,230,160,.9))', offset: 0.45 }, { filter: 'brightness(1)' }], { duration: 950, easing: 'ease-out' });
    if (glint) anim(glint, [{ transform: 'translateX(-140%) skewX(-18deg)', opacity: 0 }, { opacity: 1, offset: 0.2 }, { transform: 'translateX(140%) skewX(-18deg)', opacity: 0 }], { duration: 520, delay: 900, fill: 'backwards' });
    setTimeout(() => sfx('skin'), 900);
  }
  if (!store.reduced) {
    anim(art, [{ transform: 'scale(.6)', opacity: 0 }, { transform: 'scale(1.06)', opacity: 1, offset: 0.7 }, { transform: 'scale(1)', opacity: 1 }], { duration: 520, easing: 'ease-out' });
    [perk, ...(compare ? [compare] : []), progress, pursuitRow, actions].forEach((n, i) => anim(n, [{ transform: 'translateY(18px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 360, delay: 220 + i * 90, easing: 'ease-out', fill: 'backwards' }));
    if (!out.duplicate && !sk) {
      setTimeout(() => { sfx('whoosh'); drawRig('attack'); }, 900);
      setTimeout(() => drawRig('battle'), 1550);
    }
  }
  if (out.rarity === 'legendary' || out.rarity === 'epic') { sfx('fanfare'); buzz(40); } else sfx('glint');
}

// ---------------------------------------------------------------- Defeat
register('defeat', (params) => {
  const missionId = String(params?.missionId ?? store.save.selectedMission);
  const m = getMission(missionId);
  const reason = params?.reason === 'jam' ? 'jam' : 'hp';
  const enemy = String(params?.enemy ?? 'The enemy');
  const s = store.save;
  const el = h('div', { class: 'defeat-screen' });
  const st = stage(battleBgKey(m?.chapter ?? 1), 3 / 2);
  st.el.classList.add('rw-grey');
  const lo = s.loadout;
  const rig = buildRig({ hero: lo.hero, skin: lo.skin, weapon: lo.weapon, family: getWeapon(lo.weapon)?.family, pose: 'guard', height: 260 });
  rig.classList.add('df-hero');
  const title = reason === 'jam' ? 'No room left' : 'You fell';
  const causeKind = reason === 'jam' ? 'jam' : String(params?.causeKind ?? 'attack');
  const cause = String(params?.cause ?? '');
  const why = reason === 'jam'
    ? `No piece in the tray fit the board, and the breakout was not taken. ${enemy} holds the field.`
    : causeKind === 'burn' ? `The burn wore you down. ${enemy} outlasted you.`
    : causeKind === 'thorns' ? `A thorn burst landed the final blow. ${enemy} holds the field.`
    : attackCauseLine(enemy, cause, s.activeEncounter?.missionId === missionId ? s.activeEncounter.combat : null);
  const tip = reason === 'jam'
    ? 'Tip: keep an open 3×3 pocket, and use Breakout or your hero ability before the board locks up.'
    : causeKind === 'burn' ? 'Tip: burn hurts at the end of every turn for a while. Guard the attacks that set it, and press the fight before it adds up.'
    : causeKind === 'thorns' ? 'Tip: thorn cells burst after a few turns. Clear a line through them before they go off.'
    : guardTip(s.activeEncounter?.combat.hero ?? lo.hero);
  const ae = s.activeEncounter;
  // Practice the weapon that just lost, without menu travel (F-20). Exit Practice returns here.
  const practiceWeapon = getWeapon(ae && ae.missionId === missionId ? ae.combat.weapon : lo.weapon) ?? getWeapon(lo.weapon);
  const canRetry = !!ae && ae.missionId === missionId;
  const abandon = () => { if (ae && ae.missionId === missionId) store.set(failMission(store.save, missionId, ae.txId)); };

  el.append(st.el, h('div', { class: 'rw-veil dark' }),
    h('div', { class: 'rw-top' }, h('div', { class: 'ribbon-wrap' }, h('h1', { class: 'ribbon defeat' }, 'Defeat'))),
    h('div', { class: 'df-scene' }, rig),
    h('div', { class: 'panel df-panel' },
      h('h2', null, title),
      h('p', null, why),
      m ? h('p', { class: 'dim' }, `${m.chapter}-${m.index} ${m.name}${m.encounters.length > 1 && ae ? ` • Fight ${ae.encounterIndex + 1}/${m.encounters.length}` : ''}`) : null,
      h('p', { class: 'df-tip' }, tip)),
    h('div', { class: 'df-actions' },
      canRetry ? button('Retry', 'gold big wide', () => app.replace('combat', { retry: true })) : null,
      practiceWeapon ? button(`Practice ${practiceWeapon.name}`, 'plum wide', () => app.push('combat', { practice: practiceWeapon.id }), 'swords') : null,
      button('Change loadout', 'wide', () => { abandon(); app.reset('campaign'); app.push('preview', { missionId }); }),
      h('button', { class: 'link-btn', type: 'button', onclick: () => { sfx('tap'); abandon(); app.reset('home'); } }, 'Home')));

  // Keep the fallen hero inside its scene so the four actions fit on short screens.
  const scene = el.querySelector<HTMLElement>('.df-scene')!;
  const fitHero = () => {
    rig.style.scale = '';
    const room = scene.clientHeight - 4, tall = rig.getBoundingClientRect().height;
    if (room > 0 && tall > room) rig.style.scale = String(Math.max(0.3, room / tall));
  };
  const onResize = () => { st.layout(); fitHero(); };
  return {
    el,
    onShow: () => { playMusic('menu'); requestAnimationFrame(() => { st.layout(); fitHero(); }); window.addEventListener('resize', onResize); },
    onHide: () => window.removeEventListener('resize', onResize),
    onBack: () => { abandon(); app.reset('home'); return true; },
  };
});

export { starRow };
