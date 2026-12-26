import { WEST_BAY } from '../../data/olinOutlines';
import * as THREE from 'three';
import { clearPane } from '../textures';
import type { Vec2 } from '../../types';
import type { LandmarkBuilder } from './types';
import { DORM_WINDOW, Skin, brickMaterial, metreUVs, zincMaterial } from './skin';
import { createPolygonSlab, ensureClockwiseXZ, offsetPolygonOutward } from './util';

/**
 * West Hall (OSM way 42527206; Perry Dean Rogers, 2002). From photos (Great Lawn view, perrydean.com project
 * photos, the "WEST HALL" sign):
 * - A long 4-storey bar running WNW-ESE, split by a recessed slate-clad entry core into a west wing and a
 *   south-east wing. Each wing has ONE convex-arc standing-seam shed roof that rises from a low eave at its
 *   WNW end to a high eave at its ESE end, so from the Great Lawn the two arcs read as a wave rising to the right.
 * - A flat-roofed north wing (deep thin overhang) joins the bar's north side, making the V/chevron plan.
 * - Buff brick over a dark maroon brick ground storey; some end bays maroon full height. Small punched windows.
 * - Full-height projecting glass bays with silver bands at wing ends and corners.
 * - Main entrance in the south-west recess: slate-panel block with a 3-storey glass wall over a recessed glass
 *   lobby; its slate-faced front edge carries stainless "WEST HALL" letters. A tapered slate chimney rises behind.
 */

type Style = 'buff' | 'maroon' | 'slate';
type V3 = [number, number, number];

// Wall atlas: 256 x 1024 px at 64 px/m, one tile 4 m wide. Bands (canvas rows, top-down).
const PX = 64;
const BAND = {
  buffWin: [0, 192],
  buffPlain: [192, 384],
  maroonWin: [384, 608],
  maroonPlain: [608, 800],
  slate: [800, 992],
} as const;
type BandKey = keyof typeof BAND;

const GROUND_STOREY = 3.5;
const FLOOR = 3.0;
/** The deep zinc edge of the curved roofs, as it reads from the lawn */
const FASCIA = 1.35;

function rng32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shade(hex: string, k: number): string {
  const c = new THREE.Color(hex);
  c.offsetHSL(0, 0, k);
  return `#${c.getHexString()}`;
}

function brick(ctx: CanvasRenderingContext2D, y0: number, y1: number, base: string, rnd: () => number, jit: number) {
  ctx.fillStyle = base;
  ctx.fillRect(0, y0, 256, y1 - y0);
  const ch = 4.3; // ~67 mm courses
  let row = 0;
  for (let y = y0; y < y1; y += ch, row++) {
    const off = (row % 2) * 6.5;
    for (let x = -off; x < 256; x += 13) {
      ctx.fillStyle = shade(base, (rnd() - 0.5) * jit);
      ctx.fillRect(x + 0.6, y + 0.6, 12, ch - 1);
    }
  }
}

function windowPane(
  ctx: CanvasRenderingContext2D,
  ectx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  rnd: () => number
) {
  // Deep reveal, silver frame, grey-blue glass, one transom
  ctx.fillStyle = 'rgba(40,30,25,0.45)';
  ctx.fillRect(x - 3, y - 3, w + 6, h + 6);
  ctx.fillStyle = '#c3c8cc';
  ctx.fillRect(x - 2, y - 2, w + 4, h + 4);
  clearPane(ctx, ectx, x, y, w, h);
  if (rnd() < 0.5) {
    ctx.fillStyle = 'rgba(235,232,222,0.55)'; // a drawn blind
    ctx.fillRect(x, y, w, h * (0.2 + rnd() * 0.4));
  }
  ctx.fillStyle = '#c3c8cc';
  ctx.fillRect(x, y + h * 0.3, w, 2);
  // Sill
  ctx.fillStyle = '#cbb995';
  ctx.fillRect(x - 5, y + h + 2, w + 10, 4);
}

function createWestHallAtlas() {
  const W = 256;
  const H = 1024;
  const albedo = document.createElement('canvas');
  albedo.width = W;
  albedo.height = H;
  const emissive = document.createElement('canvas');
  emissive.width = W;
  emissive.height = H;
  const ctx = albedo.getContext('2d')!;
  const ectx = emissive.getContext('2d')!;
  ectx.fillStyle = '#000';
  ectx.fillRect(0, 0, W, H);
  const rnd = rng32(42527206);

  const buff = '#d9c9a8';
  const maroon = '#6e3a30';
  // Buff floor with one punched room window (1.15 x 1.5 m, sill 0.8 m above floor)
  brick(ctx, 0, 192, buff, rnd, 0.05);
  windowPane(ctx, ectx, 128 - 37, 192 - 0.8 * PX - 1.5 * PX, 74, 1.5 * PX, rnd);
  brick(ctx, 192, 384, buff, rnd, 0.05);
  // Maroon ground storey (3.5 m) with a window
  brick(ctx, 384, 608, maroon, rnd, 0.09);
  windowPane(ctx, ectx, 128 - 37, 608 - 0.9 * PX - 1.6 * PX, 74, 1.6 * PX, rnd);
  ctx.fillStyle = 'rgba(203,185,149,0.9)'; // thin cast-stone band capping the base
  ctx.fillRect(0, 384, W, 5);
  brick(ctx, 608, 800, maroon, rnd, 0.09);
  // Slate panels: staggered grey-violet stone, ~0.6 x 0.4 m
  ctx.fillStyle = '#5a6068';
  ctx.fillRect(0, 800, W, 192);
  for (let r = 0; r < 8; r++) {
    const off = (r % 2) * 19;
    for (let x = -off; x < W; x += 38) {
      ctx.fillStyle = shade('#7a8088', (rnd() - 0.5) * 0.08 + (rnd() < 0.15 ? 0.04 : 0));
      ctx.fillRect(x + 1, 800 + r * 24 + 1, 36, 22);
      ctx.fillStyle = 'rgba(160,140,120,0.10)';
      ctx.fillRect(x + 1 + rnd() * 20, 800 + r * 24 + 3, 10, 18);
    }
  }
  ctx.fillStyle = '#7a8088';
  ctx.fillRect(0, 992, W, 32);

  const mk = (c: HTMLCanvasElement, srgb: boolean) => {
    const t = new THREE.CanvasTexture(c);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.ClampToEdgeWrapping;
    t.anisotropy = 4;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  return { glass: true, map: mk(albedo, true), emissiveMap: mk(emissive, true) };
}

function createSeamTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 32;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#e4e6e8';
  ctx.fillRect(0, 0, 128, 32);
  for (let x = 0; x < 128; x += 8) {
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.fillRect(x, 0, 1, 32);
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(x + 1, 0, 1.5, 32);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function createLettersTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 64);
  ctx.font = 'bold 50px "Optima", "Palatino Linotype", Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#3a3f44';
  ctx.fillText('WEST HALL', 259, 36);
  ctx.fillStyle = '#e2e5e8';
  ctx.fillText('WEST HALL', 256, 33);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Collects non-indexed triangles for one material. */
class MB {
  pos: number[] = [];
  uv: number[] = [];
  /** Quad a-b-c-d (in order around). Winding is flipped if needed so the face points along `n`. */
  quad(a: V3, b: V3, c: V3, d: V3, uvs: [number, number][] | null, n?: V3) {
    let A = a, B = b, C = c, D = d;
    let U = uvs ?? [[0, 0], [1, 0], [1, 1], [0, 1]];
    if (n) {
      const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      let cx = e1[1] * e2[2] - e1[2] * e2[1];
      let cy = e1[2] * e2[0] - e1[0] * e2[2];
      let cz = e1[0] * e2[1] - e1[1] * e2[0];
      if (Math.abs(cx) + Math.abs(cy) + Math.abs(cz) < 1e-9) {
        const e3 = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
        cx = e2[1] * e3[2] - e2[2] * e3[1];
        cy = e2[2] * e3[0] - e2[0] * e3[2];
        cz = e2[0] * e3[1] - e2[1] * e3[0];
      }
      if (cx * n[0] + cy * n[1] + cz * n[2] < 0) {
        [A, B, C, D] = [a, d, c, b];
        U = [U[0], U[3], U[2], U[1]];
      }
    }
    this.pos.push(...A, ...B, ...C, ...A, ...C, ...D);
    this.uv.push(...U[0], ...U[1], ...U[2], ...U[0], ...U[2], ...U[3]);
  }
  /** Both faces of a quad. */
  quad2(a: V3, b: V3, c: V3, d: V3, uvs: [number, number][] | null = null) {
    this.quad(a, b, c, d, uvs);
    this.quad(a, d, c, b, uvs ? [uvs[0], uvs[3], uvs[2], uvs[1]] : null);
  }
  /** Box centred at (x, y, z), w along tangent (tx, tz), d along normal (nx, nz). */
  box(x: number, y: number, z: number, w: number, h: number, d: number, nx: number, nz: number, uvScale = 0) {
    const tx = -nz, tz = nx;
    const P = (sw: number, sh: number, sd: number): V3 => [
      x + tx * sw * w * 0.5 + nx * sd * d * 0.5,
      y + sh * h * 0.5,
      z + tz * sw * w * 0.5 + nz * sd * d * 0.5,
    ];
    const uvw = (a: number, b: number): [number, number][] | null =>
      uvScale ? [[0, 0], [a * uvScale, 0], [a * uvScale, b * uvScale], [0, b * uvScale]] : null;
    this.quad(P(-1, -1, 1), P(1, -1, 1), P(1, 1, 1), P(-1, 1, 1), uvw(w, h), [nx, 0, nz]);
    this.quad(P(1, -1, -1), P(-1, -1, -1), P(-1, 1, -1), P(1, 1, -1), uvw(w, h), [-nx, 0, -nz]);
    this.quad(P(-1, -1, -1), P(-1, -1, 1), P(-1, 1, 1), P(-1, 1, -1), uvw(d, h), [-tx, 0, -tz]);
    this.quad(P(1, -1, 1), P(1, -1, -1), P(1, 1, -1), P(1, 1, 1), uvw(d, h), [tx, 0, tz]);
    this.quad(P(-1, 1, 1), P(1, 1, 1), P(1, 1, -1), P(-1, 1, -1), uvw(w, d), [0, 1, 0]);
    this.quad(P(-1, -1, -1), P(1, -1, -1), P(1, -1, 1), P(-1, -1, 1), uvw(w, d), [0, -1, 0]);
  }
  geometry(): THREE.BufferGeometry | null {
    if (!this.pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.computeVertexNormals();
    return g;
  }
}

export const buildWestHall: LandmarkBuilder = (ctx) => {
  const { geo, shared, yFoundation } = ctx;
  const P = ctx.b.polygon as Vec2[];
  const g = new THREE.Group();
  if (P.length !== 22) throw new Error('West Hall footprint changed; builder expects the 22-vertex OSM way');

  // Bar frame: u runs WNW -> ESE along the bar, v runs NE -> SW (toward the lawn side).
  const al = Math.hypot(0.81, 0.586);
  const ax = 0.81 / al, az = 0.586 / al;
  const bx = -az, bz = ax;
  const xz = (u: number, v: number): Vec2 => [u * ax + v * bx, u * az + v * bz];
  const uOf = (p: Vec2) => p[0] * ax + p[1] * az;
  const vOf = (p: Vec2) => p[0] * bx + p[1] * bz;

  // One ground-floor level, taken at the main entrance; the site falls ~2.4 m toward the south-east end.
  const yF = geo.getElevation(54.6, 24.6) + 0.15;
  const yBot = Math.min(yFoundation, yF - 3);
  const yTop4 = yF + GROUND_STOREY + 3 * FLOOR; // top of the 4th floor
  const yLow = yTop4 + 0.5; // low eave of each arc
  const RISE = 5.6; // arc rise to the high eave
  const yCore = yTop4 + 0.4;
  const yNorth = yTop4 + 2.3;

  // Wings along u (from the footprint): west wing u 32.6..55.5, SE wing u 63.5..87.3.
  const arc = (u0: number, u1: number) => (u: number) => {
    const L = u1 - u0;
    if (u <= u0) return yLow + ((RISE * Math.PI) / 2 / L) * (u - u0);
    if (u >= u1) return yLow + RISE;
    return yLow + RISE * Math.sin(((u - u0) / L) * (Math.PI / 2));
  };
  const W_U0 = 32.6, W_U1 = 55.5;
  const S_U0 = 63.5, S_U1 = 87.3;
  const westRoof = arc(W_U0, W_U1);
  const seRoof = arc(S_U0, S_U1);

  const onLine = (p: Vec2, a: Vec2, b: Vec2) => {
    const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz);
    const s = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / L;
    return s > -0.02 && s < L + 0.02 && Math.abs((p[0] - a[0]) * dz - (p[1] - a[1]) * dx) / L < 0.06;
  };
  // From the second floor up the lounge bulges out past the ground-floor wall; there is no wall behind it
  const bayS = WEST_BAY[0], bayE = WEST_BAY[WEST_BAY.length - 1];
  const behindBay = (p: Vec2) => onLine(p, P[2], P[3]) || onLine(p, P[3], bayS) || onLine(p, bayE, P[2]);

  const X = xz(W_U1, -24.6);
  const Y = xz(S_U0, -23.4);
  const volumes: { poly: Vec2[]; top: (u: number) => number; arc: boolean; style: (u: number, v: number, nU: number) => Style }[] = [
    {
      // West wing: maroon west end; glass bay faces the entry court at its high end
      poly: [P[4], P[5], P[6], P[7], P[8], X],
      top: westRoof,
      arc: true,
      style: (u) => (u < 34.2 ? 'maroon' : 'buff'),
    },
    {
      // South-east wing: maroon low end beside the entry, maroon stair tower near the lawn-side corner
      poly: [P[10], P[11], P[12], P[13], P[14], Y],
      top: seRoof,
      arc: true,
      style: (u, v) => (u < 65.6 || (u > 80.4 && u < 84.4 && v > -9)) ? 'maroon' : 'buff',
    },
    {
      // Entry core (ground storey glass lobby added separately)
      poly: [P[8], P[9], P[10], Y, X],
      top: () => yCore,
      arc: false,
      style: () => 'slate',
    },
    {
      // North wing, flat roof with deep overhang
      poly: [P[0], P[1], P[2], P[3], X, Y, P[14], P[15], P[16], P[17], P[18], P[19], P[20], P[21]],
      top: () => yNorth,
      arc: false,
      // The strip beside the round lounge bay is dark brick (walking-tour video)
      style: (u, v) => (onLine([u, v], [uOf(P[1]), vOf(P[1])], [uOf(P[2]), vOf(P[2])]) ? 'maroon' : 'buff'),
    },
  ];

  const walls = new MB();
  const bricks = { buff: new MB(), maroon: new MB(), slate: new MB() };
  const skin = new Skin(ctx);
  const panes: { at: Vec2; nx: number; nz: number; y: number }[] = [];
  const roof = new MB();
  const fascia = new MB();
  const glass = new MB();
  const silver = new MB();
  const doors = new MB();
  const concrete = new MB();

  const bandV = (key: BandKey, frac: number) => {
    const [r0, r1] = BAND[key];
    const f = Math.max(0, Math.min(1, frac));
    return 1 - (r1 - f * (r1 - r0)) / 1024;
  };
  const bandH = (key: BandKey) => (BAND[key][1] - BAND[key][0]) / PX;

  /** Wall rows for a style: [y0, y1, band, hasWindows-band]. */
  const rowsFor = (style: Style, topMax: number, windows: boolean): [number, number, BandKey][] => {
    const rows: [number, number, BandKey][] = [];
    const plainBase: BandKey = style === 'slate' ? 'slate' : 'maroonPlain';
    for (let y = yF; y > yBot; y -= 3) rows.push([Math.max(yBot, y - 3), y, plainBase]);
    if (style === 'slate') {
      for (let y = yF; y < topMax; y += 3) rows.push([y, y + 3, 'slate']);
      return rows;
    }
    rows.push([yF, yF + GROUND_STOREY, windows ? 'maroonWin' : 'maroonPlain']);
    let y = yF + GROUND_STOREY;
    for (let f = 0; f < 3; f++, y += FLOOR) {
      rows.push([y, y + FLOOR, style === 'maroon' ? 'maroonPlain' : windows ? 'buffWin' : 'buffPlain']);
    }
    for (; y < topMax; y += 3) rows.push([y, y + 3, style === 'maroon' ? 'maroonPlain' : 'buffPlain']);
    return rows;
  };

  const U_BREAKS = [34.2, 65.6, 80.4, 84.4];
  for (const vol of volumes) {
    const poly = ensureClockwiseXZ(vol.poly);
    const n = poly.length;
    for (let i = 0; i < n; i++) {
      const p = poly[i], q = poly[(i + 1) % n];
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (len < 0.05) continue;
      const nx = (q[1] - p[1]) / len, nz = -(q[0] - p[0]) / len;
      const up = uOf(p), uq = uOf(q);
      const ss = new Set<number>([0, len]);
      if (vol.arc) for (let s = 1.2; s < len; s += 1.2) ss.add(s);
      for (const ub of U_BREAKS) {
        if (Math.abs(uq - up) > 1e-6) {
          const s = ((ub - up) / (uq - up)) * len;
          if (s > 0.01 && s < len - 0.01) ss.add(s);
        }
      }
      for (const e of [bayS, bayE]) if (onLine(e, p, q)) ss.add(Math.hypot(e[0] - p[0], e[1] - p[1]));
      const S = [...ss].sort((a, b) => a - b);
      const windows = len >= 3;
      const nU = nx * ax + nz * az;
      if (windows) for (let s = (len / 2) % 4; s < len - 0.9; s += 4) {
        if (s < 0.9) continue;
        const at: Vec2 = [p[0] + ((q[0] - p[0]) * s) / len, p[1] + ((q[1] - p[1]) * s) / len];
        const style = vol.style(uOf(at), vOf(at), nU);
        if (style === 'slate') continue;
        for (let k = 0; k < 4; k++) {
          const y = yF + (k ? GROUND_STOREY + (k - 1) * FLOOR + 0.7 : 0.95);
          if (k && behindBay(at)) continue;
          if ((k === 0 || style === 'buff') && y + 2 < vol.top(uOf(at))) panes.push({ at, nx, nz, y });
        }
      }
      for (let k = 0; k < S.length - 1; k++) {
        const s0 = S[k], s1 = S[k + 1];
        const p0: Vec2 = [p[0] + (q[0] - p[0]) * (s0 / len), p[1] + (q[1] - p[1]) * (s0 / len)];
        const p1: Vec2 = [p[0] + (q[0] - p[0]) * (s1 / len), p[1] + (q[1] - p[1]) * (s1 / len)];
        const t0 = vol.top(uOf(p0)), t1 = vol.top(uOf(p1));
        const mid: Vec2 = [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2];
        const style = vol.style(uOf(mid), vOf(mid), nU);
        const u0 = windows ? (s0 - len / 2) / 4 + 0.5 : s0 / 4;
        const u1 = windows ? (s1 - len / 2) / 4 + 0.5 : s1 / 4;
        for (const [ya, yb, band] of rowsFor(style, Math.max(t0, t1), windows)) {
          if (ya > yF + 1 && ya < yTop4 - 0.1 && behindBay(mid)) continue;
          const a0 = Math.min(yb, t0), a1 = Math.min(yb, t1);
          if (a0 <= ya + 0.01 && a1 <= ya + 0.01) continue;
          const mb = bricks[band.startsWith('maroon') ? 'maroon' : band === 'slate' ? 'slate' : 'buff'];
          const h = bandH(band);
          const c0 = Math.max(ya, a0), c1 = Math.max(ya, a1);
          mb.quad(
            [p0[0], ya, p0[1]], [p1[0], ya, p1[1]], [p1[0], c1, p1[1]], [p0[0], c0, p0[1]],
            [[u0, bandV(band, 0)], [u1, bandV(band, 0)], [u1, bandV(band, (c1 - ya) / h)], [u0, bandV(band, (c0 - ya) / h)]],
            [nx, 0, nz]
          );
        }
      }
    }
  }

  // ---- Arc roofs: standing seams run down the slope (along u); thick grey fascia follows the arc ----
  const arcRoof = (u0: number, u1: number, vNE: number, vSW: number, f: (u: number) => number) => {
    const ohS = 0.9, ohL = 0.7, ohH = 1.7;
    const us: number[] = [u0 - ohL];
    for (let i = 0; i <= 18; i++) us.push(u0 + ((u1 - u0) * i) / 18);
    us.push(u1 + ohH);
    const vA = vNE - ohS, vB = vSW + ohS;
    let arcLen = 0;
    for (let i = 0; i < us.length - 1; i++) {
      const ua = us[i], ub = us[i + 1];
      const ya = f(ua) + 0.3, yb = f(ub) + 0.3;
      const seg = Math.hypot(ub - ua, yb - ya);
      const [xa0, za0] = xz(ua, vA), [xa1, za1] = xz(ua, vB), [xb0, zb0] = xz(ub, vA), [xb1, zb1] = xz(ub, vB);
      roof.quad(
        [xa0, ya, za0], [xa1, ya, za1], [xb1, yb, zb1], [xb0, yb, zb0],
        [[vA / 4, arcLen / 4], [vB / 4, arcLen / 4], [vB / 4, (arcLen + seg) / 4], [vA / 4, (arcLen + seg) / 4]],
        [0, 1, 0]
      );
      arcLen += seg;
      // Side fascias (both faces so the inner face reads under the eave)
      for (const v of [vA, vB]) {
        const [x0, z0] = xz(ua, v), [x1, z1] = xz(ub, v);
        fascia.quad2([x0, ya - FASCIA, z0], [x1, yb - FASCIA, z1], [x1, yb + 0.06, z1], [x0, ya + 0.06, z0]);
      }
    }
    // End fascias
    for (const u of [us[0], us[us.length - 1]]) {
      const y = f(u) + 0.3;
      const [x0, z0] = xz(u, vA), [x1, z1] = xz(u, vB);
      fascia.quad2([x0, y - FASCIA, z0], [x1, y - FASCIA, z1], [x1, y + 0.06, z1], [x0, y + 0.06, z0]);
    }
  };
  arcRoof(W_U0, W_U1, -24.7, -7.9, westRoof);
  arcRoof(S_U0, S_U1, -23.5, -7.1, seRoof);

  // ---- Flat roofs (core, north wing, slate entry block): thin cantilevered slab with a charcoal edge ----
  const flatRoof = (polyIn: Vec2[], y: number, oh: number, edgeH: number) => {
    const poly = offsetPolygonOutward(ensureClockwiseXZ(polyIn), oh);
    const slab = createPolygonSlab(poly, y, 0.12).toNonIndexed();
    const pos = slab.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      roof.pos.push(pos.getX(i), pos.getY(i), pos.getZ(i));
      roof.uv.push(pos.getX(i) / 6, pos.getZ(i) / 6);
    }
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i], q = poly[(i + 1) % poly.length];
      fascia.quad2([p[0], y - edgeH, p[1]], [q[0], y - edgeH, q[1]], [q[0], y + 0.18, q[1]], [p[0], y + 0.18, p[1]]);
    }
  };
  flatRoof(volumes[2].poly, yCore, 0.5, 0.45);
  flatRoof(volumes[3].poly, yNorth, 1.5, 0.55);

  // ---- Main entrance (south-west recess): slate block over a recessed glass lobby ----
  const EU0 = 56.6, EU1 = 62.6, EV_FRONT = -9.4, EV_BACK = -14.5;
  const yBlockBot = yF + GROUND_STOREY - 0.1;
  const yBlockTop = yCore + 0.3;
  {
    const c = [xz(EU0, EV_FRONT), xz(EU1, EV_FRONT), xz(EU1, EV_BACK), xz(EU0, EV_BACK)];
    const cu = (c0: Vec2, c1: Vec2, nn: V3, len: number) => {
      for (let y = yBlockBot; y < yBlockTop - 0.01; y += 3) {
        const y1 = Math.min(yBlockTop, y + 3);
        bricks.slate.quad([c0[0], y, c0[1]], [c1[0], y, c1[1]], [c1[0], y1, c1[1]], [c0[0], y1, c0[1]],
          [[0, bandV('slate', 0)], [len / 4, bandV('slate', 0)], [len / 4, bandV('slate', (y1 - y) / 3)], [0, bandV('slate', (y1 - y) / 3)]], nn);
      }
    };
    cu(c[0], c[1], [bx, 0, bz], EU1 - EU0);
    cu(c[1], c[2], [ax, 0, az], EV_FRONT - EV_BACK);
    cu(c[3], c[0], [-ax, 0, -az], EV_FRONT - EV_BACK);
    // Off-white soffit under the projecting block (the canopy)
    const soffitMat = new THREE.MeshStandardMaterial({ color: '#ece9e2', roughness: 0.72, side: THREE.DoubleSide });
    const soffitGeo = new THREE.BufferGeometry();
    soffitGeo.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(
        [
          c[0][0], yBlockBot, c[0][1],
          c[1][0], yBlockBot, c[1][1],
          c[2][0], yBlockBot, c[2][1],
          c[0][0], yBlockBot, c[0][1],
          c[2][0], yBlockBot, c[2][1],
          c[3][0], yBlockBot, c[3][1],
        ],
        3
      )
    );
    soffitGeo.computeVertexNormals();
    g.add(new THREE.Mesh(soffitGeo, soffitMat));
    flatRoof(c, yBlockTop, 0.15, 0.3);
    // Three-storey glass wall on the block front, silver frame
    const gu0 = EU0 + 0.8, gu1 = EU1 - 0.8, gy0 = yBlockBot + 1.1, gy1 = yBlockTop - 0.7;
    const off = 0.05;
    const g0 = xz(gu0, EV_FRONT + off), g1 = xz(gu1, EV_FRONT + off);
    glass.quad([g0[0], gy0, g0[1]], [g1[0], gy0, g1[1]], [g1[0], gy1, g1[1]], [g0[0], gy1, g0[1]],
      [[0, 0], [(gu1 - gu0) / 3.6, 0], [(gu1 - gu0) / 3.6, (gy1 - gy0) / 6.2], [0, (gy1 - gy0) / 6.2]], [bx, 0, bz]);
    for (let y = gy0; y <= gy1 + 0.01; y += (gy1 - gy0) / 3) {
      const m = xz((gu0 + gu1) / 2, EV_FRONT + 0.1);
      silver.box(m[0], y, m[1], gu1 - gu0 + 0.2, 0.18, 0.12, bx, bz);
    }
    for (const u of [gu0, gu1]) {
      const m = xz(u, EV_FRONT + 0.1);
      silver.box(m[0], (gy0 + gy1) / 2, m[1], 0.14, gy1 - gy0, 0.12, bx, bz);
    }
    // Recessed lobby storefront on the core face (vertices 8-9-10)
    const lob = [P[8], P[9], P[10]];
    for (let i = 0; i < 2; i++) {
      const p = lob[i], q = lob[i + 1];
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const nx = (q[1] - p[1]) / len, nz = -(q[0] - p[0]) / len;
      const sgn = nx * bx + nz * bz >= 0 ? 1 : -1;
      const ox = nx * sgn * 0.04, oz = nz * sgn * 0.04;
      glass.quad([p[0] + ox, yF, p[1] + oz], [q[0] + ox, yF, q[1] + oz], [q[0] + ox, yBlockBot, q[1] + oz], [p[0] + ox, yBlockBot, p[1] + oz],
        [[0, 0], [len / 3.6, 0], [len / 3.6, 0.55], [0, 0.55]], [nx * sgn, 0, nz * sgn]);
    }
    // Double glass doors, centred under the letters
    const tm = ((EU0 + EU1) / 2 - uOf(P[9])) / (uOf(P[10]) - uOf(P[9]));
    const dm: Vec2 = [P[9][0] + (P[10][0] - P[9][0]) * tm + bx * 0.1, P[9][1] + (P[10][1] - P[9][1]) * tm + bz * 0.1];
    doors.box(dm[0], yF + 1.15, dm[1], 2.0, 2.3, 0.08, bx, bz);
    silver.box(dm[0], yF + 2.38, dm[1], 2.3, 0.14, 0.12, bx, bz);
    // Raised dark-brick front entrance patio + steps + black vertical-picket guardrail w/ 3.2 m center opening
    const patW = 9.4, patD = 5.6;
    const ap = xz((EU0 + EU1) / 2, EV_FRONT + 0.35);
    const patMat = new THREE.MeshStandardMaterial({ color: '#c0a880', roughness: 0.9 }); // tan pavers in Street View
    const patio = new THREE.Mesh(new THREE.BoxGeometry(patW, 0.55, patD), patMat);
    patio.position.set(ap[0], yF - 0.16, ap[1]);
    patio.rotation.y = Math.atan2(bx, bz);
    patio.castShadow = true;
    patio.receiveShadow = true;
    g.add(patio);
    geo.addLanding(xz((EU0 + EU1) / 2, EV_FRONT + 0.35 - patD / 2), bx, bz, patW, patD, 0, yF + 0.115);
    const stepPos = xz((EU0 + EU1) / 2, EV_FRONT + patD / 2 + 0.55);
    concrete.box(stepPos[0], yF - 0.25, stepPos[1], 3.4, 0.32, 0.55, bx, bz, 1);
    // Black vertical-picket guardrail leaving a 3.2 m center entrance opening
    const railMat = new THREE.MeshStandardMaterial({ color: '#22262b', roughness: 0.45, metalness: 0.65 });
    const uMid = (EU0 + EU1) / 2;
    const frontV = EV_FRONT + patD / 2 + 0.15;
    for (const [u0, u1] of [
      [uMid - patW / 2 + 0.15, uMid - 1.6],
      [uMid + 1.6, uMid + patW / 2 - 0.15],
    ] as const) {
      const m = xz((u0 + u1) / 2, frontV);
      const len = u1 - u0;
      const topBar = new THREE.Mesh(new THREE.BoxGeometry(len, 0.055, 0.055), railMat);
      topBar.position.set(m[0], yF + 1.02, m[1]);
      topBar.rotation.y = Math.atan2(bx, bz);
      g.add(topBar);
      const nP = Math.max(2, Math.round(len / 0.22));
      for (let i = 0; i <= nP; i++) {
        const up = xz(u0 + (len * i) / nP, frontV);
        const pk = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.92, 0.03), railMat);
        pk.position.set(up[0], yF + 0.56, up[1]);
        g.add(pk);
      }
      geo.addSegmentCollider(xz(u0, frontV), xz(u1, frontV), 0.18, 1.05, 'WHPatioRail');
    }
    // Stainless "WEST HALL" letters on the slate canopy edge
    const lm = xz((EU0 + EU1) / 2, EV_FRONT + 0.06);
    const lw = 5.2, lh = 0.66;
    const lmat = new THREE.MeshStandardMaterial({ map: createLettersTexture(), transparent: true, alphaTest: 0.4, metalness: 0.3, roughness: 0.35, emissive: new THREE.Color('#2a2c2e') });
    const letters = new THREE.Mesh(new THREE.PlaneGeometry(lw, lh), lmat);
    letters.position.set(lm[0], yBlockBot + 0.5, lm[1]);
    letters.rotation.y = Math.atan2(bx, bz);
    g.add(letters);
  }

  // ---- Tapered slate chimney rising out of the core behind the entry block ----
  {
    const cu = 59.6, cv = -19.5;
    const y0 = yCore - 0.2, y1 = yLow + RISE + 0.8;
    const h0 = 1.4, h1 = 0.8;
    const corners = (h: number, y: number): V3[] =>
      ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([su, sv]) => {
        const [x, z] = xz(cu + su * h, cv + sv * h * 0.8);
        return [x, y, z];
      });
    const lo = corners(h0, y0), hi = corners(h1, y1);
    const [cx, cz] = xz(cu, cv);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      const mx = (lo[i][0] + lo[j][0]) / 2 - cx, mz = (lo[i][2] + lo[j][2]) / 2 - cz;
      bricks.slate.quad(lo[i], lo[j], hi[j], hi[i],
        [[0, bandV('slate', 0)], [0.7, bandV('slate', 0)], [0.6, bandV('slate', 1)], [0.1, bandV('slate', 1)]], [mx, 0, mz]);
    }
    fascia.quad(hi[0], hi[1], hi[2], hi[3], null, [0, 1, 0]);
  }

  // ---- The round lounge bay over the Campus Center side door: zinc, with three curved bands of glass ----
  {
    const y0 = yF + GROUND_STOREY - 0.28, yCap = yTop4 + 1;
    let acc = 0;
    WEST_BAY.slice(1).forEach((b, i) => {
      const a = WEST_BAY[i], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const n: V3 = [(b[1] - a[1]) / len, 0, -(b[0] - a[0]) / len];
      if (n[0] * (a[0] - P[3][0]) + n[2] * (a[1] - P[3][1]) < 0) { n[0] *= -1; n[2] *= -1; }
      const zinc = (ya: number, yb: number) =>
        bricks.slate.quad([a[0], ya, a[1]], [b[0], ya, b[1]], [b[0], yb, b[1]], [a[0], yb, a[1]], [[0, 0], [1, 0], [1, 1], [0, 1]], n);
      if (i >= WEST_BAY.length - 4) zinc(y0, yCap);
      else {
        zinc(y0, y0 + 0.3);
        for (let f = 0; f < 3; f++) {
          const g0 = yF + GROUND_STOREY + f * FLOOR + 0.02, g1 = g0 + FLOOR - 0.55;
          glass.quad([a[0], g0, a[1]], [b[0], g0, b[1]], [b[0], g1, b[1]], [a[0], g1, a[1]],
            [[acc / 3.6, 0.02], [(acc + len) / 3.6, 0.02], [(acc + len) / 3.6, 0.42], [acc / 3.6, 0.42]], n);
          silver.quad([a[0], g1, a[1]], [b[0], g1, b[1]], [b[0], g0 + FLOOR, b[1]], [a[0], g0 + FLOOR, a[1]], null, n);
          const m: Vec2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
          for (const y of [g0 + 0.03, g0 + 0.68, g1]) silver.box(m[0], y, m[1], len, 0.06, 0.08, n[0], n[2]);
          silver.box(a[0], (g0 + g1) / 2, a[1], 0.06, g1 - g0, 0.09, n[0], n[2]);
        }
        zinc(yF + GROUND_STOREY + 3 * FLOOR, yCap);
      }
      fascia.quad2([a[0], yCap - 0.12, a[1]], [b[0], yCap - 0.12, b[1]], [b[0], yCap + 0.08, b[1]], [a[0], yCap + 0.08, a[1]]);
      // Its roof and the soffit over the door
      fascia.quad2([P[3][0], yCap, P[3][1]], [a[0], yCap, a[1]], [b[0], yCap, b[1]], [b[0], yCap, b[1]]);
      silver.quad([P[3][0], y0, P[3][1]], [a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y0, b[1]], null, [0, -1, 0]);
      acc += len;
    });
    for (const y of [yCap]) fascia.quad2([P[3][0], y, P[3][1]], [bayE[0], y, bayE[1]], [P[2][0], y, P[2][1]], [P[2][0], y, P[2][1]]);
    silver.quad([P[3][0], y0, P[3][1]], [bayE[0], y0, bayE[1]], [P[2][0], y0, P[2][1]], [P[2][0], y0, P[2][1]], null, [0, -1, 0]);
  }

  // ---- Full-height glass bay towers (lounges) with silver floor bands ----
  const bay = (pc: Vec2, nx: number, nz: number, w: number, d: number, y0: number) => {
    const tx = -nz, tz = nx;
    const ch = Math.min(0.6, d * 0.6);
    const plan: [number, number][] = [[-w / 2, 0], [-w / 2, d - ch], [-w / 2 + ch, d], [w / 2 - ch, d], [w / 2, d - ch], [w / 2, 0]];
    const at = (s: number, e: number, grow = 0): Vec2 => [pc[0] + tx * s * (1 + grow / w) + nx * (e + grow), pc[1] + tz * s * (1 + grow / w) + nz * (e + grow)];
    const y1 = yTop4 - 0.1;
    let acc = 0;
    for (let i = 0; i < plan.length - 1; i++) {
      const a = at(...plan[i]), b = at(...plan[i + 1]);
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const fn: V3 = [(b[1] - a[1]) * 1, 0, -(b[0] - a[0])];
      const mid = [(a[0] + b[0]) / 2 - pc[0], (a[1] + b[1]) / 2 - pc[1]];
      if (fn[0] * mid[0] + fn[2] * mid[1] < 0) { fn[0] *= -1; fn[2] *= -1; }
      glass.quad([a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]],
        [[acc / 3.6, (y0 - yF) / 6.2], [(acc + len) / 3.6, (y0 - yF) / 6.2], [(acc + len) / 3.6, (y1 - yF) / 6.2], [acc / 3.6, (y1 - yF) / 6.2]], fn);
      acc += len;
      // Floor bands + corner mullions
      const ys = [yF + GROUND_STOREY, yF + GROUND_STOREY + FLOOR, yF + GROUND_STOREY + 2 * FLOOR];
      if (y0 < yF + 0.5) ys.unshift(yF + 0.05);
      const a2 = at(plan[i][0], plan[i][1], 0.05), b2 = at(plan[i + 1][0], plan[i + 1][1], 0.05);
      for (const y of ys) {
        silver.quad([a2[0], y - 0.17, a2[1]], [b2[0], y - 0.17, b2[1]], [b2[0], y + 0.17, b2[1]], [a2[0], y + 0.17, a2[1]], null, fn);
      }
      if (i > 0) silver.box(a2[0], (y0 + y1) / 2, a2[1], 0.12, y1 - y0, 0.12, nx, nz);
    }
    // Charcoal cap
    const cp = at(0, d / 2);
    fascia.box(cp[0], y1 + 0.2, cp[1], w + 0.3, 0.45, d + 0.3, nx, nz);
  };
  const onEdge = (i: number, j: number, t: number): [Vec2, number, number] => {
    const p = P[i], q = P[j];
    const pc: Vec2 = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    let nx = (q[1] - p[1]) / len, nz = -(q[0] - p[0]) / len;
    // Flip toward the outside of the footprint
    const tx = pc[0] + nx * 0.5, tz = pc[1] + nz * 0.5;
    if (geoInside(tx, tz)) { nx = -nx; nz = -nz; }
    return [pc, nx, nz];
  };
  const geoInside = (x: number, z: number) => {
    let c = false;
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
      const [xi, zi] = P[i], [xj, zj] = P[j];
      if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
    }
    return c;
  };
  const bays: [number, number, number, number, number][] = [
    [6, 7, 0.915, 3.6, 1.1], // west wing, lawn face: at the corner beside the entry (walking-tour video)
    [7, 8, 0.47, 3.6, 0.35], // west wing high end, facing the entry court
    [11, 12, 0.645, 3.6, 1.1], // SE wing, lawn face: against the dark stair tower (walking-tour video)
    [10, 11, 0.62, 2.6, 0.8], // SE wing low end beside the entry
    [12, 13, 0.24, 3.6, 1.1], // SE end, lawn-side corner
    [21, 0, 0.5, 3.6, 1.1], // north wing end
    [3, 4, 0.86, 3.6, 1.0], // west wing, Campus Center face: near its far corner (walking-tour video)
  ];
  const blocked: [Vec2, number][] = [];
  for (const [i, j, t, w, d] of bays) {
    const [pc, nx, nz] = onEdge(i, j, t);
    blocked.push([pc, w / 2 + 0.75]);
    const gnd = geo.getElevation(pc[0] + nx * d, pc[1] + nz * d);
    bay(pc, nx, nz, w, d, Math.max(yF, Math.min(yF + GROUND_STOREY, gnd + 0.1)));
  }

  const doorsAt: [Vec2, number][] = [];
  // ---- Secondary entrances: door, silver frame, small charcoal canopy, steps where the ground falls ----
  const entrance = (i: number, j: number, t: number, opts: { canopy?: boolean; w?: number } = {}) => {
    const [pc, nx, nz] = onEdge(i, j, t);
    const w = opts.w ?? 1.9;
    doorsAt.push([pc, w / 2 + 0.8]);
    const gnd = geo.getElevation(pc[0] + nx * 2.5, pc[1] + nz * 2.5);
    // A drop of more than ~1.3 m means a lower-level door at grade (the hall steps down the slope)
    const sill = gnd < yF - 1.3 ? gnd + 0.12 : Math.max(yF, gnd + 0.05);
    const px = pc[0] + nx * 0.06, pz = pc[1] + nz * 0.06;
    doors.box(px, sill + 1.15, pz, w, 2.3, 0.08, nx, nz);
    silver.box(px, sill + 2.36, pz, w + 0.3, 0.12, 0.14, nx, nz);
    silver.box(px - nz * (w / 2 + 0.08), sill + 1.2, pz + nx * (w / 2 + 0.08), 0.1, 2.4, 0.14, nx, nz);
    silver.box(px + nz * (w / 2 + 0.08), sill + 1.2, pz - nx * (w / 2 + 0.08), 0.1, 2.4, 0.14, nx, nz);
    if (opts.canopy !== false) {
      fascia.box(pc[0] + nx * 0.9, sill + 2.95, pc[1] + nz * 0.9, w + 1.4, 0.22, 1.8, nx, nz);
    }
    // Landing
    concrete.box(pc[0] + nx * 0.9, sill - 0.25, pc[1] + nz * 0.9, w + 1.2, 0.5, 1.8, nx, nz, 1);
    const drop = sill - gnd;
    geo.addLanding(pc, nx, nz, w + 1.2, 1.8, drop > 0.12 ? Math.ceil(drop / 0.17) * 0.32 : 0, sill, drop > 0.12 ? gnd : sill);
    if (drop > 0.12) {
      const k = Math.ceil(drop / 0.17);
      const r = drop / k;
      for (let s = 1; s <= k; s++) {
        const e = 1.8 + (s - 0.5) * 0.32;
        const top = sill - s * r;
        concrete.box(pc[0] + nx * e, (top + gnd - 0.4) / 2, pc[1] + nz * e, w + 1.2, top - gnd + 0.4, 0.32, nx, nz, 1);
      }
    }
  };
  entrance(2, 3, 0.4); // Campus Center / O side, in the inside corner of the V (path from the Campus Center)
  entrance(4, 5, 0.55, { canopy: false }); // west end stair exit (path and steps to the north-west)
  entrance(12, 13, 0.62); // south-east end, toward East Hall (steps down to the path)
  entrance(11, 12, 0.86, { canopy: false }); // lawn-side door at the foot of the maroon stair tower
  entrance(16, 17, 0.5); // north-east court
  entrance(21, 0, 0.2, { canopy: false }); // north end stair exit

  // The room windows, wherever a bay or a door does not take the place
  for (const w of panes) {
    if (geoInside(w.at[0] + w.nx * 0.5, w.at[1] + w.nz * 0.5)) continue;
    const near = ([c, r]: [Vec2, number]) => Math.hypot(c[0] - w.at[0], c[1] - w.at[1]) < r;
    if (blocked.some(near) || (w.y < yF + 1 && doorsAt.some(near))) continue;
    skin.window({ p: [w.at[0] + w.nz, w.at[1] - w.nx], q: [w.at[0] - w.nz, w.at[1] + w.nx], nx: w.nx, nz: w.nz }, 1, w.y, DORM_WINDOW);
  }

  // ---- Small roof flues (silver) on the north wing ----
  for (const [u, v] of [[60, -36], [62.5, -45], [58, -52]] as const) {
    const [x, z] = xz(u, v);
    silver.box(x, yNorth + 0.8, z, 0.35, 1.4, 0.35, ax, az);
  }

  // ---- Meshes ----
  const wallMat = ctx.wallMat(createWestHallAtlas(), 0.85, 1.3);
  // Where the floors are, for the rooms behind the glass
  // The glass on the slate entry block stands 5 m in front of the building's own wall
  g.userData.glassDepth = 5.6;
  g.userData.inside = { floors: [0, 1, 2, 3].map((k) => yF + (k ? GROUND_STOREY + (k - 1) * FLOOR : 0) + 0.03), top: yTop4 + 0.3, outline: P, high: { from: 1, outline: [P[0], P[1], ...[...WEST_BAY].reverse(), ...P.slice(4)] } };
  const roofMat = ctx.roofMat('#a09a90', 0.6, 0.15, createSeamTexture());
  const add = (mb: MB, mat: THREE.Material, cast = true) => {
    const geom = mb.geometry();
    if (!geom) return;
    const m = new THREE.Mesh(geom, mat);
    m.castShadow = cast;
    m.receiveShadow = true;
    g.add(m);
  };
  add(walls, wallMat);
  for (const [mb, mat] of [[bricks.buff, brickMaterial('buff')], [bricks.maroon, brickMaterial('red')], [bricks.slate, zincMaterial()]] as const) {
    const geom = mb.geometry();
    if (geom) skin.add(mat, metreUVs(geom));
  }
  skin.build(g);
  add(roof, roofMat);
  add(fascia, shared.fascia);
  add(glass, shared.glass);
  add(silver, shared.silver, false);
  add(doors, shared.door, false);
  add(concrete, shared.plinth, false);
  return g;
};
