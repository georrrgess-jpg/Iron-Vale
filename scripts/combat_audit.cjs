#!/usr/bin/env node
/*
 * Ironvale combat audit: browser regression checks for the combat screen over the running dev build
 * (it uses the DEV-only window.__iv / window.__cb hooks).
 *
 * Usage (dev server must be running):
 *   node scripts/combat_audit.cjs [--url http://127.0.0.1:5173/] [--vp 320x568,360x740,390x844,430x932] [--out DIR]
 *
 * For every viewport (default 320x568, 360x740, 390x844, 430x932) it checks:
 *   cursor-offset   the timing cursor's stem centre must be within ±1 px of the scored position
 *                   (track left + border + cursor * track width), at the cue (cursor 0) and frozen
 *                   after taps at several sweep times (F-01)
 *   offscreen       in the placement and timing states, every visible combat button, the board,
 *                   the tray and the footer lie fully inside the viewport (F-02)
 *   coach-overlap   a tutorial coach bubble never covers the board (F-08)
 *   truncated       combat text cut off with an ellipsis or overflow (F-07)
 *   fx-cover        while a timing prompt is active, no floating label, damage number, particle, gain badge
 *                   or lifted piece overlaps the timing scale or the Strike/Guard button (master §4)
 *   ghost-invalid   an invalid drag footprint shows its broken outline and a cross, not colour alone
 * Screenshots go to OUT/<w>x<h>_<state>.png. Exit code 1 on any failure.
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const os = require('os');

const args = process.argv.slice(2);
const arg = (name, def) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : def; };
const BASE = arg('url', 'http://127.0.0.1:5173/');
const OUT = arg('out', path.join(os.tmpdir(), 'ironvale-combat-audit'));
const VPS = arg('vp', '320x568,360x740,390x844,430x932').split(',').map((s) => { const [w, h] = s.split('x').map(Number); return { width: w, height: h }; });
const TAPS_MS = [200, 380, 450, 700];
fs.mkdirSync(OUT, { recursive: true });

const failures = [];
const fail = (vp, kind, detail) => { failures.push({ vp: `${vp.width}x${vp.height}`, kind, detail }); console.log(`  FAIL ${kind}: ${JSON.stringify(detail)}`); };

/** Start a mission and measure it; if the dev server reloads the page mid-check, start again (max 3 tries). */
async function startAndMeasure(page, missionId, flags = {}) {
  for (let i = 0; i < 3; i++) {
    await page.waitForFunction(() => window.__iv && window.__iv.app, null, { timeout: 15000 });
    await startMission(page, missionId, flags);
    const b = await bounds(page);
    if (b) return b;
  }
  throw new Error('combat screen kept reloading');
}

async function startMission(page, missionId, flags = {}) {
  await page.evaluate(([m, flags]) => {
    const { store, app } = window.__iv;
    store.set({ ...store.save, activeEncounter: null, flags: { ...store.save.flags, ...flags } });
    app.reset('combat', { missionId: m });
  }, [missionId, flags]);
  await page.waitForFunction(() => window.__cb && document.querySelector('.board .cell'), null, { timeout: 10000 });
  await page.waitForTimeout(800);
}

/** Best clearing move via the core preview, as client coordinates for a mouse drag. */
async function findMove(page) {
  return page.evaluate(() => {
    const cb = window.__cb; if (!cb || cb.busy || cb.dragging) return null; const s = cb.state;
    if (s.phase !== 'placement') return null;
    let best = null;
    s.tray.forEach((pc, i) => { if (!pc) return; for (const a of cb.anchorsForSlot(s, i)) { const pv = cb.previewPlacement(s, cb.ctx, i, a); const sc = pv.clearedCells.length * 10 + pv.strikeGain - a / 64; if (!best || sc > best.sc) best = { slot: i, a, sc }; } });
    if (!best) return null;
    const pc = s.tray[best.slot];
    let rows = 1, cols = 1; for (const [r, c] of pc.cells) { rows = Math.max(rows, r + 1); cols = Math.max(cols, c + 1); }
    const sr = document.querySelector(`.slot[data-slot="${best.slot}"] .piece`).getBoundingClientRect();
    const cr = document.querySelectorAll('.board .cell')[best.a].getBoundingClientRect();
    return { from: [sr.left + sr.width / (2 * cols), sr.top + sr.height / (2 * rows)], to: [cr.left + cr.width / 2, cr.top + cr.height / 2] };
  });
}

async function toTiming(page) {
  // a fully guarded response skips the guard prompt, so the next prompt can be a whole tray away
  for (let k = 0; k < 32; k++) {
    const t = await page.evaluate(() => (window.__cb && window.__cb.timing ? window.__cb.timing() : 'gone'));
    if (t === 'gone') return null;
    if (t) return t;
    const mv = await findMove(page);
    if (!mv) { await page.waitForTimeout(250); continue; }
    await page.mouse.move(mv.from[0], mv.from[1]); await page.mouse.down();
    await page.mouse.move((mv.from[0] + mv.to[0]) / 2, (mv.from[1] + mv.to[1]) / 2, { steps: 4 });
    await page.mouse.move(mv.to[0], mv.to[1], { steps: 4 });
    await page.mouse.up();
    await page.waitForTimeout(350);
  }
  return null;
}

/** Stem centre vs the scored position, read in the same frame. */
const measureStem = (page) => page.evaluate(() => new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(() => {
  const v = window.__cb && window.__cb.timing();
  if (!v) return res(null);
  const tr = document.querySelector('.timing-panel .ttrack');
  const stem = document.querySelector('.timing-panel .tcursor .stem').getBoundingClientRect();
  const r = tr.getBoundingClientRect();
  const expected = r.left + tr.clientLeft + v.cursor * tr.clientWidth;
  const good = document.querySelector('.timing-panel .tband.good').getBoundingClientRect();
  const goodExpected = r.left + tr.clientLeft + v.good[0] * tr.clientWidth;
  res({ stage: v.stage, cursor: v.cursor, stemX: stem.left + stem.width / 2, expected, delta: stem.left + stem.width / 2 - expected, bandDelta: good.left - goodExpected });
}))));

/** Floating effects that overlap the active timing target (scale or button). */
const fxCover = (page) => page.evaluate(() => {
  const tgt = ['.timing-panel .tscale', '.timing-panel .tbtn'].map((q) => document.querySelector(q)).filter(Boolean).map((e) => e.getBoundingClientRect());
  const out = [];
  for (const e of document.querySelectorAll('.fx-layer .ftext, .fx-layer .fnum, .fx-layer .fxs, .piece.floating, .gain-badge')) {
    const cs = getComputedStyle(e);
    if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0 || !e.getClientRects().length) continue;
    if (e.classList.contains('screen-flash')) continue;
    const r = e.getBoundingClientRect();
    for (const t of tgt) if (r.right > t.left && r.left < t.right && r.bottom > t.top && r.top < t.bottom) out.push({ cls: e.className, text: (e.textContent || '').slice(0, 30) });
  }
  return out;
});

/** Tap the timing button once the sweep reaches `ms` (pointerdown on the button, like a finger). */
const tapAt = (page, ms) => page.evaluate((ms) => new Promise((res) => {
  const loop = () => {
    const v = window.__cb && window.__cb.timing();
    if (!v) return res(false);
    if (v.stage === 'sweep' && v.hold === null && v.cursor * 900 >= ms) {
      document.querySelector('.timing-panel .tbtn').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 7, pointerType: 'touch' }));
      return res(true);
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}), ms);

const bounds = (page) => page.evaluate(() => {
  const vis = (e) => e && e.getClientRects().length && getComputedStyle(e).display !== 'none' && getComputedStyle(e).visibility !== 'hidden';
  const rect = (e) => { const r = e.getBoundingClientRect(); return { t: Math.round(r.top), b: Math.round(r.bottom), l: Math.round(r.left), r: Math.round(r.right) }; };
  const out = [];
  const W = innerWidth, H = innerHeight;
  const check = (e, name) => { if (!vis(e)) return; const r = rect(e); if (r.t < 0 || r.l < 0 || r.b > H || r.r > W) out.push({ name, ...r }); };
  const scr = document.querySelector('.combat-screen');
  if (!scr || !window.__cb) return null; // the dev server reloaded the page: the caller starts the fight again
  for (const b of scr.querySelectorAll('button')) check(b, (b.getAttribute('aria-label') || b.textContent).trim().slice(0, 30));
  for (const sel of ['.board', '.cb-tray', '.cb-foot', '.cb-top', '.cb-arena', '.cb-bank']) check(scr.querySelector(sel), sel);
  const truncated = [...scr.querySelectorAll('*')].filter((e) => vis(e) && e.children.length === 0 && e.textContent.trim() && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflow !== 'visible').map((e) => e.textContent.trim().slice(0, 40));
  let coachOverlap = 0;
  const coach = scr.querySelector('.coach.show');
  if (coach) { const c = coach.getBoundingClientRect(), b = scr.querySelector('.board').getBoundingClientRect(); if (c.right > b.left && c.left < b.right) coachOverlap = Math.max(0, Math.round(Math.min(c.bottom, b.bottom) - Math.max(c.top, b.top))); }
  return { offscreen: out, truncated, coachOverlap };
});

(async () => {
  const browser = await chromium.launch();
  for (const vp of VPS) {
    console.log(`${vp.width}x${vp.height}`);
    const ctx = await browser.newContext({ viewport: vp, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    let loads = 0;
    page.on('load', () => { loads++; if (loads > 1) console.log('  (page reloaded)'); });
    await page.goto(BASE);
    await page.waitForFunction(() => window.__iv && window.__iv.app, null, { timeout: 15000 });

    // ---- tutorial coach + placement layout (fresh flags: the coach is showing)
    let b = await startAndMeasure(page, 'c1m1');
    await page.screenshot({ path: path.join(OUT, `${vp.width}x${vp.height}_coach.png`) });
    if (b.coachOverlap > 0) fail(vp, 'coach-overlap', { px: b.coachOverlap });

    // ---- placement + timing layout on a normal mission
    b = await startAndMeasure(page, 'c1m3', { 'tut:strike': true, 'tut:defense': true });
    await page.screenshot({ path: path.join(OUT, `${vp.width}x${vp.height}_placement.png`) });
    for (const o of b.offscreen) fail(vp, 'offscreen', { state: 'placement', ...o });
    for (const t of b.truncated) fail(vp, 'truncated', { state: 'placement', text: t });

    // ---- invalid ghost: broken outline + cross (drag a piece over an occupied spot and hold)
    const inv = await page.evaluate(() => {
      const cb = window.__cb; if (!cb || !document.querySelector(".combat-screen")) return null; const s = cb.state;
      for (let slot = 0; slot < 3; slot++) {
        const pc = s.tray[slot]; if (!pc) continue; const ok = new Set(cb.anchorsForSlot(s, slot));
        let rows = 1, cols = 1; for (const [r, c] of pc.cells) { rows = Math.max(rows, r + 1); cols = Math.max(cols, c + 1); }
        for (let r = 0; r + rows <= 8; r++) for (let c = 0; c + cols <= 8; c++) {
          const i = r * 8 + c;
          if (ok.has(i) || !pc.cells.some(([dr, dc]) => s.board[(r + dr) * 8 + c + dc])) continue;
          // the drag magnet snaps to a legal anchor within ~1 cell: pick a spot with none nearby so the invalid ghost really shows
          if ([...ok].some((a) => Math.abs(Math.floor(a / 8) - r) <= 1 && Math.abs((a % 8) - c) <= 1)) continue;
          const sr = document.querySelector(`.slot[data-slot="${slot}"] .piece`).getBoundingClientRect();
          const cr = document.querySelectorAll('.board .cell')[i].getBoundingClientRect();
          return { from: [sr.left + sr.width / (2 * cols), sr.top + sr.height / (2 * rows)], to: [cr.left + cr.width / 2, cr.top + cr.height / 2] };
        }
      }
      return null;
    });
    if (inv) {
      await page.mouse.move(inv.from[0], inv.from[1]); await page.mouse.down();
      await page.mouse.move(inv.to[0], inv.to[1], { steps: 5 });
      await page.waitForTimeout(80);
      const g = await page.evaluate(() => {
        const bad = [...document.querySelectorAll('.board-ghost .ghost.bad')].filter((e) => e.style.display !== 'none');
        const dashed = bad.length > 0 && bad.every((e) => getComputedStyle(e).borderTopStyle === 'dashed');
        const x = document.querySelector('.board-ghost .ghost-x');
        const cross = !!x && x.style.display !== 'none';
        const floatX = !!document.querySelector('.piece.floating.invalid');
        return { cells: bad.length, dashed, cross, floatX };
      });
      await page.screenshot({ path: path.join(OUT, `${vp.width}x${vp.height}_ghost_invalid.png`) });
      await page.mouse.up();
      await page.waitForTimeout(250);
      if (!g.cells || !g.dashed || !g.cross || !g.floatX) fail(vp, 'ghost-invalid', g);
    }

    // ---- timing cursor: cue position and frozen positions after taps at several sweep times
    let checked = 0;
    for (const ms of TAPS_MS) {
      let v = await toTiming(page);
      // the dev server may full-reload the page when source files change: start the fight again
      for (let retry = 0; !v && retry < 3; retry++) {
        await page.waitForFunction(() => window.__iv && window.__iv.app, null, { timeout: 15000 });
        await startMission(page, 'c1m3', { 'tut:strike': true, 'tut:defense': true });
        v = await toTiming(page);
      }
      if (!v) { fail(vp, 'cursor-offset', { error: 'no timing prompt reached', ms }); break; }
      await page.waitForFunction(() => { const v = window.__cb && window.__cb.timing(); return v && v.stage === 'cue'; }, null, { timeout: 4000 }).catch(() => {});
      if (checked === 0) {
        b = (await bounds(page)) ?? { offscreen: [], truncated: [], coachOverlap: 0 };
        await page.screenshot({ path: path.join(OUT, `${vp.width}x${vp.height}_timing.png`) });
        for (const c of await fxCover(page)) fail(vp, 'fx-cover', c);
        for (const o of b.offscreen) fail(vp, 'offscreen', { state: 'timing', ...o });
        const m0 = await measureStem(page);
        if (m0 && m0.stage === 'cue') {
          console.log(`  cue: stem ${m0.stemX.toFixed(2)} expected ${m0.expected.toFixed(2)} Δ ${m0.delta.toFixed(2)}`);
          if (Math.abs(m0.delta) > 1) fail(vp, 'cursor-offset', { at: 'cue', delta: +m0.delta.toFixed(2) });
          if (Math.abs(m0.bandDelta) > 1) fail(vp, 'cursor-offset', { at: 'good band edge', delta: +m0.bandDelta.toFixed(2) });
        }
      }
      await tapAt(page, ms);
      for (const c of await fxCover(page)) fail(vp, 'fx-cover', { after: `tap@${ms}`, ...c });
      const m = await measureStem(page);
      if (m && (m.stage === 'result' || m.stage === 'done')) {
        console.log(`  tap@${ms}: stem ${m.stemX.toFixed(2)} expected ${m.expected.toFixed(2)} Δ ${m.delta.toFixed(2)}`);
        if (Math.abs(m.delta) > 1) fail(vp, 'cursor-offset', { at: `tap@${ms}`, delta: +m.delta.toFixed(2) });
        checked++;
      }
      await page.waitForFunction(() => !window.__cb || !window.__cb.timing(), null, { timeout: 10000 }).catch(() => {});
      await page.waitForTimeout(300);
    }
    if (!checked) fail(vp, 'cursor-offset', { error: 'no frozen cursor measured' });
    if (errors.length) fail(vp, 'page-error', errors);
    await ctx.close();
  }
  await browser.close();
  console.log(failures.length ? `\n${failures.length} failure(s)` : '\nall combat checks passed');
  console.log(`screenshots: ${OUT}`);
  process.exit(failures.length ? 1 : 0);
})();
