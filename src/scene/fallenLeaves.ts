import * as THREE from 'three';
import type { SeasonPreset } from '../types';
import { CampusGeo, mulberry32, pointInPolygon } from './geo';
import { terrainMeshHeight } from './terrain';

const COUNT_OVAL = 1100;
const COUNT_AROUND = 1500;
const AROUND_RADIUS = 150;

/** Autumn leaf colours (display values), the same four the film scattered along the path. */
const PALETTE: [number, number, number][] = [
  [0.86, 0.56, 0.16],
  [0.8, 0.4, 0.12],
  [0.92, 0.7, 0.24],
  [0.62, 0.3, 0.12],
];

/**
 * Fallen leaves on the lawns in and around the O: small flat diamonds in autumn colours, lying on
 * the grass, all in one draw call. They belong to the PS2 look (the film had them along the path
 * and under the maples) and show only in autumn.
 */
export class FallenLeaves {
  public readonly mesh: THREE.InstancedMesh;
  private season: SeasonPreset = 'autumn';
  private retro = false;

  constructor(geo: CampusGeo) {
    const leaf = new THREE.BufferGeometry();
    leaf.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.1, 0, 0, 0, 0, 0.055, 0.1, 0, 0, 0, 0, -0.055]), 3));
    leaf.setAttribute('normal', new THREE.BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]), 3));
    leaf.setIndex([0, 1, 2, 0, 2, 3]);
    const mat = new THREE.MeshLambertMaterial({ color: '#ffffff', side: THREE.DoubleSide });
    this.mesh = new THREE.InstancedMesh(leaf, mat, COUNT_OVAL + COUNT_AROUND);
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = false;
    this.mesh.frustumCulled = false; // the leaves span the whole campus core; one bounding sphere would be huge anyway

    const rng = mulberry32(20261221);
    const [ox, oz] = geo.data.ovalCenter;
    const ring = geo.data.ovalRing;
    const footprints = geo.data.buildings.map((b) => b.polygon);
    let rx0 = Infinity;
    let rx1 = -Infinity;
    let rz0 = Infinity;
    let rz1 = -Infinity;
    for (const [x, z] of ring) {
      rx0 = Math.min(rx0, x);
      rx1 = Math.max(rx1, x);
      rz0 = Math.min(rz0, z);
      rz1 = Math.max(rz1, z);
    }

    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const yaw = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const n = new THREE.Vector3();
    const p = new THREE.Vector3();
    const s = new THREE.Vector3();
    const c = new THREE.Color();
    let placed = 0;
    const place = (x: number, z: number) => {
      const y = terrainMeshHeight(geo, x, z);
      // Lie along the slope, so a leaf never pokes out of or sinks into the grass
      const e = 0.4;
      n.set(terrainMeshHeight(geo, x - e, z) - terrainMeshHeight(geo, x + e, z), 2 * e, terrainMeshHeight(geo, x, z - e) - terrainMeshHeight(geo, x, z + e)).normalize();
      q.setFromUnitVectors(up, n);
      yaw.setFromAxisAngle(up, rng() * Math.PI * 2);
      q.multiply(yaw);
      const size = 0.6 + rng() * 0.75;
      p.set(x, y + 0.035, z);
      s.set(size, 1, size * (0.8 + rng() * 0.5));
      m.compose(p, q, s);
      this.mesh.setMatrixAt(placed, m);
      const tone = PALETTE[Math.floor(rng() * PALETTE.length)];
      const k = 0.8 + rng() * 0.3;
      c.setRGB(Math.min(1, tone[0] * k), Math.min(1, tone[1] * k), Math.min(1, tone[2] * k), THREE.SRGBColorSpace);
      this.mesh.setColorAt(placed, c);
      placed++;
    };

    // Thickest on the O's lawn...
    for (let tries = 0; placed < COUNT_OVAL && tries < COUNT_OVAL * 12; tries++) {
      const x = rx0 + rng() * (rx1 - rx0);
      const z = rz0 + rng() * (rz1 - rz0);
      if (ring.length > 2 && pointInPolygon(x, z, ring)) place(x, z);
    }
    // ...thinner on the lawns around it, and never under a building
    for (let tries = 0; placed < COUNT_OVAL + COUNT_AROUND && tries < COUNT_AROUND * 12; tries++) {
      const a = rng() * Math.PI * 2;
      const r = Math.sqrt(rng()) * AROUND_RADIUS;
      const x = ox + Math.cos(a) * r;
      const z = oz + Math.sin(a) * r;
      if (footprints.some((poly) => poly.length > 2 && pointInPolygon(x, z, poly))) continue;
      place(x, z);
    }
    this.mesh.count = placed;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.sync();
  }

  setSeason(season: SeasonPreset) {
    this.season = season;
    this.sync();
  }

  setRetro(on: boolean) {
    this.retro = on;
    this.sync();
  }

  private sync() {
    this.mesh.visible = this.retro && this.season === 'autumn';
  }
}
