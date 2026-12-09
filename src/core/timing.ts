/**
 * IRONVALE — pure timing grading from monotonic timestamps (never from rendered frames).
 *
 * Strike: 350 ms cue, then a 900 ms sweep; target at the sweep centre (needle 0.5).
 * Good = 220 ms total window, Perfect = nested 90 ms; both widened multiplicatively by
 * Timing Assist (×1.3) and Kite's ability (×(1 + widen), i.e. ×1.4).
 * Latency calibration is subtracted from tap times. Only the first valid tap per pulse counts.
 *
 * TimingSession is a serialisable reducer: createStrikeSession / createDefenseSession,
 * then tap / tick / pause / resume with the caller's monotonic `now` (e.g. performance.now()).
 * Pausing freezes the phase clock; resuming continues from the frozen position (after an
 * optional countdown during which the clock stays frozen). Committed grades are never replayed.
 */
import type { TimingConfig, TimingGrade } from './types';

export const DEFAULT_TIMING: TimingConfig = { cueMs: 350, sweepMs: 900, goodMs: 220, perfectMs: 90 };
export const ASSIST_WIDEN = 1.3;
export const KITE_WIDEN = 0.4;
/** minimum spacing between defense pulse targets */
export const MIN_PULSE_GAP_MS = 650;

export const STRIKE_MULT: Readonly<Record<TimingGrade, number>> = { miss: 1.0, good: 1.1, perfect: 1.25 };
export const GUARD_REDUCTION: Readonly<Record<TimingGrade, number>> = { miss: 0, good: 0.25, perfect: 0.5 };

export interface WindowOpts {
  /** Timing Assist setting */
  assist?: boolean;
  /** Kite-style widening fraction this turn (TurnBank.timingWiden, e.g. 0.4) */
  widen?: number;
  config?: TimingConfig;
}

/** Effective half-widths (ms) of the Good and Perfect windows. */
export function windowHalfWidths(opts: WindowOpts = {}): { good: number; perfect: number; factor: number } {
  const cfg = opts.config ?? DEFAULT_TIMING;
  const factor = (opts.assist ? ASSIST_WIDEN : 1) * (1 + (opts.widen ?? 0));
  return { good: (cfg.goodMs / 2) * factor, perfect: (cfg.perfectMs / 2) * factor, factor };
}

/** Grade a signed offset (ms) from the target. Boundaries are inclusive. */
export function gradeOffset(offsetMs: number, half: { good: number; perfect: number }): TimingGrade {
  const d = Math.abs(offsetMs);
  const eps = 1e-9;
  if (d <= half.perfect + eps) return 'perfect';
  if (d <= half.good + eps) return 'good';
  return 'miss';
}

/**
 * Stateless strike grade: `sweepStart` and `tapAt` are monotonic ms.
 * Taps before the sweep or after it ends are 'miss' (callers normally ignore early taps).
 */
export function gradeStrikeTap(tapAt: number, sweepStart: number, opts: WindowOpts & { latencyMs?: number } = {}): TimingGrade {
  const cfg = opts.config ?? DEFAULT_TIMING;
  const t = tapAt - (opts.latencyMs ?? 0) - sweepStart;
  if (t < 0 || t > cfg.sweepMs) return 'miss';
  return gradeOffset(t - cfg.sweepMs / 2, windowHalfWidths(opts));
}

/** Needle position 0..1 for a given monotonic time (clamped). */
export function needlePosition(now: number, sweepStart: number, sweepMs: number): number {
  return Math.min(1, Math.max(0, (now - sweepStart) / sweepMs));
}

// ---------------------------------------------------------------- session reducer

export interface TimingSession {
  kind: 'strike' | 'defense';
  /** monotonic ms when the cue started */
  startedAt: number;
  cueMs: number;
  /** total sweep duration (ms) after the cue */
  sweepMs: number;
  /** target offsets (ms from sweep start), one per pulse */
  targets: number[];
  goodHalf: number;
  perfectHalf: number;
  latencyMs: number;
  /** monotonic ms when paused, or null */
  pausedAt: number | null;
  /** total ms the phase clock has been frozen (pauses + resume countdowns) */
  pausedTotal: number;
  /** after resume: clock stays frozen until this monotonic time */
  holdUntil: number | null;
  /** committed grade per pulse (null = not yet resolved) */
  grades: Array<TimingGrade | null>;
  /** signed offset from target for each committed tap (null = no tap) */
  offsets: Array<number | null>;
  done: boolean;
}

export interface SessionOpts extends WindowOpts {
  latencyMs?: number;
}

function baseSession(kind: TimingSession['kind'], now: number, sweepMs: number, targets: number[], opts: SessionOpts): TimingSession {
  const cfg = opts.config ?? DEFAULT_TIMING;
  const w = windowHalfWidths(opts);
  return {
    kind,
    startedAt: now,
    cueMs: cfg.cueMs,
    sweepMs,
    targets,
    goodHalf: w.good,
    perfectHalf: w.perfect,
    latencyMs: opts.latencyMs ?? 0,
    pausedAt: null,
    pausedTotal: 0,
    holdUntil: null,
    grades: targets.map(() => null),
    offsets: targets.map(() => null),
    done: false,
  };
}

/** Strike: cue, then a single sweep with the target at its centre. */
export function createStrikeSession(now: number, opts: SessionOpts = {}): TimingSession {
  const cfg = opts.config ?? DEFAULT_TIMING;
  return baseSession('strike', now, cfg.sweepMs, [cfg.sweepMs / 2], opts);
}

/**
 * Defense: one or two pulses. `tempo` scales the sweep duration (slow > 1, fast < 1);
 * the windows stay in ms. Two pulse targets are always >= 650 ms apart.
 */
export function createDefenseSession(now: number, hits: 1 | 2, opts: SessionOpts & { tempo?: number } = {}): TimingSession {
  const cfg = opts.config ?? DEFAULT_TIMING;
  const s = cfg.sweepMs * (opts.tempo ?? 1);
  const first = s / 2;
  const targets = hits === 2 ? [first, first + Math.max(MIN_PULSE_GAP_MS, s * 0.75)] : [first];
  const sweepMs = targets[targets.length - 1] + s / 2;
  return baseSession('defense', now, sweepMs, targets, opts);
}

/** Phase-clock time (ms since cue start, excluding frozen time). */
export function phaseTime(sess: TimingSession, now: number): number {
  let eff = now;
  if (sess.pausedAt !== null) eff = sess.pausedAt;
  else if (sess.holdUntil !== null && now < sess.holdUntil) eff = sess.holdUntil;
  return eff - sess.startedAt - sess.pausedTotal;
}

/** Index of the pulse whose acceptance region contains sweep-time t (regions split at midpoints). */
function pulseAt(sess: TimingSession, t: number): number {
  for (let i = 0; i < sess.targets.length - 1; i++) {
    if (t < (sess.targets[i] + sess.targets[i + 1]) / 2) return i;
  }
  return sess.targets.length - 1;
}

function regionEnd(sess: TimingSession, i: number): number {
  return i < sess.targets.length - 1 ? (sess.targets[i] + sess.targets[i + 1]) / 2 : Infinity;
}

function finalize(sess: TimingSession, sweepT: number): void {
  for (let i = 0; i < sess.targets.length; i++) {
    if (sess.grades[i] !== null) continue;
    const ended = i < sess.targets.length - 1 ? sweepT - sess.latencyMs >= regionEnd(sess, i) : sweepT > sess.sweepMs;
    if (ended) sess.grades[i] = 'miss';
  }
  sess.done = sess.grades.every((g) => g !== null);
}

function copy(sess: TimingSession): TimingSession {
  return { ...sess, targets: sess.targets.slice(), grades: sess.grades.slice(), offsets: sess.offsets.slice() };
}

export function isHeld(sess: TimingSession, now: number): boolean {
  return sess.pausedAt !== null || (sess.holdUntil !== null && now < sess.holdUntil);
}

/** Advance the clock: pulses whose region has passed without a tap commit as 'miss'. */
export function tick(sess: TimingSession, now: number): TimingSession {
  if (sess.done || isHeld(sess, now)) return sess;
  const out = copy(sess);
  finalize(out, phaseTime(out, now) - out.cueMs);
  return out;
}

/**
 * Register a tap. Ignored while paused/holding, during the cue, after the sweep, or if the
 * pulse it falls in is already committed. The first valid tap in a pulse's region commits it.
 */
export function tap(sess: TimingSession, now: number): TimingSession {
  if (sess.done || isHeld(sess, now)) return sess;
  const out = copy(sess);
  const sweepT = phaseTime(out, now) - out.cueMs;
  finalize(out, sweepT);
  if (out.done || sweepT < 0 || sweepT > out.sweepMs) return out;
  const t = sweepT - out.latencyMs;
  const i = pulseAt(out, t);
  if (out.grades[i] !== null) return out;
  const off = t - out.targets[i];
  out.grades[i] = gradeOffset(off, { good: out.goodHalf, perfect: out.perfectHalf });
  out.offsets[i] = off;
  out.done = out.grades.every((g) => g !== null);
  return out;
}

export function pause(sess: TimingSession, now: number): TimingSession {
  if (sess.done || sess.pausedAt !== null) return sess;
  const out = copy(sess);
  // pausing during a resume countdown: give back the unused hold so the frozen position is unchanged
  if (out.holdUntil !== null && now < out.holdUntil) out.pausedTotal -= out.holdUntil - now;
  out.pausedAt = now;
  out.holdUntil = null;
  return out;
}

/** Resume after a pause; the clock stays frozen for `countdownMs`, then continues from the frozen spot. */
export function resume(sess: TimingSession, now: number, countdownMs = 0): TimingSession {
  if (sess.pausedAt === null) return sess;
  const out = copy(sess);
  out.pausedTotal += now - sess.pausedAt + countdownMs;
  out.pausedAt = null;
  out.holdUntil = countdownMs > 0 ? now + countdownMs : null;
  return out;
}

export interface TimingView {
  stage: 'paused' | 'countdown' | 'cue' | 'sweep' | 'done';
  /** 0..1 progress through the cue */
  cue: number;
  /** 0..1 needle position across the sweep */
  needle: number;
  /** target positions 0..1 */
  targets: number[];
  goodHalf: number; // as a fraction of the sweep
  perfectHalf: number;
  /** pulse currently accepting input */
  activePulse: number;
  grades: Array<TimingGrade | null>;
}

/** Render helper: everything the UI needs to draw the bar for a given `now`. */
export function timingView(sess: TimingSession, now: number): TimingView {
  const pt = phaseTime(sess, now);
  const sweepT = pt - sess.cueMs;
  let stage: TimingView['stage'];
  if (sess.done) stage = 'done';
  else if (sess.pausedAt !== null) stage = 'paused';
  else if (sess.holdUntil !== null && now < sess.holdUntil) stage = 'countdown';
  else stage = sweepT < 0 ? 'cue' : 'sweep';
  const next = sess.grades.findIndex((g) => g === null);
  return {
    stage,
    cue: Math.min(1, Math.max(0, pt / sess.cueMs)),
    needle: Math.min(1, Math.max(0, sweepT / sess.sweepMs)),
    targets: sess.targets.map((t) => t / sess.sweepMs),
    goodHalf: sess.goodHalf / sess.sweepMs,
    perfectHalf: sess.perfectHalf / sess.sweepMs,
    activePulse: next < 0 ? sess.targets.length - 1 : Math.max(next, pulseAt(sess, Math.max(0, sweepT - sess.latencyMs))),
    grades: sess.grades.slice(),
  };
}

/** Final grades (missing pulses count as 'miss'). */
export function sessionGrades(sess: TimingSession): TimingGrade[] {
  return sess.grades.map((g) => g ?? 'miss');
}
