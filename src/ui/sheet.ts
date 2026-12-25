/**
 * Bottom sheet: the one shape for "more detail" in the shell (unlock road, result details, settings, while you were away).
 * Built on `openModal`, so Back, Escape, the scrim tap and the history guard all work the same. On top of that the sheet can be
 * dragged down by its grabber or its header (or by the body when it is scrolled to the top) and flicked away.
 */
import { h, type Child } from './dom';
import { openModal, closeModal } from '../app/app';
import { store } from '../app/store';
import { sfx } from '../game/audio';

export interface SheetOpts {
  title: string;
  /** short line under the title */
  sub?: string;
  /** scrolling content */
  body: Child[];
  /** pinned at the bottom (one or two buttons) */
  foot?: Child[];
  cls?: string;
  /** node shown at the right of the header */
  aside?: Child;
  dismissable?: boolean;
  onClose?: () => void;
}

export function openSheet(o: SheetOpts): HTMLElement {
  const body = h('div', { class: 'sh-body scroll-y' }, ...o.body);
  const head = h('div', { class: 'sh-head' },
    h('span', { class: 'sh-grab', 'aria-hidden': 'true' }),
    h('div', { class: 'sh-titles' }, h('h2', { class: 'sh-title' }, o.title), o.sub ? h('p', { class: 'sh-sub' }, o.sub) : null),
    o.aside ?? null);
  const panel = h('div', { class: `sheet ${o.cls ?? ''}` }, head, body, o.foot?.length ? h('div', { class: 'sh-foot' }, ...o.foot) : null);
  openModal(panel, { dismissable: o.dismissable, onClose: o.onClose });
  const back = panel.parentElement;
  back?.classList.add('sheet-back');
  if (o.dismissable !== false && back) dragToDismiss(panel, head, body, back);
  return panel;
}

function dragToDismiss(panel: HTMLElement, head: HTMLElement, body: HTMLElement, back: HTMLElement): void {
  let g: { id: number; x: number; y: number; t: number; dy: number; on: boolean; fromHead: boolean } | null = null;
  const settle = (to: number, then?: () => void) => {
    const from = g?.dy ?? 0;
    g = null;
    panel.style.transform = '';
    back.style.removeProperty('--sheet-fade');
    if (store.reduced) { then?.(); return; }
    const a = panel.animate([{ transform: `translateY(${from}px)` }, { transform: `translateY(${to}px)` }], { duration: to ? 170 : 260, easing: to ? 'cubic-bezier(.4,0,1,1)' : 'cubic-bezier(.3,1.35,.5,1)', fill: to ? 'forwards' : 'none' });
    if (then) a.finished.then(then, then);
  };
  panel.addEventListener('pointerdown', (e) => {
    if (g || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const t = e.target as HTMLElement;
    if (t.closest('input, .modal-x')) return;
    const fromHead = head.contains(t);
    if (!fromHead && (!body.contains(t) || body.scrollTop > 0 || e.pointerType === 'mouse')) return;
    g = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), dy: 0, on: false, fromHead };
  });
  panel.addEventListener('pointermove', (e) => {
    if (!g || e.pointerId !== g.id) return;
    const dy = e.clientY - g.y, dx = e.clientX - g.x;
    if (!g.on) {
      if (dy < -6 || Math.abs(dx) > 14 || (!g.fromHead && body.scrollTop > 0)) { g = null; return; }
      if (dy < 9) return;
      g.on = true; g.t = performance.now(); g.y = e.clientY;
      panel.getAnimations().forEach((a) => a.cancel());
      panel.style.animation = 'none';
      try { panel.setPointerCapture(e.pointerId); } catch { /* a nicety */ }
      return;
    }
    g.dy = Math.max(0, dy);
    panel.style.transform = `translateY(${g.dy}px)`;
    back.style.setProperty('--sheet-fade', String(Math.max(0.15, 1 - g.dy / Math.max(1, panel.offsetHeight))));
  });
  // Safari and Chrome both hand a vertical pan to the scroller; a sheet at its top edge keeps the gesture for itself.
  body.addEventListener('touchmove', (e) => { if (g?.on) e.preventDefault(); }, { passive: false });
  const end = (e: PointerEvent, ok: boolean) => {
    if (!g || e.pointerId !== g.id) return;
    if (!g.on) { g = null; return; }
    const v = g.dy / Math.max(1, performance.now() - g.t);
    const swallow = (ev: Event) => { ev.stopPropagation(); ev.preventDefault(); };
    window.addEventListener('click', swallow, { capture: true, once: true });
    window.setTimeout(() => window.removeEventListener('click', swallow, true), 60);
    if (ok && (g.dy > panel.offsetHeight * 0.28 || (v > 0.65 && g.dy > 36))) { sfx('menuClose'); settle(panel.offsetHeight + 40, () => closeModal()); }
    else settle(0);
  };
  panel.addEventListener('pointerup', (e) => end(e, true));
  panel.addEventListener('pointercancel', (e) => end(e, false));
}
