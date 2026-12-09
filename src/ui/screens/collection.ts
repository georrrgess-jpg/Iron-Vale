/**
 * Collection: weapon cards (2 columns) with family filter, rarity borders, NEW markers, and a
 * selected-detail panel (attack, mastery, the family perk + trait, Preview = Try Weapon demo,
 * Equip). Unowned weapons show their exact source; a token catalog sells discovered-region items.
 * Opened from another screen (pushed), Equip returns there.
 */
import { h, svg, toast } from '../dom';
import { register, app, tabBar, openModal, closeModal } from '../../app/app';
import { store } from '../../app/store';
import { sfx, buzz, playMusic } from '../../game/audio';
import { ICONS } from '../icons';
import { button, iconBtn, itemArt, itemCard, rarityTag, familyLabel, FAMILY_PERK, ribbon } from '../components';
import { WEAPONS, getWeapon, itemName, itemRarity, getSkin } from '../../core/content/items';
import { CHAPTERS, highestUnlockedChapter, MISSIONS } from '../../core/content/campaign';
import { equip, markSeen, masteryInfo, weaponAttack, setPursuit, pursuitInfo } from '../../core/progression';
import { catalog, buy, TOKEN_RATE_TEXT, MASTERY_THRESHOLDS } from '../../core/chest';
import type { WeaponFamily } from '../../core/types';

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
  const fixed = MISSIONS.find((m) => m.firstClearReward?.some((r) => r.id === id) || m.tutorialChest === id);
  return fixed ? `Clear ${fixed.chapter}-${fixed.index} ${fixed.name} or Victory Chests` : 'Victory Chests or tokens';
}

register('collection', (params) => {
  const pushed = !!params?.pushed;
  const el = h('div', { class: 'collection-screen' });
  const head = h('div', { class: 'col-head' });
  const filters = h('div', { class: 'col-filters scroll-x' });
  const grid = h('div', { class: 'col-grid scroll-y' });
  const detail = h('div', { class: 'col-detail panel' });
  el.append(head, filters, grid, detail);

  let fam: WeaponFamily | 'all' = 'all';
  let sel = String(params?.focus && getWeapon(String(params.focus)) ? params.focus : store.save.loadout.weapon);

  const renderHead = () => {
    const tokens = h('button', { class: 'token-pill', type: 'button', 'aria-label': `${store.save.tokens} tokens. Open token catalog`, onclick: () => openCatalog(() => renderAll()) },
      h('span', { class: 'coin' }), h('b', { class: 'num' }, String(store.save.tokens)));
    head.replaceChildren(
      pushed ? iconBtn('back', 'Back', () => app.back(), 'sm') : h('span', { style: { width: '44px' } }),
      h('div', { class: 'ribbon-wrap' }, h('h1', { class: 'ribbon' }, 'Collection')),
      tokens);
  };

  const renderFilters = () => {
    filters.replaceChildren(...FAMILIES.map((f) => h('button', { class: 'chip' + (f === fam ? ' on' : ''), type: 'button', 'aria-pressed': String(f === fam),
      onclick: () => { fam = f; sfx('tick'); buzz(5); renderFilters(); renderGrid(); } }, f === 'all' ? 'All' : familyLabel(f))));
  };

  const renderGrid = () => {
    const s = store.save;
    const list = WEAPONS.filter((w) => fam === 'all' || w.family === fam)
      .slice().sort((a, b) => (Number(s.ownedWeapons.includes(b.id)) - Number(s.ownedWeapons.includes(a.id))) || a.region - b.region || RARITY_ORDER[a.rarity] - RARITY_ORDER[b.rarity]);
    const owned = WEAPONS.filter((w) => s.ownedWeapons.includes(w.id)).length;
    grid.replaceChildren(
      h('div', { class: 'col-count' }, `${owned} / ${WEAPONS.length} weapons`),
      ...list.map((w) => {
        const have = s.ownedWeapons.includes(w.id);
        const card = itemCard(w.id, {
          selected: w.id === sel, locked: !have, isNew: s.newItems.includes(w.id), size: 92,
          lockText: have ? undefined : (w.region > highestUnlockedChapter(s) ? '???' : 'Not owned'),
          label: w.region > highestUnlockedChapter(s) && !have ? '???' : w.name,
          onClick: () => { sel = w.id; if (store.save.newItems.includes(w.id)) store.set(markSeen(store.save, w.id)); renderGrid(); renderDetail(); },
        });
        if (w.id === s.loadout.weapon) card.classList.add('equipped');
        return card;
      }));
    requestAnimationFrame(() => (grid.querySelector('.card.sel') as HTMLElement | null)?.scrollIntoView({ block: 'nearest' }));
  };

  const renderDetail = () => {
    const s = store.save;
    const w = getWeapon(sel)!;
    const have = s.ownedWeapons.includes(w.id);
    const hidden = !have && w.region > highestUnlockedChapter(s);
    const mi = masteryInfo(s, w.id);
    const atk = weaponAttack(s, w.id);
    const next = mi.nextThreshold ?? MASTERY_THRESHOLDS[2];
    const prevT = mi.level === 0 ? 0 : MASTERY_THRESHOLDS[mi.level - 1];
    const pct = mi.mastered ? 100 : Math.round(((mi.points - prevT) / (next - prevT)) * 100);
    const mastery = h('div', { class: 'col-mastery' },
      h('span', null, mi.mastered ? 'Mastered' : `Mastery ${mi.level}`),
      h('div', { class: 'bar thin' }, h('i', { style: { width: `${pct}%` } })),
      h('span', { class: 'num' }, mi.mastered ? `×${mi.multiplier.toFixed(2)}` : `${mi.points}/${next}`));
    const perk = h('div', { class: 'col-perk' }, svg(ICONS.bolt, 'ico'), h('span', null, hidden ? 'Discover its region to reveal this weapon.' : w.description));
    const p = pursuitInfo(s);
    const actions = h('div', { class: 'col-actions' });
    const tryBtn = button('Preview', 'plum sm', () => app.push('combat', { practice: w.id }));
    if (hidden) tryBtn.classList.add('disabled');
    if (have) {
      const isEq = s.loadout.weapon === w.id;
      actions.append(tryBtn, isEq ? button('Equipped', 'sm disabled', () => undefined) : button('Equip', 'gold', () => {
        const r = equip(store.save, { weapon: w.id });
        if (!r.ok) return;
        store.set(r.save); sfx('reveal'); buzz(20);
        if (pushed) app.back(); else { toast(`${w.name} equipped`); renderAll(); }
      }));
    } else {
      const entry = catalog(s).find((e) => e.id === w.id);
      const goalBtn = button(p.itemId === w.id ? 'Goal set' : 'Set goal', 'plum sm' + (p.itemId === w.id ? ' disabled' : ''), () => {
        store.set(setPursuit(store.save, w.id)); toast(`Goal: ${w.name}`); renderDetail();
      });
      actions.append(tryBtn, hidden ? goalBtn : (entry && entry.purchasable ? button(`Buy • ${entry.price}`, 'gold sm', () => confirmBuy(w.id, entry.price, () => renderAll())) : goalBtn));
    }
    detail.replaceChildren(
      h('div', { class: `col-art r-${w.rarity}` }, hidden ? h('div', { class: 'qmark display' }, '?') : itemArt(w.id, 108, { locked: !have && false })),
      h('div', { class: 'col-info' },
        h('div', { class: 'col-title' }, h('b', { class: 'display' }, hidden ? '???' : w.name), rarityTag(w.rarity)),
        h('div', { class: 'col-sub' }, `${familyLabel(w.family)} • ATK ${atk.toFixed(1).replace(/\.0$/, '')}`),
        have ? mastery : h('div', { class: 'col-src' }, svg(ICONS.lock, 'ico'), h('span', null, weaponSource(w.id))),
        perk),
      actions);
  };

  const renderAll = () => { renderHead(); renderGrid(); renderDetail(); };

  return {
    el,
    tab: 'collection',
    onShow: () => {
      playMusic('menu');
      if (!pushed && !el.querySelector('.tabbar')) el.appendChild(tabBar('collection'));
      el.classList.toggle('pushed', pushed);
      renderFilters();
      renderAll();
    },
  };
});

function confirmBuy(id: string, price: number, done: () => void): void {
  const box = h('div', { class: 'panel', style: { display: 'grid', gap: '12px', justifyItems: 'center', textAlign: 'center' } },
    ribbon('Token Catalog', true),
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
    ribbon('Token Catalog', true),
    h('div', { class: 'cat-balance' }, h('span', { class: 'coin' }), h('b', { class: 'num' }, `${s.tokens} tokens`)),
    h('p', { class: 'cat-note' }, TOKEN_RATE_TEXT),
    list,
    button('Close', 'plum sm', () => closeModal()));
  openModal(box);
}
