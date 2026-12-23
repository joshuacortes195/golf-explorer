import * as THREE from 'three';
import { LIGHT_GLSL, shared } from './shared.ts';

// the hole. the ground is one closed surface, so a modeled cup under it would never show. this is a flat disc that works out what
// you'd see looking down into it: soil at the top, the white liner, the bottom and the flagpole. sizes come from the modeled cup
export function buildCup() {
  return new THREE.Mesh(new THREE.CircleGeometry(0.054, 40).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    uniforms: shared,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    vertexShader: /* glsl */ `
      varying vec3 vAt; varying vec3 vIn; varying vec3 vEye;
      void main() {
        vIn = position;
        vEye = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;
        vAt = (modelMatrix * vec4(position, 1.0)).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(vAt, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      varying vec3 vAt; varying vec3 vIn; varying vec3 vEye;
      ${LIGHT_GLSL}
      const float R = 0.054, POLE = 0.0092, DEEP = 0.1046, LINER = 0.0254;
      void main() {
        vec3 d = normalize(vIn - vEye);
        float a = max(dot(d.xz, d.xz), 1e-6), b = dot(vIn.xz, d.xz);
        // where the line of sight meets the wall, or the bottom if that comes first
        float far = (-b + sqrt(max(0.0, b * b - a * (dot(vIn.xz, vIn.xz) - R * R)))) / a;
        far = min(far, DEEP / max(1e-4, -d.y));
        vec3 p = vIn + d * far, n = p.y < -DEEP + 0.001 ? vec3(0.0, 1.0, 0.0) : vec3(-p.xz / R, 0.0).xzy;
        vec3 paint = p.y > -LINER ? vec3(0.085, 0.055, 0.032) : vec3(0.72);
        // the pole goes on down into the hole
        float k = b * b - a * (dot(vIn.xz, vIn.xz) - POLE * POLE), near = (-b - sqrt(max(0.0, k))) / a;
        if (k > 0.0 && near > 0.0 && near < far) { p = vIn + d * near; n = vec3(p.x, 0.0, p.z) / POLE; paint = vec3(0.75); }
        // the sun only gets in where the way up to it leaves through the opening
        vec2 out2 = p.xz + sunDir.xz * (-p.y / sunDir.y);
        float sun = smoothstep(R, R * 0.93, length(out2)) * max(dot(n, sunDir), 0.0);
        vec3 color = paint * (sunColor * sun + ambientAt(vec3(0.0, 1.0, 0.0)) * mix(0.75, 0.16, clamp(-p.y / DEEP, 0.0, 1.0)));
        gl_FragColor = vec4(addHaze(color, vAt), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
}
