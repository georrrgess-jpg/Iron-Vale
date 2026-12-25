/**
 * Campaign: the journey map. One chapter's painted land with eight stops on its road: fallen foes stand as trophies with
 * their stars, the next foe waits in full colour with the hero token at its side, the ones after it are silhouettes under
 * fog, and the boss looms over its lair at the end. After a win the token walks the road, the camera follows and the fog lifts.
 *
 * The dock shows one mission (foe, weakness, Power against what is asked, stars, reward, Start); tapping the title opens
 * the gallery of the eleven lands. Looks: css/journey.css; region particles: css/map.css.
 */
import { h, svg } from '../dom';
import { register, app, openModal, closeModal } from '../../app/app';
import { store } from '../../app/store';
import { img } from '../../game/assets';
import { sfx, buzz, playMusic } from '../../game/audio';
import { ICONS } from '../icons';
import { button, iconBtn, itemArt, enemyArtKey, starRow } from '../components';
import { mapKey } from './home';
import {
  CHAPTERS, chapterMissions, getMission, isMissionCleared, isMissionUnlocked, highestUnlockedChapter, frontierMission, prevMission, chapterArt, recommendedPower,
} from '../../core/content/campaign';
import { chapterStars, selectMission, missionRewardPreview, chapterBrief, type BriefReward } from '../../core/progression';
import { loadoutPower, missionPaysRune, POWER_SCALE } from '../../core/runes';
import { enemyTint } from '../../core/content/enemies';
import { missionHook } from '../goals';
import type { EnemyDef, MissionDef } from '../../core/types';
import { CHALLENGE_LIST, challengeUnlocked, challengeLockText, challengeRecord, challengePanelOpen, type ChallengeDef, type Reward } from '../core_adapters';
import { getHero, getSkin, getWeapon, itemKind, itemName } from '../../core/content/items';
import { turnsText } from '../../core/challenges';
import { crestArt, crestName } from './journal';
import { bodyThumb } from './preview';
import { climbChip } from './climb';
import { legPath, REGION_FX, type Pt } from './map_art';
import { motion } from '../motion';
import { rewardIcon as kitIcon } from '../itemkit';
import { chestEl } from '../chest_art';
import { elementIcon, ELEMENT_NAME } from '../element_icons';
import { foePortrait, heroPortrait } from '../portraits';
import { runeSocketArt } from '../rune_art';

/** Node positions along the painted path, in painting fractions (shared map composition). */
export const NODE_POS: Array<[number, number]> = [
  [0.44, 0.895], [0.22, 0.715], [0.40, 0.605], [0.74, 0.525], [0.50, 0.455], [0.29, 0.395], [0.60, 0.305], [0.80, 0.232],
];
const MAP_ASPECT = 1080 / 1910;
/** The painting is drawn a little taller than its own shape, so the stops have air between them and the camera has a road to travel. */
const STRETCH = 1.12;

/** Map painting of a chapter (chapters without their own borrow one, see campaign.ts `art`) and its colour grade. */
function chapterMap(c: number): { key: string; filter: string } {
  const a = chapterArt(c);
  return { key: mapKey(a.chapter), filter: a.filter };
}
function paintMap(bg: HTMLImageElement, c: number): void {
  const m = chapterMap(c);
  bg.src = img(m.key);
  bg.style.filter = m.filter;
}
const fmt = (n: number) => n.toLocaleString('en-US');
/** Power against what a mission asks: ready, a little under, or well under. */
export function powerCheck(m: MissionDef): { have: number; need: number; tone: 'ok' | 'near' | 'low' } {
  const have = loadoutPower(store.save).total, need = recommendedPower(m) * POWER_SCALE;
  return { have, need, tone: have >= need ? 'ok' : have >= need * 0.9 ? 'near' : 'low' };
}
/** "Power 1,240 / 1,100" with its tone; shared by the dock and the briefing. */
export function powerPill(m: MissionDef): HTMLElement {
  const p = powerCheck(m);
  return h('span', { class: `jd-power t-${p.tone}`, 'aria-label': `Your Power ${p.have}, recommended ${p.need}` },
    h('small', null, 'Your Power'), h('span', null, h('b', { class: 'num' }, fmt(p.have)), h('em', { class: 'num' }, ` / ${fmt(p.need)}`)));
}
/** The foe a mission is about: its last fight. */
export const leadFoe = (m: MissionDef): EnemyDef => m.encounters[m.encounters.length - 1].enemy;

const KIND_LABEL: Record<MissionDef['kind'], string> = { standard: 'Mission', challenge: 'Elite', boss: 'Boss' };

/** What a stop still pays, as one small picture. */
function rewardHint(m: MissionDef, size: number): HTMLElement {
  const item = m.tutorialChest ?? m.firstClearReward?.find((r) => r.kind !== 'hero')?.id;
  if (m.kind === 'boss') return chestEl('vault', size + 8);
  if (item) return kitIcon({ kind: 'item', id: item }, size);
  if (missionPaysRune(m.id)) return runeSocketArt(size);
  return chestEl('victory', size);
}

// ---------------------------------------------------------------- the walk after a win
/** The walk about to play or playing: the results flow asks to open the next briefing while it runs, so that waits for the end. */
let walk: { id: string; after: (() => void) | null } | null = null;
/** True when the token is walking to `missionId`: the briefing opens by itself when it arrives (ui/story_flow.ts). */
export function walkClaims(missionId: string): boolean {
  if (!walk || walk.id !== missionId) return false;
  walk.after = () => { if (app.topName === 'campaign' && !app.modalLayer) app.push('preview', { missionId }); };
  return true;
}

register('campaign', () => {
  const el = h('div', { class: 'campaign-screen jm' });
  let chapter = getMission(store.save.selectedMission)?.chapter ?? 1;
  let selected = store.save.selectedMission || frontierMission(store.save);

  const header = h('div', { class: 'jm-head' });
  const scroller = h('div', { class: 'jm-scroll scroll-y' });
  const canvas = h('div', { class: 'jm-canvas' });
  const bg = h('img', { class: 'map-bg', alt: '' }) as HTMLImageElement;
  const fog = h('div', { class: 'jm-fog', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), h('i'), h('i'));
  const fx = h('div', { class: 'cmp-fx', 'aria-hidden': 'true' });
  const trailSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  trailSvg.setAttribute('class', 'jm-trail'); trailSvg.setAttribute('aria-hidden', 'true');
  const nodes = h('div', { class: 'jm-nodes' });
  const token = h('div', { class: 'jm-token', 'aria-hidden': 'true' });
  const climbBtn = climbChip() as HTMLButtonElement & { paint?: () => void };
  const chalBtn = h('button', { class: 'bc-chip', type: 'button' });
  const jump = h('button', { class: 'jm-jump', type: 'button' });
  const modes = h('div', { class: 'jm-modes' }, climbBtn, jump, chalBtn);
  const dock = h('div', { class: 'jm-dock' });
  canvas.append(bg, h('div', { class: 'jm-fade' }), fog, fx, trailSvg, nodes, token);
  scroller.append(canvas);
  el.append(scroller, header, h('div', { class: 'jm-foot' }, modes, dock));

  // ---------------------------------------------------------------- layout and camera
  let W = 0, H = 0, marginTop = 0, winTop = 0, winBot = 0, maxScroll = 0;
  const at = (i: number): Pt => [NODE_POS[i][0] * W, NODE_POS[i][1] * H];
  const layout = () => {
    const w = el.clientWidth, hs = el.clientHeight;
    if (!w || !hs) return;
    W = w; H = Math.round((W / MAP_ASPECT) * STRETCH);
    const foot = dock.parentElement!;
    winTop = header.offsetHeight;
    winBot = Math.round(foot.getBoundingClientRect().top - el.getBoundingClientRect().top);
    const bossTop = NODE_POS[7][1] * H - (W < 350 ? 104 : 124);
    marginTop = Math.max(0, Math.round(winTop + 6 - bossTop));
    const pad = Math.max(0, Math.round(hs - winBot + 58 - (1 - NODE_POS[0][1]) * H));
    canvas.style.setProperty('--map-h', `${H}px`);
    canvas.style.marginTop = `${marginTop}px`;
    canvas.style.height = `${H + pad}px`;
    maxScroll = Math.max(0, marginTop + H + pad - hs);
    drawTrail();
    if (!walking) { placeToken(); placeFog(); }
  };
  /** The camera looks up the road: the stop it follows sits low in the free window, what lies ahead fills the rest. */
  const camFor = (y: number) => Math.max(0, Math.min(maxScroll, marginTop + y - Math.max((winTop + winBot) / 2, winBot - 92)));
  let glideRaf = 0;
  const stopGlide = () => { cancelAnimationFrame(glideRaf); glideRaf = 0; };
  /** Move the camera to the stop at map height `y`. */
  const glide = (y: number, ms: number) => {
    stopGlide();
    const from = scroller.scrollTop, to = camFor(y);
    if (store.reduced || ms <= 0 || Math.abs(to - from) < 3) { scroller.scrollTop = to; return; }
    const t0 = performance.now();
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / ms), e = k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2;
      scroller.scrollTop = from + (to - from) * e;
      glideRaf = k < 1 ? requestAnimationFrame(step) : 0;
    };
    glideRaf = requestAnimationFrame(step);
  };
  scroller.addEventListener('pointerdown', () => { stopGlide(); if (walking) finishWalk(); }, { passive: true });
  scroller.addEventListener('wheel', stopGlide, { passive: true });
  /** Bring a stop into the free window; leaves the camera alone when it is already comfortably in view. */
  const focus = (id: string, ms: number, force = false) => {
    const m = getMission(id);
    if (!m || !H) return;
    const y = NODE_POS[m.index - 1][1] * H - (m.kind === 'boss' ? 46 : 0);
    const on = marginTop + y - scroller.scrollTop;
    if (!force && on > winTop + 74 && on < winBot - 66) return;
    glide(y, ms);
  };
  if ('ResizeObserver' in window) {
    const ro = new ResizeObserver(() => requestAnimationFrame(layout));
    ro.observe(el); ro.observe(dock); ro.observe(header);
  }

  // ---------------------------------------------------------------- trail, token, fog
  /** Index (0..7) of the stop the hero stands at in this chapter, or -1 when the road goes on elsewhere. */
  const heroAt = (): number => {
    const f = getMission(frontierMission(store.save))!;
    return f.chapter === chapter ? f.index - 1 : -1;
  };
  /** How far down the road from a stop's centre the token stands. */
  const standOff = (i: number) => (i === 7 ? 36 : radius(i) + 24);
  const radius = (i: number) => (i === 7 ? 44 : 30) * (W < 350 ? 0.86 : 1);
  const leg = (i: number): string => legPath(at(Math.max(0, i - 1)), at(i), at(i + 1), at(Math.min(7, i + 2)));
  const mkPath = (d: string, cls: string) => { const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', d); p.setAttribute('class', cls); p.setAttribute('pathLength', '100'); return p; };
  /** Travelled legs glow; the leg into the next foe is lit and flowing; the rest is a faint row of stones. */
  const drawTrail = () => {
    if (!W) return;
    trailSvg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    const ms = chapterMissions(chapter), out: SVGElement[] = [], here = heroAt();
    for (let i = 0; i < 7; i++) {
      const d = leg(i), open = isMissionCleared(store.save, ms[i].id);
      if (!open) { out.push(mkPath(d, 'jt-ahead')); continue; }
      const fresh = i + 1 === here ? ' to' : '';
      out.push(mkPath(d, 'jt-bed' + fresh), mkPath(d, 'jt-glow' + fresh), mkPath(d, 'jt-line' + fresh));
      if (fresh) out.push(mkPath(d, 'jt-flow'));
    }
    trailSvg.replaceChildren(...out);
  };
  /** Where the token rests for a stop: on the road just before it. */
  const restAt = (i: number): Pt => {
    const [x, y] = at(i);
    if (i === 0) return [x - radius(0) - 26, y + 14];
    const p = mkPath(leg(i - 1), ''), len = p.getTotalLength(), q = p.getPointAtLength(Math.max(0, len - standOff(i)));
    return [q.x, q.y];
  };
  const placeToken = () => {
    const i = heroAt();
    token.hidden = i < 0 || !W;
    if (token.hidden) return;
    const [x, y] = restAt(i);
    token.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
  };
  /** The fog bank covers the road beyond the next stop; its lower edge follows the frontier. */
  const fogY = (i: number): number => (i < 0 ? (isMissionCleared(store.save, `c${chapter}m8`) ? 0 : H * 0.8) : i >= 7 ? 0 : Math.max(0, at(i)[1] - (W < 350 ? 62 : 74)));
  const placeFog = () => { const y = fogY(heroAt()); fog.style.transform = `translateY(${Math.round(y - H)}px)`; fog.classList.toggle('gone', y <= 0); };

  const paintToken = () => {
    const lo = store.save.loadout;
    token.replaceChildren(h('span', { class: 'jm-pin' }, heroPortrait(lo.hero, lo.skin, 40)));
  };

  // ---------------------------------------------------------------- stops
  const shownStars = new Map<string, number>();
  const renderNodes = (enter: boolean) => {
    const here = heroAt(), out: HTMLElement[] = [];
    for (const m of chapterMissions(chapter)) {
      const i = m.index - 1, [x, y] = NODE_POS[i];
      const cleared = isMissionCleared(store.save, m.id), unlocked = isMissionUnlocked(store.save, m.id);
      const stars = store.save.progress[m.id]?.stars ?? 0;
      const foe = leadFoe(m), boss = m.kind === 'boss';
      const state = cleared ? 'cleared' : unlocked ? 'cur' : 'locked';
      const n = h('button', {
        class: `jn k-${m.kind} ${state}${m.id === selected ? ' sel' : ''}`, type: 'button', 'data-id': m.id, style: `left:${x * 100}%;top:${y * 100}%;--i:${m.index}`,
        'aria-label': `${m.chapter}-${m.index} ${m.name}, ${KIND_LABEL[m.kind]}: ${foe.name}${cleared ? `, cleared, ${stars} stars` : unlocked ? ', next' : ', locked'}`,
      });
      if (boss) {
        const im = h('img', { class: 'jb-foe', src: img(enemyArtKey(foe.id)), alt: '', draggable: 'false' });
        if (unlocked) im.style.filter = enemyTint(foe.id);
        n.append(h('i', { class: 'jb-gate' }), h('i', { class: 'jb-ground' }), h('span', { class: 'jb-body' }, im));
        if (cleared) n.append(h('i', { class: 'jb-flag' }));
      } else {
        n.append(h('i', { class: 'jn-shadow' }), ...(state === 'cur' ? [h('i', { class: 'jn-ping' })] : []),
          h('span', { class: 'jn-body' }, h('i', { class: 'jn-rim' }), h('span', { class: 'jn-pic' }, foePortrait(foe.id, 56, cleared ? { cls: 'fallen' } : unlocked ? {} : { cls: 'sil', zoom: 0.6 }))));
      }
      n.append(h('b', { class: 'jn-no num', 'aria-hidden': 'true' }, String(m.index)));
      if (cleared) {
        const row = starRow(stars, 13), was = shownStars.get(m.id);
        row.querySelectorAll('.star.on').forEach((s, k) => { if (was !== undefined && k >= was) s.classList.add('pop'); });
        shownStars.set(m.id, stars);
        n.append(row);
      } else n.append(h('span', { class: 'jn-pay', 'aria-hidden': 'true' }, rewardHint(m, 22)));
      n.addEventListener('click', () => {
        if (walking) return;
        if (m.id === selected && unlocked) { sfx('tap'); buzz(10); openBrief(m.id); return; }
        sfx('tick'); buzz(6); select(m.id);
      });
      out.push(n);
      // Stops arrive along the road, nearest the hero first.
      if (enter) motion(n, [{ opacity: 0, scale: '.7' }, { opacity: 1, scale: '1' }], { duration: 300, delay: 40 + Math.abs(i - Math.max(0, here)) * 45, easing: 'cubic-bezier(.34,1.56,.64,1)', fill: 'backwards', skipReduced: true });
    }
    nodes.replaceChildren(...out);
  };
  const markSelected = () => nodes.querySelectorAll<HTMLElement>('.jn').forEach((n) => n.classList.toggle('sel', n.dataset.id === selected));

  const select = (id: string) => {
    selected = id;
    if (isMissionUnlocked(store.save, id)) store.set(selectMission(store.save, id));
    markSelected();
    renderDock(true);
    requestAnimationFrame(() => { layout(); focus(id, 420); });
  };

  // ---------------------------------------------------------------- the walk
  let walking = false;
  const walkTimers: number[] = [];
  const later = (ms: number, f: () => void) => { walkTimers.push(window.setTimeout(f, ms)); };
  let endWalk: (() => void) | null = null;
  const finishWalk = () => { endWalk?.(); };
  /** The player's own tap opens the briefing at once: a walk still on its way ends here instead of swallowing the tap. */
  const openBrief = (id: string) => { if (walk) walk.after = null; finishWalk(); walk = null; app.push('preview', { missionId: id }); };
  /** A stop just opened: the fallen foe takes its stars, the token walks on, the camera follows, the fog lifts, the next foe steps out of the dark. */
  const playWalk = (to: number) => {
    walking = true;
    const node = nodes.children[to] as HTMLElement | undefined;
    const from = to - 1, a = restAt(from);
    const p = mkPath(leg(from), ''), len = p.getTotalLength(), stop = Math.max(1, len - standOff(to));
    const pts: Pt[] = [a]; for (let k = 0; k <= 12; k++) { const q = p.getPointAtLength((stop * k) / 12); pts.push([q.x, q.y]); }
    token.hidden = false;
    token.style.transform = `translate(${a[0].toFixed(1)}px, ${a[1].toFixed(1)}px)`;
    fog.classList.remove('gone');
    fog.style.transform = `translateY(${Math.round(fogY(from) - H)}px)`;
    node?.classList.add('hush');
    el.classList.add('walking');
    glide(at(from)[1], 0);
    let done = false;
    const end = () => {
      if (done) return;
      done = true; walking = false; endWalk = null;
      walkTimers.forEach(clearTimeout); walkTimers.length = 0;
      token.getAnimations().forEach((x) => x.cancel()); fog.getAnimations().forEach((x) => x.cancel());
      el.classList.remove('walking'); node?.classList.remove('hush');
      placeToken(); placeFog(); focus(`c${chapter}m${to + 1}`, 0, true);
      const after = walk?.after; walk = null;
      if (after) window.setTimeout(after, 260);
    };
    endWalk = end;
    later(420, () => {
      const steps = 1150;
      token.animate(pts.map(([x, y]) => ({ transform: `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)` })), { duration: steps, easing: 'cubic-bezier(.45,.05,.4,1)', fill: 'forwards' });
      fog.animate([{ transform: `translateY(${Math.round(fogY(from) - H)}px)` }, { transform: `translateY(${Math.round(fogY(to) - H)}px)` }], { duration: steps + 300, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'forwards' });
      glide(at(to)[1] - (to === 7 ? 46 : 0), steps + 100);
      sfx('whoosh');
      for (let k = 0; k < 4; k++) later(120 + k * 250, () => buzz(5));
    });
    later(1560, () => {
      node?.classList.remove('hush'); node?.classList.add('wake');
      sfx(to === 7 ? 'phase' : 'latch'); buzz(to === 7 ? 40 : 18);
      window.setTimeout(() => node?.classList.remove('wake'), 900);
    });
    later(to === 7 ? 2500 : 2150, end);
  };
  /** Newly opened stops are recorded once (`seenUnlock:<id>`); returns the stop index to walk to, or -1. */
  const freshStop = (): number => {
    const flags = store.save.flags, key = (id: string) => `seenUnlock:${id}`;
    const ids = chapterMissions(chapter).filter((m) => isMissionUnlocked(store.save, m.id)).map((m) => m.id);
    const fresh = ids.filter((id) => !flags[key(id)]);
    if (!fresh.length) return -1;
    const patch: Record<string, boolean> = { 'seenUnlock:init': true };
    for (const id of ids) patch[key(id)] = true;
    store.set({ ...store.save, flags: { ...flags, ...patch } });
    // An older save (no marker yet) only records what is already open; a new land starts at its first stop, there is no road to walk.
    if (!flags['seenUnlock:init'] || store.reduced) return -1;
    const i = getMission(fresh[fresh.length - 1])!.index - 1;
    return i > 0 && i === heroAt() ? i : -1;
  };

  // ---------------------------------------------------------------- header
  const renderHeader = () => {
    const meta = CHAPTERS[chapter - 1], maxCh = highestUnlockedChapter(store.save), stars = chapterStars(store.save, chapter);
    const prev = iconBtn('back', 'Previous chapter', () => { if (chapter > 1) setChapter(chapter - 1); }, 'sm' + (chapter <= 1 ? ' off' : ''));
    const next = iconBtn('back', 'Next chapter', () => { if (chapter < maxCh) setChapter(chapter + 1); }, 'sm flip' + (chapter >= maxCh ? ' off' : ''));
    const title = h('button', { class: 'jm-title', type: 'button', 'aria-label': `${meta.region}, chapter ${chapter} of ${CHAPTERS.length}, ${stars} of 24 stars. Open the lands` },
      h('h1', { class: 'display' + (meta.region.length > 15 ? ' xlong' : meta.region.length > 10 ? ' long' : '') }, meta.region),
      h('span', null, `Chapter ${chapter}`, h('i', { class: 'jm-dot' }), svg(ICONS.star, 'ico'), h('b', { class: 'num' }, `${stars}/24`), h('i', { class: 'jm-caret' })));
    title.addEventListener('click', openLands);
    header.replaceChildren(prev, title, next);
  };
  const renderJump = () => {
    const f = getMission(frontierMission(store.save))!;
    jump.hidden = f.chapter === chapter || isMissionCleared(store.save, f.id);
    modes.classList.toggle('tight', !jump.hidden);
    if (jump.hidden) return;
    jump.replaceChildren(h('small', null, 'Next'), h('b', { class: 'num' }, `${f.chapter}-${f.index}`));
    jump.setAttribute('aria-label', `Go to the next mission, ${f.chapter}-${f.index} ${f.name}`);
    jump.onclick = () => { sfx('tap'); selected = f.id; store.set(selectMission(store.save, f.id)); setChapter(f.chapter); };
  };

  // ---------------------------------------------------------------- the gallery of the lands
  const openLands = () => {
    sfx('tap'); buzz(6);
    const save = store.save, maxCh = highestUnlockedChapter(save);
    const freed = CHAPTERS.filter((c) => isMissionCleared(save, `c${c.id}m8`)).length;
    const arts: HTMLElement[] = [];
    const give = (r: BriefReward): HTMLElement => {
      const ico = r.kind === 'vault' ? chestEl('vault', 38)
        : kitIcon(r.kind === 'tokens' ? { kind: 'tokens', amount: r.amount } : r.kind === 'hero' ? { kind: 'hero', id: r.id } : { kind: 'item', id: r.id }, 38);
      return h('span', { class: 'lnd-give' + (r.got ? ' got' : '') }, h('i', null, ico), h('small', null, r.kind === 'vault' ? 'Vault' : r.label.replace(/ joins$/, '')));
    };
    const cards = CHAPTERS.map((c) => {
      const b = chapterBrief(save, c.id), open = c.id <= maxCh, done = b.state === 'cleared';
      const art = h('span', { class: 'lnd-art', 'data-src': img(chapterMap(c.id).key), style: { filter: open ? chapterMap(c.id).filter : '' } });
      arts.push(art);
      const boss = h('img', { class: 'lnd-boss', src: img(enemyArtKey(c.bossEnemyId)), alt: '', loading: 'lazy', draggable: 'false', style: open ? { filter: enemyTint(c.bossEnemyId) } : {} });
      const pct = Math.min(100, (b.stars / 24) * 100);
      const mode = b.bossRewards.find((r) => r.kind === 'mode');
      const go = open
        ? button(c.id === chapter ? 'Stay here' : 'Travel', 'wide' + (c.id === chapter ? ' plum' : ' glow'), () => { closeModal(); if (c.id !== chapter) setChapter(c.id); })
        : h('div', { class: 'lnd-lock' }, `Defeat ${CHAPTERS[c.id - 2].boss} first`);
      return h('article', { class: `lnd-card ${open ? (done ? 'done' : 'open') : 'locked'}`, 'data-ch': c.id, style: `--p:${c.theme.primary};--a:${c.theme.accent}`, 'aria-label': `Chapter ${c.id} ${c.region}, ${done ? 'freed' : open ? 'open' : 'locked'}, ${b.stars} of 24 stars` },
        h('div', { class: 'lnd-scene' }, art, h('i', { class: 'lnd-shade' }), boss,
          h('span', { class: 'lnd-state' }, done ? 'Freed' : open ? 'Open road' : 'Under fog'),
          h('div', { class: 'lnd-name' }, h('small', null, `Chapter ${c.id}`), h('b', { class: 'display' }, c.region), h('em', null, c.boss))),
        h('div', { class: 'lnd-prog' }, h('span', { class: 'lnd-bar' }, h('i', { style: `transform:scaleX(${pct / 100})` })), svg(ICONS.star, 'ico'), h('b', { class: 'num' }, `${b.stars}/24`)),
        h('div', { class: 'lnd-gives' }, ...b.bossRewards.filter((r) => r.kind !== 'mode').map(give)),
        h('p', { class: 'lnd-note' }, mode ? h('b', null, `Opens ${mode.label}. `) : null, b.goal),
        go);
    });
    const row = h('div', { class: 'lnd-row' }, ...cards);
    const dots = h('div', { class: 'lnd-dots', 'aria-hidden': 'true' }, ...CHAPTERS.map((c) => h('i', { class: c.id <= freed ? 'done' : '' })));
    const panel = h('div', { class: 'lnd', role: 'dialog', 'aria-label': 'The eleven lands' },
      h('div', { class: 'lnd-top' }, h('span', null, h('h2', { class: 'display' }, 'The lands'), h('small', null, `${freed} of ${CHAPTERS.length} freed`)), iconBtn('close', 'Close', () => closeModal(), 'sm')),
      row, dots);
    let cur = -1;
    const paint = () => {
      const step = cards.length > 1 ? cards[1].offsetLeft - cards[0].offsetLeft : 1;
      const i = Math.max(0, Math.min(cards.length - 1, Math.round(row.scrollLeft / Math.max(1, step))));
      if (i === cur) return;
      if (cur >= 0) sfx('tick');
      cur = i;
      cards.forEach((c, k) => c.classList.toggle('on', k === i));
      [...dots.children].forEach((d, k) => d.classList.toggle('on', k === i));
      // paintings are large: only the neighbours are decoded
      arts.forEach((a, k) => { a.style.backgroundImage = Math.abs(k - i) <= 1 ? `url("${a.dataset.src}")` : ''; });
    };
    row.addEventListener('scroll', () => requestAnimationFrame(paint), { passive: true });
    openModal(panel);
    requestAnimationFrame(() => { row.scrollLeft = cards[chapter - 1].offsetLeft - cards[0].offsetLeft; paint(); });
  };

  // ---------------------------------------------------------------- region particles
  /** Ambient particles for the region (CSS transform/opacity only; paused off-screen and with reduced motion). */
  const renderFx = () => {
    const f = REGION_FX[chapter - 1];
    fx.className = `cmp-fx fx-${f.kind}`;
    fx.style.setProperty('--fx', f.color);
    const bits: HTMLElement[] = [];
    const n = f.kind === 'fog' ? 3 : f.kind === 'rime' ? 16 : 11;
    for (let i = 0; i < n; i++) {
      const r = (k: number) => { const v = Math.sin((i + 1) * 12.9898 + chapter * 78.233 + k * 37.719) * 43758.5453; return v - Math.floor(v); };
      bits.push(h('i', { class: f.kind === 'rime' && i % 3 === 2 ? 'e' : undefined, style: { left: `${Math.round(r(1) * 96)}%`, top: `${Math.round(r(4) * 80)}%`, animationDuration: `${(f.kind === 'fog' ? 26 : 7 + r(2) * 8).toFixed(1)}s`,
        animationDelay: `${(-r(3) * 14).toFixed(1)}s`, scale: String(0.6 + r(5) * 0.9) } }));
    }
    if (f.birds) for (let i = 0; i < 2; i++) bits.push(h('b', { style: { top: `${14 + i * 17}%`, animationDelay: `${-i * 9}s`, animationDuration: `${24 + i * 8}s` } }));
    fx.replaceChildren(...bits);
  };

  // ---------------------------------------------------------------- the dock: one mission, one button
  const renderDock = (swap = false) => {
    const m = getMission(selected);
    if (!m) return;
    const unlocked = isMissionUnlocked(store.save, m.id), cleared = isMissionCleared(store.save, m.id);
    const foe = leadFoe(m), fights = m.encounters.length, hook = missionHook(m.id), rp = missionRewardPreview(store.save, m.id);
    const weak = [...new Set(m.encounters.map((e) => e.enemy.weak).filter((w): w is NonNullable<EnemyDef['weak']> => !!w))];
    const prev = prevMission(m.id), pm = prev ? getMission(prev)! : null;
    const resuming = store.save.activeEncounter?.missionId === m.id && !store.save.activeEncounter.practice;
    const pay = rp.kind === 'chest' ? chestEl('victory', 38) : kitIcon({ kind: 'item', id: rp.itemId }, 38);
    dock.classList.toggle('boss', m.kind === 'boss');
    dock.replaceChildren(
      h('div', { class: 'jd-main' },
        h('span', { class: `jd-foe k-${m.kind}` }, foePortrait(foe.id, 68, { cls: unlocked ? '' : 'sil' })),
        h('span', { class: 'jd-txt' },
          h('small', { class: 'jd-kind' }, h('b', { class: 'num' }, `${m.chapter}-${m.index}`), ` ${KIND_LABEL[m.kind]}`, fights > 1 ? `, ${fights} fights` : ''),
          h('b', { class: 'display jd-name' }, m.name),
          h('span', { class: 'jd-weak' }, foe.name === m.name ? null : h('span', null, foe.name), ...(weak.length ? [h('em', { 'aria-label': `Weak to ${weak.map((w) => ELEMENT_NAME[w]).join(' and ')}` }, foe.name === m.name ? 'Weak to' : 'weak to', ...weak.map((w) => elementIcon(w, 18)))] : []))),
        starRow(store.save.progress[m.id]?.stars ?? 0, 19)),
      h('div', { class: 'jd-row' }, powerPill(m),
        h('span', { class: 'jd-pay' }, h('i', null, pay), h('span', null, h('small', null, m.kind === 'boss' && !cleared ? 'Boss first clear' : hook.lead), h('b', null, m.kind === 'boss' && !cleared ? `${hook.strong} + Vault` : hook.strong)))),
      unlocked
        ? button(resuming ? 'Resume' : cleared ? 'Replay' : 'Start', 'wide big' + (cleared ? ' plum' : ' glow'), () => openBrief(m.id))
        : h('div', { class: 'jd-lock' }, pm ? `Clear ${pm.chapter}-${pm.index} ${pm.name} first` : 'Locked'));
    if (swap) motion(dock.querySelector('.jd-main'), [{ opacity: 0.2, transform: 'translateX(10px)' }, { opacity: 1, transform: 'none' }], { duration: 200 });
  };

  const setChapter = (c: number) => {
    const dir = c > chapter ? 1 : -1;
    finishWalk();
    chapter = c;
    sfx('whoosh');
    motion(canvas, [{ opacity: 0.1, transform: `translateX(${dir * 60}px)` }, { opacity: 1, transform: 'none' }], { duration: 340 });
    paintMap(bg, c);
    const inCh = chapterMissions(c), want = store.save.selectedMission;
    selected = getMission(want)?.chapter === c ? want : (inCh.find((m) => isMissionUnlocked(store.save, m.id) && !isMissionCleared(store.save, m.id)) ?? inCh[0]).id;
    if (isMissionUnlocked(store.save, selected)) store.set(selectMission(store.save, selected));
    renderHeader(); renderJump(); renderFx(); renderNodes(true); renderDock();
    freshStop();
    requestAnimationFrame(() => { layout(); focus(selected, 0, true); });
  };

  // ---------------------------------------------------------------- boss challenges
  /** Which challenge card is expanded in the panel (kept while the screen lives). */
  let chalOpen: string | null = null;
  const renderChalBtn = () => {
    const s = store.save;
    const open = challengePanelOpen(s);
    chalBtn.hidden = !open;
    if (!open) return;
    const ready = CHALLENGE_LIST.filter((c) => challengeUnlocked(s, c.id)).length;
    const cleared = CHALLENGE_LIST.filter((c) => challengeRecord(s, c.id).cleared).length;
    const ico = svg(ICONS.skull, 'ico');
    chalBtn.replaceChildren(ico, h('b', null, 'Challenges'), h('small', { class: 'num' }, `${cleared}/${CHALLENGE_LIST.length}`));
    chalBtn.setAttribute('aria-label', `Boss challenges: ${cleared} of ${CHALLENGE_LIST.length} cleared, ${ready} unlocked`);
    chalBtn.onclick = () => { sfx('tap'); buzz(8); openChallenges(); };
  };

  const openChallenges = () => {
    const s = store.save;
    if (chalOpen === null) chalOpen = (CHALLENGE_LIST.find((c) => challengeUnlocked(s, c.id) && !challengeRecord(s, c.id).cleared) ?? CHALLENGE_LIST.find((c) => challengeUnlocked(s, c.id)))?.id ?? null;
    const list = h('div', { class: 'bc-list' });
    const draw = () => list.replaceChildren(...CHALLENGE_LIST.map((c) => challengeCard(c, chalOpen === c.id, () => { chalOpen = chalOpen === c.id ? '' : c.id; sfx('tick'); draw(); })));
    draw();
    const panel = h('div', { class: 'panel bc-panel' },
      h('div', { class: 'bc-top' }, h('div', { class: 'ribbon-wrap' }, h('h2', { class: 'ribbon small' }, 'Boss challenges')), iconBtn('close', 'Close', () => closeModal(), 'sm')),
      h('p', { class: 'bc-intro' }, 'Optional rematches with set rules and a fixed loadout. HP is full on entry and nothing is spent.'),
      list);
    openModal(panel);
  };

  let firstShow = true;
  return {
    el,
    tab: 'campaign',
    onShow: () => {
      playMusic('home');
      // Another screen may have changed the selected mission (a win moved the frontier on).
      const want = store.save.selectedMission;
      if (want && want !== selected && getMission(want)) {
        selected = want;
        const c = getMission(want)!.chapter;
        if (c !== chapter) { chapter = c; paintMap(bg, c); firstShow = true; }
      }
      if (firstShow) paintMap(bg, chapter);
      renderHeader(); renderJump(); renderChalBtn();
      climbBtn.paint?.();
      paintToken(); renderFx(); renderNodes(firstShow); renderDock();
      const to = freshStop();
      const enter = firstShow; firstShow = false;
      if (to > 0) walk = { id: `c${chapter}m${to + 1}`, after: null };
      // Layout reads wait for the frame (before paint), so a switch does not force an early synchronous layout.
      requestAnimationFrame(() => {
        layout();
        if (to > 0) playWalk(to); else focus(selected, enter ? 0 : 320, enter);
      });
      if (enter) document.fonts?.ready.then(() => { if (!walking) { layout(); focus(selected, 0, true); } });
    },
    onHide: () => { stopGlide(); if (walking) { if (walk) walk.after = null; finishWalk(); } walk = null; },
  };
});

export { MAP_ASPECT };

// ---------------------------------------------------------------- Boss Challenge panel
function rewardText(r: Reward): string {
  if (r.kind === 'tokens') return `${r.amount ?? 0} tokens`;
  if (r.kind === 'chest') return 'Victory Chest';
  if (r.kind === 'crest') return crestName(r.id ?? '');
  return r.id ? itemName(r.id) : r.kind;
}
function rewardArt(r: Reward, size: number, dim = false): HTMLElement {
  if (r.kind === 'crest') return crestArt(r.id ?? '', size, dim);
  if (r.kind === 'chest') return h('span', { class: 'bc-rw-img' }, chestEl('victory', size));
  if (r.kind === 'tokens') return h('span', { class: 'coin', style: { width: `${size * 0.6}px`, height: `${size * 0.6}px` } });
  if (r.id && (itemKind(r.id) === 'weapon' || getSkin(r.id))) return itemArt(r.id, size, { locked: false });
  return h('span');
}

function challengeCard(c: ChallengeDef, open: boolean, toggle: () => void): HTMLElement {
  const s = store.save;
  const unlocked = challengeUnlocked(s, c.id);
  const rec = challengeRecord(s, c.id);
  const crest = c.masteryReward.kind === 'crest' ? c.masteryReward.id : '';
  const state = !unlocked ? 'Locked' : rec.mastered ? 'Mastered' : rec.cleared ? 'Cleared' : 'New';
  const head = h('button', { class: 'bc-head', type: 'button', 'aria-expanded': String(open && unlocked), disabled: !unlocked },
    crest ? crestArt(crest, 44, !rec.mastered) : h('span', { class: 'crest-art' }),
    h('span', { class: 'bc-name' }, h('b', null, c.title), h('small', null, c.lesson)),
    h('span', { class: `bc-state st-${state.toLowerCase()}` }, rec.mastered || rec.cleared ? svg(ICONS.check, 'ico') : !unlocked ? svg(ICONS.lock, 'ico') : null, state));
  head.addEventListener('click', toggle);
  const card = h('article', { class: 'bc-card' + (unlocked ? '' : ' locked') + (open && unlocked ? ' open' : '') }, head);
  if (!unlocked) { card.append(h('p', { class: 'bc-lock' }, challengeLockText(c.id))); return card; }
  if (rec.cleared) {
    card.append(h('p', { class: 'bc-pb num' }, 'Personal best: ',
      h('b', null, rec.bestTurns !== undefined ? turnsText(rec.bestTurns) : '—'), rec.bestHp !== undefined ? ` · ${rec.bestHp} HP left` : ''));
  }
  if (!open) return card;
  const lo = c.loadout;
  const w = getWeapon(lo.weapon);
  const skin = lo.skin ?? `${lo.hero}_default`;
  const first = c.firstClearReward;
  const mastery: Reward = { kind: c.masteryReward.kind, id: c.masteryReward.id };
  card.append(
    h('section', { class: 'bc-sec' }, h('h3', null, 'Rules'), h('ul', { class: 'bc-rules' }, ...c.ruleCard.map((r) => h('li', null, r)))),
    h('section', { class: 'bc-sec' }, h('h3', null, 'Loaner loadout'),
      h('div', { class: 'bc-load' },
        h('span', { class: 'bc-hero' }, h('img', { src: img(bodyThumb(lo.hero, skin)), alt: '' })),
        h('span', { class: 'bc-wpn' }, w ? itemArt(w.id, 44) : null),
        h('span', { class: 'bc-load-txt' }, h('b', null, `${getHero(lo.hero)?.name ?? lo.hero} · ${w?.name ?? lo.weapon}`),
          h('small', { class: 'num' }, `${lo.maxHp} HP · ${w ? familyLabelShort(w.family) : ''}`)))),
    h('section', { class: 'bc-sec' }, h('h3', null, 'Rewards'),
      h('div', { class: 'bc-rw' + (rec.cleared ? ' got' : '') },
        h('span', { class: 'bc-rw-art' }, ...first.map((r) => rewardArt(r, 40))),
        h('span', null, h('small', null, 'First clear'), h('b', null, first.map(rewardText).join(' + ') || '—'), rec.cleared ? h('em', null, 'Claimed') : null)),
      h('div', { class: 'bc-rw' + (rec.mastered ? ' got' : '') },
        h('span', { class: 'bc-rw-art' }, rewardArt(mastery, 40)),
        h('span', null, h('small', null, `Mastery: ${c.masteryGoal.text}`), h('b', null, `${rewardText(mastery)} (cosmetic)`), rec.mastered ? h('em', null, 'Claimed') : null)),
      h('p', { class: 'bc-note' }, 'Rewards pay once. Replays only track your best.')),
    button(rec.cleared ? 'Play again' : 'Start', 'wide' + (rec.cleared ? ' plum' : ' glow'), () => { closeModal(); app.push('combat', { challenge: c.id }); }),
  );
  return card;
}
const familyLabelShort = (f: string) => ({ greatsword: 'Greatsword', twin: 'Twin blades', hammer: 'Hammer', spear: 'Spear', bow: 'Bow' } as Record<string, string>)[f] ?? f;
