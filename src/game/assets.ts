/** Asset registry + real preloading (bytes-based progress, no fake bars). */
import processed from '../../art/processed.json';

const LIST = processed as Record<string, { w: number; h: number; bytes: number }>;
const BASE = './assets/img/';
const cache = new Map<string, HTMLImageElement>();

/** Single-file builds inline every asset as a data URI in window.__IV_ASSETS (see scripts/build_single.py). */
export const INLINE = (globalThis as unknown as { __IV_ASSETS?: Record<string, string> }).__IV_ASSETS;

export function img(key: string): string {
  if (!LIST[key]) return '';
  return INLINE?.['img/' + key] ?? `${BASE}${key}.webp`;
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

/**
 * Warm the cache in the background: shared art and reachable chapters first, nearest chapter first.
 * Later chapters are left to load on demand, so a phone never downloads the whole campaign up front.
 */
export function preloadAllInBackground(maxChapter = 2): void {
  const rest = Object.keys(LIST).filter((k) => !cache.has(k) && chapterOf(k) <= maxChapter)
    .sort((a, b) => chapterOf(a) - chapterOf(b));
  // small batches so the main thread stays responsive
  let i = 0;
  const step = () => {
    const batch = rest.slice(i, i + 4);
    i += 4;
    if (!batch.length) return;
    Promise.all(batch.map(load)).then(() => setTimeout(step, 30));
  };
  step();
}
