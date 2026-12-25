/** Asset registry + real preloading (bytes-based progress, no fake bars). */
import processed from '../../art/processed.json';
import { svgArtUri, svgSizes } from '../ui/hero_art_sable';

/** Painted art (art/processed.json) plus code-drawn SVG sprites (Sable), which resolve to data: URIs and never hit the network. */
const LIST = { ...(processed as Record<string, { w: number; h: number; bytes: number }>), ...svgSizes() };
const BASE = './assets/img/';
const cache = new Map<string, HTMLImageElement>();

/** Files kept for the multi-file build and store listings that no screen shows: never warmed, and left out of the single-file build. */
const UNSHOWN = new Set(['app_icon', 'bg_hall', 'bg_title']);

/**
 * Single-file builds (scripts/build_single.py) ship every asset as an inert <script type="application/x-iv" id="iv:<key>"> data
 * block. Nothing is parsed as JS, and a block is decoded only when its asset is first used: art becomes a Blob URL (so markup never
 * carries a 100 KB string) and its text is then dropped; sound stays as text and is decoded to bytes per request.
 * Two encodings: a plain data: URI, or `data-e="91"`, 13 bits per two printable characters (IV_ENC=b91 in the build script).
 * Short sounds share one block; window.__IV_PACK maps a key to [block, offset, length].
 * Blocks for the title art come before the app script; the rest follow it.
 */
type SingleGlobals = { __IV_SINGLE?: number; __IV_PACK?: Record<string, [string, number, number]> };
export const SINGLE = !!(globalThis as unknown as SingleGlobals).__IV_SINGLE;
const PACK = (globalThis as unknown as SingleGlobals).__IV_PACK ?? {};
const nativeB64 = (Uint8Array as unknown as { fromBase64?: (s: string) => Uint8Array<ArrayBuffer> }).fromBase64;

function fromBase64(s: string): Uint8Array<ArrayBuffer> {
  if (nativeB64) return nativeB64.call(Uint8Array, s);
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Printable ASCII without & < and backslash, so a block can never close its own tag or open a comment. Matches ALPHABET in build_single.py. */
const D91 = /* @__PURE__ */ (() => {
  const t = new Uint8Array(128);
  for (let c = 0x21, n = 0; n < 91; c++) if (c !== 0x26 && c !== 0x3c && c !== 0x5c) t[c] = n++;
  return t;
})();

/** Inverse of encode91 in build_single.py: `size` bytes from pairs of base-91 digits, 13 bits a pair, lowest bits first. */
export function decode91(s: string, size: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(size);
  let acc = 0, bits = 0, o = 0;
  for (let i = 0; o < size; i += 2) {
    acc |= (D91[s.charCodeAt(i)] + D91[s.charCodeAt(i + 1)] * 91) << bits;
    bits += 13;
    while (bits >= 8 && o < size) { out[o++] = acc & 255; acc >>>= 8; bits -= 8; }
  }
  return out;
}

/** The block element of a key, or null while the parser has not finished it (its text may still be growing). */
function blockOf(key: string): HTMLElement | null {
  const el = document.getElementById('iv:' + key);
  return el && (el.nextSibling || document.readyState !== 'loading') ? el : null;
}

/** Bytes of an inlined asset such as 'img/logo' or 'audio/mus_home'; null when absent or not yet parsed. The buffer is always fresh. */
export function inlineBytes(key: string): Uint8Array<ArrayBuffer> | null {
  if (!SINGLE) return null;
  const part = PACK[key];
  const el = blockOf(part ? part[0] : key);
  if (!el) return null;
  const text = el.textContent ?? '';
  if (el.dataset.e === '91') return decode91(text, Number(el.dataset.n));
  const start = text.indexOf(',') + 1;
  if (!part) return fromBase64(text.slice(start));
  // Only the 4-character groups that hold this part are decoded.
  const [, off, len] = part;
  const g = Math.floor(off / 3);
  const bytes = fromBase64(text.slice(start + g * 4, start + Math.ceil((off + len) / 3) * 4));
  return bytes.slice(off - g * 3, off - g * 3 + len);
}

/** Art already turned into a URL, by key. */
const urls = new Map<string, string>();
/** Whether this page may show blob: images. Probed with a 1 px GIF at start; until it answers, block text is kept as the way back. */
let blobOk: boolean | null = null;

function dataUri(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return 'data:image/webp;base64,' + btoa(bin);
}

function inlineUrl(key: string): string {
  const hit = urls.get(key);
  if (hit) return hit;
  const bytes = inlineBytes('img/' + key);
  if (!bytes) return '';
  const url = blobOk === false ? dataUri(bytes) : URL.createObjectURL(new Blob([bytes], { type: 'image/webp' }));
  urls.set(key, url);
  if (blobOk !== null) document.getElementById('iv:img/' + key)?.remove();
  return url;
}

if (SINGLE) {
  const probe = new Image();
  probe.onload = () => { blobOk = true; for (const k of urls.keys()) document.getElementById('iv:img/' + k)?.remove(); };
  probe.onerror = () => {
    blobOk = false;
    const used = new Map([...urls].map(([k, u]) => [u, k]));
    urls.clear();
    for (const im of Array.from(document.images)) { const k = used.get(im.src); if (k) im.src = inlineUrl(k); }
  };
  probe.src = URL.createObjectURL(new Blob([fromBase64('R0lGODlhAQABAAAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==')], { type: 'image/gif' }));
}

export function img(key: string): string {
  if (!LIST[key]) return '';
  const svg = svgArtUri(key);
  if (svg) return svg;
  if (SINGLE) return inlineUrl(key);
  return `${BASE}${key}.webp`;
}
export function has(key: string): boolean { return !!LIST[key]; }
export function dims(key: string): { w: number; h: number } | null { return LIST[key] ?? null; }

/** Required for title + home; everything else streams in the background after the title is ready. */
export const CRITICAL = ['title_sky', 'title_ruins', 'title_fore', 'logo', 'garrick_idle', 'wpn_gatekeeper'];

function load(key: string): Promise<void> {
  if (cache.has(key) || !LIST[key]) return Promise.resolve();
  const src = img(key);
  if (!src) {
    // Single-file build: its block has not been parsed yet (wait for the document), or the build left it out.
    if (!SINGLE || document.readyState !== 'loading') return Promise.resolve();
    return new Promise((res) => document.addEventListener('DOMContentLoaded', () => { void load(key).then(res); }, { once: true }));
  }
  return new Promise((res) => {
    const im = new Image();
    im.decoding = 'async';
    im.onload = () => { cache.set(key, im); (im.decode ? im.decode().catch(() => undefined) : Promise.resolve()).then(() => res()); };
    im.onerror = () => res();
    im.src = src;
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
  const rest = Object.keys(LIST).filter((k) => !cache.has(k) && !UNSHOWN.has(k) && !k.endsWith('_seq') && chapterOf(k) <= maxChapter)
    .sort((a, b) => chapterOf(a) - chapterOf(b));
  let i = 0;
  const step = () => {
    if (i >= rest.length) return;
    if (busy()) { setTimeout(() => idle(step), 400); return; }
    void load(rest[i++]).then(() => setTimeout(() => idle(step), 40));
  };
  idle(step);
}
