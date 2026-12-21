/** Asset registry + real preloading (bytes-based progress, no fake bars). */
import processed from '../../art/processed.json';
import { svgArtUri, svgSizes } from '../ui/hero_art_sable';

/** Painted art (art/processed.json) plus code-drawn SVG sprites (Sable), which resolve to data: URIs and never hit the network. */
const LIST = { ...(processed as Record<string, { w: number; h: number; bytes: number }>), ...svgSizes() };
const BASE = './assets/img/';
const cache = new Map<string, HTMLImageElement>();

/**
 * Single-file builds (scripts/build_single.py) ship every asset as an inert
 * <script type="application/x-iv" id="iv:<key>"> data block holding a data URI. Nothing is parsed as JS and a block is
 * only read (by id) when its asset is first used. Blocks for the title art come before the app script; the rest follow it.
 */
export const SINGLE = !!(globalThis as unknown as { __IV_SINGLE?: number }).__IV_SINGLE;
const blocks = new Map<string, string>();

/** Data URI (or undefined when absent / not yet parsed) of an inlined asset such as 'img/logo' or 'audio/mus_home'. */
export function inline(key: string): string | undefined {
  if (!SINGLE) return undefined;
  let v = blocks.get(key);
  if (v === undefined) {
    const el = document.getElementById('iv:' + key);
    if (!el) return undefined;               // the parser has not reached it yet
    v = el.textContent ?? '';
    blocks.set(key, v);
  }
  return v;
}

export function img(key: string): string {
  if (!LIST[key]) return '';
  const svg = svgArtUri(key);
  if (svg) return svg;
  if (SINGLE) return inline('img/' + key) ?? '';
  return `${BASE}${key}.webp`;
}
export function has(key: string): boolean { return !!LIST[key]; }
export function dims(key: string): { w: number; h: number } | null { return LIST[key] ?? null; }

/** Required for title + home; everything else streams in the background after the title is ready. */
export const CRITICAL = ['bg_title', 'logo', 'garrick_idle', 'wpn_gatekeeper'];

function load(key: string): Promise<void> {
  if (cache.has(key) || !LIST[key]) return Promise.resolve();
  return new Promise((res) => {
    const im = new Image();
    im.decoding = 'async';
    im.onload = () => { cache.set(key, im); (im.decode ? im.decode().catch(() => undefined) : Promise.resolve()).then(() => res()); };
    im.onerror = () => res();
    im.src = img(key);
  });
}

/** Loads keys, reporting fraction of bytes completed. */
export async function preload(keys: string[], onProgress?: (f: number) => void): Promise<void> {
  const todo = keys.filter((k) => LIST[k]);
  const total = todo.reduce((s, k) => s + LIST[k].bytes, 0) || 1;
  let done = 0;
  await Promise.all(todo.map((k) => load(k).then(() => { done += LIST[k].bytes; onProgress?.(done / total); })));
}

/** Chapter an asset belongs to (maps, battle backdrops, enemies), or 0 for shared art. */
function chapterOf(key: string): number {
  const m = /_c(\d+)(?:_|$)/.exec(key);
  return m ? Number(m[1]) : 0;
}

let manualPause = 0;
let pointerDown = false;
/** Hold background decoding (e.g. during a scripted moment); calls nest. */
export function pausePreload(): void { manualPause++; }
export function resumePreload(): void { manualPause = Math.max(0, manualPause - 1); }
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', () => { pointerDown = true; }, { capture: true, passive: true });
  for (const t of ['pointerup', 'pointercancel']) window.addEventListener(t, () => { pointerDown = false; }, { capture: true, passive: true });
}
/** Never decode while the hero is playing: hidden tab, held finger or an open combat board (drag, strikes, animation). */
const busy = () => document.hidden || manualPause > 0 || pointerDown || !!document.querySelector('.board');

type Idle = (cb: () => void) => void;
const idle: Idle = (cb) => {
  const ric = (window as unknown as { requestIdleCallback?: (f: () => void, o: { timeout: number }) => number }).requestIdleCallback;
  if (ric) ric(cb, { timeout: 3000 }); else setTimeout(cb, 120);
};

/**
 * Warm the cache in the background: shared art and reachable chapters first, nearest chapter first.
 * Later chapters are left to load on demand, so a phone never downloads the whole campaign up front.
 * One image per idle slice, paused while the player is touching the screen or in combat.
 */
export function preloadAllInBackground(maxChapter = 2): void {
  const rest = Object.keys(LIST).filter((k) => !cache.has(k) && chapterOf(k) <= maxChapter)
    .sort((a, b) => chapterOf(a) - chapterOf(b));
  let i = 0;
  const step = () => {
    if (i >= rest.length) return;
    if (busy()) { setTimeout(() => idle(step), 400); return; }
    void load(rest[i++]).then(() => setTimeout(() => idle(step), 40));
  };
  idle(step);
}
