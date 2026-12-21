/**
 * Warden path (route `level`, pushed from the Home header strip, the Rewards hub and Settings). A top card with the big badge, rank band,
 * exact XP, the missions-to-next-level estimate and "Claim all"; a "how to earn XP" card; then a vertical reward track: one node per level
 * (claimed and dimmed, glowing and tappable, the "you are here" marker with the XP-fill line, locked ahead), larger haloed nodes for big
 * rewards and a banner at every rank band. Claims go through core `claimLevelReward`; chests open through the existing reveal flow.
 * Params: { focus?: level } scrolls to a level. Styling: css/level.css.
 */
import { h, svg } from '../dom';
import { ICONS } from '../icons';
import { register, app } from '../../app/app';
import { store } from '../../app/store';
import { sfx, buzz, playMusic } from '../../game/audio';
import { button, iconBtn, tokenPill, compactNum } from '../components';
import { countUp, flyTo, rewardBurst, squash } from '../juice';
import { levelBadge, bandName, bandOf, rewardIcon, rewardRarity } from '../levelup';
import { xpBar, rewardText, carrotChip, bandStyle } from '../level_home';
import {
  claimAllLevelRewards, claimLevelReward, estimateMissionsToLevel, levelClaimed, levelStatus, rewardForLevel, levelXpFloor, xpGuide, type LevelReward,
} from '../../core/level';
import { setProfileFrame, profileFrame } from '../../core/xp';
import { LEVEL_BAND_SIZE, LEVEL_MAX } from '../../core/balance';
import { chestArt, flyToCounter } from '../itemkit';

const fmt = (n: number) => n.toLocaleString('en-US');
const tone = (r: LevelReward) => rewardRarity(r);
const lockIc = () => svg(ICONS.lock, 'ico');

register('level', (params) => {
  const el = h('div', { class: 'level-screen' });
  const head = h('div', { class: 'lv-head page-head' });
  const scroller = h('div', { class: 'lv-scroll scroll-y' });
  el.append(head, scroller);
  let pill = tokenPill();
  let pillNum = pill.querySelector<HTMLElement>('b')!;
  let shownSave: unknown = null;
  let heroEl: HTMLElement | null = null;
  const chestOf = new Map<number, string>();
  let busy = false;

  const renderHead = () => {
    pill = tokenPill();
    pillNum = pill.querySelector<HTMLElement>('b')!;
    head.replaceChildren(
      h('div', { class: 'ph-slot ph-l' }, iconBtn('back', 'Back', () => app.back(), 'sm')),
      h('div', { class: 'ribbon-wrap' }, h('h1', { class: 'ribbon' }, 'Warden path')),
      h('div', { class: 'ph-slot ph-r' }, pill));
  };

  // ------------------------------------------------------------ claim feedback
  /** A short stack of reward chips that pops in above the track, then fades (aria-live so it is announced). */
  const gainChips = (rewards: LevelReward[]) => {
    const merged: Array<{ r: LevelReward | null; text: string }> = [];
    const tok = rewards.filter((r) => r.kind === 'tokens').reduce((n, r) => n + (r.amount ?? 0), 0);
    if (tok) merged.push({ r: null, text: `+${fmt(tok)} tokens` });
    for (const r of rewards) if (r.kind !== 'tokens') merged.push({ r, text: rewardText(r).title });
    const shown = merged.slice(0, 5);
    const layer = h('div', { class: 'lv-gain', role: 'status', 'aria-live': 'polite' },
      ...shown.map((m) => h('span', { class: `lv-gain-chip${m.r ? ` r-${tone(m.r)}` : ''}` }, m.r ? rewardIcon(m.r, 22) : h('i', { class: 'coin' }), h('b', null, m.text))),
      merged.length > shown.length ? h('span', { class: 'lv-gain-chip more' }, h('b', null, `+${merged.length - shown.length} more`)) : null);
    el.append(layer);
    const kids = Array.from(layer.children) as HTMLElement[];
    if (store.reduced) { window.setTimeout(() => layer.remove(), 2200); return; }
    kids.forEach((k, i) => k.animate([{ transform: 'translateY(14px) scale(.7)', opacity: 0 }, { transform: 'translateY(-3px) scale(1.08)', opacity: 1, offset: 0.55 }, { transform: 'none', opacity: 1 }],
      { duration: 380, delay: i * 130, easing: 'cubic-bezier(.34,1.56,.64,1)', fill: 'backwards' }));
    layer.animate([{ opacity: 1 }, { opacity: 1, offset: 0.78 }, { opacity: 0 }], { duration: 1900 + kids.length * 130, easing: 'ease-out' }).onfinish = () => layer.remove();
  };

  /** Tokens fly from `from` (with a trail) into the header pill, which flashes and counts up (ui/itemkit.ts collect beat). */
  const payTokens = (from: Element, amount: number, before: number) => {
    if (amount <= 0) return;
    if (store.reduced) { pillNum.textContent = compactNum(before + amount); return; }
    pillNum.textContent = compactNum(before);
    void flyToCounter(from, 'tokens', amount, { before, to: pill });
  };


  const equipFrame = (rewards: LevelReward[]) => {
    const f = rewards.find((r) => r.kind === 'frame' && r.id);
    if (f?.id && !profileFrame(store.save)) store.set(setProfileFrame(store.save, f.id));
  };

  const afterClaim = () => { shownSave = store.save; renderAll(false); };

  const claimOne = (level: number, from: HTMLElement, card: HTMLElement) => {
    if (busy) return;
    const before = store.save.tokens;
    const res = claimLevelReward(store.save, level);
    if (!res) return;
    busy = true;
    store.set(res.save);
    equipFrame([res.reward]);
    const chest = res.save.chests.find((c) => c.id.startsWith(`chest_level_${level}`) && !chestOf.has(level));
    if (chest) chestOf.set(level, chest.id);
    sfx('claim'); buzz([14, 24, 28]);
    const rarity = tone(res.reward);
    if (res.reward.big) { sfx('xpPop'); rewardBurst(from, { rarity: rarity === 'common' ? 'gold' : rarity, count: 16 }); }
    else rewardBurst(from, { rarity: 'gold', count: 9, sound: false });
    squash(card);
    if (res.reward.kind === 'tokens') payTokens(from, res.save.tokens - before, before);
    gainChips([res.reward]);
    window.setTimeout(() => { busy = false; afterClaim(); }, store.reduced ? 0 : 380);
  };

  const claimAll = (btn: HTMLElement) => {
    if (busy) return;
    const before = store.save.tokens;
    const res = claimAllLevelRewards(store.save);
    if (!res.rewards.length) return;
    busy = true;
    store.set(res.save);
    equipFrame(res.rewards);
    res.rewards.forEach((r) => {
      if (r.kind !== 'chest' && r.kind !== 'epicChest') return;
      const c = res.save.chests.find((x) => x.id.startsWith(`chest_level_${r.level}`));
      if (c) chestOf.set(r.level, c.id);
    });
    sfx('claim'); buzz([14, 24, 28, 24, 40]);
    const ORDER = ['common', 'rare', 'epic', 'legendary', 'mythic'];
    const bigIdx = res.rewards.findIndex((r) => r.big);
    const top = res.rewards.reduce<LevelReward | null>((a, r) => (r.big && (!a || ORDER.indexOf(tone(r)) > ORDER.indexOf(tone(a))) ? r : a), null);
    rewardBurst(btn, { rarity: top && tone(top) !== 'common' ? tone(top) : 'gold', count: 18 });
    if (bigIdx >= 0) sfx('xpPop');
    payTokens(btn, res.save.tokens - before, before);
    gainChips(res.rewards);
    window.setTimeout(() => { busy = false; afterClaim(); }, store.reduced ? 0 : 520);
  };

  const openChest = (level: number) => {
    sfx('tap'); buzz(8);
    const id = chestOf.get(level) ?? store.save.chests.find((c) => c.id.startsWith(`chest_level_${level}`))?.id;
    if (id) app.push('reveal', { chestId: id, from: 'home' });
    else app.push('victory', { chestOnly: true });
  };

  // ------------------------------------------------------------ top card
  const buildHero = (): HTMLElement => {
    const s = store.save;
    const st = levelStatus(s);
    const n = st.claimable.length;
    const est = st.maxed ? null : estimateMissionsToLevel(s);
    const missions = (m: number) => (m <= 1 ? 'about 1 mission' : `about ${m} missions`);
    const badge = levelBadge(st.level, { size: 104, cls: 'lv-hero-bd' });
    const xpLine = st.maxed ? h('span', { class: 'lvh-xp num' }, `${fmt(st.xp)} XP, max level`)
      : h('span', { class: 'lvh-xp num' }, h('b', null, fmt(st.xp - st.floor)), ` / ${fmt(st.next! - st.floor)} XP`);
    const bar = xpBar(st, { label: 'Level progress' });
    const lines: HTMLElement[] = [];
    if (est && st.nextReward) {
      lines.push(h('div', { class: 'lvh-next' }, carrotChip(st.nextReward, 28),
        h('span', { class: 'lvh-nt' }, h('b', null, `${fmt(st.xpToNext)} XP to Level ${st.level + 1}`), h('small', null, `${missions(est.toNext)} for ${rewardText(st.nextReward).title}`))));
    }
    if (est && st.nextBig && st.nextBig.level !== st.level + 1) {
      lines.push(h('div', { class: 'lvh-next big' }, carrotChip(st.nextBig, 28),
        h('span', { class: 'lvh-nt' }, h('b', null, `${rewardText(st.nextBig).title} at Level ${st.nextBig.level}`), h('small', null, `${fmt(st.xpToNextBig)} XP, ${missions(est.toNextBig)}`))));
    }
    const miles = st.maxed ? null : milestones(st.level);
    if (st.maxed) lines.push(h('div', { class: 'lvh-next' }, h('span', { class: 'lvh-nt' }, h('b', null, 'You reached the top'), h('small', null, 'Every Warden reward is yours to keep'))));
    let claimBtn: HTMLButtonElement | null = null;
    if (n) {
      claimBtn = button(`Claim all (${n})`, 'gold wide lv-claimall', () => claimAll(claimBtn!));
    }
    const chests = s.chests.length;
    const chestBtn = chests ? button(chests > 1 ? `Open chests (${chests})` : 'Open chest', 'plum wide lv-chestbtn', () => { sfx('tap'); buzz(8); app.push('victory', { chestOnly: true }); }) : null;
    const el2 = h('section', { class: `panel lv-hero${st.maxed ? ' maxed' : ''}`, style: bandStyle(st.level) },
      h('div', { class: 'lvh-top' }, badge,
        h('div', { class: 'lvh-id' }, h('small', null, `Level ${st.level}`), h('h2', { class: 'display' }, st.title), xpLine)),
      bar, ...lines, miles, claimBtn, chestBtn);
    return el2;
  };

  /**
   * Milestones ahead: the next rank title, Epic+ Chest, perk and frame, each with its level and how far it is. Tapping one
   * scrolls the track to it. Makes "what does levelling unlock" readable at a glance.
   */
  const milestones = (level: number): HTMLElement | null => {
    const KINDS: Array<{ kind: LevelReward['kind']; label: string }> = [
      { kind: 'title', label: 'Next rank' }, { kind: 'epicChest', label: 'Big chest' }, { kind: 'perk', label: 'Next perk' }, { kind: 'frame', label: 'Next frame' },
    ];
    const tiles: HTMLElement[] = [];
    for (const k of KINDS) {
      let at = 0;
      for (let l = level + 1; l <= LEVEL_MAX; l++) if (rewardForLevel(l)?.kind === k.kind) { at = l; break; }
      if (!at) continue;
      const r = rewardForLevel(at)!;
      const t = h('button', { class: `lvh-mile rar-${tone(r)}`, type: 'button', 'aria-label': `${k.label}: ${rewardText(r).title} at level ${at}, ${at - level} level${at - level === 1 ? '' : 's'} away` },
        h('span', { class: 'lvh-mile-ic' }, rewardIcon(r, 30)),
        h('span', { class: 'lvh-mile-t' }, h('small', null, k.label), h('b', null, rewardText(r).title), h('em', { class: 'num' }, `Lv ${at} · ${at - level} to go`)));
      t.addEventListener('click', () => { sfx('tap'); buzz(6); centerOn(rowOf(at), true, true); });
      tiles.push(t);
    }
    return tiles.length ? h('div', { class: 'lvh-miles' }, ...tiles) : null;
  };

  // ------------------------------------------------------------ how to earn XP
  let guideOpen = !store.save.flags.levelSeen; // the first visit shows how XP is earned; later visits keep it folded
  const buildGuide = (): HTMLElement => {
    const rows = xpGuide();
    const list = h('ul', { class: 'lvg-list', hidden: !guideOpen },
      ...rows.map((r) => h('li', { class: 'lvg-row' }, h('span', { class: 'lvg-l' }, h('b', null, r.label), h('small', null, r.text)), h('span', { class: 'lvg-a num' }, r.amount))));
    const head2 = h('button', { class: 'lvg-toggle', type: 'button', 'aria-expanded': String(guideOpen) },
      h('span', { class: 'lvg-t' }, h('b', { class: 'display' }, 'How to earn XP'), h('small', null, `${rows.length} ways, from missions to your daily visit`)),
      svg(ICONS.back, 'ico lvg-chev'));
    head2.classList.toggle('open', guideOpen);
    head2.addEventListener('click', () => {
      sfx('tap'); buzz(6);
      guideOpen = !guideOpen;
      list.hidden = !guideOpen;
      head2.setAttribute('aria-expanded', String(guideOpen));
      head2.classList.toggle('open', guideOpen);
    });
    return h('section', { class: 'panel lv-guide' }, head2, list);
  };

  // ------------------------------------------------------------ the track
  const bandBanner = (band: number, level: number): HTMLElement => {
    const lo = band * LEVEL_BAND_SIZE + 1, hi = Math.min(LEVEL_MAX, lo + LEVEL_BAND_SIZE - 1);
    const reached = levelStatus(store.save).level >= lo;
    return h('li', { class: `lv-band-row${reached ? '' : ' locked'}`, style: bandStyle(level) },
      h('span', { class: 'lvb-plate' }, h('small', null, `Levels ${lo} to ${hi}`), h('b', { class: 'display' }, `${bandName(level)} Warden`), reached ? null : lockIc()));
  };

  const rail = (upOn: boolean, dnOn: boolean) => h('span', { class: 'lv-rail', 'aria-hidden': 'true' }, h('i', { class: `up${upOn ? ' on' : ''}` }), h('i', { class: `dn${dnOn ? ' on' : ''}` }));

  const buildRow = (level: number): HTMLElement => {
    const s = store.save;
    const st = levelStatus(s);
    const r = rewardForLevel(level)!;
    const reached = level <= st.level;
    const claimed = reached && levelClaimed(s, level);
    const ready = reached && !claimed;
    const isNext = level === st.level + 1;
    const state = ready ? 'ready' : claimed ? 'done' : isNext ? 'next' : 'locked';
    const txt = rewardText(r);
    const rar = tone(r);
    const big = r.big && r.kind !== 'perk';
    const node = h('span', { class: 'lv-node' }, claimed ? svg(ICONS.check, 'ico lvn-ck') : h('b', { class: 'num' }, String(level)));
    const sub: string = ready ? `Level ${level} reached` : claimed ? `Level ${level}` : isNext ? `Level ${level}, ${fmt(st.xpToNext)} XP to go` : `Level ${level}, ${fmt(levelXpFloor(level))} XP in total`;
    const iconEl = h('span', { class: 'lv-ico' }, rewardIcon(r, big ? 56 : 40));
    const card = h('div', { class: 'lv-card' }, iconEl,
      h('span', { class: 'lv-txt2' }, h('b', null, txt.title), h('small', null, sub), r.kind === 'perk' ? h('small', { class: 'perk' }, txt.sub) : null,
        r.vault ? h('span', { class: 'lv-vault r-mythic' }, chestArt('vault', 18), h('b', null, '+ ', h('span', { class: 'lv-vault-long' }, 'Aurora '), 'Vault')) : null));
    if (ready) {
      const b = h('button', { class: 'lv-claim-btn', type: 'button', 'aria-label': `Claim level ${level}: ${txt.title}` }, 'Claim');
      b.addEventListener('click', () => claimOne(level, iconEl, row));
      card.append(b);
    } else if (claimed && (r.kind === 'chest' || r.kind === 'epicChest') && (chestOf.has(level) || s.chests.some((c) => c.id.startsWith(`chest_level_${level}`)))) {
      const b = h('button', { class: 'lv-claim-btn open', type: 'button', 'aria-label': `Open the level ${level} chest` }, 'Open');
      b.addEventListener('click', () => openChest(level));
      card.append(b);
    } else if (claimed && r.kind === 'frame' && r.id) {
      const on = profileFrame(s) === r.id;
      const b = h('button', { class: `lv-claim-btn equip${on ? ' on' : ''}`, type: 'button', 'aria-pressed': String(on), 'aria-label': on ? `${txt.title} is your profile frame` : `Use the ${txt.title}` }, on ? 'In use' : 'Use');
      b.addEventListener('click', () => { if (on) return; sfx('tap'); buzz(8); store.set(setProfileFrame(store.save, r.id!)); shownSave = store.save; renderAll(false); });
      card.append(b);
    } else if (claimed) card.append(h('span', { class: 'lv-state', 'aria-hidden': 'true' }, svg(ICONS.check, 'ico')));
    else card.append(h('span', { class: 'lv-state lock', 'aria-hidden': 'true' }, lockIc()));
    const row = h('li', { class: `lv-row s-${state} k-${r.kind}${big ? ' big' : ''} rar-${rar}`, 'data-level': String(level),
      'aria-label': `Level ${level}: ${txt.title}. ${ready ? 'Ready to claim' : claimed ? 'Claimed' : isNext ? 'Next level' : 'Locked'}` },
      rail(level <= st.level, level < st.level || level === st.level), node, card);
    if (big && state !== 'locked') row.classList.add('lit');
    return row;
  };

  const buildHere = (): HTMLElement => {
    const st = levelStatus(store.save);
    const label = st.maxed ? 'Max level' : `${fmt(st.xp - st.floor)} / ${fmt(st.next! - st.floor)} XP`;
    const li = h('li', { class: 'lv-here', 'aria-label': `You are level ${st.level}. ${label}` },
      h('span', { class: 'lv-rail', 'aria-hidden': 'true' }, h('i', { class: 'thru' }, h('b', { style: { transform: `scaleY(${st.maxed ? 1 : st.progress})` } }))),
      h('div', { class: 'lvh-card' }, levelBadge(st.level, { size: 40 }),
        h('span', { class: 'lvhc-txt' }, h('small', null, 'You are here'), h('b', { class: 'num' }, label)),
        h('span', { class: 'lvhc-bar' }, xpBar(st, { slim: true }))));
    return li;
  };

  const buildTrack = (): HTMLElement => {
    const st = levelStatus(store.save);
    const rows: HTMLElement[] = [];
    rows.push(bandBanner(0, 1));
    rows.push(h('li', { class: 'lv-row s-done start', 'aria-label': 'Level 1: where every Warden starts' }, rail(false, true),
      h('span', { class: 'lv-node' }, h('b', { class: 'num' }, '1')),
      h('div', { class: 'lv-card' }, h('span', { class: 'lv-txt2' }, h('b', null, 'The first step'), h('small', null, 'Every Warden starts at Level 1')))));
    for (let l = 2; l <= LEVEL_MAX; l++) {
      if ((l - 1) % LEVEL_BAND_SIZE === 0) rows.push(bandBanner(bandOf(l), l));
      rows.push(buildRow(l));
      if (l === st.level) rows.push(buildHere());
    }
    if (st.level === 1) rows.splice(2, 0, buildHere());
    if (st.maxed) rows.push(h('li', { class: 'lv-top-end' }, h('b', { class: 'display' }, 'Crown Warden'), h('small', null, 'The top of the path')));
    return h('ol', { class: 'lv-track' }, ...rows);
  };

  // ------------------------------------------------------------ jump chips
  const centerOn = (target: Element | null, smooth: boolean, flash = false) => {
    if (!target) return;
    const t = target as HTMLElement;
    // position inside the scroller's content (offsetTop is measured from the screen, which sits the header higher)
    const rel = (n: HTMLElement) => n.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
    let top = rel(t) + t.offsetHeight / 2 - scroller.clientHeight * 0.46;
    // A rank-band header right above the target must clear the sticky chips (critic A7): never scroll it under them.
    const chipsH = scroller.querySelector<HTMLElement>('.lv-chips')?.offsetHeight ?? 0;
    let band: HTMLElement | null = t.classList.contains('lv-band-row') ? t : null;
    for (let n = t.previousElementSibling as HTMLElement | null; n && !band; n = n.previousElementSibling as HTMLElement | null) if (n.classList.contains('lv-band-row')) band = n;
    // only when the band is near enough to share the screen with the target
    if (band && rel(t) - rel(band) < scroller.clientHeight * 0.5) top = Math.min(top, rel(band) - chipsH - 6);
    const reduced = store.reduced;
    scroller.scrollTo({ top: Math.max(0, top), behavior: smooth && !reduced ? 'smooth' : 'auto' });
    if (flash && !reduced) { t.classList.remove('flash'); void t.offsetWidth; t.classList.add('flash'); }
  };
  const track = () => scroller.querySelector<HTMLElement>('.lv-track');
  const rowOf = (level: number) => track()?.querySelector<HTMLElement>(`[data-level="${level}"]`) ?? null;
  const hereRow = () => track()?.querySelector<HTMLElement>('.lv-here') ?? null;
  const buildChips = (): HTMLElement => {
    const st = levelStatus(store.save);
    const now = h('button', { class: 'lv-chip', type: 'button' }, svg(ICONS.shield, 'ico'), h('span', null, 'Now'));
    now.addEventListener('click', () => { sfx('tap'); buzz(6); centerOn(hereRow(), true, true); });
    const big = st.nextBig ? h('button', { class: 'lv-chip big', type: 'button', 'aria-label': `Next big reward, level ${st.nextBig.level}` }, svg(ICONS.chest, 'ico'), h('span', null, 'Next big reward')) : null;
    big?.addEventListener('click', () => { sfx('tap'); buzz(6); centerOn(rowOf(st.nextBig!.level), true, true); });
    return h('div', { class: 'lv-chips' }, now, big);
  };

  // ------------------------------------------------------------ assemble
  const renderAll = (initial: boolean) => {
    const keep = scroller.scrollTop;
    renderHead();
    heroEl = buildHero();
    scroller.replaceChildren(heroEl, buildGuide(), buildChips(), buildTrack());
    if (initial) return;
    scroller.scrollTop = keep;
  };

  const placeOnOpen = () => {
    const focus = Number(params?.focus);
    const target = focus >= 1 ? rowOf(focus) : hereRow();
    if (!target) return;
    // The top card stays visible while the current marker is already on the first screenful.
    const inFirst = target.offsetTop + target.offsetHeight < scroller.clientHeight * 0.96;
    if (inFirst && !(focus >= 1)) { scroller.scrollTop = 0; return; }
    centerOn(target, false);
  };

  return {
    el,
    onShow: () => {
      playMusic('home');
      if (!store.save.flags.levelSeen) store.setFlag('levelSeen');
      const fresh = shownSave !== store.save || !scroller.firstChild;
      if (fresh) {
        const first = !scroller.firstChild;
        shownSave = store.save;
        renderAll(first);
        if (first) requestAnimationFrame(placeOnOpen);
      }
    },
  };
});
