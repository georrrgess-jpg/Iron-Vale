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
  CHAPTERS, chapterMissions, getMission, isMissionCleared, isMissionUnlocked, highestUnlockedChapter, frontierMission, prevMission,
} from '../../core/content/campaign';
import { chapterStars, starFlags, selectMission, pursuitInfo, missionRewardPreview } from '../../core/progression';
import { oddsPct } from './rewards';
import { itemName, itemRarity } from '../../core/content/items';
import type { MissionDef } from '../../core/types';
import { openModal, closeModal } from '../../app/app';
import { CHALLENGE_LIST, challengeUnlocked, challengeLockText, challengeRecord, challengePanelOpen, type ChallengeDef, type Reward } from '../core_adapters';
import { getHero, getSkin, getWeapon, itemKind } from '../../core/content/items';
import { turnsText } from '../../core/challenges';
import { crestArt, crestName } from './journal';
import { bodyThumb } from './preview';

/** Node positions along the painted path, in painting fractions (shared map composition). */
export const NODE_POS: Array<[number, number]> = [
  [0.44, 0.895], [0.22, 0.715], [0.40, 0.605], [0.74, 0.525], [0.50, 0.455], [0.29, 0.395], [0.60, 0.305], [0.80, 0.232],
];
const MAP_ASPECT = 1080 / 1910;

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
  el.append(scroller, header, dock);

  // ---- map fit: the whole path (nodes 1..8) sits between the header and the collapsed dock ----
  // The dock (plus the Challenges chip above it) is the "occupied" bottom band. The map is fitted against the COLLAPSED band, and
  // whenever the dock is taller (details open) the map gets scroll room for it, so any node can always be brought into the free area.
  let fits = true;
  let collapsedOcc = 0;
  /** Pixels of the screen covered from the bottom by the dock and its chip, right now. */
  const occupied = () => {
    const er = el.getBoundingClientRect(), dr = dock.getBoundingClientRect();
    const chip = chalBtn.hidden ? 0 : chalBtn.offsetHeight + 8;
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
    const need = 76; // boss node radius above the top node, node radius + star row below the lowest
    const q = Math.max(0.78, Math.min(1, (winBot - winTop - need) / (span * nat)));
    const H = Math.round(nat * q);
    fits = span * H + need <= winBot - winTop + 2;
    const topNode = NODE_POS[NODE_POS.length - 1][1] * H;
    map.style.setProperty('--map-h', `${H}px`);
    // A compressed map gets tighter node decorations (smaller star rows and ticks) so neighbouring nodes never touch.
    map.classList.toggle('compact', q < 0.9);
    map.style.marginTop = `${Math.round(winTop + 6 - (topNode - 34))}px`;
    // Scroll room: enough for the lowest node (and its stars) to clear the covered band, whichever way the dock is.
    const belowNode = H * (1 - NODE_POS[0][1]);
    const pad = Math.max(0, Math.round(occNow + 56 - belowNode));
    map.style.setProperty('--map-pad', fits && !detailOpen ? '0px' : `${pad}px`);
    scroller.style.paddingTop = '0px';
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

  const renderHeader = () => {
    const meta = CHAPTERS[chapter - 1];
    const maxCh = highestUnlockedChapter(store.save);
    const prev = iconBtn('back', 'Previous chapter', () => { if (chapter > 1) setChapter(chapter - 1); }, 'sm');
    const next = iconBtn('back', 'Next chapter', () => { if (chapter < maxCh) setChapter(chapter + 1); }, 'sm flip');
    if (chapter <= 1) prev.classList.add('off');
    if (chapter >= maxCh) next.classList.add('off');
    const stars = chapterStars(store.save, chapter);
    const starIco = svg(ICONS.star, 'ico'); starIco.style.cssText = 'width:15px;height:15px;color:var(--gold-hi)';
    header.replaceChildren(
      prev,
      h('div', { class: 'cmp-region' }, h('h1', { class: 'cmp-name display' }, meta.region),
        h('span', { class: 'cmp-meta' }, `Chapter ${chapter}`, h('i', null, '•'), starIco, h('b', { class: 'num' }, `${stars}/24`))),
      next);
  };

  const renderGoal = () => {
    const p = pursuitInfo(store.save);
    goal.replaceChildren(
      h('div', { class: 'goal-art' }, itemArt(p.itemId, 36)),
      h('div', { class: 'goal-text' }, h('small', null, p.owned ? 'Goal reached' : 'Next goal'), h('b', null, itemName(p.itemId))));
    goal.setAttribute('aria-label', `Collection goal: ${itemName(p.itemId)}. ${p.source}`);
    goal.onclick = () => { sfx('tap'); buzz(8); app.reset('collection', { focus: p.itemId }); };
  };

  const renderNodes = (animate: boolean) => {
    nodeLayer.replaceChildren();
    const front = frontierMission(store.save);
    for (const m of chapterMissions(chapter)) {
      const [x, y] = NODE_POS[m.index - 1];
      const cleared = isMissionCleared(store.save, m.id);
      const unlocked = isMissionUnlocked(store.save, m.id);
      const stars = store.save.progress[m.id]?.stars ?? 0;
      const n = h('button', {
        class: `node k-${m.kind}` + (cleared ? ' cleared' : '') + (unlocked ? '' : ' locked') + (m.id === selected ? ' sel' : ''),
        type: 'button', 'data-id': m.id, style: { left: `${x * 100}%`, top: `${y * 100}%` },
        'aria-label': `${m.chapter}-${m.index} ${m.name}${cleared ? `, cleared, ${stars} stars` : unlocked ? '' : ', locked'}`,
      });
      if (!unlocked) { n.appendChild(svg(ICONS.lock, 'ico')); }
      else if (m.kind === 'boss') { const sk = svg(ICONS.skull, 'ico'); n.appendChild(sk); }
      else n.appendChild(h('span', { class: 'num' }, String(m.index)));
      if (cleared) {
        const c = h('span', { class: 'tick' }); c.innerHTML = ICONS.check; n.appendChild(c);
        n.appendChild(starRow(stars, 12));
      }
      if (m.id === front && !cleared) { n.appendChild(h('span', { class: 'here' })); n.appendChild(h('span', { class: 'cmp-flag', 'aria-hidden': 'true' })); }
      n.addEventListener('click', () => { sfx('tick'); buzz(6); select(m.id); });
      nodeLayer.appendChild(n);
      // Nodes light up along the path, lowest first (compositor-only transform + opacity).
      if (animate && !store.reduced) anim(n, [{ opacity: 0, translate: '0 10px', scale: '.6' }, { opacity: 1, translate: '0 0', scale: '1' }],
        { duration: 300, delay: 60 + (m.index - 1) * 55, easing: 'cubic-bezier(.34,1.56,.64,1)', fill: 'backwards' });
    }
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
      : rp.kind === 'chest' ? `Chest: ${itemName(rp.itemId)} ${oddsPct(rp.chance ?? 0)}`
      : `Guaranteed: ${itemName(rp.itemId)}`;
    const nStars = flags.filter(Boolean).length;
    const prev = prevMission(m.id);
    const pm = prev ? getMission(prev)! : null;
    const lockText = pm ? `Clear ${pm.chapter}-${pm.index} ${pm.name} to unlock` : 'Locked';

    const head = h('button', { class: 'dk-head', type: 'button', 'aria-expanded': String(detailOpen), 'aria-label': `${m.name}, details` },
      h('span', { class: `dk-loot r-${r}` }, itemArt(rp.itemId, 40)),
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
      h('span', { class: 'dr-foe' + (unlocked ? '' : ' hidden'), title: unlocked ? e.enemy.name : '' }, h('img', { src: img(enemyArtKey(e.enemy.id)), alt: unlocked ? e.enemy.name : '' })))));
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
    dock.replaceChildren(
      chalBtn,
      head,
      h('div', { class: 'dk-detail' }, foes, objectives, goal),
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
    selected = target;
    if (isMissionUnlocked(store.save, target)) store.set(selectMission(store.save, target));
    renderNodes(true);
    renderDock();
    requestAnimationFrame(() => { layoutMap(); centerOn(target); });
    showIntro();
  };

  map.appendChild(h('img', { class: 'map-bg', src: img(mapKey(chapter)), alt: '' }));
  map.appendChild(h('div', { class: 'map-fade' }));
  map.appendChild(nodeLayer);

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
        if (c !== chapter) { chapter = c; (map.querySelector('img.map-bg') as HTMLImageElement).src = img(mapKey(c)); firstShow = true; }
      }
      renderHeader();
      renderGoal();
      renderChalBtn();
      renderNodes(firstShow);
      renderDock();
      // Layout reads wait for the frame (before paint), so a switch does not force an early synchronous layout.
      requestAnimationFrame(() => { layoutMap(); if (firstShow) centerOn(selected); });
      if (firstShow) document.fonts?.ready.then(() => { layoutMap(); centerOn(selected); });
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
  if (r.kind === 'chest') return h('span', { class: 'bc-rw-img' }, h('img', { src: img('chest_closed'), alt: '', style: { width: `${size}px` } }));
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
