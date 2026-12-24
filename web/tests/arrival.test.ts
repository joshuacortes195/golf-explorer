import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Arrival, wantsArrival } from '../src/game/arrival.ts';
import { Rig } from '../src/render/rig.ts';

// a pretend session storage
const shelf = (saved: Record<string, string> = {}) => ({ getItem: (k: string) => saved[k] ?? null, setItem: (k: string, v: string) => { saved[k] = v; } });
const ask = (o: Partial<Parameters<typeof wantsArrival>[0]> = {}) => wantsArrival({ search: '', still: false, hidden: false, shelf: () => shelf(), ...o });

// a page that counts its listeners
class Page extends EventTarget {
  count = 0;
  override addEventListener(...a: Parameters<EventTarget['addEventListener']>) { this.count++; super.addEventListener(...a); }
  override removeEventListener(...a: Parameters<EventTarget['removeEventListener']>) { this.count--; super.removeEventListener(...a); }
}

function begin() {
  const rig = new Rig();
  rig.resize(1.6);
  rig.focus.set(40, 12, -80);
  rig.snap();
  const home = rig.camera.position.clone(), turned = rig.camera.quaternion.clone();
  const scene = new THREE.Scene(), page = new Page(), saved: Record<string, string> = {}, ends: string[] = [];
  const a = new Arrival();
  a.onOver = (why) => ends.push(why);
  scene.add(a.mesh);
  return { rig, home, turned, scene, page, saved, ends, a, start: () => a.start(rig, page, () => shelf(saved)) };
}
type Run = ReturnType<typeof begin>;
// everything is back the way the start screen had it
function clean({ rig, scene, page, home, turned }: Run) {
  expect(rig.away).toBe(null);
  expect(scene.children.length).toBe(0);
  expect(page.count).toBe(0);
  expect(vi.getTimerCount()).toBe(0);
  for (let i = 0; i < 120; i++) rig.update(1 / 60);
  expect(rig.camera.position.distanceTo(home)).toBeLessThan(0.01);
  expect(rig.camera.quaternion.angleTo(turned)).toBeLessThan(0.001);
}
afterEach(() => { vi.useRealTimers(); });

describe('coming in from the clouds', () => {
  it('plays on a first plain visit and only once a session', () => {
    expect(ask()).toBe(true);
    vi.useFakeTimers();
    const run = begin();
    run.start();
    expect(ask({ shelf: () => shelf(run.saved) })).toBe(false);
    run.a.stop('done');
  });

  it('stays out of the way of shared links, less motion, hidden tabs and blocked storage', () => {
    for (const search of ['?course=los-verdes', '?hole=3', '?view=play', '?at=0.4', '?eye=1_2_3_0.4_300']) expect(ask({ search }), search).toBe(false);
    expect(ask({ still: true })).toBe(false);
    expect(ask({ hidden: true })).toBe(false);
    expect(ask({ shelf: () => { throw new Error('blocked'); } })).toBe(false);
  });

  it('falls the whole way without a jump and ends exactly on the start screen view', () => {
    vi.useFakeTimers();
    const run = begin();
    const { rig, a, home } = run;
    let words = 0;
    a.onWords = () => { words++; };
    // hidden while the graphics card gets timed
    expect(a.mesh.visible).toBe(false);
    run.start();
    expect(a.mesh.visible).toBe(true);
    let high = rig.camera.position.y;
    expect(high - home.y).toBeGreaterThan(400);
    for (let t = 0; run.ends.length === 0 && t < 5000; t += 1000 / 60) {
      a.step(t);
      rig.update(1 / 60);
      // always down, never back up
      expect(rig.camera.position.y).toBeLessThanOrEqual(high + 1e-6);
      high = rig.camera.position.y;
    }
    expect(run.ends).toEqual(['done']);
    expect(words).toBe(1);
    expect(rig.camera.position.distanceTo(home)).toBeLessThan(1);
    clean(run);
  });

  it('stops at any tap, scroll or key and never swallows it', () => {
    vi.useFakeTimers();
    for (const type of ['pointerdown', 'wheel', 'keydown', 'click', 'resize']) {
      const run = begin();
      run.start();
      run.a.step(0);
      const e = new Event(type, { cancelable: true });
      run.page.dispatchEvent(e);
      expect(e.defaultPrevented).toBe(false);
      expect(run.ends).toEqual(['skipped']);
      // a tap waits for its own click to pass
      run.page.dispatchEvent(new Event('pointerup'));
      vi.advanceTimersByTime(100);
      clean(run);
    }
  });

  it('gives up when frames come too slowly, stop coming, or the page moves on', () => {
    vi.useFakeTimers();
    const slow = begin();
    slow.start();
    for (let i = 0; i < 40; i++) slow.a.step(i * 130);
    expect(slow.ends).toEqual(['slow']);
    clean(slow);
    const stuck = begin();
    stuck.start();
    vi.advanceTimersByTime(4000);
    expect(stuck.ends).toEqual(['late']);
    clean(stuck);
    // even when the camera itself is what broke
    const broken = begin();
    broken.start();
    Object.defineProperty(broken.rig, 'view', { get() { throw new Error('broken on purpose'); } });
    expect(() => broken.a.step(0)).toThrow();
    broken.a.stop('broken');
    expect(broken.ends).toEqual(['broken']);
    expect(broken.scene.children.length + broken.page.count + vi.getTimerCount()).toBe(0);
    const moved = begin();
    moved.start();
    moved.rig.view = 'aim';
    moved.a.step(0);
    expect(moved.ends).toEqual(['skipped']);
  });
});
