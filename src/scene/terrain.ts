import * as THREE from 'three';
import type { SeasonPreset } from '../types';
import { CampusGeo, pointInPolygon } from './geo';

export class CampusTerrain {
  public readonly group = new THREE.Group();
  private readonly mainMesh: THREE.Mesh;
  private readonly skirtMesh: THREE.Mesh;
  private readonly geo: CampusGeo;

  constructor(geo: CampusGeo) {
    this.geo = geo;
    const b = geo.data.bounds;
    const width = b.maxX - b.minX + 120;
    const depth = b.maxZ - b.minZ + 120;
    const cx = (b.minX + b.maxX) / 2;
    const cz = (b.minZ + b.maxZ) / 2;

    const segsX = 140;
    const segsZ = 140;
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
    this.skirtMesh = new THREE.Mesh(skirtGeo, skirtMat);
    this.skirtMesh.receiveShadow = false;
    this.group.add(this.skirtMesh);

    this.setSeason('autumn');
  }

  setSeason(season: SeasonPreset) {
    const pos = this.mainMesh.geometry.attributes.position as THREE.BufferAttribute;
    const col = this.mainMesh.geometry.attributes.color as THREE.BufferAttribute;
    const ovalRing = this.geo.data.ovalRing;
    const greatLawn = this.geo.data.greatLawn;

    // Palette per season
    const palettes = {
      autumn: {
        ovalLawn: new THREE.Color('#6a9b47'),
        campusGrass: new THREE.Color('#5d8842'),
        forestFloor: new THREE.Color('#6c5d3a'),
        wetland: new THREE.Color('#476145'),
        outer: new THREE.Color('#56713d'),
        skirt: '#4e6638',
      },
      spring: {
        ovalLawn: new THREE.Color('#5eb04b'),
        campusGrass: new THREE.Color('#4f9940'),
        forestFloor: new THREE.Color('#486e39'),
        wetland: new THREE.Color('#3c694b'),
        outer: new THREE.Color('#49843b'),
        skirt: '#447838',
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
