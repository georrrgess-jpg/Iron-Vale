import { describe, expect, it } from 'vitest';
import {
  BACKUP_KEY, SAVE_KEY, SAVE_VERSION, createNewSave, loadSave, parseSave, validateSave, type StorageAdapter,
} from '../src/core/save';
import { allocateTx, canPursue, completeMission, pursuitCandidates, pursuitInfo, reconcileMilestones, setPursuit } from '../src/core/progression';
import { CHAPTER_BOUNTY_TOKENS, STAR_MILESTONE_TOKENS } from '../src/core/balance';
import { MISSIONS } from '../src/core/content/campaign';
import type { SaveState } from '../src/core/types';

function memStorage(init: Record<string, string> = {}): StorageAdapter & { data: Map<string, string> } {
  const data = new Map(Object.entries(init));
  return { data, get: (k) => data.get(k) ?? null, set: (k, v) => void data.set(k, v) };
}
const STATS = { perfectStrikes: 0, perfectGuards: 0, maxLinesOneTray: 1, maxLinesOnePlacement: 1, damageTaken: 0, turns: 5 };
function clearThrough(s: SaveState, lastId: string): SaveState {
  for (const m of MISSIONS) {
    const t = allocateTx(s);
    s = completeMission(t.save, m.id, { txId: t.txId, hpFraction: 1, stats: STATS }).save;
    if (m.id === lastId) break;
  }
  return s;
}
/** A v3-shaped raw save (what the previous build wrote). */
function asV3(s: SaveState): Record<string, unknown> {
  const { entitlements: _e, contracts: _c, ...rest } = s;
  return { ...rest, version: 3 };
}

describe('save v4 migration', () => {
  it('fresh v4 saves validate and carry empty v4 fields', () => {
    const s = createNewSave(1, 2);
    expect(SAVE_VERSION).toBe(5);
    expect(validateSave(s)).toEqual([]);
    expect(s.entitlements).toEqual([]);
    expect(s.contracts).toEqual({ progress: {}, runs: {}, seen: {} });
  });

  it('fresh v3 save: nothing granted, nothing lost', () => {
    const v3 = asV3(createNewSave(1, 2));
    const r = parseSave(JSON.stringify(v3))!;
    expect(r.migrated).toBe(true);
    expect(r.save.tokens).toBe(0);
    expect(r.save.entitlements).toEqual([]);
    expect(r.save.flags.migratedV4).toBe(true);
  });

  it('partial progress: owned fixed rewards are marked fulfilled without compensation', () => {
    const played = clearThrough(createNewSave(1, 3), 'c1m4');
    const v3 = { ...asV3(played), tokens: 7, mastery: { cindermaul: 2 } };
    const s = parseSave(JSON.stringify(v3))!.save;
    expect(s.tokens).toBe(7);
    expect(s.mastery).toEqual({ cindermaul: 2 });
    expect(s.entitlements).toEqual(expect.arrayContaining(['ms.c1m3.weapon.cindermaul.v1', 'ms.c1m4.skin.garrick_blackguard.v1']));
    expect(s.ownedWeapons.filter((w) => w === 'cindermaul')).toHaveLength(1);
    expect(s.chests).toEqual(played.chests);
    expect(s.claimedTx).toEqual(played.claimedTx);
  });

  it('a met condition with a missing item is repaired once (no duplicate on re-run)', () => {
    const played = clearThrough(createNewSave(1, 3), 'c1m3');
    const v3 = { ...asV3(played), ownedWeapons: ['gatekeeper', 'twin_fangs'] };
    const s = parseSave(JSON.stringify(v3))!.save;
    expect(s.ownedWeapons).toContain('cindermaul');
    expect(reconcileMilestones(s).save).toBe(s);
  });

  it('completed chapters receive the new chapter bounty exactly once', () => {
    const played = clearThrough(createNewSave(1, 4), 'c2m8');
    const v3 = { ...asV3(played), tokens: 11 };
    const s = parseSave(JSON.stringify(v3))!.save;
    // + the Frostforge 12-star milestones of both chapters (clearThrough earns every star)
    expect(s.tokens).toBe(11 + CHAPTER_BOUNTY_TOKENS[0] + CHAPTER_BOUNTY_TOKENS[1] + STAR_MILESTONE_TOKENS.half(1) + STAR_MILESTONE_TOKENS.half(2));
    expect(s.entitlements).toEqual(expect.arrayContaining(['ms.c1m8.bounty.v1', 'ms.c2m8.bounty.v1', 'ms.c1m8.hero.bast.v1', 'ms.c2m8.weapon.rosethorn_pike.v1']));
    expect(s.unlockedHeroes).toEqual(['garrick', 'bast', 'kite']);
    // the live path grants the bounty on a first boss clear, and never on a replay
    const t = allocateTx(s);
    const replay = completeMission(t.save, 'c1m8', { txId: t.txId, hpFraction: 1, stats: STATS });
    expect(replay.summary.bountyTokens).toBe(0);
  });

  it('live first boss clear reports the bounty', () => {
    const s = clearThrough(createNewSave(1, 5), 'c1m7');
    const t = allocateTx(s);
    const r = completeMission(t.save, 'c1m8', { txId: t.txId, hpFraction: 1, stats: STATS });
    expect(r.summary.bountyTokens).toBe(CHAPTER_BOUNTY_TOKENS[0]);
    expect(r.save.tokens).toBe(s.tokens + CHAPTER_BOUNTY_TOKENS[0]);
  });

  it('the unopened tutorial chest counts as the Wolffangs entitlement', () => {
    const played = clearThrough(createNewSave(1, 6), 'c1m1');
    expect(played.chests[0].tutorial).toBe('twin_fangs');
    const s = parseSave(JSON.stringify(asV3(played)))!.save;
    expect(s.ownedWeapons).not.toContain('twin_fangs');
    expect(s.chests).toHaveLength(1);
    expect(s.entitlements).toContain('ms.c1m1.tutorial.twin_fangs.v1');
  });

  it('interrupted migration: migrating the same raw input twice gives the same result; a backup is kept', () => {
    const raw = JSON.stringify({ ...asV3(clearThrough(createNewSave(1, 7), 'c1m8')), tokens: 3 });
    const st = memStorage({ [SAVE_KEY]: raw });
    // first launch is interrupted after migrating in memory but before the write lands
    const first = parseSave(raw)!.save;
    const l = loadSave(st, 0, 0);
    expect(l.status).toBe('migrated');
    expect(l.save).toEqual(first);
    expect(st.data.get(BACKUP_KEY)).toBe(raw);
    expect(JSON.parse(st.data.get(SAVE_KEY)!).version).toBe(SAVE_VERSION);
    // and a reload of the written v4 save is stable
    const again = loadSave(st, 0, 0);
    expect(again.status).toBe('loaded');
    expect(again.save).toEqual(first);
  });
});

describe('selected pursuit', () => {
  it('only discovered-region, unowned, obtainable items can be selected', () => {
    const s = createNewSave(0, 1);
    expect(canPursue(s, 'dawnspike')).toBe(true);
    expect(canPursue(s, 'gatekeeper')).toBe(false); // owned
    expect(canPursue(s, 'briarbow')).toBe(false); // region 2 undiscovered
    expect(canPursue(s, 'bast_bronzeshell')).toBe(false); // hero locked
    expect(setPursuit(s, 'briarbow')).toBe(s);
    expect(pursuitCandidates(s)).toEqual(expect.arrayContaining(['twin_fangs', 'garrick_wayfarer', 'garrick_blackguard']));
    expect(setPursuit(setPursuit(s, 'riftbreaker'), null).pursuit).toBeNull();
  });

  it('shows exact source, token progress, fixed price and per-chest chance without changing odds', () => {
    const s = { ...setPursuit(createNewSave(0, 1), 'garrick_duskguard'), tokens: 15 };
    const p = pursuitInfo(s);
    expect(p).toMatchObject({ itemId: 'garrick_duskguard', chosen: true, tokenPrice: 60, tokensNeeded: 45, tokenProgress: 0.25, purchasable: false });
    expect(p.routes).toEqual(['Victory Chests from Ashgate onward', 'Token catalog: 60 tokens']);
    // epic tier: Ruin + Moonsworn; the owned starter is the only Common, so its 58% moves to Rare (F-12, Frostforge)
    expect(p.chestChance).toBeCloseTo(0.092 / 2, 6); // Frostforge: the empty Common weight lands on Rare, Epic keeps 9.2%
    const wayfarer = pursuitInfo(setPursuit(s, 'garrick_wayfarer'));
    expect(wayfarer.routes).toContain('Chapter 1 contract reward');
  });
});

describe('pre-migration original is kept (F-10) and the upgrade is announced once (F-22)', () => {
  it('writeSave never overwrites the raw v3 original; the notice lists what the upgrade added', async () => {
    const { premigrationKey, writeSave, MIGRATION_NOTICE_KEY } = await import('../src/core/save');
    const played = clearThrough(createNewSave(1, 2), 'c1m8');
    const v3raw = JSON.stringify({ ...asV3(played), tokens: 33, entitlements: undefined });
    const st = memStorage({ [SAVE_KEY]: v3raw });
    const r = loadSave(st, 0, 1);
    expect(r.status).toBe('migrated');
    expect(st.data.get(premigrationKey(3))).toBe(v3raw);
    // what store.init() does next, then ordinary play: the backup rotates, the original stays
    writeSave(st, r.save);
    writeSave(st, { ...r.save, tokens: r.save.tokens + 5 });
    expect(JSON.parse(st.data.get(BACKUP_KEY)!).version).toBe(SAVE_VERSION);
    expect(st.data.get(premigrationKey(3))).toBe(v3raw);
    // a second launch (already v4) neither rewrites the original nor raises a new notice
    st.data.set(MIGRATION_NOTICE_KEY, '');
    expect(loadSave(st, 0, 1).status).toBe('loaded');
    expect(st.data.get(premigrationKey(3))).toBe(v3raw);
    expect(st.data.get(MIGRATION_NOTICE_KEY)).toBe('');
  });

  it('the notice reports the bounty tokens and is null when the upgrade added nothing', async () => {
    const { MIGRATION_NOTICE_KEY, migrationNotice } = await import('../src/core/save');
    const played = clearThrough(createNewSave(1, 2), 'c1m8');
    const st = memStorage({ [SAVE_KEY]: JSON.stringify(asV3(played)) });
    loadSave(st, 0, 1);
    const n = JSON.parse(st.data.get(MIGRATION_NOTICE_KEY)!);
    expect(n).toMatchObject({ fromVersion: 3, tokens: CHAPTER_BOUNTY_TOKENS[0] + STAR_MILESTONE_TOKENS.half(1), items: [], heroes: [] });
    expect(migrationNotice(asV3(createNewSave(1, 2)))).toBeNull(); // nothing added: no "Welcome back" (G-11)
    expect(migrationNotice({ ...createNewSave(1, 2) } as unknown as Record<string, unknown>)).toBeNull();
  });
});
