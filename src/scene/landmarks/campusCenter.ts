import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Vec2 } from '../../types';
import { mulberry32 } from '../geo';
import { createOlinBuffFacade, type FacadeTextureSet } from '../textures';
import type { LandmarkBuilder } from './types';
import { createPolygonSlab, ensureClockwiseXZ, offsetPolygonOutward, orientedBox, type EdgeInfo } from './util';

/**
 * Campus Center (OSM way 42527177), Perry Dean Rogers 2003, 77,000 sf over 3 levels.
 * - O side (concave west curve): very tall square buff piers carry a huge thin flat charcoal overhang over a deep
 *   porch; behind it a storefront at O level, a dark floor band, then the dining hall's glass box in dark frames,
 *   with dark slate panels up to the soffit (Perry Dean photo 01). Entrances: centre and south end of the porch.
 * - Dorm side (south-east, toward West Hall): ground floor (mailroom, C-store) storefront and entrance with a
 *   slate-faced canopy and steps; a projecting glass bay framed in slate panels with light-grey mullions (photo 02).
 * - East notch door, south-east courtyard door with the big window into the central physical plant.
 * - North-east face: loading dock (two overhead doors, apron, canopy) and a service door.
 * - North-west prow (by the path to the Academic Center) and south face: side doors with small canopies.
 * Roof: flat deck, charcoal eave, mechanical penthouse and twin plant flues over the north-east (plant) wing.
 */

// ---------- small canvas textures (kept local; textures.ts is shared) ----------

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

function pane(ctx: CanvasRenderingContext2D, ectx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, lit: number, rng: () => number) {
  const g = ctx.createLinearGradient(x, y, x, y + h);
  g.addColorStop(0, '#a9c1d1');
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
  if (rng() < lit) {
    ectx.fillStyle = rng() < 0.6 ? '#ffe2b0' : '#ffd08a';
    ectx.fillRect(x + 1, y + 1, w - 2, h - 2);
  }
}

/** Curtain wall in dark charcoal frames. One tile = 12 m x 5.5 m (4 x 2 panes, a transom in each). */
function darkCurtainWall(): FacadeTextureSet {
  const w = 512;
  const h = 256;
  const rng = mulberry32(177);
  const { a, ctx, e, ectx } = canvasPair(w, h);
  ctx.fillStyle = '#4f565c';
  ctx.fillRect(0, 0, w, h);
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 4; c++) {
      const x = c * 128 + 5;
      const y = r * 128 + 5;
      pane(ctx, ectx, x, y, 118, 118, 0.85, rng);
      // thin transom bar at a third
      ctx.fillStyle = '#5a6268';
      ctx.fillRect(x, y + 38, 118, 4);
    }
  }
  return { map: tex(a), emissiveMap: tex(e) };
}

/** Dark slate-grey stone panels in a running bond. One tile = 4.8 m square. */
function slatePanels(): THREE.CanvasTexture {
  const s = 256;
  const rng = mulberry32(61);
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#4a5058';
  ctx.fillRect(0, 0, s, s);
  const pw = 64; // 1.2 m
  const ph = 32; // 0.6 m
  for (let r = 0; r < s / ph; r++) {
    const off = (r % 2) * (pw / 2);
    for (let k = -1; k <= s / pw; k++) {
      const v = Math.round((rng() - 0.5) * 22);
      const base = [0x5f + v, 0x66 + v, 0x70 + v];
      ctx.fillStyle = `rgb(${base[0]},${base[1]},${base[2]})`;
      ctx.fillRect(k * pw + off + 1.5, r * ph + 1.5, pw - 3, ph - 3);
    }
  }
  return tex(c);
}

/** The big window into the central physical plant: lit room, boilers and coloured pipe runs. One tile = whole window. */
function plantWindow(): FacadeTextureSet {
  const w = 256;
  const h = 192;
  const { a, ctx, e, ectx } = canvasPair(w, h);
  ctx.fillStyle = '#7d8a94';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#9aa5ad';
  ctx.fillRect(0, 150, w, 42);
  // boilers
  for (const [x, col] of [[20, '#c9ced2'], [100, '#c9ced2'], [178, '#b8432f']] as [number, string][]) {
    ctx.fillStyle = col;
    ctx.fillRect(x, 70, 62, 85);
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.fillRect(x + 48, 70, 14, 85);
  }
  // pipe runs
  const pipes: [number, string][] = [[18, '#2f7fc0'], [32, '#3d9a4a'], [46, '#e2b631'], [58, '#c9ced2']];
  for (const [y, col] of pipes) {
    ctx.fillStyle = col;
    ctx.fillRect(0, y, w, 7);
  }
  for (const x of [50, 130, 210]) {
    ctx.fillStyle = '#2f7fc0';
    ctx.fillRect(x, 18, 7, 55);
  }
  ectx.fillStyle = '#6b6457';
  ectx.fillRect(0, 0, w, h);
  // dark mullions
  ctx.fillStyle = '#3f464c';
  ectx.fillStyle = '#000';
  for (let x = 0; x <= w; x += 64) {
    ctx.fillRect(Math.min(x, w - 5), 0, 5, h);
    ectx.fillRect(Math.min(x, w - 5), 0, 5, h);
  }
  for (const y of [0, 94, h - 5]) {
    ctx.fillRect(0, y, w, 5);
    ectx.fillRect(0, y, w, 5);
  }
  return { map: tex(a), emissiveMap: tex(e) };
}

/** Plain buff brick for the tall piers (no windows). One tile = 1.5 m; repeat set for a ~15 m pier. */
function pierBrick(): THREE.CanvasTexture {
  const s = 128;
  const rng = mulberry32(93);
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#c9b996';
  ctx.fillRect(0, 0, s, s);
  const bh = 8;
  const bw = 32;
  for (let r = 0; r < s / bh; r++) {
    const off = (r % 2) * (bw / 2);
    for (let k = -1; k <= s / bw; k++) {
      const v = Math.round((rng() - 0.5) * 16);
      ctx.fillStyle = `rgb(${0xd9 + v},${0xc9 + v},${0xa8 + v})`;
      ctx.fillRect(k * bw + off + 1, r * bh + 1, bw - 1.5, bh - 1.5);
    }
  }
  const t = tex(c);
  t.repeat.set(1, 10);
  return t;
}

// ---------- geometry accumulator: one merged mesh per material ----------

class Acc {
  private pos: number[] = [];
  private nor: number[] = [];
  private uv: number[] = [];
  private parts: THREE.BufferGeometry[] = [];

  /** Vertical quad from p to q (outward normal n), pushed out by `off`, from y0 to y1. UV in tiles. */
  wall(p: Vec2, q: Vec2, nx: number, nz: number, off: number, y0: number, y1: number, tw = 1, th = 1, u0 = 0, vBase = 0) {
    if (y1 - y0 < 0.01) return;
    const x0 = p[0] + nx * off;
    const z0 = p[1] + nz * off;
    const x1 = q[0] + nx * off;
    const z1 = q[1] + nz * off;
    const len = Math.hypot(x1 - x0, z1 - z0);
    const ua = u0 / tw;
    const ub = (u0 + len) / tw;
    const va = (y0 - vBase) / th;
    const vb = (y1 - vBase) / th;
    this.pos.push(x0, y0, z0, x1, y1, z1, x1, y0, z1, x0, y0, z0, x0, y1, z0, x1, y1, z1);
    for (let i = 0; i < 6; i++) this.nor.push(nx, 0, nz);
    this.uv.push(ua, va, ub, vb, ub, va, ua, va, ua, vb, ub, vb);
  }

  add(g: THREE.BufferGeometry) {
    const n = g.index ? g.toNonIndexed() : g;
    if (!n.getAttribute('uv')) {
      const c = n.getAttribute('position').count;
      n.setAttribute('uv', new THREE.Float32BufferAttribute(new Array(c * 2).fill(0), 2));
    }
    if (!n.getAttribute('normal')) n.computeVertexNormals();
    for (const k of Object.keys(n.attributes)) if (!['position', 'normal', 'uv'].includes(k)) n.deleteAttribute(k);
    this.parts.push(n);
  }

  box(w: number, h: number, d: number, x: number, y: number, z: number, nx: number, nz: number) {
    this.add(orientedBox(w, h, d, x, y, z, nx, nz));
  }

  mesh(mat: THREE.Material, cast = true): THREE.Mesh | null {
    const all = [...this.parts];
    if (this.pos.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
      all.push(g);
    }
    if (!all.length) return null;
    const merged = mergeGeometries(all, false);
    if (!merged) return null;
    const m = new THREE.Mesh(merged, mat);
    m.castShadow = cast;
    m.receiveShadow = true;
    return m;
  }
}

// ---------- the builder ----------

/** Midpoints of the OSM footprint edges this builder dresses (local metres; edges matched by nearest midpoint). */
const REF = {
  oFace: [[8.2, -52.2], [10.4, -44.4], [9.6, -35.1], [6.7, -26.2], [2.6, -18.7]] as Vec2[],
  prowSW: [2.7, -58.7] as Vec2,
  prowN: [9.0, -71.2] as Vec2,
  south: [11.8, -2.3] as Vec2,
  dorm: [28.7, -7.7] as Vec2,
  eastNotch: [32.9, -28.0] as Vec2,
  courtyard: [42.0, -60.4] as Vec2,
  loading: [40.2, -76.6] as Vec2,
  north: [23.6, -78.8] as Vec2,
};

export const buildCampusCenter: LandmarkBuilder = (ctx) => {
  const { poly, edges, shared, yFoundation, geo } = ctx;
  const g = new THREE.Group();

  const nearest = (pt: Vec2): number => {
    let best = 0;
    let bd = Infinity;
    edges.forEach((e, i) => {
      const d = Math.hypot(e.mx - pt[0], e.mz - pt[1]);
      if (d < bd) {
        bd = d;
        best = i;
      }
    });
    return best;
  };
  const along = (e: EdgeInfo, t: number): Vec2 => [e.p[0] + (e.q[0] - e.p[0]) * t, e.p[1] + (e.q[1] - e.p[1]) * t];
  const groundOut = (e: EdgeInfo, t: number, d = 1.5): number => {
    const [x, z] = along(e, t);
    return geo.getElevation(x + e.nx * d, z + e.nz * d);
  };

  // O-face edges, in footprint order
  const oIdx = REF.oFace.map(nearest).sort((a, b) => a - b);
  // handle wrap-around (indices must be contiguous in the ring)
  for (let k = 0; k < oIdx.length && oIdx[oIdx.length - 1] - oIdx[0] > oIdx.length; k++) oIdx.push(oIdx.shift()!);
  const oSet = new Set(oIdx);
  const oEdges = oIdx.map((i) => edges[i]);

  // Levels: the main (dining) floor sits at O level; the ground floor opens toward the dorms below it.
  let gSum = 0;
  let gMin = Infinity;
  for (const e of oEdges) for (const t of [0.2, 0.5, 0.8]) {
    const y = groundOut(e, t, 3);
    gSum += y;
    gMin = Math.min(gMin, y);
  }
  const yMain = gSum / (oEdges.length * 3) + 0.1;
  const yTop = yMain + 13.4; // dining double height + upper floor; piers read about 3 storeys
  const minGround = ctx.minGround;

  // Materials
  const buffMat = ctx.wallMat(createOlinBuffFacade(41, 'ribbon'), 0.78, 1.4);
  const glassMat = ctx.wallMat(darkCurtainWall(), 0.14, 1.8);
  const slateMap = slatePanels();
  const slateMat = new THREE.MeshStandardMaterial({ map: slateMap, roughness: 0.7, metalness: 0.08 });
  const plantMat = ctx.wallMat(plantWindow(), 0.2, 1.4);
  const roofDeck = ctx.roofMat('#9aa1a6', 0.6, 0.3);

  const A = {
    buff: new Acc(),
    glass: new Acc(),
    slate: new Acc(),
    plant: new Acc(),
    fascia: new Acc(),
    pier: new Acc(),
    silver: new Acc(),
    door: new Acc(),
    pave: new Acc(),
    roof: new Acc(),
  };

  // ---- foundation and buff walls on every non-O edge ----
  A.pave.add(createPolygonSlab(poly, yFoundation, minGround - yFoundation + 0.2));
  let uCursor = 0;
  edges.forEach((e, i) => {
    if (oSet.has(i)) return;
    const yb = Math.min(geo.getElevation(e.p[0], e.p[1]), geo.getElevation(e.q[0], e.q[1])) - 0.4;
    A.buff.wall(e.p, e.q, e.nx, e.nz, 0, yb, yTop, 10.5, 7.6, uCursor, yMain - 0.6);
    uCursor += e.len;
  });

  // ---- O face: storefront, floor band, glass box (dining), slate panels up to the soffit ----
  // Chain vertices with mitred normals so offset strips join cleanly around the curve.
  const chain: Vec2[] = [oEdges[0].p, ...oEdges.map((e) => e.q)];
  const vNorm: Vec2[] = chain.map((_, k) => {
    const a = oEdges[Math.max(0, k - 1)];
    const b = oEdges[Math.min(oEdges.length - 1, k)];
    let nx = a.nx + b.nx;
    let nz = a.nz + b.nz;
    const l = Math.hypot(nx, nz) || 1;
    nx /= l;
    nz /= l;
    const c = Math.max(0.6, nx * b.nx + nz * b.nz);
    return [nx / c, nz / c];
  });
  const offChain = (d: number): Vec2[] => chain.map((p, k) => [p[0] + vNorm[k][0] * d, p[1] + vNorm[k][1] * d]);
  const strip = (d0: number, d1: number, ext = 0): Vec2[] => {
    const a = offChain(d0);
    const b = offChain(d1);
    if (ext) {
      // extend both ends along the end edges
      const e0 = oEdges[0];
      const eN = oEdges[oEdges.length - 1];
      const t0: Vec2 = [(e0.p[0] - e0.q[0]) / e0.len, (e0.p[1] - e0.q[1]) / e0.len];
      const tN: Vec2 = [(eN.q[0] - eN.p[0]) / eN.len, (eN.q[1] - eN.p[1]) / eN.len];
      for (const arr of [a, b]) {
        arr[0] = [arr[0][0] + t0[0] * ext, arr[0][1] + t0[1] * ext];
        const L = arr.length - 1;
        arr[L] = [arr[L][0] + tN[0] * ext, arr[L][1] + tN[1] * ext];
      }
    }
    return ensureClockwiseXZ([...a, ...b.reverse()]);
  };
  const chainWall = (acc: Acc, d: number, y0: number, y1: number, tw: number, th: number, vBase: number) => {
    const pts = offChain(d);
    let u = 0;
    oEdges.forEach((e, k) => {
      acc.wall(pts[k], pts[k + 1], e.nx, e.nz, 0, y0, y1, tw, th, u, vBase);
      u += Math.hypot(pts[k + 1][0] - pts[k][0], pts[k + 1][1] - pts[k][1]);
    });
  };
  const yBand0 = yMain + 4.4;
  const yBox0 = yMain + 5.1;
  const yBox1 = yMain + 10.6;
  chainWall(A.glass, 0, gMin - 0.4, yBox0, 12, 5.5, yMain - 0.4); // O-level storefront
  chainWall(A.slate, 0, yBox0, yTop, 4.8, 4.8, 0); // slate behind/above the box
  chainWall(A.glass, 1.1, yBox0, yBox1, 12, 5.5, yBox0); // dining glass box
  A.fascia.add(createPolygonSlab(strip(-0.05, 1.25), yBand0, yBox0 - yBand0)); // dark floor band under the box
  A.slate.add(createPolygonSlab(strip(-0.05, 1.25), yBox1, 0.55)); // box head
  // box end returns
  for (const k of [0, chain.length - 1]) {
    const e = k === 0 ? oEdges[0] : oEdges[oEdges.length - 1];
    const sgn = k === 0 ? -1 : 1;
    const tx = ((e.q[0] - e.p[0]) / e.len) * sgn;
    const tz = ((e.q[1] - e.p[1]) / e.len) * sgn;
    const p0 = chain[k];
    const p1: Vec2 = [p0[0] + vNorm[k][0] * 1.1, p0[1] + vNorm[k][1] * 1.1];
    // the return faces along the chain's end tangent
    const [a, b] = sgn > 0 ? [p1, p0] : [p0, p1];
    A.glass.wall(a, b, tx, tz, 0.02, yBox0, yBox1, 12, 5.5, 0, yBox0);
  }

  // Porch floor (pavers) under the overhang, flush with the O-level main floor
  A.pave.add(createPolygonSlab(strip(0, 7.6, 1.2), gMin - 1.2, yMain - (gMin - 1.2)));

  // The huge thin flat overhang: charcoal, from inside the parapet out past the piers
  const yOv = yTop + 0.15;
  A.fascia.add(createPolygonSlab(strip(-0.4, 7.6, 1.2), yOv, 0.55));

  // Very tall square buff piers on the porch, about 3 storeys
  const pierLine = offChain(5.4);
  const segLen = pierLine.slice(1).map((p, k) => Math.hypot(p[0] - pierLine[k][0], p[1] - pierLine[k][1]));
  const total = segLen.reduce((s, v) => s + v, 0);
  const nP = Math.max(2, Math.round((total - 4) / 7.2) + 1);
  for (let j = 0; j < nP; j++) {
    let s = 2 + ((total - 4) * j) / (nP - 1);
    let k = 0;
    while (k < segLen.length - 1 && s > segLen[k]) {
      s -= segLen[k];
      k++;
    }
    const t = Math.min(1, s / segLen[k]);
    const x = pierLine[k][0] + (pierLine[k + 1][0] - pierLine[k][0]) * t;
    const z = pierLine[k][1] + (pierLine[k + 1][1] - pierLine[k][1]) * t;
    const e = oEdges[k];
    const yb = gMin - 0.6;
    A.pier.box(1.5, yOv - yb, 1.8, x, (yb + yOv) / 2, z, e.nx, e.nz);
    // a thin darker cap course at the top of each pier
    A.fascia.box(1.62, 0.25, 1.92, x, yOv - 0.4, z, e.nx, e.nz);
  }

  // ---- door helper: dark glass doors in a charcoal frame, optional flat canopy and landing ----
  const door = (e: EdgeInfo, t: number, w: number, h: number, yBase: number, opts: { canopy?: number; slateCanopy?: boolean; landing?: boolean; overhead?: boolean } = {}) => {
    const [x, z] = along(e, t);
    if (opts.overhead) {
      A.silver.box(w, h, 0.14, x + e.nx * 0.08, yBase + h / 2, z + e.nz * 0.08, e.nx, e.nz);
      for (let r = 1; r < 8; r++) A.fascia.box(w, 0.05, 0.05, x + e.nx * 0.17, yBase + (h * r) / 8, z + e.nz * 0.17, e.nx, e.nz);
      A.fascia.box(w + 0.4, h + 0.25, 0.1, x + e.nx * 0.03, yBase + (h + 0.25) / 2, z + e.nz * 0.03, e.nx, e.nz);
    } else {
      A.fascia.box(w + 0.35, h + 0.3, 0.1, x + e.nx * 0.04, yBase + (h + 0.3) / 2, z + e.nz * 0.04, e.nx, e.nz);
      A.door.box(w, h, 0.12, x + e.nx * 0.1, yBase + h / 2, z + e.nz * 0.1, e.nx, e.nz);
      // mullions between leaves and a transom
      const leaves = Math.max(1, Math.round(w / 1.0));
      for (let l = 1; l < leaves; l++) {
        const tt = -w / 2 + (w * l) / leaves;
        const tx = (e.q[0] - e.p[0]) / e.len;
        const tz = (e.q[1] - e.p[1]) / e.len;
        A.silver.box(0.07, h, 0.06, x + tx * tt + e.nx * 0.18, yBase + h / 2, z + tz * tt + e.nz * 0.18, e.nx, e.nz);
      }
      A.silver.box(w, 0.07, 0.06, x + e.nx * 0.18, yBase + h * 0.8, z + e.nz * 0.18, e.nx, e.nz);
    }
    if (opts.canopy) {
      const d = opts.canopy;
      const yc = yBase + h + 0.7;
      A.fascia.box(w + 2.2, 0.32, d, x + e.nx * (d / 2), yc, z + e.nz * (d / 2), e.nx, e.nz);
      if (opts.slateCanopy) {
        // grey stone-faced canopy block with a slate fascia, like the dorm entries
        A.slate.box(w + 2.6, 1.3, 0.5, x + e.nx * (d - 0.1), yc + 0.35, z + e.nz * (d - 0.1), e.nx, e.nz);
        const tx = (e.q[0] - e.p[0]) / e.len;
        const tz = (e.q[1] - e.p[1]) / e.len;
        for (const s of [-1, 1]) {
          const o = s * (w / 2 + 1.0);
          A.slate.box(0.6, yc - yBase + 0.3, 0.6, x + tx * o + e.nx * (d - 0.3), (yBase + yc) / 2, z + tz * o + e.nz * (d - 0.3), e.nx, e.nz);
        }
      }
    }
    if (opts.landing) {
      const gy = geo.getElevation(x + e.nx * 2.5, z + e.nz * 2.5);
      const top = yBase;
      const depth = 2.2;
      A.pave.box(w + 1.6, Math.max(0.3, top - gy + 0.6), depth, x + e.nx * (depth / 2), top - Math.max(0.3, top - gy + 0.6) / 2, z + e.nz * (depth / 2), e.nx, e.nz);
      // steps down to the walk if the landing stands proud of the ground
      const rise = top - gy;
      const steps = Math.min(8, Math.max(0, Math.round(rise / 0.17)));
      for (let s = 1; s <= steps; s++) {
        const sy = top - s * 0.17;
        const off = depth + s * 0.32;
        A.pave.box(w + 1.6, Math.max(0.1, sy - gy + 0.4), 0.34, x + e.nx * (off - 0.16), sy - (sy - gy + 0.4) / 2, z + e.nz * (off - 0.16), e.nx, e.nz);
      }
    }
  };

  // ---- entrances ----
  // O side: main doors at the centre of the porch and near the south end
  {
    const e1 = oEdges[Math.min(2, oEdges.length - 1)];
    door(e1, 0.3, 3.6, 2.8, yMain);
    const e2 = oEdges[oEdges.length - 1];
    door(e2, 0.45, 2.4, 2.8, yMain);
  }

  // Dorm side (south-east): ground-floor storefront, entrance with slate canopy, slate-framed glass bay
  const dorm = edges[nearest(REF.dorm)];
  {
    const e = dorm;
    const gA = groundOut(e, 0.1);
    const gB = groundOut(e, 0.9);
    const yG = Math.min(gA, gB) + 0.15;
    // storefront band of the ground floor (mailroom, C-store)
    for (const [t0, t1] of [[0.06, 0.22], [0.38, 0.92]]) {
      const p = along(e, t0);
      const q = along(e, t1);
      A.glass.wall(p, q, e.nx, e.nz, 0.06, yG + 0.3, yG + 3.4, 12, 5.5, 0, yG - 1.1);
      A.fascia.add(orientedBox(Math.hypot(q[0] - p[0], q[1] - p[1]) + 0.3, 0.45, 0.5, (p[0] + q[0]) / 2 + e.nx * 0.25, yG + 3.62, (p[1] + q[1]) / 2 + e.nz * 0.25, e.nx, e.nz));
    }
    const dt = 0.3;
    const yD = groundOut(e, dt, 2.5) + 0.15;
    door(e, dt, 3.6, 2.8, yD, { canopy: 3.2, slateCanopy: true, landing: true });

    // Projecting glass bay framed in slate panels, light-grey mullions (dining tables inside)
    const bt = 0.68;
    const [bx, bz] = along(e, bt);
    const bw = 9.0;
    const yb0 = yG + 4.4;
    const yb1 = yb0 + 7.2;
    const proj = 1.3;
    const tx = (e.q[0] - e.p[0]) / e.len;
    const tz = (e.q[1] - e.p[1]) / e.len;
    const cx = bx + e.nx * (proj / 2);
    const cz = bz + e.nz * (proj / 2);
    A.slate.box(bw + 1.4, 0.7, proj, cx, yb1 + 0.35, cz, e.nx, e.nz);
    A.slate.box(bw + 1.4, 0.7, proj, cx, yb0 - 0.35, cz, e.nx, e.nz);
    for (const s of [-1, 1]) A.slate.box(0.7, yb1 - yb0, proj, cx + tx * s * (bw / 2 + 0.35), (yb0 + yb1) / 2, cz + tz * s * (bw / 2 + 0.35), e.nx, e.nz);
    const p: Vec2 = [bx - tx * (bw / 2), bz - tz * (bw / 2)];
    const q: Vec2 = [bx + tx * (bw / 2), bz + tz * (bw / 2)];
    A.glass.wall(p, q, e.nx, e.nz, proj - 0.25, yb0, yb1, 12, 5.5, 0, yb0);
    for (let k = 1; k < 4; k++) {
      const o = -bw / 2 + (bw * k) / 4;
      A.silver.box(0.12, yb1 - yb0, 0.12, bx + tx * o + e.nx * (proj - 0.18), (yb0 + yb1) / 2, bz + tz * o + e.nz * (proj - 0.18), e.nx, e.nz);
    }
    for (let k = 1; k < 4; k++) A.silver.box(bw, 0.12, 0.12, bx + e.nx * (proj - 0.18), yb0 + ((yb1 - yb0) * k) / 4, bz + e.nz * (proj - 0.18), e.nx, e.nz);
  }

  // East notch door toward the path to West Hall
  {
    const e = edges[nearest(REF.eastNotch)];
    door(e, 0.5, 2.0, 2.6, groundOut(e, 0.5, 2) + 0.15, { canopy: 1.8, landing: true });
  }

  // South-east courtyard: side door and the big window into the central physical plant
  {
    const e = edges[nearest(REF.courtyard)];
    door(e, 0.18, 2.0, 2.6, groundOut(e, 0.18, 2) + 0.15, { canopy: 1.8, landing: true });
    const g0 = Math.min(groundOut(e, 0.4), groundOut(e, 0.85)) + 0.6;
    const p = along(e, 0.42);
    const q = along(e, 0.84);
    const w = Math.hypot(q[0] - p[0], q[1] - p[1]);
    A.plant.wall(p, q, e.nx, e.nz, 0.07, g0, g0 + 6.2, w, 6.2, 0, g0);
    const [mx, mz] = along(e, 0.63);
    A.fascia.box(w + 0.6, 0.4, 0.4, mx + e.nx * 0.15, g0 + 6.4, mz + e.nz * 0.15, e.nx, e.nz);
    A.fascia.box(w + 0.6, 0.3, 0.4, mx + e.nx * 0.15, g0 - 0.15, mz + e.nz * 0.15, e.nx, e.nz);
  }

  // North-east: loading dock with two overhead doors, apron, canopy and a service door
  {
    const e = edges[nearest(REF.loading)];
    const yA = Math.min(groundOut(e, 0.35, 4), groundOut(e, 0.65, 4));
    const tx = (e.q[0] - e.p[0]) / e.len;
    const tz = (e.q[1] - e.p[1]) / e.len;
    const [mx, mz] = along(e, 0.5);
    // concrete apron
    A.pave.box(14, 1.2, 9, mx + e.nx * 4.5, yA - 0.5, mz + e.nz * 4.5, e.nx, e.nz);
    // dock face and two doors at truck-bed height
    A.pave.box(11, 1.2, 0.6, mx + e.nx * 0.3, yA + 0.6, mz + e.nz * 0.3, e.nx, e.nz);
    for (const t of [0.4, 0.6]) {
      door(e, t, 3.6, 3.6, yA + 1.2, { overhead: true });
      const [x, z] = along(e, t);
      for (const s of [-1, 1]) A.fascia.box(0.3, 0.5, 0.25, x + tx * s * 1.5 + e.nx * 0.72, yA + 0.85, z + tz * s * 1.5 + e.nz * 0.72, e.nx, e.nz);
    }
    A.fascia.box(13, 0.35, 3.6, mx + e.nx * 1.8, yA + 6.1, mz + e.nz * 1.8, e.nx, e.nz);
    door(e, 0.82, 1.1, 2.3, groundOut(e, 0.82, 2) + 0.1, { canopy: 1.4, landing: true });
  }

  // North-west prow: doors to the path between the Academic Center and the Campus Center
  {
    const e = edges[nearest(REF.prowSW)];
    door(e, 0.55, 2.4, 2.7, Math.max(yMain, groundOut(e, 0.55, 2) + 0.15), { canopy: 2.4, landing: true });
    const n = edges[nearest(REF.prowN)];
    door(n, 0.72, 2.4, 2.7, groundOut(n, 0.72, 2) + 0.15, { canopy: 2.4, landing: true });
  }
  // South face (toward Milas and the walk to the dorms) and a north service door
  {
    const e = edges[nearest(REF.south)];
    door(e, 0.22, 2.4, 2.7, groundOut(e, 0.22, 2) + 0.15, { canopy: 2.2, landing: true });
    const n = edges[nearest(REF.north)];
    door(n, 0.5, 1.1, 2.3, groundOut(n, 0.5, 2) + 0.1, { landing: true });
  }

  // ---- roof: deck, charcoal eave everywhere else, penthouse, plant flues ----
  A.roof.add(createPolygonSlab(offsetPolygonOutward(poly, -0.3), yTop - 0.2, 0.95)); // membrane deck above the eave
  A.fascia.add(createPolygonSlab(offsetPolygonOutward(poly, 1.0), yTop - 0.05, 0.45));
  {
    // mechanical penthouse, set back from the O
    const c: Vec2 = [24, -45];
    A.silver.box(14, 3.2, 10, c[0], yTop + 1.9, c[1], 1, 0);
    A.fascia.box(14.6, 0.3, 10.6, c[0], yTop + 3.6, c[1], 1, 0);
    // plant wing: raised block and twin stainless flues
    const pw: Vec2 = [37, -70];
    A.buff.box(12, 3.0, 9, pw[0], yTop + 1.5, pw[1], 0.72, -0.69);
    A.fascia.box(12.8, 0.35, 9.8, pw[0], yTop + 3.1, pw[1], 0.72, -0.69);
    for (const dx of [-1.4, 1.4]) {
      const f = new THREE.CylinderGeometry(0.5, 0.5, 6.5, 10);
      f.translate(pw[0] + dx, yTop + 3.2 + 3.25, pw[1] + 2);
      A.silver.add(f);
    }
  }

  const add = (m: THREE.Mesh | null, cast = true) => {
    if (m) {
      m.castShadow = cast;
      g.add(m);
    }
  };
  add(A.pave.mesh(shared.plinth));
  add(A.buff.mesh(buffMat));
  add(A.glass.mesh(glassMat));
  add(A.slate.mesh(slateMat));
  add(A.plant.mesh(plantMat), false);
  add(A.fascia.mesh(shared.fascia));
  add(A.pier.mesh(new THREE.MeshStandardMaterial({ map: pierBrick(), roughness: 0.85 })));
  add(A.silver.mesh(shared.silver));
  add(A.door.mesh(shared.door), false);
  add(A.roof.mesh(roofDeck));
  return g;
};

