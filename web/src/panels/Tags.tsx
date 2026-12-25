import { useEffect, useRef } from 'react';
import type { Game } from '../game/game.ts';
import { useGame } from '../game/store.ts';
import { far, short } from '../game/words.ts';

// two small labels that float in the scene: how far the pin is, and how far the aimed shot carries
export function Tags({ game }: { game: Game }) {
  const pin = useRef<HTMLDivElement>(null);
  const land = useRef<HTMLDivElement>(null);
  const screen = useGame((s) => s.screen);
  const toPin = useGame((s) => Math.round(s.toPin * 10) / 10);
  const carry = useGame((s) => Math.round(s.carry * 10) / 10);
  const yards = useGame((s) => s.yards);
  const busy = useGame((s) => s.busy);
  const onPutt = useGame((s) => s.toPin < 25 && s.screen === 'play');
  const flying = useGame((s) => s.mode === 'fly' && s.screen === 'explore');

  // hands the elements to the stage, it moves them every frame
  useEffect(() => {
    game.stage.setTags(pin.current, land.current);
    return () => game.stage.setTags(null, null);
  }, [game]);

  const bag = useGame((s) => s.bag !== null);
  // in the guide it's the middle of the green, my pins are made up
  const middle = useGame((s) => (s.screen === 'explore' && s.mode === 'orbit' && s.guide ? s.guide.green.middle : null));
  const onGreen = useGame((s) => s.mode === 'green' && s.screen === 'explore');
  const on = !bag && !onGreen && (screen === 'play' || screen === 'explore');
  return (
    <div className="tags" aria-hidden="true">
      <div ref={pin} className="tag-at"><span className={`tag pin ${on && !onPutt ? '' : 'off'}`}>{flying ? 'Pin' : middle !== null ? `Green ${far(middle, yards)}` : far(toPin, yards)}</span></div>
      <div ref={land} className="tag-at"><span className={`tag carry ${on && screen === 'play' && !busy ? '' : 'off'}`}>{carry < 20 ? short(carry, yards) : far(carry, yards)} carry</span></div>
    </div>
  );
}
