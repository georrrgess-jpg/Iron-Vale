/**
 * The XP tally: the "experience" card of the Victory summary (and its compact Defeat twin). Itemised rows slide in one by one,
 * each with a rising-pitch tick, a count-up amount and a running total, while the player-level bar fills row by row with a bright
 * leading edge and a spark trail. The level badge pops on a level-up, the bar wraps for multi-level jumps, and a level gained opens
 * the full celebration (ui/levelup.ts). It ends on the carrot: "N XP to Level X" with a rough missions estimate and a preview of the
 * next reward.
 *
 * Timing: about 3 s for a normal win (row step 200-340 ms by row count). Tap anywhere on the card (or call `skip()`) to jump to the
 * final state; nothing here ever blocks a button or delays navigation (the card only plays, it never gates). `destroy()` cancels
 * everything when the screen goes away (an unseen level-up stays flagged for Home, see levelup.markPending).
 * Rules: transform/opacity only, pooled spark trail (createEmitter), reduced motion = final state with fades only.
 */
import { h, svg } from './dom';
import { store } from '../app/store';
import { sfx, buzz } from '../game/audio';
import { ICONS } from './icons';
import { countUp, createEmitter, watchFrameBudget } from './juice';
import { celebrateLevelUp, celebrateRank, levelBadge, rollBadge, markPending, rewardIcon, bandName, bandVars as bandVarsOf, isSmallLevelUp, settleSmallLevels, type LevelUpCtl } from './levelup';
import { gainTokens } from './juice';
import { levelCost, levelForXp, levelXpFloor, levelStatus, estimateMissionsToLevel, rewardForLevel, perkDef, type XpSummary, type XpRow, type LevelReward, type LevelStatus } from '../core/level';
import { LEVEL_MAX } from '../core/balance';

const ROW_ICON: Record<string, keyof typeof ICONS> = {
  clear: 'swords', first: 'star', boss: 'skull', stars: 'star', strikes: 'swords', guards: 'shield', lines: 'bolt', flawless: 'heart', daily_first: 'hourglass', defeat: 'heart',
  login: 'check', streak: 'bolt', contract: 'check', trial: 'bolt', challenge: 'skull', challenge_mastery: 'star', mastery_rank: 'star', hero_rank: 'heroes', chest: 'chest', record: 'star',
};

/** Short reward label for a chip ("Epic+ Chest", "20 tokens", "Hourglass"). */
export function shortReward(r: LevelReward): string {
  if (r.kind === 'perk') return perkDef(r.id ?? '')?.name ?? 'Perk';
  if (r.kind === 'frame') return r.label.replace(/ frame$/, '') + ' frame';
  if (r.kind === 'title') return r.label.replace(/ title$/, '');
  if (r.kind === 'skin') return r.label.replace(/ armor$/, '');
  return r.label;
}

const progressOf = (xp: number): number => {
  const l = levelForXp(xp);
  if (l >= LEVEL_MAX) return 1;
  return Math.max(0, Math.min(1, (xp - levelXpFloor(l)) / Math.max(1, levelCost(l))));
};

export interface XpTallyOpts {
  /** 'win' (itemised card) or 'defeat' (one compact consolation row) */
  kind?: 'win' | 'defeat';
  /** called when the card has been fully played or skipped */
  onDone?: () => void;
  /** dev harness: do not persist pending flags, offer unclaimed rewards in the celebration */
  preview?: boolean;
}
export interface XpTally {
  el: HTMLElement;
  /** start the sequence (safe to call once; later calls are ignored) */
  play: () => Promise<void>;
  /** jump to the final state (rows shown, bar at its end, carrot up); a gained level still opens its celebration */
  skip: () => void;
  destroy: () => void;
  /** resolves when the card (and the level-up celebration, when there is one) is finished */
  finished: Promise<void>;
  isDone: () => boolean;
}

export function createXpTally(xp: XpSummary, o: XpTallyOpts = {}): XpTally {
  const defeat = o.kind === 'defeat';
  const rows: XpRow[] = xp.rows.filter((r) => r.amount > 0);
  const before = xp.before, after = xp.after;
  const gained = xp.levelsGained;

  // ---- markup ------------------------------------------------------------------------------------------------------------
  const badge = levelBadge(before.level, { size: defeat ? 44 : 52, cls: 'xt-lb' });
  const totalEl = h('b', { class: 'xt-total num' }, '+0 XP');
  const meta = h('span', { class: 'xt-lv' }, `Level ${before.level} · ${before.title}`);
  const numEl = h('span', { class: 'xt-n num' }, before.maxed ? 'Max' : `${before.xp - before.floor} / ${(before.next ?? before.floor) - before.floor}`);
  const fill = h('i', { class: 'xt-fill' });
  const edge = h('i', { class: 'xt-edge', 'aria-hidden': 'true' });
  const parts = h('div', { class: 'xt-parts', 'aria-hidden': 'true' });
  const bar = h('div', { class: 'xt-bar', role: 'progressbar', 'aria-label': 'Level progress', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round(before.progress * 100)) }, fill, edge);
  const ringEl = h('i', { class: 'lvu-ring xt-ring', 'aria-hidden': 'true' });
  const glow = h('i', { class: 'xt-glow', 'aria-hidden': 'true' });
  const head = h('div', { class: 'xt-head' }, badge, h('div', { class: 'xt-mid' },
    h('div', { class: 'xt-top' }, h('small', null, defeat ? 'Consolation XP' : 'Experience'), totalEl),
    bar,
    h('div', { class: 'xt-meta' }, meta, numEl)), ringEl, parts);
  const rowEls = rows.map((r, i) => h('li', { class: 'xt-row pre', 'data-i': String(i) },
    svg(ICONS[ROW_ICON[r.key] ?? 'bolt'], 'ico xt-ic'), h('span', { class: 'xt-lab' }, r.label), h('b', { class: 'num xt-amt' }, `+${r.amount}`)));
  const list = h('ul', { class: 'xt-rows', 'aria-label': 'XP earned' }, ...rowEls);
  const carrot = h('div', { class: 'xt-carrot pre', 'aria-live': 'polite' });
  const root = h('section', { class: `vs-sec vs-xp${defeat ? ' xt-defeat' : ''}`, role: 'group', 'aria-label': defeat ? 'Consolation XP' : 'XP earned', style: '' }, glow, head, ...(defeat ? [] : [list]), carrot);
  const setBarVars = (l: number) => { for (const [k, v] of Object.entries(bandVarsOf(l))) root.style.setProperty(k, v); };
  setBarVars(before.level);

  // the frame watcher only runs while the card plays
  let budget: ReturnType<typeof watchFrameBudget> | null = null;
  const em = createEmitter(parts, { max: 14, low: () => budget?.low() ?? false });

  // ---- playback state -------------------------------------------------------------------------------------------------------
  let fast = false, played = false, destroyed = false, done = false, cel: LevelUpCtl | null = null;
  const waiters = new Set<() => void>();
  let finishRes: () => void = () => undefined;
  const finished = new Promise<void>((res) => { finishRes = res; });
  const calm = () => store.reduced;
  const sleep = (ms: number) => new Promise<void>((res) => {
    if (fast || destroyed || calm()) { res(); return; }
    const d = () => { waiters.delete(d); window.clearTimeout(t); res(); };
    const t = window.setTimeout(d, ms);
    waiters.add(d);
  });
  const animations = new Set<Animation>();
  const an = (el: Element, frames: Keyframe[], opt: KeyframeAnimationOptions): Animation => {
    const a = el.animate(frames, { fill: 'both', ...opt, duration: fast || calm() ? 0 : opt.duration, delay: fast || calm() ? 0 : opt.delay ?? 0 });
    animations.add(a); a.onfinish = () => animations.delete(a);
    return a;
  };
  const snd = (name: Parameters<typeof sfx>[0], opt?: Parameters<typeof sfx>[1]) => { if (!fast && !destroyed) sfx(name, opt); };

  let barW = 0;
  /** running bar animations hold their final frame (fill: both), so they are cancelled before any inline value is written */
  let barAnims: Animation[] = [];
  const clearBarAnims = () => { for (const a of barAnims) { try { a.cancel(); } catch { /* gone */ } animations.delete(a); } barAnims = []; };
  const cancels = new Set<() => void>();
  const setBar = (p: number) => {
    clearBarAnims();
    const c = Math.max(0, Math.min(1, p));
    fill.style.transform = `scaleX(${c})`;
    edge.style.transform = `translateX(${(c * barW - 8).toFixed(1)}px)`;
    edge.style.opacity = c > 0.01 && c < 0.995 ? '1' : '0';
    bar.setAttribute('aria-valuenow', String(Math.round(c * 100)));
  };
  const setLabels = (xpv: number) => {
    const l = levelForXp(xpv);
    meta.textContent = `Level ${l} · ${bandName(l)} Warden`;
    numEl.textContent = l >= LEVEL_MAX ? 'Max' : `${xpv - levelXpFloor(l)} / ${levelCost(l)}`;
  };
  setBar(before.progress);

  /** Fill the bar from p0 to p1 over ms with a bright leading edge and a spark trail; returns when it lands. */
  async function fillSeg(p0: number, p1: number, ms: number): Promise<void> {
    if (p1 <= p0 && p1 !== 1) { setBar(p1); return; }
    if (fast || calm() || ms <= 0) { setBar(p1); return; }
    const x0 = p0 * barW - 8, x1 = p1 * barW - 8;
    clearBarAnims();
    const ease = 'cubic-bezier(.3,.55,.35,1)';
    const af = an(fill, [{ transform: `scaleX(${p0})` }, { transform: `scaleX(${p1})` }], { duration: ms, easing: ease });
    const ae = an(edge, [{ transform: `translateX(${x0.toFixed(1)}px)`, opacity: 1 }, { transform: `translateX(${x1.toFixed(1)}px)`, opacity: 1 }], { duration: ms, easing: ease });
    barAnims = [af, ae];
    snd('xpFill', { n: (p0 + p1) / 2 });
    const timer = window.setInterval(() => {
      if (fast || destroyed) return;
      const t = af.effect?.getComputedTiming().progress;
      if (typeof t !== 'number') return;
      const p = p0 + (p1 - p0) * t;
      em.emit({ x: bar.offsetLeft + p * barW, y: bar.offsetTop + bar.offsetHeight / 2, n: 1, kind: 'spark', dist: [10, 30], angle: [-160, -20], size: [3, 6], colors: ['#dff6ff', '#7fe0ff', '#ffffff'], life: [320, 520], g: 12 });
    }, 80);
    await sleep(ms);
    window.clearInterval(timer);
    setBar(p1);
  }

  let wraps = 0;
  /** Level-up inside the card: the badge pops with a number roll, a ring and a few sparks (the full celebration comes after the bar). */
  async function levelPop(level: number): Promise<void> {
    wraps++;
    rollBadge(badge, level, fast ? 0 : 240);
    setBarVars(level);
    meta.textContent = `Level ${level} · ${bandName(level)} Warden`;
    if (fast || calm()) return;
    an(badge, [{ transform: 'scale(1)' }, { transform: 'scale(1.42) rotate(-5deg)', offset: 0.35 }, { transform: 'scale(.94) rotate(2deg)', offset: 0.7 }, { transform: 'scale(1)' }], { duration: 420, easing: 'cubic-bezier(.3,.9,.4,1)' });
    an(ringEl, [{ transform: 'translate(-50%,-50%) scale(.4)', opacity: 0.75 }, { transform: 'translate(-50%,-50%) scale(2.1)', opacity: 0 }], { duration: 520, easing: 'cubic-bezier(.2,.8,.25,1)' });
    an(glow, [{ opacity: 0 }, { opacity: 0.7, offset: 0.25 }, { opacity: 0 }], { duration: 520, easing: 'ease-out' });
    snd('xpPop'); buzz(wraps > 3 ? 6 : 16);
    if (wraps <= 3) em.emit({ x: badge.offsetLeft + badge.offsetWidth / 2, y: badge.offsetTop + badge.offsetHeight / 2, n: 10, kind: 'spark', dist: [34, 80], size: [4, 8], colors: ['#dff6ff', '#7fe0ff', '#ffffff'], life: [450, 800], g: 14 });
    await sleep(wraps > 3 ? 90 : 260);
  }

  /** Fill from xpA to xpB, wrapping the bar for every level crossed. `ms` is the whole row's fill time. */
  async function fillBetween(xpA: number, xpB: number, ms: number): Promise<void> {
    const span = Math.max(1, xpB - xpA);
    let cur = xpA;
    while (levelForXp(cur) < levelForXp(xpB)) {
      const l = levelForXp(cur), top = levelXpFloor(l + 1);
      await fillSeg(progressOf(cur), 1, Math.max(150, ms * ((top - cur) / span)));
      await levelPop(l + 1);
      setBar(0);
      cur = top;
    }
    await fillSeg(progressOf(cur), progressOf(xpB), Math.max(140, ms * ((xpB - cur) / span)));
    setLabels(xpB);
  }

  // ---- the carrot: what is just ahead ---------------------------------------------------------------------------------------
  function buildCarrot(st: LevelStatus): void {
    carrot.replaceChildren();
    if (st.maxed) {
      carrot.append(h('p', { class: 'xt-go' }, h('b', null, 'Top of the ladder.'), ` ${st.title} at level ${st.level}.`));
      return;
    }
    const m = estimateMissionsToLevel(store.save).toNext;
    const share = 1 - st.progress;
    const almost = share < 0.2;
    const go = h('p', { class: 'xt-go' + (almost ? ' almost' : '') },
      almost ? h('b', null, 'Almost there! ') : null,
      h('b', { class: 'num' }, `${st.xpToNext} XP`), ` to Level ${st.level + 1}`,
      defeat ? h('span', null, '. The next run gets you closer.') : h('span', { class: 'xt-m' }, ` · ~${m} mission${m === 1 ? '' : 's'}`));
    carrot.append(go);
    const chips = h('div', { class: 'xt-chips' });
    const nr = st.nextReward;
    if (nr) chips.append(h('span', { class: `xt-chip r-${nr.kind}` }, rewardIcon(nr, 22), h('span', null, h('small', null, `Level ${nr.level}`), h('b', null, shortReward(nr)))));
    if (st.nextBig && st.nextBig.level !== nr?.level) chips.append(h('span', { class: 'xt-chip big' }, rewardIcon(st.nextBig, 22), h('span', null, h('small', null, `Level ${st.nextBig.level}`), h('b', null, shortReward(st.nextBig)))));
    if (chips.childElementCount) carrot.append(chips);
  }
  function showCarrot(): void {
    carrot.classList.remove('pre');
    an(carrot, [{ transform: 'translateY(8px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 260, easing: 'ease-out' });
    const chips = carrot.querySelectorAll<HTMLElement>('.xt-chip');
    chips.forEach((c, i) => an(c, [{ transform: 'scale(.7)', opacity: 0 }, { transform: 'scale(1.06)', opacity: 1, offset: 0.65 }, { transform: 'scale(1)', opacity: 1 }], { duration: 320, delay: 140 + i * 120, easing: 'cubic-bezier(.3,.9,.4,1)' }));
    if (chips.length) snd('xpTick', { n: 7 });
  }

  buildCarrot(after);   // built up front (hidden) so the card never changes height while it plays
  /** Make the whole card visible above the sticky buttons (it scrolls once, at the start). */
  function reveal(): void {
    let sc: HTMLElement | null = root.parentElement;
    while (sc && !(sc.scrollHeight > sc.clientHeight + 2 && /(auto|scroll)/.test(getComputedStyle(sc).overflowY))) sc = sc.parentElement;
    if (!sc) return;
    const act = sc.querySelector<HTMLElement>('.vc-actions');
    const r = root.getBoundingClientRect(), c = sc.getBoundingClientRect();
    const limit = (act ? act.getBoundingClientRect().top : c.bottom) - 10;
    const need = r.bottom - limit;
    const room = r.top - (c.top + 6);
    if (need > 0) sc.scrollBy({ top: Math.max(0, Math.min(need, room)), behavior: calm() ? 'auto' : 'smooth' });
  }

  /** The inline level-up row: "Level N!" + the reward chip, tokens paid without a tap (nothing else to decide). */
  let levelRow: HTMLElement | null = null;
  async function inlineLevel(rewards: LevelReward[]): Promise<void> {
    if (levelRow) return;
    const paid = o.preview ? { tokens: rewards.reduce((n, r) => n + (r.amount ?? 0), 0), levels: gained } : settleSmallLevels(before.level, after.level);
    const lv = gained.length > 1 ? `Level ${gained[0]}-${gained[gained.length - 1]}!` : `Level ${after.level}!`;
    const chip = paid.tokens > 0 ? h('span', { class: 'xt-lvchip' }, rewardIcon({ kind: 'tokens', level: after.level, label: `${paid.tokens} tokens`, amount: paid.tokens } as LevelReward, 20), h('b', { class: 'num' }, `+${paid.tokens}`)) : null;
    levelRow = h('li', { class: 'xt-row xt-lvrow', role: 'status', 'aria-label': `${lv.replace('!', '')} reached${paid.tokens ? `, +${paid.tokens} tokens` : ''}` },
      levelBadge(after.level, { size: 22, cls: 'xt-lvb' }), h('span', { class: 'xt-lab' }, h('b', null, 'Level up '), lv.replace('Level ', '')), chip);
    if (defeat) root.insertBefore(levelRow, carrot); else list.append(levelRow);
    if (!fast && !calm()) {
      an(levelRow, [{ transform: 'scale(.6)', opacity: 0 }, { transform: 'scale(1.06)', opacity: 1, offset: 0.6 }, { transform: 'none', opacity: 1 }], { duration: 360, easing: 'cubic-bezier(.3,.9,.4,1)' });
      snd('levelFanfare', { n: 0 }); buzz([12, 20, 26]);
    }
    if (chip && paid.tokens > 0 && !o.preview) gainTokens(chip, store.save.tokens - paid.tokens, store.save.tokens);
    await sleep(420);
  }

  // ---- the show --------------------------------------------------------------------------------------------------------------
  function finishFinal(): void {
    // final state: every row visible, totals, bar at the end, carrot up
    rowEls.forEach((e) => e.classList.remove('pre'));
    rows.forEach((r, i) => { const a = rowEls[i].querySelector<HTMLElement>('.xt-amt'); if (a) a.textContent = `+${r.amount}`; });
    totalEl.textContent = `+${xp.total} XP`;
    setBadgeFinal();
    setBar(after.progress); setLabels(after.xp);
  }
  const setBadgeFinal = () => { rollBadge(badge, after.level, 0); setBarVars(after.level); };

  async function run(): Promise<void> {
    barW = bar.clientWidth;
    setBar(before.progress);
    reveal();
    const n = rows.length;
    const step = Math.max(170, Math.min(320, Math.round(1700 / Math.max(1, n))));
    let acc = before.xp, sum = 0;
    for (let i = 0; i < n && !destroyed; i++) {
      const r = rows[i], e = rowEls[i];
      e.classList.remove('pre');
      const dir = i % 2 ? 1 : -1;
      an(e, [{ transform: `translateX(${dir * 26}px) scale(.96)`, opacity: 0 }, { transform: 'translateX(0) scale(1.03)', opacity: 1, offset: 0.7 }, { transform: 'none', opacity: 1 }], { duration: 260, easing: 'cubic-bezier(.3,.9,.4,1)' });
      snd('xpTick', { n: i });
      if (i % 2 === 0) buzz(3);
      const amt = e.querySelector<HTMLElement>('.xt-amt')!;
      if (!fast && !calm()) cancels.add(countUp(amt, 0, r.amount, Math.min(300, step), { format: (v) => `+${Math.round(v)}`, sound: false }));
      const prev = sum; sum += r.amount;
      if (!fast && !calm()) cancels.add(countUp(totalEl, prev, sum, Math.min(300, step), { format: (v) => `+${Math.round(v)} XP`, sound: false }));
      else totalEl.textContent = `+${sum} XP`;
      const next = Math.min(after.xp, acc + r.amount);
      await fillBetween(acc, next, step * 1.05);
      acc = next;
      await sleep(Math.max(0, step * 0.15));
    }
    if (destroyed) return;
    finishFinal();
    // a gained level. Small ones (plain tokens, no 5th level, no new band) stay INLINE in the card: a level row with the reward
    // chip, paid at once. Only real moments (every 5 levels, a new band, items) get the full celebration over the card.
    if (gained.length && !destroyed) {
      const rewards = gained.map((l) => rewardForLevel(l)).filter((x): x is LevelReward => !!x);
      if (isSmallLevelUp(before.level, after.level, rewards)) await inlineLevel(rewards);
      else {
        await sleep(260);
        cel = celebrateLevelUp({ from: before.level, to: after.level, rewards, preview: o.preview });
        await cel.done;
        cel = null;
      }
      if (destroyed) return;
    } else await sleep(120);
    showCarrot();
    await sleep(300);
  }

  // flagged up front: if the player leaves before the celebration plays, Home replays it (cleared once it has been seen)
  if (gained.length && !o.preview) markPending(before.level, after.level);
  const complete = () => { if (done) return; done = true; o.onDone?.(); finishRes(); };
  const tally: XpTally = {
    el: root,
    play: async () => {
      if (played || destroyed) return;
      played = true;
      budget = watchFrameBudget();
      try { await run(); } finally { budget.stop(); em.clear(); }
      if (!destroyed) { finishFinal(); if (carrot.classList.contains('pre')) { fast = true; showCarrot(); } }
      complete();
    },
    skip: () => {
      if (fast || done) return;
      fast = true;
      for (const w of Array.from(waiters)) w();
      for (const a of Array.from(animations)) { try { a.finish(); } catch { /* already done */ } }
      for (const c of Array.from(cancels)) c();
      cancels.clear();
      // never played yet: run it now at full speed, so a level gained is still settled (inline) or celebrated
      if (!played) { finishFinal(); void tally.play(); }
    },
    destroy: () => {
      if (destroyed) return;
      destroyed = true;
      for (const w of Array.from(waiters)) w();
      budget?.stop(); em.clear();
      if (cel) cel.close();
      complete();
    },
    finished,
    isDone: () => done,
  };
  // a tally that is never played (reduced harness, tests) still shows its final state
  if (calm()) { rowEls.forEach((e) => e.classList.remove('pre')); totalEl.textContent = `+${xp.total} XP`; setBadgeFinal(); setBar(after.progress); setLabels(after.xp); }
  root.addEventListener('pointerdown', () => tally.skip());
  return tally;
}

// ---------------------------------------------------------------- DEV harness (stripped from production builds)
if (import.meta.env.DEV) {
  const statusAt = (xp: number): LevelStatus => levelStatus({ ...store.save, xp, levelClaims: [] } as never);
  const PRESETS: Record<string, { rows: XpRow[]; xp: number }> = {
    // a normal win: five rows, no level-up (mid level 7)
    win: { xp: 800, rows: [{ key: 'clear', label: 'Mission cleared', amount: 42 }, { key: 'first', label: 'First clear', amount: 52 }, { key: 'stars', label: '2 new stars', amount: 24 }, { key: 'strikes', label: 'Perfect strikes', amount: 8 }, { key: 'lines', label: 'Multi-line clear', amount: 6 }] },
    // a long tally that crosses a level (level 8 -> 9)
    multi: { xp: 1010, rows: [{ key: 'clear', label: 'Mission cleared', amount: 42 }, { key: 'first', label: 'First clear', amount: 52 }, { key: 'boss', label: 'Boss felled', amount: 70 }, { key: 'stars', label: '3 new stars', amount: 39 }, { key: 'strikes', label: 'Perfect strikes', amount: 12 }, { key: 'guards', label: 'Perfect guards', amount: 10 }, { key: 'flawless', label: 'No damage taken', amount: 16 }, { key: 'daily_first', label: 'First win today', amount: 80 }] },
    // crosses into a new band (level 10 -> 11, an Epic+ chest level just before)
    band: { xp: 1115, rows: [{ key: 'clear', label: 'Mission cleared', amount: 46 }, { key: 'first', label: 'First clear', amount: 58 }, { key: 'stars', label: '3 new stars', amount: 42 }, { key: 'flawless', label: 'No damage taken', amount: 17 }, { key: 'daily_first', label: 'First win today', amount: 90 }] },
    defeat: { xp: 800, rows: [{ key: 'defeat', label: 'Hard fought', amount: 28 }] },
  };
  /** Open a standalone preview card on a dark host; `kind` is a preset name or `{rows, xp}`. */
  const tallyDev = (kind: string | { rows: XpRow[]; xp: number } = 'win', opt: { play?: boolean } = {}) => {
    const p = typeof kind === 'string' ? PRESETS[kind] ?? PRESETS.win : kind;
    const defeat = kind === 'defeat';
    const total = p.rows.reduce((n, r) => n + r.amount, 0);
    const before = statusAt(p.xp), after = statusAt(p.xp + total);
    const gained: number[] = [];
    for (let l = before.level + 1; l <= after.level; l++) gained.push(l);
    document.querySelector('.lvl-dev')?.remove();
    const t = createXpTally({ rows: p.rows, total, before, after, levelsGained: gained }, { kind: defeat ? 'defeat' : 'win', preview: true });
    const host = h('div', { class: `victory-screen vs-grouped lvl-dev${defeat ? ' defeat-screen' : ''}`, style: 'position:absolute;inset:0;z-index:40;background:#141c26;display:flex;flex-direction:column;justify-content:flex-start;padding:60px 18px 0;overflow:auto' },
      h('div', { class: 'vs-card' }, h('div', { class: 'vs-head' }, h('b', null, '2-3 Saltgrave Run'), h('span', null, 'Cleared')), t.el),
      h('div', { class: 'vc-actions' }, h('button', { class: 'btn gold big wide glow', type: 'button' }, h('span', null, 'Next mission'))));
    document.getElementById('app')!.append(host);
    if (opt.play !== false) void t.play();
    return { tally: t, host };
  };
  (window as unknown as Record<string, unknown>).__lvl = {
    tally: tallyDev,
    up: (from = 4, to = 5) => { const rewards: LevelReward[] = []; for (let l = from + 1; l <= to; l++) { const r = rewardForLevel(l); if (r) rewards.push(r); } return celebrateLevelUp({ from, to, rewards, preview: true }); },
    rank: (rank = 4) => celebrateRank({ name: 'Gatekeeper · Veteran', rank, crest: undefined }),
    clear: () => { document.querySelector('.lvl-dev')?.remove(); document.querySelectorAll('.lvu, .lvu-rank').forEach((n) => n.remove()); },
  };
}
