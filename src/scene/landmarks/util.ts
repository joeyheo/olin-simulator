import * as THREE from 'three';
import type { Vec2 } from '../../types';

/** Geometry helpers shared by the generic building extruder and every landmark builder. */

export function signedAreaXZ(poly: Vec2[]): number {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, z1] = poly[i];
    const [x2, z2] = poly[(i + 1) % poly.length];
    a += x1 * z2 - x2 * z1;
  }
  return a * 0.5;
}

export function ensureClockwiseXZ(poly: Vec2[]): Vec2[] {
  return signedAreaXZ(poly) < 0 ? [...poly].reverse() : [...poly];
}

export function offsetPolygonOutward(polyCW: Vec2[], offset: number): Vec2[] {
  const n = polyCW.length;
  const out: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    const prev = polyCW[(i - 1 + n) % n];
    const curr = polyCW[i];
    const next = polyCW[(i + 1) % n];

    // Outward normals for CW polygon in XZ: (dz, -dx)
    let n1x = curr[1] - prev[1];
    let n1z = -(curr[0] - prev[0]);
    const l1 = Math.hypot(n1x, n1z) || 1;
    n1x /= l1;
    n1z /= l1;

    let n2x = next[1] - curr[1];
    let n2z = -(next[0] - curr[0]);
    const l2 = Math.hypot(n2x, n2z) || 1;
    n2x /= l2;
    n2z /= l2;

    let bx = n1x + n2x;
    let bz = n1z + n2z;
    const bl = Math.hypot(bx, bz);
    if (bl < 0.25) {
      out.push([curr[0] + n2x * offset, curr[1] + n2z * offset]);
    } else {
      bx /= bl;
      bz /= bl;
      const dot = Math.max(0.65, bx * n2x + bz * n2z);
      const scale = Math.min(Math.abs(offset) * 1.28, Math.abs(offset) / dot) * Math.sign(offset);
      out.push([curr[0] + bx * scale, curr[1] + bz * scale]);
    }
  }
  return out;
}

/** Builds flat polygon slab extruded upward from yBase by thickness (correct XZ mapping). */
export function createPolygonSlab(polyCW: Vec2[], yBase: number, thickness: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  polyCW.forEach(([x, z], idx) => {
    if (idx === 0) shape.moveTo(x, -z);
    else shape.lineTo(x, -z);
  });
  shape.closePath();

  const extrude = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: false,
    curveSegments: 1,
  });
  // ExtrudeGeometry extrudes along +Z. RotateX(-PI/2) sends (x, y, z) -> (x, z, -y)
  // So shape (x, -z) at extrude [0..thickness] maps to world (x, [0..thickness], z)!
  extrude.rotateX(-Math.PI / 2);
  extrude.translate(0, yBase, 0);
  extrude.computeVertexNormals();
  return extrude;
}

/** Wall geometry split into material groups: kindOf(edgeIndex) picks the material slot for each edge. */
export function createGroupedWallsGeometry(
  polyCW: Vec2[],
  yBottom: number,
  yTop: number,
  tileWidth: number,
  tileHeight: number,
  kindOf: (edgeIndex: number) => number,
  kinds: number
): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const geo = new THREE.BufferGeometry();
  const wallH = Math.max(0.5, yTop - yBottom);
  const vMax = wallH / tileHeight;
  let vertexCount = 0;

  for (let k = 0; k < kinds; k++) {
    const start = vertexCount;
    let uCursor = 0;
    for (let i = 0; i < polyCW.length; i++) {
      if (kindOf(i) !== k) continue;
      const [x0, z0] = polyCW[i];
      const [x1, z1] = polyCW[(i + 1) % polyCW.length];
      const dx = x1 - x0;
      const dz = z1 - z0;
      const edgeLen = Math.hypot(dx, dz);
      if (edgeLen < 0.05) continue;
      const nx = dz / edgeLen;
      const nz = -dx / edgeLen;
      const u0 = uCursor;
      const u1 = uCursor + edgeLen / tileWidth;
      uCursor = u1;
      positions.push(x0, yBottom, z0, x1, yTop, z1, x1, yBottom, z1, x0, yBottom, z0, x0, yTop, z0, x1, yTop, z1);
      for (let n = 0; n < 6; n++) normals.push(nx, 0, nz);
      uvs.push(u0, 0, u1, vMax, u1, 0, u0, 0, u0, vMax, u1, vMax);
      vertexCount += 6;
    }
    if (vertexCount > start) geo.addGroup(start, vertexCount - start, k);
  }

  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  return geo;
}

/** Distance from (ox, oz) along (dx, dz) to the first polygon edge it hits. */
export function rayToPolygon(ox: number, oz: number, dx: number, dz: number, poly: Vec2[]): number {
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const [ax, az] = poly[i];
    const [bx, bz] = poly[(i + 1) % poly.length];
    const ex = bx - ax;
    const ez = bz - az;
    const den = dx * ez - dz * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((ax - ox) * ez - (az - oz) * ex) / den;
    const s = ((ax - ox) * dz - (az - oz) * dx) / den;
    if (t > 0.2 && s >= 0 && s <= 1 && t < best) best = t;
  }
  return best;
}

/**
 * West/East Hall signature roof: a quarter-arc standing-seam metal roof that rises from a low
 * eave on one side of the wing to a tall flat-topped gable on the other ("wave" profile),
 * extruded back along the wing. Returns [shell, gable walls].
 */
export function createWaveRoof(
  a: Vec2,
  b: Vec2,
  inward: Vec2,
  depth: number,
  yBase: number,
  rise: number,
  segs = 12
): [THREE.BufferGeometry, THREE.BufferGeometry] {
  const shell: number[] = [];
  const shellUV: number[] = [];
  const walls: number[] = [];
  const wallUV: number[] = [];
  const profile = (t: number) => yBase + 0.4 + rise * Math.sin((t * Math.PI) / 2);
  const P = (t: number, d: number, y: number): [number, number, number] => [
    a[0] + (b[0] - a[0]) * t + inward[0] * d,
    y,
    a[1] + (b[1] - a[1]) * t + inward[1] * d,
  ];
  const edgeLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
  for (let i = 0; i < segs; i++) {
    const t0 = i / segs;
    const t1 = (i + 1) / segs;
    const y0 = profile(t0);
    const y1 = profile(t1);
    const p00 = P(t0, -0.6, y0);
    const p10 = P(t1, -0.6, y1);
    const p01 = P(t0, depth + 0.6, y0);
    const p11 = P(t1, depth + 0.6, y1);
    shell.push(...p00, ...p10, ...p11, ...p00, ...p11, ...p01);
    const u0 = (t0 * edgeLen) / 4;
    const u1 = (t1 * edgeLen) / 4;
    shellUV.push(u0, 0, u1, 0, u1, depth / 4, u0, 0, u1, depth / 4, u0, depth / 4);
    // Gable infill on both ends, from the flat roof up to the curve
    for (const d of [0, depth]) {
      const q0 = P(t0, d, yBase);
      const q1 = P(t1, d, yBase);
      const r0 = P(t0, d, y0);
      const r1 = P(t1, d, y1);
      walls.push(...q0, ...q1, ...r1, ...q0, ...r1, ...r0);
      wallUV.push(u0, 0, u1, 0, u1, (y1 - yBase) / 7, u0, 0, u1, (y1 - yBase) / 7, u0, (y0 - yBase) / 7);
    }
  }
  // Tall back wall under the high end of the arc
  const yTop = profile(1);
  const s0 = P(1, 0, yBase);
  const s1 = P(1, depth, yBase);
  const s2 = P(1, depth, yTop);
  const s3 = P(1, 0, yTop);
  walls.push(...s0, ...s1, ...s2, ...s0, ...s2, ...s3);
  wallUV.push(0, 0, depth / 10, 0, depth / 10, (yTop - yBase) / 7, 0, 0, depth / 10, (yTop - yBase) / 7, 0, (yTop - yBase) / 7);

  const g1 = new THREE.BufferGeometry();
  g1.setAttribute('position', new THREE.Float32BufferAttribute(shell, 3));
  g1.setAttribute('uv', new THREE.Float32BufferAttribute(shellUV, 2));
  g1.computeVertexNormals();
  const g2 = new THREE.BufferGeometry();
  g2.setAttribute('position', new THREE.Float32BufferAttribute(walls, 3));
  g2.setAttribute('uv', new THREE.Float32BufferAttribute(wallUV, 2));
  g2.computeVertexNormals();
  return [g1, g2];
}

export interface EdgeInfo {
  /** Edge start and end (clockwise footprint). */
  p: Vec2;
  q: Vec2;
  len: number;
  /** Outward unit normal in XZ. */
  nx: number;
  nz: number;
  /** Edge midpoint. */
  mx: number;
  mz: number;
  /** True when the edge is within 80 m of the O's centre and faces it. */
  facesOval: boolean;
}

export function computeEdges(polyCW: Vec2[], oval: Vec2): EdgeInfo[] {
  const [ovalX, ovalZ] = oval;
  return polyCW.map((p, i) => {
    const q = polyCW[(i + 1) % polyCW.length];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    const nx = (q[1] - p[1]) / len;
    const nz = -(q[0] - p[0]) / len;
    const mx = (p[0] + q[0]) / 2;
    const mz = (p[1] + q[1]) / 2;
    const toOx = ovalX - mx;
    const toOz = ovalZ - mz;
    const dO = Math.hypot(toOx, toOz) || 1;
    const facesOval = dO < 80 && (nx * toOx + nz * toOz) / dO > 0.5;
    return { p, q, len, nx, nz, mx, mz, facesOval };
  });
}

/** A box of size (w, h, d) centred at (x, y, z), turned so its local +Z faces along the normal (nx, nz). */
export function orientedBox(w: number, h: number, d: number, x: number, y: number, z: number, nx: number, nz: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  g.rotateY(Math.atan2(nx, nz));
  g.translate(x, y, z);
  return g;
}
