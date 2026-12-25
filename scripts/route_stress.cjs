#!/usr/bin/env node
/*
 * Ironvale route stress test and navigation latency measurement (headless Chromium, mobile emulation).
 *
 * Usage (dev server or `npx vite preview` must be running; a production build avoids hot reloads mid-run):
 *   node scripts/route_stress.cjs [--url http://127.0.0.1:5173/] [--n 36] [--write] [--json FILE]
 *
 * Viewport 390x844, isMobile, hasTouch, deviceScaleFactor 2. Input is real touch (CDP) taps on the bottom bar.
 *
 * Checks (exit code 1 if any fails):
 *   rapid        >= 30 rapid tab taps (15 ms apart) end on the last tab with exactly one active screen, the bar
 *                on that tab, no ghost overlays (.screen-exit / .modal-back) and focus not inside a hidden screen
 *   repeat-tap   tapping the active tab 5x does not rebuild the screen, change the route or restart music
 *   modal        a tap on the bar while a modal is open does not navigate (the backdrop takes it and closes
 *                the modal); Escape closes the Boss Challenge panel and stays on Campaign
 *   back         Back on a tab root returns Home; Back on a pushed screen pops it and restores the bar
 *   history      browser/OS Back (history.back) pops a modal, a pushed screen and a non-Home tab; Home holds no guard
 *                entry (Back leaves the game there); Escape never also steps the browser back
 *   alias        the old `collection` route opens the Armory tab with its filter kept
 *   battle       the bar is hidden in combat and cannot be tapped; returning from battle restores one screen + bar
 *   slow         with CDP network throttling (400 ms RTT, 400 kbit/s, cache disabled) a cold boot and cold tab
 *                switches still end on one interactive screen
 *   listeners    listeners on window/document/#app (counted by a wrapped addEventListener in an init script)
 *                and store subscriptions do not accumulate over the run
 *   audio        audioState(): one music cue, no growth in active voices after the switches
 *
 * Measurements: warm switch latency from the pointerdown event to the first animation frame in which the
 * destination is interactive (visible, not inert, its tab selected, and a hit test on its first control lands on
 * it), p50/p95 over N warm switches; long tasks (PerformanceObserver 'longtask'); frame times (rAF deltas)
 * during the switches. Run at 1x and 4x CPU throttle (CDP Emulation.setCPUThrottlingRate).
 * --write replaces the "Navigation" section of docs/PERFORMANCE.md with the results table.
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const arg = (name, def) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : def; };
const BASE = arg('url', 'http://127.0.0.1:5173/');
const N = Math.max(30, Number(arg('n', '36')));
const TABS = ['home', 'campaign', 'armory', 'heroes', 'journal'];

const results = { checks: [], runs: [] };
const check = (name, ok, detail) => { results.checks.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`); };
const pct = (a, p) => { if (!a.length) return NaN; const s = a.slice().sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * (s.length - 1) + 0.5))]; };
const r1 = (v) => Math.round(v * 10) / 10;

function initScript() {
  // ---- listener accounting on global targets (window, document, <html>, <body>, #app)
  const counts = { add: 0, remove: 0 };
  const isGlobal = (t) => t === window || t === document || t === document.documentElement || t === document.body || (t && t.id === 'app');
  const reg = new WeakMap();
  const key = (type, fn, opt) => type + '|' + (typeof opt === 'boolean' ? opt : !!(opt && opt.capture));
  const add = EventTarget.prototype.addEventListener, rem = EventTarget.prototype.removeEventListener;
  EventTarget.prototype.addEventListener = function (type, fn, opt) {
    if (isGlobal(this) && fn) {
      let m = reg.get(this); if (!m) reg.set(this, m = new Map());
      let set = m.get(fn); if (!set) m.set(fn, set = new Set());
      const k = key(type, fn, opt);
      if (!set.has(k)) { set.add(k); counts.add++; }
    }
    return add.call(this, type, fn, opt);
  };
  EventTarget.prototype.removeEventListener = function (type, fn, opt) {
    if (isGlobal(this) && fn) {
      const set = reg.get(this)?.get(fn); const k = key(type, fn, opt);
      if (set && set.has(k)) { set.delete(k); counts.remove++; }
    }
    return rem.call(this, type, fn, opt);
  };
  window.__lc = () => counts.add - counts.remove;
  // ---- long tasks and frame times
  window.__long = [];
  try { new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__long.push({ t: e.startTime, d: e.duration }))).observe({ type: 'longtask', buffered: true }); } catch { /* unsupported */ }
  window.__frames = []; window.__rec = false;
  let last = 0;
  const loop = (t) => { if (window.__rec && last) window.__frames.push(t - last); last = t; requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
  // ---- pointerdown timestamps (same clock as rAF timestamps)
  window.__pd = 0;
  addEventListener('pointerdown', (e) => { window.__pd = e.timeStamp; }, { capture: true });
}

/** In-page: resolve with the frame time at which `tab` is the single interactive screen. */
function waitInteractive(tab) {
  return new Promise((resolve) => {
    const t0 = performance.now();
    const ok = () => {
      const { app } = window.__iv;
      const scr = app.top?.el;
      if (!scr || app.top.tab !== tab || app.stack.length !== 1) return false;
      if (scr.style.display === 'none' || scr.inert || scr.classList.contains('screen-exit')) return false;
      const btn = document.querySelector(`.navbar .nav-tab[data-tab="${tab}"]`);
      if (!btn || btn.getAttribute('aria-current') !== 'page') return false;
      const ctl = [...scr.querySelectorAll('button, [role=tab]')].find((c) => { const r = c.getBoundingClientRect(); return r.width > 8 && r.height > 8 && r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth; });
      if (!ctl) return true;
      const r = ctl.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return !!hit && scr.contains(hit);
    };
    const tick = (t) => { if (ok()) resolve(t); else if (performance.now() - t0 > 5000) resolve(-1); else requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  });
}

async function boot(page) {
  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__iv && window.__iv.app && window.__iv.store && window.__iv.store.save, null, { timeout: 60000 });
}

async function audioMod(page) {
  return page.evaluate(async () => {
    const e = performance.getEntriesByType('resource').map((x) => x.name).filter((n) => n.includes('/src/game/audio.ts'));
    return e.length ? e[e.length - 1] : '/src/game/audio.ts';
  });
}
const audio = (page, url) => page.evaluate(async (u) => (window.__iv.audioState ? window.__iv.audioState() : (await import(u)).audioState()), url);

async function navBox(page, tab) {
  return page.evaluate((t) => { const b = document.querySelector(`.navbar .nav-tab[data-tab="${t}"]`); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, tab);
}
async function tapTab(page, tab) { const b = await navBox(page, tab); if (!b) throw new Error('no nav tab ' + tab); await page.touchscreen.tap(b.x, b.y); }

/** One measured switch: real tap, then pointerdown -> first interactive frame. */
async function measured(page, tab) {
  const wait = page.evaluate(waitInteractive, tab);
  await tapTab(page, tab);
  const t1 = await wait;
  const pd = await page.evaluate(() => window.__pd);
  return t1 < 0 ? NaN : t1 - pd;
}

async function singleActive(page) {
  return page.evaluate(() => {
    const { app } = window.__iv;
    const vis = [...document.querySelectorAll('#app > .screen')].filter((s) => s.style.display !== 'none' && !s.classList.contains('screen-exit'));
    const ghosts = document.querySelectorAll('#app > .screen.screen-exit, #app > .modal-back').length;
    const ae = document.activeElement;
    const badFocus = !!ae && ae !== document.body && [...document.querySelectorAll('#app > .screen')].some((s) => (s.style.display === 'none' || s.inert) && s.contains(ae));
    const navOn = document.querySelector('.navbar .nav-tab.on')?.dataset.tab ?? null;
    return { visible: vis.length, ghosts, badFocus, top: app.topName, navOn, stack: app.stack.length, navHidden: document.querySelector('.navbar').classList.contains('hidden') };
  });
}

async function run() {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await ctx.addInitScript(initScript);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const cdp = await ctx.newCDPSession(page);

  await boot(page);
  // A returning player: chapter 1 cleared (Boss Challenge panel open), a chest and a claimable item.
  await page.evaluate(() => {
    const { store } = window.__iv; store.reset();
    const s = JSON.parse(JSON.stringify(store.save));
    for (let i = 1; i <= 8; i++) s.progress[`c1m${i}`] = { cleared: true, stars: 2 };
    s.progress.c2m1 = { cleared: true, stars: 1 }; s.selectedMission = 'c2m2'; s.tokens = 80;
    s.flags = { ...s.flags, introSeen: true, saveNoteSeen: true, 'climb:announced': true, 'league:announced': true }; // the one-time mode panels are not under test
    store.set(s);
  });
  await boot(page);
  await page.evaluate(() => window.__iv.app.reset('home'));
  await page.waitForTimeout(800);
  // unlock audio with a real gesture (tap on empty sky)
  await page.touchscreen.tap(195, 300);
  await page.waitForTimeout(600);
  const aUrl = await audioMod(page);

  // ---------------- cold switches (first visit of each tab)
  const cold = [];
  for (const t of ['campaign', 'armory', 'heroes', 'journal', 'home']) { cold.push(await measured(page, t)); await page.waitForTimeout(250); }
  await page.waitForTimeout(800);
  const lc0 = await page.evaluate(() => window.__lc());
  const sl0 = await page.evaluate(() => window.__iv.store.listeners.size);
  const a0 = await audio(page, aUrl);

  // ---------------- warm switches at 1x and 4x CPU
  for (const rate of [1, 4]) {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate });
    await page.evaluate(() => { window.__frames = []; window.__long = []; window.__rec = true; });
    const lat = [];
    let cur = await page.evaluate(() => window.__iv.app.top.tab);
    for (let i = 0; i < N; i++) {
      const opts = TABS.filter((t) => t !== cur);
      const t = opts[i % opts.length];
      lat.push(await measured(page, t));
      cur = t;
      await page.waitForTimeout(260);
    }
    const fr = await page.evaluate(() => { window.__rec = false; return window.__frames; });
    const lt = await page.evaluate(() => window.__long);
    const ok = lat.filter((x) => Number.isFinite(x));
    results.runs.push({ cpu: rate, n: ok.length, failed: lat.length - ok.length, p50: r1(pct(ok, 0.5)), p95: r1(pct(ok, 0.95)), max: r1(Math.max(...ok)),
      longTasks: lt.length, longMax: r1(Math.max(0, ...lt.map((x) => x.d))), frames: fr.length, fp50: r1(pct(fr, 0.5)), fp95: r1(pct(fr, 0.95)), fmax: r1(Math.max(...fr)),
      over33: fr.filter((x) => x > 33.4).length });
    console.log(`warm @${rate}x cpu: p50 ${r1(pct(ok, 0.5))} ms, p95 ${r1(pct(ok, 0.95))} ms over ${ok.length} switches; long tasks ${lt.length}; frames p95 ${r1(pct(fr, 0.95))} ms`);
  }
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  results.cold = cold.map(r1);

  // ---------------- rapid switches
  const seq = [];
  for (let i = 0; i < N; i++) seq.push(TABS[(i * 3 + 1) % TABS.length]);
  if (seq[seq.length - 1] === seq[seq.length - 2]) seq.pop();
  const boxes = {}; for (const t of TABS) boxes[t] = await navBox(page, t);
  for (const t of seq) { await page.touchscreen.tap(boxes[t].x, boxes[t].y); await page.waitForTimeout(15); }
  await page.waitForTimeout(500);
  let st = await singleActive(page);
  const last = seq[seq.length - 1];
  check('rapid', st.visible === 1 && st.ghosts === 0 && !st.badFocus && st.top === last && st.navOn === last && st.stack === 1,
    `${seq.length} taps 15 ms apart -> ${JSON.stringify(st)} (expected ${last})`);

  // ---------------- repeated taps on the active tab
  await page.evaluate(() => window.__iv.app.reset('campaign'));
  await page.waitForTimeout(500);
  const before = await page.evaluate(() => { window.__iv.app.top.el.dataset.mark = 'x'; return window.__iv.app.switches; });
  const aBefore = await audio(page, aUrl);
  for (let i = 0; i < 5; i++) { await tapTab(page, 'campaign'); await page.waitForTimeout(60); }
  await page.waitForTimeout(400);
  const after = await page.evaluate(() => ({ sw: window.__iv.app.switches, mark: window.__iv.app.top.el.dataset.mark, top: window.__iv.app.topName }));
  const aAfter = await audio(page, aUrl);
  check('repeat-tap', after.sw === before && after.mark === 'x' && after.top === 'campaign' && aAfter.cue === aBefore.cue,
    `switches ${before}->${after.sw}, same element ${after.mark === 'x'}, cue ${aBefore.cue || '(none)'} -> ${aAfter.cue || '(none)'}`);

  // ---------------- modal interruption
  await page.evaluate(() => window.__iv.app.reset('home'));
  await page.waitForTimeout(500);
  await page.evaluate(() => document.querySelector('button[aria-label=Settings]').click());
  await page.waitForTimeout(400);
  await page.touchscreen.tap(boxes.armory.x, boxes.armory.y);
  await page.waitForTimeout(500);
  st = await singleActive(page);
  const modalGone = await page.evaluate(() => !window.__iv.app.modalLayer);
  check('modal (tap bar under modal)', st.top === 'home' && modalGone && st.visible === 1, `top ${st.top}, modal closed ${modalGone}`);
  await tapTab(page, 'campaign'); await page.waitForTimeout(600);
  const hasChal = await page.evaluate(() => { const c = document.querySelector('.bc-chip'); if (!c || c.hidden) return false; c.click(); return true; });
  await page.waitForTimeout(400);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  st = await singleActive(page);
  check('modal (Escape closes challenge panel)', hasChal && st.top === 'campaign' && st.ghosts === 0, `panel opened ${hasChal}, ${JSON.stringify(st)}`);

  // ---------------- back navigation
  await tapTab(page, 'armory'); await page.waitForTimeout(400);
  await page.keyboard.press('Escape'); await page.waitForTimeout(500);
  const b1 = await singleActive(page);
  await page.evaluate(() => window.__iv.app.push('preview', { missionId: 'c2m2' })); await page.waitForTimeout(500);
  const pushed = await singleActive(page);
  await page.keyboard.press('Escape'); await page.waitForTimeout(500);
  const b2 = await singleActive(page);
  check('back', b1.top === 'home' && pushed.navHidden && b2.top === 'home' && !b2.navHidden && b2.visible === 1,
    `armory+Back -> ${b1.top}; preview bar hidden ${pushed.navHidden}; preview+Back -> ${b2.top}, bar shown ${!b2.navHidden}`);

  // ---------------- browser / OS back (history guard)
  const hs = () => page.evaluate(() => ({ top: window.__iv.app.topName, guard: !!(history.state && history.state.ivGuard), modal: !!document.querySelector('.modal-back'),
    navHidden: document.querySelector('.navbar')?.classList.contains('hidden'), mark: window.__histMark, len: history.length }));
  const osBack = async () => { await page.evaluate(() => history.back()); await page.waitForTimeout(450); };
  await page.evaluate(() => { window.__histMark = 'h'; });
  const h0 = await hs();
  await tapTab(page, 'armory'); await page.waitForTimeout(400);
  const h1 = await hs();
  await osBack();
  const h2 = await hs();
  await tapTab(page, 'armory'); await page.waitForTimeout(400);
  await page.evaluate(() => window.__iv.app.push('preview', { missionId: 'c2m2' })); await page.waitForTimeout(400);
  await osBack();
  const h3 = await hs();
  await osBack();
  const h4 = await hs();
  await page.evaluate(() => [...document.querySelectorAll('.home-top [aria-label="Settings"]')].find((b) => b.offsetParent)?.click());
  await page.waitForSelector('.modal-back', { timeout: 3000 }).catch(() => null); await page.waitForTimeout(150);
  const h5m = await hs();
  await osBack();
  const h5 = await hs();
  await tapTab(page, 'campaign'); await page.waitForTimeout(400);
  await page.keyboard.press('Escape'); await page.waitForTimeout(600);
  const h6 = await hs();
  const histOk = !h0.guard && h1.guard && h2.top === 'home' && !h2.guard && !h2.navHidden
    && h3.top === 'armory' && h3.guard && h4.top === 'home' && !h4.guard
    && h5m.modal && !h5.modal && h5.top === 'home' && !h5.guard
    && h6.top === 'home' && !h6.guard && h6.mark === 'h';
  check('history', histOk,
    `Home guard ${h0.guard}; Armory guard ${h1.guard}; OS back -> ${h2.top}; Armory+preview, back -> ${h3.top}, back -> ${h4.top}; ` +
    `modal ${h5m.modal}, back -> modal ${h5.modal} on ${h5.top}; Campaign+Escape -> ${h6.top}, guard ${h6.guard}, page kept ${h6.mark === 'h'}`);

  // ---------------- alias keeps filters
  await tapTab(page, 'armory'); await page.waitForTimeout(400);
  await page.evaluate(() => document.querySelector('.col-filters .chip[data-fam="twin"]').click());
  await page.waitForTimeout(200);
  const fam = await page.evaluate(() => document.querySelector('.col-filters .chip.on[data-fam]')?.textContent);
  await tapTab(page, 'home'); await page.waitForTimeout(300);
  await page.evaluate(() => window.__iv.app.reset('collection')); await page.waitForTimeout(400);
  const al = await page.evaluate(() => ({ top: window.__iv.app.topName, fam: document.querySelector('.col-filters .chip.on[data-fam]')?.textContent, nav: document.querySelector('.navbar .nav-tab.on')?.dataset.tab }));
  check('alias', al.top === 'armory' && al.fam === fam && al.nav === 'armory', `collection -> ${al.top}, filter ${fam} -> ${al.fam}`);

  // ---------------- battle: hidden bar, return
  await tapTab(page, 'home'); await page.waitForTimeout(400);
  await page.evaluate(() => window.__iv.app.push('combat', { practice: 'gatekeeper' }));
  await page.waitForTimeout(1500);
  const inBattle = await singleActive(page);
  const hitNav = await page.evaluate(() => { const el = document.elementFromPoint(195, innerHeight - 30); return !!el && !!el.closest('.navbar'); });
  await page.touchscreen.tap(boxes.campaign.x, boxes.campaign.y); await page.waitForTimeout(300);
  const stillBattle = await page.evaluate(() => window.__iv.app.topName);
  // leave through the game's own pause menu when it offers an exit, else the router
  await page.keyboard.press('Escape'); await page.waitForTimeout(500);
  const left = await page.evaluate(() => {
    const b = [...document.querySelectorAll('.modal button, .modal-back button')].find((x) => /exit|leave|end|quit|home|save/i.test(x.textContent || ''));
    if (b) { b.click(); return b.textContent.trim(); }
    return '';
  });
  await page.waitForTimeout(1200);
  let afterBattle = await singleActive(page);
  if (afterBattle.stack !== 1 || afterBattle.navHidden) {
    await page.evaluate(() => { if (window.__iv.app.modalLayer) window.__iv.app.back(); });
    await page.waitForTimeout(300);
    const conf = await page.evaluate(() => { const b = [...document.querySelectorAll('.modal button')].find((x) => /exit|leave|end|yes|confirm/i.test(x.textContent || '')); if (b) { b.click(); return true; } return false; });
    if (!conf) await page.evaluate(() => window.__iv.app.reset('home'));
    await page.waitForTimeout(1000);
    afterBattle = await singleActive(page);
  }
  check('battle', inBattle.navHidden && !hitNav && stillBattle === 'combat' && afterBattle.visible === 1 && !afterBattle.navHidden && afterBattle.ghosts === 0,
    `bar hidden in combat ${inBattle.navHidden}, bar tappable ${hitNav}, tap kept ${stillBattle}; left via "${left || 'router'}" -> ${afterBattle.top}, bar ${afterBattle.navHidden ? 'hidden' : 'shown'}`);

  // ---------------- listeners and audio after everything (warm-up excluded)
  await page.evaluate(() => window.__iv.app.reset('home')); await page.waitForTimeout(600);
  for (const t of TABS.slice(1).concat(['home'])) { await tapTab(page, t); await page.waitForTimeout(250); }
  // a store change lets lazily-subscribed widgets drop their subscriptions
  await page.evaluate(() => window.__iv.store.set({ ...window.__iv.store.save }));
  await page.waitForTimeout(300);
  const lc1 = await page.evaluate(() => window.__lc());
  const sl1 = await page.evaluate(() => window.__iv.store.listeners.size);
  check('listeners', lc1 <= lc0 && sl1 <= sl0, `global listeners ${lc0} -> ${lc1}; store subscriptions ${sl0} -> ${sl1} (after ${2 * N + seq.length + 30} switches, modals and a battle)`);
  const a1 = await audio(page, aUrl);
  check('audio', a1.voices <= Math.max(a0.voices, 1) && (!!a1.cue || a1.ctx !== 'running'), `cue ${a0.cue || '(none)'} -> ${a1.cue || '(none)'}, voices ${a0.voices} -> ${a1.voices}, ctx ${a1.ctx}`);

  // ---------------- slow loading: throttled network, cold boot and cold switches
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 400, downloadThroughput: 50 * 1024, uploadThroughput: 50 * 1024 });
  const tBoot = Date.now();
  await page.goto(BASE, { waitUntil: 'commit' });
  await page.waitForFunction(() => window.__iv && window.__iv.app && window.__iv.app.topName, null, { timeout: 180000 });
  const bootMs = Date.now() - tBoot;
  await page.evaluate(() => window.__iv.app.reset('home'));
  await page.waitForTimeout(500);
  const slow = [];
  for (const t of ['campaign', 'armory', 'heroes', 'journal', 'home']) slow.push(await measured(page, t));
  st = await singleActive(page);
  check('slow', slow.every(Number.isFinite) && st.visible === 1 && st.top === 'home', `boot to router ${bootMs} ms; cold switches with images still loading ${slow.map(r1).join(', ')} ms`);
  results.slow = { bootMs, switches: slow.map(r1) };
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });

  // ---------------- title hand-off: cold boot -> splash gone -> Continue enabled -> tap reaches Home, nothing left over
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: false });
  await page.goto(BASE, { waitUntil: 'commit' });
  await page.waitForFunction(() => performance.getEntriesByName('iv:title-interactive').length > 0, null, { timeout: 30000 });
  await page.waitForTimeout(900);
  const tl = await page.evaluate(() => {
    const c = document.querySelector('.title-screen .continue');
    return { boot: !!document.getElementById('boot'), enabled: !!c && !c.disabled, label: c ? c.textContent.trim() : '', top: window.__iv.app.topName };
  });
  await page.evaluate(() => document.querySelector('.title-screen .continue').click());
  await page.waitForFunction(() => window.__iv.app.topName !== 'title', null, { timeout: 6000 }).catch(() => undefined);
  await page.waitForTimeout(1500);
  const tl2 = await page.evaluate(() => ({ top: window.__iv.app.topName, leftovers: document.querySelectorAll('.ti-flood, .ti-iris, #boot').length, screens: [...document.querySelectorAll('#app > .screen')].filter((x) => x.style.display !== 'none').length }));
  check('title hand-off', tl.top === 'title' && !tl.boot && tl.enabled && tl2.top === 'home' && tl2.leftovers === 0 && tl2.screens === 1, `splash gone ${!tl.boot}, Continue "${tl.label}" enabled ${tl.enabled}, -> ${tl2.top}, leftovers ${tl2.leftovers}`);

  check('page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  await browser.close();

  // ---------------- report
  const ver = require('playwright/package.json').version;
  const rows = results.runs.map((r) => `| Warm switch, ${r.cpu}x CPU | ${r.n} | ${r.p50} | ${r.p95} | ${r.max} | ${r.longTasks} (max ${r.longMax} ms) | ${r.fp50} / ${r.fp95} / ${r.fmax} | ${r.over33} |`);
  const table = [
    '## Navigation',
    '',
    `Measured by \`node scripts/route_stress.cjs\` on ${new Date().toISOString().slice(0, 10)}. **Headless desktop emulation**, not a phone:`,
    `Playwright ${ver} Chromium on a Linux container, 390x844 mobile emulation (isMobile, hasTouch, DPR 2), real CDP touch taps on the bottom bar.`,
    'Latency = pointerdown event timestamp to the first animation frame in which the destination screen is interactive',
    '(visible, not inert, its tab selected, and a hit test on its first control lands on it). Frame times are rAF deltas during the switch runs.',
    '',
    '| Case | Switches | p50 (ms) | p95 (ms) | max (ms) | Long tasks | Frame p50 / p95 / max (ms) | Frames > 33 ms |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
    ...rows,
    `| Cold (first visit of each tab), 1x CPU | ${results.cold.length} | ${r1(pct(results.cold, 0.5))} | ${r1(pct(results.cold, 0.95))} | ${r1(Math.max(...results.cold))} | — | — | — |`,
    `| Cold, slow network (400 ms RTT, 400 kbit/s, no cache) | ${results.slow.switches.length} | ${r1(pct(results.slow.switches, 0.5))} | ${r1(pct(results.slow.switches, 0.95))} | ${r1(Math.max(...results.slow.switches))} | — | — | — |`,
    '',
    `Targets (§7): visible feedback within 50 ms, warm destination interactive within 150 ms, ~60 fps, no main-thread task above 50 ms during warm transitions.`,
    `Slow-network boot to a routable app: ${results.slow.bootMs} ms (fonts wait at most 1.5 s, then metric-matched fallbacks).`,
    '',
    'Stress checks: ' + results.checks.map((c) => `${c.name} ${c.ok ? 'pass' : 'FAIL'}`).join('; ') + '.',
    '',
    'Limitations: no physical device was measured; headless Chromium has no GPU compositor, so frame times reflect main-thread work only.',
    'The 4x CPU throttle approximates a low-end phone for script cost, not for raster or decode cost.',
    '',
  ].join('\n');
  console.log('\n' + table);
  if (args.includes('--write')) {
    const p = path.join(__dirname, '..', 'docs', 'PERFORMANCE.md');
    let doc = fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '# Performance\n';
    const re = /## Navigation\n[\s\S]*?(?=\n## |$)/;
    doc = re.test(doc) ? doc.replace(re, table.trimEnd() + '\n') : doc.trimEnd() + '\n\n' + table;
    fs.writeFileSync(p, doc);
    console.log('Wrote ' + p);
  }
  const json = arg('json', '');
  if (json) fs.writeFileSync(json, JSON.stringify(results, null, 1));
  process.exitCode = results.checks.every((c) => c.ok) ? 0 : 1;
}

run().catch((e) => { console.error(e); process.exit(2); });
