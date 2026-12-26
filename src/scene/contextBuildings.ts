import * as THREE from 'three';
import type { BuildingData, Vec2 } from '../types';
import { CampusGeo, convexHull, mulberry32, pointInPolygon } from './geo';
import type { FacadeTextureSet } from './textures';
import { ensureClockwiseXZ, offsetPolygonOutward, signedAreaXZ } from './landmarks/util';

/**
 * Non-Olin context buildings (Babson, the Great Plain Ave houses, neighbours, the rink, the gym).
 *
 * Every building is written straight into a handful of shared, merged geometries, one per material:
 * one wall atlas (vertex-tinted), four roof materials, and one trim material (plinths, doors, stoops,
 * canopies, chimneys, fascias). About 70 buildings end up as 6 meshes.
 *
 * Research (Dec 2026, photos on babson.edu and Wikimedia Commons):
 * - Keith, Pietz, McCullough, Putney: 1970s 3-4 storey dark red-brown brick blocks, flat roofs, tall punched
 *   windows with window AC units, stair bays.
 * - Mandell Family Hall (2006): 5 storeys, red brick, white-framed windows, white coping, flat roof, white canopy.
 * - Van Winkle Hall, Coleman Hall: neo-Georgian red brick with buff stone bands, white trim and bays, grey slate
 *   hipped roofs, white entrance portico.
 * - Babson Skating Center: cream vertical-rib metal panels over a red brick base, green trim, low-pitched gable
 *   with the entrance under the gable end and a green canopy over the doors.
 * - Neighbour houses and the Olin-owned houses on Great Plain Ave (Edison, Tesla, Curie, DaVinci, Curtis are
 *   street-numbered houses): New England Colonials and Capes, wood clapboard, dark asphalt shingle roofs.
 */

export interface ContextDeps {
  wallMat: (tex: FacadeTextureSet, roughness: number, nightGlow: number, side?: THREE.Side) => THREE.MeshStandardMaterial;
  roofMat: (hex: string, roughness?: number, metalness?: number, map?: THREE.Texture) => THREE.MeshStandardMaterial;
}

export type Kind = 'house' | 'shed' | 'brick70' | 'brickModern' | 'brickGeorgian' | 'gothic' | 'glass' | 'concrete' | 'rink' | 'commercial';
export type RoofKind = 'gable' | 'hip' | 'insetHip' | 'flat';

/** A researched look for one building; whatever is left out falls back to the kind's defaults. */
export interface BuildingStyle {
  kind: Kind;
  storeys: number;
  storeyH?: number;
  roof?: RoofKind;
  pitch?: number;
  tint?: string;
  /** 0 grey shingle, 1 brown shingle, 2 slate, 3 flat/metal */
  roofMat?: 0 | 1 | 2 | 3;
  /** The entrance is modelled by hand (regionLandmarks.ts): only the door leaves are drawn here */
  plainDoor?: boolean;
  /** Windows are modelled by hand (regionLandmarks.ts): plain walls here */
  blank?: boolean;
  /** The ground floor is level with the ground at this point, not with the average round the walls */
  level?: Vec2;
}

/** A building outside the original campus data can carry its own look, door positions and courtyards. */
export interface ContextBuilding extends BuildingData {
  style?: BuildingStyle;
  doors?: Vec2[];
  holes?: Vec2[][];
}

const STOREY_ROW: Partial<Record<Kind, number>> = { brick70: 2, brickModern: 4, brickGeorgian: 4, gothic: 8, glass: 10, concrete: 12 };

interface Style {
  kind: Kind;
  storeys: number;
  storeyH: number;
  roof: RoofKind;
  pitch: number; // rise / run
  tint: THREE.Color;
  roofMat: 0 | 1 | 2 | 3; // shingle grey, shingle brown, slate, flat/metal
}

// ---------------------------------------------------------------- wall atlas (14 rows of 128 px)
const ROWS = 14;
const ROW = {
  houseStorey: 0, housePlain: 1,
  brick70Storey: 2, brick70Plain: 3,
  georgianStorey: 4, georgianPlain: 5,
  commBrick: 6, commPanel: 7,
  gothicStorey: 8, gothicPlain: 9,
  glassStorey: 10, glassPlain: 11,
  concreteStorey: 12, concretePlain: 13,
};
/** Nominal bay width in metres for each storey row (the atlas row holds 2 bays). */
const BAY: Record<number, number> = { 0: 3.2, 1: 3.2, 2: 3.4, 3: 3.4, 4: 3.0, 5: 3.0, 6: 4, 7: 3, 8: 2.9, 9: 2.9, 10: 3.0, 11: 3.0, 12: 3.4, 13: 3.4 };

function rowV(r: number): [number, number] {
  const pad = 2 / (128 * ROWS);
  return [1 - (r + 1) / ROWS + pad, 1 - r / ROWS - pad];
}

function drawBrick(ctx: CanvasRenderingContext2D, y0: number, h: number, base: [number, number, number], rng: () => number) {
  ctx.fillStyle = `rgb(${base[0] - 30},${base[1] - 22},${base[2] - 18})`;
  ctx.fillRect(0, y0, 256, h);
  for (let y = 0; y < h; y += 3) {
    const off = (y / 3) % 2 ? 4 : 0;
    for (let x = -off; x < 256; x += 8) {
      const j = (rng() - 0.5) * 26;
      ctx.fillStyle = `rgb(${base[0] + j | 0},${base[1] + j * 0.6 | 0},${base[2] + j * 0.5 | 0})`;
      ctx.fillRect(x, y0 + y, 7, 2);
    }
  }
}

function createContextAtlas(): FacadeTextureSet {
  const W = 256;
  const H = 128 * ROWS;
  const rng = mulberry32(4242);
  const a = document.createElement('canvas');
  a.width = W;
  a.height = H;
  const c = a.getContext('2d')!;
  const e = document.createElement('canvas');
  e.width = W;
  e.height = H;
  const ec = e.getContext('2d')!;
  ec.fillStyle = '#000';
  ec.fillRect(0, 0, W, H);
  const glass = '#5d7486';
  const lit = (x: number, y: number, w: number, h: number, bay: number) => {
    ec.fillStyle = bay === 0 ? '#ffd592' : '#4a3a22';
    ec.fillRect(x, y, w, h);
  };

  // Rows 0/1: white clapboard (tinted per house by vertex colour), 6-over-6 windows with dark shutters
  for (const r of [0, 1]) {
    const y0 = r * 128;
    c.fillStyle = '#f3f1ea';
    c.fillRect(0, y0, W, 128);
    for (let y = 0; y < 128; y += 5.5) {
      c.fillStyle = 'rgba(0,0,0,0.13)';
      c.fillRect(0, y0 + y, W, 1.2);
      c.fillStyle = 'rgba(255,255,255,0.5)';
      c.fillRect(0, y0 + y + 1.2, W, 0.8);
    }
  }
  for (let bay = 0; bay < 2; bay++) {
    const cx = 64 + bay * 128;
    const ww = 36;
    const wh = 64;
    const wy = 128 - 34 - wh;
    c.fillStyle = '#2b3336';
    c.fillRect(cx - ww / 2 - 17, wy, 13, wh);
    c.fillRect(cx + ww / 2 + 4, wy, 13, wh);
    c.fillStyle = '#ffffff';
    c.fillRect(cx - ww / 2 - 4, wy - 6, ww + 8, wh + 10);
    c.fillStyle = glass;
    c.fillRect(cx - ww / 2, wy, ww, wh);
    lit(cx - ww / 2, wy, ww, wh, bay);
    c.fillStyle = '#f6f6f2';
    c.fillRect(cx - ww / 2, wy + wh / 2 - 2, ww, 4);
    for (const fx of [1 / 3, 2 / 3]) c.fillRect(cx - ww / 2 + ww * fx - 1, wy, 2, wh);
    for (const fy of [1 / 6, 2 / 6, 4 / 6, 5 / 6]) c.fillRect(cx - ww / 2, wy + wh * fy - 1, ww, 2);
  }

  // Rows 2/3: 1970s Babson dark red-brown brick, tall dark-framed windows, window AC units
  drawBrick(c, 256, 256, [124, 66, 50], rng);
  for (let bay = 0; bay < 2; bay++) {
    const cx = 64 + bay * 128;
    const ww = 40;
    const wh = 70;
    const wy = 256 + 128 - 26 - wh;
    c.fillStyle = '#3a2f29';
    c.fillRect(cx - ww / 2 - 3, wy - 3, ww + 6, wh + 6);
    c.fillStyle = glass;
    c.fillRect(cx - ww / 2, wy, ww, wh);
    lit(cx - ww / 2, wy, ww, wh, bay);
    c.fillStyle = '#3a2f29';
    c.fillRect(cx - ww / 2, wy + wh * 0.42, ww, 3);
    c.fillRect(cx - 1, wy + wh * 0.42, 3, wh * 0.58);
    if (bay === 1) {
      c.fillStyle = '#cfcfca';
      c.fillRect(cx - 12, wy + 4, 24, 13);
      ec.fillStyle = '#000';
      ec.fillRect(cx - 12, wy + 4, 24, 13);
    }
    c.fillStyle = '#9b958a';
    c.fillRect(cx - ww / 2 - 4, wy + wh + 3, ww + 8, 4);
  }

  // Rows 4/5: neo-Georgian / modern red brick, buff stone bands, white-framed windows
  drawBrick(c, 512, 256, [160, 82, 60], rng);
  c.fillStyle = '#d8ccae';
  c.fillRect(0, 512 + 128 - 14, W, 6);
  for (let bay = 0; bay < 2; bay++) {
    const cx = 64 + bay * 128;
    const ww = 52;
    const wh = 72;
    const wy = 512 + 128 - 20 - wh;
    c.fillStyle = '#d8ccae';
    c.fillRect(cx - ww / 2 - 6, wy - 9, ww + 12, 7);
    c.fillStyle = '#f2f1ec';
    c.fillRect(cx - ww / 2 - 3, wy - 3, ww + 6, wh + 6);
    c.fillStyle = glass;
    c.fillRect(cx - ww / 2, wy, ww, wh);
    lit(cx - ww / 2, wy, ww, wh, bay);
    c.fillStyle = '#f2f1ec';
    c.fillRect(cx - 1.5, wy, 3, wh);
    c.fillRect(cx - ww / 2, wy + wh * 0.5 - 1.5, ww, 3);
  }

  // Row 6: commercial red brick base; row 7: cream vertical-rib metal panel
  drawBrick(c, 768, 128, [150, 80, 64], rng);
  c.fillStyle = '#ece7d3';
  c.fillRect(0, 896, W, 128);
  for (let x = 0; x < W; x += 8) {
    c.fillStyle = 'rgba(0,0,0,0.14)';
    c.fillRect(x, 896, 1.5, 128);
    c.fillStyle = 'rgba(255,255,255,0.45)';
    c.fillRect(x + 1.5, 896, 1, 128);
  }

  // Rows 8/9: Collegiate Gothic, red brick with limestone-framed leaded casements in pairs (Wellesley's older halls)
  drawBrick(c, 1024, 256, [146, 78, 62], rng);
  c.fillStyle = '#cfc4a8';
  c.fillRect(0, 1024 + 128 - 8, W, 5);
  for (let bay = 0; bay < 2; bay++) {
    const cx = 64 + bay * 128;
    const ww = 62;
    const wh = 74;
    const wy = 1024 + 128 - 22 - wh;
    c.fillStyle = '#d3c8ad';
    c.fillRect(cx - ww / 2 - 7, wy - 7, ww + 14, wh + 14);
    c.fillStyle = '#4f6271';
    c.fillRect(cx - ww / 2, wy, ww, wh);
    lit(cx - ww / 2, wy, ww, wh, bay);
    c.strokeStyle = 'rgba(30,34,38,0.55)';
    c.lineWidth = 1;
    for (let x = cx - ww / 2 + 7; x < cx + ww / 2; x += 8) { c.beginPath(); c.moveTo(x, wy); c.lineTo(x, wy + wh); c.stroke(); }
    for (let y = wy + 9; y < wy + wh; y += 10) { c.beginPath(); c.moveTo(cx - ww / 2, y); c.lineTo(cx + ww / 2, y); c.stroke(); }
    c.fillStyle = '#d3c8ad';
    c.fillRect(cx - 3, wy, 6, wh);
    c.fillRect(cx - ww / 2, wy + 22, ww, 4);
  }

  // Rows 10/11: glass curtain wall with pale mullions; its plain row is a metal spandrel
  c.fillStyle = '#7f97a4';
  c.fillRect(0, 1280, W, 128);
  for (let i = 0; i < 4; i++) {
    c.fillStyle = ['#8ea6b2', '#728b99', '#869eab', '#7a93a0'][i];
    c.fillRect(i * 64, 1280, 64, 104);
    lit(i * 64 + 3, 1284, 58, 96, i % 2);
    c.fillStyle = '#dfe3e2';
    c.fillRect(i * 64 - 2, 1280, 4, 128);
  }
  c.fillStyle = '#5c6a72';
  c.fillRect(0, 1384, W, 24);
  c.fillStyle = '#dfe3e2';
  c.fillRect(0, 1380, W, 4);
  c.fillRect(0, 1330, W, 3);
  c.fillStyle = '#8a9196';
  c.fillRect(0, 1408, W, 128);
  for (let x = 0; x < W; x += 32) { c.fillStyle = 'rgba(0,0,0,0.18)'; c.fillRect(x, 1408, 2, 128); }

  // Rows 12/13: cast concrete or pale stone with deep dark windows (tinted per building)
  c.fillStyle = '#d6d1c6';
  c.fillRect(0, 1536, W, 256);
  for (let i = 0; i < 1500; i++) {
    c.fillStyle = rng() < 0.5 ? 'rgba(80,74,64,0.07)' : 'rgba(255,255,255,0.08)';
    c.fillRect(rng() * W, 1536 + rng() * 256, 3, 2);
  }
  for (let y = 1536; y < 1792; y += 32) { c.fillStyle = 'rgba(70,64,54,0.2)'; c.fillRect(0, y, W, 1); }
  for (let bay = 0; bay < 2; bay++) {
    const cx = 64 + bay * 128;
    c.fillStyle = '#8f8a7f';
    c.fillRect(cx - 41, 1536 + 26, 82, 78);
    c.fillStyle = '#4c5d69';
    c.fillRect(cx - 37, 1536 + 32, 74, 70);
    lit(cx - 37, 1536 + 32, 74, 70, bay);
    c.fillStyle = '#6d6a63';
    c.fillRect(cx - 1.5, 1536 + 32, 3, 70);
  }

  const mk = (cv: HTMLCanvasElement) => {
    const t = new THREE.CanvasTexture(cv);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.ClampToEdgeWrapping;
    t.anisotropy = 8;
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  return { map: mk(a), emissiveMap: mk(e) };
}

function createShingleTexture(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 128;
  cv.height = 128;
  const c = cv.getContext('2d')!;
  const rng = mulberry32(77);
  for (let y = 0; y < 128; y += 12) {
    const off = (y / 12) % 2 ? 10 : 0;
    for (let x = -off; x < 128; x += 20) {
      const g = 200 + rng() * 55;
      c.fillStyle = `rgb(${g},${g},${g})`;
      c.fillRect(x, y, 20, 12);
      c.fillStyle = 'rgba(0,0,0,0.25)';
      c.fillRect(x, y, 1, 12);
    }
    c.fillStyle = 'rgba(0,0,0,0.35)';
    c.fillRect(0, y + 10, 128, 2);
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ---------------------------------------------------------------- merged geometry builder
class Batch {
  pos: number[] = [];
  nor: number[] = [];
  uv: number[] = [];
  col: number[] = [];
  private v = new THREE.Vector3();
  private w = new THREE.Vector3();

  /** Adds a flat-shaded triangle; if `want` is given the winding is flipped so the normal points along it. */
  tri(a: number[], b: number[], c: number[], ua: number[], ub: number[], uc: number[], color: THREE.Color, want?: number[]) {
    this.v.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    this.w.set(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
    const n = this.v.cross(this.w).normalize();
    if (want && n.x * want[0] + n.y * want[1] + n.z * want[2] < 0) {
      [b, c] = [c, b];
      [ub, uc] = [uc, ub];
      n.negate();
    }
    for (const [p, t] of [[a, ua], [b, ub], [c, uc]]) {
      this.pos.push(p[0], p[1], p[2]);
      this.nor.push(n.x, n.y, n.z);
      this.uv.push(t[0], t[1]);
      this.col.push(color.r, color.g, color.b);
    }
  }

  quad(a: number[], b: number[], c: number[], d: number[], ua: number[], ub: number[], uc: number[], ud: number[], color: THREE.Color, want?: number[]) {
    this.tri(a, b, c, ua, ub, uc, color, want);
    this.tri(a, c, d, ua, uc, ud, color, want);
  }

  /** Box of size (w, h, d), bottom-centre at (x, y, z), local +Z turned to face (nx, nz). */
  box(w: number, h: number, d: number, x: number, y: number, z: number, nx: number, nz: number, color: THREE.Color) {
    const g = new THREE.BoxGeometry(w, h, d).toNonIndexed();
    g.rotateY(Math.atan2(nx, nz));
    g.translate(x, y + h / 2, z);
    const p = g.attributes.position.array;
    const n = g.attributes.normal.array;
    const u = g.attributes.uv.array;
    for (let i = 0; i < p.length / 3; i++) {
      this.pos.push(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]);
      this.nor.push(n[i * 3], n[i * 3 + 1], n[i * 3 + 2]);
      this.uv.push(u[i * 2], u[i * 2 + 1]);
      this.col.push(color.r, color.g, color.b);
    }
    g.dispose();
  }

  build(): THREE.BufferGeometry | null {
    if (!this.pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeBoundingSphere();
    return g;
  }
}

// ---------------------------------------------------------------- footprint analysis
interface Frame {
  cx: number;
  cz: number;
  ex: number; // long-ish axis unit vector (x, z)
  ez: number;
  halfU: number;
  halfV: number;
  area: number;
}

function toLocal(f: Frame, [x, z]: Vec2): Vec2 {
  const dx = x - f.cx;
  const dz = z - f.cz;
  return [dx * f.ex + dz * f.ez, -dx * f.ez + dz * f.ex];
}
function toWorld(f: Frame, [u, v]: Vec2): Vec2 {
  return [f.cx + u * f.ex - v * f.ez, f.cz + u * f.ez + v * f.ex];
}

/** Minimum-area oriented bounding rectangle (rotating calipers over the hull). */
function orientedFrame(poly: Vec2[]): Frame {
  const hull = convexHull(poly);
  let best: Frame | null = null;
  for (let i = 0; i < hull.length; i++) {
    const [x0, z0] = hull[i];
    const [x1, z1] = hull[(i + 1) % hull.length];
    const len = Math.hypot(x1 - x0, z1 - z0);
    if (len < 1e-6) continue;
    const ex = (x1 - x0) / len;
    const ez = (z1 - z0) / len;
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const [x, z] of hull) {
      const u = x * ex + z * ez;
      const v = -x * ez + z * ex;
      u0 = Math.min(u0, u); u1 = Math.max(u1, u);
      v0 = Math.min(v0, v); v1 = Math.max(v1, v);
    }
    const area = (u1 - u0) * (v1 - v0);
    if (!best || area < best.area) {
      const um = (u0 + u1) / 2;
      const vm = (v0 + v1) / 2;
      best = { cx: um * ex - vm * ez, cz: um * ez + vm * ex, ex, ez, halfU: (u1 - u0) / 2, halfV: (v1 - v0) / 2, area };
    }
  }
  const f = best!;
  // Make u the long axis
  if (f.halfV > f.halfU) return { ...f, ex: -f.ez, ez: f.ex, halfU: f.halfV, halfV: f.halfU };
  return f;
}

interface Rect { u0: number; u1: number; v0: number; v1: number }

/**
 * For near-rectilinear footprints: snaps the outline to the frame axes and covers it with up to 4 rectangles
 * (each gets its own gable, so L and T plans read as cross-gabled houses). Returns null if not rectilinear.
 */
function rectilinearCover(poly: Vec2[], f: Frame): { local: Vec2[]; rects: Rect[]; caps: Rect[] } | null {
  const L = poly.map((p) => toLocal(f, p));
  for (let i = 0; i < L.length; i++) {
    const [u0, v0] = L[i];
    const [u1, v1] = L[(i + 1) % L.length];
    const len = Math.hypot(u1 - u0, v1 - v0);
    if (len < 1.0) continue;
    const ang = Math.abs(Math.atan2(v1 - v0, u1 - u0)) % (Math.PI / 2);
    const dev = Math.min(ang, Math.PI / 2 - ang);
    if (dev > (12 * Math.PI) / 180) return null;
  }
  const cluster = (vals: number[]) => {
    const s = [...vals].sort((a, b) => a - b);
    const groups: number[][] = [];
    for (const v of s) {
      const g = groups[groups.length - 1];
      if (g && v - g[g.length - 1] < 0.9) g.push(v);
      else groups.push([v]);
    }
    const means = groups.map((g) => g.reduce((a, b) => a + b, 0) / g.length);
    return { means, snap: (v: number) => means.reduce((b, m) => (Math.abs(m - v) < Math.abs(b - v) ? m : b), means[0]) };
  };
  const cu = cluster(L.map((p) => p[0]));
  const cv = cluster(L.map((p) => p[1]));
  // Snap and turn the outline into axis-aligned steps
  const snapped: Vec2[] = [];
  for (let i = 0; i < L.length; i++) {
    const p: Vec2 = [cu.snap(L[i][0]), cv.snap(L[i][1])];
    const q: Vec2 = [cu.snap(L[(i + 1) % L.length][0]), cv.snap(L[(i + 1) % L.length][1])];
    const last = snapped[snapped.length - 1];
    if (!last || last[0] !== p[0] || last[1] !== p[1]) snapped.push(p);
    if (p[0] !== q[0] && p[1] !== q[1]) snapped.push([q[0], p[1]]); // diagonal leftovers become a step
  }
  // Remove duplicates/collinear points
  let out = snapped.filter((p, i) => {
    const q = snapped[(i + 1) % snapped.length];
    return p[0] !== q[0] || p[1] !== q[1];
  });
  out = out.filter((p, i) => {
    const a = out[(i - 1 + out.length) % out.length];
    const b = out[(i + 1) % out.length];
    return !((a[0] === p[0] && p[0] === b[0]) || (a[1] === p[1] && p[1] === b[1]));
  });
  if (out.length < 4 || Math.abs(signedAreaXZ(out)) < 4) return null;
  if (signedAreaXZ(out) < 0) out.reverse();

  const us = cu.means;
  const vs = cv.means;
  const nu = us.length - 1;
  const nv = vs.length - 1;
  if (nu < 1 || nv < 1 || nu > 14 || nv > 14) return null;
  const filled: boolean[][] = [];
  for (let i = 0; i < nu; i++) {
    filled.push([]);
    for (let j = 0; j < nv; j++) filled[i].push(pointInPolygon((us[i] + us[i + 1]) / 2, (vs[j] + vs[j + 1]) / 2, out));
  }
  const covered = filled.map((r) => r.map(() => false));
  const rects: Rect[] = [];
  const caps: Rect[] = [];
  for (let iter = 0; iter < 12; iter++) {
    let best: { i0: number; i1: number; j0: number; j1: number; score: number } | null = null;
    for (let i0 = 0; i0 < nu; i0++)
      for (let i1 = i0; i1 < nu; i1++)
        for (let j0 = 0; j0 < nv; j0++)
          for (let j1 = j0; j1 < nv; j1++) {
            let ok = true;
            let fresh = 0;
            for (let i = i0; i <= i1 && ok; i++)
              for (let j = j0; j <= j1; j++) {
                if (!filled[i][j]) { ok = false; break; }
                if (!covered[i][j]) fresh += (us[i + 1] - us[i]) * (vs[j + 1] - vs[j]);
              }
            if (!ok || fresh <= 0) continue;
            const w = Math.min(us[i1 + 1] - us[i0], vs[j1 + 1] - vs[j0]);
            const score = fresh + (w > 3 ? 0 : -1000);
            if (!best || score > best.score) best = { i0, i1, j0, j1, score };
          }
    if (!best) break;
    for (let i = best.i0; i <= best.i1; i++) for (let j = best.j0; j <= best.j1; j++) covered[i][j] = true;
    const r = { u0: us[best.i0], u1: us[best.i1 + 1], v0: vs[best.j0], v1: vs[best.j1 + 1] };
    const w = Math.min(r.u1 - r.u0, r.v1 - r.v0);
    if (w > 2.5 && rects.length < 4) rects.push(r);
    else caps.push(r);
  }
  if (!rects.length) return null;
  return { local: out, rects, caps };
}

function polyIsSimpleSameOrientation(orig: Vec2[], inset: Vec2[]): boolean {
  if (signedAreaXZ(inset) <= 1) return false;
  const n = inset.length;
  for (let i = 0; i < n; i++) {
    const a = orig[i], b = orig[(i + 1) % n];
    const p = inset[i], q = inset[(i + 1) % n];
    if ((b[0] - a[0]) * (q[0] - p[0]) + (b[1] - a[1]) * (q[1] - p[1]) <= 0) return false;
  }
  const cross = (o: Vec2, a: Vec2, b: Vec2) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  for (let i = 0; i < n; i++)
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const a = inset[i], b = inset[(i + 1) % n], c = inset[j], d = inset[(j + 1) % n];
      if (cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0) return false;
    }
  return true;
}

// ---------------------------------------------------------------- styles
const HOUSE_COLOURS = ['#f4f2ea', '#f4f2ea', '#f1eee4', '#c3c6c2', '#a9aeac', '#ecdca2', '#e3cf8c', '#9fb2c4', '#7f93a6', '#aab59c', '#d2c2a4'];
const BRICK_STYLES: Record<string, Partial<Style>> = {
  'Keith Hall': { kind: 'brick70', storeys: 4 },
  'Pietz Hall': { kind: 'brick70', storeys: 4 },
  'Putney Hall': { kind: 'brick70', storeys: 4 },
  'McCullough Hall': { kind: 'brick70', storeys: 3 },
  'Mandell Family Hall': { kind: 'brickModern', storeys: 5 },
  'Van Winkle Hall': { kind: 'brickGeorgian', storeys: 3 },
  'Coleman Hall': { kind: 'brickGeorgian', storeys: 4 },
};

function styleFor(b: ContextBuilding, rng: () => number, f: Frame): Style {
  const white = new THREE.Color('#ffffff');
  if (b.style) {
    const q = b.style;
    const pitched = q.kind === 'brickGeorgian' || q.kind === 'gothic' || q.kind === 'house';
    const roof = q.roof ?? (q.kind === 'house' ? 'gable' : pitched ? 'insetHip' : q.kind === 'rink' ? 'gable' : 'flat');
    return {
      kind: q.kind, storeys: q.storeys, storeyH: q.storeyH ?? (q.kind === 'house' ? 2.9 : q.kind === 'gothic' ? 3.4 : 3.6),
      roof, pitch: q.pitch ?? (q.kind === 'gothic' ? 1.0 : q.kind === 'rink' ? 0.2 : 0.7), tint: q.tint ? new THREE.Color(q.tint) : white,
      roofMat: q.roofMat ?? (roof === 'flat' ? 3 : q.kind === 'house' ? 0 : 2),
    };
  }
  const named = BRICK_STYLES[b.name];
  if (named) {
    const georgian = named.kind === 'brickGeorgian';
    return {
      kind: named.kind!, storeys: named.storeys!, storeyH: named.kind === 'brickModern' ? 3.2 : 3.0,
      roof: georgian ? 'insetHip' : 'flat', pitch: 0.75, tint: white, roofMat: georgian ? 2 : 3,
    };
  }
  if (b.category === 'babson_arena') {
    return { kind: 'rink', storeys: 1, storeyH: 8.0, roof: 'gable', pitch: 0.2, tint: white, roofMat: 3 };
  }
  if (b.category === 'neighbor_commercial') {
    return { kind: 'commercial', storeys: 1, storeyH: 8.5, roof: 'flat', pitch: 0, tint: new THREE.Color('#d9d6cc'), roofMat: 3 };
  }
  if (b.category === 'babson' && b.area > 600) {
    // 9 Map Hill Drive: recent Babson residence hall, modern red brick (inferred from Babson's newer halls)
    return { kind: 'brickModern', storeys: 4, storeyH: 3.1, roof: 'flat', pitch: 0, tint: white, roofMat: 3 };
  }
  const tint = new THREE.Color(HOUSE_COLOURS[Math.floor(rng() * HOUSE_COLOURS.length)]);
  const roofMat = rng() < 0.72 ? 0 : 1;
  if (b.area < 70 || b.category === 'shed') {
    const barn = rng() < 0.2;
    return { kind: 'shed', storeys: 1, storeyH: 2.8, roof: 'gable', pitch: 0.6, tint: barn ? new THREE.Color('#9a4b3c') : tint, roofMat };
  }
  // Houses (neighbours, Olin's Great Plain Ave houses, Babson-owned houses)
  const long = f.halfU / Math.max(0.5, f.halfV) > 3.5;
  let storeys = b.category === 'olin_south' ? Math.max(1, Math.min(3, b.levels)) : 2;
  const r = rng();
  if (long) storeys = 1;
  else if (b.category !== 'olin_south' && r < 0.22) storeys = 1; // Cape
  const cape = storeys === 1 && !long;
  const roof: RoofKind = !cape && r > 0.88 ? 'hip' : 'gable';
  return { kind: 'house', storeys, storeyH: 2.8, roof, pitch: cape ? 0.95 : storeys >= 3 ? 0.5 : 0.62, tint, roofMat };
}

const C = (hex: string) => new THREE.Color(hex);
const TRIM = {
  white: C('#f2f0ea'), plinth: C('#b4ad9f'), stone: C('#bdb8ae'), brick: C('#7b3f31'), green: C('#2f6a45'),
  doorGlass: C('#33414c'), bronze: C('#3d3631'), dark: C('#2b2f33'),
};
const DOOR_COLOURS = ['#1f2a33', '#6e1f1f', '#2b3d2a', '#f1efe8', '#1d2f4a', '#3b3b3b'];

// ---------------------------------------------------------------- builder
/** The materials every context building shares. Make one and hand it to every {@link buildContextBuildings} call. */
export class ContextMaterials {
  readonly wall: THREE.MeshStandardMaterial;
  readonly roofs: THREE.MeshStandardMaterial[];
  readonly trim: THREE.MeshStandardMaterial;

  constructor(deps: ContextDeps) {
    this.wall = deps.wallMat(createContextAtlas(), 0.85, 0.5);
    this.wall.vertexColors = true;
    const shingle = createShingleTexture();
    this.roofs = [
      deps.roofMat('#4a4d52', 0.9, 0.02, shingle),
      deps.roofMat('#4b3f38', 0.9, 0.02, shingle),
      deps.roofMat('#59606a', 0.75, 0.08, shingle),
      deps.roofMat('#777b7e', 0.85, 0.1),
    ];
    this.trim = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0.05 });
  }
}

export function buildContextBuildings(
  geo: CampusGeo,
  buildings: ContextBuilding[],
  mats: ContextMaterials,
  roads: readonly { points: Vec2[] }[] = geo.data.roads
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'contextBuildings';
  const wallMaterial = mats.wall;
  const roofMats = mats.roofs;
  const trimMaterial = mats.trim;

  const walls = new Batch();
  const roofs = [new Batch(), new Batch(), new Batch(), new Batch()];
  const trim = new Batch();

  // Road sample points, to turn each main door toward the street
  const roadPts: Vec2[] = [];
  for (const r of roads) {
    for (let i = 0; i + 1 < r.points.length; i++) {
      const [ax, az] = r.points[i];
      const [bx, bz] = r.points[i + 1];
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 8));
      for (let k = 0; k < n; k++) roadPts.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
    }
  }

  for (const b of buildings) {
    try {
      buildOne(b);
    } catch (err) {
      console.error(`Context building ${b.name || b.id} failed`, err);
    }
  }

  function buildOne(b: ContextBuilding) {
    const poly0 = ensureClockwiseXZ(b.polygon);
    if (poly0.length < 3) return;
    const rng = mulberry32(Number(b.id) % 2147483647 || 1);
    const f = orientedFrame(poly0);
    const st = styleFor(b, rng, f);

    // Footprint and roof plan
    let wallPoly = poly0;
    let rects: Rect[] = [];
    let caps: Rect[] = [];
    let roof = st.roof;
    if (roof === 'gable' || roof === 'hip') {
      const cover = rectilinearCover(poly0, f);
      const rectness = Math.abs(signedAreaXZ(poly0)) / (4 * f.halfU * f.halfV);
      if (cover) {
        wallPoly = ensureClockwiseXZ(cover.local.map((p) => toWorld(f, p)));
        rects = cover.rects;
        caps = cover.caps;
      } else if (rectness > 0.78) {
        const r = { u0: -f.halfU, u1: f.halfU, v0: -f.halfV, v1: f.halfV };
        wallPoly = ensureClockwiseXZ([[r.u0, r.v0], [r.u1, r.v0], [r.u1, r.v1], [r.u0, r.v1]].map((p) => toWorld(f, p as Vec2)));
        rects = [r];
      } else {
        roof = 'insetHip';
      }
      if (st.kind === 'rink') {
        // One low gable over the whole hall; side annexes get flat caps
        const r = { u0: -f.halfU, u1: f.halfU, v0: -f.halfV, v1: f.halfV };
        rects = [r];
        caps = [];
        wallPoly = ensureClockwiseXZ([[r.u0, r.v0], [r.u1, r.v0], [r.u1, r.v1], [r.u0, r.v1]].map((p) => toWorld(f, p as Vec2)));
      }
    }

    // Levels: stand the ground floor just above the highest ground under the house (capped on steep lots)
    let gMin = Infinity, gMax = -Infinity, gSum = 0;
    for (const [x, z] of wallPoly) {
      const g = geo.getElevation(x, z);
      gMin = Math.min(gMin, g); gMax = Math.max(gMax, g); gSum += g;
    }
    const gAvg = gSum / wallPoly.length;
    const small = st.kind === 'house' || st.kind === 'shed';
    const level = b.style?.level;
    const yBase = level ? geo.getElevation(level[0], level[1]) + 0.2 : small ? Math.min(gMax + 0.35, gMin + 1.6) : Math.min(gMax + 0.2, gAvg + 0.2);
    const yEave = yBase + st.storeys * st.storeyH;
    const parapet = roof === 'flat' ? (st.kind === 'commercial' ? 1.0 : 0.6) : 0;
    const yTop = yEave + parapet;

    // Plinth (foundation) sides
    const n = wallPoly.length;
    for (let i = 0; i < n && small; i++) {
      const [x0, z0] = wallPoly[i];
      const [x1, z1] = wallPoly[(i + 1) % n];
      const nx = z1 - z0, nz = -(x1 - x0);
      trim.quad([x0, gMin - 1.5, z0], [x1, gMin - 1.5, z1], [x1, yBase + 0.02, z1], [x0, yBase + 0.02, z0], [0, 0], [1, 0], [1, 1], [0, 1], TRIM.plinth, [nx, 0, nz]);
    }

    // Walls: bands of atlas rows, whole bays per edge so windows never get cut at corners
    const bands: { row: number; h: number; windows: boolean }[] = [];
    if (st.kind === 'house' || st.kind === 'shed') {
      for (let s = 0; s < st.storeys; s++) bands.push({ row: st.kind === 'shed' ? ROW.housePlain : ROW.houseStorey, h: st.storeyH, windows: st.kind !== 'shed' });
    } else if (STOREY_ROW[st.kind] !== undefined) {
      const row = STOREY_ROW[st.kind]!;
      for (let s = 0; s < st.storeys; s++) bands.push({ row, h: st.storeyH, windows: true });
      if (parapet) bands.push({ row: row + 1, h: parapet, windows: false });
    } else {
      bands.push({ row: ROW.commBrick, h: 2.6, windows: false });
      bands.push({ row: ROW.commPanel, h: st.storeys * st.storeyH - 2.6 + parapet, windows: false });
    }
    // Big buildings: carry the brick down to the ground on the downhill side instead of showing a tall plinth
    const yWall = small ? yBase : gMin - 0.4;
    if (!small) {
      if (!bands[0].windows) bands[0] = { ...bands[0], h: bands[0].h + yBase - yWall };
      else bands.unshift({ row: bands[0].row + 1, h: yBase - yWall, windows: false });
    }
    const tint = st.tint.clone().multiplyScalar(0.94 + rng() * 0.08);
    // Courtyard walls run the other way round, so the same outward rule faces them into the court
    const holes = roof === 'flat' || roof === 'insetHip' ? (b.holes ?? []).map((h) => ensureClockwiseXZ(h).reverse()) : [];
    const edges: [Vec2, Vec2][] = [wallPoly, ...holes].flatMap((ring) => ring.map((p, i): [Vec2, Vec2] => [p, ring[(i + 1) % ring.length]]));
    if (holes.length) roof = 'flat';
    for (const [[x0, z0], [x1, z1]] of edges) {
      const len = Math.hypot(x1 - x0, z1 - z0);
      if (len < 0.05) continue;
      const want = [z1 - z0, 0, -(x1 - x0)];
      let y = yWall;
      for (const band of bands) {
        const bay = BAY[band.row];
        const useWin = band.windows && !b.style?.blank && len > bay * 0.6;
        const row = band.windows && !useWin ? band.row + 1 : band.row;
        const uMax = useWin ? Math.max(1, Math.round(len / bay)) / 2 : len / (2 * bay);
        const off = rng() < 0.5 ? 0 : 0.5;
        const [v0, v1] = rowV(row);
        // Storey rows map exactly one storey; tall plain bands are split so brick courses keep their scale
        const parts = useWin ? 1 : Math.max(1, Math.round(band.h / 2.8));
        const ph = band.h / parts;
        for (let k = 0; k < parts; k++) {
          walls.quad([x0, y, z0], [x1, y, z1], [x1, y + ph, z1], [x0, y + ph, z0],
            [off, v0], [off + uMax, v0], [off + uMax, v1], [off, v1], tint, want);
          y += ph;
        }
      }
    }

    // Roofs
    const rb = roofs[st.roofMat];
    const roofUV = (a: number, s: number) => [a / 1.5, s / 1.5];
    if (roof === 'flat') {
      const top = offsetPolygonOutward(wallPoly, 0.12);
      const contour = top.map(([x, z]) => new THREE.Vector2(x, z));
      const tris = THREE.ShapeUtils.triangulateShape(contour, holes.map((h) => h.map(([x, z]) => new THREE.Vector2(x, z))));
      const all: Vec2[] = [...top, ...holes.flat()];
      for (const [a, bb, c] of tris) {
        const P = (k: number) => [all[k][0], yTop + 0.12, all[k][1]];
        rb.tri(P(a), P(bb), P(c), [all[a][0] / 3, all[a][1] / 3], [all[bb][0] / 3, all[bb][1] / 3], [all[c][0] / 3, all[c][1] / 3], TRIM.white, [0, 1, 0]);
      }
      for (let i = 0; i < top.length; i++) {
        const [x0, z0] = top[i];
        const [x1, z1] = top[(i + 1) % top.length];
        const copingCol = st.kind === 'brickModern' || st.kind === 'glass' ? TRIM.white : st.kind === 'brick70' ? TRIM.bronze : TRIM.stone;
        trim.quad([x0, yTop - 0.2, z0], [x1, yTop - 0.2, z1], [x1, yTop + 0.12, z1], [x0, yTop + 0.12, z0], [0, 0], [1, 0], [1, 1], [0, 1], copingCol, [z1 - z0, 0, -(x1 - x0)]);
      }
      // A few rooftop mechanical units on the big flat roofs
      if (b.area > 600) {
        const units = Math.min(4, Math.floor(b.area / 900) + 1);
        for (let k = 0; k < units; k++) {
          const [u, v] = [(rng() - 0.5) * f.halfU, (rng() - 0.5) * f.halfV * 0.6];
          const [x, z] = toWorld(f, [u, v]);
          if (!pointInPolygon(x, z, wallPoly)) continue;
          trim.box(3 + rng() * 3, 1.6, 2 + rng() * 2, x, yTop, z, f.ez, -f.ex, C('#a3a6a6'));
        }
      }
    } else if (roof === 'insetHip') {
      const over = 0.4;
      const outer = offsetPolygonOutward(wallPoly, over);
      let d = st.kind === 'brickGeorgian' || st.kind === 'gothic' ? 4.5 : Math.min(4, f.halfV * 0.9);
      let inner: Vec2[] | null = null;
      while (d > 0.9) {
        const q = offsetPolygonOutward(wallPoly, -d);
        if (polyIsSimpleSameOrientation(wallPoly, q)) { inner = q; break; }
        d *= 0.8;
      }
      const pitch = st.kind === 'house' ? 0.62 : st.pitch;
      const yLow = yEave - over * pitch;
      if (inner) {
        const yHigh = yEave + d * pitch;
        for (let i = 0; i < outer.length; i++) {
          const j = (i + 1) % outer.length;
          const a = outer[i], bq = outer[j], c = inner[j], dq = inner[i];
          const ex = bq[0] - a[0], ez = bq[1] - a[1];
          const el = Math.hypot(ex, ez) || 1;
          const along = (p: Vec2) => ((p[0] - a[0]) * ex + (p[1] - a[1]) * ez) / el;
          const slope = Math.hypot(d + over, yHigh - yLow);
          rb.quad([a[0], yLow, a[1]], [bq[0], yLow, bq[1]], [c[0], yHigh, c[1]], [dq[0], yHigh, dq[1]],
            roofUV(0, 0), roofUV(el, 0), roofUV(along(c), slope), roofUV(along(dq), slope), TRIM.white, [0, 1, 0]);
        }
        const contour = inner.map(([x, z]) => new THREE.Vector2(x, z));
        for (const [a, bb, c] of THREE.ShapeUtils.triangulateShape(contour, [])) {
          const P = (k: number) => [inner![k][0], yHigh, inner![k][1]];
          rb.tri(P(a), P(bb), P(c), [inner[a][0] / 1.5, inner[a][1] / 1.5], [inner[bb][0] / 1.5, inner[bb][1] / 1.5], [inner[c][0] / 1.5, inner[c][1] / 1.5], TRIM.white, [0, 1, 0]);
        }
      } else {
        const contour = outer.map(([x, z]) => new THREE.Vector2(x, z));
        for (const [a, bb, c] of THREE.ShapeUtils.triangulateShape(contour, [])) {
          const P = (k: number) => [outer[k][0], yEave + 0.1, outer[k][1]];
          rb.tri(P(a), P(bb), P(c), [0, 0], [1, 0], [1, 1], TRIM.white, [0, 1, 0]);
        }
      }
      // Fascia band under the eave
      for (let i = 0; i < outer.length; i++) {
        const [x0, z0] = outer[i];
        const [x1, z1] = outer[(i + 1) % outer.length];
        trim.quad([x0, yLow - 0.3, z0], [x1, yLow - 0.3, z1], [x1, yLow, z1], [x0, yLow, z0], [0, 0], [1, 0], [1, 1], [0, 1], TRIM.white, [z1 - z0, 0, -(x1 - x0)]);
      }
    } else {
      // Gable / hip per rectangle in the oriented frame
      const mainIdx = rects.reduce((bi, r, i, arr) => ((r.u1 - r.u0) * (r.v1 - r.v0) > (arr[bi].u1 - arr[bi].u0) * (arr[bi].v1 - arr[bi].v0) ? i : bi), 0);
      rects.forEach((r, idx) => {
        const alongU = r.u1 - r.u0 >= r.v1 - r.v0;
        // Work in rect coords: a = along ridge, s = across
        const ca = alongU ? (r.u0 + r.u1) / 2 : (r.v0 + r.v1) / 2;
        const cs = alongU ? (r.v0 + r.v1) / 2 : (r.u0 + r.u1) / 2;
        const La = (alongU ? r.u1 - r.u0 : r.v1 - r.v0) / 2;
        const Ws = (alongU ? r.v1 - r.v0 : r.u1 - r.u0) / 2;
        const W3 = (a: number, s: number, y: number): number[] => {
          const [x, z] = toWorld(f, alongU ? [ca + a, cs + s] : [cs + s, ca + a]);
          return [x, y, z];
        };
        const rise = Math.min(Ws * st.pitch, st.kind === 'rink' ? 6 : 7);
        const over = st.kind === 'rink' ? 0.6 : 0.35;
        const gOver = st.kind === 'rink' ? 0.4 : 0.25;
        const yR = yEave + rise;
        const yL = yEave - over * (rise / Ws);
        const hip = roof === 'hip' && idx === mainIdx;
        const slopeLen = Math.hypot(Ws + over, yR - yL);
        if (!hip) {
          for (const sg of [-1, 1]) {
            rb.quad(W3(-La - gOver, sg * (Ws + over), yL), W3(La + gOver, sg * (Ws + over), yL), W3(La + gOver, 0, yR), W3(-La - gOver, 0, yR),
              roofUV(0, 0), roofUV(2 * (La + gOver), 0), roofUV(2 * (La + gOver), slopeLen), roofUV(0, slopeLen), TRIM.white, [0, 1, 0]);
          }
          // Gable-end wall triangles (plain siding row) and white rake boards
          const plainRow = st.kind === 'rink' ? ROW.commPanel : ROW.housePlain;
          const [v0, v1] = rowV(plainRow);
          const vScale = (v1 - v0) / Math.max(rise, 3);
          for (const sg of [-1, 1]) {
            const p0 = W3(sg * La, -Ws, yEave);
            const p1 = W3(sg * La, Ws, yEave);
            const p2 = W3(sg * La, 0, yR);
            const out = W3(sg * (La + 1), 0, yEave);
            const want = [out[0] - p2[0], 0, out[2] - p2[2]];
            const uW = (2 * Ws) / (2 * BAY[plainRow]);
            walls.tri(p0, p1, p2, [0, v0], [uW, v0], [uW / 2, v0 + rise * vScale], tint, want);
            if (st.kind === 'rink') {
              // Green rake trim and a green fascia band along the gable end
              const mid = W3(sg * (La + 0.08), 0, yEave - 0.2);
              trim.box(2 * Ws, 0.4, 0.12, mid[0], mid[1], mid[2], want[0], want[2], TRIM.green);
            }
          }
        } else {
          const ridge = Math.max(0, La - Ws);
          const ao = La + over;
          const so = Ws + over;
          for (const sg of [-1, 1]) {
            rb.quad(W3(-ao, sg * so, yL), W3(ao, sg * so, yL), W3(ridge, 0, yR), W3(-ridge, 0, yR),
              roofUV(0, 0), roofUV(2 * ao, 0), roofUV(ao + ridge, slopeLen), roofUV(ao - ridge, slopeLen), TRIM.white, [0, 1, 0]);
            rb.tri(W3(sg * ao, -so, yL), W3(sg * ao, so, yL), W3(sg * ridge, 0, yR), roofUV(0, 0), roofUV(2 * so, 0), roofUV(so, slopeLen), TRIM.white, [0, 1, 0]);
          }
        }
        // Eave fascia boards along the long sides
        for (const sg of [-1, 1]) {
          const m = W3(0, sg * (Ws + over), yL - 0.22);
          const nrm = W3(0, sg * (Ws + over + 1), yL);
          trim.box(2 * (La + (hip ? over : gOver)), 0.22, 0.06, m[0], m[1], m[2], nrm[0] - m[0], nrm[2] - m[2], st.kind === 'rink' ? TRIM.green : TRIM.white);
        }
        // Chimney on the main house roof
        if (st.kind === 'house' && idx === mainIdx && rng() < 0.65) {
          const a = (rng() < 0.5 ? -1 : 1) * La * (0.35 + rng() * 0.3);
          const p = W3(a, Ws * 0.25, yEave);
          trim.box(0.9, rise + 1.1, 0.7, p[0], p[1], p[2], f.ex, f.ez, TRIM.brick);
        }
      });
      // Flat caps over leftover sliver cells (porches, small jogs)
      for (const r of caps) {
        const pts: Vec2[] = [[r.u0, r.v0], [r.u1, r.v0], [r.u1, r.v1], [r.u0, r.v1]].map((p) => toWorld(f, p as Vec2));
        const y = yEave + 0.12;
        rb.quad([pts[0][0], y, pts[0][1]], [pts[1][0], y, pts[1][1]], [pts[2][0], y, pts[2][1]], [pts[3][0], y, pts[3][1]], [0, 0], [1, 0], [1, 1], [0, 1], TRIM.white, [0, 1, 0]);
      }
    }

    // Rink: green band at the top of the brick base and under the eave on every wall
    if (st.kind === 'rink' || st.kind === 'commercial') {
      for (let i = 0; i < n; i++) {
        const [x0, z0] = wallPoly[i];
        const [x1, z1] = wallPoly[(i + 1) % n];
        const len = Math.hypot(x1 - x0, z1 - z0);
        if (len < 0.5) continue;
        const nx = (z1 - z0) / len, nz = -(x1 - x0) / len;
        const mx = (x0 + x1) / 2 + nx * 0.06, mz = (z0 + z1) / 2 + nz * 0.06;
        const col = st.kind === 'rink' ? TRIM.green : C('#55595c');
        trim.box(len, 0.3, 0.1, mx, yBase + 2.5, mz, nx, nz, col);
        if (st.kind === 'commercial') trim.box(len, 0.35, 0.1, mx, yTop - 0.35, mz, nx, nz, col);
      }
    }

    addMainDoor(b, st, wallPoly, yBase, rng);
  }

  /** One main entrance per building, on the longest-ish wall facing the nearest road. */
  function addMainDoor(b: ContextBuilding, st: Style, poly: Vec2[], yBase: number, rng: () => number) {
    const [cx, cz] = b.center;
    let best: Vec2 = [cx, cz + 1];
    let bd = Infinity;
    for (const p of roadPts) {
      const d = (p[0] - cx) ** 2 + (p[1] - cz) ** 2;
      if (d < bd) { bd = d; best = p; }
    }
    const toRoad = [best[0] - cx, best[1] - cz];
    const tl = Math.hypot(toRoad[0], toRoad[1]) || 1;
    let maxLen = 0;
    for (let i = 0; i < poly.length; i++) {
      const [ax, az] = poly[i];
      const [bx, bz] = poly[(i + 1) % poly.length];
      maxLen = Math.max(maxLen, Math.hypot(bx - ax, bz - az));
    }
    const minLen = st.kind === 'shed' ? 1.5 : st.kind === 'house' ? 2.5 : 4;
    let edge = -1;
    let score = -Infinity;
    for (let i = 0; i < poly.length; i++) {
      const [x0, z0] = poly[i];
      const [x1, z1] = poly[(i + 1) % poly.length];
      const len = Math.hypot(x1 - x0, z1 - z0);
      if (len < minLen) continue;
      if (st.kind === 'rink' && len > maxLen * 0.8) continue; // entrance sits under a gable end
      const nx = (z1 - z0) / len, nz = -(x1 - x0) / len;
      // Rink: the entrance is under the gable end (a short side)
      const s = ((nx * toRoad[0] + nz * toRoad[1]) / tl) * 10 + Math.min(len, st.kind === 'rink' ? 5 : 12) * 0.25;
      if (s > score) { score = s; edge = i; }
    }
    if (b.doors?.length) {
      // Known doors: snap each to the wall it is in
      for (const d of b.doors) {
        let bi = 0, bq = Infinity, bt = 0.5;
        for (let i = 0; i < poly.length; i++) {
          const [ax, az] = poly[i];
          const [bx, bz] = poly[(i + 1) % poly.length];
          const L = (bx - ax) ** 2 + (bz - az) ** 2;
          if (L < 1) continue;
          const u = Math.max(0, Math.min(1, ((d[0] - ax) * (bx - ax) + (d[1] - az) * (bz - az)) / L));
          const q = (ax + (bx - ax) * u - d[0]) ** 2 + (az + (bz - az) * u - d[1]) ** 2;
          if (q < bq) { bq = q; bi = i; bt = u; }
        }
        // At the ground outside, not the floor level: on a slope the two can be a storey apart
        const [ax, az] = poly[bi];
        const [bx, bz] = poly[(bi + 1) % poly.length];
        const L = Math.hypot(bx - ax, bz - az);
        const g = geo.getElevation(ax + (bx - ax) * bt + ((bz - az) / L) * 1.5, az + (bz - az) * bt - ((bx - ax) / L) * 1.5);
        doorAt(b, st, poly, bi, bt, g + 0.15, rng);
      }
      return;
    }
    if (edge < 0) return;
    doorAt(b, st, poly, edge, st.kind === 'house' ? 0.35 + rng() * 0.3 : 0.5, yBase, rng);
  }

  function doorAt(b: ContextBuilding, st: Style, poly: Vec2[], edge: number, t: number, yBase: number, rng: () => number) {
    const [x0, z0] = poly[edge];
    const [x1, z1] = poly[(edge + 1) % poly.length];
    const len = Math.hypot(x1 - x0, z1 - z0);
    const nx = (z1 - z0) / len, nz = -(x1 - x0) / len;
    const px = x0 + (x1 - x0) * t, pz = z0 + (z1 - z0) * t;
    const g = geo.getElevation(px + nx * 1.5, pz + nz * 1.5);
    const at = (out: number) => [px + nx * out, pz + nz * out];
    // Where the ground falls away below a levelled floor, that side's door opens at the lower level
    if (b.style?.level && yBase - g > 1.5) yBase = g + 0.15;
    const stepH = Math.max(0.15, yBase - g);

    if (st.kind === 'house' || st.kind === 'shed') {
      const garage = st.kind === 'shed' && b.area > 22 && rng() < 0.5;
      const dw = garage ? 2.6 : 0.95;
      const dh = garage ? 2.1 : 2.05;
      let [x, z] = at(0.04);
      trim.box(dw + 0.35, dh + 0.25, 0.06, x, yBase, z, nx, nz, TRIM.white);
      [x, z] = at(0.08);
      trim.box(dw, dh, 0.04, x, yBase, z, nx, nz, garage ? TRIM.white : C(DOOR_COLOURS[Math.floor(rng() * DOOR_COLOURS.length)]));
      if (!garage) {
        [x, z] = at(0.55);
        trim.box(1.7, stepH, 1.1, x, g - 0.1, z, nx, nz, TRIM.stone);
        if (st.kind === 'house') {
          [x, z] = at(0.4);
          trim.box(1.8, 0.14, 0.8, x, yBase + dh + 0.35, z, nx, nz, TRIM.white);
        }
      }
      return;
    }
    if (st.kind === 'rink' || st.kind === 'commercial') {
      let [x, z] = at(0.06);
      trim.box(3.8, 2.6, 0.05, x, yBase, z, nx, nz, TRIM.doorGlass);
      [x, z] = at(0.04);
      trim.box(4.3, 2.9, 0.04, x, yBase, z, nx, nz, TRIM.dark);
      // Green standing-seam canopy over the doors
      [x, z] = at(1.0);
      trim.box(7.5, 0.35, 2.0, x, yBase + 3.0, z, nx, nz, st.kind === 'rink' ? TRIM.green : TRIM.dark);
      [x, z] = at(1.2);
      trim.box(4.2, stepH, 2.2, x, g - 0.1, z, nx, nz, TRIM.stone);
      return;
    }
    // Brick residence halls
    let [x, z] = at(0.06);
    trim.box(2.2, 2.5, 0.05, x, yBase, z, nx, nz, TRIM.doorGlass);
    [x, z] = at(0.04);
    trim.box(2.7, 2.8, 0.04, x, yBase, z, nx, nz, st.kind === 'brick70' ? TRIM.bronze : TRIM.white);
    if (b.style?.plainDoor) return;
    const canopyCol = st.kind === 'brick70' ? TRIM.bronze : TRIM.white;
    const deep = st.kind === 'brick70' ? 1.6 : 2.6;
    [x, z] = at(deep / 2);
    trim.box(st.kind === 'brick70' ? 3.6 : 5.0, 0.35, deep, x, yBase + 3.1, z, nx, nz, canopyCol);
    if (st.kind !== 'brick70') {
      // Columns at the outer corners (Van Winkle's portico, Mandell's round columns read the same at range)
      const tx = -nz, tz = nx;
      for (const s of [-1, 1]) {
        const [cx2, cz2] = at(deep - 0.3);
        trim.box(0.4, 3.1, 0.4, cx2 + tx * s * 2.1, yBase, cz2 + tz * s * 2.1, nx, nz, TRIM.white);
      }
    }
    [x, z] = at(1.3);
    trim.box(3.6, stepH, 2.6, x, g - 0.1, z, nx, nz, TRIM.stone);
  }

  const add = (geom: THREE.BufferGeometry | null, mat: THREE.Material, cast: boolean, name: string) => {
    if (!geom) return;
    const m = new THREE.Mesh(geom, mat);
    m.name = name;
    m.castShadow = cast;
    m.receiveShadow = true;
    group.add(m);
  };
  add(walls.build(), wallMaterial, true, 'ctx-walls');
  roofs.forEach((r, i) => add(r.build(), roofMats[i], true, `ctx-roof-${i}`));
  add(trim.build(), trimMaterial, false, 'ctx-trim');
  return group;
}
