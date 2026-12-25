import re

import numpy as np
import shapely

from . import photo as pic
from .surface import burn

# how tall a building is when the map doesn't say, metres to the top of the roof
USUAL = {"house": 5.6, "residential": 5.6, "detached": 5.6, "garage": 3.6, "garages": 3.6, "shed": 3.0, "roof": 3.6, "carport": 3.2,
         "apartments": 9.0, "hotel": 12.0, "commercial": 8.0, "retail": 6.5, "industrial": 8.0, "warehouse": 9.0, "school": 6.5,
         "hospital": 20.0, "parking": 9.0, "toilets": 3.4, "greenhouse": 3.5}


def number(text):
    m = re.match(r"\s*([\d.]+)", str(text or ""))
    return float(m.group(1)) if m else None


# every real building in the box: its outline, height and the roof's color from the photo
def buildings(feats, spec, photo, half, cell):
    out = []
    box = shapely.box(-half[0], -half[1], half[0], half[1])
    for f in feats:
        kind = f.tags.get("building")
        if kind in (None, "no") or f.geom.geom_type not in ("Polygon", "MultiPolygon"):
            continue
        for g in getattr(f.geom, "geoms", [f.geom]):
            if g.area < 12 or not box.contains(g.centroid):
                continue
            tall = number(f.tags.get("height"))
            floors = number(f.tags.get("building:levels"))
            guess = USUAL.get(kind, 5.0 if g.area < 900 else 7.0)
            tall = tall or (floors * 3.1 + 1.4 if floors else guess)
            ring = np.asarray(g.simplify(0.4).exterior.coords)[:-1]
            if len(ring) < 3:
                continue
            # which way the long side runs, for a pitched roof
            m = burn(g.buffer(-0.6) if g.area > 40 else g, photo.shape[1], photo.shape[2], cell, 2 * half[0], 2 * half[1])
            out.append({"at": [round(float(v), 1) for v in ring.ravel()], "tall": round(float(tall), 1),
                        "roof": pic.color_at(photo, m) or [150, 140, 130],
                        **({"name": f.tags["name"]} if f.tags.get("name") else {}),
                        **({"flat": True} if kind in ("commercial", "retail", "industrial", "warehouse", "hospital", "parking", "school", "roof") or g.area > 1500 else {})})
    # ones i saw in the photo that the map doesn't have
    for b in spec.get("buildings", []):
        ring = np.reshape(b["at"], (-1, 2))
        m = burn(shapely.Polygon(ring), photo.shape[1], photo.shape[2], cell, 2 * half[0], 2 * half[1])
        out.append({**b, "roof": pic.color_at(photo, m)})
    return out


# long thin things: power lines with their towers, fences and walls, bridges. plus single ones like tanks
def lines(feats, spec, half):
    out = []
    box = shapely.box(-half[0], -half[1], half[0], half[1])
    pts = lambda g: [round(float(v), 1) for p in g.simplify(0.3).coords for v in p[:2]]
    for f in feats:
        t = f.tags
        kind = None
        if t.get("power") in ("line", "minor_line"):
            kind = "wires" if t["power"] == "line" else "poles"
        elif t.get("barrier") in ("fence", "wall", "retaining_wall", "hedge", "guard_rail"):
            kind = {"guard_rail": "fence", "retaining_wall": "wall"}.get(t["barrier"], t["barrier"])
        elif t.get("bridge") not in (None, "no") and (t.get("golf") or t.get("highway") in ("path", "footway", "service", "track", "cycleway")):
            kind = "bridge"
        if not kind:
            continue
        line = f.geom if f.geom.geom_type == "LineString" else getattr(f.geom, "exterior", None)
        if line is None:
            continue
        cut = shapely.LineString(line.coords).intersection(box)
        for g in getattr(cut, "geoms", [cut]):
            if g.geom_type == "LineString" and g.length > 3:
                out.append({"kind": kind, "at": pts(g), **({"tall": number(t["height"])} if number(t.get("height")) else {})})
    # things i found in photos that the map doesn't have
    return out + spec.get("things", [])
