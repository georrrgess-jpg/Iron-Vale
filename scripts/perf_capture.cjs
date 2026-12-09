const { chromium, devices } = require('playwright');
const stats = a => { a = a.slice().sort((x, y) => x - y); const q = p => a[Math.min(a.length - 1, Math.floor(p * a.length))]; return { n: a.length, median: +q(.5).toFixed(1), p95: +q(.95).toFixed(1), p99: +q(.99).toFixed(1), over33: a.filter(x => x > 33.4).length }; };
(async () => {
  const b = await chromium.launch(); const out = {};
  for (const throttle of [1, 4]) {
    const c = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    const p = await c.newPage(); const cdp = await c.newCDPSession(p);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle });
    await p.addInitScript(() => { window.__ft = []; let l = 0; const f = t => { if (l) window.__ft.push(t - l); l = t; requestAnimationFrame(f); }; requestAnimationFrame(f); });
    const t0 = Date.now();
    await p.goto('http://127.0.0.1:5173/'); await p.waitForTimeout(4000);
    const startup = await p.evaluate(() => window.__ft.splice(0));
    // fresh save → home → combat
    await p.evaluate(() => { const { app } = window.__iv; app.reset('home'); }); await p.waitForTimeout(1500);
    const home = await p.evaluate(() => window.__ft.splice(0));
    await p.evaluate(() => { const { store, app } = window.__iv; store.set({ ...store.save, activeEncounter: null }); app.reset('combat', { missionId: 'c1m2' }); });
    await p.waitForFunction(() => window.__cb && document.querySelector('.slot .piece'), null, { timeout: 15000 }); await p.waitForTimeout(1500);
    await p.evaluate(() => window.__ft.splice(0));
    // drag a tray piece around the board for 3 s
    const piece = await p.$('.slot .piece');
    const board = await p.$('.board');
    let drag = [];
    if (piece && board) {
      const pb = await piece.boundingBox(), bb = await board.boundingBox();
      await p.touchscreen.tap; // noop
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pb.x + pb.width / 2, y: pb.y + pb.height / 2 }] });
      for (let i = 0; i < 90; i++) { const x = bb.x + bb.width * (0.2 + 0.6 * Math.abs(Math.sin(i / 15))), y = bb.y + bb.height * (0.3 + 0.4 * Math.abs(Math.cos(i / 20))); await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] }); await p.waitForTimeout(30); }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
      drag = await p.evaluate(() => window.__ft.splice(0));
    }
    out[`cpu${throttle}x`] = { startup: stats(startup), home: stats(home), drag: drag.length ? stats(drag) : 'no piece found' };
    await c.close();
  }
  console.log(JSON.stringify(out, null, 1)); await b.close();
})();
