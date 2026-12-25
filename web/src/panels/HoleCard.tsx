import { holeLength } from '../course/format.ts';
import type { Game } from '../game/game.ts';
import { setState, useGame } from '../game/store.ts';
import { far, short, toPar } from '../game/words.ts';
import { YARD } from '../physics/constants.ts';
import { useEffect, useState } from 'react';
import { Icon } from './icons.tsx';
import { GreenCard, Yardages } from './Guide.tsx';
import { HoleMap } from './HoleMap.tsx';

// top of the screen: which hole, how long, and while playing the strokes and what's left. plus the small round buttons
export function HoleCard({ game }: { game: Game }) {
  const course = useGame((s) => s.course);
  const index = useGame((s) => s.hole);
  const playing = useGame((s) => s.screen === 'play');
  const mode = useGame((s) => s.mode);
  const strokes = useGame((s) => s.strokes);
  const toPin = useGame((s) => Math.round(s.toPin * 10) / 10);
  const rise = useGame((s) => s.rise);
  const yards = useGame((s) => s.yards);
  const scores = useGame((s) => s.scores);
  const lie = useGame((s) => s.lie);
  const holed = useGame((s) => s.holed);
  const hole = course?.holes[index];
  const card = useGame((s) => s.course?.holes[s.hole]?.tees?.[s.tee]?.yards);
  if (!course || !hole) return null;
  const left = toPin < 30 ? short(toPin, yards) : far(toPin, yards);
  // the scorecard's number when there is one
  const long = far(card ? card * YARD : holeLength(hole), yards);
  const climb = Math.round(yards ? rise / 0.3048 : rise);
  const total = scores.reduce<number>((n, v, i) => n + (v === null ? 0 : v - course.holes[i].par), 0);

  return (
    <header className="top">
      <div className="hole">
        <button type="button" className="hole-main" aria-label={`Hole ${hole.number}, par ${hole.par}, ${long}. Choose a hole`} onClick={() => setState({ panel: 'holes' })}>
          <span className="number">{hole.number}</span>
          <span className="facts">
            <strong>Par {hole.par}</strong>
            <span>{long}</span>
          </span>
        </button>
        {playing && (
          <dl className="play-facts" aria-live="off">
            <div><dt>To pin</dt><dd>{holed ? 'In' : left}</dd></div>
            <div><dt>{climb < 0 ? 'Downhill' : climb > 0 ? 'Uphill' : 'Slope'}</dt><dd>{climb === 0 ? 'level' : `${Math.abs(climb)} ${yards ? 'ft' : 'm'}`}</dd></div>
            <div><dt>Lie</dt><dd>{lie}</dd></div>
            <div><dt>Strokes</dt><dd>{strokes}</dd></div>
            <div className="wide-only"><dt>Round</dt><dd>{toPar(total)}</dd></div>
          </dl>
        )}
        {!playing && mode === 'orbit' && <Yardages game={game} />}
        {!playing && mode === 'green' && <GreenCard />}
        {playing && <HoleMap game={game} />}
      </div>
      <nav className="tools" aria-label="Tools">
        <button type="button" className="button icon" aria-label="Courses and start screen" onClick={() => game.menu()}><Icon name="home" /></button>
        <ShareButton game={game} />
        <button type="button" className="button icon" aria-label="About the ground data" onClick={() => setState({ panel: 'data' })}><Icon name="info" /></button>
        <button type="button" className="button icon" aria-label="Settings" onClick={() => setState({ panel: 'settings' })}><Icon name="settings" /></button>
      </nav>
    </header>
  );
}

// copies a link to exactly this view, and says so for two seconds
function ShareButton({ game }: { game: Game }) {
  const [said, setSaid] = useState('');
  useEffect(() => {
    if (!said) return;
    const t = setTimeout(() => setSaid(''), 2200);
    return () => clearTimeout(t);
  }, [said]);
  return (
    <span className="share">
      <button
        type="button" className="button icon" aria-label="Share this view"
        onClick={() => { void game.share().then((r) => setSaid(r === 'copied' ? 'Link copied' : r === 'failed' ? 'Copy it from the address bar' : '')); }}
      ><Icon name="share" /></button>
      <span className="share-note" role="status" data-on={said !== ''}>{said}</span>
    </span>
  );
}
