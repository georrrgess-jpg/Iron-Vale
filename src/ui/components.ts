import { h, svg, type Child } from './dom';
import { ICONS, type IconName } from './icons';
import { img, has, dims } from '../game/assets';
import { sfx, buzz, unlockAudio, voPreview } from '../game/audio';
import type { Rarity } from '../core/types';
import { openSheet } from './sheet';
import { getWeapon, getSkin, itemKind, itemName, itemRarity } from '../core/content/items';
import { baseEnemyId } from '../core/content/enemies';
import { isMythicArt, mythicLight } from './mythic';
import { store } from '../app/store';
import { HAMMER_MAX_CHARGES } from '../core/combat';
import { createStrikeSession, frame, tap, timingView, eventTime, isFinished } from '../core/timing';
import { openModal, closeModal } from '../app/app';
import { buildSweepScale } from './sweep_scale';
import { progressSection } from './save_ui';

import { countUp } from './juice';
export { countUp, flyTo, rewardBurst, confetti, checkBadge, squash, glint, fillBar, banner, stagger, bump, markNew, gainTokens } from './juice';

export function ribbon(text: string, small = false): HTMLElement {
  return h('div', { class: 'ribbon-wrap' }, h('h1', { class: 'ribbon' + (small ? ' small' : '') }, text));
}

export function button(label: Child, cls: string, onClick: (e: MouseEvent) => void, icon?: IconName): HTMLButtonElement {
  const b = h('button', { class: 'btn ' + cls, type: 'button' });
  if (icon) b.appendChild(svg(ICONS[icon]));
  if (label != null) b.append(typeof label === 'string' ? h('span', null, label) : (label as Node));
  b.addEventListener('click', (e) => { unlockAudio(); sfx('tap'); buzz(10); onClick(e); });
  return b;
}

export function iconBtn(name: IconName, label: string, onClick: () => void, cls = ''): HTMLButtonElement {
  const b = h('button', { class: `icon-btn ib-${name} ${cls}`, 'aria-label': label, type: 'button' });
  b.innerHTML = ICONS[name];
  b.style.color = 'var(--gold-hi)';
  b.addEventListener('click', () => { unlockAudio(); sfx(name === 'back' ? 'back' : 'tap'); buzz(8); onClick(); });
  return b;
}

/** Token counts of 10,000+ shorten to "12.3k" so the currency slot keeps a fixed width. */
export function compactNum(n: number): string {
  if (n < 10000) return String(n);
  const k = n / 1000;
  return `${k >= 100 ? Math.round(k) : (Math.floor(k * 10) / 10).toString().replace(/\.0$/, '')}k`;
}

export function rarityTag(r: Rarity): HTMLElement {
  return h('span', { class: 'rarity ' + r }, r);
}

const FAMILY_LABEL: Record<string, string> = { greatsword: 'Greatsword', twin: 'Twin blades', hammer: 'Hammer', spear: 'Spear', bow: 'Bow' };
export const familyLabel = (f: string) => FAMILY_LABEL[f] ?? f;

export const FAMILY_PERK: Record<string, string> = {
  greatsword: 'Clear 2+ lines with one piece: that placement breaks armor twice as hard.',
  twin: 'Clear on back-to-back placements: the 2nd and 3rd clears add +1 Attack each.',
  hammer: `Each non-clearing placement banks a charge (max ${HAMMER_MAX_CHARGES}); your next clear releases it as +1 Attack, once per tray.`,
  spear: 'Clear a row and a column in the same tray for +1 Attack.',
  bow: 'Clear a line and keep 32+ cells empty after your last piece for +1 Attack.',
};
export const FAMILY_SHORT: Record<string, string> = {
  greatsword: 'Double clears break armor',
  twin: 'Chain clears for extra Attack',
  hammer: 'Charge up, then release',
  spear: 'Row + column = extra strike',
  bow: 'Keep the board open',
};

/** Art key for an item's icon/reveal render. */
export function itemArtKey(id: string): string {
  if (id === 'twin_fangs') return 'wpn_twin_fangs_pair';
  if (itemKind(id) === 'weapon') {
    if (has('wpn_' + id)) return 'wpn_' + id;
    const fam = getWeapon(id)?.family;
    return ({ greatsword: 'wpn_gatekeeper', twin: 'wpn_twin_fangs_pair', hammer: 'wpn_cindermaul', spear: 'wpn_dawnspike', bow: 'wpn_gatekeeper' } as Record<string, string>)[fam ?? ''] ?? 'wpn_gatekeeper';
  }
  const skin = getSkin(id);
  if (skin) {
    const hero = skin.hero;
    const suffix = id.replace(/^[a-z]+_/, '');
    const k = `${hero}_${suffix}_idle`;
    if (has(k)) return k;
    return has(`${hero}_idle`) ? `${hero}_idle` : 'garrick_idle';
  }
  return 'wpn_gatekeeper';
}

/** Item picture sized to a box; weapons are drawn diagonally like the concept cards. */
export function itemArt(id: string, box: number, opts: { diagonal?: boolean; locked?: boolean } = {}): HTMLElement {
  const key = itemArtKey(id);
  const wrap = h('div', { class: 'item-art', style: { position: 'relative', width: `${box}px`, height: `${box}px`, display: 'grid', placeItems: 'center' } });
  const im = h('img', { src: img(key), alt: '', draggable: 'false' });
  const isWeapon = itemKind(id) === 'weapon';
  // a wide bow fills all four corners of its box, so it is drawn a little smaller to stay inside the frame
  const sz = isWeapon ? dims(key) : null;
  const tall = box * (sz && getWeapon(id)?.family === 'bow' ? Math.min(1.18, 1.5 / (1 + sz.w / sz.h)) : 1.18);
  if (isWeapon && key !== 'wpn_twin_fangs_pair' && opts.diagonal !== false) {
    Object.assign(im.style, { height: `${tall}px`, width: 'auto', transform: 'rotate(45deg)', filter: 'drop-shadow(0 4px 4px rgba(0,0,0,.45))' });
  } else if (isWeapon) {
    Object.assign(im.style, { maxHeight: `${box * 0.92}px`, maxWidth: `${box * 0.92}px`, filter: 'drop-shadow(0 4px 4px rgba(0,0,0,.45))' });
  } else {
    Object.assign(im.style, { height: `${box * 0.98}px`, width: 'auto', objectFit: 'contain', filter: 'drop-shadow(0 4px 4px rgba(0,0,0,.45))' });
  }
  if (sz && isMythicArt(id)) {
    // a mythic is alive: its light layer shares the sprite's box, so the box takes the size and the turn
    const side = opts.diagonal !== false ? tall : box * 0.92;
    const turn = im.style.transform;
    Object.assign(im.style, { height: '100%', width: '100%', maxHeight: '', maxWidth: '', transform: '' });
    wrap.appendChild(h('span', { class: 'myth-box', style: { height: `${side}px`, width: `${(side * sz.w) / sz.h}px`, transform: turn } }, im, mythicLight(key, side)));
  } else wrap.appendChild(im);
  return wrap;
}

export function itemCard(id: string, o: { selected?: boolean; locked?: boolean; hidden?: boolean; isNew?: boolean; size?: number; label?: string; onClick?: () => void; lockText?: string }): HTMLElement {
  const r = itemRarity(id) ?? 'common';
  const size = o.size ?? 96;
  const card = h('button', { class: `card r-${r}` + (o.selected ? ' sel' : '') + (o.locked ? ' locked' : '') + (o.hidden ? ' hidden-item' : ''), type: 'button', 'aria-pressed': o.selected ? 'true' : 'false' });
  card.appendChild(itemArt(id, size));
  // Locked: art stays visible but dimmed, a small padlock badge sits in the corner, and the requirement is a plaque under the name.
  if (o.locked) card.appendChild(h('span', { class: 'lock-corner', 'aria-hidden': 'true' }, svg(ICONS.lock, 'ico')));
  card.appendChild(h('span', { class: 'name' }, o.label ?? itemName(id)));
  if (o.locked && o.lockText) card.appendChild(h('span', { class: 'cap' }, o.lockText));
  else if (o.label !== '???') card.appendChild(h('span', { class: 'rlabel' }, r));
  if (o.isNew) card.appendChild(h('span', { class: 'new' }, 'NEW'));
  if (o.onClick) card.addEventListener('click', () => { sfx('tap'); buzz(8); o.onClick!(); });
  return card;
}

/**
 * Pause the rarity shine and glow of cards that are scrolled out of view (class `off-screen`), so a long
 * grid costs nothing while idle. Call after (re)building the cards; the previous observer for the root is replaced.
 */
const shineObservers = new WeakMap<Element, IntersectionObserver>();
export function watchShine(root: HTMLElement, cards: Iterable<Element>): void {
  shineObservers.get(root)?.disconnect();
  if (!('IntersectionObserver' in window)) return;
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) e.target.classList.toggle('off-screen', !e.isIntersecting);
  }, { root, rootMargin: '40px' });
  for (const c of cards) io.observe(c);
  shineObservers.set(root, io);
}

/** Background "stage" that keeps a fixed-aspect painting covering the screen, so props can be placed in painting coordinates. */
export function stage(bgKey: string, aspect: number): { el: HTMLElement; layout: () => void } {
  const el = h('div', { class: 'stage', style: { position: 'absolute', left: '50%', top: '50%', zIndex: '-2' } });
  const bg = h('img', { src: img(bgKey), alt: '', style: { position: 'absolute', inset: '0', width: '100%', height: '100%' } });
  el.appendChild(bg);
  const layout = () => {
    const p = el.parentElement;
    if (!p) return;
    const W = p.clientWidth, H = p.clientHeight;
    let w = W, hh = W / aspect;
    if (hh < H) { hh = H; w = H * aspect; }
    Object.assign(el.style, { width: `${w}px`, height: `${hh}px`, marginLeft: `${-w / 2}px`, marginTop: `${-hh / 2}px` });
  };
  return { el, layout };
}

// ---------------- settings ----------------
const SG = 'fill="currentColor" stroke="#0a1119" stroke-width="2"';
const SI = (body: string) => `<svg viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg" fill="none" stroke-linejoin="round" stroke-linecap="round">${body}</svg>`;
/** Settings-only glyphs, so every row reads differently at a glance. */
const SET_ICONS = {
  music: SI(`<path ${SG} d="M12 5v15.2a4.2 4.2 0 1 0 3 4V11l9-2.4v9.6a4.2 4.2 0 1 0 3 4V3.5z"/>`),
  burst: SI(`<path ${SG} d="m16 3 2.8 7.2 7.7-.7-5 5.9 5 5.9-7.7-.7L16 28l-2.8-7.4-7.7.7 5-5.9-5-5.9 7.7.7z"/>`),
  motion: SI(`<g stroke="currentColor" stroke-width="3"><path d="M4 11h15a4 4 0 1 0-4-4"/><path d="M4 17h21a4 4 0 1 1-4 4"/><path d="M4 23h9"/></g>`),
  flash: SI(`<path ${SG} d="M18 2 6 18h8l-2 12 14-18h-9z"/>`),
  shake: SI(`<g stroke="currentColor" stroke-width="3"><path d="M3 12v8M7 9v14M25 9v14M29 12v8"/></g><rect x="11" y="8" width="10" height="16" rx="2.5" ${SG}/>`),
  glyphs: SI(`<g ${SG}><circle cx="9" cy="9" r="5"/><rect x="17" y="4" width="11" height="11" rx="1.5"/><path d="M9 18l5.5 9.5h-11z"/><path d="M22.5 17.5l5 5-5 5-5-5z"/></g>`),
  assist: SI(`<path ${SG} d="M5 5h22v3l-8 8 8 8v3H5v-3l8-8-8-8z"/>`),
  latency: SI(`<g stroke="currentColor" stroke-width="3"><path d="M3 16h26"/><path d="M8 11 3 16l5 5M24 11l5 5-5 5"/></g>`),
  voice: SI(`<path ${SG} d="M16 4.5c7 0 12 4.2 12 9.6s-5 9.6-12 9.6c-1.1 0-2.2-.1-3.2-.3L6.4 27.5l1.2-6.2C5.4 19.6 4 17 4 14.1 4 8.7 9 4.5 16 4.5z"/><path d="M9.5 14.4c1.1-3.2 2.7-3.2 3.8 0s2.7 3.2 3.8 0 2.7-3.2 3.8 0" stroke="#0a1119" stroke-width="2.4"/>`),
  speaker: SI(`<path ${SG} d="M4 12h5l7-6v20l-7-6H4z"/><path d="M21 11a7 7 0 0 1 0 10M24 7a12 12 0 0 1 0 18" stroke="currentColor" stroke-width="2.6"/>`),
};
type SetIcon = IconName | keyof typeof SET_ICONS;
const setIcon = (name: SetIcon): HTMLElement => {
  const ic = svg(name in SET_ICONS ? SET_ICONS[name as keyof typeof SET_ICONS] : ICONS[name as IconName], 'set-ico');
  return ic;
};

/**
 * A settings switch whose whole row (label + switch, at least 52 px tall) is the hit target (F-19).
 * The row is the role=switch button; the pill on the right is decoration. `sub` is the 12 px helper line.
 */
export function toggleRow(label: string, icon: SetIcon, on: boolean, set: (v: boolean) => void, sub?: string): HTMLElement {
  const knob = h('span', { class: 'toggle' + (on ? ' on' : ''), 'aria-hidden': 'true' });
  const row = h('button', { class: 'toggle-row toggle-btn', type: 'button', role: 'switch', 'aria-checked': String(on) },
    h('span', { class: 'toggle-label' }, setIcon(icon), h('span', { class: 'set-txt' }, h('b', null, label), sub ? h('small', null, sub) : null)), knob);
  row.addEventListener('click', () => {
    const v = row.getAttribute('aria-checked') !== 'true';
    row.setAttribute('aria-checked', String(v)); knob.classList.toggle('on', v);
    set(v); sfx(v ? 'toggleOn' : 'toggleOff'); buzz(v ? [6, 20, 10] : 6);
  });
  return row;
}

/** Text size: three steps on the root font size, kept on this device (every size in the game is in rem). */
const TEXT_KEY = 'ironvale.textSize';
const TEXT_STEPS: ReadonlyArray<readonly [string, number]> = [['Normal', 100], ['Large', 112], ['Largest', 125]];
export function applyTextSize(pct?: number): number {
  let v = pct ?? 100;
  try { if (pct === undefined) v = Number(localStorage.getItem(TEXT_KEY)) || 100; else localStorage.setItem(TEXT_KEY, String(pct)); } catch { /* private mode: this session only */ }
  if (pct !== undefined || v !== 100) document.documentElement.style.fontSize = v === 100 ? '' : `${v}%`;
  return v;
}
function textSizeRow(): HTMLElement {
  let cur = applyTextSize();
  const btns = TEXT_STEPS.map(([label, v]) => {
    const b = h('button', { class: 'chip txt-step', type: 'button', role: 'radio', 'aria-label': `${label} text` }, h('span', { style: { fontSize: `${v * 0.0085}em` } }, 'Aa'));
    b.addEventListener('click', () => { cur = applyTextSize(v); sfx('tick'); draw(); window.dispatchEvent(new Event('resize')); });
    return b;
  });
  const draw = () => btns.forEach((b, i) => { const on = TEXT_STEPS[i][1] === cur; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); });
  draw();
  return h('div', { class: 'toggle-row' }, h('span', { class: 'toggle-label' }, h('span', { class: 'set-ico txt-ico', 'aria-hidden': 'true' }, 'A'), h('span', { class: 'set-txt' }, h('b', null, 'Text size'))), h('span', { class: 'set-adj', role: 'radiogroup', 'aria-label': 'Text size' }, ...btns));
}

export function openSettings(onClose?: () => void): void {
  const s = store.save.settings;
  const toggle = toggleRow;
  const slider = (label: string, icon: SetIcon, v: number, set: (v: number) => void) => {
    const r = h('input', { type: 'range', min: '0', max: '100', value: String(Math.round(v * 100)), 'aria-label': label });
    r.addEventListener('input', () => set(+r.value / 100));
    r.addEventListener('change', () => sfx('tick'));
    return h('div', { class: 'toggle-row' }, h('span', { class: 'toggle-label' }, setIcon(icon), h('span', { class: 'set-txt' }, h('b', null, label))), r);
  };
  const latency = h('span', { class: 'num' }, `${s.latencyMs} ms`);
  const adj = (d: number) => { const v = Math.max(-120, Math.min(200, store.save.settings.latencyMs + d)); store.setSettings({ latencyMs: v }); latency.textContent = `${v} ms`; };
  const minus = h('button', { class: 'chip', 'aria-label': 'Less offset', onclick: () => adj(-10) }, '−');
  const plus = h('button', { class: 'chip', 'aria-label': 'More offset', onclick: () => adj(10) }, '+');
  const sec = (title: string, ...rows: Child[]) => h('section', { class: 'set-sec' }, h('h3', null, title), ...rows);
  const body = h('div', { class: 'set-body scroll-y' },
    sec('Audio',
      toggle('All audio', 'speaker', !store.muted, (v) => store.toggleMute(!v)),
      slider('Music', 'music', s.music, (v) => store.setSettings({ music: v })),
      slider('Sound', 'burst', s.sfx, (v) => store.setSettings({ sfx: v })),
      slider('Voice', 'voice', s.voiceOff ? 0 : s.voice ?? 0.9, (v) => { store.setSettings({ voice: v, voiceOff: v <= 0 }); voPreview(); })),
    sec('Comfort',
      textSizeRow(),
      toggle('Haptics', 'haptics', s.haptics, (v) => store.setSettings({ haptics: v })),
      toggle('Reduced motion', 'motion', s.reducedMotion, (v) => { store.setFlag('motionChosen'); store.setSettings({ reducedMotion: v }); }),
      toggle('Screen flash', 'flash', s.flash, (v) => store.setSettings({ flash: v })),
      toggle('Screen shake', 'shake', s.shake, (v) => store.setSettings({ shake: v })),
      toggle('Shape glyphs', 'glyphs', !!store.save.flags.glyphs, (v) => store.setFlag('glyphs', v), 'Shapes on tiles, a color-blind aid')),
    sec('Timing',
      toggle('Timing assist', 'assist', s.timingAssist, (v) => store.setSettings({ timingAssist: v }), 'Wider windows, same loot'),
      h('div', { class: 'toggle-row tap-offset' }, h('span', { class: 'toggle-label' }, setIcon('latency'), h('span', { class: 'set-txt' }, h('b', null, 'Tap offset'))),
        h('span', { class: 'set-adj' }, minus, latency, plus)),
      button('Calibrate timing', 'plum sm wide', () => calibrate(() => openSettings(onClose)), 'hourglass')),
    progressSection());
  // Reset progress sat right above Done (critic P2-47): it moves into a closed 'Advanced' fold at the end of the list.
  const resetBtn = body.querySelector('.save-sec .btn.danger');
  if (resetBtn) {
    const note = body.querySelector('.save-sec .sv-note');
    body.append(h('details', { class: 'set-sec set-adv' }, h('summary', null, h('b', null, 'Advanced'), h('small', null, 'Reset progress')), resetBtn, note));
  }
  body.append(h('details', { class: 'set-sec set-adv set-credits' }, h('summary', null, h('b', null, 'Credits'), h('small', null, 'Ironvale')),
    h('p', { class: 'sv-note' }, 'Art, sound, music and voices made for Ironvale. Type: Cinzel and Barlow Semi Condensed, SIL Open Font License.')));
  openSheet({ title: 'Settings', cls: 'set-panel', body: [body], foot: [button('Done', 'wide', () => closeModal())], onClose });
}

/**
 * Spending is felt: whenever the token total drops, every token counter on screen rolls down from the old total to the new one.
 * (Gains fly in through `flyToCounter`, which owns its own count-up.)
 */
let tokensSeen: number | null = null;
export function watchTokenSpend(): void {
  store.subscribe(() => {
    const now = store.save.tokens, was = tokensSeen;
    tokensSeen = now;
    if (was === null || now >= was || store.reduced) return;
    // the screen may redraw its counter in answer to the same change: roll whatever stands there on the next frame
    requestAnimationFrame(() => document.querySelectorAll<HTMLElement>('#app [data-fly="tokens"]').forEach((c) => {
      const n = c.querySelector<HTMLElement>('.num');
      if (!n || !c.offsetParent || store.save.tokens !== now) return;
      countUp(n, was, now, 520, { format: (v) => compactNum(Math.round(v)) });
      c.animate([{ transform: 'none' }, { transform: 'scale(.93)', offset: 0.3 }, { transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.3,1.3,.5,1)' });
    }));
  });
  tokensSeen = store.save?.tokens ?? null;
}

/** Token counter pill used in page heads; `data-fly` marks it as the landing spot for coin fly-ins. */
export function tokenPill(tokens = store.save.tokens): HTMLElement {
  return h('div', { class: 'token-pill', 'data-fly': 'tokens', 'aria-label': `${tokens} tokens` }, h('span', { class: 'coin' }), h('b', { class: 'num' }, compactNum(tokens)));
}

export function statPill(icon: IconName, text: Child, cls = ''): HTMLElement {
  const ic = svg(ICONS[icon]); ic.style.cssText = 'width:24px;height:24px;color:var(--gold-hi);flex:none';
  return h('div', { class: 'pill ' + cls }, ic, h('span', { class: 'num' }, text));
}

/** Art key for an enemy (elite/novice variants share their base art). */
export function enemyArtKey(id: string): string {
  const base = baseEnemyId(id);
  if (has('enemy_' + base)) return 'enemy_' + base;
  return id === 'practice_dummy' ? 'enemy_practice_dummy' : 'enemy_c1_ward_cultist';
}

/** Three-star row; filled stars use gold, empty ones a dim socket. */
export function starRow(n: number, size = 18): HTMLElement {
  const row = h('span', { class: 'stars', 'aria-label': `${n} of 3 stars` });
  for (let i = 0; i < 3; i++) {
    const s = svg(ICONS.star, 'star' + (i < n ? ' on' : ''));
    s.style.width = s.style.height = `${size}px`;
    row.appendChild(s);
  }
  return row;
}

/**
 * Timing calibration, silent and visual: the exact sweep cursor from combat (same session, clock, lead and scale)
 * runs a handful of strikes; the player taps as it crosses the bright centre. The tap's position on the sweep clock
 * (latency 0) minus the centre is how late they tap; the trimmed mean of those offsets becomes `latencyMs`, which
 * the core folds into the sweep clock so the drawn cursor and the score move together, exactly as in a fight.
 */
export function calibrate(done: () => void): void {
  const TRIALS = 6, MIN_VALID = 4, LEAD_MIN = 8, LEAD_MAX = 34, LEAD_SAMPLES = 8;
  const pct = (x: number) => `${x * 100}%`;
  const probe = createStrikeSession(0, { latencyMs: 0 });
  const v0 = timingView(probe, 0);
  const sw = buildSweepScale({ good: v0.good, perfect: v0.perfect, label: 'Calibration scale: tap when the cursor crosses the bright centre', ready: false });
  const scale = sw.root;
  scale.classList.add('cal-scale');
  const dots = Array.from({ length: TRIALS }, () => h('i', { class: 'cal-dot' }));
  const status = h('p', { class: 'cal-status', 'aria-live': 'polite' }, 'Tap when the cursor crosses the bright centre.');
  const tapBtn = h('button', { class: 'btn gold big wide tbtn', type: 'button', 'aria-label': 'Tap' }, 'Tap');
  const cancel = button('Cancel', 'plum sm', () => closeModal());
  const panel = h('div', { class: 'panel cal-panel' }, ribbon('Calibrate', true), scale, h('div', { class: 'cal-dots', 'aria-hidden': 'true' }, ...dots), status, tapBtn, cancel);

  let raf = 0, alive = true;
  let sess = createStrikeSession(0, { latencyMs: 0 });
  let trial = -1, shownAt = 0, lastT = 0, started = false, finishedTrial = false;
  let lead = 17, leadLocked = false;
  const dts: number[] = [];
  const offsets: number[] = [];
  const measure = () => sw.measure();
  const place = (frac: number) => sw.place(frac);

  openModal(panel, { dismissable: false, onClose: () => { alive = false; cancelAnimationFrame(raf); sw.destroy(); done(); } });

  const finish = () => {
    cancelAnimationFrame(raf);
    tapBtn.remove(); cancel.remove();
    const valid = offsets.filter((o) => Math.abs(o) < 300).sort((a, b) => a - b);
    const row = h('div', { class: 'cal-actions' });
    if (valid.length < MIN_VALID) {
      status.textContent = 'Not enough clean taps. Try again, tapping as the cursor crosses the centre.';
      row.append(button('Try again', 'plum sm', () => { closeModal(); calibrate(done); }), button('Close', 'sm', () => closeModal()));
    } else {
      const core = valid.length >= 5 ? valid.slice(1, -1) : valid; // trim the best and worst tap
      const mean = core.reduce((a, b) => a + b, 0) / core.length;
      const v = Math.max(-120, Math.min(200, Math.round(mean / 5) * 5));
      store.setSettings({ latencyMs: v });
      status.textContent = v === 0 ? 'Perfectly in sync. Offset set to 0 ms.' : `Offset set to ${v > 0 ? '+' : ''}${v} ms.`;
      row.append(button('Done', 'wide', () => closeModal()));
    }
    panel.append(row);
  };

  const nextTrial = (t: number) => {
    trial++;
    if (trial >= TRIALS) { finish(); return; }
    sess = createStrikeSession(t, { latencyMs: 0 });
    started = false; finishedTrial = false;
    shownAt = t;
    status.textContent = `Strike ${trial + 1} of ${TRIALS}`;
    sw.reset(); sw.setStage('cue'); sw.setPass(0);
    place(0);
  };

  const loop = (ts: number) => {
    if (!alive) return;
    const t = Math.min(performance.now(), Math.max(ts, lastT));
    if (!leadLocked && t > lastT) {
      const dt = t - lastT;
      if (dt < 60) dts.push(dt);
      if (dts.length >= LEAD_SAMPLES) { const sorted = dts.slice().sort((a, b) => a - b); lead = Math.max(LEAD_MIN, Math.min(LEAD_MAX, sorted[sorted.length >> 1])); leadLocked = true; }
    }
    if (trial < 0) { measure(); nextTrial(t); }
    // the clock starts at the first PRESENTED frame of the prompt, as in combat
    if (!started) { started = true; sess = { ...sess, startedAt: t, lastFrameAt: t }; shownAt = t; }
    lastT = t;
    sess = frame(sess, t);
    const v = timingView(sess, t, lead);
    place(v.cursor);
    sw.setStage(v.stage); sw.setPass(v.leg);
    if (!finishedTrial && isFinished(sess, t)) {
      finishedTrial = true;
      const pl = sess.pulses[0];
      if (pl.tapT !== null) {
        const half = sess.sweepMs / 2;
        const off = pl.tapLeg % 2 === 0 ? pl.tapT - half : half - pl.tapT;
        offsets.push(off);
        dots[trial].classList.add('ok');
      } else dots[trial].classList.add('miss');
      nextTrial(t);
    }
    raf = requestAnimationFrame(loop);
  };

  const onTap = (ev: PointerEvent | KeyboardEvent) => {
    if (!alive || trial < 0 || trial >= TRIALS || finishedTrial) return;
    ev.preventDefault();
    const nowT = performance.now();
    const t = eventTime(ev.timeStamp, nowT, performance.timeOrigin);
    if (t < shownAt) return;
    const before = sess.pulses[0].resolvedAt;
    sess = tap(sess, t, lead);
    if (before === null && sess.pulses[0].resolvedAt !== null) {
      buzz(6);
      place(timingView(sess, t).cursor);
      sw.setStage('result'); sw.showResult(timingView(sess, t).grade ?? 'miss', '');
    } else if (timingView(sess, t).stage === 'cue') {
      status.textContent = 'Wait for the sweep, then tap at the centre.';
    }
    tapBtn.classList.add('pressed'); setTimeout(() => tapBtn.classList.remove('pressed'), 90);
  };
  tapBtn.addEventListener('pointerdown', (e) => onTap(e));
  tapBtn.addEventListener('keydown', (e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) onTap(e); });
  requestAnimationFrame(() => { measure(); raf = requestAnimationFrame(loop); });
}

/**
 * Segmented tab strip with one sliding indicator (css/motion.css `.tab-strip`). Equal-width tabs, so the indicator moves
 * by transform only and never measures. Tap sound and a light haptic are built in; `set` moves the indicator without a
 * rebuild. Items may carry a small caption (`sub`) and a notification dot.
 */
export function tabStrip<T extends string>(items: Array<{ id: T; label: string; sub?: string; dot?: boolean; aria?: string }>, active: T,
  onPick: (id: T) => void, cls = ''): { el: HTMLElement; set: (id: T, animate?: boolean) => void } {
  const ind = h('i', { class: 'ts-ind', 'aria-hidden': 'true' });
  const el = h('div', { class: 'tab-strip snap ' + cls, role: 'tablist', style: `--ts-n:${items.length}` }, ind);
  const btns = items.map((it) => {
    const b = h('button', { class: 'ts-tab', type: 'button', role: 'tab', 'data-id': it.id, 'aria-label': it.aria ?? null },
      h('b', null, it.label), it.sub ? h('small', { class: 'num' }, it.sub) : null, it.dot ? h('i', { class: 'ts-dot', 'aria-hidden': 'true' }) : null);
    b.addEventListener('click', () => { if (b.getAttribute('aria-selected') === 'true') return; unlockAudio(); sfx('tap'); buzz(6); set(it.id); onPick(it.id); });
    el.appendChild(b);
    return b;
  });
  const set = (id: T, animate = true) => {
    el.classList.toggle('snap', !animate);
    el.style.setProperty('--ts-i', String(Math.max(0, items.findIndex((x) => x.id === id))));
    btns.forEach((b, i) => b.setAttribute('aria-selected', String(items[i].id === id)));
  };
  set(active, false);
  // first paint without a slide; later changes glide
  requestAnimationFrame(() => el.classList.remove('snap'));
  return { el, set };
}
