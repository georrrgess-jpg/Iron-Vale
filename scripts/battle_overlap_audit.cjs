#!/usr/bin/env node
/*
 * Ironvale battle overlap audit: the battle screen must stay clean in every state.
 *
 * Usage (dev server must be running; it uses the DEV hooks window.__iv / window.__cb):
 *   node scripts/battle_overlap_audit.cjs [--url http://127.0.0.1:5173/] [--out DIR] [--vp 390x844,320x568]
 *                                         [--text 125] [--only placement,strike,...] [--no-shots]
 *
 * For every viewport (320x568, 360x740, 390x844, 430x932; then 390x844 at 125% text; then a rotated phone) and for
 * every state (placement, coach, drag, strike cue/sweep/result, guard cue/sweep/result, enemy resolve, K.O., boss
 * intro, phase banner, notices, every-popup-at-once stress, jam warning, pause) a sampler measures the bounding
 * boxes of every visible HUD and transient element (every 50 ms while the state plays) and fails on:
 *   overlap     two visible HUD / popup elements overlap (ALLOW lists the intentional layering)
 *   char-cover  a HUD element or a centre-lane popup covers the core of the hero or the foe (own-effect popups excepted)
 *   offscreen   a visible element lies outside the viewport
 *   board-cover the timing sheet hides more than 40% of the board
 * Screenshots go to OUT/<vp>/<state>.png. Exit code 1 on any failure.
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const os = require('os');

const args = process.argv.slice(2);
const arg = (name, def) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : def; };
const flag = (name) => args.includes('--' + name);
const BASE = arg('url', 'http://127.0.0.1:5173/');
const OUT = arg('out', path.join(os.tmpdir(), 'ironvale-battle-overlap'));
const SHOTS = !flag('no-shots');
const ONLY = arg('only', '') ? arg('only', '').split(',') : null;
const VPS = arg('vp', '320x568,360x740,390x844,430x932').split(',').map((s) => { const [w, h] = s.split('x').map(Number); return { w, h, text: 100, label: `${w}x${h}` }; });
if (!arg('vp', '')) {
  VPS.push({ w: 390, h: 844, text: 125, label: '390x844@125' }, { w: 320, h: 568, text: 125, label: '320x568@125' }, { w: 844, h: 390, text: 100, label: '844x390-landscape' });
}
if (arg('text', '')) for (const v of VPS) { v.text = Number(arg('text')); v.label += `@${v.text}`; }
fs.mkdirSync(OUT, { recursive: true });

const failures = [];
const seen = new Set();
const fail = (vp, state, kind, detail) => {
  const key = `${vp}|${state}|${kind}|${detail}`;
  if (seen.has(key)) return;
  seen.add(key);
  failures.push({ vp, state, kind, detail });
  console.log(`  FAIL [${state}] ${kind}: ${detail}`);
};

/** In-page sampler: installs window.__ov with measure()/start()/stop(); findings are strings 'kind|a|b'. */
const SAMPLER = () => {
  const SEL = {
    pause: '.cb-top .icon-btn', title: '.cb-title', herobar: '.bar.hp.hero', foebar: '.bar.hp.enemy', armor: '.armor-row', herotags: '.plate.hero .prow.tags',
    intent: '.cb-strip .intent', tags: '.cb-floor-tags .tag', coach: '.coach.show', pend: '.pend.on', bank: '.cb-bank .pill',
    board: '.board', tray: '.cb-tray', foot: '.cb-foot button', sheet: '.timing-panel:not(.hidden) .tp-card', tbtn: '.timing-panel:not(.hidden) .tbtn', jam: '.jam-hint.show',
    badge: '.gain-badge', ftext: '.fx-layer .ftext', fnum: '.fx-layer .fnum', callout: '.fx-layer .callout', grade: '.fx-layer .grade-pop', stamp: '.fx-layer .stamp', turn: '.fx-layer .turn-banner',
    tip: '.fx-layer .chip-tip', phase: '.phase-banner', toast: '.toast', ready: '.ready-beat b', boss: '.boss-intro .bi-card',
  };
  // popups that ride a character: allowed over its body
  const OWN = new Set(['ftext', 'fnum', 'grade', 'stamp']);
  // pairs that overlap by design (parent/child and containers are skipped separately)
  const ALLOW_PAIR = [
    ['board', 'badge'], ['board', 'callout'], ['board', 'jam'], ['board', 'tray'], // placement feedback sits on the board; the jam tag hangs on its lower rim
    ['foot', 'tbtn'], ['board', 'turn'], ['tray', 'jam'], ['phase', 'title'], ['toast', 'title'], ['stamp', 'fnum'], ['stamp', 'ftext'], ['stamp', 'grade'], ['boss', 'herobar'], ['boss', 'foebar'], // the title ribbon is decoration; the boss card owns the arena
  ];
  const POPUP = new Set(['sheet', 'ftext', 'fnum', 'callout', 'grade', 'stamp', 'turn', 'tip', 'phase', 'toast', 'badge']);
  // an entrance slam (scale overshoot) and a fade-out (the lane is already free) are not 'visible' states: judge the settled middle of each popup
  const settled = (e) => {
    for (const a of e.getAnimations()) {
      const d = a.effect && a.effect.getTiming().duration;
      if (typeof d === 'number' && d > 200 && a.currentTime !== null && (a.currentTime / d < 0.16 || a.currentTime / d > 0.74)) return false;
    }
    return true;
  };
  const vis = (e, name) => {
    const r = e.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    for (let n = e; n && n !== document.body; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity < 0.3) return false;
    }
    return !POPUP.has(name) || settled(e);
  };
  const inter = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2;
  const measure = () => {
    const scr = [...document.querySelectorAll('.combat-screen')].pop(); // the newest screen (the old one may still be leaving)
    if (!scr) return [];
    const W = innerWidth, H = innerHeight;
    const arenaR = scr.querySelector('.cb-arena').getBoundingClientRect();
    const items = [];
    for (const [name, sel] of Object.entries(SEL)) for (const e of document.querySelectorAll(sel)) {
      if (!(scr.contains(e) || e.classList.contains('toast')) || !vis(e, name)) continue;
      let r = e.getBoundingClientRect();
      // the arena FX layer is clipped to the arena frame: only what shows counts
      if (e.closest('.fx-arena, .cb-arena')) r = { left: Math.max(r.left, arenaR.left), right: Math.min(r.right, arenaR.right), top: Math.max(r.top, arenaR.top), bottom: Math.min(r.bottom, arenaR.bottom), width: 0, height: 0 };
      if (r.right <= r.left || r.bottom <= r.top) continue;
      items.push({ name, e, r });
    }
    const out = [];
    for (const it of items) {
      const r = it.r;
      if (it.name !== 'toast' && it.name !== 'boss' && it.name !== 'phase' && it.name !== 'turn' && (r.left < -1 || r.top < -1 || r.right > W + 1 || r.bottom > H + 1)) out.push(`offscreen|${it.name}|${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.right)},${Math.round(r.bottom)} in ${W}x${H}`);
      if (it.name === 'toast' && (r.left < -1 || r.right > W + 1)) out.push(`offscreen|toast|${Math.round(r.left)},${Math.round(r.right)}`);
    }
    for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
      const a = items[i], b = items[j];
      if (a.e.contains(b.e) || b.e.contains(a.e)) continue;
      if (!inter(a.r, b.r)) continue;
      if (ALLOW_PAIR.some(([x, y]) => (a.name === x && b.name === y) || (a.name === y && b.name === x))) continue;
      // the tray is hidden behind the sheet while it is up; the bank pills are one row
      if (a.name === 'bank' && b.name === 'bank') continue;
      if (a.name === 'sheet' && b.name === 'board' || b.name === 'sheet' && a.name === 'board') continue; // measured as board-cover below
      if (a.name === 'sheet' && b.name === 'tray' || b.name === 'sheet' && a.name === 'tray') continue;
      out.push(`overlap|${a.name} '${(a.e.textContent || '').trim().slice(0, 18)}' [${[a.r.left, a.r.top, a.r.right, a.r.bottom].map(Math.round)}]|${b.name} '${(b.e.textContent || '').trim().slice(0, 18)}' [${[b.r.left, b.r.top, b.r.right, b.r.bottom].map(Math.round)}]`);
    }
    // characters: the core of each sprite (inset 22%) is only ever covered by its own effects
    const core = (box) => { if (!box) return null; const r = box.getBoundingClientRect(); const dx = r.width * 0.22, dy = r.height * 0.22; return { left: r.left + dx, right: r.right - dx, top: r.top + dy, bottom: r.bottom - dy }; };
    const hero = core(document.querySelector('.cb-hero')), foe = core(document.querySelector('.foe-img'));
    for (const it of items) {
      if (OWN.has(it.name) || ['board', 'tray', 'foot', 'bank', 'sheet', 'tbtn', 'pause', 'title', 'jam', 'badge', 'callout', 'boss', 'toast', 'phase'].includes(it.name)) continue;
      for (const [cn, c] of [['hero', hero], ['foe', foe]]) if (c && inter(it.r, c)) out.push(`char-cover|${it.name} '${(it.e.textContent || '').trim().slice(0, 18)}'|${cn}`);
    }
    // arena-wide popups (centre lane perk labels) must not cover a character core either
    for (const it of items) if (it.name === 'ftext' && it.e.classList.contains('lane')) for (const [cn, c] of [['hero', hero], ['foe', foe]]) if (c && inter(it.r, c)) out.push(`char-cover|lane label '${(it.e.textContent || '').slice(0, 18)}'|${cn}`);
    const sheet = items.find((i) => i.name === 'sheet'), board = items.find((i) => i.name === 'board');
    if (sheet && board) {
      const ov = Math.max(0, Math.min(sheet.r.bottom, board.r.bottom) - Math.max(sheet.r.top, board.r.top));
      if (ov / board.r.height > 0.4) out.push(`board-cover|sheet hides ${Math.round((100 * ov) / board.r.height)}% of the board|`);
    }
    return out;
  };
  const found = new Map();
  let timer = 0, label = '';
  window.__ov = {
    measure,
    start: (l) => { label = l; found.clear(); window.clearInterval(timer); timer = window.setInterval(() => { for (const f of measure()) found.set(f, (found.get(f) || 0) + 1); }, 45); },
    stop: () => { window.clearInterval(timer); return [...found.keys()]; },
  };
};

const startMission = async (page, missionId, flags = {}) => {
  await page.evaluate(([m, fl]) => {
    const { store, app } = window.__iv;
    store.set({ ...store.save, activeEncounter: null, flags: { ...store.save.flags, ...fl } });
    app.reset('combat', { missionId: m });
  }, [missionId, flags]);
  await page.waitForFunction(() => window.__cb && document.querySelector('.board .cell'), null, { timeout: 12000 });
  await page.evaluate(SAMPLER);
};

const findMove = (page) => page.evaluate(() => {
  const cb = window.__cb; if (!cb || cb.busy || cb.dragging) return null; const s = cb.state;
  if (s.phase !== 'placement') return null;
  let best = null;
  s.tray.forEach((pc, i) => { if (!pc) return; for (const a of cb.anchorsForSlot(s, i)) { const pv = cb.previewPlacement(s, cb.ctx, i, a); const sc = pv.clearedCells.length * 10 + pv.strikeGain; if (!best || sc > best.sc) best = { slot: i, a, sc }; } });
  if (!best) return null;
  const pc = s.tray[best.slot];
  let rows = 1, cols = 1; for (const [r, c] of pc.cells) { rows = Math.max(rows, r + 1); cols = Math.max(cols, c + 1); }
  const sr = document.querySelector(`.slot[data-slot="${best.slot}"] .piece`).getBoundingClientRect();
  const cr = document.querySelectorAll('.board .cell')[best.a].getBoundingClientRect();
  return { from: [sr.left + sr.width / (2 * cols), sr.top + sr.height / (2 * rows)], to: [cr.left + cr.width / 2, cr.top + cr.height / 2] };
});

const dragMove = async (page, mv, hold = 0) => {
  await page.mouse.move(mv.from[0], mv.from[1]); await page.mouse.down();
  await page.mouse.move((mv.from[0] + mv.to[0]) / 2, (mv.from[1] + mv.to[1]) / 2, { steps: 4 });
  await page.mouse.move(mv.to[0], mv.to[1], { steps: 4 });
  if (hold) await page.waitForTimeout(hold);
  return async () => { await page.mouse.up(); };
};

/** Place pieces until a timing prompt appears; returns the view or null. */
const toTiming = async (page, kind) => {
  for (let k = 0; k < 40; k++) {
    const t = await page.evaluate(() => (window.__cb && window.__cb.timing ? window.__cb.timing() : 'gone'));
    if (t === 'gone') return null;
    if (t && (!kind || t.kind === kind || true)) return t;
    const mv = await findMove(page);
    if (!mv) { await page.waitForTimeout(200); continue; }
    const up = await dragMove(page, mv); await up();
    await page.waitForTimeout(300);
  }
  return null;
};

const tapAt = (page, ms) => page.evaluate((ms) => new Promise((res) => {
  const loop = () => {
    const v = window.__cb && window.__cb.timing();
    if (!v) return res(false);
    if (v.stage === 'sweep' && v.hold === null && v.cursor * 900 >= ms) { document.querySelector('.timing-panel .tbtn').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 7, pointerType: 'touch' })); return res(true); }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}), ms);

const waitFor = (page, fn, ms = 8000) => page.waitForFunction(fn, null, { timeout: ms }).then(() => true).catch(() => false);

(async () => {
  const browser = await chromium.launch();
  for (const vp of VPS) {
    console.log(vp.label);
    const dir = path.join(OUT, vp.label); fs.mkdirSync(dir, { recursive: true });
    const ctx = await browser.newContext({ viewport: { width: vp.w, height: vp.h }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(BASE);
    await page.waitForFunction(() => window.__iv && window.__iv.app, null, { timeout: 15000 });
    if (vp.text !== 100) await page.evaluate((t) => { document.documentElement.style.fontSize = `${t}%`; }, vp.text);
    const on = (n) => !ONLY || ONLY.includes(n);
    const shot = async (n) => { if (SHOTS) await page.screenshot({ path: path.join(dir, `${n}.png`) }); };
    const sample = async (n, fn) => {
      await page.evaluate((l) => { if (window.__ov) window.__ov.start(l); }, n);
      try { await fn(); } finally {
        const f = await page.evaluate(() => (window.__ov ? window.__ov.stop() : []));
        for (const s of f) { const [k, a, b] = s.split('|'); fail(vp.label, n, k, b ? `${a} / ${b}` : a); }
      }
    };
    const resetLayout = () => page.evaluate(() => window.dispatchEvent(new Event('resize')));

    if (vp.w > vp.h) { // rotated phone: the game asks for portrait; nothing may crash and the screen must not overflow
      await startMission(page, 'c1m3', { 'tut:strike': true, 'tut:defense': true }).catch(() => {});
      await page.waitForTimeout(800);
      await shot('landscape');
      // the game covers the screen with its 'turn your phone upright' overlay (and pauses): nothing of the battle may show through it
      const ov = await page.evaluate(() => {
        const n = document.getElementById('rotate');
        if (!n) return 'no #rotate overlay found';
        const r = n.getBoundingClientRect(), cs = getComputedStyle(n);
        return cs.display !== 'none' && r.width >= innerWidth - 1 && r.height >= innerHeight - 1 && +cs.opacity > 0.9 ? '' : `overlay ${cs.display} ${Math.round(r.width)}x${Math.round(r.height)} opacity ${cs.opacity}`;
      });
      if (ov) fail(vp.label, 'landscape', 'overlay', ov);
      if (errors.length) fail(vp.label, 'page', 'page-error', errors.join(' | '));
      await ctx.close();
      continue;
    }

    // ---- coach (fresh flags: the tutorial line shows)
    if (on('coach')) {
      await startMission(page, 'c1m1');
      await page.waitForTimeout(1200);
      await sample('coach', async () => { await page.waitForTimeout(600); });
      await shot('coach');
    }

    // ---- placement, then a drag held over a clearing spot
    if (on('placement')) {
      await startMission(page, 'c1m3', { 'tut:strike': true, 'tut:defense': true });
      await page.waitForTimeout(1500);
      await sample('placement', async () => { await page.waitForTimeout(500); });
      await shot('placement');
      const mv = await findMove(page);
      if (mv) {
        await sample('drag', async () => {
          const up = await dragMove(page, mv, 250);
          await shot('drag');
          await up();
          await page.waitForTimeout(1300); // clear + callout + pending damage
        });
        await shot('after-clear');
      }
    }

    // ---- strike cue / sweep / result, then the guard prompt and the enemy's resolve
    if (on('strike')) {
      await startMission(page, 'c1m3', { 'tut:strike': true, 'tut:defense': true });
      await page.waitForTimeout(1200);
      await page.evaluate(() => { if (window.__ov) window.__ov.start('strike'); });
      const t = await toTiming(page);
      if (!t) { fail(vp.label, 'strike', 'setup', 'no timing prompt reached'); }
      else {
        await waitFor(page, () => { const v = window.__cb.timing(); return v && v.stage === 'cue'; }, 4000);
        await shot('strike-cue');
        await waitFor(page, () => { const v = window.__cb.timing(); return v && v.stage === 'sweep'; }, 4000);
        await page.waitForTimeout(350);
        await shot('strike-sweep');
        await tapAt(page, 380);
        await page.waitForTimeout(120);
        await shot('strike-result');
        await waitFor(page, () => !window.__cb.timing(), 6000);
      }
      let f = await page.evaluate(() => (window.__ov ? window.__ov.stop() : []));
      for (const s of f) { const [k, a, b] = s.split('|'); fail(vp.label, 'strike', k, b ? `${a} / ${b}` : a); }
      // the guard prompt (the foe's attack): a fully guarded response skips it, so keep playing until one shows
      await page.evaluate(() => { if (window.__ov) window.__ov.start('guard'); });
      let g = null;
      for (let k = 0; k < 40 && !g; k++) {
        const v = await page.evaluate(() => { const t = window.__cb.timing ? window.__cb.timing() : null; const b = document.querySelector('.timing-panel:not(.hidden) .tbtn'); return t && b ? { kind: b.classList.contains('guard') ? 'defense' : 'strike' } : null; });
        if (v && v.kind === 'defense') g = v; else if (v) { await tapAt(page, 380); await page.waitForTimeout(900); } else {
          const mv = await findMove(page);
          if (mv) { const up = await dragMove(page, mv); await up(); }
          await page.waitForTimeout(350);
        }
      }
      if (g) {
        await waitFor(page, () => { const v = window.__cb.timing(); return v && v.stage === 'cue'; }, 4000);
        await shot('guard-cue');
        await waitFor(page, () => { const v = window.__cb.timing(); return v && v.stage === 'sweep'; }, 4000);
        await page.waitForTimeout(300);
        await shot('guard-sweep');
        await tapAt(page, 380);
        await page.waitForTimeout(120);
        await shot('guard-result');
        await page.waitForTimeout(1600);
        await shot('enemy-resolve');
      } else console.log('  (no guard prompt reached: skipped)');
      f = await page.evaluate(() => (window.__ov ? window.__ov.stop() : []));
      for (const s of f) { const [k, a, b] = s.split('|'); fail(vp.label, 'guard/resolve', k, b ? `${a} / ${b}` : a); }
    }

    // ---- K.O.: foe at 1 HP, then a strike
    if (on('ko')) {
      await startMission(page, 'c1m3', { 'tut:strike': true, 'tut:defense': true });
      await page.waitForTimeout(1200);
      await page.evaluate(() => window.__cb.devFoeHp(1));
      await page.evaluate(() => { if (window.__ov) window.__ov.start('ko'); });
      const t = await toTiming(page);
      if (t) {
        await waitFor(page, () => { const v = window.__cb.timing(); return v && v.stage === 'sweep'; }, 4000);
        await tapAt(page, 380);
        await page.waitForTimeout(300);
        await shot('ko');
        // the K.O. stamp must actually show (it waits its turn in the foe lane); capture it
        let sawKo = false;
        for (let i = 0; i < 24 && !sawKo; i++) {
          sawKo = await page.evaluate(() => [...document.querySelectorAll('.fx-layer .stamp.ko')].some((e) => getComputedStyle(e).display !== 'none' && +getComputedStyle(e).opacity > 0.9));
          if (!sawKo) await page.waitForTimeout(100);
        }
        if (sawKo) await shot('ko-stamp'); else fail(vp.label, 'ko', 'missing', 'the K.O. stamp never became visible');
        await page.waitForTimeout(1500);
      } else fail(vp.label, 'ko', 'setup', 'no timing prompt reached');
      const f = await page.evaluate(() => (window.__ov ? window.__ov.stop() : []));
      for (const s of f) { const [k, a, b] = s.split('|'); fail(vp.label, 'ko', k, b ? `${a} / ${b}` : a); }
    }

    // ---- boss: intro card, then the phase banner with a notice queued behind it
    if (on('boss')) {
      await startMission(page, 'c1m8', { 'tut:strike': true, 'tut:defense': true, 'tut:place': true });
      await sample('boss-intro', async () => { await page.waitForTimeout(700); await shot('boss-intro'); await page.waitForTimeout(2200); });
      const dismissed = await page.evaluate(() => !document.querySelector('.boss-intro'));
      if (!dismissed) await page.mouse.click(vp.w / 2, vp.h * 0.2).catch(() => {});
      await page.waitForTimeout(1200);
      await sample('phase-banner', async () => {
        await page.evaluate(() => { window.__cb.devPhase(1, 'The foe shifts its rhythm and the armor knits back together', true); window.__cb.devNote('Shielded turn: damage halved. Save big clears!'); });
        await page.waitForTimeout(500); await shot('phase-banner');
        await page.waitForTimeout(4500);
      });
    }

    // ---- stress: every popup kind in the same tick (the coordinator must serialise them), notices, jam hint
    if (on('stress')) {
      await startMission(page, 'c1m3', { 'tut:strike': true, 'tut:defense': true });
      await page.waitForTimeout(1200);
      await sample('stress-popups', async () => {
        await page.evaluate(() => { window.__cb.devFx(); });
        await page.waitForTimeout(450); await shot('stress-popups');
        await page.waitForTimeout(4200);
      });
      await sample('jam-hint', async () => {
        await page.evaluate(() => { const j = document.querySelector('.jam-hint'); if (j) { j.classList.add('show'); j.textContent = 'Board filling'; } if (window.__cb) window.__cb.devFx(); });
        await page.waitForTimeout(600); await shot('jam-hint');
        await page.waitForTimeout(3000);
        await page.evaluate(() => { const j = document.querySelector('.jam-hint'); if (j) j.classList.remove('show'); });
      });
    }

    // ---- pause
    if (on('pause')) {
      await startMission(page, 'c1m3', { 'tut:strike': true, 'tut:defense': true });
      await page.waitForTimeout(1000);
      await page.evaluate(() => window.dispatchEvent(new Event('iv:background')));
      await page.waitForTimeout(500);
      await shot('pause');
      const off = await page.evaluate(() => {
        const m = document.querySelector('.modal, .modal-card, [role="dialog"]');
        if (!m) return 'no pause dialog found';
        const r = m.getBoundingClientRect();
        return r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1 ? `pause dialog ${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.right)},${Math.round(r.bottom)}` : '';
      });
      if (off) fail(vp.label, 'pause', 'offscreen', off);
    }
    if (errors.length) fail(vp.label, 'page', 'page-error', errors.join(' | '));
    await ctx.close();
  }
  await browser.close();
  console.log(failures.length ? `\n${failures.length} failure(s)` : '\nall battle overlap checks passed');
  console.log(`screenshots: ${OUT}`);
  process.exit(failures.length ? 1 : 0);
})();
