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
import { sfx, buzz, playMusic, unlockAudio } from '../../game/audio';
import { ICONS } from '../icons';
import { button, iconBtn, itemArt, rarityTag, familyLabel, ribbon, stage, starRow, enemyArtKey, rewardBurst, confetti, gainTokens, countUp, squash, checkBadge, banner, fillBar } from '../components';
import { buildRig } from '../rig';
import { battleBgKey, mercyFor } from './preview';
import { getMission, chapterOf, CHAPTERS } from '../../core/content/campaign';
import { getWeapon, getSkin, getHero, getCrest, itemName, itemRarity, itemKind, WEAPONS } from '../../core/content/items';
import { computeOdds, openChest, acknowledgeReveal, makeChest, revealStrip, MASTERY_THRESHOLDS, type ChestOdds } from '../../core/chest';
import { victoryMasteryBlock, rankUpMoment } from '../mastery';
import { masteryStatus } from '../../core/mastery';
import { equip, equipAndPlay, failMission, masteryInfo, pursuitInfo, weaponAttack, homeMission, type CompletionSummary } from '../../core/progression';
import { contractsForChapter, claimContract, rewardLabel } from '../../core/contracts';
import { pursuitTiers } from '../core_adapters';
import { orderLoot, contractRows } from '../battle_fx';
import { highestUnlockedChapter } from '../../core/content/campaign';
import { FAMILY_SHORT } from '../components';
import { attackCauseLine, guardTip } from '../defeat_copy';
import { fightRecords } from '../retention';
import type { ChestOutcome, Rarity } from '../../core/types';

const RARITY_LABEL: Record<Rarity, string> = { common: 'Common', rare: 'Rare', epic: 'Epic', legendary: 'Legendary' };

function rays(cls = ''): HTMLElement { return h('div', { class: 'rw-rays ' + cls }); }

/**
 * Scale a rig so its WHOLE figure (raised sword, plume: the weapon layers overhang the body box) fits inside `box`.
 * The sword tip therefore never reaches the ribbon above the scene. Safe to call repeatedly.
 */
function fitFigure(rig: HTMLElement, box: HTMLElement, frac = 1): void {
  rig.style.scale = '';
  rig.style.transformOrigin = '50% 100%';
  const room = box.clientHeight - 8;
  if (room <= 0) return;
  const r = rig.getBoundingClientRect();
  let top = r.top, bot = r.bottom;
  rig.querySelectorAll('img').forEach((im) => { const b = im.getBoundingClientRect(); if (b.height) { top = Math.min(top, b.top); bot = Math.max(bot, b.bottom); } });
  const tall = bot - top;
  if (tall > 0) rig.style.scale = String(Math.max(0.3, Math.min(1, (room * frac) / tall)));
}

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
/** One more run: the map underneath, the next mission's briefing on top (Back lands on the map). Returns false when there is none. */
function goNextMission(): boolean {
  const nextId = homeMission(store.save);
  const nm = getMission(nextId);
  toCampaign();
  if (nm) app.push('preview', { missionId: nextId });
  return !!nm;
}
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
  const chestWrap = h('div', { class: 'vc-chestwrap' }, chestImg);
  const crest = h('div', { class: 'vs-crest', html: CREST_SVG });
  const crestGlint = h('i', { class: 'vs-crest-glint' });
  crest.append(crestGlint);
  scene.append(rays('vc-rays'), rig);
  if (!chestOnly) scene.append(crest);
  if (chest) scene.append(chestWrap);

  const actions = h('div', { class: 'vc-actions' });
  let row2: HTMLElement | null = null;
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
    // Equip lives with the new items it belongs to (inside the card), so the sticky stack stays at three short rows.
    const equipInCard = equipButton(summary);
    if (equipInCard) {
      const slot = h('div', { class: 'vs-sec vs-equip-row' }, equipInCard);
      const after = [...card.querySelectorAll('.vs-loot, .vs-show')].pop() ?? card.querySelector('.vc-stars');
      if (after) after.after(slot); else card.append(slot);
    }
    // primary: ONE MORE RUN (the next mission, 1 tap). The chest stays one tap away as the big secondary and on the chest itself.
    const nextId = homeMission(store.save);
    const nm = getMission(nextId);
    const nextBtn = button(nm ? 'Next mission' : 'Continue', 'gold big wide glow', () => { goNextMission(); }, 'swords');
    if (chest) {
      const count = store.save.chests.length;
      actions.append(nextBtn);
      if (nm) actions.append(h('div', { class: 'vs-next-name' }, `${nm.chapter}-${nm.index} · ${nm.name}`));
      const openBtn = button(count > 1 ? `Open chest • ${count}` : 'Open chest', 'plum vs-open-chest', openChest, 'chest');
      actions.append(h('div', { class: 'vs-cta-row' }, openBtn, h('button', { class: 'link-btn', type: 'button', onclick: () => { sfx('tap'); toCampaign(); } }, 'Map')));
      // the chest in the scene opens it too, and disclosed odds stay one tap away
      chestImg.addEventListener('click', () => { sfx('tap'); openChest(); });
      chestImg.setAttribute('role', 'button');
      chestWrap.append(iconBtn('info', 'Chest odds', () => oddsModal(odds!), 'sm vs-odds-btn'));
    } else {
      actions.append(nextBtn);
      if (nm) actions.append(h('div', { class: 'vs-next-name' }, `${nm.chapter}-${nm.index} · ${nm.name}`));
      row2 = h('div', { class: 'vs-cta-row' }, h('button', { class: 'link-btn', type: 'button', onclick: () => { sfx('tap'); toCampaign(); } }, 'Map'));
      actions.append(row2);
    }
    el.append(top, scene, card, actions);
  }

  const skipBtn = h('button', { class: 'link-btn vs-skip', type: 'button', 'aria-label': 'Skip to the summary' }, 'Skip');
  // a clear corner of the scene (not the ribbon laurels), 48 px target on a solid plate
  if (!chestOnly && card) scene.append(skipBtn);

  // Keep the whole figure (sword included) inside the scene, below the ribbon.
  const fitHero = () => fitFigure(rig, scene);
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
    card.querySelectorAll<HTMLElement>('.vs-sec').forEach((n, i) => anim(n, [{ transform: 'translateY(10px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 240, delay: 640 + i * 150, easing: 'ease-out', fill: 'backwards' }));
    // Stars pop one after another: earned ones burst in gold with a glint, missed ones just settle in dim.
    card.querySelectorAll<HTMLElement>('.vc-star').forEach((cell, i) => {
      const n = cell.querySelector<HTMLElement>('.star');
      if (!n) return;
      const at = 760 + i * 190;
      if (cell.classList.contains('on')) {
        timers.push(window.setTimeout(() => { sfx('starPop', { n: i + 1 }); buzz(12); rewardBurst(cell, { rarity: 'gold', count: 9 + i * 3, radius: 70 }); }, at));
        anim(n, [{ transform: 'scale(2.6) rotate(-50deg)', opacity: 0 }, { transform: 'scale(.82) rotate(6deg)', opacity: 1, offset: 0.62 }, { transform: 'scale(1) rotate(0)', opacity: 1 }], { duration: 420, delay: at, easing: 'cubic-bezier(.34,1.56,.64,1)', fill: 'backwards' });
        anim(cell, [{ boxShadow: '0 0 0 rgba(255,214,120,0)' }, { boxShadow: '0 0 26px rgba(255,214,120,.75)', offset: 0.4 }, { boxShadow: '0 0 12px rgba(255,214,120,.3)' }], { duration: 700, delay: at, fill: 'backwards' });
      } else {
        anim(n, [{ transform: 'scale(1.35)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], { duration: 260, delay: at, easing: 'ease-out', fill: 'backwards' });
      }
    });
    anim(actions, [{ opacity: 0 }, { opacity: 1 }], { duration: 200, delay: 700, fill: 'backwards' });
    // Rewards that tick up: bounty tokens count up with coins flying to a balance chip, mastery bar fills with a glint.
    card.querySelectorAll<HTMLElement>('.vs-line.tokens b[data-n]').forEach((b) => {
      const n = Number(b.dataset.n) || 0;
      b.textContent = '+0 tokens';
      timers.push(window.setTimeout(() => {
        countUp(b, 0, n, 800, { format: (v) => `+${Math.round(v)} tokens` });
        gainTokens(b, Math.max(0, store.save.tokens - n), store.save.tokens);
      }, 1300));
    });
    card.querySelectorAll<HTMLElement>('.ps-bar i.gain').forEach((g) => { const w = parseFloat(g.style.width) || 0; fillBar(g, 0, w, 700, 1100); });
    card.querySelectorAll<HTMLElement>('.vs-row.contract .ps-bar i:not(.gain)').forEach((g, i) => { const w = parseFloat(g.style.width) || 0; fillBar(g, 0, w, 650, 1000 + i * 120); });
    const lvl = card.querySelector<HTMLElement>('.vs-mastery[data-levelup]');
    if (lvl) timers.push(window.setTimeout(() => banner('Mastery up!', lvl.dataset.levelup, { tone: 'epic' }), 1500));
    (card as HTMLElement & { mstPlay?: (t: number[]) => void }).mstPlay?.(timers);
    if (card.dataset.rankup) {
      const wid = card.dataset.rankup, from = Number(card.dataset.rankFrom), to = Number(card.dataset.rankTo);
      timers.push(window.setTimeout(() => rankUpMoment(wid, from, to), store.reduced ? 700 : 2900));
    }
    if (chest) anim(chestImg, [{ transform: 'translateY(-30px) scale(.8)', opacity: 0 }, { transform: 'translateY(0) scale(1)', opacity: 1 }], { duration: 420, delay: 380, easing: 'cubic-bezier(.34,1.56,.64,1)', fill: 'backwards' });
    timers.push(window.setTimeout(() => skipBtn.remove(), 1300));
  };

  return {
    el,
    onShow: () => {
      playMusic('menu');
      requestAnimationFrame(() => { st.layout(); fitHero(); });
      timers.push(window.setTimeout(fitHero, 450));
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
  // Stars (compact)
  const labels = ['Complete', `Above ${Math.round(m.hpStarThreshold * 100)}% HP`, m.skill.text];
  card.append(h('div', { class: 'vs-sec vc-stars vs-stars' }, ...summary.stars.map((on, i) =>
    h('div', { class: 'vc-star' + (on ? ' on' : ''), title: labels[i] }, svg(ICONS.star, 'star' + (on ? ' on' : '')), h('small', null, labels[i])))));
  // short screens hide the per-star labels; the missed condition still reads as one line
  const missed = labels.filter((_, i) => !summary.stars[i]);
  if (missed.length) card.append(h('div', { class: 'vs-sec vs-missed' }, h('small', null, 'Missed'), h('span', null, missed.join(' • '))));

  const records = fightRecords(params, true);
  if (records.length) card.append(h('div', { class: 'vs-sec vs-records' }, ...records.map((t, i) => h('span', { class: 'vs-record', style: `animation-delay:${600 + i * 160}ms` }, svg(ICONS.star, 'ico'), t))));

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
    else loot.push(h('div', { class: 'vs-line tokens' }, h('i', { class: 'coin' }), h('span', null, h('small', null, 'Chapter bounty'), h('b', { class: 'num fx-num', 'data-n': String(e.amount) }, `+${e.amount} tokens`))));
  }
  if (showcase) card.append(h('div', { class: 'vs-sec vs-show' }, revealBlock('skin', showcase.id, 120)));
  if (loot.length) card.append(h('div', { class: 'vs-sec vs-loot scroll-x' }, ...loot));

  // Weapon mastery of the weapon that won (+ any duplicate mastery from this clear)
  const wid = String(params.weapon ?? s.loadout.weapon);
  const w = getWeapon(wid);
  const aw = summary.mastery && summary.mastery.weaponId === wid && s.ownedWeapons.includes(wid) ? summary.mastery : null;
  if (w && aw) {
    // Mastery ranks: crest, XP bar with count-up, bonus lines and the rank-up moment (see ui/mastery.ts)
    const blockM = victoryMasteryBlock(aw, masteryStatus(s, wid));
    card.append(blockM.el);
    if (aw.rankAfter > aw.rankBefore) { card.dataset.rankup = wid; card.dataset.rankFrom = String(aw.rankBefore); card.dataset.rankTo = String(aw.rankAfter); }
    (card as HTMLElement & { mstPlay?: (t: number[]) => void }).mstPlay = blockM.play;
  } else if (w) {
    const mi = masteryInfo(s, wid);
    const max = MASTERY_THRESHOLDS[MASTERY_THRESHOLDS.length - 1];
    const dupGain = fixed.filter((r) => r.id === wid).reduce((n, r) => n + r.masteryGain, 0);
    // Mastery this win earned (core `masteryGain`, for the equipped weapon); duplicates from a first clear add to it.
    const sg = summary.masteryWeapon === wid || summary.masteryWeapon === null ? summary.masteryGain : 0;
    const gain = (sg > 0 ? sg : 0) + dupGain;
    const before = Math.max(0, mi.points - gain);
    const lvlUp = summary.masteryLevelUp && summary.masteryWeapon === wid;
    card.append(h('div', { class: 'vs-sec vs-row vs-mastery', 'data-levelup': lvlUp ? `${w.name} · Level ${mi.level}` : null }, h('small', null, 'Mastery'), h('b', null, w.name),
      h('span', { class: 'ps-bar' }, h('i', { style: { width: `${Math.min(100, (before / max) * 100)}%` } }),
        gain ? h('i', { class: 'gain', style: { left: `${Math.min(100, (before / max) * 100)}%`, width: `${Math.min(100, (gain / max) * 100)}%` } }) : null),
      h('span', { class: 'num' }, mi.mastered ? 'Mastered' : `Lv ${mi.level}${gain ? ` +${gain}` : ''}${summary.masteryLevelUp && summary.masteryWeapon === wid ? ' Level up!' : ''}`)));
  }

  // Contract progress this mission added (chapter tasks), else the nearest one
  const before = (params.contractsBefore ?? {}) as Record<string, number>;
  const rows = contractRows(contractsForChapter(s, m.chapter), before);
  const shown = rows.map((r) => r.view);
  for (const { view: v, have, added } of rows) {
    const row = h('div', { class: 'vs-sec vs-row contract' + (v.status === 'complete' ? ' ready' : '') }, h('small', null, 'Contract'), h('b', null, v.def.title),
      h('span', { class: 'ps-bar' }, h('i', { style: { width: `${(have / v.target) * 100}%` } })));
    if (v.status === 'complete') {
      // Finished contracts are claimed right here (same claim as the Journal).
      const claim: HTMLButtonElement = h('button', { class: 'vs-claim', type: 'button' }, `Claim ${rewardLabel(s, v.def.reward)}`);
      claim.addEventListener('click', () => {
        const tokensBefore = store.save.tokens;
        const r = claimContract(store.save, v.def.id);
        if (!r.ok) return;
        store.set(r.save); sfx('claim'); buzz([14, 22, 26]);
        squash(claim);
        confetti(claim, { count: 22 }); rewardBurst(claim, { rarity: 'gold', count: 12 });
        gainTokens(claim, tokensBefore, store.save.tokens);
        window.setTimeout(() => {
          claim.replaceWith(h('span', { class: 'num vs-claimed' }, checkBadge('vs-check'), 'Claimed'));
          row.classList.remove('ready');
        }, store.reduced ? 0 : 260);
      });
      row.append(claim);
    } else row.append(h('span', { class: 'num' }, `${have}/${v.target}${added > 0 ? ` (+${added})` : ''}`));
    card.append(row);
  }

  // Next goal: the short-term goal of the shared pursuit tiers
  // (when the short goal is a contract already listed above, the chapter goal is the useful next step)
  const tiers = pursuitTiers(s);
  const g = shown.some((v) => v.def.title === tiers.short.title) ? tiers.chapter : tiers.short;
  const ratio = g.progress[1] > 0 ? g.progress[0] / g.progress[1] : 0;
  const almost = ratio >= 0.6 && ratio < 1;
  const next = h('button', { class: 'vs-sec vs-next' + (almost ? ' almost' : ''), type: 'button', 'aria-label': `${almost ? 'Almost there' : 'Next goal'}: ${g.title}` }, h('small', null, almost ? 'Almost there!' : 'Next goal'), h('b', null, g.title),
    h('span', { class: 'num' }, `${g.progress[0]}/${g.progress[1]}`));
  next.addEventListener('click', () => { sfx('tap'); const act = g.action; if (act) app.push(act.route, act.params ?? {}); else app.push('journal', { tab: 'pursuit' }); });
  card.append(next);
  return card;
}

// ---------------------------------------------------------------- Reveal
/** Beat held on the landed card (rarity burst) before the result screen takes over. */
const HOLD_MS: Record<Rarity, number> = { common: 420, rare: 560, epic: 820, legendary: 1500 };
/** Idle time before an untouched chest opens by itself (so nothing blocks a passive player). */
const AUTO_OPEN_MS = 4500;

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
  // The title never names the item: the reveal is the surprise.
  const top = h('div', { class: 'rw-top' }, ribbon('Victory Chest'));
  const arena = h('div', { class: `rvl-stage r-${out.rarity}` });
  const glow = h('div', { class: 'rvl-glow' });
  const burstRays = rays('rv-rays');
  const chestImg = h('img', { src: img('chest_closed'), alt: '' });
  burstRays.classList.add('idle');
  // Light burst on the latch (before the lid lifts), drifting motes and a pulsing prompt keep the wait alive.
  const lightBurst = h('i', { class: 'rvl-burst', 'aria-hidden': 'true' });
  const chestBtn = h('button', { class: 'rvl-chest', type: 'button', 'aria-label': 'Open the chest' }, burstRays, chestImg, lightBurst);
  const motes = h('div', { class: 'rvl-motes', 'aria-hidden': 'true' },
    ...Array.from({ length: 18 }, (_, i) => h('i', { style: `left:${(i * 37 + 11) % 96}%;--dur:${(5 + (i * 7) % 5).toFixed(1)}s;--del:${(-((i * 13) % 9)).toFixed(1)}s;--sz:${3 + (i * 5) % 5}px;--dx:${((i % 5) - 2) * 9}px` })));
  const prompt = h('div', { class: 'rvl-prompt', 'aria-hidden': 'true' }, h('span', null, 'Tap to open'));
  const reelWrap = h('div', { class: 'rvl-reel' });
  const pointer = h('div', { class: 'rv-pointer' });
  const track = h('div', { class: 'rv-track' });
  reelWrap.append(track, pointer);
  const ring = h('i', { class: 'rvl-ring' });
  const flash = h('i', { class: 'rvl-flash' });
  const skip = h('button', { class: 'rvl-skip', type: 'button', 'aria-label': 'Skip to the result' }, 'Skip');
  const oddsBtn = odds && !odds.tutorial ? iconBtn('info', 'Chest odds', () => oddsModal(odds!), 'sm rv-odds') : null;
  arena.append(glow, motes, chestBtn, prompt, reelWrap, ring, flash);
  el.append(st.el, h('div', { class: 'rw-veil' }), top, arena, skip);
  if (oddsBtn) el.append(oddsBtn);

  let done = false;
  let opened = false;
  let raf = 0;
  let reel: Animation | null = null;
  let timers: number[] = [];
  const later = (fn: () => void, ms: number) => { timers.push(window.setTimeout(fn, ms)); };

  const finish = () => {
    if (done) return;
    done = true;
    cancelAnimationFrame(raf);
    reel?.cancel();
    timers.forEach(clearTimeout); timers = [];
    store.set(acknowledgeReveal(store.save));
    showResult(el, out, st);
  };
  skip.addEventListener('click', () => { sfx('tap'); finish(); });

  /** Moment of truth: a rarity-coloured ring and flash, a small screen shake for Epic+, then a short hold. */
  const land = () => {
    sfx('reveal');
    buzz(out.rarity === 'legendary' ? 60 : out.rarity === 'epic' ? 45 : 30);
    if (!store.reduced) {
      // Rarity-scaled burst (confetti from Epic, flash + rays on Legendary) and a slow push-in during the hold.
      rewardBurst(chestBtn, { rarity: out.rarity, sound: false });
      if (out.rarity === 'legendary') arena.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.07)' }], { duration: HOLD_MS.legendary, easing: 'cubic-bezier(.2,.6,.3,1)', fill: 'forwards' });
      ring.animate([{ transform: 'translate(-50%, -50%) scale(.2)', opacity: 0.95 }, { transform: 'translate(-50%, -50%) scale(2.4)', opacity: 0 }], { duration: 700, easing: 'cubic-bezier(.15,.7,.3,1)' });
      flash.animate([{ opacity: 0 }, { opacity: out.rarity === 'common' ? 0.35 : 0.6, offset: 0.18 }, { opacity: 0 }], { duration: 420, easing: 'ease-out' });
      if (out.rarity === 'epic' || out.rarity === 'legendary') {
        arena.animate([{ transform: 'translate(0,0)' }, { transform: 'translate(-5px, 3px)' }, { transform: 'translate(5px, -3px)' }, { transform: 'translate(-3px, -2px)' }, { transform: 'translate(2px, 2px)' }, { transform: 'translate(0,0)' }], { duration: 300 });
      }
    }
    later(finish, store.reduced ? 350 : HOLD_MS[out.rarity]);
  };

  /** Lid opens: flash, the chest steps back, then the reel (or the direct rise) takes the stage. */
  const unlock = () => {
    chestImg.src = img('chest_open');
    burstRays.classList.add('on');
    sfx('chestOpen'); buzz(25);
    if (store.reduced) { later(land, 200); return; }
    flash.animate([{ opacity: 0 }, { opacity: 0.45, offset: 0.2 }, { opacity: 0 }], { duration: 360 });
    chestBtn.animate([{ transform: 'none' }, { transform: 'translateY(-11vh) scale(.56)' }], { duration: 380, easing: 'cubic-bezier(.3,.8,.3,1)', fill: 'forwards' });
    prompt.style.opacity = '0';
    if (out.tutorial || quickDup) {
      // Direct reveal: the tutorial chest (§16, no simulated selection) and repeated duplicates (shortened).
      const rise = h('div', { class: 'rvl-rise r-' + out.rarity }, itemArt(out.itemId, 180));
      arena.append(rise);
      later(() => {
        sfx('glint');
        rise.animate([{ transform: 'translate(-50%, 40%) scale(.3)', opacity: 0 }, { transform: 'translate(-50%, -30%) scale(1.12)', opacity: 1, offset: 0.7 }, { transform: 'translate(-50%, -30%) scale(1)', opacity: 1 }],
          { duration: 760, easing: 'cubic-bezier(.2,.8,.25,1)', fill: 'forwards' }).onfinish = land;
      }, 300);
      return;
    }
    later(() => {
      reelWrap.classList.add('on');
      reel = runReel(track, pointer, reelWrap, cards, out, {
        onTick: () => sfx('tick'),
        setRaf: (r) => { raf = r; },
        duplicate: out.duplicate,
        onSettle: () => { land(); },
      });
    }, 220);
  };

  /** Tap (or the idle timer) opens the chest: latch, anticipation shake that builds, then the lid. */
  const open = () => {
    if (opened || done) return;
    opened = true;
    chestBtn.disabled = true;
    prompt.classList.add('gone');
    sfx('latch'); buzz(15);
    if (store.reduced) { later(unlock, 120); return; }
    chestImg.animate([
      { transform: 'rotate(0) scale(1)' }, { transform: 'rotate(-3deg) scale(1.03)' }, { transform: 'rotate(3.5deg) scale(1.05)' }, { transform: 'rotate(-4deg) scale(1.07)' },
      { transform: 'rotate(4.5deg) scale(1.09)' }, { transform: 'rotate(-2deg) scale(1.12)' }, { transform: 'rotate(0) scale(1.1)' },
    ], { duration: 560, easing: 'ease-in-out' });
    later(() => buzz(20), 260);
    later(() => { burstRays.classList.add('on'); lightBurst.animate([{ opacity: 0, transform: 'scale(.35)' }, { opacity: 1, transform: 'scale(1.25)', offset: 0.4 }, { opacity: 0, transform: 'scale(2.1)' }], { duration: 480, easing: 'ease-out' }); }, 330);
    later(unlock, 560);
  };
  chestBtn.addEventListener('click', () => { unlockAudio(); open(); });

  // Reel cards are built in small idle chunks while the player looks at the chest, never inside the tap handler.
  let cards: HTMLElement[] = [];
  const buildCards = () => {
    let i = 0;
    const chunk = () => {
      if (done) return;
      const end = Math.min(strip.length, i + 8);
      for (; i < end; i++) cards.push(reelCard(strip[i]));
      if (i < strip.length) later(chunk, 0);
      else track.replaceChildren(...cards);
    };
    chunk();
  };

  const onResize = () => st.layout();
  return {
    el,
    onShow: () => {
      requestAnimationFrame(() => st.layout());
      window.addEventListener('resize', onResize);
      sfx('whoosh');
      if (!store.reduced) {
        chestBtn.animate([{ transform: 'translateY(-40px) scale(.7)', opacity: 0 }, { transform: 'translateY(6px) scale(1.04)', opacity: 1, offset: 0.7 }, { transform: 'none', opacity: 1 }], { duration: 480, easing: 'ease-out' });
      }
      later(buildCards, 60);
      later(() => chestBtn.classList.add('ready'), 500);
      later(open, AUTO_OPEN_MS);
    },
    onHide: () => window.removeEventListener('resize', onResize),
    onDestroy: () => { cancelAnimationFrame(raf); reel?.cancel(); timers.forEach(clearTimeout); },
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

/**
 * The reel is ONE Web Animation on the track's transform (constant speed, then a quadratic ease-out that
 * continues at the same speed), so nothing forces layout while it runs. Tick sounds come from the same
 * closed-form position, read from the animation clock.
 */
function runReel(track: HTMLElement, pointer: HTMLElement, wrap: HTMLElement, cards: HTMLElement[], out: ChestOutcome,
  o: { onTick: () => void; onSettle: () => void; setRaf: (r: number) => void; duplicate: boolean }): Animation {
  if (track.firstChild !== cards[0]) track.replaceChildren(...cards);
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
  const tA = o.duplicate ? 800 : 1400, tB = o.duplicate ? 1400 : 2200;
  const v = D / (tA + (tB - tA) / 2);
  const xA = startX - v * tA;
  const posAt = (t: number) => {
    if (t <= tA) return startX - v * t;
    const u = Math.min(1, (t - tA) / (tB - tA));
    return xA - v * (tB - tA) * (u - u * u / 2);
  };
  const a = track.animate([
    { transform: `translateX(${startX}px)`, easing: 'linear' },
    { transform: `translateX(${xA}px)`, offset: tA / tB, easing: 'cubic-bezier(.25,.46,.45,.94)' },
    { transform: `translateX(${endX}px)` },
  ], { duration: tB, fill: 'forwards' });
  let lastIdx = 2;
  const frame = () => {
    const t = Math.min(Number(a.currentTime ?? 0), tB);
    const idx = Math.floor((W / 2 - posAt(t) + gap / 2) / pitch);
    if (idx !== lastIdx) {
      lastIdx = idx;
      o.onTick();
      pointer.animate([{ transform: 'rotate(-14deg) translateY(2px)' }, { transform: 'none' }], { duration: 120, easing: 'ease-out' });
    }
    if (a.playState === 'running') o.setRaf(requestAnimationFrame(frame));
  };
  o.setRaf(requestAnimationFrame(frame));
  a.onfinish = () => {
    const win = cards[TARGET];
    win.classList.add('win');
    win.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.16)' }], { duration: 420, easing: 'cubic-bezier(.34,1.56,.64,1)', fill: 'forwards' });
    cards.forEach((c, i) => { if (i !== TARGET) c.animate([{ opacity: 1 }, { opacity: 0.25 }], { duration: 360, fill: 'forwards' }); });
    o.onSettle();
  };
  return a;
}

// ---------------------------------------------------------------- Item result
/** Short trait line for the result chip: the weapon family's one-line ability (the long rules text lives in Details). */
const traitOf = (w: { family: string }) => FAMILY_SHORT[w.family as keyof typeof FAMILY_SHORT] ?? '';

function showResult(el: HTMLElement, out: ChestOutcome, st: { el: HTMLElement; layout: () => void }): void {
  const id = out.itemId;
  const kind = itemKind(id) ?? 'weapon';
  const w = kind === 'weapon' ? getWeapon(id) : undefined;
  const sk = kind === 'skin' ? getSkin(id) : undefined;
  const s = store.save;
  const lo = s.loadout;
  const cur = w ? getWeapon(lo.weapon) : undefined;
  const fmt = (v: number) => v.toFixed(1).replace(/\.0$/, '');
  const a0 = w && cur ? weaponAttack(s, cur.id) : 0;
  const a1 = w ? weaponAttack(s, w.id) : 0;
  // A lower-ATK weapon is a sidegrade (a different trade-off), shown neutrally with its trait, never as a loss.
  const sidegrade = !!(w && cur && !out.duplicate && cur.id !== w.id && a1 < a0);
  const view = h('div', { class: 'rsl-view' });

  const tagRow = h('div', { class: 'rsl-tags' }, rarityTag(out.rarity),
    out.duplicate ? h('span', { class: 'rs-dup' }, 'Duplicate') : sidegrade ? h('span', { class: 'rsl-side' }, 'Sidegrade') : h('span', { class: 'rs-new' }, 'New!'));
  const artSize = Math.round(Math.min(260, Math.max(140, (el.clientHeight || 700) * 0.3)));
  const art = h('div', { class: `rsl-art r-${out.rarity}` }, rays('rs-rays on'), itemArt(id, artSize, { diagonal: kind === 'weapon' }));
  const name = h('h1', { class: 'rsl-name display' }, itemName(id));

  // ONE key chip: the weapon's trait (highlighted on a sidegrade), the mastery gain on a duplicate, or the skin's hero.
  let chip: HTMLElement;
  if (out.duplicate) {
    chip = h('div', { class: 'rsl-chip' }, h('b', { class: 'num' }, out.masteryGain ? `+${out.masteryGain} mastery` : 'Mastered'),
      out.tokenGain ? h('span', null, h('i', { class: 'coin' }), `+${out.tokenGain} tokens`) : h('span', null, 'Already in your collection'));
  } else if (w) {
    chip = h('div', { class: 'rsl-chip' + (sidegrade ? ' side' : '') }, h('b', { class: 'num' }, `ATK ${fmt(a1)}`), h('span', null, traitOf(w)));
  } else if (sk) {
    chip = h('div', { class: 'rsl-chip' }, h('b', null, `${getHero(sk.hero)?.name ?? 'Hero'} skin`), h('span', null, 'Added to your wardrobe'));
  } else {
    chip = h('div', { class: 'rsl-chip' }, h('span', null, 'Added to your collection'));
  }

  // ---- Details (behind an expander): rules text, equipped comparison, progress, goal, practice ----
  const details = h('div', { class: 'rsl-details' });
  if (w) {
    details.append(h('div', { class: 'rs-perk' }, svg(ICONS.swords, 'ico'), h('span', null, h('small', null, `${familyLabel(w.family)} • ATK ${fmt(w.baseAttack)}`), w.description)));
  } else if (sk) {
    details.append(h('div', { class: 'rs-perk' }, svg(ICONS.heroes, 'ico'), h('span', null, h('small', null, `${getHero(sk.hero)?.name ?? ''} skin`), 'Wear it from Heroes, then Skins.')));
  }
  if (w && cur && lo.weapon !== w.id) {
    details.append(h('div', { class: 'rs-compare', 'aria-label': 'Compared with your equipped weapon' },
      h('div', null, h('small', null, 'Equipped'), h('b', null, cur.name), h('span', { class: 'num' }, `ATK ${fmt(a0)}`), h('em', null, FAMILY_SHORT[cur.family])),
      h('div', { class: 'rs-cmp-arrow', 'aria-hidden': 'true' }, '›'),
      h('div', null, h('small', null, out.duplicate ? 'This weapon' : 'New'), h('b', null, w.name),
        h('span', { class: 'num' + (a1 > a0 ? ' up' : '') }, `ATK ${fmt(a1)}${a1 > a0 ? ` (+${fmt(a1 - a0)})` : ''}`),
        h('em', null, w.family === cur.family ? 'Same family ability' : FAMILY_SHORT[w.family]))));
  }
  if (out.duplicate && w) {
    const mi = masteryInfo(s, w.id);
    const before = mi.points - out.masteryGain;
    const max = MASTERY_THRESHOLDS[MASTERY_THRESHOLDS.length - 1];
    details.append(h('div', { class: 'rs-progress' },
      h('div', { class: 'rs-row' }, h('b', null, out.masteryGain ? `+${out.masteryGain} mastery` : 'Mastered'), h('span', { class: 'num' }, `${mi.points}/${max}`)),
      h('div', { class: 'rs-bar' }, h('i', { style: { width: `${(before / max) * 100}%` } }), h('i', { class: 'gain', style: { left: `${(before / max) * 100}%`, width: `${(out.masteryGain / max) * 100}%` } }),
        ...MASTERY_THRESHOLDS.map((t) => h('em', { style: { left: `${(t / max) * 100}%` } }))),
      h('div', { class: 'rs-row dim' }, h('span', null, mi.mastered ? 'Fully mastered' : `Level ${mi.level} • ATK ×${mi.multiplier.toFixed(2)}`))));
  } else if (w) {
    const owned = s.ownedWeapons.length;
    details.append(h('div', { class: 'rs-progress' }, h('div', { class: 'rs-row' }, h('b', null, 'Collection'), h('span', { class: 'num' }, `${owned} / ${WEAPONS.length} weapons`)),
      h('div', { class: 'rs-bar' }, h('i', { style: { width: `${(owned / WEAPONS.length) * 100}%` } }))));
  }
  if (!out.tutorial && out.guaranteed) details.prepend(h('div', { class: 'rs-row gold' }, h('b', null, 'Guaranteed Epic+ chest')));
  // Path to the selected pursuit (tokens toward its fixed price), or a prompt when this item completed it.
  try {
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
    details.append(pursuitRow);
  } catch { /* a malformed pursuit never blocks the result */ }
  if (w && !out.duplicate) details.append(button('Try weapon', 'plum sm', () => app.push('combat', { practice: w.id }), 'swords'));
  const more = h('button', { class: 'rsl-more', type: 'button', 'aria-expanded': 'false' }, h('span', null, 'Details'), svg(ICONS.back, 'ico chev'));
  more.addEventListener('click', () => {
    const open = !view.classList.contains('open');
    view.classList.toggle('open', open); more.setAttribute('aria-expanded', String(open)); sfx('tick');
    if (open) requestAnimationFrame(() => more.scrollIntoView({ block: 'start', behavior: store.reduced ? 'auto' : 'smooth' }));
  });

  // ---- actions: one primary, one secondary ----
  const actions = h('div', { class: 'rsl-actions' });
  const isEquipped = (w && lo.weapon === w.id) || (sk && lo.skin === sk.id);
  const remaining = store.save.chests.length;
  const openNext = () => app.replace('reveal', { chestId: store.save.chests[0].id });
  if (!out.duplicate && !isEquipped && (w || sk)) {
    actions.append(button('Equip and play', sidegrade ? 'big wide' : 'gold big wide glow', () => {
      const r = equipAndPlay(store.save, id);
      store.set(r.save);
      sfx('glint');
      app.reset('campaign');
      app.push('preview', { missionId: r.missionId });
    }));
    // Keep current: more chests wait -> open the next one; the last one -> straight to the next mission.
    actions.append(button(remaining ? `Keep current • Open next (${remaining})` : 'Keep current • Next mission', 'plum wide', () => { if (remaining) openNext(); else if (!goNextMission()) leaveReveal(); }));
  } else if (remaining) {
    actions.append(button(`Open next • ${remaining}`, 'gold big wide', () => openNext()));
    actions.append(button('Later', 'plum wide', () => leaveReveal()));
  } else {
    // The last chest is open: ONE MORE RUN is the primary (1 tap), the map is the quiet secondary.
    const nm = getMission(homeMission(store.save));
    actions.append(button(nm ? 'Next mission' : 'Continue', 'gold big wide glow', () => { if (!goNextMission()) leaveReveal(); }, nm ? 'swords' : undefined));
    if (nm) actions.append(button(revealFrom === 'home' ? 'Home' : 'Map', 'plum wide', () => leaveReveal()));
  }

  // A new skin shows the actual hero wearing it; weapons get the whole stage to themselves (no overlap).
  let preview: HTMLElement | null = null;
  const glint = sk ? h('i', { class: 'rv-glint', 'aria-hidden': 'true' }) : null;
  const drawRig = () => {
    if (!sk || !preview) return;
    const heroId = sk.hero;
    const weaponId = sk.hero !== lo.hero ? s.heroLoadouts?.[sk.hero]?.weapon ?? lo.weapon : lo.weapon;
    const r = buildRig({ hero: heroId, skin: sk.id, weapon: weaponId, family: getWeapon(weaponId)?.family, pose: 'battle', height: 200, breathe: true });
    const holder = h('div', { class: 'rs-rig-fit' }, r);
    preview.replaceChildren(holder);
    const W = preview.clientWidth, H = preview.clientHeight;
    if (!W || !H) return;
    // Fit the WHOLE figure (plume, raised weapon) inside the box: measure the rig's real bounds.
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
    if (glint) preview.append(glint);
  };
  if (sk) {
    preview = h('div', { class: 'rsl-hero' });
    art.classList.add('skin');
    art.replaceChildren(rays('rs-rays on'), preview);
  }

  view.append(tagRow, art, name, chip, actions, more, details);
  // Fade out the chest stage, bring in the result.
  el.querySelectorAll('.rvl-stage, .rvl-skip, .rv-odds, .rw-top').forEach((n) => n.remove());
  el.append(view);
  st.layout();
  drawRig();
  if (sk && !store.reduced) {
    // new skin: large silhouette reveal, then a material glint across the hero
    const fit = preview?.querySelector('.rs-rig-fit') as HTMLElement | null;
    if (fit) anim(fit, [{ filter: 'brightness(0) drop-shadow(0 0 12px rgba(255,230,160,.9))' }, { filter: 'brightness(0) drop-shadow(0 0 12px rgba(255,230,160,.9))', offset: 0.45 }, { filter: 'brightness(1)' }], { duration: 950, easing: 'ease-out' });
    if (glint) anim(glint, [{ transform: 'translateX(-140%) skewX(-18deg)', opacity: 0 }, { opacity: 1, offset: 0.2 }, { transform: 'translateX(140%) skewX(-18deg)', opacity: 0 }], { duration: 520, delay: 900, fill: 'backwards' });
    setTimeout(() => sfx('skin'), 900);
  }
  if (!store.reduced) {
    anim(art, [{ transform: 'scale(.55)', opacity: 0 }, { transform: 'scale(1.07)', opacity: 1, offset: 0.65 }, { transform: 'scale(1)', opacity: 1 }], { duration: 520, easing: 'ease-out' });
    [name, chip, actions, more].forEach((n, i) => anim(n, [{ transform: 'translateY(16px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 340, delay: 200 + i * 90, easing: 'ease-out', fill: 'backwards' }));
  }
  if (out.rarity === 'legendary' || out.rarity === 'epic') { if (!sidegrade) { sfx('fanfare'); buzz(40); } else sfx('glint'); } else sfx('glint');
}

// ---------------------------------------------------------------- Defeat
/**
 * Defeat: the enemy holds the field, the hero stands spent (dimmed idle pose, no kneel art exists), and the
 * actions read in one order: Retry (primary), Change loadout (secondary), quiet links (Practice, Home).
 */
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
  const rig = buildRig({ hero: lo.hero, skin: lo.skin, weapon: lo.weapon, family: getWeapon(lo.weapon)?.family, pose: 'idle', height: 260 });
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
  // The enemy that beat you (by id when known, else by name within this mission).
  const foeDef = m?.encounters.find((e) => e.enemy.name === enemy)?.enemy ?? (m ? m.encounters[Math.min(ae?.encounterIndex ?? 0, m.encounters.length - 1)]?.enemy : undefined);
  const foe = foeDef ? h('img', { class: 'df-foe', src: img(enemyArtKey(foeDef.id)), alt: foeDef.name }) : null;
  // Retry mercy (boss / elite): shown only when core provides it.
  const mercy = mercyFor(missionId);
  const records = fightRecords(params, false);
  const cheer = records[0] ?? (canRetry ? 'So close. One more run.' : 'Every run teaches you something.');

  const retryBtn = canRetry ? button('Retry', 'gold big wide glow', () => app.replace('combat', { retry: true })) : null;
  const loadoutBtn = button('Change loadout', retryBtn ? 'plum wide' : 'gold wide glow', () => { abandon(); app.reset('campaign'); app.push('preview', { missionId }); });
  el.append(st.el, h('div', { class: 'rw-veil dark' }), h('div', { class: 'df-vignette' }),
    h('div', { class: 'rw-top' }, h('div', { class: 'ribbon-wrap' }, h('h1', { class: 'ribbon defeat' }, 'Defeat')),
      m ? h('span', { class: 'df-where' }, `${m.chapter}-${m.index} ${m.name}${m.encounters.length > 1 && ae ? ` • Fight ${ae.encounterIndex + 1}/${m.encounters.length}` : ''}`) : null),
    h('div', { class: 'df-scene' }, rig, foe),
    h('div', { class: 'panel df-panel' },
      h('h2', null, title),
      h('p', null, why),
      mercy > 0 ? h('p', { class: 'df-mercy' }, h('b', null, 'Mercy:'), ` enemy -${Math.round(mercy)}% HP next try`) : null,
      h('p', { class: 'df-tip' }, tip),
      h('p', { class: 'df-cheer' + (records.length ? ' record' : '') }, cheer)),
    h('div', { class: 'df-actions' },
      retryBtn, loadoutBtn,
      h('div', { class: 'df-links' },
        practiceWeapon ? h('button', { class: 'link-btn', type: 'button', onclick: () => { sfx('tap'); app.push('combat', { practice: practiceWeapon.id }); } }, `Practice ${practiceWeapon.name}`) : null,
        h('button', { class: 'link-btn', type: 'button', onclick: () => { sfx('tap'); abandon(); app.reset('home'); } }, 'Home'))));

  // Keep the hero (smaller than the victor) inside its scene so the actions fit on short screens.
  const scene = el.querySelector<HTMLElement>('.df-scene')!;
  const fitAll = () => {
    fitFigure(rig, scene, 0.8);
    if (foe) foe.style.height = `${Math.round(Math.max(60, scene.clientHeight * 0.92))}px`;
  };
  const onResize = () => { st.layout(); fitAll(); };
  const later: number[] = [];
  return {
    el,
    onShow: () => {
      playMusic('menu');
      requestAnimationFrame(() => { st.layout(); fitAll(); });
      later.push(window.setTimeout(fitAll, 450));
      window.addEventListener('resize', onResize);
      if (!store.reduced) {
        anim(rig, [{ transform: 'translateY(-6px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 420, easing: 'ease-out', fill: 'backwards' });
        if (foe) anim(foe, [{ transform: 'translateX(24px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 480, delay: 120, easing: 'ease-out', fill: 'backwards' });
      }
    },
    onHide: () => { window.removeEventListener('resize', onResize); later.forEach(clearTimeout); },
    onBack: () => { abandon(); app.reset('home'); return true; },
  };
});

export { starRow };
