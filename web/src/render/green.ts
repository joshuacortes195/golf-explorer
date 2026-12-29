import * as THREE from 'three';
import type { Hole } from '../course/format.ts';
import { besideLine, inside, slopeAt } from '../course/guide.ts';
import type { Land } from '../course/land.ts';
import { shared } from './shared.ts';

// the slope map laid over a green: colors for how steep it is, a line for every 10 cm of height, and arrows that slide the way
// a ball would roll. the same colors are in the legend, so they're written out without any light or haze on them
export const SLOPE_STOPS: readonly (readonly [number, string])[] = [[0, '#3f7fb0'], [0.015, '#58b08c'], [0.025, '#d8cf63'], [0.04, '#df7f3c'], [0.06, '#b4302a']];
const STEP = 0.5;
const ARROWS = 2;
const CONTOUR = 0.1;

export class GreenView {
  readonly group = new THREE.Group();
  private hole: Hole | null = null;

  // builds it for a hole, or hides it with null
  show(land: Land, hole: Hole | null, still: boolean) {
    this.group.visible = !!hole;
    if (!hole || hole === this.hole) return;
    this.clear();
    this.hole = hole;
    const ring = [...hole.green, hole.green[0]];
    const xs = hole.green.map((p) => p[0]), zs = hole.green.map((p) => p[1]);
    const x0 = Math.min(...xs) - 1, x1 = Math.max(...xs) + 1, z0 = Math.min(...zs) - 1, z1 = Math.max(...zs) + 1;
    const w = Math.ceil((x1 - x0) / STEP) + 1, h = Math.ceil((z1 - z0) / STEP) + 1;

    // a fine sheet over the green that knows how steep, how high and how far from the edge every corner is
    const at = new Float32Array(w * h * 3), info = new Float32Array(w * h * 3), index: number[] = [];
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const x = x0 + i * STEP, z = z0 + j * STEP, y = land.height(x, z), k = j * w + i;
      const edge = besideLine([x, z], ring).far * (inside([x, z], hole.green) ? 1 : -1);
      at.set([x, y + 0.035, z], k * 3);
      info.set([slopeAt(land, x, z).slope, y, edge], k * 3);
      if (i < w - 1 && j < h - 1) index.push(k, k + w, k + 1, k + 1, k + w, k + w + 1);
    }
    const sheet = new THREE.BufferGeometry();
    sheet.setAttribute('position', new THREE.BufferAttribute(at, 3));
    sheet.setAttribute('info', new THREE.BufferAttribute(info, 3));
    sheet.setIndex(index);
    const paint = new THREE.Mesh(sheet, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6,
      uniforms: { stops: { value: SLOPE_STOPS.map((s) => s[0]) }, colors: { value: SLOPE_STOPS.map((s) => new THREE.Color().setStyle(s[1], THREE.LinearSRGBColorSpace)) } },
      vertexShader: 'attribute vec3 info; varying vec3 vInfo; void main() { vInfo = info; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        varying vec3 vInfo; uniform float stops[${SLOPE_STOPS.length}]; uniform vec3 colors[${SLOPE_STOPS.length}];
        void main() {
          vec3 c = colors[0];
          for (int i = 1; i < ${SLOPE_STOPS.length}; i++) c = mix(c, colors[i], clamp((vInfo.x - stops[i - 1]) / (stops[i] - stops[i - 1]), 0.0, 1.0));
          // one thin line for every step of height
          float line = vInfo.y / ${CONTOUR.toFixed(2)}, f = fwidth(line);
          float on = (1.0 - smoothstep(0.8, 1.8, abs(fract(line - 0.5) - 0.5) / max(f, 1e-5))) * (1.0 - smoothstep(0.3, 0.7, f));
          c = mix(c, vec3(1.0), on * 0.55);
          float rim = fwidth(vInfo.z);
          float a = smoothstep(-rim, rim, vInfo.z);
          // a clear edge around the whole green
          c = mix(vec3(1.0), c, smoothstep(0.10, 0.10 + rim * 1.5, vInfo.z));
          gl_FragColor = vec4(c, a * 0.8);
        }`,
    }));
    paint.renderOrder = 6;

    // the arrows, one every two metres where the ground isn't flat
    const spots: number[] = [], ways: number[] = [];
    for (let x = x0 + 1; x < x1; x += ARROWS) for (let z = z0 + 1; z < z1; z += ARROWS) {
      if (!inside([x, z], hole.green) || besideLine([x, z], ring).far < 0.7) continue;
      const { slope, way } = slopeAt(land, x, z);
      if (slope < 0.005) continue;
      spots.push(x, land.height(x, z) + 0.07, z);
      ways.push(way[0], way[1], slope, (Math.sin(x * 12.9 + z * 78.2) * 43758.5) % 1);
    }
    const arrow = new THREE.InstancedBufferGeometry();
    // a stem and a head, lying flat and pointing along x
    arrow.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.09, 0, 0.12, -0.09, 0, 0.12, 0.09, 0, -0.5, 0.09, 0, 0.1, -0.27, 0, 0.55, 0, 0, 0.1, 0.27, 0], 3));
    arrow.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6]);
    arrow.setAttribute('spot', new THREE.InstancedBufferAttribute(new Float32Array(spots), 3));
    arrow.setAttribute('way', new THREE.InstancedBufferAttribute(new Float32Array(ways), 4));
    const arrows = new THREE.Mesh(arrow, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -10, polygonOffsetUnits: -10,
      uniforms: { time: shared.time, moves: { value: still ? 0 : 1 } },
      vertexShader: /* glsl */ `
        attribute vec3 spot; attribute vec4 way; uniform float time, moves; varying float vShow;
        void main() {
          // steeper ones are longer and slide faster, each one starts at its own moment
          float t = fract(time * (0.055 + way.z * 1.75) + abs(way.w));
          float size = 0.75 + min(way.z, 0.06) * 14.0;
          float along = position.x * size + (t - 0.5) * 1.1 * moves;
          vec2 off = way.xy * along + vec2(-way.y, way.x) * position.y * size;
          vShow = mix(1.0, smoothstep(0.0, 0.25, t) * smoothstep(1.0, 0.7, t), moves);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(spot.x + off.x, spot.y - along * way.z, spot.z + off.y, 1.0);
        }`,
      fragmentShader: 'varying float vShow; void main() { gl_FragColor = vec4(0.05, 0.09, 0.07, 0.8 * vShow); }',
    }));
    arrows.frustumCulled = false;
    arrows.renderOrder = 7;
    this.group.add(paint, arrows);
  }

  // throws the last one away, a new course has new greens
  clear() {
    for (const o of this.group.children) if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); }
    this.group.clear();
    this.hole = null;
  }
}
