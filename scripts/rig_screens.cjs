#!/usr/bin/env node
/**
 * Visual check that every screen that draws a hero (title, heroes, mission preview, combat, victory, defeat, journal,
 * armory) uses the same rig. Needs the dev server.
 *   node scripts/rig_screens.cjs [outDir]
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const OUT = process.argv[2] || '/tmp/claude-0/s/019174727432/scratchpad/grip/screens';
const BASE = process.env.RIG_URL || 'http://127.0.0.1:5173/';
const COMBOS = [
  ['garrick', 'garrick_vanguard', 'gatekeeper'], ['garrick', 'garrick_kingsguard', 'dawnspike'], ['bast', 'bast_mossback', 'cindermaul'],
  ['kite', 'kite_scarlet', 'briarbow'], ['nyx', 'nyx_frostcoat', 'queens_kiss'], ['brann', 'brann_tusker', 'twin_fangs'],
];
const SCREENS = [['title', {}], ['heroes', {}], ['preview', { missionId: 'c1m1' }], ['combat', { missionId: 'c1m1' }], ['victory', { chestOnly: true }], ['defeat', { missionId: 'c1m1' }], ['journal', {}], ['armory', {}]];
(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  await page.goto(BASE);
  await page.waitForFunction(() => window.__iv && window.__iv.app, null, { timeout: 20000 });
  for (const [hero, skin, weapon] of COMBOS) {
    for (const [name, params] of SCREENS) {
      await page.evaluate(([hero, skin, weapon, name, params]) => {
        const { store, app } = window.__iv;
        const s = store.save;
        store.set({ ...s, loadout: { hero, skin, weapon }, activeEncounter: null,
          unlockedHeroes: [...new Set([...s.unlockedHeroes, hero])], ownedWeapons: [...new Set([...s.ownedWeapons, weapon])], ownedSkins: [...new Set([...s.ownedSkins, skin])],
          heroLoadouts: { ...s.heroLoadouts, [hero]: { weapon, skin } } });
        app.reset(name, params);
      }, [hero, skin, weapon, name, params]);
      await page.waitForTimeout(name === 'combat' ? 1400 : 900);
      await page.screenshot({ path: path.join(OUT, `${hero}_${weapon}_${name}.png`) });
    }
  }
  await b.close();
  console.log('done', OUT);
})();
