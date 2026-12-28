import type { Game } from '../game/game.ts';
import { useGame } from '../game/store.ts';
import home from './painted-home.webp';

// the loading screen. the bar follows the bytes that came in and then the steps that build the course
export function Loading({ game }: { game: Game | null }) {
  const progress = useGame((s) => s.progress);
  const text = useGame((s) => s.loadingText);
  const problem = useGame((s) => s.problem);
  // coming in from the clouds this stays a moment to fade out. the start screen's own title takes over from this one
  const leaving = useGame((s) => s.screen !== 'loading');
  return (
    <div className={leaving ? 'loading leaving' : 'loading'} aria-hidden={leaving}>
      {/* the painted course. on the way out the camera goes up through it into the clouds */}
      <div className="painting" style={{ backgroundImage: `linear-gradient(rgba(11, 24, 17, 0.5), rgba(11, 24, 17, 0.5)), url(${home})` }} />
      <div className="loading-box">
        {leaving ? <p className="title">Golf Explorer</p> : <h1 className="title">Golf Explorer</h1>}
        {problem ? (
          <div role="alert">
            <p>That course didn't load: {problem}.</p>
            <button type="button" className="button solid" onClick={() => void game?.load('practice')}>Open the practice course</button>
          </div>
        ) : (
          <>
            <div className="bar" role="progressbar" aria-label="Loading" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
              <span style={{ transform: `scaleX(${progress})` }} />
            </div>
            <p className="quiet">{text}</p>
          </>
        )}
      </div>
    </div>
  );
}
