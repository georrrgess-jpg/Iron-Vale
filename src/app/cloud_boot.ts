/**
 * Browser wiring for the cloud save engine: resolves `window.claude` capabilities (feature-detected, never awaited by boot),
 * connects the engine to the store, the router and the toast, and keeps the Home warning dot honest.
 */
import { createSync, describeStatus, needsAttention, type Connection, type SyncEngine, type SyncStatus } from './cloud';
import { store, saveStorage } from './store';
import { app } from './app';
import { toast } from '../ui/dom';
import { openSaveNote, openStorageWarning } from '../ui/save_ui';

type Claude = { use?: (name: string) => Promise<unknown> };

let engine: SyncEngine | null = null;
export const cloud = (): SyncEngine | null => engine;

/** Screens where swapping the live save is safe: menus and tab roots. Never combat, rewards, a reveal or an open modal. */
const SAFE_SCREENS = new Set(['title', 'home', 'campaign', 'armory', 'heroes', 'journal']);
export function canApplyNow(): boolean {
  if (!app.root) return true;
  if (app.modalLayer) return false;
  if (app.stack.length > 1) return false;
  const name = app.topName;
  return !name || SAFE_SCREENS.has(name);
}

const caps = new Map<string, Promise<unknown | null>>();
/** `claude.use(name)` once per attempt: a pending call is shared (it can take a minute), a null answer is forgotten so the next attempt asks again. */
function useCap(name: string): Promise<unknown | null> {
  const c = (window as unknown as { claude?: Claude }).claude;
  if (!c || typeof c.use !== 'function') return Promise.resolve(null);
  let p = caps.get(name);
  if (!p) {
    p = Promise.resolve().then(() => c.use!(name)).then((v) => v ?? null, () => null).then((v) => {
      if (v === null) caps.delete(name); else engine?.retry();   // a late answer wakes the engine if it had given up
      return v;
    });
    caps.set(name, p);
  }
  return p;
}
async function connect(): Promise<Connection | null> {
  const [db, user] = await Promise.all([useCap('db'), useCap('user')]);
  return db && user ? { db, user } as Connection : null;
}

export function currentStatus(): SyncStatus | null { return engine ? { ...engine.status } : null; }
export function statusView(now = Date.now()) {
  const s = engine?.status ?? { state: 'unavailable', lastSyncedAt: null, dirtySince: null, error: null, pendingRemote: false, disabledReason: null } as SyncStatus;
  return describeStatus(s, now, !store.storageFailing || s.state === 'ready');
}

/** Re-render whatever the player is looking at after the live save was replaced from the cloud. */
function refreshAfterRestore(): void {
  app.refreshAfterRestore();
}

let warned = false;
function updateWarn(): void {
  const s = engine?.status;
  if (!s) return;
  // Outside the artifact platform (no window.claude at all) there is no account to be out of sync with: only a failing device store counts.
  const hasPlatform = typeof (window as unknown as { claude?: Claude }).claude?.use === 'function';
  const bad = hasPlatform
    ? needsAttention(s, Date.now(), navigator.onLine !== false, !store.storageFailing || s.state === 'ready')
    : store.storageFailing;
  document.documentElement.classList.toggle('save-warn', bad);
}

/** Once-only notes: how saving works (after the first cleared mission), and a plain warning when nothing can keep progress. */
function notes(): void {
  if (app.modalLayer || app.topName !== 'home') return;
  const s = engine?.status;
  if (store.storageFailing && s && (s.state === 'unavailable' || s.state === 'error') && !warned) {
    warned = true;
    openStorageWarning();
    return;
  }
  const f = store.save.flags;
  const hasProgress = Object.values(store.save.progress ?? {}).some((p) => p?.cleared);
  // the first session stays about the fights: this note waits until the opening missions are behind the player
  const settled = Object.values(store.save.progress ?? {}).filter((x) => x?.cleared).length >= 5;
  if (!f.saveNoteSeen && hasProgress && settled && !store.save.pendingReveal) {
    openSaveNote();
  }
}

export function startCloudSync(): SyncEngine {
  if (engine) return engine;
  engine = createSync({
    getSave: () => store.save,
    canApply: canApplyNow,
    applyRemote: (save) => {
      store.replace(save);
      refreshAfterRestore();
      toast('Progress restored from your account');
    },
    connect,
    storage: saveStorage,
    isDisabled: () => store.status === 'future_version',
    onStatus: () => updateWarn(),
  });
  store.hooks = {
    onChange: () => engine?.changed(),
    onFlush: () => engine?.flush(),
    resetCloud: () => engine!.resetCloud(),
    afterReset: () => engine?.endReset(),
    onImport: () => engine?.forceLocal(),
  };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) engine?.visible(); });
  window.addEventListener('online', () => engine?.retry());
  window.setInterval(() => { updateWarn(); notes(); }, 2000);
  // never part of boot: the engine starts after the first screen has had its turn
  window.setTimeout(() => engine?.start(), 300);
  return engine;
}
