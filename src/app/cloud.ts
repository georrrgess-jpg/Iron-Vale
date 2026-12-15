/**
 * Cloud save sync engine (pure: no DOM, no window, no store). Everything it touches is injected, so tests drive it with a
 * fake db and fake timers.
 *
 * The local save is always the one the game plays from. The engine runs in the background:
 *   connect (db + user, retried with backoff for ~90 s, never blocks boot)  ->  first TRUSTED read of
 *   data/users/<id>/ironvale (a cache-only snapshot is never trusted)  ->  reconcile  ->  write-through, debounced.
 *
 * Reconcile (see core/savesync.ts for the order): the save that is further along wins. The loser is never deleted: it goes
 * to `ironvale.save.conflict` locally and to `previous` in the cloud document when the two have truly diverged.
 * A newer cloud save is applied only at a safe point (not mid-combat, no modal open), otherwise it waits.
 */
import { serializeSave, type StorageAdapter } from '../core/save';
import {
  CLOUD_MAX_BYTES, CLOUD_WARN_BYTES, byteLength, compareStamps, decodeCloudDoc, encodeCloudDoc, isPristine, previousCopy, revOf, stampOf,
  type CloudDoc, type RemoteDecode,
} from '../core/savesync';
import type { SaveState } from '../core/types';

export const CONFLICT_KEY = 'ironvale.save.conflict';
export const CLOUD_META_KEY = 'ironvale.cloud.meta';
export const cloudPath = (uid: string) => `data/users/${uid}/ironvale`;

// ---------------- the slice of the platform db we use ----------------
export interface Snap { exists: boolean; data(): unknown; metadata?: { fromCache?: boolean; hasPendingWrites?: boolean } }
export interface DocRef {
  get(): Promise<Snap>;
  set(data: object): Promise<unknown>;
  delete(): Promise<unknown>;
  onSnapshot?(next: (s: Snap) => void, error?: (e: unknown) => void): () => void;
}
export interface Db { doc(path: string): DocRef }
export interface UserCap { id(): Promise<string | null | undefined> }
export interface Connection { db: Db; user: UserCap }

// ---------------- status ----------------
export type CloudState = 'off' | 'connecting' | 'unavailable' | 'ready' | 'saving' | 'error' | 'disabled';
export interface SyncStatus {
  state: CloudState;
  /** epoch ms of the last confirmed write or equal-read; null = never this session */
  lastSyncedAt: number | null;
  /** epoch ms since which local changes are not in the cloud; null = nothing pending */
  dirtySince: number | null;
  error: string | null;
  /** a newer cloud save is waiting for a safe moment */
  pendingRemote: boolean;
  disabledReason: 'newer-save' | 'newer-cloud' | null;
}

export interface SyncEvent {
  type: 'restored' | 'conflict' | 'oversize' | 'large' | 'corrupt' | 'previous-dropped' | 'write-failed' | 'read-failed' | 'cache-only' | 'future' | 'reset' | 'unavailable';
  detail?: string;
}

export interface SyncConfig {
  debounceMs: number; maxWaitMs: number; opTimeoutMs: number; windowMs: number;
  backoffMs: number[]; retryMs: number[]; safePollMs: number;
}
export const DEFAULT_CONFIG: SyncConfig = {
  debounceMs: 1500, maxWaitMs: 15000, opTimeoutMs: 10000, windowMs: 90000,
  backoffMs: [0, 1000, 2000, 4000, 8000, 15000, 30000], retryMs: [5000, 15000, 45000, 120000], safePollMs: 1500,
};

export interface SyncDeps {
  /** The save the game is playing right now. */
  getSave(): SaveState;
  /** Make `save` the live save (keeping its stamp) and refresh the UI. Only called when canApply() is true. */
  applyRemote(save: SaveState, info: { diverged: boolean }): void;
  /** Safe moment to swap the live save (not mid-combat, no modal). */
  canApply(): boolean;
  /** One attempt at resolving the platform capabilities. null = not available (yet). */
  connect(): Promise<Connection | null>;
  storage: StorageAdapter;
  now?(): number;
  config?: Partial<SyncConfig>;
  onStatus?(s: SyncStatus): void;
  onEvent?(e: SyncEvent): void;
  /** the newer-build local save case: the cloud must not be touched */
  isDisabled?(): boolean;
}

interface Meta { baseRev?: number; createdAt?: number; pending?: 'reset' | 'force'; lastSyncedAt?: number }

export interface SyncEngine {
  readonly status: SyncStatus;
  readonly diag: ReadonlyArray<{ t: number; type: string; detail?: string }>;
  start(): void;
  /** local save changed (already written to local storage) */
  changed(): void;
  /** write now if anything is pending; synchronous start (pagehide / visibilitychange) */
  flush(): void;
  /** user asked: write now and tell whether the cloud has it */
  saveNow(): Promise<boolean>;
  /** user asked to retry / page became visible again */
  retry(): void;
  visible(): void;
  /** delete the cloud copy; false = could not (the deletion is remembered and retried on the next connection) */
  resetCloud(): Promise<boolean>;
  endReset(): void;
  /** the local save was replaced on purpose (import): it must beat the cloud copy */
  forceLocal(): void;
  /** apply a deferred cloud save if the moment is right */
  safePoint(): void;
  subscribe(fn: (s: SyncStatus) => void): () => void;
  dispose(): void;
}

class Timeout extends Error { constructor() { super('timeout'); } }
function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Timeout()), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}
/** `exists` is a boolean property on the platform's snapshots; tolerate the method form too. */
const existsOf = (s: Snap): boolean => !!(typeof s.exists === 'function' ? (s.exists as unknown as () => boolean)() : s.exists);
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 120);

export function createSync(deps: SyncDeps): SyncEngine {
  const cfg: SyncConfig = { ...DEFAULT_CONFIG, ...deps.config };
  const now = () => (deps.now ? deps.now() : Date.now());
  const listeners = new Set<(s: SyncStatus) => void>();
  const diag: Array<{ t: number; type: string; detail?: string }> = [];

  const status: SyncStatus = { state: 'off', lastSyncedAt: null, dirtySince: null, error: null, pendingRemote: false, disabledReason: null };
  let conn: Connection | null = null;
  let doc: DocRef | null = null;
  let unsub: (() => void) | null = null;
  let ready = false;            // a trusted read has been reconciled
  let disposed = false;
  let frozen = false;           // a reset is in progress
  let loopId = 0;               // cancels stale connect/read loops
  let looping = false;
  let lastPushedRev = -1;       // rev of the save the cloud holds as of our last write/read
  let lastPushedHash = '';
  let keptPrevious: CloudDoc['previous'] | null = null;
  let previousDirty = false;
  let pendingRemote: Snap | null = null;
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let pollTimer: ReturnType<typeof setTimeout> | null = null;
  let retryStep = 0;
  let firstDirtyAt = 0;
  let tail: Promise<void> | null = null;

  // ---- plumbing
  function emit(): void {
    const copy = { ...status };
    deps.onStatus?.(copy);
    listeners.forEach((l) => { try { l(copy); } catch { /* a listener never breaks sync */ } });
  }
  function set(p: Partial<SyncStatus>): void { Object.assign(status, p); emit(); }
  function note(type: SyncEvent['type'], detail?: string): void {
    diag.push({ t: now(), type, detail });
    if (diag.length > 40) diag.shift();
    try { deps.onEvent?.({ type, detail }); } catch { /* ignore */ }
  }
  function enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const p = tail ? tail.then(fn) : fn();      // idle queue: the work starts synchronously (pagehide)
    const t: Promise<void> = p.then(() => undefined, () => undefined).then(() => { if (tail === t) tail = null; });
    tail = t;
    return p;
  }
  function readMeta(): Meta {
    try { const raw = deps.storage.get(CLOUD_META_KEY); return raw ? (JSON.parse(raw) as Meta) ?? {} : {}; } catch { return {}; }
  }
  function writeMeta(patch: { [K in keyof Meta]?: Meta[K] | null }): void {
    const m: Meta = { ...readMeta() };
    for (const [k, v] of Object.entries(patch)) { if (v === null || v === undefined) delete (m as Record<string, unknown>)[k]; else (m as Record<string, unknown>)[k] = v; }
    try { deps.storage.set(CLOUD_META_KEY, JSON.stringify(m)); } catch { /* ignore */ }
  }
  /** rev both sides are known to share: only trusted while the meta belongs to this very game. */
  function baseRev(local: SaveState): number {
    const m = readMeta();
    return m.createdAt === local.createdAt ? Math.max(0, m.baseRev ?? 0) : 0;
  }
  const disabled = () => status.state === 'disabled' || !!deps.isDisabled?.();

  function markClean(rev: number): void {
    lastPushedRev = rev;
    firstDirtyAt = 0;
    const local = deps.getSave();
    writeMeta({ baseRev: rev, createdAt: local.createdAt, lastSyncedAt: now() });
    set({ lastSyncedAt: now(), dirtySince: revOf(local) > rev ? status.dirtySince ?? now() : null, error: null, state: 'ready' });
  }

  // ---- connect + first read
  async function attempt(id: number): Promise<boolean> {
    const c = await withTimeout(deps.connect(), cfg.opTimeoutMs);
    if (id !== loopId || !c) return false;
    const uid = await withTimeout(c.user.id(), cfg.opTimeoutMs);
    if (id !== loopId || typeof uid !== 'string' || !uid || uid.includes('/')) return false;
    conn = c;
    doc = c.db.doc(cloudPath(uid));
    return true;
  }

  async function run(): Promise<void> {
    if (looping || disposed) return;
    looping = true;
    const id = ++loopId;
    const t0 = now();
    try {
      if (!doc) {
        set({ state: 'connecting', error: null });
        let i = 0;
        for (;;) {
          let ok = false;
          try { ok = await attempt(id); } catch { ok = false; }
          if (id !== loopId || disposed) return;
          if (ok) break;
          const wait = cfg.backoffMs[Math.min(i++, cfg.backoffMs.length - 1)];
          if (now() - t0 + wait > cfg.windowMs) { set({ state: 'unavailable' }); note('unavailable'); return; }
          await sleep(wait);
          if (id !== loopId || disposed) return;
        }
      }
      // first trusted read
      subscribe();
      const t1 = now();
      let i = 0;
      for (;;) {
        if (ready) return;
        let snap: Snap | null = null;
        try { snap = await withTimeout(doc!.get(), cfg.opTimeoutMs); } catch (e) { note('read-failed', errText(e)); }
        if (id !== loopId || disposed) return;
        if (snap && snap.metadata?.fromCache !== true) { await enqueue(() => reconcile(snap!, 'initial')); return; }
        if (snap) note('cache-only');
        if (ready) return;
        const wait = cfg.backoffMs[Math.min(++i, cfg.backoffMs.length - 1)] || 1000;
        if (now() - t1 + wait > cfg.windowMs) { set({ state: 'error', error: snap ? 'Only an offline copy of your account save was available.' : 'Could not read your account save.' }); return; }
        await sleep(wait);
        if (id !== loopId || disposed) return;
      }
    } finally { looping = false; }
  }

  function subscribe(): void {
    if (unsub || !doc?.onSnapshot) return;
    try {
      unsub = doc.onSnapshot((s) => { if (!disposed) void enqueue(() => onLive(s)).catch(() => undefined); }, (e) => note('read-failed', 'snapshot ' + errText(e)));
    } catch (e) { note('read-failed', 'subscribe ' + errText(e)); }
  }

  async function onLive(s: Snap): Promise<void> {
    if (s.metadata?.hasPendingWrites) return;        // our own write echoing back
    if (s.metadata?.fromCache === true) return;
    if (frozen) return;
    await reconcile(s, ready ? 'live' : 'initial');
  }

  // ---- reconcile
  function storeConflict(json: string): void {
    try { deps.storage.set(CONFLICT_KEY, json); } catch { /* ignore */ }
  }

  async function reconcile(snap: Snap, source: 'initial' | 'live' | 'deferred' | 'refresh'): Promise<void> {
    if (disposed || frozen) return;
    if (snap.metadata?.fromCache === true) return;
    let data: unknown; try { data = snap.data(); } catch { data = undefined; }
    let remote: RemoteDecode = decodeCloudDoc(existsOf(snap), data);
    const meta = readMeta();
    if (meta.pending === 'reset') {
      // a reset on this device could not reach the cloud earlier: finish it before anything is compared
      try { await withTimeout(Promise.resolve(doc!.delete()), cfg.opTimeoutMs); writeMeta({ pending: null }); remote = { kind: 'none' }; keptPrevious = null; lastPushedRev = -1; note('reset', 'cloud copy cleared'); }
      catch (e) { note('write-failed', 'reset ' + errText(e)); set({ state: 'error', error: 'Could not clear your account save.' }); return; }
    }
    const local = deps.getSave();
    const force = meta.pending === 'force';
    ready = true;
    pendingRemote = null;
    if (status.pendingRemote) set({ pendingRemote: false });
    if (disabled()) { set({ state: 'disabled', disabledReason: status.disabledReason ?? 'newer-save' }); return; }

    if (remote.kind === 'future') { set({ state: 'disabled', disabledReason: 'newer-cloud' }); note('future', String(remote.version)); return; }
    if (remote.kind === 'corrupt') {
      note('corrupt', 'cloud document unreadable');
      if (remote.raw.length < 300_000) { keptPrevious = { raw: remote.raw }; previousDirty = true; }
      if (isPristine(local)) { set({ state: 'ready', error: null }); return; }
      await push(true); return;
    }
    if (remote.kind === 'none') {
      lastPushedRev = -1;
      if (isPristine(local) && !force) { set({ state: 'ready', error: null }); return; }
      await push(true); return;
    }
    // remote.kind === 'ok'
    if (remote.previous) keptPrevious = remote.previous;
    const lj = serializeSave(local);
    const ls = stampOf(local, lj), rs = stampOf(remote.save, remote.json);
    const cmp = force ? 1 : compareStamps(ls, rs);
    const base = baseRev(local);
    if (cmp === 0) { lastPushedHash = rs.hash; markClean(ls.rev); return; }
    if (cmp > 0) {
      // local is further along: the cloud copy is kept as `previous` when it holds changes this device never saw
      const diverged = force || ls.createdAt !== rs.createdAt || rs.rev > base;
      if (diverged) { keptPrevious = previousCopy(remote.save, remote.json); previousDirty = true; storeConflict(remote.json); note('conflict', 'cloud copy kept as previous'); }
      await push(true); return;
    }
    // the cloud copy is further along
    if (!deps.canApply()) { pendingRemote = snap; set({ pendingRemote: true, state: status.state === 'connecting' ? 'ready' : status.state }); schedulePoll(); return; }
    const diverged = ls.createdAt !== rs.createdAt || (ls.rev > base && rs.rev > base) || ls.score > rs.score;
    if (diverged && !isPristine(local)) {
      storeConflict(lj);
      keptPrevious = previousCopy(local, lj); previousDirty = true;
      note('conflict', 'local copy kept as conflict');
    }
    deps.applyRemote(remote.save, { diverged });
    note('restored', source);
    lastPushedHash = rs.hash;
    markClean(rs.rev);
    if (previousDirty) await push(true);
  }

  function schedulePoll(): void {
    if (pollTimer || disposed) return;
    pollTimer = setTimeout(() => { pollTimer = null; safePoint(); if (pendingRemote) schedulePoll(); }, cfg.safePollMs);
  }
  function safePoint(): void {
    if (!pendingRemote || disposed || !deps.canApply()) return;
    const s = pendingRemote;
    void enqueue(() => reconcile(s, 'deferred')).catch(() => undefined);
  }

  // ---- write
  async function push(force = false): Promise<boolean> {
    if (disposed || frozen || !ready || !doc || disabled()) return false;
    if (pendingRemote) return false;                 // a newer cloud save is waiting: reconcile decides, a push would clobber it
    const save = deps.getSave();
    const json = serializeSave(save);
    const rev = revOf(save);
    const hash = stampOf(save, json).hash;
    if (!force && rev === lastPushedRev && hash === lastPushedHash && !previousDirty) { markClean(rev); return true; }
    let prev = keptPrevious;
    let body = encodeCloudDoc(save, json, prev);
    let size = byteLength(JSON.stringify(body));
    if (size > CLOUD_WARN_BYTES && prev) { prev = null; body = encodeCloudDoc(save, json, null); size = byteLength(JSON.stringify(body)); note('previous-dropped', `kept copy left out: document would be ${size} bytes`); }
    if (size > CLOUD_MAX_BYTES) { set({ state: 'error', error: 'Your save is too large for your account storage. Use Save code to keep a copy.' }); note('oversize', String(size)); return false; }
    if (size > CLOUD_WARN_BYTES) note('large', String(size));
    set({ state: 'saving', error: null });
    try {
      await withTimeout(Promise.resolve(doc.set(body)), cfg.opTimeoutMs);
    } catch (e) {
      note('write-failed', errText(e));
      set({ state: 'error', error: 'Could not reach your account.' });
      scheduleRetry();
      return false;
    }
    retryStep = 0;
    if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
    if (prev === keptPrevious) previousDirty = false;
    lastPushedHash = hash;
    if (readMeta().pending === 'force') writeMeta({ pending: null });
    markClean(rev);
    if (revOf(deps.getSave()) > rev) scheduleWrite();           // changed during the write: one more debounced write, no loop
    return true;
  }

  function scheduleRetry(): void {
    if (retryTimer || disposed) return;
    const wait = cfg.retryMs[Math.min(retryStep++, cfg.retryMs.length - 1)];
    retryTimer = setTimeout(() => { retryTimer = null; void enqueue(() => push(true)).catch(() => undefined); }, wait);
  }

  function scheduleWrite(): void {
    if (disposed || frozen || !ready || disabled()) return;
    if (debounceTimer) clearTimeout(debounceTimer);
    const sinceFirst = now() - (firstDirtyAt || now());
    const wait = Math.max(0, Math.min(cfg.debounceMs, cfg.maxWaitMs - sinceFirst));
    debounceTimer = setTimeout(() => { debounceTimer = null; void enqueue(() => push()).catch(() => undefined); }, wait);
  }

  // ---- public
  const engine: SyncEngine = {
    status,
    diag,
    start() {
      if (disposed || looping || ready) return;
      if (deps.isDisabled?.()) { set({ state: 'disabled', disabledReason: 'newer-save' }); return; }
      void run();
    },
    changed() {
      if (disposed) return;
      if (!firstDirtyAt) firstDirtyAt = now();
      if (status.dirtySince === null) status.dirtySince = now();
      emit();
      scheduleWrite();
    },
    flush() {
      if (disposed || frozen) return;
      if (debounceTimer) { clearTimeout(debounceTimer); debounceTimer = null; }
      if (!ready || status.dirtySince === null) return;
      void enqueue(() => push()).catch(() => undefined);
    },
    async saveNow() {
      if (disposed) return false;
      if (debounceTimer) { clearTimeout(debounceTimer); debounceTimer = null; }
      if (!ready) { engine.retry(); return false; }
      if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
      return enqueue(() => push(true)).catch(() => false);
    },
    retry() {
      if (disposed || frozen) return;
      if (disabled()) return;
      if (ready) { if (status.state === 'error') void enqueue(() => push(true)).catch(() => undefined); return; }
      if (looping) return;
      if (status.state === 'unavailable' || status.state === 'error') void run();
    },
    visible() {
      if (disposed || frozen) return;
      if (!ready) { engine.retry(); return; }
      if (status.state === 'error') { engine.retry(); return; }
      // a socket may have slept while hidden: look at the cloud copy once more
      const d = doc; if (!d) return;
      void enqueue(async () => {
        try { const s = await withTimeout(d.get(), cfg.opTimeoutMs); if (s.metadata?.fromCache !== true) await reconcile(s, 'refresh'); } catch { /* the next change or visit tries again */ }
      }).catch(() => undefined);
    },
    async resetCloud() {
      frozen = true;
      if (debounceTimer) { clearTimeout(debounceTimer); debounceTimer = null; }
      if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
      pendingRemote = null; set({ pendingRemote: false, dirtySince: null });
      writeMeta({ pending: 'reset', baseRev: 0 });
      const d = doc;
      if (!d) return false;
      try {
        await enqueue(() => withTimeout(Promise.resolve(d.delete()), cfg.opTimeoutMs));
        writeMeta({ pending: null, baseRev: 0 });
        keptPrevious = null; previousDirty = false; lastPushedRev = -1; lastPushedHash = '';
        note('reset', 'cloud copy cleared');
        return true;
      } catch (e) { note('write-failed', 'reset ' + errText(e)); return false; }
    },
    endReset() { frozen = false; firstDirtyAt = 0; set({ dirtySince: null, lastSyncedAt: null, error: null, state: ready ? 'ready' : status.state }); },
    forceLocal() {
      writeMeta({ pending: 'force' });
      pendingRemote = null; if (status.pendingRemote) set({ pendingRemote: false });
      if (!ready || !doc) return;
      const d = doc;
      void enqueue(async () => {
        try { const s = await withTimeout(d.get(), cfg.opTimeoutMs); if (s.metadata?.fromCache !== true) await reconcile(s, 'refresh'); else await push(true); } catch (e) { note('write-failed', 'import ' + errText(e)); set({ state: 'error', error: 'Could not reach your account.' }); scheduleRetry(); }
      }).catch(() => undefined);
    },
    safePoint,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    dispose() {
      disposed = true; loopId++;
      for (const t of [debounceTimer, retryTimer, pollTimer]) if (t) clearTimeout(t);
      debounceTimer = retryTimer = pollTimer = null;
      try { unsub?.(); } catch { /* ignore */ }
      unsub = null; listeners.clear();
    },
  };
  return engine;
}

// ---------------- status text (shared by Settings and tests) ----------------
export function agoText(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 10) return 'just now';
  if (s < 60) return `${s} s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const hr = Math.round(m / 60);
  return hr < 48 ? `${hr} h ago` : `${Math.round(hr / 24)} days ago`;
}

export interface StatusView { text: string; tone: 'good' | 'info' | 'warn' | 'bad'; canRetry: boolean }

/** How long "Connecting to your account…" may show before the honest fallback (saved on this device, retry). */
export const SLOW_CONNECT_MS = 15_000;
export interface StatusContext {
  /** false when there is no account platform at all (no `window.claude`): the device save is the whole story */
  platform?: boolean;
  /** epoch ms since which the engine has been trying to connect (null/undefined = unknown) */
  connectingSince?: number | null;
}

export function describeStatus(s: SyncStatus, now: number, storageOk = true, ctx: StatusContext = {}): StatusView {
  if (!storageOk && s.state !== 'ready') return { text: 'This device cannot keep your progress. Copy a Save code to carry it.', tone: 'bad', canRetry: false };
  // No account platform: never promise a connection that cannot happen.
  if (ctx.platform === false && s.state !== 'ready' && s.state !== 'saving' && s.state !== 'disabled') return { text: 'Saved on this device', tone: 'good', canRetry: false };
  switch (s.state) {
    case 'off':
    case 'connecting':
      if (s.lastSyncedAt) return { text: `Saved to your account ✓ ${agoText(now - s.lastSyncedAt)}`, tone: 'info', canRetry: false };
      if (ctx.connectingSince != null && now - ctx.connectingSince > SLOW_CONNECT_MS) return { text: 'Account sync unavailable right now - saved on this device', tone: 'warn', canRetry: true };
      return { text: 'Saved on this device. Connecting to your account…', tone: 'info', canRetry: false };
    case 'unavailable': return { text: 'Local only - sign in to the artifact to sync', tone: 'warn', canRetry: true };
    case 'saving': return { text: 'Saving…', tone: 'info', canRetry: false };
    case 'error': return { text: 'Save error - tap to retry', tone: 'bad', canRetry: true };
    case 'disabled': return { text: s.disabledReason === 'newer-cloud' ? 'Local only - your account holds a save from a newer version. Update the app.' : 'Local only - this device holds a save from a newer version. Update the app.', tone: 'warn', canRetry: false };
    case 'ready':
      if (s.pendingRemote) return { text: 'A newer save from your account is waiting. It will load when you are on a menu.', tone: 'info', canRetry: false };
      if (s.dirtySince !== null) return { text: 'Saving…', tone: 'info', canRetry: false };
      return s.lastSyncedAt ? { text: `Saved to your account ✓ ${agoText(now - s.lastSyncedAt)}`, tone: 'good', canRetry: false } : { text: 'Saved to your account ✓', tone: 'good', canRetry: false };
  }
}

/** The Home dot: only when something is wrong. */
export function needsAttention(s: SyncStatus, now: number, online: boolean, storageOk: boolean): boolean {
  if (!storageOk) return true;
  if (s.state === 'error') return true;
  if (s.state === 'disabled') return false;
  return s.dirtySince !== null && online && now - s.dirtySince > 120_000 && s.state !== 'saving';
}
