import * as THREE from 'three';
import { shared } from './shared.ts';

// makes a flag's cloth flap. it's held still along the pole and moves more toward the loose end
export function wave(material: THREE.Material, breeze: { value: number }) {
  if (material.userData.waves) return;
  material.userData.waves = true;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.time = shared.time;
    shader.uniforms.breeze = breeze;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float time, breeze;')
      .replace('#include <begin_vertex>', /* glsl */ `#include <begin_vertex>
        float loose = clamp(position.x / 0.49, 0.0, 1.0);
        float run = position.x * 13.0 - time * (4.0 + 5.0 * breeze) + position.y * 2.0;
        transformed.z += sin(run) * loose * 0.055 * breeze;
        transformed.y += (cos(run * 0.6) * 0.012 - 0.05 * (1.0 - min(1.0, breeze))) * loose * loose;`);
  };
  material.customProgramCacheKey = () => 'flag';
  material.needsUpdate = true;
}
