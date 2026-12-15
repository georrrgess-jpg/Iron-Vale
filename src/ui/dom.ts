/** Tiny DOM helpers. Text is always set via textContent (never innerHTML with data). */
export type Child = Node | string | number | null | undefined | false;
type Attrs = Record<string, unknown> & { class?: string; style?: string | Partial<CSSStyleDeclaration> };

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs?: Attrs | null, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = String(v);
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
      else if (k === 'html') el.innerHTML = String(v); // only for trusted static SVG
      else el.setAttribute(k, v === true ? '' : String(v));
    }
  }
  for (const c of kids) append(el, c);
  return el;
}

export function append(el: Element, c: Child | Child[]): void {
  if (Array.isArray(c)) { c.forEach((x) => append(el, x)); return; }
  if (c == null || c === false) return;
  el.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
}

export function clear(el: Element): void { while (el.firstChild) el.removeChild(el.firstChild); }

export function svg(markup: string, cls = 'ico'): HTMLSpanElement {
  const s = document.createElement('span');
  s.className = cls;
  s.style.display = 'inline-grid';
  s.innerHTML = markup; // static trusted icon markup
  return s;
}

export const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
export const raf = () => new Promise<number>((r) => requestAnimationFrame(r));

/** Promise wrapper for Web Animations API with reduced-motion support. */
export function anim(el: Element, frames: Keyframe[], opts: KeyframeAnimationOptions): Promise<void> {
  if (document.documentElement.classList.contains('reduced-anim')) {
    const last = frames[frames.length - 1];
    if (opts.fill === 'forwards' || opts.fill === 'both') Object.assign((el as HTMLElement).style, last as object);
    return Promise.resolve();
  }
  const a = el.animate(frames, opts);
  return a.finished.then(() => undefined).catch(() => undefined);
}

let toastTimer: number | undefined;
/** Optional router: a module (ui/itemkit.ts) can show reward announcements in the reward toast style instead. */
export const toastHook: { reward?: (msg: string) => boolean; place?: (el: HTMLElement) => void } = {};
export function toast(msg: string): void {
  try { if (toastHook.reward?.(msg)) return; } catch { /* fall back to the plain toast */ }
  const app = document.getElementById('app')!;
  app.querySelectorAll('.toast').forEach((t) => t.remove());
  const t = h('div', { class: 'toast', role: 'status' }, msg);
  // Long notices (boss mechanics) stay up longer: 2.7 s base, up to 5 s by length (F-06/F-21).
  const ms = Math.round(Math.min(5000, Math.max(2700, 1200 + msg.length * 45)));
  if (ms > 2700) t.style.animationDuration = `${ms - 100}ms`;
  app.appendChild(t);
  // the safe zone (ui/announce.ts via itemkit): clear of back buttons, nav rows and primary CTAs; combat re-places its own
  try { toastHook.place?.(t); } catch { /* keep the CSS spot */ }
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => t.remove(), ms);
}
