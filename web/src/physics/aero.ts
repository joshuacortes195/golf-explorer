import { BALL_RADIUS } from './constants.ts';

// drag and lift of a spinning golf ball, against the spin factor S = spin * radius / speed. two published sources, and nothing
// in here is tuned to make a carry distance come out right.
// up to S = 0.217: the usga's indoor test range shots, 43 of them, printed with their numbers in us patent 6,186,002. each
// point below is the average of one group of shots.
// past that: my own readings of bearman and harvey's wind tunnel curves, figures 23 and 24 in mehta, aerodynamics of sports
// balls (1985)
type Point = readonly [number, number];
export const USGA_DRAG: readonly Point[] = [[0, 0.23], [0.044, 0.231], [0.09, 0.231], [0.153, 0.256], [0.217, 0.304]];
const LIFT: readonly Point[] = [
  [0, 0], [0.044, 0.115], [0.09, 0.147], [0.153, 0.212], [0.217, 0.277],
  [0.35, 0.317], [0.45, 0.368], [0.63, 0.415], [0.97, 0.46],
];
// with a lot of spin the drag also depends on speed (first number, m/s). each curve stops where the measuring stopped, past
// that it stays flat. they all start at the usga's last point so the two sources join up
const SPUN_DRAG: readonly (readonly [number, readonly Point[]])[] = [
  [14, [[0.217, 0.304], [0.3, 0.365], [0.46, 0.407], [0.577, 0.409], [0.69, 0.515], [0.985, 0.555]]],
  [21.9, [[0.217, 0.304], [0.295, 0.358], [0.393, 0.409], [0.49, 0.455], [0.63, 0.464]]],
  [30.5, [[0.217, 0.304], [0.2825, 0.337], [0.353, 0.38], [0.452, 0.4]]],
  [39, [[0.217, 0.304], [0.276, 0.338], [0.353, 0.36]]],
  [47.2, [[0.217, 0.304], [0.292, 0.335]]],
];
// a slow ball without spin has more drag, the air stops hugging it. extra drag at 14, 21.9 and 30.5 m/s, from the left edge of
// figure 24. it's gone by S = 0.2
const SLOW: readonly Point[] = [[14, 0.235], [21.9, 0.09], [30.5, 0]];

// reads a table with straight lines between its points, flat past both ends
function read(table: readonly Point[], x: number): number {
  if (x <= table[0][0]) return table[0][1];
  for (let i = 1; i < table.length; i++) {
    const [x1, y1] = table[i];
    if (x > x1) continue;
    const [x0, y0] = table[i - 1];
    return y0 + ((x - x0) / (x1 - x0)) * (y1 - y0);
  }
  return table[table.length - 1][1];
}

// drag past the usga's range, blended between the two measured speeds on either side
function spunDrag(s: number, speed: number): number {
  let i = 0;
  while (i < SPUN_DRAG.length - 1 && SPUN_DRAG[i + 1][0] < speed) i++;
  const [v0, a] = SPUN_DRAG[i], [v1, b] = SPUN_DRAG[Math.min(SPUN_DRAG.length - 1, i + 1)];
  const t = v1 > v0 ? Math.min(1, Math.max(0, (speed - v0) / (v1 - v0))) : 0;
  return read(a, s) * (1 - t) + read(b, s) * t;
}

export type AeroLaw = (speed: number, spin: number) => { drag: number; lift: number };

// drag and lift coefficients at this speed (m/s) and spin (rad/s)
export const measuredAero: AeroLaw = (speed, spin) => {
  const s = speed > 1e-6 ? (spin * BALL_RADIUS) / speed : 0;
  const drag = s > 0.217 ? spunDrag(s, speed) : read(USGA_DRAG, s) + read(SLOW, speed) * Math.max(0, 1 - s / 0.2);
  return { drag, lift: read(LIFT, s) };
};

// no air at all, for checking the flight against the exact formula
export const vacuum: AeroLaw = () => ({ drag: 0, lift: 0 });

// spin dies off as rate = -0.00002 * spin * speed / radius, the constant from smits and smith (1994)
export const SPIN_DECAY = 2e-5;
