# Sources and attribution

What this world is built from, what each source supports, and what is a guess. Checked 26 December 2026.
This is a playable approximation, not a survey. Links marked **not read** refused automated readers, so only a search-result excerpt was seen.

## Data built into the game

| Source | Used for | Terms |
|---|---|---|
| [OpenStreetMap](https://www.openstreetmap.org/copyright), extract in `data/region_osm.json.gz` (2026-12-25T19:15:09Z) | Building outlines, roads, paths, water, woods, mapped entrances, archways | ODbL 1.0. Credit "© OpenStreetMap contributors" is on the title screen; a changed database must stay under ODbL |
| [USGS 3DEP](https://www.usgs.gov/3d-elevation-program) lidar elevation, `data/region_dem_3dep.tif.gz` | Terrain of all three campuses | US public domain |
| [NLCD 2021 tree canopy](https://www.mrlc.gov/data), `data/region_canopy_nlcd2021.tif.gz` | Where woods are dense. Single trees are scattered at random to match | US public domain |
| [USGS NAIP](https://www.usgs.gov/centers/eros/science/usgs-eros-archive-aerial-photography-national-agriculture-imagery-program-naip) aerials | Tower and dome positions | US public domain |
| [MassGIS Building Structures (2D)](https://www.mass.gov/info-details/massgis-data-building-structures-2-d) and 2025 aerials | Corrections to old outlines, `data/footprint_updates.json`. Olin's roads, paths, paving, lawns, beds, car parks, solar canopies and roofs, traced by eye to roughly half a metre (`src/data/olinGround.ts`) | Public record; credit: MassGIS (Bureau of Geographic Information), Commonwealth of Massachusetts EOTSS |

Google Maps, satellite and street-level views were only looked at. No Google image, texture or measurement file is in the game. See [Street View at Olin](#street-view-at-olin) for what looking at it changed.

## Olin's logo and visual identity

- `src/assets/olin-logo.svg`, `olin-logo-white.svg` and `favicon.ico` are olin.edu's own files, taken from https://www.olin.edu/ on 26 December 2026 and used unchanged (the header logo, the footer logo and the site icon).
- **They are Olin College's trademarks and no licence was found.** They are used at the project owner's request, on a site that says it is unofficial and fan-made. Permission has not been obtained. Ask Olin's Office of Strategic Communication; if it says no, remove the three files and the places that import them (`hud.ts`, `pauseMenu.ts`, `index.html`).
- The title screen always says the game is unofficial, fan-made and not affiliated with Olin.
- Colours, sentence case and the dotted rings follow Olin's 2023 brand guide. The black menu bar, navy blocks with overlapping circles and arrow buttons follow olin.edu. Barlow stands in for DIN. The layouts themselves are our own.

## Invented for play

- **Jet pack and web swinging** are game ideas, not anything at Olin. Speeds, ceiling and reach are chosen for fun. Roof heights come from the game's own building models, not a survey.
- **Moved off paths:** some lamps, racks, stalls, birches, shrubs, a hydrant and about 57 estimated roadside trees were nudged clear of roads and walks, so those exact spots are for walking, not evidence. Bollards, porch and canopy posts, piers, wall ends and the hoop stay, because they stand there by design.

## Not copied, because reuse rights are missing or unchecked

- Olin, Babson and Wellesley floor plans, the Webster and Babson conference-centre sheets, and architects' drawings: copyrighted. Room names and stated sizes are used as facts; no plan image is reproduced. In West and East Hall the order of rooms along each corridor follows the college's published plans, redrawn from scratch as simple shapes with rounded widths; West Hall's stairs and round lounge are also placed from them. Reuse rights for those plans are **unchecked**; ask Olin before publishing widely.
- The [Davis Museum gallery guide](https://github.com/perlamilk/gallery-guide) room outlines: no licence confirmed. Its geometry is not used.
- Photographs: used for reference only; none is in the game.

## Outlines corrected against newer sources

*Surveyed* means a published state outline (or its absence), checked against the 2025 aerial. *Approximate* means measured by eye. *Reported* means from an article only.

| Building | Change | Evidence | Why | Links |
|---|---|---|---|---|
| Science Complex | replace | surveyed | OSM still has the pre-2022 Science Center. Sage Hall was demolished and a new building opened in 2022. The state outline was drawn from 2021 imagery, during construction; the 2025 aerial shows the north wing a few metres wider. | [1](https://www.asce.org/publications-and-news/civil-engineering-source/civil-engineering-magazine/issues/magazine-issue/article/2023/07/saving-historic-wall-on-college-campus-showcases-ingenuity-teamwork) [2](https://www.som.com/projects/wellesley-college-new-building-and-science-center-renovations/) |
| Global Flora | replace | surveyed | Replaced the Ferguson Greenhouses in 2019; OSM still has the old outline and name. | [1](https://worldarchitecture.org/architecture-news/evgcv/kennedy-violich-architecture-reinterprets-standalone-greenhouse-typology-with-global-flora.html) |
| way/id 43360062 | remove | surveyed | Part of the old greenhouses: absent from the current state layer and the 2025 aerial. |  |
| way/id 43360059 | remove | surveyed | Small building south of the observatory: absent from the current state layer and the 2025 aerial. |  |
| way/id 217061407 | remove | surveyed | Small building west of the Science Complex: absent from the current state layer and the 2025 aerial. |  |
| Modular buildings | add | surveyed | Four linked flat-roofed blocks east of the Science Complex, in the state layer since 2019 and standing in the 2025 aerial. Not in OSM. A 2021/22 campus map lists 'Modular Classrooms'; that these are those is an inference, and present use is unknown. | [1](https://cs.wellesley.edu/~anderson/icpc/Wellesley-College-campus-map-annotated.pdf) |
| way/id mg216523 | add | surveyed | In the state layer from 2025 imagery; not in OSM. |  |
| way/id mg216399 | add | surveyed | In the state layer from 2025 imagery; not in OSM. |  |
| Kao Health Center and Simpson Cottage | rename | approximate | Simpson Hall was demolished; the two-storey Kao health center opened in fall 2025 beside the restored Simpson Cottage. No published outline found. The old shape is kept because the 2025 aerial shows new and old roofs filling about the same area. | [1](https://thewellesleynews.com/21615/news/vivian-a-kao-health-counseling-center-opens-as-new-home-for-wellesleys-health-and-counseling-services/) |
| way/id 43360053 | remove | reported | Dower was torn down in 2025 (it is still standing in the spring 2025 aerial). Temporary residence halls were going up on the site from October 2026. No plan or confirmed count was found, so the site is left empty. | [1](https://thewellesleynews.com/24132/news-investigation/first-two-temporary-residence-halls-to-be-built-in-coming-weeks/) |
| Pendleton West addition | add | approximate | The 2017 addition is missing from OSM and from the state layer. Main block only, measured by eye from the roof in the aerial (about 1-2 m). The low planted roof, terrace and bridges to Jewett are left out. | [1](https://kierantimberlake.com/work/pendleton-west/) [2](https://www.consigli.com/project/pendleton-hall-west-renovation-addition/) |
| way/id 42650806 | remove | reported | Babson's upper parking deck: demolition completed August 2025. A new Executive Lodge is under construction there (due summer 2027). It is not drawn. | [1](https://babson.edu/facilities-management/capital-projects/executive-lodge-and-conference-center/) |

## Doors

The game says which kind each door is. Most door designs are generic. The fronts of Tomasso, Babson Commons, Glavin, Clapp, Alumnae and Houghton are modelled by eye from photographs.

| Count (Babson and Wellesley) | Basis |
|---|---|
| 6 | OpenStreetMap maps an entrance there |
| 8 | A source says which side; the spot along the wall is estimated |
| 4 | **Unverified.** Side worked out from a photo or description |
| 53 | **Unverified.** Placed where a footpath meets the wall |
| 59 | **Unverified.** Placed on the wall nearest a path or road |

Olin's own doors sit at the doors modelled earlier from photographs. Milas's door point was moved 3 m to the modelled glass doors, and East Hall's lawn door 4 m to the one under the letters. The Large Project Building's staff door and the Weissman Foundry door position are guesses.
Clapp Library: the real main entrance is a columned front up broad steps. It is now modelled on the east wall. Which wall it is on was **inferred** from photographs and the 2025 aerial, and the broad steps are left out.

Doors with a known or inferred side:

- Green Hall/Founders (documented side): Green Hall's main doors are described on the west front, facing the Academic Quad.
- Pendleton Hall (inferred): A 2011 photo shows the gabled entrance bay facing the quad lawn, which lies south of Pendleton.
- Alumnae Hall (documented side): The arcaded portico on the north side was glazed in 2010 as the lobby.
- Kao Health Center and Simpson Cottage (documented side): The student paper says the Kao health center's public entrance is on the east.
- 43360020 (documented side): The front door is up a few steps from the plaza shared with Jewett and the cinema.
- Horn Library (documented side): The way in is through Babson Commons, which faces College Drive.
- Webster Center (documented side): The official floor plan puts the main vestibule in the glass bay on College Drive (north).
- Glavin Family Chapel (inferred): Photographed where the low glass wing meets the stone cube, on the campus-path side; east is inferred.
- Hollister Building (inferred): Glass entry by the stair tower; an orientation schedule calls it the globe side, which suggests north.
- Babson Executive Conference Center (documented side): The floor-plan sheet puts the vestibule at the Snyder Drive turnaround.
- Reynolds Student Center (documented side): The glass entrance pavilion faces the road on the north side.

## Rooms: three separate questions

Every room card answers these separately.

1. **Does the room exist?** 255 documented (the college, its architect or operator), 14 reported (press or a third party), 6 unverified.
2. **Where is it?** Always a sketch. Outside Olin every floor is a lobby and a corridor of our own arrangement. Olin's six core buildings are covered below. A room marked "floor not confirmed" may be on another floor.
3. **How big is it?** Never a survey. 12 *printed* (the source states dimensions), 24 *scaled* (read off a published plan, approximate), 239 *estimates* of ours, including those revised for the Large Project Building, Glavin Chapel and Global Flora.

Printed sizes are the Babson conference-centre rooms and Trim's Village Cafe (its sheet says both 869 sq ft and 20 x 10 ft, which disagree). Scaled sizes are the Webster and Len Green rooms and Olin's residence-hall lounges and doubles.
The layout currently compresses no room; if one ever is, its card shows both the listed and the drawn area.

### Olin's six core buildings

These are drawn inside the real outline, behind the real windows.

| Building | What the room positions rest on |
|---|---|
| West Hall, East Hall | Room order from the published plans, fitted to the outlines to about 1.5 m and 3 m. West's split level is drawn flat |
| Miller Academic Center | Rooms and floors are published; the corridor along the O is in photographs. The order behind it is **guessed from room numbers** |
| Milas Hall, Campus Center, Large Project Building | No public plan. **Placed from descriptions and photographs** |

Stairs, furniture and everyone inside are invented. So are the number and colours of parked cars. The height of the Campus Center's canopy and roof fans is an estimate.
The aerial shows shadow over the middle of the lane to West Hall's north door, so that stretch follows OpenStreetMap.

### Unverified: seen only in a search result

| Claim | Page (not read) |
|---|---|
| Tishman Commons, Wellesley campus center | https://www.wellesley.edu/academics/academic-centers |
| Sargent Concert Salon, up to 40 seats | https://magazine.wellesley.edu/node/12861 |
| Sculpture Court, Jewett | https://www.wellesley.edu/art/resources/node/42363 |
| Fitness mezzanine, Keohane Sports Center | https://www1.wellesley.edu/athletics/facilitieshours |
| Exhibition hall, Blank Center | https://www.newswise.com/articles/babson-dedicates-new-facility-for-entrepreneurship |
| Faculty offices on that Olin floor | https://olin.edu/bios/robert-martello |

Also unverified, and labelled so in the room text: about 300 seats in Norden Auditorium, 10,000 sq ft for the Olin library, Chandler Pool's lanes and diving well, the rehearsal hall's level, and the "black box" and "ballroom" details of the Ruth Nagel Jones Theatre (the page read confirms only that the theatre exists). Anderson Forum was removed: no page for it could be found.

### Room sources

| Source | Rooms | Buildings | Existence | Sizes |
|---|---|---|---|---|
| https://www.olin.edu/sites/default/files/2024-03/WH01_2425.png | 21 | West Hall | documented | scaled, estimate |
| https://www.olin.edu/sites/default/files/2024-04/EH01_2425.png | 21 | East Hall | documented | estimate, scaled |
| https://visitour.io/wellesley-college | 16 | Wang Campus Center, Pendleton Hall, Jewett Arts Center, Science Complex, Schneider Center and Billings Hall | documented | estimate |
| https://helpdesk.olin.edu/TDClient/314/Portal/KB/ArticleDet?ID=15122 | 15 | Milas Hall, Miller Academic Center, Campus Center | documented | estimate |
| https://www.babson.edu/media/babson/assets/executive-conference-center/Babson-HELV-BECC-Floor-Plan-(1).pdf | 12 | Babson Executive Conference Center | documented | printed, estimate |
| https://www.babson.edu/media/babson/assets/sustainability-office/WebsterCenter-1st-Floor.pdf | 11 | Len Green Recreation and Athletics Complex | documented | estimate, scaled |
| https://www.babson.edu/media/babson/assets/undergraduate-orientation/Fall2026_UgradOrientationSchedule.pdf | 9 | Olin Hall (Babson), Hollister Hall | documented | estimate |
| https://olin.smartcatalogiq.com/en/2025-26/student-handbook/campus-safety-and-operations/campus-operations-policies/ | 7 | Miller Academic Center, Campus Center | documented | estimate |
| https://babson.edu/babsonarts/sorenson-center-for-the-arts/performance-venues-and-practice-rooms/ | 7 | Sorenson Center, Trim Dining Hall and Roger's Pub, Hollister Hall | documented | estimate |
| https://www.vanderweil.com/project/babson-college-weissman-foundry/ | 7 | Weissman Foundry | documented | estimate |
| https://github.com/perlamilk/gallery-guide | 7 | Davis Museum | reported | estimate |
| https://olin.smartcatalogiq.com/en/2026-27/student-handbook/student-affairs-and-resources/residence-life/community-spaces | 6 | Campus Center, East Hall | documented | estimate |
| https://www.babson.edu/media/babson/assets/plan-your-visit/Babson-Walking-Tour-Map.pdf | 6 | Reynolds Student Center, Babson Commons at Horn Library | documented | estimate |
| https://machineshop.olin.edu/spaces | 5 | Miller Academic Center | documented | estimate |
| https://blogs.wellesley.edu/thedirt/category/foundersgreen/ | 5 | Green Hall and Founders Hall | documented | estimate |
| https://www.designlabarch.com/wellesleytowercourt | 5 | Tower Court and Severance | documented | estimate |
| https://wellesleyblue.com/sports/2024/4/24/information-facilities-ksc-index.aspx | 5 | Keohane Sports Center | documented | estimate |
| https://www.designlabarch.com/cs-voices-whitin | 5 | Whitin Observatory | documented | estimate |
| https://www.olin.edu/sites/default/files/2022-08/Facilities%20%40%20Olin%20College%202021%20update.pdf | 4 | Miller Academic Center, Large Project Building | documented | estimate |
| https://babson.edu/undergraduate/student-life/residential-life/student-spaces/ | 4 | Reynolds Student Center | documented | estimate |
| https://www.sasaki.com/?p=159 | 4 | Park Manor West | documented | estimate |
| https://library.wellesley.edu/2025/09/08/clapp-library-reopens/ | 4 | Clapp Library | documented | estimate |
| http://www.perrydean.com/olin-campus-center | 3 | Campus Center | documented | estimate |
| https://faainc.com/project/the-commons-at-horn-library-babson-college | 3 | Babson Commons at Horn Library | documented | estimate |
| https://www.gilbaneco.com/?p=2497 | 3 | Trim Dining Hall and Roger's Pub | documented | estimate |
| https://www.babson.edu/undergraduate/student-life/residential-life/housing/residence-halls/park-manor-central/ | 3 | Park Manor Central | documented | estimate |
| https://kierantimberlake.com/work/houghton-memorial-chapel-and-multifaith-center/ | 3 | Houghton Chapel and Multifaith Center | documented | estimate |
| https://worldarchitecture.org/architecture-news/evgcv/kennedy-violich-architecture-reinterprets-standalone-greenhouse-typology-with-global-flora.html | 3 | Global Flora | documented | estimate |
| https://library.olin.edu/library-of-things.php | 2 | Milas Hall | documented | estimate |
| https://library.olin.edu/policies.php | 2 | Milas Hall, Campus Center | reported, documented | estimate |
| https://entrepreneurship.babson.edu/hidden-places-on-campus | 2 | Sorenson Center, Babson Commons at Horn Library | documented | estimate |
| https://babson.edu/graduate/student-experience/campus-life/ | 2 | Olin Hall (Babson) | documented | estimate |
| https://entrepreneurship.babson.edu/magazine-archive/2015/05/11/a-new-home-for-students/ | 2 | Park Manor West | documented | estimate |
| https://thewellesleynews.com/21478/news/the-wait-is-over-right-clapp-library-reopens-after-a-year-and-a-half-of-renovation/ | 2 | Clapp Library | documented | estimate |
| https://www.som.com/projects/wellesley-college-new-building-and-science-center-renovations/ | 2 | Science Complex | documented | estimate |
| https://sladenfeinstein.com/index.php/projects/details/wellesley-college | 2 | Diana Chapman Walsh Alumnae Hall | documented | estimate |
| https://www.designlabarch.com/schneider-center | 2 | Schneider Center and Billings Hall | documented | estimate |
| https://thewellesleynews.com/21615/news/vivian-a-kao-health-counseling-center-opens-as-new-home-for-wellesleys-health-and-counseling-services/ | 2 | Kao Health Center | documented | estimate |
| https://olin.edu/blogs/couch-campus-not-using-computers-computer-lab | 1 | Milas Hall | reported | estimate |
| https://www.olin.edu/student-life-health-wellness/resources-campus-supplies | 1 | Milas Hall | documented | estimate |
| https://www.olin.edu/blogs/couch-campus-secret-spot | 1 | Milas Hall | reported | estimate |
| https://www.olin.edu/admission/connect | 1 | Milas Hall | documented | estimate |
| https://olin.edu/bios/robert-martello | 1 | Milas Hall | unverified | estimate |
| https://pages.olin.edu/greenhouse | 1 | Miller Academic Center | reported | estimate |
| https://rawnarch.com/projects/babson-reynolds.html | 1 | Reynolds Student Center | documented | estimate |
| https://commons.wikimedia.org/wiki/File:Inside_Reynolds_Campus_Center,_Babson_College.jpg | 1 | Reynolds Student Center | documented | estimate |
| https://www.babson.edu/babsonarts/sorenson-center-for-the-arts/ | 1 | Reynolds Student Center | documented | estimate |
| https://babson.edu/babsonarts/sorenson-center-for-the-arts/facility-rental-information/ | 1 | Sorenson Center | documented | estimate |
| https://www.praarch.com/rogers-pub | 1 | Trim Dining Hall and Roger's Pub | documented | estimate |
| https://www.draws.com/wp-content/uploads/2017/12/Babson_College_Tomasso_Hall.pdf | 1 | Tomasso Hall | documented | estimate |
| https://www.rawnarch.com/projects/babson-glavin.html | 1 | Glavin Family Chapel | documented | estimate |
| https://www.atos.org/node/1105 | 1 | Knight Auditorium | documented | estimate |
| https://www.newswise.com/articles/babson-dedicates-new-facility-for-entrepreneurship | 1 | Blank Center for Entrepreneurship | unverified | estimate |
| https://www.mds-bos.com/babson-college-hollister-hall | 1 | Hollister Hall | documented | estimate |
| https://archinect.com/news/article/28547/a-centerless-campus-center | 1 | Wang Campus Center | reported | estimate |
| https://commons.wikimedia.org/wiki/File:Punch's_Alley.jpg | 1 | Wang Campus Center | documented | estimate |
| https://www.wellesley.edu/academics/academic-centers | 1 | Wang Campus Center | unverified | estimate |
| https://www.saxbyscoffee.com/news-item/saxbys-partnering-with-wellesley-college/ | 1 | Clapp Library | documented | estimate |
| https://shepleybulfinch.com/renewal-by-design-reimagining-clapp-library-at-wellesley-college/ | 1 | Clapp Library | documented | estimate |
| https://thewellesleynews.com/23889/news-investigation/green-hall-opens-after-year-long-closure/ | 1 | Green Hall and Founders Hall | documented | estimate |
| https://magazine.wellesley.edu/node/12861 | 1 | Pendleton Hall | unverified | estimate |
| https://www.architecturalrecord.com/articles/13053-pendleton-west-addition-and-renovation-at-wellesley-college-by-kierantimberlake | 1 | Pendleton Hall | documented | estimate |
| https://kierantimberlake.com/work/pendleton-west/ | 1 | Pendleton Hall | documented | estimate |
| https://www.wellesley.edu/art/resources/node/42363 | 1 | Jewett Arts Center | unverified | estimate |
| https://arquitecturaviva.com/works/museo-davis-en-wellesley-college | 1 | Davis Museum | documented | estimate |
| https://www.asce.org/publications-and-news/civil-engineering-source/civil-engineering-magazine/issues/magazine-issue/article/2023/07/saving-historic-wall-on-college-campus-showcases-ingenuity-teamwork | 1 | Science Complex | documented | estimate |
| https://en.wikipedia.org/wiki/Wellesley_College | 1 | Houghton Chapel and Multifaith Center | documented | estimate |
| https://www.fisherdachs.com/portfolio/wellesley-college-barstow-stage-at-alumnae-hall/ | 1 | Diana Chapman Walsh Alumnae Hall | documented | estimate |
| https://www.theatreinboston.com/theatre/ruth-nagel-jones-theatre/42/ | 1 | Diana Chapman Walsh Alumnae Hall | reported | estimate |
| https://thewellesleynews.com/17245/news-investigation/unveiling-renovations-in-severance-and-tower-court-west/ | 1 | Tower Court and Severance | documented | estimate |
| https://blogs.wellesley.edu/thedirt/category/field-house/page/2/ | 1 | Keohane Sports Center | reported | estimate |
| https://wellesleyblue.com/sports/2024/4/24/information-facilities-fieldhouse-index.aspx | 1 | Keohane Sports Center | documented | estimate |
| https://www1.wellesley.edu/athletics/facilitieshours | 1 | Keohane Sports Center | unverified | estimate |

All of these pages are copyrighted by their owners unless they say otherwise. Only facts are used, in our own words.

## Building looks

Storeys and materials follow the sources above where one says so. Storey heights, colours, window patterns and any building without a source are estimates by eye. Weissman Foundry's height is an estimate.

## Street View at Olin

Twenty-one panoramas of the campus itself, **all from September 2010**, were gone through one by one, and 24 matching views were taken in the game to compare. A panorama bends straight lines and exaggerates near things, so shapes were judged in flattened views from the same spot, and sizes come from the outlines, not from the pictures. Where 2010 and the 2025 aerial disagree, the aerial wins.

| Building or place | What changed because of it |
|---|---|
| West and East Hall | Buff over red brick, hung windows, corner bays, deep zinc roof edge, zinc entrance blocks, East's terrace at ground level, clipped shrubs |
| Miller | Fin wall, glass drum with its own doors, small-windowed tower, evergreen bed (also in the aerial) |
| Milas | Red brick below the O and buff above, glass front in bands, five granite balls, stair with upright bars |
| Campus Center | Porch outline and end wall |
| Grounds | Three flagpoles, juniper slopes, granite strips across the dark paving band (positions from the aerial), lamps along the Great Lawn (positions from the aerial) |

Still inferred, or knowingly different:

- The outer two flags could not be read, so they are plain. Only the middle one is clearly the US flag.
- Exact places of single shrubs, brick sizes and colours are by eye.
- Rows of young maples stood along the Great Lawn in 2010. They were first left out; later photographs show tree rows, so rows are now drawn, with spacing by eye.
- Miller's drum doors are level with the paving in reality; in the game the floor is about 1.3 m higher, so there are steps.
- West Hall's patio is raised in the game and level in the photographs. Milas Hall's recessed upper balcony, the plaza's drain strip and the birch grove at the drop-off are not modelled.
- No panorama was studied for the Large Project Building or Lot B. The Great Plain Avenue entrance has its own section below, from newer panoramas.

Panorama IDs, with approximate map position in game metres (GPS can be off by a few metres): mJAq1tOyu0DTTsk4fSp-Mg (-7.5,5.5); f3Ec8ZsDYSO3xIfZxz0hbg (-45.6,8.3); srl2va-k4J524ka9BBM98Q (-32.3,-28.6); epwRMLR59kFMdB3VqdheIA (-32.6,-63); ujA1bNZ6OfS4PUWdJ3wBLw (-90.3,9.9); aLi5UtJnMXbFJCGL7tVOrg (7.7,20.3); mZnbjFXSc8qM0Whd9tZIlA (61.4,45.5); QHDV4T0EujL3O67LkXh8PQ (107.8,81.4); Pz2cCzO2NPkedopNOXfyJg (52.4,-61.4); 4MWPh_3Oe_4TnSEz8A3blw (158,25.6); 5ybK0hVMeod_6CoMdw97Tg (-3.5,147); E1_wMJDxhsXhEnELIg4CLQ (-125.6,43.6); bt4ZF7lcihQ6L0tTGIWpDQ (-28.6,4.6); 7VpEQ4ItbUiXEv8BjCIgAA (-66.7,13); HJKmDKGkmG4fQsu4eKD_iQ (6.6,-41.1); vpXWSnYu99luGdkQuzndIQ (-20,-91.5); h9lMEumPkKIyKJ71QEL2Qg (86.6,-30.1); t6xt4i7A5dHOKSNV45iAuQ (-166,24.8); a0EYzRfDPLH2DJqB_0keDg (-3.5,46.9); a1hfvuJuLfOUboA_lOInFw (-100.5,61.6); LMzLrJTckpIP27xBiF6jcQ (-76.5,7.5).

### The main entrance on Great Plain Avenue

Three panoramas from **July 2025** were studied: tHWqjUjgB2YyBNjoG6ls3A (-54.9,478.3), gGxTmhFqpdVj7OOPXdTTrw (-83.5,467.6) and YZI0499to328-ph621-I8Q (-44.7,489.3). So were two photographs, from [WBUR, 2023](https://media.wbur.org/wp/2023/07/0714_olin-admissions03-2560x1708.jpg) and [Patch, 2012](https://patch.com/img/cdn/users/393235/2012/09/raw/be6b85ca34ad89cc2da27a04fc596fbe.jpg). All are copyrighted and were only looked at; the stone, letters and signs are drawn by the game's own code.

| Detail | What it rests on | What is guessed |
|---|---|---|
| A curved stone wall on **both** corners, each between two tall capped pillars and with a lower wall along the avenue | The panoramas and photographs; places from the state's 2025 aerial | Heights, curve, and places to about half a metre to a metre |
| Silver letters, "Franklin W Olin College of Engineering" | The panoramas and photographs | The typeface is a similar one, not a copy. Letter size |
| Grass beds, shrubs, hedge, purple-leaved trees, planted median | The panoramas; median and beds also in the aerial | Species, number and exact places of plants; their autumn and winter colours |
| Kerbs, footpaths, crossing, lanes, arrows and hatching | The 2025 aerial, checked against the panoramas | Line widths; the far end of each marking |
| Two lamps with blue banners; OLIN WAY, SPEED LIMIT 35 and walkers-ahead signs | The panoramas | Heights. The banners are plain |

Left out: a small white traffic sign that could not be read, the "MA-135" and bicycle symbols on the road, and anything written on the banners.

## Photos and videos

Studied in December 2026 to correct the buildings, grounds and rooms. **All of it is copyrighted and was only looked at. No picture, frame or texture from it is in the game.** Instagram asks for a login, so only the few thumbnails Google Images shows were seen. Pictures were compared by eye, so colours, spacings and sizes read from them are estimates.

**Videos, watched as stills**

| Video | Used for |
|---|---|
| [Virtual Walking Tour, 4K](https://www.youtube.com/watch?v=WnqXHDVwlxU) (University Walk Tour, about 2021) | Every Olin building from the paths, dorm bays, Miller's piers and name wall, planting |
| [Foliage-filled drone flight](https://www.youtube.com/watch?v=o7OoPTbPcq0) (Olin College, about 2023) | Roofs, penthouses, tree rows |
| [Virtual Tour of Olin](https://www.youtube.com/watch?v=_Kmu67fOGM8) (Olin admission, 2026) | Dining hall, library, shops, studios |
| [West Hall Dorm Tour](https://www.youtube.com/watch?v=YFM8SwjbapU) (Olin admission, about 2025) | Lounge, kitchen, student rooms |

**Photographs**

| Place | Where they were seen |
|---|---|
| Olin, outside | olin.edu campus pictures and the September 2024 aerial; Perry Dean Rogers (architect); namu.wiki; philip.greenspun.com aerial, 2006; magellancounseling; newengland.com; Alamy; Shutterstock; WBUR; campusencounters.wordpress.com |
| Olin, inside | olin.edu; machineshop.olin.edu/spaces; rebeccasculinarygroup.com/olin |
| Babson | Search-result pictures only: Tomasso Hall (Babson Centennial, Wikimedia Commons, Shutterstock), Babson Commons (babson.edu, Lee Kennedy, Finegold Alexander), Glavin Chapel (William Rawn Associates, EJP) |
| Wellesley | Search-result pictures only: Clapp Library (Shepley Bulfinch, Wikimedia Commons, Wellesley Magazine), Alumnae Hall (Architizer, Architect Magazine, Ann Beha), Wang Campus Center (ArchDaily, Alamy), Science Complex (Metropolis, Dezeen), Houghton Chapel (ThoughtCo, William Sloan) |

| Building or place | What changed because of it |
|---|---|
| Miller | 21 brick piers, plain brick name wall, zinc top storey, louvred box |
| Milas, Campus Center | Court side of Milas; Campus Center penthouse, dining bay, dorm side and benches |
| West Hall | Glass bays moved to where the video shows them |
| Olin grounds | Tree rows, granite wall by the oval, shrubs, banner posts, pond, old asphalt ball court |
| Olin rooms | Floors, chairs, tables and wall colours; library columns and blue stacks, maple panels in Norden, the shops' coloured walls, sticky-note walls, dorm sofas and orange kitchen |
| Tomasso, Babson Commons, Glavin | White portico and steeple; five tall arches; white cube |
| Clapp, Alumnae, Houghton, Wang | Columned front; glazed arcade; Gothic front and spire; tall light shaft |

Still inferred, or knowingly different:

- Where in each room the furniture and coloured walls stand is a sketch. One accent wall may be on the wrong side.
- Heights of the Tomasso steeple, the Commons front, the Wang shaft and the Clapp and Alumnae fronts are by eye.
- Not modelled: Clapp's broad steps and the Science Complex timber portal.
- Three more videos were found and not watched: `nWW9gX6VdGo`, `jRqlFwZD0LI`, `YKXX5Zbj42c`.

### Details added from closer looks

Looked at only; no image is in the game. Positions are read by eye against buildings in the same picture, so they are estimates, good to a metre or two at best.

| Detail | What it rests on | What is guessed |
|---|---|---|
| Direction sign, hydrant and birches north of the Campus Center | The walking tour, about 6:08 to 6:32, close up: wording, arrows, map panel, colours | Exact spot, height, number of birches. The map panel is a loose sketch, not a copy |
| Campus Center's north side: windowless zinc wall with a louvre, and the glazed porch doors | The same frames. The game had brick with windows and a door there | Heights and widths |
| Eleven hoop bike racks on the lane behind the Campus Center | The walking tour, about 9:32 and 9:38; the hoops were counted | Spacing |
| Hydrant by West Hall | The walking tour, about 9:25 and 11:44 | Exact spot |
| West Hall's round lounge, its glass bay and the curved and straight stairs | The college's published floor plans for position (reuse rights **unchecked**, redrawn, not copied); the walking tour for the bay outside | Stairs are widened so a player fits. Furniture positions, ceiling heights and the mural's design. The real building is split-level; this one is flat |
| Twin grand stairs, the road at their foot and the Great Lawn's kerb | The state's 2025 aerial for where the stairs end, the kerb round the lawn, the wall by the road and the lamp; the walking tour, about 8:06 to 8:33, for two flights with a landing and rails with bent-over ends. OpenStreetMap draws both stairs on to the middle of the road, about 3 m too far | Number of steps, landing length, side walls, wall and kerb heights |
| Dining hall stage, screen and six clocks | A photograph on olin.edu's dining page | **Which end of the hall it is at is unknown.** The walls behind it stand free as a sketch, and all sizes are by eye |
| Olin Hall at Babson: glass front, forecourt, brick wings, set-back third floor, glass vault | Photographs on babson.edu and entrepreneurship.babson.edu; the state's 2025 aerial and OpenStreetMap place the forecourt in the south recess and show the vault | Heights, window counts and the sides no photograph shows. The rooms inside are still a sketch |

## Shuttle

| Claim | Basis |
|---|---|
| Stops, order and times | [Babson's 2025-26 schedule](https://www.babson.edu/media/babson/assets/isss/AY-2025-2026-BOW-Shuttle-Schedule.pdf), read |
| Which streets it takes | **Inferred**: the quickest drive on mapped roads. Drawn dashed on the map |
| Where each stop's kerb is | **Inferred** from campus maps |
| The van's look, size and 12 seats | **Inferred** |
| A van about every 2 3/4 minutes, at all hours | **Game choice.** The real one runs to a timetable, Monday to Saturday, and needs a college ID |
| Green Hall archway | OSM maps the road as passing through the building. Its 3.7 m height and square shape are estimates |

The sources disagree on a 12:10 or 12:40 trip and on which nights have late trips. The game uses Babson's 12:40, and leaves the late trips out. The [Wellesley page](https://www.wellesley.edu/about-us/offices-departments/transportation/shuttle-bus-schedule) was **not read**.

## Known gaps

- Interiors are not floor plans. Most buildings on the three campuses can't be entered: 36 can.
- Dower's replacement halls are not drawn (planned February 2026 to July 2027).
- Olin Way: the landmark text says about 20 m of climb; the lidar gives about 13 to 14 m.
