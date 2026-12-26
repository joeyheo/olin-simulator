import * as THREE from 'three';
import { clearPane } from '../textures';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Vec2 } from '../../types';
import { mulberry32 } from '../geo';
import { createOlinCurtainWall, type FacadeTextureSet } from '../textures';
import { CC_PORCH } from '../../data/olinOutlines';
import { Skin, brickMaterial, zincMaterial, type WindowSpec } from './skin';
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
 * Street View (September 2010) shows the outside as mostly plain buff brick with small windows, over dark red brick
 * where the ground falls away; the big glazing is only on the O side, the framed bays and the stair corners.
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

function pane(ctx: CanvasRenderingContext2D, ectx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, _lit: number, _rng: () => number) {
  clearPane(ctx, ectx, x, y, w, h);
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
  return { glass: true, map: tex(a), emissiveMap: tex(e) };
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
  porch: [9.6, -62.2] as Vec2,
  back: [37.2, -41.2] as Vec2,
  backS: [32.9, -28.0] as Vec2,
  south: [11.8, -2.3] as Vec2,
  dorm: [28.7, -7.7] as Vec2,
  eastNotch: [34.5, -21.6] as Vec2,
  courtyard: [42.0, -60.4] as Vec2,
  loading: [40.2, -76.6] as Vec2,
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
  const buffMat = brickMaterial('buff');
  const redMat = brickMaterial('red');
  const curtainMat = ctx.wallMat(createOlinCurtainWall(8), 0.2, 1.6);
  const skin = new Skin(ctx);
  const glassMat = ctx.wallMat(darkCurtainWall(), 0.14, 1.8);
  const slateMat = zincMaterial();
  const plantMat = ctx.wallMat(plantWindow(), 0.2, 1.4);
  const roofDeck = ctx.roofMat('#cfcfca', 0.85, 0.05);

  const A = {
    glass: new Acc(),
    curtain: new Acc(),
    slate: new Acc(),
    plant: new Acc(),
    fascia: new Acc(),
    silver: new Acc(),
    door: new Acc(),
    pave: new Acc(),
    roof: new Acc(),
    canopy: new Acc(),
  };

  // ---- foundation and buff walls on every non-O edge ----
  A.pave.add(createPolygonSlab(poly, yFoundation, minGround - yFoundation + 0.2));
  const at = (r: Vec2) => nearest(r);
  const back = new Set([at(REF.back), at(REF.backS)]);
  const wing = new Set([at(REF.courtyard), at(REF.loading), at([34.7, -51.4]), at([37.8, -49.6])]);
  const zincWall = new Set([at([14.5, -71.9]), at([18.6, -78.1]), at([23.7, -83.8])]);
  edges.forEach((e, i) => {
    if (oSet.has(i)) return;
    const yb = Math.min(geo.getElevation(e.p[0], e.p[1]), geo.getElevation(e.q[0], e.q[1])) - 0.4;
    // Dark red brick for the storeys below the O's level, buff above
    // The long wall north of the porch is dark zinc from the ground to the roof, with no windows (walking-tour video)
    if (zincWall.has(i)) {
      skin.wall(slateMat, e.p, e.q, e.nx, e.nz, yb, yTop);
      return;
    }
    const yRed = back.has(i) ? yMain + 4.4 : wing.has(i) || i === at(REF.dorm) ? yMain + 0.4 : yMain - 0.15;
    skin.wall(redMat, e.p, e.q, e.nx, e.nz, yb, Math.max(yb, yRed));
    skin.wall(buffMat, e.p, e.q, e.nx, e.nz, Math.max(yb, yRed), yTop);
    // Pale joint where the two bricks meet, and a dark band tucked under the roof
    if (yRed > yb + 0.3) skin.box(shared.plinth, e.len, 0.1, 0.05, e.mx + e.nx * 0.02, yRed, e.mz + e.nz * 0.02, e.nx, e.nz);
    if (e.len > 6) skin.wall(slateMat, e.p, e.q, e.nx, e.nz, yTop - 1.0, yTop, 0.03);
  });
  /** A row of equal windows between s0 and s1 metres along an edge. */
  const row = (e: EdgeInfo, y: number, spec: WindowSpec, s0: number, s1: number, gap: number) => {
    const n = Math.max(1, Math.round((s1 - s0) / gap));
    for (let k = 0; k < n; k++) skin.window(e, s0 + ((k + 0.5) * (s1 - s0)) / n, y, spec);
  };
  const SMALL: WindowSpec = { w: 0.95, h: 1.45 };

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
  const yBand0 = yMain + 4.4;
  const yBox0 = yMain + 5.1;
  const yBox1 = yMain + 10.6;
  // South part: two storeys of silver glazing under brick; then a brick bay with one tall window; then dark zinc
  // around the dining hall's glass box (Street View; the split between them is read off the photographs)
  oEdges.forEach((e, k) => {
    const zinc = k === oEdges.length - 1, brick = k === oEdges.length - 2;
    A.pave.wall(e.p, e.q, e.nx, e.nz, 0, gMin - 0.4, yMain);
    if (zinc) {
      A.glass.wall(e.p, e.q, e.nx, e.nz, 0, yMain, yBox0, 12, 5.5, 0, yMain - 0.4);
      skin.wall(slateMat, e.p, e.q, e.nx, e.nz, yBox0, yTop);
      A.glass.wall(e.p, e.q, e.nx, e.nz, 1.1, yBox0, yBox1, 12, 5.5, 0, yBox0);
      for (const y of [yBand0 + 0.35, yBox1 + 0.27]) skin.box(y > yBox0 ? slateMat : shared.fascia, e.len, y > yBox0 ? 0.55 : 0.7, 1.25, e.mx + e.nx * 0.6, y, e.mz + e.nz * 0.6, e.nx, e.nz);
      for (const s of [-1, 1]) {
        const o = s * (e.len / 2 - 0.12);
        skin.box(slateMat, 0.24, yBox1 - yBox0, 1.15, e.mx + ((e.q[0] - e.p[0]) / e.len) * o + e.nx * 0.55, (yBox0 + yBox1) / 2, e.mz + ((e.q[1] - e.p[1]) / e.len) * o + e.nz * 0.55, e.nx, e.nz);
      }
      return;
    }
    const yGlass = brick ? yMain : yMain + 8.5;
    if (!brick) A.curtain.wall(e.p, e.q, e.nx, e.nz, 0, yMain, yGlass, e.len / Math.max(1, Math.round(e.len / 5.6)), 8.5, 0, yMain);
    skin.wall(buffMat, e.p, e.q, e.nx, e.nz, yGlass, yTop);
    row(e, yMain + 9.9, SMALL, 0.6, e.len - 0.6, 3.5);
    if (brick) {
      skin.window(e, e.len * 0.5, yMain + 0.5, { w: 1.9, h: 7.6, cols: 2, rows: 5 });
      for (const t of [0.17, 0.83]) skin.window(e, e.len * t, yMain + 5.6, SMALL);
    }
  });

  // Porch floor (pavers) under the overhang, flush with the O-level main floor
  A.pave.add(createPolygonSlab(strip(0, 7.6, 1.2), gMin - 1.2, yMain - (gMin - 1.2)));

  {
    const mid = offChain(3.8);
    for (let k = 0; k + 1 < mid.length; k++) geo.flights.push({ a: mid[k], b: mid[k + 1], halfW: 3.8, yAt: () => yMain });
  }

  // The huge thin flat overhang: charcoal, from inside the parapet out past the piers
  const yOv = yTop + 0.15;
  A.fascia.add(createPolygonSlab(strip(-0.4, 6.1, 0.6), yOv, 0.55));
  A.fascia.add(createPolygonSlab(ensureClockwiseXZ(CC_PORCH), yOv + 0.03, 0.48));

  // Very tall square buff piers on the porch, about 3 storeys
  const pierLine = offChain(4.9);
  const segLen = pierLine.slice(1).map((p, k) => Math.hypot(p[0] - pierLine[k][0], p[1] - pierLine[k][1]));
  const total = segLen.reduce((s, v) => s + v, 0);
  const pier = (mat: THREE.Material, w: number, d: number, x: number, z: number, nx: number, nz: number, yb: number) => {
    skin.box(mat, w, yOv - yb, d, x, (yb + yOv) / 2, z, nx, nz);
    geo.addSegmentCollider([x - nx * d * 0.2, z - nz * d * 0.2], [x + nx * d * 0.2, z + nz * d * 0.2], w, yOv - yb, 'Pier');
  };
  // The open porch at the north end: buff columns and one of dark red brick
  for (const [x, z, red] of [[-4.6, -62.6, 0], [-1.6, -68.4, 0], [0.9, -73.0, 0], [6.4, -69.2, 1]] as const) pier(red ? redMat : buffMat, 1.2, 1.2, x, z, 0.89, 0.45, geo.getElevation(x, z) - 0.4);
  // Granite benches and a bin between the piers
  const nP = Math.max(2, Math.round((total - 4) / 3.7) + 1);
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
    pier(buffMat, 1.05, 1.25, x, z, e.nx, e.nz, yb);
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
      geo.addLanding([x, z], e.nx, e.nz, w + 1.6, depth, steps * 0.32, top, steps ? gy : top);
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
    const seat = offChain(3.4);
    for (const k of [0, 1, 3]) {
      const e = oEdges[k], x = (seat[k][0] + seat[k + 1][0]) / 2, z = (seat[k][1] + seat[k + 1][1]) / 2;
      // Long grey benches on a row of small feet, as in the walking-tour video
      A.slate.box(2.2, 0.12, 0.5, x, yMain + 0.42, z, e.nx, e.nz);
      for (let j = -2; j <= 2; j++) A.slate.box(0.12, 0.36, 0.4, x - e.nz * j * 0.48, yMain + 0.18, z + e.nx * j * 0.48, e.nx, e.nz);
      geo.addSegmentCollider([x - e.nz, z + e.nx], [x + e.nz, z - e.nx], 0.5, 0.5, 'CC bench');
      const can = new THREE.CylinderGeometry(0.25, 0.23, 0.9, 14);
      can.translate(x + e.nz * 1.8, yMain + 0.45, z - e.nx * 1.8);
      A.silver.add(can);
    }
  }

  // Dorm side (south-east): ground-floor storefront, entrance with slate canopy, slate-framed glass bay
  const dorm = edges[nearest(REF.dorm)];
  {
    const e = dorm;
    const gA = groundOut(e, 0.1);
    const gB = groundOut(e, 0.9);
    const yG = Math.min(gA, gB) + 0.15;
    // Plain brick with one line of small windows high up, over a red base with small windows and a glazed door near the
    // Milas end (walking-tour and drone videos)
    row(e, yMain + 10, { w: 0.95, h: 1.5 }, 1, e.len - 1, 3.4);
    row(e, yG + 1.1, { w: 0.95, h: 1.1 }, 1.5, e.len - 9.5, 3.8);
    const dt = 1 - 7.6 / e.len;
    door(e, dt, 3.0, 2.7, groundOut(e, dt, 2.5) + 0.15, { canopy: 2.0, landing: true });
  }

  // Back of the dining hall: brick with small windows high up, one long window, a stair corner in glass, and a row of
  // doors under a zinc canopy
  {
    const e = edges[at(REF.back)], n = edges[at(REF.backS)];
    const yG = Math.max(groundOut(e, 0.35, 2), groundOut(e, 0.6, 2)) + 0.1;
    row(e, yMain + 10, SMALL, 0.8, e.len - 0.8, 3);
    row(n, yMain + 10, SMALL, 0.6, 5.6, 2.8);
    skin.window(e, 8.4, yMain + 5.7, { w: 9.6, h: 1.7, cols: 8 });
    door(e, 0.5, 5.4, 2.7, yG, { canopy: 2.6 });
    const y0 = groundOut(n, 0.8, 2) + 0.5;
    skin.window(n, 7.4, y0, { w: 2.5, h: yMain + 12 - y0, cols: 2, rows: 8, spandrel: [2, 5] });
    row(edges[at(REF.eastNotch)], yMain + 5.6, SMALL, 0.8, 7, 3);
    row(edges[at(REF.eastNotch)], yMain + 10, SMALL, 0.8, 7, 3);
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

  // The metal louvre screen in a white frame above it
  {
    const e = edges[nearest(REF.courtyard)];
    const tx = (e.q[0] - e.p[0]) / e.len, tz = (e.q[1] - e.p[1]) / e.len;
    const [x, z] = along(e, 0.63), w = 8.8;
    const y0 = Math.min(groundOut(e, 0.4), groundOut(e, 0.85)) + 8, y1 = yTop - 1.3;
    if (y1 - y0 > 1.5) {
      skin.box(shared.fascia, w, y1 - y0, 0.06, x + e.nx * 0.05, (y0 + y1) / 2, z + e.nz * 0.05, e.nx, e.nz);
      for (let y = y0 + 0.2; y < y1; y += 0.26) A.silver.box(w, 0.13, 0.16, x + e.nx * 0.16, y, z + e.nz * 0.16, e.nx, e.nz);
      for (const y of [y0, y1]) A.canopy.box(w + 0.4, 0.22, 0.34, x + e.nx * 0.17, y, z + e.nz * 0.17, e.nx, e.nz);
      for (const s of [-1, 0, 1]) A.canopy.box(0.2, y1 - y0, 0.34, x + tx * s * (w / 2 + 0.1) + e.nx * 0.17, (y0 + y1) / 2, z + tz * s * (w / 2 + 0.1) + e.nz * 0.17, e.nx, e.nz);
    }
    const l = edges[nearest(REF.loading)];
    row(l, yMain + 9.6, SMALL, 1.5, l.len - 1.5, 4.4);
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

  // Under the open porch: a glazed front with a door, and the plain walls beyond it
  {
    const e = edges[nearest(REF.porch)];
    // Metres from the O end. Glass doors between glass, a deep zinc band over them, then a box of glass three panes
    // high; plain buff brick beyond (walking-tour video)
    const o = Math.hypot(e.p[0] - 6.42, e.p[1] + 55.73) < 1 ? (s: number) => s : (s: number) => e.len - s;
    const box = (mat: THREE.Material, s0: number, s1: number, y0: number, y1: number, d: number) => {
      const [x, z] = along(e, (o(s0) + o(s1)) / 2 / e.len);
      skin.box(mat, s1 - s0, y1 - y0, d, x + (e.nx * d) / 2, (y0 + y1) / 2, z + (e.nz * d) / 2, e.nx, e.nz);
    };
    const yD = Math.max(yMain, groundOut(e, o(4) / e.len, 2) + 0.03);
    skin.window(e, o(2.6), yD + 0.05, { w: 1.2, h: 3.1, cols: 1, rows: [0.4, 0.36, 0.24], sill: false });
    skin.window(e, o(6.75), yD + 0.05, { w: 2.5, h: 3.1, cols: 2, rows: [0.4, 0.36, 0.24], sill: false });
    door(e, o(4.35) / e.len, 2.1, 2.5, yD);
    skin.window(e, o(4.35), yD + 2.6, { w: 2.2, h: 0.55, cols: 2, sill: false });
    box(buffMat, 0.2, 1.5, yD - 0.3, yD + 3.9, 0.9);
    box(slateMat, 0, 8.6, yD + 3.7, yD + 4.7, 1.1);
    skin.window(e, o(4.3), yD + 4.75, { w: 8.2, h: 4.4, cols: 4, rows: 3, sill: false });
    box(slateMat, 0, 8.6, yD + 9.2, yD + 9.5, 0.3);
    // The louvres low down in the zinc
    const q = edges[nearest([18.6, -78.1])], [lx, lz] = along(q, 0.5), ly = groundOut(q, 0.5, 1) + 0.7;
    skin.box(shared.fascia, 5.4, 1.9, 0.04, lx + q.nx * 0.02, ly + 0.95, lz + q.nz * 0.02, q.nx, q.nz);
    for (let y = 0.08; y < 1.9; y += 0.15) skin.box(shared.silver, 5.4, 0.05, 0.1, lx + q.nx * 0.05, ly + y, lz + q.nz * 0.05, q.nx, q.nz);
  }
  // South face (toward Milas): tall plain brick with two slim windows high up, a framed bay low down, and a glass
  // stair corner over the doors by the flagpoles
  {
    const e = edges[nearest(REF.south)];
    const tx = (e.q[0] - e.p[0]) / e.len, tz = (e.q[1] - e.p[1]) / e.len;
    const T = 1 - 2.1 / e.len; // the doors' place along the wall
    skin.box(shared.plinth, e.len, 0.07, 0.04, e.mx + e.nx * 0.01, yMain + 8.9, e.mz + e.nz * 0.01, e.nx, e.nz);
    for (const s of [2.4, 4.9]) skin.window(e, s, yMain + 9.6, { w: 0.8, h: 1.9 });
    // The dining hall's zinc-framed bay wraps the corner between this face and the dorm face
    const y0 = yMain + 0.9, y1 = y0 + 4.3, out = 0.75;
    const corner: Vec2 = [19.82, 3.86];
    for (const [f, bw] of [[e, 6.2], [dorm, 5.2]] as const) {
      const fromP = Math.hypot(f.p[0] - corner[0], f.p[1] - corner[1]) < 1;
      const s = fromP ? bw / 2 : f.len - bw / 2;
      const fx = (f.q[0] - f.p[0]) / f.len, fz = (f.q[1] - f.p[1]) / f.len;
      const bx = f.p[0] + fx * s, bz = f.p[1] + fz * s;
      skin.window(f, s, y0, { w: bw, h: y1 - y0, cols: 4, rows: 3, proud: out, sill: false });
      for (const y of [y0 - 0.25, y1 + 0.25]) skin.box(slateMat, bw + 0.3, 0.5, 0.95, bx + f.nx * 0.47, y, bz + f.nz * 0.47, f.nx, f.nz);
      const o = (fromP ? 1 : -1) * (bw / 2 + 0.2);
      skin.box(slateMat, 0.4, y1 - y0 + 1, 0.95, bx + fx * o + f.nx * 0.47, (y0 + y1) / 2, bz + fz * o + f.nz * 0.47, f.nx, f.nz);
    }
    skin.box(slateMat, 0.95, y1 - y0 + 1, 0.95, corner[0] + (e.nx + dorm.nx) * 0.47, (y0 + y1) / 2, corner[1] + (e.nz + dorm.nz) * 0.47, e.nx, e.nz);
    skin.window(e, e.len - 2.1, yMain + 3.5, { w: 3.3, h: 8.8, cols: 3, rows: 7, spandrel: [1, 4], sill: false });
    skin.window(edges[nearest([2.7, -12.9])], 3.2, yMain + 3.5, { w: 3.4, h: 8.8, cols: 3, rows: 7, spandrel: [1, 4], sill: false });
    const yS = Math.max(yMain, groundOut(e, T, 2) + 0.1);
    door(e, T, 2.8, 2.6, yS, { canopy: 1.7, landing: true });
    // Dark-metal CAMPUS CENTER south wall sign + etched glass transom (keepSize for PS2 clarity)
    const sc = document.createElement('canvas');
    sc.width = 512;
    sc.height = 128;
    const sctx = sc.getContext('2d')!;
    sctx.fillStyle = '#2d3339';
    sctx.fillRect(0, 0, 512, 128);
    sctx.fillStyle = '#f0f2f4';
    sctx.font = 'bold 54px Helvetica, Arial, sans-serif';
    sctx.textAlign = 'center';
    sctx.textBaseline = 'middle';
    sctx.fillText('CAMPUS CENTER', 256, 66);
    const signTex = new THREE.CanvasTexture(sc);
    signTex.colorSpace = THREE.SRGBColorSpace;
    signTex.userData.keepSize = true;
    const [sx, sz] = along(e, T - 4 / e.len);
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(3.8, 0.78),
      new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.4, metalness: 0.3 })
    );
    sign.position.set(sx + e.nx * 0.05, yS + 2.9, sz + e.nz * 0.05);
    sign.rotation.y = Math.atan2(e.nx, e.nz);
    g.add(sign);

  }

  // Dorm-side terrace: a white three-cornered canopy standing clear of the building (outline from the 2025 aerial,
  // height and posts estimated)
  {
    const tri: Vec2[] = [[32.6, -49.3], [38, -50.4], [31.4, -28.2]];
    const gy = Math.max(...tri.map(([x, z]) => geo.getElevation(x, z)));
    const out = tri.map(([x, z]) => [x + 2.6, z] as Vec2);
    A.canopy.add(createPolygonSlab(ensureClockwiseXZ(out), gy + 3.6, 0.22));
    for (const [x, z] of [[37.2, -47.6], [38.9, -47.4], [35.9, -36.5]] as Vec2[]) {
      A.silver.box(0.18, 3.7, 0.18, x, gy + 1.75, z, 1, 0);
      geo.addSegmentCollider([x - 0.1, z], [x + 0.1, z], 0.25, 3, 'Canopy post');
    }
  }

  // ---- roof: deck, charcoal eave everywhere else, penthouse, plant flues ----
  A.roof.add(createPolygonSlab(offsetPolygonOutward(poly, -0.3), yTop - 0.2, 0.95)); // membrane deck above the eave
  {
    // Toward Milas and the dorms the brick runs up to the louvred storey with no eave between
    const wide = offsetPolygonOutward(poly, 1.0), tight = offsetPolygonOutward(poly, 0.12);
    const flush = (p: Vec2) => [[3.71, -8.44], [19.82, 3.86], [37.59, -19.28]].some((c) => Math.hypot(p[0] - c[0], p[1] - c[1]) < 0.6);
    A.fascia.add(createPolygonSlab(poly.map((p, i) => (flush(p) ? tight[i] : wide[i])), yTop - 0.05, 0.45));
  }
  {
    // mechanical penthouse, set back from the O
    const c: Vec2 = [24, -45];
    A.silver.box(14, 3.2, 10, c[0], yTop + 1.9, c[1], 1, 0);
    A.fascia.box(14.6, 0.3, 10.6, c[0], yTop + 3.6, c[1], 1, 0);
    // The square block toward Milas stands a little proud of the rest (2025 aerial)
    // and carries a storey of zinc louvres under a wide thin roof, with twin tall flues (walking-tour video)
    {
      const [hx, hz, nx, nz, w, h] = [18.8, -8.9, 0.607, -0.795, 18.6, 3.0];
      A.slate.box(w - 0.3, h, w - 0.3, hx, yTop + 0.4 + h / 2, hz, nx, nz);
      for (const [ax, az] of [[nx, nz], [-nx, -nz], [-nz, nx], [nz, -nx]]) {
        for (let y = 0.3; y < h - 0.1; y += 0.3) skin.box(slateMat, w, 0.1, 0.16, hx + ax * (w / 2 - 0.08), yTop + 0.4 + y, hz + az * (w / 2 - 0.08), ax, az);
        for (let k = -3; k <= 3; k++) skin.box(slateMat, 0.14, h, 0.2, hx + ax * (w / 2 - 0.07) - az * k * (w / 6.1), yTop + 0.4 + h / 2, hz + az * (w / 2 - 0.07) + ax * k * (w / 6.1), ax, az);
      }
      A.fascia.box(w + 2.2, 0.35, w + 2.2, hx, yTop + h + 0.55, hz, nx, nz);
      A.roof.box(w + 1.6, 0.12, w + 1.6, hx, yTop + h + 0.78, hz, nx, nz);
      for (const k of [-0.7, 0.7]) {
        const f = new THREE.CylinderGeometry(0.3, 0.3, 3.4, 12);
        f.translate(hx + nx * 3 - nz * k, yTop + h + 2.3, hz + nz * 3 + nx * k);
        A.silver.add(f);
      }
    }
    // Four cooling-tower fans in a row (2025 aerial; their height is a guess)
    for (let i = 0; i < 4; i++) {
      const [x, z] = [24.4 + i * 2.7, -66.6 + i * 2.7];
      A.silver.box(3.4, 2.2, 3.4, x, yTop + 1.8, z, 0.707, 0.707);
      const ring = new THREE.CylinderGeometry(1.35, 1.35, 0.5, 20);
      ring.translate(x, yTop + 3.1, z);
      A.fascia.add(ring);
    }
    // plant wing: raised block and twin stainless flues
    const pw: Vec2 = [37, -70];
    skin.box(buffMat, 12, 3.0, 9, pw[0], yTop + 1.5, pw[1], 0.72, -0.69);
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
  add(A.curtain.mesh(curtainMat));
  add(A.glass.mesh(glassMat));
  add(A.slate.mesh(slateMat));
  add(A.plant.mesh(plantMat), false);
  add(A.fascia.mesh(shared.fascia));
  add(A.silver.mesh(shared.silver));
  add(A.door.mesh(shared.door), false);
  add(A.roof.mesh(roofDeck));
  add(A.canopy.mesh(ctx.roofMat('#e4e4df', 0.7, 0.05)));
  skin.build(g);
  // Where the floors are, for the rooms behind the glass
  const dormY = groundOut(dorm, 0.3, 2.5) + 0.15;
  g.userData.inside = { floors: [Math.min(dormY, yMain - 3.4), yMain + 0.02, yMain + 4.45, yMain + 8.9], top: yTop - 0.3, outline: poly };
  return g;
};

