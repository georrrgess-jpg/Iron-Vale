#!/usr/bin/env node
/**
 * Weapon/hero/pose contact sheets (Playwright). Needs the dev server (npx vite --port 5173).
 *   node scripts/rig_sheet.cjs [--out DIR] [--hero garrick,bast] [--family sword,..] [--skins] [--flip] [--h 360] [--dpr 2] [--no-debug] [--w id,id]
 * One PNG per hero(+skin) x family (rows = weapons, columns = poses that draw their own sprite, red/blue = main/off hand,
 * green/yellow = weapon handle points). --skins also renders every skin that has its own sprites.
 */
const path = require('path');
const fs = require('fs');
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i < 0 ? d : (process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : true); };
const OUT = arg('out', '/tmp/claude-0/s/019174727432/scratchpad/grip/sheets');
const HEROES = String(arg('hero', 'garrick,bast,kite,vela,brann,nyx')).split(',');
const FAMS = String(arg('family', 'greatsword,hammer,spear,bow,twin')).split(',');
const FLIP = !!arg('flip', false);
const H = Number(arg('h', 360)), DPR = Number(arg('dpr', 2));
const DEBUG = !arg('no-debug', false);
const WIDS = arg('w', '');
const POSES = arg('poses', '');
const BASE = process.env.RIG_URL || 'http://127.0.0.1:5173';
const root = path.join(__dirname, '..');
const items = fs.readFileSync(path.join(root, 'src/core/content/items.ts'), 'utf8');
const skinRows = [...items.matchAll(/id: '([a-z_]+)', hero: '([a-z]+)'/g)].map((m) => ({ id: m[1], hero: m[2] }));
const sprites = new Set(fs.readdirSync(path.join(root, 'public/assets/img')).map((f) => f.replace(/\.webp$/, '')));
const DEF = { garrick: 'garrick_vanguard', bast: 'bast_mossback', kite: 'kite_scarlet', vela: 'vela_lamplighter', brann: 'brann_tusker', nyx: 'nyx_frostcoat' };
(async () => {
  const { chromium } = require('playwright');
  fs.mkdirSync(OUT, { recursive: true });
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1800, height: 1200 }, deviceScaleFactor: DPR });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  const jobs = [];
  for (const hero of HEROES) {
    const skins = [DEF[hero]];
    if (arg('skins', false)) for (const s of skinRows) if (s.hero === hero && s.id !== DEF[hero] && [...sprites].some((k) => k.startsWith(hero + '_' + s.id.replace(/^[a-z]+_/, '') + '_'))) skins.push(s.id);
    for (const skin of skins) for (const fam of (WIDS ? ['custom'] : FAMS)) jobs.push({ hero, skin, fam });
  }
  for (const j of jobs) {
    const qs = new URLSearchParams({ hero: j.hero, skin: j.skin, h: String(H), flip: FLIP ? '1' : '0', debug: DEBUG ? '1' : '0' });
    if (WIDS) qs.set('w', WIDS); else qs.set('family', j.fam);
    if (POSES) qs.set('poses', POSES);
    if (arg('all', false)) qs.set('all', '1');
    await page.goto(`${BASE}/rigsheet.html?${qs}`);
    await page.waitForFunction(() => window.__ready === true);
    await page.evaluate(() => Promise.all([...document.images].map((i) => (i.complete ? 0 : new Promise((r) => { i.onload = i.onerror = r; })))));
    const el = await page.$('#root');
    const f = path.join(OUT, `${j.hero}_${j.skin.replace(/^[a-z]+_/, '')}_${j.fam}${FLIP ? '_flip' : ''}.png`);
    await el.screenshot({ path: f });
    console.log(f);
  }
  await b.close();
})();
