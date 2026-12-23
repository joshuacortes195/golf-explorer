# Course pipeline

Turns a course name and a box on the map into the files the 3D page loads. The ground and trees come from USGS laser scans, and the greens, fairways, bunkers and hole lines come from OpenStreetMap.

## Run it

```
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/python build_course.py los-verdes
```

The saved courses are in `courses.json`. For any other course, first see which surveys cover it, then build:

```
.venv/bin/python build_course.py --find-lidar --bbox 34.0383 -118.42 34.0499 -118.4056
.venv/bin/python build_course.py --id my-course --name "My Course" --place "Town, State" \
  --bbox SOUTH WEST NORTH EAST --dataset SURVEY_NAME
```

`--match` is there for when the OpenStreetMap name is different from the name you want to show. `--unit 0.3048006096` is for surveys stored in US feet. `--tide-station` takes a NOAA gauge number for courses near the coast. Downloads go in `cache/` (or `GOLF_CACHE`) and the laser points get deleted once the course is good, unless you pass `--keep`.

Other commands:

```
.venv/bin/python -m pytest tests                  # unit tests, plus a format check on every finished course
.venv/bin/python verify.py                        # checks finished courses and prints a summary
.venv/bin/python tune.py los-verdes cache         # tries smoothing settings, needs --keep first
```

Course files land in `../web/public/courses/`, the measurements in `results/`, and pictures to look at in `checks/`.

## The three courses

| course | box | survey | flown | ground points per m² on the course | trees | size, gzipped |
|---|---|---|---|---|---|---|
| Los Verdes | 1120 x 1920 m | `CA_LosAngeles_1_B23` | 2023-10-03 and 2023-11-23 | 9.8 | 8090 | 13.9 MB, 4.4 MB |
| Torrey Pines South | 1160 x 1680 m | `CA_SanDiegoQL2_2014` | 2014-11-22 | 3.37 | 3657 | 12.5 MB, 4.0 MB |
| Rancho Park | 1360 x 1320 m | `CA_LosAngeles_1_B23` | 2023-10-15 | 11.28 | 6896 | 11.6 MB, 3.9 MB |

Why these three: all are public, and all have 18 mapped holes with a number and par, plus greens, tees, fairways and bunkers. The par I get by adding up the mapped holes is 71, 72 and 71.

- **Los Verdes** has steep hills above the ocean and a 2023 scan.
- **Torrey Pines South** has the cliffs, canyons and sea. I used the November 2014 scan. A 2016 coastal survey in the same bucket has points there too, but I haven't tried it, and it's also from before the changes: the city did a [rehab of the course in 2019](https://www.sandiego.gov/southcourserehab). The map is current, so anything that moved since 2014 won't match the ground. The page should say so, and the note is in `course.json` under `lidar.note`.
- **Rancho Park** has rolling ground, lots of trees and the 2023 scan. Its holes are tagged with the course name, which matters because a par 3 course sits next to it.

I also looked at Brookside, the two Griffith Park courses and Trump National. They're mapped well too.

## How the ground is made

1. Only the lidar tiles that touch the box are read, one at a time, and points are dropped into 200 m block files so they never all sit in memory.
2. The tiles are in web mercator, where a metre is stretched by 1/cos(latitude), about 20% here. Points go to UTM zone 11, then to metres from the middle of the box. Heights are metres above NAVD88.
3. At every 1 m corner I fit a small curved surface to the ground points nearby. Closer points count more, with a bell curve 0.7 m wide. Thin spots try a flat tilted plane, then a wider reach, and after that they count as a gap.
4. Gaps under houses and trees get filled like a stretched sheet, and they're marked 255 in the error grid.

I expected greens to need extra smoothing. They didn't. `tune.py` hides 5% of the points and checks which setting guesses them best. Out of seven settings the 0.7 m curved fit won on greens, fairways and bunkers for all three courses (green error 0.8 to 1.0 cm). Going to 1.5 m made greens 41 to 52% worse. I tried narrower widths at Torrey Pines only, and greens and fairways came out within 0.3 mm of each other, so there was no reason to go lower. A course can still set its own `greenFit`.

## How good is it

A separate 5% of ground points was left out, the grid was built without them, and then it had to guess their height.

| course | where | points | RMSE | bias | 95% are within |
|---|---|---|---|---|---|
| Los Verdes | whole course | 315,417 | 2.2 cm | -0.00 cm | 3.0 cm |
| Los Verdes | greens | 5,058 | 0.8 cm | +0.07 cm | 1.6 cm |
| Los Verdes | fairways | 84,802 | 0.9 cm | -0.00 cm | 1.8 cm |
| Los Verdes | bunkers | 1,954 | 2.9 cm | +1.01 cm | 5.9 cm |
| Los Verdes | whole box | 726,631 | 4.6 cm | -0.04 cm | 6.8 cm |
| Torrey Pines South | whole course | 108,867 | 2.3 cm | -0.02 cm | 3.3 cm |
| Torrey Pines South | greens | 1,899 | 1.0 cm | +0.10 cm | 1.9 cm |
| Torrey Pines South | fairways | 16,183 | 0.9 cm | +0.01 cm | 1.7 cm |
| Torrey Pines South | bunkers | 2,304 | 3.6 cm | +1.32 cm | 8.2 cm |
| Torrey Pines South | whole box | 284,472 | 9.8 cm | -0.06 cm | 13.9 cm |
| Rancho Park | whole course | 283,362 | 1.3 cm | -0.00 cm | 2.3 cm |
| Rancho Park | greens | 9,294 | 0.8 cm | +0.07 cm | 1.6 cm |
| Rancho Park | fairways | 139,977 | 0.9 cm | -0.02 cm | 1.7 cm |
| Rancho Park | bunkers | 5,347 | 2.4 cm | +0.79 cm | 5.1 cm |
| Rancho Park | whole box | 715,137 | 2.3 cm | -0.00 cm | 3.1 cm |

Bunkers come out about a centimetre shallow because a 1 m grid rounds off the lips. The whole box is worse because it includes cliffs, walls and bushes.

The held out points come from the same flights as the rest, so that test can't see an offset between flight lines. For that I built the ground from each line alone and compared them where they overlap:

| course | where | corners compared | RMS difference | error of one line |
|---|---|---|---|---|
| Los Verdes | green | 14,171 | 0.9 cm | 0.6 cm |
| Los Verdes | fairway | 231,249 | 1.1 cm | 0.7 cm |
| Torrey Pines South | green | 3,579 | 1.0 cm | 0.6 cm |
| Torrey Pines South | fairway | 25,900 | 1.0 cm | 0.7 cm |
| Rancho Park | green | 33,819 | 0.8 cm | 0.5 cm |
| Rancho Park | fairway | 532,355 | 0.9 cm | 0.6 cm |

The error grid adds two parts together: the scatter of the points around the little surface, and the offset between flight lines from the table above divided by the square root of how many lines saw that spot. It's stored at 2 m and each value is the worst of the nine 1 m corners around it.

What these numbers don't cover: if a whole survey sits a few centimetres high or low, nothing here would notice. That doesn't change slopes or how a ball rolls. Grass length and green changes since the flight aren't covered either. The ground is also a bit rougher along the edge of a flight line. At Torrey Pines one runs north to south past the first green and shows up as a faint line across its bunkers.

## Lining up the map

The laser records how bright each hit was, and sand looks different from grass. I slide the mapped bunkers around in half metre steps until they stand out best from the grass around them, then move the whole map by that much.

| course | slide east | slide south | contrast before | after |
|---|---|---|---|---|
| Los Verdes | 1.5 m | 0.5 m | 0.1037 | 0.118 |
| Torrey Pines South | 1.0 m | 0.5 m | 0.3693 | 0.3956 |
| Rancho Park | 1.5 m | 0.5 m | 0.1033 | 0.1248 |

All three move roughly the same way. That would fit the small offset between the lidar's datum and the GPS one the map uses, but I haven't proved that's the reason.

## Surfaces

Half metre cells, painted in this order with later ones on top: outside, rough, woods, buildings and parking (as outside), fairway and driving range, cart path (2.4 m wide), water, tee, bunker, green. A bunker only beats a green if it's almost completely inside it. Woods are mapped woods and scrub, plus any patch over 600 square metres where the laser saw mostly tree cover. Golf ground on the course next door is painted too, but only the named course gets holes.

The sea comes from the mapped coastline, and only ground within 30 cm of the measured water level gets flooded, so a loosely drawn coast can't drown a cliff or a beach.

## Pins

These aren't the course's real pins, which move every day. I pick one spot per green from the ground itself: at least 4 m from the edge (or as deep as a small green allows), with the lowest average slope over a 1 m circle. Spots within 0.25 percent of the flattest count as equal, and the one nearest the middle wins. `pinSlope` in each hole is that slope in percent.

| course | average slope at my pins | at the middle of the greens | steepest pin |
|---|---|---|---|
| Los Verdes | 1.7% | 2.6% | 3.2% |
| Torrey Pines South | 1.2% | 4.2% | 2.0% |
| Rancho Park | 1.2% | 2.4% | 2.7% |

## Trees

Everything above the ground that isn't a building makes a height map with half metre cells. A treetop is the highest thing within 1.5 to 3 m depending on its height, and every other cell climbs uphill to find its tree. The radius is that of a circle with the same area as the crown. Flat things that never split a laser pulse get dropped as sheds or trucks.

Trees standing close together can merge into one, and hedges turn into a row of small trees. Surveys don't label buildings, so a building missing from OpenStreetMap could show up as a tree if it isn't flat.

## The land around the course

`far.bin` covers 6 by 6 km at 20 m, from the USGS 3DEP elevation service, in the same height system. The course box is a multiple of 40 m, so its edges land exactly on the far grid lines. Far corners on the edge use the course's own height, and outside it the difference fades out over 200 m. Land type is NLCD 2021, where golf courses count as open ground.

| course | national model minus my ground, median | step at shared corners | between corners, RMS | between corners, worst | sea level |
|---|---|---|---|---|---|
| Los Verdes | +9 cm | 0.0 cm | 59.9 cm | 4.2 m | 0.80 m |
| Torrey Pines South | +17 cm | 0.0 cm | 54.5 cm | 5.8 m | 0.62 m |
| Rancho Park | +2 cm | 0.0 cm | 24.9 cm | 2.1 m | none |

"Between corners" is how far a straight 20 m line on the edge strays from the 1 m ground. It's real detail the far grid can't hold, so the page needs a skirt or a stitched strip there.

Sea level is what the scan saw on the day if it saw the sea, otherwise mean sea level from the NOAA gauge (Los Angeles 9410660, La Jolla 9410230) converted to NAVD88.

## Credits

- Lidar, elevation and NLCD land cover: U.S. Geological Survey, public domain.
- Course map: © OpenStreetMap contributors, under the [Open Database License](https://www.openstreetmap.org/copyright). The page has to show this credit.
- Sea level: NOAA CO-OPS.
