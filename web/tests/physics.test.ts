import { describe, expect, it } from 'vitest';
import { measuredAero, vacuum } from '../src/physics/aero.ts';
import { rng } from '../src/course/practice.ts';
import { fromLie, humanSwing, landingZone, powerFor } from '../src/physics/aim.ts';
import { bounce, restitution } from '../src/physics/bounce.ts';
import { PUBLISHED, swing, type Club } from '../src/physics/clubs.ts';
import { BALL_MASS, BALL_RADIUS, DEG, GRAVITY, YARD } from '../src/physics/constants.ts';
import { flyStep, type BallState } from '../src/physics/flight.ts';
import { STIMP_SPEED, Surface, turf, type Ground, type SurfaceId } from '../src/physics/ground.ts';
import { landingSpot, launchBall, playShot, puttSpeed } from '../src/physics/shot.ts';
import { len, unit, type Vec3 } from '../src/physics/vec.ts';

// a flat or tilted plane, slopes are rise per metre along x and z
const plane = (sx: number, sz: number, surface: SurfaceId = Surface.Fairway): Ground => ({
  height: (x, z) => sx * x + sz * z,
  normal: () => unit([-sx, 1, -sz]),
  surface: () => surface,
});
const club = (id: string) => PUBLISHED.find((c) => c.id === id) as unknown as Club;
const NORTH = 0;

describe('flight', () => {
  it('matches the exact formula with no air', () => {
    const l = { speed: 50, launch: 30 * DEG, spin: 0, heading: NORTH };
    const shot = playShot([0, 0, 0], l, plane(0, 0), { aero: vacuum });
    expect(shot.carry).toBeCloseTo((50 * 50 * Math.sin(60 * DEG)) / GRAVITY, 3);
    expect(shot.apex).toBeCloseTo((50 * Math.sin(30 * DEG)) ** 2 / (2 * GRAVITY), 2);
    expect(shot.landAngle).toBeCloseTo(30 * DEG, 4);
  });

  it('never gains energy in still air', () => {
    let ball: BallState = launchBall([0, 0, 0], swing(club('driver'), 1, NORTH));
    // speed, height and spin energy together
    const energy = (s: BallState) =>
      BALL_MASS * (0.5 * len(s.vel) ** 2 + GRAVITY * s.pos[1] + 0.2 * BALL_RADIUS ** 2 * len(s.spin) ** 2);
    for (let i = 0; i < 1500; i++) {
      const next = flyStep(ball, 0.004, { wind: [0, 0, 0] });
      expect(energy(next)).toBeLessThan(energy(ball));
      ball = next;
    }
  });

  it('settles on one answer as the step shrinks', () => {
    const carry = (dt: number) => playShot([0, 0, 0], swing(club('driver'), 1, NORTH), plane(0, 0), { dt }).carry;
    const fine = carry(0.0005);
    expect(Math.abs(carry(0.004) - fine)).toBeLessThan(0.01);
    expect(Math.abs(carry(0.016) - fine)).toBeLessThan(0.1);
  });

  it('falls off by the fourth power of the step on smooth air', () => {
    // plain quadratic drag with fixed numbers, so there are no table corners in the way
    const aero = () => ({ drag: 0.25, lift: 0.2 });
    const at = (dt: number) => {
      let ball = launchBall([0, 0, 0], swing(club('iron7'), 1, NORTH));
      for (let i = 0; i < Math.round(2 / dt); i++) ball = flyStep(ball, dt, { wind: [0, 0, 0], aero });
      return ball.pos;
    };
    const exact = at(0.001);
    const err = (dt: number) => len(at(dt).map((v, i) => v - exact[i]) as Vec3);
    expect(err(0.2) / err(0.1)).toBeGreaterThan(12);
  });

  it.each(PUBLISHED.map((c) => [c.name, c] as const))('%s carries within 5 percent of the published distance', (_n, c) => {
    const shot = playShot([0, 0, 0], swing(c as unknown as Club, 1, NORTH), plane(0, 0));
    expect(Math.abs(shot.carry / YARD / c.carry - 1)).toBeLessThan(0.05);
  });

  it('wind pushes the ball the way it blows', () => {
    const go = (wind: Vec3) => playShot([0, 0, 0], swing(club('iron7'), 1, NORTH), plane(0, 0), { wind }).landing;
    const still = go([0, 0, 0]);
    expect(Math.abs(still[0])).toBeLessThan(1e-6);
    expect(go([5, 0, 0])[0]).toBeGreaterThan(5);
    expect(-go([0, 0, 5])[2]).toBeLessThan(-still[2] - 5);
    expect(-go([0, 0, -5])[2]).toBeGreaterThan(-still[2] + 3);
  });

  it.each([
    // speed (m/s), spin factor, drag and lift: group averages from the usga shots in us patent 6,186,002
    [28.8, 0.0976, 0.2233, 0.1448], [28.7, 0.2177, 0.3046, 0.2775], [44.1, 0.0881, 0.2255, 0.1456], [43.5, 0.1533, 0.2555, 0.2118],
    [57.1, 0.0895, 0.2339, 0.1514], [70.2, 0.0438, 0.2311, 0.115], [70.6, 0.0923, 0.241, 0.1529],
  ])('is close to the measured shots at %f m/s and S %f', (speed, s, drag, lift) => {
    const mine = measuredAero(speed, (s * speed) / BALL_RADIUS);
    expect(Math.abs(mine.drag - drag)).toBeLessThan(0.021);
    expect(Math.abs(mine.lift - lift)).toBeLessThan(0.012);
  });

  it('lift and drag stay in the measured range', () => {
    for (let s = 5; s < 80; s += 5) for (let w = 0; w < 1100; w += 100) {
      const { drag, lift } = measuredAero(s, w);
      expect(drag).toBeGreaterThan(0.18);
      expect(drag).toBeLessThan(0.56);
      expect(lift).toBeGreaterThanOrEqual(0);
      expect(lift).toBeLessThan(0.47);
    }
  });
});

describe('bounce', () => {
  // haake measured one bounce on a green: 18.6 m/s in, 44.4 degrees from straight down, 484 rad/s of backspin
  const a = 44.4 * DEG;
  const haake: BallState = { pos: [0, 0, 0], vel: [0, -18.6 * Math.cos(a), -18.6 * Math.sin(a)], spin: [484, 0, 0] };

  it("follows penner's printed formulas", () => {
    // his equations 3, 5, 6 and 7 done by hand for that shot, with his 15.4 degree tilt
    const tilt = 15.4 * DEG, vx = 18.6 * Math.sin(a), vy = 18.6 * Math.cos(a);
    const into = vx * Math.sin(tilt) + vy * Math.cos(tilt);
    const along = (5 / 7) * (vx * Math.cos(tilt) - vy * Math.sin(tilt)) - (2 / 7) * BALL_RADIUS * 484;
    const up = (0.51 - 0.0375 * into + 0.000903 * into * into) * into;
    const out = bounce(haake, [0, 1, 0], turf(Surface.Green, 10));
    expect(-out.vel[2]).toBeCloseTo(along * Math.cos(tilt) - up * Math.sin(tilt), 6);
    expect(out.vel[1]).toBeCloseTo(along * Math.sin(tilt) + up * Math.cos(tilt), 6);
    expect(-out.spin[0]).toBeCloseTo(along / BALL_RADIUS, 6);
  });

  it('lands near the measured bounce: 5.1 m/s, 33 degrees from straight up, 145 rad/s of topspin', () => {
    const out = bounce(haake, [0, 1, 0], turf(Surface.Green, 10));
    expect(Math.abs(len(out.vel) - 5.1)).toBeLessThan(1);
    expect(Math.abs(Math.atan2(-out.vel[2], out.vel[1]) / DEG - 33)).toBeLessThan(10);
    expect(Math.abs(-out.spin[0] - 145)).toBeLessThan(20);
  });

  it('never adds energy, on any slope or surface', () => {
    const energy = (s: BallState) => 0.5 * len(s.vel) ** 2 + 0.2 * BALL_RADIUS ** 2 * len(s.spin) ** 2;
    for (let k = 0; k < 9; k++) for (let deg = 5; deg < 90; deg += 9) for (const spin of [-600, 0, 300, 1000]) for (const slope of [-0.4, 0, 0.4]) {
      const ball: BallState = {
        pos: [0, 0, 0], vel: [0, -25 * Math.sin(deg * DEG), -25 * Math.cos(deg * DEG)], spin: [spin, 0, 0],
      };
      const out = bounce(ball, unit([0, 1, slope]), turf(k as SurfaceId, 10));
      expect(energy(out)).toBeLessThanOrEqual(energy(ball) + 1e-9);
    }
  });

  it('a ball hopping down a rough bank loses its speed', () => {
    // a 35 percent slope is gentler than the rough's rolling friction, so the ball has to stop on it
    const s = playShot([0, 0, 0], swing(club('pw'), 0.5, NORTH), plane(0, -0.35, Surface.Rough));
    expect(s.total).toBeGreaterThan(s.carry - 6);
  });

  it('gets deader as the ball lands harder', () => {
    expect(restitution(1)).toBeGreaterThan(restitution(10));
    expect(restitution(30)).toBe(0.12);
  });

  it('a spinning wedge stops much sooner than a drive', () => {
    const run = (id: string) => {
      const s = playShot([0, 0, 0], swing(club(id), 1, NORTH), plane(0, 0, Surface.Fairway));
      return s.total - s.carry;
    };
    expect(run('driver')).toBeGreaterThan(8);
    expect(run('pw')).toBeLessThan(4);
  });
});

describe('putting', () => {
  const putt = (speed: number, heading: number, ground: Ground, stimp = 10, hole?: [number, number]) =>
    playShot([0, 0, 0], { speed, launch: 0, spin: 0, heading }, ground, { stimp, hole });

  it.each([7, 10, 13])('a ball off a stimpmeter rolls %i feet on a flat green of that speed', (stimp) => {
    const shot = putt(STIMP_SPEED, NORTH, plane(0, 0, Surface.Green), stimp);
    expect(shot.total / 0.3048).toBeCloseTo(stimp, 1);
  });

  it('breaks downhill', () => {
    // the ground drops toward the east, so a putt to the north has to drift east
    expect(putt(2, NORTH, plane(-0.02, 0, Surface.Green)).final[0]).toBeGreaterThan(0.2);
    expect(putt(2, NORTH, plane(0.02, 0, Surface.Green)).final[0]).toBeLessThan(-0.2);
  });

  it('rolls further downhill than uphill', () => {
    const up = putt(2, NORTH, plane(0, -0.03, Surface.Green)).total;
    const down = putt(2, NORTH, plane(0, 0.03, Surface.Green)).total;
    expect(down).toBeGreaterThan(up * 1.5);
  });

  it('stays put on a gentle slope and rolls off a steep one', () => {
    // friction at stimp 10 is about 0.078, so a 5 percent slope holds the ball and 12 percent doesn't
    expect(putt(0, NORTH, plane(-0.05, 0, Surface.Green)).total).toBe(0);
    expect(putt(0, NORTH, plane(-0.12, 0, Surface.Green)).total).toBeGreaterThan(5);
  });

  it('drops in at a good speed and runs over when it is hit too hard', () => {
    const flat = plane(0, 0, Surface.Green);
    expect(putt(puttSpeed(5.4, 10), NORTH, flat, 10, [0, -5]).end).toBe('holed');
    expect(putt(4, NORTH, flat, 10, [0, -5]).end).toBe('rest');
    // the same firm putt drops in the middle and slides past on the edge
    expect(putt(puttSpeed(6.2, 10), NORTH, flat, 10, [0, -5]).end).toBe('holed');
    expect(putt(puttSpeed(6.2, 10), NORTH, flat, 10, [0.045, -5]).end).toBe('rest');
  });
});

describe('aiming', () => {
  const flat = plane(0, 0);
  const iron = club('iron7');

  it('about 86 percent of shots land inside the ellipse', () => {
    const zone = landingZone([0, 0, 0], iron, 1, NORTH, flat, [3, 0, 0]);
    const random = rng(5);
    let inside = 0;
    for (let i = 0; i < 400; i++) {
      const at = landingSpot([0, 0, 0], humanSwing(swing(iron, 1, NORTH), zone, random), flat, [3, 0, 0], 0.02);
      const x = at[0] - zone.middle[0], z = at[2] - zone.middle[2];
      const along = x * Math.sin(zone.heading) - z * Math.cos(zone.heading), across = x * Math.cos(zone.heading) + z * Math.sin(zone.heading);
      if ((along / zone.long) ** 2 + (across / zone.wide) ** 2 < 1) inside++;
    }
    expect(inside / 400).toBeGreaterThan(0.8);
    expect(inside / 400).toBeLessThan(0.92);
  });

  it('sends the ball off along the slope it lies on', () => {
    const slope = 0.2, tilt = Math.atan(slope), level = swing(iron, 1, NORTH).launch, east = Math.PI / 2;
    expect(fromLie(iron, 1, NORTH, [0, 0, 0], flat).launch).toBeCloseTo(level, 9);
    expect(fromLie(iron, 1, east, [0, 0, 0], plane(slope, 0)).launch).toBeCloseTo(level + tilt, 9);
    expect(fromLie(iron, 1, -east, [0, 0, 0], plane(slope, 0)).launch).toBeCloseTo(level - tilt, 9);
    // north is minus z, so ground that rises toward minus z is uphill
    expect(fromLie(iron, 1, NORTH, [0, 0, 0], plane(0, -slope)).launch).toBeCloseTo(level + tilt, 9);
    // a low shot straight up a bank still gets off the ground
    expect(landingZone([0, 0, 0], { ...iron, launch: 9 }, 1, east, plane(slope, 0), [0, 0, 0]).carry).toBeGreaterThan(80);
  });

  it('finds the power for a distance', () => {
    const power = powerFor(110, [0, 0, 0], iron, NORTH, flat, [0, 0, 0]);
    expect(landingZone([0, 0, 0], iron, power, NORTH, flat, [0, 0, 0]).carry).toBeCloseTo(110, 0);
  });
});

describe('the ground', () => {
  // steep, lumpy hills with a sharp ridge
  const hills: Ground = {
    height: (x, z) => 3 * Math.sin(x / 9) + 2 * Math.cos(z / 7) + 6 * Math.max(0, 1 - Math.abs(z + 120) / 4),
    normal(x, z) {
      const e = 1e-3;
      const sx = (this.height(x + e, z) - this.height(x - e, z)) / (2 * e);
      const sz = (this.height(x, z + e) - this.height(x, z - e)) / (2 * e);
      return unit([-sx, 1, -sz]);
    },
    surface: () => Surface.Fairway,
  };

  it('is never crossed, whatever the shot', () => {
    let lowest = Infinity;
    for (const c of PUBLISHED) for (const power of [0.4, 0.7, 1]) for (const heading of [0, 1, 2.5, 4]) {
      const shot = playShot([0, 0, 0], swing(c as unknown as Club, power, heading), hills);
      for (const { pos } of shot.path) lowest = Math.min(lowest, pos[1] - hills.height(pos[0], pos[2]));
    }
    expect(lowest).toBeGreaterThan(-0.002);
    // 144 whole shots, a busy machine needs a while
  }, 60_000);

  it('a ball in the water ends there and remembers the last dry spot', () => {
    const pond: Ground = { ...plane(0, 0), surface: (_x, z) => (z < -60 ? Surface.Water : Surface.Fairway) };
    const shot = playShot([0, 0, 0], swing(club('pw'), 1, NORTH), pond);
    expect(shot.end).toBe('water');
    expect(shot.lastGood[2]).toBeGreaterThan(-60.01);
    expect(shot.lastGood[2]).toBeLessThan(-59);
  });

  it('a ball past the edge is out', () => {
    const edge: Ground = { ...plane(0, 0), surface: (_x, z) => (z < -60 ? Surface.Outside : Surface.Fairway) };
    expect(playShot([0, 0, 0], swing(club('driver'), 1, NORTH), edge).end).toBe('outside');
  });
});
