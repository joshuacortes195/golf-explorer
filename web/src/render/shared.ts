import * as THREE from 'three';

// where the sun sits. light.ts moves it, everything else only reads it
const EL = 33 * (Math.PI / 180), AZ = 232 * (Math.PI / 180);
export const SUN = new THREE.Vector3(Math.sin(AZ) * Math.cos(EL), Math.sin(EL), -Math.cos(AZ) * Math.cos(EL)).normalize();

// a blank picture to fill a slot until the real one is baked
const blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1);
blank.needsUpdate = true;
const blankPages = new THREE.DataArrayTexture(new Uint8Array(8), 1, 1, 2);
blankPages.needsUpdate = true;

// values every shader reads. one object, so changing a number here changes it for the ground, trees, grass and water at once
export const shared = {
  sunDir: { value: SUN },
  sunColor: { value: new THREE.Color(3.6, 3.0, 2.2) },
  skyColor: { value: new THREE.Color(0.46, 0.56, 0.72) },
  bounceColor: { value: new THREE.Color(0.20, 0.22, 0.12) },
  // haze color looking away from the sun and toward it, measured off the baked sky
  hazeFar: { value: new THREE.Color(0.6, 0.72, 0.86) },
  hazeSun: { value: new THREE.Color(1, 0.86, 0.68) },
  hazeAmount: { value: 0.00015 },
  time: { value: 0 },
  // clouds drifting by, seen as soft shadows on the ground. the same noise as below under its own name
  cloudMap: { value: blank as THREE.Texture },
  cloudTime: { value: 0 },
  // close up blades for mown grass
  bladeMap: { value: blank as THREE.Texture },
  // where the real camera is, the shadow pass draws from somewhere else
  eyeAt: { value: new THREE.Vector3() },
  // the ball while playing, trees between it and the camera get left out. w is 1 when that's on
  keepClear: { value: new THREE.Vector4() },
  // mist lying in the low spots: the height it starts from, how deep it is, how thick
  lowMist: { value: new THREE.Vector3(0, 9, 0) },
  // course maps
  heightMap: { value: blank as THREE.Texture },
  heightInfo: { value: new THREE.Vector4(2, 2, 1, 0) },
  farMap: { value: blank as THREE.Texture },
  farInfo: { value: new THREE.Vector4(2, 2, 1, 0) },
  // slopes of the land around, and tree shadows there. aroundHalf is how far that shadow map reaches from the middle
  farSlope: { value: blank as THREE.Texture },
  farShade: { value: blank as THREE.Texture },
  // the aerial photo: the course on the first page, the land around it on the second. photoOn is 0 without one
  photoMap: { value: blankPages as THREE.DataArrayTexture },
  photoOn: { value: 0 },
  aroundHalf: { value: new THREE.Vector2(1, 1) },
  // what's on the land around: r trees, g built up, b water
  farLand: { value: blank as THREE.Texture },
  // height of the sea, far below everything when there's none
  seaY: { value: -1e5 },
  // the made up part of the world fades into mist between these two distances past the course box
  mist: { value: new THREE.Vector2(40, 900) },
  // shadows of thin things, worked out exactly instead of drawn: two ends each, with the thickness in w. zero is unused
  thinA: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) },
  thinB: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) },
  halfSize: { value: new THREE.Vector2(1, 1) },
  slopeMap: { value: blank as THREE.Texture },
  coverA: { value: blank as THREE.Texture },
  coverB: { value: blank as THREE.Texture },
  shadeMap: { value: blank as THREE.Texture },
  noiseMap: { value: blank as THREE.Texture },
  skyMap: { value: null as THREE.CubeTexture | null },
  // the sharp shadows near the camera
  nearShadow: { value: null as THREE.DepthTexture | null },
  nearMatrix: { value: new THREE.Matrix4() },
  nearOn: { value: 0 },
};
export type Shared = typeof shared;

// ground height at a point, the same steps as groundY in terrain.ts. inside the box it reads the fine grid. past the edge it reads
// the coarse map of the land around, starting from the exact edge height so there's no step, and settles into the map's own
// height over 160 m. without a map it eases into made up low hills
export const HEIGHT_GLSL = /* glsl */ `
uniform highp sampler2D heightMap;
uniform highp sampler2D farMap;
uniform vec4 heightInfo; // cols, rows, cell, height of the made up land around it
uniform vec4 farInfo; // cols, rows, cell, 1 when there is a map
uniform float seaY;
#ifndef HALF_SIZE
#define HALF_SIZE
uniform vec2 halfSize;
#endif
float hillsAt(vec2 p) {
  return heightInfo.w + 7.0 * sin(p.x / 171.0 + 1.3) * cos(p.y / 213.0) + 4.0 * sin(p.x / 83.0 - p.y / 97.0);
}
// four neighbours of a height grid blended together. corner is where the grid starts
float gridAt(highp sampler2D map, vec3 info, vec2 p) {
  vec2 g = clamp(p / info.z + (info.xy - 1.0) * 0.5, vec2(0.0), info.xy - 1.0);
  vec2 c = min(floor(g), info.xy - 2.0);
  vec2 f = g - c;
  ivec2 i = ivec2(c);
  return mix(
    mix(texelFetch(map, i, 0).r, texelFetch(map, i + ivec2(1, 0), 0).r, f.x),
    mix(texelFetch(map, i + ivec2(0, 1), 0).r, texelFetch(map, i + ivec2(1, 1), 0).r, f.x), f.y);
}
float groundAt(vec2 p) {
  vec2 inside = clamp(p, -halfSize, halfSize);
  float h = gridAt(heightMap, heightInfo.xyz, inside);
  float out_ = length(p - inside);
  if (out_ <= 0.0) return h;
  if (farInfo.w < 0.5) return mix(h, hillsAt(p), smoothstep(0.0, 900.0, out_));
  float there = gridAt(farMap, farInfo.xyz, p);
  // over the sea it settles much sooner, or the beach would stick out into the water
  float ease = mix(160.0, 70.0, smoothstep(0.0, 3.0, seaY - there));
  return there + (h - gridAt(farMap, farInfo.xyz, inside)) * (1.0 - smoothstep(0.0, ease, out_));
}
`;

// light and haze used by everything drawn outdoors
export const LIGHT_GLSL = /* glsl */ `
uniform vec3 sunDir;
uniform vec3 sunColor;
uniform vec3 skyColor;
uniform vec3 bounceColor;
uniform vec3 hazeFar;
uniform vec3 hazeSun;
uniform float hazeAmount;
uniform vec2 mist;
uniform vec3 lowMist;
uniform sampler2D cloudMap;
uniform float cloudTime;
#ifndef HALF_SIZE
#define HALF_SIZE
uniform vec2 halfSize;
#endif
// how much sun gets past the clouds at a spot, 1 is all of it
float cloudAt(vec2 p) {
  vec2 q = p + cloudTime * vec2(5.0, 2.6);
  float n = textureLod(cloudMap, q / 2700.0, 0.0).b * 0.62 + textureLod(cloudMap, q / 760.0 + 0.37, 0.0).b * 0.38;
  return 1.0 - 0.46 * smoothstep(0.50, 0.63, n);
}
// soft light from the sky above and the grass below
vec3 ambientAt(vec3 n) { return mix(bounceColor, skyColor, 0.5 + 0.5 * n.y); }
// far things melt into the color of the sky behind them, warmer toward the sun
vec3 addHaze(vec3 color, vec3 at) {
  vec3 to = at - cameraPosition;
  float d = length(to);
  // past the edge of the data nothing is real, so it sinks into mist
  float lost = smoothstep(mist.x, mist.y, length(max(abs(at.xz) - halfSize, 0.0)));
  float s = pow(max(dot(to / d, sunDir), 0.0), 5.0);
  color = mix(color, mix(hazeFar, hazeSun, s), 1.0 - (1.0 - lost) * exp(-pow(d * hazeAmount, 1.25)));
  // the low mist: how much of it the line of sight goes through, added up exactly. it lights up when you look into the sun
  if (lowMist.z > 0.0) {
    float a = clamp((cameraPosition.y - lowMist.x) / lowMist.y, -1.5, 40.0), b = clamp((at.y - lowMist.x) / lowMist.y, -1.5, 40.0);
    float through = abs(b - a) < 0.01 ? exp(-a) : (exp(-a) - exp(-b)) / (b - a);
    float thick = 1.0 - exp(-lowMist.z * min(d, 2500.0) * through);
    color = mix(color, mix(hazeFar * 0.92, hazeSun * 1.35, max(s, 0.25 * pow(max(dot(to / d, sunDir), 0.0), 2.0))), thick * 0.9);
  }
  return color;
}
`;

// the rough's color at a point, shared so the blades match the ground they stand on
export const ROUGH_GLSL = /* glsl */ `
uniform sampler2D noiseMap;
// real turf is duller and yellower than people think. pulls every grass color toward what a camera measures
vec3 turf(vec3 c) { return mix(vec3(dot(c, vec3(0.25, 0.65, 0.10))), c, 0.82) * vec3(1.02, 0.92, 1.0); }
vec3 roughColor(vec2 p) {
  float big = textureLod(noiseMap, p / 210.0, 0.0).b;
  float mid = textureLod(noiseMap, p / 34.0, 1.0).b;
  vec3 c = mix(vec3(0.036, 0.074, 0.014), vec3(0.074, 0.103, 0.023), smoothstep(0.25, 0.75, big * 0.55 + mid * 0.45));
  return c;
}
`;

// a repeatable random number between 0 and 1. sin free, so it looks the same on every gpu
export const HASH_GLSL = /* glsl */ `
float hash12(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031 + 0.0007);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
`;

// a tiling picture with four kinds of noise: r fine grain, g clumps, b soft clouds, a long thin streaks
export function noiseTexture(): THREE.DataTexture {
  const N = 256;
  const data = new Uint8Array(N * N * 4);
  // value noise that wraps around, so the tile has no seams
  const layer = (cells: number, cellsY: number, seed: number) => {
    const grid = new Float32Array(cells * cellsY);
    let s = seed;
    for (let i = 0; i < grid.length; i++) { s = (s * 1664525 + 1013904223) >>> 0; grid[i] = s / 4294967296; }
    return (x: number, y: number) => {
      const gx = (x / N) * cells, gy = (y / N) * cellsY;
      const ix = Math.floor(gx), iy = Math.floor(gy);
      const fx = gx - ix, fy = gy - iy;
      const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
      const at = (a: number, b: number) => grid[(b % cellsY) * cells + (a % cells)];
      return (at(ix, iy) * (1 - u) + at(ix + 1, iy) * u) * (1 - v) + (at(ix, iy + 1) * (1 - u) + at(ix + 1, iy + 1) * u) * v;
    };
  };
  const fine = [layer(128, 128, 1), layer(256, 256, 2)];
  const clump = [layer(24, 24, 3), layer(48, 48, 4), layer(96, 96, 5)];
  const soft = [layer(4, 4, 6), layer(9, 9, 7), layer(19, 19, 8), layer(40, 40, 9)];
  const streak = [layer(128, 16, 10), layer(64, 8, 11)];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = (y * N + x) * 4;
    data[i] = 255 * (0.5 * fine[0](x, y) + 0.5 * fine[1](x, y));
    data[i + 1] = 255 * (0.45 * clump[0](x, y) + 0.33 * clump[1](x, y) + 0.22 * clump[2](x, y));
    data[i + 2] = 255 * (0.45 * soft[0](x, y) + 0.28 * soft[1](x, y) + 0.17 * soft[2](x, y) + 0.1 * soft[3](x, y));
    data[i + 3] = 255 * (0.6 * streak[0](x, y) + 0.4 * streak[1](x, y));
  }
  const tex = new THREE.DataTexture(data, N, N);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 2;
  tex.needsUpdate = true;
  return tex;
}

// thousands of tiny grass blades lying every which way, painted once. it tiles, so blades that hang over an edge get painted on
// the other side too
export function bladeTexture(): THREE.CanvasTexture {
  const N = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = N;
  const g = canvas.getContext('2d')!;
  g.fillStyle = 'rgb(58,58,58)';
  g.fillRect(0, 0, N, N);
  g.lineCap = 'round';
  let s = 7;
  const rand = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  const count = 7000;
  for (let i = 0; i < count; i++) {
    const x = rand() * N, y = rand() * N, a = rand() * 6.283, long = 9 + 15 * rand(), bend = (rand() - 0.5) * 8;
    // later ones lie on top and catch more light
    const l = Math.round(60 + 125 * (i / count) + 50 * rand());
    g.strokeStyle = `rgb(${l},${l},${l})`;
    g.lineWidth = 1.6 + 1.5 * rand();
    const dx = Math.cos(a) * long, dy = Math.sin(a) * long;
    for (const ox of x < 26 ? [0, N] : x > N - 26 ? [0, -N] : [0]) for (const oy of y < 26 ? [0, N] : y > N - 26 ? [0, -N] : [0]) {
      g.beginPath();
      g.moveTo(x + ox, y + oy);
      g.quadraticCurveTo(x + ox + dx / 2 - dy / long * bend, y + oy + dy / 2 + dx / long * bend, x + ox + dx, y + oy + dy);
      g.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.anisotropy = 8;
  return tex;
}

// three throws a shader away with the last material that used it, and building it again freezes the picture. so the last material of
// each kind is kept here, and only let go once a newer one with the same shader takes its place
const kept = new Map<string, THREE.ShaderMaterial>();
export function retire(material: THREE.ShaderMaterial) {
  const key = JSON.stringify(material.defines ?? {}) + material.vertexShader + material.fragmentShader, old = kept.get(key);
  if (old === material) return;
  kept.set(key, material);
  // its textures belong to a course that's gone, so it lets go of them
  material.uniforms = {};
  old?.dispose();
}

// draws one full screen triangle with a shader into a target, for baking maps on the gpu
const bakeCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
export function bakePass(
  renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget, fragmentShader: string, uniforms: Record<string, THREE.IUniform>,
) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const mat = new THREE.ShaderMaterial({
    vertexShader: 'varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position, 1.0); }',
    fragmentShader, uniforms, depthTest: false, depthWrite: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  renderer.setRenderTarget(target);
  renderer.render(mesh, bakeCamera);
  renderer.setRenderTarget(null);
  geo.dispose();
  retire(mat);
}
