/**
 * Smoke test of the published single-file game under the host's content security policy.
 *   node scripts/smoke_single.cjs [path/to/index.html] [--shots dir] [--kbps n] [--noblob 1]
 * Fails (exit 1) on any page error, external request, broken image, undecoded music cue or late start.
 * --noblob 1 forbids blob: images, to prove the data: fallback of assets.ts.
 * --kbps throttles the download (0 = off), so the time to interactive covers a real network.
 */
const path = require('path');
const fs = require('fs');
const http = require('http');
let pw; try { pw = require('playwright'); } catch { pw = require('/opt/node-tools/node_modules/playwright'); }
const { chromium, devices } = pw;

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(n); return i < 0 ? d : args.splice(i, 2)[1]; };
const shots = opt('--shots', '');
const kbps = Number(opt('--kbps', 0));
const noBlob = !!opt('--noblob', '');
const file = path.resolve(args[0] || path.join(__dirname, '..', 'dist-single', 'index.html'));
const html = fs.readFileSync(file);
const CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:" + (noBlob ? '' : ' blob:') + "; media-src data: blob:; font-src data:; connect-src 'none'";
const TTI_MAX = 9000;

(async () => {
  const server = http.createServer((q, r) => {
    r.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': CSP });
    if (!kbps) { r.end(html); return; }
    let o = 0; const step = Math.round(kbps * 1024 / 8 / 50);           // 50 slices a second
    const t = setInterval(() => { r.write(html.subarray(o, o += step)); if (o >= html.length) { clearInterval(t); r.end(); } }, 20);
    r.on('close', () => clearInterval(t));
  }).listen(0, '127.0.0.1');
  await new Promise((ok) => server.on('listening', ok));
  const url = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ ...devices['iPhone 13'] })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.text()) && !(noBlob && /blob:/.test(m.text()))) errors.push('console ' + m.text()); });
  page.on('request', (r) => { const u = r.url(); if (!/^(data|blob):/.test(u) && !u.startsWith(url)) errors.push('external ' + u.slice(0, 80)); });
  // Interactive = document parsed, splash gone, title art decoded.
  await page.addInitScript(() => {
    const t = setInterval(() => {
      const b = document.getElementById('boot');
      if (!window.__iv || (b && !b.classList.contains('out')) || document.readyState === 'loading') return;
      window.__tti = Math.round(performance.now()); clearInterval(t);
    }, 16);
  });
  await page.goto(url, { waitUntil: 'load', timeout: 180000 });
  const tti = await page.waitForFunction(() => window.__tti, null, { timeout: 60000 }).then((h) => h.jsonValue()).catch(() => 0);
  const nav = await page.evaluate(() => { const n = performance.getEntriesByType('navigation')[0]; return { parsed: Math.round(n.domInteractive), fcp: Math.round(performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? 0) }; });
  const shot = async (n) => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await page.screenshot({ path: path.join(shots, n + '.png') }); } };
  const broken = new Set();
  const look = async (where) => {
    const bad = await page.evaluate(async () => {
      const ims = [...document.images].filter((i) => i.getAttribute('src'));
      await Promise.all(ims.map((i) => (i.complete ? 0 : new Promise((r) => { i.onload = i.onerror = r; setTimeout(r, 3000); }))));
      return { n: ims.length, bad: ims.filter((i) => !i.naturalWidth).map((i) => i.src.slice(0, 40)), empty: [...document.images].filter((i) => i.getAttribute('src') === '').map((i) => i.className || i.parentElement?.className || 'img') };
    });
    bad.bad.forEach((b) => broken.add(where + ' ' + b));
    bad.empty.forEach((c) => broken.add(`${where} empty src in .${String(c).replace(/ /g, '.')}`));
    await shot(where);
    return `${where}:${bad.n}`;
  };
  await page.waitForTimeout(1500);
  const seen = [await look('title')];
  // Real taps: the first unlocks sound (and skips the title's entrance), then Home.
  for (let i = 0; i < 2; i++) { await page.mouse.click(195, 300); await page.waitForTimeout(700); }
  await page.evaluate(() => window.__iv.app.reset('home')); await page.waitForTimeout(1500);
  seen.push(await look('home'));
  for (const s of ['campaign', 'armory', 'heroes', 'journal', 'league']) {
    await page.evaluate((r) => { const { app, store } = window.__iv; store.set({ ...store.save, activeEncounter: null }); app.reset('home'); app.push(r); }, s);
    await page.waitForTimeout(900);
    seen.push(await look(s));
  }
  await page.evaluate(() => { const { app } = window.__iv; app.reset('combat', { missionId: 'c1m1' }); });
  await page.waitForTimeout(3500);
  seen.push(await look('combat'));
  const kept = await page.evaluate(() => [document.querySelectorAll('[id^="iv:img/"]').length, [...document.images].filter((i) => i.src.startsWith('blob:')).length]);
  const audio = await page.evaluate(() => JSON.parse(JSON.stringify(window.__iv.audioState())));
  const text = JSON.stringify(audio);
  // Every sound block and every packed clip decodes, straight from the page's own data.
  const sound = await page.evaluate(async () => {
    const ctx = new OfflineAudioContext(1, 8, 44100);
    const out = { ok: 0, bad: [] };
    const pack = window.__IV_PACK || {};
    const read = (el) => {
      const t = el.textContent;
      if (el.dataset.e !== '91') { const b = atob(t.slice(t.indexOf(',') + 1)); return Uint8Array.from(b, (c) => c.charCodeAt(0)); }
      const abc = []; for (let c = 0x21; c < 0x7f; c++) if (c !== 0x26 && c !== 0x3c && c !== 0x5c) abc[c] = abc.filter((x) => x !== undefined).length;
      const o = new Uint8Array(+el.dataset.n); let a = 0, n = 0, j = 0;
      for (let i = 0; j < o.length; i += 2) { a |= (abc[t.charCodeAt(i)] + abc[t.charCodeAt(i + 1)] * 91) << n; n += 13; while (n >= 8 && j < o.length) { o[j++] = a & 255; a >>>= 8; n -= 8; } }
      return o;
    };
    const jobs = [];
    for (const el of document.querySelectorAll('[id^="iv:audio/"]')) {
      const key = el.id.slice(3), bytes = read(el), parts = Object.entries(pack).filter(([, p]) => p[0] === key);
      if (parts.length) for (const [k, [, off, len]] of parts) jobs.push([k, bytes.slice(off, off + len)]); else jobs.push([key, bytes]);
    }
    for (const [k, b] of jobs) { try { const buf = await ctx.decodeAudioData(b.buffer); if (buf.duration > 0.02) out.ok++; else out.bad.push(k); } catch { out.bad.push(k); } }
    return out;
  });
  await browser.close(); server.close();
  const fails = [];
  if (errors.length) fails.push('errors');
  if (broken.size) fails.push('broken images');
  if (!/mus_/.test(text)) fails.push('no music cue');
  if (!sound.ok || sound.bad.length) fails.push('sound');
  if (!kbps && (!tti || tti > TTI_MAX)) fails.push('slow start');
  console.log(`file       ${file} ${(html.length / 1e6).toFixed(2)} MB`);
  console.log(`start      first paint ${nav.fcp} ms, parsed ${nav.parsed} ms, interactive ${tti} ms${kbps ? ` at ${kbps} kbps` : ''}`);
  console.log(`images     ${seen.join(' ')}  broken ${broken.size} ${[...broken].slice(0, 6).join('; ')}`);
  console.log(`art        ${kept[0]} blocks not used yet, ${kept[1]} blob images on screen`);
  console.log(`music      ${text.slice(0, 220)}`);
  console.log(`sounds     ${sound.ok} decoded, bad ${sound.bad.length} ${sound.bad.slice(0, 5).join(' ')}`);
  console.log(`errors     ${errors.length} ${errors.slice(0, 5).join(' | ')}`);
  console.log(fails.length ? 'FAIL ' + fails.join(', ') : 'PASS');
  process.exit(fails.length ? 1 : 0);
})();
