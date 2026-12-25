# Golf Explorer

![The 7th at Pebble Beach from the air, a small green on a point with cliffs and surf around it](web/public/preview.jpg)

A 3D guide to real golf courses. See how far it is to the front, middle and back of the green from anywhere, what it takes to clear each bunker, and which way every green falls. The ground comes from public laser scans, and the trees, buildings, tees and ground colors follow the map, aerial photos and the scorecards. Pick the tees you play, tap anywhere, and it measures from there. You can also play the holes, put your own clubs together from real heads, shafts and grips, or give it your launch monitor numbers and get a bag picked for you.

**Open it: <https://joshuacortes195.github.io/golf-explorer/>**

Pebble Beach, Torrey Pines South, Chambers Bay, Los Verdes, Rancho Park, Oak Quarry and Goose Creek are in it. It runs in the browser with no account and no backend.

## What's in here

| Folder | What it does |
|---|---|
| [`pipeline/`](pipeline/README.md) | Python that turns a course name and a box on the map into ground, trees, greens and bunkers, then dresses it from aerial photos and the scorecard |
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
- The pins and how the cliffs and surf look are made up, and the kind of tree and how tall the buildings are are estimates. The [web readme](web/README.md#what-isnt-real) lists what's real and what isn't.
- I haven't tested it on a real iPhone or in Safari yet.

## Credits

- Ground, trees and land cover: U.S. Geological Survey, public domain
- Holes and surfaces: © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), under the Open Database License. The course files built from it are under the same license
- Aerial photos: USDA National Agriculture Imagery Program, public domain
- Sea level: NOAA tide gauges

This is a personal project. It isn't connected to the golf courses or to any of the club makers named in the workshop.
