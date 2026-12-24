import * as THREE from 'three';
import type { Rig } from '../render/rig.ts';
import { SUN, shared } from '../render/shared.ts';

// the way in: the camera falls out of the clouds over the real course and glides into the start screen's own view.
// it only adds an offset to that view that shrinks to nothing, so the last frame is the start screen and dragging works all along
const SECONDS = 3;
// when the words start coming in. from here on the buttons can be pressed too
const WORDS_AT = 1.9;
// how far off the camera starts: turned, steeper, higher, all relative to the start screen's view
const TURN = -1.05, HEIGHT = 560;
const STEEP = 1.22;
const SEEN = 'golf-explorer-arrived';
const SKIP_ON = ['pointerdown', 'wheel', 'keydown', 'touchstart', 'click', 'resize'] as const;

const smooth = (a: number, b: number, v: number) => { const k = Math.min(1, Math.max(0, (v - a) / (b - a))); return k * k * (3 - 2 * k); };

type Shelf = Pick<Storage, 'getItem' | 'setItem'>;

// only on the first visit of a session, on the plain address, to someone who's looking and didn't ask for less motion.
// a browser that can't remember it was shown never shows it
export function wantsArrival(o: { search: string; still: boolean; hidden: boolean; shelf: () => Shelf }): boolean {
  const q = new URLSearchParams(o.search);
  if (o.still || o.hidden || ['course', 'hole', 'view', 'at', 'eye'].some((k) => q.has(k))) return false;
  try { return o.shelf().getItem(SEEN) === null; } catch { return false; }
}

export type Stop = 'done' | 'skipped' | 'slow' | 'late' | 'broken';

export class Arrival {
  // the clouds, one triangle over the whole screen. hidden until it starts so timing the graphics card never sees it
  readonly mesh: THREE.Mesh;
  // words: the interface may come in now. over: everything is back to normal
  onWords: (() => void) | null = null;
  onOver: ((why: Stop) => void) | null = null;
  private readonly look: THREE.ShaderMaterial;
  private rig: Rig | null = null;
  private page: EventTarget | null = null;
  private limit: ReturnType<typeof setTimeout> | undefined;
  private began = 0;
  private last = 0;
  private frames = 0;
  private pace = 16;
  private worded = false;
  private floor = 0;

  constructor() {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.look = cloudLook();
    this.mesh = new THREE.Mesh(geo, this.look);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 30;
    this.mesh.visible = false;
  }

  // lifts the camera up into the clouds and lets go. throws nothing the start screen would miss
  start(rig: Rig, page: EventTarget, shelf: () => Shelf) {
    try { shelf().setItem(SEEN, '1'); } catch { /* it was readable a moment ago, once more is fine */ }
    this.rig = rig;
    this.page = page;
    this.floor = rig.focus.y;
    this.mesh.visible = true;
    this.pose(0);
    rig.snap();
    // any input ends it. it's only listened to, never swallowed, so the same tap or key still does its job
    for (const e of SKIP_ON) page.addEventListener(e, this.skip, { capture: true, passive: true });
    // never longer than this, even when frames stop coming
    this.limit = setTimeout(() => this.stop('late'), SECONDS * 1000 + 700);
  }

  private readonly skip = (e: Event) => {
    // before the words are there, a tap means go on. on a phone its click comes later, when the buttons have just shown up, so that
    // one click is dropped unless it's for the picture
    if (e.type === 'pointerdown' && !this.worded && this.page) dropClick(this.page);
    this.stop('skipped');
  };

  // the camera and the clouds at a moment, in seconds
  private pose(t: number) {
    const rig = this.rig!;
    // fast inside the cloud, then slower and slower until it's still
    const left = (1 - Math.min(1, t / SECONDS)) ** 2.7;
    const steep = Math.max(0, STEEP - rig.pitch) * left ** 0.8;
    const high = Math.sin(rig.pitch) * rig.distance + HEIGHT * left;
    rig.away = { yaw: TURN * left, pitch: steep, distance: high / Math.sin(rig.pitch + steep) - rig.distance };
    const u = this.look.uniforms;
    // dark like the loading screen at first, then the daylight comes up
    u.light.value = smooth(0, 0.4, t);
    u.fog.value = 1 - smooth(0.05, 0.85, t);
    u.amount.value = 1 - smooth(1.4, 2.3, t);
    u.band.value.set(this.floor + 330, this.floor + 700);
  }

  // called before every frame while it runs
  step(now: number) {
    if (!this.rig) return;
    if (!this.frames++) this.began = this.last = now;
    const t = (now - this.began) / 1000;
    // the first frames can be rough. after that, a picture that can't keep up just goes to the end
    if (this.frames > 4) this.pace += (Math.min(400, now - this.last) - this.pace) * 0.15;
    this.last = now;
    if (this.pace > 85) { this.stop('slow'); return; }
    if (this.rig.view !== 'orbit') { this.stop('skipped'); return; }
    if (t >= SECONDS) { this.stop('done'); return; }
    this.pose(t);
    if (!this.worded && t >= WORDS_AT) { this.worded = true; this.onWords?.(); }
  }

  // ends it from anywhere and cleans up. safe to call twice
  stop(why: Stop) {
    const { rig, page } = this;
    if (!rig) return;
    this.rig = null;
    clearTimeout(this.limit);
    for (const e of SKIP_ON) page?.removeEventListener(e, this.skip, { capture: true });
    rig.away = null;
    // still up in the clouds there's nothing to see on the way, lower down the camera glides the rest
    try {
      if (why !== 'broken' && this.look.uniforms.amount.value > 0.4 && rig.view === 'orbit') rig.snap();
    } finally {
      // whatever went wrong, the clouds go and the start screen comes in
      this.dispose();
      this.onOver?.(why);
    }
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.look.dispose();
  }
}

// swallows the click that belongs to the finger or button that's down right now, and nothing after it
function dropClick(page: EventTarget) {
  const drop = (e: Event) => { if (!(e.target instanceof HTMLCanvasElement)) { e.preventDefault(); e.stopPropagation(); } };
  const over = () => {
    page.removeEventListener('click', drop, true);
    page.removeEventListener('pointerup', later, true);
    page.removeEventListener('pointercancel', over, true);
  };
  const later = () => { setTimeout(over, 60); };
  page.addEventListener('click', drop, true);
  page.addEventListener('pointerup', later, true);
  page.addEventListener('pointercancel', over, true);
}

// seven flat sheets of cloud stacked up. each pixel's line of sight is followed through all of them, so they slide past each
// other as the camera falls. everything out here is lower than the clouds, so no depth is needed
function cloudLook() {
  return new THREE.ShaderMaterial({
    transparent: true, depthTest: false, depthWrite: false,
    uniforms: {
      noiseMap: shared.noiseMap, sun: { value: SUN }, band: { value: new THREE.Vector2(0, 1) },
      light: { value: 0 }, fog: { value: 1 }, amount: { value: 1 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWay;
      void main() {
        vWay = transpose(mat3(viewMatrix)) * vec3(position.xy / vec2(projectionMatrix[0][0], projectionMatrix[1][1]), -1.0);
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D noiseMap;
      uniform vec3 sun;
      uniform vec2 band;
      uniform float light, fog, amount;
      varying vec3 vWay;
      const vec3 INK = vec3(23.0, 40.0, 31.0) / 255.0;
      float puff(vec2 p) { return texture2D(noiseMap, p / 980.0).b * 0.62 + texture2D(noiseMap, p / 260.0).b * 0.38; }
      void main() {
        vec3 way = normalize(vWay);
        vec3 sum = vec3(0.0);
        float left = 1.0;
        for (int i = 0; i < 7; i++) {
          // the closest sheet first, whichever way this pixel looks
          float k = way.y < 0.0 ? 6.0 - float(i) : float(i);
          float t = (mix(band.x, band.y, k / 6.0) - cameraPosition.y) / way.y;
          if (t <= 0.0) continue;
          vec2 p = cameraPosition.xz + way.xz * t + k * vec2(617.0, 283.0);
          float n = puff(p);
          // thin where the camera goes through it, so no sheet pops
          float a = smoothstep(0.5, 0.66, n) * smoothstep(20.0, 230.0, t) * 0.78;
          // brighter on the side that faces the sun
          float lit = clamp(0.55 + (n - puff(p + sun.xz * 70.0)) * 4.5, 0.0, 1.0);
          sum += left * a * mix(vec3(0.50, 0.58, 0.64), vec3(0.92, 0.90, 0.85), lit);
          left *= 1.0 - a;
        }
        // the thick part around the camera, it tears open in patches
        // looked at closer and closer on the way down, so it rushes outward
        vec2 rush = way.xz / (abs(way.y) + 0.5) * (0.16 + 0.34 * fog);
        float thick = texture2D(noiseMap, rush).b * 0.65 + texture2D(noiseMap, rush * 3.7 + 0.3).b * 0.35;
        float f = smoothstep(0.0, 0.3, fog * 1.25 - smoothstep(0.28, 0.72, thick) * 0.9);
        vec3 color = mix(sum, mix(vec3(0.48, 0.56, 0.60), vec3(0.88, 0.88, 0.85), smoothstep(0.3, 0.7, thick)), f);
        float cover = mix(1.0 - left, 1.0, f);
        gl_FragColor = vec4(mix(INK, color / max(cover, 0.001), light), cover * amount);
      }`,
  });
}
