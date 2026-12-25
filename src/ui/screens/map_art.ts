/**
 * Campaign map geometry and moods: the smooth road between two stops, and the particles of each region.
 */
// ---------------------------------------------------------------- trail
export type Pt = [number, number];

/** Smooth cubic Bezier segment (Catmull-Rom) from p1 to p2 given its neighbours. */
export function legPath(p0: Pt, p1: Pt, p2: Pt, p3: Pt): string {
  const t = 0.5 / 3 * 2; // tension
  const c1: Pt = [p1[0] + (p2[0] - p0[0]) * t / 2, p1[1] + (p2[1] - p0[1]) * t / 2];
  const c2: Pt = [p2[0] - (p3[0] - p1[0]) * t / 2, p2[1] - (p3[1] - p1[1]) * t / 2];
  const f = (n: number) => n.toFixed(1);
  return `M${f(p1[0])} ${f(p1[1])}C${f(c1[0])} ${f(c1[1])} ${f(c2[0])} ${f(c2[1])} ${f(p2[0])} ${f(p2[1])}`;
}

// ---------------------------------------------------------------- ambient region effects
export type FxKind = 'petals' | 'leaves' | 'fog' | 'wisps' | 'embers' | 'snow' | 'dust' | 'sparks' | 'ash' | 'rime';
/** One drifting-particle theme per chapter (index = chapter - 1): kind, colour, whether birds cross the sky. */
export const REGION_FX: ReadonlyArray<{ kind: FxKind; color: string; birds: boolean }> = [
  { kind: 'petals', color: '#ffd3bd', birds: true },
  { kind: 'leaves', color: '#a9d46a', birds: true },
  { kind: 'fog', color: '#cfe6ee', birds: true },
  { kind: 'wisps', color: '#9af5c0', birds: false },
  { kind: 'embers', color: '#ffa43a', birds: false },
  { kind: 'snow', color: '#eaf6ff', birds: false },
  { kind: 'dust', color: '#f0d9a0', birds: true },
  { kind: 'sparks', color: '#8fe3ff', birds: false },
  { kind: 'petals', color: '#f3eefa', birds: false },
  { kind: 'ash', color: '#b9c8da', birds: false },
  { kind: 'rime', color: '#eaf6ff', birds: false }, // chapter 11: snow drifting down through rising forge embers
];
