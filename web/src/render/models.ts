import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// the modeled clubs, ball, tee and flag. anything missing gets a simple stand in, so the page works with or without them
export type ModelInfo = { name: string; file: string; loft: number | null; lie?: number | null; length: number; faceCenter?: [number, number, number]; top?: number };
export type Model = { object: THREE.Object3D; info: ModelInfo };

const ROOT = `${import.meta.env.BASE_URL}models/`;
const loader = new GLTFLoader();
let list: Promise<Map<string, ModelInfo>> | null = null;
const cache = new Map<string, Promise<Model>>();

// the list of what's there, empty when the file is missing or broken
export function infos(): Promise<Map<string, ModelInfo>> {
  list ??= fetch(`${ROOT}models.json`)
    .then((r) => (r.ok && r.headers.get('content-type')?.includes('json') ? r.json() : []))
    .then((l: ModelInfo[]) => new Map(l.map((m) => [m.name, m])))
    .catch(() => new Map());
  return list;
}

// clubs that aren't modeled borrow the closest one that is
const NEAREST: Record<string, string[]> = {
  wood3: ['driver'], wood5: ['wood3', 'driver'], hybrid4: ['wood3', 'driver'],
  iron3: ['iron5', 'iron7'], iron4: ['iron5', 'iron7'], iron5: ['iron7'], iron6: ['iron7', 'iron5'], iron7: ['iron5', 'iron9'],
  iron8: ['iron9', 'iron7'], iron9: ['iron7'], wedgePW: ['wedge56', 'iron9'], wedge56: ['wedgePW', 'iron9', 'iron7'], ball_high: ['ball'],
};
// the model a name really gets, itself when it's there
export const nearest = (name: string, has: (n: string) => boolean) => [name, ...(NEAREST[name] ?? [])].find(has);

// loads one model by name, once
export function loadModel(name: string): Promise<Model> {
  let found = cache.get(name);
  if (!found) {
    found = infos().then(async (all) => {
      const info = all.get(nearest(name, (n) => all.has(n)) ?? '');
      if (!info) return standIn(name);
      try {
        const { scene } = await loader.loadAsync(ROOT + info.file);
        return { object: scene, info };
      } catch {
        return standIn(name);
      }
    });
    cache.set(name, found);
  }
  return found;
}

// a carved head: just the head, zero at the top of its hosel. null when it can't be loaded, so the caller can use another one
export type Sort = 'wood' | 'iron' | 'putter';
export type Carved = { object: THREE.Object3D; sort: Sort };
const heads = new Map<string, Promise<Carved | null>>();
export function loadHead(name: string, sort: Sort): Promise<Carved | null> {
  let found = heads.get(name);
  if (!found) {
    found = loader.loadAsync(`${ROOT}heads/${name}.glb`).then(({ scene }) => {
      // keeps lettering and weave sharp when the surface tilts away
      scene.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        const m = o.material as THREE.MeshStandardMaterial;
        for (const t of [m.map, m.normalMap, m.roughnessMap]) if (t) t.anisotropy = 8;
      });
      return { object: scene, sort };
    }).catch(() => { heads.delete(name); return null; });
    heads.set(name, found);
  }
  return found;
}

// plain shapes that take the place of a missing model
function standIn(name: string): Model {
  const object = new THREE.Group();
  const add = (g: THREE.BufferGeometry, color: number, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color, roughness: 0.5 }));
    m.position.set(x, y, z);
    object.add(m);
  };
  if (name === 'ball') add(new THREE.SphereGeometry(0.02135, 24, 16), 0xffffff);
  else if (name === 'tee') add(new THREE.CylinderGeometry(0.005, 0.002, 0.06, 8), 0xd8b078, 0, 0.02);
  else if (name === 'flag') {
    add(new THREE.CylinderGeometry(0.008, 0.008, 2.13, 8), 0xf4f1e6, 0, 1.07);
    add(new THREE.BoxGeometry(0.5, 0.34, 0.01), 0xd23b2a, 0.26, 1.94);
  } else {
    add(new THREE.CylinderGeometry(0.007, 0.005, 0.95, 8), 0x9aa0a6, 0, -0.475);
    add(new THREE.BoxGeometry(0.03, 0.05, 0.08), 0x4a4f55, 0, -0.93, 0.03);
  }
  return { object, info: { name, file: '', loft: null, length: 0.95, faceCenter: [0.015, -0.93, 0.03] } };
}
