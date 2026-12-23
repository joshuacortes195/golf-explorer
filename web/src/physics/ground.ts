import type { Vec3 } from './vec.ts';

// what the ground under a point is made of, the same numbers as the course files
export const Surface = {
  Rough: 0, Fairway: 1, Green: 2, Tee: 3, Bunker: 4, Water: 5, Path: 6, Woods: 7, Outside: 8,
} as const;
export type SurfaceId = (typeof Surface)[keyof typeof Surface];

export const SURFACE_NAMES = [
  'Rough', 'Fairway', 'Green', 'Tee', 'Bunker', 'Water', 'Cart path', 'Woods', 'Out of bounds',
] as const;

// everything a shot needs to know about the world. the course gives the real one, tests make simple ones
export type Ground = {
  height(x: number, z: number): number;
  // points straight out of the ground, length one
  normal(x: number, z: number): Vec3;
  surface(x: number, z: number): SurfaceId;
  // extra slowing from leaves at this spot, 1/m. zero in the open
  leaves?(x: number, y: number, z: number): number;
};

// ball speed leaving a stimpmeter, from penner, the physics of putting (2002)
export const STIMP_SPEED = 1.83;
const FOOT = 0.3048;

// rolling friction that makes a ball off a stimpmeter roll exactly that many feet on flat ground.
// a rolling ball slows at 5/7 * friction * g, and speed squared over twice that is the distance
export function stimpToFriction(feet: number): number {
  return (STIMP_SPEED * STIMP_SPEED) / (2 * feet * FOOT) / ((5 / 7) * 9.81);
}

// how each surface treats a ball. bounce scales penner's turf bounce, grip is sliding friction, roll is rolling friction
export type Turf = { bounce: number; grip: number; roll: number };

// grip 0.4 on grass is daish's number, used by penner. penner also rolls a ball on fairway with a green's 0.131 and says the
// real one is higher. the other rolling and bounce numbers here are picked by feel, there's no published table for them
const TURF: Record<SurfaceId, Turf> = {
  [Surface.Rough]: { bounce: 0.75, grip: 0.45, roll: 0.55 },
  [Surface.Fairway]: { bounce: 1, grip: 0.4, roll: 0.2 },
  [Surface.Green]: { bounce: 1, grip: 0.4, roll: 0.0784 },
  [Surface.Tee]: { bounce: 1, grip: 0.4, roll: 0.2 },
  [Surface.Bunker]: { bounce: 0.2, grip: 0.6, roll: 1.3 },
  [Surface.Water]: { bounce: 0, grip: 0, roll: 1 },
  [Surface.Path]: { bounce: 1.7, grip: 0.3, roll: 0.06 },
  [Surface.Woods]: { bounce: 0.6, grip: 0.45, roll: 0.7 },
  [Surface.Outside]: { bounce: 0.75, grip: 0.45, roll: 0.55 },
};

// the numbers for one surface, with the greens set to the asked for speed
export function turf(surface: SurfaceId, stimp: number): Turf {
  const t = TURF[surface];
  return surface === Surface.Green ? { ...t, roll: stimpToFriction(stimp) } : t;
}
