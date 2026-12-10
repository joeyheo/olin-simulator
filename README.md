# Olin Simulator

An unofficial, fan-made, 1:1 3D model of Olin College you can explore in your browser, on a laptop or a phone. Walk the O, longboard down to the Great Lawn, or drive the Baja buggy around campus at 2 AM.

Play it at **[play.olincatalyst.org](https://play.olincatalyst.org)**.

It's built from real OpenStreetMap footprints and Needham elevation data, so buildings, paths and stairs are where they actually are. If something's off, let us know. (Yes, West Hall has three Anti Lounges. We fixed it.)

## What's in it

- The whole campus: the O, Milas, the MAC, the CC, West and East Hall, the LPB, the Great Lawn, Parcel B and the Babson border.
- Walking, an electric longboard and the Baja SAE buggy, with third-person, first-person and drone cameras.
- 12 Olin traditions set up where they happen, from Expo and OCO to the first-snow beach snowball fight.
- 8 Design Nature hoppers hidden around campus to collect.
- 13 landmarks with real facts, Frank the Phoenix, and Oliners wandering around.
- Golden hour, day, dawn and 2 AM, in autumn, spring or snow.

## Controls

| | Keyboard | Phone |
|---|---|---|
| Move | `WASD` (+ `Shift` to run) | Left thumb joystick |
| Look | Drag | Drag, pinch to zoom |
| Jump | `Space` | Jump button |
| Longboard / Baja | `B` / `V` | Buttons at the top |
| Camera | `C` | Cam button |
| Interact | `E` | Tap the prompt |
| Campus guide | `M` | Guide button |

## Running it locally

```bash
npm install
npm run dev
```

Then open `http://127.0.0.1:5173/`. To rebuild the campus data from OpenStreetMap, run `npm run data:build`.

## Contributing

Spot a missing path, a wrong fact or a tradition we forgot? Open an issue or a PR.

*Unofficial and fan-made. Not affiliated with or endorsed by Olin College.*
