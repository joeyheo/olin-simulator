import * as THREE from 'three';
import type { BuildingData, SeasonPreset, Vec2 } from '../types';
import { CampusGeo } from './geo';
import {
  createContextFacade,
  createLPBFacade,
  createOlinBuffFacade,
  createOlinCurtainWall,
  createOlinDarkBrick,
  createSignTexture,
  createStandingSeamTexture,
  OLIN_PALETTE,
  type FacadeTextureSet,
} from './textures';

function signedAreaXZ(poly: Vec2[]): number {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, z1] = poly[i];
    const [x2, z2] = poly[(i + 1) % poly.length];
    a += x1 * z2 - x2 * z1;
  }
  return a * 0.5;
}

function ensureClockwiseXZ(poly: Vec2[]): Vec2[] {
  return signedAreaXZ(poly) < 0 ? [...poly].reverse() : [...poly];
}

function offsetPolygonOutward(polyCW: Vec2[], offset: number): Vec2[] {
  const n = polyCW.length;
  const out: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    const prev = polyCW[(i - 1 + n) % n];
    const curr = polyCW[i];
    const next = polyCW[(i + 1) % n];

    // Outward normals for CW polygon in XZ: (dz, -dx)
    let n1x = curr[1] - prev[1];
    let n1z = -(curr[0] - prev[0]);
    const l1 = Math.hypot(n1x, n1z) || 1;
    n1x /= l1;
    n1z /= l1;

    let n2x = next[1] - curr[1];
    let n2z = -(next[0] - curr[0]);
    const l2 = Math.hypot(n2x, n2z) || 1;
    n2x /= l2;
    n2z /= l2;

    let bx = n1x + n2x;
    let bz = n1z + n2z;
    const bl = Math.hypot(bx, bz);
    if (bl < 0.25) {
      out.push([curr[0] + n2x * offset, curr[1] + n2z * offset]);
    } else {
      bx /= bl;
      bz /= bl;
      const dot = Math.max(0.65, bx * n2x + bz * n2z);
      const scale = Math.min(Math.abs(offset) * 1.28, Math.abs(offset) / dot) * Math.sign(offset);
      out.push([curr[0] + bx * scale, curr[1] + bz * scale]);
    }
  }
  return out;
}

/** Builds flat polygon slab extruded upward from yBase by thickness (correct XZ mapping). */
function createPolygonSlab(polyCW: Vec2[], yBase: number, thickness: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  polyCW.forEach(([x, z], idx) => {
    if (idx === 0) shape.moveTo(x, -z);
    else shape.lineTo(x, -z);
  });
  shape.closePath();

  const extrude = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: false,
    curveSegments: 1,
  });
  // ExtrudeGeometry extrudes along +Z. RotateX(-PI/2) sends (x, y, z) -> (x, z, -y)
  // So shape (x, -z) at extrude [0..thickness] maps to world (x, [0..thickness], z)!
  extrude.rotateX(-Math.PI / 2);
  extrude.translate(0, yBase, 0);
  extrude.computeVertexNormals();
  return extrude;
}

/** Wall geometry split into material groups: kindOf(edgeIndex) picks the material slot for each edge. */
function createGroupedWallsGeometry(
  polyCW: Vec2[],
  yBottom: number,
  yTop: number,
  tileWidth: number,
  tileHeight: number,
  kindOf: (edgeIndex: number) => number,
  kinds: number
): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const geo = new THREE.BufferGeometry();
  const wallH = Math.max(0.5, yTop - yBottom);
  const vMax = wallH / tileHeight;
  let vertexCount = 0;

  for (let k = 0; k < kinds; k++) {
    const start = vertexCount;
    let uCursor = 0;
    for (let i = 0; i < polyCW.length; i++) {
      if (kindOf(i) !== k) continue;
      const [x0, z0] = polyCW[i];
      const [x1, z1] = polyCW[(i + 1) % polyCW.length];
      const dx = x1 - x0;
      const dz = z1 - z0;
      const edgeLen = Math.hypot(dx, dz);
      if (edgeLen < 0.05) continue;
      const nx = dz / edgeLen;
      const nz = -dx / edgeLen;
      const u0 = uCursor;
      const u1 = uCursor + edgeLen / tileWidth;
      uCursor = u1;
      positions.push(x0, yBottom, z0, x1, yTop, z1, x1, yBottom, z1, x0, yBottom, z0, x0, yTop, z0, x1, yTop, z1);
      for (let n = 0; n < 6; n++) normals.push(nx, 0, nz);
      uvs.push(u0, 0, u1, vMax, u1, 0, u0, 0, u0, vMax, u1, vMax);
      vertexCount += 6;
    }
    if (vertexCount > start) geo.addGroup(start, vertexCount - start, k);
  }

  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  return geo;
}

/** Distance from (ox, oz) along (dx, dz) to the first polygon edge it hits. */
function rayToPolygon(ox: number, oz: number, dx: number, dz: number, poly: Vec2[]): number {
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const [ax, az] = poly[i];
    const [bx, bz] = poly[(i + 1) % poly.length];
    const ex = bx - ax;
    const ez = bz - az;
    const den = dx * ez - dz * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((ax - ox) * ez - (az - oz) * ex) / den;
    const s = ((ax - ox) * dz - (az - oz) * dx) / den;
    if (t > 0.2 && s >= 0 && s <= 1 && t < best) best = t;
  }
  return best;
}

/**
 * West/East Hall signature roof: a quarter-arc standing-seam metal roof that rises from a low
 * eave on one side of the wing to a tall flat-topped gable on the other ("wave" profile),
 * extruded back along the wing. Returns [shell, gable walls].
 */
function createWaveRoof(
  a: Vec2,
  b: Vec2,
  inward: Vec2,
  depth: number,
  yBase: number,
  rise: number,
  segs = 12
): [THREE.BufferGeometry, THREE.BufferGeometry] {
  const shell: number[] = [];
  const shellUV: number[] = [];
  const walls: number[] = [];
  const wallUV: number[] = [];
  const profile = (t: number) => yBase + 0.4 + rise * Math.sin((t * Math.PI) / 2);
  const P = (t: number, d: number, y: number): [number, number, number] => [
    a[0] + (b[0] - a[0]) * t + inward[0] * d,
    y,
    a[1] + (b[1] - a[1]) * t + inward[1] * d,
  ];
  const edgeLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
  for (let i = 0; i < segs; i++) {
    const t0 = i / segs;
    const t1 = (i + 1) / segs;
    const y0 = profile(t0);
    const y1 = profile(t1);
    const p00 = P(t0, -0.6, y0);
    const p10 = P(t1, -0.6, y1);
    const p01 = P(t0, depth + 0.6, y0);
    const p11 = P(t1, depth + 0.6, y1);
    shell.push(...p00, ...p10, ...p11, ...p00, ...p11, ...p01);
    const u0 = (t0 * edgeLen) / 4;
    const u1 = (t1 * edgeLen) / 4;
    shellUV.push(u0, 0, u1, 0, u1, depth / 4, u0, 0, u1, depth / 4, u0, depth / 4);
    // Gable infill on both ends, from the flat roof up to the curve
    for (const d of [0, depth]) {
      const q0 = P(t0, d, yBase);
      const q1 = P(t1, d, yBase);
      const r0 = P(t0, d, y0);
      const r1 = P(t1, d, y1);
      walls.push(...q0, ...q1, ...r1, ...q0, ...r1, ...r0);
      wallUV.push(u0, 0, u1, 0, u1, (y1 - yBase) / 7, u0, 0, u1, (y1 - yBase) / 7, u0, (y0 - yBase) / 7);
    }
  }
  // Tall back wall under the high end of the arc
  const yTop = profile(1);
  const s0 = P(1, 0, yBase);
  const s1 = P(1, depth, yBase);
  const s2 = P(1, depth, yTop);
  const s3 = P(1, 0, yTop);
  walls.push(...s0, ...s1, ...s2, ...s0, ...s2, ...s3);
  wallUV.push(0, 0, depth / 10, 0, depth / 10, (yTop - yBase) / 7, 0, 0, depth / 10, (yTop - yBase) / 7, 0, (yTop - yBase) / 7);

  const g1 = new THREE.BufferGeometry();
  g1.setAttribute('position', new THREE.Float32BufferAttribute(shell, 3));
  g1.setAttribute('uv', new THREE.Float32BufferAttribute(shellUV, 2));
  g1.computeVertexNormals();
  const g2 = new THREE.BufferGeometry();
  g2.setAttribute('position', new THREE.Float32BufferAttribute(walls, 3));
  g2.setAttribute('uv', new THREE.Float32BufferAttribute(wallUV, 2));
  g2.computeVertexNormals();
  return [g1, g2];
}

export class CampusBuildings {
  public readonly group = new THREE.Group();
  public readonly signsGroup = new THREE.Group();
  private readonly emissiveMaterials: { mat: THREE.MeshStandardMaterial; maxIntensity: number }[] = [];
  private readonly snowRoofMaterials: { mat: THREE.MeshStandardMaterial; baseColor: THREE.Color }[] = [];

  constructor(geo: CampusGeo) {
    const [ovalX, ovalZ] = geo.data.ovalCenter;

    const makeWallMat = (tex: FacadeTextureSet, roughness: number, nightGlow: number, side: THREE.Side = THREE.FrontSide) => {
      const mat = new THREE.MeshStandardMaterial({
        map: tex.map,
        emissive: new THREE.Color('#ffda99'),
        emissiveMap: tex.emissiveMap,
        emissiveIntensity: nightGlow * 0.25,
        roughness,
        metalness: 0.05,
        side,
      });
      this.emissiveMaterials.push({ mat, maxIntensity: nightGlow });
      return mat;
    };

    const mats = {
      milas: makeWallMat(createOlinBuffFacade(11, 'glassband'), 0.7, 1.6),
      academic: makeWallMat(createOlinBuffFacade(23, 'ribbon'), 0.7, 1.6),
      cc: makeWallMat(createOlinBuffFacade(37, 'ribbon'), 0.7, 1.5),
      dorm: makeWallMat(createOlinBuffFacade(108, 'punched'), 0.75, 1.35),
      glass: makeWallMat(createOlinCurtainWall(5), 0.12, 1.8),
      brick: makeWallMat(createOlinDarkBrick(9), 0.85, 0),
      lpb: makeWallMat(createLPBFacade(), 0.55, 1.2),
      olinSouth: makeWallMat(createContextFacade(155, '#9d6852'), 0.78, 0.65),
      babson: makeWallMat(createContextFacade(202, '#8b4942'), 0.8, 0.55),
      neighbor: makeWallMat(createContextFacade(303, '#8e8a80'), 0.86, 0.4),
    };
    const gableMat = new THREE.MeshStandardMaterial({
      map: createOlinBuffFacade(5, 'punched').map,
      roughness: 0.75,
      side: THREE.DoubleSide,
    });

    const plinthMat = new THREE.MeshStandardMaterial({ color: '#b9b2a4', roughness: 0.9, metalness: 0.04 });
    const fasciaMat = new THREE.MeshStandardMaterial({ color: OLIN_PALETTE.fascia, roughness: 0.45, metalness: 0.5 });
    const columnMat = new THREE.MeshStandardMaterial({ color: OLIN_PALETTE.buff, roughness: 0.8 });
    const silverMat = new THREE.MeshStandardMaterial({ color: OLIN_PALETTE.silver, roughness: 0.35, metalness: 0.6 });

    const makeRoofMat = (hex: string, roughness = 0.72, metalness = 0.22, map?: THREE.Texture) => {
      const mat = new THREE.MeshStandardMaterial({ color: hex, roughness, metalness, map: map ?? null, side: THREE.DoubleSide });
      this.snowRoofMaterials.push({ mat, baseColor: new THREE.Color(hex) });
      return mat;
    };
    const seamTex = createStandingSeamTexture();
    const roofOlinMetal = makeRoofMat('#9aa1a6', 0.5, 0.45);
    const roofOlinFlat = makeRoofMat('#7f8384', 0.84, 0.08);
    const roofWave = makeRoofMat('#9ea6ac', 0.38, 0.6, seamTex);
    const roofLPB = makeRoofMat('#8b969f', 0.48, 0.46);
    const roofBabson = makeRoofMat('#555a60', 0.78, 0.12);
    const roofNeighbor = makeRoofMat('#6b635c', 0.85, 0.06);

    // Instanced colonnade columns (Academic Center's tall square piers along the O)
    const columnMatrices: THREE.Matrix4[] = [];
    // Instanced glass bay windows on the residence halls
    const bayMatrices: THREE.Matrix4[] = [];

    for (const b of geo.data.buildings) {
      const poly = ensureClockwiseXZ(b.polygon);
      if (poly.length < 3) continue;

      const minGround = geo.getPolygonMinElevation(poly);
      const avgGround = geo.getPolygonAvgElevation(poly);
      const yFoundation = minGround - 3.0;
      const yGroundTop = avgGround + 1.1;
      const yRoof = avgGround + b.height;

      const isOlinCore = ['olin_milas', 'olin_ac', 'olin_cc', 'olin_dorm', 'olin_lpb'].includes(b.category);
      const bGroup = new THREE.Group();

      // Per-edge geometry helpers
      const edgeInfo = poly.map((p, i) => {
        const q = poly[(i + 1) % poly.length];
        const len = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
        const nx = (q[1] - p[1]) / len;
        const nz = -(q[0] - p[0]) / len;
        const mx = (p[0] + q[0]) / 2;
        const mz = (p[1] + q[1]) / 2;
        const toOx = ovalX - mx;
        const toOz = ovalZ - mz;
        const dO = Math.hypot(toOx, toOz) || 1;
        const facesOval = dO < 80 && (nx * toOx + nz * toOz) / dO > 0.5;
        return { p, q, len, nx, nz, mx, mz, facesOval };
      });

      // 1. Foundation plinth (extends into sloped terrain)
      const plinthMesh = new THREE.Mesh(createPolygonSlab(poly, yFoundation, Math.max(2.2, yGroundTop - yFoundation)), plinthMat);
      plinthMesh.castShadow = isOlinCore;
      plinthMesh.receiveShadow = true;
      bGroup.add(plinthMesh);

      // 2. Walls
      let wallMesh: THREE.Mesh;
      switch (b.category) {
        case 'olin_milas':
        case 'olin_ac':
        case 'olin_cc': {
          // Buff masonry; the Campus Center gets glass curtain walls on the sides that face the O
          // (Milas's glass bands are in its facade texture, and its atrium is added below)
          const field = b.category === 'olin_milas' ? mats.milas : b.category === 'olin_ac' ? mats.academic : mats.cc;
          const glassOnOval = b.category === 'olin_cc';
          const g = createGroupedWallsGeometry(poly, yGroundTop - 0.15, yRoof, 10.5, 7.6, (i) => (glassOnOval && edgeInfo[i].facesOval ? 1 : 0), 2);
          wallMesh = new THREE.Mesh(g, [field, mats.glass]);
          break;
        }
        case 'olin_dorm': {
          // Buff walls on the long faces; dark brick on short end/stair-tower faces
          const g = createGroupedWallsGeometry(poly, yGroundTop - 0.15, yRoof, 11.5, 7.2, (i) => (edgeInfo[i].len < 9 ? 1 : 0), 2);
          wallMesh = new THREE.Mesh(g, [mats.dorm, mats.brick]);
          break;
        }
        default: {
          const spec: Record<string, [THREE.Material, number, number]> = {
            olin_lpb: [mats.lpb, 16, 7.2],
            olin_south: [mats.olinSouth, 9.5, 6.8],
            babson: [mats.babson, 10.5, 7.2],
            babson_arena: [mats.babson, 10.5, 7.2],
          };
          const [m, tw, th] = spec[b.category] ?? [mats.neighbor, 9, 6.5];
          wallMesh = new THREE.Mesh(createGroupedWallsGeometry(poly, yGroundTop - 0.15, yRoof, tw, th, () => 0, 1), m);
        }
      }
      wallMesh.castShadow = true;
      wallMesh.receiveShadow = true;
      bGroup.add(wallMesh);

      // 3. Dark brick base course on the Campus Center and residence halls
      if (b.category === 'olin_dorm' || b.category === 'olin_cc') {
        const basePoly = offsetPolygonOutward(poly, 0.08);
        const baseGeo = createGroupedWallsGeometry(basePoly, yGroundTop - 0.2, yGroundTop + 3.4, 4, 4, (i) => (edgeInfo[i]?.facesOval ? 1 : 0), 1);
        const base = new THREE.Mesh(baseGeo, mats.brick);
        base.receiveShadow = true;
        bGroup.add(base);
      }

      // 4. Roofs & signature details
      if (b.category === 'olin_milas' || b.category === 'olin_ac' || b.category === 'olin_cc') {
        // Cantilevered grey metal eave; Milas has a thin slate parapet cap instead
        const isMilas = b.category === 'olin_milas';
        const eaveDepth = isMilas ? 0.3 : b.category === 'olin_cc' ? 2.0 : 1.2;
        const eave = new THREE.Mesh(createPolygonSlab(offsetPolygonOutward(poly, eaveDepth), yRoof - 0.3, isMilas ? 1.1 : 0.7), fasciaMat);
        eave.castShadow = true;
        eave.receiveShadow = true;
        bGroup.add(eave);
        const deck = new THREE.Mesh(createPolygonSlab(poly, yRoof + 0.4, 0.3), roofOlinMetal);
        deck.receiveShadow = true;
        bGroup.add(deck);

        // Small mechanical penthouse
        const [cx, cz] = b.center;
        if (geo.isInsideAnyBuilding(cx, cz, 0)) {
          const mech = isMilas
            ? new THREE.Mesh(new THREE.BoxGeometry(14, 3.2, 9), fasciaMat)
            : new THREE.Mesh(new THREE.BoxGeometry(8, 2.4, 6), silverMat);
          mech.position.set(cx, yRoof + (isMilas ? 2.3 : 1.9), cz);
          mech.castShadow = true;
          bGroup.add(mech);
        }

        if (isMilas) {
          // The tall glass atrium set back between the two wings, framed in slate grey and
          // rising a storey above the roofline. It sits on the recessed face toward the O.
          const recess = edgeInfo
            .filter((e) => e.facesOval && e.len >= 8 && e.len <= 20)
            .reduce<(typeof edgeInfo)[number] | null>(
              (best, e) => (!best || Math.hypot(e.mx - ovalX, e.mz - ovalZ) > Math.hypot(best.mx - ovalX, best.mz - ovalZ) ? e : best),
              null
            );
          if (recess) {
            const depth = Math.min(12, rayToPolygon(recess.mx - recess.nx * 0.2, recess.mz - recess.nz * 0.2, -recess.nx, -recess.nz, poly));
            if (Number.isFinite(depth) && depth > 4) {
              const { p, q, nx, nz } = recess;
              const out = 0.15; // proud of the wall so it doesn't z-fight
              const box: Vec2[] = [
                [p[0] + nx * out, p[1] + nz * out],
                [q[0] + nx * out, q[1] + nz * out],
                [q[0] - nx * depth, q[1] - nz * depth],
                [p[0] - nx * depth, p[1] - nz * depth],
              ];
              const yTop = yRoof + 4.2;
              const atrium = new THREE.Mesh(createGroupedWallsGeometry(box, yGroundTop - 0.15, yTop, 10.5, 7.6, () => 0, 1), mats.glass);
              atrium.castShadow = true;
              bGroup.add(atrium);
              const cap = new THREE.Mesh(createPolygonSlab(offsetPolygonOutward(box, 0.6), yTop - 0.2, 1.0), fasciaMat);
              cap.castShadow = true;
              bGroup.add(cap);
              // Slate frame down both sides of the glass face
              const h = yTop - yGroundTop;
              for (const [ex, ez] of [p, q]) {
                const jamb = new THREE.Mesh(new THREE.BoxGeometry(0.9, h, 0.9), fasciaMat);
                jamb.position.set(ex + nx * (out + 0.3), yGroundTop + h / 2, ez + nz * (out + 0.3));
                jamb.rotation.y = Math.atan2(nx, nz);
                jamb.castShadow = true;
                bGroup.add(jamb);
              }
            }
          }
        }

        if (b.category === 'olin_ac') {
          // Colonnade of tall square buff piers along the O, under a deep overhang
          for (const e of edgeInfo) {
            if (!e.facesOval) continue;
            const n = Math.max(1, Math.round(e.len / 6.5));
            for (let k = 0; k < n; k++) {
              const t = (k + 0.5) / n;
              const x = e.p[0] + (e.q[0] - e.p[0]) * t + e.nx * 3.4;
              const z = e.p[1] + (e.q[1] - e.p[1]) * t + e.nz * 3.4;
              const yb = geo.getElevation(x, z) - 0.5;
              const h = yRoof - yb;
              const m = new THREE.Matrix4().compose(
                new THREE.Vector3(x, yb + h / 2, z),
                new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(e.nx, e.nz)),
                new THREE.Vector3(1.0, h, 1.0)
              );
              columnMatrices.push(m);
            }
            const roofStrip = new THREE.Mesh(new THREE.BoxGeometry(e.len + 0.6, 0.7, 4.4), fasciaMat);
            roofStrip.position.set(e.mx + e.nx * 2.2, yRoof + 0.05, e.mz + e.nz * 2.2);
            roofStrip.rotation.y = Math.atan2(e.nx, e.nz);
            roofStrip.castShadow = true;
            bGroup.add(roofStrip);
          }
        }
      } else if (b.category === 'olin_dorm') {
        const deck = new THREE.Mesh(createPolygonSlab(offsetPolygonOutward(poly, 0.4), yRoof - 0.1, 0.5), roofOlinFlat);
        deck.receiveShadow = true;
        bGroup.add(deck);

        for (const e of edgeInfo) {
          // Stacked glass bay windows on the long faces
          if (e.len >= 18) {
            const bx = e.mx + e.nx * 0.7;
            const bz = e.mz + e.nz * 0.7;
            const h = yRoof - 0.6 - (yGroundTop + 3.4);
            bayMatrices.push(
              new THREE.Matrix4().compose(
                new THREE.Vector3(bx, yGroundTop + 3.4 + h / 2, bz),
                new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(e.nx, e.nz)),
                new THREE.Vector3(3.0, h, 1.4)
              )
            );
          }
          // Wave roofs: arcs read on the faces that look south over the Great Lawn
          if (e.len >= 14 && e.nz > 0.45) {
            const depth = Math.min(40, rayToPolygon(e.mx - e.nx * 0.2, e.mz - e.nz * 0.2, -e.nx, -e.nz, poly));
            if (!Number.isFinite(depth) || depth < 6) continue;
            const [shellGeo, wallGeo] = createWaveRoof(e.p, e.q, [-e.nx, -e.nz], depth, yRoof + 0.4, 6.5);
            const shell = new THREE.Mesh(shellGeo, roofWave);
            shell.castShadow = true;
            shell.receiveShadow = true;
            bGroup.add(shell);
            bGroup.add(new THREE.Mesh(wallGeo, gableMat));
          }
        }

        // West Hall's tall grey-tiled chimney stack
        if (b.name === 'West Hall') {
          const longest = edgeInfo.reduce((a, c) => (c.len > a.len ? c : a));
          const chim = new THREE.Mesh(new THREE.BoxGeometry(1.6, 7, 1.6), new THREE.MeshStandardMaterial({ color: '#7d8287', roughness: 0.8 }));
          chim.position.set(longest.p[0] - longest.nx * 3, yRoof + 3.5, longest.p[1] - longest.nz * 3);
          chim.castShadow = true;
          bGroup.add(chim);
        }
      } else if (b.category === 'olin_lpb') {
        const roofMesh = new THREE.Mesh(createPolygonSlab(offsetPolygonOutward(poly, 0.9), yRoof - 0.1, 0.65), roofLPB);
        roofMesh.castShadow = true;
        bGroup.add(roofMesh);
      } else if (b.category === 'babson_arena') {
        const roofMesh = new THREE.Mesh(createPolygonSlab(poly, yRoof - 0.1, 1.6), roofBabson);
        roofMesh.castShadow = true;
        bGroup.add(roofMesh);
      } else {
        const roofMat = b.category === 'olin_south' ? roofOlinFlat : b.category === 'babson' ? roofBabson : roofNeighbor;
        const roofMesh = new THREE.Mesh(createPolygonSlab(offsetPolygonOutward(poly, 0.45), yRoof - 0.1, 0.55), roofMat);
        roofMesh.receiveShadow = true;
        bGroup.add(roofMesh);
        if (b.roofStyle === 'hip' && b.area > 80 && b.area < 900) {
          const [cx, cz] = b.center;
          const side = Math.sqrt(b.area) * 0.55;
          const peak = new THREE.Mesh(new THREE.BoxGeometry(side, 1.4, side), roofMat);
          peak.position.set(cx, yRoof + 1.1, cz);
          bGroup.add(peak);
        }
      }

      this.group.add(bGroup);
      this.maybeAddBuildingSign(b, yRoof + (isOlinCore ? 4.5 : 3.2));
    }

    if (columnMatrices.length) {
      const cols = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), columnMat, columnMatrices.length);
      columnMatrices.forEach((m, i) => cols.setMatrixAt(i, m));
      cols.castShadow = true;
      cols.receiveShadow = true;
      this.group.add(cols);
    }
    if (bayMatrices.length) {
      const bays = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mats.glass, bayMatrices.length);
      bayMatrices.forEach((m, i) => bays.setMatrixAt(i, m));
      bays.castShadow = true;
      this.group.add(bays);
    }

    this.group.add(this.signsGroup);
  }

  private maybeAddBuildingSign(b: BuildingData, yPos: number) {
    const labels: Record<string, [string, string, string]> = {
      'Milas Hall': ['MILAS HALL', 'Library • Norden Auditorium • Offices', '#009bdf'],
      'Miller Academic Center': ['MILLER ACADEMIC CENTER', 'Studios • Labs • Machine Shop', '#009bdf'],
      'Campus Center': ['CAMPUS CENTER', 'Dining Hall • Mailroom • Jam Room', '#009bdf'],
      'West Hall': ['WEST HALL', 'Residence Hall • Mostly 1st & 2nd Years', '#26aaa5'],
      'East Hall': ['EAST HALL', 'Residence Hall • Upperclass Suites', '#26aaa5'],
      'Large Project Building': ['LARGE PROJECT BUILDING', 'High Bays • Baja • Electric Motorsports', '#f47920'],
      'Mandell Family Hall': ['BABSON COLLEGE', 'BOW Three-College Neighbor', '#00653e'],
      'Babson Skating Center': ['BABSON RINK', 'Ice Skating & Athletics', '#00653e'],
    };

    const spec = labels[b.name];
    if (!spec) return;

    const tex = createSignTexture(spec[0], spec[1], spec[2]);
    const mat = new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      depthTest: true,
      depthWrite: false,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.position.set(b.center[0], yPos, b.center[1]);
    const scale = b.category.startsWith('olin_') ? 13 : 10;
    sprite.scale.set(scale, scale * (144 / 512), 1);
    this.signsGroup.add(sprite);
  }

  setNightFactor(nightFactor: number) {
    for (const item of this.emissiveMaterials) {
      // Subtle glow even at golden hour, brilliant warm glow at 2 AM Night!
      const intensity = item.maxIntensity * (nightFactor > 0.5 ? nightFactor * 1.15 : nightFactor * 0.45);
      item.mat.emissiveIntensity = intensity;
    }
  }

  setSeason(season: SeasonPreset) {
    const snowColor = new THREE.Color('#dce5ef');
    for (const item of this.snowRoofMaterials) {
      if (season === 'winter') {
        item.mat.color.copy(item.baseColor).lerp(snowColor, 0.72);
      } else {
        item.mat.color.copy(item.baseColor);
      }
    }
  }

  setSignsVisible(visible: boolean) {
    this.signsGroup.visible = visible;
  }
}
