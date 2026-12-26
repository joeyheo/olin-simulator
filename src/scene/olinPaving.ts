import { OLIN_PLANS } from '../data/olinPlans';
import { reachGlass } from './olinLayout';
import { ensureClockwiseXZ, offsetPolygonOutward } from './landmarks/util';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ASPHALT_WAYS, BALLFIELD, LOT_A_CANOPIES, OLIN_GROUND, O_WALKS, REPLACED_WAYS, WAY_WIDTHS, type GroundShape } from '../data/olinGround';
import type { Vec2 } from '../types';
import { CampusGeo, distToSegmentSq, mulberry32, pointInPolygon } from './geo';
import { paintGround, type PaintMap } from './groundPaint';
import { ovalCurb } from './ovalLandscape';
import { terrainMeshHeight } from './terrain';

/** Square painted finely enough to stand on: the academic core, the halls, Lots A and B. */
export const CORE_RECT = { x: -246, z: -124, w: 424, d: 312 };

/** Olin Way from the halls down to the main entrance on Great Plain Avenue, painted finely too. */
const DRIVE_RECT = { x: -130, z: 187, w: 196, d: 333 };

const shapeCache = new WeakMap<CampusGeo, GroundShape[]>();

/** Everything paved inside Olin's own ground, in painting order. */
export function olinShapes(geo: CampusGeo): GroundShape[] {
  const cached = shapeCache.get(geo);
  if (cached) return cached;
  const out: GroundShape[] = [];
  const d = geo.data;
  if (geo.region) {
    for (const r of geo.region.data.roads) if (!r.b) out.push({ s: 'oldAsphalt', line: r.p, w: r.w, curve: true });
    for (const r of geo.region.data.paths) if (!r.b) out.push({ s: 'concrete', line: r.p, w: r.w, curve: true });
  }
  for (const a of d.areas) {
    if (a.kind === 'parking' && a.id !== '42527159') out.push({ s: a.id === '42527204' ? 'oldAsphalt' : 'asphalt', poly: a.polygon });
    if (a.kind === 'tennis') out.push({ s: 'court', poly: a.polygon });
  }
  for (const p of d.paths) {
    if (REPLACED_WAYS.has(p.id)) continue;
    if (p.kind === 'steps') {
      const [a, b] = [p.points[0], p.points[p.points.length - 1]];
      if (Math.abs(geo.getElevation(...a) - geo.getElevation(...b)) >= 0.35) continue; // built as real steps
    }
    const dirt = p.kind === 'track' || p.kind === 'path';
    out.push({ s: dirt ? 'mulch' : ASPHALT_WAYS.has(p.id) ? 'oldAsphalt' : 'concrete', line: p.points, w: WAY_WIDTHS[p.id] ?? p.width, curve: true });
  }
  for (const r of d.roads) {
    if (REPLACED_WAYS.has(r.id)) continue;
    const old = r.kind !== 'service' || r.name === 'East Drive';
    // Beyond Olin's own lanes the road carries on in the regional map, in one colour
    const [mx, mz] = r.points[r.points.length >> 1];
    const own = mx > CORE_RECT.x && mx < CORE_RECT.x + CORE_RECT.w && mz > CORE_RECT.z && mz < CORE_RECT.z + CORE_RECT.d;
    out.push({ s: old || !own ? 'oldAsphalt' : 'asphalt', line: r.points, w: WAY_WIDTHS[r.id] ?? Math.max(r.width, 5), curve: true });
  }
  // Neighbours' lots go over the driving aisles mapped through them: it is all one tarmac
  for (const a of d.areas) if (a.kind === 'parking' && a.id !== '42527159' && a.id !== '42527204' && a.center[1] < CORE_RECT.z) out.push({ s: 'asphalt', poly: a.polygon });
  out.push(...OLIN_GROUND, { s: 'grass', poly: ovalCurb(geo).curb }, ...O_WALKS);
  const joined = [...joinPaths(out), ...BALLFIELD];
  shapeCache.set(geo, joined);
  return joined;
}

const widthAt = (s: GroundShape, i: number) => (Array.isArray(s.w) ? s.w[i] : (s.w ?? 2.6));

/**
 * Where a path ends on another one, tuck its round end under the other instead of leaving a blob on top or poking
 * out of the far side; where it stops just short, carry it on until they meet.
 */
function joinPaths(shapes: GroundShape[]): GroundShape[] {
  const out = shapes.map((s) => (s.line ? { ...s, line: s.line.map((p): Vec2 => [p[0], p[1]]) } : s));
  const patches = new Map<number, GroundShape[]>();
  out.forEach((a, i) => {
    if (!a.line) return;
    for (const e of [0, a.line.length - 1]) {
      const p = a.line[e];
      const in1 = a.line[e === 0 ? 1 : e - 1], il = Math.hypot(in1[0] - p[0], in1[1] - p[1]) || 1;
      let covered = false;
      let best = 3.2, host = -1, q: Vec2 = p, dir: Vec2 = [1, 0], w = 0;
      out.forEach((o, j) => {
        if (j === i || !o.line) return;
        for (let k = 0; k + 1 < o.line.length; k++) {
          const u = o.line[k], v = o.line[k + 1], dx = v[0] - u[0], dz = v[1] - u[1], l = Math.hypot(dx, dz);
          if (l < 0.01) continue;
          const t = Math.max(0, Math.min(1, ((p[0] - u[0]) * dx + (p[1] - u[1]) * dz) / (l * l)));
          const c: Vec2 = [u[0] + dx * t, u[1] + dz * t];
          const hw = widthAt(o, t < 0.5 ? k : k + 1), d = Math.hypot(p[0] - c[0], p[1] - c[1]) - hw / 2;
          // Two ends meeting nose to nose need no help
          const nose = (k === 0 && t === 0) || (k + 2 === o.line.length && t === 1);
          // Nor does one that runs along inside another
          const along = Math.abs((in1[0] - p[0]) * dx + (in1[1] - p[1]) * dz) / (il * l) > 0.88;
          if ((nose || along) && d <= 0) covered = true;
          else if (d < best) {
            best = d;
            host = j;
            q = c;
            dir = [dx / l, dz / l];
            w = hw;
          }
        }
      });
      if (host < 0 || (covered && best > 0)) continue;
      const aw = widthAt(a, e);
      if (best > 0) a.line[e] = q;
      // Pull the end back so its round cap stays inside the host
      const n = a.line[e === 0 ? 1 : e - 1], end = a.line[e];
      const l = Math.hypot(n[0] - end[0], n[1] - end[1]), back = Math.min(l * 0.5, Math.max(0, aw / 2 - w / 2 + 0.15));
      if (l > 0.1) a.line[e] = [end[0] + ((n[0] - end[0]) / l) * back, end[1] + ((n[1] - end[1]) / l) * back];
      const o = out[host];
      if (o.s === a.s || host > i) continue;
      const r = Math.max(aw * 0.75, 0.6);
      const list = patches.get(i) ?? [];
      list.push({ s: o.s, line: [[q[0] - dir[0] * r, q[1] - dir[1] * r], [q[0] + dir[0] * r, q[1] + dir[1] * r]], w });
      patches.set(i, list);
    }
  });
  return out.flatMap((s, i) => [s, ...(patches.get(i) ?? [])]);
}

const ENTERABLE = new Set(OLIN_PLANS.map((p) => p.id));

export function olinGroundMaps(geo: CampusGeo, all: { x: number; z: number; w: number; d: number }): { all: PaintMap; core: PaintMap; drive: PaintMap } {
  const small = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
  const shapes = olinShapes(geo);
  return {
    all: paintGround(all.x, all.z, all.w, all.d, small ? 1024 : 2048, shapes),
    drive: paintGround(DRIVE_RECT.x, DRIVE_RECT.z, DRIVE_RECT.w, DRIVE_RECT.d, small ? 768 : 1536, shapes),
    core: paintGround(CORE_RECT.x, CORE_RECT.z, CORE_RECT.w, CORE_RECT.d, small ? 2048 : 4096, shapes, undefined, geo.data.buildings.filter((b) => ENTERABLE.has(b.id)).map((b) => offsetPolygonOutward(ensureClockwiseXZ(reachGlass(b.id, b.polygon)), -0.35))),
  };
}

/** True when paving comes within `pad` metres of a point. */
export function pavedNear(geo: CampusGeo, x: number, z: number, pad: number): boolean {
  let hit = false;
  for (const s of olinShapes(geo)) {
    if (s.poly) {
      let near = pointInPolygon(x, z, s.poly);
      if (s.s === 'grass') {
        if (near) hit = false;
        continue;
      }
      for (let i = 0; !near && i < s.poly.length; i++) {
        const a = s.poly[i], b = s.poly[(i + 1) % s.poly.length];
        near = distToSegmentSq(x, z, a[0], a[1], b[0], b[1]) < pad * pad;
      }
      if (near) hit = true;
    } else if (s.line) {
      for (let i = 0; i + 1 < s.line.length; i++) {
        const w = Array.isArray(s.w) ? Math.max(s.w[i], s.w[i + 1]) : (s.w ?? 2.6);
        const a = s.line[i], b = s.line[i + 1];
        if (distToSegmentSq(x, z, a[0], a[1], b[0], b[1]) < (w / 2 + pad) ** 2) {
          hit = true;
          break;
        }
      }
    }
  }
  return hit;
}

/** A kerb round a closed outline, mitred at the corners. */
export function kerbRing(geo: CampusGeo, outline: Vec2[], width: number, height: number): THREE.BufferGeometry {
  const pts: Vec2[] = [];
  outline.forEach((a, i) => {
    const b = outline[(i + 1) % outline.length];
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 1.5));
    for (let k = 0; k < n; k++) pts.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  });
  const n = pts.length;
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  let run = 0;
  for (let i = 0; i <= n; i++) {
    const p = pts[i % n], a = pts[(i - 1 + n) % n], b = pts[(i + 1) % n];
    const u1: Vec2 = unit(p, a), u2: Vec2 = unit(b, p);
    let nx = -(u1[1] + u2[1]), nz = u1[0] + u2[0];
    const l = Math.hypot(nx, nz) || 1;
    nx /= l;
    nz /= l;
    const m = width / 2 / Math.max(0.5, nx * -u2[1] + nz * u2[0]);
    const y = terrainMeshHeight(geo, p[0], p[1]);
    for (const [q, h] of [[-1, -0.2], [-1, height], [1, height], [1, -0.2]]) {
      pos.push(p[0] + nx * m * q, y + h, p[1] + nz * m * q);
      uv.push(run, h + q);
    }
    if (i) for (let j = 0; j < 3; j++) {
      const o = (i - 1) * 4 + j, r = i * 4 + j;
      idx.push(o, o + 1, r, o + 1, r + 1, r, o, r, o + 1, o + 1, r, r + 1);
    }
    run += Math.hypot(b[0] - p[0], b[1] - p[1]);
  }
  // Both windings are in the list; keep the one that faces out
  const keep: number[] = [];
  const v = (k: number) => new THREE.Vector3(pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]);
  for (let i = 0; i < idx.length; i += 3) {
    const [a, b, c] = [idx[i], idx[i + 1], idx[i + 2]];
    const nrm = v(b).sub(v(a)).cross(v(c).sub(v(a)));
    // Twelve indices to a side, three sides to a step
    const strip = Math.floor(i / 12) % 3;
    const ring = Math.floor(i / 36);
    const mid = v(ring * 4).add(v(ring * 4 + 3)).multiplyScalar(0.5);
    const out = strip === 1 ? new THREE.Vector3(0, 1, 0) : v(ring * 4 + (strip === 0 ? 0 : 3)).sub(mid);
    if (nrm.dot(out) > 0) keep.push(a, b, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(keep);
  const flat = g.toNonIndexed();
  flat.computeVertexNormals();
  return flat;
}

function unit(b: Vec2, a: Vec2): Vec2 {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
}

// ---------------------------------------------------------------- lots: stalls, cars, solar canopies

/** Driving aisles with parking on both sides: lot, the aisle's own way, distance from its middle to the stalls. */
const AISLES: [string, string, number][] = [
  ['42527159', '42527174', 3.1], ['42527159', '42527175', 3.1], ['42527159', '42527182', 3.1], ['42527159', '42527181', 3.1],
  ['42529576', '42529573', 3.2], ['42529576', '42529578', 3.2], ['42529576', '42529577', 3.2],
  ['42529587', '42529565', 3.2], ['42529587', '42529567', 3.2], ['42529587', '42529568', 3.2], ['42529587', '42529569', 3.2], ['42529587', '42529570', 3.2],
  ['42529562', '42529564', 3.2], ['42527204', '28675745', 3.8],
];

interface Stall { x: number; z: number; dx: number; dz: number }

function stalls(geo: CampusGeo): Stall[] {
  const out: Stall[] = [];
  const islands = OLIN_GROUND.filter((s) => s.poly && (s.s === 'grass' || s.s === 'mulch')).map((s) => s.poly!);
  for (const [lot, way, gap] of AISLES) {
    const poly = geo.data.areas.find((a) => a.id === lot)?.polygon;
    const line = geo.data.roads.find((r) => r.id === way)?.points;
    if (!poly || !line) continue;
    for (let i = 0; i + 1 < line.length; i++) {
      const [a, b] = [line[i], line[i + 1]];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const [ux, uz] = unit(b, a);
      for (let s = 6; s < len - 5; s += 2.75)
        for (const q of [-1, 1]) {
          const dx = -uz * q, dz = ux * q;
          const x = a[0] + ux * s + dx * (gap + 2.5), z = a[1] + uz * s + dz * (gap + 2.5);
          const ok = [-2.3, 2.3].every((e) => pointInPolygon(x + dx * e, z + dz * e, poly) && !islands.some((p) => pointInPolygon(x + dx * e, z + dz * e, p)));
          if (ok && !out.some((o) => (o.x - x) ** 2 + (o.z - z) ** 2 < 5.6 && Math.abs(o.dx * dx + o.dz * dz) < 0.9)) out.push({ x, z, dx, dz });
        }
    }
  }
  return out;
}

/** A small hatchback or saloon as three merged parts: paint, glass and trim. */
function carParts(): { body: THREE.BufferGeometry; glass: THREE.BufferGeometry; trim: THREE.BufferGeometry } {
  const loft = (profile: [number, number, number][], sides: number) => {
    // profile: [z, y, half width] round the side view; the skin is pulled in a little at each flank
    const shape = new THREE.Shape(profile.map(([z, y]) => new THREE.Vector2(z, y)));
    const g = new THREE.ExtrudeGeometry(shape, { depth: sides * 2 - 0.16, bevelEnabled: true, bevelSize: 0.07, bevelThickness: 0.08, bevelSegments: 2, curveSegments: 6 });
    g.translate(0, 0, -sides + 0.08);
    g.rotateY(-Math.PI / 2);
    return g;
  };
  const body = mergeGeometries([
    loft([[-2.12, 0.42, 0], [-2.16, 0.72, 0], [-1.98, 0.92, 0], [-0.95, 0.98, 0], [1.35, 1.0, 0], [2.02, 0.94, 0], [2.14, 0.66, 0], [2.1, 0.36, 0], [-2.05, 0.34, 0]], 0.88),
    loft([[-0.42, 1.44, 0], [0.98, 1.46, 0], [1.08, 1.41, 0], [-0.5, 1.39, 0]], 0.62),
  ]);
  const glass = loft([[-1.12, 0.98, 0], [-0.44, 1.42, 0], [1.02, 1.44, 0], [1.66, 1.0, 0]], 0.7);
  const trim: THREE.BufferGeometry[] = [];
  for (const x of [-0.84, 0.84])
    for (const z of [-1.32, 1.3]) {
      const w = new THREE.CylinderGeometry(0.33, 0.33, 0.24, 18);
      w.rotateZ(Math.PI / 2);
      w.translate(x, 0.33, z);
      trim.push(w);
    }
  trim.push(new THREE.BoxGeometry(1.5, 0.1, 0.06).translate(0, 0.5, -2.21), new THREE.BoxGeometry(1.5, 0.1, 0.06).translate(0, 0.5, 2.2));
  return { body, glass, trim: mergeGeometries(trim) };
}

export function buildOlinParking(geo: CampusGeo, group: THREE.Group) {
  const list = stalls(geo);
  const rng = mulberry32(404);
  // Painted lines: one on each side of every stall
  const pos: number[] = [];
  const quad = (x: number, z: number, dx: number, dz: number) => {
    const N = 4, w = 0.055, L = 2.5;
    const at = (t: number, q: number) => {
      const px = x + dx * (t * 2 - 1) * L - dz * w * q, pz = z + dz * (t * 2 - 1) * L + dx * w * q;
      return [px, terrainMeshHeight(geo, px, pz) + 0.012, pz];
    };
    for (let k = 0; k < N; k++) {
      const a = at(k / N, -1), b = at(k / N, 1), c = at((k + 1) / N, -1), d = at((k + 1) / N, 1);
      pos.push(...a, ...b, ...c, ...b, ...d, ...c);
    }
  };
  for (const s of list) for (const q of [-1.375, 1.375]) quad(s.x - s.dz * q, s.z + s.dx * q, s.dx, s.dz);
  const lines = new THREE.BufferGeometry();
  lines.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  lines.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  const lineMesh = new THREE.Mesh(
    lines,
    new THREE.MeshStandardMaterial({ color: '#c9ccca', roughness: 0.9, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })
  );
  lineMesh.receiveShadow = true;
  group.add(lineMesh);

  // Cars, always in a stall. How many and which colours is invented.
  const parked = list.filter((s) => rng() < (s.x > 140 ? 0.62 : s.x < -120 && s.z > -10 ? 0.3 : 0.12));
  const paints = ['#8c2f27', '#2b4a75', '#dcdfe2', '#dcdfe2', '#3a4048', '#1f2226', '#8f979e', '#8f979e', '#46604f'];
  const parts = carParts();
  const mats = {
    body: new THREE.MeshStandardMaterial({ roughness: 0.32, metalness: 0.35 }),
    glass: new THREE.MeshStandardMaterial({ color: '#1d2830', roughness: 0.12, metalness: 0.5 }),
    trim: new THREE.MeshStandardMaterial({ color: '#17191b', roughness: 0.8 }),
  };
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(), f = new THREE.Vector3(), r = new THREE.Vector3(), c = new THREE.Color();
  const inst = (['body', 'glass', 'trim'] as const).map((k) => {
    const i = new THREE.InstancedMesh(parts[k], mats[k], parked.length);
    i.castShadow = k !== 'trim';
    i.receiveShadow = true;
    group.add(i);
    return i;
  });
  parked.forEach((s, i) => {
    const flip = rng() < 0.8 ? 1 : -1;
    const y = (t: number, o: number) => terrainMeshHeight(geo, s.x + s.dx * t - s.dz * o, s.z + s.dz * t + s.dx * o);
    f.set(s.dx * 2.6, y(1.3, 0) - y(-1.3, 0), s.dz * 2.6).multiplyScalar(-flip).normalize();
    up.set(0, 1, 0);
    r.crossVectors(up, f).normalize();
    up.crossVectors(f, r);
    q.setFromRotationMatrix(m.makeBasis(r, up, f));
    m.compose(new THREE.Vector3(s.x, (y(1.3, 0) + y(-1.3, 0)) / 2, s.z), q, new THREE.Vector3(1, 1, 1));
    for (const k of inst) k.setMatrixAt(i, m);
    inst[0].setColorAt(i, c.set(paints[Math.floor(rng() * paints.length)]));
    geo.addSegmentCollider([s.x - s.dx * 2.1, s.z - s.dz * 2.1], [s.x + s.dx * 2.1, s.z + s.dz * 2.1], 1.8, 1.45, 'Car');
  });
  buildCanopies(geo, group);
}

function buildCanopies(geo: CampusGeo, group: THREE.Group) {
  // Photovoltaic modules: dark cells in pale frames, about 1 m x 2 m
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#c3c9ce';
  g.fillRect(0, 0, 128, 256);
  g.fillStyle = '#16233a';
  g.fillRect(4, 4, 120, 248);
  g.strokeStyle = 'rgba(150,170,195,0.35)';
  g.lineWidth = 1;
  for (let i = 1; i < 6; i++) g.strokeRect(4 + i * 20, 4, 0.01, 248);
  for (let i = 1; i < 12; i++) g.strokeRect(4, 4 + i * 20.7, 120, 0.01);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const top: THREE.BufferGeometry[] = [], under: THREE.BufferGeometry[] = [], steel: THREE.BufferGeometry[] = [];
  for (const [a, b, c1, d] of LOT_A_CANOPIES) {
    const L = Math.hypot(d[0] - a[0], d[1] - a[1]), W = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const [ux, uz] = unit(d, a);
    const vx = -uz, vz = ux; // across
    const s = Math.sign((b[0] - a[0]) * vx + (b[1] - a[1]) * vz);
    const mid = (t: number): Vec2 => [(a[0] + b[0]) / 2 + ((d[0] + c1[0] - a[0] - b[0]) / 2) * t, (a[1] + b[1]) / 2 + ((d[1] + c1[1] - a[1] - b[1]) / 2) * t];
    const g0 = geo.getElevation(...mid(0)), g1 = geo.getElevation(...mid(1));
    // The deck runs straight along the lot's own slope, tilted a little across
    const yAt = (t: number, v: number) => g0 + (g1 - g0) * t + 4.9 + v * 0.1;
    const P = (t: number, v: number, dy = 0): [number, number, number] => {
      const [mx, mz] = mid(t);
      return [mx + vx * v * s, yAt(t, v) + dy, mz + vz * v * s];
    };
    const face = (p: [number, number, number][], uvs: number[][], into: THREE.BufferGeometry[], up: boolean) => {
      const geomt = new THREE.BufferGeometry();
      const e1 = [0, 1, 2].map((k) => p[1][k] - p[0][k]), e2 = [0, 1, 2].map((k) => p[2][k] - p[0][k]);
      const ny = e1[2] * e2[0] - e1[0] * e2[2];
      const o = ny > 0 === up ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
      geomt.setAttribute('position', new THREE.Float32BufferAttribute(o.flatMap((k) => p[k]), 3));
      geomt.setAttribute('uv', new THREE.Float32BufferAttribute(o.flatMap((k) => uvs[k]), 2));
      geomt.computeVertexNormals();
      into.push(geomt);
    };
    const h = W / 2, nu = Math.round(L / 1.05), nv = Math.round(W / 2.05);
    const uvs = [[0, 0], [nu, 0], [nu, nv], [0, nv]];
    face([P(0, -h, 0.06), P(1, -h, 0.06), P(1, h, 0.06), P(0, h, 0.06)], uvs, top, true);
    face([P(0, -h), P(1, -h), P(1, h), P(0, h)], uvs, under, false);
    const beam = (p: [number, number, number], q: [number, number, number], w: number, dep: number) => {
      const len = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
      const m = new THREE.Matrix4().lookAt(new THREE.Vector3(...p), new THREE.Vector3(...q), new THREE.Vector3(0, 1, 0));
      const gb = new THREE.BoxGeometry(w, dep, len);
      gb.applyMatrix4(m);
      gb.translate((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2);
      steel.push(gb);
    };
    for (const v of [-h + 0.1, -h / 2, 0, h / 2, h - 0.1]) beam(P(0, v, -0.14), P(1, v, -0.14), 0.09, 0.22);
    const bays = Math.max(2, Math.round(L / 8.6));
    for (let k = 0; k < bays; k++) {
      const t = (k + 0.5) / bays;
      beam(P(t, -h + 0.3, -0.38), P(t, h - 0.3, -0.38), 0.2, 0.32);
      const [x, z] = mid(t);
      const base = terrainMeshHeight(geo, x, z), y = yAt(t, 0) - 0.4;
      steel.push(new THREE.BoxGeometry(0.26, y - base + 0.4, 0.34).translate(x, (y + base - 0.4) / 2, z));
      steel.push(new THREE.CylinderGeometry(0.36, 0.36, 0.9, 16).translate(x, base + 0.35, z));
      geo.addSegmentCollider([x - 0.2, z], [x + 0.2, z], 0.6, 4, 'Canopy post');
    }
  }
  const add = (geos: THREE.BufferGeometry[], mat: THREE.Material) => {
    const mesh = new THREE.Mesh(mergeGeometries(geos), mat);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  };
  add(top, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.22, metalness: 0.35 }));
  add(under, new THREE.MeshStandardMaterial({ color: '#7e858b', roughness: 0.8 }));
  add(steel, new THREE.MeshStandardMaterial({ color: '#a4aaae', roughness: 0.55, metalness: 0.45 }));
}
