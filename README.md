# Olin Simulator 🔥🐦

**Walk the O at golden hour. Longboard down to the Great Lawn. Take the Baja buggy for a spin past the LPB. Get lost in Parcel B at 2 AM the night before a PoE deadline.**

Olin Simulator is an unofficial, fan-made, **1:1 scale 3D model of Franklin W. Olin College of Engineering** (1000 Olin Way, Needham, MA) that runs right in your browser, on a laptop or a phone. It's built by Oliners, for Oliners, future Oliners and anyone who has ever wondered what it's like to sprint from West Hall across the O to a morning class in the MAC.

It's built with **Three.js + TypeScript + Vite**, from real **OpenStreetMap** footprints and real **Needham elevation data**. Every building, path and staircase sits where it really is. If something's off, tell us! (Yes, we know about the Anti Lounges now. West Hall has *three*.)

---

## ✨ What's on campus

### 🏛️ The real campus, 1:1
- **The O** is traced straight from the real paving-stone ring in OpenStreetMap, wrapped by **Milas Hall**, the **Miller Academic Center** and the **Campus Center**.
- **West Hall, East Hall, the LPB, the Great Lawn, Parcel B, the disc golf course** and the **Babson border**. All the walkways into Babson are there too, for your BOW cross-registration commute.
- **The twin stairs off the O**: real granite flights with handrails, dropping from the flagpole plaza toward Milas walkway and the halls.
- **The climb up Olin Way** from Great Plain Ave, measured from real elevation data.
- Brick-and-glass architecture inspired by Perry Dean Rogers, with solar panels, the LPB's high-bay garage doors, and dorm windows that glow at night.

### 🛹 Three ways to get around
| Mode | Keys | Vibe |
|---|---|---|
| **Walk / Sprint / Jump** | `1` · `WASD` · `Shift` · `Space` | Late to class |
| **Olin Electric Longboard** | `2` or `B` | Carving down to the Great Lawn |
| **Olin Baja SAE Buggy** | `3` or `V` | Roll cage, knobby tires, headlights at night, hill-climbing suspension |

Three cameras (`C`): third-person orbit, first-person, and a free **drone flyover**.

### 🎉 12 Olin traditions, out in the world
Every tradition is placed where it actually happens and checked against Olin sources (olin.edu, the Olin history book, the student handbook, *Frankly Speaking*):

**Commencement & the 15 Words** (the tent on the O) · **Expo** · **OCO in the O** · the **First-Snow Beach Snowball Fight** (switch to Winter!) · the **SIBB Barbecue** · **Club Fair** · **SLAC: Stay Late and Create** (Wednesdays in the Library in Milas) · **Candidates' Weekend** · **The Honor Code** · the **SERV Auction** · **Build Week** · **The Partner Year**

Find their orange pennants and press `E` to learn the story.

### 🦗 Collect all 8 Design Nature hoppers
Bio-inspired jumping toys like the ones first-years build are hidden all over campus: on the O, behind the halls, in Parcel B's pines, in the wildflower patch… Gotta hop 'em all.

### 🔥 Campus life
- **Frank the Phoenix**, the unofficial mascot, is hanging out on the O.
- Oliners patrolling campus who'll tell you about their day, Ultimate on the Great Lawn, and a PoE rover trundling around the O.
- **13 discoverable landmarks**, each with real facts (the Library and Norden Auditorium in Milas, the MAC's 2020 renaming, the LPB high bays, and the legendary OSM `"Secret Spot"`).

### 🍂 Every season, every hour
**Golden Hour · Day · Dawn · 2 AM PoE Night**, in **New England Autumn**, **Spring** or **Winter Snow**.

### 🗺️ Plus
A click-to-teleport **minimap**, the **Campus Guide** (`M`) with Landmarks / Traditions / Hoppers tabs, procedural **Web Audio**, and **Photo Mode** (`P`) for your next desktop wallpaper.

---

## 📱 Play on your phone

Open the site on a phone or tablet and the touch controls switch on automatically:

- **Left thumb**: a floating joystick (push a little to stroll, all the way to run)
- **Drag** the scene to look around · **Pinch** to zoom
- **Jump** and **Boost** buttons on the right (plus **Down** when you're flying the drone)
- **Tap** the minimap to fast-travel · **⋯** opens time of day, season, labels, sound and photo mode

Works in landscape and portrait.

---

## 🛠️ Run it locally

```bash
npm install
npm run dev
```

Then open `http://127.0.0.1:5173/`.

To rebuild `src/data/campusData.json` from `data/olin_osm.xml` and the elevation grid:

```bash
npm run data:build
```

The build script is strict on purpose. It fails if any landmark, hopper or tradition lands inside a building, or if two hoppers end up within 30 m of each other.

---

## 🤝 Make it more Olin

Spotted something that isn't quite right? A missing path, a wrong building fact, a tradition we forgot? Open an issue or a PR. This model gets more accurate every time an Oliner looks at it and says "well, *actually*…"

*Unofficial and fan-made. Not affiliated with or endorsed by Olin College.*
