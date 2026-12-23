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
    const t = course.trees;
    for (let i = 0; i < t.length; i += 5) {
      const key = treeKey(t[i], t[i + 1]);
      const list = this.treeGrid.get(key);
      if (list) list.push(i);
      else this.treeGrid.set(key, [i]);
    }
  }

  // reads the grid as a smooth curved sheet (a quadratic b spline), so slopes never jump at the edge of a cell.
  // hands back the height and how it changes along x and z
  private sheet(x: number, z: number): [number, number, number] {
    const gx = clamp((x + this.halfX) / this.cell, 0, this.cols - 1);
    const gz = clamp((z + this.halfZ) / this.cell, 0, this.rows - 1);
    const ix = Math.round(gx), iz = Math.round(gz);
    const fx = gx - ix, fz = gz - iz;
    const wx = [0.5 * (0.5 - fx) ** 2, 0.75 - fx * fx, 0.5 * (0.5 + fx) ** 2];
    const wz = [0.5 * (0.5 - fz) ** 2, 0.75 - fz * fz, 0.5 * (0.5 + fz) ** 2];
    const dx = [fx - 0.5, -2 * fx, fx + 0.5];
    const dz = [fz - 0.5, -2 * fz, fz + 0.5];
    let h = 0, sx = 0, sz = 0;
    for (let j = 0; j < 3; j++) {
      const row = clamp(iz + j - 1, 0, this.rows - 1) * this.cols;
      for (let i = 0; i < 3; i++) {
        const v = this.raw[row + clamp(ix + i - 1, 0, this.cols - 1)];
        h += v * wx[i] * wz[j];
        sx += v * dx[i] * wz[j];
        sz += v * wx[i] * dz[j];
      }
    }
    return [h, sx / this.cell, sz / this.cell];
  }

  height(x: number, z: number): number {
    return this.sheet(x, z)[0];
  }

  normal(x: number, z: number): Vec3 {
    const [, sx, sz] = this.sheet(x, z);
    return unit([-sx, 1, -sz]);
  }

  surface(x: number, z: number): SurfaceId {
    const s = this.course.info.surface;
    const i = Math.floor(x / s.cell + s.cols / 2), j = Math.floor(z / s.cell + s.rows / 2);
    if (i < 0 || j < 0 || i >= s.cols || j >= s.rows) return Surface.Outside;
    const v = this.course.surface[j * s.cols + i];
    return v <= 8 ? (v as SurfaceId) : Surface.Rough;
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
