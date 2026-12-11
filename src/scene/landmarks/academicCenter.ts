import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Vec2 } from '../../types';
import { mulberry32 } from '../geo';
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
const R_FRONT = 64.45;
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

function pane(ctx: CanvasRenderingContext2D, ectx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, rng: () => number, lit: number) {
  const g = ctx.createLinearGradient(x, y, x, y + h);
  g.addColorStop(0, '#a9bfcc');
  g.addColorStop(1, '#62798b');
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = 'rgba(255,255,255,0.10)';
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + w * 0.45, y);
  ctx.lineTo(x, y + h * 0.55);
  ctx.fill();
  const r = rng();
  if (r < lit) {
    ectx.fillStyle = r < lit * 0.5 ? '#ffe7b8' : r < lit * 0.85 ? '#fff4dc' : '#dcecff';
    ectx.fillRect(x, y, w, h);
  }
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
  for (const x of [128, 384]) windowBand(ctx, ectx, x - 22, y + 58, 44, 34, 44, rng, 0.55);
  ctx.fillStyle = BUFF_DARK;
  ctx.fillRect(0, y + H - 4, W, 4);
  // 2: clerestory bump (13.5-19.8 m): same small windows low, then a continuous ribbon window up top
  y = ROW.bump * H;
  for (const x of [128, 384]) windowBand(ctx, ectx, x - 22, y + 86, 44, 24, 44, rng, 0.55);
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
  return { map: makeTex(a, true), emissiveMap: makeTex(e, true) };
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
  return { map: makeTex(a), emissiveMap: makeTex(e) };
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
  return { map: makeTex(a), emissiveMap: makeTex(e) };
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

  // ---------- buff walls on every other edge, floor by floor ----------
  const floorRows = (i: number, k: number): number => {
    if (i === 21) return ROW.blank; // south face: blank brick wall with the name
    if (k === 0 && i >= 13 && i <= 20) return ROW.shop;
    return ROW.back;
  };
  for (let i = 0; i < n; i++) {
    if (i >= 2 && i < 10) continue;
    const a = P[i], b = P[(i + 1) % n];
    const [nx, nz] = edgeN(i);
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    for (let k = 0; k < 4; k++) {
      const [v0, v1] = rowV(floorRows(i, k));
      atlas.wall(a, b, Y(k * F), Y((k + 1) * F), nx, nz, 0, len / 8, v0, v1);
    }
    const [v0, v1] = rowV(ROW.blank, 0, 0.3);
    atlas.wall(a, b, Y(4 * F), Y(H_ROOF), nx, nz, 0, len / 8, v0, v1);
  }

  // ---------- giant order of piers and the thin deep overhang ----------
  const TH0 = -173.6;
  const TH1 = -97.0;
  const nPiers = 13;
  for (let k = 0; k < nPiers; k++) {
    const th = -171.2 + (k * (-99.2 + 171.2)) / (nPiers - 1);
    const [x, z] = pol(th, 61.0);
    const yb = geo.getElevation(x, z) - 0.4;
    const nx = -Math.cos(th * DEG), nz = -Math.sin(th * DEG);
    buff.box([x, (yb + Y(H_SOFFIT)) / 2, z], nx, nz, 1.0, Y(H_SOFFIT) - yb, 1.3);
  }
  // End fin wall next to the drum (night photo: a broad buff pier with a slot window)
  {
    const th = TH0 + 0.6;
    const [x, z] = pol(th, 62.0);
    const yb = geo.getElevation(x, z) - 0.4;
    // Box's "normal" is tangential here, so its depth runs along the arc and its width radially
    buff.box([x, (yb + Y(H_OVTOP)) / 2, z], -Math.sin(th * DEG), Math.cos(th * DEG), 5.0, Y(H_OVTOP) - yb, 1.6);
  }
  fascia.sector(C[0], C[1], TH0 * DEG, TH1 * DEG, 59.2, 65.9, Y(H_SOFFIT), Y(H_OVTOP), 48, soffit);

  // ---------- set-back 4th floor and clerestory bumps ----------
  {
    const a0 = (TH0 + 0.3) * DEG, a1 = TH1 * DEG;
    const [v0, v1] = rowV(ROW.fourth);
    atlas.arcWall(C[0], C[1], 65.65, a0, a1, 40, Y(H_OVTOP), Y(H_ROOF), false, 8, v0, v1);
    const bumpW = 6.6;
    const gap = 3.5;
    let th = -170.4;
    while (th + bumpW < -99.0) {
      const b0 = th * DEG, b1 = (th + bumpW) * DEG;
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
    // Mechanical penthouse with louvres (back half of the bar)
    const [lv0, lv1] = rowV(ROW.louvre);
    const pa = -150 * DEG, pb = -127 * DEG;
    atlas.arcWall(C[0], C[1], 74.5, pa, pb, 6, Y(H_ROOF + 0.4), Y(H_ROOF + 3.4), false, 8, lv0, lv1);
    atlas.arcWall(C[0], C[1], 83.5, pa, pb, 6, Y(H_ROOF + 0.4), Y(H_ROOF + 3.4), true, 8, lv0, lv1);
    for (const [a, s] of [[pa, 1], [pb, -1]] as const) {
      const p = pol(a / DEG, 74.5), q = pol(a / DEG, 83.5);
      atlas.wall(p, q, Y(H_ROOF + 0.4), Y(H_ROOF + 3.4), Math.sin(a) * s, -Math.cos(a) * s, 0, 9 / 8, lv0, lv1);
    }
    fascia.sector(C[0], C[1], pa - 0.003, pb + 0.003, 74.2, 83.8, Y(H_ROOF + 3.4), Y(H_ROOF + 3.7), 6);
  }

  // ---------- south-west end: glass drum, roof terrace, stair tower, name ----------
  {
    const D = lerp2(P[0], P[1], 0.62);
    const [ax, az] = edgeN(0);
    const alpha = Math.atan2(az, ax);
    const R = 6.2;
    const a0 = alpha - Math.PI / 2, a1 = alpha + Math.PI / 2;
    const segs = 16;
    const facet = (2 * Math.sin(Math.PI / 2 / segs) * R);
    drumGlass.arcWall(D[0], D[1], R, a0, a1, segs, Y(-0.1), Y(3 * F), true, facet, 0, 3);
    // Dark floor bands, base and terrace edge
    for (const h of [F, 2 * F]) fascia.sector(D[0], D[1], a0, a1, 0, R + 0.25, Y(h - 0.3), Y(h + 0.3), segs, fascia, false);
    fascia.sector(D[0], D[1], a0, a1, 0, R + 0.35, Y(3 * F), Y(3 * F + 0.7), segs, fascia, false);
    plinth.sector(D[0], D[1], a0, a1, 0, R + 0.15, yFoundation, Y(-0.1), segs, plinth, false);
    // Terrace floor, railing, canopy on one column
    roof.sector(D[0], D[1], a0, a1, 0, R + 0.1, Y(3 * F + 0.7), Y(3 * F + 0.75), segs, roof, false);
    rail.arcWall(D[0], D[1], R - 0.1, a0, a1, segs, Y(3 * F + 0.75), Y(3 * F + 1.85), true, 2, 0, 1);
    rail.arcWall(D[0], D[1], R - 0.1, a0, a1, segs, Y(3 * F + 0.75), Y(3 * F + 1.85), false, 2, 0, 1);
    for (let i = 0; i < segs; i++) {
      const t0 = a0 + ((a1 - a0) * i) / segs, t1 = a0 + ((a1 - a0) * (i + 1)) / segs, tm = (t0 + t1) / 2;
      const [x, z] = [D[0] + (R - 0.1) * Math.cos(tm), D[1] + (R - 0.1) * Math.sin(tm)];
      const len = 2 * Math.sin((t1 - t0) / 2) * (R - 0.1);
      silver.box([x, Y(3 * F + 1.9), z], Math.cos(tm), Math.sin(tm), len + 0.02, 0.08, 0.1);
    }
    fascia.sector(D[0], D[1], a0 - 0.15, a1 + 0.15, 0, R + 1.0, Y(H_ROOF - 0.1), Y(H_ROOF + 0.35), segs, soffit, false);
    {
      const ca = alpha + 0.95;
      fascia.box([D[0] + (R + 0.3) * Math.cos(ca), (Y(3 * F + 0.75) + Y(H_ROOF)) / 2, D[1] + (R + 0.3) * Math.sin(ca)], 1, 0, 0.35, Y(H_ROOF) - Y(3 * F + 0.75), 0.35);
    }
    // Two broad dark mullion piers in the drum's glass
    for (const da of [-0.62, 0.62]) {
      const a = alpha + da;
      fascia.box([D[0] + (R + 0.05) * Math.cos(a), Y(3 * F / 2), D[1] + (R + 0.05) * Math.sin(a)], Math.cos(a), Math.sin(a), 0.7, 3 * F, 0.3);
    }
    // Drum door (centre of the curve) with steps down to the lawn
    {
      const [dx, dz] = [D[0] + (R + 0.08) * Math.cos(alpha), D[1] + (R + 0.08) * Math.sin(alpha)];
      door.box([dx, Y(1.4), dz], ax, az, 2.6, 2.8, 0.12);
      fascia.box([dx - ax * 0.04, Y(1.45), dz - az * 0.04], ax, az, 3.0, 3.0, 0.1);
      const g0 = geo.getElevation(dx + ax * 3, dz + az * 3);
      const steps = Math.max(0, Math.round((y0 - g0) / 0.17));
      for (let s = 0; s < steps; s++) {
        const top = y0 - s * 0.17;
        const dep = 0.6 + s * 0.35;
        plinth.box([dx + ax * dep / 2, (top + g0 - 0.3) / 2, dz + az * dep / 2], ax, az, 4.2, top - g0 + 0.3, dep);
      }
    }

    // Stair tower: east end of the south face, rising above the roof, slot windows
    const s21: Vec2 = [P[0][0] - P[21][0], P[0][1] - P[21][1]];
    const l21 = Math.hypot(s21[0], s21[1]);
    const sx = s21[0] / l21, sz = s21[1] / l21;
    const [snx, snz] = edgeN(21);
    const tw = 6.6, td = 6.0, proud = 1.0;
    const tc: Vec2 = [P[0][0] - sx * (tw / 2 - 0.45) + snx * (proud - td / 2), P[0][1] - sz * (tw / 2 - 0.45) + snz * (proud - td / 2)];
    const corner = (a: number, b: number): Vec2 => [tc[0] + sx * a * tw / 2 + snx * b * td / 2, tc[1] + sz * a * tw / 2 + snz * b * td / 2];
    const tFaces: [Vec2, Vec2, Vec2][] = [
      [corner(-1, 1), corner(1, 1), [snx, snz]],
      [corner(1, 1), corner(1, -1), [sx, sz]],
      [corner(1, -1), corner(-1, -1), [-snx, -snz]],
      [corner(-1, -1), corner(-1, 1), [-sx, -sz]],
    ];
    const TOWER = 21.2;
    for (const [a, b, nn] of tFaces) {
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const uw = len / 8;
      for (let k = 0; k < 5; k++) {
        const [v0, v1] = rowV(ROW.slot);
        atlas.wall(a, b, Y(k * F), Y(Math.min(TOWER, (k + 1) * F)), nn[0], nn[1], 0.5 - uw / 2, 0.5 + uw / 2, v0, v1);
      }
      const [bv0, bv1] = rowV(ROW.blank, 0, 0.1);
      atlas.wall(a, b, Y(5 * F), Y(TOWER), nn[0], nn[1], 0, uw, bv0, bv1);
    }
    {
      const lo = Math.min(...[corner(-1, 1), corner(1, -1)].map((p) => geo.getElevation(p[0], p[1])));
      for (const [a, b, nn] of tFaces) {
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const [bv0, bv1] = rowV(ROW.blank, 0, 0.3);
        atlas.wall(a, b, lo - 1, Y(0), nn[0], nn[1], 0, len / 8, bv0, bv1);
      }
    }
    fascia.box([tc[0], Y(TOWER + 0.2), tc[1]], snx, snz, tw + 0.5, 0.4, td + 0.5);
    // Egress door at the foot of the stair tower, on the south face
    {
      const dp: Vec2 = [tc[0] + snx * (td / 2 + 0.07) + sx * 1.4, tc[1] + snz * (td / 2 + 0.07) + sz * 1.4];
      const gy = Math.max(geo.getElevation(dp[0], dp[1]), y0 - 1.2);
      door.box([dp[0], gy + 1.15, dp[1]], snx, snz, 1.9, 2.3, 0.12);
      fascia.box([dp[0] + snx * 0.6, gy + 2.75, dp[1] + snz * 0.6], snx, snz, 2.8, 0.25, 1.4);
    }
    // "RICHARD K. MILLER ACADEMIC CENTER" in stainless on the blank south wall
    {
      const mid = lerp2(P[21], P[0], 0.42);
      const lw = 10.5, lh = 2.6;
      const pl = new THREE.PlaneGeometry(lw, lh);
      pl.rotateY(Math.atan2(snx, snz));
      pl.translate(mid[0] + snx * 0.06, Y(6.2), mid[1] + snz * 0.06);
      const signMat = new THREE.MeshStandardMaterial({ map: createLetters(), transparent: true, alphaTest: 0.35, metalness: 0.6, roughness: 0.35 });
      const sign = new THREE.Mesh(pl, signMat);
      g.add(sign);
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

  // ---------- meshes ----------
  const atlasTex = createAtlas();
  const atlasMat = ctx.wallMat(atlasTex, 0.82, 1.4);
  const frontMat = ctx.wallMat(createFrontGlass(), 0.18, 1.8);
  const drumMat = ctx.wallMat(createDrumGlass(), 0.15, 2.0);
  const soffitMat = new THREE.MeshStandardMaterial({ color: '#c9ccca', roughness: 0.75, metalness: 0.1 });
  const railMat = new THREE.MeshStandardMaterial({ color: '#9fb6c4', roughness: 0.1, metalness: 0.2, transparent: true, opacity: 0.35, depthWrite: false });
  const roofMat = ctx.roofMat('#8f969b', 0.8, 0.15);

  const add = (geom: THREE.BufferGeometry | null, mat: THREE.Material, cast = true) => {
    if (!geom) return;
    const m = new THREE.Mesh(geom, mat);
    m.castShadow = cast;
    m.receiveShadow = true;
    g.add(m);
  };
  const plinthAll = plinth.geometry();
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
