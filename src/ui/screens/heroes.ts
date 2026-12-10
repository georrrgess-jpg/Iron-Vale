/**
 * Heroes: hall stage with the selected hero on the pedestal, Heroes / Skins tabs, a card row,
 * one ability explanation, and a single primary action (Equip / Use Skin). Locked heroes and skins
 * state their exact unlock condition. Selecting a skin previews it (idle, then a short swing).
 */
import { h, svg, anim } from '../dom';
import { register, app } from '../../app/app';
import { store } from '../../app/store';
import { img } from '../../game/assets';
import { sfx, buzz, playMusic } from '../../game/audio';
import { ICONS } from '../icons';
import { button, iconBtn, rarityTag, stage, openSettings } from '../components';
import { CHALLENGE_LIST, challengeRecord } from '../core_adapters';
import { buildRig } from '../rig';
import { bodyThumb } from './preview';
import { HEROES, SKINS, getHero, getSkin, getWeapon } from '../../core/content/items';
import { CHAPTERS, chapterMissions, isMissionCleared } from '../../core/content/campaign';
import { equip, markSeen, chapterStars } from '../../core/progression';
import { catalog } from '../../core/chest';
import { confirmBuy } from './collection';
import type { HeroId } from '../../core/types';

const ABILITY_ICON: Record<string, keyof typeof ICONS> = { brace: 'shield', shell: 'shield', focus: 'eye', lantern: 'bolt', ward: 'heart', swap: 'dice' };

register('heroes', (params) => {
  const pushed = !!params?.pushed;
  const el = h('div', { class: 'heroes-screen' + (pushed ? ' pushed' : '') });
  const st = stage('bg_hall', 1080 / 1910);
  const holder = h('div', { style: { position: 'absolute', inset: '0' } });
  st.el.appendChild(holder);
  const head = h('div', { class: 'hs-head' });
  const panel = h('div', { class: 'hs-panel' });
  el.append(st.el, head, panel);

  let tab: 'heroes' | 'skins' = params?.tab === 'skins' ? 'skins' : 'heroes';
  let heroSel: HeroId = store.save.loadout.hero;
  let skinSel: string = store.save.loadout.skin;
  let rig: HTMLElement | null = null;
  const loadoutKey = () => `${store.save.loadout.hero}|${store.save.loadout.skin}`;
  let lastLoadout = loadoutKey();
  let shownKey = '';

  const previewSkin = () => (tab === 'skins' ? skinSel : (heroSel === store.save.loadout.hero ? store.save.loadout.skin : (store.save.heroLoadouts[heroSel]?.skin ?? defaultSkin(heroSel))));
  const unlocked = (id: HeroId) => store.save.unlockedHeroes.includes(id);

  const drawRig = (swing = false) => {
    const W = parseFloat(st.el.style.width) || st.el.clientWidth;
    const H = parseFloat(st.el.style.height) || st.el.clientHeight;
    if (!H) return;
    const visH = Math.min(H, el.clientHeight);
    const lo = store.save.loadout;
    const weapon = heroSel === lo.hero ? lo.weapon : (store.save.heroLoadouts[heroSel]?.weapon ?? lo.weapon);
    rig?.remove();
    // Stand the hero between the header and the panel so the preview is never hidden on short screens.
    const panelTop = panel.offsetTop || el.clientHeight * 0.6;
    const ribbonShown = getComputedStyle(head.querySelector('.ribbon-wrap') ?? head).visibility !== 'hidden';
    const headBottom = ribbonShown ? head.offsetTop + head.offsetHeight : head.offsetTop + 8;
    // Big hero: the panel's soft top fade covers the boots, so the figure can rise to just under the header.
    const SINK = 0.12;
    const topLimit = ribbonShown ? headBottom - 8 : headBottom;
    const height = Math.max(70, Math.min(visH * 0.62, (panelTop - topLimit) / (1 - SINK)));
    const footEl = Math.min(el.clientHeight * 0.9, topLimit + height);
    rig = buildRig({ hero: heroSel, skin: previewSkin(), weapon, family: getWeapon(weapon)?.family, pose: swing ? 'attack' : 'idle', height, breathe: !swing });
    const rw = parseFloat(rig.style.width), rh = parseFloat(rig.style.height);
    const top = (H - el.clientHeight) / 2;
    const foot = top + footEl;
    Object.assign(rig.style, { left: `${W / 2 - rw / 2 + (swing ? -rw * 0.12 : 0)}px`, top: `${foot - rh}px` });
    // Locked heroes still show their real look (dimmed), so the preview matches what unlocks.
    if (!unlocked(heroSel)) rig.style.filter = 'saturate(.4) brightness(.7)';
    holder.appendChild(rig);
    anim(rig, [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 220, easing: 'ease-out' });
  };

  const swingPreview = () => {
    drawRig(true);
    sfx('strike');
    window.setTimeout(() => drawRig(false), 650);
  };

  const render = () => {
    const s = store.save;
    head.replaceChildren(
      pushed ? iconBtn('back', 'Back', () => app.back(), 'sm') : h('span', { style: { width: '44px' } }),
      h('div', { class: 'ribbon-wrap' }, h('h1', { class: 'ribbon' }, 'Heroes')),
      pushed ? h('span', { style: { width: '44px' } }) : iconBtn('gear', 'Settings', () => openSettings(), 'round'));

    const seg = h('div', { class: 'seg', role: 'tablist' },
      ...(['heroes', 'skins'] as const).map((t) => h('button', { class: 'seg-b' + (tab === t ? ' on' : ''), role: 'tab', 'aria-selected': String(tab === t), type: 'button',
        onclick: () => { if (tab === t) return; tab = t; sfx('tap'); buzz(6); if (t === 'skins') skinSel = previewSkin(); render(); drawRig(); } }, t === 'heroes' ? 'Heroes' : 'Skins')));

    const row = h('div', { class: 'hs-row scroll-x' });
    let info: HTMLElement;
    let action: HTMLElement;
    if (tab === 'heroes') {
      for (const hd of HEROES) {
        const open = unlocked(hd.id);
        const card = h('button', { class: 'card hs-card' + (hd.id === heroSel ? ' sel' : '') + (open ? '' : ' locked'), type: 'button', 'aria-pressed': String(hd.id === heroSel) },
          h('div', { class: 'hs-art' }, h('img', { src: img(bodyThumb(hd.id, s.heroLoadouts[hd.id]?.skin ?? defaultSkin(hd.id))), alt: '' })),
          h('span', { class: 'name' }, hd.name));
        if (!open) card.appendChild(lockBadge(`Clear Ch. ${hd.unlockChapter}`));
        if (hd.id === s.loadout.hero) { const c = h('span', { class: 'check' }); c.innerHTML = ICONS.check; card.appendChild(c); }
        if (s.newItems.includes(hd.id)) card.appendChild(h('span', { class: 'new' }, 'NEW'));
        card.addEventListener('click', () => { heroSel = hd.id; sfx('tick'); buzz(6); if (s.newItems.includes(hd.id)) store.set(markSeen(store.save, hd.id)); render(); drawRig(); });
        row.appendChild(card);
      }
      const hd = getHero(heroSel)!;
      const ico = svg(ICONS[ABILITY_ICON[hd.ability.id] ?? 'shield'], 'ico');
      info = h('div', { class: 'hs-info' },
        h('div', { class: 'hs-name' }, h('b', { class: 'display' }, hd.name), h('span', null, hd.identity)),
        h('div', { class: 'hs-ability' }, ico, h('div', null, h('b', null, hd.ability.name), h('span', null, hd.ability.description))));
      if (!unlocked(heroSel)) {
        const meta = CHAPTERS[hd.unlockChapter - 1];
        const done = chapterMissions(hd.unlockChapter).filter((m) => isMissionCleared(s, m.id)).length;
        action = unlockBar(`Defeat ${meta.boss} (${meta.id}-8)`, `Chapter ${meta.id} ${meta.region}: ${done}/8 missions cleared`, done / 8);
      } else if (heroSel === s.loadout.hero) action = button('Equipped', 'wide state', () => undefined);
      else action = button('Equip', 'big wide glow', () => {
        const r = equip(store.save, { hero: heroSel });
        if (r.ok) { store.set(r.save); sfx('equip'); buzz(20); render(); drawRig(); }
      });
    } else {
      const skins = SKINS.filter((k) => k.hero === heroSel);
      for (const k of skins) {
        const owned = s.ownedSkins.includes(k.id);
        const inUse = s.loadout.skin === k.id || (s.heroLoadouts[heroSel]?.skin === k.id && heroSel !== s.loadout.hero);
        const card = h('button', { class: `card hs-card r-${k.rarity}` + (k.id === skinSel ? ' sel' : '') + (owned ? '' : ' locked'), type: 'button', 'aria-pressed': String(k.id === skinSel) },
          h('div', { class: 'hs-art' }, h('img', { src: img(bodyThumb(k.hero, k.id)), alt: '' })),
          h('span', { class: 'name' }, k.name));
        if (!owned) card.appendChild(lockBadge(shortUnlock(k.source, k.unlockText)));
        if (inUse) { const c = h('span', { class: 'check' }); c.innerHTML = ICONS.check; card.appendChild(c); }
        if (s.newItems.includes(k.id)) card.appendChild(h('span', { class: 'new' }, 'NEW'));
        card.addEventListener('click', () => {
          skinSel = k.id; sfx('tick'); buzz(6);
          if (s.newItems.includes(k.id)) store.set(markSeen(store.save, k.id));
          render(); swingPreview();
        });
        row.appendChild(card);
      }
      const k = getSkin(skinSel) ?? skins[0];
      const owned = s.ownedSkins.includes(k.id);
      info = h('div', { class: 'hs-info' },
        h('div', { class: 'hs-name' }, h('b', { class: 'display' }, k.name), rarityTag(k.rarity)),
        owned ? h('div', { class: 'hs-ability' }, svg(ICONS.check, 'ico'), h('div', null, h('b', null, 'Owned'), h('span', null, 'Cosmetic only: changes appearance, never stats.'))) : null);
      const entry = owned ? undefined : catalog(s).find((e) => e.id === k.id);
      if (!unlocked(heroSel)) action = unlockBar(`Unlock ${getHero(heroSel)!.name} first`, k.unlockText);
      else if (!owned && entry?.purchasable) {
        action = h('div', { class: 'hs-buy' }, unlockBar('How to unlock', k.unlockText),
          button(`Buy • ${entry.price}`, 'gold wide', () => confirmBuy(k.id, entry.price, () => { render(); drawRig(); })));
      } else if (!owned) action = unlockBar('How to unlock', k.unlockText, ...skinProgress(k.id, k.source));
      else if (s.loadout.skin === k.id) action = button('In use', 'wide state', () => undefined);
      else action = button('Use skin', 'big wide glow', () => {
        let next = store.save;
        if (heroSel !== next.loadout.hero) { const r = equip(next, { hero: heroSel }); if (!r.ok) return; next = r.save; }
        const r = equip(next, { skin: k.id });
        if (r.ok) { store.set(r.save); sfx('skin'); buzz(20); render(); drawRig(); }
      });
    }
    panel.replaceChildren(seg, row, info, action);
    requestAnimationFrame(() => {
      // Scroll only the card row; scrollIntoView would also shift the screen itself sideways.
      const sel = row.querySelector('.sel') as HTMLElement | null;
      if (sel) row.scrollLeft = sel.offsetLeft - (row.clientWidth - sel.offsetWidth) / 2;
    });
  };

  const onResize = () => { st.layout(); drawRig(); };
  return {
    el,
    tab: 'heroes',
    onParams: (p) => {
      if (p.tab === 'skins' || p.tab === 'heroes') { tab = p.tab; if (tab === 'skins') skinSel = previewSkin(); shownKey = ''; }
    },
    onShow: () => {
      playMusic('home');
      // Re-entering the tab keeps the selected hero/skin and tab; a changed loadout re-syncs it.
      if (!unlocked(heroSel)) { /* keep browsing a locked hero */ } else if (lastLoadout !== loadoutKey()) { heroSel = store.save.loadout.hero; skinSel = store.save.loadout.skin; }
      lastLoadout = loadoutKey();
      render();
      // Returning to the tab keeps the existing figure unless what it shows has changed.
      requestAnimationFrame(() => {
        const key = `${heroSel}|${previewSkin()}|${store.save.loadout.weapon}|${el.clientWidth}x${el.clientHeight}|${panel.offsetTop}`;
        if (key === shownKey && rig) return;
        shownKey = key; st.layout(); drawRig();
      });
      window.addEventListener('resize', onResize);
    },
    onHide: () => window.removeEventListener('resize', onResize),
  };
});

function defaultSkin(hero: HeroId): string {
  return SKINS.find((k) => k.hero === hero && k.source === 'default')?.id ?? `${hero}_default`;
}

function shortUnlock(source: string, text: string): string {
  if (source === 'mastery') return 'Ch. 2 mastery';
  if (source === 'challenge') return 'Boss challenges';
  if (source === 'milestone' && /(\d+) stars in Chapter (\d+)/i.test(text)) return `Ch. ${/Chapter (\d+)/i.exec(text)![1]} all stars`;
  if (source === 'milestone') return text.replace(/^First clear of /, 'Clear ').replace(/\.$/, '').replace(/ Banner Walk$/, '');
  if (source === 'chest') return 'Chests / tokens';
  return 'Locked';
}

export function lockBadge(text: string): HTMLElement {
  const b = h('div', { class: 'lock-badge' });
  b.appendChild(svg(ICONS.lock, 'ico'));
  b.appendChild(h('span', null, text));
  return b;
}

/** Unlock condition with optional progress (fraction 0..1 and caption). */
function unlockBar(title: string, text: string, frac?: number, caption?: string): HTMLElement {
  const box = h('div', { class: 'hs-unlock' }, svg(ICONS.lock, 'ico'), h('div', { style: { flex: '1' } }, h('b', null, title), h('div', null, text),
    frac !== undefined ? h('div', { class: 'hs-progress' }, h('div', { class: 'bar thin' }, h('i', { style: { width: `${Math.round(Math.min(1, frac) * 100)}%` } })), h('span', { class: 'num' }, caption ?? `${Math.round(frac * 100)}%`)) : null));
  return box;
}

/** Progress toward a non-chest skin unlock. */
function skinProgress(id: string, source: string): [number?, string?] {
  const s = store.save;
  if (source === 'mastery') { const n = chapterStars(s, 2); return [n / 24, `${n}/24 stars`]; }
  if (source === 'challenge') {
    const n = CHALLENGE_LIST.filter((c) => challengeRecord(s, c.id).cleared).length;
    return [n / CHALLENGE_LIST.length, `${n}/${CHALLENGE_LIST.length} challenges cleared`];
  }
  const starGoal = /(\d+) stars in Chapter (\d+)/i.exec(getSkin(id)?.unlockText ?? '');
  if (source === 'milestone' && starGoal) { const n = chapterStars(s, Number(starGoal[2])); const of = Number(starGoal[1]); return [n / of, `${n}/${of} stars`]; }
  if (source === 'milestone') {
    const m = /(\d+)-(\d+)/.exec(getSkin(id)?.unlockText ?? '');
    if (m) { const done = isMissionCleared(s, `c${m[1]}m${m[2]}`); return [done ? 1 : 0, done ? 'Cleared' : 'Not cleared yet']; }
  }
  return [];
}

export function lockedBar(text: string): HTMLElement {
  return h('div', { class: 'locked-bar' }, svg(ICONS.lock, 'ico'), h('span', null, text));
}
