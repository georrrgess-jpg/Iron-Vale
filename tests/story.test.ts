import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { SCENES, PHASE_LINES, landDue, landFlag, sceneAfter, sceneBefore, sceneFlag, seenScenes, storyCatchUp } from '../src/core/content/story';
import { CHAPTERS } from '../src/core/content/campaign';
import { VO_META } from '../src/game/vo_meta';
import type { SaveState } from '../src/core/types';

type S = Pick<SaveState, 'flags' | 'progress'>;
const upTo = (chapter: number, missions: number, flags: Record<string, boolean> = {}): S => {
  const progress: SaveState['progress'] = {};
  for (let c = 1; c <= chapter; c++) for (let i = 1; i <= 8; i++) if (c < chapter || i <= missions) progress[`c${c}m${i}`] = { cleared: true, stars: 1 } as SaveState['progress'][string];
  return { flags, progress };
};

describe('story script', () => {
  it('keeps every scene short and every line in the voice script', () => {
    const script = new Map((JSON.parse(readFileSync('docs/VOICE_SCRIPT.json', 'utf8')) as Array<{ id: string; text: string }>).map((l) => [l.id, l.text]));
    for (const s of SCENES) {
      expect(s.lines.length, s.id).toBeGreaterThan(0);
      expect(s.lines.length, s.id).toBeLessThanOrEqual(5);
      for (const l of s.lines) { expect(l.text.length, l.id).toBeLessThanOrEqual(90); expect(script.get(l.id), l.id).toBe(l.text); }
    }
    for (const [id, text] of Object.entries(PHASE_LINES)) expect(script.get(id), id).toBe(text);
  });
  it('tells the opening in under 20 seconds of voice and pauses', () => {
    const lines = SCENES.find((s) => s.id === 'open')!.lines;
    const secs = lines.reduce((n, l) => n + ((VO_META as Record<string, number>)[l.id] ?? 0) + 0.24, 0.3);
    expect(secs).toBeLessThan(20);
  });
  it('has a scene before and after every boss, and a scene for every hero who joins', () => {
    for (const c of CHAPTERS) {
      expect(SCENES.some((s) => s.id === `c${c.id}_boss`)).toBe(true);
      expect(SCENES.find((s) => s.id === `c${c.id}_end`)?.joins ?? null).toBe(c.heroUnlock);
    }
  });
});

describe('when a scene plays', () => {
  it('opens a new game, each new land and each boss once', () => {
    expect(sceneBefore({ flags: {}, progress: {} }, 'c1m1')?.id).toBe('open');
    expect(sceneBefore(upTo(1, 8), 'c2m1')?.id).toBe('c2_start');
    expect(sceneBefore(upTo(2, 7), 'c2m8')?.id).toBe('c2_boss');
    expect(sceneBefore(upTo(2, 7, { [sceneFlag('c2_boss')]: true }), 'c2m8')).toBeNull();
    expect(sceneBefore(upTo(2, 2), 'c2m3')).toBeNull();
    expect(sceneBefore(upTo(3, 1), 'c2m8')).toBeNull();       // replays stay quiet
    expect(sceneAfter(upTo(2, 8), 'c2m8')?.joins).toBe('kite');
    expect(sceneAfter(upTo(2, 8), 'c2m7')).toBeNull();
  });
  it('files everything an older save has lived through, and never replays it', () => {
    const old = upTo(4, 3);
    const add = storyCatchUp(old)!;
    const save: S = { ...old, flags: { ...old.flags, ...add } };
    expect(storyCatchUp(save)).toBeNull();
    expect(landDue(save)).toBe(0);
    for (const m of ['c1m1', 'c3m8', 'c4m1', 'c4m4']) expect(sceneBefore(save, m)).toBeNull();
    expect(sceneBefore(upTo(4, 7, save.flags), 'c4m8')?.id).toBe('c4_boss');
    expect(seenScenes(save).map((s) => s.id)).toContain('c3_end');
  });
  it('holds one land-freed ceremony per boss', () => {
    const s = upTo(1, 8, { 'story:init': true });
    expect(landDue(s)).toBe(1);
    expect(landDue({ ...s, flags: { ...s.flags, [landFlag(1)]: true } })).toBe(0);
  });
});
