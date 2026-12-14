/**
 * Save sync primitives (pure, no DOM, no storage): progress stamps, the "which save is further along" order,
 * the cloud document codec and the exportable SAVE CODE.
 *
 * Stamps are optional extra fields on the save (`rev`, `savedAt`), so the save VERSION is unchanged and every old save
 * loads as rev 0. Order of two saves A and B:
 *   - same lineage (same `createdAt`, i.e. the same game): higher `rev` wins, then later `savedAt`, then the progress
 *     score (campaign stars + mastery + inventory), then a content hash so the order is total and every device agrees;
 *   - different lineage (two separate games, e.g. a wiped device started over): the progress score decides first
 *     (the more advanced game wins), then rev, savedAt, hash. A brand-new game can therefore never replace a played one
 *     just because it was written later.
 */
import { SAVE_VERSION, parseSave, serializeSave } from './save';
import type { SaveState } from './types';
import { clockHigh } from './daily';

export type Stamped = SaveState & { rev?: number; savedAt?: number };

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
export const revOf = (s: SaveState): number => Math.floor(num((s as Stamped).rev));
export const savedAtOf = (s: SaveState): number => num((s as Stamped).savedAt);

/** Campaign stars + mastery points + inventory size + player level. A rough "how far along" number used only as a tiebreak. */
export function progressScore(s: SaveState): number {
  let stars = 0;
  for (const p of Object.values(s.progress ?? {})) stars += num((p as { stars?: number })?.stars);
  let mastery = 0;
  for (const v of Object.values(s.mastery ?? {})) mastery += num(v);
  for (const v of Object.values(s.masteryExtra ?? {})) mastery += num(v);
  const inventory = (s.ownedWeapons?.length ?? 0) + (s.ownedSkins?.length ?? 0) + (s.unlockedHeroes?.length ?? 0) + (s.crests?.length ?? 0);
  // player level: 1 point per 20 XP (a save that is further up the ladder is further along), and every claimed level reward counts
  const levels = Math.floor(num(s.xp) / 20) + (s.levelClaims ?? []).reduce((n, w) => n + popcount(num(w)), 0);
  // Today board: opened chests are lifetime progress (one point per five)
  const chests = Math.floor(num((s as { chestsOpened?: number }).chestsOpened) / 5);
  return stars + mastery + inventory + levels + chests;
}
const popcount = (w: number): number => { let n = 0; for (let x = Math.floor(w); x > 0; x = Math.floor(x / 2)) n += x % 2; return n; };

/** Zero rev and nothing earned beyond the starter kit: not worth pushing, never worth keeping as a conflict. */
export function isPristine(s: SaveState): boolean {
  if (revOf(s) > 0 || s.activeEncounter) return false;
  const starter = createdStarterScore;
  return progressScore(s) <= starter && Object.keys(s.progress ?? {}).length === 0 && (s.tokens ?? 0) === 0 && (s.chests?.length ?? 0) === 0;
}
/** Score of a brand-new save: 1 weapon + 1 skin + 1 hero. */
const createdStarterScore = 3;

/** The stamp bumped on every persisted change: rev+1, savedAt never moves backwards (device clock rewinds are ignored). */
export function stampSave<T extends SaveState>(s: T, now: number): T {
  const savedAt = Math.max(now, savedAtOf(s), clockHigh(s));
  return { ...s, rev: revOf(s) + 1, savedAt };
}

/** FNV-1a 32 bit, hex. Used for the save-code checksum and as the last, deterministic tiebreak. */
export function fnv1a(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export interface ProgressStamp { rev: number; savedAt: number; score: number; createdAt: number; hash: string }

export function stampOf(s: SaveState, json?: string): ProgressStamp {
  return { rev: revOf(s), savedAt: savedAtOf(s), score: progressScore(s), createdAt: num(s.createdAt), hash: fnv1a(json ?? serializeSave(s)) };
}

/** > 0: a is further along than b; < 0: b is; 0: the same save. */
export function compareStamps(a: ProgressStamp, b: ProgressStamp): number {
  const same = a.createdAt === b.createdAt;
  const order: Array<'rev' | 'savedAt' | 'score'> = same ? ['rev', 'savedAt', 'score'] : ['score', 'rev', 'savedAt'];
  for (const k of order) if (a[k] !== b[k]) return a[k] > b[k] ? 1 : -1;
  if (a.hash === b.hash) return 0;
  return a.hash > b.hash ? 1 : -1;
}

// ---------------- cloud document ----------------

export const CLOUD_SCHEMA = 1;
/** Documents are size-capped by the platform (assume ~900 KB); warn well before that. */
export const CLOUD_MAX_BYTES = 900_000;
export const CLOUD_WARN_BYTES = 500_000;

export interface PreviousCopy { rev: number; savedAt: number; v: number; save: string }

/**
 * What is stored at data/users/<id>/ironvale. The save travels as a JSON STRING (nested arrays and undefined are rejected
 * by Firestore-like stores, and a string round-trips byte for byte). `previous` is the losing side of the last conflict
 * (or the unreadable raw text of a corrupt document), so nothing is ever deleted by a sync decision.
 */
export interface CloudDoc {
  schema: number;
  v: number;
  rev: number;
  savedAt: number;
  score: number;
  sum: string;
  save: string;
  previous?: PreviousCopy | { raw: string };
}

export const byteLength = (text: string): number => {
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(text).length;
  return text.length;
};

export function encodeCloudDoc(save: SaveState, json: string, previous?: CloudDoc['previous'] | null): CloudDoc {
  const doc: CloudDoc = { schema: CLOUD_SCHEMA, v: save.version, rev: revOf(save), savedAt: savedAtOf(save), score: progressScore(save), sum: fnv1a(json), save: json };
  if (previous) doc.previous = previous;
  return doc;
}

export function previousCopy(save: SaveState, json: string): PreviousCopy {
  return { rev: revOf(save), savedAt: savedAtOf(save), v: save.version, save: json };
}

export type RemoteDecode =
  | { kind: 'none' }
  | { kind: 'corrupt'; raw: string }
  | { kind: 'future'; version: number }
  | { kind: 'ok'; save: SaveState; json: string; previous: CloudDoc['previous'] | null };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Read a snapshot's data. Never throws; anything unreadable is `corrupt` and is never applied. */
export function decodeCloudDoc(exists: boolean, data: unknown): RemoteDecode {
  if (!exists) return { kind: 'none' };
  if (!isObj(data)) return { kind: 'corrupt', raw: safeText(data) };
  const raw = data.save;
  if (typeof raw !== 'string' || raw.length === 0) return { kind: 'corrupt', raw: safeText(data) };
  if (typeof data.sum === 'string' && data.sum !== fnv1a(raw)) return { kind: 'corrupt', raw };
  let ver = NaN;
  try { ver = (JSON.parse(raw) as { version?: number }).version ?? NaN; } catch { return { kind: 'corrupt', raw }; }
  if (Number.isFinite(ver) && ver > SAVE_VERSION) return { kind: 'future', version: ver };
  const parsed = parseSave(raw);
  if (!parsed) return { kind: 'corrupt', raw };
  let previous: CloudDoc['previous'] | null = null;
  const p = data.previous;
  if (isObj(p)) {
    if (typeof p.save === 'string') previous = { rev: num(p.rev), savedAt: num(p.savedAt), v: num(p.v), save: p.save };
    else if (typeof p.raw === 'string') previous = { raw: p.raw };
  }
  return { kind: 'ok', save: parsed.save, json: raw, previous };
}

function safeText(v: unknown): string { try { return typeof v === 'string' ? v : JSON.stringify(v) ?? ''; } catch { return ''; } }

// ---------------- save code ----------------

/**
 * `IVSAVE1.<mode>.<version>.<checksum>.<base64url payload>`; mode `g` = gzip of the save JSON, `p` = the JSON itself.
 * Whitespace anywhere in a pasted code is ignored. The payload is validated through parseSave (the same migration path as
 * loading), so an old code upgrades and a damaged or foreign one is refused with a plain reason.
 */
export const CODE_PREFIX = 'IVSAVE1';
const MAX_JSON = 6_000_000;

export type CodeError = 'empty' | 'format' | 'checksum' | 'newer' | 'unsupported' | 'invalid' | 'toolarge';
export const CODE_ERRORS: Record<CodeError, string> = {
  empty: 'Paste a save code first.',
  format: 'That does not look like an Ironvale save code.',
  checksum: 'The code is damaged or incomplete. Copy it again in full.',
  newer: 'This code was made by a newer version of Ironvale. Update the app first.',
  unsupported: 'This browser cannot read compressed codes. Use a code made without compression, or another browser.',
  invalid: 'The code was readable, but the progress inside it is not valid.',
  toolarge: 'That code is too large to be a save.',
};

const toB64 = (bytes: Uint8Array): string => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const fromB64 = (text: string): Uint8Array => {
  const b = text.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b + '='.repeat((4 - (b.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

export const canCompress = (): boolean => typeof CompressionStream !== 'undefined' && typeof Response !== 'undefined';

async function pipe(bytes: Uint8Array, stream: { writable: WritableStream<Uint8Array>; readable: ReadableStream<Uint8Array> }, limit: number): Promise<Uint8Array> {
  const w = stream.writable.getWriter();
  void w.write(bytes).then(() => w.close()).catch(() => undefined);
  const reader = stream.readable.getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > limit) { void reader.cancel().catch(() => undefined); throw new Error('toolarge'); }
    parts.push(value);
  }
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

export async function encodeSaveCode(save: SaveState, opts: { compress?: boolean } = {}): Promise<string> {
  const json = serializeSave(save);
  const raw = new TextEncoder().encode(json);
  let mode = 'p';
  let payload: Uint8Array = raw;
  if (opts.compress !== false && canCompress()) {
    try { payload = await pipe(raw, new CompressionStream('gzip') as never, MAX_JSON); mode = 'g'; } catch { payload = raw; mode = 'p'; }
  }
  return [CODE_PREFIX, mode, String(save.version), fnv1a(json), toB64(payload)].join('.');
}

export type DecodeResult = { ok: true; save: SaveState; json: string } | { ok: false; error: CodeError };

export async function decodeSaveCode(text: string): Promise<DecodeResult> {
  const t = (text ?? '').replace(/\s+/g, '');
  if (!t) return { ok: false, error: 'empty' };
  const parts = t.split('.');
  if (parts.length !== 5 || parts[0] !== CODE_PREFIX || !/^[gp]$/.test(parts[1]) || !/^\d+$/.test(parts[2]) || !/^[0-9a-f]{8}$/.test(parts[3]) || !/^[A-Za-z0-9_-]*$/.test(parts[4])) return { ok: false, error: 'format' };
  if (Number(parts[2]) > SAVE_VERSION) return { ok: false, error: 'newer' };
  let json: string;
  try {
    let bytes = fromB64(parts[4]);
    if (parts[1] === 'g') {
      if (typeof DecompressionStream === 'undefined') return { ok: false, error: 'unsupported' };
      bytes = await pipe(bytes, new DecompressionStream('gzip') as never, MAX_JSON);
    } else if (bytes.length > MAX_JSON) return { ok: false, error: 'toolarge' };
    json = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch (e) {
    return { ok: false, error: (e as Error)?.message === 'toolarge' ? 'toolarge' : 'checksum' };
  }
  if (fnv1a(json) !== parts[3]) return { ok: false, error: 'checksum' };
  const parsed = parseSave(json);
  if (!parsed) return { ok: false, error: 'invalid' };
  return { ok: true, save: parsed.save, json };
}

/** A few plain numbers for the import confirmation. */
export function saveSummary(s: SaveState): { stars: number; cleared: number; weapons: number; heroes: number; tokens: number; inFight: boolean } {
  let stars = 0, cleared = 0;
  for (const p of Object.values(s.progress ?? {})) { stars += num((p as { stars?: number })?.stars); if ((p as { cleared?: boolean })?.cleared) cleared++; }
  return { stars, cleared, weapons: s.ownedWeapons.length, heroes: s.unlockedHeroes.length, tokens: s.tokens, inFight: !!s.activeEncounter };
}
