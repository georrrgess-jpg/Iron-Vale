import { describe, expect, it } from 'vitest';
import {
  RUNE_SETS,
  CAST_PITY, CAST_PRICE, FIRST_RUNE, RUNES, RUNE_ELEMENTS, RUNE_MAX_LEVEL, RUNE_RARITIES, RUNE_WEIGHTS, TEMPER_STRIKES,
  autoSocket, bestSockets, castRune, chestRune, finishForgeIntro, forgeOpen, forgeWaiting, freshRunes, getRune, grantRune, grantRuneOnce, loadoutPower,
  markRuneSeen, mergeMods, modsOfRunes, needsForgeIntro, ownsRune, runeCopies, runeLevel, runeMissions, runeMods, runePowerPct, runeSets, runeText,
  socketCount, socketRune, socketed, syncRunes, temper, temperCost,
} from '../src/core/runes';
import { claimCollection, collectionClaimable, collectionTracks } from '../src/core/collection';
import { createNewSave, normalizeSave, parseSave, serializeSave } from '../src/core/save';
import { MISSIONS } from '../src/core/content/campaign';
import { computeOdds, makeChest, openChest } from '../src/core/chest';
import { createCombat, place, strikeCalc } from '../src/core/combat';
import { ELEMENT_MAX } from '../src/core/elements';
import { getWeapon } from '../src/core/content/items';
import { explainStrike } from '../src/core/damage_explain';
import { setup } from './combat_helpers';
import type { SaveState } from '../src/core/types';

function cleared(through: string | null): SaveState {
  const s = createNewSave(0, 3);
  const progress: SaveState['progress'] = {};
  if (through) for (const m of MISSIONS) { progress[m.id] = { cleared: true, stars: 1 }; if (m.id === through) break; }
  return { ...s, progress };
}
const own = (s: SaveState, ...ids: string[]): SaveState => ids.reduce((a, id) => grantRune(a, id, 'test').save, s);

describe('rune catalogue', () => {
  it('has 20 runes in five rarities and every element, one short sentence each', () => {
    expect(RUNES.length).toBe(20);
    expect(new Set(RUNES.map((r) => r.id)).size).toBe(20);
    for (const q of RUNE_RARITIES) expect(RUNES.some((r) => r.rarity === q)).toBe(true);
    for (const e of RUNE_ELEMENTS) expect(RUNES.filter((r) => r.element === e).length).toBeGreaterThanOrEqual(3);
    for (const r of RUNES) {
      expect(r.v.length).toBe(RUNE_MAX_LEVEL);
      for (let i = 1; i < r.v.length; i++) expect(r.v[i]).toBeGreaterThan(r.v[i - 1]);
      expect(runeText(r, 1).length).toBeLessThan(80);
      expect(runeText(r, 1)).not.toContain('{v}');
      expect(Object.keys(r.mods(r.v[0])).length).toBeGreaterThan(0);
    }
  });
  it('mythic runes are very rare', () => {
    const all = RUNE_RARITIES.reduce((a, q) => a + RUNE_WEIGHTS[q], 0);
    expect(RUNE_WEIGHTS.mythic / all).toBeLessThan(0.005);
    expect(RUNE_WEIGHTS.legendary / all).toBeLessThan(0.05);
  });
});

describe('stacking', () => {
  it('factors multiply, amounts add', () => {
    const a = mergeMods({ strikeMult: 1.1, perfectHeal: 2, elementGain: { ember: 1.1 } }, { strikeMult: 1.2, perfectHeal: 1, elementGain: { ember: 1.5, frost: 1.2 } });
    expect(a!.strikeMult).toBeCloseTo(1.32);
    expect(a!.perfectHeal).toBe(3);
    expect(a!.elementGain!.ember).toBeCloseTo(1.65);
    expect(a!.elementGain!.frost).toBeCloseTo(1.2);
  });
  it('two of an element make a pair, three make a trio', () => {
    expect(runeSets(['cinder', 'rime'])).toEqual([]);
    expect(runeSets(['cinder', 'pyre'])[0]).toMatchObject({ element: 'ember', count: 2 });
    expect(runeSets(['cinder', 'pyre', 'brand'])[0]).toMatchObject({ element: 'ember', count: 3 });
    const one = modsOfRunes([{ id: 'cinder', lv: 1 }]), two = modsOfRunes([{ id: 'cinder', lv: 1 }, { id: 'pyre', lv: 1 }]);
    expect(one?.elementGain?.ember ?? 1).toBe(1);
    expect(two!.elementGain!.ember!).toBeCloseTo(1 + RUNE_SETS.pair / 100);
  });
  it('three maxed top runes stay near +12% Power', () => {
    const top = RUNES.map((r) => runePowerPct(r, RUNE_MAX_LEVEL)).sort((a, b) => b - a).slice(0, 3).reduce((a, b) => a + b, 0);
    expect(top).toBeLessThanOrEqual(13.5);
    const s = own(cleared('c1m8'), 'cinder');
    expect(loadoutPower(autoSocket(s)).runes / 1000).toBeLessThan(0.02);
  });
});

describe('sockets', () => {
  it('two sockets, a third at the Warden level; a rune is never in two sockets', () => {
    let s = own(cleared('c1m8'), 'cinder', 'pyre');
    expect(socketCount(s)).toBe(2);
    expect(socketCount({ ...s, xp: 1_000_000 })).toBe(3);
    s = socketRune(s, 0, 'cinder'); s = socketRune(s, 1, 'pyre');
    s = socketRune(s, 1, 'cinder');
    expect(socketed(s)).toEqual(['pyre', 'cinder']);
    expect(socketRune(s, 2, 'cinder')).toBe(s);
    expect(socketRune(s, 0, 'phoenix')).toBe(s); // not owned
    s = socketRune(s, 0, null);
    expect(socketed(s)).toEqual([null, 'cinder']);
  });
  it('a hero without a set uses the last one made; Equip best raises Power and then rests', () => {
    let s = own(cleared('c1m8'), 'cinder', 'pyre', 'brand', 'edge');
    s = socketRune(s, 0, 'edge');
    expect(socketed(s, 'bast')).toEqual(['edge', null]);
    const before = loadoutPower(s).total;
    s = autoSocket(s);
    expect(loadoutPower(s).total).toBeGreaterThan(before);
    expect(new Set(socketed(s))).toEqual(new Set(['brand', 'pyre']));
    expect(bestSockets(s)).toEqual(socketed(s));
    expect(autoSocket(s)).toBe(s);
  });
  it('the Power rows add up to the total', () => {
    const s = autoSocket(own({ ...cleared('c1m8'), mastery: { gatekeeper: 30 } }, 'cinder', 'pyre'));
    const p = loadoutPower(s);
    expect(p.rows.reduce((a, r) => a + r.value, 0)).toBe(p.total);
    expect(p.rows.map((r) => r.key)).toEqual(expect.arrayContaining(['weapon', 'mastery', 'rune', 'set']));
  });
});

describe('temper', () => {
  it('costs tokens, spare copies pay strikes, and level 5 is the end', () => {
    let s = { ...own(cleared('c1m8'), 'pyre', 'pyre'), tokens: 500 };
    expect(runeCopies(s, 'pyre')).toBe(1);
    const c = temperCost(s, 'pyre');
    expect(c.copies).toBe(1);
    expect(c.tokens).toBe((TEMPER_STRIKES - 1) * c.perStrike);
    const r = temper(s, 'pyre');
    expect(r).toMatchObject({ ok: true, from: 1, to: 2, tokens: c.tokens, copies: 1 });
    expect(r.save.tokens).toBe(500 - c.tokens);
    expect(runeCopies(r.save, 'pyre')).toBe(0);
    s = r.save;
    while (runeLevel(s, 'pyre') < RUNE_MAX_LEVEL) s = temper(s, 'pyre').save;
    expect(temperCost(s, 'pyre').maxed).toBe(true);
    expect(temper(s, 'pyre').ok).toBe(false);
  });
  it('refuses without tokens or without the rune', () => {
    const s = { ...own(cleared('c1m8'), 'pyre'), tokens: 0 };
    expect(temper(s, 'pyre').ok).toBe(false);
    expect(temper(s, 'brand').ok).toBe(false);
  });
  it('the first temper is free, once', () => {
    let s = { ...syncRunes(cleared('c1m8')).save, tokens: 0 };
    expect(temperCost(s, FIRST_RUNE)).toMatchObject({ free: true, tokens: 0, affordable: true });
    s = temper(s, FIRST_RUNE).save;
    expect(runeLevel(s, FIRST_RUNE)).toBe(2);
    expect(temperCost(s, FIRST_RUNE).free).toBe(false);
  });
});

describe('sources', () => {
  it('nothing before the Chapter 1 boss; the boss opens the Forge with the first rune and the guided visit', () => {
    const early = syncRunes(cleared('c1m7'));
    expect(early.gains).toEqual([]);
    expect(forgeOpen(early.save)).toBe(false);
    const r = syncRunes(cleared('c1m8'));
    expect(ownsRune(r.save, FIRST_RUNE)).toBe(true);
    expect(forgeOpen(r.save)).toBe(true);
    expect(needsForgeIntro(r.save)).toBe(true);
    expect(forgeWaiting(r.save)).toBeGreaterThan(0);
    expect(needsForgeIntro(finishForgeIntro(r.save))).toBe(false);
    expect(freshRunes(markRuneSeen(r.save, FIRST_RUNE))).not.toContain(FIRST_RUNE);
  });
  it('an old save is paid once for the missions already cleared', () => {
    const old = cleared('c5m8');
    const a = syncRunes(old), b = syncRunes(a.save);
    expect(a.gains.length).toBe(runeMissions().filter((m) => old.progress[m]?.cleared).length);
    expect(b.gains).toEqual([]);
    expect(b.save).toBe(a.save);
    expect(syncRunes(normalizeSave(JSON.parse(JSON.stringify(a.save)))).gains).toEqual([]);
  });
  it('a one-time key pays once', () => {
    const a = grantRuneOnce(cleared('c1m8'), 'league:2', 'league');
    expect(a.gain).not.toBeNull();
    expect(grantRuneOnce(a.save, 'league:2', 'league').gain).toBeNull();
  });
  it('the chest slot never changes the item, its odds or the counters', () => {
    const shut = cleared('c1m7'), open = { ...shut, runes: { own: { cinder: { lv: 1, n: 0 } }, paid: ['m:c1m8'] } } as SaveState;
    let runes = 0;
    for (let i = 0; i < 120; i++) {
      const chest = makeChest(shut, `t${i}`, 1, 'test');
      const a = openChest({ ...shut, chests: [chest] }, chest.id, 1000 + i), b = openChest({ ...open, chests: [chest] }, chest.id, 1000 + i);
      expect(b.outcome!.itemId).toBe(a.outcome!.itemId);
      expect(b.save.tokens).toBe(a.save.tokens);
      expect(b.save.ownedWeapons).toEqual(a.save.ownedWeapons);
      expect(a.outcome!.rune).toBeUndefined();
      if (b.outcome!.rune) runes++;
    }
    expect(computeOdds(open, makeChest(open, 'x', 1, 'test'))).toEqual(computeOdds(shut, makeChest(shut, 'x', 1, 'test')));
    expect(runes).toBeGreaterThan(6); expect(runes).toBeLessThan(40);
    expect(chestRune(shut, 'vault', 1).gain).toBeNull();
    expect(chestRune(open, 'vault', 1).gain).not.toBeNull();
  });
  it('casting costs tokens and guarantees Epic or better within ten', () => {
    let s = { ...cleared('c1m8'), tokens: CAST_PRICE * 60 };
    let dry = 0;
    for (let i = 0; i < 60; i++) {
      const r = castRune(s);
      expect(r.gain).not.toBeNull();
      expect(r.save.tokens).toBe(s.tokens - CAST_PRICE);
      dry = ['common', 'rare'].includes(r.gain!.rarity) ? dry + 1 : 0;
      expect(dry).toBeLessThan(CAST_PITY);
      s = r.save;
    }
    expect(castRune(s).gain).toBeNull();
    expect(castRune({ ...cleared(null), tokens: 999 }).gain).toBeNull();
  });
});

describe('runes in battle', () => {
  it('no runes means no modifiers; the strike row says Runes and matches the damage', () => {
    expect(runeMods(cleared('c1m8'))).toBeUndefined();
    let s = own(cleared('c1m8'), 'edge');
    s = socketRune(s, 0, 'edge');
    const mods = runeMods(s)!;
    const { state, ctx } = setup({ board: ['#######.'], tray: ['M1', 'M1', 'M1'] });
    const st = place(state, ctx, 0, 7).state;
    const b = explainStrike(st, ctx.weapon, 'garrick', 'good', { mods });
    expect(b.total).toBe(strikeCalc(st, { ...ctx, mods }, 'good').damage);
    expect(b.rows.some((r) => r.label === 'Runes')).toBe(true);
    expect(b.rows.some((r) => r.label === 'Boons')).toBe(false);
  });
  it('a start-charge rune fills its meter before the first turn, and no other', () => {
    const enc = MISSIONS.flatMap((m) => m.encounters).find((e) => e.elements)!;
    const w = getWeapon('gatekeeper')!;
    const plain = createCombat(enc, { hero: 'garrick', weapon: w, maxHp: 100, seed: 5 });
    const s = createCombat(enc, { hero: 'garrick', weapon: w, maxHp: 100, seed: 5, mods: modsOfRunes([{ id: 'phoenix', lv: 1 }]) });
    expect(plain.elements?.charge.ember ?? 0).toBe(0);
    expect(s.elements!.charge.ember).toBe(ELEMENT_MAX);
    expect(s.elements!.charge.frost).toBe(0);
  });
  it('every rune resolves to a known sentence at each level', () => {
    for (const r of RUNES) for (let l = 1; l <= RUNE_MAX_LEVEL; l++) expect(runeText(r, l)).toMatch(/\d/);
  });
});

describe('save', () => {
  it('saves from before runes load, keep everything, and round-trip once runes are added', () => {
    const old = JSON.parse(JSON.stringify(cleared('c3m8')));
    delete old.runes; delete old.collection;
    const s = parseSave(JSON.stringify(old))!.save;
    expect(s.runes).toBeUndefined();
    expect(socketed(s)).toEqual([null, null]);
    expect(loadoutPower(s).runes).toBe(0);
    const paid = autoSocket(syncRunes(s).save);
    const back = parseSave(serializeSave(paid))!.save;
    expect(back.runes).toEqual(paid.runes);
    expect(socketed(back)).toEqual(socketed(paid));
  });
  it('damaged or unknown rune entries are ignored, never fatal', () => {
    const s = { ...cleared('c1m8'), runes: { own: { gone: { lv: 9, n: -3 }, pyre: { lv: 99, n: 2.7 } }, last: ['gone', 'pyre'], fresh: ['gone'] } } as unknown as SaveState;
    expect(socketed(s)).toEqual([null, 'pyre']);
    expect(runeLevel(s, 'pyre')).toBe(RUNE_MAX_LEVEL);
    expect(freshRunes(s)).toEqual([]);
    expect(getRune('gone')).toBeUndefined();
    expect(() => runeMods(s)).not.toThrow();
    expect(() => socketed({ ...s, runes: 'x' } as unknown as SaveState)).not.toThrow();
  });
});

describe('collection rewards', () => {
  it('each milestone pays once and only when reached', () => {
    const s = syncRunes({ ...cleared('c2m8'), ownedWeapons: ['gatekeeper', 'cindermaul', 'twin_fangs', 'riftbreaker', 'dawnspike', 'stormneedle'] }).save;
    const t = collectionTracks(s).find((x) => x.id === 'weapons')!;
    const ready = t.steps.find((x) => x.reached && !x.claimed)!;
    expect(ready).toBeTruthy();
    const n = collectionClaimable(s), r = claimCollection(s, ready.id)!;
    expect(r.save).not.toBe(s);
    expect(collectionClaimable(r.save)).toBe(n - 1);
    expect(claimCollection(r.save, ready.id)).toBeNull();
    const far = t.steps.find((x) => !x.reached)!;
    expect(claimCollection(s, far.id)).toBeNull();
  });
});
