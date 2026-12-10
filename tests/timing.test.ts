import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TIMING,
  FRAME_GAP_MS,
  GOOD_CAP_MS,
  GUARD_REDUCTION,
  MIN_CONTACT_GAP_MS,
  PERFECT_CAP_MS,
  RECOVERY_COUNTDOWN_MS,
  RESULT_BEAT_MS,
  STRIKE_MULT,
  contactTimes,
  eventTime,
  foldSweep,
  positionAt,
  createDefenseSession,
  createStrikeSession,
  frame,
  gradeAt,
  hintAt,
  isFinished,
  pause,
  phaseTime,
  restorePulseGrades,
  sweepScale,
  resume,
  sessionGrades,
  tap,
  timingView,
  timingWindows,
  type TimingSession,
  type WindowOpts,
} from '../src/core/timing';
import { computeIncoming } from '../src/core/combat';

const CUE = 350;
const E = 0.001; // "just below / just above" step, in ms

/** Drive a session with frames every `step` ms from `from` to `to` (inclusive of `to`). */
function run(s: TimingSession, from: number, to: number, step = 16): TimingSession {
  let t = from;
  while (t < to) { s = frame(s, t); t += step; }
  return frame(s, to);
}

/** Tap a strike session at sweep time `t` (frames presented right up to the tap). */
function strikeAt(t: number, opts: WindowOpts & { latencyMs?: number } = {}): TimingSession {
  let s = createStrikeSession(0, opts);
  s = run(s, 0, CUE + t);
  return tap(s, CUE + t);
}

describe('timing constants', () => {
  it('match the brief', () => {
    expect(DEFAULT_TIMING).toEqual({ cueMs: 350, sweepMs: 900, goodMs: 230, perfectMs: 110 });
    expect(STRIKE_MULT).toEqual({ miss: 1, good: 1.1, perfect: 1.25 });
    expect(GUARD_REDUCTION).toEqual({ miss: 0, good: 0.25, perfect: 0.5 });
    expect(GOOD_CAP_MS).toBe(450);
    expect(PERFECT_CAP_MS).toBe(200);
  });
});

describe('intervals (closed, Perfect checked first, boundary = better grade)', () => {
  const cases: Array<[string, WindowOpts, [number, number], [number, number]]> = [
    ['default', {}, [335, 565], [395, 505]],
    ['assist ×1.3', { assist: true }, [300.5, 599.5], [378.5, 521.5]],
    ['Kite ×1.4', { widen: 0.4 }, [289, 611], [373, 527]],
    ['assist × Kite = ×1.82', { assist: true, widen: 0.4 }, [240.7, 659.3], [350, 550]],
    ['caps: Good 450, Perfect 200', { assist: true, widen: 2 }, [225, 675], [350, 550]],
    ['caps with huge widen', { widen: 50 }, [225, 675], [350, 550]],
  ];
  for (const [name, opts, good, perfect] of cases) {
    it(`${name}: Good [${good}] Perfect [${perfect}]`, () => {
      const w = timingWindows(opts);
      expect(w.good[0]).toBeCloseTo(good[0], 6);
      expect(w.good[1]).toBeCloseTo(good[1], 6);
      expect(w.perfect[0]).toBeCloseTo(perfect[0], 6);
      expect(w.perfect[1]).toBeCloseTo(perfect[1], 6);
      // centred on 450 and nested
      expect((w.good[0] + w.good[1]) / 2).toBeCloseTo(450, 6);
      expect((w.perfect[0] + w.perfect[1]) / 2).toBeCloseTo(450, 6);
      expect(w.perfect[0]).toBeGreaterThanOrEqual(w.good[0]);
      expect(w.perfect[1]).toBeLessThanOrEqual(w.good[1]);
      expect(w.good[1] - w.good[0]).toBeLessThanOrEqual(GOOD_CAP_MS + 1e-9);
      expect(w.perfect[1] - w.perfect[0]).toBeLessThanOrEqual(PERFECT_CAP_MS + 1e-9);

      const [g0, g1] = w.good, [p0, p1] = w.perfect;
      // pure grader: below / at / above every boundary
      expect(gradeAt(g0 - E, w)).toBe('miss');
      expect(gradeAt(g0, w)).toBe('good');
      expect(gradeAt(g0 + E, w)).toBe('good');
      expect(gradeAt(p0 - E, w)).toBe('good');
      expect(gradeAt(p0, w)).toBe('perfect');
      expect(gradeAt(p0 + E, w)).toBe('perfect');
      expect(gradeAt(450, w)).toBe('perfect');
      expect(gradeAt(p1 - E, w)).toBe('perfect');
      expect(gradeAt(p1, w)).toBe('perfect');
      expect(gradeAt(p1 + E, w)).toBe('good');
      expect(gradeAt(g1, w)).toBe('good');
      expect(gradeAt(g1 + E, w)).toBe('miss');

      // the same boundaries through the full session (tap on the same clock the cursor uses)
      expect(sessionGrades(strikeAt(g0 - E, opts))).toEqual(['miss']);
      expect(sessionGrades(strikeAt(g0, opts))).toEqual(['good']);
      expect(sessionGrades(strikeAt(p0, opts))).toEqual(['perfect']);
      expect(sessionGrades(strikeAt(p1 - E, opts))).toEqual(['perfect']);
      expect(sessionGrades(strikeAt(p1, opts))).toEqual(['perfect']);
      expect(sessionGrades(strikeAt(p1 + E, opts))).toEqual(['good']);
      expect(sessionGrades(strikeAt(g1, opts))).toEqual(['good']);
      expect(sessionGrades(strikeAt(g1 + E, opts))).toEqual(['miss']);
    });
  }

  it('the default boundaries are exactly 335/395/505/565', () => {
    const w = timingWindows();
    expect(w.good).toEqual([335, 565]);
    expect(w.perfect).toEqual([395, 505]);
    expect(gradeAt(334.999, w)).toBe('miss');
    expect(gradeAt(335, w)).toBe('good');
    expect(gradeAt(394.999, w)).toBe('good');
    expect(gradeAt(395, w)).toBe('perfect');
    expect(gradeAt(504.999, w)).toBe('perfect');
    expect(gradeAt(505, w)).toBe('perfect');
    expect(gradeAt(505.001, w)).toBe('good');
    expect(gradeAt(565, w)).toBe('good');
    expect(gradeAt(565.001, w)).toBe('miss');
  });

  it('tempo scales the sweep (Slow x1.15, Fast x0.8) but keeps Perfect/Good widths in ms, centred, Perfect >= 90 ms', () => {
    expect(sweepScale(1)).toBe(1);
    expect(sweepScale(1.4)).toBeCloseTo(1.15, 6);
    expect(sweepScale(0.7)).toBeCloseTo(0.8, 2);
    const fast = createDefenseSession(0, 1, { tempo: 0.7 });
    const slow = createDefenseSession(0, 1, { tempo: 1.4 });
    const std = createDefenseSession(0, 1);
    expect(fast.sweepMs).toBeLessThan(std.sweepMs);
    expect(slow.sweepMs).toBeGreaterThan(std.sweepMs);
    for (const sess of [fast, slow, std]) {
      expect(sess.perfect[1] - sess.perfect[0]).toBeGreaterThanOrEqual(90);
      expect(sess.perfect[1] - sess.perfect[0]).toBeCloseTo(110, 6);
      expect(sess.good[1] - sess.good[0]).toBeCloseTo(230, 6);
      expect((sess.perfect[0] + sess.perfect[1]) / 2).toBeCloseTo(sess.sweepMs / 2, 6);
    }
    // the cursor really is faster: Fast reaches the target (half-way) earlier on the same clock
    expect(timingView(run(fast, 0, CUE + fast.sweepMs / 2), CUE + fast.sweepMs / 2).cursor).toBeCloseTo(0.5, 6);
    expect(timingView(run(std, 0, CUE + fast.sweepMs / 2), CUE + fast.sweepMs / 2).cursor).toBeLessThan(0.45);
    // a tap exactly at the centre of a Fast sweep is Perfect
    let s = run(fast, 0, CUE + fast.sweepMs / 2);
    s = tap(s, CUE + fast.sweepMs / 2);
    expect(sessionGrades(s)).toEqual(['perfect']);
  });

  it('view intervals are the scoring intervals as sweep fractions; the sweep speed never changes', () => {
    for (const opts of [{}, { assist: true }, { assist: true, widen: 0.4 }, { widen: 9 }]) {
      const s = createStrikeSession(0, opts);
      const w = timingWindows(opts);
      const v = timingView(s, 0);
      expect(v.good[0] * 900).toBeCloseTo(w.good[0], 6);
      expect(v.perfect[1] * 900).toBeCloseTo(w.perfect[1], 6);
      expect(s.sweepMs).toBe(900);
      expect(timingView(run(s, 0, CUE + 450), CUE + 450).cursor).toBeCloseTo(0.5, 6);
    }
  });

  it('Early / Late hints', () => {
    const w = timingWindows();
    expect(hintAt(100, w)).toBe('early');
    expect(hintAt(334.9, w)).toBe('early');
    expect(hintAt(335, w)).toBe(null);
    expect(hintAt(565, w)).toBe(null);
    expect(hintAt(565.001, w)).toBe('late');
    expect(hintAt(null, w)).toBe('none');
    const s = strikeAt(200);
    expect(timingView(s, CUE + 200).hint).toBe('early');
  });

  it('latency calibration is subtracted from the tap; the frozen cursor shows the scored position', () => {
    expect(sessionGrades(strikeAt(450 + 60))).toEqual(['good']);
    const s = strikeAt(450 + 60, { latencyMs: 60 });
    expect(sessionGrades(s)).toEqual(['perfect']);
    expect(timingView(s, CUE + 520).cursor).toBeCloseTo(450 / 900, 6);
  });
});

describe('input acceptance', () => {
  it('cue taps are ignored, not consumed; the first sweep tap commits; extra taps are rejected', () => {
    let s = createStrikeSession(0);
    s = run(s, 0, 100);
    s = tap(s, 100); // cue
    expect(s.pulses[0].grade).toBe(null);
    s = run(s, 100, CUE - E);
    s = tap(s, CUE - E); // still cue
    expect(s.pulses[0].grade).toBe(null);
    s = run(s, CUE, CUE + 450);
    s = tap(s, CUE + 450);
    expect(sessionGrades(s)).toEqual(['perfect']);
    const again = tap(s, CUE + 460);
    expect(sessionGrades(again)).toEqual(['perfect']);
    // mashing: an early sweep tap commits; a later accurate tap cannot upgrade it
    let m = createStrikeSession(0);
    m = run(m, 0, CUE + 1);
    m = tap(m, CUE + 1);
    m = tap(m, CUE + 450);
    expect(sessionGrades(m)).toEqual(['miss']);
  });

  it('the very first sweep instant is accepted (start included)', () => {
    let s = createStrikeSession(0);
    s = run(s, 0, CUE);
    s = tap(s, CUE);
    expect(s.pulses[0].tapT).toBe(0);
    expect(s.pulses[0].grade).toBe('miss');
  });

  it('no tap: Outside once the sweep ends; a tap after the timeout is ignored', () => {
    let s = createStrikeSession(0);
    s = run(s, 0, CUE + 1800 - 1);
    expect(s.done).toBe(false);
    s = frame(s, CUE + 1800);
    expect(s.done).toBe(true);
    expect(sessionGrades(s)).toEqual(['miss']);
    expect(timingView(s, CUE + 1800).hint).toBe('none');
    s = tap(s, CUE + 1805);
    expect(sessionGrades(s)).toEqual(['miss']);
  });

  it('the cursor sweeps right, then back left, over the same track', () => {
    const s = createStrikeSession(0);
    const at = (ms: number) => timingView(s, CUE + ms);
    expect(at(0).cursor).toBe(0);
    expect(at(450).cursor).toBeCloseTo(0.5, 5);
    expect(at(450).leg).toBe(0);
    expect(at(900).leg).toBe(1);
    expect(at(1350).cursor).toBeCloseTo(0.5, 5);
    expect(at(1350).leg).toBe(1);
    expect(at(1700).cursor).toBeCloseTo(0.111, 2);
  });

  it('a tap on the return pass scores by the cursor position, and early/late flip on the way back', () => {
    // 1350 ms into the sweep the cursor is back at the centre: Perfect
    let s = createStrikeSession(0);
    s = run(s, 0, CUE + 1350);
    s = tap(s, CUE + 1350);
    expect(sessionGrades(s)).toEqual(['perfect']);
    expect(s.pulses[0].tapLeg).toBe(1);
    // still far right on the return pass (pos 780): that is early, not late
    let e = createStrikeSession(0);
    e = run(e, 0, CUE + 1020);
    e = tap(e, CUE + 1020);
    expect(sessionGrades(e)).toEqual(['miss']);
    expect(timingView(e, CUE + 1030).hint).toBe('early');
    // past the target on the return pass (pos 100): late
    let l = createStrikeSession(0);
    l = run(l, 0, CUE + 1700);
    l = tap(l, CUE + 1700);
    expect(timingView(l, CUE + 1710).hint).toBe('late');
  });

  it('the cursor freezes at the accepted position for the result beat, then the prompt is done', () => {
    let s = strikeAt(420);
    const at = CUE + 420;
    expect(timingView(s, at + 10).stage).toBe('result');
    s = run(s, at, at + 200);
    expect(timingView(s, at + 200).cursor).toBeCloseTo(420 / 900, 6);
    expect(timingView(s, at + 200).grade).toBe('perfect');
    expect(isFinished(s, at + RESULT_BEAT_MS - 1)).toBe(false);
    s = run(s, at + 200, at + RESULT_BEAT_MS);
    expect(isFinished(s, at + RESULT_BEAT_MS)).toBe(true);
  });

  it('frame rate does not affect grading (timestamps only)', () => {
    const go = (step: number) => {
      let s = createStrikeSession(0);
      s = run(s, 0, CUE + 430, step);
      return sessionGrades(tap(s, CUE + 430))[0];
    };
    expect(go(16)).toBe('perfect');
    expect(go(33)).toBe('perfect');
    expect(go(90)).toBe('perfect');
  });
});

describe('pause and backgrounding', () => {
  it('pause freezes the clock; resume counts down and continues from the same position', () => {
    let s = createStrikeSession(0);
    s = run(s, 0, 600);
    s = pause(s, 600);
    expect(phaseTime(s, 600)).toBe(600);
    expect(phaseTime(s, 99_999)).toBe(600);
    expect(timingView(s, 50_000).hold).toBe('paused');
    s = tap(s, 60_000); // ignored while paused
    expect(s.pulses[0].grade).toBe(null);
    s = frame(s, 70_000);
    s = resume(s, 100_000, 900);
    expect(timingView(s, 100_500).hold).toBe('countdown');
    expect(phaseTime(s, 100_500)).toBe(600);
    s = run(s, 100_000, 100_500);
    s = tap(s, 100_500); // ignored during countdown
    expect(s.pulses[0].grade).toBe(null);
    // frozen at 600 = sweep 250; target 450 is 200 ms after the countdown ends
    s = run(s, 100_500, 101_100);
    expect(timingView(s, 101_100).cursor).toBeCloseTo(450 / 900, 6);
    s = tap(s, 101_100);
    expect(sessionGrades(s)).toEqual(['perfect']);
  });

  it('pausing during the countdown keeps the same frozen position', () => {
    let s = createStrikeSession(0);
    s = run(s, 0, 700);
    s = pause(s, 700);
    s = resume(s, 2000, 1000);
    s = run(s, 2000, 2500);
    s = pause(s, 2500);
    expect(phaseTime(s, 9000)).toBe(700);
    s = resume(s, 9000, 0);
    s = run(s, 9000, 9100);
    expect(phaseTime(s, 9100)).toBe(800);
    s = tap(s, 9100);
    expect(sessionGrades(s)).toEqual(['perfect']);
  });

  it('backgrounding after frames stopped freezes at the last presented frame, not at the pause call', () => {
    let s = createStrikeSession(0);
    s = run(s, 0, 500);
    s = pause(s, 900); // frames stopped at 500 (tab hidden), pause event arrives later
    expect(phaseTime(s, 5000)).toBe(500);
  });

  it('a committed result is never replayed after pause/resume and survives JSON', () => {
    let s = strikeAt(450 + 70);
    expect(sessionGrades(s)).toEqual(['good']);
    s = pause(s, CUE + 600);
    s = JSON.parse(JSON.stringify(s)) as TimingSession;
    s = resume(s, 9000);
    s = tap(s, 9000);
    expect(sessionGrades(s)).toEqual(['good']);
  });
});

describe('frame-gap recovery', () => {
  it(`a render gap > ${FRAME_GAP_MS} ms freezes at the last presented position, counts down, then continues`, () => {
    let s = createStrikeSession(0);
    s = run(s, 0, CUE + 300);
    s = frame(s, CUE + 300 + 101); // 101 ms gap
    expect(s.recoveries).toBe(1);
    const v = timingView(s, CUE + 401);
    expect(v.hold).toBe('recovery');
    expect(v.cursor).toBeCloseTo(300 / 900, 6); // last presented position, no jump
    expect(phaseTime(s, CUE + 401 + RECOVERY_COUNTDOWN_MS - 1)).toBe(CUE + 300);
    const resumeAt = CUE + 401 + RECOVERY_COUNTDOWN_MS;
    s = run(s, CUE + 401, resumeAt);
    expect(timingView(s, resumeAt).hold).toBe(null);
    s = run(s, resumeAt, resumeAt + 150);
    s = tap(s, resumeAt + 150);
    expect(s.pulses[0].tapT).toBeCloseTo(450, 6);
    expect(sessionGrades(s)).toEqual(['perfect']);
  });

  it('a gap of exactly 100 ms is not a gap', () => {
    let s = createStrikeSession(0);
    s = run(s, 0, 400);
    s = frame(s, 500);
    expect(s.recoveries).toBe(0);
  });

  it('a tap after a stall is scored at the last PRESENTED position, not discarded', () => {
    let s = createStrikeSession(0);
    s = run(s, 0, CUE + 300); // last presented frame: cursor at 300 ms
    s = tap(s, CUE + 300 + 150, 0); // main thread stalled, the finger landed 150 ms later
    expect(s.pulses[0].grade).toBe('miss'); // 300 ms is outside Good [335, 565]: scored where the glass showed it
    expect(s.pulses[0].tapT).toBeCloseTo(300, 6);
    expect(timingView(s, CUE + 460).cursor).toBeCloseTo(300 / 900, 6);
    expect(s.recoveries).toBe(1);
  });

  it('a stalled tap uses the presentation lead (the glass shows frame time + lead) and never the later real time', () => {
    let s = createStrikeSession(0);
    s = run(s, 0, CUE + 380, 8); // last frame at 380 ms
    const t = tap(s, CUE + 380 + 400, 17);
    expect(t.pulses[0].tapT).toBeCloseTo(380 + 17, 6);
    expect(t.pulses[0].grade).toBe('perfect');
    // the lead is capped at the frame gap, so a bogus value can't score far ahead of what was shown
    expect(tap(s, CUE + 380 + 400, 5000).pulses[0].tapT).toBeCloseTo(380 + FRAME_GAP_MS, 6);
    // the drawn (frozen) cursor equals the scored one
    expect(timingView(t, CUE + 380 + 401, 17).cursor * 900).toBeCloseTo(397, 6);
  });

  it('after a consumed stalled tap the stall is excluded: the next pulse keeps its full cue and nothing is replayed', () => {
    let s = createDefenseSession(0, 2);
    s = run(s, 0, CUE + 440);
    const tapAt = CUE + 440 + 500; // 500 ms stall
    s = tap(s, tapAt, 0);
    expect(s.pulses[0].grade).toBe('perfect');
    expect(s.recoveries).toBe(1);
    // clock equals the last presented moment right after the stall, and the frame loop sees no new gap
    expect(phaseTime(s, tapAt)).toBeCloseTo(CUE + 440, 6);
    s = frame(s, tapAt + 16);
    expect(s.recoveries).toBe(1);
    // pulse 1 starts on the active clock at resolvedAt + beat, a full cue later
    s = run(s, tapAt + 16, tapAt + 16 + s.beatMs + CUE - 1);
    expect(s.cur).toBe(1);
    expect(s.pulses[1].grade).toBe(null);
  });

  it('a stalled tap that would have landed in the cue (or after the end) is NOT consumed and starts the countdown', () => {
    let s = createStrikeSession(0);
    s = run(s, 0, CUE - 100);
    s = tap(s, CUE - 100 + 300, 0);
    expect(s.pulses[0].grade).toBe(null);
    expect(s.recoveries).toBe(1);
    expect(timingView(s, CUE + 250).hold).toBe('recovery');
    // taps during the recovery countdown are ignored too
    s = tap(s, CUE + 250);
    expect(s.pulses[0].grade).toBe(null);
  });

  it('the stall countdown is short (300 ms) so a hitch costs little', () => {
    expect(RECOVERY_COUNTDOWN_MS).toBeLessThanOrEqual(300);
  });

  it('recovery preserves an already accepted pulse and never rewinds', () => {
    let s = createDefenseSession(0, 2);
    s = run(s, 0, CUE + 450);
    s = tap(s, CUE + 450);
    expect(s.pulses[0].grade).toBe('perfect');
    const before = phaseTime(s, CUE + 500);
    s = run(s, CUE + 450, CUE + 500);
    s = frame(s, CUE + 900); // 400 ms hitch
    expect(s.recoveries).toBe(1);
    expect(s.pulses[0].grade).toBe('perfect');
    expect(phaseTime(s, CUE + 950)).toBeGreaterThanOrEqual(before);
  });

  it('gaps while paused or inside a hold do not trigger recovery', () => {
    let s = createStrikeSession(0);
    s = run(s, 0, 300);
    s = pause(s, 300);
    s = frame(s, 5000);
    s = resume(s, 6000, 500);
    s = frame(s, 6400); // inside the countdown: 400 ms without a frame is fine
    expect(s.recoveries).toBe(0);
    s = frame(s, 6500);
    s = frame(s, 6550);
    expect(s.recoveries).toBe(0);
    expect(phaseTime(s, 6550)).toBe(350);
  });
});

describe('sequential defense prompts', () => {
  it('each pulse has its own cue and 900 ms sweep; prompts never overlap', () => {
    let s = createDefenseSession(0, 2);
    s = run(s, 0, CUE + 450);
    s = tap(s, CUE + 450);
    const r0 = s.pulses[0].resolvedAt!;
    expect(r0).toBe(CUE + 450);
    // during the result beat and the next cue, taps are ignored
    s = run(s, CUE + 450, r0 + 100);
    s = tap(s, r0 + 100);
    expect(s.pulses[1].grade).toBe(null);
    const p1start = r0 + s.beatMs;
    s = run(s, r0 + 100, p1start + 100);
    expect(s.cur).toBe(1);
    expect(s.pulses[1].start).toBe(p1start);
    expect(timingView(s, p1start + 100).stage).toBe('cue');
    s = tap(s, p1start + 100); // cue of pulse 2
    expect(s.pulses[1].grade).toBe(null);
    s = run(s, p1start + 100, p1start + CUE + 520);
    s = tap(s, p1start + CUE + 520);
    expect(sessionGrades(s)).toEqual(['perfect', 'good']);
  });

  it('one tap never counts for two pulses', () => {
    let s = createDefenseSession(0, 2);
    s = run(s, 0, CUE + 450);
    s = tap(s, CUE + 450);
    const once = tap(s, CUE + 450);
    expect(once.pulses[1].grade).toBe(null);
    expect(once.done).toBe(false);
  });

  it(`contacts are at least ${MIN_CONTACT_GAP_MS} ms apart at every tempo, even with the earliest possible tap`, () => {
    for (const tempo of [0.5, 0.7, 1, 1.4, 2]) {
      let s = createDefenseSession(0, 2, { tempo });
      s = run(s, 0, CUE);
      s = tap(s, CUE); // earliest tap on pulse 1
      const p1 = s.pulses[0].resolvedAt! + s.beatMs;
      s = run(s, CUE, p1 + CUE);
      s = tap(s, p1 + CUE); // earliest tap on pulse 2
      const [a, b] = contactTimes(s);
      expect(b - a).toBeGreaterThanOrEqual(MIN_CONTACT_GAP_MS);
      expect(s.sweepMs).toBe(Math.round(900 * sweepScale(tempo)));
    }
  });

  it('missing pulse 1 commits it as Outside at its timeout; pulse 2 can still be Perfect', () => {
    let s = createDefenseSession(0, 2, { assist: true });
    s = run(s, 0, CUE + 1800);
    expect(s.pulses[0].grade).toBe('miss');
    const p1 = CUE + 1800 + s.beatMs;
    s = run(s, CUE + 1800, p1 + CUE + 450);
    s = tap(s, p1 + CUE + 450);
    expect(sessionGrades(s)).toEqual(['miss', 'perfect']);
  });

  it('pause in the beat between pulses resumes into the same beat', () => {
    let s = createDefenseSession(0, 2);
    s = run(s, 0, CUE + 450);
    s = tap(s, CUE + 450);
    s = run(s, CUE + 450, CUE + 550);
    s = pause(s, CUE + 550);
    s = resume(s, 20_000, 0);
    s = frame(s, 20_000);
    expect(timingView(s, 20_000).stage).toBe('result');
    expect(timingView(s, 20_000).pulse).toBe(0);
  });

  it('the damage order: flat guard once from the total, clamp, per-pulse multiplier, round once', () => {
    const it2 = { name: 'x', damage: 21, hits: 2 as const };
    // (21 - 4) = 17 -> 8.5 per pulse -> 8.5*0.5 + 8.5*0.75 = 10.625 -> 11
    expect(computeIncoming(it2, 4, ['perfect', 'good'])).toBe(11);
    expect(computeIncoming(it2, 30, ['miss', 'miss'])).toBe(0);
    expect(computeIncoming({ name: 'y', damage: 10, hits: 1 }, 3, ['good'])).toBe(5); // 7*.75 = 5.25
  });
});

describe('resume after a reload (F-03): committed pulse grades are never replayed', () => {
  it('a defense restored with pulse 0 graded starts at pulse 1 with a fresh cue and keeps the saved grade', () => {
    const fresh = createDefenseSession(5000, 2);
    const s0 = restorePulseGrades(fresh, ['miss', null]);
    expect(s0.cur).toBe(1);
    expect(s0.done).toBe(false);
    const v = timingView(s0, 5000);
    expect(v.pulse).toBe(1);
    expect(v.stage).toBe('cue');
    expect(v.grades).toEqual(['miss', null]);
    // a tap during the restored pulse 0's old cue window does nothing to it; pulse 1 is scored normally
    let s = run(s0, 5000, 5000 + CUE + 450);
    s = tap(s, 5000 + CUE + 450);
    expect(sessionGrades(s)).toEqual(['miss', 'perfect']);
    expect(s.done).toBe(true);
  });

  it('nothing saved leaves the session untouched; everything saved marks it done', () => {
    const fresh = createStrikeSession(0);
    expect(restorePulseGrades(fresh, [null])).toBe(fresh);
    expect(restorePulseGrades(fresh, [])).toBe(fresh);
    const all = restorePulseGrades(createDefenseSession(0, 2), ['good', 'miss']);
    expect(all.done).toBe(true);
    expect(sessionGrades(all)).toEqual(['good', 'miss']);
    // a further tap cannot change a restored grade
    expect(sessionGrades(tap(all, 400))).toEqual(['good', 'miss']);
  });

  it('a restored pulse is never re-graded by a timeout', () => {
    let s = restorePulseGrades(createDefenseSession(0, 3), ['perfect', null, null]);
    s = run(s, 0, 10000);
    expect(sessionGrades(s)).toEqual(['perfect', 'miss', 'miss']);
  });
});

// ------------------------------------------------------------------ sweep accuracy (shown == scored)

/** Present frames (every 50 ms, under the frame-gap limit) up to just before `t`, like a running render loop. */
const live = (s: TimingSession, t: number): TimingSession => {
  let k = s;
  for (let x = s.startedAt + 50; x < t - 0.5; x += 50) k = frame(k, x);
  return frame(k, t - 0.25);
};

/** Small deterministic PRNG so failures reproduce. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

describe('sweep accuracy: the rendered cursor and the score read one function', () => {
  const tempos = [0.7, 0.85, 1, 1.2, 1.4];
  const latencies = [-120, -40, 0, 25, 80, 200];
  const optsList: WindowOpts[] = [{}, { assist: true }, { widen: 0.4 }, { assist: true, widen: 0.4 }];

  it('frozen cursor == scored position, for random taps, both passes, every tempo and calibration', () => {
    const rand = rng(12345);
    let n = 0, back = 0;
    for (const tempo of tempos) for (const lat of latencies) for (const wo of optsList) {
      for (let k = 0; k < 8; k++) {
        const s0 = createDefenseSession(1000, 1, { ...wo, tempo, latencyMs: lat });
        const origin = 1000 + s0.cueMs + lat;
        const T = origin + rand() * s0.sweepMs * s0.legs * 0.9999; // any instant of the sweep
        const t = T + 0; // event time
        // the position the renderer would draw for this exact clock instant (no lead)
        const drawn = timingView(live(s0, t), t).cursor;
        const pred = positionAt(s0, t);
        expect(pred).not.toBeNull();
        const done = tap(live(s0, t), t);
        const p = done.pulses[0];
        // independent oracle: fold the raw clock by hand
        const raw = t - origin;
        const leg = Math.floor(raw / s0.sweepMs);
        const within = raw - leg * s0.sweepMs;
        const pos = leg % 2 === 0 ? within : s0.sweepMs - within;
        expect(p.tapT as number).toBeCloseTo(pos, 2);
        expect(p.tapLeg).toBe(leg);
        expect(pred!.pos).toBe(p.tapT);
        expect(pred!.grade).toBe(p.grade);
        // frozen view == scored position (sub-0.001 ms; sweep fractions)
        expect(Math.abs(timingView(done, t + 5).cursor - (p.tapT as number) / s0.sweepMs)).toBeLessThan(1e-9);
        expect(Math.abs(timingView(done, t + 300).cursor - timingView(done, t + 5).cursor)).toBe(0);
        // the live cursor at that instant differs from the frozen one by float noise only
        expect(Math.abs(drawn * s0.sweepMs - (p.tapT as number))).toBeLessThan(0.002);
        n++; if (leg === 1) back++;
      }
    }
    expect(n).toBeGreaterThan(900);
    expect(back).toBeGreaterThan(300); // both passes exercised
  });

  it('grade == grade of the tap-time position, and windows are symmetric between passes', () => {
    const rand = rng(777);
    for (const wo of optsList) {
      const w = timingWindows(wo);
      for (let k = 0; k < 400; k++) {
        const pos = rand() * 900;
        const s0 = createStrikeSession(0, wo);
        // the same track position reached outward (t = pos) and on the way back (t = 1800 - pos)
        const out = tap(live(s0, CUE + pos), CUE + pos);
        const ret = tap(live(s0, CUE + 1800 - pos), CUE + 1800 - pos);
        if (pos > 0 && pos < 900 && 1800 - pos < 1800) {
          expect(out.pulses[0].grade).toBe(gradeAt(pos, w));
          expect(ret.pulses[0].grade).toBe(gradeAt(pos, w));
          expect(out.pulses[0].tapLeg).toBe(0);
          expect(ret.pulses[0].tapLeg).toBe(1);
          // early/late mean the same thing on both passes: before the target in time = early
          expect(hintAt(out.pulses[0].tapT, w, 0)).toBe(hintAt(ret.pulses[0].tapT, w, 1) === 'early' ? 'late' : hintAt(ret.pulses[0].tapT, w, 1) === 'late' ? 'early' : null);
        }
      }
    }
  });

  it('a boundary tap gets the better grade on both passes', () => {
    for (const wo of optsList) {
      const w = timingWindows(wo);
      for (const [edge, want] of [[w.good[0], 'good'], [w.good[1], 'good'], [w.perfect[0], 'perfect'], [w.perfect[1], 'perfect']] as const) {
        const s0 = createStrikeSession(0, wo);
        expect(tap(live(s0, CUE + edge), CUE + edge).pulses[0].grade).toBe(want);
        expect(tap(live(s0, CUE + 1800 - edge), CUE + 1800 - edge).pulses[0].grade).toBe(want);
      }
    }
  });

  it('the display lead moves the drawn cursor ahead on the same clock, and never past the pass', () => {
    const s = run(createStrikeSession(0), 0, CUE + 300, 8);
    const raw = timingView(s, CUE + 300).cursor * 900;
    const led = timingView(s, CUE + 300, 20).cursor * 900;
    expect(raw).toBeCloseTo(300, 6);
    expect(led).toBeCloseTo(320, 6);
    // at the turn the lead folds back smoothly (continuous), and near the end it clamps at the last position
    const turn = run(createStrikeSession(0), 0, CUE + 890, 8);
    expect(timingView(turn, CUE + 890, 20).cursor * 900).toBeCloseTo(890, 6); // 910 folds back to 900 - 10
    const end = run(createStrikeSession(0), 0, CUE + 1795, 8);
    expect(timingView(end, CUE + 1795, 20).cursor * 900).toBeCloseTo(0, 6);
    // lead during the cue starts the cursor early but never negative
    expect(timingView(createStrikeSession(0), CUE - 10, 20).cursor).toBeCloseTo(10 / 900, 9);
    expect(timingView(createStrikeSession(0), 10, 20).cursor).toBe(0);
  });

  it('once a tap lands the lead no longer applies: the drawn position IS the scored position', () => {
    const s = tap(run(createStrikeSession(0), 0, CUE + 417, 8), CUE + 417);
    for (const lead of [0, 8, 20, 36]) expect(timingView(s, CUE + 500, lead).cursor * 900).toBeCloseTo(s.pulses[0].tapT as number, 6);
  });

  it('a frame-gap pause freezes the drawn cursor where the last frame left it, then continues from there', () => {
    let s = run(createStrikeSession(0), 0, CUE + 300, 8);
    const before = timingView(s, CUE + 300, 20).cursor;
    s = frame(s, CUE + 300 + 400); // main thread stalled 400 ms
    const during = timingView(s, CUE + 700 + 100, 20);
    expect(during.hold).toBe('recovery');
    expect(Math.abs(during.cursor - before)).toBeLessThan(1e-9);
    // a tap during the countdown is ignored, and the window has not shifted when the clock resumes
    const t = tap(s, CUE + 700 + 100);
    expect(t.pulses[0].grade).toBeNull();
    const resumeAt = s.holdUntil as number;
    const after = timingView(run(s, resumeAt, resumeAt + 100, 8), resumeAt + 100, 20).cursor * 900;
    expect(after).toBeCloseTo(300 + 20 + 100, 3);
  });

  it('latency applies identically to the shown and the scored position (cue is cueMs + latency)', () => {
    for (const lat of [-100, 0, 60, 150]) {
      const s0 = createStrikeSession(0, { latencyMs: lat });
      const tScore = CUE + lat + 450;
      expect(timingView(run(s0, 0, tScore, 8), tScore).cursor).toBeCloseTo(0.5, 9);
      expect(sessionGrades(tap(live(s0, tScore), tScore))).toEqual(['perfect']);
      // before the cursor leaves the edge a tap is ignored
      expect(tap(live(s0, CUE + lat), CUE + lat - 0.5).pulses[0].grade).toBeNull();
      // and the prompt times out exactly when the last pass ends on that same clock
      const end = CUE + lat + 1800;
      expect(sessionGrades(run(s0, 0, end - 1, 8))).toEqual(['miss']); // not finished yet but unresolved counts as miss
      expect(run(s0, 0, end - 1, 8).pulses[0].resolvedAt).toBeNull();
      expect(run(s0, 0, end + 1, 8).pulses[0].resolvedAt).toBeCloseTo(end, 6);
    }
  });

  it('taps: after the last pass is ignored (clean timeout miss), a second tap never re-scores', () => {
    let s = run(createStrikeSession(0), 0, CUE + 1799, 8);
    s = tap(s, CUE + 1799.5);
    expect(s.pulses[0].grade).not.toBeNull(); // 1799.5 is still inside the last pass: pos 0.5 = miss
    expect(s.pulses[0].grade).toBe('miss');
    const late = tap(run(createStrikeSession(0), 0, CUE + 1900, 8), CUE + 1900);
    expect(late.pulses[0].grade).toBe('miss');
    expect(late.pulses[0].tapT).toBeNull(); // timeout, not a tap
    const once = tap(run(createStrikeSession(0), 0, CUE + 450, 8), CUE + 450);
    const twice = tap(once, CUE + 452);
    expect(twice.pulses[0].tapT).toBe(once.pulses[0].tapT);
    expect(twice.pulses[0].grade).toBe('perfect');
  });
});

describe('eventTime (pointerdown timestamp on the sweep clock)', () => {
  it('uses the event stamp when plausible, else now', () => {
    expect(eventTime(1000, 1008)).toBe(1000);
    expect(eventTime(1008.004, 1008)).toBe(1008); // within 5 ms in the future: clamped to now
    expect(eventTime(1020, 1008)).toBe(1008); // implausible future
    expect(eventTime(0, 1008)).toBe(1008);
    expect(eventTime(NaN, 1008)).toBe(1008);
    expect(eventTime(-5, 1008)).toBe(1008);
    expect(eventTime(100, 1008)).toBe(1008); // stale (>750 ms old)
    expect(eventTime(500, 1008)).toBe(500); // a queued tap from a main-thread stall keeps its own time
  });
  it('converts epoch-millisecond stamps (some WebViews) with timeOrigin', () => {
    const origin = 1.7e12;
    expect(eventTime(origin + 1000, 1008, origin)).toBeCloseTo(1000, 6);
    expect(eventTime(origin + 5000, 1008, origin)).toBe(1008);
  });
  it('foldSweep is continuous at every turn', () => {
    for (const sweep of [720, 900, 1035]) {
      expect(foldSweep(sweep - 1e-9, sweep).pos).toBeCloseTo(sweep, 6);
      expect(foldSweep(sweep, sweep).pos).toBeCloseTo(sweep, 6);
      expect(foldSweep(sweep + 1e-9, sweep).pos).toBeCloseTo(sweep, 6);
    }
  });
});
