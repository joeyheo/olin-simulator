#!/usr/bin/env python3
"""
Builds the world around Olin (Babson, Wellesley College and the streets and trails between them).

Inputs, cached in data/ (see docs/SOURCES.md for links and licences):
  region_osm.json.gz             OpenStreetMap extract, Overpass `out geom` (ODbL)
  region_dem_3dep.tif.gz         USGS 3DEP bare-earth lidar elevation (public domain)
  region_canopy_nlcd2021.tif.gz  NLCD 2021 tree canopy cover, percent (public domain)
  door_overrides.json            entrances whose side is documented but not mapped
  footprint_updates.json         buildings that changed since OSM was drawn, each with its source (MassGIS)

Outputs:
  src/data/region.json  buildings, roads, paths, areas, entrances, and the shuttle route
  src/data/region.bin   Int16 ground heights (cm) followed by Uint8 canopy percent, one shared grid

Same local metres as campusData.json: x east, z south, origin at the O. Needs only numpy.
"""
import gzip
import heapq
import json
import math
import os
import struct

import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LAT0, LON0 = 42.29322, -71.26360
MZ = 111320.0
MX = MZ * math.cos(math.radians(LAT0))

# The original campus mesh covers this rectangle (campusData bounds + 60 m); its data is clipped to it.
CORE = (-440.0, 540.0, -380.0, 560.0)
# Terrain grid of the region, and where players may go (inside the OSM extract)
GRID = 8.0
GX0, GX1, GZ0, GZ1 = -4344.0, 616.0, -1212.0, 1092.0
WORLD = {"minX": -4255.0, "maxX": 480.0, "minZ": -1125.0, "maxZ": 1005.0}
# Lidar height (m) that matches the game's y = 3.322 on the O lawn
LIDAR_AT_O, GAME_Y_AT_O = 59.51, 3.322

ROADS = {"primary": 9.5, "secondary": 8.5, "tertiary": 7.4, "unclassified": 6.4, "residential": 6.8, "service": 4.6,
         "primary_link": 6, "secondary_link": 6, "living_street": 6}
PATHS = {"footway": 2.2, "pedestrian": 3.6, "steps": 2.2, "path": 1.8, "cycleway": 2.6, "track": 3.0}
SPEED = {"primary": 13.4, "secondary": 13.4, "tertiary": 12.0, "unclassified": 10.0, "residential": 10.0, "service": 6.5}


def xz(p):
    return ((p["lon"] - LON0) * MX, -(p["lat"] - LAT0) * MZ)


def r1(v):
    return round(v, 1)


def in_core(x, z):
    return CORE[0] <= x <= CORE[1] and CORE[2] <= z <= CORE[3]


def in_grid(x, z):
    return GX0 + 20 <= x <= GX1 - 20 and GZ0 + 20 <= z <= GZ1 - 20


def area_of(p):
    return sum(p[i][0] * p[(i + 1) % len(p)][1] - p[(i + 1) % len(p)][0] * p[i][1] for i in range(len(p))) / 2


def centroid(p):
    a = area_of(p)
    if abs(a) < 1e-6:
        return sum(q[0] for q in p) / len(p), sum(q[1] for q in p) / len(p)
    cx = cz = 0
    for i in range(len(p)):
        (x0, z0), (x1, z1) = p[i], p[(i + 1) % len(p)]
        k = x0 * z1 - x1 * z0
        cx += (x0 + x1) * k
        cz += (z0 + z1) * k
    return cx / (6 * a), cz / (6 * a)


def inside(x, z, p):
    c = False
    j = len(p) - 1
    for i in range(len(p)):
        if (p[i][1] > z) != (p[j][1] > z) and x < (p[j][0] - p[i][0]) * (z - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]:
            c = not c
        j = i
    return c


def nearest_on(poly, x, z):
    best = None
    for i in range(len(poly)):
        (ax, az), (bx, bz) = poly[i], poly[(i + 1) % len(poly)]
        dx, dz = bx - ax, bz - az
        L = dx * dx + dz * dz
        t = 0 if L < 1e-9 else max(0, min(1, ((x - ax) * dx + (z - az) * dz) / L))
        px, pz = ax + t * dx, az + t * dz
        d = math.hypot(px - x, pz - z)
        if best is None or d < best[0]:
            best = (d, px, pz, i)
    return best


# ---------------------------------------------------------------- rasters
def read_tiff(path):
    b = gzip.open(path).read()
    e = ">" if b[:2] == b"MM" else "<"
    o = struct.unpack(e + "I", b[4:8])[0]
    T = {}
    for i in range(struct.unpack(e + "H", b[o:o + 2])[0]):
        q = o + 2 + i * 12
        t, ty, c = struct.unpack(e + "HHI", b[q:q + 8])
        size = {1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 11: 4, 12: 8}[ty] * c
        at = q + 8 if size <= 4 else struct.unpack(e + "I", b[q + 8:q + 12])[0]
        f = {3: "H", 4: "I", 11: "f", 12: "d"}.get(ty)
        T[t] = struct.unpack(f"{e}{c}{f}", b[at:at + size]) if f else b[at:at + size]
    W, H = T[256][0], T[257][0]
    dt = np.dtype(e + "f4") if T[258][0] == 32 else np.dtype("u1")
    a = np.zeros((H, W), dt)
    if 324 in T:
        tw, th, k = T[322][0], T[323][0], 0
        for y in range(0, H, th):
            for x in range(0, W, tw):
                t = np.frombuffer(b, dt, tw * th, T[324][k]).reshape(th, tw)
                k += 1
                a[y:y + th, x:x + tw] = t[:min(th, H - y), :min(tw, W - x)]
    else:
        a = np.concatenate([np.frombuffer(b, dt, c // dt.itemsize, o) for o, c in zip(T[273], T[279])]).reshape(H, W)
    if 34264 in T:
        m = T[34264]
        geo = (m[3], m[7], m[0], -m[5])
    else:
        geo = (T[33922][3], T[33922][4], T[33550][0], T[33550][1])
    return a.astype("f8"), geo


def sampler(path):
    a, (lon0, lat0, px, py) = read_tiff(path)
    H, W = a.shape

    def at(x, z):
        fx = np.clip((LON0 + np.asarray(x) / MX - lon0) / px - 0.5, 0, W - 1.001)
        fz = np.clip((lat0 - (LAT0 - np.asarray(z) / MZ)) / py - 0.5, 0, H - 1.001)
        c, r = fx.astype(int), fz.astype(int)
        u, v = fx - c, fz - r
        return (a[r, c] * (1 - u) + a[r, c + 1] * u) * (1 - v) + (a[r + 1, c] * (1 - u) + a[r + 1, c + 1] * u) * v
    return at


def main():
    data = lambda f: os.path.join(ROOT, "data", f)
    raw = json.load(gzip.open(data("region_osm.json.gz")))
    campus = json.load(open(os.path.join(ROOT, "src/data/campusData.json")))
    have = {b["id"] for b in campus["buildings"]}
    have_areas = {a["id"] for a in campus["areas"]}
    ways = {e["id"]: e for e in raw["elements"] if e["type"] == "way"}
    nodes = [e for e in raw["elements"] if e["type"] == "node"]

    # Ground
    dem = sampler(data("region_dem_3dep.tif.gz"))
    can = sampler(data("region_canopy_nlcd2021.tif.gz"))
    cols, rows = int((GX1 - GX0) / GRID) + 1, int((GZ1 - GZ0) / GRID) + 1
    X, Z = np.meshgrid(GX0 + np.arange(cols) * GRID, GZ0 + np.arange(rows) * GRID)
    h = dem(X, Z) - LIDAR_AT_O + GAME_Y_AT_O
    canopy = np.clip(can(X, Z), 0, 100)

    def ground(x, z):
        fx, fz = (x - GX0) / GRID, (z - GZ0) / GRID
        c, r = int(max(0, min(cols - 2, fx))), int(max(0, min(rows - 2, fz)))
        u, v = fx - c, fz - r
        return float((h[r, c] * (1 - u) + h[r, c + 1] * u) * (1 - v) + (h[r + 1, c] * (1 - u) + h[r + 1, c + 1] * u) * v)

    # College grounds decide which campus a building belongs to
    grounds = []
    for e in ways.values():
        t = e.get("tags", {})
        if t.get("amenity") in ("college", "university"):
            n = t.get("name", "")
            who = "babson" if "Babson" in n else "wellesley" if n == "Wellesley College" else None
            if who:
                grounds.append((who, [xz(p) for p in e["geometry"]]))
    print("college grounds:", [(w, len(p), round(abs(area_of(p)) / 1e4), "ha") for w, p in grounds])

    def campus_of(x, z):
        for who, p in grounds:
            if inside(x, z, p):
                return who
        return ""

    # Buildings
    holes, skip = {}, set()
    for e in raw["elements"]:
        if e["type"] == "relation" and "building" in e.get("tags", {}):
            for m in e["members"]:
                if m["role"] == "outer":
                    w = ways.setdefault(m["ref"], {"id": m["ref"], "type": "way", "geometry": m["geometry"], "tags": {}})
                    w["tags"] = {**w.get("tags", {}), **e["tags"]}
                    outer = m["ref"]
                else:
                    skip.add(m["ref"])
                    holes.setdefault(outer, []).append([[r1(a) for a in xz(p)] for p in m["geometry"][:-1]])
    fixes = json.load(open(data("footprint_updates.json")))["updates"]
    fix_of = {f["osm"]: f for f in fixes if "osm" in f}
    missing = [i for i in fix_of if i not in ways]
    if missing:
        raise SystemExit(f"footprint_updates.json names ways that are not in the extract: {missing}")
    buildings = []
    for e in ways.values():
        t = e.get("tags", {})
        if "building" not in t or t["building"] == "no" or e["id"] in skip or fix_of.get(e["id"], {}).get("do") == "remove" or str(e["id"]) in have or len(e["geometry"]) < 4:
            continue
        fix = fix_of.get(e["id"], {})
        p = [tuple(q) for q in fix["outline"]] if "outline" in fix else [xz(q) for q in e["geometry"]][:-1]
        cx, cz = centroid(p)
        a = abs(area_of(p))
        if a < 14 or not in_grid(cx, cz):
            continue
        b = {"id": str(e["id"]), "p": [[r1(x), r1(z)] for x, z in p], "k": t["building"]}
        if t.get("name"):
            b["n"] = t["name"]
        lv = t.get("building:levels", "")
        if lv.replace(".", "").isdigit():
            b["l"] = max(1, round(float(lv)))
        who = campus_of(cx, cz)
        if who:
            b["c"] = who
        if e["id"] in holes and "outline" not in fix:
            b["h"] = holes[e["id"]]
        if fix:
            b["n"], b["u"] = fix["name"], fix["evidence"]
        buildings.append(b)
    for f in fixes:
        if f["do"] == "add":
            buildings.append({"id": f["id"], "p": f["outline"], "k": f["kind"], "c": f["campus"], "u": f["evidence"], **({"n": f["name"]} if "name" in f else {})})
    print("footprint updates:", {k: sum(f["do"] == k for f in fixes) for k in ("replace", "rename", "remove", "add")})

    # Entrances mapped in OSM, keyed by the building whose outline carries the node
    on_building = {}
    for b in buildings + [{"id": i} for i in have]:
        if fix_of.get(int(b["id"]) if b["id"].isdigit() else 0, {}).get("do") == "replace":
            continue  # its mapped doors belong to the old outline
        for n in ways.get(int(b["id"]) if b["id"].isdigit() else 0, {}).get("nodes", []):
            on_building[n] = b["id"]
    entrances = []
    for n in nodes:
        t = n.get("tags", {})
        if "entrance" in t and n["id"] in on_building:
            x, z = xz(n)
            entrances.append({"b": on_building[n["id"]], "x": r1(x), "z": r1(z), "k": t["entrance"], **({"l": t["level"]} if "level" in t else {})})

    # Roads and paths: whole ways outside the core, only the outside runs of ways that cross it
    def outside_runs(pts):
        runs, cur = [], []
        for a, b in zip(pts, pts[1:]):
            if (in_core(*a) and in_core(*b)) or not (in_grid(*a) and in_grid(*b)):
                if len(cur) > 1:
                    runs.append(cur)
                cur = []
                continue
            if not cur:
                cur = [a]
            cur.append(b)
        if len(cur) > 1:
            runs.append(cur)
        return runs

    roads, paths, rails = [], [], []
    passages = []  # archways through a building: ax, az, bx, bz, half width
    for e in ways.values():
        t = e.get("tags", {})
        hw = t.get("highway")
        if t.get("area") == "yes":
            continue
        if t.get("golf") == "cartpath":
            hw = "service"
        if t.get("railway") == "rail":
            for run in outside_runs([xz(p) for p in e["geometry"]]):
                rails.append({"p": [[r1(x), r1(z)] for x, z in run]})
            continue
        if hw not in ROADS and hw not in PATHS:
            continue
        w = 2.4 if t.get("golf") == "cartpath" else ROADS.get(hw) or PATHS[hw]
        try:
            w = max(1.0, min(14.0, float(t["width"].replace("m", ""))))
        except (KeyError, ValueError):
            pass
        if hw == "service" and t.get("service") == "driveway":
            w = 3.4
        if t.get("tunnel") == "building_passage":
            a, b = xz(e["geometry"][0]), xz(e["geometry"][-1])
            if in_grid(*a) and in_grid(*b) and not in_core(*a):
                passages.append([r1(a[0]), r1(a[1]), r1(b[0]), r1(b[1]), round(w / 2 + 0.3, 2)])
        for run in outside_runs([xz(p) for p in e["geometry"]]):
            f = {"id": str(e["id"]), "k": hw, "w": w, "p": [[r1(x), r1(z)] for x, z in run]}
            if t.get("name"):
                f["n"] = t["name"]
            if t.get("bridge") and t["bridge"] != "no":
                f["b"] = 1
            if t.get("surface") in ("dirt", "ground", "unpaved", "gravel", "fine_gravel", "compacted", "grass", "sand", "woodchips") or (hw in ("path", "track") and "surface" not in t):
                f["s"] = 1  # soft surface
            (roads if hw in ROADS else paths).append(f)

    # Areas
    areas = []
    def add_area(e, geom, t):
        p = [xz(q) for q in geom]
        if len(p) < 4 or p[0] != p[-1]:
            return
        p = p[:-1]
        cx, cz = centroid(p)
        a = abs(area_of(p))
        kind = None
        if t.get("amenity") == "parking":
            kind = "parking"
        elif t.get("leisure") == "pitch":
            s = t.get("sport", "")
            kind = "tennis" if "tennis" in s or "pickleball" in s else "baseball" if s in ("baseball", "softball") else "court" if "basketball" in s else "pitch"
            if t.get("surface") == "artificial_turf":
                kind = "turf"
        elif t.get("natural") == "water" or t.get("golf") in ("water_hazard", "lateral_water_hazard"):
            kind = "water"
        elif t.get("natural") == "wetland":
            kind = "wetland"
        elif t.get("leisure") == "swimming_pool":
            kind = "pool"
        elif t.get("leisure") in ("park", "garden", "nature_reserve"):
            kind = "park"
        elif t.get("landuse") in ("grass", "recreation_ground"):
            kind = "grass"
        if not kind or a < 15:
            return
        if str(e["id"]) in have_areas or in_core(cx, cz):
            return
        xs, zs = [q[0] for q in p], [q[1] for q in p]
        if max(xs) < GX0 or min(xs) > GX1 or max(zs) < GZ0 or min(zs) > GZ1:
            return
        f = {"id": str(e["id"]), "k": kind, "p": [[r1(x), r1(z)] for x, z in p]}
        if t.get("name"):
            f["n"] = t["name"]
        if kind == "water":
            # Lidar is hydro-flattened: the lowest ground inside the outline is the water level
            m = [float(h[r, c]) for r in range(max(0, int((min(zs) - GZ0) / GRID)), min(rows, int((max(zs) - GZ0) / GRID) + 2))
                 for c in range(max(0, int((min(xs) - GX0) / GRID)), min(cols, int((max(xs) - GX0) / GRID) + 2)) if inside(GX0 + c * GRID, GZ0 + r * GRID, p)]
            f["y"] = round(float(np.percentile(m, 20)) if m else ground(cx, cz), 2)
        areas.append(f)
    for e in ways.values():
        add_area(e, e["geometry"], e.get("tags", {}))
    for e in raw["elements"]:
        if e["type"] == "relation" and e.get("tags", {}).get("natural") in ("water", "wetland"):
            for m in e["members"]:
                if m["role"] == "outer":
                    add_area({"id": m["ref"]}, m["geometry"], e["tags"])

    # Causeways and boardwalks: pieces of path that OSM draws across open water without a bridge tag
    fords = []
    waters = [(a, [q[0] for q in a["p"]], [q[1] for q in a["p"]]) for a in areas if a["k"] == "water"]
    for f in roads + paths:
        if f.get("b"):
            continue
        for (ax, az), (bx, bz) in zip(f["p"], f["p"][1:]):
            n = max(1, int(math.dist((ax, az), (bx, bz)) / 3))
            run = None
            for i in range(n + 1):
                x, z = ax + (bx - ax) * i / n, az + (bz - az) * i / n
                w = next((a for a, xs, zs in waters if min(xs) < x < max(xs) and min(zs) < z < max(zs) and inside(x, z, a["p"])), None)
                if w and run is None:
                    run = [r1(x), r1(z), r1(x), r1(z), max(1.4, f["w"] / 2 + 0.4), w["y"]]
                elif w:
                    run[2:4] = [r1(x), r1(z)]
                elif run:
                    fords.append(run)
                    run = None
            if run:
                fords.append(run)

    # Main doors of the college buildings: the mapped entrance, else where a footpath ends at the wall, else the
    # wall nearest a path. "mapped" / "path" / "nearest" says which, and the game shows it. A door whose side a source
    # describes (door_overrides.json: "side", or "inferred") comes ahead of the last two.
    told = {str(o["osm"]): o for o in json.load(open(data("door_overrides.json")))["doors"]}
    ends = [(tuple(p), f) for f in paths if f["k"] in ("footway", "path", "steps", "pedestrian") for p in (f["p"][0], f["p"][-1])]
    walk = [q for f in paths for a, b in zip(f["p"], f["p"][1:]) for q in [((a[0] * (k) + b[0] * (4 - k)) / 4, (a[1] * k + b[1] * (4 - k)) / 4) for k in range(5)]]
    how = {}
    for b in buildings:
        if not b.get("c"):
            continue
        mine = [e for e in entrances if e["b"] == b["id"] and e["k"] == "main"]
        if b["id"] in told:
            _, px, pz, _ = nearest_on(b["p"], *told[b["id"]]["near"])
            b["d"], b["dw"] = [[r1(px), r1(pz)]], told[b["id"]]["evidence"]
            if told[b["id"]].get("keep_mapped"):
                b["d"] += [[e["x"], e["z"]] for e in mine]
        elif mine:
            b["d"], b["dw"] = [[e["x"], e["z"]] for e in mine], "mapped"
        else:
            cand = {}
            for (x, z), f in ends:
                d, px, pz, i = nearest_on(b["p"], x, z)
                if d < 5:
                    key = (round(px / 6), round(pz / 6))
                    # wider and paved approaches are likelier to be front doors
                    score = f["w"] + (0 if f.get("s") else 1) - d * 0.3
                    if key not in cand or score > cand[key][0]:
                        cand[key] = (score, r1(px), r1(pz))
            if cand:
                top = sorted(cand.values(), reverse=True)[:3]
                b["d"], b["dw"] = [[x, z] for _, x, z in top], "path"
            else:
                d, px, pz, i = min((nearest_on(b["p"], x, z) for x, z in walk if abs(x - b["p"][0][0]) < 150 and abs(z - b["p"][0][1]) < 150), default=(0, *b["p"][0], 0))
                b["d"], b["dw"] = [[r1(px), r1(pz)]], "nearest"
        how[b["dw"]] = how.get(b["dw"], 0) + 1
    print("college building doors:", how, "fords:", len(fords))

    trees = [[r1(a) for a in xz(n)] for n in nodes if n.get("tags", {}).get("natural") == "tree" and not in_core(*xz(n))]

    # ---------------------------------------------------------------- shuttle route (inferred: fastest drivable way)
    graph, pos = {}, {}
    for e in ways.values():
        t = e.get("tags", {})
        hw = t.get("highway")
        if hw not in SPEED or t.get("motor_vehicle") == "no" or t.get("access") == "no" or t.get("golf") or len(e.get("nodes", [])) != len(e["geometry"]):
            continue
        pts = [xz(p) for p in e["geometry"]]
        for i, n in enumerate(e["nodes"]):
            pos[n] = pts[i]
        slow = 2.0 if t.get("access") == "private" else 1.0
        for i in range(len(pts) - 1):
            a, b = e["nodes"][i], e["nodes"][i + 1]
            c = math.dist(pts[i], pts[i + 1]) / SPEED[hw] * slow
            v = SPEED[hw]
            ow = t.get("oneway")
            if ow != "-1":
                graph.setdefault(a, []).append((b, c, v, t.get("name", "")))
            if ow not in ("yes", "1"):
                graph.setdefault(b, []).append((a, c, v, t.get("name", "")))
    # Only the biggest mutually reachable part of the network counts as drivable
    def reach(start, g):
        seen, st = {start}, [start]
        while st:
            for m in g.get(st.pop(), []):
                if m[0] not in seen:
                    seen.add(m[0])
                    st.append(m[0])
        return seen
    rev = {}
    for a, es in graph.items():
        for b, *_ in es:
            rev.setdefault(b, []).append((a,))
    hub = min(pos, key=lambda n: math.dist(pos[n], (-1500, -200)) if n in graph else 1e9)
    core_net = reach(hub, graph) & reach(hub, rev)
    print("drivable nodes:", len(core_net), "of", len(pos))

    stops = json.load(open(data("shuttle_stops.json")))["stops"]
    for s in stops:
        s["node"] = min(core_net, key=lambda n: math.dist(pos[n], s["at"]))
        s["off"] = round(math.dist(pos[s["node"]], s["at"]), 1)

    def drive(a, b, came=None):
        # A van can't turn on the spot, so the state is the (from, to) street it is on
        q, dist, prev = [(0.0, 0, a, came)], {(a, came): 0.0}, {}
        k = 0
        while q:
            d, _, n, frm = heapq.heappop(q)
            if d > dist[(n, frm)]:
                continue
            if n == b:
                path, st = [], (n, frm)
                while st in prev:
                    path.append(st[0])
                    st = prev[st]
                return [a] + path[::-1], d
            es = graph.get(n, [])
            for m, c, v, name in es:
                if m not in core_net:
                    continue
                if m == frm:
                    c += 25 if len({x[0] for x in es}) == 1 else 90
                nd = d + c
                if nd < dist.get((m, n), 1e18):
                    dist[(m, n)] = nd
                    prev[(m, n)] = (n, frm)
                    k += 1
                    heapq.heappush(q, (nd, k, m, n))
        raise SystemExit("no drivable way")

    order = [0, 1, 2, 3, 1]
    route, speeds, marks, names, last = [], [], [], [], None
    for i, a in enumerate(order):
        b = order[(i + 1) % len(order)]
        p, secs = drive(stops[a]["node"], stops[b]["node"], last)
        last = p[-2]
        marks.append({"stop": a, "at": len(route)})
        leg = []
        for u, v in zip(p, p[1:]):
            e = next(x for x in graph[u] if x[0] == v)
            route.append([r1(c) for c in pos[u]])
            speeds.append(e[2])
            if e[3] and (not leg or leg[-1] != e[3]):
                leg.append(e[3])
        L = sum(math.dist(pos[u], pos[v]) for u, v in zip(p, p[1:]))
        names.append(leg)
        print(f"{stops[a]['name']} -> {stops[b]['name']}: {L:.0f} m, {secs:.0f} s, via {', '.join(leg)}")
    route.append(route[0])
    shuttle = {"stops": [{"name": s["name"], "short": s["short"], "campus": s["campus"], "at": s["at"], "evidence": s["evidence"]} for s in stops],
               "route": route, "speed": speeds, "marks": marks, "via": names}

    out = {
        "world": WORLD,
        "core": {"minX": CORE[0], "maxX": CORE[1], "minZ": CORE[2], "maxZ": CORE[3]},
        "grid": {"minX": GX0, "minZ": GZ0, "step": GRID, "cols": cols, "rows": rows},
        "osmDate": raw.get("osm3s", {}).get("timestamp_osm_base", ""),
        "buildings": buildings, "entrances": entrances, "roads": roads, "paths": paths, "rails": rails,
        "areas": areas, "fords": fords, "passages": passages, "trees": trees, "shuttle": shuttle,
    }
    p = os.path.join(ROOT, "src/data/region.json")
    json.dump(out, open(p, "w"), separators=(",", ":"))
    with open(os.path.join(ROOT, "src/data/region.bin"), "wb") as f:
        f.write(np.round(h * 100).astype("<i2").tobytes())
        f.write(np.round(canopy).astype("u1").tobytes())
    print({k: len(v) for k, v in out.items() if isinstance(v, list)}, f"{os.path.getsize(p) / 1e6:.2f} MB", cols, rows, "h", h.min(), h.max())
    named = {}
    for b in buildings:
        if b.get("c"):
            named.setdefault(b["c"], []).append(b.get("n", "?"))
    print({k: (len(v), sum(n == "?" for n in v)) for k, v in named.items()})


if __name__ == "__main__":
    main()
