import * as THREE from 'three';
import type { Vec2 } from '../types';
import { pointInPolygon } from './geo';

/**
 * Cuts real holes in walls behind see-through glass. The landmark builders hang window panes just in front of solid
 * brick or stone, which was fine while the panes were painted; now you would look at the brick. This finds every
 * clear pane from its texture and trims away the solid wall right behind it.
 */

interface Opening {
  /** Plane: outward normal (horizontal) and distance */
  nx: number; nz: number; d: number;
  /** Extent along the wall and in height */
  s0: number; s1: number; y0: number; y1: number;
  /** A door leaf: clear the frame box and wall right at it, on either side */
  door?: boolean;
}

/** How far behind the glass a parallel wall still counts as "behind the window", metres. Bays stand proud of theirs. */
const DEPTH = 1.7;
const CLEAR = 158; // of 255: the glass pass's alpha threshold

type Tri = { p: THREE.Vector3[]; uv: THREE.Vector2[] };

function* triangles(g: THREE.BufferGeometry): Generator<Tri> {
  const pos = g.attributes.position, uv = g.attributes.uv, ix = g.index;
  const n = ix ? ix.count : pos.count;
  for (let i = 0; i + 2 < n; i += 3) {
    const id = [0, 1, 2].map((k) => (ix ? ix.getX(i + k) : i + k));
    yield { p: id.map((k) => new THREE.Vector3().fromBufferAttribute(pos, k)), uv: id.map((k) => new THREE.Vector2().fromBufferAttribute(uv as THREE.BufferAttribute, k)) };
  }
}

function alphaOf(map: THREE.Texture): (u: number, v: number) => number {
  const c = map.image as HTMLCanvasElement;
  const data = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
  return (u, v) => {
    const x = Math.min(c.width - 1, Math.floor((u - Math.floor(u)) * c.width));
    const y = Math.min(c.height - 1, Math.floor((1 - (v - Math.floor(v))) * c.height));
    return data[(y * c.width + x) * 4 + 3];
  };
}

function clearPart(t: Tri, alpha: (u: number, v: number) => number): Opening | null {
  const [a, b, c] = t.p;
  const n = new THREE.Vector3().crossVectors(b.clone().sub(a), c.clone().sub(a));
  const area = n.length();
  if (area < 0.02) return null;
  n.divideScalar(area);
  if (Math.abs(n.y) > 0.05) return null;
  const l = Math.hypot(n.x, n.z), nx = n.x / l, nz = n.z / l;
  const o: Opening = { nx, nz, d: a.x * nx + a.z * nz, s0: Infinity, s1: -Infinity, y0: Infinity, y1: -Infinity };
  const N = 18;
  for (let i = 0; i <= N; i++) for (let j = 0; i + j <= N; j++) {
    const u = i / N, v = j / N, w = 1 - u - v;
    if (alpha(t.uv[0].x * w + t.uv[1].x * u + t.uv[2].x * v, t.uv[0].y * w + t.uv[1].y * u + t.uv[2].y * v) > CLEAR) continue;
    const x = a.x * w + b.x * u + c.x * v, y = a.y * w + b.y * u + c.y * v, z = a.z * w + b.z * u + c.z * v;
    const s = -x * nz + z * nx;
    o.s0 = Math.min(o.s0, s);
    o.s1 = Math.max(o.s1, s);
    o.y0 = Math.min(o.y0, y);
    o.y1 = Math.max(o.y1, y);
  }
  return o.s1 - o.s0 > 0.08 && o.y1 - o.y0 > 0.08 ? o : null;
}

/** A corner with everything the mesh stores for it, so cut edges keep their texture and shading. */
type Corner = number[];

/** The part of a polygon on one side of a line: keep where f(corner) >= 0. */
function clip(poly: Corner[], f: (c: Corner) => number): Corner[] {
  const out: Corner[] = [];
  poly.forEach((a, i) => {
    const b = poly[(i + 1) % poly.length];
    const fa = f(a), fb = f(b);
    if (fa >= 0) out.push(a);
    if (fa >= 0 !== fb >= 0) {
      const t = fa / (fa - fb);
      out.push(a.map((v, k) => v + (b[k] - v) * t));
    }
  });
  return out;
}

export function cutOpenings(root: THREE.Object3D, keep: ReadonlySet<THREE.Material>, door: THREE.Material) {
  const depth = (root.userData.glassDepth as number | undefined) ?? DEPTH;
  root.updateMatrixWorld(true);
  const meshes: THREE.Mesh[] = [];
  root.traverse((o) => (o as THREE.Mesh).isMesh && meshes.push(o as THREE.Mesh));
  const groupsOf = (m: THREE.Mesh) => {
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    const count = (m.geometry.index ?? m.geometry.attributes.position).count;
    return m.geometry.groups.length && Array.isArray(m.material) ? m.geometry.groups.map((g) => ({ start: g.start, end: g.start + g.count, mat: mats[g.materialIndex ?? 0] })) : [{ start: 0, end: count, mat: mats[0] }];
  };

  const byWall = new Map<string, Opening[]>();
  const key = (nx: number, nz: number, k = 0) => String(Math.round((Math.atan2(nz, nx) / Math.PI) * 60 + 120 + k) % 120);
  const readers = new Map<THREE.Texture, (u: number, v: number) => number>();
  for (const m of meshes) {
    const groups = groupsOf(m);
    if (!groups.some((g) => g.mat.userData.glassPass || g.mat === door)) continue;
    const g = m.geometry.clone().applyMatrix4(m.matrixWorld);
    let i = 0;
    for (const t of triangles(g)) {
      const mat = groups.find((q) => i >= q.start && i < q.end)?.mat as THREE.MeshStandardMaterial | undefined;
      i += 3;
      if (mat === door) {
        const o = clearPart(t, () => 0);
        // The leaf without its frame; the narrow sides of the door box are not openings
        if (o && o.s1 - o.s0 > 0.7 && o.y1 - o.y0 > 1.2) {
          const w = { ...o, s0: o.s0 + 0.1, s1: o.s1 - 0.1, y0: o.y0 + 0.04, y1: o.y1 - 0.1, door: true };
          const list = byWall.get(key(o.nx, o.nz));
          if (list) list.push(w);
          else byWall.set(key(o.nx, o.nz), [w]);
        }
        continue;
      }
      if (!mat?.userData.glassPass || !mat.map) continue;
      let alpha = readers.get(mat.map);
      if (!alpha) readers.set(mat.map, (alpha = alphaOf(mat.map)));
      const o = clearPart(t, alpha);
      if (!o) continue;
      const list = byWall.get(key(o.nx, o.nz));
      if (list) list.push(o);
      else byWall.set(key(o.nx, o.nz), [o]);
    }
  }
  if (!byWall.size) return;
  // The two triangles of a pane found the same opening twice: join them
  for (const [k, list] of byWall) {
    const out: Opening[] = [];
    for (const o of list) {
      const p = out[out.length - 1];
      if (p && !p.door === !o.door && Math.abs(p.d - o.d) < 0.02 && p.nx * o.nx + p.nz * o.nz > 0.9995 && o.s0 < p.s1 + 0.02 && o.s1 > p.s0 - 0.02 && o.y0 < p.y1 + 0.02 && o.y1 > p.y0 - 0.02 && Math.abs(o.y1 - p.y1) + Math.abs(o.y0 - p.y0) < 0.5) {
        p.s0 = Math.min(p.s0, o.s0);
        p.s1 = Math.max(p.s1, o.s1);
        p.y0 = Math.min(p.y0, o.y0);
        p.y1 = Math.max(p.y1, o.y1);
      } else out.push({ ...o });
    }
    byWall.set(k, out);
  }

  for (const m of meshes) {
    const groups = groupsOf(m);
    if (groups.every((g) => keep.has(g.mat))) continue;
    if (!m.matrixWorld.equals(new THREE.Matrix4())) continue; // walls are all built in world metres
    const flat = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry;
    const names = Object.keys(flat.attributes);
    const attrs = names.map((n) => flat.attributes[n] as THREE.BufferAttribute);
    const out: number[][] = names.map(() => []);
    const newGroups: { start: number; count: number; index: number }[] = [];
    let changed = false, written = 0;
    const emit = (c: Corner) => {
      let k = 0;
      attrs.forEach((a, i) => {
        for (let j = 0; j < a.itemSize; j++) out[i].push(c[k++]);
      });
      written++;
    };
    const pi = names.indexOf('position');
    const po = attrs.slice(0, pi).reduce((s, a) => s + a.itemSize, 0);
    const X = (c: Corner) => c[po], Y = (c: Corner) => c[po + 1], Z = (c: Corner) => c[po + 2];
    groups.forEach((gr, gi) => {
      const start = written;
      for (let i = gr.start; i < gr.end; i += 3) {
        const tri: Corner[] = [0, 1, 2].map((k) => attrs.flatMap((a) => Array.from({ length: a.itemSize }, (_, j) => a.array[(i + k) * a.itemSize + j] as number)));
        let pieces: Corner[][] = [tri];
        if (!keep.has(gr.mat)) {
          const [a, b, c] = tri;
          let nx = (Y(b) - Y(a)) * (Z(c) - Z(a)) - (Z(b) - Z(a)) * (Y(c) - Y(a));
          const ny = (Z(b) - Z(a)) * (X(c) - X(a)) - (X(b) - X(a)) * (Z(c) - Z(a));
          let nz = (X(b) - X(a)) * (Y(c) - Y(a)) - (Y(b) - Y(a)) * (X(c) - X(a));
          const l = Math.hypot(nx, nz);
          if (l > 1e-6 && Math.abs(ny) < l * 0.05) {
            nx /= l;
            nz /= l;
            const y0 = Math.min(Y(a), Y(b), Y(c)), y1 = Math.max(Y(a), Y(b), Y(c));
            const cand = [-1, 0, 1].flatMap((k) => [...(byWall.get(key(nx, nz, k)) ?? []), ...(byWall.get(key(-nx, -nz, k)) ?? [])]);
            const S = (q: Corner) => -X(q) * nz0 + Z(q) * nx0;
            let nx0 = 0, nz0 = 0;
            const hit: Opening[] = [];
            for (const o of cand) {
              if (o.y1 <= y0 || o.y0 >= y1 || Math.abs(nx * o.nx + nz * o.nz) < 0.985) continue;
              const behind = o.d - (X(a) * o.nx + Z(a) * o.nz);
              if (o.door ? Math.abs(behind) > 0.32 : behind < 0.012 || behind > (o.s1 - o.s0 < 0.6 ? Math.min(depth, 0.5) : depth)) continue; // (the thin side of a glass bay opens nothing beyond itself)
              nx0 = o.nx;
              nz0 = o.nz;
              const sa = [S(a), S(b), S(c)];
              if (Math.max(...sa) > o.s0 && Math.min(...sa) < o.s1) hit.push(o);
            }
            if (hit.length) {
              // Cut along whole grid lines, so neighbouring pieces share their corners and no hairline cracks open up
              nx0 = hit[0].nx;
              nz0 = hit[0].nz;
              const lines = (v: number[]) => v.sort((p, q) => p - q).filter((x, k, all) => !k || x - all[k - 1] > 0.004);
              for (const s of lines(hit.flatMap((o) => [o.s0, o.s1]))) pieces = pieces.flatMap((p) => [clip(p, (q) => s - S(q)), clip(p, (q) => S(q) - s)]).filter((p) => p.length > 2);
              for (const y of lines(hit.flatMap((o) => [o.y0, o.y1]))) pieces = pieces.flatMap((p) => [clip(p, (q) => y - Y(q)), clip(p, (q) => Y(q) - y)]).filter((p) => p.length > 2);
              pieces = pieces.filter((p) => {
                const s = p.reduce((m, q) => m + S(q), 0) / p.length, y = p.reduce((m, q) => m + Y(q), 0) / p.length;
                return !hit.some((o) => s > o.s0 && s < o.s1 && y > o.y0 && y < o.y1);
              });
              changed = true;
            }
          }
        }
        for (const p of pieces) for (let k = 1; k + 1 < p.length; k++) {
          emit(p[0]);
          emit(p[k]);
          emit(p[k + 1]);
        }
      }
      newGroups.push({ start, count: written - start, index: m.geometry.groups[gi]?.materialIndex ?? 0 });
    });
    if (!changed) continue;
    const g = new THREE.BufferGeometry();
    names.forEach((n, i) => g.setAttribute(n, new THREE.Float32BufferAttribute(out[i], attrs[i].itemSize)));
    if (Array.isArray(m.material)) for (const q of newGroups) g.addGroup(q.start, q.count, q.index);
    m.geometry = g;
  }
}

/**
 * Takes out walls that stand inside a building. The dorms are modelled as several blocks pushed together, and the
 * faces where they touch were never seen until the windows became clear.
 */
export function dropInnerWalls(root: THREE.Object3D, keep: ReadonlySet<THREE.Material>) {
  const info = root.userData.inside as { floors: number[]; top: number; outline: Vec2[]; low?: { outline: Vec2[] }; high?: { outline: Vec2[] } } | undefined;
  if (!info) return;
  const rings = [info.outline, info.low?.outline, info.high?.outline].filter((r): r is Vec2[] => !!r);
  const within = (x: number, z: number) =>
    rings.every((r) => pointInPolygon(x, z, r) && r.every((a, i) => {
      const b = r[(i + 1) % r.length], dx = b[0] - a[0], dz = b[1] - a[1];
      const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
      return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t) > 0.4;
    }));
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || Array.isArray(m.material) || keep.has(m.material) || !(m.material as THREE.MeshStandardMaterial).map) return;
    const g = m.geometry, pos = g.attributes.position, ix = g.index;
    const n = ix ? ix.count : pos.count, left: number[] = [];
    const at = (i: number) => (ix ? ix.getX(i) : i);
    for (let i = 0; i < n; i += 3) {
      const id = [at(i), at(i + 1), at(i + 2)];
      const x = id.map((k) => pos.getX(k)), y = id.map((k) => pos.getY(k)), z = id.map((k) => pos.getZ(k));
      const ux = x[1] - x[0], uy = y[1] - y[0], uz = z[1] - z[0], vx = x[2] - x[0], vy = y[2] - y[0], vz = z[2] - z[0];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const upright = Math.abs(ny) < 0.05 * Math.hypot(nx, nz);
      const mean = (v: number[]) => (v[0] + v[1] + v[2]) / 3;
      if (upright && Math.max(...y) < info.top + 1.2 && within(mean(x), mean(z))) continue;
      left.push(...id);
    }
    if (left.length === n) return;
    const h = g.clone();
    h.setIndex(left);
    m.geometry = h;
  });
}
