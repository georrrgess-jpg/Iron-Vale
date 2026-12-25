import { describe, it, expect, vi } from 'vitest';
import { gfx } from '../src/gfx/bus';
import { ATMOS, FAMILY, FOE_TUNE, HERO_TUNE, ULT } from '../src/gfx/tuning';
import { Actor, NX, NY, boneWeight, gridIndices, type Look } from '../src/gfx/actor';
import { parseColor, parseFilter } from '../src/gfx/gl';
import { HEROES_WITH_RIG, LAYOUT, WEAPON_ART } from '../src/ui/rig_data';
import processed from '../art/processed.json';

const look = (key: string, float = 0): Look => ({ body: key, W: 160, H: 170, tune: HERO_TUNE[key] ?? FOE_TUNE[key], weapons: [], cm: parseFilter('').m, hz: 0.3, breath: 1, mass: 1, float, hot: 0, tall: 170 });

describe('living stage tables', () => {
  it('tunes every hero pose, every painted foe, every weapon family and every chapter', () => {
    for (const k of Object.keys(LAYOUT)) if (/^[a-z]+_(battle|attack|guard|idle|victory)$/.test(k)) expect(HERO_TUNE[k], k).toBeTruthy();
    for (const k of Object.keys(processed)) if (k.startsWith('enemy_')) expect(FOE_TUNE[k], k).toBeTruthy();
    for (const w of Object.values(WEAPON_ART)) expect(FAMILY[w.family]).toBeTruthy();
    for (let c = 1; c <= 11; c++) expect(ATMOS[c]?.air.length).toBeGreaterThan(0);
    for (const h of HEROES_WITH_RIG) expect(ULT[h]).toBeTruthy();
  });
});

describe('deformation', () => {
  const run = (a: Actor, s: number) => { for (let t = 0; t < s; t += 1 / 60) a.update(1 / 60); };
  it('keeps the feet planted while the body breathes, for every figure', () => {
    for (const key of [...Object.keys(HERO_TUNE), ...Object.keys(FOE_TUNE)]) {
      const a = new Actor('hero'); a.clock = 0; a.setLook(look(key));
      let foot = 0;
      const u = a.look!.tune.foot;
      for (let i = 0; i < 40; i++) {
        run(a, 0.1);
        const p = a.at(u, 1, [0, 0]);
        foot = Math.max(foot, Math.hypot(p[0], p[1]));
      }
      expect(foot, `${key} slides`).toBeLessThan(14); // a robe hem may sway, a stance may not walk
    }
  });
  it('settles after a heavy blow and never turns to jelly', () => {
    const a = new Actor('foe'); a.setLook(look('garrick_battle'));
    a.kick({ x: 700, lean: 5, sq: 4 });
    let peak = 0;
    for (let i = 0; i < 90; i++) { a.update(1 / 60); peak = Math.max(peak, Math.abs(a.ch.sq)); }
    expect(peak).toBeLessThan(0.35);
    run(a, 0.6);
    expect(Math.abs(a.ch.x) + Math.abs(a.ch.lean) * 100 + Math.abs(a.ch.sq) * 100).toBeLessThan(2);
  });
  it('survives a long stall without exploding', () => {
    const a = new Actor('foe'); a.setLook(look('nyx_battle'));
    a.kick({ x: 900, lean: 6 }); a.update(0.06); a.update(0.06); a.update(0.06);
    const g = a.deform();
    expect(g.every((v) => Number.isFinite(v) && Math.abs(v) < 2000)).toBe(true);
    expect(gridIndices().length).toBe((NX - 1) * (NY - 1) * 6);
  });
  it('cues reach their pose on time', () => {
    const a = new Actor('hero'); a.setLook(look('garrick_attack'));
    a.to({ x: 80, wr: 20 }, 140); run(a, 0.16);
    expect(a.base.x).toBeCloseTo(80, 5); expect(a.atRest).toBe(true);
  });
  it('joints fade to nothing at their rim', () => {
    const b = HERO_TUNE.garrick_battle.bones[0];
    expect(boneWeight(b, b.cx, b.cy)).toBe(1);
    expect(boneWeight(b, b.cx + b.rx, b.cy)).toBe(0);
  });
});

describe('colour grades', () => {
  const apply = (css: string, c: number[]) => { const m = parseFilter(css).m; return [0, 1, 2].map((r) => m[r * 4] * c[0] + m[r * 4 + 1] * c[1] + m[r * 4 + 2] * c[2] + m[r * 4 + 3]); };
  it('matches the CSS filter maths', () => {
    expect(apply('', [0.2, 0.5, 0.8]).map((v) => +v.toFixed(3))).toEqual([0.2, 0.5, 0.8]);
    expect(apply('brightness(1.2)', [0.5, 0.5, 0.5])[0]).toBeCloseTo(0.6);
    expect(apply('contrast(2)', [0.75, 0.5, 0.25])).toEqual([1, 0.5, 0]);
    const g = apply('grayscale(1)', [1, 0, 0]); expect(g[0]).toBeCloseTo(0.213); expect(g[2]).toBeCloseTo(0.213);
    const h = apply('hue-rotate(360deg)', [0.2, 0.4, 0.6]); expect(h[0]).toBeCloseTo(0.2, 2); expect(h[2]).toBeCloseTo(0.6, 2);
  });
  it('turns a coloured drop shadow into a glow and ignores dark ones', () => {
    expect(parseFilter('hue-rotate(170deg) drop-shadow(0 0 3px #62D8FF)').glow?.[2]).toBe(1);
    expect(parseFilter('drop-shadow(0 6px 6px rgba(0,0,0,.45))').glow).toBeNull();
    expect(parseColor('rgba(255,106,44,.9)')).toEqual([1, 106 / 255, 44 / 255, 0.9]);
  });
});

describe('effects bus', () => {
  it('is silent with no stage, and one broken stage never stops the fight', () => {
    expect(() => gfx.emit('break', {})).not.toThrow();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined), seen: string[] = [];
    const a = gfx.on(() => { throw new Error('boom'); }), b = gfx.on((e) => { seen.push(e); });
    gfx.emit('phase', { index: 1 }); a(); b(); gfx.emit('phase', { index: 2 });
    expect(seen).toEqual(['phase']); expect(gfx.active).toBe(false); warn.mockRestore();
  });
});
