#!/usr/bin/env python3
"""
Builds 1:1 local-meter Three.js campus data for Olin College of Engineering
from real OpenStreetMap geometry + Open-Meteo real elevation DEM.
"""
import json
import math
import os
import time
import urllib.request
import xml.etree.ElementTree as ET

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OSM_PATH = os.path.join(ROOT, "data", "olin_osm.xml")
ELEV_CACHE = os.path.join(ROOT, "data", "elevation_grid.json")
OUT_PATH = os.path.join(ROOT, "src", "data", "campusData.json")

# Center on Olin's Oval ("The O")
ORIGIN_LAT = 42.29322
ORIGIN_LON = -71.26360
METERS_PER_DEG_LAT = 111320.0
METERS_PER_DEG_LON = 111320.0 * math.cos(math.radians(ORIGIN_LAT))

# Simulation world bounds in meters relative to The Oval
MIN_X, MAX_X = -380.0, 480.0
MIN_Z, MAX_Z = -320.0, 500.0

# OSM footways (paving stones) that together trace the elliptical Oval ring
OVAL_RING_WAY_IDS = ("42527191", "1042557972")

# The twin granite stair flights that drop from the flagpole plaza on the O down toward
# Milas walkway and the residence halls (OSM highway=steps). The DEM is ~35 m per cell, so
# it smears the O's terrace into a gentle slope (~0.6 m across these stairs). The real
# flights have ~15 risers (~2.6 m), so we lift the O side of the stairs by O_TERRACE_LIFT.
O_STAIR_WAY_IDS = ("42527194", "42527197")
O_TERRACE_LIFT = 2.0
O_TERRACE_FADE = (120.0, 220.0)  # lift fades out laterally between these distances (m)


def latlon_to_xz(lat: float, lon: float):
    x = (lon - ORIGIN_LON) * METERS_PER_DEG_LON
    z = -(lat - ORIGIN_LAT) * METERS_PER_DEG_LAT
    return round(x, 2), round(z, 2)


def xz_to_latlon(x: float, z: float):
    lat = ORIGIN_LAT - (z / METERS_PER_DEG_LAT)
    lon = ORIGIN_LON + (x / METERS_PER_DEG_LON)
    return lat, lon


def in_bounds(x: float, z: float, pad: float = 40.0) -> bool:
    return (MIN_X - pad) <= x <= (MAX_X + pad) and (MIN_Z - pad) <= z <= (MAX_Z + pad)


def polygon_area(pts):
    if len(pts) < 3:
        return 0.0
    s = 0.0
    for i in range(len(pts)):
        x1, z1 = pts[i]
        x2, z2 = pts[(i + 1) % len(pts)]
        s += x1 * z2 - x2 * z1
    return abs(s) * 0.5


def convex_hull(points):
    """Andrew's monotone chain; returns hull vertices in order."""
    pts = sorted(set((p[0], p[1]) for p in points))
    if len(pts) < 3:
        return [list(p) for p in pts]

    def cross(o, a, b):
        return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])

    lower, upper = [], []
    for p in pts:
        while len(lower) >= 2 and cross(lower[-2], lower[-1], p) <= 0:
            lower.pop()
        lower.append(p)
    for p in reversed(pts):
        while len(upper) >= 2 and cross(upper[-2], upper[-1], p) <= 0:
            upper.pop()
        upper.append(p)
    return [list(p) for p in lower[:-1] + upper[:-1]]


def fetch_elevation_grid():
    if os.path.exists(ELEV_CACHE):
        with open(ELEV_CACHE, "r") as f:
            return json.load(f)

    cols, rows = 25, 25
    coords = []
    for r in range(rows):
        fz = r / (rows - 1)
        z = MIN_Z + fz * (MAX_Z - MIN_Z)
        for c in range(cols):
            fx = c / (cols - 1)
            x = MIN_X + fx * (MAX_X - MIN_X)
            lat, lon = xz_to_latlon(x, z)
            coords.append((lat, lon))

    raw_elevs = []
    batch_size = 90
    for i in range(0, len(coords), batch_size):
        batch = coords[i : i + batch_size]
        lats = ",".join(f"{lat:.6f}" for lat, _ in batch)
        lons = ",".join(f"{lon:.6f}" for _, lon in batch)
        url = f"https://api.open-meteo.com/v1/elevation?latitude={lats}&longitude={lons}"
        req = urllib.request.Request(url, headers={"User-Agent": "OlinSimulatorBuilder/1.0"})
        with urllib.request.urlopen(req, timeout=20) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
            raw_elevs.extend(payload["elevation"])
        time.sleep(0.15)

    # 2D Gaussian-like smoothing (2 passes of 3x3 kernel) to remove 1m integer DEM quantization
    grid = [raw_elevs[r * cols : (r + 1) * cols] for r in range(rows)]
    for _ in range(2):
        nxt = [[0.0] * cols for _ in range(rows)]
        for r in range(rows):
            for c in range(cols):
                acc = 0.0
                wsum = 0.0
                for dr in (-1, 0, 1):
                    for dc in (-1, 0, 1):
                        rr = max(0, min(rows - 1, r + dr))
                        cc = max(0, min(cols - 1, c + dc))
                        w = 4.0 if (dr == 0 and dc == 0) else (2.0 if (dr == 0 or dc == 0) else 1.0)
                        acc += grid[rr][cc] * w
                        wsum += w
                nxt[r][c] = acc / wsum
        grid = nxt

    # Compute Oval center elevation to use as baseline reference (y = 0 at The Oval)
    flat = [round(grid[r][c], 2) for r in range(rows) for c in range(cols)]
    # Sample center cell
    center_fx = (0.0 - MIN_X) / (MAX_X - MIN_X)
    center_fz = (0.0 - MIN_Z) / (MAX_Z - MIN_Z)
    cr = int(round(center_fz * (rows - 1)))
    cc = int(round(center_fx * (cols - 1)))
    base_elev = round(grid[cr][cc], 2)

    data = {
        "minX": MIN_X,
        "maxX": MAX_X,
        "minZ": MIN_Z,
        "maxZ": MAX_Z,
        "cols": cols,
        "rows": rows,
        "baseElev": base_elev,
        "values": [round(v - base_elev, 2) for v in flat],
    }
    with open(ELEV_CACHE, "w") as f:
        json.dump(data, f)
    print(f"Fetched & smoothed {cols}x{rows} elevation grid (Oval base={base_elev}m, min={min(data['values'])}m, max={max(data['values'])}m)")
    return data


def classify_building(name: str, tags: dict, cx: float, cz: float):
    n = (name or "").strip()
    if n == "Milas Hall":
        return "olin_milas", 4, 16.5, "sloped_canopy"
    if n == "Miller Academic Center":
        return "olin_ac", 4, 17.5, "clerestory"
    if n == "Campus Center":
        return "olin_cc", 4, 16.0, "cantilever"
    if n == "West Hall":
        return "olin_dorm", 4, 15.2, "pitched_dorm"
    if n == "East Hall":
        return "olin_dorm", 4, 15.6, "pitched_dorm"
    if n == "Large Project Building":
        return "olin_lpb", 1, 7.2, "gable_industrial"
    if n in ("Edison", "Tesla", "Curie", "DaVinci", "Curtis"):
        lv = int(tags.get("building:levels", "2")) if tags.get("building:levels", "").isdigit() else 2
        return "olin_south", lv, max(6.5, lv * 3.8), "flat"
    if n == "Babson Skating Center":
        return "babson_arena", 2, 10.5, "barrel"
    if "Babson" in n or cz < -110 or n in (
        "Mandell Family Hall", "Coleman Hall", "Keith Hall", "Pietz Hall",
        "Van Winkle Hall", "Putney Hall", "McCullough Hall"
    ):
        lv = int(tags.get("building:levels", "3")) if tags.get("building:levels", "").isdigit() else 3
        return "babson", lv, lv * 3.8 + 1.5, "hip"
    if tags.get("building") == "shed":
        return "shed", 1, 3.6, "gable"
    if tags.get("building") == "commercial":
        return "neighbor_commercial", 2, 9.0, "flat"
    lv = int(tags.get("building:levels", "2")) if tags.get("building:levels", "").isdigit() else 2
    return "neighbor", lv, max(6.0, lv * 3.4), "hip"


def main():
    os.makedirs(os.path.dirname(OUT_PATH), exist_ok=True)
    elevation = fetch_elevation_grid()

    tree = ET.parse(OSM_PATH)
    root = tree.getroot()

    nodes = {}
    tagged_nodes = {}
    for n in root.findall("node"):
        nid = n.attrib["id"]
        lat = float(n.attrib["lat"])
        lon = float(n.attrib["lon"])
        tags = {t.attrib["k"]: t.attrib["v"] for t in n.findall("tag")}
        nodes[nid] = (lat, lon)
        if tags:
            tagged_nodes[nid] = (lat, lon, tags)

    buildings = []
    roads = []
    paths = []
    areas = []
    olin_boundary = []

    for w in root.findall("way"):
        wid = w.attrib["id"]
        nds = [nd.attrib["ref"] for nd in w.findall("nd")]
        tags = {t.attrib["k"]: t.attrib["v"] for t in w.findall("tag")}
        pts = [latlon_to_xz(*nodes[nid]) for nid in nds if nid in nodes]
        if len(pts) < 2:
            continue

        # Check if any point is inside our simulation bounds
        if not any(in_bounds(x, z, pad=25.0) for x, z in pts):
            continue

        # Olin campus boundary
        if tags.get("name") == "Olin College of Engineering" and tags.get("amenity") == "college":
            olin_boundary = pts[:-1] if pts[0] == pts[-1] else pts
            continue

        # Buildings
        if "building" in tags and len(pts) >= 4:
            poly = pts[:-1] if pts[0] == pts[-1] else pts
            area = polygon_area(poly)
            if area < 12.0:
                continue
            cx = round(sum(p[0] for p in poly) / len(poly), 2)
            cz = round(sum(p[1] for p in poly) / len(poly), 2)
            if not in_bounds(cx, cz, pad=10.0):
                continue
            name = tags.get("name", "")
            category, levels, height, roof_style = classify_building(name, tags, cx, cz)
            buildings.append({
                "id": wid,
                "name": name,
                "category": category,
                "levels": levels,
                "height": round(height, 2),
                "roofStyle": roof_style,
                "center": [cx, cz],
                "area": round(area, 1),
                "polygon": poly,
            })
            continue

        # Roads & Paths
        if "highway" in tags:
            hw = tags["highway"]
            # Clip points moderately so roads stay near campus
            clipped = [p for p in pts if in_bounds(p[0], p[1], pad=60.0)]
            if len(clipped) < 2:
                continue
            if hw in ("primary", "secondary", "tertiary", "residential", "unclassified", "service"):
                width = 9.5 if hw == "primary" else (6.8 if hw == "residential" else 4.4)
                roads.append({
                    "id": wid,
                    "name": tags.get("name", ""),
                    "kind": hw,
                    "width": width,
                    "points": clipped,
                })
            elif hw in ("footway", "path", "pedestrian", "steps", "track", "cycleway"):
                width = 2.6 if hw in ("footway", "pedestrian", "steps") else (3.0 if hw == "track" else 1.8)
                paths.append({
                    "id": wid,
                    "name": tags.get("name", ""),
                    "kind": hw,
                    "width": width,
                    "points": clipped,
                })
            continue

        # Areas: parking, pitches, gardens, parks, wetlands, pools
        poly = pts[:-1] if (len(pts) >= 4 and pts[0] == pts[-1]) else None
        if poly and len(poly) >= 3:
            area = polygon_area(poly)
            cx = round(sum(p[0] for p in poly) / len(poly), 2)
            cz = round(sum(p[1] for p in poly) / len(poly), 2)
            if not in_bounds(cx, cz, pad=20.0):
                continue
            kind = None
            if tags.get("amenity") == "parking":
                kind = "parking"
            elif tags.get("leisure") == "pitch":
                sport = tags.get("sport", "")
                if sport == "tennis":
                    kind = "tennis"
                elif sport == "baseball" or sport == "softball":
                    kind = "baseball"
                elif sport == "basketball":
                    kind = "basketball"
                else:
                    kind = "grass_pitch"
            elif tags.get("leisure") == "garden":
                kind = "wildflower"
            elif tags.get("leisure") == "park":
                kind = "park"
            elif tags.get("leisure") == "swimming_pool":
                kind = "pool"
            elif tags.get("natural") == "wetland":
                kind = "wetland"

            if kind and area >= 15.0:
                areas.append({
                    "id": wid,
                    "name": tags.get("name", ""),
                    "kind": kind,
                    "sport": tags.get("sport", ""),
                    "center": [cx, cz],
                    "area": round(area, 1),
                    "polygon": poly,
                })

    # Locate exact OSM building centers & special nodes for landmarks
    bldg_by_name = {b["name"]: b for b in buildings if b["name"]}

    disc_golf_xz = [82.0, -99.0]
    secret_spot_xz = [160.0, 63.0]
    for nid, (lat, lon, tags) in tagged_nodes.items():
        if tags.get("name") == "Olin Disc Golf Course Start":
            disc_golf_xz = list(latlon_to_xz(lat, lon))
        elif tags.get("name") == '"Secret Spot"':
            secret_spot_xz = list(latlon_to_xz(lat, lon))

    # The Oval is the elliptical paving-stone footway ring (two OSM ways) wrapped by
    # Milas Hall, the Academic Center and the Campus Center. Derive its real center and
    # outline from that ring instead of guessing.
    ring_ways = {p["id"]: p["points"] for p in paths if p["id"] in OVAL_RING_WAY_IDS}
    if len(ring_ways) == len(OVAL_RING_WAY_IDS):
        oval_ring = list(ring_ways[OVAL_RING_WAY_IDS[0]])
        oval_ring += ring_ways[OVAL_RING_WAY_IDS[1]][1:]
        rxs = [p[0] for p in oval_ring]
        rzs = [p[1] for p in oval_ring]
        oval_x = round((min(rxs) + max(rxs)) / 2, 1)
        oval_z = round((min(rzs) + max(rzs)) / 2, 1)
    else:
        oval_ring = []
        oval_x, oval_z = -27.4, -26.2

    def approach(name, dist, fallback, target=None):
        """Point `dist` meters outside a building, on the wall closest to `target` (default: The Oval)."""
        tx, tz = target if target else (oval_x, oval_z)
        b = bldg_by_name.get(name)
        if not b:
            return fallback
        poly = b["polygon"]
        best = None
        for i in range(len(poly)):
            ax, az = poly[i]
            bx, bz = poly[(i + 1) % len(poly)]
            for k in range(9):
                t = k / 8
                mx, mz = ax + (bx - ax) * t, az + (bz - az) * t
                dd = math.hypot(mx - tx, mz - tz)
                if best is None or dd < best[0]:
                    best = (dd, mx, mz)
        _, mx, mz = best
        dx, dz = tx - mx, tz - mz
        ln = math.hypot(dx, dz) or 1.0
        return [round(mx + dx / ln * dist, 1), round(mz + dz / ln * dist, 1)]

    # The Great Lawn: the open fields below the residence halls that frame the "long vistas"
    # seen through the gaps between the Oval buildings. Use the hull of the two OSM grass pitches.
    lawn_pts = []
    for a in areas:
        if a["kind"] == "grass_pitch" and not a["name"] and 0 < a["center"][0] < 200 and 150 < a["center"][1] < 280:
            lawn_pts.extend(a["polygon"])
    great_lawn = convex_hull(lawn_pts) if len(lawn_pts) >= 3 else []
    if great_lawn:
        lawn_x = round(sum(p[0] for p in great_lawn) / len(great_lawn), 1)
        lawn_z = round(sum(p[1] for p in great_lawn) / len(great_lawn), 1)
    else:
        lawn_x, lawn_z = 90.0, 205.0

    # Real elevation gain from Great Plain Ave up Olin Way to the Oval (from the DEM)
    def elev_at(x, z):
        g = elevation
        fx = (x - g["minX"]) / (g["maxX"] - g["minX"]) * (g["cols"] - 1)
        fz = (z - g["minZ"]) / (g["maxZ"] - g["minZ"]) * (g["rows"] - 1)
        c0, r0 = max(0, min(g["cols"] - 2, int(fx))), max(0, min(g["rows"] - 2, int(fz)))
        tx, tz = fx - c0, fz - r0
        v = lambda r, c: g["values"][r * g["cols"] + c]
        top = v(r0, c0) * (1 - tx) + v(r0, c0 + 1) * tx
        bot = v(r0 + 1, c0) * (1 - tx) + v(r0 + 1, c0 + 1) * tx
        return top * (1 - tz) + bot * tz

    # The O terrace: everything on the O side of the twin stairs sits O_TERRACE_LIFT higher,
    # ramping linearly across the stair run. Mirrored exactly by CampusGeo.getElevation.
    o_terrace = None
    stair_ways = [p["points"] for p in paths if p["id"] in O_STAIR_WAY_IDS]
    if len(stair_ways) == len(O_STAIR_WAY_IDS):
        tops, bots = [], []
        for pts in stair_ways:
            a, b = pts[0], pts[-1]
            # The top end is the one nearer The Oval
            if math.hypot(a[0] - oval_x, a[1] - oval_z) < math.hypot(b[0] - oval_x, b[1] - oval_z):
                a, b = b, a
            bots.append(a)
            tops.append(b)
        top = [sum(p[0] for p in tops) / len(tops), sum(p[1] for p in tops) / len(tops)]
        bot = [sum(p[0] for p in bots) / len(bots), sum(p[1] for p in bots) / len(bots)]
        ax, az = top[0] - bot[0], top[1] - bot[1]
        run = math.hypot(ax, az)
        o_terrace = {
            "wayIds": list(O_STAIR_WAY_IDS),
            "top": [round(top[0], 2), round(top[1], 2)],
            "axis": [round(ax / run, 4), round(az / run, 4)],
            "run": round(run, 2),
            "lift": O_TERRACE_LIFT,
            "center": [round((top[0] + bot[0]) / 2, 2), round((top[1] + bot[1]) / 2, 2)],
            "fade": list(O_TERRACE_FADE),
        }

    def terrace_lift(x, z):
        t = o_terrace
        if not t:
            return 0.0
        s = (x - t["top"][0]) * t["axis"][0] + (z - t["top"][1]) * t["axis"][1]
        k = max(0.0, min(1.0, (s + t["run"]) / t["run"]))
        r = math.hypot(x - t["center"][0], z - t["center"][1])
        f0, f1 = t["fade"]
        fade = 1.0 if r <= f0 else (0.0 if r >= f1 else 1.0 - (r - f0) / (f1 - f0))
        return t["lift"] * k * fade

    dem_elev_at = elev_at

    def elev_at(x, z):
        return dem_elev_at(x, z) + terrace_lift(x, z)

    olin_way_gain = round(elev_at(oval_x, oval_z) - elev_at(-66.0, 465.0))

    mh_front = approach("Milas Hall", 6, [-41.1, 6.8])
    ac_front = approach("Miller Academic Center", 5, [-45.0, -41.0])
    cc_front = approach("Campus Center", 6, [-5.3, -17.3])
    wh_front = approach("West Hall", 6, [26.3, 9.1])
    eh_front = approach("East Hall", 6, [84.5, 49.2])

    def spawn_from(pos, dist=7.0, toward=None):
        tx, tz = toward if toward else (oval_x, oval_z)
        dx, dz = tx - pos[0], tz - pos[1]
        ln = math.hypot(dx, dz) or 1.0
        return [round(pos[0] + dx / ln * dist, 1), round(pos[1] + dz / ln * dist, 1)]

    landmarks = [
        {
            "id": "oval",
            "name": "The Oval (\"The O\")",
            "shortName": "The O",
            "category": "Campus Heart",
            "position": [oval_x, oval_z],
            "spawn": [round(oval_x + 18, 1), round(oval_z + 26, 1)],
            "radius": 30,
            "tagline": "The oval lawn on the campus high point, ringed by MAC, Milas & CC.",
            "description": "Perry Dean Rogers set Olin's academic core on the highest ground of the site: Milas Hall, the Miller Academic Center and the Campus Center wrap this oval lawn and turn their glass walls toward it. Students just call it \"the O\". Club fairs, the SIBB barbecue, Spring Formal, Expo and the Commencement celebration all happen here, often under a big white tent.",
            "funFact": "The paving-stone ring you are standing on is traced straight from OpenStreetMap, so this Oval is the real shape and size."
        },
        {
            "id": "milas",
            "name": "Milas Hall (MH)",
            "shortName": "Milas Hall",
            "category": "Library, Offices & Auditorium",
            "position": mh_front,
            "spawn": spawn_from(mh_front),
            "radius": 20,
            "tagline": "The Library, Norden Auditorium, the campus store and the President's office.",
            "description": "Milas Hall holds the administrative and President's offices, the campus store, the Olin Library (home of SLAC every Wednesday night) and Norden Auditorium, where FWOP and Powerchords perform. It was one of the first buildings finished in 2002.",
            "funFact": "It opened as the \"Olin Center\" and was renamed for Lawrence W. Milas, the F. W. Olin Foundation president widely credited as Olin's founder."
        },
        {
            "id": "ac",
            "name": "Miller Academic Center (MAC)",
            "shortName": "Academic Center",
            "category": "Studios, Labs & Shops",
            "position": ac_front,
            "spawn": spawn_from(ac_front),
            "radius": 20,
            "tagline": "Studios, labs, the machine shop, and Expo every semester.",
            "description": "Four floors of classrooms and design studios (27 in all, including the Harris Prototyping Studio), a 3,450 sq ft machine shop, laser, welding, CNC and wood shops, a 3D Print Studio, an Electronics Studio, and bio and chem labs. At the end of every semester Expo fills these halls with student projects.",
            "funFact": "Renamed in June 2020 for founding president Rick Miller (1999–2020). Some Oliners have long called it the \"Ant Farm\"."
        },
        {
            "id": "cc",
            "name": "Campus Center (CC)",
            "shortName": "Campus Center",
            "category": "Dining & Student Life",
            "position": cc_front,
            "spawn": spawn_from(cc_front),
            "radius": 20,
            "tagline": "The dining hall, mailroom, Jam Room and the bleacher stair.",
            "description": "77,000 sq ft over three levels, completed in 2003. The ground floor facing the dorms has the mailroom and a convenience store. The main floor holds the servery and Olin's only dining hall. Upstairs are The Common, the Crescent Rooms and a balcony over the dining hall, and the lower level has the Jam Room and Pool Room.",
            "funFact": "An indoor \"bleacher\" stair climbs from the residence-hall side up to the O, and a big window shows off the campus heating plant."
        },
        {
            "id": "west_hall",
            "name": "West Hall (WH)",
            "shortName": "West Hall",
            "category": "Residence Hall",
            "position": wh_front,
            "spawn": spawn_from(wh_front),
            "radius": 20,
            "tagline": "Mostly first- and second-years, just off the O.",
            "description": "Built in 2002 for the first full entering class. Four floors of mostly double rooms (each with a private bathroom), plus some triples and singles. It has floor lounges, a community kitchen, a Freecycle room and three \"Anti Lounges\".",
            "funFact": "Olin's 30 Partners spent 2001–02 in temporary modular housing. West Hall was ready for the Class of 2006 when it arrived in August 2002."
        },
        {
            "id": "east_hall",
            "name": "East Hall (EH)",
            "shortName": "East Hall",
            "category": "Residence Hall",
            "position": eh_front,
            "spawn": spawn_from(eh_front),
            "radius": 20,
            "tagline": "Upperclass suites, team rooms and grand pianos downstairs.",
            "description": "Finished in fall 2005 and home mostly to juniors and seniors. Four floors of seven-bedroom suites plus standalone rooms and team rooms. The lower level has music practice rooms with grand pianos, a fitness room and a rec-equipment room.",
            "funFact": "Together West and East Hall hold 262 rooms, and almost every Olin student lives on campus."
        },
        {
            "id": "lpb",
            "name": "Large Project Building (LPB)",
            "shortName": "LPB",
            "category": "High-Bay Fabrication",
            "position": [-100.0, -34.0],
            "spawn": [-104.0, -24.0],
            "radius": 20,
            "tagline": "High bays for Baja, Electric Motorsports and Design/Build/Fly.",
            "description": "A 6,800 sq ft shop behind the Academic Center with four high-bay spaces and 14-foot roll-up doors, a machine shop, a composites and spray-paint bay, a 2,000 lb crane, an 18-foot test pool, and a forge for the Blacksmithing Club.",
            "funFact": "Press [V] to take out the Olin Baja buggy. The real team builds an off-road car for SAE Baja competitions."
        },
        {
            "id": "great_lawn",
            "name": "The Great Lawn",
            "shortName": "Great Lawn",
            "category": "Fields & Vistas",
            "position": [lawn_x, lawn_z],
            "spawn": [round(lawn_x - 20, 1), round(lawn_z - 24, 1)],
            "radius": 40,
            "tagline": "Open fields below the residence halls.",
            "description": "Olin's history book describes the gaps between the Oval buildings as framing \"long vistas over the Great Lawn and the wooded slopes.\" These open fields host pick-up games, Olin Ultimate practice and outdoor events.",
            "funFact": "The field outlines here are the two grass pitches mapped in OpenStreetMap."
        },
        {
            "id": "parcel_b",
            "name": "Parcel B Woods",
            "shortName": "Parcel B",
            "category": "Campus Woods",
            "position": [225.0, 145.0],
            "spawn": [210.0, 138.0],
            "radius": 28,
            "tagline": "Undeveloped woods and wetlands on the campus edge.",
            "description": "Students call this undeveloped land \"Parcel B\". Much of Olin's 70-acre site is wooded slope and wetland, and the historic Sudbury Aqueduct and a gas pipeline cross the property. (The campfire ring here is a simulator addition.)",
            "funFact": "Switch to Night mode to see the campfire glow through the pines."
        },
        {
            "id": "disc_golf",
            "name": "Olin Disc Golf Course",
            "shortName": "Disc Golf",
            "category": "Recreation",
            "position": [round(disc_golf_xz[0], 1), round(disc_golf_xz[1], 1)],
            "spawn": [round(disc_golf_xz[0] - 8, 1), round(disc_golf_xz[1] + 8, 1)],
            "radius": 18,
            "tagline": "A 2,200-ft, 9-hole course listed with the PDGA.",
            "description": "The first tee is positioned from its real OpenStreetMap node. The PDGA listing describes Lightning DB5 baskets, grass tees, flat terrain and scattered foliage: five holes under 300 ft and four between 300 and 400 ft.",
            "funFact": "Total course length is 2,200 feet. Watch out for drives toward Lot B!"
        },
        {
            "id": "secret_spot",
            "name": "\"Secret Spot\"",
            "shortName": "Secret Spot",
            "category": "OpenStreetMap Easter Egg",
            "position": [round(secret_spot_xz[0], 1), round(secret_spot_xz[1], 1)],
            "spawn": [round(secret_spot_xz[0] - 6, 1), round(secret_spot_xz[1] + 6, 1)],
            "radius": 14,
            "tagline": "A one-car parking space someone mapped as \"Secret Spot\".",
            "description": "This is a real OpenStreetMap node: a single parking space (capacity: 1) off East Drive, named \"Secret Spot\" with the quotes included.",
            "funFact": "Only campus cartographers and late-night explorers ever find this spot."
        },
        {
            "id": "olin_way",
            "name": "1000 Olin Way Entrance",
            "shortName": "Olin Way",
            "category": "Campus Gateway",
            "position": [-66.0, 445.0],
            "spawn": [-64.0, 420.0],
            "radius": 28,
            "tagline": f"About {olin_way_gain} m of climb from Great Plain Ave up to the O.",
            "description": f"Olin Way leaves Great Plain Avenue (Route 135) in Needham and climbs past Lot D and the athletic fields toward Lot A and Milas Hall. The elevation data puts the O roughly {olin_way_gain} m above the entrance. The founders deliberately put the campus on the western high ground beside Babson.",
            "funFact": "Needham Town Meeting granted a height exemption so Olin could build taller buildings with smaller footprints and leave more land open."
        },
        {
            "id": "babson_border",
            "name": "Babson Border",
            "shortName": "Babson Border",
            "category": "Babson–Olin–Wellesley",
            "position": [16.0, -145.0],
            "spawn": [16.0, -125.0],
            "radius": 24,
            "tagline": "Walkways into Babson College, Olin's next-door BOW partner.",
            "description": "Olin bought its roughly 70 acres from Babson and sited the campus as close to Babson as it could, with walkways linking the two. Through the Babson–Olin–Wellesley (BOW) collaboration, Oliners cross-register for classes and join shared clubs.",
            "funFact": "Olin sits on the Needham side of the Needham–Wellesley town line, while most of Babson is in Wellesley."
        },
    ]

    # Design Nature collectibles: first-year students build bio-inspired jumping toys
    hoppers = [
        {"id": "h1", "name": "Click-Beetle Jumper", "hint": "On the O lawn, near the Milas side", "position": [round(oval_x - 6, 1), round(oval_z + 10, 1)]},
        {"id": "h2", "name": "Back Loop Hopper", "hint": "On the footpath loop behind West Hall & East Hall", "position": [123.0, -11.0]},
        {"id": "h3", "name": "MAC–CC Gap Hopper", "hint": "In the gap between the MAC and Campus Center, toward Babson", "position": [-5.0, -84.0]},
        {"id": "h4", "name": "LPB High-Bay Hopper", "hint": "In front of the Large Project Building", "position": [-96.0, -30.0]},
        {"id": "h5", "name": "West–East Breezeway Hopper", "hint": "Between West Hall & East Hall", "position": [68.0, 48.0]},
        {"id": "h6", "name": "Great Lawn Glider Hopper", "hint": "Middle of the Great Lawn", "position": [lawn_x, lawn_z]},
        {"id": "h7", "name": "Parcel B Pine Hopper", "hint": "By the campfire ring in Parcel B", "position": [220.0, 152.0]},
        {"id": "h8", "name": "Wildflower Patch Hopper", "hint": "The wildflower patch south of Milas", "position": [13.0, 76.0]},
    ]

    # Olin traditions — each verified against Olin sources (olin.edu, the Olin history book,
    # the student handbook, Frankly Speaking). Placed where they actually happen.
    def at_building(name, target, fallback):
        pos = approach(name, 5, fallback, target=target)
        return pos, approach(name, 11, fallback, target=target)

    def on_the_o(dx, dz):
        pos = [round(oval_x + dx, 1), round(oval_z + dz, 1)]
        return pos, spawn_from(pos, -6.0)

    tradition_spots = {
        "tent_on_the_o": on_the_o(3, -4),
        "expo": on_the_o(-22, 6),
        "oco": on_the_o(21, -10),
        "snowball_fight": on_the_o(-9, 24),
        "sibb": on_the_o(-22, 18),
        "club_fair": on_the_o(11, -24),
        "slac": at_building("Milas Hall", (10.0, 40.0), [0.0, 40.0]),
        "candidates_weekend": at_building("Milas Hall", (-120.0, 40.0), [-80.0, 40.0]),
        "honor_code": at_building("Campus Center", (45.0, 5.0), [40.0, -10.0]),
        "serv_auction": at_building("Campus Center", (25.0, -130.0), [20.0, -100.0]),
        "build_week": at_building("Large Project Building", (-140.0, -60.0), [-120.0, -60.0]),
        "partner_year": at_building("West Hall", (60.0, 80.0), [60.0, 52.0]),
    }

    traditions = [
        {
            "id": "tent_on_the_o",
            "name": "Commencement & the 15 Words",
            "when": "Every May",
            "where": "The O",
            "prop": "tent",
            "description": "At every Commencement since the first one in May 2006, each graduate writes a 15-word statement, and a recent alum reads it aloud as they cross the stage. The celebration afterward is held under a big white tent on the O, and the same kind of tent goes up for Spring Formal.",
            "funFact": "In March 2020, when COVID cancelled the real thing, seniors held \"Fauxmencement\" on the O in trash-bag gowns and origami caps."
        },
        {
            "id": "expo",
            "name": "Expo",
            "when": "End of every semester",
            "where": "Miller Academic Center & the O",
            "prop": "expo",
            "description": "Since 2004, every student shows their semester's project work at Expo, Olin's showcase. It fills the Academic Center and spills into a tent on the O. In spring, seniors present their SCOPE capstones at the SCOPE Summit.",
            "funFact": "SCOPE (Senior Capstone Program in Engineering) started in 2005. Company-sponsored senior teams work on it all year in the MAC studios."
        },
        {
            "id": "oco",
            "name": "OCO in the O",
            "when": "Concerts, Expo & admissions weekends",
            "where": "The O & Norden Auditorium",
            "prop": "orchestra",
            "description": "The Olin Conductorless Orchestra was founded in 2002 by Professor Diana Dabby. With 12–22 players and no conductor, the musicians make every interpretive decision together, and it is also a one-credit course. It sometimes plays outdoors on the O.",
            "funFact": "Look closely: the conductor's podium here is empty on purpose."
        },
        {
            "id": "snowball_fight",
            "name": "First-Snow Beach Snowball Fight",
            "when": "The first real snowfall",
            "where": "The O",
            "prop": "snowball",
            "description": "When the first proper snow of the year lands, Oliners run out onto the O in beach clothes for a giant snowball fight. Olin's own blog calls it a campus tradition.",
            "funFact": "Switch the season to Winter to see the snowball stockpile."
        },
        {
            "id": "sibb",
            "name": "SIBB Barbecue",
            "when": "Orientation, late August",
            "where": "The O",
            "prop": "grill",
            "description": "During orientation, returning students welcome the new first-years with a family-style barbecue dinner out on the O.",
            "funFact": "Olin is small enough that this one dinner is a real chance to meet a big slice of the school."
        },
        {
            "id": "club_fair",
            "name": "Club Fair",
            "when": "Start of each semester",
            "where": "Around the O",
            "prop": "club_tables",
            "description": "Club tables line the O: Olin Rocketry, Olin Electric Motorsports, Baja, Combat Robotics, FWOP (the Franklin W. Olin Players), the Unicycle Club, Fire Arts, the Blacksmithing Club, the café club ACRONYM, and many more.",
            "funFact": "Olin Rocketry flew a high-power rocket to 10,000 ft in 2021."
        },
        {
            "id": "slac",
            "name": "SLAC: Stay Late and Create",
            "when": "Wednesdays, 8 PM",
            "where": "The Library, Milas Hall",
            "prop": "banner",
            "description": "Every Wednesday night the Library in Milas Hall turns into SLAC: maker workshops, music, food and whatever side project you bring.",
            "funFact": "Bring a half-finished project, or just come for the food and the music."
        },
        {
            "id": "candidates_weekend",
            "name": "Candidates' Weekend",
            "when": "Late winter",
            "where": "Across campus",
            "prop": "design_challenge",
            "description": "In the second stage of Olin admissions, a couple of hundred finalists spend a weekend on campus. It opens with a team Design Challenge that current students design and run. The first Candidates' Weekend was in March 2001, before there were any regular students.",
            "funFact": "The OCO often performs for candidates and their families."
        },
        {
            "id": "honor_code",
            "name": "The Honor Code",
            "when": "Signed in your first year",
            "where": "Everywhere",
            "prop": "banner",
            "description": "The Olin Partners wrote the Honor Code, and every student signs it in their first year. It has five clauses: Integrity, Respect for Others, Passion for the Welfare of Olin, Openness to Change, and Do Something.",
            "funFact": "Frankly Speaking, the unofficial student paper (\"FREE, AS IN BEER\"), has run Honor Board MadLibs."
        },
        {
            "id": "serv_auction",
            "name": "SERV Auction",
            "when": "Once a year",
            "where": "Campus Center",
            "prop": "banner",
            "description": "SERV is Olin's community-service student board, and its auction is its biggest event of the year. The community bids on donated items to raise money for charity.",
            "funFact": "One year the auction raised $10,300."
        },
        {
            "id": "build_week",
            "name": "Build Week",
            "when": "January, the week before classes",
            "where": "Shops & across campus",
            "prop": "lumber",
            "description": "Students come back a week early in January to work on projects that improve campus, and they screen-print the Build Week T-shirt. It began in January 2020, building on the earlier \"Build Days\".",
            "funFact": "The LPB shops, crane and forge make it the natural staging area."
        },
        {
            "id": "partner_year",
            "name": "The Partner Year",
            "when": "2001–2002",
            "where": "Olin's founding year",
            "prop": "banner",
            "description": "On August 23, 2001, thirty \"Olin Partners\" arrived to co-design the curriculum before there was a curriculum. They built a 95-step Rube Goldberg alarm clock and a golf-ball cannon, and they chose the Phoenix as mascot. With the Virtual Partners and new admits, they became the Class of 2006, Olin's first graduates.",
            "funFact": "The Phoenix is unofficially called \"Frank\", and it stands for Olin's willingness to reinvent itself."
        },
    ]
    for t in traditions:
        t["position"], t["spawn"] = tradition_spots[t["id"]]
        t["radius"] = 8

    # Assert zero collisions between landmarks/hoppers and building polygons
    def pip(px, pz, poly):
        inside = False
        n = len(poly)
        for i in range(n):
            x1, z1 = poly[i]
            x2, z2 = poly[(i + 1) % n]
            if ((z1 > pz) != (z2 > pz)) and (px < (x2 - x1) * (pz - z1) / (z2 - z1 + 1e-12) + x1):
                inside = not inside
        return inside

    for lm in landmarks:
        for key in ("position", "spawn"):
            px, pz = lm[key]
            for b in buildings:
                assert not pip(px, pz, b["polygon"]), f"Landmark {lm['id']} {key} collides with {b['name']}"
    for h in hoppers:
        px, pz = h["position"]
        for b in buildings:
            assert not pip(px, pz, b["polygon"]), f"Hopper {h['id']} collides with {b['name']}"
    # Hoppers must be spread out: no two within 30 m of each other
    for i, a in enumerate(hoppers):
        for b in hoppers[i + 1:]:
            gap = math.hypot(a["position"][0] - b["position"][0], a["position"][1] - b["position"][1])
            assert gap >= 30.0, f"Hoppers {a['id']} and {b['id']} are only {gap:.1f} m apart"
    for t in traditions:
        for key in ("position", "spawn"):
            px, pz = t[key]
            for b in buildings:
                assert not pip(px, pz, b["polygon"]), f"Tradition {t['id']} {key} collides with {b['name']}"

    output = {
        "origin": {"lat": ORIGIN_LAT, "lon": ORIGIN_LON},
        "bounds": {"minX": MIN_X, "maxX": MAX_X, "minZ": MIN_Z, "maxZ": MAX_Z},
        "ovalCenter": [oval_x, oval_z],
        "ovalRing": oval_ring,
        "greatLawn": great_lawn,
        "elevation": elevation,
        "oTerrace": o_terrace,
        "olinBoundary": olin_boundary,
        "buildings": buildings,
        "roads": roads,
        "paths": paths,
        "areas": areas,
        "landmarks": landmarks,
        "hoppers": hoppers,
        "traditions": traditions,
    }

    with open(OUT_PATH, "w") as f:
        json.dump(output, f, separators=(",", ":"))

    size_kb = os.path.getsize(OUT_PATH) / 1024.0
    print(f"Wrote {OUT_PATH} ({size_kb:.1f} KB)")
    print(f"  Buildings: {len(buildings)} (Olin hero: {sum(1 for b in buildings if b['category'].startswith('olin_'))})")
    print(f"  Roads: {len(roads)}, Paths: {len(paths)}, Areas: {len(areas)}")
    print(f"  Oval center: ({oval_x}, {oval_z}), ring pts: {len(oval_ring)}, Great Lawn: ({lawn_x}, {lawn_z})")
    print(f"  Olin Way climb: {olin_way_gain} m, Traditions: {len(traditions)}")
    for b in buildings:
        if b["category"].startswith("olin_"):
            print(f"    * {b['name']} [{b['category']}] center={b['center']} h={b['height']}m area={b['area']}m2")


if __name__ == "__main__":
    main()
