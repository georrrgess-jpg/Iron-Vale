import { BOSS_DAMAGE_BY_CHAPTER, BOSS_DAMAGE_FACTOR, BOSS_HP_BY_CHAPTER, BOSS_HP_FACTOR } from '../src/core/balance';
import { describe, expect, it } from 'vitest';
import {
  CHAPTERS, FIRST_MISSION, MISSIONS, TUTORIAL_SHAPES, TUTORIAL_SOLUTION, TUTORIAL_START, TUTORIAL_TRAYS,
  bossMissionId, chapterOf, getMission, isMissionUnlocked, nextMission,
} from '../src/core/content/campaign';
import { ENEMIES, ROSTER, baseEnemyId } from '../src/core/content/enemies';
import { HEROES, SKINS, WEAPONS, getWeapon, itemKind } from '../src/core/content/items';
import { chapterPool, eligibleItems, tiers } from '../src/core/chest';
import type { SaveState } from '../src/core/types';

const CH1_NAMES = ['Training Yard', 'Gatehouse', 'Ash Steps', 'Banner Walk', 'Broken Bridge', 'Tower Ascent', 'Bell Court', 'Bell Tyrant'];

function progressThrough(lastBossCleared: number): Pick<SaveState, 'progress'> {
  const progress: SaveState['progress'] = {};
  for (let c = 1; c <= lastBossCleared; c++) for (let i = 1; i <= 8; i++) progress[`c${c}m${i}`] = { cleared: true, stars: 1 };
  return { progress };
}

describe('campaign structure', () => {
  it('has exactly 88 missions, 11 chapters, 11 bosses', () => {
    expect(MISSIONS).toHaveLength(88);
    expect(new Set(MISSIONS.map((m) => m.id)).size).toBe(88);
    expect(CHAPTERS).toHaveLength(11);
    const bosses = MISSIONS.filter((m) => m.kind === 'boss');
    expect(bosses).toHaveLength(11);
    for (const b of bosses) {
      expect(b.index).toBe(8);
      expect(b.encounters).toHaveLength(1);
      expect(b.encounters[0].enemy.boss).toBeDefined();
      expect(b.encounters[0].enemy.name).toBe(CHAPTERS[b.chapter - 1].boss);
    }
  });

  it('uses the exact chapter-1 mission names and per-chapter mission kinds', () => {
    expect(MISSIONS.filter((m) => m.chapter === 1).map((m) => m.name)).toEqual(CH1_NAMES);
    for (let c = 1; c <= 11; c++) {
      const ms = MISSIONS.filter((m) => m.chapter === c);
      expect(ms.map((m) => m.kind)).toEqual(['standard', 'standard', 'standard', 'standard', 'standard', 'challenge', 'challenge', 'boss']);
      for (const m of ms.filter((x) => x.kind !== 'boss')) expect(m.encounters).toHaveLength(2);
      expect(new Set(ms.map((m) => m.name)).size).toBe(8);
    }
  });

  it('chains every mission via nextMission from c1m1', () => {
    const seen: string[] = [];
    let id: string | null = FIRST_MISSION;
    while (id) { seen.push(id); id = nextMission(id); }
    expect(seen).toEqual(MISSIONS.map((m) => m.id));
    expect(nextMission('c10m8')).toBe('c11m1');
    expect(nextMission('c11m8')).toBeNull();
    expect(chapterOf('c7m3')).toBe(7);
  });

  it('unlocks missions sequentially', () => {
    const empty = { progress: {} };
    expect(isMissionUnlocked(empty, 'c1m1')).toBe(true);
    expect(isMissionUnlocked(empty, 'c1m2')).toBe(false);
    expect(isMissionUnlocked({ progress: { c1m1: { cleared: true, stars: 1 } } }, 'c1m2')).toBe(true);
    expect(isMissionUnlocked(progressThrough(1), 'c2m1')).toBe(true);
    expect(isMissionUnlocked(progressThrough(1), 'c2m2')).toBe(false);
    expect(isMissionUnlocked(empty, 'nope')).toBe(false);
  });

  it('implements the chapter-1 reward ladder and hero/signature unlocks', () => {
    expect(getMission('c1m1')!.tutorialChest).toBe('twin_fangs');
    expect(getMission('c1m3')!.firstClearReward).toEqual([{ kind: 'weapon', id: 'cindermaul' }]);
    expect(getMission('c1m4')!.firstClearReward).toEqual([{ kind: 'skin', id: 'garrick_blackguard' }]);
    expect(getMission('c1m8')!.firstClearReward).toEqual([{ kind: 'weapon', id: 'bellbreaker' }, { kind: 'hero', id: 'bast' }]);
    for (const h of HEROES.filter((x) => x.unlockChapter > 0)) {
      expect(getMission(bossMissionId(h.unlockChapter))!.firstClearReward).toContainEqual({ kind: 'hero', id: h.id });
    }
    for (const c of CHAPTERS) {
      const w = getWeapon(c.signatureWeapon)!;
      expect(w.signatureBoss).toBe(c.id);
      expect(getMission(bossMissionId(c.id))!.firstClearReward![0]).toEqual({ kind: 'weapon', id: c.signatureWeapon });
    }
  });

  it('discloses stars and featured loot for every mission', () => {
    for (const m of MISSIONS) {
      expect(m.skill.text.length).toBeGreaterThan(0);
      expect(m.hpStarThreshold).toBeGreaterThan(0);
      expect(itemKind(m.featuredLoot)).not.toBeNull();
      for (const e of m.encounters) expect(e.enemy.maxHp).toBeGreaterThan(0);
    }
  });

  it('family challenges only ask for families guaranteed to be owned by then', () => {
    for (const m of MISSIONS.filter((x) => x.skill.id === 'family')) {
      const guaranteed = new Set(['gatekeeper', 'twin_fangs']);
      for (const p of MISSIONS) {
        if (p.id === m.id) break;
        for (const r of p.firstClearReward ?? []) if (r.kind === 'weapon') guaranteed.add(r.id);
      }
      const fams = [...guaranteed].map((id) => getWeapon(id)!.family);
      expect(fams, m.id).toContain(m.skill.family);
    }
  });
});

describe('chest pools per chapter', () => {
  it('every chapter tier has an eligible weapon (before and after its boss)', () => {
    for (let c = 1; c <= 10; c++) {
      for (const cleared of [c - 1, c]) {
        const p = progressThrough(cleared);
        const pool = chapterPool(p, c);
        const save = { ownedSkins: SKINS.map((s) => s.id), unlockedHeroes: HEROES.map((h) => h.id) };
        const t = tiers(eligibleItems(save, pool)); // all skins owned -> weapons only
        for (const r of ['common', 'rare', 'epic', 'legendary'] as const) expect(t[r].length, `ch${c} ${r}`).toBeGreaterThan(0);
      }
    }
  });

  it('Deathknell enters the pool only after the Bell Tyrant', () => {
    expect(chapterPool({ progress: {} }, 1)).not.toContain('bellbreaker');
    expect(chapterPool(progressThrough(1), 1)).toContain('bellbreaker');
    expect(chapterPool({ progress: {} }, 1).sort()).toEqual(
      ['cindermaul', 'dawnspike', 'garrick_duskguard', 'garrick_wayfarer', 'gatekeeper', 'riftbreaker', 'twin_fangs'],
    );
  });

  it('bow family exists and weapon ids are unique', () => {
    expect(WEAPONS.some((w) => w.family === 'bow')).toBe(true);
    expect(new Set(WEAPONS.map((w) => w.id)).size).toBe(WEAPONS.length);
  });
});

describe('enemies', () => {
  it('Bell Tyrant is tutorial-friendly with two phases', () => {
    const bt = ENEMIES.c1_bell_tyrant;
    expect(bt.maxHp).toBe(Math.round(300 * BOSS_HP_FACTOR * (BOSS_HP_BY_CHAPTER[1] ?? 1))); // tuned in balance.ts (sim_combat)
    expect(bt.armor).toBe(6);
    expect(bt.boss!.thresholds).toEqual([0.6]);
    expect(bt.boss!.phases).toHaveLength(2);
    expect(bt.boss!.phases[1].notice.length).toBeGreaterThan(0);
    expect(bt.boss!.phases[0].pattern.some((i) => i.interruptible && i.damage === Math.round(18 * BOSS_DAMAGE_FACTOR * (BOSS_DAMAGE_BY_CHAPTER[1] ?? 1)))).toBe(true);
  });

  it('later bosses have 3 phases at 60% / 25%', () => {
    for (const r of ROSTER.slice(1)) {
      expect(r.boss.boss!.phases).toHaveLength(3);
      expect(r.boss.boss!.thresholds).toEqual([0.6, 0.25]);
    }
  });

  it('each chapter teaches its mechanic', () => {
    const intents = (c: number) => {
      const r = ROSTER[c - 1];
      return [...r.regulars.flatMap((e) => e.pattern), ...r.boss.boss!.phases.flatMap((p) => p.pattern)];
    };
    const mech = (c: number) => [...ROSTER[c - 1].regulars, ROSTER[c - 1].boss].flatMap((e) => e.mechanics ?? []).map((m) => m.kind);
    expect(mech(2)).toContain('thorns');
    expect(intents(3).some((i) => (i.tempo ?? 1) > 1) && intents(3).some((i) => (i.tempo ?? 1) < 1)).toBe(true);
    expect(mech(4)).toContain('reserved');
    expect(mech(5)).toContain('shielded');
    for (let c = 1; c <= 5; c++) expect(intents(c).every((i) => i.hits === 1)).toBe(true);
    expect(intents(6).some((i) => i.hits === 2)).toBe(true);
    expect(intents(7).some((i) => i.status)).toBe(true);
    const choir = ROSTER[7].boss.boss!.phases;
    expect(choir[0].pattern.every((i) => i.tempo! > 1) && choir[1].pattern.every((i) => i.tempo! < 1)).toBe(true);
    expect(mech(9)).toContain('stance');
    expect(new Set(mech(10)).size).toBeGreaterThanOrEqual(3);
    for (let c = 1; c <= 6; c++) expect(intents(c).every((i) => !i.status)).toBe(true);
  });

  it('ids are unique and chapter-prefixed', () => {
    const ids = Object.keys(ENEMIES);
    expect(new Set(ids).size).toBe(ids.length);
    for (const r of ROSTER) for (const e of [...r.regulars, r.boss]) expect(e.id.startsWith(`c${r.chapter}_`)).toBe(true);
  });
});

describe('tutorial authored start', () => {
  it('has 14 distinct authored cells and three trays of three', () => {
    expect(TUTORIAL_START).toHaveLength(14);
    expect(new Set(TUTORIAL_START.map(([i]) => i)).size).toBe(14);
    expect(TUTORIAL_TRAYS.every((t) => t.length === 3)).toBe(true);
    const m = getMission('c1m1')!;
    expect(m.encounters[0].startCells).toHaveLength(14);
    expect(m.encounters[0].authoredTrays).toEqual(TUTORIAL_TRAYS);
    expect(m.encounters[0].tutorial).toBe('place');
  });

  it('the documented solution is legal and produces the intended clears', () => {
    const board = new Array(64).fill(0);
    for (const [i, c] of TUTORIAL_START) board[i] = c;
    const clearsPerTray: number[] = [];
    TUTORIAL_SOLUTION.forEach((tray, t) => {
      expect(tray.map((p) => p[0]).sort()).toEqual([...TUTORIAL_TRAYS[t]].sort());
      let lines = 0;
      for (const [shape, r0, c0] of tray) {
        const cells = TUTORIAL_SHAPES[shape].map(([r, c]) => [r0 + r, c0 + c]);
        for (const [r, c] of cells) {
          expect(r >= 0 && r < 8 && c >= 0 && c < 8, `${shape} in bounds`).toBe(true);
          expect(board[r * 8 + c], `${shape}@${r0},${c0} overlaps`).toBe(0);
          board[r * 8 + c] = 1;
        }
        const full: number[] = [];
        for (let r = 0; r < 8; r++) if ([0, 1, 2, 3, 4, 5, 6, 7].every((c) => board[r * 8 + c])) full.push(...[0, 1, 2, 3, 4, 5, 6, 7].map((c) => r * 8 + c));
        for (let c = 0; c < 8; c++) if ([0, 1, 2, 3, 4, 5, 6, 7].every((r) => board[r * 8 + c])) full.push(...[0, 1, 2, 3, 4, 5, 6, 7].map((r) => r * 8 + c));
        const rowsCols = full.length / 8;
        lines += rowsCols;
        for (const i of full) board[i] = 0;
      }
      clearsPerTray.push(lines);
    });
    expect(clearsPerTray).toEqual([2, 1, 0]);
  });
});

describe('chapter 1 variety and tutorial length (critic P1-7, P1-35)', () => {
  const ms = ['c1m1', 'c1m2', 'c1m3', 'c1m4', 'c1m5'].map((id) => getMission(id)!);
  it('every standard mission 1-1..1-5 brings a foe the player has not met yet', () => {
    const seen = new Set<string>();
    for (const m of ms) {
      const names = m.encounters.map((e) => e.enemy.name);
      expect(names.some((n) => !seen.has(n)), m.id).toBe(true);
      names.forEach((n) => seen.add(n));
    }
    // no two of these missions field the same pair
    expect(new Set(ms.map((m) => m.encounters.map((e) => `${e.enemy.name}:${e.enemy.maxHp}`).join('+'))).size).toBe(ms.length);
  });
  it('tutorial fights (1-1, 1-2) are about 20-30% shorter than the regular cultist and sentry', () => {
    const [cultist, sentry] = ROSTER[0].regulars;
    for (const m of ms.slice(0, 2)) for (const e of m.encounters) expect(e.enemy.maxHp).toBeLessThanOrEqual(Math.round(Math.max(cultist.maxHp, sentry.maxHp) * 0.8));
    expect(ms[0].encounters[1].enemy.maxHp).toBeLessThanOrEqual(Math.round(cultist.maxHp * 0.72));
  });
  it('variants reuse existing art (base id) and are listed', () => {
    for (const m of ms) for (const e of m.encounters) expect(ENEMIES[e.enemy.id] ?? ROSTER[0].regulars.find((r) => r.id === e.enemy.id)).toBeTruthy();
    expect(baseEnemyId('c1_iron_sentry_warden')).toBe('c1_iron_sentry');
    expect(baseEnemyId('c1_ward_cultist_acolyte_elite')).toBe('c1_ward_cultist');
  });
});
