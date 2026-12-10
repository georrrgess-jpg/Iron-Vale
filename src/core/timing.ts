/**
 * IRONVALE — the timing model. One clock drives both the rendered cursor and the score.
 *
 * Every prompt (a strike, or one defense pulse) is: a 350 ms cue, then a sweep at constant speed that
 * goes left-to-right (900 ms) and straight back right-to-left (900 ms), then a short result beat during
 * which the cursor stays frozen at the accepted position. The target sits in the middle, so the cursor
 * crosses it twice: the first tap on either pass commits the prompt. Multi-hit defense runs these prompts one after another (never overlapping).
 *
 * ONE FUNCTION, ONE TIMESTAMP. The cursor's position is a pure function of the sweep clock:
 *   sweepClock = activeTime - pulse.start - cueMs - latencyMs        (ms since the cursor left the left edge)
 *   position   = foldSweep(sweepClock)                               (ms along the track, 0..sweepMs)
 * The score reads that function at the tap's event time; the renderer reads it at the frame time (plus a
 * presentation lead, see timingView). The latency calibration is part of the sweep clock, so it moves the
 * cursor you SEE and the position that is SCORED identically (there is no separate score-only offset).
 * The prompt's cue stage is therefore cueMs + latencyMs long; nothing else changes.
 *
 * Intervals are CLOSED [start, end] in sweep milliseconds (0 = left edge). At the default settings Good =
 * [335, 565] and Perfect = [395, 505]. A tap exactly on a boundary gets the better grade, on either pass.
 * Grading checks Perfect first, then Good, then Outside. Both are centred on sweepMs / 2, and the return
 * pass is the exact mirror of the outward pass, so a position grades the same on both passes. Timing
 * Assist (×1.3) and Kite's Focus (×(1 + widen)) multiply; the widths are then capped (Good ≤ 450 ms,
 * Perfect ≤ 200 ms, Perfect ≤ Good). The drawn bands use these same numbers.
 * Taps before the cursor leaves the edge (cue) or after the last pass are ignored (a prompt nobody
 * tapped times out as a miss at the end of the last pass); a tap on a resolved prompt is ignored.
 *
 * The session is a serialisable reducer. Callers pass a monotonic `now` (performance.now() or an
 * event timeStamp on the same timeline):
 *   frame(sess, now)  — call once per presented frame (render path)
 *   tap(sess, now)    — call from the input handler with the event timestamp
 *   pause / resume    — explicit pause and backgrounding
 *   timingView(sess, now) — everything the UI draws
 *
 * Frame-gap recovery: if more than 100 ms passed since the last presented frame, the session
 * freezes the active clock at the last presented position before advancing, then resumes after a
 * short countdown from that same position. Both `frame` and `tap` check this. A tap that arrives
 * after such a stall is scored at the last PRESENTED position (the one the glass is still showing,
 * so shown == scored) instead of being thrown away, and the stalled time is excluded from the clock;
 * only a tap that would not have been accepted there (cue, beat, past the end) is not consumed and
 * starts the countdown. Committed results are never rewound or replayed.
 */
import type { TimingConfig, TimingGrade } from './types';

export const DEFAULT_TIMING: TimingConfig = { cueMs: 350, sweepMs: 900, goodMs: 230, perfectMs: 110 };
/** The cursor goes right, then back left. */
export const SWEEP_LEGS = 2;
export const ASSIST_WIDEN = 1.3;
/** Kite's Focus widening fraction (factor 1 + KITE_WIDEN). */
export const KITE_WIDEN = 0.4;
export const GOOD_CAP_MS = 450;
export const PERFECT_CAP_MS = 200;
/** Minimum spacing between actual contacts of consecutive defense pulses. */
export const MIN_CONTACT_GAP_MS = 650;
/** Back-compat alias. */
export const MIN_PULSE_GAP_MS = MIN_CONTACT_GAP_MS;
/** Result beat after each prompt (cursor frozen at the accepted position). */
export const RESULT_BEAT_MS = 380;
/** Shortest beat, used by fast rhythms. beat + cue >= MIN_CONTACT_GAP_MS by construction. */
export const MIN_BEAT_MS = MIN_CONTACT_GAP_MS - DEFAULT_TIMING.cueMs;
export const MAX_BEAT_MS = 640;
/** A presentation gap longer than this triggers timing recovery. */
export const FRAME_GAP_MS = 100;
/** Short "Steady..." hold after a stall (was 600 ms; a stalled device already lost enough time). */
export const RECOVERY_COUNTDOWN_MS = 300;

export const STRIKE_MULT: Readonly<Record<TimingGrade, number>> = { miss: 1.0, good: 1.1, perfect: 1.25 };
export const GUARD_REDUCTION: Readonly<Record<TimingGrade, number>> = { miss: 0, good: 0.25, perfect: 0.5 };

// ---------------------------------------------------------------- intervals

export interface WindowOpts {
  /** Timing Assist setting */
  assist?: boolean;
  /** Kite-style widening fraction this turn (TurnBank.timingWiden, e.g. 0.4) */
  widen?: number;
  config?: TimingConfig;
}

/** Closed interval [start, end] in sweep ms. */
export type Interval = readonly [number, number];

export interface Windows {
  good: Interval;
  perfect: Interval;
  /** combined widening factor before caps */
  factor: number;
  centre: number;
}

const r3 = (x: number) => Math.round(x * 1000) / 1000;

/** Final Good/Perfect intervals for these settings (the ONLY intervals used to draw and to score). */
export function timingWindows(opts: WindowOpts = {}): Windows {
  const cfg = opts.config ?? DEFAULT_TIMING;
  const factor = (opts.assist ? ASSIST_WIDEN : 1) * (1 + Math.max(0, opts.widen ?? 0));
  const centre = cfg.sweepMs / 2;
  const goodW = Math.min(GOOD_CAP_MS, cfg.goodMs * factor);
  const perfW = Math.min(PERFECT_CAP_MS, cfg.perfectMs * factor, goodW);
  return {
    good: [r3(centre - goodW / 2), r3(centre + goodW / 2)],
    perfect: [r3(centre - perfW / 2), r3(centre + perfW / 2)],
    factor,
    centre,
  };
}

const inside = (t: number, iv: Interval) => t >= iv[0] && t <= iv[1];

/** Grade a sweep time (ms). Perfect first, then Good, then Outside ('miss'). */
export function gradeAt(t: number, w: Pick<Windows, 'good' | 'perfect'>): TimingGrade {
  if (inside(t, w.perfect)) return 'perfect';
  if (inside(t, w.good)) return 'good';
  return 'miss';
}

export type TimingHint = 'early' | 'late' | 'none' | null;

/** Cursor position (ms along the track) and the pass it is on, for a time since the sweep began. */
export function foldSweep(raw: number, sweepMs: number, legs = SWEEP_LEGS): { pos: number; leg: number } {
  if (raw < 0) return { pos: raw, leg: 0 };
  if (raw >= sweepMs * legs) return { pos: legs % 2 === 0 ? 0 : sweepMs, leg: legs - 1 };
  const leg = Math.floor(raw / sweepMs);
  const within = raw - leg * sweepMs;
  return { pos: leg % 2 === 0 ? within : sweepMs - within, leg };
}

/** Early/Late hint for a scored track position (null when inside Good). On the way back, "short of the target" means early. */
export function hintAt(t: number | null, w: Pick<Windows, 'good'>, leg = 0): TimingHint {
  if (t === null) return 'none';
  const back = leg % 2 === 1;
  if (t < w.good[0]) return back ? 'late' : 'early';
  if (t > w.good[1]) return back ? 'early' : 'late';
  return null;
}

/**
 * Event time on the performance.now() timeline. Chrome stamps input events with a DOMHighResTimeStamp on
 * that timeline; some WebViews stamp epoch milliseconds, and a few stamp 0 or stale values. Returns the
 * event's own time (the moment the finger landed, not the moment the handler ran) when it is plausible,
 * else `nowPerf`. Plausible = finite, not in the future (±5 ms), at most `maxAgeMs` old.
 */
export function eventTime(evStamp: number, nowPerf: number, timeOrigin = 0, maxAgeMs = 750): number {
  let t = evStamp;
  if (!Number.isFinite(t) || t <= 0) return nowPerf;
  if (t > 1e11) t -= timeOrigin; // epoch ms -> performance timeline
  if (!(t > 1) || t > nowPerf + 5 || t < nowPerf - maxAgeMs) return nowPerf;
  return Math.min(t, nowPerf);
}

// ---------------------------------------------------------------- session

export interface PulseState {
  /** active-clock ms when this pulse's cue starts (null until reached) */
  start: number | null;
  grade: TimingGrade | null;
  /** scored track position (ms, latency applied) of the accepted tap, null = no tap */
  tapT: number | null;
  /** which pass the accepted tap was on (0 = rightwards, 1 = back leftwards) */
  tapLeg: number;
  /** active-clock ms when the pulse resolved (tap or timeout) = the contact moment */
  resolvedAt: number | null;
}

export interface TimingLogEntry {
  kind: 'tap' | 'ignored' | 'timeout' | 'recovery' | 'pause' | 'resume';
  at: number;
  pulse: number;
  note?: string;
}

export interface TimingSession {
  kind: 'strike' | 'defense';
  /** monotonic ms when the session started */
  startedAt: number;
  cueMs: number;
  sweepMs: number;
  /** number of passes (right, then left) */
  legs: number;
  beatMs: number;
  good: Interval;
  perfect: Interval;
  latencyMs: number;
  /** monotonic ms when paused (frozen), or null */
  pausedAt: number | null;
  /** total ms the active clock has been frozen (pauses, recoveries, countdowns) */
  pausedTotal: number;
  /** after resume/recovery: clock stays frozen until this monotonic time */
  holdUntil: number | null;
  /** true while the current hold is a frame-gap recovery */
  recovering: boolean;
  /** monotonic ms of the last presented frame (or last resume) */
  lastFrameAt: number;
  pulses: PulseState[];
  /** index of the pulse currently cueing / sweeping / in its result beat */
  cur: number;
  /** all pulses resolved */
  done: boolean;
  recoveries: number;
  log: TimingLogEntry[];
}

export interface SessionOpts extends WindowOpts {
  latencyMs?: number;
  /** Announced tempo (Slow > 1, Fast < 1). Scales the sweep time; windows stay in ms, centred. */
  tempo?: number;
}

/** Sweep-time multiplier for a tempo: Slow (1.4) -> 1.15, Fast (0.7) -> 0.8, standard -> 1. */
export function sweepScale(tempo = 1): number {
  if (!(tempo > 0) || Math.abs(tempo - 1) < 0.05) return 1;
  return tempo > 1 ? 1 + Math.min(0.15, (tempo - 1) * 0.375) : 1 - Math.min(0.2, (1 - tempo) * 0.667);
}

const LOG_MAX = 40;

function makeSession(kind: TimingSession['kind'], now: number, pulses: number, beatMs: number, opts: SessionOpts): TimingSession {
  const base = opts.config ?? DEFAULT_TIMING;
  const cfg: TimingConfig = { ...base, sweepMs: Math.round(base.sweepMs * sweepScale(opts.tempo)) };
  const w = timingWindows({ ...opts, config: cfg });
  return {
    kind,
    startedAt: now,
    cueMs: cfg.cueMs,
    sweepMs: cfg.sweepMs,
    legs: SWEEP_LEGS,
    beatMs,
    good: w.good,
    perfect: w.perfect,
    latencyMs: Number.isFinite(opts.latencyMs) ? Math.max(-250, Math.min(250, opts.latencyMs as number)) : 0,
    pausedAt: null,
    pausedTotal: 0,
    holdUntil: null,
    recovering: false,
    lastFrameAt: now,
    pulses: Array.from({ length: Math.max(1, pulses) }, (_, i) => ({ start: i === 0 ? 0 : null, grade: null, tapT: null, tapLeg: 0, resolvedAt: null })),
    cur: 0,
    done: false,
    recoveries: 0,
    log: [],
  };
}

/** Strike: one prompt. */
export function createStrikeSession(now: number, opts: SessionOpts = {}): TimingSession {
  return makeSession('strike', now, 1, RESULT_BEAT_MS, opts);
}

/**
 * Defense: one prompt per pulse, sequential. `tempo` sets the announced rhythm (the result beat
 * between pulses): slow > 1 lengthens it, fast < 1 shortens it, never below the minimum contact gap.
 * The sweep speed also scales with tempo (Slow x1.15, Fast x0.8); the Good/Perfect windows stay the same width in ms and centred.
 */
export function createDefenseSession(now: number, hits: number, opts: SessionOpts & { tempo?: number } = {}): TimingSession {
  const beat = Math.round(Math.min(MAX_BEAT_MS, Math.max(MIN_BEAT_MS, RESULT_BEAT_MS * (opts.tempo ?? 1))));
  return makeSession('defense', now, Math.max(1, Math.floor(hits)), beat, opts);
}

/** Active-clock time (ms since session start, excluding frozen time). */
export function phaseTime(sess: TimingSession, now: number): number {
  let eff = now;
  if (sess.pausedAt !== null) eff = sess.pausedAt;
  else if (sess.holdUntil !== null && now < sess.holdUntil) eff = sess.holdUntil;
  return eff - sess.startedAt - sess.pausedTotal;
}

export function isHeld(sess: TimingSession, now: number): boolean {
  return sess.pausedAt !== null || (sess.holdUntil !== null && now < sess.holdUntil);
}

function copy(sess: TimingSession): TimingSession {
  return { ...sess, pulses: sess.pulses.map((p) => ({ ...p })), log: sess.log.slice(-LOG_MAX) };
}

function log(s: TimingSession, kind: TimingLogEntry['kind'], at: number, note?: string): void {
  s.log.push({ kind, at: Math.round(at * 10) / 10, pulse: s.cur, note });
  if (s.log.length > LOG_MAX) s.log.splice(0, s.log.length - LOG_MAX);
}

/** Active-clock ms at which pulse p's cursor leaves the left edge (cue + calibration). */
function sweepOrigin(s: TimingSession, p: PulseState): number {
  return (p.start ?? 0) + s.cueMs + s.latencyMs;
}

/** Commit timeouts and start following pulses up to active time A. */
function advance(s: TimingSession, A: number): void {
  while (!s.done) {
    const p = s.pulses[s.cur];
    if (p.start === null) return;
    if (p.resolvedAt === null) {
      const end = sweepOrigin(s, p) + s.sweepMs * s.legs;
      if (A < end) return;
      p.grade = 'miss';
      p.resolvedAt = end;
      log(s, 'timeout', end);
    }
    if (s.cur === s.pulses.length - 1) { s.done = true; return; }
    const next = p.resolvedAt + s.beatMs;
    if (A < next) return;
    s.cur++;
    s.pulses[s.cur].start = next;
  }
}

/** Freeze at the last presented frame, then count down from that same position. */
function enterRecovery(s: TimingSession, now: number): void {
  // Clock frozen since the last presented running moment: everything after it is excluded.
  s.pausedTotal += now - runningSince(s) + RECOVERY_COUNTDOWN_MS;
  s.holdUntil = now + RECOVERY_COUNTDOWN_MS;
  s.recovering = true;
  s.recoveries++;
  s.lastFrameAt = now;
  log(s, 'recovery', now - s.startedAt);
}

/** Last moment the running clock was presented: the last frame, or the end of a hold. */
function runningSince(s: TimingSession): number {
  return s.holdUntil !== null ? Math.max(s.lastFrameAt, s.holdUntil) : s.lastFrameAt;
}

function needsRecovery(s: TimingSession, now: number): boolean {
  if (s.done || s.pausedAt !== null) return false;
  if (s.holdUntil !== null && now < s.holdUntil) return false; // the clock is frozen anyway
  return now - runningSince(s) > FRAME_GAP_MS;
}

/** Render path: call once per presented frame. Checks the frame gap, then advances the clock. */
export function frame(sess: TimingSession, now: number): TimingSession {
  if (sess.done && sess.pausedAt === null) {
    if (now <= sess.lastFrameAt) return sess;
    const out = copy(sess);
    out.lastFrameAt = now;
    return out;
  }
  const out = copy(sess);
  if (out.pausedAt !== null) { out.lastFrameAt = now; return out; }
  if (needsRecovery(out, now)) { enterRecovery(out, now); return out; }
  if (out.holdUntil !== null && now >= out.holdUntil) { out.holdUntil = null; out.recovering = false; }
  if (now > out.lastFrameAt) out.lastFrameAt = now;
  if (!isHeld(out, now)) advance(out, phaseTime(out, now));
  return out;
}

/** Back-compat name for the render-path advance. */
export const tick = frame;

/**
 * Accept a tap at active-clock moment `at` (monotonic ms) if the current prompt is in its sweep. Mutates `out`
 * (a private copy). Returns true when the tap was consumed (the prompt resolved), false when it was ignored.
 */
function acceptTap(out: TimingSession, at: number, note = ''): boolean {
  const A = phaseTime(out, at);
  advance(out, A);
  if (out.done) return false;
  const p = out.pulses[out.cur];
  if (p.start === null || p.resolvedAt !== null) { log(out, 'ignored', A, 'beat'); return false; }
  const raw = A - sweepOrigin(out, p); // the sweep clock: same definition the renderer uses
  if (raw < 0) { log(out, 'ignored', A, 'cue'); return false; }
  if (raw >= out.sweepMs * out.legs) { log(out, 'ignored', A, 'late'); return false; }
  // µs rounding removes float noise from clock arithmetic (timestamps are never finer than this)
  const f = foldSweep(raw, out.sweepMs, out.legs);
  const t = r3(f.pos);
  p.grade = gradeAt(t, out);
  p.tapT = t;
  p.tapLeg = f.leg;
  p.resolvedAt = A;
  log(out, 'tap', A, `${p.grade}@${Math.round(t)}${note}`);
  if (out.cur === out.pulses.length - 1) out.done = true;
  return true;
}

/**
 * Input path. The first fresh tap during the current pulse's sweep commits that pulse.
 * Ignored: taps while paused / counting down, during a cue, during a result beat, after the end.
 *
 * A tap more than 100 ms after the last presented frame means the main thread stalled. The glass is still
 * showing the last presented frame (the cursor drawn at that frame's time plus the presentation lead), so the
 * tap is scored THERE (`presentLeadMs` = the lead the renderer used; capped at the frame gap), not discarded and
 * not at the later real time the player never saw. The stalled time is then excluded from the active clock so
 * nothing downstream shifts. If the tap would not have been accepted at that position (cue, beat, past the
 * end) it is ignored and the recovery countdown starts, exactly as `frame` would.
 */
export function tap(sess: TimingSession, now: number, presentLeadMs = 0): TimingSession {
  if (sess.done) return sess;
  const out = copy(sess);
  if (out.pausedAt !== null || (out.holdUntil !== null && now < out.holdUntil)) { log(out, 'ignored', phaseTime(out, now), 'held'); return out; }
  if (needsRecovery(out, now)) {
    const last = runningSince(out);
    const shownAt = Math.min(now, last + Math.max(0, Math.min(presentLeadMs, FRAME_GAP_MS)));
    const trial = copy(out);
    if (acceptTap(trial, shownAt, ' stall')) {
      trial.pausedTotal += now - last; // the stall never happened as far as the clock is concerned
      trial.lastFrameAt = now;
      trial.holdUntil = null;
      trial.recovering = false;
      trial.recoveries++;
      return trial;
    }
    enterRecovery(out, now);
    return out;
  }
  if (out.holdUntil !== null) { out.holdUntil = null; out.recovering = false; }
  acceptTap(out, now);
  return out;
}

export function pause(sess: TimingSession, now: number): TimingSession {
  if (sess.pausedAt !== null) return sess;
  const out = copy(sess);
  // pausing during a countdown: give back the unused hold so the frozen position is unchanged
  if (out.holdUntil !== null && now < out.holdUntil) {
    out.pausedTotal -= out.holdUntil - now;
  } else if (!out.done && now - runningSince(out) > FRAME_GAP_MS) {
    // backgrounded without frames: freeze at the last presented position
    out.pausedTotal += now - runningSince(out);
  }
  out.pausedAt = now;
  out.holdUntil = null;
  out.recovering = false;
  log(out, 'pause', now - out.startedAt);
  return out;
}

/** Resume after a pause; the clock stays frozen for `countdownMs`, then continues from the frozen spot. */
export function resume(sess: TimingSession, now: number, countdownMs = 0): TimingSession {
  if (sess.pausedAt === null) return sess;
  const out = copy(sess);
  out.pausedTotal += now - sess.pausedAt + countdownMs;
  out.pausedAt = null;
  out.holdUntil = countdownMs > 0 ? now + countdownMs : null;
  out.lastFrameAt = now;
  log(out, 'resume', now - out.startedAt);
  return out;
}

// ---------------------------------------------------------------- view

export interface TimingView {
  /** what the prompt is doing on the active clock */
  stage: 'cue' | 'sweep' | 'result' | 'done';
  /** clock frozen: explicit pause, resume countdown, or frame-gap recovery */
  hold: null | 'paused' | 'countdown' | 'recovery';
  /** ms left in a countdown / recovery hold */
  holdLeft: number;
  /** 0..1 progress through the current cue */
  cue: number;
  /** 0..1 cursor position across the sweep (frozen at the accepted position during the result beat) */
  cursor: number;
  /** final intervals as fractions of the sweep: [start, end) */
  good: Interval;
  perfect: Interval;
  /** pulse index being shown, and total */
  pulse: number;
  pulses: number;
  grades: Array<TimingGrade | null>;
  /** result of the shown pulse (during 'result' / 'done') */
  grade: TimingGrade | null;
  hint: TimingHint;
  /** pass the cursor is on (0 = rightwards, 1 = back leftwards); the accepted pass during a result */
  leg: number;
}

/**
 * Everything the UI needs to draw for a given `now` (same clock and intervals as scoring).
 *
 * `leadMs` is the presentation lead: pixels computed in a frame callback reach the glass about one display
 * frame later, so the cursor is drawn where the sweep clock WILL be then. The glass therefore shows the
 * position of the real clock at every instant (to within the sub-frame quantisation of a 60 Hz display),
 * and a tap scored at its own event time is scored at the position the player was looking at. The lead is
 * applied to the clock that is already frozen by pauses and recoveries, so a frozen frame is the same
 * pixels as the last running frame (no jump). Once a tap lands the cursor is drawn at exactly the scored
 * position (`tapT`), with no lead. Pass 0 for the raw clock (tests, scoring previews).
 */
export function timingView(sess: TimingSession, now: number, leadMs = 0): TimingView {
  const A = phaseTime(sess, now);
  const s = sess;
  let i = s.cur;
  const p = s.pulses[i];
  let stage: TimingView['stage'];
  let cursorMs: number;
  let cue = 1;
  const start = p.start ?? 0;
  const total = s.sweepMs * s.legs;
  /** cursor on the shown clock (with presentation lead), never past the end of the last pass */
  const live = (pp: PulseState) => {
    const r = A + leadMs - sweepOrigin(s, pp);
    return r <= 0 ? 0 : foldSweep(Math.min(r, total), s.sweepMs, s.legs).pos;
  };
  if (p.resolvedAt !== null) {
    const beatEnd = p.resolvedAt + s.beatMs;
    stage = A >= beatEnd && i === s.pulses.length - 1 ? 'done' : 'result';
    if (A >= beatEnd && i < s.pulses.length - 1) {
      // next prompt has begun on the clock but the reducer has not advanced yet: show its cue
      i += 1;
      stage = 'cue';
      cue = Math.min(1, Math.max(0, (A - beatEnd) / s.cueMs));
      cursorMs = 0;
    } else {
      cursorMs = p.tapT ?? foldSweep(total, s.sweepMs, s.legs).pos;
    }
  } else {
    const raw = A - sweepOrigin(s, p);
    if (raw < 0) { stage = 'cue'; cue = Math.min(1, Math.max(0, (A - start) / s.cueMs)); }
    else if (raw < total) stage = 'sweep';
    else stage = 'result';
    cursorMs = live(p);
  }
  let hold: TimingView['hold'] = null;
  let holdLeft = 0;
  if (s.pausedAt !== null) hold = 'paused';
  else if (s.holdUntil !== null && now < s.holdUntil) { hold = s.recovering ? 'recovery' : 'countdown'; holdLeft = s.holdUntil - now; }
  const shown = s.pulses[i];
  const grade = i === s.cur && (stage === 'result' || stage === 'done') ? (shown.grade ?? 'miss') : null;
  return {
    stage,
    hold,
    holdLeft,
    cue,
    cursor: Math.min(1, Math.max(0, cursorMs / s.sweepMs)),
    good: [s.good[0] / s.sweepMs, s.good[1] / s.sweepMs],
    perfect: [s.perfect[0] / s.sweepMs, s.perfect[1] / s.sweepMs],
    pulse: i,
    pulses: s.pulses.length,
    grades: s.pulses.map((x) => x.grade),
    grade,
    hint: grade ? hintAt(shown.tapT, s, shown.tapLeg) : null,
    leg: stage === 'sweep' ? Math.max(0, Math.min(s.legs - 1, Math.floor((A + leadMs - sweepOrigin(s, p)) / s.sweepMs))) : (shown.tapT !== null ? shown.tapLeg : 0),
  };
}

/**
 * The scored position (ms along the track, and pass) for a tap at monotonic time `now`, or null when a tap
 * at that time would not be accepted (cue, held, resolved, past the end). Pure; `tap()` uses the same maths.
 */
export function positionAt(sess: TimingSession, now: number): { pos: number; leg: number; grade: TimingGrade } | null {
  if (sess.done || sess.pausedAt !== null || (sess.holdUntil !== null && now < sess.holdUntil)) return null;
  const p = sess.pulses[sess.cur];
  if (p.start === null || p.resolvedAt !== null) return null;
  const raw = phaseTime(sess, now) - sweepOrigin(sess, p);
  if (raw < 0 || raw >= sess.sweepMs * sess.legs) return null;
  const f = foldSweep(raw, sess.sweepMs, sess.legs);
  const pos = r3(f.pos);
  return { pos, leg: f.leg, grade: gradeAt(pos, sess) };
}

/**
 * Resume support: a prompt interrupted by a reload restarts with the grades it had already committed.
 * The leading resolved pulses keep their saved grade (they are never cued, swept or scored again);
 * the first unresolved pulse starts with a fresh cue. Returns the session unchanged when nothing was
 * saved. When every pulse was already resolved the session is marked done: callers should use the
 * saved grades directly instead of running it.
 */
export function restorePulseGrades(sess: TimingSession, saved: ReadonlyArray<TimingGrade | null>): TimingSession {
  let k = 0;
  while (k < sess.pulses.length && saved[k]) k++;
  if (k === 0) return sess;
  const out = copy(sess);
  for (let i = 0; i < out.pulses.length; i++) {
    out.pulses[i] = i < k ? { start: null, grade: saved[i] as TimingGrade, tapT: null, tapLeg: 0, resolvedAt: null } : { start: i === k ? 0 : null, grade: null, tapT: null, tapLeg: 0, resolvedAt: null };
  }
  if (k >= out.pulses.length) { out.cur = out.pulses.length - 1; out.done = true; return out; }
  out.cur = k;
  log(out, 'resume', 0, `restored ${k}`);
  return out;
}

/** Final grades (unresolved pulses count as 'miss'). */
export function sessionGrades(sess: TimingSession): TimingGrade[] {
  return sess.pulses.map((p) => p.grade ?? 'miss');
}

/** Active-clock contact moments (resolution time) of each resolved pulse. */
export function contactTimes(sess: TimingSession): number[] {
  return sess.pulses.filter((p) => p.resolvedAt !== null).map((p) => p.resolvedAt as number);
}

/** True once the final result beat has elapsed (the UI may continue). */
export function isFinished(sess: TimingSession, now: number): boolean {
  return sess.done && timingView(sess, now).stage === 'done';
}
