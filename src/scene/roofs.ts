import * as THREE from 'three';
import { pointInPolygon, type CampusGeo } from './geo';

/** Cell size and cells per side of one chunk of the roof map. */
const CELL = 0.5;
const N = 128;
const CHUNK = CELL * N;
/** Anything lower than this over the ground is not a roof (benches, walls and terraces have their own hitboxes). */
const MIN_ROOF = 2.6;

interface Chunk {
  /** Highest surface over each cell; -Infinity where there is none. */
  top: Float32Array;
  /** Lowest surface over your head: the underside of a canopy. -Infinity inside a building, which is solid all the way down. */
  low: Float32Array;
}

/**
 * How high every roof is, for anyone who leaves the ground (the jet pack, the web). It is read off the
 * drawn buildings themselves, a chunk at a time as it is needed, so you land on exactly what you see.
 */
export class RoofMap {
  private readonly chunks = new Map<string, Chunk>();

  constructor(
    private readonly geo: CampusGeo,
    /** Roots of everything built near a place. */
    private readonly roots: () => THREE.Object3D[]
  ) {}

  /** Something new was built around (x, z): measure it again when next asked. */
  invalidate(x: number, z: number, reach: number) {
    for (const key of [...this.chunks.keys()]) {
      const [i, j] = key.split(',').map(Number);
      if (Math.abs((i + 0.5) * CHUNK - x) < reach + CHUNK / 2 && Math.abs((j + 0.5) * CHUNK - z) < reach + CHUNK / 2) this.chunks.delete(key);
    }
  }

  /** Height of the roof over (x, z), or -Infinity. */
  top(x: number, z: number): number {
    const [c, k] = this.at(x, z);
    return c.top[k];
  }

  /** The underside of whatever hangs over (x, z); Infinity under open sky. */
  ceiling(x: number, z: number): number {
    const [c, k] = this.at(x, z);
    return c.top[k] === -Infinity ? Infinity : c.low[k];
  }

  /** Is (x, y, z) inside a building or a canopy? */
  solid(x: number, y: number, z: number): boolean {
    const [c, k] = this.at(x, z);
    return y < c.top[k] && y > c.low[k];
  }

  private at(x: number, z: number): [Chunk, number] {
    const i = Math.floor(x / CHUNK), j = Math.floor(z / CHUNK);
    const key = `${i},${j}`;
    let c = this.chunks.get(key);
    if (!c) this.chunks.set(key, (c = this.build(i * CHUNK, j * CHUNK)));
    const cx = Math.min(N - 1, Math.floor((x - i * CHUNK) / CELL));
    const cz = Math.min(N - 1, Math.floor((z - j * CHUNK) / CELL));
    return [c, cz * N + cx];
  }

  private build(x0: number, z0: number): Chunk {
    const top = new Float32Array(N * N).fill(-Infinity);
    const low = new Float32Array(N * N).fill(Infinity);
    const ground = new Float32Array(N * N);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) ground[j * N + i] = this.geo.getElevation(x0 + (i + 0.5) * CELL, z0 + (j + 0.5) * CELL) + MIN_ROOF;

    const box = new THREE.Box3();
    const v = new THREE.Vector3();
    const visit = (o: THREE.Object3D) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && !(m as THREE.InstancedMesh).isInstancedMesh) {
        const g = m.geometry;
        if (!g.boundingBox) g.computeBoundingBox();
        m.updateWorldMatrix(true, false);
        box.copy(g.boundingBox!).applyMatrix4(m.matrixWorld);
        if (box.max.x > x0 && box.min.x < x0 + CHUNK && box.max.z > z0 && box.min.z < z0 + CHUNK) this.raster(m, x0, z0, v, ground, top, low);
      }
      for (const c of o.children) visit(c);
    };
    for (const r of this.roots()) visit(r);

    // Inside a building's own walls it is solid from the roof to the ground, except along an archway
    const region = this.geo.region;
    const walls = this.geo.colliders.filter((c) => c.topY === undefined && c.name !== 'water' && c.maxX > x0 && c.minX < x0 + CHUNK && c.maxZ > z0 && c.minZ < z0 + CHUNK);
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const k = j * N + i;
        if (top[k] === -Infinity) continue;
        const x = x0 + (i + 0.5) * CELL, z = z0 + (j + 0.5) * CELL;
        const inside = (c: { polygon: [number, number][] }) => pointInPolygon(x, z, c.polygon);
        if (region?.inPassage(x, z, 0)) continue;
        if (walls.some(inside) || region?.solidsNear(x, z).some((c) => c.name !== 'water' && inside(c))) low[k] = -Infinity;
      }
    return { top, low };
  }

  private raster(m: THREE.Mesh, x0: number, z0: number, v: THREE.Vector3, ground: Float32Array, top: Float32Array, low: Float32Array) {
    const pos = m.geometry.attributes.position as THREE.BufferAttribute;
    const idx = m.geometry.index;
    const n = idx ? idx.count : pos.count;
    const w = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
      w[i * 3] = (v.x - x0) / CELL - 0.5;
      w[i * 3 + 1] = v.y;
      w[i * 3 + 2] = (v.z - z0) / CELL - 0.5;
    }
    for (let t = 0; t + 2 < n; t += 3) {
      const a = (idx ? idx.getX(t) : t) * 3, b = (idx ? idx.getX(t + 1) : t + 1) * 3, c = (idx ? idx.getX(t + 2) : t + 2) * 3;
      const ax = w[a], az = w[a + 2], bx = w[b], bz = w[b + 2], cx = w[c], cz = w[c + 2];
      const i0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx))), i1 = Math.min(N - 1, Math.floor(Math.max(ax, bx, cx)));
      if (i0 > i1) continue;
      const j0 = Math.max(0, Math.ceil(Math.min(az, bz, cz))), j1 = Math.min(N - 1, Math.floor(Math.max(az, bz, cz)));
      if (j0 > j1) continue;
      const d = (bx - ax) * (cz - az) - (cx - ax) * (bz - az);
      if (Math.abs(d) < 1e-6) continue; // a wall, seen from above
      for (let j = j0; j <= j1; j++)
        for (let i = i0; i <= i1; i++) {
          const u = ((i - ax) * (cz - az) - (cx - ax) * (j - az)) / d;
          const s = ((bx - ax) * (j - az) - (i - ax) * (bz - az)) / d;
          if (u < -1e-4 || s < -1e-4 || u + s > 1.0001) continue;
          const y = w[a + 1] + u * (w[b + 1] - w[a + 1]) + s * (w[c + 1] - w[a + 1]);
          const k = j * N + i;
          if (y < ground[k]) continue;
          if (y > top[k]) top[k] = y;
          if (y < low[k]) low[k] = y;
        }
    }
  }
}
