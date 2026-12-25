import { useEffect, useRef, useState } from 'react';
import { Game } from './game/game.ts';
import { useGame } from './game/store.ts';
import { listen } from './game/input.ts';
import { Bag } from './panels/Bag.tsx';
import { Dock } from './panels/Dock.tsx';
import { Marks } from './panels/Guide.tsx';
import { HoleCard } from './panels/HoleCard.tsx';
import { Loading } from './panels/Loading.tsx';
import { Menu } from './panels/Menu.tsx';
import { Shop } from './panels/Shop.tsx';
import { Sheets } from './panels/Sheets.tsx';
import { Tags } from './panels/Tags.tsx';
import { prefersReducedMotion } from './ui/index.ts';

// old browsers and some locked down ones can't draw this
function hasWebGL2() {
  return !!document.createElement('canvas').getContext('webgl2');
}

// the whole page: the 3d canvas with the panels floating on top
export function App() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [game, setGame] = useState<Game | null>(null);
  const [works] = useState(hasWebGL2);
  const screen = useGame((s) => s.screen);
  const bag = useGame((s) => s.bag !== null);
  const shop = useGame((s) => s.shop);
  const high = useGame((s) => s.arriving === 'high');

  // starts the 3d side once the canvas is on the page
  useEffect(() => {
    if (!canvas.current) return;
    const made = new Game(canvas.current, prefersReducedMotion());
    setGame(made);
    const stop = listen(made, canvas.current);
    let raf = 0;
    const tick = () => { made.tick(); raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    void made.open();
    // lets the test scripts look inside
    (window as unknown as { golf: Game }).golf = made;
    return () => { cancelAnimationFrame(raf); stop(); made.stage.dispose(); };
  }, []);

  if (!works) {
    return <main className="broken"><h1>Golf Explorer</h1><p>This needs WebGL 2, and this browser doesn't have it turned on. A current version of Chrome, Safari, Firefox or Edge will work.</p></main>;
  }
  return (
    <>
      <canvas ref={canvas} className="view" tabIndex={-1} aria-label="3D view of the golf course" />
      {game && <Marks game={game} />}
      {game && <Tags game={game} />}
      {game && bag && (shop ? <Shop game={game} /> : <Bag game={game} />)}
      {game && !bag && (screen === 'explore' || screen === 'play') && (
        <>
          <HoleCard game={game} />
          <Dock game={game} />
        </>
      )}
      {game && !bag && screen === 'menu' && <Menu game={game} />}
      {game && screen !== 'loading' && <Sheets game={game} />}
      {(screen === 'loading' || high) && <Loading game={game} />}
    </>
  );
}
