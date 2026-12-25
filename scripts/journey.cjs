/**
 * Player journey capture: launch -> campaign -> battle -> victory -> reward -> equip -> next goal.
 * Records a video (Playwright recordVideo) and a numbered still at every step, so the same script
 * produces the "before" (older build) and "after" (current build) evidence.
 *
 *   node scripts/journey.cjs <baseUrl> <outDir> [missionId]
 *
 * Uses the DEV-only window.__iv / window.__cb hooks, so point it at a Vite dev server.
 * Selectors are deliberately loose (text + role) so the script runs against both nav generations.
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const BASE = process.argv[2] || 'http://127.0.0.1:5173/';
const OUT = path.resolve(process.argv[3] || 'docs/journey');
const MISSION = process.argv[4] || 'c1m1';
fs.mkdirSync(OUT, { recursive: true });

const VP = { width: 390, height: 844 };
let step = 0;
const log = [];
async function shot(page, name, clip) {
  step++;
  const file = path.join(OUT, `${String(step).padStart(2, '0')}_${name}.png`);
  await page.screenshot({ path: file, clip });
  log.push({ step, name, t: Date.now() });
  console.log('shot', path.basename(file));
}

async function clickText(page, re, scope = 'button, [role=button], a, .node, .jn, .mission') {
  const ok = await page.evaluate(([src, flags, scope]) => {
    const re = new RegExp(src, flags);
    const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
    const els = [...document.querySelectorAll(scope)].filter((e) => vis(e) && !e.disabled && re.test((e.innerText || e.getAttribute('aria-label') || '').trim()));
    const top = els.filter((e) => !e.closest('.screen[hidden], [aria-hidden=true]'));
    const el = top[top.length - 1] || els[els.length - 1];
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, [re.source, re.flags, scope]);
  if (!ok) return false;
  await page.mouse.click(ok.x, ok.y);
  return true;
}

async function findMove(page) {
  return page.evaluate(() => {
    const cb = window.__cb; if (!cb || cb.busy || cb.dragging) return null; const s = cb.state;
    if (s.phase !== 'placement') return null;
    let best = null;
    s.tray.forEach((pc, i) => { if (!pc) return; for (const a of cb.anchorsForSlot(s, i)) { const pv = cb.previewPlacement(s, cb.ctx, i, a); const sc = pv.clearedCells.length * 10 + pv.strikeGain - a / 64; if (!best || sc > best.sc) best = { slot: i, a, sc }; } });
    if (!best) return null;
    const pc = s.tray[best.slot];
    let rows = 1, cols = 1; for (const [r, c] of pc.cells) { rows = Math.max(rows, r + 1); cols = Math.max(cols, c + 1); }
    const se = document.querySelector(`.slot[data-slot="${best.slot}"] .piece`); if (!se) return null;
    const sr = se.getBoundingClientRect();
    const cr = document.querySelectorAll('.board .cell')[best.a].getBoundingClientRect();
    return { from: [sr.left + sr.width / (2 * cols), sr.top + sr.height / (2 * rows)], to: [cr.left + cr.width / 2, cr.top + cr.height / 2] };
  });
}

/** Tap the timing button when the sweep crosses the centre of Perfect. */
const tapPerfect = (page) => page.evaluate(() => new Promise((res) => {
  const t0 = performance.now();
  const loop = () => {
    const v = window.__cb && window.__cb.timing();
    if (!v || performance.now() - t0 > 4000) return res(false);
    if (v.stage === 'sweep' && (v.hold === null || v.hold === undefined) && v.cursor * 900 >= 450) {
      const b = document.querySelector('.timing-panel .tbtn');
      if (b) b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 7, pointerType: 'touch' }));
      return res(true);
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}));

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: VP, deviceScaleFactor: 2, isMobile: true, hasTouch: true, recordVideo: { dir: OUT, size: VP } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const t0 = Date.now();

  // 1. Launch with a fresh profile that has finished the first mission and the coach marks,
  //    so the journey shows the ordinary loop rather than the tutorial.
  await page.goto(BASE);
  await page.waitForFunction(() => window.__iv && window.__iv.app, null, { timeout: 20000 });
  await page.evaluate(() => {
    const { store, app } = window.__iv;
    const s = store.save;
    const flags = { ...s.flags };
    for (const k of ['tut:strike', 'tut:defense', 'tut:twin', 'tut:timing', 'tut:place', 'tut:hammer', 'tut:intro', 'intro', 'onboarded', 'tut:armor']) flags[k] = true;
    store.set({ ...s, flags, activeEncounter: null });
    app.reset('home');
  });
  await page.waitForTimeout(1500);
  await shot(page, 'home');
  const navBox = await page.evaluate(() => { const n = document.querySelector('nav.tabbar, nav[aria-label=Main], .tabbar'); if (!n) return null; const r = n.getBoundingClientRect(); return { x: 0, y: Math.max(0, r.top - 8), width: innerWidth, height: Math.min(innerHeight, r.bottom) - Math.max(0, r.top - 8) }; });
  if (navBox) await shot(page, 'bottom_bar', navBox);

  // 2. Campaign tab through the real bottom bar.
  if (!(await clickText(page, /^\s*Campaign\s*$/i, 'nav button, nav a, .tabbar button'))) await page.evaluate(() => window.__iv.app.reset('campaign'));
  await page.waitForTimeout(1200);
  await shot(page, 'campaign');

  // 3. Battle: start the mission through the app router (the map node layout differs between builds).
  await page.evaluate((m) => { const { store, app } = window.__iv; store.set({ ...store.save, activeEncounter: null }); app.push ? app.push('combat', { missionId: m }) : app.reset('combat', { missionId: m }); }, MISSION);
  await page.waitForFunction(() => window.__cb && document.querySelector('.board .cell'), null, { timeout: 15000 });
  await page.waitForTimeout(1200);
  await shot(page, 'battle_board');

  // 4. Autoplay every encounter of the mission: best clearing move, Perfect taps; keep the first timing scale.
  let timingShot = false, moves = 0, fights = 0;
  const fight = async () => {
    const deadline = Date.now() + 300000;
    while (Date.now() < deadline) {
      const state = await page.evaluate(() => (window.__cb ? (window.__cb.timing() ? 'timing' : 'play') : 'gone'));
      if (state === 'gone') return;
      if (state === 'timing') {
        if (!timingShot) {
          await page.waitForFunction(() => { const v = window.__cb && window.__cb.timing(); return !v || (v.stage === 'sweep' && v.cursor > 0.38); }, null, { timeout: 4000 }).catch(() => {});
          await shot(page, 'timing_scale'); timingShot = true;
        }
        await tapPerfect(page);
        await page.waitForFunction(() => !window.__cb || !window.__cb.timing(), null, { timeout: 8000 }).catch(() => {});
        continue;
      }
      const mv = await findMove(page);
      if (!mv) {
        // a jam: no piece fits. Use the breakout (choose an area, then tap the board centre), as a player would
        if (await clickText(page, /^(Choose area|Breakout|Use breakout)\b/i)) {
          await page.waitForTimeout(600);
          const c = await page.evaluate(() => { const b = document.querySelector('.board'); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
          if (c) { await page.mouse.click(c.x, c.y); await page.waitForTimeout(400); await page.mouse.click(c.x, c.y); }
          await page.waitForTimeout(900);
          continue;
        }
        await page.waitForTimeout(200); continue;
      }
      await page.mouse.move(mv.from[0], mv.from[1]); await page.mouse.down();
      await page.mouse.move((mv.from[0] + mv.to[0]) / 2, (mv.from[1] + mv.to[1]) / 2, { steps: 5 });
      await page.mouse.move(mv.to[0], mv.to[1], { steps: 5 });
      await page.mouse.up();
      moves++;
      await page.waitForTimeout(300);
    }
  };
  const PRIMARY_ORDER = [/^(Open( chest)?|Tap to open|Reveal|Claim|Collect|Take)\b/i, /^(Continue|Next( fight)?|Done|Back to (map|camp|campaign)|Return|Keep going|Onward|Fight on)\b/i];
  const PRIMARY = /^(Continue|Claim|Collect|Open( chest)?|Tap to open|Reveal|Next( fight)?|Take|Done|Back to (map|camp|campaign)|Return|Keep going|Onward|Fight on)\b/i;
  const missionActive = () => page.evaluate((m) => { const e = window.__iv.store.save.activeEncounter; return !!(e && (e.missionId === m || JSON.stringify(e).includes(m))); }, MISSION);

  // 5. Victory and the reward flow: still each step, press the primary action until the tab bar returns;
  //    when a later fight of the same mission starts (or is waiting to resume), play it too.
  for (let enc = 0; enc < 5; enc++) {
    await fight(); fights++;
    console.log('fight', fights, 'moves', moves, 's', Math.round((Date.now() - t0) / 1000));
    await page.waitForTimeout(1400);
    await shot(page, `victory_${fights}`);
    await page.waitForTimeout(1600);
    await shot(page, `victory_${fights}_settled`);
    let again = false;
    for (let k = 0; k < 12; k++) {
      const st = await page.evaluate(() => ({ cb: (() => { const b = window.__cb && document.querySelector('.board'); if (!b) return false; const r = b.getBoundingClientRect(); if (!r.height) return false; const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!hit && b.contains(hit); })(), tabs: (() => { const n = [...document.querySelectorAll('nav.tabbar, nav[aria-label=Main]')].find((e) => e.getBoundingClientRect().height > 0); if (!n || document.querySelector('.modal-back')) return false; const r = n.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!hit && n.contains(hit); })() }));
      if (st.cb) { again = true; break; }
      if (st.tabs && k > 0) break;
      const before = await page.evaluate(() => document.body.innerText.length + '|' + document.body.innerText.slice(0, 400));
      // rewards first: open/claim beats continue when a screen offers both
      let clicked = false;
      for (const re of PRIMARY_ORDER) { if (await clickText(page, re)) { clicked = true; break; } }
      if (!clicked) {
        // reveals animate in: give the item card time to show its buttons, and prefer keeping the current loadout
        await page.waitForTimeout(2600);
        for (const re of PRIMARY_ORDER) { if (await clickText(page, re)) { clicked = true; break; } }
        if (!clicked && k > 0) { await shot(page, `after_${fights}_${k + 1}_reveal`); clicked = await clickText(page, /^Keep current\b/i); }
      }
      if (!clicked) {
        // a tap-to-open chest: tap the largest image near the middle of the screen, then let the reveal play out
        const c = await page.evaluate(() => { const im = [...document.querySelectorAll('img, .chest, [class*=chest]')].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 80 && r.top < innerHeight * 0.7).sort((a, b) => b.width * b.height - a.width * a.height)[0]; return im ? { x: im.left + im.width / 2, y: im.top + im.height / 2 } : null; });
        await page.mouse.click(c ? c.x : VP.width / 2, c ? c.y : VP.height * 0.35);
        await page.waitForTimeout(1500);
      }
      await page.waitForTimeout(1700);
      // a screen that ignores the tap would repeat the same still: try the secondary link once, then stop
      if ((await page.evaluate(() => document.body.innerText.length + '|' + document.body.innerText.slice(0, 400))) === before && k > 0) {
        if (!(await clickText(page, /^(Keep current|Later|Skip|Not now|Close|Continue)\b/i, 'a, button, .link'))) break;
        await page.waitForTimeout(1500);
      }
      if (await page.evaluate(() => (() => { const b = window.__cb && document.querySelector('.board'); if (!b) return false; const r = b.getBoundingClientRect(); if (!r.height) return false; const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!hit && b.contains(hit); })())) { again = true; break; }
      await shot(page, `after_${fights}_${k + 1}`);
    }
    if (!again && (await missionActive())) {
      await page.evaluate((m) => window.__iv.app.push('combat', { missionId: m }), MISSION);
      await page.waitForFunction(() => window.__cb && document.querySelector('.board .cell'), null, { timeout: 15000 });
      again = true;
    }
    if (!again) break;
    await page.waitForTimeout(1000);
  }

  // 6. Equip: open the armory/collection tab and equip the first unequipped weapon.
  if (!(await clickText(page, /^\s*(Armory|Collection)\s*$/i, 'nav button, nav a, .tabbar button'))) await page.evaluate(() => window.__iv.app.reset('collection'));
  await page.waitForTimeout(1200);
  await shot(page, 'armory');
  const opened = await page.evaluate(() => {
    const cards = [...document.querySelectorAll('.col-grid .card, .armory .card, .wcard, .item-card, [data-item], [data-weapon]')].filter((c) => c.getBoundingClientRect().height > 0);
    const txt = (c) => (c.innerText || '').toLowerCase();
    const c = cards.find((c) => /\bnew\b/.test(txt(c)) && !/not owned|equipped/.test(txt(c))) || cards.find((c) => !/not owned|equipped|locked/.test(txt(c)));
    if (!c) return false; c.click(); return true; });
  await page.waitForTimeout(900);
  if (opened) await shot(page, 'item_detail');
  if (await clickText(page, /^\s*Equip\b/i)) { await page.waitForTimeout(1100); await shot(page, 'equipped'); }
  await page.keyboard.press('Escape').catch(() => {});
  await page.evaluate(() => { const b = document.querySelector('.modal-back'); if (b) b.click(); });
  await page.waitForTimeout(500);

  // 7. Next goal: back to Home, where the pursuit / next goal is shown.
  if (!(await clickText(page, /^\s*Home\s*$/i, 'nav button, nav a, .tabbar button'))) await page.evaluate(() => window.__iv.app.reset('home'));
  await page.waitForTimeout(1500);
  await shot(page, 'next_goal');

  const video = page.video();
  await ctx.close();
  if (video) { const p = await video.path(); fs.renameSync(p, path.join(OUT, 'journey.webm')); }
  await browser.close();
  fs.writeFileSync(path.join(OUT, 'journey.json'), JSON.stringify({ base: BASE, mission: MISSION, moves, errors, steps: log.map((l) => ({ ...l, t: (l.t - t0) / 1000 })) }, null, 1));
  console.log('errors', errors.length, errors.slice(0, 3));
})().catch((e) => { console.error(e); process.exit(1); });
