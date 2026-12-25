/**
 * ONE announcement queue for every non-blocking notice that is not direct feedback to a tap: reward toasts, feat-complete
 * toasts, the one-time intros, the sweeping banners and the passive rank notes. Rules:
 *  - one at a time, never stacked (the next one waits for the current one to leave);
 *  - never over a modal, the level-up / rank moment or a full-screen flow: it waits, and a notice already up leaves at once
 *    when one of those opens;
 *  - quiet routes (combat, chest reveal, title, plus any the caller adds) hold the queue;
 *  - placed in a SAFE ZONE: the first free horizontal band, from the top down, that covers no button, nav row, back button,
 *    primary CTA, page header or logo of the visible screen (re-placed when the route changes while it is up);
 *  - an intro marked `once` shows at most once ever (save flag + session memory) and is dismissible with a tap.
 * Plain feedback toasts (dom.toast) are not queued, but they use the same safe placement.
 */
import './css/ceremony.css';
import { app } from '../app/app';
import { store } from '../app/store';

export interface AnnounceOpts {
  /** how long it stays up once shown (ms) */
  ms?: number;
  /** extra routes that hold this notice back (e.g. 'victory' for feat news: the victory card already lists it) */
  quiet?: readonly string[];
  /** the ONLY routes this notice may show on (e.g. ['home']); it waits elsewhere and leaves at once when the player navigates away */
  only?: readonly string[];
  /** a save flag: when set the notice is dropped; set when it shows (an intro that must appear once ever) */
  once?: string;
  /** tap handler (the notice becomes tappable); a tap always dismisses */
  onTap?: () => void;
  /** a tap dismisses even without onTap (pointer events on) */
  dismissible?: boolean;
  /** called when the notice appears (sound, haptics) */
  onShow?: (el: HTMLElement) => void;
  /** entrance animation (default: drop in) */
  enter?: (el: HTMLElement) => void;
}

/**
 * One-time notices (a mode unlocked, a welcome) take turns: at most one per visit, a visit being one uninterrupted stay on a
 * screen. Whoever shows one calls `noticeTold`; the others keep waiting while `noticeDue` is false.
 */
let toldAt = -1;
export const noticeDue = (): boolean => app.switches !== toldAt;
export const noticeTold = (): void => { toldAt = app.switches; };

interface Item { el: HTMLElement; o: AnnounceOpts; at: number; requeued?: boolean }
const BASE_QUIET = new Set(['combat', 'reveal', 'title']);
const MAX_QUEUE = 6;
const MAX_WAIT = 90_000;
const q: Item[] = [];
let cur: { it: Item; route: string | undefined; timer: number; poll: number } | null = null;
const onceSeen = new Set<string>();

const reduced = () => store.reduced;

/** Something that owns the screen: a modal, the level-up or rank moment, the boss intro, a chest reveal stage. */
export function announceBlocked(): boolean {
  if (app.modalLayer) return true;
  return !!document.querySelector('#app .modal-back, #app .lvu, #app .lvu-rank:not(.passive), #app .ft-intro-modal, #app .nav-call');
}
const quietFor = (it: Item) => {
  const top = app.topName ?? '';
  return !top || BASE_QUIET.has(top) || !!it.o.quiet?.includes(top) || (!!it.o.only && !it.o.only.includes(top));
};
/** One-time and Home-only news waits for its turn; direct feedback (a claim, a reward) never does. */
const held = (it: Item) => (!!it.o.once || !!it.o.only) && !noticeDue();

/** Queue a notice. The element is styled by the caller (reward toast look); this module owns placement and timing. */
export function announce(el: HTMLElement, o: AnnounceOpts = {}): HTMLElement {
  if (o.once && (onceSeen.has(o.once) || store.save.flags?.[o.once])) return el;
  if (o.once) onceSeen.add(o.once);
  // the same notice text twice in a row is one notice
  const sig = el.textContent ?? '';
  if (q.some((x) => (x.el.textContent ?? '') === sig) || (cur && (cur.it.el.textContent ?? '') === sig && sig)) return el;
  q.push({ el, o, at: Date.now() });
  while (q.length > MAX_QUEUE) q.shift();
  pump();
  return el;
}

/** Dismiss the notice that is up (its close control). */
export function dismissAnnouncement(): void { end(true); }

/** A small close control for a dismissible intro (does not trigger the notice's tap action). */
export function closeControl(): HTMLElement {
  const b = document.createElement('span');
  b.className = 'an-x';
  b.setAttribute('role', 'button');
  b.setAttribute('aria-label', 'Dismiss');
  b.tabIndex = 0;
  b.addEventListener('click', (e) => { e.stopPropagation(); end(true); });
  return b;
}

/** True while a notice is up or waiting (tests and audits). */
export const announcing = (): boolean => !!cur || q.length > 0;

function pump(): void {
  if (cur) return;
  const now = Date.now();
  for (let i = q.length - 1; i >= 0; i--) if (now - q[i].at > MAX_WAIT && !q[i].o.once) q.splice(i, 1);
  if (!q.length) return;
  if (announceBlocked()) return;
  const i = q.findIndex((x) => !quietFor(x) && !held(x));
  if (i < 0) return;
  const [it] = q.splice(i, 1);
  show(it);
}

function show(it: Item): void {
  const host = document.getElementById('app') ?? document.body;
  const el = it.el;
  if (it.o.once || it.o.only) noticeTold();
  if (it.o.once) { try { store.setFlag(it.o.once); } catch { /* the session memory still holds it */ } }
  el.classList.add('an-note');
  if ((it.o.onTap || it.o.dismissible) && !el.classList.contains('an-tap')) {
    el.classList.add('an-tap');
    el.setAttribute('role', 'button');
    el.tabIndex = 0;
    el.addEventListener('click', () => { const f = it.o.onTap; end(true); f?.(); });
  }
  el.style.visibility = 'hidden';
  host.appendChild(el);
  safePlace(el);
  el.style.visibility = '';
  if (!reduced()) (it.o.enter ?? dropIn)(el);
  it.o.onShow?.(el);
  const shownAt = Date.now();
  const timer = window.setTimeout(() => end(), it.o.ms ?? 2600);
  const poll = window.setInterval(() => {
    if (!cur || cur.it !== it) return;
    if (announceBlocked() || quietFor(it)) {
      // cut short almost at once (a modal opened right after it appeared): it comes back once the screen is free
      const early = Date.now() - shownAt < 1500 && !it.requeued;
      end(true);
      if (early) { it.requeued = true; it.at = Date.now(); el.remove(); el.style.top = ''; q.unshift(it); }
      return;
    }
    if (app.topName !== cur.route && it.o.only) { end(true); return; } // a Home-only notice never follows the player
    if (app.topName !== cur.route) { cur.route = app.topName; safePlace(el); window.setTimeout(() => { if (cur?.it === it) safePlace(el); }, 380); }
  }, 250);
  cur = { it, route: app.topName, timer, poll };
  window.setTimeout(() => { if (cur?.it === it) safePlace(el); }, 380);
}

function end(fast = false): void {
  if (!cur) return;
  const { it, timer, poll } = cur;
  cur = null;
  window.clearTimeout(timer); window.clearInterval(poll);
  const el = it.el;
  if (reduced() || fast) el.remove();
  else { const a = el.animate([{ opacity: 1 }, { opacity: 0, transform: 'translate(-50%, -10px)' }], { duration: 240, fill: 'forwards' }); a.onfinish = () => el.remove(); }
  window.setTimeout(pump, reduced() || fast ? 60 : 300);
}

function dropIn(el: HTMLElement): void {
  el.animate([{ transform: 'translate(-50%, -18px) scale(.9)', opacity: 0 }, { transform: 'translate(-50%, 2px) scale(1.02)', opacity: 1, offset: 0.6 }, { transform: 'translate(-50%, 0) scale(1)', opacity: 1 }],
    { duration: 320, easing: 'cubic-bezier(.34,1.56,.64,1)', fill: 'backwards' });
}

// ---------------------------------------------------------------- safe zone

/** What a notice must never cover: anything tappable, nav rows, headers, the logo and primary call-to-actions. */
const AVOID = [
  'button', 'a[href]', '[role="button"]', '[role="tab"]', 'input', 'select', 'textarea',
  'nav', '.navbar', '.tabbar', '.page-head', '.ph-slot', '.ribbon-wrap', '.rw-top', 'h1', 'h2',
  '.an-note', '.toast', '.logo', '.ti-logo', '.logo-wrap', '.btn', '.vc-actions', '.df-actions', '.rsl-actions', '.home-top', '.hm-top', '.top-bar',
].join(',');

/** The ones that must stay clear even on a screen packed with list buttons: navigation, headers, primary actions. */
const CRITICAL = [
  'nav', '.navbar', '.tabbar', '.page-head', '.ph-slot', '[aria-label="Back"]', '.ribbon-wrap', '.rw-top', 'h1', '.logo', '.ti-logo',
  '.btn.big', '.btn.gold', '.vc-actions', '.df-actions', '.rsl-actions', '.home-top', '.hm-top', '.top-bar', '.an-note', '.toast',
].join(',');

function visibleRects(skip: HTMLElement): Array<{ r: DOMRect; crit: boolean }> {
  const out: Array<{ r: DOMRect; crit: boolean }> = [];
  const W = window.innerWidth, H = window.innerHeight;
  document.querySelectorAll<HTMLElement>(`#app ${AVOID.split(',').join(', #app ')}`).forEach((n) => {
    if (n === skip || skip.contains(n) || n.classList.contains('hub-hero') || (n.parentElement?.closest('.an-note, .toast') ?? n.closest('.juice-layer, .modal-back-out'))) return;
    const r = n.getBoundingClientRect();
    if (r.width < 2 || r.height < 2 || r.bottom <= 0 || r.top >= H || r.right <= 0 || r.left >= W) return;
    // a container that spans most of the screen (a whole screen or scroller) is not an obstacle; its children are
    if (r.height > H * 0.6 && r.width > W * 0.8) return;
    out.push({ r, crit: n.matches(CRITICAL) || !!n.closest('nav, .navbar, .tabbar, .page-head, .vc-actions, .df-actions, .rsl-actions') });
  });
  return out;
}

/**
 * Put a top-anchored notice (left: 50%, translateX(-50%)) in the first band from the top that covers nothing it must not.
 * On a screen packed with list rows it settles for covering ordinary rows, never navigation, headers or primary actions;
 * failing that, the band with the least covered area.
 */
export function safePlace(el: HTMLElement): void {
  try {
    const host = (el.offsetParent as HTMLElement | null) ?? document.getElementById('app') ?? document.body;
    const hr = host.getBoundingClientRect();
    el.style.top = '';
    const r0 = el.getBoundingClientRect();
    const w = r0.width, th = r0.height;
    if (!w || !th) return;
    const W = window.innerWidth, H = window.innerHeight;
    const left = (W - w) / 2, right = left + w;
    const safeT = Math.max(8, r0.top);  // the CSS top already includes the safe area
    const obs = visibleRects(el).filter(({ r }) => r.right > left - 4 && r.left < right + 4);
    const PAD = 6;
    const cost = (y: number) => obs.reduce((a, { r, crit }) => {
      const t = Math.max(y - PAD, r.top), b = Math.min(y + th + PAD, r.bottom);
      return b > t ? a + (b - t) * (Math.min(right, r.right) - Math.max(left, r.left)) * (crit ? 1000 : 1) : a;
    }, 0);
    let best = safeT, bestCost = Infinity;
    const limit = Math.max(safeT, H * 0.8 - th);
    for (let y = safeT; y <= limit; y += 4) {
      const c = cost(y);
      if (c === 0) { best = y; bestCost = 0; break; }
      if (c < bestCost) { bestCost = c; best = y; }
    }
    el.style.top = `${Math.round(best - hr.top)}px`;
    el.dataset.safe = bestCost === 0 ? '1' : bestCost < 1000 ? 'rows' : '0';
  } catch { /* placement never breaks a notice */ }
}

/** Plain feedback toast (dom.toast): the safe zone, except in combat (the battle HUD places its own notes). */
export function placeToast(el: HTMLElement): void {
  if (app.topName === 'combat' || el.classList.contains('in-battle')) return;
  safePlace(el);
  // a screen that is still sliding in measures wrong: settle once its transition is over
  window.setTimeout(() => { if (el.isConnected && !el.classList.contains('in-battle')) safePlace(el); }, 380);
}

if (typeof window !== 'undefined') {
  // the queue wakes on its own: modals close, routes change, the player leaves combat
  window.setInterval(pump, 400);
}
