import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TIMING,
  GUARD_REDUCTION,
  STRIKE_MULT,
  createDefenseSession,
  createStrikeSession,
  gradeOffset,
  gradeStrikeTap,
  needlePosition,
  pause,
  phaseTime,
  resume,
  sessionGrades,
  tap,
  tick,
  timingView,
  windowHalfWidths,
  type TimingSession,
} from '../src/core/timing';

describe('timing constants', () => {
  it('match the brief', () => {
    expect(DEFAULT_TIMING).toEqual({ cueMs: 350, sweepMs: 900, goodMs: 220, perfectMs: 90 });
    expect(STRIKE_MULT).toEqual({ miss: 1, good: 1.1, perfect: 1.25 });
    expect(GUARD_REDUCTION).toEqual({ miss: 0, good: 0.25, perfect: 0.5 });
  });
});

describe('grade boundaries', () => {
  it('Good = 220 ms total, Perfect = nested 90 ms, inclusive', () => {
    const h = windowHalfWidths();
    expect(h).toMatchObject({ good: 110, perfect: 45 });
    expect(gradeOffset(0, h)).toBe('perfect');
    expect(gradeOffset(45, h)).toBe('perfect');
    expect(gradeOffset(-45, h)).toBe('perfect');
    expect(gradeOffset(45.5, h)).toBe('good');
    expect(gradeOffset(110, h)).toBe('good');
    expect(gradeOffset(-110, h)).toBe('good');
    expect(gradeOffset(110.5, h)).toBe('miss');
  });

  it('needle centre is the target: sweep starts after the 350 ms cue', () => {
    const sweepStart = 1000 + 350;
    expect(needlePosition(sweepStart + 450, sweepStart, 900)).toBe(0.5);
    expect(gradeStrikeTap(sweepStart + 450, sweepStart)).toBe('perfect');
    expect(gradeStrikeTap(sweepStart + 450 + 46, sweepStart)).toBe('good');
    expect(gradeStrikeTap(sweepStart + 450 - 111, sweepStart)).toBe('miss');
    expect(gradeStrikeTap(sweepStart - 10, sweepStart)).toBe('miss');
  });

  it('assist ×1.3 and Kite ×1.4 widen windows multiplicatively', () => {
    expect(windowHalfWidths({ assist: true }).good).toBeCloseTo(143);
    expect(windowHalfWidths({ widen: 0.4 }).perfect).toBeCloseTo(63);
    const both = windowHalfWidths({ assist: true, widen: 0.4 });
    expect(both.factor).toBeCloseTo(1.82);
    expect(both.good).toBeCloseTo(200.2);
    expect(gradeStrikeTap(450 + 150, 0)).toBe('miss');
    expect(gradeStrikeTap(450 + 150, 0, { assist: true, widen: 0.4 })).toBe('good');
    expect(gradeStrikeTap(450 + 80, 0, { assist: true, widen: 0.4 })).toBe('perfect');
  });

  it('latency calibration is subtracted from tap time', () => {
    expect(gradeStrikeTap(450 + 60, 0)).toBe('good');
    expect(gradeStrikeTap(450 + 60, 0, { latencyMs: 60 })).toBe('perfect');
  });
});

describe('TimingSession reducer', () => {
  const T0 = 10_000;
  const target = T0 + 350 + 450;

  it('ignores taps during the cue; only the first valid tap counts', () => {
    let s = createStrikeSession(T0);
    s = tap(s, T0 + 100); // during cue
    expect(s.grades).toEqual([null]);
    s = tap(s, target + 5);
    expect(s.grades).toEqual(['perfect']);
    expect(s.done).toBe(true);
    const again = tap(s, target + 300);
    expect(again.grades).toEqual(['perfect']);
    // mashing: the first tap in the sweep commits, later accurate taps do not upgrade it
    let m = createStrikeSession(T0);
    m = tap(m, T0 + 351);
    m = tap(m, target);
    expect(m.grades).toEqual(['miss']);
  });

  it('no tap: miss once the sweep ends (tick)', () => {
    let s = createStrikeSession(T0);
    s = tick(s, T0 + 350 + 899);
    expect(s.done).toBe(false);
    s = tick(s, T0 + 350 + 901);
    expect(s.done).toBe(true);
    expect(sessionGrades(s)).toEqual(['miss']);
  });

  it('pause freezes the phase clock; resume continues from the frozen position (after countdown)', () => {
    let s = createStrikeSession(T0);
    s = pause(s, T0 + 600);
    expect(phaseTime(s, T0 + 600)).toBe(600);
    expect(phaseTime(s, T0 + 99_999)).toBe(600);
    expect(timingView(s, T0 + 50_000).stage).toBe('paused');
    s = tap(s, T0 + 60_000); // ignored while paused
    expect(s.grades).toEqual([null]);
    s = resume(s, T0 + 100_000, 1000);
    expect(timingView(s, T0 + 100_500).stage).toBe('countdown');
    expect(phaseTime(s, T0 + 100_500)).toBe(600);
    s = tap(s, T0 + 100_500); // ignored during countdown
    expect(s.grades).toEqual([null]);
    expect(phaseTime(s, T0 + 101_000)).toBe(600);
    // frozen at 600; target at 800 -> 200 ms after countdown ends
    expect(timingView(s, T0 + 101_200).needle).toBeCloseTo(0.5);
    s = tap(s, T0 + 101_200);
    expect(s.grades).toEqual(['perfect']);
  });

  it('pausing during the resume countdown keeps the same frozen position', () => {
    let s = createStrikeSession(T0);
    s = pause(s, T0 + 700);
    s = resume(s, T0 + 2000, 1000);
    s = pause(s, T0 + 2500);
    expect(phaseTime(s, T0 + 9000)).toBe(700);
    s = resume(s, T0 + 9000, 0);
    expect(phaseTime(s, T0 + 9100)).toBe(800);
    s = tap(s, T0 + 9100);
    expect(s.grades).toEqual(['perfect']);
  });

  it('a committed tap is never replayed after pause/resume and survives JSON', () => {
    let s = createStrikeSession(T0);
    s = tap(s, target + 70);
    expect(s.grades).toEqual(['good']);
    s = pause(s, target + 100);
    s = JSON.parse(JSON.stringify(s)) as TimingSession;
    s = resume(s, target + 5000);
    s = tap(s, target + 5000);
    expect(s.grades).toEqual(['good']);
  });

  it('low frame rate is irrelevant: grading uses timestamps only', () => {
    const run = (fps: number | null) => {
      let s = createStrikeSession(T0);
      if (fps) for (let t = T0; t < target + 30; t += 1000 / fps) s = tick(s, t);
      s = tap(s, target + 30);
      return s.grades[0];
    };
    expect(run(null)).toBe('perfect');
    expect(run(60)).toBe('perfect');
    expect(run(30)).toBe('perfect');
    expect(run(7)).toBe('perfect');
  });
});

describe('defense sessions', () => {
  it('two pulses are >= 650 ms apart at every tempo; tempo scales the sweep', () => {
    for (const tempo of [0.5, 0.75, 1, 1.25, 1.6]) {
      const s = createDefenseSession(0, 2, { tempo });
      expect(s.targets[1] - s.targets[0]).toBeGreaterThanOrEqual(650);
      expect(s.targets[0]).toBeCloseTo(450 * tempo);
    }
    expect(createDefenseSession(0, 1, { tempo: 1.5 }).sweepMs).toBeCloseTo(1350);
    expect(createDefenseSession(0, 1, { tempo: 0.7 }).sweepMs).toBeCloseTo(630);
  });

  it('each pulse is graded separately; only the first tap per pulse counts', () => {
    let s = createDefenseSession(0, 2);
    const [t1, t2] = s.targets.map((t) => t + 350);
    s = tap(s, t1 + 2);
    s = tap(s, t1 + 20); // second tap in pulse 1 region: ignored
    expect(s.grades).toEqual(['perfect', null]);
    s = tap(s, t2 + 80);
    expect(s.grades).toEqual(['perfect', 'good']);
    expect(s.done).toBe(true);
  });

  it('skipping pulse 1 commits it as miss; pulse 2 can still be perfect', () => {
    let s = createDefenseSession(0, 2, { assist: true });
    const t2 = s.targets[1] + 350;
    s = tap(s, t2 - 10);
    expect(sessionGrades(s)).toEqual(['miss', 'perfect']);
  });

  it('view exposes targets and windows as sweep fractions', () => {
    const s = createDefenseSession(0, 2);
    const v = timingView(s, 0);
    expect(v.stage).toBe('cue');
    expect(v.targets.length).toBe(2);
    expect(v.goodHalf).toBeCloseTo(110 / s.sweepMs);
  });
});
