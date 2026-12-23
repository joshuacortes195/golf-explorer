import { describe, expect, it } from 'vitest';
import { Land } from '../src/course/land.ts';
import { practiceCourse } from '../src/course/practice.ts';
import { BAG, swing } from '../src/physics/clubs.ts';
import { Surface } from '../src/physics/ground.ts';
import { playShot } from '../src/physics/shot.ts';

const course = practiceCourse();
const land = new Land(course);

describe('the course as ground', () => {
  it('has grids that match their header', () => {
    const { height, surface, trees, error } = course.info;
    expect(course.heights.length).toBe(height.cols * height.rows);
    expect(course.surface.length).toBe(surface.cols * surface.rows);
    expect(course.trees.length).toBe(trees.count * 5);
    expect(course.error?.length).toBe((error?.cols ?? 0) * (error?.rows ?? 0));
  });

  it('reads heights close to the grid and slopes that match the heights', () => {
    const { cols, cell, min, scale } = course.info.height;
    for (let k = 0; k < 200; k++) {
      const i = 20 + ((k * 37) % 800), j = 20 + ((k * 91) % 800);
      const x = i * cell - land.halfX, z = j * cell - land.halfZ;
      expect(land.height(x, z)).toBeCloseTo(min + course.heights[j * cols + i] * scale, 0);
      // the drawn grid sits exactly on the ground the ball uses
      expect(land.height(x, z)).toBeCloseTo(land.heights[j * cols + i], 3);
      const e = 0.01;
      const n = land.normal(x + 0.3, z + 0.2);
      expect(-n[0] / n[1]).toBeCloseTo((land.height(x + 0.3 + e, z + 0.2) - land.height(x + 0.3 - e, z + 0.2)) / (2 * e), 2);
    }
  });

  it('puts tees and pins on the right surfaces', () => {
    for (const h of course.info.holes) {
      expect(land.surface(...h.tee)).toBe(Surface.Tee);
      expect(land.surface(...h.pin)).toBe(Surface.Green);
    }
    expect(land.surface(9999, 0)).toBe(Surface.Outside);
  });

  it('never lets a ball under the ground on any hole with any club', () => {
    let lowest = Infinity;
    for (const h of course.info.holes) for (const club of BAG.filter((c) => c.speed > 0)) {
      const heading = Math.atan2(h.line[1][0] - h.tee[0], -(h.line[1][1] - h.tee[1]));
      const shot = playShot([h.tee[0], 0, h.tee[1]], swing(club, 1, heading), land);
      for (const { pos } of shot.path) lowest = Math.min(lowest, pos[1] - land.height(pos[0], pos[2]));
    }
    expect(lowest).toBeGreaterThan(-0.01);
  }, 60_000);
});
