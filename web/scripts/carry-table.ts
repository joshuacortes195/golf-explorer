import { PUBLISHED, swing, toYards } from '../src/physics/clubs.ts';
import { DEG } from '../src/physics/constants.ts';
import { Surface, type Ground } from '../src/physics/ground.ts';
import { playShot } from '../src/physics/shot.ts';

// prints my carry for each club next to the published one, on flat ground with no wind
const flat: Ground = { height: () => 0, normal: () => [0, 1, 0], surface: () => Surface.Fairway };
console.log('| club | published carry | mine | difference | published height | mine | published land angle | mine | total |');
console.log('| --- | --- | --- | --- | --- | --- | --- | --- | --- |');
let sum = 0;
for (const c of PUBLISHED) {
  const s = playShot([0, 0, 0], swing({ ...c, model: '' }, 1, 0), flat);
  const mine = toYards(s.carry);
  sum += (mine - c.carry) ** 2;
  const diff = `${mine > c.carry ? '+' : ''}${(mine - c.carry).toFixed(1)} yd (${((mine / c.carry - 1) * 100).toFixed(1)}%)`;
  console.log(`| ${c.name} | ${c.carry} | ${mine.toFixed(1)} | ${diff} | ${c.height} | ${toYards(s.apex).toFixed(1)} | ${c.land}° | ${(s.landAngle / DEG).toFixed(1)}° | ${toYards(s.total).toFixed(0)} |`);
}
console.log(`root mean square difference: ${Math.sqrt(sum / PUBLISHED.length).toFixed(1)} yd`);
