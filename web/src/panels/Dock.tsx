import { useEffect, useRef } from 'react';
import type { Game } from '../game/game.ts';
import { useGame, type Mode } from '../game/store.ts';
import { far, short } from '../game/words.ts';
import { BAG, isPutter } from '../physics/clubs.ts';
import { GlidePill, Slider } from '../ui/index.ts';
import { Icon } from './icons.tsx';

// the panel at the bottom: moving around a hole, or setting up a shot
export function Dock({ game }: { game: Game }) {
  const box = useRef<HTMLDivElement>(null);
  const screen = useGame((s) => s.screen);
  const note = useGame((s) => s.note);
  const holed = useGame((s) => s.holed);

  // tells the camera how much of the screen the dock covers, so the ball stays in the open part
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const tell = () => { game.stage.setCovered(el.offsetHeight / window.innerHeight); };
    tell();
    const watch = new ResizeObserver(tell);
    watch.observe(el);
    return () => watch.disconnect();
  }, [game]);

  return (
    <div className="dock" ref={box}>
      <div className="note-spot" aria-live="polite">
        {note && !holed && <p className={`note ${note.bad ? 'bad' : ''}`}><strong>{note.title}</strong> {note.detail}</p>}
      </div>
      {screen === 'explore' ? <ExploreDock game={game} /> : holed ? <HoledDock game={game} /> : <PlayDock game={game} />}
    </div>
  );
}

const MODES: { id: Mode; label: string }[] = [{ id: 'orbit', label: 'Distances' }, { id: 'green', label: 'Green' }, { id: 'fly', label: 'Flyover' }];

// the guide's three views, plus getting to other holes. playing it is the extra
function ExploreDock({ game }: { game: Game }) {
  const mode = useGame((s) => s.mode);
  const flying = useGame((s) => s.flying);
  const flown = useGame((s) => s.flown);
  const tabs = useRef<HTMLDivElement>(null);
  return (
    <div className="panel explore">
      <div className="row between">
        <button type="button" className="button icon" aria-label="Previous hole" onClick={() => game.nextHole(-1)}><Icon name="left" /></button>
        <div className="tabs" ref={tabs}>
          <GlidePill hostRef={tabs} activeKey={mode} />
          {MODES.map((m) => (
            <button key={m.id} type="button" aria-pressed={mode === m.id} data-press="off" onClick={() => game.explore(m.id)}>{m.label}</button>
          ))}
        </div>
        <button type="button" className="button icon" aria-label="Next hole" onClick={() => game.nextHole(1)}><Icon name="right" /></button>
      </div>
      {mode === 'fly' ? (
        <div className="row">
          <button type="button" className="button icon plain" aria-label={flying ? 'Pause' : 'Play the flyover'} onClick={() => game.togglePlay()}><Icon name={flying ? 'pause' : 'play'} /></button>
          <Slider label="Place in the flyover" value={flown} max={1} step={0.01} valueText={`${Math.round(flown * 100)} percent`} onChange={(v) => game.scrub(v)} className="grow" />
          <button type="button" className="button" onClick={() => game.play()}>Play it</button>
        </div>
      ) : <div className="row between"><p className="quiet hint">{mode === 'green' ? 'Drag to turn it, pinch or scroll to zoom.' : 'Tap anywhere to measure from there. Drag to turn, pinch or scroll to zoom.'}</p><button type="button" className="button" onClick={() => game.play()}>Play it</button></div>}
    </div>
  );
}

// club, power, wind and the hit button
function PlayDock({ game }: { game: Game }) {
  const index = useGame((s) => s.club);
  const power = useGame((s) => s.power);
  const carry = useGame((s) => s.carry);
  const yards = useGame((s) => s.yards);
  const busy = useGame((s) => s.busy);
  const lift = useGame((s) => s.lift);
  const wind = useGame((s) => s.wind);
  const seen = useGame((s) => s.windSeen);
  const club = BAG[index];
  const putt = isPutter(club);
  const reach = putt ? short(carry, yards) : far(carry, yards);
  if (busy) {
    return <div className="panel watching"><button type="button" className="button" onClick={() => game.skip()}>Skip to the end</button></div>;
  }
  return (
    <div className="panel play">
      <div className="row between">
        <div className="club" role="group" aria-label="Club">
          <button type="button" className="button icon plain" aria-label="Longer club" disabled={index === 0} onClick={() => game.pickClub(index - 1)}><Icon name="left" /></button>
          <button type="button" className="club-name" aria-label={`${club.name}, ${putt ? 'rolls' : 'carries'} ${reach}. Look at it`} onClick={() => game.openBag()}>
            <strong>{club.name}</strong><span>{putt ? 'rolls' : 'carries'} {reach}</span>
          </button>
          <button type="button" className="button icon plain" aria-label="Shorter club" disabled={index === BAG.length - 1} onClick={() => game.pickClub(index + 1)}><Icon name="right" /></button>
        </div>
        {!putt && <Wind speed={wind} way={seen} yards={yards} />}
        <button type="button" className="button icon" aria-pressed={lift} aria-label={lift ? 'Back behind the ball' : 'Look at the landing spot'} onClick={() => game.setLift(lift ? 0 : 1)}><Icon name={lift ? 'down' : 'up'} /></button>
      </div>
      <div className="row">
        <Slider
          label={putt ? 'How hard to putt' : 'Power'} value={Math.round(power * 100)} min={putt ? 3 : 35} max={100} step={1}
          valueText={`${Math.round(power * 100)} percent, ${reach}`} onChange={(v) => game.setPower(v / 100)} className="grow"
        />
        <output className="power">{Math.round(power * 100)}%</output>
        <button type="button" className="button solid hit" onClick={() => void game.hit()}>{putt ? 'Putt' : 'Hit'}</button>
      </div>
    </div>
  );
}

// which way the wind blows, seen from behind the ball. up means it helps
function Wind({ speed, way, yards }: { speed: number; way: number; yards: boolean }) {
  const shown = yards ? `${Math.round(speed / 0.44704)} mph` : `${speed.toFixed(1)} m/s`;
  const c = Math.cos(way), s = Math.sin(way);
  const word = speed < 0.3 ? 'calm' : c > 0.7 ? 'helping' : c < -0.7 ? 'against you' : s > 0 ? 'blowing right' : 'blowing left';
  return (
    <div className="wind" role="img" aria-label={`Wind ${shown}, ${word}`}>
      <svg viewBox="0 0 24 24" width="22" height="22" style={{ transform: `rotate(${way}rad)`, opacity: speed < 0.3 ? 0.3 : 1 }} aria-hidden="true">
        <path d="M12 21V4M6 10l6-6 6 6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span>{shown}</span>
    </div>
  );
}

// the ball is in: what you made and where to go next
function HoledDock({ game }: { game: Game }) {
  const note = useGame((s) => s.note);
  return (
    <div className="panel holed" role="status">
      <div className="holed-words"><strong>{note?.title}</strong><span>{note?.detail}</span></div>
      <button type="button" className="button" onClick={() => game.play()}>Again</button>
      <button type="button" className="button solid" onClick={() => game.nextHole()}>Next hole</button>
    </div>
  );
}
