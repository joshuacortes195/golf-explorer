# draws lettering, lines and panels onto flat sheets, in millimetres. a drawing is a picture from 0 to 1 that says how much of the
# ink covers each spot
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont
from scipy import ndimage

FONTS = "/System/Library/Fonts/Supplemental/"


class Art:
    # low and high are the sheet's corners. flip draws it mirrored, for parts you look at from behind
    def __init__(self, low, high, dots=24, flip=False):
        self.low, self.high, self.dots, self.flip = np.asarray(low, float), np.asarray(high, float), dots, flip
        self.size = tuple(int(round((b - a) * dots)) for a, b in zip(low, high))
        self.im = Image.new("L", self.size, 0)
        self.pen = ImageDraw.Draw(self.im)

    # millimetres to dots, the picture's top is the sheet's high side
    def at(self, p):
        p = np.atleast_2d(np.asarray(p, float))
        a = (self.high[0] - p[:, 0]) if self.flip else (p[:, 0] - self.low[0])
        return [tuple(v) for v in np.column_stack([a, self.high[1] - p[:, 1]]) * self.dots]

    def shape(self, points, ink=255):
        self.pen.polygon(self.at(points), fill=ink)
        return self

    def line(self, points, wide, ink=255):
        pts = self.at(points)
        self.pen.line(pts, fill=ink, width=max(1, int(round(wide * self.dots))), joint="curve")
        return self

    def dot(self, p, r, ink=255):
        (x, y), = self.at(p)
        r *= self.dots
        self.pen.ellipse([x - r, y - r, x + r, y + r], fill=ink)
        return self

    # words centred on a spot. tall is the height of a capital letter, wide stretches it, slant leans it, track spreads the letters
    def words(self, text, p, tall, font="Arial Bold.ttf", turn=0, wide=1.0, slant=0.0, track=0.0, index=0, ink=255, outline=0.0):
        big = 200
        f = ImageFont.truetype(font if "/" in font else FONTS + font, big, index=index)
        top = f.getbbox("H")
        cap = top[3] - top[1]
        gap = track * cap
        full = sum(f.getlength(c) + gap for c in text) if track else f.getlength(text)
        im = Image.new("L", (int(full + big * 1.5), int(big * 2)), 0)
        d = ImageDraw.Draw(im)
        kw = {"stroke_width": int(outline * cap), "stroke_fill": 255} if outline else {}
        if track:
            x = big * 0.75
            for c in text:
                d.text((x, big * 0.4), c, fill=255, font=f, **kw)
                x += f.getlength(c) + gap
        else:
            d.text((big * 0.75, big * 0.4), text, fill=255, font=f, **kw)
        box = im.getbbox()
        mid = big * 0.4 + top[1] + cap / 2
        im = im.crop((box[0], int(mid - big * 0.75), box[2], int(mid + big * 0.75)))
        k = tall * self.dots / cap
        lean = abs(slant) * im.height
        if slant:
            im = im.transform((int(im.width + lean), im.height), Image.AFFINE, (1, slant, -(lean if slant > 0 else 0) if slant > 0 else 0, 0, 1, 0), Image.BICUBIC)
        im = im.resize((max(1, int(im.width * k * wide)), max(1, int(im.height * k))), Image.LANCZOS).rotate(turn, expand=True, resample=Image.BICUBIC)
        (x, y), = self.at(p)
        spot = (int(x - im.width / 2), int(y - im.height / 2))
        self.im.paste(ink, spot, im) if ink else self.im.paste(0, spot, im)
        return self

    # the finished sheet as numbers, first axis across, second axis up
    def sheet(self, soft=0.0):
        im = self.im.filter(ImageFilter.GaussianBlur(soft * self.dots)) if soft else self.im
        a = np.asarray(im, np.float32).T[:, ::-1] / 255
        return a[::-1] if self.flip else a

    def read(self, sheet, a, b):
        at = [(np.asarray(a) - self.low[0]) * self.dots - 0.5, (np.asarray(b) - self.low[1]) * self.dots - 0.5]
        return ndimage.map_coordinates(sheet, at, order=1, mode="constant", cval=0.0)


# even speckle that repeats nowhere you'd see it, at a grain size in millimetres
class Grain:
    def __init__(self, seed, size=512):
        self.n, self.v = size, np.random.default_rng(seed).normal(size=(size, size)).astype(np.float32)

    def read(self, a, b, size, size_b=None):
        at = [np.asarray(a) / size % self.n, np.asarray(b) / (size_b or size) % self.n]
        return ndimage.map_coordinates(self.v, at, order=1, mode="grid-wrap")


# a woven carbon sheet. gives the thread's brightness and its height, cell is one thread's width in millimetres
def weave(a, b, cell=1.0, twill=False):
    i, j = np.floor(a / cell), np.floor(b / cell)
    over = ((i + j) % 4 < 2) if twill else ((i + j) % 2 < 1)
    fa, fb = a / cell % 1 - 0.5, b / cell % 1 - 0.5
    high = np.where(over, 1 - (2 * fa) ** 2, 1 - (2 * fb) ** 2)
    return over, high
