/**
 * Damage numbers: the premium popup system for the battle arena. Pure presentation: it never reads or writes combat
 * state. combat.ts decides WHAT happened (amount, grade, parts, blocked, killed) and runs `show()` inside an FxLanes
 * job, so a popup never overlaps another one in its lane; this file decides how it looks and moves.
 *
 * A popup is one pooled box (`.fnum.dfx`, at most POOL live) holding: a tag row (PERFECT! / GOOD / BLOCKED 6 /
 * ARMOR BROKEN), the number as one span per digit (staggered scale-in, then a squash settle), and up to 4 part chips
 * ('x1.25', 'Armor -20%', or the separate hits of a multi-hit attack) that pop out under the number, fly into it and
 * tick the total up from its base to its final value. The box arcs from the point of contact to a resting place chosen
 * by `placeCluster`, which keeps it out of the HUD and off the fighters' faces. Everything that moves is transform or
 * opacity; sparks and rings are pooled (<= 12 sparks, <= 3 while the adaptive budget is cut). Reduced motion: a plain
 * fade in and up at the resting place, no arcs, sparks, rotation or flights.
 */
import { h, svg } from './dom';
import { ICONS } from './icons';
import { sfx, buzz } from '../game/audio';
import { damageParts, type Breakdown, type DamagePart } from '../core/damage_explain';

export interface Rect { left: number; top: number; width: number; height: number }
export interface LaneRect { left: number; right: number; top: number; bottom: number }
export type DmgKind = 'strike' | 'hurt' | 'burn' | 'heal' | 'guard';
export type Grade = 'miss' | 'good' | 'perfect';
/** 0 small, 1 medium, 2 big, 3 huge, 4 overkill */
export type Tier = 0 | 1 | 2 | 3 | 4;
export type DmgPart = DamagePart;

export const POOL = 6;
export const MAX_SPARKS = 12;
export const MAX_SPARKS_LOW = 3;
const FS = [32, 40, 50, 60, 70];
export const TIER_NAMES = ['small', 'medium', 'big', 'huge', 'overkill'] as const;

// ---------------------------------------------------------------- pure helpers (unit tested)

/** Size class from the share of the target's max HP a hit takes; a Perfect is one step bigger; a heavy kill is overkill. */
export function tierFor(amount: number, max: number, grade: Grade = 'miss', killed = false, hpBefore = 0): Tier {
  const f = amount / Math.max(1, max);
  let t = f < 0.08 ? 0 : f < 0.16 ? 1 : f < 0.26 ? 2 : 3;
  if (grade === 'perfect') t = Math.min(3, t + 1);
  if (killed) {
    // a kill is at least a huge number; a blow that carries far past the foe's last HP is an overkill
    t = Math.max(t, 3);
    if ((hpBefore > 0 && amount >= hpBefore * 1.4) || f >= 0.5) t = 4;
  }
  return t as Tier;
}

/** Split a total into per-hit amounts that follow `weights` and always add up to the total exactly (cumulative rounding). */
export function splitHits(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + Math.max(0, b), 0);
  if (!weights.length) return [];
  if (sum <= 0) return weights.map((_, i) => (i === weights.length - 1 ? total : 0));
  let acc = 0, prev = 0;
  return weights.map((w, i) => {
    acc += Math.max(0, w);
    const cum = i === weights.length - 1 ? total : Math.round((total * acc) / sum);
    const v = cum - prev; prev = cum; return v;
  });
}

/** Chip text for a part: its own words when it has some ('Armor \u221220%'), else value + a short label ('+25% Perfect'). */
export function chipText(p: DmgPart): string {
  const label = p.label.replace(/\s*timing$/i, '').replace(/^Shielded turn$/i, 'Shielded');
  return /[a-z]/i.test(p.text) ? p.text : `${p.text} ${label}`;
}

/**
 * The tally behind a strike, from the core explanation (damage_explain.ts, same numbers the hit used): the base the
 * parts act on, the chips (at most 3; Mastery is dropped first) and the running total after each one.
 */
export function tallyFromBreakdown(b: Breakdown): { from: number; steps: number[]; parts: DmgPart[] } {
  const rows = b.rows.filter((r) => (r.key === 'mastery' && r.value !== 1) || (r.key === 'grade' && r.value !== 1) || (r.key === 'armor' && r.value !== 1) || (r.key === 'shield'));
  const parts = damageParts(b).parts.filter((p) => p.tone !== 'base');
  const atk = b.rows.find((r) => r.key === 'atk');
  const items = rows.map((r, i) => ({ part: parts[i], after: r.after }));
  let from = Math.round(atk?.after ?? b.total);
  while (items.length > 3) from = Math.round(items.shift()!.after);
  if (!items.length) return { from: b.total, steps: [], parts: [] };
  const steps = items.map((it, i) => (i === items.length - 1 ? b.total : Math.round(it.after)));
  return { from, steps, parts: items.map((it) => it.part).filter(Boolean) };
}

/** Values the number passes through while it ticks from `from` to `to` in `n` frames (ease-out, ends exactly on `to`). */
export function countSteps(from: number, to: number, n: number): number[] {
  const out: number[] = [];
  for (let i = 1; i <= n; i++) { const k = 1 - Math.pow(1 - i / n, 2); out.push(i === n ? to : Math.round(from + (to - from) * k)); }
  return out;
}

const inter = (a: { l: number; t: number; r: number; b: number }, b: { l: number; t: number; r: number; b: number }) =>
  Math.max(0, Math.min(a.r, b.r) - Math.max(a.l, b.l)) * Math.max(0, Math.min(a.b, b.b) - Math.max(a.t, b.t));
const box = (r: Rect) => ({ l: r.left, t: r.top, r: r.left + r.width, b: r.top + r.height });

export interface Geo {
  /** where the hit lands (local px) */
  impact: { x: number; y: number };
  /** rectangles the popup should stay off, heaviest first: faces count most */
  avoid: Array<{ rect: Rect; weight: number }>;
  lane: LaneRect;
}

/**
 * Resting centre for a popup of size w x h: inside the lane, as close to the point of contact as it can be while
 * keeping off the faces and bodies in `avoid`. A coarse grid search (a few hundred candidates, once per popup).
 */
/** Range a box of w x h2 may be centred in so it stays inside the lane (a little inside, so it never hugs the arena frame). */
export function centerRange(lane: LaneRect, w: number, h2: number): { x0: number; x1: number; y0: number; y1: number } {
  const ix = 6, iy = 2;
  const x0 = lane.left + ix + w / 2, y0 = lane.top + iy + h2 / 2;
  return { x0, x1: Math.max(x0, lane.right - ix - w / 2), y0, y1: Math.max(y0, lane.bottom - iy - h2 / 2) };
}

export function placeCluster(geo: Geo, w: number, h2: number): { x: number; y: number } {
  const { impact } = geo;
  const { x0, x1, y0, y1 } = centerRange(geo.lane, w, h2);
  let best = { x: Math.min(x1, Math.max(x0, impact.x)), y: Math.min(y1, Math.max(y0, impact.y)) }, bestCost = Infinity;
  const av = geo.avoid.map((a) => ({ b: box(a.rect), w: a.weight }));
  const sx = Math.max(6, (x1 - x0) / 40), sy = Math.max(6, (y1 - y0) / 24);
  for (let y = y0; y <= y1 + 0.5; y += sy) for (let x = x0; x <= x1 + 0.5; x += sx) {
    const bb = { l: x - w / 2, t: y - h2 / 2, r: x + w / 2, b: y + h2 / 2 };
    // a popup rests beside or above the contact point rather than below it (the arena floor is where the feet are)
    const d = Math.hypot(x - impact.x, (y - impact.y) * (y > impact.y ? 1.9 : 1.1));
    // it should read as coming from the hit: a steep price for resting far from the point of contact
    let cost = d * 20 + Math.max(0, d - 105) * 70;
    for (const a of av) cost += inter(bb, a.b) * a.w;
    if (cost < bestCost) { bestCost = cost; best = { x, y }; }
  }
  return best;
}

export interface DmgSpec {
  kind: DmgKind;
  amount: number;
  /** target's max HP (sizes the number) and HP before the hit (overkill) */
  max: number;
  hpBefore?: number;
  grade?: Grade;
  /** count-up start (the base the parts act on); with `steps` the total ticks through them as the chips merge */
  from?: number;
  steps?: number[];
  parts?: DmgPart[];
  /** multi-hit attack: per-hit amounts, in order (first is the number's start, the rest are chips that merge in) */
  hits?: number[];
  /** guard: amount stopped */
  blocked?: number;
  killed?: boolean;
  armorBroken?: boolean;
  armored?: boolean;
  interrupted?: boolean;
  /** small extra label (status name) */
  note?: string;
  /** 'shielded' / armor absorbed: steel number */
  steel?: boolean;
  /** shockwave ring and sparks at the contact point (default on; the strike flow has its own for graded hits) */
  ring?: boolean;
  sparks?: boolean;
}

/** Timeline of a tally in ms: chips pop out (staggered), wait, fly into the number one after another, and the total counts up. */
export function tallyTimes(n: number, k = 1): { popAt: (i: number) => number; goAt: (i: number) => number; fly: number; first: number; span: number; land: number } {
  const merge0 = (130 + n * 70 + 100) * k;
  const fly = 150 * k, first = merge0 + fly, span = (230 + 25 * n) * k;
  return { popAt: (i) => (110 + i * 70) * k, goAt: (i) => merge0 + i * 60 * k, fly, first, span, land: Math.round(first + span) };
}

export interface DmgPlan { tier: Tier; land: number; hold: number; chips: number; slow: number }

/** Timeline of a popup in ms: when its final value lands and how long it keeps its lane. Pure. */
export function planDamage(spec: DmgSpec, reduced = false): DmgPlan {
  const tier = spec.kind === 'heal' ? (Math.min(2, tierFor(spec.amount, spec.max, 'miss')) as Tier)
    : spec.kind === 'guard' ? (Math.min(2, tierFor(spec.amount, spec.max)) as Tier)
      : tierFor(spec.amount, spec.max, spec.grade, spec.killed, spec.hpBefore);
  const slow = spec.killed ? 1.12 : 1;
  const chips = spec.hits && spec.hits.length > 1 ? Math.min(4, spec.hits.length - 1) : Math.min(3, spec.parts?.length ?? 0);
  if (reduced) return { tier, land: 0, hold: 700, chips, slow };
  const land = chips > 0 ? tallyTimes(chips, slow).land : 90 * slow;
  const hold = Math.max(780, land + (spec.killed ? 560 : tier >= 2 ? 640 : 520)); // a killing number hands over to the K.O. stamp
  return { tier, land: Math.round(land), hold: Math.round(hold), chips, slow };
}

// ---------------------------------------------------------------- the DOM system

interface Cluster {
  el: HTMLElement; tags: HTMLElement; num: HTMLElement; flash: HTMLElement; sign: HTMLElement; digits: HTMLElement[]; chips: HTMLElement[];
  chipRow: HTMLElement; busy: boolean; anims: Animation[]; timers: number[]; raf: number; rest: Rect; born: number; endAt: number;
}

export interface DamageFxOpts {
  layer: HTMLElement;
  reduced: () => boolean;
  low: () => boolean;
  /** geometry of the popup's side at the moment it shows */
  geo: (side: 'foe' | 'hero') => Geo;
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const ease = (p: number) => 1 - Math.pow(1 - p, 3);

export class DamageFx {
  private pool: Cluster[] = [];
  private sparks: HTMLElement[] = [];
  private rings: HTMLElement[] = [];
  private liveSparks = 0;
  private seq = 0;
  /** test / diagnostics */
  stats = { shown: 0, maxLive: 0, maxSparks: 0 };
  constructor(private o: DamageFxOpts) {}

  get live(): number { return this.pool.filter((c) => c.busy).length; }
  /** Boxes currently on show (rests of the live ones, so a second popup keeps off the first). */
  private liveRects(): Array<{ rect: Rect; weight: number }> { return this.pool.filter((c) => c.busy && performance.now() < c.endAt).map((c) => ({ rect: c.rest, weight: 4 })); }

  private make(): Cluster {
    const sign = h('span', { class: 'dfx-sign' });
    const num = h('div', { class: 'dfx-num' }, sign);
    const flash = h('i', { class: 'dfx-flash', 'aria-hidden': 'true' });
    num.append(flash);
    const tags = h('div', { class: 'dfx-tags' });
    const chipRow = h('div', { class: 'dfx-chips' });
    const el = h('div', { class: 'fnum dfx', 'aria-hidden': 'true' }, tags, num, chipRow);
    el.style.display = 'none';
    this.o.layer.appendChild(el);
    const chips = Array.from({ length: 4 }, () => { const c = h('span', { class: 'dfx-chip' }); chipRow.appendChild(c); return c; });
    return { el, tags, num, flash, sign, digits: [], chips, chipRow, busy: false, anims: [], timers: [], raf: 0, rest: { left: 0, top: 0, width: 0, height: 0 }, born: 0, endAt: 0 };
  }

  private acquire(): Cluster {
    let c = this.pool.find((x) => !x.busy);
    if (!c && this.pool.length < POOL) { c = this.make(); this.pool.push(c); }
    if (!c) { c = this.pool.reduce((a, b) => (a.born <= b.born ? a : b)); this.release(c); }
    c.busy = true; c.born = performance.now(); c.endAt = c.born + 9e9;
    return c;
  }

  /** Stop a popup now (replaced by a higher one, or finished): cancel everything it owns and return the box to the pool. */
  release(c: Cluster): void {
    for (const a of c.anims) { try { a.cancel(); } catch { /* already gone */ } }
    c.anims.length = 0;
    for (const t of c.timers) window.clearTimeout(t);
    c.timers.length = 0;
    cancelAnimationFrame(c.raf);
    c.el.style.display = 'none';
    c.busy = false;
  }
  /** Quick fade for a popup a higher-priority one replaces (called by the lane). */
  retire(el: HTMLElement | void): void {
    const c = this.pool.find((x) => x.el === el);
    if (!c || !c.busy) return;
    c.endAt = 0;
    for (const a of c.anims) { try { a.cancel(); } catch { /* ignore */ } }
    c.anims.length = 0;
    cancelAnimationFrame(c.raf);
    const a = c.el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120, fill: 'forwards' });
    c.anims.push(a);
    c.timers.push(window.setTimeout(() => this.release(c), 130));
  }

  private setDigits(c: Cluster, value: number, count: number): void {
    const s = String(Math.max(0, Math.round(value))).padStart(count, ' ');
    for (let i = 0; i < count; i++) {
      let d = c.digits[i];
      if (!d) { d = h('span', { class: 'dfx-d' }, h('b')); c.digits[i] = d; c.num.insertBefore(d, c.flash); }
      // leading places the count-up has not reached yet keep their width but stay invisible
      const blank = s[i] === ' ', ch = blank ? '0' : s[i];
      if (d.dataset.d !== ch) { d.dataset.d = ch; (d.firstChild as HTMLElement).textContent = ch; }
      d.classList.toggle('blank', blank);
      d.style.display = '';
    }
    for (let i = count; i < c.digits.length; i++) c.digits[i].style.display = 'none';
  }

  /** Show a popup now (call from a lane job). Returns its element. */
  show(spec: DmgSpec, side: 'foe' | 'hero', plan = planDamage(spec, this.o.reduced())): HTMLElement {
    const red = this.o.reduced(), low = this.o.low();
    const geo = this.o.geo(side);
    const c = this.acquire();
    this.stats.shown++; this.stats.maxLive = Math.max(this.stats.maxLive, this.live);
    const { tier } = plan;
    const grade = spec.grade ?? 'miss';
    // colour: Perfect gold, Good teal, damage taken red, heal green, guard teal, armor-absorbed steel, otherwise white-hot
    const color = spec.kind === 'heal' ? 'green' : spec.kind === 'guard' ? 'teal' : spec.kind === 'hurt' ? 'red' : spec.kind === 'burn' ? 'ember'
      : grade === 'perfect' ? 'gold' : grade === 'good' ? 'teal' : spec.steel ? 'steel' : 'white';
    const laneW = geo.lane.right - geo.lane.left, laneH = geo.lane.bottom - geo.lane.top;
    // small arenas: type scales with the room so a big number still fits beside the fighters
    const sc = clamp(Math.min(laneW / 360, laneH / 190), 0.62, 1.12);
    const fs = Math.round(FS[tier] * sc * (spec.kind === 'burn' ? 0.8 : spec.kind === 'hurt' || spec.kind === 'guard' || spec.kind === 'heal' ? 1.12 : 1));
    c.el.dataset.seq = String(++this.seq);
    c.el.className = `fnum dfx dfx-${spec.kind} dfx-c-${color} dfx-t${tier}${low ? ' dfx-low' : ''}${red ? ' dfx-red' : ''}`;
    c.el.style.cssText = `--fs:${fs}px;--sc:${Math.max(0.8, Math.min(1.05, sc)).toFixed(2)};display:flex;left:0;top:0;opacity:0`;

    // ---- tags
    c.tags.replaceChildren();
    // one row of tags whenever the lane is wide enough (a shorter cluster rests lower, clear of the face); on a short arena they wrap into two rows instead
    c.tags.style.maxWidth = laneH >= 150 ? `${Math.max(150, Math.round(laneW - 16))}px` : '';
    const tag = (cls: string, text: string, icon?: string) => { const t = h('span', { class: `dfx-tag ${cls}` }, icon ? svg(icon, 'dfx-ico') : null, text); c.tags.appendChild(t); return t; };
    if (spec.kind === 'strike') {
      if (spec.note) tag('perfect', spec.note, ICONS.star); // an ultimate or a thrown-back attack names itself, not a grade
      else if (grade === 'perfect') tag('perfect', 'PERFECT!', ICONS.star);
      else if (grade === 'good') tag('good', 'GOOD');
      if (spec.armorBroken) tag('steel', 'ARMOR BROKEN', ICONS.shield);
      if (spec.interrupted) tag('ember', 'INTERRUPTED');
    } else if (spec.kind === 'guard') tag('good', 'BLOCKED', ICONS.shield);
    else if (spec.kind === 'hurt' && spec.blocked && spec.blocked > 0) tag('good', `BLOCKED ${spec.blocked}`, ICONS.shield);
    else if (spec.note) tag('ember', spec.note);
    // a very short arena has room for one tag; a broken armor and a lost move are also written on the foe's own plates
    if (laneH < 110) while (c.tags.childElementCount > 1) c.tags.lastElementChild!.remove();
    c.tags.style.display = c.tags.childElementCount ? '' : 'none';

    // ---- chips: the parts of a strike, or the later hits of a multi-hit attack
    const hits = spec.hits && spec.hits.length > 1 ? spec.hits : null;
    const chipTexts: string[] = hits
      ? hits.slice(1, 5).map((v) => `−${v}`)
      : (spec.parts ?? []).filter((p) => p.tone !== 'base').slice(0, 3).map(chipText);
    const chipTones = hits ? hits.slice(1, 5).map(() => 'hit') : (spec.parts ?? []).filter((p) => p.tone !== 'base').slice(0, 3).map((p) => p.tone);
    const nChips = Math.min(plan.chips, chipTexts.length);
    c.chips.forEach((ch, i) => {
      ch.style.display = i < nChips ? '' : 'none';
      if (i < nChips) { ch.textContent = chipTexts[i]; ch.className = `dfx-chip dfx-p-${chipTones[i]}`; }
    });
    c.chipRow.style.display = nChips ? '' : 'none';

    // ---- number: digits count fixed to the final value
    const start = hits ? hits[0] : nChips && spec.from != null ? spec.from : spec.amount;
    // places for the biggest value the count passes through (a shorter value leaves the leading places invisible)
    const finalDigits = String(Math.round(Math.max(spec.amount, start, ...(spec.steps ?? [])))).length;
    if (spec.kind === 'guard') c.sign.replaceChildren(svg(ICONS.shield, 'ico'));
    else c.sign.textContent = spec.kind === 'heal' ? '+' : spec.kind === 'hurt' || spec.kind === 'burn' ? '\u2212' : '';
    c.sign.style.display = c.sign.firstChild ? '' : 'none';
    this.setDigits(c, red ? spec.amount : start, finalDigits);

    // ---- measure once, then place
    let w = c.el.offsetWidth, hh = c.el.offsetHeight;
    // the chips hang under the box for a moment: reserve their row so it stays inside the lane too
    const reserve = nChips ? 22 : 0;
    // a very short arena (small phones): shrink the type until the whole cluster fits, rather than spilling over the arena's edge
    // ... and, where the arena allows, small enough to rest entirely below the fighters' faces
    const faceBottom = Math.max(-1e9, ...geo.avoid.filter((a) => a.weight >= 20).map((a) => a.rect.top + a.rect.height));
    const cap = Math.min(laneH - 8, Math.max(geo.lane.bottom - 2 - faceBottom, laneH * 0.5));
    const fit = cap / (hh + reserve);
    if (fit < 1) {
      const f = Math.max(laneH < 110 ? 0.52 : 0.62, fit);
      c.el.style.setProperty('--fs', `${Math.round(fs * f)}px`);
      c.el.style.setProperty('--sc', String(Math.max(0.66, Math.min(1.05, sc) * f).toFixed(2)));
      w = c.el.offsetWidth; hh = c.el.offsetHeight;
    }
    const spot = placeCluster({ ...geo, avoid: [...geo.avoid, ...this.liveRects().filter((r) => r.rect !== c.rest)] }, w, hh + reserve);
    const rest = { x: spot.x, y: spot.y - reserve / 2 };
    c.rest = { left: rest.x - w / 2, top: rest.y - hh / 2, width: w, height: hh };
    c.el.style.left = `${c.rest.left}px`; c.el.style.top = `${c.rest.top}px`;
    const numC = { x: c.num.offsetLeft + c.num.offsetWidth / 2, y: c.num.offsetTop + c.num.offsetHeight / 2 };

    this.feel(spec, plan, color);
    const D = plan.hold + 40;
    c.endAt = c.born + plan.hold - 240; // once it is fading out, a newcomer may take its place

    if (red) {
      // reduced motion: fade in at the resting place, hold, drift up and out; chips are shown statically
      const fade = c.el.animate([{ opacity: 0, translate: '0 6px' }, { opacity: 1, translate: '0 0', offset: 0.14 }, { opacity: 1, translate: '0 0', offset: 0.72 }, { opacity: 0, translate: '0 -10px' }], { duration: D, easing: 'ease-out', fill: 'forwards' });
      c.anims.push(fade);
      c.timers.push(window.setTimeout(() => this.release(c), D + 20));
      return c.el;
    }

    // ---- arc: contact point -> resting place (physical: fast sideways ease-out, gravity-shaped lift), hold, fade up
    // the whole flight stays inside the lane: the contact point is clamped to where the box may be centred, and the arc's lift to the room above
    const rg = centerRange(geo.lane, w, hh + reserve);
    const sx = clamp(geo.impact.x, rg.x0, rg.x1), sy = clamp(geo.impact.y, rg.y0 - reserve / 2, rg.y1 - reserve / 2);
    const dx0 = sx - rest.x, dy0 = sy - rest.y;
    const fk = Math.min(plan.slow, 1.1); // a kill lingers longer, but the number still clears the face quickly
    const t0 = 70 * fk, arcMs = (tier >= 3 ? 280 : 250) * fk;
    const roomUp = Math.max(0, Math.min(rest.y, sy) - (rg.y0 - reserve / 2));
    const apexLift = clamp(14 + tier * 6, 0, roomUp / 0.95);
    const fadeLift = Math.min(12, roomUp);
    const kf: Keyframe[] = [];
    const at = (t: number) => clamp(t / D, 0, 1);
    kf.push({ translate: `${dx0}px ${dy0}px`, offset: 0 });
    kf.push({ translate: `${dx0}px ${dy0 - 4}px`, offset: at(t0) });
    const N = 9;
    for (let i = 1; i <= N; i++) {
      const p = i / N;
      const x = dx0 * (1 - ease(p));
      const y = dy0 * (1 - p) - apexLift * 4 * p * (1 - p) * (1 - 0.35 * p);
      kf.push({ translate: `${x.toFixed(1)}px ${y.toFixed(1)}px`, offset: at(t0 + arcMs * p) });
    }
    const floatEnd = Math.max(t0 + arcMs + 60, plan.hold - 300);
    kf.push({ translate: `0px ${(-fadeLift * 0.35).toFixed(1)}px`, offset: at(floatEnd) });
    kf.push({ translate: `0px ${(-fadeLift).toFixed(1)}px`, offset: at(plan.hold) });
    kf.push({ translate: `0px ${(-fadeLift).toFixed(1)}px`, offset: 1 });
    const flyA = c.el.animate(kf, { duration: D, easing: 'linear', fill: 'both' });
    const fadeA = c.el.animate([{ opacity: 0, offset: 0 }, { opacity: 1, offset: at(40) }, { opacity: 1, offset: at(plan.hold - 280) }, { opacity: 0, offset: at(plan.hold) }, { opacity: 0, offset: 1 }], { duration: D, easing: 'linear', fill: 'both' });
    const tiltA = c.el.animate([{ rotate: `${(spec.kind === 'hurt' ? 1 : -1) * (4 + tier)}deg` }, { rotate: '0deg', offset: at(t0 + arcMs) }, { rotate: '0deg' }], { duration: D, easing: 'ease-out', fill: 'both' });
    c.anims.push(flyA, fadeA, tiltA);

    // ---- anticipation pop (.3 -> 1.35 -> 1 with a squash) and the hit flash
    const pk = 1.3 + tier * 0.03;
    c.anims.push(c.num.animate([
      { transform: 'scale(.3) rotate(-8deg)', opacity: 0 },
      { transform: `scale(${pk}) rotate(2deg)`, opacity: 1, offset: 0.4 },
      { transform: 'scale(.94, 1.06) rotate(0deg)', offset: 0.7 },
      { transform: 'scale(1.05, .95)', offset: 0.88 },
      { transform: 'scale(1)', opacity: 1 }], { duration: 260 * plan.slow, easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards' }));
    c.anims.push(c.flash.animate([{ opacity: 0.95, transform: 'scale(.4)' }, { opacity: 0, transform: `scale(${1.5 + tier * 0.15})` }], { duration: 200 + tier * 20, easing: 'ease-out', fill: 'both' }));
    // digits: scale in from 1.6 with a little rotation, in sequence, then settle
    c.digits.slice(0, finalDigits).forEach((d, i) => {
      const j = ((i * 37 + spec.amount) % 7) - 3;
      c.anims.push(d.animate([
        { transform: `scale(1.6) rotate(${j * 2}deg)`, opacity: 0 },
        { transform: `scale(.92, 1.1) rotate(${-j}deg)`, opacity: 1, offset: 0.5 },
        { transform: 'scale(1.06, .94) rotate(0deg)', offset: 0.78 },
        { transform: 'scale(1)', opacity: 1 }], { duration: 300, delay: i * 45, easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards' }));
    });
    // tags stamp in just after the number
    c.tags.querySelectorAll<HTMLElement>('.dfx-tag').forEach((t, i) => {
      c.anims.push(t.animate([{ transform: 'scale(1.9) rotate(-7deg)', opacity: 0 }, { transform: 'scale(.95) rotate(-2deg)', opacity: 1, offset: 0.55 }, { transform: 'scale(1) rotate(-2deg)', opacity: 1 }], { duration: 240, delay: 100 + i * 90, easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards' }));
      const ico = t.querySelector<HTMLElement>('.dfx-ico');
      if (ico && t.classList.contains('perfect')) c.anims.push(ico.animate([{ transform: 'rotate(-120deg) scale(.4)' }, { transform: 'rotate(0deg) scale(1.25)', offset: 0.6 }, { transform: 'rotate(0deg) scale(1)' }], { duration: 520, delay: 110, easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards' }));
    });

    // ---- tally: chips pop out under the number, then fly into it while the total ticks up
    if (nChips > 0) this.tally(c, spec, nChips, numC, finalDigits, start, plan, hits);
    else if (plan.land > 0 && spec.amount !== start) this.setDigits(c, spec.amount, finalDigits);

    // ---- extras by tier
    if (!low || tier >= 3) {
      const heavy = tier >= 2 && spec.kind !== 'heal';
      if (heavy && !low && spec.ring !== false) this.ring(geo.impact, tier, color);
      if (spec.sparks !== false) this.burst(geo.impact, spec.kind === 'heal' ? 3 : tier >= 4 ? 8 : tier >= 3 ? 6 : tier >= 2 ? 4 : 0, color);
    }
    if (nChips > 0 && !low) c.timers.push(window.setTimeout(() => { if (c.busy) this.burst({ x: rest.x, y: rest.y }, grade === 'perfect' ? 5 : 3, color, 0.6); }, plan.land));
    // the final value lands with a bump
    if (plan.land > 120) c.timers.push(window.setTimeout(() => { if (c.busy) c.anims.push(c.num.animate([{ transform: 'scale(1)' }, { transform: `scale(${1.1 + tier * 0.03})`, offset: 0.35 }, { transform: 'scale(1)' }], { duration: 220, easing: 'ease-out' })); }, plan.land));
    c.timers.push(window.setTimeout(() => this.release(c), D + 20));
    return c.el;
  }

  /** Sound, haptic and hit weight for the popup's tier. */
  private feel(spec: DmgSpec, plan: DmgPlan, color: string): void {
    const t = plan.tier;
    if (spec.kind === 'heal') { sfx('dmgHeal'); buzz(10); return; }
    if (spec.kind === 'guard') return;
    if (spec.kind === 'hurt' || spec.kind === 'burn') return; // enemy contact sounds are owned by the defense flow
    if (t >= 4) sfx('dmgBoom'); else if (t >= 2) sfx('dmgThump'); else if (t === 1) sfx('dmgThwack'); else sfx('dmgTick');
    if (spec.grade === 'perfect') window.setTimeout(() => sfx('dmgBell'), 60);
    void color;
  }

  private tally(c: Cluster, spec: DmgSpec, n: number, numC: { x: number; y: number }, digits: number, start: number, plan: DmgPlan, hits: number[] | null): void {
    const k = plan.slow;
    const tt = tallyTimes(n, k);
    const chipDur = tt.goAt(n - 1) + tt.fly + 160;
    const chipsEls = c.chips.slice(0, n);
    // chips sit in a row under the number: pop in (staggered), wait, then each flies up into the number
    chipsEls.forEach((ch, i) => {
      const cx = c.chipRow.offsetLeft - c.chipRow.offsetWidth / 2 + ch.offsetLeft + ch.offsetWidth / 2, cy = c.chipRow.offsetTop + ch.offsetTop + ch.offsetHeight / 2;
      const fx = numC.x - cx, fy = numC.y - cy;
      const pop = tt.popAt(i), go = tt.goAt(i);
      const o = (t: number) => clamp(t / chipDur, 0, 1);
      c.anims.push(ch.animate([
        { transform: 'translate(0, 8px) scale(.3)', opacity: 0, offset: 0 },
        { transform: 'translate(0, 8px) scale(.3)', opacity: 0, offset: o(pop) },
        { transform: 'translate(0, -2px) scale(1.18)', opacity: 1, offset: o(pop + 90) },
        { transform: 'translate(0, 0) scale(1)', opacity: 1, offset: o(pop + 150) },
        { transform: 'translate(0, 0) scale(1)', opacity: 1, offset: o(go) },
        { transform: `translate(${fx}px, ${fy}px) scale(.45)`, opacity: 0.9, offset: o(go + tt.fly) },
        { transform: `translate(${fx}px, ${fy}px) scale(.2)`, opacity: 0, offset: 1 }], { duration: chipDur, easing: 'ease-in-out', fill: 'both' }));
      // each arrival nudges the number
      c.timers.push(window.setTimeout(() => {
        if (c.busy) c.anims.push(c.num.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.12)', offset: 0.4 }, { transform: 'scale(1)' }], { duration: 140, easing: 'ease-out' }));
      }, go + tt.fly));
    });
    // total: ticks through the values each chip leads to (strike parts) or adds a hit (multi-hit), over ~250 ms from the first arrival
    const first = tt.first;
    const total = spec.amount;
    const targets: number[] = hits
      ? hits.slice(1, 1 + n).map((_, i) => hits.slice(0, i + 2).reduce((a, b) => a + b, 0))
      : (spec.steps && spec.steps.length ? spec.steps.slice(-n) : Array.from({ length: n }, () => total));
    if (targets.length) targets[targets.length - 1] = total;
    c.timers.push(window.setTimeout(() => {
      if (!c.busy) return;
      sfx('dmgTally', { n });
      const t0 = performance.now(), span = tt.span;
      let from = start;
      const segs = targets.map((v, i) => { const s = { a: from, b: v, i }; from = v; return s; });
      const loop = () => {
        if (!c.busy) return;
        const p = clamp((performance.now() - t0) / span, 0, 1);
        const idx = Math.min(segs.length - 1, Math.floor(p * segs.length));
        const seg = segs[idx], q = clamp(p * segs.length - idx, 0, 1);
        this.setDigits(c, p >= 1 ? total : Math.round(seg.a + (seg.b - seg.a) * ease(q)), digits);
        if (p < 1) c.raf = requestAnimationFrame(loop);
      };
      c.raf = requestAnimationFrame(loop);
    }, first));
  }

  private ring(at: { x: number; y: number }, tier: Tier, color: string): void {
    let r = this.rings.find((x) => !x.dataset.live);
    if (!r) { if (this.rings.length >= 2) return; r = h('i', { class: 'dfx-ring', 'aria-hidden': 'true' }); this.o.layer.appendChild(r); this.rings.push(r); }
    const size = 46 + tier * 22;
    r.dataset.live = '1';
    r.className = `dfx-ring dfx-c-${color}`;
    Object.assign(r.style, { display: 'block', width: `${size}px`, height: `${size}px`, left: `${at.x - size / 2}px`, top: `${at.y - size / 2}px` });
    const a = r.animate([{ transform: 'scale(.25)', opacity: 0.95 }, { transform: 'scale(1)', opacity: 0.8, offset: 0.4 }, { transform: 'scale(1.7)', opacity: 0 }], { duration: 380, easing: 'cubic-bezier(.1,.7,.3,1)' });
    void a.finished.catch(() => undefined).then(() => { r!.style.display = 'none'; delete r!.dataset.live; });
  }

  /** A few sparks that fly out of the contact point (pooled; fewer while the frame budget is cut). */
  private burst(at: { x: number; y: number }, n: number, color: string, reach = 1): void {
    if (n <= 0) return;
    const cap = this.o.low() ? MAX_SPARKS_LOW : MAX_SPARKS;
    for (let i = 0; i < n && this.liveSparks < cap; i++) {
      let s = this.sparks.find((x) => !x.dataset.live);
      if (!s) { if (this.sparks.length >= MAX_SPARKS) break; s = h('i', { class: 'dfx-spark', 'aria-hidden': 'true' }); this.o.layer.appendChild(s); this.sparks.push(s); }
      this.liveSparks++; this.stats.maxSparks = Math.max(this.stats.maxSparks, this.liveSparks);
      s.dataset.live = '1';
      s.className = `dfx-spark dfx-c-${color}`;
      const ang = (-170 + (i * 160) / Math.max(1, n - 1) + ((i * 53) % 17) - 8) * (Math.PI / 180);
      const d = (34 + (i % 3) * 14) * reach;
      const sz = 5 + (i % 3) * 2;
      Object.assign(s.style, { display: 'block', width: `${sz}px`, height: `${sz}px`, left: `${at.x - sz / 2}px`, top: `${at.y - sz / 2}px` });
      const dx = Math.cos(ang) * d, dy = Math.sin(ang) * d;
      const a = s.animate([
        { transform: 'translate(0,0) scale(1.1)', opacity: 1 },
        { transform: `translate(${dx}px, ${dy}px) scale(.9)`, opacity: 1, offset: 0.5 },
        { transform: `translate(${dx * 1.15}px, ${dy + 22}px) scale(.2)`, opacity: 0 }], { duration: 420 + (i % 4) * 40, easing: 'cubic-bezier(.15,.7,.3,1)' });
      const sp = s;
      void a.finished.catch(() => undefined).then(() => { sp.style.display = 'none'; delete sp.dataset.live; this.liveSparks--; });
    }
  }

  /** Drop everything (screen closing, new fight). */
  clear(): void { for (const c of this.pool) if (c.busy) this.release(c); }
}
