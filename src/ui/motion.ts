/**
 * Motion tokens for script-driven animation (WAAPI). They mirror the CSS variables in css/motion.css, so a
 * transition written in CSS and one written in TS feel the same. Every helper respects reduced motion: arrivals
 * become a short fade (or nothing) and nothing blocks input.
 */
export const DUR = { instant: 90, fast: 140, page: 240, slow: 320, spring: 460 } as const;

export const EASE = {
  /** things arriving (decelerate) */
  std: 'cubic-bezier(.2, .8, .2, 1)',
  /** things leaving (accelerate) */
  exit: 'cubic-bezier(.4, 0, .9, .45)',
  /** on-screen moves */
  move: 'cubic-bezier(.45, 0, .2, 1)',
  /** a light spring with ~6% overshoot (falls back to a back-ease where linear() is unsupported) */
  spring: 'cubic-bezier(.34, 1.4, .64, 1)',
  springSoft: 'cubic-bezier(.3, 1.2, .6, 1)',
};

const SPRING = 'linear(0, 0.068, 0.225, 0.413, 0.596, 0.753, 0.876, 0.962, 1.018, 1.048, 1.059, 1.059, 1.051, 1.04, 1.029, 1.018, 1.01, 1.004, 1, 0.998, 0.997, 0.996, 0.997, 0.997, 1)';
const SPRING_SOFT = 'linear(0, 0.043, 0.146, 0.279, 0.42, 0.555, 0.675, 0.777, 0.858, 0.921, 0.967, 0.998, 1.018, 1.029, 1.034, 1.034, 1.031, 1.027, 1.023, 1.018, 1.013, 1.009, 1.006, 1.004, 1)';
try {
  if (typeof CSS !== 'undefined' && CSS.supports?.('animation-timing-function', 'linear(0, 1)')) { EASE.spring = SPRING; EASE.springSoft = SPRING_SOFT; }
} catch { /* keep the cubic fallbacks */ }

export const reducedMotion = (): boolean => typeof document !== 'undefined' && document.documentElement.classList.contains('reduced');

/**
 * Play keyframes on an element with the shared tokens. Under reduced motion only opacity is kept (or the final
 * frame is applied at once with `skipReduced`). Returns the Animation (or null when nothing ran).
 */
export function motion(el: Element | null | undefined, frames: Keyframe[], o: KeyframeAnimationOptions & { skipReduced?: boolean } = {}): Animation | null {
  if (!el || typeof (el as HTMLElement).animate !== 'function') return null;
  const opts: KeyframeAnimationOptions = { duration: DUR.page, easing: EASE.std, ...o };
  if (reducedMotion()) {
    if (o.skipReduced) return null;
    const fades = frames.map((f) => ('opacity' in f ? { opacity: f.opacity, offset: f.offset } : { offset: f.offset }));
    if (!fades.some((f) => f.opacity !== undefined)) return null;
    return el.animate(fades, { ...opts, duration: Math.min(Number(opts.duration) || 120, 120), easing: 'linear' });
  }
  try { return el.animate(frames, opts); } catch { return el.animate(frames, { ...opts, easing: EASE.std }); }
}

/** A quick spring pop (selection, equip, claim). */
export function popIn(el: Element | null | undefined, from = 0.86): Animation | null {
  return motion(el, [{ scale: String(from), opacity: 0.4 }, { scale: '1', opacity: 1 }], { duration: DUR.spring, easing: EASE.spring, skipReduced: true });
}

/**
 * Entrance stagger for a list's first appearance: children rise in 30 ms apart (capped), CSS-driven so it costs
 * no script per frame. Call once per screen life, not on every re-render.
 */
export function enterList(parent: Element | null | undefined, o: { cap?: number; step?: number; from?: number } = {}): void {
  if (!parent || reducedMotion()) return;
  const cap = o.cap ?? 8, step = o.step ?? 32, from = o.from ?? 0;
  let i = 0;
  for (const c of Array.from(parent.children)) {
    if (i >= cap) break;
    const e = c as HTMLElement;
    e.style.setProperty('--m-d', `${from + i * step}ms`);
    e.classList.add('m-enter');
    e.addEventListener('animationend', () => e.classList.remove('m-enter'), { once: true });
    i++;
  }
}
