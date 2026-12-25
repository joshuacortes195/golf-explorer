import { useLayoutEffect, useRef } from 'react';
import type { Game } from '../game/game.ts';
import { setState, useGame } from '../game/store.ts';
import { Icon } from './icons.tsx';

// "Pebble Beach Golf Links" is plenty as "Pebble Beach" in a small box, the whole name is right under the list
const short = (name: string) => name.replace(/ Golf (Course|Club|Links)$| Course$/, '');

// the first screen: pick a course, then open its guide, fly it or play it
export function Menu({ game }: { game: Game }) {
  const courses = useGame((s) => s.courses);
  const course = useGame((s) => s.course);
  const made = useGame((s) => s.made);
  const arriving = useGame((s) => s.arriving);
  const title = useRef<HTMLHeadingElement>(null);

  // coming in from the clouds the title starts exactly where the loading screen had it, then moves to its own place
  useLayoutEffect(() => {
    const here = title.current, there = document.querySelector('.leaving .title');
    if (!here || !there) return;
    const [a, b] = [here, there].map((el) => { const r = document.createRange(); r.selectNodeContents(el); return r.getBoundingClientRect(); });
    here.style.setProperty('--from', `translate(${b.left - a.left}px, ${b.top - a.top}px) scale(${b.width / a.width})`);
  }, []);
  if (!course) return null;
  const par = course.holes.reduce((n, h) => n + h.par, 0);
  return (
    <main className="menu" data-arriving={arriving ?? undefined}>
      <div className="menu-box">
        <h1 className="title" ref={title}>Golf Explorer</h1>
        <p className="lead">{made ? 'A made up course to try things on. Fly it, then play it.' : 'A guide to real courses, measured by laser from the air. How far to the green and every bunker, and which way each green falls.'}</p>
        {courses.length > 1 && (
          <ul className="courses" aria-label="Courses">
            {courses.map((c) => (
              <li key={c.id}>
                <button type="button" aria-pressed={c.id === course.id} onClick={() => { if (c.id !== course.id) void game.load(c.id); }}>
                  <strong>{short(c.name)}</strong>
                  <span>{c.place.replace('California', 'CA').replace('Washington', 'WA')}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="picked">
          <h2>{course.name}</h2>
          <p className="quiet">{course.place}. {course.holes.length} holes, par {par}.</p>
        </div>
        <div className="row">
          <button type="button" className="button solid" onClick={() => game.explore('orbit')}>Open the guide</button>
          <button type="button" className="button" onClick={() => game.explore('fly')}>Fly it</button>
          <button type="button" className="button" onClick={() => game.play()}>Play it</button>
          <button type="button" className="button" onClick={() => game.openShop()}>Clubs and fitting</button>
          <button type="button" className="button icon" aria-label="About the ground data" onClick={() => setState({ panel: 'data' })}><Icon name="info" /></button>
        </div>
      </div>
      <Credits />
    </main>
  );
}

// who the data comes from, always one tap or less away
export function Credits() {
  const made = useGame((s) => s.made);
  if (made) return <p className="credits">This practice course is made up. Real ones use ground data from the U.S. Geological Survey and maps © OpenStreetMap contributors.</p>;
  return (
    <p className="credits">
      Ground data from the <a href="https://www.usgs.gov/3d-elevation-program" target="_blank" rel="noreferrer">U.S. Geological Survey 3D Elevation Program</a>.
      Holes and surfaces © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>.
    </p>
  );
}
