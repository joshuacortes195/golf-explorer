import type { Mode } from './store.ts';

// the page's address remembers where you are: the course, the hole and the view, so a copied link opens the same place
export type Place = {
  course: string | null;
  // counted from 0, null means the start screen
  hole: number | null;
  view: Mode | 'play';
  // how far through the flyover, 0 to 1
  at: number | null;
  // looking around: the spot it looks at (x, z), the turn, the tilt and how far away
  eye: [number, number, number, number, number] | null;
};

const VIEWS = { fly: 'fly', look: 'orbit', green: 'green', play: 'play' } as const;
const inside = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

// anyone can type anything in an address, so odd values get dropped and wild numbers pulled back in
export function readPlace(search: string): Place {
  const q = new URLSearchParams(search);
  const number = Number(q.get('hole') ?? NaN);
  const view = q.get('view') ?? '';
  const at = Number(q.get('at') ?? NaN);
  const eye = (q.get('eye') ?? '').split('_').map((v) => (v === '' ? NaN : Number(v)));
  return {
    course: q.get('course'),
    hole: Number.isInteger(number) && number >= 1 ? number - 1 : null,
    view: Object.hasOwn(VIEWS, view) ? VIEWS[view as keyof typeof VIEWS] : 'fly',
    at: Number.isFinite(at) ? inside(at, 0, 1) : null,
    eye: eye.length === 5 && eye.every(Number.isFinite)
      ? [inside(eye[0], -3000, 3000), inside(eye[1], -3000, 3000), eye[2] % (Math.PI * 2), inside(eye[3], 0.06, 1.45), inside(eye[4], 12, 1600)] : null,
  };
}

export function writePlace(place: Place): string {
  const q = new URLSearchParams();
  if (place.course) q.set('course', place.course);
  if (place.hole !== null) {
    q.set('hole', String(place.hole + 1));
    q.set('view', place.view === 'orbit' ? 'look' : place.view);
    if (place.view === 'fly' && place.at !== null) q.set('at', place.at.toFixed(2));
    if (place.view === 'orbit' && place.eye) q.set('eye', place.eye.map((v, i) => v.toFixed(i === 2 || i === 3 ? 2 : 0)).join('_'));
  }
  const s = q.toString();
  return s ? `?${s}` : '';
}
