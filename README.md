# Olin Simulator

An interactive, 1:1 scale 3D browser simulator of **Franklin W. Olin College of Engineering** (1000 Olin Way, Needham, MA), built with **Three.js**, **TypeScript**, **Vite**, real **OpenStreetMap** building/path/road footprints, and real **Needham elevation topography** — inspired by Stanford Simulator and Cal/UCB Simulator.

## Features

- **1:1 Real OpenStreetMap Campus & Topography**: Exact building footprints and real elevation contours (including the climb up Olin Way from Great Plain Ave) for Milas Hall, Miller Academic Center (AC), Campus Center (CC), West Hall, East Hall, Large Project Building (LPB), the Great Lawn, Parcel B, the Olin Disc Golf Course, and the adjacent Babson College border.
- **Perry Dean Rogers-Inspired Procedural Architecture**: Warm terracotta New England brick + glass curtain walls, cantilevered overhangs, rooftop solar panels, LPB corrugated high-bay garage doors, glowing interior windows at night, and floating campus labels.
- **3 Traversal Modes**:
  - **Walk / Sprint / Jump** (`1` / `WASD` + `Shift` + `Space`)
  - **Olin Electric Longboard** (`2` or `B`)
  - **Olin Baja SAE Buggy** (`3` or `V`) — with tubular roll cage, knobby tires, headlights at night, and hill-climbing suspension!
- **3 Camera Modes** (`C`): Third-Person Orbit, First-Person Walk, and Free Aerial Drone Flyover.
- **Dynamic Atmosphere & Seasons**: Switch live between **Golden Hour**, **Day**, **Dawn**, and **2 AM PoE Night**, plus **New England Autumn**, **Spring**, and **Winter Snow**.
- **Data-Driven Accuracy**: The Oval's center and outline come from the real OSM paving-stone ring. Landmark beacons are placed just outside each building's Oval-facing wall, the Great Lawn is the hull of the OSM grass pitches, and the Olin Way climb is measured from the elevation grid. The build script fails if any landmark, hopper or tradition overlaps a building footprint.
- **12 Verified Olin Traditions**: in-world set pieces with orange pennant markers, each checked against Olin sources (olin.edu, the Olin history book, the student handbook, *Frankly Speaking*): Commencement & the 15 Words (tent on the O), Expo, OCO in the O, the first-snow beach snowball fight (switch to Winter), the SIBB barbecue, Club Fair, SLAC (Wednesdays in the Library in Milas), Candidates' Weekend, the Honor Code, the SERV Auction, Build Week and the Partner Year.
- **Campus Life & Collectibles**:
  - **13 Discoverable Landmarks** with corrected building facts (the Library and Norden Auditorium in Milas, the Miller Academic Center renamed in 2020, East Hall opened in 2005, LPB high bays, the OSM `"Secret Spot"` parking space, and more)
  - **Patrolling Oliner NPCs**, including **Frank the Phoenix** (the unofficial mascot), Great Lawn Ultimate, and a PoE rover on the O
  - **8 Collectible Design Nature Hoppers** hidden around campus
  - **Interactive Click-to-Teleport Minimap** & **Campus Guide (`M`)** with Landmarks, Traditions and Hoppers tabs
  - **Procedural Web Audio** & **Photo Mode (`P`)**

## Run Locally

```bash
npm install
npm run dev
```

Open `http://127.0.0.1:5173/` in your browser.

To rebuild `src/data/campusData.json` from `data/olin_osm.xml` and elevation DEM:

```bash
npm run data:build
```
