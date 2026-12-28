import * as THREE from 'three';
import type { Course, Hole, XZ } from '../course/format.ts';
import type { Land } from '../course/land.ts';
import type { LandingZone } from '../physics/aim.ts';
import type { PathPoint, Shot } from '../physics/shot.ts';
import { buildSea, buildReal, buildTown } from './around.ts';
import { buildLandmarks } from './landmarks.ts';
import { Grass } from './grass.ts';
import { GreenView } from './green.ts';
import type { Arrival } from '../game/arrival.ts';
import { bakeMaps, type CourseMaps } from './maps.ts';
import { ClubRig } from './club.ts';
import { lampFor, setLight, type Mood } from './light.ts';
import { buildCup } from './cup.ts';
import { loadModel } from './models.ts';
import { Post } from './post.ts';
import { Ribbon, SCREEN } from './ribbon.ts';
import { Rig } from './rig.ts';
import { teeColor } from '../course/tees.ts';
import { SUN, bladeTexture, noiseTexture, retire, shared } from './shared.ts';
import { buildSky } from './sky.ts';
import { Studio } from './studio.ts';
import type { Look } from './custom.ts';
import { wave } from './flag.ts';
import { Terrain, groundY } from './terrain.ts';
import { loadLeaves } from './treeShapes.ts';
import { Trees } from './trees.ts';

// how much work the picture is allowed to be, best first. pixel: most pixels per css pixel. near: metres of leafy trees.
// grass: tufts across the carpet. shadow: sharp shadows near the camera. film: the finishing
// pass, and how many samples smooth the edges in it. 0 is without
const LEVELS = [
  { pixel: 2, near: 130, grass: 230, shadow: true, film: 4 },
  { pixel: 2, near: 85, grass: 170, shadow: true, film: 4 },
  { pixel: 1.5, near: 62, grass: 130, shadow: true, film: 4 },
  { pixel: 1.2, near: 46, grass: 96, shadow: true, film: 2 },
  { pixel: 1, near: 34, grass: 64, shadow: true, film: 2 },
  { pixel: 0.9, near: 26, grass: 40, shadow: true, film: 2 },
  { pixel: 0.8, near: 24, grass: 0, shadow: false, film: 0 },
];
const PHONE_START = 2;
const SHADOW_REACH = 44;
const SHADOW_SIZE = 2048;

export type Tag = 'pin' | 'land';

// owns the 3d picture: builds a course, moves the cameras, plays shots back, and keeps the frame rate up
export class Stage {
  readonly rig = new Rig();
  readonly canvas: HTMLCanvasElement;
  level = 2;
  fps = 0;
  // little labels that float over things in the scene, moved every frame without going through react
  private tags: Partial<Record<Tag, HTMLElement | null>> = {};
  // the guide's labels, closest first. ones that would cover a closer one hide
  private marks: { el: HTMLElement; at: THREE.Vector3; w: number; mate: number }[] = [];
  // the slope map on the green, and the ring where the distances are measured from
  private readonly green = new GreenView();
  private readonly here: THREE.Mesh;
  private readonly tagAt: Record<Tag, THREE.Vector3 | null> = { pin: null, land: null };

  private readonly renderer: THREE.WebGLRenderer;
  private readonly post = new Post();
  private readonly scene = new THREE.Scene();
  // the light on the modeled things. the ground and trees use the same sun through their own shaders
  private readonly lamp = new THREE.DirectionalLight();
  private sky: ReturnType<typeof buildSky> | null = null;
  private mirror: THREE.WebGLRenderTarget | null = null;
  private terrain: Terrain | null = null;
  private trees: Trees | null = null;
  private maps: CourseMaps | null = null;
  private land: Land | null = null;
  // sea and houses, whatever the land around has
  private readonly around = new THREE.Group();
  private readonly grass = new Grass();
  private readonly props = new THREE.Group();
  // the hole and the tee markers, made once and shared by every course
  private readonly cup = buildCup();
  private readonly marker = new THREE.SphereGeometry(0.075, 16, 10, 0, Math.PI * 2, 0, Math.PI / 1.7);
  private readonly white = new THREE.MeshStandardMaterial({ color: 0xf5f1e6, roughness: 0.45 });
  private readonly breeze = { value: 0.5 };
  private readonly flags: { object: THREE.Object3D; at: THREE.Vector3 }[] = [];
  private readonly trail = new Ribbon(1400, 0xffffff, 2.2, { fade: true });
  private readonly aimLine = new Ribbon(400, 0xfff6dc, 1.6, { dash: 9 });
  // from the tee to the spot you tapped
  private readonly teeLine = new Ribbon(200, 0xffc94d, 1.8, { dash: 9 });
  private readonly ball = new THREE.Group();
  private readonly ballShadow: THREE.Mesh;
  private readonly peg = new THREE.Group();
  private readonly club = new ClubRig();
  private clubName = '';
  // the club viewer, made the first time it opens. it borrows the same canvas
  private studio: Studio | null = null;
  private inStudio = false;
  private sharpen = 0;
  private shot: { path: PathPoint[]; t: number; at: number; landT: number; done: () => void } | null = null;
  private readonly shadowTarget: THREE.WebGLRenderTarget;
  private readonly shadowCamera = new THREE.OrthographicCamera(-SHADOW_REACH, SHADOW_REACH, SHADOW_REACH, -SHADOW_REACH, 1, 400);
  private readonly shadowSpot = new THREE.Vector3(1e9, 0, 0);
  private shadowStale = true;
  private last = 0;
  private frames = 0;
  private windowStart = 0;
  private slow = 0;
  private quick = 0;
  // the best level worth trying, and true while a step up is on trial
  private best = 0;
  private climbed = false;
  private quietUntil = 0;
  private readonly still: boolean;
  private readonly phone: boolean;
  private raf = 0;
  private arrival: Arrival | null = null;
  onBall: ((pos: THREE.Vector3) => void) | null = null;

  constructor(canvas: HTMLCanvasElement, still: boolean) {
    this.canvas = canvas;
    this.still = still;
    this.rig.still = still;
    this.phone = matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 700;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
    // reading back shader errors makes the whole page wait for the gpu, only worth it while building
    this.renderer.debug.checkShaderErrors = import.meta.env.DEV;
    // film like tone curve, so bright sand and dark woods both keep their detail
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.92;
    shared.noiseMap.value = shared.cloudMap.value = noiseTexture();
    shared.bladeMap.value = bladeTexture();

    this.scene.environmentIntensity = 0.4;
    this.scene.add(this.lamp);
    this.setMood('golden');

    // the depth picture seen from the sun
    this.shadowTarget = new THREE.WebGLRenderTarget(SHADOW_SIZE, SHADOW_SIZE);
    const depth = new THREE.DepthTexture(SHADOW_SIZE, SHADOW_SIZE, THREE.UnsignedIntType);
    depth.compareFunction = THREE.LessEqualCompare;
    depth.magFilter = depth.minFilter = THREE.LinearFilter;
    this.shadowTarget.depthTexture = depth;
    shared.nearShadow.value = depth;
    this.shadowCamera.layers.set(1);
    // wiped once right away, the ground's shader needs a real depth picture in its slot even before the first shadows
    this.renderer.setRenderTarget(this.shadowTarget);
    this.renderer.clear();
    this.renderer.setRenderTarget(null);

    // a soft dark spot that stays on the ground under the ball
    this.ballShadow = new THREE.Mesh(
      new THREE.CircleGeometry(1, 24).rotateX(-Math.PI / 2),
      new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
        vertexShader: 'varying vec2 vP; void main() { vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: 'varying vec2 vP; void main() { gl_FragColor = vec4(0.0, 0.0, 0.0, 0.5 * (1.0 - smoothstep(0.2, 1.0, length(vP)))); }',
      }),
    );
    // a white ring on the ground at the spot you measure from. it's drawn over everything, so a tree can't hide it
    this.here = new THREE.Mesh(new THREE.RingGeometry(0.62, 1, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthTest: false, toneMapped: false }));
    this.here.renderOrder = 21;
    this.here.visible = this.green.group.visible = false;
    this.scene.add(this.here, this.green.group, this.around, this.props, this.grass.mesh, this.trail.mesh, this.aimLine.mesh, this.teeLine.mesh, this.ball, this.ballShadow, this.club.group, this.peg);
    this.ball.visible = this.ballShadow.visible = this.peg.visible = false;
    void this.loadBall();
    window.addEventListener('resize', this.resize);
    document.addEventListener('visibilitychange', this.settle);
    this.resize();
  }

  private teeTop = 0.038;
  private async loadBall() {
    const [ball, tee] = await Promise.all([loadModel('ball'), loadModel('tee')]);
    this.ball.add(ball.object.clone());
    // the tee stands on the ground and the ball sits on its top
    const peg = tee.object.clone();
    this.peg.add(peg);
    this.teeTop = tee.info.top ?? 0.038;
  }

  // the sky, the sun and the light on modeled things for a time of day. trees and baked shadows follow with the next setCourse
  setMood(id: Mood) {
    setLight(id);
    const old = this.sky;
    if (old) this.scene.remove(old.mesh);
    this.sky = buildSky(this.renderer, this.phone ? 512 : 1024, id === 'painted');
    this.scene.add(this.sky.mesh);
    old?.dispose();
    this.mirror?.dispose();
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.mirror = pmrem.fromCubemap(this.sky.small.texture as THREE.CubeTexture);
    this.sky.small.dispose();
    this.scene.environment = this.mirror.texture;
    pmrem.dispose();
    lampFor(this.lamp);
    // the only parts of a course that have the sun painted in
    this.maps?.reshade();
    this.trees?.relight(this.renderer);
    this.shadowStale = true;
    this.settle();
  }

  // swaps in a course: grids to the gpu, maps baked, trees planted, flags up
  async setCourse(course: Course, land: Land) {
    await loadLeaves();
    this.terrain?.dispose();
    this.trees?.dispose();
    this.maps?.dispose();
    this.green.clear();
    if (this.terrain) this.scene.remove(this.terrain.mesh);
    if (this.trees) this.scene.remove(this.trees.group);
    this.land = land;
    shared.seaY.value = land.sea ?? -1e5;
    this.maps = bakeMaps(this.renderer, land, course.trees, this.phone);
    this.terrain = new Terrain(land, this.maps.error);
    this.trees = new Trees(this.renderer, land, this.phone);
    this.scene.add(this.terrain.mesh, this.trees.group);
    this.around.traverse((o) => {
      if (!(o instanceof THREE.Mesh || o instanceof THREE.LineSegments)) return;
      o.geometry.dispose();
      if (o instanceof THREE.InstancedMesh) o.dispose();
      if (o.material instanceof THREE.ShaderMaterial) retire(o.material); else (o.material as THREE.Material).dispose();
    });
    this.around.clear();
    if (land.sea !== null) this.around.add(buildSea(land.sea));
    const built = land.course.things && buildReal(land, land.course.things.buildings);
    if (built) this.around.add(built);
    if (land.course.things) this.around.add(buildLandmarks(land, land.course.things.things));
    const town = buildTown(land, this.phone);
    if (town) this.around.add(town.mesh);
    // trees and houses darken the land around. a house counts as a round thing as tall and wide as it is
    const houses = (town?.spots ?? []).flatMap(([x, y, z, wide, deep, tall]) => [x, z, y, tall, (wide + deep) * 0.27]);
    const trees = this.trees.spots(), all = new Float32Array(trees.length + houses.length);
    all.set(trees);
    all.set(houses, trees.length);
    this.maps.shadeAround(all);
    this.rig.ground = (x, z) => groundY(land, x, z);
    await this.placeProps(course, land);
    this.applyLevel();
    this.shadowStale = true;
    this.settle();
  }

  // the clouds you arrive through. they're in the scene before the shaders get built, so starting costs nothing
  addArrival(arrival: Arrival) {
    this.arrival = arrival;
    this.scene.add(arrival.mesh);
  }
  // the speed watch starts fresh once it's over, falling through clouds says nothing about the course
  dropArrival() {
    this.arrival = null;
    this.settle();
  }

  // flags, cups and tee markers for every hole
  private async placeProps(course: Course, land: Land) {
    const flag = await loadModel('flag');
    this.props.clear();
    this.flags.length = 0;
    for (const hole of course.info.holes) {
      const [x, z] = hole.pin;
      const at = new THREE.Vector3(x, land.height(x, z), z);
      const f = flag.object.clone();
      f.position.copy(at);
      // only the cloth goes in the shadow picture. the pole is far too thin for it and gets an exact shadow instead
      f.traverse((o) => { if (o.name === 'cloth') { o.layers.enable(1); o.traverse((m) => { if (m instanceof THREE.Mesh) { m.layers.enable(1); wave(m.material as THREE.Material, this.breeze); } }); } });
      this.flags.push({ object: f, at });
      const c = this.cup.clone();
      const [nx, ny, nz] = land.normal(x, z);
      c.position.copy(at).addScaledVector(new THREE.Vector3(nx, ny, nz), 0.004);
      c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(nx, ny, nz));
      this.props.add(f, c);
      // two markers a few steps apart, square to the way you play
      const next = hole.line[1] ?? hole.pin;
      const a = Math.atan2(next[0] - hole.tee[0], -(next[1] - hole.tee[1]));
      const sets = hole.tees && course.info.tees ? hole.tees.flatMap((t, i) => (t ? [{ at: t.at, paint: this.paintFor(course.info.tees![i].color) }] : [])) : [{ at: hole.tee, paint: this.white }];
      for (const { at: tee, paint } of sets) for (const s of [-1, 1]) {
        const mx = tee[0] + Math.cos(a) * s * 2.4 + Math.sin(a) * 0.35, mz = tee[1] + Math.sin(a) * s * 2.4 - Math.cos(a) * 0.35;
        const m = new THREE.Mesh(this.marker, paint);
        m.position.set(mx, land.height(mx, mz) + 0.03, mz);
        m.layers.enable(1);
        this.props.add(m);
      }
    }
  }

  // one paint per tee color, kept for the next course
  private readonly paints = new Map<string, THREE.MeshStandardMaterial>();
  private paintFor(color: string) {
    let p = this.paints.get(color);
    if (!p) this.paints.set(color, p = new THREE.MeshStandardMaterial({ color: teeColor(color), roughness: 0.45 }));
    return p;
  }

  // turns the flags with the wind and makes them flap harder the more it blows. way is where it blows to, clockwise from north
  setWind(speed: number, way: number) {
    this.breeze.value = 0.25 + Math.min(1, speed / 8);
    for (const f of this.flags) f.object.rotation.y = Math.PI / 2 - way;
    this.shadowStale = true;
  }

  setHole(hole: Hole) {
    this.rig.setHole(hole);
    this.marks = [];
    this.tagAt.pin = new THREE.Vector3(hole.pin[0], this.land!.height(...hole.pin) + 2.6, hole.pin[1]);
  }

  // puts the ball down. on a tee shot it sits up on a peg
  placeBall(pos: readonly [number, number, number], teed: boolean) {
    this.rig.ball.set(pos[0], pos[1], pos[2]);
    this.ball.userData.up = teed ? this.teeTop : 0;
    this.ball.visible = this.ballShadow.visible = true;
    this.peg.visible = teed;
    this.peg.position.set(pos[0], pos[1], pos[2]);
    this.trail.show(0);
  }

  hideBall() {
    this.clubName = '';
    this.ball.visible = this.ballShadow.visible = this.peg.visible = this.club.group.visible = false;
    this.trail.show(0);
    this.showZone(null);
    this.showLine(null);
  }

  // which club stands by the ball
  async setClub(name: string | null) {
    this.clubName = name ?? '';
    if (!name) { this.club.group.visible = false; return; }
    const model = await loadModel(name);
    // its shaders get built off to the side first, showing it right away would freeze a frame or two
    await this.compile(model.object, this.scene);
    // another club may have been picked in the meantime
    if (this.clubName === name) this.club.setModel(model);
  }

  // the slope map on this hole's green, or none
  showGreen(hole: Hole | null) { if (this.land) this.green.show(this.land, hole, this.still); }

  // the ring where you measure from, with a line over the ground to the flag and one back to the tee
  showFrom(from: XZ | null, to?: XZ, tee?: XZ | null) {
    this.here.visible = !!from;
    this.teeLine.set(from && tee && this.land ? this.overGround(tee, from, 120) : []);
    if (!from || !tee) this.teeLine.show(0);
    if (!from || !to || !this.land) { this.showLine(null); return; }
    const { land } = this;
    this.here.position.set(from[0], land.height(...from) + 0.05, from[1]);
    this.showLine(this.overGround(from, to, 160));
  }
  // points just over the ground from one spot to another
  private overGround(a: XZ, b: XZ, n: number): [number, number, number][] {
    return Array.from({ length: n + 1 }, (_, i) => {
      const x = a[0] + ((b[0] - a[0]) * i) / n, z = a[1] + ((b[1] - a[1]) * i) / n;
      return [x, this.land!.height(x, z) + 0.3, z];
    });
  }

  // the landing ellipse, painted on the ground
  showZone(zone: LandingZone | null) {
    const u = this.terrain?.material.uniforms;
    if (!u) return;
    u.zoneOn.value = zone ? 1 : 0;
    this.tagAt.land = zone ? new THREE.Vector3(zone.middle[0], zone.middle[1] + 0.5, zone.middle[2]) : null;
    if (!zone) return;
    u.zone.value.set(zone.middle[0], zone.middle[2], Math.sin(zone.heading), -Math.cos(zone.heading));
    u.zoneSize.value.set(zone.long, zone.wide);
  }

  // the dotted line of the shot being aimed
  showLine(path: readonly (readonly [number, number, number])[] | null) {
    if (!path) { this.aimLine.show(0); return; }
    // at most 300 points, evenly picked
    const step = Math.max(1, Math.ceil(path.length / 300));
    this.aimLine.set(path.filter((_, i) => i % step === 0 || i === path.length - 1).map((p) => [p[0], p[1] + 0.03, p[2]]));
  }

  // top is the error in metres that gets the darkest color
  showError(on: boolean, top: number) {
    if (!this.terrain) return;
    this.terrain.material.uniforms.showError.value = on ? 1 : 0;
    this.terrain.material.uniforms.errorTop.value = top;
  }

  // swings the club, tells you at the moment it meets the ball. people who asked for less motion skip straight to the shot
  swing(putting: boolean, power: number): Promise<void> {
    if (this.still || !this.club.group.visible) { this.club.group.visible = false; return Promise.resolve(); }
    return new Promise((done) => { this.club.swing(putting, power, done); });
  }

  // plays a worked out shot in real time
  playShot(shot: Shot): Promise<void> {
    const landT = shot.path.find((p) => p.phase === 'ground')?.t ?? shot.path[shot.path.length - 1].t;
    this.trail.set(shot.path.map(({ pos }) => [pos[0], pos[1] + 0.02, pos[2]]), 0);
    this.trail.material.uniforms.alpha.value = 0.9;
    this.peg.visible = false;
    this.ball.userData.up = 0;
    this.rig.startFollow();
    return new Promise((done) => { this.shot = { path: shot.path, t: 0, at: 0, landT, done }; });
  }

  // sets up the studio ahead of time, called when nothing else is going on
  async readyStudio(name: string) {
    this.studio ??= new Studio(this.renderer);
    this.studio.still = this.still;
    await this.studio.show(name);
    // draws it once into a single hidden pixel, so the first real look at it has nothing left to set up
    const { studio } = this;
    await this.beforeFrame(() => { if (!this.inStudio) this.hiddenPixel(studio.scene, studio.camera); });
  }

  // shows a club from the workshop
  async showBuild(look: Look) {
    this.studio ??= new Studio(this.renderer);
    this.studio.still = this.still;
    await this.studio.build(look);
  }

  // builds one club's shaders for the course, so changing clubs doesn't freeze a frame
  async readyClub(name: string) {
    const { object } = await loadModel(name);
    await this.compile(object, this.scene);
    // the last bit of setup only happens on a real draw, so it gets one with everything but the lights hidden
    await this.beforeFrame(() => {
      if (this.inStudio || this.shot) return;
      const copy = object.clone();
      copy.traverse((o) => { o.frustumCulled = false; });
      const rest = this.scene.children.filter((o) => o.visible && !(o instanceof THREE.Light));
      for (const o of rest) o.visible = false;
      this.scene.add(copy);
      this.hiddenPixel(this.scene, this.rig.camera);
      this.scene.remove(copy);
      for (const o of rest) o.visible = true;
    });
  }

  // runs something right before the next frame gets drawn. anything that touches the canvas goes here, it's wiped after every
  // frame and drawing on it in between could leave it empty for a moment
  private readonly due: (() => void)[] = [];
  private beforeFrame(job: () => void): Promise<void> {
    return new Promise((done) => { this.due.push(() => { job(); done(); }); });
  }

  // draws something into a single pixel in the corner. the real frame right after covers it before anyone sees
  private hiddenPixel(scene: THREE.Scene, camera: THREE.Camera) {
    // clubs on the course go through the finishing pass, its own picture gets wiped at the start of the next frame
    if (scene === this.scene && this.film) {
      this.renderer.setRenderTarget(this.post.target);
      this.renderer.render(scene, camera);
      this.renderer.setRenderTarget(null);
      return;
    }
    this.renderer.setScissorTest(true);
    this.renderer.setScissor(0, 0, 1, 1);
    this.renderer.render(scene, camera);
    this.renderer.setScissorTest(false);
  }

  // opens the club viewer on one club, or closes it with null. it's a light scene, so it gets drawn at full sharpness
  openStudio(name: string | null) {
    const on = !!name;
    // the workshop puts its own club in there
    if (name && name !== 'shop') void this.readyStudio(name);
    if (on === this.inStudio) return;
    this.inStudio = on;
    // making the canvas over again costs a frame or two, so the bag opens as it is and sharpens a moment later
    clearTimeout(this.sharpen);
    const resize = () => {
      const ratio = Math.min(window.devicePixelRatio, on ? 2 : LEVELS[this.level].pixel);
      if (ratio !== this.renderer.getPixelRatio()) this.renderer.setPixelRatio(ratio);
    };
    if (on) this.sharpen = window.setTimeout(resize, 500);
    else resize();
    this.settle();
  }
  get viewer() { return this.inStudio ? this.studio : null; }

  // jumps to the end of the shot
  skip() {
    if (this.shot) this.shot.t = this.shot.path[this.shot.path.length - 1].t;
  }

  private stepShot(dt: number) {
    const s = this.shot;
    if (!s) return;
    s.t += dt;
    const p = s.path;
    while (s.at < p.length - 2 && p[s.at + 1].t <= s.t) s.at++;
    const a = p[s.at], b = p[Math.min(p.length - 1, s.at + 1)];
    const k = b.t > a.t ? Math.min(1, (s.t - a.t) / (b.t - a.t)) : 1;
    this.rig.ball.set(a.pos[0] + (b.pos[0] - a.pos[0]) * k, a.pos[1] + (b.pos[1] - a.pos[1]) * k, a.pos[2] + (b.pos[2] - a.pos[2]) * k);
    this.rig.landed = s.t > s.landT;
    this.trail.show(s.at + 2);
    this.onBall?.(this.rig.ball);
    if (s.t >= p[p.length - 1].t) { this.shot = null; s.done(); }
  }

  // keeps the club behind the ball while aiming. once it's hit the club stays where it was
  private stepClub(dt: number) {
    if (!this.club.group.visible) { this.club.castShadow(); return; }
    if (!this.shot) {
      const { ball, heading } = this.rig;
      this.club.place(ball, heading);
    }
    this.club.update(dt);
    this.club.castShadow();
  }

  // the ball never gets smaller than a few pixels, so you can find it from across the course
  private dressBall() {
    const rod = shared.thinA.value[3];
    rod.w = 0;
    if (!this.ball.visible) return;
    const { camera, ball } = this.rig;
    const d = camera.position.distanceTo(ball);
    const pixel = (2 * d * Math.tan((camera.fov * Math.PI) / 360)) / SCREEN.y;
    const radius = 0.0213;
    const grow = Math.max(1, (pixel * (this.shot ? 3.4 : 3)) / radius);
    this.ball.scale.setScalar(grow);
    this.ball.position.copy(ball);
    this.ball.position.y += radius * grow + (this.ball.userData.up ?? 0);
    if (this.shot) this.ball.rotation.x -= 0.25;
    const floor = this.land ? groundY(this.land, ball.x, ball.z) : 0;
    const high = ball.y - floor;
    // near the ground it throws a real shadow, up in the air a spot right below shows where it is
    if (high < 3) {
      rod.set(this.ball.position.x, this.ball.position.y, this.ball.position.z, radius * grow);
      shared.thinB.value[3].copy(rod);
    }
    this.ballShadow.position.set(ball.x, floor + 0.008, ball.z);
    this.ballShadow.scale.setScalar(radius * grow * (1.15 + Math.min(2, high * 0.05)));
    if (this.land) {
      const s = Math.min(this.land.halfX, this.land.halfZ);
      if (Math.abs(ball.x) < s && Math.abs(ball.z) < s) {
        this.ballShadow.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...this.land.normal(ball.x, ball.z)));
      }
    }
  }

  // far flags get drawn bigger than life, up to three times, or you'd never find the pin from the tee
  private dressFlags() {
    let near = Infinity;
    for (const f of this.flags) {
      const d = this.rig.camera.position.distanceTo(f.at);
      const grow = Math.min(3, Math.max(1, d / 110));
      f.object.scale.setScalar(grow);
      // the closest flag's pole goes to the ground's shader
      if (d < near) {
        near = d;
        shared.thinA.value[0].set(f.at.x, f.at.y, f.at.z, 0.0092 * grow);
        shared.thinB.value[0].set(f.at.x, f.at.y + 2.03 * grow, f.at.z, 0.0092 * grow);
      }
    }
  }

  // draws what the sun sees around the camera, only when that patch of ground changed
  private drawShadows() {
    const on = LEVELS[this.level].shadow && this.rig.height < 45 && !!this.trees;
    shared.nearOn.value = on ? 1 : 0;
    if (!on || !this.trees) return;
    const { camera } = this.rig;
    const way = camera.getWorldDirection(new THREE.Vector3()).setY(0).normalize();
    const spot = camera.position.clone().addScaledVector(way, SHADOW_REACH * 0.72);
    // only moves in 6 m jumps, and in whole shadow pixels, so edges don't crawl
    if (!this.shadowStale && spot.distanceTo(this.shadowSpot) < 6) return;
    this.shadowStale = false;
    this.shadowSpot.copy(spot);
    spot.y = this.rig.ground(spot.x, spot.z);
    const cam = this.shadowCamera;
    cam.position.copy(spot).addScaledVector(SUN, 200);
    cam.lookAt(spot);
    cam.updateMatrixWorld();
    const texel = (2 * SHADOW_REACH) / SHADOW_SIZE;
    const local = new THREE.Vector3().applyMatrix4(cam.matrixWorldInverse);
    const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0), up = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1);
    cam.position.addScaledVector(right, (local.x % texel)).addScaledVector(up, (local.y % texel));
    cam.updateMatrixWorld();
    shared.nearMatrix.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
    this.trees.gather(spot.x, spot.z, SHADOW_REACH * 1.5);
    this.trees.fading = false;
    // the map being drawn can't also be read
    const depth = shared.nearShadow.value;
    shared.nearShadow.value = null;
    this.renderer.setRenderTarget(this.shadowTarget);
    this.renderer.clear();
    this.renderer.render(this.scene, cam);
    this.renderer.setRenderTarget(null);
    shared.nearShadow.value = depth;
    this.trees.fading = true;
  }

  // one whole frame
  private draw(dt: number) {
    if (this.inStudio && this.studio) {
      this.studio.update(dt, SCREEN.x / SCREEN.y);
      this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.VSMShadowMap;
      this.renderer.render(this.studio.scene, this.studio.camera);
      this.renderer.shadowMap.enabled = false;
      return;
    }
    shared.time.value += this.still ? 0 : dt;
    shared.cloudTime.value = shared.time.value;
    this.stepShot(dt);
    if (this.raf) this.stepArrival();
    this.rig.update(dt);
    const { camera } = this.rig;
    shared.eyeAt.value.copy(camera.position);
    const { ball, view } = this.rig;
    shared.keepClear.value.set(ball.x, ball.y, ball.z, view === 'aim' || (view === 'follow' && this.rig.landed) ? 1 : 0);
    this.stepClub(dt);
    this.dressBall();
    this.dressFlags();
    this.drawShadows();
    this.terrain?.update(camera, camera.position.y - this.rig.height);
    this.trees?.update(camera);
    this.grass.update(camera, this.rig.height);
    this.paint();
    this.moveTags();
  }

  // the finishing pass stays out of the way of the slope map, its colors have to match the key next to it
  private get film() { return LEVELS[this.level].film > 0 && !this.green.group.visible; }

  // draws the scene, through the finishing pass when this level has one
  private paint() {
    if (this.film) { this.post.still = this.still; this.post.render(this.renderer, this.scene, this.rig.camera); }
    else this.renderer.render(this.scene, this.rig.camera);
  }

  private sizePost() {
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    const { film } = LEVELS[this.level];
    if (film) this.post.setSize(size.x, size.y, film);
    else this.post.rest();
  }

  // builds something's shaders for where it's going to be drawn. three makes different ones for the canvas and for the finishing pass
  private compile(object: THREE.Object3D, scene?: THREE.Scene) {
    this.renderer.setRenderTarget(this.film ? this.post.target : null);
    const ready = this.renderer.compileAsync(object, this.rig.camera, scene);
    this.renderer.setRenderTarget(null);
    return ready;
  }

  // moves the arrival along. if it ever breaks, the start screen is already there
  private stepArrival() {
    try { this.arrival?.step(performance.now()); } catch { this.arrival?.stop('broken'); }
  }

  setMarks(list: { el: HTMLElement; at: XZ; mate: number }[]) {
    this.marks = list.map(({ el, at, mate }) => ({ el, mate, at: new THREE.Vector3(at[0], (this.land?.height(...at) ?? 0) + 0.6, at[1]), w: el.firstElementChild?.clientWidth ?? 80 }));
  }
  setTags(pin: HTMLElement | null, land: HTMLElement | null) { this.tags = { pin, land }; }

  // how much of the screen the bottom panel hides, 0 to 1
  // the panel shrinks when you hit, but the camera holds still until the swing is over
  setCovered(share: number) { if (!this.club.swinging) this.rig.bottom = Math.min(0.45, share); }

  // moves the floating labels to where their things are on the screen
  private moveTags() {
    for (const name of ['pin', 'land'] as const) {
      const el = this.tags[name], at = this.tagAt[name];
      if (!el) continue;
      const p = at?.clone().project(this.rig.camera);
      const seen = !!p && p.z < 1 && Math.abs(p.x) < 0.98 && Math.abs(p.y) < 0.98;
      el.style.opacity = seen ? '1' : '0';
      if (seen) el.style.transform = `translate(${((p.x + 1) / 2) * SCREEN.x}px, ${((1 - p.y) / 2) * SCREEN.y}px)`;
    }
    // the ring stays about the same size on the screen
    if (this.here.visible) this.here.scale.setScalar(Math.max(0.5, this.rig.camera.position.distanceTo(this.here.position) * 0.011));
    // the flag's own label goes first, the bunkers' make room for it
    const kept: { x: number; y: number; w: number }[] = [];
    const flag = this.tagAt.pin?.clone().project(this.rig.camera);
    if (flag && flag.z < 1 && this.marks.length > 1) kept.push({ x: ((flag.x + 1) / 2) * SCREEN.x, y: ((1 - flag.y) / 2) * SCREEN.y - 22, w: this.tags.pin?.firstElementChild?.clientWidth ?? 90 });
    const skip = new Set<number>();
    for (const [i, { el, at, w, mate }] of this.marks.entries()) {
      const p = at.clone().project(this.rig.camera);
      const x = ((p.x + 1) / 2) * SCREEN.x, y = ((1 - p.y) / 2) * SCREEN.y;
      // most labels hang above their spot, the ones on an edge sit right on it
      const mid = el.firstElementChild?.classList.contains('edge') ? y : y - 22;
      // the start and the end of a bunker are one label while they're too close together on the screen
      if (mate >= 0) {
        const q = this.marks[mate].at.clone().project(this.rig.camera);
        const close = Math.hypot((q.x - p.x) * SCREEN.x, (q.y - p.y) * SCREEN.y) / 2 < 44;
        el.classList.toggle('joined', close);
        if (close) skip.add(mate);
      }
      const show = !skip.has(i) && p.z < 1 && Math.abs(p.x) < 0.98 && Math.abs(p.y) < 0.98 && !kept.some((o) => Math.abs(o.x - x) < (o.w + w) / 2 + 4 && Math.abs(o.y - mid) < 30);
      el.style.opacity = show ? '1' : '0';
      el.classList.toggle('hid', !show);
      if (!show) continue;
      kept.push({ x, y: mid, w });
      el.style.transform = `translate(${x}px, ${y}px)`;
    }
  }

  // builds every shader and sends every texture to the gpu while the loading screen is up, so nothing hitches the first time it
  // shows. it looks from the tee, where the grass, the club, the ball and the sharp shadows all draw
  async warmUp(club: string) {
    const [model] = await Promise.all([loadModel(club), loadModel('ball'), loadModel('putter')]);
    this.club.setModel(model);
    const hidden: THREE.Object3D[] = [];
    this.scene.traverse((o) => { if (!o.visible) { hidden.push(o); o.visible = true; } });
    await this.compile(this.scene);
    this.shadowStale = true;
    this.draw(0);
    this.scene.traverse((o) => {
      if (o instanceof THREE.Mesh) o.visible = true;
    });
    this.paint();
    for (const o of hidden) o.visible = false;
  }

  // tries the levels from the best down while the loading screen is up, and keeps the first one this gpu draws fast enough
  measure() {
    const gl = this.renderer.getContext();
    const px = new Uint8Array(4);
    this.best = 0;
    for (this.level = this.phone ? PHONE_START : 0; this.level < LEVELS.length - 1; this.level++) {
      this.applyLevel();
      const times: number[] = [];
      for (let i = 0; i < 6; i++) {
        const t = performance.now();
        this.draw(1 / 60);
        // reading a pixel back makes the gpu really finish
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        times.push(performance.now() - t);
      }
      // the first ones also build shaders, so the quickest few count
      const ms = times.toSorted((a, b) => a - b)[1];
      // waiting for the gpu every time reads slower than playing does: 60 fps held on my laptop with up to 18.3 here
      if (ms < 19) break;
      // far too slow for this gpu, so it never gets tried again later. close calls still get another go
      if (ms > 30) this.best = this.level + 1;
    }
    this.applyLevel();
  }

  private applyLevel() {
    const l = LEVELS[this.level];
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, l.pixel));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.sizePost();
    if (this.trees) this.trees.near = l.near;
    this.grass.setSize(this.phone ? Math.round(l.grass * 0.7) : l.grass);
    this.shadowStale = true;
    this.settle();
  }

  // gives the picture a moment before judging its speed, after a change or coming back to the tab
  private readonly settle = () => { this.quietUntil = performance.now() + 1500; this.slow = this.quick = 0; };

  // steps down a level after three slow half seconds in a row, or one really slow one after a step up. after six seconds of steady full speed it tries one level up,
  // and if that turns out too slow it goes back and never tries that one again
  private watchSpeed() {
    if (performance.now() < this.quietUntil || document.hidden || this.inStudio || this.arrival) return;
    this.slow = this.fps < (this.climbed ? 52 : 42) ? this.slow + 1 : 0;
    this.quick = this.fps > 57 ? this.quick + 1 : 0;
    if ((this.slow >= 3 || (this.climbed && this.fps < 32)) && this.level < LEVELS.length - 1) {
      if (this.climbed) this.best = this.level + 1;
      this.climbed = false;
      this.level++;
      this.applyLevel();
    } else if (this.quick >= 12 && this.level > this.best) {
      this.climbed = true;
      this.level--;
      this.applyLevel();
    } else if (this.quick >= 12) this.climbed = false;
  }

  readonly resize = () => {
    SCREEN.set(window.innerWidth, window.innerHeight);
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.sizePost();
    this.rig.resize(window.innerWidth / window.innerHeight);
  };

  start() {
    if (this.raf) return;
    this.last = this.windowStart = performance.now();
    const frame = (now: number) => {
      this.raf = requestAnimationFrame(frame);
      this.frames++;
      if (now - this.windowStart >= 500) {
        this.fps = (this.frames * 1000) / (now - this.windowStart);
        this.frames = 0;
        this.windowStart = now;
        // before the draw, a new level makes the canvas over and that empties it
        this.watchSpeed();
      }
      for (const job of this.due.splice(0)) job();
      // a long gap, like a hidden tab, only counts as a short one
      this.draw(Math.min(0.1, Math.max(0, (now - this.last) / 1000)));
      this.last = now;
    };
    this.raf = requestAnimationFrame(frame);
  }

  // where a tap on the screen meets the ground, null when it hits the sky
  pick(x: number, y: number): THREE.Vector3 | null {
    const { camera } = this.rig;
    const way = new THREE.Vector3((x / SCREEN.x) * 2 - 1, 1 - (y / SCREEN.y) * 2, 0.5).unproject(camera).sub(camera.position).normalize();
    const p = camera.position.clone();
    // walks out along the line until it dips under the ground
    for (let d = 0; d < 3000;) {
      const step = Math.max(0.5, d * 0.01);
      p.addScaledVector(way, step);
      d += step;
      if (p.y < this.rig.ground(p.x, p.z)) return p;
    }
    return null;
  }

  // numbers for checking how heavy the picture is
  stats() {
    const { calls, triangles } = this.film && !this.inStudio ? this.post.drawn : this.renderer.info.render;
    return { fps: this.fps, level: this.level, calls, triangles, pieces: this.terrain?.pieces ?? 0, flatTrees: this.trees?.shown ?? 0 };
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.arrival?.stop('done');
    window.removeEventListener('resize', this.resize);
    document.removeEventListener('visibilitychange', this.settle);
    this.terrain?.dispose();
    this.trees?.dispose();
    this.maps?.dispose();
    this.grass.dispose();
    this.post.dispose();
    this.trail.dispose();
    this.aimLine.dispose();
    this.teeLine.dispose();
    this.renderer.dispose();
  }
}

