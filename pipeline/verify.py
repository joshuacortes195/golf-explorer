"""checks finished courses against the file format and prints a short summary"""
import gzip
import sys

import numpy as np

import build_course as bc
from golfpipe import files, surface

ids = sys.argv[1:] or sorted(p.name for p in bc.OUT.iterdir() if p.is_dir())
bad = 0
for cid in ids:
    folder = bc.OUT / cid
    broken = files.problems(folder)
    bad += len(broken)
    c, h, err, surf, trees = files.read(folder)
    # which kind of ground is each tree standing on
    col = ((trees[:, 0] + c["size"]["x"] / 2) / c["surface"]["cell"]).astype(int).clip(0, surf.shape[1] - 1)
    row = ((trees[:, 1] + c["size"]["z"] / 2) / c["surface"]["cell"]).astype(int).clip(0, surf.shape[0] - 1)
    under = np.bincount(surf[row, col], minlength=9)
    # the pin should be on ground we actually measured
    pins = [err[int(round((z + c["size"]["z"] / 2) / 2)), int(round((x + c["size"]["x"] / 2) / 2))] for x, z in
            (o["pin"] for o in c["holes"])]
    size = [f.stat().st_size for f in folder.iterdir()]
    packed = sum(len(gzip.compress(f.read_bytes())) for f in folder.iterdir())
    print(f"{cid}: {'ok' if not broken else broken}")
    print(f"  {c['size']['x']} x {c['size']['z']} m, heights {h.min():.1f} to {h.max():.1f} m, {sum(size) / 1e6:.1f} MB, {packed / 1e6:.1f} MB gzipped")
    print(f"  {len(c['holes'])} holes, par {sum(o['par'] for o in c['holes'])}, pin error {np.nanmin(pins) * 100:.1f} to {np.nanmax(pins) * 100:.1f} cm, {np.isnan(pins).sum()} pins on filled ground")
    print("  trees", len(trees), {surface.NAMES[i]: int(n) for i, n in enumerate(under) if n})
sys.exit(1 if bad else 0)
