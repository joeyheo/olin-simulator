import * as THREE from 'three';
import { olinShapes } from './olinPaving';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { SeasonPreset, Vec2 } from '../types';
import { CAMPUS_STYLES } from '../data/campusStyles';
import { ARCH_H, CampusGeo, distToSegmentSq, mulberry32, pointInPolygon } from './geo';
import { buildContextBuildings, type ContextBuilding, type ContextMaterials } from './contextBuildings';
import { ensureClockwiseXZ, createPolygonSlab } from './landmarks/util';
import { leafMaterial, makeOrganicCrown } from './foliage';
import { makeLimb } from './pathsAndLandscape';
import { createSignTexture } from './textures';
import { paintGround, patchGround } from './groundPaint';
import type { GroundShape } from '../data/olinGround';
import { OVERHEAD, polygonArea, polygonCentre, type Region, type RegionArea, type RegionBuilding, type RegionLine } from './region';
import { OPEN_LAWNS, REGION_LANDMARKS } from './regionLandmarks';

/**
 * Draws Babson, Wellesley and the land between them around the player.
 *
 * Always there: the ground (lidar, 8 m grid, in 320 m tiles), a horizon beyond it, and open water.
 * Streamed in 256 m tiles as you move: buildings, roads, paths, pitches, trees and signs. One tile
 * is built every few frames and dropped again when it is far behind.
 *
 * Measured: outlines, routes, ground height, how much tree cover. Not measured: each tree. Trees
 * are scattered to match the canopy percent of the 30 m NLCD map, so no single one is a real tree.
 */

const TILE = 256;
const GROUND_CELLS = 40;
const STATION = 4;

interface Run {
  line: RegionLine;
  /** Segments [from, to) of the line's own points */
  from: number;
  to: number;
}

interface TileSource {
  buildings: RegionBuilding[];
  roads: Run[];
  paths: Run[];
  rails: { p: Vec2[] }[];
  areas: RegionArea[];
  trees: Vec2[];
}

interface Tile {
  key: string;
  cx: number;
  cz: number;
  group: THREE.Group;
  signs: THREE.Group;
  near: THREE.Object3D[];
  far: THREE.Object3D[];
  crowns: { mesh: THREE.InstancedMesh; kind: 'broad' | 'pine'; seeds: Float32Array }[];
  own: { dispose(): void }[];
}

/** A square of lawn, with its roads and walks painted in while the player is near enough to see them. */
interface GroundTile {
  mesh: THREE.Mesh;
  cx: number;
  cz: number;
  x0: number;
  z0: number;
  w: number;
  d: number;
  paint: ReturnType<typeof patchGround>;
  tex?: THREE.Texture;
}

type MatKey = 'lines' | 'walk' | 'road' | 'rail';

const SEASON_TREES: Record<SeasonPreset, { broad: string[]; pine: string[] }> = {
  autumn: {
    broad: ['#d64527', '#e67822', '#f0b429', '#b83227', '#9e4624', '#c26927', '#7b8c38', '#ad5929', '#d4942a'],
    pine: ['#285234', '#2f5e3b', '#1f472c', '#356640'],
  },
  spring: {
    broad: ['#4ea345', '#64b851', '#45963e', '#76c25b', '#3f853c', '#509c44', '#387a38'],
    pine: ['#2b5e38', '#336b40', '#245230', '#3a7547'],
  },
  winter: {
    broad: ['#cfd8e2', '#b9c6d4', '#a39b92', '#c3ced9', '#998f86', '#8e867f'],
    pine: ['#4d6e62', '#628076', '#89a39b', '#3d5c52'],
  },
};

const AREA_SURFACE: Partial<Record<RegionArea['k'], GroundShape['s']>> = { parking: 'asphalt', tennis: 'court', court: 'court', turf: 'court' };

/**
 * Remove the part of a mesh inside a convex box. Each plane is [nx, ny, nz, d, side]: inside is where
 * (n·p - d) * side > 0. Triangles across the edge are split; every attribute is interpolated.
 */
function cutBox(g: THREE.BufferGeometry, planes: number[][]) {
  const names = Object.keys(g.attributes);
  const attrs = names.map((n) => g.attributes[n] as THREE.BufferAttribute);
  const sizes = attrs.map((a) => a.itemSize);
  const P = sizes.slice(0, names.indexOf('position')).reduce((a, b) => a + b, 0);
  const vert = (i: number) => attrs.flatMap((a, k) => Array.from({ length: sizes[k] }, (_, c) => a.getComponent(i, c)));
  const n = g.index ? g.index.count : attrs[0].count;
  const out: number[][] = [];
  const side = (v: number[], q: number[]) => (v[P] * q[0] + v[P + 1] * q[1] + v[P + 2] * q[2] - q[3]) * q[4];
  const part = (poly: number[][], q: number[], keep: number) => {
    const r: number[][] = [];
    poly.forEach((a, i) => {
      const b = poly[(i + 1) % poly.length];
      const da = side(a, q) * keep, db = side(b, q) * keep;
      if (da >= 0) r.push(a);
      if (da * db < 0) r.push(a.map((x, c) => x + (b[c] - x) * (da / (da - db))));
    });
    return r;
  };
  const fan = (poly: number[][]) => {
    for (let i = 1; i + 1 < poly.length; i++) out.push(poly[0], poly[i], poly[i + 1]);
  };
  for (let i = 0; i < n; i += 3) {
    let poly = [0, 1, 2].map((k) => vert(g.index ? g.index.getX(i + k) : i + k));
    if (planes.some((q) => poly.every((v) => side(v, q) <= 0))) {
      fan(poly);
      continue;
    }
    for (const q of planes) {
      fan(part(poly, q, -1));
      poly = part(poly, q, 1);
      if (poly.length < 3) break;
    }
  }
  let o = 0;
  names.forEach((name, k) => {
    const from = o;
    g.setAttribute(name, new THREE.Float32BufferAttribute(out.flatMap((v) => v.slice(from, from + sizes[k])), sizes[k]));
    o += sizes[k];
  });
  g.setIndex(null);
}

/** Two yellow lines with a gap, for the middle of the main roads. */
function centreLines(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 32;
  c.height = 4;
  const g = c.getContext('2d')!;
  g.fillStyle = '#c39a35';
  g.fillRect(2, 0, 9, 4);
  g.fillRect(21, 0, 9, 4);
  const t = new THREE.CanvasTexture(c);
  t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class RegionWorld {
  public readonly group = new THREE.Group();
  private readonly ground: GroundTile[] = [];
  private readonly horizon: THREE.Mesh;
  private readonly source = new Map<string, TileSource>();
  private readonly tiles = new Map<string, Tile>();
  private readonly mats: Record<MatKey, THREE.MeshStandardMaterial>;
  private readonly water: THREE.MeshStandardMaterial;
  private readonly bark: THREE.MeshStandardMaterial;
  private readonly leaf: THREE.MeshStandardMaterial;
  private readonly rail: THREE.MeshStandardMaterial;
  private readonly canopy: THREE.MeshStandardMaterial;
  private readonly glowMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, emissive: '#ffcf8f', emissiveIntensity: 0 });
  private readonly landmarkMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
  private readonly archMat = new THREE.MeshStandardMaterial({ color: '#8d857a', roughness: 0.95, side: THREE.DoubleSide });
  private readonly treeGeo: Record<'broad' | 'pine', { wood: THREE.BufferGeometry; near: THREE.BufferGeometry; far: THREE.BufferGeometry }>;
  private readonly region: Region;
  private season: SeasonPreset = 'autumn';
  private retro = false;
  private lawnMap: THREE.Texture | null = null;
  private signsVisible = true;
  private wait = 0;
  /** Called with every newly built tile, so the PS2 look can restyle any material it has not seen. */
  public onTile: (root: THREE.Object3D) => void = () => {};

  /** What is built within a tile of (x, z) or further: the roof map measures these. */
  tileGroups(): THREE.Object3D[] {
    return [...this.tiles.values()].map((t) => t.group);
  }
  /** How far out buildings and trees are kept. */
  public readonly radius: number;

  constructor(
    private readonly geo: CampusGeo,
    grass: THREE.MeshStandardMaterial,
    private readonly contextMats: ContextMaterials,
    private readonly touch: boolean,
    private readonly paver: THREE.Texture
  ) {
    this.region = geo.region!;
    this.radius = touch ? 430 : 640;
    for (const l of REGION_LANDMARKS) for (const [a, b] of l.walls ?? []) geo.addSegmentCollider(a, b, 0.45, 0.8, 'Low wall');
    this.group.name = 'region';

    const flat = (o: THREE.MeshStandardMaterialParameters, lift = -1) =>
      new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0.02, polygonOffset: true, polygonOffsetFactor: lift, ...o });
    this.mats = {
      lines: flat({ map: centreLines(), transparent: true, depthWrite: false }, -4),
      // Only bridge decks are strips now; everything on the ground is painted into it
      road: flat({ color: '#6f7173' }, -2),
      walk: flat({ color: '#b3aea4' }, -3),
      rail: flat({ color: '#8b857c' }),
    };
    this.water = new THREE.MeshStandardMaterial({ color: '#3f6478', roughness: 0.18, metalness: 0.35 });
    this.bark = new THREE.MeshStandardMaterial({ color: '#5c4433', roughness: 0.95 });
    this.leaf = leafMaterial();
    this.rail = new THREE.MeshStandardMaterial({ color: '#6b6f72', roughness: 0.7, metalness: 0.3 });
    this.canopy = new THREE.MeshStandardMaterial({ color: '#6a5a50', roughness: 0.7, metalness: 0.2 });

    this.treeGeo = {
      broad: {
        wood: makeLimb(0, 0, 0, 0.03, 5.2, 0.02, 0.36, 0.14, 5),
        near: makeOrganicCrown([[0.9, 6.0, 0.5, 2.5, 2.0, 2.4], [-1.2, 6.2, 0.5, 2.3, 1.9, 2.3], [0.1, 7.2, -0.8, 2.3, 1.9, 2.2]], 1001, 22),
        far: makeOrganicCrown([[0, 6.6, 0, 3.0, 2.5, 3.0]], 1002, 0),
      },
      pine: {
        wood: makeLimb(0, 0, 0, 0, 9.5, 0, 0.32, 0.08, 5),
        near: makeOrganicCrown([[0, 4.2, 0, 2.7, 1.3, 2.6], [0, 6.8, 0, 2.1, 1.3, 2.0], [0, 9.3, 0, 1.4, 1.5, 1.4]], 1003, 24, true),
        far: makeOrganicCrown([[0, 6.4, 0, 2.1, 4.0, 2.1]], 1004, 0),
      },
    };

    this.lawnMap = grass.map;
    this.buildGround(grass);
    this.horizon = this.buildHorizon();
    this.group.add(this.horizon);
    this.buildWater();
    this.indexTiles();
    this.setSeason('autumn');
  }

  // ---------------------------------------------------------------- always there

  private buildGround(mat: THREE.MeshStandardMaterial) {
    const g = this.region.data.grid;
    const core = this.region.data.core;
    const h = this.region.heights;
    const inCore = (x: number, z: number, pad: number) =>
      x > core.minX + pad && x < core.maxX - pad && z > core.minZ + pad && z < core.maxZ - pad;
    for (let r0 = 0; r0 < g.rows - 1; r0 += GROUND_CELLS)
      for (let c0 = 0; c0 < g.cols - 1; c0 += GROUND_CELLS) {
        const nc = Math.min(GROUND_CELLS, g.cols - 1 - c0);
        const nr = Math.min(GROUND_CELLS, g.rows - 1 - r0);
        const W = nc + 1;
        const pos = new Float32Array(W * (nr + 1) * 3);
        const nor = new Float32Array(pos.length);
        const uv = new Float32Array(W * (nr + 1) * 2);
        const idx: number[] = [];
        const H = (c: number, r: number) => h[Math.max(0, Math.min(g.rows - 1, r)) * g.cols + Math.max(0, Math.min(g.cols - 1, c))] / 100;
        const n = new THREE.Vector3();
        for (let r = 0; r <= nr; r++)
          for (let c = 0; c <= nc; c++) {
            const i = r * W + c;
            const x = g.minX + (c0 + c) * g.step, z = g.minZ + (r0 + r) * g.step;
            // Under the edge of Olin's own ground mesh, sit a little lower so the two never flicker
            pos.set([x, H(c0 + c, r0 + r) - (inCore(x, z, 0.5) ? 0.6 : 0), z], i * 3);
            n.set(H(c0 + c - 1, r0 + r) - H(c0 + c + 1, r0 + r), 2 * g.step, H(c0 + c, r0 + r - 1) - H(c0 + c, r0 + r + 1)).normalize();
            nor.set([n.x, n.y, n.z], i * 3);
            uv.set([(x - g.minX) / 7.5, (z - g.minZ) / 7.5], i * 2);
            if (r < nr && c < nc && !inCore(x + g.step / 2, z + g.step / 2, g.step * 2)) {
              idx.push(i, i + W, i + 1, i + W, i + W + 1, i + 1);
            }
          }
        if (!idx.length) continue;
        const geom = new THREE.BufferGeometry();
        geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        geom.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
        geom.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
        geom.setAttribute('color', new THREE.BufferAttribute(new Float32Array(pos.length), 3));
        geom.setIndex(idx);
        geom.computeBoundingSphere();
        const own = mat.clone();
        const paint = patchGround(own, this.paver);
        const mesh = new THREE.Mesh(geom, own);
        mesh.receiveShadow = true;
        const x0 = g.minX + c0 * g.step, z0 = g.minZ + r0 * g.step, w = nc * g.step, d = nr * g.step;
        this.ground.push({ mesh, cx: x0 + w / 2, cz: z0 + d / 2, x0, z0, w, d, paint });
        this.group.add(mesh);
      }
  }

  /** Everything paved that touches a square of ground, in painting order. */
  private shapesOn(t: GroundTile): GroundShape[] {
    const d = this.region.data;
    const touches = (p: Vec2[], pad: number) => {
      let a = Infinity, b = -Infinity, c = Infinity, e = -Infinity;
      for (const [x, z] of p) {
        a = Math.min(a, x); b = Math.max(b, x); c = Math.min(c, z); e = Math.max(e, z);
      }
      return b > t.x0 - pad && a < t.x0 + t.w + pad && e > t.z0 - pad && c < t.z0 + t.d + pad;
    };
    const out: GroundShape[] = [];
    const lot = (a: RegionArea) => AREA_SURFACE[a.k] === 'asphalt';
    for (const a of d.areas) if (AREA_SURFACE[a.k] && !lot(a) && touches(a.p, 2)) out.push({ s: AREA_SURFACE[a.k]!, poly: a.p });
    for (const l of d.paths) if (!l.b && touches(l.p, 6)) out.push({ s: l.s ? 'mulch' : 'concrete', line: l.p, w: l.w, curve: true });
    for (const l of d.roads) if (!l.b && touches(l.p, 12)) out.push({ s: 'oldAsphalt', line: l.p, w: l.w, curve: true });
    // Lots last: the map's driving aisles run through them and are the same tarmac
    for (const a of d.areas) if (lot(a) && touches(a.p, 2)) out.push({ s: 'asphalt', poly: a.p });
    return out;
  }

  /** Paint the nearest bare square, or wipe one far behind. At most one a call. */
  private paintNear(x: number, z: number, reach: number): boolean {
    let next: GroundTile | null = null, best = reach;
    for (const t of this.ground) {
      const d = Math.hypot(Math.max(Math.abs(x - t.cx) - t.w / 2, 0), Math.max(Math.abs(z - t.cz) - t.d / 2, 0));
      if (t.tex && d > reach + 260) {
        t.paint.set(null);
        t.tex.dispose();
        t.tex = undefined;
      } else if (!t.tex && d < best) {
        best = d;
        next = t;
      }
    }
    if (!next) return false;
    const map = paintGround(next.x0, next.z0, next.w, next.d, this.touch ? 512 : 1024, this.shapesOn(next));
    next.tex = map.tex;
    next.paint.set(map);
    return true;
  }

  /** Land beyond the mapped area: the edge heights carried outward into the haze. Invented, and out of reach. */
  private buildHorizon(): THREE.Mesh {
    const g = this.region.data.grid;
    const x1 = g.minX + (g.cols - 1) * g.step, z1 = g.minZ + (g.rows - 1) * g.step;
    const rim: [number, number, number, number][] = [];
    const push = (ax: number, az: number, bx: number, bz: number, ox: number, oz: number) => {
      const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 64);
      for (let i = 0; i <= n; i++) rim.push([ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n, ox, oz]);
    };
    push(g.minX, g.minZ, x1, g.minZ, 0, -1);
    push(x1, g.minZ, x1, z1, 1, 0);
    push(x1, z1, g.minX, z1, 0, 1);
    push(g.minX, z1, g.minX, g.minZ, -1, 0);
    const pos: number[] = [], idx: number[] = [];
    const rings = [0, 90, 300, 700, 1400];
    for (const [x, z, ox, oz] of rim)
      for (const d of rings) {
        const px = x + ox * d, pz = z + oz * d;
        const wave = d ? (Math.sin(px * 0.008) * Math.cos(pz * 0.007) * 9 + d * 0.012) * Math.min(1, d / 300) : -0.3;
        pos.push(px, this.region.ground(x, z) + wave, pz);
      }
    const R = rings.length;
    for (let i = 0; i < rim.length; i++) {
      const j = (i + 1) % rim.length;
      for (let k = 0; k < R - 1; k++) {
        const a = i * R + k, b = j * R + k;
        idx.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geom.setIndex(idx);
    geom.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ color: '#7d935c', roughness: 0.98, side: THREE.DoubleSide });
    mat.userData.grain = { tile: 5, amp: 0.3 };
    return new THREE.Mesh(geom, mat);
  }

  private buildWater() {
    const parts: THREE.BufferGeometry[] = [];
    for (const a of this.region.data.areas) {
      if (a.k !== 'water' && a.k !== 'pool') continue;
      const y = a.y ?? this.region.ground(...polygonCentre(a.p));
      const shape = new THREE.Shape(a.p.map(([x, z]) => new THREE.Vector2(x, -z)));
      const g = new THREE.ShapeGeometry(shape);
      g.rotateX(-Math.PI / 2);
      g.translate(0, y + 0.12, 0);
      parts.push(g);
    }
    if (!parts.length) return;
    const mesh = new THREE.Mesh(mergeGeometries(parts), this.water);
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  // ---------------------------------------------------------------- tiles

  private keyOf(x: number, z: number): string {
    return `${Math.floor(x / TILE)},${Math.floor(z / TILE)}`;
  }

  private src(key: string): TileSource {
    let s = this.source.get(key);
    if (!s) this.source.set(key, (s = { buildings: [], roads: [], paths: [], rails: [], areas: [], trees: [] }));
    return s;
  }

  private indexTiles() {
    const d = this.region.data;
    for (const b of d.buildings) this.src(this.keyOf(...polygonCentre(b.p))).buildings.push(b);
    for (const kind of ['roads', 'paths'] as const)
      for (const line of d[kind]) {
        let from = 0;
        let key = '';
        for (let i = 0; i + 1 < line.p.length; i++) {
          const k = this.keyOf((line.p[i][0] + line.p[i + 1][0]) / 2, (line.p[i][1] + line.p[i + 1][1]) / 2);
          if (key && k !== key) {
            this.src(key)[kind].push({ line, from, to: i });
            from = i;
          }
          key = k;
        }
        if (key) this.src(key)[kind].push({ line, from, to: line.p.length - 1 });
      }
    for (const r of d.rails)
      for (let i = 0; i + 1 < r.p.length; i++)
        this.src(this.keyOf((r.p[i][0] + r.p[i + 1][0]) / 2, (r.p[i][1] + r.p[i + 1][1]) / 2)).rails.push({ p: [r.p[i], r.p[i + 1]] });
    for (const a of d.areas) if (AREA_SURFACE[a.k]) this.src(this.keyOf(...polygonCentre(a.p))).areas.push(a);
    for (const t of d.trees) this.src(this.keyOf(...t)).trees.push(t);
    // Woods have tiles too, even where nothing is mapped
    const w = d.world;
    for (let x = w.minX; x <= w.maxX; x += TILE / 2) for (let z = w.minZ; z <= w.maxZ; z += TILE / 2) this.src(this.keyOf(x, z));
  }

  /** Build what the player needs right now (after a teleport), without waiting for the stream. */
  prime(x: number, z: number, radius = 300) {
    for (const { key } of this.wanted(x, z, radius)) if (!this.tiles.has(key)) this.buildTile(key);
    while (this.paintNear(x, z, radius));
    this.sort(x, z);
  }

  private wanted(x: number, z: number, radius: number): { key: string; d: number }[] {
    const out: { key: string; d: number }[] = [];
    const R = Math.ceil(radius / TILE) + 1;
    const tx = Math.floor(x / TILE), tz = Math.floor(z / TILE);
    for (let i = tx - R; i <= tx + R; i++)
      for (let j = tz - R; j <= tz + R; j++) {
        const key = `${i},${j}`;
        if (!this.source.has(key)) continue;
        const d = Math.hypot(Math.max(i * TILE - x, 0, x - (i + 1) * TILE), Math.max(j * TILE - z, 0, z - (j + 1) * TILE));
        if (d <= radius) out.push({ key, d });
      }
    return out.sort((a, b) => a.d - b.d);
  }

  update(x: number, z: number) {
    if (this.wait > 0) {
      this.wait--;
      return;
    }
    this.wait = 3;
    const next = this.wanted(x, z, this.radius).find((w) => !this.tiles.has(w.key));
    if (next) this.buildTile(next.key);
    else this.paintNear(x, z, this.radius + 60);
    this.sort(x, z);
  }

  /** Drop far tiles, pick near or far trees, and hide ground nobody can see through the haze. */
  private sort(x: number, z: number) {
    for (const t of [...this.tiles.values()]) {
      const d = Math.hypot(Math.max(Math.abs(x - t.cx) - TILE / 2, 0), Math.max(Math.abs(z - t.cz) - TILE / 2, 0));
      if (d > this.radius + 180) {
        this.dropTile(t);
        continue;
      }
      const near = d < 150;
      for (const o of t.near) o.visible = near;
      for (const o of t.far) o.visible = !near;
    }
    for (const g of this.ground) g.mesh.visible = Math.hypot(x - g.cx, z - g.cz) < 1650;
  }

  private dropTile(t: Tile) {
    this.group.remove(t.group);
    for (const o of t.own) o.dispose();
    this.region.trunks.delete(t.key);
    this.tiles.delete(t.key);
  }

  private buildTile(key: string) {
    const s = this.source.get(key)!;
    const [i, j] = key.split(',').map(Number);
    const tile: Tile = {
      key, cx: (i + 0.5) * TILE, cz: (j + 0.5) * TILE,
      group: new THREE.Group(), signs: new THREE.Group(), near: [], far: [], crowns: [], own: [],
    };
    const add = (geom: THREE.BufferGeometry | null, mat: THREE.Material, cast = false) => {
      if (!geom) return;
      const m = new THREE.Mesh(geom, mat);
      m.receiveShadow = true;
      m.castShadow = cast;
      tile.group.add(m);
      tile.own.push(geom);
    };

    // Roads and paths: one mesh per surface
    const strips: Record<string, number[][]> = {};
    const strip = (k: MatKey) => (strips[k] ??= [[], [], []]);
    for (const r of s.roads) {
      if (r.line.b) this.ribbon(r.line, r.from, r.to, r.line.w, 0.12, 10, strip('road'));
      const main = r.line.k === 'primary' || r.line.k === 'secondary' || r.line.k === 'tertiary';
      if (main) this.ribbon(r.line, r.from, r.to, 0.42, r.line.b ? 0.15 : 0.035, 4, strip('lines'), 0);
    }
    for (const r of s.paths) if (r.line.b) this.ribbon(r.line, r.from, r.to, r.line.w, 0.15, 4.5, strip('walk'));
    for (const r of s.rails) this.ribbon({ id: '', k: 'rail', w: 4, p: r.p }, 0, 1, 4, 0.1, 5, strip('rail'));
    for (const [k, [pos, uv, idx]] of Object.entries(strips)) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      add(g, this.mats[k as MatKey]);
    }
    const railings = this.railings(s);
    if (railings) add(railings, this.rail, true);

    // Buildings
    const list: ContextBuilding[] = [];
    for (const b of s.buildings) {
      if (OVERHEAD.has(b.k)) {
        const y = this.geo.getPolygonAvgElevation(b.p);
        add(createPolygonSlab(ensureClockwiseXZ(b.p), y + (b.k === 'bridge' ? 4.4 : 3.4), b.k === 'bridge' ? 3.4 : 0.35), this.canopy, true);
        continue;
      }
      const style = CAMPUS_STYLES[b.id];
      const area = polygonArea(b.p);
      const big = area > 480 && b.k !== 'detached' && b.k !== 'terrace';
      const shop = ['retail', 'commercial', 'industrial', 'office'].includes(b.k);
      list.push({
        id: b.id, name: b.n ?? '', levels: b.l ?? 2, height: 8, roofStyle: '', center: polygonCentre(b.p), area, polygon: b.p,
        category: shop || (big && !b.c) ? 'neighbor_commercial' : area < 70 || b.k.startsWith('garage') || b.k === 'shed' ? 'shed' : 'neighbor',
        style: style ?? (b.c && area > 300
          ? { kind: 'brickGeorgian', storeys: b.l ?? 2 }
          : b.k === 'apartments' ? { kind: 'brick70', storeys: b.l ?? 3, storeyH: 3 }
          : shop && area < 900 ? { kind: 'commercial', storeys: 1, storeyH: 4.6 } : undefined),
        doors: b.d, holes: b.h,
      });
      if (b.c && b.n) this.sign(tile, b, style ? style.storeys * (style.storeyH ?? 3.6) : 8);
    }
    if (list.length) {
      const roads = s.roads.map((r) => ({ points: r.line.p }));
      const g = buildContextBuildings(this.geo, list, this.contextMats, roads);
      g.traverse((o) => (o as THREE.Mesh).isMesh && tile.own.push((o as THREE.Mesh).geometry));
      tile.group.add(g);
    }

    // Archways: cut the opening out of the walls and line it, so you go through a passage and not a wall
    for (const [ax, az, bx, bz, half] of this.region.data.passages) {
      if (this.keyOf((ax + bx) / 2, (az + bz) / 2) !== key) continue;
      const L = Math.hypot(bx - ax, bz - az) || 1;
      const ux = (bx - ax) / L, uz = (bz - az) / L;
      const y0 = this.geo.getElevation(ax, az), y1 = this.geo.getElevation(bx, bz);
      const top = Math.max(y0, y1) + ARCH_H;
      const OUT = 1.6;
      tile.group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.name === 'ctx-walls' || m.name === 'ctx-trim') cutBox(m.geometry, [
          [ux, 0, uz, ax * ux + az * uz - OUT, 1], [ux, 0, uz, bx * ux + bz * uz + OUT, -1],
          [-uz, 0, ux, ax * -uz + az * ux - half, 1], [-uz, 0, ux, ax * -uz + az * ux + half, -1],
          [0, 1, 0, top, -1],
        ]);
      });
      const p: number[] = [];
      const at = (t: number, s: number, y: number) => [ax + ux * t - uz * half * s, y, az + uz * t + ux * half * s];
      const quad = (a: number[], b: number[], c: number[], d: number[]) => p.push(...a, ...b, ...c, ...a, ...c, ...d);
      const E = 0.12;
      for (const s of [-1, 1]) quad(at(-E, s, y0 - 1.5), at(L + E, s, y1 - 1.5), at(L + E, s, top), at(-E, s, top));
      quad(at(-E, -1, top), at(L + E, -1, top), at(L + E, 1, top), at(-E, 1, top));
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
      g.computeVertexNormals();
      add(g, this.archMat);
    }

    // The few things modelled by hand: towers, domes, the globe
    for (const l of REGION_LANDMARKS) {
      if (this.keyOf(l.at[0], l.at[1]) !== key) continue;
      const m = l.build(this.geo.getElevation(l.at[0], l.at[1]));
      m.position.x += l.at[0];
      m.position.z += l.at[1];
      m.castShadow = m.receiveShadow = true;
      // Lit like the walls beside them, sky light included
      if (!m.children.length && !m.userData.ownMaterial) m.material = l.part === 'glow' ? this.glowMat : this.landmarkMat;
      else tile.own.push(m.material as THREE.Material);
      m.name = l.part ?? 'landmark';
      m.visible = l.part !== 'flowers' || this.season !== 'winter';
      tile.own.push(m.geometry);
      tile.group.add(m);
    }

    this.plant(tile, s);
    tile.signs.visible = this.signsVisible;
    tile.group.add(tile.signs);
    this.group.add(tile.group);
    this.tiles.set(key, tile);
    this.tint(tile);
    this.geo.roofs?.invalidate(tile.cx, tile.cz, TILE / 2 + 80);
    this.onTile(tile.group);
  }

  private sign(tile: Tile, b: RegionBuilding, h: number) {
    const babson = b.c === 'babson';
    const tex = createSignTexture(b.n!.toUpperCase(), babson ? 'Babson College' : 'Wellesley College', babson ? '#00a35c' : '#3f7bd1');
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
    const sprite = new THREE.Sprite(mat);
    const [x, z] = polygonCentre(b.p);
    sprite.position.set(x, this.geo.getPolygonAvgElevation(b.p) + h + 6, z);
    sprite.scale.set(12, 12 * (144 / 512), 1);
    tile.signs.add(sprite);
    tile.own.push(tex, mat);
  }

  // ---------------------------------------------------------------- shapes on the ground

  private ribbon(line: RegionLine, from: number, to: number, width: number, lift: number, repeat: number, out: number[][], skirt = 0.3) {
    const [pos, uv, idx] = out;
    const p = line.p;
    const last = p.length - 1;
    const deckY = line.b ? this.region.bridgeY(line) : null;
    let along = 0;
    for (let i = 1; i <= from; i++) along += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
    const dir = (i: number): Vec2 => {
      const a = p[Math.max(0, i)], b = p[Math.min(last, i + 1)];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    };
    /** Mitred offset direction at a vertex of the whole line, so tiles meet exactly. */
    const mitre = (i: number): Vec2 => {
      const a = i > 0 ? dir(i - 1) : dir(0);
      const b = i < last ? dir(i) : a;
      let nx = -(a[1] + b[1]), nz = a[0] + b[0];
      const l = Math.hypot(nx, nz);
      if (l < 0.3) return [-b[1], b[0]];
      nx /= l; nz /= l;
      const c = Math.max(0.6, nx * -b[1] + nz * b[0]);
      return [nx / c, nz / c];
    };
    let prev = -1;
    for (let i = from; i < to; i++) {
      const [ax, az] = p[i], [bx, bz] = p[i + 1];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.01) continue;
      const ma = mitre(i), mb = mitre(i + 1), d = dir(i);
      const n = Math.max(1, Math.ceil(len / STATION));
      for (let k = i === from || prev < 0 ? 0 : 1; k <= n; k++) {
        const t = k / n;
        const x = ax + (bx - ax) * t, z = az + (bz - az) * t;
        const o: Vec2 = k === 0 ? ma : k === n ? mb : [-d[1], d[0]];
        const base = pos.length / 3;
        const v = (along + len * t) / repeat;
        const dy = deckY?.(along + len * t);
        for (const [side, drop] of [[-1, skirt], [-1, 0], [0, 0], [1, 0], [1, skirt]]) {
          const px = x + (o[0] * side * width) / 2, pz = z + (o[1] * side * width) / 2;
          pos.push(px, (dy ?? this.geo.getElevation(px, pz)) + lift - drop, pz);
          uv.push((side + 1) / 2, v);
        }
        if (prev >= 0) for (let q = 0; q < 4; q++) idx.push(prev + q, prev + q + 1, base + q, prev + q + 1, base + q + 1, base + q);
        prev = base;
      }
      along += len;
    }
  }

  private railings(s: TileSource): THREE.BufferGeometry | null {
    const parts: THREE.BufferGeometry[] = [];
    for (const r of [...s.roads, ...s.paths]) {
      if (!r.line.b || r.from > 0) continue;
      const yAt = this.region.bridgeY(r.line);
      let d = 0;
      for (let i = 1; i < r.line.p.length; i++) {
        const [ax, az] = r.line.p[i - 1], [bx, bz] = r.line.p[i];
        const L = Math.hypot(bx - ax, bz - az);
        if (L < 0.1) continue;
        const nx = -(bz - az) / L, nz = (bx - ax) / L;
        for (const side of [-1, 1]) {
          const o = side * (r.line.w / 2 + 0.05);
          const ya = yAt(d) + 0.1, yb = yAt(d + L) + 0.1;
          parts.push(makeLimb(ax + nx * o, ya + 1.05, az + nz * o, bx + nx * o, yb + 1.05, bz + nz * o, 0.05, 0.05, 4));
          parts.push(makeLimb(ax + nx * o, ya + 0.55, az + nz * o, bx + nx * o, yb + 0.55, bz + nz * o, 0.04, 0.04, 4));
          const n = Math.max(1, Math.round(L / 2.5));
          for (let k = 0; k <= n; k++) {
            const t = k / n;
            const x = ax + (bx - ax) * t + nx * o, z = az + (bz - az) * t + nz * o, y = ya + (yb - ya) * t;
            parts.push(makeLimb(x, y - 0.4, z, x, y + 1.05, z, 0.045, 0.045, 4));
          }
        }
        d += L;
      }
    }
    return parts.length ? mergeGeometries(parts) : null;
  }

  // ---------------------------------------------------------------- trees

  private plant(tile: Tile, s: TileSource) {
    const x0 = tile.cx - TILE / 2, z0 = tile.cz - TILE / 2;
    const N = 128;
    const cell = TILE / N;
    const mask = new Uint8Array(N * N);
    const stamp = (minX: number, maxX: number, minZ: number, maxZ: number, hit: (x: number, z: number) => boolean) => {
      for (let r = Math.max(0, Math.floor((minZ - z0) / cell)); r <= Math.min(N - 1, Math.floor((maxZ - z0) / cell)); r++)
        for (let c = Math.max(0, Math.floor((minX - x0) / cell)); c <= Math.min(N - 1, Math.floor((maxX - x0) / cell)); c++) {
          if (!mask[r * N + c] && hit(x0 + (c + 0.5) * cell, z0 + (r + 0.5) * cell)) mask[r * N + c] = 1;
        }
    };
    const [ti, tj] = tile.key.split(',').map(Number);
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++) {
        const q = this.source.get(`${ti + a},${tj + b}`);
        if (!q) continue;
        for (const [runs, pad] of [[q.roads, 2.4], [q.paths, 1.5]] as [Run[], number][])
          for (const r of runs)
            for (let i = r.from; i < r.to; i++) {
              const [ax, az] = r.line.p[i], [bx, bz] = r.line.p[i + 1];
              const w = r.line.w / 2 + pad;
              stamp(Math.min(ax, bx) - w, Math.max(ax, bx) + w, Math.min(az, bz) - w, Math.max(az, bz) + w, (x, z) => distToSegmentSq(x, z, ax, az, bx, bz) < w * w);
            }
      }
    // Olin's own roads and paths run on past its map data's edge, where these trees begin
    const lines: [number, number, number, number, number][] = [];
    const [lx0, lx1, lz0, lz1] = [x0 - 12, x0 + TILE + 12, z0 - 12, z0 + TILE + 12];
    for (const o of olinShapes(this.geo)) {
      if (!o.line) continue;
      for (let i = 1; i < o.line.length; i++) {
        const [ax, az] = o.line[i - 1], [bx, bz] = o.line[i];
        if (Math.max(ax, bx) < lx0 || Math.min(ax, bx) > lx1 || Math.max(az, bz) < lz0 || Math.min(az, bz) > lz1) continue;
        const half = (Array.isArray(o.w) ? Math.max(o.w[i - 1], o.w[i]) : (o.w ?? 2.6)) / 2;
        lines.push([ax, az, bx, bz, half]);
        const w = half + 1.5;
        stamp(Math.min(ax, bx) - w, Math.max(ax, bx) + w, Math.min(az, bz) - w, Math.max(az, bz) + w, (x, z) => distToSegmentSq(x, z, ax, az, bx, bz) < w * w);
      }
    }
    const poly = (p: Vec2[], pad: number) => {
      const xs = p.map((v) => v[0]), zs = p.map((v) => v[1]);
      stamp(Math.min(...xs) - pad, Math.max(...xs) + pad, Math.min(...zs) - pad, Math.max(...zs) + pad, (x, z) => {
        if (pointInPolygon(x, z, p)) return true;
        for (let i = 0; i < p.length; i++) {
          const q = p[(i + 1) % p.length];
          if (distToSegmentSq(x, z, p[i][0], p[i][1], q[0], q[1]) < pad * pad) return true;
        }
        return false;
      });
    };
    const d = this.region.data;
    const over = (p: Vec2[]) => p.some(([x, z]) => Math.abs(x - tile.cx) < TILE && Math.abs(z - tile.cz) < TILE) || pointInPolygon(tile.cx, tile.cz, p);
    for (const b of d.buildings) if (Math.abs(b.p[0][0] - tile.cx) < TILE * 1.2 && Math.abs(b.p[0][1] - tile.cz) < TILE * 1.2) poly(b.p, 3.2);
    for (const a of d.areas) if (['parking', 'tennis', 'baseball', 'court', 'pitch', 'turf', 'water', 'pool'].includes(a.k) && over(a.p)) poly(a.p, 1.2);
    for (const [x, z, r] of OPEN_LAWNS) stamp(x - r, x + r, z - r, z + r, (a, b) => Math.hypot(a - x, b - z) < r);
    for (const l of REGION_LANDMARKS) stamp(l.at[0] - 9, l.at[0] + 9, l.at[1] - 9, l.at[1] + 9, () => true);

    const rng = mulberry32((ti + 500) * 7919 + (tj + 500) * 104729);
    const spots: { x: number; z: number; kind: 'broad' | 'pine'; s: number; tall: number; r: number; seed: number }[] = [];
    const own = this.geo.data.bounds;
    const step = 9.5;
    const world = d.world;
    for (let gz = 0; gz < Math.floor(TILE / step); gz++)
      for (let gx = 0; gx < Math.floor(TILE / step); gx++) {
        const x = x0 + (gx + 0.15 + rng() * 0.7) * step, z = z0 + (gz + 0.15 + rng() * 0.7) * step;
        const roll = rng(), kind = rng(), s1 = rng(), s2 = rng(), rot = rng(), seed = rng();
        if (x > own.minX && x < own.maxX && z > own.minZ && z < own.maxZ) continue; // Olin's own landscape has these
        if (x < world.minX - 80 || x > world.maxX + 80 || z < world.minZ - 80 || z > world.maxZ + 80) continue;
        if (roll > this.region.canopyAt(x, z) * 1.05) continue;
        if (mask[Math.min(N - 1, Math.floor((z - z0) / cell)) * N + Math.min(N - 1, Math.floor((x - x0) / cell))]) continue;
        spots.push({ x, z, kind: kind < 0.72 ? 'broad' : 'pine', s: 1.15 + s1 * 0.6, tall: 1.25 + s2 * 0.6, r: rot * 6.283, seed });
      }
    // Trees OpenStreetMap maps: a hand-placed point can land on the path beside it, so step those off
    const offPath = (x: number, z: number): Vec2 => {
      for (const [ax, az, bx, bz, half] of lines) {
        const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
        const ox = x - ax - dx * t, oz = z - az - dz * t, d = Math.hypot(ox, oz), want = half + 0.8;
        if (d >= want) continue;
        const l = Math.hypot(dx, dz) || 1, [ux, uz] = d > 0.05 ? [ox / d, oz / d] : [-dz / l, dx / l];
        x += ux * (want - d);
        z += uz * (want - d);
      }
      return [x, z];
    };
    for (const [x, z] of s.trees.map((t) => offPath(...t))) spots.push({ x, z, kind: 'broad', s: 1.4, tall: 1.5, r: 0, seed: rng() });

    const trunks = new Float32Array(spots.length * 3);
    spots.forEach((t, i) => trunks.set([t.x, t.z, 0.34 * t.s], i * 3));
    this.region.trunks.set(tile.key, trunks);

    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), sc = new THREE.Vector3();
    for (const kind of ['broad', 'pine'] as const) {
      const list = spots.filter((t) => t.kind === kind);
      if (!list.length) continue;
      const geo = this.treeGeo[kind];
      const wood = new THREE.InstancedMesh(geo.wood, this.bark, list.length);
      const near = new THREE.InstancedMesh(geo.near, this.leaf, list.length);
      const far = new THREE.InstancedMesh(geo.far, this.leaf, list.length);
      const seeds = new Float32Array(list.length);
      list.forEach((t, i) => {
        m.compose(v.set(t.x, this.geo.getElevation(t.x, t.z) - 0.15, t.z), q.setFromAxisAngle(up, t.r), sc.set(t.s, t.tall, t.s));
        near.setMatrixAt(i, m);
        seeds[i] = t.seed;
      });
      wood.instanceMatrix = far.instanceMatrix = near.instanceMatrix;
      near.castShadow = wood.castShadow = near.receiveShadow = true;
      tile.near.push(near, wood);
      tile.far.push(far);
      tile.crowns.push({ mesh: near, kind, seeds }, { mesh: far, kind, seeds });
      tile.group.add(wood, near, far);
      tile.own.push(wood, near, far);
    }
  }

  private tint(tile: Tile) {
    const c = new THREE.Color();
    for (const { mesh, kind, seeds } of tile.crowns) {
      const pal = SEASON_TREES[this.season][kind];
      for (let i = 0; i < seeds.length; i++) mesh.setColorAt(i, c.set(pal[Math.floor(seeds[i] * pal.length)]));
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  // ---------------------------------------------------------------- season, look, signs

  setSignsVisible(on: boolean) {
    this.signsVisible = on;
    for (const t of this.tiles.values()) t.signs.visible = on;
  }

  setRetro(on: boolean) {
    if (on === this.retro) return;
    this.retro = on;
    this.setSeason(this.season);
  }

  setSeason(season: SeasonPreset) {
    this.season = season;
    const p = {
      autumn: { lawn: '#86a85f', wood: '#8a7a55', horizon: '#7d935c', grass: '#7fa65a', turf: '#3f8045', wet: '#7d8159', water: '#3f6478' },
      spring: { lawn: '#79ab5c', wood: '#62824a', horizon: '#6a9150', grass: '#74ab57', turf: '#3f8045', wet: '#5f7f55', water: '#46728a' },
      winter: { lawn: '#d2dde8', wood: '#bfc9d4', horizon: '#c3d0dc', grass: '#dbe4ec', turf: '#cfd9e2', wet: '#b4c0c8', water: '#a9bccb' },
    }[season];
    const col = (hex: string) => {
      const c = new THREE.Color(hex);
      return this.retro && season !== 'winter' ? c.lerp(new THREE.Color(season === 'autumn' ? '#77803f' : '#6e8a4a'), 0.6) : c;
    };
    const lawn = col(p.lawn), wood = col(p.wood), c = new THREE.Color();
    for (const { mesh } of this.ground) {
      const mat = mesh.material as THREE.MeshStandardMaterial;
      const map = season === 'winter' ? null : this.lawnMap;
      if (mat.map !== map) {
        mat.map = map;
        mat.needsUpdate = true;
      }
      const pos = mesh.geometry.attributes.position as THREE.BufferAttribute;
      const out = mesh.geometry.attributes.color as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), z = pos.getZ(i);
        const k = THREE.MathUtils.smoothstep(this.region.canopyAt(x, z), 0.35, 0.8);
        c.copy(lawn).lerp(wood, k).offsetHSL(0, 0, (Math.sin(x * 0.055) * Math.cos(z * 0.062) + Math.sin((x - z) * 0.028)) * 0.025);
        out.setXYZ(i, c.r, c.g, c.b);
      }
      out.needsUpdate = true;
    }
    (this.horizon.material as THREE.MeshStandardMaterial).color.copy(col(p.horizon));
    this.water.color.set(p.water);
    for (const t of this.tiles.values()) {
      this.tint(t);
      for (const m of t.group.children) if (m.name === 'flowers') m.visible = season !== 'winter';
    }
  }

  setNightFactor(night: number) {
    this.glowMat.emissiveIntensity = night * 0.75;
  }

  get tileCount(): number {
    return this.tiles.size;
  }
}
