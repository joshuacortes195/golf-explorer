import * as THREE from 'three';
import { loadHead, loadModel, type Carved, type Model, type Sort } from './models.ts';

// what a custom club looks like: which head, what the shaft and grip are painted, and how much longer than the model it is
// carved is the real head's own model when there is one, and head is the plain one it falls back to
export type Look = { head: string; carved?: string; steel: boolean; shaft: string; band: string; grip: string; length: number; tint?: string; ferrule?: string };

// the iron models come on steel shafts, this one has the same shaft in graphite
const GRAPHITE = 'shopIronGraphite';
// which sort of club it is, going by the plain model
export const sortOf = (look: Look): Sort => (/iron|wedge/i.test(look.head) ? 'iron' : look.head === 'putter' ? 'putter' : 'wood');
const isShaft = (o: THREE.Object3D) => o.name === 'shaft', isGrip = (o: THREE.Object3D) => o.name === 'grip';

// puts a club together from the models: the head off one, the shaft off another when it has to be, everything in its own paint
export async function customClub(look: Look): Promise<Model> {
  const base = await loadModel(look.head);
  const other = !look.steel && /iron|wedge/i.test(look.head) ? await loadModel(GRAPHITE) : null;
  const object = base.object.clone();
  const carved = look.carved ? await loadHead(look.carved, sortOf(look)) : null;
  if (carved) swapHead(object, carved, base.info.length, look);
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

// how far up the shaft's line the hosel ends, measured from the ground
const HOSEL = { wood: 0.078, iron: 0.062, putter: 0.07 };
const collar = new THREE.MeshPhysicalMaterial({ color: 0x060607, roughness: 0.3, clearcoat: 0.6, clearcoatRoughness: 0.15 });
const mark = new THREE.MeshStandardMaterial({ color: 0xb9b9b6, roughness: 0.45 });
const spun = (list: [number, number][]) => new THREE.LatheGeometry(list.map(([r, y]) => new THREE.Vector2(r / 1000, y / 1000)), 48);
let collars: { iron: THREE.Group; wood: THREE.Group } | null = null;
// the black piece between the head and the shaft. drivers have a sleeve you can turn, with little marks around it
function collarOf(wood: boolean) {
  if (!collars) {
    const iron = new THREE.Group(), long = new THREE.Group();
    iron.add(new THREE.Mesh(spun([[3, -0.4], [6.3, -0.4], [6.45, 0], [6.4, 4], [5.9, 11], [5.15, 21], [4.8, 21.8], [4, 22]]), collar));
    long.add(new THREE.Mesh(spun([[3, -0.4], [6.3, -0.4], [6.45, 0], [6.45, 13.4], [6.2, 13.7], [6.2, 14.1], [6.4, 14.4], [6.2, 18], [5.2, 34], [4.6, 41], [4.2, 41.4]]), collar));
    for (let i = 0; i < 8; i++) {
      const line = new THREE.Mesh(new THREE.BoxGeometry(0.0001, i % 2 ? 0.0016 : 0.003, 0.00055), mark);
      const a = (i / 8) * Math.PI * 2;
      line.position.set(Math.cos(a) * 0.00645, 0.0024, Math.sin(a) * 0.00645);
      line.rotation.y = -a;
      long.add(line);
    }
    collars = { iron, wood: long };
  }
  return (wood ? collars.wood : collars.iron).clone();
}

// takes the plain head off a club and puts a carved one on
function swapHead(object: THREE.Object3D, carved: Carved, length: number, look: Look) {
  object.remove(...object.children.filter((part) => !isShaft(part) && !isGrip(part)));
  const at = -length + HOSEL[carved.sort];
  // the plain putter's own neck is taller, so its shaft gets pulled down into the new one
  const shaft = object.children.find(isShaft);
  if (shaft && carved.sort === 'putter') {
    const { min, max } = new THREE.Box3().setFromObject(shaft);
    // its top end stays up inside the grip
    const top = max.y + 0.03, k = (at - 0.006 - top) / (min.y - max.y);
    shaft.scale.y *= k;
    shaft.position.y = top - max.y * k;
  }
  const head = new THREE.Group();
  const steel = carved.object.clone();
  // a dark finish goes over the steel, on its own copy of the paint
  if (look.tint && look.tint !== '#ffffff') repaint(steel, look.tint);
  head.add(steel);
  // a putter's shaft goes straight into its neck
  if (carved.sort !== 'putter') {
    const ring = collarOf(carved.sort === 'wood');
    if (carved.sort === 'iron' && look.ferrule) repaint(ring, look.ferrule);
    head.add(ring);
  }
  head.position.y = at;
  object.add(head);
}

// gives everything in a piece its own copy of its paint in another color
function repaint(object: THREE.Object3D, color: string) {
  object.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const paint = (o.material as THREE.MeshStandardMaterial).clone();
    paint.color.set(color);
    paint.userData.mine = true;
    o.material = paint;
  });
}

// lets go of the paints a custom club made for itself
export function dropPaint(object: THREE.Object3D) {
  object.traverse((o) => { if (o instanceof THREE.Mesh && (o.material as THREE.Material).userData.mine) (o.material as THREE.Material).dispose(); });
}
