/**
 * Story scenes: a voiced two-hander on a blurred chapter backdrop. Large half-body portraits slide in, the speaker comes
 * forward, the line types on in step with its recording.
 *
 * Controls: tap = finish the line, tap again = next. Skip (button, or press and hold anywhere) ends the scene; Back skips too.
 * The opening keeps going by itself (under 20 seconds in all). Reduced motion shows whole lines and only fades.
 *
 * The player is a routed screen ('story', params: { scene, next?, nextParams?, replay? }). When it is done it files the
 * scene as seen and replaces itself with `next`, or steps back when it was opened from the Journal.
 */
import { h, svg, anim } from './dom';
import { register, app } from '../app/app';
import { store } from '../app/store';
import { img } from '../game/assets';
import { sfx, buzz, playMusic, vo, voStop, voWarm, unlockAudio } from '../game/audio';
import { ICONS } from './icons';
import { button } from './components';
import { DUR, EASE, motion } from './motion';
import { bust, foeFace, foePortrait, heroBody, heroFace } from './portraits';
import { enemyArtKey } from './components';
import { enemyTint } from '../core/content/enemies';
import { CHAPTERS, chapterArt } from '../core/content/campaign';
import { getHero } from '../core/content/items';
import { getScene, isHeroSpeaker, sceneFlag, speakerPlate, type SpeakerId, type StoryLine, type StoryScene } from '../core/content/story';
import { REGION_FX } from './screens/map_art';
import './css/dialogue.css';

/** Hold this long anywhere to skip the scene. */
const HOLD_MS = 650;

type Side = 'l' | 'r';
interface Actor { el: HTMLElement; side: Side; id: SpeakerId }

/** Drifting motes of the chapter over the backdrop (CSS only). */
export function motes(chapter: number, n = 12): HTMLElement {
  const f = REGION_FX[chapter - 1] ?? REGION_FX[0];
  const box = h('div', { class: `dl-motes m-${f.kind}`, 'aria-hidden': 'true', style: `--fx:${f.color}` });
  for (let i = 0; i < n; i++) {
    const r = (k: number) => { const v = Math.sin((i + 1) * 12.9898 + chapter * 78.233 + k * 37.719) * 43758.5453; return v - Math.floor(v); };
    box.append(h('i', { style: { left: `${Math.round(r(1) * 100)}%`, top: `${Math.round(r(4) * 100)}%`, animationDuration: `${(8 + r(2) * 9).toFixed(1)}s`, animationDelay: `${(-r(3) * 15).toFixed(1)}s`, scale: String((0.5 + r(5)).toFixed(2)) } }));
  }
  return box;
}

/** Blurred battle backdrop of a chapter with its colour wash. */
export function chapterBackdrop(chapter: number): HTMLElement {
  const meta = CHAPTERS[chapter - 1], a = chapterArt(chapter);
  const key = img(`bg_battle_c${a.chapter}`) ? `bg_battle_c${a.chapter}` : 'bg_battle_c1';
  return h('div', { class: 'dl-bg', 'aria-hidden': 'true', style: `--p:${meta.theme.primary};--a:${meta.theme.accent}` }, h('img', { src: img(key), alt: '' }), h('i', { class: 'dl-wash' }));
}

type SceneEl = HTMLElement & { _skip?: () => void; _drop?: () => void };
function playScene(scene: StoryScene, opts: { replay: boolean; onDone: () => void }): HTMLElement {
  const reduced = store.reduced;
  const isOpening = scene.kind === 'open';
  const auto = isOpening;
  let idx = -1, typing = false, done = false, started = false;
  let typeTimer = 0, autoTimer = 0;
  const timers: number[] = [];
  const later = (ms: number, f: () => void) => { timers.push(window.setTimeout(() => { if (!done) f(); }, ms)); };

  const el = h('div', { class: `dl k-${scene.kind}`, 'data-scene': scene.id });
  const stage = h('div', { class: 'dl-stage', 'aria-hidden': 'true' });
  const flash = h('div', { class: 'dl-flash', 'aria-hidden': 'true' });
  const name = h('b', { class: 'display' });
  const role = h('small');
  const plate = h('div', { class: 'dl-plate' }, name, role);
  const said = h('span', { class: 'dl-said' });
  const rest = h('span', { class: 'dl-rest', 'aria-hidden': 'true' });
  const text = h('p', { class: 'dl-text' }, said, rest);
  const caret = h('i', { class: 'dl-next', 'aria-hidden': 'true' });
  const pips = h('span', { class: 'dl-pips', 'aria-hidden': 'true' }, ...scene.lines.map(() => h('i')));
  const box = h('div', { class: 'dl-box' }, plate, text, h('div', { class: 'dl-foot' }, pips, caret));
  const live = h('div', { class: 'sr-only', 'aria-live': 'polite' });
  const skipBtn = h('button', { class: 'dl-btn dl-skip', type: 'button', 'aria-label': 'Skip this scene' }, h('span', null, 'Skip'), svg(ICONS.back, 'ico'), h('i', { class: 'dl-hold', 'aria-hidden': 'true' }));
  const bar = h('div', { class: 'dl-top' }, h('span', { class: 'dl-where' }, isOpening ? 'Ironvale' : CHAPTERS[scene.chapter - 1].region), skipBtn);
  el.append(chapterBackdrop(scene.chapter), motes(scene.chapter), stage, h('div', { class: 'dl-shade', 'aria-hidden': 'true' }), flash, bar, box, live);

  const finish = () => {
    if (done) return;
    done = true;
    timers.forEach(clearTimeout); clearTimeout(typeTimer); clearTimeout(autoTimer); clearInterval(typeTimer);
    voStop();
    if (!store.save.flags[sceneFlag(scene.id)]) store.setFlag(sceneFlag(scene.id));
    opts.onDone();
  };

  // ---------------------------------------------------------------- portraits
  const actors = new Map<SpeakerId, Actor>();
  const slots: Partial<Record<Side, Actor>> = {};
  const heroesHere = [...new Set(scene.lines.map((l) => l.speaker).filter(isHeroSpeaker))];
  const sideOf = (id: SpeakerId): Side => {
    if (!isHeroSpeaker(id)) return 'r';
    if (id === 'garrick') return 'l';
    if (scene.lines.some((l) => !isHeroSpeaker(l.speaker)) && !heroesHere.includes('garrick')) return 'l';
    return heroesHere.includes('garrick') ? 'r' : heroesHere.indexOf(id) === 0 ? 'l' : 'r';
  };
  const build = (id: SpeakerId): Actor => {
    const side = sideOf(id), W = stage.clientWidth || 390, H = stage.clientHeight || 560;
    const foe = !isHeroSpeaker(id);
    const boss = foe && CHAPTERS.some((c) => c.bossEnemyId === id);
    const base = Math.min(W * 0.4, H * 0.27);
    const face = foe ? foeFace(id) : heroFace(id);
    const key = foe ? enemyArtKey(id) : heroBody(id, id === 'garrick' && store.save.loadout.hero === 'garrick' ? store.save.loadout.skin : undefined);
    // heroes look right: on the right-hand side they are mirrored so the two always face each other
    const flip = !foe && side === 'r';
    const bw = base * (boss ? 1.16 : foe ? 0.96 : 1);
    const x = side === 'l' ? W * 0.36 : W * (boss ? 0.58 : 0.64);
    const im = bust(key, face, bw, flip ? W - x : x, H * (boss ? 0.36 : 0.35));
    const tint = foe ? enemyTint(id) : '';
    if (tint) im.style.filter = tint;
    const el2 = h('div', { class: `dl-actor s-${side}${foe ? ' foe' : ''}${boss ? ' boss' : ''}` }, h('div', { class: 'dl-pose' + (flip ? ' flip' : '') }, h('div', { class: 'dl-breathe' }, im)));
    return { el: el2, side, id };
  };
  const enter = (id: SpeakerId) => {
    let a = actors.get(id);
    if (!a) { a = build(id); actors.set(id, a); }
    const cur = slots[a.side];
    if (cur !== a) {
      if (cur) { const old = cur.el; const m = motion(old, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: `translateX(${a.side === 'l' ? -40 : 40}%)` }], { duration: DUR.page, easing: EASE.exit, fill: 'forwards' }); if (m) m.onfinish = () => { old.remove(); m.cancel(); }; else old.remove(); }
      stage.append(a.el); slots[a.side] = a;
      const boss = a.el.classList.contains('boss');
      motion(a.el, [{ opacity: 0, transform: `translateX(${a.side === 'l' ? -46 : 46}%) scale(${boss ? 1.12 : 1})` }, { opacity: 1, transform: 'none' }], { duration: boss ? 620 : 460, easing: EASE.std });
      if (boss) {
        sfx('phase'); buzz(40);
        if (!reduced && store.save.settings.flash !== false) void anim(flash, [{ opacity: 0.5 }, { opacity: 0 }], { duration: 420, easing: 'ease-out' });
        motion(el, [{ translate: '0 0' }, { translate: '-5px 3px' }, { translate: '4px -3px' }, { translate: '-2px 1px' }, { translate: '0 0' }], { duration: 360, delay: 120, skipReduced: true });
      } else sfx('whoosh');
    }
    for (const s of Object.values(slots)) if (s) { s.el.classList.toggle('on', s === a); s.el.style.zIndex = s === a ? '2' : '1'; }
  };

  // ---------------------------------------------------------------- lines
  const settle = (l: StoryLine, ms: number) => {
    typing = false;
    box.classList.add('ready');
    if (auto) autoTimer = window.setTimeout(next, ms);
  };
  const say = (l: StoryLine) => {
    const p = speakerPlate(l.speaker);
    const newSpeaker = idx === 0 || scene.lines[idx - 1].speaker !== l.speaker;
    enter(l.speaker);
    box.classList.remove('ready');
    box.classList.toggle('foe', p.foe); box.classList.toggle('s-r', sideOf(l.speaker) === 'r');
    name.textContent = p.name; role.textContent = p.role;
    if (newSpeaker) motion(plate, [{ opacity: 0, transform: `translateX(${sideOf(l.speaker) === 'r' ? 18 : -18}px)` }, { opacity: 1, transform: 'none' }], { duration: DUR.page });
    [...pips.children].forEach((c, i) => c.classList.toggle('on', i <= idx));
    live.textContent = `${p.name}: ${l.text}`;
    const secs = vo(l.id, { interrupt: true, always: true });
    const chars = [...l.text];
    const read = Math.max(secs * 1000, 700 + chars.length * 46);
    if (reduced) { said.textContent = l.text; rest.textContent = ''; settle(l, read + 900); return; }
    typing = true;
    said.textContent = ''; rest.textContent = l.text;
    const per = secs > 0 ? Math.max(16, Math.min(60, (secs * 1000 * 0.88) / chars.length)) : 26;
    const t0 = performance.now(), tone = [...l.speaker].reduce((n, c) => n + c.charCodeAt(0), 0);
    let blipAt = 0;
    typeTimer = window.setInterval(() => {
      const n = Math.min(chars.length, Math.floor((performance.now() - t0) / per));
      if (secs <= 0 && n >= blipAt && n < chars.length && chars[n] !== ' ') { blipAt = n + 3; sfx('dialogueBlip', { n: tone }); }   // no recording: the letters talk
      said.textContent = chars.slice(0, n).join(''); rest.textContent = chars.slice(n).join('');
      if (n >= chars.length) { clearInterval(typeTimer); settle(l, isOpening ? Math.max(240, read - chars.length * per + 240) : 0); }
    }, 32);
  };
  const complete = () => {
    clearInterval(typeTimer);
    const l = scene.lines[idx];
    said.textContent = l.text; rest.textContent = '';
    settle(l, 1500);
  };
  const next = () => {
    clearTimeout(autoTimer);
    if (done) return;
    idx++;
    if (idx < scene.lines.length) { say(scene.lines[idx]); return; }
    if (scene.joins) { joinCard(); return; }
    finish();
  };

  /** "Bast joins": the new hero alone on the stage, name and signature move, one button. */
  let joined = false;
  const joinCard = () => {
    if (joined) { finish(); return; }
    joined = true;
    const id = scene.joins!, hero = getHero(id);
    voStop();
    el.classList.add('joining');
    const W = stage.clientWidth || 390, H = el.clientHeight || 700;
    stage.replaceChildren();
    const im = bust(heroBody(id), heroFace(id), Math.min(W * 0.4, H * 0.19), W * 0.5, H * 0.27);
    const who = h('div', { class: 'dl-actor on join' }, h('div', { class: 'dl-pose' }, h('div', { class: 'dl-breathe' }, im)));
    stage.append(h('div', { class: 'dl-rays', 'aria-hidden': 'true' }), who);
    const card = h('div', { class: 'dl-join' },
      h('small', { class: 'dl-join-k' }, 'New hero'), h('b', { class: 'display' }, hero?.name ?? id),
      h('p', null, hero ? `${hero.ability.name}. ` : '', h('span', null, hero?.ability.description.replace(/ ?\d+-turn cooldown\.$/, '') ?? '')),
      button('Continue', 'gold big wide glow', () => finish()));
    el.append(card);
    sfx('fanfare'); buzz([20, 40, 60]); later(420, () => vo(`${id}_select`, { interrupt: true }));
    motion(who, [{ opacity: 0, transform: 'translateY(6%) scale(1.12)' }, { opacity: 1, transform: 'none' }], { duration: 560, easing: EASE.std });
    motion(card, [{ opacity: 0, transform: 'translateY(24px)' }, { opacity: 1, transform: 'none' }], { duration: 420, delay: 180, fill: 'backwards' });
  };

  // ---------------------------------------------------------------- input
  const advance = () => { if (!started || joined) return; sfx('tick'); if (typing) complete(); else next(); };
  let holdT = 0, held = false, downAt: [number, number] | null = null;
  const endHold = () => { clearTimeout(holdT); el.classList.remove('holding'); };
  el.addEventListener('pointerdown', (e) => {
    unlockAudio();
    if ((e.target as Element).closest('button')) return;
    held = false; downAt = [e.clientX, e.clientY];
    if (joined) return;
    el.classList.add('holding');
    holdT = window.setTimeout(() => { held = true; endHold(); buzz(20); sfx('whoosh'); skip(); }, HOLD_MS);
  });
  el.addEventListener('pointermove', (e) => { if (downAt && Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 24) endHold(); });
  for (const t of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(t, () => { downAt = null; endHold(); });
  el.addEventListener('click', (e) => { if (held || (e.target as Element).closest('button')) return; advance(); });
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  /** Skipping never costs the player the news that someone joined. */
  const skip = () => { if (done) return; clearInterval(typeTimer); clearTimeout(autoTimer); typing = false; voStop(); if (scene.joins && !joined && !opts.replay) { idx = scene.lines.length; joinCard(); } else finish(); };
  skipBtn.addEventListener('click', () => { sfx('tap'); buzz(8); skip(); });
  const onKey = (e: KeyboardEvent) => { if (!el.isConnected) { document.removeEventListener('keydown', onKey); return; } if ((e.key === 'Enter' || e.key === ' ') && !(e.target as Element)?.closest?.('button')) { e.preventDefault(); advance(); } };
  document.addEventListener('keydown', onKey);
  (el as SceneEl)._skip = skip;
  // left from outside (a tab, a reset): the timers and the voice stop here and never navigate
  (el as SceneEl)._drop = () => { if (done) return; done = true; timers.forEach(clearTimeout); clearTimeout(typeTimer); clearInterval(typeTimer); clearTimeout(autoTimer); clearTimeout(holdT); voStop(); };

  // ---------------------------------------------------------------- opening beat: letterbox, then a title card for a new land
  const begin = () => { if (started || done) return; started = true; el.classList.add('live'); next(); };
  voWarm(scene.lines.map((l) => l.id));
  requestAnimationFrame(() => {
    if (scene.kind === 'start' && !reduced) {
      const c = CHAPTERS[scene.chapter - 1];
      const card = h('div', { class: 'dl-title', 'aria-hidden': 'true' }, h('small', null, `Chapter ${c.id}`), h('b', { class: 'display' }, c.region), h('i'));
      el.append(card);
      sfx('reveal');
      void anim(card, [{ opacity: 0, transform: 'scale(.94)' }, { opacity: 1, transform: 'none', offset: 0.22 }, { opacity: 1, transform: 'none', offset: 0.78 }, { opacity: 0, transform: 'scale(1.03)' }], { duration: 1500, easing: 'ease-out' }).then(() => { card.remove(); begin(); });
      card.addEventListener('click', () => { card.remove(); begin(); });
    } else later(reduced ? 0 : 260, begin);
  });
  return el;
}

register('story', (params) => {
  const scene = getScene(String(params?.scene ?? ''));
  const next = params?.next ? String(params.next) : '';
  const replay = !!params?.replay;
  const leave = () => {
    try {
      if (next) app.replace(next, params?.nextParams as Record<string, unknown> | undefined);
      else if (app.stack.length > 1) app.back(); else app.reset('campaign');
    } catch (e) { console.warn('[story]', e); document.querySelectorAll('.dl').forEach((x) => x.closest('.screen')?.remove()); app.reset('home'); }
  };
  if (!scene) { const stub = h('div', { class: 'dl' }); return { el: stub, onShow: () => { window.setTimeout(leave, 0); } }; }
  let over = false;
  const done = () => { if (over) return; over = true; leave(); };
  let el: SceneEl;
  // whatever goes wrong here, the road stays open: the scene counts as seen and the game goes on
  try { el = playScene(scene, { replay, onDone: done }); } catch (e) {
    console.warn('[story]', e);
    store.setFlag(sceneFlag(scene.id));
    return { el: h('div', { class: 'dl' }), onShow: () => { window.setTimeout(done, 0); } };
  }
  const guard = window.setTimeout(() => { if (!over && el.isConnected && !el.classList.contains('live')) done(); }, 6000);
  return {
    el,
    onShow: () => playMusic(scene.kind === 'boss' ? 'elite' : 'home'),
    onBack: () => { if (over) return false; el._skip?.(); return true; },
    onDestroy: () => { over = true; clearTimeout(guard); el._drop?.(); },
  };
});

export { foePortrait };
