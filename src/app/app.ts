/**
 * Screen router. Main tabs (Home, Campaign, Heroes, Collection) are roots; other screens push on
 * top and pop back, preserving the previous screen's DOM (selection + scroll position survive).
 */
import { h, clear } from '../ui/dom';
import { ICONS } from '../ui/icons';
import { sfx, buzz } from '../game/audio';
import { store } from './store';

export interface Screen {
  el: HTMLElement;
  /** called when shown (first time and on return) */
  onShow?: () => void;
  onHide?: () => void;
  onDestroy?: () => void;
  /** hardware back / Escape; return true if handled */
  onBack?: () => boolean;
  /** a cached tab screen re-opened with new params (e.g. Collection focused on an item) */
  onParams?: (params: Record<string, unknown>) => void;
  tab?: Tab;
}
export type Tab = 'home' | 'campaign' | 'heroes' | 'collection';
export type ScreenFactory = (params?: Record<string, unknown>) => Screen;

const registry = new Map<string, ScreenFactory>();
export function register(name: string, f: ScreenFactory): void { registry.set(name, f); }

type Enter = 'tab' | 'push' | 'pop' | 'plain';

class App {
  root!: HTMLElement;
  stack: Array<{ name: string; screen: Screen }> = [];
  modalLayer: HTMLElement | null = null;
  /**
   * Main tab roots are kept alive while hidden, so switching tabs keeps selection, filters and scroll
   * position and does not rebuild scene art. Hidden screens are display:none, which also stops their
   * CSS loops; screens stop their own timers in onHide.
   */
  private tabCache = new Map<string, Screen>();

  mount(root: HTMLElement): void {
    this.root = root;
    this.watchToasts(root);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') this.back(); });
    // iOS only applies :active (press compression) when a touch listener exists.
    document.addEventListener('touchstart', () => undefined, { passive: true });
  }

  get top(): Screen | undefined { return this.stack[this.stack.length - 1]?.screen; }
  get topName(): string | undefined { return this.stack[this.stack.length - 1]?.name; }

  private create(name: string, params?: Record<string, unknown>): Screen {
    const f = registry.get(name);
    if (!f) throw new Error('no screen ' + name);
    const s = f(params);
    s.el.classList.add('screen');
    return s;
  }

  /** Cacheable = a main tab opened as a root (not a pushed variant such as Collection from the preview). */
  private cacheable(name: string, params?: Record<string, unknown>): boolean {
    return ['home', 'campaign', 'heroes', 'collection'].includes(name) && !params?.pushed;
  }

  /** Replace the whole stack with one screen (used for tabs and major transitions). */
  reset(name: string, params?: Record<string, unknown>): void {
    if (this.stack.length === 1 && this.topName === name && this.cacheable(name, params)) {
      if (params) this.top!.onParams?.(params);
      this.top!.onShow?.();
      return;
    }
    const old = this.stack.slice();
    this.stack = [];
    let s = this.cacheable(name, params) ? this.tabCache.get(name) : undefined;
    const reused = !!s;
    if (!s) {
      s = this.create(name, params);
      if (this.cacheable(name, params)) this.tabCache.set(name, s);
    } else if (params) s.onParams?.(params);
    this.stack.push({ name, screen: s });
    const fromTab = old.length > 0 && old.every((o) => !!o.screen.tab);
    this.show(s, old.map((o) => o.screen), fromTab || reused ? 'tab' : 'plain');
  }

  push(name: string, params?: Record<string, unknown>): void {
    const prev = this.top;
    const s = this.create(name, params);
    this.stack.push({ name, screen: s });
    if (prev) this.hide(prev);
    this.attach(s, 'push');
  }

  /** Replace the top screen. */
  replace(name: string, params?: Record<string, unknown>): void {
    const old = this.stack.pop();
    const s = this.create(name, params);
    this.stack.push({ name, screen: s });
    this.show(s, old ? [old.screen] : [], 'plain');
  }

  pop(): void {
    if (this.stack.length <= 1) return;
    const old = this.stack.pop()!;
    this.exit(old.screen);
    this.attach(this.top!, 'pop');
  }

  back(): void {
    if (this.modalLayer) { closeModal(); return; }
    if (this.top?.onBack?.()) return;
    if (this.stack.length > 1) sfx('back');
    this.pop();
  }

  /** Drop cached tab screens (e.g. after a save wipe). */
  clearCache(): void {
    for (const [, s] of this.tabCache) if (!this.stack.some((x) => x.screen === s)) { s.onDestroy?.(); s.el.remove(); }
    this.tabCache.clear();
  }

  /** Scroll offsets of a parked screen: display:none drops them, so they are saved and put back. */
  private scrolls = new WeakMap<HTMLElement, Array<[Element, number, number]>>();
  private saveScroll(s: Screen): void {
    const list: Array<[Element, number, number]> = [];
    s.el.querySelectorAll('*').forEach((e) => { if (e.scrollTop || e.scrollLeft) list.push([e, e.scrollLeft, e.scrollTop]); });
    this.scrolls.set(s.el, list);
  }
  private restoreScroll(s: Screen): void {
    const list = this.scrolls.get(s.el);
    if (!list) return;
    this.scrolls.delete(s.el);
    const put = () => list.forEach(([e, x, y]) => { if (e.isConnected) { e.scrollLeft = x; e.scrollTop = y; } });
    put();
    requestAnimationFrame(put);
  }

  // ---------------- toasts (F-21) ----------------
  /**
   * Toasts belong to the screen that raised them. A toast is stamped (in a microtask) once the task that
   * created it is over; on the next screen change every stamped toast is removed. A toast raised in the
   * same task as the navigation (e.g. "Practice ended" then replace) is not stamped yet and survives.
   * Each toast is placed just below the visible screen's header ribbon / top bar instead of over it.
   */
  private watchToasts(root: HTMLElement): void {
    new MutationObserver((recs) => {
      for (const r of recs) r.addedNodes.forEach((n) => {
        if (!(n instanceof HTMLElement) || !n.classList.contains('toast')) return;
        n.dataset.stamped = '1';
        this.placeToast(n);
      });
    }).observe(root, { childList: true });
  }

  private clearToasts(): void {
    this.root?.querySelectorAll<HTMLElement>(':scope > .toast[data-stamped]').forEach((t) => t.remove());
  }

  /** Bottom of the visible screen's header (ribbon, title bar, combat top bar) in root coordinates. */
  private headerBottom(): number {
    const scr = this.top?.el;
    if (!scr || !this.root) return 0;
    const rootTop = this.root.getBoundingClientRect().top;
    const limit = Math.min(200, window.innerHeight * 0.3);
    let bottom = 0;
    scr.querySelectorAll<HTMLElement>('.ribbon-wrap, .ribbon, .rw-top, .jr-head, .jr-tabs, .col-head, .col-filters, .pv-head, .cb-top, .home-top, .hs-head, .cmp-head, header').forEach((e) => {
      const b = e.getBoundingClientRect();
      if (!b.height || b.top - rootTop > limit) return;
      bottom = Math.max(bottom, Math.min(b.bottom - rootTop, limit));
    });
    return bottom;
  }

  private placeToast(t: HTMLElement): void {
    const y = this.headerBottom();
    if (y > 0) t.style.top = `${Math.round(y + 8)}px`;
  }

  private attach(s: Screen, how: Enter): void {
    this.clearToasts();
    s.el.style.display = '';
    if (!s.el.isConnected) this.root.appendChild(s.el);
    s.el.classList.remove('screen-enter', 'tab-enter', 'push-enter', 'pop-enter', 'screen-exit');
    void s.el.offsetWidth;
    s.el.classList.add('screen-enter');
    if (how !== 'plain') s.el.classList.add(how + '-enter');
    if (s.tab) {
      // Tab bar is rebuilt on every show so its NEW dots reflect the current save.
      const fresh = tabBar(s.tab);
      const cur = s.el.querySelector(':scope > .tabbar');
      if (cur) cur.replaceWith(fresh);
      else if (!s.el.classList.contains('pushed')) s.el.appendChild(fresh);
    }
    s.onShow?.();
    this.restoreScroll(s);
  }

  private hide(s: Screen): void {
    s.onHide?.();
    this.saveScroll(s);
    s.el.style.display = 'none';
  }

  private show(s: Screen, olds: Screen[], how: Enter): void {
    olds.filter((o) => o !== s).forEach((o) => this.exit(o));
    this.attach(s, how);
  }

  private exit(s: Screen): void {
    const cached = [...this.tabCache.values()].includes(s);
    if (s.el.style.display === 'none') {
      if (!cached) { s.onDestroy?.(); s.el.remove(); }
      return;
    }
    s.onHide?.();
    if (cached) {
      this.saveScroll(s);
      // Cross-fade out quickly, then park the screen hidden.
      s.el.classList.remove('screen-enter', 'tab-enter', 'push-enter', 'pop-enter');
      s.el.classList.add('screen-exit');
      window.setTimeout(() => { if (!this.stack.some((x) => x.screen === s)) { s.el.style.display = 'none'; s.el.classList.remove('screen-exit'); } }, 120);
      return;
    }
    s.onDestroy?.();
    s.el.classList.remove('screen-enter', 'tab-enter', 'push-enter', 'pop-enter');
    s.el.classList.add('screen-exit');
    window.setTimeout(() => s.el.remove(), 130);
  }
}

export const app = new App();

// ---------------- tab bar ----------------
const TABS: Array<{ id: Tab; label: string; icon: keyof typeof ICONS; screen: string }> = [
  { id: 'home', label: 'Home', icon: 'home', screen: 'home' },
  { id: 'campaign', label: 'Campaign', icon: 'campaign', screen: 'campaign' },
  { id: 'heroes', label: 'Heroes', icon: 'heroes', screen: 'heroes' },
  { id: 'collection', label: 'Collection', icon: 'collection', screen: 'collection' },
];

export function tabBar(active: Tab): HTMLElement {
  const s = store.save;
  const dots: Partial<Record<Tab, boolean>> = {
    home: s.chests.length > 0,
    heroes: s.newItems.some((i) => i.includes('_') ? i.split('_')[0] && s.ownedSkins.includes(i) : s.unlockedHeroes.includes(i as never)),
    collection: s.newItems.some((i) => s.ownedWeapons.includes(i)),
  };
  return h('nav', { class: 'tabbar', 'aria-label': 'Main' },
    ...TABS.map((t) => {
      const b = h('button', { class: 'tab' + (t.id === active ? ' on' : ''), 'aria-current': t.id === active ? 'page' : null,
        onclick: () => { if (t.id === active) return; sfx('tap'); buzz(8); app.reset(t.screen); } });
      b.innerHTML = ICONS[t.icon];
      b.appendChild(h('span', null, t.label));
      if (dots[t.id] && t.id !== active) b.appendChild(h('i', { class: 'dot' }));
      return b;
    }));
}

// ---------------- modal ----------------
export function openModal(content: HTMLElement, opts: { dismissable?: boolean; onClose?: () => void } = {}): void {
  // Opening a modal over another replaces it without running the old one's onClose:
  // the new modal is a step inside the same flow (e.g. Settings -> Calibrate).
  if (app.modalLayer) { app.modalLayer.remove(); app.modalLayer = null; }
  const back = h('div', { class: 'modal-back', role: 'dialog', 'aria-modal': 'true' });
  back.appendChild(content);
  content.classList.add('modal');
  if (opts.dismissable !== false) back.addEventListener('click', (e) => { if (e.target === back) closeModal(); });
  (back as HTMLElement & { _onClose?: () => void })._onClose = opts.onClose;
  app.root.appendChild(back);
  app.modalLayer = back;
}
export function closeModal(): void {
  const m = app.modalLayer as (HTMLElement & { _onClose?: () => void }) | null;
  if (!m) return;
  app.modalLayer = null;
  m.remove();
  m._onClose?.();
}

export function clearEl(el: HTMLElement): void { clear(el); }
