/**
 * What is inside the buildings you can enter.
 *
 * Real: the rooms. Each one is named by a source, listed with it, and marked with how good that source is.
 * Not real: the layout. No floor plan is reproduced here. Some colleges publish plans, but they are copyrighted
 * drawings, and the one set of traced Davis Museum plans we came across has no licence we could confirm. So
 * scene/interior.ts arranges every floor the same simple way (a lobby, then rooms off a corridor), and the game
 * says so at every entrance.
 *
 * Three things are kept apart, and the room cards show all three:
 *   1. that the room exists: `ev`
 *   2. where it is: always a sketch; `floorUnknown` when even the floor is a guess
 *   3. how big it is: `size`. Nothing here is a surveyed measurement.
 */

/**
 * documented: the college, its architect or operator says so. reported: press, a blog or a third party.
 * inferred: worked out. unverified: seen only as an excerpt in a search result, because the page itself could not be
 * read (most wellesley.edu pages turn automated readers away), so nobody has checked it.
 */
export type Evidence = 'documented' | 'reported' | 'inferred' | 'unverified';

/**
 * printed: the source states the dimensions. scaled: measured off a published plan by its scale, so approximate.
 * estimate: our guess from the kind of room and the size of the building.
 */
export type SizeEvidence = 'printed' | 'scaled' | 'estimate';

export type RoomKind =
  | 'lobby' | 'lounge' | 'cafe' | 'dining' | 'kitchen' | 'library' | 'study' | 'class' | 'office' | 'auditorium' | 'chapel' | 'gym' | 'pool'
  | 'fitness' | 'court' | 'studio' | 'lab' | 'gallery' | 'shop' | 'store' | 'music' | 'bedroom' | 'laundry' | 'atrium' | 'greenhouse' | 'dome' | 'service';

export interface RoomSpec {
  name: string;
  kind: RoomKind;
  /** Floor area, m². See `size` for where it comes from; it may be drawn smaller to fit the building. */
  area: number;
  size: SizeEvidence;
  ev: Evidence;
  /** Key into INTERIOR_SOURCES */
  src: string;
  detail: string;
  /** The source names the room but not its floor. */
  floorUnknown?: boolean;
}

export interface FloorSpec {
  label: string;
  rooms: RoomSpec[];
}

export interface DoorSpec { at: [number, number]; out: [number, number]; why: string; floor?: number }

export interface InteriorSpec {
  /** OSM way id */
  id: string;
  name: string;
  campus: 'olin' | 'babson' | 'wellesley';
  /** Bottom to top */
  floors: FloorSpec[];
  /** Index of the floor the main door opens onto */
  entry: number;
  note: string;
  /** Olin's core buildings are not in the region data: the door and where you step out. */
  door?: DoorSpec;
  /** More ways in, for Olin's core buildings. `floor` is the floor each one opens onto. */
  moreDoors?: DoorSpec[];
}

export const INTERIOR_SOURCES: Record<string, string> = {
  visitour: 'https://visitour.io/wellesley-college',
  archinect: 'https://archinect.com/news/article/28547/a-centerless-campus-center',
  punch: "https://commons.wikimedia.org/wiki/File:Punch's_Alley.jpg",
  clapp: 'https://library.wellesley.edu/2025/09/08/clapp-library-reopens/',
  clappnews: 'https://thewellesleynews.com/21478/news/the-wait-is-over-right-clapp-library-reopens-after-a-year-and-a-half-of-renovation/',
  shepley: 'https://shepleybulfinch.com/renewal-by-design-reimagining-clapp-library-at-wellesley-college/',
  saxbys: 'https://www.saxbyscoffee.com/news-item/saxbys-partnering-with-wellesley-college/',
  dirt: 'https://blogs.wellesley.edu/thedirt/category/foundersgreen/',
  greennews: 'https://thewellesleynews.com/23889/news-investigation/green-hall-opens-after-year-long-closure/',
  kt: 'https://kierantimberlake.com/work/pendleton-west/',
  record: 'https://www.architecturalrecord.com/articles/13053-pendleton-west-addition-and-renovation-at-wellesley-college-by-kierantimberlake',
  davis: 'https://arquitecturaviva.com/works/museo-davis-en-wellesley-college',
  davis3p: 'https://github.com/perlamilk/gallery-guide',
  som: 'https://www.som.com/projects/wellesley-college-new-building-and-science-center-renovations/',
  asce: 'https://www.asce.org/publications-and-news/civil-engineering-source/civil-engineering-magazine/issues/magazine-issue/article/2023/07/saving-historic-wall-on-college-campus-showcases-ingenuity-teamwork',
  chapel: 'https://kierantimberlake.com/work/houghton-memorial-chapel-and-multifaith-center/',
  wikiw: 'https://en.wikipedia.org/wiki/Wellesley_College',
  barstow: 'https://www.fisherdachs.com/portfolio/wellesley-college-barstow-stage-at-alumnae-hall/',
  sladen: 'https://sladenfeinstein.com/index.php/projects/details/wellesley-college',
  tower: 'https://www.designlabarch.com/wellesleytowercourt',
  severance: 'https://thewellesleynews.com/17245/news-investigation/unveiling-renovations-in-severance-and-tower-court-west/',
  schneider: 'https://www.designlabarch.com/schneider-center',
  ksc: 'https://wellesleyblue.com/sports/2024/4/24/information-facilities-ksc-index.aspx',
  fieldhouse: 'https://wellesleyblue.com/sports/2024/4/24/information-facilities-fieldhouse-index.aspx',
  pool: 'https://blogs.wellesley.edu/thedirt/category/field-house/page/2/',
  whitin: 'https://www.designlabarch.com/cs-voices-whitin',
  flora: 'https://worldarchitecture.org/architecture-news/evgcv/kennedy-violich-architecture-reinterprets-standalone-greenhouse-typology-with-global-flora.html',
  kao: 'https://thewellesleynews.com/21615/news/vivian-a-kao-health-counseling-center-opens-as-new-home-for-wellesleys-health-and-counseling-services/',
  // Pages that could not be opened (403): only a search-result excerpt was seen, so rooms citing them are 'unverified'
  tishman: 'https://www.wellesley.edu/academics/academic-centers',
  salon: 'https://magazine.wellesley.edu/node/12861',
  sculpture: 'https://www.wellesley.edu/art/resources/node/42363',
  fitness: 'https://www1.wellesley.edu/athletics/facilitieshours',
  blank: 'https://www.newswise.com/articles/babson-dedicates-new-facility-for-entrepreneurship',
  bios: 'https://olin.edu/bios/robert-martello',
  // (opened and read)
  rnj: 'https://www.theatreinboston.com/theatre/ruth-nagel-jones-theatre/42/',

  bmap: 'https://www.babson.edu/media/babson/assets/plan-your-visit/Babson-Walking-Tour-Map.pdf',
  barts: 'https://babson.edu/babsonarts/sorenson-center-for-the-arts/performance-venues-and-practice-rooms/',
  breynolds: 'https://rawnarch.com/projects/babson-reynolds.html',
  breynoldsphoto: 'https://commons.wikimedia.org/wiki/File:Inside_Reynolds_Campus_Center,_Babson_College.jpg',
  bspaces: 'https://babson.edu/undergraduate/student-life/residential-life/student-spaces/',
  bartsmain: 'https://www.babson.edu/babsonarts/sorenson-center-for-the-arts/',
  barental: 'https://babson.edu/babsonarts/sorenson-center-for-the-arts/facility-rental-information/',
  bgrad: 'https://babson.edu/graduate/student-experience/campus-life/',
  borient: 'https://www.babson.edu/media/babson/assets/undergraduate-orientation/Fall2026_UgradOrientationSchedule.pdf',
  commons: 'https://faainc.com/project/the-commons-at-horn-library-babson-college',
  hidden: 'https://entrepreneurship.babson.edu/hidden-places-on-campus',
  trim: 'https://www.gilbaneco.com/?p=2497',
  rogers: 'https://www.praarch.com/rogers-pub',
  tomasso: 'https://www.draws.com/wp-content/uploads/2017/12/Babson_College_Tomasso_Hall.pdf',
  glavin: 'https://www.rawnarch.com/projects/babson-glavin.html',
  webster: 'https://www.babson.edu/media/babson/assets/sustainability-office/WebsterCenter-1st-Floor.pdf',
  organ: 'https://www.atos.org/node/1105',
  sasaki: 'https://www.sasaki.com/?p=159',
  bmag: 'https://entrepreneurship.babson.edu/magazine-archive/2015/05/11/a-new-home-for-students/',
  bhousing: 'https://www.babson.edu/undergraduate/student-life/residential-life/housing/residence-halls/park-manor-central/',
  becc: 'https://www.babson.edu/media/babson/assets/executive-conference-center/Babson-HELV-BECC-Floor-Plan-(1).pdf',
  hollister: 'https://www.mds-bos.com/babson-college-hollister-hall',
  foundry: 'https://www.vanderweil.com/project/babson-college-weissman-foundry/',

  ogreen: 'https://pages.olin.edu/greenhouse',
  ohelp: 'https://helpdesk.olin.edu/TDClient/314/Portal/KB/ArticleDet?ID=15122',
  osupplies: 'https://www.olin.edu/student-life-health-wellness/resources-campus-supplies',
  oadmit: 'https://www.olin.edu/admission/connect',
  olib: 'https://library.olin.edu/library-of-things.php',
  olibrary: 'https://library.olin.edu/policies.php',
  oblog: 'https://www.olin.edu/blogs/couch-campus-secret-spot',
  oblog2: 'https://olin.edu/blogs/couch-campus-not-using-computers-computer-lab',
  oshop: 'https://machineshop.olin.edu/spaces',
  ofac: 'https://www.olin.edu/sites/default/files/2022-08/Facilities%20%40%20Olin%20College%202021%20update.pdf',
  ohandbook: 'https://olin.smartcatalogiq.com/en/2025-26/student-handbook/campus-safety-and-operations/campus-operations-policies/',
  ocommunity: 'https://olin.smartcatalogiq.com/en/2026-27/student-handbook/student-affairs-and-resources/residence-life/community-spaces',
  pdr: 'http://www.perrydean.com/olin-campus-center',
  owh: 'https://www.olin.edu/sites/default/files/2024-03/WH01_2425.png',
  oeh: 'https://www.olin.edu/sites/default/files/2024-04/EH01_2425.png',
};

const EV = { D: 'documented', R: 'reported', I: 'inferred', U: 'unverified' } as const;
/** `floor` '?' marks a room whose source does not say which floor it is on. */
const r = (name: string, kind: RoomKind, area: number, ev: keyof typeof EV, src: string, detail: string, floor: '' | '?' = '', size: SizeEvidence = 'estimate'): RoomSpec => ({
  name, kind, area, size, ev: EV[ev], src, detail, ...(floor ? { floorUnknown: true } : {}),
});
const f = (label: string, ...rooms: RoomSpec[]): FloorSpec => ({ label, rooms });

export const INTERIORS: InteriorSpec[] = [
  // ------------------------------------------------------------------ Olin
  {
    id: '42527190', name: 'Milas Hall', campus: 'olin', entry: 1, note: 'The library, admission, the auditorium and offices.',
    door: { at: [-47.7, 15.2], out: [-47.7, 10.7], why: 'The main doors on the O, as modelled from photographs.' },
    floors: [
      f('Lower level',
        r('Library makerspaces', 'shop', 110, 'D', 'olib', 'Sewing station, tool wall, and a workroom with vinyl cutters and a screen printer.'),
        r('Computer lab', 'class', 90, 'R', 'oblog2', 'A windowless room with computers, poster printers and a big monitor with couches around it.')),
      f('First floor',
        r('Lobby', 'lobby', 120, 'D', 'osupplies', 'Hosts merch sales and a pop-up coffee shop.'),
        r('Olin Library', 'library', 260, 'R', 'olibrary', 'A front desk and five group study rooms. Unverified: about 10,000 sq ft over two floors.'),
        r('Reading nook', 'lounge', 20, 'R', 'oblog', 'A small nook behind the bookshelves: chairs, a beanbag and an outlet.'),
        r('Admission', 'office', 60, 'D', 'oadmit', 'The admission office. The first floor is worked out from its room number.'),
        r('Olin Art Gallery', 'gallery', 60, 'D', 'ohelp', 'Bookable with approval.'),
        r('Norden Auditorium', 'auditorium', 380, 'D', 'ohelp', 'Entered on this floor and reaching down to the lower level. Unverified: about 300 seats.'),
        r('Sound Studio', 'music', 18, 'D', 'olib', 'A table, a mixer and two microphones.', '?')),
      f('Second floor',
        r('Conference rooms', 'study', 40, 'D', 'ohelp', 'Kitchens are near rooms 212 and 250.'),
        r('Mezzanine', 'music', 130, 'D', 'ohelp', 'Open space used for orchestra concerts.', '?')),
      f('Third floor',
        r('Faculty offices', 'office', 110, 'U', 'bios', 'Several professors list rooms on this floor.'),
        r('Faculty lounge', 'lounge', 45, 'D', 'ohelp', 'Kitchens are near rooms 302 and 323.')),
    ],
  },
  {
    id: '42527176', name: 'Miller Academic Center', campus: 'olin', entry: 0, note: 'Classrooms, studios and labs. The Shop has its own door on the colonnade.',
    door: { at: [-49.4, -45.2], out: [-47.7, -43.6], why: 'The glass wall on the O, as modelled from photographs.' },
    moreDoors: [{ at: [-82.36, 1.25], out: [-82.46, 2.35], floor: 0, why: 'The doors in the glass drum, seen in Street View (September 2010).' }],
    floors: [
      f('First floor',
        r('Machine Shop (106)', 'shop', 320, 'D', 'ofac', 'The main workspace of the Shop, 3,450 sq ft in a 2021 document. Press E here to go into the detailed Shop.', '', 'printed'),
        r('Greenhouse', 'study', 40, 'R', 'ogreen', 'A meeting room described as the first thing you see on entering.'),
        r('Laser and prototyping (103)', 'lab', 60, 'D', 'oshop', 'Laser cutters. Part of the Shop.'),
        r('Weld Shop (104)', 'shop', 90, 'D', 'oshop', 'Part of the Shop.'),
        r('Abrasive Shop (107)', 'shop', 50, 'D', 'oshop', 'Part of the Shop.'),
        r('Mini Metal Shop (108)', 'shop', 55, 'D', 'oshop', 'Part of the Shop.'),
        r('CNC Shop (109)', 'shop', 70, 'D', 'oshop', 'Described as the newest space.'),
        r('Wood Shop (113)', 'shop', 170, 'D', 'oshop', 'The Cernosia Family Wood Shop: a former classroom, converted in 2025, with six workbenches.'),
        r('Bot Shop (116)', 'shop', 110, 'D', 'oshop', 'Part of the Shop.'),
        r('3D Print Studio (125)', 'lab', 65, 'D', 'oshop', 'Beside the Harris Studio.'),
        r('Classroom 126', 'class', 95, 'D', 'ohelp', 'Seats course sections of up to about 50.'),
        r('Harris Studio (127)', 'studio', 70, 'D', 'oshop', 'Between the electronics shop and the 3D-print studio.'),
        r('Harris Classroom', 'class', 70, 'D', 'oshop', 'Beside the Harris Studio, made in 2025.'),
        r('Electronics Shop (129)', 'lab', 70, 'D', 'oshop', 'Beside the Harris rooms.')),
      f('Second floor',
        r('Design studios', 'studio', 240, 'D', 'ofac', 'Dedicated design studios used by about 90 students a semester.'),
        r('Photo Studio (202)', 'studio', 45, 'D', 'oshop', 'Part of the Shop.'),
        r('Teaching room (206)', 'class', 180, 'D', 'ohelp', 'A large teaching room.'),
        r('Mini Wood Shop (207)', 'shop', 45, 'D', 'oshop', 'Part of the Shop.'),
        r('Classroom 218', 'class', 80, 'D', 'ohelp', 'A bookable classroom.'),
        r('Classroom 228', 'class', 80, 'D', 'ohelp', 'A bookable classroom.')),
      f('Third floor',
        r('Open area', 'lounge', 80, 'D', 'ohelp', 'A bookable open area.'),
        r('Electronics (303)', 'lab', 80, 'D', 'oshop', 'Advanced equipment and a large stock of parts.'),
        r('Classroom 304', 'class', 70, 'D', 'ohelp', 'Sections of 18 to 25 in fall 2023.'),
        r('Classroom 306', 'class', 70, 'D', 'ohelp', 'Sections of 25 in fall 2023.'),
        r('Classroom 309', 'class', 80, 'D', 'ohelp', 'Sections of 30 in fall 2023.'),
        r('Art room', 'studio', 70, 'D', 'ohelp', 'Bookable.'),
        r('Classroom 318', 'class', 70, 'D', 'ohelp', 'Sections of 20 to 25 in fall 2023.'),
        r('Classroom 326', 'class', 75, 'D', 'ohelp', 'Has a video-conference setup.'),
        r('Classroom 328', 'class', 75, 'D', 'ohelp', 'Sections of 20 to 42 in fall 2023.')),
      f('Fourth floor',
        r('Lab 404', 'lab', 80, 'D', 'ohandbook', 'A lab; its use was not found.'),
        r('Lab 406', 'lab', 90, 'D', 'ohandbook', 'Hosted a biology course lab in fall 2023.'),
        r('Lab 409', 'lab', 80, 'D', 'ohandbook', 'A lab; its use was not found.'),
        r('Lab 413', 'lab', 90, 'D', 'ohandbook', 'Hosted two science courses in fall 2023.'),
        r('Classroom 417', 'class', 70, 'D', 'ohelp', 'A bookable classroom.'),
        r('Classroom 428', 'class', 70, 'D', 'ohelp', 'A bookable classroom.')),
    ],
  },
  {
    id: '42527177', name: 'Campus Center', campus: 'olin', entry: 1, note: 'Dining and student life. Floor names differ between the architect and the room numbers; these follow the room numbers.',
    door: { at: [9.0, -33.0], out: [8.5, -34.9], why: 'The porch doors on the O, as modelled from photographs.' },
    floors: [
      f('Lower level',
        r('Mail Center', 'store', 60, 'D', 'ocommunity', 'The mailroom. Its lobby takes old electronics and batteries.'),
        r('Pool Room', 'lounge', 60, 'D', 'ocommunity', 'A community space.'),
        r('Jam Room', 'music', 40, 'D', 'ocommunity', 'A practice space for bands.')),
      f('First floor',
        r('Bleacher stair', 'atrium', 90, 'D', 'pdr', 'Stepped seating that climbs from the residence-hall side to the O.'),
        r('Servery', 'kitchen', 120, 'D', 'pdr', 'Sandwiches, salad bar, grill, pizza and soup stations.'),
        r('Dining hall', 'dining', 480, 'D', 'pdr', 'Double height, with a coffered wood ceiling and glowing square panels.')),
      f('Second floor',
        r('Crescent Rooms', 'study', 90, 'D', 'ohelp', 'Three meeting rooms. Rooms 1 and 2 are booked together.'),
        r('The Common', 'lounge', 80, 'D', 'ohandbook', 'A community space open at all hours.'),
        r('Wellness Room', 'studio', 40, 'D', 'ohandbook', '')),
      f('Third floor',
        r('IT help desk (300)', 'office', 50, 'D', 'ohandbook', ''),
        r('Library archive', 'library', 50, 'D', 'olibrary', ''),
        r('Conference rooms', 'study', 50, 'D', 'ohelp', 'Conference and interview rooms.')),
    ],
  },
  {
    id: '42527206', name: 'West Hall', campus: 'olin', entry: 0, note: 'A residence hall. The rooms follow the order in the published floor plans, redrawn as simple shapes, with the round lounge and both stairs where the plans show them. The real one is split-level, with a wing half a flight down; this one is flat.',
    door: { at: [39.0, 2.8], out: [37.3, 1.5], why: 'The door on the O side, as modelled from photographs.' },
    moreDoors: [
      { at: [56.4, 25.2], out: [55.2, 27.5], floor: 0, why: 'The main doors under the West Hall letters, as modelled from photographs.' },
      { at: [59.6, 9.2], out: [57.5, 7.3], floor: 0, why: 'The door under the round lounge bay, on the published floor plan and in a walking-tour video.' },
    ],
    floors: ['First floor', 'Second floor', 'Third floor', 'Fourth floor'].map((label, i) =>
      f(label,
        r('Lounge', 'lounge', 118, 'D', 'owh', i === 0 ? 'About 12.4 by 9.5 m, with couches, a high table, foosball and bumper pool.' : 'In the same place on every floor.', '', 'scaled'),
        ...(i === 0 ? [r('Kitchen', 'kitchen', 26, 'D', 'owh', 'Stove, oven, microwave and a shared fridge.')] : []),
        r('Laundry', 'laundry', 14, 'D', 'owh', 'On every floor.'),
        r('Study room', 'study', 12, 'D', 'owh', 'A small glazed nook.'),
        r('Typical double', 'bedroom', 35, 'D', 'owh', 'About 7 by 5 m with a private bathroom.', '', 'scaled'),
        r('Typical double', 'bedroom', 35, 'D', 'owh', 'About 7 by 5 m with a private bathroom.', '', 'scaled'))),
  },
  {
    id: '42527207', name: 'East Hall', campus: 'olin', entry: 1, note: 'A residence hall. The rooms follow the order in the published floor plans, redrawn as plain boxes.',
    door: { at: [93.4, 47.5], out: [91.7, 46.2], why: 'The door on the West Hall side, as modelled from photographs.' },
    moreDoors: [{ at: [112.6, 71.8], out: [111, 73.6], floor: 1, why: 'The main doors under the East Hall letters, as modelled from photographs.' }],
    floors: [
      f('Lower level',
        r('Laundry', 'laundry', 50, 'D', 'ocommunity', 'One large laundry.'),
        r('Music rooms', 'music', 36, 'D', 'ocommunity', 'Two practice rooms with a piano and acoustic panels.'),
        r('Fitness room', 'fitness', 70, 'D', 'ocommunity', '')),
      ...['First floor', 'Second floor', 'Third floor', 'Fourth floor'].map((label, i) =>
        f(label,
          r('Hub', 'lobby', 80, 'D', 'oeh', 'An open, sunlit stair with maple panels and soft seating.'),
          r('Lounge', 'lounge', 116, 'D', 'oeh', 'About 11.3 by 10.3 m with a half-round wall and a curved bench.', '', 'scaled'),
          r('Team room', 'study', 20, 'D', 'oeh', ''),
          ...(i === 0 ? [r('Kitchen', 'kitchen', 22, 'D', 'oeh', 'Beside the elevator.')] : []),
          r('Suite living room', 'lounge', 30, 'D', 'oeh', 'Suites hold seven or eight people around an inner hall.'),
          r('Typical double', 'bedroom', 32, 'D', 'oeh', 'About 7.1 by 4.5 m with a private bathroom.', '', 'scaled'))),
    ],
  },
  {
    id: '144943233', name: 'Large Project Building', campus: 'olin', entry: 0, note: 'High-bay workshop for the big team builds.',
    door: { at: [-96.1, -53.7], out: [-94.0, -51.6], why: 'Unverified door: the big bay doors are on the other side; this staff-size door facing the Academic Center is our guess.' },
    floors: [
      f('Ground floor',
        r('Machine shop area', 'shop', 40, 'D', 'ofac', ''),
        r('Spray and composites bay', 'shop', 30, 'D', 'ofac', 'Enclosed, with a fume hood and a paint booth.'),
        r('High bays', 'shop', 160, 'D', 'ofac', 'Four bays with 14-foot roll-up doors and a 2,000 lb overhead crane. There was an 18-foot test pool in 2021.')),
    ],
  },
  // ------------------------------------------------------------------ Babson
  {
    id: '116756245', name: 'Reynolds Student Center', campus: 'babson', entry: 0, note: 'Opened in 1997 around an indoor street. Most floor numbers are not published.',
    floors: [
      f('First floor',
        r('Interior street', 'atrium', 200, 'D', 'breynolds', 'A daylit spine that the shops and cafes line.', '?'),
        r("Dunkin'", 'cafe', 60, 'D', 'bmap', '', '?'),
        r('Crossroads Cafe', 'cafe', 90, 'D', 'bmap', '', '?'),
        r('Campus store', 'store', 90, 'D', 'bspaces', '', '?'),
        r('Mail room', 'store', 60, 'D', 'bspaces', '', '?'),
        r('OneCard office', 'office', 25, 'D', 'bspaces', '', '?'),
        r('Global Lounge', 'lounge', 60, 'D', 'bspaces', 'A place to study, with printers.', '?'),
        r('Dining room', 'dining', 180, 'D', 'breynoldsphoto', 'A double-height curved glass room at the rear patio, with white columns.')),
      f('Second floor', r('Exhibit wall', 'gallery', 60, 'D', 'bartsmain', 'A wall of student artwork.')),
    ],
  },
  {
    id: '42650797', name: 'Sorenson Center', campus: 'babson', entry: 0, note: "Babson's theater building.",
    floors: [
      f('First floor',
        r('Lower lobby', 'lobby', 120, 'D', 'barts', ''),
        r('Black box', 'studio', 110, 'D', 'barts', '', '?'),
        r('Green room', 'lounge', 30, 'D', 'barts', '', '?'),
        r('Dressing rooms', 'service', 30, 'D', 'barental', '', '?')),
      f('Second floor',
        r('Upper lobby', 'lobby', 120, 'D', 'barts', ''),
        r('Practice room', 'music', 25, 'D', 'barts', 'Opens off the upper lobby.'),
        r('Carling-Sorenson Theater', 'auditorium', 480, 'D', 'hidden', '441 seats with wraparound balconies. The real hall fills both floors.')),
    ],
  },
  {
    id: '42650814', name: 'Babson Commons at Horn Library', campus: 'babson', entry: 0, note: 'The Commons opens into the older library behind it.',
    floors: [
      f('First floor',
        r('Sorenson Atrium', 'atrium', 320, 'D', 'commons', 'Double height, with tall arched windows, a skylight, a fireplace and the Bala Iyer Garden in the middle.'),
        r('Centennial Cafe', 'cafe', 70, 'D', 'commons', 'Serves Starbucks, under the balcony.'),
        r('Group study floor', 'library', 220, 'D', 'bmap', 'The sociable floor of the library.'),
        r('Cutler Center', 'class', 130, 'D', 'bmap', 'A finance lab: 42 workstations with a stock ticker around the room.', '?'),
        r('Study rooms', 'study', 50, 'D', 'commons', 'Glass-walled rooms along a hallway.', '?')),
      f('Second floor', r('Quiet floor', 'library', 240, 'D', 'bmap', 'Quieter than the first.')),
      f('Third floor',
        r('Silent floor', 'library', 240, 'D', 'bmap', 'No talking.'),
        r('Newton Room', 'gallery', 45, 'D', 'hidden', "The front parlour of Isaac Newton's London house, with its pine panelling and carved mantel.")),
    ],
  },
  {
    id: '42650798', name: "Trim Dining Hall and Roger's Pub", campus: 'babson', entry: 0, note: 'Floor numbers are not published, so everything is on one floor here.',
    floors: [
      f('First floor',
        r('Sorenson Visual Arts Center', 'studio', 160, 'D', 'barts', 'Ceramics, drawing and painting, and a photo studio. It has its own door in reality.'),
        r("Roger's Pub", 'cafe', 110, 'D', 'rogers', '75 seats, a British-style bar, a stage and a billiards room.', '?'),
        r('Serving stations', 'kitchen', 90, 'D', 'trim', 'Three stations off one kitchen.', '?'),
        r('Dining room', 'dining', 420, 'D', 'trim', 'Booths and tables for 285.', '?'),
        r('Horizon Room', 'dining', 290, 'D', 'trim', '200 more seats, an extension of the dining room.', '?')),
    ],
  },
  {
    id: '42650815', name: 'Olin Hall (Babson)', campus: 'babson', entry: 0, note: 'The graduate school. Babson and Olin College both have F. W. Olin Foundation buildings.',
    floors: [
      f('First floor',
        r('Graduate Student Lounge', 'lounge', 70, 'D', 'bgrad', ''),
        r('Olin Cafe', 'cafe', 60, 'D', 'bgrad', '', '?'),
        r('Room 101', 'class', 85, 'D', 'borient', 'The floor follows from the number.'),
        r('Room 102', 'class', 85, 'D', 'borient', 'The floor follows from the number.'),
        r('Room 120', 'class', 85, 'D', 'borient', 'The floor follows from the number.'),
        r('Winn Auditorium', 'auditorium', 300, 'D', 'borient', 'Lectures and events.', '?')),
      f('Second floor',
        r('Room 201', 'class', 85, 'D', 'borient', 'The floor follows from the number.'),
        r('Room 220', 'class', 85, 'D', 'borient', 'The floor follows from the number.'),
        r('Room 225', 'class', 85, 'D', 'borient', 'The floor follows from the number.'),
        r('Capozzi Room', 'study', 45, 'D', 'borient', '', '?')),
    ],
  },
  {
    id: '42650823', name: 'Tomasso Hall', campus: 'babson', entry: 0, note: 'A 1981 addition turned the working entrance to the campus side. Its classrooms and offices are not described in the sources, so only the central space is here.',
    floors: [f('Main floor', r('Domed central hall', 'atrium', 300, 'D', 'tomasso', 'A barrel vault over an open three-storey stair leads to the original dome.', '?'))],
  },
  {
    id: '42650796', name: 'Glavin Family Chapel', campus: 'babson', entry: 0, note: 'A granite cube with two glass walls toward the woods.',
    floors: [f('Main floor', r('Sanctuary', 'chapel', 127, 'D', 'glavin', '150 seats under a hull-shaped ceiling. The furnishings carry inlaid plant motifs.'))],
  },
  {
    id: '42650811', name: 'Len Green Recreation and Athletics Complex', campus: 'babson', entry: 0, note: 'Joined to the Webster Center. The biggest rooms are sized by scaling the published plans; the arrangement here is ours.',
    floors: [
      f('First floor',
        r('Lower Lobby', 'lobby', 180, 'D', 'webster', 'Straight in from College Drive.'),
        r('Multipurpose studios', 'studio', 150, 'D', 'webster', 'Two studios along College Drive.'),
        r('Fitness', 'fitness', 609, 'D', 'webster', 'A two-storey fitness room, about 115 by 57 ft.', '', 'scaled'),
        r('Squash courts', 'court', 190, 'D', 'webster', 'Courts 175 to 177.'),
        r('Recreation Center', 'gym', 2170, 'D', 'webster', 'Three courts, about 200 by 117 ft.', '', 'scaled'),
        r('PepsiCo Pavilion', 'gym', 1240, 'D', 'webster', 'About 114 by 117 ft.', '', 'scaled'),
        r('Morse Swimming Pool', 'pool', 525, 'D', 'webster', 'Six lanes, 25 yards.', '', 'scaled')),
      f('Second floor',
        r('Upper Lobby', 'lobby', 120, 'D', 'webster', ''),
        r('Student lounge', 'lounge', 60, 'D', 'webster', ''),
        r('Chandor Dance Studio', 'studio', 150, 'D', 'webster', ''),
        r('Fitness Gallery', 'fitness', 150, 'D', 'webster', '')),
    ],
  },
  {
    id: '42650816', name: 'Knight Auditorium', campus: 'babson', entry: 0, note: 'Malloy Hall adjoins on the south.',
    floors: [f('Main floor', r('Auditorium', 'auditorium', 420, 'D', 'organ', 'Home of a four-manual, 18-rank Wurlitzer theatre organ from a Boston cinema.'))],
  },
  {
    id: '42650824', name: 'Blank Center for Entrepreneurship', campus: 'babson', entry: 0, note: 'Only one room is described anywhere we could read.',
    floors: [f('Main floor', r('Exhibition hall', 'gallery', 110, 'U', 'blank', 'Displays on ventures such as Home Depot, as it opened in 1998. It may have changed.', '?'))],
  },
  {
    id: '449733637', name: 'Park Manor West', campus: 'babson', entry: 0, note: 'A residence hall with the Schlesinger Innovation Center at its elbow. The residents’ floors are private and not described.',
    floors: [
      f('Ground floor',
        r('Innovation Center', 'lounge', 150, 'D', 'sasaki', 'Movable furniture and a kitchenette.'),
        r('Amphitheatre', 'auditorium', 170, 'D', 'sasaki', 'Set into the slope.'),
        r('Flex classroom', 'class', 100, 'D', 'sasaki', ''),
        r('Conference rooms', 'study', 40, 'D', 'bmag', '')),
      f('Second floor', r('Innovation Center lounge', 'lounge', 110, 'D', 'sasaki', 'The upper level of the same room.')),
      f('Third floor', r('Laundry', 'laundry', 40, 'D', 'bmag', '')),
    ],
  },
  {
    id: '42650817', name: 'Park Manor Central', campus: 'babson', entry: 1, note: 'A residence hall. Only its shared rooms are described.',
    floors: [
      f('Basement', r('Band room', 'music', 45, 'D', 'bhousing', ''), r('Study rooms', 'study', 40, 'D', 'bhousing', '')),
      f('First floor', r('Lounge', 'lounge', 110, 'D', 'bhousing', 'A large lounge with a kitchen.')),
    ],
  },
  {
    id: '42650783', name: 'Babson Executive Conference Center', campus: 'babson', entry: 1, note: 'Room sizes come from the published plan sheet; the arrangement here does not.',
    floors: [
      f('Lower level',
        r('Lorber Family classroom', 'class', 147, 'D', 'becc', '51 by 31 ft.', '', 'printed'),
        r('Rullo classroom', 'class', 147, 'D', 'becc', '51 by 31 ft.', '', 'printed'),
        r('DiMatteo classroom', 'class', 119, 'D', 'becc', '32 by 40 ft.', '', 'printed'),
        r('Woodside Living Room', 'lounge', 137, 'D', 'becc', '49 by 30 ft.', '', 'printed')),
      f('Entry level',
        r('Lobby', 'lobby', 120, 'D', 'becc', ''),
        r('Village Cafe', 'cafe', 81, 'D', 'becc', '869 sq ft.', '', 'printed'),
        r('Global Outreach Studio', 'studio', 125, 'D', 'becc', '50 by 27 ft.', '', 'printed'),
        r('Mystic', 'class', 272, 'D', 'becc', '77 by 38 ft, 214 seats in rows.', '', 'printed'),
        r('St. Lawrence', 'class', 219, 'D', 'becc', '59 by 40 ft.', '', 'printed'),
        r('Yukon', 'class', 208, 'D', 'becc', '43 by 52 ft. A 78-seat amphitheatre.', '', 'printed'),
        r('Colorado', 'class', 173, 'D', 'becc', '38 by 49 ft. A 57-seat amphitheatre.', '', 'printed'),
        r('Sorenson Commons', 'dining', 915, 'D', 'becc', '128 by 77 ft.', '', 'printed')),
    ],
  },
  {
    id: '116756805', name: 'Hollister Hall', campus: 'babson', entry: 0, note: 'The shuttle stops in the lot beside it.',
    floors: [f('First floor',
      r('Lobby', 'lobby', 90, 'D', 'borient', ''),
      r('Hollister Gallery', 'gallery', 70, 'D', 'barts', 'At the entrance.'),
      r('Central atrium', 'atrium', 200, 'D', 'hollister', 'Offices, classrooms and meeting rooms cluster around it.', '?'))],
  },
  {
    id: '1097340491', name: 'Weissman Foundry', campus: 'babson', entry: 0, note: 'A shared design studio for Babson, Olin and Wellesley students.',
    door: { at: [43.1, -283], out: [46.2, -283.2], why: 'A glazed corner on the Map Hill Drive side, seen in photographs. The exact spot is an estimate.' },
    floors: [f('Ground floor',
      r('Social kitchen', 'kitchen', 60, 'D', 'foundry', 'Designed as the social hub.'),
      r('Ideation space', 'study', 50, 'D', 'foundry', ''),
      r('Teaching space', 'class', 80, 'D', 'foundry', ''),
      r('Workspace', 'studio', 130, 'D', 'foundry', ''),
      r('Digital lab', 'lab', 45, 'D', 'foundry', ''),
      r('Sewing and electronics', 'shop', 50, 'D', 'foundry', ''),
      r('Woodshop', 'shop', 70, 'D', 'foundry', ''))],
  },
  // ------------------------------------------------------------------ Wellesley
  {
    id: '43360017', name: 'Wang Campus Center', campus: 'wellesley', entry: 0, note: 'Opened in 2005 and deliberately maze-like. Most floors are not stated.',
    floors: [
      f('First floor',
        r('The Emporium', 'store', 70, 'D', 'visitour', 'Grab-and-go food and a convenience store.', '?'),
        r('Coffee bar', 'cafe', 60, 'D', 'visitour', 'Beside a student-run cafe.', '?'),
        r('Post office', 'store', 60, 'D', 'visitour', '', '?'),
        r('Locker wall', 'lounge', 60, 'R', 'archinect', 'Lockers for student groups, under round, moon-like lights.', '?'),
        r("Punch's Alley", 'cafe', 80, 'D', 'punch', 'The pub: a curved red bar, red light and angled walls.', '?'),
        r('Tishman Commons', 'atrium', 290, 'U', 'tishman', 'A large room used for talks.', '?')),
      f('Second floor',
        r('Bae Pao Lu Chow Dining Room', 'dining', 400, 'D', 'visitour', 'The main dining hall.', '?')),
      f('Top floor', r('Bookstore', 'store', 170, 'D', 'visitour', '')),
    ],
  },
  {
    id: '43360037', name: 'Clapp Library', campus: 'wellesley', entry: 1, note: 'Reopened in September 2025. The front steps lead to the second floor.',
    floors: [
      f('First floor',
        r('Saxbys', 'cafe', 90, 'D', 'saxbys', 'A student-run cafe, opened in April 2026.'),
        r('Knapp Makerspace', 'shop', 140, 'D', 'shepley', 'With technology classrooms nearby.'),
        r('Humanities Hub (181)', 'lounge', 80, 'D', 'clapp', 'The floor follows from the room number.')),
      f('Second floor',
        r('Entrance and service desk', 'lobby', 160, 'D', 'clapp', ''),
        r('Tutoring center (PLTC)', 'study', 100, 'D', 'clappnews', 'Shares its space with the disability and accessibility office.'),
        r('Crozier Presidential Portrait Room', 'gallery', 110, 'D', 'clappnews', 'A restored reading room.')),
      f('Third floor', r('LTS Helpdesk (320)', 'office', 50, 'D', 'clapp', '')),
      f('Fourth floor', r('Special Collections', 'library', 180, 'D', 'clapp', 'Special collections and archives.')),
    ],
  },
  {
    id: '43360023', name: 'Green Hall and Founders Hall', campus: 'wellesley', entry: 1, note: 'Two buildings drawn as one, as OpenStreetMap maps them. In reality a service road runs between them.',
    floors: [
      f('Founders basement', r('El Table', 'cafe', 70, 'D', 'dirt', 'A student co-op cafe with a grill, in Founders.')),
      f('First floor', r('Tower stair', 'service', 30, 'D', 'dirt', 'Where the climb into Galen Stone Tower begins. The tower is 182 ft tall and is not open here.')),
      f('Second floor', r('Offices and classrooms', 'class', 90, 'D', 'dirt', 'There is a ramp above the archway.')),
      f('Third floor', r('Offices and classrooms', 'office', 90, 'D', 'dirt', '')),
      f('Fourth floor', r('Offices and classrooms', 'class', 90, 'D', 'dirt', ''), r('Newhouse Center', 'lounge', 70, 'D', 'greennews', '', '?')),
    ],
  },
  {
    id: '43360022', name: 'Pendleton Hall', campus: 'wellesley', entry: 0, note: 'East and west are joined here. The 2017 west addition stands beside it outside.',
    floors: [
      f('Ground floor',
        r('Sargent Concert Salon', 'music', 80, 'U', 'salon', 'Up to 40 seats, at ground level in the addition.'),
        r('Knapp Social Science Center', 'atrium', 150, 'D', 'visitour', 'An atrium in the east wing.', '?')),
      f('Upper floor',
        r('Rehearsal hall', 'music', 150, 'D', 'record', '35 ft high and lined in oak. Unverified: that it is one level above the salon.', '?'),
        r('Art studios', 'studio', 170, 'D', 'kt', 'Loft-like studios in the west wing.', '?')),
    ],
  },
  {
    id: '43360021', name: 'Jewett Arts Center', campus: 'wellesley', entry: 0, note: 'Paul Rudolph, 1958. The floors of most rooms are not stated.',
    floors: [
      f('Main floor',
        r('Art Library', 'library', 170, 'D', 'visitour', '', '?'),
        r('Music Library', 'library', 110, 'D', 'visitour', '', '?'),
        r('Darkroom', 'lab', 35, 'D', 'visitour', '', '?'),
        r('Practice rooms', 'music', 40, 'D', 'visitour', '', '?'),
        r('Auditorium', 'auditorium', 320, 'D', 'visitour', '', '?')),
      f('Third floor', r('Sculpture Court', 'gallery', 140, 'U', 'sculpture', 'A gallery in the west wing.')),
    ],
  },
  {
    id: '43360020', name: 'Davis Museum', campus: 'wellesley', entry: 1,
    note: 'Rafael Moneo, 1993. Which collection is on which floor comes from a third-party guide with no licence we could confirm: its facts are reported here, its plans are not used.',
    floors: [
      f('Lower level', r('Temporary exhibitions', 'gallery', 190, 'R', 'davis3p', '')),
      f('First floor',
        r('Lobby', 'lobby', 130, 'R', 'davis3p', 'With a front desk and coat check.'),
        r('Collins Cafe', 'cafe', 70, 'R', 'davis3p', ''),
        r('Collins Cinema', 'auditorium', 280, 'R', 'davis3p', '168 seats, in the block across the plaza.')),
      f('Second floor',
        r('Double staircase', 'atrium', 60, 'D', 'davis', 'Rises through the whole museum between wood-panelled walls, up to the skylights.'),
        r('Asian, ancient and African art', 'gallery', 260, 'R', 'davis3p', 'An Antioch mosaic is set into the floor.')),
      f('Fourth floor', r('European and American art', 'gallery', 260, 'R', 'davis3p', 'The third floor is offices.')),
      f('Fifth floor', r('Modern and contemporary art', 'gallery', 270, 'R', 'davis3p', 'Lit by the saw-tooth skylights.')),
    ],
  },
  {
    id: '43360060', name: 'Science Complex', campus: 'wellesley', entry: 0, note: 'The 2022 building, the renovated 1977 wing and the hub between them. Floors are mostly not stated.',
    floors: [f('Main floor',
      r('Chao Innovation Hub', 'atrium', 260, 'D', 'som', 'A timber spine with double and triple-height spaces.', '?'),
      r('Leaky Beaker', 'cafe', 70, 'D', 'visitour', '', '?'),
      r('Data Lounge', 'study', 90, 'D', 'visitour', 'Open study space.', '?'),
      r('Whiteboard alley', 'class', 150, 'D', 'som', '200 ft long in reality, in the older wing.', '?'),
      r('Auditorium', 'auditorium', 280, 'D', 'visitour', '180 seats.', '?'),
      r('Focus atrium', 'atrium', 900, 'D', 'asce', 'About 160 ft wide and 64 ft tall. The brick wall is all that is left of Sage Hall.', '?'))],
  },
  {
    id: '43360046', name: 'Houghton Chapel and Multifaith Center', campus: 'wellesley', entry: 1, note: 'Built in 1899; the lower level was made into the Multifaith Center in 2008. The real chapel is cross-shaped.',
    floors: [
      f('Multifaith Center',
        r('Worship hall', 'chapel', 110, 'D', 'chapel', 'A glowing room walled in linen and resin, below the apse.'),
        r('Meditation and prayer rooms', 'study', 50, 'D', 'chapel', 'Around the hall, with study and fellowship space.')),
      f('Chapel',
        r('Narthex', 'lobby', 70, 'D', 'chapel', ''),
        r('Nave', 'chapel', 560, 'D', 'wikiw', 'Seats up to 750, with windows by Tiffany and La Farge.')),
    ],
  },
  {
    id: '43360018', name: 'Diana Chapman Walsh Alumnae Hall', campus: 'wellesley', entry: 0, note: 'The north portico was glazed in 2010 to make the lobby.',
    floors: [f('Main floor',
      r('Lobby', 'lobby', 120, 'D', 'barstow', 'The former portico, with a bluestone floor.'),
      r('Ruth Nagel Jones Theatre', 'studio', 130, 'R', 'rnj', 'A theatre in Alumnae Hall. Unverified: that it is a black box made from one end of the ballroom.', '?'),
      r('Ballroom', 'atrium', 290, 'D', 'sladen', 'Now a rehearsal and performance space.', '?'),
      r('Auditorium', 'auditorium', 720, 'D', 'sladen', 'About 1,000 seats, restored murals, and the Barstow Stage.'))],
  },
  {
    id: '43360026', name: 'Tower Court and Severance', campus: 'wellesley', entry: 1, note: 'Residence halls. Only shared rooms are described; bedrooms are left out.',
    floors: [
      f('Lower level', r('Dining hall', 'dining', 320, 'D', 'tower', 'Below the Great Hall, linked by a lift.')),
      f('First floor',
        r('Severance living room', 'lounge', 110, 'D', 'severance', 'Entered through glass doors.'),
        r('Community kitchen', 'kitchen', 40, 'D', 'tower', '', '?'),
        r('Film room', 'study', 40, 'D', 'tower', '', '?'),
        r('Movement room', 'studio', 45, 'D', 'tower', '', '?'),
        r('Great Hall', 'atrium', 300, 'D', 'tower', 'Carved wood, cast-stone columns and a large fireplace with a 1917 memorial tablet.')),
    ],
  },
  {
    id: '43360045', name: 'Schneider Center and Billings Hall', campus: 'wellesley', entry: 0, note: 'Two joined buildings, one shape in OpenStreetMap.',
    floors: [
      f('First floor',
        r('Schneider atrium', 'atrium', 160, 'D', 'schneider', 'Open under full-width timber trusses, with a balcony.'),
        r('WZLY', 'music', 35, 'D', 'visitour', 'The student radio station, in Billings.', '?'),
        r('Student Wellness', 'office', 40, 'D', 'visitour', '', '?')),
      f('Upper floor', r('Class Deans', 'office', 90, 'D', 'schneider', '')),
    ],
  },
  {
    id: '43360028', name: 'Keohane Sports Center', campus: 'wellesley', entry: 0, note: 'Three joined buildings. In reality you need a card to get in.',
    floors: [
      f('Lower level',
        r('Front desk', 'lobby', 90, 'D', 'ksc', 'Equipment checkout.', '?'),
        r('Weight room', 'fitness', 150, 'D', 'ksc', ''),
        r('Squash courts', 'court', 270, 'D', 'ksc', 'Five courts.'),
        r('Chandler Pool', 'pool', 560, 'R', 'pool', 'In the pool building. Unverified: eight lanes and a diving well.', '?'),
        r('Dorothy Towne Field House', 'gym', 2300, 'D', 'fieldhouse', 'A court with 500 seats, tennis courts, a 200 m track and a climbing wall.')),
      f('Upper level',
        r('Dance studios', 'studio', 170, 'D', 'ksc', 'Two mirrored studios.'),
        r('Fitness mezzanine', 'fitness', 150, 'U', 'fitness', 'Overlooks the field house.'),
        r('Multipurpose gym', 'gym', 420, 'D', 'ksc', '')),
    ],
  },
  {
    id: '43360058', name: 'Whitin Observatory', campus: 'wellesley', entry: 0, note: 'White marble, from 1900. The original front is now inside the classroom.',
    floors: [f('Ground floor',
      r('Library', 'library', 60, 'D', 'whitin', 'A fireplace and the original table.'),
      r('Classroom', 'class', 75, 'D', 'whitin', 'Takes in the original entrance and looks over the arboretum.'),
      r('Main dome', 'dome', 48, 'D', 'whitin', 'A 12-inch refractor by Fitz and Clark under a 23 ft dome.'),
      r('Small dome', 'dome', 30, 'D', 'whitin', 'A 6-inch Clark refractor.'),
      r('Study room', 'study', 30, 'D', 'whitin', 'Display cases sit in the old window openings.'))],
  },
  {
    id: '43360061', name: 'Global Flora', campus: 'wellesley', entry: 0, note: 'The greenhouse that replaced the Ferguson Greenhouses in 2019.',
    floors: [f('Ground floor',
      r('Camellia pavilion', 'greenhouse', 44, 'D', 'flora', 'Home of the historic Durant camellia.'),
      r('Dry biome', 'greenhouse', 240, 'D', 'flora', 'One of two main climates.'),
      r('Wet biome', 'greenhouse', 245, 'D', 'flora', 'The tropical side.'))],
  },
  {
    id: '43360063', name: 'Kao Health Center', campus: 'wellesley', entry: 0, note: 'Opened in fall 2025. Exam and counseling rooms are private and are not shown.',
    floors: [
      f('First floor', r('Health Services', 'office', 90, 'D', 'kao', 'Six exam rooms and offices in reality.')),
      f('Second floor', r('Counseling group space', 'lounge', 60, 'D', 'kao', 'Beside 13 counseling rooms.')),
    ],
  },
];

/** "In Milas Hall, First floor": where another player is, from the place their game reports. */
export function placeName(place: string): string {
  if (place === 'shop') return 'In the Shop';
  if (place.startsWith('bus:')) return 'On the shuttle';
  const [id, floor] = place.split(':');
  const b = INTERIORS.find((x) => x.id === id);
  if (!b) return 'Indoors';
  const f = b.floors[Number(floor)];
  return `In ${b.name}${f && b.floors.length > 1 ? `, ${f.label}` : ''}`;
}
