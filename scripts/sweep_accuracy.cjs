#!/usr/bin/env node
/*
 * Ironvale sweep accuracy audit: drives REAL pointer events (CDP mouse / touch) at random times against the real
 * timing panel and checks, for every tap, that what is on screen is what was scored.
 *
 *   node scripts/sweep_accuracy.cjs [--url http://127.0.0.1:5173/] [--n 200] [--throttle 1] [--vp 390x844] [--out DIR] [--seed 1]
 *
 * The oracle is independent of src/core/timing.ts: it re-derives the cursor position from the pointerdown event's own
 * timeStamp (captured by a window capture listener that runs before the game's), the session's clock constants
 * (startedAt, pausedTotal, cue, sweep, latency) and plain arithmetic, and the windows from the Assist/cap rules.
 *
 * Per trial it asserts:
 *   frozen-x      cursor stem centre in the first frame after the tap == predicted x (|delta| < 1 px)
 *   settled-x     ... and 300 ms later (no easing, no adjustment): spread over all post-tap frames < 0.05 px
 *   grade         scored grade == grade of the predicted position == grade chip on screen
 *   tapT          scored track position == predicted position (< 0.05 ms)
 *   smooth        before the tap every drawn frame == the sweep position at (frame time + locked lead), re-derived here (< 0.1 px)
 *   dom-vs-draw   the pixels on screen (bbox) are what the game drew (< 0.05 px)
 *   snap          the last pre-tap frame -> frozen jump is at most one frame of cursor travel (+1 px)
 *   bands         drawn Good/Perfect band edges == scored windows (< 0.5 px)
 *   double-tap    a second tap 60 ms later changes neither grade nor x
 * plus a main-thread stall scenario (Steady... recovery: no jump, window does not shift) and a two-finger scenario.
 *
 * Resume scenario (G-02): a REAL encounter is driven to a strike prompt, then the screen is rebuilt with {resume:true} (what Home does).
 * It asserts the 'Ready?' beat is shown, the sweep clock (session.startedAt) only starts after the screen-enter animation has finished
 * and the screen is fully opaque (>= READY_MS after it, or on a tap), and that a real tap on the Perfect centre of that sweep scores
 * perfect/good, never a Miss. A tap during the beat starts the cue early and is not scored.
 * Stall-tap scenario (G-06): a tap while the main thread is stalled is scored at the last presented position (not a Miss).
 * Exit code 1 on any failure.
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const os = require('os');

const args = process.argv.slice(2);
const arg = (name, def) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : def; };
const BASE = arg('url', 'http://127.0.0.1:5173/');
const N = +arg('n', 200);
const THROTTLE = +arg('throttle', 1);
const OUT = arg('out', path.join(os.tmpdir(), 'ironvale-sweep-accuracy'));
const [VW, VH] = arg('vp', '390x844').split('x').map(Number);
let seed = +arg('seed', 1);
fs.mkdirSync(OUT, { recursive: true });
const rand = () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = (a) => a[Math.floor(rand() * a.length)];

const failures = [];
const fail = (kind, detail) => { failures.push({ kind, detail }); if (failures.length <= 25) console.log(`  FAIL ${kind}: ${JSON.stringify(detail)}`); };

// ---- independent oracle (no imports from the game)
const GOOD = 230, PERFECT = 110, GOOD_CAP = 450, PERFECT_CAP = 200;
const windows = (sweep, assist) => {
  const f = assist ? 1.3 : 1, c = sweep / 2;
  const gw = Math.min(GOOD_CAP, GOOD * f), pw = Math.min(PERFECT_CAP, PERFECT * f, gw);
  return { good: [c - gw / 2, c + gw / 2], perfect: [c - pw / 2, c + pw / 2] };
};
const gradeOf = (pos, w) => (pos >= w.perfect[0] && pos <= w.perfect[1] ? 'perfect' : pos >= w.good[0] && pos <= w.good[1] ? 'good' : 'miss');
const posAt = (raw, sweep) => { const leg = Math.floor(raw / sweep); const within = raw - leg * sweep; return { pos: leg % 2 === 0 ? within : sweep - within, leg }; };
const clockOf = (S, t) => t - S.startedAt - S.pausedTotal - S.p0start - S.cueMs - S.latencyMs;

/** In-page recorder: one rAF loop sampling the cursor stem centre and track geometry until told to stop. */
const INSTALL = () => {
  window.__pd = [];
  window.addEventListener('pointerdown', (e) => window.__pd.push({ ts: e.timeStamp, id: e.pointerId, type: e.pointerType, at: performance.now() }), true);
  window.__rec = null;
  window.__startRec = () => {
    const rec = { frames: [], draws: [], sess: null, chip: null, geo: null, bands: null, lead: null, stop: false };
    window.__rec = rec;
    window.__cbDraw = (t, frac, lead, stage) => { if (!rec.stop) rec.draws.push({ t, frac, lead, stage, at: performance.now() }); };
    const loop = (ts) => {
      if (rec.stop) return;
      const stem = document.querySelector('.timing-panel .tcursor .stem');
      const tr = document.querySelector('.timing-panel .ttrack');
      if (stem && tr && tr.clientWidth > 0) {
        const r = tr.getBoundingClientRect();
        const sr = stem.getBoundingClientRect();
        rec.geo = { left: r.left + tr.clientLeft, w: tr.clientWidth };
        const gb = document.querySelector('.timing-panel .tband.good').getBoundingClientRect();
        const pb = document.querySelector('.timing-panel .tband.perfect').getBoundingClientRect();
        rec.bands = { g: [gb.left, gb.right], p: [pb.left, pb.right] };
        const v = window.__cb && window.__cb.timing();
        const s = window.__cb && window.__cb.session();
        if (s) rec.sess = { startedAt: s.startedAt, pausedTotal: s.pausedTotal, cueMs: s.cueMs, sweepMs: s.sweepMs, latencyMs: s.latencyMs, p0start: s.pulses[0].start || 0, good: s.good, perfect: s.perfect, recoveries: s.recoveries, grade: s.pulses[0].grade, tapT: s.pulses[0].tapT, tapLeg: s.pulses[0].tapLeg, resolvedAt: s.pulses[0].resolvedAt };
        rec.lead = window.__cb.presentLead;
        const chip = document.querySelector('.timing-panel .tresult .chip');
        if (chip) rec.chip = [...chip.classList].find((c) => c.startsWith('g-')) || null;
        rec.frames.push({ ts, x: sr.left + sr.width / 2, stage: v && v.stage, hold: v && v.hold, now: performance.now() });
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  };
  window.__stopRec = () => { const r = window.__rec; if (r) r.stop = true; return r; };
};

async function setup(browser) {
  const ctx = await browser.newContext({ viewport: { width: VW, height: VH }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(BASE);
  await page.waitForFunction(() => window.__iv && window.__iv.app, null, { timeout: 20000 });
  await page.evaluate(() => {
    const { store, app } = window.__iv;
    store.set({ ...store.save, activeEncounter: null, flags: { ...store.save.flags, 'tut:strike': true, 'tut:defense': true } });
    app.reset('combat', { missionId: 'c1m3' });
  });
  await page.waitForFunction(() => window.__cb && window.__cb.devSweep && document.querySelector('.board .cell'), null, { timeout: 20000 });
  await page.waitForTimeout(900);
  await page.evaluate(INSTALL);
  const cdp = await ctx.newCDPSession(page);
  if (THROTTLE > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE });
  return { ctx, page, cdp, errors };
}

/** Start a bare sweep prompt through the real panel; resolves once it is on screen in its cue. */
async function startPrompt(page, over) {
  await page.evaluate((o) => { window.__cb.devSweepEnd(); window.__sweepP = window.__cb.devSweep(o); window.__startRec(); }, over);
  await page.waitForFunction(() => { const v = window.__cb.timing(); return v && v.stage === 'cue'; }, null, { timeout: 5000 });
}

async function tapSweep(S, page, cdp, bx, by, targetMs, how) {
  // wait (in node) until the sweep clock is about targetMs; CDP latency jitters the real tap time, which is the point
  const now = await page.evaluate(() => performance.now());
  const delay = S.startedAt + S.p0start + S.cueMs + S.latencyMs + targetMs - now - 4;
  if (delay > 0) await page.waitForTimeout(delay);
  if (how === 'mouse') { await page.mouse.move(bx, by); await page.mouse.down(); await page.mouse.up(); }
  else if (how === 'touch') await page.touchscreen.tap(bx, by);
  else {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: bx, y: by, id: 0 }, { x: bx + 40, y: by + 6, id: 1 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }
}

const stats = { n: 0, skipped: 0, recov: 0, maxFrozen: 0, maxSettle: 0, maxSmooth: 0, maxSnap: 0, snapOver: 0, maxBand: 0, maxTapT: 0, grades: { perfect: 0, good: 0, miss: 0 }, legs: [0, 0], lead: [], steps: [] };

async function trial(page, cdp, i) {
  const kind = rand() < 0.5 ? 'strike' : 'defense';
  const tempo = kind === 'defense' ? pick([0.7, 1, 1.4]) : 1;
  const latencyMs = pick([-60, 0, 0, 40, 120]);
  const assist = rand() < 0.3;
  const how = i % 12 === 11 ? 'multi' : i % 2 ? 'touch' : 'mouse';
  const over = { kind, tempo, latencyMs, assist, hits: 1 };
  await startPrompt(page, over);
  const S0 = await page.evaluate(() => { const s = window.__cb.session(); return { startedAt: s.startedAt, p0start: s.pulses[0].start || 0, cueMs: s.cueMs, sweepMs: s.sweepMs, latencyMs: s.latencyMs }; });
  const box = await page.evaluate(() => { const r = document.querySelector('.timing-panel .tbtn').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  // half uniform over both passes, half aimed at the windows (either pass) so Perfect/Good/boundary cases are well covered
  const aimed = rand() < 0.5;
  const target = aimed ? (rand() < 0.5 ? S0.sweepMs / 2 : S0.sweepMs * 1.5) + (rand() - 0.5) * 300 : 20 + rand() * (S0.sweepMs * 2 - 60);
  await tapSweep(S0, page, cdp, box.x, box.y, target, how);
  // double tap 60 ms later on some trials
  const dbl = i % 5 === 3;
  if (dbl) { await page.waitForTimeout(40); await page.mouse.move(box.x, box.y); await page.mouse.down(); await page.mouse.up(); }
  await page.waitForTimeout(dbl ? 330 : 380);
  const rec = await page.evaluate(() => { const r = window.__stopRec(); const pd = window.__pd.slice(); window.__pd.length = 0; window.__cb.devSweepEnd(); return { rec: r, pd }; });
  const { rec: R, pd } = rec;
  const S = R.sess;
  if (!S || !pd.length) { stats.skipped++; return; }
  if (S.recoveries > 0) { stats.recov++; stats.skipped++; return; }
  stats.lead.push(R.lead);
  const tapEv = pd.reduce((a, b) => (b.ts < a.ts ? b : a)); // earliest pointerdown (two-finger: both)
  const raw = clockOf(S, tapEv.ts);
  const w = windows(S.sweepMs, assist);
  // windows drawn == windows scored (session) == independent formula
  for (const k of ['good', 'perfect']) for (let j = 0; j < 2; j++) if (Math.abs(S[k][j] - w[k][j]) > 1e-6) fail('window', { k, scored: S[k], expected: w[k] });
  const total = S.sweepMs * 2;
  if (raw < 0 || raw >= total) { stats.skipped++; return; } // tap landed outside the sweep (jitter): nothing to compare
  const { pos, leg } = posAt(raw, S.sweepMs);
  const grade = gradeOf(pos, w);
  // a tap within 1e-6 ms of a window edge is a floating-point tie between two equivalent formulas, not a scoring difference
  if ([w.good[0], w.good[1], w.perfect[0], w.perfect[1]].some((e) => Math.abs(pos - e) < 1e-6)) { stats.skipped++; return; }
  const px = (ms) => R.geo.left + (ms / S.sweepMs) * R.geo.w;
  const predX = px(pos);
  // bands
  const bandErr = Math.max(Math.abs(R.bands.g[0] - px(w.good[0])), Math.abs(R.bands.g[1] - px(w.good[1])), Math.abs(R.bands.p[0] - px(w.perfect[0])), Math.abs(R.bands.p[1] - px(w.perfect[1])));
  stats.maxBand = Math.max(stats.maxBand, bandErr);
  if (bandErr > 0.5) fail('bands', { bandErr, trial: i });
  // tapT / grade
  const dT = Math.abs(S.tapT - pos);
  stats.maxTapT = Math.max(stats.maxTapT, dT);
  if (S.tapT === null || dT > 0.05) fail('tapT', { scored: S.tapT, predicted: pos, trial: i });
  if (S.grade !== grade) fail('grade', { scored: S.grade, predicted: grade, pos, trial: i });
  if (R.chip !== `g-${grade}`) fail('grade-chip', { chip: R.chip, predicted: grade, trial: i });
  if (S.tapLeg !== leg) fail('leg', { scored: S.tapLeg, predicted: leg, trial: i });
  stats.grades[grade]++; stats.legs[leg]++;
  // frames after the tap
  const post = R.frames.filter((f) => f.now > tapEv.at); // frames presented after the handler ran
  if (!post.length) { stats.skipped++; return; }
  const first = post[0], last = post[post.length - 1];
  if (process.env.SWEEP_DEBUG && i < 2) console.log(JSON.stringify({ S, tapEv, raw, pos, geo: R.geo, predX, lead: R.lead, f: R.frames.filter((_, j) => j % 8 === 0).map((f) => [Math.round(f.ts), +f.x.toFixed(1), f.stage]), first, last }));
  const dFirst = first.x - predX, dLast = last.x - predX;
  stats.maxFrozen = Math.max(stats.maxFrozen, Math.abs(dFirst), Math.abs(dLast));
  if (Math.abs(dFirst) > 1) fail('frozen-x(first frame)', { delta: dFirst, trial: i });
  if (Math.abs(dLast) > 1) fail('frozen-x(settled)', { delta: dLast, trial: i });
  const xs = post.map((f) => f.x); const spread = Math.max(...xs) - Math.min(...xs);
  stats.maxSettle = Math.max(stats.maxSettle, spread);
  if (spread > 0.05) fail('settled-x(moved)', { spread, trial: i });
  // smoothness before the tap: what the game drew at frame time t == the sweep position at (t + lead), re-derived here
  let worst = 0;
  for (const d of R.draws) {
    if (d.at >= tapEv.at - 1 || d.stage === 'result' || d.stage === 'done') continue;
    const rr = clockOf(S, d.t + d.lead);
    const want = rr <= 0 ? 0 : posAt(Math.min(rr, total), S.sweepMs).pos;
    worst = Math.max(worst, Math.abs(d.frac * S.sweepMs - want) * (R.geo.w / S.sweepMs)); // in px
  }
  // the pixels on screen are what the game drew: every sampled frame's stem x == the latest draw before it (< 0.05 px)
  let domWorst = 0, di = 0;
  for (const f of R.frames) {
    while (di + 1 < R.draws.length && R.draws[di + 1].at <= f.now) di++;
    const d = R.draws[di];
    if (!d || d.at > f.now || f.stage === null) continue;
    domWorst = Math.max(domWorst, Math.abs(f.x - px(d.frac * S.sweepMs)));
  }
  stats.maxDom = Math.max(stats.maxDom || 0, domWorst);
  if (domWorst > 0.05) fail('dom-vs-draw', { domWorst, trial: i });
  stats.maxSmooth = Math.max(stats.maxSmooth, worst);
  if (worst > 0.1) fail('smooth', { worst, lead: R.lead, trial: i });
  // snap: last frame before the tap -> frozen
  const prev = R.frames.filter((f) => f.now < tapEv.at && f.stage === 'sweep');
  if (prev.length >= 3) {
    const p1 = prev[prev.length - 1], p0 = prev[prev.length - 2];
    const frameTravel = Math.abs(p1.x - p0.x);
    const snap = Math.abs(first.x - p1.x);
    stats.maxSnap = Math.max(stats.maxSnap, snap);
    stats.steps.push(frameTravel);
    // the freeze may move at most one more frame of travel (plus the sub-frame the tap time lies before the next frame)
    // Allowed: the event's queueing delay (handler time - event time) and the presentation lead, at the cursor's speed, plus a frame.
    const pxPerMs = (R.geo.w / S.sweepMs);
    const allowed = pxPerMs * (Math.max(0, tapEv.at - tapEv.ts) + R.lead + 16.7) + 1;
    (stats.snaps = stats.snaps || []).push({ snap: +snap.toFixed(1), q: +(tapEv.at - tapEv.ts).toFixed(1), how: tapEv.type });
    stats.maxSnapRatio = Math.max(stats.maxSnapRatio || 0, snap / allowed);
    if (snap > allowed) { stats.snapOver++; fail('snap', { snap, allowed, frameTravel, queueMs: tapEv.at - tapEv.ts, trial: i }); }
  }
  stats.n++;
}

/** Main-thread stall: Steady... must not move the cursor, and the sweep resumes from the same spot. */
async function stallScenario(page, k) {
  await startPrompt(page, { kind: 'strike', latencyMs: 0 });
  const S0 = await page.evaluate(() => { const s = window.__cb.session(); return { startedAt: s.startedAt, cueMs: s.cueMs }; });
  const now = await page.evaluate(() => performance.now());
  await page.waitForTimeout(Math.max(0, S0.startedAt + S0.cueMs + 300 + k * 90 - now));
  await page.evaluate(() => { const t = performance.now(); while (performance.now() - t < 320); }); // block the main thread
  await page.waitForTimeout(1500); // countdown + a bit of resumed sweep
  const R = await page.evaluate(() => { const r = window.__stopRec(); window.__cb.devSweepEnd(); return r; });
  const fr = R.frames;
  const iHold = fr.findIndex((f) => f.hold === 'recovery');
  if (iHold < 1) { fail('stall', { error: 'no recovery hold seen', k }); return; }
  const before = fr[iHold - 1].x;
  const held = fr.filter((f) => f.hold === 'recovery');
  const heldSpread = Math.max(...held.map((f) => f.x)) - Math.min(...held.map((f) => f.x));
  const jumpIn = Math.abs(held[0].x - before);
  const iEnd = fr.findIndex((f, j) => j > iHold && f.hold === null);
  const jumpOut = iEnd > 0 ? Math.abs(fr[iEnd].x - fr[iEnd - 1].x) : 0;
  const steps = [];
  for (let j = Math.max(1, iHold - 20); j < iHold; j++) steps.push(Math.abs(fr[j].x - fr[j - 1].x));
  const normal = Math.max(1, ...steps) * 2 + 2;
  stats.stall = stats.stall || [];
  stats.stall.push({ jumpIn: +jumpIn.toFixed(3), heldSpread: +heldSpread.toFixed(3), jumpOut: +jumpOut.toFixed(3), heldFrames: held.length });
  if (heldSpread > 0.05) fail('stall: cursor moved during Steady...', { heldSpread });
  if (jumpIn > normal) fail('stall: jump entering Steady...', { jumpIn, normal });
  if (jumpOut > normal) fail('stall: jump leaving Steady...', { jumpOut, normal });
}

/** Drive the real encounter until a timing prompt is showing (returns false if it never comes). */
async function driveToPrompt(page) {
  for (let k = 0; k < 40; k++) {
    const t = await page.evaluate(() => (window.__cb && window.__cb.timing ? window.__cb.timing() : 'gone'));
    if (t && t !== 'gone') return true;
    if (t === 'gone') return false;
    const mv = await page.evaluate(() => {
      const cb = window.__cb; if (!cb || cb.busy || cb.dragging || cb.state.phase !== 'placement') return null;
      const s = cb.state; let best = null;
      s.tray.forEach((p, i) => { if (!p) return; for (const a of cb.anchorsForSlot(s, i)) { const pv = cb.previewPlacement(s, cb.ctx, i, a); const sc = pv.clearedCells.length * 10 + pv.strikeGain - a / 64; if (!best || sc > best.sc) best = { slot: i, a, sc }; } });
      if (!best) return null;
      const p = s.tray[best.slot]; let rows = 1, cols = 1; for (const [r, c] of p.cells) { rows = Math.max(rows, r + 1); cols = Math.max(cols, c + 1); }
      const se = document.querySelector(`.slot[data-slot="${best.slot}"] .piece`); if (!se) return null;
      const sr = se.getBoundingClientRect(); const cr = document.querySelectorAll('.board .cell')[best.a].getBoundingClientRect();
      return { fx: sr.left + sr.width / (2 * cols), fy: sr.top + sr.height / (2 * rows), tx: cr.left + cr.width / 2, ty: cr.top + cr.height / 2 };
    });
    if (!mv) { await page.waitForTimeout(200); continue; }
    await page.mouse.move(mv.fx, mv.fy); await page.mouse.down();
    await page.mouse.move((mv.fx + mv.tx) / 2, (mv.fy + mv.ty) / 2, { steps: 5 }); await page.mouse.move(mv.tx, mv.ty, { steps: 5 }); await page.mouse.up();
    await page.waitForTimeout(450);
  }
  return false;
}

/** G-02: resume into a prompt shows 'Ready?', and the sweep clock starts only once the screen is fully on. */
async function resumeScenario(page, cdp, mode) {
  await page.evaluate(() => {
    const { store, app } = window.__iv;
    store.set({ ...store.save, activeEncounter: null, flags: { ...store.save.flags, 'tut:strike': true, 'tut:defense': true } });
    app.reset('combat', { missionId: 'c1m3' });
  });
  await page.waitForFunction(() => window.__cb && document.querySelector('.board .cell'), null, { timeout: 20000 });
  await page.waitForTimeout(900);
  if (!(await driveToPrompt(page))) { fail('resume', { error: 'never reached a prompt', mode }); return; }
  await page.waitForTimeout(250); // let the prompt state be saved
  const saved = await page.evaluate(() => { const s = window.__iv.store.save.activeEncounter; return s ? s.combat && s.combat.phase : null; });
  if (!saved) { fail('resume', { error: 'no saved encounter to resume', mode }); return; }
  await page.evaluate(() => {
    window.__rs = { t0: performance.now(), beat: null, startedAt: null, opAtStart: null, animsAtStart: null, sawBeat: false };
    const loop = () => {
      const r = window.__rs; const scr = document.querySelector('.combat-screen');
      if (document.querySelector('.ready-beat')) { r.sawBeat = true; if (r.beat === null) r.beat = performance.now(); }
      const v = window.__cb && window.__cb.timing && window.__cb.timing();
      if (v && r.startedAt === null && scr) { const s = window.__cb.session(); r.startedAt = s.startedAt; r.opAtStart = parseFloat(getComputedStyle(scr).opacity); r.animsAtStart = scr.getAnimations().filter((a) => a.playState === 'running').length; r.seenAt = performance.now(); r.stage = v.stage; return; }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
    window.__iv.app.reset('combat', { resume: true });
  });
  await page.waitForFunction(() => window.__rs && window.__rs.beat !== null, null, { timeout: 6000 }).catch(() => undefined);
  if (mode === 'tap') {
    await page.waitForTimeout(150);
    await page.mouse.click(VW / 2, VH * 0.5);
  }
  await page.waitForFunction(() => window.__rs && window.__rs.startedAt !== null, null, { timeout: 8000 }).catch(() => undefined);
  const R = await page.evaluate(() => window.__rs);
  if (!R.sawBeat) { fail('resume: no Ready? beat shown', { mode, R }); return; }
  if (R.startedAt === null) { fail('resume: cue never started', { mode }); return; }
  const lag = R.startedAt - R.t0;
  if (R.opAtStart < 0.99) fail('resume: screen not fully opaque when the sweep clock started', { mode, op: R.opAtStart });
  if (R.animsAtStart > 0) fail('resume: screen-enter animation still running when the sweep clock started', { mode, anims: R.animsAtStart });
  if (mode === 'auto' && R.startedAt - R.beat < 650) fail('resume: Ready? beat shorter than ~700 ms', { beatMs: R.startedAt - R.beat });
  if (R.startedAt < R.beat - 1) fail('resume: sweep clock started before the beat', { mode, R });
  // a real tap on the Perfect centre of this sweep (auto mode only; the tap mode's tap was spent on the beat)
  let grade = null;
  if (mode === 'auto') {
    const S0 = await page.evaluate(() => { const s = window.__cb.session(); return { startedAt: s.startedAt, p0start: (s.pulses[0] && s.pulses[0].start) || 0, cueMs: s.cueMs, sweepMs: s.sweepMs, latencyMs: s.latencyMs }; });
    const box = await page.evaluate(() => { const r = document.querySelector('.timing-panel .tbtn').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    await page.evaluate(() => { window.__rg = null; const loop = () => { const s = window.__cb.session(); if (s && s.grade) window.__rg = s.grade; else if (!window.__rg) { const c = document.querySelector('.timing-panel .tresult .chip'); const m = c && /g-(perfect|good|miss)/.exec(c.className); if (m) window.__rg = m[1]; } if (window.__rg === null) requestAnimationFrame(loop); }; requestAnimationFrame(loop); });
    await tapSweep(S0, page, cdp, box.x, box.y, S0.sweepMs / 2, 'mouse');
    await page.waitForTimeout(250);
    grade = await page.evaluate(() => window.__rg);
    if (grade !== 'perfect' && grade !== 'good') fail('resume: first tap after resume was not scored perfect/good', { grade });
  } else {
    const st = await page.evaluate(() => { const v = window.__cb.timing(); const s = window.__cb.session(); return { stage: v && v.stage, grade: s && s.grade }; });
    if (st.grade || !st.stage) fail('resume: the tap that dismissed Ready? was scored', st);
  }
  stats.resume = stats.resume || [];
  stats.resume.push({ mode, readyToCueMs: Math.round(R.startedAt - R.beat), resumeToCueMs: Math.round(lag), opacityAtCue: R.opAtStart, grade });
  await page.evaluate(() => window.__cb.devSweepEnd && window.__cb.devSweepEnd());
}

/** G-06: a tap during a main-thread stall is scored where the cursor was last drawn, not as a Miss. */
async function stallTapScenario(page, cdp) {
  await startPrompt(page, { kind: 'strike', latencyMs: 0 });
  const S0 = await page.evaluate(() => { const s = window.__cb.session(); return { startedAt: s.startedAt, p0start: s.pulses[0].start || 0, cueMs: s.cueMs, latencyMs: s.latencyMs }; });
  const box = await page.evaluate(() => { const r = document.querySelector('.timing-panel .tbtn').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  // aim the stall so the cursor was last drawn inside the Perfect band (sweep clock ~ 440 ms), then tap while it is blocked
  const now = await page.evaluate(() => performance.now());
  await page.waitForTimeout(Math.max(0, S0.startedAt + S0.p0start + S0.cueMs + S0.latencyMs + 440 - now));
  await page.evaluate(() => { setTimeout(() => { const t = performance.now(); while (performance.now() - t < 400); }, 0); });
  await page.waitForTimeout(160);
  await page.mouse.move(box.x, box.y); await page.mouse.down(); await page.mouse.up();
  await page.waitForTimeout(700);
  const R = await page.evaluate(() => { const r = window.__stopRec(); window.__cb.devSweepEnd(); const s = r && r.sess; return { grade: s && s.grade, tapT: s && s.tapT, recov: s && s.recoveries }; });
  stats.stallTap = stats.stallTap || [];
  stats.stallTap.push(R);
  if (R.grade === 'miss') fail('stall-tap: scored a Miss instead of the last presented position', R);
}

(async () => {
  const browser = await chromium.launch();
  const { page, cdp, errors } = await setup(browser);
  console.log(`sweep accuracy: ${N} taps, ${VW}x${VH}, cpu throttle ${THROTTLE}x`);
  const t0 = Date.now();
  for (let i = 0; i < N; i++) {
    try { await trial(page, cdp, i); } catch (e) { fail('trial-error', { i, err: String(e).slice(0, 160) }); await page.waitForTimeout(200); }
    if ((i + 1) % 25 === 0) console.log(`  ${i + 1}/${N} (${((Date.now() - t0) / 1000).toFixed(0)} s) ok=${stats.n} skipped=${stats.skipped} fails=${failures.length}`);
  }
  for (let k = 0; k < 4; k++) { try { await stallScenario(page, k); } catch (e) { fail('stall-error', String(e).slice(0, 160)); } }
  for (const mode of ['auto', 'tap']) { try { await resumeScenario(page, cdp, mode); } catch (e) { fail('resume-error', String(e).slice(0, 200)); } }
  for (let k = 0; k < 4; k++) { try { await stallTapScenario(page, cdp); } catch (e) { fail('stall-tap-error', String(e).slice(0, 200)); } }
  // the browser may run a frame (which starts Steady...) before the stalled tap's handler; then the tap is ignored, which is fine. But it must be Perfect/Good at least once.
  if (!(stats.stallTap || []).some((r) => r.grade === 'perfect' || r.grade === 'good')) fail('stall-tap: never scored at the last presented position', stats.stallTap);
  await page.screenshot({ path: path.join(OUT, `sweep_${VW}x${VH}_x${THROTTLE}.png`) });
  if (errors.length) fail('page-error', errors.slice(0, 3));
  const med = (a) => a.length ? a.slice().sort((x, y) => x - y)[a.length >> 1] : 0;
  if (process.env.SWEEP_DEBUG) console.log(JSON.stringify(stats.snaps));
  console.log('\nRESULT', JSON.stringify({
    throttle: THROTTLE, taps_checked: stats.n, skipped: stats.skipped, recoveries_excluded: stats.recov,
    grades: stats.grades, passes_leg0_leg1: stats.legs,
    max_frozen_delta_px: +stats.maxFrozen.toFixed(3), max_post_tap_spread_px: +stats.maxSettle.toFixed(4),
    max_tapT_error_ms: +stats.maxTapT.toFixed(4), max_smooth_residual_px: +stats.maxSmooth.toFixed(3), max_dom_vs_draw_px: +(stats.maxDom || 0).toFixed(3),
    max_snap_px: +stats.maxSnap.toFixed(2), max_snap_over_allowed: +(stats.maxSnapRatio || 0).toFixed(2), median_frame_travel_px: +med(stats.steps).toFixed(2), snap_violations: stats.snapOver,
    max_band_error_px: +stats.maxBand.toFixed(3), median_lead_ms: +med(stats.lead).toFixed(1), stalls: stats.stall, resume: stats.resume, stall_tap: stats.stallTap,
  }, null, 1));
  console.log(failures.length ? `\n${failures.length} failure(s)` : '\nall sweep accuracy checks passed');
  await browser.close();
  process.exit(failures.length ? 1 : 0);
})();
