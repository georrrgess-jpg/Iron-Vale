/**
 * Heroes (route `heroes`): built to the Armory standard.
 *  - Stage: the selected hero's full rig on the lit pedestal (rarity aura from the skin), a plate with name, role,
 *    hero rank crest and ability. Skins are tried on live: picking one swaps the rig with a short swing.
 *  - Heroes | Skins tab strip with a sliding indicator.
 *  - Heroes tab: the roster (rank or unlock requirement on every card), the unlock path for a locked hero, the ability
 *    in plain words (built from the damage guide vocabulary), a stats compare against the equipped hero and the
 *    hero mastery ladder with Claim.
 *  - Skins tab: the selected hero's skins as rarity-framed Armory cards; tap tries on, tap again uses it.
 *  - One docked primary action: Equip / Use skin / Buy / Go to the chapter that unlocks the hero.
 * Opened from another screen (pushed), it shows Back. Params: { pushed?, tab?: 'heroes' | 'skins', hero? }.
 */
import { h, svg, append } from '../dom';
import { register, app } from '../../app/app';
import { store } from '../../app/store';
import { img } from '../../game/assets';
import { sfx, buzz, playMusic, vo } from '../../game/audio';
import { ICONS } from '../icons';
import { button, iconBtn, rarityTag, openSettings, compactNum, tabStrip } from '../components';
import { CHALLENGE_LIST, challengeRecord } from '../core_adapters';
import { buildRig } from '../rig';
import { bodyThumb } from './preview';
import { HEROES, SKINS, getHero, getSkin, getWeapon } from '../../core/content/items';
import { CHAPTERS, chapterMissions, isMissionCleared, isMissionUnlocked, highestUnlockedChapter } from '../../core/content/campaign';
import { equip, markSeen, chapterStars, selectMission } from '../../core/progression';
import { catalog } from '../../core/chest';
import { heroMasteryStatus, heroRankName, heroRewardForRank, rewardText } from '../../core/mastery';
import { HERO_RANK_WINS, HERO_RANK_NAMES } from '../../core/balance';
import { ABILITY_COOLDOWN, BRACE_GUARD, SHELL_GUARD, KITE_TIMING_WIDEN, VELA_MAX_REMOVALS, WARD_BLOCK, RIME_UNITS } from '../../core/combat';
import { GUARD_CAP } from '../../core/board';
import { DAMAGE_TERMS } from '../../core/damage_explain';
import { heroCrest, claimHero, rewardChips, heroTierOf } from '../mastery';
import { motion, popIn, enterList, DUR, EASE } from '../motion';
import { confirmBuy } from './collection';
import type { HeroId, Rarity } from '../../core/types';
import '../css/heroes.css';

const ABILITY_ICON: Record<string, keyof typeof ICONS> = { brace: 'shield', shell: 'shield', focus: 'eye', lantern: 'bolt', ward: 'heart', swap: 'dice', rime: 'swords' };
const T = DAMAGE_TERMS;

/** The ability in plain words: what it does, the one rule worth knowing, and when it shines. */
export function abilityPlain(hero: HeroId): { what: string; rule: string; when: string; kind: string } {
  switch (getHero(hero)?.ability.id) {
    case 'brace': return { kind: T.guard, what: `Adds ${BRACE_GUARD} ${T.guard} this turn, even past the usual max of ${GUARD_CAP}.`,
      rule: `${T.guard} comes off the enemy's hit first; your timing then cuts what is left.`, when: 'Use it on the turn a big attack is coming.' };
    case 'shell': return { kind: T.guard, what: `Adds ${SHELL_GUARD} ${T.guard} this turn, even past the usual max of ${GUARD_CAP}.`,
      rule: `${T.guard} comes off the enemy's hit first; your timing then cuts what is left.`, when: 'The biggest single block: save it for a heavy swing.' };
    case 'focus': return { kind: 'Timing', what: `Makes the Strike and Guard windows ${Math.round(KITE_TIMING_WIDEN * 100)}% wider this turn.`,
      rule: `${T.perfect} hits deal the most; a wider window makes them easier to land.`, when: 'Use it when a Strike or Guard really has to land.' };
    case 'lantern': return { kind: 'Board', what: `Removes up to ${VELA_MAX_REMOVALS} filled cells from the board.`,
      rule: 'Removed cells do not count as clears, so they bank no Attack.', when: 'Use it to unjam a crowded board before you run out of room.' };
    case 'ward': return { kind: T.guard, what: `Cancels the status effect of this attack. With no effect to cancel, you take ${Math.round(WARD_BLOCK * 100)}% less from it.`,
      rule: 'Status effects (seals, poison and the like) are often worse than the damage.', when: 'Use it against attacks that carry an effect.' };
    case 'swap': return { kind: 'Board', what: 'Turns one piece in your tray into a small 2-cell bar.',
      rule: 'Small pieces fit almost anywhere, which keeps a full board alive.', when: 'Use it when a piece will not fit.' };
    case 'rime': return { kind: T.attack, what: `Banks ${RIME_UNITS} ${T.attack} and ${RIME_UNITS} armor break for this turn's Strike.`,
      rule: 'It counts even if you clear nothing, so the Strike always lands; timing still multiplies it.', when: 'Use it on an armored foe, or to finish one off.' };
    default: return { kind: '', what: getHero(hero)?.ability.description ?? '', rule: '', when: '' };
  }
}

register('heroes', (params) => {
  const pushed = !!params?.pushed;
  const el = h('div', { class: 'heroes-screen he' + (pushed ? ' pushed' : '') });
  const head = h('div', { class: 'he-head page-head' });
  const stageEl = h('div', { class: 'ar-stage he-stage' });
  const tabsHost = h('div', { class: 'he-tabs' });
  const scroller = h('div', { class: 'he-scroll scroll-y' });
  const dock = h('div', { class: 'he-dock ar-dock' });
  el.append(head, stageEl, tabsHost, scroller, dock);

  let tab: 'heroes' | 'skins' = params?.tab === 'skins' ? 'skins' : 'heroes';
  let heroSel: HeroId = (getHero(String(params?.hero ?? '')) ? params!.hero : store.save.loadout.hero) as HeroId;
  let skinSel: string = store.save.loadout.skin;
  const loadoutKey = () => `${store.save.loadout.hero}|${store.save.loadout.skin}`;
  let lastLoadout = loadoutKey();
  let shownSave: unknown = null;
  let entered = false;

  const s0 = () => store.save;
  const unlocked = (id: HeroId) => s0().unlockedHeroes.includes(id);
  const heroSkin = (hero: HeroId) => (hero === s0().loadout.hero ? s0().loadout.skin : (s0().heroLoadouts[hero]?.skin ?? defaultSkin(hero)));
  const heroWeapon = (hero: HeroId) => (hero === s0().loadout.hero ? s0().loadout.weapon : (s0().heroLoadouts[hero]?.weapon ?? s0().loadout.weapon));
  const shownSkin = () => (tab === 'skins' ? skinSel : heroSkin(heroSel));

  // ------------------------------------------------------------------ header
  const renderHead = () => {
    head.replaceChildren(
      h('div', { class: 'ph-slot ph-l' }, pushed ? iconBtn('back', 'Back', () => app.back(), 'sm') : null),
      h('div', { class: 'ribbon-wrap' }, h('h1', { class: 'ribbon' }, 'Heroes')),
      h('div', { class: 'ph-slot ph-r' }, pushed
        ? h('div', { class: 'token-pill', 'data-fly': 'tokens', 'aria-label': `${s0().tokens} tokens` }, h('span', { class: 'coin' }), h('b', { class: 'num' }, compactNum(s0().tokens)))
        : iconBtn('gear', 'Settings', () => openSettings(), 'round')));
  };

  // ------------------------------------------------------------------ stage
  const aura = h('div', { class: 'ar-aura', 'aria-hidden': 'true' });
  const rays = h('div', { class: 'ar-rays', 'aria-hidden': 'true' });
  const ped = h('div', { class: 'ar-ped', 'aria-hidden': 'true' }, h('i', { class: 'pg' }), h('i', { class: 'pb' }), h('i', { class: 'pt' }), h('i', { class: 'pr' }));
  const fig = h('div', { class: 'ar-fig', 'aria-hidden': 'true' });
  const flash = h('div', { class: 'ar-flash', 'aria-hidden': 'true' });
  const plate = h('div', { class: 'ar-plate he-plate' });
  stageEl.append(aura, rays, ped, fig, flash, plate);
  let rigKey = '';
  let swingTimer = 0;

  const drawRig = (pose: 'idle' | 'attack', force = false) => {
    const H = stageEl.clientHeight, W = stageEl.clientWidth;
    if (!H || !W) return false;
    const skin = shownSkin(), weapon = heroWeapon(heroSel);
    const key = `${heroSel}|${skin}|${weapon}|${pose}|${W}x${H}|${unlocked(heroSel)}`;
    if (key === rigKey && !force) return true;
    const first = rigKey === '';
    rigKey = key;
    const colW = Math.min(W * 0.5, 200);
    let hh = Math.max(96, H - 22);
    const mk = () => buildRig({ hero: heroSel, skin, weapon, family: getWeapon(weapon)?.family, pose, height: hh, breathe: pose === 'idle' });
    let rig = mk();
    const rw0 = parseFloat(rig.style.width);
    if (rw0 > colW * 1.2) { hh = Math.floor(hh * (colW * 1.2) / rw0); rig = mk(); }
    const rw = parseFloat(rig.style.width), rh = parseFloat(rig.style.height);
    const cx = Math.max(rw / 2 + 4, W * 0.27);
    Object.assign(rig.style, { left: `${cx - rw / 2 + (pose === 'attack' ? rw * 0.06 : 0)}px`, top: `${H - 14 - rh}px` });
    if (!unlocked(heroSel)) rig.style.filter = 'saturate(.35) brightness(.6) drop-shadow(0 6px 8px rgba(0,0,0,.5))';
    fig.replaceChildren(rig);
    if (!first) motion(rig, [{ opacity: 0.25, transform: 'translateY(6px) scale(.97)' }, { opacity: 1, transform: 'none' }], { duration: 200 });
    return true;
  };

  const drawStage = (o: { swing?: boolean; pulse?: boolean } = {}) => {
    const s = s0();
    const hd = getHero(heroSel)!;
    const skin = getSkin(shownSkin());
    const rarity: Rarity = skin?.rarity ?? 'common';
    stageEl.className = `ar-stage he-stage r-${rarity}` + (unlocked(heroSel) ? '' : ' locked');
    const hs = heroMasteryStatus(s, heroSel);
    const isEq = heroSel === s.loadout.hero;
    const ab = hd.ability;
    plate.replaceChildren();
    append(plate, [
      h('small', { class: 'he-kicker' }, tab === 'skins' && skin ? `${hd.name} skin` : hd.identity),
      h('b', { class: 'ar-pname display' }, tab === 'skins' && skin ? skin.name : hd.name),
      tab === 'skins' && skin ? h('span', { class: 'ar-pm' }, rarityTag(skin.rarity)) : null,
      unlocked(heroSel)
        ? h('span', { class: 'he-rank' }, heroCrest(hs.rank, { size: 40, progress: hs.progress, label: `Hero rank ${hs.rank}, ${hs.name}` }), h('span', null, h('b', null, hs.name), h('small', { class: 'num' }, `${hs.wins} win${hs.wins === 1 ? '' : 's'}`)))
        : h('span', { class: 'he-lockchip' }, svg(ICONS.lock, 'ico'), `Clear Chapter ${hd.unlockChapter}`),
      h('span', { class: 'he-abchip' }, svg(ICONS[ABILITY_ICON[ab.id] ?? 'shield'], 'ico'), h('b', null, ab.name), h('small', null, abilityPlain(heroSel).kind)),
      isEq && tab === 'heroes' ? h('span', { class: 'he-eq' }, svg(ICONS.check, 'ico'), 'Equipped') : null]);
    if (swingTimer) { clearTimeout(swingTimer); swingTimer = 0; }
    drawRig(o.swing ? 'attack' : 'idle');
    if (o.swing) swingTimer = window.setTimeout(() => { swingTimer = 0; drawRig('idle'); }, 650);
    if (o.pulse) {
      motion(aura, [{ opacity: 0.35, transform: 'scale(.8)' }, { opacity: 1, transform: 'scale(1.08)', offset: 0.5 }, { opacity: 1, transform: 'scale(1)' }], { duration: 420, skipReduced: true });
      motion(plate, [{ opacity: 0, transform: 'translateX(10px)' }, { opacity: 1, transform: 'none' }], { duration: DUR.page });
    }
  };

  /** Equip moment: flash over the hero, a lift and a spring settle (transform/opacity only). */
  const equipFx = () => {
    motion(flash, [{ opacity: 0 }, { opacity: 0.85, offset: 0.25 }, { opacity: 0 }], { duration: 560, skipReduced: true });
    motion(fig, [{ transform: 'none' }, { transform: 'translateY(-5px) scale(1.06)', offset: 0.35 }, { transform: 'none' }], { duration: 520, easing: EASE.spring, skipReduced: true });
    stageEl.classList.remove('ar-burst'); void stageEl.offsetWidth; stageEl.classList.add('ar-burst');
    window.setTimeout(() => stageEl.classList.remove('ar-burst'), 900);
  };

  // ------------------------------------------------------------------ tabs
  let strip: ReturnType<typeof tabStrip<'heroes' | 'skins'>> | null = null;
  const renderTabs = () => {
    const s = s0();
    const heroN = HEROES.filter((x) => s.unlockedHeroes.includes(x.id)).length;
    const skins = SKINS.filter((k) => k.hero === heroSel);
    const owned = skins.filter((k) => s.ownedSkins.includes(k.id)).length;
    const newSkins = s.newItems.some((i) => s.ownedSkins.includes(i) && getSkin(i)?.hero === heroSel);
    const newHeroes = s.newItems.some((i) => s.unlockedHeroes.includes(i as HeroId));
    strip = tabStrip<'heroes' | 'skins'>([
      { id: 'heroes', label: 'Heroes', sub: `${heroN}/${HEROES.length}`, dot: newHeroes, aria: `Heroes, ${heroN} of ${HEROES.length} unlocked` },
      { id: 'skins', label: `${getHero(heroSel)?.name ?? ''} skins`, sub: `${owned}/${skins.length}`, dot: newSkins, aria: `${getHero(heroSel)?.name} skins, ${owned} of ${skins.length} owned` },
    ], tab, (t) => setTab(t), 'he-strip');
    tabsHost.replaceChildren(strip.el);
  };
  const setTab = (t: 'heroes' | 'skins') => {
    if (t === tab) return;
    tab = t;
    if (t === 'skins') skinSel = heroSkin(heroSel);
    scroller.scrollTop = 0;
    renderBody(true); drawStage({ swing: t === 'skins', pulse: true }); renderDock();
    // the panel content slides in from the side it came from
    motion(scroller, [{ opacity: 0, transform: `translateX(${t === 'skins' ? 18 : -18}px)` }, { opacity: 1, transform: 'none' }], { duration: 220 });
  };

  // ------------------------------------------------------------------ heroes tab
  const heroCard = (id: HeroId): HTMLElement => {
    const s = s0();
    const hd = getHero(id)!;
    const open = unlocked(id);
    const isEq = s.loadout.hero === id;
    const hs = heroMasteryStatus(s, id);
    const isNew = s.newItems.includes(id);
    const skin = getSkin(heroSkin(id));
    const card = h('button', { class: `he-card r-${skin?.rarity ?? 'common'}` + (id === heroSel ? ' sel' : '') + (open ? '' : ' locked') + (isEq ? ' eq' : ''), type: 'button',
      'aria-pressed': String(id === heroSel), 'data-hero': id,
      'aria-label': `${hd.name}${open ? `, rank ${hs.rank} ${hs.name}` : `, locked, clear Chapter ${hd.unlockChapter}`}${isEq ? ', equipped' : ''}${isNew ? ', new' : ''}` });
    append(card, [
      h('span', { class: 'he-card-art' }, heroThumb(id, heroSkin(id), 72)),
      h('b', { class: 'he-card-name' }, hd.name),
      open ? h('span', { class: 'he-card-sub' }, heroCrest(hs.rank, { size: 22, progress: hs.progress }), h('span', null, hs.name))
        : h('span', { class: 'he-card-sub lock' }, svg(ICONS.lock, 'ico'), h('span', null, `Ch. ${hd.unlockChapter}`)),
      isEq ? h('span', { class: 'he-card-eq', 'aria-hidden': 'true' }, svg(ICONS.check, 'ico')) : null,
      isNew ? h('span', { class: 'ar-new' }, 'NEW') : null,
      open && hs.claimable.length ? h('i', { class: 'ar-dot claim', 'aria-hidden': 'true' }) : null]);
    card.addEventListener('click', () => {
      if (heroSel === id && open && !isEq) { equipHero(); return; }
      if (heroSel === id) return;
      const prev = heroSel;
      heroSel = id; sfx('tab'); buzz(6);
      if (unlocked(id)) vo(`${id}_select`, { interrupt: true });
      if (s0().newItems.includes(id)) store.set(markSeen(s0(), id));
      roster.querySelector(`[data-hero="${prev}"]`)?.classList.remove('sel');
      card.classList.add('sel');
      skinSel = heroSkin(id);
      renderTabs(); renderDetails(); drawStage({ pulse: true }); renderDock();
    });
    return card;
  };

  const roster = h('div', { class: 'he-roster scroll-x', role: 'list', 'aria-label': 'Heroes' });
  const details = h('div', { class: 'he-details' });

  const section = (cls: string, title: string, ...kids: Array<HTMLElement | null>) =>
    h('section', { class: 'he-sec ' + cls }, h('h3', { class: 'he-h' }, title), ...kids);

  const unlockPath = (): HTMLElement | null => {
    if (unlocked(heroSel)) return null;
    const s = s0();
    const hd = getHero(heroSel)!;
    const meta = CHAPTERS[hd.unlockChapter - 1];
    if (!meta) return null;
    const ms = chapterMissions(hd.unlockChapter);
    const done = ms.filter((m) => isMissionCleared(s, m.id)).length;
    const reachable = highestUnlockedChapter(s) >= hd.unlockChapter;
    const steps = h('ol', { class: 'he-path' }, ...ms.map((m) => h('li', { class: isMissionCleared(s, m.id) ? 'done' : isMissionUnlocked(s, m.id) ? 'open' : '' , 'aria-label': `${m.chapter}-${m.index} ${m.name}${isMissionCleared(s, m.id) ? ', cleared' : ''}` },
      m.kind === 'boss' ? svg(ICONS.skull, 'ico') : h('b', { class: 'num' }, String(m.index)))));
    return section('he-unlock', `Unlock ${hd.name}`,
      h('p', { class: 'he-p' }, `Defeat ${meta.boss}, the boss of Chapter ${meta.id} (${meta.region}), at mission ${meta.id}-8.`),
      steps,
      h('div', { class: 'he-progress' }, h('span', { class: 'he-bar', role: 'progressbar', 'aria-label': `Chapter ${meta.id} progress`, 'aria-valuemin': '0', 'aria-valuemax': '8', 'aria-valuenow': String(done) }, h('i', { style: `--f:${done / 8}` })),
        h('small', { class: 'num' }, `${done}/8 cleared`)),
      reachable ? null : h('p', { class: 'he-p dim' }, `Chapter ${meta.id} opens after Chapter ${meta.id - 1}.`));
  };

  const abilityCard = (): HTMLElement => {
    const hd = getHero(heroSel)!;
    const p = abilityPlain(heroSel);
    return section('he-ability', 'Ability',
      h('div', { class: 'he-ab-top' }, h('span', { class: 'he-ab-ico' }, svg(ICONS[ABILITY_ICON[hd.ability.id] ?? 'shield'], 'ico')),
        h('div', null, h('b', { class: 'display' }, hd.ability.name), h('small', null, `${p.kind} ability · recharges in ${ABILITY_COOLDOWN} turns`))),
      h('p', { class: 'he-p strong' }, p.what),
      p.rule ? h('p', { class: 'he-p' }, p.rule) : null,
      p.when ? h('p', { class: 'he-tip' }, svg(ICONS.bolt, 'ico'), h('span', null, p.when)) : null);
  };

  const statsCard = (): HTMLElement => {
    const s = s0();
    const me = getHero(heroSel)!;
    const eqId = s.loadout.hero;
    const eq = getHero(eqId)!;
    const cmp = eqId !== heroSel;
    const hsMe = heroMasteryStatus(s, heroSel), hsEq = heroMasteryStatus(s, eqId);
    const row = (label: string, a: string, b?: string, better?: boolean | null) => h('div', { class: 'he-kv' + (cmp ? ' cmp' : '') },
      h('span', null, label), h('b', { class: better === true ? 'up' : better === false ? 'down' : '' }, a), cmp ? h('em', null, b ?? '') : null);
    return section('he-stats', cmp ? `${me.name} vs ${eq.name}` : 'Stats',
      cmp ? h('div', { class: 'he-kv head cmp' }, h('span'), h('b', null, me.name), h('em', null, `${eq.name} (equipped)`)) : null,
      row('Health', String(me.maxHp), String(eq.maxHp), me.maxHp === eq.maxHp ? null : me.maxHp > eq.maxHp),
      row('Ability', `${me.ability.name} (${abilityPlain(heroSel).kind})`, `${eq.ability.name} (${abilityPlain(eqId).kind})`),
      row('Recharge', `${ABILITY_COOLDOWN} turns`, `${ABILITY_COOLDOWN} turns`),
      row('Hero rank', unlocked(heroSel) ? `${hsMe.rank} ${hsMe.name}` : 'Locked', `${hsEq.rank} ${hsEq.name}`, !unlocked(heroSel) ? null : hsMe.rank === hsEq.rank ? null : hsMe.rank > hsEq.rank),
      h('p', { class: 'he-p dim' }, 'Every hero has the same health. They differ by ability, so pick the one that fits the fight.'));
  };

  const ladderCard = (): HTMLElement | null => {
    if (!unlocked(heroSel)) return null;
    const s = s0();
    const hs = heroMasteryStatus(s, heroSel);
    const rows = HERO_RANK_NAMES.map((name, i) => {
      const r = i + 1;
      const rw = heroRewardForRank(r);
      const reached = hs.rank >= r;
      const ready = hs.claimable.includes(r);
      const state = ready ? 'ready' : reached ? 'done' : r === hs.rank + 1 ? 'next' : 'locked';
      const li = h('li', { class: `he-lr ${state} t-${heroTierOf(r)}`, 'aria-label': `Rank ${r} ${name}, ${HERO_RANK_WINS[i]} wins${rw ? `: ${rewardText(rw)}` : ''}. ${ready ? 'Ready to claim' : reached ? 'Reached' : 'Locked'}` },
        h('span', { class: 'he-lr-node' }, heroCrest(r, { size: 40, progress: reached ? 1 : r === hs.rank + 1 ? hs.progress : 0 }), reached && !ready ? svg(ICONS.check, 'ico he-lr-ck') : null),
        h('span', { class: 'he-lr-t' }, h('b', null, name), h('small', { class: 'num' }, r === 1 ? 'Start' : `${HERO_RANK_WINS[i]} wins`)),
        h('span', { class: 'he-lr-rw' }, ...(rw ? rewardChips(rw) : [])));
      return li;
    });
    const fill = hs.rank >= HERO_RANK_NAMES.length ? 1 : ((hs.rank - 1) + hs.progress) / (HERO_RANK_NAMES.length - 1);
    const claim = hs.claimable.length ? button(`Claim ${hs.claimable.length} reward${hs.claimable.length > 1 ? 's' : ''}`, 'gold wide he-claim', () => {
      const r = claimHero(heroSel, claim!);
      if (r.ok) { popIn(stageEl.querySelector('.he-rank .mst-crest')); renderDetails(); renderRoster(); drawStage(); renderDock(); }
    }) : null;
    return section('he-ladder', 'Hero mastery',
      h('p', { class: 'he-p' }, hs.maxed ? `${hs.wins} wins. Highest rank reached.` : `${hs.next! - hs.wins} more win${hs.next! - hs.wins === 1 ? '' : 's'} with ${getHero(heroSel)!.name} to reach ${heroRankName(hs.rank + 1)}.`),
      h('ol', { class: 'he-lad', style: `--f:${fill}` }, ...rows),
      claim);
  };

  const renderRoster = () => {
    roster.replaceChildren(...HEROES.map((x) => heroCard(x.id)));
    requestAnimationFrame(() => {
      const sel = roster.querySelector<HTMLElement>('.sel');
      if (sel) roster.scrollLeft = sel.offsetLeft - (roster.clientWidth - sel.offsetWidth) / 2;
    });
  };
  const renderDetails = () => {
    details.replaceChildren(...[unlockPath(), abilityCard(), statsCard(), ladderCard()].filter((x): x is HTMLElement => !!x));
  };

  // ------------------------------------------------------------------ skins tab
  const skinCard = (k: typeof SKINS[number]): HTMLElement => {
    const s = s0();
    const own = s.ownedSkins.includes(k.id);
    const inUse = heroSkin(k.hero as HeroId) === k.id && own;
    const isNew = s.newItems.includes(k.id) && own;
    const entry = own ? undefined : catalog(s).find((e) => e.id === k.id);
    const card = h('button', { class: `ar-card sk he-skin r-${k.rarity}` + (k.id === skinSel ? ' sel' : '') + (own ? '' : ' locked') + (inUse ? ' eq' : ''), type: 'button',
      'aria-pressed': String(k.id === skinSel), 'data-skin': k.id,
      'aria-label': `${k.name}, ${k.rarity}${inUse ? ', in use' : ''}${own ? '' : ', not owned'}${isNew ? ', new' : ''}` });
    append(card, [h('i', { class: `ar-gem g-${k.rarity}`, 'aria-hidden': 'true' }),
      h('span', { class: 'ar-art body' }, heroThumb(k.hero, k.id, 82)),
      h('b', { class: 'ar-name display' }, k.name),
      own ? h('span', { class: 'ar-stats one' }, h('span', { class: 'ar-atkc' }, k.rarity[0].toUpperCase() + k.rarity.slice(1)))
        : h('span', { class: 'ar-lockline' }, svg(ICONS.lock, 'ico'), h('span', null, entry?.purchasable ? `${entry.price} tokens` : shortUnlock(k.source, k.unlockText))),
      h('span', { class: 'ar-foot' }, k.id === skinSel && own && !inUse && unlocked(heroSel) ? h('span', { class: 'ar-hint' }, 'Tap to use') : null),
      inUse ? h('span', { class: 'ar-eqb' }, svg(ICONS.check, 'ico'), 'In use') : null,
      isNew ? h('span', { class: 'ar-new' }, 'NEW') : null]);
    card.addEventListener('click', () => {
      if (skinSel === k.id && own && !inUse && unlocked(heroSel)) { useSkin(); return; }
      if (skinSel === k.id) return;
      skinSel = k.id; sfx('tick'); buzz(6);
      if (s0().newItems.includes(k.id)) store.set(markSeen(s0(), k.id));
      renderBody(false); drawStage({ swing: true, pulse: true }); renderDock();
    });
    return card;
  };

  const heroChips = (): HTMLElement => h('div', { class: 'ar-filters he-chips scroll-x' }, ...HEROES.map((x) => {
    const open = unlocked(x.id);
    return h('button', { class: 'chip ar-chip' + (x.id === heroSel ? ' on' : '') + (open ? '' : ' dim'), type: 'button', 'aria-pressed': String(x.id === heroSel),
      onclick: () => { if (heroSel === x.id) return; heroSel = x.id; skinSel = heroSkin(x.id); sfx('tab'); buzz(5); if (open) vo(`${x.id}_select`, { interrupt: true }); renderTabs(); renderBody(false); drawStage({ swing: true, pulse: true }); renderDock(); } },
      x.name, open ? null : svg(ICONS.lock, 'ico lk'));
  }));

  // ------------------------------------------------------------------ body + dock
  const renderBody = (fresh: boolean) => {
    if (tab === 'heroes') {
      renderRoster(); renderDetails();
      scroller.replaceChildren(roster, details);
      if (fresh && !entered) { enterList(roster, { cap: 6, step: 40 }); enterList(details, { cap: 4, step: 50, from: 120 }); }
    } else {
      const grid = h('div', { class: 'ar-grid he-skins' }, ...SKINS.filter((k) => k.hero === heroSel).map(skinCard));
      scroller.replaceChildren(heroChips(), grid, h('p', { class: 'he-p dim he-note' }, 'Skins change how a hero looks, never their stats.'));
      if (fresh) enterList(grid, { cap: 6, step: 40 });
      requestAnimationFrame(() => { const c = scroller.querySelector<HTMLElement>('.he-chips .on'); const row = c?.parentElement; if (c && row) row.scrollLeft = c.offsetLeft - (row.clientWidth - c.offsetWidth) / 2; });
    }
  };

  const goUnlock = () => {
    const hd = getHero(heroSel)!;
    const ms = chapterMissions(hd.unlockChapter);
    const target = ms.find((m) => isMissionUnlocked(s0(), m.id) && !isMissionCleared(s0(), m.id));
    sfx('tap'); buzz(8);
    if (target) store.set(selectMission(s0(), target.id));
    app.reset('campaign');
  };

  const equipHero = () => {
    const r = equip(s0(), { hero: heroSel });
    if (!r.ok) return;
    store.set(r.save); sfx('equip'); buzz(20);
    lastLoadout = loadoutKey();
    renderTabs(); renderBody(false); drawStage(); renderDock(); equipFx();
    if (pushed) window.setTimeout(() => { if (app.top?.el === el) app.back(); }, store.reduced ? 200 : 650);
  };
  const useSkin = () => {
    let next = s0();
    if (heroSel !== next.loadout.hero) { const r = equip(next, { hero: heroSel }); if (!r.ok) return; next = r.save; }
    const r = equip(next, { skin: skinSel });
    if (!r.ok) return;
    store.set(r.save); sfx('skin'); buzz(20);
    lastLoadout = loadoutKey();
    renderTabs(); renderBody(false); drawStage(); renderDock(); equipFx();
  };

  const renderDock = () => {
    const s = s0();
    const hd = getHero(heroSel)!;
    let title = hd.name, sub = '';
    let act: HTMLElement;
    if (tab === 'heroes') {
      if (!unlocked(heroSel)) {
        const meta = CHAPTERS[hd.unlockChapter - 1];
        sub = `Defeat ${meta?.boss ?? 'the boss'} (${hd.unlockChapter}-8)`;
        act = highestUnlockedChapter(s) >= hd.unlockChapter ? button(`Go to Ch. ${hd.unlockChapter}`, 'plum', goUnlock) : button('Locked', 'state', () => undefined, 'lock');
      } else if (heroSel === s.loadout.hero) { sub = 'Your hero in every fight'; act = button('Equipped', 'state', () => undefined, 'check'); }
      else { sub = `${hd.ability.name}: ${abilityPlain(heroSel).kind.toLowerCase()} ability`; act = button('Equip', 'glow', equipHero); }
    } else {
      const k = getSkin(skinSel) ?? SKINS.find((x) => x.hero === heroSel)!;
      title = k.name;
      const own = s.ownedSkins.includes(k.id);
      const entry = own ? undefined : catalog(s).find((e) => e.id === k.id);
      if (!unlocked(heroSel)) { sub = `Unlock ${hd.name} first`; act = button('Locked', 'state', () => undefined, 'lock'); }
      else if (own && heroSkin(heroSel) === k.id && heroSel === s.loadout.hero) { sub = 'In use'; act = button('In use', 'state', () => undefined, 'check'); }
      else if (own) { sub = heroSel === s.loadout.hero ? 'Owned' : `Also equips ${hd.name}`; act = button('Use skin', 'glow', useSkin); }
      else if (entry?.purchasable) {
        sub = k.unlockText;
        act = button(`Buy · ${entry.price}`, 'gold', () => confirmBuy(k.id, entry.price, () => { renderTabs(); renderBody(false); drawStage({ pulse: true }); renderDock(); equipFx(); }));
      } else {
        const [frac, cap] = skinProgress(k.id, k.source);
        sub = cap ? `${k.unlockText} (${cap})` : k.unlockText;
        act = button(frac !== undefined ? `${Math.round(Math.min(1, frac) * 100)}%` : 'Locked', 'state', () => undefined, 'lock');
      }
    }
    // already equipped / in use: drop the bar (it only repeated the stage, critic P1-29)
    const idle = (tab === 'heroes' && unlocked(heroSel) && heroSel === s.loadout.hero) || sub === 'In use';
    dock.hidden = idle;
    el.classList.toggle('he-dock-off', idle);
    dock.replaceChildren(h('span', { class: 'ar-dock-t' }, h('b', null, title), h('small', null, sub)), act);
  };

  // ------------------------------------------------------------------ lifecycle
  const renderAll = (fresh: boolean) => {
    shownSave = s0();
    renderHead(); renderTabs(); renderBody(fresh); drawStage(); renderDock();
  };
  const onResize = () => { rigKey = ''; drawRig('idle'); };
  return {
    el,
    tab: 'heroes',
    onParams: (p) => {
      if (p.tab === 'skins' || p.tab === 'heroes') tab = p.tab;
      if (getHero(String(p.hero ?? ''))) heroSel = p.hero as HeroId;
      shownSave = null;
    },
    onShow: () => {
      playMusic('home');
      // A changed loadout (elsewhere) re-syncs the selection; browsing a locked hero is kept.
      if (lastLoadout !== loadoutKey()) { heroSel = s0().loadout.hero; skinSel = s0().loadout.skin; lastLoadout = loadoutKey(); shownSave = null; }
      if (shownSave !== s0()) renderAll(!entered);
      entered = true;
      // The figure is drawn before the first paint whenever the stage can be measured, so it never pops in late.
      if (!drawRig('idle')) requestAnimationFrame(() => drawRig('idle'));
      window.addEventListener('resize', onResize);
    },
    onHide: () => { window.removeEventListener('resize', onResize); if (swingTimer) { clearTimeout(swingTimer); swingTimer = 0; } },
  };
});

/**
 * A hero's standing portrait for cards and rows. Uses the shared body-thumbnail key (preview.ts `bodyThumb`); when a hero has no
 * raster body of its own (a new hero drawn as SVG through the rig), the rig itself is drawn at the thumbnail height instead of
 * falling back to another hero's picture.
 */
export function heroThumb(hero: string, skin: string, height: number, cls = 'he-thumb'): HTMLElement {
  const key = bodyThumb(hero, skin);
  if (key.startsWith(`${hero}_`)) return h('img', { class: cls, src: img(key), alt: '', draggable: 'false' });
  const rig = buildRig({ hero: hero as HeroId, skin: skin || defaultSkin(hero as HeroId), weapon: null, pose: 'idle', height, breathe: false });
  return h('span', { class: `${cls} he-thumb-rig`, style: { height: `${height}px`, width: rig.style.width } }, rig);
}

function defaultSkin(hero: HeroId): string {
  return SKINS.find((k) => k.hero === hero && k.source === 'default')?.id ?? `${hero}_default`;
}

function shortUnlock(source: string, text: string): string {
  if (source === 'mastery') return 'Ch. 2 mastery';
  if (source === 'challenge') return 'Challenges';
  if (source === 'milestone' && /(\d+) stars in Chapter (\d+)/i.test(text)) return `Ch. ${/Chapter (\d+)/i.exec(text)![1]} all stars`;
  if (source === 'milestone') return text.replace(/^First clear of /, 'Clear ').replace(/\.$/, '').replace(/ Banner Walk$/, '');
  if (source === 'chest') return 'Chests';
  return 'Locked';
}

export function lockBadge(text: string): HTMLElement {
  const b = h('div', { class: 'lock-badge' });
  b.appendChild(svg(ICONS.lock, 'ico'));
  b.appendChild(h('span', null, text));
  return b;
}

/** Progress toward a non-chest skin unlock. */
export function skinProgress(id: string, source: string): [number?, string?] {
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
