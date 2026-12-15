import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createNewSave, loadSave, normalizeSave, parseSave, serializeSave, writeSave, SAVE_KEY, BACKUP_KEY, PREIMPORT_KEY, type StorageAdapter } from '../src/core/save';
import {
  CLOUD_MAX_BYTES, compareStamps, decodeCloudDoc, decodeSaveCode, encodeCloudDoc, encodeSaveCode, fnv1a, isPristine, progressScore, revOf, stampOf, stampSave,
} from '../src/core/savesync';
import {
  CLOUD_META_KEY, CONFLICT_KEY, cloudPath, createSync, describeStatus, needsAttention, type Connection, type DocRef, type Snap, type SyncDeps, type SyncEngine, type SyncEvent,
} from '../src/app/cloud';
import { createCombat } from '../src/core/combat';
import { getMission } from '../src/core/content/campaign';
import { homeMission } from '../src/core/progression';
import type { SaveState } from '../src/core/types';

// ---------------- helpers ----------------
function memStorage(init: Record<string, string> = {}): StorageAdapter & { data: Map<string, string> } {
  const data = new Map(Object.entries(init));
  return { data, get: (k) => data.get(k) ?? null, set: (k, v) => void data.set(k, v) };
}

/** A played game: lineage `createdAt`, `rev` persisted changes, `stars` earned. */
function game(createdAt: number, rev: number, stars = 0, extra: Partial<SaveState> = {}): SaveState {
  const s = createNewSave(createdAt, 7);
  const progress: SaveState['progress'] = {};
  for (let i = 0; i < stars; i++) progress[`c1m${i + 1}`] = { cleared: true, stars: 1 };
  // normalized like a loaded save (heroes are reconciled from cleared missions since critic P2-46: 8+ stars clear c1m8 -> Bast)
  return normalizeSave({ ...s, progress, rev, savedAt: createdAt + rev * 1000, ...extra } as SaveState);
}

interface FakeDoc { data: object | undefined; fromCache: boolean; getDelayMs: number; getNever: boolean; getFails: boolean; setFails: boolean; sets: Array<Record<string, unknown>>; deletes: number; setDelayMs: number }
function fakeDb(init?: { data?: object; fromCache?: boolean }) {
  const st: FakeDoc = { data: init?.data, fromCache: init?.fromCache ?? false, getDelayMs: 0, getNever: false, getFails: false, setFails: false, sets: [], deletes: 0, setDelayMs: 0 };
  const paths: string[] = [];
  const subs = new Set<(s: Snap) => void>();
  const snap = (over: { fromCache?: boolean; pending?: boolean } = {}): Snap => ({
    exists: st.data !== undefined,
    data: () => (st.data === undefined ? undefined : Object.freeze(JSON.parse(JSON.stringify(st.data)))),
    metadata: { fromCache: over.fromCache ?? st.fromCache, hasPendingWrites: over.pending ?? false },
  });
  const ref: DocRef = {
    get: () => (st.getNever ? new Promise<Snap>(() => undefined) : new Promise<Snap>((res, rej) => setTimeout(() => (st.getFails ? rej(new Error('offline')) : res(snap())), st.getDelayMs))),
    set: (d) => new Promise((res, rej) => setTimeout(() => { if (st.setFails) { rej(new Error('write failed')); return; } st.sets.push(JSON.parse(JSON.stringify(d))); st.data = JSON.parse(JSON.stringify(d)); res(undefined); }, st.setDelayMs)),
    delete: () => new Promise((res) => { st.deletes++; st.data = undefined; res(undefined); }),
    onSnapshot: (next) => { subs.add(next); return () => subs.delete(next); },
  };
  const db = { doc: (p: string) => { paths.push(p); return ref; } };
  const conn: Connection = { db, user: { id: async () => 'u1' } };
  return { st, db, conn, paths, snap, push: (s: Snap) => subs.forEach((f) => f(s)), subs };
}

interface Rig { engine: SyncEngine; local: { save: SaveState }; applied: SaveState[]; events: SyncEvent[]; storage: ReturnType<typeof memStorage>; safe: { on: boolean }; connectFn: ReturnType<typeof vi.fn> }
function rig(local: SaveState, conn: () => Promise<Connection | null>, over: Partial<SyncDeps> = {}): Rig {
  const l = { save: local };
  const applied: SaveState[] = [];
  const events: SyncEvent[] = [];
  const storage = memStorage();
  const safe = { on: true };
  const connectFn = vi.fn(conn);
  const engine = createSync({
    getSave: () => l.save,
    applyRemote: (s) => { applied.push(s); l.save = s; },
    canApply: () => safe.on,
    connect: connectFn,
    storage,
    onEvent: (e) => events.push(e),
    ...over,
  });
  return { engine, local: l, applied, events, storage, safe, connectFn };
}
const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const docOf = (db: ReturnType<typeof fakeDb>) => db.st.sets[db.st.sets.length - 1] as { save: string; rev: number; previous?: { save?: string; raw?: string } } | undefined;
const remoteDoc = (s: SaveState, previous?: object) => encodeCloudDoc(s, serializeSave(s), previous as never);

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-06-01T12:00:00Z')); });
afterEach(() => { vi.useRealTimers(); });

// ---------------- stamps ----------------
describe('progress stamps', () => {
  it('stampSave raises rev and never lets savedAt go backwards', () => {
    const a = stampSave(game(1000, 0), 5000);
    expect(a.rev).toBe(1); expect(a.savedAt).toBe(5000);
    const b = stampSave(a, 100); // clock rewound
    expect(b.rev).toBe(2); expect(b.savedAt).toBe(5000);
  });
  it('same game: higher rev wins even when its savedAt is older', () => {
    const a = stampOf(game(1000, 9, 1)), b = stampOf({ ...game(1000, 5, 9), savedAt: 9e12 });
    expect(compareStamps(a, b)).toBeGreaterThan(0);
  });
  it('same game, equal rev: later savedAt, then score, then hash decide (total order)', () => {
    const base = game(1000, 5, 1);
    expect(compareStamps(stampOf({ ...base, savedAt: 2 } as SaveState), stampOf({ ...base, savedAt: 1 } as SaveState))).toBeGreaterThan(0);
    const more = game(1000, 5, 4);
    expect(compareStamps(stampOf({ ...more, savedAt: 9 } as SaveState), stampOf({ ...base, savedAt: 9 } as SaveState))).toBeGreaterThan(0);
    const x = { ...base, savedAt: 9, tokens: 1 } as SaveState, y = { ...base, savedAt: 9, tokens: 2 } as SaveState;
    expect(compareStamps(stampOf(x), stampOf(y))).toBe(-compareStamps(stampOf(y), stampOf(x)));
    expect(compareStamps(stampOf(x), stampOf(x))).toBe(0);
  });
  it('different games: the more advanced one wins, never the newer or higher-rev one', () => {
    const played = game(1000, 40, 6), fresh = game(2000, 900, 0);
    expect(progressScore(played)).toBeGreaterThan(progressScore(fresh));
    expect(compareStamps(stampOf(played), stampOf(fresh))).toBeGreaterThan(0);
  });
  it('isPristine: starter kit with no rev is pristine, anything earned is not', () => {
    expect(isPristine(createNewSave(1, 1))).toBe(true);
    expect(isPristine(game(1, 1))).toBe(false);
    expect(isPristine({ ...createNewSave(1, 1), tokens: 5 })).toBe(false);
  });
});

// ---------------- cloud document ----------------
describe('cloud document codec', () => {
  it('round-trips a save through its JSON string field', () => {
    const s = game(1, 3, 2);
    const d = decodeCloudDoc(true, remoteDoc(s));
    expect(d.kind).toBe('ok');
    if (d.kind === 'ok') { expect(revOf(d.save)).toBe(3); expect(d.save.progress).toEqual(s.progress); }
  });
  it('none / corrupt / checksum / future are told apart and never throw', () => {
    expect(decodeCloudDoc(false, undefined).kind).toBe('none');
    expect(decodeCloudDoc(true, 'garbage').kind).toBe('corrupt');
    expect(decodeCloudDoc(true, { save: '{not json' }).kind).toBe('corrupt');
    expect(decodeCloudDoc(true, { ...remoteDoc(game(1, 1)), sum: 'deadbeef' }).kind).toBe('corrupt');
    expect(decodeCloudDoc(true, { save: JSON.stringify({ version: 4 }) }).kind).toBe('corrupt');
    const fut = JSON.stringify({ ...game(1, 1), version: 99 });
    expect(decodeCloudDoc(true, { save: fut, sum: fnv1a(fut) }).kind).toBe('future');
  });
  it('an older-version cloud save is migrated by the normal path', () => {
    const v4 = { ...game(1, 2, 1), version: 4 } as Partial<SaveState>;
    delete v4.crests; delete v4.challenges;
    const json = JSON.stringify(v4);
    const d = decodeCloudDoc(true, { save: json, sum: fnv1a(json) });
    expect(d.kind).toBe('ok');
    if (d.kind === 'ok') expect(d.save.version).toBe(5);
  });
});

// ---------------- save code ----------------
describe('save code', () => {
  it('round-trips (gzip when the runtime has it) and keeps the whole save', async () => {
    const s = game(1, 12, 5, { tokens: 321 });
    const code = await encodeSaveCode(s);
    expect(code.startsWith('IVSAVE1.')).toBe(true);
    const r = await decodeSaveCode(code);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.save).toEqual(parseSave(serializeSave(s))!.save);
  });
  it('plain mode round-trips and tolerates whitespace and line breaks from a paste', async () => {
    const s = game(1, 4, 2);
    const code = await encodeSaveCode(s, { compress: false });
    expect(code.split('.')[1]).toBe('p');
    const wrapped = code.replace(/(.{40})/g, '$1\n  ');
    const r = await decodeSaveCode(' ' + wrapped + '\n');
    expect(r.ok).toBe(true);
  });
  it('is smaller compressed than plain', async () => {
    const s = game(1, 4, 30);
    expect((await encodeSaveCode(s)).length).toBeLessThan((await encodeSaveCode(s, { compress: false })).length);
  });
  it('refuses empty, foreign, truncated, tampered, newer and invalid codes with a reason', async () => {
    const code = await encodeSaveCode(game(1, 4, 2));
    expect(await decodeSaveCode('  ')).toEqual({ ok: false, error: 'empty' });
    expect(await decodeSaveCode('hello world')).toEqual({ ok: false, error: 'format' });
    expect((await decodeSaveCode(code.slice(0, code.length - 12))) as { error: string }).toMatchObject({ ok: false, error: expect.stringMatching(/checksum|format/) });
    const parts = code.split('.');
    parts[3] = parts[3] === '00000000' ? '00000001' : '00000000';
    expect(await decodeSaveCode(parts.join('.'))).toEqual({ ok: false, error: 'checksum' });
    parts[2] = '99';
    expect(await decodeSaveCode(parts.join('.'))).toEqual({ ok: false, error: 'newer' });
    const bad = JSON.stringify({ version: 5, nonsense: true });
    const plain = ['IVSAVE1', 'p', '5', fnv1a(bad), btoa(bad).replace(/=+$/, '')].join('.');
    expect(await decodeSaveCode(plain)).toEqual({ ok: false, error: 'invalid' });
  });
  it('an old-version code is upgraded through the migration path', async () => {
    const v4 = { ...game(1, 2, 1), version: 4 } as Partial<SaveState>;
    delete v4.crests; delete v4.challenges;
    const json = JSON.stringify(v4);
    const code = ['IVSAVE1', 'p', '4', fnv1a(json), btoa(json).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')].join('.');
    const r = await decodeSaveCode(code);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.save.version).toBe(5);
  });
});

// ---------------- engine: connecting ----------------
describe('cloud engine: boot never blocks', () => {
  it('start() returns at once even if claude.use never resolves; ends as local-only after ~90 s, no writes', async () => {
    const r = rig(game(1, 3, 1), () => new Promise(() => undefined));
    r.engine.start();
    expect(r.engine.status.state).toBe('connecting');
    r.engine.changed(); // play goes on meanwhile
    await tick(30_000);
    expect(r.engine.status.state).toBe('connecting');
    await tick(70_000);
    expect(r.engine.status.state).toBe('unavailable');
    expect(describeStatus(r.engine.status, Date.now()).text).toMatch(/Local only/);
  });
  it('null capabilities (signed out) retry with backoff, then give up silently', async () => {
    const r = rig(game(1, 3, 1), async () => null);
    r.engine.start();
    await tick(95_000);
    expect(r.engine.status.state).toBe('unavailable');
    expect(r.connectFn.mock.calls.length).toBeGreaterThan(4);
    expect(r.connectFn.mock.calls.length).toBeLessThan(15);
  });
  it('a later retry (player taps, page visible) connects and syncs', async () => {
    const db = fakeDb();
    let ok = false;
    const r = rig(game(1, 3, 1), async () => (ok ? db.conn : null));
    r.engine.start();
    await tick(95_000);
    expect(r.engine.status.state).toBe('unavailable');
    ok = true; r.engine.retry();
    await tick(500);
    expect(db.st.sets.length).toBe(1);
    expect(r.engine.status.state).toBe('ready');
  });
  it('uses the private path data/users/<id>/ironvale and refuses an id with a slash', async () => {
    const db = fakeDb();
    const r = rig(game(1, 3, 1), async () => db.conn);
    r.engine.start(); await tick(100);
    expect(db.paths[0]).toBe('data/users/u1/ironvale');
    expect(cloudPath('abc')).toBe('data/users/abc/ironvale');
    const evil = fakeDb(); evil.conn.user.id = async () => '../x';
    const r2 = rig(game(1, 3, 1), async () => evil.conn);
    r2.engine.start(); await tick(95_000);
    expect(evil.paths.length).toBe(0);
  });
});

describe('cloud engine: first read and trust', () => {
  it('first ever cloud use with an existing local save pushes it', async () => {
    const db = fakeDb();
    const local = game(1, 6, 2);
    const r = rig(local, async () => db.conn);
    r.engine.start(); await tick(100);
    expect(db.st.sets).toHaveLength(1);
    expect(docOf(db)!.save).toBe(serializeSave(local));
    expect(r.engine.status.state).toBe('ready');
    expect(r.engine.status.lastSyncedAt).not.toBeNull();
  });
  it('a pristine starter save is not pushed (nothing to protect, and no risk of clobbering)', async () => {
    const db = fakeDb();
    const r = rig(createNewSave(1, 1), async () => db.conn);
    r.engine.start(); await tick(100);
    expect(db.st.sets).toHaveLength(0);
    expect(r.engine.status.state).toBe('ready');
  });
  it('a slow read (9 s) is awaited; a never-answering read ends in an error state, never a write', async () => {
    const db = fakeDb({ data: remoteDoc(game(1, 50, 5)) });
    db.st.getDelayMs = 9000;
    const r = rig(game(1, 3, 1), async () => db.conn);
    r.engine.start(); await tick(9500);
    expect(r.applied).toHaveLength(1);
    const hang = fakeDb(); hang.st.getNever = true;
    const r2 = rig(game(1, 3, 1), async () => hang.conn);
    r2.engine.start(); await tick(200_000);
    expect(hang.st.sets).toHaveLength(0);
    expect(r2.engine.status.state).toBe('error');
    expect(describeStatus(r2.engine.status, Date.now()).text).toBe('Save error - tap to retry');
  });
  it('a failing read is not "nothing stored": local is never pushed over it', async () => {
    const db = fakeDb({ data: remoteDoc(game(1, 50, 5)) });
    db.st.getFails = true;
    const r = rig(game(1, 3, 1), async () => db.conn);
    r.engine.start(); await tick(200_000);
    expect(db.st.sets).toHaveLength(0);
    db.st.getFails = false; r.engine.retry(); await tick(500);
    expect(r.applied).toHaveLength(1);
  });
  it('a cache-only (offline) snapshot is never trusted, even one that says "no document"', async () => {
    const db = fakeDb({ fromCache: true });
    const r = rig(game(1, 9, 3), async () => db.conn);
    r.engine.start(); await tick(60_000);
    expect(db.st.sets).toHaveLength(0);
    expect(r.engine.diag.some((d) => d.type === 'cache-only')).toBe(true);
    // the server answers through the live listener: now it is trusted and the newer cloud save wins
    const cloudSave = game(1, 40, 3);
    db.st.data = remoteDoc(cloudSave); db.st.fromCache = false;
    db.push(db.snap({ fromCache: false }));
    await tick(100);
    expect(r.applied).toHaveLength(1);
    expect(revOf(r.applied[0])).toBe(40);
    // nothing in storage says what was last in sync, so the local copy is conservatively kept as previous (never lost)
    expect(db.st.sets).toHaveLength(1);
    expect(docOf(db)!.previous?.save).toBe(serializeSave(game(1, 9, 3)));
    expect(r.storage.get(CONFLICT_KEY)).toBe(serializeSave(game(1, 9, 3)));
  });
});

// ---------------- engine: reconcile ----------------
describe('cloud engine: reconcile', () => {
  it('cloud ahead (same game): applied silently-safe, no write, no conflict, "restored" reported', async () => {
    const db = fakeDb({ data: remoteDoc(game(1, 30, 5)) });
    const r = rig(game(1, 10, 2), async () => db.conn);
    r.storage.set(CLOUD_META_KEY, JSON.stringify({ baseRev: 10, createdAt: 1 }));
    r.engine.start(); await tick(200);
    expect(revOf(r.applied[0])).toBe(30);
    expect(db.st.sets).toHaveLength(0);
    expect(r.storage.get(CONFLICT_KEY)).toBeNull();
    expect(r.events.some((e) => e.type === 'restored')).toBe(true);
  });
  it('wiped device (fresh game) + account save: account wins, the fresh local copy is kept as conflict, then the doc keeps it as previous', async () => {
    const cloudSave = game(1, 80, 6);
    const db = fakeDb({ data: remoteDoc(cloudSave) });
    const fresh = game(5000, 4, 0); // a different lineage started over after the wipe
    const r = rig(fresh, async () => db.conn);
    r.engine.start(); await tick(300);
    expect(r.applied[0].createdAt).toBe(1);
    expect(r.storage.get(CONFLICT_KEY)).toBe(serializeSave(fresh));
    const written = docOf(db)!;
    expect(written.save).toBe(serializeSave(cloudSave));
    expect(written.previous?.save).toBe(serializeSave(fresh));
  });
  it('local ahead of an older cloud copy (offline play): pushes; unrelated ancestor does not become a conflict', async () => {
    const db = fakeDb({ data: remoteDoc(game(1, 10, 2)) });
    const local = game(1, 25, 4);
    const r = rig(local, async () => db.conn);
    r.storage.set(CLOUD_META_KEY, JSON.stringify({ baseRev: 10, createdAt: 1 }));
    r.engine.start(); await tick(200);
    expect(docOf(db)!.save).toBe(serializeSave(local));
    expect(docOf(db)!.previous).toBeUndefined();
    expect(r.storage.get(CONFLICT_KEY)).toBeNull();
    expect(r.applied).toHaveLength(0);
  });
  it('both devices changed since the last sync: the loser is kept (local conflict key + cloud previous)', async () => {
    const remote = game(1, 14, 2);
    const db = fakeDb({ data: remoteDoc(remote) });
    const local = game(1, 20, 3);
    const r = rig(local, async () => db.conn);
    r.storage.set(CLOUD_META_KEY, JSON.stringify({ baseRev: 10, createdAt: 1 }));
    r.engine.start(); await tick(200);
    expect(docOf(db)!.save).toBe(serializeSave(local));
    expect(docOf(db)!.previous?.save).toBe(serializeSave(remote));
    expect(r.storage.get(CONFLICT_KEY)).toBe(serializeSave(remote));
  });
  it('equal rev, different content (a race): both devices pick the same winner and the other is kept', async () => {
    const a = { ...game(1, 12, 2), savedAt: 100, tokens: 1 } as SaveState;
    const b = { ...game(1, 12, 2), savedAt: 200, tokens: 9 } as SaveState;
    const dbA = fakeDb({ data: remoteDoc(b) });
    const rA = rig(a, async () => dbA.conn);
    rA.engine.start(); await tick(200);
    expect(rA.applied[0].tokens).toBe(9);
    const dbB = fakeDb({ data: remoteDoc(a) });
    const rB = rig(b, async () => dbB.conn);
    rB.engine.start(); await tick(200);
    expect(docOf(dbB)!.save).toBe(serializeSave(b));
    expect(docOf(dbB)!.previous?.save).toBe(serializeSave(a));
  });
  it('identical copies: nothing written, nothing applied, marked synced', async () => {
    const s = game(1, 12, 2);
    const db = fakeDb({ data: remoteDoc(s) });
    const r = rig(s, async () => db.conn);
    r.engine.start(); await tick(200);
    expect(db.st.sets).toHaveLength(0); expect(r.applied).toHaveLength(0);
    expect(describeStatus(r.engine.status, Date.now()).text).toMatch(/^Saved to your account ✓/);
  });
  it('a corrupt cloud document is never applied and is kept (previous.raw) when local overwrites it', async () => {
    const db = fakeDb({ data: { save: '{"broken": ', sum: 'x' } });
    const local = game(1, 6, 2);
    const r = rig(local, async () => db.conn);
    r.engine.start(); await tick(200);
    expect(r.applied).toHaveLength(0);
    expect(docOf(db)!.save).toBe(serializeSave(local));
    expect(docOf(db)!.previous?.raw).toContain('broken');
    expect(r.events.some((e) => e.type === 'corrupt')).toBe(true);
  });
  it('a cloud save from a newer build: untouched, sync disabled with a clear message', async () => {
    const fut = JSON.stringify({ ...game(1, 99, 9), version: 99 });
    const db = fakeDb({ data: { save: fut, sum: fnv1a(fut) } });
    const r = rig(game(1, 6, 2), async () => db.conn);
    r.engine.start(); await tick(200);
    expect(r.applied).toHaveLength(0); expect(db.st.sets).toHaveLength(0);
    expect(r.engine.status.state).toBe('disabled');
    r.engine.changed(); await tick(5000);
    expect(db.st.sets).toHaveLength(0);
  });
  it('a newer local save from a newer build disables the cloud entirely', async () => {
    const db = fakeDb();
    const r = rig(game(1, 6, 2), async () => db.conn, { isDisabled: () => true });
    r.engine.start(); await tick(200);
    expect(db.paths).toHaveLength(0);
    expect(r.engine.status.state).toBe('disabled');
  });
  it('mid-combat: a newer cloud save waits for a safe moment, then is applied; local is never written over it meanwhile', async () => {
    const db = fakeDb({ data: remoteDoc(game(1, 60, 6)) });
    const r = rig(game(1, 10, 2), async () => db.conn);
    r.storage.set(CLOUD_META_KEY, JSON.stringify({ baseRev: 10, createdAt: 1 }));
    r.safe.on = false;
    r.engine.start(); await tick(500);
    expect(r.applied).toHaveLength(0);
    expect(r.engine.status.pendingRemote).toBe(true);
    r.local.save = game(1, 12, 2); r.engine.changed(); await tick(5000); // a turn is committed during the fight
    expect(db.st.sets).toHaveLength(0);
    r.safe.on = true; await tick(2000);
    expect(r.applied).toHaveLength(1);
    expect(r.engine.status.pendingRemote).toBe(false);
    expect(db.st.sets.length).toBeLessThanOrEqual(1);
  });
  it('deferred apply re-compares: if local overtook the cloud while waiting, local wins', async () => {
    const db = fakeDb({ data: remoteDoc(game(1, 40, 4)) });
    const r = rig(game(1, 10, 2), async () => db.conn);
    r.safe.on = false;
    r.engine.start(); await tick(500);
    r.local.save = game(1, 70, 4);
    r.safe.on = true; await tick(2000);
    expect(r.applied).toHaveLength(0);
    expect(revOf(JSON.parse(docOf(db)!.save))).toBe(70);
  });
  it('a newer save noticed once through the live listener is applied; our own write echo is ignored', async () => {
    const db = fakeDb();
    const local = game(1, 6, 2);
    const r = rig(local, async () => db.conn);
    r.engine.start(); await tick(200);
    expect(db.st.sets).toHaveLength(1);
    db.push(db.snap({ pending: true })); await tick(50);                 // echo of our own write
    expect(r.applied).toHaveLength(0); expect(db.st.sets).toHaveLength(1);
    db.st.data = remoteDoc(game(1, 50, 5));                                 // another device
    db.push(db.snap({ fromCache: false })); await tick(100);
    expect(revOf(r.applied[0])).toBe(50);
    expect(db.st.sets).toHaveLength(1);                                     // applying never writes back: no loop
    await tick(30_000);
    expect(db.st.sets).toHaveLength(1);
  });
});

// ---------------- engine: writing ----------------
describe('cloud engine: write-through', () => {
  async function ready(local = game(1, 6, 2)) {
    const db = fakeDb();
    const r = rig(local, async () => db.conn);
    r.engine.start(); await tick(200);
    db.st.sets.length = 0;
    return { db, r };
  }
  it('debounces ~1.5 s and writes only the complete current save, one write for a burst', async () => {
    const { db, r } = await ready();
    for (let i = 1; i <= 5; i++) { r.local.save = game(1, 6 + i, 2); r.engine.changed(); await tick(300); }
    expect(db.st.sets).toHaveLength(0);
    await tick(1500);
    expect(db.st.sets).toHaveLength(1);
    expect(docOf(db)!.save).toBe(serializeSave(r.local.save));
    await tick(20_000);
    expect(db.st.sets).toHaveLength(1);          // unchanged data is never rewritten
  });
  it('constant activity still reaches the cloud (max wait ~15 s)', async () => {
    const { db, r } = await ready();
    for (let i = 1; i <= 80; i++) { r.local.save = game(1, 6 + i, 2); r.engine.changed(); await tick(400); }
    expect(db.st.sets.length).toBeGreaterThanOrEqual(2);
  });
  it('flush() starts the write synchronously (pagehide / visibilitychange)', async () => {
    const { db, r } = await ready();
    db.st.setDelayMs = 50;
    r.local.save = game(1, 9, 3); r.engine.changed();
    r.engine.flush();
    await tick(60);
    expect(db.st.sets).toHaveLength(1);
    expect(revOf(JSON.parse(docOf(db)!.save))).toBe(9);
  });
  it('one write at a time per doc: changes during a slow write wait, then exactly one more write', async () => {
    const { db, r } = await ready();
    db.st.setDelayMs = 3000;
    r.local.save = game(1, 7, 2); r.engine.changed(); await tick(1600);
    r.local.save = game(1, 8, 2); r.engine.changed();
    await tick(10_000);
    expect(db.st.sets.map((s) => (s as { rev: number }).rev)).toEqual([7, 8]);
  });
  it('a failed write shows "Save error - tap to retry", keeps retrying with backoff, and recovers', async () => {
    const { db, r } = await ready();
    db.st.setFails = true;
    r.local.save = game(1, 9, 3); r.engine.changed(); await tick(2000);
    expect(r.engine.status.state).toBe('error');
    expect(describeStatus(r.engine.status, Date.now()).canRetry).toBe(true);
    db.st.setFails = false;
    await tick(6000);
    expect(r.engine.status.state).toBe('ready');
    expect(revOf(JSON.parse(docOf(db)!.save))).toBe(9);
  });
  it('saveNow() writes at once and reports whether the cloud has it', async () => {
    const { db, r } = await ready();
    r.local.save = game(1, 9, 3); r.engine.changed();
    const p = r.engine.saveNow(); await tick(10);
    expect(await p).toBe(true);
    expect(db.st.sets).toHaveLength(1);
  });
  it('oversize documents are refused with a diagnostic, never silently truncated; a large kept copy is dropped first', async () => {
    const { db, r } = await ready();
    const huge = { ...game(1, 9, 3), flags: Object.fromEntries(Array.from({ length: 30000 }, (_, i) => [`k${i}_${'x'.repeat(30)}`, true])) } as SaveState;
    expect(serializeSave(huge).length).toBeGreaterThan(CLOUD_MAX_BYTES);
    r.local.save = huge; r.engine.changed(); await tick(3000);
    expect(db.st.sets).toHaveLength(0);
    expect(r.engine.status.state).toBe('error');
    expect(r.events.some((e) => e.type === 'oversize')).toBe(true);
  });
  it('does not write while a reset is in progress', async () => {
    const { db, r } = await ready();
    r.local.save = game(1, 9, 3); r.engine.changed();
    const ok = await r.engine.resetCloud();
    expect(ok).toBe(true); expect(db.st.deletes).toBe(1);
    await tick(5000);
    expect(db.st.sets).toHaveLength(0);
    r.engine.endReset();
  });
});

describe('cloud engine: reset and import', () => {
  it('reset that cannot reach the cloud is remembered and finished on the next connection, before any compare', async () => {
    const db = fakeDb({ data: remoteDoc(game(1, 80, 6)) });
    let ok = false;
    const fresh = createNewSave(9000, 1);
    const r = rig(fresh, async () => (ok ? db.conn : null));
    r.engine.start(); await tick(1000);
    expect(await r.engine.resetCloud()).toBe(false);
    r.engine.endReset();
    expect(JSON.parse(r.storage.get(CLOUD_META_KEY)!).pending).toBe('reset');
    await tick(95_000);
    ok = true; r.engine.retry(); await tick(500);
    expect(db.st.deletes).toBe(1);
    expect(r.applied).toHaveLength(0);                  // the old account save is NOT restored over the reset
    expect(JSON.parse(r.storage.get(CLOUD_META_KEY)!).pending).toBeUndefined();
  });
  it('an imported save beats a higher-scoring cloud save (forced), and the cloud copy is kept as previous', async () => {
    const cloudSave = game(1, 80, 9);
    const db = fakeDb({ data: remoteDoc(cloudSave) });
    const local = game(1, 80, 9);
    const r = rig(local, async () => db.conn);
    r.engine.start(); await tick(300);
    const imported = { ...game(7777, 5, 1), rev: 90 } as SaveState;
    r.local.save = imported; r.engine.changed(); r.engine.forceLocal();
    await tick(500);
    expect(docOf(db)!.save).toBe(serializeSave(imported));
    expect(docOf(db)!.previous?.save).toBe(serializeSave(cloudSave));
    expect(r.applied).toHaveLength(0);
  });
});

// ---------------- status text ----------------
describe('status text and the Home dot', () => {
  const mk = () => ({ state: 'ready' as const, lastSyncedAt: Date.now() - 120_000, dirtySince: null, error: null, pendingRemote: false, disabledReason: null });
  let base = mk();
  beforeEach(() => { base = mk(); });
  it('shows the four states calmly', () => {
    expect(describeStatus(base, Date.now()).text).toBe('Saved to your account ✓ 2 min ago');
    expect(describeStatus({ ...base, state: 'saving' }, Date.now()).text).toBe('Saving…');
    expect(describeStatus({ ...base, state: 'unavailable' }, Date.now()).text).toBe('Local only - sign in to the artifact to sync');
    expect(describeStatus({ ...base, state: 'error' }, Date.now()).text).toBe('Save error - tap to retry');
  });
  it('never says "connecting" forever: no platform, or a connection that drags on', () => {
    const now = Date.now();
    const conn = { ...base, state: 'connecting' as const, lastSyncedAt: null };
    expect(describeStatus(conn, now, true, { platform: false }).text).toBe('Saved on this device');
    expect(describeStatus({ ...conn, state: 'unavailable' }, now, true, { platform: false }).text).toBe('Saved on this device');
    expect(describeStatus(conn, now, true, { platform: true, connectingSince: now - 5_000 }).text).toMatch(/Connecting to your account/);
    const slow = describeStatus(conn, now, true, { platform: true, connectingSince: now - 16_000 });
    expect(slow.text).toBe('Account sync unavailable right now - saved on this device');
    expect(slow.canRetry).toBe(true);
    // the real connected states are unchanged
    expect(describeStatus(base, now, true, { platform: true, connectingSince: now - 60_000 }).text).toBe('Saved to your account ✓ 2 min ago');
  });
  it('the dot appears only when something is wrong', () => {
    const now = Date.now();
    expect(needsAttention(base, now, true, true)).toBe(false);
    expect(needsAttention({ ...base, dirtySince: now - 60_000 }, now, true, true)).toBe(false);
    expect(needsAttention({ ...base, dirtySince: now - 130_000 }, now, true, true)).toBe(true);
    expect(needsAttention({ ...base, dirtySince: now - 130_000 }, now, false, true)).toBe(false);   // offline: not a fault
    expect(needsAttention({ ...base, state: 'error' }, now, true, true)).toBe(true);
    expect(needsAttention(base, now, true, false)).toBe(true);                                     // storage failing
    expect(needsAttention({ ...base, state: 'unavailable' }, now, true, true)).toBe(false);          // nothing changed yet
  });
});

// ---------------- store: local layer ----------------
describe('store persistence', () => {
  let ls: Map<string, string>;
  let failing = false;
  async function freshStore() {
    vi.resetModules();
    const listeners: Record<string, Array<() => void>> = {};
    const add = (t: string, f: () => void) => { (listeners[t] ??= []).push(f); };
    Object.assign(globalThis, {
      window: {
        localStorage: {
          get length() { return ls.size; },
          key: (i: number) => [...ls.keys()][i] ?? null,
          getItem: (k: string) => { if (failing) throw new Error('denied'); return ls.get(k) ?? null; },
          setItem: (k: string, v: string) => { if (failing) throw new Error('denied'); ls.set(k, v); },
          removeItem: (k: string) => void ls.delete(k),
        },
        addEventListener: add, matchMedia: () => ({ matches: false }),
      },
      document: { hidden: false, addEventListener: add, documentElement: { classList: { toggle() { /* */ }, contains: () => false } } },
    });
    const mod = await import('../src/app/store');
    return { store: mod.store, fire: (t: string) => (listeners[t] ?? []).forEach((f) => f()) };
  }
  beforeEach(() => { ls = new Map(); failing = false; });
  afterEach(() => { delete (globalThis as Record<string, unknown>).window; delete (globalThis as Record<string, unknown>).document; });

  it('every committed change is written synchronously with a rising rev; unchanged saves are not re-stamped', async () => {
    const { store } = await freshStore();
    store.init();
    expect(revOf(store.save)).toBe(0);                    // boot is not a progress change
    store.set({ ...store.save, tokens: 5 });
    expect(JSON.parse(ls.get(SAVE_KEY)!).tokens).toBe(5);
    expect(JSON.parse(ls.get(SAVE_KEY)!).rev).toBe(1);
    store.set(store.save);                                // same content again
    expect(JSON.parse(ls.get(SAVE_KEY)!).rev).toBe(1);
    store.setFlag('x'); store.setSettings({ haptics: false });
    expect(JSON.parse(ls.get(SAVE_KEY)!).rev).toBe(3);
    expect(typeof JSON.parse(ls.get(SAVE_KEY)!).savedAt).toBe('number');
  });
  it('pagehide, visibilitychange (hidden) and beforeunload flush to localStorage synchronously and nudge the cloud', async () => {
    const { store, fire } = await freshStore();
    store.init();
    const onFlush = vi.fn(); store.hooks = { onFlush };
    store.set({ ...store.save, tokens: 9 });
    (store.save as { tokens: number }).tokens = 10;       // something mutated the live save in place, bypassing set()
    fire('pagehide');
    expect(JSON.parse(ls.get(SAVE_KEY)!).tokens).toBe(10);
    expect(onFlush).toHaveBeenCalledTimes(1);
    (store.save as { tokens: number }).tokens = 11;
    (globalThis as unknown as { document: { hidden: boolean } }).document.hidden = true;
    fire('visibilitychange');
    expect(JSON.parse(ls.get(SAVE_KEY)!).tokens).toBe(11);
    (store.save as { tokens: number }).tokens = 12;
    fire('beforeunload');
    expect(JSON.parse(ls.get(SAVE_KEY)!).tokens).toBe(12);
    expect(onFlush).toHaveBeenCalledTimes(3);
  });
  it('a mid-fight reload resumes the exact fight (board, turn, pending timing) and Home offers Resume', async () => {
    const { store } = await freshStore();
    store.init();
    const m = getMission('c1m2')!;
    const state = createCombat(m.encounters[0], { hero: 'garrick', weapon: { id: 'gatekeeper', name: 'G', family: 'greatsword', rarity: 'common', baseAttack: 10, description: '', region: 1 }, maxHp: 100, seed: 123 });
    const ae = { missionId: m.id, encounterIndex: 0, combat: { ...state, turn: 4 }, hpCarry: 100, txId: 'tx1', pendingTiming: { kind: 'strike' as const, turn: 4, grades: ['perfect', null] } } as unknown as NonNullable<SaveState['activeEncounter']>;
    store.set({ ...store.save, activeEncounter: ae });
    const before = JSON.parse(JSON.stringify(store.save.activeEncounter));
    // reload: a new store instance over the same localStorage
    const again = await freshStore();
    again.store.init();
    expect(again.store.save.activeEncounter).toEqual(before);
    expect(again.store.save.activeEncounter!.combat.turn).toBe(4);
    expect(homeMission(again.store.save)).toBe(m.id);
    expect(again.store.status).toBe('loaded');
  });
  it('localStorage that throws: progress stays in memory, the store reports it, nothing crashes', async () => {
    failing = true;
    const { store } = await freshStore();
    store.init();
    store.set({ ...store.save, tokens: 5 });
    expect(store.save.tokens).toBe(5);
    expect(store.storageFailing).toBe(true);
  });
  it('localStorage wiped between launches: a fresh store starts a new game (the cloud copy restores it)', async () => {
    const a = await freshStore(); a.store.init(); a.store.set({ ...a.store.save, tokens: 77 });
    ls.clear();
    const b = await freshStore(); b.store.init();
    expect(b.store.save.tokens).toBe(0);
    expect(b.store.status).toBe('new');
  });
  it('importSave keeps the previous progress under its own backup key and stamps the imported save above the old rev', async () => {
    const { store } = await freshStore();
    store.init();
    store.set({ ...store.save, tokens: 11 });
    const before = serializeSave(store.save);
    const incoming = game(4242, 3, 4);
    store.importSave(incoming);
    expect(ls.get(PREIMPORT_KEY)).toBe(before);
    expect(store.save.createdAt).toBe(4242);
    expect(revOf(store.save)).toBeGreaterThan(revOf(incoming));
    expect(JSON.parse(ls.get(SAVE_KEY)!).createdAt).toBe(4242);
    store.set({ ...store.save, tokens: 1 });               // a later write does not erase the pre-import copy
    expect(ls.get(PREIMPORT_KEY)).toBe(before);
  });
  it('resetAll clears local keys but keeps a pending cloud deletion; reset() on its own is local only', async () => {
    const { store } = await freshStore();
    store.init();
    store.set({ ...store.save, tokens: 11 });
    ls.set(CONFLICT_KEY, 'x'); ls.set(CLOUD_META_KEY, '{"pending":"reset"}');
    store.hooks = { resetCloud: async () => false, afterReset: vi.fn() };
    const r = await store.resetAll();
    expect(r.cloud).toBe('pending');
    expect(store.save.tokens).toBe(0);
    expect(ls.has(CONFLICT_KEY)).toBe(false);
    expect(ls.get(CLOUD_META_KEY)).toBe('{"pending":"reset"}');
    expect(store.hooks.afterReset).toHaveBeenCalled();
  });
  it('writeSave/loadSave stay compatible with a save that has no rev (old saves load as rev 0)', () => {
    const st = memStorage();
    const old = createNewSave(5, 5);
    writeSave(st, old);
    const r = loadSave(st, 1, 1);
    expect(r.status).toBe('loaded');
    expect(revOf(r.save)).toBe(0);
    expect(st.data.has(BACKUP_KEY)).toBe(false);
  });
});
