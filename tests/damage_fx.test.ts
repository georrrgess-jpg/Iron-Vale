import { describe, expect, it, vi } from 'vitest';
import type { Geo } from '../src/ui/damage_fx';
import { explainStrike } from '../src/core/damage_explain';
import { setup } from './combat_helpers';

// damage_fx plays sounds through the audio module, which wants a browser: the pure functions under test need none of it
vi.mock('../src/game/audio', () => ({ sfx: () => {}, buzz: () => {} }));
const { centerRange, chipText, countSteps, placeCluster, planDamage, splitHits, tallyFromBreakdown, tallyTimes, tierFor } = await import('../src/ui/damage_fx');

describe('damage popup tiers', () => {
  it('scales with the share of the foe max HP and the grade', () => {
    expect(tierFor(4, 110)).toBe(0);
    expect(tierFor(12, 110)).toBe(1);
    expect(tierFor(22, 110)).toBe(2);
    expect(tierFor(40, 110)).toBe(3);
    expect(tierFor(12, 110, 'perfect')).toBe(2); // Perfect lifts a tier
    expect(tierFor(40, 110, 'perfect')).toBe(3); // ... up to huge; only a kill goes beyond
  });
  it('a kill is at least huge, and a blow far past the last HP is an overkill', () => {
    expect(tierFor(5, 110, 'miss', true, 5)).toBe(3);
    expect(tierFor(30, 110, 'miss', true, 10)).toBe(4);
    expect(tierFor(60, 110, 'miss', true, 200)).toBe(4);
  });
});

describe('damage popup arithmetic', () => {
  it('splits a total so the hits add up exactly', () => {
    for (const total of [1, 7, 13, 40, 99]) for (const w of [[1], [1, 1], [1, 0.5, 1], [0.5, 0.5, 0.5, 1]]) {
      const hits = splitHits(total, w);
      expect(hits.length).toBe(w.length);
      expect(hits.reduce((a, b) => a + b, 0)).toBe(total);
    }
    expect(splitHits(5, [])).toEqual([]);
  });
  it('count-up steps end exactly on the target and never overshoot it', () => {
    for (const [from, to] of [[10, 31], [52, 96], [20, 22], [30, 14]]) {
      const steps = countSteps(from, to, 5);
      expect(steps[steps.length - 1]).toBe(to);
      for (const s of steps) expect(s >= Math.min(from, to) && s <= Math.max(from, to)).toBe(true);
    }
  });
  it('part chips read as a number plus a name, without noise words', () => {
    expect(chipText({ label: 'Perfect timing', text: '+25%', tone: 'perfect' })).toBe('+25% Perfect');
    expect(chipText({ label: 'Armor', text: '-20%', tone: 'armor' })).toBe('-20% Armor');
  });
});

describe('damage popup timing', () => {
  it('the count-up lands after the chips have flown in, later with more chips', () => {
    const a = tallyTimes(1), b = tallyTimes(3);
    expect(a.land).toBeGreaterThan(a.first);
    expect(b.land).toBeGreaterThan(a.land);
    expect(a.land).toBe(Math.round(a.first + a.span));
  });
  it('a plan keeps its lane until the number has landed and had time to be read', () => {
    const plain = planDamage({ kind: 'strike', amount: 10, max: 110 });
    expect(plain.hold).toBeGreaterThanOrEqual(780);
    expect(plain.land).toBeLessThan(150);
    const big = planDamage({ kind: 'strike', amount: 96, max: 110, hpBefore: 40, grade: 'perfect', killed: true, from: 52, steps: [58, 77, 96], parts: [{ label: 'a', text: '+1', tone: 'bonus' }, { label: 'b', text: '+2', tone: 'bonus' }, { label: 'c', text: '+3', tone: 'perfect' }] });
    expect(big.tier).toBe(4);
    expect(big.chips).toBe(3);
    expect(big.hold).toBeGreaterThan(big.land + 500);
    expect(big.slow).toBeGreaterThan(1);
  });
  it('reduced motion is a plain, short fade: no count-up and no chips flying', () => {
    const r = planDamage({ kind: 'strike', amount: 96, max: 110, grade: 'perfect', parts: [{ label: 'a', text: '+1', tone: 'bonus' }] }, true);
    expect(r.land).toBe(0);
    expect(r.hold).toBeLessThanOrEqual(800);
  });
  it('the multi-hit count caps the chips so the cluster stays small', () => {
    expect(planDamage({ kind: 'hurt', amount: 20, max: 100, hits: [4, 4, 4, 4, 4, 4] }).chips).toBe(4);
  });
});

describe('damage popup tally follows the real breakdown', () => {
  it('ends exactly on the damage combat applies, for every grade', () => {
    const { state, ctx } = setup();
    for (const g of ['miss', 'good', 'perfect'] as const) {
      const b = explainStrike(state, ctx.weapon, 'garrick', g, { attackMultiplier: ctx.attackMultiplier });
      const t = tallyFromBreakdown(b);
      if (t.steps.length) expect(t.steps[t.steps.length - 1]).toBe(b.total);
      else expect(t.from).toBe(b.total);
      expect(t.parts.length).toBeLessThanOrEqual(3);
    }
  });
});

describe('damage popup placement', () => {
  const lane = { left: 14, right: 306, top: 126, bottom: 183, bankMid: 160 };
  const geo = (avoid: Geo['avoid']): Geo => ({ impact: { x: 264, y: 142 }, lane, avoid });
  it('always rests inside the lane', () => {
    const w = 120, h = 70;
    const { x0, x1, y0, y1 } = centerRange(lane, w, h);
    const p = placeCluster(geo([]), w, h);
    expect(p.x).toBeGreaterThanOrEqual(x0);
    expect(p.x).toBeLessThanOrEqual(x1);
    expect(p.y).toBeGreaterThanOrEqual(y0);
    expect(p.y).toBeLessThanOrEqual(y1);
  });
  it('keeps off a face when there is room beside it', () => {
    const face = { left: 248, top: 114, width: 34, height: 23 };
    const w = 100, h = 40;
    const p = placeCluster(geo([{ rect: face, weight: 10 }]), w, h);
    const clear = p.x + w / 2 <= face.left || p.x - w / 2 >= face.left + face.width || p.y - h / 2 >= face.top + face.height || p.y + h / 2 <= face.top;
    expect(clear).toBe(true);
  });
});
