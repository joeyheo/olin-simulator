import * as THREE from 'three';

/**
 * Baked soft shading for the Olin buildings.
 *
 * Blender works out, once, how much open sky each bit of wall, soffit and doorway can see, and stores it
 * as one greyscale image plus a second set of UVs for the buildings' own vertices (public/baked/, made
 * by scripts/bake_shading.py). Here the image goes on as each material's ambient-occlusion map: it dims
 * the sky's fill light under overhangs, in arcades and where walls meet the ground. The sun is left
 * alone, because it already has its real-time shadow. The shapes are not touched.
 *
 * A bake belongs to one exact build of a building. If the building's code has changed since, its
 * signature no longer matches and that building shows without baked shading until it is baked again
 * (the README says how).
 */

interface BakedBuilding {
  signature: string | null;
  /** Byte offset of this building's UVs in the manifest's UV data. */
  offset: number;
  /** One entry per mesh, in traversal order. */
  meshes: { verts: number; uvs: number; deindex: boolean }[];
}

interface BakeManifest {
  version: number;
  /** File name of the shading image. It changes with every bake, so it can be cached for good. */
  image: string;
  /** The second UVs of every baked building, base64: pairs of 16-bit numbers, 65535 = 1.0. */
  uv: string;
  /** UV of a spot in the image that is plain white (no shading). */
  white: [number, number];
  buildings: Record<string, BakedBuilding>;
}

function meshesOf(root: THREE.Object3D): THREE.Mesh[] {
  const list: THREE.Mesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) list.push(o as THREE.Mesh);
  });
  return list;
}

/**
 * A fingerprint of a building's geometry: vertex counts and positions to the millimetre. The quarter
 * millimetre offset keeps round numbers away from the rounding boundary, so the last bit of a float
 * cannot change the answer between browsers.
 */
export function shadingSignature(root: THREE.Object3D): string {
  let h = 0x811c9dc5;
  const mix = (n: number) => {
    h = Math.imul(h ^ (n & 0xffff), 0x01000193);
    h = Math.imul(h ^ ((n >>> 16) & 0xffff), 0x01000193);
  };
  const v = new THREE.Vector3();
  root.updateWorldMatrix(true, true);
  for (const m of meshesOf(root)) {
    const pos = m.geometry.attributes.position;
    mix(pos.count);
    mix(m.geometry.index ? m.geometry.index.count : 0);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
      mix(Math.round(v.x * 1000 + 0.25));
      mix(Math.round(v.y * 1000 + 0.25));
      mix(Math.round(v.z * 1000 + 0.25));
    }
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/**
 * Load the bake and put it on the buildings under `buildings` (the group whose children carry
 * `userData.landmark`). Resolves to the names of the buildings that got their shading. With no bake
 * on the server it resolves to an empty list and changes nothing.
 */
export async function applyBakedShading(buildings: THREE.Object3D, scene: THREE.Object3D, strength = 1): Promise<string[]> {
  const base = `${import.meta.env.BASE_URL}baked/`;
  let manifest: BakeManifest;
  let uvData: ArrayBuffer;
  let image: THREE.Texture;
  try {
    // The manifest names the image of one bake (a new name with every bake) and carries that bake's UVs,
    // so it is the one file that must not come from the browser's cache
    const res = await fetch(`${base}olin-ao.json`, { cache: 'no-cache' });
    if (!res.ok) return [];
    manifest = (await res.json()) as BakeManifest;
    if (manifest.version !== 1) return [];
    image = await new THREE.TextureLoader().loadAsync(base + manifest.image);
    const bytes = Uint8Array.from(atob(manifest.uv), (c) => c.charCodeAt(0));
    uvData = bytes.buffer;
  } catch {
    return [];
  }
  image.channel = 1; // the second UV set
  image.colorSpace = THREE.NoColorSpace;
  image.anisotropy = 4;

  const done: string[] = [];
  const touched = new Set<THREE.Material>();
  for (const landmark of buildings.children) {
    const name = landmark.userData.landmark as string | undefined;
    if (!name) continue;
    const meshes = meshesOf(landmark);
    const entry = manifest.buildings[name];
    // The bake fits if it was made for exactly these meshes: same counts, same fingerprint, and UVs for
    // every vertex (or, where a mesh has to stop sharing vertices, for every corner)
    const fits =
      !!entry &&
      entry.meshes.length === meshes.length &&
      entry.meshes.every((e, i) => {
        const g = meshes[i].geometry;
        return e.verts === g.attributes.position.count && e.uvs === (e.deindex ? (g.index?.count ?? -1) : e.verts);
      }) &&
      entry.offset + entry.meshes.reduce((n, e) => n + e.uvs * 4, 0) <= uvData.byteLength &&
      entry.signature === shadingSignature(landmark);
    if (entry && !fits) console.warn(`Baked shading for ${name} is out of date (the building has changed since the bake); showing it without.`);
    let at = entry?.offset ?? 0;
    meshes.forEach((mesh, i) => {
      if (fits) {
        const e = entry.meshes[i];
        // A vertex shared across a seam of the bake needs two UVs, so those few meshes stop sharing vertices
        if (e.deindex) mesh.geometry = mesh.geometry.toNonIndexed();
        mesh.geometry.setAttribute('uv1', new THREE.BufferAttribute(new Uint16Array(uvData, at, e.uvs * 2), 2, true));
        at += e.uvs * 4;
      }
      for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        const std = mat as THREE.MeshStandardMaterial;
        if (!std.isMeshStandardMaterial || touched.has(std)) continue;
        std.aoMap = image;
        std.aoMapIntensity = strength;
        std.needsUpdate = true;
        touched.add(std);
      }
    });
    if (fits) done.push(name);
  }
  // Anything else drawn with one of these materials needs the second UV set too: point it at the white spot
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || mesh.geometry.attributes.uv1) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    if (!mats.some((m) => touched.has(m))) return;
    const n = mesh.geometry.attributes.position.count;
    const uv = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      uv[i * 2] = manifest.white[0];
      uv[i * 2 + 1] = manifest.white[1];
    }
    mesh.geometry.setAttribute('uv1', new THREE.BufferAttribute(uv, 2));
  });
  return done;
}
