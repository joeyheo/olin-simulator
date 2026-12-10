import * as THREE from 'three';
import type { CampusData, CollisionPoly, Vec2 } from '../types';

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

export class CampusGeo {
  public readonly data: CampusData;
  public readonly colliders: CollisionPoly[] = [];

  constructor(data: CampusData) {
    this.data = data;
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
  private pushCollider(id: string, name: string, polygon: Vec2[], topY?: number, source?: THREE.Object3D) {
    if (polygon.length < 3) return;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const [x, z] of polygon) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    this.colliders.push({ id, name, minX, maxX, minZ, maxZ, polygon, topY, source });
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
      const box = geom.boundingBox!;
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

  /** A straight wall-like hitbox from `a` to `b` (e.g. a dry-laid stone wall). */
  addSegmentCollider(a: Vec2, b: Vec2, width: number, height: number, name = 'Wall') {
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const len = Math.hypot(dx, dz) || 1;
    const nx = (-dz / len) * (width / 2);
    const nz = (dx / len) * (width / 2);
    const topY = Math.max(this.getElevation(a[0], a[1]), this.getElevation(b[0], b[1])) + height;
    this.pushCollider(`${name}-${this.colliders.length}`, name, [
      [a[0] + nx, a[1] + nz],
      [b[0] + nx, b[1] + nz],
      [b[0] - nx, b[1] - nz],
      [a[0] - nx, a[1] - nz],
    ], topY);
  }

  /** Whether a collider currently blocks something whose feet are at `feetY`. */
  private blocks(col: CollisionPoly, feetY: number): boolean {
    if (col.topY !== undefined && feetY >= col.topY - PROP_CLEARANCE) return false;
    return !col.source || isWorldVisible(col.source);
  }

  /**
   * Height the player stands on at (x, z): the terrain, or the top of a prop they are above
   * (so you can jump up onto a bench or picnic table and walk along it).
   */
  getSupportHeight(x: number, z: number, feetY: number): number {
    let h = this.getElevation(x, z);
    for (const col of this.colliders) {
      if (col.topY === undefined || col.topY <= h || feetY < col.topY - PROP_CLEARANCE) continue;
      if (x < col.minX || x > col.maxX || z < col.minZ || z > col.maxZ) continue;
      if (col.source && !isWorldVisible(col.source)) continue;
      if (pointInPolygon(x, z, col.polygon)) h = col.topY;
    }
    return h;
  }

  /** Bilinear real elevation in meters (0m ≈ Olin Oval). */
  getElevation(x: number, z: number): number {
    return this.getDemElevation(x, z) + this.getTerraceLift(x, z);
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
  resolveCollisions(x: number, z: number, radius: number, feetY = -Infinity): { x: number; z: number; collided: boolean } {
    const b = this.data.bounds;
    let rx = Math.max(b.minX + 12, Math.min(b.maxX - 12, x));
    let rz = Math.max(b.minZ + 12, Math.min(b.maxZ - 12, z));
    let collided = false;

    for (const col of this.colliders) {
      if (rx < col.minX - radius || rx > col.maxX + radius || rz < col.minZ - radius || rz > col.maxZ + radius) {
        continue;
      }
      if (!this.blocks(col, feetY)) continue;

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
    for (const col of this.colliders) {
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
