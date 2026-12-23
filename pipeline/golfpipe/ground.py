from math import comb

import numpy as np
from scipy import ndimage, sparse
from scipy.sparse.linalg import cg

BIN = 0.5
CHUNK = 200
# class 2 is ground, 8 is an old name for key ground points
GROUND = (2, 8)
# 9 is water, 25 is the same thing in the overlap between two flight lines
WATER = (9, 25)

# smoothing: (gaussian width in metres, degree of the little surface).
# picked with tune.py, which hides points and sees which setting guesses them best
ROUGH_FIT = (0.7, 2)
# greens can have their own setting, faded in from the edge
GREEN_FIT = (0.7, 2)


# powers of x and z up to some degree, like 1, x, z, xx, xz, zz
def powers(deg):
    return [(a - b, b) for a in range(deg + 1) for b in range(a + 1)]


# how a list of x^a z^b sums changes when the middle point moves by (ox, oz)
def shift(exps, ox, oz):
    t = np.zeros((len(exps), len(exps)))
    for r, (a, b) in enumerate(exps):
        for c, (i, j) in enumerate(exps):
            if i <= a and j <= b:
                t[r, c] = comb(a, i) * comb(b, j) * ox ** (a - i) * oz ** (b - j)
    return t


# fits a small weighted surface around every grid corner in one rectangle.
# points get summed into half metre bins first so we never loop over points.
# deg 1 is a tilted plane, deg 2 can also bend.
# returns height, standard error of that height, and the effective point count
def fit(px, pz, ph, x0, z0, nx, nz, sigma, deg):
    reach = int(np.ceil(3 * sigma / BIN))
    terms, sums = powers(deg), powers(2 * deg)
    k, n2 = len(terms), len(sums)
    w, d = 2 * (nx - 1) + 2 * reach, 2 * (nz - 1) + 2 * reach
    ox0, oz0 = x0 - reach * BIN, z0 - reach * BIN
    ix = np.floor((px - ox0) / BIN).astype(np.int64)
    iz = np.floor((pz - oz0) / BIN).astype(np.int64)
    ok = (ix >= 0) & (ix < w) & (iz >= 0) & (iz < d)
    blank = np.full((nz, nx), np.nan)
    if ok.sum() < k:
        return blank, blank.copy(), np.zeros((nz, nx))
    ix, iz = ix[ok], iz[ok]
    px, pz, ph = px[ok].astype(float), pz[ok].astype(float), ph[ok].astype(float)
    # take the mean height out so the sums stay small and exact
    mid = ph.mean()
    ph = ph - mid
    dx, dz = px - (ox0 + (ix + 0.5) * BIN), pz - (oz0 + (iz + 0.5) * BIN)
    code, size = iz * w + ix, w * d

    # one row of sums per bin: position powers, position powers times height, height squared
    cols = [dx ** a * dz ** b for a, b in sums] + [dx ** a * dz ** b * ph for a, b in terms] + [ph * ph]
    bins = np.stack([np.bincount(code, v, size) for v in cols], -1).reshape(d, w, -1)

    # add up the bins around each corner, closer bins count more.
    # the bell curve splits into an x part and a z part, so two short passes do the job
    def gather(power):
        def pass_over(src, count, along_x):
            out = np.zeros((src.shape[0], count, src.shape[2]))
            for i in range(2 * reach):
                o = (i - reach + 0.5) * BIN
                g = np.exp(-o * o / (2 * sigma * sigma)) ** power
                at = (o, 0) if along_x else (0, o)
                t = np.eye(src.shape[2])
                t[:n2, :n2] = shift(sums, *at)
                t[n2:-1, n2:-1] = shift(terms, *at)
                part = src[:, i:i + 2 * count - 1:2]
                out += (part.reshape(-1, src.shape[2]) @ (g * t.T)).reshape(out.shape)
            return out
        across = pass_over(bins, nx, True)
        return pass_over(across.transpose(1, 0, 2), nz, False).transpose(1, 0, 2)
    one, two = gather(1), gather(2)

    # unpack the sums into the little equation systems
    spot = {e: i for i, e in enumerate(sums)}
    grab = np.array([[spot[(a[0] + b[0], a[1] + b[1])] for b in terms] for a in terms])
    a1, a2 = one[..., grab], two[..., grab]
    b1, c1 = one[..., n2:-1], one[..., -1]

    sw, sw2 = a1[..., 0, 0], a2[..., 0, 0]
    neff = np.divide(sw * sw, sw2, out=np.zeros_like(sw), where=sw2 > 0)
    # needs enough points, and they can't all sit on one side of the corner
    lean = np.hypot(a1[..., 0, 1], a1[..., 0, 2]) / np.maximum(sw, 1e-12)
    good = (neff >= 2 * k) & (lean < 0.6 * sigma)
    # points in a straight line can't hold up a surface either
    scale = np.array([sigma ** (a + b) for a, b in terms])
    if good.any():
        norm = a1[good] / sw[good][:, None, None] / np.outer(scale, scale)
        good[good] = np.linalg.eigvalsh(norm)[:, 0] > 0.01

    h, se = blank, blank.copy()
    if good.any():
        inv = np.linalg.inv(a1[good])
        beta = (inv @ b1[good][..., None])[..., 0]
        h[good] = beta[:, 0] + mid
        # leftover scatter around the little surface, with the used up freedom taken off
        rss = np.maximum(c1[good] - (beta * b1[good]).sum(-1), 0)
        used = np.trace(inv @ a2[good], axis1=1, axis2=2)
        s2 = rss / np.maximum(sw[good] - used, 1e-6)
        se[good] = np.sqrt(s2 * (inv @ a2[good] @ inv)[:, 0, 0])
    return h, se, neff


# how many flight lines saw each corner
def line_count(px, pz, line, x0, z0, nx, nz):
    out = np.zeros((nz, nx), np.uint8)
    for l in np.unique(line):
        s = line == l
        c = np.round(px[s] - x0).astype(int)
        r = np.round(pz[s] - z0).astype(int)
        ok = (c >= 0) & (c < nx) & (r >= 0) & (r < nz)
        seen = np.zeros((nz, nx), bool)
        seen[r[ok], c[ok]] = True
        out += ndimage.binary_dilation(seen)
    return np.maximum(out, 1)


# walks the grid in chunks and hands back each chunk with its ground points
def chunks(blocks, frame, reach):
    cols, rows = frame.size_x + 1, frame.size_z + 1
    hx, hz = frame.size_x / 2, frame.size_z / 2
    for r in range(0, rows, CHUNK):
        for c in range(0, cols, CHUNK):
            nz, nx = min(CHUNK, rows - r), min(CHUNK, cols - c)
            x0, z0 = c - hx, r - hz
            p = blocks.read(x0 - reach, z0 - reach, x0 + nx - 1 + reach, z0 + nz - 1 + reach)
            yield r, c, nz, nx, x0, z0, p[np.isin(p["cls"], GROUND)]


# builds the whole height grid. green_weight goes 0 to 1 and blends in the green fit.
# skip lists the held out groups to leave out
def grid(blocks, frame, green_weight, skip=(), rough=ROUGH_FIT, green=GREEN_FIT):
    shape = (frame.size_z + 1, frame.size_x + 1)
    h, se = np.full(shape, np.nan, np.float64), np.full(shape, np.nan, np.float32)
    lines = np.ones(shape, np.uint8)
    for r, c, nz, nx, x0, z0, p in chunks(blocks, frame, 9.0):
        if skip:
            p = p[~np.isin(p["pick"], skip)]
        if len(p) < 20:
            continue
        here = (slice(r, r + nz), slice(c, c + nx))
        hh, ss, _ = fit(p["x"], p["z"], p["h"], x0, z0, nx, nz, *rough)
        # thin spots get a plain tilted plane, then a wider reach, before we call it a gap
        for wide in (1, 2, 4):
            bad = np.isnan(hh)
            if not bad.any():
                break
            h2, s2, _ = fit(p["x"], p["z"], p["h"], x0, z0, nx, nz, rough[0] * wide, 1)
            hh[bad], ss[bad] = h2[bad], s2[bad]
        w = green_weight[here]
        if green != rough and (w > 0).any():
            h2, s2, _ = fit(p["x"], p["z"], p["h"], x0, z0, nx, nz, *green)
            w = np.where(np.isnan(h2) | np.isnan(hh), 0, w)
            hh = np.where(w > 0, hh * (1 - w) + np.nan_to_num(h2) * w, hh)
            ss = np.where(w > 0, ss * (1 - w) + np.nan_to_num(s2) * w, ss)
        h[here], se[here] = hh, ss
        lines[here] = line_count(p["x"], p["z"], p["line"], x0, z0, nx, nz)
    return h, se, lines


# compares flight lines with each other. each pass has its own small height offset that
# the scatter inside one fit can't see, so this is where that part of the error comes from
def line_error(blocks, frame, masks, rough=ROUGH_FIT):
    got = {k: [] for k in masks}
    for r, c, nz, nx, x0, z0, p in chunks(blocks, frame, 3.0):
        near = {k: m[r:r + nz, c:c + nx] for k, m in masks.items()}
        if not any(m.any() for m in near.values()) or len(p) < 100:
            continue
        ids, n = np.unique(p["line"], return_counts=True)
        ids = ids[n > 500]
        if len(ids) < 2:
            continue
        fits = [fit(*(p[k][p["line"] == l] for k in ("x", "z", "h")), x0, z0, nx, nz, *rough)[:2] for l in ids]
        for i in range(len(fits)):
            for j in range(i + 1, len(fits)):
                d, v = fits[i][0] - fits[j][0], fits[i][1] ** 2 + fits[j][1] ** 2
                for k, m in near.items():
                    ok = m & np.isfinite(d)
                    got[k].append(np.stack([d[ok], v[ok]]))
    out = {}
    for k, parts in got.items():
        d, v = np.concatenate(parts, 1) if parts else np.empty((2, 0))
        if len(d) < 1000:
            out[k] = None
            continue
        # drop the wildest 1%, those are mostly bushes and walls seen from two sides
        keep = np.abs(d) < np.quantile(np.abs(d), 0.99)
        d, v = d[keep], v[keep]
        out[k] = {"cells": int(len(d)), "rmsDifference": round(float(np.sqrt((d * d).mean())), 4),
                  "sigmaPerLine": round(float(np.sqrt(max((d * d).mean() - v.mean(), 0) / 2)), 4)}
    return out


# reads a height off the grid at any spot, same way the web page does it
def sample(h, frame, x, z):
    c = np.clip(np.asarray(x, float) + frame.size_x / 2, 0, h.shape[1] - 1.000001)
    r = np.clip(np.asarray(z, float) + frame.size_z / 2, 0, h.shape[0] - 1.000001)
    ci, ri = c.astype(int), r.astype(int)
    fc, fr = c - ci, r - ri
    return (h[ri, ci] * (1 - fc) + h[ri, ci + 1] * fc) * (1 - fr) + \
           (h[ri + 1, ci] * (1 - fc) + h[ri + 1, ci + 1] * fc) * fr


# predicts the held out points and says how far off we were
def check(blocks, frame, h, masks, pick=1):
    errs = {k: [] for k in masks}
    for r, c, nz, nx, x0, z0, p in chunks(blocks, frame, 0.0):
        p = p[p["pick"] == pick]
        if not len(p):
            continue
        e = sample(h, frame, p["x"], p["z"]) - p["h"]
        ci = np.clip(np.round(p["x"] + frame.size_x / 2).astype(int), 0, h.shape[1] - 1)
        ri = np.clip(np.round(p["z"] + frame.size_z / 2).astype(int), 0, h.shape[0] - 1)
        for k, m in masks.items():
            errs[k].append(e[m[ri, ci] & np.isfinite(e)])
    out = {}
    for k, v in errs.items():
        e = np.concatenate(v) if v else np.empty(0)
        if len(e):
            out[k] = {"points": int(len(e)), "rmse": round(float(np.sqrt((e * e).mean())), 4),
                      "bias": round(float(e.mean()), 4), "medianAbs": round(float(np.median(np.abs(e))), 4),
                      "p95Abs": round(float(np.quantile(np.abs(e), 0.95)), 4)}
    return out


# fills holes like a stretched rubber sheet, so ground under a house or a tree
# runs smoothly from one side to the other
def fill(h):
    gap = np.isnan(h)
    if not gap.any():
        return h.copy()
    near = ndimage.distance_transform_edt(gap, return_distances=False, return_indices=True)
    out = h.copy()
    out[gap] = h[tuple(n[gap] for n in near)]
    ids = np.full(h.shape, -1, np.int64)
    ids[gap] = np.arange(gap.sum())
    rr, cc = np.nonzero(gap)
    n = len(rr)
    diag, rhs, rows, cols = np.zeros(n), np.zeros(n), [], []
    # each empty corner should equal the average of its neighbours
    for dr, dc in ((0, 1), (0, -1), (1, 0), (-1, 0)):
        r2, c2 = rr + dr, cc + dc
        inside = (r2 >= 0) & (r2 < h.shape[0]) & (c2 >= 0) & (c2 < h.shape[1])
        diag += inside
        me, r2, c2 = np.flatnonzero(inside), r2[inside], c2[inside]
        empty = gap[r2, c2]
        rows.append(me[empty])
        cols.append(ids[r2[empty], c2[empty]])
        rhs += np.bincount(me[~empty], h[r2[~empty], c2[~empty]], n)
    rows, cols = np.concatenate(rows), np.concatenate(cols)
    a = sparse.csr_matrix((-np.ones(len(rows)), (rows, cols)), (n, n)) + sparse.diags(diag)
    sol, _ = cg(a, rhs, x0=out[gap], rtol=1e-7, maxiter=3000, M=sparse.diags(1 / np.maximum(diag, 1)))
    out[gap] = sol
    return out
