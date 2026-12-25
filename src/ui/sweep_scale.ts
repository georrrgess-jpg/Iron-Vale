import { h } from './dom';
import { ensureBoardArt } from './board_art';

/**
 * The sweep scale: a forged steel housing around a glass channel, two lit zones, a carriage with a blade of light and its
 * trail, and a result moment (a Perfect cracks the glass with light).
 * Shared by combat (Strike / Guard) and the calibration modal, so both look and behave the same.
 *
 * Frame cost is the whole point of this file: the per-frame path (`place`) writes two compositor transforms and
 * nothing else, only when the value changed, and never reads layout (the track is measured once and again by a
 * ResizeObserver). Everything else (stage, pass, result) is a class or text write on a state CHANGE, which happens a
 * handful of times per prompt. The scale is `contain: paint` with a fixed height, so its layers never touch the
 * rest of the page, and its only animations (cue breathing, result ping, band flash) are opacity / transform.
 */
export type SweepStage = 'cue' | 'sweep' | 'result' | 'done';
export type SweepGrade = 'perfect' | 'good' | 'miss';

const CHEV = '<svg viewBox="0 0 20 12" aria-hidden="true"><path d="M3 2l4 4-4 4M9 2l4 4-4 4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const CHEV_BACK = '<svg viewBox="0 0 20 12" aria-hidden="true"><path d="M17 2l-4 4 4 4M11 2L7 6l4 4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
/** Result marks: shape carries the grade as well as colour (a four-point star, a tick, a cross). */
const MARK: Record<SweepGrade, string> = {
  perfect: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 0.5l1.7 5.8L15.5 8l-5.8 1.7L8 15.5 6.3 9.7 0.5 8l5.8-1.7z" fill="currentColor"/></svg>',
  good: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 8.5l3.5 3.5 7.5-8" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  miss: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 3.5l9 9M12.5 3.5l-9 9" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>',
};
/** trail length in px; keep in step with `.ttrail i { width }` in sweep.css */
const TRAIL_PX = 84;
const GRADE_WORD: Record<SweepGrade, string> = { perfect: 'Perfect', good: 'Good', miss: 'Miss' };

export interface SweepScale {
  root: HTMLElement;
  track: HTMLElement;
  cursor: HTMLElement;
  hold: HTMLElement;
  wait: HTMLElement;
  result: HTMLElement;
  /** measured track geometry (content box, in the scale's coordinates) */
  readonly trackX: number;
  readonly trackW: number;
  measure(): void;
  /** the per-frame call: two transform writes, only when the position changed */
  place(frac: number): void;
  /** stage / pass classes: no-ops unless the value changed */
  setStage(stage: SweepStage): void;
  setPass(leg: number): void;
  /** back to the idle cue: clears the previous result */
  reset(): void;
  /** the result moment (same task as the tap) */
  showResult(grade: SweepGrade, hint: string): void;
  destroy(): void;
}

/** Sparkle fan for a Perfect: [dx, dy, delay ms] in px from the cursor's centre. Confined to the scale by its paint containment. */
const SPARKS: ReadonlyArray<readonly [number, number, number]> = [[-34, -16, 0], [30, -20, 20], [-20, 15, 40], [38, 10, 10], [-44, 2, 60], [14, -26, 30]];
const SHARDS: ReadonlyArray<readonly [number, number]> = [[-22, -14], [-9, 12], [6, -11], [19, 9], [30, -7]];

/** An element with CSS custom properties (the shared h() helper assigns style keys, which does not reach custom properties). */
/** The crack a Perfect leaves in the glass: jagged rays from the point of impact, drawn once and only faded / scaled. */
const CRACK = '<svg viewBox="-60 -24 120 48" aria-hidden="true"><g fill="none" stroke-linejoin="round" stroke-linecap="round">'
  + ['M0 0 9-7 14-19 25-24', 'M9-7 24-6 36-15 52-13', 'M0 0 12 5 19 16 33 24', 'M12 5 30 4 45 12 58 8', 'M0 0-10-6-15-17-28-24', 'M-10-6-26-4-37-12-54-9', 'M0 0-9 7-15 19-24 24', 'M-9 7-25 9-39 5-57 12']
    .map((d, i) => `<path d="${d}" stroke="var(--z-core, #ff7a34)" stroke-opacity=".55" stroke-width="${i % 2 ? 4 : 6.5}"/><path d="${d}" stroke="#fff" stroke-width="${i % 2 ? 1.3 : 2.3}"/>`).join('') + '</g></svg>';

const vi = (cls: string, vars: Record<string, string>): HTMLElement => { const e = h('i', { class: cls }); for (const k in vars) e.style.setProperty(k, vars[k]); return e; };

export function buildSweepScale(o: { good: readonly [number, number]; perfect: readonly [number, number]; label: string; ready?: boolean; coach?: boolean; cueMs?: number }): SweepScale {
  const pct = (x: number) => `${x * 100}%`;
  const band = (cls: string, iv: readonly [number, number]) => h('i', { class: `tband ${cls}`, style: { left: pct(iv[0]), width: pct(iv[1] - iv[0]) } });
  const perfectBand = band('perfect', o.perfect);
  // a Perfect shatters the band into bright slivers that fly apart (transform / opacity only, inside the rail's own clip)
  for (const [dx, rot] of SHARDS) perfectBand.append(vi('tshard', { '--dx': `${dx}px`, '--rot': `${rot}deg` }));
  const track = h('div', { class: 'ttrack', 'aria-hidden': 'true' }, band('good', o.good), perfectBand, h('i', { class: 'trule' }), h('i', { class: 'tveil' }), h('i', { class: 'tglass' }));
  // the housing frames the channel from outside: it never changes the track's own box, which is what the score is read from
  const house = h('i', { class: 'thouse', 'aria-hidden': 'true' });
  const crack = h('i', { class: 'tcrack', html: CRACK });
  track.append(crack);
  const trailTip = h('i');
  const trail = h('div', { class: 'ttrail', 'aria-hidden': 'true' }, trailTip);
  const gem = h('i', { class: 'tgem' });
  const cursor = h('div', { class: 'tcursor cue' }, trail, h('i', { class: 'tglow' }), h('i', { class: 'stem' }), gem, h('i', { class: 'tping' }),
    ...SPARKS.map(([dx, dy, d]) => vi('tspark', { '--dx': `${dx}px`, '--dy': `${dy}px`, '--d': `${d}ms` })));
  const passA = h('span', { class: 'tpass a', html: CHEV });
  const passB = h('span', { class: 'tpass b', html: CHEV_BACK });
  const result = h('div', { class: 'tresult', 'aria-live': 'assertive' });
  // 'Ready' with three tick dots that light in turn across the cue (pure CSS, restarts whenever the stage re-enters the cue)
  const ready = o.ready === false ? null : h('div', { class: 'tready', 'aria-hidden': 'true' }, h('span', null, 'Ready'), h('span', { class: 'tdots' }, h('i'), h('i'), h('i')));
  const coach = o.coach ? vi('tcoach', { '--f': String((o.perfect[0] + o.perfect[1]) / 2) }) : null;
  coach?.setAttribute('aria-hidden', 'true');
  const hold = h('div', { class: 'thold', role: 'status' });
  const wait = h('div', { class: 'twait', 'aria-hidden': 'true' }, 'Wait for the sweep');
  const root = h('div', { class: 'tscale sw', role: 'img', 'aria-label': o.label, 'data-stage': 'cue', 'data-leg': '0' }, track, house, coach, passA, passB, cursor, ready, result, hold, wait);
  if (o.cueMs) root.style.setProperty('--cue-ms', `${o.cueMs}ms`);

  void ensureBoardArt();
  let trackX = 0, trackW = 0, lastX = NaN, lastS = -1, stage: SweepStage | '' = 'cue', leg = 0, back = false, grade: SweepGrade | '' = '';
  const measure = () => {
    trackX = track.offsetLeft + track.clientLeft;
    trackW = track.clientWidth;
    lastX = NaN; lastS = -1; // re-write the transforms with the new geometry on the next place()
  };
  // a rotation, a text-size change or the screen settling re-measures once; the frame loop never reads layout
  let ro: ResizeObserver | null = null;
  if (typeof ResizeObserver !== 'undefined') { ro = new ResizeObserver(() => measure()); ro.observe(track); }

  const place = (frac: number) => {
    if (!trackW) measure();
    const x = trackX + frac * trackW;
    if (x === lastX) return;
    lastX = x;
    cursor.style.transform = `translate3d(${x}px,0,0)`;
    // the trail rides inside the cursor's own layer. It only shortens within TRAIL_PX of the end it is heading away from,
    // so it never leaves the groove, and the write happens on a change of that length only (a handful of frames per pass)
    const room = back ? 1 - frac : frac;
    const sc = Math.round(Math.min(1, Math.max(0, room * trackW / TRAIL_PX)) * 50) / 50;
    if (sc !== lastS) { lastS = sc; trailTip.style.transform = `scaleX(${sc})`; }
  };
  const setStage = (s: SweepStage) => {
    if (s === stage) return;
    stage = s;
    root.dataset.stage = s;
    cursor.classList.toggle('cue', s === 'cue');
    cursor.classList.toggle('frozen', s === 'result' || s === 'done');
  };
  const setPass = (l: number) => {
    const b = l >= 1;
    if (b === back) return;
    back = b;
    root.dataset.leg = String(+b);
    cursor.classList.toggle('back', b);
    lastS = -1;
  };
  const reset = () => {
    if (!grade) return;
    grade = '';
    result.replaceChildren();
    root.classList.remove('res-perfect', 'res-good', 'res-miss');
    cursor.classList.remove('m-perfect', 'm-good', 'm-miss');
  };
  const showResult = (g: SweepGrade, hint: string) => {
    grade = g;
    // no forced style flush here: reset() clears the previous pulse's classes at its cue frame, so the ping and flash restart on their own
    root.classList.remove('res-perfect', 'res-good', 'res-miss');
    cursor.classList.remove('m-perfect', 'm-good', 'm-miss');
    if (g === 'perfect' && Number.isFinite(lastX)) crack.style.left = `${lastX - trackX}px`;
    root.classList.add(`res-${g}`);
    cursor.classList.add(`m-${g}`);
    const chip = h('span', { class: `chip pop g-${g}` }, h('i', { class: 'tmark', html: MARK[g] }), h('b', null, GRADE_WORD[g]), hint ? h('small', null, hint) : null, g === 'perfect' ? h('i', { class: 'tsheen' }) : null);
    result.replaceChildren(chip);
  };
  return {
    root, track, cursor, hold, wait, result,
    get trackX() { return trackX; }, get trackW() { return trackW; },
    measure, place, setStage, setPass, reset, showResult,
    destroy: () => { ro?.disconnect(); ro = null; },
  };
}
