import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { SeasonPreset, Vec2 } from '../types';
import { CampusGeo, distToSegmentSq, markSolid, pointInPolygon } from './geo';
import { terrainMeshHeight } from './terrain';

/**
 * The O: Olin's central oval green and its immediate edges, rebuilt from photos
 * (Wikimedia "Olin Center Sunset", Perry Dean project photos of the Academic Center and Campus Center porch).
 *
 * - a grass ellipse edged by a continuous low granite curb, openings where the lawn paths cross
 * - rectangular granite seat blocks straddling the curb, every other one with a small LED on its outer face
 * - a wide ring of buff herringbone pavers running out to the building faces, bordered at the curb
 *   by a red-brown brick band, with brick inlay lines across it
 * - red Japanese maples and a few honey locusts in mulch rings on the lawn
 * - slim grey pole lamps with disc heads where the walks leave the O
 * - a low curved dark fieldstone retaining wall in front of Milas Hall
 *
 * Everything is a handful of draw calls: two paving meshes, one curb, instanced blocks, trees and lamps.
 */

export interface OvalLandscape {
  /** Japanese maple canopies (one instance per tree); recoloured per season by the caller. */
  mapleCanopy: THREE.InstancedMesh;
  /** Small LEDs in the seat blocks; emissive is driven by the night factor. */
  uplightMat: THREE.MeshStandardMaterial;
  /** Warm point lights in the O lamps. */
  lampLights: THREE.PointLight[];
  setSeason(season: SeasonPreset): void;
}

// Distances in metres, measured outward from the curb line
const CURB_INSET = 1.4; // curb sits this far inside the OSM ring footway centreline
const CURB_W = 0.42;
const CURB_H = 0.26; // above the pavers
const PAVE_Y = 0.2; // pavers sit this far above the ground (same as the walkway ribbons)
const BAND_W = 0.75; // brick band along the curb
const PAVE_MAX = 10.5; // pavers run out to the building faces, at most this far
const SAMPLES = 180;

// ---------------------------------------------------------------- textures

function canvasTex(size: number, draw: (g: CanvasRenderingContext2D, s: number) => void, repeat = true) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d')!, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** Small deterministic hash in [0, 1). */
function hash(a: number, b: number) {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/** Buff concrete pavers (0.2 x 0.1 m) in a 90-degree herringbone; the tile spans 3.2 m. */
function herringboneTexture() {
  const U = 32; // tile is 32 x 32 brick-width units
  return canvasTex(512, (g, s) => {
    const px = s / U;
    g.fillStyle = '#b09c80'; // joints
    g.fillRect(0, 0, s, s);
    const brick = (x: number, y: number, w: number, h: number, seed: number) => {
      const v = hash(seed, x * 3 + y);
      const l = 66 + v * 10;
      g.fillStyle = `hsl(${33 + (hash(y, seed) - 0.5) * 8}, ${34 + v * 10}%, ${l}%)`;
      for (const ox of [0, -U]) {
        for (const oy of [0, -U]) {
          g.fillRect((x + ox) * px + 0.7, (y + oy) * px + 0.7, w * px - 1.4, h * px - 1.4);
        }
      }
    };
    // Staircase of (horizontal, vertical) pairs along the diagonal; lattice (1,1), (2,-2)
    for (let k = 0; k < U; k++) {
      for (let m = 0; m < 8; m++) {
        const x = (((k + 2 * m) % U) + U) % U;
        const y = (((k - 2 * m) % U) + U) % U;
        brick(x, y, 2, 1, k * 17 + m);
        brick(x, (y + 1) % U, 1, 2, k * 17 + m + 500);
      }
    }
  });
}

/** Red-brown clay pavers in running bond; tile spans 1.6 m. */
function brickTexture() {
  return canvasTex(256, (g, s) => {
    g.fillStyle = '#5e3a2c';
    g.fillRect(0, 0, s, s);
    const rows = 16;
    const h = s / rows;
    const w = h * 2;
    for (let r = 0; r < rows; r++) {
      const off = (r % 2) * (w / 2);
      for (let x = -w; x < s + w; x += w) {
        const v = hash(r, x);
        g.fillStyle = `hsl(${12 + v * 8}, ${38 + v * 10}%, ${30 + v * 9}%)`;
        g.fillRect(x + off + 1, r * h + 1, w - 2, h - 2);
      }
    }
  });
}

/** Pale speckled granite. */
function graniteTexture() {
  return canvasTex(128, (g, s) => {
    g.fillStyle = '#c4bfb5';
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 1400; i++) {
      const v = hash(i, 7.3);
      g.fillStyle = v < 0.45 ? 'rgba(90,88,86,0.35)' : v < 0.8 ? 'rgba(235,232,226,0.5)' : 'rgba(150,130,120,0.35)';
      g.fillRect(hash(i, 1.1) * s, hash(i, 2.9) * s, 1 + v * 1.5, 1 + v * 1.5);
    }
  });
}

/** Dark dry-laid fieldstone: irregular grey-brown stones with deep joints; tile spans 2 m. */
function fieldstoneTexture() {
  return canvasTex(256, (g, s) => {
    g.fillStyle = '#2c2a27';
    g.fillRect(0, 0, s, s);
    let y = 0;
    let row = 0;
    while (y < s) {
      const h = 22 + hash(row, 3) * 22;
      let x = -hash(row, 9) * 40;
      let i = 0;
      while (x < s) {
        const w = 34 + hash(row, i) * 50;
        const v = hash(i, row + 0.5);
        g.fillStyle = `hsl(${25 + v * 20}, ${8 + v * 10}%, ${26 + hash(row * 3, i) * 22}%)`;
        g.beginPath();
        const r = Math.min(w, h) * 0.35;
        g.roundRect(x + 2, y + 2 + (v - 0.5) * 3, w - 4, Math.min(h, s - y) - 4, r);
        g.fill();
        x += w;
        i++;
      }
      y += h;
      row++;
    }
  });
}

// ---------------------------------------------------------------- helpers

function groundY(geo: CampusGeo, x: number, z: number) {
  return Math.max(geo.getElevation(x, z), terrainMeshHeight(geo, x, z));
}

/** World-planar UVs (metres / tile), rotated by `rot` so herringbone runs on the diagonal. */
function planarUV(x: number, z: number, tile: number, rot = 0): [number, number] {
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  return [(x * c + z * s) / tile, (-x * s + z * c) / tile];
}

/** Ribbon between two offset lines along a closed sample loop, rows given per sample. */
function buildStrip(
  rows: { p: Vec2; y: number }[][],
  closed: boolean,
  tile: number,
  rot: number
): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const nr = rows[0].length;
  for (const r of rows) {
    for (const { p, y } of r) {
      pos.push(p[0], y, p[1]);
      uv.push(...planarUV(p[0], p[1], tile, rot));
    }
  }
  const n = rows.length;
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const a = i * nr;
    const b = ((i + 1) % n) * nr;
    for (let j = 0; j < nr - 1; j++) {
      idx.push(a + j, a + j + 1, b + j, a + j + 1, b + j + 1, b + j);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  // Make sure every face points up, whatever the winding of the source ring
  g.computeVertexNormals();
  const nrm = g.getAttribute('normal');
  let up = 0;
  for (let i = 0; i < nrm.count; i++) up += nrm.getY(i);
  if (up < 0) {
    for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
    g.setIndex(idx);
    g.computeVertexNormals();
  }
  return g;
}

// ---------------------------------------------------------------- builder

export function buildOvalLandscape(geo: CampusGeo, group: THREE.Group, lampBulbMat: THREE.Material): OvalLandscape {
  const data = geo.data;
  const [ox, oz] = data.ovalCenter;

  // Smooth closed curve through the OSM ring footway
  const curve = new THREE.CatmullRomCurve3(
    data.ovalRing.map(([x, z]) => new THREE.Vector3(x, 0, z)),
    true,
    'centripetal'
  );
  const ring = curve.getSpacedPoints(SAMPLES).slice(0, SAMPLES);
  const perim = curve.getLength();
  const step = perim / SAMPLES;

  // Outward normals
  const normals: Vec2[] = ring.map((p, i) => {
    const a = ring[(i - 1 + SAMPLES) % SAMPLES];
    const b = ring[(i + 1) % SAMPLES];
    let nx = b.z - a.z;
    let nz = -(b.x - a.x);
    const l = Math.hypot(nx, nz) || 1;
    nx /= l;
    nz /= l;
    if (nx * (p.x - ox) + nz * (p.z - oz) < 0) {
      nx = -nx;
      nz = -nz;
    }
    return [nx, nz];
  });
  const curb: Vec2[] = ring.map((p, i) => [p.x - normals[i][0] * CURB_INSET, p.z - normals[i][1] * CURB_INSET]);
  const at = (i: number, d: number): Vec2 => [curb[i][0] + normals[i][0] * d, curb[i][1] + normals[i][1] * d];

  // How far the paving runs out before it meets a building (smoothed so the edge isn't jagged)
  const footprints = data.buildings.filter((b) => {
    const [bx, bz] = b.center;
    return Math.hypot(bx - ox, bz - oz) < 160;
  });
  const inBuilding = (x: number, z: number) => footprints.some((b) => pointInPolygon(x, z, b.polygon));
  let reach = curb.map((_, i) => {
    for (let d = 1.5; d <= PAVE_MAX; d += 0.5) {
      const [x, z] = at(i, d);
      if (inBuilding(x, z)) return d + 0.8; // tuck under the wall line
    }
    return PAVE_MAX;
  });
  for (let pass = 0; pass < 3; pass++) {
    reach = reach.map((r, i) => {
      const a = reach[(i - 1 + SAMPLES) % SAMPLES];
      const b = reach[(i + 1) % SAMPLES];
      return pass === 0 ? Math.min(r, Math.max(a, b)) : (a + 2 * r + b) / 4;
    });
  }

  // Lawn paths that cross the curb get openings in it
  const curbPoly: Vec2[] = curb;
  const lawnPaths = data.paths.filter((p) =>
    p.points.some(([x, z]) => {
      if (!pointInPolygon(x, z, curbPoly)) return false;
      let best = Infinity;
      for (const c of curb) best = Math.min(best, Math.hypot(c[0] - x, c[1] - z));
      return best > 3;
    })
  );
  const nearLawnPath = (x: number, z: number, pad: number) =>
    lawnPaths.some((p) =>
      p.points.some((pt, k) => {
        if (k === p.points.length - 1) return false;
        const r = p.width / 2 + pad;
        return distToSegmentSq(x, z, pt[0], pt[1], p.points[k + 1][0], p.points[k + 1][1]) < r * r;
      })
    );
  const opening = curb.map(([x, z]) => nearLawnPath(x, z, 0.45));

  // ---------------- paving: brick band + inlay lines, and the herringbone field
  const brickMat = new THREE.MeshStandardMaterial({
    map: brickTexture(),
    roughness: 0.9,
    polygonOffset: true,
    polygonOffsetFactor: -6,
    polygonOffsetUnits: -6,
  });
  const paverMat = new THREE.MeshStandardMaterial({
    map: herringboneTexture(),
    roughness: 0.88,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });

  const pt = (p: Vec2, lift = 0) => ({ p, y: groundY(geo, p[0], p[1]) + PAVE_Y + lift });
  const fieldRows = curb.map((_, i) => {
    const r = reach[i];
    const ds = [BAND_W - 0.05, BAND_W + (r - BAND_W) * 0.33, BAND_W + (r - BAND_W) * 0.66, r];
    return ds.map((d) => pt(at(i, d)));
  });
  const field = new THREE.Mesh(buildStrip(fieldRows, true, 3.2, Math.PI / 4), paverMat);
  field.receiveShadow = true;

  const brickGeos: THREE.BufferGeometry[] = [];
  const bandRows = curb.map((_, i) => [pt(at(i, -0.1), 0.005), pt(at(i, BAND_W), 0.005)]);
  brickGeos.push(buildStrip(bandRows, true, 1.6, 0));
  // Brick inlay lines across the paving (as under the Campus Center porch), every ~8 m
  const lineEvery = Math.max(1, Math.round(8 / step));
  for (let i = 0; i < SAMPLES; i += lineEvery) {
    const [tx, tz] = [-normals[i][1], normals[i][0]];
    const half = 0.16;
    const rows = [0, 0.5, 1].map((t) => {
      const d = BAND_W + (reach[i] - BAND_W) * t;
      const [cx, cz] = at(i, d);
      return [pt([cx - tx * half, cz - tz * half], 0.005), pt([cx + tx * half, cz + tz * half], 0.005)];
    });
    brickGeos.push(buildStrip(rows, false, 1.6, 0));
  }
  const bricks = new THREE.Mesh(mergeGeometries(brickGeos), brickMat);
  bricks.receiveShadow = true;
  group.add(field, bricks);

  // ---------------- continuous granite curb, broken at the lawn paths
  const graniteMap = graniteTexture();
  const graniteMat = new THREE.MeshStandardMaterial({ color: '#d8d4cc', map: graniteMap, roughness: 0.9 });
  const curbGeos: THREE.BufferGeometry[] = [];
  const curbRun = (from: number, to: number) => {
    // from..to inclusive sample indices (wrapping)
    const pos: number[] = [];
    const idx: number[] = [];
    const uvs: number[] = [];
    let n = 0;
    let s = 0;
    for (let k = from; ; k = (k + 1) % SAMPLES) {
      const [x, z] = curb[k];
      const [nx, nz] = normals[k];
      const yb = groundY(geo, x, z) - 0.2;
      const yt = groundY(geo, x, z) + PAVE_Y + CURB_H;
      const hw = CURB_W / 2;
      // inner-bottom, inner-top, outer-top, outer-bottom
      pos.push(x - nx * hw, yb, z - nz * hw, x - nx * hw, yt, z - nz * hw, x + nx * hw, yt, z + nz * hw, x + nx * hw, yb, z + nz * hw);
      uvs.push(s, 0, s, 0.4, s, 0.8, s, 1.2);
      s += step / 2;
      if (n > 0) {
        const a = (n - 1) * 4;
        const b = n * 4;
        for (let j = 0; j < 3; j++) idx.push(a + j, b + j, a + j + 1, a + j + 1, b + j, b + j + 1);
      }
      n++;
      if (k === to) break;
    }
    // End caps
    const cap = (o: number, flip: boolean) => (flip ? idx.push(o, o + 2, o + 1, o, o + 3, o + 2) : idx.push(o, o + 1, o + 2, o, o + 2, o + 3));
    cap(0, false);
    cap((n - 1) * 4, true);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    curbGeos.push(g.toNonIndexed());
  };
  const firstOpen = opening.indexOf(true);
  if (firstOpen < 0) {
    curbRun(0, 0);
  } else {
    let k = (firstOpen + 1) % SAMPLES;
    for (let guard = 0; guard < SAMPLES; guard++) {
      if (!opening[k]) {
        const start = k;
        let end = k;
        while (!opening[(end + 1) % SAMPLES]) end = (end + 1) % SAMPLES;
        curbRun(start, end);
        k = end;
        guard += (end - start + SAMPLES) % SAMPLES;
      }
      k = (k + 1) % SAMPLES;
      if (k === firstOpen) break;
    }
  }
  // Curbs are double-sided-safe: check facing by rendering both sides
  const curbMat = graniteMat.clone();
  curbMat.side = THREE.DoubleSide;
  const curbMesh = new THREE.Mesh(mergeGeometries(curbGeos), curbMat);
  curbMesh.castShadow = true;
  curbMesh.receiveShadow = true;
  group.add(curbMesh);

  // ---------------- granite seat blocks straddling the curb, LEDs in every other one
  const blockSpots: { x: number; z: number; y: number; yaw: number; nx: number; nz: number }[] = [];
  const blockEvery = Math.max(2, Math.round(7.5 / step));
  for (let i = 0; i < SAMPLES; i += blockEvery) {
    let ok = true;
    for (let k = -3; k <= 3; k++) if (opening[(i + k + SAMPLES) % SAMPLES]) ok = false;
    if (!ok) continue;
    const [nx, nz] = normals[i];
    const [x, z] = at(i, 0.12);
    blockSpots.push({ x, z, y: groundY(geo, x, z) + PAVE_Y, yaw: Math.atan2(nx, nz), nx, nz });
  }
  const blockGeo = new THREE.BoxGeometry(0.62, 0.5, 1.45); // across, up, along
  blockGeo.translate(0, 0.25, 0);
  const blocks = new THREE.InstancedMesh(blockGeo, graniteMat, blockSpots.length);
  const uplightMat = new THREE.MeshStandardMaterial({
    color: '#fff4d6',
    emissive: new THREE.Color('#ffcf7a'),
    emissiveIntensity: 0.2,
  });
  const ledGeo = new THREE.PlaneGeometry(0.1, 0.1);
  ledGeo.translate(0, 0.3, 0);
  const ledSpots = blockSpots.filter((_, k) => k % 2 === 0);
  const leds = new THREE.InstancedMesh(ledGeo, uplightMat, ledSpots.length);
  const dummy = new THREE.Object3D();
  blockSpots.forEach((b, k) => {
    dummy.position.set(b.x, b.y, b.z);
    dummy.rotation.set(0, b.yaw, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    blocks.setMatrixAt(k, dummy.matrix);
  });
  ledSpots.forEach((b, k) => {
    dummy.position.set(b.x + b.nx * 0.32, b.y, b.z + b.nz * 0.32);
    dummy.rotation.set(0, b.yaw, 0);
    dummy.updateMatrix();
    leds.setMatrixAt(k, dummy.matrix);
  });
  blocks.castShadow = true;
  blocks.receiveShadow = true;
  markSolid(blocks);
  group.add(blocks, leds);

  // ---------------- trees: red Japanese maples and a few honey locusts, in mulch rings
  const blockedForTree = (x: number, z: number, r: number) =>
    data.traditions.some((t) => Math.hypot(t.position[0] - x, t.position[1] - z) < 7) ||
    data.hoppers.some((h) => Math.hypot(h.position[0] - x, h.position[1] - z) < 2.5) ||
    nearLawnPath(x, z, r);
  const mapleSpots: Vec2[] = [];
  const mapleEvery = Math.round(14 / step);
  for (let i = Math.round(mapleEvery / 2); i < SAMPLES; i += mapleEvery) {
    const [x, z] = at(i, -4.2);
    if (!blockedForTree(x, z, 2.6) && pointInPolygon(x, z, curbPoly)) mapleSpots.push([x, z]);
  }
  const locustSpots: Vec2[] = [];
  for (const f of [0.08, 0.42, 0.7]) {
    const i = Math.round(f * SAMPLES);
    for (const d of [-8, -10, -12, -6]) {
      const [x, z] = at(i, d);
      if (!blockedForTree(x, z, 3) && mapleSpots.every(([mx, mz]) => Math.hypot(mx - x, mz - z) > 5)) {
        locustSpots.push([x, z]);
        break;
      }
    }
  }

  const barkMat = new THREE.MeshStandardMaterial({ color: '#4b3d34', roughness: 0.92 });
  const limb = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, r0: number, r1: number) => {
    const len = Math.hypot(x1 - x0, y1 - y0, z1 - z0);
    const g = new THREE.CylinderGeometry(r1, r0, len, 5, 1, true);
    g.translate(0, len / 2, 0);
    const dir = new THREE.Vector3(x1 - x0, y1 - y0, z1 - z0).normalize();
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir));
    g.translate(x0, y0, z0);
    return g;
  };
  const blob = (x: number, y: number, z: number, sx: number, sy: number, sz: number) => {
    const g = new THREE.IcosahedronGeometry(1, 1);
    g.scale(sx, sy, sz);
    g.translate(x, y, z);
    return g;
  };

  // Japanese maple: short trunk forking into splayed stems; a low, wide, layered canopy (about 4.5 m tall, 6 m wide)
  const mapleWood = mergeGeometries([
    limb(0, 0, 0, 0.05, 0.9, 0, 0.17, 0.14),
    limb(0.05, 0.9, 0, 1.3, 2.6, 0.3, 0.1, 0.05),
    limb(0.05, 0.9, 0, -1.1, 2.5, 0.7, 0.1, 0.05),
    limb(0.05, 0.9, 0, -0.2, 2.8, -1.2, 0.1, 0.05),
    limb(0.05, 0.9, 0, 0.3, 3.0, 0.2, 0.09, 0.05),
  ]);
  const mapleCrown = mergeGeometries([
    blob(0, 3.4, 0, 2.1, 1.25, 2.1),
    blob(1.5, 2.8, 0.4, 1.5, 0.75, 1.4),
    blob(-1.3, 2.7, 0.8, 1.5, 0.7, 1.4),
    blob(-0.3, 2.9, -1.4, 1.5, 0.75, 1.3),
    blob(0.4, 4.2, -0.2, 1.4, 0.9, 1.4),
  ]);
  // Honey locust: taller single trunk, open airy crown of small separate clumps (about 9 m)
  const locustWood = mergeGeometries([
    limb(0, 0, 0, 0.1, 3.2, 0, 0.22, 0.16),
    limb(0.1, 3.2, 0, 2.0, 6.0, 0.6, 0.12, 0.05),
    limb(0.1, 3.2, 0, -1.6, 6.4, 0.9, 0.12, 0.05),
    limb(0.1, 3.2, 0, 0.2, 7.2, -1.6, 0.12, 0.05),
  ]);
  const locustCrown = mergeGeometries([
    blob(2.0, 6.4, 0.6, 1.6, 1.1, 1.5),
    blob(-1.6, 6.8, 0.9, 1.7, 1.2, 1.6),
    blob(0.2, 7.5, -1.6, 1.6, 1.1, 1.6),
    blob(0.3, 8.3, 0.2, 1.4, 1.0, 1.4),
    blob(-0.5, 5.6, -0.4, 1.1, 0.8, 1.1),
  ]);
  const crownMat = new THREE.MeshStandardMaterial({ roughness: 0.85, flatShading: true });
  const mapleCanopy = new THREE.InstancedMesh(mapleCrown, crownMat, mapleSpots.length);
  const mapleTrunks = new THREE.InstancedMesh(mapleWood, barkMat, mapleSpots.length);
  const locustMat = new THREE.MeshStandardMaterial({ color: '#9fb85a', roughness: 0.85, flatShading: true, transparent: false });
  const locustCanopy = new THREE.InstancedMesh(locustCrown, locustMat, locustSpots.length);
  const locustTrunks = new THREE.InstancedMesh(locustWood, barkMat, locustSpots.length);
  const mulchGeo = new THREE.CircleGeometry(1, 14);
  mulchGeo.rotateX(-Math.PI / 2);
  const mulch = new THREE.InstancedMesh(
    mulchGeo,
    new THREE.MeshStandardMaterial({ color: '#4d3022', roughness: 1, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
    mapleSpots.length + locustSpots.length
  );
  const place = (inst: THREE.InstancedMesh, spots: Vec2[], scale: (i: number) => number) => {
    spots.forEach(([x, z], i) => {
      dummy.position.set(x, groundY(geo, x, z) - 0.05, z);
      dummy.rotation.set(0, i * 2.3 + x, 0);
      dummy.scale.setScalar(scale(i));
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    });
    inst.castShadow = true;
  };
  const mapleScale = (i: number) => 0.72 + hash(i, 4) * 0.22;
  place(mapleCanopy, mapleSpots, mapleScale);
  place(mapleTrunks, mapleSpots, mapleScale);
  place(locustCanopy, locustSpots, () => 1);
  place(locustTrunks, locustSpots, () => 1);
  [...mapleSpots, ...locustSpots].forEach(([x, z], i) => {
    dummy.position.set(x, groundY(geo, x, z) + 0.04, z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(i < mapleSpots.length ? 1.3 : 1.0);
    dummy.updateMatrix();
    mulch.setMatrixAt(i, dummy.matrix);
  });
  mulch.receiveShadow = true;
  // Trunk hitboxes only (the splayed limbs would make the boxes far too wide)
  for (const [x, z] of [...mapleSpots, ...locustSpots]) geo.addSegmentCollider([x - 0.12, z], [x + 0.12, z], 0.36, 2.5, 'Prop');
  group.add(mapleCanopy, mapleTrunks, locustCanopy, locustTrunks, mulch);

  // ---------------- slim grey pole lamps with disc heads, where the walks leave the O
  const lampSpots: Vec2[] = [];
  for (let i = 0; i < SAMPLES; i++) {
    if (reach[i] < PAVE_MAX - 0.01) continue;
    const [x, z] = at(i, PAVE_MAX - 1.2);
    if (inBuilding(x, z) || nearLawnPath(x, z, 0.3)) continue;
    if (lampSpots.every(([lx, lz]) => Math.hypot(lx - x, lz - z) > 22)) lampSpots.push([x, z]);
  }
  const poleMat = new THREE.MeshStandardMaterial({ color: '#9aa1a7', roughness: 0.5, metalness: 0.25 });
  const poleGeo = mergeGeometries([
    new THREE.CylinderGeometry(0.055, 0.085, 4.4, 8).translate(0, 2.2, 0),
    new THREE.CylinderGeometry(0.12, 0.12, 0.35, 8).translate(0, 0.17, 0),
    new THREE.CylinderGeometry(0.46, 0.16, 0.16, 18).translate(0, 4.5, 0),
    new THREE.CylinderGeometry(0.12, 0.46, 0.06, 18).translate(0, 4.61, 0),
  ]);
  const bulbGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.02, 16).translate(0, 4.5, 0);
  const poles = new THREE.InstancedMesh(poleGeo, poleMat, lampSpots.length);
  const bulbs = new THREE.InstancedMesh(bulbGeo, lampBulbMat, lampSpots.length);
  const lampLights: THREE.PointLight[] = [];
  lampSpots.forEach(([x, z], i) => {
    dummy.position.set(x, groundY(geo, x, z) + PAVE_Y, z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    poles.setMatrixAt(i, dummy.matrix);
    bulbs.setMatrixAt(i, dummy.matrix);
    if (i < 6) {
      const light = new THREE.PointLight('#ffbe63', 0, 28, 1.6);
      light.position.set(x, dummy.position.y + 4.2, z);
      lampLights.push(light);
      group.add(light);
    }
  });
  poles.castShadow = true;
  for (const [x, z] of lampSpots) geo.addSegmentCollider([x - 0.08, z], [x + 0.08, z], 0.2, 4.4, 'Prop');
  group.add(poles, bulbs);

  // ---------------- low curved dark fieldstone retaining wall in front of Milas Hall
  const stoneMat = new THREE.MeshStandardMaterial({ map: fieldstoneTexture(), roughness: 0.95 });
  const wallGeos: THREE.BufferGeometry[] = [];
  // Arc concentric with the O, just outside the paving on the Milas (south-east) side
  const wallFrom = Math.round(SAMPLES * 0.03);
  const wallTo = Math.round(SAMPLES * 0.115);
  const sAt = (i: number) => {
    const ii = ((i % SAMPLES) + SAMPLES) % SAMPLES;
    return at(ii, Math.min(reach[ii], PAVE_MAX) + 0.3);
  };
  const wallPts: Vec2[] = [];
  for (let i = wallFrom; i <= wallTo; i++) {
    const p = sAt(i);
    if (inBuilding(p[0], p[1]) || nearLawnPath(p[0], p[1], 0.4)) {
      if (wallPts.length) break;
      continue;
    }
    wallPts.push(p);
  }
  if (wallPts.length > 2) {
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    let s = 0;
    const T = 0.5;
    wallPts.forEach((p, k) => {
      const a = wallPts[Math.max(0, k - 1)];
      const b = wallPts[Math.min(wallPts.length - 1, k + 1)];
      let tx = b[0] - a[0];
      let tz = b[1] - a[1];
      const l = Math.hypot(tx, tz) || 1;
      tx /= l;
      tz /= l;
      const nx = tz;
      const nz = -tx;
      if (k > 0) s += Math.hypot(p[0] - wallPts[k - 1][0], p[1] - wallPts[k - 1][1]);
      const y0 = groundY(geo, p[0], p[1]);
      const yb = y0 - 0.3;
      const yt = y0 + PAVE_Y + 0.72;
      for (const [sx, y, v] of [
        [-1, yb, 0],
        [-1, yt, 0.5],
        [1, yt, 0.75],
        [1, yb, 1.25],
      ] as const) {
        pos.push(p[0] + nx * sx * T * 0.5, y, p[1] + nz * sx * T * 0.5);
        uv.push(s / 2, v);
      }
      if (k > 0) {
        const o = (k - 1) * 4;
        const q = k * 4;
        for (let j = 0; j < 3; j++) idx.push(o + j, q + j, o + j + 1, o + j + 1, q + j, q + j + 1);
      }
    });
    const last = (wallPts.length - 1) * 4;
    idx.push(0, 1, 2, 0, 2, 3, last, last + 2, last + 1, last, last + 3, last + 2);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    wallGeos.push(g.toNonIndexed());
    const wallMatDs = stoneMat;
    wallMatDs.side = THREE.DoubleSide;
    const wall = new THREE.Mesh(mergeGeometries(wallGeos), wallMatDs);
    wall.castShadow = true;
    wall.receiveShadow = true;
    for (let k = 1; k < wallPts.length; k++) geo.addSegmentCollider(wallPts[k - 1], wallPts[k], T, 0.9, 'Wall');
    group.add(wall);
  }

  const setSeason = (season: SeasonPreset) => {
    locustCanopy.visible = season !== 'winter';
    locustMat.color.set(season === 'autumn' ? '#c9b04a' : '#8fb453');
  };

  return { mapleCanopy, uplightMat, lampLights, setSeason };
}
