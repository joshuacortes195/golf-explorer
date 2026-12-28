import * as THREE from 'three';
import type { Land } from '../course/land.ts';
import { HASH_GLSL, HEIGHT_GLSL, LIGHT_GLSL, ROUGH_GLSL, retire, shared } from './shared.ts';

// every piece of ground is the same 32 x 32 square, stretched. near the camera a square is 32 m wide (one step per metre of
// the height grid), each ring further out doubles it, out to 8 km
const QUADS = 32;
const ROOT = 8192;
// a square splits in four when the camera is closer than this many of its own widths. it has to be over 2.83 for the edges of
// neighbours to line up
const SPLIT = 3;
const MAX_PIECES = 900;

// ground height for things outside the course box too, the same steps as groundAt in shared.ts
export function groundY(land: Land, x: number, z: number): number {
  const h = land.height(x, z);
  const out = Math.hypot(Math.max(0, Math.abs(x) - land.halfX), Math.max(0, Math.abs(z) - land.halfZ));
  if (out === 0 || land.farMap) return h;
  const hills = shared.heightInfo.value.w + 7 * Math.sin(x / 171 + 1.3) * Math.cos(z / 213) + 4 * Math.sin(x / 83 - z / 97);
  const t = Math.min(1, out / 900);
  return h + (hills - h) * t * t * (3 - 2 * t);
}

export class Terrain {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  private readonly spots: THREE.InstancedBufferAttribute;
  private readonly geometry: THREE.InstancedBufferGeometry;

  private readonly leaf: number;
  private readonly box = new THREE.Box3();
  private readonly frustum = new THREE.Frustum();
  private readonly matrix = new THREE.Matrix4();
  private count = 0;
  // lowest and highest ground anywhere, for telling which squares are in sight
  private range: [number, number] = [0, 0];

  constructor(land: Land, error: THREE.Texture | null) {
    this.leaf = QUADS * land.cell;

    let lo = Infinity, hi = -Infinity;
    for (let j = 0; j < land.rows; j++) for (let i = 0; i < land.cols; i++) {
      const h = land.heights[j * land.cols + i];
      if (h < lo) lo = h;
      if (h > hi) hi = h;
    }
    this.range = [lo - 20, hi + 20];

    // the shared square, corners 0 to 1
    this.geometry = new THREE.InstancedBufferGeometry();
    const at: number[] = [], index: number[] = [];
    for (let j = 0; j <= QUADS; j++) for (let i = 0; i <= QUADS; i++) at.push(i, 0, j);
    for (let j = 0; j < QUADS; j++) for (let i = 0; i < QUADS; i++) {
      const a = j * (QUADS + 1) + i, b = a + 1, c = a + QUADS + 1, d = c + 1;
      // the diagonal flips every other square, so hills don't get combed one way
      if ((i + j) % 2) index.push(a, c, b, b, c, d);
      else index.push(a, c, d, a, d, b);
    }
    this.geometry.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
    this.geometry.setIndex(index);
    this.spots = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PIECES * 3), 3);
    this.spots.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('spot', this.spots);

    this.material = groundMaterial(error, land.course.info.error?.scale ?? 0);
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    // after the trees, so ground hidden behind them costs nothing
    this.mesh.renderOrder = 1;
  }

  // picks which squares to draw for this camera
  update(camera: THREE.PerspectiveCamera, ground: number) {
    this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.matrix);
    const up = Math.max(0, camera.position.y - ground);
    (this.material.uniforms.eye.value as THREE.Vector3).set(camera.position.x, up, camera.position.z);
    this.count = 0;
    this.split(-ROOT / 2, -ROOT / 2, ROOT, camera.position, up);
    this.spots.needsUpdate = true;
    this.geometry.instanceCount = this.count;
  }

  // draws a square whole or goes into its four quarters, nearest quarter first so hidden ground behind it gets skipped by the gpu
  private split(x: number, z: number, size: number, eye: THREE.Vector3, up: number) {
    this.box.min.set(x, this.range[0], z);
    this.box.max.set(x + size, this.range[1], z + size);
    if (!this.frustum.intersectsBox(this.box)) return;
    const dx = Math.max(x - eye.x, 0, eye.x - x - size), dz = Math.max(z - eye.z, 0, eye.z - z - size);
    if (size > this.leaf && Math.hypot(dx, dz, up) < SPLIT * size) {
      const h = size / 2;
      const nx = eye.x > x + h ? 1 : 0, nz = eye.z > z + h ? 1 : 0;
      this.split(x + nx * h, z + nz * h, h, eye, up);
      this.split(x + (1 - nx) * h, z + nz * h, h, eye, up);
      this.split(x + nx * h, z + (1 - nz) * h, h, eye, up);
      this.split(x + (1 - nx) * h, z + (1 - nz) * h, h, eye, up);
      return;
    }
    if (this.count < MAX_PIECES) this.spots.setXYZ(this.count++, x, z, size);
  }

  get pieces() { return this.count; }

  dispose() {
    this.geometry.dispose();
    retire(this.material);
  }
}

// the ground's look: what grows where, mowing stripes, sand, water, light, shadow and haze
function groundMaterial(error: THREE.Texture | null, errorScale: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...shared,
      eye: { value: new THREE.Vector3() },
      errorMap: { value: error },
      errorScale: { value: errorScale * 255 },
      errorTop: { value: 0.4 },
      showError: { value: 0 },
      // the landing ellipse: middle x z and which way it points, half its length and width, and how strong it shows
      zone: { value: new THREE.Vector4() },
      zoneSize: { value: new THREE.Vector2(1, 1) },
      zoneOn: { value: 0 },
    },
    vertexShader: /* glsl */ `
      attribute vec3 spot; // corner x, corner z, width
      uniform vec3 eye;
      varying vec3 vAt;
      ${HEIGHT_GLSL}
      void main() {
        float cell = spot.z / ${QUADS}.0;
        vec2 p = spot.xy + position.xz * cell;
        // near the far end of its ring a square slides every second corner onto its neighbour, which turns it into the next
        // coarser square before the swap. no pops and no cracks
        float d = length(vec3(eye.x - p.x, eye.y, eye.z - p.y));
        float k = clamp((d / spot.z - ${(SPLIT * 1.45).toFixed(3)}) / ${(SPLIT * 0.5).toFixed(3)}, 0.0, 1.0);
        p -= mod(position.xz, 2.0) * cell * k;
        vAt = vec3(p.x, groundAt(p), p.y);
        gl_Position = projectionMatrix * viewMatrix * vec4(vAt, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      varying vec3 vAt;
      uniform sampler2D slopeMap, coverA, coverB, bladeMap, shadeMap, errorMap, farLand, farSlope, farShade;
      uniform mediump sampler2DArray photoMap; uniform float photoOn;
      uniform vec2 aroundHalf;
      uniform float seaY;
      uniform vec4 farInfo;
      uniform vec4 thinA[4], thinB[4];
      uniform samplerCube skyMap;
      uniform highp sampler2DShadow nearShadow;
      uniform mat4 nearMatrix;
      uniform float nearOn, time, errorScale, errorTop, showError, zoneOn;
      uniform vec4 zone;
      uniform vec2 zoneSize;
      ${LIGHT_GLSL}
      ${ROUGH_GLSL}
      ${HASH_GLSL}

      // turns a soft weight into a clean edge that stays about one pixel wide however close you get
      float edge(float w, float soft) {
        float f = max(fwidth(w) * 0.8, soft);
        return smoothstep(0.5 - f, 0.5 + f, w);
      }
      // the sun left after the trees, sharp near the camera and from the baked map further out
      float sunAt(vec3 p, vec4 shade) {
        float baked = 1.0 - shade.r;
        if (nearOn < 0.5) return baked;
        vec3 s = (nearMatrix * vec4(p, 1.0)).xyz;
        vec2 far = abs(s.xy - 0.5) * 2.0;
        float inside = 1.0 - smoothstep(0.8, 0.98, max(far.x, far.y));
        if (inside <= 0.0) return baked;
        // four soft taps around the point
        float t = 1.0 / 2048.0, sum = 0.0;
        float z = s.z - 0.0012;
        sum += texture(nearShadow, vec3(s.xy + t * vec2(-0.6, -1.4), z));
        sum += texture(nearShadow, vec3(s.xy + t * vec2(1.4, -0.6), z));
        sum += texture(nearShadow, vec3(s.xy + t * vec2(0.6, 1.4), z));
        sum += texture(nearShadow, vec3(s.xy + t * vec2(-1.4, 0.6), z));
        return mix(baked, sum * 0.25, inside);
      }
      // how much sun a thin rod lets through: finds how close the line toward the sun passes to it. always at least a pixel
      // wide and lighter instead when it's thinner than that, so it never breaks up into dashes
      float rodLight(vec3 p, vec4 a, vec4 b, float pixel) {
        vec3 d = b.xyz - a.xyz, w = p - a.xyz;
        float along = dot(sunDir, d), e = dot(d, d), c = dot(sunDir, w), f = dot(d, w);
        float t = clamp((f - c * along) / max(e - along * along, 1e-6), 0.0, 1.0);
        float s = t * along - c;
        if (s < 0.0) return 1.0;
        float r = mix(a.w, b.w, t), off = length(w + sunDir * s - d * t);
        // the sun isn't a point, so shadows get softer the further they fall
        float soft = pixel + s * 0.006;
        float wide = max(r, soft * 0.7);
        return 1.0 - (1.0 - smoothstep(wide - soft * 0.6, wide + soft * 0.6, off)) * min(1.0, r / wide);
      }
      // how tall the trees are at a point, for the reflections in the water. wide looks up an average over that many metres
      float canopyAt(vec2 p, float wide) { return textureLod(shadeMap, p / halfSize * 0.5 + 0.5, log2(max(wide, 1.0)) + 0.5).b * 40.0; }

      void main() {
        vec2 p = vAt.xz;
        float dist = distance(vAt, cameraPosition);
        vec2 uv = p / halfSize * 0.5 + 0.5;
        vec2 past = max(abs(p) - halfSize, 0.0);
        float beyond = smoothstep(0.0, 6.0, max(past.x, past.y));

        // grass detail at three sizes, the small ones fade out before they'd turn to shimmer
        float close = 1.0 - smoothstep(15.0, 70.0, dist);
        // the smallest one is only looked up where it shows, far ground gets its average. saves a good part of the frame
        vec2 dx = dFdx(p) / 1.7, dy = dFdy(p) / 1.7;
        vec4 fine = vec4(0.5);
        float lift = 0.0, lift2 = 0.0;
        if (close > 0.0) {
          vec2 q = p / 1.7;
          fine = mix(fine, textureGrad(noiseMap, q, dx, dy), min(close * 4.0, 1.0));
          lift = textureGrad(noiseMap, q + vec2(1.0 / 256.0, 0.0), dx, dy).g - fine.g;
          lift2 = textureGrad(noiseMap, q + vec2(0.0, 1.0 / 256.0), dx, dy).g - fine.g;
        }
        // single blades for the last few steps, two layers turned against each other so the tile never shows
        float tight = 1.0 - smoothstep(7.0, 34.0, dist);
        float blade = 0.5;
        vec2 comb = vec2(0.0);
        vec2 bx = dFdx(p) / 0.62, by = dFdy(p) / 0.62;
        if (tight > 0.0) {
          vec2 q = p / 0.62;
          float one = textureGrad(bladeMap, q, bx, by).r;
          vec2 q2 = mat2(0.8, 0.6, -0.6, 0.8) * p / 1.31 + 0.4;
          blade = one * 0.62 + textureGrad(bladeMap, q2, bx * 0.47, by * 0.47).r * 0.38;
          comb = (vec2(textureGrad(bladeMap, q + vec2(1.5 / 512.0, 0.0), bx, by).r, textureGrad(bladeMap, q + vec2(0.0, 1.5 / 512.0), bx, by).r) - one) * tight;
        }
        vec4 mid = texture2D(noiseMap, p / 11.0 + 0.3);
        vec4 big = texture2D(noiseMap, p / 83.0 + 0.6);
        float nearby = 1.0 - smoothstep(60.0, 260.0, dist);

        // edges wander a little, so they look mown and dug, not cut with a ruler
        vec4 slow = texture2D(noiseMap, p / 47.0 + 0.1);
        vec2 wobble = ((vec2(slow.b, big.b) - 0.5) * 0.8 + (fine.gr - 0.5) * 0.14 * close) / (halfSize * 2.0);
        vec4 a = texture2D(coverA, uv + wobble) * (1.0 - beyond);
        vec4 b = texture2D(coverB, uv + wobble) * (1.0 - beyond);
        vec4 shade = mix(texture2D(shadeMap, uv), texture2D(farShade, p / aroundHalf * 0.5 + 0.5) * step(max(abs(p.x) - aroundHalf.x, abs(p.y) - aroundHalf.y), 0.0), beyond);
        vec4 packedSlope = texture2D(slopeMap, clamp(uv, 0.0, 1.0));
        vec2 s = (packedSlope.rg - 0.502) * 2.0;
        if (beyond > 0.0) s = mix(s, (texture2D(farSlope, p / (farInfo.xy * farInfo.z) + 0.5).rg - 0.502) * 2.0 * farInfo.w, beyond);
        s = sign(s) * s * s * 2.0;
        // how far over the sea this is. the last bit of ground dives under the water, that dive isn't a real slope
        float up = vAt.y - seaY;
        s *= smoothstep(0.4, 1.4, up);
        float steep = length(s);
        // the soft dark spots under trees would smear all the way down a cliff
        shade.rg *= 1.0 - 0.65 * smoothstep(0.7, 1.4, steep);

        float fairway = edge(a.r + a.g * 0.9 + b.g * 0.8, 0.12);
        float collar = edge(a.g * 1.45, 0.10);
        float green = edge(a.g, 0.05);
        float sand = edge(a.b + (fine.g - 0.5) * 0.12, 0.04);
        // the map's sea runs a few metres up a cliff in places, and no pond lies on a steep bank
        float water = edge(a.a, 0.03) * smoothstep(0.5, 1.0, up) * (1.0 - smoothstep(0.22, 0.45, steep));
        float path = edge(b.r * 1.15, 0.08);
        float tee = edge(b.g, 0.06);
        float wild = max(edge(b.b, 0.25), beyond);

        // rough, then the shorter cuts on top of it
        vec3 rough = roughColor(p) * mix(1.0, 0.62 + 0.76 * fine.g, close) * (0.82 + 0.36 * mid.g);
        vec3 floor_ = mix(vec3(0.040, 0.046, 0.016), vec3(0.074, 0.060, 0.032), smoothstep(0.35, 0.7, mid.b)) * (0.7 + 0.6 * fine.g);
        rough = mix(rough, floor_, wild * smoothstep(0.02, 0.35, shade.g) * 0.85);
        // past the course it's fields and far woods
        float field = beyond > 0.0 ? smoothstep(0.42, 0.6, textureLod(noiseMap, p / 900.0, 0.0).b) : 0.0;
        // the country look creeps in from 150 m inside the edge wherever it isn't golf, so there's no line where the map ends
        vec2 inner = abs(p) - halfSize;
        float rim = max(inner.x, inner.y);
        float outside = max(beyond, max(wild * smoothstep(-190.0, -20.0, rim), smoothstep(-30.0, 6.0, rim) * (1.0 - max(fairway, collar))));
        vec3 country = mix(rough, mix(vec3(0.030, 0.056, 0.014), vec3(0.092, 0.106, 0.034), field), 0.7);
        if (farInfo.w > 0.5 && outside > 0.0) {
          // the real land around: dry grass, tree cover, and towns as a speckle of roofs, streets and gardens
          vec4 land = texture2D(farLand, p / (farInfo.xy * farInfo.z) + 0.5);
          country = mix(vec3(0.072, 0.092, 0.026), vec3(0.150, 0.128, 0.058), smoothstep(0.3, 0.7, big.b * 0.5 + slow.b * 0.5));
          country = mix(country, vec3(0.026, 0.046, 0.013) * (0.7 + 0.6 * mid.g), land.r);
          vec2 lot = p / vec2(21.0, 27.0);
          float roof = hash12(floor(lot)), street = smoothstep(0.86, 0.92, max(fract(lot.x), fract(lot.y)));
          vec3 town = mix(vec3(0.060, 0.082, 0.028), mix(vec3(0.21, 0.13, 0.09), vec3(0.22, 0.21, 0.19), roof), step(0.45, roof) * 0.75);
          town = mix(mix(town, vec3(0.13, 0.13, 0.125), street), vec3(0.120, 0.112, 0.082), smoothstep(250.0, 1500.0, dist));
          country = mix(country, town, land.g);
          country = mix(country, vec3(0.020, 0.045, 0.045), land.b * smoothstep(6.0, 12.0, up));
        }
        if (photoOn > 0.5) {
          // the real colors of this spot from the photo, with my own grass and dirt detail on top. it runs out 950 m past the course
          vec2 wide = p / aroundHalf * 0.5 + 0.5;
          vec3 seen = texture(photoMap, vec3(wide, 1.0)).rgb;
          if (beyond < 1.0) seen = mix(texture(photoMap, vec3(uv, 0.0)).rgb, seen, beyond);
          float grey = dot(seen, vec3(0.3, 0.6, 0.1));
          seen = max(mix(vec3(grey), seen, 1.12), 0.0) * vec3(0.90, 0.92, 0.80);
          vec2 last = abs(wide - 0.5) * 2.0;
          float known = 1.0 - smoothstep(0.86, 0.98, max(last.x, last.y));
          vec3 detailed = seen * (0.80 + 0.40 * mid.g) * mix(1.0, 0.66 + 0.68 * fine.g, close);
          rough = mix(rough, detailed, 0.80 * known);
          country = mix(country, detailed, known);
        }
        rough = mix(rough, country, outside);
        // grass doesn't hold on a cliff. bare sandstone in rough layers, and brush where it lies back a little
        float open_ = max(wild, outside);
        float bare = smoothstep(0.72, 1.15, steep + (big.b - 0.5) * 0.9 + (mid.g - 0.5) * 0.5) * open_;
        if (bare > 0.0) {
          float layer = texture2D(noiseMap, vec2(vAt.y / 23.0, (p.x + p.y) / 900.0)).b;
          vec3 stone = mix(vec3(0.200, 0.128, 0.074), vec3(0.330, 0.250, 0.160), smoothstep(0.3, 0.7, layer)) * (0.75 + 0.5 * mid.b);
          // looked at from the side, not from above, or every speck smears down the face. two sides, blended by which way it leans
          vec2 lean = s * s / max(dot(s, s), 1e-4);
          vec2 wallA = vec2(p.y, vAt.y * 1.5), wallB = vec2(p.x, vAt.y * 1.5);
          vec4 chunk = mix(texture2D(noiseMap, wallB / 19.0), texture2D(noiseMap, wallA / 19.0), lean.x);
          vec4 grit = mix(texture2D(noiseMap, wallB / 4.7 + 0.3), texture2D(noiseMap, wallA / 4.7 + 0.3), lean.x);
          stone *= (0.55 + 0.9 * chunk.g) * mix(1.0, 0.6 + 0.8 * grit.g, 1.0 - smoothstep(60.0, 420.0, dist));
          // dark cracks where the chunks meet
          stone *= 1.0 - 0.2 * (1.0 - smoothstep(0.0, 0.09, abs(chunk.b - 0.5)));
          rough = mix(rough, stone, bare * 0.9);
        }
        // nothing grows where waves reach, that's bare wet rock
        rough = mix(rough, vec3(0.105, 0.082, 0.058) * (0.6 + 0.8 * mid.g), 1.0 - smoothstep(1.2, 3.2, up + (mid.g - 0.5) * 1.6));
        // the beach: dry sand up to a few metres over the sea, dark and wet along the water
        float beach = (1.0 - smoothstep(2.4, 5.5, up + (slow.b - 0.5) * 4.0)) * open_ * (1.0 - smoothstep(0.35, 0.8, steep));
        if (beach > 0.0) {
          vec3 dry = vec3(0.400, 0.335, 0.235) * (0.86 + 0.28 * mid.g);
          rough = mix(rough, mix(dry * 0.42, dry, smoothstep(0.7, 1.7, up + (mid.g - 0.5) * 0.7)), beach);
        }

        // the stripes: grass leaning away from you looks lighter, so mowing up and down leaves bands
        float lane = smoothstep(0.5 - max(fwidth(b.a), 0.06), 0.5 + max(fwidth(b.a), 0.06), b.a) * 2.0 - 1.0;
        lane *= 1.0 - smoothstep(0.3, 1.0, fwidth(b.a) * 2.0);
        vec3 fair = vec3(0.052, 0.118, 0.018) * (1.0 + 0.13 * lane) * mix(1.0, 0.84 + 0.32 * fine.r, close) * (0.9 + 0.2 * big.b);
        vec3 color = mix(rough, fair, fairway);

        // the ring of slightly longer grass around the green, then the green itself with thin crossed stripes
        color = mix(color, vec3(0.045, 0.108, 0.020) * (0.88 + 0.24 * fine.r), collar);
        float g1 = sin(dot(p, vec2(0.8, 0.6)) * 3.14159 / 1.5), g2 = sin(dot(p, vec2(-0.6, 0.8)) * 3.14159 / 1.5);
        float bands = (smoothstep(-0.25, 0.25, g1) + smoothstep(-0.25, 0.25, g2) - 1.0) * (1.0 - smoothstep(35.0, 130.0, dist));
        vec3 putt = vec3(0.070, 0.152, 0.030) * (1.0 + 0.045 * bands) * (1.0 + (fine.r - 0.5) * 0.10 * close);
        color = mix(color, putt, green);
        color = mix(color, vec3(0.058, 0.130, 0.022) * (1.0 + 0.07 * sign(g1) * nearby) * (0.92 + 0.16 * fine.r), tee);
        // the blades: dark in between, light on top, finer on a green
        float cut = mix(1.0, 0.55, green);
        color *= mix(1.0, mix(0.42, 1.62, blade), tight * cut);
        // some straw and some fresh growth, so a fairway isn't one flat green
        color *= mix(vec3(1.0), mix(vec3(0.90, 0.98, 0.92), vec3(1.16, 1.02, 0.86), smoothstep(0.35, 0.65, slow.b * 0.6 + mid.b * 0.4)), 0.8);

        color = mix(color, turf(color), 1.0 - bare * 0.7);
        // cart path, pale concrete with worn grass at the sides
        color = mix(color, vec3(0.235, 0.215, 0.180) * (0.85 + 0.3 * fine.g), path);

        // small bumps for the grass, bigger soft ones for raked sand
        vec2 bump = vec2(lift, lift2) * close * mix(3.2, 0.7, max(fairway, max(green, tee)));
        bump += comb * 1.5 * mix(1.0, 0.5, green);
        // the lip: turf hangs over the edge of a bunker and throws a thin shadow into it
        float lip = smoothstep(0.42, 0.5, a.b) * (1.0 - smoothstep(0.5, 0.72, a.b));
        float rake = sin((p.x * 0.8 + p.y * 0.6 + mid.g * 2.2) * 34.0);
        vec3 grains = vec3(0.50, 0.42, 0.29) * (0.90 + 0.14 * fine.r + 0.10 * (mid.g - 0.5)) * (1.0 + 0.03 * rake * close);
        color = mix(color, grains, sand);
        color *= 1.0 - 0.45 * lip;
        bump = mix(bump, vec2(lift, lift2) * 1.2 * close + vec2(0.8, 0.6) * rake * 0.05 * close, sand);

        vec3 n = normalize(vec3(-s.x - bump.x, 1.0, -s.y - bump.y));
        float hollow = 1.0 - clamp((packedSlope.b - 0.5) * 1.2, 0.0, 0.45) * (1.0 - beyond);

        // sun, sky light and a soft sheen when you look across lit grass toward the sun
        float sun = sunAt(vAt, shade) * cloudAt(p);
        if (dist < 160.0) {
          float pixel = fwidth(dist) + dist * 0.0006;
          for (int i = 0; i < 4; i++) {
            vec2 o = p - thinA[i].xz;
            if (thinA[i].w > 0.0 && dot(o, o) < 144.0) sun *= rodLight(vAt, thinA[i], thinB[i], min(pixel, 0.12));
          }
        }
        vec3 look = normalize(cameraPosition - vAt);
        float lit = max(dot(n, sunDir), 0.0);
        float grass = (1.0 - sand) * (1.0 - path);
        float through = pow(max(dot(-look, sunDir), 0.0), 3.0) * (1.0 - look.y) * grass * 0.45;
        vec3 light = sunColor * sun * (lit + through) + ambientAt(n) * hollow * (1.0 - 0.6 * shade.g);
        vec3 result = color * light;

        // water: a dark pond with ripples that mirrors the sky and whatever stands around it
        if (water > 0.001) {
          vec2 w1 = texture2D(noiseMap, p / 9.0 + time * vec2(0.012, 0.008)).rb - 0.5;
          vec2 w2 = texture2D(noiseMap, p / 3.7 - time * vec2(0.017, -0.013)).gb - 0.5;
          float calm = 1.0 / (1.0 + dist * 0.012);
          vec3 wn = normalize(vec3((w1 + w2).x * 0.10 * calm, 1.0, (w1 + w2).y * 0.10 * calm));
          vec3 r = reflect(-look, wn);
          r.y = abs(r.y) + 0.004;
          // back to length one after that nudge, or the sun's spot below blows up
          r = normalize(r);
          // looked up a bit higher than it should be, a pond in the shade of trees never mirrors the bright horizon
          vec3 mirror = textureCube(skyMap, vec3(-r.x, r.y + 0.16, r.z)).rgb * 0.24;
          // walks along the reflected line and gathers the trees it passes. steps get longer with distance and each one looks at
          // an average that wide, so nothing falls between them and there's no noise
          float along = 2.0;
          float seen = 0.0;
          vec3 trees = vec3(0.0);
          for (int i = 0; i < 18; i++) {
            float wide = 1.0 + along * 0.2;
            vec3 q = vAt + r * along;
            if (q.y - vAt.y > 36.0 || seen > 0.96) break;
            float top = canopyAt(q.xz, wide);
            // treetops are thin, so they only half hide the sky. that also keeps the edge soft
            float high = (q.y - vAt.y) / max(top, 0.1);
            float hit = smoothstep(0.6, 3.0, top) * smoothstep(1.15, 0.5, high) * 0.62 * (1.0 - seen);
            seen += hit;
            trees += hit * mix(vec3(0.016, 0.028, 0.010), vec3(0.060, 0.092, 0.026), clamp(high * high, 0.0, 1.0));
            along += wide;
          }
          mirror = mirror * (1.0 - seen) + trees;
          float fres = 0.03 + 0.97 * pow(1.0 - max(dot(look, wn), 0.0), 5.0);
          vec3 deep = vec3(0.010, 0.034, 0.030) * 1.5;
          vec3 pond = mix(deep, mirror, clamp(fres * 1.25 + 0.06, 0.0, 1.0));
          // the sun in the water: a small bright spot with a soft glow, a wide one paints a whole small pond white
          float glint = max(dot(r, sunDir), 0.0);
          pond += sunColor * (pow(glint, 9000.0) * 1.2 + pow(glint, 900.0) * 0.06) * sun * (1.0 - seen);
          // a thin wet bank where the grass meets the water
          result *= 1.0 - 0.5 * smoothstep(0.1, 0.5, a.a);
          result = mix(result, pond, water);
        }

        // the data overlay: how far off the height could be, pale is good and dark is poor. grey stripes where nothing was measured
        if (showError > 0.0) {
          vec2 er = texture2D(errorMap, uv).rg;
          float off = clamp(er.r / max(er.g, 0.01) * errorScale / errorTop, 0.0, 1.0);
          vec3 ramp = mix(vec3(0.93, 0.90, 0.70), vec3(0.90, 0.45, 0.20), smoothstep(0.0, 0.5, off));
          ramp = mix(ramp, vec3(0.28, 0.05, 0.28), smoothstep(0.5, 1.0, off));
          float hatch = step(0.5, fract((p.x + p.y) / 6.0));
          ramp = mix(mix(vec3(0.30), vec3(0.42), hatch), ramp, step(0.5, er.g));
          result = mix(result, ramp * (0.35 + 0.65 * lit) * 1.3, showError * 0.85 * (1.0 - beyond));
        }

        // the likely landing spot, painted right on the ground
        if (zoneOn > 0.0) {
          vec2 o = p - zone.xy;
          vec2 q = vec2(dot(o, zone.zw), dot(o, vec2(-zone.w, zone.z))) / zoneSize;
          float r = length(q), f = fwidth(r);
          float ring = 1.0 - smoothstep(f * 1.2, f * 2.6, abs(r - 1.0 + f * 1.5));
          float heart = 1.0 - smoothstep(f * 2.5, f * 4.0, r);
          result = mix(result, vec3(1.5, 1.45, 1.25), zoneOn * max(max(ring * 0.95, heart), (1.0 - smoothstep(0.96, 1.0, r)) * 0.2));
        }

        gl_FragColor = vec4(addHaze(result, vAt), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}
