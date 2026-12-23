import numpy as np
from scipy import ndimage

from . import ground
from .surface import burn


# the laser also records how bright each hit was. sand and grass come back differently,
# so the map's bunkers should line up with patches in this picture
def brightness(blocks, frame, cell=0.5):
    cols, rows = int(frame.size_x / cell), int(frame.size_z / cell)
    total, count = np.zeros(rows * cols), np.zeros(rows * cols)
    hx, hz = frame.size_x / 2, frame.size_z / 2
    for bx in range(blocks.nx):
        for bz in range(blocks.nz):
            x0, z0 = bx * 200 - hx - 15, bz * 200 - hz - 15
            p = blocks.read(x0, z0, x0 + 200, z0 + 200)
            p = p[np.isin(p["cls"], ground.GROUND) & (np.abs(p["x"]) < hx) & (np.abs(p["z"]) < hz)]
            # small floats round up right at the edge and land one cell too far, so use big ones
            px, pz = p["x"].astype(float), p["z"].astype(float)
            code = ((pz + hz) / cell).astype(np.int64) * cols + ((px + hx) / cell).astype(np.int64)
            total += np.bincount(code, p["inten"].astype(float), rows * cols)
            count += np.bincount(code, minlength=rows * cols)
    return total.reshape(rows, cols), count.reshape(rows, cols)


# slides the map shapes around and scores how well inside and just outside differ.
# returns the best slide in metres and the whole score table
def best_shift(total, count, geom, frame, reach=6.0, cell=0.5):
    rows, cols = total.shape
    inside = burn(geom.buffer(-0.5), rows, cols, cell, frame.size_x, frame.size_z)
    ring = burn(geom.buffer(3.5).difference(geom.buffer(1.0)), rows, cols, cell, frame.size_x, frame.size_z)
    # flatten big brightness swings between flight lines first
    mean = ndimage.gaussian_filter(total, 30) / np.maximum(ndimage.gaussian_filter(count, 30), 1e-6)
    value = np.where(count > 0, total / np.maximum(count, 1) / np.maximum(mean, 1e-6), np.nan)
    value = np.clip(value, 0, 4)
    n = int(reach / cell)
    ri, ci = np.nonzero(inside)
    ro, co = np.nonzero(ring)
    score = np.zeros((2 * n + 1, 2 * n + 1))
    for a in range(-n, n + 1):
        for b in range(-n, n + 1):
            def take(r, c):
                return value[np.clip(r + a, 0, rows - 1), np.clip(c + b, 0, cols - 1)]
            score[a + n, b + n] = abs(np.nanmean(take(ri, ci)) - np.nanmean(take(ro, co)))
    a, b = np.unravel_index(score.argmax(), score.shape)
    return (float((b - n) * cell), float((a - n) * cell)), score
