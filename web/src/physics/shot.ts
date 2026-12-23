import type { AeroLaw } from './aero.ts';
import { bounce } from './bounce.ts';
import type { Launch } from './clubs.ts';
import { GRAVITY, HOLE_RADIUS } from './constants.ts';
import { flyStep, type BallState } from './flight.ts';
import { Surface, turf, type Ground } from './ground.ts';
import { rests, rollStep } from './roll.ts';
import { add, dot, len, scale, type Vec3 } from './vec.ts';

// fixed steps: 4 ms in the air, 2 ms on the ground. halving them moves a drive by well under a centimetre (see the tests)
export const FLY_DT = 0.004;
export const ROLL_DT = 0.002;
// a bounce lower than this counts as rolling, penner's 5 mm
const ROLL_HEIGHT = 0.005;
// faster than about this a dead centre putt skips over the hole, from holmes (1991). a putt nearer the edge has less hole to
// fall into, so it has to be slower. how fast that drops off is my own simple curve, his is more involved
export const CAPTURE_SPEED = 1.6;
// nothing takes longer than this, it stops a ball that would creep forever
const MAX_TIME = 60;

export type ShotOptions = {
  wind?: Vec3;
  stimp?: number;
  // where the hole is, no hole when it's missing
  hole?: [number, number];
  aero?: AeroLaw;
  dt?: number;
};

export type ShotEnd = 'rest' | 'water' | 'outside' | 'holed';

// one saved point of the path, for drawing
export type PathPoint = { t: number; pos: Vec3; phase: 'air' | 'ground' };

export type Shot = {
  path: PathPoint[];
  end: ShotEnd;
  // straight distance over the ground to the first landing and to the finish, metres
  carry: number;
  total: number;
  landing: Vec3;
  final: Vec3;
  // highest point above where it was hit
  apex: number;
  // angle down into the ground at the first landing, radians
  landAngle: number;
  // last dry, in bounds spot the ball was over, for a drop
  lastGood: Vec3;
};

// turns launch numbers into a moving, spinning ball. backspin's axis points to the right of the shot
export function launchBall(from: Vec3, l: Launch): BallState {
  const fx = Math.sin(l.heading), fz = -Math.cos(l.heading);
  const c = Math.cos(l.launch);
  return {
    pos: from,
    vel: [fx * c * l.speed, Math.sin(l.launch) * l.speed, fz * c * l.speed],
    spin: [-fz * l.spin, 0, fx * l.spin],
  };
}

// finds where the step crossed the ground by halving it, so a fast ball never ends up under it
function findContact(a: BallState, dt: number, step: (s: BallState, dt: number) => BallState, ground: Ground) {
  let lo = 0, hi = dt;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    const p = step(a, mid).pos;
    if (p[1] > ground.height(p[0], p[2])) lo = mid;
    else hi = mid;
  }
  return { state: step(a, lo), time: lo };
}

// plays a whole shot from the hit until the ball stops
export function playShot(from: Vec3, launch: Launch, ground: Ground, options: ShotOptions = {}): Shot {
  const { wind = [0, 0, 0], stimp = 10, hole, aero, dt = FLY_DT } = options;
  const rollDt = Math.min(ROLL_DT, dt);
  const start: Vec3 = [from[0], ground.height(from[0], from[2]), from[2]];
  let ball = launchBall(start, launch);
  let t = 0;
  let apex = 0;
  let landing: Vec3 | null = null;
  let landAngle = 0;
  let lastGood = start;
  let end: ShotEnd = 'rest';
  let rolling = launch.launch === 0;
  const path: PathPoint[] = [{ t: 0, pos: start, phase: rolling ? 'ground' : 'air' }];
  let saved = 0;

  // keeps about 60 points a second for the picture
  const save = (force = false) => {
    if (!force && t - saved < 1 / 60) return;
    saved = t;
    path.push({ t, pos: ball.pos, phase: rolling ? 'ground' : 'air' });
  };
  const fly = (s: BallState, h: number) =>
    flyStep(s, h, { wind, aero, leaves: ground.leaves?.(s.pos[0], s.pos[1], s.pos[2]) });
  // true when the ball is on ground it can be played from, and remembers the last such spot
  const playable = () => {
    const s = ground.surface(ball.pos[0], ball.pos[2]);
    if (s === Surface.Water || s === Surface.Outside) return false;
    lastGood = [ball.pos[0], ground.height(ball.pos[0], ball.pos[2]), ball.pos[2]];
    return true;
  };

  while (t < MAX_TIME) {
    if (!rolling) {
      const next = fly(ball, dt);
      const floor = ground.height(next.pos[0], next.pos[2]);
      apex = Math.max(apex, next.pos[1] - start[1]);
      if (next.pos[1] > floor) {
        ball = next;
        t += dt;
        playable();
        save();
        continue;
      }
      // hit the ground somewhere inside this step
      const contact = findContact(ball, dt, fly, ground);
      ball = contact.state;
      t += contact.time;
      const [x, , z] = ball.pos;
      const normal = ground.normal(x, z);
      const surface = ground.surface(x, z);
      if (!landing) {
        landing = [x, ground.height(x, z), z];
        landAngle = Math.atan2(-ball.vel[1], Math.hypot(ball.vel[0], ball.vel[2]));
      }
      if (surface === Surface.Water) { end = 'water'; save(true); break; }
      ball = bounce(ball, normal, turf(surface, stimp));
      ball.pos = [x, ground.height(x, z), z];
      // too low a hop to bounce again, so it rolls from here
      const up = dot(ball.vel, normal);
      if ((up * up) / (2 * GRAVITY) < ROLL_HEIGHT) {
        rolling = true;
        ball.vel = add(ball.vel, normal, -up);
      } else {
        // lifted a hair off the ground, so the next step doesn't find the same contact again
        ball.pos = add(ball.pos, normal, 1e-4);
        ball.pos[1] = Math.max(ball.pos[1], ground.height(ball.pos[0], ball.pos[2]) + 1e-5);
      }
      save(true);
      continue;
    }

    // rolling along the ground
    const [x, , z] = ball.pos;
    const normal = ground.normal(x, z);
    const surface = ground.surface(x, z);
    if (surface === Surface.Water) { end = 'water'; save(true); break; }
    const friction = turf(surface, stimp).roll;
    const speed = len(ball.vel);
    if (hole && speed < CAPTURE_SPEED && Math.hypot(x - hole[0], z - hole[1]) < HOLE_RADIUS
      && speed < CAPTURE_SPEED * (1 - (offLine(ball, hole) / HOLE_RADIUS) ** 2)) {
      end = 'holed';
      ball.pos = [hole[0], ground.height(hole[0], hole[1]), hole[1]];
      save(true);
      break;
    }
    if (speed === 0 && rests(normal, friction)) break;
    const vel = rollStep(ball.vel, normal, friction, rollDt);
    if (len(vel) === 0 && rests(normal, friction)) { save(true); break; }
    const nx = x + vel[0] * rollDt, nz = z + vel[2] * rollDt;
    // the ground falls away faster than gravity can pull the ball down, like over a bunker lip, so it flies again
    if (speed > 1.5 && (vel[1] - ball.vel[1]) / rollDt < -1.5 * GRAVITY) {
      rolling = false;
      ball = { ...ball, pos: [x, ground.height(x, z) + 1e-4, z] };
      continue;
    }
    ball = { pos: [nx, ground.height(nx, nz), nz], vel, spin: scale(ball.spin, 0) };
    t += rollDt;
    playable();
    save();
  }

  // a ball that stopped past the edge gets a drop too
  const final = ball.pos;
  if (end === 'rest' && ground.surface(final[0], final[2]) === Surface.Outside) end = 'outside';
  path.push({ t, pos: final, phase: 'ground' });
  const flat = (p: Vec3) => Math.hypot(p[0] - start[0], p[2] - start[2]);
  const land = landing ?? start;
  return { path, end, carry: flat(land), total: flat(final), landing: land, final, apex, landAngle, lastGood };
}

// how far to the side of the hole's middle the ball is headed
function offLine({ pos, vel }: BallState, hole: [number, number]): number {
  const v = Math.hypot(vel[0], vel[2]);
  return v < 1e-6 ? 0 : Math.abs((pos[0] - hole[0]) * vel[2] - (pos[2] - hole[1]) * vel[0]) / v;
}

// just the flight, for aiming: where the ball first comes down. path collects the points on the way when it's given
export function landingSpot(from: Vec3, launch: Launch, ground: Ground, wind: Vec3, dt = 0.01, path?: Vec3[]): Vec3 {
  let ball = launchBall([from[0], ground.height(from[0], from[2]), from[2]], launch);
  const step = (s: BallState, h: number) => flyStep(s, h, { wind });
  for (let t = 0; t < 20; t += dt) {
    const next = step(ball, dt);
    path?.push(ball.pos);
    if (next.pos[1] <= ground.height(next.pos[0], next.pos[2])) return findContact(ball, dt, step, ground).state.pos;
    ball = next;
  }
  return ball.pos;
}

// ball speed that rolls this far on flat ground at this green speed
export function puttSpeed(distance: number, stimp: number): number {
  return Math.sqrt(2 * (5 / 7) * turf(Surface.Green, stimp).roll * GRAVITY * Math.max(0, distance));
}
