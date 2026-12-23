import { swing, type Club, type Launch } from './clubs.ts';
import type { Ground } from './ground.ts';
import { landingSpot } from './shot.ts';
import type { Vec3 } from './vec.ts';

// where a shot should come down: the middle, how far it can stray along the shot and across it (metres), and its heading
export type LandingZone = { middle: Vec3; long: number; wide: number; heading: number; carry: number; path: Vec3[] };

// no swing is perfect, so every shot gets a small random miss. these sizes are picked to be fun, they're not measured.
// the ellipse shows two standard deviations, about 86 percent of shots land in it
const LONG = 0.045;
const WIDE = 0.042;

export function landingZone(from: Vec3, club: Club, power: number, heading: number, ground: Ground, wind: Vec3): LandingZone {
  const path: Vec3[] = [];
  const middle = landingSpot(from, swing(club, power, heading), ground, wind, 0.01, path);
  path.push(middle);
  const carry = Math.hypot(middle[0] - from[0], middle[2] - from[2]);
  // wind bends the shot, so the ellipse points from the ball to where it really lands
  const way = carry > 0.5 ? Math.atan2(middle[0] - from[0], -(middle[2] - from[2])) : heading;
  return { middle, long: 0.6 + LONG * carry, wide: 0.6 + WIDE * carry, heading: way, carry, path };
}

// a normal random number from two plain ones
const bell = (random: () => number) => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());

// the swing that really happens: the aimed one with a bit of miss in speed and direction
export function humanSwing(club: Club, power: number, heading: number, zone: LandingZone, random: () => number): Launch {
  const clean = swing(club, power, heading);
  if (zone.carry < 1) return clean;
  // carry grows with about the 1.6th power of ball speed for these clubs
  const speed = clean.speed * (1 + (bell(random) * zone.long) / 2 / (1.6 * zone.carry));
  return { ...clean, speed, heading: heading + (bell(random) * zone.wide) / 2 / zone.carry };
}

// share of full power that carries this far from here, found by halving
export function powerFor(distance: number, from: Vec3, club: Club, heading: number, ground: Ground, wind: Vec3): number {
  let lo = 0.2, hi = 1;
  for (let i = 0; i < 9; i++) {
    const mid = (lo + hi) / 2;
    const p = landingSpot(from, swing(club, mid, heading), ground, wind, 0.02);
    if (Math.hypot(p[0] - from[0], p[2] - from[2]) < distance) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

