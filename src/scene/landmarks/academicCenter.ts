import * as THREE from 'three';
import { clearPane } from '../textures';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Vec2 } from '../../types';
import { mulberry32 } from '../geo';
import { Skin, brickMaterial, zincMaterial } from './skin';
import type { LandmarkBuilder } from './types';
import { createPolygonSlab, ensureClockwiseXZ, offsetPolygonOutward, rayToPolygon, signedAreaXZ } from './util';

/**
 * Miller Academic Center (OSM way 42527176), Perry Dean Rogers 2002: the long curved bar on the north-west of the O.
 * - O side (concave arc, centre about (-3.1, -0.9), r 64.5): a 3-storey glass wall with dark mullions and buff
 *   spandrels behind a giant order of slender square buff piers, under a thin deep curved overhang (light soffit,
 *   grey fascia). Above it the 4th floor is set back: buff with small square windows, and a row of raised
 *   clerestory "bumps" with ribbon windows under thin dark copings (Perry Dean photo 07, photo 01).
 * - South-west end: a 3-storey semicircular glass drum with dark floor bands, a roof terrace with a curved rail and
 *   a canopy on one column (Commons "Olin College at Night"); a buff stair tower with slot windows beside it; the
 *   blank south wall carries "RICHARD K. MILLER ACADEMIC CENTER" (olin.edu early-spring photo).
 * - Back (convex, toward the LPB and parking): buff brick with window bands, shop windows at the ground floor,
 *   mechanical louvres (olin.edu HVAC project photo), a loading dock with two roll-up doors, a back door.
 * Entrances: three under the colonnade (main one on the through-path), drum door, NE end door, NE notch door,
 * back door, loading dock, stair-tower egress door on the south face.
 */

// ---------- arc frame ----------
const C: Vec2 = [-3.08, -0.88];
const DEG = Math.PI / 180;
const pol = (thDeg: number, r: number): Vec2 => [C[0] + r * Math.cos(thDeg * DEG), C[1] + r * Math.sin(thDeg * DEG)];

const F = 4.2; // floor-to-floor
const H_SOFFIT = 12.9;
const H_OVTOP = 13.5;
const H_ROOF = 18.0;
const H_BUMP = 19.8;

// ---------- textures (local; textures.ts is shared) ----------
const BUFF = '#d9c9a8';
const BUFF_DARK = '#cbb995';
const FRAME = '#4f565c';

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

function makeTex(c: HTMLCanvasElement, clampT = false): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = clampT ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  t.anisotropy = 8;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function shade(hex: string, amt: number): string {
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(v + amt * 255)));
  return `rgb(${f((n >> 16) & 255)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

function masonry(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, rng: () => number) {
  ctx.fillStyle = BUFF;
  ctx.fillRect(x, y, w, h);
  const uw = 14;
  const uh = 4;
  for (let row = 0; row * uh < h; row++) {
    const yy = y + row * uh;
    const off = (row % 2) * (uw / 2);
    for (let col = -1; col * uw < w + uw; col++) {
      ctx.fillStyle = shade(BUFF, (rng() - 0.5) * 0.05);
      ctx.fillRect(x + col * uw + off + 1, yy + 1, uw - 1.5, uh - 1.2);
    }
  }
}

function pane(ctx: CanvasRenderingContext2D, ectx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, _rng: () => number, _lit: number) {
  clearPane(ctx, ectx, x, y, w, h);
}

/** A framed window with vertical mullions every `mull` px. */
function windowBand(ctx: CanvasRenderingContext2D, ectx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, mull: number, rng: () => number, lit: number, frame = FRAME) {
  ctx.fillStyle = frame;
  ctx.fillRect(x - 3, y - 3, w + 6, h + 6);
  const n = Math.max(1, Math.round(w / mull));
  const pw = w / n;
  for (let i = 0; i < n; i++) pane(ctx, ectx, x + i * pw + 1.5, y, pw - 3, h, rng, lit);
}

const ATLAS_ROWS = 8;
const ATLAS_H = 128;
/** Atlas rows (each one 8 m wide, mapped onto a whole wall panel). */
const ROW = { back: 0, fourth: 1, bump: 2, slot: 3, blank: 4, shop: 5, louvre: 6, rollup: 7 } as const;

function createAtlas() {
  const W = 512;
  const { a, ctx, e, ectx } = canvasPair(W, ATLAS_ROWS * ATLAS_H);
  const rng = mulberry32(42527);
  const H = ATLAS_H;
  for (let r = 0; r < ATLAS_ROWS; r++) masonry(ctx, 0, r * H, W, H, rng);
  // 0: back floors, two long windows per bay with a precast band at the floor line
  let y = ROW.back * H;
  ctx.fillStyle = BUFF_DARK;
  ctx.fillRect(0, y + H - 5, W, 5);
  windowBand(ctx, ectx, 28, y + 30, 200, 66, 50, rng, 0.6);
  windowBand(ctx, ectx, 284, y + 30, 200, 66, 50, rng, 0.6);
  // 1: set-back 4th floor (13.5-18 m): small square windows in the lower half
  y = ROW.fourth * H;
  for (const x of [128, 384]) windowBand(ctx, ectx, x - 54, y + 62, 108, 52, 54, rng, 0.55);
  ctx.fillStyle = BUFF_DARK;
  ctx.fillRect(0, y + H - 4, W, 4);
  // 2: clerestory bump (13.5-19.8 m): same small windows low, then a continuous ribbon window up top
  y = ROW.bump * H;
  windowBand(ctx, ectx, 150, y + 86, 26, 24, 26, rng, 0.55);
  windowBand(ctx, ectx, 270, y + 86, 72, 24, 72, rng, 0.55);
  windowBand(ctx, ectx, -4, y + 14, W + 8, 44, 64, rng, 0.75, '#8e959b');
  ctx.fillStyle = BUFF_DARK;
  ctx.fillRect(0, y + 64, W, 4);
  // 3: stair tower: one tall narrow slot window per floor
  y = ROW.slot * H;
  windowBand(ctx, ectx, 240, y + 14, 32, 100, 32, rng, 0.4);
  // 4: blank brick with a soldier course
  y = ROW.blank * H;
  ctx.fillStyle = BUFF_DARK;
  ctx.fillRect(0, y + H - 6, W, 4);
  // 5: ground floor shops at the back: two big windows
  y = ROW.shop * H;
  windowBand(ctx, ectx, 24, y + 22, 210, 86, 52, rng, 0.7);
  windowBand(ctx, ectx, 278, y + 22, 210, 86, 52, rng, 0.7);
  // 6: mechanical louvres
  y = ROW.louvre * H;
  ctx.fillStyle = '#5b6268';
  ctx.fillRect(0, y, W, H);
  for (let yy = y + 6; yy < y + H - 6; yy += 6) {
    ctx.fillStyle = '#9aa1a7';
    ctx.fillRect(4, yy, W - 8, 3);
    ctx.fillStyle = '#3f454a';
    ctx.fillRect(4, yy + 3, W - 8, 2);
  }
  for (let x = 0; x < W; x += 64) {
    ctx.fillStyle = '#4a5055';
    ctx.fillRect(x, y, 4, H);
  }
  // 7: roll-up door
  y = ROW.rollup * H;
  ctx.fillStyle = '#4f565c';
  ctx.fillRect(0, y, W, H);
  for (let yy = y + 4; yy < y + H - 2; yy += 5) {
    ctx.fillStyle = '#a3a9ad';
    ctx.fillRect(6, yy, W - 12, 3);
    ctx.fillStyle = '#7c8388';
    ctx.fillRect(6, yy + 3, W - 12, 2);
  }
  return { glass: true, map: makeTex(a, true), emissiveMap: makeTex(e, true) };
}

/** O-side curtain wall: one tile = one 6.2 m bay x one 4.2 m floor; buff spandrel at the floor line, dark mullions. */
function createFrontGlass() {
  const W = 512;
  const H = 256;
  const { a, ctx, e, ectx } = canvasPair(W, H);
  const rng = mulberry32(7176);
  ctx.fillStyle = FRAME;
  ctx.fillRect(0, 0, W, H);
  const spandrel = 40; // ~0.65 m
  const transom = Math.round(H * 0.38);
  for (let c = 0; c < 4; c++) {
    const x = c * (W / 4) + 4;
    const w = W / 4 - 8;
    pane(ctx, ectx, x, spandrel + 4, w, transom - spandrel - 8, rng, 0.8);
    pane(ctx, ectx, x, transom + 4, w, H - transom - 8, rng, 0.8);
  }
  ctx.fillStyle = '#d6c8a8';
  ctx.fillRect(0, 0, W, spandrel);
  ctx.fillStyle = 'rgba(0,0,0,0.12)';
  ctx.fillRect(0, spandrel - 3, W, 3);
  ectx.fillStyle = '#000';
  ectx.fillRect(0, 0, W, spandrel);
  return { glass: true, map: makeTex(a), emissiveMap: makeTex(e) };
}

/** Drum glass: one tile = one facet (about 1.3 m) x one floor, dark mullions and a transom. */
function createDrumGlass() {
  const W = 128;
  const H = 256;
  const { a, ctx, e, ectx } = canvasPair(W, H);
  const rng = mulberry32(99);
  ctx.fillStyle = '#3d4449';
  ctx.fillRect(0, 0, W, H);
  pane(ctx, ectx, 5, 6, W - 10, 70, rng, 0.9);
  pane(ctx, ectx, 5, 82, W - 10, H - 88, rng, 0.9);
  return { glass: true, map: makeTex(a), emissiveMap: makeTex(e) };
}

function createLetters(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 1024, 256);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '600 84px "Helvetica Neue", Arial, sans-serif';
  for (const [dx, col] of [[3, 'rgba(70,60,45,0.55)'], [0, '#c9cdd0']] as const) {
    ctx.fillStyle = col;
    ctx.fillText('RICHARD K. MILLER', 512 + dx, 72 + dx);
    ctx.fillText('ACADEMIC CENTER', 512 + dx, 186 + dx);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// ---------- geometry builder ----------
type V3 = [number, number, number];

class GB {
  pos: number[] = [];
  nor: number[] = [];
  uv: number[] = [];

  /** Quad p0-p1-p2-p3 (in order around), wound so that it faces normal n. */
  quad(p: V3[], n: V3, uv: [number, number][] = [[0, 0], [1, 0], [1, 1], [0, 1]]) {
    const [a, b, c] = p;
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    const order = cx * n[0] + cy * n[1] + cz * n[2] >= 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
    for (const i of order) {
      this.pos.push(...p[i]);
      this.nor.push(...n);
      this.uv.push(...uv[i]);
    }
  }

  /** Box centred at c, its depth d along the horizontal normal (nx, nz). */
  box(c: V3, nx: number, nz: number, w: number, h: number, d: number, bottom = false) {
    const tx = -nz, tz = nx;
    const P = (st: number, sn: number, y: number): V3 => [c[0] + tx * st * w / 2 + nx * sn * d / 2, y, c[2] + tz * st * w / 2 + nz * sn * d / 2];
    const y0 = c[1] - h / 2, y1 = c[1] + h / 2;
    const s = 0.25;
    for (const sn of [1, -1]) this.quad([P(-1, sn, y0), P(1, sn, y0), P(1, sn, y1), P(-1, sn, y1)], [nx * sn, 0, nz * sn], [[0, 0], [w * s, 0], [w * s, h * s], [0, h * s]]);
    for (const st of [1, -1]) this.quad([P(st, -1, y0), P(st, 1, y0), P(st, 1, y1), P(st, -1, y1)], [tx * st, 0, tz * st], [[0, 0], [d * s, 0], [d * s, h * s], [0, h * s]]);
    this.quad([P(-1, -1, y1), P(1, -1, y1), P(1, 1, y1), P(-1, 1, y1)], [0, 1, 0], [[0, 0], [w * s, 0], [w * s, d * s], [0, d * s]]);
    if (bottom) this.quad([P(-1, -1, y0), P(1, -1, y0), P(1, 1, y0), P(-1, 1, y0)], [0, -1, 0]);
  }

  /** Vertical wall a->b facing (nx, nz). */
  wall(a: Vec2, b: Vec2, yb: number, yt: number, nx: number, nz: number, u0: number, u1: number, v0: number, v1: number) {
    this.quad([[a[0], yb, a[1]], [b[0], yb, b[1]], [b[0], yt, b[1]], [a[0], yt, a[1]]], [nx, 0, nz], [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]);
  }

  /** Curved wall on a circle (centre cx,cz, radius r) from angle a0 to a1 (radians); outward = away from centre. */
  arcWall(cx: number, cz: number, r: number, a0: number, a1: number, segs: number, yb: number, yt: number, outward: boolean, tileW: number, v0: number, v1: number) {
    let u = 0;
    for (let i = 0; i < segs; i++) {
      const t0 = a0 + ((a1 - a0) * i) / segs;
      const t1 = a0 + ((a1 - a0) * (i + 1)) / segs;
      const p: Vec2 = [cx + r * Math.cos(t0), cz + r * Math.sin(t0)];
      const q: Vec2 = [cx + r * Math.cos(t1), cz + r * Math.sin(t1)];
      const tm = (t0 + t1) / 2;
      const s = outward ? 1 : -1;
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      this.wall(p, q, yb, yt, s * Math.cos(tm), s * Math.sin(tm), u, u + len / tileW, v0, v1);
      u += len / tileW;
    }
  }

  /** Annular sector slab; its underside can go to a different builder (a light soffit). */
  sector(cx: number, cz: number, a0: number, a1: number, r0: number, r1: number, yb: number, yt: number, segs: number, under: GB = this, caps = true) {
    const P = (a: number, r: number, y: number): V3 => [cx + r * Math.cos(a), y, cz + r * Math.sin(a)];
    for (let i = 0; i < segs; i++) {
      const t0 = a0 + ((a1 - a0) * i) / segs;
      const t1 = a0 + ((a1 - a0) * (i + 1)) / segs;
      const tm = (t0 + t1) / 2;
      const uvT = (a: number, r: number): [number, number] => [(cx + r * Math.cos(a)) * 0.25, (cz + r * Math.sin(a)) * 0.25];
      this.quad([P(t0, r0, yt), P(t1, r0, yt), P(t1, r1, yt), P(t0, r1, yt)], [0, 1, 0], [uvT(t0, r0), uvT(t1, r0), uvT(t1, r1), uvT(t0, r1)]);
      under.quad([P(t0, r0, yb), P(t1, r0, yb), P(t1, r1, yb), P(t0, r1, yb)], [0, -1, 0], [uvT(t0, r0), uvT(t1, r0), uvT(t1, r1), uvT(t0, r1)]);
      this.quad([P(t0, r1, yb), P(t1, r1, yb), P(t1, r1, yt), P(t0, r1, yt)], [Math.cos(tm), 0, Math.sin(tm)]);
      if (r0 > 0.01) this.quad([P(t0, r0, yb), P(t1, r0, yb), P(t1, r0, yt), P(t0, r0, yt)], [-Math.cos(tm), 0, -Math.sin(tm)]);
    }
    if (caps) {
      for (const [a, s] of [[a0, -1], [a1, 1]] as const) {
        const d = a1 > a0 ? s : -s;
        this.quad([P(a, r0, yb), P(a, r1, yb), P(a, r1, yt), P(a, r0, yt)], [-Math.sin(a) * d, 0, Math.cos(a) * d]);
      }
    }
  }

  geometry(): THREE.BufferGeometry | null {
    if (!this.pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    return g;
  }
}

/** Non-indexed copy with only position, normal and uv (so geometries merge). */
function flat(src: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = src.index ? src.toNonIndexed() : src;
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
  return g;
}

/** v range of an atlas row, from fraction f0 (bottom) to f1 of the row. */
function rowV(row: number, f0 = 0, f1 = 1): [number, number] {
  const total = ATLAS_ROWS * ATLAS_H;
  const v = (f: number) => 1 - ((row + 1) * ATLAS_H - 1.5 - f * (ATLAS_H - 3)) / total;
  return [v(f0), v(f1)];
}

export const buildAcademicCenter: LandmarkBuilder = (ctx) => {
  const { geo, shared, yFoundation } = ctx;
  const g = new THREE.Group();
  const raw = ctx.b.polygon;
  const P = raw.length === 22 ? raw : ctx.poly;
  const cwSign = signedAreaXZ(P) >= 0 ? 1 : -1;
  const n = P.length;
  const edgeN = (i: number): Vec2 => {
    const a = P[i], b = P[(i + 1) % n];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(cwSign * (b[1] - a[1])) / l, (-cwSign * (b[0] - a[0])) / l];
  };
  const lerp2 = (a: Vec2, b: Vec2, t: number): Vec2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

  // Floor level: the O side
  let sum = 0;
  for (let i = 2; i <= 10; i++) sum += geo.getElevation(P[i][0], P[i][1]);
  const y0 = sum / 9 + 0.25;
  const Y = (h: number) => y0 + h;

  const atlas = new GB();
  const front = new GB();
  const drumGlass = new GB();
  const buff = new GB();
  const fascia = new GB();
  const soffit = new GB();
  const roof = new GB();
  const plinth = new GB();
  // The brick stands just in front of the foundation block, or the two flicker
  const proud = (p: Vec2, nx: number, nz: number): Vec2 => [p[0] + nx * 0.025, p[1] + nz * 0.025];
  const door = new GB();
  const silver = new GB();
  const rail = new GB();

  // ---------- plinth ----------
  const plinthGeo = createPolygonSlab(ensureClockwiseXZ(P), yFoundation, y0 - yFoundation);

  // ---------- O-side curtain wall (polygon edges P2..P10) ----------
  {
    let u = 0;
    for (let i = 2; i < 10; i++) {
      const a = P[i], b = P[i + 1];
      const [nx, nz] = edgeN(i);
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      front.wall(a, b, Y(-0.1), Y(H_SOFFIT), nx, nz, u, u + len / 6.2, 0, H_SOFFIT / F);
      u += len / 6.2;
    }
  }

  const skin = new Skin(ctx);
  const red = brickMaterial('red'), brick = brickMaterial('buff'), zinc = zincMaterial();
  // ---------- buff walls on every other edge, floor by floor ----------
  const floorRows = (i: number, k: number): number => {
    if (k === 0 && i >= 13 && i <= 20) return ROW.shop;
    return ROW.back;
  };
  for (let i = 0; i < n; i++) {
    if (i >= 2 && i < 10) continue;
    const a = P[i], b = P[(i + 1) % n];
    const [nx, nz] = edgeN(i);
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    // The plain walls beside the drum and under the name
    if (i === 0 || i === 1 || i === 21) {
      // A finger in front of the foundation, or the two flicker through each other
      skin.wall(brick, proud(a, nx, nz), proud(b, nx, nz), nx, nz, i === 21 ? Y(3 * F) : yFoundation, Y(H_ROOF));
      continue;
    }
    for (let k = 0; k < 4; k++) {
      if (i >= 10 && i <= 20 && k === 0) continue; // red brick, below
      if (i === 12 && k < 3) continue; // zinc, below
      const [v0, v1] = rowV(floorRows(i, k));
      atlas.wall(a, b, Y(k * F), Y((k + 1) * F), nx, nz, 0, len / 8, v0, v1);
    }
    const [v0, v1] = rowV(ROW.blank, 0, 0.3);
    atlas.wall(a, b, Y(4 * F), Y(H_ROOF), nx, nz, 0, len / 8, v0, v1);
  }

  // ---------- back: dark red brick ground storey, and a zinc bay with one big window at the north-east end ----------
  for (let i = 10; i <= 20; i++) {
    const p = P[i], q = P[(i + 1) % n], [nx, nz] = edgeN(i), e = { p, q, nx, nz };
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    skin.wall(red, proud(p, nx, nz), proud(q, nx, nz), nx, nz, yFoundation, Y(F));
    skin.box(shared.plinth, len, 0.1, 0.05, (p[0] + q[0]) / 2 + nx * 0.02, Y(F), (p[1] + q[1]) / 2 + nz * 0.02, nx, nz);
    if (i === 12) {
      skin.wall(zinc, p, q, nx, nz, Y(F), Y(3 * F));
      skin.window(e, len * 0.55, Y(F + 0.8), { w: 5.4, h: 6.6, cols: 4, rows: 5, sill: false });
    } else if (i > 12 && i !== 18) {
      const k = Math.max(1, Math.round(len / 4.2));
      for (let j = 0; j < k; j++) skin.window(e, ((j + 0.5) * len) / k, Y(1.0), { w: 2.2, h: 2.2, cols: 2, rows: [0.3, 0.7] });
    }
  }

  // ---------- giant order of piers and the thin deep overhang ----------
  const TH0 = -173.6;
  const TH1 = -97.0;
  // 21 piers besides the fin wall, counted in the walking-tour video; the main door (-136.3 deg) falls in a gap
  const nPiers = 21, STEP = 3.4286;
  for (let k = 0; k < nPiers; k++) {
    const th = -136.3 + (k - 9.5) * STEP;
    const [x, z] = pol(th, 61.0);
    const yb = geo.getElevation(x, z) - 0.4;
    const nx = -Math.cos(th * DEG), nz = -Math.sin(th * DEG);
    skin.box(brick, 1.0, Y(H_SOFFIT) - yb, 1.3, x, (yb + Y(H_SOFFIT)) / 2, z, nx, nz);
    geo.addSegmentCollider([x - nx * 0.25, z - nz * 0.25], [x + nx * 0.25, z + nz * 0.25], 1.0, H_SOFFIT, 'Pier');
  }
  // End fin wall next to the drum (night photo: a broad buff pier with a slot window)
  {
    const th = TH0 + 0.6;
    const [x, z] = pol(th, 62.0);
    const yb = geo.getElevation(x, z) - 0.4;
    // Box's "normal" is tangential here, so its depth runs along the arc and its width radially
    const nx = -Math.sin(th * DEG), nz = Math.cos(th * DEG);
    // A tall slot through it: two legs, a sill and a head
    const mid = (y0b: number, y1b: number, w: number, o: number) => skin.box(brick, w, y1b - y0b, 1.6, x - nz * o, (y0b + y1b) / 2, z + nx * o, nx, nz);
    for (const o of [-1.5, 1.5]) mid(yb, Y(H_OVTOP), 2.0, o);
    // Two openings, one above the other; the lower one reaches the ground
    mid(Y(4.7), Y(5.4), 1.0, 0);
    mid(Y(9.4), Y(H_OVTOP), 1.0, 0);
    geo.addSegmentCollider([x - nz * 2, z + nx * 2], [x + nz * 2, z - nx * 2], 1.6, H_SOFFIT, 'Pier');
  }
  fascia.sector(C[0], C[1], TH0 * DEG, TH1 * DEG, 59.2, 65.9, Y(H_SOFFIT), Y(H_OVTOP), 48, soffit);

  // ---------- set-back 4th floor and clerestory bumps ----------
  {
    const a0 = (TH0 + 0.3) * DEG, a1 = TH1 * DEG;
    const [v0, v1] = rowV(ROW.fourth);
    // Three pier bays to one bump: a big square window between bumps, a slot and a small window under each
    const bumpW = 6.6;
    const gap = 3 * STEP - bumpW;
    const plain = (from: number, to: number) => atlas.arcWall(C[0], C[1], 65.65, from, to, 3, Y(H_OVTOP), Y(H_ROOF), false, (65.65 * Math.abs(to - from)) / 0.5, v0, v1);
    let last = a0;
    let th = -170.4;
    while (th + bumpW < -99.0) {
      const b0 = th * DEG, b1 = (th + bumpW) * DEG;
      if (b0 > last) plain(last, b0);
      last = b1;
      const [f0, f1] = rowV(ROW.bump);
      atlas.arcWall(C[0], C[1], 65.35, b0, b1, 4, Y(H_OVTOP), Y(H_BUMP), false, 8, f0, f1);
      const [bv0, bv1] = rowV(ROW.blank, 0, 0.4);
      atlas.arcWall(C[0], C[1], 71.6, b0, b1, 4, Y(H_ROOF), Y(H_BUMP), true, 8, bv0, bv1);
      for (const [a, s] of [[b0, 1], [b1, -1]] as const) {
        const p = pol(a / DEG, 65.35), q = pol(a / DEG, 71.6);
        atlas.wall(p, q, Y(H_ROOF), Y(H_BUMP), Math.sin(a) * s, -Math.cos(a) * s, 0, 0.8, bv0, bv1);
      }
      fascia.sector(C[0], C[1], b0 + 0.002, b1 - 0.002, 65.1, 71.85, Y(H_BUMP), Y(H_BUMP + 0.35), 4);
      th += bumpW + gap;
    }
    if (a1 > last) plain(last, a1);
  }

  // ---------- roof ----------
  {
    const roofPoly: Vec2[] = [P[0], P[1]];
    for (let k = 0; k <= 24; k++) roofPoly.push(pol(-173.9 + (k * (173.9 - 96.8)) / 24, 65.9));
    for (let i = 11; i < n; i++) roofPoly.push(P[i]);
    const rp = ensureClockwiseXZ(roofPoly);
    const roofGeo = flat(createPolygonSlab(offsetPolygonOutward(rp, 0.3), Y(H_ROOF), 0.4));
    roof.pos.push(...(roofGeo.getAttribute('position').array as Float32Array));
    roof.nor.push(...(roofGeo.getAttribute('normal').array as Float32Array));
    roof.uv.push(...(roofGeo.getAttribute('uv').array as Float32Array));
    // A long dark zinc storey behind the bumps, then a louvred box (walking-tour video)
    fascia.sector(C[0], C[1], -172 * DEG, -132 * DEG, 73, 80, Y(H_ROOF + 0.3), Y(H_ROOF + 2.7), 24);
    const [lv0, lv1] = rowV(ROW.louvre);
    const pa = -131.8 * DEG, pb = -122.5 * DEG;
    atlas.arcWall(C[0], C[1], 74.5, pa, pb, 6, Y(H_ROOF + 0.4), Y(H_ROOF + 3.4), false, 8, lv0, lv1);
    atlas.arcWall(C[0], C[1], 83.5, pa, pb, 6, Y(H_ROOF + 0.4), Y(H_ROOF + 3.4), true, 8, lv0, lv1);
    for (const [a, s] of [[pa, 1], [pb, -1]] as const) {
      const p = pol(a / DEG, 74.5), q = pol(a / DEG, 83.5);
      atlas.wall(p, q, Y(H_ROOF + 0.4), Y(H_ROOF + 3.4), Math.sin(a) * s, -Math.cos(a) * s, 0, 9 / 8, lv0, lv1);
    }
    fascia.sector(C[0], C[1], pa - 0.003, pb + 0.003, 74.2, 83.8, Y(H_ROOF + 3.4), Y(H_ROOF + 3.7), 6);
  }

  // ---------- south-west end, from Street View: a glass drum bulging from the south face between a buff fin wall at
  // the plaza corner and a plain tower with small windows; the name is on the wall that faces the O ----------
  const DRUM = (() => {
    const p = P[0], q = P[21], [nx, nz] = edgeN(21);
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const tx = (q[0] - p[0]) / len, tz = (q[1] - p[1]) / len; // from the plaza corner westward
    const S0 = 2.2, S1 = 14.6, SAG = 1.9;
    const c = S1 - S0, R = (c * c / 4 + SAG * SAG) / (2 * SAG);
    const at = (s: number, o = 0): Vec2 => [p[0] + tx * s + nx * o, p[1] + tz * s + nz * o];
    return { nx, nz, tx, tz, len, S0, S1, R, at, D: at((S0 + S1) / 2, SAG - R), half: Math.asin(c / 2 / R), alpha: Math.atan2(nz, nx) };
  })();
  {
    const { nx, nz, tx, tz, len, S0, S1, R, at, D, half, alpha } = DRUM;
    const a0 = alpha - half, a1 = alpha + half, segs = 10;
    const facet = 2 * Math.sin(half / segs) * R;
    drumGlass.arcWall(D[0], D[1], R, a0, a1, segs, Y(-0.1), Y(3 * F), true, facet, 0, 3);
    // Pale floor bands; at the first floor a thin flat zinc canopy follows the curve
    for (const h of [2 * F]) silver.sector(D[0], D[1], a0, a1, R - 0.3, R + 0.12, Y(h - 0.22), Y(h + 0.22), segs, silver, false);
    fascia.sector(D[0], D[1], a0, a1, R - 0.3, R + 1.3, Y(F - 0.28), Y(F + 0.12), segs, soffit, true);
    fascia.sector(D[0], D[1], a0, a1, R - 2.2, R + 0.2, Y(3 * F), Y(3 * F + 0.45), segs, fascia, false);
    plinth.sector(D[0], D[1], a0, a1, R - 2.2, R + 0.12, yFoundation, Y(-0.05), segs, plinth, false);
    roof.sector(D[0], D[1], a0, a1, R - 2.2, R + 0.1, Y(3 * F + 0.45), Y(3 * F + 0.5), segs, roof, false);
    // Railing round the roof terrace
    for (let i = 0; i <= segs * 6; i++) {
      const a = a0 + ((a1 - a0) * i) / (segs * 6);
      silver.box([D[0] + R * Math.cos(a), Y(3 * F + 1.05), D[1] + R * Math.sin(a)], Math.cos(a), Math.sin(a), 0.03, 1.1, 0.03);
    }
    for (let i = 0; i < segs; i++) {
      const tm = a0 + ((a1 - a0) * (i + 0.5)) / segs;
      silver.box([D[0] + R * Math.cos(tm), Y(3 * F + 1.62), D[1] + R * Math.sin(tm)], Math.cos(tm), Math.sin(tm), facet + 0.02, 0.06, 0.08);
    }
    // The glass is solid; the doors in it open with E
    const rim = (i: number): Vec2 => [D[0] + (R - 0.1) * Math.cos(a0 + ((a1 - a0) * i) / segs), D[1] + (R - 0.1) * Math.sin(a0 + ((a1 - a0) * i) / segs)];
    for (let i = 0; i < segs; i++) geo.addSegmentCollider(rim(i), rim(i + 1), 0.3, 13, 'Glass drum');
    // The deep flat roof carries on over the terrace, on one column
    const rc = at(len / 2 - 0.6, 1.0);
    fascia.box([rc[0], Y(H_ROOF + 0.18), rc[1]], nx, nz, len + 1.6, 0.42, 3.6);
    const col = at((S0 + S1) / 2 + 2.4, 1.2);
    fascia.box([col[0], Y((3 * F + 0.5 + H_ROOF) / 2), col[1]], nx, nz, 0.34, H_ROOF - 3 * F - 0.5, 0.34);
    // Fin wall at the plaza corner
    const FIN = 1.5;
    const lo = Math.min(geo.getElevation(...at(0, 2)), geo.getElevation(...at(len, 2))) - 1;
    const f = at(S0 / 2, FIN / 2);
    skin.box(brick, S0, Y(3 * F + 1.7) - lo, FIN, f[0], (lo + Y(3 * F + 1.7)) / 2, f[1], nx, nz);
    geo.addSegmentCollider(at(0.5, FIN / 2), at(S0 - 0.5, FIN / 2), FIN, 14, 'Fin wall');
    skin.wall(brick, proud(P[0], nx, nz), proud(at(S0), nx, nz), nx, nz, lo, Y(3 * F));
    // West flank: small square windows, buff over dark red
    const w0 = at(S1 - 0.1), w1 = at(len);
    skin.wall(red, proud(w0, nx, nz), proud(w1, nx, nz), nx, nz, lo, Y(F));
    skin.wall(brick, w0, w1, nx, nz, Y(F), Y(3 * F));
    skin.box(shared.plinth, len - S1, 0.1, 0.05, (w0[0] + w1[0]) / 2 + nx * 0.02, Y(F), (w0[1] + w1[1]) / 2 + nz * 0.02, nx, nz);
    for (let k = 0; k < 3; k++) skin.window({ p: P[0], q: P[21], nx, nz }, S1 + 3.4, Y(k * F + 1.5), { w: 0.85, h: 1.1 });
    // Doors in the curve, a little toward the plaza, under the canopy
    {
      const a = alpha - 0.16 * Math.sign(-tx * Math.sin(alpha) + tz * Math.cos(alpha));
      const dx = Math.cos(a), dz = Math.sin(a), q: Vec2 = [D[0] + (R + 0.05) * dx, D[1] + (R + 0.05) * dz];
      door.box([q[0], Y(1.25), q[1]], dx, dz, 2.2, 2.5, 0.12);
      for (const o of [-1.14, 0, 1.14]) silver.box([q[0] - dz * o + dx * 0.08, Y(1.25), q[1] + dx * o + dz * 0.08], dx, dz, 0.07, 2.5, 0.08);
      silver.box([q[0] + dx * 0.08, Y(2.5), q[1] + dz * 0.08], dx, dz, 2.35, 0.08, 0.08);
      const g0 = geo.getElevation(q[0] + dx * 3, q[1] + dz * 3);
      const steps = Math.max(0, Math.round((y0 - g0) / 0.17));
      const dep0 = 1.7;
      plinth.box([q[0] + dx * dep0 / 2, (Y(0) + g0 - 0.5) / 2, q[1] + dz * dep0 / 2], dx, dz, 3.6, Y(0) - g0 + 0.5, dep0);
      geo.addLanding(q, dx, dz, 3.6, dep0, steps * 0.34, y0, steps ? g0 : y0);
      for (let s = 1; s <= steps; s++) {
        const top = y0 - s * 0.17, o = dep0 + (s - 0.5) * 0.34;
        plinth.box([q[0] + dx * o, (top + g0 - 0.4) / 2, q[1] + dz * o], dx, dz, 3.6, Math.max(0.1, top - g0 + 0.4), 0.35);
      }
    }
    // The notch at the top of that wall, by the corner. It is a dark recess here; in life you see sky through it
    {
      const n0 = lerp2(P[0], P[1], 0.16), [ex, ez] = edgeN(0);
      fascia.box([n0[0] + ex * 0.02, Y(H_ROOF - 1.1), n0[1] + ez * 0.02], ex, ez, 1.5, 2.2, 0.06);
    }
    // The name on the wall facing the O
    {
      const mid = lerp2(P[0], P[1], 0.42);
      const [ex, ez] = edgeN(0);
      const pl = new THREE.PlaneGeometry(4.6, 1.14);
      pl.rotateY(Math.atan2(ex, ez));
      pl.translate(mid[0] + ex * 0.06, Y(5.6), mid[1] + ez * 0.06);
      g.add(new THREE.Mesh(pl, new THREE.MeshStandardMaterial({ map: createLetters(), transparent: true, alphaTest: 0.35, metalness: 0.4, roughness: 0.4, color: '#565b60' })));
    }
  }

  // ---------- entrances ----------
  const doorAt = (px: number, pz: number, nx: number, nz: number, w: number, h: number, yb: number, canopy: number) => {
    door.box([px + nx * 0.08, yb + h / 2, pz + nz * 0.08], nx, nz, w, h, 0.12);
    fascia.box([px + nx * 0.03, yb + (h + 0.35) / 2, pz + nz * 0.03], nx, nz, w + 0.5, h + 0.35, 0.08);
    if (canopy > 0) fascia.box([px + nx * canopy / 2, yb + h + 0.6, pz + nz * canopy / 2], nx, nz, w + 1.6, 0.3, canopy);
  };
  // O side, under the colonnade (main door on the through-path at about -136 deg)
  for (const [th, w] of [[-136.2, 5.0], [-158.5, 3.2], [-113.5, 3.2]] as const) {
    const dx = Math.cos(th * DEG), dz = Math.sin(th * DEG);
    const d = rayToPolygon(C[0], C[1], dx, dz, P);
    if (!isFinite(d)) continue;
    doorAt(C[0] + dx * d, C[1] + dz * d, -dx, -dz, w, 2.9, y0, 0);
  }
  // Long grey benches between the piers, 2 cylindrical trash cans + NE corner fire hydrant
  for (const k of [-9, -8, -6, -5, -3, -2, 2, 4, 5, 7, 8]) {
    const th = -136.3 + k * STEP;
    const dx = Math.cos(th * DEG), dz = Math.sin(th * DEG);
    const d = rayToPolygon(C[0], C[1], dx, dz, P);
    if (!isFinite(d)) continue;
    const [bx, bz] = pol(th, 61.5);
    fascia.box([bx, y0 + 0.4, bz], -dx, -dz, 2.1, 0.12, 0.5);
    for (let j = -2; j <= 2; j++) fascia.box([bx - dz * j * 0.45, y0 + 0.14, bz + dx * j * 0.45], -dx, -dz, 0.12, 0.42, 0.4);
    geo.addSegmentCollider([bx - dz * 0.85, bz + dx * 0.85], [bx + dz * 0.85, bz - dx * 0.85], 0.6, 0.6, 'ACBench');
  }
  for (const th of [-138.5, -133.5]) {
    const dx = Math.cos(th * DEG), dz = Math.sin(th * DEG);
    const d = rayToPolygon(C[0], C[1], dx, dz, P);
    if (!isFinite(d)) continue;
    const can = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.22, 0.85, 12), shared.silver);
    can.position.set(C[0] + dx * (d - 1.4), y0 + 0.425, C[1] + dz * (d - 1.4));
    can.castShadow = true;
    g.add(can);
  }
  // Continuous subtle silver clerestory band accent along the top of the curved front colonnade
  for (let th = -168; th < -104; th += 6) {
    const a0 = th * DEG, a1 = (th + 6) * DEG, am = (a0 + a1) / 2;
    const dx = Math.cos(am), dz = Math.sin(am);
    const d = rayToPolygon(C[0], C[1], dx, dz, P);
    if (!isFinite(d)) continue;
    silver.box([C[0] + dx * (d - 0.12), Y(H_ROOF - 0.65), C[1] + dz * (d - 0.12)], -dx, -dz, Math.max(2.2, (d * 6 * DEG) * 0.96), 0.18, 0.14);
  }
  // Ends and back: doors on polygon edges at fraction t, at local grade
  const edgeDoor = (i: number, t: number, w: number, h: number, canopy: number) => {
    const p = lerp2(P[i], P[(i + 1) % n], t);
    const [nx, nz] = edgeN(i);
    const gy = Math.max(y0 - 0.2, geo.getElevation(p[0] + nx * 1.5, p[1] + nz * 1.5));
    doorAt(p[0], p[1], nx, nz, w, h, gy, canopy);
    plinth.box([p[0] + nx * 1.2, gy - 0.4, p[1] + nz * 1.2], nx, nz, w + 2.4, 0.9, 2.4);
    return gy;
  };
  edgeDoor(10, 0.5, 3.0, 2.8, 2.2); // NE end, toward the Campus Center
  edgeDoor(12, 0.45, 2.2, 2.6, 1.8); // NE notch
  edgeDoor(16, 0.92, 3.0, 2.8, 2.4); // back door on the through-path
  edgeDoor(20, 0.35, 1.9, 2.5, 1.5); // west service door
  // Loading dock (toward the LPB): two roll-up doors, raised apron, canopy
  {
    const i = 18;
    const a = P[i], b = P[i + 1];
    const [nx, nz] = edgeN(i);
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const mid = lerp2(a, b, 0.55);
    const gy = geo.getElevation(mid[0] + nx * 4, mid[1] + nz * 4);
    const [rv0, rv1] = rowV(ROW.rollup);
    for (const t of [0.42, 0.68]) {
      const c = lerp2(a, b, t);
      const tx = (b[0] - a[0]) / len, tz = (b[1] - a[1]) / len;
      const p0: Vec2 = [c[0] - tx * 1.8 + nx * 0.06, c[1] - tz * 1.8 + nz * 0.06];
      const p1: Vec2 = [c[0] + tx * 1.8 + nx * 0.06, c[1] + tz * 1.8 + nz * 0.06];
      atlas.wall(p0, p1, gy + 1.1, gy + 5.2, nx, nz, 0, 1, rv0, rv1);
      fascia.box([c[0] + nx * 0.03, gy + 3.2, c[1] + nz * 0.03], nx, nz, 4.1, 4.3, 0.06);
    }
    const dm = lerp2(a, b, 0.55);
    plinth.box([dm[0] + nx * 1.6, gy + 0.3, dm[1] + nz * 1.6], nx, nz, len * 0.5, 1.6, 3.2);
    fascia.box([dm[0] + nx * 1.9, gy + 5.8, dm[1] + nz * 1.9], nx, nz, len * 0.55, 0.3, 3.8);
    // Mechanical louvres at grade further along the back (HVAC project photo)
    const i2 = 15;
    const c2 = lerp2(P[i2], P[i2 + 1], 0.5);
    const [n2x, n2z] = edgeN(i2);
    const l2 = Math.hypot(P[i2 + 1][0] - P[i2][0], P[i2 + 1][1] - P[i2][1]);
    const t2x = (P[i2 + 1][0] - P[i2][0]) / l2, t2z = (P[i2 + 1][1] - P[i2][1]) / l2;
    const g2 = geo.getElevation(c2[0] + n2x * 2, c2[1] + n2z * 2);
    const [lv0, lv1] = rowV(ROW.louvre);
    atlas.wall([c2[0] - t2x * 4 + n2x * 0.06, c2[1] - t2z * 4 + n2z * 0.06], [c2[0] + t2x * 4 + n2x * 0.06, c2[1] + t2z * 4 + n2z * 0.06], g2 + 0.6, g2 + 3.8, n2x, n2z, 0, 1, lv0, lv1);
    fascia.box([c2[0] + n2x * 0.03, g2 + 0.3, c2[1] + n2z * 0.03], n2x, n2z, 8.2, 0.6, 0.1);
  }

  // Where the floors are, for the rooms behind the glass. The drum is part of the lower three.
  {
    const arc: Vec2[] = [];
    for (let i = 0; i <= 8; i++) {
      const a = DRUM.alpha + (i / 4 - 1) * DRUM.half;
      arc.push([DRUM.D[0] + (DRUM.R - 0.15) * Math.cos(a), DRUM.D[1] + (DRUM.R - 0.15) * Math.sin(a)]);
    }
    if (Math.hypot(arc[0][0] - P[21][0], arc[0][1] - P[21][1]) > Math.hypot(arc[8][0] - P[21][0], arc[8][1] - P[21][1])) arc.reverse();
    g.userData.inside = { floors: [y0 + 0.02, y0 + F, y0 + 2 * F, y0 + 3 * F], top: y0 + H_ROOF - 0.1, outline: P,
      // The top floor's glass stands a little behind the rest
      high: { from: 3, outline: P.map((p): Vec2 => {
        const r = Math.hypot(p[0] + 3.08, p[1] + 0.88);
        return r > 63.5 && r < 65.2 ? [-3.08 + ((p[0] + 3.08) * 65.5) / r, -0.88 + ((p[1] + 0.88) * 65.5) / r] : p;
      }) },
      low: { below: 3, outline: [...P, ...arc] } };
  }

  // ---------- meshes ----------
  const atlasTex = createAtlas();
  const atlasMat = ctx.wallMat(atlasTex, 0.82, 1.4);
  const frontMat = ctx.wallMat(createFrontGlass(), 0.18, 1.8);
  const drumMat = ctx.wallMat(createDrumGlass(), 0.15, 2.0);
  const soffitMat = new THREE.MeshStandardMaterial({ color: '#c9ccca', roughness: 0.75, metalness: 0.1 });
  const railMat = new THREE.MeshStandardMaterial({ color: '#9fb6c4', roughness: 0.1, metalness: 0.2, transparent: true, opacity: 0.35, depthWrite: false });
  const roofMat = ctx.roofMat('#b9bcbb', 0.85, 0.08);

  const add = (geom: THREE.BufferGeometry | null, mat: THREE.Material, cast = true) => {
    if (!geom) return;
    const m = new THREE.Mesh(geom, mat);
    m.castShadow = cast;
    m.receiveShadow = true;
    g.add(m);
  };
  const plinthAll = plinth.geometry();
  skin.build(g);
  add(plinthAll ? mergeGeometries([flat(plinthGeo), plinthAll]) : plinthGeo, shared.plinth);
  add(front.geometry(), frontMat);
  add(atlas.geometry(), atlasMat);
  add(drumGlass.geometry(), drumMat);
  add(buff.geometry(), shared.buff);
  add(fascia.geometry(), shared.fascia);
  add(soffit.geometry(), soffitMat, false);
  add(roof.geometry(), roofMat);
  add(door.geometry(), shared.door, false);
  add(silver.geometry(), shared.silver, false);
  add(rail.geometry(), railMat, false);
  return g;
};
