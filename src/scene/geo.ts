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

  /** Clamp to playable campus bounds and smoothly push outside any building footprint. */
  resolveCollisions(x: number, z: number, radius: number): { x: number; z: number; collided: boolean } {
    const b = this.data.bounds;
    let rx = Math.max(b.minX + 12, Math.min(b.maxX - 12, x));
    let rz = Math.max(b.minZ + 12, Math.min(b.maxZ - 12, z));
    let collided = false;

    for (const col of this.colliders) {
      if (rx < col.minX - radius || rx > col.maxX + radius || rz < col.minZ - radius || rz > col.maxZ + radius) {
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
    for (const col of this.colliders) {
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
