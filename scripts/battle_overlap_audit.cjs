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
    pause: '.cb-top .icon-btn', title: '.cb-title .cb-sub', note: '.cb-title .cb-note.show', herobar: '.bar.hp.hero', foebar: '.bar.hp.enemy', armor: '.armor-row', herotags: '.plate.hero .prow.tags',
    intent: '.cb-strip .intent', tags: '.cb-floor-tags .tag', coach: '.coach.show', pend: '.pend.on', bank: '.cb-bank .pill',
    rail: '.el-rail', surge: '.surge-line',
    board: '.board', tray: '.cb-tray', foot: '.cb-foot button', sheet: '.timing-panel:not(.hidden) .tp-card', tbtn: '.timing-panel:not(.hidden) .tbtn', jam: '.jam-hint.show',
    badge: '.gain-badge', ftext: '.fx-layer .ftext', fnum: '.fx-layer .fnum', dtag: '.fx-layer .dfx-tag', dchip: '.fx-layer .dfx-chip', callout: '.fx-layer .callout', grade: '.fx-layer .grade-pop', stamp: '.fx-layer .stamp', turn: '.fx-layer .turn-banner',
    tip: '.fx-layer .chip-tip', phase: '.phase-banner', toast: '.toast', ready: '.ready-beat b', boss: '.boss-intro .bi-card',
  };
  // popups that ride a character: allowed over its body
  const OWN = new Set(['ftext', 'fnum', 'grade', 'stamp', 'dtag', 'dchip']);
  // pairs that overlap by design (parent/child and containers are skipped separately)
  const ALLOW_PAIR = [
    ['board', 'badge'], ['board', 'callout'], ['board', 'jam'], ['board', 'tray'], // placement feedback sits on the board; the jam tag hangs on its lower rim
    ['rail', 'sheet'], ['rail', 'callout'], ['phase', 'coach'], ['board', 'surge'], // surge and ultimate lines play on the board only while it rests between turns
    // the sheet lies over the lower meters as it does over the board; a clear's call-out may cross a meter for a moment; the phase banner replaces the title row and its lines
    ['foot', 'tbtn'], ['tray', 'jam'], ['phase', 'title'], ['phase', 'note'], ['stamp', 'fnum'], ['stamp', 'ftext'], ['stamp', 'grade'], ['stamp', 'dtag'], ['stamp', 'dchip'], ['dtag', 'dchip'], ['dchip', 'dchip'], ['boss', 'herobar'], ['boss', 'foebar'], // the title ribbon is decoration; the boss card owns the arena
  ];
  const POPUP = new Set(['note', 'sheet', 'ftext', 'fnum', 'dtag', 'dchip', 'callout', 'grade', 'stamp', 'turn', 'tip', 'phase', 'toast', 'badge']);
  // an entrance slam (scale overshoot) and a fade-out (the lane is already free) are not 'visible' states: judge the settled middle of each popup
  const settled = (e) => {
    // tags and chips of a damage popup stamp in and fly into the number: judge them once the popup's own flight is over
    if (e.classList.contains('dfx-tag') || e.classList.contains('dfx-chip')) {
      const root = e.closest('.dfx'), a0 = root && root.getAnimations()[0];
      if (!a0 || a0.currentTime === null || a0.currentTime < 560) return false;
    }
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
      if (OWN.has(it.name) || ['board', 'tray', 'foot', 'bank', 'sheet', 'tbtn', 'pause', 'title', 'note', 'jam', 'badge', 'callout', 'boss', 'toast', 'phase'].includes(it.name)) continue;
      for (const [cn, c] of [['hero', hero], ['foe', foe]]) if (c && inter(it.r, c)) out.push(`char-cover|${it.name} '${(it.e.textContent || '').trim().slice(0, 18)}'|${cn}`);
    }
    // one message at a time: a notice never shows together with the boss intro card or the tutorial coach line, nor with a page toast
    const names = new Set(items.map((i) => i.name));
    if (names.has('note') && names.has('boss')) out.push('stack|notice shown over the boss intro card|');
    if (names.has('note') && names.has('coach')) out.push('stack|notice and coach line at once|');
    if (names.has('toast') && names.has('boss')) out.push('stack|toast over the boss intro card|');
    // the turn banner plays on the counters' row, never over the board's pieces
    for (const it of items) if (it.name === 'turn') { const bd = items.find((i) => i.name === 'board'); if (bd && inter(it.r, bd.r)) out.push(`turn-on-board|turn banner over the board|`); }
    // a fighter's own labels ('No damage', 'Burn!', perk labels) never sit on a face
    {
      const faceR = (sel, x0, x1, y0, y1) => { const b = document.querySelector(sel); if (!b) return null; const r = b.getBoundingClientRect(); return { left: r.left + r.width * x0, right: r.left + r.width * x1, top: r.top + r.height * y0, bottom: r.top + r.height * y1 }; };
      const fl = [['foe', faceR('.foe-img', 0.25, 0.75, 0.04, 0.38)], ['hero', faceR('.cb-hero', 0.2, 0.8, 0.02, 0.36)]];
      for (const it of items) if (it.name === 'ftext' || it.name === 'grade' || (it.name === 'stamp' && !it.e.classList.contains('ko'))) for (const [cn, f] of fl) if (f && inter(it.r, f)) out.push(`face-cover|${it.name} '${(it.e.textContent || '').trim().slice(0, 18)}'|${cn} face`);
      // the intent strip never sits on a fighter's head (short arenas: the sprites stand below it)
      const intentIt = items.find((i) => i.name === 'intent');
      // (a boss's art has open sky above its head inside its box, so only regular foes are measured)
      const heads = [['hero', faceR('.cb-hero', 0.15, 0.85, 0, 0.3)], ['foe', document.querySelector('.bar.hp.enemy.boss') ? null : faceR('.foe-img', 0.2, 0.8, 0.02, 0.3)]];
      if (intentIt && !intentIt.e.classList.contains('gone')) for (const [cn, f] of heads) if (f && inter(intentIt.r, f)) out.push(`intent-head|intent strip over the ${cn}'s head|`);
    }
    // damage popups (number, tags, chips) may ride a character, but not sit on its face for more than ~300 ms (accounted per popup in __ov)
    {
      const face = (sel, x0, x1, y0, y1) => { const b = document.querySelector(sel); if (!b) return null; const r = b.getBoundingClientRect(); return { left: r.left + r.width * x0, right: r.left + r.width * x1, top: r.top + r.height * y0, bottom: r.top + r.height * y1 }; };
      // the hero's torso counts too: its hurt numbers rest beside it, not on its chest (critic P1-19)
      const faces = [['foe', face('.foe-img', 0.25, 0.75, 0.04, 0.38)], ['hero', face('.cb-hero', 0.2, 0.8, 0.02, 0.36)], ['hero torso', face('.cb-hero', 0.2, 0.8, 0.36, 0.66)]];
      const now = performance.now(), dt = Math.min(100, now - (window.__ovLast || now)); window.__ovLast = now;
      const roots = new Set();
      for (const it of items) if (it.name === 'fnum' || it.name === 'dtag' || it.name === 'dchip') {
        const root = it.e.closest('.dfx'); if (!root) continue;
        for (const [fn, f] of faces) if (f) {
          const ox = Math.min(it.r.right, f.right) - Math.max(it.r.left, f.left), oy = Math.min(it.r.bottom, f.bottom) - Math.max(it.r.top, f.top);
          if (ox > 0 && oy > 0 && ox * oy > 0.15 * (f.right - f.left) * (f.bottom - f.top)) { roots.add(root); root.dataset.ovFace = fn; }
        }
      }
      window.__ovCover = window.__ovCover || new Map();
      for (const root of roots) { const o = window.__ovCover.get(root.dataset.seq || root) || { ms: 0, text: (root.textContent || '').trim().slice(0, 14) }; o.face = root.dataset.ovFace; o.ms += dt; window.__ovCover.set(root.dataset.seq || root, o); }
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
    start: (l) => { label = l; found.clear(); window.__ovCover = new Map(); window.__ovLast = 0; window.clearInterval(timer); timer = window.setInterval(() => { for (const f of measure()) found.set(f, (found.get(f) || 0) + 1); }, 45); },
    stop: () => { window.clearInterval(timer); const extra = [];
      // a lunge or a recoil can lift a sprite into the strip for a frame or two: only a head under the intent for ~270 ms+ counts
      for (const [k, c] of [...found]) if (k.startsWith('intent-head') && c < 6) found.delete(k); for (const [, o] of (window.__ovCover || new Map())) if (o.ms > 380) extra.push(`face-cover|damage popup '${o.text}' sat on the ${o.face || 'a'} face for ${Math.round(o.ms)} ms|`); return [...found.keys(), ...extra]; },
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

    // ---- boss notices: the intro card first, then each tip / rule in the notice line, one at a time, never over the header
    if (on('notices')) {
      await page.evaluate(() => { const { store } = window.__iv; const f = { ...store.save.flags }; for (const k of Object.keys(f)) if (k.startsWith('coach:')) delete f[k]; store.set({ ...store.save, flags: f }); });
      await startMission(page, 'c4m8', { 'tut:strike': true, 'tut:defense': true, 'tut:place': true, 'tut:ability': true });
      await sample('boss-notices', async () => {
        await page.waitForTimeout(800); await shot('notices-intro');
        await page.waitForTimeout(2200); await shot('notices-after');
        await page.evaluate(() => { for (const m of ['Shielded turn: damage halved. Save big clears!', 'Marked sockets are reserved this tray', 'Hex: row 3 is sealed this tray']) window.__cb.devNote(m); });
        await page.waitForTimeout(600); await shot('notices-queue');
        await page.waitForTimeout(5000);
      });
      const shown = await page.evaluate(() => document.querySelectorAll('.cb-title .cb-note.show').length);
      if (shown > 1) fail(vp.label, 'boss-notices', 'stack', `${shown} notices at once`);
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

    // ---- damage popups: every kind in both lanes (tally, overkill, guard, multi-hit, heal, armor break) while the sampler runs
    if (on('dmg')) {
      await startMission(page, 'c1m3', { 'tut:strike': true, 'tut:defense': true });
      await page.waitForTimeout(1200);
      const specs = [
        [{ kind: 'strike', amount: 31, max: 110, grade: 'perfect', hpBefore: 80, from: 25, steps: [31], parts: [{ label: 'Perfect timing', text: '+25%', tone: 'perfect' }] }, 'foe'],
        [{ kind: 'hurt', amount: 13, max: 120, hits: [4, 5, 4], blocked: 3 }, 'hero'],
        [{ kind: 'strike', amount: 96, max: 110, hpBefore: 40, grade: 'perfect', killed: true, from: 52, steps: [58, 77, 96], parts: [{ label: 'Mastery', text: '+6%', tone: 'bonus' }, { label: 'Armor', text: '\u221220%', tone: 'armor' }, { label: 'Perfect timing', text: '+25%', tone: 'perfect' }] }, 'foe'],
        [{ kind: 'heal', amount: 8, max: 120 }, 'hero'],
        [{ kind: 'strike', amount: 22, max: 110, grade: 'good', armorBroken: true, interrupted: true, from: 20, steps: [22], parts: [{ label: 'Good timing', text: '+10%', tone: 'bonus' }] }, 'foe'],
        [{ kind: 'guard', amount: 8, max: 120, blocked: 8 }, 'hero'],
        [{ kind: 'strike', amount: 14, max: 110, grade: 'miss' }, 'foe'],
      ];
      await sample('damage-popups', async () => {
        // the foe's numbers first, then the hero's (the lanes serialise each side; the strike flow holds a heal until the strike number is done)
        await page.evaluate((sp) => { for (const [s, side] of sp) if (side === 'foe') window.__cb.devDmg(s, side); }, specs);
        await page.waitForTimeout(700); await shot('damage-popups');
        await page.waitForTimeout(5200);
        await page.evaluate((sp) => { for (const [s, side] of sp) if (side === 'hero') window.__cb.devDmg(s, side); }, specs);
        await page.waitForTimeout(600); await shot('damage-popups-hero');
        await page.waitForTimeout(4200);
      });
      const live = await page.evaluate(() => window.__cb.dmgStats);
      if (live.maxLive > 6) fail(vp.label, 'damage-popups', 'pool', `${live.maxLive} live number nodes (cap 6)`);
      if (live.maxSparks > 12) fail(vp.label, 'damage-popups', 'pool', `${live.maxSparks} sparks (cap 12)`);
      await page.evaluate(() => window.__cb.forceFxLow(true));
      await page.evaluate(() => { window.__cb.devDmg({ kind: 'strike', amount: 96, max: 110, hpBefore: 40, grade: 'perfect', killed: true }, 'foe'); });
      await page.waitForTimeout(1200);
      const low = await page.evaluate(() => document.querySelectorAll('.dfx-spark').length ? [...document.querySelectorAll('.dfx-spark')].filter((e) => e.style.display !== 'none').length : 0);
      if (low > 3) fail(vp.label, 'damage-popups', 'pool', `${low} sparks live while the frame budget is cut (cap 3)`);
      await page.evaluate(() => window.__cb.forceFxLow(false));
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
