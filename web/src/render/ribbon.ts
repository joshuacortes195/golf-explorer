import * as THREE from 'three';
import { shared } from './shared.ts';

// a line with real width in pixels, for the shot trail, the aim line and the landing ring. it always faces the camera
export class Ribbon {
  readonly mesh: THREE.Mesh;
  private readonly geometry = new THREE.BufferGeometry();
  readonly material: THREE.ShaderMaterial;
  private readonly max: number;

  constructor(max: number, color: THREE.ColorRepresentation, width: number, options: { fade?: boolean; dash?: number; through?: boolean } = {}) {
    this.max = max;
    // every point is there twice, once for each side of the line, and knows the points before and after it
    for (const name of ['position', 'before', 'after']) {
      this.geometry.setAttribute(name, new THREE.BufferAttribute(new Float32Array(max * 6), 3).setUsage(THREE.DynamicDrawUsage));
    }
    const info = new Float32Array(max * 4);
    for (let i = 0; i < max; i++) info.set([i, -1, i, 1], i * 4);
    this.geometry.setAttribute('info', new THREE.BufferAttribute(info, 2));
    const index: number[] = [];
    for (let i = 0; i < max - 1; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
    this.geometry.setIndex(index);
    this.material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, depthTest: !options.through, side: THREE.DoubleSide,
      uniforms: {
        color: { value: new THREE.Color(color) }, width: { value: width }, screen: { value: SCREEN }, head: { value: 0 },
        fade: { value: options.fade ? 1 : 0 }, dash: { value: options.dash ?? 0 }, alpha: { value: 1 }, time: shared.time,
      },
      vertexShader: /* glsl */ `
        attribute vec3 before, after; attribute vec2 info;
        uniform float width; uniform vec2 screen;
        varying vec2 vInfo;
        void main() {
          vInfo = info;
          vec4 here = projectionMatrix * viewMatrix * vec4(position, 1.0);
          vec4 a = projectionMatrix * viewMatrix * vec4(before, 1.0), b = projectionMatrix * viewMatrix * vec4(after, 1.0);
          vec2 way = b.xy / max(b.w, 0.01) - a.xy / max(a.w, 0.01);
          way *= screen;
          way = length(way) > 1e-4 ? normalize(way) : vec2(1.0, 0.0);
          here.xy += vec2(-way.y, way.x) * info.y * width / screen * here.w;
          // pulled a touch toward the camera, so a line on the ground doesn't sink into it
          here.z -= 0.0004 * here.w;
          gl_Position = here;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 color; uniform float head, fade, dash, alpha, time;
        varying vec2 vInfo;
        void main() {
          float soft = 1.0 - smoothstep(0.55, 1.0, abs(vInfo.y));
          float old = fade > 0.5 ? 0.25 + 0.75 * smoothstep(0.0, 1.0, vInfo.x / max(head, 1.0)) : 1.0;
          if (dash > 0.0 && fract(vInfo.x / dash - time * 0.5) > 0.6) discard;
          gl_FragColor = vec4(color, soft * old * alpha);
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 20;
    this.mesh.visible = false;
  }

  // lays the line through these points. count says how many of them to show
  set(points: readonly (readonly [number, number, number])[], count = points.length) {
    const n = Math.min(points.length, this.max);
    const { position, before, after } = this.geometry.attributes as Record<string, THREE.BufferAttribute>;
    for (let i = 0; i < n; i++) {
      const p = points[i], a = points[Math.max(0, i - 1)], b = points[Math.min(n - 1, i + 1)];
      for (const k of [i * 2, i * 2 + 1]) {
        position.setXYZ(k, p[0], p[1], p[2]);
        before.setXYZ(k, a[0], a[1], a[2]);
        after.setXYZ(k, b[0], b[1], b[2]);
      }
    }
    for (const a of [position, before, after]) a.needsUpdate = true;
    this.show(count);
  }

  // shows the line up to this point
  show(count: number) {
    const n = Math.min(count, this.max);
    this.geometry.setDrawRange(0, Math.max(0, n - 1) * 6);
    this.material.uniforms.head.value = n;
    this.mesh.visible = n > 1;
  }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
  }
}

// the canvas size in css pixels, every ribbon shares it
export const SCREEN = new THREE.Vector2(1, 1);
