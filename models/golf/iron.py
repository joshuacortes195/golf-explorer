# irons and wedges
# the head is a flat grooved face, a back with a pocket, an edge strip joining them, and a neck that bends up into the hosel
import math

import numpy as np

from .shaft import add_ferrule, add_shaft, frame
from .shapes import Shell, fill, gap_to, inside, resample, rounded_poly, round_corner, smoothstep, spline
from .specs import HOSEL_RADIUS, INCH

# where the thick part of a wedge's back steps down to the thin part (0 is the sole, 1 is the top)
STEP = (0.28, 0.42)


def build_iron(spec, mats, coll):
    loft = math.radians(spec["loft"])
    sole_tilt = loft - math.radians(spec["bounce"])
    heel_t = -34.0
    toe_t = heel_t + spec["blade"]
    hh, ht = spec["heel"], spec["toe"]
    wedge = spec["back"] == "muscle"
    W, T = spec["sole"], spec["topline"]
    lead = HOSEL_RADIUS - spec["offset"]

    # face space is (toe, up the face, depth behind the face). this turns it into real space
    up_face = np.array([-math.sin(loft), 0, math.cos(loft)])
    normal = np.array([math.cos(loft), 0, math.sin(loft)])

    def place(t, v, d):
        t, v, d = np.broadcast_arrays(np.asarray(t, float), v, d)
        p = np.outer(v, up_face) - np.outer(d, normal)
        p[:, 1] += t
        p[:, 0] += lead
        return p

    # outline of the head seen straight at the face, from the heel over the top, round the toe, back along the sole
    k = toe_t
    round_lead = 2.6 if wedge else 0.0
    ctrl = [(heel_t, hh), (heel_t + 12, hh + (ht - hh) * 0.17), (heel_t + 30, hh + (ht - hh) * 0.48),
            (heel_t + 48, hh + (ht - hh) * 0.80), (k - 17, ht - 1.0), (k - 9.5, ht - 0.7), (k - 3.6, ht - 6.0),
            (k - 0.4, ht * 0.70), (k - 0.5, ht * 0.46), (k - 4.2, ht * 0.23), (k - 12, ht * 0.075 + round_lead * 0.5),
            (k - 25, 0.8), (k - 42, 0.0), (k - 60, 0.5 + round_lead * 0.3), (heel_t, 1.6 + round_lead * 0.8)]
    S = spline(ctrl, 58)
    tan = np.gradient(S, axis=0)
    tan /= np.linalg.norm(tan, axis=1)[:, None]
    out = np.stack([-tan[:, 1], tan[:, 0]], axis=1)
    out[0], out[-1] = (0, 1), (0, -1)

    # how thick the head is behind the face at any spot, before the pocket is cut
    # the sole gets narrower as it rounds off at the toe
    def narrow(t):
        f = np.clip((np.asarray(t, float) - (toe_t - 30)) / 30, 0, 1)
        return 1 - (0.72 if wedge else 0.42) * f ** 2.2 - (0.16 * smoothstep(heel_t + 16, heel_t, t) if wedge else 0)

    def low_at(t):
        return W * math.sin(sole_tilt) * narrow(t)

    def deep_at(t):
        return W * math.cos(sole_tilt) * narrow(t)

    low = W * math.sin(sole_tilt)
    slope = (ht - hh) / (spec["blade"] - 16)

    def scoop(t, q):
        # a shallow dish in the thin part, deepest toward the toe
        a = (np.asarray(t) - (heel_t + 48)) / 25
        b = (q - rise(t) - 0.60) / 0.20
        return 1.1 * np.exp(-(a ** 4) - b ** 2)

    def rise(t):
        # the ledge climbs toward the toe
        return 0.15 * smoothstep(heel_t + 10, toe_t - 6, t)

    def depth(t, v):
        top = hh + np.minimum(np.asarray(t) - heel_t, spec["blade"] - 12) * slope
        low, deep = low_at(t), deep_at(t)
        q = np.clip((v - low) / (top - low), 0, 1.0)
        if wedge:
            # thick muscle low down, then a clean step to a thin blade
            step = 1 - smoothstep(STEP[0], STEP[1], q - rise(t))
            # the ledge fades in from the heel so it has no hard start
            step = step * smoothstep(heel_t + 1, heel_t + 26, t)
            return T + np.maximum(deep - T, 0) * (0.45 * step + 0.55 * (1 - q) ** 1.6) - scoop(t, q)
        return T + (deep - T) * (1 - q) ** 1.15

    def depth_normal(t, v):
        e = 0.05
        dt = (depth(t + e, v) - depth(t - e, v)) / (2 * e)
        dv = (depth(t, v + e) - depth(t, v - e)) / (2 * e)
        n = -np.outer(np.ones_like(t), normal) - np.outer(dv, up_face)
        n[:, 1] -= dt
        return n / np.linalg.norm(n, axis=1)[:, None]

    # edge strip. it starts on the face, rolls over the edge, crosses the sole or topline and rolls onto the back
    down = smoothstep(0.15, 0.95, -out[:, 1])
    r_front = 0.9 + down * (1.5 if wedge else 1.1)
    r_back = 1.2 + 1.6 * down
    F = S - out * r_front[:, None]
    C2 = S.copy()
    C2[:, 1] += down * low_at(S[:, 0])
    C2 -= out * (0.8 * (1 - down))[:, None]
    K = C2 - out * r_back[:, None]
    K[0, 0] = K[-1, 0] = heel_t
    strip = []
    for i in range(len(S)):
        f, c1 = place(*F[i], 0)[0], place(*S[i], 0)[0]
        c2, b = place(*C2[i], depth(*C2[i]))[0], place(*K[i], depth(*K[i]))[0]
        along = c2 - c1
        span = np.linalg.norm(along)
        along /= span
        o3 = np.array([0, out[i, 0], 0]) + out[i, 1] * up_face
        o3 -= along * (o3 @ along)
        o3 /= np.linalg.norm(o3)
        a = c1 + along * r_front[i] * 1.1
        z = c2 - along * r_back[i]
        camber = 0.35 + down[i] * (2.3 if wedge else 1.5)
        mid = [a + (z - a) * s + o3 * camber * 4 * s * (1 - s) for s in np.linspace(0, 1, 8)[1:-1]]
        strip.append(np.vstack([round_corner(f, c1, a, 3), mid, round_corner(z, c2, b, 3)]))
    strip = np.array(strip)

    # drop the head so the sole just touches the ground
    drop = np.array([0, 0, strip[:, :, 2].min()])
    strip -= drop

    s = Shell()
    # sole, toe and topline all share the satin finish
    s.grid(strip, "satin")

    # the face, with real grooves cut into it
    cut_front = resample(np.array([F[-1], F[0]]), 8)[1:-1]
    outline = np.vstack([F, cut_front])
    grooves = []
    toe_end = heel_t + 57.0
    # first groove clears the curve of the sole at the toe end
    floor_v = np.interp(np.linspace(heel_t + 4.5, toe_end, 30), F[:28:-1, 0], F[:28:-1, 1]).max()
    v, pitch = max(5.2, floor_v + 1.4), 3.6
    line = lambda t: np.interp(t, F[:22, 0], F[:22, 1])
    while v < ht - 6:
        ts = np.linspace(heel_t + 4.5, toe_end, 80)
        ok = ts[line(ts) - v > 3.2]
        if len(ok) and toe_end - ok[0] > 14:
            grooves.append((ok[0], toe_end, v))
        v += pitch
    half = 0.42

    def pill(a, b, v, r):
        ang = np.linspace(-np.pi / 2, np.pi / 2, 5)
        right = np.column_stack([b + r * np.cos(ang), v + r * np.sin(ang)])
        left = np.column_stack([a - r * np.cos(ang), v - r * np.sin(ang)])
        return np.vstack([right, left])

    tops = [pill(a, b, v, half) for a, b, v in grooves]
    # the blasted hitting area stops in a clean line toward the toe
    split = toe_end + 2.2
    hi = F[:30][np.argmin(np.abs(F[:30, 0] - split))]
    lo = F[30:][np.argmin(np.abs(F[30:, 0] - split))]
    pv, pf = fill(outline, tops, lines=[(hi, lo)])
    side = (hi[0] + lo[0]) / 2
    zone = np.where(pv[pf][:, :, 0].mean(axis=1) < side, "blast", "satin")
    s.patch(place(pv[:, 0], pv[:, 1], 0) - drop, pf, zone, normals=np.tile(normal, (len(pv), 1)))
    for (a, b, v), top in zip(grooves, tops):
        bottom = pill(a, b, v, half * 0.45)
        rows = [place(top[:, 0], top[:, 1], 0) - drop, place(bottom[:, 0], bottom[:, 1], 0.4) - drop]
        s.grid(rows, "groove", closed=True, flat=True)
        n = len(bottom)
        s.patch(rows[1], [(i, i + 1, n - 2 - i, n - 1 - i) for i in range(n // 2 - 1)], "groove", flat=True)

    # the back
    cut_back = resample(np.array([K[-1], K[0]]), 8)[1:-1]
    outline = np.vstack([K, cut_back])
    gt, gv = np.meshgrid(np.arange(heel_t + 4, toe_t, 4.5), np.arange(low + 2, ht, 1.8 if wedge else 4.0))
    extra = np.column_stack([gt.ravel(), gv.ravel()])
    # keep the filler points off the edge so there are no needle triangles
    extra = np.array([p for p in extra if gap_to(outline, p) > 1.4])
    ridge, holes = [], []
    if wedge:
        # rows of points that follow the step, so it comes out as one clean line across the back
        extra = []
        # three small drilled weights in the thick part
        for k in range(3):
            t = heel_t + 39 + k * 8.5
            top = hh + (t - heel_t) * slope
            a = np.arange(20) * 2 * np.pi / 20
            spot = np.array([t, low_at(t) + 6.2 + rise(t) * 0.45 * (top - low_at(t))])
            dot = lambda r: spot + r * np.column_stack([np.cos(a), np.sin(a)])
            holes.append(dot(2.3))
            rows = []
            for r, d in ((2.3, 0), (2.1, 0.2), (2.05, 0.9)):
                p = dot(r)
                rows.append(place(p[:, 0], p[:, 1], depth(p[:, 0], p[:, 1]) - d) - drop)
            s.grid(rows, lambda i, j: "satin" if i < 1 else "groove", closed=True)
            s.cap(rows[-1], "accent")
        for q in (0.06, STEP[0], STEP[0] + 0.035, STEP[0] + 0.07, STEP[0] + 0.105, STEP[1], 0.55, 0.72, 0.86):
            ts = np.arange(heel_t + 2.5, toe_t, 2.5)
            top = hh + np.minimum(ts - heel_t, spec["blade"] - 12) * slope
            row = np.column_stack([ts, low_at(ts) + (q + (rise(ts) if q > 0.1 else 0)) * (top - low_at(ts))])
            row = np.array([p for p in row if gap_to(outline, p) > 0.8 and inside(outline, p[None])[0] and min(gap_to(h, p) for h in holes) > 0.7 and not any(inside(h, p[None])[0] for h in holes)])
            ridge += [(a, b) for a, b in zip(row[:-1], row[1:]) if b[0] - a[0] < 2.6]
    if not wedge:
        # pocket: a rounded four sided hole with a soft lip, sloped walls and a floor just behind the face
        floor = 3.0
        t0, t1 = heel_t + 7, toe_t - 7.5
        top_at = lambda t: hh + (t - heel_t) * slope * 0.985
        corners = [(t0, low + 5.0), (t1, low + 6.5), (t1 - 1.0, min(top_at(t1), ht) - 7.0), (t0, top_at(t0) - 5.6)]
        # needs some height at the heel or the pocket folds over itself on short faces
        corners[3] = (t0, max(corners[3][1], corners[0][1] + 7))
        radii = [3.2, 7.5, 7.0, 3.0]
        ring = lambda i: rounded_poly(corners, radii, 7, i, 6)
        hole = ring(0)
        holes = [hole]
        extra = np.array([p for p in extra if gap_to(hole, p) > 1.2])
        d0 = depth(hole[:, 0], hole[:, 1])
        rows = []
        for inset, frac in ((0, 0), (0.25, 0.03), (0.55, 0.12), (1.3, 0.80), (1.7, 0.94), (2.4, 1.0)):
            r = ring(inset)
            rows.append(place(r[:, 0], r[:, 1], d0 + (floor - d0) * frac) - drop)
        s.grid(rows, lambda i, j: "satin" if i < 3 else "dark", closed=True)
        # a dark plate sits on the pocket floor
        plate = []
        for inset, d in ((2.4, floor), (4.0, floor), (4.15, floor + 0.55), (4.5, floor + 0.8)):
            r = ring(inset)
            plate.append(place(r[:, 0], r[:, 1], d) - drop)
        s.grid(plate, lambda i, j: "dark" if i < 1 else "black", closed=True)
        r = ring(4.5)
        fv, ff = fill(r)
        s.patch(place(fv[:, 0], fv[:, 1], floor + 0.8) - drop, ff, "black", normals=np.tile(-normal, (len(fv), 1)))
    pv, pf = fill(outline, holes, extra, ridge)
    s.patch(place(pv[:, 0], pv[:, 1], depth(pv[:, 0], pv[:, 1])) - drop, pf, "satin", normals=depth_normal(pv[:, 0], pv[:, 1]))

    # the neck: slide the cut end of the blade along a curved path and morph it into a round hosel on the way
    ring0 = np.vstack([place(cut_front[:, 0], cut_front[:, 1], 0) - drop, strip[0],
                       (place(cut_back[:, 0], cut_back[:, 1], depth(cut_back[:, 0], cut_back[:, 1])) - drop)[::-1],
                       strip[-1][::-1]])
    mid = (ring0.max(axis=0) + ring0.min(axis=0)) / 2
    lie = math.radians(spec["lie"])
    # path is a simple bend, then straight up the shaft line. the shaft spot follows from the bend
    bend = 18.0
    foot = np.array([0.0, heel_t - bend * math.tan(lie / 2) + mid[2] / math.tan(lie), 0.0])
    base, up = frame(spec["lie"], foot)
    shape = ring0[:, [0, 2]] - mid[[0, 2]]
    ang = np.unwrap(np.arctan2(shape[:, 1], shape[:, 0]))
    even = ang[0] + np.sign(ang[-1] - ang[0]) * np.arange(len(ang)) * 2 * np.pi / len(ang)
    # spread the points round the hosel evenly, or it ends up with flat spots
    ang = 0.3 * ang + 0.7 * even
    round_shape = HOSEL_RADIUS * np.column_stack([np.cos(ang), np.sin(ang)])
    side_dir = np.array([0, up[2], -up[1]])
    arc = bend * lie
    reach = arc + (17 if not wedge else 25)
    rows = []
    for d in np.linspace(0, reach, 20):
        a = min(d / bend, lie)
        # where the middle of the neck is, and which way is "toward the blade" there
        spot = np.array([0, heel_t - bend * math.sin(a), mid[2] + bend * (1 - math.cos(a))]) + up * max(d - arc, 0)
        b_dir = np.array([0, math.sin(a), math.cos(a)])
        m = smoothstep(0, 1, d / reach)
        flat = shape * (1 - m) + round_shape * m
        # never let the neck get slimmer than the hosel it's turning into, or it looks pinched
        far = np.linalg.norm(flat, axis=1)
        least = HOSEL_RADIUS * smoothstep(0, 0.6, d / reach)
        full = (far ** 5 + least ** 5) ** 0.2
        flat = flat * ((full * (1 - m) + far * m) / far)[:, None]
        rows.append(spot + np.array([mid[0] * (1 - m), 0, 0]) + np.outer(flat[:, 0], [1, 0, 0]) + np.outer(flat[:, 1], b_dir))
    top = 64.0 if not wedge else 68.0
    for d, r in ((top - 0.8, HOSEL_RADIUS), (top - 0.2, HOSEL_RADIUS - 0.25), (top, HOSEL_RADIUS - 0.8)):
        rows.append(base + up * d + r * (np.outer(np.cos(ang), [1, 0, 0]) + np.outer(np.sin(ang), side_dir)))
    s.grid(rows, "satin", closed=True)
    s.cap(rows[-1], "satin")
    parts = [s.build("head", mats, coll)]

    tip = 0.370 * INCH / 2
    parts.append(add_ferrule(mats, coll, spec["lie"], foot, top, HOSEL_RADIUS, tip))
    parts += add_shaft(mats, coll, spec["lie"], foot, spec["length"] * INCH, top + 10, spec["shaft"], tip)
    sweet = place(0.0, 19.0, 0)[0] - drop
    return parts, foot, sweet
