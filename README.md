# Olin Simulator

An unofficial, fan-made, 1:1 3D model of Olin College you can explore in your browser, on a laptop or a phone. Walk the O, ride an electric scooter down to the Great Lawn, drive the Baja buggy around campus at 2 AM, or step into the MAC for a tour of the Shop.

Play it at **[play.olincatalyst.org](https://play.olincatalyst.org)**.

It's built from real OpenStreetMap footprints and Needham elevation data, so buildings, paths and stairs are where they actually are. If something's off, let us know. (Yes, West Hall has three Anti Lounges. We fixed it.)

## What's in it

- The whole campus: the O, Milas, the MAC, the CC, West and East Hall, the LPB, the Great Lawn, Parcel B and the Babson border.
- Walking, an electric scooter, the Baja SAE buggy, a jet pack and web swinging, with third-person, first-person and drone cameras.
- 12 Olin traditions set up where they happen, from Expo and OCO to the first-snow beach snowball fight.
- 8 quests that play those traditions out, staged like an early-2000s open-world game: walk into a pink ring, hear the brief, chase the yellow markers. Collect the fifteen-word statements before Commencement, run supplies to the SIBB barbecue, win the first-snow snowball fight, ride the five Honor Code gates, haul Build Week lumber in the Baja, make it to SLAC by eight, hand out Club Fair flyers.
- Olin's six core buildings are open: see in through the windows, walk in through the doors and take the stairs. Room positions are sketches.
- Olin Shop Tours: walk through the Shop on the MAC's ground floor with a guide, room by room. Room names, numbers and machines come from [machineshop.olin.edu](https://machineshop.olin.edu); the floor layout is a simplified sketch.
- 8 Design Nature hoppers hidden around campus to collect.
- 13 landmarks with real facts, Frank the Phoenix, and Oliners wandering around.
- Golden hour, day, dawn and 2 AM, in autumn, spring or snow.
- Multiplayer: go online and the other people walking campus are there with you, or send a friend a link to a private room. See [Multiplayer](#multiplayer).
- Two looks: "PS2" (low-res and dithered, with warm haze, sandstone and amber windows, chunky texels on every surface, like an early-2000s console cutscene, and lighter on phones) and "Standard" (realistic light: soft shading in corners, glow from lamps and windows, film-like colour and moving clouds). Switch in Settings → Display → Graphics style.

## Controls

| | Keyboard | Phone |
|---|---|---|
| Move | `WASD` (+ `Shift` to run) | Left thumb joystick |
| Look | Drag | Drag, pinch to zoom |
| Jump | `Space` | Jump button |
| Scooter / Baja | `B` / `V` | Get-around button (the walking figure at the top) |
| Jet pack | `4`, then `Space` up, `F` down, `Shift` boost | Get-around button, **Jet pack**, then **Up** / **Down** |
| Web swinging | `5`, then hold `Space` near a building or tree, let go to fly on | Get-around button, **Web**, then hold **Swing** |
| Camera | `C` | Menu, **Time, season and camera** |
| Interact, start a quest, next line | `E` | Tap the prompt |
| Campus guide | `M` | Menu, **Campus Guide** |
| Big map | `N` | Map button |
| Wave, or say something (online) | `T` | Say button |

On a phone the screen keeps to where you are, three buttons (map, get around, menu) and the thumb controls; your progress, Play together, time, season, camera, photo mode and settings are in the menu. The map button opens a big map (indoors, the floor plan): drag and pinch to look around, tap a place, then **Go here**. Nothing on a phone asks for a key.

## Babson, Wellesley and the shuttle

Walk to either campus, or press `E` at a BOW Shuttle stop (**S** on the map). On board, `E` skips ahead to the next stop, or gets you off when the van is standing at one. A blue ring marks a door you can go through: 36 buildings on the three campuses.

Outlines, roads and terrain come from public data; Olin's own ground is traced from the state's 2025 aerial photo. Rooms come from sources, but **their layout is a sketch and most sizes are estimates**; the cards in the game say which. [`docs/SOURCES.md`](docs/SOURCES.md) lists every source, its terms and what is unverified. To rebuild the wider map after changing `data/`, run `python3 scripts/build_region_data.py`.

## Multiplayer

Press **Play together** under the location card, then **Go online**. You land in the public campus with whoever else is online (16 to a room; a full room sends you to the next). Other players show up on the campus, on both maps and in the People panel, where **Go** takes you to one of them and **Hide** takes one off your screen.

- **Say** (or `T`) opens gestures (wave, cheer, point) and ten quick lines like "Follow me" and "Race you to the O".
- **Start a private room** gives you a link. Whoever opens it is in the room with you, and in a private room you can also type.
- Pick a name and shuffle an outfit in the People panel. Other players see your name, your outfit, where you are on campus and what you say; nothing else.
- Quests, the time of day and the season stay your own. Other players are not solid.
- It is off until you go online. After that the game remembers your choice for next time, and takes you offline by itself if you step away for a few minutes (you are back when you are).

Multiplayer needs a small relay server, which lives in [`relay/`](relay/README.md) and runs on Cloudflare. **Until that is deployed and the game is told its address, the deployed game has no multiplayer button at all.** [`relay/README.md`](relay/README.md) has the four commands to deploy it, what it costs and what it does about moderation.

## Running it locally

```bash
npm install
npm run dev
```

Then open `http://127.0.0.1:5173/`. To rebuild the campus data from OpenStreetMap, run `npm run data:build`.

Multiplayer works locally with nothing extra: the dev server is its own relay. Open the page in two windows and go online in both.

### Baked shading

The soft shading on the Olin buildings (under overhangs, in arcades and doorways, where walls meet the ground) is worked out once in Blender and kept in `public/baked/`. It belongs to one exact version of each building, so after changing a building's code, bake it again:

1. With `npm run dev` running, open `http://127.0.0.1:5173/?bake=dump`. The game downloads `olin-bake-dump.json`.
2. `npm run shading:bake -- path/to/olin-bake-dump.json` (needs [uv](https://docs.astral.sh/uv/), which fetches Python 3.13 and Blender's Python package on first use, about 1 GB; the bake takes about ten minutes).
3. Reload the game, look, and commit `public/baked/`.

Until then the changed building just shows without its baked shading, and the browser console says which one. How the bake works is written at the top of `scripts/bake_shading.py`.

## Contributing

Spot a missing path, a wrong fact or a tradition we forgot? Open an issue or a PR.

*Unofficial and fan-made. Not affiliated with or endorsed by Olin College.*
