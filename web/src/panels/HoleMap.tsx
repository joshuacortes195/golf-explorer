import { useEffect, useRef } from 'react';
import type { Game } from '../game/game.ts';
import { useGame } from '../game/store.ts';

const W = 132, H = 210;
// flat map colors in surface order: rough, fairway, green, tee, bunker, water, path, woods, outside
const COLORS = Uint32Array.from([[104, 128, 76], [140, 168, 92], [178, 204, 122], [150, 176, 100], [231, 214, 172], [92, 136, 152], [186, 178, 162], [70, 96, 58], [96, 118, 74]],
  ([r, g, b]) => (255 << 24) | (b << 16) | (g << 8) | r);

// a little map of the hole with the tee at the bottom, only on screens with room for it
export function HoleMap({ game }: { game: Game }) {
  const base = useRef<HTMLCanvasElement>(null);
  const over = useRef<HTMLCanvasElement>(null);
  const course = useGame((s) => s.course);
  const index = useGame((s) => s.hole);
  const playing = useGame((s) => s.screen === 'play');
  const hole = course?.holes[index];

  // draws the ground once per hole, then the ball and the aim on a second canvas on top
  useEffect(() => {
    const land = game.ground, under = base.current, top = over.current;
    if (!land || !hole || !under || !top || getComputedStyle(under).display === 'none') return;
    const ratio = Math.min(2, window.devicePixelRatio);
    for (const c of [under, top]) { c.width = W * ratio; c.height = H * ratio; }
    // turns the hole so the green is straight up, and fits all of its line in the box
    const a = Math.atan2(hole.pin[0] - hole.tee[0], -(hole.pin[1] - hole.tee[1]));
    const c = Math.cos(a), s = Math.sin(a);
    const turned = [...hole.line, hole.tee, hole.pin].map(([x, z]) => [x * c + z * s, z * c - x * s]);
    const xs = turned.map((p) => p[0]), ys = turned.map((p) => p[1]);
    const mx = (Math.min(...xs) + Math.max(...xs)) / 2, my = (Math.min(...ys) + Math.max(...ys)) / 2;
    const scale = Math.max((Math.max(...xs) - Math.min(...xs) + 70) / W, (Math.max(...ys) - Math.min(...ys) + 60) / H);
    const g = under.getContext('2d')!;
    const img = g.createImageData(under.width, under.height);
    const dots = new Uint32Array(img.data.buffer);
    for (let j = 0; j < under.height; j++) for (let i = 0; i < under.width; i++) {
      const u = (i / ratio - W / 2) * scale + mx, v = (j / ratio - H / 2) * scale + my;
      dots[j * under.width + i] = COLORS[land.surface(u * c - v * s, v * c + u * s)];
    }
    g.putImageData(img, 0, 0);

    const t = top.getContext('2d')!;
    // a course spot to map pixels
    const at = (x: number, z: number): [number, number] => [(x * c + z * s - mx) / scale + W / 2, (z * c - x * s - my) / scale + H / 2];
    const draw = () => {
      t.setTransform(ratio, 0, 0, ratio, 0, 0);
      t.clearRect(0, 0, W, H);
      const pin = at(...hole.pin);
      t.fillStyle = '#d8452e';
      t.beginPath();
      t.moveTo(pin[0], pin[1] - 11);
      t.lineTo(pin[0] + 8, pin[1] - 8);
      t.lineTo(pin[0], pin[1] - 5);
      t.fill();
      t.fillRect(pin[0] - 0.6, pin[1] - 11, 1.2, 11);
      if (playing) {
        const { rig } = game.stage;
        const b = at(rig.ball.x, rig.ball.z);
        t.strokeStyle = 'rgba(255,255,255,0.75)';
        t.lineWidth = 1.2;
        t.beginPath();
        t.moveTo(...b);
        t.lineTo(b[0] + Math.sin(game.aimHeading - a) * 34, b[1] - Math.cos(game.aimHeading - a) * 34);
        t.stroke();
        t.fillStyle = '#fff';
        t.beginPath();
        t.arc(b[0], b[1], 3, 0, 7);
        t.fill();
      }
    };
    draw();
    const timer = window.setInterval(draw, 100);
    return () => window.clearInterval(timer);
  }, [game, hole, playing]);

  return (
    <div className="hole-map" aria-hidden="true" style={{ width: W, height: H }}>
      <canvas ref={base} />
      <canvas ref={over} />
    </div>
  );
}
