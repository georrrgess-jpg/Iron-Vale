import { describe, expect, it } from 'vitest';
import { WEAPONS, HEROES } from '../src/core/content/items';
import { TRIALS } from '../src/core/trials';
import { HAMMER_MAX_CHARGES } from '../src/core/combat';

/** Player-facing rules copy must match the core rules (F-04) and use one term for bonus units (F-24). */
describe('rules copy', () => {
  it(`hammer text agrees with HAMMER_MAX_CHARGES = ${HAMMER_MAX_CHARGES} (released once per tray)`, () => {
    const hammers = WEAPONS.filter((w) => w.family === 'hammer');
    expect(hammers.length).toBeGreaterThan(0);
    for (const w of hammers) {
      expect(w.description, w.id).not.toMatch(/up to [2-9]|two charges|[2-9] charges|Build charges/i);
      expect(w.description, w.id).toMatch(new RegExp(`${HAMMER_MAX_CHARGES} charge`));
      expect(w.description, w.id).toMatch(/once per tray/);
    }
    const tip = TRIALS.find((t) => t.weaponId === 'cindermaul')!.tip;
    expect(tip).toMatch(new RegExp(`${HAMMER_MAX_CHARGES} charge`));
    expect(tip).not.toMatch(/up to [2-9]|[2-9] charges/);
  });

  it('bonus units are called "Attack", never "strike", in item text and trial tips', () => {
    const texts = [...WEAPONS.map((w) => [w.id, w.description]), ...TRIALS.map((t) => [t.id, `${t.goal} ${t.tip}`]),
      ...HEROES.map((h) => [h.id, h.ability.description])];
    for (const [id, text] of texts) expect(text, id).not.toMatch(/\+\d+ strike|bonus strike|adds a strike|Bellbreaker strike/i);
  });
});
