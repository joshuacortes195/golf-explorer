# opens every exported .glb and measures it, so a bad model can't sneak onto the website
# it reads the raw file itself and doesn't trust anything the build script said
#   ~/Applications/Blender.app/Contents/MacOS/Blender --background --python-exit-code 1 --python check.py
import json
import math
import os
import pwd
import re
import struct
import sys

import numpy as np
import zstandard

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.dont_write_bytecode = True
from golf.specs import BALL_RADIUS, CLUBS, FLAG_HEIGHT, HOLE_DEPTH, HOLE_WIDTH, INCH, TEE_ABOVE_GROUND, TEE_LENGTH

WEB = os.path.join(HERE, "..", "web", "public", "models")
KINDS = {5121: np.uint8, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
WIDTH = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}


def read_glb(path):
    # splits the file into its json part and its raw numbers part
    raw = open(path, "rb").read()
    magic, version, size = struct.unpack("<4sII", raw[:12])
    assert magic == b"glTF" and version == 2 and size == len(raw), "not a healthy glb"
    n = struct.unpack("<I", raw[12:16])[0]
    return json.loads(raw[20:20 + n]), raw[20 + n + 8:]


def numbers(doc, blob, index):
    # pulls one list of numbers out of the file
    a = doc["accessors"][index]
    v = doc["bufferViews"][a["bufferView"]]
    start = v.get("byteOffset", 0) + a.get("byteOffset", 0)
    w = WIDTH[a["type"]]
    assert "byteStride" not in v
    return np.frombuffer(blob, KINDS[a["componentType"]], a["count"] * w, start).reshape(-1, w)


def personal(path):
    # looks for a home folder or the mac's username inside a file. blend files get unpacked first
    raw = open(path, "rb").read()
    if raw[:4] == b"\x28\xb5\x2f\xfd":
        raw = zstandard.ZstdDecompressor().stream_reader(raw, read_across_frames=True).read()
    if path.endswith(".blend") and not raw.startswith(b"BLENDER"):
        return ["couldn't be unpacked, so it wasn't searched"]
    me = pwd.getpwuid(os.getuid())
    clues = {re.escape(me.pw_name.encode()): "the username", re.escape(me.pw_dir.encode()): "the home folder",
             rb"/(Users|home)/": "a home folder path", rb":/usr/s?bin|/s?bin:/": "terminal settings"}
    return [f"has {what} in it" for clue, what in clues.items() if re.search(clue, raw, re.I)]


def check(name, info):
    path = os.path.join(WEB, info["file"])
    doc, blob = read_glb(path)
    bad = []

    def need(ok, text):
        if not ok:
            bad.append(text)

    need(not doc.get("extensionsRequired"), "needs a special decoder")
    allP, tris, hits, groove = [], 0, [], []
    head_volume = 0
    for node in doc["nodes"]:
        if "mesh" not in node:
            continue
        need(not any(k in node for k in ("translation", "rotation", "scale", "matrix")), f"{node['name']} isn't sitting at zero")
        P, F = [], []
        base = 0
        for prim in doc["meshes"][node["mesh"]]["primitives"]:
            at = prim["attributes"]
            p, n = numbers(doc, blob, at["POSITION"]).astype(float), numbers(doc, blob, at["NORMAL"]).astype(float)
            f = numbers(doc, blob, prim["indices"]).reshape(-1, 3).astype(int)
            # materials all there, and textured ones have coordinates to use
            need("material" in prim, f"{node['name']} has no material")
            mat = doc["materials"][prim["material"]]
            pbr = mat.get("pbrMetallicRoughness", {})
            for tex in (pbr.get("baseColorTexture"), mat.get("normalTexture")):
                if tex:
                    img = doc["images"][doc["textures"][tex["index"]]["source"]]
                    need("bufferView" in img, "texture isn't packed inside")
                    need("TEXCOORD_0" in at, f"{mat['name']} has a texture but no coordinates")
            # normals: the right length and pointing the same way as the surface
            need(np.allclose(np.linalg.norm(n, axis=1), 1, atol=0.01), f"{node['name']} has bad normals")
            cross = np.cross(p[f[:, 1]] - p[f[:, 0]], p[f[:, 2]] - p[f[:, 0]])
            area = np.linalg.norm(cross, axis=1)
            fn = cross / np.maximum(area, 1e-20)[:, None]
            agree = np.einsum("ij,ikj->ik", fn, n[f]).min(axis=1)
            need((agree[area > 2e-9] > 0).all(), f"{node['name']}: {(agree[area > 2e-9] <= 0).sum()} normals face the wrong way")
            if mat["name"] in ("blasted steel", "brushed titanium", "milled face"):
                hits.append((p[f].mean(axis=1), fn, area))
            if mat["name"] in ("groove", "milled face") and node["name"] in ("head", "face"):
                groove.append(p[f])
            P.append(p)
            F.append(f + base)
            base += len(p)
            tris += len(f)
        P, F = np.vstack(P), np.vstack(F)
        allP.append(P)
        # watertight: weld matching points, then every edge must be used once in each direction
        _, weld = np.unique(np.round(P / 2e-6).astype(np.int64), axis=0, return_inverse=True)
        W = weld.reshape(-1)[F]
        W = W[(W[:, 0] != W[:, 1]) & (W[:, 1] != W[:, 2]) & (W[:, 0] != W[:, 2])]
        e = np.vstack([W[:, [0, 1]], W[:, [1, 2]], W[:, [2, 0]]])
        one = set(map(tuple, e.tolist()))
        open_edges = sum((b, a) not in one for a, b in one) + len(e) - len(one)
        need(open_edges == 0, f"{node['name']} has {open_edges} open edges")
        vol = np.einsum("ij,ij->i", P[F[:, 0]], np.cross(P[F[:, 1]], P[F[:, 2]])).sum() / 6
        need(vol > 0, f"{node['name']} is inside out")
        if node["name"] == "head":
            head_volume = vol * 1e6
    V = np.vstack(allP)
    lo, hi = V.min(axis=0), V.max(axis=0)
    size = os.path.getsize(path)
    need(tris == info["triangles"], f"models.json says {info['triangles']} triangles")
    out = dict(name=name, size=(hi - lo).round(4).tolist(), tris=tris, kb=round(size / 1024), cc=round(head_volume))

    if name in CLUBS:
        s = CLUBS[name]
        need(tris < 15000, "over 15k triangles")
        need(size < 400 * 1024, "over 400 KB")
        # grip end at zero with the shaft on the -y line
        need(abs(hi[1]) < 2e-4, f"top of the grip is at y={hi[1]:.4f}")
        top = V[V[:, 1] > -0.2]
        need(np.abs(top[:, [0, 2]].mean(axis=0)).max() < 1e-3 and np.abs(top[:, [0, 2]]).max() < 0.016, "grip isn't on the y axis")
        # lie from the direction the grooves run, compared to the shaft
        tri = np.vstack(groove)
        if s["kind"] == "putter":
            q = tri.reshape(-1, 3)
            line = np.linalg.svd(q - q.mean(axis=0), full_matrices=False)[2][0]
        else:
            ed = np.vstack([tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 1], tri[:, 0] - tri[:, 2]])
            ed = ed[np.linalg.norm(ed, axis=1) > 0.0015]
            line = (ed * np.sign(ed[:, 2:3])).sum(axis=0)
        line = line / np.linalg.norm(line) * np.sign(line[2])
        lie = math.degrees(math.acos(-line[1]))
        need(line[2] > 0.5, "toe should point to +z")
        # the ground is square to that line and to the target line, so work out which way is up at address
        up = np.cross(line, [1.0, 0, 0])
        up /= np.linalg.norm(up)
        up *= np.sign(up[1])
        # length along the shaft down to where it meets the ground
        length = -(V @ up).min() / up[1]
        # loft from the way the face points around its middle
        mid, fn, area = (np.concatenate(c) for c in zip(*hits))
        c = np.array(info["faceCenter"])
        reach = 0.04 if s["kind"] == "putter" else 0.008
        near = (np.linalg.norm(mid - c, axis=1) < reach) & (fn[:, 0] > 0.4)
        n = (fn[near] * area[near][:, None]).sum(axis=0)
        n /= np.linalg.norm(n)
        loft = math.degrees(math.asin(n @ up))
        need(n[0] > 0.5, "face should point to +x")
        need(abs(n @ line) < 0.02, "face is open or closed")
        need(abs(loft - s["loft"]) < 0.5, f"loft is {loft:.2f}, wanted {s['loft']}")
        need(abs(lie - s["lie"]) < 0.5, f"lie is {lie:.2f}, wanted {s['lie']}")
        need(abs(length - s["length"] * INCH / 1000) < 0.002, f"length is {length:.4f}")
        out.update(loft=round(loft, 2), lie=round(lie, 2), length=round(length, 4))
        if name == "driver":
            need(head_volume <= 470, f"head is {head_volume:.0f} cc, the limit is 460 plus 10")
    elif name.startswith("ball"):
        r = np.linalg.norm(V, axis=1)
        need(abs(r.max() * 1000 - BALL_RADIUS) < 0.01, f"radius is {r.max() * 1000:.3f}")
        need(r.max() * 2000 >= 42.67, "ball is smaller than the rules allow")
        need(np.abs((hi + lo) / 2).max() < 1e-4, "ball isn't centred")
        need(tris < (3000 if name == "ball" else 40000), "too many triangles")
        out.update(length=round(r.max() * 2, 5))
    elif name == "tee":
        need(abs(hi[1] * 1000 - TEE_ABOVE_GROUND) < 0.1 and abs((hi[1] - lo[1]) * 1000 - TEE_LENGTH) < 0.1, "tee is the wrong size")
        out.update(length=round(hi[1] - lo[1], 4))
    elif name == "cup":
        need(abs(hi[1]) < 1e-4, "top of the cup isn't at the grass")
        inside_wall = V[np.hypot(V[:, 0], V[:, 2]) > HOLE_WIDTH / 2000 - 0.0005]
        need(abs(np.hypot(inside_wall[:, 0], inside_wall[:, 2]).min() * 1000 - HOLE_WIDTH / 2) < 0.5, "hole is the wrong width")
        need(abs(lo[1] * 1000 + HOLE_DEPTH + 3) < 0.1, "cup is the wrong depth")
        out.update(length=round(hi[1] - lo[1], 4))
    elif name == "flag":
        need(abs(lo[1] * 1000 + HOLE_DEPTH) < 0.1 and abs((hi[1] - lo[1]) * 1000 - FLAG_HEIGHT) < 0.1, "flag is the wrong size")
        out.update(length=round(hi[1] - lo[1], 4))
    return out, bad


listing = json.load(open(os.path.join(WEB, "models.json")))
wanted = {*CLUBS, "ball", "tee", "flag", "cup"}
missing = wanted - {m["name"] for m in listing}
fails = len(missing)
measured = {}
print("CHECK missing:", missing or "none")
print(f"CHECK {'model':10}{'x, y, z size (m)':28}{'length':>8}{'loft':>7}{'lie':>7}{'tris':>7}{'KB':>5}{'head cc':>8}")
for m in listing:
    row, bad = check(m["name"], m)
    measured[m["name"]] = row
    print(f"CHECK {row['name']:10}{str(row['size']):28}{row.get('length', '-'):>8}{row.get('loft', '-'):>7}{row.get('lie', '-'):>7}"
          f"{row['tris']:>7}{row['kb']:>5}{row['cc'] or '-':>8}  {'ok' if not bad else 'FAIL ' + '; '.join(bad)}")
    fails += len(bad)
# the set has to run in order: every club has more loft and less length than the one before it
order = ["iron3", "iron4", "iron5", "iron6", "iron7", "iron8", "iron9", "wedgePW", "wedge56"]
for a, b in zip(order, order[1:]):
    if a in measured and b in measured:
        if measured[b]["loft"] <= measured[a]["loft"] or measured[b]["length"] >= measured[a]["length"]:
            print(f"CHECK FAIL {b} should have more loft and less length than {a}")
            fails += 1
print("CHECK order from 3 iron to wedge looked at")

# nothing personal inside any file, packed or not
blends = os.path.join(HERE, "blend")
files = [os.path.join(blends, f) for f in sorted(os.listdir(blends))] + [os.path.join(WEB, f) for f in sorted(os.listdir(WEB))]
for path in files:
    for problem in personal(path):
        print("CHECK FAIL", os.path.basename(path), problem)
        fails += 1
print(f"CHECK searched {len(files)} files for personal details")
missing_blend = {m["name"] for m in listing} - {f[:-6] for f in os.listdir(blends) if f.endswith(".blend")}
if missing_blend:
    print("CHECK FAIL no blend file for", missing_blend)
    fails += 1
print("CHECK", "all good" if not fails else f"{fails} problems")
if fails:
    raise SystemExit(1)
