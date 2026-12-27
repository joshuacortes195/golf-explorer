import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { Game } from '../game/game.ts';
import { useGame } from '../game/store.ts';
import { onShow } from '../game/bag.ts';
import { commas, far } from '../game/words.ts';
import { Icon } from './icons.tsx';

// the club viewer: one club at a time in the studio, what it is, and a row to pick another. drag spins it, scroll or pinch zooms
export function Bag({ game }: { game: Game }) {
  const shown = useGame((s) => s.bag);
  const specs = useGame((s) => s.specs);
  const yards = useGame((s) => s.yards);
  const playing = useGame((s) => s.screen === 'play');
  const [whole, setWhole] = useState(false);
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const card = useRef<HTMLDivElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const clubs = onShow(specs);
  const item = clubs.find((c) => c.model === shown) ?? clubs[0];
  const spec = specs[item.model];

  // takes the focus on the way in and hands it back on the way out
  useEffect(() => {
    const from = document.activeElement as HTMLElement | null;
    close.current?.focus();
    return () => { if (from?.isConnected) from.focus(); };
  }, []);

  // tells the studio where the panel is, so the club stays in the middle of the free space
  useEffect(() => {
    const el = card.current;
    if (!el) return;
    const tell = () => {
      const box = el.getBoundingClientRect();
      const side = !matchMedia('(max-width: 700px) and (min-height: 521px)').matches;
      game.stage.viewer?.setCovered(side ? (window.innerWidth - box.left) / window.innerWidth : 0, side ? 0.12 : (window.innerHeight - box.top) / window.innerHeight);
    };
    tell();
    const watch = new ResizeObserver(tell);
    watch.observe(el);
    window.addEventListener('resize', tell);
    return () => { watch.disconnect(); window.removeEventListener('resize', tell); };
  }, [game]);

  // one finger or the mouse spins, two fingers zoom
  const move = (e: ReactPointerEvent) => {
    const was = fingers.current.get(e.pointerId);
    const viewer = game.stage.viewer;
    if (!was || !viewer) return;
    if (fingers.current.size === 2) {
      const other = [...fingers.current].find(([id]) => id !== e.pointerId)![1];
      const before = Math.hypot(was.x - other.x, was.y - other.y), after = Math.hypot(e.clientX - other.x, e.clientY - other.y);
      if (before > 10 && after > 10) viewer.zoom(before / after);
    } else viewer.drag(e.clientX - was.x, e.clientY - was.y);
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };
  const drop = (e: ReactPointerEvent) => { fingers.current.delete(e.pointerId); };

  return (
    <section className="bag" aria-label="The bag">
      <button
        type="button" data-press="off" className="bag-stage" aria-label={`${item.name} in 3D. Arrow keys turn it, plus and minus zoom`}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); }}
        onPointerMove={move} onPointerUp={drop} onPointerCancel={drop}
        onWheel={(e) => game.stage.viewer?.zoom(Math.exp(e.deltaY * 0.0014))}
        onKeyDown={(e) => {
          const v = game.stage.viewer;
          const turns: Record<string, () => void> = {
            ArrowLeft: () => v?.drag(-14, 0), ArrowRight: () => v?.drag(14, 0), ArrowUp: () => v?.drag(0, -14), ArrowDown: () => v?.drag(0, 14),
            '+': () => v?.zoom(0.88), '=': () => v?.zoom(0.88), '-': () => v?.zoom(1.14),
          };
          if (e.key in turns) { turns[e.key](); e.preventDefault(); }
        }}
      />
      <button ref={close} type="button" className="button icon bag-close" aria-label="Close the bag" onClick={() => game.closeBag()}><Icon name="close" /></button>
      <div className="bag-card" ref={card}>
        <h2>{item.name}</h2>
        <p>{item.about}</p>
        <dl className="bag-facts">
          {spec?.loft != null && <div><dt>Loft</dt><dd>{spec.loft}°</dd></div>}
          {spec?.lie != null && <div><dt>Lie</dt><dd>{spec.lie}°</dd></div>}
          {spec && <div><dt>{item.model === 'ball' ? 'Width' : 'Length'}</dt><dd>{item.model === 'ball' ? `${(spec.length * 1000).toFixed(1)} mm` : `${(spec.length / 0.0254).toFixed(1)} in`}</dd></div>}
          {item.carry > 0 && <div><dt>Carries</dt><dd>{far(item.carry, yards)}</dd></div>}
          {item.club && item.club.speed > 0 && <div><dt>Ball speed</dt><dd>{item.club.speed} mph</dd></div>}
          {item.club && item.club.speed > 0 && <div><dt>Spin</dt><dd>{commas(item.club.spin)} rpm</dd></div>}
        </dl>
        {item.note && <p className="bag-note">{item.note}</p>}
        <div className="row bag-buttons">
          {item.model !== 'ball' && (
            <button type="button" className="button" aria-pressed={whole} onClick={() => { const v = game.stage.viewer; v?.setWhole(!whole); setWhole(!whole); }}>Whole club</button>
          )}
          {playing && item.club && <button type="button" className="button solid" onClick={() => game.takeClub(item.club!.id)}>Use this club</button>}
        </div>
        <ul className="bag-row" aria-label="Clubs">
          {clubs.map((c) => (
            <li key={c.model}>
              <button type="button" aria-pressed={c.model === item.model} aria-label={c.name} onClick={() => { setWhole(false); game.openBag(c.model); }}>{c.short}</button>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
