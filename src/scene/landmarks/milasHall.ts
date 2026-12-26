import * as THREE from 'three';
import { clearPane } from '../textures';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Vec2 } from '../../types';
import { mulberry32 } from '../geo';
import { type FacadeTextureSet } from '../textures';
import type { LandmarkBuilder } from './types';
import { Skin, brickMaterial, metreUVs, type WindowSpec } from './skin';
import { createPolygonSlab, offsetPolygonOutward } from './util';

/**
 * Milas Hall (ex-Olin Center, OSM way 42527190), Perry Dean Rogers 2002: library, Norden Auditorium, admissions,
 * offices. South side of the O; the site falls about one storey from the O down to the south.
 * Reference photos (olin.edu 2025 "Olin Campus Wide" and "Campus Pic", Perry Dean 10 and 8, Commons "Olin Center
 * Sunset"):
 * - The west wing pokes north toward the O. Its tip and both long sides stand on square buff pilotis with the
 *   ground-floor glazing pulled back into a covered arcade.
 * - At the wing's north-east corner a 2.5-storey glass box in dark frames is cantilevered out over the plaza; under
 *   it an exposed dark steel stair (two flights, a mid landing) climbs from the plaza to level 2.
 *   "MILAS HALL" letters on the buff wall beside the stair.
 * - The long west facade (toward Parking Lot A and the Olin Way drop-off) has tall windows between light precast
 *   fins and a long, steeply flared dark grey canopy along its top.
 * - In the notch facing the O: the 4-storey glass atrium in a heavy dark frame, slightly taller than the roof,
 *   with the main doors under a dark band carrying the name.
 * - The east block facing the O has ribbon glass bands; elsewhere buff brick with punched windows.
 * Inferred (no photo): punched windows on the south and east faces, the lower-level (walkout) entrance and the
 * loading dock on the south side off the service road, the east side door, and the visitor door in the west arcade.
 */

const FH = 3.9; // floor-to-floor height
const ARCADE_DEPTH = 3.0;

// ---------- small canvas textures (local; textures.ts is shared) ----------

function canvasPair(w: number, h: number) {
  const a = document.createElement('canvas');
  a.width = w;
  a.height = h;
  const e = document.createElement('canvas');
  e.width = w;
  e.height = h;
  const ectx = e.getContext('2d')!;
  ectx.fillStyle = '#000';
  ectx.fillRect(0, 0, w, h);
  return { a, ctx: a.getContext('2d')!, e, ectx };
}

function tex(c: HTMLCanvasElement, srgb = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function buffBrick(ctx: CanvasRenderingContext2D, w: number, h: number, rng: () => number) {
  ctx.fillStyle = '#d9c9a8';
  ctx.fillRect(0, 0, w, h);
  for (let y = 0, row = 0; y < h; y += 5, row++) {
    const off = (row % 2) * 7;
    for (let x = -off; x < w; x += 14) {
      const d = rng() - 0.5;
      ctx.fillStyle = d > 0 ? `rgba(255,248,230,${d * 0.16})` : `rgba(90,70,40,${-d * 0.14})`;
      ctx.fillRect(x + 1, y + 1, 13, 4);
    }
    ctx.fillStyle = 'rgba(90,70,40,0.05)';
    ctx.fillRect(0, y, w, 1);
  }
}

function pane(ctx: CanvasRenderingContext2D, ectx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, _rng: () => number, _lit: number) {
  clearPane(ctx, ectx, x, y, w, h);
}

/** Framed window: silver frame, panes split by mullions (cols) and a transom at 'transom' (fraction from the top). */
function framedWindow(
  ctx: CanvasRenderingContext2D,
  ectx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  cols: number,
  transom: number,
  rng: () => number
) {
  ctx.fillStyle = 'rgba(80,64,40,0.25)'; // reveal shadow
  ctx.fillRect(x - 6, y - 6, w + 12, h + 10);
  ctx.fillStyle = '#b9bec2';
  ctx.fillRect(x - 4, y - 4, w + 8, h + 8);
  const cw = w / cols;
  for (let c = 0; c < cols; c++) pane(ctx, ectx, x + c * cw + 2, y + 2, cw - 4, h - 4, rng, 0.6);
  if (transom > 0) {
    ctx.fillStyle = '#b9bec2';
    ctx.fillRect(x, y + h * transom, w, 4);
    ectx.fillStyle = '#000';
    ectx.fillRect(x, y + h * transom, w, 4);
  }
}


/** Buff brick bay between two precast fins, one tall window per floor. Tile = 3 m x 2 floors (256 x 512). */
function makeTall(): FacadeTextureSet {
  const { a, ctx, e, ectx } = canvasPair(256, 512);
  const rng = mulberry32(4202);
  buffBrick(ctx, 256, 512, rng);
  for (let f = 0; f < 2; f++) {
    const fy = f * 256;
    ctx.fillStyle = '#cbb995';
    ctx.fillRect(0, fy + 248, 256, 8);
    framedWindow(ctx, ectx, 62, fy + 30, 132, 200, 2, 0.3, rng);
  }
  // Soft shadow of the fins on both edges of the bay
  const g = ctx.createLinearGradient(0, 0, 40, 0);
  g.addColorStop(0, 'rgba(60,50,35,0.22)');
  g.addColorStop(1, 'rgba(60,50,35,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 40, 512);
  return { glass: true, map: tex(a), emissiveMap: tex(e) };
}


/** Buff herringbone pavers matching the Oval, with subtle dark-brown & cream diamond accents (tile = 3.2 m). */
function makeTerraceHerringbone(): THREE.CanvasTexture {
  const U = 32;
  const s = 512;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d')!;
  const rng = mulberry32(4219);
  const px = s / U;
  g.fillStyle = '#ae9a7e';
  g.fillRect(0, 0, s, s);
  const brick = (x: number, y: number, w: number, h: number) => {
    const v = rng();
    const l = 66 + v * 10;
    g.fillStyle = `hsl(${33 + (rng() - 0.5) * 8}, ${34 + v * 10}%, ${l}%)`;
    for (const ox of [0, -U]) {
      for (const oy of [0, -U]) {
        g.fillRect((x + ox) * px + 0.7, (y + oy) * px + 0.7, w * px - 1.4, h * px - 1.4);
      }
    }
  };
  for (let k = 0; k < U; k++) {
    for (let m = 0; m < 8; m++) {
      const x = (((k + 2 * m) % U) + U) % U;
      const y = (((k - 2 * m) % U) + U) % U;
      brick(x, y, 2, 1);
      brick(x, (y + 1) % U, 1, 2);
    }
  }
  // Subtle dark-brown & cream diamond inlay pavers visible on the real Milas terrace photos
  for (const [cx, cy] of [
    [8, 8],
    [24, 24],
  ] as const) {
    g.fillStyle = '#5e3c32';
    g.fillRect((cx - 1) * px, (cy - 1) * px, px * 2, px * 2);
    g.fillStyle = '#ece6d9';
    g.fillRect((cx - 0.45) * px, (cy - 0.45) * px, px * 0.9, px * 0.9);
  }
  return tex(c);
}


/** Name plates. Top quarter: white letters on the dark atrium band. Rest: dark letters on transparency (wall). */
function makeLetters(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 512);
  ctx.fillStyle = '#5a6168';
  ctx.fillRect(0, 0, 512, 128);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#f2f2ee';
  ctx.font = 'bold 74px Helvetica, Arial, sans-serif';
  ctx.fillText('MILAS HALL', 256, 66, 480);
  ctx.fillStyle = '#3b3631';
  ctx.font = 'bold 150px Helvetica, Arial, sans-serif';
  ctx.fillText('MILAS', 256, 230, 500);
  ctx.fillText('HALL', 256, 400, 500);
  const t = tex(c);
  t.userData.keepSize = true;
  return t;
}

// ---------- geometry accumulation ----------

type V3 = [number, number, number];
interface Acc {
  p: number[];
  n: number[];
  uv: number[];
}
const newAcc = (): Acc => ({ p: [], n: [], uv: [] });

function tri(a: Acc, v: V3[], t: [number, number][], nrm: V3) {
  const ux = v[1][0] - v[0][0], uy = v[1][1] - v[0][1], uz = v[1][2] - v[0][2];
  const wx = v[2][0] - v[0][0], wy = v[2][1] - v[0][1], wz = v[2][2] - v[0][2];
  const cx = uy * wz - uz * wy, cy = uz * wx - ux * wz, cz = ux * wy - uy * wx;
  const order = cx * nrm[0] + cy * nrm[1] + cz * nrm[2] >= 0 ? [0, 1, 2] : [0, 2, 1];
  for (const k of order) {
    a.p.push(...v[k]);
    a.n.push(...nrm);
    a.uv.push(...t[k]);
  }
}

function quad(a: Acc, v: [V3, V3, V3, V3], t: [[number, number], [number, number], [number, number], [number, number]], nrm: V3) {
  tri(a, [v[0], v[1], v[2]], [t[0], t[1], t[2]], nrm);
  tri(a, [v[0], v[2], v[3]], [t[0], t[2], t[3]], nrm);
}

/** Vertical wall quad from p to q facing n, v measured from vRef so floor lines line up on every face. */
function wall(a: Acc, p: Vec2, q: Vec2, n: Vec2, y0: number, y1: number, tw: number, th: number, vRef: number, u0 = 0) {
  const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
  if (len < 0.02 || y1 - y0 < 0.02) return;
  const u1 = u0 + len / tw;
  const v0 = (y0 - vRef) / th;
  const v1 = (y1 - vRef) / th;
  quad(
    a,
    [
      [p[0], y0, p[1]],
      [q[0], y0, q[1]],
      [q[0], y1, q[1]],
      [p[0], y1, p[1]],
    ],
    [
      [u0, v0],
      [u1, v0],
      [u1, v1],
      [u0, v1],
    ],
    [n[0], 0, n[1]]
  );
}

function appendGeo(a: Acc, g: THREE.BufferGeometry) {
  const geo = g.index ? g.toNonIndexed() : g;
  const P = geo.getAttribute('position');
  const N = geo.getAttribute('normal');
  const U = geo.getAttribute('uv');
  for (let i = 0; i < P.count; i++) {
    a.p.push(P.getX(i), P.getY(i), P.getZ(i));
    a.n.push(N.getX(i), N.getY(i), N.getZ(i));
    a.uv.push(U ? U.getX(i) : 0, U ? U.getY(i) : 0);
  }
}

/** Box (w along the face, h up, d along the normal) centred at (x, y, z); tilt lifts its outer (+normal) end. */
function box(a: Acc, w: number, h: number, d: number, x: number, y: number, z: number, nx = 0, nz = 1, tilt = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (tilt) g.rotateX(-tilt);
  g.rotateY(Math.atan2(nx, nz));
  g.translate(x, y, z);
  appendGeo(a, g);
}

function toGeo(a: Acc): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(a.p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(a.n, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(a.uv, 2));
  return g;
}

function pointInPoly(x: number, z: number, poly: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

const sub = (a: Vec2, b: Vec2): Vec2 => [a[0] - b[0], a[1] - b[1]];
const add = (a: Vec2, b: Vec2, k = 1): Vec2 => [a[0] + b[0] * k, a[1] + b[1] * k];
const unit = (a: Vec2): Vec2 => {
  const l = Math.hypot(a[0], a[1]) || 1;
  return [a[0] / l, a[1] / l];
};
const dist = (a: Vec2, b: Vec2) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Intersection of the lines p1 + t*d1 and p2 + s*d2. */
function intersect(p1: Vec2, d1: Vec2, p2: Vec2, d2: Vec2): Vec2 {
  const den = d1[0] * d2[1] - d1[1] * d2[0];
  if (Math.abs(den) < 1e-6) return p2;
  const t = ((p2[0] - p1[0]) * d2[1] - (p2[1] - p1[1]) * d2[0]) / den;
  return add(p1, d1, t);
}

/** A flat roof lid, w along the face and d back from it. */
function orientedDeck(w: number, d: number, c: Vec2, y: number, n: Vec2): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, 0.08, d);
  g.rotateY(Math.atan2(n[0], n[1]));
  g.translate(c[0], y, c[1]);
  return g;
}

export const buildMilasHall: LandmarkBuilder = (ctx) => {
  const { poly, shared, geo } = ctx;
  const g = new THREE.Group();
  const el = (p: Vec2) => geo.getElevation(p[0], p[1]);

  // Key corners, snapped to the footprint so small data changes carry through
  const V = (x: number, z: number): Vec2 => poly.reduce((b, p) => (dist(p, [x, z]) < dist(b, [x, z]) ? p : b), poly[0]);
  const A = V(-51.03, 12.2); // north-west tip of the west wing
  const NE = V(-43.35, 12.31); // north-east tip of the west wing
  const C0 = V(-43.35, 28.71); // wing / atrium inside corner
  const C5 = V(-31.46, 28.71); // atrium / east block corner
  const E5 = V(-31.68, 20.77); // north-west corner of the east block
  const E4 = V(-14.48, 21.05); // north-east corner of the east block
  const B = V(-73.26, 66.8); // south end of the long west facade

  const outN = (p: Vec2, q: Vec2): Vec2 => {
    const d = unit(sub(q, p));
    const n: Vec2 = [d[1], -d[0]];
    const m: Vec2 = [(p[0] + q[0]) / 2 + n[0] * 0.3, (p[1] + q[1]) / 2 + n[1] * 0.3];
    return pointInPoly(m[0], m[1], poly) ? [-n[0], -n[1]] : n;
  };
  const isEdge = (p: Vec2, q: Vec2, a: Vec2, b: Vec2) => (p === a && q === b) || (p === b && q === a);

  // Harmonized datums matching terrain/Oval/terrace/Lower East Court
  const yO = 2.5; // Oval plaza & Upper East Overlook Terrace
  const yL = yO - FH; // -1.40 m (matches flat Lower East Court ground!)
  const y2 = yO + FH;
  const yR = yO + 3 * FH; // 3 full stories above the Oval terrace
  const yAt = yO + 4 * FH + 0.4; // the atrium stands a full storey above the wings (photos from the O, 2008 and about 2021)

  const accTall = newAcc();
  const accGlass = newAcc();
  const accFascia = newAcc();
  const accPlinth = newAcc();
  const accBuff = newAcc();
  const accBrick = newAcc();
  const accPrecast = newAcc();
  const accSilver = newAcc();
  const accZinc = newAcc();
  const accFrost = newAcc();
  const accSlate = newAcc();
  const accSafety = newAcc();
  const accDoor = newAcc();
  const accLetters = newAcc();
  const accCanopy = newAcc(); // flared canopy: its own roof material so it takes snow
  const accTerracePave = newAcc();

  const E0 = V(-13.99, 65.28);
  const GT = 6; // curtain-wall tile width
  const TH = 2 * FH; // every wall texture is two floors tall

  const skin = new Skin(ctx);
  const buffBrick = brickMaterial('buff'), redBrick = brickMaterial('red');
  /** Brick with a line of windows on each floor: red below the O's level, buff above. */
  const brickWall = (p: Vec2, q: Vec2, n: Vec2, y0: number, y1: number, spec: WindowSpec, gap: number, sill = 1.0) => {
    const len = dist(p, q);
    skin.wall(redBrick, p, q, n[0], n[1], y0, Math.max(y0, Math.min(y1, yO)));
    skin.wall(buffBrick, p, q, n[0], n[1], Math.max(y0, yO), y1);
    if (len < 2.6) return;
    const k = Math.max(1, Math.round((len - 0.8) / gap));
    for (const f of [yL, yO, y2, y2 + FH]) {
      if (f + sill < y0 || f + sill + spec.h > y1) continue;
      for (let i = 0; i < k; i++) skin.window({ p, q, nx: n[0], nz: n[1] }, 0.4 + ((i + 0.5) * (len - 0.8)) / k, f + sill, spec);
    }
  };
  /**
   * The library's front on the O: three storeys of glass in a buff brick frame, four bays a floor, with white bands
   * at the floors, a pale opaque row at the foot of each storey and a zinc band along the top.
   */
  const libraryFront = (p: Vec2, q: Vec2, n: Vec2) => {
    const dir = unit(sub(q, p)), len = dist(p, q), pier = 0.75, bays = 4, bw = (len - 2 * pier) / bays;
    const a = add(p, dir, pier), b = add(p, dir, len - pier);
    skin.wall(buffBrick, p, a, n[0], n[1], yL, yR, 0.12);
    skin.wall(buffBrick, b, q, n[0], n[1], yL, yR, 0.12);
    for (const e of [a, b]) { // the piers stand a little proud of the glass
      const s = e === a ? 1 : -1;
      skin.wall(buffBrick, e, add(e, n, 0.12), dir[0] * s, dir[1] * s, yL, yR);
    }
    wall(accPrecast, a, b, n, yL, yR, 1, 1, yL);
    for (const f of [yO, y2, y2 + FH]) {
      for (let i = 0; i < bays; i++) skin.window({ p, q, nx: n[0], nz: n[1] }, pier + (i + 0.5) * bw, f + 0.14, { w: bw - 0.1, h: FH - 0.72, cols: 3, rows: [0.22, 0.28, 0.5], spandrel: [0], sill: false });
    }
    const c = add(add(p, dir, len / 2), n, 0.1);
    box(accZinc, len + 0.3, 0.75, 0.3, c[0], yR - 0.12, c[1], n[0], n[1]);
  };
  // ---------- main walls ----------
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    const n = outN(p, q);
    if (isEdge(p, q, C0, NE) || isEdge(p, q, NE, A) || isEdge(p, q, A, B)) continue; // arcade / fin facade below
    if (isEdge(p, q, C0, C5)) wall(accGlass, p, q, n, yL, yAt, GT, TH, yL);
    else if (isEdge(p, q, C5, E5)) brickWall(p, q, n, yL, yR, { w: 0.8, h: 2.1, rows: [0.3, 0.7] }, 3.6, 0.9);
    else if (isEdge(p, q, E5, E4)) libraryFront(p, q, n);
    else if (isEdge(p, q, E0, E4)) brickWall(p, q, n, yO, yR, { w: 0.95, h: 1.95, rows: [0.3, 0.7] }, 4.4); // upper east face has narrow single-pane vertical windows
    else brickWall(p, q, n, yL, yR, { w: 1.5, h: 1.8, cols: 2, rows: [0.3, 0.7] }, 4);
  }
  // Lower east base band beneath yO (mostly hidden behind brick return/podium/storefront)
  wall(accBrick, E0, E4, outN(E0, E4), yL - 1.6, yO, 3.2, 2.4, yL);

  // ---------- west wing: pilotis arcade on the east side, the tip and the north part of the west facade ----------
  const u9 = unit(sub(B, A));
  const L9 = dist(A, B);
  const sA = Math.min(L9 - 6, L9 * 0.76);
  const S = add(A, u9, sA);
  const n7 = outN(C0, NE);
  const n8 = outN(NE, A);
  const n9 = outN(A, B);
  const d = ARCADE_DEPTH;
  const pts: Vec2[] = [C0, NE, A, S];
  const ns: Vec2[] = [n7, n8, n9];
  const ins: Vec2[] = [
    add(C0, n7, -d),
    intersect(add(C0, n7, -d), sub(NE, C0), add(NE, n8, -d), sub(A, NE)),
    intersect(add(NE, n8, -d), sub(A, NE), add(A, n9, -d), u9),
    add(S, n9, -d),
  ];
  for (let k = 0; k < 3; k++) {
    const P = pts[k];
    const Q = pts[k + 1];
    const n = ns[k];
    const IP = ins[k];
    const IQ = ins[k + 1];
    if (k === 2) wall(accTall, P, Q, n, y2, yR, 3, TH, yL);
    else if (k === 1) brickWall(P, Q, n, y2, yR, { w: 3.9, h: 1.7, cols: 5 }, 1e6, FH + 1.0); // one pair over the doors
    else {
      // The court side is solid brick with one short strip window a floor next to the atrium; the corner bays come below
      skin.wall(buffBrick, P, Q, n[0], n[1], y2, yR);
      for (const f of [y2, y2 + FH]) skin.window({ p: P, q: Q, nx: n[0], nz: n[1] }, 3.4, f + 1.05, { w: 4.4, h: 1.35, cols: 4 });
    }
    quad(
      accPlinth,
      [
        [P[0], y2, P[1]],
        [Q[0], y2, Q[1]],
        [IQ[0], y2, IQ[1]],
        [IP[0], y2, IP[1]],
      ],
      [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ],
      [0, -1, 0]
    );
    const gLow = Math.min(el(P), el(Q)) - 1.5;
    wall(accGlass, IP, IQ, n, gLow, y2, 3, TH, yL);
    // Square buff piers along the outer line + solid pier colliders
    const len = dist(P, Q);
    const dir = unit(sub(Q, P));
    const step = k === 2 ? 6 : len / Math.max(1, Math.round(len / 5.5));
    for (let s = 0; s < len - 0.8; s += step) {
      const c = add(add(P, dir, s), n, -0.45);
      const yb = el(c) - 1.6;
      box(accBuff, 0.85, y2 - yb, 0.85, c[0], (y2 + yb) / 2, c[1], n[0], n[1]);
      if (k === 2) {
        geo.addSegmentCollider([c[0] - 0.35, c[1] - 0.35], [c[0] + 0.35, c[1] + 0.35], 0.85, y2 - yb, 'MilasPier');
      }
    }
    if (k === 2) {
      // Recessed west arcade back-wall collider so player can walk inside the arcade / ADA ramp
      geo.addSegmentCollider(IP, IQ, 0.6, y2 - yL + 1.0, 'MilasArcadeWall');
    }
  }
  {
    // Last pier, and buff returns closing the arcade at both ends
    const c = add(S, n9, -0.45);
    const yb = el(c) - 1.6;
    box(accBuff, 0.85, y2 - yb, 0.85, c[0], (y2 + yb) / 2, c[1], n9[0], n9[1]);
    const e7n = unit(sub(NE, C0));
    skin.wall(buffBrick, S, ins[3], -u9[0], -u9[1], yL - 1.4, y2);
    skin.wall(buffBrick, C0, ins[0], e7n[0], e7n[1], yL, y2);
  }
  // South part of the west facade: full height down to the walkout level
  wall(accTall, S, B, n9, yL - 1.4, yR, 3, TH, yL, sA / 3);

  // Light precast fins on the west facade, one per 3 m bay, upper floors only
  for (let s = 3; s < L9 - 0.5; s += 3) {
    const c = add(add(A, u9, s), n9, 0.42);
    box(accPrecast, 0.3, yR - 0.3 - y2, 0.85, c[0], (y2 + yR - 0.3) / 2, c[1], n9[0], n9[1]);
  }
  // Sleek flared dark canopy springing from the top of the west facade
  {
    const D = 3.5;
    const th = 0.17;
    const m = add(add(A, u9, L9 / 2), n9, (D / 2) * Math.cos(th) - 0.3);
    box(accCanopy, L9 + 1.2, 0.24, D, m[0], yR + 0.35 + (D / 2) * Math.sin(th), m[1], n9[0], n9[1], th);
  }

  // ---------- roof & silver rooftop louver screen ----------
  appendGeo(accFascia, createPolygonSlab(offsetPolygonOutward(poly, 0.9), yR - 0.25, 0.7));
  const deck = new THREE.Mesh(createPolygonSlab(offsetPolygonOutward(poly, 0.55), yR + 0.45, 0.06), ctx.roofMat('#d3d2cc', 0.85, 0.05));
  deck.receiveShadow = true;
  g.add(deck);
  {
    // The long zinc plant room over the library, with louvres toward the O and its own white roof (2025 aerial photo)
    const [x0, x1, z0, z1] = [-29.4, -16.6, 30.6, 62.6];
    box(accZinc, x1 - x0, 3, z1 - z0, (x0 + x1) / 2, yR + 1.9, (z0 + z1) / 2);
    const lid = new THREE.Mesh(orientedDeck(x1 - x0 + 0.3, z1 - z0 + 0.3, [(x0 + x1) / 2, (z0 + z1) / 2], yR + 3.44, [0, 1]), ctx.roofMat('#d3d2cc', 0.85, 0.05));
    lid.receiveShadow = true;
    g.add(lid);
    for (let y = yR + 0.75; y < yR + 2.5; y += 0.2) box(accFascia, x1 - x0 - 1.6, 0.07, 0.1, (x0 + x1) / 2, y, z0 - 0.04, 0, -1);
    const flue = new THREE.CylinderGeometry(0.11, 0.11, 2.4, 10);
    flue.translate(-22, yR + 4.4, 34);
    appendGeo(accSilver, flue);
  }

  // ---------- glass atrium in the notch facing the O ----------
  {
    const n6 = outN(C0, C5);
    const dir = unit(sub(C5, C0));
    const len = dist(C0, C5);
    const back = 23; // the high roof runs well back over the building (2025 aerial photo)
    const at = (along: number, out: number) => add(add(C0, dir, along), n6, out);
    const cap = at(len / 2, -back / 2 + 0.35);
    box(accZinc, len + 1.2, 0.95, back + 1.1, cap[0], yAt + 0.15, cap[1], n6[0], n6[1]);
    const lid = new THREE.Mesh(orientedDeck(len + 0.6, back + 0.5, at(len / 2, -back / 2 + 0.35), yAt + 0.66, n6), ctx.roofMat('#d3d2cc', 0.85, 0.05));
    lid.receiveShadow = true;
    g.add(lid);
    // Above the wings' roofs its sides are glass at the front and zinc behind
    for (const s of [0, len]) {
      const w = s ? dir : ([-dir[0], -dir[1]] as Vec2);
      wall(accGlass, at(s, 0), at(s, -4.5), w, yR + 0.45, yAt, GT, TH, yL);
      const c = at(s, -(4.5 + back) / 2);
      box(accZinc, back - 4.5, yAt - yR, 0.24, c[0], (yR + yAt) / 2, c[1], w[0], w[1]);
    }
    const rear = at(len / 2, -back);
    box(accZinc, len, yAt - yR, 0.24, rear[0], (yR + yAt) / 2, rear[1], n6[0], n6[1]);
    // The heavy zinc frame round the curtain wall
    for (const s of [0.35, len - 0.35]) {
      const c = at(s, 0.3);
      box(accZinc, 0.9, yAt - yL, 0.7, c[0], (yAt + yL) / 2, c[1], n6[0], n6[1]);
    }
    // Main O entrance: two pairs of doors under a dark band with the name
    const gd = Math.max(el(add(C0, dir, len * 0.3)), el(add(C0, dir, len * 0.7)));
    const bandY = gd + 3.3;
    const bc = add(add(C0, dir, len / 2), n6, 0.2);
    box(accZinc, 6.4, 0.8, 0.5, bc[0], bandY, bc[1], n6[0], n6[1]); // a header over the doors only, not right across
    for (const s of [-3.1, 3.1]) { const c = add(bc, dir, s); box(accSilver, 0.18, bandY - gd, 0.4, c[0], (gd + bandY) / 2, c[1], n6[0], n6[1]); }
    const lc = add(add(C0, dir, len / 2), n6, 0.38);
    const lp = add(lc, dir, 1.9); // reader faces south: text runs east to west
    const lq = add(lc, dir, -1.9);
    quad(
      accLetters,
      [
        [lp[0], bandY - 0.45, lp[1]],
        [lq[0], bandY - 0.45, lq[1]],
        [lq[0], bandY + 0.45, lq[1]],
        [lp[0], bandY + 0.45, lp[1]],
      ],
      [
        [0, 0.75],
        [1, 0.75],
        [1, 1],
        [0, 1],
      ],
      [n6[0], 0, n6[1]]
    );
    for (const s of [len / 2 - 1.45, len / 2 + 1.45]) {
      addDoor(add(C0, dir, s), dir, n6, gd, 2.5, 2.6);
    }
  }

  // Five granite balls in a line in front of the atrium (Street View; their exact spots are read by eye)
  for (let i = 0; i < 5; i++) {
    const [x, z] = [-41.6 + i * 2.1, 21.4];
    const ball = new THREE.SphereGeometry(0.34, 20, 14);
    ball.translate(x, el([x, z]) + 0.3, z);
    appendGeo(accPlinth, ball);
    geo.addSegmentCollider([x - 0.1, z], [x + 0.1, z], 0.5, 0.65, 'Granite ball');
  }

  // ---------- cantilevered glass box at the wing's north-east corner, with the steel stair under it ----------
  {
    const e7 = unit(sub(C0, NE)); // along the east face, toward the atrium (south)
    const e8 = unit(sub(A, NE)); // along the north face, toward the west tip
    // Box corners in (along-east-face, along-north-face) offsets from NE
    const P = (a: number, b: number, out7 = 0, out8 = 0): Vec2 => add(add(add(add(NE, e7, a), e8, b), n7, out7), n8, out8);
    const yb0 = y2 + 2.5;
    const yb1 = yR + 0.5;
    const out7 = 2.15; // projection east of the east face
    const out8 = 1.1; // projection north of the north face
    const depth7 = 5.4; // length along the east face
    const width8 = 4.2; // length along the north face
    const nw = P(0, width8, 0, out8);
    const ne = P(0, 0, out7, out8);
    const se = P(depth7, 0, out7, 0);
    const sw = P(depth7, 0, 0, 0);
    wall(accGlass, nw, ne, n8, yb0, yb1, GT, TH, yL);
    wall(accGlass, ne, se, n7, yb0, yb1, GT, TH, yL);
    wall(accGlass, sw, se, [-n8[0], -n8[1]], yb0, yb1, GT, TH, yL);
    wall(accGlass, nw, P(0, width8, 0, 0), [-n7[0], -n7[1]], yb0, yb1, GT, TH, yL);
    // Dark cap, dark bottom slab, dark corner posts
    const cx = (nw[0] + se[0]) / 2;
    const cz = (nw[1] + se[1]) / 2;
    const w8 = width8 + out7;
    const w7 = depth7 + out8;
    box(accZinc, w8 + 1.1, 0.8, w7 + 1.1, cx, yb1 + 0.35, cz, n8[0], n8[1]);
    box(accZinc, w8, 0.5, w7, cx, yb0 - 0.2, cz, n8[0], n8[1]);
    // Solid zinc between the glass and the brick, and folded down under the box behind the stair
    {
      const c = P(depth7 + 0.35, 0, out7 / 2);
      box(accZinc, 0.7, yb1 - y2 + 0.2, out7, c[0], (y2 + yb1) / 2, c[1], n7[0], n7[1]);
      box(accZinc, out7, yb1 - y2 + 0.2, 0.7, c[0], (y2 + yb1) / 2, c[1], n7[0], n7[1]);
      const u = P(depth7 / 2 - 0.2, 0, out7 / 2 - 0.02);
      box(accZinc, depth7 + 0.6, 0.18, out7 + 0.1, u[0], yb0 - 0.52, u[1], n7[0], n7[1]);
    }
    for (const c of [nw, ne, se]) box(accFascia, 0.22, yb1 - yb0, 0.22, c[0], (yb0 + yb1) / 2, c[1], n8[0], n8[1]);

    // Exterior dark steel stair along the east face: top landing at level 2 under the box, mid landing, 2 flights
    const sw0 = 0.15;
    const sw1 = 2.0;
    const sW = sw1 - sw0;
    const along = (a: number, o: number) => add(add(NE, e7, a), n7, o); // a: south along the face, o: out from it
    const oc = (sw0 + sw1) / 2;
    const riser = 0.18;
    const run = 0.3;
    const flight = (a0: number, yTop: number, yBot: number) => {
      const nSteps = Math.max(2, Math.round((yTop - yBot) / riser));
      const r = (yTop - yBot) / nSteps;
      const lenF = nSteps * run;
      for (let k = 0; k < nSteps; k++) {
        const c = along(a0 + (k + 0.5) * run, oc);
        box(accFascia, sW, 0.06, run + 0.02, c[0], yTop - (k + 1) * r + 0.03, c[1], e7[0], e7[1]);
      }
      const ang = Math.atan2(yTop - yBot, lenF);
      const slope = Math.hypot(yTop - yBot, lenF);
      const mc = along(a0 + lenF / 2, oc);
      box(accFascia, sW, 0.28, slope, mc[0], (yTop + yBot) / 2 - 0.22, mc[1], e7[0], e7[1], -ang);
      for (const o of [sw0 + 0.04, sw1 - 0.04]) {
        const rc = along(a0 + lenF / 2, o);
        box(accSilver, 0.05, 0.05, slope, rc[0], (yTop + yBot) / 2 + 0.95, rc[1], e7[0], e7[1], -ang);
        for (let a = a0 + 0.2; a < a0 + lenF; a += 0.16) {
          const pc = along(a, o), y = yTop + ((a - a0) / lenF) * (yBot - yTop);
          box(accSilver, 0.02, 0.92, 0.02, pc[0], y + 0.5, pc[1], e7[0], e7[1]);
        }
        // White stringer along the edge of the steps
        const st = along(a0 + lenF / 2, o + (o > oc ? 0.05 : -0.05));
        box(accPrecast, 0.06, 0.34, slope, st[0], (yTop + yBot) / 2 - 0.12, st[1], e7[0], e7[1], -ang);
        for (const [a, y] of [
          [a0 + 0.1, yTop],
          [a0 + lenF - 0.1, yBot],
        ]) {
          const pc = along(a, o);
          box(accSilver, 0.05, 0.95, 0.05, pc[0], y + 0.47, pc[1], e7[0], e7[1]);
        }
      }
      return a0 + lenF;
    };
    const landing = (a0: number, a1: number, y: number, guardNorth: boolean) => {
      const c = along((a0 + a1) / 2, oc);
      box(accFascia, sW, 0.22, a1 - a0, c[0], y - 0.11, c[1], e7[0], e7[1]);
      const rc = along((a0 + a1) / 2, sw1 - 0.04);
      box(accSilver, 0.05, 0.05, a1 - a0, rc[0], y + 1.0, rc[1], e7[0], e7[1]);
      box(accSilver, 0.04, 0.9, a1 - a0, rc[0], y + 0.5, rc[1], e7[0], e7[1]); // mesh infill panel, read as a solid strip
      if (guardNorth) {
        const nc = along(a0 + 0.04, oc);
        box(accSilver, sW, 1.0, 0.05, nc[0], y + 0.5, nc[1], e7[0], e7[1]);
      }
      // Slim steel posts down to the plaza
      const po = along(a1 - 0.1, sw1 - 0.1);
      const gy = el(po) - 0.3;
      box(accFascia, 0.16, y - gy, 0.16, po[0], (y + gy) / 2, po[1], e7[0], e7[1]);
    };
    const yTopL = y2;
    const yMid = y2 - 2.15;
    landing(0.1, 2.3, yTopL, true);
    const aMid0 = flight(2.3, yTopL, yMid);
    landing(aMid0, aMid0 + 1.6, yMid, false);
    const gBot = yO + 0.02;
    const aBot1 = flight(aMid0 + 1.6, yMid, gBot);
    // Register light-grey clad NE switchback stair flights in CampusGeo
    geo.flights.push({
      a: along(2.3, oc),
      b: along(aMid0, oc),
      halfW: sW / 2 + 0.2,
      yAt: (t) => yTopL + t * (yMid - yTopL),
    });
    geo.flights.push({
      a: along(aMid0 + 1.6, oc),
      b: along(aBot1, oc),
      halfW: sW / 2 + 0.2,
      yAt: (t) => yMid + t * (gBot - yMid),
    });
    // Level-2 door off the top landing
    addDoor(along(1.2, 0), e7, n7, y2, 1.9, 2.4);

    // "MILAS / HALL" letters on the buff wall of the wing tip, beside the stair
    const lc = add(add(NE, e8, width8 + (dist(NE, A) - width8) / 2), n8, 0.06);
    const lp = add(lc, e8, -1.2); // text runs east to west for a reader facing south
    const lq = add(lc, e8, 1.2);
    const ly = y2 + 1.6;
    quad(
      accLetters,
      [
        [lp[0], ly - 0.9, lp[1]],
        [lq[0], ly - 0.9, lq[1]],
        [lq[0], ly + 0.9, lq[1]],
        [lp[0], ly + 0.9, lp[1]],
      ],
      [
        [0, 0],
        [1, 0],
        [1, 0.75],
        [0, 0.75],
      ],
      [n8[0], 0, n8[1]]
    );

    // Stacked glass bays on the east face of the wing (levels 2 and 3)
    for (const yb of [y2 + 0.5, y2 + FH + 0.5]) {
      const a0 = 7.9; // right beside the zinc of the corner box
      const b0 = along(a0 - 1.6, 0);
      const b1 = along(a0 - 1.6, 0.75);
      const b2 = along(a0 + 1.6, 0.75);
      const b3 = along(a0 + 1.6, 0);
      const yt = yb + FH - 1.1;
      wall(accGlass, b1, b2, n7, yb, yt, GT, TH, yL);
      wall(accGlass, b0, b1, [-e7[0], -e7[1]], yb, yt, GT, TH, yL);
      wall(accGlass, b2, b3, e7, yb, yt, GT, TH, yL);
      const bc = along(a0, 0.4);
      box(accFascia, 3.5, 0.22, 0.95, bc[0], yt + 0.1, bc[1], n7[0], n7[1]);
      box(accFascia, 3.5, 0.22, 0.95, bc[0], yb - 0.1, bc[1], n7[0], n7[1]);
    }
  }

  // ---------- arcade doors: north tip, east passage, west visitor / admissions door ----------
  {
    const doorOn = (k: number, f: number, w: number) => {
      const IP = ins[k];
      const IQ = ins[k + 1];
      const dir = unit(sub(IQ, IP));
      const c = add(IP, dir, dist(IP, IQ) * f);
      addDoor(c, dir, ns[k], el(c), w, 2.6);
    };
    doorOn(0, 0.55, 2.4);
    doorOn(1, 0.5, 2.4);
    // Flat west arcade doors placed explicitly near north and south ends
    doorOn(2, 0.14, 2.6);
    doorOn(2, 0.9, 2.4);
  }

  // ---------- south (walkout lower level) doors & detailed loading dock ----------
  {
    const S0 = V(-67.92, 72.07);
    const S1 = V(-23.71, 65.93);
    const nS = outN(S0, S1);
    const dS = unit(sub(S1, S0));
    // Lower-level entrance (auditorium / library side) with a flat dark canopy and flush 0.18 m pad
    const pe = add(S0, dS, dist(S0, S1) * 0.28);
    const ge = el(pe);
    addDoor(pe, dS, nS, ge, 2.6, 2.6);
    const cc = add(pe, nS, 1.3);
    box(accFascia, 4.6, 0.3, 2.6, cc[0], ge + 3.2, cc[1], nS[0], nS[1]);
    const pc = add(pe, nS, 1.6);
    box(accPlinth, 5.2, 0.22, 3.2, pc[0], ge + 0.04, pc[1], nS[0], nS[1]);
    // Loading dock at the end of the service road: flush pad, sectional roll-up slats, jambs, bumpers & safety bollards
    const pl = add(S0, dS, dist(S0, S1) * 0.64);
    const gl = el(pl);
    const lq0 = add(add(pl, dS, -1.9), nS, 0.06);
    const lq1 = add(add(pl, dS, 1.9), nS, 0.06);
    wall(accSilver, lq0, lq1, nS, gl, gl + 3.8, 1, 1, gl);
    // Horizontal sectional roll-up door slats
    for (let ry = 0.45; ry < 3.7; ry += 0.52) {
      const sc = add(pl, nS, 0.09);
      box(accFascia, 3.75, 0.05, 0.05, sc[0], gl + ry, sc[1], nS[0], nS[1]);
    }
    // Jambs & rubber dock bumpers
    for (const side of [-1.98, 1.98]) {
      const jc = add(add(pl, dS, side), nS, 0.14);
      box(accFascia, 0.22, 4.0, 0.22, jc[0], gl + 2.0, jc[1], nS[0], nS[1]);
      const bc = add(add(pl, dS, side * 0.85), nS, 0.22);
      box(accFascia, 0.34, 0.55, 0.18, bc[0], gl + 0.45, bc[1], nS[0], nS[1]);
    }
    // Header hood
    const hc = add(pl, nS, 0.28);
    box(accFascia, 4.6, 0.35, 0.56, hc[0], gl + 4.0, hc[1], nS[0], nS[1]);
    // Flush 0.18 m dock apron pad
    const ac = add(pl, nS, 2.8);
    box(accPlinth, 6.8, 0.22, 5.6, ac[0], gl + 0.04, ac[1], nS[0], nS[1]);
    // 2 safety-yellow bollards flanking the dock opening
    for (const side of [-2.45, 2.45]) {
      const bl = add(add(pl, dS, side), nS, 0.9);
      const bGeo = new THREE.CylinderGeometry(0.1, 0.1, 1.05, 10);
      bGeo.translate(bl[0], gl + 0.55, bl[1]);
      appendGeo(accSafety, bGeo);
      geo.addSegmentCollider([bl[0] - 0.1, bl[1]], [bl[0] + 0.1, bl[1]], 0.2, 1.05, 'Bollard');
    }
    addDoor(add(pl, dS, 4.2), dS, nS, gl, 1.1, 2.4); // service door beside the dock
  }

  // ---------- MILAS HALL EAST SIDE (rebuilt directly from the 6 Street View photos) ----------
  {
    const courtGround = -1.4;
    const lowerWallY = courtGround - 0.3;
    const terraceY = yO; // 2.50 m
    const canopyThick = 0.62;
    const canopyTopY = terraceY;
    const canopyBotY = canopyTopY - canopyThick;

    // 1. Solid dark-red brick north return box (under Upper East Overlook Terrace, behind the 3 silver benches)
    const nbX0 = -14.4, nbX1 = -5.4, nbZ0 = 20.5, nbZ1 = 27.1;
    box(accBrick, nbX1 - nbX0, canopyBotY - lowerWallY + 0.08, nbZ1 - nbZ0, (nbX0 + nbX1) / 2, (canopyBotY + lowerWallY) / 2, (nbZ0 + nbZ1) / 2);

    // 2. Bold horizontal dark-zinc cantilevered canopy / terrace deck slab projecting south to z = 30.6
    const tX0 = -14.48, tX1 = -5.2, tZ0 = 17.0, tZ1 = 30.6;
    box(accZinc, tX1 - tX0 + 0.25, canopyThick, tZ1 - nbZ0 + 0.25, (tX0 + tX1) / 2 + 0.08, (canopyBotY + canopyTopY) / 2, (nbZ0 + tZ1) / 2 + 0.08);
    // Tapered zinc fascia overhang lip visible along the front edge of the canopy
    box(accZinc, tX1 - tX0 + 0.55, 0.2, tZ1 - nbZ0 + 0.55, (tX0 + tX1) / 2 + 0.14, canopyTopY - 0.08, (nbZ0 + tZ1) / 2 + 0.14);

    // 3. Walkable herringbone Upper East Overlook Terrace surface (y = 2.50 m) with world-planar diagonal UVs
    const paverY = terraceY + 0.02;
    const tTile = 3.2;
    const tRot = Math.PI / 4;
    const tc = Math.cos(tRot), ts = Math.sin(tRot);
    const tUV = (wx: number, wz: number): [number, number] => [(wx * tc + wz * ts) / tTile, (-wx * ts + wz * tc) / tTile];
    quad(
      accTerracePave,
      [
        [tX0, paverY, tZ0],
        [tX1, paverY, tZ0],
        [tX1, paverY, tZ1],
        [tX0, paverY, tZ1],
      ],
      [tUV(tX0, tZ0), tUV(tX1, tZ0), tUV(tX1, tZ1), tUV(tX0, tZ1)],
      [0, 1, 0]
    );
    geo.decks.push({ minX: tX0 - 0.2, maxX: tX1 + 0.15, minZ: tZ0 - 0.2, maxZ: tZ1 + 0.15, y: terraceY });

    // Helper for silver vertical picket rail panel between two XZ endpoints at base elevation y0
    const addPicketRail = (p0: Vec2, p1: Vec2, y0: number, h = 1.05, collide = false, minY?: number) => {
      const len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
      if (len < 0.05) return;
      const dir = unit(sub(p1, p0));
      const mid: Vec2 = [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2];
      // Top & bottom horizontal rails
      box(accSilver, len, 0.055, 0.055, mid[0], y0 + h, mid[1], -dir[1], dir[0]);
      box(accSilver, len, 0.045, 0.045, mid[0], y0 + 0.1, mid[1], -dir[1], dir[0]);
      // Vertical pickets every 0.18 m + stiffer end posts
      const nP = Math.max(2, Math.round(len / 0.18));
      for (let i = 0; i <= nP; i++) {
        const f = i / nP;
        const px = p0[0] + (p1[0] - p0[0]) * f;
        const pz = p0[1] + (p1[1] - p0[1]) * f;
        const thick = i === 0 || i === nP || i % 10 === 0 ? 0.05 : 0.024;
        box(accSilver, thick, h, thick, px, y0 + h / 2, pz);
      }
      if (collide) {
        geo.addSegmentCollider(p0, p1, 0.22, h + 0.15, 'TerraceRail', minY);
      }
    };

    // 4. Stepped dark-red brick east parapet (x = -5.25) with silver coping & 2 silver-picket cutouts (Photos 6, 7, 8)
    const paraX = -5.25;
    const paraSegments: [number, number, number][] = [
      [14.5, 19.3, 1.05], // north brick pier
      [21.4, 24.4, 1.15], // middle brick pier
      [26.5, 30.6, 1.05], // south brick pier
    ];
    for (const [z0, z1, h] of paraSegments) {
      box(accBrick, 0.48, h, z1 - z0, paraX, terraceY + h / 2, (z0 + z1) / 2);
      // Silver metal coping cap overhanging slightly
      box(accSilver, 0.62, 0.09, z1 - z0 + 0.08, paraX, terraceY + h + 0.045, (z0 + z1) / 2);
      geo.addSegmentCollider([paraX, z0], [paraX, z1], 0.56, h + 0.1, 'TerraceParapet', terraceY - 0.1);
    }
    // Low brick sill + picket cutouts between the piers
    for (const [z0, z1] of [
      [19.3, 21.4],
      [24.4, 26.5],
    ] as const) {
      box(accBrick, 0.46, 0.24, z1 - z0, paraX, terraceY + 0.12, (z0 + z1) / 2);
      box(accSilver, 0.56, 0.05, z1 - z0, paraX, terraceY + 0.26, (z0 + z1) / 2);
      addPicketRail([paraX, z0], [paraX, z1], terraceY + 0.26, 0.85, true, terraceY - 0.1);
    }

    // 5. Continuous south silver-picket guardrail along edge of canopy (z = 30.45) — blocks at terraceY, NOT underneath!
    addPicketRail([-14.35, 30.45], [-5.25, 30.45], terraceY, 1.08, true, terraceY - 0.1);

    // 6. Upper terrace silver slatted bench centered facing north (Photo 7)
    const ubX = -9.8, ubZ = 29.85;
    box(accSilver, 1.85, 0.06, 0.52, ubX, terraceY + 0.46, ubZ);
    box(accSilver, 1.85, 0.4, 0.06, ubX, terraceY + 0.72, ubZ + 0.24);
    for (const lx of [-0.75, 0.75]) {
      box(accSilver, 0.06, 0.46, 0.48, ubX + lx, terraceY + 0.23, ubZ);
    }
    geo.addSegmentCollider([ubX - 0.9, ubZ], [ubX + 0.9, ubZ], 0.56, 0.8, 'UpperBench', terraceY - 0.1);

    // 7. Projecting dark-red brick south podium box (z = 34.8..56.0) with upper silver picket railing (Photos 7 & 9)
    const pdX0 = -14.4, pdX1 = -10.8, pdZ0 = 34.8, pdZ1 = 56.0;
    const pdTopY = terraceY + 1.55;
    box(accBrick, pdX1 - pdX0, pdTopY - lowerWallY, pdZ1 - pdZ0, (pdX0 + pdX1) / 2, (pdTopY + lowerWallY) / 2, (pdZ0 + pdZ1) / 2);
    box(accSilver, pdX1 - pdX0 + 0.18, 0.12, pdZ1 - pdZ0 + 0.18, (pdX0 + pdX1) / 2, pdTopY + 0.06, (pdZ0 + pdZ1) / 2);
    addPicketRail([pdX1 - 0.12, pdZ0 + 0.1], [pdX1 - 0.12, pdZ1 - 0.1], pdTopY + 0.12, 1.0, false);
    addPicketRail([pdX0 + 0.1, pdZ0 + 0.12], [pdX1 - 0.1, pdZ0 + 0.12], pdTopY + 0.12, 1.0, false);

    // 8. Recessed upper terrace doorway tucked beside the south podium (Photo 7)
    box(accFascia, 0.4, 2.5, 2.4, -14.32, terraceY + 1.25, 30.0);
    wall(accDoor, [-14.08, 29.0], [-14.08, 31.0], [1, 0], terraceY, terraceY + 2.35, 2.0, 2.35, terraceY);

    // 9. Recessed frosted/glass panel on upper east buff wall north of terrace (Photos 6 & 8)
    box(accSilver, 0.14, 3.0, 1.75, -14.4, terraceY + 1.55, 21.8);
    box(accFrost, 0.18, 2.75, 1.55, -14.35, terraceY + 1.55, 21.8);

    // 10. Lower East flush glass storefront (z = 27.3..35.0) with mullions, double doors, slate corner column & louvered panel (Photos 9 & 10)
    const sfX = -14.08;
    const sfZ0 = 27.1, sfZ1 = 35.0;
    wall(accGlass, [sfX, sfZ0], [sfX, sfZ1], [1, 0], courtGround, canopyBotY, 3.2, canopyBotY - courtGround, courtGround);
    // Silver vertical mullions
    for (let mz = sfZ0; mz <= sfZ1 + 0.05; mz += 1.32) {
      box(accSilver, 0.1, canopyBotY - courtGround, 0.08, sfX + 0.06, (courtGround + canopyBotY) / 2, mz);
    }
    // Horizontal transom bar
    box(accSilver, 0.1, 0.08, sfZ1 - sfZ0, sfX + 0.06, courtGround + 2.35, (sfZ0 + sfZ1) / 2);
    // Lower east double entrance doors
    addDoor([sfX + 0.08, 29.75], [0, 1], [1, 0], courtGround + 0.18, 2.2, 2.35);
    // Frosted glass lower panel + louvered vent panel toward the south corner (Photo 9 right edge)
    box(accFrost, 0.14, 2.15, 2.0, sfX + 0.08, courtGround + 1.08, 33.7);
    box(accSilver, 0.16, 1.35, 2.0, sfX + 0.08, courtGround + 2.85, 33.7);
    for (let ly = 2.3; ly < 3.45; ly += 0.16) {
      box(accFascia, 0.08, 0.05, 1.9, sfX + 0.15, courtGround + ly, 33.7);
    }
    // Round slate-blue steel column framing the storefront edge (Photo 10 far left)
    const colGeo = new THREE.CylinderGeometry(0.24, 0.24, canopyBotY - courtGround + 0.1, 12);
    colGeo.translate(-13.7, (courtGround + canopyBotY) / 2, 34.4);
    appendGeo(accSlate, colGeo);

    // 11. Subtle brick wall return behind the upper east face north corner to close any seam
    box(accBrick, 0.45, 0.85, 1.4, -14.3, terraceY + 3.4, 21.8);
  }

  /** Door: dark glass leaf a few cm proud of the wall, inside a dark frame. Base at y (the local ground). */
  function addDoor(c: Vec2, dir: Vec2, n: Vec2, y: number, w: number, h: number) {
    const fc = add(c, n, 0.06);
    box(accFascia, w + 0.36, h + 0.2, 0.12, fc[0], y + (h + 0.2) / 2 - 0.05, fc[1], n[0], n[1]);
    const p = add(add(c, dir, -w / 2), n, 0.14);
    const q = add(add(c, dir, w / 2), n, 0.14);
    wall(accDoor, p, q, n, y, y + h, w, h, y);
    // centre stile
    const sc = add(c, n, 0.16);
    box(accFascia, 0.08, h, 0.04, sc[0], y + h / 2, sc[1], n[0], n[1]);
  }

  // ---------- plinth ----------
  appendGeo(accPlinth, createPolygonSlab(poly, ctx.yFoundation, yL + 0.25 - ctx.yFoundation));

  // Where the floors are, for the rooms behind the glass. The arcade is set back below the second floor.
  g.userData.inside = {
    floors: [yL + 0.27, yO + 0.03, y2, y2 + FH], top: yR - 0.3,
    outline: poly,
    low: { below: 2, outline: poly.flatMap((p) => (dist(p, NE) < 0.1 ? [ins[1]] : dist(p, A) < 0.1 ? [S, ins[3], ins[2]] : dist(p, C0) < 0.1 ? [C0, ins[0]] : [p])) },
  };

  // ---------- meshes ----------
  const tall = makeTall();
  const wallMats = [
    ctx.wallMat(tall, 0.8, 1.4),
    shared.glass,
  ];
  const wallGeo = mergeGeometries([toGeo(accTall), toGeo(accGlass)], true);
  const walls = new THREE.Mesh(wallGeo, wallMats);
  walls.castShadow = walls.receiveShadow = true;
  g.add(walls);

  const precast = new THREE.MeshStandardMaterial({ color: '#e2ddd2', roughness: 0.7, metalness: 0.05 });
  const zincMat = new THREE.MeshStandardMaterial({ color: '#56595e', roughness: 0.38, metalness: 0.62 });
  const frostMat = new THREE.MeshStandardMaterial({ color: '#ced9de', roughness: 0.26, metalness: 0.18 });
  const slateMat = new THREE.MeshStandardMaterial({ color: '#455a6e', roughness: 0.4, metalness: 0.38 });
  const safetyMat = new THREE.MeshStandardMaterial({ color: '#f0b824', roughness: 0.45, metalness: 0.1 });
  // Seamless herringbone paver texture matching the Oval pavers on the Upper East Overlook Terrace
  const terracePaveMat = new THREE.MeshStandardMaterial({
    map: makeTerraceHerringbone(),
    roughness: 0.88,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
  const letters = new THREE.MeshStandardMaterial({ map: makeLetters(), transparent: true, alphaTest: 0.4, roughness: 0.6 });
  const parts: [Acc, THREE.Material, boolean][] = [
    [accFascia, shared.fascia, true],
    [accPlinth, shared.plinth, true],
    [accPrecast, precast, true],
    [accSilver, shared.silver, false],
    [accZinc, zincMat, true],
    [accFrost, frostMat, false],
    [accSlate, slateMat, true],
    [accSafety, safetyMat, true],
    [accDoor, shared.door, false],
    [accLetters, letters, false],
    [accTerracePave, terracePaveMat, false],
    [accCanopy, ctx.roofMat('#646b72', 0.55, 0.45), true],
  ];
  skin.add(buffBrick, metreUVs(toGeo(accBuff)));
  skin.add(redBrick, metreUVs(toGeo(accBrick)));
  skin.build(g);
  for (const [a, mat, shadow] of parts) {
    if (!a.p.length) continue;
    const m = new THREE.Mesh(toGeo(a), mat);
    m.castShadow = shadow;
    m.receiveShadow = true;
    g.add(m);
  }
  return g;
};
