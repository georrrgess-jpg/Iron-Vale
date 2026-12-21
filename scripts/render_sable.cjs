/**
 * Publish Sable's code-drawn poses (SABLE_PUBLISHED) as painted bitmaps (public/assets/img/sable_<pose>.webp).
 *
 *   node scripts/render_sable.cjs [outDir=public/assets/img]
 *
 * 1. dumps every pose SVG from src/ui/hero_art_sable.ts (via tsx),
 * 2. rasterises each at 2x in headless Chromium (Playwright, transparent background),
 * 3. runs scripts/paint_sable.py: downsample to the layout size, bloom on the runes, canvas grain, webp,
 * 4. updates art/processed.json with the sizes (they must equal the rig layouts; tests/sable.test.ts checks).
 */
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require('/opt/node-tools/node_modules/playwright')); }

const ROOT = path.resolve(__dirname, '..');
const OUT = path.resolve(process.argv[2] || path.join(ROOT, 'public/assets/img'));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sable-'));

(async () => {
  const dump = `import { SABLE_PUBLISHED, sableSvg } from './src/ui/hero_art_sable';\nimport { writeFileSync } from 'fs';\nfor (const p of SABLE_PUBLISHED) writeFileSync(${JSON.stringify(tmp)} + '/sable_' + p + '.svg', sableSvg(p));\n`;
  const dumpFile = path.join(ROOT, `.sable_dump_${process.pid}.ts`);
  fs.writeFileSync(dumpFile, dump);
  try { execFileSync('npx', ['tsx', dumpFile], { cwd: ROOT, stdio: 'inherit' }); } finally { fs.unlinkSync(dumpFile); }

  const b = await chromium.launch();
  const page = await b.newPage({ deviceScaleFactor: 2 });
  const sizes = {};
  for (const f of fs.readdirSync(tmp).filter((x) => x.endsWith('.svg')).sort()) {
    const svg = fs.readFileSync(path.join(tmp, f), 'utf8');
    const m = /width="(\d+)" height="(\d+)"/.exec(svg);
    sizes[f.slice(0, -4)] = { w: Number(m[1]), h: Number(m[2]) };
    await page.setContent(`<html><body style="margin:0;background:transparent">${svg}</body></html>`);
    await (await page.$('svg')).screenshot({ path: path.join(tmp, f.replace('.svg', '.png')), omitBackground: true });
  }
  await b.close();

  for (const [k, s] of Object.entries(sizes)) {
    execFileSync('python3', ['-I', path.join(__dirname, 'paint_sable.py'), path.join(tmp, k + '.png'), path.join(OUT, k + '.webp'), String(s.w), String(s.h)], { stdio: 'inherit' });
  }
  execFileSync('python3', ['-I', path.join(__dirname, 'paint_sable.py'), '--register', path.join(ROOT, 'art/processed.json'), ...Object.keys(sizes).map((k) => path.join(OUT, k + '.webp'))], { stdio: 'inherit' });
  fs.rmSync(tmp, { recursive: true, force: true });
})();
