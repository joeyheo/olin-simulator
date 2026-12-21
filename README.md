# Olin Simulator

An unofficial, fan-made, 1:1 3D model of Olin College you can explore in your browser, on a laptop or a phone. Walk the O, ride an electric scooter down to the Great Lawn, drive the Baja buggy around campus at 2 AM, or step into the MAC for a tour of the Shop.

Play it at **[play.olincatalyst.org](https://play.olincatalyst.org)**.

It's built from real OpenStreetMap footprints and Needham elevation data, so buildings, paths and stairs are where they actually are. If something's off, let us know. (Yes, West Hall has three Anti Lounges. We fixed it.)

## What's in it

- The whole campus: the O, Milas, the MAC, the CC, West and East Hall, the LPB, the Great Lawn, Parcel B and the Babson border.
- Walking, an electric scooter and the Baja SAE buggy, with third-person, first-person and drone cameras.
- 12 Olin traditions set up where they happen, from Expo and OCO to the first-snow beach snowball fight.
- 8 quests that play those traditions out, staged like an early-2000s open-world game: walk into a pink ring, hear the brief, chase the yellow markers. Collect the fifteen-word statements before Commencement, run supplies to the SIBB barbecue, win the first-snow snowball fight, ride the five Honor Code gates, haul Build Week lumber in the Baja, make it to SLAC by eight, hand out Club Fair flyers.
- Olin Shop Tours: the one interior. Walk through the Shop on the MAC's ground floor with a guide, room by room. Room names, numbers and machines come from [machineshop.olin.edu](https://machineshop.olin.edu); the floor layout is a simplified sketch.
- 8 Design Nature hoppers hidden around campus to collect.
- 13 landmarks with real facts, Frank the Phoenix, and Oliners wandering around.
- Golden hour, day, dawn and 2 AM, in autumn, spring or snow.
- Two looks: "PS2" (low-res and dithered, with warm haze, sandstone and amber windows, chunky texels on every surface, like an early-2000s console cutscene, and lighter on phones) and "Standard" (the clean original). Switch in Settings → Display → Graphics style.

## Controls

| | Keyboard | Phone |
|---|---|---|
| Move | `WASD` (+ `Shift` to run) | Left thumb joystick |
| Look | Drag | Drag, pinch to zoom |
| Jump | `Space` | Jump button |
| Scooter / Baja | `B` / `V` | Buttons at the top |
| Camera | `C` | Cam button |
| Interact, start a quest, next line | `E` | Tap the prompt |
| Campus guide | `M` | Guide button |
| Big map | `N` | Tap the corner map |

On a phone the corner map opens a big map: drag and pinch to look around, tap a place, then **Go here**. Nothing on a phone asks for a key.

## Running it locally

```bash
npm install
npm run dev
```

Then open `http://127.0.0.1:5173/`. To rebuild the campus data from OpenStreetMap, run `npm run data:build`.

## Contributing

Spot a missing path, a wrong fact or a tradition we forgot? Open an issue or a PR.

*Unofficial and fan-made. Not affiliated with or endorsed by Olin College.*
