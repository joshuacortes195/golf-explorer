import * as THREE from 'three';
import { rng } from '../course/practice.ts';
import leaves from './leaves.webp';

// made up tree shapes, each one is a trunk plus leafy cards. everything is built at height 1, and x and z are divided by the
// crown radius, so a tree can be stretched to the height and crown width that were measured
// low and high are the darkest and lightest its leaves get. tall ones go from low at the bottom to high at the top, others mix by card
// fine is the same tree with a lot more and smaller branches, for the photos of it
export type TreeShape = { geometry: THREE.BufferGeometry; fine: THREE.BufferGeometry; low: Rgb; high: Rgb; bark: Rgb; byHeight?: boolean };
type Rgb = [number, number, number];
// the crown width the shapes are drawn at, as a share of the height
export const CROWN = 0.29;
// how much finer the photographed trees are
const FINE = 1.8;

const GRID = 22;
const LOOKS = [[0, 1, 0], [0.8, 0.6, 0], [-0.8, 0.6, 0], [0, 0.6, 0.8], [0, 0.6, -0.8], [0.7, 0.05, 0.7], [-0.7, 0.05, 0.7], [0.7, 0.05, -0.7], [-0.7, 0.05, -0.7]].map(([x, y, z]) => new THREE.Vector3(x, y, z));

class Builder {
  position: number[] = [];
  normal: number[] = [];
  uv: number[] = [];
  // r: 0 bark or 1 leaf, g: how deep in shade it sits, b: a random number per card
  info: number[] = [];
  index: number[] = [];

  // one corner of the mesh
  vertex(p: THREE.Vector3, n: THREE.Vector3, u: number, v: number, leaf: number, shade: number, r: number) {
    this.position.push(p.x / CROWN, p.y, p.z / CROWN);
    this.normal.push(n.x, n.y, n.z);
    this.uv.push(u, v);
    this.info.push(leaf, shade, r);
    return this.position.length / 3 - 1;
  }

  // a tapered branch or trunk with a few sides
  limb(a: THREE.Vector3, b: THREE.Vector3, ra: number, rb: number, sides: number) {
    const along = b.clone().sub(a).normalize();
    const x = new THREE.Vector3(0.3, 0.1, 1).cross(along).normalize(), y = along.clone().cross(x);
    const first = this.position.length / 3;
    for (let i = 0; i <= sides; i++) {
      const t = (i / sides) * Math.PI * 2;
      const n = x.clone().multiplyScalar(Math.cos(t)).addScaledVector(y, Math.sin(t));
      this.vertex(a.clone().addScaledVector(n, ra), n, i / sides, 0, 0, 0.35, 0);
      this.vertex(b.clone().addScaledVector(n, rb), n, i / sides, 1, 0, 0.6, 0);
    }
    for (let i = 0; i < sides; i++) {
      const k = first + i * 2;
      this.index.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
    }
  }

  // a square of leaves. the normals point out from the crown, so the card is lit like part of a round tree
  card(at: THREE.Vector3, right: THREE.Vector3, up: THREE.Vector3, normal: THREE.Vector3, tile: number, shade: number, r: number, top = shade) {
    const u0 = (tile % 2) / 2, v0 = Math.floor(tile / 2) / 3;
    const ids: number[] = [];
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const spread = right.clone().multiplyScalar(a).addScaledVector(up, b), p = at.clone().add(spread);
      // the corners bend away from the middle, so light rolls over a card and never shows it as a flat piece of paper
      const n = normal.clone().addScaledVector(spread, 0.55 / Math.max(right.length(), up.length())).normalize();
      ids.push(this.vertex(p, n, u0 + (a + 1) / 4, v0 + (b + 1) / 6, 1, b > 0 ? top : shade, r));
    }
    this.index.push(ids[0], ids[1], ids[2], ids[0], ids[2], ids[3]);
  }

  // works out how much light reaches every leaf through the rest of the crown. the leaves get counted into little boxes first,
  // then every corner looks out in a few directions and adds up what's in the way
  private crowd: Float32Array | null = null;
  private box(x: number, y: number, z: number) {
    const i = Math.floor((x / 0.9 + 0.5) * GRID), j = Math.floor(((y + 0.1) / 1.3) * GRID), k = Math.floor((z / 0.9 + 0.5) * GRID);
    return i < 0 || j < 0 || k < 0 || i >= GRID || j >= GRID || k >= GRID ? -1 : (i * GRID + j) * GRID + k;
  }
  private count() {
    this.crowd = new Float32Array(GRID ** 3);
    const p = this.position;
    for (let t = 0; t < this.index.length; t += 6) {
      const a = this.index[t], c = this.index[t + 5];
      if (this.info[a * 3] < 0.5) continue;
      const at = (v: number, k: number) => p[v * 3 + k] * (k === 1 ? 1 : CROWN);
      const size = Math.hypot(at(a, 0) - at(c, 0), at(a, 1) - at(c, 1), at(a, 2) - at(c, 2));
      // a few spots across the card, each with its share of the leaves
      for (let i = 0; i < 9; i++) {
        const u = (i % 3) / 2, q = this.index[t + 2];
        const w = Math.floor(i / 3) / 2, b = this.index[t + 1];
        const spot = [0, 1, 2].map((k) => at(a, k) + (at(b, k) - at(a, k)) * u + (at(q, k) - at(b, k)) * w);
        const cell = this.box(spot[0], spot[1], spot[2]);
        if (cell >= 0) this.crowd[cell] += (size * size * 0.4) / 9;
      }
    }
  }
  private open(x: number, y: number, z: number, way: THREE.Vector3) {
    let sum = 0;
    for (let d = 0.05; d < 0.62; d += 0.036) { const cell = this.box(x + way.x * d, y + way.y * d, z + way.z * d); if (cell >= 0) sum += this.crowd![cell]; }
    return Math.exp(-sum * 34);
  }
  // how much of the sky each corner sees goes in as its shade
  settle() {
    this.count();
    for (let v = 0; v < this.position.length / 3; v++) {
      if (this.info[v * 3] < 0.5) continue;
      const [x, y, z] = [this.position[v * 3] * CROWN, this.position[v * 3 + 1], this.position[v * 3 + 2] * CROWN];
      let sky = 0;
      for (const w of LOOKS) sky += this.open(x, y, z, w) / LOOKS.length;
      this.info[v * 3 + 1] = Math.min(1, 0.06 + 1.1 * sky ** 1.35);
    }
    return this;
  }

  done(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('info', new THREE.Float32BufferAttribute(this.info, 3));
    g.setIndex(this.index);
    return g;
  }
}

// a round topped tree: a forked trunk holding a handful of leafy clumps
function broadleaf(seed: number, tall: number): TreeShape {
  const grow = (fine: number) => roundTree(seed, tall, fine);
  return { geometry: grow(1), fine: grow(FINE), low: [0.026, 0.052, 0.010], high: [0.054, 0.082, 0.015], bark: [0.095, 0.075, 0.055] };
}
function roundTree(seed: number, tall: number, fine: number): THREE.BufferGeometry {
  // the branches and the leaves roll their own dice, so the fine tree has its clumps in the same places
  const rand = rng(seed), leafy = rng(seed + 900);
  for (let i = 0; i < 5; i++) { rand(); leafy(); }
  const b = new Builder();
  const middle = new THREE.Vector3(0, 0.57, 0);
  const half = 0.4 * tall;
  const fork = new THREE.Vector3((rand() - 0.5) * 0.04, 0.24, (rand() - 0.5) * 0.04);
  b.limb(new THREE.Vector3(0, -0.03, 0), fork, 0.018, 0.012, 6);
  const clumps = 17;
  for (let c = 0; c < clumps; c++) {
    // clumps spread evenly round the crown by the golden angle, a couple up top and one in the middle
    const k = (c + 0.5) / clumps;
    const y = 1 - 1.75 * k, ring = Math.sqrt(Math.max(0, 1 - y * y)), turn = c * 2.4 + seed;
    const reach = 0.6 + 0.16 * rand();
    const at = new THREE.Vector3(Math.cos(turn) * ring * CROWN * reach, middle.y + y * half * reach, Math.sin(turn) * ring * CROWN * reach);
    b.limb(fork, at, 0.007, 0.002, 4);
    const size = CROWN * (0.36 + 0.16 * rand());
    const cards = Math.round(16 * fine * fine);
    for (let i = 0; i < cards; i++) {
      const cy = 1 - (2 * (i + 0.5)) / cards, cr = Math.sqrt(1 - cy * cy), ct = i * 2.4 + leafy();
      const out = new THREE.Vector3(Math.cos(ct) * cr, cy, Math.sin(ct) * cr);
      const p = at.clone().addScaledVector(out, size * (0.62 + 0.3 * leafy()));
      // leaning any which way, but mostly facing out
      const face = out.clone().add(new THREE.Vector3(leafy() - 0.5, leafy() - 0.5, leafy() - 0.5).multiplyScalar(1.3)).normalize();
      const right = new THREE.Vector3(0, 1, 0).cross(face).normalize();
      const up = face.clone().cross(right);
      const spin = leafy() * 6.28, half2 = (size * (0.52 + 0.2 * leafy())) / fine ** 0.8;
      const r2 = right.clone().multiplyScalar(Math.cos(spin)).addScaledVector(up, Math.sin(spin)).multiplyScalar(half2);
      const u2 = up.clone().multiplyScalar(Math.cos(spin)).addScaledVector(right, -Math.sin(spin)).multiplyScalar(half2);
      const crown = p.clone().sub(middle).divide(new THREE.Vector3(CROWN, half, CROWN));
      const normal = out.clone().multiplyScalar(0.75).add(crown.clone().normalize()).normalize();
      // the inside and the underside sit in shade
      const shade = Math.min(1, Math.max(0.12, crown.length() * 0.62 + normal.y * 0.24 + 0.12));
      b.card(p, r2, u2, normal, Math.floor(leafy() * 2), shade, leafy());
    }
  }
  return b.settle().done();
}

// a pine or fir: a straight trunk with drooping branches that get shorter toward the top
function conifer(seed: number, thin: number): TreeShape {
  const rand = rng(seed);
  for (let i = 0; i < 5; i++) rand();
  const b = new Builder();
  b.limb(new THREE.Vector3(0, -0.03, 0), new THREE.Vector3(0, 0.95, 0), 0.014, 0.002, 6);
  const rows = 26;
  for (let r = 0; r < rows; r++) {
    const k = r / (rows - 1);
    const y = 0.13 + 0.83 * k ** 0.93;
    const reach = CROWN * thin * (1 - k * 0.94) * (0.86 + 0.28 * rand());
    const arms = Math.round(9 - 5 * k);
    for (let a = 0; a < arms; a++) {
      const turn = (a / arms) * 6.283 + r * 1.9 + rand() * 0.5;
      const long = reach * (0.8 + 0.35 * rand());
      const out = new THREE.Vector3(Math.cos(turn), 0, Math.sin(turn));
      const droop = -0.45 + 0.6 * k + (rand() - 0.5) * 0.3;
      const along = out.clone().setY(droop).normalize();
      const at = new THREE.Vector3(0, y + (rand() - 0.5) * 0.05, 0).addScaledVector(along, long * 0.52);
      const side = new THREE.Vector3(0, 1, 0).cross(along).normalize();
      // the card lies along the branch and tilts a bit to one side
      const tilt = (rand() - 0.5) * 1.1;
      const wide = side.multiplyScalar(Math.cos(tilt)).add(new THREE.Vector3(0, Math.sin(tilt), 0)).multiplyScalar(long * 0.5 + 0.014);
      const normal = out.clone().setY(0.75).normalize();
      b.card(at, wide, along.clone().multiplyScalar(long * 0.56), normal, 2 + Math.floor(rand() * 2), 0.32 + 0.5 * k + 0.2 * rand(), rand());
    }
  }
  const geometry = b.settle().done();
  return { geometry, fine: geometry, low: [0.016, 0.034, 0.013], high: [0.032, 0.054, 0.018], bark: [0.095, 0.075, 0.055] };
}

// a tree made of leafy balls on branches, with the parts that make a pine, a cypress or a eucalyptus look like one left open:
// where the trunk splits, where the crown sits and how flat it is, how many balls, how big, and how much sky shows between them
type Habit = { fork: number; middle: number; half: number; clumps: number; size: number; cards: number; trunk: number; lean: number; flat: number };
function clumpy(seed: number, h: Habit, fine: number): THREE.BufferGeometry {
  const rand = rng(seed), leafy = rng(seed + 900);
  for (let i = 0; i < 5; i++) { rand(); leafy(); }
  const b = new Builder();
  const fork = new THREE.Vector3((rand() - 0.5) * h.lean, h.fork, (rand() - 0.5) * h.lean);
  b.limb(new THREE.Vector3(0, -0.03, 0), fork, h.trunk, h.trunk * 0.62, 6);
  for (let c = 0; c < h.clumps; c++) {
    const k = (c + 0.5) / h.clumps, y = 1 - 1.9 * k, ring = Math.sqrt(Math.max(0, 1 - y * y)), turn = c * 2.4 + seed, reach = 0.66 + 0.2 * rand();
    const at = new THREE.Vector3(Math.cos(turn) * ring * CROWN * reach, h.middle + y * h.half * reach, Math.sin(turn) * ring * CROWN * reach);
    // branches leave the trunk part way up and bend to their ball
    const knee = fork.clone().lerp(at, 0.5).add(new THREE.Vector3(0, -0.02, 0));
    b.limb(fork, knee, h.trunk * 0.42, h.trunk * 0.28, 4);
    b.limb(knee, at, h.trunk * 0.28, h.trunk * 0.1, 3);
    const size = CROWN * h.size * (0.8 + 0.4 * rand());
    const cards = Math.round(h.cards * 1.15 * fine * fine);
    for (let i = 0; i < cards; i++) {
      const cy = 1 - (2 * (i + 0.5)) / cards, cr = Math.sqrt(1 - cy * cy), ct = i * 2.4 + leafy();
      const out = new THREE.Vector3(Math.cos(ct) * cr, cy * h.flat, Math.sin(ct) * cr);
      const p = at.clone().addScaledVector(out, size * (0.6 + 0.35 * leafy()));
      const face = out.clone().add(new THREE.Vector3(leafy() - 0.5, leafy() - 0.5, leafy() - 0.5).multiplyScalar(1.3)).normalize();
      const right = new THREE.Vector3(0, 1, 0).cross(face).normalize(), up = face.clone().cross(right);
      const half = (size * (0.5 + 0.22 * leafy())) / fine ** 0.8;
      const normal = out.clone().setY(out.y + 0.35).normalize();
      const shade = Math.min(1, Math.max(0.14, 0.5 + 0.42 * normal.y + 0.25 * y));
      b.card(p, right.multiplyScalar(half), up.multiplyScalar(half * (0.6 + 0.4 * h.flat)), normal, Math.floor(leafy() * 2), shade, leafy());
    }
  }
  return b.settle().done();
}

// a fan palm: a thin bare trunk, a round head of fronds and a skirt of dead ones under it
function palm(seed: number): TreeShape {
  const rand = rng(seed), b = new Builder();
  b.limb(new THREE.Vector3(0, -0.03, 0), new THREE.Vector3(0.012, 0.87, 0.008), 0.017, 0.012, 7);
  // a real palm is far taller than it is wide, so the head gets stretched up when it's drawn. squashing it here cancels that
  const squash = 0.44, head = new THREE.Vector3(0.012, 0.88, 0.008);
  for (let i = 0; i < 64; i++) {
    const turn = i * 2.4, k = i / 64, dead = k > 0.78, droop = 1.0 - 2.1 * k + (rand() - 0.5) * 0.25, long = CROWN * (0.78 + 0.22 * rand()) * (dead ? 0.55 : 1);
    const along = new THREE.Vector3(Math.cos(turn) * Math.cos(droop), Math.sin(droop) * squash, Math.sin(turn) * Math.cos(droop));
    const side = new THREE.Vector3(-Math.sin(turn), 0, Math.cos(turn)).multiplyScalar(long * 0.36);
    // each frond is folded a little, so it never disappears when you look at it edge on
    side.y = (i % 2 ? 1 : -1) * long * 0.12 * squash;
    b.card(head.clone().addScaledVector(along, long * 0.52), side, along.clone().multiplyScalar(long * 0.5), along.clone().setY(along.y + 0.6).normalize(), 2 + (i % 2), dead ? 0.2 : 0.5 + 0.45 * (1 - k), rand());
  }
  const geometry = b.done();
  return { geometry, fine: geometry, low: [0.034, 0.052, 0.014], high: [0.068, 0.090, 0.024], bark: [0.135, 0.105, 0.075] };
}

// a clump of cane: upright stalks packed close, straw colored low down and grey green on top, with the long leaves hanging over
function cane(seed: number): TreeShape {
  const rand = rng(seed), b = new Builder();
  for (let i = 0; i < 20; i++) {
    const out = Math.sqrt((i + 0.3) / 20), turn = i * 2.4 + rand() * 0.4, far = CROWN * out * 0.9, tall = 0.74 + 0.40 * rand();
    // the ones on the outside lean out and are turned any which way
    const lean = new THREE.Vector3(Math.cos(turn) * 0.10 * out * rand(), 1, Math.sin(turn) * 0.10 * out * rand()).normalize();
    const face = rand() * 6.283;
    const right = new THREE.Vector3(-Math.sin(face), 0, Math.cos(face)).multiplyScalar(CROWN * (0.62 + 0.3 * rand()));
    const at = new THREE.Vector3(Math.cos(turn) * far, tall * 0.5 - 0.01, Math.sin(turn) * far);
    b.card(at, right, lean.multiplyScalar(tall * 0.5), new THREE.Vector3(Math.cos(turn), 0.8, Math.sin(turn)).normalize(), 4 + (i % 2), 0.10, rand(), 1);
  }
  const geometry = b.done();
  return { geometry, fine: geometry, low: [0.150, 0.118, 0.070], high: [0.070, 0.086, 0.042], bark: [0.18, 0.14, 0.08], byHeight: true };
}

// in the order of the pipeline's list of kinds, some have more than one look
export const SHAPES_OF = [[0, 1, 2, 3], [4, 5], [6, 7], [8], [9, 10], [11], [12, 13], [14]];
export function treeShapes(): TreeShape[] {
  const both = (seed: number, h: Habit) => ({ geometry: clumpy(seed, h, 1), fine: clumpy(seed, h, FINE) });
  const pine = (seed: number): TreeShape => ({
    ...both(seed, { fork: 0.44, middle: 0.68, half: 0.32, clumps: 16, size: 0.40, cards: 13, trunk: 0.017, lean: 0.10, flat: 0.72 }),
    low: [0.017, 0.036, 0.013], high: [0.040, 0.062, 0.018], bark: [0.080, 0.056, 0.042],
  });
  const eucalyptus = (seed: number): TreeShape => ({
    ...both(seed, { fork: 0.36, middle: 0.66, half: 0.35, clumps: 14, size: 0.33, cards: 11, trunk: 0.016, lean: 0.12, flat: 0.95 }),
    low: [0.034, 0.050, 0.022], high: [0.072, 0.086, 0.038], bark: [0.250, 0.210, 0.165],
  });
  return [
    broadleaf(11, 1), broadleaf(29, 0.92), broadleaf(47, 1.08), broadleaf(83, 1), conifer(5, 1), conifer(17, 0.86), pine(21), pine(64),
    { ...both(33, { fork: 0.30, middle: 0.76, half: 0.20, clumps: 18, size: 0.46, cards: 13, trunk: 0.026, lean: 0.16, flat: 0.42 }), low: [0.012, 0.028, 0.012], high: [0.028, 0.046, 0.017], bark: [0.115, 0.100, 0.085] },
    eucalyptus(12), eucalyptus(77), palm(4), cane(8), cane(31),
    { ...both(52, { fork: 0.10, middle: 0.46, half: 0.50, clumps: 13, size: 0.52, cards: 12, trunk: 0.012, lean: 0.04, flat: 0.95 }), low: [0.034, 0.044, 0.016], high: [0.076, 0.080, 0.032], bark: [0.09, 0.07, 0.05] },
  ];
}

// the ray traced branches from models/leaves.py. they have to be here before the first tree gets built
let branches: ImageBitmap | null = null;
export async function loadLeaves() {
  if (branches) return;
  const res = await fetch(leaves);
  if (!res.ok) throw new Error('could not load the leaves');
  // the see through pixels hold a leaf color too, so nothing may multiply them away
  branches = await createImageBitmap(await res.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
}

// six pictures of foliage in one: two sprays of leaves, two needle branches, and two sheaves of cane painted here. red is how light it is,
// green is how warm its color gets, the shader does the rest
export function leafTexture(): THREE.DataTexture {
  const N = 1024, H = N / 2;
  const canvas = document.createElement('canvas');
  canvas.width = N;
  canvas.height = N * 1.5;
  const g = canvas.getContext('2d')!;
  const rand = rng(3);
  if (branches) g.drawImage(branches, 0, 0);
  for (let tile = 0; tile < 2; tile++) {
    // the picture's top row is the card's bottom, so stalks start at 0 and the leaves arch over near the end
    const x0 = tile * H, y0 = N;
    g.save();
    g.beginPath();
    g.rect(x0, y0, H, H);
    g.clip();
    // stalks of all heights, the back ones darker, so the top never ends in a line and light comes through between them
    for (let i = 0; i < 62; i++) {
      const back = i / 62, x = x0 + H * (0.12 + 0.76 * rand()), top = H * (0.52 + 0.42 * rand() ** 0.7), sway = (rand() - 0.5) * 70, l = 70 + 105 * back + 50 * rand();
      const on = (t: number) => [x + sway * t * t, y0 + top * t];
      g.strokeStyle = `rgb(${l},${Math.round(90 + 90 * rand())},0)`;
      g.lineWidth = 3 + 1.5 * rand();
      g.beginPath();
      g.moveTo(x, y0);
      g.quadraticCurveTo(x, y0 + top * 0.6, x + sway, y0 + top);
      g.stroke();
      // long leaves come off both sides, rise a little and hang over at the tips
      const many = 9 + Math.floor(rand() * 6);
      for (let k = 0; k < many; k++) {
        const t = 0.22 + 0.78 * (k / many), side = k % 2 ? 1 : -1, long = 34 + 52 * rand(), [lx, ly] = on(t);
        g.fillStyle = `rgb(${Math.min(255, Math.round(l + 70 * (rand() - 0.3)))},${Math.round(80 + 110 * rand())},0)`;
        g.beginPath();
        g.moveTo(lx, ly - 2);
        g.quadraticCurveTo(lx + side * long * 0.45, ly + long * 0.75, lx + side * long, ly + long * (0.1 + 0.3 * rand()));
        g.quadraticCurveTo(lx + side * long * 0.4, ly + long * 0.52, lx, ly + 5);
        g.fill();
      }
      // a feathery plume on some of them
      if (rand() < 0.3) for (let k = 0; k < 26; k++) {
        const [px, py] = on(0.92 + 0.08 * rand());
        g.strokeStyle = `rgb(${190 + 50 * rand()},210,0)`;
        g.lineWidth = 1.6;
        g.beginPath();
        g.moveTo(px, py);
        g.lineTo(px + (rand() - 0.5) * 22, py + 8 + 20 * rand());
        g.stroke();
      }
    }
    g.restore();
  }
  // spreads the leaf grey into the see through pixels, otherwise black edges creep in from far away
  const img = g.getImageData(0, 0, N, N * 1.5);
  for (let i = 0; i < img.data.length; i += 4) if (img.data[i + 3] < 128) { img.data[i] = 150; img.data[i + 1] = 125; }
  const tex = new THREE.DataTexture(new Uint8Array(img.data.buffer), N, N * 1.5);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}
