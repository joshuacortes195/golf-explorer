import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { mood } from './light.ts';
import { SUN, retire, shared } from './shared.ts';
import paintedSky from './painted-sky.webp';

// the painted sunset. it has to be here before the sky gets drawn, which only happens once per time of day.
// when it can't load, that time of day gets the normal sky with the same light
let painting: THREE.Texture | null = null;
export async function loadPainting() {
  if (painting) return;
  try {
    const map = await new THREE.TextureLoader().loadAsync(paintedSky);
    map.colorSpace = THREE.SRGBColorSpace;
    // it covers half the way around and then runs back mirrored, so it has no seam
    map.wrapS = THREE.MirroredRepeatWrapping;
    painting = map;
  } catch { /* the normal sky it is */ }
}

// the physical sky is slow to work out for every pixel of every frame, so it's drawn once into the six sides of a box and the
// box gets shown from then on. the water mirrors the same box

export function buildSky(renderer: THREE.WebGLRenderer, size: number, painted = false) {
  const sky = new Sky();
  sky.scale.setScalar(1000);
  const u = sky.material.uniforms;
  u.rayleigh.value = mood.air;
  u.mieCoefficient.value = mood.dust;
  u.mieDirectionalG.value = 0.82;
  u.cloudCoverage.value = mood.cloud;
  u.cloudDensity.value = 0.42;
  u.cloudElevation.value = 0.5;
  u.showSunDisc.value = 0;
  u.sunPosition.value.copy(SUN);

  // photographs the sky from the middle, all six ways
  const box = new THREE.WebGLCubeRenderTarget(size, {
    type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter,
  });
  const cube = new THREE.CubeCamera(0.1, 5000, box);
  const scene = new THREE.Scene();
  scene.add(sky);
  // color on top of the physical sky: warm low down on the sun's side, deeper blue overhead. it's painted into the box, so the
  // water and the haze get it too
  const paint = new THREE.Mesh(new THREE.SphereGeometry(100, 48, 32), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthTest: false, depthWrite: false, transparent: true,
    blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor,
    uniforms: { sunDir: shared.sunDir, low: { value: new THREE.Vector3(...mood.low) }, high: { value: new THREE.Vector3(...mood.high) } },
    vertexShader: 'varying vec3 vWay; void main() { vWay = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      varying vec3 vWay; uniform vec3 sunDir, low, high;
      void main() {
        vec3 way = normalize(vWay);
        float up = max(way.y, 0.0), side = 0.5 + 0.5 * dot(normalize(way.xz + 1e-5), normalize(sunDir.xz));
        vec3 c = mix(vec3(1.0), high, smoothstep(0.08, 0.60, up));
        c = mix(c, low, exp(-up * mix(9.0, 3.6, side)) * mix(0.30, 1.0, side * side));
        gl_FragColor = vec4(c, 1.0);
      }`,
  }));
  paint.renderOrder = 1;
  scene.add(paint);
  // the painting covers the physical sky, turned so its sun sits where the real one is
  const cover = painted && painting && new THREE.Mesh(new THREE.SphereGeometry(90, 64, 32), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthTest: false, depthWrite: false,
    uniforms: { map: { value: painting }, sunDir: shared.sunDir, gain: { value: mood.gain }, top: { value: new THREE.Vector3(0.269, 0.254, 0.399) } },
    vertexShader: 'varying vec3 vWay; void main() { vWay = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      varying vec3 vWay; uniform sampler2D map; uniform vec3 sunDir, top; uniform float gain;
      void main() {
        vec3 way = normalize(vWay);
        float turn = atan(way.z, way.x) - atan(sunDir.z, sunDir.x), up = asin(clamp(way.y, 0.0, 1.0));
        float v = clamp(up / 1.15 + 0.03, 0.004, 0.996);
        vec3 c = textureLod(map, vec2(turn / 3.1415927 + 0.73, v), 0.0).rgb;
        c = mix(c, top, smoothstep(0.70, 0.98, v));
        gl_FragColor = vec4(c * 1.15 / gain, 1.0);
      }`,
  }));
  if (cover) { cover.renderOrder = 2; scene.add(cover); }
  cube.update(renderer, scene);
  // a small copy for the light on the clubs and flags. blurring the big one froze the picture for a second
  const small = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  new THREE.CubeCamera(0.1, 5000, small).update(renderer, scene);
  shared.skyMap.value = box.texture as THREE.CubeTexture;
  measureHaze(renderer, box.texture as THREE.CubeTexture);
  paint.geometry.dispose();
  retire(paint.material);
  sky.dispose();
  if (cover) { cover.geometry.dispose(); retire(cover.material); }

  // the box around the world, always centred on the camera and drawn last, only where nothing else is
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(2, 2, 2),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false,
      uniforms: { skyMap: shared.skyMap, hazeFar: shared.hazeFar, hazeSun: shared.hazeSun, sunDir: shared.sunDir, sunColor: shared.sunColor, gain: { value: mood.gain } },
      vertexShader: /* glsl */ `
        varying vec3 vWay;
        void main() {
          vWay = position;
          vec4 at = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
          gl_Position = at.xyww;
        }`,
      fragmentShader: /* glsl */ `
        #include <common>
        uniform samplerCube skyMap;
        uniform vec3 hazeFar, hazeSun, sunDir, sunColor;
        uniform float gain;
        varying vec3 vWay;
        void main() {
          vec3 way = normalize(vWay);
          float s = max(dot(way, sunDir), 0.0);
          // the box is mirrored left to right, that's how cube maps are stored
          vec3 color = textureCube(skyMap, vec3(-way.x, max(way.y, 0.002), way.z)).rgb * gain;
          // the horizon sits in the same haze as the far ground, so the two meet without a line
          color = mix(color, mix(hazeFar, hazeSun, pow(s, 5.0)), exp(-max(way.y, 0.0) * 14.0));
          // the sun and the glow around it
          vec3 glow = sunColor / max(sunColor.r, 0.01);
          color += mix(glow, vec3(1.0, 0.95, 0.85), 0.35) * pow(s, 7000.0) * 22.0 + glow * (pow(s, 220.0) * 0.45 + pow(s, 12.0) * 0.14);
          gl_FragColor = vec4(color, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = 10;
  return { mesh, small, dispose: () => { box.dispose(); mesh.geometry.dispose(); retire(mesh.material); } };
}

// reads the baked sky just over the horizon, so the haze is the sky's own color
function measureHaze(renderer: THREE.WebGLRenderer, map: THREE.CubeTexture) {
  const out = new THREE.WebGLRenderTarget(2, 1, { type: THREE.FloatType, depthBuffer: false });
  const scene = new THREE.Scene();
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      uniforms: { map: { value: map }, sun: shared.sunDir, gain: { value: mood.gain } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: /* glsl */ `
        uniform samplerCube map; uniform vec3 sun; uniform float gain; varying vec2 vUv;
        void main() {
          // left pixel: away from the sun. right pixel: toward it
          float turn = vUv.x < 0.5 ? 3.14159 : 0.0;
          vec3 sum = vec3(0.0);
          for (int i = -4; i <= 4; i++) {
            float a = atan(sun.z, sun.x) + turn + float(i) * (vUv.x < 0.5 ? 0.3 : 0.05);
            sum += textureLod(map, normalize(vec3(-cos(a), 0.09, sin(a))), 3.0).rgb;
          }
          gl_FragColor = vec4(sum / 9.0 * gain, 1.0);
        }`,
    }),
  );
  mesh.frustumCulled = false;
  scene.add(mesh);
  renderer.setRenderTarget(out);
  renderer.render(scene, new THREE.Camera());
  const px = new Float32Array(8);
  renderer.readRenderTargetPixels(out, 0, 0, 2, 1, px);
  renderer.setRenderTarget(null);
  // some phones can't hand floats back, the built in guesses stay then
  if (px[0] > 0.01 && Number.isFinite(px[0])) {
    shared.hazeFar.value.setRGB(px[0], px[1], px[2]);
    shared.hazeSun.value.setRGB(px[4], px[5], px[6]);
  }
  out.dispose();
  mesh.geometry.dispose();
  retire(mesh.material);
}
