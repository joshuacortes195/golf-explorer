import { AIR_DENSITY, BALL_AREA, BALL_MASS, BALL_RADIUS, GRAVITY } from './constants.ts';
import { SPIN_DECAY, measuredAero, type AeroLaw } from './aero.ts';
import { add, cross, len, scale, type Vec3 } from './vec.ts';

// the ball at one moment: where it is, how fast it moves, and its spin (axis times rate, right hand rule)
export type BallState = { pos: Vec3; vel: Vec3; spin: Vec3 };

// what the air does to the ball. leaves is the extra slowing inside a tree crown, 1/m
export type Air = { wind: Vec3; aero?: AeroLaw; leaves?: number };

// how fast speed and spin are changing right now
function rates(vel: Vec3, spin: Vec3, air: Air): { acc: Vec3; spinRate: Vec3 } {
  // only the speed through the air matters for drag and lift
  const rel = add(vel, air.wind, -1);
  const speed = len(rel);
  const rate = len(spin);
  const { drag, lift } = (air.aero ?? measuredAero)(speed, rate);
  const k = (0.5 * AIR_DENSITY * BALL_AREA) / BALL_MASS;
  // drag pulls straight back, lift pushes along spin x travel
  let acc: Vec3 = [0, -GRAVITY, 0];
  acc = add(acc, rel, -(k * drag + (air.leaves ?? 0)) * speed);
  const side = cross(spin, rel);
  const sideLen = len(side);
  if (sideLen > 1e-9) acc = add(acc, side, (k * lift * speed * speed) / sideLen);
  return { acc, spinRate: scale(spin, (-SPIN_DECAY * speed) / BALL_RADIUS) };
}

// moves the ball through the air by one fixed step, classic fourth order runge kutta
export function flyStep(s: BallState, dt: number, air: Air): BallState {
  const k1 = rates(s.vel, s.spin, air);
  const v2 = add(s.vel, k1.acc, dt / 2);
  const k2 = rates(v2, add(s.spin, k1.spinRate, dt / 2), air);
  const v3 = add(s.vel, k2.acc, dt / 2);
  const k3 = rates(v3, add(s.spin, k2.spinRate, dt / 2), air);
  const v4 = add(s.vel, k3.acc, dt);
  const k4 = rates(v4, add(s.spin, k3.spinRate, dt), air);
  // the four guesses mixed 1 2 2 1
  const mix = (a: Vec3, b: Vec3, c: Vec3, d: Vec3): Vec3 =>
    scale(add(add(add(a, b, 2), c, 2), d), 1 / 6);
  return {
    pos: add(s.pos, mix(s.vel, v2, v3, v4), dt),
    vel: add(s.vel, mix(k1.acc, k2.acc, k3.acc, k4.acc), dt),
    spin: add(s.spin, mix(k1.spinRate, k2.spinRate, k3.spinRate, k4.spinRate), dt),
  };
}
