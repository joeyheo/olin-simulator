import * as THREE from 'three';
import type { Vec2 } from '../types';
import type { MoveSpace } from '../gameplay/player';
import type { IndoorPlan } from '../ui/hud';
import { Kit } from './lowpoly';

/**
 * The Shop, on the ground floor of the Miller Academic Center: the one interior in the game.
 *
 * What is real: every space's name, room number and equipment list come from the Shop's own
 * site (machineshop.olin.edu, "Our Spaces" and "Equipment", read December 2026).
 * What is not: the floor plan. The site gives no plan, so this is a simple corridor with the
 * rooms in number order on either side. Sizes and positions are a sketch, not a survey.
 *
 * The interior sits far outside the campus bounds (see ORIGIN) so nothing outdoors can overlap
 * it; while the player is inside, the outdoor scene is hidden and this is all that is drawn.
 */

/** World position of the interior's (0, 0) corner. Campus ends near x = 480, z = 500. */
export const SHOP_ORIGIN: Vec2 = [2000, 2000];

const LEN = 60; // corridor length, west (the door) to east
const HALL = 3; // half the corridor's width
const DEPTH = 8; // depth of the rooms on each side
const H = 3.6; // ceiling height
const WALL = 0.2;

export interface ShopRoom {
  id: string;
  /** The space's name on the Shop's site. */
  name: string;
  /** Room number as the site writes it, e.g. "MAC 106". */
  room: string;
  /** -1: north side of the corridor, 1: south side, 0: in the corridor itself. */
  side: -1 | 0 | 1;
  x0: number;
  x1: number;
  /** Centre of the door on the corridor wall (local x). */
  doorX: number;
  /** Where a tour group stands, local (x, z). */
  stand: Vec2;
  /** What the guide says here, one subtitle each. */
  lines: string[];
  /** The door card: what the space is for, then what is in it. */
  body: string;
  fact: string;
  floor: string;
}

const HOURS = 'The Shop is staffed Monday to Friday, 9 AM to 6 PM.';
const BUDDY = 'Trained students, faculty and staff can work here with a buddy from 6 AM to 2 AM, seven days a week.';

export const SHOP_ROOMS: ShopRoom[] = [
  {
    id: 'laser', name: 'The Laser Shop', room: 'MAC 103', side: -1, x0: 0, x1: 8, doorX: 5.6, stand: [5.4, -5.2], floor: '#928d85',
    lines: ['First stop: the Laser Shop. Four Epilog Helix cutters and the big Fusion Pro.', 'Quick, cheap working models start in this room.'],
    body: 'The place for fast, low-cost building and working models.',
    fact: 'In the room: four Epilog Helix 60 W laser cutters, one Fusion Pro 48 at 80 W, and two Formlabs 3 resin 3D printers.',
  },
  {
    id: 'weld', name: 'The Weld Shop', room: 'MAC 104', side: -1, x0: 8, x1: 18, doorX: 10, stand: [10.4, -5.4], floor: '#7a7773',
    lines: ['The Weld Shop. MIG, TIG, stick and oxy-acetylene, each booth with a fixture table and a fume hood.', 'That blue tank is the OMAX waterjet. It cuts a two by four foot sheet with water and grit.'],
    body: 'Welding, sheet-metal work, fabrication and assembly.',
    fact: 'In the room: a 48-inch hydraulic shear, a 48-inch finger brake, a 2 by 4 foot OMAX waterjet, and welding booths for MIG, TIG, stick and oxy-acetylene, one with a CNC plasma cutter.',
  },
  {
    id: 'machine', name: 'The Machine Shop', room: 'MAC 106', side: -1, x0: 18, x1: 32, doorX: 20, stand: [21, -5.4], floor: '#86827b',
    lines: ['The Machine Shop. Six knee mills, five big lathes, and a granite surface plate for measuring.', 'The Hurco in the corner is a full CNC machining centre. Students run it with staff watching.'],
    body: 'Machining, fabrication, assembly and metrology. You train before you touch anything in here.',
    fact: 'In the room: six knee mills with Accu-Rite MillPwr CNC controls, five large lathes, assembly benches, a granite surface plate, and a Hurco VM10i that students use under staff supervision.',
  },
  {
    id: 'abrasive', name: 'The Abrasive Shop', room: 'MAC 107', side: -1, x0: 32, x1: 39, doorX: 34, stand: [34.6, -5.2], floor: '#817d78',
    lines: ['The Abrasive Shop: sanding, grinding, blasting, powder coat.', 'Everything loud and dusty lives in here, on purpose.'],
    body: 'Sanding, grinding, blasting and finishing.',
    fact: 'In the room: two belt and disc sanders, a drill press, a surface grinder, bench-top grinders, a blast cabinet, a small powder-coating setup, and a mill-drill for notching tube.',
  },
  {
    id: 'mini', name: 'The Mini (Metal) Shop', room: 'MAC 108', side: -1, x0: 39, x1: 47, doorX: 41, stand: [41.6, -5.2], floor: '#8b8781',
    lines: ['The Mini Shop. Drill presses, a band saw, and sheet-metal tools you power yourself.', 'Trained, with a buddy, you can work in here from six in the morning to two at night.'],
    body: `Small metal work and sheet metal. ${BUDDY}`,
    fact: 'In the room: two drill presses, a vertical band saw, a belt and disc sander, an assembly bench, and unpowered sheet-metal tools (a 24-inch roll, a 24-inch manual shear, two corner notchers and a turret punch).',
  },
  {
    id: 'farm', name: '3D Printing Farm', room: 'Hallway outside MAC 108', side: 0, x0: 44.4, x1: 46.8, doorX: 45.6, stand: [45.6, -0.9], floor: '',
    lines: ['And out here in the hallway: the 3D printing farm.', 'Eight printers, open to the whole community around the clock, even when every shop is closed.'],
    body: 'Eight FDM 3D printers in the hallway, available to the community 24 hours a day, seven days a week.',
    fact: 'The Shop closes from 2 AM to 6 AM. The exception is 3D printing, here and in the 3D Print Studio.',
  },
  {
    id: 'cnc', name: 'The CNC Shop', room: 'MAC 109', side: -1, x0: 47, x1: 60, doorX: 49, stand: [50, -5.4], floor: '#8f8c86',
    lines: ['The CNC Shop, the newest addition. Five Tormach mills in a row.', 'Vinyl cutter, vacuum former, injection moulding, and the Stratasys printers along the wall.'],
    body: 'CNC fabrication, and the newest addition to the Shop.',
    fact: 'In the room: five Tormach 770M CNC mills, two CNC lathes, a vinyl cutter, a vacuum former, an injection molding machine, a band saw, a drill press, and Stratasys printers (two F170, one F190CR, two F370).',
  },
  {
    id: 'electronics', name: 'The Electronics Shop', room: 'MAC 129', side: 1, x0: 48, x1: 60, doorX: 50, stand: [50.6, 5.2], floor: '#99958c',
    lines: ['Across the hall: the Electronics Shop. Soldering stations, microscopes, reflow ovens.', 'Design a board, build it, test it. The deeper parts stock is upstairs in MAC 303.'],
    body: 'Electronic fabrication and assembly: make PCBs, 3D print custom parts, then assemble and test devices.',
    fact: 'In the room: soldering stations, inspection microscopes, electronic test instruments and reflow ovens. MAC 303 upstairs holds more advanced equipment and a large stock of resistors, capacitors and similar parts.',
  },
  {
    id: 'harris', name: 'The Harris Studio', room: 'MAC 127', side: 1, x0: 34, x1: 48, doorX: 36, stand: [37, 5.4], floor: '#9f998b',
    lines: ['The Harris Studio. Big tables, whiteboards, your half-built idea.', 'Open to every student, for class or for no reason at all.'],
    body: 'A studio for exploring unconventional, creative ideas: teaching, designing and building, tied into the classrooms and the rest of the Shop.',
    fact: 'Open to all students for academic or non-academic projects.',
  },
  {
    id: 'print', name: '3D Print Studio', room: 'MAC 125', side: 1, x0: 24, x1: 34, doorX: 26, stand: [26.6, 5.2], floor: '#97938b',
    lines: ['The 3D Print Studio. Eighteen Prusa MK3S, four MK4S, and a scanner.', 'Open to everyone in the community. Somebody is always printing a benchy.'],
    body: 'Rows of desktop 3D printers, open to all community members.',
    fact: 'In the room: 18 Prusa MK3S and 4 Prusa MK4S 3D printers, and a 3D scanner.',
  },
  {
    id: 'bot', name: 'The Bot Shop', room: 'MAC 116', side: 1, x0: 12, x1: 24, doorX: 14, stand: [14.8, 5.4], floor: '#9b907d',
    lines: ['The Bot Shop. Two ShopBot CNC routers: a four by eight and a four by four.', 'Full sheets of plywood go in, furniture comes out.'],
    body: 'CNC routing and breaking down sheet goods.',
    fact: 'In the room: a panel saw, a 4 by 8 foot and a 4 by 4 foot CNC ShopBot router, and hand woodworking tools.',
  },
  {
    id: 'wood', name: 'The Cernosia Family Wood Shop', room: 'MAC 113', side: 1, x0: 0, x1: 12, doorX: 9.6, stand: [9, 5.4], floor: '#9e917a',
    lines: ['Last stop: the Cernosia Family Wood Shop. It moved in here in summer 2025 with a bigger footprint.', 'Table saw, miter saws, band saw, jointer, router. Count your fingers on the way out.'],
    body: `The wood shop that supports classes. It moved here in summer 2025 with an expanded footprint. ${BUDDY}`,
    fact: 'In the room: a table saw, miter saws, a spindle sander, a drill press, a vertical band saw, a router, a jointer and hand woodworking tools.',
  },
];

/** The card on the entrance sign, and what the guide says to wrap up. */
export const SHOP_INTRO = {
  title: 'The Shop',
  kicker: 'MILLER ACADEMIC CENTER • GROUND FLOOR',
  body: `Olin's fabrication spaces, open to students, faculty and staff who want to learn to make things. ${HOURS} Upstairs are the Photo Studio (MAC 202), the Mini Wood Shop (MAC 207) and more electronics (MAC 303); the big team builds happen in the Large Project Building behind the MAC.`,
  fact: 'Room names, room numbers and machines here are from machineshop.olin.edu. The floor layout is a simplified sketch, not the real plan.',
};

interface Rect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** Tall enough to block the camera (walls and big machines). */
  tall: boolean;
}

/** Something the camera can't be inside: a footprint and the heights it fills (a wall, or just the part above a door). */
interface CamBlock extends Rect {
  y0: number;
  y1: number;
}

const C = {
  wall: '#d9d2c2',
  wallLow: '#b3ab9b',
  frame: '#009bdf',
  floorHall: '#a39c8e',
  ceiling: '#c9c4b8',
  light: '#fffbe6',
  steel: '#8b949b',
  dark: '#3b4147',
  black: '#23272b',
  green: '#6f8a7b',
  wood: '#c09a63',
  woodDark: '#8f6f45',
  yellow: '#f2b705',
  red: '#c8402e',
  blue: '#3d7fb8',
  orange: '#f47920',
  screen: '#6fd0ff',
  white: '#f4f1ea',
  mdf: '#c8b08a',
};

export class ShopInterior {
  public readonly group = new THREE.Group();
  public readonly rooms = SHOP_ROOMS;
  public readonly space: MoveSpace;
  public readonly plan: IndoorPlan;
  /** Where you arrive, just inside the door (world coordinates), and the way you face. */
  public readonly entry: { x: number; z: number; yaw: number };
  /** Stand here to leave (world coordinates). */
  public readonly exit: Vec2;

  private readonly solids: Rect[] = [];
  private readonly camBlocks: CamBlock[] = [];
  private readonly k = new Kit(true);
  private readonly glass = new Kit(true);
  private readonly glow = new Kit(false);

  constructor() {
    const [ox, oz] = SHOP_ORIGIN;
    this.group.position.set(ox, 0, oz);
    this.group.visible = false;
    this.entry = { x: ox + 2.4, z: oz, yaw: -Math.PI / 2 };
    this.exit = [ox + 1.3, oz];

    this.buildShell();
    this.buildMachines();

    const shell = this.k.mesh();
    this.group.add(shell);
    const glassMesh = new THREE.Mesh(this.glass.geometry(), new THREE.MeshBasicMaterial({ color: '#bfe3f2', transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide }));
    this.group.add(glassMesh);
    // Ceiling lights and screens: plain bright colour, so the retro glow picks them up
    this.group.add(new THREE.Mesh(this.glow.geometry(), new THREE.MeshBasicMaterial({ vertexColors: true })));
    this.group.add(this.buildSigns());

    this.space = {
      maxCamDistance: 4.6,
      floorY: () => 0,
      resolve: (x, z, r) => this.resolve(x - ox, z - oz, r, ox, oz),
      clampCamera: (pivot, cam) => this.clampCamera(pivot, cam, ox, oz),
    };

    this.plan = {
      title: 'Shop floor',
      minX: ox,
      maxX: ox + LEN,
      minZ: oz - HALL - DEPTH,
      maxZ: oz + HALL + DEPTH,
      draw: (ctx, toMap) => this.drawPlan(ctx, toMap, ox, oz),
    };
  }

  /** World position of a room's tour spot. */
  standWorld(room: ShopRoom): Vec2 {
    return [SHOP_ORIGIN[0] + room.stand[0], SHOP_ORIGIN[1] + room.stand[1]];
  }

  /** World position in the corridor in front of a room's door (where its sign hangs). */
  doorWorld(room: ShopRoom): Vec2 {
    return [SHOP_ORIGIN[0] + room.doorX, SHOP_ORIGIN[1] + room.side * (HALL - 0.9)];
  }

  /** Which space a world position is in ("The Machine Shop · MAC 106"), for the HUD's location line. */
  roomAt(x: number, z: number): string {
    const lx = x - SHOP_ORIGIN[0];
    const lz = z - SHOP_ORIGIN[1];
    if (Math.abs(lz) <= HALL) return 'The Shop · MAC ground floor';
    const side = lz < 0 ? -1 : 1;
    const r = this.rooms.find((q) => q.side === side && lx >= q.x0 && lx < q.x1);
    return r ? `${r.name} · ${r.room}` : 'The Shop';
  }

  /**
   * The walking route from one local point to another: out through the nearest door, along the
   * corridor, in through the other door. Used by the tour guide.
   */
  route(from: Vec2, to: Vec2): Vec2[] {
    const pts: Vec2[] = [];
    const doorFor = (p: Vec2): number | null => {
      if (Math.abs(p[1]) <= HALL) return null;
      const side = p[1] < 0 ? -1 : 1;
      const r = this.rooms.find((q) => q.side === side && p[0] >= q.x0 && p[0] < q.x1);
      return r ? r.doorX : null;
    };
    const dFrom = doorFor(from);
    const dTo = doorFor(to);
    const lane = (p: Vec2) => (p[1] < 0 ? -1.1 : 1.1);
    if (dFrom !== null) {
      if (dTo !== null && dFrom === dTo) return [to];
      pts.push([dFrom, Math.sign(from[1]) * (HALL + 0.8)], [dFrom, lane(from)]);
    }
    if (dTo !== null) pts.push([dTo, lane(to)], [dTo, Math.sign(to[1]) * (HALL + 0.8)]);
    pts.push(to);
    return pts;
  }

  // ---------------------------------------------------------------- building

  private solid(minX: number, maxX: number, minZ: number, maxZ: number, tall: boolean) {
    this.solids.push({ minX, maxX, minZ, maxZ, tall });
    if (tall) this.camBlock(minX, maxX, minZ, maxZ, 0, H);
  }

  /** Keep the camera out of a box that the player can still walk under or look through (lintels, window sills and headers). */
  private camBlock(minX: number, maxX: number, minZ: number, maxZ: number, y0: number, y1: number) {
    this.camBlocks.push({ minX, maxX, minZ, maxZ, tall: true, y0, y1 });
  }

  /** A full-height wall segment (drawn and solid). */
  private wall(x0: number, x1: number, z0: number, z1: number) {
    const k = this.k;
    k.block((x0 + x1) / 2, 0, (z0 + z1) / 2, x1 - x0, 0.9, z1 - z0, C.wallLow);
    k.block((x0 + x1) / 2, 0.9, (z0 + z1) / 2, x1 - x0, H - 0.9, z1 - z0, C.wall);
    this.solid(x0, x1, z0, z1, true);
  }

  private buildShell() {
    const k = this.k;
    const zN = -HALL - DEPTH;
    const zS = HALL + DEPTH;

    // Floors: corridor, then each room in its own tone, with a safety-yellow line at each doorway
    k.quad([0, 0, HALL], [LEN, 0, HALL], [LEN, 0, -HALL], [0, 0, -HALL], C.floorHall);
    for (const r of this.rooms) {
      if (r.side === 0) continue;
      const za = r.side < 0 ? zN : HALL;
      const zb = r.side < 0 ? -HALL : zS;
      k.quad([r.x0, 0, zb], [r.x1, 0, zb], [r.x1, 0, za], [r.x0, 0, za], r.floor);
      k.block(r.doorX, 0, r.side * (HALL + 0.45), 1.6, 0.012, 0.12, C.yellow);
    }
    // A blue guide stripe down the corridor
    k.block(LEN / 2, 0, 0, LEN - 1, 0.01, 0.14, C.frame);

    // Ceiling, and a light panel every few metres
    k.quad([0, H, -HALL - DEPTH], [LEN, H, -HALL - DEPTH], [LEN, H, HALL + DEPTH], [0, H, HALL + DEPTH], C.ceiling);
    for (let x = 3; x < LEN; x += 6) {
      for (const z of [-7.2, 0, 7.2]) this.glow.box(x, H - 0.03, z, 2.4, 0.04, z === 0 ? 0.5 : 1.1, C.light);
    }

    // Outer walls
    this.wall(-WALL, LEN + WALL, zN - WALL, zN);
    this.wall(-WALL, LEN + WALL, zS, zS + WALL);
    this.wall(LEN, LEN + WALL, zN, zS);
    // West wall, with the double door out to the O in the middle of the corridor
    this.wall(-WALL, 0, zN, -1.2);
    this.wall(-WALL, 0, 1.2, zS);
    k.block(-WALL / 2, 2.3, 0, WALL, H - 2.3, 2.4, C.wall);
    this.camBlock(-WALL, 0, -1.2, 1.2, 2.3, H);
    k.block(-0.06, 0, -0.62, 0.06, 2.3, 1.16, '#5b7f97');
    k.block(-0.06, 0, 0.62, 0.06, 2.3, 1.16, '#5b7f97');
    this.solid(-WALL, 0, -1.2, 1.2, true);
    // East end: a window wall onto daylight (painted, there is nothing behind it)
    this.glow.box(LEN - 0.02, 1.9, 0, 0.04, 2.2, 4.4, '#cfe9f5');
    k.block(LEN - 0.05, 0, 0, 0.1, 0.8, 4.6, C.wallLow);

    // Walls between rooms
    for (const side of [-1, 1] as const) {
      const row = this.rooms.filter((r) => r.side === side);
      for (const r of row) {
        if (r.x0 > 0) {
          const za = side < 0 ? zN : HALL;
          const zb = side < 0 ? -HALL : zS;
          this.wall(r.x0 - WALL / 2, r.x0 + WALL / 2, za, zb);
        }
      }
    }

    // Corridor walls: for each room a door (open, framed in Olin blue) and a long window to look through
    for (const r of this.rooms) {
      if (r.side === 0) continue;
      const zc = r.side * HALL;
      const z0 = zc - WALL / 2;
      const z1 = zc + WALL / 2;
      const dA = r.doorX - 0.8;
      const dB = r.doorX + 0.8;
      // The window goes on whichever side of the door has more room
      const roomRight = r.x1 - dB;
      const roomLeft = dA - r.x0;
      const wA = roomRight >= roomLeft ? dB + 0.7 : r.x0 + 0.7;
      const wB = roomRight >= roomLeft ? r.x1 - 0.7 : dA - 0.7;
      const hasWindow = wB - wA > 1.4;
      const pieces: [number, number][] = hasWindow
        ? roomRight >= roomLeft
          ? [[r.x0, dA], [dB, wA], [wB, r.x1]]
          : [[r.x0, wA], [wB, dA], [dB, r.x1]]
        : [[r.x0, dA], [dB, r.x1]];
      for (const [a, b] of pieces) if (b - a > 0.01) this.wall(a, b, z0, z1);
      // Door: lintel and a blue frame
      k.block(r.doorX, 2.25, zc, 1.6, H - 2.25, WALL, C.wall);
      this.camBlock(dA, dB, z0, z1, 2.17, H);
      k.block(dA + 0.04, 0, zc, 0.08, 2.25, WALL + 0.06, C.frame);
      k.block(dB - 0.04, 0, zc, 0.08, 2.25, WALL + 0.06, C.frame);
      k.block(r.doorX, 2.17, zc, 1.6, 0.08, WALL + 0.06, C.frame);
      if (hasWindow) {
        k.block((wA + wB) / 2, 0, zc, wB - wA, 1.0, WALL, C.wallLow);
        k.block((wA + wB) / 2, 2.5, zc, wB - wA, H - 2.5, WALL, C.wall);
        this.solid(wA, wB, z0, z1, false); // the sill stops you; the camera can look through the glass
        this.camBlock(wA, wB, z0, z1, 0, 1.0);
        this.camBlock(wA, wB, z0, z1, 2.5, H);
        this.glass.box((wA + wB) / 2, 1.75, zc, wB - wA, 1.5, 0.03, '#ffffff');
        for (let x = wA; x <= wB + 0.01; x += (wB - wA) / Math.max(1, Math.round((wB - wA) / 1.6))) k.block(x, 1.0, zc, 0.06, 1.5, WALL * 0.7, C.dark);
      }
    }
  }

  /** Stamp a machine at (x, z), turned by quarter turns; `b` then draws boxes in the machine's own frame. */
  private at(x: number, z: number, turns: number, footprint: [number, number], tall: boolean, kit: Kit = this.k) {
    const t = ((turns % 4) + 4) % 4;
    const map = (lx: number, lz: number): [number, number] => (t === 0 ? [lx, lz] : t === 1 ? [-lz, lx] : t === 2 ? [-lx, -lz] : [lz, -lx]);
    const [fw, fd] = t % 2 === 0 ? footprint : [footprint[1], footprint[0]];
    if (fw > 0) {
      this.solid(x - fw / 2, x + fw / 2, z - fd / 2, z + fd / 2, tall);
      // A soft dark patch on the floor so the machine sits on it instead of floating
      const m = 0.12;
      this.k.quad([x - fw / 2 - m, 0.006, z + fd / 2 + m], [x + fw / 2 + m, 0.006, z + fd / 2 + m], [x + fw / 2 + m, 0.006, z - fd / 2 - m], [x - fw / 2 - m, 0.006, z - fd / 2 - m], '#6f6a61');
    }
    const b = (lx: number, y0: number, lz: number, w: number, h: number, d: number, color: string, target: Kit = kit) => {
      const [wx, wz] = map(lx, lz);
      const [ww, wd] = t % 2 === 0 ? [w, d] : [d, w];
      target.block(x + wx, y0, z + wz, ww, h, wd, color);
    };
    const tube = (la: [number, number, number], lb: [number, number, number], r: number, color: string, sides = 8) => {
      const [ax, az] = map(la[0], la[2]);
      const [bx, bz] = map(lb[0], lb[2]);
      kit.tube([x + ax, la[1], z + az], [x + bx, lb[1], z + bz], r, r, sides, color);
    };
    return { b, tube };
  }

  private bench(x: number, z: number, w: number, d: number, turns = 0, top = C.wood) {
    const stamp = this.at(x, z, turns, [w, d], false);
    const { b } = stamp;
    b(0, 0.84, 0, w, 0.07, d, top);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) b(sx * (w / 2 - 0.07), 0, sz * (d / 2 - 0.07), 0.07, 0.84, 0.07, C.dark);
    b(0, 0.2, 0, w - 0.2, 0.04, d - 0.2, C.woodDark);
    return stamp;
  }

  /** A knee mill with its CNC control on an arm. The operator stands at -z. */
  private mill(x: number, z: number, turns: number) {
    const { b } = this.at(x, z, turns, [1.5, 1.5], true);
    b(0, 0, 0.2, 0.7, 0.55, 0.9, C.green);
    b(0, 0.55, 0.45, 0.42, 1.35, 0.4, C.green);
    b(0, 0.6, -0.1, 0.5, 0.3, 0.5, C.green); // knee
    b(0, 0.9, -0.12, 1.25, 0.12, 0.32, C.steel); // table
    b(0, 1.02, -0.12, 0.2, 0.12, 0.16, C.dark); // vise
    b(0, 1.55, 0.02, 0.38, 0.5, 0.66, C.green); // head
    b(0, 2.05, 0.02, 0.26, 0.3, 0.26, C.dark); // motor
    b(0, 1.28, -0.2, 0.09, 0.28, 0.09, C.steel); // quill
    b(0.72, 1.3, -0.3, 0.34, 0.3, 0.07, C.dark); // control
    b(0.72, 1.34, -0.345, 0.26, 0.2, 0.02, C.screen, this.glow);
    b(0.58, 1.42, 0.0, 0.05, 0.05, 0.6, C.dark);
  }

  /** A large engine lathe. The operator stands at -z. */
  private lathe(x: number, z: number, turns: number) {
    const { b, tube } = this.at(x, z, turns, [2.5, 0.9], false);
    b(-0.8, 0, 0, 0.7, 0.8, 0.7, C.green);
    b(0.85, 0, 0, 0.5, 0.8, 0.6, C.green);
    b(0, 0.72, 0, 2.4, 0.14, 0.4, C.steel); // bed
    b(-0.85, 0.86, 0, 0.6, 0.5, 0.6, C.green); // headstock
    tube([-0.55, 1.08, 0], [-0.38, 1.08, 0], 0.16, C.steel, 10); // chuck
    b(0.1, 0.86, -0.02, 0.36, 0.2, 0.5, C.dark); // carriage
    b(0.9, 0.86, 0, 0.3, 0.3, 0.26, C.green); // tailstock
    b(0, 0.9, 0.4, 2.2, 0.55, 0.04, C.steel); // splash guard
    b(-0.85, 1.38, -0.31, 0.3, 0.1, 0.02, C.red);
  }

  /** A laser cutter: a cabinet with a dark glass lid. */
  private laser(x: number, z: number, turns: number, w = 1.2, color = '#c9382e') {
    const { b } = this.at(x, z, turns, [w, 0.9], false);
    b(0, 0, 0, w, 0.85, 0.85, C.white);
    b(0, 0.85, 0, w, 0.22, 0.85, color);
    b(0, 1.07, -0.05, w - 0.16, 0.03, 0.6, '#2c3a45');
    b(w / 2 - 0.16, 0.95, -0.43, 0.2, 0.1, 0.02, C.screen, this.glow);
    // Exhaust duct up to the ceiling
    b(0, 1.07, 0.34, 0.2, H - 1.07, 0.16, C.steel);
  }

  /** A small desktop 3D printer (Prusa orange and black), sitting at height y0. */
  private printer(x: number, y0: number, z: number, turns = 0) {
    const { b } = this.at(x, z, turns, [0, 0], false);
    b(0, y0, 0, 0.4, 0.03, 0.4, C.black);
    b(-0.19, y0, 0.05, 0.03, 0.4, 0.05, C.black);
    b(0.19, y0, 0.05, 0.03, 0.4, 0.05, C.black);
    b(0, y0 + 0.37, 0.05, 0.4, 0.03, 0.05, C.black);
    b(0, y0 + 0.2, 0.05, 0.36, 0.03, 0.04, C.orange);
    b(0.04, y0 + 0.16, 0.0, 0.07, 0.1, 0.07, C.orange);
    b(0, y0 + 0.035, -0.02, 0.24, 0.012, 0.24, '#555b61');
  }

  /** Shelving with rows of printers. */
  private printerRack(x: number, z: number, w: number, turns: number, perShelf: number, shelves = 2) {
    const { b } = this.at(x, z, turns, [w, 0.6], true);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) b(sx * (w / 2 - 0.03), 0, sz * 0.27, 0.05, 1.9, 0.05, C.dark);
    const t = ((turns % 4) + 4) % 4;
    for (let s = 0; s < shelves; s++) {
      const y = 0.55 + s * 0.72;
      b(0, y, 0, w, 0.04, 0.58, C.mdf);
      for (let i = 0; i < perShelf; i++) {
        const lx = -w / 2 + (w / perShelf) * (i + 0.5);
        const [wx, wz] = t === 0 ? [lx, 0] : t === 1 ? [0, lx] : t === 2 ? [-lx, 0] : [0, -lx];
        this.printer(x + wx, y + 0.04, z + wz, turns);
      }
    }
  }

  /** A CNC enclosure: a cabinet with a window and a control pendant. Operator at -z. */
  private enclosure(x: number, z: number, turns: number, w: number, d: number, h: number, color = C.white) {
    const { b } = this.at(x, z, turns, [w, d], h > 1.6);
    b(0, 0, 0, w, 0.5, d, C.dark);
    b(0, 0.5, 0, w, h - 0.5, d, color);
    b(-w * 0.12, 0.75, -d / 2 - 0.01, w * 0.5, Math.min(0.8, h - 1.0), 0.03, '#33414c');
    b(w / 2 - 0.2, 0.95, -d / 2 - 0.05, 0.3, 0.42, 0.08, C.dark);
    b(w / 2 - 0.2, 1.08, -d / 2 - 0.095, 0.22, 0.2, 0.02, C.screen, this.glow);
    b(w / 2 - 0.2, 0.9, -d / 2 - 0.1, 0.06, 0.06, 0.02, C.red);
  }

  private drillPress(x: number, z: number, turns: number) {
    const { b, tube } = this.at(x, z, turns, [0.6, 0.8], true);
    b(0, 0, 0.1, 0.45, 0.08, 0.6, C.dark);
    tube([0, 0.08, 0.25], [0, 1.7, 0.25], 0.05, C.steel, 6);
    b(0, 0.95, 0.0, 0.4, 0.05, 0.4, C.steel);
    b(0, 1.5, 0.08, 0.3, 0.4, 0.6, C.green);
    b(0, 1.25, -0.1, 0.05, 0.25, 0.05, C.steel);
  }

  private bandSaw(x: number, z: number, turns: number) {
    const { b } = this.at(x, z, turns, [0.8, 0.7], true);
    b(0, 0, 0, 0.7, 0.9, 0.6, C.green);
    b(-0.22, 0.9, 0.05, 0.26, 1.0, 0.4, C.green);
    b(0.05, 1.6, 0.05, 0.6, 0.34, 0.4, C.green);
    b(0.1, 0.9, -0.05, 0.55, 0.05, 0.55, C.steel);
    b(0.22, 0.95, 0.0, 0.02, 0.65, 0.03, C.dark);
  }

  private sander(x: number, z: number, turns: number) {
    const { b, tube } = this.at(x, z, turns, [0.8, 0.6], false);
    b(0, 0, 0, 0.6, 0.85, 0.5, C.dark);
    b(-0.12, 0.85, 0, 0.2, 0.7, 0.3, C.green);
    b(-0.12, 0.9, -0.16, 0.16, 0.6, 0.02, C.woodDark); // belt
    tube([0.22, 1.1, -0.1], [0.22, 1.1, -0.14], 0.2, C.woodDark, 10); // disc
    b(0.22, 0.98, -0.25, 0.42, 0.03, 0.22, C.steel);
  }

  private grinder(x: number, z: number, turns: number) {
    const { b, tube } = this.at(x, z, turns, [0.5, 0.5], false);
    b(0, 0, 0, 0.3, 0.95, 0.3, C.dark);
    b(0, 0.95, 0, 0.28, 0.2, 0.22, C.green);
    tube([-0.2, 1.05, 0], [-0.14, 1.05, 0], 0.1, C.steel, 8);
    tube([0.14, 1.05, 0], [0.2, 1.05, 0], 0.1, C.steel, 8);
  }

  private stool(x: number, z: number) {
    const { b, tube } = this.at(x, z, 0, [0, 0], false);
    tube([0, 0.6, 0], [0, 0.66, 0], 0.17, C.blue, 8);
    b(0, 0, 0, 0.05, 0.6, 0.05, C.steel);
  }

  private buildMachines() {
    // ---- Laser Shop (MAC 103): four Epilog Helix, one Fusion Pro, two resin printers ----
    for (const [x, z, t] of [[1.3, -9.9, 0], [3.0, -9.9, 0], [0.7, -7.6, 1], [0.7, -5.4, 1]] as const) this.laser(x, z, t === 0 ? 2 : 1);
    this.laser(5.4, -9.9, 2, 1.7, '#2f6fb0');
    {
      const { b } = this.bench(7.1, -6.4, 1.2, 0.7, 1);
      for (const lx of [-0.3, 0.3]) {
        b(lx, 0.91, 0, 0.36, 0.3, 0.36, C.dark);
        b(lx, 1.21, 0, 0.34, 0.34, 0.34, C.orange); // the orange resin hood
      }
    }

    // ---- Weld Shop (MAC 104): three booths, waterjet, shear, finger brake ----
    for (let i = 0; i < 3; i++) {
      const x = 9.6 + i * 2.5;
      const { b, tube } = this.at(x, -9.7, 0, [2.2, 1.9], true);
      b(-1.08, 0, 0, 0.06, 2.1, 1.9, '#8f2f24'); // red weld curtains
      b(1.08, 0, 0, 0.06, 2.1, 1.9, '#8f2f24');
      b(0, 0, 0.92, 2.2, 2.1, 0.06, '#7a271e');
      b(0, 0, 0.1, 1.3, 0.85, 0.8, C.steel); // fixture table
      b(0.75, 0, 0.6, 0.4, 0.7, 0.5, i === 0 ? C.yellow : C.blue); // welder (the first booth has the plasma cutter)
      tube([0.2, 2.6, 0.5], [0.2, 1.7, 0.1], 0.1, C.steel, 6); // fume hood arm
    }
    {
      // OMAX waterjet: a tank with a gantry and a console
      const { b } = this.at(15.9, -5.6, 0, [2.0, 1.4], false);
      b(0, 0, 0, 2.0, 0.95, 1.4, C.blue);
      b(0, 0.95, 0, 1.8, 0.04, 1.2, '#4b5a63');
      b(0, 0.99, -0.2, 1.9, 0.24, 0.14, C.white);
      b(0.3, 0.99, -0.2, 0.16, 0.5, 0.16, C.dark);
      b(1.2, 0, -0.5, 0.4, 1.35, 0.4, C.white);
      b(1.2, 1.1, -0.71, 0.3, 0.2, 0.02, C.screen, this.glow);
    }
    {
      // 48" hydraulic shear and finger brake
      const sh = this.at(8.75, -6.0, 1, [1.7, 0.9], false);
      sh.b(0, 0, 0, 1.7, 1.25, 0.8, C.green);
      sh.b(0, 0.85, -0.45, 1.6, 0.05, 0.3, C.steel);
      const br = this.at(12.4, -4.0, 0, [1.7, 0.7], false);
      br.b(-0.75, 0, 0, 0.14, 1.0, 0.6, C.dark);
      br.b(0.75, 0, 0, 0.14, 1.0, 0.6, C.dark);
      br.b(0, 0.85, 0, 1.6, 0.16, 0.3, C.steel);
      br.b(0, 1.01, 0.05, 1.6, 0.22, 0.12, C.green);
    }

    // ---- Machine Shop (MAC 106): six knee mills, five lathes, benches, surface plate, the Hurco ----
    for (let i = 0; i < 6; i++) this.mill(19.5 + (i % 3) * 2.4, i < 3 ? -9.6 : -6.9, 2);
    for (let i = 0; i < 5; i++) this.lathe(27.3 + (i % 2) * 2.9, -9.9 + Math.floor(i / 2) * 1.75, 2);
    this.enclosure(30.5, -4.6, 3, 2.3, 2.0, 2.2, C.white); // Hurco VM10i
    this.bench(23.4, -4.3, 2.2, 0.8);
    {
      const { b } = this.at(26.2, -4.2, 0, [1.3, 0.9], false);
      b(0, 0, 0, 1.1, 0.8, 0.7, C.dark);
      b(0, 0.8, 0, 1.3, 0.16, 0.9, '#2d3136'); // granite surface plate
    }

    // ---- Abrasive Shop (MAC 107) ----
    this.sander(33.0, -9.9, 2);
    this.sander(34.3, -9.9, 2);
    this.drillPress(35.6, -10.0, 2);
    this.grinder(36.8, -10.2, 2);
    this.grinder(37.6, -10.2, 2);
    {
      // Surface grinder
      const { b } = this.at(38.1, -7.9, 3, [1.1, 0.9], false);
      b(0, 0, 0, 0.9, 0.85, 0.8, C.green);
      b(0, 0.85, -0.1, 1.1, 0.1, 0.4, C.steel);
      b(0, 0.85, 0.3, 0.4, 0.75, 0.3, C.green);
      // Blast cabinet on legs with a sloped window
      const bc = this.at(38.2, -5.4, 3, [1.2, 0.9], false);
      bc.b(0, 0.7, 0, 1.1, 0.7, 0.8, C.blue);
      bc.b(0, 1.4, 0.1, 1.1, 0.3, 0.6, C.blue);
      bc.b(0, 1.2, -0.41, 0.7, 0.3, 0.02, '#2c3a45');
      for (const sx of [-0.5, 0.5]) for (const sz of [-0.35, 0.35]) bc.b(sx, 0, sz, 0.06, 0.7, 0.06, C.dark);
      // Powder coating: a small booth and an oven
      const pc = this.at(32.9, -6.2, 1, [1.4, 0.9], true);
      pc.b(-0.3, 0, 0, 0.7, 1.9, 0.8, C.white);
      pc.b(0.45, 0, 0, 0.6, 1.5, 0.7, C.steel);
      // Mill-drill for notching tube
      const md = this.at(36.3, -4.2, 0, [0.8, 0.7], true);
      md.b(0, 0, 0, 0.6, 0.8, 0.6, C.dark);
      md.b(0, 0.8, 0.15, 0.3, 0.9, 0.3, C.green);
      md.b(0, 0.9, -0.1, 0.7, 0.08, 0.25, C.steel);
    }

    // ---- Mini (Metal) Shop (MAC 108) ----
    this.drillPress(40.0, -10.0, 2);
    this.drillPress(41.1, -10.0, 2);
    this.bandSaw(42.5, -10.1, 2);
    this.sander(44.0, -9.9, 2);
    {
      const { b, tube } = this.bench(45.9, -8.2, 2.6, 0.8, 1, C.steel);
      // Unpowered sheet-metal tools along a steel bench: slip roll, shear, notchers, turret punch
      tube([-1.0, 1.05, 0], [-0.4, 1.05, 0], 0.07, C.steel, 8);
      b(-0.7, 0.91, 0, 0.7, 0.2, 0.3, C.green);
      b(0.1, 0.91, 0, 0.6, 0.3, 0.5, C.red);
      b(0.75, 0.91, -0.1, 0.25, 0.25, 0.25, C.blue);
      b(1.05, 0.91, 0.1, 0.25, 0.4, 0.25, C.blue);
    }
    this.bench(43.7, -5.6, 2.2, 0.8);
    // The hallway printing farm: eight printers on a rack outside the Mini Shop
    this.printerRack(45.6, -2.55, 2.3, 0, 4, 2);

    // ---- CNC Shop (MAC 109): five Tormach 770M, two CNC lathes, Stratasys printers and the rest ----
    for (let i = 0; i < 5; i++) this.enclosure(48.4 + i * 2.25, -9.9, 2, 1.5, 1.3, 1.95, '#e8e3d6');
    this.enclosure(58.9, -6.6, 3, 2.0, 1.1, 1.5, C.white);
    this.enclosure(58.9, -4.4, 3, 2.0, 1.1, 1.5, C.white);
    {
      // Stratasys F-series: five cabinets in a row (two F170, one F190CR, two F370)
      for (let i = 0; i < 5; i++) {
        const big = i >= 3;
        const s = this.at(53.0 + i * 1.02 - 2, -4.0, 0, [0.9, 0.8], true);
        s.b(0, 0, 0, 0.86, big ? 1.9 : 1.6, 0.75, i === 2 ? '#3a3f45' : C.white);
        s.b(0, 0.7, -0.385, 0.6, 0.6, 0.02, '#33414c');
        s.b(0, 1.4, -0.39, 0.3, 0.12, 0.02, C.screen, this.glow);
      }
      // Vinyl cutter, vacuum former, injection moulding machine, band saw, drill press
      const { b } = this.bench(49.2, -7.5, 2.0, 0.7, 1);
      b(0, 0.91, 0, 1.4, 0.18, 0.3, C.dark);
      const vf = this.at(51.4, -7.0, 0, [0.9, 0.9], false);
      vf.b(0, 0, 0, 0.8, 0.9, 0.8, C.steel);
      vf.b(0, 0.9, 0, 0.7, 0.5, 0.06, C.dark);
      vf.b(0, 1.35, 0, 0.7, 0.08, 0.7, C.red);
      const im = this.at(55.6, -6.8, 0, [1.6, 0.7], false);
      im.b(0, 0, 0, 1.5, 0.75, 0.6, C.dark);
      im.b(-0.2, 0.75, 0, 1.0, 0.35, 0.4, C.blue);
      im.b(0.55, 0.75, 0, 0.25, 0.7, 0.25, C.steel);
    }
    this.bandSaw(47.9, -4.4, 1);
    this.drillPress(47.8, -5.8, 1);

    // ---- Electronics Shop (MAC 129): soldering benches, scopes, reflow ovens, parts drawers ----
    for (let i = 0; i < 3; i++) {
      const { b } = this.bench(51.6 + i * 2.9, 6.6, 2.4, 0.8);
      for (const lx of [-0.8, 0, 0.8]) {
        b(lx, 0.91, 0.2, 0.18, 0.1, 0.14, C.blue); // soldering station
        b(lx + 0.25, 0.91, 0.22, 0.22, 0.26, 0.2, C.white); // scope or supply
        b(lx + 0.25, 0.98, 0.115, 0.14, 0.1, 0.01, C.screen, this.glow);
      }
      b(-1.0, 0.91, -0.15, 0.12, 0.36, 0.12, C.dark); // inspection microscope
      for (const lx of [-0.7, 0.7]) this.stool(51.6 + i * 2.9 + lx, 5.7);
    }
    {
      const { b } = this.bench(59.3, 8.6, 3.0, 0.7, 1);
      b(-0.8, 0.91, 0, 0.5, 0.3, 0.45, C.steel); // reflow ovens
      b(0.0, 0.91, 0, 0.5, 0.3, 0.45, C.steel);
      // Parts drawers: a wall of little colour-coded bins
      const pd = this.at(53.5, 10.75, 0, [6.0, 0.4], true);
      pd.b(0, 0, 0, 6.0, 2.0, 0.36, C.white);
      const binColors = [C.blue, C.yellow, C.red, C.orange, '#6fae7b'];
      for (let r = 0; r < 6; r++) for (let c2 = 0; c2 < 20; c2++) pd.b(-2.85 + c2 * 0.3, 0.2 + r * 0.29, -0.185, 0.24, 0.2, 0.02, binColors[(r + c2 * 3) % binColors.length]);
    }

    // ---- Harris Studio (MAC 127): big tables, stools, whiteboards, a pegboard ----
    for (const [x, z] of [[37.5, 8.2], [41.5, 8.2], [45.2, 8.2], [39.5, 5.6], [44.0, 5.6]] as const) {
      this.bench(x, z, 2.4, 1.2, 0, C.white);
      this.stool(x - 0.7, z - 0.95);
      this.stool(x + 0.7, z - 0.95);
    }
    {
      const wb = this.at(41, 10.9, 0, [0, 0], false);
      for (const lx of [-4, 0, 4]) {
        wb.b(lx, 0.9, 0, 3.2, 1.3, 0.04, C.white);
        wb.b(lx, 0.86, -0.02, 3.3, 0.04, 0.06, C.steel);
      }
      const pg = this.at(34.25, 7.2, 1, [0, 0], false);
      pg.b(0, 0.9, 0, 4.5, 1.4, 0.04, C.wood);
      for (let i = 0; i < 9; i++) pg.b(-2 + i * 0.5, 1.2 + (i % 3) * 0.25, -0.04, 0.08, 0.3, 0.03, i % 2 ? C.red : C.steel);
    }

    // ---- 3D Print Studio (MAC 125): 18 MK3S + 4 MK4S on racks, and a scanner ----
    this.printerRack(26.5, 10.6, 3.6, 2, 3, 2); // 6
    this.printerRack(30.6, 10.6, 3.6, 2, 3, 2); // 12
    this.printerRack(33.55, 7.2, 3.6, 3, 3, 2); // 18
    {
      this.bench(29.4, 6.4, 2.6, 0.9);
      for (const lx of [-0.9, -0.3, 0.3, 0.9]) this.printer(29.4 + lx, 0.91, 6.4, 2); // the four MK4S
      const sc = this.at(24.9, 8.0, 1, [0.7, 0.7], false);
      sc.b(0, 0, 0, 0.6, 0.85, 0.6, C.dark);
      sc.tube([0, 0.85, 0], [0, 0.9, 0], 0.22, C.white, 10); // scanner turntable
      sc.b(0, 0.9, 0.24, 0.1, 0.4, 0.08, C.dark);
    }

    // ---- Bot Shop (MAC 116): two ShopBots and a panel saw ----
    for (const [x, w, d] of [[15.8, 2.9, 1.7], [20.8, 1.7, 1.7]] as const) {
      const { b } = this.at(x, 8.3, 0, [w + 0.3, d + 0.3], false);
      b(0, 0, 0, w, 0.75, d, C.blue);
      b(0, 0.75, 0, w, 0.06, d, C.mdf); // spoilboard
      b(-w * 0.15, 0.81, 0, 0.18, 0.5, d + 0.2, C.blue); // gantry
      b(-w * 0.15, 1.2, 0.1, 0.24, 0.34, 0.24, C.dark); // spindle
    }
    {
      // Panel saw: a tall frame leaning on the wall
      const { b } = this.at(18.6, 10.7, 0, [3.2, 0.5], true);
      b(0, 0.3, 0, 3.2, 0.08, 0.3, C.steel);
      for (const lx of [-1.4, -0.5, 0.5, 1.4]) b(lx, 0.3, 0.05, 0.06, 2.2, 0.06, C.steel);
      b(0.2, 0.9, -0.1, 0.34, 0.5, 0.2, C.orange);
      this.bench(22.6, 5.0, 2.0, 0.8, 1);
    }

    // ---- Cernosia Family Wood Shop (MAC 113) ----
    {
      // Table saw with an outfeed table
      const { b } = this.at(4.2, 7.4, 0, [2.0, 1.6], false);
      b(0, 0, -0.2, 0.9, 0.86, 0.9, C.black);
      b(0, 0.86, 0, 2.0, 0.05, 1.5, C.steel);
      b(0, 0.91, -0.2, 0.03, 0.12, 0.3, C.red);
      b(0.5, 0.91, 0, 0.06, 0.08, 1.4, C.yellow); // fence
    }
    {
      // Miter saws on a long bench against the south wall
      const { b } = this.bench(4.6, 10.55, 5.2, 0.7);
      for (const lx of [-1.4, 1.2]) {
        b(lx, 0.91, 0, 0.6, 0.08, 0.5, C.steel);
        b(lx, 0.99, 0.1, 0.16, 0.45, 0.16, C.yellow);
        b(lx, 1.2, -0.08, 0.05, 0.3, 0.34, C.steel);
      }
    }
    this.bandSaw(0.75, 5.2, 3);
    this.drillPress(0.7, 7.0, 3);
    {
      // Jointer, router table, spindle sander
      const j = this.at(0.9, 9.2, 3, [1.6, 0.6], false);
      j.b(0, 0, 0, 0.5, 0.8, 0.45, C.green);
      j.b(0, 0.8, 0, 1.6, 0.06, 0.3, C.steel);
      const rt = this.bench(8.4, 8.6, 1.0, 0.8, 0, C.mdf);
      rt.b(0, 0.91, 0.25, 0.9, 0.12, 0.05, C.yellow);
      const ss = this.at(10.9, 9.8, 0, [0.7, 0.7], false);
      ss.b(0, 0, 0, 0.55, 0.9, 0.55, C.green);
      ss.tube([0, 0.9, 0], [0, 1.1, 0], 0.05, C.woodDark, 6);
    }
    // Lumber rack on the east wall
    {
      const { b } = this.at(11.55, 6.4, 1, [3.0, 0.6], true);
      for (let i = 0; i < 4; i++) {
        b(0, 0.3 + i * 0.5, 0, 3.0, 0.05, 0.5, C.steel);
        b(0, 0.35 + i * 0.5, 0, 2.6 - i * 0.2, 0.14, 0.4, i % 2 ? C.wood : C.mdf);
      }
    }
  }

  /** Name plates above every door, the big welcome sign, and EXIT over the way out: one small texture. */
  private buildSigns(): THREE.Mesh {
    const labels: { title: string; sub: string }[] = this.rooms.map((r) => ({ title: r.name.replace(/^The /, '').toUpperCase(), sub: r.room }));
    labels.push({ title: 'THE SHOP', sub: 'Miller Academic Center' }, { title: 'EXIT', sub: 'to the O' });
    const cols = 2;
    const rowsN = Math.ceil(labels.length / cols);
    const cw = 512;
    const ch = 96;
    const canvas = document.createElement('canvas');
    canvas.width = cw * cols;
    canvas.height = ch * rowsN;
    const g = canvas.getContext('2d')!;
    labels.forEach((l, i) => {
      const x = (i % cols) * cw;
      const y = Math.floor(i / cols) * ch;
      const exit = l.title === 'EXIT';
      g.fillStyle = exit ? '#1f7a3a' : '#00458c';
      g.fillRect(x, y, cw, ch);
      g.fillStyle = exit ? '#9be2b0' : '#009bdf';
      g.fillRect(x, y + ch - 10, cw, 10);
      g.fillStyle = '#ffffff';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      let size = 44;
      g.font = `700 ${size}px "Barlow Semi Condensed", "Barlow", sans-serif`;
      while (g.measureText(l.title).width > cw - 36 && size > 20) {
        size -= 2;
        g.font = `700 ${size}px "Barlow Semi Condensed", "Barlow", sans-serif`;
      }
      g.fillText(l.title, x + cw / 2, y + 36);
      g.font = '600 22px "Barlow", sans-serif';
      g.fillStyle = '#d6ecff';
      g.fillText(l.sub, x + cw / 2, y + 70);
    });
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    tex.userData.keepSize = true; // lettering has to stay readable in the retro look

    const pos: number[] = [];
    const uv: number[] = [];
    /** A plate centred at (x, y, z) facing along ±z (`face` = the z direction it faces) or ±x. */
    const plate = (i: number, x: number, y: number, z: number, w: number, axis: 'z' | 'x', face: number) => {
      const h = (w * ch) / cw;
      const u0 = (i % cols) / cols;
      const u1 = u0 + 1 / cols;
      const v1 = 1 - Math.floor(i / cols) / rowsN;
      const v0 = v1 - 1 / rowsN;
      // Corners as seen from the front: left-bottom, right-bottom, right-top, left-top
      const L = axis === 'z' ? [x - (face * w) / 2, z] : [x, z + (face * w) / 2];
      const R = axis === 'z' ? [x + (face * w) / 2, z] : [x, z - (face * w) / 2];
      const quad = [
        [L[0], y - h / 2, L[1], u0, v0],
        [R[0], y - h / 2, R[1], u1, v0],
        [R[0], y + h / 2, R[1], u1, v1],
        [L[0], y + h / 2, L[1], u0, v1],
      ];
      for (const j of [0, 1, 2, 0, 2, 3]) {
        pos.push(quad[j][0], quad[j][1], quad[j][2]);
        uv.push(quad[j][3], quad[j][4]);
      }
    };
    this.rooms.forEach((r, i) => {
      if (r.side === 0) plate(i, r.doorX, 2.35, -HALL + WALL / 2 + 0.02, 2.2, 'z', 1);
      // On the corridor side of each door: north-row plates face +z, south-row plates face -z
      else plate(i, r.doorX, 2.75, r.side * (HALL - WALL / 2 - 0.02), 2.4, 'z', -r.side);
    });
    plate(labels.length - 2, 8.58, 2.95, 0.0, 5.0, 'x', -1); // welcome banner across the corridor, facing the door
    plate(labels.length - 1, 8.62, 2.95, 0.0, 5.0, 'x', 1); // and EXIT on its back, for the walk out
    plate(labels.length - 1, 0.03, 2.75, 0, 1.9, 'x', 1); // EXIT over the door itself

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    return new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex }));
  }

  // ---------------------------------------------------------------- moving around

  private resolve(lx: number, lz: number, r: number, ox: number, oz: number) {
    let collided = false;
    // Two passes settle corners where two walls push at once
    for (let pass = 0; pass < 2; pass++) {
      for (const s of this.solids) {
        if (lx < s.minX - r || lx > s.maxX + r || lz < s.minZ - r || lz > s.maxZ + r) continue;
        const cx = Math.max(s.minX, Math.min(s.maxX, lx));
        const cz = Math.max(s.minZ, Math.min(s.maxZ, lz));
        let dx = lx - cx;
        let dz = lz - cz;
        const d2 = dx * dx + dz * dz;
        if (d2 >= r * r) continue;
        collided = true;
        if (d2 > 1e-8) {
          const d = Math.sqrt(d2);
          lx = cx + (dx / d) * r;
          lz = cz + (dz / d) * r;
        } else {
          // Centre inside the box: leave by the nearest face
          const toMinX = lx - s.minX, toMaxX = s.maxX - lx, toMinZ = lz - s.minZ, toMaxZ = s.maxZ - lz;
          const m = Math.min(toMinX, toMaxX, toMinZ, toMaxZ);
          dx = dz = 0;
          if (m === toMinX) lx = s.minX - r;
          else if (m === toMaxX) lx = s.maxX + r;
          else if (m === toMinZ) lz = s.minZ - r;
          else lz = s.maxZ + r;
        }
      }
    }
    // Never outside the building, whatever happens
    lx = Math.max(r, Math.min(LEN - r, lx));
    lz = Math.max(-HALL - DEPTH + r, Math.min(HALL + DEPTH - r, lz));
    return { x: lx + ox, z: lz + oz, collided };
  }

  private clampCamera(pivot: THREE.Vector3, cam: THREE.Vector3, ox: number, oz: number) {
    cam.y = Math.max(0.5, Math.min(H - 0.35, cam.y));
    const dx = cam.x - pivot.x;
    const dy = cam.y - pivot.y;
    const dz = cam.z - pivot.z;
    const dist = Math.hypot(dx, dy, dz);
    const steps = Math.max(1, Math.ceil(dist / 0.14));
    let ok = 0;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const lx = pivot.x + dx * t - ox;
      const lz = pivot.z + dz * t - oz;
      const ly = pivot.y + dy * t;
      let hit = lx < 0.25 || lx > LEN - 0.25 || lz < -HALL - DEPTH + 0.25 || lz > HALL + DEPTH - 0.25;
      if (!hit) {
        for (const s of this.camBlocks) {
          if (lx > s.minX - 0.2 && lx < s.maxX + 0.2 && lz > s.minZ - 0.2 && lz < s.maxZ + 0.2 && ly > s.y0 - 0.2 && ly < s.y1 + 0.2) {
            hit = true;
            break;
          }
        }
      }
      if (hit) break;
      ok = t;
    }
    cam.set(pivot.x + dx * ok, pivot.y + dy * ok, pivot.z + dz * ok);
  }

  private drawPlan(ctx: CanvasRenderingContext2D, toMap: (x: number, z: number) => [number, number], ox: number, oz: number) {
    const rect = (x0: number, z0: number, x1: number, z1: number, fill: string) => {
      const [a, b] = toMap(ox + x0, oz + z0);
      const [c, d] = toMap(ox + x1, oz + z1);
      ctx.fillStyle = fill;
      ctx.fillRect(a, b, c - a, d - b);
      ctx.strokeStyle = '#00458c';
      ctx.lineWidth = 1;
      ctx.strokeRect(a + 0.5, b + 0.5, c - a - 1, d - b - 1);
    };
    rect(0, -HALL, LEN, HALL, '#ffffff');
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const r of this.rooms) {
      if (r.side === 0) continue;
      const z0 = r.side < 0 ? -HALL - DEPTH : HALL;
      rect(r.x0, z0, r.x1, z0 + DEPTH, '#cfe6f5');
      const [mx, my] = toMap(ox + (r.x0 + r.x1) / 2, oz + z0 + DEPTH / 2);
      ctx.fillStyle = '#00458c';
      ctx.font = '700 9px "Barlow Semi Condensed", "Barlow", sans-serif';
      ctx.fillText(r.room.replace('MAC ', ''), mx, my);
    }
    // The way out
    const [ex, ez] = toMap(ox, oz);
    ctx.fillStyle = '#1f7a3a';
    ctx.fillRect(ex - 1, ez - 5, 4, 10);
  }
}
