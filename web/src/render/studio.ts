import * as THREE from 'three';
import { customClub, dropPaint, sortOf, type Look } from './custom.ts';
import { loadModel, type Model, type Sort } from './models.ts';

// the photo studio for the clubs: a dark green room, three soft lamps, one club at a time turning slowly. the lamps only exist
// as a tiny baked picture that the metal reflects

// draws the lamps once and turns them into a blurred light map
function bakeLamps(renderer: THREE.WebGLRenderer): THREE.Texture {
  const room = new THREE.Scene();
  room.add(new THREE.Mesh(new THREE.SphereGeometry(20, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader: 'varying vec3 vP; void main() { vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying vec3 vP; void main() { float u = vP.y * 0.5 + 0.5; gl_FragColor = vec4(mix(vec3(0.020, 0.026, 0.020), vec3(0.11, 0.135, 0.12), u * u), 1.0); }',
  })));
  // one soft box, a bright rectangle facing the middle
  const lamp = (x: number, y: number, z: number, w: number, h: number, power: number, warm: number) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(power, power * (1 - 0.06 * warm), power * (1 - 0.18 * warm)), side: THREE.DoubleSide }));
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    room.add(m);
  };
  lamp(-7, 6, 5, 7, 5, 9, 1);
  lamp(8, 3, 3, 2, 10, 7, -0.4);
  lamp(0, 9, -3, 9, 4, 5, 0.4);
  lamp(-5, 1, -8, 2, 8, 6, -0.6);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const tex = pmrem.fromScene(room, 0.015).texture;
  pmrem.dispose();
  room.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } });
  return tex;
}

// the workshop's light: a white room with a big soft box above, a strip on each side, and black cards so metal gets crisp edges
function bakeRoom(renderer: THREE.WebGLRenderer): THREE.Texture {
  const room = new THREE.Scene();
  room.background = new THREE.Color(0.30, 0.30, 0.305);
  const card = (x: number, y: number, z: number, w: number, h: number, power: number, soft = 1) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.ShaderMaterial({
      side: THREE.DoubleSide, uniforms: { power: { value: power }, soft: { value: soft } },
      vertexShader: 'varying vec2 u; void main() { u = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying vec2 u; uniform float power, soft; void main() { vec2 e = smoothstep(vec2(1.0), vec2(1.0 - 0.35 * soft), abs(u)); gl_FragColor = vec4(vec3(power * e.x * e.y * (1.0 - 0.35 * soft * (u.y * 0.5 + 0.5))), 1.0); }',
    }));
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    room.add(m);
  };
  card(0, 9, 2.5, 13, 8, 4.2, 2);
  card(-9, 2.5, 3, 5, 12, 4.2, 2);
  card(9, 2, 4, 2.4, 11, 4.5, 1.4);
  card(4.5, -1, 9, 3, 6, 1, 2);
  card(-3, 3, -9, 9, 5, 2.5, 2);
  card(-5, 0, 8, 2, 10, 0.05);
  card(5, 7, 6, 1.5, 6, 0.03);
  card(0, -8, 0, 14, 14, 0.75, 0.4);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const tex = pmrem.fromScene(room, 0, 0.1, 100, { size: 512 }).texture;
  pmrem.dispose();
  room.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } });
  return tex;
}

export class Studio {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(30, 1, 0.01, 20);
  // how far each side of the screen a panel covers, so the club sits in the middle of what's left. shares of the screen
  private shift: [number, number] = [0, 0];
  private readonly spin = new THREE.Group();
  private readonly shade: THREE.Mesh;
  private yaw = 0;
  private pitch = 0.16;
  // metres across that fit the screen, and where it's gliding to
  private span = 0.3;
  private wantSpan = 0.3;
  private head = 0.12;
  private length = 1;
  private headY = 0;
  private idle = 0;
  private wanted = '';
  // where the end of the grip is, and how far the view has slid up to it, 0 to 1
  private readonly hands = new THREE.Vector3();
  private gripped = 0;
  private wantGrip = 0;
  still = false;
  // 0 is the right way up, 1 is upside down
  private over = 0;
  private wantOver = 0;
  private readonly tumble = new THREE.Group();

  private readonly renderer: THREE.WebGLRenderer;

  constructor(renderer: THREE.WebGLRenderer) {
    this.renderer = renderer;
    this.lamps = bakeLamps(renderer);
    this.scene.environment = this.lamps;
    this.scene.environmentIntensity = 1.15;
    const key = this.key = new THREE.DirectionalLight(0xfff2dc, 1.6);
    key.position.set(-3, 4, 3);
    this.tumble.add(this.spin);
    this.scene.add(key, this.tumble);
    // the backdrop, a soft pool of light behind the club
    const back = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false, uniforms: { bright: { value: 0 }, aspect: { value: 1 }, middle: { value: new THREE.Vector2() } },
      vertexShader: 'varying vec2 vP; void main() { vP = position.xy; gl_Position = vec4(position.xy, 1.0, 1.0); }',
      fragmentShader: /* glsl */ `
        varying vec2 vP; uniform float aspect, bright; uniform vec2 middle;
        void main() {
          vec2 p = (vP - middle - vec2(0.0, 0.15)) * vec2(max(aspect, 1.0), max(1.0, 1.0 / aspect));
          float glow = exp(-dot(p, p) * 0.75);
          vec3 c = mix(vec3(0.0030, 0.0075, 0.0050), vec3(0.030, 0.056, 0.040), glow);
          c = mix(c, mix(vec3(0.52, 0.51, 0.485), vec3(0.80, 0.79, 0.755), glow), bright);
          // a hair of noise, so the dark fade doesn't show bands
          c += (fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(0.0671, 0.00584)))) - 0.5) / 700.0;
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
        }`,
    }));
    back.frustumCulled = false;
    back.renderOrder = -10;
    this.scene.add(back);
    this.backdrop = back.material as THREE.ShaderMaterial;
    // the soft shadow under the club
    this.shade = new THREE.Mesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { power: { value: 0.62 } },
      vertexShader: 'varying vec2 vP; void main() { vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying vec2 vP; uniform float power; void main() { gl_FragColor = vec4(0.0, 0.004, 0.002, power * exp(-dot(vP, vP) * 5.0)); }',
    }));
    this.scene.add(this.shade);
    // the polished floor: the same club again upside down, seen through the floor, and a shadow from the big lamp
    this.under.scale.y = -1;
    this.twin.add(this.twinSpin); this.under.add(this.twin);
    this.scene.add(this.under, this.floor, this.catcher, key.target);
    this.floor.renderOrder = 1; this.catcher.renderOrder = 2;
    key.castShadow = true; key.shadow.mapSize.set(1024, 1024); key.shadow.radius = 9; key.shadow.blurSamples = 20; key.shadow.bias = -0.0004;
    const s = key.shadow.camera; s.left = s.bottom = -0.35; s.right = s.top = 0.35; s.near = 0.5; s.far = 9;
  }
  private readonly under = new THREE.Group(); private readonly twin = new THREE.Group(); private readonly twinSpin = new THREE.Group();
  private readonly floor = new THREE.Mesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { bright: { value: 0 }, wide: { value: 1 } },
    vertexShader: 'varying vec3 vAt; void main() { vec4 q = modelMatrix * vec4(position, 1.0); vAt = q.xyz; gl_Position = projectionMatrix * viewMatrix * q; }',
    fragmentShader: `varying vec3 vAt; uniform float bright, wide;
      void main() {
        // clearer the flatter you look across it, and fading into the room further out
        float flat_ = 1.0 - normalize(cameraPosition - vAt).y, r = length(vAt.xz);
        gl_FragColor = vec4(mix(vec3(0.010, 0.020, 0.015), vec3(0.60, 0.59, 0.565), bright), mix(0.90, 0.60, pow(flat_, 3.0)));
        gl_FragColor.a *= 1.0 - smoothstep(0.35, 1.0, r / wide);
        #include <colorspace_fragment>
      }`,
  }));
  private readonly catcher = new THREE.Mesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.42 }));
  private readonly backdrop: THREE.ShaderMaterial;
  private readonly key: THREE.DirectionalLight;
  private readonly lamps: THREE.Texture;
  private room: THREE.Texture | null = null;
  private sort: Sort | '' = '';

  // the bag is a dark room, the workshop a bright one. black heads need more light than steel ones
  private light(bright: boolean, dark = false) {
    if (bright) this.room ??= bakeRoom(this.renderer);
    this.scene.environment = bright ? this.room : this.lamps;
    this.scene.environmentIntensity = bright ? (dark ? 1.7 : 0.95) : 1.15;
    this.key.intensity = bright ? 1.3 : 1.9;
    this.backdrop.uniforms.bright.value = this.floor.material.uniforms.bright.value = bright ? 1 : 0;
    (this.shade.material as THREE.ShaderMaterial).uniforms.power.value = bright ? 0.34 : 0.5;
  }

  // swaps in a club or the ball. the head sits at zero, the shaft goes up and out of the picture until you zoom out
  async show(name: string) {
    this.wanted = name;
    const model = await loadModel(name === 'ball' ? 'ball_high' : name);
    if (this.wanted !== name) return;
    // the last club stays on show until this one's shaders are built
    await this.renderer.compileAsync(model.object, this.camera, this.scene);
    if (this.wanted !== name) return;
    this.light(false);
    this.place(name, model);
  }

  // swaps in a club from the workshop. it keeps the turn and zoom you have, so you see just the part that changed
  async build(look: Look) {
    const key = JSON.stringify(look), first = !this.wanted.startsWith('{');
    this.wanted = key;
    const model = await customClub(look);
    if (this.wanted !== key) return;
    await this.renderer.compileAsync(model.object, this.camera, this.scene);
    if (this.wanted !== key) { dropPaint(model.object); return; }
    const sort = sortOf(look);
    this.light(true, sort === 'wood');
    this.place('build', model, !first);
    // irons and wedges show their back first, that's the side people know them by. only turns when you switch between the two sorts
    if (first || sort !== this.sort) { this.yaw = { iron: 1.35, putter: 0.9, wood: -0.75 }[sort]; this.pitch = sort === 'putter' ? 0.5 : 0.2; this.idle = 0; }
    this.sort = sort;
  }

  // stands a club in the middle of the room
  private place(name: string, model: Model, keep = false) {
    const object = model.object.clone();
    dropPaint(this.spin);
    this.spin.clear();
    const box = new THREE.Box3();
    object.updateMatrixWorld(true);
    const v = new THREE.Vector3();
    const isBall = name === 'ball';
    object.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const at = o.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < at.count; i += 3) {
        v.fromBufferAttribute(at, i).applyMatrix4(o.matrixWorld);
        if (isBall || v.y < -model.info.length * 0.9) box.expandByPoint(v);
      }
    });
    const middle = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
    const holder = new THREE.Group();
    object.position.copy(middle).negate();
    holder.add(object);
    // leans the way it does in play
    if (!isBall) holder.rotation.x = -((90 - (model.info.lie ?? 62)) * Math.PI) / 180;
    object.traverse((o) => { if (o instanceof THREE.Mesh) o.castShadow = o.receiveShadow = true; });
    this.spin.add(holder);
    // the one in the floor shares everything with the real one, so it gets dropped, never thrown away
    this.twinSpin.clear();
    this.twinSpin.add(holder.clone());
    this.twinSpin.traverse((o) => { o.castShadow = false; });
    this.head = Math.max(size.x, size.y, size.z);
    this.length = isBall ? 0 : model.info.length;
    this.headY = size.y;
    // the hands are a bit in from the end, in the same tilted space the club stands in
    this.hands.copy(middle).negate();
    this.hands.y -= 0.13;
    if (!isBall) this.hands.applyAxisAngle(new THREE.Vector3(1, 0, 0), holder.rotation.x);
    this.shade.position.y = -size.y * 0.72 - 0.012;
    this.shade.scale.set(this.head * 1.5, 1, this.head * 1.5);
    const low = -size.y * 0.5 - 0.006, wide = this.head * 9;
    this.shade.position.y = low + 0.0006;
    this.under.position.y = low * 2;
    this.floor.position.y = low; this.catcher.position.y = low + 0.0003;
    this.floor.scale.set(wide, 1, wide); this.catcher.scale.set(wide, 1, wide);
    this.floor.material.uniforms.wide.value = wide;
    if (keep) return;
    this.wantGrip = this.gripped = 0;
    this.wantSpan = this.head * 2.1;
    this.span = this.wantSpan * (this.still ? 1 : 1.25);
    this.yaw = isBall ? 0 : -0.95;
    this.pitch = 0.2;
    this.idle = 0;
  }

  drag(dx: number, dy: number) {
    this.yaw += dx * 0.009;
    this.pitch = Math.min(1.35, Math.max(-1.3, this.pitch + dy * 0.006));
    this.idle = 0;
  }
  zoom(k: number) {
    this.wantSpan = Math.min(Math.max(this.length * 1.35, this.head * 3), Math.max(this.head * 0.75, this.wantSpan * k));
    this.idle = 0;
  }
  // turns the club upside down, the way you'd hold it up to read the sole
  turnOver(on: boolean) {
    this.wantOver = on ? 1 : 0;
    if (on) { this.lookAt('head'); this.yaw = this.sort === 'iron' ? -1.35 : this.sort === 'putter' ? 2.4 : 2.2; }
    this.pitch = on ? (this.sort === 'iron' ? 0.25 : 0.8) : this.sort === 'putter' ? 0.5 : 0.2;
    this.idle = on ? -2 : 0;
  }
  // the whole club or just the head
  setWhole(on: boolean) { this.lookAt(on ? 'whole' : 'head'); }
  // glides to the part someone is changing
  lookAt(part: 'head' | 'whole' | 'grip') {
    this.wantSpan = part === 'whole' ? this.length * 1.22 : part === 'grip' ? 0.36 : this.head * 2.1;
    this.wantGrip = part === 'grip' ? 1 : 0;
    this.idle = 0;
  }

  // room taken by the panel, right side or bottom, as shares of the screen
  setCovered(right: number, bottom: number) { this.shift = [right, bottom]; }

  update(dt: number, aspect: number) {
    this.idle += dt;
    // turns on its own until you grab it, and starts again a moment after you let go
    if (!this.still && this.idle > 1.6) this.yaw += dt * 0.32;
    const k = this.still ? 1 : 1 - Math.exp(-dt / 0.16);
    this.over += (this.wantOver - this.over) * k;
    this.tumble.rotation.z = this.over * Math.PI;
    this.spin.rotation.y = this.yaw;
    const upright = Math.cos(this.over * Math.PI);
    this.span += (this.wantSpan - this.span) * k;
    const { camera } = this;
    const [right, bottom] = this.shift;
    // the free part of the screen decides how far back to stand
    const wide = aspect * (1 - right), high = 1 - bottom;
    const half = Math.tan((camera.fov * Math.PI) / 360);
    const d = this.span / 2 / half / Math.min(wide, high);
    // zooming out slides the view from the head up to the middle of the shaft
    const out = this.length ? Math.min(1, Math.max(0, (this.span - this.head * 2.1) / (this.length * 1.22 - this.head * 2.1))) : 0;
    const y = (this.headY * 0.1 + out * this.length * 0.42) * upright;
    this.gripped += (this.wantGrip - this.gripped) * k;
    // up at the grip the view follows it round, the club leans so its end isn't over the middle
    const aim = this.hands.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw).lerp(new THREE.Vector3(0, y, 0), 1 - this.gripped);
    camera.position.set(aim.x, aim.y + Math.sin(this.pitch) * d, aim.z + Math.cos(this.pitch) * d);
    camera.lookAt(aim);
    camera.near = d * 0.05;
    camera.far = d * 6 + 3;
    camera.aspect = aspect;
    camera.setViewOffset(1000 * aspect, 1000, right * 500 * aspect, bottom * 500, 1000 * aspect, 1000);
    camera.updateMatrixWorld();
    this.backdrop.uniforms.aspect.value = aspect;
    (this.backdrop.uniforms.middle.value as THREE.Vector2).set(-right, bottom);
    this.shade.visible = this.under.visible = this.floor.visible = this.catcher.visible = this.pitch > 0 && this.over < 0.05;
    this.twinSpin.rotation.y = this.yaw;
  }
}
