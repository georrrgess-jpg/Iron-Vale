/** Sable (Frostforge update): Rimelance ability in the combat core, hero/skin data and her code-drawn rig art. */
import { describe, expect, it } from 'vitest';
import { HERO_ABILITY, RIME_UNITS, abilityReady, place, resolveStrike, strikeCalc, useAbility } from '../src/core/combat';
import { explainStrike } from '../src/core/damage_explain';
import { DEFAULT_SKIN, HEROES, SKINS, getHero, heroUnlockedByChapter } from '../src/core/content/items';
import type { CombatEvent, CombatState } from '../src/core/types';
import { ALL_POSES, LAYOUT } from '../src/ui/rig_data';
import { sableSvg, svgArtUri, svgSizes } from '../src/ui/hero_art_sable';
import { rigGeometry } from '../src/ui/rig';
import { enemy, idx, setup } from './combat_helpers';

function ok(r: { state: CombatState; events: CombatEvent[]; error?: string }) {
  expect(r.error).toBeUndefined();
  return r;
}

describe('Sable: Rimelance', () => {
  it('banks +2 Attack and +2 armor break as a named perk, and starts the cooldown', () => {
    const { state, ctx } = setup({ hero: 'sable', board: [], tray: ['M1', 'M1', 'M1'] });
    expect(HERO_ABILITY.sable).toEqual({ id: 'rime', label: 'Rimelance' });
    const r = ok(useAbility(state, ctx));
    expect(r.state.bank.strikeUnits).toBe(RIME_UNITS);
    expect(r.state.bank.armorBreak).toBe(RIME_UNITS);
    expect(r.state.bank.perkLog?.[0]).toMatchObject({ source: 'trait', units: RIME_UNITS });
    expect(r.events.map((e) => e.type)).toEqual(['perk', 'ability']);
    expect(abilityReady(r.state)).toBe(false);
    expect(useAbility(r.state, ctx).error).toBe('ability on cooldown');
  });

  it('a tray with no clears still strikes for the banked Attack, and the breakdown names it', () => {
    const { state, ctx } = setup({ hero: 'sable', board: [], tray: ['M1', 'M1', 'M1'] });
    let s = ok(useAbility(state, ctx)).state;
    for (const [slot, at] of [[0, idx(0, 0)], [1, idx(3, 3)], [2, idx(6, 6)]] as const) s = ok(place(s, ctx, slot, at)).state;
    expect(s.phase).toBe('strikeCue');
    const calc = strikeCalc(s, ctx, 'good');
    expect(calc.units).toBe(RIME_UNITS);
    const rows = explainStrike(s, ctx.weapon, 'sable', 'good');
    expect(rows.rows.some((x) => x.label === 'Rimelance' && x.value === RIME_UNITS)).toBe(true);
    const hp0 = s.enemy.hp;
    s = ok(resolveStrike(s, ctx, 'good')).state;
    expect(hp0 - s.enemy.hp).toBe(calc.damage);
    expect(calc.damage).toBeGreaterThan(0);
  });

  it('chips armor: the break points come with the Attack', () => {
    const { state, ctx } = setup({ hero: 'sable', enemy: enemy({ armor: 2 }), board: [], tray: ['M1', 'M1', 'M1'] });
    let s = ok(useAbility(state, ctx)).state;
    for (const [slot, at] of [[0, idx(0, 0)], [1, idx(3, 3)], [2, idx(6, 6)]] as const) s = ok(place(s, ctx, slot, at)).state;
    expect(strikeCalc(s, ctx, 'good').breaks).toBe(true);
    s = ok(resolveStrike(s, ctx, 'good')).state;
    expect(s.enemy.armorBroken).toBe(true);
  });
});

describe('Sable: content and art', () => {
  it('is a hero with a default skin and an unlock chapter of her own', () => {
    const h = getHero('sable')!;
    expect(h.ability.id).toBe('rime');
    expect(DEFAULT_SKIN.sable).toBe('sable_rimeguard');
    expect(SKINS.find((k) => k.id === 'sable_rimeguard')?.source).toBe('default');
    expect(heroUnlockedByChapter(h.unlockChapter)).toBe('sable');
    expect(HEROES.filter((x) => x.unlockChapter === h.unlockChapter)).toHaveLength(1);
  });

  it('draws every pose as a self-contained SVG with a layout whose hands sit inside the sprite', () => {
    const sizes = svgSizes();
    for (const p of ALL_POSES) {
      const key = `sable_${p}`;
      const svg = sableSvg(p);
      expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
      expect(svg).not.toMatch(/NaN|undefined/);
      expect(svgArtUri(key)?.startsWith('data:image/svg+xml')).toBe(true);
      const lay = LAYOUT[key];
      expect(lay, key).toBeTruthy();
      expect({ w: lay.w, h: lay.h }).toEqual({ w: sizes[key].w, h: sizes[key].h });
      for (const hand of [lay.main, lay.off]) {
        expect(hand.x).toBeGreaterThan(0); expect(hand.x).toBeLessThan(1);
        expect(hand.y).toBeGreaterThan(0); expect(hand.y).toBeLessThan(1);
      }
    }
    expect(LAYOUT.sable_idle.figH).toBeCloseTo(1, 6);
    expect(sizes.sable_idle.h).toBe(900);
    // light enough to build at startup and decode instantly: five poses under 200 KB of markup in all
    expect(Object.values(sizes).reduce((n, s) => n + s.bytes, 0)).toBeLessThan(200_000);
  });

  it('seats a weapon in her fist in every pose', () => {
    for (const p of ALL_POSES) {
      const g = rigGeometry({ hero: 'sable', skin: 'sable_rimeguard', weapon: 'gatekeeper', pose: p, height: 300 });
      expect(g.body).toBe(`sable_${p}`);
      expect(g.weapons[0].left + g.weapons[0].ox).toBeCloseTo(g.weapons[0].hx, 5);
    }
  });
});
