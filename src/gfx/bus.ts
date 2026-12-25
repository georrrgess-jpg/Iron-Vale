/**
 * Effects bus: game code says what happened, the mounted WebGL stage (if any) shows it.
 * `gfx.emit(event, data)` is a no-op when no stage is mounted, so callers never need to check.
 * Pure module: no DOM, no imports, safe in tests and in core-adjacent code.
 */
export type GfxElement = 'frost' | 'ember' | 'storm' | 'ward';
export type GfxGrade = 'perfect' | 'great' | 'good' | 'miss';
export type GfxSide = 'foe' | 'hero';

export interface GfxEvents {
  /** a full element meter discharges on someone */
  surge: { element: GfxElement; target: GfxSide; power?: number };
  /** hero ultimate cinematic, `ms` long (1500 to 2200) */
  ult: { hero: string; ms: number };
  /** the player skipped the ultimate: jump to its final flash */
  ultSkip: Record<string, never>;
  /** a strike lands. `target` defaults to the foe */
  hit: { grade: GfxGrade | string; family?: string; amount: number; heavy?: boolean; target?: GfxSide; /** share of the target's health it took, 0..1 */ power?: number };
  /** the hero braces against a blow */
  guard: { grade: GfxGrade | string };
  /** the foe's armor shatters */
  break: { target?: GfxSide };
  death: { boss?: boolean; target?: GfxSide };
  /** boss phase change */
  phase: { index?: number };
  heal: { amount?: number; target?: GfxSide };
  /** a lasting status is applied or cleared (burn, chill, shock, barrier, stun...) */
  status: { id: string; on: boolean; target?: GfxSide };
}
export type GfxEventName = keyof GfxEvents;
export type GfxHandler = <K extends GfxEventName>(event: K, data: GfxEvents[K]) => void;

const sinks = new Set<GfxHandler>();

export const gfx = {
  /** Fire and forget. Never throws: an effect may fail, the fight may not. */
  emit<K extends GfxEventName>(event: K, data: GfxEvents[K]): void {
    for (const s of sinks) {
      try { s(event, data); } catch (e) { if (typeof console !== 'undefined') console.warn('[gfx]', event, e); }
    }
  },
  /** Subscribe a stage; returns the unsubscribe. */
  on(handler: GfxHandler): () => void {
    sinks.add(handler);
    return () => { sinks.delete(handler); };
  },
  /** true while a stage is mounted and drawing (callers may skip their DOM version of an effect) */
  get active(): boolean { return sinks.size > 0; },
};
