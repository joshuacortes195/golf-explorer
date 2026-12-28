import * as THREE from 'three';
import { rng } from '../course/practice.ts';
import { HASH_GLSL, HEIGHT_GLSL, LIGHT_GLSL, ROUGH_GLSL, shared } from './shared.ts';

// real blades of grass, only in the rough and only right around the camera. a square carpet of tufts follows the camera and
// wraps around, so each tuft stays rooted where it stands while you move
export class Grass {
  readonly mesh: THREE.Mesh;
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly material: THREE.ShaderMaterial;
  private side = 0;

  constructor() {
    const rand = rng(21);
    const at: number[] = [], bend: number[] = [], index: number[] = [];
    // one tuft: 8 thin blades, each two stacked pieces that taper to a point
    for (let b = 0; b < 8; b++) {
      const turn = rand() * 6.283, x = (rand() - 0.5) * 0.24, z = (rand() - 0.5) * 0.24;
      const w = 0.0045 + 0.004 * rand(), tall = 0.6 + 0.6 * rand(), lean = 0.25 + 0.5 * rand();
      const dx = Math.cos(turn), dz = Math.sin(turn);
      const k = at.length / 3;
      for (const [s, h, l] of [[-1, 0, 0], [1, 0, 0], [-0.75, 0.55, 0.3], [0.75, 0.55, 0.3], [0, 1, 1]]) {
        at.push(x - dz * w * s + dx * lean * l * 0.1, h * tall, z + dx * w * s + dz * lean * l * 0.1);
        bend.push(h);
      }
      index.push(k, k + 1, k + 2, k + 1, k + 3, k + 2, k + 2, k + 3, k + 4);
    }
    this.geometry.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
    this.geometry.setAttribute('bend', new THREE.Float32BufferAttribute(bend, 1));
    this.geometry.setIndex(index);
    this.material = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: { ...shared, side: { value: 1 }, gap: { value: 0.3 }, middle: { value: new THREE.Vector2() } },
      vertexShader: /* glsl */ `
        attribute float bend;
        uniform float side, gap, time;
        uniform vec2 middle;
        uniform sampler2D coverA, coverB, shadeMap, slopeMap;
        uniform mediump sampler2DArray photoMap; uniform float photoOn;
        varying vec3 vColor; varying vec3 vAt; varying float vBend;
        ${HEIGHT_GLSL}
        ${ROUGH_GLSL}
        ${HASH_GLSL}
        ${LIGHT_GLSL}
        void main() {
          // this tuft's own square in the world, the one nearest the camera that belongs to its number
          vec2 id = vec2(mod(float(gl_InstanceID), side), floor(float(gl_InstanceID) / side));
          vec2 home = floor(middle / gap);
          vec2 cell = home + mod(id - home, side) - side * 0.5;
          float r = hash12(cell), r2 = hash12(cell + 71.7);
          vec2 p = (cell + vec2(r, r2)) * gap;
          vec2 uv = p / halfSize * 0.5 + 0.5;
          vec4 a = textureLod(coverA, uv, 0.0), b = textureLod(coverB, uv, 0.0), shade = textureLod(shadeMap, uv, 0.0);
          // none on short grass, sand, water or paths, less under trees, and it thins out toward the edge of the carpet
          float open = 1.0 - smoothstep(0.12, 0.45, max(max(a.r, a.g), max(max(a.b, a.a), max(b.r, b.g))));
          float reach = side * gap * 0.5;
          float gone = 1.0 - smoothstep(0.55, 1.0, distance(p, middle) / reach);
          float clump = textureLod(noiseMap, p / 11.0 + 0.3, 0.0).g;
          float size = open * step(r2, gone * 1.2) * (1.0 - 0.75 * shade.g) * (0.055 + 0.10 * clump * (0.6 + 0.8 * r));
          float t = r * 6.283, c = cos(t), s = sin(t);
          vec3 q = vec3(position.x * c - position.z * s, position.y, position.x * s + position.z * c);
          q.xz *= 1.0 + gone;
          q = vec3(q.x, q.y * size, q.z) * step(0.01, size);
          // the breeze
          q.xz += bend * bend * size * 0.35 * vec2(sin(time * 2.1 + p.x * 0.7), cos(time * 1.7 + p.y * 0.8));
          float y = groundAt(p);
          // none on the beach or on cliffs
          vec2 lean = abs(textureLod(slopeMap, uv, 0.0).rg - 0.502) * 2.0;
          if (y < seaY + 5.0 || max(lean.x, lean.y) > 0.62) q = vec3(0.0);
          vAt = vec3(p.x, y - 0.006, p.y) + q;
          vBend = bend;
          // colored and lit like the ground it grows from, a bit lighter toward the tip
          vec2 packed = (textureLod(slopeMap, uv, 0.0).rg - 0.502) * 2.0;
          vec3 n = normalize(vec3(-sign(packed.x) * packed.x * packed.x * 2.0, 1.0, -sign(packed.y) * packed.y * packed.y * 2.0));
          float sun = (1.0 - shade.r) * cloudAt(p);
          vec3 look = normalize(cameraPosition - vAt);
          float through = pow(max(dot(-look, sunDir), 0.0), 3.0) * 0.8 * bend;
          vec3 root = roughColor(p);
          // the same photo color as the ground it grows out of
          if (photoOn > 0.5) {
            vec3 seen = textureLod(photoMap, vec3(p / (halfSize * 2.0) + 0.5, 0.0), 1.0).rgb;
            root = mix(root, max(mix(vec3(dot(seen, vec3(0.3, 0.6, 0.1))), seen, 1.12), 0.0) * vec3(0.90, 0.92, 0.80), 0.8);
          }
          vec3 base = turf(root) * (0.55 + 0.75 * bend) * (0.85 + 0.4 * r2);
          vColor = base * (sunColor * sun * (max(dot(n, sunDir), 0.0) + through) + ambientAt(n) * (0.45 + 0.55 * bend) * (1.0 - 0.6 * shade.g));
          gl_Position = projectionMatrix * viewMatrix * vec4(vAt, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        #include <common>
        ${LIGHT_GLSL}
        varying vec3 vColor; varying vec3 vAt; varying float vBend;
        void main() {
          gl_FragColor = vec4(addHaze(vColor, vAt), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
  }

  // side is how many tufts across the carpet is, 0 turns it off
  setSize(side: number) {
    this.side = side;
    this.material.uniforms.side.value = Math.max(1, side);
    this.geometry.instanceCount = side * side;
  }

  // slides the carpet a little ahead of the camera, and hides it once you're up in the air
  update(camera: THREE.Camera, up: number) {
    this.mesh.visible = this.side > 0 && up < 14;
    const reach = (this.side * 0.3) / 2;
    const way = camera.getWorldDirection(new THREE.Vector3());
    const flat = Math.hypot(way.x, way.z) || 1;
    (this.material.uniforms.middle.value as THREE.Vector2).set(
      camera.position.x + (way.x / flat) * reach * 0.8, camera.position.z + (way.z / flat) * reach * 0.8,
    );
  }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
  }
}
