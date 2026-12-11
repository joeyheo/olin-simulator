import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { FacadeTextureSet } from '../textures';
import type { LandmarkBuilder } from './types';
import { createPolygonSlab } from './util';

/**
 * Large Project Building (OSM way 144943233): the student-team high-bay shop behind the Academic Center.
 *
 * From photos (Olin "From Ideas to Impact" E-Week 2026 gallery, AERO team photo "in front of the LPB"):
 * a pre-engineered metal building clad in pale tan ribbed wall panels, with a row of white sectional
 * overhead doors (about 14 x 14 ft, seven panels, one row of vision lites) set in shallow framed openings
 * separated by narrow tan piers, opening onto an asphalt/concrete apron. Interior photos show sloping
 * roof rafters, and the Esri aerial shows a light grey low-pitch gable roof with its ridge along the long
 * axis, two small roof vents, and the drive running along the north-west long side. The OSM outline
 * matches the aerial roof, so the footprint is kept as is.
 * Inferred (no photo): door positions along the wall, the personnel doors and stoops, gutters, trim colour.
 */

const PANEL_M = 1.22; // one texture tile of ribbed wall panel (four 12" ribs)
const DOOR_W = 4.27; // 14 ft overhead doors
const DOOR_H = 4.27;
const PIER_W = 0.5; // narrow pier between doors (AERO photo)
const RECESS = 0.2; // door set back from the wall face
const EAVE_H = 5.8; // floor to eave: 14 ft door + header
const PITCH = 1 / 12;
const PDOOR_W = 1.05; // personnel door incl. frame
const PDOOR_H = 2.2;

function ribCanvas(base: string, light: string, dark: string, size = 128): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d')!;
  g.fillStyle = base;
  g.fillRect(0, 0, size, size);
  // Subtle mottling so big walls don't look flat-shaded
  for (let i = 0; i < 90; i++) {
    g.fillStyle = `rgba(${i % 2 ? '255,255,255' : '0,0,0'},0.025)`;
    g.fillRect(Math.random() * size, Math.random() * size, 6 + Math.random() * 20, 4 + Math.random() * 30);
  }
  const pitch = size / 4;
  for (let x = 0; x < size; x += pitch) {
    // Trapezoidal major rib: lit flank, crown, shaded flank
    g.fillStyle = light;
    g.fillRect(x, 0, 3, size);
    g.fillStyle = 'rgba(255,255,255,0.10)';
    g.fillRect(x + 3, 0, 3, size);
    g.fillStyle = dark;
    g.fillRect(x + 6, 0, 3, size);
    // Minor stiffening ribs in the pan
    g.fillStyle = 'rgba(0,0,0,0.06)';
    g.fillRect(x + 16, 0, 1, size);
    g.fillRect(x + 23, 0, 1, size);
  }
  return c;
}

function canvasTex(c: HTMLCanvasElement, srgb = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Door atlas: [0,256) a white 7-panel sectional overhead door, [256,384) a steel personnel door. */
function createDoorAtlas(): FacadeTextureSet {
  const w = 512;
  const h = 256;
  const a = document.createElement('canvas');
  a.width = w;
  a.height = h;
  const g = a.getContext('2d')!;
  const e = document.createElement('canvas');
  e.width = w;
  e.height = h;
  const eg = e.getContext('2d')!;
  eg.fillStyle = '#000';
  eg.fillRect(0, 0, w, h);

  // Overhead door: seven horizontal sections, faint pressed ribs, one row of four lites in the 4th from the bottom
  g.fillStyle = '#e9ebec';
  g.fillRect(0, 0, 256, 256);
  const sec = 256 / 7;
  for (let i = 0; i < 7; i++) {
    const y = i * sec;
    g.fillStyle = 'rgba(0,0,0,0.20)';
    g.fillRect(0, y, 256, 2);
    g.fillStyle = 'rgba(255,255,255,0.5)';
    g.fillRect(0, y + 2, 256, 1);
    g.fillStyle = 'rgba(0,0,0,0.05)';
    for (let r = 1; r < 4; r++) g.fillRect(0, y + (r * sec) / 4, 256, 1);
  }
  const ly = 3 * sec + 6;
  for (let i = 0; i < 4; i++) {
    const lx = 10 + i * 60;
    g.fillStyle = '#3c4650';
    g.fillRect(lx, ly, 56, sec - 12);
    g.fillStyle = '#6f8698';
    g.fillRect(lx + 3, ly + 3, 50, sec - 18);
    g.fillStyle = 'rgba(255,255,255,0.18)';
    g.fillRect(lx + 3, ly + 3, 50, 5);
    eg.fillStyle = '#ffe2a8';
    eg.fillRect(lx + 3, ly + 3, 50, sec - 18);
  }
  // Bottom weather seal and the outside lift handle
  g.fillStyle = '#2a2c2e';
  g.fillRect(0, 252, 256, 4);
  g.fillStyle = '#8a8f93';
  g.fillRect(118, 228, 20, 4);
  // Side tracks / jamb trim shadow
  g.fillStyle = 'rgba(0,0,0,0.18)';
  g.fillRect(0, 0, 4, 256);
  g.fillRect(252, 0, 4, 256);

  // Personnel door: dark frame, greige steel leaf, narrow vision lite, lever
  const px = 256;
  const pw = 128;
  g.fillStyle = '#5b5d5c';
  g.fillRect(px, 0, pw, 256);
  g.fillStyle = '#b8b09a';
  g.fillRect(px + 8, 8, pw - 16, 248);
  g.fillStyle = 'rgba(0,0,0,0.12)';
  g.fillRect(px + 8, 8, 3, 248);
  g.fillStyle = '#3c4650';
  g.fillRect(px + 30, 34, 22, 70);
  g.fillStyle = '#6f8698';
  g.fillRect(px + 32, 36, 18, 66);
  eg.fillStyle = '#ffe2a8';
  eg.fillRect(px + 32, 36, 18, 66);
  g.fillStyle = '#7c7f80';
  g.fillRect(px + 96, 128, 18, 5);
  g.fillRect(px + 96, 124, 5, 12);
  g.fillStyle = '#2a2c2e';
  g.fillRect(px + 8, 250, pw - 16, 6);

  const map = canvasTex(a);
  map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;
  const emissiveMap = canvasTex(e);
  emissiveMap.wrapS = emissiveMap.wrapT = THREE.ClampToEdgeWrapping;
  return { map, emissiveMap };
}

/** Collects quads (with per-quad UVs) into one non-indexed geometry. */
class QuadBuf {
  pos: number[] = [];
  uv: number[] = [];
  /** Corners counter-clockwise seen from the front: a (bottom-left), b (bottom-right), c (top-right), d (top-left). */
  quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, u0: number, v0: number, u1: number, v1: number) {
    this.pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z, a.x, a.y, a.z, c.x, c.y, c.z, d.x, d.y, d.z);
    this.uv.push(u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1);
  }
  tri(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, ua: [number, number], ub: [number, number], uc: [number, number]) {
    this.pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    this.uv.push(...ua, ...ub, ...uc);
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.computeVertexNormals();
    return g;
  }
}

export const buildLargeProjectBuilding: LandmarkBuilder = (ctx) => {
  const { poly, geo, shared, yFoundation, avgGround } = ctx;
  const g = new THREE.Group();

  // ---- Local frame: s along the long axis (towards NE), t across it (+t = the NW drive side) ----
  const cx = poly.reduce((m, p) => m + p[0], 0) / poly.length;
  const cz = poly.reduce((m, p) => m + p[1], 0) / poly.length;
  let li = 0;
  let best = 0;
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length];
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (l > best) {
      best = l;
      li = i;
    }
  });
  const p0 = poly[li];
  const p1 = poly[(li + 1) % poly.length];
  const p2 = poly[(li + 2) % poly.length];
  const L = best;
  const W = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
  // The drive (service road) runs along the north-west long side: +v points north-west (outward there),
  // and u is chosen so that, seen from outside on the +v side, +s is to the viewer's left.
  let vx = -(p1[1] - p0[1]) / L;
  let vz = (p1[0] - p0[0]) / L;
  if (vx + vz > 0) {
    vx = -vx;
    vz = -vz;
  }
  const ux = -vz;
  const uz = vx;
  const A = L / 2;
  const B = W / 2;
  const P = (s: number, t: number, y: number) => new THREE.Vector3(cx + ux * s + vx * t, y, cz + uz * s + vz * t);
  const ground = (s: number, t: number) => geo.getElevation(cx + ux * s + vx * t, cz + uz * s + vz * t);

  // Slab-on-grade floor: just above the ground along the door wall, so the overhead doors meet the apron
  let doorWallMax = -Infinity;
  for (let s = -A; s <= A; s += 2) doorWallMax = Math.max(doorWallMax, ground(s, B + 1));
  const y0 = Math.min(Math.max(doorWallMax + 0.1, avgGround + 0.1), avgGround + 0.8);
  const yE = y0 + EAVE_H;
  const rise = B * PITCH;
  const yR = yE + rise;

  // ---- Materials ----
  const wallTex = canvasTex(ribCanvas('#e8d9b6', 'rgba(255,255,255,0.22)', 'rgba(0,0,0,0.16)'));
  const wallMat = new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.7, metalness: 0.04 });
  const roofTex = canvasTex(ribCanvas('#b4b8b8', 'rgba(255,255,255,0.20)', 'rgba(0,0,0,0.16)'));
  const roofMat = ctx.roofMat('#ffffff', 0.5, 0.35, roofTex);
  const trimMat = new THREE.MeshStandardMaterial({ color: '#b2a98e', roughness: 0.55, metalness: 0.25 });
  const doorMat = ctx.wallMat(createDoorAtlas(), 0.5, 1.4);
  const concrete = new THREE.MeshStandardMaterial({ color: '#a9a69e', roughness: 0.92, metalness: 0.02 });

  // ---- Plinth / foundation (shows where the ground falls away) ----
  const plinth = new THREE.Mesh(createPolygonSlab(poly, yFoundation, y0 - yFoundation), shared.plinth);
  plinth.receiveShadow = true;
  g.add(plinth);

  // ---- Doors along the NW wall: four overhead doors in a tight row, centred (positions inferred) ----
  const nDoors = 4;
  const groupW = nDoors * DOOR_W + (nDoors - 1) * PIER_W;
  const doorS0: number[] = [];
  for (let i = 0; i < nDoors; i++) doorS0.push(-groupW / 2 + i * (DOOR_W + PIER_W));

  const walls = new QuadBuf();
  const doors = new QuadBuf();
  const uvW = (m: number) => m / PANEL_M;

  // NW wall (t = +B) seen from outside: left is +s, right is -s
  {
    const t = B;
    const wallSpan = (sa: number, sb: number, ya: number, yb: number) =>
      // sa > sb (outside-left to outside-right)
      walls.quad(P(sa, t, ya), P(sb, t, ya), P(sb, t, yb), P(sa, t, yb), uvW(-sa), uvW(ya - y0), uvW(-sb), uvW(yb - y0));
    let cursor = A;
    for (let i = nDoors - 1; i >= 0; i--) {
      const d0 = doorS0[i];
      const d1 = d0 + DOOR_W;
      wallSpan(cursor, d1, y0 - 0.05, yE);
      wallSpan(d1, d0, y0 + DOOR_H, yE); // header above the door
      // Jamb returns and head soffit of the recess
      walls.quad(P(d1, t, y0), P(d1, t - RECESS, y0), P(d1, t - RECESS, y0 + DOOR_H), P(d1, t, y0 + DOOR_H), 0, 0, 0.16, uvW(DOOR_H));
      walls.quad(P(d0, t - RECESS, y0), P(d0, t, y0), P(d0, t, y0 + DOOR_H), P(d0, t - RECESS, y0 + DOOR_H), 0, 0, 0.16, uvW(DOOR_H));
      walls.quad(P(d0, t, y0 + DOOR_H), P(d1, t, y0 + DOOR_H), P(d1, t - RECESS, y0 + DOOR_H), P(d0, t - RECESS, y0 + DOOR_H), 0, 0, uvW(DOOR_W), 0.16);
      // The door leaf itself
      doors.quad(P(d1, t - RECESS, y0), P(d0, t - RECESS, y0), P(d0, t - RECESS, y0 + DOOR_H), P(d1, t - RECESS, y0 + DOOR_H), 0, 0, 0.5, 1);
      cursor = d0;
    }
    wallSpan(cursor, -A, y0 - 0.05, yE);
  }

  // Personnel doors (inferred: one on each gable end and one on the SE side facing the Academic Center)
  const pDoors: { s: number; t: number; ns: number; nt: number }[] = [];
  const pDoor = (s: number, t: number, ns: number, nt: number) => {
    // Door centred at (s, t) on a wall with outward normal (ns, nt) in local coords; 3 cm proud of the wall
    const ts = -nt; // local direction to the right of a viewer standing outside, facing the door
    const tt = ns;
    const o = 0.03;
    const half = PDOOR_W / 2;
    const a = P(s - ts * half + ns * o, t - tt * half + nt * o, y0);
    const b = P(s + ts * half + ns * o, t + tt * half + nt * o, y0);
    const c = P(s + ts * half + ns * o, t + tt * half + nt * o, y0 + PDOOR_H);
    const d = P(s - ts * half + ns * o, t - tt * half + nt * o, y0 + PDOOR_H);
    doors.quad(a, b, c, d, 0.5, 0, 0.75, 1);
    pDoors.push({ s, t, ns, nt });
  };

  // SE wall (t = -B), seen from outside left is -s
  walls.quad(P(-A, -B, y0 - 0.05), P(A, -B, y0 - 0.05), P(A, -B, yE), P(-A, -B, yE), uvW(-A), 0, uvW(A), uvW(yE - y0));
  pDoor(-2.5, -B, 0, -1);

  // Gable ends with their triangles up to the ridge
  for (const side of [1, -1]) {
    const s = side * A;
    // seen from outside on the +s end, left is -t... use t running from -B*side to +B*side
    const ta = -B * side;
    const tb = B * side;
    walls.quad(P(s, ta, y0 - 0.05), P(s, tb, y0 - 0.05), P(s, tb, yE), P(s, ta, yE), uvW(ta), 0, uvW(tb), uvW(yE - y0));
    walls.tri(P(s, ta, yE), P(s, tb, yE), P(s, 0, yR), [uvW(ta), uvW(yE - y0)], [uvW(tb), uvW(yE - y0)], [0, uvW(yR - y0)]);
    pDoor(s, side * 2.6, side, 0);
  }

  const wallMesh = new THREE.Mesh(walls.build(), wallMat);
  wallMesh.castShadow = wallMesh.receiveShadow = true;
  g.add(wallMesh);
  const doorMesh = new THREE.Mesh(doors.build(), doorMat);
  doorMesh.receiveShadow = true;
  g.add(doorMesh);

  // ---- Low-pitch gable roof with a small eave and rake overhang ----
  const OV = 0.35;
  const RK = 0.25;
  const roof = new QuadBuf();
  const yEo = yE - OV * PITCH;
  for (const side of [1, -1]) {
    const te = side * (B + OV);
    // Each slope from eave to ridge; winding chosen so the face points up-and-out
    if (side > 0) roof.quad(P(A + RK, te, yEo), P(-A - RK, te, yEo), P(-A - RK, 0, yR), P(A + RK, 0, yR), uvW(A + RK), 0, uvW(-A - RK), uvW(B + OV));
    else roof.quad(P(-A - RK, te, yEo), P(A + RK, te, yEo), P(A + RK, 0, yR), P(-A - RK, 0, yR), uvW(-A - RK), 0, uvW(A + RK), uvW(B + OV));
  }
  const roofMesh = new THREE.Mesh(roof.build(), roofMat);
  roofMesh.castShadow = roofMesh.receiveShadow = true;
  g.add(roofMesh);

  // ---- Trim: rake fascias, eave gutters, downspouts, door jamb trim ----
  const trim: THREE.BufferGeometry[] = [];
  const angle = Math.atan2(vx, vz); // rotation that maps local +Z to +v
  const box = (w: number, h: number, d: number, s: number, t: number, y: number, rotX = 0) => {
    // w along s, d along t
    const b = new THREE.BoxGeometry(w, h, d);
    if (rotX) b.rotateX(rotX);
    b.rotateY(angle); // local z -> v, local x -> +/-u (boxes are symmetric)
    const p = P(s, t, y);
    b.translate(p.x, p.y, p.z);
    return b;
  };
  for (const side of [1, -1]) {
    const te = side * (B + OV);
    trim.push(box(L + 2 * RK + 0.1, 0.18, 0.16, 0, te + side * 0.05, yEo - 0.07)); // gutter
    for (const se of [1, -1]) trim.push(box(0.1, yEo - y0, 0.1, se * (A - 0.4), side * (B + 0.08), (yEo + y0) / 2)); // downspouts
  }
  // Rake trim: sloped strips along both gable edges
  const slopeLen = Math.hypot(B + OV, rise + OV * PITCH);
  const slopeAng = Math.atan2(rise + OV * PITCH, B + OV);
  for (const se of [1, -1]) {
    for (const side of [1, -1]) {
      const tm = (side * (B + OV)) / 2;
      const ym = (yEo + yR) / 2 + 0.02;
      trim.push(box(0.12, 0.22, slopeLen, se * (A + RK + 0.03), tm, ym, side * slopeAng));
    }
  }
  // Jamb trim around each overhead door opening
  for (const d0 of doorS0) {
    trim.push(box(0.08, DOOR_H + 0.08, 0.04, d0 - 0.04, B + 0.02, y0 + DOOR_H / 2));
    trim.push(box(0.08, DOOR_H + 0.08, 0.04, d0 + DOOR_W + 0.04, B + 0.02, y0 + DOOR_H / 2));
    trim.push(box(DOOR_W + 0.16, 0.1, 0.04, d0 + DOOR_W / 2, B + 0.02, y0 + DOOR_H + 0.05));
  }
  // Base flashing along the bottom of the walls
  for (const side of [1, -1]) {
    trim.push(box(L + 0.06, 0.08, 0.05, 0, side * (B + 0.02), y0 + 0.04));
    trim.push(box(0.05, 0.08, W + 0.06, side * (A + 0.02), 0, y0 + 0.04));
  }
  // Two roof exhaust vents seen on the aerial (spray / composites bay)
  for (const [vs, vt] of [
    [A - 3.2, -2.2],
    [-A + 5.5, -1.2],
  ]) {
    const yb = yR - Math.abs(vt) * PITCH;
    const c1 = new THREE.CylinderGeometry(0.45, 0.5, 0.5, 10);
    const pp = P(vs, vt, yb + 0.25);
    c1.translate(pp.x, pp.y, pp.z);
    const c2 = new THREE.CylinderGeometry(0.62, 0.62, 0.12, 10);
    c2.translate(pp.x, pp.y + 0.4, pp.z);
    trim.push(c1.toNonIndexed(), c2.toNonIndexed());
  }
  const trimGeo = mergeGeometries(trim.map((t) => (t.index ? t.toNonIndexed() : t)));
  const trimMesh = new THREE.Mesh(trimGeo, trimMat);
  trimMesh.castShadow = true;
  g.add(trimMesh);

  // ---- Concrete apron in front of the overhead doors (ramps from the floor down to the drive) ----
  const pave: THREE.BufferGeometry[] = [];
  {
    const D = 2.7;
    // The aerial shows the drive paved right up to the whole north-west wall
    const sA = -A - 0.6;
    const sB = A + 0.6;
    const n = 14;
    const q = new QuadBuf();
    const yOut = (s: number) => Math.max(ground(s, B + D) + 0.05, Math.min(y0, ground(s, B + D) + 0.05));
    for (let i = 0; i < n; i++) {
      const s0 = sB - ((sB - sA) * i) / n;
      const s1 = sB - ((sB - sA) * (i + 1)) / n;
      // top surface
      q.quad(P(s0, B + D, yOut(s0)), P(s1, B + D, yOut(s1)), P(s1, B, y0 + 0.01), P(s0, B, y0 + 0.01), s0 / 3, 0, s1 / 3, 1);
      // front edge skirt into the ground
      q.quad(P(s0, B + D, ground(s0, B + D) - 0.3), P(s1, B + D, ground(s1, B + D) - 0.3), P(s1, B + D, yOut(s1)), P(s0, B + D, yOut(s0)), 0, 0, 1, 1);
    }
    pave.push(q.build());
  }
  // Stoops (and steps if the ground falls away) at the personnel doors
  for (const d of pDoors) {
    const out = (k: number) => [d.s + d.ns * k, d.t + d.nt * k] as const;
    const [gs, gt] = out(1.6);
    const gy = ground(gs, gt);
    const stoopD = 1.4;
    const [ms, mt] = out(stoopD / 2);
    const top = y0 - 0.02;
    const bottom = Math.min(gy, ground(ms, mt)) - 0.4;
    const along = d.ns !== 0; // stoop width runs along the wall
    pave.push(box(along ? stoopD : 1.6, top - bottom, along ? 1.6 : stoopD, ms, mt, (top + bottom) / 2).toNonIndexed());
    const drop = top - gy;
    const steps = Math.min(5, Math.floor(drop / 0.17));
    for (let k = 1; k <= steps; k++) {
      const [ss, st] = out(stoopD + (k - 0.5) * 0.32);
      const sy = top - k * (drop / (steps + 1));
      pave.push(box(along ? 0.32 : 1.6, sy - bottom, along ? 1.6 : 0.32, ss, st, (sy + bottom) / 2).toNonIndexed());
    }
  }
  const paveMesh = new THREE.Mesh(mergeGeometries(pave), concrete);
  paveMesh.receiveShadow = true;
  g.add(paveMesh);

  return g;
};
