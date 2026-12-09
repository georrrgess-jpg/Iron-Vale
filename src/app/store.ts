/**
 * Game store: owns the SaveState, persists after every committed change (before any animation),
 * and notifies listeners. All mutations go through pure core functions.
 */
import type { SaveState, Settings } from '../core/types';
import { loadSave, writeSave, MIGRATION_NOTICE_KEY, type StorageAdapter, type LoadStatus, type MigrationNotice } from '../core/save';
import { setVolumes, setHaptics } from '../game/audio';

const memory = new Map<string, string>();
const storage: StorageAdapter = {
  get(k) { try { return window.localStorage.getItem(k); } catch { return memory.get(k) ?? null; } },
  set(k, v) { try { window.localStorage.setItem(k, v); } catch { memory.set(k, v); } },
};

type Listener = (s: SaveState) => void;

class Store {
  save!: SaveState;
  status: LoadStatus = 'new';
  private listeners = new Set<Listener>();

  init(): void {
    const seed = (Date.now() ^ Math.floor(performance.now() * 1000)) >>> 0;
    const r = loadSave(storage, Date.now(), seed);
    this.save = r.save;
    this.status = r.status;
    this.applySettings();
    this.persist();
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
    this.listeners.forEach((l) => l(next));
  }

  update(fn: (s: SaveState) => SaveState): void { this.set(fn(this.save)); }

  setSettings(patch: Partial<Settings>): void {
    const next = { ...this.save.settings, ...patch };
    // Raising a volume slider while muted means the player wants sound back.
    if (next.muted && patch.muted === undefined && ((patch.music ?? 0) > 0 || (patch.sfx ?? 0) > 0)) next.muted = false;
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
    setHaptics(s.haptics);
    const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const reduced = s.reducedMotion || (prefersReduced && this.save.flags.followSystemMotion !== false && !this.save.flags.motionChosen);
    document.documentElement.classList.toggle('reduced', !!reduced);
    document.documentElement.classList.toggle('reduced-anim', !!reduced);
  }

  get reduced(): boolean { return document.documentElement.classList.contains('reduced'); }

  subscribe(l: Listener): () => void { this.listeners.add(l); return () => this.listeners.delete(l); }

  persist(): void { writeSave(storage, this.save); }

  /** Debug/testing helper: wipe progress. */
  reset(): void {
    try { window.localStorage.removeItem('ironvale.save'); window.localStorage.removeItem('ironvale.save.backup'); } catch { /* ignore */ }
    memory.clear();
    this.init();
  }
}

export const store = new Store();
