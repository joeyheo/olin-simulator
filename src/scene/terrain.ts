import * as THREE from 'three';
import type { SeasonPreset } from '../types';
import { OLIN_WOODS } from '../data/olinGround';
import { CampusGeo, pointInPolygon } from './geo';
import { patchGround, setGroundSnow } from './groundPaint';
import { olinGroundMaps } from './olinPaving';
import { herringboneTexture } from './ovalLandscape';

const TERRAIN_PAD = 120;

// Dense grid covering Milas Hall, the Oval stairs, West Colonnade, Lower East Court & South Apron
const FINE_X0 = -122;
const FINE_X1 = 42;
const FINE_Z0 = -14;
const FINE_Z1 = 88;
const FINE_STEP = 0.8;
const COARSE_STEP = 5;

interface TerrainGrid {
  xs: number[];
  zs: number[];
  nx: number;
  nz: number;
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

const gridCache = new WeakMap<CampusGeo, TerrainGrid>();

function axisGrid(lo: number, hi: number, f0: number, f1: number, fineStep: number, coarseStep: number): number[] {
  const vals: number[] = [];
  const push = (v: number) => {
    if (vals.length === 0 || v - vals[vals.length - 1] > 1e-4) vals.push(v);
  };
  const a0 = Math.max(lo, f0);
  const a1 = Math.min(hi, f1);
  // Coarse region before fine zone
  const nBefore = Math.max(1, Math.ceil((a0 - lo) / coarseStep));
  for (let i = 0; i < nBefore; i++) push(lo + ((a0 - lo) * i) / nBefore);
  // Fine zone
  const nFine = Math.max(1, Math.ceil((a1 - a0) / fineStep));
  for (let i = 0; i <= nFine; i++) push(a0 + ((a1 - a0) * i) / nFine);
  // Coarse region after fine zone
  const nAfter = Math.max(1, Math.ceil((hi - a1) / coarseStep));
  for (let i = 1; i <= nAfter; i++) push(a1 + ((hi - a1) * i) / nAfter);
  return vals;
}

function getTerrainGrid(geo: CampusGeo): TerrainGrid {
  const cached = gridCache.get(geo);
  if (cached) return cached;
  const b = geo.data.bounds;
  const width = b.maxX - b.minX + TERRAIN_PAD;
  const depth = b.maxZ - b.minZ + TERRAIN_PAD;
  const cx = (b.minX + b.maxX) / 2;
  const cz = (b.minZ + b.maxZ) / 2;
  const x0 = cx - width / 2;
  const x1 = cx + width / 2;
  const z0 = cz - depth / 2;
  const z1 = cz + depth / 2;
  const xs = axisGrid(x0, x1, FINE_X0, FINE_X1, FINE_STEP, COARSE_STEP);
  const zs = axisGrid(z0, z1, FINE_Z0, FINE_Z1, FINE_STEP, COARSE_STEP);
  const grid: TerrainGrid = { xs, zs, nx: xs.length - 1, nz: zs.length - 1, x0, x1, z0, z1 };
  gridCache.set(geo, grid);
  return grid;
}

function findCell(arr: number[], v: number): number {
  let lo = 0;
  let hi = arr.length - 2;
  if (v <= arr[0]) return 0;
  if (v >= arr[arr.length - 1]) return hi;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (arr[mid] <= v) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/**
 * Height of the rendered terrain mesh (not the smooth elevation function) at (x, z).
 * Shares the exact non-uniform axis grid and triangle split with {@link CampusTerrain} so
 * props, curbs, walls, and stairs sit flush on the rendered grass.
 */
export function terrainMeshHeight(geo: CampusGeo, x: number, z: number): number {
  const g = getTerrainGrid(geo);
  const ix = findCell(g.xs, x);
  const iz = findCell(g.zs, z);
  const xA = g.xs[ix];
  const xB = g.xs[ix + 1];
  const zA = g.zs[iz];
  const zB = g.zs[iz + 1];
  const u = Math.max(0, Math.min(1, (x - xA) / (xB - xA || 1)));
  const v = Math.max(0, Math.min(1, (z - zA) / (zB - zA || 1)));
  const ha = geo.getElevation(xA, zA);
  const hb = geo.getElevation(xA, zB);
  const hd = geo.getElevation(xB, zA);
  // Diagonal matches mesh indices: (ix, iz+1)–(ix+1, iz)
  if (u + v <= 1) {
    return ha + u * (hd - ha) + v * (hb - ha);
  }
  const hc = geo.getElevation(xB, zB);
  return hc + (1 - u) * (hb - hc) + (1 - v) * (hd - hc);
}

/** Subtle seamless 512×512 turf blade/clover detail tile centered around light grey so vertex colors keep exact hues. */
function createGrassDetailTexture(): THREE.CanvasTexture {
  const s = 512;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#e8ece2';
  ctx.fillRect(0, 0, s, s);
  let seed = 2026;
  const rnd = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  // Soft organic lawn mottling blotches
  for (let i = 0; i < 480; i++) {
    const x = rnd() * s;
    const y = rnd() * s;
    const r = 10 + rnd() * 26;
    const dark = rnd() > 0.5;
    ctx.fillStyle = dark ? 'rgba(130, 146, 114, 0.08)' : 'rgba(255, 255, 240, 0.08)';
    for (const ox of [0, -s, s]) {
      for (const oy of [0, -s, s]) {
        if (x + ox + r < 0 || x + ox - r > s || y + oy + r < 0 || y + oy - r > s) continue;
        ctx.beginPath();
        ctx.arc(x + ox, y + oy, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  // Fine turf blades
  for (let i = 0; i < 9500; i++) {
    const x = rnd() * s;
    const y = rnd() * s;
    const h = 3 + rnd() * 6;
    const dx = (rnd() - 0.5) * 3.5;
    const v = 205 + Math.floor((rnd() - 0.45) * 52);
    ctx.strokeStyle = `rgba(${v - 8},${v + 4},${v - 18},0.32)`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + dx, y - h);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export class CampusTerrain {
  public readonly group = new THREE.Group();
  private readonly mainMesh: THREE.Mesh;
  private readonly skirtMesh: THREE.Mesh;
  private readonly grassMap: THREE.CanvasTexture;
  private readonly geo: CampusGeo;
  private season: SeasonPreset = 'autumn';
  private retro = false;
  /** The herringbone pavers of the O, shared with the steps and aprons built as geometry. */
  public readonly paver: THREE.Texture;

  constructor(geo: CampusGeo) {
    this.geo = geo;
    const b = geo.data.bounds;
    const cx = (b.minX + b.maxX) / 2;
    const cz = (b.minZ + b.maxZ) / 2;
    const grid = getTerrainGrid(geo);
    const cols = grid.xs.length;
    const rows = grid.zs.length;

    const positions = new Float32Array(cols * rows * 3);
    const colors = new Float32Array(cols * rows * 3);
    const uvs = new Float32Array(cols * rows * 2);
    let ptr = 0;
    let uPtr = 0;
    for (let iz = 0; iz < rows; iz++) {
      const wz = grid.zs[iz];
      for (let ix = 0; ix < cols; ix++) {
        const wx = grid.xs[ix];
        const wy = geo.getElevation(wx, wz);
        positions[ptr++] = wx;
        positions[ptr++] = wy;
        positions[ptr++] = wz;
        uvs[uPtr++] = wx / 7.5;
        uvs[uPtr++] = wz / 7.5;
      }
    }

    const indices = new Uint32Array(grid.nx * grid.nz * 6);
    let ip = 0;
    for (let iz = 0; iz < grid.nz; iz++) {
      for (let ix = 0; ix < grid.nx; ix++) {
        const a = iz * cols + ix;
        const bIdx = (iz + 1) * cols + ix;
        const c = (iz + 1) * cols + ix + 1;
        const d = iz * cols + ix + 1;
        // Split along (ix, iz+1)–(ix+1, iz), matching terrainMeshHeight()
        indices[ip++] = a;
        indices[ip++] = bIdx;
        indices[ip++] = d;
        indices[ip++] = bIdx;
        indices[ip++] = c;
        indices[ip++] = d;
      }
    }

    const plane = new THREE.BufferGeometry();
    plane.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    plane.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    plane.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    plane.setIndex(new THREE.BufferAttribute(indices, 1));
    plane.computeVertexNormals();

    this.grassMap = createGrassDetailTexture();
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: this.grassMap,
      roughness: 0.94,
      metalness: 0.0,
    });
    // PS2 look: grass shows big soft blotches of texels (a 5 m tile, stronger than on walls)
    mat.userData.grain = { tile: 5, amp: 0.3 };

    // Every road, walk and plaza is painted into this one surface (see groundPaint.ts)
    const paint = olinGroundMaps(geo, { x: grid.x0, z: grid.z0, w: grid.x1 - grid.x0, d: grid.z1 - grid.z0 });
    this.paver = herringboneTexture();
    patchGround(mat, this.paver, paint.all, paint.core, paint.drive);

    this.mainMesh = new THREE.Mesh(plane, mat);
    this.mainMesh.receiveShadow = true;
    this.group.add(this.mainMesh);

    // Expansive horizon surround so the world blends naturally into New England distance fog
    const skirtGeo = new THREE.RingGeometry(490, 1420, 64, 4);
    skirtGeo.rotateX(-Math.PI / 2);
    const skirtPos = skirtGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < skirtPos.count; i++) {
      const x = skirtPos.getX(i) + cx;
      const z = skirtPos.getZ(i) + cz;
      const d = Math.hypot(x - cx, z - cz);
      const edgeY = geo.getElevation(
        Math.max(b.minX, Math.min(b.maxX, x)),
        Math.max(b.minZ, Math.min(b.maxZ, z))
      );
      const undulation = Math.sin(x * 0.008) * Math.cos(z * 0.008) * 11 + Math.max(0, (d - 600) * 0.015);
      skirtPos.setXYZ(i, x, edgeY - 2.5 + undulation, z);
    }
    skirtGeo.computeVertexNormals();
    const skirtMat = new THREE.MeshStandardMaterial({
      color: '#5a734a',
      roughness: 0.98,
      metalness: 0.0,
    });
    skirtMat.userData.grain = { tile: 5, amp: 0.3 };
    this.skirtMesh = new THREE.Mesh(skirtGeo, skirtMat);
    this.skirtMesh.receiveShadow = false;
    this.group.add(this.skirtMesh);

    // The region draws its own horizon beyond Babson and Wellesley
    this.skirtMesh.visible = !geo.region;
    this.setSeason('autumn');
  }

  /** The lawn material, shared with the region's ground so both take the same season and look. */
  get material(): THREE.MeshStandardMaterial {
    return this.mainMesh.material as THREE.MeshStandardMaterial;
  }

  /** PS2 look: the lawns take the drier, olive greens of the film instead of fresh green. */
  setRetro(on: boolean) {
    if (on === this.retro) return;
    this.retro = on;
    this.setSeason(this.season);
  }

  private woodCover?: Float32Array;
  /** 1 inside a wood, fading out over a few metres past its edge. */
  private woodland(pos: THREE.BufferAttribute): Float32Array {
    if (this.woodCover) return this.woodCover;
    const out = (this.woodCover = new Float32Array(pos.count));
    const ring = Array.from({ length: 8 }, (_, k) => [Math.cos((k * Math.PI) / 4) * 4, Math.sin((k * Math.PI) / 4) * 4]);
    for (const w of OLIN_WOODS) {
      const xs = w.poly.map((p) => p[0]), zs = w.poly.map((p) => p[1]);
      const x0 = Math.min(...xs) - 5, x1 = Math.max(...xs) + 5, z0 = Math.min(...zs) - 5, z1 = Math.max(...zs) + 5;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), z = pos.getZ(i);
        if (x < x0 || x > x1 || z < z0 || z > z1) continue;
        let n = pointInPolygon(x, z, w.poly) ? 2 : 0;
        for (const [a, b] of ring) if (pointInPolygon(x + a, z + b, w.poly)) n++;
        out[i] = Math.max(out[i], n / 10);
      }
    }
    return out;
  }

  setSeason(season: SeasonPreset) {
    this.season = season;
    setGroundSnow(season === 'winter' ? 1 : 0);
    const pos = this.mainMesh.geometry.attributes.position as THREE.BufferAttribute;
    const col = this.mainMesh.geometry.attributes.color as THREE.BufferAttribute;
    const ovalRing = this.geo.data.ovalRing;
    const greatLawn = this.geo.data.greatLawn;

    // Palette per season
    const palettes = {
      autumn: {
        ovalLawn: new THREE.Color('#7fae5a'),
        campusGrass: new THREE.Color('#86a85f'),
        forestFloor: new THREE.Color('#8a7a55'),
        wetland: new THREE.Color('#6b8063'),
        outer: new THREE.Color('#8fa468'),
        skirt: '#7d935c',
      },
      spring: {
        ovalLawn: new THREE.Color('#78b45a'),
        campusGrass: new THREE.Color('#79ab5c'),
        forestFloor: new THREE.Color('#62824a'),
        wetland: new THREE.Color('#5a7f5f'),
        outer: new THREE.Color('#749f57'),
        skirt: '#6a9150',
      },
      winter: {
        ovalLawn: new THREE.Color('#dde6ef'),
        campusGrass: new THREE.Color('#d2dde8'),
        forestFloor: new THREE.Color('#bfc9d4'),
        wetland: new THREE.Color('#9fb0be'),
        outer: new THREE.Color('#cad6e2'),
        skirt: '#c3d0dc',
      },
    }[season];
    if (this.retro && season !== 'winter') {
      // Pull every green toward olive and down a little; winter's snow stays as it is
      const olive = new THREE.Color(season === 'autumn' ? '#77803f' : '#6e8a4a');
      const k = 0.6;
      for (const key of ['ovalLawn', 'campusGrass', 'forestFloor', 'wetland', 'outer'] as const) palettes[key].lerp(olive, k);
      palettes.skirt = '#' + new THREE.Color(palettes.skirt).lerp(olive, k).getHexString();
    }

    const wetlands = this.geo.data.areas.filter((a) => a.kind === 'wetland');
    const woods = this.woodland(pos);
    const c = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const wx = pos.getX(i);
      const wz = pos.getZ(i);

      // Subtle organic ground noise & lawn mowing stripes
      const stripe = Math.sin((wx + wz * 0.4) * 0.42) * 0.025;
      const noise = (Math.sin(wx * 0.055) * Math.cos(wz * 0.062) + Math.sin((wx - wz) * 0.028)) * 0.03;

      // The Oval lawn is exactly the area inside the real paving-stone ring (plus the path's own width)
      const inOval = ovalRing.length > 2 && pointInPolygon(wx, wz, ovalRing);
      const inGreatLawn = greatLawn.length > 2 && pointInPolygon(wx, wz, greatLawn);
      const inParcelB = wx > 142 && wz > -35 && wz < 320;

      if (inOval) {
        c.copy(palettes.ovalLawn);
        c.offsetHSL(0, 0, stripe * 1.1);
      } else if (inGreatLawn) {
        c.copy(palettes.ovalLawn).lerp(palettes.campusGrass, 0.35);
        c.offsetHSL(0, 0, stripe);
      } else if (inParcelB) {
        const blend = Math.min(1, (wx - 142) / 55);
        c.copy(palettes.campusGrass).lerp(palettes.forestFloor, blend);
        c.offsetHSL(0, 0, noise * 1.4);
      } else if (wz < -105) {
        // Babson College side
        c.copy(palettes.campusGrass).lerp(palettes.outer, 0.4);
        c.offsetHSL(0, 0, noise);
      } else {
        c.copy(palettes.campusGrass).lerp(palettes.outer, 0.25);
        c.offsetHSL(0, 0, noise);
      }

      // Leaf litter under the woods the aerial photo shows
      if (woods[i]) c.lerp(palettes.forestFloor, 0.75 * woods[i]);

      // Check wetlands
      for (const wl of wetlands) {
        if (Math.hypot(wx - wl.center[0], wz - wl.center[1]) < 65 && pointInPolygon(wx, wz, wl.polygon)) {
          c.lerp(palettes.wetland, 0.72);
          break;
        }
      }

      col.setXYZ(i, c.r, c.g, c.b);
    }

    col.needsUpdate = true;
    const mainMat = this.mainMesh.material as THREE.MeshStandardMaterial;
    const wantMap = season === 'winter' ? null : this.grassMap;
    if (mainMat.map !== wantMap) {
      mainMat.map = wantMap;
      mainMat.needsUpdate = true;
    }
    (this.skirtMesh.material as THREE.MeshStandardMaterial).color.set(palettes.skirt);
  }
}
