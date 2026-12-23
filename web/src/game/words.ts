import { YARD } from '../physics/constants.ts';

// distances in the unit people picked
export const far = (m: number, yards: boolean) => `${Math.round(yards ? m / YARD : m)} ${yards ? 'yd' : 'm'}`;
// short distances, for putts
export const short = (m: number, yards: boolean) => (yards ? `${Math.round(m / 0.3048)} ft` : `${m.toFixed(1)} m`);

// 7,097 with its comma. the browser's own formatter takes 20 to 40 ms the first time it's used, enough to feel
export const commas = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, ',');

// what golfers call a score
export function scoreName(strokes: number, par: number): string {
  if (strokes === 1) return 'Hole in one';
  const names: Record<number, string> = { [-3]: 'Albatross', [-2]: 'Eagle', [-1]: 'Birdie', 0: 'Par', 1: 'Bogey', 2: 'Double bogey', 3: 'Triple bogey' };
  return names[strokes - par] ?? `${strokes - par} over`;
}

// +2, E or -1
export const toPar = (n: number) => (n === 0 ? 'E' : n > 0 ? `+${n}` : `${n}`);
