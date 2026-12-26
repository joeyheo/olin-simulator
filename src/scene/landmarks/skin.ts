import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Vec2 } from '../../types';
import { mulberry32 } from '../geo';
import { clearPane } from '../textures';
import type { LandmarkContext } from './types';
import { orientedBox } from './util';

/**
 * Olin's walls as they look from the street: plain brick laid to a real scale, with each window hung where it
 * belongs. `cutOpenings` cuts the wall away behind every clear pane, so a window here is a frame, its panes and a sill.
 */

/** Metres covered by one repeat of the brick textures */
const TILE = 3.6;
const cache = new Map<string, THREE.MeshStandardMaterial>();

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return { c, x: c.getContext('2d')! };
}

function texture(c: HTMLCanvasElement, srgb: boolean, repeat = true) {
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Brick with mortar joints that catch the light. Buff units look about 30 x 10 cm in photographs, the red ones smaller. */
export function brickMaterial(kind: 'buff' | 'red'): THREE.MeshStandardMaterial {
  const hit = cache.get(kind);
  if (hit) return hit;
  const S = 1024;
  const [bw, bh] = kind === 'buff' ? [12, 36] : [16, 48]; // bricks across, courses up
  const base = new THREE.Color(kind === 'buff' ? '#d6c5a2' : '#6b3a36');
  const rng = mulberry32(kind === 'buff' ? 401 : 907);
  const { c, x } = canvas(S, S);
  const { c: b, x: bx } = canvas(S, S);
  x.fillStyle = kind === 'buff' ? '#c4b592' : '#7d6a62';
  x.fillRect(0, 0, S, S);
  bx.fillStyle = '#5a5a5a';
  bx.fillRect(0, 0, S, S);
  const w = S / bw, h = S / bh, col = new THREE.Color();
  for (let r = 0; r < bh; r++) for (let k = -1; k < bw; k++) {
    const seed = rng();
    const left = k * w + (r % 2 ? w / 2 : 0);
    col.copy(base).offsetHSL((rng() - 0.5) * 0.012, (rng() - 0.5) * 0.05, (seed - 0.5) * (kind === 'buff' ? 0.05 : 0.06) + (seed > 0.96 ? -0.03 : 0));
    const lift = 200 + Math.round(rng() * 40);
    // The brick cut by the tile's edge is drawn at both ends, so the pattern joins up
    for (const at of k === -1 ? [left, left + S] : [left]) {
      x.fillStyle = `#${col.getHexString()}`;
      x.fillRect(at + 1.4, r * h + 1.4, w - 2.8, h - 2.8);
      bx.fillStyle = `rgb(${lift},${lift},${lift})`;
      bx.fillRect(at + 1.4, r * h + 1.4, w - 2.8, h - 2.8);
    }
  }
  const map = texture(c, true);
  map.userData.retroTone = { tint: [0.95, 0.87, 0.78] };
  const m = new THREE.MeshStandardMaterial({ map, bumpMap: texture(b, false), bumpScale: kind === 'buff' ? 0.9 : 1.2, roughness: 0.9, metalness: 0 });
  cache.set(kind, m);
  return m;
}

/** Dark zinc panels in tall sheets with standing joints. */
export function zincMaterial(): THREE.MeshStandardMaterial {
  const hit = cache.get('zinc');
  if (hit) return hit;
  const S = 512, rng = mulberry32(77);
  const { c, x } = canvas(S, S);
  x.fillStyle = '#3f454b';
  x.fillRect(0, 0, S, S);
  const n = 6, rows = 3;
  for (let r = 0; r < rows; r++) for (let k = 0; k < n; k++) {
    const v = Math.round((rng() - 0.5) * 9);
    x.fillStyle = `rgb(${92 + v},${98 + v},${106 + v})`;
    x.fillRect((k * S) / n + 1.5, (r * S) / rows + 1.5, S / n - 3, S / rows - 3);
    x.fillStyle = 'rgba(255,255,255,0.10)';
    x.fillRect((k * S) / n + 1.5, (r * S) / rows + 1.5, 2, S / rows - 3);
  }
  const m = new THREE.MeshStandardMaterial({ map: texture(c, true), roughness: 0.48, metalness: 0.35 });
  cache.set('zinc', m);
  return m;
}

/** Lays a texture on any upright or flat geometry in metres, so bricks keep their size on boxes and odd shapes. */
export function metreUVs(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const p = g.attributes.position, n = g.attributes.normal;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const flat = Math.abs(n.getY(i)) > 0.7, l = Math.hypot(n.getX(i), n.getZ(i)) || 1;
    uv[i * 2] = (flat ? p.getX(i) : (p.getX(i) * n.getZ(i) - p.getZ(i) * n.getX(i)) / l) / TILE;
    uv[i * 2 + 1] = (flat ? p.getZ(i) : p.getY(i)) / TILE;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

export interface WindowSpec {
  w: number;
  h: number;
  /** Panes across and up; `rows` may list the row heights as fractions from the bottom */
  cols?: number;
  rows?: number | number[];
  frame?: 'silver' | 'dark';
  /** Rows (from the bottom) with pale green opaque glass, as at floor levels */
  spandrel?: number[];
  /** Hang the glass this far in front of the wall */
  proud?: number;
  sill?: boolean;
}

function windowTexture(s: WindowSpec) {
  const cols = s.cols ?? 1;
  const rows = Array.isArray(s.rows) ? s.rows : Array.from({ length: s.rows ?? 1 }, () => 1 / ((s.rows as number) ?? 1));
  const px = Math.min(110, 1024 / Math.max(s.w, s.h));
  const W = Math.round(s.w * px), H = Math.round(s.h * px);
  const a = canvas(W, H), e = canvas(W, H);
  e.x.fillStyle = '#000';
  e.x.fillRect(0, 0, W, H);
  a.x.fillStyle = s.frame === 'dark' ? '#4b5258' : '#c6cbce';
  a.x.fillRect(0, 0, W, H);
  const f = Math.max(2.5, 0.055 * px);
  let y = H;
  rows.forEach((r, i) => {
    const h = r * H;
    y -= h;
    for (let k = 0; k < cols; k++) {
      const x = (k * W) / cols;
      if (s.spandrel?.includes(i)) {
        a.x.fillStyle = '#9fb7b0';
        a.x.fillRect(x + f / 2, y + f / 2, W / cols - f, h - f);
      } else clearPane(a.x, e.x, x + (k ? f / 2 : f), y + f / 2, W / cols - (k && k < cols - 1 ? f : f * 1.5), h - f);
    }
  });
  return { glass: true, map: texture(a.c, true, false), emissiveMap: texture(e.c, true, false) };
}

type Edge = { p: Vec2; q: Vec2; nx: number; nz: number };

/** The dorm rooms' window: a silver frame split down the middle over a low opening pane */
export const DORM_WINDOW: WindowSpec = { w: 1.3, h: 1.85, cols: 2, rows: [0.3, 0.7] };

/** Collects walls, windows and trim for one building and turns them into a few meshes. */
export class Skin {
  private readonly parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
  private readonly glass = new Map<string, THREE.Material>();

  constructor(private readonly ctx: LandmarkContext) {}

  add(mat: THREE.Material, g: THREE.BufferGeometry) {
    const n = g.index ? g.toNonIndexed() : g;
    for (const k of Object.keys(n.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') n.deleteAttribute(k);
    const list = this.parts.get(mat);
    if (list) list.push(n);
    else this.parts.set(mat, [n]);
  }

  /** An upright wall from a to b, seen from the side n points to. Textured in metres. */
  wall(mat: THREE.Material, a: Vec2, b: Vec2, nx: number, nz: number, y0: number, y1: number, off = 0, tile = TILE, whole = false) {
    if (y1 - y0 < 0.01) return;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    // Counter-clockwise as seen from outside
    const flip = (b[0] - a[0]) * nz - (b[1] - a[1]) * nx < 0;
    const [p, q] = flip ? [b, a] : [a, b];
    const s0 = whole ? 0 : (p[0] * nz - p[1] * nx) / tile, s1 = whole ? 1 : s0 + len / tile;
    const v0 = whole ? 0 : y0 / tile, v1 = whole ? 1 : y1 / tile;
    const x0 = p[0] + nx * off, z0 = p[1] + nz * off, x1 = q[0] + nx * off, z1 = q[1] + nz * off;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([x0, y0, z0, x1, y0, z1, x1, y1, z1, x0, y0, z0, x1, y1, z1, x0, y1, z0], 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute([nx, 0, nz, nx, 0, nz, nx, 0, nz, nx, 0, nz, nx, 0, nz, nx, 0, nz], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([s0, v0, s1, v0, s1, v1, s0, v0, s1, v1, s0, v1], 2));
    this.add(mat, g);
  }

  box(mat: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number, nx: number, nz: number) {
    const g = orientedBox(w, h, d, x, y, z, nx, nz);
    metreUVs(g);
    this.add(mat, g);
  }

  /** A window centred `s` metres along an edge (from p), its bottom at y. */
  window(e: Edge, s: number, y: number, spec: WindowSpec) {
    const len = Math.hypot(e.q[0] - e.p[0], e.q[1] - e.p[1]);
    const tx = (e.q[0] - e.p[0]) / len, tz = (e.q[1] - e.p[1]) / len;
    const { w, h } = spec, off = spec.proud ?? 0.03;
    const key = JSON.stringify([w, h, spec.cols, spec.rows, spec.frame, spec.spandrel]);
    let mat = this.glass.get(key);
    if (!mat) this.glass.set(key, (mat = this.ctx.wallMat(windowTexture(spec), 0.3, 1.5)));
    const cx = e.p[0] + tx * s, cz = e.p[1] + tz * s;
    this.wall(mat, [cx - (tx * w) / 2, cz - (tz * w) / 2], [cx + (tx * w) / 2, cz + (tz * w) / 2], e.nx, e.nz, y, y + h, off, 1, true);
    // A frame standing a little out of the wall, so each window throws a thin shadow
    const trim = spec.frame === 'dark' ? this.ctx.shared.fascia : this.ctx.shared.silver;
    const d = off + 0.05, o = d / 2;
    for (const k of [-1, 1]) this.box(trim, 0.07, h + 0.07, d, cx + tx * k * (w / 2) + e.nx * o, y + h / 2, cz + tz * k * (w / 2) + e.nz * o, e.nx, e.nz);
    this.box(trim, w + 0.07, 0.07, d, cx + e.nx * o, y + h, cz + e.nz * o, e.nx, e.nz);
    if (spec.sill !== false) this.box(this.ctx.shared.plinth, w + 0.2, 0.09, off + 0.12, cx + e.nx * (off + 0.12) / 2, y - 0.045, cz + e.nz * (off + 0.12) / 2, e.nx, e.nz);
    else this.box(trim, w + 0.07, 0.07, d, cx + e.nx * o, y, cz + e.nz * o, e.nx, e.nz);
  }

  build(g: THREE.Group) {
    for (const [mat, list] of this.parts) {
      const m = new THREE.Mesh(mergeGeometries(list, false)!, mat);
      m.castShadow = m.receiveShadow = true;
      g.add(m);
    }
  }
}
