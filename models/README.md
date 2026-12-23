# golf models

The clubs, ball, tee and flag for the course explorer, modeled in Blender. Every shape comes from a small Python script, so changing a club means changing a number and running it again.

![the full set](renders/group.jpg)

## what's in here

| file | what it does |
|---|---|
| `blend/` | one Blender file per model, ready to open and poke at |
| `golf/specs.py` | every number: loft, lie, length, head sizes, ball and tee sizes |
| `golf/iron.py` | shapes the irons and the wedge |
| `golf/wood.py` | shapes the driver, 3 wood and hybrid |
| `golf/putter.py` | shapes the putter |
| `golf/shaft.py` | shaft, grip and the black collar (ferrule) |
| `golf/extras.py` | ball, tee and flag |
| `golf/materials.py` | steel, carbon, rubber, paint, and the small textures |
| `golf/shapes.py` | the mesh tools the other files use |
| `build.py` | builds everything, saves the `.blend` files, exports the `.glb` files |
| `check.py` | measures the exported files and fails if one is wrong |
| `render.py` | takes the studio pictures in `renders/` |

The website loads the `.glb` files from `web/public/models/`, plus `models.json`, which lists them.

## opening a model in Blender

1. Open Blender (it's in the Applications folder inside your home folder).
2. File > Open, then pick something from `models/blend/`, like `iron7.blend`.
3. A club is long and thin and its head is at the bottom. Click `head` in the list at the top right, then use View > Frame Selected to jump to it.
4. Hold `Z` and pick Material Preview to see the real surfaces.
5. Middle mouse drag to orbit, scroll to zoom, shift + middle mouse to slide.

Each part is its own object with a plain name: `head`, `ferrule`, `shaft`, `grip`. Press `Tab` to go into edit mode and move points around.

Two things to know:

- Running `build.py` writes over the files in `blend/`. If you edit one by hand, save it under a new name.
- The scripts store the smooth shading with the mesh. If shading looks odd after you move points around, go to the green triangle tab > Geometry Data > Clear Custom Split Normals Data.

## changing a club

Open `golf/specs.py` and change the number. Loft and lie are in degrees, length is in inches, the rest is millimetres. For a stronger 7 iron, find the `iron7` line and set `loft=25`.

Then from this folder:

```bash
BLENDER=~/Applications/Blender.app/Contents/MacOS/Blender

$BLENDER --background --python build.py -- iron7        # just that one (leave off the name for all of them)
$BLENDER --background --python-exit-code 1 --python check.py
$BLENDER --background --python render.py -- iron7       # new pictures
```

If you edited a `.blend` by hand, export it yourself: File > Export > glTF 2.0, format glTF Binary, +Y Up on.

## how the files are set up

- Metres, y up. On a club the end of the grip is at zero, the shaft runs down -y, the face points at +x and the toe points toward +z (right handed).
- To stand a club up like a golfer holds it, turn it around the x axis by 90 minus its lie angle.
- `faceCenter` in `models.json` is the middle of the hitting area.
- The ball is centred on zero. `ball.glb` is light, with the dimples in a normal map. `ball_high.glb` has all 392 dimples as real geometry and is meant for close ups.
- Zero on the tee is ground level, `top` is where the ball rests. Zero on the flag is the green, and the stick carries on 4 inches down into the hole.
- Plain glb files with no Draco or meshopt, so the website needs no extra decoder.

## where the numbers come from

There is no single standard for clubs, every maker is a bit different. I picked published charts and stuck to them.

| what | numbers | source |
|---|---|---|
| driver, 3 wood, 4 hybrid | 10.5 / 16.5 / 21 degrees, 45.5 / 43 / 40 in, lie 60 / 57 / 60.5 | [2024 Mavrik set chart](https://www.callawaygolfpreowned.com//more/more-clubs/complete-sets/compsets-2024-mavrik.html) |
| 5, 7, 9 iron and 56 wedge | 21 / 27 / 36 / 56 degrees, 38.25 / 37 / 36 / 35 in, lie 61.3 / 62.5 / 63.5 / 64, offset 6.93 / 6.3 / 5.3 / 3.2 mm | [2020 Mavrik iron chart](https://www.callawaygolfpreowned.com/iron-sets/irons-2020-mavrik.html) |
| putter | 3.5 degrees, 34 in, lie 70 | [Titleist club specifications](https://titleist.com/golf-clubs/specifications) (read through a search result, the page itself blocked me) |
| ball | at least 42.67 mm across, at most 45.93 g | [R&A Equipment Rules, part 4](https://www.randa.org/roe/the-rules-of-equipment/part-4-conformance-of-balls) |
| grooves | at most 0.9 mm wide and 0.508 mm deep | [USGA Equipment Rules, part 2 rule 6](https://www.usga.org/content/usga/home-page/equipment-standards/equipment-rules-2019/equipment-rules/part-2-rule-6.html) |
| driver head | at most 460 cc, plus 10 for tolerance | [USGA, design of clubs](https://usga.org/etc/designs/usga/content/rule-book/rule-14323.html) |
| face curve on woods | 10 to 12 inch radius is common, I used 12 on the driver | [golf.com on bulge and roll](https://golf.com/gear/drivers/bulg-roll-why-curved-driver-face-isnt-just-looks) |
| flagstick | at most 19 mm thick near the hole. 7 feet used to be the recommended height | [USGA, the flagstick](https://www.usga.org/equipment-standards/equipment-rules-2019/equipment-rules/part-8-rule-2.html), [golf.com](https://golf.com/lifestyle/flagsticks-more-interesting-ever-knew/) |
| tee | at most 4 inches long, this one is 2.75 | [SCGA](https://fore.scga.org/know-the-rules/20-things-you-didnt-know-about-golf-equipment) |

Set by eye, not from a chart: head widths and heights, sole width, bounce, topline, hosel size, grip and shaft thickness, dimple count, width and depth, the flag cloth. They're meant to look right, so don't quote them as specs.

The ball's weight isn't in the model, since a mesh doesn't weigh anything.
