import * as THREE from 'three';
import { mood } from './light.ts';
import { SUN, shared } from './shared.ts';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

// the finishing pass. the scene gets drawn into a picture that can hold brighter than white, then: soft dark where things touch,
// a glow around what's really bright, and the film look at the very end
const MIPS = 5;
const VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const pass = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>, more: THREE.ShaderMaterialParameters = {}) =>
  new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, ...more });

export class Post {
  readonly target: THREE.WebGLRenderTarget;
  // true when the rays' picture is new and still has to be wiped
  private dark = true;
  // what the camera saw one frame ago, for motion blur. still turns it off
  private readonly before = new THREE.Matrix4(); private readonly stood = new THREE.Vector3(1e9, 0, 0); still = false;
  // how much the scene itself took to draw, the passes after it would overwrite that
  drawn = { calls: 0, triangles: 0 };
  private readonly touch: THREE.WebGLRenderTarget;
  private readonly calm: THREE.WebGLRenderTarget;
  private readonly glow: THREE.WebGLRenderTarget[] = [];
  private readonly beams: THREE.WebGLRenderTarget;
  private readonly rays: THREE.ShaderMaterial;
  private readonly quad = new FullScreenQuad();
  private readonly lens = { value: new THREE.Vector4() };
  private readonly ao: THREE.ShaderMaterial;
  private readonly blur: THREE.ShaderMaterial;
  private readonly down: THREE.ShaderMaterial;
  private readonly up: THREE.ShaderMaterial;
  private readonly finish: THREE.ShaderMaterial;

  constructor() {
    // three numbers packed into 32 bits. still brighter than white, but half the size of the usual kind, and moving this picture
    // around is what costs the most on a laptop
    const packed = { type: THREE.UnsignedInt101111Type, format: THREE.RGBFormat } as const;
    this.target = new THREE.WebGLRenderTarget(4, 4, { ...packed, samples: 4 });
    this.target.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
    this.touch = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, format: THREE.RGFormat, depthBuffer: false });
    this.calm = this.touch.clone();
    for (let i = 0; i < MIPS; i++) this.glow.push(new THREE.WebGLRenderTarget(4, 4, { ...packed, depthBuffer: false }));

    this.beams = new THREE.WebGLRenderTarget(4, 4, { ...packed, depthBuffer: false });

    // sun rays: from every spot it walks toward the sun on the screen and counts how much open sky it passes. trees and hills
    // in between leave dark lanes, the rest lights up
    this.rays = pass(/* glsl */ `
      varying vec2 vUv; uniform highp sampler2D depth; uniform vec2 sunAt; uniform float power;
      void main() {
        vec2 step_ = (sunAt - vUv) / 36.0;
        float jump = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))));
        vec2 at = vUv + step_ * jump;
        float sum = 0.0, fade = 1.0, all = 0.0;
        for (int i = 0; i < 36; i++) {
          vec2 in_ = step(vec2(0.0), at) * step(at, vec2(1.0));
          // past the edge of the screen nobody knows, so half of it counts as open
          sum += fade * mix(0.5, step(0.99999, textureLod(depth, at, 0.0).r), in_.x * in_.y);
          all += fade; fade *= 0.965; at += step_;
        }
        vec2 o = (vUv - sunAt) * vec2(1.6, 1.0);
        gl_FragColor = vec4(vec3(pow(sum / all, 1.5) * power * exp(-dot(o, o) * 1.6)), 1.0);
      }`, { depth: { value: this.target.depthTexture }, sunAt: { value: new THREE.Vector2() }, power: { value: 0 } });

    // how closed in each spot is: looks at twelve neighbours and counts the ones that stand up in front of the surface
    this.ao = pass(/* glsl */ `
      varying vec2 vUv;
      uniform highp sampler2D depth; uniform vec4 lens; // half the view's width and height at one metre, near, far
      float far(vec2 uv) { float d = textureLod(depth, uv, 0.0).r; return lens.z * lens.w / (lens.w - (lens.w - lens.z) * d); }
      vec3 spot(vec2 uv) { float z = far(uv); return vec3((uv * 2.0 - 1.0) * lens.xy * z, -z); }
      void main() {
        vec3 p = spot(vUv);
        float z = -p.z;
        // capped, the small floats in this picture run out at 65 km and the sea goes on for 90
        if (z > 620.0) { gl_FragColor = vec4(1.0, min(z, 5000.0), 0.0, 1.0); return; }
        vec2 px = 1.0 / vec2(textureSize(depth, 0));
        // the flatter side of each neighbour pair, so edges don't bend the surface
        vec3 l = p - spot(vUv - vec2(px.x, 0.0)), r = spot(vUv + vec2(px.x, 0.0)) - p;
        vec3 b = p - spot(vUv - vec2(0.0, px.y)), t = spot(vUv + vec2(0.0, px.y)) - p;
        vec3 n = normalize(cross(abs(l.z) < abs(r.z) ? l : r, abs(b.z) < abs(t.z) ? b : t));
        // reaches further for far things, or a tree across the fairway would get none
        float reach = clamp(z * 0.055, 0.12, 7.0);
        vec2 wide = min(reach / (z * lens.xy * 2.0), vec2(0.12));
        float turn = 6.2832 * fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))));
        float shut = 0.0;
        for (int i = 0; i < 12; i++) {
          float a = turn + float(i) * 2.39996, k = sqrt((float(i) + 0.5) / 12.0);
          vec3 v = spot(vUv + vec2(cos(a), sin(a)) * k * wide) - p;
          float d = length(v) + 1e-4;
          shut += max(dot(v, n) / d - 0.12 - z * 0.0002, 0.0) * max(1.0 - d * d / (reach * reach * 2.0), 0.0);
        }
        float open = clamp(1.0 - shut / 12.0 * 2.1, 0.0, 1.0);
        gl_FragColor = vec4(mix(open, 1.0, smoothstep(260.0, 600.0, z)), z, 0.0, 1.0);
      }`, { depth: { value: this.target.depthTexture }, lens: this.lens });

    // smooths the grain out, but never across an edge
    this.blur = pass(/* glsl */ `
      varying vec2 vUv; uniform sampler2D map;
      void main() {
        vec2 px = 1.0 / vec2(textureSize(map, 0)), here = texture2D(map, vUv).rg;
        float sum = 0.0, all = 0.0;
        for (int j = -2; j < 2; j++) for (int i = -2; i < 2; i++) {
          vec2 s = textureLod(map, vUv + (vec2(i, j) + 0.5) * px, 0.0).rg;
          float w = exp(-abs(s.g - here.g) / (0.02 * here.g + 0.02));
          sum += s.r * w; all += w;
        }
        gl_FragColor = vec4(sum / max(all, 1e-4), here.g, 0.0, 1.0);
      }`, { map: { value: this.touch.texture } });

    // the glow: shrink the bright parts a few times, then add them back up from the smallest
    this.down = pass(/* glsl */ `
      varying vec2 vUv; uniform sampler2D map; uniform float first;
      void main() {
        vec2 px = 1.0 / vec2(textureSize(map, 0));
        vec3 c = vec3(0.0);
        for (int j = -1; j < 2; j += 2) for (int i = -1; i < 2; i += 2) {
          vec3 s = min(textureLod(map, vUv + vec2(i, j) * px, 0.0).rgb, vec3(14.0));
          // only what's brighter than sunlit sand
          if (first > 0.5) { float l = max(s.r, max(s.g, s.b)); s *= smoothstep(1.9, 4.5, l) / (1.0 + l * 0.12); }
          c += s;
        }
        gl_FragColor = vec4(c * 0.25, 1.0);
      }`, { map: { value: null }, first: { value: 0 } });
    this.up = pass(/* glsl */ `
      varying vec2 vUv; uniform sampler2D map;
      void main() {
        vec2 px = 1.0 / vec2(textureSize(map, 0));
        vec3 c = textureLod(map, vUv, 0.0).rgb * 4.0;
        for (int j = -1; j < 2; j++) for (int i = -1; i < 2; i++) if (i != 0 || j != 0)
          c += textureLod(map, vUv + vec2(i, j) * px, 0.0).rgb * (i == 0 || j == 0 ? 2.0 : 1.0);
        gl_FragColor = vec4(c / 16.0, 1.0);
      }`, { map: { value: null } }, { blending: THREE.AdditiveBlending, transparent: true });

    this.finish = pass(/* glsl */ `
      varying vec2 vUv; uniform sampler2D map, touch, glow, beams;
      uniform vec3 sunColor, darks, brights; uniform float vivid, shutter; uniform mat4 was; uniform highp sampler2D depth;
      void main() {
        vec3 c = max(texture2D(map, vUv).rgb, 0.0);
        if (shutter > 0.0) {
          // where this spot was one frame ago, and a smear along the way from there
          vec4 q = was * vec4(vec3(vUv, textureLod(depth, vUv, 0.0).r) * 2.0 - 1.0, 1.0);
          vec2 way = q.w > 0.0 ? (vUv - (q.xy / q.w * 0.5 + 0.5)) * shutter : vec2(0.0); float far_ = length(way);
          way *= min(1.0, 0.05 / max(far_, 1e-5));
          if (far_ > 0.0015) { float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); c = vec3(0.0); for (int i = 0; i < 8; i++) c += min(texture2D(map, vUv + way * ((float(i) + j) / 8.0 - 0.5)).rgb, vec3(20.0)); c /= 8.0; }
        }
        float open = texture2D(touch, vUv).r;
        // closed in spots keep a little color, pure grey dirt looks painted on
        c *= mix(vec3(open), vec3(1.0), (1.0 - open) * vec3(0.10, 0.14, 0.06));
        c += texture2D(glow, vUv).rgb * 0.10;
        // four soft looks hide the grain the rays are made with
        vec2 px = 1.0 / vec2(textureSize(beams, 0));
        float beam = 0.25 * (texture2D(beams, vUv + px * vec2(-1.0, -0.4)).r + texture2D(beams, vUv + px * vec2(0.4, -1.0)).r + texture2D(beams, vUv + px * vec2(1.0, 0.4)).r + texture2D(beams, vUv + px * vec2(-0.4, 1.0)).r);
        c += sunColor / max(sunColor.r, 0.01) * beam;
        // corners a touch darker
        vec2 o = vUv - 0.5;
        c *= 1.0 - 0.24 * smoothstep(0.18, 0.62, dot(o, o));
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        // cool in the dark parts, warm in the bright ones, the way film does it
        vec3 t = gl_FragColor.rgb;
        float l = dot(t, vec3(0.2126, 0.7152, 0.0722));
        t = max(mix(vec3(l), t, vivid), 0.0) * mix(darks, brights, smoothstep(0.02, 0.55, l));
        gl_FragColor.rgb = t;
        #include <colorspace_fragment>
        gl_FragColor.rgb = mix(gl_FragColor.rgb, gl_FragColor.rgb * gl_FragColor.rgb * (3.0 - 2.0 * gl_FragColor.rgb), 0.10);
        // half a step of noise, or the sky shows bands
        gl_FragColor.rgb += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
      }`, { map: { value: this.target.texture }, touch: { value: this.calm.texture }, glow: { value: this.glow[0].texture }, beams: { value: this.beams.texture }, sunColor: shared.sunColor,
      vivid: { value: 1 }, shutter: { value: 0 }, was: { value: new THREE.Matrix4() }, depth: { value: this.target.depthTexture }, darks: { value: new THREE.Vector3() }, brights: { value: new THREE.Vector3() } });
  }

  // same size as the canvas, the helpers are smaller. samples is how many times each pixel's edges get checked
  setSize(w: number, h: number, samples = 4) {
    if (this.target.width === w && this.target.height === h && this.target.samples === samples) return;
    if (this.target.samples !== samples) { this.target.dispose(); this.target.samples = samples; }
    this.target.setSize(w, h);
    const small = (k: number) => [Math.max(1, Math.round(w / k)), Math.max(1, Math.round(h / k))] as const;
    this.touch.setSize(...small(2));
    this.calm.setSize(...small(2));
    this.beams.setSize(...small(4));
    this.dark = true;
    this.glow.forEach((g, i) => g.setSize(...small(2 ** (i + 1))));
  }

  // gives the memory back when the level doesn't use it
  rest() { this.setSize(4, 4); }

  private run(renderer: THREE.WebGLRenderer, material: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null) {
    this.quad.material = material;
    renderer.setRenderTarget(to);
    this.quad.render(renderer);
  }

  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    renderer.setRenderTarget(this.target);
    renderer.render(scene, camera);
    this.drawn = { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
    const tall = Math.tan((camera.fov * Math.PI) / 360) / camera.zoom;
    this.lens.value.set(tall * camera.aspect, tall, camera.near, camera.far);
    this.run(renderer, this.ao, this.touch);
    this.run(renderer, this.blur, this.calm);
    const { down, up, glow } = this;
    glow.forEach((g, i) => {
      down.uniforms.map.value = i ? glow[i - 1].texture : this.target.texture;
      down.uniforms.first.value = i ? 0 : 1;
      this.run(renderer, down, g);
    });
    const auto = renderer.autoClear;
    renderer.autoClear = false;
    for (let i = MIPS - 1; i > 0; i--) { up.uniforms.map.value = glow[i].texture; this.run(renderer, up, glow[i - 1]); }
    renderer.autoClear = auto;
    // the rays only show when the sun is in front of you, and ease off as it leaves the screen
    const way = camera.getWorldDirection(new THREE.Vector3()).dot(SUN), at = camera.position.clone().addScaledVector(SUN, 5000).project(camera);
    const off = Math.max(Math.abs(at.x), Math.abs(at.y));
    this.rays.uniforms.sunAt.value.set(at.x * 0.5 + 0.5, at.y * 0.5 + 0.5);
    const power = way > 0 ? mood.rays * (1 - THREE.MathUtils.smoothstep(off, 1.1, 2.4)) : 0;
    // one last empty round when the sun leaves, then nothing until it's back
    if (power > 0 || this.rays.uniforms.power.value > 0 || this.dark) {
      this.rays.uniforms.power.value = power;
      this.run(renderer, this.rays, this.beams);
      this.dark = false;
    }
    const look = this.finish.uniforms;
    // a jump to another view has no smear, and neither does a still camera
    const now = camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse), stepped = this.stood.distanceTo(camera.position);
    look.shutter.value = this.still || stepped > 25 ? 0 : 0.5;
    look.was.value.copy(this.before).multiply(now.clone().invert());
    this.before.copy(now); this.stood.copy(camera.position);
    look.vivid.value = mood.vivid;
    look.darks.value.set(...mood.darks);
    look.brights.value.set(...mood.brights);
    this.run(renderer, this.finish, null);
  }

  dispose() {
    for (const t of [this.target, this.touch, this.calm, this.beams, ...this.glow]) t.dispose();
    this.target.depthTexture?.dispose();
    for (const m of [this.rays, this.ao, this.blur, this.down, this.up, this.finish]) m.dispose();
    this.quad.dispose();
  }
}
