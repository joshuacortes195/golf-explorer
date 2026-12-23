"""tries different amounts of smoothing and shows which one guesses hidden points best"""
import sys
from pathlib import Path

import numpy as np

import build_course as bc
from golfpipe import ept, ground, osm, surface
from golfpipe.project import Frame

SETTINGS = [(0.5, 1), (0.7, 1), (1.0, 1), (0.4, 2), (0.5, 2), (0.7, 2), (1.0, 2), (1.5, 2), (2.0, 2)]


# uses its own 5% of hidden points, so the final test points never helped pick anything
def main(cid, cache):
    spec = next(c for c in bc.presets() if c["id"] == cid)
    frame = Frame(*spec["bbox"])
    ground.GROUND = (2, 8, *spec.get("groundClasses", []))
    feats = osm.features(osm.download(spec["bbox"], cache / cid / "osm.json"), frame)
    blocks, _ = ept.stream(spec["dataset"], frame, cache / cid)
    s = surface.shapes(feats, frame, osm.course_area(feats, spec["match"]))
    masks = {k: bc.node_mask(s[k], frame) for k in ("green", "fairway", "bunker")}
    errs = {(c, k): [] for c in SETTINGS for k in masks}
    # only looks at chunks that have a good bit of green in them
    for r, c, nz, nx, x0, z0, p in ground.chunks(blocks, frame, 6.0):
        near = {k: m[r:r + nz, c:c + nx] for k, m in masks.items()}
        if near["green"].sum() < 400:
            continue
        hide = p["pick"] == 2
        q, p = p[hide], p[p["pick"] == 0]
        # stay a cell away from the chunk edge so every guess has four corners around it
        a, b = q["x"] - x0, q["z"] - z0
        q = q[(a > 0) & (a < nx - 1) & (b > 0) & (b < nz - 1)]
        a, b = (q["x"] - x0).astype(float), (q["z"] - z0).astype(float)
        i, j = a.astype(int), b.astype(int)
        for cfg in SETTINGS:
            h, _, _ = ground.fit(p["x"], p["z"], p["h"], x0, z0, nx, nz, *cfg)
            u, v = a - i, b - j
            guess = (h[j, i] * (1 - u) + h[j, i + 1] * u) * (1 - v) + (h[j + 1, i] * (1 - u) + h[j + 1, i + 1] * u) * v
            e = guess - q["h"]
            for k, m in near.items():
                errs[cfg, k].append(e[m[np.round(b).astype(int), np.round(a).astype(int)] & np.isfinite(e)])
    print("width  degree " + "".join(f"{k + ' rmse':>14}{'bias':>9}" for k in masks))
    for cfg in SETTINGS:
        row = [np.concatenate(errs[cfg, k]) for k in masks]
        print(f"{cfg[0]:5} {cfg[1]:7} " + "".join(f"{np.sqrt((e * e).mean()):14.4f}{e.mean():9.4f}" for e in row))


if __name__ == "__main__":
    main(sys.argv[1], Path(sys.argv[2]))
