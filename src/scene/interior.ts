import * as THREE from 'three';
import type { Vec2 } from '../types';
import type { MoveSpace } from '../gameplay/player';
import type { IndoorPlan } from '../ui/hud';
import type { FloorSpec, InteriorSpec, RoomKind, RoomSpec } from '../data/interiors';
import { Kit } from './lowpoly';

/**
 * One floor of a building you can enter, built when you walk in and thrown away when you leave.
 *
 * The rooms are real (data/interiors.ts); the arrangement is not. Every floor is laid out the same way: a landing
 * with the door and the stairs at the west end, a corridor with a room on either side of it, then the big halls one
 * after another. That way every room can be reached, and nothing pretends to be the real plan.
 */

/** Far from every campus, so nothing outdoors can overlap it. */
export const INTERIOR_ORIGIN: Vec2 = [3000, 3000];

const HALL = 1.7; // half the corridor's width
const WALL = 0.2;
const DOOR_H = 2.3;
/** Rooms at least this big take the whole width of the floor instead of one side of the corridor... */
const BIG = 270;
/** ...and so does a room that is at least this share of a small building: beside a corridor it would lose half its size. */
const BIG_SHARE = 0.28;

const HEIGHT: Partial<Record<RoomKind, number>> = {
  atrium: 7, auditorium: 7, chapel: 9, gym: 8.5, pool: 6.5, dining: 5, greenhouse: 6, dome: 6, court: 5.5, lobby: 3.8, gallery: 4, shop: 4.2,
};
export const FLOOR: Partial<Record<RoomKind, string>> = {
  lounge: '#9a8f86', library: '#8e8f7d', chapel: '#8b7f72', gym: '#c79a5f', court: '#cda56d', pool: '#c9d3d6', fitness: '#5d6266', studio: '#a9937a',
  kitchen: '#b9b4a8', dining: '#b3a995', cafe: '#a98f74', shop: '#8a8781', lab: '#b2b5b3', greenhouse: '#8f7d62', auditorium: '#6d6470', gallery: '#b7a78d',
  bedroom: '#b3a58d', dome: '#6b7076', class: '#a5a39a', office: '#9d9a94', study: '#98a09c', atrium: '#c1baa9', music: '#8a7668',
};
export const C = {
  wall: '#dcd6c8', low: '#b5ad9d', hall: '#a9a293', ceiling: '#cbc6ba', light: '#fffbe6', dark: '#3b4147', steel: '#8b949b', wood: '#c09a63',
  woodDark: '#80623d', white: '#f3f0e8', screen: '#6fd0ff', green: '#4f7f4a', leaf: '#6a9a50', red: '#b4473a', stage: '#6b4d33', water: '#4fb3cf', brick: '#8e4f3f',
};
const ACCENT = { olin: '#009bdf', babson: '#006644', wellesley: '#002776' } as const;

interface Box { minX: number; maxX: number; minZ: number; maxZ: number; y0: number; y1: number }

/** A room as placed: local metres, west (the way in) to east. */
export interface PlacedRoom {
  spec: RoomSpec;
  x0: number; x1: number; z0: number; z1: number;
  h: number;
  /** Stand here for the room's card */
  door: Vec2;
  /** -1 north of the corridor, 1 south, 0 across the whole floor */
  side: -1 | 0 | 1;
}

export type SpotAction = 'exit' | 'up' | 'down' | 'about';
export interface Spot { x: number; z: number; action: SpotAction }

export interface FloorLayout {
  landing: number;
  halfW: number;
  length: number;
  corridorEnd: number;
  rooms: PlacedRoom[];
  /** Rooms had to be drawn smaller than their listed size to fit the building (the room cards give both figures) */
  squeezed: boolean;
}

/** Pure layout, kept apart from the drawing so tests can check that every room is reachable. */
export function layOutFloor(floor: FloorSpec, footprint: number, aspect: number, stairs: boolean): FloorLayout {
  const cutoff = Math.min(BIG, footprint * BIG_SHARE);
  const sides = floor.rooms.filter((q) => q.area < cutoff);
  // A stage fills the far end of its room, so rooms with one go last: nothing can lie beyond them
  const staged = (q: RoomSpec) => (q.kind === 'auditorium' || q.kind === 'chapel' ? 1 : 0);
  const bigs = floor.rooms.filter((q) => q.area >= cutoff).sort((a, b) => staged(a) - staged(b));
  // Floor width: from the building's own proportions, within what a corridor with rooms on both sides can use
  const largest = Math.max(0, ...floor.rooms.map((q) => q.area));
  const want = largest >= 900 ? 31 : Math.sqrt(footprint / Math.max(1, aspect));
  const halfW = Math.max(HALL + 5, Math.min(HALL + 13.8, want / 2));
  const depth = halfW - HALL;
  const maxLen = Math.max(24, Math.min(200, footprint / (halfW * 2)));
  // The stairs need 8 m of landing; a building on one floor only needs room to come in
  const landing = stairs ? 8 : 4.5;
  const need = { n: 0, s: 0 };
  const widths = sides.map((q) => Math.max(3.6, q.area / depth));
  const bigLen = bigs.map((q) => Math.max(8, q.area / (halfW * 2)));
  const put: { q: RoomSpec; w: number; side: -1 | 1 }[] = [];
  sides.forEach((q, i) => {
    const side = need.n <= need.s ? -1 : 1;
    need[side < 0 ? 'n' : 's'] += widths[i];
    put.push({ q, w: widths[i], side });
  });
  const total = Math.max(need.n, need.s) + bigLen.reduce((a, b) => a + b, 0) + landing;
  const k = Math.min(1, Math.max(0.35, (maxLen - landing) / Math.max(1, total - landing)));
  const at = { n: landing, s: landing };
  const rooms: PlacedRoom[] = [];
  let corridorEnd = landing;
  for (const { q, w, side } of put) {
    const key = side < 0 ? 'n' : 's';
    const x0 = at[key];
    const x1 = x0 + Math.max(3.6, w * k);
    at[key] = x1;
    corridorEnd = Math.max(corridorEnd, x1);
    const dx = x0 + Math.min(1.8, (x1 - x0) / 2);
    rooms.push({ spec: q, x0, x1, z0: side < 0 ? -halfW : HALL, z1: side < 0 ? -HALL : halfW, h: Math.min(HEIGHT[q.kind] ?? 3.2, q.area < 120 ? 4.2 : 9), door: [dx, side * (HALL - 0.7)], side });
  }
  let x = corridorEnd;
  bigs.forEach((q, i) => {
    const x1 = x + Math.max(8, bigLen[i] * k);
    rooms.push({ spec: q, x0: x, x1, z0: -halfW, z1: halfW, h: HEIGHT[q.kind] ?? 4.5, door: [x - 1, 0], side: 0 });
    x = x1;
  });
  return { landing, halfW, length: x, corridorEnd, rooms, squeezed: k < 0.98 };
}

export class InteriorFloor {
  public readonly group = new THREE.Group();
  public readonly space: MoveSpace;
  public readonly plan: IndoorPlan;
  public readonly layout: FloorLayout;
  /** Local coordinates */
  public readonly spots: Spot[] = [];
  private readonly solids: Box[] = [];
  private readonly cells = new Map<number, Box[]>();
  private readonly cam: Box[] = [];
  private readonly k = new Kit(true);
  private readonly glass = new Kit(true);
  private readonly glow = new Kit(false);
  private readonly accent: string;
  private readonly signs: { title: string; sub: string; x: number; y: number; z: number; w: number; axis: 'x' | 'z'; face: number; tone: string }[] = [];

  constructor(public readonly spec: InteriorSpec, public readonly index: number, footprint: number, aspect: number) {
    const [ox, oz] = INTERIOR_ORIGIN;
    const floor = spec.floors[index];
    this.accent = ACCENT[spec.campus];
    this.layout = layOutFloor(floor, footprint, aspect, spec.floors.length > 1);
    this.group.position.set(ox, 0, oz);
    this.build();
    for (const s of this.solids) {
      for (let i = Math.floor((s.minX - 1) / 6); i <= Math.floor((s.maxX + 1) / 6); i++)
        for (let j = Math.floor((s.minZ - 1) / 6); j <= Math.floor((s.maxZ + 1) / 6); j++) {
          const key = i * 1000 + j;
          const list = this.cells.get(key);
          if (list) list.push(s);
          else this.cells.set(key, [s]);
        }
    }

    this.group.add(this.k.mesh());
    if (!this.glass.empty) this.group.add(new THREE.Mesh(this.glass.geometry(), new THREE.MeshBasicMaterial({ color: '#bfe3f2', transparent: true, opacity: 0.26, depthWrite: false, side: THREE.DoubleSide })));
    this.group.add(new THREE.Mesh(this.glow.geometry(), new THREE.MeshBasicMaterial({ vertexColors: true })));
    this.group.add(this.buildSigns());

    this.space = {
      maxCamDistance: 5,
      floorY: () => 0,
      resolve: (x, z, r) => {
        const p = this.resolveLocal(x - ox, z - oz, r);
        return { x: p.x + ox, z: p.z + oz, collided: p.collided };
      },
      clampCamera: (pivot, cam) => this.clampCamera(pivot, cam, ox, oz),
    };
    const { length, halfW } = this.layout;
    this.plan = {
      title: `${floor.label} (sketch)`,
      floor: floor.label.toLowerCase(),
      minX: ox - 1, maxX: ox + length + 1, minZ: oz - halfW - 1, maxZ: oz + halfW + 1,
      draw: (ctx, toMap) => this.drawPlan(ctx, toMap, ox, oz),
    };
  }

  /** Where you arrive: inside the door, or at the stairs you just used. World coordinates. */
  arrival(from: 'door' | 'up' | 'down'): { x: number; z: number; yaw: number } {
    const [ox, oz] = INTERIOR_ORIGIN;
    const spot = from === 'door' ? null : this.spots.find((s) => s.action === (from === 'up' ? 'down' : 'up'));
    return { x: ox + (spot ? spot.x + 0.9 : 2.2), z: oz + (spot ? spot.z * 0.8 : 0), yaw: -Math.PI / 2 };
  }

  roomAt(x: number, z: number): PlacedRoom | null {
    const lx = x - INTERIOR_ORIGIN[0], lz = z - INTERIOR_ORIGIN[1];
    return this.layout.rooms.find((r) => lx >= r.x0 && lx < r.x1 && lz >= r.z0 && lz < r.z1) ?? null;
  }

  dispose() {
    this.group.removeFromParent();
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.geometry.dispose();
      const mat = m.material as THREE.MeshBasicMaterial;
      mat.map?.dispose();
      mat.dispose();
    });
  }

  // ---------------------------------------------------------------- shell

  private solid(minX: number, maxX: number, minZ: number, maxZ: number, y1: number) {
    const b = { minX, maxX, minZ, maxZ, y0: 0, y1 };
    this.solids.push(b);
    if (y1 > 1.9) this.cam.push(b);
  }

  private wall(x0: number, x1: number, z0: number, z1: number, h: number, color = C.wall) {
    if (x1 - x0 < 0.01 || z1 - z0 < 0.01) return;
    this.k.block((x0 + x1) / 2, 0, (z0 + z1) / 2, x1 - x0, 0.9, z1 - z0, C.low);
    this.k.block((x0 + x1) / 2, 0.9, (z0 + z1) / 2, x1 - x0, h - 0.9, z1 - z0, color);
    this.solid(x0, x1, z0, z1, h);
  }

  /** The wall above an opening. */
  private lintel(x0: number, x1: number, z0: number, z1: number, y0: number, h: number) {
    if (h - y0 < 0.02) return;
    this.k.block((x0 + x1) / 2, y0, (z0 + z1) / 2, x1 - x0, h - y0, z1 - z0, C.wall);
    this.cam.push({ minX: x0, maxX: x1, minZ: z0, maxZ: z1, y0, y1: h });
  }

  private floorAndCeiling(x0: number, x1: number, z0: number, z1: number, h: number, color: string) {
    this.k.quad([x0, 0, z1], [x1, 0, z1], [x1, 0, z0], [x0, 0, z0], color);
    this.k.quad([x0, h, z0], [x1, h, z0], [x1, h, z1], [x0, h, z1], C.ceiling);
    const nx = Math.max(1, Math.round((x1 - x0) / 6)), nz = Math.max(1, Math.round((z1 - z0) / 6));
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++)
      this.glow.box(x0 + ((i + 0.5) / nx) * (x1 - x0), h - 0.03, z0 + ((j + 0.5) / nz) * (z1 - z0), Math.min(1.8, (x1 - x0) * 0.5), 0.04, 0.5, C.light);
  }

  private build() {
    const { landing, halfW, corridorEnd, rooms, length } = this.layout;
    const spec = this.spec;
    const isEntry = this.index === spec.entry;
    const sides = rooms.filter((r) => r.side !== 0);
    const bigs = rooms.filter((r) => r.side === 0);
    const lh = isEntry ? 4 : 3.4;
    const first = bigs[0];

    // Landing: the whole width of the floor
    this.floorAndCeiling(0, landing, -halfW, halfW, lh, C.hall);
    this.wall(0, landing, -halfW - WALL, -halfW, lh);
    this.wall(0, landing, halfW, halfW + WALL, lh);
    if (isEntry) {
      this.wall(-WALL, 0, -halfW, -1.3, lh);
      this.wall(-WALL, 0, 1.3, halfW, lh);
      this.lintel(-WALL, 0, -1.3, 1.3, DOOR_H, lh);
      this.k.block(-0.08, 0, 0, 0.06, DOOR_H, 2.6, this.accent);
      this.glow.box(-0.02, 1.25, -0.66, 0.04, 1.7, 0.95, '#d5ecf6');
      this.glow.box(-0.02, 1.25, 0.66, 0.04, 1.7, 0.95, '#d5ecf6');
      this.solid(-WALL, 0, -1.3, 1.3, lh);
      this.spots.push({ x: 1, z: 0, action: 'exit' });
      this.signs.push({ title: 'EXIT', sub: 'Back outside', x: 0.02, y: DOOR_H + 0.3, z: 0, w: 1.5, axis: 'x', face: 1, tone: '#1f7a3a' });
    } else {
      this.wall(-WALL, 0, -halfW, halfW, lh);
    }
    this.buildStairs(lh);

    // Welcome board on the landing's far wall
    const wallX = corridorEnd > landing || first ? landing : length;
    this.spots.push({ x: wallX - 1.1, z: HALL + 2.2, action: 'about' });
    this.signs.push({ title: spec.name, sub: spec.floors[this.index].label, x: wallX - WALL / 2 - 0.02, y: 2, z: HALL + 2.4, w: 2.8, axis: 'x', face: -1, tone: this.accent });

    // Landing's east wall, open onto the corridor
    if (corridorEnd > landing) {
      const h = Math.max(lh, 4.2);
      this.wall(landing - WALL / 2, landing + WALL / 2, -halfW, -HALL, h);
      this.wall(landing - WALL / 2, landing + WALL / 2, HALL, halfW, h);
      this.lintel(landing - WALL / 2, landing + WALL / 2, -HALL, HALL, 2.9, h);
      this.floorAndCeiling(landing, corridorEnd, -HALL, HALL, 3.2, C.hall);
      this.k.block((landing + corridorEnd) / 2, 0, 0, corridorEnd - landing, 0.01, 0.14, this.accent);
    }

    for (const r of sides) this.buildSideRoom(r);
    // Where one side of the corridor is shorter, the rest of it is a plain wall: there is nothing we know about behind it
    for (const side of [-1, 1] as const) {
      const row = sides.filter((r) => r.side === side);
      const end = row.length ? Math.max(...row.map((r) => r.x1)) : landing;
      if (end < corridorEnd - 0.05) {
        this.wall(end, corridorEnd, side < 0 ? -HALL - WALL / 2 : HALL - WALL / 2, side < 0 ? -HALL + WALL / 2 : HALL + WALL / 2, 3.2);
        if (row.length) this.wall(end - WALL / 2, end + WALL / 2, side < 0 ? -halfW : HALL, side < 0 ? -HALL : halfW, 4.2);
      }
    }

    bigs.forEach((r, i) => {
      const before = i === 0 ? (corridorEnd > landing ? 3.2 : lh) : bigs[i - 1].h;
      this.crossWall(r.x0, Math.max(before, r.h), halfW);
      this.floorAndCeiling(r.x0, r.x1, -halfW, halfW, r.h, FLOOR[r.spec.kind] ?? C.hall);
      this.wall(r.x0, r.x1, -halfW - WALL, -halfW, r.h, r.spec.name === 'Focus atrium' ? C.brick : C.wall);
      this.wall(r.x0, r.x1, halfW, halfW + WALL, r.h);
      this.doorSign(r, r.x0 - WALL / 2 - 0.02, HALL > 1.4 ? 0 : 0);
      this.furnish(r, i < bigs.length - 1);
    });
    // The far end. Without a hall there, the corridor just stops, and says why.
    if (bigs.length) this.wall(length, length + WALL, -halfW, halfW, bigs[bigs.length - 1].h);
    else if (corridorEnd > landing) {
      this.wall(corridorEnd, corridorEnd + WALL, -HALL, HALL, 3.2);
      this.signs.push({ title: 'End of what is known', sub: 'The rest of this floor is not described', x: corridorEnd - 0.02, y: 1.7, z: 0, w: 2.6, axis: 'x', face: -1, tone: '#5b6066' });
    } else this.wall(landing, landing + WALL, -halfW, halfW, lh);
  }

  /** A wall across the whole floor with a double doorway in the middle. */
  private crossWall(x: number, h: number, halfW: number) {
    const a = x - WALL / 2, b = x + WALL / 2;
    this.wall(a, b, -halfW, -1.3, h);
    this.wall(a, b, 1.3, halfW, h);
    this.lintel(a, b, -1.3, 1.3, DOOR_H, h);
    for (const z of [-1.26, 1.26]) this.k.block(x, 0, z, WALL + 0.06, DOOR_H, 0.08, this.accent);
    this.k.block(x, DOOR_H - 0.08, 0, WALL + 0.06, 0.08, 2.6, this.accent);
  }

  private doorSign(r: PlacedRoom, x: number, z: number) {
    const sub = r.spec.floorUnknown ? `${EVIDENCE_LABEL[r.spec.ev]} · floor not confirmed` : `${EVIDENCE_LABEL[r.spec.ev]} · position is a sketch`;
    if (r.side === 0) this.signs.push({ title: r.spec.name, sub, x, y: DOOR_H + 0.3, z, w: 2.4, axis: 'x', face: -1, tone: this.accent });
    else this.signs.push({ title: r.spec.name, sub, x: r.door[0], y: DOOR_H + 0.27, z: r.side * (HALL - WALL / 2 - 0.02), w: Math.min(2.2, r.x1 - r.x0 - 0.3), axis: 'z', face: -r.side, tone: this.accent });
  }

  private buildSideRoom(r: PlacedRoom) {
    const { halfW } = this.layout;
    this.floorAndCeiling(r.x0, r.x1, r.z0, r.z1, r.h, FLOOR[r.spec.kind] ?? C.hall);
    const outer = r.side < 0 ? [-halfW - WALL, -halfW] : [halfW, halfW + WALL];
    this.wall(r.x0, r.x1, outer[0], outer[1], r.h);
    // Daylight on the outer wall. Real window positions are unknown, so it is a plain bright band.
    if (!['dome', 'music', 'lab', 'laundry', 'service', 'court'].includes(r.spec.kind) && r.x1 - r.x0 > 3)
      this.glow.box((r.x0 + r.x1) / 2, 1.75, r.side * (halfW - 0.02), (r.x1 - r.x0) * 0.6, 1.3, 0.04, '#cfe7f2');
    for (const x of [r.x0, r.x1]) if (x > this.layout.landing + 0.1) this.wall(x - WALL / 2, x + WALL / 2, r.z0, r.z1, Math.max(r.h, 4.2));

    const h = Math.max(3.2, r.h);
    const z0 = r.side * HALL - WALL / 2, z1 = z0 + WALL;
    const dA = r.door[0] - 0.8, dB = r.door[0] + 0.8;
    this.wall(r.x0, dA, z0, z1, h);
    this.lintel(dA, dB, z0, z1, DOOR_H, h);
    for (const x of [dA + 0.04, dB - 0.04]) this.k.block(x, 0, (z0 + z1) / 2, 0.08, DOOR_H, WALL + 0.06, this.accent);
    this.k.block(r.door[0], DOOR_H - 0.08, (z0 + z1) / 2, 1.6, 0.08, WALL + 0.06, this.accent);
    const wA = dB + 0.6, wB = r.x1 - 0.6;
    const seeIn = !['bedroom', 'laundry', 'service', 'dome', 'office'].includes(r.spec.kind) && wB - wA > 1.2;
    if (seeIn) {
      this.wall(dB, wA, z0, z1, h);
      this.wall(wB, r.x1, z0, z1, h);
      this.k.block((wA + wB) / 2, 0, (z0 + z1) / 2, wB - wA, 0.9, WALL, C.low);
      this.solids.push({ minX: wA, maxX: wB, minZ: z0, maxZ: z1, y0: 0, y1: 0.9 });
      this.cam.push({ minX: wA, maxX: wB, minZ: z0, maxZ: z1, y0: 0, y1: 0.9 });
      this.lintel(wA, wB, z0, z1, 2.4, h);
      this.glass.box((wA + wB) / 2, 1.65, (z0 + z1) / 2, wB - wA, 1.5, 0.03, '#ffffff');
    } else this.wall(dB, r.x1, z0, z1, h);
    this.doorSign(r, 0, 0);
    this.furnish(r, false);
  }

  /** Stairs up on the north side of the landing, down on the south. */
  private buildStairs(lh: number) {
    const { halfW } = this.layout;
    const n = this.spec.floors.length;
    const flight = (up: boolean) => {
      const s = up ? -1 : 1;
      const zc = s * (halfW - 1.5);
      const steps = 9;
      for (let i = 0; i < steps; i++) {
        const y = up ? (i + 1) * 0.3 : 0.02;
        this.k.block(2.4 + i * 0.4, 0, zc, 0.4, up ? y : 0.02, 2, i % 2 ? '#8f8a7e' : '#a29c8f');
      }
      if (!up) this.k.quad([2.2, 0.025, zc + 1], [6, 0.025, zc + 1], [6, 0.025, zc - 1], [2.2, 0.025, zc - 1], '#4a4a48');
      this.k.block(4.1, 0, zc - s * 1.08, 3.9, 1, 0.06, C.steel);
      this.solid(2.1, 6.1, zc - 1.1, zc + 1.1, up ? lh : 1);
      this.spots.push({ x: 1.3, z: zc, action: up ? 'up' : 'down' });
      const to = this.spec.floors[this.index + (up ? 1 : -1)].label;
      this.signs.push({ title: up ? 'Stairs up' : 'Stairs down', sub: to, x: 4.1, y: 2.2, z: s * (halfW - 0.02), w: 2.2, axis: 'z', face: -s, tone: '#5b6066' });
    };
    if (this.index < n - 1) flight(true);
    if (this.index > 0) flight(false);
  }

  // ---------------------------------------------------------------- furniture

  private furnish(r: PlacedRoom, through: boolean) {
    furnishRoom(r, through, { k: this.k, glow: this.glow, accent: this.accent, solid: (x0, x1, z0, z1, h) => this.solid(x0, x1, z0, z1, h) });
  }

  // ---------------------------------------------------------------- signs, collisions, plan

  private buildSigns(): THREE.Mesh {
    const cw = 512, ch = 112, cols = 2;
    const rows = Math.ceil(this.signs.length / cols);
    const canvas = document.createElement('canvas');
    canvas.width = cw * cols;
    canvas.height = ch * rows;
    const g = canvas.getContext('2d')!;
    const pos: number[] = [], uv: number[] = [];
    this.signs.forEach((s, i) => {
      const x = (i % cols) * cw, y = Math.floor(i / cols) * ch;
      g.fillStyle = s.tone;
      g.fillRect(x, y, cw, ch);
      g.fillStyle = '#ffffff';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      let size = 48;
      do g.font = `700 ${size}px "Barlow Semi Condensed", "Barlow", sans-serif`;
      while (g.measureText(s.title).width > cw - 32 && (size -= 2) > 18);
      g.fillText(s.title, x + cw / 2, y + 42);
      g.font = '600 24px "Barlow", sans-serif';
      g.globalAlpha = 0.86;
      g.fillText(s.sub, x + cw / 2, y + 86, cw - 28);
      g.globalAlpha = 1;
      const h = (s.w * ch) / cw;
      const u0 = x / canvas.width, u1 = (x + cw) / canvas.width, v1 = 1 - y / canvas.height, v0 = 1 - (y + ch) / canvas.height;
      // Left to right as read from the side the plate faces
      const dx = s.axis === 'z' ? (s.face * s.w) / 2 : 0, dz = s.axis === 'x' ? (-s.face * s.w) / 2 : 0;
      const L = [s.x - dx, s.z - dz], R = [s.x + dx, s.z + dz];
      const y0 = s.y - h / 2, y1 = s.y + h / 2;
      pos.push(L[0], y0, L[1], R[0], y0, R[1], R[0], y1, R[1], L[0], y0, L[1], R[0], y1, R[1], L[0], y1, L[1]);
      uv.push(u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1);
    });
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    tex.userData.keepSize = true;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    return new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex }));
  }

  /** Push a circle out of walls and furniture (local metres). Public for tests. */
  resolveLocal(lx: number, lz: number, r: number): { x: number; z: number; collided: boolean } {
    let collided = false;
    for (let pass = 0; pass < 2; pass++) {
      for (const s of this.cells.get(Math.floor(lx / 6) * 1000 + Math.floor(lz / 6)) ?? []) {
        if (lx < s.minX - r || lx > s.maxX + r || lz < s.minZ - r || lz > s.maxZ + r) continue;
        const cx = Math.max(s.minX, Math.min(s.maxX, lx)), cz = Math.max(s.minZ, Math.min(s.maxZ, lz));
        const dx = lx - cx, dz = lz - cz;
        const d2 = dx * dx + dz * dz;
        if (d2 >= r * r) continue;
        collided = true;
        if (d2 > 1e-8) {
          const d = Math.sqrt(d2);
          lx = cx + (dx / d) * r;
          lz = cz + (dz / d) * r;
        } else {
          const out = [lx - s.minX, s.maxX - lx, lz - s.minZ, s.maxZ - lz];
          const m = Math.min(...out);
          if (m === out[0]) lx = s.minX - r;
          else if (m === out[1]) lx = s.maxX + r;
          else if (m === out[2]) lz = s.minZ - r;
          else lz = s.maxZ + r;
        }
      }
    }
    const { length, halfW } = this.layout;
    return { x: Math.max(r, Math.min(length - r, lx)), z: Math.max(-halfW + r, Math.min(halfW - r, lz)), collided };
  }

  private ceilingAt(lx: number, lz: number): number {
    if (lx < this.layout.landing) return this.index === this.spec.entry ? 4 : 3.4;
    return this.layout.rooms.find((r) => lx >= r.x0 && lx < r.x1 && lz >= r.z0 && lz < r.z1)?.h ?? 3.2;
  }

  private clampCamera(pivot: THREE.Vector3, cam: THREE.Vector3, ox: number, oz: number) {
    cam.y = Math.max(0.5, Math.min(this.ceilingAt(pivot.x - ox, pivot.z - oz) - 0.35, cam.y));
    const dx = cam.x - pivot.x, dy = cam.y - pivot.y, dz = cam.z - pivot.z;
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy, dz) / 0.14));
    const { length, halfW } = this.layout;
    const near = this.cam.filter((s) => s.maxX > pivot.x - ox - 7 && s.minX < pivot.x - ox + 7 && s.maxZ > pivot.z - oz - 7 && s.minZ < pivot.z - oz + 7);
    let ok = 0;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const lx = pivot.x + dx * t - ox, ly = pivot.y + dy * t, lz = pivot.z + dz * t - oz;
      if (lx < 0.25 || lx > length - 0.25 || Math.abs(lz) > halfW - 0.25 || ly > this.ceilingAt(lx, lz) - 0.2) break;
      if (near.some((s) => lx > s.minX - 0.2 && lx < s.maxX + 0.2 && lz > s.minZ - 0.2 && lz < s.maxZ + 0.2 && ly > s.y0 - 0.2 && ly < s.y1 + 0.2)) break;
      ok = t;
    }
    cam.set(pivot.x + dx * ok, pivot.y + dy * ok, pivot.z + dz * ok);
  }

  private drawPlan(ctx: CanvasRenderingContext2D, toMap: (x: number, z: number) => [number, number], ox: number, oz: number) {
    const { landing, halfW, corridorEnd, rooms } = this.layout;
    const rect = (x0: number, z0: number, x1: number, z1: number, fill: string) => {
      const [a, b] = toMap(ox + x0, oz + z0);
      const [c, d] = toMap(ox + x1, oz + z1);
      ctx.fillStyle = fill;
      ctx.fillRect(a, b, c - a, d - b);
      ctx.strokeStyle = '#00458c';
      ctx.lineWidth = 1;
      ctx.strokeRect(a + 0.5, b + 0.5, c - a - 1, d - b - 1);
    };
    rect(0, -halfW, landing, halfW, '#ffffff');
    if (corridorEnd > landing) rect(landing, -HALL, corridorEnd, HALL, '#ffffff');
    const TINT = { documented: '#cfe6f5', reported: '#fbe6c4', inferred: '#e6e2da', unverified: '#f3cfc6' };
    for (const r of rooms) rect(r.x0, r.z0, r.x1, r.z1, TINT[r.spec.ev]);
    const [ex, ez] = toMap(ox, oz);
    if (this.index === this.spec.entry) {
      ctx.fillStyle = '#1f7a3a';
      ctx.fillRect(ex - 1, ez - 5, 4, 10);
    }
  }
}

/** Floor area as drawn, m² */
export function drawnArea(r: PlacedRoom): number {
  return (r.x1 - r.x0) * (r.z1 - r.z0);
}

export const EVIDENCE_LABEL = { documented: 'Documented room', reported: 'Reported room', inferred: 'Inferred room', unverified: 'Unverified room' } as const;

/** What furnishRoom draws with. The kit may carry a frame of its own (Kit.place), so a room can stand at any angle. */
export interface FurnishTools {
  k: Kit;
  glow: Kit;
  accent: string;
  solid(x0: number, x1: number, z0: number, z1: number, h: number): void;
  seat?(x: number, z: number, yaw: number): void;
  look?: RoomLook;
}

/** Colours read off photographs of a real room, in place of the stock ones. */
export interface RoomLook { chairs?: string[]; sofa?: string; counter?: string; machine?: string; table?: string; books?: string[]; frames?: string }

/** Furniture stands on a grid inside the room, never in the doorway or in the aisle to the next hall. */
export function furnishRoom(r: PlacedRoom, through: boolean, tools: FurnishTools) {
  const { k, glow, accent, solid } = tools;
  const look = tools.look ?? {};
  let chairNo = 0;
  const big = r.side === 0;
  // Room frame: u runs away from the door, v across. Everything below is written once in that frame.
  const D = big ? r.x1 - r.x0 : r.z1 - r.z0;
  const W = big ? r.z1 - r.z0 : r.x1 - r.x0;
  const cu = (u: number, v: number): Vec2 => (big ? [r.x0 + u, v] : [(r.x0 + r.x1) / 2 + v, r.side < 0 ? r.z1 - u : r.z0 + u]);
  const doorV = big ? 0 : r.door[0] - (r.x0 + r.x1) / 2;
  const free = (u: number, v: number, du: number, dv: number) => {
    if (u - du / 2 < 0.35 || u + du / 2 > D - 0.25 || Math.abs(v) + dv / 2 > W / 2 - 0.3) return false;
    if (u - du / 2 < 2 && Math.abs(v - doorV) < dv / 2 + 1.3) return false;
    return !(through && Math.abs(v) < dv / 2 + 1.3);
  };
  const b = (u: number, y: number, v: number, du: number, h: number, dv: number, color: string, kit: Kit = k) => {
    const [x, z] = cu(u, v);
    kit.block(x, y, z, big ? du : dv, h, big ? dv : du, color);
  };
  const block = (u: number, v: number, du: number, dv: number, h: number) => {
    const [x, z] = cu(u, v);
    const w = (big ? du : dv) / 2, d = (big ? dv : du) / 2;
    solid(x - w, x + w, z - d, z + d, h);
  };
  /** Somewhere a person could sit, looking along +u or -u */
  const seat = (u: number, v: number, face: number) => {
    const [x, z] = cu(u, v);
    const [x2, z2] = cu(u + face, v);
    tools.seat?.(x, z, Math.atan2(-(x2 - x), -(z2 - z)));
  };
  const put = (u: number, v: number, du: number, dv: number, h: number, draw: () => void) => {
    if (!free(u, v, du, dv)) return false;
    block(u, v, du, dv, h);
    draw();
    return true;
  };
  const grid = (u0: number, u1: number, su: number, sv: number, cb: (u: number, v: number, i: number) => void) => {
    const nu = Math.max(0, Math.floor((u1 - u0) / su)), nv = Math.max(1, Math.floor((W - 1) / sv));
    let i = 0;
    for (let a = 0; a < nu; a++) for (let c = 0; c < nv; c++) cb(u0 + (a + 0.5) * su, (c - (nv - 1) / 2) * sv, i++);
  };
  const table = (u: number, v: number, du: number, dv: number, color = look.table ?? C.wood, chairs = true) =>
    put(u, v, du + (chairs ? 0.9 : 0), dv, 0.8, () => {
      b(u, 0.72, v, du, 0.05, dv, color);
      b(u, 0, v, 0.12, 0.72, dv * 0.6, C.dark);
      if (chairs) for (const s of [-1, 1]) for (let c = -1; c <= 1; c += 2) {
        b(u + s * (du / 2 + 0.22), 0, v + (c * dv) / 4, 0.38, 0.45, 0.4, look.chairs ? look.chairs[chairNo % look.chairs.length] : accent);
        if (look.chairs) b(u + s * (du / 2 + 0.4), 0.45, v + (c * dv) / 4, 0.05, 0.38, 0.4, look.chairs[chairNo++ % look.chairs.length]);
        seat(u + s * (du / 2 + 0.22), v + (c * dv) / 4, -s);
      }
    });
  const sofa = (u: number, v: number, face: 1 | -1) =>
    put(u, v, 0.9, 2, 0.8, () => {
      b(u, 0, v, 0.9, 0.42, 2, look.sofa ?? '#5e7487');
      b(u - face * 0.36, 0.42, v, 0.18, 0.4, 2, look.sofa ?? '#4d6274');
      seat(u, v - 0.5, face);
      seat(u, v + 0.5, face);
    });
  const shelf = (u: number, v: number, dv: number) =>
    put(u, v, 0.6, dv, 1.8, () => {
      b(u, 0, v, 0.5, 1.8, dv, look.frames ?? C.woodDark);
      for (let y = 0; y < 4; y++) b(u, 0.14 + y * 0.42, v, 0.56, 0.28, dv - 0.12, (look.books ?? ['#8a4b3f', '#4f6b7d', '#7d7146', '#5f5a72'])[(y + Math.round(v)) & 3]);
    });
  const plant = (u: number, v: number, s = 1) =>
    put(u, v, 0.6 * s, 0.6 * s, 1.2, () => {
      const [x, z] = cu(u, v);
      k.post(x, 0, z, 0.24 * s, 0.4 * s, '#8c6a4f');
      k.tube([x, 0.35 * s, z], [x, 1.7 * s, z], 0.5 * s, 0.1 * s, 6, C.leaf);
    });
  const counter = (u: number, v: number, dv: number, color = C.woodDark) =>
    put(u, v, 0.7, dv, 1.05, () => {
      b(u, 0, v, 0.6, 1, dv, color);
      b(u, 1, v, 0.75, 0.05, dv + 0.1, C.white);
    });
  /** Screen or board on the far wall */
  const board = (w = 3, color = C.white) => b(D - 0.1, 1, 0, 0.05, 1.4, Math.min(w, W - 1), color, color === C.screen ? glow : k);

  switch (r.spec.kind) {
    case 'lobby':
      counter(D * 0.55, W * 0.18, Math.min(3, W * 0.4), accent);
      for (const s of [-1, 1]) plant(D - 0.8, s * (W / 2 - 0.8));
      sofa(D * 0.35, -W * 0.28, 1);
      break;
    case 'lounge':
      grid(1.4, D, 3.6, 3.4, (u, v, i) => {
        if (i % 4 === 3) table(u, v, 1, 1);
        else if (sofa(u - 0.9, v, 1)) put(u + 0.5, v, 0.6, 1, 0.4, () => b(u + 0.5, 0, v, 0.6, 0.38, 1, C.wood));
      });
      plant(D - 0.7, W / 2 - 0.7);
      break;
    case 'cafe':
      counter(D - 1.5, 0, Math.min(5, W - 2.4));
      b(D - 0.12, 1.9, 0, 0.06, 0.7, Math.min(4, W - 1), '#2f3336');
      grid(1.6, D - 2.6, 2.6, 2.2, (u, v) => table(u, v, 0.75, 0.75));
      break;
    case 'dining':
      grid(2, D - 1, 3.2, 3, (u, v) => table(u, v, 0.9, 1.9));
      break;
    case 'kitchen':
      counter(D - 0.7, 0, W - 1.6, look.counter ?? C.steel);
      grid(2.2, D - 1.8, 2.4, 3.4, (u, v) => counter(u, v, 2, C.steel));
      break;
    case 'library':
      grid(1.6, D - 0.6, 2.2, 3.6, (u, v, i) => (i % 3 === 1 ? table(u, v, 1, 1.8) : shelf(u, v, 2.6)));
      break;
    case 'study':
      grid(1.4, D - 0.4, 3.2, 3.4, (u, v) => table(u, v, 1.1, 2));
      board(2.4);
      break;
    case 'class':
      grid(2, D - 2.2, 2, 2.4, (u, v) => table(u, v, 0.6, 1.7));
      board(4);
      put(D - 1.3, W * 0.25, 0.6, 1, 1.1, () => b(D - 1.3, 0, W * 0.25, 0.5, 1.05, 0.8, C.wood));
      break;
    case 'office':
      grid(1.6, D - 0.4, 3, 3, (u, v) =>
        put(u, v, 1.5, 1.6, 0.8, () => {
          b(u, 0.7, v, 0.8, 0.05, 1.6, C.wood);
          b(u, 0, v, 0.6, 0.7, 1.4, C.low);
          b(u + 0.15, 0.78, v, 0.05, 0.34, 0.55, C.screen, glow);
          b(u - 0.6, 0, v, 0.42, 0.48, 0.45, accent);
          seat(u - 0.6, v, 1);
        }));
      break;
    case 'auditorium':
    case 'chapel': {
      const chapel = r.spec.kind === 'chapel';
      const stage = Math.min(4.5, D * 0.28);
      b(D - stage / 2, 0, 0, stage, 0.5, W - 2, C.stage);
      block(D - stage / 2, 0, stage, W - 2, 0.5);
      if (chapel) b(D - stage * 0.55, 0.5, 0, 0.7, 0.95, 1.8, C.white);
      else b(D - 0.15, 1.4, 0, 0.06, Math.min(3, r.h - 2), W * 0.5, C.white, glow);
      // Two blocks of seats either side of a middle aisle
      for (let u = 3; u < D - stage - 1.6; u += 1.25)
        for (const s of [-1, 1]) {
          const len = W / 2 - 2.6;
          if (len > 0.8) put(u, s * (1.2 + len / 2), 0.55, len, 0.95, () => {
            b(u, 0, s * (1.2 + len / 2), 0.5, 0.42, len, chapel ? C.woodDark : '#74404a');
            b(u - 0.22, 0.42, s * (1.2 + len / 2), 0.08, 0.5, len, chapel ? C.woodDark : '#74404a');
          });
        }
      if (chapel) for (let u = 3.5; u < D - 1; u += 3.6) for (const s of [-1, 1])
        b(u, 1.6, s * (W / 2 - 0.03), 1, Math.min(4, r.h - 3), 0.04, ['#5677b8', '#b85a4e', '#d0a545'][Math.round(u) % 3], glow);
      break;
    }
    case 'gym':
      for (const v of [-W * 0.42, W * 0.42]) b(D / 2, 0, v, D - 3, 0.012, 0.08, C.white);
      for (const u of [1.6, D / 2, D - 1.6]) b(u, 0, 0, 0.08, 0.012, W * 0.84, C.white);
      for (const u of [1, D - 1]) {
        if (through || u > 2) put(u, 3.2, 0.3, 0.3, 3, () => b(u, 0, 3.2, 0.2, 3.4, 0.2, C.dark));
        b(u, 2.9, 0, 0.06, 1.05, 1.8, C.white);
      }
      for (const s of [-1, 1]) put(D / 2, s * (W / 2 - 1.1), D * 0.5, 1.4, 1.2, () => {
        b(D / 2, 0, s * (W / 2 - 0.7), D * 0.5, 1.0, 0.6, C.low);
        b(D / 2, 0, s * (W / 2 - 1.3), D * 0.5, 0.5, 0.6, C.low);
      });
      break;
    case 'pool': {
      const du = D - 7, dv = W * 0.62;
      if (du > 3) {
        // Walk around it: the water is solid
        const v = through ? W / 2 - dv / 2 - 1.4 : 0;
        const [vv, vw] = through ? [W * 0.27, W * 0.38] : [v, dv];
        block(D / 2 + 0.6, vv, du, vw, 0.3);
        b(D / 2 + 0.6, 0, vv, du + 0.5, 0.06, vw + 0.5, C.white);
        b(D / 2 + 0.6, 0.05, vv, du, 0.03, vw, C.water, glow);
        for (let l = 1; l < 6; l++) b(D / 2 + 0.6, 0.08, vv - vw / 2 + (l * vw) / 6, du, 0.02, 0.08, C.red);
      }
      break;
    }
    case 'fitness':
      grid(1.8, D - 0.6, 2.6, 2, (u, v, i) =>
        put(u, v, 1.7, 0.8, 1.3, () => {
          b(u, 0, v, 1.6, 0.2, 0.7, C.dark);
          b(u + 0.65, 0.2, v, 0.1, 1.0, 0.6, C.steel);
          b(u + 0.6, 1.1, v, 0.06, 0.24, 0.4, i % 2 ? C.screen : C.light, glow);
        }));
      break;
    case 'court':
      for (const u of [D * 0.45, D * 0.62]) b(u, 0, 0, 0.06, 0.012, W - 1, C.red);
      b(D - 0.08, 0.45, 0, 0.05, 0.08, W - 1, C.red);
      b(D - 0.08, 2.6, 0, 0.05, 0.08, W - 1, C.red);
      break;
    case 'studio':
      b(D - 0.06, 0.4, 0, 0.04, 1.8, W - 1.4, '#b9cdd4', glow);
      grid(2, D - 1.6, 4, 4, (u, v) => table(u, v, 1.3, 2.4, C.wood, false));
      break;
    case 'lab':
      grid(1.8, D - 0.8, 2.6, 3.4, (u, v) =>
        put(u, v, 0.9, 2.6, 1, () => {
          b(u, 0, v, 0.8, 0.88, 2.5, C.low);
          b(u, 0.88, v, 0.9, 0.05, 2.6, C.dark);
          b(u, 0.93, v + 0.6, 0.3, 0.35, 0.4, C.white);
          b(u, 0.93, v - 0.6, 0.2, 0.3, 0.45, C.screen, glow);
        }));
      break;
    case 'shop':
      grid(1.8, D - 0.6, 3, 3.2, (u, v, i) =>
        i % 2
          ? table(u, v, 1, 2, C.wood, false)
          : put(u, v, 1.2, 1.2, 1.6, () => {
              b(u, 0, v, 1, 0.9, 1, look.machine ?? '#6f8a7b');
              b(u + 0.2, 0.9, v, 0.4, 0.7, 0.5, C.steel);
            }));
      break;
    case 'gallery':
      for (const s of [-1, 1]) for (let u = 2; u < D - 1; u += 3)
        b(u, 1.1, s * (W / 2 - 0.04), 1.4, 1.1, 0.05, ['#a45b48', '#4d6f8f', '#b89a4d', '#6c7f55'][Math.round(u) & 3]);
      grid(3, D - 1, 4.2, 4.6, (u, v) =>
        put(u, v, 0.7, 0.7, 1.2, () => {
          b(u, 0, v, 0.6, 1, 0.6, C.white);
          b(u, 1, v, 0.28, 0.5, 0.28, '#8a7a66');
        }));
      break;
    case 'store':
      counter(D * 0.4, -W * 0.3, Math.min(2.4, W * 0.35));
      grid(2.6, D - 0.6, 2.2, 3, (u, v) =>
        put(u, v, 0.6, 2, 1.3, () => {
          b(u, 0, v, 0.55, 1.3, 2, C.white);
          for (const y of [0.35, 0.8]) b(u, y, v, 0.6, 0.25, 1.9, y > 0.5 ? accent : '#c98f4a');
        }));
      break;
    case 'music':
      put(D * 0.6, 0, 1.5, 1.5, 1.1, () => {
        b(D * 0.6, 0.65, 0, 1.4, 0.32, 1.4, '#1f1d1c');
        b(D * 0.6, 0, 0, 0.2, 0.65, 1, '#1f1d1c');
      });
      for (const s of [-1, 1]) b(D / 2, 1, s * (W / 2 - 0.05), D * 0.5, 1.2, 0.08, '#7a5b4a');
      break;
    case 'bedroom':
      for (const s of [-1, 1]) {
        put(D - 1.35, s * (W / 2 - 0.9), 2, 1, 0.7, () => {
          b(D - 1.35, 0, s * (W / 2 - 0.9), 2, 0.45, 1, C.wood);
          b(D - 1.35, 0.45, s * (W / 2 - 0.9), 1.9, 0.18, 0.95, s < 0 ? '#5f7d96' : '#97635b');
        });
        put(D - 3.1, s * (W / 2 - 0.75), 1.2, 0.7, 0.8, () => {
          b(D - 3.1, 0.7, s * (W / 2 - 0.75), 1.2, 0.05, 0.65, C.wood);
          for (const e of [-0.56, 0.56]) b(D - 3.1 + e, 0, s * (W / 2 - 0.75), 0.05, 0.7, 0.6, C.wood);
        });
      }
      break;
    case 'laundry':
      for (let v = -W / 2 + 0.8; v < W / 2 - 0.6; v += 0.75)
        put(D - 0.6, v, 0.7, 0.68, 1.8, () => {
          b(D - 0.6, 0, v, 0.65, 0.9, 0.66, C.white);
          b(D - 0.6, 0.92, v, 0.65, 0.85, 0.66, '#dfe3e4');
          b(D - 0.95, 0.3, v, 0.03, 0.4, 0.4, C.dark);
        });
      break;
    case 'atrium':
      if (D > 14 && W > 14) for (let u = 4; u < D - 2; u += 7) for (const s of [-1, 1]) {
        put(u, s * W * 0.4, 0.5, 0.5, 9, () => b(u, 0, s * W * 0.4, 0.45, r.h, 0.45, C.white));
      }
      if (/Garden|Atrium/.test(r.spec.detail + r.spec.name) && r.spec.name === 'Sorenson Atrium') for (const v of [-2, 0, 2]) plant(D / 2, v, 1.7);
      if (/fireplace/i.test(r.spec.detail)) b(D - 0.2, 0, W * 0.25, 0.3, 1.8, 2.4, C.low), b(D - 0.36, 0.1, W * 0.25, 0.04, 0.8, 1.2, '#ff9b45', glow);
      if (r.spec.name === 'Bleacher stair') for (let i = 0; i < 5; i++) {
        put(D - 0.6 - i * 0.8, 0, 0.8, W - 3.4, 0.4 * (5 - i), () => b(D - 0.6 - i * 0.8, 0, 0, 0.8, 0.4 * (5 - i), W - 3.4, C.wood));
      } else grid(3, D - 1.5, 5, 5, (u, v) => sofa(u, v, 1));
      break;
    case 'greenhouse':
      grid(1.8, D - 0.6, 2.4, 2.6, (u, v, i) => {
        if (/Dry/.test(r.spec.name)) put(u, v, 0.7, 0.7, 1.4, () => {
          const [x, z] = cu(u, v);
          k.post(x, 0, z, 0.22, 0.8 + (i % 4) * 0.35, C.green, 7);
        });
        else plant(u, v, 1 + (i % 3) * 0.45);
      });
      break;
    case 'dome':
      put(D / 2 + 0.6, 0, 1.4, 1.4, 1.9, () => {
        const [x, z] = cu(D / 2 + 0.6, 0);
        k.post(x, 0, z, 0.4, 1.5, C.low, 8);
        k.tube([x - 1.1, 1.5, z - 0.4], [x + 1.4, 2.9, z + 0.5], 0.17, 0.22, 8, C.white);
      });
      break;
    case 'service':
      put(D - 1, 0, 1, W - 1.4, 1, () => b(D - 1, 0, 0, 0.9, 0.9, W - 1.6, C.low));
      break;
  }
}
