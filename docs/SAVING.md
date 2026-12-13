# Saving progress

Ironvale ships as one `index.html` shown inside a sandboxed iframe (the Claude artifact viewer, also inside the Claude iOS app).
`localStorage` there can be unavailable, partitioned or wiped between visits, so progress is kept in three independent layers.
The game always plays from the local save; the other two layers never block boot.

| Layer | Where | When it is written |
| --- | --- | --- |
| 1. Device | `localStorage` (`ironvale.save`, `.backup`, `.corrupt`, `.conflict`, `.preimport`, `.premigration.vN`), in-memory fallback if storage throws | synchronously on every committed change (`store.set`), and again on `pagehide`, `visibilitychange: hidden`, `beforeunload`, `freeze` |
| 2. Account | artifact private database, doc `data/users/<id>/ironvale` | debounced 1.5 s after a change (max wait 15 s), flushed on the same lifecycle events; best effort and async |
| 3. Save code | text the player copies (`IVSAVE1.<g\|p>.<version>.<checksum>.<base64url>`) | on demand in Settings > Progress > Save code |

## Files

- `src/app/store.ts` : local persistence, `rev`/`savedAt` stamping, lifecycle flush, `replace` (apply a restored save), `importSave`, `reset`, `resetAll`.
- `src/core/savesync.ts` : pure helpers: stamps and ordering, cloud document codec, save-code codec.
- `src/app/cloud.ts` : the sync engine (no DOM, no window; everything injected) and the status wording.
- `src/app/cloud_boot.ts` : browser wiring: `window.claude.use('db' | 'user')` (feature-detected, memoised), safe-point test, toast, Home dot, once-only notes.
- `src/ui/save_ui.ts`, `src/ui/css/saving.css` : Settings > Progress, Save code modal, Reset confirmation, notes.
- `tests/cloud.test.ts` (unit, fake db, fake timers), `scripts/save_audit.cjs` (browser, mock `window.claude`).

## The save stamp

Two optional fields on the save, so `SAVE_VERSION` stays 5 and every old save loads as `rev` 0:

- `rev` : +1 for every persisted change (also settings and each combat turn). Boot is not a change.
- `savedAt` : epoch ms, never moves backwards (`max(now, previous savedAt, clockHigh)`), so a rewound device clock cannot make a save look old.

Which save is further along (`compareStamps`):

- same game (same `createdAt`): higher `rev`, then later `savedAt`, then progress score (campaign stars + mastery + inventory), then a content hash so every device picks the same winner;
- different games (different `createdAt`, e.g. a wiped device started over): progress score first, then rev, savedAt, hash. A fresh game can never replace a played one because it was written later.

## Cloud document

```
{ schema: 1, v, rev, savedAt, score, sum, save: "<save JSON string>", previous?: { rev, savedAt, v, save } | { raw } }
```

The save is a JSON string (nested arrays and `undefined` are rejected by Firestore-like stores). `sum` is an FNV-1a checksum of it.
`previous` is the losing side of the last real conflict, or the raw text of an unreadable document. A late-game save with a fight in progress
is ~11 KB; the document with `previous` ~26 KB. Over ~500 KB `previous` is dropped with a diagnostic; over ~900 KB the write is refused
with a visible error (never truncated).

## Sync rules (cloud.ts)

1. Boot starts from the local save. The engine starts 300 ms after the first screen and resolves db + user in the background with backoff
   (0, 1, 2, 4, 8, 15, 30, 30 s: about 90 s), silent. Each attempt waits at most 10 s and shares one pending `claude.use` call. Null
   capabilities end as "Local only"; tapping retry, the page becoming visible, going online, or a late answer restarts it.
2. The first read is trusted only if the snapshot is not cache-only (`metadata.fromCache !== true`). A failed, slow or cache-only read is never
   treated as "nothing stored": nothing is written until a trusted read has been reconciled.
3. Reconcile: nothing stored -> push local (a pristine starter save is not pushed); corrupt -> never applied, kept as `previous.raw`, local pushed
   over it; newer app version -> hands off, sync disabled; otherwise the more advanced save wins.
4. Cloud ahead: applied only at a safe point (menus / tab roots, no modal; never combat, rewards, reveal). Otherwise it waits (polled every 1.5 s),
   local writes pause, and when the moment comes it is re-compared with the then-current local save. Applying keeps the stamp, rewrites localStorage,
   rebuilds the screen in view and toasts "Progress restored from your account". It does not write back (no loops) unless a conflict copy needs storing.
5. Local ahead: pushed at once.
6. Conflict kept: when the two diverged (different games, or both changed since the last common revision `baseRev`, or the loser had more progress) the loser goes to
   `ironvale.save.conflict` (local) and into the doc as `previous`. Plain "older ancestor" copies are not recorded. If nothing records what was last in sync (storage
   wiped), the engine assumes divergence and keeps the loser. Nothing is ever deleted by a sync decision.
7. `onSnapshot` is used to notice a newer remote revision (other device, or a cache-only first answer); our own echoes (`hasPendingWrites`) are ignored.
8. One write at a time (a promise queue), only when the stamp or `previous` changed; a change during a write schedules one more debounced write.
   Failed writes show "Save error - tap to retry" and retry at 5, 15, 45, 120 s.
9. Reset (Settings > Progress > Reset progress, type RESET): deletes the cloud doc first, then wipes local keys. If the cloud cannot be reached the deletion is remembered
   (`ironvale.cloud.meta.pending = reset`) and done on the next connection before any comparison, so the old account save is not restored over a reset.
10. Import (Save code > Paste): validated through `parseSave` (the migration path), confirmed, the previous save is kept at `ironvale.save.preimport`, the imported save is stamped
    above the old rev and is forced to win over the account copy (`pending = force`; the account copy goes to `previous`).

## UI

Settings > Progress: status line ("Saved to your account ✓ 2 min ago", "Saving…", "Local only - sign in to the artifact to sync", "Save error - tap to retry"; tapping it retries when it can),
Save now, Save code (Copy code / Paste code tabs), Reset progress. A small dot on the Home gear appears only when storage is failing, a write failed, or changes have been unsynced for more
than 2 minutes while online (and only when `window.claude` exists). One note, once (flag `saveNoteSeen`, so it syncs), after the first cleared mission explains how saving works. If localStorage
fails and the account is unreachable, a one-time panel offers the Save code.

## Combat

`activeEncounter` is persisted by the combat screen at each turn commit (`persist()` -> `store.set`), including `pendingTiming`. A reload restores it and Home shows Resume
(`homeMission`). Covered by `tests/cloud.test.ts` and `scripts/save_audit.cjs`.

## What the tests cannot prove (verify after publishing)

The real platform database was not reachable from the build environment; everything above is proven against a fake db / mock `window.claude`. After publishing with `capabilities: { db: {}, user: {} }`:

1. Open the artifact signed in, play one fight, then open Settings > Progress: status should reach "Saved to your account ✓". Check `window.__iv.cloud.status` and `window.__iv.cloud.diag` in the console.
2. Confirm the doc exists at `data/users/<id>/ironvale` (db tools) and has `save`, `rev`, `previous` fields; that `snap.metadata.fromCache` is really a boolean and `snap.exists` a property.
3. Wipe site data / use a private window, reopen: progress returns within seconds with the toast. Try the same on the Claude iOS app.
4. Signed out: status reads "Local only - sign in to the artifact to sync", no errors, the game plays normally, the Home dot appears after 2 min of unsynced change.
5. Two devices: play on A, open B: B shows A's progress at a menu. Play on both at once: the older side appears under `ironvale.save.conflict` / `previous`.
6. Reset on one device: the doc disappears; the other device does not resurrect it unless it holds older local progress (known gap below).

## Known gaps

- A device holding an old local save will push it to an empty account doc after another device reset (no tombstone).
- Two devices playing at the same moment: one side's recent changes are kept only as the conflict copy, not merged.
- Applying a cloud save waits for a menu; a player who stays in one long fight keeps the local copy until it ends.
- UI-only "seen" dots (navbar) live only in localStorage and are not synced.
- The Save code is not encrypted; it is the save in plain (gzipped) JSON. No secrets are stored in it.
