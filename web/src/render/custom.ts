import * as THREE from 'three';
import { loadModel, type Model } from './models.ts';

// what a custom club looks like: which head, what the shaft and grip are painted, and how much longer than the model it is
export type Look = { head: string; steel: boolean; shaft: string; band: string; grip: string; length: number };

// the iron models come on steel shafts, this one has the same shaft in graphite
const GRAPHITE = 'shopIronGraphite';
const isShaft = (o: THREE.Object3D) => o.name === 'shaft', isGrip = (o: THREE.Object3D) => o.name === 'grip';

// puts a club together from the models: the head off one, the shaft off another when it has to be, everything in its own paint
export async function customClub(look: Look): Promise<Model> {
  const base = await loadModel(look.head);
  const other = !look.steel && /iron|wedge/i.test(look.head) ? await loadModel(GRAPHITE) : null;
  const object = base.object.clone();
  const longer = look.length - base.info.length;
  if (other) {
    const old = object.children.find(isShaft), fresh = other.object.children.find(isShaft)?.clone();
    if (old && fresh) {
      object.remove(old);
      // stretched to fit this club first, the length change below comes on top
      fresh.scale.y = base.info.length / other.info.length;
      object.add(fresh);
    }
  }
  // the grip end is at zero, so a longer club pushes the head down and pulls the shaft along
  for (const part of object.children) {
    if (isGrip(part)) continue;
    if (isShaft(part)) part.scale.y *= look.length / base.info.length;
    else part.position.y -= longer;
  }
  const paints: Record<string, string> = { 'painted graphite': look.shaft, 'accent paint': look.band, 'white paint': look.band, 'grip rubber': look.grip, 'plain rubber': look.grip };
  for (const part of object.children) if (isShaft(part) || isGrip(part)) part.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const color = paints[(o.material as THREE.Material).name];
    if (!color) return;
    // its own copy of the paint, the models are shared with the rest of the app
    const paint = (o.material as THREE.MeshStandardMaterial).clone();
    paint.color.set(color);
    paint.userData.mine = true;
    o.material = paint;
  });
  return { object, info: { ...base.info, length: look.length } };
}

// lets go of the paints a custom club made for itself
export function dropPaint(object: THREE.Object3D) {
  object.traverse((o) => { if (o instanceof THREE.Mesh && (o.material as THREE.Material).userData.mine) (o.material as THREE.Material).dispose(); });
}
