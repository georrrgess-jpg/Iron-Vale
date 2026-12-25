/**
 * Battle HUD, elements and ultimate: the four element meters that flank the board, the ultimate slot beside the hero
 * skill, the foe's status chips, the surge line, the ultimate's cut-in and the "Elements" sheet.
 * Presentation only: every number comes from core/elements.ts, core/ultimates.ts and combat.ts. The meters live in the
 * free gutters beside the board, so they never cover it and never cost it height.
 */
import { h, svg, anim } from './dom';
import { ICONS } from './icons';
import { elementSvg, ELEMENT_COLOR } from './element_icons';
import { button } from './components';
import { openModal, closeModal, app } from '../app/app';
import {
  ELEMENTS, ELEMENT_IDS, ELEMENT_MAX, REACTIONS, surgeText, type ArenaTwist, type ElementId, type FoeStatus, type ReactionId, type SurgeEffect,
} from '../core/elements';
import { ULTIMATES, ULT_MAX } from '../core/ultimates';
import type { HeroId } from '../core/types';

export const glyph = (id: ElementId): HTMLElement => svg(elementSvg(id), `el-ico el-${id}`);
const vars = (id: ElementId): Record<string, string> => {
  const c = ELEMENT_COLOR[id];
  return { '--e': c.face, '--eh': c.hi, '--el': c.lo, '--er': c.rgb };
};
const styled = <T extends HTMLElement>(el: T, v: Record<string, string>): T => { for (const [k, x] of Object.entries(v)) el.style.setProperty(k, x); return el; };

// ---------------------------------------------------------------- the four meters

interface Meter { root: HTMLElement; fill: HTMLElement; ghost: HTMLElement; socket: HTMLElement; f: number; armed: boolean; g: number }

/** Two slim rails, one in each gutter of the board: Frost and Ember on the left, Storm and Ward on the right. */
export class ElementRails {
  readonly left: HTMLButtonElement;
  readonly right: HTMLButtonElement;
  private m = {} as Record<ElementId, Meter>;

  constructor(onTap: () => void, private reduced: () => boolean) {
    const rail = (side: 'l' | 'r', ids: ElementId[]) => {
      const b = h('button', { class: `el-rail ${side}`, type: 'button', 'aria-haspopup': 'dialog', onclick: onTap }, ...ids.map((id) => {
        const fill = h('i', { class: 'fill' }), ghost = h('i', { class: 'ghost' });
        const socket = h('span', { class: 'sock' }, h('i', { class: 'halo' }), glyph(id));
        const root = styled(h('span', { class: 'em' }, h('span', { class: 'tube' }, ghost, fill), socket), vars(id));
        this.m[id] = { root, fill, ghost, socket, f: 0, armed: false, g: 0 };
        return root;
      }));
      return b;
    };
    this.left = rail('l', ['frost', 'ember']);
    this.right = rail('r', ['storm', 'ward']);
  }

  socket(id: ElementId): HTMLElement { return this.m[id].socket; }

  /** `armed` elements surge with this turn's strike: their tube stays full and lit until then. */
  update(charge: Record<ElementId, number> | undefined, armed: readonly ElementId[]): void {
    for (const id of ELEMENT_IDS) {
      const m = this.m[id], on = armed.includes(id), v = charge?.[id] ?? 0;
      const f = on ? 1 : Math.max(0, Math.min(1, v / ELEMENT_MAX));
      if (f !== m.f) {
        if (f > m.f && !this.reduced()) void anim(m.socket, [{ transform: 'scale(1)' }, { transform: `scale(${on ? 1.5 : 1.2})`, offset: 0.4 }, { transform: 'scale(1)' }], { duration: on ? 420 : 240, easing: 'ease-out' });
        m.f = f;
        m.fill.style.transform = `scaleY(${f})`;
        m.root.classList.toggle('some', f > 0);
      }
      if (on !== m.armed) { m.armed = on; m.root.classList.toggle('armed', on); }
    }
    this.ghost();
    const say = (ids: ElementId[]) => ids.map((id) => `${ELEMENTS[id].name} ${armed.includes(id) ? 'ready' : `${Math.floor(charge?.[id] ?? 0)} of ${ELEMENT_MAX}`}`).join(', ');
    this.left.setAttribute('aria-label', `Elements: ${say(['frost', 'ember'])}`);
    this.right.setAttribute('aria-label', `Elements: ${say(['storm', 'ward'])}`);
  }

  /** While a piece hovers over a clear: what each meter would gain (no argument: nothing). */
  ghost(gains?: Partial<Record<ElementId, number>>, fills?: readonly ElementId[]): void {
    for (const id of ELEMENT_IDS) {
      const m = this.m[id], g = gains?.[id] ? Math.min(1, m.f + gains[id]! / ELEMENT_MAX) : 0;
      if (g === m.g) continue;
      m.g = g;
      m.ghost.style.transform = `scaleY(${g})`;
      m.root.classList.toggle('will', !!fills?.includes(id));
    }
  }

  /** The strike lets the element go: the socket flares and the tube empties. */
  release(id: ElementId): void {
    if (this.reduced()) return;
    const s = this.m[id].socket;
    void anim(s, [{ transform: 'scale(1)', filter: 'brightness(1)' }, { transform: 'scale(1.7)', filter: 'brightness(2)', offset: 0.3 }, { transform: 'scale(1)', filter: 'brightness(1)' }], { duration: 460, easing: 'ease-out' });
  }
}

// ---------------------------------------------------------------- the ultimate slot

/** The ultimate's place in the footer never moves or resizes: a dark charging plate becomes the big ULTIMATE button. */
export class UltButton {
  readonly el: HTMLButtonElement;
  private bar = h('i');
  private pct = h('b', { class: 'num' }, '0%');
  private shown = -1;
  private ready = false;

  constructor(private hero: HeroId, art: string, onTap: () => void, private reduced: () => boolean) {
    const u = ULTIMATES[hero];
    const face = h('span', { class: 'ult-face' }, h('i'));
    (face.firstElementChild as HTMLElement).style.backgroundImage = art ? `url("${art}")` : '';
    this.el = h('button', { class: 'ult-btn', type: 'button', onclick: onTap },
      h('i', { class: 'ult-glow', 'aria-hidden': 'true' }),
      h('span', { class: 'ult-body' }, h('i', { class: 'ult-shine', 'aria-hidden': 'true' }), face,
        h('span', { class: 'ult-txt' }, h('span', { class: 'ult-big' }, 'Ultimate'), h('span', { class: 'ult-name' }, u.name), h('span', { class: 'ult-meter' }, h('span', { class: 'ult-bar' }, this.bar), this.pct))));
  }

  update(charge: number, usable: boolean): void {
    const v = Math.max(0, Math.min(ULT_MAX, charge)), ready = v >= ULT_MAX, u = ULTIMATES[this.hero];
    if (v !== this.shown) {
      this.bar.style.transform = `scaleX(${v / ULT_MAX})`;
      this.pct.textContent = `${Math.floor(v)}%`;
      if (this.shown >= 0 && v > this.shown && !ready && !this.reduced()) { this.el.classList.remove('gain'); void this.el.offsetWidth; this.el.classList.add('gain'); }
      this.shown = v;
    }
    if (ready !== this.ready) {
      this.ready = ready;
      this.el.classList.toggle('ready', ready);
      if (ready && !this.reduced()) void anim(this.el, [{ transform: 'scale(.86)' }, { transform: 'scale(1.08)', offset: 0.45 }, { transform: 'scale(1)' }], { duration: 460, easing: 'cubic-bezier(.2,.9,.3,1.2)' });
    }
    this.el.classList.toggle('off', ready && !usable);
    this.el.setAttribute('aria-disabled', String(!ready || !usable));
    this.el.setAttribute('aria-label', ready ? `Ultimate ready: ${u.name}. ${u.text}` : `Ultimate ${u.name}, ${Math.floor(v)} percent charged. ${u.text}`);
  }
}

// ---------------------------------------------------------------- chips and lines

/** Status chips of the foe (Burn, Chill, Frozen, Stunned): icon, number, turns; each explains itself on a tap. */
export function foeChip(st: FoeStatus, tip: (text: string) => void): HTMLElement {
  const el: ElementId = st.id === 'burn' ? 'ember' : 'frost';
  const [text, say] = st.id === 'burn' ? [`${st.amount}×${st.turns}`, `Burn: ${st.amount} damage at the end of each turn, ${st.turns} more ${st.turns === 1 ? 'turn' : 'turns'}.`]
    : st.id === 'chill' ? [`−${Math.round(st.amount * 100)}%`, `Chill: its next attack is ${Math.round(st.amount * 100)}% weaker.`]
      : st.id === 'frozen' ? ['Frozen', 'Frozen: it loses this move.'] : ['Stunned', 'Stunned: it loses this move.'];
  return styled(h('button', { class: `tag fst st-${st.id}`, type: 'button', 'aria-label': say, onclick: (e: Event) => { e.stopPropagation(); tip(say); } },
    st.id === 'stunned' ? svg(ICONS.hourglass, 'ico') : glyph(el), h('b', { class: 'num' }, text)), vars(el));
}

/** What the ready surges will do with this strike, as one sentence. */
export function surgeSay(list: readonly SurgeEffect[], reaction?: ReactionId): string {
  const s = list.map((e) => `${ELEMENTS[e.element].name} surge: ${surgeText(e)}.`).join(' ');
  return reaction ? `${s} ${REACTIONS[reaction].name}: ${REACTIONS[reaction].text}` : s;
}

/** One plain sentence in the surge line's shape (what an ultimate leaves behind). */
export const sayLine = (text: string, tint: ElementId): HTMLElement => styled(h('div', { class: 'surge-line say', role: 'status' }, h('span', { class: 'sl-t' }, h('b', { class: 'display' }, text))), vars(tint));

/** The surge line across the top of the resting board: glyphs, a title (the reaction's name when there is one) and one plain effect. */
export function surgeLine(list: ReadonlyArray<{ element: ElementId; weak: boolean; text: string }>, reaction?: ReactionId): HTMLElement {
  const title = reaction ? REACTIONS[reaction].name : `${ELEMENTS[list[0].element].name} surge`;
  const texts = list.map((x) => x.text);
  const weak = list.some((x) => x.weak);
  return styled(h('div', { class: `surge-line${reaction ? ' rx' : ''}`, role: 'status' },
    h('span', { class: 'sl-g' }, ...list.slice(0, 4).map((x) => glyph(x.element))),
    h('span', { class: 'sl-t' }, h('b', { class: 'display' }, title), h('span', null, reaction === 'freeze' ? 'The foe loses its next move' : texts.slice(0, 2).join(' · ')),
      weak ? h('em', null, 'Weak! +50%') : null)), vars(list[list.length - 1].element));
}

// ---------------------------------------------------------------- the ultimate's cut-in

/**
 * A fighting-game cut-in inside the arena: a slanted band sweeps in with the hero's portrait, the ultimate's name slams
 * across it, then everything clears for the blow. Resolves when the blow should land. A tap skips straight to it.
 */
export function ultCutIn(arena: HTMLElement, o: { hero: HeroId; art: string; ms: number; reduced: boolean; onSkip?: () => void }): Promise<void> {
  const u = ULTIMATES[o.hero];
  const face = h('i', { class: 'uc-face' });
  if (o.art) face.style.backgroundImage = `url("${o.art}")`;
  const name = h('div', { class: 'uc-name' }, h('small', null, 'Ultimate'), h('b', { class: 'display' }, u.name));
  const band = h('div', { class: 'uc-band' }, h('i', { class: 'uc-lines' }), face, name);
  const root = h('div', { class: `ult-cut h-${o.hero}`, role: 'status', 'aria-label': `${u.name}. ${u.text}` }, h('i', { class: 'uc-dim' }), band, h('i', { class: 'uc-flash' }));
  arena.appendChild(root);
  const A: Animation[] = [];
  const t = o.ms, ease = 'cubic-bezier(.16,.9,.24,1)';
  if (o.reduced) A.push(root.animate([{ opacity: 0 }, { opacity: 1, offset: 0.15 }, { opacity: 1, offset: 0.85 }, { opacity: 0 }], { duration: t }));
  else {
    A.push((root.querySelector('.uc-dim') as HTMLElement).animate([{ opacity: 0 }, { opacity: 1, offset: 0.12 }, { opacity: 1, offset: 0.86 }, { opacity: 0 }], { duration: t, fill: 'both' }));
    A.push(band.animate([{ transform: 'translateX(-112%) skewY(-6deg)' }, { transform: 'translateX(0) skewY(-6deg)', offset: 0.16, easing: 'linear' }, { transform: 'translateX(1.5%) skewY(-6deg)', offset: 0.84, easing: 'cubic-bezier(.6,0,.9,.4)' }, { transform: 'translateX(112%) skewY(-6deg)' }], { duration: t, easing: ease, fill: 'both' }));
    A.push(face.animate([{ transform: 'translateX(-30%) scale(1.12)' }, { transform: 'translateX(0) scale(1.06)', offset: 0.24, easing: 'linear' }, { transform: 'translateX(4%) scale(1)' }], { duration: t, easing: ease, fill: 'both' }));
    A.push(name.animate([{ transform: 'translateX(60%) scale(1.7)', opacity: 0 }, { transform: 'translateX(60%) scale(1.7)', opacity: 0, offset: 0.12 }, { transform: 'translateX(0) scale(1)', opacity: 1, offset: 0.28, easing: 'linear' }, { transform: 'translateX(-3%) scale(1)', opacity: 1 }], { duration: t, easing: ease, fill: 'both' }));
    A.push((root.querySelector('.uc-lines') as HTMLElement).animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-50%)' }], { duration: t, easing: 'linear' }));
  }
  let skipped = false;
  root.addEventListener('pointerdown', (e) => { e.stopPropagation(); if (skipped) return; skipped = true; o.onSkip?.(); A.forEach((a) => a.finish()); });
  return Promise.all(A.map((a) => a.finished.catch(() => undefined))).then(() => { root.remove(); });
}

// ---------------------------------------------------------------- the Elements sheet

export interface ElementSheetData {
  charge?: Record<ElementId, number>;
  armed: readonly ElementId[];
  /** this fight's exact numbers */
  effect: (id: ElementId) => SurgeEffect;
  foe: string;
  arena: ArenaTwist | null;
  reaction?: ReactionId;
}
const REACTION_PAIR: Record<ReactionId, ElementId[]> = { shatter: ['frost', 'ember'], wildfire: ['ember', 'storm'], freeze: ['frost', 'storm'], bulwark: ['ward'] };

/** Tapping a meter: what each colour does right now, how full it is, and the four reactions. */
export function openElementSheet(d: ElementSheetData): void {
  const row = (id: ElementId) => {
    const e = d.effect(id), on = d.armed.includes(id), v = Math.floor(d.charge?.[id] ?? 0);
    return styled(h('div', { class: `es-row${on ? ' on' : ''}` }, h('span', { class: 'es-g' }, glyph(id)),
      h('span', { class: 'es-t' }, h('b', null, ELEMENTS[id].name, e.weak ? h('em', { class: 'es-weak' }, 'Weakness') : e.resisted ? h('em', { class: 'es-res' }, 'Resisted') : null), h('span', null, surgeText(e))),
      h('span', { class: 'es-n num' }, on ? 'Ready' : `${v}/${ELEMENT_MAX}`)), vars(id));
  };
  const rx = (id: ReactionId) => h('div', { class: `es-rx${d.reaction === id ? ' on' : ''}` }, h('span', { class: 'es-pair' }, ...REACTION_PAIR[id].map(glyph), id === 'bulwark' ? h('small', null, '+ any') : null),
    h('span', { class: 'es-t' }, h('b', null, REACTIONS[id].name), h('span', null, REACTIONS[id].text)));
  const box = h('section', { class: 'panel dh-sheet es-sheet', 'aria-label': 'Elements' },
    h('i', { class: 'dh-grab', 'aria-hidden': 'true' }), h('h2', { class: 'dh-title' }, 'Elements'),
    h('p', { class: 'es-lead' }, `Clear ${ELEMENT_MAX} tiles of a colour and it surges with your strike.`),
    h('div', { class: 'dh-body scroll-y es-body' }, ...ELEMENT_IDS.map(row),
      d.arena ? h('div', { class: 'es-arena' }, h('b', null, d.arena.name), h('span', null, d.arena.text)) : null,
      h('h3', { class: 'es-h' }, 'Two surges in one turn react'), ...(['shatter', 'wildfire', 'freeze', 'bulwark'] as ReactionId[]).map(rx)),
    h('div', { class: 'dh-foot' }, h('span'), button('Got it', 'sm', () => closeModal())));
  openModal(box);
  app.modalLayer?.classList.add('dh-back');
}
