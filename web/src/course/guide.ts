import { Surface } from '../physics/ground.ts';
import type { Hole, XZ } from './format.ts';
import type { Land } from './land.ts';

// the course guide's numbers: how far to the green, what's in the way and how the green tilts. all plain math on the course
// file, no drawing in here. metres everywhere, the panels turn them into yards

// a bunker or some water on a hole, before anyone asks how far it is
export type Hazard = {
  kind: 'bunker' | 'water';
  // the middle of it, for the label
  at: XZ;
  // points along its edge, the distances get measured to these
  rim: XZ[];
  // next to the green, or out along the hole
  byGreen: boolean;
  side: 'left' | 'right' | 'across';
};
// the same one seen from a spot: where it starts and what it takes to clear it
// reachAt and carryAt are the two spots on its edge those numbers are measured to
export type HazardAt = Hazard & { reach: number; carry: number; reachAt: XZ; carryAt: XZ };
export type GreenAt = {
  front: number; middle: number; back: number;
  // the spots on the edge the front and back numbers belong to
  frontAt: XZ; backAt: XZ;
  // how much higher the middle of the green is than the spot, and the shot that feels like
  rise: number; plays: number;
  // true when the spot is on the green itself
  on: boolean;
};

const dist = (a: XZ, b: XZ) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// the closest point on a line of straight pieces: how far away it is, and which side of the line you're on (right is positive)
export function besideLine(p: XZ, line: readonly XZ[]): { far: number; side: number } {
  let far = Infinity, side = 0;
  for (let i = 1; i < line.length; i++) {
    const [ax, az] = line[i - 1], dx = line[i][0] - ax, dz = line[i][1] - az;
    const long = dx * dx + dz * dz;
    if (!long) continue;
    const t = Math.min(1, Math.max(0, ((p[0] - ax) * dx + (p[1] - az) * dz) / long));
    const ox = p[0] - ax - dx * t, oz = p[1] - az - dz * t, d = Math.hypot(ox, oz);
    // z points south, so this comes out positive to the right of where you're walking
    if (d < far) { far = d; side = (dx * (p[1] - az) - dz * (p[0] - ax)) / Math.sqrt(long); }
  }
  return { far, side };
}

// inside a closed outline or not
export function inside(p: XZ, shape: readonly XZ[]): boolean {
  let yes = false;
  for (let i = 0, j = shape.length - 1; i < shape.length; j = i++) {
    const [ax, az] = shape[i], [bx, bz] = shape[j];
    if (az > p[1] !== bz > p[1] && p[0] < ((bx - ax) * (p[1] - az)) / (bz - az) + ax) yes = !yes;
  }
  return yes;
}

// distance to an outline, zero inside it
const toShape = (p: XZ, shape: readonly XZ[]) => (inside(p, shape) ? 0 : besideLine(p, [...shape, shape[0]]).far);

// the middle of the green by area, not by how many points someone drew
export function middleOf(shape: readonly XZ[]): XZ {
  let area = 0, x = 0, z = 0;
  const [ox, oz] = shape[0];
  for (let i = 0, j = shape.length - 1; i < shape.length; j = i++) {
    const ax = shape[j][0] - ox, az = shape[j][1] - oz, bx = shape[i][0] - ox, bz = shape[i][1] - oz;
    const c = ax * bz - bx * az;
    area += c; x += (ax + bx) * c; z += (az + bz) * c;
  }
  return area ? [ox + x / (3 * area), oz + z / (3 * area)] : shape[0];
}

// front, middle and back of the green, measured along the line from where you stand through its middle
export function greenFrom(from: XZ, hole: Hole, land: Land): GreenAt {
  const mid = middleOf(hole.green), middle = dist(from, mid);
  const ux = (mid[0] - from[0]) / (middle || 1), uz = (mid[1] - from[1]) / (middle || 1);
  const hits: number[] = [];
  for (let i = 0, j = hole.green.length - 1; i < hole.green.length; j = i++) {
    const [ax, az] = hole.green[j], dx = hole.green[i][0] - ax, dz = hole.green[i][1] - az;
    const cross = ux * dz - uz * dx;
    if (Math.abs(cross) < 1e-9) continue;
    const ox = ax - from[0], oz = az - from[1];
    const along = (ox * dz - oz * dx) / cross, t = (ox * uz - oz * ux) / cross;
    if (t >= 0 && t < 1 && along > 0) hits.push(along);
  }
  const on = inside(from, hole.green);
  const rise = land.height(...mid) - land.height(...from);
  // the rule of thumb golfers use: a foot of climb plays like a foot more, a drop a foot less
  const front = on ? 0 : Math.min(middle, ...hits), back = Math.max(middle, ...hits);
  const spot = (d: number): XZ => [from[0] + ux * d, from[1] + uz * d];
  return { front, middle, back, frontAt: spot(front), backAt: spot(back), rise, plays: Math.max(0, middle + rise), on };
}

// how far off the hole's line something still counts, and how big it has to be, square metres
const WIDE = { bunker: 42, water: 55 };
const SMALLEST = { bunker: 8, water: 40 };

// finds every bunker and pond on a hole by walking over the painted ground. ones that belong to the hole next door are left out
export function hazardsOf(land: Land, hole: Hole, all: readonly Hole[]): Hazard[] {
  const s = land.course.info.surface, data = land.course.surface;
  const line = [...hole.line.slice(0, -1), hole.pin];
  const reach = WIDE.water + 10;
  const xs = [...line, ...hole.green].map((p) => p[0]), zs = [...line, ...hole.green].map((p) => p[1]);
  const col = (x: number) => Math.min(s.cols, Math.max(0, Math.floor(x / s.cell + s.cols / 2)));
  const row = (z: number) => Math.min(s.rows, Math.max(0, Math.floor(z / s.cell + s.rows / 2)));
  const i0 = col(Math.min(...xs) - reach), i1 = col(Math.max(...xs) + reach), j0 = row(Math.min(...zs) - reach), j1 = row(Math.max(...zs) + reach);
  const w = i1 - i0, h = j1 - j0;
  const seen = new Uint8Array(w * h);
  const spot = (k: number): XZ => [(i0 + (k % w) + 0.5 - s.cols / 2) * s.cell, (j0 + Math.floor(k / w) + 0.5 - s.rows / 2) * s.cell];
  const what = (k: number) => data[(j0 + Math.floor(k / w)) * s.cols + i0 + (k % w)];
  const others = all.filter((o) => o !== hole);
  const mid = middleOf(hole.green), wide = Math.max(...hole.green.map((p) => dist(p, mid))) + 25;
  const found: Hazard[] = [];

  for (let start = 0; start < w * h; start++) {
    if (seen[start]) continue;
    const type = what(start);
    if (type !== Surface.Bunker && type !== Surface.Water) continue;
    const kind = type === Surface.Bunker ? 'bunker' : 'water';
    // gathers the whole patch, corner to corner counts as touching
    const patch: number[] = [start], rim: XZ[] = [];
    let size = 0, x = 0, z = 0;
    seen[start] = 1;
    while (patch.length) {
      const k = patch.pop()!, a = k % w, b = Math.floor(k / w), p = spot(k);
      let edge = false;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const c = a + di, d = b + dj;
        if (c < 0 || d < 0 || c >= w || d >= h) continue;
        const n = d * w + c;
        if (what(n) !== type) { edge = true; continue; }
        if (!seen[n]) { seen[n] = 1; patch.push(n); }
      }
      // only the part near the hole counts, a lake or the sea can go on for miles
      // measuring to the green's outline is slow, so spots nowhere near it get skipped first
      if (besideLine(p, line).far > WIDE[kind] && (dist(p, mid) > wide || toShape(p, hole.green) > 25)) continue;
      size++; x += p[0]; z += p[1];
      if (edge) rim.push(p);
    }
    if (size * s.cell * s.cell < SMALLEST[kind] || !rim.length) continue;
    const at: XZ = [x / size, z / size];
    const { far, side } = besideLine(at, line), green = toShape(at, hole.green);
    // it belongs to another hole when that one is clearly closer
    const mine = Math.min(far, green);
    if (others.some((o) => Math.min(besideLine(at, o.line).far, toShape(at, o.green)) < mine - 12) && mine > 18) continue;
    // every fourth point is plenty, they're half a metre apart
    const thin = rim.filter((_, i) => i % Math.max(1, Math.floor(rim.length / 160)) === 0);
    const lefts = thin.some((p) => besideLine(p, line).side < -4), rights = thin.some((p) => besideLine(p, line).side > 4);
    found.push({ kind, at, rim: thin, byGreen: green < 22, side: lefts && rights ? 'across' : side < 0 ? 'left' : 'right' });
  }
  return found;
}

// how far each one starts and ends from a spot, closest first. ones behind you or that you're standing in drop out
export function hazardsFrom(from: XZ, hazards: readonly Hazard[], hole: Hole): HazardAt[] {
  // ahead means toward the next bend of the hole, not straight at the flag
  const mid = middleOf(hole.green);
  const next = hole.line.slice(1, -1).find((p) => dist(p, mid) < dist(from, mid) - 40) ?? mid;
  const wx = next[0] - from[0], wz = next[1] - from[1], long = Math.hypot(wx, wz) || 1;
  return hazards.flatMap((h) => {
    let reach = Infinity, carry = 0, reachAt = h.at, carryAt = h.at;
    for (const p of h.rim) {
      const d = dist(from, p);
      if (d < reach) { reach = d; reachAt = p; }
      if (d > carry) { carry = d; carryAt = p; }
    }
    const ahead = ((h.at[0] - from[0]) * wx + (h.at[1] - from[1]) * wz) / long;
    return ahead < 5 || reach < 3 ? [] : [{ ...h, reach, carry, reachAt, carryAt }];
  }).toSorted((a, b) => a.reach - b.reach);
}

// how steep the ground is and which way it falls, measured across two metres so one bad laser point can't make a slope up
export function slopeAt(land: Land, x: number, z: number): { slope: number; way: XZ } {
  const sx = (land.height(x + 1, z) - land.height(x - 1, z)) / 2, sz = (land.height(x, z + 1) - land.height(x, z - 1)) / 2;
  const slope = Math.hypot(sx, sz);
  return { slope, way: slope > 1e-6 ? [-sx / slope, -sz / slope] : [0, 0] };
}

export type GreenRead = {
  // average and near the steepest slope, as a share (0.02 is 2 percent)
  average: number; steep: number;
  // the height between its lowest and highest spot
  drop: number;
  // how much higher the back is than the front, and the right side than the left, coming in from a spot
  backUp: number; rightUp: number;
  deep: number; wide: number;
  // share of the green under 3 percent, about as steep as a hole normally gets cut on
  flat: number;
};

// sums up a whole green as seen from where you're coming in
export function readGreen(land: Land, hole: Hole, from: XZ): GreenRead {
  const mid = middleOf(hole.green);
  const d = dist(from, mid) || 1, ux = (mid[0] - from[0]) / d, uz = (mid[1] - from[1]) / d;
  const xs = hole.green.map((p) => p[0]), zs = hole.green.map((p) => p[1]);
  const slopes: number[] = [];
  let lo = Infinity, hi = -Infinity;
  // a flat plane laid through the green, its tilt is what you see from the fairway
  let n = 0, sa = 0, sb = 0, sh = 0, saa = 0, sbb = 0, sab = 0, sah = 0, sbh = 0, a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
  for (let x = Math.min(...xs); x <= Math.max(...xs); x += 0.75) for (let z = Math.min(...zs); z <= Math.max(...zs); z += 0.75) {
    if (!inside([x, z], hole.green)) continue;
    const h = land.height(x, z);
    slopes.push(slopeAt(land, x, z).slope);
    lo = Math.min(lo, h); hi = Math.max(hi, h);
    // a runs front to back, b left to right
    const a = (x - mid[0]) * ux + (z - mid[1]) * uz, b = (z - mid[1]) * ux - (x - mid[0]) * uz;
    n++; sa += a; sb += b; sh += h; saa += a * a; sbb += b * b; sab += a * b; sah += a * h; sbh += b * h;
    a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b);
  }
  if (!n) return { average: 0, steep: 0, drop: 0, backUp: 0, rightUp: 0, deep: 0, wide: 0, flat: 1 };
  const aa = saa - (sa * sa) / n, bb = sbb - (sb * sb) / n, ab = sab - (sa * sb) / n, ah = sah - (sa * sh) / n, bh = sbh - (sb * sh) / n;
  const det = aa * bb - ab * ab || 1;
  const tiltA = (ah * bb - bh * ab) / det, tiltB = (bh * aa - ah * ab) / det;
  slopes.sort((p, q) => p - q);
  return {
    average: slopes.reduce((p, q) => p + q, 0) / n, steep: slopes[Math.floor(n * 0.95)], drop: hi - lo,
    backUp: tiltA * (a1 - a0), rightUp: tiltB * (b1 - b0), deep: a1 - a0, wide: b1 - b0, flat: slopes.filter((s) => s < 0.03).length / n,
  };
}

// the green's main tilt in words, like "back to front, and a bit to the left"
export function tiltWords({ backUp, rightUp, deep, wide }: GreenRead): string {
  const a = backUp / (deep || 1), b = rightUp / (wide || 1);
  if (Math.hypot(a, b) < 0.006) return 'close to flat overall';
  const long = a > 0 ? 'back to front' : 'front to back', across = b > 0 ? 'right to left' : 'left to right';
  const [big, small] = [Math.max(Math.abs(a), Math.abs(b)), Math.min(Math.abs(a), Math.abs(b))];
  const [first, second] = Math.abs(a) >= Math.abs(b) ? [long, across] : [across, long];
  return small > big * 0.4 ? `${first} and ${second}` : first;
}
