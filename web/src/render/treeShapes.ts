import * as THREE from 'three';
import { rng } from '../course/practice.ts';

// made up tree shapes, each one is a trunk plus leafy cards. everything is built at height 1, and x and z are divided by the
// crown radius, so a tree can be stretched to the height and crown width that were measured
export type TreeShape = { geometry: THREE.BufferGeometry; conifer: boolean };
// the crown width the shapes are drawn at, as a share of the height
export const CROWN = 0.29;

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
  card(at: THREE.Vector3, right: THREE.Vector3, up: THREE.Vector3, normal: THREE.Vector3, tile: number, shade: number, r: number) {
    const u0 = (tile % 2) / 2, v0 = Math.floor(tile / 2) / 2;
    const ids: number[] = [];
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const p = at.clone().addScaledVector(right, a).addScaledVector(up, b);
      ids.push(this.vertex(p, normal, u0 + (a + 1) / 4, v0 + (b + 1) / 4, 1, shade, r));
    }
    this.index.push(ids[0], ids[1], ids[2], ids[0], ids[2], ids[3]);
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
  const rand = rng(seed);
  for (let i = 0; i < 5; i++) rand();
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
    const cards = 14;
    for (let i = 0; i < cards; i++) {
      const cy = 1 - (2 * (i + 0.5)) / cards, cr = Math.sqrt(1 - cy * cy), ct = i * 2.4 + rand();
      const out = new THREE.Vector3(Math.cos(ct) * cr, cy, Math.sin(ct) * cr);
      const p = at.clone().addScaledVector(out, size * (0.62 + 0.3 * rand()));
      // leaning any which way, but mostly facing out
      const face = out.clone().add(new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(1.3)).normalize();
      const right = new THREE.Vector3(0, 1, 0).cross(face).normalize();
      const up = face.clone().cross(right);
      const spin = rand() * 6.28, half2 = size * (0.52 + 0.2 * rand());
      const r2 = right.clone().multiplyScalar(Math.cos(spin)).addScaledVector(up, Math.sin(spin)).multiplyScalar(half2);
      const u2 = up.clone().multiplyScalar(Math.cos(spin)).addScaledVector(right, -Math.sin(spin)).multiplyScalar(half2);
      const crown = p.clone().sub(middle).divide(new THREE.Vector3(CROWN, half, CROWN));
      const normal = out.clone().multiplyScalar(0.75).add(crown.clone().normalize()).normalize();
      // the inside and the underside sit in shade
      const shade = Math.min(1, Math.max(0.12, crown.length() * 0.62 + normal.y * 0.24 + 0.12));
      b.card(p, r2, u2, normal, Math.floor(rand() * 2), shade, rand());
    }
  }
  return { geometry: b.done(), conifer: false };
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
  return { geometry: b.done(), conifer: true };
}

export function treeShapes(): TreeShape[] {
  return [broadleaf(11, 1), broadleaf(29, 0.92), broadleaf(47, 1.08), broadleaf(83, 1), conifer(5, 1), conifer(17, 0.86)];
}

// paints four little pictures of foliage: two bunches of leaves, two needle branches. red is how light it is, green is how warm its
// color gets, the shader does the rest
export function leafTexture(): THREE.DataTexture {
  const N = 1024, H = N / 2;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = N;
  const g = canvas.getContext('2d')!;
  const rand = rng(3);
  for (let tile = 0; tile < 2; tile++) {
    g.save();
    g.beginPath();
    g.rect(tile * H, 0, H, H);
    g.clip();
    // leaves pile up from the middle, darker ones first so the light ones sit on top
    // they grow in a dozen sprigs that stick out unevenly, so a card never looks like a round disc
    const sprigs = Array.from({ length: 22 }, (_, k) => {
      const a = k * 2.4 + rand(), d = H * (0.05 + 0.31 * Math.sqrt(k / 22)) * (0.7 + 0.5 * rand());
      return { x: tile * H + H / 2 + Math.cos(a) * d, y: H / 2 + Math.sin(a) * d, r: H * (0.055 + 0.06 * rand()) };
    });
    const many = 4200;
    for (let i = 0; i < many; i++) {
      const sprig = sprigs[Math.floor(rand() * sprigs.length)];
      const a = rand() * 6.283, d = rand() ** 0.7 * sprig.r;
      const x = sprig.x + Math.cos(a) * d, y = sprig.y + Math.sin(a) * d;
      const l = 62 + 150 * (i / many) + 40 * (rand() - 0.5), warm = Math.round(90 + 130 * rand() * rand());
      g.save();
      g.translate(x, y);
      g.rotate(rand() * 6.283);
      // folded along the middle, one half catches more light than the other
      const s = 5.5 + 4 * rand();
      for (const k of [-1, 1]) {
        g.fillStyle = `rgb(${Math.round(l + k * 16)},${warm},0)`;
        g.beginPath();
        g.moveTo(-s, 0);
        g.quadraticCurveTo(0, k * s * 0.8, s, 0);
        g.fill();
      }
      g.restore();
    }
    g.restore();
  }
  for (let tile = 0; tile < 2; tile++) {
    // needles stick out of a middle stem that runs from one end of the tile to the other, the tip is at the far end
    const x0 = tile * H + H / 2;
    for (let i = 0; i < 2600; i++) {
      const t = rand();
      const y = H + H * (0.02 + 0.94 * t);
      const reach = H * 0.44 * Math.sin(Math.min(1, t * 1.6 + 0.12) * 1.57) * (1 - t * 0.72) * (0.75 + 0.25 * Math.sin(t * 40 + tile * 2));
      const side = rand() < 0.5 ? -1 : 1;
      const from = rand() * 0.7, l = 100 + 140 * rand();
      g.strokeStyle = `rgb(${l},${Math.round(80 + 80 * rand())},0)`;
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(x0 + side * reach * from, y + reach * from * 0.35);
      g.lineTo(x0 + side * reach * Math.min(1, from + 0.35), y + reach * (from + 0.35) * 0.42 + 4);
      g.stroke();
    }
  }
  // spreads the leaf grey into the see through pixels, otherwise black edges creep in from far away
  const img = g.getImageData(0, 0, N, N);
  for (let i = 0; i < img.data.length; i += 4) if (img.data[i + 3] < 128) { img.data[i] = 150; img.data[i + 1] = 125; }
  const tex = new THREE.DataTexture(new Uint8Array(img.data.buffer), N, N) ;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}
