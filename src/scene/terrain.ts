import * as THREE from 'three';
import type { SeasonPreset } from '../types';
import { CampusGeo, pointInPolygon } from './geo';

const TERRAIN_SEGS = 140;
const TERRAIN_PAD = 120;

/**
 * Height of the rendered terrain mesh (not the smooth elevation function) at (x, z).
 * The mesh is a 140×140 grid, ~7 m per cell, so its triangles cut corners off sharp
 * features like the O stairs; props that must sit on top of the grass use this.
 */
export function terrainMeshHeight(geo: CampusGeo, x: number, z: number): number {
  const b = geo.data.bounds;
  const width = b.maxX - b.minX + TERRAIN_PAD;
  const depth = b.maxZ - b.minZ + TERRAIN_PAD;
  const x0 = (b.minX + b.maxX) / 2 - width / 2;
  const z0 = (b.minZ + b.maxZ) / 2 - depth / 2;
  const dx = width / TERRAIN_SEGS;
  const dz = depth / TERRAIN_SEGS;
  const fx = Math.max(0, Math.min(TERRAIN_SEGS - 1e-6, (x - x0) / dx));
  const fz = Math.max(0, Math.min(TERRAIN_SEGS - 1e-6, (z - z0) / dz));
  const ix = Math.floor(fx);
  const iz = Math.floor(fz);
  const u = fx - ix;
  const v = fz - iz;
  const h = (cx: number, cz: number) => geo.getElevation(x0 + cx * dx, z0 + cz * dz);
  // PlaneGeometry splits each cell along the (ix, iz+1)–(ix+1, iz) diagonal
  const hb = h(ix, iz + 1);
  const hd = h(ix + 1, iz);
  if (u + v <= 1) {
    const ha = h(ix, iz);
    return ha + u * (hd - ha) + v * (hb - ha);
  }
  const hc = h(ix + 1, iz + 1);
  return hc + (1 - u) * (hb - hc) + (1 - v) * (hd - hc);
}

export class CampusTerrain {
  public readonly group = new THREE.Group();
  private readonly mainMesh: THREE.Mesh;
  private readonly skirtMesh: THREE.Mesh;
  private readonly geo: CampusGeo;
  private season: SeasonPreset = 'autumn';
  private retro = false;

  constructor(geo: CampusGeo) {
    this.geo = geo;
    const b = geo.data.bounds;
    const width = b.maxX - b.minX + TERRAIN_PAD;
    const depth = b.maxZ - b.minZ + TERRAIN_PAD;
    const cx = (b.minX + b.maxX) / 2;
    const cz = (b.minZ + b.maxZ) / 2;

    const segsX = TERRAIN_SEGS;
    const segsZ = TERRAIN_SEGS;
    const plane = new THREE.PlaneGeometry(width, depth, segsX, segsZ);
    plane.rotateX(-Math.PI / 2);

    const pos = plane.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);

    for (let i = 0; i < pos.count; i++) {
      const wx = pos.getX(i) + cx;
      const wz = pos.getZ(i) + cz;
      const wy = geo.getElevation(wx, wz);
      pos.setXYZ(i, wx, wy, wz);
    }

    plane.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    plane.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.94,
      metalness: 0.0,
    });
    // PS2 look: grass shows big soft blotches of texels (a 5 m tile, stronger than on walls)
    mat.userData.grain = { tile: 5, amp: 0.3 };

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

    this.setSeason('autumn');
  }

  /** PS2 look: the lawns take the drier, olive greens of the film instead of fresh green. */
  setRetro(on: boolean) {
    if (on === this.retro) return;
    this.retro = on;
    this.setSeason(this.season);
  }

  setSeason(season: SeasonPreset) {
    this.season = season;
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
    (this.skirtMesh.material as THREE.MeshStandardMaterial).color.set(palettes.skirt);
  }
}
