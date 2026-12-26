import * as THREE from 'three';
import type { Vec2 } from '../types';
import type { MoveSpace } from '../gameplay/player';
import type { InteriorSpec, RoomSpec } from '../data/interiors';
import { GAP, PLAN_ROOMS, UNKNOWN, type Flight, type OlinPlan } from '../data/olinPlans';
import { distToSegmentSq, pointInPolygon } from './geo';

/**
 * Works out the walls, doorways, stairs and collisions of Olin's buildings from data/olinPlans.ts, at their true place
 * and height. No drawing here (olinInterior.ts does that), so tests can walk every floor without a browser.
 */

/** What each landmark builder says about its own inside (`userData.inside`). */
export interface InsideInfo {
  /** Floor heights, bottom to top */
  floors: number[];
  /** Underside of the roof */
  top: number;
  outline: Vec2[];
  /** The floors below index `below` have another outline (an arcade, the glass drum) */
  low?: { below: number; outline: Vec2[] };
  /** The floors from index `from` up have another outline (set-back top floor) */
  high?: { from: number; outline: Vec2[] };
}

export const SLAB = 0.32;
const WALL = 0.12;
const DOOR_W = 1.3;
export const DOOR_H = 2.2;
/** Stairs: two lanes side by side. Storey after storey the flights alternate lane and direction, so each starts where the last ended. */
export const STAIR = { run: 6.6, lane: 1.45 };

export interface LaidRoom {
  spec: RoomSpec;
  poly: Vec2[];
  /** The largest box that fits: middle of the door side, the direction away from the door, width and depth */
  x: number; z: number; yaw: number; w: number; d: number;
  /** Where the door is, along the door side from its middle */
  doorV: number;
  door: Vec2;
  /** No walls of its own */
  open: boolean;
  level: number;
}
/** 'guard': the balusters round a stairwell. 'side': the flank of a flight, drawn with the flight */
export interface Seg { a: Vec2; b: Vec2; kind: 'wall' | 'glass' | 'rail' | 'shell' | 'guard' | 'side'; tone?: string }
interface Obb { x: number; z: number; cs: number; sn: number; x0: number; x1: number; z0: number; z1: number; h: number }
export interface LaidFloor {
  y: number;
  /** Clear height */
  h: number;
  outline: Vec2[];
  rooms: LaidRoom[];
  segs: Seg[];
  /** Doorways, for the wall above them */
  doorways: { a: Vec2; b: Vec2 }[];
  holes: Vec2[][];
  boxes: Obb[];
  /** Corridor centre lines, for people to walk along */
  walks: Vec2[][];
}

const CLOSED = new Set(['bedroom', 'service', 'laundry', 'music']);

export class OlinLayout implements MoveSpace {
  readonly floors: LaidFloor[] = [];
  readonly maxCamDistance = 4.2;
  /** The floor the player is on */
  level = 0;
  private readonly cells: Map<number, { segs: Seg[]; boxes: Obb[] }>[] = [];
  private last: Vec2 | null = null;

  constructor(readonly plan: OlinPlan, readonly spec: InteriorSpec, readonly info: InsideInfo) {
    plan.floors.forEach((_, i) => this.floors.push(this.layFloor(i)));
  }

  // ---------------------------------------------------------------- layout

  private layFloor(level: number): LaidFloor {
    const { info, plan } = this;
    const src = plan.floors[level];
    const outline = info.low && level < info.low.below ? info.low.outline : info.high && level >= info.high.from ? info.high.outline : info.outline;
    const y = info.floors[level];
    const above = info.floors[level + 1];
    const f: LaidFloor = { y, h: (above !== undefined && level + 1 < plan.floors.length ? above - SLAB : info.top) - y, outline, rooms: [], segs: [], doorways: [], holes: [], boxes: [], walks: [] };
    outline.forEach((a, i) => f.segs.push({ a, b: outline[(i + 1) % outline.length], kind: 'shell' }));

    for (const w of src.wings) {
      f.walks.push(w.line);
      const at = along(w.line);
      for (const side of [1, -1] as const) {
        const items = side > 0 ? w.left : w.right;
        if (!items) continue;
        const sideCap = w.depth ? w.depth[side > 0 ? 0 : 1] : 40;
        const edge = (s: number): { p: Vec2; n: Vec2 } => {
          const { p, d } = at(s);
          const n: Vec2 = [d[1] * side, -d[0] * side];
          return { p: [p[0] + n[0] * w.half, p[1] + n[1] * w.half], n };
        };
        let s = 0;
        let joined = false;
        for (const [name, width, kind, depth] of items) {
          const cap = depth ?? sideCap;
          const s0 = s, s1 = Math.min(at.total + 0.3, s + width);
          s = s1;
          if (name === GAP) {
            joined = false;
            continue;
          }
          if (s1 - s0 < 2) break;
          const A = edge(s0), B = edge(s1);
          const reach = (e: { p: Vec2; n: Vec2 }) => Math.min(cap, rayOut(e.p, e.n, outline));
          const da = reach(A), db = reach(B);
          const L = Math.hypot(B.p[0] - A.p[0], B.p[1] - A.p[1]);
          const t: Vec2 = [(B.p[0] - A.p[0]) / L, (B.p[1] - A.p[1]) / L];
          const u: Vec2 = [t[1] * side, -t[0] * side];
          const m: Vec2 = [(A.p[0] + B.p[0]) / 2, (A.p[1] + B.p[1]) / 2];
          const far = (e: { p: Vec2; n: Vec2 }, d: number): Vec2 => [e.p[0] + e.n[0] * d, e.p[1] + e.n[1] * d];
          const fa = far(A, da), fb = far(B, db);
          // Furniture stays in the box every part of the room contains
          let d = Math.min(cap, da, db);
          for (const k of [-0.4, 0, 0.4]) d = Math.min(d, rayOut([m[0] + t[0] * L * k, m[1] + t[1] * L * k], u, outline));
          if (d < 1.8) {
            joined = false;
            continue;
          }
          const v = (p: Vec2) => Math.abs((p[0] - m[0]) * t[0] + (p[1] - m[1]) * t[1]);
          const half = Math.min(L / 2, v(fa), v(fb));
          const yaw = Math.atan2(u[0], u[1]);
          const across: Vec2 = [Math.cos(yaw), -Math.sin(yaw)];
          const sg = Math.sign(across[0] * t[0] + across[1] * t[1]) || 1;
          const dt = Math.min(1.3, L / 2) - L / 2;
          const dp: Vec2 = [m[0] + t[0] * dt, m[1] + t[1] * dt];
          const spec = this.room(level, name, kind, ((L + 2 * half) / 2) * d);
          f.rooms.push({ spec, poly: [A.p, B.p, fb, fa], x: m[0], z: m[1], yaw, w: half * 2, d, doorV: dt * sg, door: [dp[0] - u[0] * 0.7, dp[1] - u[1] * 0.7], open: false, level });
          const on = (k: number): Vec2 => [m[0] + t[0] * k, m[1] + t[1] * k];
          const d0 = dt - DOOR_W / 2, d1 = dt + DOOR_W / 2;
          f.segs.push({ a: on(-L / 2), b: on(d0), kind: 'wall' });
          f.doorways.push({ a: on(d0), b: on(d1) });
          if (CLOSED.has(spec.kind) || L < 4) f.segs.push({ a: on(d1), b: on(L / 2), kind: 'wall' });
          else f.segs.push({ a: on(d1), b: on(d1 + 0.3), kind: 'wall' }, { a: on(d1 + 0.3), b: on(L / 2 - 0.3), kind: 'glass' }, { a: on(L / 2 - 0.3), b: on(L / 2), kind: 'wall' });
          if (!joined) f.segs.push({ a: A.p, b: fa, kind: 'wall' });
          f.segs.push({ a: B.p, b: fb, kind: 'wall' });
          if (cap < 40 && (da >= cap - 0.01 || db >= cap - 0.01)) f.segs.push({ a: fa, b: fb, kind: 'wall' });
          joined = true;
        }
      }
    }
    for (const q of src.halls) {
      const yaw = (q.yaw * Math.PI) / 180;
      const u: Vec2 = [Math.sin(yaw), Math.cos(yaw)], v: Vec2 = [Math.cos(yaw), -Math.sin(yaw)];
      const c = (a: number, b: number): Vec2 => [q.at[0] + u[0] * a + v[0] * b, q.at[1] + u[1] * a + v[1] * b];
      const [x, z] = c(-q.d / 2, 0);
      f.rooms.push({ spec: this.room(level, q.name, q.kind, q.w * q.d), poly: q.poly ?? [c(-q.d / 2, -q.w / 2), c(-q.d / 2, q.w / 2), c(q.d / 2, q.w / 2), c(q.d / 2, -q.w / 2)], x, z, yaw, w: q.w, d: q.d, doorV: 0, door: q.at, open: true, level });
    }

    for (const w of src.walls ?? []) w.line.slice(1).forEach((b, i) => f.segs.push({ a: w.line[i], b, kind: w.kind ?? 'wall', tone: w.tone }));
    for (const [a, b] of src.doorways ?? []) f.doorways.push({ a, b });
    if (src.hole) {
      f.holes.push(src.hole);
      src.hole.forEach((a, i) => f.segs.push({ a, b: src.hole![(i + 1) % src.hole!.length], kind: 'rail' }));
    }
    const n = plan.floors.length;
    if (plan.flights) {
      const up = plan.flights[level], down = plan.flights[level - 1];
      const run = (line: Vec2[], kind: Seg['kind']) => line.slice(1).forEach((b, i) => f.segs.push({ a: line[i], b, kind }));
      if (up) {
        const [l, r] = flightSides(up);
        run(l, 'side');
        run(r, 'side');
        run([l[l.length - 1], r[r.length - 1]], 'side');
      }
      if (down) {
        const [l, r] = flightSides(down);
        run(l, 'guard');
        run(r, 'guard');
        run([l[0], r[0]], 'guard');
        f.holes.push([...l, ...[...r].reverse()]);
      }
    } else if (plan.stair && n > 1) {
      const { run, lane } = STAIR;
      const R = run / 2;
      const p = (x: number, z: number) => this.stairWorld(x, z);
      const up = level < n - 1 ? laneOf(level) : 0, down = level > 0 ? laneOf(level - 1) : 0;
      f.segs.push({ a: p(0, -R), b: p(0, R), kind: 'rail' });
      for (const l of [up, down]) if (l) f.segs.push({ a: p(l * lane, -R), b: p(l * lane, R), kind: 'rail' });
      // The high end of the flight going up, and the low end of the well the other one comes up through
      if (up) f.segs.push({ a: p(0, -up * R), b: p(up * lane, -up * R), kind: 'rail' });
      if (down) {
        f.segs.push({ a: p(0, down * R), b: p(down * lane, down * R), kind: 'rail' });
        f.holes.push([p(0, -R), p(down * lane, -R), p(down * lane, R), p(0, R)]);
      }
    }
    return f;
  }

  private room(level: number, name: string, kind: RoomSpec['kind'] | undefined, area: number): RoomSpec {
    const floors = this.spec.floors;
    const known = floors[level]?.rooms.find((r) => r.name === name);
    if (known) return known;
    if (name === UNKNOWN) return { name: 'Not described in public', kind: 'service', area: Math.round(area), size: 'estimate', ev: 'inferred', src: '', detail: 'The building has space here, but no public source says what it is, so it is left bare.' };
    const p = PLAN_ROOMS[name];
    const src = this.plan.id === '42527206' ? 'owh' : this.plan.id === '42527207' ? 'oeh' : '';
    return { name, kind: p?.kind ?? kind ?? 'service', area: Math.round(area), size: 'estimate', ev: src ? 'documented' : 'inferred', src, detail: p?.detail ?? '' };
  }

  // ---------------------------------------------------------------- stairs

  stairWorld(x: number, z: number): Vec2 {
    const s = this.plan.stair!;
    const a = (s.yaw * Math.PI) / 180, cs = Math.cos(a), sn = Math.sin(a);
    return [s.at[0] + x * cs + z * sn, s.at[1] - x * sn + z * cs];
  }

  private stairLocal(x: number, z: number): Vec2 {
    const s = this.plan.stair!;
    const a = (s.yaw * Math.PI) / 180, cs = Math.cos(a), sn = Math.sin(a);
    const dx = x - s.at[0], dz = z - s.at[1];
    return [dx * cs - dz * sn, dx * sn + dz * cs];
  }

  /** Just before the bottom step of a flight, and just past its top one */
  stairEnds(flight: number): [Vec2, Vec2] {
    const own = this.plan.flights?.[flight];
    if (!own) {
      const l = laneOf(flight), R = STAIR.run / 2 + 0.7;
      return [this.stairWorld(l * 0.72, l * R), this.stairWorld(l * 0.72, -l * R)];
    }
    const past = (a: Vec2, b: Vec2): Vec2 => {
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      return [b[0] + ((b[0] - a[0]) / L) * 0.6, b[1] + ((b[1] - a[1]) / L) * 0.6];
    };
    const p = own.path;
    return [past(p[1], p[0]), past(p[p.length - 2], p[p.length - 1])];
  }

  /** Height underfoot. Halfway along a flight the player changes floors. */
  floorY(x: number, z: number): number {
    const f = this.floors;
    for (const i of this.plan.flights ? [this.level, this.level - 1] : []) {
      const own = this.plan.flights![i];
      const at = own && alongFlight(own, x, z);
      if (!at) continue;
      this.level = at.t > 0.5 ? i + 1 : i;
      return f[i].y + (f[i + 1].y - f[i].y) * at.t;
    }
    if (this.plan.stair && f.length > 1) {
      const [lx, lz] = this.stairLocal(x, z);
      if (Math.abs(lz) <= STAIR.run / 2 && Math.abs(lx) <= STAIR.lane) {
        const lane = lx < 0 ? -1 : 1;
        const flight = this.level < f.length - 1 && laneOf(this.level) === lane ? this.level : this.level > 0 && laneOf(this.level - 1) === lane ? this.level - 1 : -1;
        if (flight >= 0) {
          const t = Math.max(0, Math.min(1, 0.5 + (-lane * lz) / STAIR.run));
          this.level = t > 0.5 ? flight + 1 : flight;
          return f[flight].y + (f[flight + 1].y - f[flight].y) * t;
        }
      }
    }
    return f[this.level].y;
  }

  // ---------------------------------------------------------------- moving about

  addBox(level: number, r: LaidRoom, x0: number, x1: number, z0: number, z1: number, h: number) {
    this.floors[level].boxes.push({ x: r.x, z: r.z, cs: Math.cos(r.yaw), sn: Math.sin(r.yaw), x0, x1, z0, z1, h });
  }

  /** Call once every box is in. */
  index() {
    this.floors.forEach((f, i) => {
      const map = new Map<number, { segs: Seg[]; boxes: Obb[] }>();
      const add = (x0: number, x1: number, z0: number, z1: number, put: (c: { segs: Seg[]; boxes: Obb[] }) => void) => {
        for (let a = Math.floor((x0 - 1) / 4); a <= Math.floor((x1 + 1) / 4); a++)
          for (let b = Math.floor((z0 - 1) / 4); b <= Math.floor((z1 + 1) / 4); b++) {
            const k = a * 1000 + b;
            let c = map.get(k);
            if (!c) map.set(k, (c = { segs: [], boxes: [] }));
            put(c);
          }
      };
      for (const s of f.segs) add(Math.min(s.a[0], s.b[0]), Math.max(s.a[0], s.b[0]), Math.min(s.a[1], s.b[1]), Math.max(s.a[1], s.b[1]), (c) => c.segs.push(s));
      for (const o of f.boxes) {
        const pts = [[o.x0, o.z0], [o.x1, o.z0], [o.x0, o.z1], [o.x1, o.z1]].map(([a, b]) => [o.x + a * o.cs + b * o.sn, o.z - a * o.sn + b * o.cs]);
        add(Math.min(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[1])), (c) => c.boxes.push(o));
      }
      this.cells[i] = map;
    });
  }

  private near(level: number, x: number, z: number) {
    return this.cells[level].get(Math.floor(x / 4) * 1000 + Math.floor(z / 4));
  }

  /** Put the player on a floor (at a door). */
  arrive(level: number, x: number, z: number): Vec2 {
    this.level = level;
    this.last = null;
    const p = this.resolve(x, z, 0.38);
    this.last = [p.x, p.z];
    return this.last;
  }

  resolve(x: number, z: number, r: number): { x: number; z: number; collided: boolean } {
    let collided = false;
    for (let pass = 0; pass < 4; pass++) {
      const c = this.near(this.level, x, z);
      if (!c) break;
      let hit = false;
      for (const s of c.segs) {
        const [q, d] = nearest(x, z, s);
        const R = r + WALL / 2;
        if (d >= R) continue;
        hit = true;
        const k = d > 1e-5 ? R / d : 0;
        if (!k) continue;
        x = q[0] + (x - q[0]) * k;
        z = q[1] + (z - q[1]) * k;
      }
      for (const o of c.boxes) {
        const dx = x - o.x, dz = z - o.z;
        let lx = dx * o.cs - dz * o.sn, lz = dx * o.sn + dz * o.cs;
        const cx = Math.max(o.x0, Math.min(o.x1, lx)), cz = Math.max(o.z0, Math.min(o.z1, lz));
        const ex = lx - cx, ez = lz - cz;
        const d2 = ex * ex + ez * ez;
        if (d2 >= r * r) continue;
        hit = true;
        if (d2 > 1e-8) {
          const k = r / Math.sqrt(d2);
          lx = cx + ex * k;
          lz = cz + ez * k;
        } else {
          const out = [lx - o.x0, o.x1 - lx, lz - o.z0, o.z1 - lz];
          const m = Math.min(...out);
          if (m === out[0]) lx = o.x0 - r;
          else if (m === out[1]) lx = o.x1 + r;
          else if (m === out[2]) lz = o.z0 - r;
          else lz = o.z1 + r;
        }
        x = o.x + lx * o.cs + lz * o.sn;
        z = o.z - lx * o.sn + lz * o.cs;
      }
      if (!hit) break;
      collided = true;
    }
    // Squeezed into a corner or through a wall: stay where it was fine
    if (this.last && (!pointInPolygon(x, z, this.floors[this.level].outline) || this.crossed(this.last, [x, z]))) return { x: this.last[0], z: this.last[1], collided: true };
    this.last = [x, z];
    return { x, z, collided };
  }

  private crossed(a: Vec2, b: Vec2): boolean {
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-4) return false;
    return (this.near(this.level, b[0], b[1])?.segs ?? []).some((s) => cross(a, b, s.a, s.b) < 1);
  }

  clampCamera(pivot: THREE.Vector3, cam: THREE.Vector3) {
    const f = this.floors[this.level];
    // On the stairs the ceiling is the floor after next
    const ceiling = Math.max(f.y + f.h, pivot.y + 0.9) - 0.25;
    cam.y = Math.max(pivot.y - 1.1, Math.min(ceiling, cam.y));
    const dx = cam.x - pivot.x, dy = cam.y - pivot.y, dz = cam.z - pivot.z;
    let t = 1;
    const p: Vec2 = [pivot.x, pivot.z], q: Vec2 = [cam.x, cam.z];
    const L = Math.hypot(dx, dz) || 1;
    for (const s of f.segs) {
      if (s.kind === 'rail' || s.kind === 'guard' || s.kind === 'side') continue;
      const k = cross(p, [q[0] + (dx / L) * 0.3, q[1] + (dz / L) * 0.3], s.a, s.b) * (1 + 0.3 / L);
      if (k < 1 + 0.3 / L) t = Math.min(t, Math.max(0.05, k - 0.3 / L));
    }
    cam.set(pivot.x + dx * t, pivot.y + dy * t, pivot.z + dz * t);
  }

  roomAt(x: number, z: number, level = this.level): LaidRoom | null {
    const list = this.floors[level].rooms.filter((r) => pointInPolygon(x, z, r.poly));
    return list.find((r) => !r.open) ?? list[0] ?? null;
  }
}

/** The footprint draws the Academic Center's curved front as straight lines; its floor has to reach the curved glass. */
export function reachGlass(id: string, outline: Vec2[]): Vec2[] {
  if (id !== '42527176') return outline;
  return outline.map((p): Vec2 => {
    const dx = p[0] + 3.08, dz = p[1] + 0.88, r = Math.hypot(dx, dz);
    return r > 63.2 && r < 65.7 ? [p[0] - (dx / r) * 0.7, p[1] - (dz / r) * 0.7] : p;
  });
}

/** Both edges of a flight, bottom to top. */
export function flightSides({ path, width }: Flight): [Vec2[], Vec2[]] {
  const side = (s: number) => path.map((p, i): Vec2 => {
    const a = path[Math.max(0, i - 1)], b = path[Math.min(path.length - 1, i + 1)];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return [p[0] + ((b[1] - a[1]) / L) * s, p[1] - ((b[0] - a[0]) / L) * s];
  });
  return [side(width / 2), side(-width / 2)];
}

/** How far up a flight a point is (0..1), or null when it is not on it. */
function alongFlight({ path, width }: Flight, x: number, z: number): { t: number } | null {
  let total = 0, best = Infinity, at = 0;
  path.slice(1).forEach((b, i) => {
    const a = path[i], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz);
    const k = ((x - a[0]) * dx + (z - a[1]) * dz) / (L * L);
    const c = Math.max(0, Math.min(1, k));
    // Past either end is off the stairs; between two pieces of a curve the nearer one counts
    const off = (k < 0 && i === 0) || (k > 1 && i === path.length - 2);
    const d = off ? Infinity : Math.hypot(x - a[0] - dx * c, z - a[1] - dz * c);
    if (d < best) {
      best = d;
      at = total + L * c;
    }
    total += L;
  });
  return best <= width / 2 ? { t: at / total } : null;
}

/** Even flights climb in the left lane, odd ones in the right */
export const laneOf = (flight: number): -1 | 1 => (flight % 2 ? 1 : -1);

function nearest(x: number, z: number, s: Seg): [Vec2, number] {
  const dx = s.b[0] - s.a[0], dz = s.b[1] - s.a[1];
  const t = Math.max(0, Math.min(1, ((x - s.a[0]) * dx + (z - s.a[1]) * dz) / (dx * dx + dz * dz || 1)));
  return [[s.a[0] + dx * t, s.a[1] + dz * t], Math.sqrt(distToSegmentSq(x, z, s.a[0], s.a[1], s.b[0], s.b[1]))];
}

/** How far along p→q it meets a→b (0..1), or Infinity. */
function cross(p: Vec2, q: Vec2, a: Vec2, b: Vec2): number {
  const rx = q[0] - p[0], rz = q[1] - p[1], sx = b[0] - a[0], sz = b[1] - a[1];
  const den = rx * sz - rz * sx;
  if (Math.abs(den) < 1e-9) return Infinity;
  const t = ((a[0] - p[0]) * sz - (a[1] - p[1]) * sx) / den;
  const u = ((a[0] - p[0]) * rz - (a[1] - p[1]) * rx) / den;
  return t >= 0 && t <= 1 && u >= -0.001 && u <= 1.001 ? t : Infinity;
}

/** Distance from p in direction n to the outside wall. */
function rayOut(p: Vec2, n: Vec2, outline: Vec2[]): number {
  let best = Infinity;
  outline.forEach((a, i) => {
    const t = cross(p, [p[0] + n[0] * 60, p[1] + n[1] * 60], a, outline[(i + 1) % outline.length]);
    if (t * 60 < best) best = t * 60;
  });
  return best === Infinity ? 0 : best;
}

/** A point and its direction at a distance along a line; directions turn smoothly past the corners. */
function along(line: Vec2[]) {
  const len = [0];
  for (let i = 1; i < line.length; i++) len.push(len[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  const dir = (i: number): Vec2 => [(line[i + 1][0] - line[i][0]) / (len[i + 1] - len[i]), (line[i + 1][1] - line[i][1]) / (len[i + 1] - len[i])];
  const fn = (s: number): { p: Vec2; d: Vec2 } => {
    let i = 0;
    while (i < line.length - 2 && s > len[i + 1]) i++;
    const d = dir(i), k = s - len[i];
    const p: Vec2 = [line[i][0] + d[0] * k, line[i][1] + d[1] * k];
    let n = d;
    const mix = (o: Vec2, w: number) => {
      const x = d[0] * (1 - w) + o[0] * w, z = d[1] * (1 - w) + o[1] * w, l = Math.hypot(x, z);
      n = [x / l, z / l];
    };
    const L = len[i + 1] - len[i], b = Math.min(1.5, L / 2);
    if (k < b && i > 0) mix(dir(i - 1), 0.5 * (1 - k / b));
    else if (L - k < b && i < line.length - 2) mix(dir(i + 1), 0.5 * (1 - Math.max(0, L - k) / b));
    return { p, d: n };
  };
  return Object.assign(fn, { total: len[len.length - 1] });
}
