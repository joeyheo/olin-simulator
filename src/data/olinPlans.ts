import type { Vec2 } from '../types';
import type { RoomKind } from './interiors';
import { WEST_BAY } from './olinOutlines';

/**
 * Where the rooms of Olin's six core buildings sit, in world metres, so they line up with the real windows.
 *
 * How sure we are, by building:
 *  - West and East Hall: the college publishes floor plans. The order of the rooms along each corridor and the
 *    corridors themselves follow them (they fit the footprints to about 1.5 m and 3 m); widths are rounded and
 *    everything is redrawn from scratch as plain boxes. The split level in West Hall is drawn flat.
 *  - Miller Academic Center: which rooms exist and on which floor is published, and the corridor along the O is in
 *    photographs. The order of the rooms behind it is our guess from their numbers.
 *  - Milas Hall, Campus Center, Large Project Building: no plan is public. Rooms are placed by descriptions and photographs.
 */

/** [name, width along the corridor in metres, kind when data/interiors.ts has no such room]. A gap leaves the wall open. */
export type Item = [name: string, width: number, kind?: RoomKind, /** Metres back from the corridor, where a room stops short of the outside wall */ depth?: number];
export const GAP = '-';
/** Real floor space nobody describes in public */
export const UNKNOWN = '?';

export interface Wing {
  line: Vec2[];
  /** Half the corridor's width */
  half: number;
  /** Rooms on the left and right hand of someone walking the line. They run back to the outside wall, or `depth` at most. */
  left?: Item[];
  right?: Item[];
  depth?: [number, number];
}
/** An open area: furnished, with no walls of its own. `yaw` in degrees is the way its far side faces (0 = south, 90 = east). */
export interface Hall { name: string; at: Vec2; yaw: number; w: number; d: number; kind?: RoomKind; /** Its true shape, where that is not a box */ poly?: Vec2[] }
/** A wall that belongs to no corridor: a line of points */
export interface Wall { line: Vec2[]; kind?: 'wall' | 'glass'; tone?: string }
/** One flight of stairs with a place of its own: its middle line from the bottom step to the top one */
export interface Flight { path: Vec2[]; width: number }
export interface PlanFloor { wings: Wing[]; halls: Hall[]; walls?: Wall[]; /** Openings in those walls */ doorways?: [Vec2, Vec2][]; /** Open to the floor below */ hole?: Vec2[] }
export interface OlinPlan {
  id: string;
  /** Middle of the stairs and the way the first flight climbs (degrees, as for halls) */
  stair?: { at: Vec2; yaw: number };
  /** Or, where each flight is somewhere else: one per storey, bottom up */
  flights?: Flight[];
  floors: PlanFloor[];
  /** Carpet or tile of the open floor */
  carpet: string;
}

const same = (n: number, f: (i: number) => PlanFloor) => Array.from({ length: n }, (_, i) => f(i));

// ---------------------------------------------------------------- West Hall
/** Read off the published plan: a pixel of the working overlay to metres. Good to a few decimetres. */
const W = (x: number, y: number): Vec2 => [51.818 + x / 41.8, 4.182 + y / 41.8];
/** The straight stair in the entry gallery, along the lounge's back wall: first to second floor and third to fourth */
const GALLERY_STAIR: Flight = { path: [W(119, 612), W(354, 722)], width: 1.35 };
/** Second to third floor: round the inside of the lounge's curved wall */
const CURVED_STAIR: Flight = { path: [[467, 482], [480, 440], [490, 395], [494, 350], [493, 312], [485, 282], [472, 258], [453, 236]].map(([x, y]) => W(x, y)), width: 1.55 };
const LOUNGE_CURVE = [[472, 206], [492, 219], [507, 236], [518, 256], [525, 279], [528, 305], [529, 340], [526, 380], [518, 430]].map(([x, y]) => W(x, y));

const west: OlinPlan = {
  id: '42527206',
  carpet: '#8d8f94',
  flights: [GALLERY_STAIR, CURVED_STAIR, GALLERY_STAIR],
  floors: same(4, (i) => ({
    wings: [
      { line: [[37.3, 7.2], [53.1, 19.3]], half: 0.9,
        left: [[GAP, 1.2], ['Storage', 2.5], ['Student room', 5], ['Student room', 5], ['Residence staff room', 5]],
        right: [[GAP, 0.3], ['Student room', 4.8], ['Student room', 4.6], ['Student room', 4.6], ['Storage', 2.2]] },
      { line: [[65.7, 28.9], [78.7, 38.8]], half: 0.9,
        left: [['Student room', 4.6], ['Student room', 4.6], [i ? 'Student room' : 'Residence staff room', 6.2]],
        right: [[GAP, 2.4], ['Student room', 4.6], ['Student room', 4.6], ['Storage', 2.6]] },
      { line: [[65.9, 14.8], [70.5, 5.2], [76.2, -19.2]], half: 0.9,
        left: [[GAP, 3], ['Laundry', 4.1, undefined, 3.4], ['Restroom', 3], ['Mechanical', 2.5], ['Student room', 4.6], ['Student room', 4.6], ['Student room', 4.6], ['Student room', 4.6], ['Student room', 4.6]],
        right: [[GAP, 1.6], [i ? 'Student room' : 'Kitchen', 5.6], ['Residence staff room', 4.6], ['Study room', 3], ['Student room', 4.8], ['Student room', 4.8], ['Student room', 4.8], ['Storage', 2.2]] },
    ],
    halls: [
      {
        name: 'Lounge', at: [60.9, 13.59], yaw: 154.8, w: 10, d: 11.2,
        // On the ground the window wall is straight; from the second floor up it is the round bay
        poly: [W(80, 535), ...(i ? [W(222, 332), ...WEST_BAY] : [[57.65, 11.38], [60.96, 7.69]] as Vec2[]), W(390, 143), W(485, 185), ...LOUNGE_CURVE, W(552, 392), W(612, 415), W(588, 460), W(535, 562), W(485, 655)],
      },
      ...(i ? [{ name: 'Study room', at: W(600, 545), yaw: 120, w: 2.2, d: 1.9, poly: [W(588, 460), W(672, 505), W(676, 546), W(618, 634), W(535, 562)] }] : []),
    ],
    walls: [
      { line: [W(145, 568), W(412, 690)], tone: '#dfa08c' },
      { line: [W(485, 655), W(535, 562), W(559, 516)] },
      { line: [W(588, 460), W(612, 415)] },
      { line: [i ? W(388, 118) : [60.96, 7.69], W(390, 143), W(485, 185), ...LOUNGE_CURVE, W(552, 392)], tone: '#e9e2c4' },
      { line: [W(552, 392), W(590, 305)] },
      { line: [W(612, 415), W(655, 400)] },
      ...(i ? [{ line: [W(588, 460), W(672, 505), W(680, 530)] }, { line: [W(535, 562), W(618, 634)] }] : [{ line: [W(559, 516), W(588, 460)] }]),
    ],
    doorways: [[W(80, 535), W(145, 568)], [W(412, 690), W(485, 655)], [W(552, 392), W(612, 415)], ...(i ? [[W(559, 516), W(588, 460)] as [Vec2, Vec2]] : [])],
  })),
};

// ---------------------------------------------------------------- East Hall
const east: OlinPlan = {
  id: '42527207',
  carpet: '#8b8f8c',
  stair: { at: [115.6, 70.6], yaw: 51 },
  floors: [
    {
      wings: [{ line: [[122.6, 73.4], [137.5, 85.5]], half: 0.9, left: [['Laundry', 7], ['Music rooms', 5], ['Mechanical', 4.6]], right: [[GAP, 1.6], ['Fitness room', 10], ['Storage', 4]] }],
      halls: [],
    },
    ...same(4, () => ({
      wings: [
        { line: [[95.9, 51.9], [110, 63.3]], half: 0.9,
          left: [[GAP, 1.6], ['Suite', 10], ['Team room', 4.2]],
          right: [[GAP, 1.4], ['Student room', 4.6], ['Residence staff room', 7.4], ['Team room', 3.6]] },
        { line: [[124.9, 75.3], [137.5, 85.5]], half: 0.9,
          left: [['Kitchen', 4.8], ['Restroom', 2.4], ['Student room', 4.5], ['Student room', 4.4]],
          right: [[GAP, 1.4], ['Residence staff room', 7], ['Student room', 4.5], ['Storage', 2.6]] },
        { line: [[124.8, 58.3], [129.5, 54.1], [138.6, 17]], half: 0.9,
          left: [[GAP, 8], ['Residence staff room', 5], ['Student room', 4.6], ['Suite', 12], ['Student room', 4.8], ['Student room', 4.8]],
          right: [[GAP, 8], ['Suite', 12], ['Storage', 3], ['Suite', 14]] },
      ] as Wing[],
      halls: [
        { name: 'Lounge', at: [122.6, 65.4], yaw: 142, w: 7.6, d: 7.6 },
        { name: 'Hub', at: [113.4, 63.6], yaw: 52, w: 3.4, d: 3.6 },
      ] as Hall[],
    })),
  ],
};

// ---------------------------------------------------------------- Miller Academic Center: an arc round the O
const C: Vec2 = [-3.08, -0.88];
const arc = (radius: number, from: number, to: number): Vec2[] => {
  const n = Math.ceil(Math.abs(to - from) / 3);
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = ((from + ((to - from) * i) / n) * Math.PI) / 180;
    return [C[0] + radius * Math.cos(a), C[1] + radius * Math.sin(a)];
  });
};
/** The corridor along the glass, and a narrower one between the two rows of rooms */
const mac = (front: Item[], back: Item[]): PlanFloor => ({
  wings: [
    { line: arc(67.2, -172.6, -99), half: 1.5, left: front, depth: [8.4, 0] },
    { line: arc(78.3, -175.5, -102), half: 1.1, left: back, depth: [13, 0] },
  ],
  halls: [],
});
const STAIRS: Item[] = [[GAP, 12.4]];
const miller: OlinPlan = {
  id: '42527176',
  carpet: '#7d8894',
  // An open straight stair stands near this end of the glass corridor (photographs); its exact spot is a guess
  stair: { at: [C[0] + 71.4 * Math.cos((-167.2 * Math.PI) / 180), C[1] + 71.4 * Math.sin((-167.2 * Math.PI) / 180)], yaw: 167.2 },
  floors: [
    mac([...STAIRS, ['Greenhouse', 8], ['Laser and prototyping (103)', 8], ['Mini Metal Shop (108)', 7], ['CNC Shop (109)', 9], [GAP, 2.4], ['3D Print Studio (125)', 8], ['Harris Studio (127)', 9], ['Harris Classroom', 9], ['Electronics Shop (129)', 9]],
      [[GAP, 5], ['Machine Shop (106)', 27], ['Weld Shop (104)', 9], ['Abrasive Shop (107)', 5], [GAP, 2.4], ['Restroom', 5], ['Wood Shop (113)', 16], ['Bot Shop (116)', 11], ['Classroom 126', 12]]),
    mac([...STAIRS, ['Design studios', 11], ['Design studios', 11], ['Design studios', 11], [GAP, 2.4], ['Photo Studio (202)', 7], ['Mini Wood Shop (207)', 7], ['Classroom 218', 9], ['Classroom 228', 9]],
      [[GAP, 5], ['Design studios', 14], ['Design studios', 14], ['Restroom', 5], [GAP, 2.4], ['Teaching room (206)', 18], [UNKNOWN, 12], [UNKNOWN, 12], [UNKNOWN, 12]]),
    mac([...STAIRS, [GAP, 11], ['Electronics (303)', 11], ['Classroom 304', 9], ['Classroom 306', 9], [GAP, 2.4], ['Classroom 318', 9], ['Classroom 326', 9], ['Classroom 328', 9]],
      [[GAP, 5], ['Classroom 309', 11], ['Art room', 10], ['Restroom', 5], [UNKNOWN, 12], [GAP, 2.4], [UNKNOWN, 14], [UNKNOWN, 14], [UNKNOWN, 14]]),
    mac([...STAIRS, ['Lab 404', 11], ['Lab 406', 12], ['Lab 409', 11], [GAP, 2.4], ['Lab 413', 12], ['Classroom 417', 9], ['Classroom 428', 9]],
      [[GAP, 5], [UNKNOWN, 14], [UNKNOWN, 14], ['Restroom', 5], [GAP, 2.4], [UNKNOWN, 14], [UNKNOWN, 14], [UNKNOWN, 14]]),
  ],
};
miller.floors[0].halls.push({ name: 'Entry drum', at: [-83.1, -3.1], yaw: 166, w: 6, d: 5, kind: 'lobby' });
miller.floors[2].halls.push({ name: 'Open area', at: [C[0] + 72.5 * Math.cos(-157 * Math.PI / 180), C[1] + 72.5 * Math.sin(-157 * Math.PI / 180)], yaw: 157, w: 6, d: 9 });

// ---------------------------------------------------------------- Milas Hall
const milasSpine: Vec2[] = [[-47.6, 15.5], [-50.5, 30], [-55, 42], [-61.2, 60]];
const milasCross: Vec2[] = [[-52, 45.6], [-16.5, 45.2]];
const milas: OlinPlan = {
  id: '42527190',
  carpet: '#8f8a80',
  stair: { at: [-44.6, 36], yaw: 90 },
  floors: [
    { wings: [{ line: milasCross, half: 1.3, left: [[GAP, 12], ['Library makerspaces', 14], [UNKNOWN, 8]], right: [[GAP, 2], ['Computer lab', 10], [UNKNOWN, 10], ['Mechanical', 12]], depth: [9, 9] }], halls: [] },
    {
      wings: [
        { line: milasSpine, half: 1.5, right: [[GAP, 24], [UNKNOWN, 8], [UNKNOWN, 8], [UNKNOWN, 6]] },
        { line: milasCross, half: 1.5, left: [[GAP, 34]], right: [[GAP, 1.5], ['Admission', 8.5], ['Norden Auditorium', 24]] },
      ],
      halls: [
        { name: 'Lobby', at: [-47.4, 23], yaw: 180, w: 6, d: 8 },
        { name: 'Olin Library', at: [-23, 32.5], yaw: 180, w: 16, d: 19 },
        { name: 'Olin Art Gallery', at: [-35.6, 34], yaw: 180, w: 5, d: 8 },
      ],
    },
    {
      wings: [
        { line: milasSpine, half: 1.2, right: [[GAP, 14], [UNKNOWN, 9], [UNKNOWN, 9], [UNKNOWN, 9]] },
        { line: milasCross, half: 1.2, left: [[GAP, 13], ['Conference rooms', 9], ['Conference rooms', 9]], right: [[GAP, 1.5], [UNKNOWN, 11], [UNKNOWN, 11], [UNKNOWN, 11]], depth: [9, 20] },
      ],
      halls: [{ name: 'Mezzanine', at: [-23, 28], yaw: 180, w: 14, d: 11 }],
    },
    {
      wings: [
        { line: milasSpine, half: 1.2, right: [[GAP, 6], ['Faculty offices', 9], ['Faculty offices', 9], ['Faculty offices', 9], ['Faculty offices', 9]] },
        { line: milasCross, half: 1.2, left: [[GAP, 13], ['Faculty offices', 10], ['Faculty offices', 10]], right: [[GAP, 1.5], ['Faculty lounge', 9], ['Faculty offices', 12], ['Faculty offices', 12]], depth: [9, 20] },
      ],
      halls: [],
    },
  ],
};

// ---------------------------------------------------------------- Campus Center
const ccBack: Vec2[] = [[29, -58], [26.5, -44], [22, -28], [13.5, -9]];
const dining: Vec2[] = [[12.3, -46], [22.5, -47.5], [21.6, -38], [17, -24.6], [8.6, -28.6], [11.8, -39]];
const campusCenter: OlinPlan = {
  id: '42527177',
  carpet: '#c9c4b6',
  stair: { at: [27.2, -30.5], yaw: -18 },
  floors: [
    { wings: [
      { line: [[18.4, -5.5], [28, -25]], half: 1.3, left: [['Mail Center', 9], ['Pool Room', 9]], depth: [7.5, 0] },
      { line: [[30.4, -36], [34, -48.5]], half: 1.2, left: [['Jam Room', 7]], depth: [7, 0] },
    ], halls: [] },
    {
      wings: [
        { line: ccBack, half: 1.4 },
      ],
      halls: [
        { name: 'Dining hall', at: [15.9, -36], yaw: -13, w: 10, d: 21 },
        { name: 'Dining hall', at: [28.6, -44.5], yaw: -13, w: 6.5, d: 13 },
        { name: 'Servery', at: [21.4, -63], yaw: 180, w: 13, d: 15 },
        { name: 'Bleacher stair', at: [15.5, -8.6], yaw: 38, w: 9, d: 9 },
      ],
    },
    {
      wings: [
        { line: [[27.4, -58], [25.4, -44], [21, -27], [12, -8.6]], half: 1.2, right: [[UNKNOWN, 7]], left: [[GAP, 41], ['Wellness Room', 8]], depth: [7, 7] },
      ],
      halls: [
        { name: 'The Common', at: [21, -67.5], yaw: 180, w: 10, d: 9 },
        { name: 'Crescent Rooms', at: [36.4, -65], yaw: 135, w: 9, d: 7 },
      ],
      hole: dining,
    },
    {
      wings: [
        { line: [[27.4, -58], [25.4, -44], [21, -27], [12, -8.6]], half: 1.2, right: [['IT help desk (300)', 9], ['Library archive', 9], ['Conference rooms', 9], ['Conference rooms', 9], [UNKNOWN, 8]], depth: [7, 11] },
      ],
      halls: [],
    },
  ],
};

// ---------------------------------------------------------------- Large Project Building: one high room
const project: OlinPlan = {
  id: '144943233',
  carpet: '#9b9c9a',
  floors: [{
    wings: [],
    halls: [
      { name: 'High bays', at: [-100.6, -56.4], yaw: 134, w: 9, d: 13 },
      { name: 'Machine shop area', at: [-90.2, -66.6], yaw: 134, w: 8, d: 5 },
      { name: 'Spray and composites bay', at: [-108.2, -50.6], yaw: 134, w: 5, d: 5 },
    ],
  }],
};

export const OLIN_PLANS: OlinPlan[] = [west, east, miller, milas, campusCenter, project];

/** Rooms the plans show that data/interiors.ts does not list one by one */
export const PLAN_ROOMS: Record<string, { kind: RoomKind; detail: string }> = {
  'Student room': { kind: 'bedroom', detail: 'A double with its own bathroom, in the place the published floor plan gives it. Furniture is a sketch. No names or numbers here on purpose.' },
  'Suite': { kind: 'lounge', detail: 'Seven or eight single rooms around an inner hall. Only the shared living room is drawn.' },
  'Residence staff room': { kind: 'bedroom', detail: 'A room or small apartment for residence staff.' },
  'Storage': { kind: 'service', detail: 'Storage, trash or an enclosed fire stair at this end of the corridor.' },
  'Restroom': { kind: 'service', detail: 'Drawn as a closed box.' },
  'Mechanical': { kind: 'service', detail: 'Building machinery.' },
  'Team room': { kind: 'study', detail: 'A bookable room for project teams.' },
  'Laundry': { kind: 'laundry', detail: 'On every floor.' },
  'Kitchen': { kind: 'kitchen', detail: 'The shared kitchen.' },
};
