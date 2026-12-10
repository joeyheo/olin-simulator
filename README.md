# Olin Simulator

An interactive, 1:1 scale 3D browser simulator of **Franklin W. Olin College of Engineering** (1000 Olin Way, Needham, MA), built with **Three.js**, **TypeScript**, **Vite**, real **OpenStreetMap** building/path/road footprints, and real **Needham elevation topography** — inspired by Stanford Simulator and Cal/UCB Simulator.

## Features

- **1:1 Real OpenStreetMap Campus & Topography**: Exact building footprints and real elevation contours (including the 16-meter hill climb up Olin Way from Great Plain Ave!) for Milas Hall, Miller Academic Center (AC), Campus Center (CC), West Hall, East Hall, Large Project Building (LPB), the Great Lawn, Parcel B, Olin Disc Golf Course, and the adjacent Babson College border.
- **Perry Dean Rogers-Inspired Procedural Architecture**: Warm terracotta New England brick + glass curtain walls, cantilevered overhangs, rooftop solar panels, LPB corrugated high-bay garage doors, glowing interior windows at night, and floating campus labels.
- **3 Traversal Modes**:
  - **Walk / Sprint / Jump** (`1` / `WASD` + `Shift` + `Space`)
  - **Olin Electric Longboard** (`2` or `B`)
  - **Olin Baja SAE Buggy** (`3` or `V`) — with tubular roll cage, knobby tires, headlights at night, and hill-climbing suspension!
- **3 Camera Modes** (`C`): Third-Person Orbit, First-Person Walk, and Free Aerial Drone Flyover.
- **Dynamic Atmosphere & Seasons**: Switch live between **Golden Hour**, **Day**, **Dawn**, and **2 AM PoE Night**, plus **New England Autumn**, **Spring**, and **Winter Snow**.
- **Campus Life & Collectibles**:
  - **13 Discoverable Real Landmarks** (including The Oval, Milas Hall, AC Machine Shop, Campus Center Dining Hall, LPB, Parcel B Bonfire, Disc Golf Tee #1, Babson Border, and the literal OpenStreetMap `"Secret Spot"` node!)
  - **20+ Patrolling Olin NPCs** (including **Frank the Phoenix** mascot!), Great Lawn Ultimate Frisbee, and an autonomous PoE Rover outside AC
  - **8 Collectible Design Nature Hoppers** hidden around campus
  - **Interactive Click-to-Teleport Minimap** & **Campus Explorer Drawer (`M`)**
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
