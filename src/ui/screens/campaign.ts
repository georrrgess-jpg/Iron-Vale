/**
 * Campaign: one chapter's map with eight path nodes, chapter switcher, star progress, the selected
 * collection goal, and a mission drawer (objectives, enemies, featured loot, Start).
 * The map scrolls; its scroll position and selection survive pushes (the screen DOM is kept).
 */
import { h, svg } from '../dom';
import { register, app } from '../../app/app';
import { store } from '../../app/store';
import { img } from '../../game/assets';
import { sfx, buzz, playMusic } from '../../game/audio';
import { ICONS } from '../icons';
import { button, iconBtn, itemArt, enemyArtKey, starRow, rarityTag } from '../components';
import { mapKey } from './home';
import {
  CHAPTERS, chapterMissions, getMission, isMissionCleared, isMissionUnlocked, highestUnlockedChapter, frontierMission, prevMission,
} from '../../core/content/campaign';
import { chapterStars, starFlags, selectMission, pursuitInfo, missionRewardPreview } from '../../core/progression';
import { oddsPct } from './rewards';
import { itemName, itemRarity } from '../../core/content/items';
import type { MissionDef } from '../../core/types';

/** Node positions along the painted path, in painting fractions (shared map composition). */
export const NODE_POS: Array<[number, number]> = [
  [0.44, 0.895], [0.22, 0.715], [0.40, 0.605], [0.74, 0.525], [0.50, 0.455], [0.29, 0.395], [0.60, 0.305], [0.80, 0.232],
];
const MAP_ASPECT = 1080 / 1910;

const KIND_LABEL: Record<MissionDef['kind'], string> = { standard: 'Mission', challenge: 'Challenge', boss: 'Boss' };

register('campaign', () => {
  const el = h('div', { class: 'campaign-screen' });
  let chapter = getMission(store.save.selectedMission)?.chapter ?? 1;
  let selected = store.save.selectedMission || frontierMission(store.save);
  /** Star objectives are tap-to-expand; the choice is kept while the screen lives. */
  let detailOpen = false;

  const header = h('div', { class: 'cmp-head' });
  const scroller = h('div', { class: 'cmp-map scroll-y' });
  const map = h('div', { class: 'cmp-canvas' });
  scroller.appendChild(map);
  // Nodes live in a layer sized to the painting, so NODE_POS fractions land on the painted path.
  const nodeLayer = h('div', { class: 'cmp-nodes' });
  const goal = h('button', { class: 'goal-chip', type: 'button' });
  const drawer = h('div', { class: 'cmp-drawer panel' });
  el.append(scroller, header, goal, drawer);

  const select = (id: string, scrollTo = false) => {
    selected = id;
    if (isMissionUnlocked(store.save, id)) store.set(selectMission(store.save, id));
    renderNodes();
    renderDrawer();
    if (scrollTo) centerOn(id);
  };

  const centerOn = (id: string) => {
    const m = getMission(id);
    if (!m) return;
    const [, y] = NODE_POS[m.index - 1];
    const H = (map.querySelector('.map-bg') as HTMLElement).clientHeight;
    const viewTop = header.offsetHeight + goal.offsetHeight;
    const viewBottom = drawer.offsetTop || scroller.clientHeight * 0.6;
    scroller.scrollTop = Math.max(0, map.offsetTop + y * H - (viewTop + viewBottom) / 2);
  };

  const renderHeader = () => {
    const meta = CHAPTERS[chapter - 1];
    const maxCh = highestUnlockedChapter(store.save);
    const prev = iconBtn('back', 'Previous chapter', () => { if (chapter > 1) setChapter(chapter - 1); }, 'sm');
    const next = iconBtn('back', 'Next chapter', () => { if (chapter < maxCh) setChapter(chapter + 1); }, 'sm flip');
    if (chapter <= 1) prev.classList.add('off');
    if (chapter >= maxCh) next.classList.add('off');
    const stars = chapterStars(store.save, chapter);
    const starIco = svg(ICONS.star, 'ico'); starIco.style.cssText = 'width:18px;height:18px;color:var(--gold-hi)';
    header.replaceChildren(
      h('div', { class: 'ribbon-wrap' }, h('h1', { class: 'ribbon' }, 'Campaign')),
      h('div', { class: 'cmp-chapter' }, prev,
        h('div', { class: 'cmp-region' }, h('span', { class: 'subribbon' }, meta.region), h('span', { class: 'cmp-meta' }, `Chapter ${chapter}`, h('i', null, '•'), starIco, h('b', { class: 'num' }, `${stars}/24`))),
        next),
    );
  };

  const renderGoal = () => {
    const p = pursuitInfo(store.save);
    goal.replaceChildren(
      h('div', { class: 'goal-art' }, itemArt(p.itemId, 40)),
      h('div', { class: 'goal-text' }, h('small', null, p.owned ? 'Goal reached' : 'Next goal'), h('b', null, itemName(p.itemId))),
    );
    goal.setAttribute('aria-label', `Collection goal: ${itemName(p.itemId)}. ${p.source}`);
    goal.onclick = () => { sfx('tap'); buzz(8); app.reset('collection', { focus: p.itemId }); };
  };

  const renderNodes = () => {
    nodeLayer.replaceChildren();
    for (const m of chapterMissions(chapter)) {
      const [x, y] = NODE_POS[m.index - 1];
      const cleared = isMissionCleared(store.save, m.id);
      const unlocked = isMissionUnlocked(store.save, m.id);
      const stars = store.save.progress[m.id]?.stars ?? 0;
      const n = h('button', {
        class: `node k-${m.kind}` + (cleared ? ' cleared' : '') + (unlocked ? '' : ' locked') + (m.id === selected ? ' sel' : ''),
        type: 'button', style: { left: `${x * 100}%`, top: `${y * 100}%` },
        'aria-label': `${m.chapter}-${m.index} ${m.name}${cleared ? `, cleared, ${stars} stars` : unlocked ? '' : ', locked'}`,
      });
      if (!unlocked) { n.appendChild(svg(ICONS.lock, 'ico')); }
      else if (m.kind === 'boss') { const sk = svg(ICONS.skull, 'ico'); n.appendChild(sk); }
      else n.appendChild(h('span', { class: 'num' }, String(m.index)));
      if (cleared) {
        const c = h('span', { class: 'tick' }); c.innerHTML = ICONS.check; n.appendChild(c);
        n.appendChild(starRow(stars, 12));
      }
      if (m.id === frontierMission(store.save) && !cleared) n.appendChild(h('span', { class: 'here' }));
      n.addEventListener('click', () => { sfx('tick'); buzz(6); select(m.id); });
      nodeLayer.appendChild(n);
    }
  };

  const renderDrawer = () => {
    const m = getMission(selected);
    if (!m) return;
    const unlocked = isMissionUnlocked(store.save, m.id);
    const cleared = isMissionCleared(store.save, m.id);
    const flags = starFlags(store.save, m.id);
    const enemies = h('div', { class: 'dr-enemies' }, ...m.encounters.map((e) =>
      h('div', { class: 'dr-foe' + (unlocked ? '' : ' hidden') }, h('img', { src: img(enemyArtKey(e.enemy.id)), alt: e.enemy.name }))));
    // honest reward line (F-12): guaranteed only when guaranteed, otherwise the real chance from the chest odds
    const rp = missionRewardPreview(store.save, m.id);
    const r = itemRarity(rp.itemId) ?? 'common';
    const lootLabel = rp.kind === 'chest' ? `Chance at ${itemName(rp.itemId)} ${oddsPct(rp.chance ?? 0)}` : `${rp.kind === 'tutorial' ? 'Guaranteed' : 'First clear'}: ${itemName(rp.itemId)}`;
    const loot = h('div', { class: `dr-loot r-${r}` }, itemArt(rp.itemId, 54), h('span', null, lootLabel));
    const chest = h('div', { class: 'dr-chest' }, h('img', { src: img('chest_closed'), alt: '' }), h('span', null, rp.kind === 'chest' ? 'Chest' : 'New weapon'));
    const obj = (on: boolean, text: string) => {
      const s = svg(ICONS.star, 'star' + (on ? ' on' : '')); s.style.cssText = 'width:16px;height:16px';
      return h('li', { class: on ? 'done' : '' }, s, h('span', null, text));
    };
    const objectives = h('ul', { class: 'dr-obj' },
      obj(flags[0], 'Complete the mission'),
      obj(flags[1], `Finish above ${Math.round(m.hpStarThreshold * 100)}% HP`),
      obj(flags[2], m.skill.text));
    const prev = prevMission(m.id);
    const pm = prev ? getMission(prev)! : null;
    const lockText = pm ? `Clear ${pm.chapter}-${pm.index} ${pm.name} to unlock` : 'Locked';
    const action = unlocked
      ? button(cleared ? 'Replay' : 'Start', 'wide' + (cleared ? '' : ' glow'), () => app.push('preview', { missionId: m.id }))
      : h('div', { class: 'dr-locked' }, svg(ICONS.lock, 'ico'), h('span', null, lockText));
    // Expected rewards in one line, without opening anything.
    const rewardLine = h('div', { class: 'dr-rewards' });
    if (m.tutorialChest && !cleared) rewardLine.append('Reward: ', h('b', null, `${itemName(m.tutorialChest)} (guaranteed)`));
    else if (m.firstClearReward && !cleared) {
      const hero = m.firstClearReward.find((x) => x.kind === 'hero');
      rewardLine.append('First clear: ', h('b', null, itemName(m.firstClearReward[0].id)), ' ', rarityTag(itemRarity(m.firstClearReward[0].id)!),
        hero ? ` + hero ${hero.id[0].toUpperCase()}${hero.id.slice(1)}` : '', m.kind === 'boss' ? ' + trophy' : '', ' + chest');
    } else if (rp.kind === 'chest') rewardLine.append('Victory Chest • chance at ', h('b', null, `${itemName(rp.itemId)} ${oddsPct(rp.chance ?? 0)}`));
    else rewardLine.append('Guaranteed: ', h('b', null, itemName(rp.itemId)));
    const nStars = flags.filter(Boolean).length;
    const more = h('button', { class: 'dr-more', type: 'button', 'aria-expanded': String(detailOpen) },
      h('span', null, `Stars ${nStars}/3`), starRow(nStars, 14), svg(ICONS.back, 'ico chev'));
    more.addEventListener('click', () => { detailOpen = !detailOpen; sfx('tick'); drawer.classList.toggle('open', detailOpen); more.setAttribute('aria-expanded', String(detailOpen)); });
    drawer.classList.toggle('open', detailOpen);
    drawer.replaceChildren(
      h('div', { class: 'dr-title' }, h('span', { class: `kind k-${m.kind}` }, KIND_LABEL[m.kind]), h('h2', { class: 'display' }, m.name), h('span', { class: 'num dr-id' }, `${m.chapter}-${m.index}`)),
      h('div', { class: 'dr-row' }, enemies, h('i', { class: 'dr-sep' }), loot, chest),
      rewardLine,
      more,
      h('div', { class: 'dr-detail' }, objectives),
      action,
    );
  };

  const setChapter = (c: number) => {
    chapter = c;
    sfx('whoosh');
    const bg = map.querySelector('img.map-bg') as HTMLImageElement;
    bg.src = img(mapKey(c));
    const inCh = chapterMissions(c);
    const target = getMission(store.save.selectedMission)?.chapter === c ? store.save.selectedMission
      : (inCh.find((m) => isMissionUnlocked(store.save, m.id) && !isMissionCleared(store.save, m.id)) ?? inCh[0]).id;
    renderHeader();
    placeGoal();
    select(target, true);
  };

  map.appendChild(h('img', { class: 'map-bg', src: img(mapKey(chapter)), alt: '' }));
  map.appendChild(h('div', { class: 'map-fade' }));
  map.appendChild(nodeLayer);

  /** Keep the goal chip just under the header, whose height varies with the region name. */
  const placeGoal = () => { goal.style.top = `${Math.max(0, header.offsetHeight - 10)}px`; };

  let firstShow = true;
  return {
    el,
    tab: 'campaign',
    onShow: () => {
      playMusic('home');
      // Another screen may have changed the selected mission (e.g. a win moved the frontier on).
      const want = store.save.selectedMission;
      if (want && want !== selected && getMission(want)) {
        selected = want;
        const c = getMission(want)!.chapter;
        if (c !== chapter) { chapter = c; (map.querySelector('img.map-bg') as HTMLImageElement).src = img(mapKey(c)); firstShow = true; }
      }
      renderHeader();
      renderGoal();
      placeGoal();
      document.fonts?.ready.then(placeGoal);
      renderNodes();
      renderDrawer();
      if (firstShow) { firstShow = false; requestAnimationFrame(() => centerOn(selected)); }
    },
  };
});

export { MAP_ASPECT };
