const { chromium } = require('playwright');
const url = process.argv[2], rate = +process.argv[3] || 4, runs = +process.argv[4] || 5;
const q = (a, p) => a[Math.min(a.length - 1, Math.floor(p * a.length))];
(async () => {
  const b = await chromium.launch();
  const all = { strike: [], guard: [] };
  for (const kind of ['strike', 'guard']) {
    const c = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    const p = await c.newPage(); const cdp = await c.newCDPSession(p);
    await p.goto(url); await p.waitForFunction(() => window.__iv && window.__iv.app);
    await p.evaluate(() => { const { store, app } = window.__iv; store.set({ ...store.save, activeEncounter: null, flags: { ...store.save.flags, 'tut:strike': true, 'tut:defense': true } }); app.reset('combat', { missionId: 'c1m3' }); });
    await p.waitForFunction(() => window.__cb && window.__cb.devSweep && document.querySelector('.board .cell'));
    await p.waitForTimeout(1500);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate });
    for (let r = 0; r < runs; r++) {
      const fr = await p.evaluate(async ({ kind }) => {
        const dts = []; let last = 0, run = true; const t0 = performance.now(); window.__ev = []; const f = (t) => { if (last) { dts.push(t - last); if (t - last > 40) window.__ev.push(['long', Math.round(t - last), Math.round(t - t0)]); } last = t; if (run) requestAnimationFrame(f); }; requestAnimationFrame(f);
        const hits = kind === 'guard' ? 3 : 1; let done = false, k = 0; const tg = [0.5, 0.45, 0.2];
        window.__cb.devSweepEnd();
        window.__cb.devSweep({ kind: kind === 'guard' ? 'defense' : 'strike', hits }).then(() => { done = true; });
        await new Promise((res) => { setTimeout(res, 9000); const loop = () => { if (done) return res(); const v = window.__cb.timing(); const btn = document.querySelector('.tbtn'); if (v && btn && v.stage === 'sweep' && v.hold === null && k < hits) { const hit = v.leg === 0 ? v.cursor >= tg[k] : v.cursor <= tg[k]; if (hit) { window.__ev.push(['tap'+k, 0, Math.round(performance.now() - t0)]); btn.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', pointerId: 9 + k, isPrimary: true })); k++; } } requestAnimationFrame(loop); }; requestAnimationFrame(loop); });
        await new Promise((r2) => setTimeout(r2, 450));
        run = false; if (window.__showEv) console.log(JSON.stringify(window.__ev)); window.__lastEv = window.__ev; return dts;
      }, { kind });
      all[kind].push(...fr); if (process.env.EV) console.log(kind, JSON.stringify(await p.evaluate(() => window.__lastEv)));
      await p.waitForTimeout(600);
    }
    await c.close();
  }
  const out = {};
  for (const k of ['strike', 'guard']) { const a = all[k].slice().sort((x, y) => x - y); out[k] = { n: a.length, p50: +q(a, .5).toFixed(1), p95: +q(a, .95).toFixed(1), max: +a[a.length - 1].toFixed(1), over50: a.filter((x) => x > 50).length }; }
  console.log(url, rate + 'x', JSON.stringify(out));
  await b.close();
})();
