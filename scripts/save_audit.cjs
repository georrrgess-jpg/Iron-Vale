#!/usr/bin/env node
/*
 * Ironvale save audit (headless Chromium, mobile emulation). Proves the layered save works against a MOCK of the artifact
 * platform's `window.claude.use('db' | 'user')` (an in-memory document store living in this Node process, so it survives page
 * reloads and cleared localStorage). It cannot prove the real platform db: see docs/SAVING.md for what to verify after publishing.
 *
 *   node scripts/save_audit.cjs [--url http://127.0.0.1:5173/] [--shots DIR]
 *
 * Checks: boot is never blocked when claude.use never resolves; progress survives clearing localStorage (cloud restore + toast);
 * a diverged copy is kept on both sides (conflict key + `previous`); Save code export/import round-trips through the UI and the
 * imported save beats the account copy; Reset clears both layers; a mid-fight reload resumes; a failing write shows the error
 * state and the Home dot, then recovers; localStorage that throws still ends up restored from the account.
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const os = require('os');

const args = process.argv.slice(2);
const arg = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d; };
const BASE = arg('url', 'http://127.0.0.1:5173/');
const SHOTS = arg('shots', '');
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

const results = [];
const check = (name, ok, detail) => { results.push({ name, ok: !!ok }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' - ' + detail : ''}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** The mock platform. `cloud` is the whole database; `mode` steers latency and failures. */
function makeCloud() {
  return { docs: new Map(), writes: 0, deletes: 0, mode: { never: false, useDelayMs: 50, failSet: false, nullUse: false } };
}

async function newPage(browser, cloud, vp = { width: 390, height: 844 }, opts = {}) {
  const ctx = await browser.newContext({ viewport: vp, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await ctx.exposeFunction('__mockDb', (op, p, payload) => {
    if (cloud.mode.failSet && (op === 'set' || op === 'delete')) throw new Error('mock write failure');
    if (op === 'get') return { exists: cloud.docs.has(p), data: cloud.docs.get(p) ?? null };
    if (op === 'set') { cloud.docs.set(p, JSON.parse(JSON.stringify(payload))); cloud.writes++; return true; }
    if (op === 'delete') { cloud.docs.delete(p); cloud.deletes++; return true; }
    return null;
  });
  await ctx.exposeFunction('__mockMode', () => cloud.mode);
  await ctx.addInitScript(() => {
    const frozen = (o) => Object.freeze(JSON.parse(JSON.stringify(o)));
    window.__claudeCalls = 0;
    window.claude = {
      use: async (name) => {
        window.__claudeCalls++;
        const m = await window.__mockMode();
        if (m.never) return new Promise(() => undefined);
        await new Promise((r) => setTimeout(r, m.useDelayMs));
        if (m.nullUse) return null;
        if (name === 'user') return { id: async () => 'tester1' };
        if (name === 'db') {
          return {
            doc: (p) => ({
              get: async () => { const r = await window.__mockDb('get', p); return { exists: r.exists, data: () => (r.exists ? frozen(r.data) : undefined), metadata: { fromCache: false, hasPendingWrites: false } }; },
              set: async (d) => { await window.__mockDb('set', p, d); },
              update: async (d) => { await window.__mockDb('set', p, d); },
              delete: async () => { await window.__mockDb('delete', p); },
            }),
          };
        }
        return null;
      },
    };
  });
  if (opts.throwingStorage) {
    await ctx.addInitScript(() => { Storage.prototype.setItem = function () { throw new DOMException('denied', 'QuotaExceededError'); }; Storage.prototype.getItem = function () { throw new DOMException('denied', 'SecurityError'); }; });
  }
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message).slice(0, 200)));
  return { ctx, page, errors };
}

const boot = async (page) => {
  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__iv && window.__iv.store && window.__iv.store.save && window.__iv.cloud, null, { timeout: 20000 });
};
const goHome = async (page) => { await page.evaluate(() => window.__iv.app.reset('home')); await sleep(500); };
const docPath = 'data/users/tester1/ironvale';
const waitFor = async (fn, ms = 8000, step = 100) => { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) return null; await sleep(step); } };
const cloudSave = (cloud) => { const d = cloud.docs.get(docPath); return d ? JSON.parse(d.save) : null; };
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };
const openSettings = async (page) => { await page.evaluate(() => window.__iv.app.reset('home')); await sleep(400); await page.click('button[aria-label=Settings]'); await sleep(500); };

async function main() {
  const browser = await chromium.launch();

  // ---- 1. boot is never blocked when claude.use never resolves
  {
    const cloud = makeCloud(); cloud.mode.never = true;
    const { ctx, page, errors } = await newPage(browser, cloud);
    const t0 = Date.now();
    await boot(page);
    const dt = Date.now() - t0;
    await goHome(page);
    const screen = await page.evaluate(() => ({ top: window.__iv.app.topName, state: window.__iv.cloud.status.state, calls: window.__claudeCalls }));
    check('boot not blocked when claude.use never resolves', dt < 12000 && screen.top === 'home', `${dt} ms, top=${screen.top}, cloud=${screen.state}`);
    check('...and the engine is quietly connecting', screen.state === 'connecting' && screen.calls >= 1);
    await page.evaluate(() => { const s = window.__iv.store; s.set({ ...s.save, tokens: 41 }); });
    check('...play and local saves carry on meanwhile', await page.evaluate(() => JSON.parse(localStorage.getItem('ironvale.save')).tokens === 41));
    check('...no page errors', errors.length === 0, errors.join('; '));
    await ctx.close();
  }

  // ---- 2. progress survives clearing localStorage: cloud restore + toast
  {
    const cloud = makeCloud();
    const { ctx, page } = await newPage(browser, cloud);
    await boot(page);
    await page.evaluate(() => {
      const { store } = window.__iv;
      store.set({ ...store.save, tokens: 777, progress: { c1m1: { cleared: true, stars: 3 }, c1m2: { cleared: true, stars: 2 } } });
    });
    const synced = await waitFor(() => cloud.docs.get(docPath) && cloudSave(cloud).tokens === 777, 8000);
    check('cloud doc written within a few seconds of a change (debounced)', !!synced, `writes=${cloud.writes}`);
    const doc = cloud.docs.get(docPath);
    check('...doc is small and complete', doc && doc.save.length < 200000 && doc.v === 5 && typeof doc.rev === 'number', `save=${doc && doc.save.length} chars`);
    await page.evaluate(() => localStorage.clear());
    const writesBefore = cloud.writes;
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => window.__iv && window.__iv.store && window.__iv.cloud, null, { timeout: 20000 });
    const fresh = await page.evaluate(() => window.__iv.store.save.tokens);
    check('after clearing localStorage the game starts local-first (fresh), not blocked', fresh === 0 || fresh === 777);
    const restored = await waitFor(() => page.evaluate(() => window.__iv.store.save.tokens === 777), 12000);
    check('...progress restored from the account', !!restored);
    const toastText = await waitFor(() => page.evaluate(() => [...document.querySelectorAll('.toast')].map((t) => t.textContent).join('|')), 3000).catch(() => '');
    check('...toast "Progress restored from your account"', /Progress restored from your account/.test(toastText || ''), toastText);
    check('...restore never wrote back an older/empty save', cloud.writes === writesBefore, `writes ${writesBefore} -> ${cloud.writes}`);
    check('...restored stars intact', await page.evaluate(() => window.__iv.store.save.progress.c1m1.stars === 3 && window.__iv.store.save.progress.c1m2.stars === 2));
    check('...local copy rewritten', await page.evaluate(() => JSON.parse(localStorage.getItem('ironvale.save')).tokens === 777));
    await ctx.close();
  }

  // ---- 3. conflict keeps both sides
  {
    const cloud = makeCloud();
    // a different game in the account, further along than what this device has
    const { ctx, page } = await newPage(browser, cloud);
    await boot(page);
    const seed = await page.evaluate(() => {
      const { store } = window.__iv;
      const s = store.save;
      const other = { ...s, createdAt: s.createdAt - 100000, rev: 50, savedAt: Date.now(), tokens: 4000, progress: { c1m1: { cleared: true, stars: 3 }, c1m2: { cleared: true, stars: 3 }, c1m3: { cleared: true, stars: 3 } } };
      return JSON.stringify(other);
    });
    cloud.docs.set(docPath, { schema: 1, v: 5, rev: 50, savedAt: Date.now(), score: 99, sum: await page.evaluate((j) => { let h = 0x811c9dc5; for (let i = 0; i < j.length; i++) { h ^= j.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16).padStart(8, '0'); }, seed), save: seed });
    await page.evaluate(() => { const { store } = window.__iv; store.set({ ...store.save, tokens: 5 }); });
    const localBefore = await page.evaluate(() => localStorage.getItem('ironvale.save'));
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => window.__iv && window.__iv.cloud, null, { timeout: 20000 });
    const won = await waitFor(() => page.evaluate(() => window.__iv.store.save.tokens === 4000), 12000);
    check('conflict: the more advanced account save wins', !!won);
    const kept = await page.evaluate(() => localStorage.getItem('ironvale.save.conflict'));
    check('...the other game is kept locally as ironvale.save.conflict', !!kept && JSON.parse(kept).tokens === 5, kept ? `tokens=${JSON.parse(kept).tokens}` : 'missing');
    const prevOk = await waitFor(() => { const d = cloud.docs.get(docPath); return d && d.previous && d.previous.save && JSON.parse(d.previous.save).tokens === 5; }, 6000);
    check('...and in the cloud doc under previous', !!prevOk);
    check('...localBefore sanity', localBefore && JSON.parse(localBefore).tokens === 5);
    await ctx.close();
  }

  // ---- 4. Save code export / import round trip through the UI, imported save beats the account copy
  {
    const cloud = makeCloud();
    const { ctx, page } = await newPage(browser, cloud);
    await boot(page);
    await page.evaluate(() => { const { store } = window.__iv; store.set({ ...store.save, tokens: 321, progress: { c1m1: { cleared: true, stars: 3 } } }); });
    await waitFor(() => cloud.docs.get(docPath), 8000);
    await openSettings(page);
    await shot(page, 'settings-top');
    await page.evaluate(() => { const b = document.querySelector('.set-body'); b.scrollTop = b.scrollHeight; });
    await sleep(300);
    await shot(page, 'settings-progress');
    const statusText = await page.textContent('.save-status');
    check('Settings shows a calm status', /Saved to your account|Saving|Connecting/.test(statusText), statusText);
    await page.click('.save-sec .btn:has-text("Save code")');
    await sleep(500);
    await waitFor(() => page.evaluate(() => { const t = document.querySelector('.sc-text'); return t && t.value.startsWith('IVSAVE1.'); }), 5000);
    const code = await page.evaluate(() => document.querySelector('.sc-text').value);
    check('Save code is produced (IVSAVE1, compressed)', code.startsWith('IVSAVE1.g.') && code.length < 20000, `${code.length} chars`);
    await shot(page, 'savecode-copy');
    // change progress, then import the code
    await page.click('.sc-tab:has-text("Paste code")');
    await sleep(400);
    await page.fill('.sc-text', 'nonsense');
    await page.click('.save-panel .btn:has-text("Check code")');
    await sleep(200);
    check('a bad code is refused with a reason', /does not look like|damaged|not valid/.test(await page.textContent('.sc-msg')));
    await shot(page, 'savecode-paste-error');
    await page.evaluate(() => { const { store } = window.__iv; store.set({ ...store.save, tokens: 5, progress: {} }); });
    await waitFor(() => cloudSave(cloud) && cloudSave(cloud).tokens === 5, 8000);
    await page.fill('.sc-text', code.replace(/(.{50})/g, '$1\n'));
    await page.click('.save-panel .btn:has-text("Check code")');
    await sleep(400);
    await shot(page, 'savecode-confirm');
    check('import asks for confirmation first', (await page.textContent('.save-confirm')).includes('Load this progress?') && await page.evaluate(() => window.__iv.store.save.tokens === 5));
    const preImport = await page.evaluate(() => localStorage.getItem('ironvale.save'));
    await page.click('.save-confirm .btn:has-text("Replace progress")');
    await sleep(600);
    check('import applied (tokens + stars back)', await page.evaluate(() => window.__iv.store.save.tokens === 321 && window.__iv.store.save.progress.c1m1.stars === 3));
    check('...previous save kept under ironvale.save.preimport', await page.evaluate((p) => JSON.parse(localStorage.getItem('ironvale.save.preimport')).tokens === JSON.parse(p).tokens, preImport));
    const pushed = await waitFor(() => cloudSave(cloud) && cloudSave(cloud).tokens === 321, 8000);
    check('...and the imported save is pushed to the account (it wins)', !!pushed);
    await ctx.close();
  }

  // ---- 5. Reset clears both layers
  {
    const cloud = makeCloud();
    const { ctx, page } = await newPage(browser, cloud);
    await boot(page);
    await page.evaluate(() => { const { store } = window.__iv; store.set({ ...store.save, tokens: 99 }); });
    await waitFor(() => cloud.docs.get(docPath), 8000);
    await openSettings(page);
    // Reset progress sits in the Advanced fold at the end of Settings (critic P2-47)
    await page.evaluate(() => { document.querySelectorAll('details.set-adv').forEach((d) => { d.open = true; }); const b = document.querySelector('.set-body'); b.scrollTop = b.scrollHeight; });
    await page.click('.set-adv .btn:has-text("Reset progress")');
    await sleep(400);
    await shot(page, 'reset-confirm');
    const disabledFirst = await page.evaluate(() => document.querySelector('.reset-panel .btn.danger').disabled);
    check('Reset needs a typed confirmation', disabledFirst === true);
    await page.fill('.rs-input', 'RESET');
    await page.click('.reset-panel .btn.danger');
    await sleep(1200);
    check('Reset clears the account copy', !cloud.docs.has(docPath) && cloud.deletes === 1);
    check('...and local progress', await page.evaluate(() => window.__iv.store.save.tokens === 0 && !localStorage.getItem('ironvale.save.conflict')));
    await sleep(3000);
    check('...and nothing is written back afterwards', !cloud.docs.has(docPath));
    await ctx.close();
  }

  // ---- 6. mid-fight reload resumes
  {
    const cloud = makeCloud(); cloud.mode.never = true;
    const { ctx, page } = await newPage(browser, cloud);
    await boot(page);
    await goHome(page);
    await page.evaluate(() => window.__iv.app.push('combat', { missionId: 'c1m2' }));
    await sleep(2500);
    const before = await page.evaluate(() => { const ae = window.__iv.store.save.activeEncounter; return ae ? { mission: ae.missionId, turn: ae.combat.turn, board: ae.combat.board.join(''), enemyHp: ae.combat.enemyHp } : null; });
    check('a fight in progress is in the save', !!before, JSON.stringify(before && { m: before.mission, t: before.turn }));
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => window.__iv && window.__iv.store, null, { timeout: 20000 });
    await goHome(page);
    const resume = await page.evaluate(() => [...document.querySelectorAll('.home-body .btn, .play-cta')].map((b) => b.textContent.trim()).filter(Boolean));
    check('Home offers Resume after a reload', resume.some((t) => /Resume/.test(t)), resume.join(','));
    await page.click('.play-cta');
    await sleep(2500);
    const after = await page.evaluate(() => { const ae = window.__iv.store.save.activeEncounter; return ae ? { mission: ae.missionId, turn: ae.combat.turn, board: ae.combat.board.join(''), enemyHp: ae.combat.enemyHp } : null; });
    check('...and resumes the same fight (mission, turn, board, enemy hp)', JSON.stringify(before) === JSON.stringify(after), JSON.stringify(after && { m: after.mission, t: after.turn }));
    await ctx.close();
  }

  // ---- 7. failing write: error state, Home dot, recovery
  {
    const cloud = makeCloud();
    const { ctx, page } = await newPage(browser, cloud);
    await boot(page);
    await page.evaluate(() => { const { store } = window.__iv; store.set({ ...store.save, tokens: 10 }); });
    await waitFor(() => cloud.docs.get(docPath), 8000);
    await goHome(page);
    check('no Home dot while healthy', !(await page.evaluate(() => document.documentElement.classList.contains('save-warn'))));
    cloud.mode.failSet = true;
    await page.evaluate(() => { const { store } = window.__iv; store.set({ ...store.save, tokens: 11 }); });
    const err = await waitFor(() => page.evaluate(() => window.__iv.cloud.status.state === 'error'), 8000);
    check('a failing write shows the error state', !!err);
    await sleep(2200);
    check('...and the Home dot appears', await page.evaluate(() => document.documentElement.classList.contains('save-warn')));
    await page.screenshot({ path: SHOTS ? path.join(SHOTS, 'home-dot.png') : os.tmpdir() + '/home-dot.png' });
    await page.click('button[aria-label=Settings]'); await sleep(500);
    check('...Settings says "Save error - tap to retry"', /Save error - tap to retry/.test(await page.textContent('.save-status')));
    cloud.mode.failSet = false;
    await page.click('.save-status'); // tap to retry
    const ok = await waitFor(() => cloudSave(cloud) && cloudSave(cloud).tokens === 11, 8000);
    check('...tapping retry recovers and the account has the latest save', !!ok);
    await sleep(2200);
    check('...dot gone', !(await page.evaluate(() => document.documentElement.classList.contains('save-warn'))));
    await ctx.close();
  }

  // ---- 8. localStorage that throws (iOS pitfall): the account copy still restores progress
  {
    const cloud = makeCloud();
    const a = await newPage(browser, cloud);
    await boot(a.page);
    await a.page.evaluate(() => { const { store } = window.__iv; store.set({ ...store.save, tokens: 555 }); });
    await waitFor(() => cloud.docs.get(docPath), 8000);
    await a.ctx.close();
    const { ctx, page, errors } = await newPage(browser, cloud, undefined, { throwingStorage: true });
    await boot(page);
    check('localStorage throwing does not break boot', errors.length === 0 && (await page.evaluate(() => window.__iv.store.storageFailing)), errors.join(';'));
    const restored = await waitFor(() => page.evaluate(() => window.__iv.store.save.tokens === 555), 12000);
    check('...and the account copy restores progress', !!restored);
    await ctx.close();
  }

  await browser.close();
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  process.exit(failed.length ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(2); });
