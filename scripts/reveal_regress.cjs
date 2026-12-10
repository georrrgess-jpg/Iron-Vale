#!/usr/bin/env node
/*
 * Regression check for the chest reveal flow (V-34): finishing a reveal must never throw, whatever the outcome.
 * Cases: the synthetic tutorial chest (Wolffangs, mixed ownership), a committed outcome whose item id is
 * neither weapon nor skin (used to read `.hero` of undefined), and a normal chest tapped open.
 * Usage (dev server running): node scripts/reveal_regress.cjs [--url http://127.0.0.1:5173/]
 */
const { chromium } = require('playwright');
const i = process.argv.indexOf('--url');
const BASE = i >= 0 ? process.argv[i + 1] : 'http://127.0.0.1:5173/';

const CASES = [
  { name: 'tutorial chest (wolffangs, mixed ownership)', setup: (s) => { s.ownedWeapons = ['gatekeeper', 'riftbreaker']; s.chests = [{ id: 'rg1', chapter: 1, pool: ['wolffangs'], tutorial: 'wolffangs', source: 'mission' }]; }, open: 'skip' },
  { name: 'unknown item id in a committed outcome', setup: (s) => { s.chests = []; s.pendingReveal = { txId: 'rg2', itemKind: 'weapon', itemId: 'not_a_real_item', rarity: 'common', guaranteed: false, tutorial: false, duplicate: false, masteryGain: 0, tokenGain: 0, pityBefore: 0, pityAfter: 0 }; }, open: 'skip', autoResume: true },
  { name: 'normal chest, tap to open', setup: (s) => { s.chests = [{ id: 'rg3', chapter: 3, pool: ['cindermaul', 'riftbreaker'], source: 'mission' }]; }, open: 'tap' },
];

(async () => {
  const browser = await chromium.launch();
  let failed = 0;
  for (const c of CASES) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(BASE);
    await page.waitForFunction(() => window.__iv && window.__iv.store.save);
    await page.evaluate(() => window.__iv.store.reset());
    await page.evaluate((src) => {
      const { store } = window.__iv;
      const s = JSON.parse(JSON.stringify(store.save));
      new Function('s', src)(s);
      store.set(s);
      window.__iv.app.reset('home');
    }, `(${c.setup.toString()})(s)`);
    await page.waitForTimeout(500);
    // Home resumes a committed-but-unshown outcome by itself; otherwise open the first chest.
    if (!c.autoResume) await page.evaluate(() => window.__iv.app.push('reveal', { from: 'campaign' }));
    await page.waitForSelector('.rvl-chest', { timeout: 4000 }).catch(() => undefined);
    if (c.open === 'tap') await page.click('.rvl-chest').catch(() => undefined);
    else await page.click('.rvl-skip').catch(() => undefined);
    const ok = await page.waitForSelector('.rsl-name, .rsl-view', { timeout: 9000 }).then(() => true).catch(() => false);
    const bad = errors.length > 0 || !ok;
    if (bad) failed++;
    console.log(`${bad ? 'FAIL' : 'ok  '} ${c.name}${errors.length ? ' :: ' + errors[0] : ''}${ok ? '' : ' :: result view never appeared'}`);
    await ctx.close();
  }
  await browser.close();
  process.exitCode = failed ? 1 : 0;
})();
