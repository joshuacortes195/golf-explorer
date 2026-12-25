import { describe, expect, it } from 'vitest';
import { readPlace, writePlace } from '../src/game/link.ts';

describe('the share link', () => {
  it('opens the same place it was made from', () => {
    for (const place of [
      { course: 'torrey-pines-south', hole: 2, view: 'green' as const, eye: null },
      { course: 'los-verdes', hole: 14, view: 'orbit' as const, eye: [-120, 340, 2.5, 0.42, 320] as [number, number, number, number, number] },
      { course: 'rancho-park', hole: 0, view: 'play' as const, eye: null },
    ]) expect(readPlace(writePlace(place))).toEqual(place);
    expect(writePlace({ course: 'los-verdes', hole: null, view: 'orbit', eye: null })).toBe('?course=los-verdes');
  });

  it('ignores nonsense and pulls wild numbers back in', () => {
    expect(readPlace('?hole=-3&view=constructor&eye=1_2_3')).toEqual({ course: null, hole: null, view: 'orbit', eye: null });
    // links from when there was a flyover
    expect(readPlace('?hole=2&view=fly&at=0.5')).toEqual({ course: null, hole: 1, view: 'orbit', eye: null });
    expect(readPlace('?hole=2.5').hole).toBe(null);
    const p = readPlace('?hole=1&view=look&eye=99999_-99999_1_9_1e9');
    expect(p.eye).toEqual([3000, -3000, 1, 1.45, 1600]);
    expect(readPlace('?eye=____').eye).toBe(null);
  });
});
