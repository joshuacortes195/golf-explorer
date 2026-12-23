import numpy as np
import shapely
from shapely.geometry import Polygon

from .ground import sample

EDGE = 4.0
CLOSE = 0.25


# average steepness in percent over a circle one metre in every direction
def slope_at(h, frame, x, z):
    x, z = np.atleast_1d(np.asarray(x, float)), np.atleast_1d(np.asarray(z, float))
    turn = np.arange(8) * np.pi / 4
    dx, dz = np.r_[0, np.cos(turn)], np.r_[0, np.sin(turn)]
    px, pz = x[:, None] + dx, z[:, None] + dz
    # rise over a metre each way, at the middle and eight spots around it
    right = sample(h, frame, px + 0.5, pz) - sample(h, frame, px - 0.5, pz)
    down = sample(h, frame, px, pz + 0.5) - sample(h, frame, px, pz - 0.5)
    return np.hypot(right, down).mean(1) * 100


# picks a spot where a hole could really be cut: away from the edge and as flat as it gets
def choose(h, frame, green):
    poly = Polygon(green)
    if not poly.is_valid:
        poly = max(shapely.get_parts(shapely.make_valid(poly)), key=lambda g: g.area)
    x0, z0, x1, z1 = poly.bounds
    xx, zz = np.meshgrid(np.arange(x0, x1, 0.5), np.arange(z0, z1, 0.5))
    inside = shapely.contains_xy(poly, xx, zz)
    x, z = xx[inside], zz[inside]
    room = shapely.distance(poly.exterior, shapely.points(x, z))
    # small greens can't give 4 m, so take the deepest part they have
    ok = room >= min(EDGE, room.max() - 0.25)
    x, z = x[ok], z[ok]
    slope = slope_at(h, frame, x, z)
    # among spots about as flat as the flattest one, take the one nearest the middle
    near = slope <= slope.min() + CLOSE
    mid = np.hypot(x - poly.centroid.x, z - poly.centroid.y)
    best = np.where(near, mid, np.inf).argmin()
    return [round(float(x[best]), 2), round(float(z[best]), 2)], round(float(slope[best]), 2)
