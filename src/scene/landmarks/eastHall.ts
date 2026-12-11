import * as THREE from 'three';
import type { Vec2 } from '../../types';
import { mulberry32 } from '../geo';
import type { FacadeTextureSet } from '../textures';
import type { LandmarkBuilder } from './types';
import type { EdgeInfo } from './util';
import { createPolygonSlab, offsetPolygonOutward } from './util';

/**
 * East Hall (OSM way 42527207; CBT Architects, 2005, 88,500 sf).
 *
 * Sources: Olin's "view of east hall from great lawn" photo, Olin's 2024-25 East Hall first-floor plan
 * (EH01_2425.png), the CBT project text (elliptical lounge and open feature stair at the core of every floor), and
 * West Hall photos for the shared language.
 * - A 61 m bar running WNW-ESE along the Great Lawn, split by a recessed slate entry block into a west wing and a
 *   south-east wing. Each wing has a convex-arc standing-seam shed roof spanning its lawn face, both rising to the
 *   ESE, so the pair reads as a wave. The low end of each wing is dark maroon brick full height; the high end has a
 *   full-height glass corner bay.
 * - The entry block: slate panels, a 4-storey glass wall over the open feature stair, "EAST HALL" letters over the
 *   door, and a taller slate lift tower behind.
 * - A dark brick drum with a curved top (the stacked elliptical lounges) on the Lot B side of the hub.
 * - The north wing runs north toward the East Drive circle. No photo, so it follows West Hall's north wing:
 *   flat roof with a deep thin overhang.
 * - Entrances from the plan: Great Lawn (main), West Hall (west end), Circle Drive (hub notch and north end),
 *   Lot B (east inner corner), plus the SE stair exit at the lower level downhill.
 */

type V3 = [number, number, number];
type Kind = 'std' | 'dark' | 'slate' | 'bay';

const STOREY = 3.1;
const RISE = 5.6;
const FASCIA = 0.55;

// ---------- small geometry accumulator ----------
class Mesher {
  pos: number[] = [];
  uv: number[] = [];
  tri(a: V3, b: V3, c: V3, ta: Vec2, tb: Vec2, tc: Vec2, want?: V3) {
    if (want) {
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
      const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      if (nx * want[0] + ny * want[1] + nz * want[2] < 0) {
        [b, c] = [c, b];
        [tb, tc] = [tc, tb];
      }
    }
    this.pos.push(...a, ...b, ...c);
    this.uv.push(...ta, ...tb, ...tc);
  }
  quad(a: V3, b: V3, c: V3, d: V3, ta: Vec2, tb: Vec2, tc: Vec2, td: Vec2, want?: V3) {
    this.tri(a, b, c, ta, tb, tc, want);
    this.tri(a, c, d, ta, tc, td, want);
  }
  /** Box centred at (x, y, z) with width w along the horizontal unit (dx, dz), height h, depth d. UV in metres / s. */
  box(x: number, y: number, z: number, dx: number, dz: number, w: number, h: number, d: number, s = 1) {
    const nx = dz, nz = -dx; // perpendicular
    const c = (i: number, j: number, k: number): V3 => [
      x + dx * (w / 2) * i + nx * (d / 2) * k,
      y + (h / 2) * j,
      z + dz * (w / 2) * i + nz * (d / 2) * k,
    ];
    const W = w / s, H = h / s, D = d / s;
    // +-k faces
    this.quad(c(-1, -1, 1), c(1, -1, 1), c(1, 1, 1), c(-1, 1, 1), [0, 0], [W, 0], [W, H], [0, H], [nx, 0, nz]);
    this.quad(c(-1, -1, -1), c(1, -1, -1), c(1, 1, -1), c(-1, 1, -1), [0, 0], [W, 0], [W, H], [0, H], [-nx, 0, -nz]);
    // +-i faces
    this.quad(c(1, -1, -1), c(1, -1, 1), c(1, 1, 1), c(1, 1, -1), [0, 0], [D, 0], [D, H], [0, H], [dx, 0, dz]);
    this.quad(c(-1, -1, -1), c(-1, -1, 1), c(-1, 1, 1), c(-1, 1, -1), [0, 0], [D, 0], [D, H], [0, H], [-dx, 0, -dz]);
    // top / bottom
    this.quad(c(-1, 1, -1), c(1, 1, -1), c(1, 1, 1), c(-1, 1, 1), [0, 0], [W, 0], [W, D], [0, D], [0, 1, 0]);
    this.quad(c(-1, -1, -1), c(1, -1, -1), c(1, -1, 1), c(-1, -1, 1), [0, 0], [W, 0], [W, D], [0, D], [0, -1, 0]);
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

// ---------- canvas textures (local to this building) ----------
function tex(canvas: HTMLCanvasElement, repeat: boolean): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.anisotropy = 8;
  t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}
function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}
function shade(hex: string, amt: number): string {
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(v + amt * 255)));
  return `rgb(${f((n >> 16) & 255)},${f((n >> 8) & 255)},${f(n & 255)})`;
}
function blackPair(w: number, h: number): FacadeTextureSet['emissiveMap'] {
  const [c, x] = canvas(w, h);
  x.fillStyle = '#000';
  x.fillRect(0, 0, w, h);
  return tex(c, true);
}

/** Buff brick, one tile = 4 m x 4 m (bricks about 0.25 x 0.08 m). */
function buffBrick(): FacadeTextureSet {
  const [c, x] = canvas(256, 256);
  const rng = mulberry32(51);
  x.fillStyle = '#d9c9a8';
  x.fillRect(0, 0, 256, 256);
  for (let r = 0; r < 52; r++) {
    const y = r * (256 / 52);
    const off = (r % 2) * 8;
    for (let k = -1; k < 17; k++) {
      x.fillStyle = shade('#d9c9a8', (rng() - 0.5) * 0.05);
      x.fillRect(k * 16 + off + 0.6, y + 0.6, 15, 256 / 52 - 1);
    }
    x.fillStyle = 'rgba(110,90,60,0.07)';
    x.fillRect(0, y, 256, 0.8);
  }
  return { map: tex(c, true), emissiveMap: blackPair(8, 8) };
}

/** Slate-grey stone panels in a staggered grid, one tile = 4 m x 4 m. */
function slatePanels(): FacadeTextureSet {
  const [c, x] = canvas(256, 256);
  const rng = mulberry32(77);
  x.fillStyle = '#596069';
  x.fillRect(0, 0, 256, 256);
  const pw = 256 / 6, ph = 256 / 5;
  for (let r = 0; r < 5; r++) {
    for (let k = -1; k < 7; k++) {
      const px = k * pw + (r % 2) * (pw / 2);
      x.fillStyle = shade('#6b727b', (rng() - 0.5) * 0.09);
      x.fillRect(px + 1.5, r * ph + 1.5, pw - 3, ph - 3);
      x.fillStyle = 'rgba(255,255,255,0.05)';
      x.fillRect(px + 1.5, r * ph + 1.5, pw - 3, 3);
    }
  }
  return { map: tex(c, true), emissiveMap: blackPair(8, 8) };
}

// Atlas (1024 px): punched windows, glass-bay storeys, the stair curtain wall and the sign letters.
const AT = 1024;
type Rect = [number, number, number, number]; // x, y, w, h in px
const WIN_CELLS: Rect[] = [0, 1, 2, 3].map((i) => [i * 128, 0, 128, 176]);
const BAY_CELLS: Rect[] = [
  [512, 0, 256, 256],
  [768, 0, 256, 256],
];
const STAIR_CELL: Rect = [0, 256, 512, 768];
const SIGN_CELL: Rect = [512, 256, 512, 96];
function uvRect(r: Rect): [number, number, number, number] {
  return [r[0] / AT, 1 - (r[1] + r[3]) / AT, (r[0] + r[2]) / AT, 1 - r[1] / AT];
}

function glassGrad(x: CanvasRenderingContext2D, px: number, py: number, w: number, h: number) {
  const g = x.createLinearGradient(px, py, px, py + h);
  g.addColorStop(0, '#b4ccdb');
  g.addColorStop(1, '#6d8ba1');
  x.fillStyle = g;
  x.fillRect(px, py, w, h);
  x.fillStyle = 'rgba(255,255,255,0.12)';
  x.beginPath();
  x.moveTo(px, py);
  x.lineTo(px + w * 0.45, py);
  x.lineTo(px, py + h * 0.55);
  x.closePath();
  x.fill();
}

function atlas(): FacadeTextureSet {
  const [c, x] = canvas(AT, AT);
  const [ec, e] = canvas(AT, AT);
  e.fillStyle = '#000';
  e.fillRect(0, 0, AT, AT);
  x.fillStyle = '#5f6670';
  x.fillRect(0, 0, AT, AT);

  // Punched windows: white-silver frame, deep reveal shadow, awning sash near the bottom.
  WIN_CELLS.forEach(([px, py, w, h], i) => {
    x.fillStyle = '#e4e6e6';
    x.fillRect(px, py, w, h);
    glassGrad(x, px + 10, py + 10, w - 20, h - 20);
    x.fillStyle = 'rgba(20,25,30,0.35)';
    x.fillRect(px + 10, py + 10, w - 20, 9);
    x.fillStyle = '#e4e6e6';
    x.fillRect(px + 10, py + h * 0.68, w - 20, 7);
    if (i >= 2) {
      e.fillStyle = i === 2 ? '#ffd8a0' : '#f3e6c8';
      e.fillRect(px + 10, py + 10, w - 20, h - 20);
      e.fillStyle = '#000';
      e.fillRect(px + 10, py + h * 0.68, w - 20, 7);
    }
  });

  // Glass bay storey: three tall panes, light grey spandrel at the floor line.
  BAY_CELLS.forEach(([px, py, w, h], i) => {
    x.fillStyle = '#c9ced2';
    x.fillRect(px, py, w, h);
    const sp = h * 0.2;
    const pane = (w - 16) / 3;
    for (let k = 0; k < 3; k++) {
      glassGrad(x, px + 6 + k * (pane + 2) + 2, py + 6, pane - 2, h - sp - 10);
      if (i === 1 || k === 1) {
        e.fillStyle = k === 1 ? '#ffdcaa' : '#f6e4c0';
        e.fillRect(px + 6 + k * (pane + 2) + 2, py + 6, pane - 2, h - sp - 10);
      }
    }
    x.fillStyle = '#b3babf';
    x.fillRect(px, py + h - sp, w, sp);
    x.fillStyle = 'rgba(0,0,0,0.12)';
    x.fillRect(px, py + h - sp, w, 4);
  });

  // Four-storey stair curtain wall: grey glass, floor slabs, the zig-zag feature stair behind.
  {
    const [px, py, w, h] = STAIR_CELL;
    glassGrad(x, px, py, w, h);
    e.fillStyle = '#e8c48c';
    e.fillRect(px, py, w, h);
    const fh = h / 4;
    for (let f = 0; f < 4; f++) {
      const y0 = py + f * fh;
      // interior glow seen through the glass
      x.fillStyle = 'rgba(225,205,165,0.22)';
      x.fillRect(px, y0, w, fh);
      // two flights per storey
      x.strokeStyle = 'rgba(45,50,56,0.75)';
      x.lineWidth = 9;
      x.beginPath();
      x.moveTo(px + w * 0.2, y0 + fh * 0.98);
      x.lineTo(px + w * 0.7, y0 + fh * 0.52);
      x.lineTo(px + w * 0.2, y0 + fh * 0.06);
      x.stroke();
      e.strokeStyle = '#3a2a18';
      e.lineWidth = 9;
      e.beginPath();
      e.moveTo(px + w * 0.2, y0 + fh * 0.98);
      e.lineTo(px + w * 0.7, y0 + fh * 0.52);
      e.lineTo(px + w * 0.2, y0 + fh * 0.06);
      e.stroke();
      // landing rail
      x.fillStyle = 'rgba(200,205,210,0.8)';
      x.fillRect(px + w * 0.66, y0 + fh * 0.44, w * 0.3, 4);
      // slab edge
      x.fillStyle = '#cfd4d7';
      x.fillRect(px, y0, w, 12);
      e.fillStyle = '#000';
      e.fillRect(px, y0, w, 12);
    }
    // mullions
    for (let k = 0; k <= 5; k++) {
      const mx = px + (k * w) / 5 - 4;
      x.fillStyle = '#c3c8cc';
      x.fillRect(Math.max(px, mx), py, 8, h);
      e.fillStyle = '#000';
      e.fillRect(Math.max(px, mx), py, 8, h);
    }
  }

  // "EAST HALL" stainless letters on slate.
  {
    const [px, py, w, h] = SIGN_CELL;
    x.fillStyle = '#5a616a';
    x.fillRect(px, py, w, h);
    x.font = 'bold 62px "Futura", "Avenir Next", "Helvetica Neue", Arial, sans-serif';
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.fillStyle = 'rgba(0,0,0,0.35)';
    x.fillText('EAST HALL', px + w / 2 + 2, py + h / 2 + 3);
    x.fillStyle = '#dfe3e6';
    x.fillText('EAST HALL', px + w / 2, py + h / 2);
  }
  const t = tex(c, false);
  const te = tex(ec, false);
  return { map: t, emissiveMap: te };
}

// ---------- the builder ----------
export const buildEastHall: LandmarkBuilder = (ctx) => {
  const { geo, edges, poly, shared, yFoundation } = ctx;
  const g = new THREE.Group();
  const elev = (x: number, z: number) => geo.getElevation(x, z);

  // Floor levels: first floor a little above the lawn at the main door; lower level below it.
  const F1 = elev(109.2, 74.6) + 0.35;
  const LL = F1 - STOREY;
  const yEave = F1 + 4 * STOREY + 0.6;
  const yBase = Math.min(yFoundation, LL - 1);

  const M = {
    buff: new Mesher(),
    maroon: new Mesher(),
    slate: new Mesher(),
    atlas: new Mesher(),
    silver: new Mesher(),
    fascia: new Mesher(),
    roof: new Mesher(),
    door: new Mesher(),
    plinth: new Mesher(),
  };

  // Find the footprint edge whose midpoint is nearest a reference point (robust to winding).
  const edgeAt = (x: number, z: number): EdgeInfo => {
    let best = edges[0];
    let bd = Infinity;
    for (const e of edges) {
      const d = (e.mx - x) ** 2 + (e.mz - z) ** 2;
      if (d < bd) {
        bd = d;
        best = e;
      }
    }
    return best;
  };
  const dirOf = (e: EdgeInfo): Vec2 => [(e.q[0] - e.p[0]) / e.len, (e.q[1] - e.p[1]) / e.len];
  const sOn = (e: EdgeInfo, x: number, z: number) => {
    const [dx, dz] = dirOf(e);
    return (x - e.p[0]) * dx + (z - e.p[1]) * dz;
  };
  const onEdge = (e: EdgeInfo, s: number): Vec2 => {
    const [dx, dz] = dirOf(e);
    return [e.p[0] + dx * s, e.p[1] + dz * s];
  };

  const E = {
    nEnd: edgeAt(135.0, 15.7),
    jog2: edgeAt(143.7, 20.35),
    nEast: edgeAt(141.77, 38.8),
    hubE1: edgeAt(135.34, 56.29),
    hubE2: edgeAt(130.59, 58.8),
    hubE3: edgeAt(127.53, 63.53),
    seNE: edgeAt(136.52, 72.33),
    seEnd: edgeAt(140.09, 86.12),
    seSW: edgeAt(124.8, 85.78),
    recS: edgeAt(116.64, 77.55),
    recBack: edgeAt(114.55, 73.58),
    recBack2: edgeAt(109.69, 69.25),
    recN: edgeAt(106.87, 69.19),
    wSW: edgeAt(96.88, 64.06),
    wEnd1: edgeAt(89.68, 55.69),
    wEnd2: edgeAt(90.39, 53.22),
    wEnd3: edgeAt(91.08, 50.53),
    wEnd4: edgeAt(95.19, 45.36),
    hubW1: edgeAt(116.37, 57.41),
    hubW2: edgeAt(117.12, 58.79),
    hubW3: edgeAt(119.79, 57.81),
    hubW4: edgeAt(121.6, 54.79),
    hubW5: edgeAt(120.71, 53.02),
    nWest: edgeAt(123.94, 33.37),
  };

  // ---- zones along edges ----
  interface Zone { s0: number; s1: number; kind: Kind; win?: 'col' | 'small' }
  const specials = new Map<EdgeInfo, Zone[]>();
  const addZone = (e: EdgeInfo, z: Zone) => {
    const list = specials.get(e) ?? [];
    list.push({ ...z, s0: Math.max(0, z.s0), s1: Math.min(e.len, z.s1) });
    specials.set(e, list);
  };
  /** Zone of length len measured from the edge end nearest (x, z). */
  const fromCorner = (e: EdgeInfo, x: number, z: number, len: number, kind: Kind, win?: Zone['win']) => {
    const s = sOn(e, x, z);
    addZone(e, s < e.len / 2 ? { s0: 0, s1: len, kind, win } : { s0: e.len - len, s1: e.len, kind, win });
  };
  const whole = (e: EdgeInfo, kind: Kind, win?: Zone['win']) => addZone(e, { s0: 0, s1: e.len, kind, win });

  // Lawn faces (from the photo): maroon full height at each wing's low end, glass bays at the high ends.
  fromCorner(E.wSW, 88.05, 57.49, 4.6, 'dark', 'col');
  fromCorner(E.seSW, 115.54, 78.67, 5.0, 'dark', 'col');
  // West end = 04 stair tower, hub notches and the lounge side: dark brick.
  for (const e of [E.wEnd1, E.wEnd2, E.wEnd3, E.wEnd4]) whole(e, 'dark', e === E.wEnd1 ? 'col' : undefined);
  for (const e of [E.hubW1, E.hubW2, E.hubW3, E.hubW4, E.hubW5, E.hubE1, E.hubE2, E.hubE3]) whole(e, 'dark');
  // Entry block in slate.
  whole(E.recS, 'slate');
  whole(E.recBack, 'slate');
  whole(E.recBack2, 'slate', 'small');
  whole(E.recN, 'slate');
  // North wing: 03 stair (dark) on the west face near the north end.
  {
    const s = sOn(E.nWest, 126.1, 24.0);
    addZone(E.nWest, { s0: s - 2.8, s1: s + 2.8, kind: 'dark' });
  }

  // ---- glass corner bays ----
  interface Bay { corner: Vec2; a: EdgeInfo; b: EdgeInfo; wA: number; wB: number; f0: number }
  const bays: Bay[] = [
    { corner: [105.71, 70.62], a: E.wSW, b: E.recN, wA: 3.0, wB: 2.0, f0: 0 },
    { corner: [134.07, 92.89], a: E.seSW, b: E.seEnd, wA: 3.0, wB: 2.2, f0: 1 },
    { corner: [145.91, 20.89], a: E.nEast, b: E.jog2, wA: 3.0, wB: 2.0, f0: 0 }, // inferred
  ];
  for (const bay of bays) {
    fromCorner(bay.a, bay.corner[0], bay.corner[1], bay.wA + 0.4, 'bay');
    fromCorner(bay.b, bay.corner[0], bay.corner[1], bay.wB + 0.4, 'bay');
  }

  // ---- walls + windows ----
  const winRng = mulberry32(2005);
  const pickWin = () => WIN_CELLS[winRng() < 0.55 ? Math.floor(winRng() * 2) : 2 + Math.floor(winRng() * 2)];
  /** A flat facade quad centred at c on a face with outward normal n, offset proud by off. */
  const facadeQuad = (m: Mesher, c: Vec2, n: Vec2, w: number, y0: number, y1: number, off: number, r: Rect) => {
    const rx = n[1], rz = -n[0]; // viewer's right
    const [u0, v0, u1, v1] = uvRect(r);
    const bx = c[0] + n[0] * off, bz = c[1] + n[1] * off;
    m.quad(
      [bx - rx * (w / 2), y0, bz - rz * (w / 2)],
      [bx + rx * (w / 2), y0, bz + rz * (w / 2)],
      [bx + rx * (w / 2), y1, bz + rz * (w / 2)],
      [bx - rx * (w / 2), y1, bz - rz * (w / 2)],
      [u0, v0], [u1, v0], [u1, v1], [u0, v1],
      [n[0], 0, n[1]]
    );
  };
  const wallQuad = (m: Mesher, e: EdgeInfo, s0: number, s1: number, y0: number, y1: number) => {
    if (s1 - s0 < 0.01 || y1 - y0 < 0.01) return;
    const a = onEdge(e, s0), b = onEdge(e, s1);
    m.quad([a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]],
      [s0 / 4, y0 / 4], [s1 / 4, y0 / 4], [s1 / 4, y1 / 4], [s0 / 4, y1 / 4], [e.nx, 0, e.nz]);
  };
  const windowColumn = (e: EdgeInfo, s: number, w: number, h: number, small = false) => {
    const c = onEdge(e, s);
    const n: Vec2 = [e.nx, e.nz];
    for (let k = 0; k < 4; k++) {
      const sill = F1 + (small ? 1.1 : 0.85) + k * STOREY;
      facadeQuad(M.atlas, c, n, w, sill, sill + h, 0.035, pickWin());
    }
    const gx = c[0] + e.nx * 1.2, gz = c[1] + e.nz * 1.2;
    if (!small && elev(gx, gz) < LL + 0.55) {
      const sill = LL + 0.9;
      facadeQuad(M.atlas, c, n, w, sill, sill + 1.2, 0.035, pickWin());
    }
  };

  for (const e of edges) {
    const zs = [...(specials.get(e) ?? [])].sort((a, b) => a.s0 - b.s0);
    const all: Zone[] = [];
    let cur = 0;
    for (const z of zs) {
      if (z.s0 > cur + 0.01) all.push({ s0: cur, s1: z.s0, kind: 'std' });
      if (z.s1 > cur) all.push({ ...z, s0: Math.max(cur, z.s0) });
      cur = Math.max(cur, z.s1);
    }
    if (cur < e.len - 0.01) all.push({ s0: cur, s1: e.len, kind: 'std' });

    for (const z of all) {
      if (z.kind === 'slate') {
        wallQuad(M.slate, e, z.s0, z.s1, yBase, yEave + 0.5);
      } else if (z.kind === 'dark') {
        wallQuad(M.maroon, e, z.s0, z.s1, yBase, yEave);
      } else {
        // std and behind bays: maroon base storey (and any exposed lower level), buff above
        wallQuad(M.maroon, e, z.s0, z.s1, yBase, F1 + 3.3);
        wallQuad(M.buff, e, z.s0, z.s1, F1 + 3.3, yEave);
      }
      const len = z.s1 - z.s0;
      if (z.kind === 'std' && len > 2.6) {
        const n = Math.max(1, Math.floor((len - 1.4) / 5.4) + 1);
        const step = len / n;
        for (let i = 0; i < n; i++) windowColumn(e, z.s0 + step * (i + 0.5), 1.3, 1.8);
      } else if (z.win && len > 1.6) {
        windowColumn(e, (z.s0 + z.s1) / 2, z.win === 'small' ? 0.9 : 1.1, z.win === 'small' ? 1.3 : 1.8, z.win === 'small');
      }
    }
  }

  // Glass bays: two glass faces wrapping the corner, silver jambs, charcoal cap.
  for (const bay of bays) {
    const C = bay.corner;
    const p = 0.35;
    const away = (e: EdgeInfo): Vec2 => {
      const d = dirOf(e);
      const s = sOn(e, C[0], C[1]);
      return s < e.len / 2 ? d : [-d[0], -d[1]];
    };
    const dA = away(bay.a), dB = away(bay.b);
    const nA: Vec2 = [bay.a.nx, bay.a.nz], nB: Vec2 = [bay.b.nx, bay.b.nz];
    const Oc: Vec2 = [C[0] + (nA[0] + nB[0]) * p, C[1] + (nA[1] + nB[1]) * p];
    const Ae: Vec2 = [C[0] + dA[0] * bay.wA + nA[0] * p, C[1] + dA[1] * bay.wA + nA[1] * p];
    const Be: Vec2 = [C[0] + dB[0] * bay.wB + nB[0] * p, C[1] + dB[1] * bay.wB + nB[1] * p];
    const Aw: Vec2 = [C[0] + dA[0] * bay.wA, C[1] + dA[1] * bay.wA];
    const Bw: Vec2 = [C[0] + dB[0] * bay.wB, C[1] + dB[1] * bay.wB];
    const y0 = F1 + bay.f0 * STOREY + (bay.f0 ? 0.1 : 0.15);
    const panel = (P: Vec2, Q: Vec2, n: Vec2, ya: number, yb: number, r: Rect) => {
      const [u0, v0, u1, v1] = uvRect(r);
      // order so the texture reads left-to-right from outside
      const rx = n[1], rz = -n[0];
      const [L, R] = (Q[0] - P[0]) * rx + (Q[1] - P[1]) * rz > 0 ? [P, Q] : [Q, P];
      M.atlas.quad([L[0], ya, L[1]], [R[0], ya, R[1]], [R[0], yb, R[1]], [L[0], yb, L[1]],
        [u0, v0], [u1, v0], [u1, v1], [u0, v1], [n[0], 0, n[1]]);
    };
    for (let f = bay.f0; f < 4; f++) {
      const ya = F1 + f * STOREY + (f === bay.f0 ? y0 - F1 - f * STOREY : 0);
      const yb = F1 + (f + 1) * STOREY;
      const cell = BAY_CELLS[(f + bay.f0) % 2];
      panel(Oc, Ae, nA, ya, yb, cell);
      panel(Oc, Be, nB, ya, yb, cell);
    }
    const yTop = F1 + 4 * STOREY + 0.35;
    // the top storey panel stretched to the cap
    panel(Oc, Ae, nA, F1 + 4 * STOREY, yTop, BAY_CELLS[1]);
    panel(Oc, Be, nB, F1 + 4 * STOREY, yTop, BAY_CELLS[1]);
    // jambs
    for (const [W, O, d] of [[Aw, Ae, dA], [Bw, Be, dB]] as [Vec2, Vec2, Vec2][]) {
      M.silver.quad([W[0], y0, W[1]], [O[0], y0, O[1]], [O[0], yTop, O[1]], [W[0], yTop, W[1]],
        [0, 0], [p, 0], [p, 1], [0, 1], [d[0], 0, d[1]]);
    }
    // corner mullion and cap / sill slabs (charcoal)
    M.silver.box(Oc[0], (y0 + yTop) / 2, Oc[1], dA[0], dA[1], 0.14, yTop - y0, 0.14);
    for (const [ya, yb, want] of [[yTop, yTop + 0.3, 1], [y0 - 0.25, y0, -1]] as [number, number, number][]) {
      const ring: Vec2[] = [C, Bw, Be, Oc, Ae, Aw];
      const yy = want > 0 ? yb : ya;
      for (let i = 1; i < ring.length - 1; i++) {
        M.fascia.tri([ring[0][0], yy, ring[0][1]], [ring[i][0], yy, ring[i][1]], [ring[i + 1][0], yy, ring[i + 1][1]],
          [0, 0], [1, 0], [1, 1], [0, 1, 0].map((v) => v * want) as V3);
      }
      for (const [P, Q] of [[Oc, Ae], [Oc, Be], [Ae, Aw], [Be, Bw]] as [Vec2, Vec2][]) {
        const mx = (P[0] + Q[0]) / 2 - C[0], mz = (P[1] + Q[1]) / 2 - C[1];
        M.fascia.quad([P[0], ya, P[1]], [Q[0], ya, Q[1]], [Q[0], yb, Q[1]], [P[0], yb, P[1]], [0, 0], [1, 0], [1, 1], [0, 1], [mx, 0, mz]);
      }
    }
  }

  // ---- roofs ----
  // Bar frame: u along the lawn faces (WNW -> ESE), v across (SW -> NE).
  const uLen = Math.hypot(105.71 - 88.05, 70.62 - 57.49);
  const U: Vec2 = [(105.71 - 88.05) / uLen, (70.62 - 57.49) / uLen];
  const Vv: Vec2 = [U[1], -U[0]];
  const dot = (p: Vec2, a: Vec2) => p[0] * a[0] + p[1] * a[1];

  /** Convex-arc shed roof: arc along axis a from s0 (low) to s1 (high), extruded along b over [t0, t1]. */
  const waveRoof = (a: Vec2, b: Vec2, s0: number, s1: number, t0: number, t1: number, rise: number) => {
    const W = (s: number, t: number, y: number): V3 => [a[0] * s + b[0] * t, y, a[1] * s + b[1] * t];
    const f = (x: number) => {
      const c = Math.max(0, Math.min(1, x));
      return 1.5 * c - 0.5 * c * c;
    };
    const top = (s: number) => yEave + 0.35 + rise * f((s - s0) / (s1 - s0));
    const oS = 0.9, oLow = 0.6, oHigh = 1.3;
    const sA = s0 - oLow, sB = s1 + oHigh;
    const N = 16;
    const ss: number[] = [];
    for (let i = 0; i <= N; i++) ss.push(s0 + ((s1 - s0) * i) / N);
    const prof = [sA, ...ss, sB];
    let arc = 0;
    const tA = t0 - oS, tB = t1 + oS;
    for (let i = 0; i < prof.length - 1; i++) {
      const sa = prof[i], sb = prof[i + 1];
      const ya = top(sa), yb = top(sb);
      const seg = Math.hypot(sb - sa, yb - ya);
      const va = arc / 7.2, vb = (arc + seg) / 7.2;
      arc += seg;
      const up: V3 = [-(yb - ya) * a[0], sb - sa, -(yb - ya) * a[1]];
      M.roof.quad(W(sa, tA, ya), W(sb, tA, yb), W(sb, tB, yb), W(sa, tB, ya),
        [tA / 7.2, va], [tA / 7.2, vb], [tB / 7.2, vb], [tB / 7.2, va], up);
      M.fascia.quad(W(sa, tA, ya - FASCIA), W(sb, tA, yb - FASCIA), W(sb, tB, yb - FASCIA), W(sa, tB, ya - FASCIA),
        [0, 0], [1, 0], [1, 1], [0, 1], [0, -1, 0]);
      for (const [t, sg] of [[tA, -1], [tB, 1]] as [number, number][]) {
        M.fascia.quad(W(sa, t, ya - FASCIA), W(sb, t, yb - FASCIA), W(sb, t, yb), W(sa, t, ya),
          [0, 0], [1, 0], [1, 1], [0, 1], [b[0] * sg, 0, b[1] * sg]);
      }
      // gable infill (buff) on both faces, from the eave up to the soffit
      if (sa >= s0 - 1e-6 && sb <= s1 + 1e-6) {
        const ga = Math.max(yEave, ya - FASCIA), gb = Math.max(yEave, yb - FASCIA);
        for (const [t, sg] of [[t0, -1], [t1, 1]] as [number, number][]) {
          M.buff.quad(W(sa, t, yEave), W(sb, t, yEave), W(sb, t, gb), W(sa, t, ga),
            [sa / 4, yEave / 4], [sb / 4, yEave / 4], [sb / 4, gb / 4], [sa / 4, ga / 4], [b[0] * sg, 0, b[1] * sg]);
        }
      }
    }
    for (const [s, sg] of [[sA, -1], [sB, 1]] as [number, number][]) {
      const y = top(s);
      M.fascia.quad(W(s, tA, y - FASCIA), W(s, tB, y - FASCIA), W(s, tB, y), W(s, tA, y),
        [0, 0], [1, 0], [1, 1], [0, 1], [a[0] * sg, 0, a[1] * sg]);
    }
    // tall wall under the high end
    const yh = top(s1) - FASCIA;
    M.buff.quad(W(s1, t0, yEave), W(s1, t1, yEave), W(s1, t1, yh), W(s1, t0, yh),
      [t0 / 4, yEave / 4], [t1 / 4, yEave / 4], [t1 / 4, yh / 4], [t0 / 4, yh / 4], [a[0], 0, a[1]]);
  };

  const west: Vec2[] = [[88.05, 57.49], [91.3, 53.89], [89.47, 52.55], [92.68, 48.51], [97.69, 42.2]];
  waveRoof(U, Vv,
    Math.min(...west.map((p) => dot(p, U))), dot([105.71, 70.62], U),
    dot([88.05, 57.49], Vv), dot([97.69, 42.2], Vv), RISE);
  waveRoof(U, Vv,
    dot([115.54, 78.67], U), dot([146.1, 79.35], U) - 0.6,
    dot([134.07, 92.89], Vv), dot([146.1, 79.35], Vv), RISE);

  // Flat deck over everything at the eave, with a charcoal coping.
  const deckPoly = offsetPolygonOutward(poly, 0.3);
  const deck = new THREE.Mesh(createPolygonSlab(deckPoly, yEave - 0.25, 0.4), ctx.roofMat('#73797f', 0.85, 0.08));
  deck.receiveShadow = true;
  g.add(deck);

  // North wing: deep thin flat overhang like West Hall's north wing (inferred; no photo).
  {
    const nwLen = Math.hypot(128.33 - 119.55, 14.36 - 52.38);
    const B: Vec2 = [(128.33 - 119.55) / nwLen, (14.36 - 52.38) / nwLen]; // north
    const A: Vec2 = [-B[1], B[0]]; // east
    const s0 = dot([119.55, 52.38], A) - 1.6, s1 = dot([145.91, 20.89], A) + 1.6;
    const t0 = dot([119.55, 52.38], B) + 1.0, t1 = dot([128.33, 14.36], B) + 1.6;
    const W = (s: number, t: number): Vec2 => [A[0] * s + B[0] * t, A[1] * s + B[1] * t];
    const yT = yEave + 1.1;
    const c = W((s0 + s1) / 2, (t0 + t1) / 2);
    M.fascia.box(c[0], yT - 0.25, c[1], A[0], A[1], s1 - s0, 0.5, t1 - t0);
    const rc: Vec2[] = [W(s0 + 0.2, t0 + 0.2), W(s1 - 0.2, t0 + 0.2), W(s1 - 0.2, t1 - 0.2), W(s0 + 0.2, t1 - 0.2)];
    M.roof.quad([rc[0][0], yT + 0.01, rc[0][1]], [rc[1][0], yT + 0.01, rc[1][1]], [rc[2][0], yT + 0.01, rc[2][1]], [rc[3][0], yT + 0.01, rc[3][1]],
      [0, 0], [(s1 - s0) / 7.2, 0], [(s1 - s0) / 7.2, (t1 - t0) / 7.2], [0, (t1 - t0) / 7.2], [0, 1, 0]);
    // buff clerestory band between the walls and the floating roof
    const inner: Vec2[] = [W(s0 + 1.6, t0 - 1.0), W(s1 - 1.6, t0 - 1.0), W(s1 - 1.6, t1 - 1.6), W(s0 + 1.6, t1 - 1.6)];
    for (let i = 0; i < 4; i++) {
      const P = inner[i], Q = inner[(i + 1) % 4];
      const mx = (P[0] + Q[0]) / 2 - c[0], mz = (P[1] + Q[1]) / 2 - c[1];
      M.buff.quad([P[0], yEave, P[1]], [Q[0], yEave, Q[1]], [Q[0], yT - 0.5, Q[1]], [P[0], yT - 0.5, P[1]],
        [0, yEave / 4], [Math.hypot(Q[0] - P[0], Q[1] - P[1]) / 4, yEave / 4], [Math.hypot(Q[0] - P[0], Q[1] - P[1]) / 4, (yT - 0.5) / 4], [0, (yT - 0.5) / 4], [mx, 0, mz]);
    }
  }

  // ---- entry block ----
  {
    const e = E.recBack;
    const n: Vec2 = [e.nx, e.nz];
    const [dx, dz] = dirOf(e);
    const doorPt: Vec2 = [112.6, 71.8];
    // curtain wall over the feature stair, centred on the recess back wall
    const cs = e.len / 2;
    const cw = Math.min(6.4, e.len - 1.4);
    const cc = onEdge(e, cs);
    const yC0 = F1 + 3.45, yC1 = F1 + 4 * STOREY + 0.2;
    facadeQuad(M.atlas, cc, n, cw, F1, yC1, 0.05, STAIR_CELL);
    // slim silver frame
    for (const sgn of [-1, 1]) {
      M.silver.box(cc[0] + dx * sgn * (cw / 2) + n[0] * 0.08, (F1 + yC1) / 2, cc[1] + dz * sgn * (cw / 2) + n[1] * 0.08, dx, dz, 0.16, yC1 - F1, 0.16);
    }
    M.silver.box(cc[0] + n[0] * 0.08, yC1, cc[1] + n[1] * 0.08, dx, dz, cw + 0.16, 0.16, 0.16);
    // slate band carrying the letters, across the glass at the first-floor head
    M.slate.box(cc[0] + n[0] * 0.28, yC0 - 0.3, cc[1] + n[1] * 0.28, dx, dz, cw + 0.3, 0.7, 0.5, 4);
    // door + letters
    const ds = Math.max(1.4, Math.min(e.len - 1.4, sOn(e, doorPt[0], doorPt[1])));
    const lc = onEdge(e, ds + (cs - ds) * 0.5);
    facadeQuad(M.atlas, lc, n, 3.6, yC0 - 0.55, yC0 - 0.03, 0.535, SIGN_CELL);
    // lift / stair tower in slate rising behind the entry (seen above the roofline from the lawn)
    const tw: Vec2 = [119.6, 75.4];
    const tH = F1 + 16.4;
    M.slate.box(tw[0], (yEave + tH) / 2, tw[1], U[0], U[1], 3.4, tH - yEave, 3.4, 4);
    M.fascia.box(tw[0], tH + 0.12, tw[1], U[0], U[1], 3.7, 0.25, 3.7);
    // parapet coping on the entry block
    M.fascia.box(cc[0] + n[0] * 0.1, yEave + 0.55, cc[1] + n[1] * 0.1, dx, dz, e.len + 0.2, 0.2, 0.5);
  }

  // ---- lounge drum: dark brick, curved top sloping down to the east ----
  {
    const cx = 126.6, cz = 59.8, R = 4.2;
    const yHi = F1 + 17.2, yLo = F1 + 15.4;
    const east: Vec2 = [0.85, 0.53];
    const topY = (x: number, z: number) => {
      const d = ((x - cx) * east[0] + (z - cz) * east[1]) / R; // -1 west .. 1 east
      const k = (d + 1) / 2;
      return yHi - (yHi - yLo) * k * k;
    };
    const N = 20;
    for (let i = 0; i < N; i++) {
      const a0 = (i / N) * Math.PI * 2, a1 = ((i + 1) / N) * Math.PI * 2;
      const p0: Vec2 = [cx + Math.cos(a0) * R, cz + Math.sin(a0) * R];
      const p1: Vec2 = [cx + Math.cos(a1) * R, cz + Math.sin(a1) * R];
      const t0 = topY(p0[0], p0[1]), t1 = topY(p1[0], p1[1]);
      const am = (a0 + a1) / 2;
      const out: V3 = [Math.cos(am), 0, Math.sin(am)];
      const u0 = (i * 2 * Math.PI * R) / N / 4, u1 = ((i + 1) * 2 * Math.PI * R) / N / 4;
      M.maroon.quad([p0[0], yBase, p0[1]], [p1[0], yBase, p1[1]], [p1[0], t1, p1[1]], [p0[0], t0, p0[1]],
        [u0, yBase / 4], [u1, yBase / 4], [u1, t1 / 4], [u0, t0 / 4], out);
      // fascia rim and curved cap
      const q0: Vec2 = [cx + Math.cos(a0) * (R + 0.25), cz + Math.sin(a0) * (R + 0.25)];
      const q1: Vec2 = [cx + Math.cos(a1) * (R + 0.25), cz + Math.sin(a1) * (R + 0.25)];
      M.fascia.quad([q0[0], t0 - 0.4, q0[1]], [q1[0], t1 - 0.4, q1[1]], [q1[0], t1 + 0.1, q1[1]], [q0[0], t0 + 0.1, q0[1]],
        [0, 0], [1, 0], [1, 1], [0, 1], out);
      M.fascia.quad([p0[0], t0 - 0.4, p0[1]], [p1[0], t1 - 0.4, p1[1]], [q1[0], t1 - 0.4, q1[1]], [q0[0], t0 - 0.4, q0[1]],
        [0, 0], [1, 0], [1, 1], [0, 1], [0, -1, 0]);
      M.roof.tri([cx, topY(cx, cz) + 0.1, cz], [q0[0], t0 + 0.1, q0[1]], [q1[0], t1 + 0.1, q1[1]],
        [0.5, 0.5], [0.5 + Math.cos(a0) * 0.6, 0.5 + Math.sin(a0) * 0.6], [0.5 + Math.cos(a1) * 0.6, 0.5 + Math.sin(a1) * 0.6], [0, 1, 0]);
      // tall lounge windows on the facets that face Lot B (outside the footprint)
      const fm: Vec2 = [cx + Math.cos(am) * R, cz + Math.sin(am) * R];
      if (i % 2 === 0 && Math.cos(am) * 0.77 + Math.sin(am) * 0.64 > 0.55) {
        const w = 2 * R * Math.sin(Math.PI / N) * 0.75;
        for (let k = 0; k < 4; k++) {
          const sill = F1 + 0.6 + k * STOREY;
          facadeQuad(M.atlas, fm, [out[0], out[2]], w, sill, sill + 2.2, 0.04, pickWin());
        }
      }
    }
  }

  // ---- entrances: doors, canopies, landings and steps ----
  const entrance = (e: EdgeInfo, pt: Vec2, width: number, floorY: number, canopy: boolean, landingDepth = 1.8) => {
    const s = Math.max(width / 2 + 0.3, Math.min(e.len - width / 2 - 0.3, sOn(e, pt[0], pt[1])));
    const c = onEdge(e, s);
    const n: Vec2 = [e.nx, e.nz];
    const [dx, dz] = dirOf(e);
    const gOut = elev(c[0] + n[0] * (landingDepth + 0.3), c[1] + n[1] * (landingDepth + 0.3));
    const gDoor = elev(c[0] + n[0] * 0.5, c[1] + n[1] * 0.5);
    const y = Math.max(floorY, gDoor + 0.05);
    facadeQuad(M.door, c, n, width, y, y + 2.4, 0.07, [0, 0, 1, 1]);
    // silver frame: head + jambs
    M.silver.box(c[0] + n[0] * 0.08, y + 2.47, c[1] + n[1] * 0.08, dx, dz, width + 0.24, 0.14, 0.14);
    for (const sg of [-1, 1]) {
      M.silver.box(c[0] + dx * sg * (width / 2 + 0.05) + n[0] * 0.08, y + 1.2, c[1] + dz * sg * (width / 2 + 0.05) + n[1] * 0.08, dx, dz, 0.12, 2.4, 0.14);
    }
    if (canopy) {
      const cd = 1.5;
      M.fascia.box(c[0] + n[0] * (cd / 2), y + 2.95, c[1] + n[1] * (cd / 2), dx, dz, width + 1.2, 0.22, cd);
    }
    // landing slab
    const lowest = Math.min(gOut, gDoor, y) - 0.4;
    const lc: Vec2 = [c[0] + n[0] * (landingDepth / 2), c[1] + n[1] * (landingDepth / 2)];
    M.plinth.box(lc[0], (lowest + y) / 2, lc[1], dx, dz, width + 1.4, y - lowest, landingDepth, 2);
    // steps down to grade
    const drop = y - gOut;
    if (drop > 0.22) {
      const nSteps = Math.min(14, Math.round(drop / 0.16));
      const rise = drop / nSteps;
      for (let k = 1; k <= nSteps; k++) {
        const topK = y - rise * k;
        const off = landingDepth + 0.3 * (k - 0.5);
        const sc: Vec2 = [c[0] + n[0] * off, c[1] + n[1] * off];
        M.plinth.box(sc[0], (topK + lowest) / 2, sc[1], dx, dz, width + 0.8, topK - lowest, 0.3, 2);
      }
      // handrails
      const run = landingDepth + 0.3 * nSteps;
      for (const sg of [-1, 1]) {
        const hx = c[0] + dx * sg * (width / 2 + 0.3), hz = c[1] + dz * sg * (width / 2 + 0.3);
        const p0: V3 = [hx + n[0] * landingDepth, y + 0.95, hz + n[1] * landingDepth];
        const p1: V3 = [hx + n[0] * run, gOut + 0.95, hz + n[1] * run];
        const m: V3 = [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, (p0[2] + p1[2]) / 2];
        const L = Math.hypot(run - landingDepth, p0[1] - p1[1]);
        const bx = new Mesher();
        bx.box(0, 0, 0, 1, 0, L, 0.06, 0.06);
        const geo = bx.geometry()!;
        geo.rotateZ(-Math.atan2(p0[1] - p1[1], run - landingDepth));
        geo.rotateY(Math.atan2(-n[1], n[0]));
        geo.translate(m[0], m[1], m[2]);
        const arr = geo.getAttribute('position').array as Float32Array;
        const uvs = geo.getAttribute('uv').array as Float32Array;
        M.silver.pos.push(...arr);
        M.silver.uv.push(...uvs);
      }
    }
  };
  // Main entrance from the Great Lawn (plaza + a few steps down to the lawn).
  entrance(E.recBack, [112.6, 71.8], 2.2, F1, false, 3.2);
  // Exit to West Hall (04 stair, west end).
  entrance(E.wEnd4, [92.9, 48.2], 1.8, F1, true);
  // Exit to Circle Drive at the hub notch.
  entrance(E.hubW3, [119.8, 57.8], 1.8, F1, true);
  // Exit to Circle Drive at the north end (03 stair).
  entrance(E.nWest, [126.1, 24.0], 1.8, F1, true);
  // Exit to Lot B, east inner corner beside the lounge drum (steps down toward Lot B).
  entrance(E.hubE3, [127.53, 63.53], 1.8, F1, true);
  // 02 stair exit at the SE end, lower level downhill.
  entrance(E.seEnd, [139.0, 87.2], 1.8, LL, true);
  // Lower-level service door on the Lot B side (inferred: building systems, music and fitness rooms).
  entrance(E.seNE, [141.5, 75.9], 1.8, LL, false);

  // ---- assemble ----
  const buffMat = ctx.wallMat(buffBrick(), 0.85, 0);
  const slateMat = ctx.wallMat(slatePanels(), 0.62, 0);
  const atlasMat = ctx.wallMat(atlas(), 0.25, 1.6);
  const roofMat = ctx.roofMat('#d0d6da', 0.5, 0.25, seamTexture());
  const plan: [Mesher, THREE.Material, boolean][] = [
    [M.buff, buffMat, true],
    [M.maroon, shared.brick, true],
    [M.slate, slateMat, true],
    [M.atlas, atlasMat, false],
    [M.silver, shared.silver, false],
    [M.fascia, shared.fascia, true],
    [M.roof, roofMat, true],
    [M.door, shared.door, false],
    [M.plinth, shared.plinth, false],
  ];
  for (const [m, mat, cast] of plan) {
    const geo = m.geometry();
    if (!geo) continue;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    g.add(mesh);
  }
  return g;
};

/** Mid-dark grey standing seam, seams running along V (down the slope), one tile = 7.2 m. */
function seamTexture(): THREE.CanvasTexture {
  const [c, x] = canvas(256, 64);
  x.fillStyle = '#9aa1a7';
  x.fillRect(0, 0, 256, 64);
  for (let k = 0; k < 256; k += 16) {
    x.fillStyle = 'rgba(255,255,255,0.25)';
    x.fillRect(k, 0, 2, 64);
    x.fillStyle = 'rgba(0,0,0,0.16)';
    x.fillRect(k + 2, 0, 2, 64);
  }
  return tex(c, true);
}
