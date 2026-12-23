import numpy as np
from PIL import Image, ImageDraw, ImageFont

COLOURS = {0: (150, 170, 110), 1: (110, 190, 90), 2: (190, 255, 150), 3: (90, 160, 220), 4: (250, 225, 150),
           5: (70, 130, 200), 6: (200, 200, 200), 7: (60, 110, 60), 8: (165, 160, 155)}


# light from the north west, brighter where the ground faces it
def shade(h, cell=1.0, boost=2.0):
    down, right = np.gradient(h * boost, cell)
    # rows go south, so the north west light points at minus x and minus z
    n = np.sqrt(down ** 2 + right ** 2 + 1)
    lit = (right * 0.5 + down * 0.5 + 0.707) / n
    return np.clip(lit, 0, 1)


# hillshade with the ground types, trees and hole lines on top
def draw(path, frame, h, surface, cell, trees, holes, window=None, scale=1.0, tint=0.55, show_trees=True):
    step = int(round(1 / cell))
    s = surface[step // 2::step, step // 2::step]
    lit = shade(h)[:s.shape[0], :s.shape[1]]
    colour = np.array([COLOURS[i] for i in range(9)], float)[s]
    grey = (lit * 255)[..., None]
    img = grey * (1 - tint) + colour * lit[..., None] * 1.25 * tint
    im = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8))
    x0, z0 = -frame.size_x / 2, -frame.size_z / 2
    if window:
        a, b, c, d = window
        im = im.crop((int(a - x0), int(b - z0), int(c - x0), int(d - z0)))
        x0, z0 = a, b
    im = im.resize((int(im.width * scale), int(im.height * scale)), Image.BICUBIC)
    pen = ImageDraw.Draw(im)
    spot = lambda p: ((p[0] - x0) * scale, (p[1] - z0) * scale)
    if show_trees:
        for t in trees:
            (u, v), r = spot(t), t[4] * scale
            pen.ellipse((u - r, v - r, u + r, v + r), outline=(20, 70, 20))
    font = ImageFont.load_default(size=16)
    for hole in holes:
        pen.line([spot(p) for p in hole["line"]], fill=(220, 30, 30), width=2)
        pen.polygon([spot(p) for p in hole["green"]], outline=(255, 255, 255))
        u, v = spot(hole["pin"])
        pen.ellipse((u - 3, v - 3, u + 3, v + 3), fill=(255, 0, 0))
        u, v = spot(hole["tee"])
        pen.text((u + 4, v - 8), str(hole["number"]), fill=(255, 255, 0), font=font, stroke_width=2, stroke_fill=(0, 0, 0))
    im.save(path, quality=82)


# the big view: far ground with the real course dropped in the middle
def draw_far(path, frame, h, far):
    cell, z = far["cell"], 4
    big = np.array(Image.fromarray(far["height"].astype(np.float32)).resize([s * z for s in far["height"].shape[::-1]], Image.BILINEAR))
    lit = shade(big, cell / z)
    paint = np.array([(200, 195, 150), (110, 150, 100), (195, 185, 180), (90, 140, 200)], float)[far["land"]]
    paint = np.repeat(np.repeat(paint, z, 0), z, 1)
    rows, cols = paint.shape[:2]
    # line the picture up on cells: skip half a stretched pixel at the start
    lit = lit[z // 2:z // 2 + rows, z // 2:z // 2 + cols]
    im = Image.fromarray(np.clip(paint * (0.25 + lit[..., None]), 0, 255).astype(np.uint8))
    step = cell // z
    mine = Image.fromarray((shade(h)[::step, ::step] * 255).astype(np.uint8)).convert("RGB")
    x, y = (cols - mine.width) // 2, (rows - mine.height) // 2
    im.paste(mine, (x, y))
    ImageDraw.Draw(im).rectangle((x, y, x + mine.width, y + mine.height), outline=(220, 40, 40))
    im.save(path, quality=80)
