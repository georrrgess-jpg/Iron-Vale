/**
 * Where the story meets the game: which scene plays before a fight or after a boss, the full-screen "land freed" ceremony
 * that turns one chapter into the next, and the Journal's Story tab (replay any scene already seen).
 *
 * All of it hangs on one router hook (app.redirect), so no other screen has to know about the story. Scenes only open on
 * the player's own tap, once each (save flags `story:<id>`, `landclear:<n>`); an older save is caught up first.
 */
import { h, svg, anim } from './dom';
import { app, register } from '../app/app';
import { store } from '../app/store';
import { img } from '../game/assets';
import { sfx, buzz, playMusic, vo } from '../game/audio';
import { button } from './components';
import { ICONS } from './icons';
import { EASE, motion } from './motion';
import { CHAPTERS, chapterArt, getMission, isMissionCleared, frontierMission } from '../core/content/campaign';
import { chapterStars, selectMission } from '../core/progression';
import { SCENES, landDue, landFlag, sceneAfter, sceneBefore, sceneReachable, sceneSeen, seenScenes, storyCatchUp, type StoryScene } from '../core/content/story';
import { registerJournalTab } from './screens/journal';
import { foePortrait, heroPortrait } from './portraits';
import { mapKey } from './screens/home';
import { enemyArtKey } from './components';
import { enemyTint } from '../core/content/enemies';
import { walkClaims } from './screens/campaign';
import { motes } from './dialogue';

/** A scene opens only when the player just acted; scripted navigation goes straight through. */
const TAP_WINDOW = 9000;
/** The winning strike may be a while ago by the time the victory card is due. */
const WIN_WINDOW = 45000;
/** Scenes sent on their way in this session: even if a save cannot be written, a scene never comes back to block the road. */
const sent = new Set<string>();

function catchUp(): void {
  const add = storyCatchUp(store.save);
  if (add) store.set({ ...store.save, flags: { ...store.save.flags, ...add } });
}
type Route = { name: string; params: Record<string, unknown> };
const toScene = (s: StoryScene | null, next: string, nextParams: Record<string, unknown>): Route | null => {
  if (!s || sent.has(s.id)) return null;
  sent.add(s.id);
  return { name: 'story', params: { scene: s.id, next, nextParams } };
};

app.redirect = (name, params, how, tapMs) => {
  if (name === 'story' || name === 'landclear' || name === 'title') return null;
  catchUp();
  const mission = typeof params?.missionId === 'string' ? params.missionId : '';
  // before a fight: the opening, a new land, or the boss
  if (name === 'combat' && how !== 'reset' && mission && !params!.retry && !params!.resume && tapMs < TAP_WINDOW) return toScene(sceneBefore(store.save, mission), 'combat', params!);
  // after a boss: its last words, then the rewards
  if (name === 'victory' && how === 'replace' && mission && tapMs < WIN_WINDOW) return isMissionCleared(store.save, mission) ? toScene(sceneAfter(store.save, mission), 'victory', params!) : null;
  // the first look at the map after a boss is the ceremony
  if (name === 'campaign' && how === 'reset' && tapMs < TAP_WINDOW) {
    const c = landDue(store.save);
    return c && !sent.has(landFlag(c)) ? (sent.add(landFlag(c)), { name: 'landclear', params: { chapter: c } }) : null;
  }
  // the results flow opens the next briefing right on top of the map: the ceremony or the token's walk goes first
  if (name === 'preview' && how === 'push') {
    if (app.topName === 'landclear') return 'stay';
    if (app.topName === 'campaign' && tapMs < 2500 && walkClaims(mission)) return 'stay';
  }
  return null;
};

// ---------------------------------------------------------------- the crown, ten pieces
const SPIKES: ReadonlyArray<string> = [
  'M8 62 L2 22 L22 46 L24 62Z', 'M26 62 L24 44 L36 14 L46 40 L46 62Z', 'M48 62 L48 38 L60 2 L72 38 L72 62Z', 'M74 62 L74 40 L84 14 L96 44 L94 62Z', 'M96 62 L98 46 L118 22 L112 62Z',
  'M9 66 H28 V84 H12Z', 'M30 66 H49 V84 H30Z', 'M51 66 H69 V84 H51Z', 'M71 66 H90 V84 H71Z', 'M92 66 H111 L108 84 H92Z',
];
/** Order the pieces come home in: from the rim inwards, the tall middle spike last. */
const ORDER = [0, 4, 5, 9, 1, 3, 6, 8, 7, 2];
/** The broken crown with `n` of its ten pieces recovered; `fresh` marks the newest one so it can land. */
export function crownArt(n: number, fresh = false): string {
  const at = new Map(ORDER.map((p, i) => [p, i]));
  return `<svg viewBox="-4 -4 128 96" aria-hidden="true"><defs><linearGradient id="cr-g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f3fbff"/><stop offset=".45" stop-color="#8fd4f2"/><stop offset="1" stop-color="#2c6d94"/></linearGradient></defs>${
    SPIKES.map((d, i) => { const k = at.get(i)!; const got = k < n; return `<path d="${d}" class="${got ? 'got' : 'gap'}${fresh && k === n - 1 ? ' new' : ''}" fill="${got ? 'url(#cr-g)' : 'rgba(120,150,185,.12)'}" stroke="${got ? '#07131f' : 'rgba(157,187,224,.45)'}" stroke-width="${got ? 2.6 : 1.4}" stroke-linejoin="round"${got ? '' : ' stroke-dasharray="3 3"'}/>`; }).join('')
  }</svg>`;
}

// ---------------------------------------------------------------- land freed
register('landclear', (params) => {
  const ch = Math.max(1, Math.min(CHAPTERS.length, Number(params?.chapter ?? 1)));
  const meta = CHAPTERS[ch - 1], next = CHAPTERS[ch] ?? null;
  const reduced = store.reduced;
  const freed = CHAPTERS.filter((c) => isMissionCleared(store.save, `c${c.id}m8`)).length;
  const stars = chapterStars(store.save, ch);
  const map = img(mapKey(ch)), filter = chapterArt(ch).filter;

  let gone = false;
  const go = () => {
    if (gone) return;
    gone = true;
    let s = { ...store.save, flags: { ...store.save.flags, [landFlag(ch)]: true } };
    // the map opens on the new land, on its first mission
    if (next && isMissionCleared(s, `c${ch}m8`)) s = selectMission(s, frontierMission(s));
    store.set(s);
    app.reset('campaign');
  };

  const dark = h('img', { class: 'lc-map dark', src: map, alt: '', style: { filter: `${filter} grayscale(.75) brightness(.34) contrast(1.1)` } });
  const lit = h('img', { class: 'lc-map lit', src: map, alt: '', style: { filter: `${filter} brightness(1.06) saturate(1.1)` } });
  const ring = h('i', { class: 'lc-ring', 'aria-hidden': 'true' });
  const foe = h('div', { class: 'lc-foe', 'aria-hidden': 'true' }, h('img', { src: img(enemyArtKey(meta.bossEnemyId)), alt: '', style: { filter: enemyTint(meta.bossEnemyId) } }));
  const crown = h('div', { class: 'lc-crown', html: crownArt(Math.min(10, freed), true) });
  const head = h('div', { class: 'lc-head' },
    h('small', null, 'Land freed'), h('h1', { class: 'display' }, meta.region),
    h('div', { class: 'lc-stats' },
      h('span', null, svg(ICONS.star, 'ico'), h('b', { class: 'num' }, `${stars}/24`)),
      h('i', { 'aria-hidden': 'true' }),
      h('span', null, h('b', { class: 'num' }, `${freed}/${CHAPTERS.length}`), ' lands free')));
  const piece = h('div', { class: 'lc-piece' }, h('b', null, ch <= 10 ? `Crown piece ${Math.min(10, freed)} of 10` : 'The crown is melted'));
  const nx = next ? h('div', { class: 'lc-next', style: `--p:${next.theme.primary};--a:${next.theme.accent}` },
    h('span', { class: 'lc-next-art', style: { backgroundImage: `url("${img(mapKey(next.id))}")`, filter: chapterArt(next.id).filter } }),
    h('img', { class: 'lc-next-foe', src: img(enemyArtKey(next.bossEnemyId)), alt: '' }),
    h('span', { class: 'lc-next-txt' }, h('small', null, 'The fog lifts'), h('b', { class: 'display' }, next.region), h('em', null, next.boss))) : null;
  const cta = button(next ? 'Onward' : 'Back to the map', 'gold big wide glow', go);
  const foot = h('div', { class: 'lc-foot' }, nx, cta);
  const el = h('div', { class: 'lc', 'data-chapter': ch, 'aria-label': `${meta.region} is free. ${stars} of 24 stars. ${next ? `Next: ${next.region}.` : ''}` },
    h('div', { class: 'lc-cam' }, dark, lit, ring), h('div', { class: 'lc-veil', 'aria-hidden': 'true' }), motes(ch, 14), foe, crown, h('div', { class: 'lc-low' }, head, piece, foot));

  let played = false;
  const play = () => {
    if (played) return; played = true;
    if (reduced) { el.classList.add('freed', 'still'); sfx('fanfare'); return; }
    const T = (ms: number, f: () => void) => window.setTimeout(() => { if (!gone) f(); }, ms);
    void anim(el.querySelector('.lc-cam')!, [{ transform: 'scale(1.6)' }, { transform: 'scale(1.46)', offset: 0.3 }, { transform: 'none' }], { duration: 2600, easing: 'cubic-bezier(.5,0,.15,1)', fill: 'backwards' });
    void anim(foe, [{ opacity: 0, transform: 'scale(1.3)' }, { opacity: 1, transform: 'none' }], { duration: 420, easing: EASE.std, fill: 'backwards' });
    [crown, head, piece, foot].forEach((e) => { e.style.opacity = '0'; });
    T(620, () => { foe.classList.add('crack'); sfx('armorBreak'); buzz([20, 30, 50]); });
    T(980, () => {
      sfx('fanfare');
      el.classList.add('freed');
      void anim(lit, [{ clipPath: 'circle(0% at 62% 26%)' }, { clipPath: 'circle(135% at 62% 26%)' }], { duration: 1500, easing: 'cubic-bezier(.4,0,.3,1)', fill: 'backwards' });
      void anim(ring, [{ opacity: 0.95, transform: 'scale(.05)' }, { opacity: 0, transform: 'scale(1)' }], { duration: 1500, easing: 'cubic-bezier(.4,0,.3,1)' });
      void anim(foe, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(26px) scale(.9)' }], { duration: 520, easing: 'ease-in', fill: 'forwards' });
    });
    T(1500, () => { head.style.opacity = ''; motion(head, [{ opacity: 0, transform: 'translateY(-14px) scale(1.12)' }, { opacity: 1, transform: 'none' }], { duration: 480, easing: EASE.spring }); vo('ann_victory'); });
    T(2050, () => { piece.style.opacity = ''; motion(piece, [{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }], { duration: 360 }); crown.style.opacity = ''; motion(crown, [{ opacity: 0, transform: 'translateY(-16px) scale(.9)' }, { opacity: 1, transform: 'none' }], { duration: 320 }); T(260, () => { crown.classList.add('land'); sfx('latch'); buzz(18); }); });
    T(2700, () => { foot.style.opacity = ''; motion(foot, [{ opacity: 0, transform: 'translateY(40px)' }, { opacity: 1, transform: 'none' }], { duration: 460, easing: EASE.std }); sfx('whoosh'); });
  };
  return { el, onShow: () => { playMusic('home'); requestAnimationFrame(play); }, onBack: () => { go(); return true; } };
});

// ---------------------------------------------------------------- Journal: Story
function sceneCard(s: StoryScene, fresh: boolean): HTMLElement {
  const foe = CHAPTERS[s.chapter - 1].bossEnemyId;
  const art = s.joins ? heroPortrait(s.joins, undefined, 56) : s.kind === 'open' || s.kind === 'start' ? h('span', { class: 'fp sj-land', style: { backgroundImage: `url("${img(mapKey(s.chapter))}")`, filter: chapterArt(s.chapter).filter } }) : foePortrait(foe, 56);
  const b = h('button', { class: 'sj-row' + (fresh ? ' fresh' : ''), type: 'button', 'aria-label': `Replay ${s.title}` },
    h('span', { class: 'sj-art' }, art), h('span', { class: 'sj-txt' }, h('b', null, s.title), h('small', null, s.lines[0].text)), h('span', { class: 'sj-play', 'aria-hidden': 'true' }, h('i')));
  b.addEventListener('click', () => { sfx('tap'); buzz(8); app.push('story', { scene: s.id, replay: true }); });
  return b;
}
function storyView(): HTMLElement[] {
  catchUp();
  const save = store.save, seen = seenScenes(save);
  const freed = CHAPTERS.filter((c) => isMissionCleared(save, `c${c.id}m8`)).length;
  const next = SCENES.find((s) => !sceneSeen(save, s.id));
  const out: HTMLElement[] = [h('div', { class: 'sj-crown' }, h('span', { html: crownArt(Math.min(10, freed)) }),
    h('span', { class: 'sj-crown-t' }, h('small', null, 'The broken crown'), h('b', { class: 'display' }, `${Math.min(10, freed)} of 10 pieces`),
      next && sceneReachable(save, next) ? h('em', null, `Next scene: ${next.kind === 'boss' || next.kind === 'end' ? `${next.chapter}-8 ${CHAPTERS[next.chapter - 1].boss}` : `${next.chapter}-1 ${getMission(`c${next.chapter}m1`)!.name}`}`) : next ? null : h('em', null, 'The whole story is yours.')))];
  if (!seen.length) out.push(h('p', { class: 'sj-none' }, 'Scenes you have seen can be replayed here.'));
  for (const c of CHAPTERS) {
    const list = seen.filter((s) => s.chapter === c.id);
    if (!list.length) continue;
    out.push(h('section', { class: 'sj-ch' }, h('h2', { class: 'jr-h' }, `${c.id}. ${c.region}`), h('div', { class: 'sj-list' }, ...list.map((s) => sceneCard(s, false)))));
  }
  return out;
}
registerJournalTab({ id: 'story', label: 'Story', order: 25, view: storyView });

