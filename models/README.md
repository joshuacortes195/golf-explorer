# golf models

The clubs, ball, tee, flag and hole for the course explorer, modeled in Blender. Every shape comes from a small Python script, so changing a club means changing a number and running it again.

![the full set](renders/group.jpg)

## what's in here

| file | what it does |
|---|---|
| `blend/` | one Blender file per model, ready to open and poke at |
| `golf/specs.py` | every number: loft, lie, length, head sizes, ball and tee sizes |
| `golf/iron.py` | shapes the irons and both wedges |
| `golf/wood.py` | shapes the driver, 3 wood, 5 wood and hybrid |
| `golf/putter.py` | shapes the putter |
| `golf/shaft.py` | shaft, grip and the black collar (ferrule) |
| `golf/extras.py` | ball, tee, flag and cup |
| `golf/materials.py` | steel, carbon, rubber, paint, and the small textures |
| `golf/shapes.py` | the mesh tools the other files use |
| `build.py` | builds everything, saves the `.blend` files, exports the `.glb` files |
| `check.py` | measures the exported files, looks for personal details in them, and fails if anything is wrong |
| `render.py` | takes the studio pictures in `renders/` |
| `leaves.py` | models branches leaf by leaf and ray traces the picture every tree on the courses gets its leaves from |

The website loads the `.glb` files from `web/public/models/`, plus `models.json`, which lists them.

## the carved heads

The heads in `carve/` aren't built in Blender. Each one is carved out of a block of tiny cubes, where every shape is a distance (negative inside, positive outside), so a hosel melts into a blade with a real fillet. The skin gets thinned to about 26,000 triangles, and the engraving, brushing, carbon weave and soft shading get baked into pictures.

```
python3 -m venv .venv && .venv/bin/pip install -r carve/requirements.txt
.venv/bin/python carve/iron.py ../web/public/models/heads
.venv/bin/python carve/wood.py ../web/public/models/heads
.venv/bin/python carve/putter.py ../web/public/models/heads
```

Add names to the end to carve only those, like `carve/wood.py OUT qi4d g440k`. Gloss heads keep their slope picture without any loss, since a squashed one shows up as stair steps in the reflections.

I only had some sides of a few heads in pictures. The soles of the Quantum Max fairway, the G440 hybrid, the JPX One and the DF3 are kept plain and are partly my guess, and so is the face of the OPTM LS.

The lettering uses fonts that come with macOS. Names are plain text, no logos.

## opening a model in Blender

1. Open Blender (it's in the Applications folder inside your home folder).
2. File > Open, then pick something from `models/blend/`, like `iron7.blend`.
3. A club is long and thin and its head is at the bottom. Click `head` in the list at the top right, then use View > Frame Selected to jump to it.
4. Hold `Z` and pick Material Preview to see the real surfaces.
5. Middle mouse drag to orbit, scroll to zoom, shift + middle mouse to slide.

Each part is its own object with a plain name: `head`, `ferrule`, `shaft`, `grip`. Press `Tab` to go into edit mode and move points around.

Two things to know:

- Running `build.py` writes over the files in `blend/`. If you edit one by hand, save it under a new name.
- Blender saves your home folder path inside every file. `build.py` strips that out, a save by hand puts it back. Run `check.py` before sharing one.
- The scripts store the smooth shading with the mesh. If shading looks odd after you move points around, go to the green triangle tab > Geometry Data > Clear Custom Split Normals Data.

## the workshop's extra shapes

The five models that start with `shop` are for the club builder on the website: a big stretched out driver, a small tall one, a thin blade, a chunky iron, and an iron on a graphite shaft. They show what a type of club looks like. They aren't copies of any real one, and their sizes are set by eye.

## changing a club

Open `golf/specs.py` and change the number. Loft and lie are in degrees, length is in inches, the rest is millimetres. For a stronger 7 iron, find the `iron7` line and set `loft=28`.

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
- Zero on the tee is ground level, `top` is where the ball rests. Zero on the flag is the green, and the stick carries on 4 inches down into the hole. The cloth, sleeve and pole are separate objects.
- Zero on the cup is the green too, so it goes in the same spot as the flag. It all sits below ground, so the ground needs a 108 mm hole in it for the cup to show.
- Plain glb files with no Draco or meshopt, so the website needs no extra decoder.

## where the numbers come from

There is no single standard for clubs, every maker is a bit different. I picked published charts and stuck to them.

| what | numbers | source |
|---|---|---|
| driver, 3 wood, 4 hybrid | 10.5 / 16.5 / 21 degrees, 45.5 / 43 / 40 in, lie 60 / 57 / 60.5 | [2024 Mavrik set chart](https://www.callawaygolfpreowned.com//more/more-clubs/complete-sets/compsets-2024-mavrik.html) |
| 5 wood | 18 degrees, 42.75 in, lie 57.5 | not on the set chart, so this is the same maker's [Mavrik Max 5 wood](https://www.2ndswing.com/golf-clubs/fairway-woods/callaway-mavrik-max-fairway-wood/left-handed-senior-graphite-42dot5in-d-d2335415914), stock specs from a shop listing |
| 3 iron to pitching wedge | 19 / 21 / 23.5 / 26.5 / 30.5 / 34.5 / 38.5 / 43 degrees, 39 / 38.5 / 38 / 37.5 / 37 / 36.5 / 36 / 35.75 in, lie 60 to 63.5 in half degree steps, offset 4.2 / 3.8 / 3.4 / 3 / 2.8 / 2.5 / 2.4 / 2.3 mm | [2020 Mavrik Pro iron chart](https://www.callawaygolfpreowned.com/iron-sets/irons-2020-mavrik-pro.html) |
| 56 wedge | 56 degrees, 35 in, lie 64, offset 3.2 mm | the Pro chart stops before 56, so this is from the [regular 2020 Mavrik chart](https://www.callawaygolfpreowned.com/iron-sets/irons-2020-mavrik.html) |
| putter | 3.5 degrees, 34 in, lie 70 | [Titleist club specifications](https://titleist.com/golf-clubs/specifications) * |
| ball | at least 42.67 mm across, at most 45.93 g | [R&A Equipment Rules, part 4](https://www.randa.org/roe/the-rules-of-equipment/part-4-conformance-of-balls) * |
| grooves | at most 0.9 mm wide and 0.508 mm deep | [USGA Equipment Rules, part 2 rule 6](https://www.usga.org/content/usga/home-page/equipment-standards/equipment-rules-2019/equipment-rules/part-2-rule-6.html) * |
| driver head | at most 460 cc, plus 10 for tolerance | [USGA, design of clubs](https://usga.org/etc/designs/usga/content/rule-book/rule-14323.html) * |
| face curve on woods | 10 to 12 inch radius is common, I used 12 on the driver | [golf.com on bulge and roll](https://golf.com/gear/drivers/bulg-roll-why-curved-driver-face-isnt-just-looks) * |
| flagstick | at most 19 mm thick near the hole. 7 feet used to be the recommended height | [USGA, the flagstick](https://www.usga.org/equipment-standards/equipment-rules-2019/equipment-rules/part-8-rule-2.html), [golf.com](https://golf.com/lifestyle/flagsticks-more-interesting-ever-knew/) * |
| tee | at most 4 inches long, this one is 2.75 | [SCGA](https://fore.scga.org/know-the-rules/20-things-you-didnt-know-about-golf-equipment) * |
| hole and liner | 108 mm wide, at least 101.6 mm deep, liner at least 25.4 mm below the grass | [USGA, definitions](https://www.usga.org/etc/designs/usga/content/rule-book/rule-14253.html) * |

Rows marked * I only saw through search summaries: the putter, ball, grooves, driver head size, face curve, flagstick, tee and hole numbers. I didn't read those pages myself, so check them at the source before quoting them. The other club numbers I read off the linked pages.

`check.py` makes sure loft goes up and length goes down on every step from the 3 iron to the 56 wedge.

Set by eye, not from a chart: head widths and heights, sole width, bounce, topline, hosel size, grip and shaft thickness, dimple count, width and depth, the flag cloth, the liner walls and the sole designs. They're meant to look right, so don't quote them as specs.

The ball's weight isn't in the model, since a mesh doesn't weigh anything.
