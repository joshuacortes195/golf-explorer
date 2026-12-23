# Golf Explorer, the web app

Fly over a real golf course in 3D, stand on a tee, pick a club and hit a shot over the real ground. It's a static page: Vite, React, TypeScript and three.js. No backend, no keys, no accounts, and nothing gets requested from another site while it runs.

```
npm install
npm run dev        # http://localhost:4401
npm test           # physics and ground tests
npm run carry      # my carry distances next to the published ones
npm run lint
npm run build
```

`?course=practice` opens a made up three hole course that gets built in the browser in the same format as the real ones. It's also what you get when there are no course files.

## Where things are

- `src/physics/` the ball: flight, bounce, roll, clubs, aiming. Plain TypeScript with no drawing code
- `src/course/` loads the course files and turns them into ground you can ask for a height, slope or surface
- `src/render/` the picture: ground, trees, grass, sky, water, cameras, quality levels
- `src/game/` the rules, the score, the controls
- `src/panels/` the interface
- `public/courses/`, `public/models/` the data and the modeled clubs

## The physics

**Flight.** Gravity, drag and lift, stepped with fourth order Runge-Kutta every 4 ms. Going from 4 ms to 0.5 ms moves a drive by less than a centimetre.

Drag and lift depend on the spin factor (spin times radius over speed). Lift, and drag from a spin factor of 0.2 up, are my readings of the Bearman and Harvey wind tunnel curves. Those balls are from 1976, and newer ones have less drag at low spin: Lyu and others measured close to 0.2 without spin, so the low end of my drag curve starts at 0.21 instead of their 0.23. Spin dies off with the constant from Smits and Smith. Nothing was adjusted to make a carry distance come out right.

**Launch numbers** are the PGA Tour averages TrackMan hands out. This is my carry for the same ball speed, launch angle and spin, on flat ground at sea level with no wind:

| club | published carry | mine | difference | published height | mine | published land angle | mine | total |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Driver | 275 | 271.3 | -3.7 yd (-1.4%) | 32 | 32.1 | 38° | 37.2° | 287 |
| 3 wood | 243 | 247.0 | +4.0 yd (1.6%) | 30 | 28.6 | 43° | 37.6° | 261 |
| 5 wood | 230 | 232.1 | +2.1 yd (0.9%) | 31 | 29.5 | 47° | 40.0° | 244 |
| Hybrid | 225 | 221.4 | -3.6 yd (-1.6%) | 29 | 28.7 | 47° | 40.0° | 233 |
| 3 iron | 212 | 212.9 | +0.9 yd (0.4%) | 27 | 27.8 | 46° | 40.0° | 224 |
| 4 iron | 203 | 203.1 | +0.1 yd (0.0%) | 28 | 27.2 | 48° | 40.2° | 214 |
| 5 iron | 194 | 192.3 | -1.7 yd (-0.9%) | 31 | 28.1 | 49° | 41.8° | 201 |
| 6 iron | 183 | 180.9 | -2.1 yd (-1.2%) | 30 | 30.5 | 50° | 44.4° | 187 |
| 7 iron | 172 | 167.1 | -4.9 yd (-2.9%) | 32 | 30.9 | 50° | 45.7° | 171 |
| 8 iron | 160 | 157.3 | -2.7 yd (-1.7%) | 31 | 31.1 | 50° | 46.6° | 160 |
| 9 iron | 148 | 146.6 | -1.4 yd (-0.9%) | 30 | 30.9 | 51° | 47.4° | 148 |
| Pitching wedge | 136 | 134.0 | -2.0 yd (-1.5%) | 29 | 31.6 | 52° | 49.0° | 135 |

Root mean square difference: 2.8 yd

The test allows 3 percent. Most clubs are within 2, the 7 iron is the worst. My balls come down 1 to 9 degrees flatter than the published ones, so real irons stop a little faster than mine.

The 56 degree wedge has no published row, so its launch numbers are my guess. The game's spread (the ellipse you see when aiming) and the speed you lose in rough and sand are game settings too.

**Bounce** is Penner's model: soft turf dents, so the ball bounces as if off a small ramp. The test follows his printed formulas exactly. His paper also works one example out, and I couldn't get his numbers from his own formulas: I get 4.2 m/s at 42 degrees where he prints 4.34 m/s at 34.1. The real measured bounce was 5.1 m/s at 33 degrees. For balls that skim the ground I hold the ramp back, since nobody measured those.

**Roll.** A rolling ball slows at 5/7 of friction times gravity. Green speed is the stimpmeter number: a ball leaving the ramp at 1.83 m/s rolls that many feet on flat ground. A putt drops when it crosses the middle of the hole slower than about 1.6 m/s, and it has to be slower the closer it runs to the edge. The friction for fairway, rough, sand and paths, and how lively they bounce, are set by feel. I found no published table for them.

## The picture

- the ground is one 32 by 32 square drawn a few hundred times, bigger the further out it is, and it slides between sizes so there are no pops or cracks
- far trees are photos of the near ones, taken at startup from 8 sides and 3 heights with the sun already on them
- the sun never moves, so every tree's shadow is painted once into a map of the course. Near the camera real shadows take over
- water mirrors the sky and walks along the reflected line to find trees
- five quality levels. It times itself while loading, then keeps watching and steps up or down

## What isn't real

What the course file measured is real: the ground, and where the trees are, how tall and how wide. The kind of tree is a guess from its shape. Everything past the edge of the data is made up and fades into mist. The page says all this too, under the info button, with the scan's year and error read from the file.

## Sources

- P. W. Bearman and J. K. Harvey, Golf ball aerodynamics, Aeronautical Quarterly 27, 1976. I read the curves through the digitised tables in the [OpenShotGolf](https://github.com/jhauck2/OpenShotGolf) project, not from the paper itself
- B. Lyu, J. Kensrud, L. Smith and T. Tosaya, [Aerodynamics of golf balls in still air](https://doi.org/10.3390/proceedings2060238), Proceedings 2(6), 2018
- A. J. Smits and D. R. Smith, A new aerodynamic model of a golf ball in flight, Science and Golf II, 1994. The spin constant is quoted in [US patent 6,186,002](https://patents.google.com/patent/US6186002B1/en)
- TrackMan, [PGA Tour averages](https://support.trackmangolf.com/hc/en-us/article_attachments/7349802113051)
- A. R. Penner, [The run of a golf ball](http://waddengolfacademy.com/putting/Penner_The%20Run%20of%20a%20Golf%20Ball.pdf), Canadian Journal of Physics 80, 2002
- A. R. Penner, The physics of putting, Canadian Journal of Physics 80, 2002, for the stimpmeter speed, also through others that quote it
- B. W. Holmes, Putting: how a golf ball and hole interact, American Journal of Physics 59, 1991, for the 1.6 m/s. I took the number from later papers that quote it
- Ground: U.S. Geological Survey 3D Elevation Program. Holes and surfaces: © OpenStreetMap contributors, ODbL
