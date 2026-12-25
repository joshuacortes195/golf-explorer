import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { CourseEntry, CourseInfo, Hole, XZ } from '../src/course/format.ts';
import { isRebuilt, REBUILT } from '../src/course/rebuilt.ts';
import { besideLine, greenFrom, hazardsFrom, hazardsOf, inside, middleOf, readGreen, slopeAt, tiltWords } from '../src/course/guide.ts';
import { Land } from '../src/course/land.ts';
import { Surface } from '../src/physics/ground.ts';

// a flat field with one tilted plane, a hole playing north, a square green and whatever gets painted on it
const N = 401;
function field(slopeX = 0, slopeZ = 0, paint: (x: number, z: number) => number = () => 0): Land {
  const heights = new Uint16Array(N * N), surface = new Uint8Array(4 * (N - 1) * (N - 1));
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) heights[j * N + i] = Math.round((50 + (i - 200) * slopeX + (j - 200) * slopeZ) / 0.001);
  const c = 2 * (N - 1);
  for (let j = 0; j < c; j++) for (let i = 0; i < c; i++) surface[j * c + i] = paint((i + 0.5) / 2 - 200, (j + 0.5) / 2 - 200);
  const info = { height: { cols: N, rows: N, cell: 1, min: 0, scale: 0.001 }, surface: { cols: c, rows: c, cell: 0.5 }, error: null } as unknown as CourseInfo;
  return new Land({ info, heights, surface, error: null, kinds: null, things: null, photos: null, trees: new Float32Array(0), far: null, made: true });
}
const green: XZ[] = [[-10, -160], [10, -160], [10, -130], [-10, -130]];
const hole: Hole = { number: 1, par: 4, line: [[0, 150], [0, 0], [0, -145]], tee: [0, 150], pin: [0, -145], green };

describe('distances to the green', () => {
  it('measures front, middle and back along the line you stand on', () => {
    const g = greenFrom([0, 150], hole, field());
    expect(g.front).toBeCloseTo(280, 6);
    expect(g.middle).toBeCloseTo(295, 6);
    expect(g.back).toBeCloseTo(310, 6);
    expect(g.plays).toBeCloseTo(295, 2);
  });
  it('from the side the green is as deep as it is wide', () => {
    const g = greenFrom([150, -145], hole, field());
    expect([g.front, g.middle, g.back].map(Math.round)).toEqual([140, 150, 160]);
  });
  it('plays longer uphill by the climb', () => {
    // two percent up to the north
    const g = greenFrom([0, 150], hole, field(0, -0.02));
    expect(g.rise).toBeCloseTo(5.9, 1);
    expect(g.plays).toBeCloseTo(300.9, 1);
  });
  it('knows when you are standing on it', () => {
    const g = greenFrom([0, -140], hole, field());
    expect(g.on).toBe(true);
    expect(g.front).toBe(0);
    expect(g.back).toBeCloseTo(20, 6);
  });
});

describe('what is in the way', () => {
  // a bunker on the right 20 m wide, a pond across the hole, a tiny patch, and a bunker by the green on the left
  const land = field(0, 0, (x, z) => {
    if (x > 12 && x < 22 && z > -60 && z < -40) return Surface.Bunker;
    if (z > 40 && z < 60 && Math.abs(x) < 60) return Surface.Water;
    if (x > -15 && x < -13 && z > 90 && z < 92) return Surface.Bunker;
    if (x > -20 && x < -12 && z > -150 && z < -140) return Surface.Bunker;
    return Surface.Fairway;
  });
  const all = hazardsOf(land, hole, [hole]);
  it('finds each one once, and skips specks', () => {
    expect(all.map((h) => `${h.kind} ${h.side}${h.byGreen ? ' green' : ''}`).toSorted()).toEqual(['bunker left green', 'bunker right', 'water across']);
  });
  it('says where it starts and what clears it', () => {
    const [water, bunker] = hazardsFrom(hole.tee, all, hole);
    expect(water.kind).toBe('water');
    expect(water.reach).toBeCloseTo(90, 0);
    expect(bunker.reach).toBeCloseTo(Math.hypot(12, 190), 0);
    expect(bunker.carry).toBeCloseTo(Math.hypot(22, 210), 0);
  });
  it('drops the ones behind you', () => {
    expect(hazardsFrom([0, 0], all, hole).map((h) => h.kind)).toEqual(['bunker', 'bunker']);
  });
  it('leaves out one that belongs to the hole next door', () => {
    const next: Hole = { ...hole, number: 2, line: [[30, 150], [30, -145]], green: green.map(([x, z]) => [x + 30, z] as XZ), pin: [30, -145], tee: [30, 150] };
    const far = field(0, 0, (x, z) => (x > 28 && x < 34 && z > -20 && z < 0 ? Surface.Bunker : Surface.Fairway));
    expect(hazardsOf(far, hole, [hole, next])).toHaveLength(0);
    expect(hazardsOf(far, next, [hole, next])).toHaveLength(1);
  });
});

describe('the green', () => {
  it('reads a plain two percent tilt', () => {
    const land = field(0, -0.02), r = readGreen(land, hole, hole.tee);
    expect(slopeAt(land, 0, -145).slope).toBeCloseTo(0.02, 3);
    // it's higher to the north, so a ball rolls south, back at the player
    expect(slopeAt(land, 0, -145).way[1]).toBeCloseTo(1, 2);
    expect(r.average).toBeCloseTo(0.02, 3);
    expect(r.deep).toBeGreaterThan(28);
    expect(r.backUp).toBeCloseTo(0.02 * r.deep, 2);
    expect(tiltWords(r)).toBe('back to front');
  });
  it('names both ways when it leans both ways, and flat when it is', () => {
    expect(tiltWords(readGreen(field(0.02, -0.02), hole, hole.tee))).toContain('right to left');
    expect(tiltWords(readGreen(field(), hole, hole.tee))).toBe('close to flat overall');
  });
  it('knows left from right and in from out', () => {
    expect(besideLine([5, 0], hole.line).side).toBeCloseTo(5, 6);
    expect(besideLine([-5, 0], hole.line).side).toBeCloseTo(-5, 6);
    expect(inside([0, -145], green)).toBe(true);
    expect(inside([0, -100], green)).toBe(false);
    expect(middleOf(green).map(Math.round)).toEqual([0, -145]);
  });
});

// the real courses, checked for numbers that couldn't be right
const root = new URL('../public/courses/', import.meta.url);
const list = existsSync(new URL('index.json', root)) ? (JSON.parse(readFileSync(new URL('index.json', root), 'utf8')) as CourseEntry[]) : [];
it.skipIf(!list.length)('only calls a green rebuilt on a course and hole that exist', () => {
  for (const [id, { holes, from }] of Object.entries(REBUILT)) {
    expect(list.some((c) => c.id === id), id).toBe(true);
    for (const n of holes) { expect(n).toBeGreaterThan(0); expect(n).toBeLessThanOrEqual(18); expect(isRebuilt(id, n)).toBe(true); }
    expect(from.length).toBeGreaterThan(0);
  }
  expect(isRebuilt('pebble-beach', 7)).toBe(false);
});
describe.skipIf(!list.length).each(list)('the guide on $name', ({ id }) => {
  const read = (f: string) => { const b = readFileSync(new URL(`${id}/${f}`, root)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer; };
  const info = JSON.parse(readFileSync(new URL(`${id}/course.json`, root), 'utf8')) as CourseInfo;
  const land = new Land({ info, made: false, error: null, kinds: null, things: null, photos: null, heights: new Uint16Array(read(info.height.file)), surface: new Uint8Array(read(info.surface.file)), trees: new Float32Array(0), far: null });
  it('gives every hole sensible numbers', () => {
    let bunkers = 0;
    for (const h of info.holes) {
      const g = greenFrom(h.tee, h, land), r = readGreen(land, h, h.tee);
      expect(g.front, `${h.number}`).toBeLessThan(g.middle);
      expect(g.back, `${h.number}`).toBeGreaterThan(g.middle);
      expect(g.back - g.front, `${h.number} depth`).toBeGreaterThan(8);
      expect(g.back - g.front, `${h.number} depth`).toBeLessThan(75);
      // no real green averages more than this
      expect(r.average, `${h.number} slope`).toBeLessThan(0.09);
      for (const z of hazardsFrom(h.tee, hazardsOf(land, h, info.holes), h)) {
        expect(z.carry).toBeGreaterThanOrEqual(z.reach);
        if (z.kind === 'bunker') bunkers++;
      }
    }
    expect(bunkers).toBeGreaterThan(15);
  });
});
