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

    def bcenter(name, fallback):
        b = bldg_by_name.get(name)
        return b["center"] if b else fallback

    # Find nice approach points right in front of each Olin building (facing The Oval or path!)
    mh_c = bcenter("Milas Hall", [-43.0, 42.0])
    ac_c = bcenter("Miller Academic Center", [-54.0, -45.0])
    cc_c = bcenter("Campus Center", [19.0, -49.0])
    wh_c = bcenter("West Hall", [63.0, 12.0])
    eh_c = bcenter("East Hall", [119.0, 53.0])
    lpb_c = bcenter("Large Project Building", [-101.0, -58.0])

    # Verified open-air Oval center & building plazas (zero overlap with OSM building polygons!)
    oval_x, oval_z = 22.0, 56.0

    landmarks = [
        {
            "id": "oval",
            "name": "The Oval (\"The O\")",
            "shortName": "The Oval",
            "category": "Campus Heart",
            "position": [oval_x, oval_z],
            "spawn": [14.0, 48.0],
            "radius": 28,
            "tagline": "The terraced elliptical heart of Olin College.",
            "description": "Designed by Perry Dean Rogers, all five core Olin buildings arc around this sloped New England green. On sunny afternoons it turns into an open-air living room for hammocks, frisbee, Hopper testing, and spontaneous concerts.",
            "funFact": "Every Olin student walks across the Oval at least 1,000 times before graduation — usually carrying an Arduino or a plate from the Dining Hall."
        },
        {
            "id": "milas",
            "name": "Milas Hall (MH)",
            "shortName": "Milas Hall",
            "category": "Administration & Atrium",
            "position": [-6.0, 42.0],
            "spawn": [0.0, 42.0],
            "radius": 20,
            "tagline": "Gateway to Olin, the Mezzanine, and Nordic-lit Atrium.",
            "description": "Home to the Admissions Office (where Candidates' Weekend begins!), the Mezzanine study couches, Milas Auditorium, and the legendary sunlit atrium stairs where community town halls gather.",
            "funFact": "Named for Lawrence W. Milas, longtime president of the F. W. Olin Foundation who helped launch the college from a blank sheet of paper."
        },
        {
            "id": "ac",
            "name": "Miller Academic Center (AC)",
            "shortName": "Academic Center",
            "category": "Labs & Machine Shop",
            "position": [-26.0, -6.0],
            "spawn": [-20.0, 4.0],
            "radius": 22,
            "tagline": "Where prototypes come alive — and 2 AM PoE boards smoke.",
            "description": "Four floors of studios, QEA classrooms, electronics benches, and the famous ground-floor Machine Shop (mills, lathes, laser cutters, 3D printers, woodshop). At Expo, every hallway turns into a robotics & engineering carnival.",
            "funFact": "Legend says if you whisper 'Does anyone have an M3 locknut?' on 3rd floor AC at midnight, three people immediately appear."
        },
        {
            "id": "cc",
            "name": "Campus Center (CC)",
            "shortName": "Campus Center",
            "category": "Dining & Library",
            "position": [6.0, 10.0],
            "spawn": [6.0, 18.0],
            "radius": 20,
            "tagline": "Dining Hall, Olin Library, Mailroom & The Nook.",
            "description": "The glass-walled Dining Hall overlooks the entire Oval under its cantilevered canopy — acting as a giant family kitchen where students, faculty, and staff eat together. Upstairs sits the Olin Library, home of 'SLAC in the Library' (Stay Late and Create).",
            "funFact": "Because ~99% of Oliners live on campus, announcements at dinner are still one of the fastest communication networks in Needham."
        },
        {
            "id": "west_hall",
            "name": "West Hall (WH)",
            "shortName": "West Hall",
            "category": "Residence Hall",
            "position": [32.0, 28.0],
            "spawn": [28.0, 34.0],
            "radius": 20,
            "tagline": "First-year home base & iconic corner lounges.",
            "description": "Curving along the eastern edge of the Oval, West Hall houses first-years and sophomores with double rooms, sunlit glass lounges, whiteboards covered in QEA math, and easy sprint access to an 8:55 AM lecture in AC.",
            "funFact": "Completed in 2002 as Olin's very first student residence — built right before the inaugural Class of 2006 arrived."
        },
        {
            "id": "east_hall",
            "name": "East Hall (EH)",
            "shortName": "East Hall",
            "category": "Residence Hall",
            "position": [82.0, 62.0],
            "spawn": [76.0, 66.0],
            "radius": 20,
            "tagline": "Upperclassman suites, balconies & Parcel B trailhead.",
            "description": "Suite-style living with common rooms, kitchenettes, team rooms, and woodland views bordering Parcel B. East Hall courtyards host late-night pancake feeds, board game marathons, and guitar sessions.",
            "funFact": "The shortest shortcut from East Hall to Parcel B trails passes right past the infamous 'Secret Spot'."
        },
        {
            "id": "lpb",
            "name": "Large Project Building (LPB)",
            "shortName": "LPB Shop",
            "category": "High-Bay Fabrication",
            "position": [-102.0, -34.0],
            "spawn": [-106.0, -24.0],
            "radius": 22,
            "tagline": "Home of Olin Baja SAE, Formula Electric & big hardware.",
            "description": "High-bay garage tucked behind Miller Academic Center where Olin Baja SAE, Olin Electric Motorsports (OEM), autonomous boats, rockets, and ambitious SCOPE hardware get welded, wired, and test-driven.",
            "funFact": "Press [V] anytime in Olin Simulator to hop into the Olin Baja SAE Buggy and take it for a spin!"
        },
        {
            "id": "great_lawn",
            "name": "The Great Lawn",
            "shortName": "Great Lawn",
            "category": "Recreation & Events",
            "position": [68.0, 175.0],
            "spawn": [54.0, 155.0],
            "radius": 32,
            "tagline": "Ultimate frisbee, volleyball, and Olin Commencement.",
            "description": "Broad open grass fields below East & West Hall overlooking Olin Way. Hosts Ultimate Frisbee pick-up games, outdoor volleyball, rocket launches, and the massive white tents every May for Graduation.",
            "funFact": "Look out for Oliners tossing a glowing frisbee across the grass!"
        },
        {
            "id": "parcel_b",
            "name": "Parcel B & Bonfire Clearing",
            "shortName": "Parcel B",
            "category": "Campus Woods",
            "position": [225.0, 145.0],
            "spawn": [210.0, 138.0],
            "radius": 28,
            "tagline": "Olin's untamed wooded backyard, trails & campfire lore.",
            "description": "An undeveloped forest bordering campus filled with winding student trails, pine groves, hammocks, and the community bonfire clearing. So beloved by alumni that an Olin founder venture fund is literally named Parcel B.",
            "funFact": "Switch to 2 AM Night mode to watch the Parcel B bonfire glow through the pines!"
        },
        {
            "id": "disc_golf",
            "name": "Olin Disc Golf Tee #1",
            "shortName": "Disc Golf",
            "category": "Campus Tradition",
            "position": [round(disc_golf_xz[0], 1), round(disc_golf_xz[1], 1)],
            "spawn": [round(disc_golf_xz[0] - 8, 1), round(disc_golf_xz[1] + 8, 1)],
            "radius": 18,
            "tagline": "Official 9-hole, 2,200-foot campus disc golf course.",
            "description": "Mapped straight from real OpenStreetMap coordinates! Winds across the northern edge of Olin campus and wooded borders with Lightning DB5 baskets and grass tees.",
            "funFact": "Maintained by campus disc golf enthusiasts — watch out for rogue drives near Lot B!"
        },
        {
            "id": "secret_spot",
            "name": "\"Secret Spot\"",
            "shortName": "Secret Spot",
            "category": "Hidden OSM Easter Egg",
            "position": [round(secret_spot_xz[0], 1), round(secret_spot_xz[1], 1)],
            "spawn": [round(secret_spot_xz[0] - 6, 1), round(secret_spot_xz[1] + 6, 1)],
            "radius": 16,
            "tagline": "A real OpenStreetMap node tucked behind East Hall.",
            "description": "You found an actual community-mapped OpenStreetMap Easter egg! Nestled along the wooded edge beside East Drive and Lot B, marked simply as '\"Secret Spot\" (capacity: 1)'.",
            "funFact": "Only true campus cartographers and late-night explorers ever stumble onto this spot."
        },
        {
            "id": "olin_way",
            "name": "1000 Olin Way Entrance",
            "shortName": "Olin Way Hill",
            "category": "Campus Gateway",
            "position": [-66.0, 445.0],
            "spawn": [-64.0, 420.0],
            "radius": 28,
            "tagline": "The legendary 16-meter uphill climb from Great Plain Ave.",
            "description": "Starting at Route 135 (Great Plain Avenue) past Edison, Curie, and Lot D, Olin Way climbs steadily up the Needham hillside past the stone entrance sign all the way to Lot A and Milas Hall.",
            "funFact": "Walking up Olin Way in January wind after a Trader Joe's run builds unmatched engineering character."
        },
        {
            "id": "babson_border",
            "name": "Babson Border (Map Hill)",
            "shortName": "Babson Border",
            "category": "BOW Three-College",
            "position": [16.0, -145.0],
            "spawn": [16.0, -125.0],
            "radius": 24,
            "tagline": "Cross Map Hill Drive into Babson College & Trim Dining.",
            "description": "Olin shares a seamless border with Babson College (part of the BOW Three-College Collaboration with Wellesley!). Oliners walk north past Campus Center for Babson classes, gym workouts, ice skating, and Trim Dining Hall.",
            "funFact": "You can literally cross from Needham into Wellesley by walking past the Campus Center parking lot!"
        }
    ]

    # 8 Collectible Bio-Inspired Design Nature Hoppers placed in clear open-air spots
    hoppers = [
        {"id": "h1", "name": "Oval Spring Hopper", "hint": "Center of The Oval", "position": [22.0, 56.0]},
        {"id": "h2", "name": "Milas Atrium Hopper", "hint": "Milas Hall Front Walkway", "position": [-5.0, 68.0]},
        {"id": "h3", "name": "AC–CC Courtyard Hopper", "hint": "Between Academic Center and Campus Center", "position": [-12.0, -28.0]},
        {"id": "h4", "name": "LPB Baja Garage Hopper", "hint": "In front of the Large Project Building", "position": [-100.0, -32.0]},
        {"id": "h5", "name": "West–East Breezeway Hopper", "hint": "Between West Hall & East Hall", "position": [68.0, 48.0]},
        {"id": "h6", "name": "Great Lawn Glider Hopper", "hint": "Middle of the Great Lawn", "position": [72.0, 195.0]},
        {"id": "h7", "name": "Parcel B Pine Hopper", "hint": "Near the Parcel B Bonfire", "position": [220.0, 152.0]},
        {"id": "h8", "name": "Wildflower Patch Hopper", "hint": "South Wildflower Garden", "position": [13.0, 76.0]},
    ]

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

    output = {
        "origin": {"lat": ORIGIN_LAT, "lon": ORIGIN_LON},
        "bounds": {"minX": MIN_X, "maxX": MAX_X, "minZ": MIN_Z, "maxZ": MAX_Z},
        "ovalCenter": [oval_x, oval_z],
        "elevation": elevation,
        "olinBoundary": olin_boundary,
        "buildings": buildings,
        "roads": roads,
        "paths": paths,
        "areas": areas,
        "landmarks": landmarks,
        "hoppers": hoppers,
    }

    with open(OUT_PATH, "w") as f:
        json.dump(output, f, separators=(",", ":"))

    size_kb = os.path.getsize(OUT_PATH) / 1024.0
    print(f"Wrote {OUT_PATH} ({size_kb:.1f} KB)")
    print(f"  Buildings: {len(buildings)} (Olin hero: {sum(1 for b in buildings if b['category'].startswith('olin_'))})")
    print(f"  Roads: {len(roads)}, Paths: {len(paths)}, Areas: {len(areas)}")
    print(f"  Oval center: ({oval_x}, {oval_z})")
    for b in buildings:
        if b["category"].startswith("olin_"):
            print(f"    * {b['name']} [{b['category']}] center={b['center']} h={b['height']}m area={b['area']}m2")


if __name__ == "__main__":
    main()
