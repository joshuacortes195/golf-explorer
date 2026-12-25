import * as THREE from 'three';
import type { Land } from '../course/land.ts';
import { HoleLine } from './rig.ts';
import { HASH_GLSL, HEIGHT_GLSL, SUN, bakePass, retire, shared } from './shared.ts';

// all the course maps the shaders read. they're made on the gpu once per course, so nothing extra gets downloaded
export type CourseMaps = {
  error: THREE.DataTexture | null;
  // tree shadows on the land around the course, a coarser map drawn once all the trees have their place
  shadeAround(trees: Float32Array): void;
  // paints both shadow maps again after the sun moved
  reshade(): void;
  dispose(): void;
};

const target = (w: number, h: number, filter: THREE.MinificationTextureFilter = THREE.LinearMipmapLinearFilter) => {
  const t = new THREE.WebGLRenderTarget(w, h, {
    depthBuffer: false, magFilter: THREE.LinearFilter, minFilter: filter, generateMipmaps: filter !== THREE.LinearFilter,
  });
  t.texture.anisotropy = 4;
  return t;
};

// uploads the grids and bakes: slopes, soft edged surface weights, mowing stripes, tree shadows and canopy heights
export function bakeMaps(renderer: THREE.WebGLRenderer, land: Land, trees: Float32Array, phone: boolean): CourseMaps {
  const { info, surface, error } = land.course;
  const limit = Math.min(renderer.capabilities.maxTextureSize, phone ? 2048 : 4096);

  // heights as plain floats, read corner by corner in the vertex shaders
  const heightMap = new THREE.DataTexture(land.heights, land.cols, land.rows, THREE.RedFormat, THREE.FloatType);
  heightMap.needsUpdate = true;
  // the land around the course sits near the course's low end, so you look out over it and not up at a wall
  const some = Float32Array.from({ length: Math.ceil(land.heights.length / 97) }, (_, i) => land.heights[i * 97]).sort();
  shared.heightMap.value = heightMap;
  shared.heightInfo.value.set(land.cols, land.rows, land.cell, some[Math.floor(some.length * 0.15)]);
  shared.halfSize.value.set(land.halfX, land.halfZ);
  // mist gathers a bit over the low end of the course
  shared.lowMist.value.x = Math.max(some[Math.floor(some.length * 0.1)], land.sea ?? -1e5) + 1;

  // the land around, when the course file has it
  let farMap: THREE.DataTexture | null = null, farLand: THREE.DataTexture | null = null;
  const { far } = info;
  shared.farInfo.value.w = 0;
  shared.mist.value.set(40, 900);
  if (far && land.farMap && land.course.far) {
    farMap = new THREE.DataTexture(land.farMap, far.height.cols, far.height.rows, THREE.RedFormat, THREE.FloatType);
    farMap.needsUpdate = true;
    shared.farMap.value = farMap;
    shared.farInfo.value.set(far.height.cols, far.height.rows, far.height.cell, 1);
    // one color channel per kind, so the edges between them blend
    const kinds = new Uint8Array(land.course.far.land.length * 4);
    land.course.far.land.forEach((v, i) => { if (v > 0 && v < 4) kinds[i * 4 + v - 1] = 255; });
    farLand = new THREE.DataTexture(kinds, far.land.cols, far.land.rows);
    farLand.magFilter = THREE.LinearFilter;
    farLand.minFilter = THREE.LinearMipmapLinearFilter;
    farLand.generateMipmaps = true;
    farLand.needsUpdate = true;
    shared.farLand.value = farLand;
    // the mist only hides the last bit before the map ends
    const reach = Math.min(far.height.cols, far.height.rows) * far.height.cell * 0.5 - Math.max(land.halfX, land.halfZ);
    shared.mist.value.set(reach * 0.55, reach * 0.97);
  }

  // slope map: r and g hold the slope along x and z, b how hollow the ground is for a touch of shade in dips
  const slope = target(Math.min(limit, land.cols), Math.min(limit, land.rows));
  bakePass(renderer, slope, /* glsl */ `
    varying vec2 vUv;
    ${HEIGHT_GLSL}
    void main() {
      vec2 p = (vUv * 2.0 - 1.0) * halfSize;
      float e = heightInfo.z;
      float l = groundAt(p - vec2(e, 0.0)), r = groundAt(p + vec2(e, 0.0));
      float u = groundAt(p - vec2(0.0, e)), d = groundAt(p + vec2(0.0, e));
      vec2 s = vec2(r - l, d - u) / (2.0 * e);
      float wide = 4.0;
      float around = groundAt(p + vec2(wide, 0.0)) + groundAt(p - vec2(wide, 0.0)) + groundAt(p + vec2(0.0, wide)) + groundAt(p - vec2(0.0, wide));
      float hollow = around * 0.25 - groundAt(p);
      // squeezed so gentle slopes, most of a golf course, get most of the steps
      vec2 packed = sign(s) * sqrt(min(abs(s) / 2.0, 1.0));
      gl_FragColor = vec4(packed * 0.5 + 0.5, clamp(hollow * 0.8 + 0.5, 0.0, 1.0), 1.0);
    }`, { heightMap: shared.heightMap, heightInfo: shared.heightInfo, halfSize: shared.halfSize, farMap: shared.farMap, farInfo: shared.farInfo, seaY: shared.seaY });
  slope.texture.anisotropy = 1;
  shared.slopeMap.value = slope.texture;

  // surface numbers go up as they are, then get turned into soft weights
  const s = info.surface;
  const ids = new THREE.DataTexture(surface, s.cols, s.rows, THREE.RedFormat, THREE.UnsignedByteType);
  ids.unpackAlignment = 1;
  ids.needsUpdate = true;
  const pick = /* glsl */ `
    varying vec2 vUv;
    uniform sampler2D ids;
    uniform vec2 size;
    uniform float cell;
    float idAt(ivec2 p) { return floor(texelFetch(ids, clamp(p, ivec2(0), ivec2(size) - 1), 0).r * 255.0 + 0.5); }
  `;
  const idUniforms = { ids: { value: ids }, size: { value: new THREE.Vector2(s.cols, s.rows) }, cell: { value: s.cell } };
  // a: fairway, green, sand, water
  const big = Math.min(1, limit / Math.max(s.cols, s.rows));
  const coverA = target(Math.round(s.cols * big), Math.round(s.rows * big));
  bakePass(renderer, coverA, `${pick}
    void main() {
      ivec2 c = ivec2(vUv * size);
      vec4 sum = vec4(0.0); float total = 0.0;
      for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
        float w = exp(-float(x * x + y * y) * 0.35);
        float id = idAt(c + ivec2(x, y));
        sum += w * vec4(id == 1.0, id == 2.0, id == 4.0, id == 5.0);
        total += w;
      }
      gl_FragColor = sum / total;
    }`, idUniforms);
  const smoothA = straighten(renderer, coverA, s.cols * s.cell, s.rows * s.cell);
  shared.coverA.value = smoothA.texture;
  // b: path, tee, trees or out of bounds, and which way each fairway stripe was mowed
  const small = Math.min(0.5, limit / 2 / Math.max(s.cols, s.rows)) * (s.cell < 0.75 ? 1 : 2);
  const coverB = target(Math.round(s.cols * small), Math.round(s.rows * small));
  const lanes = bakeLanes(renderer, land, coverB.width, coverB.height);
  bakePass(renderer, coverB, `${pick}
    uniform sampler2D lanes;
    void main() {
      ivec2 c = ivec2(vUv * size);
      vec3 sum = vec3(0.0); float total = 0.0;
      for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
        float w = exp(-float(x * x + y * y) * 0.3);
        float id = idAt(c + ivec2(x, y));
        sum += w * vec3(id == 6.0, id == 3.0, id >= 7.0);
        total += w;
      }
      gl_FragColor = vec4(sum / total, texture2D(lanes, vUv).r);
    }`, { ...idUniforms, lanes: { value: lanes.texture } });
  const smoothB = straighten(renderer, coverB, s.cols * s.cell, s.rows * s.cell);
  shared.coverB.value = smoothB.texture;
  ids.dispose();
  lanes.dispose();

  // shade map: r how much sun the trees block, g shade right under them, b how tall the canopy is over 40 m
  const shade = target(Math.min(limit, 2048), Math.min(limit, 2048));
  shade.texture.anisotropy = 1;
  bakeShade(renderer, shade, trees, shared.halfSize.value);
  shared.shadeMap.value = shade.texture;

  // the height error, r is the error and g says if anything was measured there
  let errorMap: THREE.DataTexture | null = null;
  if (info.error && error) {
    const rg = new Uint8Array(error.length * 2);
    for (let i = 0; i < error.length; i++) {
      rg[i * 2] = error[i] === 255 ? 0 : error[i];
      rg[i * 2 + 1] = error[i] === 255 ? 0 : 255;
    }
    errorMap = new THREE.DataTexture(rg, info.error.cols, info.error.rows, THREE.RGFormat, THREE.UnsignedByteType);
    errorMap.unpackAlignment = 1;
    errorMap.magFilter = THREE.LinearFilter;
    errorMap.minFilter = THREE.LinearMipmapLinearFilter;
    errorMap.generateMipmaps = true;
    errorMap.needsUpdate = true;
  }
  // slopes of the land around, packed like the course's own
  const farSlope = target(far?.height.cols ?? 1, far?.height.rows ?? 1);
  if (farMap && far) {
    bakePass(renderer, farSlope, /* glsl */ `
      varying vec2 vUv;
      uniform highp sampler2D map; uniform vec4 info;
      float at(ivec2 p) { return texelFetch(map, clamp(p, ivec2(0), ivec2(info.xy) - 1), 0).r; }
      void main() {
        ivec2 c = ivec2(vUv * info.xy);
        vec2 s = vec2(at(c + ivec2(1, 0)) - at(c - ivec2(1, 0)), at(c + ivec2(0, 1)) - at(c - ivec2(0, 1))) / (2.0 * info.z);
        gl_FragColor = vec4(sign(s) * sqrt(min(abs(s) / 2.0, 1.0)) * 0.5 + 0.5, 0.5, 1.0);
      }`, { map: { value: farMap }, info: shared.farInfo });
    shared.farSlope.value = farSlope.texture;
  }
  const farShade = target(phone ? 512 : 1024, phone ? 512 : 1024);
  shared.farShade.value = farShade.texture;
  shared.aroundHalf.value.set(land.halfX + 950, land.halfZ + 950);

  // both photos, scaled to the same size so they can share one slot. the ground's shader is out of room for two
  let photo: THREE.DataArrayTexture | null = null;
  const { photos } = land.course;
  if (photos) {
    const n = phone ? 1024 : 2048, pages = new Uint8Array(n * n * 8);
    [photos.course, photos.around].forEach((img, i) => {
      const g = new OffscreenCanvas(n, n).getContext('2d', { willReadFrequently: true })!;
      g.imageSmoothingQuality = 'high';
      g.drawImage(img, 0, 0, n, n);
      pages.set(g.getImageData(0, 0, n, n).data, i * n * n * 4);
    });
    photo = new THREE.DataArrayTexture(pages, n, n, 2);
    photo.colorSpace = THREE.SRGBColorSpace;
    photo.magFilter = THREE.LinearFilter;
    photo.minFilter = THREE.LinearMipmapLinearFilter;
    photo.generateMipmaps = true;
    photo.anisotropy = 4;
    photo.needsUpdate = true;
    shared.photoMap.value = photo;
  }
  shared.photoOn.value = photo ? 1 : 0;

  let around: Float32Array | null = null;
  return {
    error: errorMap,
    shadeAround(all) {
      around = all;
      bakeShade(renderer, farShade, all, shared.aroundHalf.value);
    },
    reshade() {
      bakeShade(renderer, shade, trees, shared.halfSize.value);
      if (around) bakeShade(renderer, farShade, around, shared.aroundHalf.value);
    },
    dispose() {
      for (const t of [heightMap, farMap, farLand, slope, smoothA, smoothB, shade, farSlope, farShade, errorMap, photo]) t?.dispose();
    },
  };
}

// the surface grid is made of half metre squares, so an edge that runs at a slight angle comes out as a staircase. this finds
// which way each edge runs and blurs only along it, a few metres each way. the steps melt into a straight line, and thin things
// like paths keep their width. it hands back a new map and throws the old one away
function straighten(renderer: THREE.WebGLRenderer, from: THREE.WebGLRenderTarget, wide: number, deep: number): THREE.WebGLRenderTarget {
  const out = target(from.width, from.height);
  bakePass(renderer, out, /* glsl */ `
    varying vec2 vUv;
    uniform sampler2D map; uniform vec2 metres;
    // average over about two and a half metres, steady enough to tell the direction from
    vec4 calm(vec2 p) { return textureLod(map, p, 1.6); }
    void main() {
      vec4 here = textureLod(map, vUv, 0.0);
      vec2 e = 1.3 / metres;
      vec4 gx = calm(vUv + vec2(e.x, 0.0)) - calm(vUv - vec2(e.x, 0.0));
      vec4 gy = calm(vUv + vec2(0.0, e.y)) - calm(vUv - vec2(0.0, e.y));
      vec4 result = here;
      for (int c = 0; c < 4; c++) {
        // the last channel of the second map holds the stripes, those are smooth already
        vec2 g = vec2(gx[c], gy[c]);
        float steep = length(g);
        if (steep < 0.02) continue;
        vec2 along = vec2(-g.y, g.x) / steep / metres;
        float sum = 0.0, total = 0.0;
        for (int i = -7; i <= 7; i++) {
          float d = float(i) * 0.5, w = exp(-d * d * 0.16);
          sum += w * textureLod(map, vUv + along * d, 0.0)[c];
          total += w;
        }
        result[c] = mix(here[c], sum / total, smoothstep(0.02, 0.10, steep));
      }
      gl_FragColor = result;
    }`, { map: { value: from.texture }, metres: { value: new THREE.Vector2(wide, deep) } });
  from.dispose();
  return out;
}

// the mowing stripes, bands 5.5 m wide that run alongside each hole. every short piece of a hole line paints the ground around
// it, and the depth test keeps the closest line where two holes sit side by side
function bakeLanes(renderer: THREE.WebGLRenderer, land: Land, w: number, h: number): THREE.WebGLRenderTarget {
  const out = new THREE.WebGLRenderTarget(w, h, { magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter });
  const pieces: number[] = [];
  for (const hole of land.course.info.holes) {
    const { points } = new HoleLine(hole, 30);
    for (let i = 1; i < points.length; i++) pieces.push(...points[i - 1], ...points[i]);
  }
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  geo.setAttribute('piece', new THREE.InstancedBufferAttribute(new Float32Array(pieces), 4));
  geo.instanceCount = pieces.length / 4;
  const mat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { halfSize: shared.halfSize },
    vertexShader: /* glsl */ `
      attribute vec4 piece; uniform vec2 halfSize; varying vec2 vP; varying vec4 vPiece;
      void main() {
        vPiece = piece;
        vP = (piece.xy + piece.zw) * 0.5 + position.xy * (80.0 + distance(piece.xy, piece.zw) * 0.5);
        gl_Position = vec4(vP / halfSize, 0.0, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vP; varying vec4 vPiece;
      void main() {
        vec2 d = vPiece.zw - vPiece.xy, a = vP - vPiece.xy;
        float t = clamp(dot(a, d) / max(dot(d, d), 1e-4), 0.0, 1.0);
        float off = length(a - d * t);
        gl_FragColor = vec4(0.5 + 0.5 * sin(sign(d.x * a.y - d.y * a.x) * off * 3.14159 / 5.5));
        gl_FragDepth = clamp(off / 200.0, 0.0, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  renderer.setRenderTarget(out);
  renderer.clear();
  renderer.render(mesh, new THREE.Camera());
  renderer.setRenderTarget(null);
  geo.dispose();
  retire(mat);
  return out;
}

// one flat square per tree, three times over: its shadow stretched away from the sun, the dark spot under it, and its height
function bakeShade(renderer: THREE.WebGLRenderer, out: THREE.WebGLRenderTarget, trees: Float32Array, reach: THREE.Vector2) {
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  const data = new THREE.InstancedInterleavedBuffer(trees, 5);
  geo.setAttribute('spot', new THREE.InterleavedBufferAttribute(data, 3, 0));
  geo.setAttribute('size', new THREE.InterleavedBufferAttribute(data, 2, 3));
  geo.instanceCount = trees.length / 5;
  const flat = new THREE.Vector2(-SUN.x, -SUN.z).normalize();
  const material = new THREE.ShaderMaterial({
    uniforms: {
      heightMap: shared.heightMap, heightInfo: shared.heightInfo, halfSize: shared.halfSize, farMap: shared.farMap, farInfo: shared.farInfo, seaY: shared.seaY,
      away: { value: flat }, reach: { value: Math.hypot(SUN.x, SUN.z) / SUN.y }, mode: { value: 0 }, extent: { value: reach },
    },
    vertexShader: /* glsl */ `
      attribute vec3 spot; attribute vec2 size;
      uniform vec2 away, extent; uniform float reach; uniform int mode;
      varying vec2 vAt; varying vec2 vSpot; varying float vTall;
      ${HEIGHT_GLSL}
      void main() {
        vAt = position.xy * 1.15; vSpot = spot.xy; vTall = size.x;
        vec2 p = spot.xy;
        if (mode == 0) {
          // the crown's middle lands where the sun line through it meets the ground, found in three tries for slopes
          float up = size.x * 0.6, t = up * reach;
          for (int i = 0; i < 3; i++) t = clamp((spot.z + up - groundAt(spot.xy + away * t)) * reach, 0.0, up * reach * 2.0);
          vec2 side = vec2(-away.y, away.x);
          p += away * t + away * vAt.x * length(vec2(size.y, size.x * 0.4 * reach)) + side * vAt.y * size.y;
        } else p += vAt * size.y * (mode == 1 ? 1.5 : 1.0);
        gl_Position = vec4(p / extent, 0.0, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform int mode;
      varying vec2 vAt; varying vec2 vSpot; varying float vTall;
      ${HASH_GLSL}
      void main() {
        // a ragged edge, so the shadow reads as leaves
        float a = atan(vAt.y, vAt.x);
        float r = length(vAt) * (1.0 + 0.10 * sin(a * 5.0 + vSpot.x) + 0.07 * sin(a * 9.0 + vSpot.y));
        if (mode == 0) gl_FragColor = vec4((1.0 - smoothstep(0.75, 1.05, r)) * 0.92, 0.0, 0.0, 0.0);
        else if (mode == 1) gl_FragColor = vec4(0.0, 0.75 * (1.0 - smoothstep(0.1, 1.0, r)), 0.0, 0.0);
        else gl_FragColor = vec4(0.0, 0.0, r < 1.0 ? vTall / 40.0 * sqrt(1.0 - 0.7 * r * r) : 0.0, 0.0);
      }`,
    depthTest: false, depthWrite: false, transparent: true,
    // the darkest one wins, so two overlapping shadows aren't twice as dark
    blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;
  const camera = new THREE.Camera();
  const old = renderer.getClearColor(new THREE.Color()), oldAlpha = renderer.getClearAlpha();
  const auto = renderer.autoClear;
  renderer.autoClear = false;
  renderer.setClearColor(0x000000, 0);
  renderer.setRenderTarget(out);
  renderer.clear();
  if (trees.length) for (let mode = 0; mode < 3; mode++) {
    material.uniforms.mode.value = mode;
    renderer.render(mesh, camera);
  }
  renderer.setRenderTarget(null);
  renderer.setClearColor(old, oldAlpha);
  renderer.autoClear = auto;
  geo.dispose();
  retire(material);
}
