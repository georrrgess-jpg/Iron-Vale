/**
 * Mission briefing: one clean screen before a fight. The foe leads (weakness and signature move), then the loadout with its
 * runes and Power, the three stars, the pay and one Start. Looks: css/journey.css.
 */
import { h, svg } from '../dom';
import { register, app, openModal, closeModal } from '../../app/app';
import { store } from '../../app/store';
import { img } from '../../game/assets';
import { sfx, buzz, playMusic } from '../../game/audio';
import { ICONS } from '../icons';
import { button, iconBtn, itemArt, enemyArtKey, stage } from '../components';
import { getMission, chapterArt } from '../../core/content/campaign';
import { enemyTint } from '../../core/content/enemies';
import type { EnemyDef } from '../../core/types';
import { mercyPct, abandonEncounter, starFlags, missionRewardPreview } from '../../core/progression';
import { computeOdds, makeChest } from '../../core/chest';
import { oddsModal } from './rewards';
import { getWeapon, getHero } from '../../core/content/items';
import { forgeOpen, getRune, socketCount, socketed } from '../../core/runes';
import { rewardIcon as kitIcon, chestArt, rewardChip } from '../itemkit';
import { missionHook } from '../goals';
import { motion } from '../motion';
import { elementIcon, ELEMENT_NAME } from '../element_icons';
import { foePortrait, heroPortrait } from '../portraits';
import { runeArt, runeSocketArt } from '../rune_art';
import { powerPill } from './campaign';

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

/** The one move worth planning for, in plain words: a wound-up blow first, then board tricks, then double hits and mending. */
export function signatureMove(e: EnemyDef): { name: string; text: string } | null {
  const lists = e.boss ? e.boss.phases.map((p) => p.pattern) : [e.pattern];
  for (const l of lists) {
    const i = l.findIndex((x) => x.windup);
    if (i < 0) continue;
    const big = l[(i + 1) % l.length];
    return { name: big.name, text: `Winds up a turn, then hits for ${big.damage}. ${big.interruptible ? 'Break its armor to cancel it.' : 'Save your Guard for it.'}` };
  }
  const all = lists.flat(), find = (t: (i: (typeof all)[number]) => boolean) => all.find(t);
  let i = find((x) => !!x.siphon); if (i) return { name: i.name, text: `Drains ${i.siphon} charge from your fullest element.` };
  i = find((x) => !!x.hex); if (i) return { name: i.name, text: 'Seals your fullest row for a turn.' };
  i = find((x) => !!x.stones); if (i) return { name: i.name, text: `Drops ${i.stones} stone block${i.stones === 1 ? '' : 's'} on your board.` };
  i = find((x) => !!x.barrier); if (i) return { name: i.name, text: `Blocks ${i.barrier} of your strike that turn.` };
  i = find((x) => !!x.heal); if (i) return { name: i.name, text: `Heals ${i.heal}${i.interruptible ? ' unless you break its armor' : ''}.` };
  i = find((x) => x.hits === 2); if (i) return { name: i.name, text: `Two hits, ${i.damage} in all. Guard both.` };
  i = find((x) => x.status === 'burn'); if (i) return { name: i.name, text: 'Leaves you burning for a few turns.' };
  const top = all.slice().sort((x, y) => y.damage - x.damage)[0];
  return top && top.damage > 0 ? { name: top.name, text: `Its hardest hit: ${top.damage}${top.interruptible ? '. Break its armor to cancel it.' : '.'}` } : null;
}

/** Mission briefing: the foe first (who, weak to what, its signature move), then your loadout, the stars, the pay, one Start. */
register('preview', (params) => {
  const missionId = String(params?.missionId ?? store.save.selectedMission);
  const el = h('div', { class: 'preview-screen mb' });
  const body = h('div', { class: 'mb-body scroll-y' });
  const foot = h('div', { class: 'mb-foot' });
  let fight = 0;

  const render = () => {
    const m = getMission(missionId)!;
    const s = store.save, lo = s.loadout, w = getWeapon(lo.weapon)!, hero = getHero(lo.hero)!;
    fight = Math.min(fight, m.encounters.length - 1);

    // ---- the foe ----
    const st = stage(battleBgKey(m.chapter), 1280 / 850);
    st.el.style.filter = battleBgFilter(m.chapter);
    const foeBox = h('div', { class: 'mb-foe' }), info = h('div', { class: 'mb-info' }), sig = h('div', { class: 'mb-sig' });
    const tabs = m.encounters.length > 1 ? h('div', { class: 'mb-tabs' }, ...m.encounters.map((e, i) => {
      const b = h('button', { class: 'mb-tab', type: 'button', 'aria-label': `Fight ${i + 1}: ${e.enemy.name}` }, foePortrait(e.enemy.id, 48), h('b', { class: 'num' }, String(i + 1)));
      b.addEventListener('click', () => { if (i === fight) return; sfx('tick'); buzz(6); fight = i; showFoe(true); });
      return b;
    })) : null;
    const showFoe = (swap: boolean) => {
      const e = m.encounters[fight].enemy, boss = !!e.boss, mv = signatureMove(e);
      const im = h('img', { src: img(enemyArtKey(e.id)), alt: '', draggable: 'false', style: { filter: enemyTint(e.id) } });
      foeBox.classList.toggle('boss', boss);
      foeBox.replaceChildren(h('i', { class: 'mb-glow' }), h('span', { class: 'mb-stand' }, im));
      info.replaceChildren(
        h('small', null, boss ? `Boss, ${e.boss!.phases.length} phases` : m.encounters.length > 1 ? `Fight ${fight + 1} of ${m.encounters.length}` : m.kind === 'challenge' ? 'Elite' : 'Your foe'),
        h('h1', { class: `display${nameFit(e.name, 15, 12)}` }, e.name),
        h('div', { class: 'mb-tags' },
          e.weak ? h('span', { class: `mb-weak e-${e.weak}` }, elementIcon(e.weak, 22), h('span', null, 'Weak to ', h('b', null, ELEMENT_NAME[e.weak]))) : null,
          h('span', null, h('b', { class: 'num' }, String(e.maxHp)), ' HP'), e.armor ? h('span', null, h('b', { class: 'num' }, String(e.armor)), ' armor') : null));
      sig.replaceChildren(...(mv ? [h('i', { 'aria-hidden': 'true' }, svg(ICONS.bolt, 'ico')), h('p', null, h('b', null, mv.name), mv.text)] : []));
      sig.hidden = !mv;
      tabs?.querySelectorAll('.mb-tab').forEach((t, i) => { t.classList.toggle('on', i === fight); t.setAttribute('aria-pressed', String(i === fight)); });
      motion(im, [{ opacity: 0, transform: `translateX(${swap ? 40 : 26}px) scale(1.04)` }, { opacity: 1, transform: 'none' }], { duration: swap ? 260 : 420, fill: 'backwards' });
    };
    const scene = h('div', { class: `mb-scene k-${m.kind}` }, st.el, h('i', { class: 'mb-shade' }), foeBox,
      h('div', { class: 'mb-top' }, iconBtn('back', 'Back', () => app.back(), 'sm'), h('span', { class: 'mb-crumb' }, h('b', { class: 'num' }, `${m.chapter}-${m.index}`), h('span', null, m.name))),
      tabs, info);
    showFoe(false);
    requestAnimationFrame(() => st.layout());

    // ---- your loadout ----
    const slot = (label: string, art: Node, cls: string, aria: string, go: () => void) => h('button', { class: `mb-slot ${cls}`, type: 'button', 'aria-label': aria, onclick: () => { sfx('tap'); buzz(6); go(); } }, h('span', { class: 'mb-slot-art' }, art), h('b', null, label));
    const runes = socketed(s, lo.hero), sockets = socketCount(s);
    const rune = forgeOpen(s) ? slot('Runes', h('span', { class: 'mb-runes' }, ...Array.from({ length: sockets }, (_, i) => { const r = getRune(runes[i]); return r ? runeArt(r.id, r.rarity, sockets > 2 ? 28 : 36) : runeSocketArt(sockets > 2 ? 28 : 36); })), 'runes',
      `Change runes: ${runes.slice(0, sockets).map((r) => getRune(r)?.name ?? 'empty').join(', ')}`, () => app.push('forge')) : null;
    const load = h('div', { class: 'mb-load' + (rune ? '' : ' two') },
      slot(hero.name, heroPortrait(lo.hero, lo.skin, 54), 'hero', `Change hero: ${hero.name}`, () => app.push('heroes', { pushed: true })),
      slot(w.name, itemArt(w.id, 50), `weapon r-${w.rarity}`, `Change weapon: ${w.name}`, () => app.push('collection', { pushed: true })),
      rune, powerPill(m));

    // ---- stars ----
    const flags = starFlags(s, m.id);
    const star = (on: boolean, text: string) => h('li', { class: on ? 'done' : '' }, svg(ICONS.star, 'star' + (on ? ' on' : '')), h('span', null, text));
    const stars = h('ul', { class: 'mb-stars' }, star(flags[0], 'Win'), star(flags[1], `Keep ${Math.round(m.hpStarThreshold * 100)}% HP`), star(flags[2], m.skill.text));

    // ---- what it pays: a guaranteed item only when guaranteed; the chest's real chances sit behind Odds (F-12) ----
    const rp = missionRewardPreview(s, m.id), hook = missionHook(m.id), sure = rp.kind !== 'chest';
    const odds = h('button', { class: 'mb-odds', type: 'button', 'aria-label': 'Victory Chest odds' }, 'Odds');
    odds.addEventListener('click', () => oddsModal(computeOdds(store.save, makeChest(store.save, 'preview_probe', m.chapter, 'probe'))));
    const vault = m.kind === 'boss' && hook.lead === 'First clear';
    const pay = h('div', { class: 'mb-pay' }, h('span', { class: 'mb-pay-art', role: 'img', 'aria-label': vault ? 'With an Aurora Vault' : 'With a Victory Chest' }, sure ? kitIcon({ kind: 'item', id: rp.itemId }, 46) : null, vault ? chestArt('vault', 46) : chestArt('victory', 46)),
      h('span', { class: 'mb-pay-txt' }, h('small', null, hook.lead), h('b', null, hook.strong)), rewardChip({ kind: 'xp', amount: hook.xp }), odds);

    const mercy = mercyFor(m.id);
    const mercyHint = mercy > 0 ? h('p', { class: 'mb-mercy' }, h('b', null, 'Mercy'), ` The foe has ${Math.round(mercy)}% less HP this try.`) : null;
    body.replaceChildren(scene, h('div', { class: 'mb-sheet' }, sig, mercyHint, load, stars, pay));

    const resuming = s.activeEncounter?.missionId === m.id && !s.activeEncounter.practice;
    foot.replaceChildren(button(resuming ? 'Resume' : 'Start', 'big wide glow', () => {
      if (resuming) { app.replace('combat', { resume: true }); return; }
      const other = store.save.activeEncounter;
      if (other && !other.practice && getMission(other.missionId)) { confirmAbandon(other.missionId, m.id); return; }
      app.replace('combat', { missionId: m.id });
    }, 'swords'));
  };
  el.append(body, foot);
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
