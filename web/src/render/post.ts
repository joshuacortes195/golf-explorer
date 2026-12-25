import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

// the finishing pass. the scene gets drawn into a picture that can hold brighter than white, then: soft dark where things touch,
// a glow around what's really bright, and the film look at the very end
const MIPS = 5;
const VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const pass = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>, more: THREE.ShaderMaterialParameters = {}) =>
  new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, ...more });

export class Post {
  readonly target: THREE.WebGLRenderTarget;
  // how much the scene itself took to draw, the passes after it would overwrite that
  drawn = { calls: 0, triangles: 0 };
  private readonly touch: THREE.WebGLRenderTarget;
  private readonly calm: THREE.WebGLRenderTarget;
  private readonly glow: THREE.WebGLRenderTarget[] = [];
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

    // how closed in each spot is: looks at twelve neighbours and counts the ones that stand up in front of the surface
    this.ao = pass(/* glsl */ `
      varying vec2 vUv;
      uniform highp sampler2D depth; uniform vec4 lens; // half the view's width and height at one metre, near, far
      float far(vec2 uv) { float d = textureLod(depth, uv, 0.0).r; return lens.z * lens.w / (lens.w - (lens.w - lens.z) * d); }
      vec3 spot(vec2 uv) { float z = far(uv); return vec3((uv * 2.0 - 1.0) * lens.xy * z, -z); }
      void main() {
        vec3 p = spot(vUv);
        float z = -p.z;
        if (z > 620.0) { gl_FragColor = vec4(1.0, z, 0.0, 1.0); return; }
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
      varying vec2 vUv; uniform sampler2D map, touch, glow;
      void main() {
        vec3 c = max(texture2D(map, vUv).rgb, 0.0);
        float open = texture2D(touch, vUv).r;
        // closed in spots keep a little color, pure grey dirt looks painted on
        c *= mix(vec3(open), vec3(1.0), (1.0 - open) * vec3(0.10, 0.14, 0.06));
        c += texture2D(glow, vUv).rgb * 0.10;
        // corners a touch darker
        vec2 o = vUv - 0.5;
        c *= 1.0 - 0.24 * smoothstep(0.18, 0.62, dot(o, o));
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        // a bit more contrast, a bit less neon in the greens
        vec3 t = gl_FragColor.rgb;
        t = mix(vec3(dot(t, vec3(0.2126, 0.7152, 0.0722))), t, 0.93);
        gl_FragColor.rgb = t;
        #include <colorspace_fragment>
        gl_FragColor.rgb = mix(gl_FragColor.rgb, gl_FragColor.rgb * gl_FragColor.rgb * (3.0 - 2.0 * gl_FragColor.rgb), 0.10);
        // half a step of noise, or the sky shows bands
        gl_FragColor.rgb += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
      }`, { map: { value: this.target.texture }, touch: { value: this.calm.texture }, glow: { value: this.glow[0].texture } });
  }

  // same size as the canvas, the helpers are smaller. samples is how many times each pixel's edges get checked
  setSize(w: number, h: number, samples = 4) {
    if (this.target.width === w && this.target.height === h && this.target.samples === samples) return;
    if (this.target.samples !== samples) { this.target.dispose(); this.target.samples = samples; }
    this.target.setSize(w, h);
    const small = (k: number) => [Math.max(1, Math.round(w / k)), Math.max(1, Math.round(h / k))] as const;
    this.touch.setSize(...small(2));
    this.calm.setSize(...small(2));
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
    this.run(renderer, this.finish, null);
  }

  dispose() {
    for (const t of [this.target, this.touch, this.calm, ...this.glow]) t.dispose();
    this.target.depthTexture?.dispose();
    for (const m of [this.ao, this.blur, this.down, this.up, this.finish]) m.dispose();
    this.quad.dispose();
  }
}
