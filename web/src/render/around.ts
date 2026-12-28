import * as THREE from 'three';
import type { Building, XZ } from '../course/format.ts';
import type { Land } from '../course/land.ts';
import { Surface } from '../physics/ground.ts';
import { rng } from '../course/practice.ts';
import { HEIGHT_GLSL, LIGHT_GLSL, shared } from './shared.ts';
import { groundY } from './terrain.ts';

// the sea: one flat round sheet out past the horizon, at the real sea level
export function buildSea(level: number): THREE.Mesh {
  // rings get wider with distance, a flat sheet doesn't need more
  const geometry = new THREE.RingGeometry(1, 90000, 96, 24);
  const at = geometry.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < at.count; i++) {
    const r = Math.hypot(at.getX(i), at.getY(i));
    const k = 90000 * (r / 90000) ** 4 / Math.max(r, 1);
    at.setXYZ(i, at.getX(i) * k, 0, at.getY(i) * k);
  }
  const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { ...shared, level: { value: level } },
    vertexShader: /* glsl */ `
      uniform float level; varying vec3 vAt;
      void main() {
        // stays under the camera, so the fine rings are always where you look down
        vAt = vec3(position.x + cameraPosition.x, level, position.z + cameraPosition.z);
        gl_Position = projectionMatrix * viewMatrix * vec4(vAt, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      uniform sampler2D noiseMap, farLand; uniform samplerCube skyMap; uniform float time;
      varying vec3 vAt;
      ${HEIGHT_GLSL}
      ${LIGHT_GLSL}
      void main() {
        vec3 to = vAt - cameraPosition;
        float d = length(to);
        vec3 look = -to / d;
        vec2 p = vAt.xz;
        // real waves: a dozen of them, each running its own way at its own speed, the way deep water does it. the noise bends them, so
        // no pattern ever repeats. each one fades out before it gets smaller than a pixel
        vec2 bent = p + (texture2D(noiseMap, p / 900.0).bg - 0.5) * 90.0 + (texture2D(noiseMap, p / 210.0 + 0.3).bg - 0.5) * 16.0;
        vec2 sea = vec2(0.0); float long_ = 46.0, turn = 0.9, rough_ = 0.0;
        for (int i = 0; i < 12; i++) {
          vec2 way = vec2(cos(turn), sin(turn)); float k = 6.2832 / long_, keep = exp(-pow(d / (long_ * 170.0), 2.0));
          float a = dot(way, bent) * k + sqrt(9.8 * k) * time + float(i) * 1.7;
          // sharp tops and wide valleys
          float s = 0.066 * exp(sin(a) - 1.0) * cos(a) * 1.6;
          sea += way * s * keep; rough_ += 0.0011 * (1.0 - keep);
          long_ *= 0.73; turn += 2.4 * sin(float(i) * 12.99) * 0.55;
        }
        vec2 swell = texture2D(noiseMap, p / 640.0 + time * vec2(0.004, 0.002)).gb - 0.5;
        vec2 wave = texture2D(noiseMap, p / 150.0 - time * vec2(0.008, 0.005)).gb - 0.5;
        vec2 chop = texture2D(noiseMap, p / 37.0 + time * vec2(0.02, -0.011)).rg - 0.5;
        vec2 tilt = swell * 0.03 + wave * 0.03 * exp(-d / 5000.0) + chop * 0.03 * exp(-d / 500.0) + sea;
        vec3 n = normalize(vec3(tilt.x, 1.0, tilt.y));
        vec3 r = reflect(-look, n);
        r.y = abs(r.y) + 0.05;
        // far off the waves are too small to see, so the mirror gets blurry instead
        vec3 sky = textureLod(skyMap, vec3(-r.x, r.y, r.z), 1.0 + rough_ * 260.0).rgb * 0.34;
        // rough water never gets as mirror like as the plain formula says, waves tilt toward you
        float shine = 0.02 + 0.72 * pow(1.0 - max(dot(look, n), 0.0), 5.0);
        // paler and greener close to the shore
        vec4 land = textureLod(farLand, p / (farInfo.xy * farInfo.z) + 0.5, 2.0);
        float shore = 1.0 - land.b;
        vec2 edge = abs(p) / (farInfo.xy * farInfo.z * 0.5);
        shore *= 1.0 - smoothstep(0.9, 1.0, max(edge.x, edge.y));
        vec3 deep = mix(vec3(0.010, 0.050, 0.085), vec3(0.030, 0.150, 0.150), smoothstep(0.05, 0.6, shore));
        float cloud = cloudAt(p);
        vec3 color = mix(deep * (skyColor * 0.9 + sunColor * 0.32 * cloud), sky, shine);
        // a line of surf where the sea meets land
        float surf = smoothstep(0.42, 0.62, shore + (wave.x + chop.y) * 0.25 + 0.05 * sin(time * 0.6 + p.x * 0.02));
        // up close it finds the real waterline: walks toward land until the ground comes up, then halves the gap a few times
        // the coarse map can be off by a few cells here, so it only gives the direction, blurred wide
        if (d < 1800.0 && textureLod(farLand, p / (farInfo.xy * farInfo.z) + 0.5, 4.0).b < 0.995) {
          vec2 texel = vec2(120.0) / (farInfo.xy * farInfo.z), mapAt = p / (farInfo.xy * farInfo.z) + 0.5;
          vec2 to_ = -vec2(textureLod(farLand, mapAt + vec2(texel.x, 0.0), 3.0).b - textureLod(farLand, mapAt - vec2(texel.x, 0.0), 3.0).b,
            textureLod(farLand, mapAt + vec2(0.0, texel.y), 3.0).b - textureLod(farLand, mapAt - vec2(0.0, texel.y), 3.0).b);
          float far_ = 1e3;
          if (dot(to_, to_) > 1e-7) {
            to_ = normalize(to_);
            float a = 0.0, b = 6.0;
            for (int i = 0; i < 5; i++) { if (groundAt(p + to_ * b) > vAt.y) { far_ = b; break; } a = b; b *= 1.7; }
            if (far_ < 1e3) { for (int i = 0; i < 4; i++) { float m = 0.5 * (a + b); if (groundAt(p + to_ * m) > vAt.y) b = m; else a = m; } far_ = b; }
          }
          // foam at the edge and two or three lines of breakers rolling in
          float line = fract(far_ / 19.0 + time * 0.055 + swell.x * 2.4);
          float roll = smoothstep(0.70, 0.95, line) * (1.0 - smoothstep(0.95, 1.0, line)) * (1.0 - smoothstep(8.0, 34.0, far_)) * smoothstep(-0.02, 0.16, wave.x + chop.x * 0.8);
          float wash = 1.0 - smoothstep(1.5, 6.0, far_ + chop.y * 9.0);
          // foam is bubbles, not paint: it breaks up into lace as it thins out
          vec4 lace = texture2D(noiseMap, p / 7.3 + swell * 0.6 + time * 0.006), fizz = texture2D(noiseMap, p / 2.1 - time * 0.01);
          float hole = lace.g * 0.6 + fizz.g * 0.4;
          roll *= smoothstep(0.30, 0.62, hole + roll * 0.35); wash *= smoothstep(0.22, 0.60, hole + wash * 0.4);
          surf = mix(max(roll, wash) * 1.4, surf, smoothstep(900.0, 1800.0, d));
          color = mix(color, vec3(0.045, 0.190, 0.180), 0.45 * (1.0 - smoothstep(0.0, 60.0, far_)) * (1.0 - smoothstep(900.0, 1800.0, d)));
        }
        color = mix(color, vec3(0.75, 0.78, 0.78), clamp(surf, 0.0, 1.5) * 0.55 * mix(0.6, 1.0, cloud));
        // the sun's glitter road
        color += sunColor * pow(max(dot(normalize(reflect(-look, normalize(vec3(tilt.x * 1.6, 1.0, tilt.y * 1.6)))), sunDir), 0.0), 260.0) * 1.3 * cloud;
        // a sea haze that never quite hides the horizon
        float s = pow(max(dot(-look, sunDir), 0.0), 5.0);
        color = mix(color, mix(hazeFar, hazeSun, s), 0.80 * (1.0 - exp(-pow(d / 9000.0, 1.1))));
        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  return mesh;
}

// the real buildings from the map: walls straight up from their outline, and a roof in the color it has in the photo. plain ones get a
// hipped roof over their longest side, big or oddly shaped ones a flat roof with a low wall around it
export function buildReal(land: Land, buildings: readonly Building[]): THREE.Mesh | null {
  const position: number[] = [], normal: number[] = [], paint: number[] = [], wall: number[] = [], index: number[] = [];
  // four corners, which way it faces, its color, and metres along and up a wall for the windows (along is -1 on a roof)
  const face = (p: number[][], n: number[], color: number[], w: number[][]) => {
    const k = position.length / 3;
    p.forEach((v, i) => { position.push(...v); normal.push(...n); paint.push(...color); wall.push(...w[i]); });
    index.push(k, k + 1, k + 2);
    if (p.length > 3) index.push(k, k + 2, k + 3);
  };
  for (const { at, tall, roof, flat } of buildings) {
    let ring: XZ[] = [];
    for (let i = 0; i < at.length; i += 2) ring.push([at[i], at[i + 1]]);
    // always the same way round, so walls face out
    let area = 0;
    ring.forEach(([x, z], i) => { const q = ring[(i + 1) % ring.length]; area += x * q[1] - q[0] * z; });
    if (area < 0) ring = ring.toReversed();
    const levels = ring.map(([x, z]) => groundY(land, x, z));
    // the map has a few on piers and rafts, and without the pier they'd float on the sea
    if (land.sea !== null && Math.min(...levels) < land.sea + 0.5) continue;
    const low = Math.min(...levels) - 0.6, floor = Math.max(...levels);
    const box = around(ring), rect = Math.abs(area) / 2 / (box.long * box.wide * 4);
    const pitched = !flat && rect > 0.72, eaves = floor + (pitched ? tall * 0.68 : tall);
    const linear = roof.map((v) => (v / 255) ** 2.2), sides = [0.40, 0.36, 0.30];
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (l < 0.05) return;
      const n = [(b[1] - a[1]) / l, 0, -(b[0] - a[0]) / l];
      face([[a[0], low, a[1]], [a[0], eaves, a[1]], [b[0], eaves, b[1]], [b[0], low, b[1]]], n, sides, [[0, low - floor, l], [0, eaves - floor, l], [l, eaves - floor, l], [l, low - floor, l]]);
    });
    if (pitched) {
      // over the rectangle around it, half a metre past the walls, with a ridge along the middle
      const { x, z, ux, uz } = box, L = box.long + 0.5, W = box.wide + 0.5, up = floor + tall, run = Math.max(0, L - W);
      const spot = (a: number, b: number, y: number) => [x + ux * a - uz * b, y, z + uz * a + ux * b];
      const e = eaves - 0.15, r1 = spot(-run, 0, up), r2 = spot(run, 0, up), rise = up - e, s = Math.hypot(rise, W);
      const side = (k: number) => [-uz * k * (rise / s), W / s, ux * k * (rise / s)], end = (k: number) => [ux * k * (rise / s), W / s, uz * k * (rise / s)];
      const off = [-1, 0, 0];
      face([spot(-L, W, e), spot(L, W, e), r2, r1], side(1), linear, [off, off, off, off]);
      face([spot(L, -W, e), spot(-L, -W, e), r1, r2], side(-1), linear, [off, off, off, off]);
      face([spot(L, W, e), spot(L, -W, e), r2], end(1), linear, [off, off, off]);
      face([spot(-L, -W, e), spot(-L, W, e), r1], end(-1), linear, [off, off, off]);
    } else {
      const k = position.length / 3;
      ring.forEach(([x, z]) => { position.push(x, eaves - 0.5, z); normal.push(0, 1, 0); paint.push(...linear); wall.push(-1, 0, 0); });
      for (const t of THREE.ShapeUtils.triangulateShape(ring.map(([x, z]) => new THREE.Vector2(x, z)), [])) index.push(k + t[0], k + t[1], k + t[2]);
    }
  }
  if (!index.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute('paint', new THREE.Float32BufferAttribute(paint, 3));
  g.setAttribute('wall', new THREE.Float32BufferAttribute(wall, 3));
  g.setIndex(index);
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
    side: THREE.DoubleSide, uniforms: { ...shared },
    vertexShader: /* glsl */ `
      attribute vec3 paint, wall; varying vec3 vAt, vN, vPaint, vWall; varying float cloud;
      ${LIGHT_GLSL}
      void main() { vAt = position; vN = normal; vPaint = paint; vWall = wall; cloud = cloudAt(position.xz); gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      #include <common>
      varying vec3 vAt, vN, vPaint, vWall; varying float cloud;
      ${LIGHT_GLSL}
      void main() {
        vec3 n = normalize(vN), color = vPaint, look = normalize(cameraPosition - vAt);
        float dist = distance(vAt, cameraPosition), soft = dist * 0.0012 + 0.02, glass = 0.0;
        if (vWall.x >= 0.0) {
          // windows every three metres, kept away from the corners, with a pale frame
          float many = max(floor((vWall.z - 1.2) / 3.0), 0.0), start = (vWall.z - many * 3.0) * 0.5, along = vWall.x - start;
          vec2 w = vec2(mod(along, 3.0) - 1.5, mod(vWall.y, 3.1) - 1.6), off = abs(w) - vec2(0.75, 0.62);
          float room = step(0.0, along) * step(along, many * 3.0) * step(0.0, vWall.y);
          float d = max(off.x, off.y);
          glass = (1.0 - smoothstep(-soft, soft, d)) * room;
          color = mix(color, vec3(0.52, 0.50, 0.46), (1.0 - smoothstep(-soft, soft, d - 0.12)) * room * 0.7);
          color *= 0.62 + 0.38 * smoothstep(-0.2, 1.6, vWall.y);
        } else if (n.y < 0.98) color *= 1.0 - 0.2 * smoothstep(0.65, 1.0, fract(vAt.y / 0.18)) * (1.0 - smoothstep(50.0, 160.0, dist));
        color *= sunColor * cloud * max(dot(n, sunDir), 0.0) + ambientAt(n);
        color = mix(color, vec3(0.018, 0.024, 0.030) + skyColor * (0.10 + 0.5 * pow(1.0 - max(dot(look, n), 0.0), 4.0)), glass);
        gl_FragColor = vec4(addHaze(color, vAt), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  mesh.frustumCulled = false;
  mesh.layers.enable(1);
  return mesh;
}

// the tightest rectangle around an outline that runs along one of its sides: the middle, which way its long side goes, and half its size
function around(ring: readonly XZ[]) {
  let best = { x: 0, z: 0, ux: 1, uz: 0, long: 0, wide: 0 }, least = Infinity;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (l < 0.5) return;
    const ux = (b[0] - a[0]) / l, uz = (b[1] - a[1]) / l;
    const s = ring.map((p) => p[0] * ux + p[1] * uz), t = ring.map((p) => p[1] * ux - p[0] * uz);
    const s0 = Math.min(...s), s1 = Math.max(...s), t0 = Math.min(...t), t1 = Math.max(...t), size = (s1 - s0) * (t1 - t0);
    if (size >= least) return;
    least = size;
    const sm = (s0 + s1) / 2, tm = (t0 + t1) / 2, x = sm * ux - tm * uz, z = sm * uz + tm * ux, h = (s1 - s0) / 2, w = (t1 - t0) / 2;
    best = h >= w ? { x, z, ux, uz, long: h, wide: w } : { x, z, ux: -uz, uz: ux, long: w, wide: h };
  });
  return best;
}

// towns: low houses on built up ground near the course. only "there are buildings here" is real, each house is made up
const MOST = 7000;
export function buildTown(land: Land, phone: boolean): { mesh: THREE.Mesh; spots: number[][] } | null {
  const info = land.course.info.far?.land;
  if (!info || !land.farMap) return null;
  const rand = rng(41);
  const spots: number[][] = [];
  const reach = 1900;
  // no made up house within 30 m of the course itself
  const golfNear = (x: number, z: number) => {
    for (const [i, j] of [[0, 0], [-30, 0], [30, 0], [0, -30], [0, 30], [-21, -21], [21, 21], [-21, 21], [21, -21]]) if (land.surface(x + i, z + j) < Surface.Outside) return true;
    return false;
  };
  // most of the ground 40 m around has to be built up too
  const built = (x: number, z: number) => {
    let n = 0;
    for (const [i, j] of [[-40, 0], [40, 0], [0, -40], [0, 40], [-28, -28], [28, 28], [-28, 28], [28, -28]]) if (land.farLand(x + i, z + j) === 2) n++;
    return n >= 6;
  };
  for (let z = -land.halfZ - reach; z < land.halfZ + reach; z += 27) for (let x = -land.halfX - reach; x < land.halfX + reach; x += 21) {
    const r = rand(), a = rand(), b = rand(), c = rand();
    if (land.farLand(x, z) !== 2 || r < 0.18) continue;
    // inside the course's box the real buildings are known
    if (land.course.things && Math.abs(x) < land.halfX + 8 && Math.abs(z) < land.halfZ + 8) continue;
    // on the course's own box only where the course map says it isn't golf
    const over = Math.max(Math.abs(x) - land.halfX, Math.abs(z) - land.halfZ);
    if (over < 30 && golfNear(x, z)) continue;
    const px = x + (a - 0.5) * 5, pz = z + (b - 0.5) * 6;
    // nobody builds on a steep bank, and a thin sliver of town on the map is mostly a road
    const tilt = Math.max(Math.abs(groundY(land, px + 9, pz) - groundY(land, px - 9, pz)), Math.abs(groundY(land, px, pz + 9) - groundY(land, px, pz - 9))) / 18;
    if (tilt > 0.3 || !built(px, pz)) continue;
    spots.push([px, groundY(land, px, pz), pz, 9 + 5 * a, 10 + 6 * b, 3.4 + (c > 0.93 ? 5 : 2.6 * b), c, Math.max(0, over)]);
  }
  if (!spots.length) return null;
  // the closest ones win when there are too many
  spots.sort((p, q) => p[7] - q[7]);
  const n = Math.min(spots.length, phone ? MOST / 2 : MOST);
  const geometry = new THREE.InstancedBufferGeometry();
  // a box with a low pitched roof, 1 x 1 x 1, no floor
  const v = { a: [-0.5, 0, -0.5], b: [0.5, 0, -0.5], c: [0.5, 0, 0.5], d: [-0.5, 0, 0.5], e: [-0.5, 0.7, -0.5], f: [0.5, 0.7, -0.5], g: [0.5, 0.7, 0.5], h: [-0.5, 0.7, 0.5], i: [0, 1, -0.5], j: [0, 1, 0.5] };
  const faces: number[][][] = [
    [v.a, v.e, v.f, v.b], [v.c, v.g, v.h, v.d], [v.b, v.f, v.g, v.c], [v.d, v.h, v.e, v.a], [v.e, v.i, v.i, v.f], [v.g, v.j, v.j, v.h],
    [v.f, v.i, v.j, v.g], [v.h, v.j, v.i, v.e],
  ];
  const position: number[] = [], normal: number[] = [], roof: number[] = [];
  faces.forEach((f, k) => {
    const n3 = new THREE.Vector3().subVectors(new THREE.Vector3(...f[1]), new THREE.Vector3(...f[0]))
      .cross(new THREE.Vector3().subVectors(new THREE.Vector3(...f[3]), new THREE.Vector3(...f[0]))).normalize();
    for (const i of [0, 1, 2, 0, 2, 3]) { position.push(...f[i]); normal.push(n3.x, n3.y, n3.z); roof.push(k > 5 ? 1 : 0); }
  });
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute('roof', new THREE.Float32BufferAttribute(roof, 1));
  const data = new THREE.InstancedInterleavedBuffer(new Float32Array(spots.slice(0, n).flatMap((s) => s.slice(0, 7))), 7);
  geometry.setAttribute('spot', new THREE.InterleavedBufferAttribute(data, 3, 0));
  geometry.setAttribute('size', new THREE.InterleavedBufferAttribute(data, 4, 3));
  geometry.instanceCount = n;
  const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { ...shared },
    vertexShader: /* glsl */ `
      attribute vec3 spot; attribute vec4 size; attribute float roof;
      varying vec3 vAt; varying vec3 vN; varying float vRoof; varying float vPick; varying vec3 vHouse; varying vec2 vWide; varying float cloud;
      ${LIGHT_GLSL}
      void main() {
        // each block of town is turned its own way
        float turn = floor(sin(floor(spot.x / 260.0) * 12.9 + floor(spot.z / 260.0) * 78.2) * 3.0) * 0.4;
        float c = cos(turn), s = sin(turn);
        vec3 q = vec3(position.x * size.x, position.y * size.z, position.z * size.y);
        // the walls reach down a bit, so houses on a slope don't float
        if (position.y < 0.01) q.y = -3.0;
        vAt = spot + vec3(q.x * c - q.z * s, q.y, q.x * s + q.z * c);
        vN = vec3(normal.x * c - normal.z * s, normal.y, normal.x * s + normal.z * c);
        cloud = cloudAt(spot.xz);
        vRoof = roof; vPick = size.w;
        // where on the wall this is, in metres: along it, up it, and how tall it is under the roof
        vHouse = vec3(abs(normal.x) > 0.5 ? position.z * size.y : position.x * size.x, q.y, 0.7 * size.z);
        vWide = vec2(abs(normal.x) > 0.5 ? size.y : size.x, position.x * size.x);
        gl_Position = projectionMatrix * viewMatrix * vec4(vAt, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      varying vec3 vAt; varying vec3 vN; varying float vRoof; varying float vPick; varying vec3 vHouse; varying vec2 vWide; varying float cloud;
      ${LIGHT_GLSL}
      void main() {
        vec3 wall = mix(vec3(0.30, 0.27, 0.22), vec3(0.36, 0.35, 0.33), fract(vPick * 7.0));
        vec3 tiles = vPick < 0.55 ? mix(vec3(0.19, 0.095, 0.060), vec3(0.23, 0.13, 0.085), fract(vPick * 13.0)) : mix(vec3(0.10, 0.10, 0.10), vec3(0.20, 0.19, 0.175), fract(vPick * 17.0));
        vec3 n = normalize(vN);
        float dist = distance(vAt, cameraPosition), soft = dist * 0.0012 + 0.02;
        float glass = 0.0;
        if (vRoof < 0.5) {
          // a window every few metres on each floor, with a pale frame. they melt into the wall when they get too small to see
          vec2 w = vec2(mod(vHouse.x + 1.35, 2.7) - 1.35, mod(vHouse.y, 2.7) - 1.5);
          vec2 half_ = vec2(0.55 + 0.3 * step(0.5, fract(vPick * 23.0)), 0.6);
          vec2 off = abs(w) - half_;
          float room = step(abs(vHouse.x), vWide.x * 0.5 - 0.9) * step(vHouse.y, vHouse.z - 0.35) * step(0.0, vHouse.y);
          glass = (1.0 - smoothstep(-soft, soft, max(off.x, off.y))) * room;
          float frame = (1.0 - smoothstep(-soft, soft, max(off.x, off.y) - 0.12)) * room;
          wall = mix(wall, vec3(0.52, 0.50, 0.46), frame * 0.7);
          // dark right under the roof's edge and where the wall meets the ground
          wall *= 1.0 - 0.45 * smoothstep(vHouse.z - 0.9, vHouse.z, vHouse.y);
          wall *= 0.62 + 0.38 * smoothstep(-0.2, 1.6, vHouse.y);
        } else {
          // rows of tiles
          float row = fract(abs(vWide.y) / 0.42);
          tiles *= 1.0 - 0.28 * smoothstep(0.65, 1.0, row) * (1.0 - smoothstep(50.0, 160.0, dist));
          tiles *= 1.0 - 0.18 * (1.0 - smoothstep(0.0, 0.5, abs(vWide.y)));
        }
        vec3 color = mix(wall, tiles, vRoof) * (sunColor * cloud * max(dot(n, sunDir), 0.0) + ambientAt(n));
        // glass is dark and mirrors a bit of sky
        vec3 look = normalize(cameraPosition - vAt);
        color = mix(color, vec3(0.018, 0.024, 0.030) + skyColor * (0.10 + 0.5 * pow(1.0 - max(dot(look, n), 0.0), 4.0)), glass);
        gl_FragColor = vec4(addHaze(color, vAt), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  mesh.frustumCulled = false;
  return { mesh, spots: spots.slice(0, n) };
}
