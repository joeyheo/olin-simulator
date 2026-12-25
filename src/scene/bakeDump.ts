import * as THREE from 'three';
import { shadingSignature } from './bakedShading';

/**
 * Dev only (never in a production build): writes down what the Blender bake needs to know about the Olin
 * buildings, exactly as this build of the game makes them. Opening the dev server with `?bake=dump`
 * downloads it as one file for `scripts/bake_shading.py`.
 *
 * Per building: every mesh in traversal order (the order the game later hands the second UVs back in), in
 * world space, plus the ground and whatever else stands within MARGIN metres and can shade it. Trees and
 * other instanced props, see-through things and anything hidden are left out: they change with the season
 * or are too slight to matter, and the dump must not depend on the look or the season it was made in.
 */

export interface WorldGroups {
  terrain: THREE.Object3D;
  buildings: THREE.Object3D;
  landscape: THREE.Object3D;
}

interface DumpedMesh {
  vertexCount: number;
  /** Drawn many times from one geometry: the bake cannot give each copy its own shading, so it gets none. */
  instanced: boolean;
  /** base64 of a Uint32Array, or null when the mesh does not share vertices. */
  index: string | null;
  /** base64 of Float32Arrays, three numbers per vertex, in world space. */
  position: string;
  normal: string;
  materials: { side: number; transparent: boolean; opacity: number }[];
}

interface DumpedOccluder {
  group: keyof WorldGroups;
  /** The Olin building it belongs to, if any (so a building baked in the same run is not counted twice). */
  owner: string | null;
  /** base64 of a Float32Array: nine numbers per triangle, in world space. */
  position: string;
}

export interface BakeDump {
  version: 1;
  buildings: { name: string; signature: string; meshes: DumpedMesh[]; occluders: DumpedOccluder[] }[];
}

/** How far from a building (m) other things are still written down. The bake looks 4 m at most. */
const MARGIN = 14;

function b64(a: Float32Array | Uint32Array): string {
  const bytes = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function worldPositions(m: THREE.Mesh): Float32Array {
  const pos = m.geometry.attributes.position;
  const out = new Float32Array(pos.count * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
    out[i * 3] = v.x;
    out[i * 3 + 1] = v.y;
    out[i * 3 + 2] = v.z;
  }
  return out;
}

function worldNormals(m: THREE.Mesh): Float32Array {
  const nor = m.geometry.attributes.normal;
  const out = new Float32Array(m.geometry.attributes.position.count * 3);
  if (!nor) return out;
  const toWorld = new THREE.Matrix3().getNormalMatrix(m.matrixWorld);
  const v = new THREE.Vector3();
  for (let i = 0; i < nor.count; i++) {
    v.fromBufferAttribute(nor, i).applyMatrix3(toWorld).normalize();
    out[i * 3] = v.x;
    out[i * 3 + 1] = v.y;
    out[i * 3 + 2] = v.z;
  }
  return out;
}

const materialsOf = (m: THREE.Mesh): THREE.Material[] => (Array.isArray(m.material) ? m.material : [m.material]);

function shown(o: THREE.Object3D): boolean {
  for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible) return false;
  return true;
}

function ownerOf(o: THREE.Object3D): THREE.Object3D | null {
  for (let p: THREE.Object3D | null = o; p; p = p.parent) if (p.userData.landmark) return p;
  return null;
}

export function dumpForBake(groups: WorldGroups): BakeDump {
  for (const g of Object.values(groups)) g.updateWorldMatrix(true, true);

  // Everything solid that could shade a building, with its world-space triangles worked out once
  const solids: { group: keyof WorldGroups; owner: THREE.Object3D | null; box: THREE.Box3; tris: Float32Array }[] = [];
  for (const [name, group] of Object.entries(groups) as [keyof WorldGroups, THREE.Object3D][]) {
    group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || (m as THREE.InstancedMesh).isInstancedMesh || !shown(m)) return;
      if (materialsOf(m).every((mt) => mt.transparent || mt.opacity < 0.99 || !mt.depthWrite)) return;
      const P = worldPositions(m);
      const idx = m.geometry.index?.array;
      const n = idx ? idx.length : P.length / 3;
      const tris = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) tris.set(P.subarray((idx ? idx[i] : i) * 3, (idx ? idx[i] : i) * 3 + 3), i * 3);
      solids.push({ group: name, owner: ownerOf(m), box: new THREE.Box3().setFromArray(P), tris });
    });
  }

  const buildings: BakeDump['buildings'] = [];
  for (const target of groups.buildings.children) {
    const name = target.userData.landmark as string | undefined;
    if (!name) continue;
    const meshes: DumpedMesh[] = [];
    const reach = new THREE.Box3();
    target.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const position = worldPositions(m);
      reach.union(new THREE.Box3().setFromArray(position));
      meshes.push({
        vertexCount: m.geometry.attributes.position.count,
        instanced: !!(m as THREE.InstancedMesh).isInstancedMesh,
        index: m.geometry.index ? b64(new Uint32Array(m.geometry.index.array)) : null,
        position: b64(position),
        normal: b64(worldNormals(m)),
        materials: materialsOf(m).map((mt) => ({ side: mt.side, transparent: mt.transparent, opacity: mt.opacity })),
      });
    });
    reach.expandByScalar(MARGIN);

    const occluders: DumpedOccluder[] = [];
    const a = new THREE.Vector3();
    const tri = new THREE.Box3();
    for (const s of solids) {
      if (s.owner === target || !s.box.intersectsBox(reach)) continue;
      const near: number[] = [];
      for (let i = 0; i < s.tris.length; i += 9) {
        tri.makeEmpty();
        for (let k = 0; k < 9; k += 3) tri.expandByPoint(a.fromArray(s.tris, i + k));
        if (tri.intersectsBox(reach)) for (let k = 0; k < 9; k++) near.push(s.tris[i + k]);
      }
      if (near.length) occluders.push({ group: s.group, owner: (s.owner?.userData.landmark as string | undefined) ?? null, position: b64(new Float32Array(near)) });
    }
    buildings.push({ name, signature: shadingSignature(target), meshes, occluders });
  }
  return { version: 1, buildings };
}

/** Save the dump as `olin-bake-dump.json` through the browser's download. */
export function downloadBakeDump(groups: WorldGroups): void {
  const dump = dumpForBake(groups);
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([JSON.stringify(dump)], { type: 'application/json' }));
  link.download = 'olin-bake-dump.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  console.info(`Bake dump: ${dump.buildings.map((b) => `${b.name} (${b.meshes.length} meshes)`).join(', ')}. Next: npm run shading:bake -- <path to olin-bake-dump.json>`);
}
