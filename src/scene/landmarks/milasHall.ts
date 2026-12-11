import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Vec2 } from '../../types';
import { mulberry32 } from '../geo';
import { createOlinBuffFacade, type FacadeTextureSet } from '../textures';
import type { LandmarkBuilder } from './types';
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
const ARCADE_DEPTH = 2.6;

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

function pane(
  ctx: CanvasRenderingContext2D,
  ectx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  rng: () => number,
  lit: number
) {
  const g = ctx.createLinearGradient(x, y, x, y + h);
  g.addColorStop(0, '#b4ccdb');
  g.addColorStop(1, '#6d8ba1');
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + w * 0.45, y);
  ctx.lineTo(x, y + h * 0.55);
  ctx.closePath();
  ctx.fill();
  const r = rng();
  if (r < lit) {
    ectx.fillStyle = r < lit * 0.5 ? '#ffe6b8' : '#dcecff';
    ectx.fillRect(x + 1, y + 1, w - 2, h - 2);
  }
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

/** Buff brick, punched windows. Tile = 7.8 m x 2 floors (512 x 512). */
function makePunched(): FacadeTextureSet {
  const { a, ctx, e, ectx } = canvasPair(512, 512);
  const rng = mulberry32(4201);
  buffBrick(ctx, 512, 512, rng);
  for (let f = 0; f < 2; f++) {
    const fy = f * 256;
    ctx.fillStyle = '#cbb995';
    ctx.fillRect(0, fy + 248, 512, 8);
    framedWindow(ctx, ectx, 40, fy + 66, 176, 132, 3, 0.28, rng);
    framedWindow(ctx, ectx, 300, fy + 66, 84, 132, 1, 0.28, rng);
    framedWindow(ctx, ectx, 436, fy + 66, 40, 132, 1, 0, rng);
  }
  return { map: tex(a), emissiveMap: tex(e) };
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
  return { map: tex(a), emissiveMap: tex(e) };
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
  return tex(c);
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

  // Levels: O level from the plaza at the wing tip; a walkout lower level one storey down on the south
  const yO = Math.max(el(A), el(NE), el(C0)) + 0.15;
  const yL = yO - FH;
  const y2 = yO + FH;
  const yR = yO + 4 * FH;
  const yAt = yR + 1.6; // atrium rises above the roof

  const accPunched = newAcc();
  const accTall = newAcc();
  const accBand = newAcc();
  const accGlass = newAcc();
  const accFascia = newAcc();
  const accPlinth = newAcc();
  const accBuff = newAcc();
  const accPrecast = newAcc();
  const accSilver = newAcc();
  const accDoor = newAcc();
  const accLetters = newAcc();
  const accCanopy = newAcc(); // flared canopy: its own roof material so it takes snow

  const GT = 6; // curtain-wall tile width
  const TH = 2 * FH; // every wall texture is two floors tall

  // ---------- main walls ----------
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    const n = outN(p, q);
    if (isEdge(p, q, C0, NE) || isEdge(p, q, NE, A) || isEdge(p, q, A, B)) continue; // arcade / fin facade below
    if (isEdge(p, q, C0, C5)) wall(accGlass, p, q, n, yL, yAt, GT, TH, yL);
    else if (isEdge(p, q, C5, E5)) wall(accGlass, p, q, n, yL, yR, GT, TH, yL);
    else if (isEdge(p, q, E5, E4)) wall(accBand, p, q, n, yL, yR, 8.6, TH, yL);
    else wall(accPunched, p, q, n, yL, yR, 7.8, TH, yL);
  }

  // ---------- west wing: pilotis arcade on the east side, the tip and the north part of the west facade ----------
  const u9 = unit(sub(B, A));
  const L9 = dist(A, B);
  const sA = Math.min(L9 - 6, L9 * 0.55);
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
    wall(k === 2 ? accTall : accPunched, P, Q, n, y2, yR, k === 2 ? 3 : 7.8, TH, yL);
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
    // Square buff piers along the outer line
    const len = dist(P, Q);
    const dir = unit(sub(Q, P));
    const step = k === 2 ? 6 : len / Math.max(1, Math.round(len / 5.5));
    for (let s = 0; s < len - 0.8; s += step) {
      const c = add(add(P, dir, s), n, -0.45);
      const yb = el(c) - 1.2;
      box(accBuff, 0.85, y2 - yb, 0.85, c[0], (y2 + yb) / 2, c[1], n[0], n[1]);
    }
  }
  {
    // Last pier, and buff returns closing the arcade at both ends
    const c = add(S, n9, -0.45);
    const yb = el(c) - 1.2;
    box(accBuff, 0.85, y2 - yb, 0.85, c[0], (y2 + yb) / 2, c[1], n9[0], n9[1]);
    wall(accPunched, S, ins[3], [-u9[0], -u9[1]], yL, y2, 7.8, TH, yL);
    wall(accPunched, C0, ins[0], unit(sub(NE, C0)), yL, y2, 7.8, TH, yL);
  }
  // South part of the west facade: full height down to the walkout level
  wall(accTall, S, B, n9, yL, yR, 3, TH, yL, sA / 3);

  // Light precast fins on the west facade, one per 3 m bay, upper floors only
  for (let s = 3; s < L9 - 0.5; s += 3) {
    const c = add(add(A, u9, s), n9, 0.42);
    box(accPrecast, 0.3, yR - 0.3 - y2, 0.85, c[0], (y2 + yR - 0.3) / 2, c[1], n9[0], n9[1]);
  }
  // Long, steeply flared dark canopy springing from the top of the west facade
  {
    const D = 5.2;
    const th = 0.45;
    const m = add(add(A, u9, L9 / 2), n9, (D / 2) * Math.cos(th) - 0.3);
    box(accCanopy, L9 + 1.2, 0.32, D, m[0], yR + 0.5 + (D / 2) * Math.sin(th), m[1], n9[0], n9[1], th);
  }

  // ---------- roof ----------
  appendGeo(accFascia, createPolygonSlab(offsetPolygonOutward(poly, 0.9), yR - 0.25, 0.7));
  const deck = new THREE.Mesh(createPolygonSlab(offsetPolygonOutward(poly, 0.55), yR + 0.45, 0.06), ctx.roofMat('#8f969b', 0.8, 0.1));
  deck.receiveShadow = true;
  g.add(deck);
  {
    // Mechanical penthouse over the east block
    const cx = (E4[0] + C5[0]) / 2 + 2;
    const cz = (E4[1] + B[1]) / 2 + 2;
    box(accPlinth, 10, 2.8, 8, cx, yR + 0.45 + 1.4, cz);
  }

  // ---------- glass atrium in the notch facing the O ----------
  {
    const n6 = outN(C0, C5);
    const dir = unit(sub(C5, C0));
    const len = dist(C0, C5);
    const back = 9;
    const mid = add(add(C0, dir, len / 2), n6, -back / 2);
    // Dark volume behind the glass above the roof, and a heavy dark cap
    box(accFascia, len - 0.2, yAt - yR, back, mid[0], (yR + yAt) / 2, mid[1], n6[0], n6[1]);
    box(accFascia, len + 1.4, 0.75, back + 1.2, mid[0] + n6[0] * 0.5, yAt + 0.3, mid[1] + n6[1] * 0.5, n6[0], n6[1]);
    // Thick dark jambs framing the curtain wall
    for (const s of [0.3, len - 0.3]) {
      const c = add(add(C0, dir, s), n6, 0.35);
      box(accFascia, 0.7, yAt - yL, 0.7, c[0], (yAt + yL) / 2, c[1], n6[0], n6[1]);
    }
    // Main O entrance: two pairs of doors under a dark band with the name
    const gd = Math.max(el(add(C0, dir, len * 0.3)), el(add(C0, dir, len * 0.7)));
    const bandY = gd + 3.3;
    const bc = add(add(C0, dir, len / 2), n6, 0.2);
    box(accFascia, len - 1.2, 0.95, 0.32, bc[0], bandY, bc[1], n6[0], n6[1]);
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
    for (const s of [len / 2 - 2.6, len / 2 + 2.6]) {
      addDoor(add(C0, dir, s), dir, n6, gd, 2.5, 2.6);
    }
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
    box(accFascia, w8 + 0.5, 0.8, w7 + 0.5, cx, yb1 + 0.35, cz, n8[0], n8[1]);
    box(accFascia, w8, 0.5, w7, cx, yb0 - 0.2, cz, n8[0], n8[1]);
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
    const yMid = y2 - 2.3;
    landing(0.1, 2.3, yTopL, true);
    const aMid0 = flight(2.3, yTopL, yMid);
    landing(aMid0, aMid0 + 1.6, yMid, false);
    const gBot = el(along(aMid0 + 1.6 + 4, oc)) + 0.02;
    flight(aMid0 + 1.6, yMid, gBot);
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
      const a0 = dist(NE, C0) * 0.62;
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
    doorOn(2, 0.42, 2.6);
  }

  // ---------- south (walkout lower level) and east doors, loading dock ----------
  {
    const S0 = V(-67.92, 72.07);
    const S1 = V(-23.71, 65.93);
    const nS = outN(S0, S1);
    const dS = unit(sub(S1, S0));
    // Lower-level entrance (auditorium / library side) with a flat dark canopy and a concrete pad
    const pe = add(S0, dS, dist(S0, S1) * 0.28);
    const ge = el(pe);
    addDoor(pe, dS, nS, ge, 2.6, 2.6);
    const cc = add(pe, nS, 1.3);
    box(accFascia, 4.6, 0.3, 2.6, cc[0], ge + 3.2, cc[1], nS[0], nS[1]);
    const pc = add(pe, nS, 1.6);
    box(accPlinth, 5, 0.6, 3.2, pc[0], ge - 0.22, pc[1], nS[0], nS[1]);
    // Loading dock at the end of the service road
    const pl = add(S0, dS, dist(S0, S1) * 0.64);
    const gl = el(pl);
    const lq0 = add(add(pl, dS, -1.9), nS, 0.06);
    const lq1 = add(add(pl, dS, 1.9), nS, 0.06);
    wall(accSilver, lq0, lq1, nS, gl, gl + 3.8, 1, 1, gl);
    const hc = add(pl, nS, 0.15);
    box(accFascia, 4.4, 0.35, 0.3, hc[0], gl + 4.0, hc[1], nS[0], nS[1]);
    const ac = add(pl, nS, 3.2);
    box(accPlinth, 6.5, 0.6, 6.2, ac[0], gl - 0.25, ac[1], nS[0], nS[1]);
    addDoor(add(pl, dS, 4.2), dS, nS, gl, 1.1, 2.4); // service door beside the dock

    // East side door toward the footway and the Great Lawn
    const E0 = V(-13.99, 65.28);
    const nE = outN(E0, E4);
    const dE = unit(sub(E4, E0));
    const pd = add(E0, dE, dist(E0, E4) * 0.7);
    const gdE = el(pd);
    addDoor(pd, dE, nE, gdE, 2.4, 2.6);
    const ec = add(pd, nE, 1.1);
    box(accFascia, 4.0, 0.3, 2.2, ec[0], gdE + 3.1, ec[1], nE[0], nE[1]);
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

  // ---------- meshes ----------
  const punched = makePunched();
  const tall = makeTall();
  const wallMats = [
    ctx.wallMat(punched, 0.8, 1.4),
    ctx.wallMat(tall, 0.8, 1.4),
    ctx.wallMat(createOlinBuffFacade(23, 'ribbon'), 0.6, 1.6),
    shared.glass,
  ];
  const wallGeo = mergeGeometries([toGeo(accPunched), toGeo(accTall), toGeo(accBand), toGeo(accGlass)], true);
  const walls = new THREE.Mesh(wallGeo, wallMats);
  walls.castShadow = walls.receiveShadow = true;
  g.add(walls);

  const precast = new THREE.MeshStandardMaterial({ color: '#e2ddd2', roughness: 0.7, metalness: 0.05 });
  const letters = new THREE.MeshStandardMaterial({ map: makeLetters(), transparent: true, alphaTest: 0.4, roughness: 0.6 });
  const parts: [Acc, THREE.Material, boolean][] = [
    [accFascia, shared.fascia, true],
    [accPlinth, shared.plinth, true],
    [accBuff, shared.buff, true],
    [accPrecast, precast, true],
    [accSilver, shared.silver, false],
    [accDoor, shared.door, false],
    [accLetters, letters, false],
    [accCanopy, ctx.roofMat('#646b72', 0.55, 0.45), true],
  ];
  for (const [a, mat, shadow] of parts) {
    if (!a.p.length) continue;
    const m = new THREE.Mesh(toGeo(a), mat);
    m.castShadow = shadow;
    m.receiveShadow = true;
    g.add(m);
  }
  return g;
};
