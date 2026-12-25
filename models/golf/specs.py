# every number you might want to change lives here
# lengths of clubs are in inches (that's how golf does it), everything else is in millimetres and degrees
# where the real world numbers come from is listed in the README

INCH = 25.4

CLUBS = {
    # woods: width is heel to toe, depth is face to back, height is sole to crown
    "driver": dict(kind="wood", length=45.5, loft=10.5, lie=60,
                   width=119, depth=109, height=61, face_width=101, face_height=55,
                   progression=18, bulge=305, roll=305, shaft="graphite", look="driver"),
    "wood3": dict(kind="wood", length=43.0, loft=16.5, lie=57,
                  width=101, depth=81, height=38, face_width=87, face_height=34.5,
                  progression=16, bulge=280, roll=280, shaft="graphite", look="fairway"),
    "wood5": dict(kind="wood", length=42.75, loft=18, lie=57.5,
                  width=98, depth=76, height=37, face_width=85, face_height=33.5,
                  progression=16, bulge=280, roll=280, shaft="graphite", look="fairway"),
    "hybrid4": dict(kind="wood", length=40.0, loft=21, lie=60.5,
                    width=97, depth=58, height=38, face_width=84, face_height=35,
                    progression=17, bulge=300, roll=400, shaft="graphite", look="hybrid"),

    # irons: heel and toe are how tall the face is at each end, sole is how wide the bottom is
    "iron3": dict(kind="iron", length=39.0, loft=19, lie=60, blade=78, heel=27.5, toe=48.5,
                  sole=18, topline=5.6, offset=4.2, bounce=2, back="cavity", shaft="steel"),
    "iron4": dict(kind="iron", length=38.5, loft=21, lie=60.5, blade=78, heel=27.5, toe=49,
                  sole=18, topline=5.6, offset=3.8, bounce=2, back="cavity", shaft="steel"),
    "iron5": dict(kind="iron", length=38.0, loft=23.5, lie=61, blade=78, heel=28, toe=50,
                  sole=18.5, topline=5.6, offset=3.4, bounce=2, back="cavity", shaft="steel"),
    "iron6": dict(kind="iron", length=37.5, loft=26.5, lie=61.5, blade=78, heel=28.5, toe=51.5,
                  sole=19, topline=5.6, offset=3.0, bounce=3, back="cavity", shaft="steel"),
    "iron7": dict(kind="iron", length=37.0, loft=30.5, lie=62, blade=77.5, heel=29, toe=53,
                  sole=19.5, topline=5.6, offset=2.8, bounce=4, back="cavity", shaft="steel"),
    "iron8": dict(kind="iron", length=36.5, loft=34.5, lie=62.5, blade=77, heel=29.5, toe=54.7,
                  sole=20, topline=5.6, offset=2.5, bounce=5, back="cavity", shaft="steel"),
    "iron9": dict(kind="iron", length=36.0, loft=38.5, lie=63, blade=77, heel=30, toe=56.5,
                  sole=20.5, topline=5.6, offset=2.4, bounce=6, back="cavity", shaft="steel"),
    "wedgePW": dict(kind="iron", length=35.75, loft=43, lie=63.5, blade=77, heel=30.5, toe=58.5,
                    sole=21.5, topline=5.6, offset=2.3, bounce=7, back="cavity", shaft="steel"),
    "wedge56": dict(kind="iron", length=35.0, loft=56, lie=64, blade=77, heel=33, toe=63,
                    sole=26, topline=4.6, offset=3.2, bounce=12, back="muscle", shaft="steel"),

    "putter": dict(kind="putter", length=34.0, loft=3.5, lie=70, shaft="steel"),

    # extra shapes for the workshop on the website. they show the type of head, they aren't copies of anyone's club
    # a big stretched out driver, and a small tall one
    "shopDriverMax": dict(kind="wood", length=45.5, loft=10.5, lie=60,
                          width=122, depth=114, height=59, face_width=102, face_height=54,
                          progression=18, bulge=305, roll=305, shaft="graphite", look="driver"),
    "shopDriverLow": dict(kind="wood", length=45.5, loft=10.5, lie=60,
                          width=115, depth=102, height=62.5, face_width=98, face_height=56,
                          progression=18, bulge=305, roll=305, shaft="graphite", look="driver"),
    # a thin blade, a chunky easy one, and the middle one again on a graphite shaft
    "shopIronBlade": dict(kind="iron", length=37.0, loft=33, lie=62, blade=75.5, heel=28.5, toe=52,
                          sole=17.5, topline=4.4, offset=2.0, bounce=5, back="muscle", shaft="steel"),
    "shopIronWide": dict(kind="iron", length=37.0, loft=29, lie=62, blade=80.5, heel=29.5, toe=54.5,
                         sole=23.5, topline=7.2, offset=4.6, bounce=5, back="cavity", shaft="steel"),
    "shopIronGraphite": dict(kind="iron", length=37.0, loft=30.5, lie=62, blade=77.5, heel=29, toe=53,
                             sole=19.5, topline=5.6, offset=2.8, bounce=4, back="cavity", shaft="graphite"),
}

# hosel and grip sizes shared by the clubs
HOSEL_RADIUS = 6.7
GRIP_LENGTH = 10.5 * INCH

BALL_RADIUS = 21.35
DIMPLES = (5, 2)          # steps along the 20 sided grid, gives 10*(25+10+4)+2 = 392 dimples
DIMPLE_DIAMETER = 3.65
DIMPLE_DEPTH = 0.23

TEE_LENGTH = 2.75 * INCH
TEE_ABOVE_GROUND = 1.5 * INCH

FLAG_HEIGHT = 84 * INCH   # 7 feet, measured from the bottom of the hole
HOLE_DEPTH = 4 * INCH
HOLE_WIDTH = 4.25 * INCH
LINER_DROP = 1 * INCH      # the white liner starts this far below the grass
