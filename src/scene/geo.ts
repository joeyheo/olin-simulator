import type { RoofMap } from './roofs';
import { OLIN_OUTLINES } from '../data/olinOutlines';
import { PATH_ENDS } from '../data/olinGround';
import * as THREE from 'three';
import type { CampusData, CollisionPoly, Vec2 } from '../types';
import type { Region } from './region';

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function pointInPolygon(x: number, z: number, poly: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0];
    const zi = poly[i][1];
    const xj = poly[j][0];
    const zj = poly[j][1];
    const intersect = zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function distToSegmentSq(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-8) return (px - ax) ** 2 + (pz - az) ** 2;
  let t = ((px - ax) * dx + (pz - az) * dz) / lenSq;
  t = Math.max(0, Math.min(1, t));
  const cx = ax + t * dx;
  const cz = az + t * dz;
  return (px - cx) ** 2 + (pz - cz) ** 2;
}

/** Tag scene objects as solid so {@link CampusGeo.addSolidsFrom} gives them a hitbox. */
export function markSolid(...objs: THREE.Object3D[]): void {
  for (const o of objs) o.userData.solid = true;
}

/** Andrew's monotone-chain convex hull (counter-clockwise, no repeated end point). */
export function convexHull(points: Vec2[]): Vec2[] {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return pts;
  const cross = (o: Vec2, a: Vec2, b: Vec2) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: Vec2[] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: Vec2[] = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  upper.pop();
  lower.pop();
  return lower.concat(upper);
}

/** An object only blocks while it and all of its ancestors are visible (e.g. winter-only props). */
function isWorldVisible(obj: THREE.Object3D | undefined): boolean {
  for (let o: THREE.Object3D | null | undefined = obj; o; o = o.parent) {
    if (!o.visible) return false;
  }
  return true;
}

/** Feet within this distance below a prop's top count as standing on / clearing it. */
const PROP_CLEARANCE = 0.08;

/** Level landing halfway down each of the twin grand stairs, in metres. */
export const STAIR_LANDING = 2.4;

/**
 * The twin grand stairs from the flagpoles to the lawn. OpenStreetMap runs both on to the middle of the road; the 2025
 * aerial shows them ending at its edge. `reach` is how far to each side the slope follows the stair.
 */
export const TWIN_STAIRS: { id: string; top: Vec2; foot: Vec2; topY: number; footY: number; reach: number }[] = [
  { id: '42527194', top: [-3.2, 6.25], foot: [4.7, 17.35], topY: 2.48, footY: -0.8, reach: 10.5 },
  { id: '42527197', top: [2.96, -0.07], foot: [14.4, 8.91], topY: 1.95, footY: -0.72, reach: 8 },
];

/** A walkable stair or ramp span registered by geometry builders. */
export interface WalkFlight {
  a: Vec2;
  b: Vec2;
  halfW: number;
  yAt: (t: number) => number;
}

/** An elevated walkable slab/deck (e.g. Milas Upper East Overlook Terrace). */
export interface WalkDeck {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  y: number;
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/** Smooth 1 inside a box [x0,x1]×[z0,z1], fading smoothly to 0 over `fade` meters outside. */
function boxWeight(x: number, z: number, x0: number, x1: number, z0: number, z1: number, fade: number): number {
  const dx = Math.max(x0 - x, 0, x - x1);
  const dz = Math.max(z0 - z, 0, z - z1);
  const d = Math.hypot(dx, dz);
  return 1 - smoothstep(0, fade, d);
}

/** Clear height of an archway through a building, metres (an estimate: the shuttle has to fit). */
export const ARCH_H = 3.7;

export class CampusGeo {
  public readonly data: CampusData;
  public readonly colliders: CollisionPoly[] = [];
  public readonly flights: WalkFlight[] = [];
  public readonly decks: WalkDeck[] = [];
  /** Roofs on poles (the event tent): only the camera cares. Centre, radius, bottom and top above the ground. */
  public readonly awnings: { x: number; z: number; r: number; y0: number; y1: number }[] = [];

  /** Babson, Wellesley and the land between; null when it could not be loaded (then the world ends at Olin). */
  public readonly region: Region | null;
  /** How far players and the drone may go. `data.bounds` stays the original Olin campus. */
  public readonly worldBounds: { minX: number; maxX: number; minZ: number; maxZ: number };

  /** How high the roofs are, for whoever leaves the ground. Set once the buildings exist. */
  public roofs: RoofMap | null = null;

  /** High enough over the ground that roofs, not walls on a plan, are what is in the way. */
  isHigh(x: number, z: number, feetY: number): boolean {
    return this.roofs !== null && Number.isFinite(feetY) && feetY > this.getElevation(x, z) + 2.5;
  }

  /** Over a pond or the lake, and not on a bridge. */
  overWater(x: number, z: number): boolean {
    const wet = (c: CollisionPoly) => c.name === 'water' && x > c.minX && x < c.maxX && z > c.minZ && z < c.maxZ && pointInPolygon(x, z, c.polygon);
    return (this.colliders.some(wet) || !!this.region?.solidsNear(x, z).some(wet)) && !this.region?.onDeck(x, z, 0.3);
  }

  constructor(data: CampusData, region: Region | null = null) {
    this.data = data;
    for (const b of data.buildings) b.polygon = OLIN_OUTLINES[b.id]?.(b.polygon) ?? b.polygon;
    for (const p of data.paths) if (PATH_ENDS[p.id]) p.points.splice(-1, 1, ...PATH_ENDS[p.id]);
    this.region = region;
    this.worldBounds = region ? { ...region.data.world } : data.bounds;
    for (const b of data.buildings) {
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (const [x, z] of b.polygon) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (z < minZ) minZ = z;
        if (z > maxZ) maxZ = z;
      }
      this.colliders.push({
        id: b.id,
        name: b.name || 'Building',
        minX,
        maxX,
        minZ,
        maxZ,
        polygon: b.polygon,
      });
    }
  }

  /** Register a polygonal collider and its bounding box. */
  private pushCollider(id: string, name: string, polygon: Vec2[], topY?: number, source?: THREE.Object3D, minY?: number) {
    if (polygon.length < 3) return;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const [x, z] of polygon) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    this.colliders.push({ id, name, minX, maxX, minZ, maxZ, polygon, topY, minY, source });
  }

  /**
   * Give every mesh under `root` tagged with {@link markSolid} a hitbox: the convex hull of its
   * world-space bounding box projected onto the ground, extruded up to the box's top. Instanced
   * meshes get one hitbox per instance.
   */
  addSolidsFrom(root: THREE.Object3D, name = 'Prop') {
    root.updateWorldMatrix(true, true);
    const corner = new THREE.Vector3();
    const m = new THREE.Matrix4();
    const inst = new THREE.Matrix4();
    let n = 0;

    const addBox = (box: THREE.Box3, matrix: THREE.Matrix4, source: THREE.Object3D) => {
      const pts: Vec2[] = [];
      let topY = -Infinity;
      for (let i = 0; i < 8; i++) {
        corner
          .set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z)
          .applyMatrix4(matrix);
        pts.push([corner.x, corner.z]);
        if (corner.y > topY) topY = corner.y;
      }
      this.pushCollider(`${name}-${n++}`, name, convexHull(pts), topY, source);
    };

    root.traverse((obj) => {
      if (!obj.userData.solid || !(obj instanceof THREE.Mesh)) return;
      const geom = obj.geometry as THREE.BufferGeometry;
      if (!geom.boundingBox) geom.computeBoundingBox();
      // `hit` says how much of it is in the way: a tree's trunk, not the spread of its branches
      const box = (obj.userData.hit as THREE.Box3 | undefined) ?? geom.boundingBox!;
      if (obj instanceof THREE.InstancedMesh) {
        for (let i = 0; i < obj.count; i++) {
          obj.getMatrixAt(i, inst);
          addBox(box, m.multiplyMatrices(obj.matrixWorld, inst), obj);
        }
      } else {
        addBox(box, obj.matrixWorld, obj);
      }
    });
  }

  /** A straight wall-like hitbox from `a` to `b` (e.g. a dry-laid stone wall or elevated railing). */
  addSegmentCollider(a: Vec2, b: Vec2, width: number, height: number, name = 'Wall', minY?: number) {
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const len = Math.hypot(dx, dz) || 1;
    const nx = (-dz / len) * (width / 2);
    const nz = (dx / len) * (width / 2);
    const baseY = minY !== undefined ? minY : Math.max(this.getElevation(a[0], a[1]), this.getElevation(b[0], b[1]));
    const topY = baseY + height;
    this.pushCollider(
      `${name}-${this.colliders.length}`,
      name,
      [
        [a[0] + nx, a[1] + nz],
        [b[0] + nx, b[1] + nz],
        [b[0] - nx, b[1] - nz],
        [a[0] - nx, a[1] - nz],
      ],
      topY,
      undefined,
      minY
    );
  }

  /** Let people stand on a door's landing and its steps: flat for `flat` metres out from `at` along (nx, nz), then down to `foot`. */
  addLanding(at: Vec2, nx: number, nz: number, width: number, flat: number, run: number, y: number, foot = y) {
    const L = flat + run;
    this.flights.push({
      a: [at[0], at[1]],
      b: [at[0] + nx * L, at[1] + nz * L],
      halfW: width / 2,
      yAt: (t) => (t * L <= flat || run <= 0 ? y : y + (foot - y) * ((t * L - flat) / run)),
    });
  }

  /** Whether a collider currently blocks something whose feet are at `feetY`. */
  private blocks(col: CollisionPoly, feetY: number): boolean {
    if (col.minY !== undefined && feetY + 1.8 <= col.minY) return false;
    if (col.topY !== undefined && feetY >= col.topY - PROP_CLEARANCE) return false;
    return !col.source || isWorldVisible(col.source);
  }

  /**
   * Height the player stands on at (x, z): terrain, walkable stair/ramp flights, elevated decks
   * (when feet are near/above deck level), or the top of a prop they are above.
   */
  getSupportHeight(x: number, z: number, feetY: number): number {
    let h = this.getElevation(x, z);
    for (const f of this.region ? [...this.flights, ...this.region.flightsNear(x, z)] : this.flights) {
      const dx = f.b[0] - f.a[0];
      const dz = f.b[1] - f.a[1];
      const lenSq = dx * dx + dz * dz;
      if (lenSq < 1e-6) continue;
      const t = ((x - f.a[0]) * dx + (z - f.a[1]) * dz) / lenSq;
      if (t < -0.02 || t > 1.02) continue;
      const tc = Math.max(0, Math.min(1, t));
      const px = f.a[0] + tc * dx;
      const pz = f.a[1] + tc * dz;
      if (Math.hypot(x - px, z - pz) > f.halfW) continue;
      const fy = f.yAt(tc);
      if (fy > h && feetY >= fy - 0.9) h = fy;
    }
    for (const d of this.decks) {
      if (x < d.minX || x > d.maxX || z < d.minZ || z > d.maxZ) continue;
      if (d.y > h && feetY >= d.y - 0.65) h = d.y;
    }
    for (const col of this.colliders) {
      if (col.topY === undefined || col.topY <= h || feetY < col.topY - PROP_CLEARANCE) continue;
      if (x < col.minX || x > col.maxX || z < col.minZ || z > col.maxZ) continue;
      if (col.source && !isWorldVisible(col.source)) continue;
      if (pointInPolygon(x, z, col.polygon)) h = col.topY;
    }
    if (this.isHigh(x, z, feetY + 0.7)) {
      const roof = this.roofs!.top(x, z);
      if (roof > h && feetY >= roof - 0.65) h = roof;
    }
    return h;
  }

  /** Ground, or the deck of a road bridge when the wheels are at its level: what the Baja and the shuttle drive on. */
  getDriveHeight(x: number, z: number, wheelsY: number): number {
    let h = this.getElevation(x, z);
    if (!this.region) return h;
    for (const f of this.region.flightsNear(x, z)) {
      const dx = f.b[0] - f.a[0], dz = f.b[1] - f.a[1];
      const t = Math.max(0, Math.min(1, ((x - f.a[0]) * dx + (z - f.a[1]) * dz) / (dx * dx + dz * dz || 1)));
      if (Math.hypot(x - f.a[0] - t * dx, z - f.a[1] - t * dz) > f.halfW) continue;
      const y = f.yAt(t);
      if (y > h && wheelsY >= y - 1.2) h = y;
    }
    return h;
  }

  /**
   * Ground height in metres (0 m is about the O). The academic core keeps its hand-tuned grading;
   * everywhere else is USGS bare-earth lidar, blended in over the 45 m around the core.
   */
  getElevation(x: number, z: number): number {
    if (!this.region) return this.getCoreElevation(x, z);
    const w = boxWeight(x, z, -125, 155, -95, 95, 45);
    if (w >= 1) return this.getCoreElevation(x, z);
    const g = this.region.ground(x, z);
    return w <= 0 ? g : g + (this.getCoreElevation(x, z) - g) * w;
  }

  /** Bilinear coarse DEM with harmonized Milas/Oval grading: the academic core's ground. */
  private getCoreElevation(x: number, z: number): number {
    let h = this.getDemElevation(x, z) + this.getTerraceLift(x, z);

    // Milas atrium + north-east Oval plaza: flat, just under the 2.50 m floor out to the terrace parapet
    const wNorthPlaza = boxWeight(x, z, -52.0, -5.2, 4.0, 20.2, 4.8);
    if (wNorthPlaza > 0) h = h + (2.48 - h) * wNorthPlaza;

    // Gentle transition down from the Oval east-north plaza (z=20.2) toward the Lower East Court (z=25.0)
    const wEastStep = boxWeight(x, z, -14.8, -5.2, 20.2, 23.0, 2.2);
    if (wEastStep > 0) {
      const t = smoothstep(20.2, 25.0, z);
      const target = 2.48 * (1 - t) + -1.21 * t;
      h = h + (target - h) * wEastStep;
    }

    // Flat Milas Lower East Court & stair foot L-corner (-1.21 m)
    const wLowerCourt = boxWeight(x, z, -16.5, 11.0, 25.0, 44.5, 5.5);
    if (wLowerCourt > 0) h = h + (-1.21 - h) * wLowerCourt;

    // The twin grand stairs: an even slope under each, level at its landing, then level across the road at its foot.
    // The ground stays just under the treads, or grass would break through them.
    {
      let sum = 0, target = 0, most = 0;
      for (const st of TWIN_STAIRS) {
        const dx = st.foot[0] - st.top[0], dz = st.foot[1] - st.top[1], run = Math.hypot(dx, dz);
        const s = ((x - st.top[0]) * dx + (z - st.top[1]) * dz) / run;
        const perp = Math.abs((x - st.top[0]) * dz - (z - st.top[1]) * dx) / run;
        const w = (1 - smoothstep(3.6, st.reach, perp)) * smoothstep(-1.4, 0.2, s) * (1 - smoothstep(run + 5, run + 9, s));
        if (w <= 0) continue;
        const flight = (run - STAIR_LANDING) / 2;
        const down = s <= flight ? Math.max(0, s) / flight / 2 : s < flight + STAIR_LANDING ? 0.5 : Math.min(1, 0.5 + (s - flight - STAIR_LANDING) / flight / 2);
        const y = st.topY + (st.footY - st.topY) * down - 0.14 * smoothstep(0, 1, s) * (1 - smoothstep(run - 1, run, s));
        // Close to one stair, that stair alone decides
        const pull = w / (perp * perp + 0.05);
        sum += pull;
        target += pull * y;
        most = Math.max(most, w);
      }
      if (sum > 0) h += (target / sum - h) * most;
    }

    // Milas West Colonnade & Olin Way lower loop (just under the -1.05 m paving, covering stair foot, ramp foot & apron)
    const wWestBot = boxWeight(x, z, -96.0, -63.0, 40.5, 72.0, 7.0);
    if (wWestBot > 0) h = h + (-1.07 - h) * wWestBot;

    // Milas South Service Apron: smooth slope matching walkout door (-2.45) to loading dock (-2.71)
    const wSouthApron = boxWeight(x, z, -68.0, -16.0, 61.0, 82.0, 6.5);
    if (wSouthApron > 0) {
      const target = -2.45 - 0.018 * (x + 55);
      h = h + (target - h) * wSouthApron;
    }

    return h;
  }

  /** Extra height of the O terrace; mirrors terrace_lift() in scripts/build_campus_data.py. */
  getTerraceLift(x: number, z: number): number {
    const t = this.data.oTerrace;
    if (!t) return 0;
    const s = (x - t.top[0]) * t.axis[0] + (z - t.top[1]) * t.axis[1];
    const k = Math.max(0, Math.min(1, (s + t.run) / t.run));
    if (k === 0) return 0;
    const r = Math.hypot(x - t.center[0], z - t.center[1]);
    const [f0, f1] = t.fade;
    const fade = r <= f0 ? 1 : r >= f1 ? 0 : 1 - (r - f0) / (f1 - f0);
    return t.lift * k * fade;
  }

  private getDemElevation(x: number, z: number): number {
    const e = this.data.elevation;
    const fx = ((x - e.minX) / (e.maxX - e.minX)) * (e.cols - 1);
    const fz = ((z - e.minZ) / (e.maxZ - e.minZ)) * (e.rows - 1);

    const cx = Math.max(0, Math.min(e.cols - 1.0001, fx));
    const cz = Math.max(0, Math.min(e.rows - 1.0001, fz));

    const c0 = Math.floor(cx);
    const r0 = Math.floor(cz);
    const c1 = Math.min(e.cols - 1, c0 + 1);
    const r1 = Math.min(e.rows - 1, r0 + 1);

    const tx = cx - c0;
    const tz = cz - r0;

    const v00 = e.values[r0 * e.cols + c0];
    const v10 = e.values[r0 * e.cols + c1];
    const v01 = e.values[r1 * e.cols + c0];
    const v11 = e.values[r1 * e.cols + c1];

    const v0 = v00 + (v10 - v00) * tx;
    const v1 = v01 + (v11 - v01) * tx;
    return v0 + (v1 - v0) * tz;
  }

  getAbsoluteElevationMeters(x: number, z: number): number {
    return this.data.elevation.baseElev + this.getElevation(x, z);
  }

  getTerrainNormal(x: number, z: number, target = new THREE.Vector3()): THREE.Vector3 {
    const eps = 1.5;
    const hL = this.getElevation(x - eps, z);
    const hR = this.getElevation(x + eps, z);
    const hD = this.getElevation(x, z - eps);
    const hU = this.getElevation(x, z + eps);
    return target.set(hL - hR, 2 * eps, hD - hU).normalize();
  }

  /** Returns minimum elevation under a polygon's vertices (so buildings never float). */
  getPolygonMinElevation(poly: Vec2[]): number {
    let minY = Infinity;
    for (const [x, z] of poly) {
      const y = this.getElevation(x, z);
      if (y < minY) minY = y;
    }
    return minY;
  }

  getPolygonAvgElevation(poly: Vec2[]): number {
    let sum = 0;
    for (const [x, z] of poly) sum += this.getElevation(x, z);
    return sum / Math.max(1, poly.length);
  }

  /**
   * Clamp to playable campus bounds and smoothly push outside any building footprint or solid prop.
   * `feetY` is the absolute height of the mover's feet: props whose top is below it are cleared
   * (jumping over a bench). Omit it to treat every prop as blocking.
   */
  /**
   * How far along a→b (0–1) you can see before a building's wall. Buildings `a` is already in
   * (an archway, a porch drawn inside the footprint) don't count. `heightAt(t)` is the line's height
   * above the ground, so a high camera still looks over a roof.
   */
  sightTo(ax: number, az: number, bx: number, bz: number, heightAt: (t: number) => number): number {
    const seen = new Set<CollisionPoly>(this.colliders);
    if (this.region) for (const t of [0, 0.5, 1]) for (const c of this.region.solidsNear(ax + (bx - ax) * t, az + (bz - az) * t)) seen.add(c);
    let best = this.region?.trunkBetween(ax, az, bx, bz) ?? 1;
    for (const w of this.awnings) {
      if (Math.hypot(ax - w.x, az - w.z) < w.r) continue;
      for (let t = 0.04; t < best; t += 0.04) {
        const y = heightAt(t);
        if (y > w.y0 && y < w.y1 && Math.hypot(ax + (bx - ax) * t - w.x, az + (bz - az) * t - w.z) < w.r) best = t;
      }
    }
    const cross = (px: number, pz: number, qx: number, qz: number, hit: (t: number) => boolean) => {
      const d = (bx - ax) * (qz - pz) - (bz - az) * (qx - px);
      if (Math.abs(d) < 1e-9) return;
      const t = ((px - ax) * (qz - pz) - (pz - az) * (qx - px)) / d;
      const u = ((px - ax) * (bz - az) - (pz - az) * (bx - ax)) / d;
      if (t > 0 && t < best && u >= 0 && u <= 1 && hit(t)) best = t;
    };
    // Archways: you see through the opening, not through its side walls or the building over it
    let inArch = false;
    for (const [x0, z0, x1, z1, half] of this.region?.data.passages ?? []) {
      if (Math.hypot(ax - (x0 + x1) / 2, az - (z0 + z1) / 2) > 80) continue;
      const L = Math.hypot(x1 - x0, z1 - z0) || 1;
      const nx = (-(z1 - z0) / L) * half, nz = ((x1 - x0) / L) * half;
      for (const s of [-1, 1]) cross(x0 + nx * s, z0 + nz * s, x1 + nx * s, z1 + nz * s, () => true);
      if (this.region!.inPassage(ax, az, 0)) {
        inArch = true;
        for (const [ex, ez] of [[x0, z0], [x1, z1]]) cross(ex - nx, ez - nz, ex + nx, ez + nz, (t) => heightAt(t) > ARCH_H - 0.4);
      }
    }
    for (const c of seen) {
      if (c.topY !== undefined || c.name === 'water') continue;
      if (Math.max(ax, bx) < c.minX || Math.min(ax, bx) > c.maxX || Math.max(az, bz) < c.minZ || Math.min(az, bz) > c.maxZ) continue;
      if (inArch || pointInPolygon(ax, az, c.polygon)) continue;
      for (let i = 0; i < c.polygon.length; i++) {
        const [px, pz] = c.polygon[i];
        const [qx, qz] = c.polygon[(i + 1) % c.polygon.length];
        cross(px, pz, qx, qz, (t) => heightAt(t) < 9 && !(heightAt(t) < ARCH_H - 0.4 && this.region?.inPassage(ax + (bx - ax) * t, az + (bz - az) * t, 0)));
      }
    }
    return best;
  }

  resolveCollisions(x: number, z: number, radius: number, feetY = -Infinity): { x: number; z: number; collided: boolean } {
    const b = this.worldBounds;
    let rx = Math.max(b.minX + 12, Math.min(b.maxX - 12, x));
    let rz = Math.max(b.minZ + 12, Math.min(b.maxZ - 12, z));
    let collided = false;

    // Up in the air the roof map answers for buildings (PlayerController.clearOfRoofs); treetops are soft
    const high = this.isHigh(rx, rz, feetY);
    if (this.region && !(high && feetY > this.getElevation(rx, rz) + 7)) {
      const t = this.region.resolveTrunks(rx, rz, radius);
      rx = t.x;
      rz = t.z;
      collided = t.hit;
    }
    const near = this.region ? [...this.colliders, ...this.region.solidsNear(rx, rz)] : this.colliders;
    for (const col of near) {
      if (rx < col.minX - radius || rx > col.maxX + radius || rz < col.minZ - radius || rz > col.maxZ + radius) {
        continue;
      }
      if (high && col.topY === undefined) continue;
      if (!this.blocks(col, feetY)) continue;
      if (col.name === 'water' && this.region?.onDeck(rx, rz, 0.3)) continue;
      const arch = this.region && col.topY === undefined && col.name !== 'water' ? this.region.inPassage(rx, rz, radius) : null;
      if (arch) {
        rx = arch.x;
        rz = arch.z;
        continue;
      }

      const poly = col.polygon;
      const inside = pointInPolygon(rx, rz, poly);

      // Find nearest edge point
      let bestDistSq = Infinity;
      let bestCx = rx;
      let bestCz = rz;
      for (let i = 0; i < poly.length; i++) {
        const [ax, az] = poly[i];
        const [bx, bz] = poly[(i + 1) % poly.length];
        const dx = bx - ax;
        const dz = bz - az;
        const lenSq = dx * dx + dz * dz;
        let t = lenSq > 1e-8 ? ((rx - ax) * dx + (rz - az) * dz) / lenSq : 0;
        t = Math.max(0, Math.min(1, t));
        const cx = ax + t * dx;
        const cz = az + t * dz;
        const dSq = (rx - cx) ** 2 + (rz - cz) ** 2;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestCx = cx;
          bestCz = cz;
        }
      }

      if (inside) {
        // Push outward past nearest edge
        let nx = bestCx - rx;
        let nz = bestCz - rz;
        const len = Math.hypot(nx, nz) || 1;
        nx /= len;
        nz /= len;
        rx = bestCx + nx * (radius + 0.15);
        rz = bestCz + nz * (radius + 0.15);
        collided = true;
      } else if (bestDistSq < radius * radius) {
        let nx = rx - bestCx;
        let nz = rz - bestCz;
        const len = Math.hypot(nx, nz) || 1;
        nx /= len;
        nz /= len;
        rx = bestCx + nx * (radius + 0.05);
        rz = bestCz + nz * (radius + 0.05);
        collided = true;
      }
    }

    return { x: rx, z: rz, collided };
  }

  isInsideAnyBuilding(x: number, z: number, pad = 2.0): boolean {
    for (const col of this.region ? [...this.colliders, ...this.region.solidsNear(x, z)] : this.colliders) {
      if (col.topY !== undefined) continue; // props aren't buildings
      if (x < col.minX - pad || x > col.maxX + pad || z < col.minZ - pad || z > col.maxZ + pad) continue;
      if (pointInPolygon(x, z, col.polygon)) return true;
      for (let i = 0; i < col.polygon.length; i++) {
        const [ax, az] = col.polygon[i];
        const [bx, bz] = col.polygon[(i + 1) % col.polygon.length];
        if (distToSegmentSq(x, z, ax, az, bx, bz) < pad * pad) return true;
      }
    }
    return false;
  }
}
