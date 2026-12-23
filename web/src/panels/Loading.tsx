import type { Game } from '../game/game.ts';
import { useGame } from '../game/store.ts';

// the loading screen. the bar follows the bytes that came in and then the steps that build the course
export function Loading({ game }: { game: Game | null }) {
  const progress = useGame((s) => s.progress);
  const text = useGame((s) => s.loadingText);
  const problem = useGame((s) => s.problem);
  return (
    <div className="loading">
      <div className="loading-box">
        <h1 className="title">Golf Explorer</h1>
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
