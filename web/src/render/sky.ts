import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { SUN, shared } from './shared.ts';

// the physical sky is slow to work out for every pixel of every frame, so it's drawn once into the six sides of a box and the
// box gets shown from then on. the water mirrors the same box
const GAIN = 0.42;

export function buildSky(renderer: THREE.WebGLRenderer, size: number) {
  const sky = new Sky();
  sky.scale.setScalar(1000);
  const u = sky.material.uniforms;
  u.rayleigh.value = 1.35;
  u.mieCoefficient.value = 0.0035;
  u.mieDirectionalG.value = 0.82;
  u.cloudCoverage.value = 0.34;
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
  cube.update(renderer, scene);
  shared.skyMap.value = box.texture as THREE.CubeTexture;
  measureHaze(renderer, box.texture as THREE.CubeTexture);
  sky.geometry.dispose();
  sky.material.dispose();

  // the box around the world, always centred on the camera and drawn last, only where nothing else is
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(2, 2, 2),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false,
      uniforms: { skyMap: shared.skyMap, hazeFar: shared.hazeFar, hazeSun: shared.hazeSun, sunDir: shared.sunDir, gain: { value: GAIN } },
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
        uniform vec3 hazeFar, hazeSun, sunDir;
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
          color += vec3(1.0, 0.86, 0.62) * (pow(s, 2600.0) * 40.0 + pow(s, 180.0) * 0.5 + pow(s, 14.0) * 0.12);
          gl_FragColor = vec4(color, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = 10;
  return mesh;
}

// reads the baked sky just over the horizon, so the haze is the sky's own color
function measureHaze(renderer: THREE.WebGLRenderer, map: THREE.CubeTexture) {
  const out = new THREE.WebGLRenderTarget(2, 1, { type: THREE.FloatType, depthBuffer: false });
  const scene = new THREE.Scene();
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      uniforms: { map: { value: map }, sun: shared.sunDir, gain: { value: GAIN } },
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
  mesh.material.dispose();
}
