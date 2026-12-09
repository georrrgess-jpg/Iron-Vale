/**
 * Game store: owns the SaveState, persists after every committed change (before any animation),
 * and notifies listeners. All mutations go through pure core functions.
 */
import type { SaveState, Settings } from '../core/types';
import { loadSave, writeSave, type StorageAdapter, type LoadStatus } from '../core/save';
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

  /** Commit a new save: persisted synchronously before the caller animates anything. */
  set(next: SaveState): void {
    this.save = next;
    this.persist();
    this.listeners.forEach((l) => l(next));
  }

  update(fn: (s: SaveState) => SaveState): void { this.set(fn(this.save)); }

  setSettings(patch: Partial<Settings>): void {
    this.set({ ...this.save, settings: { ...this.save.settings, ...patch } });
    this.applySettings();
  }

  setFlag(k: string, v = true): void {
    if (this.save.flags[k] === v) return;
    this.set({ ...this.save, flags: { ...this.save.flags, [k]: v } });
  }

  applySettings(): void {
    const s = this.save.settings;
    setVolumes(s.music, s.sfx);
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
