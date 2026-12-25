# Golf Explorer

![The 7th at Pebble Beach from the air, a small green on a point with cliffs and surf around it](public/preview.jpg)

A guide to real golf courses in 3D, built from public laser scans of the ground: how far it is to the green and every bunker, and which way each green falls. You can pick your tees, look around freely, play the holes, and build your own clubs. Seven courses are in it, from Pebble Beach and Torrey Pines South to Goose Creek, with hills and trees where the scan found them, the real buildings and landmarks around them, and a ball that flies on published wind tunnel and test range numbers.

```
npm install
npm run dev        # http://localhost:4401
npm test           # physics and ground tests
npm run carry      # my carry distances next to the published ones
npm run lint
npm run build      # a plain static site in dist/
```

It's Vite, React, TypeScript and three.js. No backend, no keys, no accounts, and nothing gets requested from another site while it runs. All paths are relative, so `dist/` works in any folder, like `/golf-explorer/` on GitHub Pages. The picture a shared link shows needs a full address: build with `SITE_URL=https://example.com/golf/` if the site lives somewhere else.

## Links

The address follows along, so copying it (or the share button) opens the same place again. `course` is the folder name, `hole` counts from 1, `view` is `look` (distances), `green` or `play`, and looking around adds `eye`: the spot (x and z in metres), turn, tilt and distance. Playing always starts from the tee.

`?course=practice` opens a made up three hole course that gets built in the browser in the same format as the real ones. It's also what you get when there are no course files.

## Where things are

- `src/physics/` the ball: flight, bounce, roll, clubs, aiming. Plain TypeScript with no drawing code
- `src/course/` loads the course files and turns them into ground you can ask for a height, slope or surface. `guide.ts` works out the distances and reads the greens
- `src/shop/` the workshop: the real heads, shafts and grips with their numbers, and the clubs people build
- `src/render/` the picture: ground, trees, grass, sky, water, cameras, quality levels
- `src/game/` the rules, the score, the controls
- `src/panels/` the interface, with the bag, where you can look at each club up close (press C)
- `public/courses/`, `public/models/` the data and the modeled clubs

## The guide

**Tees** are the ones on the scorecard, in their own colors. The buttons float over the real tee boxes, and picking one moves every number, and where a round starts, to that tee. The markers sit on the tee box that fits the card's yards best. The straight line from there is often a few yards off the card, since cards measure along the hole.

**Distances** are straight lines on the map, from the tee or from wherever you tap. Tap a spot and one line goes to the green and another back to the tee, with the yards on both. The front number sits on the front edge of the green or bunker and the back number on the back edge, and they fold into one label when you're too far away to tell them apart. Front and back are where the line through the middle of the green crosses its edge. Bunkers and water come from the painted surface grid: every patch near the hole gets found, and the two numbers are its closest and farthest edge from where you stand, so what it takes to reach it and to clear it. A patch that's clearly closer to another hole is left out. "Plays about" adds a yard for every yard of climb and takes one off for a drop, the rule of thumb golfers use. It leaves out wind and temperature.

**Greens** are colored by slope, measured across two metres so one bad laser point can't make a slope up. White lines are 10 cm of height apart and the arrows point the way a ball rolls. The words on the card, like "back to front", come from laying one flat plane through the whole green as you come in. A green that was rebuilt after the scan won't match, so the card says which year it was measured, and four at Pebble Beach that I know were redone say they're out of date.

## The workshop

Every number is one a maker or a shop publishes, with a link to the page it came from in `src/shop/catalog.ts`. When a page didn't say something it's left out: most makers don't list what a head weighs, so the full weight only shows for the ones that do. Heads marked `carved` in the catalog are modeled from pictures of the real one (see [`models/carve/`](../models/README.md)). The rest are still my own shapes for that type of club, and the shaft colors are my guess from the name. The bag is saved in your browser and nowhere else. Brand names belong to their owners, and none of them have anything to do with this site.

**Fitting** takes your measurements and launch monitor numbers and picks a whole bag from those shelves, with the reason for each pick. Type the numbers in, or give it the PDF from a launch monitor. The PDF is read in your browser and never sent anywhere. The reader (`src/shop/sheet.ts`) looks for the names of the numbers and takes whatever lines up with them. I've checked it on one real TrackMan sheet. A scanned page has no text to read, so that one has to be typed.

Four charts in there are other people's, linked on the results: iron length and lie from PING's color code chart (I measured its lines off the picture), launch and spin from True Spec Golf, flex from Fairway Jockey and grip size from Golf Pride. Shaft weights, wedge steps and which type of head goes with which numbers are my own rules of thumb. The two carry distances come from the same ball flight as the course. If you only know an iron's speed, the driver's is worked out from TrackMan's tour averages. It's a starting point for a real fitter, and it only knows the clubs that are in here.

## The physics

**Flight.** Gravity, drag and lift, stepped with fourth order Runge-Kutta every 4 ms. Going from 4 ms to 0.5 ms moves a drive by less than a centimetre.

Drag and lift depend on the spin factor (spin times radius over speed). Up to 0.217 they come from the USGA's own test range: 43 shots printed with their numbers in US patent 6,186,002, averaged in groups. Past that they're my readings of Bearman and Harvey's wind tunnel curves, printed in Mehta's 1985 review. With that much spin the drag also changes with speed, so it's a small table over both. Spin dies off with the constant from Smits and Smith. Nothing was adjusted to make a carry distance come out right.

**Launch numbers** are the PGA Tour averages TrackMan hands out. This is my carry for the same ball speed, launch angle and spin, on flat ground at sea level with no wind:

| club | published carry | mine | difference | published height | mine | published land angle | mine | total |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Driver | 275 | 268.0 | -7.0 yd (-2.6%) | 32 | 30.3 | 38° | 35.8° | 285 |
| 3 wood | 243 | 248.0 | +5.0 yd (2.1%) | 30 | 29.4 | 43° | 39.0° | 262 |
| 5 wood | 230 | 230.1 | +0.1 yd (0.0%) | 31 | 31.0 | 47° | 42.6° | 241 |
| Hybrid | 225 | 218.8 | -6.2 yd (-2.8%) | 29 | 30.1 | 47° | 42.6° | 229 |
| 3 iron | 212 | 209.4 | -2.6 yd (-1.2%) | 27 | 29.0 | 46° | 42.5° | 219 |
| 4 iron | 203 | 198.8 | -4.2 yd (-2.1%) | 28 | 28.0 | 48° | 42.5° | 208 |
| 5 iron | 194 | 186.8 | -7.2 yd (-3.7%) | 31 | 28.2 | 49° | 43.7° | 194 |
| 6 iron | 183 | 176.3 | -6.7 yd (-3.7%) | 30 | 29.8 | 50° | 45.6° | 182 |
| 7 iron | 172 | 164.5 | -7.5 yd (-4.4%) | 32 | 30.8 | 50° | 47.3° | 168 |
| 8 iron | 160 | 156.6 | -3.4 yd (-2.1%) | 31 | 32.3 | 50° | 48.9° | 158 |
| 9 iron | 148 | 146.2 | -1.8 yd (-1.2%) | 30 | 32.8 | 51° | 50.0° | 147 |
| Pitching wedge | 136 | 132.8 | -3.2 yd (-2.3%) | 29 | 33.7 | 52° | 51.6° | 133 |

Root mean square difference: 5.1 yards

The test allows 5 percent. The 7 iron is the worst at 4.4, and most clubs land a little short. My balls also come down up to 6.5 degrees flatter than the published ones, so real irons stop a little faster than mine. I tried other ways to read the drag curves, and one of them got closer (3.5 yards), but this one follows the printed figures best, so I kept it.

The modeled clubs have modern lofts and the launch numbers are tour averages, so the carry doesn't come from the loft the bag shows.

A swing follows the ground: on an uphill lie the ball leaves higher by the angle of the slope, on a downhill lie lower.

The 56 degree wedge has no published row, so its launch numbers are my guess. The game's spread (the ellipse you see when aiming) and the speed you lose in rough and sand are game settings too.

**Bounce** is Penner's model: soft turf dents, so the ball bounces as if off a small ramp. The test follows his printed formulas exactly. His paper also works one example out, and I couldn't get his numbers from his own formulas: I get 4.2 m/s at 42 degrees where he prints 4.34 m/s at 34.1. The real measured bounce was 5.1 m/s at 33 degrees. For balls that skim the ground I hold the ramp back, since nobody measured those.

**Roll.** A rolling ball slows at 5/7 of friction times gravity. Green speed is the stimpmeter number: a ball leaving the ramp at 1.83 m/s rolls that many feet on flat ground. A putt drops when it crosses the middle of the hole slower than about 1.6 m/s, and it has to be slower the closer it runs to the edge. The friction for fairway, rough, sand and paths, and how lively they bounce, are set by feel. I found no published table for them.

## The picture

- the ground is one 32 by 32 square drawn a few hundred times, bigger the further out it is, and it slides between sizes so there are no pops or cracks
- eight kinds of plants: leafy trees, firs, pines, cypress, eucalyptus, palms, shrubs and cane. Cane stands in walls thousands of stalks deep, so it turns into its flat version much sooner than a tree does
- far trees are photos of the near ones, taken at startup from 8 sides and 3 heights with the sun already on them
- three times of day: golden hour, afternoon and a misty dawn, in the settings or with the L key. The sun stands still in each one, so every tree's shadow gets painted into a map of the course. Changing the time of day only redoes the sky, the tree photos and the shadow maps, about 0.15 s on my laptop, and your round goes on
- sun rays between the trees when you look toward the sun, and at dawn a low mist that lies in the dips. The mist is added up exactly along each line of sight, no steps
- the surface grid is a grid of squares, so path and green edges came out as stairs. While loading, each edge gets blurred along its own direction, which straightens it and keeps it sharp
- a flagpole and a club shaft are thinner than one dot of the shadow picture, so the ground works their shadows out exactly instead
- the land around the course uses the coarser `far` grids when the course file has them, and slides into the fine ground over 160 m. The two only agree at shared corners, up to 6.4 m apart in between, so the outside starts from the exact edge height and a test walks the whole edge looking for a step. The sea is a flat disc at sea level that goes out to the horizon
- water mirrors the sky and walks along the reflected line to find trees
- the club swings from two joints, the shoulders and the wrists, and the ball leaves at the moment the face gets there. If you asked your system for less motion the swing is skipped
- the first time you open it, the camera falls out of the clouds onto the start screen's own view. The clouds are seven flat sheets worked out in one pass over the screen, and it all happens after the speed test, so it costs no loading time. Any tap, key or scroll skips it, and shared links, a refresh and people who asked for less motion never get it
- shaders get built while the loading screen is up, or while you read the start screen, so the first swing doesn't stutter
- the scene gets drawn into a picture that can hold brighter than white, then finished: soft dark where things touch (twelve looks around each spot, at half size), a glow around the brightest parts, and a film like tone curve. It's skipped on the slope map, so its colors match the key
- close grass has single blades, clouds drag soft shadows over the course, leaves shade the leaves behind them, and cliffs get their rock looked up from the side so it doesn't smear
- seven quality levels, the top one is for a real graphics card. It times itself while loading, then keeps watching and steps up or down

## What isn't real

What the course file measured is real: the ground, and where the trees are, how tall and how wide. The kind of tree comes from its height, its color in an aerial photo and what's known to grow at that course, nobody walked around and checked. The buildings, power lines, fences and bridges stand where OpenStreetMap or the photo has them, and how tall they are is mostly an estimate. The ground's colors come from the photo, taken in May 2024 (August 2023 at Chambers Bay). Past the edge of the course, the shape of the land, the woods, the built up areas and the sea come from the `far` block when the file has one. The single trees and the houses further out are made up. Without that block all of it is made up and fades into mist. How cliffs, beaches and surf look is made up as well: anything steep and wild is painted as sandstone and anything within a few metres of sea level as sand. Small trees on faces steeper than 45 degrees get left out, the scan mostly sees the cliff there. The pins aren't the course's real ones. The swing is made up too, it only shows the hit, and the physics never looks at it. The page says all this too, under the info button, with the scan's year and error read from the file.

## Sources

- [US patent 6,186,002](https://patents.google.com/patent/US6186002B1/en), Method for determining coefficients of lift and drag of a golf ball, 2001. The sample input for its REG.BAS program lists the 43 shots
- R. D. Mehta, [Aerodynamics of sports balls](https://people.stfx.ca/smackenz/courses/HK474/Labs/Jump%20Float%20Lab/Mehta%201985%20Aerodynamics%20of%20sports%20balls.pdf), Annual Review of Fluid Mechanics 17, 1985. Figures 23 and 24 are Bearman and Harvey's lift and drag curves, from Golf ball aerodynamics, Aeronautical Quarterly 27, 1976
- A. J. Smits and D. R. Smith, A new aerodynamic model of a golf ball in flight, Science and Golf II, 1994. The spin constant is quoted in the same patent
- TrackMan, [PGA Tour averages](https://support.trackmangolf.com/hc/en-us/article_attachments/7349802113051)
- A. R. Penner, [The run of a golf ball](http://waddengolfacademy.com/putting/Penner_The%20Run%20of%20a%20Golf%20Ball.pdf), Canadian Journal of Physics 80, 2002
- A. R. Penner, The physics of putting, Canadian Journal of Physics 80, 2002, for the stimpmeter speed, also through others that quote it
- B. W. Holmes, Putting: how a golf ball and hole interact, American Journal of Physics 59, 1991, for the 1.6 m/s. I took the number from later papers that quote it
- Ground: U.S. Geological Survey 3D Elevation Program. Holes and surfaces: © OpenStreetMap contributors, ODbL
- Torrey Pines was scanned in 2014 and its map is newer than the 2019 rehab, so a few bunkers don't sit in a dip
- Aerial photos: USDA National Agriculture Imagery Program, public domain, hosted by Microsoft Planetary Computer
- Tees and yards: the clubs' and cities' own scorecards, except Pebble Beach (GolfPass) and Los Verdes (GolfingRecord)
- Land around the course: USGS 3DEP heights and NLCD 2021 land cover, public domain. Sea level: NOAA tide gauges
