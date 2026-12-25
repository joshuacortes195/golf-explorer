import * as THREE from 'three';
import type { Hole, XZ } from '../course/format.ts';

export type View = 'orbit' | 'aim' | 'follow';
export type GroundFn = (x: number, z: number) => number;

// the line of a hole as a smooth curve you can ask for a point at any distance
export class HoleLine {
  readonly length: number;
  readonly points: XZ[] = [];
  private readonly at: number[] = [0];

  constructor(hole: Hole, pieces = 80) {
    const raw: XZ[] = hole.line.length > 1 ? hole.line : [hole.tee, hole.pin];
    const curve = new THREE.CatmullRomCurve3(raw.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'centripetal');
    for (const p of curve.getSpacedPoints(pieces)) this.points.push([p.x, p.z]);
    for (let i = 1; i < this.points.length; i++) {
      this.at.push(this.at[i - 1] + Math.hypot(this.points[i][0] - this.points[i - 1][0], this.points[i][1] - this.points[i - 1][1]));
    }
    this.length = this.at[this.at.length - 1];
  }

  // the point this many metres from the tee. past either end it carries on straight
  point(d: number): XZ {
    const p = this.points, last = p.length - 1;
    if (d <= 0 || d >= this.length) {
      const [a, b] = d <= 0 ? [p[1], p[0]] : [p[last - 1], p[last]];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, over = d <= 0 ? -d : d - this.length;
      return [b[0] + ((b[0] - a[0]) / l) * over, b[1] + ((b[1] - a[1]) / l) * over];
    }
    let i = 1;
    while (this.at[i] < d) i++;
    const t = (d - this.at[i - 1]) / (this.at[i] - this.at[i - 1] || 1);
    return [p[i - 1][0] + (p[i][0] - p[i - 1][0]) * t, p[i - 1][1] + (p[i][1] - p[i - 1][1]) * t];
  }
}


// all the cameras. each view works out where it wants to be, and the real camera glides there. it never goes under the ground
export class Rig {
  readonly camera = new THREE.PerspectiveCamera(48, 1, 0.1, 100000);
  view: View = 'orbit';
  ground: GroundFn = () => 0;
  // orbit: what it looks at, the angles and how far away
  readonly focus = new THREE.Vector3();
  yaw = 0.6;
  pitch = 0.42;
  distance = 320;
  // how far off that the camera still is while it comes in from the clouds
  away: { yaw: number; pitch: number; distance: number } | null = null;
  // aim: the ball, which way it's headed, and how high the camera is lifted (0 to 1)
  readonly ball = new THREE.Vector3();
  heading = 0;
  lift = 0;
  putting = false;
  // room taken by the panel at the bottom, as a share of the screen, so the ball never hides behind it
  bottom = 0;
  still = false;

  private line: HoleLine | null = null;
  private pin = new THREE.Vector3();
  private readonly want = new THREE.Vector3();
  private readonly wantLook = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private readonly travel = new THREE.Vector3(0, 0, -1);
  private readonly lastBall = new THREE.Vector3();
  private floor = 0;
  landed = false;

  setHole(hole: Hole) {
    this.line = new HoleLine(hole);
    this.pin.set(hole.pin[0], this.ground(hole.pin[0], hole.pin[1]), hole.pin[1]);
  }

  resize(aspect: number) {
    this.camera.aspect = aspect;
    // a tall phone screen gets a wider angle up and down, so it still sees enough side to side
    this.camera.fov = aspect < 1 ? 62 : 46;
    this.camera.updateProjectionMatrix();
  }

  // looks at a whole hole from the side, high enough to see all of it
  overlook(zoom = 1) {
    if (!this.line) return;
    this.view = 'orbit';
    const [mx, mz] = this.line.point(this.line.length * 0.55);
    this.focus.set(mx, this.ground(mx, mz), mz);
    const [tx, tz] = this.line.point(0), [px, pz] = this.line.point(this.line.length);
    this.yaw = Math.atan2(tx - px, tz - pz) + 0.5;
    this.pitch = this.camera.aspect < 1 ? 0.62 : 0.5;
    this.distance = Math.max(150, this.line.length * (this.camera.aspect < 1 ? 1.05 : 0.95)) * zoom;
  }

  // looks down on the green from the side you come in on
  overGreen(green: readonly XZ[], from: XZ) {
    this.view = 'orbit';
    const xs = green.map((p) => p[0]), zs = green.map((p) => p[1]);
    const x = (Math.min(...xs) + Math.max(...xs)) / 2, z = (Math.min(...zs) + Math.max(...zs)) / 2;
    const size = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs));
    const tall = this.camera.aspect < 1;
    this.yaw = Math.atan2(from[0] - x, from[1] - z);
    this.pitch = 0.98;
    // on a phone the card sits on top, so it looks a bit past the green and the green ends up lower on the screen
    const past = tall ? size * 0.34 : 0, fx = x - Math.sin(this.yaw) * past, fz = z - Math.cos(this.yaw) * past;
    this.focus.set(fx, this.ground(x, z), fz);
    this.distance = Math.max(24, size * (tall ? 1.75 : 1.45));
  }

  // goes straight to where the view wants to be, no gliding
  snap() {
    this.plan(0);
    this.camera.position.copy(this.want);
    this.look.copy(this.wantLook);
    this.floor = this.ground(this.want.x, this.want.z);
    this.aimCamera();
  }

  // where this view wants the camera and what it wants to look at
  private plan(dt: number) {
    const { want, wantLook } = this;
    if (this.view === 'aim') {
      // behind the ball, looking down the shot. lifting it slides the camera up and forward to see where the ball will land
      const back = this.putting ? 2.9 : 3.9, up = this.putting ? 1.45 : 1.75;
      const fx = Math.sin(this.heading), fz = -Math.cos(this.heading);
      const l = this.lift * this.lift * (3 - 2 * this.lift);
      const tall = this.camera.aspect < 1 ? 1.15 : 1;
      const b = (back + 26 * l) * tall;
      // the ball sits a bit to the right of the middle on a wide screen, the club stands left of it
      const x = this.ball.x - fx * b, z = this.ball.z - fz * b;
      want.set(x, Math.max(this.ball.y, this.ground(x, z) - 0.2) + (up + 34 * l) * tall, z);
      // tilts so the ball sits just above the panel at the bottom, whatever shape the screen is
      const spot = Math.min(0.62, 1 - 2 * this.bottom - (this.camera.aspect < 1 ? 0.2 : 0.18));
      const flat = Math.hypot(x - this.ball.x, z - this.ball.z);
      const down = Math.atan2(want.y - this.ball.y, flat) - Math.atan(spot * Math.tan((this.camera.fov * Math.PI) / 360));
      const far = this.putting ? 7 : 42 + 70 * l;
      const lx = this.ball.x + fx * far, lz = this.ball.z + fz * far;
      const level = want.y - Math.tan(down) * (b + far);
      wantLook.set(lx, level + (this.ground(lx, lz) - level) * l, lz);
    } else if (this.view === 'follow') {
      // stays behind the ball, and lets a fast one pull away before catching up
      const move = this.ball.clone().sub(this.lastBall).setY(0);
      if (dt > 0 && move.length() / dt > 1.5) this.travel.lerp(move.normalize(), Math.min(1, dt * 2.5)).normalize();
      const back = this.putting ? 3.6 : this.landed ? 8 : 15, up = this.putting ? 1.7 : this.landed ? 3 : 4.2;
      want.copy(this.ball).addScaledVector(this.travel, -back);
      want.y = Math.max(this.ball.y, this.ground(want.x, want.z)) + up;
      wantLook.copy(this.ball);
      wantLook.y -= this.bottom * back * 0.5;
      this.lastBall.copy(this.ball);
    } else {
      const yaw = this.yaw + (this.away?.yaw ?? 0), pitch = this.pitch + (this.away?.pitch ?? 0), distance = this.distance + (this.away?.distance ?? 0);
      const c = Math.cos(pitch);
      want.set(
        this.focus.x + Math.sin(yaw) * c * distance,
        this.focus.y + Math.sin(pitch) * distance,
        this.focus.z + Math.cos(yaw) * c * distance,
      );
      wantLook.copy(this.focus);
      wantLook.y -= this.bottom * this.distance * 0.25;
    }
  }

  // the way the ball is about to go, so the follow camera starts behind it
  startFollow() {
    this.travel.set(Math.sin(this.heading), 0, -Math.cos(this.heading));
    this.lastBall.copy(this.ball);
    this.landed = false;
    this.view = 'follow';
  }

  update(dt: number) {
    this.plan(dt);
    // how quickly it glides, in seconds. people who asked for less motion get cuts instead
    const slow = this.view === 'follow' ? (this.landed || this.putting ? 0.5 : 0.42) : this.view === 'aim' ? 0.16 : 0.13;
    const k = this.still && this.view !== 'follow' ? 1 : 1 - Math.exp(-dt / slow);
    const kl = this.view === 'follow' ? 1 - Math.exp(-dt / 0.13) : k;
    this.camera.position.lerp(this.want, k);
    this.look.lerp(this.wantLook, kl);
    this.aimCamera();
  }

  private aimCamera() {
    const p = this.camera.position;
    // off the ground by at least this much
    const low = this.view === 'orbit' ? 1.6 : 0.7;
    this.floor = this.ground(p.x, p.z);
    p.y = Math.max(p.y, this.floor + low);
    this.camera.lookAt(this.look);
    // close things need a close near plane, from high up that would waste depth precision
    const near = Math.min(3, Math.max(0.12, (p.y - this.floor) * 0.06));
    if (Math.abs(near - this.camera.near) > 0.02 * near) {
      this.camera.near = near;
      this.camera.updateProjectionMatrix();
    }
    this.camera.updateMatrixWorld();
  }

  // height over the ground right under the camera
  get height() { return this.camera.position.y - this.floor; }
}
