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
import { CHAPTERS, getMission, chapterArt, recommendedLevel } from '../../core/content/campaign';
import { enemyTint } from '../../core/content/enemies';
import { levelStatus } from '../../core/xp';
import type { EnemyDef } from '../../core/types';
import { masteryStatus } from '../../core/mastery';
import { rankBadge, auraClass } from '../mastery';
import { mercyPct, abandonEncounter, starFlags, weaponAttack, masteryInfo, missionRewardPreview } from '../../core/progression';
import { computeOdds, makeChest } from '../../core/chest';
import { oddsModal, oddsPct } from './rewards';
import type { Rarity } from '../../core/types';
import { getWeapon, getHero, getSkin, itemName, itemRarity } from '../../core/content/items';
import { rewardIcon as kitIcon, rarityLabel, chestArt, rewardChip } from '../itemkit';
import { missionHook, showOddsInline } from '../goals';

export function battleBgKey(chapter: number): string {
  const c = chapterArt(chapter).chapter; // chapters without their own backdrop borrow one (Frostforge: chapter 11)
  return img(`bg_battle_c${c}`) ? `bg_battle_c${c}` : 'bg_battle_c1';
}
/** CSS colour grade for a borrowed battle backdrop ('' when the chapter has its own art). Chapter 11 gets a mild grade,
 * `saturate(1.04)`, which css/map.css also reads as the hook for its snow-and-ember ambience over the arena. */
export function battleBgFilter(chapter: number): string {
  return chapterArt(chapter).filter || (chapter === 11 ? 'saturate(1.04) contrast(1.02)' : '');
}

/**
 * Size class for a display name in a fixed box (D4 / D5): ' fit-long' when the whole name passes `total` characters or
 * a single word passes `word`, ' fit-xlong' when it is far past either. CSS steps the font down and wraps on spaces only,
 * so a long name never breaks inside a word.
 */
export function nameFit(name: string, total: number, word: number): string {
  const longest = Math.max(0, ...name.split(/\s+/).map((w) => w.length));
  if (name.length > total * 1.5 || longest > word + 3) return ' fit-long fit-xlong';
  return name.length > total || longest > word ? ' fit-long' : '';
}

/** Threat tags an enemy brings (the depth-pass moves and rules), so the preview says what to plan for. */
const THREATS: Array<{ key: string; label: string; test: (e: EnemyDef) => boolean }> = [
  { key: 'armor', label: 'Armor', test: (e) => e.armor > 0 },
  { key: 'windup', label: 'Windup', test: (e) => moves(e).some((i) => i.windup) },
  { key: 'barrier', label: 'Barrier', test: (e) => moves(e).some((i) => (i.barrier ?? 0) > 0) },
  { key: 'stones', label: 'Stones', test: (e) => moves(e).some((i) => (i.stones ?? 0) > 0) },
  { key: 'hex', label: 'Hex', test: (e) => moves(e).some((i) => i.hex) },
  { key: 'mend', label: 'Mend', test: (e) => moves(e).some((i) => (i.heal ?? 0) > 0) },
  { key: 'double', label: 'Two hits', test: (e) => moves(e).some((i) => i.hits === 2) },
  { key: 'status', label: 'Status', test: (e) => moves(e).some((i) => !!i.status) },
  { key: 'enrage', label: 'Enrage', test: (e) => !!e.enrage },
];
function moves(e: EnemyDef) { return e.boss ? e.boss.phases.flatMap((p) => p.pattern) : e.pattern; }
export function threatTags(e: EnemyDef): string[] { return THREATS.filter((t) => t.test(e)).map((t) => t.label); }

/** Veteran's mercy for the next attempt (boss and challenge missions): percent of enemy HP shaved off; 0 means no hint. */
export function mercyFor(missionId: string): number {
  const v = mercyPct(store.save, missionId);
  return Number.isFinite(v) && v > 0 ? v : 0;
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
    st.el.style.filter = battleBgFilter(m.chapter);
    const arena = h('div', { class: 'pv-arena' }, st.el);
    const rec = recommendedLevel(m.chapter), lv = levelStatus(s).level;
    // The mission title sits on its own strip under the arena, never across the fighters.
    top.replaceChildren(arena,
      h('div', { class: 'pv-head' }, iconBtn('back', 'Back', () => app.back(), 'sm'), h('span', { class: 'subribbon small' }, `${meta.region} • ${m.chapter}-${m.index}`), h('span')),
      h('div', { class: `pv-titlebar${nameFit(m.name, 13, 11)}` }, h('h1', { class: 'display pv-name' }, m.name),
        h('span', { class: `pv-rec t-${lv >= rec ? 'ok' : lv >= rec - 3 ? 'near' : 'low'}`, title: `Recommended level ${rec}, you are level ${lv}` }, `Lv ${rec}`),
        h('span', { class: `pv-kind k-${m.kind}` }, m.kind === 'boss' ? 'Boss' : m.kind === 'challenge' ? 'Challenge' : 'Mission')));
    requestAnimationFrame(() => {
      st.layout();
      const H = arena.clientHeight;
      const rig = buildRig({ hero: lo.hero, skin: lo.skin, weapon: lo.weapon, family: w.family, pose: 'battle', height: H * 0.62, breathe: true });
      Object.assign(rig.style, { left: '6%', bottom: '8%', top: 'auto' });
      const foeKey = enemyArtKey(m.encounters[0].enemy.id);
      const foe = h('img', { class: 'pv-foe breath', src: img(foeKey), alt: m.encounters[0].enemy.name, style: { height: `${H * (m.kind === 'boss' ? 0.74 : 0.6)}px`, filter: enemyTint(m.encounters[0].enemy.id) } });
      arena.append(rig, foe);
    });

    // ---- encounters ----
    const encs = h('div', { class: 'pv-encs' }, ...m.encounters.map((e, i) => h('div', { class: 'pv-enc' },
      h('div', { class: 'pv-enc-art' }, h('img', { src: img(enemyArtKey(e.enemy.id)), alt: '', style: { filter: enemyTint(e.enemy.id) } })),
      h('div', { class: 'pv-enc-text' },
        h('b', null, e.enemy.name),
        h('span', null, `${m.encounters.length > 1 ? `Fight ${i + 1} • ` : ''}${e.enemy.maxHp} HP${e.enemy.armor ? ` • Armor ${e.enemy.armor}` : ''}${e.enemy.boss ? ` • ${e.enemy.boss.phases.length} phases` : ''}`),
        h('span', { class: 'pv-threats' }, ...threatTags(e.enemy).map((t) => h('i', null, t)))))));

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
    // The hero stands full-length on a rune circle under a spotlight; the weapon floats beside him as a relic.
    const wTag = h('button', { class: `pv-relic r-${w.rarity}`, type: 'button', 'aria-label': `Change weapon: ${w.name}`, onclick: () => app.push('collection', { pushed: true }) },
      h('span', { class: 'pv-relic-glow', 'aria-hidden': 'true' }),
      h('span', { class: 'pv-relic-art' }, itemArt(w.id, 56), rankBadge(w.id)),
      h('small', null, `ATK ${weaponAttack(s, w.id).toFixed(1).replace(/\.0$/, '')}${masteryStatus(s, w.id).rank > 1 ? ` • ${masteryStatus(s, w.id).name}` : ''}`),
      h('b', { class: nameFit(w.name, 10, 9).trim() || undefined }, w.name),
      h('em', null, 'Change'));
    const figure = h('div', { class: 'pv-fig ' + auraClass(w.id), 'aria-hidden': 'true' });
    const heroStage = h('div', { class: 'pv-hero-stage' },
      h('div', { class: 'pv-hs-arch', 'aria-hidden': 'true' }),
      h('div', { class: 'pv-hs-beam', 'aria-hidden': 'true' }),
      h('div', { class: 'pv-hs-motes', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), h('i'), h('i'), h('i')),
      h('div', { class: 'pv-hs-ring', 'aria-hidden': 'true' }, h('i', { class: 'r1' }), h('i', { class: 'r2' }), h('i', { class: 'r3' })),
      figure,
      h('button', { class: 'pv-hero-plate', type: 'button', onclick: () => app.push('heroes', { pushed: true }), 'aria-label': `Change hero: ${hero.name}` },
        h('small', null, 'Hero'), h('b', { class: `display${nameFit(hero.name, 9, 7)}` }, hero.name), h('span', null, skin ? skin.name : ''), h('em', null, 'Change')),
      wTag);
    const heroCard = heroStage;
    requestAnimationFrame(() => {
      const hh = Math.max(150, Math.min(heroStage.clientWidth < 330 ? 200 : 240, heroStage.clientHeight - 56));
      const r = buildRig({ hero: lo.hero, skin: lo.skin, weapon: lo.weapon, family: w.family, pose: 'idle', height: hh, breathe: true });
      figure.appendChild(r);
    });
    const ability = h('div', { class: 'pv-ability' }, svg(ICONS.shield, 'ico'), h('span', null, h('b', null, hero.ability.name), ' — ', hero.ability.description));

    // ---- reward: guaranteed items only when guaranteed; chest items with their real chance (F-12) ----
    const rp = missionRewardPreview(s, m.id);
    const rr = itemRarity(rp.itemId) ?? 'common';
    const rewardLine = rp.kind === 'tutorial' ? 'Tutorial chest: guaranteed new weapon'
      : rp.kind === 'first_clear' ? 'First-clear reward + Victory Chest' : 'Victory Chest • chance at';
    const spread = h('span', { class: 'pv-spread' }, ...(['common', 'rare', 'epic', 'legendary', 'mythic'] as Rarity[]).filter((r) => rp.rarity[r] > 0)
      .map((r) => h('span', { class: `rarity ${r}` }, `${r[0].toUpperCase()}${r.slice(1)} ${oddsPct(rp.rarity[r])}`)));
    const oddsBtn = h('button', { class: 'pv-odds-btn', type: 'button', 'aria-label': 'Victory Chest odds' }, 'Odds');
    oddsBtn.addEventListener('click', () => oddsModal(computeOdds(store.save, makeChest(store.save, 'preview_probe', m.chapter, 'probe'))));
    // Percentages wait until a few chests have been opened (critic P2-45): until then the guaranteed part leads, odds stay one tap away.
    const hook = missionHook(m.id);
    const plain = rp.kind === 'chest' && !showOddsInline();
    const reward = plain
      ? h('div', { class: 'pv-reward chest plain' },
        h('div', { class: 'pv-load-art ik-host' }, chestArt('victory', 60)),
        h('div', { class: 'pv-load-text' }, h('small', null, `${hook.lead}: guaranteed`),
          h('b', null, 'Victory Chest'),
          h('span', { class: 'pv-spread' }, rewardChip({ kind: 'xp', amount: hook.xp }), hook.starsLeft ? h('span', { class: 'pv-stars-left' }, `${hook.starsLeft} star${hook.starsLeft > 1 ? 's' : ''} to earn`) : null)),
        h('div', { class: 'pv-chest-col' }, oddsBtn))
      : h('div', { class: 'pv-reward' + (rp.kind === 'chest' ? ' chest' : '') },
        h('div', { class: 'pv-load-art ik-host' }, kitIcon({ kind: 'item', id: rp.itemId }, 64)),
        h('div', { class: 'pv-load-text' }, h('small', null, rewardLine),
          h('b', null, itemName(rp.itemId), rp.chance !== null ? h('span', { class: 'num pv-chance' }, ` ${oddsPct(rp.chance)}`) : null),
          rp.kind === 'chest' ? spread : rarityLabel(rr)),
        h('div', { class: 'pv-chest-col' }, chestArt('victory', 52, 'pv-chest'), oddsBtn));

    const mercy = mercyFor(m.id);
    const mercyHint = mercy > 0 ? h('div', { class: 'pv-mercy' }, svg(ICONS.shield, 'ico'), h('span', null, h('b', null, 'Mercy'), ` enemy HP -${Math.round(mercy)}% on your next try`)) : null;
    const sec = (title: string, ...kids: Node[]) => h('section', { class: 'pv-sec' }, h('h3', null, title), ...kids);
    body.replaceChildren(
      sec('Enemies', encs, ...(mercyHint ? [mercyHint] : [])),
      sec('Stars', stars),
      sec('Loadout', heroCard, ability),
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
      button('Abandon and start', 'danger wide', () => {
        closeModal();
        store.set(abandonEncounter(store.save));
        app.replace('combat', { missionId: nextId });
      }),
      button(`Resume ${a.chapter}-${a.index}`, 'gold wide', () => { closeModal(); app.replace('combat', { resume: true }); }),
      h('button', { class: 'link-btn', type: 'button', onclick: () => closeModal() }, 'Cancel')));
  openModal(box);
}

export function bodyThumb(hero: string, skin: string): string {
  const suffix = skin.replace(/^[a-z]+_/, '');
  const k = `${hero}_${suffix}_idle`;
  return img(k) ? k : img(`${hero}_idle`) ? `${hero}_idle` : 'garrick_idle';
}
