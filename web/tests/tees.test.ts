import { readFileSync, readdirSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { CourseInfo } from '../src/course/format.ts';
import { greenFrom, hazardsFrom, type Hazard } from '../src/course/guide.ts';
import type { Land } from '../src/course/land.ts';
import { TEE_COLORS, usualTee } from '../src/course/tees.ts';

const ROOT = 'public/courses/';
const courses = readdirSync(ROOT).filter((d) => statSync(ROOT + d).isDirectory()).map((d) => JSON.parse(readFileSync(`${ROOT}${d}/course.json`, 'utf8')) as CourseInfo);

describe('the tees', () => {
  it('starts on the white ones, or the second longest without them', () => {
    const info = (colors: string[]) => ({ tees: colors.map((color) => ({ name: color, color, total: 1 })) }) as CourseInfo;
    expect(usualTee(info(['black', 'blue', 'white']))).toBe(2);
    expect(usualTee(info(['black', 'blue']))).toBe(1);
    expect(usualTee(info(['blue']))).toBe(0);
    expect(usualTee({} as CourseInfo)).toBe(0);
  });

  it('has every course\'s card, with yards that add up and a spot inside the course', () => {
    for (const c of courses) {
      expect(c.tees?.length, c.id).toBeGreaterThan(2);
      c.tees!.forEach((set, i) => {
        expect(TEE_COLORS[set.color], `${c.id} ${set.color}`).toBeTruthy();
        expect(c.holes.reduce((n, h) => n + h.tees![i]!.yards, 0), `${c.id} ${set.name}`).toBe(set.total);
        for (const h of c.holes) {
          const [x, z] = h.tees![i]!.at;
          expect(Math.abs(x) < c.size.x / 2 && Math.abs(z) < c.size.z / 2).toBe(true);
          // the walk to the green has to be about what the card says. a few back tees aren't on the map, so those sit on the closest box
          const line = [[x, z], ...h.line.slice(1, -1), h.pin] as [number, number][];
          const straight = Math.hypot(x - h.pin[0], z - h.pin[1]), walk = line.reduce((n, p, k) => (k ? n + Math.hypot(p[0] - line[k - 1][0], p[1] - line[k - 1][1]) : 0), 0);
          const card = h.tees![i]!.yards * 0.9144;
          expect(card > straight - 30 && card < Math.max(walk, straight) + 36, `${c.id} ${h.number} ${set.name}: card ${card}, straight ${straight}, walk ${walk}`).toBe(true);
        }
      });
    }
  });
});

describe('the numbers on the edges', () => {
  it('puts front and back where the line crosses the green', () => {
    const hole = { number: 1, par: 4, line: [[0, 150], [0, -150]], tee: [0, 150], pin: [0, -150], green: [[-10, -140], [10, -140], [10, -160], [-10, -160]] } as CourseInfo['holes'][0];
    const g = greenFrom([0, 150], hole, { height: () => 0 } as unknown as Land);
    expect(g.frontAt[1]).toBeCloseTo(-140, 5);
    expect(g.backAt[1]).toBeCloseTo(-160, 5);
    const sand: Hazard = { kind: 'bunker', at: [5, 0], rim: [[5, 10], [5, -10], [0, 0]], byGreen: false, side: 'right' };
    const [h] = hazardsFrom([0, 150], [sand], hole);
    expect(h.reachAt).toEqual([5, 10]);
    expect(h.carryAt).toEqual([5, -10]);
  });
});
