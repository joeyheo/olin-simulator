# /// script
# requires-python = "==3.13.*"
# dependencies = ["bpy==5.3.1", "xatlas==0.0.11", "numpy>=2.2", "pillow>=11"]
# ///
"""Bake soft shading for the Olin buildings with Blender (Cycles on the CPU, no window).

The game draws its buildings from code and lights them with a sun (which has a real-time shadow) and a
sky fill light (which has none, so shaded walls look flat). This script works out, for every bit of every
Olin building, how much of that fill light can reach it, and saves the answer as the two files the game
loads from public/baked/:

    olin-ao.<fingerprint>.webp   one greyscale image for all six buildings (white = open, dark = boxed in)
    olin-ao.json                 where each building's vertices sit in that image, plus a fingerprint of
                                 each building's geometry

Run it again whenever a building's code changes. Until then the game notices that the fingerprint no
longer matches and shows that one building without baked shading (see src/scene/bakedShading.ts).

How to run it
    1. npm run dev, then open http://127.0.0.1:5173/?bake=dump in a browser.
       The game downloads olin-bake-dump.json: the buildings exactly as it builds them, and what stands
       around them (src/scene/bakeDump.ts).
    2. npm run shading:bake -- path/to/olin-bake-dump.json
       (that is `uv run scripts/bake_shading.py ...`; uv fetches Python 3.13 and the packages named at the
       top of this file on first use, about 1 GB. Without uv: install them into a Python 3.13 yourself and
       run the file with it.) About ten minutes on two cores.
    3. Reload the game, look, and commit public/baked/.

What it does
    1. A quick first bake finds the triangles nobody can ever see (sealed inside a building, or pressed
       against another surface). They get no room in the image.
    2. xatlas cuts the rest into flat charts and packs them as large as fits. Big level surfaces (roofs,
       slabs, soffits) get coarser texels, which leaves more of the image for the walls.
    3. Cycles bakes ambient occlusion at several times the image size, twice: the buildings shade each
       other from up to --reach metres away, the ground only from --ground-reach. The darker of the two
       wins. (In the game the ground is also where the fill light from below comes from, so it should
       ground a wall, not darken a whole storey or the back of an arcade.)
    4. A surface the game draws from both sides is baked from both; the more open side wins.
    5. The result is averaged down using only the sub-texels that are above ground, so the buried part of
       a wall does not smear a dark line along its foot, and empty texels are filled from their
       neighbours, so filtering and mipmaps never pull in black.
"""
import argparse
import base64
import contextlib
import gzip
import hashlib
import io
import json
import os
import sys
import time
from pathlib import Path

import numpy as np

REPO = Path(__file__).resolve().parent.parent
NAME = 'olin-ao'

ap = argparse.ArgumentParser(description='Bake soft shading for the Olin buildings (see the top of this file).')
ap.add_argument('dump', help='olin-bake-dump.json, downloaded from the dev server with ?bake=dump')
ap.add_argument('--out', default=str(REPO / 'public' / 'baked'), help='where the two files for the game go (default: public/baked)')
ap.add_argument('--size', type=int, default=1024, help='width and height of the image in texels')
ap.add_argument('--reach', type=float, default=4.0, help='how far (m) a surface looks for buildings that shade it')
ap.add_argument('--ground-reach', type=float, default=1.2, help='how far (m) it looks for the ground; 0 = the ground counts like everything else')
ap.add_argument('--samples', type=int, default=32, help='Cycles samples per baked sub-texel')
ap.add_argument('--supersample', type=int, default=4, help='bake at this many times the image size, then average down')
ap.add_argument('--padding', type=int, default=1, help='empty texels kept between charts')
ap.add_argument('--level-scale', type=float, default=0.35, help='share of the texel density that big level surfaces get')
ap.add_argument('--level-min', type=float, default=4.0, help='a level triangle larger than this (m2) counts as big')
ap.add_argument('--quality', type=int, default=90, help='WebP quality of the image')
ap.add_argument('--preview', default='', help='also save the image as a PNG here, to look at')
args = ap.parse_args()

DARK = 0.3    # shading given to surfaces that are sealed in, should one ever be seen
t0 = time.time()


def arr(b64, dtype):
    return np.frombuffer(base64.b64decode(b64), dtype=dtype)


@contextlib.contextmanager
def hush():
    """Blender narrates every tile it bakes on stdout; keep this script's own lines readable."""
    sys.stdout.flush()
    saved, null = os.dup(1), os.open(os.devnull, os.O_WRONLY)
    os.dup2(null, 1)
    try:
        yield
    finally:
        os.dup2(saved, 1)
        os.close(saved)
        os.close(null)


# ================================================================ read the dump
dump = json.load(open(args.dump))
assert dump.get('version') == 1 and dump.get('buildings'), 'not an olin-bake-dump.json this script understands'
buildings = []                               # name, signature, ids of its meshes
meshes = []                                  # per mesh: vertex count, index, first triangle, triangle count
TP, TN, T_SEE_THROUGH, T_TWO_SIDED = [], [], [], []   # per triangle: corner positions, corner normals, flags
ground_parts, paving_parts, upright_parts = [], [], []
names = [b['name'] for b in dump['buildings']]
for b in dump['buildings']:
    ids = []
    for m in b['meshes']:
        P = arr(m['position'], np.float32).reshape(-1, 3).astype(np.float64)
        N = arr(m['normal'], np.float32).reshape(-1, 3).astype(np.float64)
        idx = arr(m['index'], np.uint32).reshape(-1, 3) if m['index'] else np.arange(len(P), dtype=np.uint32).reshape(-1, 3)
        ids.append(len(meshes))
        meshes.append({'verts': len(P), 'indexed': bool(m['index']), 'idx': idx, 'tri0': sum(len(x) for x in TP), 'tris': len(idx)})
        TP.append(P[idx])
        TN.append(N[idx])
        # No shading for see-through things, nor for a mesh drawn many times from one geometry
        T_SEE_THROUGH.append(np.full(len(idx), m.get('instanced', False) or all(mt['transparent'] or mt['opacity'] < 0.99 for mt in m['materials'])))
        T_TWO_SIDED.append(np.full(len(idx), any(mt['side'] == 2 for mt in m['materials'])))
    for o in b['occluders']:
        if o['group'] == 'buildings' and o['owner'] in names:
            continue                         # another Olin building: it is in this bake as itself
        tri = arr(o['position'], np.float32).reshape(-1, 3, 3).astype(np.float64)
        if o['group'] == 'terrain':
            ground_parts.append(tri)
        elif o['group'] == 'landscape':
            # Paving, lawns and other level landscape count as ground; walls and steps' risers do not
            n = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
            flat = np.abs(n[:, 1]) > 0.7 * np.maximum(np.linalg.norm(n, axis=1), 1e-20)
            paving_parts.append(tri[flat])
            upright_parts.append(tri[~flat])
        else:
            upright_parts.append(tri)
    buildings.append({'name': b['name'], 'signature': b['signature'], 'meshes': ids})


def joined(parts):
    return np.concatenate(parts) if parts else np.zeros((0, 3, 3))


TP, TN = np.concatenate(TP), np.concatenate(TN)
see_through, two_sided = np.concatenate(T_SEE_THROUGH), np.concatenate(T_TWO_SIDED)
ground, paving, upright = joined(ground_parts), joined(paving_parts), joined(upright_parts)
T = len(TP)
cross = np.cross(TP[:, 1] - TP[:, 0], TP[:, 2] - TP[:, 0])
area = 0.5 * np.linalg.norm(cross, axis=1)
facing = cross / np.maximum(np.linalg.norm(cross, axis=1, keepdims=True), 1e-20)
print(f'{len(buildings)} buildings ({", ".join(names)}): {T} triangles in {len(meshes)} meshes; '
      f'around them {len(ground) + len(paving)} ground and {len(upright)} other triangles')


# ================================================================ ground height, from the rendered terrain
def height_raster(tris, cell=0.25):
    lo = tris[:, :, [0, 2]].min(axis=(0, 1)) - cell
    hi = tris[:, :, [0, 2]].max(axis=(0, 1)) + cell
    nx, nz = int(np.ceil((hi[0] - lo[0]) / cell)), int(np.ceil((hi[1] - lo[1]) / cell))
    H = np.full((nz, nx), -1e9)
    for tri in tris:
        x, z, y = (tri[:, 0] - lo[0]) / cell, (tri[:, 2] - lo[1]) / cell, tri[:, 1]
        x0, x1 = max(int(np.floor(x.min())), 0), min(int(np.ceil(x.max())) + 1, nx)
        z0, z1 = max(int(np.floor(z.min())), 0), min(int(np.ceil(z.max())) + 1, nz)
        den = (z[1] - z[2]) * (x[0] - x[2]) + (x[2] - x[1]) * (z[0] - z[2])
        if x1 <= x0 or z1 <= z0 or abs(den) < 1e-12:
            continue
        gx, gz = np.meshgrid(np.arange(x0, x1) + 0.5, np.arange(z0, z1) + 0.5)
        a = ((z[1] - z[2]) * (gx - x[2]) + (x[2] - x[1]) * (gz - z[2])) / den
        b = ((z[2] - z[0]) * (gx - x[2]) + (x[0] - x[2]) * (gz - z[2])) / den
        c = 1 - a - b
        inside = (a >= -0.02) & (b >= -0.02) & (c >= -0.02)
        h = a * y[0] + b * y[1] + c * y[2]
        sub = H[z0:z1, x0:x1]
        sub[inside] = np.maximum(sub[inside], h[inside])
    return H, lo, cell


if len(ground):
    HGT, HLO, HCELL = height_raster(ground)

    def ground_y(x, z):
        ix = np.clip(((x - HLO[0]) / HCELL).astype(int), 0, HGT.shape[1] - 1)
        iz = np.clip(((z - HLO[1]) / HCELL).astype(int), 0, HGT.shape[0] - 1)
        return HGT[iz, ix]
else:
    def ground_y(x, z):
        return np.full(np.shape(x), -1e9)

buried = (TP[:, :, 1] < ground_y(TP[:, :, 0], TP[:, :, 2]) - 0.05).all(axis=1)
unshaded = (area <= 1e-8) | see_through          # these point at the white spot and cast nothing
inside_out = int(((np.einsum('ij,ij->i', facing, TN.mean(axis=1)) < -0.2) & (area > 1e-8)).sum())
if inside_out:
    print(f'note: {inside_out} triangles face the opposite way to their normals; they are baked on the side that is drawn')

# ================================================================ unwrap, rasterise
import xatlas  # noqa: E402

SPOT = np.array([[0, 0, 0], [1, 0, 0], [0, 0, 1], [1, 0, 1]], np.float32)
SPOT_FACES = np.array([[0, 1, 2], [2, 1, 3]], np.uint32)


def unwrap(groups, size):
    """Charts for the triangles in `groups` (a list of (ids, scale): `scale` is that group's share of the texel
    density), packed as large as fits in size x size, plus two small spots of one colour each. Returns the ids
    in one array, their per-corner UVs (0..1), the UV boxes of the white and the dark spot, the density and
    the number of charts."""
    groups = [(ids, sc) for ids, sc in groups if len(ids)]

    def generate(density):
        at = xatlas.Atlas()
        for ids, sc in groups:
            scaled = (TP[ids].reshape(-1, 3) * sc).astype(np.float32)      # a smaller copy gets fewer texels
            at.add_mesh(scaled, np.arange(len(scaled), dtype=np.uint32).reshape(-1, 3), TN[ids].reshape(-1, 3).astype(np.float32))
        for k in (2e4, 3e4):                                                # the two spots, 2.5 texels across
            at.add_mesh(SPOT * np.float32(2.5 / density) + np.float32([k, 0, 0]), SPOT_FACES)
        po = xatlas.PackOptions()
        po.padding = args.padding
        po.bilinear = True
        po.create_image = False
        po.rotate_charts = True
        po.texels_per_unit = density
        po.resolution = 0
        at.generate(chart_options=xatlas.ChartOptions(), pack_options=po, verbose=False)
        return at

    lo, hi, best = 0.25, 64.0, None
    for _ in range(14):                       # the highest density at which everything still fits
        mid = (lo * hi) ** 0.5
        at = generate(mid)
        if at.atlas_count == 1 and max(at.width, at.height) <= size:
            best, lo = (mid, at), mid
        else:
            hi = mid
    assert best, 'the buildings do not fit in the image at any useful density; raise --size'
    density, at = best
    scale = np.array([at.width, at.height]) / size
    uvs = [(at[k][2][at[k][1]] * scale).astype(np.float64) for k in range(len(groups))]
    spots = []
    for k in (len(groups), len(groups) + 1):
        u = at[k][2] * scale
        spots.append((u.min(axis=0), u.max(axis=0)))
    return np.concatenate([ids for ids, _ in groups]), np.concatenate(uvs), spots[0], spots[1], density, at.chart_count


def rasterise(ids, uv, w, h):
    """Which triangle, and which point in the world, each texel centre of a w x h image shows."""
    tri = np.full((h, w), -1, np.int32)
    pos = np.zeros((h, w, 3), np.float32)
    for k, t in enumerate(ids):
        u, v = uv[k, :, 0] * w, uv[k, :, 1] * h
        x0, x1 = max(int(np.floor(u.min())), 0), min(int(np.ceil(u.max())) + 1, w)
        y0, y1 = max(int(np.floor(v.min())), 0), min(int(np.ceil(v.max())) + 1, h)
        den = (v[1] - v[2]) * (u[0] - u[2]) + (u[2] - u[1]) * (v[0] - v[2])
        if x1 <= x0 or y1 <= y0 or abs(den) < 1e-12:
            continue
        gx, gy = np.meshgrid(np.arange(x0, x1) + 0.5, np.arange(y0, y1) + 0.5)
        a = ((v[1] - v[2]) * (gx - u[2]) + (u[2] - u[1]) * (gy - v[2])) / den
        b = ((v[2] - v[0]) * (gx - u[2]) + (u[0] - u[2]) * (gy - v[2])) / den
        c = 1 - a - b
        inside = (a >= 0) & (b >= 0) & (c >= 0)
        if not inside.any():
            continue
        p = a[..., None] * TP[t, 0] + b[..., None] * TP[t, 1] + c[..., None] * TP[t, 2]
        tri[y0:y1, x0:x1][inside] = t
        pos[y0:y1, x0:x1][inside] = p[inside]
    return tri, pos


# ================================================================ Blender
import bpy  # noqa: E402


def soup(scene, name, tris):
    """A mesh of separate triangles, in the order given."""
    n = len(tris)
    me = bpy.data.meshes.new(name)
    me.vertices.add(n * 3)
    me.vertices.foreach_set('co', np.ascontiguousarray(tris, np.float32).ravel())
    me.loops.add(n * 3)
    me.loops.foreach_set('vertex_index', np.arange(n * 3, dtype=np.int32))
    me.polygons.add(n)
    me.polygons.foreach_set('loop_start', np.arange(0, n * 3, 3, dtype=np.int32))
    me.polygons.foreach_set('loop_total', np.full(n, 3, np.int32))
    me.update(calc_edges=True)
    ob = bpy.data.objects.new(name, me)
    scene.collection.objects.link(ob)
    return ob


def bake(ids, uv, w, h, samples, reach, with_ground=True, from_back=False):
    """Cycles ambient occlusion for triangles `ids` into a w x h image. Everything else that is solid (the
    other building triangles, the neighbours, and the ground if asked) is in the scene and casts onto them.
    Returns the shading and which texels were baked."""
    started = time.time()
    with hush():
        bpy.ops.wm.read_factory_settings(use_empty=True)
        scene = bpy.context.scene
        scene.render.engine = 'CYCLES'
        scene.cycles.device = 'CPU'
        scene.cycles.samples = samples
        scene.cycles.use_denoising = False
        scene.cycles.use_adaptive_sampling = False
        scene.world = bpy.data.worlds.new('world')
        scene.world.light_settings.distance = reach
        order = [0, 2, 1] if from_back else [0, 1, 2]
        target = soup(scene, 'shaded', TP[ids][:, order])
        layer = target.data.uv_layers.new(name='lightmap')
        flat = np.ascontiguousarray(uv[:, order], np.float32).ravel()
        if hasattr(layer, 'uv'):
            layer.uv.foreach_set('vector', flat)
        else:
            layer.data.foreach_set('uv', flat)
        image = bpy.data.images.new('ao', w, h, alpha=True, float_buffer=True)
        image.colorspace_settings.name = 'Non-Color'
        material = bpy.data.materials.new('bake')
        if material.node_tree is None:
            material.use_nodes = True
        node = material.node_tree.nodes.new('ShaderNodeTexImage')
        node.image = image
        material.node_tree.nodes.active = node
        node.select = True
        target.data.materials.append(material)
        rest = np.setdiff1d(np.where(~unshaded)[0], ids)
        if len(rest):
            soup(scene, 'not baked this time', TP[rest])
        if len(upright):
            soup(scene, 'around', upright)
        if with_ground and len(ground):
            soup(scene, 'ground', ground)
        if with_ground and len(paving):
            soup(scene, 'paving', paving)
        bpy.context.view_layer.objects.active = target
        for ob in scene.objects:
            ob.select_set(ob is target)
        scene.render.bake.margin = 0
        scene.render.bake.use_clear = True
        scene.render.bake.target = 'IMAGE_TEXTURES'
        result = bpy.ops.object.bake(type='AO')
        px = np.empty(w * h * 4, np.float32)
        image.pixels.foreach_get(px)
    assert 'FINISHED' in result, f'Blender did not finish the bake: {result}'
    px = px.reshape(h, w, 4)
    print(f'  baked {len(ids)} triangles{" from the back" if from_back else ""} into {w}x{h} at {samples} samples, reach {reach:g} m, '
          f'{"with" if with_ground else "without"} the ground: {time.time() - started:.0f} s', flush=True)
    return px[..., 0], px[..., 3] > 0.5


# ================================================================ 1. what can never be seen
candidates = np.where(~unshaded & ~buried)[0]
print('first pass: which surfaces are sealed in')
candidates, uv1, _, _, _, _ = unwrap([(candidates, 1.0)], args.size)
tri1, _ = rasterise(candidates, uv1, args.size * 2, args.size * 2)
ao1, baked1 = bake(candidates, uv1, args.size * 2, args.size * 2, 16, args.reach)
seen = baked1 & (tri1 >= 0)
brightest = np.full(T, -1.0)
np.maximum.at(brightest, tri1[seen], ao1[seen])
sealed = np.zeros(T, bool)
# (a surface drawn from both sides is never sealed in on the strength of one side)
sealed[candidates] = (brightest[candidates] >= 0) & (brightest[candidates] < 0.04) & ~two_sided[candidates]
dark = (sealed | buried) & ~unshaded
keep = np.where(~unshaded & ~dark)[0]
level = (np.abs(facing[:, 1]) > 0.9) & (area > args.level_min)
print(f'  {int(sealed.sum())} triangles sealed in, {int(buried.sum())} wholly under the ground, {int(see_through.sum())} see-through, '
      f'{int((area <= 1e-8).sum())} with no area; {len(keep)} of {T} get baked shading')

# ================================================================ 2. the real thing
W = H = args.size
SS = args.supersample
keep, uv, white_box, dark_box, density, charts = unwrap([(keep[~level[keep]], 1.0), (keep[level[keep]], args.level_scale)], args.size)
print(f'image {W}x{H}: {charts} charts at {density:.2f} texels per metre (one texel = {100 / density:.0f} cm of wall); '
      f'big level surfaces at {args.level_scale:g} of that')
tri_hi, pos_hi = rasterise(keep, uv, W * SS, H * SS)
covered = tri_hi >= 0
above = covered & (pos_hi[..., 1] >= ground_y(pos_hi[..., 0], pos_hi[..., 2]) - 0.02)
print('final pass')


def shade(ids, uv, from_back=False):
    if args.ground_reach <= 0:
        return bake(ids, uv, W * SS, H * SS, args.samples, args.reach, from_back=from_back)
    far, baked_far = bake(ids, uv, W * SS, H * SS, args.samples, args.reach, with_ground=False, from_back=from_back)
    near, baked_near = bake(ids, uv, W * SS, H * SS, args.samples, args.ground_reach, with_ground=True, from_back=from_back)
    return np.minimum(far, near), baked_far & baked_near


ao_hi, baked = shade(keep, uv)
both_sides = two_sided[keep]
if both_sides.any():
    ao_back, baked_back = shade(keep[both_sides], uv[both_sides], from_back=True)
    both = baked & baked_back
    ao_hi[both] = np.maximum(ao_hi[both], ao_back[both])
    print(f'  {int(both_sides.sum())} triangles are drawn from both sides: the more open side is kept')

valid = baked & above
count = valid.reshape(H, SS, W, SS).sum(axis=(1, 3))
total = (ao_hi * valid).reshape(H, SS, W, SS).sum(axis=(1, 3))
have = count > 0
ao = np.where(have, total / np.maximum(count, 1), 0.0)
filled = have.copy()
while not filled.all():                       # grow the surface texels outward into the gaps
    pv, pm = np.pad(ao * filled, 1), np.pad(filled.astype(np.float64), 1)
    s, n = np.zeros_like(ao), np.zeros_like(ao)
    for dy in (0, 1, 2):
        for dx in (0, 1, 2):
            s += pv[dy:dy + H, dx:dx + W]
            n += pm[dy:dy + H, dx:dx + W]
    grow = ~filled & (n > 0)
    if not grow.any():
        break
    ao[grow] = s[grow] / n[grow]
    filled |= grow
ao[~filled] = 1.0


def paint(box, value):
    x0, y0 = np.floor(box[0] * [W, H]).astype(int) - 1
    x1, y1 = np.ceil(box[1] * [W, H]).astype(int) + 1
    ao[max(y0, 0):y1, max(x0, 0):x1] = value
    return ((box[0] + box[1]) / 2).tolist()


white_uv, dark_uv = paint(white_box, 1.0), paint(dark_box, DARK)

# ================================================================ second UVs, in the game's own vertex order
corner_uv = np.empty((T, 3, 2))
corner_uv[:] = white_uv
corner_uv[dark] = dark_uv
corner_uv[keep] = uv
uv_bytes = bytearray()
manifest_buildings = {}
for b in buildings:
    start, entries = len(uv_bytes), []
    for i in b['meshes']:
        m = meshes[i]
        c = corner_uv[m['tri0']:m['tri0'] + m['tris']]
        unshare, out = False, c.reshape(-1, 2)
        if m['indexed']:
            per_vertex = np.full((m['verts'], 2), np.nan)
            for tri, uv3 in zip(m['idx'], c):
                for vi, u in zip(tri, uv3):
                    if np.isnan(per_vertex[vi, 0]):
                        per_vertex[vi] = u
                    elif np.abs(per_vertex[vi] - u).max() > 0.25 / max(W, H):
                        unshare = True          # a vertex on a seam: the game stops sharing this mesh's vertices first
            if not unshare:
                per_vertex[np.isnan(per_vertex[:, 0])] = white_uv
                out = per_vertex
        q = np.clip(np.round(out * 65535), 0, 65535).astype('<u2')
        uv_bytes += q.tobytes()
        entries.append({'verts': m['verts'], 'uvs': len(q), 'deindex': unshare})
    manifest_buildings[b['name']] = {'signature': b['signature'], 'offset': start, 'meshes': entries}

# ================================================================ the two files for the game
from PIL import Image  # noqa: E402

img8 = np.clip(np.round(ao * 255), 0, 255).astype(np.uint8)[::-1]      # row 0 of an image file is the top; v = 0 is the bottom
buf = io.BytesIO()
Image.fromarray(img8).save(buf, 'WEBP', quality=args.quality, method=6)
webp = buf.getvalue()
error = np.abs(np.asarray(Image.open(io.BytesIO(webp)).convert('L')).astype(int) - img8.astype(int))
# The image's name changes with every bake, so a browser can never pair an old image with new UVs.
# The UVs sit in the JSON as base64 because web hosts compress JSON on the way out but not binary files.
tag = hashlib.sha256(webp + bytes(uv_bytes)).hexdigest()[:8]
manifest = {
    'version': 1, 'image': f'{NAME}.{tag}.webp', 'width': W, 'height': H, 'white': white_uv, 'texelsPerMetre': round(float(density), 3),
    'bake': {'blender': bpy.app.version_string, 'reach': args.reach, 'groundReach': args.ground_reach, 'samples': args.samples, 'supersample': SS},
    'buildings': manifest_buildings,
    'uv': base64.b64encode(bytes(uv_bytes)).decode('ascii'),
}
text = json.dumps(manifest, separators=(',', ':'))
out = Path(args.out)
out.mkdir(parents=True, exist_ok=True)
for old in out.glob(f'{NAME}.*'):
    old.unlink()
(out / manifest['image']).write_bytes(webp)
(out / f'{NAME}.json').write_text(text)
if args.preview:
    Image.fromarray(img8).save(args.preview)
print(f'wrote {out / manifest["image"]} ({len(webp) / 1024:.0f} KB; WebP quality {args.quality} is off by {error.mean() / 2.55:.2f}% on average, '
      f'{error.max() / 2.55:.1f}% at worst) and {out / (NAME + ".json")} ({len(text) / 1024:.0f} KB, '
      f'{len(gzip.compress(text.encode(), 9)) / 1024:.0f} KB once a host compresses it)')
print(f'shading on surfaces: {ao[have].min():.2f} at the darkest, {ao[have].mean():.2f} on average; {time.time() - t0:.0f} s in all')
