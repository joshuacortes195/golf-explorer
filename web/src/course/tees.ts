import type { CourseInfo } from './format.ts';

// the paint on the tee markers and the buttons
export const TEE_COLORS: Record<string, string> = {
  black: '#1d1f1e', blue: '#1f5fbf', white: '#fbfaf5', red: '#c8321f', gold: '#d9a514', yellow: '#efc92a',
  green: '#2f7d3b', orange: '#e57a1c', teal: '#1b8f8f', tan: '#cdb285', brown: '#6d4426', silver: '#b9bec2',
};
export const teeColor = (name: string) => TEE_COLORS[name] ?? '#fbfaf5';

// most people play the white ones, so that's where it starts. without white it's the second longest
export function usualTee(info: CourseInfo): number {
  const sets = info.tees ?? [];
  const white = sets.findIndex((t) => t.color === 'white');
  return white >= 0 ? white : Math.min(1, Math.max(0, sets.length - 1));
}
