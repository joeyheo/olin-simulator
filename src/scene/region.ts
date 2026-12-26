import type { CollisionPoly, Vec2 } from '../types';
import type { WalkFlight } from './geo';
import { distToSegmentSq, pointInPolygon } from './geo';
import regionJsonUrl from '../data/region.json?url';
import regionBinUrl from '../data/region.bin?url';

/**
 * The world around Olin: Babson College, Wellesley College and everything on the way.
 *
 * scripts/build_region_data.py writes two files (OpenStreetMap features; lidar ground heights and
 * tree-canopy percent on one shared grid). They are fetched before the game starts rather than
 * bundled into the script. This module answers questions about them (how high is the ground, what
 * is solid here); regionWorld.ts draws them.
 */

export type CampusId = 'olin' | 'babson' | 'wellesley';
/**
 * Where a door position comes from, best first: an OSM entrance; a source that names the side; a side worked out from a
 * photo; a footpath that ends at the wall; or just the wall nearest a path.
 */
export type DoorEvidence = 'mapped' | 'side' | 'inferred' | 'path' | 'nearest';

export interface RegionBuilding {
  id: string;
  /** Outline */
  p: Vec2[];
  /** OSM building=* value */
  k: string;
  /** Name */
  n?: string;
  /** Levels, where OSM has them */
  l?: number;
  /** Which college's grounds it stands on */
  c?: 'babson' | 'wellesley';
  /** Courtyards */
  h?: Vec2[][];
  /** Doors (college buildings) */
  d?: Vec2[];
  dw?: DoorEvidence;
  /** The outline or name was corrected after OSM (data/footprint_updates.json), and how well that is known */
  u?: 'surveyed' | 'approximate' | 'reported';
}

export interface RegionLine {
  id: string;
  k: string;
  w: number;
  p: Vec2[];
  n?: string;
  /** Bridge */
  b?: 1;
  /** Soft surface (dirt, gravel, grass) */
  s?: 1;
}

export interface RegionArea {
  id: string;
  k: 'parking' | 'tennis' | 'baseball' | 'court' | 'pitch' | 'turf' | 'water' | 'wetland' | 'pool' | 'park' | 'grass';
  p: Vec2[];
  n?: string;
  /** Water level (game y) */
  y?: number;
}

export interface ShuttleRouteData {
  stops: { name: string; short: string; campus: CampusId; at: Vec2; evidence: string }[];
  /** Closed loop of road points */
  route: Vec2[];
  /** Free-flow speed on each segment, m/s */
  speed: number[];
  /** Which stop is served at which route point, in order */
  marks: { stop: number; at: number }[];
  via: string[][];
}

export interface RegionData {
  world: { minX: number; maxX: number; minZ: number; maxZ: number };
  core: { minX: number; maxX: number; minZ: number; maxZ: number };
  grid: { minX: number; minZ: number; step: number; cols: number; rows: number };
  osmDate: string;
  buildings: RegionBuilding[];
  roads: RegionLine[];
  paths: RegionLine[];
  rails: { p: Vec2[] }[];
  areas: RegionArea[];
  /** Path pieces over open water: ax, az, bx, bz, half width, water level */
  fords: number[][];
  /** Archways through a building (OSM tunnel=building_passage): ax, az, bx, bz, half width */
  passages: number[][];
  trees: Vec2[];
  /** Doors OpenStreetMap maps: building id, position, kind, label */
  entrances: { b: string; x: number; z: number; k: string; l?: string }[];
  shuttle: ShuttleRouteData;
}

const CELL = 64;
/** building=* values that are drawn as a slab in the air */
export const OVERHEAD = new Set(['bridge', 'roof', 'carport']);

export async function loadRegion(): Promise<Region> {
  const [data, bin] = await Promise.all([
    fetch(regionJsonUrl).then((r) => {
      if (!r.ok) throw new Error(`region.json: ${r.status}`);
      return r.json() as Promise<RegionData>;
    }),
    fetch(regionBinUrl).then((r) => {
      if (!r.ok) throw new Error(`region.bin: ${r.status}`);
      return r.arrayBuffer();
    }),
  ]);
  return new Region(data, bin);
}

export function polygonArea(p: Vec2[]): number {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const q = p[(i + 1) % p.length];
    a += p[i][0] * q[1] - q[0] * p[i][1];
  }
  return Math.abs(a) / 2;
}

export function polygonCentre(p: Vec2[]): Vec2 {
  let x = 0, z = 0;
  for (const q of p) {
    x += q[0];
    z += q[1];
  }
  return [x / p.length, z / p.length];
}

export class Region {
  public readonly heights: Int16Array;
  public readonly canopy: Uint8Array;
  /** Walkable bridges and causeways. */
  public readonly flights: WalkFlight[] = [];
  /** Tree trunks of the tiles that are currently drawn: x, z, radius, x, z, radius, ... keyed by tile. */
  public readonly trunks = new Map<string, Float32Array>();
  public readonly trunkTile = 256;
  private readonly solid = new Map<number, CollisionPoly[]>();
  private readonly flightCells = new Map<number, WalkFlight[]>();

  constructor(
    public readonly data: RegionData,
    bin: ArrayBuffer
  ) {
    this.clearCorners();
    this.clearArches();
    const n = data.grid.cols * data.grid.rows;
    if (bin.byteLength !== n * 3) throw new Error('region.bin does not match region.json');
    this.heights = new Int16Array(bin, 0, n);
    this.canopy = new Uint8Array(bin, n * 2, n);

    // Bridges between buildings and open-sided roofs are drawn overhead: you walk under them
    for (const b of data.buildings) if (!OVERHEAD.has(b.k)) this.addSolid(b.id, b.n ?? 'Building', b.p);
    for (const a of data.areas) if (a.k === 'water' || a.k === 'pool') this.addSolid(a.id, 'water', a.p);
    for (const f of data.fords) {
      const y = f[5] + 0.35;
      this.addFlight({ a: [f[0], f[1]], b: [f[2], f[3]], halfW: f[4], yAt: () => y });
    }
    for (const f of [...data.roads, ...data.paths]) if (f.b) this.addBridge(f);
  }

  // ---------------------------------------------------------------- ground

  /** Ground height, on the same triangles the region's terrain mesh draws. */
  ground(x: number, z: number): number {
    const g = this.data.grid;
    const fx = Math.max(0, Math.min(g.cols - 1.001, (x - g.minX) / g.step));
    const fz = Math.max(0, Math.min(g.rows - 1.001, (z - g.minZ) / g.step));
    const c = Math.floor(fx), r = Math.floor(fz);
    const u = fx - c, v = fz - r;
    const i = r * g.cols + c;
    const h = this.heights;
    const ha = h[i], hd = h[i + 1], hb = h[i + g.cols];
    if (u + v <= 1) return (ha + u * (hd - ha) + v * (hb - ha)) / 100;
    const hc = h[i + g.cols + 1];
    return (hc + (1 - u) * (hb - hc) + (1 - v) * (hd - hc)) / 100;
  }

  /** Tree canopy, 0..1. */
  canopyAt(x: number, z: number): number {
    const g = this.data.grid;
    const c = Math.max(0, Math.min(g.cols - 1, Math.round((x - g.minX) / g.step)));
    const r = Math.max(0, Math.min(g.rows - 1, Math.round((z - g.minZ) / g.step)));
    return this.canopy[r * g.cols + c] / 100;
  }

  // ---------------------------------------------------------------- solids

  private key(x: number, z: number): number {
    return (Math.floor(x / CELL) + 512) * 4096 + Math.floor(z / CELL) + 512;
  }

  private addSolid(id: string, name: string, polygon: Vec2[]) {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const [x, z] of polygon) {
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z);
      maxZ = Math.max(maxZ, z);
    }
    const col: CollisionPoly = { id, name, minX, maxX, minZ, maxZ, polygon };
    const pad = 6;
    for (let x = Math.floor((minX - pad) / CELL); x <= Math.floor((maxX + pad) / CELL); x++)
      for (let z = Math.floor((minZ - pad) / CELL); z <= Math.floor((maxZ + pad) / CELL); z++) {
        const k = (x + 512) * 4096 + z + 512;
        const list = this.solid.get(k);
        if (list) list.push(col);
        else this.solid.set(k, [col]);
      }
  }

  /** Buildings and water near a point. */
  solidsNear(x: number, z: number): readonly CollisionPoly[] {
    return this.solid.get(this.key(x, z)) ?? [];
  }

  private addFlight(f: WalkFlight) {
    this.flights.push(f);
    const pad = f.halfW + 2;
    const x0 = Math.min(f.a[0], f.b[0]) - pad, x1 = Math.max(f.a[0], f.b[0]) + pad;
    const z0 = Math.min(f.a[1], f.b[1]) - pad, z1 = Math.max(f.a[1], f.b[1]) + pad;
    for (let x = Math.floor(x0 / CELL); x <= Math.floor(x1 / CELL); x++)
      for (let z = Math.floor(z0 / CELL); z <= Math.floor(z1 / CELL); z++) {
        const k = (x + 512) * 4096 + z + 512;
        const list = this.flightCells.get(k);
        if (list) list.push(f);
        else this.flightCells.set(k, [f]);
      }
  }

  flightsNear(x: number, z: number): readonly WalkFlight[] {
    return this.flightCells.get(this.key(x, z)) ?? [];
  }

  /** On a bridge or a causeway (so the water under it does not stop you). */
  onDeck(x: number, z: number, extra = 0): boolean {
    for (const f of this.flightsNear(x, z)) {
      if (distToSegmentSq(x, z, f.a[0], f.a[1], f.b[0], f.b[1]) < (f.halfW + extra) ** 2) return true;
    }
    return false;
  }

  /** Deck height along a bridge: a straight line between the ground at its two ends. */
  bridgeY(f: RegionLine): (along: number) => number {
    let len = 0;
    for (let i = 1; i < f.p.length; i++) len += Math.hypot(f.p[i][0] - f.p[i - 1][0], f.p[i][1] - f.p[i - 1][1]);
    const y0 = this.ground(...f.p[0]);
    const y1 = this.ground(...f.p[f.p.length - 1]);
    return (d) => y0 + (y1 - y0) * (d / (len || 1));
  }

  private addBridge(f: RegionLine) {
    const yAt = this.bridgeY(f);
    let d = 0;
    for (let i = 1; i < f.p.length; i++) {
      const L = Math.hypot(f.p[i][0] - f.p[i - 1][0], f.p[i][1] - f.p[i - 1][1]);
      const d0 = d;
      this.addFlight({ a: f.p[i - 1], b: f.p[i], halfW: f.w / 2 + 0.2, yAt: (t) => yAt(d0 + t * L) + 0.12 });
      d += L;
    }
  }

  /** Push a circle out of nearby tree trunks. */
  resolveTrunks(x: number, z: number, radius: number): { x: number; z: number; hit: boolean } {
    let hit = false;
    const T = this.trunkTile;
    const tx = Math.floor(x / T), tz = Math.floor(z / T);
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++) {
        const list = this.trunks.get(`${tx + i},${tz + j}`);
        if (!list) continue;
        for (let k = 0; k < list.length; k += 3) {
          const dx = x - list[k];
          if (dx > 3 || dx < -3) continue;
          const dz = z - list[k + 1];
          const m = list[k + 2] + radius;
          const d2 = dx * dx + dz * dz;
          if (d2 >= m * m || d2 < 1e-6) continue;
          const d = Math.sqrt(d2);
          x = list[k] + (dx / d) * m;
          z = list[k + 1] + (dz / d) * m;
          hit = true;
        }
      }
    return { x, z, hit };
  }

  /** How far along a→b (0–1) the first tree trunk stands in the way; ones close to `a` don't count. */
  trunkBetween(ax: number, az: number, bx: number, bz: number): number {
    const L = Math.hypot(bx - ax, bz - az) || 1;
    const ux = (bx - ax) / L, uz = (bz - az) / L;
    let best = 1;
    for (let d = 4; d <= L + 1; d += 2) {
      const x = ax + ux * d, z = az + uz * d;
      const hit = this.resolveTrunks(x, z, 1.15);
      if (!hit.hit) continue;
      const list = this.trunksNear(x, z);
      for (const [tx, tz, r] of list) {
        const t = (tx - ax) * ux + (tz - az) * uz;
        if (t > 3.5 && t < L + 0.8 && Math.abs((tx - ax) * -uz + (tz - az) * ux) < r + 0.35) best = Math.min(best, (t - r) / L);
      }
    }
    return Math.min(1, best);
  }

  private trunksNear(x: number, z: number): number[][] {
    const out: number[][] = [];
    for (const list of this.trunks.values()) {
      if (Math.abs(list[0] - x) > 260 || Math.abs(list[1] - z) > 260) continue;
      for (let k = 0; k < list.length; k += 3) if (Math.abs(list[k] - x) < 3 && Math.abs(list[k + 1] - z) < 3) out.push([list[k], list[k + 1], list[k + 2]]);
    }
    return out;
  }

  /** Keep a door off its wall's corner, where half of it would hang in the air. */
  private clearCorners() {
    for (const b of this.data.buildings) {
      for (const d of b.d ?? []) {
        b.p.some(([ax, az], i) => {
          const [bx, bz] = b.p[(i + 1) % b.p.length];
          const L = Math.hypot(bx - ax, bz - az);
          if (L < 4) return false;
          const ux = (bx - ax) / L, uz = (bz - az) / L;
          const u = (d[0] - ax) * ux + (d[1] - az) * uz;
          if (Math.abs((d[0] - ax) * -uz + (d[1] - az) * ux) > 0.3 || u < -0.3 || u > L + 0.3) return false;
          const v = Math.max(2, Math.min(L - 2, u));
          d[0] = ax + ux * v;
          d[1] = az + uz * v;
          return true;
        });
      }
    }
  }

  /** A door drawn in an archway's opening moves along its wall to stand beside it. */
  private clearArches() {
    for (const b of this.data.buildings) {
      for (const d of b.d ?? []) {
        for (const [x0, z0, x1, z1, half] of this.data.passages) {
          const e = Math.hypot(d[0] - x0, d[1] - z0) < Math.hypot(d[0] - x1, d[1] - z1) ? [x0, z0] : [x1, z1];
          if (Math.hypot(d[0] - e[0], d[1] - e[1]) > half + 2) continue;
          let best: { q: number; ax: number; az: number; ux: number; uz: number; L: number } | null = null;
          b.p.forEach(([ax, az], i) => {
            const [bx, bz] = b.p[(i + 1) % b.p.length];
            const L = Math.hypot(bx - ax, bz - az);
            const ux = (bx - ax) / L, uz = (bz - az) / L;
            for (const s of [-1, 1]) {
              const u = (e[0] - ax) * ux + (e[1] - az) * uz + s * (half + 2.6);
              const off = Math.abs((e[0] - ax) * -uz + (e[1] - az) * ux);
              if (u < 1.6 || u > L - 1.6 || off > 2) continue;
              const q = Math.hypot(ax + ux * u - d[0], az + uz * u - d[1]);
              if (!best || q < best.q) best = { q, ax, az, ux: ux * u, uz: uz * u, L };
            }
          });
          const w = best as { ax: number; az: number; ux: number; uz: number } | null;
          if (w) {
            d[0] = w.ax + w.ux;
            d[1] = w.az + w.uz;
          }
        }
      }
    }
  }

  /**
   * In an archway through a building: true, or the nearest point that is clear of its side walls.
   * Null when (x, z) is not in one.
   */
  inPassage(x: number, z: number, radius: number): { x: number; z: number } | null {
    for (const [ax, az, bx, bz, half] of this.data.passages) {
      const dx = bx - ax, dz = bz - az;
      const L = Math.hypot(dx, dz) || 1;
      const t = ((x - ax) * dx + (z - az) * dz) / (L * L);
      if (t * L < -0.8 || t * L > L + 0.8) continue;
      const side = ((x - ax) * -dz + (z - az) * dx) / L;
      if (Math.abs(side) > half + 0.6) continue;
      const free = Math.max(0, half - radius);
      const off = Math.max(-free, Math.min(free, side)) - side;
      return { x: x - (dz / L) * off, z: z + (dx / L) * off };
    }
    return null;
  }

  buildingAt(x: number, z: number): RegionBuilding | undefined {
    const c = this.solidsNear(x, z).find((s) => pointInPolygon(x, z, s.polygon));
    return c && this.data.buildings.find((b) => b.id === c.id);
  }
}
