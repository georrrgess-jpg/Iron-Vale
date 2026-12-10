import { h, svg, type Child } from './dom';
import { ICONS, type IconName } from './icons';
import { img, has } from '../game/assets';
import { sfx, buzz, unlockAudio } from '../game/audio';
import type { Rarity } from '../core/types';
import { getWeapon, getSkin, itemKind, itemName, itemRarity } from '../core/content/items';
import { store } from '../app/store';
import { HAMMER_MAX_CHARGES } from '../core/combat';
import { openModal, closeModal } from '../app/app';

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
  const b = h('button', { class: 'icon-btn ' + cls, 'aria-label': label, type: 'button' });
  b.innerHTML = ICONS[name];
  b.style.color = 'var(--gold-hi)';
  b.addEventListener('click', () => { unlockAudio(); sfx(name === 'back' ? 'back' : 'tap'); buzz(8); onClick(); });
  return b;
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
  if (isWeapon && key !== 'wpn_twin_fangs_pair' && opts.diagonal !== false) {
    Object.assign(im.style, { height: `${box * 1.18}px`, width: 'auto', transform: 'rotate(45deg)', filter: 'drop-shadow(0 4px 4px rgba(0,0,0,.45))' });
  } else if (isWeapon) {
    Object.assign(im.style, { maxHeight: `${box * 0.92}px`, maxWidth: `${box * 0.92}px`, filter: 'drop-shadow(0 4px 4px rgba(0,0,0,.45))' });
  } else {
    Object.assign(im.style, { height: `${box * 0.98}px`, width: 'auto', objectFit: 'contain', filter: 'drop-shadow(0 4px 4px rgba(0,0,0,.45))' });
  }
  if (opts.locked) im.style.filter = 'brightness(.25) saturate(0)';
  wrap.appendChild(im);
  return wrap;
}

export function itemCard(id: string, o: { selected?: boolean; locked?: boolean; isNew?: boolean; size?: number; label?: string; onClick?: () => void; lockText?: string }): HTMLElement {
  const r = itemRarity(id) ?? 'common';
  const size = o.size ?? 96;
  const card = h('button', { class: `card r-${r}` + (o.selected ? ' sel' : '') + (o.locked ? ' locked' : ''), type: 'button', 'aria-pressed': o.selected ? 'true' : 'false' });
  card.appendChild(itemArt(id, size, { locked: o.locked }));
  if (o.lockText) {
    const lt = h('div', { class: 'card-lock' });
    lt.appendChild(svg(ICONS.lock, 'ico'));
    lt.appendChild(h('span', null, o.lockText));
    card.appendChild(lt);
  }
  card.appendChild(h('span', { class: 'name' }, o.label ?? itemName(id)));
  if (o.label !== '???') card.appendChild(h('span', { class: 'rlabel' }, r));
  if (o.isNew) card.appendChild(h('span', { class: 'new' }, 'NEW'));
  if (o.onClick) card.addEventListener('click', () => { sfx('tap'); buzz(8); o.onClick!(); });
  return card;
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
/**
 * A settings switch whose whole row (label + switch, at least 52 px tall) is the hit target (F-19).
 * The row is the role=switch button; the pill on the right is decoration.
 */
export function toggleRow(label: string, icon: IconName, on: boolean, set: (v: boolean) => void): HTMLElement {
  const knob = h('span', { class: 'toggle' + (on ? ' on' : ''), 'aria-hidden': 'true' });
  const ic = svg(ICONS[icon]); ic.style.cssText = 'width:24px;height:24px;color:var(--gold-hi);flex:none';
  const row = h('button', { class: 'toggle-row toggle-btn', type: 'button', role: 'switch', 'aria-checked': String(on) },
    h('span', { class: 'toggle-label' }, ic, h('span', null, label)), knob);
  row.addEventListener('click', () => {
    const v = row.getAttribute('aria-checked') !== 'true';
    row.setAttribute('aria-checked', String(v)); knob.classList.toggle('on', v);
    set(v); sfx('tap');
  });
  return row;
}

export function openSettings(onClose?: () => void): void {
  const s = store.save.settings;
  const toggle = toggleRow;
  const slider = (label: string, icon: IconName, v: number, set: (v: number) => void) => {
    const r = h('input', { type: 'range', min: '0', max: '100', value: String(Math.round(v * 100)), 'aria-label': label });
    r.addEventListener('input', () => set(+r.value / 100));
    r.addEventListener('change', () => sfx('tick'));
    const ic = svg(ICONS[icon]); ic.style.cssText = 'width:24px;height:24px;color:var(--gold-hi)';
    return h('div', { class: 'toggle-row' }, h('span', { style: { display: 'flex', alignItems: 'center', gap: '10px' } }, ic, label), r);
  };
  const latency = h('span', { class: 'num' }, `${s.latencyMs} ms`);
  const adj = (d: number) => { const v = Math.max(-120, Math.min(200, store.save.settings.latencyMs + d)); store.setSettings({ latencyMs: v }); latency.textContent = `${v} ms`; };
  const minus = h('button', { class: 'chip', 'aria-label': 'Less offset', onclick: () => adj(-10) }, '−');
  const plus = h('button', { class: 'chip', 'aria-label': 'More offset', onclick: () => adj(10) }, '+');
  const panel = h('div', { class: 'panel', style: { display: 'flex', flexDirection: 'column', gap: '8px' } },
    ribbon('Settings', true),
    toggle('Sound', 'sound', !store.muted, (v) => store.toggleMute(!v)),
    slider('Music', 'sound', s.music, (v) => store.setSettings({ music: v })),
    slider('Effects', 'sound', s.sfx, (v) => store.setSettings({ sfx: v })),
    toggle('Haptics', 'haptics', s.haptics, (v) => store.setSettings({ haptics: v })),
    toggle('Reduced motion', 'eye', s.reducedMotion, (v) => { store.setFlag('motionChosen'); store.setSettings({ reducedMotion: v }); }),
    toggle('Screen flash', 'bolt', s.flash, (v) => store.setSettings({ flash: v })),
    toggle('Screen shake', 'swords', s.shake, (v) => store.setSettings({ shake: v })),
    toggle('Shape glyphs on tiles (color-blind aid)', 'eye', !!store.save.flags.glyphs, (v) => store.setFlag('glyphs', v)),
    toggle('Timing assist (wider windows, same loot)', 'hourglass', s.timingAssist, (v) => store.setSettings({ timingAssist: v })),
    h('div', { class: 'toggle-row' }, h('span', null, 'Tap latency offset'), h('span', { style: { display: 'flex', alignItems: 'center', gap: '8px' } }, minus, latency, plus)),
    button('Calibrate timing', 'plum sm wide', () => calibrate(() => openSettings(onClose)), 'hourglass'),
    button('Done', 'wide', () => closeModal()),
  );
  openModal(panel, { onClose });
}

export function statPill(icon: IconName, text: Child, cls = ''): HTMLElement {
  const ic = svg(ICONS[icon]); ic.style.cssText = 'width:24px;height:24px;color:var(--gold-hi);flex:none';
  return h('div', { class: 'pill ' + cls }, ic, h('span', { class: 'num' }, text));
}

/** Art key for an enemy (elite/novice variants share their base art). */
export function enemyArtKey(id: string): string {
  const base = id.replace(/_(elite|novice)$/, '');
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

/** Tap-along calibration: 10 beats, median offset of the taps (ignoring outliers) becomes the latency setting. */
export function calibrate(done: () => void): void {
  const N = 10, GAP = 700;
  const pulse = h('div', { class: 'cal-pulse' });
  const status = h('p', { class: 'cal-status' }, 'Tap the button on every beat.');
  const tapBtn = h('button', { class: 'btn gold big wide', type: 'button' }, 'Tap');
  const panel = h('div', { class: 'panel cal-panel' }, ribbon('Calibrate', true), pulse, status, tapBtn);
  const timers: number[] = [];
  openModal(panel, { dismissable: false, onClose: () => { timers.forEach((t) => clearTimeout(t)); done(); } });
  const beats: number[] = [];
  const taps: number[] = [];
  const start = performance.now() + 900;
  for (let i = 0; i < N; i++) {
    beats.push(start + i * GAP);
    timers.push(window.setTimeout(() => {
      sfx('cue');
      pulse.classList.remove('on'); void pulse.offsetWidth; pulse.classList.add('on');
      status.textContent = `Beat ${i + 1} / ${N}`;
    }, start + i * GAP - performance.now()));
  }
  tapBtn.addEventListener('pointerdown', (e) => { e.preventDefault(); taps.push(e.timeStamp); buzz(5); });
  timers.push(window.setTimeout(() => {
    const offs = taps.map((t) => { let best = Infinity; for (const b of beats) if (Math.abs(t - b) < Math.abs(best)) best = t - b; return best; })
      .filter((o) => Math.abs(o) < 300).sort((a, b) => a - b);
    if (offs.length < 5) {
      status.textContent = 'Not enough taps on the beat. Try again.';
    } else {
      const med = offs[Math.floor(offs.length / 2)];
      const v = Math.max(-120, Math.min(200, Math.round(med / 5) * 5));
      store.setSettings({ latencyMs: v });
      status.textContent = `Offset set to ${v} ms.`;
    }
    tapBtn.replaceWith(button('Done', 'wide', () => closeModal()));
  }, start + N * GAP + 300 - performance.now()));
}
