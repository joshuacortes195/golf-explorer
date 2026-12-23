# Golf Explorer

![The 4th at Torrey Pines South from the air, with the green on top of the cliffs and the beach below](web/public/preview.jpg)

Fly over real golf courses in 3D, then stand on the tee and play them. The ground and trees come from public laser scans, the clubs are my own Blender models, and the ball flies on published wind tunnel and test range numbers.

**Play it: <https://joshuacortes195.github.io/golf-explorer/>**

Los Verdes, Rancho Park and Torrey Pines South are in it. It runs in the browser with no account and no backend.

## What's in here

| Folder | What it does |
|---|---|
| [`pipeline/`](pipeline/README.md) | Python that turns a course name and a box on the map into ground, trees, greens and bunkers |
| [`models/`](models/README.md) | Blender scripts that build the 14 clubs, ball, tee, flag and cup, with a check that measures each one |
| [`web/`](web/README.md) | The site: React, TypeScript and three.js, plus the ball physics |

## Run it

```bash
cd web
npm install
npm run dev     # http://localhost:4401
npm test
```

The finished courses and models are already in the repo, so you only need Python or Blender to make new ones.

## How close is it

- Every club with a published PGA Tour carry lands within 5% of it. The physics wasn't adjusted to match. The full table is in the [web readme](web/README.md#the-physics).
- The pins, the kind of tree and how the cliffs and surf look are made up. The [web readme](web/README.md#what-isnt-real) lists what's real and what isn't.
- I haven't tested it on a real iPhone or in Safari yet.

## Credits

- Ground, trees and land cover: U.S. Geological Survey, public domain
- Holes and surfaces: © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), under the Open Database License. The course files built from it are under the same license
- Sea level: NOAA tide gauges

This is a personal project. It isn't connected to the golf courses.
