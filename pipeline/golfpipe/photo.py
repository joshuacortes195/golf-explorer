import json
import time
import urllib.parse

import numpy as np
import rasterio
from PIL import Image
from rasterio.enums import Resampling
from rasterio.transform import from_origin
from rasterio.vrt import WarpedVRT
from scipy import ndimage

from .net import fetch

# naip, the aerial photos the usda takes of the whole country every two years. public domain, 0.6 m a pixel, with infrared.
# microsoft's planetary computer hosts them in a form where only the part you need gets downloaded
HOST = "https://planetarycomputer.microsoft.com/api/"


# the newest photo over a box, warped into the course's own metres. red, green, blue and infrared
def aerial(frame, half_x, half_z, cell, cache, name):
    save = cache / f"{name}.npz"
    if save.exists():
        z = np.load(save)
        return z["a"], str(z["day"])
    xs, zs = np.array([-1, 1, -1, 1]) * half_x, np.array([-1, -1, 1, 1]) * half_z
    lon, lat = frame.to_lonlat(xs, zs)
    ask = {"collections": "naip", "bbox": f"{min(lon)},{min(lat)},{max(lon)},{max(lat)}", "limit": "100"}
    items = fetch(HOST + "stac/v1/search?" + urllib.parse.urlencode(ask)).json()["features"]
    day = lambda i: i["properties"]["datetime"][:10]
    year = max(day(i) for i in items)[:4]
    w, h = int(2 * half_x / cell), int(2 * half_z / cell)
    out = np.zeros((4, h, w), np.uint8)
    spot = from_origin(frame.e0 - half_x, frame.n0 + half_z, cell, cell)
    use = [i for i in items if day(i)[:4] == year]
    for i in use:
        url = fetch(HOST + "sas/v1/sign?href=" + urllib.parse.quote(i["assets"]["image"]["href"], safe="")).json()["href"]
        for n in range(4):
            try:
                with rasterio.open(url) as src, WarpedVRT(src, crs=f"EPSG:{frame.epsg}", transform=spot, width=w, height=h,
                                                         resampling=Resampling.average if cell > 1 else Resampling.cubic) as v:
                    a = v.read([1, 2, 3, 4])
                break
            except rasterio.errors.RasterioError:
                if n == 3:
                    raise
                time.sleep(5)
        empty = out.sum(0) == 0
        out[:, empty] = a[:, empty]
    days = sorted({day(i) for i in use})
    np.savez(save, a=out, day=days[0])
    return out, days[0]


# the photo without its trees, roofs and dark shadows, so it can color the ground they stand on.
# the holes get filled with what's around them
def ground_color(photo, hide):
    rgb = photo[:3].astype(np.float32)
    dark = ndimage.gaussian_filter(rgb.mean(0), 1.5) < 58
    keep = (~(hide | ndimage.binary_dilation(dark, iterations=2))).astype(np.float32)
    out = np.zeros_like(rgb)
    left = np.ones(keep.shape, bool)
    # closest color first, wider and wider for spots deep in the woods
    for s in (2.0, 6.0, 18.0, 60.0):
        near = ndimage.gaussian_filter(keep, s)
        ok = left & (near > 0.12)
        for k in range(3):
            out[k][ok] = (ndimage.gaussian_filter(rgb[k] * keep, s) / np.maximum(near, 1e-3))[ok]
        left &= ~ok
    for k in range(3):
        out[k][left] = rgb[k][keep > 0].mean() if (keep > 0).any() else 90
        # real pixels where the ground is in plain view, eased into the filled in ones
        see = ndimage.gaussian_filter(keep, 1.0) * keep
        out[k] = out[k] * (1 - see) + rgb[k] * see
    return ndimage.gaussian_filter(out, (0, 0.7, 0.7)).clip(0, 255).astype(np.uint8)


def save(path, rgb, quality=82):
    Image.fromarray(rgb.transpose(1, 2, 0)).save(path, quality=quality, method=6)


# the photo's average color over a shape's cells
def color_at(photo, mask):
    return [int(v) for v in np.median(photo[:3][:, mask], axis=1)] if mask.any() else None


def load_json(path):
    return json.loads(path.read_text())
