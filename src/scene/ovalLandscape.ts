import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { SeasonPreset, Vec2 } from '../types';
import { CampusGeo, distToSegmentSq, markSolid, pointInPolygon } from './geo';
import { addCappedFieldstoneWall, buildMilasWestColonnade, OSM_NW_WALL_771481987, smoothPolyline } from './milasApproach';
import { O_CURB_INSET, O_WALKS, O_WALLS } from '../data/olinGround';
import { leafMaterial, makeOrganicCrown } from './foliage';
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
  paverMat: THREE.MeshStandardMaterial;
  stoneMat: THREE.MeshStandardMaterial;
  graniteMat: THREE.MeshStandardMaterial;
  setSeason(season: SeasonPreset): void;
}

// Distances in metres, measured outward from the curb line
const CURB_INSET = O_CURB_INSET; // curb sits this far inside the OSM ring footway centreline (2025 aerial)
const CURB_W = 0.42;
const CURB_H = 0.26; // above the pavers
const PAVE_Y = 0; // the pavers are painted into the ground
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
export function herringboneTexture() {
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

/** The lawn edge of the O, sampled evenly: the ring walk's own curve, moved in to where the photo shows the curb. */
export function ovalCurb(geo: CampusGeo) {
  const [ox, oz] = geo.data.ovalCenter;
  // Smooth closed curve through the OSM ring footway
  const curve = new THREE.CatmullRomCurve3(
    geo.data.ovalRing.map(([x, z]) => new THREE.Vector3(x, 0, z)),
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
  return { ring, normals, curb, step };
}


export function buildOvalLandscape(geo: CampusGeo, group: THREE.Group, lampBulbMat: THREE.Material): OvalLandscape {
  const data = geo.data;
  const [ox, oz] = data.ovalCenter;

  const { ring, normals, curb, step } = ovalCurb(geo);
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
  const nearLawnPath = (x: number, z: number, pad: number) =>
    O_WALKS.some(({ line, w }) =>
      line!.some((pt, k) => {
        if (k === line!.length - 1) return false;
        const r = ((w as number[])[k] + (w as number[])[k + 1]) / 4 + pad;
        return distToSegmentSq(x, z, pt[0], pt[1], line![k + 1][0], line![k + 1][1]) < r * r;
      })
    );
  const opening = curb.map(([x, z]) => nearLawnPath(x, z, 0.45));

  const paverMat = new THREE.MeshStandardMaterial({
    map: herringboneTexture(),
    roughness: 0.88,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });

  // Small square covers set flush in the paving, about 7.5 m apart down the middle of the ring (2025 aerial)
  {
    const geos: THREE.BufferGeometry[] = [];
    const every = Math.max(1, Math.round(7.5 / step));
    for (let i = 0; i < SAMPLES; i += every) {
      const [x, z] = at(i, 4.2);
      if (inBuilding(x, z) || nearLawnPath(x, z, 0.2)) continue;
      const g = new THREE.BoxGeometry(0.62, 0.06, 0.62);
      g.rotateY(Math.atan2(normals[i][0], normals[i][1]));
      g.translate(x, groundY(geo, x, z) - 0.015, z);
      geos.push(g);
    }
    const covers = new THREE.Mesh(mergeGeometries(geos), new THREE.MeshStandardMaterial({ color: '#c9c4b8', roughness: 0.9 }));
    covers.receiveShadow = true;
    group.add(covers);
  }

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

  // ---------------- pale granite strips laid across the dark paving band (placed from the 2025 aerial)
  const strips: Vec2[] = [
    [-66.2, -5.5], [-65.2, -2], [-63.2, 1.7], [-60.7, 4.5], [-57.8, 7.1], [-51.7, 10.5], [-47, 11.8], [-43.3, 12.1], [-39.5, 11.6], [-35.8, 11],
    [-32, 9.8], [-28, 8.6], [-24.3, 7.2], [-20.8, 5.7], [-17.5, 3.7], [-14, 1.4], [-11, -0.9], [-8.1, -3.3], [-5.4, -5.9],
  ];
  const stripMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.5, 0.1, 1.3), graniteMat, strips.length);
  {
    const o = new THREE.Object3D(), h = (x: number, z: number) => geo.getElevation(x, z);
    strips.forEach(([x, z], i) => {
      const a = strips[Math.max(0, i - 1)], b = strips[Math.min(strips.length - 1, i + 1)];
      const up = new THREE.Vector3(h(x - 0.6, z) - h(x + 0.6, z), 1.2, h(x, z - 0.6) - h(x, z + 0.6)).normalize();
      const along = new THREE.Vector3(b[0] - a[0], 0, b[1] - a[1]);
      along.addScaledVector(up, -along.dot(up)).normalize();
      o.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(along, up, new THREE.Vector3().crossVectors(along, up)));
      o.position.set(x, h(x, z) - 0.035, z);
      o.updateMatrix();
      stripMesh.setMatrixAt(i, o.matrix);
    });
  }
  stripMesh.receiveShadow = true;
  group.add(stripMesh);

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
  // Three dark-red maples by the Academic Center (drone video), and the row along the Campus Center side (walking tour).
  // Places are read off the 2025 aerial and the videos, within a few metres
  for (const [x, z] of [[-51, -22], [-53, -11], [-47, -4]] as Vec2[]) if (!nearLawnPath(x, z, 1.2)) mapleSpots.push([x, z]);
  const rimEvery = Math.round(9 / step);
  for (let i = 0; i < SAMPLES; i += rimEvery) {
    const [x, z] = at(i, -4);
    if (x > -14 && z > -56 && z < -10 && !blockedForTree(x, z, 2) && pointInPolygon(x, z, curbPoly)) mapleSpots.push([x, z]);
  }
  const locustSpots: Vec2[] = ([[-11.5, -17], [-14, -52]] as Vec2[]).filter(([x, z]) => !nearLawnPath(x, z, 1.2) && mapleSpots.every(([mx, mz]) => Math.hypot(mx - x, mz - z) > 4));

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
  // Japanese maple: short trunk forking into splayed stems; a low, wide, layered canopy (about 4.5 m tall, 6 m wide)
  const mapleWood = mergeGeometries([
    limb(0, 0, 0, 0.05, 0.9, 0, 0.17, 0.14),
    limb(0.05, 0.9, 0, 1.3, 2.6, 0.3, 0.1, 0.05),
    limb(0.05, 0.9, 0, -1.1, 2.5, 0.7, 0.1, 0.05),
    limb(0.05, 0.9, 0, -0.2, 2.8, -1.2, 0.1, 0.05),
    limb(0.05, 0.9, 0, 0.3, 3.0, 0.2, 0.09, 0.05),
  ]);
  const mapleCrown = makeOrganicCrown([
    [0, 3.4, 0, 2.1, 1.25, 2.1],
    [1.5, 2.8, 0.4, 1.5, 0.75, 1.4],
    [-1.3, 2.7, 0.8, 1.5, 0.7, 1.4],
    [-0.3, 2.9, -1.4, 1.5, 0.75, 1.3],
    [0.4, 4.2, -0.2, 1.4, 0.9, 1.4],
  ], 811, 30);
  // Honey locust: taller single trunk, open airy crown of small separate clumps (about 9 m)
  const locustWood = mergeGeometries([
    limb(0, 0, 0, 0.1, 3.2, 0, 0.22, 0.16),
    limb(0.1, 3.2, 0, 2.0, 6.0, 0.6, 0.12, 0.05),
    limb(0.1, 3.2, 0, -1.6, 6.4, 0.9, 0.12, 0.05),
    limb(0.1, 3.2, 0, 0.2, 7.2, -1.6, 0.12, 0.05),
  ]);
  const locustCrown = makeOrganicCrown([
    [2.0, 6.4, 0.6, 1.6, 1.1, 1.5],
    [-1.6, 6.8, 0.9, 1.7, 1.2, 1.6],
    [0.2, 7.5, -1.6, 1.6, 1.1, 1.6],
    [0.3, 8.3, 0.2, 1.4, 1.0, 1.4],
    [-0.5, 5.6, -0.4, 1.1, 0.8, 1.1],
  ], 812, 26);
  const crownMat = leafMaterial();
  const mapleCanopy = new THREE.InstancedMesh(mapleCrown, crownMat, mapleSpots.length);
  const mapleTrunks = new THREE.InstancedMesh(mapleWood, barkMat, mapleSpots.length);
  const locustMat = leafMaterial({ color: '#9fb85a' });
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

  // ---------------- slim grey pole lamps with disc heads, where the walks leave the O (skip Milas atrium centerline)
  const lampSpots: Vec2[] = [];
  for (let i = 0; i < SAMPLES; i++) {
    if (reach[i] < PAVE_MAX - 0.01) continue;
    const [x, z] = at(i, PAVE_MAX - 1.2);
    if (inBuilding(x, z) || nearLawnPath(x, z, 0.3)) continue;
    if (x > -44 && x < -28 && z > 10 && z < 30) continue; // keep Milas atrium sightline clear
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

  // ---------------- stone walls and terrace planting
  const stoneMat = new THREE.MeshStandardMaterial({ map: fieldstoneTexture(), roughness: 0.95, side: THREE.DoubleSide });

  // Short brick-toned overlook parapet continuing from Twin Stair edge to Milas terrace north pier
  addCappedFieldstoneWall(
    group,
    geo,
    [
      [-5.0, 7.55],
      [-5.25, 14.5],
    ],
    stoneMat,
    graniteMat,
    { width: 0.48, height: 0.92 }
  );

  // Curved NW retaining wall (OSM 771481987) + classic red fire hydrant at the corner
  addCappedFieldstoneWall(group, geo, OSM_NW_WALL_771481987, stoneMat, graniteMat, { width: 0.56, height: 0.98 });
  {
    const hx = -52.4, hz = 11.4;
    const hy = groundY(geo, hx, hz) + PAVE_Y;
    const hydMat = new THREE.MeshStandardMaterial({ color: '#c42e29', roughness: 0.42, metalness: 0.3 });
    const hyd = new THREE.Mesh(
      mergeGeometries([
        new THREE.CylinderGeometry(0.14, 0.16, 0.72, 10).translate(0, 0.36, 0),
        new THREE.CylinderGeometry(0.18, 0.16, 0.12, 10).translate(0, 0.72, 0),
        new THREE.CylinderGeometry(0.06, 0.06, 0.4, 8).rotateZ(Math.PI / 2).translate(0, 0.52, 0),
      ]),
      hydMat
    );
    hyd.position.set(hx, hy, hz);
    hyd.castShadow = true;
    group.add(hyd);
    geo.addSegmentCollider([hx - 0.14, hz], [hx + 0.14, hz], 0.28, 0.8, 'Hydrant');
  }

  // Milas Hall West Colonnade: 5-flight exterior stairs + parallel ADA ramp + bottom apron + birches + disc lamp
  buildMilasWestColonnade(group, geo, paverMat, graniteMat, stoneMat, poleMat, lampBulbMat);

  // Low curved fieldstone walls on the lawn, where the 2025 aerial shows them
  for (const wall of O_WALLS) {
    addCappedFieldstoneWall(group, geo, smoothPolyline(wall, 2), stoneMat, graniteMat, { width: 0.44, height: 0.42 });
  }

  // One straight granite wall between the tops of the two stairs, behind the flagpoles (walking-tour video, 2025 aerial)
  addCappedFieldstoneWall(group, geo, [[-1.6, 4.4], [2.4, 0.7]], graniteMat, graniteMat, { width: 0.9, capWidth: 0.92, height: 0.85 });

  // Two tall pyramidal arborvitae conifers outside the Milas east terrace brick parapet (Photos 6, 7, 8)
  const coniferMat = leafMaterial({ color: '#47733a' });
  const trunkMat = new THREE.MeshStandardMaterial({ color: '#4f3b2c', roughness: 0.94 });
  for (const [cx, cz, ch, cr] of [
    [-3.1, 19.6, 7.4, 1.65],
    [-2.7, 23.2, 8.2, 1.85],
    [-31.5, -46, 9.5, 2.9], // on the O's lawn (walking-tour video)
    [-25.2, -9.5, 7.2, 2.4],
  ] as const) {
    const cy = groundY(geo, cx, cz) - 0.1;
    const tree = new THREE.Group();
    tree.position.set(cx, cy, cz);
    const tr = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.22, 1.6, 7), trunkMat);
    tr.position.y = 0.8;
    tree.add(tr);
    const whorls = Array.from({ length: 8 }, (_, l): [number, number, number, number, number, number] => {
      const f = l / 7, r = cr * (1 - f * 0.8);
      return [0, 1.3 + f * (ch - 1.7), 0, r, ch * 0.13, r];
    });
    const foliage = new THREE.Mesh(makeOrganicCrown(whorls, 822, 24, true), coniferMat);
    foliage.castShadow = true;
    foliage.receiveShadow = true;
    tree.add(foliage);
    group.add(tree);
    geo.addSegmentCollider([cx - 0.22, cz], [cx + 0.22, cz], 0.44, 3.0, 'Conifer');
  }

  // Foreground low spirea shrubs with warm rose-olive autumn tips hugging the NE terrace edge (Photo 6)
  const shrubMat = leafMaterial({ color: '#7d884c' });
  const tipMat = leafMaterial({ color: '#b98c70' });
  for (let i = 0; i < 9; i++) {
    const sx = -4.2 + (i % 3) * 0.85 + hash(i, 1) * 0.35;
    const sz = 14.8 + Math.floor(i / 3) * 1.45 + hash(i, 2) * 0.4;
    const sy = groundY(geo, sx, sz) + 0.22;
    const sr = 0.66 + hash(i, 3) * 0.24;
    const sg = makeOrganicCrown([[0, 0, 0, sr * 1.25, sr * 0.62, sr * 1.15]], 830 + i, 30);
    const puff = new THREE.Mesh(sg, i % 2 === 0 ? shrubMat : tipMat);
    puff.position.set(sx, sy, sz);
    puff.castShadow = true;
    puff.receiveShadow = true;
    group.add(puff);
  }

  const setSeason = (season: SeasonPreset) => {
    locustCanopy.visible = season !== 'winter';
    locustMat.color.set(season === 'autumn' ? '#c9b04a' : '#8fb453');
  };

  return { mapleCanopy, uplightMat, lampLights, paverMat, stoneMat, graniteMat, setSeason };
}
