import { useEffect, useRef, useState } from 'react';
import { tiltWords, type HazardAt } from '../course/guide.ts';
import type { Game } from '../game/game.ts';
import { isRebuilt } from '../course/rebuilt.ts';
import { useGame } from '../game/store.ts';
import { short } from '../game/words.ts';
import { YARD } from '../physics/constants.ts';
import { SLOPE_STOPS } from '../render/green.ts';

const count = (m: number, yards: boolean) => Math.round(yards ? m / YARD : m);
const NAMES = { left: 'Left', right: 'Right' } as const;
const nameOf = (h: HazardAt) => (h.kind === 'water' ? (h.side === 'across' ? 'Water in front' : `Water ${h.side}`) : h.side === 'across' ? (h.byGreen ? 'Greenside bunker' : 'Bunker in the middle') : `${NAMES[h.side]} ${h.byGreen ? 'greenside ' : ''}bunker`);

// the yardage card: front, middle and back of the green, then everything in the way with how far to reach it and to clear it
export function Yardages({ game }: { game: Game }) {
  const guide = useGame((s) => s.guide);
  const moved = useGame((s) => s.moved);
  const yards = useGame((s) => s.yards);
  const [open, setOpen] = useState(() => window.innerWidth > 700 && window.innerHeight > 620);
  if (!guide) return null;
  const { green, hazards } = guide;
  const climb = Math.round(yards ? green.rise / 0.3048 : green.rise);
  const plays = count(green.plays, yards) - count(green.middle, yards);
  return (
    <section className="yardages" aria-label="Distances">
      <div className="from">
        <span>{moved ? 'From your spot' : 'From the tee'}, {yards ? 'yards' : 'metres'}</span>
        {moved && <button type="button" className="link" onClick={() => game.measureFrom(null)}>Back to the tee</button>}
      </div>
      <dl className="fmb" aria-live="polite">
        <div><dt>Front</dt><dd>{green.on ? 'On' : count(green.front, yards)}</dd></div>
        <div className="mid"><dt>Middle</dt><dd>{count(green.middle, yards)}</dd></div>
        <div><dt>Back</dt><dd>{count(green.back, yards)}</dd></div>
      </dl>
      <p className="quiet">{climb === 0 ? 'Level with you' : `${Math.abs(climb)} ${yards ? 'ft' : 'm'} ${climb > 0 ? 'up' : 'down'}`}{plays !== 0 && `, plays about ${count(green.plays, yards)}`}</p>
      {hazards.length > 0 && (
        <>
          <button type="button" className="link hazards-open" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide' : 'Show'} bunkers and water ({hazards.length})</button>
          {open && (
            <table>
              <thead><tr><th scope="col">Ahead</th><th scope="col">Reach</th><th scope="col">Carry</th></tr></thead>
              <tbody>
                {hazards.map((h, i) => <tr key={i}><th scope="row"><i data-kind={h.kind} aria-hidden="true" />{nameOf(h)}</th><td>{count(h.reach, yards)}</td><td>{count(h.carry, yards)}</td></tr>)}
              </tbody>
            </table>
          )}
        </>
      )}
    </section>
  );
}

// the green's own card: which way it tilts, how steep it gets, how big it is, and what the colors mean
export function GreenCard() {
  const read = useGame((s) => s.read);
  const yards = useGame((s) => s.yards);
  const spot = useGame((s) => s.spot);
  const year = useGame((s) => (s.made ? null : s.course?.lidar.year));
  const old = useGame((s) => !s.made && isRebuilt(s.course?.id, s.course?.holes[s.hole]?.number ?? 0));
  if (!read) return null;
  const size = (m: number) => `${count(m, yards)} ${yards ? 'yd' : 'm'}`;
  return (
    <section className="yardages" aria-label="The green">
      <p className="tilt">Falls {tiltWords(read)}</p>
      <dl className="green-facts">
        <div><dt>Average slope</dt><dd>{(read.average * 100).toFixed(1)}%</dd></div>
        <div><dt>Steepest parts</dt><dd>{(read.steep * 100).toFixed(1)}%</dd></div>
        <div><dt>High to low</dt><dd>{short(read.drop, yards)}</dd></div>
        <div><dt>Size</dt><dd>{size(read.deep)} deep, {size(read.wide)} wide</dd></div>
      </dl>
      {old ? <p className="warn">This green was redone after it was measured in {year}, so these slopes are out of date.</p>
        : year && <p className="quiet">Measured in {year}. A green rebuilt since then won't match.</p>}
      <div className="slope-key">
        <span className="slope-ramp" style={{ background: `linear-gradient(90deg, ${SLOPE_STOPS.map(([s, c]) => `${c} ${(s / SLOPE_STOPS[SLOPE_STOPS.length - 1][0]) * 100}%`).join(', ')})` }} />
        <span className="ramp-ends"><span>flat</span><span>3%</span><span>6% or more</span></span>
      </div>
      <p className="quiet" aria-live="polite">{spot ? `Where you tapped it falls ${(spot.slope * 100).toFixed(1)}%.` : 'Arrows show which way a ball rolls. Tap a spot for its slope.'} Each white line is {yards ? '4 inches' : '10 cm'} of height.</p>
    </section>
  );
}

// the labels that float over the bunkers and water, plus the one on the spot you tapped
export function Marks({ game }: { game: Game }) {
  const guide = useGame((s) => (s.screen === 'explore' && s.mode === 'orbit' && !s.bag ? s.guide : null));
  const spot = useGame((s) => (s.screen === 'explore' && s.mode === 'green' && !s.bag ? s.spot : null));
  const yards = useGame((s) => s.yards);
  const box = useRef<HTMLDivElement>(null);
  const list = guide?.hazards ?? [];

  // hands every label and its place to the stage, which moves them each frame
  useEffect(() => {
    const els = [...(box.current?.children ?? [])] as HTMLElement[];
    const places = spot ? [spot.at] : list.map((h) => h.at);
    game.stage.setMarks(els.map((el, i) => ({ el, at: places[i] })));
    return () => game.stage.setMarks([]);
  });
  return (
    <div className="tags" aria-hidden="true" ref={box}>
      {spot ? <div className="tag-at"><span className="tag slope">{(spot.slope * 100).toFixed(1)}%</span></div>
        : list.map((h, i) => <div key={i} className="tag-at"><span className={`tag ${h.kind}`}>{count(h.reach, yards)} to {count(h.carry, yards)}</span></div>)}
    </div>
  );
}
