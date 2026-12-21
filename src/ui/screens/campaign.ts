/**
 * Campaign: one chapter's map with eight path nodes, chapter switcher, star progress, the selected
 * collection goal, and a mission drawer (objectives, enemies, featured loot, Start).
 * The map scrolls; its scroll position and selection survive pushes (the screen DOM is kept).
 */
import { h, svg, anim } from '../dom';
import { register, app } from '../../app/app';
import { store } from '../../app/store';
import { img } from '../../game/assets';
import { sfx, buzz, playMusic } from '../../game/audio';
import { ICONS } from '../icons';
import { button, iconBtn, itemArt, enemyArtKey, starRow, rarityTag } from '../components';
import { mapKey } from './home';
import {
  CHAPTERS, chapterMissions, getMission, isMissionCleared, isMissionUnlocked, highestUnlockedChapter, frontierMission, prevMission, chapterArt, recommendedLevel,
} from '../../core/content/campaign';
import { chapterStars, starFlags, selectMission, pursuitInfo, pursuitTiers, missionRewardPreview, chapterBrief, type BriefReward } from '../../core/progression';
import { levelStatus } from '../../core/xp';
import { enemyTint } from '../../core/content/enemies';
import { goalIcon, missionHook } from '../goals';
import { itemName, itemRarity } from '../../core/content/items';
import type { MissionDef } from '../../core/types';
import { openModal, closeModal } from '../../app/app';
import { CHALLENGE_LIST, challengeUnlocked, challengeLockText, challengeRecord, challengePanelOpen, type ChallengeDef, type Reward } from '../core_adapters';
import { getHero, getSkin, getWeapon, itemKind } from '../../core/content/items';
import { turnsText } from '../../core/challenges';
import { crestArt, crestName } from './journal';
import { bodyThumb } from './preview';
import { climbChip } from './climb';
import { MAP_DEFS, frameFor, laurel, legPath, SWORDS_GLYPH, REGION_FX, type Pt } from './map_art';
import { motion } from '../motion';
import { rewardIcon as kitIcon } from '../itemkit';
import { chestEl } from '../chest_art';

/** Node positions along the painted path, in painting fractions (shared map composition). */
export const NODE_POS: Array<[number, number]> = [
  [0.44, 0.895], [0.22, 0.715], [0.40, 0.605], [0.74, 0.525], [0.50, 0.455], [0.29, 0.395], [0.60, 0.305], [0.80, 0.232],
];
const MAP_ASPECT = 1080 / 1910;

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

/** Level chip tone against the chapter's recommended level: ready, a little under, or well under. */
function levelTone(level: number, rec: number): 'ok' | 'near' | 'low' {
  return level >= rec ? 'ok' : level >= rec - 3 ? 'near' : 'low';
}

/** Stars already shown per mission this session, so a newly earned star pops once (undefined = first sight, no pop). */
const shownStars = new Map<string, number>();

const KIND_LABEL: Record<MissionDef['kind'], string> = { standard: 'Mission', challenge: 'Challenge', boss: 'Boss' };

/** Chapters whose "new region" title card already played in this app session. */
const introShown = new Set<number>();

register('campaign', () => {
  const el = h('div', { class: 'campaign-screen' });
  let chapter = getMission(store.save.selectedMission)?.chapter ?? 1;
  let selected = store.save.selectedMission || frontierMission(store.save);
  /** The dock's details (enemies, star objectives, next goal) are tap-to-expand; kept while the screen lives. */
  let detailOpen = false;

  const header = h('div', { class: 'cmp-head' });
  const scroller = h('div', { class: 'cmp-map scroll-y' });
  const map = h('div', { class: 'cmp-canvas' });
  scroller.appendChild(map);
  // Nodes live in a layer sized to the painting, so NODE_POS fractions land on the painted path.
  const nodeLayer = h('div', { class: 'cmp-nodes' });
  const goal = h('button', { class: 'dk-goal', type: 'button' });
  const dock = h('div', { class: 'cmp-dock' });
  const chalBtn = h('button', { class: 'bc-chip', type: 'button' });
  /** Belfry (climb mode) entry, left of the dock; hidden until chapter 1 is cleared (screens/climb.ts). */
  const climbBtn = climbChip() as HTMLButtonElement & { paint?: () => void };
  el.append(scroller, header, dock);

  // ---- map fit: the whole path (nodes 1..8) sits between the header and the collapsed dock ----
  // The dock (plus the Challenges chip above it) is the "occupied" bottom band. The map is fitted against the COLLAPSED band, and
  // whenever the dock is taller (details open) the map gets scroll room for it, so any node can always be brought into the free area.
  let fits = true;
  let collapsedOcc = 0;
  /** Pixels of the screen covered from the bottom by the dock and its chip, right now. */
  const occupied = () => {
    const er = el.getBoundingClientRect(), dr = dock.getBoundingClientRect();
    const chip = chalBtn.hidden && climbBtn.hidden ? 0 : Math.max(chalBtn.hidden ? 0 : chalBtn.offsetHeight, climbBtn.hidden ? 0 : climbBtn.offsetHeight) + 8;
    return Math.max(0, Math.round(er.bottom - dr.top + chip + 6));
  };
  const layoutMap = () => {
    const W = el.clientWidth, Hs = el.clientHeight;
    if (!W || !Hs) return;
    const occNow = occupied();
    if (!detailOpen || !collapsedOcc) collapsedOcc = occNow;
    el.style.setProperty('--dock-h', `${occNow}px`);
    const nat = W / MAP_ASPECT;
    const winTop = header.offsetHeight + 4;
    const winBot = Hs - collapsedOcc;
    const span = NODE_POS[0][1] - NODE_POS[NODE_POS.length - 1][1];
    const need = 88; // boss node radius above the top node, node radius + star row below the lowest
    const q = Math.max(0.78, Math.min(1, (winBot - winTop - need) / (span * nat)));
    const H = Math.round(nat * q);
    fits = span * H + need <= winBot - winTop + 2;
    const topNode = NODE_POS[NODE_POS.length - 1][1] * H;
    map.style.setProperty('--map-h', `${H}px`);
    // A compressed map gets tighter node decorations (smaller star rows and ticks) so neighbouring nodes never touch.
    map.classList.toggle('compact', q < 0.9);
    map.style.marginTop = `${Math.round(winTop + 6 - (topNode - 46))}px`;
    // Scroll room: enough for the lowest node (and its stars) to clear the covered band, whichever way the dock is.
    const belowNode = H * (1 - NODE_POS[0][1]);
    const pad = Math.max(0, Math.round(occNow + 70 - belowNode));
    map.style.setProperty('--map-pad', fits && !detailOpen ? '0px' : `${pad}px`);
    scroller.style.paddingTop = '0px';
    drawTrail();
    placeFlag();
  };
  if ('ResizeObserver' in window) {
    const ro = new ResizeObserver(() => requestAnimationFrame(() => { layoutMap(); }));
    ro.observe(header); ro.observe(el); ro.observe(dock);
  }
  /** Which challenge card is expanded in the panel (kept while the screen lives). */
  let chalOpen: string | null = null;

  const select = (id: string, scrollTo = false) => {
    selected = id;
    if (isMissionUnlocked(store.save, id)) store.set(selectMission(store.save, id));
    renderNodes(false);
    renderDock();
    if (scrollTo) centerOn(id);
    else requestAnimationFrame(() => { layoutMap(); centerOn(id, true); });
  };

  /** Bring a node into the free area (between the header and the dock) when it is hidden or too close to either. */
  const centerOn = (id: string, smooth = false) => {
    const m = getMission(id);
    if (!m) return;
    const to = (top: number) => { const t = Math.max(0, Math.round(top)); if (Math.abs(scroller.scrollTop - t) < 2) return; scroller.scrollTo({ top: t, behavior: smooth && !store.reduced ? 'smooth' : 'auto' }); };
    if (fits && !detailOpen) { to(0); return; }
    const node = nodeLayer.querySelector<HTMLElement>(`.node[data-id="${id}"]`);
    const sr = scroller.getBoundingClientRect(), er = el.getBoundingClientRect();
    const viewTop = header.offsetHeight + 24;
    const viewBottom = er.height - occupied() - 30; // keep the stars row under the node visible too
    const nodeY = node ? node.getBoundingClientRect().top + node.offsetHeight / 2 - sr.top + scroller.scrollTop : map.offsetTop + NODE_POS[m.index - 1][1] * map.clientHeight;
    const cur = nodeY - scroller.scrollTop + (sr.top - er.top);
    if (cur >= viewTop && cur <= viewBottom) return;
    to(nodeY - (viewTop + viewBottom) / 2 - (sr.top - er.top));
  };

  /** Chapter picker: every region as a big card (stars, state); locked regions stay dim. */
  const openPicker = () => {
    sfx('tap');
    const maxCh = highestUnlockedChapter(store.save);
    const cards = CHAPTERS.map((c) => {
      const open = c.id <= maxCh;
      const done = isMissionCleared(store.save, `c${c.id}m8`);
      const st = chapterStars(store.save, c.id);
      const rec = recommendedLevel(c.id);
      const b = h('button', { class: 'cp-card' + (c.id === chapter ? ' cur' : '') + (open ? '' : ' locked') + (done ? ' done' : '') + (c.id === CHAPTERS.length ? ' new' : ''), type: 'button', disabled: !open,
        style: `--p:${c.theme.primary};--a:${c.theme.accent}`, 'aria-label': `Chapter ${c.id} ${c.region}${open ? `, ${st} of 24 stars` : `, locked. Defeat the previous chapter boss to open it`}, recommended level ${rec}` },
        h('i', { class: 'num' }, String(c.id)),
        h('span', { class: 'cp-txt' }, h('b', { class: 'display' }, c.region),
          h('small', null, open ? `${st}/24 stars · Lv ${rec}` : c.id === maxCh + 1 ? `Beat ${CHAPTERS[c.id - 2].boss}` : `Lv ${rec}`)),
        done ? svg(ICONS.check, 'ico cp-ok') : !open ? svg(ICONS.lock, 'ico cp-lk') : null);
      b.addEventListener('click', () => { closeModal(); if (c.id !== chapter) setChapter(c.id); });
      return b;
    });
    openModal(h('div', { class: 'panel cp-panel' },
      h('div', { class: 'bc-top' }, h('div', { class: 'ribbon-wrap' }, h('h2', { class: 'ribbon small' }, 'World map')), iconBtn('close', 'Close', () => closeModal(), 'sm')),
      h('div', { class: 'cp-grid' }, ...cards)));
  };

  const renderHeader = () => {
    const meta = CHAPTERS[chapter - 1];
    const maxCh = highestUnlockedChapter(store.save);
    const prev = iconBtn('back', 'Previous chapter', () => { if (chapter > 1) setChapter(chapter - 1); }, 'sm');
    const next = iconBtn('back', 'Next chapter', () => { if (chapter < maxCh) setChapter(chapter + 1); }, 'sm flip');
    if (chapter <= 1) prev.classList.add('off');
    if (chapter >= maxCh) next.classList.add('off');
    const stars = chapterStars(store.save, chapter);
    const starIco = svg(ICONS.star, 'ico'); starIco.style.cssText = 'width:15px;height:15px;color:var(--gold-hi)';
    const pips = h('span', { class: 'cmp-pips', 'aria-hidden': 'true' }, ...CHAPTERS.map((c) =>
      h('i', { class: (c.id === chapter ? 'cur ' : '') + (isMissionCleared(store.save, `c${c.id}m8`) ? 'done' : c.id <= maxCh ? 'open' : '') })));
    const region = h('button', { class: 'cmp-region', type: 'button', 'aria-label': `${meta.region}, chapter ${chapter} of ${CHAPTERS.length}. Open the world map` },
      h('h1', { class: 'cmp-name display' }, meta.region),
      h('span', { class: 'cmp-meta' }, `Chapter ${chapter}/${CHAPTERS.length}`, h('i', null, '•'), starIco, h('b', { class: 'num' }, `${stars}/24`), h('s', { class: 'cmp-caret' })),
      pips);
    region.addEventListener('click', openPicker);
    header.replaceChildren(prev, region, next, briefStrip());
  };

  // ---- Frostforge progression spine: what this chapter asks, what it pays, and the way forward ----
  /** One compact row under the region title: recommended level, the star track (12 / 24), the boss's loot, and a jump to the frontier. */
  const briefStrip = (): HTMLElement => {
    const b = chapterBrief(store.save, chapter);
    const lv = levelStatus(store.save).level;
    const tone = levelTone(lv, b.recommendedLevel);
    const lvChip = h('span', { class: `chb-lv t-${tone}`, title: `Recommended level ${b.recommendedLevel}. You are level ${lv}.` },
      h('small', null, 'Rec'), h('b', { class: 'num' }, `Lv ${b.recommendedLevel}`));
    const pct = Math.min(100, (b.stars / 24) * 100);
    const track = h('span', { class: 'chb-track', style: `--pct:${pct}%` },
      h('i', { class: 'chb-bar' }, h('i')),
      ...b.starTrack.map((r) => h('span', { class: 'chb-mark' + (r.got ? ' got' : '') + (r.stars === 24 ? ' end' : ''), style: `--at:${((r.stars ?? 0) / 24) * 100}%` },
        kitIcon(r.kind === 'skin' ? { kind: 'skin', id: r.id } : { kind: 'tokens', amount: r.amount }, 20), h('small', { class: 'num' }, `${r.stars}`))));
    const loot = h('span', { class: 'chb-loot' + (b.state === 'cleared' ? ' got' : '') },
      ...b.bossRewards.filter((r) => r.kind === 'weapon' || r.kind === 'hero').map((r) => kitIcon(r.kind === 'hero' ? { kind: 'hero', id: r.id } : { kind: 'item', id: r.id }, 26)),
      chestEl('vault', 24, 'chb-vault'),
      b.state === 'cleared' ? svg(ICONS.check, 'ico chb-ok') : null);
    const strip = h('button', { class: `cmp-brief st-${b.state}`, type: 'button', 'aria-label': `Chapter ${chapter} brief: ${b.goal} Recommended level ${b.recommendedLevel}, you are ${lv}. ${b.stars} of 24 stars.` },
      lvChip, track, loot, h('span', { class: 'chb-more', 'aria-hidden': 'true' }, 'i'));
    strip.addEventListener('click', () => { sfx('tap'); buzz(6); openBrief(); });
    // Away from the frontier: one tap back to the next mission to play.
    const front = getMission(frontierMission(store.save))!;
    const wrap = h('div', { class: 'cmp-brief-row' }, strip);
    if (front.chapter !== chapter && !isMissionCleared(store.save, front.id)) {
      const go = h('button', { class: 'chb-go', type: 'button', 'aria-label': `Go to the next mission, ${front.chapter}-${front.index} ${front.name}` }, h('small', null, 'Next'), h('b', { class: 'num' }, `${front.chapter}-${front.index}`));
      go.addEventListener('click', () => { sfx('tap'); setChapter(front.chapter); select(front.id); });
      wrap.append(go);
    }
    return wrap;
  };

  /** The chapter brief sheet: goal, recommended level, progress, star rewards, chapter-complete rewards, and the next mission. */
  const openBrief = () => {
    const b = chapterBrief(store.save, chapter);
    const meta = CHAPTERS[chapter - 1];
    const lv = levelStatus(store.save).level;
    const tone = levelTone(lv, b.recommendedLevel);
    const tile = (r: BriefReward, sub: string) => {
      const ico = r.kind === 'mode' ? h('span', { class: 'chbr-mode' }, svg(ICONS.campaign, 'ico'))
        : r.kind === 'vault' ? h('span', { class: 'chbr-vault' }, chestEl('vault', 40))
        : kitIcon(r.kind === 'tokens' ? { kind: 'tokens', amount: r.amount } : r.kind === 'hero' ? { kind: 'hero', id: r.id } : r.kind === 'skin' ? { kind: 'skin', id: r.id } : { kind: 'item', id: r.id }, 40);
      return h('div', { class: 'chbr-tile' + (r.got ? ' got' : '') + (r.kind === 'weapon' && r.id ? ` r-${itemRarity(r.id) ?? 'common'}` : '') },
        h('span', { class: 'chbr-ico' }, ico, r.got ? svg(ICONS.check, 'ico chbr-ok') : null),
        h('span', { class: 'chbr-txt' }, h('small', null, sub), h('b', null, r.label)));
    };
    const next = b.nextMissionId ? getMission(b.nextMissionId)! : null;
    const action = b.state === 'locked'
      ? h('div', { class: 'dr-locked' }, svg(ICONS.lock, 'ico'), h('span', null, b.lockText ?? 'Locked'))
      : next ? button(`Play ${next.chapter}-${next.index} ${next.name}`, 'wide glow', () => { closeModal(); select(next.id); app.push('preview', { missionId: next.id }); })
        : h('p', { class: 'chb-done' }, svg(ICONS.check, 'ico'), `${meta.region} cleared. Replay missions for stars and chests.`);
    openModal(h('div', { class: 'panel chb-panel', role: 'dialog', 'aria-label': `Chapter ${chapter} brief` },
      h('div', { class: 'bc-top' }, h('div', { class: 'ribbon-wrap' }, h('h2', { class: 'ribbon small' }, `Chapter ${chapter}`)), iconBtn('close', 'Close', () => closeModal(), 'sm')),
      h('div', { class: 'chb-hero', style: `--p:${meta.theme.primary};--a:${meta.theme.accent}` },
        h('b', { class: 'display' }, meta.region),
        h('p', null, b.goal),
        h('div', { class: 'chb-stats' },
          h('span', { class: `chb-lv t-${tone}` }, h('small', null, 'Recommended'), h('b', { class: 'num' }, `Lv ${b.recommendedLevel}`), h('em', null, `You: Lv ${lv}`)),
          h('span', { class: 'chb-stat' }, h('small', null, 'Missions'), h('b', { class: 'num' }, `${b.missionsCleared}/8`)),
          h('span', { class: 'chb-stat' }, h('small', null, 'Stars'), h('b', { class: 'num' }, `${b.stars}/24`)))),
      h('section', { class: 'chb-sec' }, h('h3', null, 'Star rewards'), h('div', { class: 'chbr-row' }, ...b.starTrack.map((r) => tile(r, `${r.stars} stars${r.got ? ' · earned' : ` · ${Math.max(0, (r.stars ?? 0) - b.stars)} to go`}`)))),
      h('section', { class: 'chb-sec' }, h('h3', null, `Chapter complete: defeat ${b.boss}`), h('div', { class: 'chbr-grid' }, ...b.bossRewards.map((r) => tile(r, r.kind === 'weapon' ? 'Signature weapon' : r.kind === 'hero' ? 'New hero' : r.kind === 'mode' ? 'Opens' : r.kind === 'vault' ? 'Premium chest' : 'Chapter bounty')))),
      action));
  };

  const renderGoal = () => {
    const p = pursuitInfo(store.save);
    goal.replaceChildren(
      h('div', { class: 'goal-art' }, itemArt(p.itemId, 36)),
      h('div', { class: 'goal-text' }, h('small', null, p.owned ? 'Goal reached' : 'Next goal'), h('b', null, itemName(p.itemId))));
    goal.setAttribute('aria-label', `Collection goal: ${itemName(p.itemId)}. ${p.source}`);
    goal.onclick = () => { sfx('tap'); buzz(8); app.reset('collection', { focus: p.itemId }); };
  };

  // ---- map layers: shared defs, ambient region fx, the trail between nodes, then the nodes ----
  const defs = h('div', { class: 'cmp-defs', html: MAP_DEFS });
  const fx = h('div', { class: 'cmp-fx', 'aria-hidden': 'true' });
  const trail = svg('', 'cmp-trail');
  trail.setAttribute('aria-hidden', 'true');
  const trailSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  trailSvg.setAttribute('preserveAspectRatio', 'none');
  trail.replaceChildren(trailSvg);
  let mapW = 0, mapH = 0;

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

  /** The trail: dotted for legs already walked, a glowing dashed leg into the node to play, faded for the rest. */
  const drawTrail = (revealIdx = 0) => {
    const W = nodeLayer.clientWidth, H = nodeLayer.clientHeight;
    if (!W || !H) return;
    mapW = W; mapH = H;
    trailSvg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    const pts: Pt[] = NODE_POS.map(([x, y]) => [x * W, y * H]);
    const ms = chapterMissions(chapter);
    const front = frontierMission(store.save);
    const paths: SVGElement[] = [];
    const mk = (d: string, cls: string) => { const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', d); p.setAttribute('class', cls); p.setAttribute('pathLength', '100'); return p; };
    for (let i = 0; i < pts.length - 1; i++) {
      const d = legPath(pts[Math.max(0, i - 1)], pts[i], pts[i + 1], pts[Math.min(pts.length - 1, i + 2)]);
      const from = ms[i], to = ms[i + 1];
      const walked = isMissionCleared(store.save, from.id);
      const active = walked && to.id === front && !isMissionCleared(store.save, to.id);
      const st = active ? 'active' : walked ? 'done' : 'ahead';
      if (st !== 'ahead') paths.push(mk(d, `tr-under ${st}`));
      if (active) paths.push(mk(d, 'tr-glow'));
      const line = mk(d, `tr-line ${st}`);
      if (active && revealIdx === i + 2) line.classList.add('draw');
      paths.push(line);
    }
    trailSvg.replaceChildren(...paths);
  };

  /** Where the name flag opens: beside the node or under it, whichever has the fewest neighbouring nodes and stays on screen. */
  const flagSide = (idx: number): 'l' | 'r' | 'b' | 'a' | null => {
    const W = mapW || el.clientWidth || 390, H = mapH || 600;
    const [x, y] = [NODE_POS[idx][0] * W, NODE_POS[idx][1] * H];
    // map-y range that stays between the header and the dock/chip band (collapsed layout)
    const top = (map.style.marginTop ? -parseFloat(map.style.marginTop) : 0) + header.offsetHeight + 4;
    const limitB = (el.clientHeight || 700) - collapsedOcc - (parseFloat(map.style.marginTop) || 0) - 8;
    const cost = (dir: 'l' | 'r' | 'b' | 'a') => {
      const w = dir === 'b' || dir === 'a' ? 200 : 150;
      const [x0, x1, y0, y1] = dir === 'b' ? [x - w / 2, x + w / 2, y + 44, y + 92] : dir === 'a' ? [x - w / 2, x + w / 2, y - 112, y - 60] : dir === 'r' ? [x + 30, x + 30 + w, y - 24, y + 24] : [x - 30 - w, x - 30, y - 24, y + 24];
      let c = (dir === 'l' || dir === 'r') ? (x0 < 4 || x1 > W - 4 ? 400 : y1 > limitB - 14 ? 150 : 0) : y1 > limitB || y0 < top ? 400 : 0;
      NODE_POS.forEach(([nx, ny], j) => { if (j === idx) return; const px = nx * W, py = ny * H; if (px + 30 > x0 && px - 30 < x1 && py + 30 > y0 && py - 30 < y1) c += 100; });
      return c + (dir === 'b' ? 0 : dir === 'a' ? 3 : 1);
    };
    const opts = (['b', 'r', 'l', 'a'] as const).map((d) => [d, cost(d)] as const).sort((p, q) => p[1] - q[1]);
    return opts[0][1] >= 100 ? null : opts[0][0]; // no clean spot: skip the callout (the dock still has Start)
  };

  /** Horizontal nudge keeping a flag that opens under its node inside the map. */
  const flagShift = (idx: number, side: string | null): number => {
    if (side !== 'b' && side !== 'a') return 0;
    const W = mapW || el.clientWidth || 390, x = NODE_POS[idx][0] * W, half = 100;
    return Math.round(Math.max(6 - (x - half), Math.min(0, W - 6 - (x + half))));
  };

  /** Re-pick the flag's side once the real layout is known (dock height, map offset). */
  const placeFlag = () => {
    const f = nodeLayer.querySelector<HTMLElement>('.nd-flag');
    const idx = Number(f?.dataset.idx);
    if (!f || !idx) return;
    const side = flagSide(idx - 1);
    f.hidden = !side;
    if (!side) return;
    f.classList.remove('l', 'r', 'b', 'a');
    f.classList.add(side);
    f.style.setProperty('--sx', `${flagShift(idx - 1, side)}px`);
  };

  const startMission = (id: string) => { sfx('tap'); buzz(10); app.push('preview', { missionId: id }); };

  const renderNodes = (animate: boolean) => {
    nodeLayer.replaceChildren();
    const front = frontierMission(store.save);
    const lo = store.save.loadout;
    let flag: HTMLElement | null = null;
    for (const m of chapterMissions(chapter)) {
      const [x, y] = NODE_POS[m.index - 1];
      const cleared = isMissionCleared(store.save, m.id);
      const unlocked = isMissionUnlocked(store.save, m.id);
      const stars = store.save.progress[m.id]?.stars ?? 0;
      const isCur = m.id === front && !cleared;
      const n = h('button', {
        class: `node k-${m.kind}` + (cleared ? ' cleared' : '') + (unlocked ? '' : ' locked') + (m.id === selected ? ' sel' : '') + (isCur ? ' cur' : ''),
        type: 'button', 'data-id': m.id, style: `left:${x * 100}%;top:${y * 100}%;--i:${m.index}`,
        'aria-label': `${m.chapter}-${m.index} ${m.name}, ${KIND_LABEL[m.kind]}${cleared ? `, cleared, ${stars} stars` : unlocked ? (isCur ? ', you are here (your hero stands on this node)' : '') : ', locked'}`,
      });
      n.appendChild(h('span', { class: 'nd-shadow' }));
      if (m.kind === 'boss' && unlocked) n.appendChild(h('span', { class: 'nd-aura' }));
      if (isCur) n.appendChild(h('span', { class: 'nd-ring' }));
      const fl = h('span', { class: 'nd-float' });
      fl.innerHTML = frameFor(m.kind, !unlocked);
      const face = h('span', { class: 'nd-face' });
      if (!unlocked) face.appendChild(svg(ICONS.lock, 'ico'));
      else if (m.kind === 'boss') face.appendChild(svg(ICONS.skull, 'ico'));
      else if (m.kind === 'challenge') face.innerHTML = SWORDS_GLYPH;
      else face.appendChild(h('span', { class: 'num' }, String(m.index)));
      fl.appendChild(face);
      if (cleared) {
        fl.insertAdjacentHTML('beforeend', laurel());
        const c = h('span', { class: 'tick' }); c.innerHTML = ICONS.check; fl.appendChild(c);
      }
      if (isCur) {
        const hero = h('span', { class: 'nd-hero' }, h('img', { src: img(bodyThumb(lo.hero, lo.skin)), alt: '' }));
        fl.appendChild(hero);
      }
      n.appendChild(fl);
      if (cleared || isCur) {
        const row = starRow(stars, 12);
        const prevShown = shownStars.get(m.id);
        row.querySelectorAll('.star.on').forEach((s, i) => { if (prevShown !== undefined ? i >= prevShown : animate) (s as HTMLElement).classList.add('pop'); });
        shownStars.set(m.id, stars);
        n.appendChild(row);
      }
      n.addEventListener('click', () => {
        if (m.id === selected && unlocked) { startMission(m.id); return; }
        sfx('tick'); buzz(6); select(m.id);
      });
      nodeLayer.appendChild(n);
      // Nodes light up along the path, lowest first (compositor-only transform + opacity).
      if (animate && !store.reduced) anim(n, [{ opacity: 0, translate: '0 10px', scale: '.6' }, { opacity: 1, translate: '0 0', scale: '1' }],
        { duration: 300, delay: 60 + (m.index - 1) * 55, easing: 'cubic-bezier(.34,1.56,.64,1)', fill: 'backwards' });
      // Anchored label (not a second Play button, critic P1-30: the dock's Start is the one CTA): the selected node shows its name,
      // the node with the hero portrait says "You are here".
      if (m.id === selected || isCur) {
        const side = flagSide(m.index - 1) ?? 'r';
        const big = m.kind === 'boss' ? ' boss' : '';
        const open = m.id === selected;
        const sub = !unlocked ? 'Locked' : isCur ? 'You are here' : KIND_LABEL[m.kind];
        const body = [h('span', { class: 'nf-txt' }, h('small', null, sub), open ? h('b', null, m.name) : null),
          open && !unlocked ? h('span', { class: 'nf-go', 'aria-hidden': 'true' }, svg(ICONS.lock, 'ico')) : null];
        const f = h('span', { class: `nd-flag ${side}${big}${open ? ' open label' + (unlocked ? '' : ' locked') : ' tag'}`, 'aria-hidden': 'true', style: `left:${x * 100}%;top:${y * 100}%;--sx:${flagShift(m.index - 1, side)}px`, 'data-idx': m.index }, ...body);
        if (open || !flag) flag = f;
      }
    }
    if (flag) nodeLayer.appendChild(flag);
    drawTrail();
  };

  /** One-time unlock moment: the seal on a newly reachable node breaks, its trail leg draws in and the node pops. */
  const playUnlocks = () => {
    const key = (id: string) => `seenUnlock:${id}`;
    const flags = store.save.flags;
    const ids = chapterMissions(chapter).filter((m) => isMissionUnlocked(store.save, m.id)).map((m) => m.id);
    const fresh = ids.filter((id) => !flags[key(id)]);
    if (!fresh.length) return;
    const patch: Record<string, boolean> = {};
    for (const id of ids) patch[key(id)] = true;
    // Older saves (no marker yet) and a brand-new game just record what is already open; only later unlocks play.
    const quiet = !flags['seenUnlock:init'] || fresh.every((id) => id === 'c1m1');
    patch['seenUnlock:init'] = true;
    store.set({ ...store.save, flags: { ...store.save.flags, ...patch } });
    if (quiet || store.reduced) return;
    const id = fresh[fresh.length - 1];
    const m = getMission(id);
    const node = m && nodeLayer.querySelector<HTMLElement>(`.node[data-id="${id}"]`);
    if (!m || !node) return;
    drawTrail(m.index);
    const seal = h('span', { class: 'nd-seal', 'aria-hidden': 'true' });
    seal.innerHTML = frameFor(m.kind, true);
    for (let i = 0; i < 6; i++) seal.appendChild(h('i', { style: `--a:${i * 60 + 20}deg` }));
    node.appendChild(seal);
    node.classList.add('unlocking');
    window.setTimeout(() => sfx('latch'), 380);
    window.setTimeout(() => { seal.remove(); node.classList.remove('unlocking'); }, 1500);
  };

  /** The "new region" title card: shown once per session for a chapter the player has not started. */
  const showIntro = () => {
    if (store.reduced || introShown.has(chapter)) return;
    const started = chapterMissions(chapter).some((m) => isMissionCleared(store.save, m.id));
    introShown.add(chapter);
    if (started) return;
    const meta = CHAPTERS[chapter - 1];
    const card = h('div', { class: 'cmp-intro', 'aria-hidden': 'true' },
      h('small', null, `Chapter ${chapter}`), h('b', { class: 'display' }, meta.region), h('i', null));
    el.append(card);
    const a = anim(card, [{ opacity: 0, transform: 'scale(.9)' }, { opacity: 1, transform: 'scale(1)', offset: 0.18 }, { opacity: 1, transform: 'scale(1)', offset: 0.78 }, { opacity: 0, transform: 'scale(1.04)' }],
      { duration: 1800, easing: 'ease-out' });
    a.then(() => card.remove(), () => card.remove());
  };

  const renderDock = () => {
    const m = getMission(selected);
    if (!m) return;
    const unlocked = isMissionUnlocked(store.save, m.id);
    const cleared = isMissionCleared(store.save, m.id);
    const flags = starFlags(store.save, m.id);
    // honest reward line (F-12): guaranteed only when guaranteed, otherwise the real chance from the chest odds
    const rp = missionRewardPreview(store.save, m.id);
    const r = itemRarity(rp.itemId) ?? 'common';
    const rewardText = m.tutorialChest && !cleared ? `Guaranteed: ${itemName(m.tutorialChest)}`
      : m.firstClearReward && !cleared ? `First clear: ${itemName(m.firstClearReward[0].id)}${m.kind === 'boss' ? ' + trophy' : ''}`
      : rp.kind === 'chest' ? (() => { const k = missionHook(m.id); return `${k.lead}: ${k.strong} • +${k.xp} XP`; })()
      : `Guaranteed: ${itemName(rp.itemId)}`;
    const nStars = flags.filter(Boolean).length;
    const prev = prevMission(m.id);
    const pm = prev ? getMission(prev)! : null;
    const lockText = pm ? `Clear ${pm.chapter}-${pm.index} ${pm.name} to unlock` : 'Locked';

    const head = h('button', { class: 'dk-head', type: 'button', 'aria-expanded': String(detailOpen), 'aria-label': `${m.name}, details` },
      h('span', { class: `dk-loot ik-host r-${r}` }, kitIcon({ kind: 'item', id: rp.itemId }, 44)),
      h('span', { class: 'dk-text' },
        h('b', { class: 'display dk-name' }, m.name),
        h('small', { class: 'dk-sub' }, h('i', { class: `kind k-${m.kind}` }, `${m.chapter}-${m.index} ${KIND_LABEL[m.kind]}`), unlocked ? h('span', null, rewardText) : h('span', null, 'Locked'))),
      h('span', { class: 'dk-more' }, starRow(nStars, 13), svg(ICONS.back, 'ico chev')));
    head.addEventListener('click', () => {
      detailOpen = !detailOpen; sfx('tick');
      dock.classList.toggle('open', detailOpen); head.setAttribute('aria-expanded', String(detailOpen));
      // The dock changes height: re-measure the covered band, then keep the selected node in the free area above it.
      requestAnimationFrame(() => { layoutMap(); centerOn(selected, true); });
    });
    dock.classList.toggle('open', detailOpen);

    const foes = h('div', { class: 'dk-foes' }, h('small', null, 'Enemies'), h('div', null, ...m.encounters.map((e) =>
      h('span', { class: 'dr-foe' + (unlocked ? '' : ' hidden'), title: unlocked ? e.enemy.name : '' }, h('img', { src: img(enemyArtKey(e.enemy.id)), alt: unlocked ? e.enemy.name : '', style: { filter: enemyTint(e.enemy.id) } })))));
    const obj = (on: boolean, text: string) => {
      const s = svg(ICONS.star, 'star' + (on ? ' on' : '')); s.style.cssText = 'width:16px;height:16px';
      return h('li', { class: on ? 'done' : '' }, s, h('span', null, text));
    };
    const objectives = h('ul', { class: 'dk-obj' },
      obj(flags[0], 'Complete the mission'),
      obj(flags[1], `Finish above ${Math.round(m.hpStarThreshold * 100)}% HP`),
      obj(flags[2], m.skill.text));
    const action = unlocked
      ? button(cleared ? 'Replay' : 'Start', 'wide' + (cleared ? '' : ' glow'), () => app.push('preview', { missionId: m.id }))
      : h('div', { class: 'dr-locked' }, svg(ICONS.lock, 'ico'), h('span', null, lockText));
    // What this mission pays, as a small icon row: the guaranteed weapon on a first clear, the chest, the chapter star reward, and the
    // "Recommended next" mark on the mission Play opens.
    const chips: HTMLElement[] = [];
    const chip = (ic: HTMLElement, text: string, gold = false) => h('span', { class: 'mr-chip' + (gold ? ' gold' : '') }, ic, text);
    if (unlocked && !cleared && m.id === frontierMission(store.save)) chips.push(h('span', { class: 'mr-rec' }, 'Recommended next'));
    if (unlocked && rp.kind !== 'chest') chips.push(chip(goalIcon(`item:${rp.itemId}`, 24), `${itemName(rp.itemId)}, guaranteed`, true));
    chips.push(chip(goalIcon('chest', 24), 'Victory Chest'));
    if (m.kind === 'boss' && !cleared) chips.push(chip(chestEl('vault', 24), 'Aurora Vault, first clear', true));
    try {
      const sg = pursuitTiers(store.save).chapter;
      if (unlocked && sg.unit === 'stars' && sg.reward && getMission(store.save.selectedMission)?.chapter === m.chapter) { const sc = chip(goalIcon('star', 24), `${sg.progress[0]}/${sg.progress[1]} stars: ${sg.reward}`); sc.classList.add('mr-star'); chips.push(sc); }
    } catch { /* optional hint */ }
    const rewards = h('div', { class: 'map-rewards', 'aria-label': 'Rewards' }, ...chips);
    dock.replaceChildren(
      climbBtn,
      chalBtn,
      head,
      rewards,
      h('div', { class: 'dk-detail' }, foes, objectives, goal),
      action,
    );
  };

  const setChapter = (c: number) => {
    const dir = c > chapter ? 1 : -1;
    chapter = c;
    sfx('whoosh');
    // Chapter change: the new region slides in from the side of the arrow that was pressed (transform/opacity only).
    motion(map, [{ opacity: 0.15, transform: `translateX(${dir * 48}px)` }, { opacity: 1, transform: 'none' }], { duration: 320 });
    paintMap(map.querySelector('img.map-bg') as HTMLImageElement, c);
    const inCh = chapterMissions(c);
    const target = getMission(store.save.selectedMission)?.chapter === c ? store.save.selectedMission
      : (inCh.find((m) => isMissionUnlocked(store.save, m.id) && !isMissionCleared(store.save, m.id)) ?? inCh[0]).id;
    renderHeader();
    motion(header.querySelector('.cmp-region'), [{ opacity: 0, transform: `translateX(${dir * 20}px)` }, { opacity: 1, transform: 'none' }], { duration: 260 });
    selected = target;
    if (isMissionUnlocked(store.save, target)) store.set(selectMission(store.save, target));
    renderFx();
    renderNodes(true);
    renderDock();
    requestAnimationFrame(() => { layoutMap(); centerOn(target); window.setTimeout(playUnlocks, 700); });
    showIntro();
  };

  { const bg = h('img', { class: 'map-bg', alt: '' }) as HTMLImageElement; paintMap(bg, chapter); map.appendChild(bg); }
  map.appendChild(h('div', { class: 'map-fade' }));
  map.append(defs, fx, trail, nodeLayer);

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
      // Another screen may have changed the selected mission (e.g. a win moved the frontier on).
      const want = store.save.selectedMission;
      if (want && want !== selected && getMission(want)) {
        selected = want;
        const c = getMission(want)!.chapter;
        if (c !== chapter) { chapter = c; paintMap(map.querySelector('img.map-bg') as HTMLImageElement, c); firstShow = true; }
      }
      renderHeader();
      renderGoal();
      renderChalBtn();
      climbBtn.paint?.();
      renderFx();
      renderNodes(firstShow);
      renderDock();
      // Layout reads wait for the frame (before paint), so a switch does not force an early synchronous layout.
      requestAnimationFrame(() => { layoutMap(); if (firstShow) centerOn(selected); });
      if (firstShow) document.fonts?.ready.then(() => { layoutMap(); centerOn(selected); });
      window.setTimeout(playUnlocks, firstShow ? 800 : 350);
      if (firstShow) { firstShow = false; showIntro(); }
    },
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
      h('p', { class: 'bc-note' }, 'Replays record personal bests only — no repeat rewards')),
    button(rec.cleared ? 'Play again' : 'Start', 'wide' + (rec.cleared ? ' plum' : ' glow'), () => { closeModal(); app.push('combat', { challenge: c.id }); }),
  );
  return card;
}
const familyLabelShort = (f: string) => ({ greatsword: 'Greatsword', twin: 'Twin blades', hammer: 'Hammer', spear: 'Spear', bow: 'Bow' } as Record<string, string>)[f] ?? f;
