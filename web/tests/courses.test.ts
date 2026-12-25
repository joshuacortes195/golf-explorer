import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { CourseEntry, CourseInfo } from '../src/course/format.ts';
import { Land } from '../src/course/land.ts';
import { BAG, swing } from '../src/physics/clubs.ts';
import { Surface } from '../src/physics/ground.ts';
import { playShot } from '../src/physics/shot.ts';
import { groundY } from '../src/render/terrain.ts';

const root = new URL('../public/', import.meta.url);
const bytes = (path: string) => { const b = readFileSync(new URL(path, root)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer; };
const json = <T>(path: string) => JSON.parse(readFileSync(new URL(path, root), 'utf8')) as T;

const has = existsSync(new URL('courses/index.json', root));
const list = has ? json<CourseEntry[]>('courses/index.json') : [];

// the real course files, each one checked the way the page uses it
describe.skipIf(!has).each(list)('$name', ({ id }) => {
  const info = json<CourseInfo>(`courses/${id}/course.json`);
  const at = (file: string) => bytes(`courses/${id}/${file}`);
  const land = new Land({
    info, made: false, error: null, kinds: null, things: null, photos: null, heights: new Uint16Array(at(info.height.file)), surface: new Uint8Array(at(info.surface.file)),
    trees: new Float32Array(at(info.trees.file)), far: info.far ? { heights: new Uint16Array(at(info.far.height.file)), land: new Uint8Array(at(info.far.land.file)) } : null,
  });

  it('has 18 holes with the tee on a tee and the pin on a green', () => {
    expect(info.holes).toHaveLength(18);
    for (const h of info.holes) {
      expect(land.surface(...h.pin), `pin ${h.number}`).toBe(Surface.Green);
      expect(land.surface(...h.tee), `tee ${h.number}`).toBe(Surface.Tee);
    }
  });

  it('joins the land around without a step, all the way along the edge', () => {
    let worst = 0;
    const step = (x: number, z: number, dx: number, dz: number) => {
      worst = Math.max(worst, Math.abs(groundY(land, x + dx * 0.01, z + dz * 0.01) - groundY(land, x - dx * 0.01, z - dz * 0.01)));
    };
    for (let x = -land.halfX; x <= land.halfX; x += 0.5) { step(x, land.halfZ, 0, 1); step(x, -land.halfZ, 0, -1); }
    for (let z = -land.halfZ; z <= land.halfZ; z += 0.5) { step(land.halfX, z, 1, 0); step(-land.halfX, z, -1, 0); }
    // two points 2 cm apart, so even a steep cliff only climbs a few cm between them
    expect(worst).toBeLessThan(0.1);
  });

  it('ends every shot that leaves the course at the sea or out of bounds, never under the ground', () => {
    const driver = swing(BAG[0], 1, 0);
    for (const h of info.holes) for (let a = 0; a < 6; a++) {
      const shot = playShot([h.tee[0], land.height(...h.tee), h.tee[1]], { ...driver, heading: (a * Math.PI) / 3 }, land);
      const [x, y, z] = shot.final;
      expect(y - land.height(x, z)).toBeGreaterThan(-0.5);
      if (Math.abs(x) > land.halfX || Math.abs(z) > land.halfZ) expect(['water', 'outside']).toContain(shot.end);
    }
  }, 60_000);
});

// every club shows its own model, nothing borrowed
describe.skipIf(!existsSync(new URL('models/models.json', root)))('the bag', () => {
  it('has a model file for each club', () => {
    const models = json<{ name: string; file: string }[]>('models/models.json');
    for (const club of BAG) {
      const m = models.find((v) => v.name === club.model);
      expect(m, club.name).toBeDefined();
      expect(existsSync(new URL(`models/${m!.file}`, root))).toBe(true);
    }
    expect(new Set(BAG.map((c) => c.model)).size).toBe(BAG.length);
  });
});
