/**
 * Startup + Title (Frostforge).
 *
 * Boot: the inline splash (index.html: frost crest, ice wordmark, real step progress: code, fonts, then the byte-weighted art decode
 * below) stays up while the core art decodes, then fades out over the title (about 0.34 s).
 *
 * The scene is a midnight-steel night over the ruins: an aurora breathes across the sky, moonlight falls from the upper right, snow
 * drifts, forge embers rise off the plateau and frost mist rolls low. The hero stands in a cold spotlight with a glacier rim light.
 *
 * First launch: a ~3.4 s cinematic, played once (introSeen flag):
 *   0.00-3.0  camera dolly: four depth layers settle with different parallax, a slow truck and a handheld drift
 *   0.00-3.4  moonbeams swing in, the aurora wakes, snow and embers drift, banners ripple (canvas cloth), frost mist clears
 *   0.20-1.60 the hero, a rim-lit silhouette, strides out of the frost haze into the spotlight and colours in
 *   1.45-2.00 letterbox bars lift off (before the logo lands, so nothing crosses it); a glint builds where the logo will land
 *   1.45      ice shards fly in from the edges of the screen and converge on the logo's mark
 *   1.85      LOGO FORGE-IN (lands at 2.02 with the shards): scale-down hit, glacier flash, frost shockwave, glacier + ember spark burst,
 *             camera shake, drone + anvil/bell + shimmer
 *   2.0-2.8   ice shine pass; tagline; weapon glint
 *   2.65-3.4  Play rises (interactive from 2.65 s) with its context line; level badge, Save code, Settings and version fade up
 *   Frostforge beats on top of that: from the first frame an aurora band sweeps across the sky (no near-black opening); as the logo
 *   lands, frost crystallises over the lettering and thaws back to steel; then an ember spark rises off the forge-lit plateau and
 *   lights the diamond under the mark.
 * Tap skips (a crossfade of ~240 ms); a small "Tap to skip" hint sits low. While audio is locked (and not muted) a small speaker icon in
 * the top corner offers sound: the first tap only switches the sound on (the sting plays), the next tap skips.
 *
 * Returning launch: a ~1.5 s version (camera push, one small logo landing with a soft bell and sparks, a shine pass); Play is interactive
 * about 0.15 s after the art is ready. Reduced motion: the composed frame with an opacity crossfade. Later title visits in a session: fade only.
 *
 * Menu: Play / Continue / Resume fight, with a line saying what it will open (chapter + mission, or the fight in progress, which Resume
 * enters in one tap). Quiet row: Warden level badge (dot + "N to claim" when rewards wait; opens the Warden path), Save code, Settings, version.
 * The synthesized sting is scheduled against the audio clock so its hit lands on the slam frame when audio is already running.
 * Play leaves through a gate-open push-in and a capped light flood into Home (softer with Screen flash off, none with Reduced motion).
 * Everything animated is transform/opacity. Open the page with ?intro to replay the first-launch cinematic.
 */
import { h, anim, svg } from '../dom';
import { ICONS } from '../icons';
import { register, app } from '../../app/app';
import { store } from '../../app/store';
import { img, has, preloadAllInBackground } from '../../game/assets';
import { buildRig, bodyKey, weaponRig } from '../rig';
import { button, iconBtn, openSettings } from '../components';
import { getWeapon } from '../../core/content/items';
import { highestUnlockedChapter, getMission } from '../../core/content/campaign';
import { homeMission } from '../../core/progression';
import { levelStatus } from '../../core/level';
import { activeRun, fightTitle } from '../../core/run';
import { levelBadge } from '../levelup';
import { openSaveCode } from '../save_ui';
import { sfx, unlockAudio, playMusic, audioUnlocked, playIntroSting, cancelSting } from '../../game/audio';
import { createFx, type TitleFx } from './title_fx';
import { version } from '../../../package.json';
import processed from '../../../art/processed.json';

const BYTES = processed as Record<string, { bytes: number }>;
/** Painted frame shared by the three vista layers. */
const FRAME_W = 752, FRAME_H = 1344;
/** Where a figure's feet rest on the plateau, as a fraction of the frame height. */
export const PLATEAU_Y = 0.718;
const INTRO_FLAG = 'introSeen';
/** Key art: Sable, the Rimeguard, stands a step behind the player's hero (unless the player's hero is Sable herself). */
const COMPANION = { hero: 'sable', skin: 'sable_rimeguard', weapon: 'dawnspike' } as const;
const TAGLINE = 'Place. Strike. Conquer.';

/** Intro timeline (ms from the start of the sequence). */
const T = { walk: 200, walkLen: 1400, dolly: 3000, slam: 1850, slamLen: 560, bars: 1450, barsLen: 560, tag: 2250, glint: 2550, cta: 2650, done: 3400 };
/** Returning players: a ~1.6 s version (camera push, one small logo landing, Continue interactive almost at once). */
const M = { slam: 200, slamLen: 480, cta: 120, done: 1500, dolly: 1400 };
/** The logo lands at this fraction of its slam animation (keyframe offset below); the audio hit and the flash share this moment. */
const LAND = 0.3;
const IMPACT = T.slam + T.slamLen * LAND;
/** Skip: how long the camera, hero and logo take to reach the composed pose. */
const SKIP_MS = 240;
/** Handheld drift (px, px, deg) the camera passes through; amplitude fades out with the dolly. */
const HAND: Array<[number, number, number]> = [[0, 0, 0], [-3.4, 2.4, -0.2], [2.8, -2, 0.17], [-2.2, 2.6, -0.12], [3, -1.2, 0.2], [-1.6, 1.6, -0.1], [1, -0.8, 0.05], [0, 0, 0]];

/** Set once a title has shown its first frame in this page session (later visits never replay). */
let shownThisSession = false;

export interface Vista {
  el: HTMLElement;
  sky: HTMLElement; ruins: HTMLElement; fore: HTMLElement; heroSlot: HTMLElement;
  /** Fit the frame. With `footY` (px from the top of the screen) the plateau is lifted to meet it. */
  layout: (footY?: number) => { fw: number; fh: number; left: number; top: number };
  placeHero: (heightFrac: number, maxHeight?: number) => HTMLElement | null;
  /** Re-request layer images (after a failed load was retried). */
  refresh: () => void;
  hero: HTMLElement | null;
}

/** Sky, ruins, hero slot and foreground layered at the same size (cover-fit, anchored bottom-centre). */
export function vista(opts: { motes?: boolean } = {}): Vista {
  const layered = has('title_sky') && has('title_ruins') && has('title_fore');
  const el = h('div', { class: 'vista', 'aria-hidden': 'true' });
  const frame = h('div', { class: 'vista-frame' });
  const layer = (cls: string, key: string) => {
    if (!key) return h('div', { class: 'vl ' + cls });
    const im = h('img', { src: img(key), alt: '', draggable: 'false' });
    im.addEventListener('error', () => { im.style.visibility = 'hidden'; });
    im.addEventListener('load', () => { im.style.visibility = ''; });
    return h('div', { class: 'vl ' + cls }, im);
  };
  const sky = layer('vl-sky', layered ? 'title_sky' : 'bg_title');
  const ruins = layer('vl-ruins', layered ? 'title_ruins' : '');
  const heroSlot = h('div', { class: 'vl vl-hero' });
  const fore = layer('vl-fore', layered ? 'title_fore' : '');
  frame.append(sky, ruins, heroSlot, fore);
  el.appendChild(frame);
  if (opts.motes) {
    const motes = h('div', { class: 'motes' });
    for (let i = 0; i < 9; i++) {
      motes.appendChild(h('i', { style: { left: `${8 + ((i * 37) % 86)}%`, top: `${40 + ((i * 23) % 30)}%`, animationDelay: `${-i * 1.7}s`, animationDuration: `${9 + (i % 4) * 2.5}s` } }));
    }
    el.appendChild(motes);
  }
  let box = { fw: 0, fh: 0, left: 0, top: 0 };
  const v: Vista = {
    el, sky, ruins, fore, heroSlot, hero: null,
    refresh: () => el.querySelectorAll<HTMLImageElement>('.vl > img').forEach((im) => { const src = im.src; im.removeAttribute('src'); im.src = src; }),
    layout: (footY) => {
      const W = el.clientWidth || el.parentElement?.clientWidth || 390;
      const H = el.clientHeight || el.parentElement?.clientHeight || 844;
      let scale = Math.max(W / FRAME_W, H / FRAME_H);
      if (footY !== undefined) scale = Math.max(scale, footY / (PLATEAU_Y * FRAME_H));
      const fw = FRAME_W * scale, fh = FRAME_H * scale;
      const left = (W - fw) / 2;
      const top = footY !== undefined ? footY - PLATEAU_Y * fh : H - fh;
      Object.assign(frame.style, { width: `${fw}px`, height: `${fh}px`, left: `${left}px`, top: `${top}px` });
      box = { fw, fh, left, top };
      return box;
    },
    placeHero: (heightFrac, maxHeight) => {
      const lo = store.save.loadout;
      if (!box.fh) return null;
      const hh = Math.min(box.fh * heightFrac, maxHeight ?? Infinity);
      v.hero?.remove();
      const rig = buildRig({ hero: lo.hero, skin: lo.skin, weapon: lo.weapon, family: getWeapon(lo.weapon)?.family, pose: 'idle', height: hh, breathe: true });
      const rw = parseFloat(rig.style.width), rh = parseFloat(rig.style.height);
      Object.assign(rig.style, { left: `${box.fw * 0.5 - rw / 2}px`, top: `${box.fh * PLATEAU_Y - rh}px` });
      heroSlot.appendChild(rig);
      v.hero = rig;
      return rig;
    },
  };
  return v;
}

/** Keys the title needs before it can be shown composed. */
function coreKeys(): string[] {
  const lo = store.save.loadout;
  const wr = weaponRig(lo.weapon, getWeapon(lo.weapon)?.family);
  const keys = ['title_sky', 'title_ruins', 'title_fore', 'logo', bodyKey(lo.hero, lo.skin, 'idle'), wr.key];
  if (lo.hero !== COMPANION.hero) keys.push(weaponRig(COMPANION.weapon).key);
  if (wr.off) keys.push(wr.off.key);
  if (!has('title_sky')) keys.push('bg_title');
  return [...new Set(keys)].filter(has);
}

/** Loads images, reporting the fraction of bytes done; resolves with the keys that failed. */
function loadKeys(keys: string[], onProgress: (f: number) => void): Promise<string[]> {
  const total = keys.reduce((s, k) => s + (BYTES[k]?.bytes ?? 1), 0) || 1;
  let done = 0;
  const failed: string[] = [];
  return Promise.all(keys.map((k) => new Promise<void>((res) => {
    const im = new Image();
    im.decoding = 'async';
    const finish = (ok: boolean) => { if (!ok) failed.push(k); done += BYTES[k]?.bytes ?? 1; onProgress(done / total); res(); };
    im.onload = () => (im.decode ? im.decode().then(() => finish(true), () => finish(true)) : finish(true));
    im.onerror = () => finish(false);
    im.src = img(k);
  }))).then(() => failed);
}

interface BootHook { set?: (p: number) => void; done?: () => void }
const bootHook = (): BootHook | undefined => (window as unknown as { __ivBoot?: BootHook }).__ivBoot;
/** Fade the boot splash out (it removes itself); without the hook (tests, older shells) it is simply removed. */
function dismissBoot(): void {
  const b = bootHook();
  if (b?.done) b.done(); else document.getElementById('boot')?.remove();
}

/** Footsteps toward camera: a decelerating approach with a bob and a small sway per step. */
function walkFrames(): Keyframe[] {
  const N = 40, steps = 5, out: Keyframe[] = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N, p = 1 - Math.pow(1 - t, 1.55);
    const wave = Math.sin(t * steps * Math.PI);
    const bob = Math.abs(wave) * 8 * (1 - t * 0.7);
    out.push({
      transform: `translate(${(-18 * (1 - p)).toFixed(2)}%, calc(${(-3.6 * (1 - p)).toFixed(2)}% - ${bob.toFixed(2)}px)) rotate(${(wave * 1.9 * (1 - t * 0.6)).toFixed(2)}deg) scale(${(0.7 + 0.3 * p).toFixed(3)})`,
      offset: t, easing: 'linear',
    });
  }
  return out;
}

register('title', () => {
  const el = h('div', { class: 'title-screen' });
  const v = vista();
  const reduced = store.reduced;

  // ---- world: the shot itself (shakes, pushes in on Play) ----
  const spot = h('div', { class: 'ti-spot', 'aria-hidden': 'true' }, h('div', { class: 'ti-spot-pulse' }));
  const mist = h('div', { class: 'ti-mist', 'aria-hidden': 'true' });
  v.heroSlot.appendChild(spot);
  const raysA = h('div', { class: 'ti-ray a' }), raysB = h('div', { class: 'ti-ray b' });
  const rays = h('div', { class: 'ti-rays', 'aria-hidden': 'true' }, raysA, raysB);
  const canvas = h('canvas', { class: 'ti-fx', 'aria-hidden': 'true' });
  const sun = h('div', { class: 'ti-sun' });
  const vig = h('div', { class: 'ti-vig' });
  const flash = h('div', { class: 'ti-flash' });
  const dim = h('div', { class: 'ti-dim' });
  const world = h('div', { class: 'ti-world' }, v.el, sun, rays, ...(reduced ? [] : [canvas]), vig, flash, dim);
  // aurora: two soft ribbons between the sky and the ruins (static in the dolly, so it reads as the farthest layer)
  const aurora = h('div', { class: 'vl ti-aurora', 'aria-hidden': 'true' }, h('i', { class: 'a' }), h('i', { class: 'b' }));
  v.sky.after(aurora);
  const barTop = h('div', { class: 'ti-bar top', 'aria-hidden': 'true' });
  const barBot = h('div', { class: 'ti-bar bot', 'aria-hidden': 'true' });

  // ---- logo block ----
  // Frostforge beats: an aurora band sweeping the sky, frost crystallising over the logo, an ember spark lighting the diamond
  const auroraSweep = h('div', { class: 'ti-aur-sweep', 'aria-hidden': 'true' }, h('i'));
  const frost = h('div', { class: 'ti-frost', 'aria-hidden': 'true' }, h('i'));
  const ember = h('div', { class: 'ti-ember', 'aria-hidden': 'true' });
  const diamond = h('div', { class: 'ti-diamond', 'aria-hidden': 'true' });
  const logoImg = h('img', { class: 'logo', src: img('logo'), alt: 'Ironvale' });
  const shineBar = h('i');
  const shine = h('div', { class: 'ti-shine', 'aria-hidden': 'true' }, shineBar);
  const logoSrc = img('logo');
  const ring = h('div', { class: 'ti-ring', 'aria-hidden': 'true' });
  const star = h('div', { class: 'ti-star', 'aria-hidden': 'true' });
  const glow = h('div', { class: 'ti-logo-glow', 'aria-hidden': 'true' });
  const frostLayer = h('div', { class: 'ti-frost-mask', 'aria-hidden': 'true' });
  if (logoSrc) for (const n of [shine, frostLayer]) { n.style.setProperty('-webkit-mask-image', `url("${logoSrc}")`); n.style.setProperty('mask-image', `url("${logoSrc}")`); }
  frostLayer.appendChild(frost);
  const logoBox = h('div', { class: 'ti-logo' }, glow, logoImg, frostLayer, shine, diamond, star, ring);
  const tag = h('p', { class: 'ti-tag' }, TAGLINE);
  const logo = h('div', { class: 'logo-wrap' }, logoBox, tag);

  // ---- loader (also the screen-reader progressbar; the visible bar is the boot splash) ----
  const bar = h('i');
  const pct = h('span', { class: 'num' }, '0%');
  const loading = h('div', { class: 'loading', role: 'progressbar', 'aria-label': 'Loading', 'aria-valuemin': '0', 'aria-valuemax': '100' },
    h('div', { class: 'ld-row' }, h('span', null, 'Loading'), pct), h('div', { class: 'ld-bar' }, bar));

  // First launch (nothing cleared, nothing in progress) says Play; Continue once there is a save; Resume fight when one is open.
  const hasProgress = () => !!store.save.activeEncounter || Object.values(store.save.progress ?? {}).some((p) => p?.cleared);
  const cont = button('Play', 'big continue', () => { if (ready) launch(); });
  const contSub = h('small', { class: 'ti-sub' });
  cont.append(contSub);
  const ctaGlow = h('div', { class: 'ti-cta-glow', 'aria-hidden': 'true' });
  const ctaRing = h('div', { class: 'ti-cta-ring', 'aria-hidden': 'true' });
  const ctaWrap = h('div', { class: 'ti-cta' }, ctaGlow, ctaRing, cont);
  const gear = iconBtn('gear', 'Settings', () => openSettings(), 'round settings');
  // quiet row under Play: the Warden level badge (with a dot when rewards wait), Save code, Settings
  const lvChip = h('button', { class: 'ti-lv', type: 'button' });
  lvChip.addEventListener('click', () => { unlockAudio(); sfx('tap'); if (ready) launch('level'); });
  const codeBtn = h('button', { class: 'ti-link', type: 'button' }, 'Save code');
  codeBtn.addEventListener('click', () => { unlockAudio(); sfx('tap'); openSaveCode('copy', () => undefined); });
  const row = h('div', { class: 'ti-row' }, lvChip, h('span', { class: 'ti-gap', 'aria-hidden': 'true' }), codeBtn, gear);
  const ver = h('span', { class: 'ti-ver', 'aria-hidden': 'true' }, `v${version}`);
  const dock = h('div', { class: 'ti-dock' }, ctaWrap, row, ver);
  const skip = h('button', { class: 'skip', type: 'button', 'aria-label': 'Skip intro' }, 'Tap to skip');
  // sound offer: a small corner icon while audio is locked (the first tap anywhere also switches it on)
  const soundBtn = h('button', { class: 'ti-sound', type: 'button', 'aria-label': 'Turn sound on' }, svg(ICONS.sound, 'ico'), h('i', { class: 'ti-sound-x', 'aria-hidden': 'true' }));
  soundBtn.hidden = true;
  // a small glint that builds where the logo is about to land
  const spark = h('div', { class: 'ti-spark', 'aria-hidden': 'true' });
  v.sky.after(auroraSweep);
  el.append(world, barTop, barBot, logo, spark, ember, loading, dock, skip, soundBtn);
  cont.disabled = true;
  skip.hidden = true;

  /** What Play will do, in words: first run, continue the campaign, or resume the fight in progress. */
  /** The Belfry fight in progress (its HUD title), or null. */
  const belfryFight = (): string | null => {
    try { const run = activeRun(store.save); return run && run.stage === 'fight' && run.combat ? fightTitle(run) : null; } catch { return null; }
  };
  const refreshMenu = () => {
    const s = store.save;
    const progress = hasProgress();
    const id = homeMission(s), m = getMission(id), ae = s.activeEncounter;
    const campaignFight = !!ae && !ae.practice && ae.missionId === id && !!m;
    // a Belfry fight in progress is resumed the same way (the campaign fight wins if both exist)
    const climb = !campaignFight ? belfryFight() : null;
    const resuming = campaignFight || !!climb;
    const label = cont.querySelector('span');
    if (label) label.textContent = resuming ? 'Resume fight' : progress ? 'Continue' : 'Play';
    cont.classList.toggle('long', resuming);
    cont.classList.toggle('resuming', resuming);
    const fight = campaignFight && m && m.encounters.length > 1 ? ` \u00b7 Fight ${ae!.encounterIndex + 1}/${m.encounters.length}` : '';
    contSub.replaceChildren(...(resuming ? [h('i', { class: 'ti-live', 'aria-hidden': 'true' })] : []),
      document.createTextNode(climb ? climb : m ? (resuming ? `${m.chapter}-${m.index} ${m.name}${fight}` : `Chapter ${m.chapter} \u00b7 ${m.chapter}-${m.index} ${m.name}`) : ''));
    if (climb) cont.setAttribute('aria-label', `Resume fight. In progress: ${climb}`);
    else cont.setAttribute('aria-label', `${label?.textContent ?? 'Play'}${m ? `. ${resuming ? 'Fight in progress' : 'Next'}: chapter ${m.chapter}, ${m.chapter}-${m.index} ${m.name}` : ''}`);
    row.classList.toggle('first', !progress);
    try {
      const st = levelStatus(s), n = st.claimable.length;
      lvChip.replaceChildren(levelBadge(st.level, { size: 30, cls: 'ti-lvb' }),
        h('span', { class: 'ti-lv-t' }, h('b', null, `Level ${st.level}`), h('em', null, n ? `Claim ${n}` : st.title)),
        ...(n ? [h('i', { class: 'ti-lv-dot', 'aria-hidden': 'true' })] : []));
      lvChip.setAttribute('aria-label', `Level ${st.level}, ${st.title}.${n ? ` ${n} reward${n > 1 ? 's' : ''} to claim.` : ''} Open the Warden path`);
      lvChip.classList.toggle('ready', n > 0);
    } catch { lvChip.replaceChildren(); /* a level surface never blocks the title */ }
    lvChip.hidden = codeBtn.hidden = !progress;
  };
  refreshMenu();

  let skippedEarly = false, ready = false, started = false, retried = false, mini = false, interactiveMarked = false, soundTapAt = -1e9;
  let gestured = false, playing = false, composed = false, slammed = false, stingPlayed = false, leaving = false, skipping = false;
  let seqAt = 0;
  const flashOn = () => store.save.settings.flash !== false;
  /** Animations whose end state the skip crossfade replaces (camera + hero walk), cancelled when a skip hands over. */
  const camAnims: Animation[] = [];
  const walkAnims: Animation[] = [];
  // Entry-level phones (<= 4 cores or <= 2 GB) get half the particles and fewer light layers.
  const nav = navigator as Navigator & { deviceMemory?: number };
  const lite = (nav.hardwareConcurrency || 8) <= 4 || (nav.deviceMemory ?? 4) <= 2;
  if (lite) el.classList.add('ti-lite');
  const fx: TitleFx | null = reduced ? null : createFx(canvas, world, lite);
  let glintTimer = 0;
  const timers: number[] = [];
  const later = (ms: number, f: () => void) => { timers.push(window.setTimeout(f, ms)); };
  const laterAt = (t: number, f: () => void) => later(Math.max(0, t - (performance.now() - seqAt)), f);

  const forceIntro = (() => { try { return new URLSearchParams(location.search).has('intro'); } catch { return false; } })();

  // The first touch anywhere is a gesture (audio may start from here on). While the cinematic plays it is also a skip.
  const landAt = () => seqAt + IMPACT;
  /** The first tap came while the sting was not yet scheduled (audio was locked): schedule it now if the landing is still ahead. */
  const lateSting = (tries: number) => {
    if (!playing || skipping || slammed || stingPlayed) return;
    if (landAt() - performance.now() < 320) return;     // too close: the slam's own hit covers it
    if (playIntroSting(landAt())) { stingPlayed = true; return; }
    if (tries > 0) later(60, () => lateSting(tries - 1));
  };
  /** "Tap for sound" only while audio is genuinely locked (and not muted); otherwise the plain skip hint. */
  const soundLocked = () => !store.muted && !gestured && !audioUnlocked();
  const setSkipLabel = () => {
    const needSound = soundLocked();
    if (soundBtn.hidden === needSound) {
      if (needSound) { soundBtn.hidden = false; if (!reduced) anim(soundBtn, [{ opacity: 0, transform: 'scale(.6)' }, { opacity: 1, transform: 'none' }], { duration: 320, delay: 500, easing: 'cubic-bezier(.2,.8,.25,1)', fill: 'backwards' }); }
      else if (reduced) soundBtn.hidden = true;
      else anim(soundBtn, [{ opacity: 1 }, { opacity: 0, transform: 'scale(.7)' }], { duration: 200, fill: 'forwards' }).then(() => { soundBtn.hidden = true; });
    }
  };
  const onPointer = (e?: Event) => {
    const first = !gestured, wasLocked = !audioUnlocked();
    if (first) { gestured = true; unlockAudio(); playMusic('title'); if (playing && !stingPlayed) lateSting(8); }
    setSkipLabel();
    // the sound icon only ever switches the sound on
    if (e && soundBtn.contains(e.target as Node)) { soundTapAt = performance.now(); return; }
    if (!playing || performance.now() - seqAt <= 300) return;
    // the very first tap on locked audio only switches the sound on while the logo is still to land; the next tap skips
    if (first && wasLocked && !skipping && !store.muted && landAt() - performance.now() > 450) { soundTapAt = performance.now(); return; }
    skipIntro();
  };
  const onKey = (e: KeyboardEvent) => { if (playing && performance.now() - seqAt > 300 && (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape')) { e.preventDefault(); skipIntro(); } };

  const showContinue = () => {
    if (!ready) return;
    cont.disabled = false;
    el.classList.add('can-continue');
    if (!interactiveMarked) { interactiveMarked = true; performance.mark('iv:title-interactive'); }
  };

  /** Where the logo's emblem sits (read from offsets, never a rect, so a mid-slam scale cannot skew it). */
  const logoCenter = () => ({ x: el.clientWidth / 2, y: logo.offsetTop + logoImg.offsetHeight * 0.46 });

  /** The moment the logo lands: flash, shockwave, sparks, shake, glow, shine. `lead` ms from now is when it lands (WAAPI delays carry the precision). */
  const slamFx = (lead: number, soft = false) => {
    if (slammed || reduced) return;
    slammed = true;
    const d = Math.max(0, lead);
    const fl = (flashOn() ? 0.9 : 0.35) * (soft ? 0.3 : 1);
    anim(flash, [{ opacity: 0 }, { opacity: fl, offset: .1 }, { opacity: 0 }], { duration: 560, delay: d, easing: 'ease-out' });
    anim(ring, [{ opacity: soft ? .6 : .95, transform: 'scale(.25)' }, { opacity: 0, transform: `scale(${soft ? 2.6 : 3.6})` }], { duration: soft ? 640 : 820, delay: d, easing: 'cubic-bezier(.1,.7,.3,1)' });
    if (!soft) anim(world, [
      { translate: '0 0', scale: 1.0 }, { translate: '-5px 3px', scale: 1.022, offset: .12 }, { translate: '4px -4px', offset: .3 },
      { translate: '-3px 2px', offset: .5 }, { translate: '2px -1px', scale: 1.006, offset: .75 }, { translate: '0 0', scale: 1.0 },
    ], { duration: 380, delay: d, easing: 'linear' });
    anim(shineBar, [
      { opacity: 1, transform: 'translateX(-140%) skewX(-18deg)' }, { opacity: 1, transform: 'translateX(340%) skewX(-18deg)' },
    ], { duration: 900, delay: d + 120, easing: 'cubic-bezier(.4,0,.2,1)' });
    if (!soft) anim(star, [{ opacity: 0, transform: 'scale(.2) rotate(0deg)' }, { opacity: 1, transform: 'scale(1.15) rotate(25deg)', offset: .4 }, { opacity: 0, transform: 'scale(.3) rotate(70deg)' }], { duration: 700, delay: d + 520, easing: 'ease-out' });
    const c = logoCenter();
    const go = () => { fx?.burst(c.x, c.y, soft ? 12 : 28); fx?.setIntensity(1); };
    if (d > 8) later(d, go); else go();
  };

  /** Finish what is left, put the hero back in the slot and switch to the composed + idle state. `only` limits which animations are finished. */
  const settle = (only?: Animation[]) => {
    composed = true; playing = false; skipping = false; mini = false;
    (only ?? el.getAnimations({ subtree: true })).forEach((a) => {
      try { const t = a.effect?.getComputedTiming(); if (t && t.endTime !== Infinity) a.finish(); } catch { /* already cancelled */ }
    });
    const mover = v.heroSlot.querySelector('.ti-mover');
    if (mover) { if (v.hero) v.heroSlot.appendChild(v.hero); mover.remove(); }
    el.classList.remove('playing', 'mini');
    el.classList.add('composed', 'ti-idle');
    skip.hidden = true;
    showContinue();
    if (fx) { fx.setIntensity(1); fx.setIdle(true); fx.start(); }
  };

  /** Jump to the composed final state (reduced motion, returning launch, resize, end of the sequence). */
  const compose = () => {
    if (composed) return;
    timers.forEach(clearTimeout); timers.length = 0;
    settle();
  };

  /**
   * Skip as a crossfade, not a cut: the camera and the hero hand over from their current pose to the rest pose, every other
   * layer (logo slam, bars, colour, Play) is sped up to finish in SKIP_MS, and the slam effects fire if they have not yet.
   */
  const skipIntro = () => {
    if (!playing || skipping) return;
    skipping = true;
    timers.forEach(clearTimeout); timers.length = 0;
    window.removeEventListener('keydown', onKey);
    store.setFlag(INTRO_FLAG);
    performance.mark('iv:intro-skipped');
    const ease = 'cubic-bezier(.25,.7,.3,1)';
    // camera layers + hero walk: from where they are now to rest
    const nodes = [v.sky, v.ruins, v.heroSlot, v.fore, v.el];
    const from = nodes.map((n) => { const cs = getComputedStyle(n); return { translate: cs.translate, scale: cs.scale, rotate: cs.rotate }; });
    const mover = v.heroSlot.querySelector<HTMLElement>('.ti-mover');
    const moverFrom = mover ? getComputedStyle(mover).transform : 'none';
    [...camAnims, ...walkAnims].forEach((a) => a.cancel());
    nodes.forEach((n, i) => n.animate([from[i], { translate: 'none', scale: 'none', rotate: 'none' }], { duration: SKIP_MS, easing: ease }));
    if (mover) mover.animate([{ transform: moverFrom }, { transform: 'none' }], { duration: SKIP_MS, easing: ease });
    // everything else on the timeline reaches its end together
    const rest = el.getAnimations({ subtree: true }).filter((a) => a.playState !== 'idle' && a.effect?.getComputedTiming().endTime !== Infinity);
    rest.forEach((a) => {
      const end = Number(a.effect?.getComputedTiming().endTime ?? 0), now = Number(a.currentTime ?? 0);
      if (end - now > SKIP_MS) a.updatePlaybackRate((end - now) / SKIP_MS);
    });
    anim(skip, [{ opacity: 1 }, { opacity: 0 }], { duration: 120, fill: 'forwards' });
    // the sped-up logo lands (and the flash, sparks and hit with it) at its scaled landing time
    const elapsed = performance.now() - seqAt;
    const pending = !slammed;
    const lead = !pending ? 0 : Math.max(0, IMPACT - elapsed) / Math.max(1, (T.slam + T.slamLen - elapsed) / SKIP_MS);
    if (pending) { slamFx(lead); frostFx(lead, true); }
    if (elapsed < T.tag + 60) emberFx(lead + 60, 360);
    // audio: a hit that is still pending is pulled and replayed with the landing; with locked audio this tap unlocks it and plays the hit
    if (stingPlayed) { if (pending && cancelSting()) window.setTimeout(() => sfx('logoSlam'), lead); }
    else { stingPlayed = true; unlockAudio(); window.setTimeout(() => sfx('logoSlam'), Math.max(45, lead)); }
    later(SKIP_MS + 30, () => { if (!composed) settle(rest); });
  };
  skip.addEventListener('click', () => { if (playing && performance.now() - soundTapAt > 450) skipIntro(); });
  soundBtn.addEventListener('click', () => { gestured = true; unlockAudio(); playMusic('title'); if (playing && !stingPlayed) lateSting(8); setSkipLabel(); });

  /** Where the diamond under the mark sits, in screen-layer px (offsets only, like logoCenter). */
  const diamondAt = () => ({ x: el.clientWidth / 2, y: logo.offsetTop + logoBox.offsetTop + logoImg.offsetHeight * 0.73 });
  /** Frostforge beat: frost crystallises over the lettering on the landing frame, then thaws back to steel. */
  const frostFx = (delay: number, soft = false) => {
    anim(frostLayer, [{ opacity: 0 }, { opacity: soft ? 0.6 : 1, offset: 0.08 }, { opacity: soft ? 0.5 : 0.9, offset: 0.42 }, { opacity: 0 }], { duration: soft ? 900 : 1400, delay, easing: 'ease-out', fill: 'backwards' });
    anim(frost, [{ transform: 'translateX(-18%) scale(1.15)' }, { transform: 'none' }], { duration: soft ? 900 : 1400, delay, easing: 'cubic-bezier(.2,.7,.3,1)', fill: 'backwards' });
  };
  /** Frostforge beat: an ember rises off the forge-lit plateau and lights the diamond under the mark. */
  const emberFx = (delay: number, flightMs = 620) => {
    const d = diamondAt();
    const dy = Math.max(160, el.clientHeight * 0.5 - d.y + el.clientHeight * 0.12), dx = -el.clientWidth * 0.06;
    Object.assign(ember.style, { left: `${d.x}px`, top: `${d.y}px` });
    anim(ember, [
      { opacity: 0, transform: `translate(${dx}px, ${dy}px) scale(.5)` },
      { opacity: 1, transform: `translate(${dx * 0.2}px, ${dy * 0.55}px) scale(.9)`, offset: 0.25 },
      { opacity: 1, transform: `translate(${-dx * 0.3}px, ${dy * 0.18}px) scale(1)`, offset: 0.7 },
      { opacity: 1, transform: 'scale(1.3)', offset: 0.92 },
      { opacity: 0, transform: 'scale(2.6)' },
    ], { duration: flightMs, delay, easing: 'cubic-bezier(.4,.1,.5,1)', fill: 'backwards' });
    anim(diamond, [{ opacity: 0, transform: 'rotate(45deg) scale(.4)' }, { opacity: 1, transform: 'rotate(45deg) scale(1.6)', offset: 0.3 }, { opacity: 1, transform: 'rotate(45deg) scale(1)' }],
      { duration: 700, delay: delay + flightMs * 0.88, easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards' });
  };

  /** Sable a step behind the hero, on the same plateau: 85% scale and cooler, so the player's hero stays the subject. */
  let companion: HTMLElement | null = null;
  const placeCompanion = (main: HTMLElement | null) => {
    companion?.remove(); companion = null;
    if (!main || store.save.loadout.hero === COMPANION.hero) return;
    const mh = parseFloat(main.style.height), mw = parseFloat(main.style.width);
    const rig = buildRig({ ...COMPANION, family: getWeapon(COMPANION.weapon)?.family, pose: 'idle', height: mh * 0.85, breathe: true });
    const rw = parseFloat(rig.style.width), rh = parseFloat(rig.style.height);
    const cx = parseFloat(main.style.left) + mw / 2;
    const foot = parseFloat(main.style.top) + mh;
    // inside the pedestal: half a figure to the left and a step back (feet a little higher), never past the screen edge
    const slotLeft = v.heroSlot.getBoundingClientRect().left - el.getBoundingClientRect().left;
    const left = Math.max(cx - mw * 0.62 - rw / 2, 6 - slotLeft);
    Object.assign(rig.style, { left: `${left}px`, top: `${foot - rh - mh * 0.05}px` });
    rig.classList.add('ti-companion');
    rig.setAttribute('aria-hidden', 'true');
    main.before(rig);
    companion = rig;
  };

  const layout = () => {
    v.layout();
    // Moderate knight: ~27% of the frame, never taller than 40% of the visible screen.
    const main = v.placeHero(0.27, el.clientHeight * 0.4);
    placeCompanion(main);
    v.heroSlot.appendChild(mist);
    fx?.resize();
  };

  /**
   * Returning launches (~1.6 s): the shot fades up from the splash with a small camera push, the logo lands once (small ring, soft
   * sparks, a shine pass, a soft bell if audio is already unlocked), Continue rises with its context line. Interactive from the start of
   * the rise; no skip needed. Reduced motion never gets here.
   */
  const miniSequence = () => {
    mini = true;
    seqAt = performance.now();
    el.classList.add('mini');
    const E = 'cubic-bezier(.2,.8,.25,1)', cam = 'cubic-bezier(.3,.55,.35,1)';
    const impact = M.slam + M.slamLen * LAND;
    anim(world, [{ opacity: 0 }, { opacity: 1 }], { duration: 480, easing: 'ease-out', fill: 'backwards' });
    anim(dim, [{ opacity: .7 }, { opacity: 0 }], { duration: 900, easing: 'ease-out', fill: 'backwards' });
    anim(sun, [{ opacity: .5 }, { opacity: 1 }], { duration: 1200, easing: 'ease-out', fill: 'backwards' });
    rays.animate([{ opacity: 0, rotate: '5deg' }, { opacity: 1, rotate: '0deg' }], { duration: 1500, easing: cam, fill: 'backwards' });
    const dolly = (node: HTMLElement, from: Keyframe) => node.animate([from, { translate: '0 0', scale: 1 }], { duration: M.dolly, easing: cam, fill: 'backwards' });
    dolly(v.sky, { translate: '.3% 0', scale: 1.04 });
    dolly(v.ruins, { translate: '1% 2%', scale: 1.08 });
    dolly(v.heroSlot, { translate: '1.6% 3.5%', scale: 1.13 });
    dolly(v.fore, { translate: '3% 7%', scale: 1.24 });
    logo.animate([
      { opacity: 0, transform: 'translateY(-10px) scale(1.1)', easing: 'cubic-bezier(.6,0,.9,.45)' },
      { opacity: 1, transform: 'translateY(2px) scale(.965)', offset: LAND, easing: 'cubic-bezier(.2,.8,.3,1)' },
      { transform: 'translateY(-1px) scale(1.012)', offset: .66, easing: 'ease-in-out' },
      { opacity: 1, transform: 'none' },
    ], { duration: M.slamLen, delay: M.slam, fill: 'backwards' });
    anim(glow, [{ opacity: 0 }, { opacity: 1 }], { duration: 700, delay: impact, fill: 'backwards' });
    // a handful of ice shards converge as the logo lands
    const cm = logoCenter();
    if (impact > 160) later(impact - 160, () => fx?.converge(cm.x, cm.y, 160, 8));
    slamFx(impact, true);
    frostFx(Math.max(0, impact - 40), true);
    later(impact + 260, () => emberFx(0, 520));
    if (audioUnlocked()) later(Math.max(0, impact - 60), () => sfx('titleReturn'));
    anim(tag, [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 520, delay: impact + 120, easing: E, fill: 'backwards' });
    anim(ctaWrap, [{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }], { duration: 420, delay: M.cta, easing: E, fill: 'backwards' });
    [row, ver].forEach((n) => anim(n, [{ opacity: 0 }, { opacity: 1 }], { duration: 420, delay: M.cta + 140, easing: E, fill: 'backwards' }));
    anim(canvas, [{ opacity: 0 }, { opacity: 1 }], { duration: 900, delay: 300, fill: 'backwards' });
    fx?.setIntensity(0.8); fx?.setIdle(false); fx?.start();
    later(M.cta + 20, () => showContinue());
    later(M.done, () => { performance.mark('iv:intro-done'); compose(); });
  };

  const sequence = () => {
    const rig = v.hero;
    if (!rig || reduced) { compose(); return; }
    seqAt = performance.now();
    playing = true;
    skip.hidden = false;
    setSkipLabel();
    const E = 'cubic-bezier(.2,.8,.25,1)';
    const cam = 'cubic-bezier(.3,.55,.35,1)';
    window.addEventListener('keydown', onKey);
    const c0 = logoCenter();                 // layout is clean here: the only measurement of the whole sequence
    Object.assign(spark.style, { left: `${c0.x}px`, top: `${c0.y}px` });
    // the logo punches in from a clamped scale so its overshoot never runs past the viewport edges
    const S0 = Math.max(1.12, Math.min(1.4, (el.clientWidth * 1.02) / (logoImg.offsetWidth || 312)));
    const drop = Math.round(Math.max(0, Math.min(24, logo.offsetTop - ((S0 - 1) * logoImg.offsetHeight) / 2 - 4)));   // never lift the crown past the top edge

    // logo slam: it is the clock, and the audio hit, flash and sparks all key off the landing frame
    const slamA = logo.animate([
      { transform: `translateY(${-drop}px) scale(${S0})`, easing: 'cubic-bezier(.6,0,.9,.45)' },
      { transform: 'translateY(3px) scale(.935)', offset: LAND, easing: 'cubic-bezier(.2,.8,.3,1)' },
      { transform: 'translateY(-1px) scale(1.03)', offset: .62, easing: 'ease-in-out' },
      { transform: 'none' },
    ], { duration: T.slamLen, delay: T.slam, fill: 'backwards' });
    logo.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 90, delay: T.slam, fill: 'backwards' });
    void slamA.ready.then(() => { if (slamA.startTime != null) seqAt = Number(slamA.startTime) - T.slam; });
    anim(glow, [{ opacity: 0 }, { opacity: 1 }], { duration: 900, delay: IMPACT, fill: 'backwards' });
    laterAt(IMPACT - 90, () => slamFx(IMPACT - (performance.now() - seqAt)));
    // the forge-in: ice shards fly in from the screen edges and arrive with the landing
    laterAt(IMPACT - 560, () => { if (!skipping) fx?.converge(c0.x, c0.y, Math.max(120, IMPACT - (performance.now() - seqAt))); });
    anim(aurora, [{ opacity: 0 }, { opacity: 1 }], { duration: 1800, delay: 0, easing: 'ease-out', fill: 'backwards' });
    // Frostforge opening: a band of aurora sweeps across the sky from the first frame (the shot never opens near-black)
    const sweepBand = auroraSweep.firstElementChild as HTMLElement;
    anim(auroraSweep, [{ opacity: 0 }, { opacity: 1, offset: 0.15 }, { opacity: 1, offset: 0.7 }, { opacity: 0 }], { duration: 2200, easing: 'ease-in-out', fill: 'both' });
    anim(sweepBand, [{ transform: 'translateX(-110%) skewX(-14deg)' }, { transform: 'translateX(110%) skewX(-14deg)' }], { duration: 2200, easing: 'cubic-bezier(.45,.05,.4,1)', fill: 'both' });
    // the landing frosts the lettering, then an ember from the plateau lights the diamond
    laterAt(IMPACT - 40, () => frostFx(0));
    laterAt(T.tag + 60, () => emberFx(0));
    // audio: schedule the sting against the audio clock only if a gesture already unlocked it (spread away from the first frame)
    later(150, () => { if (!stingPlayed && !skipping && playIntroSting(landAt())) stingPlayed = true; });
    // a glint builds where the logo will land
    spark.animate([
      { opacity: 0, transform: 'scale(.15) rotate(0deg)' }, { opacity: 1, transform: 'scale(.95) rotate(22deg)', offset: .78 }, { opacity: 0, transform: 'scale(1.5) rotate(44deg)' },
    ], { duration: 360, delay: T.slam - 250, easing: 'ease-in', fill: 'backwards' });

    // world grade + rays + particles
    anim(dim, [{ opacity: .55 }, { opacity: .2, offset: .3 }, { opacity: 0 }], { duration: 1600, easing: 'ease-out', fill: 'backwards' });
    anim(sun, [{ opacity: .4 }, { opacity: 1 }], { duration: 2200, easing: 'ease-out', fill: 'backwards' });
    rays.animate([{ opacity: 0, rotate: '8deg', translate: '-6% 0' }, { opacity: 1, rotate: '0deg', translate: '0 0' }], { duration: 3400, easing: cam, fill: 'backwards' });
    fx?.setIntensity(0.6); fx?.setIdle(false); fx?.start();
    laterAt(900, () => fx?.setIntensity(0.8));
    laterAt(1700, () => fx?.setIntensity(1));

    // camera dolly: four depth layers with a slow truck, plus a handheld drift whose amplitude dies with the move
    const dolly = (node: HTMLElement, from: Keyframe) => camAnims.push(node.animate([from, { translate: '0 0', scale: 1 }], { duration: T.dolly, easing: cam, fill: 'backwards' }));
    dolly(v.sky, { translate: '.8% 0', scale: 1.1 });
    dolly(v.ruins, { translate: '2% 4%', scale: 1.2 });
    dolly(v.heroSlot, { translate: '3.5% 7%', scale: 1.3 });
    dolly(v.fore, { translate: '7% 14%', scale: 1.5 });
    camAnims.push(v.el.animate(HAND.map(([x, y, r], i) => {
      const o = i / (HAND.length - 1), f = 1 - o * 0.85;
      return { translate: `${(x * f).toFixed(2)}px ${(y * f).toFixed(2)}px`, rotate: `${(r * f).toFixed(3)}deg`, scale: 1 + 0.03 * (1 - o), offset: o, easing: 'ease-in-out' };
    }), { duration: T.dolly + 400, fill: 'backwards' }));

    // hero: silhouette strides out of the haze into the spotlight and colours in
    const mover = h('div', { class: 'ti-mover' });
    const sil = rig.cloneNode(true) as HTMLElement;
    sil.classList.add('ti-sil'); sil.classList.remove('breath'); sil.setAttribute('aria-hidden', 'true');
    v.heroSlot.appendChild(mover);
    mover.append(rig, sil);
    v.heroSlot.appendChild(mist);
    anim(mist, [{ opacity: 1 }, { opacity: 0.4, offset: .55 }, { opacity: 0.2 }], { duration: 2600, delay: 150, easing: 'ease-out', fill: 'backwards' });
    walkAnims.push(mover.animate(walkFrames(), { duration: T.walkLen, delay: T.walk, easing: 'linear', fill: 'backwards' }));
    walkAnims.push(mover.animate([
      { transform: 'scale(1.03, .955)' }, { transform: 'scale(.99, 1.02)', offset: .5 }, { transform: 'none' },
    ], { duration: 320, delay: T.walk + T.walkLen, easing: 'ease-out' }));
    // the art fades in from the first steps (no long black-figure hold that read as art still loading); the silhouette is
    // only a soft shade under it, and both start only once the rig's images are decoded (see heroReady)
    anim(rig, [{ opacity: 0 }, { opacity: 1 }], { duration: 650, delay: T.walk, easing: 'ease-out', fill: 'backwards' });
    anim(sil, [{ opacity: 0.55 }, { opacity: 0 }], { duration: 650, delay: T.walk, easing: 'ease-out', fill: 'both' });
    anim(spot, [{ opacity: 0 }, { opacity: 1 }], { duration: 1300, delay: 500, easing: 'ease-out', fill: 'backwards' });
    if (companion) anim(companion, [{ opacity: 0, transform: 'translateX(-6%)' }, { opacity: 1, transform: 'none' }], { duration: 900, delay: T.walk + 500, easing: 'cubic-bezier(.2,.8,.25,1)', fill: 'backwards' });

    // letterbox: lifts off before the logo lands, so no bar ever crosses it
    anim(barTop, [{ transform: 'none' }, { transform: 'translateY(-101%)' }], { duration: T.barsLen, delay: T.bars, easing: 'cubic-bezier(.55,0,.25,1)', fill: 'forwards' });
    anim(barBot, [{ transform: 'none' }, { transform: 'translateY(101%)' }], { duration: T.barsLen, delay: T.bars, easing: 'cubic-bezier(.55,0,.25,1)', fill: 'forwards' });
    anim(tag, [{ opacity: 0, transform: 'translateY(7px)' }, { opacity: 1, transform: 'none' }], { duration: 700, delay: T.tag, easing: E, fill: 'backwards' });
    anim(skip, [{ opacity: 0 }, { opacity: 1 }], { duration: 300, delay: 350, fill: 'backwards' });

    // weapon glint
    const wpn = rig.querySelector<HTMLElement>('[data-part=main]');
    if (wpn) laterAt(T.glint, () => { if (playing && !skipping) { glint(v.heroSlot, wpn); sfx('glint'); } });

    // controls
    laterAt(T.cta, () => { if (skipping) return; showContinue(); skip.hidden = true; });
    anim(ctaWrap, [{ opacity: 0, transform: 'translateY(16px)' }, { opacity: 1, transform: 'none' }], { duration: 450, delay: T.cta, easing: E, fill: 'backwards' });
    [row, ver].forEach((n) => anim(n, [{ opacity: 0 }, { opacity: 1 }], { duration: 500, delay: T.cta + 200, fill: 'backwards' }));
    laterAt(T.done, () => { performance.mark('iv:intro-done'); compose(); store.setFlag(INTRO_FLAG); });
  };

  /** Decode every image of the title (the very elements it paints) behind the boot splash, so no frame pays for it. */
  const predecode = () => {
    const work = Promise.all([...el.querySelectorAll<HTMLImageElement>('img')].map((im) => (im.decode ? im.decode().catch(() => undefined) : undefined)));
    return Promise.race([work, new Promise<void>((r) => setTimeout(r, 700))]);
  };

  /** The knight's own images decoded (up to 900 ms): the walk-in never shows a figure whose art has not resolved. */
  const heroReady = () => {
    const ims = [...(v.hero?.querySelectorAll<HTMLImageElement>('img') ?? [])];
    const work = Promise.all(ims.map((im) => (im.complete && im.naturalWidth ? Promise.resolve() : im.decode ? im.decode().catch(() => undefined) : Promise.resolve())));
    return Promise.race([work, new Promise<void>((r) => setTimeout(r, 900))]);
  };

  const start = async () => {
    if (started) return;
    started = true;
    el.classList.remove('load-failed');
    const keys = coreKeys();
    const early = predecode();   // the layer and logo elements decode while the byte progress runs
    const failed = await loadKeys(keys, (f) => {
      const p = Math.round(f * 100);
      bar.style.width = `${p}%`; pct.textContent = `${p}%`; loading.setAttribute('aria-valuenow', String(p));
      bootHook()?.set?.(f);
    });
    await early;
    if (!el.isConnected) return;
    if (failed.length) { started = false; showFailure(failed); return; }
    void finishLoad();
  };

  const finishLoad = async () => {
    ready = true;
    if (retried) { v.refresh(); logoImg.src = img('logo'); }
    el.classList.remove('retrying');
    layout();
    await predecode();
    await heroReady();
    if (!el.isConnected) return;
    const ruinsArt = v.ruins.querySelector('img');
    if (fx && ruinsArt?.complete && ruinsArt.naturalWidth) fx.setCloth(ruinsArt, v.ruins);
    preloadAllInBackground(Math.min(10, highestUnlockedChapter(store.save) + 1));
    performance.mark('iv:title-ready');
    const firstThisSession = !shownThisSession;
    const replay = firstThisSession && (forceIntro || !store.save.flags[INTRO_FLAG]);
    shownThisSession = true;
    document.addEventListener('visibilitychange', onVis);
    if (reduced) {
      // reduced motion: the composed frame, with a plain opacity crossfade out of the splash
      compose();
      el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 360, easing: 'ease-out' });
      dismissBoot();
      return;
    }
    if (skippedEarly || !replay) {
      // the launch of a returning player gets the short cinematic; coming back to the title later in the session is just a fade
      if (replay) compose();
      else if (firstThisSession) miniSequence();
      else { compose(); el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320, easing: 'ease-out' }); }
      dismissBoot();
      return;
    }
    el.classList.add('playing');
    sequence();
    dismissBoot();
  };

  const showFailure = (failed: string[]) => {
    el.classList.add('load-failed');
    dismissBoot();
    const retry = button('Retry', 'sm', () => { fail.remove(); retried = true; el.classList.add('retrying'); start(); });
    const anyway = h('button', { class: 'link', type: 'button', onclick: () => { fail.remove(); void finishLoad(); } }, 'Play anyway');
    const fail = h('div', { class: 'ld-fail panel', role: 'alert' },
      h('p', null, `Some art didn't load (${failed.length} of ${coreKeys().length}). Check your connection.`), h('div', { class: 'ld-actions' }, retry, anyway));
    loading.after(fail);
  };

  /** Gate-open: camera pushes through the arches into a flood of light, which clears over Home. */
  const enterGame = (dest?: 'level') => {
    const ae = store.save.activeEncounter;
    const resume = !dest && !!ae && !ae.practice && ae.missionId === homeMission(store.save);
    const climb = !dest && !resume && !!belfryFight();
    // A brand-new player (nothing cleared, no fight open): Play goes straight into the first mission and its tutorial,
    // skipping Home and the briefing (Home sits underneath, so leaving the fight lands there).
    const firstRun = !dest && !resume && !climb && !hasProgress();
    const first = firstRun ? getMission(homeMission(store.save)) : null;
    app.reset('home');
    if (first) { app.push('combat', { missionId: first.id }); return; }
    // a fight in progress is resumed in one tap (Home's own Resume does the same push); the level chip opens the Warden path
    if (dest === 'level') app.push('level');
    else if (resume) app.push('combat', { resume: true });
    else if (climb) app.push('combat', { climb: true });
  };
  const launch = (dest?: 'level') => {
    if (leaving) return;
    leaving = true;
    unlockAudio(); playMusic('home');
    if (reduced || (!composed && !mini)) { enterGame(dest); return; }
    el.classList.add('leaving');
    sfx('whoosh');
    const host = app.root;
    const soft = !flashOn();
    const flood = h('div', { class: soft ? 'ti-flood soft' : 'ti-flood' });
    const iris = h('div', { class: 'ti-iris' });
    host.append(iris, flood);
    const E = 'cubic-bezier(.5,0,.9,.4)';
    // the flood is capped (never near-white) and softer still with Screen flash off
    const peak = soft ? 0.55 : 0.9;
    anim(world, [{ transform: 'none' }, { transform: 'scale(1.55)' }], { duration: 640, easing: E, fill: 'forwards' });
    anim(logo, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-14px) scale(1.4)' }], { duration: 420, easing: E, fill: 'forwards' });
    [dock].forEach((n) => anim(n, [{ opacity: 1 }, { opacity: 0 }], { duration: 220, fill: 'forwards' }));
    anim(iris, [{ opacity: 0 }, { opacity: 1 }], { duration: 560, easing: 'ease-in', fill: 'forwards' });
    anim(flood, [{ opacity: 0 }, { opacity: 0 }, { opacity: peak }], { duration: 640, delay: 80, easing: 'ease-in', fill: 'forwards' }).then(() => {
      enterGame(dest);
      anim(flood, [{ opacity: peak, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(1.18)' }], { duration: 620, easing: 'cubic-bezier(.2,.7,.3,1)', fill: 'forwards' });
      anim(iris, [{ opacity: 1 }, { opacity: 0 }], { duration: 380, fill: 'forwards' }).then(() => { iris.remove(); });
      window.setTimeout(() => flood.remove(), 700);
    });
  };

  const idleGlint = () => {
    const wpn = v.hero?.querySelector<HTMLElement>('[data-part=main]');
    if (wpn && !store.reduced && el.isConnected && !document.hidden && composed) glint(v.heroSlot, wpn);
  };
  // a save restored from the account while the title is up turns Play into Continue
  const unsubSave = store.subscribe(() => refreshMenu());
  const onVis = () => { el.classList.toggle('ti-paused', document.hidden); };
  const onResize = () => { if (!ready) return; if (playing || mini) compose(); layout(); };
  return {
    el,
    onShow: () => {
      refreshMenu();
      playMusic('title');
      // A tap on the boot splash (before this screen existed) already counts as a gesture on browsers with sticky activation.
      if ((navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation?.hasBeenActive && !gestured) { gestured = true; unlockAudio(); }
      window.addEventListener('pointerdown', onPointer, { capture: true });
      requestAnimationFrame(() => { v.layout(); void start(); });
      window.addEventListener('resize', onResize);
      glintTimer = window.setInterval(idleGlint, 7000);
    },
    onHide: () => {
      window.removeEventListener('pointerdown', onPointer, { capture: true });
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVis);
      clearInterval(glintTimer); timers.forEach(clearTimeout);
      fx?.stop();
    },
    onDestroy: () => { fx?.destroy(); unsubSave(); },
  };
});

/** One restrained glint that runs along the weapon from guard to tip. */
export function glint(container: HTMLElement, wpn: HTMLElement): void {
  const r = wpn.getBoundingClientRect();
  const c = container.getBoundingClientRect();
  if (!r.width || !c.width) return;
  const g = h('div', { class: 'glint' });
  const m = new DOMMatrix(getComputedStyle(wpn).transform);
  const angle = Math.atan2(m.b, m.a) * 180 / Math.PI;
  Object.assign(g.style, { left: `${r.left - c.left + r.width / 2}px`, top: `${r.top - c.top + r.height / 2}px`, height: `${Math.max(r.height, r.width) * 0.92}px`, transform: `translate(-50%,-50%) rotate(${angle}deg)` });
  container.appendChild(g);
  setTimeout(() => g.remove(), 700);
}
