/**
 * IRONVALE — seeded deterministic PRNG (mulberry32).
 * State is a plain uint32 number so it serialises in CombatState.rngState.
 * Every helper is pure: it returns the value and the next state.
 */

/** Derive an initial rng state from any integer seed (mixes the seed so 1,2,3… diverge quickly). */
export function seedState(seed: number): number {
  let h = (Math.floor(seed) ^ 0x9e3779b9) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return h;
}

/** Next uint32 value and next state. */
export function nextU32(state: number): [number, number] {
  const s = (state + 0x6d2b79f5) >>> 0;
  let t = s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return [(t ^ (t >>> 14)) >>> 0, s];
}

/** Float in [0, 1). */
export function nextFloat(state: number): [number, number] {
  const [u, s] = nextU32(state);
  return [u / 4294967296, s];
}

/** Integer in [min, max] inclusive. */
export function nextInt(state: number, min: number, max: number): [number, number] {
  if (max < min) throw new Error(`nextInt: empty range ${min}..${max}`);
  const [f, s] = nextFloat(state);
  return [min + Math.floor(f * (max - min + 1)), s];
}

/** Uniform pick from a non-empty array. */
export function pick<T>(state: number, items: readonly T[]): [T, number] {
  if (items.length === 0) throw new Error('pick: empty array');
  const [i, s] = nextInt(state, 0, items.length - 1);
  return [items[i], s];
}

/** Weighted pick; weights must be >= 0 with a positive sum. */
export function weightedPick<T>(state: number, items: readonly T[], weight: (item: T) => number): [T, number] {
  let total = 0;
  for (const it of items) total += Math.max(0, weight(it));
  if (total <= 0) throw new Error('weightedPick: zero total weight');
  const [f, s] = nextFloat(state);
  let r = f * total;
  for (const it of items) {
    r -= Math.max(0, weight(it));
    if (r < 0) return [it, s];
  }
  return [items[items.length - 1], s];
}

/** Fisher–Yates shuffle returning a new array. */
export function shuffle<T>(state: number, items: readonly T[]): [T[], number] {
  const out = items.slice();
  let s = state;
  for (let i = out.length - 1; i > 0; i--) {
    let j: number;
    [j, s] = nextInt(s, 0, i);
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return [out, s];
}
