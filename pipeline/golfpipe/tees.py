import numpy as np
from scipy import ndimage

from .surface import TEE

YARD = 0.9144


# metres from a spot to the middle of the green, walking the line of the hole
def walk(p, line, middle):
    p, middle = np.atleast_2d(np.asarray(p, float)), np.asarray(middle, float)
    bends = [np.asarray(q, float) for q in line[1:-1]]
    # a tee past the first bend skips it
    best = np.hypot(*(p - middle).T)
    if not bends:
        return best
    rest = 0.0
    chain = [*bends, middle]
    for a, b in zip(chain[:-1], chain[1:]):
        rest += float(np.hypot(*(b - a)))
    return np.hypot(*(p - bends[0]).T) + rest


# the middle of an outline by area
def middle_of(ring):
    a = np.asarray(ring, float)
    b = np.roll(a, -1, 0)
    c = a[:, 0] * b[:, 1] - b[:, 0] * a[:, 1]
    if abs(c.sum()) < 1e-6:
        return a.mean(0)
    return ((a + b) * c[:, None]).sum(0) / (3 * c.sum())


# every painted tee box as a list of spots at least a step in from its edge, and how far in each one is
def boxes(surface, cell, size):
    lab, n = ndimage.label(surface == TEE, np.ones((3, 3)))
    deep = ndimage.distance_transform_edt(surface == TEE) * cell
    out = []
    for i, s in enumerate(ndimage.find_objects(lab)):
        r, c = np.nonzero(lab[s] == i + 1)
        r, c = r + s[0].start, c + s[1].start
        if len(r) * cell * cell < 12:
            continue
        d = deep[r, c]
        ok = d >= min(1.6, d.max())
        spots = np.column_stack([(c[ok] + 0.5) * cell - size[0] / 2, (r[ok] + 0.5) * cell - size[1] / 2])
        out.append((spots, d[ok]))
    return out


# finds where each set of tees sits on a hole: the spot on a real tee box whose walk to the green is closest to the scorecard.
# gives back the spots, and how many metres each one is off the card
def place(hole, yards, found, others):
    line, mid = hole["line"], middle_of(hole["green"])
    tee, length = np.asarray(hole["tee"]), float(walk(hole["tee"], line, mid)[0])
    longest = max(y for y in yards if y) * YARD
    spots, deep = [], []
    for s, d in found:
        c = s.mean(0)
        # it has to be near the start of this hole, and closer to it than to any other hole's start
        w = float(walk(c, line, mid)[0])
        side = beside(c, line)
        if side > 45 or w < 0.35 * length or w > longest + 60:
            continue
        if any(beside(c, o["line"]) + 8 < side and np.hypot(*(np.asarray(o["tee"]) - c)) < np.hypot(*(tee - c)) for o in others):
            continue
        spots.append(s)
        deep.append(d)
    if not spots:
        return [None] * len(yards), [None] * len(yards)
    spots, deep = np.concatenate(spots), np.concatenate(deep)
    far = walk(spots, line, mid)
    at, off = [], []
    for y in yards:
        if not y:
            at.append(None)
            off.append(None)
            continue
        # a bit of pull toward the middle of the box, markers don't stand on its edge
        cost = np.abs(far - y * YARD) - 0.6 * np.minimum(deep, 4)
        k = int(cost.argmin())
        at.append([round(float(v), 1) for v in spots[k]])
        off.append(round(float(far[k] - y * YARD), 1))
    return at, off


# how far a spot is from the line of a hole, carried on straight behind the tee
def beside(p, line):
    a = np.asarray(line, float)
    back = a[0] + (a[0] - a[1]) / max(np.hypot(*(a[0] - a[1])), 1e-6) * 80
    a = np.vstack([back, a])
    best = 1e9
    for q, r in zip(a[:-1], a[1:]):
        d = r - q
        t = np.clip(np.dot(p - q, d) / max(np.dot(d, d), 1e-9), 0, 1)
        best = min(best, float(np.hypot(*(p - q - d * t))))
    return best
