/**
 * Heroes: hall stage with the selected hero on the pedestal, Heroes / Skins tabs, a card row,
 * one ability explanation, and a single primary action (Equip / Use Skin). Locked heroes and skins
 * state their exact unlock condition. Selecting a skin previews it (idle, then a short swing).
 */
import { h, svg, anim } from '../dom';
import { register, app, tabBar } from '../../app/app';
import { store } from '../../app/store';
import { img } from '../../game/assets';
import { sfx, buzz, playMusic } from '../../game/audio';
import { ICONS } from '../icons';
import { button, iconBtn, rarityTag, stage } from '../components';
import { buildRig } from '../rig';
import { bodyThumb } from './preview';
import { HEROES, SKINS, getHero, getSkin, getWeapon } from '../../core/content/items';
import { CHAPTERS } from '../../core/content/campaign';
import { equip, markSeen } from '../../core/progression';
import type { HeroId } from '../../core/types';

const ABILITY_ICON: Record<string, keyof typeof ICONS> = { brace: 'shield', shell: 'shield', focus: 'eye', lantern: 'bolt', ward: 'heart', swap: 'dice' };

register('heroes', (params) => {
  const pushed = !!params?.pushed;
  const el = h('div', { class: 'heroes-screen' });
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
    rig = buildRig({ hero: heroSel, skin: previewSkin(), weapon, family: getWeapon(weapon)?.family, pose: swing ? 'attack' : 'idle', height: visH * 0.34, breathe: !swing });
    const rw = parseFloat(rig.style.width), rh = parseFloat(rig.style.height);
    // pedestal top sits at ~57% of the hall painting; keep it inside the visible part.
    const top = (H - el.clientHeight) / 2;
    const foot = top + el.clientHeight * 0.47;
    Object.assign(rig.style, { left: `${W / 2 - rw / 2 + (swing ? -rw * 0.12 : 0)}px`, top: `${foot - rh}px` });
    if (!unlocked(heroSel)) rig.style.filter = 'brightness(0) opacity(.6)';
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
      h('span', { style: { width: '44px' } }));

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
        action = lockedBar(`Defeat ${meta.boss} (${meta.id}-8) to unlock ${hd.name}`);
      } else if (heroSel === s.loadout.hero) action = button('Equipped', 'wide plum disabled', () => undefined);
      else action = button('Equip', 'big wide glow', () => {
        const r = equip(store.save, { hero: heroSel });
        if (r.ok) { store.set(r.save); sfx('reveal'); buzz(20); render(); drawRig(); }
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
        h('div', { class: 'hs-ability' }, svg(ICONS[owned ? 'check' : 'lock'], 'ico'), h('div', null, h('b', null, owned ? 'Owned' : 'How to unlock'), h('span', null, owned ? 'Cosmetic only: changes appearance, never stats.' : k.unlockText))));
      if (!unlocked(heroSel)) action = lockedBar(`Unlock ${getHero(heroSel)!.name} to use skins`);
      else if (!owned) action = lockedBar(k.unlockText);
      else if (s.loadout.skin === k.id) action = button('In Use', 'wide plum disabled', () => undefined);
      else action = button('Use Skin', 'big wide glow', () => {
        let next = store.save;
        if (heroSel !== next.loadout.hero) { const r = equip(next, { hero: heroSel }); if (!r.ok) return; next = r.save; }
        const r = equip(next, { skin: k.id });
        if (r.ok) { store.set(r.save); sfx('reveal'); buzz(20); render(); drawRig(); }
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
    onShow: () => {
      playMusic('menu');
      if (!pushed && !el.querySelector('.tabbar')) el.appendChild(tabBar('heroes'));
      el.classList.toggle('pushed', pushed);
      render();
      requestAnimationFrame(() => { st.layout(); drawRig(); });
      window.addEventListener('resize', onResize);
    },
    onHide: () => window.removeEventListener('resize', onResize),
  };
});

function defaultSkin(hero: HeroId): string {
  return SKINS.find((k) => k.hero === hero && k.source === 'default')?.id ?? `${hero}_default`;
}

function shortUnlock(source: string, text: string): string {
  if (source === 'mastery') return 'Ch. 2 Mastery';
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

export function lockedBar(text: string): HTMLElement {
  return h('div', { class: 'locked-bar' }, svg(ICONS.lock, 'ico'), h('span', null, text));
}
