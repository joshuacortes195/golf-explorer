// small line icons, all drawn on the same 20 px square
const PATHS = {
  left: 'M12.5 4.5 7 10l5.5 5.5',
  right: 'M7.5 4.5 13 10l-5.5 5.5',
  play: 'M7 4.5v11l8.5-5.5z',
  pause: 'M7 5v10M13 5v10',
  info: 'M10 9v5M10 6v.2M17.5 10a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0',
  settings: 'M3 6h7M14 6h3M3 14h3M10 14h7M12 4v4M8 12v4',
  close: 'm5 5 10 10M15 5 5 15',
  up: 'M10 15.5v-11M5 9l5-5 5 5',
  down: 'M10 4.5v11M5 11l5 5 5-5',
  list: 'M4 5.5h12M4 10h12M4 14.5h12',
  share: 'M10 12.5v-9M6.5 6.5 10 3l3.5 3.5M6 9.5H4.5v7h11v-7H14',
  home: 'M3.5 9.5 10 4l6.5 5.5M5.5 8.5V16h9V8.5',
};
export type IconName = keyof typeof PATHS;

export function Icon({ name }: { name: IconName }) {
  return (
    <svg viewBox="0 0 20 20" width="20" height="20" fill={name === 'play' ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}
