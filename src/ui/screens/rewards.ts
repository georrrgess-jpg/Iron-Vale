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
import { button, iconBtn, itemArt, rarityTag, familyLabel, ribbon, stage, starRow, enemyArtKey, rewardBurst, confetti, gainTokens, countUp, squash, checkBadge, fillBar } from '../components';
import { buildRig } from '../rig';
import { battleBgKey, mercyFor } from './preview';
import { getMission, chapterOf, CHAPTERS } from '../../core/content/campaign';
import { getWeapon, getSkin, getHero, getCrest, itemName, itemRarity, itemKind, WEAPONS } from '../../core/content/items';
import { computeOdds, isVault, openChest, acknowledgeReveal, MASTERY_THRESHOLDS, PITY_LIMIT, MYTHIC_PITY_LIMIT, type ChestOdds } from '../../core/chest';
import { createUnbox, artDecor, rarityBanner, type UnboxCtl, type UnboxExtra, type ResultParts } from '../unbox';
import { chestEl, chestTierOf, warmChest, CHEST_NAME, type ChestTier } from '../chest_art';
import { runeArt } from '../rune_art';
import { getRune, shownWeaponPower } from '../../core/runes';
import { runeRow } from '../rune_flow';
import { openSheet } from '../sheet';
import { autoSocket, forgeOpen, loadoutPower } from '../../core/runes';
import { setVaultOddsOpener } from '../vault_card';
import { victoryMasteryBlock, rankUpMoment, rewardChips as rankChips } from '../mastery';
import { createXpTally, type XpTally } from '../xp_tally';
import { celebrateXp, levelUpBusy } from '../levelup';
import { masteryStatus, rewardForRank, rankName, claimWeaponReward } from '../../core/mastery';
import { currentChestChapter } from '../../core/progression';
import { equip, equipAndPlay, failMission, masteryInfo, pursuitInfo, weaponAttack, homeMission, type CompletionSummary } from '../../core/progression';
import { contractsForChapter, claimContract, rewardLabel } from '../../core/contracts';
import { pursuitTiers } from '../core_adapters';
import { orderLoot, contractRows } from '../battle_fx';
import { FAMILY_SHORT } from '../components';
import { attackCauseLine, defeatDamageTip, guardTip } from '../defeat_copy';
import { fightRecords } from '../retention';
import { whatsNext } from '../goals';
import { featVictoryRow } from '../feats';
import { itemTile, rewardChip, rewardIcon, rewardIcon as kitIcon, rarityFrame, rarityGem, flipIn, flyToCounter, fmtGain, fmtAtk, rarityRank, chestArt } from '../itemkit';
import { pityLine as pityStatus } from '../../core/goals';
import { bestStrikeLine } from '../../core/damage_explain';
import type { ChestOutcome, Rarity, TimingGrade } from '../../core/types';
import type { XpSummary } from '../../core/level';

const RARITY_LABEL: Record<Rarity, string> = { common: 'Common', rare: 'Rare', epic: 'Epic', legendary: 'Legendary', mythic: 'Mythic' };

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
    h('div', { class: `odds-row ik-odds r-${it.rarity}` }, kitIcon({ kind: 'item', id: it.id }, 40), h('span', { class: 'n' }, itemName(it.id), it.kind === 'skin' ? h('small', null, ' skin') : null), h('b', { class: 'num' }, pct(it.chance))));
  // Every tier is disclosed, Mythic included (0% when this chest cannot drop one, with where Mythics come from).
  // An Aurora Vault never rolls Common, so its four tiers are Rare..Mythic.
  const vault = !!odds.vault;
  const shown = (['common', 'rare', 'epic', 'legendary', 'mythic'] as Rarity[]).filter((r) => !(vault && r === 'common'));
  const tiers = shown.map((r) => h('div', { class: `odds-tier r-${r}${(odds.rarity[r] ?? 0) > 0 ? '' : ' zero'}` }, h('span', { class: 'ik-ot' }, rarityGem(r), RARITY_LABEL[r]), h('b', { class: 'num' }, pct(odds.rarity[r] ?? 0))));
  const mythicNote = vault || odds.tutorial ? null
    : h('p', { class: 'odds-mythic r-mythic' }, rarityGem('mythic'), h('span', null, h('b', null, 'Mythic: mostly from Aurora Vaults. '),
      (odds.rarity.mythic ?? 0) > 0 ? 'A rare sliver can drop here too.' : 'Not in this chest\'s pool yet.', ' Vaults come from boss first clears and Warden levels 20, 40 and 60.'));
  const pity = odds.tutorial
    ? 'Tutorial chest: a guaranteed new weapon. It does not change the Epic+ counter.'
    : vault
      ? odds.guaranteedDraw ? 'This Aurora Vault is a guaranteed Mythic.' : `Aurora Vault: never Common. A Mythic is guaranteed within ${odds.pityLimit} vaults • ${odds.pity}/${odds.pityLimit - 1} without one.`
      : odds.guaranteedDraw
        ? 'This chest is a guaranteed Epic or better.'
        : `Epic or better guaranteed within ${odds.pityLimit} chests • ${odds.pity}/${odds.pityLimit - 1} without one.`;
  openModal(h('div', { class: `panel odds-panel${vault ? ' odds-vault' : ''}` },
    ribbon(vault ? 'Vault odds' : 'Chest odds', true),
    h('div', { class: `odds-tiers n${tiers.length}` }, ...tiers),
    mythicNote,
    odds.tutorial ? h('p', { class: 'odds-note' }, pity) : h('div', { class: 'ik-pity', role: 'img', 'aria-label': pity },
      chestArt(vault ? 'vault' : odds.guaranteedDraw ? 'epic' : 'victory', 40),
      h('span', { class: 'ik-pity-t' }, h('small', null, odds.guaranteedDraw ? 'Guaranteed' : vault ? 'Mythic guarantee' : 'Epic+ guarantee'), h('b', null, odds.guaranteedDraw ? (vault ? 'Mythic inside' : 'Epic or better inside') : `${Math.max(1, odds.pityLimit - odds.pity)} ${vault ? 'vault' : 'chest'}${odds.pityLimit - odds.pity === 1 ? '' : 's'} at most`),
        h('span', { class: 'ik-pity-bar', 'aria-hidden': 'true' }, ...Array.from({ length: odds.pityLimit }, (_, i) => h('i', { class: i < odds.pity ? 'on' : i === odds.pityLimit - 1 ? 'goal' : '' }))))),
    h('div', { class: 'odds-list scroll-y' }, ...rows),
    h('p', { class: 'odds-note dim' }, 'Items within a tier are equally likely. Owned skins are excluded; duplicate weapons convert into mastery.'),
    button('Close', 'plum wide', () => closeModal())));
}

setVaultOddsOpener(oddsModal);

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
/** Records ("New best streak!") are celebrated only once there is a real history to beat: 10+ missions cleared. */
const RECORDS_AFTER = 10;
function shownRecords(params: Record<string, unknown> | undefined, won: boolean): string[] {
  const r = fightRecords(params, won);   // always recorded (bests keep counting); only the celebration waits
  const cleared = Object.values(store.save.progress ?? {}).filter((p) => p?.cleared).length;
  return cleared >= RECORDS_AFTER ? r : [];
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
  if (r.kind === 'vault') return h('div', { class: 'vs-line chest r-mythic' }, chestEl('vault', 40), h('span', null, h('small', null, 'Aurora Vault'), h('b', null, 'Premium chest')));
  if (r.kind === 'chest') return h('div', { class: 'vs-line chest' }, chestEl('victory', 40), h('span', null, h('small', null, 'Victory Chest'), h('b', null, r.chapter ? `${CHAPTERS[r.chapter - 1]?.region ?? 'Chapter'} chest` : 'Chest')));
  if (r.kind === 'tokens') return h('div', { class: 'vs-line tokens' }, h('i', { class: 'coin' }), h('span', null, h('small', null, 'Tokens'), h('b', { class: 'num' }, `+${r.amount ?? 0}`)));
  return h('div', { class: 'vs-line' }, h('span', null, h('b', null, r.id ?? r.kind)));
}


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
  // A chosen chest (the Aurora Vault card passes its id) wins; from Home the premium vault opens first.
  const picked = typeof params?.chestId === 'string' ? s.chests.find((c) => c.id === params.chestId) : undefined;
  const chest = picked ?? (summary?.chestId ? s.chests.find((c) => c.id === summary.chestId) : (chestOnly && s.chests.find((c) => c.kind === 'vault')) || s.chests[0]);

  const el = h('div', { class: 'victory-screen' + (chestOnly ? '' : ' vs-grouped') });
  const st = stage(battleBgKey(chest?.chapter ?? chapter), 3 / 2);
  el.append(st.el, h('div', { class: 'rw-veil' }));

  const top = h('div', { class: 'rw-top' }, ribbon(chestOnly ? CHEST_NAME[chestTierOf(chest) === 'free' ? 'victory' : chestTierOf(chest)] : 'Victory'));
  const scene = h('div', { class: 'vc-scene' });
  const lo = s.loadout;
  const weapon = getWeapon(lo.weapon);
  const rig = buildRig({ hero: lo.hero, skin: lo.skin, weapon: lo.weapon, family: weapon?.family, pose: 'victory', height: 300, breathe: true });
  rig.classList.add('vc-hero');
  const chestTier: ChestTier = chestTierOf(chest, chest ? computeOdds(store.save, chest).guaranteedDraw : undefined);
  const chestImg = chestEl(chestTier, 0, 'vc-chest');
  if (chest) warmChest(chestTier);
  chestImg.removeAttribute('aria-hidden');
  chestImg.setAttribute('aria-label', CHEST_NAME[chestTier]);
  const chestWrap = h('div', { class: 'vc-chestwrap' }, chestImg);
  scene.append(rays('vc-rays'), rig);
  if (chest) scene.append(chestWrap);

  const actions = h('div', { class: 'vc-actions' });
  const openChest = () => { if (chest) app.replace('reveal', { chestId: chest.id, from: chestOnly ? 'home' : 'campaign' }); };
  const odds = chest ? computeOdds(store.save, chest) : null;
  const oddsHint = () => {
    return h('button', { class: 'vc-hint', type: 'button', 'aria-label': 'View chest odds', onclick: () => oddsModal(odds!) },
      chestArt(chestTierOf(chest, odds!.guaranteedDraw), 30),
      chest!.kind === 'vault' ? h('span', { class: 'ik-cta-t' }, h('b', null, 'Aurora Vault'), h('small', null, odds!.guaranteedDraw ? 'Mythic inside!' : 'Never Common • Mythic chance'))
      : chest!.tutorial || odds!.guaranteedDraw ? h('span', null, chest!.tutorial ? 'Guaranteed new weapon' : 'Epic or better inside!')
        : h('span', { class: 'ik-cta-t' }, h('b', null, 'Weapon or skin inside'), h('small', null, (() => { const l = (() => { try { return pityStatus(store.save).left; } catch { return 10; } })(); return l <= 1 ? 'Next one is Epic+' : `Epic+ within ${l}`; })())),
      h('i', { class: 'vc-odds' }, 'Odds'));
  };
  let card: HTMLElement | null = null;

  if (chestOnly || !m) {
    // Home chest pill: the chest offer alone (unchanged flow)
    const info = h('div', { class: 'vc-info' });
    if (chest) info.append(h('div', { class: 'vc-banner' }, h('span', null, chest.kind === 'vault' ? 'Aurora Vault' : `${CHAPTERS[chest.chapter - 1]?.region ?? 'Victory'} chest`)));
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
    const equipSolo = equipInCard?.tagName === 'BUTTON' ? equipInCard as HTMLButtonElement : null;
    if (equipInCard && !equipSolo) {
      const slot = h('div', { class: 'vs-sec vs-equip-row' }, equipInCard);
      const after = [...card.querySelectorAll('.vs-loot, .vs-show')].pop() ?? card.querySelector('.vs-xp');
      if (after) after.after(slot); else card.append(slot);
    }
    const parts = card as HTMLElement & VictoryParts;
    if (parts.starsEl) top.append(parts.starsEl);
    top.append(h('span', { class: 'df-where' }, `${m.chapter}-${m.index} ${m.name}`));
    if (parts.details?.length) {
      const claims = parts.details.filter((n) => n.querySelector('.vs-claim')).length;
      card.append(h('button', { class: 'link-btn vs-more', type: 'button', onclick: () => {
        sfx('tap'); skip();
        // a level gained by this win has its moment first; the sheet follows it
        void (tally?.finished ?? Promise.resolve()).then(() => {
          if (here() && !app.modalLayer && !levelUpBusy()) openSheet({ title: 'Fight details', sub: `${m.chapter}-${m.index} ${m.name}`, cls: 'vs-sheet', body: parts.details! });
        });
      } }, 'Details', claims ? h('i', { class: 'vs-more-n num', 'aria-label': `${claims} to claim` }, String(claims)) : null));
    }
    // A chest from THIS win that is still closed is the primary (gold) action; Next mission is the secondary then.
    // With no fresh chest, ONE MORE RUN is the primary. Two buttons at most: older chests wait in Home's one Rewards entry.
    const nextId = homeMission(store.save);
    const nm = getMission(nextId);
    const freshChest = !!(chest && summary?.chestId && chest.id === summary.chestId);
    const nextSub = nm ? h('span', { class: 'ik-cta-t' }, h('b', null, 'Next mission'), h('small', null, `${nm.chapter}-${nm.index} ${nm.name}`)) : 'Continue';
    /** The quiet second action: wear the new item (then it makes way for the usual one), else the usual one. */
    const second = (usual: HTMLElement): HTMLElement => {
      if (!equipSolo) return usual;
      equipSolo.classList.remove('sm'); equipSolo.classList.add('wide');
      equipSolo.addEventListener('click', () => window.setTimeout(() => { if (equipSolo.classList.contains('done') && equipSolo.isConnected) equipSolo.replaceWith(usual); }, 1100));
      return equipSolo;
    };
    if (chest && freshChest) {
      const count = store.save.chests.length;
      // Open chest: the chest's tier art, the count, and the pity line (what the next opening is working toward)
      const left = (() => { try { return pityStatus(store.save).left; } catch { return 10; } })();
      const pity = chest.kind === 'vault' ? 'Aurora Vault • Mythic chance' : chest.tutorial ? 'Guaranteed new weapon' : odds?.guaranteedDraw ? 'Epic or better inside!' : left <= 1 ? 'Next one is Epic+' : `Epic+ within ${left}`;
      const label = count > 1 ? `Open chest • ${count}` : 'Open chest';
      const openBtn = button(h('span', { class: 'ik-cta-t' }, h('b', null, label), h('small', null, pity)), 'gold big wide glow vs-open-chest ik-chestcta vs-open-primary', openChest);
      openBtn.prepend(chestArt(chestTierOf(chest, odds?.guaranteedDraw), 44));
      openBtn.setAttribute('aria-label', `Open chest${count > 1 ? `, ${count} waiting` : ''}. ${pity}`);
      const nextBtn = button(nm ? 'Next mission' : 'Continue', 'plum wide vs-next-sec', () => { goNextMission(); });
      if (nm) nextBtn.setAttribute('aria-label', `Next mission: ${nm.chapter}-${nm.index} ${nm.name}`);
      actions.append(openBtn, second(nextBtn));
      // the chest in the scene opens it too, and disclosed odds stay one tap away (beside the chest, never on its art)
      chestImg.addEventListener('click', () => { sfx('tap'); openChest(); });
      chestImg.setAttribute('role', 'button');
      scene.append(iconBtn('info', 'Chest odds', () => oddsModal(odds!), 'sm vs-odds-btn vs-odds-side'));
    } else {
      chestWrap.remove(); // an older chest is not part of this win's scene
      const nextBtn = button(nextSub, 'gold big wide glow ik-chestcta vs-next-main', () => { goNextMission(); });
      if (nm) nextBtn.setAttribute('aria-label', `Next mission: ${nm.chapter}-${nm.index} ${nm.name}`);
      actions.append(nextBtn, second(button('Map', 'plum wide vs-map', () => toCampaign())));
    }
    el.append(top, scene, card, actions);
  }

  const skipBtn = h('button', { class: 'link-btn vs-skip', type: 'button', 'aria-label': 'Skip to the summary' }, 'Tap to skip');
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
    tally?.skip();
    lootCard?.lootSkip?.();
    (card as (HTMLElement & { mstFinish?: () => void }) | null)?.mstFinish?.();
    card?.querySelectorAll<HTMLElement>('.vh-cell b').forEach((n) => { n.textContent = Number(n.dataset.n ?? 0).toLocaleString('en-US'); });
    // finish our WAAPI choreography at its final frame (CSS loops such as the chest bob keep running)
    el.getAnimations({ subtree: true }).forEach((a) => { if ((a as CSSAnimation).animationName === undefined) { try { a.finish(); } catch { a.cancel(); } } });
    skipBtn.remove();
  };
  skipBtn.addEventListener('click', () => { sfx('tap'); skip(); });
  // tap anywhere that is not a control: straight to the settled result
  el.addEventListener('pointerdown', (e) => { if (!(e.target as HTMLElement).closest('button, .vc-chest')) skip(); });

  const tally = (card as (HTMLElement & { xpTally?: XpTally }) | null)?.xpTally;
  const lootCard = card as (HTMLElement & { lootPlay?: () => Promise<void>; lootSkip?: () => void; lootMs?: number }) | null;
  const lootPlay = lootCard?.lootPlay;
  const lootMs = lootPlay && !store.reduced ? lootCard?.lootMs ?? 0 : 0;
  /**
   * The end-of-mission LEDGER: everything this win earned is settled on the card in one ordered pass, never as a pile of
   * overlays. Order: XP tally (small level-ups inline, a real level moment full-screen) -> loot flips -> mastery rank (inline
   * with its reward paid; a chest reward gets its one modal) -> done. Each step runs only while the player is still on this
   * victory screen and nothing else owns the screen; leaving (Open chest, Next mission, Map) drops what is left, so a chest
   * reveal is never interrupted. Unpaid rewards stay claimable (Mastery screen; levels replay on Home).
   */
  let alive = true;
  const here = () => alive && app.topName === 'victory' && el.isConnected;
  const idle = async () => { for (let i = 0; i < 60 && here() && (app.modalLayer || levelUpBusy()); i++) await wait(250); return here() && !app.modalLayer && !levelUpBusy(); };
  const afterTally = (fn: () => void | Promise<void>, gap = 350) => {
    const go = async () => { await wait(store.reduced ? 0 : gap); if (await idle()) await fn(); };
    if (!tally || tally.isDone()) { void go(); return; }
    void tally.finished.then(() => { if (here()) void go(); });
  };
  /** Mastery rank-up: inline on the card (reward paid at once) unless a rank pays a chest, which gets the rank-up modal. */
  const rankStep = (wid: string, from: number, to: number) => {
    const ups: number[] = [];
    for (let r = from + 1; r <= to; r++) ups.push(r);
    const block = card?.querySelector<HTMLElement>('.mst-vs');
    if (ups.some((r) => !!rewardForRank(r)?.chest) || !block) {
      return new Promise<void>((res) => rankUpMoment(wid, from, to, () => res(), { quiet: true }));
    }
    let tokens = 0, xpFirst: XpSummary | null = null, xpLast: XpSummary | null = null;
    const paid: number[] = [];
    for (const r of ups) {
      const res = claimWeaponReward(store.save, wid, currentChestChapter(store.save), r);
      if (!res.ok) continue;
      store.set(res.save); tokens += res.tokens; paid.push(r);
      if (res.xp) { xpFirst ??= res.xp; xpLast = res.xp; }
    }
    const chips = ups.map((r) => rewardForRank(r)).filter((d): d is NonNullable<typeof d> => !!d).flatMap((d) => rankChips(d));
    const row = h('div', { class: 'mst-inline-rank', role: 'status' },
      h('b', { class: 'display' }, `Rank up! ${rankName(to)}`),
      h('span', { class: 'mst-ir-chips' }, ...chips, paid.length ? h('em', { class: 'mst-ir-ok' }, checkBadge('vs-check'), 'Claimed') : null));
    block.append(row);
    block.classList.add('ranked-in');
    if (!store.reduced) anim(row, [{ transform: 'translateY(6px) scale(.94)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 300, easing: 'cubic-bezier(.3,.9,.4,1)' });
    sfx('levelFanfare', { n: 0 }); buzz([12, 20, 26]);
    if (tokens > 0) gainTokens(row, store.save.tokens - tokens, store.save.tokens);
    if (xpFirst && xpLast) celebrateXp({ ...xpLast, before: xpFirst.before, levelsGained: [...new Set([...xpFirst.levelsGained, ...xpLast.levelsGained])] }, 900);
    return Promise.resolve();
  };
  const choreograph = () => {
    if (!card) return;
    if (store.reduced) { skip(); if (tally) { void tally.play(); } return; }
    // 0–260 ms: hero settle (drops in, small squash, recovers)
    anim(rig, [{ transform: 'translateY(-14px) scaleY(1.02)', opacity: 0.6 }, { transform: 'translateY(2px) scaleY(.97)', opacity: 1, offset: 0.6 }, { transform: 'none', opacity: 1 }], { duration: 260, easing: 'cubic-bezier(.3,.7,.4,1)', fill: 'backwards' });
    // the verdict lands: the banner slams in, the scene takes the hit
    const banner = top.querySelector<HTMLElement>('.ribbon-wrap');
    if (banner) anim(banner, [{ transform: 'scale(2.1)', opacity: 0 }, { transform: 'scale(.94)', opacity: 1, offset: 0.55 }, { transform: 'scale(1.03)', offset: 0.78 }, { transform: 'none', opacity: 1 }], { duration: 420, delay: 60, easing: 'cubic-bezier(.3,.8,.35,1)', fill: 'backwards' });
    timers.push(window.setTimeout(() => { buzz([26, 30, 14]); anim(scene, [{ transform: 'translateY(0)' }, { transform: 'translateY(6px)' }, { transform: 'translateY(-2px)' }, { transform: 'none' }], { duration: 220 }); }, 290));
    // 560 ms: one grouped summary card rises, its rows follow quickly
    anim(card, [{ transform: 'translateY(26px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 260, delay: 980, easing: 'ease-out', fill: 'backwards' });
    card.querySelectorAll<HTMLElement>('.vs-sec').forEach((n, i) => anim(n, [{ transform: 'translateY(10px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 240, delay: 1040 + i * 140, easing: 'ease-out', fill: 'backwards' }));
    // Stars pop one after another: earned ones burst in gold with a glint, missed ones just settle in dim.
    top.querySelectorAll<HTMLElement>('.vc-star').forEach((cell, i) => {
      const n = cell.querySelector<HTMLElement>('.star');
      if (!n) return;
      const at = 420 + i * 260;
      if (cell.classList.contains('on')) {
        timers.push(window.setTimeout(() => { sfx('starPop', { n: i + 1 }); buzz(12); rewardBurst(cell, { rarity: 'gold', count: 10 + i * 4, radius: 80 }); }, at));
        anim(n, [{ transform: 'scale(2.2) rotate(-50deg)', opacity: 0 }, { transform: 'scale(.82) rotate(6deg)', opacity: 1, offset: 0.62 }, { transform: 'scale(1) rotate(0)', opacity: 1 }], { duration: 420, delay: at, easing: 'cubic-bezier(.34,1.56,.64,1)', fill: 'backwards' });
      } else {
        anim(n, [{ transform: 'scale(1.35)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], { duration: 260, delay: at, easing: 'ease-out', fill: 'backwards' });
      }
    });
    // highlights: each number races up and lands with a tick
    card.querySelectorAll<HTMLElement>('.vh-cell b').forEach((n, i) => {
      const to = Number(n.dataset.n ?? 0), at = 1150 + i * 260;
      n.textContent = '0';
      timers.push(window.setTimeout(() => { countUp(n, 0, to, 380); sfx('tick'); anim(n, [{ transform: 'scale(1)' }, { transform: 'scale(1.35)', offset: 0.7 }, { transform: 'scale(1)' }], { duration: 460 }); }, at));
    });
    anim(actions, [{ opacity: 0, transform: 'translateY(16px)' }, { opacity: 1, transform: 'none' }], { duration: 260, delay: 1300, easing: 'cubic-bezier(.2,1.1,.35,1)', fill: 'backwards' });
    // Rewards that tick up: the mastery bar fills with a glint (the bounty flies in with the loot row).
    card.querySelectorAll<HTMLElement>('.ps-bar i.gain').forEach((g) => { const w = parseFloat(g.style.width) || 0; fillBar(g, 0, w, 700, 1100); });
    card.querySelectorAll<HTMLElement>('.vs-row.contract .ps-bar i:not(.gain)').forEach((g, i) => { const w = parseFloat(g.style.width) || 0; fillBar(g, 0, w, 650, 1000 + i * 120); });
    (card as HTMLElement & { mstPlay?: (t: number[]) => void }).mstPlay?.(timers);
    if (tally) timers.push(window.setTimeout(() => void tally.play(), 2050));
    // the loot row flips in once the XP tally is done (or after the card settles when there is no tally)
    if (lootPlay) { if (tally) afterTally(() => void lootPlay(), 200); else timers.push(window.setTimeout(() => void lootPlay(), 2100)); }
    // the mastery rank moment follows the tally and the loot flips (a hero rank stays the inline line on the mastery block)
    if (card.dataset.rankup) {
      const wid = card.dataset.rankup, from = Number(card.dataset.rankFrom), to = Number(card.dataset.rankTo);
      if (tally) afterTally(() => rankStep(wid, from, to), 450 + lootMs);
      else afterTally(() => rankStep(wid, from, to), store.reduced ? 700 : 2900);
    }
    if (chest) anim(chestImg, [{ transform: 'translateY(-30px) scale(.8)', opacity: 0 }, { transform: 'translateY(0) scale(1)', opacity: 1 }], { duration: 420, delay: 380, easing: 'cubic-bezier(.34,1.56,.64,1)', fill: 'backwards' });
    // the prompt leaves once everything has landed
    if (tally) void tally.finished.then(() => window.setTimeout(() => skipBtn.remove(), lootMs)); else timers.push(window.setTimeout(() => skipBtn.remove(), 2400 + lootMs));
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
    onHide: () => { alive = false; window.removeEventListener('resize', onResize); timers.forEach(clearTimeout); tally?.destroy(); },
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
type LootEntry = ReturnType<typeof orderLoot>[number];
/**
 * The victory loot row: one kit tile per entry (in the order given), face down until `play()` flips them one after another
 * with rarity escalation. `skip()` turns every tile face up at once. `ms` is roughly how long `play()` takes.
 */
function lootRow(entries: LootEntry[], summary: CompletionSummary): { el: HTMLElement; play: () => Promise<void>; skip: () => void; ms: number } | null {
  if (!entries.length) return null;
  const tiles: Array<{ el: HTMLElement; rar: Rarity; tokens: number }> = [];
  for (const e of entries) {
    let el: HTMLElement;
    let rar: Rarity = 'common';
    let tokens = 0;
    if (e.kind === 'new') {
      rar = itemRarity(e.id) ?? 'common';
      el = itemTile(e.id, { size: 'md', isNew: true, sub: e.item === 'skin' ? 'New skin' : 'New weapon' });
      el.setAttribute('aria-label', `New ${e.item}: ${itemName(e.id)}, ${RARITY_LABEL[rar]}`);
    } else if (e.kind === 'hero') {
      rar = 'legendary';
      el = itemTile(e.id, { size: 'md', kind: 'hero', sub: 'Hero joins' });
      el.setAttribute('aria-label', `Hero joins: ${getHero(e.id)?.name ?? e.id}`);
    } else if (e.kind === 'trophy') {
      const c = CHAPTERS[Number(e.id.replace('trophy_c', '')) - 1];
      rar = 'epic';
      el = itemTile(e.id, { size: 'md', kind: 'trophy', name: c ? c.boss : 'Boss trophy' });
      el.setAttribute('aria-label', `Trophy: ${c ? c.boss : 'boss trophy'}`);
    } else if (e.kind === 'dup') {
      rar = itemRarity(e.id) ?? 'common';
      const tok = summary.fixedRewards.find((r) => r.id === e.id && r.duplicate)?.tokenGain ?? 0;
      el = itemTile(e.id, { size: 'md', tag: 'Dupe', sub: h('span', { class: 'ik-conv' }, h('span', null, rewardIcon({ kind: 'mastery' }, 16), h('b', { class: 'num' }, fmtGain(e.mastery))), tok > 0 ? h('span', null, rewardIcon({ kind: 'tokens', amount: tok }, 16), h('b', { class: 'num' }, fmtGain(tok))) : null) });
      el.setAttribute('aria-label', `Duplicate ${itemName(e.id)}: +${e.mastery} mastery${tok > 0 ? `, +${tok} tokens` : ''}`);
      tokens = tok;
    } else {
      tokens = e.amount;
      const frame = rarityFrame('legendary', rewardIcon({ kind: 'tokens', amount: e.amount }, 58), { size: 70, gem: false });
      el = h('div', { class: 'ik-tile r-legendary sz-md k-tokens', style: '--ik:70px', 'aria-label': `Chapter bounty: +${e.amount} tokens` }, frame,
        h('b', { class: 'ik-name ik-amt num' }, fmtGain(e.amount)), h('span', { class: 'ik-rlabel kind' }, 'Bounty'));
    }
    el.setAttribute('role', 'listitem');
    if (!store.reduced) el.classList.add('face-down');
    tiles.push({ el, rar, tokens });
  }
  const el = h('div', { class: 'vs-sec vs-loot ik-lootrow', role: 'list', 'aria-label': 'Loot', 'data-n': String(tiles.length) }, ...tiles.map((t) => t.el));
  let gave = false;
  const payTokens = (from: HTMLElement) => {
    const n = tiles.reduce((a, t) => a + t.tokens, 0);
    if (gave || n <= 0) return;
    gave = true;
    void flyToCounter(from, 'tokens', n, { before: Math.max(0, store.save.tokens - n) });
  };
  const skip = () => { for (const t of tiles) { t.el.classList.remove('face-down'); t.el.classList.add('face-up'); } };
  const STEP = [260, 340, 560, 760, 980];
  const ms = tiles.reduce((a, t) => a + STEP[rarityRank(t.rar)], 0) + 300;
  const play = async () => {
    // bring the row up into the free band above the sticky buttons before the first flip
    if (tiles.some((t) => t.el.classList.contains('face-down')) && el.isConnected) { el.scrollIntoView({ block: 'center', behavior: store.reduced ? 'auto' : 'smooth' }); await wait(store.reduced ? 0 : 320); }
    for (const t of tiles) {
      if (!t.el.classList.contains('face-down')) continue;
      if (!el.isConnected) { skip(); return; } // the screen was left mid-sequence
      await flipIn(t.el, t.rar);
      if (t.tokens > 0 && el.isConnected) payTokens(t.el);
      if (!store.reduced) await wait(t.rar === 'common' ? 90 : 160);
    }
  };
  return { el, play, skip, ms };
}

/** What the victory screen takes off the card: the stars (they join the verdict at the top) and the folded rows (Details sheet). */
interface VictoryParts { starsEl?: HTMLElement; details?: HTMLElement[] }
function victoryCard(m: NonNullable<ReturnType<typeof getMission>>, summary: CompletionSummary | undefined, params: Record<string, unknown>): HTMLElement {
  const s = store.save;
  const card = h('div', { class: 'vs-card', role: 'group', 'aria-label': 'Victory summary' });
  if (!summary) return card;
  /** Everything that is not the verdict, the highlights, XP or loot: one tap away, in the Details sheet. */
  const details: HTMLElement[] = [];
  const labels = ['Complete', `Above ${Math.round(m.hpStarThreshold * 100)}% HP`, m.skill.text];
  const got = summary.stars.filter(Boolean).length;
  const starsEl = h('div', { class: 'vc-stars vs-stars', role: 'img', 'aria-label': `${got} of 3 stars` }, ...summary.stars.map((on, i) =>
    h('div', { class: 'vc-star' + (on ? ' on' : ''), title: labels[i] }, svg(ICONS.star, 'star' + (on ? ' on' : '')))));
  details.push(h('ul', { class: 'vd-stars', 'aria-label': 'Star goals' }, ...summary.stars.map((on, i) =>
    h('li', { class: on ? 'on' : '' }, svg(ICONS.star, 'star' + (on ? ' on' : '')), h('span', null, labels[i]), h('small', null, on ? 'Earned' : 'Missed')))));

  // Two or three highlights of the fight, big and countable
  const records = shownRecords(params, true);
  const fs = params.fightStats as { damage?: number; bestGrade?: TimingGrade | null; bestUnits?: number; perfects?: number; surges?: number; streak?: number } | undefined;
  const cells: Array<[number, string]> = [];
  if (fs?.damage) cells.push([fs.damage, 'Best hit']);
  if (fs?.perfects) cells.push([fs.perfects, fs.perfects === 1 ? 'Perfect' : 'Perfects']);
  if (fs?.surges) cells.push([fs.surges, fs.surges === 1 ? 'Surge' : 'Surges']);
  if (cells.length < 3 && (fs?.streak ?? 0) > 1) cells.push([fs!.streak!, 'Best streak']);
  if (cells.length) card.append(h('div', { class: 'vs-sec vs-high', 'data-n': String(cells.length) }, ...cells.slice(0, 3).map(([n, label]) =>
    h('span', { class: 'vh-cell' }, h('b', { class: 'num', 'data-n': String(n) }, n.toLocaleString('en-US')), h('small', null, label)))));
  if (fs?.damage) details.push(h('div', { class: 'vs-sec vs-best' }, svg(ICONS.swords, 'ico'), bestStrikeLine(fs.damage, fs.bestGrade ?? null, fs.bestUnits ?? 0)));
  if (records.length) card.append(h('div', { class: 'vs-sec vs-records' }, ...records.slice(0, 2).map((t, i) => h('span', { class: 'vs-record', style: `animation-delay:${1500 + i * 160}ms` }, svg(ICONS.star, 'ico'), t))));
  if (summary.xp && summary.xp.total > 0) details.push(h('ul', { class: 'vd-xp', 'aria-label': 'XP earned' }, ...summary.xp.rows.filter((r) => r.amount > 0).map((r) => h('li', null, h('span', null, r.label), h('b', { class: 'num' }, `+${r.amount} XP`)))));

  // XP: itemised rows with a rising tick, the level bar filling row by row, the level-up moment and the carrot (ui/xp_tally.ts)
  if (summary.xp && summary.xp.total > 0) {
    const t = createXpTally(summary.xp);
    card.append(t.el);
    (card as HTMLElement & { xpTally?: XpTally }).xpTally = t;
  }

  // Loot (ui/itemkit.ts): a row of face-down tiles that flip in after the XP tally, least to most significant, with rarity
  // escalation; duplicates show what they converted into; the bounty flies into a token counter.
  const fixed = summary.fixedRewards.filter((r) => r.kind !== 'hero');
  const order = orderLoot(summary.fixedRewards, summary.heroesUnlocked, summary.trophies, summary.bountyTokens);
  // a new skin leads with the large silhouette reveal on the hero who wears it
  const showcase = order.find((e) => e.kind === 'new' && e.item === 'skin') as { kind: 'new'; item: 'skin'; id: string } | undefined;
  // (alone only: with more loot it joins the row, so the card never grows past the screen)
  const solo = order.length === 1 ? showcase : undefined;
  if (solo) card.append(h('div', { class: 'vs-sec vs-show' }, revealBlock('skin', solo.id, 120)));
  const loot = lootRow(order.filter((e) => e !== solo).reverse(), summary);
  if (loot) {
    card.append(loot.el);
    Object.assign(card, { lootPlay: loot.play, lootSkip: loot.skip, lootMs: loot.ms });
  }

  // Aurora Vault earned by this clear (first boss clear): a premium chest that waits with the others
  if (summary.vaultId && s.chests.some((c) => c.id === summary.vaultId)) {
    card.append(h('div', { class: 'vs-sec vs-vault', role: 'status' }, chestArt('vault', 54),
      h('span', { class: 'vs-vault-t' }, h('small', null, 'Boss bounty'), h('b', null, 'Aurora Vault'), h('em', null, 'Never Common • the only Mythic source'))));
  }

  const runes = runeRow(summary.runes);
  if (runes) card.append(runes);

  // Weapon mastery of the weapon that won (+ any duplicate mastery from this clear)
  const wid = String(params.weapon ?? s.loadout.weapon);
  const w = getWeapon(wid);
  const aw = summary.mastery && summary.mastery.weaponId === wid && s.ownedWeapons.includes(wid) ? summary.mastery : null;
  if (w && aw) {
    // Mastery ranks: crest, XP bar with count-up, bonus lines and the rank-up moment (see ui/mastery.ts)
    const blockM = victoryMasteryBlock(aw, masteryStatus(s, wid));
    // a rank-up is a moment and stays on the card; plain progress goes to the details
    if (aw.rankAfter > aw.rankBefore) card.append(blockM.el); else details.push(blockM.el);
    if (aw.rankAfter > aw.rankBefore) { card.dataset.rankup = wid; card.dataset.rankFrom = String(aw.rankBefore); card.dataset.rankTo = String(aw.rankAfter); }
    Object.assign(card, { mstPlay: blockM.play, mstFinish: blockM.finish });
  } else if (w) {
    const mi = masteryInfo(s, wid);
    const max = MASTERY_THRESHOLDS[MASTERY_THRESHOLDS.length - 1];
    const dupGain = fixed.filter((r) => r.id === wid).reduce((n, r) => n + r.masteryGain, 0);
    // Mastery this win earned (core `masteryGain`, for the equipped weapon); duplicates from a first clear add to it.
    const sg = summary.masteryWeapon === wid || summary.masteryWeapon === null ? summary.masteryGain : 0;
    const gain = (sg > 0 ? sg : 0) + dupGain;
    const before = Math.max(0, mi.points - gain);
    const lvlUp = summary.masteryLevelUp && summary.masteryWeapon === wid;
    details.push(h('div', { class: 'vs-sec vs-row vs-mastery', 'data-levelup': lvlUp ? `${w.name} · Level ${mi.level}` : null }, h('small', null, 'Mastery'), h('b', null, w.name),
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
        celebrateXp(r.xp, 1400);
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
    details.push(row);
  }

  // What's next (core/goals.ts): the single best next goal with a one-tap button; the contracts already listed above are not repeated.
  const shownIds = new Set(shown.map((v) => `contract.${v.def.id}`));
  const featRow = featVictoryRow(); if (featRow) details.push(featRow); // Feats completed by this fight (ui/feats.ts)
  const next = whatsNext((g) => shownIds.has(g.id) || g.id === 'claim.contract' || (!!featRow && g.id === 'claim.feats'));
  if (next) details.push(next);
  Object.assign(card, { starsEl, details } satisfies VictoryParts);
  return card;
}

// ---------------------------------------------------------------- Reveal
/** Consecutive duplicate reveals in this app session (resets on any new item): repeated duplicates use a shorter charge. */
let dupStreak = 0;
/** Chests opened in this sitting (Open next chains them), shown as a small tray on the result. Reset when a new sitting starts. */
let sitting: { id: string; itemId: string; rarity: Rarity; tokens: number; dup: boolean; isNew: boolean }[] = [];

register('reveal', (params) => {
  if (params?.from === 'home' || params?.resume) revealFrom = 'home';
  else if (params?.from === 'campaign') revealFrom = 'campaign';
  if (params?.from || params?.resume) sitting = [];
  const el = h('div', { class: 'reveal-screen' });
  let outcome: ChestOutcome | null = store.save.pendingReveal;
  let odds: ChestOdds | null = null;
  let chapter = 1;
  let tierArt: ChestTier = store.save.pendingReveal?.chest === 'vault' ? 'vault' : 'victory';
  if (import.meta.env.DEV && params?.tier) tierArt = params.tier as ChestTier;

  if (!outcome) {
    const chest = store.save.chests.find((c) => c.id === params?.chestId) ?? store.save.chests[0];
    if (chest) {
      odds = computeOdds(store.save, chest);
      chapter = chest.chapter;
      tierArt = chestTierOf(chest, odds.guaranteedDraw);
      const r = openChest(store.save, chest.id);
      if (r.outcome) { store.set(r.save); outcome = r.outcome; } // committed before any animation
    }
  }
  if (!outcome) {
    el.append(h('div', { class: 'rw-top' }, ribbon('Victory Chest')), h('p', { class: 'rw-empty' }, 'No chest to open.'), button('Back', 'plum', () => app.reset('home')));
    return { el };
  }
  const out = outcome;
  // Repeated duplicates in one sitting use a shorter charge.
  const quickDup = out.duplicate && dupStreak >= 1;
  dupStreak = out.duplicate ? dupStreak + 1 : 0;

  const st = stage(battleBgKey(chapter), 3 / 2);
  st.el.classList.add('rw-dim');
  // The title never names the item: the reveal is the surprise (the chest's light only hints at it, in the last beat).
  const top = h('div', { class: 'rw-top' }, ribbon(CHEST_NAME[tierArt === 'free' ? 'victory' : tierArt]));
  const skip = h('button', { class: 'rvl-skip', type: 'button', 'aria-label': 'Skip to the result' }, 'Skip');
  const oddsBtn = odds && !odds.tutorial ? iconBtn('info', 'Chest odds', () => oddsModal(odds!), 'sm rv-odds') : null;
  let shown = false;
  const ub: UnboxCtl = createUnbox(out, {
    quick: quickDup,
    chain: sitting.length,
    chest: tierArt,
    title: itemName(out.itemId),
    extras: chestExtras(out),
    onSettled: () => skip.remove(),
    onBlast: (ctl) => {
      if (shown) return;
      shown = true;
      store.set(acknowledgeReveal(store.save));
      showResult(el, out, st, ctl);
    },
  });
  el.append(st.el, h('div', { class: 'rw-veil' }), top, ub.el, skip);
  if (oddsBtn) el.append(oddsBtn);
  // before the lid opens Skip shows the result at once; while the cards turn it finishes the entrance
  skip.addEventListener('click', () => { sfx('tap'); ub.skip(); });
  // Tap anywhere (but a button) to fast-forward the current stage: the charge cuts to the blast, the stamp-in finishes.
  el.addEventListener('pointerdown', (e) => { const t = e.target as Element; if (!t.closest('button') && (!shown || ub.entering)) ub.advance(); });
  if (import.meta.env.DEV) (window as unknown as { __ub?: UnboxCtl }).__ub = ub;

  const onResize = () => st.layout();
  return {
    el,
    onShow: () => {
      requestAnimationFrame(() => st.layout());
      window.addEventListener('resize', onResize);
      ub.start();
    },
    onHide: () => window.removeEventListener('resize', onResize),
    onDestroy: () => ub.destroy(),
    onBack: () => { if (!shown) { ub.skip(); return true; } if (ub.entering) { ub.fast(); return true; } leaveReveal(); return true; },
  };
});

// ---------------------------------------------------------------- Item result
/** The weapon's family ability (one line); shown as the secondary line under the weapon's own perk. */
const traitOf = (w: { family: string }) => FAMILY_SHORT[w.family as keyof typeof FAMILY_SHORT] ?? '';
/**
 * The weapon's OWN perk: its description minus the flavour sentence ("A split violet blade. Multi-line placements deal
 * triple armor break" -> the rule). This is what makes an Epic read better than a Common of the same family (C7).
 */
export function perkOf(w: { description: string; family: string }): string {
  const parts = w.description.split(/(?<=\.)\s+/);
  const rule = parts.length > 1 ? parts.slice(1).join(' ') : w.description;
  return rule.replace(/\.$/, '') || traitOf(w);
}

function showResult(el: HTMLElement, out: ChestOutcome, st: { el: HTMLElement; layout: () => void }, ctl: UnboxCtl | null = null): void {
  const id = out.itemId;
  const kind = itemKind(id) ?? 'weapon';
  const w = kind === 'weapon' ? getWeapon(id) : undefined;
  const sk = kind === 'skin' ? getSkin(id) : undefined;
  const s = store.save;
  const lo = s.loadout;
  const cur = w ? getWeapon(lo.weapon) : undefined;
  const fmt = fmtAtk;
  const a0 = w && cur ? Math.round(weaponAttack(s, cur.id)) : 0;
  const a1 = w ? Math.round(weaponAttack(s, w.id)) : 0;
  const mBonus = w ? Math.round(weaponAttack(s, w.id) - w.baseAttack) : 0;
  const top = out.rarity === 'legendary' || out.rarity === 'mythic';
  // The verdict compares weaponPower (ATK x family factor), not raw ATK: a bow's 9 hits like a greatsword's 14, and the
  // rarity bands never overlap on power, so a higher tier always reads as an upgrade over a lower one (C2/C8).
  const p0 = w && cur ? shownWeaponPower(s, cur.id) : 0;
  const p1 = w ? shownWeaponPower(s, w.id) : 0;
  const up = p1 > p0 + 1e-6;
  const gainPct = p0 > 0 ? Math.round((p1 / p0 - 1) * 100) : 0;
  // A lower-power weapon is a sidegrade (a different trade-off), shown neutrally with its trait, never as a loss.
  // A Mythic never reads as a sidegrade: it leads with its unique perk and keeps the glowing CTA (C2).
  const sidegrade = !!(w && cur && !out.duplicate && cur.id !== w.id && p1 < p0 - 1e-6 && out.rarity !== 'mythic');
  const view = h('div', { class: `rsl-view r-${out.rarity}` });
  if (!sitting.some((x) => x.id === out.txId)) sitting.push({ id: out.txId, itemId: out.itemId, rarity: out.rarity, tokens: out.tokenGain, dup: out.duplicate, isNew: !out.duplicate });

  const tagRow = h('div', { class: 'rsl-tags' }, rarityBanner(out.rarity),
    out.duplicate ? h('span', { class: 'rs-dup' }, 'Duplicate') : h('span', { class: 'rs-new' }, 'New!'));
  let artSize = Math.round(Math.min(260, Math.max(140, (el.clientHeight || 700) * 0.3)));
  const art = h('div', { class: `rsl-art r-${out.rarity}${out.rarity === 'common' ? '' : ' ub-card'}`, style: `--artsz:${artSize}px` }, rays('rs-rays on'), ...artDecor(out.rarity), itemArt(id, artSize, { diagonal: kind === 'weapon' }));
  const name = h('h1', { class: `rsl-name display${out.rarity === 'common' ? '' : ' ub-plate'} r-${out.rarity}` }, itemName(id));

  let onChip: (() => void) | undefined;
  // ONE key chip: the weapon's trait (highlighted on a sidegrade), the mastery gain on a duplicate, or the skin's hero.
  let chip: HTMLElement;
  if (out.duplicate) {
    const mNum = h('b', { class: 'num' }, out.masteryGain ? `+${out.masteryGain} mastery` : 'Mastered');
    const tNum = out.tokenGain ? h('em', { class: 'num' }, `+${out.tokenGain} tokens`) : null;
    chip = h('div', { class: 'rsl-chip dup' }, mNum, tNum ? h('span', null, h('i', { class: 'coin' }), tNum) : h('span', null, 'Already in your collection'));
    onChip = () => {
      if (out.masteryGain) countUp(mNum, 0, out.masteryGain, 650, { format: (v) => `+${Math.round(v)} mastery`, sound: false });
      if (tNum) countUp(tNum, 0, out.tokenGain, 800, { format: (v) => `+${Math.round(v)} tokens` });
    };
  } else if (w) {
    chip = h('div', { class: 'rsl-chip perk' + (sidegrade ? ' side' : '') + (top ? ' top' : '') },
      h('b', { class: 'num' }, `ATK ${fmt(a1)}`, mBonus > 0 ? h('small', null, ` (+${mBonus} mastery)`) : null),
      h('span', { class: 'rsl-perk' }, h('em', null, top ? 'Unique perk' : 'Perk'), perkOf(w)),
      h('small', { class: 'rsl-fam' }, `${familyLabel(w.family)}: ${traitOf(w)}`));
  } else if (sk) {
    chip = h('div', { class: 'rsl-chip' }, h('b', null, `${getHero(sk.hero)?.name ?? 'Hero'} skin`), h('span', null, 'Added to your wardrobe'));
  } else {
    chip = h('div', { class: 'rsl-chip' }, h('span', null, 'Added to your collection'));
  }

  // ---- Details (behind an expander): rules text, equipped comparison, progress, goal, practice ----
  const details = h('div', { class: 'rsl-details' });
  if (w) {
    details.append(h('div', { class: 'rs-perk' }, svg(ICONS.swords, 'ico'), h('span', null, h('small', null, `${familyLabel(w.family)} • base ATK ${fmt(w.baseAttack)}${mBonus > 0 ? ` (+${mBonus} mastery)` : ''}`), w.description)));
  } else if (sk) {
    details.append(h('div', { class: 'rs-perk' }, svg(ICONS.heroes, 'ico'), h('span', null, h('small', null, `${getHero(sk.hero)?.name ?? ''} skin`), 'Wear it from Heroes, then Skins.')));
  }
  if (w && cur && lo.weapon !== w.id) {
    details.append(h('div', { class: 'rs-compare', 'aria-label': 'Compared with your equipped weapon' },
      h('div', null, h('small', null, 'Equipped'), h('b', null, cur.name), h('span', { class: 'num' }, `ATK ${fmt(a0)}`), h('em', null, FAMILY_SHORT[cur.family])),
      h('div', { class: 'rs-cmp-arrow', 'aria-hidden': 'true' }, '›'),
      h('div', null, h('small', null, out.duplicate ? 'This weapon' : 'New'), h('b', null, w.name),
        h('span', { class: 'num' + (up ? ' up' : '') }, `ATK ${fmt(a1)}${!up ? '' : w.family === cur.family && a1 > a0 ? ` (+${fmt(a1 - a0)})` : gainPct > 0 ? ` (+${gainPct}% power)` : ''}`),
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
  if (!out.tutorial && out.guaranteed) details.prepend(h('div', { class: 'rs-row gold' }, h('b', null, out.chest === 'vault' ? 'Guaranteed Mythic vault' : 'Guaranteed Epic+ chest')));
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
  const wear = !out.duplicate && !isEquipped && !!(w || sk);
  // The boss's Aurora Vault is never left behind by the big button: it opens first, the new item stays one tap away.
  const vaultNext = isVault(store.save.chests[0]);
  if (vaultNext) actions.append(button('Open the vault', 'gold big wide glow', () => openNext()));
  if (wear) {
    actions.append(button('Equip and play', vaultNext ? 'plum wide' : sidegrade ? 'big wide' : 'gold big wide glow', () => {
      const r = equipAndPlay(store.save, id);
      store.set(r.save);
      sfx('glint');
      app.reset('campaign');
      app.push('preview', { missionId: r.missionId });
    }));
    // Keep current: more chests wait -> open the next one; the last one -> straight to the next mission.
    if (!vaultNext) actions.append(button(remaining ? `Keep current • Open next (${remaining})` : 'Keep current • Next mission', 'plum wide', () => { if (remaining) openNext(); else if (!goNextMission()) leaveReveal(); }));
  } else if (remaining) {
    if (!vaultNext) actions.append(button(`Open next • ${remaining}`, 'gold big wide', () => openNext()));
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
    // the skin's name and rarity are on screen from the first frame (the figure alone on the void read as "what is this?")
    const tag = h('div', { class: `rsl-skin-tag r-${out.rarity}` }, h('small', null, `${RARITY_LABEL[out.rarity]} skin`), h('b', null, itemName(id)));
    art.replaceChildren(rays('rs-rays on'), ...artDecor(out.rarity), preview, tag);
  }

  const extra: HTMLElement[] = [];
  const rune = out.rune ? getRune(out.rune.id) : undefined;
  if (out.rune && rune) extra.push(h('div', { class: `ub-also r-${out.rune.rarity}` }, runeArt(out.rune.id, out.rune.rarity, 30), h('span', null, h('b', null, rune.name), ' rune'), h('em', null, out.rune.isNew ? 'New' : `${out.rune.copies} owned`)));
  const pity = pityLine(out);
  if (pity) extra.push(pity);
  if (sitting.length > 1) {
    // The sitting so far: every item as a rarity-framed thumb, then a one-line tally (new items, best pull, tokens from duplicates).
    const order: Rarity[] = ['mythic', 'legendary', 'epic', 'rare', 'common'];
    const best = order.find((r) => sitting.some((x) => x.rarity === r)) ?? 'common';
    const toks = sitting.reduce((n, x) => n + (x.dup ? x.tokens : 0), 0), fresh = sitting.filter((x) => x.isNew).length;
    const bits = [`${sitting.length} chests`, fresh ? `${fresh} new` : '', `best ${best}`, toks ? `+${toks} tokens` : ''].filter(Boolean);
    extra.push(h('div', { class: 'ub-tray', 'aria-label': `Chests opened this sitting: ${bits.join(', ')}` },
      h('div', { class: 'ub-row' }, ...sitting.slice(-6).map((x) => h('span', { class: `ub-th r-${x.rarity}${x.id === out.txId ? ' cur' : ''}` }, itemArt(x.itemId, 26)))),
      h('p', { class: 'ub-sum' }, ...bits.flatMap((b, i) => [i ? ' • ' : '', i === 2 ? h('b', null, b) : b]))));
  }
  // A quiet shortcut to where the new item lives (Armory for weapons, Heroes for skins); the primary action stays the one big button.
  const where = out.duplicate ? null : w ? { label: 'See in Armory', route: 'armory' } : sk ? { label: 'See in Heroes', route: 'heroes' } : null;
  const links = h('div', { class: 'rsl-links' });
  if (where) {
    const go = h('button', { class: 'rsl-armory', type: 'button' }, where.label);
    go.addEventListener('click', () => { sfx('tap'); app.reset(where.route as 'armory'); });
    links.append(go);
  }
  links.append(more);
  actions.append(links); // one block, so the quiet links are never under the buttons' backdrop on a short phone
  view.append(tagRow, art, name, chip, ...extra, actions, details);
  if (ctl) {
    // The stage stays up for the item flight and stamp-in; the ribbon and the odds button leave now, Skip leaves when the summary lands.
    el.querySelectorAll('.rv-odds').forEach((n) => n.remove());
    el.querySelectorAll('.rw-top').forEach((n) => { const a = (n as HTMLElement).animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, fill: 'forwards' }); a.onfinish = () => n.remove(); });
  } else el.querySelectorAll('.rvl-stage, .rvl-skip, .rv-odds, .rw-top').forEach((n) => n.remove());
  el.append(view);
  st.layout();
  drawRig();
  // The item must sit inside its zone (short phones): re-fit the picture to the measured height before anything animates.
  const zoneH = art.clientHeight;
  if (!sk && zoneH && artSize > zoneH - 10) {
    artSize = Math.max(100, zoneH - 10);
    art.style.setProperty('--artsz', `${artSize}px`);
    art.querySelector(':scope > .item-art')?.replaceWith(itemArt(id, artSize, { diagonal: kind === 'weapon' }));
  }
  const parts: ResultParts = { view, tags: tagRow, art, name, chip, extra, actions, more: links, skin: !!sk, artSize, dup: out.duplicate, tokens: out.tokenGain, onChip };
  if (ctl) {
    ctl.enter(parts);
    return;
  }
  // No cinematic (skipped / direct): the quick entrance, with the final state reached at once under reduced motion.
  if (!store.reduced) {
    anim(art, [{ transform: 'scale(.55)', opacity: 0 }, { transform: 'scale(1.07)', opacity: 1, offset: 0.65 }, { transform: 'scale(1)', opacity: 1 }], { duration: 520, easing: 'ease-out' });
    [name, chip, actions, more].forEach((n, i) => anim(n, [{ transform: 'translateY(16px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 340, delay: 200 + i * 90, easing: 'ease-out', fill: 'backwards' }));
  }
  onChip?.();
  sfx('glint');
}

/** What came out of the chest beside the item: a rune, when it held one. */
function chestExtras(out: ChestOutcome): UnboxExtra[] {
  const list: UnboxExtra[] = [];
  const g = out.rune, r = g ? getRune(g.id) : undefined;
  if (g && r) list.push({ rarity: g.rarity, art: runeArt(g.id, g.rarity, 58), label: r.name, sub: g.isNew ? 'New rune' : 'Rune' });
  return list;
}

/** The pity/odds tip under the stats, only from what the committed outcome and the balance table say (nothing invented). */
function pityLine(out: ChestOutcome): HTMLElement | null {
  if (out.tutorial) return null;
  if (out.chest === 'vault') {
    const left = MYTHIC_PITY_LIMIT - (store.save.mythicPity ?? 0);
    if (out.rarity === 'mythic') return h('p', { class: 'ub-pity' }, h('b', null, out.guaranteed ? 'Vault guarantee: Mythic.' : 'A Mythic from the vault!'), ' Mythic counter reset.');
    return h('p', { class: 'ub-pity' }, 'Aurora Vault. ', h('b', null, `Mythic guaranteed ${left <= 1 ? 'in your next vault' : `within ${left} vaults`}.`));
  }
  const high = out.rarity === 'epic' || out.rarity === 'legendary' || out.rarity === 'mythic';
  const gift = out.guaranteed && out.pityAfter === out.pityBefore;
  const pityDraw = out.guaranteed && !gift;
  const left = PITY_LIMIT - out.pityAfter;
  if (gift) return h('p', { class: 'ub-pity' }, h('b', null, 'Guaranteed Epic or better.'), ' Your pity counter is untouched.');
  if (pityDraw) return h('p', { class: 'ub-pity' }, h('b', null, 'Pity draw: Epic or better guaranteed.'), ' Counter reset.');
  if (high) return h('p', { class: 'ub-pity' }, 'Pity counter reset. ', h('b', null, `Next guarantee in ${left} chests.`));
  return h('p', { class: 'ub-pity' }, h('b', null, `Epic or better guaranteed ${left <= 1 ? 'in your next chest' : `within ${left} chests`}.`));
}

// ---------------------------------------------------------------- Defeat
/**
 * Defeat: the enemy holds the field, the hero stands spent (dimmed idle pose, no kneel art exists), and the
 * actions read in one order: Retry (primary), Change loadout (secondary), quiet links (Practice, Home).
 */
/** The one thing that makes the next try stronger right now: a better weapon already owned, runes left out of their sockets, else the loadout. */
function strongerNow(): { label: string; sub: string; apply: () => boolean } | null {
  try {
    const s = store.save, now = loadoutPower(s).total;
    const best = s.ownedWeapons.filter((id) => id !== s.loadout.weapon).map((id) => ({ id, p: loadoutPower(s, { weapon: id }).total })).sort((a, b) => b.p - a.p)[0];
    if (best && best.p > now) return { label: `Equip ${itemName(best.id)}`, sub: `+${best.p - now} Power`, apply: () => { const r = equip(store.save, { weapon: best.id }); if (r.ok) store.set(r.save); return r.ok; } };
    if (forgeOpen(s)) {
      const n = autoSocket(s), gain = n === s ? 0 : loadoutPower(n).total - now;
      if (gain > 0) return { label: 'Socket your best runes', sub: `+${gain} Power`, apply: () => { store.set(autoSocket(store.save)); return true; } };
    }
  } catch { /* the plain loadout button covers it */ }
  return null;
}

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
  // kind first: how close it was is the first thing you read
  const foeState = s.activeEncounter?.missionId === missionId ? s.activeEncounter.combat.enemy : null;
  const near = !!foeState && foeState.hp > 0 && foeState.hp <= foeState.maxHp * 0.35;
  const title = near ? 'So close' : reason === 'jam' ? 'No room left' : 'Not this time';
  const causeKind = reason === 'jam' ? 'jam' : String(params?.causeKind ?? 'attack');
  const cause = String(params?.cause ?? '');
  const why = reason === 'jam'
    ? `No piece in the tray fit the board.`
    : causeKind === 'burn' ? `The burn wore you down. ${enemy} outlasted you.`
    : causeKind === 'thorns' ? `A thorn burst landed the final blow. ${enemy} holds the field.`
    : attackCauseLine(enemy, cause, s.activeEncounter?.missionId === missionId ? s.activeEncounter.combat : null);
  const tip = reason === 'jam'
    ? 'Tip: keep an open 3×3 pocket, and use Breakout or your hero ability before the board locks up.'
    : causeKind === 'burn' ? 'Tip: burn hurts at the end of every turn for a while. Guard the attacks that set it, and press the fight before it adds up.'
    : causeKind === 'thorns' ? 'Tip: thorn cells burst after a few turns. Clear a line through them before they go off.'
    : defeatDamageTip(s.activeEncounter, missionId) ?? guardTip(s.activeEncounter?.combat.hero ?? lo.hero);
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
  const records = shownRecords(params ?? undefined, false);

  // Consolation XP (core/recordLoss): one compact row, the bar nudging forward and a hopeful line; a level is celebrated only if one was gained.
  const dxp = params?.xp as XpSummary | null | undefined;
  const dTally = dxp && dxp.total > 0 ? createXpTally(dxp, { kind: 'defeat' }) : null;
  const retryBtn = canRetry ? button('Retry', 'gold big wide glow', () => app.replace('combat', { retry: true })) : null;
  // one stronger-now action: it applies the change, then opens the fight's loadout so the new power is seen before the next try
  const up = strongerNow();
  const toPreview = () => { abandon(); app.reset('campaign'); app.push('preview', { missionId }); };
  const loadoutBtn = up
    ? button(h('span', { class: 'ik-cta-t' }, h('b', null, up.label), h('small', null, up.sub)), `${retryBtn ? 'plum' : 'gold glow'} wide ik-chestcta df-up`, () => { if (up.apply()) { sfx('equip'); buzz(15); } toPreview(); })
    : button('Change loadout', retryBtn ? 'plum wide' : 'gold wide glow', toPreview);
  el.append(st.el, h('div', { class: 'rw-veil dark' }), h('div', { class: 'df-vignette' }),
    h('div', { class: 'rw-top' }, h('div', { class: 'ribbon-wrap' }, h('h1', { class: 'ribbon defeat' }, 'Defeat')),
      m ? h('span', { class: 'df-where' }, `${m.chapter}-${m.index} ${m.name}${m.encounters.length > 1 && ae ? ` • Fight ${ae.encounterIndex + 1}/${m.encounters.length}` : ''}`) : null),
    h('div', { class: 'df-scene' }, rig, foe),
    h('div', { class: 'panel df-panel' },
      h('h2', null, title),
      h('p', { class: 'df-why' }, near && foeState ? `${enemy} had ${foeState.hp} HP left.` : why),
      mercy > 0 ? h('p', { class: 'df-mercy' }, h('b', null, 'Mercy:'), ` enemy -${Math.round(mercy)}% HP next try`) : null,
      h('p', { class: 'df-tip' }, h('b', null, 'Try this'), h('span', null, tip.replace(/^Tip: /, '').replace(/^./, (c) => c.toUpperCase()))),
      records.length ? h('p', { class: 'df-cheer record' }, records[0]) : null,
      dTally?.el),
    h('div', { class: 'df-actions' },
      retryBtn, loadoutBtn,
      h('div', { class: 'df-links' },
        practiceWeapon ? h('button', { class: 'link-btn', type: 'button', 'aria-label': `Practice ${practiceWeapon.name}`, onclick: () => { sfx('tap'); app.push('combat', { practice: practiceWeapon.id }); } }, 'Practice') : null,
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
      if (dTally) later.push(window.setTimeout(() => void dTally.play(), store.reduced ? 0 : 700));
      window.addEventListener('resize', onResize);
      if (!store.reduced) {
        anim(rig, [{ transform: 'translateY(-6px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 420, easing: 'ease-out', fill: 'backwards' });
        if (foe) anim(foe, [{ transform: 'translateX(24px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 480, delay: 120, easing: 'ease-out', fill: 'backwards' });
      }
    },
    onHide: () => { window.removeEventListener('resize', onResize); later.forEach(clearTimeout); dTally?.destroy(); },
    onBack: () => { abandon(); app.reset('home'); return true; },
  };
});

export { starRow };

// ---------------------------------------------------------------- DEV preview harness (stripped from production builds)
if (import.meta.env.DEV) {
  const ITEM: Record<Rarity, { weapon: string; skin: string }> = {
    common: { weapon: 'gatekeeper', skin: 'garrick_vanguard' }, rare: { weapon: 'cindermaul', skin: 'garrick_wayfarer' },
    epic: { weapon: 'riftbreaker', skin: 'garrick_duskguard' }, legendary: { weapon: 'dawnspike', skin: 'garrick_duskguard' },
    mythic: { weapon: WEAPONS.find((w) => w.rarity === 'mythic')?.id ?? 'dawnspike', skin: 'garrick_duskguard' },
  };
  /** `__unbox('legendary', { duplicate: true, skin: true, pityBefore: 9 })` opens a preview reveal of that rarity (no real chest is spent). */
  const preview = (rarity: Rarity = 'legendary', o: { duplicate?: boolean; skin?: boolean; pityBefore?: number; reduced?: boolean; vault?: boolean; tier?: ChestTier; rune?: string } = {}) => {
    const dup = !!o.duplicate, gain = { common: 1, rare: 2, epic: 4, legendary: 8, mythic: 15 }[rarity] ?? 1;
    const s = JSON.parse(JSON.stringify(store.save));
    s.pendingReveal = { txId: `dev${Date.now()}`, itemKind: o.skin ? 'skin' : 'weapon', itemId: o.skin ? ITEM[rarity].skin : ITEM[rarity].weapon, rarity, guaranteed: false, tutorial: false,
      duplicate: dup, masteryGain: dup ? gain : 0, tokenGain: dup ? gain : 0, pityBefore: o.pityBefore ?? 3, pityAfter: rarity === 'epic' || rarity === 'legendary' || rarity === 'mythic' ? 0 : (o.pityBefore ?? 3) + 1,
      ...(o.vault || rarity === 'mythic' ? { chest: 'vault' } : {}),
      ...(o.rune ? { rune: { id: o.rune, rarity: 'rare', isNew: true, copies: 1, source: 'chest' } } : {}) };
    store.set(s);
    app.push('reveal', { from: 'home', tier: o.tier });
  };
  Object.assign(window as unknown as Record<string, unknown>, { __unbox: preview });
  // ?unbox=legendary (optionally &dup=1&skin=1) opens the preview once the shell is up
  const qs = new URLSearchParams(location.search), want = qs.get('unbox');
  if (want && ['common', 'rare', 'epic', 'legendary', 'mythic'].includes(want)) {
    const t = window.setInterval(() => {
      if (!(window as unknown as { __iv?: unknown }).__iv) return;
      window.clearInterval(t);
      window.setTimeout(() => preview(want as Rarity, { duplicate: qs.get('dup') === '1', skin: qs.get('skin') === '1', vault: qs.get('vault') === '1' }), 600);
    }, 100);
  }
}
