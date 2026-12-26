import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Vec2 } from '../types';
import { leafMaterial, makeOrganicCrown } from './foliage';
import { CampusGeo } from './geo';
import { terrainMeshHeight } from './terrain';

/**
 * Shared real-world geometry and datums for the Milas Hall west colonnade
 * (5-flight exterior stair + parallel ADA ramp connecting the Oval to the Olin Way loop),
 * the curved NW retaining wall (OSM 771481987), and continuous capped fieldstone walls.
 */
export const MILAS_WEST_TOP_GROUND = 2.48;
export const PAVE_LIFT = 0.02;
export const MILAS_WEST_TOP_Y = MILAS_WEST_TOP_GROUND + PAVE_LIFT; // 2.50 m
export const MILAS_WEST_BOT_GROUND = -1.07;
export const MILAS_WEST_BOT_Y = MILAS_WEST_BOT_GROUND + PAVE_LIFT; // -1.05 m

export const MILAS_A: Vec2 = [-51.03, 12.2];
export const MILAS_B: Vec2 = [-73.26, 66.8];

const _dx = MILAS_B[0] - MILAS_A[0];
const _dz = MILAS_B[1] - MILAS_A[1];
const _len = Math.hypot(_dx, _dz);
export const MILAS_WEST_DIR: Vec2 = [_dx / _len, _dz / _len];
// Outward (west-northwest) normal away from Milas Hall
export const MILAS_WEST_OUT: Vec2 = [-_dz / _len, _dx / _len];

export const MILAS_WEST_STAIR_W = 3.6;
export const MILAS_WEST_RAMP_IN = -2.95;
export const MILAS_WEST_RAMP_OUT = -0.88;
export const MILAS_WEST_RAMP_S0 = 8.0;
export const MILAS_WEST_RAMP_S1 = 43.2;

export interface StairFlightSpan {
  s0: number;
  s1: number;
  y0: number;
  y1: number;
  risers: number;
}

/** 5 flights × 5 risers = 25 steps (0.142 m riser), dropping from 2.50 m to -1.05 m. */
export const MILAS_WEST_FLIGHTS: StairFlightSpan[] = (() => {
  const flights = 5;
  const risersPer = 5;
  const totalRise = MILAS_WEST_TOP_Y - MILAS_WEST_BOT_Y; // 3.55 m
  const flightRise = totalRise / flights; // 0.71 m
  const flightRun = 2.0; // 5 × 0.40 m generous outdoor treads
  const landingLen = 2.2;
  const startS = 14.0;
  const out: StairFlightSpan[] = [];
  let s = startS;
  for (let i = 0; i < flights; i++) {
    const y0 = MILAS_WEST_TOP_Y - i * flightRise;
    const y1 = y0 - flightRise;
    out.push({ s0: s, s1: s + flightRun, y0, y1, risers: risersPer });
    s += flightRun + landingLen;
  }
  return out;
})();

export const MILAS_WEST_STAIR_S0 = MILAS_WEST_FLIGHTS[0].s0;
export const MILAS_WEST_STAIR_S1 = MILAS_WEST_FLIGHTS[MILAS_WEST_FLIGHTS.length - 1].s1;

/** Curved NW retaining wall hugging the corner from the Oval NW edge toward Parking Lot A (OSM 771481987). */
export const OSM_NW_WALL_771481987: Vec2[] = [
  [-51.8, 10.6],
  [-54.4, 9.6],
  [-57.6, 9.4],
  [-61.2, 10.0],
  [-65.0, 11.4],
  [-68.6, 13.5],
  [-71.8, 16.4],
  [-74.3, 19.9],
];

/** Convert local (s along facade A→B, n outward west) to world (x, z). */
export function milasWestPt(s: number, n: number): Vec2 {
  return [
    MILAS_A[0] + MILAS_WEST_DIR[0] * s + MILAS_WEST_OUT[0] * n,
    MILAS_A[1] + MILAS_WEST_DIR[1] * s + MILAS_WEST_OUT[1] * n,
  ];
}

/** Convert world (x, z) to local (s along A→B, n outward west). */
export function milasWestLocal(x: number, z: number): [number, number] {
  const rx = x - MILAS_A[0];
  const rz = z - MILAS_A[1];
  return [rx * MILAS_WEST_DIR[0] + rz * MILAS_WEST_DIR[1], rx * MILAS_WEST_OUT[0] + rz * MILAS_WEST_OUT[1]];
}

/** Surface height of the Milas west exterior stair (and landings) at distance s. */
export function milasWestStairSurfaceY(s: number): number {
  if (s <= MILAS_WEST_FLIGHTS[0].s0) return MILAS_WEST_TOP_Y;
  for (let i = 0; i < MILAS_WEST_FLIGHTS.length; i++) {
    const f = MILAS_WEST_FLIGHTS[i];
    if (s <= f.s1) {
      const t = (s - f.s0) / (f.s1 - f.s0);
      return f.y0 + (f.y1 - f.y0) * t;
    }
    const next = MILAS_WEST_FLIGHTS[i + 1];
    if (!next || s <= next.s0) return f.y1;
  }
  return MILAS_WEST_BOT_Y;
}

/** Surface height of the parallel ADA ramp inside the colonnade arcade at distance s. */
export function milasWestRampSurfaceY(s: number): number {
  if (s <= MILAS_WEST_RAMP_S0) return MILAS_WEST_TOP_Y;
  if (s >= MILAS_WEST_RAMP_S1) return MILAS_WEST_BOT_Y;
  const t = (s - MILAS_WEST_RAMP_S0) / (MILAS_WEST_RAMP_S1 - MILAS_WEST_RAMP_S0);
  return MILAS_WEST_TOP_Y + (MILAS_WEST_BOT_Y - MILAS_WEST_TOP_Y) * t;
}

/** Chaikin corner-smoothing passes on an open polyline. */
export function smoothPolyline(pts: Vec2[], passes = 2): Vec2[] {
  let cur = pts.slice();
  for (let p = 0; p < passes; p++) {
    if (cur.length < 3) break;
    const next: Vec2[] = [cur[0]];
    for (let i = 0; i < cur.length - 1; i++) {
      const a = cur[i];
      const b = cur[i + 1];
      next.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25]);
      next.push([a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    next.push(cur[cur.length - 1]);
    cur = next;
  }
  return cur;
}

/** Miter-offset a polyline laterally by `offset` (positive = left of tangent in XZ). */
export function offsetPolylineMitered(pts: Vec2[], offset: number): Vec2[] {
  if (pts.length < 2) return pts.slice();
  const out: Vec2[] = [];
  for (let i = 0; i < pts.length; i++) {
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(pts.length - 1, i + 1)];
    let tx = next[0] - prev[0];
    let tz = next[1] - prev[1];
    const len = Math.hypot(tx, tz) || 1;
    tx /= len;
    tz /= len;
    const nx = tz;
    const nz = -tx;
    out.push([pts[i][0] + nx * offset, pts[i][1] + nz * offset]);
  }
  return out;
}

/** Continuous wall ribbon geometry hugging per-vertex bottom and top elevations. */
export function buildContinuousWallGeo(
  pts: Vec2[],
  width: number,
  yBotFn: (p: Vec2, i: number) => number,
  yTopFn: (p: Vec2, i: number) => number,
  uvScale = 2.0
): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  let s = 0;
  for (let k = 0; k < pts.length; k++) {
    const p = pts[k];
    const a = pts[Math.max(0, k - 1)];
    const b = pts[Math.min(pts.length - 1, k + 1)];
    let tx = b[0] - a[0];
    let tz = b[1] - a[1];
    const l = Math.hypot(tx, tz) || 1;
    tx /= l;
    tz /= l;
    const nx = tz;
    const nz = -tx;
    if (k > 0) s += Math.hypot(p[0] - pts[k - 1][0], p[1] - pts[k - 1][1]);
    const yb = yBotFn(p, k);
    const yt = yTopFn(p, k);
    const h = Math.max(0.1, yt - yb);
    for (const [sx, y, v] of [
      [-1, yb, 0],
      [-1, yt, h / uvScale],
      [1, yt, (h + width) / uvScale],
      [1, yb, (2 * h + width) / uvScale],
    ] as const) {
      pos.push(p[0] + nx * sx * width * 0.5, y, p[1] + nz * sx * width * 0.5);
      uv.push(s / uvScale, v);
    }
    if (k > 0) {
      const o = (k - 1) * 4;
      const q = k * 4;
      for (let j = 0; j < 3; j++) idx.push(o + j, q + j, o + j + 1, o + j + 1, q + j, q + j + 1);
    }
  }
  if (pts.length >= 2) {
    const last = (pts.length - 1) * 4;
    idx.push(0, 1, 2, 0, 2, 3, last, last + 2, last + 1, last, last + 3, last + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g.toNonIndexed();
}

/** Add a dry-laid fieldstone wall topped with a slightly overhanging granite coping cap. */
export function addCappedFieldstoneWall(
  group: THREE.Group,
  geo: CampusGeo,
  pts: Vec2[],
  stoneMat: THREE.Material,
  graniteMat: THREE.Material,
  opts: {
    width?: number;
    capWidth?: number;
    capThick?: number;
    height?: number;
    yTopFn?: (p: Vec2, i: number) => number;
    yBotFn?: (p: Vec2, i: number) => number;
    collide?: boolean;
  } = {}
): void {
  if (pts.length < 2) return;
  const width = opts.width ?? 0.52;
  const capWidth = opts.capWidth ?? width + 0.14;
  const capThick = opts.capThick ?? 0.1;
  const height = opts.height ?? 0.72;
  const yBotFn = opts.yBotFn ?? ((p: Vec2) => terrainMeshHeight(geo, p[0], p[1]) - 0.5);
  const yTopFn = opts.yTopFn ?? ((p: Vec2) => terrainMeshHeight(geo, p[0], p[1]) + height);

  const bodyGeo = buildContinuousWallGeo(pts, width, yBotFn, yTopFn, 2.2);
  const body = new THREE.Mesh(bodyGeo, stoneMat);
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  const capGeo = buildContinuousWallGeo(pts, capWidth, yTopFn, (p, i) => yTopFn(p, i) + capThick, 1.8);
  const cap = new THREE.Mesh(capGeo, graniteMat);
  cap.castShadow = true;
  cap.receiveShadow = true;
  group.add(cap);

  if (opts.collide !== false) {
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      const hA = Math.max(0.4, yTopFn(a, i - 1) - geo.getElevation(a[0], a[1]) + capThick);
      const hB = Math.max(0.4, yTopFn(b, i) - geo.getElevation(b[0], b[1]) + capThick);
      geo.addSegmentCollider(a, b, capWidth, Math.max(hA, hB), 'Wall');
    }
  }
}

/**
 * Build the Milas Hall west colonnade exterior staircase (5 flights × 5 risers),
 * parallel ADA ramp inside the arcade, bottom herringbone loop apron, river birches,
 * disc pole lamp, and collision / flight registrations.
 */
export function buildMilasWestColonnade(
  group: THREE.Group,
  geo: CampusGeo,
  paverMat: THREE.Material,
  graniteMat: THREE.Material,
  stoneMat: THREE.Material,
  poleMat: THREE.Material,
  bulbMat: THREE.Material
): void {
  const railMat = new THREE.MeshStandardMaterial({ color: '#a5abb0', roughness: 0.36, metalness: 0.65 });
  const riserMat = new THREE.MeshStandardMaterial({ color: '#c8c4bc', roughness: 0.85, metalness: 0.05 });
  const darkBaseMat = new THREE.MeshStandardMaterial({ color: '#6b6862', roughness: 0.92, metalness: 0.02 });
  const yaw = Math.atan2(MILAS_WEST_DIR[0], MILAS_WEST_DIR[1]);

  const stairGeos: THREE.BufferGeometry[] = [];
  const capGeos: THREE.BufferGeometry[] = [];
  const railGeos: THREE.BufferGeometry[] = [];
  const baseGeos: THREE.BufferGeometry[] = [];

  const nMid = 0.0 + MILAS_WEST_STAIR_W / 2;

  const pushBox = (arr: THREE.BufferGeometry[], w: number, h: number, d: number, s: number, n: number, y: number, tilt = 0) => {
    const p = milasWestPt(s, n);
    const g = new THREE.BoxGeometry(w, h, d);
    if (tilt) g.rotateX(tilt);
    g.rotateY(yaw);
    g.translate(p[0], y, p[1]);
    arr.push(g);
  };

  // Top apron connecting Oval plaza (s = 2..14) seamlessly onto flight 0
  pushBox(stairGeos, MILAS_WEST_STAIR_W + 0.6, 0.24, 12.2, 8.0, nMid, MILAS_WEST_TOP_Y - 0.12);
  pushBox(baseGeos, MILAS_WEST_STAIR_W + 0.4, 2.2, 12.0, 8.0, nMid, MILAS_WEST_TOP_Y - 1.25);

  // 5 flights × 5 risers + flat mid landings
  for (let i = 0; i < MILAS_WEST_FLIGHTS.length; i++) {
    const f = MILAS_WEST_FLIGHTS[i];
    const run = f.s1 - f.s0;
    const stepD = run / f.risers;
    const stepH = (f.y0 - f.y1) / f.risers;
    for (let k = 0; k < f.risers; k++) {
      const topY = f.y0 - (k + 1) * stepH;
      const sc = f.s0 + (k + 0.5) * stepD;
      const h = Math.max(0.5, topY - (MILAS_WEST_BOT_Y - 1.6));
      pushBox(stairGeos, MILAS_WEST_STAIR_W, stepH + 0.04, stepD + 0.03, sc, nMid, topY - stepH * 0.5);
      pushBox(baseGeos, MILAS_WEST_STAIR_W - 0.16, h, stepD + 0.04, sc, nMid, topY - stepH - h * 0.5 + 0.04);
      // Slight granite nosing
      pushBox(capGeos, MILAS_WEST_STAIR_W + 0.08, 0.04, 0.09, f.s0 + k * stepD + 0.03, nMid, topY + 0.01);
    }

    // Sloped handrails on both sides + center divider
    const slopeLen = Math.hypot(run, f.y0 - f.y1);
    const tilt = Math.atan2(f.y0 - f.y1, run);
    for (const rn of [0.12, nMid, MILAS_WEST_STAIR_W - 0.12]) {
      pushBox(railGeos, 0.055, 0.05, slopeLen + 0.25, (f.s0 + f.s1) / 2, rn, (f.y0 + f.y1) / 2 + 0.94, tilt);
      for (const rs of [f.s0 + 0.08, f.s1 - 0.08]) {
        const ry = rs === f.s0 + 0.08 ? f.y0 : f.y1;
        pushBox(railGeos, 0.05, 0.94, 0.05, rs, rn, ry + 0.47);
      }
    }

    // Landing between flights
    const next = MILAS_WEST_FLIGHTS[i + 1];
    if (next) {
      const lLen = next.s0 - f.s1;
      const lCenter = (f.s1 + next.s0) / 2;
      pushBox(stairGeos, MILAS_WEST_STAIR_W + 0.1, 0.18, lLen + 0.06, lCenter, nMid, f.y1 - 0.09);
      const lH = Math.max(0.5, f.y1 - 0.18 - (MILAS_WEST_BOT_Y - 1.6));
      pushBox(baseGeos, MILAS_WEST_STAIR_W - 0.1, lH, lLen + 0.04, lCenter, nMid, f.y1 - 0.18 - lH * 0.5);
      // Side railings along landing
      for (const rn of [0.12, MILAS_WEST_STAIR_W - 0.12]) {
        pushBox(railGeos, 0.055, 0.05, lLen, lCenter, rn, f.y1 + 0.94);
      }
    }
  }

  // Register walkable stair flight in CampusGeo
  const st0 = milasWestPt(MILAS_WEST_STAIR_S0, nMid);
  const st1 = milasWestPt(MILAS_WEST_STAIR_S1, nMid);
  geo.flights.push({
    a: st0,
    b: st1,
    halfW: MILAS_WEST_STAIR_W / 2 + 0.25,
    yAt: (t: number) => milasWestStairSurfaceY(MILAS_WEST_STAIR_S0 + t * (MILAS_WEST_STAIR_S1 - MILAS_WEST_STAIR_S0)),
  });

  // Bottom herringbone apron connecting foot of stairs & ADA ramp to Olin Way loop
  const botS = MILAS_WEST_STAIR_S1;
  pushBox(stairGeos, MILAS_WEST_STAIR_W + 4.8, 0.22, 11.4, botS + 5.6, nMid - 0.8, MILAS_WEST_BOT_Y - 0.11);

  // Outer low fieldstone cheek wall hugging the west edge of the stair run
  const cheekPts: Vec2[] = [];
  for (let s = MILAS_WEST_STAIR_S0 - 1.0; s <= MILAS_WEST_STAIR_S1 + 1.0; s += 2.0) {
    cheekPts.push(milasWestPt(s, MILAS_WEST_STAIR_W + 0.28));
  }
  addCappedFieldstoneWall(group, geo, cheekPts, stoneMat, graniteMat, {
    width: 0.44,
    height: 0.55,
    yBotFn: () => MILAS_WEST_BOT_Y - 1.4,
    yTopFn: (p) => {
      const [s] = milasWestLocal(p[0], p[1]);
      return milasWestStairSurfaceY(s) + 0.42;
    },
  });

  // Parallel ADA ramp tucked inside the recessed west arcade (n ∈ [-2.95, -0.88])
  const rampMidN = (MILAS_WEST_RAMP_IN + MILAS_WEST_RAMP_OUT) / 2;
  const rampW = MILAS_WEST_RAMP_OUT - MILAS_WEST_RAMP_IN;
  const rampLen = MILAS_WEST_RAMP_S1 - MILAS_WEST_RAMP_S0;
  const rampSlope = Math.hypot(rampLen, MILAS_WEST_TOP_Y - MILAS_WEST_BOT_Y);
  const rampTilt = Math.atan2(MILAS_WEST_TOP_Y - MILAS_WEST_BOT_Y, rampLen);
  pushBox(
    stairGeos,
    rampW,
    0.22,
    rampSlope,
    (MILAS_WEST_RAMP_S0 + MILAS_WEST_RAMP_S1) / 2,
    rampMidN,
    (MILAS_WEST_TOP_Y + MILAS_WEST_BOT_Y) / 2 - 0.11,
    rampTilt
  );
  // Ramp outer handrail
  pushBox(
    railGeos,
    0.055,
    0.05,
    rampSlope,
    (MILAS_WEST_RAMP_S0 + MILAS_WEST_RAMP_S1) / 2,
    MILAS_WEST_RAMP_OUT - 0.06,
    (MILAS_WEST_TOP_Y + MILAS_WEST_BOT_Y) / 2 + 0.92,
    rampTilt
  );
  for (let s = MILAS_WEST_RAMP_S0; s <= MILAS_WEST_RAMP_S1; s += 5.0) {
    pushBox(railGeos, 0.05, 0.92, 0.05, s, MILAS_WEST_RAMP_OUT - 0.06, milasWestRampSurfaceY(s) + 0.46);
  }
  geo.flights.push({
    a: milasWestPt(MILAS_WEST_RAMP_S0, rampMidN),
    b: milasWestPt(MILAS_WEST_RAMP_S1, rampMidN),
    halfW: rampW / 2 + 0.25,
    yAt: (t: number) =>
      MILAS_WEST_TOP_Y + t * (MILAS_WEST_BOT_Y - MILAS_WEST_TOP_Y),
  });

  // Top transition pad under the north colonnade
  pushBox(stairGeos, rampW + 0.6, 0.22, 9.0, 4.0, rampMidN, MILAS_WEST_TOP_Y - 0.11);

  const stairMesh = new THREE.Mesh(mergeGeometries(stairGeos), riserMat);
  stairMesh.castShadow = true;
  stairMesh.receiveShadow = true;
  group.add(stairMesh);

  // Subtle herringbone overlay on the bottom apron so it matches the Oval pavers
  const botApron = new THREE.Mesh(
    new THREE.BoxGeometry(MILAS_WEST_STAIR_W + 4.7, 0.04, 11.2),
    paverMat
  );
  const bp = milasWestPt(botS + 5.6, nMid - 0.8);
  botApron.rotation.y = yaw;
  botApron.position.set(bp[0], MILAS_WEST_BOT_Y + 0.01, bp[1]);
  botApron.receiveShadow = true;
  group.add(botApron);

  const capMesh = new THREE.Mesh(mergeGeometries(capGeos), graniteMat);
  capMesh.receiveShadow = true;
  group.add(capMesh);

  const baseMesh = new THREE.Mesh(mergeGeometries(baseGeos), darkBaseMat);
  baseMesh.castShadow = true;
  baseMesh.receiveShadow = true;
  group.add(baseMesh);

  const railMesh = new THREE.Mesh(mergeGeometries(railGeos), railMat);
  railMesh.castShadow = true;
  group.add(railMesh);

  // Disc pole lamp at the foot of the west stairs
  const lampPos = milasWestPt(botS + 2.2, MILAS_WEST_STAIR_W + 1.0);
  const lampY = terrainMeshHeight(geo, lampPos[0], lampPos[1]);
  const lampGeo = mergeGeometries([
    new THREE.CylinderGeometry(0.055, 0.085, 4.4, 8).translate(0, 2.2, 0),
    new THREE.CylinderGeometry(0.12, 0.12, 0.35, 8).translate(0, 0.17, 0),
    new THREE.CylinderGeometry(0.46, 0.16, 0.16, 18).translate(0, 4.5, 0),
    new THREE.CylinderGeometry(0.12, 0.46, 0.06, 18).translate(0, 4.61, 0),
  ]);
  const lamp = new THREE.Mesh(lampGeo, poleMat);
  lamp.position.set(lampPos[0], lampY, lampPos[1]);
  lamp.castShadow = true;
  group.add(lamp);
  const bulb = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.02, 16), bulbMat);
  bulb.position.set(lampPos[0], lampY + 4.5, lampPos[1]);
  group.add(bulb);
  geo.addSegmentCollider([lampPos[0] - 0.08, lampPos[1]], [lampPos[0] + 0.08, lampPos[1]], 0.2, 4.4, 'Prop');

  // Three delicate pale-bark multi-stem river birches tucked along the outer cheek wall slope
  const barkMat = new THREE.MeshStandardMaterial({ color: '#bfa98e', roughness: 0.92 });
  const leafMat = leafMaterial({ color: '#7fa851' });
  const birchClusters: [number, number, number, number, number, number][] = [
    [0, 5.1, 0, 1.5, 1.1, 1.45],
    [1.05, 4.8, 0.3, 1.2, 0.9, 1.15],
    [-1.0, 4.9, 0.4, 1.2, 0.88, 1.1],
    [0.3, 5.3, -0.95, 1.15, 0.9, 1.15],
    [-0.4, 5.8, -0.3, 1.25, 0.95, 1.2],
    [0.55, 6.1, 0.5, 1.05, 0.8, 1.05],
    [0, 6.65, 0, 1.0, 0.78, 1.0],
  ];
  const birchCrownGeo = makeOrganicCrown(birchClusters, 611);

  for (const [s, n, sc] of [
    [18.5, MILAS_WEST_STAIR_W + 2.8, 1.0],
    [28.5, MILAS_WEST_STAIR_W + 3.2, 0.9],
    [39.0, MILAS_WEST_STAIR_W + 2.9, 1.08],
  ] as const) {
    const p = milasWestPt(s, n);
    const by = terrainMeshHeight(geo, p[0], p[1]) - 0.12;
    const tree = new THREE.Group();
    tree.position.set(p[0], by, p[1]);
    tree.scale.setScalar(sc);
    for (let t = 0; t < 4; t++) {
      const ang = (t * Math.PI * 2) / 4 + s * 0.17;
      const len = 4.9 + (t % 2) * 0.4;
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.11, len, 7), barkMat);
      trunk.geometry.translate(0, len / 2, 0);
      const dir = new THREE.Vector3(Math.cos(ang) * 0.65, len, Math.sin(ang) * 0.65).normalize();
      trunk.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      trunk.position.set(Math.cos(ang) * 0.08, 0, Math.sin(ang) * 0.08);
      trunk.castShadow = true;
      tree.add(trunk);
    }
    const crown = new THREE.Mesh(birchCrownGeo, leafMat);
    crown.castShadow = true;
    crown.receiveShadow = true;
    tree.add(crown);
    group.add(tree);
    geo.addSegmentCollider([p[0] - 0.12, p[1]], [p[0] + 0.12, p[1]], 0.36, 2.6, 'Prop');
  }
}
