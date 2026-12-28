import { useSyncExternalStore } from 'react';
import type { CourseEntry, CourseInfo, XZ } from '../course/format.ts';
import type { GreenAt, GreenRead, HazardAt } from '../course/guide.ts';
import { isMood, type Mood } from '../render/light.ts';
import type { ModelInfo } from '../render/models.ts';

export type Screen = 'loading' | 'menu' | 'explore' | 'play';
export type Panel = 'data' | 'settings' | 'holes' | 'score' | null;
// the yardage guide, and the green up close
export type Mode = 'orbit' | 'green';

// what the last shot did, shown in a small line over the dock
export type Note = { title: string; detail: string; bad?: boolean } | null;

// everything the panels show. the 3d side writes it, react reads it
export type State = {
  screen: Screen;
  progress: number;
  // coming in from the clouds: high is before the words show, low is while they come in
  arriving: 'high' | 'low' | null;
  loadingText: string;
  problem: string | null;
  courses: CourseEntry[];
  course: CourseInfo | null;
  made: boolean;
  hole: number;
  mode: Mode;
  // which set of tees everything starts from, counted from the back ones
  tee: number;
  panel: Panel;
  // the guide: distances from the tee or from a tapped spot, how the green reads, and the slope where someone tapped it
  guide: { green: GreenAt; hazards: HazardAt[] } | null;
  // the tapped spot everything is measured from, null for the tee, and how far the tee is from it
  moved: XZ | null;
  fromTee: number;
  read: GreenRead | null;
  spot: { at: XZ; slope: number } | null;
  // the club viewer: which model it shows, or null when it's closed. specs are the modeled clubs' own numbers
  bag: string | null;
  // true while the workshop is open. it uses the same room as the club viewer, so bag is set too
  shop: boolean;
  specs: Record<string, ModelInfo | undefined>;
  // the shot being set up
  club: number;
  power: number;
  carry: number;
  lift: boolean;
  busy: boolean;
  lie: string;
  // metres to the pin, and how much higher the pin is
  toPin: number;
  rise: number;
  strokes: number;
  scores: (number | null)[];
  holed: boolean;
  note: Note;
  // wind speed in m/s, the way it blows to in radians, and that angle as seen from behind the ball
  wind: number;
  windWay: number;
  windSeen: number;
  // settings
  yards: boolean;
  stimp: number;
  windMax: number;
  puttLine: boolean;
  light: Mood;
  errorMap: boolean;
  hasError: boolean;
};

let state: State = {
  screen: 'loading', progress: 0, arriving: null, loadingText: 'Getting the course', problem: null, courses: [], course: null, made: false,
  hole: 0, mode: 'orbit', tee: 0, panel: null, guide: null, moved: null, fromTee: 0, read: null, spot: null, bag: null, shop: false, specs: {}, club: 0, power: 1, carry: 0, lift: false, busy: false, lie: '',
  toPin: 0, rise: 0, strokes: 0, scores: [], holed: false, note: null, wind: 0, windWay: 0, windSeen: 0,
  yards: true, stimp: 10, windMax: 4, puttLine: true, light: 'painted', errorMap: false, hasError: false,
};
const listeners = new Set<() => void>();

export const getState = () => state;

// changes some values and tells react, only when something really changed
export function setState(next: Partial<State>) {
  const changed = (Object.keys(next) as (keyof State)[]).some((k) => state[k] !== next[k]);
  if (!changed) return;
  state = { ...state, ...next };
  for (const l of listeners) l();
}

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

// a react component reads one value and only redraws when that value changes
export function useGame<T>(pick: (s: State) => T): T {
  return useSyncExternalStore(subscribe, () => pick(state));
}

// settings stick between visits. anything odd in the saved copy is ignored
const KEY = 'golf-explorer-settings';
export function loadSettings() {
  try {
    const s: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    if (typeof s !== 'object' || !s) return;
    const v = s as Record<string, unknown>;
    const n = (k: string, lo: number, hi: number, d: number) => (typeof v[k] === 'number' && v[k] >= lo && v[k] <= hi ? v[k] : d);
    setState({
      yards: v.yards !== false, puttLine: v.puttLine !== false,
      stimp: n('stimp', 6, 14, 10), windMax: n('windMax', 0, 12, 4), light: isMood(v.light) ? v.light : 'painted',
    });
  } catch { /* private windows can't save, the defaults are fine */ }
}
export function saveSettings() {
  const { yards, stimp, windMax, puttLine, light } = state;
  try { localStorage.setItem(KEY, JSON.stringify({ yards, stimp, windMax, puttLine, light })); } catch { /* same as above */ }
}
