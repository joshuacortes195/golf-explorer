import { BALL_RADIUS, DEG } from './constants.ts';
import type { BallState } from './flight.ts';
import type { Turf } from './ground.ts';
import { add, cross, dot, len, scale, unit, type Vec3 } from './vec.ts';

// how much of the speed into the turf comes back out, penner's fit from the run of a golf ball (2002)
export function restitution(into: number): number {
  return into > 20 ? 0.12 : 0.51 - 0.0375 * into + 0.000903 * into * into;
}

// one bounce off a slope, penner's model. soft turf dents and leaves a small ramp in front of the ball, so the bounce acts
// like a hard one off ground tilted toward the ball by an angle that grows with speed and with how flat the ball comes in
export function bounce(ball: BallState, normal: Vec3, turf: Turf): BallState {
  const speed = len(ball.vel);
  const into = -dot(ball.vel, normal);
  if (into <= 0) return ball;
  // the part of the travel that runs along the ground
  const along = add(ball.vel, normal, into);
  const forward = unit(along);
  // penner's tilt: 15.4 degrees at haake's measured 18.6 m/s and 44.4 degrees from straight down, linear in both
  const fromDown = Math.atan2(len(along), into);
  const tilt = 15.4 * DEG * (speed / 18.6) * (fromDown / (44.4 * DEG));
  // penner used it down to 22 degrees off the ground, where the ramp is 1.6 times that angle. flatter than that nobody has
  // checked, so the ramp stays at 1.6 times and shrinks with it, or a skimming ball would jump straight up
  const theta = Math.min(tilt, 1.6 * (Math.PI / 2 - fromDown));
  const n = unit(add(scale(normal, Math.cos(theta)), forward, -Math.sin(theta)));

  const vn = -dot(ball.vel, n);
  const e = Math.min(0.85, restitution(vn) * turf.bounce);
  const slide = add(ball.vel, n, vn);
  // how fast the bottom of the ball rubs over the ground, travel plus spin
  const rub = add(slide, cross(ball.spin, scale(n, -BALL_RADIUS)));
  const rubSpeed = len(rub);
  // friction either stops the rubbing (the ball leaves rolling, takes 2/7 of it) or runs out before that and it leaves sliding
  const push = Math.min(turf.grip * (1 + e) * vn, (2 / 7) * rubSpeed);
  const kick = rubSpeed > 1e-9 ? scale(rub, -push / rubSpeed) : ([0, 0, 0] as Vec3);
  // the same push twists the ball, a solid ball has inertia 2/5 m r^2
  const twist = scale(cross(scale(n, -BALL_RADIUS), kick), 5 / (2 * BALL_RADIUS * BALL_RADIUS));
  // tiny hops are really rolling over lumps, so the grass drags on them just like on a rolling ball: 5/7 of the rolling
  // friction times the push from the ground. without it a ball could hop down a bank forever. real landings don't get this,
  // penner's numbers already cover them
  const small = Math.min(1, Math.max(0, (3 - vn) / 2));
  const after = add(slide, kick);
  const go = len(after);
  const drag = Math.min(go, small * (5 / 7) * turf.roll * (1 + e) * vn);
  return {
    pos: ball.pos,
    vel: add(go > 1e-9 ? scale(after, 1 - drag / go) : after, n, e * vn),
    spin: add(ball.spin, twist),
  };
}
