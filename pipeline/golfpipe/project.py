import numpy as np
from pyproj import Transformer

R = 6378137.0


# picks the utm zone for a spot on earth, north half only gets 326xx
def utm_epsg(lat, lon):
    zone = int((lon + 180) // 6) + 1
    return (32600 if lat >= 0 else 32700) + zone


# the course box and every coordinate change we need
# local x is east, z is south, (0,0) is the middle of the box
class Frame:
    def __init__(self, south, west, north, east):
        self.bbox = (south, west, north, east)
        self.lat = (south + north) / 2
        self.lon = (west + east) / 2
        self.epsg = utm_epsg(self.lat, self.lon)
        self._ll = Transformer.from_crs(4326, self.epsg, always_xy=True)
        self._merc = Transformer.from_crs(3857, self.epsg, always_xy=True)
        self._back = Transformer.from_crs(self.epsg, 3857, always_xy=True)
        # whole metres so the grid lines sit on whole utm metres
        e, n = self._ll.transform(self.lon, self.lat)
        self.e0, self.n0 = round(e), round(n)
        # box size from the four corners, grown to a multiple of 40 m so the edges land
        # exactly on the lines of the 20 m far ground
        xs, ys = self._ll.transform([west, east, west, east], [south, south, north, north])
        self.size_x = int(np.ceil((max(xs) - min(xs)) / 40) * 40)
        self.size_z = int(np.ceil((max(ys) - min(ys)) / 40) * 40)

    # lon lat to local metres
    def from_lonlat(self, lon, lat):
        e, n = self._ll.transform(np.asarray(lon, float), np.asarray(lat, float))
        return e - self.e0, self.n0 - n

    # local metres back to lon lat
    def to_lonlat(self, x, z):
        return self._ll.transform(np.asarray(x, float) + self.e0, self.n0 - np.asarray(z, float), direction="INVERSE")

    # web mercator to local metres. mercator metres are stretched by 1/cos(lat),
    # going through utm gets rid of that
    def from_mercator(self, mx, my):
        e, n = self._merc.transform(np.asarray(mx, float), np.asarray(my, float))
        return e - self.e0, self.n0 - n

    # mercator box that covers our local box, for picking lidar tiles
    def mercator_box(self, pad=0.0):
        hx, hz = self.size_x / 2 + pad, self.size_z / 2 + pad
        t = np.linspace(-1, 1, 9)
        x = np.concatenate([t * hx, t * hx, -hx + 0 * t, hx + 0 * t])
        z = np.concatenate([-hz + 0 * t, hz + 0 * t, t * hz, t * hz])
        mx, my = self._back.transform(x + self.e0, self.n0 - z)
        return min(mx), min(my), max(mx), max(my)
