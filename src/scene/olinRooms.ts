import type { RoomSpec } from '../data/interiors';
import { C, type RoomLook } from './interior';
import type { Kit } from './lowpoly';
import type { LaidRoom } from './olinLayout';

/**
 * What the rooms at Olin look like, read off photographs and tour videos (listed in docs/SOURCES.md, "Photos and
 * videos"): colours, wall finishes and the few things people would know a room by. Where in the room each one
 * stands is a sketch.
 */

const MILAS = '42527190', CENTER = '42527177', MILLER = '42527176', WEST = '42527206';

type Look = RoomLook & { floor?: string };

const LOOKS: [string, RegExp, Look][] = [
  // Dining hall: pale terrazzo, shell chairs in beige, blue-grey and green
  [CENTER, /^Dining hall/, { floor: '#cfcabc', chairs: ['#cdbd9c', '#7f97a6', '#cdbd9c', '#8fa565'], table: '#e8e3d6' }],
  [CENTER, /^Servery/, { floor: '#c9c4b6', counter: '#d9b93f' }],
  // Library: dark carpet, blue stacks, dark-green armchairs, yellow shell chairs
  [MILAS, /^Olin Library/, { floor: '#4d5258', frames: '#3f6794', books: ['#8a4b3f', '#c9c3b2', '#5b6f58', '#a88d4c'], sofa: '#2f4a3c', chairs: ['#d8b63c'] }],
  [MILAS, /^Library makerspaces/, { floor: '#5a5e63', machine: '#c9ccca' }],
  [MILAS, /^Reading nook/, { floor: '#4d5258', sofa: '#2f4a3c' }],
  [MILAS, /^Lobby/, { floor: '#7c4238' }],
  // The Shop: grey floor, green-grey mills
  [MILLER, /^Machine Shop/, { floor: '#8f9396', machine: '#7f9488' }],
  [MILLER, /Shop|Laser|3D Print/, { floor: '#94979a', machine: '#8b949b' }],
  [MILLER, /studio|Studio/, { floor: '#8d9093', table: '#d8c49a', chairs: ['#5b6066'] }],
  // West Hall: blue sofas and tan chairs, maple furniture
  [WEST, /^Lounge/, { sofa: '#3f62a0', chairs: ['#c2a071'], floor: '#8d8f92' }],
  [WEST, /^(Student|Residence staff) room/, { floor: '#85888b' }],
  ['42527207', /^(Student|Residence staff) room/, { floor: '#85888b' }],
  [WEST, /^Kitchen/, { counter: '#c79c62', floor: '#b9b2a4' }],
];

export function roomLook(plan: string, spec: RoomSpec): Look | null {
  return LOOKS.find(([id, re]) => id === plan && re.test(spec.name))?.[2] ?? null;
}

/** Rooms laid out by hand from photographs, not by the furnisher */
export const hasOwnFurniture = (plan: string, r: LaidRoom) => plan === WEST && r.open && r.spec.name === 'Lounge';

/** The dining hall keeps this much of its far end clear for the stage. */
export const stageDepth = (plan: string, r: LaidRoom) => (plan === CENTER && r.spec.name === 'Dining hall' && r.d > 20 ? 6 : 0);

/**
 * The dining hall's stage, from Olin's own photograph of a lunchtime talk: two black portable decks on steel legs, a
 * maple wall with a television behind, a pull-down screen above, and the world clocks on the yellow wall beside it.
 * The photo does not show which end of the hall this is, so its place (and the free-standing walls) are a sketch.
 */
function diningStage({ k, solid }: Dresser) {
  const back = 20.7, H = 0.62, YELLOW = '#e6d389', MAPLE = '#c9a067';
  k.block(-0.3, 0, back, 8.4, 3.3, 0.16, MAPLE);
  for (let i = -3; i <= 3; i++) k.block(-0.3 + i * 1.2, 0.05, back - 0.085, 0.02, 3.2, 0.01, '#a57f4d');
  solid(-4.5, 3.9, back - 0.1, back + 0.1, 3.3);
  for (const x of [-1.6, 1.0]) {
    k.block(x, H - 0.09, back - 2.3, 2.56, 0.09, 3.5, '#24262a');
    k.block(x, H - 0.17, back - 4.02, 2.56, 0.08, 0.05, '#8d9399');
    for (const a of [-1.15, 1.15]) for (const b of [-1.6, 0, 1.6]) k.block(x + a, 0, back - 2.3 + b, 0.05, H - 0.09, 0.05, '#3b3f44');
  }
  k.block(-0.3, 0.02, back - 2.3, 4.9, 0.02, 3.2, '#17181b');
  k.block(-3.2, 0, back - 1.6, 0.5, 0.2, 0.8, '#24262a').block(-3.2, 0, back - 1.2, 0.5, 0.4, 0.4, '#24262a');
  solid(-3.5, 2.3, back - 4.1, back - 0.4, H);
  // Television, and the screen on its housing
  k.block(-0.3, 1.25, back - 0.14, 1.9, 1.1, 0.07, '#121417');
  k.block(-0.3, 5.5, back - 0.5, 4.6, 0.16, 0.16, '#d9dadb').block(-0.3, 3.05, back - 0.5, 4.3, 2.45, 0.03, '#f6f6f2').block(-0.3, 2.98, back - 0.5, 4.4, 0.07, 0.05, '#24262a');
  // Microphone
  k.post(-0.9, H, back - 3.3, 0.02, 1.35, '#24262a', 6).post(-0.9, H, back - 3.3, 0.16, 0.03, '#24262a', 10);
  // Six clocks and their plate
  const x = -4.58, zc = back - 2;
  k.block(x, 0, zc, 0.16, 3.6, 3.7, YELLOW);
  solid(x - 0.1, x + 0.1, zc - 1.9, zc + 1.9, 3.6);
  k.block(x + 0.09, 2.36, zc, 0.03, 0.2, 1.1, '#8a7436');
  for (const y of [3.12, 2.05]) for (const o of [-0.8, 0, 0.8]) {
    k.tube([x + 0.08, y, zc + o], [x + 0.14, y, zc + o], 0.21, 0.21, 18, '#4b4f54');
    k.tube([x + 0.1, y, zc + o], [x + 0.15, y, zc + o], 0.18, 0.18, 18, '#f7f5ee');
    k.block(x + 0.155, y, zc + o, 0.01, 0.13, 0.015, '#24262a').block(x + 0.155, y - 0.008, zc + o + 0.045, 0.01, 0.016, 0.09, '#24262a');
  }
}

interface Dresser { k: Kit; glow: Kit; seat(x: number, z: number, yaw: number): void; solid(x0: number, x1: number, z0: number, z1: number, h: number): void }

/** Wall finishes and fixed things. The kit is already in the room's frame: x across, z from the door inwards. */
export function dressRoom(d: Dresser, plan: string, r: LaidRoom, tall: number) {
  const { k, glow, solid } = d;
  const { name } = r.spec, W = r.w, D = r.d;
  if (hasOwnFurniture(plan, r)) return westLounge(d, r.level, tall);
  if (r.open && !/^(Dining hall|Servery|Olin Library)/.test(name)) return;
  /** Something flat on a side wall: s is which wall, z its middle */
  const wall = (s: -1 | 1, z: number, y: number, len: number, h: number, colour: string, out = 0.03) => {
    if (z - len / 2 < 0.2) { len = z + len / 2 - 0.2; z = 0.2 + len / 2; }
    len = Math.min(len, (D - 0.15 - z) * 2);
    if (len > 0.1) k.block(s * (W / 2 - 0.08 - out / 2), y, z, out, Math.min(h, tall - y - 0.05), len, colour);
  };
  const column = (x: number, z: number, h: number, round: boolean) => {
    if (z < 1.6 || z > D - 0.8 || Math.abs(x) > W / 2 - 0.6) return;
    if (round) k.post(x, 0, z, 0.24, h, '#efece4', 12);
    else k.block(x, 0, z, 0.42, h, 0.42, '#efece4');
    solid(x - 0.24, x + 0.24, z - 0.24, z + 0.24, h);
  };
  if (plan === CENTER && /^Dining/.test(name)) {
    if (!r.open) for (const s of [-1, 1] as const) wall(s, D / 2, 0.12, D - 0.3, tall, '#e6dca8', 0.02);
    if (stageDepth(plan, r)) diningStage(d);
  } else if (plan === CENTER && /^Servery/.test(name)) {
    k.block(0, 2.55, D / 2, W - 0.4, 0.18, Math.min(2.2, D - 0.6), '#4d86a8');
    if (!r.open) wall(-1, D / 2, 0.9, D * 0.7, 1.3, '#3f9a98');
  } else if (plan === MILAS && /^Olin Library/.test(name)) {
    for (const s of [-1, 1]) for (let z = 3; z < D - 1; z += 6) column(s * W * 0.27, z, tall, true);
    if (!r.open) {
      wall(1, D * 0.3, 0.12, D * 0.28, tall, '#cf5a35');
      wall(1, D * 0.75, 0.12, D * 0.2, tall, '#6a5590');
      // The brick-print fireplace
      wall(-1, D * 0.4, 0, 1.8, 1.4, C.brick, 0.12);
      glow.block(-(W / 2 - 0.24), 0.12, D * 0.4, 0.03, 0.6, 0.9, '#ff9b45');
    }
  } else if (plan === MILAS && /^Library makerspaces/.test(name)) {
    // The tool wall
    wall(-1, D / 2, 0.8, D * 0.6, 1.6, '#d8cfae');
    for (let i = 0; i < 12; i++) wall(-1, D * 0.26 + i * D * 0.043, 1.1 + (i % 3) * 0.4, 0.09, 0.3, ['#b4473a', '#3b4147', '#d8a63c'][i % 3], 0.07);
  } else if (plan === MILAS && /^Norden/.test(name)) {
    for (const s of [-1, 1] as const) for (let z = 1; z < D - 0.8; z += 1.5) wall(s, z, 0.12, 1.44, Math.min(tall, 3.4), '#c9a26a');
  } else if (plan === MILLER) {
    if (/^Machine Shop/.test(name)) {
      wall(-1, D / 2, 0.12, D - 0.4, tall, '#6d5596');
      // Red air hoses on their reels
      for (const x of [-0.25, 0.25]) for (const z of [0.35, 0.7]) k.post(x * W, tall - 1, z * D, 0.05, 0.9, '#c2382e', 6);
    } else if (/^Weld Shop/.test(name)) {
      for (let i = 0; i < 6; i++) wall(-1, 0.6 + (i + 0.5) * ((D - 1) / 6), 0.3, (D - 1) / 6 - 0.05, 1.9, i % 2 ? '#e2b52d' : '#2f67a8', 0.05);
    } else if (/^Laser/.test(name)) wall(-1, D / 2, 0.12, D - 0.4, tall, '#3b9c9a');
    else if (/^Mini Metal/.test(name)) wall(-1, D / 2, 0.12, D - 0.4, tall, '#d9772f');
    else if (/studio|Studio/.test(name) && !/Photo/.test(name)) {
      // Walls thick with sticky notes
      const notes = ['#f2dc5a', '#f0a3b4', '#8fc9e4', '#a9d58a', '#f3b562'];
      for (const s of [-1, 1] as const) {
        wall(s, D / 2, 0.8, D * 0.7, 1.5, '#f5f3ec', 0.02);
        for (let i = 0, n = Math.min(60, Math.floor(D * 4)); i < n; i++) wall(s, D * 0.17 + ((i * 0.7549) % 1) * D * 0.66, 0.95 + ((i * 0.5698) % 1) * 1.15, 0.12, 0.12, notes[(i * 7) % 5], 0.035);
      }
    } else if (/^Classroom|^Teaching/.test(name)) wall(-1, D * 0.5, 0.95, Math.min(5, D * 0.6), 1.25, '#2f3f38', 0.04);
  } else if (plan === WEST) {
    if (/^Kitchen/.test(name)) wall(-1, D / 2, 0.12, D - 0.4, tall, '#dc7a36');
    else if (/^Student room/.test(name)) k.block(W / 2 - 0.5, 0, 0.6, 0.6, 0.86, 0.6, '#26292c').block(W / 2 - 0.5, 0.88, 0.6, 0.5, 0.3, 0.42, '#3a3e42');
  }
}

/**
 * West Hall's round lounge, floor by floor, from a dorm-tour video: the glowing ring in the ceiling, the grey column,
 * and what stands on each floor. Which corner each piece stands in is a sketch. In this frame z runs from the entry
 * gallery to the round windows and +x is the west wing's side; the curved stair takes the -x side of floors two and three.
 */
function westLounge({ k, glow, solid, seat }: Dresser, level: number, tall: number) {
  const NAVY = '#2d3a55', BLUE = '#3f62a0', TAN = '#c2a071', MAPLE = '#c79c62', WHITE = '#f0eee8';
  /** A sofa or armchair. `face`: 0 looks along +z, 1 +x, 2 -z, 3 -x */
  const sofa = (x: number, z: number, face: 0 | 1 | 2 | 3, w: number, col: string) => {
    const dx = [0, 1, 0, -1][face], dz = [1, 0, -1, 0][face], D = 0.85;
    const put = (along: number, out: number, y: number, a: number, h: number, o: number, c: string) =>
      k.block(x + dz * along + dx * out, y, z + dx * along + dz * out, dz ? a : o, h, dz ? o : a, c);
    put(0, 0, 0.08, w, 0.34, D, col);
    put(0, -D / 2 + 0.1, 0.42, w, 0.4, 0.2, col);
    for (const s of [-1, 1]) put(s * (w / 2 - 0.08), 0, 0.42, 0.16, 0.2, D, col);
    const hx = dz ? w / 2 : D / 2, hz = dz ? D / 2 : w / 2;
    solid(x - hx, x + hx, z - hz, z + hz, 0.82);
    for (let i = 0, n = Math.max(1, Math.floor(w / 0.8)); i < n; i++) seat(x + dz * ((i + 0.5) / n - 0.5) * (w - 0.4) + dx * 0.05, z + dx * ((i + 0.5) / n - 0.5) * (w - 0.4) + dz * 0.05, Math.atan2(dx, dz));
  };
  const table = (x: number, z: number, w: number, d: number, h: number, col: string) => {
    k.block(x, h - 0.05, z, w, 0.05, d, col);
    for (const a of [-1, 1]) for (const b of [-1, 1]) k.block(x + a * (w / 2 - 0.08), 0, z + b * (d / 2 - 0.08), 0.06, h - 0.05, 0.06, '#5b6066');
    solid(x - w / 2, x + w / 2, z - d / 2, z + d / 2, h);
  };
  const cafe = (x: number, z: number) => {
    k.post(x, 0, z, 0.05, 0.72, '#8d9399', 8);
    k.post(x, 0.72, z, 0.42, 0.03, WHITE, 16);
    solid(x - 0.35, x + 0.35, z - 0.35, z + 0.35, 0.75);
  };

  // The round column
  k.post(-3.3, 0, 3.5, 0.24, tall, '#a9acae', 16);
  solid(-3.5, -3.1, 3.3, 3.7, tall);
  // A dropped ring with light behind its lip, and the flat round lamp in the middle
  const cx = 1.5, cz = 5.2, R = 2.2, N = 40;
  const p = (r: number, i: number, y: number) => [cx + r * Math.cos((i * 2 * Math.PI) / N), y, cz + r * Math.sin((i * 2 * Math.PI) / N)];
  const both = (kit: Kit, a: number[], b: number[], c: number[], e: number[], col: string) => { kit.quad(a, b, c, e, col); kit.quad(e, c, b, a, col); };
  for (let i = 0; i < N; i++) {
    both(k, p(R + 0.3, i, tall - 0.2), p(R + 0.3, i + 1, tall - 0.2), p(R + 0.3, i + 1, tall), p(R + 0.3, i, tall), '#e6e3da');
    both(k, p(R, i, tall - 0.2), p(R, i + 1, tall - 0.2), p(R + 0.3, i + 1, tall - 0.2), p(R + 0.3, i, tall - 0.2), WHITE);
    both(k, p(R, i, tall - 0.2), p(R, i + 1, tall - 0.2), p(R, i + 1, tall - 0.12), p(R, i, tall - 0.12), WHITE);
    both(glow, p(R - 0.42, i, tall - 0.05), p(R - 0.42, i + 1, tall - 0.05), p(R, i + 1, tall - 0.05), p(R, i, tall - 0.05), '#ffe9b8');
  }
  glow.post(cx, tall - 0.1, cz, 0.42, 0.06, C.light, 20);
  for (const [x, z] of [[-1.2, 1.5], [1.5, 1.4], [4, 1.5], [4.2, 9], [1.2, 9.4], [-0.6, 10], [-4, 1.8]]) glow.post(x, tall - 0.03, z, 0.09, 0.02, C.light, 10);

  // Whiteboard on the wall to the entry gallery
  k.block(0.6, 0.95, 0.12, 2.2, 1.2, 0.04, '#f8f8f5');
  if (level === 0) {
    k.block(3, 1.2, 0.14, 1.3, 0.75, 0.05, '#15181b'); // television
    sofa(3.6, 4, 3, 2, BLUE);
    sofa(1.4, 2.3, 0, 2, BLUE);
    table(1.7, 4.2, 1.1, 0.6, 0.4, WHITE);
    // Table tennis
    table(-0.2, 7, 1.4, 2.6, 0.76, '#2f62a6');
    k.block(-0.2, 0.76, 7, 1.6, 0.15, 0.02, WHITE);
    k.block(-0.2, 0.762, 7, 0.03, 0.003, 2.6, WHITE);
  } else if (level === 1) {
    sofa(3.7, 3.6, 3, 2, NAVY);
    sofa(1.6, 2.2, 0, 1, NAVY);
    sofa(0.2, 2.2, 0, 1, TAN);
    cafe(4.2, 7.6);
    cafe(2, 9.3);
    for (const [x, z, f] of [[3.3, 8.1, 1], [1.2, 9, 1], [2.9, 9.6, 3]] as const) sofa(x, z, f, 0.75, TAN);
    // Table football
    table(1, 5.4, 0.75, 1.4, 0.88, '#4a3428');
    k.block(1, 0.885, 5.4, 0.55, 0.01, 1.2, '#3f7f4c');
    for (let i = 0; i < 6; i++) k.box(1, 0.95, 4.9 + i * 0.2, 1.15, 0.02, 0.02, '#c9cdd0');
    // The drinks machine
    k.block(4.6, 0, 1.2, 0.8, 1.83, 0.8, '#191b1e').block(4.18, 0.5, 1.2, 0.02, 1.1, 0.6, '#36506a');
    solid(4.2, 5, 0.8, 1.6, 1.83);
  } else {
    // Maple panels round the television
    k.block(3, 0.1, 0.16, 2.6, tall - 0.3, 0.08, MAPLE).block(3, 1.15, 0.22, 1.4, 0.8, 0.05, '#15181b');
    sofa(3.6, 4, 3, 2, NAVY);
    sofa(1.4, 2.6, 0, 2, NAVY);
    sofa(level === 3 ? -1.8 : 0, 7.4, 1, 0.8, '#d5cdbb');
    table(2.4, 7.6, 1.2, 0.8, 0.72, WHITE);
    cafe(1.4, 9.6);
    // The rolling whiteboard
    k.block(3.9, 0.5, 6.4, 0.05, 1.3, 1.7, '#f8f8f5').block(3.9, 0, 6.4, 0.5, 0.05, 1.7, '#8d9399').block(3.9, 0.05, 6.4, 0.05, 0.45, 0.06, '#8d9399');
    solid(3.7, 4.1, 5.5, 7.3, 1.8);
  }
}
