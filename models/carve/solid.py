# carves shapes out of a block of tiny cubes. every shape is a function that's negative inside and positive outside, in millimetres,
# so parts can melt into each other with a real fillet the way forged and cast metal does
import numpy as np
from scipy import ndimage


class Block:
    # the block of space a part gets carved from. low and high are its corners, step is how fine the cubes are
    def __init__(self, low, high, step):
        self.low, self.step = np.asarray(low, np.float32), float(step)
        self.shape = tuple(int(np.ceil((b - a) / step)) + 1 for a, b in zip(low, high))
        self.line = [self.low[i] + np.arange(n, dtype=np.float32) * self.step for i, n in enumerate(self.shape)]
        self.x, self.y, self.z = (l.reshape([-1 if i == k else 1 for i in range(3)]) for k, l in enumerate(self.line))

    # reads a carved field at any spot
    def read(self, field, p, order=1):
        return ndimage.map_coordinates(field, ((np.asarray(p) - self.low) / self.step).T, order=order, mode="nearest")


# a drawing on a flat sheet, as a distance field: how far each spot is from an outline
class Sheet:
    def __init__(self, low, high, step=0.12):
        self.low, self.step = np.asarray(low, float), step
        self.shape = tuple(int(np.ceil((b - a) / step)) + 1 for a, b in zip(low, high))
        self.a, self.b = np.meshgrid(*(self.low[i] + np.arange(n) * step for i, n in enumerate(self.shape)), indexing="ij")

    # distance to a closed outline, negative inside
    def outline(self, points):
        p = np.asarray(points, float)
        best = np.full(self.shape, 1e9)
        odd = np.zeros(self.shape, bool)
        for (ax, ay), (bx, by) in zip(p, np.roll(p, -1, axis=0)):
            dx, dy = bx - ax, by - ay
            s = np.clip(((self.a - ax) * dx + (self.b - ay) * dy) / max(dx * dx + dy * dy, 1e-12), 0, 1)
            best = np.minimum(best, (self.a - ax - s * dx) ** 2 + (self.b - ay - s * dy) ** 2)
            if ay != by:
                odd ^= ((ay > self.b) != (by > self.b)) & (self.a < dx * (self.b - ay) / dy + ax)
        return np.where(odd, -1, 1) * np.sqrt(best).astype(np.float32)

    def read(self, field, a, b):
        a, b = np.broadcast_arrays(a, b)
        at = [((a - self.low[0]) / self.step).ravel(), ((b - self.low[1]) / self.step).ravel()]
        return ndimage.map_coordinates(field, at, order=1, mode="nearest").reshape(a.shape).astype(np.float32)


# smooth curve through a few points, closed or open
def curve(points, count=240, closed=True):
    p = np.asarray(points, float)
    q = np.vstack([p[-1], p, p[0], p[1]]) if closed else np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]])
    out = []
    for i in range(1, len(q) - 2):
        a, b, c, d = q[i - 1:i + 3]
        t1 = np.linalg.norm(b - a) ** 0.5
        t2 = t1 + np.linalg.norm(c - b) ** 0.5
        t3 = t2 + np.linalg.norm(d - c) ** 0.5
        t = np.linspace(t1, t2, 30, endpoint=False)[:, None]
        q1, q2, q3 = a * (t1 - t) / t1 + b * t / t1, b * (t2 - t) / (t2 - t1) + c * (t - t1) / (t2 - t1), c * (t3 - t) / (t3 - t2) + d * (t - t2) / (t3 - t2)
        r1, r2 = q1 * (t2 - t) / t2 + q2 * t / t2, q2 * (t3 - t) / (t3 - t1) + q3 * (t - t1) / (t3 - t1)
        out.append(r1 * (t2 - t) / (t2 - t1) + r2 * (t - t1) / (t2 - t1))
    out = np.vstack(out + ([] if closed else [p[-1:]]))
    line = np.vstack([out, out[:1]]) if closed else out
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(line, axis=0), axis=1))])
    want = np.linspace(0, s[-1], count, endpoint=not closed)
    return np.stack([np.interp(want, s, line[:, k]) for k in range(line.shape[1])], axis=1)


# corners rounded off by their own radius
def rounded(corners, radii, steps=8):
    c = np.asarray(corners, float)
    radii = [radii] * len(c) if np.isscalar(radii) else radii
    out = []
    for i, r in enumerate(radii):
        a, b, d = c[i - 1], c[i], c[(i + 1) % len(c)]
        u, v = (a - b) / np.linalg.norm(a - b), (d - b) / np.linalg.norm(d - b)
        half = np.arccos(np.clip(u @ v, -1, 1)) / 2
        reach = min(r / np.tan(half), np.linalg.norm(a - b) * 0.49, np.linalg.norm(d - b) * 0.49)
        p, q = b + u * reach, b + v * reach
        t = np.linspace(0, 1, steps + 1)[:, None]
        w = np.sin(half)
        # a true arc, written as a weighted curve
        out.append(((1 - t) ** 2 * p + 2 * t * (1 - t) * w * b + t ** 2 * q) / ((1 - t) ** 2 + 2 * t * (1 - t) * w + t ** 2))
    return np.vstack(out)


def ramp(a, b, x):
    s = np.clip((x - a) / (b - a), 0, 1)
    return s * s * (3 - 2 * s)


# joins, with a fillet k wide where they meet
def join(a, b, k=0.0):
    if k <= 0:
        return np.minimum(a, b)
    h = np.clip(k - np.abs(a - b), 0, None) / k
    return np.minimum(a, b) - h * h * h * k / 6


def both(a, b, k=0.0):
    return -join(-a, -b, k)


def cut(a, b, k=0.0):
    return both(a, -b, k)


# a rod between two spots, it can taper
def rod(x, y, z, a, b, ra, rb=None, flat=True):
    a, b = np.asarray(a, np.float32), np.asarray(b, np.float32)
    d = b - a
    far = float(np.linalg.norm(d))
    d /= far
    along = (x - a[0]) * d[0] + (y - a[1]) * d[1] + (z - a[2]) * d[2]
    s = np.clip(along, 0, far)
    off = np.sqrt((x - a[0] - s * d[0]) ** 2 + (y - a[1] - s * d[1]) ** 2 + (z - a[2] - s * d[2]) ** 2) if not flat else \
        np.sqrt(np.maximum((x - a[0]) ** 2 + (y - a[1]) ** 2 + (z - a[2]) ** 2 - along ** 2, 0))
    r = ra + ((rb if rb is not None else ra) - ra) * s / far
    side = off - r
    return side if not flat else np.maximum(side, np.abs(along - far / 2) - far / 2)
