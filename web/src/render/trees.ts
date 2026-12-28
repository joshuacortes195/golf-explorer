import * as THREE from 'three';
import type { Land } from '../course/land.ts';
import { HASH_GLSL, LIGHT_GLSL, retire, shared } from './shared.ts';
import { groundY } from './terrain.ts';
import { rng } from '../course/practice.ts';
import { CROWN, SHAPES_OF, leafTexture, treeShapes, type TreeShape } from './treeShapes.ts';

// close trees are real leafy meshes. further out each one is a flat picture of the same tree, photographed once at startup from
// 8 sides and 3 heights with the sun already on it. no tree is ever turned, so that sunlight stays right
const SIDES = 8;
const TILTS = [4, 26, 52];
const FRAME = 160, FRAME_PHONE = 128;
// half the width of the photographed square, for a tree of height 1
const REACH = 0.56;
const TILE = 48;
const CANE = 6;

// five numbers in, seven out per tree: x, ground y, z, height, crown radius, tint, shape
const STRIDE = 7;

// 1 for trees standing between the camera and the ball, so they can be left out
const CLEAR_GLSL = /* glsl */ `
uniform vec3 eyeAt; uniform vec4 keepClear;
float inTheWay(vec3 at, float crown) {
  if (keepClear.w < 0.5) return 0.0;
  vec2 a = at.xz - eyeAt.xz, d = keepClear.xz - eyeAt.xz;
  float t = clamp(dot(a, d) / max(dot(d, d), 0.01), 0.0, 1.0);
  return 1.0 - smoothstep(crown + 0.4, crown + 1.6, length(a - d * t));
}
`;

const TREE_COLOR = /* glsl */ `
${LIGHT_GLSL}
uniform vec3 leafLow, leafHigh, barkColor; uniform float byHeight;
vec3 leafLight(vec3 n, float shade, float grey, float r, vec3 look, float sun) {
  vec3 base = mix(leafLow, leafHigh, byHeight > 0.5 ? smoothstep(0.14, 0.52, shade) + (r - 0.5) * 0.3 : 0.24 + 0.52 * r);
  float wrap = max((dot(n, sunDir) + 0.25) / 1.25, 0.0);
  // sun shining through the leaves when you look toward it
  float glow = pow(max(dot(-look, sunDir), 0.0), 3.0) * 0.6 * shade;
  // a low sun hits leaves square on, at full strength they'd turn neon
  vec3 onLeaf = sunColor / (1.0 + 0.20 * max(sunColor.r - 3.6, 0.0));
  onLeaf = mix(onLeaf, vec3(dot(onLeaf, vec3(0.333))), 0.18);
  return base * (0.3 + 1.35 * grey) * (onLeaf * sun * (wrap * shade * 1.05 + glow) + ambientAt(n) * (0.45 + 0.85 * shade));
}
vec3 barkLight(vec3 n, float shade, float sun) {
  return barkColor * (sunColor * sun * max(dot(n, sunDir), 0.0) * shade + ambientAt(n) * 0.7);
}
`;

// the soft edges only pick how many samples of a pixel get painted. the canvas keeps its own alpha, or the page behind it would
// shine through every leaf edge
const KEEP_ALPHA = {
  alphaToCoverage: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.ZeroFactor,
  blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
} as const;

// cane grows in walls, thousands of stalks deep, so it turns flat much sooner than a single tree does
const CANE_FIRST = Math.min(...SHAPES_OF[CANE]), CANE_LAST = Math.max(...SHAPES_OF[CANE]), CANE_NEAR = 0.45;
const isCane = (shape: number) => shape >= CANE_FIRST && shape <= CANE_LAST;

export class Trees {
  readonly group = new THREE.Group();
  // meters out to where the leafy meshes hand over to the flat ones
  near = 60;
  private readonly data: Float32Array;
  private readonly tiles: { x: number; z: number; from: number; to: number; d: number }[] = [];
  private readonly far: THREE.InstancedBufferGeometry;
  private readonly farSpots: THREE.InstancedInterleavedBuffer;
  private readonly close: { geometry: THREE.InstancedBufferGeometry; spots: THREE.InstancedInterleavedBuffer; count: number }[] = [];
  private readonly shapes: TreeShape[];
  private readonly materials: THREE.ShaderMaterial[] = [];
  private readonly atlas: THREE.WebGLRenderTarget;
  private readonly leaves: THREE.Texture;
  private readonly frustum = new THREE.Frustum();
  private readonly ball = new THREE.Sphere();
  private readonly matrix = new THREE.Matrix4();
  shown = 0;

  constructor(renderer: THREE.WebGLRenderer, land: Land, private readonly phone: boolean) {
    this.shapes = treeShapes();
    this.leaves = leafTexture();
    this.atlas = this.photograph(renderer);
    this.data = this.place(land);
    const n = this.data.length / STRIDE;

    // the flat trees
    this.farSpots = new THREE.InstancedInterleavedBuffer(new Float32Array(Math.max(1, n) * STRIDE), STRIDE);
    this.farSpots.setUsage(THREE.DynamicDrawUsage);
    this.far = new THREE.InstancedBufferGeometry();
    this.far.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    this.far.setIndex([0, 1, 2, 0, 2, 3]);
    this.link(this.far, this.farSpots);
    const farMesh = new THREE.Mesh(this.far, this.farMaterial());
    farMesh.frustumCulled = false;
    this.group.add(farMesh);

    // the leafy ones, one batch per shape
    for (const [k, shape] of this.shapes.entries()) {
      // cane stands shoulder to shoulder, so there's a lot more of it close by
      const room = (phone ? 60 : 160) * (isCane(k) ? 4 : 1);
      const geometry = new THREE.InstancedBufferGeometry();
      for (const [name, attr] of Object.entries(shape.geometry.attributes)) geometry.setAttribute(name, attr);
      geometry.setIndex(shape.geometry.index);
      const spots = new THREE.InstancedInterleavedBuffer(new Float32Array(room * STRIDE), STRIDE);
      spots.setUsage(THREE.DynamicDrawUsage);
      this.link(geometry, spots);
      geometry.instanceCount = 0;
      const mesh = new THREE.Mesh(geometry, this.closeMaterial(shape, false));
      mesh.frustumCulled = false;
      mesh.layers.enable(1);
      this.group.add(mesh);
      this.close.push({ geometry, spots, count: 0 });
    }
  }

  private link(g: THREE.InstancedBufferGeometry, b: THREE.InstancedInterleavedBuffer) {
    g.setAttribute('spot', new THREE.InterleavedBufferAttribute(b, 4, 0));
    g.setAttribute('look', new THREE.InterleavedBufferAttribute(b, 3, 4));
  }

  // measured trees plus made up ones past the edge of the course, sorted into tiles
  private place(land: Land): Float32Array {
    const rand = rng(99);
    const list: number[][] = [];
    const t = land.course.trees;
    for (let i = 0; i < t.length; i += 5) {
      const tall = t[i + 3], r = t[i + 4];
      if (!(tall > 1.5) || !(r > 0.3)) continue;
      // on a face steeper than 45 degrees the scan mostly sees the cliff itself, not a tree
      if (tall < 8 && land.normal(t[i], t[i + 1])[1] < 0.7) continue;
      // rocks out in the surf stick up like trees do in the scan
      if (land.sea !== null && t[i + 2] < land.sea + 1.8) continue;
      const kinds = land.course.kinds;
      if (kinds) {
        // the course file says what grows here
        const looks = SHAPES_OF[kinds[(i / 5) * 2]] ?? SHAPES_OF[0];
        list.push([t[i], t[i + 2], t[i + 1], tall, Math.max(r, tall * 0.1), kinds[(i / 5) * 2 + 1] / 255, looks[Math.floor(rand() * looks.length)]]);
        continue;
      }
      // an older file doesn't say which kind it is. tall and narrow gets drawn as a conifer, the rest as broadleaf
      const slim = r / tall;
      const cone = slim < 0.17 ? rand() < 0.8 : slim < 0.22 && rand() < 0.3;
      const shape = cone ? 4 + Math.floor(rand() * 2) : Math.floor(rand() * 4);
      list.push([t[i], t[i + 2], t[i + 1], tall, Math.max(r, tall * 0.14), rand(), shape]);
    }
    // trees on the real land around, where its map says trees, and a few between the houses
    if (land.farMap) {
      const reach = 900;
      for (let k = 0; k < 30000 && list.length < 26000; k++) {
        const x = (rand() - 0.5) * 2 * (land.halfX + reach), z = (rand() - 0.5) * 2 * (land.halfZ + reach);
        const keep = rand(), a = rand(), b = rand(), c = rand();
        if (Math.abs(x) < land.halfX + 4 && Math.abs(z) < land.halfZ + 4) continue;
        const kind = land.farLand(x, z);
        // thinner further out, the ground's own color takes over there
        const out = Math.max(Math.abs(x) - land.halfX, Math.abs(z) - land.halfZ) / reach;
        if (keep > (kind === 1 ? 1 - 0.6 * out : kind === 2 ? 0.16 : kind === 0 ? 0.04 : 0)) continue;
        const tall = 6 + 9 * a;
        list.push([x, groundY(land, x, z), z, tall, tall * (0.24 + 0.14 * b), c, Math.floor(a * 97) % 9 === 0 ? 4 : Math.floor(b * 4)]);
      }
    }
    // clumps of scenery outside the box, so the course doesn't sit on an empty plain
    for (let k = 0; k < (land.farMap ? 0 : 6000); k++) {
      const x = (rand() - 0.5) * 2 * (land.halfX + 550), z = (rand() - 0.5) * 2 * (land.halfZ + 550);
      const keep = rand(), a = rand(), b = rand(), c = rand();
      if (Math.abs(x) < land.halfX + 4 && Math.abs(z) < land.halfZ + 4) continue;
      const grove = Math.sin(x / 71 + 2) * Math.cos(z / 63) + Math.sin(x / 139 - z / 113);
      if (grove < 0.25 && keep > 0.05) continue;
      const tall = 9 + 11 * a;
      list.push([x, groundY(land, x, z), z, tall, tall * (0.2 + 0.12 * b), c, b < 0.25 ? 4 : Math.floor(a * 4)]);
    }
    // tiles keep neighbours together, so whole groups can be skipped at once
    const key = (v: number[]) => (Math.floor(v[0] / TILE) + 500) * 1000 + Math.floor(v[2] / TILE) + 500;
    list.sort((p, q) => key(p) - key(q));
    const data = new Float32Array(list.length * STRIDE);
    let last = NaN;
    list.forEach((v, i) => {
      data.set(v, i * STRIDE);
      const k = key(v);
      if (k !== last) {
        last = k;
        this.tiles.push({ x: (Math.floor(v[0] / TILE) + 0.5) * TILE, z: (Math.floor(v[2] / TILE) + 0.5) * TILE, from: i, to: i, d: 0 });
      }
      this.tiles[this.tiles.length - 1].to = i + 1;
    });
    return data;
  }

  // every tree drawn, in the course file's own five number layout
  spots(): Float32Array {
    const n = this.data.length / STRIDE, out = new Float32Array(n * 5);
    for (let i = 0; i < n; i++) {
      const a = i * STRIDE;
      out.set([this.data[a], this.data[a + 2], this.data[a + 1], this.data[a + 3], this.data[a + 4]], i * 5);
    }
    return out;
  }

  // sorts trees into leafy and flat ones for this camera, nearest tiles first so the ones behind get skipped pixel by pixel
  update(camera: THREE.PerspectiveCamera) {
    this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.matrix);
    const eye = camera.position;
    for (const c of this.close) c.count = 0;
    let flat = 0;
    const seen = this.tiles.filter((t) => {
      t.d = Math.hypot(t.x - eye.x, t.z - eye.z);
      this.ball.center.set(t.x, this.data[t.from * STRIDE + 1] + 10, t.z);
      this.ball.radius = 48;
      return this.frustum.intersectsSphere(this.ball);
    }).sort((a, b) => a.d - b.d);
    const out = this.farSpots.array as Float32Array;
    for (const t of seen) {
      const mixed = t.d < this.near + TILE;
      if (!mixed) {
        // a whole tile of flat trees copies over in one go
        out.set(this.data.subarray(t.from * STRIDE, t.to * STRIDE), flat * STRIDE);
        flat += t.to - t.from;
        continue;
      }
      for (let i = t.from; i < t.to; i++) {
        const at = i * STRIDE;
        const d = Math.hypot(this.data[at] - eye.x, this.data[at + 1] + this.data[at + 3] * 0.5 - eye.y, this.data[at + 2] - eye.z);
        const tree = this.data.subarray(at, at + STRIDE);
        const near = this.near * (isCane(tree[6]) ? CANE_NEAR : 1);
        // both kinds get drawn across the hand over and fade through each other
        if (d < near) {
          const c = this.close[tree[6]];
          if (c.count < c.spots.count) (c.spots.array as Float32Array).set(tree, c.count++ * STRIDE);
          else { out.set(tree, flat++ * STRIDE); continue; }
        }
        if (d > near * 0.97) out.set(tree, flat++ * STRIDE);
      }
    }
    this.far.instanceCount = flat;
    this.shown = flat;
    this.farSpots.clearUpdateRanges();
    this.farSpots.addUpdateRange(0, flat * STRIDE);
    this.farSpots.needsUpdate = true;
    for (const c of this.close) {
      c.geometry.instanceCount = c.count;
      c.spots.needsUpdate = true;
    }
    for (const m of this.materials) if (m.uniforms.near) m.uniforms.near.value = this.near * (m.userData.cane ? CANE_NEAR : 1);
  }

  // loads every tree around a spot into the leafy batches, for drawing the sharp shadows. call update again afterwards
  gather(x: number, z: number, reach: number) {
    for (const c of this.close) c.count = 0;
    for (const t of this.tiles) {
      if (Math.abs(t.x - x) > reach + TILE || Math.abs(t.z - z) > reach + TILE) continue;
      for (let i = t.from; i < t.to; i++) {
        const at = i * STRIDE;
        if (Math.abs(this.data[at] - x) > reach || Math.abs(this.data[at + 2] - z) > reach) continue;
        const c = this.close[this.data[at + 6]];
        if (c.count < c.spots.count) (c.spots.array as Float32Array).set(this.data.subarray(at, at + STRIDE), c.count++ * STRIDE);
      }
    }
    for (const c of this.close) { c.geometry.instanceCount = c.count; c.spots.needsUpdate = true; }
  }

  // the shadow pass turns the hand over off, or trees would lose their shadows where they turn flat
  set fading(on: boolean) {
    for (const m of this.materials) if (m.uniforms.fade) m.uniforms.fade.value = on ? 1 : 0;
  }

  // the leafy material. for the photos it draws one tree at the origin and stores square roots, which keeps dark greens smooth
  private closeMaterial(shape: TreeShape, photo: boolean): THREE.ShaderMaterial {
    const m = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      defines: photo ? { PHOTO: '' } : {},
      uniforms: { ...shared, leaves: { value: this.leaves }, leafLow: { value: new THREE.Vector3(...shape.low) }, leafHigh: { value: new THREE.Vector3(...shape.high) }, barkColor: { value: new THREE.Vector3(...shape.bark) }, byHeight: { value: shape.byHeight ? 1 : 0 }, near: { value: 60 }, fade: { value: 1 }, cameraFrom: shared.eyeAt },
      ...(photo ? {} : KEEP_ALPHA),
      vertexShader: /* glsl */ `
        attribute vec3 info;
        attribute vec4 spot; attribute vec3 look;
        uniform float time; varying float vClear;
        ${CLEAR_GLSL}
        varying vec3 vAt; varying vec3 vN; varying vec2 vUv; varying vec3 vInfo; varying float vTint; varying float vFar;
        void main() {
          vUv = uv; vInfo = info; vN = normal;
          #ifdef PHOTO
            vAt = vec3(position.x * ${CROWN}, position.y, position.z * ${CROWN}); vTint = 0.5; vFar = 0.0; vClear = 0.0;
          #else
            vAt = spot.xyz + vec3(position.x * look.x, position.y * spot.w, position.z * look.x);
            // leaves stir in the breeze, more at the top
            float sway = info.x * position.y * 0.05 * sin(time * 1.6 + spot.x + spot.z + info.z * 5.0);
            vAt.xz += sway;
            vTint = look.y;
            vFar = distance(eyeAt, spot.xyz + vec3(0.0, spot.w * 0.5, 0.0));
            vClear = inTheWay(spot.xyz, look.x);
          #endif
          gl_Position = projectionMatrix * viewMatrix * vec4(vAt, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        #include <common>
        #ifndef PHOTO
          uniform highp sampler2DShadow nearShadow; uniform mat4 nearMatrix; uniform float nearOn;
        #endif
        uniform sampler2D leaves; uniform float near, fade; uniform vec3 cameraFrom;
        varying vec3 vAt; varying vec3 vN; varying vec2 vUv; varying vec3 vInfo; varying float vTint; varying float vFar; varying float vClear;
        ${TREE_COLOR}
        ${HASH_GLSL}
        void main() {
          vec4 leaf = texture2D(leaves, vUv);
          // a photo is taken from far away, so every card is judged from the same direction
          #ifdef PHOTO
            vec3 away = vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]), from = away * 1000.0;
          #else
            vec3 from = cameraFrom;
          #endif
          // cards seen edge on would show as stretched streaks, so those thin out and vanish
          vec3 face = normalize(cross(dFdx(vAt), dFdy(vAt)));
          float alpha = 1.0;
          if (vInfo.x > 0.5) {
            float on = abs(dot(face, normalize(from - vAt)));
            alpha = leaf.a - 0.45 * (1.0 - smoothstep(0.12, 0.42, on));
            alpha = clamp((alpha - 0.42) / max(fwidth(leaf.a), 0.001) + 0.5, 0.0, 1.0);
            #ifdef PHOTO
              // a leaf is there or it isn't. half see through edges inside the crown would come out glowing
              if (alpha < 0.5) discard;
              alpha = 1.0;
            #endif
            if (alpha < 0.05) discard;
          }
          vec3 color;
          #ifdef PHOTO
            vec3 to = away;
          #else
            if (fade > 0.5 && vClear > hash12(gl_FragCoord.xy + 0.5)) discard;
            // (the shadow pass keeps them all) hands over to the flat tree by dropping more and more pixels
            if (fade > 0.5 && smoothstep(near * 0.98, near, vFar) > hash12(gl_FragCoord.xy)) discard;
            vec3 to = normalize(cameraPosition - vAt);
          #endif
          vec3 n = normalize(vN);
          float sun = 1.0;
          #ifndef PHOTO
            sun = cloudAt(vAt.xz);
            // leaves shade the leaves behind them. looked up a step toward the sun, so a leaf never shades itself
            if (fade > 0.5 && nearOn > 0.5) {
              vec3 s = (nearMatrix * vec4(vAt + sunDir * 0.35, 1.0)).xyz;
              vec2 off = abs(s.xy - 0.5) * 2.0;
              float inside = 1.0 - smoothstep(0.75, 0.98, max(off.x, off.y));
              if (inside > 0.0) {
                float t = 1.5 / 2048.0, z = s.z - 0.0008;
                float open = (texture(nearShadow, vec3(s.xy + t * vec2(-0.6, -1.0), z)) + texture(nearShadow, vec3(s.xy + t * vec2(1.0, -0.4), z)) + texture(nearShadow, vec3(s.xy + t * vec2(-0.2, 1.1), z))) / 3.0;
                sun *= mix(1.0, 0.42 + 0.92 * open, inside);
              }
            }
          #endif
          color = vInfo.x > 0.5 ? leafLight(n, vInfo.y, leaf.r, vInfo.z, to, sun) * mix(vec3(0.86, 0.98, 1.0), vec3(1.20, 1.03, 0.80), leaf.g) : barkLight(n, vInfo.y, sun);
          #ifdef PHOTO
            gl_FragColor = vec4(sqrt(color), alpha);
          #else
            color *= mix(vec3(0.80, 0.86, 0.80), vec3(1.22, 1.12, 0.95), vTint);
            gl_FragColor = vec4(addHaze(color, vAt), alpha);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          #endif
        }`,
    });
    m.userData.cane = isCane(this.shapes.indexOf(shape));
    if (!photo) this.materials.push(m);
    return m;
  }

  // the flat trees turn to face the camera and blend between the photos next to the angle you're looking from
  private farMaterial(): THREE.ShaderMaterial {
    const m = new THREE.ShaderMaterial({
      ...KEEP_ALPHA,
      uniforms: { ...shared, atlas: { value: this.atlas.texture }, near: { value: 60 } },
      vertexShader: /* glsl */ `
        attribute vec4 spot; attribute vec3 look;
        varying vec4 vUvA; varying vec4 vUvB; varying vec2 vMix; varying vec3 vAt; varying float vTint; varying float vFar; varying float vLow; varying float vCloud; varying float vNear;
        uniform float near;
        ${LIGHT_GLSL}
        const float SIDES = ${SIDES}.0;
        vec2 frame(float side, float tilt, vec2 uv) {
          // the shapes sit side by side in two columns, each one 8 photos wide and 3 tall
          float col = mod(look.z, 2.0), row = floor(look.z / 2.0);
          return (vec2(col * SIDES + mod(side, SIDES), row * 3.0 + tilt) + uv) / vec2(SIDES * 2.0, ${3 * Math.ceil(this.shapes.length / 2)}.0);
        }
        void main() {
          vec3 mid = spot.xyz + vec3(0.0, spot.w * 0.5, 0.0);
          vec3 to = cameraPosition - mid;
          vFar = length(to);
          to /= vFar;
          float side = atan(to.z, to.x) / 6.283185 * SIDES + SIDES;
          float tilt = degrees(asin(clamp(to.y, 0.0, 1.0)));
          float t = tilt < ${TILTS[1]}.0 ? clamp((tilt - ${TILTS[0]}.0) / ${TILTS[1] - TILTS[0]}.0, 0.0, 1.0) : 1.0 + clamp((tilt - ${TILTS[1]}.0) / ${TILTS[2] - TILTS[1]}.0, 0.0, 1.0);
          vec2 uv = position.xy * 0.5 + 0.5;
          uv = uv * 0.985 + 0.0075;
          float s0 = floor(side), t0 = min(floor(t), 1.0);
          vMix = vec2(side - s0, t - t0);
          // far away one photo is enough, close up neighbours blend
          vMix = vFar > 170.0 ? step(0.5, vMix) : smoothstep(0.25, 0.75, vMix);
          vUvA = vec4(frame(s0, t0, uv), frame(s0 + 1.0, t0, uv));
          vUvB = vec4(frame(s0, t0 + 1.0, uv), frame(s0 + 1.0, t0 + 1.0, uv));
          vec3 right = normalize(vec3(to.z, 0.0, -to.x));
          vec3 up = cross(to, right);
          float wide = look.x / (spot.w * ${CROWN});
          vAt = mid + (right * position.x * wide + up * position.y) * ${REACH} * spot.w;
          vTint = look.y;
          vLow = position.y;
          vNear = near * (look.z > ${CANE_FIRST - 0.5} && look.z < ${CANE_LAST + 0.5} ? ${CANE_NEAR} : 1.0);
          vCloud = mix(0.25, 1.0, cloudAt(spot.xz));
          gl_Position = projectionMatrix * viewMatrix * vec4(vAt, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        #include <common>
        uniform sampler2D atlas;
        varying vec4 vUvA; varying vec4 vUvB; varying vec2 vMix; varying vec3 vAt; varying float vTint; varying float vFar; varying float vLow; varying float vCloud; varying float vNear;
        ${LIGHT_GLSL}
        ${HASH_GLSL}
        void main() {
          vec4 c;
          if (vFar > 170.0) {
            vec4 at = vMix.y > 0.5 ? vUvB : vUvA;
            c = texture2D(atlas, vMix.x > 0.5 ? at.zw : at.xy);
          } else {
            vec4 a = mix(texture2D(atlas, vUvA.xy), texture2D(atlas, vUvA.zw), vMix.x);
            vec4 b = mix(texture2D(atlas, vUvB.xy), texture2D(atlas, vUvB.zw), vMix.x);
            c = mix(a, b, vMix.y);
          }
          // small copies of the photo get thinner edges, so the cut off drops a bit with distance
          float alpha = clamp((c.a - mix(0.45, 0.26, smoothstep(80.0, 500.0, vFar))) / max(fwidth(c.a), 0.001) + 0.5, 0.0, 1.0);
          if (alpha < 0.05) discard;
          if (1.0 - smoothstep(vNear * 0.98, vNear, vFar) > hash12(gl_FragCoord.xy)) discard;
          // the empty part of the photo is black, dividing by alpha takes that back out of the edges
          c.rgb /= max(c.a, 0.2);
          vec3 color = c.rgb * c.rgb * mix(vec3(0.80, 0.86, 0.80), vec3(1.22, 1.12, 0.95), vTint) * vCloud;
          gl_FragColor = vec4(addHaze(color, vAt), alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.materials.push(m);
    return m;
  }

  // takes the photos again after the sun moved, they have its light in them
  relight(renderer: THREE.WebGLRenderer) { this.photograph(renderer, this.atlas); }

  // takes the photos of every shape from every angle into one big picture
  private photograph(renderer: THREE.WebGLRenderer, again?: THREE.WebGLRenderTarget): THREE.WebGLRenderTarget {
    const frame = this.phone ? FRAME_PHONE : FRAME;
    const out = again ?? new THREE.WebGLRenderTarget(frame * SIDES * 2, frame * 3 * Math.ceil(this.shapes.length / 2), {
      samples: 4, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter,
    });
    // past the fourth halving the photos would run into each other
    out.texture.anisotropy = 2;
    // one camera per photo, all of them drawn in one go. one by one the gpu had to finish the whole big picture 144 times.
    // each shape sits on its own layer, so a camera only sees the one it's for
    const scene = new THREE.Scene(), cameras: THREE.PerspectiveCamera[] = [], materials: THREE.ShaderMaterial[] = [];
    const old = renderer.getClearColor(new THREE.Color()), oldAlpha = renderer.getClearAlpha();
    const auto = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setClearColor(new THREE.Color(0.24, 0.3, 0.13), 0);
    renderer.setRenderTarget(out);
    renderer.clear();
    this.shapes.forEach((shape, k) => {
      const mesh = new THREE.Mesh(shape.fine, this.closeMaterial(shape, true));
      mesh.frustumCulled = false;
      mesh.layers.set(k);
      scene.add(mesh);
      materials.push(mesh.material);
      TILTS.forEach((tilt, t) => {
        for (let s = 0; s < SIDES; s++) {
          const a = (s / SIDES) * Math.PI * 2, e = tilt * (Math.PI / 180);
          const way = new THREE.Vector3(Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e));
          const camera = new THREE.OrthographicCamera(-REACH, REACH, REACH, -REACH, 0.1, 10);
          camera.position.set(0, 0.5, 0).addScaledVector(way, 3);
          camera.lookAt(0, 0.5, 0);
          camera.updateMatrixWorld();
          camera.layers.set(k);
          // the list is typed for lenses with perspective, but only the matrices, the layer and the viewport get used
          cameras.push(Object.assign(camera, { viewport: new THREE.Vector4(((k % 2) * SIDES + s) * frame, (Math.floor(k / 2) * 3 + t) * frame, frame, frame) }) as unknown as THREE.PerspectiveCamera);
        }
      });
    });
    const all = new THREE.ArrayCamera(cameras);
    all.layers.enableAll();
    renderer.render(scene, all);
    for (const m of materials) retire(m);
    renderer.setRenderTarget(null);
    renderer.setClearColor(old, oldAlpha);
    renderer.autoClear = auto;
    return out;
  }

  dispose() {
    this.atlas.dispose();
    this.leaves.dispose();
    this.far.dispose();
    for (const s of this.shapes) { s.geometry.dispose(); s.fine.dispose(); }
    for (const c of this.close) c.geometry.dispose();
    for (const m of this.materials) retire(m);
  }
}

