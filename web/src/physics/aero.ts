import { AIR_DENSITY, AIR_VISCOSITY, BALL_RADIUS } from './constants.ts';

// drag and lift of a spinning golf ball, against the spin factor S = spin * radius / speed.
// lift and the drag from S = 0.2 up are readings of the bearman and harvey (1976) wind tunnel curves.
// the drag under S = 0.2 is lower than theirs, about 0.21 with no spin, since lyu and others (2018) measured
// close to 0.2 on current balls. nothing in here is tuned to make a carry distance come out right
const DRAG: readonly (readonly [number, number])[] = [
  [0, 0.21], [0.05, 0.215], [0.1, 0.228], [0.2, 0.29], [0.3, 0.338], [0.45, 0.38], [0.9, 0.42],
];
const LIFT: readonly (readonly [number, number])[] = [
  [0, 0], [0.02, 0.1], [0.05, 0.126], [0.1, 0.162], [0.2, 0.248], [0.3, 0.313], [0.45, 0.36], [0.9, 0.42],
];

// reads a table with straight lines between its points, flat past both ends
function read(table: readonly (readonly [number, number])[], x: number): number {
  if (x <= table[0][0]) return table[0][1];
  for (let i = 1; i < table.length; i++) {
    const [x1, y1] = table[i];
    if (x > x1) continue;
    const [x0, y0] = table[i - 1];
    return y0 + ((x - x0) / (x1 - x0)) * (y1 - y0);
  }
  return table[table.length - 1][1];
}

// at low reynolds numbers the air stops hugging the ball and drag climbs toward the 0.5 of a smooth ball. a ball without spin
// gets there near 7e4, but bearman and harvey's spinning ball keeps its drag down to about 5e4, and every real shot spins.
// that's under 20 m/s, so only chips ever feel it
const RE_LOW = 3e4;
const RE_HIGH = 5.5e4;

export type AeroLaw = (speed: number, spin: number) => { drag: number; lift: number };

// drag and lift coefficients at this speed (m/s) and spin (rad/s)
export const measuredAero: AeroLaw = (speed, spin) => {
  const s = speed > 1e-6 ? (spin * BALL_RADIUS) / speed : 0;
  const re = (AIR_DENSITY * speed * 2 * BALL_RADIUS) / AIR_VISCOSITY;
  const slow = Math.min(1, Math.max(0, (RE_HIGH - re) / (RE_HIGH - RE_LOW)));
  return { drag: read(DRAG, s) + slow * (0.5 - read(DRAG, s)), lift: read(LIFT, s) };
};

// no air at all, for checking the flight against the exact formula
export const vacuum: AeroLaw = () => ({ drag: 0, lift: 0 });

// spin dies off as rate = -0.00002 * spin * speed / radius, the constant from smits and smith (1994)
export const SPIN_DECAY = 2e-5;
