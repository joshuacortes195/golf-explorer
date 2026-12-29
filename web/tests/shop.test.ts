import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readBuild, partsOf, shaftsOf, specsOf, startBuild } from '../src/shop/build.ts';
import { FERRULES, GRIPS, HEADS, KINDS, SHAFTS } from '../src/shop/catalog.ts';

describe('the shelves', () => {
  it('have a head and a shaft for every kind of club, and no id twice', () => {
    for (const { id } of KINDS) {
      expect(HEADS.some((h) => h.kind === id), id).toBe(true);
      expect(shaftsOf(id).length, id).toBeGreaterThan(2);
    }
    const ids = [...HEADS, ...SHAFTS, ...GRIPS].map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it('only hold numbers a real club could have, each with the page it came from', () => {
    for (const h of HEADS) {
      expect(h.from).toMatch(/^https:/);
      expect(existsSync(new URL(`../public/models/${h.model}.glb`, import.meta.url)), h.model).toBe(true);
      for (const o of h.options) {
        const putter = h.kind === 'putter';
        expect(o.length, h.id).toBeGreaterThan(putter ? 32 : 34);
        expect(o.length, h.id).toBeLessThanOrEqual(46);
        expect(o.loft, h.id).toBeGreaterThan(putter ? 1 : 7);
        if (o.lie !== undefined) expect(Math.abs(o.lie - (putter ? 70 : 60)), h.id).toBeLessThanOrEqual(5);
        if (o.cc) expect(o.cc, h.id).toBeLessThanOrEqual(460);
      }
      // through a set the loft goes up and the club never gets longer, a heavenwood is the odd one out
      const set = h.kind === 'putter' ? [] : h.options.filter((o) => o.name !== 'Heavenwood');
      for (let i = 1; i < set.length; i++) { expect(set[i].loft).toBeGreaterThan(set[i - 1].loft); expect(set[i].length).toBeLessThanOrEqual(set[i - 1].length); }
    }
    for (const s of SHAFTS) for (const x of s.flexes) { expect(x.grams, s.id).toBeGreaterThan(35); expect(x.grams, s.id).toBeLessThan(s.kinds.includes('putter') ? 170 : 135); }
  });
});

describe('putting a club together', () => {
  const head = (id: string) => HEADS.find((h) => h.id === id);
  it('starts on a 7 iron and adds up what it weighs', () => {
    expect(specsOf(startBuild('iron')).option.name).toBe('7');
    const d = specsOf(startBuild('driver', head('ping-g440-k')));
    expect(d.name).toBe('PING G440 K 10.5°');
    expect(d.total).toBeCloseTo(203 + d.flex.grams + 49.5, 6);
  });
  it('has a model file for every carved head', () => {
    for (const h of HEADS) if (h.carved) expect(existsSync(`public/models/heads/${h.carved}.glb`), h.id).toBe(true);
  });
  it('keeps putter grips on putters and swing grips off them', () => {
    const driver = startBuild('driver'), putter = startBuild('putter', undefined, driver);
    expect(partsOf(putter).grip.putter).toBe(true);
    expect(partsOf(startBuild('iron', undefined, putter)).grip.putter).toBeUndefined();
    expect(partsOf({ ...putter, grip: driver.grip }).grip.putter).toBe(true);
    expect(specsOf(putter).name).toBe('Scotty Cameron Newport 2');
  });
  it('leaves the total out when nobody says what the head weighs', () => {
    const b = startBuild('driver', HEADS.find((h) => h.id === 'callaway-quantum'));
    expect(specsOf(b).total).toBe(null);
  });
  it('bends the lie on irons but not on a driver', () => {
    expect(specsOf({ ...startBuild('iron', head('ping-i240')), upright: 2 }).lie).toBe(64);
    expect(specsOf({ ...startBuild('driver', head('ping-g440-k')), upright: 2 }).lie).toBe(58.5);
  });
  it('keeps a finish only on the head that comes in it', () => {
    const wedge = { ...startBuild('wedge', head('ping-s259')), finish: 1, ferrule: 2 };
    expect(partsOf(wedge).finish.name).toBe('Midnight');
    expect(partsOf(wedge).ferrule).toBe(FERRULES[2].hex);
    // the collar color carries over to the next head, the finish doesn't
    const next = startBuild('iron', undefined, wedge);
    expect(next.ferrule).toBe(2);
    expect(next.finish).toBe(0);
    // clubs saved before there were finishes come back as the plain one
    const old = readBuild({ head: 'titleist-t100' })!;
    expect(partsOf(old).finish.name).toBe('Brushed satin');
    expect(readBuild({ head: 'titleist-t100', finish: 9 })!.finish).toBe(1);
    for (const h of HEADS) if (h.finishes) expect(h.finishes[0].tint, h.id).toBe('#ffffff');
  });
  it('reads saved clubs back and survives broken ones', () => {
    const b = { ...startBuild('wedge'), longer: 0.5 };
    expect(readBuild(JSON.parse(JSON.stringify(b)))).toEqual(b);
    expect(readBuild({ head: 'nope' })).toBe(null);
    expect(readBuild(null)).toBe(null);
    const odd = readBuild({ head: 'ping-g440-k', option: 99, shaft: 'dg', flex: -4, grip: 7, longer: 1e9 })!;
    expect(odd.longer).toBe(1.5);
    // a driver never ends up on an iron's shaft
    expect(partsOf(odd).shaft.kinds).toContain('driver');
  });
});
