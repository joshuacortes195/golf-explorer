import { GRAVITY } from './constants.ts';
import { add, dot, len, scale, type Vec3 } from './vec.ts';

// true when a still ball stays put here: the slope's pull is weaker than the rolling friction
export function rests(normal: Vec3, friction: number): boolean {
  return Math.hypot(normal[0], normal[2]) / normal[1] <= friction;
}

// one fixed step of rolling. the slope pulls the ball downhill and the grass drags against the way it's going, both times
// 5/7 because part of the push goes into turning the ball
export function rollStep(vel: Vec3, normal: Vec3, friction: number, dt: number): Vec3 {
  const g: Vec3 = [0, -GRAVITY, 0];
  // gravity with the part into the ground taken out
  const downhill = scale(add(g, normal, -dot(g, normal)), 5 / 7);
  const drag = (5 / 7) * friction * GRAVITY * normal[1];
  // speed along the ground only
  let v = add(vel, normal, -dot(vel, normal));
  v = add(v, downhill, dt);
  const speed = len(v);
  // friction can stop the ball but never push it backwards
  return speed <= drag * dt ? [0, 0, 0] : scale(v, 1 - (drag * dt) / speed);
}
