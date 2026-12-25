# turns a carved block into a light mesh with its fine detail baked into pictures, and writes it as a .glb
import io
import json
import struct

import fast_simplification
import numpy as np
from PIL import Image
from scipy import ndimage, sparse
from scipy.sparse.csgraph import connected_components
from skimage import measure

AXES = [(1, 2), (0, 2), (0, 1)]


def surface(block, field, count):
    # the skin of the solid, thinned out to about `count` triangles
    v, f, _, _ = measure.marching_cubes(field, 0.0)
    v, f = v.astype(np.float32), f.astype(np.int32)
    # gentle first, then harder until it's light enough. going hard right away leaves long splinters
    for push in (2, 3, 4, 5, 7):
        if len(f) > count * 1.02:
            v, f = fast_simplification.simplify(v, f, target_count=count, agg=push)
    v = v * block.step + block.low
    v, f = v.astype(np.float32), f.astype(np.int64)
    a, b, c = v[f[:, 0]], v[f[:, 1]], v[f[:, 2]]
    keep = np.linalg.norm(np.cross(b - a, c - a), axis=1) > 1e-7
    return v.astype(np.float32), f[keep]


class Slopes:
    # which way the surface faces anywhere near it
    def __init__(self, block, field):
        self.block, self.field = block, ndimage.gaussian_filter(field, 0.6)
        self.g = [np.gradient(self.field, block.step, axis=k).astype(np.float32) for k in range(3)]

    def __call__(self, p):
        n = np.stack([self.block.read(g, p) for g in self.g], axis=1)
        return n, np.linalg.norm(n, axis=1, keepdims=True)

    # slides a spot onto the real surface
    def settle(self, p, field):
        for _ in range(3):
            n, l = self(p)
            p = p - (n / np.maximum(l, 0.2) ** 2) * np.clip(self.block.read(field, p), -0.4, 0.4)[:, None]
        return p


# how much light gets to each spot: looks how full the space is just outside it, near and further away
def shade(block, field, p, n):
    full = ndimage.zoom(np.clip(0.5 - field / block.step, 0, 1), 0.5, order=1)
    open_ = np.ones(len(p), np.float32)
    for far, weight in ((1.0, 0.8), (2.4, 0.9), (5.5, 0.8), (11.0, 0.5)):
        blur = ndimage.gaussian_filter(full, far * 0.6 / (block.step * 2), mode="constant")
        at = ((p + n * far - block.low) / block.step).T * ((np.array(full.shape) - 1) / (np.array(block.shape) - 1))[:, None]
        # an open flat surface still sees a bit of itself, that part doesn't count
        open_ *= 1 - weight * np.clip(ndimage.map_coordinates(blur, at, order=1, mode="constant") - 0.05, 0, 1)
    return np.clip(open_, 0, 1)


def charts(v, f, n, front):
    # every triangle goes to the side it faces most. front says how much each axis is favored
    fn = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
    fn /= np.maximum(np.linalg.norm(fn, axis=1, keepdims=True), 1e-12)
    score = np.concatenate([fn * front, -fn * front], axis=1)
    return score.argmax(axis=1)


def islands(f, side, corners):
    # two layers can face the same way, like a wall behind a slot, and then they'd land on the same spot of the picture.
    # so every connected patch of a side gets its own box. crumbs join the side their neighbours are on first
    def split():
        ids = np.zeros(len(f), int)
        base = 0
        for s in range(6):
            mine = np.flatnonzero(side == s)
            if not len(mine):
                continue
            t = f[mine]
            link = sparse.coo_matrix((np.ones(len(t) * 2), (np.concatenate([t[:, 0], t[:, 0]]), np.concatenate([t[:, 1], t[:, 2]]))), shape=(corners, corners))
            _, label = connected_components(link, directed=False)
            _, name = np.unique(label[t[:, 0]], return_inverse=True)
            ids[mine] = name + base
            base += name.max() + 1
        return ids
    for _ in range(6):
        ids = split()
        small = np.bincount(ids)[ids] < 24
        if not small.any():
            break
        votes = np.zeros((corners, 6))
        for k in range(3):
            np.add.at(votes, (f[~small][:, k], side[~small]), 1)
        near = votes[f[small]].sum(axis=1)
        side[small] = np.where(near.max(axis=1) > 0, near.argmax(axis=1), side[small])
    ids = split()
    return ids, [int(side[np.argmax(ids == i)]) for i in range(ids.max() + 1)]


def pack(boxes, size, gap):
    # shelves: tall ones first, the biggest scale that still fits
    order = sorted(range(len(boxes)), key=lambda i: -boxes[i][1])
    low, high = 0.5, 200.0
    best = None
    for _ in range(40):
        k = (low + high) / 2
        x = y = tall = 0
        spots, ok = {}, True
        for i in order:
            w, h = (int(np.ceil(d * k)) + 2 * gap for d in boxes[i])
            if x + w > size:
                x, y, tall = 0, y + tall, 0
            if w > size or y + h > size:
                ok = False
                break
            spots[i] = (x + gap, y + gap)
            x, tall = x + w, max(tall, h)
        if ok:
            low, best = k, (k, spots)
        else:
            high = k
    return best


def bake(block, field, look, count=26000, size=2048, front=(1, 1, 1), weights=None):
    # look(p, n, side) gives the paint at each spot: color, metal, rough, coat and height in millimetres
    v, f = surface(block, field, count)
    slopes = Slopes(block, field)
    v = slopes.settle(v, field)
    n, l = slopes(v)
    n = n / np.maximum(l, 1e-6)
    side = charts(v, f, n, np.asarray(front, float))
    patch, used = islands(f, side, len(v))
    boxes, lows = [], []
    for i, s in enumerate(used):
        at = v[f[patch == i].ravel()][:, AXES[s % 3]]
        lows.append(at.min(axis=0))
        boxes.append(at.max(axis=0) - at.min(axis=0))
    big = [weights.get(s, 1) if weights else 1 for s in used]
    k, spots = pack([b * g for b, g in zip(boxes, big)], size, 5)
    pos, nor, tan, uv, tri = [], [], [], [], []
    where, facing, across, upward = (np.zeros((size, size, 3), np.float32) for _ in range(4))
    whose = np.full((size, size), -1, np.int32)
    base = 0
    for i, s in enumerate(used):
        mine = f[patch == i]
        ids, back = np.unique(mine, return_inverse=True)
        back = back.reshape(-1, 3)
        ax = AXES[s % 3]
        t = (v[ids][:, ax] - lows[i]) * k * big[i] + np.array(spots[i])
        pos.append(v[ids]); nor.append(n[ids]); uv.append(t / size); tri.append(back + base)
        base += len(ids)
        # every corner keeps which way its picture runs, so the page doesn't have to work it out
        N = n[ids]
        T = np.eye(3)[ax[0]] - N * N[:, ax[0]][:, None]
        T /= np.maximum(np.linalg.norm(T, axis=1, keepdims=True), 1e-6)
        B = np.cross(N, T)
        hand = np.where(B[:, ax[1]] < 0, -1.0, 1.0)
        # one hand for the whole side, it only depends on which way that side faces
        hand[:] = 1.0 if hand.mean() >= 0 else -1.0
        tan.append(np.column_stack([T, hand]))
        raster(t, back, whose, i, [(where, v[ids]), (facing, N), (across, T), (upward, B * hand[:, None])])
    pos, nor, tan, uv, tri = (np.vstack(a) for a in (pos, nor, tan, uv, tri))
    on = whose >= 0
    p = slopes.settle(where[on], field)
    true, l = slopes(p)
    true = true / np.maximum(l, 1e-6)
    unit = lambda a: a / np.maximum(np.linalg.norm(a, axis=1, keepdims=True), 1e-6)
    low, ta, tb = unit(facing[on]), unit(across[on]), unit(upward[on])
    paint = look(p, true, np.array(used)[whose[on]])
    dark = shade(block, field, p, true)

    # engraving and grain tilt the surface: the slope of the height picture along the chart's two directions
    high = np.zeros((size, size), np.float32)
    high[on] = paint["height"]
    near = ndimage.distance_transform_edt(~on, return_distances=False, return_indices=True)
    high = high[near[0], near[1]]
    normal = np.zeros((on.sum(), 3), np.float32)
    ga, gb = np.gradient(high)
    ga, gb = ga[on], gb[on]
    for i, s in enumerate(used):
        me = whose[on] == i
        if not me.any():
            continue
        scale = k * big[i]
        a, b = np.eye(3)[AXES[s % 3][0]], np.eye(3)[AXES[s % 3][1]]
        T3 = true[me]
        # a picture seen nearly edge on squeezes its bumps together, so they fade out there
        calm = np.clip((np.abs(T3[:, s % 3]) - 0.45) / 0.3, 0, 1)[:, None]
        want = T3 - calm * ga[me][:, None] * scale * (a - T3 * (T3 @ a)[:, None]) - calm * gb[me][:, None] * scale * (b - T3 * (T3 @ b)[:, None])
        m = np.stack([ta[me], tb[me], low[me]], axis=2)
        got = np.linalg.solve(m + np.eye(3) * 1e-7, want[..., None])[..., 0]
        normal[me] = got / np.maximum(np.linalg.norm(got, axis=1, keepdims=True), 1e-9)

    def spread(values):
        # paints a bit past the edges, so no seam shows when the picture shrinks
        full = np.zeros((size, size, values.shape[1] if values.ndim > 1 else 1), np.float32)
        full[on] = values if values.ndim > 1 else values[:, None]
        return full[near[0], near[1]]

    srgb = lambda c: np.where(c <= 0.0031308, c * 12.92, 1.055 * np.maximum(c, 1e-9) ** (1 / 2.4) - 0.055)
    pictures = {
        "color": spread(srgb(np.clip(paint["color"], 0, 1))),
        "orm": spread(np.column_stack([dark, np.clip(paint["rough"], 0.04, 1), np.clip(paint["metal"], 0, 1)])),
        "normal": spread(normal * 0.5 + 0.5),
    }
    if paint["coat"].max() > 0:
        pictures["coat"] = np.repeat(spread(paint["coat"]), 3, axis=2)[::2, ::2]
    print(f"{len(tri)} triangles, {len(used)} patches, {k:.1f} dots a mm")
    return {"pos": pos, "nor": nor, "tan": tan, "uv": uv, "tri": tri, "pictures": pictures}


def raster(t, tri, whose, s, layers):
    # fills the picture with where on the part each dot is
    size = whose.shape[0]
    for a, b, c in tri:
        pa, pb, pc = t[a], t[b], t[c]
        lo = np.maximum(np.floor(np.minimum(np.minimum(pa, pb), pc) - 1).astype(int), 0)
        hi = np.minimum(np.ceil(np.maximum(np.maximum(pa, pb), pc) + 1).astype(int), size - 1)
        area = (pb[0] - pa[0]) * (pc[1] - pa[1]) - (pb[1] - pa[1]) * (pc[0] - pa[0])
        if abs(area) < 1e-9 or (hi < lo).any():
            continue
        x = np.arange(lo[0], hi[0] + 1)[:, None] + 0.5
        y = np.arange(lo[1], hi[1] + 1)[None, :] + 0.5
        w1 = ((x - pa[0]) * (pc[1] - pa[1]) - (y - pa[1]) * (pc[0] - pa[0])) / area
        w2 = ((pb[0] - pa[0]) * (y - pa[1]) - (pb[1] - pa[1]) * (x - pa[0])) / area
        w0 = 1 - w1 - w2
        hit = (w0 > -0.02) & (w1 > -0.02) & (w2 > -0.02)
        if not hit.any():
            continue
        w = np.stack([w0[hit], w1[hit], w2[hit]], axis=1)
        i, j = np.nonzero(hit)
        i, j = i + lo[0], j + lo[1]
        whose[i, j] = s
        for layer, values in layers:
            layer[i, j] = w @ values[[a, b, c]]


def picture(a, quality, exact=False):
    # first axis is across and second is up, a picture file wants rows from the top. the page doesn't flip these, so row 0 is v = 0
    im = Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8).transpose(1, 0, 2))
    out = io.BytesIO()
    # exact keeps every dot as it is. squashed slopes show up as stair steps on gloss paint
    im.save(out, "WEBP", quality=quality, method=6, lossless=exact)
    return out.getvalue()


def save(path, parts, move, extra=None):
    # one file with every part. move turns millimetres in the carving into metres on the page, a 3x3 and an offset
    blob, views, accessors, images, textures, materials, meshes, nodes = bytearray(), [], [], [], [], [], [], []
    turn, shift = move

    def view(data, target=None):
        while len(blob) % 4:
            blob.append(0)
        views.append({"buffer": 0, "byteOffset": len(blob), "byteLength": len(data), **({"target": target} if target else {})})
        blob.extend(data)
        return len(views) - 1

    def tex(data):
        images.append({"bufferView": view(data), "mimeType": "image/webp"})
        textures.append({"sampler": 0, "extensions": {"EXT_texture_webp": {"source": len(images) - 1}}})
        return {"index": len(textures) - 1}

    for name, part in parts.items():
        p = part["pos"] @ turn.T + shift
        n = part["nor"] @ turn.T
        n /= np.linalg.norm(n, axis=1, keepdims=True)
        mid, half = (p.max(axis=0) + p.min(axis=0)) / 2, np.abs(p - (p.max(axis=0) + p.min(axis=0)) / 2).max()
        q = np.round((p - mid) / half * 32767).astype(np.int16)
        def accessor(data, count, kind, comp, norm=False, stride=None, **more):
            i = view(data, more.pop("target", 34962))
            if stride:
                views[i]["byteStride"] = stride
            accessors.append({"bufferView": i, "componentType": comp, "count": count, "type": kind, **({"normalized": True} if norm else {}), **more})
            return len(accessors) - 1
        pad = lambda a: np.column_stack([a, np.zeros(len(a), a.dtype)])
        at = {
            "POSITION": accessor(pad(q).tobytes(), len(q), "VEC3", 5122, True, 8, min=q.min(axis=0).tolist(), max=q.max(axis=0).tolist()),
            "NORMAL": accessor(pad(np.round(n * 32767).astype(np.int16)).tobytes(), len(q), "VEC3", 5122, True, 8),
        }
        pics = part.get("pictures")
        mat = {"name": name, "pbrMetallicRoughness": {}}
        if pics:
            at["TEXCOORD_0"] = accessor(np.round(np.clip(part["uv"], 0, 1) * 65535).astype(np.uint16).tobytes(), len(q), "VEC2", 5123, True, 4)
            t = part["tan"]
            sign = np.sign(np.linalg.det(turn))
            q4 = np.column_stack([t[:, :3] @ turn.T / np.linalg.norm(turn[0]), t[:, 3] * sign])
            at["TANGENT"] = accessor(np.round(q4 * 32767).astype(np.int16).tobytes(), len(q), "VEC4", 5122, True, 8)
            orm = tex(picture(pics["orm"], 82))
            mat["pbrMetallicRoughness"] = {"baseColorTexture": tex(picture(pics["color"], 86)), "metallicRoughnessTexture": orm}
            mat["occlusionTexture"] = orm
            gloss = pics["orm"][..., 1].min() < 0.135
            mat["normalTexture"] = tex(picture(pics["normal"], 90 if gloss else 96, exact=bool(gloss)))
            if "coat" in pics:
                mat["extensions"] = {"KHR_materials_clearcoat": {"clearcoatFactor": 1, "clearcoatRoughnessFactor": 0.05, "clearcoatTexture": tex(picture(pics["coat"], 75))}}
        idx = part["tri"].astype(np.uint16 if len(q) < 65536 else np.uint32)
        if np.linalg.det(turn) < 0:
            idx = idx[:, ::-1]
        materials.append(mat)
        meshes.append({"name": name, "primitives": [{"attributes": at, "indices": accessor(idx.tobytes(), idx.size, "SCALAR", 5123 if idx.dtype == np.uint16 else 5125, target=34963), "material": len(materials) - 1}]})
        nodes.append({"name": name, "mesh": len(meshes) - 1, "translation": [float(c) for c in mid], "scale": [float(half)] * 3})
    doc = {"asset": {"version": "2.0"}, "scene": 0, "scenes": [{"nodes": list(range(len(nodes)))}], "nodes": nodes, "meshes": meshes, "materials": materials,
           "accessors": accessors, "bufferViews": views, "buffers": [{"byteLength": len(blob)}], "images": images, "textures": textures,
           "samplers": [{"magFilter": 9729, "minFilter": 9987, "wrapS": 33071, "wrapT": 33071}],
           "extensionsUsed": ["KHR_mesh_quantization", "EXT_texture_webp", "KHR_materials_clearcoat"], "extensionsRequired": ["KHR_mesh_quantization", "EXT_texture_webp"]}
    if extra:
        doc["asset"]["extras"] = extra
    text = json.dumps(doc, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    blob.extend(b"\0" * (-len(blob) % 4))
    with open(path, "wb") as out:
        out.write(struct.pack("<4sII", b"glTF", 2, 28 + len(text) + len(blob)))
        out.write(struct.pack("<I4s", len(text), b"JSON") + text + struct.pack("<I4s", len(blob), b"BIN\0") + blob)
    return 28 + len(text) + len(blob)
