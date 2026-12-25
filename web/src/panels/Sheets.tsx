import { useEffect, useRef, type ReactNode } from 'react';
import { holeLength } from '../course/format.ts';
import type { Game } from '../game/game.ts';
import { setState, useGame } from '../game/store.ts';
import { commas, far, toPar } from '../game/words.ts';
import { MOODS } from '../render/light.ts';
import { Slider } from '../ui/index.ts';
import { Icon } from './icons.tsx';
import { Credits } from './Menu.tsx';

// whichever side panel is open
export function Sheets({ game }: { game: Game }) {
  const panel = useGame((s) => s.panel);
  if (panel === 'data') return <Sheet title="Where the ground comes from"><DataSheet game={game} /></Sheet>;
  if (panel === 'settings') return <Sheet title="Settings"><SettingsSheet game={game} /></Sheet>;
  if (panel === 'holes') return <Sheet title="Holes"><HolesSheet game={game} /></Sheet>;
  return null;
}

// the frame around a side panel. takes the focus when it opens and gives it back when it closes
function Sheet({ title, children }: { title: string; children: ReactNode }) {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const from = document.activeElement as HTMLElement | null;
    box.current?.focus();
    return () => { if (from?.isConnected) from.focus(); };
  }, []);
  const close = () => setState({ panel: null });
  return (
    <dialog open className="sheet" aria-label={title} ref={box} tabIndex={-1}>
      <div className="sheet-top">
        <h2>{title}</h2>
        <button type="button" className="button icon plain" aria-label="Close" onClick={close}><Icon name="close" /></button>
      </div>
      <div className="sheet-body">{children}</div>
    </dialog>
  );
}

// the plain truth about the data. every number is read from the course file, and anything it doesn't say is left out
function DataSheet({ game }: { game: Game }) {
  const course = useGame((s) => s.course);
  const made = useGame((s) => s.made);
  const errorMap = useGame((s) => s.errorMap);
  const hasError = useGame((s) => s.hasError);
  const trees = useGame((s) => s.course?.trees.count ?? 0);
  if (!course) return null;
  const { lidar } = course;
  const typical = hasError ? game.ground?.errorStats() ?? null : null;
  // how far off the ground was from scan points kept back for testing, when the course file has it
  const { heldOutRmse } = lidar;
  const held = ([['whole course', heldOutRmse?.course], ['greens', heldOutRmse?.greens]] as const)
    .flatMap(([name, v]) => (typeof v === 'number' ? [`${(v * 100).toFixed(1)} cm on the ${name}`] : []));
  return (
    <>
      {made ? <p>This course is made up, so there's nothing to measure. The error map below is made up too, it only shows how one looks.</p> : (
        <>
          <p>A plane flew over with a laser and measured the ground. That scan became the hills, tees, bunkers and greens here, one height every {course.height.cell} m.</p>
          <dl className="facts-list">
            <div><dt>Scan</dt><dd>{lidar.dataset}</dd></div>
            <div><dt>Year</dt><dd>{lidar.year}{lidar.flown?.length ? `, flown ${lidar.flown.join(' to ')}` : ''}</dd></div>
            {Number.isFinite(lidar.groundPointsPerM2) && <div><dt>Ground points</dt><dd>{lidar.groundPointsPerM2} per square metre</dd></div>}
            {typical && <div><dt>Height error</dt><dd>about {typical.middle.toFixed(1)} cm in a typical spot, under {typical.most.toFixed(1)} cm for 95% of the measured ground</dd></div>}
            {held.length > 0 && <div><dt>Checked</dt><dd>against scan points left out on purpose: {held.join(', ')}</dd></div>}
            {typical && typical.empty > 0.001 && <div><dt>Filled in</dt><dd>{(typical.empty * 100).toFixed(1)}% had no ground points</dd></div>}
          </dl>
          {lidar.note && <p>{lidar.note}</p>}
        </>
      )}
      {hasError && (
        <>
          <label className="check"><input type="checkbox" checked={errorMap} onChange={(e) => game.set({ errorMap: e.target.checked })} /> Show the height error on the ground</label>
          {errorMap && (
            <div className="legend">
              <span className="ramp" />
              <span className="ramp-ends"><span>0 cm</span><span>{(typical?.top ?? 40) / 2}</span><span>{typical?.top ?? 40} cm or more</span></span>
              <span className="quiet">Grey stripes had no ground points, so the height there is filled in from around them.</span>
            </div>
          )}
        </>
      )}
      <h3>What's approximate</h3>
      <ul>
        {!made && !lidar.note && <li>The course may have changed since the scan.</li>}
        {!made && <li>The pins aren't the course's real ones. Those move all the time, so I put each one on a flat enough part of its green.</li>}
        {!made && <li>Fairway, green and bunker outlines are drawn by volunteers from photos, so the edges are only as good as the drawing.</li>}
        <li>{commas(trees)} trees {made ? 'were scattered at random' : 'have measured spots, heights and widths. The kind comes from its height, its color in the photo and what is known to grow here'}.</li>
        <li>{course?.far ? 'Buildings on and right around the course stand where the map has them, but how tall they are is mostly an estimate. Further out the hills, woods, towns and sea follow a rougher map, and the single trees and houses there are made up.' : 'Everything past the edge of the course is made up scenery.'}</li>
        {course.tees && <li>Tee yardages are from the {course.card || 'scorecard'}. The markers sit on the tee box that fits the card best, and the distances here are measured from them, so the two can differ by a few yards.</li>}
        <li>Flags get drawn up to three times too big and the ball bigger still, so you can find them from far away.</li>
        <li>The flight uses wind tunnel numbers for a golf ball. How the ball rolls in rough and sand is set by feel, and so is how much a shot can miss.</li>
        <li>Greens get measured from one height every {course.height.cell} m, and slopes across two metres. The big tilts are real, but small breaks slip between, so don't read a real putt off this.</li>
        <li>Distances are straight lines on the map. Plays like adds a yard for every yard of climb and takes one off for a drop, and leaves out wind and temperature.</li>
      </ul>
      <h3>Credits</h3>
      {course.credits.length > 0 && <ul>{course.credits.map((c) => <li key={c}>{c}</li>)}</ul>}
      <Credits />
    </>
  );
}

// units, green speed and wind
function SettingsSheet({ game }: { game: Game }) {
  const yards = useGame((s) => s.yards);
  const stimp = useGame((s) => s.stimp);
  const windMax = useGame((s) => s.windMax);
  const puttLine = useGame((s) => s.puttLine);
  const light = useGame((s) => s.light);
  const wind = yards ? `${Math.round(windMax / 0.44704)} mph` : `${windMax} m/s`;
  return (
    <>
      <div className="setting">
        <span className="setting-name">Time of day</span>
        <div className="moods" role="group" aria-label="Time of day">{MOODS.map((m) => <button key={m.id} type="button" className="button" aria-pressed={m.id === light} onClick={() => void game.setLight(m.id)}>{m.name}</button>)}</div>
      </div>
      <label className="check"><input type="checkbox" checked={yards} onChange={(e) => game.set({ yards: e.target.checked })} /> Yards and feet</label>
      <label className="check"><input type="checkbox" checked={puttLine} onChange={(e) => game.set({ puttLine: e.target.checked })} /> Show how a putt will roll</label>
      <div className="setting">
        <span className="setting-name">Green speed <strong>{stimp}</strong></span>
        <Slider label="Green speed, stimpmeter feet" value={stimp} min={6} max={14} step={0.5} valueText={`${stimp} feet`} onChange={(v) => game.set({ stimp: v })} />
        <p className="quiet">How many feet a ball rolls off a stimpmeter on flat ground.</p>
      </div>
      <div className="setting">
        <span className="setting-name">Strongest wind <strong>{windMax === 0 ? 'none' : wind}</strong></span>
        <Slider label="Strongest wind" value={windMax} min={0} max={12} step={1} valueText={wind} onChange={(v) => game.set({ windMax: v })} />
        <p className="quiet">Each hole gets a random wind up to this.</p>
      </div>
      <h3>Keys</h3>
      <dl className="keys">
        <div><dt>← →</dt><dd>aim, with shift for tiny steps</dd></div>
        <div><dt>↑ ↓</dt><dd>power</dd></div>
        <div><dt>Q E</dt><dd>change club</dd></div>
        <div><dt>Space</dt><dd>hit, or skip the shot</dd></div>
        <div><dt>C W</dt><dd>look at the clubs, build your own</dd></div>
        <div><dt>V</dt><dd>look at the landing spot</dd></div>
        <div><dt>O G</dt><dd>distances, the green</dd></div>
        <div><dt>P</dt><dd>play the hole</dd></div>
        <div><dt>L</dt><dd>change the time of day</dd></div>
        <div><dt>B N</dt><dd>hole before, next hole</dd></div>
      </dl>
    </>
  );
}

// every hole with its par, length and your score, tap one to go there
function HolesSheet({ game }: { game: Game }) {
  const course = useGame((s) => s.course);
  const current = useGame((s) => s.hole);
  const scores = useGame((s) => s.scores);
  const yards = useGame((s) => s.yards);
  const playing = useGame((s) => s.screen === 'play');
  const mode = useGame((s) => s.mode);
  if (!course) return null;
  const done = scores.filter((s) => s !== null).length;
  const total = scores.reduce<number>((n, v, i) => n + (v === null ? 0 : v - course.holes[i].par), 0);
  return (
    <>
      <ul className="holes">
        {course.holes.map((h, i) => (
          <li key={h.number}>
            <button type="button" aria-current={i === current} onClick={() => (playing ? game.play(i) : game.explore(mode, i))}>
              <span className="number">{h.number}</span>
              <span>Par {h.par}</span>
              <span>{far(holeLength(h), yards)}</span>
              <strong>{scores[i] ?? ''}</strong>
            </button>
          </li>
        ))}
      </ul>
      {done > 0 && <p>{done} {done === 1 ? 'hole' : 'holes'} played, {toPar(total)} so far.</p>}
    </>
  );
}
