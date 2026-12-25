import { DEG, MPH, RPM } from '../physics/constants.ts';
import { Surface, type Ground } from '../physics/ground.ts';
import { playShot } from '../physics/shot.ts';
import { headsOf, shaftsOf, startBuild, type Build } from './build.ts';
import { GRIPS, type Head, type Kind, type Shaft } from './catalog.ts';

// club fitting: takes your measurements and launch monitor numbers and picks clubs from the shelves. the charts are other
// people's and say so, the rest is my own rule of thumb and says that too

export const CHARTS = {
  ping: { name: "PING's color code chart", from: 'https://www.tgw.com/golf-guide/how-to-read-the-ping-color-code-chart/' },
  launch: { name: "True Spec Golf's launch chart", from: 'https://golf.com/gear/swing-speed-optimal-trackman-numbers-to-hit-your-drives-farther/' },
  flex: { name: "Fairway Jockey's flex chart", from: 'https://golf.com/gear/shafts/right-shaft-flex-swing-speed-chart/' },
  grip: { name: "Golf Pride's size chart", from: 'https://www.golfpride.com/grips/mcc/' },
} as const;

// every number someone can give, and what counts as a real one. inches, mph, degrees, rpm
export const FIELDS = {
  height: [60, 80], wrist: [29, 40], hand: [5, 11],
  driverSpeed: [50, 140], driverBall: [70, 210], driverLaunch: [0, 30], driverSpin: [1000, 7000], driverLoft: [7, 14],
  ironSpeed: [40, 115], ironAttack: [-12, 5],
} as const satisfies Record<string, readonly [number, number]>;
export type Field = keyof typeof FIELDS;
export type Player = Partial<Record<Field, number>> & {
  // which iron the iron speed is from
  iron: '6' | '7';
  lefty: boolean;
  miss: 'left' | 'none' | 'right';
  feel: 'help' | 'middle' | 'control';
  ground: 'soft' | 'normal' | 'firm';
  brand: string;
};
export const NOBODY: Player = { iron: '7', lefty: false, miss: 'none', feel: 'middle', ground: 'normal', brand: '' };
export const fits = (field: Field, v: number) => Number.isFinite(v) && v >= FIELDS[field][0] && v <= FIELDS[field][1];

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
// reads a line drawn as corner points
const along = (line: readonly (readonly [number, number])[], at: number) => {
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = line[i - 1], [bx, by] = line[i];
    if (at <= bx || i === line.length - 1) return ay + ((clamp(at, line[0][0], bx) - ax) / (bx - ax)) * (by - ay);
  }
  return line[0][1];
};

// ping's chart, measured off the picture. across is inches over 5 foot, with each height taking up one column.
// this is the middle of the black band, every inch above it is a degree more upright
const BLACK = [[0, 30.42], [7, 33.71], [13, 33.95], [20, 36.94]] as const;
// the highlighted band down the middle: its two edges, wrist to floor first
const LEFT = [[29.2, 0.2], [35.21, 7], [36.44, 13], [40, 18.2]] as const;
const RIGHT = [[29, 2.1], [32.24, 7], [33.45, 13], [39.63, 20]] as const;

// the row of lengths along the top of the chart, inches
const lengthAt = (x: number) => (x < 2 ? -1.5 : x < 4 ? -1 : x < 7 ? -0.5 : x <= 13 ? 0 : x < 16 ? 0.5 : x < 18 ? 1 : 1.5);

// iron length and lie from height and wrist to floor, both in inches
export function pingChart(height: number, wrist: number): { longer: number; upright: number } {
  const w = clamp(wrist, 29, 40);
  // a spot outside the band slides sideways to its edge, the way the chart says to
  const x = clamp(height - 60 + 0.5, along(LEFT, w), along(RIGHT, w));
  return { longer: lengthAt(x), upright: clamp(Math.round(w - along(BLACK, x)), -4, 5) };
}

// where a drive should launch and spin for how fast you swing, true spec's chart
export type Window = { launch: readonly [number, number]; spin: readonly [number, number] };
export function windowFor(speed: number): Window {
  const v = Math.round(speed);
  if (v > 105) return { launch: [10, 16], spin: [1750, 2300] };
  if (v >= 97) return { launch: [12, 16], spin: [2000, 2500] };
  if (v >= 84) return { launch: [13, 16], spin: [2400, 2700] };
  return { launch: [14, 19], spin: [2600, 2900] };
}

export type FlexClass = 0 | 1 | 2 | 3;
export const FLEX_NAMES = ['senior', 'regular', 'stiff', 'extra stiff'] as const;
// fairway jockey's chart, by driver speed. its ladies and tour rows have no shafts on my shelves, so they use the closest one
export const flexFor = (speed: number): FlexClass => (speed < 75 ? 0 : speed < 90 ? 1 : speed < 105 ? 2 : 3);
// every maker writes flex its own way, this puts them on one scale
export function flexClass(name: string): FlexClass {
  if (/^(soft|senior|r2|a\b)|f2$/i.test(name) || name === '5.0') return 0;
  if (/^(x|tx)/i.test(name) || name === '6.5' || name === '7.0') return 3;
  if (/^s(?!r)/i.test(name) || /f4$/i.test(name) || name === '6.0') return 2;
  return 1;
}

// golf pride's sizes by hand length, wrist crease to the tip of the longest finger
export const gripFor = (hand: number) => (hand <= 6.5 ? 'Undersize' : hand <= 7.5 ? 'Standard' : hand <= 9 ? 'Midsize' : 'Jumbo');

const flat: Ground = { height: () => 0, normal: () => [0, 1, 0], surface: () => Surface.Fairway };
// how far a drive with these numbers carries, from the same ball flight the course uses. metres
const carry = (ball: number, launch: number, spin: number) =>
  playShot([0, 0, 0], { speed: ball * MPH, launch: launch * DEG, spin: spin * RPM, heading: 0 }, flat).carry;

// the shaft that's closest in weight and launch, out of the ones that come in the right flex
function shaftFor(kind: Kind, flex: FlexClass, grams: number, launch?: 'high' | 'low'): { shaft: Shaft; flex: number; exact: boolean } {
  const all = shaftsOf(kind).flatMap((shaft) => shaft.flexes.map((x, i) => {
    const off = Math.abs(flexClass(x.name) - flex);
    // a shaft that says "mid to high" helps a bit less than one that says "high"
    const words = shaft.launch ?? '';
    const wrong = !launch ? 0 : words === launch ? 0 : words.includes(launch) ? 3 : 10;
    return { shaft, flex: i, off, score: off * 1000 + Math.abs(x.grams - grams) + wrong };
  }));
  const best = all.reduce((a, b) => (b.score < a.score ? b : a));
  return { shaft: best.shaft, flex: best.flex, exact: best.off === 0 };
}

export type Pick = {
  kind: Kind;
  // one build for a driver, a row of them for irons
  builds: Build[];
  why: string[];
  // other heads of the same type, so it's never just one brand
  also: Head[];
  // for wedges: which grind goes with which club
  grinds?: string[];
};
export type Fitting = {
  picks: Pick[];
  // the speed everything was picked with, and whether it was worked out from an iron
  speed: number | null; guessed: boolean;
  drive: { window: Window; launch: 'low' | 'in' | 'high' | null; spin: 'low' | 'in' | 'high' | null; now: number | null; could: number | null } | null;
  // things that would make it better
  missing: string[];
};

const place = (v: number | undefined, [lo, hi]: readonly [number, number]) => (v === undefined ? null : v < lo ? 'low' : v > hi ? 'high' : 'in');
// some irons only have a few of their clubs listed, and a set needs all of them
const whole = (h: Head) => ['7', '8', '9', 'PW'].every((n) => h.options.some((o) => o.name === n));
const pickHead = (list: Head[], brand: string) => list.find((h) => h.brand === brand) ?? list[0];

// tour players swing a driver at 113 mph, a 6 iron at 92 and a 7 iron at 90 (trackman's averages, the same table the clubs in
// the game use), so an iron speed gives a fair guess at the driver
const FROM_IRON = { 6: 113 / 92, 7: 113 / 90 } as const;

export function fitPlayer(p: Player): Fitting {
  const guessed = p.driverSpeed === undefined && p.ironSpeed !== undefined;
  const speed = p.driverSpeed ?? (p.ironSpeed === undefined ? null : p.ironSpeed * FROM_IRON[p.iron]);
  const v = speed ?? 88, flex = flexFor(v);
  const missing: string[] = [];
  if (speed === null) missing.push('your driver or iron swing speed, it decides the shafts');
  if (p.height === undefined || p.wrist === undefined) missing.push('your height and wrist to floor, they decide iron length and lie');
  if (p.hand === undefined) missing.push('your hand length, it decides the grip');
  if (p.driverLaunch === undefined || p.driverSpin === undefined) missing.push("your driver's launch and spin, they decide its loft and head");

  // the grip is the same on everything
  const size = p.hand === undefined ? 'Standard' : gripFor(p.hand);
  const grip = GRIPS.find((g) => !g.putter && g.sizes.some((s) => s.name === size)) ?? GRIPS[0];
  const hold = { grip: grip.id, size: Math.max(0, grip.sizes.findIndex((s) => s.name === size)) };
  const flexWhy = speed === null ? 'The shaft is only a starting point until you add a swing speed.'
    : `${FLEX_NAMES[flex][0].toUpperCase()}${FLEX_NAMES[flex].slice(1)} flex for a ${Math.round(v)} mph driver swing${guessed ? ', worked out from your iron' : ''}.`;
  const flexOff = 'Nothing on my shelf comes in that flex here, so this is the closest.';
  const picks: Pick[] = [];

  // the driver
  const window = windowFor(v), launch = place(p.driverLaunch, window.launch), spin = place(p.driverSpin, window.spin);
  const slice = p.miss === (p.lefty ? 'left' : 'right');
  const smash = p.driverBall !== undefined && p.driverSpeed !== undefined ? p.driverBall / p.driverSpeed : null;
  const why: string[] = [];
  let type = /All round/;
  if (slice) { type = /slice/; why.push(`Your miss goes ${p.miss}, and the weight in this head can be set to help with that.`); }
  else if (spin === 'high') { type = /low spin/i; why.push(`${p.driverSpin} rpm is more spin than you want at your speed (${window.spin.join(' to ')}), so a low spin head.`); }
  else if (spin === 'low' || p.feel === 'help' || (smash !== null && smash < 1.4)) {
    type = /forgiving/;
    why.push(spin === 'low' ? `${p.driverSpin} rpm is less spin than you want (${window.spin.join(' to ')}), and a bigger head keeps the ball up.`
      : p.feel === 'help' ? 'You asked for help on off centre hits, so a big forgiving head.' : `Your ball leaves at ${smash!.toFixed(2)} times your swing speed, so some hits miss the middle. A big head loses less on those.`);
  } else if (p.feel === 'control' && v >= 97) { type = /low spin/i; why.push('You want control and swing fast enough for a low spin head.'); }
  else why.push('Nothing in your numbers asks for a special head, so an all round one.');
  const drivers = headsOf('driver').filter((h) => type.test(h.type));
  const head = pickHead(drivers, p.brand);
  // about a degree of loft for every degree the launch is off, and never a big jump
  const off = p.driverLaunch === undefined ? 0 : p.driverLaunch - clamp(p.driverLaunch, ...window.launch);
  const loft = (p.driverLoft ?? 10.5) - clamp(off, -2, 2);
  const option = head.options.reduce((best, o, i) => (Math.abs(o.loft - loft) < Math.abs(head.options[best].loft - loft) ? i : best), 0);
  if (p.driverLaunch !== undefined && launch !== 'in') why.push(`You launch it at ${p.driverLaunch}°, ${launch === 'low' ? 'under' : 'over'} the ${window.launch.join(' to ')}° for your speed, so ${launch === 'low' ? 'more' : 'less'} loft${p.driverLoft === undefined ? ' than you have now. I counted from 10.5° since you left yours out' : ` than your ${p.driverLoft}°`}.`);
  else if (launch === 'in') why.push(`${p.driverLaunch}° is a good launch for your speed, so ${p.driverLoft === undefined ? 'a middle loft' : 'close to the loft you have'}.`);
  const wood = shaftFor('driver', flex, v < 80 ? 50 : v < 100 ? 60 : 68, launch === 'low' ? 'high' : launch === 'high' || spin === 'high' ? 'low' : undefined);
  why.push(wood.exact ? flexWhy : `${flexWhy} ${flexOff}`);
  picks.push({ kind: 'driver', builds: [{ ...startBuild('driver', head), option, shaft: wood.shaft.id, flex: wood.flex, ...hold }], why, also: drivers.filter((h) => h !== head) });

  // one fairway wood, then hybrids for the long irons that are hard to get up in the air at your speed
  const plan = v < 75 ? { wood: '5 wood', hybrids: ['4H', '5H', '6H'], first: 7 } : v < 90 ? { wood: '5 wood', hybrids: ['4H', '5H'], first: 6 }
    : v < 100 ? { wood: '3 wood', hybrids: ['4H'], first: 5 } : { wood: '3 wood', hybrids: ['3H'], first: 4 };
  const easy = `At ${Math.round(v)} mph`;
  for (const kind of ['fairway', 'hybrid'] as const) {
    const list = headsOf(kind), h = pickHead(list, p.brand), s = shaftFor(kind, flex, kind === 'fairway' ? (v < 90 ? 58 : 66) : (v < 90 ? 72 : 80));
    const names = kind === 'fairway' ? [plan.wood] : plan.hybrids;
    picks.push({
      kind, also: list.filter((x) => x !== h),
      builds: names.map((n) => ({ ...startBuild(kind, h), option: Math.max(0, h.options.findIndex((o) => o.name === n)), shaft: s.shaft.id, flex: s.flex, ...hold })),
      why: [kind === 'fairway' ? `${easy} a ${plan.wood} is the one that ${plan.wood === '3 wood' ? 'fills the gap under the driver' : 'gets up in the air easily'}.` : `${names.length > 1 ? 'These take' : 'It takes'} the place of the irons longer than your ${plan.first}, which are harder to get in the air.`, ...(s.exact ? [] : [flexOff])],
    });
  }

  // irons, with the length and lie from your body
  const irons = headsOf('iron').filter(whole).filter((h) => (p.feel === 'help' ? /Chunky/ : p.feel === 'control' ? /good ball strikers/ : /Clean/).test(h.type));
  const iron = pickHead(irons, p.brand);
  const body = p.height !== undefined && p.wrist !== undefined ? pingChart(p.height, p.wrist) : { longer: p.height === undefined ? 0 : lengthAt(p.height - 60 + 0.5), upright: 0 };
  const steel = shaftFor('iron', flex, v < 75 ? 65 : v < 85 ? 90 : v < 95 ? 104 : v < 105 ? 112 : 122);
  const pw = iron.options.findIndex((o) => o.name === 'PW');
  // the set runs through the wedge right after the pitching wedge
  const last = Math.min(iron.options.length - 1, pw + 1);
  const set = iron.options.map((o, i) => ({ o, i })).filter(({ o, i }) => i <= last && (i >= pw || Number(o.name) >= plan.first));
  const bend = body.upright === 0 ? 'standard lie' : `${Math.abs(body.upright)}° ${body.upright > 0 ? 'upright' : 'flat'}`;
  const long = body.longer === 0 ? 'standard length' : `${{ 0.5: 'half an inch', 1: 'an inch', 1.5: 'an inch and a half' }[Math.abs(body.longer)]} ${body.longer > 0 ? 'longer' : 'shorter'}`;
  picks.push({
    kind: 'iron', also: irons.filter((h) => h !== iron),
    builds: set.map(({ i }) => ({ ...startBuild('iron', iron), option: i, shaft: steel.shaft.id, flex: steel.flex, ...hold, ...body })),
    why: [
      p.feel === 'help' ? 'A wide, chunky iron, since you asked for help.' : p.feel === 'control' ? 'A forged iron, since you asked for control. It gives less back when you miss the middle.' : 'In between: a clean looking iron that still helps a bit.',
      p.height === undefined ? 'Standard length and lie until you add your height and wrist to floor.' : p.wrist === undefined ? `Your height says ${long}. The lie needs your wrist to floor too.` : `Your height and wrist to floor say ${long} and ${bend}.`,
      `${steel.shaft.steel ? 'A steel' : 'A light graphite'} shaft of about ${steel.shaft.flexes[steel.flex].grams} g${steel.exact ? '' : ', the closest I have to your flex'}. The faster you swing, the heavier I go.`,
    ],
  });

  // wedges: even steps from the last iron up to 58
  const wedge = headsOf('wedge')[0], top = iron.options[last].loft;
  const steps = Math.max(1, Math.round((58 - top) / 5));
  const lofts = Array.from({ length: steps }, (_, i) => Math.round((top + ((58 - top) * (i + 1)) / steps) / 2) * 2);
  const clubs = lofts.map((l) => wedge.options.findIndex((o) => o.loft === l)).filter((i) => i >= 0);
  // coming in steeper than a tour player's 6 iron asks for a bit more bounce, like soft ground does
  const steep = p.ironAttack !== undefined && p.ironAttack < -5;
  const bounce = p.ground === 'soft' || (steep && p.ground === 'normal') ? 14 : p.ground === 'firm' && !steep ? 6 : 10;
  picks.push({
    kind: 'wedge', also: [],
    builds: clubs.map((i) => ({ ...startBuild('wedge', wedge), option: i, shaft: steel.shaft.id, flex: steel.flex, ...hold, ...body })),
    grinds: clubs.map((i) => { const g = grindFor(wedge.options[i].bounce ?? '', bounce); return g ? `${wedge.options[i].name}: ${g.name} grind, ${g.bounce}° bounce` : ''; }).filter(Boolean),
    why: [
      `Your last iron is ${top}°, and these carry on from there in steps of ${gaps(top, lofts)}°.`,
      `${steep ? `You come down steeply (${p.ironAttack}°)` : `You play on ${p.ground === 'normal' ? 'average' : p.ground} ground`}, so ${bounce > 10 ? 'more bounce to keep them from digging in' : bounce < 10 ? 'less bounce so the edge gets under the ball' : 'medium bounce'}.`,
    ],
  });

  let drive: Fitting['drive'] = null;
  if (p.driverSpeed !== undefined && (launch || spin)) {
    const full = p.driverBall !== undefined && p.driverLaunch !== undefined && p.driverSpin !== undefined;
    drive = {
      window, launch, spin,
      now: full ? carry(p.driverBall!, p.driverLaunch!, p.driverSpin!) : null,
      could: full ? carry(p.driverBall!, clamp(p.driverLaunch!, ...window.launch), clamp(p.driverSpin!, ...window.spin)) : null,
    };
  }
  return { picks, speed, guessed, drive, missing };
}

const gaps = (top: number, lofts: number[]) => {
  const g = lofts.map((l, i) => l - (i ? lofts[i - 1] : top)), a = Math.min(...g), b = Math.max(...g);
  return a === b ? `${a}` : `${a} to ${b}`;
};

// reads "T 6°, B E H 8°, S 10°" and gives the grind with the bounce closest to what's wanted
export function grindFor(text: string, want: number): { name: string; bounce: number } | null {
  const all = [...text.matchAll(/([A-Z](?: [A-Z])*) (\d+)°/g)].map((m) => ({ name: m[1].split(' ').join(' or '), bounce: Number(m[2]) }));
  return all.length ? all.reduce((a, b) => (Math.abs(b.bounce - want) < Math.abs(a.bounce - want) ? b : a)) : null;
}
