import numpy as np
import shapely
from scipy import ndimage

# what kind of plant each thing the laser found is. the site draws every kind differently
KINDS = ["leafy", "fir", "pine", "cypress", "eucalyptus", "palm", "cane", "shrub"]
LEAFY, FIR, PINE, CYPRESS, EUCALYPTUS, PALM, CANE, SHRUB = range(8)


# numbers about the photo around each plant: how green, how light, how rough it looks
def looks(photo, cell):
    r, g, b, n = photo.astype(np.float32)
    s = lambda v, m: ndimage.gaussian_filter(v, m / cell)
    light = (r + g + b) / 3
    soft = s(light, 2)
    return {"light": soft, "ndvi": s((n - r) / (n + r + 1), 1.5), "warm": s((r - b) / (light + 1), 1.5),
            "rough": np.sqrt(np.maximum(s((s(light, 0.6) - soft) ** 2, 2), 0))}


def at(grid, x, z, half, cell):
    r = ((z + half[1]) / cell).astype(int).clip(0, grid.shape[0] - 1)
    c = ((x + half[0]) / cell).astype(int).clip(0, grid.shape[1] - 1)
    return grid[r, c]


# leaves out everything narrow that stands right under a power line
def off_wires(trees, lines):
    if not lines:
        return trees
    under = shapely.unary_union([shapely.LineString(np.reshape(a, (-1, 2))).buffer(7) for a in lines])
    shapely.prepare(under)
    return trees[~(shapely.contains_xy(under, trees[:, 0], trees[:, 1]) & (trees[:, 4] < 3.6) & (trees[:, 3] > 6))]


# picks a kind for every tree. nobody maps species, so this goes by size, by how the photo looks, and by what's known to grow
# on each course: spec["trees"] says which kinds and how common, spec["cane"] has the outlines of the cane fields
def sort(trees, photo, half, cell, spec, sea_far, seed=7):
    rng = np.random.default_rng(seed)
    x, z, tall, wide = trees[:, 0], trees[:, 1], trees[:, 3], trees[:, 4]
    see = {k: at(v, x, z, half, cell) for k, v in looks(photo, cell).items()}
    kind = np.full(len(trees), LEAFY, np.uint8)
    mix = spec.get("trees", {"leafy": 1})
    names = list(mix)
    share = np.array([mix[n] for n in names], float)
    # neighbours are mostly the same kind, trees get planted and spread in groups
    patch = np.sin(x / 31 + 1.3) * np.cos(z / 27) + np.sin((x + z) / 53) + rng.normal(0, 0.55, len(x))
    order = patch.argsort().argsort() / max(len(x), 1)
    pick = np.searchsorted(np.cumsum(share) / share.sum(), order).clip(0, len(names) - 1)
    kind[:] = np.array([KINDS.index(n) for n in names], np.uint8)[pick]
    # cypress hugs the sea, pines take over inland
    if "cypress" in mix:
        kind[np.isin(kind, (PINE, CYPRESS))] = PINE
        kind[(sea_far < spec.get("cypressReach", 160)) & np.isin(kind, (PINE, CYPRESS))] = CYPRESS
    slim = wide / np.maximum(tall, 1)
    # a tall thin pole with a small head
    if "palm" in mix or spec.get("palms"):
        kind[(tall > 8) & (wide < 2.6) & (slim < 0.2)] = PALM
    kind[(kind == PALM) & ((wide > 3.5) | (tall < 5))] = LEAFY
    # low things are brush, whatever stands next to them
    kind[tall < spec.get("shrubTop", 4.0)] = SHRUB
    tint = np.clip(0.5 + 1.6 * (see["warm"] - np.median(see["warm"])) + 0.9 * (see["light"] / max(np.median(see["light"]), 1) - 1), 0, 1)
    return kind, (tint * 255).astype(np.uint8), see


# cane grows as one thick wall, and the laser only sees its bumps as odd round trees. this takes those out of the field and plants
# it properly: clumps close together along the edges you play next to, wider ones deep inside
def plant_cane(trees, kind, tint, fields, avoid, ground, open_edge, seed=11):
    rng = np.random.default_rng(seed)
    if not fields:
        return trees, kind, tint
    area = shapely.unary_union([shapely.make_valid(shapely.Polygon(f)) for f in fields])
    shapely.prepare(area)
    inside = shapely.contains_xy(area, trees[:, 0], trees[:, 1])
    # real trees stand out over the cane
    stays = ~inside | (trees[:, 3] > 10.5)
    was = trees[inside & (trees[:, 3] <= 10.5) & (trees[:, 3] > 3)]
    x0, z0, x1, z1 = area.bounds
    new = []
    for step, near in ((1.9, True), (4.2, False)):
        gx, gz = np.meshgrid(np.arange(x0, x1, step), np.arange(z0, z1, step))
        px = (gx + rng.uniform(-0.4, 0.4, gx.shape) * step).ravel()
        pz = (gz + rng.uniform(-0.4, 0.4, gz.shape) * step).ravel()
        ok = shapely.contains_xy(area, px, pz) & ~avoid(px, pz)
        ok &= (open_edge(px, pz) < 16) == near
        px, pz = px[ok], pz[ok]
        if not len(px):
            continue
        # as tall as the laser saw it right there
        d = np.hypot(px[:, None] - was[None, :, 0], pz[:, None] - was[None, :, 1]) if len(was) else np.zeros((len(px), 0))
        w = 1 / (d + 3) ** 2
        tall = (w * was[None, :, 3]).sum(1) / w.sum(1) if len(was) else np.full(len(px), 6.0)
        tall = tall.clip(3.5, 8.5) * rng.uniform(0.82, 1.08, len(px))
        new.append(np.column_stack([px, pz, ground(px, pz), tall, np.full(len(px), 1.5 if near else 3.0) * rng.uniform(0.9, 1.2, len(px))]))
    cane = np.concatenate(new) if new else np.zeros((0, 5))
    return (np.concatenate([trees[stays], cane]).astype(np.float32),
            np.concatenate([kind[stays], np.full(len(cane), CANE, np.uint8)]),
            np.concatenate([tint[stays], rng.integers(60, 200, len(cane)).astype(np.uint8)]))
