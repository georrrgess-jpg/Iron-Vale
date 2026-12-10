/**
 * Mission preview: region, mission, the encounters, all three star conditions, the saved hero +
 * weapon (with Change shortcuts), featured reward, Start. Start loads the encounter.
 */
import { h, svg } from '../dom';
import { register, app, openModal, closeModal } from '../../app/app';
import { store } from '../../app/store';
import { img } from '../../game/assets';
import { playMusic } from '../../game/audio';
import { ICONS } from '../icons';
import { button, iconBtn, itemArt, enemyArtKey, rarityTag, familyLabel, FAMILY_SHORT, stage } from '../components';
import { buildRig } from '../rig';
import { CHAPTERS, getMission } from '../../core/content/campaign';
import * as progression from '../../core/progression';
import { abandonEncounter, starFlags, weaponAttack, masteryInfo, missionRewardPreview } from '../../core/progression';
import { computeOdds, makeChest } from '../../core/chest';
import { oddsModal, oddsPct } from './rewards';
import type { Rarity } from '../../core/types';
import { getWeapon, getHero, getSkin, itemName, itemRarity } from '../../core/content/items';

export function battleBgKey(chapter: number): string {
  return img(`bg_battle_c${chapter}`) ? `bg_battle_c${chapter}` : 'bg_battle_c1';
}

/**
 * Retry mercy (boss and elite missions): percent of enemy HP shaved off after losses. Read through the module
 * namespace so the screen keeps working while core has no `mercyPct` yet; 0 means no hint.
 */
export function mercyFor(missionId: string): number {
  const f = (progression as unknown as { mercyPct?: (save: unknown, id: string) => number }).mercyPct;
  if (typeof f !== 'function') return 0;
  try { const v = Number(f(store.save, missionId)); return Number.isFinite(v) && v > 0 ? v : 0; } catch { return 0; }
}

register('preview', (params) => {
  const missionId = String(params?.missionId ?? store.save.selectedMission);
  const el = h('div', { class: 'preview-screen' });
  const top = h('div', { class: 'pv-top' });
  const body = h('div', { class: 'pv-body scroll-y' });
  const foot = h('div', { class: 'pv-foot' });
  el.append(top, body, foot);

  const render = () => {
    const m = getMission(missionId)!;
    const meta = CHAPTERS[m.chapter - 1];
    const s = store.save;
    const lo = s.loadout;
    const w = getWeapon(lo.weapon)!;
    const hero = getHero(lo.hero)!;

    // ---- arena strip: hero vs first enemy ----
    const st = stage(battleBgKey(m.chapter), 1280 / 850);
    const arena = h('div', { class: 'pv-arena' }, st.el);
    // The mission title sits on its own strip under the arena, never across the fighters.
    top.replaceChildren(arena,
      h('div', { class: 'pv-head' }, iconBtn('back', 'Back', () => app.back(), 'sm'), h('span', { class: 'subribbon small' }, `${meta.region} • ${m.chapter}-${m.index}`), h('span')),
      h('div', { class: 'pv-titlebar' }, h('h1', { class: 'display pv-name' }, m.name), h('span', { class: `pv-kind k-${m.kind}` }, m.kind === 'boss' ? 'Boss' : m.kind === 'challenge' ? 'Challenge' : 'Mission')));
    requestAnimationFrame(() => {
      st.layout();
      const H = arena.clientHeight;
      const rig = buildRig({ hero: lo.hero, skin: lo.skin, weapon: lo.weapon, family: w.family, pose: 'battle', height: H * 0.62, breathe: true });
      Object.assign(rig.style, { left: '6%', bottom: '8%', top: 'auto' });
      const foeKey = enemyArtKey(m.encounters[0].enemy.id);
      const foe = h('img', { class: 'pv-foe breath', src: img(foeKey), alt: m.encounters[0].enemy.name, style: { height: `${H * (m.kind === 'boss' ? 0.74 : 0.6)}px` } });
      arena.append(rig, foe);
    });

    // ---- encounters ----
    const encs = h('div', { class: 'pv-encs' }, ...m.encounters.map((e, i) => h('div', { class: 'pv-enc' },
      h('div', { class: 'pv-enc-art' }, h('img', { src: img(enemyArtKey(e.enemy.id)), alt: '' })),
      h('div', { class: 'pv-enc-text' },
        h('b', null, e.enemy.name),
        h('span', null, `${m.encounters.length > 1 ? `Fight ${i + 1} • ` : ''}${e.enemy.maxHp} HP${e.enemy.armor ? ` • Armor ${e.enemy.armor}` : ''}${e.enemy.boss ? ` • ${e.enemy.boss.phases.length} phases` : ''}`)))));

    // ---- stars ----
    const flags = starFlags(s, m.id);
    const obj = (on: boolean, text: string) => {
      const st2 = svg(ICONS.star, 'star' + (on ? ' on' : '')); st2.style.cssText = 'width:18px;height:18px';
      return h('li', { class: on ? 'done' : '' }, st2, h('span', null, text));
    };
    const stars = h('ul', { class: 'pv-obj' }, obj(flags[0], 'Complete the mission'), obj(flags[1], `Finish above ${Math.round(m.hpStarThreshold * 100)}% HP`), obj(flags[2], m.skill.text));

    // ---- loadout ----
    const skin = getSkin(lo.skin);
    const mi = masteryInfo(s, w.id);
    const heroCard = h('button', { class: 'pv-load', type: 'button', onclick: () => app.push('heroes', { pushed: true }) },
      h('div', { class: 'pv-load-art hero' }, h('img', { src: img(bodyThumb(lo.hero, lo.skin)), alt: '' })),
      h('div', { class: 'pv-load-text' }, h('small', null, 'Hero'), h('b', null, hero.name), h('span', null, skin ? skin.name : ''), h('em', null, 'Change')));
    const wCard = h('button', { class: 'pv-load', type: 'button', onclick: () => app.push('collection', { pushed: true }) },
      h('div', { class: `pv-load-art r-${w.rarity}` }, itemArt(w.id, 56)),
      h('div', { class: 'pv-load-text' }, h('small', null, `${familyLabel(w.family)} • ATK ${weaponAttack(s, w.id).toFixed(1).replace(/\.0$/, '')}${mi.level ? ` • M${mi.level}` : ''}`), h('b', null, w.name), h('span', null, FAMILY_SHORT[w.family]), h('em', null, 'Change')));
    const ability = h('div', { class: 'pv-ability' }, svg(ICONS.shield, 'ico'), h('span', null, h('b', null, hero.ability.name), ' — ', hero.ability.description));

    // ---- reward: guaranteed items only when guaranteed; chest items with their real chance (F-12) ----
    const rp = missionRewardPreview(s, m.id);
    const rr = itemRarity(rp.itemId) ?? 'common';
    const rewardLine = rp.kind === 'tutorial' ? 'Tutorial chest: guaranteed new weapon'
      : rp.kind === 'first_clear' ? 'First-clear reward + Victory Chest' : 'Victory Chest • chance at';
    const spread = h('span', { class: 'pv-spread' }, ...(['common', 'rare', 'epic', 'legendary'] as Rarity[]).filter((r) => rp.rarity[r] > 0)
      .map((r) => h('span', { class: `rarity ${r}` }, `${r[0].toUpperCase()}${r.slice(1)} ${oddsPct(rp.rarity[r])}`)));
    const oddsBtn = h('button', { class: 'pv-odds-btn', type: 'button', 'aria-label': 'Victory Chest odds' }, 'Odds');
    oddsBtn.addEventListener('click', () => oddsModal(computeOdds(store.save, makeChest(store.save, 'preview_probe', m.chapter, 'probe'))));
    const reward = h('div', { class: 'pv-reward' + (rp.kind === 'chest' ? ' chest' : '') },
      h('div', { class: `pv-load-art r-${rr}` }, itemArt(rp.itemId, 56)),
      h('div', { class: 'pv-load-text' }, h('small', null, rewardLine),
        h('b', null, itemName(rp.itemId), rp.chance !== null ? h('span', { class: 'num pv-chance' }, ` ${oddsPct(rp.chance)}`) : null),
        rp.kind === 'chest' ? spread : rarityTag(rr)),
      h('div', { class: 'pv-chest-col' }, h('img', { class: 'pv-chest', src: img('chest_closed'), alt: '' }), oddsBtn));

    const mercy = mercyFor(m.id);
    const mercyHint = mercy > 0 ? h('div', { class: 'pv-mercy' }, svg(ICONS.shield, 'ico'), h('span', null, h('b', null, 'Mercy'), ` enemy HP -${Math.round(mercy)}% on your next try`)) : null;
    const sec = (title: string, ...kids: Node[]) => h('section', { class: 'pv-sec' }, h('h3', null, title), ...kids);
    body.replaceChildren(
      sec('Enemies', encs, ...(mercyHint ? [mercyHint] : [])),
      sec('Stars', stars),
      sec('Loadout', h('div', { class: 'pv-loadrow' }, heroCard, wCard), ability),
      sec('Reward', reward),
    );
    const resuming = s.activeEncounter?.missionId === m.id && !s.activeEncounter.practice;
    foot.replaceChildren(button(resuming ? 'Resume' : 'Start', 'big wide glow', () => {
      if (resuming) { app.replace('combat', { resume: true }); return; }
      const other = store.save.activeEncounter;
      if (other && !other.practice && getMission(other.missionId)) { confirmAbandon(other.missionId, m.id); return; }
      app.replace('combat', { missionId: m.id });
    }, 'swords'));
  };

  return { el, onShow: () => { playMusic('home'); render(); } };
});

/**
 * Starting a different mission while one is in progress (F-09): ask first. Confirming records the old
 * encounter's contract tally and fails its transaction (abandonEncounter), then starts the new mission.
 */
function confirmAbandon(activeId: string, nextId: string): void {
  const a = getMission(activeId)!;
  const label = `${a.chapter}-${a.index} ${a.name}`;
  const box = h('div', { class: 'panel confirm-panel', role: 'alertdialog', 'aria-label': `Abandon ${label} in progress?` },
    h('h2', null, `Abandon ${label} in progress?`),
    h('p', null, 'That fight ends as a loss. Contract progress you already earned in it still counts.'),
    h('div', { class: 'confirm-actions' },
      button('Abandon and start', 'gold wide', () => {
        closeModal();
        store.set(abandonEncounter(store.save));
        app.replace('combat', { missionId: nextId });
      }),
      button(`Resume ${a.chapter}-${a.index}`, 'plum wide', () => { closeModal(); app.replace('combat', { resume: true }); }),
      h('button', { class: 'link-btn', type: 'button', onclick: () => closeModal() }, 'Cancel')));
  openModal(box);
}

export function bodyThumb(hero: string, skin: string): string {
  const suffix = skin.replace(/^[a-z]+_/, '');
  const k = `${hero}_${suffix}_idle`;
  return img(k) ? k : img(`${hero}_idle`) ? `${hero}_idle` : 'garrick_idle';
}
