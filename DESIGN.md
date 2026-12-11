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
