import { describe, expect, it } from 'vitest';
import {
  BACKUP_KEY, CORRUPT_KEY, DEFAULT_SETTINGS, FUTURE_SESSION_KEY, SAVE_KEY, SAVE_VERSION, consumeSaveNotice, createNewSave, loadSave, migrate, parseSave, serializeSave,
  validateSave, writeSave, type SaveV1, type SaveV2, type StorageAdapter,
} from '../src/core/save';
import { acknowledgeReveal, makeChest, openChest } from '../src/core/chest';
import { allocateTx, completeMission } from '../src/core/progression';
import { getMission } from '../src/core/content/campaign';

function memStorage(init: Record<string, string> = {}): StorageAdapter & { data: Map<string, string> } {
  const data = new Map(Object.entries(init));
  return { data, get: (k) => data.get(k) ?? null, set: (k, v) => void data.set(k, v) };
}

const V1: SaveV1 = {
  version: 1,
  created: 1700000000000,
  hero: 'garrick',
  ability: 'rotate',
  weapon: 'rift_blade',
  inventory: ['rift_blade', 'twin_daggers', 'mystery_axe'],
  chests: 2,
  pity: 4,
  cleared: ['1-1', '1-2'],
  stars: { '1-1': 3, '1-2': 2 },
  activeTray: {
    mission: '1-3',
    encounter: 1,
    turn: 6,
    seed: 4242,
    board: Array.from({ length: 64 }, (_, i) => (i % 9 === 0 ? 2 : 0)),
    pieces: [
      { shape: 'L3a', cells: [[0, 1], [1, 0], [1, 1]], color: 3, rotation: 1 },
      null,
      { shape: 'I3h', cells: [[0, 0], [0, 1], [0, 2]], color: 1 },
    ],
    banked: 2,
    hp: 77,
    maxHp: 120,
    enemyHp: 61,
    abilityCooldown: 2,
  },
  volume: 0.5,
  muted: false,
};

const V2: SaveV2 = {
  version: 2,
  createdAt: 1710000000000,
  nextTx: 18,
  hero: 'garrick',
  heroAbility: 'shatter',
  weapon: 'ember_hammer',
  skin: 'garrick_black',
  weapons: ['starter_sword', 'ember_hammer', 'twin_daggers'],
  skins: ['garrick_default', 'garrick_black'],
  mastery: { twin_daggers: 6 },
  tokens: 12,
  pity: 7,
  chests: [{ id: 'chest_tx15', chapter: 1, source: 'c1m4' }],
  pendingReveal: {
    txId: 'tx16', itemKind: 'weapon', itemId: 'sun_spear', rarity: 'legendary', guaranteed: false, tutorial: false,
    duplicate: false, masteryGain: 0, tokenGain: 0, pityBefore: 6, pityAfter: 0,
  },
  claimedTx: ['tx3', 'tx9', 'tx14'],
  progress: { c1m1: { cleared: true, stars: 3 }, c1m2: { cleared: true, stars: 1 }, c1m3: { cleared: true, stars: 2 }, c1m4: { cleared: true, stars: 1 } },
  selectedMission: 'c1m5',
  active: {
    missionId: 'c1m5', encounterIndex: 0, txId: 'tx17', hpCarry: 120, turn: 3, seed: 99, rngState: 123456, phase: 'strike',
    board: Array.from({ length: 64 }, (_, i) => (i >= 56 && i < 62 ? 4 : 0)),
    tray: [null, { id: 't3-1', shapeId: 'O4', shape: 'O4', cells: [[0, 0], [0, 1], [1, 0], [1, 1]], color: 2 }, null],
    hp: 101, maxHp: 120, enemyHp: 90, enemyArmor: 0, intentIndex: 1, abilityCooldown: 3, hammerCharges: 1, strikeGrade: 'perfect',
    bank: { strikeUnits: 3, guard: 6 },
  },
  settings: { music: 0.3, sfx: 0.9, haptics: false },
};

describe('new save', () => {
  it('has starter gear and default settings', () => {
    const s = createNewSave(123, 77);
    expect(s.version).toBe(5);
    expect(s.loadout).toEqual({ hero: 'garrick', weapon: 'gatekeeper', skin: 'garrick_vanguard' });
    expect(s.ownedWeapons).toEqual(['gatekeeper']);
    expect(s.unlockedHeroes).toEqual(['garrick']);
    expect(s.chests).toEqual([]);
    expect(s.settings).toEqual({ music: 0.6, sfx: 0.8, haptics: true, reducedMotion: false, flash: true, shake: true, timingAssist: false, latencyMs: 0, muted: false });
    expect(validateSave(s)).toEqual([]);
  });
});

describe('persistence', () => {
  it('round-trips and keeps the previous good save as backup', () => {
    const st = memStorage();
    const a = createNewSave(1, 1);
    writeSave(st, a);
    const b = { ...a, tokens: 9 };
    writeSave(st, b);
    expect(JSON.parse(st.data.get(BACKUP_KEY)!).tokens).toBe(0);
    const l = loadSave(st, 0, 0);
    expect(l.status).toBe('loaded');
    expect(l.save).toEqual(b);
  });

  it('falls back to the backup when the main save is corrupt', () => {
    const st = memStorage();
    writeSave(st, createNewSave(1, 1));
    writeSave(st, { ...createNewSave(1, 1), tokens: 5 });
    st.set(SAVE_KEY, '{"version":3, "broken": tru');
    const l = loadSave(st, 0, 0);
    expect(l.status).toBe('recovered_backup');
    expect(st.data.get(CORRUPT_KEY)).toContain('broken');
    expect(parseSave(st.data.get(SAVE_KEY)!)).not.toBeNull();
  });

  it('creates a fresh save when nothing usable exists', () => {
    expect(loadSave(memStorage(), 5, 6).status).toBe('new');
    const st = memStorage({ [SAVE_KEY]: '{"version":3}', [BACKUP_KEY]: 'garbage' });
    const l = loadSave(st, 5, 6);
    expect(l.status).toBe('reset_corrupt');
    expect(l.save.ownedWeapons).toEqual(['gatekeeper']);
    expect(st.data.get(CORRUPT_KEY)).toBe('{"version":3}');
  });

  it('rejects structurally invalid saves', () => {
    expect(validateSave(null)).toEqual(['not an object']);
    expect(validateSave({ ...createNewSave(0, 0), ownedWeapons: 'x' })).toContain('ownedWeapons');
    expect(parseSave('[]')).toBeNull();
  });

  it('a mid-mission completion + chest survives a reload with no double grant', () => {
    const st = memStorage();
    let s = createNewSave(0, 1);
    const t = allocateTx(s);
    s = completeMission(t.save, 'c1m1', { txId: t.txId, hpFraction: 1, stats: { perfectStrikes: 0, perfectGuards: 0, maxLinesOneTray: 1, maxLinesOnePlacement: 1, damageTaken: 0, turns: 5 } }).save;
    writeSave(st, s);
    // "reload" and retry the same completion
    let r = loadSave(st, 0, 0).save;
    r = completeMission(r, 'c1m1', { txId: t.txId, hpFraction: 1, stats: { perfectStrikes: 0, perfectGuards: 0, maxLinesOneTray: 1, maxLinesOnePlacement: 1, damageTaken: 0, turns: 5 } }).save;
    expect(r.chests).toHaveLength(1);
    const opened = openChest(r, r.chests[0].id, 3);
    writeSave(st, opened.save); // persisted BEFORE animation
    const again = loadSave(st, 0, 0).save;
    expect(openChest(again, 'anything', 999).outcome).toEqual(opened.outcome);
    expect(acknowledgeReveal(again).pendingReveal).toBeNull();
  });
});

describe('migrations', () => {
  it('v1 -> v4 maps ids, ability, starter gear and preserves the active tray', () => {
    const st = memStorage({ [SAVE_KEY]: JSON.stringify(V1) });
    const { save, status } = loadSave(st, 0, 0);
    expect(status).toBe('migrated');
    expect(validateSave(save)).toEqual([]);
    expect(save.version).toBe(5); // v1 -> v2 -> v3 -> v4 -> v5
    expect(save.ownedWeapons.sort()).toEqual(['gatekeeper', 'riftbreaker', 'twin_fangs']);
    expect(save.loadout).toEqual({ hero: 'garrick', weapon: 'riftbreaker', skin: 'garrick_vanguard' });
    expect(save.flags.migratedAbilityToBrace).toBe(true);
    expect(save.pity).toBe(4);
    expect(save.progress.c1m1).toEqual({ cleared: true, stars: 3 });
    expect(save.flags['star:c1m1:2']).toBe(true);
    expect(save.chests).toHaveLength(2);
    expect(save.chests[0].pool).toContain('gatekeeper');
    expect(save.settings.music).toBe(0.5);

    const ae = save.activeEncounter!;
    expect(ae.missionId).toBe('c1m3');
    expect(ae.encounterIndex).toBe(1);
    const c = ae.combat;
    expect(c.turn).toBe(6); // turn not replayed
    expect(c.phase).toBe('placement');
    expect(c.board).toEqual(V1.activeTray!.board);
    expect(c.tray[0]!.cells).toEqual([[0, 1], [1, 0], [1, 1]]); // offered (rotated) coordinates preserved
    expect(c.tray[0]!.shapeId).toBe('L3a@r1');
    expect(c.tray[1]).toBeNull();
    expect(c.tray[2]).toMatchObject({ shapeId: 'I3h', cells: [[0, 0], [0, 1], [0, 2]], id: 't6-2' });
    expect(c.bank.strikeUnits).toBe(2);
    expect(c.bank.placements).toBe(1);
    expect(c.hp).toBe(77);
    expect(c.enemy.hp).toBe(61);
    expect(c.enemy.id).toBe('c1_iron_sentry');
    expect(c.abilityCooldown).toBe(2);
    expect(save.flags.migratedCombat).toBe(true);
    // original kept as backup
    expect(JSON.parse(st.data.get(BACKUP_KEY)!).version).toBe(1);
  });

  it('v2 -> v3 keeps pending reveal, committed timing and tray; maps obsolete ids', () => {
    const s = migrate(JSON.parse(JSON.stringify(V2)));
    const p = parseSave(serializeSave(s))!.save;
    expect(validateSave(p)).toEqual([]);
    expect(p.ownedWeapons.sort()).toEqual(['cindermaul', 'dawnspike', 'gatekeeper', 'twin_fangs']); // pending award repaired
    expect(p.ownedSkins.sort()).toEqual(['garrick_blackguard', 'garrick_vanguard']);
    expect(p.loadout).toEqual({ hero: 'garrick', weapon: 'cindermaul', skin: 'garrick_blackguard' });
    expect(p.mastery).toEqual({ twin_fangs: 6 });
    expect(p.flags.migratedAbilityToBrace).toBe(true);
    expect(p.nextTx).toBe(18);
    expect(p.claimedTx).toEqual(['tx3', 'tx9', 'tx14']);
    expect(p.chests[0].pool.length).toBeGreaterThan(4);
    expect(p.pendingReveal).toMatchObject({ txId: 'tx16', itemId: 'dawnspike', itemKind: 'weapon' });
    // pending reveal resumes, never rerolls
    const o = openChest(p, 'chest_tx15', 1);
    expect(o.resumed).toBe(true);
    expect(o.outcome!.itemId).toBe('dawnspike');
    const c = p.activeEncounter!.combat;
    expect(p.activeEncounter!.txId).toBe('tx17');
    expect(c.phase).toBe('strike');
    expect(c.strikeGrade).toBe('perfect');
    expect(c.rngState).toBe(123456);
    expect(c.tray).toEqual([null, { id: 't3-1', shapeId: 'O4', cells: [[0, 0], [0, 1], [1, 0], [1, 1]], color: 2 }, null]);
    expect(c.bank).toMatchObject({ strikeUnits: 3, guard: 6, placements: 2 });
    expect(c.hammerCharges).toBe(1);
    expect(c.enemy.intentIndex).toBe(1);
    expect(c.enemy.intent).toEqual(getMission('c1m5')!.encounters[0].enemy.pattern[1]);
    expect(p.settings).toEqual({ ...DEFAULT_SETTINGS, music: 0.3, sfx: 0.9, haptics: false });
    expect(p.selectedMission).toBe('c1m5');
  });

  it('migrated save continues normally (completion + next chest)', () => {
    let s = acknowledgeReveal(migrate(JSON.parse(JSON.stringify(V2))));
    expect(s.ownedWeapons.filter((w) => w === 'dawnspike')).toHaveLength(1);
    s = { ...s, chests: [...s.chests, makeChest(s, 'extra', 1, 't')] };
    const r = openChest(s, 'extra', 5);
    expect(r.outcome!.txId).toBe('tx18');
  });
});

describe('corrupt and future-version saves (G-10)', () => {
  it('a save from a newer build is never overwritten, even by later writeSave calls', () => {
    const raw = JSON.stringify({ version: SAVE_VERSION + 1, tokens: 999, shiny: { new: 'format' } });
    const st = memStorage({ [SAVE_KEY]: raw });
    const l = loadSave(st, 5, 6);
    expect(l.status).toBe('future_version');
    expect(validateSave(l.save)).toEqual([]);
    expect(st.data.get(SAVE_KEY)).toBe(raw);
    expect(st.data.has(BACKUP_KEY)).toBe(false);
    // the store persists right after load and after every change: the raw string must survive all of it
    writeSave(st, { ...l.save, tokens: 7 });
    writeSave(st, { ...l.save, tokens: 8 });
    expect(st.data.get(SAVE_KEY)).toBe(raw);
    // the temporary game continues next launch from the session key
    const again = loadSave(st, 9, 9);
    expect(again.status).toBe('future_version');
    expect(again.save.tokens).toBe(8);
    expect(JSON.parse(st.data.get(FUTURE_SESSION_KEY)!).tokens).toBe(8);
    expect(st.data.get(SAVE_KEY)).toBe(raw);
  });

  it('consumeSaveNotice returns a one-time notice for corrupt, restored and future saves, nothing otherwise', () => {
    expect(loadSave(memStorage(), 1, 1).status).toBe('new');
    expect(consumeSaveNotice()).toBeNull();
    const okStore = memStorage();
    writeSave(okStore, createNewSave(1, 1));
    expect(loadSave(okStore, 1, 1).status).toBe('loaded');
    expect(consumeSaveNotice()).toBeNull();

    expect(loadSave(memStorage({ [SAVE_KEY]: 'garbage{' }), 1, 1).status).toBe('reset_corrupt');
    expect(consumeSaveNotice()).toMatchObject({ kind: 'reset_corrupt' });
    expect(consumeSaveNotice()).toBeNull(); // consumed

    const st = memStorage({ [BACKUP_KEY]: serializeSave(createNewSave(1, 2)), [SAVE_KEY]: '{"version":' });
    expect(loadSave(st, 1, 1).status).toBe('recovered_backup');
    expect(consumeSaveNotice()).toMatchObject({ kind: 'recovered_backup' });

    expect(loadSave(memStorage({ [SAVE_KEY]: JSON.stringify({ version: 99 }) }), 1, 1).status).toBe('future_version');
    const n = consumeSaveNotice();
    expect(n).toMatchObject({ kind: 'future_version' });
    expect(n!.message.length).toBeGreaterThan(10);
  });

  it('a corrupt save keeps its raw text under the corrupt key, and an older damaged one is not lost', () => {
    const st = memStorage({ [SAVE_KEY]: 'broken-one' });
    loadSave(st, 1, 1);
    expect(st.data.get(CORRUPT_KEY)).toBe('broken-one');
    st.data.set(SAVE_KEY, 'broken-two');
    loadSave(st, 1, 1);
    expect(st.data.get(CORRUPT_KEY)).toBe('broken-two');
    expect(st.data.get(`${CORRUPT_KEY}.prev`)).toBe('broken-one');
  });
});
