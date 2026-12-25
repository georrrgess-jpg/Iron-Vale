/**
 * Game store: owns the SaveState, persists after every committed change (before any animation),
 * and notifies listeners. All mutations go through pure core functions.
 *
 * Persistence layers (see docs/SAVING.md): every committed change is written synchronously to localStorage here (and
 * stamped with a rising `rev`); the cloud engine (src/app/cloud.ts, wired in cloud_boot.ts) is told through `hooks` and
 * writes behind it; the Save code is built from `store.save` on demand.
 */
import type { SaveState, Settings } from '../core/types';
import {
  loadSave, writeSave, serializeSave, SAVE_KEY, BACKUP_KEY, CORRUPT_KEY, PREIMPORT_KEY, MIGRATION_NOTICE_KEY,
  type StorageAdapter, type LoadStatus, type MigrationNotice,
} from '../core/save';
import { stampSave, revOf } from '../core/savesync';
import { CLOUD_META_KEY, CONFLICT_KEY } from './cloud';
import { setVolumes, setVoiceVolume, setHaptics } from '../game/audio';

const memory = new Map<string, string>();
let storageFailed = false;
const ls = (): Storage | null => { try { return window.localStorage; } catch { return null; } };
const storage: StorageAdapter = {
  get(k) { try { return window.localStorage.getItem(k) ?? memory.get(k) ?? null; } catch { storageFailed = true; return memory.get(k) ?? null; } },
  set(k, v) { try { window.localStorage.setItem(k, v); memory.delete(k); } catch { storageFailed = true; memory.set(k, v); } },
};
/** Raw access for the cloud engine and the Save code (same fallback as the game's own save). */
export const saveStorage: StorageAdapter = storage;

type Listener = (s: SaveState) => void;

/** Called by the cloud wiring; all optional, so the store works alone (tests, no platform db). */
export interface StoreHooks {
  /** a change was persisted locally */
  onChange?(): void;
  /** page is going away or hidden: push anything pending (the local write already happened) */
  onFlush?(): void;
  /** delete the cloud copy; resolves true when it is gone */
  resetCloud?(): Promise<boolean>;
  afterReset?(): void;
  /** the local save was replaced on purpose (import) and must win over the cloud copy */
  onImport?(): void;
}

class Store {
  save!: SaveState;
  status: LoadStatus = 'new';
  hooks: StoreHooks = {};
  private listeners = new Set<Listener>();
  private lastJson: string | null = null;
  private lifecycleOn = false;

  init(): void {
    const seed = (Date.now() ^ Math.floor(performance.now() * 1000)) >>> 0;
    const r = loadSave(storage, Date.now(), seed);
    this.save = r.save;
    this.status = r.status;
    this.applySettings();
    // Same write as always at boot (normalised save, backup rotation), but NOT a progress change: no rev bump.
    this.lastJson = serializeSave(this.save);
    writeSave(storage, this.save, this.lastJson);
    this.verifyStorage();
    this.installLifecycle();
  }

  /** True once localStorage threw or silently dropped a write: progress then lives only in memory (and the cloud). */
  get storageFailing(): boolean { return storageFailed; }

  /** Read back what was just written: some webviews accept setItem and keep nothing. */
  private verifyStorage(): void {
    try {
      const l = ls();
      if (!l) { storageFailed = true; return; }
      const key = this.status === 'future_version' ? 'ironvale.save.session' : SAVE_KEY;
      if (l.getItem(key) !== this.lastJson) storageFailed = true;
    } catch { storageFailed = true; }
  }

  /** Synchronous flush of the local layer and a nudge to the cloud layer. Safe to call at any time. */
  flush(): void {
    try { this.persist(); } catch { /* never throw from a lifecycle event */ }
    try { this.hooks.onFlush?.(); } catch { /* ignore */ }
  }

  private installLifecycle(): void {
    if (this.lifecycleOn || typeof window === 'undefined') return;
    this.lifecycleOn = true;
    const flush = () => this.flush();
    document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
    window.addEventListener('pagehide', flush);
    window.addEventListener('beforeunload', flush);
    // iOS may freeze a page without pagehide
    document.addEventListener('freeze', flush);
  }

  /** One-time "progress carried over" notice left by a v1-v3 -> v4 migration (F-22); null once seen. */
  get migrationNotice(): MigrationNotice | null {
    const raw = storage.get(MIGRATION_NOTICE_KEY);
    if (!raw) return null;
    try { return JSON.parse(raw) as MigrationNotice; } catch { return null; }
  }
  dismissMigrationNotice(): void { storage.set(MIGRATION_NOTICE_KEY, ''); }

  /** Commit a new save: persisted synchronously before the caller animates anything. */
  set(next: SaveState): void {
    this.save = next;
    this.persist();
    this.listeners.forEach((l) => l(this.save));
  }

  update(fn: (s: SaveState) => SaveState): void { this.set(fn(this.save)); }

  /**
   * Swap in a whole save that arrived from outside (cloud restore, import) WITHOUT bumping its stamp, and re-apply settings.
   * The caller decides when this is safe (not mid-combat); listeners are told like for any change.
   */
  replace(next: SaveState): void {
    this.save = next;
    this.lastJson = serializeSave(next);
    writeSave(storage, next, this.lastJson);
    this.applySettings();
    this.listeners.forEach((l) => l(this.save));
  }

  /** Make an imported save the live one. The save the player had stays in PREIMPORT_KEY (and BACKUP_KEY until the next write). */
  importSave(next: SaveState): void {
    storage.set(PREIMPORT_KEY, serializeSave(this.save));
    const stamped = stampSave({ ...next, rev: Math.max(revOf(next), revOf(this.save)) }, Date.now());
    this.replace(stamped);
    this.hooks.onChange?.();
    this.hooks.onImport?.();
  }

  setSettings(patch: Partial<Settings>): void {
    const next = { ...this.save.settings, ...patch };
    // Raising a volume slider while muted means the player wants sound back.
    if (next.muted && patch.muted === undefined && ((patch.music ?? 0) > 0 || (patch.sfx ?? 0) > 0 || (patch.voice ?? 0) > 0)) next.muted = false;
    this.set({ ...this.save, settings: next });
    this.applySettings();
  }

  get muted(): boolean { return !!this.save.settings.muted; }

  /**
   * Master mute (pause-menu Sound toggle). Music/effects levels are never touched, so un-muting restores
   * exactly what the player set (including a deliberate 0). Pass a value to set it, omit to flip.
   */
  toggleMute(muted: boolean = !this.muted): void {
    if (muted === this.muted) return;
    this.setSettings({ muted });
  }

  setFlag(k: string, v = true): void {
    if (this.save.flags[k] === v) return;
    this.set({ ...this.save, flags: { ...this.save.flags, [k]: v } });
  }

  applySettings(): void {
    const s = this.save.settings;
    setVolumes(s.muted ? 0 : s.music, s.muted ? 0 : s.sfx);
    setVoiceVolume(s.muted || s.voiceOff ? 0 : s.voice ?? 0.9);
    setHaptics(s.haptics);
    const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const reduced = s.reducedMotion || (prefersReduced && this.save.flags.followSystemMotion !== false && !this.save.flags.motionChosen);
    document.documentElement.classList.toggle('reduced', !!reduced);
    document.documentElement.classList.toggle('reduced-anim', !!reduced);
  }

  get reduced(): boolean { return document.documentElement.classList.contains('reduced'); }

  subscribe(l: Listener): () => void { this.listeners.add(l); return () => this.listeners.delete(l); }

  /**
   * Write the save to localStorage. A save whose content did not change since the last write is skipped; a changed one gets
   * rev+1 and a monotonic savedAt first, so "which save is further along" never depends on the device clock alone.
   */
  persist(): void {
    let json = serializeSave(this.save);
    if (json === this.lastJson) return;
    this.save = stampSave(this.save, Date.now());
    json = serializeSave(this.save);
    this.lastJson = json;
    writeSave(storage, this.save, json);
    try { this.hooks.onChange?.(); } catch { /* sync problems never block play */ }
  }

  /** Debug/testing helper: wipe local progress synchronously. Keys that carry a pending cloud deletion are kept. */
  reset(): void {
    const l = ls();
    const keep = new Set([CLOUD_META_KEY]);
    if (l) {
      try {
        const doomed: string[] = [];
        for (let i = 0; i < l.length; i++) { const k = l.key(i); if (k && (k.startsWith('ironvale.save') || k === MIGRATION_NOTICE_KEY)) doomed.push(k); }
        for (const k of doomed) if (!keep.has(k)) l.removeItem(k);
        for (const k of [SAVE_KEY, BACKUP_KEY, CORRUPT_KEY, PREIMPORT_KEY, CONFLICT_KEY]) l.removeItem(k);
      } catch { /* ignore */ }
    }
    memory.clear();
    storageFailed = false;
    this.init();
  }

  /** Player-facing reset: the cloud copy is deleted first (or remembered for the next connection), then local storage. */
  async resetAll(): Promise<{ cloud: 'cleared' | 'pending' | 'none' }> {
    let cloud: 'cleared' | 'pending' | 'none' = 'none';
    if (this.hooks.resetCloud) cloud = (await this.hooks.resetCloud().catch(() => false)) ? 'cleared' : 'pending';
    this.reset();
    this.listeners.forEach((l) => l(this.save));
    this.hooks.afterReset?.();
    return { cloud };
  }
}

export const store = new Store();
