# Test results, 26 December 2026

Local only. Two or three separate headless Chrome browsers in a private room on the dev server. Exit codes are the test's own.

| Check | Result |
|---|---|
| Typecheck and `npm run build` | Pass |
| Relay unit tests / relay smoke test | 22 of 22 / 27 of 27 |
| Interiors: 36 buildings, 275 rooms | 0 unreachable, 0 compressed |
| Olin's six walk-in buildings: every room reached on a 15 cm grid | 0 unreachable of 311 |
| Olin's 9 doors, now including Miller's glass drum: walk up, press E, walk out | Pass |
| Stairs to the top and back in Olin's 5 multi-floor buildings | Pass |
| A player outside sees another inside through the glass, and the reverse | Pass, and visible in the photo |
| Machine Shop leads into the detailed Shop | Pass |
| Ground search from the O | All 115 doors and 4 stops reachable on foot |
| Two players see each other, move, travel, go indoors, change floors, ride the shuttle | Pass |
| Enter and leave all 36 buildings | Pass (by calling the door directly; Clapp and Olin's own also by pressing E) |
| Walk up to 15 doors with real key presses | Pass after fixes; each photo was looked at |
| Green Hall archway on foot and by shuttle | Pass after fixes. Van body sampled every 25 ms over the whole loop: always inside the opening, at least 1.47 m from the side walls |
| 24 views matched to Street View, plus golden hour, morning, night, winter, autumn and PS2 | Looked at, faults below fixed |
| Frame rate, desktop, one browser running | 61 fps at each campus in a 1000 by 640 window, and at Olin and Babson at 3456 by 1986 (45 to 49 at Olin before the drawing size was capped at 4 million pixels). With other test browsers running at the same time Olin fell to 24-40, so a slower computer will be below 60 there |
| Console on a fresh load | No errors |

## After the photo corrections

| Check | Result |
|---|---|
| Typecheck and `npm run build` | Pass |
| Two players; walks between all three campuses; shuttle; Green Hall archway | Pass |
| Enter and leave all 36 buildings; Clapp's new front door by pressing E | Pass |
| Olin's 9 doors, stairs in 5 buildings, seeing in and out through the glass | Pass |
| Every room in Olin's six buildings | 0 unreachable of 311 |
| Frame rate | 26 to 46 fps, on a Mac that was busy with other programs. The version from before these corrections, run in turn with it, gave the same: 28 to 46. The 61 fps above was measured on an idle machine and not repeated |
| Night in autumn, winter, and the PS2 look | West Hall and Tomasso Hall only, in stills |

Not rerun: the relay's own tests (its code did not change) and the region build script. `src/data/region.json` was edited by hand to match two new entries, for Clapp and Babson Commons, so the next `scripts/build_region_data.py` run needs a look.

Faults found in the stills and fixed: grey foundation flickering through Miller's name wall; student rooms with floating desk tops and no beds; Babson Commons' doors hidden behind brick.

## After adding the missing details

Sign, hydrants, birches, bike racks, Campus Center's north side, West Hall's lounge and stairs, the dining hall stage, and Olin Hall at Babson.

| Check | Result |
|---|---|
| Typecheck and build (to a scratch folder) | Pass |
| Walks between campuses; shuttle; archway; two players; 36 buildings; 27 Babson and Wellesley doors | Pass; three of these needed a second run, below |
| Olin's 10 doors (one new, under West Hall's bay); seeing through the glass | Pass |
| Stairs, every flight up and down, in 5 buildings | Pass; West Hall after a fix, below |
| Every room in Olin's six buildings | 0 unreachable of 318 |
| Walk from the road to Babson Olin Hall's glass doors and go in; the low wall, stage and racks are solid | Pass |
| Frame rate at three Olin spots | 60 fps. No slower than the version from before this work when run in turn |

Not rerun: the relay's own tests (its code did not change) and the region build script. `src/data/region.json` was edited by hand again, for Olin Hall's south door.

- **West Hall's top two floors unreachable** in the room check: a real fault. The new curved stair was too tight at its top bend. It is now wider, and the check and a real walk both pass.
- **West Hall stairs test** (exit 1, twice): first the test walked straight through walls between the two stairs, then it looked for routes with a wider body than the player's. Passed once corrected.
- **Buildings, two-player and doors tests** (exit 1): the second player had not loaded in time while up to ten browsers ran at once. Each passed on a rerun with fewer.
- **"Sign is solid"** (exit 1): the walk slipped round a 0.8 m wide post. Checked directly, the sign and hydrant both push the player out.
- **Shuttle** (exit 1, once): a van was already at the stop, so the key press meant to open the stop card boarded it. The rerun, with no van waiting, passed.
- **Seen in stills and fixed**: birches green in winter, flowers in the snow, Olin Hall at Babson dark at night. After that edit these ran again and passed: typecheck, build, walks, 36 buildings, shuttle, 27 doors, Olin's 10 doors and Olin Hall's front. Stairs, archway, two-player framing, room reach, seeing through the glass and frame rate ran just before it.
- **16 to 25 fps at first**: six test browsers left open by crashed scripts, three of them from the round before. They may also explain part of that round's 26 to 46 fps.

## After repairing the twin grand stairs

Reported from play: the right-hand stair had a gap at its landing. The slope was shaped for the left stair only, so ground rose through the right one's landing. Both stairs also ran about 3 m into the road, and two kerbs crossed paving or lawn.

| Check | Result |
|---|---|
| Typecheck and build (to a scratch folder) | Pass |
| Looking straight down at 546 points on both stairs: a tread or rail is on top, at the height you stand | Pass |
| Both stairs walked down and up, left and right of the middle rail | 8 of 8 pass |
| Olin's 10 doors; walks between campuses; two players | Pass |

The first run of the 546-point check failed (exit 1) at one point: a student was standing there. The check now looks beneath people. Shuttle, archway, stairs inside buildings, frame rate and the other campuses' doors were not rerun; nothing there changed.

## After rebuilding the main entrance

The old entrance was one invented granite slab with a plaque. It is now built from July 2025 Street View, photographs and the 2025 aerial. Olin Way's ground is also painted more finely down to the avenue, and two lamp posts at the drop-off were moved out of the road.

| Check | Result |
|---|---|
| Typecheck and build (to a scratch folder) | Pass |
| Entrance on foot: four routes along the paths, crossing and road; five places where walls and a pillar must stop you | 9 of 9 pass |
| Shuttle route clear of the new kerbs, median and walls | Pass; 2.58 m from its centre line at the closest |
| Walks between campuses, shuttle, two players, Green Hall archway, Olin's 10 doors | Pass |
| Console errors | None |

Looked at in stills by day in spring, autumn and winter, and at night in autumn. Not rerun: stairs, seeing through the glass, room reach, the 36-building tour and the other campuses' doors.

Frame rate at Olin measured 27, then 47, then 61 and 60 fps on the same code. The first run had two of my test browsers left open from earlier; the second had them closed, but the Mac was still busy with other programs. A side-by-side run against the old entrance did not happen: the old copy's server failed to start (exit 1, twice).

The PS2 look was then checked in two stills.

## After the new interface, jet pack, web swinging and clear paths

| Check | Result |
|---|---|
| Typecheck and build | Pass |
| Walks between campuses, archway, shuttle, two players, 36 buildings, Olin's doors | Pass, rerun after the last code change |
| Olin's stairs, seeing in through glass, West Hall, twin grand stairs, main entrance, 15 doors | Pass, run before the last camera change (under porches only) or alongside it |
| Relay unit tests / smoke test (protocol 3) | 22 of 22 / pass |
| Objects on roads and walks | About 57 trees and other items before. After: one Wellesley tree 7 cm over a path edge, plus items that belong there (posts, bollards, piers, wall ends, the hoop) |
| Jet pack: land and stand on the roofs of all six main Olin buildings | Pass |
| Random jet pack and web input at each campus | Player never inside a building. Camera inside one for 10 frames in one Wellesley run |
| Two real browsers: one flies, lands and swings, the other sees it | Pass |
| Every new button on desktop and emulated phone | Pass |
| Screens at 360x640, 390x844, 667x375, 1440x900 and 3840x2160 | Looked at, faults below fixed |
| Text contrast | 43 of 43 schemes, and each new pair at least 6.4:1. White on Olin Blue is 3.1:1 and used only for large text |
| Frame rate, nothing else running | 61 fps at each campus |

Failures: the first two-player flight stopped at 4.1 m because the test began under the Campus Center porch; it passed from open lawn. The first porch camera fix changed nothing, and photos showed two of four directions still blocked; the second fix cleared all of them. The `front` check still exits 1 on "sign is solid", because its test walk slips round a post.

## After simplifying the phone interface

Only the interface changed. While playing, a phone now shows the place name, three buttons and the thumb controls; the rest is in the menu.

- **Pass:** typecheck, build, walk, two-player, inside (36 buildings), shuttle, archway, doors, Olin's doors. A last style fix after these (two phone-only buttons showing on the desktop bar) was followed by typecheck, build, the desktop check and the phone button check only.
- **Phone buttons, all pass:** every button was clicked by script in emulated portrait and landscape, including the indoor floor plan. Screens were looked at in portrait, a small portrait phone and landscape. The final phone recheck was portrait only.
- **Walk, first run, 3 failed** (exit 1): a test mistake. Two suites were started on the same browser port and drove each other's browsers.
- **Walk, next two runs, held up on the way to Babson** (exit 1, twice; the second was also held up once on the way to Wellesley): repeated at 16 shuttle timings, one was held up at (7.8, -365.6), 2.1 m from a waiting van, and the same moment without vans was clear. The Wellesley hold-up was not traced. The run after that passed (exit 0).
- **Floor plan check, first run, failed**: the test used a building id that does not exist. Passed with the right one.
- **Not tested:** a real phone, Safari, Firefox.

## Failures along the way, and what they were

- **Two clients not seeing each other** (exit 1): a game bug. A player in a background tab never answered a newcomer. Fixed.
- **Camera inside buildings; straight-down view at East Hall**: game bugs. Fixed.
- **Archway was a painted panel over a solid wall**: a game bug. It is now cut through and lined.
- **Shuttle through the arch, "-1.0 s"** (exit 1): the test used seconds where the clock is in milliseconds. Passed once corrected.
- **Arch walk ending 2.9 m along** (exit 1): the test stopped after 90 frames. The rerun ended 15.2 m along, exit 0.
- **Probe crash, overall exit 1**: a measuring script failed; both game tests in that run exited 0.
- **Milas, Academic Center, Campus Center** (exit 1): the test walked into the low stone walls. Walking around them passes. At Milas a passer-by also took the E key; doors and waiting vans now win.
- **Long campus walks held up once** (exit 1, twice; the final full walk run is one of these): the walks use the real movement code but run far faster than real time, so vans barely move. A repeat that logged the cause found the player head-on against a van, with no fixed obstacle. Seventeen of 18 repeats had no hold-up.
- **Console errors** `OVERHEAD`, `passages is not iterable`, `ARCH_H` and the WebSocket error: all from earlier page loads, while files were being edited.

- **Building tour, "did not enter" for Olin** (exit 1): the test looked for a separate indoor scene, and Olin's buildings no longer use one. Passed once it accepted both.
- **Sinking into the West and East Hall terraces by about 0.5 m, and the Campus Center porch by 0.2 m**: game bugs, seen in door photos. Fixed.
- **Relay's own typecheck did not run**: `Cannot find type definition file for '@cloudflare/workers-types'`. The relay's packages are not installed here.

Found while matching Street View and adding the new rendering, all fixed:

- Pale vertical lines on West Hall's brick: bay windows cutting the wall behind them, and indoor partitions ending level with the brick.
- Flickering brick at the foot of Miller; a window over the "MILAS HALL" letters; a ledge through the "EAST HALL" letters.
- **Miller's glass drum was not solid**: a player could walk through it.
- Night was too dark to see the ground in the first version of the new lighting.

After the last edits (drum, planting bed, granite strips, one paving sliver) these were run again and passed: typecheck, build, walk, two-player, shuttle, archway, stairs, seeing through the glass, and Olin's 9 doors. One door run in between failed all 9 (exit 1) because it was started on the same browser port as the archway test, so its key presses never arrived; on its own port it passed. The interior, relay and room-reach checks ran just before those edits.

## Remaining visual limits

- A tree or its crown close behind the player can hide them until they move or turn the camera. On a real-time walk up the road through the arch, the player was hidden in 107 of 3,855 samples, about 0.4 s in one stretch.
- A passing van can briefly block the camera.
- Not checked: a real phone, the phone layout during play, Safari or Firefox, real network delay, and night, winter and the PS2 look at Babson and Wellesley. At Olin those were checked in still views, not in play.
- Just inside both West Hall doors and East Hall's lawn door, the stairs or a wall are straight ahead, so you have to walk around them.
