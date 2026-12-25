import { Surface } from '../physics/ground.ts';
import type { Course, CourseInfo, Hole, XZ } from './format.ts';

// a made up three hole course in the same format as the real ones. it's what you get when no real course file is there
const SIZE = 900;
const CELL = 1;
const SURFACE_CELL = 0.5;

// a small repeatable random generator, so the course is the same on every load
export function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// a repeatable random number for a whole number corner
function h(a: number, b: number): number {
  let n = Math.imul(a, 374761393) + Math.imul(b, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

// smooth random hills, one value per whole number corner blended in between
function noise(x: number, z: number): number {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  return (h(ix, iz) * (1 - u) + h(ix + 1, iz) * u) * (1 - v) + (h(ix, iz + 1) * (1 - u) + h(ix + 1, iz + 1) * u) * v;
}

// distance from a point to a line made of straight pieces
function toLine(x: number, z: number, line: XZ[]): number {
  let best = Infinity;
  for (let i = 1; i < line.length; i++) {
    const [ax, az] = line[i - 1], [bx, bz] = line[i];
    const dx = bx - ax, dz = bz - az;
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    const ox = x - ax - dx * t, oz = z - az - dz * t;
    best = Math.min(best, ox * ox + oz * oz);
  }
  return Math.sqrt(best);
}

type Spot = { x: number; z: number; rx: number; rz: number; turn: number };
// how far inside a wobbly oval a point is, under 1 is inside
function oval(x: number, z: number, s: Spot): number {
  // most points are nowhere near, so they skip the slow math
  const out = 3 * Math.max(s.rx, s.rz);
  if (Math.abs(x - s.x) > out || Math.abs(z - s.z) > out) return 9;
  const c = Math.cos(s.turn), n = Math.sin(s.turn);
  const u = ((x - s.x) * c + (z - s.z) * n) / s.rx, v = ((z - s.z) * c - (x - s.x) * n) / s.rz;
  return Math.hypot(u, v) * (1 + 0.13 * Math.sin(3 * Math.atan2(v, u) + s.x) + 0.06 * Math.sin(5 * Math.atan2(v, u) + s.z));
}

const LINES: { par: number; line: XZ[] }[] = [
  { par: 4, line: [[-300, 330], [-290, 130], [-235, -30]] },
  { par: 3, line: [[-170, -70], [-20, -150]] },
  { par: 5, line: [[60, -200], [250, -60], [255, 130], [140, 270]] },
];
const BUNKERS: Spot[] = [
  { x: -262, z: -18, rx: 10, rz: 6, turn: 1 }, { x: -212, z: -48, rx: 8, rz: 5, turn: 2.2 }, { x: -318, z: 120, rx: 14, rz: 7, turn: 0.2 },
  { x: -38, z: -128, rx: 9, rz: 5, turn: 0.4 }, { x: 0, z: -162, rx: 7, rz: 5, turn: 1.8 }, { x: 222, z: -40, rx: 13, rz: 7, turn: 0.9 },
  { x: 160, z: 250, rx: 9, rz: 6, turn: 2.4 }, { x: 118, z: 262, rx: 8, rz: 5, turn: 0.6 },
];
const POND: Spot = { x: -88, z: -112, rx: 42, rz: 21, turn: -0.5 };

// builds the whole course in memory, byte for byte like the files the pipeline writes
export function practiceCourse(): Course {
  const greens: Spot[] = LINES.map(({ line }, i) => {
    const [x, z] = line[line.length - 1];
    return { x, z, rx: 15 + i, rz: 12, turn: i * 1.3 };
  });
  const tees = LINES.map(({ line }) => line[0]);

  // the lie of the land: broad hills, raised greens and tees, dug out bunkers and a pond
  const pondY = 6;
  const landY = (x: number, z: number) => {
    let y = 14 * noise(x / 260 + 9, z / 260 + 4) + 5 * noise(x / 90 + 3, z / 90) + 0.7 * noise(x / 22, z / 22);
    for (const g of greens) {
      const d = oval(x, z, g);
      const lift = 1 - smoothstep(0.9, 2.2, d);
      const base = 14 * noise(g.x / 260 + 9, g.z / 260 + 4) + 5 * noise(g.x / 90 + 3, g.z / 90) + 1.4;
      y += (base + (0.018 * (x - g.x) - 0.014 * (z - g.z)) + 0.25 * noise(x / 9, z / 9) - y) * lift;
    }
    for (const [tx, tz] of tees) y += (1 - smoothstep(6, 16, Math.hypot(x - tx, z - tz))) * 1.2;
    for (const b of BUNKERS) y -= 1.3 * (1 - smoothstep(0.3, 1.05, oval(x, z, b)));
    const p = oval(x, z, POND);
    return p < 1 ? pondY : y + (pondY + 0.4 - y) * (1 - smoothstep(1, 1.9, p));
  };
  const cols = SIZE / CELL + 1;
  const ys = new Float32Array(cols * cols);
  let min = Infinity, max = -Infinity;
  for (let j = 0; j < cols; j++) for (let i = 0; i < cols; i++) {
    const y = landY(i * CELL - SIZE / 2, j * CELL - SIZE / 2);
    ys[j * cols + i] = y;
    if (y < min) min = y;
    if (y > max) max = y;
  }
  const scale = (max - min) / 65535;
  const heights = Uint16Array.from(ys, (y) => Math.round((y - min) / scale));

  // what covers the ground, the later checks win
  const sc = SIZE / SURFACE_CELL;
  const surface = new Uint8Array(sc * sc);
  for (let j = 0; j < sc; j++) for (let i = 0; i < sc; i++) {
    const x = (i + 0.5) * SURFACE_CELL - SIZE / 2, z = (j + 0.5) * SURFACE_CELL - SIZE / 2;
    let v: number = Surface.Rough;
    let near = Infinity;
    LINES.forEach(({ line, par }, h) => {
      const d = toLine(x, z, line);
      near = Math.min(near, d);
      const [tx, tz] = tees[h];
      if (par > 3 && d < 22 && d < 17 + 5 * noise(x / 40, z / 40 + h) && Math.hypot(x - tx, z - tz) > 95) v = Surface.Fairway;
    });
    if (near > 62 && near > 62 + 30 * noise(x / 60, z / 60)) v = Surface.Woods;
    LINES.forEach(({ line }, h) => {
      const [tx, tz] = line[0], [nx, nz] = line[1];
      const l = Math.hypot(nx - tx, nz - tz);
      const f = ((x - tx) * (nx - tx) + (z - tz) * (nz - tz)) / l, s = ((x - tx) * (nz - tz) - (z - tz) * (nx - tx)) / l;
      if (Math.abs(f) < 6 && Math.abs(s) < 4) v = Surface.Tee;
      if (near < 45 && toLine(x - 31, z - 9, line) < 1.3 && v !== Surface.Green) v = Surface.Path;
      if (oval(x, z, greens[h]) < 1.25) v = Surface.Fairway;
      if (oval(x, z, greens[h]) < 1) v = Surface.Green;
    });
    if (BUNKERS.some((b) => oval(x, z, b) < 1)) v = Surface.Bunker;
    if (oval(x, z, POND) < 1) v = Surface.Water;
    if (Math.max(Math.abs(x), Math.abs(z)) > SIZE / 2 - 12) v = Surface.Outside;
    surface[j * sc + i] = v;
  }

  // trees fill the woods and a few stand alone in the rough
  const rand = rng(7);
  const trees: number[] = [];
  for (let k = 0; k < 15000; k++) {
    const x = (rand() - 0.5) * (SIZE - 30), z = (rand() - 0.5) * (SIZE - 30);
    const s = surface[Math.floor(z / SURFACE_CELL + sc / 2) * sc + Math.floor(x / SURFACE_CELL + sc / 2)];
    if (s === Surface.Woods ? rand() > 0.3 : s !== Surface.Rough || rand() > 0.03) continue;
    const tall = 7 + 15 * rand() ** 1.4;
    trees.push(x, z, landY(x, z), tall, tall * (0.17 + 0.17 * rand()));
  }

  // a made up error map, a bit worse in the woods and with nothing measured on the pond
  const ec = SIZE / 2;
  const error = new Uint8Array(ec * ec);
  for (let j = 0; j < ec; j++) for (let i = 0; i < ec; i++) {
    const s = surface[(j * 4 + 2) * sc + i * 4 + 2];
    error[j * ec + i] = s === Surface.Water ? 255 : (s === Surface.Woods ? 24 : 9) + 14 * noise(i / 7, j / 7);
  }

  const holes: Hole[] = LINES.map(({ par, line }, h) => {
    const g = greens[h];
    const green = Array.from({ length: 24 }, (_, i): XZ => {
      const a = (i / 24) * 2 * Math.PI;
      return [g.x + Math.cos(a) * 13, g.z + Math.sin(a) * 12];
    });
    return { number: h + 1, par, line, tee: line[0], pin: [g.x + 3, g.z - 2], green };
  });
  // six km of made up land around it: hills inland, a coast to the west and a town to the south
  const fc = 301, step = 20, sea = -22;
  const fy = new Float32Array(fc * fc);
  const farLand = new Uint8Array(fc * fc);
  let fMin = Infinity, fMax = -Infinity;
  for (let j = 0; j < fc; j++) for (let i = 0; i < fc; i++) {
    const x = (i - 150) * step, z = (j - 150) * step;
    const coast = -1050 + 260 * noise(z / 700 + 5, 3) + 90 * noise(z / 160, 8);
    const inland = smoothstep(0, 700, x - coast);
    let y = sea + (x - coast) * 0.02 + inland * (26 + 90 * noise(x / 900 + 2, z / 900) * smoothstep(300, 2600, x) + 10 * noise(x / 240, z / 240));
    if (Math.max(Math.abs(x), Math.abs(z)) < SIZE / 2) y = landY(x, z);
    const wet = x < coast;
    if (wet) y = sea;
    fy[j * fc + i] = y;
    fMin = Math.min(fMin, y);
    fMax = Math.max(fMax, y);
    farLand[j * fc + i] = wet ? 3 : z > 700 && noise(x / 500, z / 500) > 0.35 ? 2 : noise(x / 330 + 7, z / 330) > 0.52 ? 1 : 0;
  }
  const fScale = (fMax - fMin) / 65535;
  const farHeights = Uint16Array.from(fy, (y) => Math.round((y - fMin) / fScale));

  const info: CourseInfo = {
    id: 'practice', name: 'Practice Course', place: 'Made up, not a real place',
    origin: { lat: 0, lon: 0, epsg: 0, e0: 0, n0: 0 },
    size: { x: SIZE, z: SIZE },
    height: { file: '', cols, rows: cols, cell: CELL, min, scale },
    error: { file: '', cols: ec, rows: ec, cell: 2, scale: 0.01 },
    surface: { file: '', cols: sc, rows: sc, cell: SURFACE_CELL },
    trees: { file: '', count: trees.length / 5 },
    holes,
    lidar: { dataset: 'none, this ground is made up', year: 'none', groundPointsPerM2: 0 },
    credits: [],
    far: {
      height: { file: '', cols: fc, rows: fc, cell: step, min: fMin, scale: fScale },
      land: { file: '', cols: fc, rows: fc, cell: step },
      seaLevel: sea,
    },
  };
  return { info, heights, surface, error, trees: Float32Array.from(trees), kinds: null, things: null, photos: null, far: { heights: farHeights, land: farLand }, made: true };
}

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
