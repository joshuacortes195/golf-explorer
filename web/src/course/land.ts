import type { Ground, SurfaceId } from '../physics/ground.ts';
import { Surface } from '../physics/ground.ts';
import { unit, type Vec3 } from '../physics/vec.ts';
import type { Course } from './format.ts';

// the course as solid ground: height, slope and surface at any point. the same numbers drive the ball and the picture
export class Land implements Ground {
  readonly course: Course;
  // grid heights after a light smoothing, metres. this is what gets drawn
  readonly heights: Float32Array;
  readonly cols: number;
  readonly rows: number;
  readonly cell: number;
  readonly halfX: number;
  readonly halfZ: number;
  // the land around as metres, sea floor pushed under the water. null when the course file has none
  readonly farMap: Float32Array | null = null;
  // sea level in metres, null when there's no sea near
  readonly sea: number | null;
  // raw heights as metres
  private readonly raw: Float32Array;
  // trees sorted into 16 m squares so a ball only checks the ones next to it
  private readonly treeGrid = new Map<number, number[]>();

  constructor(course: Course) {
    this.course = course;
    const { cols, rows, cell, min, scale } = course.info.height;
    this.cols = cols;
    this.rows = rows;
    this.cell = cell;
    this.halfX = ((cols - 1) * cell) / 2;
    this.halfZ = ((rows - 1) * cell) / 2;
    const raw = new Float32Array(cols * rows);
    for (let i = 0; i < raw.length; i++) raw[i] = min + course.heights[i] * scale;
    this.raw = raw;
    this.heights = smooth(raw, cols, rows);
    const { far } = course.info;
    const level = this.sea = (course.far && far?.seaLevel) ?? null;
    // sea inside the course's box is flat at sea level in the file. the drawn ground ducks under there, or it would flicker
    // through the sea's own sheet
    if (level !== null) for (let i = 0; i < raw.length; i++) if (raw[i] < level + 0.06) this.heights[i] = level - 3;
    if (far && course.far) {
      const { heights: fh, land } = course.far;
      const g = far.height, l = far.land, sea = far.seaLevel;
      this.farMap = Float32Array.from(fh, (v, i) => {
        const y = g.min + v * g.scale;
        // the sea is drawn as its own flat sheet, so the ground there ducks under it
        if (sea === null || y > sea + 1.5) return y;
        const a = Math.round((((i % g.cols) + 0.5) / g.cols) * l.cols - 0.5), b = Math.round(((Math.floor(i / g.cols) + 0.5) / g.rows) * l.rows - 0.5);
        return land[b * l.cols + a] === 3 ? sea - 5 : Math.max(y, sea + 0.4);
      });
    }
    const t = course.trees;
    for (let i = 0; i < t.length; i += 5) {
      const key = treeKey(t[i], t[i + 1]);
      const list = this.treeGrid.get(key);
      if (list) list.push(i);
      else this.treeGrid.set(key, [i]);
    }
  }

  // reads the grid as a smooth curved sheet (a quadratic b spline), so slopes never jump at the edge of a cell. what 0 gives the
  // height, 1 and 2 how it changes along x and z. a shot asks thousands of times, so this makes no arrays
  private sheet(x: number, z: number, what: 0 | 1 | 2): number {
    const { cols, rows, raw, cell } = this;
    const gx = clamp((x + this.halfX) / cell, 0, cols - 1), gz = clamp((z + this.halfZ) / cell, 0, rows - 1);
    const ix = Math.round(gx), iz = Math.round(gz);
    const fx = gx - ix, fz = gz - iz;
    let sum = 0;
    for (let j = -1; j <= 1; j++) {
      const row = clamp(iz + j, 0, rows - 1) * cols;
      const wz = what === 2 ? slopeWeight(j, fz) : weight(j, fz);
      for (let i = -1; i <= 1; i++) sum += raw[row + clamp(ix + i, 0, cols - 1)] * wz * (what === 1 ? slopeWeight(i, fx) : weight(i, fx));
    }
    return what === 0 ? sum : sum / cell;
  }

  // ground height anywhere. past the edge it starts from the exact edge height and settles into the coarser map of the land around
  // over 160 m, the same steps as groundAt in shared.ts, so there's never a gap. the sea counts as solid at its own level
  height(x: number, z: number): number {
    const h = this.sheet(x, z, 0);
    const ix = clamp(x, -this.halfX, this.halfX), iz = clamp(z, -this.halfZ, this.halfZ);
    if (!this.farMap || (ix === x && iz === z)) return h;
    const there = this.farHeight(x, z);
    // settles much sooner over the sea, or the beach would stick out into the water
    const deep = clamp(((this.sea ?? -1e5) - there) / 3, 0, 1);
    const ease = 160 - 90 * deep * deep * (3 - 2 * deep);
    const t = Math.min(1, Math.hypot(x - ix, z - iz) / ease);
    return Math.max(this.sea ?? -Infinity, there + (h - this.farHeight(ix, iz)) * (1 - t * t * (3 - 2 * t)));
  }

  normal(x: number, z: number): Vec3 {
    return unit([-this.sheet(x, z, 1), 1, -this.sheet(x, z, 2)]);
  }

  surface(x: number, z: number): SurfaceId {
    const s = this.course.info.surface;
    const i = Math.floor(x / s.cell + s.cols / 2), j = Math.floor(z / s.cell + s.rows / 2);
    // past the edge everything is out of bounds, except that the sea is still water
    if (i < 0 || j < 0 || i >= s.cols || j >= s.rows) return this.sea !== null && this.farLand(x, z) === 3 && this.height(x, z) < this.sea + 0.5 ? Surface.Water : Surface.Outside;
    const v = this.course.surface[j * s.cols + i];
    return v <= 8 ? (v as SurfaceId) : Surface.Rough;
  }

  // height of the land around at a point, plain blend of the four nearest corners, same as gridAt in shared.ts
  farHeight(x: number, z: number): number {
    const g = this.course.info.far!.height, map = this.farMap!;
    const gx = clamp(x / g.cell + (g.cols - 1) / 2, 0, g.cols - 1), gz = clamp(z / g.cell + (g.rows - 1) / 2, 0, g.rows - 1);
    const i = Math.min(g.cols - 2, Math.floor(gx)), j = Math.min(g.rows - 2, Math.floor(gz));
    const fx = gx - i, fz = gz - j, at = j * g.cols + i;
    return (map[at] * (1 - fx) + map[at + 1] * fx) * (1 - fz) + (map[at + g.cols] * (1 - fx) + map[at + g.cols + 1] * fx) * fz;
  }

  // what's on the land around: 0 open, 1 trees, 2 built up, 3 water. null past its edge or when there's no map
  farLand(x: number, z: number): number | null {
    const l = this.course.info.far?.land, data = this.course.far?.land;
    if (!l || !data) return null;
    const i = Math.floor(x / l.cell + l.cols / 2), j = Math.floor(z / l.cell + l.rows / 2);
    return i < 0 || j < 0 || i >= l.cols || j >= l.rows ? null : data[j * l.cols + i];
  }

  // leaves slow a ball inside a tree crown. a crown is an egg shape over the top two thirds of the tree
  leaves(x: number, y: number, z: number): number {
    const t = this.course.trees;
    const cx = Math.floor(x / 16), cz = Math.floor(z / 16);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      for (const i of this.treeGrid.get(cellKey(cx + a, cz + b)) ?? []) {
        const r = t[i + 4], tall = t[i + 3];
        const dx = (x - t[i]) / r, dz = (z - t[i + 1]) / r;
        const dy = (y - (t[i + 2] + tall * 0.62)) / (tall * 0.38);
        if (dx * dx + dz * dz + dy * dy < 0.8) return 0.35;
      }
    }
    return 0;
  }

  // top of the tallest tree within reach of a point, or the ground when there's none. for flying the camera over them
  canopyTop(x: number, z: number, reach: number): number {
    const t = this.course.trees;
    let top = this.height(x, z);
    const cx = Math.floor(x / 16), cz = Math.floor(z / 16);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      for (const i of this.treeGrid.get(cellKey(cx + a, cz + b)) ?? []) {
        if (Math.hypot(t[i] - x, t[i + 1] - z) < t[i + 4] + reach) top = Math.max(top, t[i + 2] + t[i + 3]);
      }
    }
    return top;
  }

  // the middle and the 95 percent mark of the error grid in cm, how much of it is empty, and a round number to end the
  // color scale on. null when the course has no error map
  errorStats(): { middle: number; most: number; empty: number; top: number } | null {
    const e = this.course.info.error, data = this.course.error;
    if (!e || !data) return null;
    const counts = new Uint32Array(256);
    for (const v of data) counts[v]++;
    const total = data.length - counts[255];
    if (!total) return null;
    const mark = (share: number) => {
      let n = 0;
      for (let v = 0; v < 255; v++) { n += counts[v]; if (n >= total * share) return v * e.scale * 100; }
      return 254 * e.scale * 100;
    };
    const most = mark(0.95);
    return { middle: mark(0.5), most, empty: counts[255] / data.length, top: [2, 5, 10, 20, 40].find((t) => t >= most * 1.3) ?? 100 };
  }

  // one sigma height error in metres at a point, null where nothing was measured or there's no error map
  errorAt(x: number, z: number): number | null {
    const e = this.course.info.error, data = this.course.error;
    if (!e || !data) return null;
    const i = clamp(Math.floor(x / e.cell + e.cols / 2), 0, e.cols - 1);
    const j = clamp(Math.floor(z / e.cell + e.rows / 2), 0, e.rows - 1);
    const v = data[j * e.cols + i];
    return v === 255 ? null : v * e.scale;
  }
}

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
// how much each of three neighbours counts, and how fast that changes. f is -0.5 to 0.5 from the middle one
const weight = (k: number, f: number) => (k === 0 ? 0.75 - f * f : 0.5 * (0.5 + k * f) ** 2);
const slopeWeight = (k: number, f: number) => (k === 0 ? -2 * f : f + 0.5 * k);
const cellKey = (a: number, b: number) => (a + 4096) * 8192 + b + 4096;
const treeKey = (x: number, z: number) => cellKey(Math.floor(x / 16), Math.floor(z / 16));

// the b spline's own value at every grid corner, an eighth from each neighbour. the drawn ground then passes through
// exactly the surface the ball rolls on
function smooth(raw: Float32Array, cols: number, rows: number): Float32Array {
  const pass = new Float32Array(raw.length);
  const out = new Float32Array(raw.length);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const at = j * cols + i;
    pass[at] = 0.75 * raw[at] + 0.125 * (raw[i > 0 ? at - 1 : at] + raw[i < cols - 1 ? at + 1 : at]);
  }
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const at = j * cols + i;
    out[at] = 0.75 * pass[at] + 0.125 * (pass[j > 0 ? at - cols : at] + pass[j < rows - 1 ? at + cols : at]);
  }
  return out;
}
