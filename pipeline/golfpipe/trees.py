import numpy as np
from scipy import ndimage

from . import ground

CELL = 0.5
MIN_HEIGHT = 2.5
MAX_HEIGHT = 60.0


# highest thing above the ground in each half metre cell, plus how many laser hits
# there were and how many of those came from pulses that split up on the way down
def canopy(blocks, frame, height):
    cols, rows = int(frame.size_x / CELL), int(frame.size_z / CELL)
    top = np.zeros(rows * cols, np.float32)
    hits, split = np.zeros(rows * cols, np.uint16), np.zeros(rows * cols, np.uint16)
    hx, hz = frame.size_x / 2, frame.size_z / 2
    for bx in range(blocks.nx):
        for bz in range(blocks.nz):
            x0, z0 = bx * 200 - hx - 15, bz * 200 - hz - 15
            p = blocks.read(x0, z0, x0 + 200, z0 + 200)
            # skip ground, water, bridges, wires and marked buildings
            p = p[~np.isin(p["cls"], (*ground.GROUND, *ground.WATER, 6, 10, 13, 14, 15, 16, 17))]
            p = p[(np.abs(p["x"]) < hx) & (np.abs(p["z"]) < hz)]
            up = p["h"] - ground.sample(height, frame, p["x"], p["z"])
            ok = (up > 1.0) & (up < MAX_HEIGHT)
            p, up = p[ok], up[ok]
            # small floats round up right at the edge and land one cell too far, so use big ones
            px, pz = p["x"].astype(float), p["z"].astype(float)
            code = ((pz + hz) / CELL).astype(np.int64) * cols + ((px + hx) / CELL).astype(np.int64)
            np.maximum.at(top, code, up.astype(np.float32))
            np.add.at(hits, code, 1)
            np.add.at(split, code, (p["nret"] > 1).astype(np.uint16))
    s = (rows, cols)
    return top.reshape(s), hits.reshape(s), split.reshape(s)


# every spot points at its highest neighbour. following the arrows leads to a treetop
def climb(soft, cover, keep, reach):
    rows, cols = soft.shape
    pad = np.pad(soft, 1, constant_values=-1)
    best, up = soft.copy(), np.arange(rows * cols).reshape(rows, cols)
    here = up.copy()
    for dr in (-1, 0, 1):
        for dc in (-1, 0, 1):
            side = pad[1 + dr:1 + dr + rows, 1 + dc:1 + dc + cols]
            m = side > best
            best = np.where(m, side, best)
            up = np.where(m, here + dr * cols + dc, up)
    # little bumps that aren't real treetops point at the highest spot near them instead
    for r, c in np.argwhere((up == here) & cover & ~keep):
        w = int(reach[r, c])
        r0, c0 = max(r - w, 0), max(c - w, 0)
        part = soft[r0:r + w + 1, c0:c + w + 1]
        i, j = np.unravel_index(part.argmax(), part.shape)
        if part[i, j] > soft[r, c]:
            up[r, c] = (r0 + i) * cols + c0 + j
    up = up.ravel()
    # jump along the arrows, twice as far each round, until nobody moves
    while True:
        far = up[up]
        if (far == up).all():
            return up.reshape(rows, cols)
        up = far


# finds treetops and the crown that belongs to each one
def find(top, hits, split, buildings, height_at, frame):
    # nothing grows on a roof. a bit extra around the edges because map outlines are loose
    roof = ndimage.binary_dilation(buildings, iterations=2)
    chm = np.where(roof, 0, top)
    # plug pinholes where the laser slipped through the leaves, then soften
    chm = np.maximum(chm, ndimage.median_filter(chm, 3))
    soft = ndimage.gaussian_filter(chm, 1.5)

    # a treetop has to be the highest thing around it, and bigger trees get more room
    peak, reach = np.zeros(chm.shape, bool), np.zeros(chm.shape, np.uint8)
    for low, high, metres in ((0, 4, 1.5), (4, 7, 2.5), (7, MAX_HEIGHT, 3.0)):
        r = int(round(metres / CELL))
        band = (soft >= low) & (soft < high)
        peak |= band & (soft == ndimage.maximum_filter(soft, 2 * r + 1))
        reach[band] = r
    cover = chm > 1.5
    peak &= cover & (chm >= MIN_HEIGHT)
    if not peak.any():
        return np.empty((0, 5), np.float32), 0
    goal = climb(soft, cover, peak, reach)
    # cells that tie for the top share one number
    name, n = ndimage.label(peak, np.ones((3, 3)))
    crown = np.where(cover, name.ravel()[goal], 0)

    order = np.arange(1, n + 1)
    # leave out skirts far below the top, they're usually bushes next to the tree
    tall = ndimage.maximum(chm, crown, order)
    crown[chm < 0.3 * np.r_[0, tall][crown]] = 0
    area = ndimage.sum_labels(crown > 0, crown, order) * CELL * CELL
    pulses, broken = ndimage.sum_labels(hits, crown, order), ndimage.sum_labels(split, crown, order)
    bumpy = ndimage.standard_deviation(chm, crown, order) / np.maximum(tall, 1)
    # a flat top that never splits a laser pulse is a shed or a truck. poles have no crown
    solid = (broken / np.maximum(pulses, 1) < 0.1) & (bumpy < 0.12)
    ok = (area >= 2.0) & (pulses >= 6) & ~solid & (tall >= MIN_HEIGHT)
    # stand the tree in the middle of its crown
    spot = np.array(ndimage.center_of_mass(crown > 0, crown, order))[ok]
    x = (spot[:, 1] + 0.5) * CELL - frame.size_x / 2
    z = (spot[:, 0] + 0.5) * CELL - frame.size_z / 2
    radius = np.sqrt(area[ok] / np.pi)
    out = np.column_stack([x, z, height_at(x, z), tall[ok], radius])
    return out.astype(np.float32), int((~ok).sum())


# places where trees cover most of the ground, used for the woods surface
def thick(top, buildings):
    cover = ((top > 3) & ~buildings).astype(np.float32)
    dense = ndimage.uniform_filter(cover, 25) > 0.65
    dense = ndimage.binary_opening(dense, iterations=6)
    lab, n = ndimage.label(dense)
    if n == 0:
        return dense
    # small clumps are just trees, woods need at least 600 square metres
    size = ndimage.sum_labels(dense, lab, np.arange(n + 1)) * CELL * CELL
    return size[lab] * dense >= 600
