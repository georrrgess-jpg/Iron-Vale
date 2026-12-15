/**
 * Battle popup coordinator. Every transient popup in the combat screen (damage numbers, grade stamps, perk labels,
 * clear call-outs, K.O., turn banner, phase banner, notices) runs through ONE of these lanes, so at most one popup per
 * lane is visible at a time. A later popup waits in the lane's queue (highest priority first, then first come first
 * served) or, when its priority is higher than the one on show, replaces it. Nothing here blocks input and nothing
 * touches the combat state: it only decides WHEN a popup may start.
 *
 * Lanes: 'foe' (everything that rides the enemy, K.O. included), 'hero' (everything that rides the player), 'centre'
 * (arena-wide words: perk labels, tips, call-outs after the board is taken), 'board' (clear call-outs and the turn
 * banner over the board), 'banner' (the strip over the title row: phase banner, battle notices). 'foe' and 'hero' may
 * show together (opposite sides); 'centre' never shows together with either of them (see `waitFor`).
 */
export type LaneName = 'foe' | 'hero' | 'centre' | 'board' | 'banner';

export interface LaneJob {
  /** Higher wins: a higher job replaces the one on show, and queued jobs run highest first. */
  pri?: number;
  /** How long the popup keeps its lane, in ms (the lane frees early if the popup is replaced). */
  hold: number;
  /** A queued job older than this is dropped (default 1600 ms; Infinity keeps it). */
  maxWait?: number;
  /** A queued job with the same key is replaced by this one (latest wins). */
  key?: string;
  /** Lanes that must be idle before this popup may start (e.g. arena-wide words wait for the character lanes). */
  waitFor?: LaneName[];
  /** Show the popup now; return its element so a replacing popup can remove it. Returning null means 'nothing to show any more' (a stale notice): the lane frees at once. */
  run: () => HTMLElement | void | null;
  /** Popups that manage their own element (pooled damage numbers) fade it out themselves when the lane replaces them early. */
  retire?: (el: HTMLElement | void | null) => void;
}

interface Live { job: LaneJob; el: HTMLElement | void | null; timer: number }
interface Queued { job: LaneJob; at: number; seq: number; lane: LaneName }

export class FxLanes {
  private live = new Map<LaneName, Live | null>();
  private queue = new Map<LaneName, Queued[]>();
  private seq = 0;
  /** Called whenever a lane's busy state may have changed (the screen mirrors it as a class for CSS). */
  onChange?: (lane: LaneName, busy: boolean) => void;
  constructor(private reduced: () => boolean) {}

  busy(lane: LaneName): boolean { return !!this.live.get(lane); }

  push(lane: LaneName, job: LaneJob): void {
    const q = this.queue.get(lane) ?? [];
    this.queue.set(lane, q);
    const cur = this.live.get(lane);
    const clear = this.ready(job);
    if (!cur && clear) { this.start(lane, job); return; }
    if (cur && clear && (job.pri ?? 0) > (cur.job.pri ?? 0)) { this.stop(lane); this.start(lane, job); return; }
    if (job.key) { const i = q.findIndex((x) => x.job.key === job.key); if (i >= 0) q.splice(i, 1); }
    q.push({ job, at: performance.now(), seq: this.seq++, lane });
    // a short queue: when it overflows, the oldest lowest-priority droppable job goes
    while (q.length > 4) {
      let worst = -1;
      q.forEach((x, i) => { if ((x.job.maxWait ?? 1600) !== Infinity && (worst < 0 || (x.job.pri ?? 0) < (q[worst].job.pri ?? 0))) worst = i; });
      if (worst < 0) break;
      q.splice(worst, 1);
    }
  }

  /**
   * For flows that own a lane for a stretch (the phase banner): resolves when the lane is theirs; `release` hands it
   * back. A lower popup on show is replaced; the lane is released on its own after `maxHold` in case the flow dies.
   */
  acquire(lane: LaneName, pri: number, maxHold = 6000): Promise<void> {
    return new Promise((resolve) => this.push(lane, { pri, hold: maxHold, maxWait: Infinity, run: () => { resolve(); } }));
  }
  release(lane: LaneName): void {
    const cur = this.live.get(lane);
    if (cur) this.finish(lane, cur);
  }

  /** Drop everything (the screen is closing or a new fight begins). */
  clear(): void {
    for (const lane of [...this.live.keys()]) this.stop(lane);
    this.queue.clear();
  }

  private start(lane: LaneName, job: LaneJob): void {
    const live: Live = { job, el: undefined, timer: 0 };
    this.live.set(lane, live);
    this.onChange?.(lane, true);
    try { live.el = job.run(); } catch { /* a popup that fails to build must not hold its lane */ }
    if (live.el === null) { this.finish(lane, live); return; }
    const hold = this.reduced() ? Math.min(job.hold, 700) : job.hold;
    live.timer = window.setTimeout(() => this.finish(lane, live), hold);
  }
  private stop(lane: LaneName): void {
    const cur = this.live.get(lane);
    if (!cur) return;
    window.clearTimeout(cur.timer);
    if (cur.job.retire) { cur.job.retire(cur.el); this.live.set(lane, null); return; }
    // pooled effect sprites (class fxs) are hidden, not removed, so the pool can reuse them
    if (cur.el instanceof HTMLElement) { if (cur.el.classList.contains('fxs')) cur.el.style.display = 'none'; else cur.el.remove(); }
    this.live.set(lane, null);
  }
  private ready(job: LaneJob): boolean { return !(job.waitFor ?? []).some((l) => this.live.get(l)); }

  private finish(lane: LaneName, cur: Live): void {
    if (this.live.get(lane) !== cur) return;
    window.clearTimeout(cur.timer);
    this.live.set(lane, null);
    // this lane is free: start the best waiting job of every lane that can go now (a freed character lane may let 'centre' in)
    for (const l of [lane, ...(['foe', 'hero', 'centre', 'board', 'banner'] as LaneName[]).filter((x) => x !== lane)]) this.pump(l);
    this.onChange?.(lane, this.busy(lane));
  }

  private pump(lane: LaneName): void {
    if (this.live.get(lane)) return;
    const q = this.queue.get(lane) ?? [];
    const now = performance.now();
    for (let i = q.length - 1; i >= 0; i--) if (now - q[i].at > (q[i].job.maxWait ?? 1600)) q.splice(i, 1);
    // highest priority first, then oldest; jobs whose wait-for lanes are busy stay queued
    let best = -1;
    q.forEach((x, i) => {
      if (!this.ready(x.job)) return;
      if (best < 0 || (x.job.pri ?? 0) > (q[best].job.pri ?? 0) || ((x.job.pri ?? 0) === (q[best].job.pri ?? 0) && x.seq < q[best].seq)) best = i;
    });
    if (best < 0) return;
    const [next] = q.splice(best, 1);
    this.start(lane, next.job);
  }
}
