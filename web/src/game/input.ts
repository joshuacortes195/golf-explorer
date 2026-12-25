import type { Game } from './game.ts';
import { getState, setState } from './store.ts';

// mouse, touch and keyboard. in play mode a sideways drag aims and an up or down drag lifts the camera, one thumb does it all.
// looking around: one finger turns, two fingers pinch and move
export function listen(game: Game, canvas: HTMLCanvasElement): () => void {
  const { rig } = game.stage;
  const fingers = new Map<number, { x: number; y: number }>();
  let moved = 0;
  const held = new Set<string>();

  // slides the spot the orbit looks at along the ground, screen pixels in
  const pan = (dx: number, dy: number) => {
    const k = (rig.distance * 1.1) / window.innerHeight;
    const c = Math.cos(rig.yaw), s = Math.sin(rig.yaw);
    const land = game.ground;
    const reach = (v: number, half: number) => Math.min(half + 150, Math.max(-half - 150, v));
    rig.focus.x = reach(rig.focus.x - (dx * c + dy * s) * k, land?.halfX ?? 1000);
    rig.focus.z = reach(rig.focus.z - (dy * c - dx * s) * k, land?.halfZ ?? 1000);
    rig.focus.y = rig.ground(rig.focus.x, rig.focus.z);
  };
  const zoom = (k: number) => { rig.distance = Math.min(1600, Math.max(12, rig.distance * k)); };

  const down = (e: PointerEvent) => {
    canvas.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.size === 1) moved = 0;
    if (getState().panel) setState({ panel: null });
  };

  const move = (e: PointerEvent) => {
    const was = fingers.get(e.pointerId);
    if (!was) return;
    const dx = e.clientX - was.x, dy = e.clientY - was.y;
    moved += Math.abs(dx) + Math.abs(dy);
    const { screen, mode } = getState();
    if (screen === 'play') {
      // a full swipe across the screen turns by about the width of the view
      game.turn((dx / window.innerWidth) * (rig.putting ? 0.35 : 0.7) * Math.min(1.4, rig.camera.aspect));
      if (Math.abs(dy) > Math.abs(dx) * 0.6) game.setLift(rig.lift + dy / 260);
    } else if (mode !== 'fly') {
      if (fingers.size === 2) {
        const [a, b] = [...fingers.entries()].map(([id, p]) => (id === e.pointerId ? { x: e.clientX, y: e.clientY } : p));
        const [c, d] = [...fingers.values()];
        const before = Math.hypot(c.x - d.x, c.y - d.y), after = Math.hypot(a.x - b.x, a.y - b.y);
        if (before > 10 && after > 10) zoom(before / after);
        pan(dx / 2, dy / 2);
      } else if (e.buttons === 2 || e.shiftKey) pan(dx, dy);
      else {
        rig.yaw -= dx * 0.005;
        rig.pitch = Math.min(1.45, Math.max(0.06, rig.pitch + dy * 0.004));
      }
    }
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };

  const up = (e: PointerEvent) => {
    const had = fingers.delete(e.pointerId);
    // a plain tap: pauses the flyover, skips a shot, or moves the view to the tapped spot
    if (!had || moved > 8 || e.type !== 'pointerup') return;
    const { screen, mode, busy } = getState();
    if (screen === 'play' && busy) game.skip();
    else if (screen === 'explore' && mode === 'fly') game.togglePlay();
    else if (screen === 'explore') {
      const p = game.stage.pick(e.clientX, e.clientY);
      // in the guide a tap measures from there, on the green it reads the slope
      if (p) { if (mode === 'green') game.readSpot(p.x, p.z); else game.measureFrom([p.x, p.z]); }
    }
  };

  const wheel = (e: WheelEvent) => {
    e.preventDefault();
    const { screen, mode } = getState();
    if (screen === 'play') game.setLift(rig.lift + e.deltaY / 900);
    else if (mode !== 'fly') zoom(Math.exp(e.deltaY * 0.0012));
  };

  const key = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const s = getState();
    if (e.key === 'Escape') { if (s.bag) game.closeBag(); else setState({ panel: null }); return; }
    // the club viewer has its own keys
    if (s.bag) return;
    // a focused slider, button or open panel keeps its own keys
    const on = e.target instanceof Element ? e.target.closest('button, [role="slider"], input, [role="dialog"]') : null;
    const arrows = e.key.startsWith('Arrow') || e.key === ' ' || e.key === 'Enter';
    if (s.panel || (on && arrows) || s.screen === 'loading' || s.screen === 'menu') return;
    const k = e.key.toLowerCase();
    let used = true;
    if (k === 'n') game.nextHole();
    else if (k === 'b') game.nextHole(-1);
    else if (k === 'f') game.explore('fly');
    else if (k === 'o') game.explore('orbit');
    else if (k === 'g') game.explore('green');
    else if (k === 'p') game.play();
    else if (k === 'c') game.openBag();
    else if (k === 'w') game.openShop();
    else if (k === 'l') game.nextLight();
    else if (s.screen === 'play') {
      const putt = rig.putting;
      if (e.key === 'ArrowLeft') game.turn(e.shiftKey ? -0.002 : putt ? -0.005 : -0.015);
      else if (e.key === 'ArrowRight') game.turn(e.shiftKey ? 0.002 : putt ? 0.005 : 0.015);
      else if (e.key === 'ArrowUp') game.setPower(Math.min(1, s.power + 0.01));
      else if (e.key === 'ArrowDown') game.setPower(Math.max(0.05, s.power - 0.01));
      else if (k === 'q' || k === '[') game.pickClub(s.club - 1);
      else if (k === 'e' || k === ']') game.pickClub(s.club + 1);
      else if (k === 'v') game.setLift(rig.lift > 0.5 ? 0 : 1);
      else if (e.key === ' ' || e.key === 'Enter') { if (s.busy) game.skip(); else if (s.holed) game.nextHole(); else void game.hit(); }
      else used = false;
    } else if (s.mode === 'fly' && e.key === ' ') game.togglePlay();
    else if (s.mode !== 'fly' && (arrows || k === '+' || k === '=' || k === '-')) held.add(k);
    else used = false;
    if (used) e.preventDefault();
  };
  const keyUp = (e: KeyboardEvent) => { held.delete(e.key.toLowerCase()); };
  const lost = () => { held.clear(); fingers.clear(); };

  // held arrow keys glide the view along
  let raf = 0, last = performance.now();
  const glide = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (held.size) {
      const v = 420 * dt;
      pan((held.has('arrowleft') ? v : 0) - (held.has('arrowright') ? v : 0), (held.has('arrowup') ? v : 0) - (held.has('arrowdown') ? v : 0));
      if (held.has('+') || held.has('=')) zoom(1 - 1.2 * dt);
      if (held.has('-')) zoom(1 + 1.2 * dt);
    }
    raf = requestAnimationFrame(glide);
  };
  raf = requestAnimationFrame(glide);

  const noMenu = (e: Event) => e.preventDefault();
  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('wheel', wheel, { passive: false });
  canvas.addEventListener('contextmenu', noMenu);
  window.addEventListener('keydown', key);
  window.addEventListener('keyup', keyUp);
  window.addEventListener('blur', lost);
  return () => {
    cancelAnimationFrame(raf);
    canvas.removeEventListener('pointerdown', down);
    canvas.removeEventListener('pointermove', move);
    canvas.removeEventListener('pointerup', up);
    canvas.removeEventListener('pointercancel', up);
    canvas.removeEventListener('wheel', wheel);
    canvas.removeEventListener('contextmenu', noMenu);
    window.removeEventListener('keydown', key);
    window.removeEventListener('keyup', keyUp);
    window.removeEventListener('blur', lost);
  };
}
