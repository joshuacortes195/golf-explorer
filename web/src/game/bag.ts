import { BAG, swing, type Club } from '../physics/clubs.ts';
import { Surface, type Ground } from '../physics/ground.ts';
import { playShot } from '../physics/shot.ts';

// what the club viewer shows for each modeled club. carry comes from the same physics as the game, a full swing on flat ground
// with no wind, in metres
export type ViewerClub = { model: string; name: string; short: string; about: string; note?: string; club: Club | null; carry: number };

const flat: Ground = { height: () => 0, normal: () => [0, 1, 0], surface: () => Surface.Fairway };
const make = (model: string, id: string, name: string, short: string, about: string, note?: string): ViewerClub => {
  const club = BAG.find((c) => c.id === id) ?? null;
  return { model, name, short, about, note, club, carry: club && club.speed > 0 ? playShot([0, 0, 0], swing(club, 1, 0), flat).carry : 0 };
};

const TOUR = "Ball speed and spin are PGA Tour averages from TrackMan, and the carry is what the ball does with them here. They don't come from the loft of this club.";
export const VIEWER_CLUBS: readonly ViewerClub[] = [
  make('driver', 'driver', 'Driver', 'D', 'The longest club and the biggest head, for hitting off a tee.', TOUR),
  make('wood3', 'wood3', '3 wood', '3W', 'A smaller driver with more loft, good from the fairway too.', TOUR),
  make('wood5', 'wood5', '5 wood', '5W', 'Shorter than the 3 wood and easier to get up in the air.', TOUR),
  make('hybrid4', 'hybrid', '4 hybrid', '4H', 'Half wood, half iron. Easier to hit than a long iron.', TOUR),
  make('iron3', 'iron3', '3 iron', '3', 'Long and low. The hardest iron to hit well.', TOUR),
  make('iron4', 'iron4', '4 iron', '4', 'A long iron for low shots that run.', TOUR),
  make('iron5', 'iron5', '5 iron', '5', 'For far approach shots.', TOUR),
  make('iron6', 'iron6', '6 iron', '6', 'Between the long irons and the easy ones.', TOUR),
  make('iron7', 'iron7', '7 iron', '7', 'The middle of the bag. Most people learn with this one.', TOUR),
  make('iron8', 'iron8', '8 iron', '8', 'A shorter approach club that lands softly.', TOUR),
  make('iron9', 'iron9', '9 iron', '9', 'Short, high shots that stop quickly.', TOUR),
  make('wedgePW', 'pw', 'Pitching wedge', 'PW', 'For full shots from close in, and long chips.', TOUR),
  make('wedge56', 'wedge56', '56° wedge', '56', 'Lots of loft for sand and for shots close to the green.', "There's no published average for this one, so the ball speed and spin are my own guess."),
  make('putter', 'putter', 'Putter', 'P', 'Almost no loft. It rolls the ball instead of lifting it.'),
  make('ball', 'none', 'The ball', '●', 'The dimples keep the air hugging the ball. They cut the drag, and with backspin they help it climb.'),
];

// only the clubs that have a model of their own, nobody should look at a 5 iron labeled as a 4 iron
const BASE = ['driver', 'wood3', 'hybrid4', 'iron5', 'iron7', 'iron9', 'wedge56', 'putter', 'ball'];
export const onShow = (specs: Record<string, unknown>) => {
  const listed = VIEWER_CLUBS.filter((c) => specs[c.model]);
  return listed.length ? listed : VIEWER_CLUBS.filter((c) => BASE.includes(c.model));
};
