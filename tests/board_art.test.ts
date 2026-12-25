import { describe, expect, it } from 'vitest';
import { existsSync, statSync } from 'node:fs';
import processed from '../art/processed.json';
import { nearComplete } from '../src/ui/board';

const LIST = processed as Record<string, { w: number; h: number; bytes: number }>;
const KEYS = ['bk_1', 'bk_2', 'bk_3', 'bk_4', 'bk_1h', 'bk_2h', 'bk_3h', 'bk_4h', 'bk_well', 'bk_hex', 'bk_stone', 'bk_crack', 'bk_gem', 'bk_heart', 'bk_thorn', 'bk_shards', 'bk_frame', 'sw_house', 'sw_car'];

describe('rendered board set', () => {
  it('every sprite the board asks for is registered and on disk, within its byte budget', () => {
    let total = 0;
    for (const k of KEYS) {
      const f = `public/assets/img/${k}.webp`;
      expect(LIST[k], k).toBeTruthy();
      expect(existsSync(f), f).toBe(true);
      expect(statSync(f).size).toBe(LIST[k].bytes);
      total += LIST[k].bytes;
    }
    expect(total).toBeLessThan(250 * 1024);
  });
  it('the shard atlas holds 8 frames for 3 shapes of 4 elements', () => {
    expect([LIST.bk_shards.w, LIST.bk_shards.h]).toEqual([56 * 8, 56 * 12]);
  });
});

describe('near-complete cue', () => {
  it('marks the missing cells of a line one or two blocks short, and nothing else', () => {
    const b = Array.from({ length: 64 }, (_, i) => (i >= 16 && i < 23 ? 1 : 0));
    expect([...nearComplete(b)]).toEqual([23]);
    expect([...nearComplete(b, [23])]).toEqual([]);
  });
});
