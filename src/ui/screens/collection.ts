/**
 * Armory (route `armory`; `collection` is an alias that keeps filters and focus): weapon cards (2 columns) with family filter, rarity borders, NEW markers, and a
 * selected-detail panel (attack, mastery, the family perk + trait, Preview = Try Weapon demo,
 * Equip). Unowned weapons show their exact source; a token catalog sells discovered-region items.
 * Opened from another screen (pushed), Equip returns there.
 */
import { h, svg, toast } from '../dom';
import { register, app, openModal, closeModal } from '../../app/app';
import { store } from '../../app/store';
import { sfx, buzz, playMusic } from '../../game/audio';
import { ICONS } from '../icons';
import { button, iconBtn, itemArt, itemCard, rarityTag, familyLabel, FAMILY_PERK, FAMILY_SHORT, ribbon, watchShine, compactNum } from '../components';
import { WEAPONS, getWeapon, itemName, itemRarity, getSkin } from '../../core/content/items';
import { CHAPTERS, highestUnlockedChapter, MISSIONS } from '../../core/content/campaign';
import { equip, markSeen, masteryInfo, weaponAttack, setPursuit, pursuitInfo } from '../../core/progression';
import { catalog, buy, TOKEN_RATE_TEXT, MASTERY_THRESHOLDS } from '../../core/chest';
import type { WeaponFamily } from '../../core/types';
import { masteryStatus, rewardText, nextReward } from '../../core/mastery';
import { rankBadge, rankCrest, openMastery, applyAura } from '../mastery';
import { CHALLENGE_LIST } from '../core_adapters';

const FAMILIES: Array<WeaponFamily | 'all'> = ['all', 'greatsword', 'twin', 'hammer', 'spear', 'bow'];
const RARITY_ORDER = { common: 0, rare: 1, epic: 2, legendary: 3 } as const;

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

/** Short requirement for a locked card's plaque ("Clear 2-4", "Chests / tokens"). */
function shortSource(id: string): string {
  const w = getWeapon(id)!;
  if (w.signatureBoss !== undefined) return `Defeat Ch. ${w.signatureBoss} boss`;
  if (CHALLENGE_LIST.some((c) => c.firstClearReward.some((r) => r.id === id))) return 'Boss Challenge';
  const fixed = MISSIONS.find((m) => m.firstClearReward?.some((r) => r.id === id) || m.tutorialChest === id);
  return fixed ? `Clear ${fixed.chapter}-${fixed.index}` : 'Chests / tokens';
}

register('armory', (params) => {
  const pushed = !!params?.pushed;
  const el = h('div', { class: 'collection-screen' + (pushed ? ' pushed' : '') });
  const head = h('div', { class: 'col-head page-head' });
  const filters = h('div', { class: 'col-filters scroll-x' });
  const grid = h('div', { class: 'col-grid scroll-y' });
  const scrim = h('div', { class: 'col-scrim' });
  const detail = h('div', { class: 'col-detail panel' });
  el.append(head, filters, grid, scrim, detail);
  // The grid reserves room for the collapsed footer bar so its last row can always scroll clear of it.
  if ('ResizeObserver' in window) new ResizeObserver(() => { if (!sheetOpen) el.style.setProperty('--detail-h', `${detail.offsetHeight}px`); }).observe(detail);

  let fam: WeaponFamily | 'all' = 'all';
  let sel = String(params?.focus && getWeapon(String(params.focus)) ? params.focus : store.save.loadout.weapon);
  let moreOpen = false;
  // Grid first: the detail starts as a one-row footer bar; tap it, its handle or drag up to open the full sheet.
  let sheetOpen = false;
  let scrollToSel = true;
  let shownSave: unknown = null;
  // The grid's own last scroll offset (M-12): a parked (display:none) screen reads scrollTop as 0, so a rebuild
  // on return restores from this instead of from the live element.
  let gridY = 0;
  grid.addEventListener('scroll', () => { if (grid.clientHeight) gridY = grid.scrollTop; }, { passive: true });

  const renderHead = () => {
    const tokens = h('button', { class: 'token-pill', 'data-fly': 'tokens', type: 'button', 'aria-label': `${store.save.tokens} tokens. Open token catalog`, onclick: () => openCatalog(() => renderAll()) },
      h('span', { class: 'coin' }), h('b', { class: 'num' }, compactNum(store.save.tokens)));
    head.replaceChildren(
      h('div', { class: 'ph-slot ph-l' }, pushed ? iconBtn('back', 'Back', () => app.back(), 'sm') : null),
      h('div', { class: 'ribbon-wrap' }, h('h1', { class: 'ribbon' }, 'Armory')),
      h('div', { class: 'ph-slot ph-r' }, tokens));
  };

  const renderFilters = () => {
    filters.replaceChildren(...FAMILIES.map((f) => h('button', { class: 'chip' + (f === fam ? ' on' : ''), type: 'button', 'aria-pressed': String(f === fam),
      onclick: () => {
        if (fam === f) return;
        fam = f; sfx('tick'); buzz(5); renderFilters(); gridY = 0; grid.scrollTop = 0;
        // The detail sheet follows the filter (M-24): keep the selection if it is in the family, else show the
        // equipped weapon of that family, else its first owned one, else its first card.
        const inFam = (id: string) => f === 'all' || getWeapon(id)?.family === f;
        if (!inFam(sel)) {
          const s = store.save;
          const list = WEAPONS.filter((w) => inFam(w.id));
          sel = (inFam(s.loadout.weapon) ? s.loadout.weapon : list.find((w) => s.ownedWeapons.includes(w.id))?.id ?? list[0]?.id) ?? sel;
          renderGrid(); renderDetail();
        } else renderGrid();
      } }, f === 'all' ? 'All' : familyLabel(f))));
  };

  const renderGrid = () => {
    const s = store.save;
    const list = WEAPONS.filter((w) => fam === 'all' || w.family === fam)
      .slice().sort((a, b) => (Number(s.ownedWeapons.includes(b.id)) - Number(s.ownedWeapons.includes(a.id))) || a.region - b.region || RARITY_ORDER[a.rarity] - RARITY_ORDER[b.rarity]);
    const owned = WEAPONS.filter((w) => s.ownedWeapons.includes(w.id)).length;
    const keep = gridY;
    const cards = list.map((w) => {
      const have = s.ownedWeapons.includes(w.id);
      const hidden = !have && w.region > highestUnlockedChapter(s);
      const card = itemCard(w.id, {
        selected: w.id === sel, locked: !have, hidden, isNew: s.newItems.includes(w.id), size: window.innerHeight <= 640 ? 64 : 84,
        lockText: have ? undefined : (hidden ? 'Undiscovered' : shortSource(w.id)),
        label: hidden ? '???' : w.name,
        onClick: () => { sel = w.id; if (store.save.newItems.includes(w.id)) store.set(markSeen(store.save, w.id)); renderGrid(); renderDetail(); },
      });
      if (have && !hidden) { const rb = rankBadge(w.id); if (rb) card.appendChild(rb); applyAura(card, w.id); }
      // Equipped is its own tag, distinct from the selection ring and from NEW.
      card.querySelector('.check')?.remove();
      if (w.id === s.loadout.weapon) { card.classList.add('equipped'); card.appendChild(h('span', { class: 'eq' }, 'Equipped')); }
      // Compare: an owned weapon that out-damages the equipped one says so on its card (lower ATK stays neutral: a sidegrade).
      else if (have && !hidden) {
        const gain = weaponAttack(s, w.id) - weaponAttack(s, s.loadout.weapon);
        if (gain >= 0.1) card.appendChild(h('span', { class: 'cmp-chip up', 'aria-hidden': 'true' }, `▲ +${gain.toFixed(1).replace(/\.0$/, '')} ATK`));
      }
      card.setAttribute('aria-label', `${hidden ? 'Undiscovered weapon' : w.name}${w.id === s.loadout.weapon ? ', equipped' : ''}${have ? '' : ', not owned'}${s.newItems.includes(w.id) ? ', new' : ''}`);
      return card;
    });
    grid.replaceChildren(h('div', { class: 'col-count' }, `${owned} / ${WEAPONS.length} weapons`), ...cards);
    watchShine(grid, cards);
    grid.scrollTop = keep;
    // If the screen is still parked the assignment above is ignored; apply it again once it is laid out.
    if (!grid.clientHeight) requestAnimationFrame(() => { if (gridY === keep) grid.scrollTop = keep; });
    if (scrollToSel) {
      scrollToSel = false;
      requestAnimationFrame(() => {
        const c = grid.querySelector('.card.sel') as HTMLElement | null;
        if (!c) return;
        const room = grid.clientHeight - detail.offsetHeight;
        if (c.offsetTop + c.offsetHeight > grid.scrollTop + room || c.offsetTop < grid.scrollTop) grid.scrollTop = Math.max(0, c.offsetTop - 8);
      });
    }
  };

  const setSheet = (open: boolean, focusIt = true) => {
    if (sheetOpen === open) return;
    sheetOpen = open; sfx('tick'); buzz(5);
    renderDetail();
    if (focusIt) (detail.querySelector(open ? '.col-collapse' : '.col-open') as HTMLElement | null)?.focus({ preventScroll: true });
  };
  scrim.addEventListener('click', () => setSheet(false));

  /** Drag the handle or bar up to open, down to close. */
  const dragSheet = (target: HTMLElement) => {
    let y0 = 0; let id = -1;
    target.addEventListener('pointerdown', (e) => { y0 = e.clientY; id = e.pointerId; });
    target.addEventListener('pointermove', (e) => {
      if (e.pointerId !== id) return;
      const dy = e.clientY - y0;
      if (!sheetOpen && dy < -24) { id = -1; setSheet(true, false); } else if (sheetOpen && dy > 28) { id = -1; setSheet(false, false); }
    });
    target.addEventListener('pointerup', () => { id = -1; });
    target.addEventListener('pointercancel', () => { id = -1; });
  };

  const renderDetail = () => {
    const s = store.save;
    const w = getWeapon(sel)!;
    const eq = getWeapon(s.loadout.weapon)!;
    const have = s.ownedWeapons.includes(w.id);
    const hidden = !have && w.region > highestUnlockedChapter(s);
    const isEq = s.loadout.weapon === w.id;
    const mi = masteryInfo(s, w.id);
    const atk = weaponAttack(s, w.id);
    const eqAtk = weaponAttack(s, eq.id);
    const fmt = (n: number) => n.toFixed(1).replace(/\.0$/, '');
    const next = mi.nextThreshold ?? MASTERY_THRESHOLDS[2];
    const prevT = mi.level === 0 ? 0 : MASTERY_THRESHOLDS[mi.level - 1];
    const pct = mi.mastered ? 100 : Math.round(((mi.points - prevT) / (next - prevT)) * 100);
    el.classList.toggle('sheet-open', sheetOpen);
    detail.classList.toggle('expanded', sheetOpen);

    const p = pursuitInfo(s);
    const isGoal = p.itemId === w.id;
    const tryBtn = button('Try', 'plum sm try', () => app.push('combat', { practice: w.id }), 'swords');
    tryBtn.setAttribute('aria-label', `Try ${hidden ? 'this weapon' : w.name}`);
    if (hidden) tryBtn.classList.add('disabled');
    const actions = h('div', { class: 'col-actions' });
    let main: HTMLElement | null = null;
    if (have) {
      actions.classList.add('two');
      main = isEq ? button('Equipped', 'sm state', () => undefined, 'check') : button('Equip', 'sm glow', () => {
        const r = equip(store.save, { weapon: w.id });
        if (!r.ok) return;
        store.set(r.save); sfx('equip'); buzz(20);
        if (pushed) app.back(); else { toast(`${w.name} equipped`); renderAll(); }
      });
      if (isEq) main.setAttribute('aria-label', `${w.name} is equipped`);
      actions.append(tryBtn, main);
    } else {
      const entry = catalog(s).find((e) => e.id === w.id);
      const goalBtn = button(isGoal ? 'Goal set' : 'Set goal', 'plum sm goal-btn' + (isGoal ? ' state' : ''), () => {
        store.set(setPursuit(store.save, w.id)); sfx('equip'); toast(`Goal: ${w.name}`); renderDetail();
      }, isGoal ? 'check' : 'star');
      goalBtn.setAttribute('aria-label', isGoal ? `${w.name} is your goal` : `Set ${w.name} as your goal`);
      if (entry && entry.purchasable) { main = button(`Buy ${entry.price}`, 'gold sm', () => confirmBuy(w.id, entry.price, () => renderAll())); actions.append(tryBtn, goalBtn, main); }
      else { actions.classList.add('two'); main = goalBtn; actions.append(tryBtn, goalBtn); }
    }

    if (!sheetOpen) {
      // Footer bar (96 px): thumb, name, rarity, attack, the main action and Try, plus a handle that opens the sheet.
      detail.classList.remove('open');
      const info = h('button', { class: 'col-bar-main col-open', type: 'button', 'aria-expanded': 'false', 'aria-label': `Show details for ${hidden ? 'this weapon' : w.name}` },
        h('span', { class: `cm-art r-${w.rarity}` }, hidden ? h('span', { class: 'qmark display' }, '?') : itemArt(w.id, 44)),
        h('span', { class: 'cm-txt' }, h('b', { class: 'display' }, hidden ? '???' : w.name),
          h('span', { class: `cm-meta r-${w.rarity}` }, h('span', { class: 'cm-rar' }, hidden ? 'Undiscovered' : w.rarity))));
      info.addEventListener('click', () => setSheet(true));
      const grab = h('span', { class: 'col-grab', 'aria-hidden': 'true' });
      dragSheet(info); dragSheet(grab);
      detail.replaceChildren(grab, h('div', { class: 'col-mini' }, info, h('div', { class: 'cm-act' }, tryBtn, main)));
      return;
    }

    // ---- compare with what is equipped: attack and family ability
    const d = atk - eqAtk;
    const atkCell = h('div', { class: 'cmp-cell' }, h('small', null, isEq ? 'Attack' : 'Attack vs equipped'),
      h('b', { class: 'num' }, fmt(atk), isEq ? '' : h('span', { class: d > 0 ? 'up' : d < 0 ? 'down' : 'same' }, ` ${d > 0 ? '+' : d < 0 ? '−' : '±'}${fmt(Math.abs(d))}`)));
    const sameFam = w.family === eq.family;
    const famCell = h('div', { class: 'cmp-cell' }, h('small', null, familyLabel(w.family)),
      h('span', null, hidden ? '—' : FAMILY_SHORT[w.family]),
      !isEq && !hidden ? h('span', { class: 'same' }, sameFam ? 'Same ability as equipped' : `Equipped: ${FAMILY_SHORT[eq.family]}`) : null);
    const mst = masteryStatus(s, w.id);
    const nxt = nextReward(mst);
    const mastery = h('button', { class: 'col-mastery-btn' + (mst.claimable.length ? ' ready' : ''), type: 'button',
      'aria-label': `${w.name} mastery: rank ${mst.rank} ${mst.name}${mst.claimable.length ? `, ${mst.claimable.length} reward ready` : ''}. Open Mastery` },
      rankCrest(mst.rank, { size: 44, progress: mst.progress }),
      h('span', { class: 'cmb-txt' }, h('b', null, mst.title ?? mst.name),
        h('small', null, mst.maxed ? `${mst.xp} XP · Max rank` : `${mst.xp - mst.floor} / ${mst.next! - mst.floor} XP${nxt ? ` · Next: ${rewardText(nxt.reward)}` : ''}`)),
      mst.claimable.length ? h('i', { class: 'mst-dot', 'aria-hidden': 'true' }) : h('span', { class: 'cmb-go' }, 'Mastery'));
    mastery.addEventListener('click', () => openMastery(w.id));
    const perk = h('div', { class: 'col-perk' }, svg(ICONS.bolt, 'ico'), h('span', null, hidden ? 'Discover its region to reveal this weapon.' : `${w.description} ${FAMILY_PERK[w.family]}`));
    const collapse = h('button', { class: 'icon-btn col-collapse', type: 'button', 'aria-expanded': 'true', 'aria-label': 'Collapse details' });
    collapse.appendChild(svg(ICONS.back, 'ico chev'));
    collapse.addEventListener('click', () => setSheet(false));
    const moreBtn = h('button', { class: 'dr-more col-more', type: 'button', 'aria-expanded': String(moreOpen) },
      h('span', null, have ? 'Mastery & ability details' : 'Ability details'), svg(ICONS.back, 'ico chev'));
    moreBtn.addEventListener('click', () => { moreOpen = !moreOpen; sfx('tick'); detail.classList.toggle('open', moreOpen); moreBtn.setAttribute('aria-expanded', String(moreOpen)); });
    detail.classList.toggle('open', moreOpen);
    const grab = h('span', { class: 'col-grab', 'aria-hidden': 'true' });
    dragSheet(grab);
    detail.replaceChildren(
      grab,
      h('div', { class: `col-art r-${w.rarity}` }, hidden ? h('div', { class: 'qmark display' }, '?') : itemArt(w.id, 60)),
      h('div', { class: 'col-info' },
        h('div', { class: 'col-title' }, h('b', { class: 'display' }, hidden ? '???' : w.name)),
        h('div', { class: 'col-sub' }, rarityTag(w.rarity), ' ', `${familyLabel(w.family)}`),
        !have ? h('div', { class: 'col-src short' }, svg(ICONS.lock, 'ico'), h('span', null, weaponSource(w.id))) : null),
      h('div', { class: 'col-compare' }, atkCell, famCell),
      moreBtn,
      h('div', { class: 'col-extra' }, have ? mastery : null, perk),
      actions, collapse);
  };

  const renderAll = () => { shownSave = store.save; renderHead(); renderGrid(); renderDetail(); };

  return {
    el,
    tab: 'armory',
    onParams: (p) => {
      // A family filter passed by an old `collection` link is kept; a focus request shows that weapon.
      if (p.family && FAMILIES.includes(p.family as WeaponFamily)) { fam = p.family as WeaponFamily; renderFilters(); }
      if (p.focus && getWeapon(String(p.focus))) { sel = String(p.focus); fam = 'all'; scrollToSel = true; renderFilters(); }
    },
    onShow: () => {
      playMusic('home');
      // A warm return with an unchanged save keeps the existing cards (no rebuild of the whole grid).
      if (shownSave === store.save && !scrollToSel) return;
      shownSave = store.save;
      sheetOpen = false;
      renderFilters();
      renderAll();
    },
  };
});

export function confirmBuy(id: string, price: number, done: () => void): void {
  const box = h('div', { class: 'panel', style: { display: 'grid', gap: '12px', justifyItems: 'center', textAlign: 'center' } },
    ribbon('Token catalog', true),
    itemArt(id, 120),
    h('div', null, h('b', { class: 'display', style: { fontSize: '22px' } }, itemName(id)), ' ', rarityTag(itemRarity(id)!)),
    h('p', { style: { margin: '0' } }, `Spend ${price} tokens? You have ${store.save.tokens}.`),
    h('div', { style: { display: 'flex', gap: '10px' } },
      button('Cancel', 'plum sm', () => closeModal()),
      button(`Buy • ${price}`, 'gold sm', () => {
        const r = buy(store.save, id);
        closeModal();
        if (r.ok) { store.set(r.save); sfx('coin'); buzz(25); toast(`${itemName(id)} added to your collection`); done(); }
        else toast('Not enough tokens');
      })));
  openModal(box);
}

export function openCatalog(done: () => void): void {
  const s = store.save;
  const entries = catalog(s).filter((e) => e.reason !== 'region_locked' && e.reason !== 'owned');
  const list = h('div', { class: 'cat-list' }, ...(entries.length ? entries.map((e) => {
    const row = h('div', { class: 'cat-row' },
      h('div', { class: `cat-art r-${e.rarity}` }, itemArt(e.id, 52)),
      h('div', { class: 'cat-text' }, h('b', null, itemName(e.id)), h('span', null, e.kind === 'skin' ? `${getSkin(e.id)?.hero ?? ''} skin` : familyLabel(getWeapon(e.id)!.family)),
        e.reason === 'not_in_pool' ? h('small', null, 'Unlocks after its boss') : e.reason === 'hero_locked' ? h('small', null, 'Unlock the hero first') : null),
      button(`${e.price}`, 'gold sm' + (e.purchasable ? '' : ' disabled'), () => { closeModal(); confirmBuy(e.id, e.price, done); }));
    return row;
  }) : [h('p', null, 'Everything in your discovered regions is owned. Discover new regions to expand the catalog.')]));
  const box = h('div', { class: 'panel cat', style: { display: 'grid', gap: '10px' } },
    ribbon('Token catalog', true),
    h('div', { class: 'cat-balance' }, h('span', { class: 'coin' }), h('b', { class: 'num' }, `${s.tokens} tokens`)),
    h('p', { class: 'cat-note' }, TOKEN_RATE_TEXT),
    list,
    button('Close', 'plum sm', () => closeModal()));
  openModal(box);
}
