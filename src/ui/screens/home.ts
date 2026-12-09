import { h } from '../dom';
import { register, app, tabBar } from '../../app/app';
import { store } from '../../app/store';
import { img } from '../../game/assets';
import { button, iconBtn, itemArt, openSettings, rarityTag } from '../components';
import { heroScene } from './title';
import { getMission, CHAPTERS, frontierMission } from '../../core/content/campaign';
import { getWeapon, itemName, getHero } from '../../core/content/items';
import { playMusic } from '../../game/audio';
import { ICONS } from '../icons';

export function mapKey(chapter: number): string {
  return img(`bg_map_c${chapter}`) ? `bg_map_c${chapter}` : 'bg_map_c1';
}

export function missionLabel(id: string): string {
  const m = getMission(id);
  return m ? `${m.chapter}-${m.index} · ${m.name}` : '';
}

register('home', () => {
  const el = h('div', { class: 'home-screen' });
  const scene = heroScene({ bg: 'bg_title', aspect: 1080 / 1910, footY: 0.70, heightFrac: 0.34 });
  el.appendChild(scene.st.el);
  const top = h('div', { class: 'home-top' });
  const logo = h('img', { class: 'logo small', src: img('logo'), alt: 'Ironvale' });
  const gear = iconBtn('gear', 'Settings', () => openSettings(), 'round');
  const body = h('div', { class: 'home-body' });
  el.append(top, logo, body);

  const render = () => {
    const s = store.save;
    top.replaceChildren();
    const lo = s.loadout;
    const w = getWeapon(lo.weapon);
    top.append(h('div', { class: 'equip-chip' }, h('b', null, getHero(lo.hero)?.name ?? ''), h('span', null, w ? `${w.name}` : '')), gear);

    const missionId = s.selectedMission || frontierMission(s);
    const m = getMission(missionId)!;
    const ch = CHAPTERS[m.chapter - 1];
    const thumb = h('div', { class: 'thumb', style: { backgroundImage: `url(${img(mapKey(m.chapter))})` } });
    const loot = h('div', { class: 'loot' }, itemArt(m.featuredLoot, 64));
    const card = h('button', { class: 'mission-card panel', type: 'button', 'aria-label': `Destination ${ch.region}, ${missionLabel(missionId)}` },
      thumb,
      h('div', { class: 'mc-text' }, h('div', { class: 'mc-region display' }, ch.region), h('span', { class: 'subribbon small' }, missionLabel(missionId).replace(' · ', ' • '))),
      loot);
    card.addEventListener('click', () => app.reset('campaign'));

    const resuming = s.activeEncounter && !s.activeEncounter.practice;
    const play = button(resuming ? 'Resume' : 'Play', 'big wide glow', () => {
      if (resuming) app.push('combat', { resume: true });
      else app.push('preview', { missionId });
    });

    let chestRow: HTMLElement;
    if (s.chests.length > 0) {
      const ic = h('span', { class: 'ico chest-ico' }); ic.innerHTML = ICONS.chest;
      chestRow = h('button', { class: 'chest-pill', type: 'button' }, h('img', { src: img('chest_closed'), alt: '' }), h('span', null, `Open chest • ${s.chests.length}`));
      chestRow.addEventListener('click', () => app.push('victory', { chestOnly: true }));
    } else {
      chestRow = h('div', { class: 'chest-pill empty' }, h('img', { src: img('chest_closed'), alt: '' }), h('span', null, `Clear ${missionLabel(missionId).split(' · ')[0]} to earn a chest`));
    }
    body.replaceChildren(card, play, chestRow);
    scene.build();
  };

  const onResize = () => { scene.st.layout(); scene.build(); };
  return {
    el,
    tab: 'home',
    onShow: () => {
      playMusic('menu');
      if (!el.querySelector('.tabbar')) el.appendChild(tabBar('home'));
      requestAnimationFrame(() => { scene.st.layout(); render(); });
      window.addEventListener('resize', onResize);
      // A committed chest result that was never shown resumes its reveal.
      if (store.save.pendingReveal) setTimeout(() => app.push('reveal', { resume: true }), 250);
    },
    onHide: () => window.removeEventListener('resize', onResize),
  };
});

export { rarityTag, itemName };
