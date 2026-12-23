import * as THREE from 'three';
import type { Model } from './models.ts';
import { shared } from './shared.ts';

// how the club stands at the ball and how it swings. everything here is worked out in the ball's own frame: x toward the target,
// y up, z to the right (away from the golfer), with zero on the ground under the ball

const BALL = 0.0214;
const smooth = (t: number) => { const k = Math.min(1, Math.max(0, t)); return k * k * (3 - 2 * k); };

// timing in seconds. a full swing takes about three times as long going back as coming down
const FULL = { back: 0.82, down: 0.26, through: 0.5 };
const PUTT = { back: 0.55, down: 0.28, through: 0.45 };
const TRAIL = 16;

type Pose = { grip: THREE.Vector3; turn: THREE.Quaternion };

export class ClubRig {
  readonly group = new THREE.Group();
  // the streak the head leaves in the air on the way down
  readonly streak: THREE.Mesh;
  private readonly holder = new THREE.Group();
  private model: Model | null = null;
  private readonly tilt = new THREE.Quaternion();
  // where the end of the grip is at address, and the point between the shoulders the arms turn about
  private readonly grip = new THREE.Vector3();
  private readonly shoulders = new THREE.Vector3();
  private readonly axis = new THREE.Vector3(0, 0, 1);
  // head and both ends of it in the model's own space, for the shadow and the streak
  private readonly head = new THREE.Vector3();
  private readonly heel = new THREE.Vector3();
  private readonly toe = new THREE.Vector3();
  private headSize = 0.02;
  // seconds into the swing, under 0 means standing still
  private at = -1;
  private hit: (() => void) | null = null;
  private putting = false;
  // 0 to 1, a chip only goes part of the way back
  private size = 1;

  constructor() {
    this.group.add(this.holder);
    this.group.visible = false;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAIL * 6), 3).setUsage(THREE.DynamicDrawUsage));
    const fade = new Float32Array(TRAIL * 4), index: number[] = [];
    for (let i = 0; i < TRAIL; i++) {
      fade.set([1 - i / (TRAIL - 1), 1, 1 - i / (TRAIL - 1), 0], i * 4);
      if (i < TRAIL - 1) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
    }
    g.setAttribute('fade', new THREE.BufferAttribute(fade, 2));
    g.setIndex(index);
    this.streak = new THREE.Mesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { strength: { value: 0 } },
      vertexShader: 'attribute vec2 fade; varying vec2 vFade; void main() { vFade = fade; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying vec2 vFade; uniform float strength; void main() { gl_FragColor = vec4(1.0, 0.98, 0.92, strength * vFade.x * vFade.x * (0.15 + 0.85 * vFade.y * vFade.y)); }',
    }));
    this.streak.frustumCulled = false;
    this.streak.visible = false;
    this.streak.renderOrder = 15;
    this.group.add(this.streak);
  }

  // puts a club in the holder and works out how it stands: sole on the grass, face square, right behind the ball
  setModel(model: Model) {
    this.model = model;
    this.holder.clear();
    // measured on its own first, the holder is already standing out on the course
    const object = model.object.clone();
    this.tilt.setFromAxisAngle(new THREE.Vector3(1, 0, 0), -((90 - (model.info.lie ?? 62)) * Math.PI) / 180);
    // the lowest point of the club once it leans, and the head's own box
    object.updateMatrixWorld(true);
    let low = Infinity;
    const box = new THREE.Box3(), v = new THREE.Vector3();
    const heads = new THREE.Box3();
    object.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const at = o.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < at.count; i += 2) {
        v.fromBufferAttribute(at, i).applyMatrix4(o.matrixWorld);
        box.expandByPoint(v);
        if (v.y < -model.info.length * 0.9) heads.expandByPoint(v);
        low = Math.min(low, v.applyQuaternion(this.tilt).y);
      }
    });
    this.holder.add(object);
    if (heads.isEmpty()) heads.copy(box);
    heads.getCenter(this.head);
    const size = heads.getSize(new THREE.Vector3());
    this.headSize = Math.max(0.012, Math.min(size.x, size.y) * 0.42);
    this.heel.set(this.head.x, this.head.y, heads.min.z + this.headSize);
    this.toe.set(this.head.x, this.head.y, heads.max.z - this.headSize);
    const face = new THREE.Vector3(...(model.info.faceCenter ?? [0.01, -model.info.length, 0.03])).applyQuaternion(this.tilt);
    this.grip.set(-(BALL + 0.004) - face.x, 0.004 - low, -face.z);
    // arms hang from the shoulders down to the grip, the golfer stands on the left
    this.shoulders.copy(this.grip).add(new THREE.Vector3(0, 0.56, -0.24));
    // the swing stays in one tilted plane, through the shoulders and the clubhead
    const down = this.shoulders.clone().sub(this.head.clone().applyQuaternion(this.tilt).add(this.grip)).setX(0);
    this.axis.crossVectors(new THREE.Vector3(1, 0, 0), down).normalize();
    this.apply(this.pose(0, 0));
    this.group.visible = true;
    this.at = -1;
    this.streak.visible = false;
  }

  // where the club is for this much arm turn and this much wrist hinge. zero and zero is address
  private pose(arms: number, wrists: number): Pose {
    const a = new THREE.Quaternion().setFromAxisAngle(this.axis, arms);
    const b = new THREE.Quaternion().setFromAxisAngle(this.axis, arms + wrists);
    return { grip: this.grip.clone().sub(this.shoulders).applyQuaternion(a).add(this.shoulders), turn: b.multiply(this.tilt) };
  }

  // arm and wrist angles over time. the arms lead on the way down and the wrists let go late, that's where the speed comes from
  private angles(t: number): [number, number] {
    const { back, down, through } = this.putting ? PUTT : FULL;
    if (this.putting) {
      const reach = 0.1 + 0.26 * this.size;
      if (t < back) return [(-reach * (1 - Math.cos((Math.PI * t) / back))) / 2, 0];
      if (t < back + down) return [-reach * Math.cos((Math.PI / 2) * ((t - back) / down)), 0];
      return [reach * 0.85 * Math.sin((Math.PI / 2) * Math.min(1, (t - back - down) / through)), 0];
    }
    const top = -2.55 * this.size, hinge = -1.6 * (0.35 + 0.65 * this.size);
    if (t < back) return [top * smooth(t / back), hinge * smooth((t / back - 0.2) / 0.8)];
    if (t < back + down) {
      const u = (t - back) / down;
      return [top * (1 - u ** 1.6), hinge * (1 - Math.max(0, (u - 0.42) / 0.58) ** 2)];
    }
    const v = Math.min(1, (t - back - down) / through);
    return [2.45 * this.size * (1 - (1 - v) ** 2.4), 1.7 * this.size * (1 - (1 - v) ** 2.6)];
  }

  private apply({ grip, turn }: Pose) {
    this.holder.position.copy(grip);
    this.holder.quaternion.copy(turn);
  }

  // starts the swing, calls back at the moment the face meets the ball
  swing(putting: boolean, power: number, hit: () => void) {
    this.putting = putting;
    this.size = putting ? power : Math.min(1, Math.max(0.3, 0.3 + (0.7 * (power - 0.35)) / 0.6));
    this.at = 0;
    this.hit = hit;
  }

  // stands behind the ball. spot is on the ground under it
  place(spot: THREE.Vector3, heading: number) {
    this.group.position.copy(spot);
    this.group.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2 - heading);
    this.group.updateMatrixWorld(true);
  }

  get swinging() { return this.at >= 0; }

  update(dt: number) {
    if (this.at < 0 || !this.model) return;
    const before = this.at;
    this.at += dt;
    const { back, down, through } = this.putting ? PUTT : FULL;
    const contact = back + down;
    // never skips past the ball on a slow frame, the hit always gets drawn
    if (before < contact && this.at >= contact) {
      this.at = contact;
      this.hit?.();
      this.hit = null;
    }
    this.apply(this.pose(...this.angles(this.at)));
    this.drawStreak();
    if (this.at > contact + through + 0.35) {
      this.at = -1;
      this.group.visible = false;
      this.streak.visible = false;
    }
  }

  // a thin sheet between where the head and the lower shaft were over the last few hundredths of a second
  private drawStreak() {
    const at = this.streak.geometry.attributes.position as THREE.BufferAttribute;
    const low = this.head, high = this.head.clone().multiplyScalar(0.72).setZ(0);
    let speed = 0;
    let last: THREE.Vector3 | null = null;
    for (let i = 0; i < TRAIL; i++) {
      const { grip, turn } = this.pose(...this.angles(Math.max(0, this.at - i * 0.0042)));
      const a = low.clone().applyQuaternion(turn).add(grip), b = high.clone().applyQuaternion(turn).add(grip);
      at.setXYZ(i * 2, a.x, a.y, a.z);
      at.setXYZ(i * 2 + 1, b.x, b.y, b.z);
      if (i === 1 && last) speed = last.distanceTo(a) / 0.0042;
      last = a;
    }
    at.needsUpdate = true;
    // only shows up once the head is really moving
    const strength = 0.34 * smooth((speed - 14) / 26);
    (this.streak.material as THREE.ShaderMaterial).uniforms.strength.value = strength;
    this.streak.visible = strength > 0.01;
  }

  // hands the shaft and the head to the ground's shader as two rods, so they throw clean shadows
  castShadow() {
    const shaftA = shared.thinA.value[1], shaftB = shared.thinB.value[1], headA = shared.thinA.value[2], headB = shared.thinB.value[2];
    if (!this.group.visible || !this.model) { shaftA.w = headA.w = 0; return; }
    this.holder.updateWorldMatrix(true, false);
    const p = new THREE.Vector3();
    const set = (to: THREE.Vector4, v: THREE.Vector3, r: number) => { p.copy(v).applyMatrix4(this.holder.matrixWorld); to.set(p.x, p.y, p.z, r); };
    set(shaftA, new THREE.Vector3(0, this.head.y, 0), 0.005);
    set(shaftB, new THREE.Vector3(0, 0, 0), 0.012);
    set(headA, this.heel, this.headSize);
    set(headB, this.toe, this.headSize);
  }
}
