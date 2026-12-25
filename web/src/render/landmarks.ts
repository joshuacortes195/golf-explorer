import * as THREE from 'three';
import type { Thing } from '../course/format.ts';
import type { Land } from '../course/land.ts';
import { groundY } from './terrain.ts';

// the thin things you'd steer by: power lines and their towers, fences, walls, hedges, cart bridges, water tanks and range nets.
// everything here is boxes and rods gathered into one mesh per material
type Kit = { boxes: THREE.Matrix4[]; colors: THREE.Color[]; rods: THREE.Matrix4[]; rodColors: THREE.Color[] };

const STEEL = new THREE.Color(0.34, 0.36, 0.38), WOOD = new THREE.Color(0.16, 0.11, 0.075), RUST = new THREE.Color(0.150, 0.062, 0.034);
const RAIL = new THREE.Color(0.10, 0.085, 0.07), WALL = new THREE.Color(0.36, 0.33, 0.29), HEDGE = new THREE.Color(0.030, 0.052, 0.014), TANK = new THREE.Color(0.030, 0.055, 0.100);

export function buildLandmarks(land: Land, things: readonly Thing[]): THREE.Group {
  const kit: Kit = { boxes: [], colors: [], rods: [], rodColors: [] };
  const group = new THREE.Group(), wires: number[] = [];
  const at = (x: number, z: number) => groundY(land, x, z);
  // a box from one spot to another, up is how high its middle sits
  const beam = (a: THREE.Vector3, b: THREE.Vector3, wide: number, tall: number, color: THREE.Color) => {
    const way = b.clone().sub(a), long = way.length();
    if (long < 0.01) return;
    const z = way.normalize(), x = new THREE.Vector3(0, 1, 0).cross(z);
    if (x.lengthSq() < 1e-4) x.set(1, 0, 0);
    x.normalize();
    const m = new THREE.Matrix4().makeBasis(x, z.clone().cross(x), z).scale(new THREE.Vector3(wide, tall, long)).setPosition(a.clone().add(b).multiplyScalar(0.5));
    kit.boxes.push(m);
    kit.colors.push(color);
  };
  const rod = (x: number, y: number, z: number, r: number, tall: number, color: THREE.Color) => {
    kit.rods.push(new THREE.Matrix4().makeScale(r, tall, r).setPosition(x, y + tall / 2, z));
    kit.rodColors.push(color);
  };

  for (const t of things) {
    const line: THREE.Vector3[] = [];
    for (let i = 0; i < t.at.length; i += 2) line.push(new THREE.Vector3(t.at[i], at(t.at[i], t.at[i + 1]), t.at[i + 1]));
    if (t.kind === 'tank') { rod(line[0].x, line[0].y, line[0].z, 3.4, t.tall ?? 10, TANK); continue; }
    if (t.kind === 'wires' || t.kind === 'poles') {
      const tall = t.tall ?? (t.kind === 'wires' ? 24 : 10), arm = t.kind === 'wires' ? 3.2 : 1.1;
      line.forEach((p, i) => {
        const near = line[i + 1] ?? line[i - 1], way = near ? near.clone().sub(p).setY(0).normalize() : new THREE.Vector3(1, 0, 0), side = new THREE.Vector3(-way.z, 0, way.x);
        rod(p.x, p.y - 0.5, p.z, t.kind === 'wires' ? 0.42 : 0.16, tall + 0.5, t.kind === 'wires' ? STEEL : WOOD);
        for (const h of t.kind === 'wires' ? [0.98, 0.86, 0.74] : [0.96]) {
          const m = p.clone().setY(p.y + tall * h);
          beam(m.clone().addScaledVector(side, -arm), m.clone().addScaledVector(side, arm), 0.22, 0.22, t.kind === 'wires' ? STEEL : WOOD);
          const next = line[i + 1];
          if (!next) continue;
          // wires sag in the middle
          for (const k of [-1, 1]) for (let s = 0; s < 14; s++) for (const u of [s / 14, (s + 1) / 14]) {
            const q = p.clone().lerp(next, u).addScaledVector(side, arm * k), hang = 4 * u * (1 - u) * Math.min(6, next.distanceTo(p) * 0.03);
            wires.push(q.x, p.y + (next.y - p.y) * u + tall * h - hang, q.z);
          }
        }
      });
      continue;
    }
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1], b = line[i], long = a.distanceTo(b);
      if (t.kind === 'bridge') {
        // a steel truss with a wooden deck, laid straight from bank to bank
        const y = Math.max(a.y, b.y) + 0.12, p = a.clone().setY(y), q = b.clone().setY(y), way = q.clone().sub(p).normalize(), side = new THREE.Vector3(-way.z, 0, way.x);
        beam(p, q, 2.7, 0.22, WOOD);
        for (const k of [-1.4, 1.4]) {
          const o = side.clone().multiplyScalar(k), up = new THREE.Vector3(0, 1.35, 0), n = Math.max(2, Math.round(long / 1.9));
          beam(p.clone().add(o), q.clone().add(o), 0.14, 0.26, RUST);
          beam(p.clone().add(o).add(up), q.clone().add(o).add(up), 0.13, 0.13, RUST);
          for (let s = 0; s <= n; s++) {
            const m = p.clone().lerp(q, s / n).add(o);
            beam(m, m.clone().add(up), 0.09, 0.09, RUST);
            if (s < n) beam(m, p.clone().lerp(q, (s + 1) / n).add(o).add(up), 0.06, 0.06, RUST);
          }
        }
        continue;
      }
      // the rest follows the ground in short pieces
      const n = Math.max(1, Math.round(long / 3)), tall = t.tall ?? ({ wall: 1.8, hedge: 1.6, net: 24 } as Record<string, number>)[t.kind] ?? 1.2;
      for (let s = 0; s < n; s++) {
        const p = a.clone().lerp(b, s / n), q = a.clone().lerp(b, (s + 1) / n);
        p.y = at(p.x, p.z); q.y = at(q.x, q.z);
        const lift = (h: number) => [p.clone().setY(p.y + h), q.clone().setY(q.y + h)] as const;
        if (t.kind === 'wall') beam(...lift(tall / 2 - 0.2), 0.25, tall + 0.4, WALL);
        else if (t.kind === 'hedge') beam(...lift(tall / 2 - 0.1), 0.9, tall, HEDGE);
        else if (t.kind === 'net') { if (s % 5 === 0) rod(p.x, p.y, p.z, 0.2, tall, STEEL); for (const h of [0.33, 0.66, 1]) beam(...lift(tall * h), 0.04, 0.04, STEEL); }
        else { rod(p.x, p.y - 0.2, p.z, 0.05, tall + 0.25, RAIL); for (const h of [0.35, 0.7, 0.98]) beam(...lift(tall * h), 0.04, 0.09, RAIL); }
      }
    }
  }
  const make = (geometry: THREE.BufferGeometry, list: THREE.Matrix4[], colors: THREE.Color[]) => {
    if (!list.length) return;
    const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshStandardMaterial({ roughness: 0.7 }), list.length);
    list.forEach((m, i) => { mesh.setMatrixAt(i, m); mesh.setColorAt(i, colors[i]); });
    mesh.frustumCulled = false;
    mesh.layers.enable(1);
    group.add(mesh);
  };
  make(new THREE.BoxGeometry(1, 1, 1), kit.boxes, kit.colors);
  make(new THREE.CylinderGeometry(1, 1, 1, 14), kit.rods, kit.rodColors);
  if (wires.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(wires, 3));
    const mesh = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x20242a, transparent: true, opacity: 0.7, depthWrite: false }));
    mesh.frustumCulled = false;
    group.add(mesh);
  }
  return group;
}
