import type { Vec2 } from '../types';
import type { GroundShape } from './olinGround';

/**
 * Olin's main entrance, where Olin Way meets Great Plain Avenue (Route 135).
 *
 * Ground edges, median, beds and lane markings are readings off the state's 2025 aerial (MassGIS, about 11 cm a pixel
 * near the drive and 22 cm along the avenue). The pillars and signs are placed by crossing sight lines from two or
 * three July 2025 Street View positions, checked against the aerial. Expect errors of about half a metre to a metre.
 */
const E = (x: number, y: number): Vec2 => [+(x / 9.05 - 105.2).toFixed(2), +(y / 9.05 + 414).toFixed(2)];
const W = (x: number, y: number): Vec2 => [+(x * 0.2209 - 218.3).toFixed(2), +(y * 0.2209 + 357.5).toFixed(2)];

/** Two rounds of corner cutting; the ends stay put. */
function round(pts: Vec2[], passes = 2): Vec2[] {
  let cur = pts;
  for (let k = 0; k < passes; k++) {
    const next: Vec2[] = [cur[0]];
    for (let i = 0; i + 1 < cur.length; i++) {
      const [a, b] = [cur[i], cur[i + 1]];
      next.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    next.push(cur[cur.length - 1]);
    cur = next;
  }
  return cur;
}

/** Kerb along the avenue's north side and up the drive's west side. */
const KERB_WEST = round([W(0, 279), W(100, 310), W(200, 343), W(300, 377), W(425, 413), W(500, 434), E(60, 384), E(140, 414), E(200, 437), E(235, 446), E(262, 445), E(290, 432), E(312, 410), E(330, 378), E(350, 340), E(375, 300), E(410, 260), E(455, 218), E(505, 178), E(560, 132), E(612, 94)]);
/** Down the drive's east side, round the corner and on along the avenue. */
const KERB_EAST = round([E(660, 152), E(625, 190), E(585, 235), E(550, 280), E(520, 328), E(497, 380), E(480, 420), E(469, 455), E(466, 485), E(472, 510), E(488, 530), E(515, 548), E(560, 566), E(620, 594), E(680, 636), E(740, 675), E(800, 705), E(900, 765), E(1024, 835)]);
/** The avenue's south side, with the mouths of Mayflower Road and Stockdale Road left open. */
const KERB_SOUTH: Vec2[][] = [
  round([E(1024, 910), E(880, 842), E(790, 802), E(700, 768), E(600, 728), E(500, 694), E(420, 670), E(385, 670), E(352, 692), E(335, 722), E(322, 750)]),
  round([E(222, 750), E(242, 700), E(242, 655), E(230, 620), E(207, 596), E(180, 580), E(75, 543), E(0, 512), W(420, 480), W(335, 450), W(310, 446), W(298, 458), W(290, 476)]),
  round([W(236, 462), W(246, 436), W(244, 420), W(230, 407), W(110, 368), W(0, 332)]),
];
export const ENTRANCE_KERBS: Vec2[][] = [KERB_WEST, KERB_EAST, ...KERB_SOUTH];

export const ENTRANCE_MEDIAN: Vec2[] = [E(432, 356), E(439, 362), E(437, 376), E(411, 428), E(385, 480), E(379, 486), E(370, 487), E(361, 483), E(358, 474), E(383, 425), E(408, 375), E(421, 359)];

export interface SignWall {
  /** The two tall pillars, left to right as you read the letters */
  pillars: [Vec2, Vec2];
  /** How far the wall bows away from the road between them */
  bow: number;
  /** Which end the low wall runs on from, and where its small pillar stands */
  wing: { from: 0 | 1; to: Vec2 };
  /** Front edge of the planting bed */
  bed: Vec2[];
}

export const SIGN_WALLS: SignWall[] = [
  {
    pillars: [[-85.6, 456.6], [-73, 452.8]], bow: 1.7, wing: { from: 0, to: [-98.5, 452.9] },
    bed: [E(178, 398), E(195, 412), E(225, 420), E(262, 416), E(292, 399), E(301, 380), E(298, 362)],
  },
  {
    pillars: [[-48, 462.9], [-43.6, 472.7]], bow: 1.35, wing: { from: 1, to: [-32.2, 478.5] },
    bed: [E(516, 440), E(505, 456), E(503, 480), E(511, 508), E(528, 528), E(549, 537)],
  },
];

/** Points along the sign wall, left pillar to right pillar; it bows away from its bed. */
export function wallArc(w: SignWall, n = 24): Vec2[] {
  const [a, b] = w.pillars;
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const bx = w.bed.reduce((s, p) => s + p[0], 0) / w.bed.length, bz = w.bed.reduce((s, p) => s + p[1], 0) / w.bed.length;
  let nx = -(b[1] - a[1]) / l, nz = (b[0] - a[0]) / l;
  if ((bx - a[0]) * nx + (bz - a[1]) * nz > 0) [nx, nz] = [-nx, -nz];
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n, k = 4 * t * (1 - t) * w.bow;
    return [a[0] + (b[0] - a[0]) * t + nx * k, a[1] + (b[1] - a[1]) * t + nz * k] as Vec2;
  });
}

/** The avenue and the mouth of the drive, one piece of tarmac inside the kerbs. */
export const ENTRANCE_GROUND: GroundShape[] = [
  { s: 'oldAsphalt', poly: [...KERB_WEST, ...KERB_EAST, ...KERB_SOUTH.flat()] },
  { s: 'mulch', poly: ENTRANCE_MEDIAN },
  ...SIGN_WALLS.map((w): GroundShape => ({ s: 'mulch', poly: [...round(w.bed), ...wallArc(w).reverse()] })),
  // The walk is tarmac round the corner and concrete from there on
  { s: 'oldAsphalt', line: [E(496, 497), E(510, 522), E(535, 541), E(566, 554)], w: 1.8, curve: true },
  { s: 'concrete', line: [E(566, 553), E(600, 568), E(660, 606), E(720, 648), E(800, 690), E(900, 748), E(1000, 803)], w: 1.7, curve: true },
];

export type Mark =
  | { k: 'white' | 'yellow' | 'double'; p: Vec2[]; w?: number }
  | { k: 'left' | 'right'; at: Vec2; dir: Vec2 }
  | { k: 'ladder'; a: Vec2; b: Vec2; w: number };

const WNW: Vec2 = [-0.938, -0.346], ESE: Vec2 = [0.938, 0.346], OUT: Vec2 = [-0.416, 0.909];
/** A painted island: its two sides, and bars across. */
const island = (top: Vec2[], low: Vec2[], n: number): Mark[] => {
  const at = (l: Vec2[], t: number): Vec2 => {
    const q = t * (l.length - 1), i = Math.min(l.length - 2, Math.floor(q)), f = q - i;
    return [l[i][0] + (l[i + 1][0] - l[i][0]) * f, l[i][1] + (l[i + 1][1] - l[i][1]) * f];
  };
  return [{ k: 'double', p: top }, { k: 'double', p: low }, ...Array.from({ length: n }, (_, i): Mark => ({ k: 'yellow', p: [at(top, (i + 0.8) / (n + 0.8)), at(low, (i + 1.3) / (n + 0.8))], w: 0.3 }))];
};

export const ENTRANCE_MARKS: Mark[] = [
  // Edge lines
  { k: 'white', p: [W(0, 283), W(100, 315), W(200, 348), W(300, 381)] },
  { k: 'white', p: [W(335, 389), W(425, 418), W(500, 440), E(80, 397), E(150, 423), E(225, 453)] },
  { k: 'white', p: [E(505, 555), E(560, 577), E(620, 605), E(700, 661), E(800, 714), E(900, 772), E(1024, 841)] },
  { k: 'white', p: [W(0, 326), W(110, 361), W(232, 402)] },
  { k: 'white', p: [W(335, 443), W(425, 477), E(0, 508), E(100, 545), E(203, 583)] },
  { k: 'white', p: [E(428, 665), E(500, 688), E(600, 722), E(700, 761), E(790, 795), E(880, 834), E(1010, 895)] },
  // Turn lanes
  { k: 'white', p: [E(40, 417), E(243, 492)] },
  { k: 'white', p: [E(25, 480), E(218, 552)] },
  { k: 'white', p: [E(452, 570), E(620, 632)] },
  { k: 'white', p: [E(443, 603), E(607, 662)] },
  // Middle of the road
  { k: 'double', p: [W(0, 300), W(80, 324), W(158, 349)] },
  ...island([W(158, 349), W(215, 366), W(262, 383), W(266, 391)], [W(158, 349), W(205, 372), W(250, 396), W(264, 397)], 7),
  ...island([W(327, 406), W(385, 425), W(440, 446), W(505, 471)], [W(325, 420), W(380, 440), W(440, 458), W(505, 471)], 11),
  { k: 'double', p: [W(505, 471), E(100, 473), E(232, 523)] },
  { k: 'double', p: [E(433, 631), E(530, 667), E(640, 706)] },
  ...island([E(640, 706), E(720, 716), E(790, 745), E(870, 793)], [E(640, 706), E(720, 744), E(800, 772), E(870, 793)], 6),
  { k: 'double', p: [E(870, 793), E(950, 835), E(1024, 880)] },
  // Crossings and stop lines
  { k: 'ladder', a: W(320, 385), b: W(300, 446), w: 3 },
  { k: 'ladder', a: W(256, 431), b: W(298, 446), w: 2.6 },
  { k: 'ladder', a: E(620, 96), b: E(661, 149), w: 2.4 },
  { k: 'white', p: [E(248, 623), E(379, 667)], w: 0.3 },
  { k: 'white', p: [E(258, 650), E(349, 680)], w: 0.3 },
  { k: 'white', p: [E(284, 441), E(355, 473)], w: 0.2 },
  // Arrows
  { k: 'left', at: E(208, 540), dir: ESE },
  { k: 'left', at: E(499, 631), dir: WNW },
  { k: 'right', at: E(517, 585), dir: WNW },
  { k: 'right', at: E(336, 415), dir: OUT },
  { k: 'left', at: E(360, 428), dir: OUT },
];

/** Tall lamps with blue banners either side of the drive. */
export const ENTRANCE_LAMPS: { at: Vec2; face: Vec2 }[] = [
  { at: [-51.2, 459.9], face: [-0.9, -0.4] },
  { at: [-66.9, 450], face: [0.85, 0.5] },
];

export const STREET_SIGNS: { at: Vec2; kind: 'street' | 'speed' | 'walkers'; face: Vec2 }[] = [
  { at: [-51.6, 471.1], kind: 'street', face: [0.35, 0.94] },
  { at: [-89.2, 458.1], kind: 'speed', face: [0.94, 0.35] },
  { at: [-98.4, 455], kind: 'walkers', face: [0.94, 0.35] },
];

/** Purple-leaved ornamental trees in a row behind the walls. */
export const PURPLE_TREES: Vec2[] = [
  [-39, 471.4], [-35.8, 473], [-32.7, 474.6], [-29.4, 476.2], [-25.6, 478.2], [-43.6, 465.2], [-41.2, 469], [-44.6, 460.4], [-39.6, 464.2],
  [-100.5, 446], [-96, 446.4], [-91.5, 446.2], [-87, 445.6], [-82.4, 445.2], [-78.6, 444.4], [-75.6, 441.6], [-70.4, 449.6], [-68.6, 446.6],
];
/** The other trees near the drive: where, size, kind. */
export const ENTRANCE_TREES: [number, number, number, 'maple' | 'oak' | 'pine'][] = [
  [-27.3, 445.5, 1, 'pine'], [-77.4, 439.5, 0.95, 'pine'], [-84.6, 441, 0.9, 'pine'], [-60.5, 442.5, 0.75, 'oak'],
  [-44, 452.5, 0.95, 'maple'], [-38.5, 456.5, 1, 'oak'], [-39, 447.5, 0.9, 'maple'], [-33, 462, 1.1, 'oak'], [-25, 465.5, 1, 'oak'],
  [-59, 433.5, 0.8, 'oak'], [-30, 439.5, 0.85, 'maple'], [-104, 440, 1, 'oak'],
];
/** Nothing else is scattered in here. */
export const ENTRANCE_CLEAR: Vec2[] = [[-106, 486], [-106, 440], [-72, 436], [-40, 420], [-24, 436], [-14, 496]];
