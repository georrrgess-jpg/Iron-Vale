/** Rig data must cover the whole catalog: a new weapon, hero or skin without grip data fails here, never silently renders wrong. */
import { describe, it, expect } from 'vitest';
import processed from '../art/processed.json';
import { WEAPONS, HEROES, SKINS } from '../src/core/content/items';
import { ALL_POSES, HEROES_WITH_RIG, LAYOUT, STANCE, STANCE_TWEAK, WEAPON_ART, GRIP_SPAN } from '../src/ui/rig_data';
import { bodyKey, layoutFor, rigGeometry, stanceAngle } from '../src/ui/rig';

import { svgSizes } from '../src/ui/hero_art_sable';

/** Painted sprites plus the code-drawn ones (Sable), exactly as the asset registry lists them. */
const SIZES = { ...(processed as Record<string, { w: number; h: number }>), ...svgSizes() };
const FAMILIES = ['greatsword', 'twin', 'hammer', 'spear', 'bow'] as const;
const unit = (n: number) => n >= 0 && n <= 1;

describe('weapon rig data', () => {
  it('every catalog weapon has rig data of the right family, with real sprites at the recorded size', () => {
    for (const w of WEAPONS) {
      const d = WEAPON_ART[w.id];
      expect(d, `rig data for weapon ${w.id}`).toBeTruthy();
      expect(d.family, w.id).toBe(w.family);
      for (const a of [d.main, ...(d.off ? [d.off] : [])]) {
        expect(SIZES[a.key], `${w.id}: sprite ${a.key}`).toBeTruthy();
        expect({ w: a.w, h: a.h }, `${w.id}: size of ${a.key}`).toEqual({ w: SIZES[a.key].w, h: SIZES[a.key].h });
        expect(unit(a.gx) && unit(a.gy), `${w.id}: handle inside the sprite`).toBe(true);
        expect(a.len).toBeGreaterThan(0.2);
      }
      expect(!!d.off, `${w.id}: twin weapons carry a second blade for the off hand, others none`).toBe(w.family === 'twin');
      // art is drawn point-up; bows are drawn facing left and must be mirrored for a right-facing hero
      expect(!!d.main.mirror, `${w.id}: mirror flag`).toBe(w.family === 'bow');
    }
  });
  it('has no rig data for weapons that do not exist', () => {
    const ids = new Set(WEAPONS.map((w) => w.id));
    for (const id of Object.keys(WEAPON_ART)) expect(ids.has(id), `stale rig data ${id}`).toBe(true);
    for (const id of Object.keys(STANCE_TWEAK)) expect(ids.has(id), `stale stance tweak ${id}`).toBe(true);
  });
  it('every family has a stance and grip span for every pose', () => {
    for (const f of FAMILIES) {
      expect(GRIP_SPAN[f], f).toBeTruthy();
      for (const p of ALL_POSES) {
        const s = STANCE[f][p];
        expect(Number.isFinite(s.rot), `${f}/${p}`).toBe(true);
        if (f === 'twin') expect(Number.isFinite(s.offRot), `${f}/${p} needs an off-hand angle`).toBe(true);
      }
    }
  });
  it('every weapon family in the catalog is known to the rig', () => {
    for (const w of WEAPONS) expect((FAMILIES as readonly string[]).includes(w.family), w.family).toBe(true);
  });
});

describe('body hand anchors', () => {
  it('every hero has hand anchors for an idle sprite and a battle sprite', () => {
    for (const h of HEROES) {
      expect((HEROES_WITH_RIG as readonly string[]).includes(h.id), h.id).toBe(true);
      expect(LAYOUT[`${h.id}_idle`], `${h.id}_idle`).toBeTruthy();
      expect(LAYOUT[`${h.id}_battle`], `${h.id}_battle`).toBeTruthy();
      expect(LAYOUT[`${h.id}_attack`], `${h.id}_attack`).toBeTruthy();
    }
  });
  it('every body sprite has a layout at its real size, hands inside the sprite', () => {
    const bodies = Object.keys(SIZES).filter((k) => (HEROES_WITH_RIG as readonly string[]).some((h) => k.startsWith(`${h}_`)) && !k.startsWith('wpn_'));
    expect(bodies.length).toBeGreaterThan(20);
    for (const k of bodies) {
      const lay = layoutFor(k, SIZES[k]);
      expect(lay, `layout for sprite ${k} (add it to rig_data.ts LAYOUT)`).toBeTruthy();
      for (const hand of [lay!.main, lay!.off]) {
        expect(unit(hand.x) && unit(hand.y), `${k}: hand inside sprite`).toBe(true);
        expect(hand.r).toBeGreaterThan(0.02);
        expect(hand.r).toBeLessThan(0.09);
      }
    }
    for (const [k, lay] of Object.entries(LAYOUT)) expect({ w: lay.w, h: lay.h }, `recorded size of ${k}`).toEqual({ w: SIZES[k].w, h: SIZES[k].h });
  });
  it('every skin resolves to a sprite with a layout in every pose', () => {
    for (const s of SKINS) for (const p of ALL_POSES) {
      const k = bodyKey(s.hero, s.id, p);
      expect(SIZES[k], `sprite ${k} for ${s.id}/${p}`).toBeTruthy();
      expect(layoutFor(k, SIZES[k]), `layout ${k}`).toBeTruthy();
    }
  });
});

describe('every weapon x hero x skin x pose resolves', () => {
  it('places the handle on a hand, points the weapon sensibly and never throws', () => {
    let combos = 0;
    for (const s of SKINS) for (const p of ALL_POSES) for (const w of WEAPONS) {
      const g = rigGeometry({ hero: s.hero, skin: s.id, weapon: w.id, pose: p, height: 300 }, undefined);
      combos++;
      expect(g.weapons.length, `${w.id} ${s.id} ${p}`).toBe(w.family === 'twin' && !g.weapons.some((x) => x.hand2) ? 2 : 1);
      for (const pw of g.weapons) {
        expect(Number.isFinite(pw.rot) && Number.isFinite(pw.left) && Number.isFinite(pw.top)).toBe(true);
        // the handle point of the weapon image sits exactly on the hand
        expect(pw.left + pw.ox).toBeCloseTo(pw.hx, 5);
        expect(pw.top + pw.oy).toBeCloseTo(pw.hy, 5);
        expect(pw.hx).toBeGreaterThan(0); expect(pw.hx).toBeLessThan(g.W);
        expect(pw.hy).toBeGreaterThan(0); expect(pw.hy).toBeLessThan(g.H);
        // nothing points down or backwards (art is point-up, hero faces right)
        expect(pw.rot, `${w.id} ${s.id} ${p} leans back`).toBeGreaterThan(-30);
        expect(pw.rot, `${w.id} ${s.id} ${p} points down`).toBeLessThan(95);
      }
    }
    expect(combos).toBe(SKINS.length * ALL_POSES.length * WEAPONS.length);
  });
  it('two-handed holds keep the second fist inside the family grip span', () => {
    for (const w of WEAPONS.filter((x) => x.family === 'spear')) for (const hero of HEROES) for (const p of ALL_POSES) {
      const g = rigGeometry({ hero: hero.id, skin: `${hero.id}_vanguard`, weapon: w.id, pose: p, height: 300 });
      const pw = g.weapons[0];
      if (!pw.hand2) continue;
      const t = pw.oy / pw.height - Math.hypot(pw.hand2.x - pw.hx, pw.hand2.y - pw.hy) / pw.height;
      expect(t, `${w.id} ${hero.id} ${p}`).toBeGreaterThanOrEqual(GRIP_SPAN.spear[0] - 1e-6);
    }
  });
  it('mirrors bows and twin blades consistently in angle lookup', () => {
    expect(stanceAngle('twin_fangs', 'twin', 'battle', 'off')).toBe(STANCE.twin.battle.offRot);
    expect(stanceAngle('gatekeeper', 'greatsword', 'idle', 'main')).toBe(STANCE.greatsword.idle.rot);
  });
});
