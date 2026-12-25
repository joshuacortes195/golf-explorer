import { describe, expect, it } from 'vitest';
import { MOST, partsOf, readBuild, specsOf } from '../src/shop/build.ts';
import { SHAFTS } from '../src/shop/catalog.ts';
import { fitPlayer, flexClass, grindFor, gripFor, NOBODY, pingChart, windowFor, type Player } from '../src/shop/fit.ts';
import { readSheet, whichValue, type Word } from '../src/shop/sheet.ts';

const fit = (p: Partial<Player>) => fitPlayer({ ...NOBODY, ...p });
const of = (f: ReturnType<typeof fit>, kind: string) => f.picks.find((p) => p.kind === kind)!;

describe("ping's chart", () => {
  // three people the tgw page works out by hand
  it.each([[70, 34, 0, 0], [66, 32, -0.5, -1], [74, 36.5, 0.5, 2]])('%i inches tall, wrist at %f', (height, wrist, longer, upright) => {
    expect(pingChart(height, wrist)).toEqual({ longer, upright });
  });
  it('slides a spot outside the band back to its edge', () => {
    // at 32 inches the band ends in the half inch short column, even for someone 6 foot 7
    expect(pingChart(79, 32).longer).toBe(-0.5);
    expect(pingChart(61, 38).longer).toBeGreaterThan(0);
  });
  it('gets more upright as the wrist gets higher, for every height', () => {
    for (let h = 60; h <= 79; h++) for (let w = 29; w < 40; w += 0.25) {
      const a = pingChart(h, w), b = pingChart(h, w + 0.25);
      expect(b.longer).toBeGreaterThanOrEqual(a.longer);
      expect(a.upright).toBeGreaterThanOrEqual(-4); expect(a.upright).toBeLessThanOrEqual(5);
    }
  });
});

describe('the other charts', () => {
  it('read their edges the way they are printed', () => {
    expect(windowFor(96).launch).toEqual([13, 16]);
    expect(windowFor(97).spin).toEqual([2000, 2500]);
    expect(windowFor(106).launch).toEqual([10, 16]);
    expect([6, 7, 8, 9.5].map(gripFor)).toEqual(['Undersize', 'Standard', 'Midsize', 'Jumbo']);
  });
  it('put every flex on the shelves on one scale', () => {
    const says = (n: string) => flexClass(n);
    expect(['Soft regular', 'R2', '65 F2'].map(says)).toEqual([0, 0, 0]);
    expect(['R', 'Regular', 'SR', '5.5', 'R300', '75 F3'].map(says)).toEqual([1, 1, 1, 1, 1, 1]);
    expect(['S', 'Stiff', '6.0', 'S300', '75 F4'].map(says)).toEqual([2, 2, 2, 2, 2]);
    expect(['X', 'TX', 'X-Stiff', '6.5', 'X100'].map(says)).toEqual([3, 3, 3, 3, 3]);
    // within one shaft it never goes backwards
    for (const s of SHAFTS) for (let i = 1; i < s.flexes.length; i++) expect(says(s.flexes[i].name), s.id).toBeGreaterThanOrEqual(says(s.flexes[i - 1].name));
  });
  it('find the grind closest to the bounce you need', () => {
    expect(grindFor('T 6°, B E H 8°, S 10°, W 14°', 6)).toEqual({ name: 'T', bounce: 6 });
    expect(grindFor('T 6°, B E H 8°, S 10°, W 14°', 14)?.name).toBe('W');
    expect(grindFor('', 10)).toBe(null);
  });
});

describe('a fitting', () => {
  it('sends a high spin driver to a low spin head with more loft when it also launches low', () => {
    const f = fit({ driverSpeed: 100, driverBall: 146, driverLaunch: 9, driverSpin: 3400, driverLoft: 9 });
    const d = partsOf(of(f, 'driver').builds[0]);
    expect(d.head.type).toMatch(/low spin/i);
    expect(d.option.loft).toBeGreaterThan(9);
    expect(f.drive!.could!).toBeGreaterThan(f.drive!.now!);
    expect(f.drive).toMatchObject({ launch: 'low', spin: 'high' });
  });
  it('knows a slice goes the other way for a left handed player', () => {
    const type = (p: Partial<Player>) => partsOf(of(fit(p), 'driver').builds[0]).head.type;
    expect(type({ miss: 'right' })).toMatch(/slice/);
    expect(type({ miss: 'right', lefty: true })).not.toMatch(/slice/);
    expect(type({ miss: 'left', lefty: true })).toMatch(/slice/);
  });
  it('works the driver out from an iron', () => {
    const f = fit({ ironSpeed: 90, iron: '7' });
    expect(f.speed).toBeCloseTo(113, 6);
    expect(f.guessed).toBe(true);
    expect(fit({ ironSpeed: 90, driverSpeed: 95 })).toMatchObject({ speed: 95, guessed: false });
  });
  it('puts the chart on the irons and wedges and leaves the driver alone', () => {
    const f = fit({ height: 74, wrist: 36.5, driverSpeed: 100 });
    for (const b of [...of(f, 'iron').builds, ...of(f, 'wedge').builds]) expect(b).toMatchObject({ longer: 0.5, upright: 2 });
    expect(of(f, 'driver').builds[0]).toMatchObject({ longer: 0, upright: 0 });
  });
  it('always fills a bag that can be carried, saved and opened again', () => {
    for (const speed of [undefined, 55, 72, 80, 92, 101, 118]) for (const feel of ['help', 'middle', 'control'] as const) for (const brand of ['', 'PING', 'Callaway', 'Titleist', 'TaylorMade']) {
      const f = fit({ driverSpeed: speed, feel, brand, height: 60, wrist: 38 }), all = f.picks.flatMap((p) => p.builds);
      // room left for a putter
      expect(all.length).toBeLessThan(MOST);
      for (const b of all) expect(readBuild(JSON.parse(JSON.stringify(b)))).toEqual(b);
      for (const p of f.picks) { expect(p.builds.length, p.kind).toBeGreaterThan(0); expect(p.why.join(' ')).not.toMatch(/undefined|NaN/); }
      // no two clubs with the same loft in the irons and wedges, and no hole bigger than 7 degrees
      const lofts = [...of(f, 'iron').builds, ...of(f, 'wedge').builds].map((b) => specsOf(b).option.loft);
      for (let i = 1; i < lofts.length; i++) { expect(lofts[i]).toBeGreaterThan(lofts[i - 1]); expect(lofts[i] - lofts[i - 1]).toBeLessThanOrEqual(7); }
    }
  });
});

// builds a page out of words at made up spots. the numbers in here are invented
const at = (y: number, ...list: [string, number][]): Word[] => list.map(([text, x]) => ({ text, x0: x - text.length * 2.5, x1: x + text.length * 2.5, y }));

describe('reading a launch monitor sheet', () => {
  it('tells the numbers it wants from the ones next to them', () => {
    expect(['Club Speed [mph]', 'Ball Speed', 'Vert. Angle [deg]', 'Launch Angle', 'Spin Rate [rpm]', 'Attack Angle', 'AoA'].map(whichValue)).toEqual(['clubSpeed', 'ballSpeed', 'launch', 'launch', 'spin', 'attack', 'attack']);
    for (const no of ['Horiz. Angle', 'Launch Direction', 'Spin Axis', 'Landing Angle', 'Vert. Swing Plane', 'Side Spin', 'Dyn Loft', 'Club Path', 'Carry']) expect(whichValue(no), no).toBe(null);
  });
  const heads = [...at(50, ['LAUNCH', 300]), ...at(60, ['Club', 200], ['Attack', 240], ['Ball', 280], ['Vert.', 320], ['Horiz.', 360], ['Spin', 400]), ...at(70, ['Speed', 200], ['Angle', 240], ['Speed', 280], ['Angle', 320], ['Angle', 360], ['Rate', 400])];
  it('reads a table with a club on every line', () => {
    const rows = readSheet([[...heads,
      ...at(100, ['8', 20], ['MY', 60], ['DRIVER', 90], ['98.5', 200], ['-1.5', 240], ['143.0', 280], ['11.2', 320], ['-2.0', 360], ['2,900', 400]),
      ...at(114, ['6', 20], ['OLD', 60], ['7', 78], ['IRON', 96], ['79.0', 200], ['-3.9', 240], ['105.5', 280], ['17.4', 320], ['1.0', 360], ['5900', 400])]]);
    expect(rows).toEqual([
      { name: 'MY DRIVER', kind: 'driver', values: { clubSpeed: 98.5, attack: -1.5, ballSpeed: 143, launch: 11.2, spin: 2900 } },
      { name: 'OLD 7 IRON', kind: 'iron', iron: '7', values: { clubSpeed: 79, attack: -3.9, ballSpeed: 105.5, launch: 17.4, spin: 5900 } },
    ]);
  });
  it('takes the middle shot when there are no averages', () => {
    const shot = (y: number, n: string, v: string) => at(y, [n, 60], [v, 200], ['-1', 240], ['140', 280], ['12', 320], ['0', 360], ['2500', 400]);
    expect(readSheet([[...heads, ...shot(100, '1', '95'), ...shot(112, '2', '97'), ...shot(124, '3', '60')]])).toMatchObject([{ kind: 'driver', values: { clubSpeed: 95 } }]);
  });
  it('reads loose tiles, with the unit after the number', () => {
    const rows = readSheet([[...at(20, ['Driver', 60]), ...at(60, ['Club', 50], ['Speed', 75], ['Ball', 200], ['Speed', 225]), ...at(80, ['42.0', 60], ['m/s', 82], ['62.0', 210], ['m/s', 232]),
      ...at(140, ['Launch', 50], ['Angle', 82], ['Spin', 200], ['Rate', 222]), ...at(160, ['13.1', 62], ['2450', 210])]]);
    expect(rows).toEqual([{ name: 'Driver', kind: 'driver', values: { clubSpeed: 93.95, ballSpeed: 138.69, launch: 13.1, spin: 2450 } }]);
  });
  it('comes back empty from a page about something else', () => {
    expect(readSheet([at(20, ['Dinner', 40], ['menu', 80], ['12.50', 200])])).toEqual([]);
    expect(readSheet([[]])).toEqual([]);
  });
});
