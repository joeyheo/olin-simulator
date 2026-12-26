# Olin Simulator: design brief

Unofficial, fan-made 1:1 model of Olin College of Engineering (Needham, MA), built from OpenStreetMap footprints and
Needham elevation data. Every phase is checked against this file.

## The answers (in the team's own words)

1. **Campus:** Olin College of Engineering. Origin at the centre of the O; +x east, +z south. Bounds x -380..480,
   z -320..500 m (Babson to the north, Great Plain Ave to the south, Parcel B to the east).
2. **Most important buildings:** "everything, enterance from every aspect of the building"
   - Reading: every Olin building is a landmark (Milas Hall, Miller Academic Center, Campus Center, West Hall,
     East Hall, Large Project Building), and every real entrance on every side of each building is modelled
     (doors, vestibules, canopies, steps, ramps, loading doors). Exteriors only; no interiors.
3. **Look and feel:** "as realistic, but that doesn't require gta 6 gpu required level shit"
   - Reading: realism first. Real massing, materials, colours, openings and rooflines from photos. Kept cheap:
     low-poly geometry, small canvas textures, no photo textures or PBR maps. About 20k triangles and a few
     draw calls per building. Must hold 60 fps on a laptop and run on a phone.
4. **What the player does:** walk, electric longboard, Baja SAE buggy. Find traditions, Design Nature hoppers and
   landmarks. (Already in the game.)
5. **Anything only Olin has:** "do your own research". To be chosen from research after the buildings pass.
6. **Phones:** yes (touch controls exist).
7. **Host:** play.olincatalyst.org per the README (ownership unconfirmed).

## Architecture research (December 2026)

Architect: **Perry Dean Rogers Partners** (master plan, Milas Hall, Academic Center, Campus Center, West Hall;
2002-2003). East Hall (2005, 88,500 sf) is most likely **CBT Architects**.

Campus language: an elliptical green (the O) on the site's high point, ringed by Milas, the Academic Center and
the Campus Center, with **glass facades facing the O**. Wide gaps between buildings frame views down to the Great
Lawn and the woods. The materials are "beige brick walls ... with wooden, glass, and stainless-steel details"
(IEEE Spectrum). The buildings share very **deep, thin, flat roof overhangs** with charcoal metal fascias and
soffits, tall slender square buff-brick piers, curtain-wall glass boxes with dark grey frames, and sunshade fins.

| Building | Facts |
|---|---|
| Miller Academic Center | 4 storeys; long concave curve along the O; glass curtain wall behind a giant order of tall square buff piers (about 3 storeys) under a thin, deep curved overhang; set-back 4th floor with ribbon windows; a semicircular 3-storey glass drum at the end of the arc, topped by a roof terrace with a curved railing; a buff-brick stair tower with narrow slot windows next to it; LPB behind it, away from the O |
| Milas Hall (ex-Olin Center) | 4 storeys toward the O plus a lower level (Norden Auditorium, library); a 4-storey glass atrium block at the entrance facing the O; glass boxes cantilevered from the upper levels; an exposed dark steel stair; ground floor partly on pilotis with recessed glazing; a long, steeply flared dark grey canopy over a facade of vertical fins; punched windows elsewhere |
| Campus Center | 77,000 sf over 3 levels: the ground floor (mailroom, C-store) faces the dorms, the main floor (dining) is at O level, plus an upper floor; tall buff piers carry a huge thin flat overhang, forming a porch toward the O; the dining hall is a large glass box under it; a projecting glass bay framed in dark slate-grey stone panels |
| West Hall | 57,000 sf, 4 storeys, a chevron of wings; buff brick over a dark maroon brick ground storey; small punched windows, one per room; full-height glass bay towers at corners and wing ends; each wing has a curved (convex arc) standing-seam shed roof in mid-dark grey, all rising the same way, with a thick grey fascia; the entrance canopy is faced in grey stone with stainless "WEST HALL" letters |
| East Hall | Same language as West Hall; entrance in the centre recess, in a grey slate-panel block with a 4-storey glass wall showing the feature stair and "EAST HALL" letters; a round dark-brick stair drum with a curved top; a lower level exposed downhill; forms the east edge of the Great Lawn |
| Large Project Building | 6,800 sf, 1 storey, high bay; 4 project bays with 14 ft roll-up doors; cladding not confirmed (metal panel inferred) |
| The O | grass ellipse; a low granite curb with rectangular granite seat blocks (some with small LED lights); a wide ring of buff herringbone pavers bordered by a red-brown brick band; red Japanese maples in mulch rings; slim grey pole lamps with disc heads; a low curved dark fieldstone retaining wall near Milas; a dry-laid fieldstone wall across the Great Lawn |

Sources: perrydean.com/olin-new-campus, /olin-campus-center, /olin-west-hall; Olin history book "From the Ground
Up"; IEEE Spectrum "The Olin Experiment"; Wikimedia Commons Category:Olin College; Olin Facilities 2021 PDF.

## Palette

| Use | Hex |
|---|---|
| Buff brick (main wall) | `#d9c9a8`, darker course `#cbb995` |
| Dark maroon brick (dorm base, stair towers) | `#6e3a30` |
| Charcoal fascia / soffit / frames | `#4f565c` .. `#6d757c` |
| Slate-grey stone panels (entries) | `#5f6670` |
| Glass (tinted grey, not sky-blue) | `#6d8ba1` .. `#b4ccdb` |
| Standing-seam roof (dorms) | `#8d959b` |
| Pavers | `#c8b48e`, brick band `#8a4b38` |
| Granite curbs and seats | `#bdb8ae` |
| Olin blue accent (signs only) | `#009bdf` |

## Code layout for landmarks

- `src/scene/landmarks/<building>.ts`: one builder per building, registered by OSM name in `landmarks/index.ts`.
  The generic extruder in `src/scene/buildings.ts` skips registered buildings.
- `src/scene/landmarks/util.ts`: shared geometry helpers. `landmarks/types.ts`: the builder context and shared materials.
- Dev screenshots: `?hud=0&time=day&shot=x,z,lookX,lookZ&drone=x,y,z,yaw,pitch` (yaw: forward = (-sin, -cos)).
- After changing a builder, bake that building's shading again (`npm run shading:bake`, see the README). Until then
  it shows without baked shading; nothing else breaks.

## Additions (December 2026)

These extend the brief above. Where one departs from the team's answers, it says so, so the team can keep or drop it.

| Addition | Where | Notes |
|---|---|---|
| Phone layout | `src/ui/hud.ts`, `src/ui/mapView.ts`, `src/style.css` | The Campus Guide is a bottom sheet on a phone held upright. A selected landmark opens as a two-line banner that unfolds. Tapping the corner map opens a big map (drag, pinch, pick, then "Go here"). No text on touch names a key: `CampusHUD.say()` swaps key mentions for what to tap. The laptop layout is unchanged apart from the new Map and Quests tabs. |
| Electric scooter | `src/gameplay/player.ts` | Replaces the electric longboard (answer 4). `VehicleMode` is now `'walk' \| 'scooter' \| 'baja'`; the key is still `B`. |
| People | `src/gameplay/characters.ts` | One low-poly character builder for the player, the Oliners, quest givers and the Shop guide: vertex colours, a 4-face texture, joints at shoulders, elbows, hips and knees. Crowd figures use the simple rig (5 draw calls each). Frank the Phoenix is unchanged. |
| Quests | `src/gameplay/quests.ts` | Eight quests built from five step kinds (collect, goto, race, hit, tag). Every fact a quest states comes from `campusData.json`; the errands are made up. Quest spots are checked against the colliders. |
| Olin Shop Tours | `src/scene/shopInterior.ts`, `src/gameplay/shopTour.ts` | **Departs from answer 2 ("Exteriors only; no interiors").** One interior, the Shop in the MAC. Names, room numbers and equipment are from machineshop.olin.edu (read December 2026). The site gives no floor plan, so the corridor layout is a sketch and is labelled as one in the game. The interior sits at x, z = 2000 (outside the campus bounds); the campus is hidden while the player is inside. |
| PS2 look | `src/scene/retro.ts`, `src/scene/skyAndLighting.ts` (`RETRO`), `src/scene/fallenLeaves.ts` | **Departs from answer 3 ("realism first").** A graphics style, on by default in this branch, switchable in Settings → Display (`graphics: 'ps2' \| 'standard'`). Picture: the canvas drops to about 480 lines; a glow pass, a colour grade per time of day and a 15-bit ordered dither are applied; textures are pixelated; highlights are flattened. Light: each time of day has its own sun, ambient, six-stop sky gradient and close warm haze with ground mist (the `RETRO` table; golden hour and night use the numbers the "how Olin must feel like" film was rendered with), and colours go through a plain soft clip instead of the filmic curve. Surfaces: every solid material gets a point-sampled grain laid on by world position (a small `onBeforeCompile` addition, removed again when the look is switched off); lawns turn olive; masonry, paving and lit windows are re-toned through `texture.userData.retroTone` and `material.userData.retroColor`; autumn lawns get fallen leaves. "Standard" is the original render: none of this runs and its shaders are stock. To make Standard the default, change `graphics` in `defaults()` in `src/ui/settings.ts`. |
| Multiplayer | `src/multiplayer/`, `src/ui/people.ts`, `relay/`, `src/gameplay/vehicles.ts` | **Not in the team's answers (answer 4 lists what one player does).** Opt-in: off until the player presses Go online, and absent from a build with no relay address (`src/multiplayer/config.ts`). A relay (`relay/`: a Cloudflare Worker with one Durable Object per room, and the same room logic inside the Vite dev server) passes each player's position, gestures and lines to the others in the room; it runs no game logic and stores nothing. Rooms: the public campus (`campus-1`..`8`, 16 players each, preset lines only) and private rooms by link (`?room=<code>`, typed chat allowed). Players report about 8 times a second while moving and are drawn 220 ms in the past, blended between reports. An outfit travels as one number (`lookFromCode` in `characters.ts`), so no arbitrary colours cross the wire. UI (built with the `olin-menu-ui` skill, hud-light and c1-light, no new hue): a dock under the location card, the People panel in the Campus Guide's place, a say bar on `T`, a feed, name plates over heads, navy arrows on both maps. Quests, time of day and season stay per player; other players are not solid. The scooter and Baja models moved from `player.ts` to `vehicles.ts` so remote players can share them. Costs, limits and moderation: `relay/README.md`. |
| Baked shading | `src/scene/bakedShading.ts`, `src/scene/bakeDump.ts`, `scripts/bake_shading.py`, `public/baked/` | **Departs from answer 3 ("small canvas textures, no photo textures or PBR maps"), and from everything being drawn from code: these are the repo's first shipped asset files.** One ambient-occlusion map for the six Olin buildings: a 1024×1024 greyscale image baked in Blender (Cycles, no window), about 28 cm of wall per texel, plus a second UV set for the buildings' own vertices. It dims the sky's fill light (the hemisphere light) under overhangs, in arcades and doorways, between fins and where walls meet the ground. The sun is left to its real-time shadow, so walls in direct sun change little, and so does the view the game opens with (golden hour, lit windows). Shaded walls also end up a little darker overall. The shapes are untouched: same triangles, same draw calls, one more texture. Cost: about 320 KB more to download (a 213 KB image and a 222 KB manifest that a host compresses to about 106 KB), fetched in the background after the game has started. A bake belongs to one exact version of a building: each building carries a fingerprint of its geometry (vertex positions to the millimetre), and when a builder changes, that building shows without baked shading, with a console warning, until `npm run shading:bake` is run again (see the README). To drop the whole thing, delete `public/baked/`: without the files the game renders as it did before. |

Dev hooks added to the screenshot URL: `&vehicle=scooter|baja`, `&cam=distance,pitch[,yawOffset]`, `&gfx=ps2|standard`, `&quest=<id>`, `&shop=1|tour`, `&drawer=map|quests`. In dev builds `window.__sim` exposes the game objects for automated play-tests. Multiplayer adds `&mp=1` (go online), `&name=`, `&people=1` (open the panel) and `&say=1`, and `__sim.multiplayer` / `__sim.people`. (`?room=<code>` is not a dev hook: it is the invite link.) Baked shading adds `&bake=0` (leave it off, for before/after pictures), `&bake=<number>` (its strength, 1 by default) and `?bake=dump` (download what the bake script reads), and `__sim.bakedShading` (a promise of the names of the buildings that got their bake), `__sim.bakeDump()` and `__sim.worldGroups`.
