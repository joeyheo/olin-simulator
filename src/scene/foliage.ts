import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry32 } from './geo';

/**
 * Tree crowns and shrubs: a dark core with clumps of leaves laid over it. The clumps are cut-out
 * cards lit as if they were the round crown they sit on, so a tree reads as soft foliage and not
 * as a ball with flat sides. One texture holds leaves, needles and the solid patch for the core.
 */
let atlas: THREE.CanvasTexture | null = null;
function leafAtlas(): THREE.CanvasTexture {
  if (atlas) return atlas;
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s * 2;
  c.height = s;
  const g = c.getContext('2d')!;
  const rng = mulberry32(91);
  // Leaves
  for (let i = 0; i < 250; i++) {
    const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * 96;
    const v = 176 + Math.floor(rng() * 79);
    g.save();
    g.translate(128 + Math.cos(a) * r, 128 + Math.sin(a) * r);
    g.rotate(rng() * Math.PI * 2);
    g.fillStyle = `rgb(${v},${v},${v - 8})`;
    g.beginPath();
    g.moveTo(-13, 0);
    g.quadraticCurveTo(0, -8.5, 14, 0);
    g.quadraticCurveTo(0, 8.5, -13, 0);
    g.fill();
    g.restore();
  }
  // Needles, in the right half; its top strip is solid
  g.save();
  g.beginPath();
  g.rect(s, 24, s, s - 24);
  g.clip();
  for (let k = 0; k < 7; k++) {
    const a = (k / 7) * Math.PI * 2;
    for (let i = 0; i < 46; i++) {
      const t = i / 46, r = t * 104;
      const x = s + 128 + Math.cos(a) * r, y = 138 + Math.sin(a) * r * 0.94;
      const v = 165 + Math.floor(rng() * 90);
      g.strokeStyle = `rgb(${v},${v},${v})`;
      g.lineWidth = 3;
      for (const q of [-1, 1]) {
        const b = a + q * (0.65 + rng() * 0.35);
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + Math.cos(b) * 24, y + Math.sin(b) * 24);
        g.stroke();
      }
    }
  }
  g.restore();
  g.fillStyle = '#c8c8c4';
  g.fillRect(s, 0, s, 18);
  atlas = new THREE.CanvasTexture(c);
  atlas.colorSpace = THREE.SRGBColorSpace;
  atlas.anisotropy = 4;
  atlas.userData.keepSize = true; // the PS2 look only changes its filter
  return atlas;
}

/** 1 in the standard look: natural greens and light that shines through thin leaves. */
const uReal: THREE.IUniform = { value: 1 };
export function setLeavesReal(on: boolean) {
  uReal.value = on ? 1 : 0;
}

export function leafMaterial(opts: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    map: leafAtlas(),
    vertexColors: true,
    roughness: 0.9,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    ...opts,
  });
  // three.js turns the light round on the back of a card; a clump should be lit the same from both sides
  const hook = (shader: { fragmentShader: string; uniforms: Record<string, THREE.IUniform> }) => {
    shader.uniforms.uReal = uReal;
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal = normalize( vNormal );\nvec3 nonPerturbedNormal = normal;')
      .replace('#include <common>', '#include <common>\nuniform float uReal;')
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  float lum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
  // Leaves are duller and warmer than paint
  vec3 leaf = mix(vec3(lum), diffuseColor.rgb, 0.74) * vec3(1.04, 0.92, 0.84);
  diffuseColor.rgb = mix(diffuseColor.rgb, leaf, uReal);
}`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
#if NUM_DIR_LIGHTS > 0
  reflectedLight.directDiffuse += uReal * diffuseColor.rgb * vec3(1.0, 1.05, 0.55) * directionalLights[0].color * 0.10 * pow(max(0.0, dot(normalize(vViewPosition), -directionalLights[0].direction)), 3.0);
#endif`);
  };
  mat.onBeforeCompile = hook;
  mat.customProgramCacheKey = () => 'leaves';
  Object.assign(mat, { baseHook: hook, baseKey: 'leaves' });
  return mat;
}

/** Clusters are [x, y, z, radius x, radius y, radius z]. `cards` is how many clumps cover each cluster (0 for far trees). */
export function makeOrganicCrown(
  clusters: [number, number, number, number, number, number][],
  seed: number,
  cards = 26,
  needles = false
): THREE.BufferGeometry {
  const rng = mulberry32(seed);
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], col: number[] = [];
  const minY = Math.min(...clusters.map((c) => c[1] - c[4])), maxY = Math.max(...clusters.map((c) => c[1] + c[4]));
  const mid = new THREE.Vector3(0, (minY + maxY) / 2, 0);
  const span = Math.max(0.5, maxY - minY);
  const shade = (y: number, k: number) => {
    const ao = (0.5 + 0.5 * Math.max(0, Math.min(1, (y - minY) / span))) * k;
    return [ao, Math.min(1, ao * 1.02), ao * 0.98];
  };
  const parts: THREE.BufferGeometry[] = [];
  const n = new THREE.Vector3(), t = new THREE.Vector3(), b = new THREE.Vector3(), p = new THREE.Vector3(), q = new THREE.Vector3(), face = new THREE.Vector3();
  for (const [cx, cy, cz, sx, sy, sz] of clusters) {
    // Core
    const bare = cards === 0;
    const k = bare ? 1.02 : 0.8;
    const g = new THREE.SphereGeometry(1, bare ? 9 : 8, bare ? 7 : 6);
    const gp = g.attributes.position as THREE.BufferAttribute, gu = g.attributes.uv as THREE.BufferAttribute;
    const ph = rng() * 10;
    const cols: number[] = [];
    for (let i = 0; i < gp.count; i++) {
      const x = gp.getX(i), y = gp.getY(i), z = gp.getZ(i);
      const bump = k * (1 + (Math.sin(x * 3.1 + ph) * Math.cos(z * 2.9 - ph) + Math.sin(y * 3.7 + ph)) * 0.09);
      gp.setXYZ(i, cx + x * sx * bump, cy + y * sy * bump, cz + z * sz * bump);
      gu.setXY(i, 0.75, 0.97);
      cols.push(...shade(cy + y * sy, bare ? 1.15 : 0.62));
    }
    g.computeVertexNormals();
    g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    parts.push(g.toNonIndexed());
    // Clumps, spread evenly over the cluster by the golden angle
    const size = Math.min(1.5, (sx + sy + sz) / 3 * (needles ? 0.95 : 0.78)) ;
    for (let i = 0; i < cards; i++) {
      const v = 1 - (2 * (i + 0.5)) / cards, a = i * 2.39996 + ph;
      const r = Math.sqrt(1 - v * v);
      n.set(Math.cos(a) * r, v, Math.sin(a) * r);
      const out = 0.8 + rng() * 0.26;
      p.set(cx + n.x * sx * out, cy + n.y * sy * out, cz + n.z * sz * out);
      face.copy(n).add(q.set(rng() - 0.5, rng() - 0.5, rng() - 0.5).multiplyScalar(1.1)).normalize();
      t.set(0, 1, 0).cross(face);
      if (t.lengthSq() < 0.01) t.set(1, 0, 0);
      t.normalize();
      b.crossVectors(face, t);
      const spin = rng() * Math.PI * 2, cs = Math.cos(spin) * size, sn = Math.sin(spin) * size;
      const light = 0.86 + rng() * 0.28;
      for (const [u, w] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) {
        q.copy(p).addScaledVector(t, u * cs - w * sn).addScaledVector(b, u * sn + w * cs);
        pos.push(q.x, q.y, q.z);
        // Lit by where it sits on the whole crown, not by which way the card happens to face
        face.copy(q).sub(mid).multiplyScalar(0.6 / span).addScaledVector(n, 0.8).normalize();
        nor.push(face.x, face.y, face.z);
        uv.push(needles ? 0.5 + (u + 1) / 4 : (u + 1) / 4, needles ? ((w + 1) / 2) * 0.9 : (w + 1) / 2);
        col.push(...shade(q.y, light));
      }
    }
  }
  if (pos.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    parts.push(g);
  }
  return mergeGeometries(parts);
}
