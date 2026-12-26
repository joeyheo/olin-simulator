import * as THREE from 'three';
import type { Vec2 } from '../types';
import { OLIN_HALL_AT, OLIN_HALL_WALLS, olinHall, olinHallFlowers, olinHallLettering, olinHallLit } from './babsonOlinHall';
import { Kit } from './lowpoly';

/**
 * The handful of off-campus landmarks that need more than an extruded outline. Positions are read
 * off USGS NAIP aerial photographs (public domain); overall heights are from the sources in docs/SOURCES.md; the detail is simplified.
 */
export interface RegionLandmark {
  name: string;
  at: Vec2;
  build(groundY: number): THREE.Mesh;
  /** Low walls to bump into */
  walls?: [Vec2, Vec2][];
  /** Windows that glow after dark, or flowers that are gone in winter */
  part?: 'glow' | 'flowers';
}

const BRICK = '#94503f';
const LIME = '#d8cdb2';
const SLATE = '#59606a';
/** The chapel's roofs are red tile in the aerials. */
const TILE = '#a5604c';
const STONE = '#c9b592';

/** Galen Stone Tower on Green Hall: square brick and limestone tower, open belfry, pinnacles. 182 ft (55 m). */
function stoneTower(y: number): THREE.Mesh {
  const k = new Kit();
  const w = 9.6;
  k.block(0, y - 2, 0, w, 36, w, BRICK);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    k.block(sx * (w / 2), y - 2, sz * (w / 2), 1.7, 48, 1.7, LIME);
    k.tube([sx * (w / 2), y + 46, sz * (w / 2)], [sx * (w / 2), y + 52, sz * (w / 2)], 0.95, 0.05, 4, LIME);
    k.block(sx * 1.6, y + 34, sz * (w / 2 - 0.5), 0.7, 9, 0.9, LIME);
    k.block(sx * (w / 2 - 0.5), y + 34, sz * 1.6, 0.9, 9, 0.7, LIME);
  }
  for (const h of [12, 23, 33.4]) k.block(0, y + h, 0, w + 0.5, 0.7, w + 0.5, LIME);
  // Tall window strips on each face
  for (const [dx, dz] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) for (const o of [-1.8, 1.8]) for (const h of [3, 14.5, 25]) {
    k.block(dx * (w / 2) + (dz ? o : 0), y + h, dz * (w / 2) + (dx ? o : 0), dx ? 0.2 : 1.3, 7, dz ? 0.2 : 1.3, '#46525c');
  }
  k.block(0, y + 34, 0, w - 3.4, 9, w - 3.4, '#3c4147');
  k.block(0, y + 43, 0, w + 0.6, 2.6, w + 0.6, LIME);
  k.tube([0, y + 45.4, 0], [0, y + 55, 0], 4.2, 0.15, 8, SLATE);
  return k.mesh();
}

function chapelSpire(y: number): THREE.Mesh {
  const k = new Kit();
  k.block(0, y + 12, 0, 4.4, 8, 4.4, STONE);
  k.block(0, y + 20, 0, 5, 0.6, 5, LIME);
  k.tube([0, y + 20.6, 0], [0, y + 31, 0], 2.7, 0.08, 8, TILE);
  return k.mesh();
}

function dome(r: number, wallH: number, colour: string) {
  return (y: number) => {
    const k = new Kit();
    k.post(0, y - 1, 0, r, wallH + 1, '#ece8dd', 14);
    const rings = 5;
    for (let i = 0; i < rings; i++) {
      const a = (i / rings) * (Math.PI / 2), b = ((i + 1) / rings) * (Math.PI / 2);
      k.tube([0, y + wallH + Math.sin(a) * r, 0], [0, y + wallH + Math.sin(b) * r, 0], Math.cos(a) * r, Math.max(0.02, Math.cos(b) * r), 14, colour);
    }
    k.block(0, y + wallH + r * 0.35, r * 0.72, r * 0.32, r * 0.55, r * 0.3, '#4a5258');
    return k.mesh();
  };
}

/** The Babson World Globe: 28 ft (8.5 m) across, set in Kerry Murphy Healey Park. */
function globe(y: number): THREE.Mesh {
  const R = 4.27;
  const g = new THREE.SphereGeometry(R, 40, 28);
  // Land and sea from a few big ellipses: recognisable, not cartography
  const land: [number, number, number, number][] = [
    [48, -102, 20, 30], [62, -105, 12, 38], [30, -98, 10, 12], [15, -88, 8, 8], [-8, -60, 18, 17], [-30, -65, 22, 8],
    [10, 5, 20, 17], [-10, 25, 24, 13], [50, 15, 12, 20], [60, 60, 14, 50], [45, 90, 18, 40], [25, 78, 14, 10], [30, 45, 14, 12],
    [15, 102, 10, 7], [-25, 134, 12, 19], [73, -40, 10, 16], [-85, 0, 14, 180], [38, 138, 6, 4],
  ];
  const p = g.attributes.position as THREE.BufferAttribute;
  const col = new Float32Array(p.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const lat = (Math.asin(p.getY(i) / R) * 180) / Math.PI;
    const lon = (Math.atan2(p.getX(i), p.getZ(i)) * 180) / Math.PI;
    const isLand = land.some(([la, lo, a, b]) => {
      const dl = ((lon - lo + 540) % 360) - 180;
      return ((lat - la) / a) ** 2 + (dl / b) ** 2 < 1;
    });
    c.set(Math.abs(lat) > 74 ? '#f2f4f5' : isLand ? '#6f8f4e' : '#2f6aa3');
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.translate(0, y + R + 1.1, 0);
  const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true }));
  const k = new Kit();
  k.post(0, y - 0.6, 0, 2.6, 1.7, '#a9a59b', 16);
  m.add(k.mesh());
  return m;
}

const WHITE = '#f1efe8';
const GLASS = '#46586a';

/** Turn the kit so that x runs along a wall and +z points away from it. */
const face = (k: Kit, y: number, nx: number, nz: number) => k.place(0, y, 0, Math.atan2(nx, nz));

/** A round-headed (or pointed) window standing just off a wall, with a surround and glazing bars. */
function arch(k: Kit, x: number, y: number, w: number, spring: number, z: number, trim: string, glass = GLASS, pointed = 1) {
  const fan = (r: number, h: number, d: number, col: string) => {
    k.quad([x - r, y, d], [x + r, y, d], [x + r, y + spring, d], [x - r, y + spring, d], col);
    for (let i = 0, n = 10; i < n; i++) {
      const a = (i / n) * Math.PI, b = ((i + 1) / n) * Math.PI;
      const p = (t: number) => [x + r * Math.cos(t), y + spring + h * Math.sin(t) ** (pointed > 1 ? 0.8 : 1), d];
      k.quad([x, y + spring, d], p(a), p(b), p(b), col);
    }
  };
  const r = w / 2;
  fan(r + 0.28, (r + 0.28) * pointed, z, trim);
  fan(r, r * pointed, z + 0.04, glass);
  for (const o of [-w / 6, w / 6]) k.block(x + o, y, z + 0.06, 0.09, spring + r * 0.9 * pointed, 0.06, trim);
  for (let h = 1.6; h <= spring + 0.1; h += 1.55) k.block(x, y + h, z + 0.06, w, 0.09, 0.06, trim);
}

/** A white portico: four columns, an entablature and a pediment running back into the roof. */
function portico(w: number, eave: number, back: number, nx: number, nz: number, arched = false) {
  return (y: number) => {
    const k = new Kit();
    face(k, y, nx, nz);
    const rise = w * 0.24, top = eave + 0.1, zf = 1.75;
    for (const x of arched ? [-0.46, -0.27, 0.27, 0.46] : [-0.42, -0.15, 0.15, 0.42]) {
      k.block(x * w, -0.6, 1.2, 1.1, 0.9, 1.1, WHITE);
      k.tube([x * w, 0.3, 1.2], [x * w, eave - 1.5, 1.2], 0.45, 0.36, 12, WHITE);
      k.block(x * w, eave - 1.5, 1.2, 0.95, 0.25, 0.95, WHITE);
    }
    k.block(0, eave - 1.25, 0.8, w + 0.5, 1.35, zf + 0.15, WHITE);
    const L = -w / 2 - 0.5, R = w / 2 + 0.5;
    k.quad([L, top, zf], [R, top, zf], [0, top + rise, zf], [0, top + rise, zf], WHITE);
    k.quad([L, top, zf + 0.1], [0, top + rise, zf + 0.1], [0, top + rise, -back], [L, top, -back], SLATE);
    k.quad([0, top + rise, zf + 0.1], [R, top, zf + 0.1], [R, top, -back], [0, top + rise, -back], SLATE);
    k.quad([L, top - 0.02, -back], [R, top - 0.02, -back], [R, top - 0.02, zf], [L, top - 0.02, zf], WHITE);
    for (const s of [-1, 1]) {
      // The raking edges stand a little proud of the gable
      const a = s < 0 ? L : R;
      const q = [[a, top, zf + 0.14], [a, top + 0.34, zf + 0.14], [0, top + rise + 0.34, zf + 0.14], [0, top + rise, zf + 0.14]];
      if (s < 0) q.reverse();
      k.quad(q[0], q[1], q[2], q[3], '#fbfaf5');
    }
    if (arched) arch(k, 0, 0.15, w * 0.4, eave - 4.2, 0.1, WHITE);
    else {
      for (const s of [-1, 1]) k.block(s * 1.55, 0, 0.12, 0.35, 3.4, 0.24, WHITE);
      k.block(0, 3.2, 0.12, 3.6, 0.5, 0.3, WHITE);
      for (const s of [-1, 1]) for (const h of [1, 4.7]) k.block(s * w * 0.29, h, 0.08, 1.3, 1.9, 0.1, WHITE).block(s * w * 0.29, h + 0.12, 0.12, 1.05, 1.66, 0.08, GLASS);
    }
    return k.mesh();
  };
}

/** Tomasso Hall's white steeple: square base, louvred octagon, lantern, small dome and vane. Its height is estimated from photographs. */
function steeple(y: number): THREE.Mesh {
  const k = new Kit();
  face(k, y, 0.72, -0.694);
  k.block(0, 7, 0, 4.6, 6.6, 4.6, WHITE);
  k.block(0, 13.6, 0, 5.1, 0.4, 5.1, WHITE);
  for (const x of [-2.2, 2.2]) for (const z of [-2.2, 2.2]) k.post(x, 14, z, 0.14, 1.1, WHITE);
  k.post(0, 14, 0, 1.75, 4.4, WHITE, 8);
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    k.block(Math.sin(a) * 1.62, 14.8, Math.cos(a) * 1.62, i % 2 ? 0.16 : 0.85, 2.7, i % 2 ? 0.85 : 0.16, '#5e6a66');
  }
  k.post(0, 18.4, 0, 2.05, 0.35, WHITE, 8);
  k.post(0, 18.75, 0, 1.2, 2.6, WHITE, 8);
  k.post(0, 21.35, 0, 1.45, 0.25, WHITE, 8);
  k.tube([0, 21.6, 0], [0, 22.5, 0], 1.2, 0.85, 8, '#a9b8ab').tube([0, 22.5, 0], [0, 23.2, 0], 0.85, 0.2, 8, '#a9b8ab');
  k.tube([0, 23.2, 0], [0, 26, 0], 0.09, 0.03, 5, '#3c4147');
  k.block(0, 24.8, 0, 1.3, 0.07, 0.07, '#3c4147');
  return k.mesh();
}

/** The Commons' brick box: five tall arches to a side. */
function arcade(w: number, h: number, x0: number, nx: number, nz: number) {
  return (y: number) => {
    const k = new Kit();
    face(k, y, nx, nz);
    k.block(x0, 0, 0.07, w, h, 0.14, '#a4664c');
    for (let i = -2; i <= 2; i++) arch(k, x0 + i * 3.45, i === 0 && x0 === 0 ? 3.7 : 0.5, 2.6, i === 0 && x0 === 0 ? 5 : 8.2, 0.17, '#dfe0da');
    k.block(x0, h - 0.5, 0.12, w + 0.2, 0.6, 0.3, '#e4e0d3');
    // The glass doors, over the brick skin
    if (x0 === 0) {
      k.block(0, 0, 0.18, 3.9, 2.95, 0.06, '#2b2f33');
      for (const x of [-1.2, 0, 1.2]) k.block(x, 0.1, 0.22, 1.08, 2.7, 0.06, '#6f8798');
    }
    return k.mesh();
  };
}

function skylight(y: number): THREE.Mesh {
  const k = new Kit();
  k.place(0, y, 0, Math.PI / 4);
  k.block(0, 11.5, 0, 9.4, 1.2, 9.4, '#eceae4');
  k.tube([0, 12.7, 0], [0, 14.6, 0], 6.2, 0.1, 4, '#8fb0c2');
  return k.mesh();
}

/** Clapp Library's old limestone front: pilasters, two bronze figures either side of the doors, a deep cornice and an attic. */
function clappFront(y: number): THREE.Mesh {
  const k = new Kit();
  face(k, y, 0.943, 0.333);
  const W = 35.4, H = 12.9, stone = '#d9c9a9', pale = '#e6d9bd';
  for (const s of [-1, 1]) k.block(s * (W / 4 + 0.8), -1.5, 0.12, W / 2 - 1.6, H + 1.5, 0.24, stone);
  k.block(0, 3.6, 0.12, 3.3, H - 3.6, 0.24, stone);
  for (const x of [-14.8, -11.2, -7.6, 7.6, 11.2, 14.8]) {
    k.block(x, 1.7, 0.26, 2, 4.4, 0.12, pale).block(x, 1.9, 0.3, 1.5, 4, 0.12, GLASS);
    k.block(x, 1.9, 0.34, 0.1, 4, 0.1, '#4b4438').block(x, 4.6, 0.34, 1.5, 0.1, 0.1, '#4b4438');
  }
  for (const x of [-14.8, -11.2, -7.6, -3.5, 0, 3.5, 7.6, 11.2, 14.8]) k.block(x, 7.7, 0.26, 1.9, 1.9, 0.12, pale).block(x, 7.9, 0.3, 1.4, 1.5, 0.12, GLASS);
  for (const x of [-5.4, -1.85, 1.85, 5.4]) k.block(x, 0, 0.4, 0.85, 6.4, 0.5, pale);
  k.block(0, 6.4, 0.45, 12.4, 0.8, 0.65, pale);
  for (const x of [-3.6, 3.6]) {
    k.block(x, 0, 0.95, 1.2, 1.3, 1.2, pale);
    k.tube([x, 1.3, 0.95], [x, 3.2, 0.95], 0.44, 0.26, 8, '#4a4d43').tube([x, 3.2, 0.95], [x, 3.6, 0.95], 0.17, 0.15, 8, '#4a4d43');
  }
  k.block(0, 10.6, 0.4, W + 0.8, 0.7, 0.9, pale).block(0, H - 0.3, 0.2, W + 0.4, 0.5, 0.5, pale);
  // The real steps climb to the doors; here the ground meets them, so they are only shallow treads
  k.block(0, -0.8, 2.6, 13.5, 0.86, 4.4, '#b9b2a2').block(0, -0.8, 3.2, 14.6, 0.82, 5.6, '#a9a396');
  return k.mesh();
}

/** Alumnae Hall's north arcade, glazed since 2010, under a stone balustrade. */
function alumnaeArcade(y: number): THREE.Mesh {
  const k = new Kit();
  face(k, y, 0.247, -0.969);
  for (let i = -1; i <= 4; i++) {
    const x = 8.5 - i * 4.6;
    if (i === 0) k.block(x, 2.9, 0.2, 3.2, 0.2, 0.2, LIME);
    arch(k, x, i === 0 ? 2.9 : 0.1, 3.3, i === 0 ? 0.6 : 3.4, 0.12, LIME, '#5b5648');
    k.block(x + 2.3, -0.5, 0.2, 0.75, 6.2, 0.4, LIME);
  }
  k.block(8.5 - 5 * 4.6 + 2.3, -0.5, 0.2, 0.75, 6.2, 0.4, LIME);
  k.block(1.6, 5.7, 0.25, 29, 0.5, 0.6, LIME).block(1.6, 7, 0.25, 29, 0.22, 0.5, LIME);
  for (let x = -12.6; x < 16; x += 0.62) k.block(x, 6.2, 0.25, 0.2, 0.8, 0.2, LIME);
  return k.mesh();
}

/** Glavin Chapel: pale stone on three sides, a tall gridded glass wall on the fourth, and a steel sail above. */
function glavin(y: number): THREE.Mesh {
  const k = new Kit();
  k.place(0, y, 0, 0);
  const s = 14.1, H = 13.2, stone = '#d3d0c6';
  k.block(-0.15, -1, -s / 2, s, H + 1, 0.2, stone).block(-s / 2, -1, 0, 0.2, H + 1, s, stone);
  for (const z of [-4.2, 4.2]) k.block(s / 2, -1, z, 0.2, H + 1, 5.7, stone);
  k.block(s / 2, 3.1, 0, 0.2, H - 3.1, 2.8, stone);
  k.block(0, 0, s / 2 - 0.2, s, H, 0.2, '#6c8494');
  for (let x = -7; x <= 7.01; x += 1.75) k.block(x, 0, s / 2, 0.12, H, 0.24, WHITE);
  for (let h = 0; h <= H + 0.01; h += 1.65) k.block(0, h, s / 2, s, 0.12, 0.24, WHITE);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * 1.5, b = ((i + 1) / 7) * 1.5;
    k.tube([4.5 - Math.sin(a) * 1.6, 10 + i * 1.15, 6], [4.5 - Math.sin(b) * 1.6, 11.15 + i * 1.15, 6], 0.32 - i * 0.03, 0.29 - i * 0.03, 6, '#c3c9cc');
  }
  return k.mesh();
}

/** Houghton Chapel's west front: a great traceried window over a pointed doorway, between buttresses. */
function houghtonFront(y: number): THREE.Mesh {
  const k = new Kit();
  face(k, y, -0.947, -0.32);
  arch(k, 0, 4.4, 5, 2.6, 0.12, LIME, '#3f4a63', 1.15);
  for (const x of [-7.4, -3.7, 3.7, 7.4]) k.block(x, -1, 0.35, 0.9, Math.abs(x) > 5 ? 7 : 9.4, 0.9, STONE);
  k.block(0, 3.6, 0.2, 5.4, 0.4, 0.5, LIME);
  return k.mesh();
}

/** The leaning brick shaft over the Wang Campus Center. Where it stands and its height are estimates. */
function wangShaft(y: number): THREE.Mesh {
  const k = new Kit();
  k.place(0, y, 0, 0.5);
  const c = '#6f5351';
  const lo = [[-1.6, 12, 4], [1.6, 12, 4], [1.6, 12, -4], [-1.6, 12, -4]], hi = [[-1.1, 19, 3.2], [1.1, 19, 3.2], [1.1, 25, -5.4], [-1.1, 25, -5.4]];
  for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; k.quad(lo[i], lo[j], hi[j], hi[i], c); }
  k.quad(hi[0], hi[1], hi[2], hi[3], '#9aa3a8');
  return k.mesh();
}

/** Lawns that the aerials show open, where the random trees must keep off: x, z, radius. */
export const OPEN_LAWNS: [number, number, number][] = [[-264, -671, 17], [-60, -746, 27], [-154, -578, 15]];

export const REGION_LANDMARKS: RegionLandmark[] = [
  { name: 'Galen Stone Tower', at: [-3433, 29], build: stoneTower },
  { name: 'Houghton Chapel', at: [-3380, 194], build: chapelSpire },
  { name: 'Whitin Observatory', at: [-3207, -179], build: dome(4.2, 4.6, '#e9ebea') },
  { name: 'Whitin Observatory, small dome', at: [-3225, -208], build: dome(3, 4.2, '#e9ebea') },
  { name: 'Babson World Globe', at: [-33, -499], build: globe },
  { name: 'Tomasso Hall portico', at: [-84.4, -722.75], build: portico(11.2, 8.4, 9, 0.72, -0.694) },
  { name: 'Tomasso Hall campus portico', at: [-111, -695.5], build: portico(13.7, 8.4, 6, -0.72, 0.694, true) },
  { name: 'Tomasso Hall steeple', at: [-94.5, -715.5], build: steeple },
  { name: 'Babson Commons, front arches', at: [-177.15, -556.15], build: arcade(18.1, 14.9, 0, 0.702, -0.713) },
  { name: 'Babson Commons, side arches', at: [-177.4, -543.1], build: arcade(18.6, 14.9, 0.001, 0.71, 0.704) },
  { name: 'Babson Commons, garden arches', at: [-190.3, -555.8], build: arcade(18.6, 14.9, 0.001, -0.71, -0.704) },
  { name: 'Babson Commons skylight', at: [-184, -549.5], build: skylight },
  { name: 'Glavin Family Chapel', at: [-136.9, -439.2], build: glavin },
  { name: 'Olin Hall (Babson)', at: OLIN_HALL_AT, build: olinHall, walls: OLIN_HALL_WALLS },
  { name: 'Olin Hall (Babson) windows', at: OLIN_HALL_AT, build: olinHallLit, part: 'glow' },
  { name: 'Olin Hall (Babson) flowers', at: OLIN_HALL_AT, build: olinHallFlowers, part: 'flowers' },
  { name: 'Olin Hall (Babson) lettering', at: OLIN_HALL_AT, build: olinHallLettering },
  { name: 'Clapp Library front', at: [-3488.4, 203.1], build: clappFront },
  { name: 'Alumnae Hall arcade', at: [-3822.6, -178.35], build: alumnaeArcade },
  { name: 'Houghton Chapel front', at: [-3390.2, 190], build: houghtonFront },
  { name: 'Wang Campus Center shaft', at: [-3728, -146], build: wangShaft },
];
