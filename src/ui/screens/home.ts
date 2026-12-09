/**
 * Home: the equipped hero on the title vista, one next mission, the main Play action, one current pursuit
 * (the progression workstream's pursuit strip), and a chest button only when a chest is waiting.
 * The hero stands on the painted plateau, which is lifted to meet the top of the action column, so the
 * column never covers the figure on short screens.
 */
import { h } from '../dom';
import { register, app } from '../../app/app';
import { store } from '../../app/store';
import { img } from '../../game/assets';
import { button, iconBtn, itemArt, openSettings, rarityTag } from '../components';
import { vista } from './title';
import { pursuitStrip } from '../journal';
import { getMission, CHAPTERS, frontierMission } from '../../core/content/campaign';
import { getWeapon, itemName, getHero } from '../../core/content/items';
import { playMusic } from '../../game/audio';

export function mapKey(chapter: number): string {
  return img(`bg_map_c${chapter}`) ? `bg_map_c${chapter}` : 'bg_map_c1';
}

export function missionLabel(id: string): string {
  const m = getMission(id);
  return m ? `${m.chapter}-${m.index} · ${m.name}` : '';
}

register('home', () => {
  const el = h('div', { class: 'home-screen' });
  const v = vista();
  const top = h('div', { class: 'home-top' });
  const logo = h('img', { class: 'logo small', src: img('logo'), alt: 'Ironvale' });
  const body = h('div', { class: 'home-body' });
  el.append(v.el, top, logo, body);
  let heroKey = '';

  const placeHero = (force = false) => {
    const lo = store.save.loadout;
    const key = `${lo.hero}|${lo.skin}|${lo.weapon}|${el.clientWidth}x${el.clientHeight}`;
    if (!force && key === heroKey && v.hero) return;
    heroKey = key;
    const elTop = el.getBoundingClientRect().top;
    const foot = body.getBoundingClientRect().top - elTop + 10;
    const ceiling = Math.max(top.getBoundingClientRect().bottom, logo.getBoundingClientRect().bottom) - elTop;
    v.layout(foot);
    // Leave a little sky between the logo and the helmet plume.
    v.placeHero(0.27, Math.max(80, (foot - ceiling - 6) / 1.04));
  };

  const render = () => {
    const s = store.save;
    const lo = s.loadout;
    const w = getWeapon(lo.weapon);
    const equip = h('button', { class: 'equip-chip', type: 'button', 'aria-label': `Equipped: ${getHero(lo.hero)?.name ?? ''} with ${w?.name ?? ''}. Change hero`, onclick: () => app.reset('heroes') },
      h('b', null, getHero(lo.hero)?.name ?? ''), h('span', null, w ? w.name : ''));
    top.replaceChildren(equip, iconBtn('gear', 'Settings', () => openSettings(), 'round'));

    const missionId = s.selectedMission || frontierMission(s);
    const m = getMission(missionId)!;
    const ch = CHAPTERS[m.chapter - 1];
    const thumb = h('div', { class: 'thumb', style: { backgroundImage: `url(${img(mapKey(m.chapter))})` } });
    const loot = h('div', { class: 'loot' }, itemArt(m.featuredLoot, 58));
    const card = h('button', { class: 'mission-card panel', type: 'button', 'aria-label': `Next mission: ${ch.region}, ${missionLabel(missionId)}. Open campaign` },
      thumb,
      h('div', { class: 'mc-text' },
        h('div', { class: 'mc-region display' }, ch.region),
        h('span', { class: 'subribbon small' }, `${m.chapter}-${m.index} • ${m.name}`)),
      loot);
    card.addEventListener('click', () => app.reset('campaign'));

    const resuming = s.activeEncounter && !s.activeEncounter.practice;
    const play = button(resuming ? 'Resume' : 'Play', 'big wide glow', () => {
      if (resuming) app.push('combat', { resume: true });
      else app.push('preview', { missionId });
    });

    const kids: Node[] = [card, play];
    if (s.chests.length > 0) {
      const chest = h('button', { class: 'chest-pill', type: 'button' }, h('img', { src: img('chest_closed'), alt: '' }), h('span', null, 'Open chest'), h('b', { class: 'num' }, String(s.chests.length)));
      chest.addEventListener('click', () => app.push('victory', { chestOnly: true }));
      kids.push(chest);
    }
    let strip: HTMLElement | null = null;
    try { strip = pursuitStrip(); } catch { strip = null; }
    if (strip) kids.push(h('div', { class: 'home-pursuit' }, strip));
    body.replaceChildren(...kids);
    requestAnimationFrame(() => placeHero());
  };

  const onResize = () => placeHero(true);
  return {
    el,
    tab: 'home',
    onShow: () => {
      playMusic('home');
      render();
      window.addEventListener('resize', onResize);
      // A committed chest result that was never shown resumes its reveal.
      if (store.save.pendingReveal) setTimeout(() => app.push('reveal', { resume: true }), 250);
    },
    onHide: () => window.removeEventListener('resize', onResize),
  };
});

export { rarityTag, itemName };
