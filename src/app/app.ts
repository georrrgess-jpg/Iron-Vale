/**
 * Screen router. Main tabs (Home, Campaign, Armory, Heroes, Journal) are roots; other screens push on
 * top and pop back, preserving the previous screen's DOM (selection + scroll position survive).
 *
 * Shell rules:
 *  - One navigation bar is mounted once beside the screens and only updated (src/ui/navbar.ts). It shows
 *    on tab roots and hides on pushed screens, combat and full-screen reward sequences.
 *  - `collection` is an alias of `armory` (same cached screen, filters kept).
 *  - Only the incoming screen accepts input: outgoing screens are `inert` at once and fade for 120 ms.
 *  - Rapid A -> B -> C ends on C: every switch is synchronous, so there is never a pending transition to
 *    cancel; exit timers check the stack before parking a screen.
 *  - Back (Escape, on-screen Back, browser/OS Back via one guard history entry): pops a pushed screen; on a tab
 *    root other than Home it returns Home; on Home the browser's own Back leaves the game.
 *  - After a tab root becomes interactive, the likely next destinations' art is preloaded in idle time.
 */
import { h, clear } from '../ui/dom';
import { sfx } from '../game/audio';
import { preload } from '../game/assets';
import { createNavBar, type NavBar, type Tab } from '../ui/navbar';
import { store } from './store';
import { watchClaimDots } from '../ui/retention';
import { DUR } from '../ui/motion';
import '../ui/css/motion.css';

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
export type { Tab };
export type ScreenFactory = (params?: Record<string, unknown>) => Screen;

const registry = new Map<string, ScreenFactory>();
export function register(name: string, f: ScreenFactory): void { registry.set(name, f); }

/** Old route names that resolve to a current one (params, e.g. Armory filters/focus, pass through). */
export const ROUTE_ALIAS: Record<string, string> = { collection: 'armory' };
const route = (name: string) => ROUTE_ALIAS[name] ?? name;
export const TAB_ROUTES: string[] = ['home', 'campaign', 'armory', 'heroes', 'journal'];

/**
 * How a screen arrives (css/motion.css): `push` slides in (or grows from the control that was tapped), `pop` reveals
 * the screen underneath while the popped one slides off on top, `tab` is a short directional cross-fade over the old
 * tab, `zoom` settles in over a flow screen (preview -> fight -> victory -> home), `plain` rises, `none` is instant.
 * The screen underneath always stays opaque until it is covered: no dip to dark, no double exposure.
 */
type Enter = 'tab' | 'push' | 'pop' | 'plain' | 'zoom' | 'none';
const FLAT_ENTER = new Set(['combat']);
const ENTER_CLASSES = ['screen-enter', 'tab-enter', 'push-enter', 'pop-enter', 'zoom-enter', 'from-src'];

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
  nav!: NavBar;
  /** Count of completed route changes (diagnostics for scripts/route_stress.cjs). */
  switches = 0;
  /**
   * Story hook (ui/story_flow.ts): may swap a push, replace or reset for another screen first (a scene before a boss, the
   * land-freed ceremony), or cancel it ('stay'). `tapMs` = time since the last touch: only a player's own tap opens a scene.
   */
  redirect: ((name: string, params: Record<string, unknown> | undefined, how: 'push' | 'replace' | 'reset', tapMs: number) => { name: string; params?: Record<string, unknown> } | 'stay' | null) | null = null;
  private lastTouch = -1e9;
  private detour(name: string, params: Record<string, unknown> | undefined, how: 'push' | 'replace' | 'reset') {
    try { return this.redirect?.(name, params, how, performance.now() - this.lastTouch) ?? null; } catch { return null; }
  }

  mount(root: HTMLElement): void {
    this.root = root;
    this.nav = createNavBar((tab) => this.reset(tab));
    watchClaimDots(this.nav.el);
    this.watchToasts(root);
    this.trackScroll(root);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') this.back(); });
    this.watchHistory();
    // iOS only applies :active (press compression) when a touch listener exists.
    document.addEventListener('touchstart', () => undefined, { passive: true });
    // Where the last tap landed: a push that follows within a moment grows out of that control (zoom-from-source).
    root.addEventListener('pointerdown', (e) => { this.lastTap = { x: e.clientX, y: e.clientY, t: performance.now() }; this.lastTouch = performance.now(); }, { capture: true, passive: true });
    this.edgeSwipe(root);
  }

  private lastTap: { x: number; y: number; t: number } | null = null;
  /** Tab order, for direction-aware tab cross-fades (-1 = from the left, 1 = from the right). */
  private tabDir(from: string | undefined, to: string): number {
    const a = TAB_ROUTES.indexOf(from ?? ''), b = TAB_ROUTES.indexOf(to);
    return a < 0 || b < 0 || a === b ? 0 : b > a ? 1 : -1;
  }

  get top(): Screen | undefined { return this.stack[this.stack.length - 1]?.screen; }
  get topName(): string | undefined { return this.stack[this.stack.length - 1]?.name; }

  private create(name: string, params?: Record<string, unknown>): Screen {
    const f = registry.get(name) ?? registry.get(route(name));
    if (!f) throw new Error('no screen ' + name);
    const s = f(params);
    s.el.classList.add('screen');
    // The fight measures its board and HUD as it mounts: it arrives with a plain fade, never a scale or slide.
    if (FLAT_ENTER.has(name)) s.el.classList.add('flat-enter');
    return s;
  }

  /** Cacheable = a main tab opened as a root (not a pushed variant such as Collection from the preview). */
  private cacheable(name: string, params?: Record<string, unknown>): boolean {
    return TAB_ROUTES.includes(name) && !params?.pushed;
  }

  /** Replace the whole stack with one screen (used for tabs and major transitions). */
  reset(name: string, params?: Record<string, unknown>): void {
    name = route(name);
    const d = this.detour(name, params, 'reset');
    if (d === 'stay') return;
    if (d) { name = d.name; params = d.params; }
    if (this.stack.length === 1 && this.topName === name && this.cacheable(name, params)) {
      if (params) this.top!.onParams?.(params);
      this.top!.onShow?.();
      return;
    }
    const old = this.stack.slice();
    const fromName = old[old.length - 1]?.name;
    this.stack = [];
    let s = this.cacheable(name, params) ? this.tabCache.get(name) : undefined;
    const reused = !!s;
    if (!s) {
      s = this.create(name, params);
      if (this.cacheable(name, params)) this.tabCache.set(name, s);
    } else if (params) s.onParams?.(params);
    this.stack.push({ name, screen: s });
    const fromTab = old.length > 0 && old.every((o) => !!o.screen.tab);
    s.el.style.setProperty('--tab-dir', String(this.tabDir(fromName, name)));
    // From a flow screen (fight, results, a pushed stack) back to a tab: settle in; between tabs: cross-fade.
    this.show(s, old.map((o) => o.screen), fromTab ? 'tab' : old.length ? 'zoom' : reused ? 'tab' : 'plain');
  }

  push(name: string, params?: Record<string, unknown>): void {
    name = route(name);
    const d = this.detour(name, params, 'push');
    if (d === 'stay') return;
    if (d) { name = d.name; params = d.params; }
    const prev = this.top;
    const s = this.create(name, params);
    this.stack.push({ name, screen: s });
    if (prev) this.hide(prev, true);
    // Grow out of the control that was just tapped (mission node, weapon tag, card) when the push follows a tap.
    const tap = this.lastTap;
    const fromSrc = !!tap && performance.now() - tap.t < 700;
    s.el.classList.toggle('from-src', fromSrc);
    if (fromSrc) {
      const r = this.root.getBoundingClientRect();
      s.el.style.setProperty('--from-x', `${Math.round(tap!.x - r.left)}px`);
      s.el.style.setProperty('--from-y', `${Math.round(tap!.y - r.top)}px`);
    }
    this.attach(s, 'push');
  }

  /** Replace the top screen. */
  replace(name: string, params?: Record<string, unknown>): void {
    name = route(name);
    const d = this.detour(name, params, 'replace');
    if (d === 'stay') return;
    if (d) { name = d.name; params = d.params; }
    const old = this.stack.pop();
    const s = this.create(name, params);
    this.stack.push({ name, screen: s });
    this.show(s, old ? [old.screen] : [], 'zoom');
  }

  pop(instant = false): void {
    if (this.stack.length <= 1) return;
    const old = this.stack.pop()!;
    this.exit(old.screen, true, instant);
    this.attach(this.top!, instant ? 'none' : 'pop');
  }

  back(): void {
    if (this.modalLayer) { closeModal(); return; }
    if (this.top?.onBack?.()) return;
    if (this.stack.length > 1) { sfx('back'); this.pop(); return; }
    // A tab root other than Home steps back to Home; Home itself stays.
    const t = this.top;
    if (t?.tab && t.tab !== 'home' && !t.el.classList.contains('pushed')) { sfx('back'); this.reset('home'); }
  }

  // ---------------- browser / OS back (M-11) ----------------
  /**
   * One guard history entry sits above the page's own entry whenever an in-app Back would do something
   * (a modal, a pushed screen, a tab root other than Home, or a root screen with its own Back such as combat).
   * The browser or Android Back gesture pops the guard; popstate runs `back()` and the guard is put back if there is
   * still somewhere to go. On Home with nothing open there is no guard, so Back leaves the game as usual.
   * Escape and the on-screen Back call `back()` directly; the guard is then removed with one ignored
   * `history.back()`, so a single key press never steps back twice. If history is unavailable (a sandboxed
   * frame that refuses pushState), all of this switches off and in-app Back still works.
   */
  private historyOn = true;
  private historyPending = 0;
  private atGuard(): boolean { try { return !!(history.state as { ivGuard?: boolean } | null)?.ivGuard; } catch { return false; } }
  private backable(): boolean {
    if (this.modalLayer || this.stack.length > 1) return true;
    const t = this.top;
    if (!t) return false;
    if (t.tab) return t.tab !== 'home';
    return !!t.onBack;
  }
  /** Bring the guard entry in line with the current state (called after every route change and modal change). */
  syncHistory(): void {
    if (!this.historyOn || this.historyPending) return;
    try {
      const want = this.backable(), have = this.atGuard();
      if (want && !have) history.pushState({ ivGuard: true }, '');
      else if (!want && have) { this.historyPending++; history.back(); }
    } catch { this.historyOn = false; }
  }
  private watchHistory(): void {
    window.addEventListener('popstate', () => {
      if (!this.historyOn) return;
      if (this.historyPending) { this.historyPending--; queueMicrotask(() => this.syncHistory()); return; }
      // The guard was popped by the browser: step back once inside the game, then restore the guard if needed.
      this.back();
      this.syncHistory();
    });
    // A reload while the guard was current: the app starts fresh, so drop it once the first screen is up.
    queueMicrotask(() => this.syncHistory());
  }

  /** Drop cached tab screens (e.g. after a save wipe). */
  clearCache(): void {
    for (const [, s] of this.tabCache) if (!this.stack.some((x) => x.screen === s)) { s.onDestroy?.(); s.el.remove(); }
    this.tabCache.clear();
  }

  /**
   * The live save was replaced (cloud restore, imported Save code): rebuild the screen in view from the new save and drop
   * every parked tab so each rebuilds on its next visit. The title follows the store by itself and is left alone.
   */
  refreshAfterRestore(): void {
    const top = this.stack[this.stack.length - 1];
    if (!top || top.name === 'title') { this.clearCache(); return; }
    const name = top.name;
    const cacheable = this.cacheable(name);
    this.tabCache.delete(name);
    const old = this.stack.slice();
    this.stack = [];
    const s = this.create(name);
    this.stack.push({ name, screen: s });
    this.show(s, old.map((o) => o.screen), 'plain');
    this.clearCache();
    if (cacheable) this.tabCache.set(name, s);
  }

  /** Scroll offsets of a parked screen: display:none drops them, so they are saved and put back. */
  private scrolls = new WeakMap<HTMLElement, Array<[Element, number, number]>>();
  /**
   * Scroll offsets are recorded as the player scrolls (one passive capture listener on the root), so parking a
   * screen never reads layout. Walking and reading every element cost 30-40 ms per switch at 4x CPU.
   */
  private scrolled = new Set<Element>();
  private scrollPos = new WeakMap<Element, [number, number]>();
  private trackScroll(root: HTMLElement): void {
    root.addEventListener('scroll', (e) => {
      const t = e.target as Element;
      if (!(t instanceof Element)) return;
      this.scrollPos.set(t, [t.scrollLeft, t.scrollTop]);
      this.scrolled.add(t);
    }, { capture: true, passive: true });
  }
  private saveScroll(s: Screen): void {
    const list: Array<[Element, number, number]> = [];
    for (const e of this.scrolled) {
      if (!e.isConnected) { this.scrolled.delete(e); continue; }
      const p = this.scrollPos.get(e);
      if (p && s.el.contains(e) && (p[0] || p[1])) list.push([e, p[0], p[1]]);
    }
    this.scrolls.set(s.el, list);
  }
  private restoreScroll(s: Screen): void {
    const list = this.scrolls.get(s.el);
    if (!list) return;
    this.scrolls.delete(s.el);
    const put = () => list.forEach(([e, x, y]) => { if (e.isConnected) { e.scrollLeft = x; e.scrollTop = y; } });
    // Applied in the next frame callback (before paint) so a switch never forces a synchronous layout.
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
    // The boot splash belongs to the title screen's art decode; any other first screen (deep link, tests) lifts it at once.
    if (this.topName !== 'title') {
      const boot = document.getElementById('boot');
      if (boot) boot.remove();
    }
    const focusWasInside = !!document.activeElement && document.activeElement !== document.body && !this.nav.el.contains(document.activeElement)
      && [...this.root.querySelectorAll(':scope > .screen')].some((e) => e !== s.el && e.contains(document.activeElement));
    s.el.style.display = '';
    s.el.inert = false;
    if (!s.el.isConnected) this.root.insertBefore(s.el, this.nav.el.isConnected ? this.nav.el : null);
    // No forced reflow: a parked screen comes back from display:none and a fading one swaps animation-name
    // (scr-out -> enter), so the enter animation always restarts on its own.
    const src = how === 'push' && s.el.classList.contains('from-src');
    s.el.classList.remove(...ENTER_CLASSES, 'screen-exit', 'exit-pop', 'exit-push', 'swiping', 'swipe-under', 'swipe-settle');
    if (how !== 'none') s.el.classList.add('screen-enter');
    if (how !== 'plain' && how !== 'none') s.el.classList.add(how + '-enter');
    if (src) s.el.classList.add('from-src');
    // Tab roots show the shared bar with their tab selected; everything else (pushed screens, combat,
    // full-screen rewards) hides it, so a tab tap can never abandon an encounter.
    const isRoot = !!s.tab && !s.el.classList.contains('pushed') && this.stack.length === 1;
    if (!this.nav.el.isConnected) this.root.appendChild(this.nav.el);
    this.nav.set(isRoot ? s.tab! : null);
    this.root.classList.toggle('has-nav', isRoot);
    s.onShow?.();
    this.restoreScroll(s);
    // Keyboard focus that was inside the outgoing screen moves to the incoming one, never to a ghost.
    if (focusWasInside) { if (!s.el.hasAttribute('tabindex')) s.el.setAttribute('tabindex', '-1'); s.el.focus({ preventScroll: true }); }
    this.switches++;
    if (isRoot) this.preloadNext(s.tab!);
    this.syncHistory();
  }

  /** Warm the art of the destinations a player is likely to open next, once this one is interactive. */
  private preloaded = new Set<string>();
  private preloadNext(tab: Tab): void {
    const run = () => {
      const s = store.save;
      const ch = Number(/^c(\d+)/.exec(s.selectedMission ?? '')?.[1] ?? 1);
      const want: Record<string, string[]> = {
        home: [`bg_map_c${ch}`, 'bg_hall', 'chest_closed', `wpn_${s.loadout.weapon}`],
        campaign: ['chest_closed', 'crest_bell', 'crest_briar', 'crest_anchor', `bg_map_c${Math.min(11, ch + 1)}`],
        armory: s.ownedWeapons.slice(0, 12).map((w) => `wpn_${w}`),
        heroes: s.ownedSkins.map((k) => `${k.split('_')[0]}_${k.split('_').slice(1).join('_')}_idle`),
        journal: ['crest_bell', 'crest_briar', 'crest_anchor'],
      };
      const keys = (want[tab] ?? []).filter((k) => !this.preloaded.has(k));
      keys.forEach((k) => this.preloaded.add(k));
      if (keys.length) void preload(keys);
    };
    const ric = (window as unknown as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
    if (ric) ric(run, { timeout: 1500 }); else window.setTimeout(run, 400);
  }

  /** Park a screen under a pushed one. With `slide` it drifts left and fades for 170 ms (shared-axis) before it is hidden. */
  private hide(s: Screen, slide = false): void {
    s.onHide?.();
    this.saveScroll(s);
    s.el.inert = true;
    if (!slide || store.reduced) { s.el.style.display = 'none'; return; }
    s.el.classList.remove(...ENTER_CLASSES);
    s.el.classList.add('screen-exit', 'exit-push');
    // It stays opaque under the incoming screen until that one has fully arrived, then it is parked.
    window.setTimeout(() => {
      if (this.top === s) return; // came back before the exit finished
      s.el.style.display = 'none'; s.el.classList.remove('screen-exit', 'exit-push');
    }, DUR.page);
  }

  private show(s: Screen, olds: Screen[], how: Enter): void {
    olds.filter((o) => o !== s).forEach((o) => this.exit(o));
    this.attach(s, how);
  }

  private exit(s: Screen, popped = false, instant = false): void {
    const cached = [...this.tabCache.values()].includes(s);
    if (s.el.style.display === 'none') {
      if (!cached) { s.onDestroy?.(); s.el.remove(); }
      return;
    }
    s.onHide?.();
    s.el.inert = true;
    // Popped screens slide off on top; every other outgoing screen holds still under the incoming one.
    const ms = instant || store.reduced ? 0 : popped ? 200 : DUR.page;
    if (cached) {
      this.saveScroll(s);
      s.el.classList.remove(...ENTER_CLASSES, 'swiping', 'swipe-under', 'swipe-settle');
      s.el.classList.add('screen-exit');
      if (popped) s.el.classList.add('exit-pop');
      const park = () => { if (!this.stack.some((x) => x.screen === s)) { s.el.style.display = 'none'; s.el.classList.remove('screen-exit', 'exit-pop'); s.el.style.transform = ''; } };
      if (ms) window.setTimeout(park, ms); else park();
      return;
    }
    s.onDestroy?.();
    s.el.classList.remove(...ENTER_CLASSES);
    s.el.classList.add('screen-exit');
    if (popped) s.el.classList.add('exit-pop');
    if (ms) window.setTimeout(() => s.el.remove(), ms); else s.el.remove();
  }

  // ---------------- edge-swipe back ----------------
  /**
   * On a pushed screen, a drag that starts at the left edge pulls the screen to the right and reveals the one under it
   * (iOS-style). Released past a third of the width (or flicked), it pops; otherwise it springs back. Fights, results and
   * the title are excluded; a screen whose own Back handles the gesture (e.g. closes a sheet) springs back.
   */
  private edgeSwipe(root: HTMLElement): void {
    const EDGE = 24, NO = new Set(['combat', 'victory', 'defeat', 'reveal', 'title', 'rewards']);
    let g: { id: number; x0: number; y0: number; t0: number; dx: number; on: boolean; top: Screen; under: Screen; W: number } | null = null;
    const end = (commit: boolean) => {
      const st = g; g = null;
      if (!st || !st.on) return;
      const { top, under, W } = st;
      this.swallowClick = performance.now() + 400;
      const vel = st.dx / Math.max(1, performance.now() - st.t0);
      const go = commit && (st.dx > W * 0.33 || vel > 0.6);
      top.el.classList.add('swipe-settle');
      const finish = () => {
        top.el.classList.remove('swiping', 'swipe-settle'); top.el.style.transform = '';
        under.el.classList.remove('swipe-under');
        if (!go) { if (this.top !== under) { under.el.style.display = 'none'; under.el.inert = true; } return; }
        if (this.top !== top) return;
        if (top.onBack?.()) { if (this.top !== under) { under.el.style.display = 'none'; under.el.inert = true; } return; }
        sfx('back');
        this.pop(true);
      };
      top.el.style.transform = `translateX(${go ? W : 0}px)`;
      window.setTimeout(finish, store.reduced ? 0 : 220);
    };
    root.addEventListener('pointerdown', (e) => {
      if (g || this.modalLayer || this.stack.length < 2 || e.pointerType === 'mouse' && e.button !== 0) return;
      const r = root.getBoundingClientRect();
      if (e.clientX - r.left > EDGE || NO.has(this.topName ?? '')) return;
      g = { id: e.pointerId, x0: e.clientX, y0: e.clientY, t0: performance.now(), dx: 0, on: false, top: this.top!, under: this.stack[this.stack.length - 2].screen, W: r.width };
    }, { passive: true });
    root.addEventListener('pointermove', (e) => {
      if (!g || e.pointerId !== g.id) return;
      const dx = e.clientX - g.x0, dy = e.clientY - g.y0;
      if (!g.on) {
        if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) { g = null; return; }
        if (dx < 12) return;
        if (this.top !== g.top) { g = null; return; }
        g.on = true; g.t0 = performance.now();
        g.under.el.style.display = ''; g.under.el.classList.add('swipe-under');
        g.top.el.classList.remove(...ENTER_CLASSES);
        g.top.el.classList.add('swiping');
        try { root.setPointerCapture(e.pointerId); } catch { /* capture is a nicety */ }
      }
      g.dx = Math.max(0, dx);
      g.top.el.style.transform = `translateX(${g.dx}px)`;
    }, { passive: true });
    root.addEventListener('pointerup', (e) => { if (g && e.pointerId === g.id) end(true); });
    root.addEventListener('pointercancel', (e) => { if (g && e.pointerId === g.id) end(false); });
    // A drag that became a swipe must not also click the control it started on.
    root.addEventListener('click', (e) => { if (this.swallowClick > performance.now()) { e.stopPropagation(); e.preventDefault(); } }, true);
  }
  private swallowClick = 0;
}

export const app = new App();

// ---------------- modal ----------------
export function openModal(content: HTMLElement, opts: { dismissable?: boolean; onClose?: () => void } = {}): void {
  // Opening a modal over another replaces it without running the old one's onClose:
  // the new modal is a step inside the same flow (e.g. Settings -> Calibrate).
  if (app.modalLayer) { app.modalLayer.remove(); app.modalLayer = null; }
  const back = h('div', { class: 'modal-back', role: 'dialog', 'aria-modal': 'true' });
  back.appendChild(content);
  content.classList.add('modal');
  // One close pattern for every dismissable modal: a corner X (48 px target). Panels that must be answered
  // (dismissable: false) and panels that already carry a Close control keep theirs.
  if (opts.dismissable !== false && !content.querySelector('.modal-x, [aria-label="Close"]')) {
    const x = h('button', { class: 'modal-x', type: 'button', 'aria-label': 'Close' }, h('i', { 'aria-hidden': 'true' }));
    x.addEventListener('click', () => closeModal());
    content.prepend(x);
  }
  sfx('menuOpen');
  if (opts.dismissable !== false) back.addEventListener('click', (e) => { if (e.target === back) closeModal(); });
  (back as HTMLElement & { _onClose?: () => void })._onClose = opts.onClose;
  app.root.appendChild(back);
  app.modalLayer = back;
  app.syncHistory();
}
export function closeModal(): void {
  const m = app.modalLayer as (HTMLElement & { _onClose?: () => void }) | null;
  if (!m) return;
  app.modalLayer = null;
  // A short fade-out on a detached copy of the layer: input is free at once and audits see no live modal.
  if (store.reduced) m.remove();
  else { m.className = 'modal-back-out'; m.removeAttribute('role'); m.removeAttribute('aria-modal'); m.inert = true; window.setTimeout(() => m.remove(), 160); }
  sfx('menuClose');
  m._onClose?.();
  // onClose may have navigated (that already synced); otherwise drop or keep the guard for the new state.
  app.syncHistory();
}

export function clearEl(el: HTMLElement): void { clear(el); }
