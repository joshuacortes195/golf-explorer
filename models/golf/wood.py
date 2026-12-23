# driver, fairway wood and hybrid
# the head is a stack of rings that starts at the edge of the face and closes up at the back
import math

import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

from .shaft import add_ferrule, add_shaft, frame
from .shapes import Shell, fill, round_corner, smoothstep
from .specs import INCH

# how each head is shaped. rear is how high the back edge floats, belly is how round the sole is
LOOKS = {
    "driver": dict(widest=0.40, rear=25, square=2.35, crown="carbon", hosel_t=-43, neck=27, dome=8, tail=2.5, foot_x=0),
    "fairway": dict(widest=0.38, rear=15, square=2.3, crown="gloss", hosel_t=-41, neck=31, dome=4.5, tail=2.4, foot_x=0,
                    slot=30, rail=19, runner=1.3),
    "hybrid": dict(widest=0.30, rear=15, square=2.4, crown="black", hosel_t=-41.5, neck=33, dome=3.5, tail=2.3, foot_x=0,
                   slot=28, rail=17, runner=1.5),
}

# the slot behind the face on fairway woods and hybrids, as a share of the head depth
SLOT = (0.185, 0.225)


def power(x, p):
    return np.sign(x) * np.abs(x) ** p


def build_wood(spec, mats, coll):
    look = LOOKS[spec["look"]]
    loft = math.radians(spec["loft"])
    fh, fw = spec["face_height"], spec["face_width"]
    H, D = spec["height"], spec["depth"]
    zc = fh * 0.5 + 2.0
    lead = spec["progression"] - math.tan(loft) * zc

    def face_x(t, z):
        # the hitting surface: leaned back by the loft, curved both ways (bulge and roll)
        t, z = np.asarray(t, float), np.asarray(z, float)
        return lead - (z - zc) * math.tan(loft) - t ** 2 / (2 * spec["bulge"]) - (z - zc) ** 2 / (2 * spec["roll"])

    def face_normal(t, z):
        n = np.column_stack([np.ones_like(t), t / spec["bulge"], math.tan(loft) + (z - zc) / spec["roll"]])
        return n / np.linalg.norm(n, axis=1)[:, None]

    plain = spec["look"] == "driver"
    N = 64 if plain else 88
    th = np.linspace(0, 2 * np.pi, N, endpoint=False)
    c, si = np.cos(th), np.sin(th)

    def section(f):
        # one slice through the head, f goes from 0 at the face to 1 at the back
        wide = look["widest"]
        if f < wide:
            half = fw / 2 + (spec["width"] - fw) / 2 * math.sin(math.pi / 2 * f / wide)
            tail = blunt = 1.0
        else:
            g = (f - wide) / (1 - wide)
            tail = max(1 - g ** look["tail"], 0) ** (1 / 2.05)
            half = spec["width"] / 2 * tail
            # height holds on until the very end, so the back edge is blunt and not a spike
            blunt = max(1 - g ** 9, 0) ** 0.5
        # the seam where the crown meets the sole climbs toward the back
        seam = zc * 0.98 + (look["rear"] - zc * 0.98) * smoothstep(0.0, 0.95, f)
        top_line = fh + 2.0 + (H - fh - 2.0) * math.sin(min(f / 0.32, 1) * math.pi / 2)
        top_line -= (H - look["rear"] - look["dome"]) * max(f - 0.22, 0) ** 1.7 / 0.78 ** 1.7
        low_line = 2.0 * (1 - smoothstep(0, 0.16, f)) + (look["rear"] - look["dome"] * 1.1) * max(f - 0.30, 0) ** 2.0 / 0.70 ** 2.0
        up = (top_line - seam) * blunt
        dn = (seam - low_line) * blunt
        # crown is flatter in the middle and turns down quicker at the edges, more so toward the back
        flat = look["square"] + 0.45 - 0.35 * math.sin(math.pi * min(f / 0.5, 1)) + 0.1 * f
        t = half * power(c, 2 / look["square"])
        reach = np.clip(np.abs(t) / half, 0, 1)
        crown = (1 - reach ** flat) ** (1 / flat)
        belly = (1 - reach ** 2.6) ** (1 / 1.9)
        z = np.where(si > 0, seam + up * crown, seam - dn * belly)
        # toe side sits a touch higher than the heel, like the real thing
        z = z + np.where(si > 0, 1, 0.55) * (0.075 + 0.03 * (1 - f) ** 4) * t * tail * np.abs(si) * (1 - 0.6 * f)
        if not plain:
            # sole details: a slot behind the face, and two runners that glide over the grass
            under = np.where(si < -0.3, 1.0, 0.0)
            middle = 1 - smoothstep(look["slot"] - 2, look["slot"], np.abs(t))
            z = z + under * middle * 1.7 * (SLOT[0] < f < SLOT[1])
            along = smoothstep(0.30, 0.42, f) * (1 - smoothstep(0.62, 0.80, f))
            z = z - under * along * look["runner"] * np.exp(-((np.abs(t) - look["rail"]) / 3.6) ** 2)
        t = t + 4.5 + 2.0 * f
        return t, z

    # front edge of the head sits on the face surface, then the rings march backward
    t0, z0 = section(0)
    S = np.column_stack([face_x(t0, z0), t0, z0])
    pf = np.concatenate([np.linspace(0.045, 0.62, 12), 0.62 + 0.38 * np.sin(np.linspace(0.13, np.pi / 2, 15))])
    if not plain:
        # extra rings where the slot starts and stops, so its walls stay crisp
        pf = np.sort(np.concatenate([pf[(pf < 0.15) | (pf > 0.26)], [0.158, 0.172, SLOT[0] - 0.003, SLOT[0] + 0.003, 0.205, SLOT[1] - 0.003, SLOT[1] + 0.003, 0.25]]))
    rows = []
    span = D
    front = lead + math.tan(loft) * zc
    for f in pf[:-1]:
        t, z = section(f)
        blend = (1 - f) ** 2.2
        x = front - f * span + (face_x(t0, z0) - front) * blend
        rows.append(np.column_stack([x, t, z]))
    # rounded edge between the face and the body
    mid2 = np.array([0, 4.5, zc])
    pull = (S - mid2)[:, 1:]
    pull /= np.linalg.norm(pull, axis=1)[:, None]
    r = 2.4
    F2 = S[:, 1:] - pull * r
    F = np.column_stack([face_x(F2[:, 0], F2[:, 1]), F2])
    first = rows[0]
    edge = [round_corner(F[i], S[i], S[i] + (first[i] - S[i]) * min(1, r / np.linalg.norm(first[i] - S[i])) * 0.95, 4) for i in range(N)]
    edge = list(np.array(edge).transpose(1, 0, 2))
    rings = edge + rows
    low = min(r[:, 2].min() for r in rings)
    drop = np.array([0, 0, low])
    rings = [r - drop for r in rings]

    s = Shell()
    crown = look["crown"]

    def paint(i, j):
        top = si[j] + si[(j + 1) % N] > 0.02
        if i < 4:
            return "titanium"
        if top:
            return "gloss" if i < 6 and crown == "carbon" else crown
        if not plain:
            # bright front, dark slot, satin plate down the middle with a thin colour line on each side
            f = pf[min(max(i - 4, 0), len(pf) - 1)]
            across = abs(ts[i][j] + ts[i][(j + 1) % N]) / 2
            if SLOT[0] - 0.004 < f < SLOT[1] and across < look["slot"] - 1:
                return "black"
            if f < SLOT[1]:
                return "titanium"
            # the plate and its lines follow the mesh columns, so their edges run smooth
            if f > 0.88 or j not in plate:
                return "dark"
            return "accent" if j in (plate[0], plate[-1]) else "satin"
        if i < 7:
            return "titanium"
        # driver sole: metal spine down the middle, carbon panels either side
        return "carbon" if crown == "carbon" and abs(c[j] + c[(j + 1) % N]) > 0.9 and i < 26 else "dark"

    # how far each point is from the middle line of the sole
    ts = [r[:, 1] - 4.5 for r in rings]
    if not plain:
        wide = ts[4 + int(np.argmin(np.abs(pf - 0.4)))]
        plate = [j for j in range(N) if si[j] < -0.3 and abs(wide[j] + wide[(j + 1) % N]) / 2 < look["rail"] - 3]
    s.grid(rings, paint, closed=True)
    t, z = section(pf[-2])
    back = np.array([[front - span, rings[-1][:, 1].mean(), look["rear"] - low]])
    n = N
    s.patch(np.vstack([rings[-1], back]), [(j, (j + 1) % n, n) for j in range(n)],
            [crown if si[j] + si[(j + 1) % n] > 0.02 else "dark" for j in range(n)])

    # face surface with score lines on both sides and a clear middle
    grooves, half = [], 0.4
    gap = 0 if spec["look"] == "hybrid" else (15 if spec["look"] == "driver" else 12)
    zz = zc - 2.9 * int((fh * 0.30) / 2.9)
    while zz < zc + fh * 0.33:
        reach = fw * 0.5 * (1 - abs((zz - zc) / fh) ** 2 * 1.9) - 13
        if gap:
            grooves += [(4.5 - reach, 4.5 - gap, zz), (4.5 + gap, 4.5 + reach, zz)]
        else:
            grooves.append((4.5 - reach, 4.5 + reach, zz))
        zz += 4.35 if spec["look"] != "hybrid" else 3.9

    def pill(a, b, v, r):
        ang = np.linspace(-np.pi / 2, np.pi / 2, 4)
        xs = np.linspace(a, b, 6)
        right = np.column_stack([b + r * np.cos(ang), v + r * np.sin(ang)])
        left = np.column_stack([a - r * np.cos(ang), v - r * np.sin(ang)])
        return np.vstack([right, np.column_stack([xs[1:-1][::-1], np.full(4, v + r)]), left, np.column_stack([xs[1:-1], np.full(4, v - r)])])

    tops = [pill(a, b, v, half) for a, b, v in grooves]
    gt, gz = np.meshgrid(np.arange(-fw / 2, fw / 2 + 6, 7.0), np.arange(3, fh + 2, 6.0))
    extra = np.column_stack([gt.ravel(), gz.ravel()])
    near = lambda p: min(np.min(np.linalg.norm(o - p, axis=1)) for o in [F2, *tops])
    extra = np.array([p for p in extra if near(p) > 1.3])
    v, f = fill(F2, tops, extra)
    s.patch(np.column_stack([face_x(v[:, 0], v[:, 1]), v]) - drop, f, "titanium", normals=face_normal(v[:, 0], v[:, 1]))
    for (a, b, zz), top in zip(grooves, tops):
        bot = pill(a, b, zz, half * 0.5)
        up_rows = [np.column_stack([face_x(p[:, 0], p[:, 1]) - d, p]) - drop for p, d in ((top, 0), (bot, 0.3))]
        s.grid(up_rows, "groove", closed=True, flat=True)
        fv, ff = fill(bot)
        s.patch(np.column_stack([face_x(fv[:, 0], fv[:, 1]) - 0.3, fv]) - drop, ff, "groove", flat=True)

    def flat_uv(face, mat):
        # carbon weave gets laid straight down on the crown
        return [(l.vert.co.x / 9, l.vert.co.y / 9) for l in face.loops]

    parts = [s.build("head", mats, coll, uv=flat_uv if crown == "carbon" else None, crease=50)]

    # neck: a short tube that flares out and melts into the crown
    faces, pts = [], np.vstack(rings)
    for i in range(len(rings) - 1):
        for j in range(N):
            k = (j + 1) % N
            faces.append((i * N + j, i * N + k, (i + 1) * N + k, (i + 1) * N + j))
    tree = BVHTree.FromPolygons([Vector(p) for p in pts], faces)
    lie = math.radians(spec["lie"])
    z_neck = H * 0.8
    foot = np.array([look["foot_x"], look["hosel_t"] + z_neck / math.tan(lie), 0.0])
    base, up = frame(spec["lie"], foot)
    side = np.array([0, up[2], -up[1]])
    count = 32
    R = 6.6
    hit = tree.ray_cast(Vector(base + up * 150), Vector(-up))
    surface = 150 - hit[3]
    ang = np.arange(count) * 2 * np.pi / count
    out = np.outer(np.cos(ang), [1, 0, 0]) + np.outer(np.sin(ang), side)
    flare = 5.0
    root, lean = [], []
    for o in out:
        p = base + up * surface + o * (R + flare)
        q, nrm, *_ = tree.find_nearest(Vector(p))
        q, nrm = np.array(q), np.array(nrm)
        root.append(q)
        nrm = nrm if nrm @ (q - np.array([-30, 5, 20])) > 0 else -nrm
        lean.append(nrm)
    root, lean = np.array(root), np.array(lean)
    root = root - lean * 0.12
    collar = base + up * (surface + flare + 1.5) + out * R
    # corner the curve bends around: straight down the tube to where it meets the crown
    corner = []
    for o, q, nrm in zip(out, root, lean):
        p = base + o * R
        d = nrm @ (q - p) / max(nrm @ up, 0.25)
        d = np.clip(d, surface - 14, surface + 5)
        corner.append(p + up * d)
    corner = np.array(corner)
    neck = [(1 - q) ** 2 * root + 2 * q * (1 - q) * corner + q ** 2 * collar for q in np.linspace(0, 1, 9)]
    top = surface + look["neck"] - 9
    neck += [base + up * d + out * rr for d, rr in ((top - 0.8, R), (top - 0.2, R - 0.25), (top, R - 0.8))]
    h = Shell()
    h.grid(neck, crown if crown != "carbon" else "gloss", closed=True)
    h.cap(neck[-1], "satin")
    h.cap(neck[0] - up * 2, "dark")
    h.grid([neck[0] - up * 2, neck[0]], "dark", closed=True)
    parts.append(h.build("hosel", mats, coll, crease=60))

    # sole weight: a round screw set into the bottom near the back
    def disc(x, t, radius, name):
        q, nrm, *_ = tree.ray_cast(Vector((x, t, -20)), Vector((0, 0, 1)))
        nrm = np.array(nrm) * (-1 if nrm[2] > 0 else 1)
        w = Shell()
        a = np.cross(nrm, [0, 1.0, 0])
        a /= np.linalg.norm(a)
        b = np.cross(nrm, a)
        q = np.array(q)
        def ring(r, d, wob=0.0, n=24):
            k = np.arange(n) * 2 * np.pi / n
            rr = r * (1 + wob * np.cos(6 * k))
            return q + nrm * d + (rr * np.cos(k))[:, None] * a + (rr * np.sin(k))[:, None] * b
        prof = [ring(radius, -2.5), ring(radius, 0.35), ring(radius - 0.35, 0.7), ring(radius * 0.52, 0.7),
                ring(radius * 0.44, 0.4), ring(radius * 0.36, 0.4, 0.12), ring(radius * 0.33, -1.2, 0.12)]
        w.grid(prof, lambda i, j: "chrome" if i < 3 else ("dark" if i < 4 else "groove"), closed=True)
        w.cap(prof[-1], "groove")
        w.cap(prof[0], "groove")
        parts.append(w.build(name, mats, coll))

    if spec["look"] == "driver":
        disc(front - D * 0.80, 6, 7.5, "back weight")
        disc(front - D * 0.20, -14, 5.5, "front weight")
    else:
        disc(front - D * (0.50 if spec["look"] == "fairway" else 0.55), 5.5, 5.5, "sole weight")

    tip = 0.335 * INCH / 2 if spec["look"] != "hybrid" else 0.370 * INCH / 2
    parts.append(add_ferrule(mats, coll, spec["lie"], foot, top, R, tip, 20))
    parts += add_shaft(mats, coll, spec["lie"], foot, spec["length"] * INCH, top + 8, spec["shaft"], tip)
    sweet = np.array([face_x(4.5, zc), 4.5, zc]) - drop
    return parts, foot, sweet
