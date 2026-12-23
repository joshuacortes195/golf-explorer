import { DEG, MPH, RPM, YARD } from './constants.ts';

// one club: what the ball does off the face with a full swing. speed mph, launch degrees, spin rpm, carry yards
export type Club = {
  id: string;
  name: string;
  short: string;
  // the 3d model file name
  model: string;
  speed: number;
  launch: number;
  spin: number;
  // the published carry for those launch numbers, null when there isn't one
  carry: number | null;
};

// pga tour averages from the table trackman hands out ("pga tour averages yards")
export const PUBLISHED: readonly (Omit<Club, 'model'> & { carry: number; height: number; land: number })[] = [
  { id: 'driver', name: 'Driver', short: 'D', speed: 167, launch: 10.9, spin: 2686, carry: 275, height: 32, land: 38 },
  { id: 'wood3', name: '3 wood', short: '3W', speed: 158, launch: 9.2, spin: 3655, carry: 243, height: 30, land: 43 },
  { id: 'wood5', name: '5 wood', short: '5W', speed: 152, launch: 9.4, spin: 4350, carry: 230, height: 31, land: 47 },
  { id: 'hybrid', name: 'Hybrid', short: 'H', speed: 146, launch: 10.2, spin: 4437, carry: 225, height: 29, land: 47 },
  { id: 'iron3', name: '3 iron', short: '3', speed: 142, launch: 10.4, spin: 4630, carry: 212, height: 27, land: 46 },
  { id: 'iron4', name: '4 iron', short: '4', speed: 137, launch: 11.0, spin: 4836, carry: 203, height: 28, land: 48 },
  { id: 'iron5', name: '5 iron', short: '5', speed: 132, launch: 12.1, spin: 5361, carry: 194, height: 31, land: 49 },
  { id: 'iron6', name: '6 iron', short: '6', speed: 127, launch: 14.1, spin: 6231, carry: 183, height: 30, land: 50 },
  { id: 'iron7', name: '7 iron', short: '7', speed: 120, launch: 16.3, spin: 7097, carry: 172, height: 32, land: 50 },
  { id: 'iron8', name: '8 iron', short: '8', speed: 115, launch: 18.1, spin: 7998, carry: 160, height: 31, land: 50 },
  { id: 'iron9', name: '9 iron', short: '9', speed: 109, launch: 20.4, spin: 8647, carry: 148, height: 30, land: 51 },
  { id: 'pw', name: 'Pitching wedge', short: 'PW', speed: 102, launch: 24.2, spin: 9304, carry: 136, height: 29, land: 52 },
];

// which model stands in for each club, there are fewer models than clubs
const MODELS: Record<string, string> = {
  driver: 'driver', wood3: 'wood3', wood5: 'wood3', hybrid: 'hybrid4', iron3: 'iron5', iron4: 'iron5', iron5: 'iron5',
  iron6: 'iron7', iron7: 'iron7', iron8: 'iron9', iron9: 'iron9', pw: 'wedge56',
};

// the bag you play with. the 56 wedge and the putter have no published row, so their carry stays empty. the wedge's launch
// numbers are my own guess, a step past the pitching wedge
export const BAG: readonly Club[] = [
  ...PUBLISHED.map(({ height: _h, land: _l, ...c }) => ({ ...c, model: MODELS[c.id] })),
  { id: 'wedge56', name: 'Wedge 56°', short: '56', model: 'wedge56', speed: 85, launch: 29, spin: 9800, carry: null },
  { id: 'putter', name: 'Putter', short: 'P', model: 'putter', speed: 0, launch: 0, spin: 0, carry: null },
];

export const isPutter = (club: Club) => club.id === 'putter';

// what a swing hands to the ball. heading is radians clockwise from north
export type Launch = { speed: number; launch: number; spin: number; heading: number };

// a swing at some share of full ball speed. spin drops along with speed
export function swing(club: Club, power: number, heading: number): Launch {
  return { speed: club.speed * MPH * power, launch: club.launch * DEG, spin: club.spin * RPM * power, heading };
}

export const toYards = (m: number) => m / YARD;
